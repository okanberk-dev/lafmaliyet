// Kapanmış belgeye gelip yazılmayan okutmaların kaydı, saf kural (src/lib/perakende/yazilmayan-okutma.ts;
// docs/MAGAZA-STOK.md › Yazılmayan okutmalar): cihaz başına her barkod bir kez ve toplam adediyle; aynı gönderim yeniden
// gelince artmaz; barkod düşmez; iz sınırlı.

import assert from "node:assert/strict";
import { test } from "node:test";

import { YAZILMAYAN_IZ_EN_COK, yazilmayanEkle, type YazilmayanOkutma } from "../src/lib/perakende/yazilmayan-okutma";

const AN = "2026-12-20T09:00:00.000Z";
const SONRA = "2026-12-20T10:00:00.000Z";
const okutma = (iz: string, barkod: string | null, adet = 1, urunId: number | null = null): YazilmayanOkutma => ({ iz, barkod, urunId, adet });
const gonder = (okutmalar: YazilmayanOkutma[], cihaz = "telefon-1", an = AN) => ({ cihaz, cihazAdi: "Zebra 1", an, okutmalar });

test("her barkod bir kez, adedi toplam; başka cihaz ayrı; geri alma düşer", () => {
  const a = yazilmayanEkle(undefined, gonder([okutma("1", "111", 1, 7), okutma("2", "222", 5), okutma("3", "111", 2, 7), okutma("4", null, 3, 9)]));
  assert.deepEqual(a, [{ cihaz: "telefon-1", cihazAdi: "Zebra 1", an: AN, satirlar: [["111", 7, 3], ["222", null, 5], [null, 9, 3]], kimlikler: ["1", "2", "3", "4"] }]);
  const b = yazilmayanEkle(a!, gonder([okutma("5", "111", -1, 7), okutma("6", "222", 1, 8)], "telefon-1", SONRA));
  assert.deepEqual(b![0].satirlar, [["111", 7, 2], ["222", 8, 6], [null, 9, 3]], "sonradan tanınan barkodun ürünü yazılır");
  assert.equal(b![0].an, SONRA);
  const c = yazilmayanEkle(b!, gonder([okutma("7", "111")], "telefon-2"));
  assert.deepEqual(c!.map((x) => [x.cihaz, x.satirlar.length]), [["telefon-1", 3], ["telefon-2", 1]]);
  assert.deepEqual(a![0].satirlar[0], ["111", 7, 3], "önceki kayıt değiştirilmez");
});

test("yeniden gelen gönderim iki kez sayılmaz; yarısı yeni gönderimin yalnız yenisi eklenir", () => {
  const g = gonder([okutma("1", "111"), okutma("2", "222")]);
  const a = yazilmayanEkle(undefined, g)!;
  assert.equal(yazilmayanEkle(a, g), null);
  assert.deepEqual(yazilmayanEkle(a, gonder([okutma("2", "222"), okutma("3", "222")]))![0].satirlar, [["111", null, 1], ["222", null, 2]]);
  assert.equal(yazilmayanEkle(a, gonder([])), null);
});

test("kayıt gönderimle büyümez, barkod düşmez: 30.000 okutmada iz sınırda, 6.000 barkodun hepsi ve adedi duruyor", () => {
  let k = yazilmayanEkle(undefined, gonder([okutma("ilk", "ilk")]));
  for (let i = 0; i < 150; i++) k = yazilmayanEkle(k!, gonder(Array.from({ length: 200 }, (_, j) => okutma(`${i}-${j}`, `kod-${(i * 200 + j) % 6000}`))));
  assert.equal(k!.length, 1);
  assert.equal(k![0].kimlikler.length, YAZILMAYAN_IZ_EN_COK);
  assert.equal(k![0].satirlar.length, 6001);
  assert.equal(k![0].satirlar.reduce((t, x) => t + x[2], 0), 30_001);
  assert.deepEqual(k![0].satirlar[0], ["ilk", null, 1]);
});
