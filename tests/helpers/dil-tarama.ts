/**
 * Çevrilmiş dosyada koda gömülü kalmış metin taraması (docs/DIL.md › Bir ekranı çevirmek; tests/dil-kapsam.test.ts).
 * Kendi başına da çalışır, çevrilecekleri listeler:
 *
 *   npx tsx tests/helpers/dil-tarama.ts src/app/giris src/components/ui
 *
 * Metin üç kuraldan birine takılır:
 *   1. Türkçe harf içeren her metin (nerede olursa olsun);
 *   2. Türkçe harfsiz Türkçe sözcük, metin cümle gibi yazılmışsa (boşluklu ya da büyük harfle başlıyor); koddaki Türkçe
 *      kimlikler ("adet", "kasa") takılmaz;
 *   3. kullanıcının gördüğü yerdeki harfli her metin, dili ne olursa olsun: JSX metni, görünür özellikler, `label`, `title`
 *      gibi alanlar, bildirim ve onay işlevlerinin ilk değeri, `UserError`, zod iletisi.
 * Ayrıca sayfanın Türkçe biçimleyicileri doğrudan içe aktarması (`useBicim` / `bicim(dil)` kullanılmalı).
 *
 * İstisna: satırda ya da bir üst satırda `dil-sabit: <neden>` yorumu; katalog dosyaları (`*metin.ts`).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

import { MARKALAR, sozcukler } from "../../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../../src/lib/dil/turkce-ascii";

import { KOK, tsDosyalari } from "./dil-katalog";

export interface Bulgu {
  dosya: string;
  satir: number;
  kural: "harf" | "sozcuk" | "gorunur" | "bicimleyici";
  metin: string;
}

const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const MARKA = new Set(MARKALAR.map((m) => m.toLowerCase()));

const GORUNUR_OZELLIK = new Set(["title", "placeholder", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "alt", "label", "description", "baslik", "aciklama", "hint", "emptyText"]);
const GORUNUR_ALAN = new Set(["label", "title", "description", "baslik", "aciklama", "placeholder"]);
/** Değeri hiç görünmeyen özellikler */
const ATLANAN_OZELLIK = /^(className|href|id|key|lang|role|type|name|value|src|rel|target|method|action|autoComplete|inputMode|htmlFor|style|d|viewBox|fill|stroke|data-.*|.*ClassName)$/;
const ILK_DEGER = /^(toast(\.\w+)?|notify\w*|confirm\w*|bildir\w*)$/;
const ZOD_ILETI = new Set(["message", "error"]);
const BICIMLEYICI: Record<string, ReadonlySet<string>> = {
  "@/lib/format": new Set(["tl", "money", "num", "pct", "monthLabel", "monthShort", "dateTR", "dateTimeTR", "tl2", "tlUnit"]),
  "@/lib/calc/expr": new Set(["parseNumberTR", "parsePercentInput", "formatPercentInput"]),
  "@/lib/calc/adet": new Set(["parseCount", "countText"]),
};

const harfli = (s: string) => /\p{L}/u.test(s.replace(/&\w+;/g, ""));
const yalnizMarka = (s: string) => sozcukler(s.replace(/&\w+;/g, " ")).every((w) => w.length === 1 || MARKA.has(w.toLowerCase()));

export function kaynakTara(dosya: string, kaynak: string): Bulgu[] {
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, /x$/.test(dosya) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const satirlar = kaynak.split("\n");
  const out: Bulgu[] = [];
  const ekle = (n: ts.Node, kural: Bulgu["kural"], metin: string) => {
    const satir = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
    if (/dil-sabit:/.test(satirlar[satir] ?? "") || /dil-sabit:/.test(satirlar[satir - 1] ?? "")) return;
    out.push({ dosya, satir: satir + 1, kural, metin: metin.replace(/\s+/g, " ").trim().slice(0, 140) });
  };
  const metinDenetle = (n: ts.Node, s: string, gorunur: boolean) => {
    if (!harfli(s)) return;
    if (TURKCE_HARF.test(s) && !yalnizMarka(s)) return ekle(n, "harf", s);
    if (!gorunur && s.includes("var(--")) return;
    if (gorunur && !yalnizMarka(s)) return ekle(n, "gorunur", s);
    if ((/\p{L}\s+\p{L}/u.test(s) || /^\s*[A-Z]/.test(s)) && sozcukler(s).some((w) => TURKCE_ASCII.has(w.toLowerCase()) && !MARKA.has(w.toLowerCase()))) ekle(n, "sozcuk", s);
  };
  /** Düğümün değeri görünür yerde mi: koşullu, birleştirmeli ve şablonlu ifadelerin dalları da */
  const gorunurMu = (n: ts.Node): boolean => {
    let c: ts.Node = n;
    for (let p = n.parent; p; c = p, p = p.parent) {
      if (ts.isConditionalExpression(p)) {
        if (p.condition === c) return false;
        continue;
      }
      if (ts.isParenthesizedExpression(p) || ts.isTemplateSpan(p) || ts.isTemplateExpression(p) || ts.isAsExpression(p)) continue;
      if (ts.isBinaryExpression(p)) {
        const op = p.operatorToken.kind;
        if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.PlusToken) continue;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken && p.right === c) continue;
        return false;
      }
      if (ts.isJsxExpression(p)) {
        if (ts.isJsxAttribute(p.parent)) return GORUNUR_OZELLIK.has(p.parent.name.getText(sf));
        return true;
      }
      if (ts.isJsxAttribute(p)) return GORUNUR_OZELLIK.has(p.name.getText(sf));
      if (ts.isPropertyAssignment(p) && p.initializer === c) {
        const ad = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : "";
        if (GORUNUR_ALAN.has(ad)) return true;
        return ZOD_ILETI.has(ad) && zodCagrisi(p.parent.parent);
      }
      if (ts.isNewExpression(p)) return p.expression.getText(sf) === "UserError" && p.arguments?.[0] === c;
      if (ts.isCallExpression(p)) return p.arguments[0] === c && ILK_DEGER.test(p.expression.getText(sf));
      return false;
    }
    return false;
  };
  const zodCagrisi = (n: ts.Node) => ts.isCallExpression(n) && /^z\.|\.(min|max|regex|refine|email|length)$/.test(n.expression.getText(sf));
  const icindekiJsx = (n: ts.Node): void => (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n) ? gez(n) : ts.forEachChild(n, icindekiJsx));
  const gez = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n)) {
      const nereden = (n.moduleSpecifier as ts.StringLiteral).text;
      const yasak = BICIMLEYICI[nereden];
      const adlar = n.importClause?.namedBindings;
      if (yasak && adlar && ts.isNamedImports(adlar)) for (const e of adlar.elements) if (yasak.has((e.propertyName ?? e.name).text)) ekle(e, "bicimleyici", `${(e.propertyName ?? e.name).text} (${nereden})`);
      return;
    }
    if (ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
    // Atlanan özelliğin kendi değeri görünmez; içindeki JSX görünür (`action={<Button>…</Button>}`)
    if (ts.isJsxAttribute(n) && ATLANAN_OZELLIK.test(n.name.getText(sf))) return void ts.forEachChild(n, icindekiJsx);
    if (ts.isCallExpression(n)) {
      const ad = n.expression.getText(sf);
      if (/^console\.|\.localeCompare$/.test(ad)) return;
    }
    // Arama sözcükleri görünmez ve bilerek iki dillidir (nav.ts, paletDilde)
    if (ts.isPropertyAssignment(n) && n.name.getText(sf) === "keywords") return;
    if (ts.isPropertyAssignment(n)) return gez(n.initializer);
    if (ts.isJsxText(n)) {
      if (harfli(n.text) && !yalnizMarka(n.text)) ekle(n, TURKCE_HARF.test(n.text) ? "harf" : "gorunur", n.text);
      return;
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return metinDenetle(n, n.text, gorunurMu(n));
    if (ts.isTemplateExpression(n)) {
      const tam = n.head.text + n.templateSpans.map((s) => ` ${s.literal.text}`).join("");
      metinDenetle(n, tam, gorunurMu(n));
      n.templateSpans.forEach((s) => gez(s.expression));
      return;
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  return out;
}

/** Önekler altındaki kaynak dosyalar (katalog dosyaları hariç) */
export const dosyalari = (onekler: readonly string[], hepsi = tsDosyalari("src")): string[] =>
  hepsi.filter((f) => !/metin\.ts$/.test(f) && onekler.some((o) => f === o || f.startsWith(o.endsWith("/") ? o : `${o}/`)));

export const tara = (onekler: readonly string[]): Bulgu[] => dosyalari(onekler).flatMap((f) => kaynakTara(f, readFileSync(join(KOK, f), "utf8")));

if (process.argv[1] && /dil-tarama\.ts$/.test(process.argv[1])) {
  const b = tara(process.argv.slice(2));
  for (const x of b) console.log(`${x.dosya}:${x.satir} [${x.kural}] ${x.metin}`);
  const say = new Map<string, number>();
  for (const x of b) say.set(x.dosya, (say.get(x.dosya) ?? 0) + 1);
  console.error([...say].map(([f, n]) => `${String(n).padStart(4)} ${f}`).join("\n"));
  console.error(`${b.length} metin, ${say.size} dosya`);
}
