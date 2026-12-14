// Mağazanın Stok özeti ekranı (KP-24a; docs/MAGAZA-STOK.md › Stok özeti ekranı), veritabanısız:
// hesap     Kalan, tükenen, eksi; bilinmeyen ürün ve arşiv işareti; özette olmayan ürün sayısı; ada göre sıra.
// değer     Yalnız istenince: miktar × alış maliyeti (yuvarlanmış), maliyetsiz ürün ve eksi bakiye değere girmez; istenmezse
//           hiçbir yerde değer anahtarı yok (müdürün yanıtı).
// süzgeç    Tümü, tükenen, eksi; arama ad içinde (büyük küçük harf ve ı/İ duyarsız), barkod tam, stok kodu başı; sayfa.
// ölçüm     10.000 ürünlü özet sunucunun saf hesabında süzülür ve sayfalanır (süre yazılır).
// metin     İki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok.
// kaynak    Sayfa kapısı stok.onay; ekran bileşeni veri katmanını içe aktarmaz, değeri yalnız `veri.deger` varken çizer; menü
//           yalnız mağazada, yalnız yönetici ve müdürde; para sınıfı "hazir" (şubenin para birimi).
// Veri katmanının karşılığı tests/magaza-stok-ozeti-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/magaza-stok-ozeti.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { MAGAZA_PALETI, NAV_GROUPS, NAV_TREE, screenFeatureOn } from "../src/components/panel/nav";
import { ekranParaKaydi, ekranParadaAcik } from "../src/lib/ekran-para";
import { MAGAZA_STOK_YOLU, magazaEkraniMi } from "../src/lib/perakende/magaza-ekranlari";
import {
  bakiyeleriOku,
  ozetYokDurumu,
  STOK_SAYFA_BOYU,
  stokDurumu,
  stokOzetiAdresi,
  stokOzetiHesapla,
  stokOzetiSuz,
  stokSayfasi,
  stokSuzgeciOf,
  type StokKatalogSatiri,
} from "../src/lib/perakende/stok-ozeti";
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
  assert.deepEqual(h.sayaclar, { urun: 7, kalan: 5, tukenen: 1, eksi: 1, bilinmeyen: 1, arsiv: 1 });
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
  assert.equal(ara.toplam, 10, "Ürün 09990–09999");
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
  assert.equal(en.eksiDegerde(1), "1 product below zero is left out of the value.");
  assert.equal(en.ozetteOlmayan(1), "1 product is not in the till's latest summary (it may have been added after it).");
  assert.equal(en.ozetteOlmayan(3), "3 products are not in the till's latest summary (they may have been added after it).");
  assert.equal(en.disarida(1), "1 stocked item on the till did not match this store's products and is not in the summary.");
  assert.equal(en.disarida(2), "2 stocked items on the till did not match this store's products and are not in the summary.");
  // Türkçe değişmedi (sayıdan sonra tekil)
  const tr = stokOzetiMetinleri("tr");
  assert.equal(tr.urunSayisi(1), "1 ürün");
  assert.equal(tr.maliyetsiz(2), "Maliyeti girilmemiş 2 ürün değere girmedi.");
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
