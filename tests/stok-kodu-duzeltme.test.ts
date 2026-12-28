// Kayıtlı stok kodlarının sonundaki noktayı temizleme planı (docs/PERAKENDE-KATALOG.md §10.17): saf plan, geri alma listesi ve
// betiğin seçenekleri. Yazım: tests/stok-kodu-duzeltme-db.test.ts. Kodlar ve adlar uydurmadır.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { geriListesiOku, kodDuzeltmeOzu, kodDuzeltmePlani, type KodUrunu } from "../src/lib/perakende/stok-kodu-duzeltme";

const u = (id: number, sku: string | null, o: Partial<KodUrunu> = {}): KodUrunu => ({ id, rev: 1, ad: `Deneme ${id}`, barkod: null, sku, arsivde: false, ...o });

test("plan: yalnız sondaki nokta temizlenir; noktasız kod, iç nokta, yalnız nokta ve kodsuz ürün listede yok", () => {
  const p = kodDuzeltmePlani([u(3, "9XTST0003. ."), u(1, "9XTST0001."), u(2, "9XTST0002"), u(4, "9XTST.0004"), u(5, "."), u(6, null)]);
  assert.deepEqual(p.duzeltilecek.map((x) => [x.id, x.eski, x.yeni]), [
    [1, "9XTST0001.", "9XTST0001"],
    [3, "9XTST0003. .", "9XTST0003"],
  ]);
  assert.deepEqual([p.urun, p.cakisan.length, p.arsivdeNoktali], [6, 0, 0]);
});

test("plan: çakışan kodların ikisine de dokunulmaz; iki noktalı yazım, arşivdeki ürün ve başka ürünün barkodu da çakışmadır", () => {
  const p = kodDuzeltmePlani([
    u(1, "9XTST0001."),
    u(2, "9XTST0001"),
    u(3, "9XTST0002."),
    u(4, "9XTST0002.."),
    u(5, "9XTST0003."),
    u(6, "9XTST0003", { arsivde: true }),
    u(7, "4000000000017."),
    u(8, null, { barkod: "4000000000017" }),
    u(9, "4000000000024.", { barkod: "4000000000024" }), // kendi barkodu: çakışma değil
    u(10, "9XTST0010.", { arsivde: true }),
  ]);
  assert.deepEqual(p.duzeltilecek.map((x) => x.id), [9]);
  assert.deepEqual(p.cakisan.map((x) => [x.id, x.neden, x.digerleri.map((d) => d.id)]), [
    [1, "ayni_kod", [2]],
    [3, "ayni_kod", [4]],
    [4, "ayni_kod", [3]],
    [5, "ayni_kod", [6]],
    [7, "barkod", [8]],
  ]);
  assert.equal(p.arsivdeNoktali, 1);
});

test("plan: noktasız kod başka ürünün barkoduna denk biçimle de çakışır (12, 13 ve 14 hane)", () => {
  // 12 haneli kod, 13 haneli barkodun baştaki sıfırsız yazımıdır: okutma ikisini aynı ürün sayar
  for (const [kod, barkod] of [["400000000015.", "0400000000015"], ["0400000000015.", "400000000015"], ["400000000015.", "00400000000015"]]) {
    const p = kodDuzeltmePlani([u(1, kod), u(2, "9XTST0002", { barkod })]);
    assert.deepEqual([p.duzeltilecek.length, p.cakisan.map((x) => [x.id, x.neden, x.digerleri.map((d) => d.id)])], [0, [[1, "barkod", [2]]]], `${kod} ile ${barkod}`);
  }
  // Kendi barkodunun denki çakışma değildir; uzunluğu GTIN olmayan sayı yalnız birebir karşılaştırılır
  const p = kodDuzeltmePlani([u(1, "400000000015.", { barkod: "0400000000015" }), u(2, "12345."), u(3, null, { barkod: "0012345" })]);
  assert.deepEqual(p.duzeltilecek.map((x) => x.id), [1, 2]);
});

test("özet: ürün, sürüm, kod ya da çakışma değişince değişir; ürünlerin sırasından etkilenmez", () => {
  const liste = [u(1, "9XTST0001."), u(2, "9XTST0002.")];
  const ozet = kodDuzeltmeOzu(kodDuzeltmePlani(liste));
  assert.equal(kodDuzeltmeOzu(kodDuzeltmePlani([...liste].reverse())), ozet);
  assert.notEqual(kodDuzeltmeOzu(kodDuzeltmePlani([{ ...liste[0], rev: 2 }, liste[1]])), ozet);
  assert.notEqual(kodDuzeltmeOzu(kodDuzeltmePlani([...liste, u(3, "9XTST0001")])), ozet);
});

test("geri alma listesi: biçimi tutmayan, nokta dışında kod değiştiren ya da ürünü yineleyen liste okunmaz", () => {
  const satir = { id: 1, eski: "9XTST0001.", yeni: "9XTST0001" };
  assert.deepEqual(geriListesiOku({ sube: "kisumu", satirlar: [satir] }), { sube: "kisumu", satirlar: [satir] });
  for (const v of [null, {}, { sube: 1, satirlar: [] }, { sube: "k", satirlar: [{ ...satir, yeni: "9XTST0009" }] }, { sube: "k", satirlar: [{ ...satir, id: "1" }] }, { sube: "k", satirlar: [satir, satir] }]) {
    assert.equal(geriListesiOku(v), null, JSON.stringify(v));
  }
});

test("betik: varsayılan kuru çalışma; yazmak için kuru çalışmanın özeti ve liste dosyası şart", async () => {
  const { parseNoktaArgs } = await import("../scripts/stok-kodu-noktasi");
  const ozet = "a".repeat(64);
  assert.deepEqual(parseNoktaArgs(["--sube", "kisumu"]), { tur: "onizle", sube: "kisumu" });
  assert.deepEqual(parseNoktaArgs(["--sube", "kisumu", "--uygula", ozet, "--liste", "geri.json"]), { tur: "uygula", sube: "kisumu", ozet, liste: "geri.json" });
  assert.deepEqual(parseNoktaArgs(["--geri-al", "geri.json"]), { tur: "geri-al", dosya: "geri.json", uygula: false });
  assert.deepEqual(parseNoktaArgs(["--geri-al", "geri.json", "--uygula"]), { tur: "geri-al", dosya: "geri.json", uygula: true });
  for (const x of [[], ["--uygula"], ["--sube", "k", "--uygula"], ["--sube", "k", "--uygula", "evet", "--liste", "x"], ["--sube", "k", "--uygula", ozet], ["--sube", "k", "--liste", "x"], ["--sube", "k", "--hepsi"], ["--geri-al", "x", "--sube", "k"]]) {
    assert.throws(() => parseNoktaArgs(x), /Kullanım/, x.join(" "));
  }
});

test("betik dışında hiçbir yer düzeltmeyi çağırmaz: ekran, eylem, zamanlayıcı ve göç yok", () => {
  const gez = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? gez(join(d, e.name)) : /\.(ts|tsx|mjs|sql)$/.test(e.name) ? [join(d, e.name)] : []));
  const cagiran = [...gez("src"), ...gez("scripts"), ...gez("drizzle")].filter((f) => /stokKoduDuzeltme(Uygula|GeriAl)/.test(readFileSync(f, "utf8"))).sort();
  assert.deepEqual(cagiran, ["scripts/stok-kodu-noktasi.ts", "src/server/perakende/stok-kodu-duzeltme.ts"]);
  assert.doesNotMatch(readFileSync("package.json", "utf8"), /stok-kodu-noktasi/);
});
