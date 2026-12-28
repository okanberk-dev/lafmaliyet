// Kodsuz uyarıların kaynak taraması (docs/UYARILAR.md; tests/uyari-kalan.test.ts): TypeScript ağacıyla, düzenli ifadeyle değil. Satır
// numarası değil dosya başına sayı tutulur: araya satır girince liste kaymaz.

import { readFileSync } from "node:fs";

import ts from "typescript";

import { tsDosyalari } from "./dil-katalog";

/**
 * - `bildirim`: metni sabit (katalogdan ya da kaynakta yazılı) `toast.error`; eylemin sonucu (`r.error`) ve
 *   sınıflandırılan hata (`actionErrorText`) kodunu kendi taşır
 * - `sessiz`: içinde hiçbir şey yapılmayan `catch` ve `.catch(() => undefined)`: hatanın olduğunu kimse öğrenmez
 * - `yanit`: `{ error: "server_error" }`, `kod`u yok
 * - `ekran`: `<ErrorView>`, hatası verilmemiş (nedeni ve kodu yazamaz)
 * - `soz`: nedeni söylemeyen söz ("ters gitti", "beklenmeyen bir hata")
 */
export const KURALLAR = ["bildirim", "sessiz", "yanit", "ekran", "soz"] as const;
export type Kural = (typeof KURALLAR)[number];
export type Kalan = Record<string, number>;

/** Kişinin hemen düzelteceği form iletisi kod almaz: bildirimin satırında ya da bir üstünde bu not */
export const MUAF_NOTU = "uyari-kodsuz: form";

const NEDENSIZ = /ters gitti|beklenmeyen (?:bir )?(?:hata|sorun)|something went wrong/i;
/** Kodu kendi taşıyan değerler: eylemin sonucu ve sınıflandırılan hata */
const KODLU_CAGRI = new Set(["actionErrorText", "istekCumlesi", "islemCumlesi", "dosyaCumlesi", "kodlu", "uyariCevir"]);

const adi = (n: ts.Node | undefined): string => (n && (ts.isIdentifier(n) || ts.isStringLiteralLike(n)) ? n.text : "");

function varMi(n: ts.Node, yuklem: (x: ts.Node) => boolean): boolean {
  return yuklem(n) || (ts.forEachChild(n, (c) => varMi(c, yuklem) || undefined) ?? false);
}

const kodluDeger = (n: ts.Node): boolean =>
  varMi(n, (x) => (ts.isPropertyAccessExpression(x) && x.name.text === "error") || (ts.isIdentifier(x) && x.text === "error") || (ts.isCallExpression(x) && KODLU_CAGRI.has(adi(x.expression))));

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
  const gez = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const { name, expression: nesne } = n.expression;
      if (name.text === "error" && adi(nesne) === "toast" && n.arguments[0] && !kodluDeger(n.arguments[0])) {
        const satir = agac.getLineAndCharacterOfPosition(n.getStart(agac)).line;
        if ([satirlar[satir], satirlar[satir - 1] ?? ""].some((s) => s.includes(MUAF_NOTU))) muaf += 1;
        else say("bildirim");
      }
      if (name.text === "catch" && bosIslev(n.arguments[0])) say("sessiz");
    }
    if (ts.isCatchClause(n) && n.block.statements.length === 0) say("sessiz");
    if (ts.isObjectLiteralExpression(n)) {
      const alan = (ad: string) => n.properties.find((p) => p.name && adi(p.name) === ad);
      const e = alan("error");
      if (e && ts.isPropertyAssignment(e) && adi(e.initializer) === "server_error" && !alan("kod")) say("yanit");
    }
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && adi(n.tagName) === "ErrorView" && !n.attributes.properties.some((p) => p.name && ts.isIdentifier(p.name) && p.name.text === "error")) say("ekran");
    if ((ts.isStringLiteralLike(n) || ts.isJsxText(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail) && NEDENSIZ.test((n as ts.LiteralLikeNode).text)) say("soz");
    ts.forEachChild(n, gez);
  };
  gez(agac);
  return { bulgu, muaf };
}

const BAK = /toast\.error|catch|server_error|ErrorView|ters gitti|beklenmeyen|went wrong/i;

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
