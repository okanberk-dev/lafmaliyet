// Hangi iş hangi alanı sorabilir: önizlemelerin kaynağından okunur. İş tablosunun (preview.ts › ONIZLEMELER) her satırından başlayıp
// adı geçen üst düzey işlev ve sabitlere iner; yolda `question("alan", …)` ve `{ field: "alan", text… }` arar. Ada göre iner (tip
// çözmez): aynı adlı iki işlevden ikisine de bakar, yani fazlasını bulur, eksik bırakmaz.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import ts from "typescript";

const KOK = path.resolve(import.meta.dirname, "../..");
const dosyalar = (): string[] => [
  ...readdirSync(path.join(KOK, "src/server/assistant-ops"))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => path.join(KOK, "src/server/assistant-ops", f)),
  path.join(KOK, "src/lib/assistant/ambiguity.ts"),
];

const TABLO = "ONIZLEMELER";

interface Parca {
  anar: Set<string>;
  alanlar: Set<string>;
}

const yazi = (n: ts.Node | undefined): string | null => (n && ts.isStringLiteralLike(n) ? n.text : null);

/** Yazılı ad ya da parametrenin türünde sayılan adlar (`alan: "kategori" | "sayimGrubu"`) */
function alanAdlari(n: ts.Expression): string[] {
  const ad = yazi(n);
  if (ad) return [ad];
  for (let u: ts.Node | undefined = n; ts.isIdentifier(n) && u; u = u.parent) {
    const tip = ts.isFunctionLike(u) ? u.parameters.find((x) => x.name.getText() === n.text)?.type : undefined;
    if (tip) return [...tip.getText().matchAll(/"(\w+)"/g)].map((x) => x[1]);
  }
  return [];
}

function oku(dugum: ts.Node, p: Parca) {
  const gez = (n: ts.Node): void => {
    if (ts.isIdentifier(n)) p.anar.add(n.text);
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "question") {
      const alan = yazi(n.arguments[0]);
      if (alan) p.alanlar.add(alan);
      else if (!n.arguments[0]?.getText().endsWith(".field")) throw new Error(`Sorunun alanı okunamadı: ${n.getText().slice(0, 80)}`);
    }
    if (ts.isObjectLiteralExpression(n)) {
      const oz = (ad: string) => n.properties.find((x) => x.name?.getText() === ad);
      const alan = oz("field");
      if (alan && oz("text") && ts.isPropertyAssignment(alan)) {
        const adlar = alanAdlari(alan.initializer);
        if (!adlar.length) throw new Error(`Sorunun alanı okunamadı: ${n.getText().slice(0, 80)}`);
        for (const ad of adlar) p.alanlar.add(ad);
      }
    }
    ts.forEachChild(n, gez);
  };
  gez(dugum);
}

/** İş → sorabileceği alanlar */
export function soruAlanlari(): Map<string, Set<string>> {
  const parcalar = new Map<string, Parca[]>();
  const isler = new Map<string, Parca>();
  const tablolar = new Map<string, ts.ObjectLiteralExpression>();
  const parca = (n: ts.Node): Parca => {
    const p: Parca = { anar: new Set(), alanlar: new Set() };
    oku(n, p);
    return p;
  };
  const ekle = (ad: string, n: ts.Node) => parcalar.set(ad, [...(parcalar.get(ad) ?? []), parca(n)]);
  for (const dosya of dosyalar()) {
    const kaynak = ts.createSourceFile(dosya, readFileSync(dosya, "utf8"), ts.ScriptTarget.Latest, true);
    for (const s of kaynak.statements) {
      if (ts.isFunctionDeclaration(s) && s.name) ekle(s.name.text, s);
      if (!ts.isVariableStatement(s)) continue;
      for (const d of s.declarationList.declarations) {
        const ad = d.name.getText();
        const deger = d.initializer && ts.isSatisfiesExpression(d.initializer) ? d.initializer.expression : d.initializer;
        if (deger && ts.isObjectLiteralExpression(deger)) tablolar.set(ad, deger);
        ekle(ad, d);
      }
    }
  }
  /** Tablonun satırları; içine açılan tablolarınki de (`...GIDER_ONIZLEMELER`) */
  const satirlar = (ad: string): void => {
    // Tabloya sonra inilmez: her iş bütün işlere ulaşırdı
    parcalar.delete(ad);
    for (const x of tablolar.get(ad)?.properties ?? assert.fail(`Tablo bulunamadı: ${ad}`)) {
      if (ts.isSpreadAssignment(x)) satirlar(x.expression.getText());
      else isler.set(x.name!.getText(), parca(x));
    }
  };
  satirlar(TABLO);
  const topla = (is: Parca): Set<string> => {
    const gorulen = new Set([is]);
    for (const p of gorulen) for (const ad of p.anar) for (const x of parcalar.get(ad) ?? []) gorulen.add(x);
    return new Set([...gorulen].flatMap((p) => [...p.alanlar]));
  };
  return new Map([...isler].map(([ad, p]) => [ad, topla(p)]));
}
