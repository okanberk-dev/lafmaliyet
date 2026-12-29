// Bekleyen okutmaların sonuç cümleleri (docs/MAGAZA-STOK.md › Bekleyen barkod): iki dilde, beklenen ve stok geçmez

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { eslesmeMetinleri } from "../src/lib/perakende/eslesme-metin";
import { yeniUrunYolu } from "../src/lib/perakende/magaza-ekranlari";
import { fisMetinleri } from "../src/lib/perakende/mal-kabul-metin";
import { seyreltici } from "../src/lib/perakende/sayim-sozluk";

test("eşleşme cümleleri: bağlanan, kapanmış belgede kalan ve söylenecek yok", () => {
  const bag = { okutma: 12, belge: 2, urun: 1, kapali: [], kapaliFazla: 0 };
  assert.deepEqual(eslesmeMetinleri(bag, "tr", "urun"), ["Bekleyen 12 okutma 2 belgede bu ürüne eşleşti."]);
  assert.deepEqual(eslesmeMetinleri({ ...bag, okutma: 1, belge: 1 }, "en", "urun"), ["1 waiting scan in 1 document matched to this product."]);
  assert.deepEqual(eslesmeMetinleri({ ...bag, okutma: 1200, urun: 40 }, "en", "urun"), ["1,200 waiting scans in 2 documents matched to 40 products."]);
  const kapali = { okutma: 0, belge: 0, urun: 0, kapali: [{ barkod: "8680000000013", belgeId: 8, tur: "sayim" as const }], kapaliFazla: 3 };
  assert.deepEqual(eslesmeMetinleri(kapali, "tr", "urun"), ["8680000000013 kodu #8 sayımında okutulmuştu ama belge kapandığı için stoğa girmedi.", "Kapanmış belgelerde kalan 3 kod daha stoğa girmedi."]);
  assert.deepEqual(eslesmeMetinleri(kapali, "en", "urun"), ["8680000000013 was scanned in count #8, but that document is closed, so it didn't go into stock.", "3 more codes in closed documents didn't go into stock."]);
  assert.deepEqual(eslesmeMetinleri({ ...kapali, toplanir: true }, "tr", "aktarma").at(-1), "Onaylanmış sayımda kalan adetler, sayım listesindeki “Sayımları topla” ile stoğa alınabilir.");
  assert.deepEqual(eslesmeMetinleri({ ...kapali, toplanir: true }, "en", "aktarma").at(-1), "Units left in an approved count can be added to stock with “Add up counts” in the counts list.");
  assert.deepEqual(eslesmeMetinleri(undefined, "tr", "urun"), []);
});

test("içe aktarmanın sonucunda tek ürün de sayısıyla yazılır (ekranda adı geçmez)", () => {
  const bag = { okutma: 12, belge: 2, urun: 1, kapali: [], kapaliFazla: 0 };
  assert.deepEqual(eslesmeMetinleri(bag, "tr", "aktarma"), ["Bekleyen 12 okutma 2 belgede 1 ürüne eşleşti."]);
  assert.deepEqual(eslesmeMetinleri(bag, "en", "aktarma"), ["12 waiting scans in 2 documents matched to 1 product."]);
});

test("barkodu değişince ürününü yitiren okutmaların sayısı söylenir; başka eşleşme olmasa da", () => {
  const e = { okutma: 0, belge: 0, urun: 0, kapali: [], kapaliFazla: 0, bekleyen: 1200 };
  for (const yer of ["aktarma", "urun"] as const) {
    assert.deepEqual(eslesmeMetinleri(e, "tr", yer), ["Daha önce eşleşmiş 1.200 okutma ürününü yitirdi ve yeniden beklemeye döndü. Ürünün eski barkodu ya da stok kodu hâlâ kullanılıyorsa geri yazın."]);
    assert.deepEqual(eslesmeMetinleri({ ...e, bekleyen: 1 }, "en", yer), ["1 scan matched earlier lost its product and went back to waiting. If the old barcode or stock code is still in use, put it back on the product."]);
    assert.deepEqual(eslesmeMetinleri(e, "en", yer), ["1,200 scans matched earlier lost their product and went back to waiting. If the old barcode or stock code is still in use, put it back on the product."]);
  }
  assert.equal(eslesmeMetinleri({ ...e, okutma: 2, belge: 1, urun: 1 }, "tr", "aktarma").length, 2);
});

test("adetle satılmayan ürünün okutması neden bekliyor", () => {
  const e = { okutma: 0, belge: 0, urun: 0, kapali: [], kapaliFazla: 0, adetsiz: ["8680000000013"], adetsizFazla: 2 };
  assert.deepEqual(eslesmeMetinleri(e, "tr", "urun"), ["8680000000013 kodunun okutmaları bekliyor: ürün adetle satılmadığı için (metre, kilo) eşleşmez. Okutmayı geri alın; satış birimi yanlışsa düzeltin.", "Aynı nedenle 2 kod daha bekliyor."]);
  assert.deepEqual(eslesmeMetinleri(e, "en", "aktarma"), ["Scans of 8680000000013 are still waiting: the product isn't sold by the piece (metre, kilo), so they can't be matched. Undo them, or correct the unit if it's wrong.", "2 more codes are waiting for the same reason."]);
  for (const dil of ["tr", "en"] as const) assert.match(fisMetinleri(dil).engel({ kod: "bilinmeyen", sayi: 1 }), /metre, kilo/, "Tamamla'nın engeli de söyler");
});

test("sözlük yenilemesi seyreltilir ama düşmez: aradaki istek sürenin sonunda bir kez çalışır", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  let n = 0;
  const s = seyreltici(30_000);
  const say = () => void n++;
  s.iste(say);
  assert.equal(n, 1, "ilk istek hemen");
  t.mock.timers.tick(12_000);
  s.iste(say);
  s.iste(say);
  assert.equal(n, 1);
  t.mock.timers.tick(17_999);
  assert.equal(n, 1);
  t.mock.timers.tick(1);
  assert.equal(n, 2, "ertelenen istek düşmedi");
  s.iste(say);
  s.birak();
  t.mock.timers.tick(60_000);
  assert.equal(n, 2, "ekrandan ayrılınca iptal");
  s.iste(say);
  assert.equal(n, 3);
});

test("art arda iki Ürün ekle: her barkodun kendi formu var, kaydedilen form sayfa gizlenince boşalır", () => {
  const oku = (p: string) => readFileSync(p, "utf8");
  assert.match(oku("src/app/panel/magaza/urunler/yeni/page.tsx"), /<YeniUrunFormu\s+key=\{barkod\}/);
  const form = oku("src/components/magaza/urun-formu.tsx");
  assert.match(form, /useLayoutEffect\(\s*\(\) => \(\) => \{\s*if \(!eklendi\.current\) return;[\s\S]*?setSira\(/);
  assert.match(form, /onEklendi\?\.\(\);\s*router\.push\(/);
});

test("bilinmeyen barkodun yeni ürün adresi barkodu kaçışlar", () => {
  assert.equal(yeniUrunYolu("AB 1/2"), "/panel/magaza/urunler/yeni?barkod=AB%201%2F2");
});

test("arşivden almanın eşleşme sonucu ürünün sayfasına bırakılır", () => {
  const oku = (p: string) => readFileSync(p, "utf8");
  assert.match(oku("src/server/actions/magaza-urun.ts"), /arsivde: !!r\.deger\.arsivlendi, \.\.\.\(r\.deger\.eslesme \? \{ eslesme: r\.deger\.eslesme \}/);
  assert.match(oku("src/components/magaza/urun-arsiv.tsx"), /eslesmeyiBirak\(id, r\.eslesme\);\s+setAcik\(false\);\s+router\.refresh\(\)/);
});
