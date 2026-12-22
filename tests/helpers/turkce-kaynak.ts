/**
 * Kaynağı metin olarak sınayan testlerin okuyucusu: çevrilmiş dosyada ekran sözleri katalogdan gelir, bu okuyucu
 * katalogdaki Türkçe metni kullanıldığı yere geri yazar (`title={m.ses.kapali}` → `title="Sesli uyarılar kapalı"`).
 * Böylece testin savları olduğu gibi kalır: "bu yerde şu söz yazar" (docs/DIL.md › Testler).
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

import ts from "typescript";

import { katalogMu, type Katalog } from "../../src/lib/dil/katalog";

const KOK = join(__dirname, "..", "..");
const KIT = "src/components/ui/kit-metin.ts";

const sozluk = createRequire(import.meta.url);

function katalogOku(dosya: string, ad: string): Katalog<unknown> | null {
  try {
    const v = (sozluk(dosya) as Record<string, unknown>)[ad];
    return katalogMu(v) ? v : null;
  } catch {
    return null;
  }
}

/** Kataloğu kullanan değişkenler: `const m = useMetin(x)`, `const m = x(dil)`, `m: typeof x.tr` ve kataloğun kendi `.tr`'si */
function degiskenler(sf: ts.SourceFile, dosya: string): Map<string, unknown> {
  const kataloglar = new Map<string, Katalog<unknown>>();
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    const yol = s.moduleSpecifier.text;
    if (!/metin$/.test(yol)) continue;
    const tam = yol.startsWith("@/") ? join(KOK, "src", yol.slice(2)) : resolve(dirname(join(KOK, dosya)), yol);
    const adlar = s.importClause?.namedBindings;
    if (adlar && ts.isNamedImports(adlar))
      for (const e of adlar.elements) {
        const k = katalogOku(tam, (e.propertyName ?? e.name).text);
        if (k) kataloglar.set(e.name.text, k);
      }
  }
  const out = new Map<string, unknown>();
  const kit = katalogOku(join(KOK, KIT), "kitMetin");
  const cagri = (e: ts.Expression): Katalog<unknown> | null => {
    if (!ts.isCallExpression(e) || !ts.isIdentifier(e.expression)) return null;
    if (e.expression.text === "useKitMetni") return kit;
    const ilk = e.arguments[0];
    if (e.expression.text === "useMetin" && ilk && ts.isIdentifier(ilk)) return kataloglar.get(ilk.text) ?? null;
    return kataloglar.get(e.expression.text) ?? null;
  };
  const gez = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const k = cagri(n.initializer);
      if (k) out.set(n.name.text, k.tr);
    }
    if (ts.isParameter(n) && ts.isIdentifier(n.name) && n.type) {
      const t = /^typeof (\w+)\.tr$/.exec(n.type.getText(sf));
      const k = t && kataloglar.get(t[1]);
      if (k) out.set(n.name.text, k.tr);
    }
    ts.forEachChild(n, gez);
  };
  gez(sf);
  for (const [ad, k] of kataloglar) out.set(`${ad}.tr`, k.tr);
  // `katalog(dil).x.y`: çağrının kendisi kök sayılır
  for (const [ad, k] of kataloglar) out.set(`${ad}()`, k.tr);
  if (kit) out.set("useKitMetni()", kit.tr);
  return out;
}

const jsxte = (n: ts.Node): boolean => ts.isJsxExpression(n.parent) && (ts.isJsxElement(n.parent.parent) || ts.isJsxFragment(n.parent.parent));
const jsxDegeri = (n: ts.Node): boolean => ts.isJsxExpression(n.parent) && ts.isJsxAttribute(n.parent.parent);

/** Metin işlevinin gövdesi, değişkenlerin yerinde çağrıdaki yazımla: "`${n} dk`" ve ["prefs.warnMinutes"] */
function islevGovdesi(f: (...a: never[]) => unknown, verilen: string[], jsx: boolean): string | null {
  const sf = ts.createSourceFile("f.ts", `(${f.toString()})`, ts.ScriptTarget.Latest, true);
  const ifade = sf.statements[0];
  const ok = ts.isExpressionStatement(ifade) && ts.isParenthesizedExpression(ifade.expression) ? ifade.expression.expression : null;
  if (!ok || !ts.isArrowFunction(ok) || !ts.isTemplateExpression(ok.body)) return null;
  const adlar = ok.parameters.map((p) => p.name.getText(sf));
  const yaz = (e: ts.Expression) => {
    const i = adlar.indexOf(e.getText(sf));
    if (i >= 0) return verilen[i] ?? "";
    return e.getText(sf).replace(/[A-Za-z_]\w*/g, (w) => (adlar.includes(w) ? verilen[adlar.indexOf(w)] : w));
  };
  let out = ok.body.head.text;
  for (const p of ok.body.templateSpans) out += `${jsx ? "" : "$"}{${yaz(p.expression)}}${p.literal.text}`;
  return jsx ? out : `\`${out}\``;
}

/** Dosyanın kaynağı, katalogdaki Türkçe sözler kullanıldıkları yere yazılmış; katalog kullanmayan dosya olduğu gibi */
export function turkceKaynak(dosya: string): string {
  const src = readFileSync(join(KOK, dosya), "utf8");
  if (!/\.tsx?$/.test(dosya) || !/metin"|kit-dili"/.test(src)) return src;
  const sf = ts.createSourceFile(dosya, src, ts.ScriptTarget.Latest, true, dosya.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const kokler = degiskenler(sf, dosya);

  const deger = (n: ts.Node): unknown => {
    if (ts.isIdentifier(n)) return kokler.get(n.text);
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) return kokler.get(`${n.expression.text}()`);
    if (!ts.isPropertyAccessExpression(n)) return undefined;
    const tr = kokler.get(n.getText(sf));
    if (tr) return tr;
    const ust = deger(n.expression);
    return ust && typeof ust === "object" ? (ust as Record<string, unknown>)[n.name.text] : undefined;
  };

  const yaz = (n: ts.Node): string => {
    // Uyarının ekran okuyucu öneki (notice.tsx): TONE_LABEL'ın sözü, kitin küçük istemci bileşeniyle
    if (ts.isJsxSelfClosingElement(n) && n.getText(sf) === "<KitSozu k={TONE_SOZU[tone]} />") return "{TONE_LABEL[tone]}";
    if (ts.isPropertyAccessExpression(n)) {
      const v = deger(n);
      if (typeof v === "string") return JSON.stringify(v).replace(/\\n/g, "\\n");
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const f = deger(n.expression);
      if (typeof f === "function") {
        const g = islevGovdesi(f as (...a: never[]) => unknown, n.arguments.map(yaz), jsxte(n));
        if (g) return g;
      }
    }
    // {m.x} → düz metin (JSX çocuğu), attr={m.x} → attr="…"
    if (ts.isJsxExpression(n) && n.expression) {
      const e = n.expression;
      const v = ts.isPropertyAccessExpression(e) ? deger(e) : undefined;
      if (typeof v === "string") return jsxte(e) ? v : jsxDegeri(e) ? JSON.stringify(v) : yaz(e);
      if (jsxte(e) && ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && typeof deger(e.expression) === "function") return yaz(e);
    }
    let out = "";
    let son = n.getStart(sf);
    n.forEachChild((c) => {
      out += src.slice(son, c.getStart(sf)) + yaz(c);
      son = c.getEnd();
    });
    return out + src.slice(son, n.getEnd());
  };
  return src.slice(0, sf.getStart(sf)) + yaz(sf) + src.slice(sf.getEnd());
}
