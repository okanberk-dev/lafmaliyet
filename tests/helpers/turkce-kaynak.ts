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
  /** `useMetin(x).belge`: kataloğun bir bölümü. Sunucudaki `x(dil).bolum` çözülmez: savlar orada katalog adını arar */
  const bolum = (e: ts.Expression): unknown => {
    if (!ts.isPropertyAccessExpression(e)) return cagri(e)?.tr;
    if (!/^useMetin\(/.test(e.getText(sf))) return undefined;
    const ust = bolum(e.expression);
    return ust && typeof ust === "object" ? (ust as Record<string, unknown>)[e.name.text] : undefined;
  };
  const gez = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const v = bolum(n.initializer);
      if (v) out.set(n.name.text, v);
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
  if (!jsx) out = out.replace(/\$\{`([^`]*)`\}/g, "$1");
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

  /** `dil` değeri, özelliği ve dil bağlayan satır: ekranın ne yazdığını değiştirmez, savın karşılaştığı kaynaktan düşer */
  const dilParcasi = (n: ts.Node): boolean => {
    const dilAdi = (x: ts.Node | undefined) => !!x && ts.isIdentifier(x) && x.text === "dil";
    if (ts.isIdentifier(n) && dilAdi(n)) return (ts.isCallExpression(n.parent) || ts.isNewExpression(n.parent)) && n.parent.arguments?.at(-1) === n;
    if (ts.isIdentifier(n) && n.text === "undefined") return ts.isCallExpression(n.parent) && dilAdi(n.parent.arguments.at(-1)) && n.parent.arguments.slice(n.parent.arguments.indexOf(n)).every((a) => dilAdi(a) || a.getText(sf) === "undefined");
    if (ts.isJsxAttribute(n)) return n.name.getText(sf) === "dil" && n.getText(sf) === "dil={dil}";
    if (ts.isParameter(n) || ts.isBindingElement(n)) return dilAdi(n.name) && !!n.initializer;
    if (ts.isPropertySignature(n)) return dilAdi(n.name) && !!n.questionToken && n.parent.members.length > 1;
    if (ts.isVariableStatement(n)) return n.declarationList.declarations.every((d) => !!d.initializer && ((dilAdi(d.name) && /^(useDil\(\)|await istekDili\(\))$/.test(d.initializer.getText(sf))) || (ts.isIdentifier(d.name) && cagriMi(d.initializer)) || (ts.isObjectBindingPattern(d.name) && /^(useBicim\(\)|(bicim|ortakBicim)\((dil|await istekDili\(\))\))$/.test(d.initializer.getText(sf)))));
    return false;
  };
  const cagriMi = (e: ts.Expression): boolean => ts.isPropertyAccessExpression(e) ? /^useMetin\(/.test(e.getText(sf)) && cagriMi(e.expression) : ts.isCallExpression(e) && ts.isIdentifier(e.expression) && (e.expression.text === "useMetin" || kokler.has(`${e.expression.text}()`)) && e.arguments.length === 1;
  /** Hata sarmalayıcıları: `dilli(k, (m) => m.x)` ve `zMetin(k, …)` → metnin kendisi, `ikiDilde((dil) => f(x, dil))` → `f(x)` */
  const hataMetni = (n: ts.CallExpression): string | null => {
    if (!ts.isIdentifier(n.expression)) return null;
    const son = n.arguments.at(-1);
    if (!son || !ts.isArrowFunction(son) || ts.isBlock(son.body)) return null;
    if (n.expression.text === "ikiDilde") return yaz(son.body);
    if (n.expression.text !== "dilli" && n.expression.text !== "zMetin") return null;
    const k = ts.isIdentifier(n.arguments[0]) ? kokler.get(`${n.arguments[0].text}()`) : undefined;
    if (!k) return null;
    const ad = son.parameters[0].name.getText(sf);
    const onceki = kokler.get(ad);
    kokler.set(ad, k);
    const out = yaz(son.body);
    if (onceki === undefined) kokler.delete(ad);
    else kokler.set(ad, onceki);
    return out;
  };

  const yaz = (n: ts.Node): string => {
    const hata = ts.isCallExpression(n) ? hataMetni(n) : null;
    if (hata !== null) return hata;
    // Uyarının ekran okuyucu öneki (notice.tsx): TONE_LABEL'ın sözü, kitin küçük istemci bileşeniyle
    if (ts.isJsxSelfClosingElement(n) && n.getText(sf) === "<KitSozu k={TONE_SOZU[tone]} />") return "{TONE_LABEL[tone]}";
    if (ts.isPropertyAccessExpression(n)) {
      const v = deger(n);
      if (typeof v === "string") return JSON.stringify(v);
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
      const ara = src.slice(son, c.getStart(sf));
      if (dilParcasi(c)) out += /[({]|\/[/*]/.test(ara) ? ara : "";
      else out += ara + yaz(c);
      son = c.getEnd();
    });
    return out + src.slice(son, n.getEnd());
  };
  return src.slice(0, sf.getStart(sf)) + yaz(sf) + src.slice(sf.getEnd());
}
