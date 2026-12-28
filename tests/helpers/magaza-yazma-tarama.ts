// Mağaza ekranlarında (src/components/magaza) sunucu eyleminin hatasını düşüren yerler: `.catch(() => null)` ve hatasını okumayan
// `catch { … }`. Yazan eylemin hatası böyle düşünce ekran nedenini de kaydın yapılmış olabileceğini de söyleyemez
// (tests/uyari-magaza-ekranlari.test.ts). Hata, cümlesini kuran işleve (CEVIREN) doğrudan ya da dosyanın kendi yardımcısıyla
// ulaşırsa ya da çağırana atılırsa okunmuştur; `console.error(e)` ve yardımcının parametreyi kullanmaması okumak değildir. Eylem
// doğrudan ("@/server/actions/…" importu), dosyanın kendi işleviyle ya da işlevin parametresi olarak (`is().catch(() => null)`,
// `{ onKaydet }`) çağrılmış olabilir. `eylemSonucu(() => eylem(…))` içindeki çağrı atmaz, sayılmaz.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

const KOK = join(__dirname, "..", "..", "src", "components", "magaza");

export interface DusenHata {
  dosya: string;
  /** Hatası düşen eylem (`@/server/actions`) ya da parametre (`is`) */
  eylem: string;
  satir: number;
}

type Islev = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration;
/** Hatadan cümle ya da bildirim kuran işlevler (src/components/ui/action-error.ts) */
const CEVIREN = new Set(["actionErrorText", "toastUnreachable"]);
/** Verilen işlevin hatasını kendisi gösteren ya da döndüren sarmalayıcılar */
const ATMAZ = new Set(["eylemSonucu", "adim", "tryAction"]);
const islevMi = (n: ts.Node): n is Islev => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n);

export function dosyaninHatalari(dosya: string, metin: string): DusenHata[] {
  const k = ts.createSourceFile(dosya, metin, ts.ScriptTarget.Latest, true, dosya.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const eylemler = new Set<string>();
  for (const s of k.statements)
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text.startsWith("@/server/actions/") && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings) && !s.importClause.isTypeOnly)
      for (const e of s.importClause.namedBindings.elements) if (!e.isTypeOnly) eylemler.add(e.name.text);

  /** Dosyanın kendi işlevleri: `function f`, `const f = (…) => …`, `const f = useCallback((…) => …, […])` */
  const yerel = new Map<string, Islev>();
  const topla = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name) yerel.set(n.name.text, n);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const f = ts.isCallExpression(n.initializer) ? n.initializer.arguments[0] : n.initializer;
      if (f && islevMi(f)) yerel.set(n.name.text, f);
    }
    n.forEachChild(topla);
  };
  topla(k);

  /**
   * Ad, onu saran bir işlevin parametresi mi (`{ onKaydet }` da); `new Promise((r) => …)`'in kendi parametresi değil. Sonucu
   * beklenmeyen çağrı (`onEklendi(id)`) haber vermektir, sayılmaz
   */
  const parametre = (ad: string, n: ts.CallExpression): boolean => {
    if (!ts.isAwaitExpression(n.parent) && !ts.isPropertyAccessExpression(n.parent) && !ts.isReturnStatement(n.parent) && !ts.isArrowFunction(n.parent)) return false;
    const adi = (x: ts.BindingName): boolean => (ts.isIdentifier(x) ? x.text === ad : ts.isObjectBindingPattern(x) && x.elements.some((e) => adi(e.name)));
    for (let p: ts.Node | undefined = n; p; p = p.parent) if (islevMi(p) && p.parameters.some((x) => adi(x.name))) return !ts.isNewExpression(p.parent);
    return false;
  };
  /** İfadede çağrılan eylemler, dosyanın kendi işlevlerinin içindekiler de */
  const cagrilar = (kok: ts.Node, gezilen: ReadonlySet<Islev> = new Set()): string[] => {
    const l: string[] = [];
    const gez = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        // Kendi işleyicisi olan zincir ayrıca okunur
        if (gezilen.size && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "catch") return;
        if (ts.isIdentifier(n.expression)) {
          const ad = n.expression.text;
          if (ATMAZ.has(ad)) return;
          const f = yerel.get(ad);
          if (eylemler.has(ad) || parametre(ad, n)) l.push(ad);
          else if (f?.body && !gezilen.has(f)) l.push(...cagrilar(f.body, new Set([...gezilen, f])));
        } else if (ts.isParenthesizedExpression(n.expression)) {
          // (isaret ? birinciEylem : ikinciEylem)(…)
          const ic = (x: ts.Node): void => void (ts.isIdentifier(x) && eylemler.has(x.text) ? l.push(x.text) : x.forEachChild(ic));
          ic(n.expression);
        }
      }
      // İç try kendi catch'iyle ayrıca okunur
      if (ts.isTryStatement(n) && n !== kok.parent) return;
      n.forEachChild(gez);
    };
    gez(kok);
    return l;
  };
  /** Hata cümlesini kuran işleve ulaşıyor mu: doğrudan, dosyanın kendi yardımcısının parametresiyle ya da çağırana atılarak */
  const kullanir = (ad: ts.BindingName | undefined, govde: ts.Node, gezilen: ReadonlySet<Islev> = new Set()): boolean => {
    if (!ad || !ts.isIdentifier(ad)) return false;
    const hata = (n: ts.Node): boolean => ts.isIdentifier(n) && n.text === ad.text;
    let okunur = false;
    const gez = (n: ts.Node): void => {
      if (ts.isThrowStatement(n) && hata(n.expression)) okunur = true;
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const f = yerel.get(n.expression.text);
        if (CEVIREN.has(n.expression.text)) okunur ||= n.arguments.some(hata);
        else if (f?.body && !gezilen.has(f)) n.arguments.forEach((x, i) => (okunur ||= hata(x) && kullanir(f.parameters[i]?.name, f.body!, new Set([...gezilen, f]))));
      }
      n.forEachChild(gez);
    };
    gez(govde);
    return okunur;
  };

  const cikan: DusenHata[] = [];
  const ekle = (n: ts.Node, l: string[]) => l.forEach((eylem) => cikan.push({ dosya, eylem, satir: k.getLineAndCharacterOfPosition(n.getStart()).line + 1 }));
  const gez = (n: ts.Node): void => {
    if (ts.isTryStatement(n) && n.catchClause && !kullanir(n.catchClause.variableDeclaration?.name, n.catchClause.block)) ekle(n, cagrilar(n.tryBlock));
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && (n.expression.name.text === "catch" || (n.expression.name.text === "then" && n.arguments.length > 1))) {
      const f = n.arguments[n.arguments.length - 1];
      if (islevMi(f) && f.body && !kullanir(f.parameters[0]?.name, f.body)) ekle(n, cagrilar(n.expression.expression));
    }
    n.forEachChild(gez);
  };
  gez(k);
  return cikan;
}

/** Mağaza ekranlarının hepsi, dosya ve satır sırasıyla */
export const yazmaHatalari = (): DusenHata[] =>
  readdirSync(KOK)
    .filter((d) => /\.tsx?$/.test(d))
    .sort()
    .flatMap((d) => dosyaninHatalari(d, readFileSync(join(KOK, d), "utf8")));
