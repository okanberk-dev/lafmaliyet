// Mağaza ekranlarında (src/components/magaza) sunucu eyleminin hatasını düşüren yerler: `.catch(() => null)` ve hatasını okumayan
// `catch { … }`. Yazan eylemin hatası böyle düşünce ekran nedenini de kaydın yapılmış olabileceğini de söyleyemez
// (tests/uyari-magaza-ekranlari.test.ts). Eylem doğrudan ("@/server/actions/…" importu) ya da işlevin parametresi olarak
// (`is().catch(() => null)`) çağrılmış olabilir. `eylemSonucu(() => eylem(…))` içindeki çağrı atmaz, sayılmaz.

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
const islevMi = (n: ts.Node): n is Islev => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n);

function dosyaninHatalari(dosya: string, metin: string): DusenHata[] {
  const k = ts.createSourceFile(dosya, metin, ts.ScriptTarget.Latest, true, dosya.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const eylemler = new Set<string>();
  for (const s of k.statements)
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text.startsWith("@/server/actions/") && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings) && !s.importClause.isTypeOnly)
      for (const e of s.importClause.namedBindings.elements) if (!e.isTypeOnly) eylemler.add(e.name.text);

  /** Ad, onu saran bir işlevin (düz) parametresi mi; `new Promise((r) => …)`'in kendi parametresi değil */
  const parametre = (ad: string, n: ts.Node): boolean => {
    for (let p: ts.Node | undefined = n; p; p = p.parent) if (islevMi(p) && p.parameters.some((x) => ts.isIdentifier(x.name) && x.name.text === ad)) return !ts.isNewExpression(p.parent);
    return false;
  };
  /** İfadede çağrılan eylemler; `eylemSonucu`, `adim` ve `tryAction` atmaz */
  const cagrilar = (kok: ts.Node): string[] => {
    const l: string[] = [];
    const gez = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        if (ts.isIdentifier(n.expression)) {
          const ad = n.expression.text;
          if (["eylemSonucu", "adim", "tryAction"].includes(ad)) return;
          if (eylemler.has(ad) || parametre(ad, n)) l.push(ad);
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
  /** Hatayı okumayan işleyici: `() => null`, `catch { … }`, adını verip kullanmayan ya da yalnız Next'e geri atan */
  const kullanir = (ad: ts.BindingName | undefined, govde: ts.Node): boolean => {
    if (!ad || !ts.isIdentifier(ad)) return false;
    let okunur = false;
    const gez = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "unstable_rethrow") return;
      if (ts.isIdentifier(n) && n.text === ad.text) okunur = true;
      else n.forEachChild(gez);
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
