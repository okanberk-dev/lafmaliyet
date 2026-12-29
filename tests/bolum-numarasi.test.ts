// Bölümün adını sistem verir (docs/MAGAZA-STOK.md › Bölüm adları): "1. bölüm", "2. bölüm"… Sıradaki numara yerin bütün
// bölümlerine bakar; verilmiş numara ikinci kez önerilmez, eski sayımlara ayrılan numara atlanır.

import assert from "node:assert/strict";
import { test } from "node:test";

import { bolumNumarasi, HAZIR_BOLUM, numaraliBolum, siradakiNumaralar, taninanNumaralar } from "../src/lib/perakende/bolum-numarasi";
import { BOLUM_AD_EN_COK } from "../src/lib/perakende/depo-bolumu";
import { sayimToplaMetinleri } from "../src/lib/perakende/sayim-topla-metin";

test("ad iki dilde de Sayımları topla'nınkiyle aynıdır", () => {
  for (const dil of ["tr", "en"] as const) for (const n of [1, 4, 27]) assert.equal(numaraliBolum(dil, n), sayimToplaMetinleri(dil).bolumAdi(n));
  assert.equal(numaraliBolum("tr", 4), "4. bölüm");
  assert.equal(numaraliBolum("en", 4), "Section 4");
});

test("numara iki dilde, büyük küçük harfe ve boşluğa bakmadan okunur; başka ad numara taşımaz", () => {
  for (const [ad, n] of [["4. bölüm", 4], ["4. BÖLÜM", 4], [" 4.  bölüm ", 4], ["4.bölüm", 4], ["Section 4", 4], ["SECTION 4", 4], ["12. Bölüm", 12]] as const) assert.equal(bolumNumarasi(ad), n, ad);
  for (const ad of ["Vitrin", "4. koridor", "Bölüm", "4. bölüm arkası", "Section", "Section 4a", "0. bölüm", "2026. bölüm", "Kesit 4", ""]) assert.equal(bolumNumarasi(ad), null, ad);
  for (const dil of ["tr", "en"] as const) assert.equal(bolumNumarasi(numaraliBolum(dil, 999)), 999);
  assert.ok(numaraliBolum("tr", 999).length <= BOLUM_AD_EN_COK, "ad sınıra sığar");
});

test("bölümsüz yerde ilk üç numara hazırdır; sıradaki en küçük verilmemiş numaradır", () => {
  assert.equal(HAZIR_BOLUM, 3);
  assert.deepEqual(siradakiNumaralar(HAZIR_BOLUM, []), [1, 2, 3]);
  assert.deepEqual(siradakiNumaralar(1, [1, 2, 3]), [4]);
  // Önce ikincisi seçildiyse birincisi kaybolmaz
  assert.deepEqual(siradakiNumaralar(1, [2]), [1]);
  assert.deepEqual(siradakiNumaralar(1, [1, 2]), [3]);
  assert.deepEqual(siradakiNumaralar(2, [4, 1]), [2, 3]);
});

test("eski sayımlara ayrılan numara atlanır", () => {
  assert.deepEqual(siradakiNumaralar(HAZIR_BOLUM, [], [1, 2]), [3, 4, 5]);
  assert.deepEqual(siradakiNumaralar(1, [3], [1, 2]), [4]);
});

test("yerin numaraları: etkin, arşivdeki ve adı sonradan değişen bölümler", () => {
  const l = [{ ad: "Vitrin", eskiNumaralar: [1] }, { ad: "2. bölüm" }, { ad: "Section 3", eskiNumaralar: null }, { ad: "Kasa arkası" }, { ad: "7. bölüm", eskiNumaralar: [5] }];
  assert.deepEqual(taninanNumaralar(l), [1, 2, 3, 5, 7]);
  assert.deepEqual(siradakiNumaralar(1, taninanNumaralar(l)), [4]);
});
