// Mağazanın iç depolarının saf kuralları (docs/MAGAZA-STOK.md › İç depolar ve depo transferi; sözleşme seviyesi 3),
// veritabanısız:
// - kayıt şeması (ad, kod, not; ayrılmış ad, kodun yazımı, bilinmeyen alan) ve sınırlar;
// - özetin depo dağılımının okunması, yerin miktarları (Mağaza = toplam − Σ depolar), transferde kaynakta bilinenden fazlası;
// - kasanın seviye kapısı (seviye 3) ve hata cümlelerinin iki dili (anahtar eşliği, cümle → kod, nokta yok, ham kimlik yok);
// - Stok özetinin yer süzgecinin adresi (Tümü, Mağaza, depo) ve Ürün bul'un dağılımı ("Mağaza 4 · Arka depo 12").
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
  adAnahtari,
  depoAdlariAyni,
  depoBakiyeleriOku,
  depoKaydetSemasi,
  depoKoduYaz,
  kaynakFazlalari,
  TRANSFER_AYNI_YER,
  urunDagilimi,
  yerBakiyeleri,
  yerDagilimi,
  yerSorgusu,
  yerSorgusuOku,
} from "../src/lib/perakende/ic-depo";
import { DEPO_HATA_KODLARI, depoHataKodu, IC_DEPO_METINLERI, icDepoMetinleri } from "../src/lib/perakende/ic-depo-metin";
import { MAGAZA_STOK_YOLU } from "../src/lib/perakende/magaza-ekranlari";
import { belgeSemaHatasi } from "../src/lib/perakende/stok-belgesi";
import { DEPO_KASA_ESKI, DEPO_SEVIYESI, depoSeviyede, NUMUNE_SEVIYESI, STOK_SOZLESME_SEVIYESI } from "../src/lib/perakende/stok-kasa";
import { stokOzetiAdresi } from "../src/lib/perakende/stok-ozeti";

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

test("depo ve bölüm adlarının karşılaştırılması: büyük-küçük harf, I, İ, ı, i ve boşluk ayrımsız", () => {
  for (const [a, b] of [
    ["Üst raf", "ÜST RAF"],
    ["Arka  depo", " arka depo"],
    ["INDIGO", "indigo"],
    ["IŞIK", "ışık"],
    ["İç depo", "iç depo"],
    // I, İ, ı ve i ayrı harf sayılmaz: veritabanının dizini de (dili ne olursa olsun) saymayabilir
    ["KAPI İÇİ", "kapi içi"],
    ["Altı", "ALTI"],
    ["Altı", "Alti"],
    ["İndirim", "I\u0307ndirim"],
    ["Straße", "STRASSE"],
    ["ΟΔΟΣ", "οδος"],
  ]) {
    assert.ok(depoAdlariAyni(a, b), `${a} = ${b}`);
    assert.equal(adAnahtari(a), adAnahtari(b));
  }
  for (const [a, b] of [
    ["Raf 1", "Raf 2"],
    ["Arka depo", "Arkadepo"],
    ["Uç", "Uc"],
    ["Ön", "On"],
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

test("kasanın seviyesi: depolar ve transfer seviye 3'te; bilinmeyen ya da eski seviye hayır; panelin seviyesi onu kapsar", () => {
  assert.equal(DEPO_SEVIYESI, 3);
  assert.ok(DEPO_SEVIYESI > NUMUNE_SEVIYESI);
  // Açılış kapısı kasanın son bildirdiği seviyeye bakar
  assert.ok(STOK_SOZLESME_SEVIYESI >= DEPO_SEVIYESI);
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

test("Stok özetinin yer süzgeci: adres sorgusu yok (Tümü), magaza (Mağaza) ya da depo kimliği; bozuk sorgu Tümü", () => {
  assert.equal(yerSorgusuOku(undefined), "tumu");
  assert.equal(yerSorgusuOku(""), "tumu");
  assert.equal(yerSorgusuOku("tumu"), "tumu");
  assert.equal(yerSorgusuOku("magaza"), null);
  assert.equal(yerSorgusuOku("12"), 12);
  for (const bozuk of ["0", "-3", "1.5", "12a", " 12", "2147483648", "abc", "MAGAZA", 12, null, ["12"]]) assert.equal(yerSorgusuOku(bozuk), "tumu", String(bozuk));
  assert.equal(yerSorgusu("tumu"), null);
  assert.equal(yerSorgusu(null), "magaza");
  assert.equal(yerSorgusu(7), "7");
  for (const yer of ["tumu", null, 7] as const) assert.equal(yerSorgusuOku(yerSorgusu(yer) ?? undefined), yer);
  // Ekranın adresi: yer yalnız seçiliyse yazılır; öbür sorgular bugünkü sırada
  assert.equal(stokOzetiAdresi(MAGAZA_STOK_YOLU, { yer: "tumu" }), "/panel/magaza/stok");
  assert.equal(stokOzetiAdresi(MAGAZA_STOK_YOLU, { yer: null }), "/panel/magaza/stok?yer=magaza");
  assert.equal(stokOzetiAdresi(MAGAZA_STOK_YOLU, { q: "towel", suzgec: "eksi", sayfa: 2, deneme: true, yer: 4 }), "/panel/magaza/stok?ozet=deneme&q=towel&durum=eksi&sayfa=2&yer=4");
  assert.equal(stokOzetiAdresi(MAGAZA_STOK_YOLU, { q: "towel", suzgec: "eksi", sayfa: 2, deneme: true }), "/panel/magaza/stok?ozet=deneme&q=towel&durum=eksi&sayfa=2");
});

test("Ürün bul'un dağılımı: yalnız dağılım biliniyor ve ürünün depo kaydı varken; depolar verilen sırayla, Mağaza = toplam − Σ depolar", () => {
  const depolar = [
    { id: 4, ad: "Arka depo" },
    { id: 2, ad: "Üst kat" },
  ];
  const dagilim: [number, number, number][] = [
    [2, 10, 1],
    [4, 10, 12],
    [4, 11, 3],
  ];
  assert.deepEqual(urunDagilimi(10, 17, dagilim, depolar), { magaza: 4, depolar: [{ id: 4, ad: "Arka depo", miktar: 12 }, { id: 2, ad: "Üst kat", miktar: 1 }] });
  // Toplamı özette olmayan ürün: Mağaza eksiye düşer (satış Mağaza'dan düştü)
  assert.deepEqual(urunDagilimi(11, 0, dagilim, depolar), { magaza: -3, depolar: [{ id: 4, ad: "Arka depo", miktar: 3 }] });
  // Hiçbir depoda olmayan ürünün hepsi Mağaza'dadır; dağılım bilinmiyorsa ya da şubenin deposu yoksa dağılım yok
  assert.deepEqual(urunDagilimi(12, 5, dagilim, depolar), { magaza: 5, depolar: [] });
  assert.deepEqual(urunDagilimi(10, 17, [], depolar), { magaza: 17, depolar: [] });
  assert.equal(urunDagilimi(10, 17, null, depolar), null);
  assert.equal(urunDagilimi(10, 17, dagilim, []), null);
  // Listede olmayan depo (başka şubenin; kasa yazarken zaten atılır) sayılmaz
  assert.deepEqual(urunDagilimi(10, 17, [...dagilim, [9, 10, 5]], depolar), { magaza: 4, depolar: [{ id: 4, ad: "Arka depo", miktar: 12 }, { id: 2, ad: "Üst kat", miktar: 1 }] });
  // Sıfır kayıt yazılmaz; yalnız sıfır kaydı olan ürün Mağaza'dadır
  assert.deepEqual(urunDagilimi(13, 2, [[4, 13, 0]], depolar), { magaza: 2, depolar: [] });

  // Deponun bölümlerine dağılımı verilirse satırına eklenir; miktarı sıfır olup bölümlerinde stok kalan depo da listelenir
  const pay = (miktar: number) => ({ id: 7, ad: "Raf A1", arsiv: false, miktar });
  assert.deepEqual(urunDagilimi(10, 17, dagilim, depolar, (id, q) => (id === 4 ? [pay(q)] : [])), {
    magaza: 4,
    depolar: [{ id: 4, ad: "Arka depo", miktar: 12, bolumler: [pay(12)] }, { id: 2, ad: "Üst kat", miktar: 1 }],
  });
  assert.deepEqual(urunDagilimi(12, 5, dagilim, depolar, (id) => (id === 4 ? [pay(3), { id: null, ad: "", arsiv: false, miktar: -3 }] : [])), {
    magaza: 5,
    depolar: [{ id: 4, ad: "Arka depo", miktar: 0, bolumler: [pay(3), { id: null, ad: "", arsiv: false, miktar: -3 }] }],
  });
  // Arşivdeki depo yalnız bölümlerinde stok varken işaretlenir: bölümsüz deponun yanıtı değişmez
  const arsivli = depolar.map((d) => ({ ...d, arsiv: true }));
  assert.deepEqual(urunDagilimi(10, 17, dagilim, arsivli, (id, q) => (id === 4 ? [pay(q)] : []))?.depolar, [
    { id: 4, ad: "Arka depo", miktar: 12, bolumler: [pay(12)], arsiv: true },
    { id: 2, ad: "Üst kat", miktar: 1 },
  ]);
});

test("yer metinleri: iki dilde aynı anahtarlar, terim tablosunun yazımı, İngilizcede Türkçe harf yok", () => {
  assert.deepEqual(Object.keys(IC_DEPO_METINLERI.tr.yer).sort(), Object.keys(IC_DEPO_METINLERI.en.yer).sort());
  assert.deepEqual([IC_DEPO_METINLERI.tr.yer.etiket, IC_DEPO_METINLERI.tr.yer.tumu, IC_DEPO_METINLERI.tr.yer.magaza], ["Yer", "Tümü", "Mağaza"]);
  assert.deepEqual([IC_DEPO_METINLERI.en.yer.etiket, IC_DEPO_METINLERI.en.yer.tumu, IC_DEPO_METINLERI.en.yer.magaza], ["Location", "All locations", "Shop floor"]);
  for (const v of Object.values(IC_DEPO_METINLERI.en.yer)) if (typeof v === "string") assert.doesNotMatch(v, /[çğıöşüÇĞİÖŞÜ]/, v);
  for (const dil of ["tr", "en"] as const) for (const v of Object.values(IC_DEPO_METINLERI[dil].yer)) if (typeof v === "string") assert.doesNotMatch(v, /\.$|\bicdepo\b/, v);
});
