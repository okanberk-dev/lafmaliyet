// Kodsuz uyarıların kaynak taraması (docs/UYARILAR.md; tests/uyari-kalan.test.ts): TypeScript ağacıyla, düzenli ifadeyle değil. Satır
// numarası değil dosya başına sayı tutulur: araya satır girince liste kaymaz.

import { readFileSync } from "node:fs";

import ts from "typescript";

import { tsDosyalari } from "./dil-katalog";

/**
 * - `bildirim`: metni sabit (katalogdan ya da kaynakta yazılı) `toast.error` ve `toast.warning`, başka ada alınmış olsa da
 *   (`const { error: uyar } = toast`); olmayan bir işi söyleyen `toast(…)`. Eylemin sonucu (`r.error`) ve sınıflandırılan hata
 *   (`actionErrorText`) kodunu kendi taşır; yanındaki yedek metin (`r.error ?? "Kaydedilemedi"`) taşımaz
 * - `sessiz`: içinde hiçbir şey yapılmayan `catch` ve `.catch(() => undefined)`: hatanın olduğunu kimse öğrenmez
 * - `yanit`: `{ error: "server_error" }` (`"internal_error"`), `kod`u yok
 * - `ekran`: `<ErrorView>`, hatası verilmemiş (nedeni ve kodu yazamaz)
 * - `soz`: nedeni söylemeyen söz ("ters gitti", "beklenmeyen bir hata")
 *
 * Sayılmayan: hatada boş değer dönen okuma (`catch { return null }`, `.catch(() => [])`). Çoğu çözümleme ve cihaz deposu
 * okumasıdır; kişiye görünen sonucu olan, çağıranın bildiriminde kod alır.
 */
export const KURALLAR = ["bildirim", "sessiz", "yanit", "ekran", "soz"] as const;
export type Kural = (typeof KURALLAR)[number];
export type Kalan = Record<string, number>;

/** Kişinin hemen düzelteceği form iletisi kod almaz: bildirimin satırında ya da bir üstünde bu not */
export const MUAF_NOTU = "uyari-kodsuz: form";

const NEDENSIZ = /ters gitti|beklenmeyen (?:bir )?(?:hata|sorun)|something went wrong/i;
/** Kodu kendi taşıyan değerler: eylemin sonucu ve sınıflandırılan hata */
const KODLU_CAGRI = new Set(["actionErrorText", "istekCumlesi", "islemCumlesi", "dosyaCumlesi", "kodlu", "uyariCevir", "belkiKaydedildi"]);

const adi = (n: ts.Node | undefined): string => (n && (ts.isIdentifier(n) || ts.isStringLiteralLike(n)) ? n.text : "");

function varMi(n: ts.Node, yuklem: (x: ts.Node) => boolean): boolean {
  return yuklem(n) || (ts.forEachChild(n, (c) => varMi(c, yuklem) || undefined) ?? false);
}

/** Olmayan işi söyleyen metin ya da katalog alanı: "kaydedilemedi", `soz.okunamadi`, "olmadı" */
const OLMADI = /[ae]m[ae]d[iı]|olmad[iı]|couldn|failed/i;
const SUNUCU_HATASI = /^(?:server|internal|unknown)_error$/;

const icerigi = (n: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isAwaitExpression(n) || ts.isSatisfiesExpression(n) ? icerigi(n.expression) : n;

/** Adın bu dosyadaki en yakın tanımı: değişkenin ilk değeri, "disaridan" (parametre, sonuçtan ayrılan alan) ya da bilinmiyor */
function tanimi(ad: ts.Identifier): ts.Expression | "disaridan" | null {
  let bulunan: ts.Expression | "disaridan" | null = null;
  const bak = (b: ts.BindingName, ilk: ts.Expression | undefined, parametre: boolean): void => {
    if (ts.isIdentifier(b)) {
      if (b.text === ad.text) bulunan = parametre || !ilk ? "disaridan" : ilk;
    } else for (const e of b.elements) if (ts.isBindingElement(e) && varMi(e.name, (x) => ts.isIdentifier(x) && x.text === ad.text)) bulunan = "disaridan";
  };
  for (let n: ts.Node = ad.parent; n && !bulunan; n = n.parent) {
    if (ts.isFunctionLike(n)) for (const p of n.parameters) bak(p.name, undefined, true);
    if (ts.isCatchClause(n) && n.variableDeclaration) bak(n.variableDeclaration.name, undefined, true);
    if (ts.isBlock(n) || ts.isSourceFile(n) || ts.isCaseClause(n)) for (const s of n.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) bak(d.name, d.initializer, false);
  }
  return bulunan;
}

/** Değer kodunu kendi taşıyor mu: her dalı eylemin sonucu ya da sınıflandırılan hata; sabit yedeği olan taşımaz */
function kodluDeger(ham: ts.Expression, derin = 0): boolean {
  const n = icerigi(ham);
  if (derin > 5) return false;
  const alt = (x: ts.Expression) => kodluDeger(x, derin + 1);
  if (ts.isPropertyAccessExpression(n)) return n.name.text === "error" || alt(n.expression);
  if (ts.isBinaryExpression(n) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(n.operatorToken.kind)) return alt(n.left) && alt(n.right);
  if (ts.isConditionalExpression(n)) return alt(n.whenTrue) && alt(n.whenFalse);
  // Kod metnin sonunda durur: şablonun son parçası da onu taşır
  if (ts.isTemplateExpression(n)) return n.templateSpans.at(-1)!.literal.text === "" && alt(n.templateSpans.at(-1)!.expression);
  if (ts.isCallExpression(n)) return KODLU_CAGRI.has(adi(n.expression)) || (ts.isPropertyAccessExpression(n.expression) && alt(n.expression.expression)) || n.arguments.some(alt);
  if (ts.isIdentifier(n)) {
    const t = tanimi(n);
    return t === "disaridan" || t === null ? n.text === "error" : alt(t);
  }
  return false;
}

/** `toast.error`, `toast.warning` ve başka adla çağrılan `toast.error` (dosyada `const x = toast.error` ya da `const { error: x } = toast`) */
const UYARI_TURU = new Set(["error", "warning"]);
function takmaAdlar(agac: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  const gez = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && n.initializer) {
      if (ts.isIdentifier(n.name) && ts.isPropertyAccessExpression(n.initializer) && adi(n.initializer.expression) === "toast" && UYARI_TURU.has(n.initializer.name.text)) out.add(n.name.text);
      if (ts.isObjectBindingPattern(n.name) && adi(n.initializer) === "toast") for (const e of n.name.elements) if (ts.isIdentifier(e.name) && UYARI_TURU.has(adi(e.propertyName ?? e.name))) out.add(e.name.text);
    }
    ts.forEachChild(n, gez);
  };
  gez(agac);
  return out;
}

/** Metinlerde (yorumda değil) geçen uyarı kodları, sırayla: "Olmadı (P-555)" */
export function metindekiKodlar(yol: string, kaynak: string): string[] {
  const out: string[] = [];
  const gez = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail)
      for (const m of (n as ts.LiteralLikeNode).text.matchAll(/(?<![\w-])[PKU]-\d{3}(?![\w-])/g)) out.push(m[0]);
    ts.forEachChild(n, gez);
  };
  gez(ts.createSourceFile(yol, kaynak, ts.ScriptTarget.Latest, true, yol.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return out;
}

/** Gövdesi hiçbir şey yapmayan işlev: `() => {}`, `() => undefined`, `() => null`, `() => void 0` */
function bosIslev(n: ts.Node | undefined): boolean {
  if (!n || !(ts.isArrowFunction(n) || ts.isFunctionExpression(n))) return false;
  const g = n.body;
  if (ts.isBlock(g)) return g.statements.length === 0;
  return (ts.isIdentifier(g) && g.text === "undefined") || g.kind === ts.SyntaxKind.NullKeyword || (ts.isVoidExpression(g) && ts.isNumericLiteral(g.expression)) || (ts.isParenthesizedExpression(g) && ts.isObjectLiteralExpression(g.expression) && !g.expression.properties.length);
}

/** Bir dosyanın bulguları: kural → sayı, muaf bildirimlerin sayısı ayrı */
export function dosyayiTara(yol: string, kaynak: string): { bulgu: Partial<Record<Kural, number>>; muaf: number } {
  const agac = ts.createSourceFile(yol, kaynak, ts.ScriptTarget.Latest, true, yol.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const satirlar = kaynak.split("\n");
  const bulgu: Partial<Record<Kural, number>> = {};
  let muaf = 0;
  const say = (k: Kural) => void (bulgu[k] = (bulgu[k] ?? 0) + 1);
  const takma = takmaAdlar(agac);
  /** Bildirim çağrısı mı: kırmızı ve turuncu her zaman, sıradan bildirim olmayan bir işi söylüyorsa */
  const uyariMi = (n: ts.CallExpression): boolean => {
    const olmadi = () => OLMADI.test(n.arguments[0].getText(agac));
    if (ts.isIdentifier(n.expression)) return takma.has(n.expression.text) || (n.expression.text === "toast" && olmadi());
    if (!ts.isPropertyAccessExpression(n.expression) || adi(n.expression.expression) !== "toast") return false;
    const tur = n.expression.name.text;
    return UYARI_TURU.has(tur) || ((tur === "message" || tur === "info") && olmadi());
  };
  const gez = (n: ts.Node): void => {
    if (ts.isCallExpression(n)) {
      if (n.arguments[0] && uyariMi(n) && !kodluDeger(n.arguments[0])) {
        const satir = agac.getLineAndCharacterOfPosition(n.getStart(agac)).line;
        if ([satirlar[satir], satirlar[satir - 1] ?? ""].some((s) => s.includes(MUAF_NOTU))) muaf += 1;
        else say("bildirim");
        if (process.env.UYARI_DOKUM) console.log(`${yol}:${satir + 1}: ${n.getText(agac).replace(/\s+/g, " ").slice(0, 170)}`);
      }
      if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "catch" && bosIslev(n.arguments[0])) say("sessiz");
    }
    if (ts.isCatchClause(n) && n.block.statements.length === 0) say("sessiz");
    if (ts.isObjectLiteralExpression(n)) {
      const alan = (ad: string) => n.properties.find((p) => p.name && adi(p.name) === ad);
      const e = alan("error");
      if (e && ts.isPropertyAssignment(e) && SUNUCU_HATASI.test(adi(e.initializer)) && !alan("kod")) say("yanit");
    }
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && adi(n.tagName) === "ErrorView" && !n.attributes.properties.some((p) => p.name && ts.isIdentifier(p.name) && p.name.text === "error")) say("ekran");
    if ((ts.isStringLiteralLike(n) || ts.isJsxText(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail) && NEDENSIZ.test((n as ts.LiteralLikeNode).text)) say("soz");
    ts.forEachChild(n, gez);
  };
  gez(agac);
  return { bulgu, muaf };
}

const BAK = /\btoast\b|catch|_error"|ErrorView|ters gitti|beklenmeyen|went wrong/i;

/** src altındaki bütün dosyalar: kural → dosya → sayı; `muaf`: dosya → sayı */
export function uyariTaramasi(): Record<Kural | "muaf", Kalan> {
  const out = Object.fromEntries([...KURALLAR, "muaf"].map((k) => [k, {}])) as Record<Kural | "muaf", Kalan>;
  for (const f of tsDosyalari("src").sort()) {
    // Belgelerden gömülen bilgi tabanı ekran metni değildir
    if (f.endsWith("knowledge-data.ts")) continue;
    const kaynak = readFileSync(f, "utf8");
    if (!BAK.test(kaynak)) continue;
    const { bulgu, muaf } = dosyayiTara(f, kaynak);
    for (const [k, n] of Object.entries(bulgu)) out[k as Kural][f] = n;
    if (muaf) out.muaf[f] = muaf;
  }
  return out;
}
