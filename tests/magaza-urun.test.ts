// Mağazanın ürün ekranlarının saf kuralları (KP-23; docs/PERAKENDE-KATALOG.md §9). Veritabanıyla uçtan uca akış
// tests/magaza-urun-db.test.ts'te, tarayıcıda scripts/magaza-urun-e2e.ts'te, 3.500 ürünle ölçüm scripts/perakende-urun-olcum.ts'te.
//
// yuvarlama  Yüzde şubenin kesrine en yakın adıma, tam yarıda yukarı; tam sayıyla (kayan nokta yarıyı kaçırmaz).
// toplu      Ürün başına sonuç (önizleme ve uygulama aynı işlev): arşiv, liste fiyatı satıştan küçük, değişmeyen, kural.
// indirim    Liste fiyatı korunur (boşsa bugünkü fiyat liste olur); kaldırınca liste fiyatına döner ve liste boşalır;
//            yuvarlamada kaybolan indirim (1 KES'e %15) ürünü atlar.
// şema       Yüzde sıfır değil, en çok iki ondalık; indirim 0–100 arası; fazla alan reddedilir; kod büyük harfe.
// ağaç       Düğümün sayısı kendisi ve altı; kategorisiz ayrı; ada göre sıralı; düz liste ve zincir.
// kör sayım  Açık sayım ürünü kapsıyorsa stok.onay'sız kişi adedi görmez; tam her ürünü, bölüm kategorisini, dondurduğunu ve
//            kendisine okutulan (kapsam dışı) ürünü.
// maliyet    Maliyetsiz kopyada anahtar hiç yok; ürün bul ekranı ve uçları maliyet taşımaz.
// metin      İki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok; veri katmanının her cümlesi
//            İngilizceye çevrilir (genel cümleye düşmez).
// para       KES tam şilin, binlik ayıracıyla; formdaki fiyat şubenin kesriyle okunur.
// kapı       Ürünler eylemleri katalog.yonet, Ürün bul eylemleri stok.say ile; kişi oturumdan.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  agacDuzlestir,
  anMetni,
  bazPuan,
  fiyatAdimi,
  fiyatIslemiMi,
  kategoriAgaciKur,
  listeAdresi,
  listeDurumuOf,
  maliyetsiz,
  saatDilimiOf,
  sayfaOf,
  sayimKapsar,
  stokGizli,
  topluIslemHatasi,
  topluIslemSemasi,
  topluOzetMetni,
  topluSonucu,
  topluTurleri,
  TOPLU_SINIFLANDIRMA_YALNIZ_KENYA,
  TOPLU_TURLERI,
  yolZinciri,
  yuzdeIleYuvarla,
  type AcikSayimKapsami,
  type TopluIslemGirdisi,
  type TopluUrun,
} from "../src/lib/perakende/urun-ekrani";
import { birimAdi, fiyatAlani, fiyatMetni, fiyatOku, hataMetni, urunMetinleri, urunSayfaBasligi } from "../src/lib/perakende/urun-metin";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const ROOT = join(import.meta.dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

const KE = { country: "KE", currency: "KES" };
const TR = { country: "TR", currency: "TRY" };
const islem = (g: TopluIslemGirdisi) => topluIslemSemasi.parse(g);
const urun = (o: Partial<TopluUrun> = {}): TopluUrun => ({ fiyat: 1_999_00, listeFiyati: null, vergiKodu: null, siniflandirmaKodu: null, arsivde: false, ...o });

// ---------------------------------------------------------------- Yuvarlama

test("satış biriminin kısa adı: İngilizcede miktara uyar (tek adet), Türkçede ve miktarsız yerde aynı", () => {
  const en = (n: number, b = "adet") => `${n} ${birimAdi(b, "en", true, n)}`;
  assert.deepEqual([en(1), en(-1), en(0), en(2), en(1.5)], ["1 pc", "-1 pc", "0 pcs", "2 pcs", "1.5 pcs"]);
  assert.deepEqual([en(1, "cift"), en(3, "cift"), en(1, "takim"), en(3, "takim"), en(3, "paket"), en(2.5, "metre"), en(1, "kg"), en(3, "kg")], ["1 pair", "3 pairs", "1 set", "3 sets", "3 packs", "2.5 metres", "1 kilogram", "3 kilograms"]);
  assert.deepEqual([birimAdi("adet", "en", true), birimAdi("cift", "en", true), birimAdi("cift", "en")], ["pcs", "pair", "Pair"]);
  for (const n of [undefined, 1, 3]) assert.deepEqual([birimAdi("adet", "tr", true, n), birimAdi("cift", "tr", true, n)], ["adet", "çift"]);
  // Ekranlar miktarı verir
  assert.match(read("src/components/magaza/urun-parcalari.tsx"), /birimAdi\(birim, b\.dil, true, stok\.miktar\)/);
  assert.equal(read("src/components/magaza/stok-ozeti-ekrani.tsx").match(/birimAdi\(x\.satisBirimi, b\.dil, true, x\.miktar\)/g)?.length, 2);
});

test("yuvarlama: şubenin kesrine en yakın adım, tam yarıda yukarı; tam sayıyla", () => {
  assert.equal(fiyatAdimi(0), 100, "KES: 1 şilin");
  assert.equal(fiyatAdimi(2), 1, "TRY: 1 kuruş");
  assert.equal(fiyatAdimi(7), 1, "tanınmayan kesir kuruş");
  // 1.234,50 KES → 1.235; 1.234,49 → 1.234 (çarpan 1)
  assert.equal(yuzdeIleYuvarla(1_234_50, 10_000, 0), 1_235_00);
  assert.equal(yuzdeIleYuvarla(1_234_49, 10_000, 0), 1_234_00);
  // %10 artış ve azalış: 1.999 KES → 2.198,9 → 2.199; → 1.799,1 → 1.799
  assert.equal(yuzdeIleYuvarla(1_999_00, 11_000, 0), 2_199_00);
  assert.equal(yuzdeIleYuvarla(1_999_00, 9_000, 0), 1_799_00);
  // TRY kuruşa: 19,99 × 1,1 = 21,989 → 21,99
  assert.equal(yuzdeIleYuvarla(1_999, 11_000, 2), 2_199);
  // Kayan noktanın kaçırdığı yarı: 2,5 × %15 = 0,375 → kuruşta 0,38 (yukarı)
  assert.equal(yuzdeIleYuvarla(250, 1_500, 2), 38);
  assert.equal(bazPuan(12.5), 1250);
  assert.equal(bazPuan(-10), -1000);
  for (let t = 0; t < 5_000_00; t += 777) for (const c of [9_000, 11_000, 8_750]) assert.equal(yuzdeIleYuvarla(t, c, 0) % 100, 0, `${t} ${c}`);
});

// ---------------------------------------------------------------- Toplu işlem

test("toplu: fiyat ve yüzde satış fiyatını değiştirir; liste fiyatı yerinde, aşılırsa atlanır", () => {
  assert.deepEqual(topluSonucu(urun(), islem({ tur: "fiyat", fiyat: 2_500_00 }), KE), { degisir: true, yeni: { fiyat: 2_500_00, listeFiyati: null, vergiKodu: null, siniflandirmaKodu: null } });
  assert.deepEqual(topluSonucu(urun(), islem({ tur: "fiyat", fiyat: 1_999_00 }), KE), { degisir: false, neden: "degismeyen" });
  assert.deepEqual(topluSonucu(urun({ arsivde: true }), islem({ tur: "fiyat", fiyat: 1 }), KE), { degisir: false, neden: "arsiv" });
  const artis = topluSonucu(urun({ listeFiyati: 2_499_00 }), islem({ tur: "yuzde", yuzde: 10 }), KE);
  assert.deepEqual(artis, { degisir: true, yeni: { fiyat: 2_199_00, listeFiyati: 2_499_00, vergiKodu: null, siniflandirmaKodu: null } });
  // Liste fiyatı 2.000: %10 artış 2.199 olurdu → liste satıştan küçük kalırdı
  assert.deepEqual(topluSonucu(urun({ listeFiyati: 2_000_00 }), islem({ tur: "yuzde", yuzde: 10 }), KE), { degisir: false, neden: "liste_kucuk" });
  // Azalış
  assert.equal((topluSonucu(urun(), islem({ tur: "yuzde", yuzde: -10 }), KE) as { yeni: { fiyat: number } }).yeni.fiyat, 1_799_00);
  // Küçük fiyatta %1 değişmeyen kalabilir (1 KES × 1,01 = 1,01 → 1)
  assert.deepEqual(topluSonucu(urun({ fiyat: 100 }), islem({ tur: "yuzde", yuzde: 1 }), KE), { degisir: false, neden: "degismeyen" });
  assert.equal(fiyatIslemiMi("yuzde"), true);
  assert.equal(fiyatIslemiMi("vergi"), false);
});

test("indirim: liste fiyatı korunur (boşsa bugünkü fiyat liste olur); kaldırınca liste fiyatına döner", () => {
  // Liste fiyatı yok: bugünkü fiyat liste olur, satış %10 eksiği
  assert.deepEqual(topluSonucu(urun(), islem({ tur: "indirim", yuzde: 10 }), KE), { degisir: true, yeni: { fiyat: 1_799_00, listeFiyati: 1_999_00, vergiKodu: null, siniflandirmaKodu: null } });
  // Liste fiyatı var: indirim liste fiyatından (indirim üstüne indirim değil)
  assert.deepEqual(topluSonucu(urun({ fiyat: 1_799_00, listeFiyati: 1_999_00 }), islem({ tur: "indirim", yuzde: 20 }), KE), { degisir: true, yeni: { fiyat: 1_599_00, listeFiyati: 1_999_00, vergiKodu: null, siniflandirmaKodu: null } });
  // Aynı indirim ikinci kez: değişmeyen
  assert.deepEqual(topluSonucu(urun({ fiyat: 1_799_00, listeFiyati: 1_999_00 }), islem({ tur: "indirim", yuzde: 10 }), KE), { degisir: false, neden: "degismeyen" });
  // Kaldırma
  assert.deepEqual(topluSonucu(urun({ fiyat: 1_799_00, listeFiyati: 1_999_00 }), islem({ tur: "indirim_kaldir" }), KE), { degisir: true, yeni: { fiyat: 1_999_00, listeFiyati: null, vergiKodu: null, siniflandirmaKodu: null } });
  assert.deepEqual(topluSonucu(urun(), islem({ tur: "indirim_kaldir" }), KE), { degisir: false, neden: "degismeyen" });
  // İndirim yuvarlamada kaybolursa ürün atlanır (liste fiyatı yazılmaz, rev artmaz): 1 KES × %85 = 0,85 → 1 KES
  assert.deepEqual(topluSonucu(urun({ fiyat: 1_00 }), islem({ tur: "indirim", yuzde: 15 }), KE), { degisir: false, neden: "indirim_yok" });
  // %10'da 5 KES (4,5 → 5), %5'te 10 KES (9,5 → 10) de; bir şilin fazlası indirimlenir
  assert.deepEqual(topluSonucu(urun({ fiyat: 5_00 }), islem({ tur: "indirim", yuzde: 10 }), KE), { degisir: false, neden: "indirim_yok" });
  assert.deepEqual(topluSonucu(urun({ fiyat: 10_00 }), islem({ tur: "indirim", yuzde: 5 }), KE), { degisir: false, neden: "indirim_yok" });
  assert.deepEqual(topluSonucu(urun({ fiyat: 6_00 }), islem({ tur: "indirim", yuzde: 10 }), KE), { degisir: true, yeni: { fiyat: 5_00, listeFiyati: 6_00, vergiKodu: null, siniflandirmaKodu: null } });
  // Zaten indirimli ürüne yuvarlamada kaybolan indirim: satış fiyatı liste fiyatına çıkmaz, ürün atlanır
  assert.deepEqual(topluSonucu(urun({ fiyat: 8_00, listeFiyati: 10_00 }), islem({ tur: "indirim", yuzde: 3 }), KE), { degisir: false, neden: "indirim_yok" });
  // Bedava ürün (0 KES): indirim yok
  assert.deepEqual(topluSonucu(urun({ fiyat: 0 }), islem({ tur: "indirim", yuzde: 50 }), KE), { degisir: false, neden: "indirim_yok" });
});

test("indirim fiyatı artırmaz: zaten daha ucuza satılan ürün atlanır, daha derin indirim uygulanır", () => {
  const u = urun({ fiyat: 700_00, listeFiyati: 1_000_00 });
  assert.deepEqual(topluSonucu(u, islem({ tur: "indirim", yuzde: 20 }), KE), { degisir: false, neden: "daha_ucuz" });
  assert.deepEqual(topluSonucu(u, islem({ tur: "indirim", yuzde: 30 }), KE), { degisir: false, neden: "degismeyen" }, "eşit fiyat bugünkü yolundan");
  assert.deepEqual(topluSonucu(u, islem({ tur: "indirim", yuzde: 40 }), KE), { degisir: true, yeni: { fiyat: 600_00, listeFiyati: 1_000_00, vergiKodu: null, siniflandirmaKodu: null } });
  // Liste fiyatı yoksa indirim bugünkü fiyattan: davranış aynı
  assert.deepEqual(topluSonucu(urun({ fiyat: 700_00 }), islem({ tur: "indirim", yuzde: 20 }), KE), { degisir: true, yeni: { fiyat: 560_00, listeFiyati: 700_00, vergiKodu: null, siniflandirmaKodu: null } });
  assert.equal(urunMetinleri("tr").atlamaNedeni.daha_ucuz, "Zaten daha ucuza satılıyor: fiyat artardı");
  assert.equal(urunMetinleri("en").atlamaNedeni.daha_ucuz, "Already sold for less: the price would go up");
});

test("toplu: vergi ve sınıflandırma kodu; şubenin ön denetimi; özet satırı", () => {
  const s = topluSonucu(urun(), islem({ tur: "siniflandirma", kod: "ab1234" }), KE);
  assert.deepEqual(s, { degisir: true, yeni: { fiyat: 1_999_00, listeFiyati: null, vergiKodu: null, siniflandirmaKodu: "AB1234" } });
  assert.deepEqual(topluSonucu(urun({ siniflandirmaKodu: "AB1234" }), islem({ tur: "siniflandirma", kod: null }), KE), { degisir: true, yeni: { fiyat: 1_999_00, listeFiyati: null, vergiKodu: null, siniflandirmaKodu: null } });
  // KES'te kuruşlu fiyat ve ülkenin kodlarında olmayan vergi kodu ön denetimde
  assert.match(topluIslemHatasi(islem({ tur: "fiyat", fiyat: 1_999_50 }), KE) ?? "", /tam/);
  assert.equal(topluIslemHatasi(islem({ tur: "fiyat", fiyat: 1_999_50 }), TR), null);
  assert.notEqual(topluIslemHatasi(islem({ tur: "vergi", kod: "Q" }), KE), null);
  assert.equal(topluIslemHatasi(islem({ tur: "yuzde", yuzde: 5 }), KE), null);
  const tl = (v: number) => `${(v / 100).toLocaleString("en-KE")} KES`;
  assert.equal(topluOzetMetni(islem({ tur: "yuzde", yuzde: 10 }), 120, tl, "KE"), "Toplu fiyat: 120 ürün, %10 artış");
  assert.equal(topluOzetMetni(islem({ tur: "yuzde", yuzde: -12.5 }), 1200, tl, "KE"), "Toplu fiyat: 1.200 ürün, %12,5 azalış");
  assert.equal(topluOzetMetni(islem({ tur: "indirim", yuzde: 10 }), 3, tl, "KE"), "Toplu indirim: 3 ürün, %10 indirim");
  assert.equal(topluOzetMetni(islem({ tur: "fiyat", fiyat: 2_500_00 }), 1, tl, "KE"), "Toplu fiyat: 1 ürün, yeni fiyat 2,500 KES");
  // Vergi: Kenya'da bugünkü gibi "vergi kodu" (kod ve boşta şubenin varsayılanı)
  assert.equal(topluOzetMetni(islem({ tur: "vergi", kod: "C" }), 12, tl, "KE"), "Toplu vergi kodu: 12 ürün, C");
  assert.equal(topluOzetMetni(islem({ tur: "vergi", kod: null }), 12, tl, "KE"), "Toplu vergi kodu: 12 ürün, şubenin varsayılanı");
  assert.equal(topluOzetMetni(islem({ tur: "siniflandirma", kod: "6302600000" }), 4, tl, "KE"), "Toplu sınıflandırma kodu: 4 ürün, 6302600000");
});

test("toplu (sahibin kararı, 15 Aralık 2026: Türkiye ve Kenya ayrı): sınıflandırma kodu yalnız Kenya'da; Türkiye'de özet KDV oranı", () => {
  // Tür listesi: Kenya'da yedi tür, Türkiye'de sınıflandırma kodu (KRA alanı) yok
  assert.deepEqual(topluTurleri(true), TOPLU_TURLERI);
  assert.deepEqual(topluTurleri(false), ["fiyat", "yuzde", "indirim", "indirim_kaldir", "vergi", "az_esigi"]);
  // Sunucunun ön denetimi: Türkiye'de toplu sınıflandırma (eski sekme, elle istek) reddedilir; boşaltmak da (yazım). Kenya'da aynı
  assert.equal(topluIslemHatasi(islem({ tur: "siniflandirma", kod: "6302600000" }), TR), TOPLU_SINIFLANDIRMA_YALNIZ_KENYA);
  assert.equal(topluIslemHatasi(islem({ tur: "siniflandirma", kod: null }), TR), TOPLU_SINIFLANDIRMA_YALNIZ_KENYA);
  assert.equal(topluIslemHatasi(islem({ tur: "siniflandirma", kod: "6302600000" }), { country: null }), TOPLU_SINIFLANDIRMA_YALNIZ_KENYA, "boş ülke Türkiye sayılır");
  assert.equal(topluIslemHatasi(islem({ tur: "siniflandirma", kod: "6302600000" }), KE), null);
  assert.equal(topluIslemHatasi(islem({ tur: "siniflandirma", kod: null }), KE), null);
  assert.equal(hataMetni(TOPLU_SINIFLANDIRMA_YALNIZ_KENYA, "en"), "The classification code is used only in a Kenya store");
  // Türkiye'de öbür toplu işlemler eskisi gibi (KDV oranı da)
  assert.equal(topluIslemHatasi(islem({ tur: "vergi", kod: "20" }), TR), null);
  assert.equal(topluIslemHatasi(islem({ tur: "indirim", yuzde: 10 }), TR), null);
  // Özet satırı: Türkiye'de alan KDV oranı, değer "%20", boşta mağazanın oranı
  const tl = (v: number) => `${(v / 100).toLocaleString("tr-TR")} ₺`;
  assert.equal(topluOzetMetni(islem({ tur: "vergi", kod: "20" }), 12, tl, "TR"), "Toplu KDV oranı: 12 ürün, %20");
  assert.equal(topluOzetMetni(islem({ tur: "vergi", kod: "0" }), 1, tl, "TR"), "Toplu KDV oranı: 1 ürün, %0");
  assert.equal(topluOzetMetni(islem({ tur: "vergi", kod: null }), 3, tl, "TR"), "Toplu KDV oranı: 3 ürün, mağazanın oranı");
  assert.equal(topluOzetMetni(islem({ tur: "yuzde", yuzde: 10 }), 120, tl, "TR"), "Toplu fiyat: 120 ürün, %10 artış");
});

test("şema: yüzde sıfır değil ve en çok iki ondalık; indirim 0–100 arası; fazla alan ve bilinmeyen tür reddedilir", () => {
  const red = (g: unknown) => assert.equal(topluIslemSemasi.safeParse(g).success, false, JSON.stringify(g));
  red({ tur: "yuzde", yuzde: 0 });
  red({ tur: "yuzde", yuzde: 1.234 });
  red({ tur: "yuzde", yuzde: -95 });
  red({ tur: "indirim", yuzde: 0 });
  red({ tur: "indirim", yuzde: 100 });
  red({ tur: "fiyat", fiyat: 10.5 });
  red({ tur: "fiyat", fiyat: -1 });
  red({ tur: "fiyat", fiyat: 100, fazla: 1 });
  red({ tur: "sil" });
  red(null);
  assert.equal(topluIslemSemasi.parse({ tur: "indirim", yuzde: 12.5 }).tur, "indirim");
  assert.deepEqual(topluIslemSemasi.parse({ tur: "vergi", kod: " b " }), { tur: "vergi", kod: "B" });
  assert.deepEqual(topluIslemSemasi.parse({ tur: "vergi", kod: "" }), { tur: "vergi", kod: null });
});

// ---------------------------------------------------------------- Kategori ağacı

test("ağaç: düğümün sayısı kendisi ve altı; kategorisiz ayrı; ada göre sıralı; düz liste ve zincir", () => {
  const a = kategoriAgaciKur([
    { yol: "Bedroom > Bed Linen > Duvet Covers", n: 40 },
    { yol: "Bedroom > Bed Linen", n: 5 },
    { yol: "Bedroom > Blankets", n: 10 },
    { yol: "bath > Towels", n: 7 },
    { yol: null, n: 3 },
  ]);
  assert.equal(a.toplam, 65);
  assert.equal(a.kategorisiz, 3);
  assert.deepEqual(
    a.kokler.map((d) => [d.ad, d.sayi]),
    [
      ["bath", 7],
      ["Bedroom", 55],
    ],
  );
  const bed = a.kokler[1];
  assert.deepEqual(
    bed.cocuklar.map((d) => [d.yol, d.sayi]),
    [
      ["Bedroom > Bed Linen", 45],
      ["Bedroom > Blankets", 10],
    ],
  );
  assert.deepEqual(
    agacDuzlestir(a.kokler).map((d) => `${d.derinlik}:${d.ad}:${d.sayi}`),
    ["0:bath:7", "1:Towels:7", "0:Bedroom:55", "1:Bed Linen:45", "2:Duvet Covers:40", "1:Blankets:10"],
  );
  assert.deepEqual(yolZinciri("A > B > C"), ["A", "A > B", "A > B > C"]);
  assert.deepEqual(yolZinciri(null), []);
  // Türkçe harmanlama: ı "h" ile "i" arasında, ç "c"den sonra
  assert.deepEqual(kategoriAgaciKur(["Çocuk", "Isıtıcı", "İp", "Cam", "Hamam"].map((yol) => ({ yol, n: 1 }))).kokler.map((d) => d.ad), ["Cam", "Çocuk", "Hamam", "Isıtıcı", "İp"]);
  assert.deepEqual(kategoriAgaciKur([]), { kokler: [], kategorisiz: 0, toplam: 0 });
});

// ---------------------------------------------------------------- Kör sayım

test("kör sayım: açık sayım ürünü kapsıyorsa stok.onay'sız kişi adedi görmez", () => {
  const nevresim = { id: 7, kategoriYolu: "Bedroom > Bed Linen > Duvet Covers" };
  const havlu = { id: 9, kategoriYolu: "Bath > Towels" };
  const kategorisiz = { id: 11, kategoriYolu: null };
  const tam: AcikSayimKapsami = { kapsam: "tam", kategoriler: [], urunler: null };
  const bolum: AcikSayimKapsami = { kapsam: "bolum", kategoriler: ["Bedroom > Bed Linen"], urunler: null };
  const donmus: AcikSayimKapsami = { kapsam: "bolum", kategoriler: ["Kitchen"], urunler: [9] };
  for (const u of [nevresim, havlu, kategorisiz]) assert.equal(sayimKapsar(tam, u), true, "tam sayım her ürünü");
  assert.equal(sayimKapsar(bolum, nevresim), true);
  assert.equal(sayimKapsar(bolum, havlu), false);
  assert.equal(sayimKapsar(bolum, kategorisiz), false);
  assert.equal(sayimKapsar({ kapsam: "bolum", kategoriler: ["Bedroom > Bed"], urunler: null }, nevresim), false, "önek seviyeyle: Bed ≠ Bed Linen");
  assert.equal(sayimKapsar(donmus, havlu), true, "bitişte dondurulan ürün");
  assert.equal(stokGizli(false, [tam], havlu), true);
  assert.equal(stokGizli(true, [tam], havlu), false, "yetkili görür");
  assert.equal(stokGizli(false, [], havlu), false, "sayım yok");
  assert.equal(stokGizli(false, [bolum], havlu), false, "kapsam dışı");
  // Kategori sayımına okutulmuş kapsam dışı ürün (okutma reddedilmez, satırı onaya girebilir): adedi sayana gizli
  const okutulmus: AcikSayimKapsami = { ...bolum, okutulanlar: [9] };
  assert.equal(sayimKapsar(okutulmus, havlu), true, "okutulan kapsam dışı ürün");
  assert.equal(sayimKapsar(okutulmus, kategorisiz), false, "okutulmayan kapsam dışı ürün");
  assert.equal(stokGizli(false, [okutulmus], havlu), true);
  assert.equal(stokGizli(true, [okutulmus], havlu), false, "yetkili görür");
});

// ---------------------------------------------------------------- Maliyet

test("maliyet: maliyetsiz kopyada anahtar yok; Ürün bul ekranı ve uçları maliyet taşımaz", () => {
  const u = { id: 1, ad: "Towel", alisMaliyeti: 500_00 };
  const m = maliyetsiz(u);
  assert.equal("alisMaliyeti" in m, false);
  assert.equal(JSON.stringify(m).includes("alisMaliyeti"), false);
  assert.equal(u.alisMaliyeti, 500_00, "asıl nesne değişmez");
  for (const f of ["src/components/magaza/urun-bul-ekrani.tsx", "src/app/panel/magaza/urun-bul/page.tsx", "src/components/magaza/urun-listesi.tsx", "src/components/magaza/toplu-islem.tsx", "src/components/magaza/urun-parcalari.tsx"]) {
    const src = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(src, /alisMaliyeti\s*[:=,}]|\.alisMaliyeti/, `${f}: maliyet alanı okunmaz`);
  }
  // Ürün bulmanın veri katmanı yanıtı maliyetsiz kurar (yanit(r, false)); maliyet sütununu ayrıca okumaz
  const bul = read("src/server/perakende/urun-bul.ts");
  assert.doesNotMatch(bul, /alisMaliyeti|alis_maliyeti/);
  const k = read("src/server/perakende/katalog.ts");
  for (const fn of ["koduylaBul", "urunGetirMaliyetsiz", "grupCesitleri", "adlaBul"]) {
    const govde = k.slice(k.indexOf(`export async function ${fn}`), k.indexOf("\n}\n", k.indexOf(`export async function ${fn}`)));
    assert.match(govde, /yanit\(r, false, false\)/, `${fn}: maliyet de az kalan eşiği de yok`);
    assert.doesNotMatch(govde, /maliyetGorur|yanit\(r, true\)/, fn);
  }
  // Ürün sayfası: form maliyeti yalnız yöneticide alır; liste maliyetsiz
  const sayfa = read("src/app/panel/magaza/urunler/[id]/page.tsx");
  assert.match(sayfa, /const formUrunu = maliyet \? urun : maliyetsiz\(urun\)/);
  assert.match(read("src/app/panel/magaza/urunler/page.tsx"), /\.\.\.maliyetsiz\(u\)/);
});

// ---------------------------------------------------------------- Metinler ve para

test("metin: iki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok", () => {
  const tr = urunMetinleri("tr");
  const en = urunMetinleri("en");
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  assert.equal(urunMetinleri("sw"), tr, "tanınmayan dil Türkçe");
  const duz = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "function" ? [String((v as (...a: unknown[]) => unknown)(3, "Ada", 0))] : v && typeof v === "object" ? Object.values(v).flatMap(duz) : []);
  for (const metin of duz(en)) assert.doesNotMatch(metin, /[çğışöüÇĞİŞÖÜ]/, metin);
  for (const m of [tr, en]) for (const b of [m.baslik, m.urunBul, m.yeniUrun, m.topluIslem]) assert.doesNotMatch(b, /\.$/, b);
  // "On sale" perakendede indirimli diye okunur: süzgeç, rozet ve form "Active / Inactive" der; Türkçesi aynı
  assert.deepEqual([en.durum.satista, en.durum.satis_disi, en.rozet.satista, en.rozet.satisDisi, en.satista], ["Active", "Inactive", "Active", "Inactive", "Active"]);
  assert.deepEqual([urunMetinleri("tr").durum.satista, urunMetinleri("tr").durum.satis_disi], ["Satışta", "Satış dışı"]);
  assert.equal(urunSayfaBasligi({ locale: "en" }, "liste"), "Products");
  assert.equal(urunSayfaBasligi({ locale: "tr" }, "bul"), "Ürün bul");
  assert.equal(urunSayfaBasligi(null, "yeni"), "Yeni ürün");
  // Toplu içe aktarma (KP-21): Ürünler başlığının düğmesi ve sayfanın sekme başlığı
  assert.deepEqual([en.iceAktar, tr.iceAktar], ["Import", "İçe aktar"]);
  assert.equal(urunSayfaBasligi({ locale: "en" }, "ice_aktar"), "Import products");
  assert.equal(urunSayfaBasligi({ locale: "tr" }, "ice_aktar"), "Ürünleri içe aktar");
  assert.deepEqual([en.iceAktarma, en.iceAktarmaGeriAlindi], ["import", "import undone"], "ürün geçmişinin rozetleri");
});

test("metin: veri katmanının ve şemanın her ret cümlesi İngilizceye çevrilir (genel cümleye düşmez)", () => {
  const genel = urunMetinleri("en").hataGenel;
  const dosyalar = [
    "src/server/perakende/katalog.ts",
    "src/lib/perakende/katalog.ts",
    "src/lib/perakende/urun-ekrani.ts",
    "src/server/actions/magaza-urun.ts",
    "src/server/perakende/urun-bul.ts",
    // Toplu içe aktarma (KP-21)
    "src/server/perakende/ice-aktarma.ts",
    "src/server/actions/magaza-ice-aktarma.ts",
  ];
  let sayi = 0;
  for (const f of dosyalar) {
    // Cümleler hata kataloğunda (hata-metin.ts): okuyucu Türkçesini kullanıldığı yere yazar
    const src = turkceKaynak(f);
    for (const m of src.matchAll(/(?:UserError\(|message: |return |= )"([^"]*[ğüşıöçĞÜŞİÖÇ][^"]*)"/g)) {
      sayi++;
      const en = hataMetni(m[1], "en");
      assert.notEqual(en, genel, `${f}: "${m[1]}" İngilizcesi yok`);
      assert.doesNotMatch(en, /[çğışöüÇĞİŞÖÜ]/, en);
    }
  }
  assert.ok(sayi > 30, `cümle sayısı ${sayi}`);
  // Değişkenli cümleler
  assert.equal(hataMetni("Bu barkod bu şubede başka bir üründe: Towel", "en"), "This barcode is already on another product in this store: Towel");
  assert.equal(hataMetni("Toplu işlem en çok 5.000 ürüne uygulanır: süzgeci daraltın", "en"), "A bulk change covers at most 5,000 products: narrow the filter");
  assert.equal(hataMetni("Ürün siz düzenlerken değişti: yeniden yükleyin", "en"), "The product changed while you were editing: reload");
  assert.equal(hataMetni("tanınmayan bir cümle", "en"), genel);
  assert.equal(hataMetni("Türkçe kalır", "tr"), "Türkçe kalır");
  // Türkçe metinlerin örneği Türkçe (İngilizce metinler aynı): kategori yolu ve nitelik adı
  assert.equal(urunMetinleri("tr").kategoriIpucu, "Seviyeler > ile: Yatak odası > Ev tekstili > Nevresim takımı");
  assert.equal(urunMetinleri("en").kategoriIpucu, "Levels separated by >: Bedroom > Bed Linen > Duvet Covers");
  assert.equal(hataMetni("Niteliğin adını yazın (ör. Renk)", "en"), "Enter the attribute name (e.g. Colour)");
  assert.doesNotMatch(read("src/lib/perakende/katalog.ts"), /ör\. Colour/, "Türkçe cümlede İngilizce örnek yok");
});

test("para: KES tam şilin, binlik ayıracıyla; formdaki fiyat şubenin kesriyle okunur", () => {
  const bosluk = (v: string) => v.replace(/\u00a0/g, " ");
  assert.match(fiyatMetni(1_250_00, "KES", "en-KE"), /\u00a0KES$/, "simgeden önce bölünmez boşluk");
  assert.equal(bosluk(fiyatMetni(1_250_00, "KES", "en-KE")), "1,250 KES");
  assert.equal(bosluk(fiyatMetni(1_250_50, "TRY", "tr-TR")), "1.250,50 ₺");
  assert.equal(fiyatMetni(null, "KES", "en-KE"), "–");
  assert.equal(fiyatOku("1250", 0), 1_250_00);
  assert.equal(fiyatOku("1,250", 0), 1_250_00);
  assert.equal(fiyatOku("1 250", 0), 1_250_00);
  assert.equal(fiyatOku("1250.00", 0), 1_250_00);
  assert.ok(Number.isNaN(fiyatOku("1250.50", 0)), "KES'te kuruş yok");
  assert.ok(Number.isNaN(fiyatOku("12a", 0)));
  assert.equal(fiyatOku("12,50", 2), 1_250);
  assert.equal(fiyatOku("1.250,5", 2), NaN);
  assert.equal(fiyatOku("", 0), null);
  assert.equal(fiyatAlani(1_250_00, 0), "1250");
  assert.equal(fiyatAlani(1_250_50, 2), "1250.50");
  assert.equal(fiyatAlani(null, 0), "");
});

test("an ve adres: kasanın anı şubenin saat diliminde; liste adresi varsayılanları yazmaz", () => {
  assert.equal(saatDilimiOf("KE"), "Africa/Nairobi");
  assert.equal(saatDilimiOf("TR"), "Europe/Istanbul");
  assert.equal(saatDilimiOf(null), "Europe/Istanbul");
  assert.match(anMetni("2026-12-12T11:05:00Z", "en-KE", "Africa/Nairobi"), /14:05/);
  assert.match(anMetni("2026-12-12T11:05:00Z", "tr-TR", "Europe/Istanbul"), /14:05/);
  assert.equal(anMetni("bozuk", "en-KE", "Africa/Nairobi"), "");
  assert.equal(listeDurumuOf("arsiv"), "arsiv");
  assert.equal(listeDurumuOf("sil"), "acik");
  assert.equal(sayfaOf("3"), 3);
  for (const v of ["0", "-1", "1.5", "abc", undefined, "99999999"]) assert.equal(sayfaOf(v), 1, String(v));
  assert.equal(listeAdresi("/panel/magaza/urunler", {}), "/panel/magaza/urunler");
  assert.equal(listeAdresi("/panel/magaza/urunler", { q: "towel", durum: "acik", sayfa: 1 }), "/panel/magaza/urunler?q=towel");
  assert.equal(listeAdresi("/x", { durum: "arsiv", kategori: "Bath > Towels", sayfa: 2 }), "/x?durum=arsiv&kategori=Bath+%3E+Towels&sayfa=2");
});

// ---------------------------------------------------------------- Kapı

test("kapı: Ürünler eylemleri katalog.yonet, Ürün bul eylemleri stok.say ile; kişi oturumdan, rol istemciden okunmaz", () => {
  const src = read("src/server/actions/magaza-urun.ts");
  const govde = (ad: string) => src.slice(src.indexOf(`export async function ${ad}(`), src.indexOf("\n}\n", src.indexOf(`export async function ${ad}(`)));
  for (const ad of ["magazaUrunuKaydet", "magazaUrunuArsivle", "magazaUrununuAc", "magazaTopluOnizle", "magazaTopluUygula"]) {
    assert.match(govde(ad), /const me = await requireCan\("katalog\.yonet", "sube"\);/, ad);
  }
  for (const ad of ["magazaUrunBul", "magazaUrunKarti", "magazaUrunAdlaBul", "magazaUrunYeriKaydet"]) assert.match(govde(ad), /const me = await requireCan\("stok\.say", "sube"\);/, ad);
  assert.doesNotMatch(src, /requireUser\(/);
  assert.match(src, /import \{ magazaKisisiOf as kisiOf \} from "@\/server\/perakende\/kisi";/);
  assert.match(
    read("src/server/perakende/kisi.ts"),
    /export function magazaKisisiOf\(me: CurrentUser\): MagazaKisisi \{\n\s+return \{ id: me\.id, name: me\.name, role: me\.role, branchId: me\.branchId \?\? null, subeKapsami: me\.subeKapsami, anaIsletme: me\.anaIsletme \};/,
  );
  // Sayfalar: Ürünler katalog.yonet, Ürün bul stok.say ile kapılanır
  for (const f of ["src/app/panel/magaza/urunler/page.tsx", "src/app/panel/magaza/urunler/yeni/page.tsx", "src/app/panel/magaza/urunler/[id]/page.tsx", "src/app/panel/magaza/urunler/ice-aktar/page.tsx"]) {
    assert.match(read(f), /urunKapisi\("katalog\.yonet"\)/, f);
  }
  assert.match(read("src/app/panel/magaza/urun-bul/page.tsx"), /urunKapisi\("stok\.say"\)/);
  // Toplu içe aktarmanın eylemleri (KP-21): aynı kapı ve aynı kişi kalıbı
  const ice = read("src/server/actions/magaza-ice-aktarma.ts");
  const iceGovde = (ad: string) => ice.slice(ice.indexOf(`export async function ${ad}(`), ice.indexOf("\n}\n", ice.indexOf(`export async function ${ad}(`)));
  for (const ad of ["magazaIceAktarmaOnizle", "magazaIceAktarmaYenidenOnizle", "magazaIceAktarmaUygula", "magazaIceAktarmaGeriAlOnizle", "magazaIceAktarmaGeriAl", "magazaIceAktarmaDosyasi"]) {
    assert.ok(ice.includes(`export async function ${ad}(`), `${ad} var`);
    assert.match(iceGovde(ad), /^export async function \w+\([^\n]*\n  return tutucuyla\(async \(\) => \{\n    const me = await requireCan\("katalog\.yonet", "sube"\);/, ad);
  }
  assert.doesNotMatch(ice, /requireUser\(/);
  // İndirme yazmaz (sayfayı yenilemez) ve dosyayı base64 döndürür; içe aktarma sayfası eylemlere 60 saniye verir
  assert.doesNotMatch(iceGovde("magazaIceAktarmaDosyasi"), /yenile\(\)/, "indirme sayfayı yenilemez");
  assert.match(iceGovde("magazaIceAktarmaDosyasi"), /toString\("base64"\)/, "dosya base64 döner");
  const sayfa = read("src/app/panel/magaza/urunler/ice-aktar/page.tsx");
  assert.match(sayfa, /^export const maxDuration = 60;$/m, "sayfanın eylemleri 60 saniye");
  assert.match(sayfa, /urunSayfaBasligi\(await selectedBranchRow\(\)\.catch\(\(\) => null\), "ice_aktar"\)/, "sekme başlığı şubenin dilinde");
  assert.match(sayfa, /iceAktarmaGecmisi\(k\.kisi, k\.sube\.id\)/, "geçmiş kapının kişisiyle");
  assert.match(sayfa, /\/\^\\d\{1,10\}\$\/\.test\(ham\)/, "?aktarma= yalnız rakam");
  // Ürünler başlığında "İçe aktar" düğmesi
  assert.match(read("src/app/panel/magaza/urunler/page.tsx"), /href=\{MAGAZA_ICE_AKTAR_YOLU\}[^>]*data-ice-aktar=""/, "Ürünler başlığında İçe aktar");
  assert.match(ice, /import \{ magazaKisisiOf as kisiOf \} from "@\/server\/perakende\/kisi";/);
});
