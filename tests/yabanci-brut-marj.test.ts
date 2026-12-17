// Yabancı mağazada brüt marj (PN12, K-12a; docs/PARA-BICIMI.md › PN12, src/lib/yabanci-brut-marj.ts): mal maliyeti katalog
// ürününün alış fiyatı × satılan adet; maliyeti bilinmeyen satış ayrı sayılır ve brüt kâra maliyetsiz girmez. Saf kurallar:
// hesap, yıl toplamı, metinler, notun brüt cümlesi, bölümün tip koşulu ve satış birleştirmesinin bağı taşıması (kafe satırı
// alan almaz). Veritabanıyla ve ekranların çizimiyle: tests/yabanci-brut-marj-db.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { mergeSalesSources, type AsilposMonthLine } from "../src/lib/asilpos/sales";
import { paraBicimi } from "../src/lib/format";
import { bolumTipteAcik } from "../src/lib/sube-tipi";
import { bilinmeyenMaliyetMetni, yabanciBrutMarj, yabanciBrutMarjToplami, yabanciBrutNotu, type BrutMarjUrunu } from "../src/lib/yabanci-brut-marj";
import { kdvHaricNotu, YABANCI_BRUT_EKRANDA, YABANCI_BRUT_YERI } from "../src/lib/yabanci-rapor";

/** Katalog: 1 alış 400,00 (alt birimde 40000) %16; 2 alış girilmemiş; 3 alış 100,00 %0; 4 alış 0 girilmiş %16; 5 vergi kodu tanınmıyor */
const URUNLER = new Map<number, BrutMarjUrunu>([
  [1, { alis: 40_000, kdv: 0.16 }],
  [2, { alis: null, kdv: 0.16 }],
  [3, { alis: 10_000, kdv: 0 }],
  [4, { alis: 0, kdv: 0.16 }],
  [5, { alis: 10_000, kdv: null }],
]);

test("brüt marj: KDV hariç satış − alış fiyatı × adet, yalnız maliyeti bilinen parçalarla; bilinmeyen ayrı ve maliyetsiz girmez", () => {
  const m = yabanciBrutMarj(
    [
      // Bütünü bağlı, maliyetli: 5.800 ÷ 1,16 = 5.000; 5 × 400 = 2.000
      { qty: 5, revenue: 5_800, perakendeBaglari: [{ id: 1, qty: 5, revenue: 5_800 }] },
      // 4'ü alış fiyatsız ürüne bağlı, 1'i bağsız (reddedilen kimlik ya da kimliksiz gün): 2.500 bilinmeyen
      { qty: 5, revenue: 2_500, perakendeBaglari: [{ id: 2, qty: 4, revenue: 2_000 }] },
      // %0 ürün: 1.500 KDV hariç = 1.500; 10 × 100 = 1.000
      { qty: 10, revenue: 1_500, perakendeBaglari: [{ id: 3, qty: 10, revenue: 1_500 }] },
      // Hiç bağı olmayan satır (ModPOS listesi, hizmet, eski gün)
      { qty: 3, revenue: 900 },
    ],
    URUNLER,
  );
  assert.deepEqual(m, {
    ciro: 10_700,
    bilinen: { ciro: 7_300, net: 6_500, maliyet: 3_000, adet: 15 },
    brut: 3_500,
    marj: 3_500 / 6_500,
    bilinmeyen: { ciro: 3_400, kalem: 2, pay: 3_400 / 10_700 },
  });
  // Bilinmeyen maliyetsiz girseydi brüt kâr 6.500 + 2.500 ÷ 1,16 + 900 ÷ 1,16 − 3.000 olurdu; olmaz
  assert.notEqual(m.brut, 6_500 + 2_500 / 1.16 + 900 / 1.16 - 3_000);
});

test("brüt marj: 0 girilmiş alış fiyatı bilinir; vergi kodu tanınmayan, başka şubenin ya da olmayan ürün bilinmeyen; kuruş artığı kalan sayılmaz", () => {
  const m = yabanciBrutMarj(
    [
      { qty: 2, revenue: 232, perakendeBaglari: [{ id: 4, qty: 2, revenue: 232 }] },
      { qty: 1, revenue: 100, perakendeBaglari: [{ id: 5, qty: 1, revenue: 100 }] },
      // Katalogda olmayan kimlik (başka şubenin ürünü sorgudan gelmez)
      { qty: 1, revenue: 50, perakendeBaglari: [{ id: 99, qty: 1, revenue: 50 }] },
      // Parçalar satırın tamamı; kayan nokta artığı bağsız kalan sayılmaz
      { qty: 3, revenue: 0.1 + 0.2, perakendeBaglari: [{ id: 4, qty: 3, revenue: 0.3 }] },
    ],
    URUNLER,
  );
  assert.equal(m.bilinen.net, 200.26, "232 ÷ 1,16 = 200 ve 0,30 ÷ 1,16 = 0,26");
  assert.equal(m.bilinen.maliyet, 0);
  assert.equal(m.brut, 200.26);
  assert.equal(m.marj, 1);
  assert.deepEqual(m.bilinmeyen, { ciro: 150, kalem: 2, pay: 150 / 382.3 });
  // Alış fiyatı kuruşlu (Türkiye mağazası da aynı kural): 3 × 12,345 = 37,035 → alt birimde 3.704 (satırda yuvarlanır)
  const k = yabanciBrutMarj([{ qty: 3, revenue: 120, perakendeBaglari: [{ id: 6, qty: 3, revenue: 120 }] }], new Map([[6, { alis: 1_234.5, kdv: 0.2 }]]));
  assert.equal(k.bilinen.maliyet, 37.04);
  assert.equal(k.brut, 62.96, "100 − 37,04");
});

test("brüt marj: satışı ya da maliyeti bilinen satırı olmayan ay brüt kâr ve marj yok, bilinmeyen payı %100", () => {
  assert.deepEqual(yabanciBrutMarj([], URUNLER), { ciro: 0, bilinen: { ciro: 0, net: 0, maliyet: 0, adet: 0 }, brut: null, marj: null, bilinmeyen: { ciro: 0, kalem: 0, pay: null } });
  const yalniz = yabanciBrutMarj([{ qty: 777, revenue: 777_777 }], URUNLER);
  assert.equal(yalniz.brut, null);
  assert.equal(yalniz.marj, null);
  assert.deepEqual(yalniz.bilinmeyen, { ciro: 777_777, kalem: 1, pay: 1 });
});

test("yıl toplamı: tutarlar toplanır, marj ve pay toplamlardan; brütü olmayan ay toplamı bozmaz", () => {
  const a = yabanciBrutMarj([{ qty: 5, revenue: 5_800, perakendeBaglari: [{ id: 1, qty: 5, revenue: 5_800 }] }], URUNLER);
  const b = yabanciBrutMarj([{ qty: 10, revenue: 1_500, perakendeBaglari: [{ id: 3, qty: 10, revenue: 1_500 }] }, { qty: 1, revenue: 500 }], URUNLER);
  const c = yabanciBrutMarj([{ qty: 1, revenue: 300 }], URUNLER);
  const y = yabanciBrutMarjToplami([a, b, c]);
  assert.equal(y.ciro, 8_100);
  assert.deepEqual(y.bilinen, { ciro: 7_300, net: 6_500, maliyet: 3_000, adet: 15 });
  assert.equal(y.brut, 3_500);
  assert.equal(y.marj, 3_500 / 6_500);
  assert.deepEqual(y.bilinmeyen, { ciro: 800, kalem: 2, pay: 800 / 8_100 });
  assert.equal(yabanciBrutMarjToplami([c]).brut, null);
});

test("metinler: bilinmeyen satış şubenin parasıyla ve payıyla; iade cümlesi yalnız iadeli görünümde; Türk lirası işareti yok", () => {
  const kes = paraBicimi("KES");
  const m = yabanciBrutMarj([{ qty: 5, revenue: 2_500, perakendeBaglari: [{ id: 2, qty: 4, revenue: 2_000 }] }, { qty: 10, revenue: 7_500, perakendeBaglari: [{ id: 3, qty: 10, revenue: 7_500 }] }], URUNLER);
  assert.equal(bilinmeyenMaliyetMetni(m, kes.tl), `Maliyeti bilinmeyen satış ${kes.tl(2_500)} (KDV dahil, cirodaki payı %25,0; 1 kalem).`);
  assert.equal(bilinmeyenMaliyetMetni(yabanciBrutMarj([{ qty: 10, revenue: 1_500, perakendeBaglari: [{ id: 3, qty: 10, revenue: 1_500 }] }], URUNLER), kes.tl), "Bütün satışların alış fiyatı bilinir.");
  assert.match(kes.tl(2_500), /^2\.500\sKES$/, "şilin kuruşsuz");
  assert.doesNotMatch(yabanciBrutNotu(), /iade/);
  assert.match(yabanciBrutNotu(true), /iadeler satış satırlarında olmadığı için brüt marja girmez/);
  for (const yazi of [yabanciBrutNotu(), yabanciBrutNotu(true), YABANCI_BRUT_YERI]) assert.doesNotMatch(yazi, /₺|\bTL\b|Kenya|KES/);
});

test("not: brüt marj çizilmeyen görünümde bugünkü gibi; çizilen görünümde Genel bakış brüt marjın nasıl bulunduğunu, Gelir-gider yerini söyler", () => {
  for (const ekran of ["genel-bakis", "gelir-gider", "satislar"] as const) {
    for (const iadeli of [false, true]) {
      assert.deepEqual(kdvHaricNotu(ekran, "Kenya şubesinde", "KES", 0.16, iadeli), kdvHaricNotu(ekran, "Kenya şubesinde", "KES", 0.16, iadeli, false), `${ekran}: varsayılan brütsüz`);
    }
  }
  const once = kdvHaricNotu("genel-bakis", "Kenya şubesinde", "KES", 0.16).text;
  assert.match(once, /Brüt marj, başabaş, ay sonu tahmini ve maliyet hedefi Türkiye'nin bordrosuyla/);
  const genel = kdvHaricNotu("genel-bakis", "Kenya şubesinde", "KES", 0.16, false, true).text;
  assert.ok(genel.includes(YABANCI_BRUT_YERI));
  assert.doesNotMatch(genel, /Brüt marj, başabaş/);
  assert.match(genel, /Başabaş, ay sonu tahmini ve maliyet hedefi Türkiye'nin bordrosuyla/);
  // Cümle değişikliği dışında not aynı
  assert.equal(genel.replace(`${YABANCI_BRUT_YERI} Başabaş`, "Brüt marj, başabaş"), once);
  const gg = kdvHaricNotu("gelir-gider", "Kenya şubesinde", "KES", 0.16, false, true).text;
  assert.equal(gg.replace(` ${YABANCI_BRUT_YERI}`, ""), kdvHaricNotu("gelir-gider", "Kenya şubesinde", "KES", 0.16).text);
  // Satışlar'ın notu ve oranı bilinmeyen ülkenin notu brütten etkilenmez
  assert.deepEqual(kdvHaricNotu("satislar", "Kenya şubesinde", "KES", 0.16, false, true), kdvHaricNotu("satislar", "Kenya şubesinde", "KES", 0.16));
  // Satışlar mağazada ("ekranda"): maliyet "bu şubede gösterilmez" denmez, brüt marjın hangi ekranda olduğu söylenir
  const satis = kdvHaricNotu("satislar", "Kenya şubesinde", "KES", 0.16, false, "ekranda").text;
  assert.ok(satis.includes(`maliyet, kâr ve net ciro satırlarda gösterilmez. ${YABANCI_BRUT_EKRANDA}`), satis);
  assert.doesNotMatch(satis, /bu şubede gösterilmez/);
  assert.deepEqual(kdvHaricNotu("genel-bakis", "Kenya şubesinde", "KES", null, false, true), kdvHaricNotu("genel-bakis", "Kenya şubesinde", "KES", null));
});

test("bölüm: brüt marj yalnız perakende şubede (profilden; ülke ya da para birimi sabiti yok)", () => {
  assert.equal(bolumTipteAcik("brutMarj", { businessType: "perakende", country: "KE" }), true);
  assert.equal(bolumTipteAcik("brutMarj", { businessType: "perakende", country: "TR" }), true);
  assert.equal(bolumTipteAcik("brutMarj", { businessType: "kafe", country: "KE" }), false);
  assert.equal(bolumTipteAcik("brutMarj", { country: "KE" }), false, "iş türü yok: kafe");
});

test("satış birleştirmesi: katalog bağı mağaza satırına taşınır, bağı olmayan (kafe) satırda alan hiç yok", () => {
  const laf = (o: Partial<AsilposMonthLine>): AsilposMonthLine => ({ month: "2026-12", posName: "X", productId: null, isService: false, qty: 1, revenue: 100, days: 1, ...o });
  const r = mergeSalesSources({
    switchDays: { nairobi: "2026-12-01" },
    salesLines: [],
    coverage: {},
    asilposLines: [laf({ posName: "LATTE", productId: 4, revenue: 300 }), laf({ posName: "DUVET", revenue: 200, perakendeBaglari: [{ id: 7, qty: 1, revenue: 200 }] }), laf({ posName: "BOŞ", perakendeBaglari: [] })],
    asilposDays: [{ month: "2026-12", days: 1, last: "2026-12-01" }],
  });
  const by = new Map(r.salesLines.map((l) => [l.posName, l]));
  assert.deepEqual(by.get("DUVET")?.perakendeBaglari, [{ id: 7, qty: 1, revenue: 200 }]);
  assert.ok(!("perakendeBaglari" in by.get("LATTE")!), "kafe satırı bayt bayt aynı: alan yok");
  assert.ok(!("perakendeBaglari" in by.get("BOŞ")!), "boş bağ yazılmaz");
});
