// Suspense'in yedeği (`fallback`) sayfanın içeriğini taşımaz: iskelet ve başlık çizer. Yedekte içerikten sonra biten bir
// parça varsa React (19.3) onu içeriğin ardından gönderir; tarayıcı yedeği o arada kaldırdıysa parçanın yeri yoktur ve
// React'in satır içi betiği "Cannot read properties of null (reading 'parentNode')" atar. Sayfa tamdır ama bazı açılışlarda
// Ayarlar › Hata kaydı'na satır yazılır, asıl hatalar arasında kaybolur (docs/HATA-KAYDI.md § 1).
//
// Buradaki kural bunun tek biçimini arar: içeriğin verisini ya da kendisini yineleyen yedek (Yardım'ın soru listesi böyleydi).
// Kaynaktaki ifadeleri yazıldıkları gibi karşılaştırır; başka adla ya da başka türlü yazılmış aynı veriyi ve geç biten
// parçanın öteki nedenlerini (yedekte verisini kendisi okuyan ya da kodu o an yüklenen bileşen) görmez.
//
// Çalıştırma: npx tsx --test tests/yukleme-yedegi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import ts from "typescript";

/**
 * Yedekte de içerikte de geçebilenler: sayfa başlığı ve değerleri (başlık yer kaymasın diye yedekte de aynıdır; `modpos`
 * başlıktaki tek cümledir, src/components/panel/kasa-text.tsx) ve veri olmayan sabitler
 */
const SERBEST = new Set(["baslik", "dil", "isTuru", "role", "path", "title", "description", "more", "modpos", "null", "true", "false", "undefined"]);

/** `<Suspense fallback={…}>` yerleri: yedekte ve çocuklarda geçen ifadeler, prop (`ad={ifade}`) ya da çocuk (`{ifade}`) */
function sinirlar(f: string, metin = readFileSync(f, "utf8")) {
  const kaynak = ts.createSourceFile(f, metin, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: { yer: string; yedek: string; yedekte: string[]; icerikte: string[] }[] = [];
  const ifadeler = (kok: ts.Node): string[] => {
    const p: string[] = [];
    const gez = (n: ts.Node): void => {
      if (ts.isJsxExpression(n) && n.expression && !ts.isLiteralExpression(n.expression)) {
        const ad = ts.isJsxAttribute(n.parent) ? n.parent.name.getText() : "";
        const ifade = n.expression.getText();
        if (!SERBEST.has(ad) && !SERBEST.has(ifade)) p.push(ifade);
      }
      ts.forEachChild(n, gez);
    };
    gez(kok);
    return p;
  };
  const gez = (n: ts.Node): void => {
    if (ts.isJsxElement(n) && n.openingElement.tagName.getText() === "Suspense") {
      const yedek = n.openingElement.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === "fallback");
      const satir = kaynak.getLineAndCharacterOfPosition(n.getStart()).line + 1;
      if (yedek?.initializer) out.push({ yer: `${f}:${satir}`, yedek: yedek.initializer.getText(), yedekte: ifadeler(yedek.initializer), icerikte: n.children.flatMap(ifadeler) });
    }
    ts.forEachChild(n, gez);
  };
  gez(kaynak);
  return out;
}

/** Yedeğin içerikten yinelediği ifadeler; yedekte liste kurulması da sayılır */
const yinelenen = (s: ReturnType<typeof sinirlar>[number]) => [...s.yedekte.filter((p) => s.icerikte.includes(p)), ...(/\.map\(/.test(s.yedek) ? [".map("] : [])];

test("panelde hiçbir Suspense yedeği içeriğin ifadesini yinelemez, liste kurmaz", () => {
  const hepsi = (readdirSync("src", { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).flatMap((f) => sinirlar(`src/${f}`));
  assert.ok(hepsi.length > 150, `${hepsi.length} sınır okundu`);
  for (const s of hepsi) assert.deepEqual(yinelenen(s), [], `${s.yer}: yedek içerikle aynı şeyi çiziyor; iskelet verin`);
});

test("kural: içerik yedekte prop, değişken ya da çocuk olarak yinelenirse yakalanır; başlık ve iskelet serbesttir", () => {
  const bak = (jsx: string) => sinirlar("ornek.tsx", `const x = ${jsx};`).map(yinelenen);
  assert.deepEqual(bak("<Suspense fallback={<ListeYedegi groups={faq} />}><Liste groups={faq} /></Suspense>"), [["faq"]]);
  assert.deepEqual(bak("<Suspense fallback={<ListeYedegi gruplar={faq} />}><Liste groups={faq} /></Suspense>"), [["faq"]], "prop'un adı başka");
  assert.deepEqual(bak("<Suspense fallback={liste}>{liste}</Suspense>"), [["liste"]], "öğe değişkende");
  assert.deepEqual(bak("<Suspense fallback={<div>{ciz(faq)}</div>}><Kart>{ciz(faq)}</Kart></Suspense>"), [["ciz(faq)"]], "çocuk ifade");
  assert.deepEqual(bak("<Suspense fallback={<ul>{faq.map(satir)}</ul>}><Liste /></Suspense>"), [[".map("]], "yedekte liste");
  assert.deepEqual(bak("<Suspense fallback={<>{baslik}<PageSkeleton rows={8} /></>}><Kapi path={YOL} baslik={baslik}><Icerik dil={dil} rows={8} /></Kapi></Suspense>"), [[]]);
  assert.deepEqual(bak("<Suspense fallback={null}><Kart dugme={null} /></Suspense>"), [[]]);
});
