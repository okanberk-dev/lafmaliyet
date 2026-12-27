/**
 * Çevrilmiş ekranların çağırdığı eylemlerin iletileri (docs/DIL.md › Hata iletileri; tests/dil-ileti.test.ts). Eylemden
 * başlayıp kullandığı üst düzey tanımları dosya dosya izler, ulaşılan her `new UserError(…)`'un iletisini bulur.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import ts from "typescript";

import { KOK } from "./dil-katalog";

/** İletisi kişiye görünen hatalar: `UserError` ve ondan türeyenler (tests/dil-ileti.test.ts türeyenleri sayar) */
export const KULLANICI_HATASI = new Set(["UserError", "GoneError", "ChecklistError", "TasiniyorHatasi"]);

export interface Ileti {
  dosya: string;
  satir: number;
  /** Düz metin (kayıt defterinde aranır); null: `ifade` kaynaktan çözülemedi */
  metin: string | null;
  /** Çalışırken okunacak sabit (`CASH_REQUEST_TEXT.noReport`): dosyası ve yolu */
  sabit?: { dosya: string; yol: string[] };
  ifade: string;
}

type Deger = string | null | NonNullable<Ileti["sabit"]>;

interface Dosya {
  sf: ts.SourceFile;
  /** Üst düzey ad → tanımı */
  tanim: Map<string, ts.Node>;
  /** İçe aktarılan ad → [dosya, oradaki adı] */
  gelen: Map<string, [string, string]>;
}

const dosyalar = new Map<string, Dosya>();

function cozYol(dosya: string, yol: string): string | null {
  const taban = yol.startsWith("@/") ? join("src", yol.slice(2)) : yol.startsWith(".") ? join(dirname(dosya), yol) : null;
  if (!taban) return null;
  return [".ts", ".tsx", "/index.ts", "/index.tsx"].map((u) => `${taban}${u}`).find((f) => existsSync(join(KOK, f))) ?? null;
}

function oku(dosya: string): Dosya {
  const hazir = dosyalar.get(dosya);
  if (hazir) return hazir;
  const sf = ts.createSourceFile(dosya, readFileSync(join(KOK, dosya), "utf8"), ts.ScriptTarget.Latest, true);
  const d: Dosya = { sf, tanim: new Map(), gelen: new Map() };
  for (const n of sf.statements) {
    if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.name) d.tanim.set(n.name.text, n);
    if (ts.isVariableStatement(n)) for (const x of n.declarationList.declarations) if (ts.isIdentifier(x.name)) d.tanim.set(x.name.text, x);
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      const f = cozYol(dosya, n.moduleSpecifier.text);
      const adlar = ts.isImportDeclaration(n) ? n.importClause?.namedBindings : n.exportClause;
      if (f && adlar && (ts.isNamedImports(adlar) || ts.isNamedExports(adlar))) for (const e of adlar.elements) d.gelen.set(e.name.text, [f, (e.propertyName ?? e.name).text]);
    }
  }
  dosyalar.set(dosya, d);
  return d;
}

/** Adın tanımı: aynı dosyada ya da içe aktarıldığı dosyada */
function bul(dosya: string, ad: string): [string, ts.Node] | null {
  const d = oku(dosya);
  const t = d.tanim.get(ad);
  if (t) return [dosya, t];
  const g = d.gelen.get(ad);
  return g ? bul(g[0], g[1]) : null;
}

/** Metnin sabit değerleri; iki dilli kurulanlar (`dilli`, `ikiDilde`, `zMetin`) boş döner, çözülemeyen `null` */
function degerler(dosya: string, n: ts.Expression): Deger[] {
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) return degerler(dosya, n.expression);
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
  if (ts.isConditionalExpression(n)) return [...degerler(dosya, n.whenTrue), ...degerler(dosya, n.whenFalse)];
  if (ts.isBinaryExpression(n) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(n.operatorToken.kind)) return [...degerler(dosya, n.left), ...degerler(dosya, n.right)];
  if (ts.isCallExpression(n) && /^(dilli|ikiDilde|zMetin|hataKaydet)$/.test(n.expression.getText())) return [];
  if (ts.isIdentifier(n)) {
    const t = bul(dosya, n.text);
    if (t && ts.isVariableDeclaration(t[1]) && t[1].initializer) {
      const d = degerler(t[0], t[1].initializer);
      return d.includes(null) ? [modulSabiti(dosya, n)] : d;
    }
  }
  if (ts.isPropertyAccessExpression(n)) {
    const o = nesne(dosya, n);
    if (o) return degerler(o[0], o[1]);
  }
  return [modulSabiti(dosya, n)];
}

/** `src/lib`'in dışa açık BÜYÜK_HARF sabiti (kataloğundan çalışırken kurulur): test modülü yükleyip okur */
function modulSabiti(dosya: string, n: ts.Expression): NonNullable<Ileti["sabit"]> | null {
  const yol: string[] = [];
  let k: ts.Expression = n;
  while (ts.isPropertyAccessExpression(k)) {
    yol.unshift(k.name.text);
    k = k.expression;
  }
  if (!ts.isIdentifier(k) || !/^[A-Z][A-Z0-9_]+$/.test(k.text)) return null;
  const t = bul(dosya, k.text);
  return t && t[0].startsWith("src/lib/") && ts.isVariableDeclaration(t[1]) ? { dosya: t[0], yol: [(t[1].name as ts.Identifier).text, ...yol] } : null;
}

/** `X.a.b` → üst düzey sabit nesnedeki değerin ifadesi; kataloğun Türkçe yarısı (`katalog(…).tr.a`) da */
function nesne(dosya: string, n: ts.Expression): [string, ts.Expression] | null {
  if (ts.isIdentifier(n)) {
    const t = bul(dosya, n.text);
    return t && ts.isVariableDeclaration(t[1]) && t[1].initializer ? soy(t[0], t[1].initializer) : null;
  }
  if (!ts.isPropertyAccessExpression(n)) return null;
  const o = nesne(dosya, n.expression);
  if (!o || !ts.isObjectLiteralExpression(o[1])) return null;
  for (const p of o[1].properties) {
    if (ts.isPropertyAssignment(p) && p.name.getText().replace(/^["']|["']$/g, "") === n.name.text) return soy(o[0], p.initializer);
    if (ts.isShorthandPropertyAssignment(p) && p.name.text === n.name.text) return nesne(o[0], p.name);
  }
  return null;
}

function soy(dosya: string, n: ts.Expression): [string, ts.Expression] {
  if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isParenthesizedExpression(n)) return soy(dosya, n.expression);
  if (ts.isCallExpression(n) && /^(katalog|Object\.freeze)$/.test(n.expression.getText()) && n.arguments.length) return soy(dosya, n.arguments[n.arguments.length - 1]);
  if (ts.isIdentifier(n) || ts.isPropertyAccessExpression(n)) return nesne(dosya, n) ?? [dosya, n];
  return [dosya, n];
}

/** Eylemlerin (`dosya#ad`) ulaştığı bütün `UserError` iletileri */
export function iletiler(baslangic: readonly string[]): Ileti[] {
  const gorulen = new Set<ts.Node>();
  const out: Ileti[] = [];
  const izle = (dosya: string, kok: ts.Node) => {
    if (gorulen.has(kok)) return;
    gorulen.add(kok);
    const d = oku(dosya);
    const satirlar = d.sf.text.split("\n");
    const gez = (n: ts.Node): void => {
      if (ts.isTypeNode(n)) return;
      if (ts.isNewExpression(n) && KULLANICI_HATASI.has(n.expression.getText()) && n.arguments?.[0]) {
        const satir = d.sf.getLineAndCharacterOfPosition(n.getStart()).line;
        const sabit = /dil-sabit:/.test(satirlar[satir] ?? "") || /dil-sabit:/.test(satirlar[satir - 1] ?? "");
        if (!sabit) for (const d of degerler(dosya, n.arguments[0])) out.push({ dosya, satir: satir + 1, metin: typeof d === "string" ? d : null, ...(d && typeof d === "object" ? { sabit: d } : {}), ifade: n.arguments[0].getText().replace(/\s+/g, " ").slice(0, 160) });
      }
      if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) {
        const t = bul(dosya, n.text);
        if (t) izle(t[0], t[1]);
      }
      ts.forEachChild(n, gez);
    };
    gez(kok);
  };
  for (const b of baslangic) {
    const [dosya, ad] = b.split("#");
    const t = bul(dosya, ad);
    if (!t) throw new Error(`Eylem bulunamadı: ${b}`);
    izle(t[0], t[1]);
  }
  return out;
}
