// Mağazanın iç depolarının saf kuralları (docs/MAGAZA-STOK.md › İç depolar ve depo transferi; sözleşme seviyesi 3),
// veritabanısız:
// - kayıt şeması (ad, kod, not; ayrılmış ad, kodun yazımı, bilinmeyen alan) ve sınırlar;
// - özetin depo dağılımının okunması, yerin miktarları (Mağaza = toplam − Σ depolar), transferde kaynakta bilinenden fazlası;
// - kasanın seviye kapısı (seviye 3) ve hata cümlelerinin iki dili (anahtar eşliği, cümle → kod, nokta yok, ham kimlik yok).
// Çalıştırma: npx tsx --test tests/ic-depo.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ACILIS_DEPODA,
  AYRILMIS_DEPO_ADLARI,
  ayrilmisAdMi,
  DEPO_ACIK_BELGE,
  DEPO_AD_AYRILMIS,
  DEPO_AD_BOS,
  DEPO_AD_EN_COK,
  DEPO_AD_UZUN,
  DEPO_AD_VAR,
  DEPO_ARSIVDE,
  DEPO_COK,
  DEPO_DOLU,
  DEPO_EN_COK,
  DEPO_KAPALI,
  DEPO_KOD_GECERSIZ,
  DEPO_KOD_VAR,
  DEPO_NOT_UZUN,
  DEPO_YAZDIRILAMAZ,
  DEPO_YETKI_YOK,
  DEPO_YOK,
  depoAdlariAyni,
  depoBakiyeleriOku,
  depoKaydetSemasi,
  depoKoduYaz,
  kaynakFazlalari,
  TRANSFER_AYNI_YER,
  yerBakiyeleri,
  yerDagilimi,
} from "../src/lib/perakende/ic-depo";
import { DEPO_HATA_KODLARI, depoHataKodu, IC_DEPO_METINLERI, icDepoMetinleri } from "../src/lib/perakende/ic-depo-metin";
import { belgeSemaHatasi } from "../src/lib/perakende/stok-belgesi";
import { DEPO_KASA_ESKI, DEPO_SEVIYESI, depoSeviyede, NUMUNE_SEVIYESI, STOK_SOZLESME_SEVIYESI } from "../src/lib/perakende/stok-kasa";

const hataOf = (r: { success: boolean; error?: unknown }) => (r.success ? null : belgeSemaHatasi(r.error as never));

test("depo kaydı: ad kırpılır ve zorunlu, kod büyük harfle yazılır, not isteğe bağlı; bilinmeyen alan reddedilir", () => {
  assert.deepEqual(depoKaydetSemasi.parse({ ad: "  Arka   depo " }), { ad: "Arka depo", kod: null, not: null });
  assert.deepEqual(depoKaydetSemasi.parse({ id: 3, ad: "Raf", kod: " wh-1 ", not: " üst kat " }), { id: 3, ad: "Raf", kod: "WH-1", not: "üst kat" });
  assert.deepEqual(depoKaydetSemasi.parse({ ad: "Raf", kod: "", not: "" }), { ad: "Raf", kod: null, not: null });
  assert.deepEqual(depoKaydetSemasi.parse({ ad: "Raf", kod: null, not: null }), { ad: "Raf", kod: null, not: null });
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "   " })), DEPO_AD_BOS);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({})), DEPO_AD_BOS);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "x".repeat(DEPO_AD_EN_COK + 1) })), DEPO_AD_UZUN);
  assert.ok(depoKaydetSemasi.safeParse({ ad: "x".repeat(DEPO_AD_EN_COK) }).success);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "Raf\u0007" })), DEPO_YAZDIRILAMAZ);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "Raf", kod: "-A" })), DEPO_KOD_GECERSIZ);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "Raf", kod: "A B" })), DEPO_KOD_GECERSIZ);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "Raf", kod: "A".repeat(21) })), DEPO_KOD_GECERSIZ);
  assert.ok(depoKaydetSemasi.safeParse({ ad: "Raf", kod: "A".repeat(20) }).success);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "Raf", not: "n".repeat(501) })), DEPO_NOT_UZUN);
  assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad: "Raf", miktar: 3 })), "Tanınmayan alan: miktar");
  for (const id of [0, -1, 1.5, "3"]) assert.equal(hataOf(depoKaydetSemasi.safeParse({ id, ad: "Raf" })), DEPO_YOK, String(id));
  assert.equal(depoKoduYaz("  ab_1 "), "AB_1");
  assert.equal(depoKoduYaz("   "), null);
  assert.equal(depoKoduYaz(undefined), null);
});

test("ayrılmış ad: satış alanının iki dildeki adı depoya verilmez (büyük-küçük harf ve boşluk ayrımsız)", () => {
  assert.deepEqual([...AYRILMIS_DEPO_ADLARI], ["mağaza", "magaza", "shop floor"]);
  for (const ad of ["Mağaza", "MAĞAZA", " mağaza ", "Magaza", "Shop  floor", "SHOP FLOOR"]) {
    assert.ok(ayrilmisAdMi(ad), ad);
    assert.equal(hataOf(depoKaydetSemasi.safeParse({ ad })), DEPO_AD_AYRILMIS, ad);
  }
  for (const ad of ["Mağaza arkası", "Depo", "Shop"]) assert.ok(!ayrilmisAdMi(ad), ad);
});

test("depo adlarının karşılaştırılması: büyük-küçük harf ve boşluk ayrımsız, Türkçe ve genel küçük harfle", () => {
  for (const [a, b] of [
    ["Üst raf", "ÜST RAF"],
    ["Arka  depo", " arka depo"],
    ["INDIGO", "indigo"],
    ["IŞIK", "ışık"],
    ["İç depo", "iç depo"],
  ]) assert.ok(depoAdlariAyni(a, b), `${a} = ${b}`);
  for (const [a, b] of [
    ["Raf 1", "Raf 2"],
    ["Arka depo", "Arkadepo"],
  ]) assert.ok(!depoAdlariAyni(a, b), `${a} ≠ ${b}`);
});

test("depo dağılımının okunması: yalnız [pozitif tam, pozitif tam, sonlu sayı]; dizi değilse bilinmiyor (null)", () => {
  assert.equal(depoBakiyeleriOku(null), null);
  assert.equal(depoBakiyeleriOku({}), null);
  assert.deepEqual(depoBakiyeleriOku([]), []);
  assert.deepEqual(
    depoBakiyeleriOku([[1, 2, 3], [1, 3, -1.5], [0, 2, 1], [1, 2.5, 1], [1, 2, "3"], [1, 2], "x", [2, 4, Infinity], [3, 5, 0]]),
    [
      [1, 2, 3],
      [1, 3, -1.5],
      [3, 5, 0],
    ],
  );
});

test("yerin miktarları: Mağaza = toplam − Σ depolar; depo yalnız kendi kaydı; dağılım bilinmiyorsa Mağaza toplamdır, depo boştur", () => {
  const toplam: [number, number][] = [
    [10, 12],
    [11, 5],
  ];
  const dagilim: [number, number, number][] = [
    [1, 10, 4],
    [2, 10, 3],
    [1, 12, 2],
  ];
  const d = yerDagilimi(toplam, dagilim)!;
  assert.equal(d.get(10)!.magaza, 5);
  assert.deepEqual([...d.get(10)!.depolar], [
    [1, 4],
    [2, 3],
  ]);
  assert.equal(d.get(11)!.magaza, 5);
  // Toplamı olmayan ama depoda kaydı olan ürünün toplamı 0: Mağaza eksiye düşer
  assert.equal(d.get(12)!.magaza, -2);
  assert.equal(yerDagilimi(toplam, null), null);

  assert.deepEqual(yerBakiyeleri(toplam, dagilim, "tumu"), [
    [10, 12],
    [11, 5],
  ]);
  assert.deepEqual(yerBakiyeleri(toplam, dagilim, null), [
    [10, 5],
    [11, 5],
    [12, -2],
  ]);
  assert.deepEqual(yerBakiyeleri(toplam, dagilim, 1), [
    [10, 4],
    [12, 2],
  ]);
  assert.deepEqual(yerBakiyeleri(toplam, dagilim, 9), []);
  assert.deepEqual(yerBakiyeleri(toplam, null, null), toplam);
  assert.deepEqual(yerBakiyeleri(toplam, null, 1), []);
});

test("transferde kaynakta bilinenden fazlası: yalnız net adedi bilineni aşan ürün; bilinen eksi olabilir; engel değil liste", () => {
  const kaynak = new Map([
    [1, 5],
    [2, -1],
  ]);
  const of = (u: number) => kaynak.get(u) ?? 0;
  assert.deepEqual(
    kaynakFazlalari(
      [
        { urunId: 1, ad: "Yastık", adet: 5 },
        { urunId: 2, ad: "Nevresim", adet: 1 },
        { urunId: 3, ad: "Çarşaf", adet: 2 },
        { urunId: 4, ad: "Havlu", adet: 0 },
        { urunId: 1, ad: "Yastık", adet: 6 },
      ],
      of,
    ),
    [
      { ad: "Nevresim", aktarilan: 1, bilinen: -1 },
      { ad: "Çarşaf", aktarilan: 2, bilinen: 0 },
      { ad: "Yastık", aktarilan: 6, bilinen: 5 },
    ],
  );
  assert.deepEqual(kaynakFazlalari([], of), []);
});

test("kasanın seviyesi: depolar ve transfer seviye 3'te; bilinmeyen ya da eski seviye hayır; sözleşme seviyesi henüz 2", () => {
  assert.equal(DEPO_SEVIYESI, 3);
  assert.ok(DEPO_SEVIYESI > NUMUNE_SEVIYESI);
  // Panelin konuştuğu seviye bu dilimde değişmez: depolu belge kasaya gitmez, açılış kapısı kapalı kalır
  assert.equal(STOK_SOZLESME_SEVIYESI, 2);
  for (const v of [null, undefined, 0, 1, 2]) assert.ok(!depoSeviyede(v), String(v));
  for (const v of [3, 4]) assert.ok(depoSeviyede(v), String(v));
  assert.equal(DEPO_KASA_ESKI, "Kasanın sürümü depoları bilmiyor: kasa güncellenince depo seçilebilir ve depo transferi açılabilir");
});

test("hata cümleleri: tablo metni, iki dilde aynı anahtarlar, cümle → kod, nokta yok, ham kimlik yok", () => {
  assert.equal(DEPO_KAPALI, "Bu mağazada iç depolar kapalı: şube ayarlarında İç depolar özelliğini açın");
  assert.equal(DEPO_YOK, "Depo bulunamadı");
  assert.equal(DEPO_ARSIVDE, "Bu depo arşivde: önce arşivden çıkarın ya da başka bir yer seçin");
  assert.equal(DEPO_AD_VAR, "Bu adla bir depo var (arşivdekiler dahil)");
  assert.equal(DEPO_KOD_VAR, "Bu kodla bir depo var");
  assert.equal(DEPO_AD_AYRILMIS, "\"Mağaza\" satış alanının adıdır: depoya başka bir ad verin");
  assert.equal(DEPO_COK, `Bir mağazada en çok ${DEPO_EN_COK} depo açılabilir`);
  assert.equal(DEPO_EN_COK, 50);
  assert.equal(DEPO_DOLU, "Bu depoda stok var: önce transferle boşaltın ya da sayımla sıfırlayın");
  assert.equal(DEPO_ACIK_BELGE, "Bu depoyu kullanan açık belge var: önce belgeyi tamamlayın, iptal edin ya da geri çekin");
  assert.equal(TRANSFER_AYNI_YER, "Nereden ve Nereye aynı olamaz");
  assert.equal(ACILIS_DEPODA, "Açılış sayımı yalnız Mağaza'da yapılır");
  assert.equal(DEPO_YETKI_YOK, "Depoları yalnız yönetici ve müdür düzenler");

  assert.deepEqual(Object.keys(IC_DEPO_METINLERI.tr.hata).sort(), [...DEPO_HATA_KODLARI].sort());
  assert.deepEqual(Object.keys(IC_DEPO_METINLERI.en.hata).sort(), [...DEPO_HATA_KODLARI].sort());
  for (const kod of DEPO_HATA_KODLARI) {
    const tr = IC_DEPO_METINLERI.tr.hata[kod];
    // Veri katmanının Türkçe cümlesi koda çevrilir; ekran şubenin dilinde yazar
    assert.equal(depoHataKodu(tr), kod, kod);
    for (const m of [tr, IC_DEPO_METINLERI.en.hata[kod]]) {
      assert.ok(m.trim().length > 0, kod);
      assert.doesNotMatch(m, /\.$/, `${kod}: ${m}`);
      assert.doesNotMatch(m, /undefined|null|\bicdepo\b|\btransfer\b(?! )|magaza_|depo_id/, `${kod}: ${m}`);
    }
    assert.notEqual(IC_DEPO_METINLERI.en.hata[kod], tr, kod);
  }
  assert.equal(depoHataKodu("Belge bulunamadı"), null);
  assert.equal(depoHataKodu(undefined), null);
  assert.equal(icDepoMetinleri("en"), IC_DEPO_METINLERI.en);
  assert.equal(icDepoMetinleri("xx"), IC_DEPO_METINLERI.tr);
  assert.equal(icDepoMetinleri(null), IC_DEPO_METINLERI.tr);
});
