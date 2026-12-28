// Mağazanın Stok özeti ekranı (KP-24a; docs/MAGAZA-STOK.md › Stok özeti ekranı), veritabanısız:
// hesap     Kalan, tükenen, eksi; bilinmeyen ürün ve arşiv işareti; özette olmayan ürün sayısı; ada göre sıra.
// değer     Yalnız istenince: miktar × alış maliyeti (yuvarlanmış), maliyetsiz ürün ve eksi bakiye değere girmez; istenmezse
//           hiçbir yerde değer anahtarı yok (müdürün yanıtı).
// süzgeç    Tümü, tükenen, eksi; arama ad içinde (büyük küçük harf ve ı/İ duyarsız), barkod tam, stok kodu başı; sayfa.
// ölçüm     10.000 ürünlü özet sunucunun saf hesabında süzülür ve sayfalanır (süre yazılır).
// metin     İki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok.
// kaynak    Sayfa kapısı stok.onay; ekran bileşeni veri katmanını içe aktarmaz, değeri yalnız `veri.deger` varken çizer; menü
//           yalnız mağazada, yalnız yönetici ve müdürde; para sınıfı "hazir" (şubenin para birimi).
// indirme   Listeyi indir (.xlsx): sütunlar ve başlıklar şubenin dilinde; değer ve alış maliyeti yalnız maliyetler verilince
//           (müdürün dosyasında başlık da hücre de yok); satırlar verilen sırayla, süzgeçli listenin kendisi; 20.000 satır
//           sınırı (aşan liste kesilmez, atılır); deneme özetinde dosya adı ve ilk satır "deneme"; tutar şubenin parasında.
// Veri katmanının karşılığı tests/magaza-stok-ozeti-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/magaza-stok-ozeti.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { MAGAZA_PALETI, NAV_GROUPS, NAV_TREE, screenFeatureOn } from "../src/components/panel/nav";
import { ekranParaKaydi, ekranParadaAcik } from "../src/lib/ekran-para";
import { MAGAZA_STOK_YOLU, magazaEkraniMi } from "../src/lib/perakende/magaza-ekranlari";
import { kitapBaytlari } from "../src/lib/perakende/ice-aktarma-kitap";
import { azKalan, STOK_AZ_ESIGI } from "../src/lib/perakende/az-kalan";
import {
  bakiyeleriOku,
  ozetYokDurumu,
  STOK_DOSYA_EN_COK,
  STOK_SAYFA_BOYU,
  stokDurumu,
  stokOzetiAdresi,
  stokOzetiHesapla,
  stokSayfasi,
  stokSuzgeciOf,
  type StokKatalogSatiri,
  type StokOzetiSatiri,
} from "../src/lib/perakende/stok-ozeti";
import { stokOzetiSuz } from "../src/lib/perakende/stok-ozeti-suz";
import { ozetAniYazisi, stokDosyasiSutunlari, stokDosyasinaSigar, stokOzetiDosyaAdi, stokOzetiKitabi, type StokOzetiKitabiSecenekleri } from "../src/lib/perakende/stok-ozeti-kitap";
import { stokOzetiMetinleri, stokOzetiSayfaBasligi } from "../src/lib/perakende/stok-ozeti-metin";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const urun = (id: number, ad: string, o: Partial<StokKatalogSatiri> = {}): StokKatalogSatiri => ({ id, ad, sku: null, barkod: null, nitelikler: [], satisBirimi: "adet", arsiv: false, ...o });

const KATALOG: StokKatalogSatiri[] = [
  urun(1, "Duvet Cover", { sku: "DC-200-BEJ", barkod: "8680000000013", nitelikler: [{ name: "Colour", value: "Beige" }], alisMaliyeti: 2_100_00 }),
  urun(2, "Bath Towel", { sku: "TW-70", barkod: "8680000000044", alisMaliyeti: 400_00 }),
  urun(3, "Linen Curtain", { sku: "CU-140", alisMaliyeti: 1_000_00 }),
  urun(4, "Old Pillow", { arsiv: true, alisMaliyeti: 300_00 }),
  urun(5, "İpek Yastık", { sku: "IY-1" }),
  urun(6, "Rope", { satisBirimi: "metre", alisMaliyeti: 133 }),
  // Özette yok (özetten sonra eklendi)
  urun(7, "New Rug"),
  // Arşivde ve özette yok: "özette olmayan"a sayılmaz
  urun(8, "Gone", { arsiv: true }),
];

const BAKIYE: [number, number][] = [
  [1, 12],
  [2, 0],
  [3, -2],
  [4, 5],
  [5, 3],
  [6, 2.5],
  [999, 4],
];

test("hesap: durum, sayaçlar, bilinmeyen ve arşiv, özette olmayan; ada göre sıra, bilinmeyen sonda", () => {
  assert.equal(stokDurumu(1), "kalan");
  assert.equal(stokDurumu(0.001), "kalan");
  assert.equal(stokDurumu(0), "tukenen");
  assert.equal(stokDurumu(-0.5), "eksi");
  const h = stokOzetiHesapla(BAKIYE, KATALOG);
  assert.deepEqual(h.sayaclar, { urun: 7, kalan: 5, az: 2, tukenen: 1, eksi: 1, bilinmeyen: 1, arsiv: 1 });
  assert.equal(h.ozetteOlmayan, 1, "yalnız arşivde olmayan ve özette olmayan");
  assert.deepEqual(
    h.satirlar.map((x) => [x.id, x.ad, x.durum]),
    [
      [2, "Bath Towel", "tukenen"],
      [1, "Duvet Cover", "kalan"],
      [5, "İpek Yastık", "kalan"],
      [3, "Linen Curtain", "eksi"],
      [4, "Old Pillow", "kalan"],
      [6, "Rope", "kalan"],
      [999, null, "kalan"],
    ],
  );
  const bilinmeyen = h.satirlar.find((x) => x.id === 999)!;
  assert.deepEqual([bilinmeyen.sku, bilinmeyen.barkod, bilinmeyen.arsiv, bilinmeyen.satisBirimi], [null, null, false, "adet"]);
  assert.equal(h.satirlar.find((x) => x.id === 4)!.arsiv, true);
  assert.deepEqual(h.satirlar.find((x) => x.id === 1)!.nitelikler, [{ name: "Colour", value: "Beige" }]);
  // Aynı kimlik iki kez gelirse ilki (okuyucu zaten tekilleştirir)
  assert.equal(stokOzetiHesapla([[1, 1], [1, 2]], KATALOG).satirlar.length, 1);
  // Özet yokken
  const bos = stokOzetiHesapla([], KATALOG);
  assert.deepEqual([bos.satirlar.length, bos.sayaclar.urun, bos.ozetteOlmayan], [0, 0, 6]);
});

test("arama Ürünler'in kuralıyla: Türkçe harf katlaması, renk ve ebat, eşanlamlılar yalnız dili Türkçe olmayan mağazada", () => {
  const { satirlar } = stokOzetiHesapla([[1, 3], [2, 3], [3, 3]], [
    urun(1, "Nevresim Takımı Çift Kişilik", { nitelikler: [{ name: "Colour", value: "Yeşil" }] }),
    urun(2, "Çınar Yemek Tabağı", { nitelikler: [{ name: "Colour", value: "Mavi" }] }),
    urun(3, "Deneme Kupa", { nitelikler: [{ name: "Colour", value: "Mavi" }], sku: "KP-3." }),
  ]);
  const bul = (arama: string, esanlamli = false) => stokOzetiSuz(satirlar, { arama, esanlamli }).map((x) => x.id).sort();
  assert.deepEqual(bul("cift kisilik"), [1]);
  assert.deepEqual(bul("KISILIK yesil"), [1], "sözcükler ayrı ayrı, renk de");
  assert.deepEqual(bul("tabagi"), [2]);
  assert.deepEqual(bul("mavi"), [2, 3]);
  assert.deepEqual(bul("kp-3"), [3]);
  assert.deepEqual(bul("blue mug"), []);
  assert.deepEqual(bul("blue mug", true), [3]);
  assert.deepEqual(bul("duvet cover", true), [1]);
  assert.deepEqual(bul("\u0301\u0301", true), [], "katlanınca harf kalmayan metin hiçbir ürünü tutmaz");
});

test("değer: yalnız istenince; miktar × alış maliyeti, maliyetsiz ve eksi değere girmez; istenmezse anahtar yok", () => {
  const h = stokOzetiHesapla(BAKIYE, KATALOG, { deger: true });
  const d = (id: number) => h.satirlar.find((x) => x.id === id)!.deger;
  assert.deepEqual(d(1), { tur: "tutar", tutar: 12 * 2_100_00 });
  assert.deepEqual(d(2), { tur: "tutar", tutar: 0 }, "tükenen sıfır");
  assert.deepEqual(d(3), { tur: "eksi" }, "eksi değere katılmaz");
  assert.deepEqual(d(4), { tur: "tutar", tutar: 5 * 300_00 }, "arşivdeki ürünün stoğu da değerde");
  assert.deepEqual(d(5), { tur: "maliyetsiz" });
  assert.deepEqual(d(6), { tur: "tutar", tutar: Math.round(2.5 * 133) }, "kesirli miktar yuvarlanır (alt birim tam sayı)");
  assert.deepEqual(d(999), { tur: "maliyetsiz" }, "bilinmeyen ürünün maliyeti yok");
  assert.deepEqual(h.deger, { toplam: 12 * 2_100_00 + 5 * 300_00 + Math.round(2.5 * 133), maliyetsiz: 2, eksi: 1 });
  // Stokta olan hiçbir ürünün alış maliyeti yoksa değer 0 değil, hesaplanamaz: ürün ve adet
  const urun = (id: number, alisMaliyeti: number | null, satisBirimi = "adet") => ({ id, ad: `U${id}`, sku: null, barkod: null, nitelikler: [], satisBirimi, arsiv: false, alisMaliyeti });
  const deger = (bakiye: [number, number][], ...katalog: ReturnType<typeof urun>[]) => stokOzetiHesapla(bakiye, katalog, { deger: true }).deger;
  assert.deepEqual(deger([[1, 1_027], [2, 5], [3, 0], [4, -2]], urun(1, null), urun(2, null, "takim"), urun(3, 100), urun(4, 100)), { toplam: 0, maliyetsiz: 2, eksi: 1, hesaplanamaz: { urun: 2, adet: 1_032 } });
  assert.deepEqual(deger([[1, 1.5], [2, 5]], urun(1, null, "metre"), urun(2, null))?.hesaplanamaz, { urun: 2, adet: null }, "metre ve kg adetle toplanmaz");
  // Girilmiş 0 bilinen değerdir; stokta ürün yokken de değer 0'dır
  assert.deepEqual(deger([[1, 7], [2, 5]], urun(1, null), urun(2, 0)), { toplam: 0, maliyetsiz: 1, eksi: 0 });
  assert.deepEqual(deger([[1, 0], [2, -5]], urun(1, null), urun(2, null)), { toplam: 0, maliyetsiz: 0, eksi: 1 });
  // Değer istenmezse: sonuçta ve satırlarda değer anahtarı yok, maliyet kopyalanmaz
  const mudur = stokOzetiHesapla(BAKIYE, KATALOG);
  assert.equal("deger" in mudur, false);
  for (const x of mudur.satirlar) assert.equal("deger" in x, false, `${x.id}`);
  assert.doesNotMatch(JSON.stringify(mudur), /deger|tutar|maliyet/i);
  assert.doesNotMatch(JSON.stringify(h.satirlar), /alisMaliyeti/, "yöneticide de satıra maliyetin kendisi girmez (yalnız değer)");
});

test("süzgeç ve arama: tükenen, eksi; ad içinde (ı/İ duyarsız), barkod tam, stok kodu başı, bilinmeyen kimlikle", () => {
  const { satirlar } = stokOzetiHesapla(BAKIYE, KATALOG);
  const ids = (x: { id: number }[]) => x.map((y) => y.id);
  assert.deepEqual(ids(stokOzetiSuz(satirlar, {})), ids(satirlar));
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { suzgec: "tukenen" })), [2]);
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { suzgec: "eksi" })), [3]);
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "towel" })), [2]);
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "  DUVET  " })), [1]);
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "ipek" })), [5], "İ ile yazılan ad i ile bulunur");
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "IPEK" })), [5]);
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "8680000000044" })), [2], "barkod tam");
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "868000000004" })), [], "barkodun parçası bulunmaz");
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "dc-200" })), [1], "stok kodu başı");
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "#999" })), [999], "bilinmeyen ürün kimliğiyle");
  assert.deepEqual(ids(stokOzetiSuz(satirlar, { arama: "towel", suzgec: "eksi" })), [], "süzgeç ve arama birlikte");
  assert.equal(stokSuzgeciOf("eksi"), "eksi");
  assert.equal(stokSuzgeciOf("kalan"), "tumu");
  assert.equal(stokSuzgeciOf(undefined), "tumu");
});

test("az kalan: sıfırdan büyük ve 3 ya da daha az (kasanın varsayılan eşiği); tükenen ve eksi girmez, stokta sayılmaya devam eder", () => {
  assert.equal(STOK_AZ_ESIGI, 3, "kasanın kuralı: shared/stok-listesi.ts STOK_ESIK_VARSAYILAN");
  assert.deepEqual([-1, 0, 0.5, 1, 3, 3.001, 4].map((x) => azKalan(x, STOK_AZ_ESIGI)), [false, false, true, true, true, false, false]);
  const h = stokOzetiHesapla(BAKIYE, KATALOG);
  const ids = (x: { id: number }[]) => x.map((y) => y.id);
  const az = stokOzetiSuz(h.satirlar, { suzgec: "az" });
  assert.deepEqual(ids(az), [5, 6], "3 ve 2,5; 4, 5 ve 12 değil");
  assert.equal(h.sayaclar.az, az.length, "süzgecin sayısı listenin sayısı");
  assert.deepEqual(az.map((x) => x.durum), ["kalan", "kalan"], "satırın durumu değişmez");
  assert.deepEqual(ids(stokOzetiSuz(h.satirlar, { suzgec: "az", arama: "ipek" })), [5], "aramayla birlikte");
  assert.equal(stokSuzgeciOf("az"), "az");
  assert.equal(stokOzetiAdresi("/x", { suzgec: "az", yer: null }), "/x?durum=az&yer=magaza", "yer süzgeciyle birlikte adreste");
  // Metin: süzgecin adı ve sınırı iki dilde; eşik metne sabit yazılmaz
  for (const d of ["tr", "en"] as const) {
    const m = stokOzetiMetinleri(d);
    assert.ok(m.suzgec.az.length > 2, d);
    assert.ok(m.azAciklama(STOK_AZ_ESIGI).includes(String(STOK_AZ_ESIGI)), d);
  }
  const ekran = read("src/components/magaza/stok-ozeti-ekrani.tsx");
  assert.match(ekran, /suzgec === "az" \? \(/, "açıklama yalnız süzgeç seçiliyken");
});

test("bakiyeler: bozuk öğe atılır, tekrar eden kimlikte sonuncusu; dizi değilse boş", () => {
  assert.deepEqual(bakiyeleriOku(null), []);
  assert.deepEqual(bakiyeleriOku({}), []);
  assert.deepEqual(
    bakiyeleriOku([[1, 2], [2, "3"], ["4", 1], [0, 1], [5.5, 1], [6, Infinity], [7], [1, 9], [8, -1.25]]),
    [
      [1, 9],
      [8, -1.25],
    ],
  );
});

test("sayfa ve adres: 50'lik sayfa, taşan sayfa son sayfaya iner; varsayılanlar adrese yazılmaz", () => {
  const liste = Array.from({ length: 120 }, (_, i) => i);
  assert.equal(STOK_SAYFA_BOYU, 50);
  assert.deepEqual(stokSayfasi(liste, 1).satirlar.length, 50);
  assert.deepEqual({ ...stokSayfasi(liste, 3), satirlar: stokSayfasi(liste, 3).satirlar.length }, { satirlar: 20, sayfa: 3, sayfaSayisi: 3, toplam: 120 });
  assert.equal(stokSayfasi(liste, 99).sayfa, 3);
  assert.equal(stokSayfasi(liste, 0).sayfa, 1);
  assert.deepEqual(stokSayfasi([], 5), { satirlar: [], sayfa: 1, sayfaSayisi: 1, toplam: 0 });
  assert.equal(stokOzetiAdresi(MAGAZA_STOK_YOLU, {}), "/panel/magaza/stok");
  assert.equal(stokOzetiAdresi(MAGAZA_STOK_YOLU, { suzgec: "tumu", sayfa: 1 }), "/panel/magaza/stok");
  assert.equal(stokOzetiAdresi(MAGAZA_STOK_YOLU, { q: "towel", suzgec: "eksi", sayfa: 2, deneme: true }), "/panel/magaza/stok?ozet=deneme&q=towel&durum=eksi&sayfa=2");
});

test("ölçüm: 10.000 ürünlü özet sunucunun saf hesabında süzülür ve sayfalanır", () => {
  const katalog = Array.from({ length: 10_000 }, (_, i) => urun(i + 1, `Ürün ${String(i).padStart(5, "0")}`, { sku: `SKU-${i}`, barkod: String(8680000000000 + i), alisMaliyeti: i % 7 ? 1_000 + i : null }));
  const bakiye: [number, number][] = katalog.map((u, i) => [u.id, (i % 11) - 2]);
  const t0 = performance.now();
  const h = stokOzetiHesapla(bakiye, katalog, { deger: true });
  const eksi = stokSayfasi(stokOzetiSuz(h.satirlar, { suzgec: "eksi" }), 3);
  const ara = stokSayfasi(stokOzetiSuz(h.satirlar, { arama: "ürün 0999" }), 1);
  const sure = performance.now() - t0;
  assert.equal(h.sayaclar.urun, 10_000);
  assert.equal(eksi.toplam, h.sayaclar.eksi);
  assert.equal(eksi.satirlar.length, 50);
  assert.equal(ara.toplam, 11, "Ürün 09990–09999 ve 00999: sözcük adın içinde nerede olursa");
  console.log(`# ölçüm: 10.000 ürün, hesap + iki süzgeç + sayfa ${sure.toFixed(1)} ms`);
  assert.ok(sure < 2_000, `10.000 ürünün hesabı ${sure} ms`);
});

test("metin: iki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok", () => {
  const tr = stokOzetiMetinleri("tr");
  const en = stokOzetiMetinleri("en");
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  assert.equal(stokOzetiMetinleri("sw"), tr, "tanınmayan dil Türkçe");
  const duz = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "function" ? [String((v as (...a: unknown[]) => unknown)(3, "Ada"))] : v && typeof v === "object" ? Object.values(v).flatMap(duz) : []);
  for (const metin of duz(en)) assert.doesNotMatch(metin, /[çğışöüÇĞİŞÖÜ]/, metin);
  for (const m of [tr, en]) for (const b of [m.baslik, m.ozetYok, m.gercekYok, m.denemeYok, m.degerBaslik, m.bos, m.sekme.gercek, m.sekme.deneme]) assert.doesNotMatch(b, /\.$/, b);
  assert.equal(stokOzetiSayfaBasligi({ locale: "en" }), "Stock summary");
  assert.equal(stokOzetiSayfaBasligi(null), "Stok özeti");
  assert.equal(tr.ozetYok, "Kasa henüz stok özeti göndermedi");
  // Kasanın gönderme nedenleri iki dilde
  for (const m of [tr, en]) assert.deepEqual(Object.keys(m.neden).sort(), ["belge", "deneme_bitti", "gun_sonu"]);
});

test("metin: İngilizcede sayı 1 iken söz tekil (\"1 product\"), 1'den farklıyken çoğul; binlik ayırıcı yerinde", () => {
  const en = stokOzetiMetinleri("en");
  assert.equal(en.urunSayisi(1), "1 product");
  assert.equal(en.urunSayisi(0), "0 products");
  assert.equal(en.urunSayisi(1_250), "1,250 products");
  assert.equal(en.bilinmeyenSayisi(1), "1 unknown product");
  assert.equal(en.arsivSayisi(2), "2 archived products");
  assert.equal(en.maliyetsiz(1), "1 product without a purchase cost is not in the value.");
  assert.equal(en.maliyetsiz(2), "2 products without a purchase cost are not in the value.");
  assert.equal(en.degerHesaplanamaz(1, 1), "1 product in stock (1 unit) has no purchase cost. The value is worked out once costs are entered.");
  assert.equal(en.degerHesaplanamaz(2, 1_032), "2 products in stock (1,032 units) have no purchase cost. The value is worked out once costs are entered.");
  assert.equal(en.degerHesaplanamaz(2, null), "2 products in stock have no purchase cost. The value is worked out once costs are entered.");
  assert.equal(en.eksiDegerde(1), "1 product below zero is left out of the value.");
  assert.equal(en.ozetteOlmayan(1), "1 product is not in the till's latest summary (it may have been added after it).");
  assert.equal(en.ozetteOlmayan(3), "3 products are not in the till's latest summary (they may have been added after it).");
  assert.equal(en.disarida(1), "1 stocked item on the till did not match this store's products and is not in the summary.");
  assert.equal(en.disarida(2), "2 stocked items on the till did not match this store's products and are not in the summary.");
  // Türkçe değişmedi (sayıdan sonra tekil)
  const tr = stokOzetiMetinleri("tr");
  assert.equal(tr.urunSayisi(1), "1 ürün");
  assert.equal(tr.maliyetsiz(2), "Maliyeti girilmemiş 2 ürün değere girmedi.");
  assert.equal(tr.degerHesaplanamaz(2, 1_032), "Stoktaki 2 ürünün (1.032 adet) alış maliyeti girilmemiş. Alış maliyeti girilince değer hesaplanır.");
});

test("özet yok: deneme sekmesinde gerçek özet varken genel 'özet yok' değil, deneme kipinin boş durumu", () => {
  const v = (gercekVar: boolean, denemeVar: boolean) => ({ gercekVar, denemeVar });
  assert.equal(ozetYokDurumu(v(false, false), false), "ozetYok");
  assert.equal(ozetYokDurumu(v(false, false), true), "ozetYok");
  assert.equal(ozetYokDurumu(v(false, true), false), "gercekYok");
  assert.equal(ozetYokDurumu(v(true, false), true), "denemeYok", "gerçek özet deneme bakiyelerini sildikten sonra");
  const tr = stokOzetiMetinleri("tr");
  const en = stokOzetiMetinleri("en");
  assert.equal(tr.denemeYok, "Kasanın deneme kipinde özeti yok");
  assert.equal(en.denemeYok, "No training-mode summary from the till");
  const bilesen = read("src/components/magaza/stok-ozeti-ekrani.tsx");
  assert.match(bilesen, /ozetYokDurumu\(veri, deneme\)/, "boş durumu ekran yardımcıdan alır");
});

test("kaynak: sayfa stok.onay kapısıyla; bileşen veri katmanını içe aktarmaz, değeri yalnız veri.deger varken çizer", () => {
  const sayfa = read("src/app/panel/magaza/stok/page.tsx");
  assert.match(sayfa, /magazaKapisi\("stok\.onay"\)/);
  assert.ok(sayfa.indexOf("if (!k.acik)") < sayfa.indexOf("stokOzetiEkrani("), "kapalı kapıda veri katmanına inilmez");
  assert.match(sayfa, /<Suspense fallback=/, "searchParams Suspense içinde (cacheComponents)");
  const bilesen = read("src/components/magaza/stok-ozeti-ekrani.tsx");
  assert.doesNotMatch(bilesen, /@\/server\//, "ekran bileşeni veri katmanını içe aktarmaz");
  assert.doesNotMatch(bilesen, /^"use client";/m, "sunucu bileşeni: satırlar istemciye veri olarak gitmez");
  assert.doesNotMatch(bilesen, /alisMaliyeti/);
  assert.match(bilesen, /\{veri\.deger \? \(/, "değer kartı yalnız veri.deger varken");
  assert.doesNotMatch(bilesen, /\btl\(|\btl2\(|\bmoney\(|₺/, "tutar paraBicimi ile (fiyatMetni)");
  // Veri katmanı: değer yalnız maliyeti görende; müdürün sorgusu alış maliyetini seçmez
  const veri = read("src/server/perakende/stok-ozeti.ts");
  assert.match(veri, /if \(!can\(kisi\.role, "stok\.onay"\)\) throw new UserError\(STOK_OZETI_YETKI_YOK\);/);
  assert.match(veri, /\.\.\.\(deger \? \{ alisMaliyeti: t\.alisMaliyeti \} : \{\}\)/);
  assert.match(veri, /if \(deger && hesap\.deger\) out\.deger = hesap\.deger;/);
});

test("menü: Stok özeti yalnız mağazada, yalnız yönetici ve müdürde; Yardım'ın listesine girmez; para sınıfı hazır", () => {
  const agac = NAV_TREE.flatMap((n) => n.children ?? []).find((c) => c.href === MAGAZA_STOK_YOLU);
  assert.ok(agac, "Stok grubunda");
  assert.deepEqual(agac.roles, ["admin", "manager"]);
  assert.equal(NAV_TREE.find((n) => n.children?.includes(agac))?.id, "stok");
  const palet = MAGAZA_PALETI.find((i) => i.href === MAGAZA_STOK_YOLU);
  assert.deepEqual(palet?.roles, ["admin", "manager"]);
  assert.equal(
    NAV_GROUPS.some((g) => g.items.some((i) => i.href === MAGAZA_STOK_YOLU)),
    false,
    "Yardım'ın ve asistanın ekran listesine girmez",
  );
  assert.equal(magazaEkraniMi(MAGAZA_STOK_YOLU), true);
  assert.equal(magazaEkraniMi("/panel/magaza/stok-cikisi"), true);
  const magaza = { businessType: "perakende", sector: "ev_yasam", country: "KE" };
  const kafe = { businessType: "kafe", country: "TR" };
  assert.equal(screenFeatureOn(MAGAZA_STOK_YOLU, ["stok"], magaza, "KES"), true, "KES mağazası");
  assert.equal(screenFeatureOn(MAGAZA_STOK_YOLU, ["stok"], { ...magaza, country: "TR" }, "TRY"), true, "TRY mağazası");
  assert.equal(screenFeatureOn(MAGAZA_STOK_YOLU, [], magaza, "KES"), false, "stok kapalı");
  assert.equal(screenFeatureOn(MAGAZA_STOK_YOLU, ["stok"], kafe, "TRY"), false, "kafe");
  assert.equal(screenFeatureOn(MAGAZA_STOK_YOLU, ["stok"], null, null), false, "Tümü");
  assert.equal(ekranParaKaydi(MAGAZA_STOK_YOLU)?.sinif, "hazir");
  assert.equal(ekranParadaAcik(`${MAGAZA_STOK_YOLU}?durum=eksi`, "KES"), true);
});

// ---------------------------------------------------------------- Listeyi indir (.xlsx)

const KE: StokOzetiKitabiSecenekleri = {
  dil: "en",
  subeAdi: "Nairobi",
  currency: "KES",
  kesir: 0,
  saatDilimi: "Africa/Nairobi",
  ozet: { an: "2026-12-13T19:05:00.000Z", deneme: false },
  suzgec: "tumu",
  arama: "",
};
const TR: StokOzetiKitabiSecenekleri = { ...KE, dil: "tr", subeAdi: "Kadıköy Mağaza", currency: "TRY", kesir: 2, saatDilimi: "Europe/Istanbul" };
const MALIYETLER = new Map(KATALOG.map((u) => [u.id, u.alisMaliyeti ?? null] as const));

/** Kitabın baytlarını yeniden okur: ilk sayfanın satırları (1'den), hücre değerleri */
async function oku(satirlar: readonly StokOzetiSatiri[], o: StokOzetiKitabiSecenekleri) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await kitapBaytlari(stokOzetiKitabi(satirlar, o))) as unknown as ArrayBuffer);
  assert.equal(wb.worksheets.length, 1, "tek sayfa");
  const ws = wb.worksheets[0];
  // Boş hücre (exceljs'te delik) undefined olur
  const satir = (n: number) => Array.from((ws.getRow(n).values as unknown[]).slice(1));
  return { ws, satir, veri: Array.from({ length: Math.max(0, ws.rowCount - 2) }, (_, i) => satir(i + 3)) };
}

test("indirme: yöneticinin dosyası; sütunlar ve başlıklar şubenin dilinde, değer ve alış maliyeti şubenin parasında, sıra ekranınki", async () => {
  const h = stokOzetiHesapla(BAKIYE, KATALOG, { deger: true, yerel: "en-GB" });
  const { ws, satir, veri } = await oku(h.satirlar, { ...KE, maliyetler: MALIYETLER });
  assert.equal(ws.name, "Stock summary");
  assert.deepEqual(satir(1), ["Stock summary: Nairobi · All · 7 products"]);
  assert.deepEqual(satir(2), ["Product", "Attributes", "Barcode", "SKU", "Quantity", "Unit", "Status", "Low-stock threshold", "Summary time", "Value (KES)", "Purchase cost (KES)"]);
  const an = "2026-12-13 22:05";
  assert.deepEqual(veri, [
    ["Bath Towel", undefined, "8680000000044", "TW-70", 0, "pcs", "Sold out", 3, an, 0, 400],
    ["Duvet Cover", "Beige", "8680000000013", "DC-200-BEJ", 12, "pcs", "In stock", 3, an, 25_200, 2_100],
    ["İpek Yastık", undefined, undefined, "IY-1", 3, "pcs", "In stock", 3, an, "No cost"],
    ["Linen Curtain", undefined, undefined, "CU-140", -2, "pcs", "Below zero", 3, an, "Not in value", 1_000],
    ["Old Pillow", undefined, undefined, undefined, 5, "pcs", "In stock", 3, an, 1_500, 300],
    ["Rope", undefined, undefined, undefined, 2.5, "metre", "In stock", 3, an, Math.round(2.5 * 133) / 100, 1.33],
    ["Unknown product (#999)", undefined, undefined, undefined, 4, "pcs", "In stock", 3, an, "No cost"],
  ]);
  // Kod sütunları Metin, tutar KES'in kesriyle (tam şilin), ilk iki satır dondurulmuş, süzgeç başlıktan
  assert.equal(ws.getCell("C4").numFmt, "@");
  assert.equal(ws.getCell("D4").numFmt, "@");
  assert.equal(ws.getCell("J4").numFmt, "#,##0");
  assert.equal(ws.getCell("K4").numFmt, "#,##0");
  assert.deepEqual(ws.views[0] as { state?: string; ySplit?: number }, { ...ws.views[0], state: "frozen", ySplit: 2 }, "ilk iki satır dondurulmuş");
  assert.deepEqual(ws.autoFilter, "A2:K9");
  // Türkiye mağazası: Türkçe başlıklar, TRY ve kuruşlu biçim; ₺ işareti hücreye yazılmaz (sayı hücresi)
  const tr = await oku(h.satirlar, { ...TR, maliyetler: MALIYETLER });
  assert.equal(tr.ws.name, "Stok özeti");
  assert.deepEqual(tr.satir(1), ["Stok özeti: Kadıköy Mağaza · Tümü · 7 ürün"]);
  assert.deepEqual(tr.satir(2), ["Ürün", "Nitelikler", "Barkod", "Stok kodu", "Miktar", "Birim", "Durum", "Az kalan eşiği", "Özetin anı", "Değer (TRY)", "Alış maliyeti (TRY)"]);
  assert.deepEqual(tr.veri[1], ["Duvet Cover", "Beige", "8680000000013", "DC-200-BEJ", 12, "adet", "Stokta", 3, "2026-12-13 22:05", 25_200, 2_100]);
  assert.equal(tr.ws.getCell("J4").numFmt, "#,##0.00");
  assert.deepEqual(tr.veri[3].slice(6, 10), ["Eksiye düştü", 3, "2026-12-13 22:05", "Değere katılmaz"]);
  assert.equal(tr.veri[6][0], "Bilinmeyen ürün (#999)");
});

test("indirme: müdürün dosyasında değer ve alış maliyeti sütunu yok (başlık da hücre de)", async () => {
  const mudur = stokOzetiHesapla(BAKIYE, KATALOG, { yerel: "en-GB" });
  const { ws, satir, veri } = await oku(mudur.satirlar, KE);
  assert.deepEqual(stokDosyasiSutunlari(false), ["urun", "nitelik", "barkod", "sku", "miktar", "birim", "durum", "esik", "an"]);
  assert.deepEqual(satir(2), ["Product", "Attributes", "Barcode", "SKU", "Quantity", "Unit", "Status", "Low-stock threshold", "Summary time"]);
  assert.equal(ws.columnCount, 9);
  for (const r of veri) assert.ok(r.length <= 9, `satırda değer ya da maliyet hücresi yok: ${JSON.stringify(r)}`);
  assert.deepEqual(veri[1], ["Duvet Cover", "Beige", "8680000000013", "DC-200-BEJ", 12, "pcs", "In stock", 3, "2026-12-13 22:05"]);
  const bayt = Buffer.from(await kitapBaytlari(stokOzetiKitabi(mudur.satirlar, KE)));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bayt as unknown as ArrayBuffer);
  const hepsi: unknown[] = [];
  wb.worksheets[0].eachRow((r) => hepsi.push(...(r.values as unknown[])));
  assert.doesNotMatch(JSON.stringify(hepsi), /Value|Purchase cost|No cost|Not in value|2100|25200/, "müdürün dosyasında değer ya da maliyet izi yok");
  // Maliyetler verilmeden değerli satırlar gelse bile (yalnız veri katmanının hatası olabilir) sütun açılmaz
  const yonetici = stokOzetiHesapla(BAKIYE, KATALOG, { deger: true });
  assert.equal((await oku(yonetici.satirlar, KE)).ws.columnCount, 9, "sütunları maliyetler açar");
  // Türkçe müdür dosyası
  assert.deepEqual((await oku(mudur.satirlar, TR)).satir(2), ["Ürün", "Nitelikler", "Barkod", "Stok kodu", "Miktar", "Birim", "Durum", "Az kalan eşiği", "Özetin anı"]);
});

test("indirme: süzgeçli ve aramalı listenin satırları, sayfasız; ilk satır süzgeci ve aramayı söyler", async () => {
  const { satirlar } = stokOzetiHesapla(BAKIYE, KATALOG);
  const eksi = await oku(stokOzetiSuz(satirlar, { suzgec: "eksi" }), { ...KE, suzgec: "eksi" });
  assert.deepEqual(eksi.satir(1), ["Stock summary: Nairobi · Below zero · 1 product"]);
  assert.deepEqual(eksi.veri.map((r) => r[0]), ["Linen Curtain"]);
  const tukenen = await oku(stokOzetiSuz(satirlar, { suzgec: "tukenen", arama: "towel" }), { ...TR, suzgec: "tukenen", arama: "towel" });
  assert.deepEqual(tukenen.satir(1), ['Stok özeti: Kadıköy Mağaza · Tükenen · arama "towel" · 1 ürün']);
  assert.deepEqual(tukenen.veri.map((r) => r[0]), ["Bath Towel"]);
  // Az kalan: aynı süzgeç, başlıkta adı; bir yerin listesinde yerin adıyla
  const az = await oku(stokOzetiSuz(satirlar, { suzgec: "az" }), { ...KE, suzgec: "az", yer: "Back room" });
  assert.deepEqual(az.satir(1), ["Stock summary: Nairobi · Back room · Low stock · 2 products"]);
  assert.deepEqual(az.veri.map((r) => [r[0], r[4], r[6]]), [["İpek Yastık", 3, "In stock"], ["Rope", 2.5, "In stock"]]);
  // Boş liste: başlıklar var, satır yok
  const bos = await oku([], { ...KE, suzgec: "eksi", arama: "nothing" });
  assert.deepEqual(bos.satir(1), ['Stock summary: Nairobi · Below zero · search "nothing" · 0 products']);
  assert.equal(bos.satir(2).length, 9);
  assert.deepEqual(bos.veri, []);
  // Ekranın 50'lik sayfası dosyada yok: 120 satırın hepsi
  const cok = Array.from({ length: 120 }, (_, i) => ({ ...satirlar[0], id: 10_000 + i, ad: `Item ${String(i).padStart(3, "0")}` }));
  const t = await oku(cok, KE);
  assert.equal(t.veri.length, 120);
  assert.deepEqual([t.veri[0][0], t.veri[119][0]], ["Item 000", "Item 119"]);
});

test("indirme: satır sınırı 20.000; aşan liste kesilmez, yazılmaz", () => {
  assert.equal(STOK_DOSYA_EN_COK, 20_000);
  assert.equal(stokDosyasinaSigar(20_000), true);
  assert.equal(stokDosyasinaSigar(20_001), false);
  const { satirlar } = stokOzetiHesapla([[1, 1]], KATALOG);
  const fazla = Array.from({ length: 20_001 }, (_, i) => ({ ...satirlar[0], id: i + 1 }));
  assert.throws(() => stokOzetiKitabi(fazla, KE), RangeError);
  assert.equal(stokOzetiMetinleri("tr").indirHatasi.cok_buyuk, "Liste 20.000 satırdan uzun: indirmek için süzgeçle ya da aramayla daraltın.");
  assert.equal(stokOzetiMetinleri("en").indirHatasi.cok_buyuk, "The list is longer than 20,000 rows: narrow it with a filter or a search to download it.");
});

test("indirme: deneme özetinde dosya adı ve ilk satır deneme der; dosya adı şube ve şubenin günü", async () => {
  // 21:30 UTC: Nairobi ve İstanbul'da ertesi gün
  const an = new Date("2026-12-13T21:30:00Z");
  // Şubenin adı katalog dosyasınınki gibi (fileSlug: Türkçe harf ASCII, harf büyüklüğü korunur)
  assert.equal(stokOzetiDosyaAdi("Nairobi", "en", "Africa/Nairobi", false, an), "Nairobi-stock-summary-2026-12-14.xlsx");
  assert.equal(stokOzetiDosyaAdi("Nairobi", "en", "Africa/Nairobi", true, an), "Nairobi-stock-summary-training-2026-12-14.xlsx");
  assert.equal(stokOzetiDosyaAdi("Kadıköy Mağaza", "tr", "Europe/Istanbul", false, an), "Kadikoy-Magaza-stok-ozeti-2026-12-14.xlsx");
  assert.equal(stokOzetiDosyaAdi("Kadıköy Mağaza", "tr", "Europe/Istanbul", true, an), "Kadikoy-Magaza-stok-ozeti-deneme-2026-12-14.xlsx");
  assert.equal(stokOzetiDosyaAdi("", "tr", "Europe/Istanbul", false, an), "magaza-stok-ozeti-2026-12-14.xlsx");
  assert.equal(ozetAniYazisi("2026-12-13T21:30:00Z", "Africa/Nairobi"), "2026-12-14 00:30");
  assert.equal(ozetAniYazisi("bozuk", "Africa/Nairobi"), "");
  const { satirlar } = stokOzetiHesapla(BAKIYE, KATALOG);
  const deneme = await oku(satirlar, { ...TR, ozet: { ...TR.ozet, deneme: true } });
  assert.match(String(deneme.satir(1)[0]), /^DENEME KİPİ: kasanın deneme kipindeki özeti, gerçek stok değildir · Stok özeti: /);
  assert.equal(deneme.satir(2)[0], "Ürün", "başlıklar yine ikinci satırda");
  const training = await oku(satirlar, { ...KE, ozet: { ...KE.ozet, deneme: true } });
  assert.match(String(training.satir(1)[0]), /^TRAINING MODE: /);
  const gercek = await oku(satirlar, TR);
  assert.doesNotMatch(String(gercek.satir(1)[0]), /deneme/i);
});

test("indirme kaynağı: eylem stok.onay kapısıyla, yazmaz; düğme yalnız özet ve satır varken; dosya yazıcısı istemciye gitmez", () => {
  const eylem = read("src/server/actions/magaza-stok-ozeti.ts");
  assert.match(eylem, /^"use server";/);
  assert.match(eylem, /const me = await requireCan\("stok\.onay", "sube"\);/);
  assert.match(eylem, /stokOzetiDosyasi\(\s*magazaKisisiOf\(me\)/, "kişi oturumdan (yöneticinin şube kapsamıyla)");
  assert.doesNotMatch(eylem, /revalidatePath|updateTag|\.insert\(|\.update\(|\.delete\(/, "yalnız okur");
  const dugme = read("src/components/magaza/stok-ozeti-indir.tsx");
  assert.match(dugme, /^"use client";/);
  assert.doesNotMatch(dugme, /exceljs|stok-ozeti-kitap|ice-aktarma-kitap/, "dosya yazıcısı istemciye taşınmaz");
  assert.match(dugme, /size="lg"/, "dokunmatik hedef 44 px");
  const sayfa = read("src/app/panel/magaza/stok/page.tsx");
  assert.match(sayfa, /actions=\{veri\.ozet && veri\.toplam > 0 \? <StokOzetiIndir /);
  // İç depolar: dosya ekrandaki yerin listesidir (adresin yazımıyla gider, eylem aynı okuyucuyla çözer)
  assert.match(sayfa, /yer=\{yerSorgusu\(veri\.yer\)\} bolum=\{veri\.bolum \? bolumSorgusu\(veri\.bolum\.secili\) : null\} \/> : undefined\}/);
  assert.match(dugme, /magazaStokOzetiDosyasi\(subeId, \{ suzgec, arama: q, deneme, yer, bolum \}\)/);
  assert.match(eylem, /yer: yerSorgusuOku\(s\.yer\)/);
  // Depo bölümleri: bölüm de ekrandaki seçimdir
  assert.match(eylem, /bolum: bolumSorgusuOku\(s\.bolum\)/);
  // Veri katmanı: dosya ekranla aynı okuma ve süzgeçten (sayfa yok), sınırda reddeder, maliyetler yalnız yöneticide
  const veri = read("src/server/perakende/stok-ozeti.ts");
  assert.equal(veri.match(/stokOzetiSuz\(/g)?.length, 1, "süzgeç tek yerde (ekran ve dosya ortak)");
  assert.match(veri, /await stokOzetiOku\(kisi, subeId, secenek, db, false\)/);
  assert.match(veri, /if \(!stokDosyasinaSigar\(suzulmus\.length\)\) throw new UserError\(STOK_DOSYA_COK_BUYUK\);/);
  assert.match(veri, /maliyetler: deger \? new Map\(/);
  // Ekran bileşeni değişmedi: indirme ayrı istemci bileşeninde
  assert.doesNotMatch(read("src/components/magaza/stok-ozeti-ekrani.tsx"), /StokOzetiIndir|magazaStokOzetiDosyasi/);
});

test("indirme metinleri: iki dilde; İngilizcede Türkçe harf yok", () => {
  const tr = stokOzetiMetinleri("tr");
  const en = stokOzetiMetinleri("en");
  assert.equal(tr.indir, "Listeyi indir");
  assert.equal(en.indir, "Download list");
  assert.deepEqual(Object.keys(en.indirHatasi).sort(), ["cok_buyuk", "genel", "ozet_yok"]);
  assert.deepEqual(Object.keys(en.dosya.sutun).sort(), Object.keys(tr.dosya.sutun).sort());
  assert.equal(tr.dosya.baslik(1_250, "Nairobi", "Tümü", ""), "Stok özeti: Nairobi · Tümü · 1.250 ürün");
  assert.equal(en.dosya.baslik(1, "Nairobi", "All", ""), "Stock summary: Nairobi · All · 1 product");
  for (const v of [en.indir, en.indiriliyor, ...Object.values(en.indirHatasi), en.dosya.deneme, en.dosya.adEki, en.dosya.denemeEki]) assert.doesNotMatch(v, /[çğışöüÇĞİŞÖÜ]/, v);
});
