// Mağaza sayımının bitişi ve onayı (KP-48b; docs/MAGAZA-STOK.md › Bitiş ve onay ekranı): saf kurallar ve kaynak denetimleri.
//
// - "iki kez sayılmış olabilir": aynı bölümde aynı ürün iki ayrı cihazdan; bölümsüz okutma girmez, bölüm adı sadeleşir
// - Bitir'in "hâlâ okutuyor olabilir" uyarısı: başka cihazda bekleyen ya da son birkaç dakikada okutma; bu cihaz sayılmaz
// - onay düğmesi: incelemede ve (sayılmayan varsa) seçim yapılmışsa; varsayılan seçim yok, seçim gerekmiyorsa "Değiştirme"
// - fark özeti ve kararla değişen ürün; süzgeç, arama ve sayfa okuması; yetkilinin eylemleri belgenin geçişlerinden
// - veri katmanının cümlesi → ekranın kodu (İngilizce mağaza Türkçe cümle görmez); iki dilin metinleri aynı anahtarlarla
// - telefonun gönderimindeki isteğe bağlı `kuyrukta` alanı (geriye uyumlu: yoksa da bozuksa da gönderim geçer)
// - kör sayım: sayanın gördüğü yeni bileşenler ve durum kartı beklenen, fark, stok taşımaz
// - farkın para değeri (KP-24b; yalnız yönetici): eksik, fazla, net, sıfırlanacak, maliyetsiz, kesirli adet ve yuvarlama
//   (Stok özeti'yle aynı kural), satırın değeri, para biçimi (Türk lirası ve KES), fark listesinin değersiz (müdür) ve
//   değerli (yönetici) çizimi, sayım ekranının para sınıfı

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FarkListesi } from "../src/components/magaza/fark-listesi";
import { EKRAN_PARA_SINIFI, ekranParadaAcik } from "../src/lib/ekran-para";
import { partidenSonraKalan, type KuyrukKaydi } from "../src/lib/perakende/sayim-kuyruk";
import {
  aramaOku,
  BELGE_DEGISTI,
  bolumAnahtari,
  cihazAdiOf,
  cihazEtiketi,
  FARK_ARAMA_EN_COK,
  FARK_SUZGECLERI,
  farkDegeri,
  farkOzeti,
  farkSatirDegeri,
  farkSuzgeciOku,
  geridekiCihazlar,
  GERIDE_KALAN_MS,
  gonderilecekKarar,
  ikiKezSayilmisOlabilir,
  kararGerekli,
  kararlaDegisen,
  kasaUyarisiDurumu,
  onayaGirer,
  onayDugmesiEtkin,
  penceredeMaliyetsiz,
  penceredeMaliyetsizAdet,
  sifirlamaDahilNet,
  sifirlamayaGirer,
  sayfaOku,
  sayimEylemHatasi,
  sayimEylemleriOf,
  surumTutar,
  type SayimCihazi,
  type SayimEylemHatasi,
} from "../src/lib/perakende/sayim-onay";
import { degerYaz, farkDegeriniYaz, kuyrukMetni, ONAY_METINLERI, onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { stokOzetiHesapla } from "../src/lib/perakende/stok-ozeti";
import type { FarkListesi as FarkListesiVerisi } from "../src/server/perakende/stok-belgesi";
import { KOR_SAYIM_YASAK_ANAHTARLAR, sayimZarfiSemasi } from "../src/lib/perakende/sayim-ucu";
import { acilisaCevirmeHatasi, acilisUyarisiGerekir, BELGE_DURUMLARI, gecis } from "../src/lib/perakende/stok-belgesi";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { sayimMetinleri } from "../src/lib/perakende/sayim-metin";
import { KASA_STOK_METNI } from "../src/lib/perakende/stok-kasa";
import { semaKaynagi } from "./helpers/bolunmus-kaynak";

const ROOT = join(import.meta.dirname, "..");
/** Tutar ile para işareti arasındaki bölünmez boşluk (fiyatMetni) */
const NBSP = "\u00a0";
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ---------------------------------------------------------------- İki kez sayılmış olabilir

test("iki kez: aynı bölümde aynı ürün iki ayrı cihazdan; aynı cihazın iki okutması ve bölümsüz okutma girmez", () => {
  assert.deepEqual(
    ikiKezSayilmisOlabilir([
      { urunId: 5, bolum: "Raf 3", cihaz: "telefonA" },
      { urunId: 5, bolum: "  raf   3 ", cihaz: "telefonB" },
      { urunId: 7, bolum: "Raf 3", cihaz: "telefonA" },
      { urunId: 7, bolum: "Raf 3", cihaz: "telefonA" },
      { urunId: 9, bolum: null, cihaz: "telefonA" },
      { urunId: 9, bolum: "", cihaz: "telefonB" },
      { urunId: 11, bolum: "Raf 1", cihaz: "telefonA" },
      { urunId: 11, bolum: "Raf 2", cihaz: "telefonB" },
      { urunId: 2, bolum: "Depo", cihaz: "x" },
      { urunId: 2, bolum: "DEPO", cihaz: "kasa:1" },
    ]),
    [2, 5],
  );
  assert.deepEqual(ikiKezSayilmisOlabilir([]), []);
  // Deponun bölümü kimliğiyle: adı arada değişse de aynı bölüm, boşalan adı alan başka bölüm değil. Kimliksiz okutma (eski sayfa,
  // çevrimdışı telefon) adıyla o üründe tek bölümü buluyorsa o bölümdür
  assert.deepEqual(
    ikiKezSayilmisOlabilir([
      { urunId: 5, bolum: "Raf A1", bolumId: 10, cihaz: "telefonA" },
      { urunId: 5, bolum: "Raf Z9", bolumId: 10, cihaz: "telefonB" },
      { urunId: 7, bolum: "Raf A1", bolumId: 10, cihaz: "telefonA" },
      { urunId: 7, bolum: "Raf A1", bolumId: 11, cihaz: "telefonB" },
      { urunId: 9, bolum: "Raf A1", bolumId: 10, cihaz: "telefonA" },
      { urunId: 9, bolum: "raf  a1", bolumId: null, cihaz: "telefonB" },
    ]),
    [5, 9],
  );
  const iki = (...l: [string | null, number | null, string, string?][]) =>
    ikiKezSayilmisOlabilir(l.map(([bolum, bolumId, cihaz, bolumAdi]) => ({ urunId: 1, bolum, bolumId, cihaz, bolumAdi })));
  assert.deepEqual(iki(["Raf A1", null, "eski"], ["Raf A1", 10, "yeni"]), [1], "sıra fark etmez");
  assert.deepEqual(iki(["Raf A1", 10, "yeni"], ["Raf A1", null, "yeni"]), [], "aynı telefon");
  assert.deepEqual(iki(["Raf A2", null, "eski"], ["Raf A1", 10, "yeni"]), [], "başka ad");
  assert.deepEqual(iki([null, null, "eski"], ["Raf A1", 10, "yeni"]), [], "bölümsüz okutma girmez");
  assert.deepEqual(iki(["Raf Z9", null, "eski"], ["Raf A1", 10, "yeni", "Raf Z9"]), [1], "bölümün bugünkü adı");
  // Ad iki bölüme uyuyor: hangisi olduğu bilinmez, metin kendi başına kalır
  assert.deepEqual(iki(["Raf A1", null, "eski"], ["Raf A1", 10, "yeni", "Raf Z9"], ["Raf A1", 11, "yeni", "Raf A1"]), []);
  assert.deepEqual(iki(["Raf A1", null, "eski"], ["Raf A1", null, "eski2"], ["Raf A1", 10, "yeni", "Raf Z9"], ["Raf A1", 11, "yeni", "Raf A1"]), [1]);
  assert.equal(bolumAnahtari("  Raf  3 "), "raf 3");
  assert.equal(bolumAnahtari("   "), null);
  assert.equal(bolumAnahtari(null), null);
});

test("iki kez: Türkçe I'lar bölümü ayırmaz (telefon klavyesi ilk harfi büyütür: \"İç Raf\" = \"iç raf\" = \"IÇ RAF\")", () => {
  const anahtar = bolumAnahtari("iç raf");
  for (const b of ["İç Raf", "IÇ RAF", " iç  raf ", "İÇ RAF", "ıç raf"]) assert.equal(bolumAnahtari(b), anahtar, b);
  assert.equal(anahtar, "iç raf");
  assert.ok(!/\u0307/.test(bolumAnahtari("İç Raf")!), "birleşik nokta kalmaz");
  assert.equal(bolumAnahtari("Shelf 7"), bolumAnahtari("SHELF 7"), "İngilizce etiket bozulmaz");
  assert.equal(bolumAnahtari("Shelf 7"), "shelf 7");
  assert.notEqual(bolumAnahtari("Żywność"), bolumAnahtari("zywnosc"), "başka harfin noktası silinmez");
  assert.deepEqual(
    ikiKezSayilmisOlabilir([
      { urunId: 4, bolum: "İç Raf", cihaz: "tel-otieno" },
      { urunId: 4, bolum: "iç raf", cihaz: "tel-kamau" },
      { urunId: 6, bolum: "Işık", cihaz: "tel-otieno" },
      { urunId: 6, bolum: "ışık", cihaz: "tel-kamau" },
    ]),
    [4, 6],
  );
});

// ---------------------------------------------------------------- Bitir: geride kalan cihaz

const cihaz = (c: Partial<SayimCihazi> & { cihaz: string }): SayimCihazi => ({ cihazAdi: null, kisiId: 1, kisi: "Ayşe", okutma: 3, sonTemas: null, kuyrukta: null, ...c });

test("Bitir: başka telefonda bekleyen ya da son birkaç dakikada okutan cihaz adıyla; bu cihaz ve eski temas sayılmaz", () => {
  const simdi = "2026-12-12T10:00:00.000Z";
  const once = (ms: number) => new Date(Date.parse(simdi) - ms).toISOString();
  const liste = [
    cihaz({ cihaz: "bu-telefon", kisiId: 1, kuyrukta: 9, sonTemas: once(1000) }),
    cihaz({ cihaz: "bu-telefon", kisiId: 2, kisi: "Can", sonTemas: once(60_000), kuyrukta: 0 }),
    cihaz({ cihaz: "telefonB", kisiId: 3, kisi: "Deniz", kuyrukta: 4, sonTemas: once(3 * 3600_000) }),
    cihaz({ cihaz: "telefonC", kisiId: 4, kisi: "Ece", kuyrukta: 0, sonTemas: once(GERIDE_KALAN_MS + 1000) }),
    cihaz({ cihaz: "telefonD", kisiId: 5, kisi: "Fırat", kuyrukta: null, sonTemas: null }),
  ];
  const g = geridekiCihazlar(liste, { cihaz: "bu-telefon", kisiId: 1, simdi });
  assert.deepEqual(
    g.map((x) => [x.kisi, x.neden]),
    [
      ["Can", "yeni"],
      ["Deniz", "bekleyen"],
    ],
  );
  // Eşik verilebilir; saat yoksa yalnız bekleyen
  assert.equal(geridekiCihazlar(liste, { cihaz: null, kisiId: null, simdi, esikMs: 0 }).length, 2);
  assert.deepEqual(geridekiCihazlar(liste, { cihaz: null, kisiId: null, simdi: "bozuk" }).map((x) => x.neden), ["bekleyen", "bekleyen"]);
});

test("Bitir: uyarı cümlesi kişi ve cihaz adıyla; cihazın adı modelden ya da tarayıcıdan, kasa 'Kasa'", () => {
  assert.equal(ONAY_METINLERI.tr.hala("Deniz", "TC21 · 9F3A"), "Deniz (TC21 · 9F3A) hâlâ okutuyor olabilir");
  assert.equal(ONAY_METINLERI.en.hala("Deniz", "TC21 · 9F3A"), "Deniz (TC21 · 9F3A) may still be scanning");
  assert.equal(cihazAdiOf("Mozilla/5.0 (Linux; Android 11; TC21 Build/RKQ1.210614.002) AppleWebKit/537.36"), "TC21");
  assert.equal(cihazAdiOf("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131 Mobile"), "Android");
  assert.equal(cihazAdiOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "iPhone");
  assert.equal(cihazAdiOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "Windows");
  assert.equal(cihazAdiOf("", "SM-A515F"), "SM-A515F");
  assert.equal(cihazAdiOf("bilinmeyen"), null);
  assert.equal(cihazAdiOf(null, "x".repeat(90))?.length, 40);
  assert.equal(cihazEtiketi({ cihaz: "abcdefgh9f3a", cihazAdi: "TC21" }, "Kasa", "Telefon"), "TC21 · 9F3A");
  assert.equal(cihazEtiketi({ cihaz: "abcdefgh9f3a", cihazAdi: null }, "Kasa", "Telefon"), "Telefon · 9F3A");
  assert.equal(cihazEtiketi({ cihaz: "kasa:k1", cihazAdi: "x" }, "Till", "Phone"), "Till");
});

test("telefonun gönderimi: isteğe bağlı kuyrukta alanı; yoksa ya da bozuksa gönderim geçer, değer yok sayılır", () => {
  const zarf = { v: 1, sube: "nairobi", belge: 3, kisi: 7, cihaz: "abcdefgh12", cihazAdi: null, gonderim: "2026-12-12T10:00:00Z", olaylar: [{}] };
  assert.equal(sayimZarfiSemasi.parse(zarf).kuyrukta, undefined);
  assert.equal(sayimZarfiSemasi.parse({ ...zarf, kuyrukta: 12 }).kuyrukta, 12);
  for (const bozuk of [-1, 1.5, "3", 10_000_000, null]) {
    const p = sayimZarfiSemasi.safeParse({ ...zarf, kuyrukta: bozuk });
    assert.equal(p.success, true, `bozuk kuyrukta ${String(bozuk)} gönderimi düşürmez`);
    assert.equal(p.success && p.data.kuyrukta, undefined);
  }
  // Kuyrukta kalan: partinin ardından
  const k = { bekleyen: [{}, {}, {}, {}, {}] } as unknown as KuyrukKaydi;
  assert.equal(partidenSonraKalan(k, { tur: "okutma", olaylar: [{}, {}, {}] } as never), 2);
  assert.equal(partidenSonraKalan(k, { tur: "duzeltme", duzeltme: {} } as never), 4);
  assert.equal(partidenSonraKalan({ bekleyen: [] } as unknown as KuyrukKaydi, { tur: "okutma", olaylar: [{}] } as never), 0);
});

// ---------------------------------------------------------------- Sürüm

test("sürüm: eylemin taşıdığı sürüm tutmazsa 'Belge değişti, yeniden yükleyin'; verilmezse denetlenmez", () => {
  assert.equal(surumTutar(4, 4), true);
  assert.equal(surumTutar(3, 4), false);
  assert.equal(surumTutar(null, 4), true);
  assert.equal(surumTutar(undefined, 4), true);
  assert.equal(BELGE_DEGISTI, "Belge değişti, yeniden yükleyin");
  assert.deepEqual(sayimEylemHatasi(BELGE_DEGISTI), { kod: "belge_degisti" });
  assert.equal(ONAY_METINLERI.tr.hata({ kod: "belge_degisti" }), BELGE_DEGISTI);
});

// ---------------------------------------------------------------- Fark listesi ve onay

const satir = (fark: number | null, o: Partial<{ sayilmadi: boolean; kasadaYok: boolean; karar: string | null; beklenen: number | null }> = {}) => ({
  sayilmadi: false,
  kasadaYok: false,
  karar: null,
  beklenen: 5,
  fark,
  ...o,
});

test("fark özeti: fark olan, eksik ve fazla adet; sayılmayan, kasada yok ve reddedilen onaya girmez; para yok", () => {
  const satirlar = [satir(-3), satir(2), satir(0), satir(null), satir(-1, { kasadaYok: true }), satir(4, { karar: "ret" }), satir(null, { sayilmadi: true, beklenen: 6 }), satir(null, { sayilmadi: true, beklenen: -2 })];
  const oz = farkOzeti(satirlar);
  assert.deepEqual(oz, { farkOlan: 2, eksik: 3, fazla: 2, sayilmayan: 2, sayilmayanBeklenen: 6, sifirlaDegisen: 2, kasadaYok: 1, degisecek: 2, sifirlanacak: 0 });
  assert.deepEqual(farkOzeti(satirlar, "sifirla").degisecek, 4);
  assert.deepEqual(kararlaDegisen({ farkOlan: 2, sifirlaDegisen: 2 }, "sifirla"), { degisecek: 4, sifirlanacak: 2 });
  assert.deepEqual(kararlaDegisen({ farkOlan: 2, sifirlaDegisen: 2 }, "degistirme"), { degisecek: 2, sifirlanacak: 0 });
  // Hepsi sonradan belgeyle çıkmış (fark 0) ve stoğu zaten 0 olan ürün değişmez; sıfırın altındaki sıfıra çıkar
  const sifirla = farkOzeti([satir(0, { sayilmadi: true, beklenen: 10 }), satir(null, { sayilmadi: true, beklenen: 0 }), satir(null, { sayilmadi: true, beklenen: -2 }), satir(-6, { sayilmadi: true, beklenen: 10 })], "sifirla");
  assert.deepEqual([sifirla.sayilmayan, sifirla.sayilmayanBeklenen, sifirla.degisecek, sifirla.sifirlanacak], [4, 6, 2, 2]);
  assert.equal(onayaGirer(satir(1, { karar: "ret" })), false);
  for (const k of Object.keys(oz)) assert.doesNotMatch(k, /tutar|maliyet|fiyat|deger|para/i, `özette para yok: ${k}`);
});

// ---------------------------------------------------------------- Farkın para değeri (KP-24b)

/** Değerli onay satırı: maliyet alt birimde */
const dsatir = (fark: number | null, maliyet: number | null | undefined, o: Partial<OnaySatiriT> = {}) => ({ sayilmadi: false, kasadaYok: false, karar: null, beklenen: 5, fark, maliyet, ...o });
type OnaySatiriT = { sayilmadi: boolean; kasadaYok: boolean; karar: string | null; beklenen: number | null };

test("fark özeti: reddedilen (ret) sayılmayan satır kasanın sıfırlama listesi gibi sayılmaz; reddedilmeyen aynı", () => {
  // Kasanın listesi (src/server/perakende/stok-kasa-cikti.ts): sıfırlanacaklar sayılmamış ve reddedilmemiş satırlar
  const satirlar = [satir(-3), satir(null, { sayilmadi: true, beklenen: 6 }), satir(null, { sayilmadi: true, beklenen: 4, karar: "ret" })];
  const oz = farkOzeti(satirlar, "sifirla");
  assert.deepEqual([oz.sayilmayan, oz.sayilmayanBeklenen, oz.sifirlanacak, oz.degisecek], [1, 6, 1, 2]);
  assert.equal(sifirlamayaGirer(satirlar[1]), true);
  assert.equal(sifirlamayaGirer(satirlar[2]), false, "ret");
  assert.equal(sifirlamayaGirer(satirlar[0]), false, "sayılmış");
  // Yalnız reddedilen sayılmayan varsa sorulacak karar da yok
  assert.equal(farkOzeti([satir(null, { sayilmadi: true, beklenen: 4, karar: "ret" })]).sayilmayan, 0);
  // Değer: reddedilen sayılmayanın beklenen değeri sıfırlanacaklara girmez, maliyetsizi de sayılmaz
  const d = farkDegeri([dsatir(null, 500_00, { sayilmadi: true, beklenen: 6 }), dsatir(null, 900_00, { sayilmadi: true, beklenen: 4, karar: "ret" }), dsatir(null, null, { sayilmadi: true, beklenen: 2, karar: "ret" })]);
  assert.deepEqual([d.sifirlanacak, d.sifirlanacakMaliyetsiz], [6 * 500_00, 0]);
});

test("farkın değeri: eksik, fazla ve net; sayılmayan, kasada yok ve reddedilen farka girmez; maliyetsiz ayrı sayılır", () => {
  const d = farkDegeri([
    dsatir(-3, 1_250_00), // 3 eksik × 1.250
    dsatir(2, 400_00), // 2 fazla × 400
    dsatir(0, null), // fark 0: maliyet gerekmez, değer 0
    dsatir(null, 999_00), // fark bilinmiyor: değere girmez
    dsatir(-1, 7_000_00, { kasadaYok: true }), // kasada yok: onaya girmez
    dsatir(4, 7_000_00, { karar: "ret" }), // reddedildi: onaya girmez
    dsatir(-6, null), // maliyeti girilmemiş: değere katılmaz, sayılır
    dsatir(1, Number.NaN), // sonlu olmayan maliyet de girilmemiş
    dsatir(null, 500_00, { sayilmadi: true, beklenen: 6 }), // sayılmayan: farka girmez, sıfırlanacak 6 × 500
    dsatir(-9, 900_00, { sayilmadi: true, beklenen: -2 }), // sayılmayan, beklenen eksi: sıfırlanacak 0 (farkı da girmez)
    dsatir(null, null, { sayilmadi: true, beklenen: 3 }), // sayılmayan, maliyetsiz
    dsatir(null, null, { sayilmadi: true, beklenen: 0 }), // beklenen 0: düşen yok, maliyet gerekmez
  ]);
  assert.deepEqual(d, { eksik: 3 * 1_250_00, fazla: 2 * 400_00, net: 2 * 400_00 - 3 * 1_250_00, maliyetsiz: 2, sifirlanacak: 6 * 500_00, sifirlanacakMaliyetsiz: 1, yonler: {
    eksik: { urun: 2, adet: 9, maliyetsizUrun: 1, maliyetsizAdet: 6 },
    fazla: { urun: 2, adet: 3, maliyetsizUrun: 1, maliyetsizAdet: 1 },
    sifirlanacak: { urun: 2, adet: 9, maliyetsizUrun: 1, maliyetsizAdet: 3 },
  } });
  // Fark tarafı farkOzeti'nin satırlarıyla aynı: fark olan iki maliyetli ve iki maliyetsiz ürün
  const oz = farkOzeti([dsatir(-3, 1), dsatir(2, 1), dsatir(-6, null), dsatir(1, Number.NaN), dsatir(4, 1, { karar: "ret" }), dsatir(-1, 1, { kasadaYok: true })]);
  assert.equal(oz.farkOlan, 4);
  // Boş liste
  const bos = { urun: 0, adet: 0, maliyetsizUrun: 0, maliyetsizAdet: 0 };
  assert.deepEqual(farkDegeri([]), { eksik: 0, fazla: 0, net: 0, maliyetsiz: 0, sifirlanacak: 0, sifirlanacakMaliyetsiz: 0, yonler: { eksik: bos, fazla: bos, sifirlanacak: bos } });
  // Pencerede maliyetsiz: Sıfırla seçilince sıfırlanacakların maliyetsizi de
  assert.equal(penceredeMaliyetsiz(d, "degistirme"), 2);
  assert.equal(penceredeMaliyetsiz(d, null), 2);
  assert.equal(penceredeMaliyetsiz(d, "sifirla"), 3);
  // Maliyetsizlerin adedi de aynı satırlardan
  assert.deepEqual([null, "degistirme", "sifirla"].map((k) => penceredeMaliyetsizAdet(d, k as never)), [7, 7, 10]);
  // Net yalnız farktır; Sıfırla'da pencere ayrıca sıfırlama dahil net'i yazar (işlem geçmişinin "net"iyle aynı anlam):
  // +1 fazla × 1.000 ve sayılmayan 10 × 500 → net +1.000, sıfırlama dahil −4.000
  const s = farkDegeri([dsatir(1, 1_000_00), dsatir(null, 500_00, { sayilmadi: true, beklenen: 10 })]);
  assert.equal(s.net, 1_000_00);
  assert.equal(sifirlamaDahilNet(s), -4_000_00);
  assert.equal(sifirlamaDahilNet(d), d.net - d.sifirlanacak);
});

test("farkın değeri: kesirli adet ve yuvarlama satırda (Stok özeti'yle aynı kural); maliyet 0 girilmiş sayılır", () => {
  // Satırda yuvarlanır, toplam yuvarlanmış satırların toplamı: 1,5 × 333 = 499,5 → 500; 0,333 × 1001 = 333,333 → 333
  const d = farkDegeri([dsatir(-1.5, 333), dsatir(0.333, 1001), dsatir(-0.25, 2)]);
  assert.deepEqual([d.eksik, d.fazla, d.net], [500 + 1, 333, 333 - 501]);
  // Eksik de artı miktarla yuvarlanır (simetrik): −2,5 × 1 eksiği 3, +2,5 × 1 fazlası 3
  assert.deepEqual(farkSatirDegeri(dsatir(-2.5, 1), 1), { tur: "tutar", tutar: -3 });
  assert.deepEqual(farkSatirDegeri(dsatir(2.5, 1), 1), { tur: "tutar", tutar: 3 });
  // Stok özeti'yle aynı tutar ve aynı maliyetsiz kuralı (aynı miktar ve maliyet)
  for (const [q, m] of [
    [1.5, 333],
    [0.333, 1001],
    [12, 2_100_00],
    [2.5, 1],
    [7, 0],
  ] as const) {
    const so = stokOzetiHesapla([[1, q]], [{ id: 1, ad: "A", sku: null, barkod: null, nitelikler: [], satisBirimi: "kg", arsiv: false, alisMaliyeti: m }], { deger: true });
    const satir = so.satirlar[0].deger;
    assert.ok(satir?.tur === "tutar", `${q} × ${m}`);
    assert.deepEqual(farkSatirDegeri(dsatir(q, m), m), { tur: "tutar", tutar: satir.tutar }, `${q} × ${m}`);
    assert.deepEqual(farkSatirDegeri(dsatir(-q, m), m), { tur: "tutar", tutar: 0 - satir.tutar }, `−${q} × ${m}`);
  }
  // Maliyet 0: girilmiş (Stok özeti'nde de maliyetsiz sayılmaz), tutar 0 ve eksi sıfır değil
  const sifir = farkSatirDegeri(dsatir(-3, 0), 0);
  assert.deepEqual(sifir, { tur: "tutar", tutar: 0 });
  assert.ok(sifir.tur === "tutar" && Object.is(sifir.tutar, 0), "−0 değil");
  const sifirMaliyet = farkDegeri([dsatir(-3, 0)]);
  assert.deepEqual([sifirMaliyet.eksik, sifirMaliyet.net, sifirMaliyet.maliyetsiz], [0, 0, 0]);
  assert.deepEqual(farkDegeriniYaz(sifirMaliyet, { currency: "KES", yerel: "en-KE" }, onayMetinleri("en").deger).eksik, { metin: `0${NBSP}KES`, bilinmez: false }, "0 girilmiş maliyettir: değer 0 yazılır");
  assert.equal(stokOzetiHesapla([[1, 3]], [{ id: 1, ad: "A", sku: null, barkod: null, nitelikler: [], satisBirimi: "adet", arsiv: false, alisMaliyeti: 0 }], { deger: true }).deger?.maliyetsiz, 0);
  assert.equal(stokOzetiHesapla([[1, 3]], [{ id: 1, ad: "A", sku: null, barkod: null, nitelikler: [], satisBirimi: "adet", arsiv: false, alisMaliyeti: null }], { deger: true }).deger?.maliyetsiz, 1);
  // Sıfırlanacak da satırda yuvarlanır: 2,5 kg × 3 = 7,5 → 8
  assert.equal(farkDegeri([dsatir(null, 3, { sayilmadi: true, beklenen: 2.5 })]).sifirlanacak, 8);
});

test("farkın değeri: satırın değeri tutar, maliyetsiz ya da yok (sayılmadı, kasada yok, ret, fark bilinmiyor)", () => {
  assert.deepEqual(farkSatirDegeri(dsatir(-3, 100), 100), { tur: "tutar", tutar: -300 });
  assert.deepEqual(farkSatirDegeri(dsatir(2, 100), 100), { tur: "tutar", tutar: 200 });
  assert.deepEqual(farkSatirDegeri(dsatir(0, null), null), { tur: "tutar", tutar: 0 });
  assert.deepEqual(farkSatirDegeri(dsatir(-3, null), null), { tur: "maliyetsiz" });
  assert.deepEqual(farkSatirDegeri(dsatir(-3, 100), Number.POSITIVE_INFINITY), { tur: "maliyetsiz" });
  assert.deepEqual(farkSatirDegeri(dsatir(null, 100), 100), { tur: "yok" });
  assert.deepEqual(farkSatirDegeri(dsatir(-3, 100, { sayilmadi: true }), 100), { tur: "yok" });
  assert.deepEqual(farkSatirDegeri(dsatir(-3, 100, { kasadaYok: true }), 100), { tur: "yok" });
  assert.deepEqual(farkSatirDegeri(dsatir(-3, 100, { karar: "ret" }), 100), { tur: "yok" });
});

test("farkın değeri: tutar şubenin para birimiyle (Türk lirası ve KES), işaretli net; tanınmayan para birimi tutar yazmaz", () => {
  assert.equal(degerYaz(1_234_50, { currency: "TRY", yerel: "tr-TR" }), `1.234,50${NBSP}₺`);
  assert.equal(degerYaz(-1_234_50, { currency: "TRY", yerel: "tr-TR" }, true), `\u22121.234,50${NBSP}₺`);
  assert.equal(degerYaz(1_234_50, { currency: "TRY", yerel: "tr-TR" }, true), `+1.234,50${NBSP}₺`);
  // KES tam şilin
  assert.equal(degerYaz(-12_345_00, { currency: "KES", yerel: "en-KE" }, true), `\u221212,345${NBSP}KES`);
  assert.equal(degerYaz(0, { currency: "KES", yerel: "en-KE" }, true), `0${NBSP}KES`);
  assert.equal(degerYaz(500, { currency: "", yerel: "en-KE" }, true), "–");
  // Metinler iki dilde; İngilizcede Türkçe harf yok (genel metin testi de tarar)
  const tr = onayMetinleri("tr").deger;
  const en = onayMetinleri("en").deger;
  assert.equal(tr.maliyetsiz(3, 1_027), "3 ürünün (1.027 adet) alış maliyeti yok, değere katılmadı.");
  assert.equal(en.maliyetsiz(1, 1), "1 product (1 unit) has no purchase cost and isn't in the value.");
  assert.equal(en.maliyetsiz(4, 50), "4 products (50 units) have no purchase cost and aren't in the value.");
  // Hiçbir ürünün alış maliyeti yoksa tutar yerine hesaplanamadığı yazılır
  assert.equal(tr.pencereEksikFazla("300 ₺", "500 ₺"), "Değeri: 300 ₺ eksik, 500 ₺ fazla");
  assert.equal(tr.pencereEksikFazla("300 ₺", null), "Değeri: 300 ₺ eksik, fazla hesaplanamadı");
  assert.equal(en.pencereEksikFazla(null, "5 KES"), "Value: shortage can't be worked out, 5 KES over");
  assert.equal(tr.pencereNet(null), "Net değer hesaplanamadı");
  assert.match(tr.not, /bugünkü alış maliyetiyle/i);
  assert.match(en.not, /today's purchase cost/);
  assert.equal(en.pencereNet("+5 KES"), "Net value: +5 KES (at today's purchase cost)");
  assert.equal(tr.pencereSifirlamaDahilNet("\u22124.000 ₺"), "Sıfırlama dahil net değer: \u22124.000 ₺");
  assert.equal(en.pencereSifirlamaDahilNet("\u22124,000 KES"), "Net value including products set to zero: \u22124,000 KES");
});

/** Fark listesinin verisi (müdürünki: değer anahtarı yok) */
function listeVerisi(): FarkListesiVerisi {
  return {
    belge: { id: 7, durum: "incelemede", surum: 3, kapsam: "tam", egitim: false, sayilmayanlar: null, sonucVar: true },
    ozet: { farkOlan: 2, eksik: 3, fazla: 1, sayilmayan: 1, sayilmayanBeklenen: 6, sifirlaDegisen: 1, kasadaYok: 0, degisecek: 2, sifirlanacak: 0, ikiKez: 0, bilinmeyen: 0, uygulanmadi: 0, satir: 3 },
    sayilar: { hepsi: 3, fark: 2, sayilmayan: 1, iki_kez: 0, bilinmeyen: 0, kasada_yok: 0, uygulanmadi: 0 },
    suzgec: "hepsi",
    ara: "",
    sayfa: 1,
    boy: 50,
    toplam: 3,
    satirlar: [
      { urunId: 1, ad: "Duvet Cover", barkod: "8680000000013", sku: null, nitelik: "", sayilan: 2, beklenen: 5, fark: -3, sayilmadi: false, kasadaYok: false, hareketGordu: null, kapsamDisi: false, ikiKez: false, uygulanmadi: null, karar: null },
      { urunId: 2, ad: "Bath Towel", barkod: null, sku: "TW-70", nitelik: "", sayilan: 1, beklenen: 0, fark: 1, sayilmadi: false, kasadaYok: false, hareketGordu: null, kapsamDisi: false, ikiKez: false, uygulanmadi: null, karar: null },
      { urunId: 3, ad: "Throw", barkod: null, sku: null, nitelik: "", sayilan: 0, beklenen: 6, fark: null, sayilmadi: true, kasadaYok: false, hareketGordu: null, kapsamDisi: false, ikiKez: false, uygulanmadi: null, karar: null },
    ],
    bilinmeyenler: [],
  };
}

test("bilinmeyen barkod listesi: ürünü sonradan eklenen adıyla işaretlenir, ona Ürün ekle çıkmaz; açıklama sayımın durumuna göre", () => {
  const v = listeVerisi();
  const liste = (bilinmeyenHali: NonNullable<FarkListesiVerisi["bilinmeyenHali"]>): FarkListesiVerisi => ({
    ...v,
    satirlar: [],
    suzgec: "bilinmeyen",
    sayilar: { ...v.sayilar, bilinmeyen: 3 },
    toplam: 3,
    taninan: 2,
    bilinmeyenHali,
    bilinmeyenler: [
      { barkod: "8690000000408", sayilan: 4, okutma: 1, urun: { ad: "Vase", arsiv: false } },
      { barkod: "8690000000415", sayilan: 5, okutma: 2, urun: { ad: "Old Plate", arsiv: true } },
      { barkod: "8690000000422", sayilan: 1, okutma: 1 },
    ],
  });
  const ciz = (dil: "tr" | "en", hal: NonNullable<FarkListesiVerisi["bilinmeyenHali"]>) => renderToStaticMarkup(createElement(FarkListesi, { liste: liste(hal), dil, yol: "/panel/magaza/sayim/7", urunEkle: true }));
  const tr = ciz("tr", "stoksuz");
  for (const x of ["3 barkoddan 2 tanesi artık ürünlerde", "Artık ürünlerde: Vase", "Arşivdeki ürün: Old Plate", "Bu sayım stoğa yazılmadı"]) assert.ok(tr.includes(x), x);
  assert.doesNotMatch(tr, /kendiliğinden eşleşir/);
  assert.deepEqual(tr.match(/data-urun-ekle=""/g)?.length, 1);
  assert.match(tr, /aria-label="[^"]*8690000000422"/);
  assert.match(ciz("tr", "acik"), /Onaydan önce ürünü kataloğa ekleyin/);
  assert.match(ciz("tr", "toplanir"), /Sayımları topla/);
  assert.match(ciz("en", "toplanir"), /2 of 3 barcodes are now in the catalogue[^]*Now in the catalogue: Vase/);
});

test("fark listesi: müdürün verisinde değer çizilmez; yöneticininkinde özet, tablo sütunu ve kart satırı şubenin para birimiyle", () => {
  const ciz = (liste: FarkListesiVerisi, para?: { currency: string; yerel: string }) => renderToStaticMarkup(createElement(FarkListesi, { liste, dil: "en", yol: "/panel/magaza/sayim/7", para }));
  const mudur = ciz(listeVerisi());
  for (const iz of ["data-fark-degeri", "data-satir-degeri", "KES", "Value", "cost"]) assert.equal(mudur.includes(iz), false, `müdürün listesinde ${iz}`);
  // Para birimi verilse de değer yoksa çizilmez (veri katmanı müdüre koymaz); değer olup para yoksa da çizilmez
  assert.equal(ciz(listeVerisi(), { currency: "KES", yerel: "en-KE" }), mudur);
  const yon = listeVerisi();
  const yonu = (urun: number, adet: number, maliyetsiz = false) => ({ urun, adet, maliyetsizUrun: maliyetsiz ? urun : 0, maliyetsizAdet: maliyetsiz ? adet : 0 });
  yon.ozet.deger = { eksik: 3 * 2_100_00, fazla: 400_00, net: 400_00 - 3 * 2_100_00, maliyetsiz: 0, sifirlanacak: 6 * 500_00, sifirlanacakMaliyetsiz: 0, yonler: { eksik: yonu(1, 3), fazla: yonu(1, 1), sifirlanacak: yonu(1, 6) } };
  yon.satirlar[0].deger = { tur: "tutar", tutar: -3 * 2_100_00 };
  yon.satirlar[1].deger = { tur: "maliyetsiz" };
  yon.satirlar[2].deger = { tur: "yok" };
  assert.equal(ciz(yon), mudur, "para birimi verilmezse değer çizilmez");
  const kes = ciz(yon, { currency: "KES", yerel: "en-KE" });
  assert.match(kes, /data-fark-degeri="-590000"/);
  assert.match(kes, /data-ozet="eksik-deger"[^]*?6,300\sKES/);
  assert.match(kes, /data-ozet="net-deger"[^]*?\u22125,900\sKES/);
  assert.match(kes, /At today&#x27;s purchase cost/);
  // Tablo sütunu ve kart satırı: her satırda bir kez (kart ve tablo: iki kez), maliyetsiz satır "No cost", sayılmayan "—"
  assert.equal(kes.match(/data-satir-degeri=""/g)?.length, 6);
  assert.match(kes, />Value<\/th>/);
  assert.match(kes, /\u22126,300\sKES/);
  assert.match(kes, /No cost/);
  assert.doesNotMatch(kes, /₺/);
  // Maliyetsiz ürün notu
  yon.ozet.deger.maliyetsiz = 2;
  yon.ozet.deger.yonler.fazla = { urun: 3, adet: 40, maliyetsizUrun: 2, maliyetsizAdet: 39 };
  const karma = ciz(yon, { currency: "KES", yerel: "en-KE" });
  assert.match(karma, /data-fark-maliyetsiz="2"[^>]*>2 products \(39 units\) have no purchase cost/);
  assert.match(karma, /data-ozet="fazla-deger"[^]*?>400\sKES</, "bilinen değer yazılır");
  // Fazlanın hiçbirinin alış maliyeti yok: 0 değil, hesaplanamadığı yazılır; adedi notta
  const bilinmez = structuredClone(yon);
  bilinmez.ozet.deger = { ...yon.ozet.deger, fazla: 0, net: -3 * 2_100_00, yonler: { ...yon.ozet.deger.yonler, fazla: yonu(2, 1_027, true) } };
  const bos = ciz(bilinmez, { currency: "KES", yerel: "en-KE" });
  assert.match(bos, /data-ozet="fazla-deger"[^]*?>can&#x27;t be worked out</);
  assert.doesNotMatch(bos, />0\sKES</);
  assert.match(bos, /2 products \(1,027 units\) have no purchase cost/);
  assert.match(bos, /data-ozet="net-deger"[^]*?\u22126,300\sKES/, "eksiğin maliyeti var: net bilinen paydan");
  // Türk lirası mağaza Türkçe
  const tl = renderToStaticMarkup(createElement(FarkListesi, { liste: yon, dil: "tr", yol: "/panel/magaza/sayim/7", para: { currency: "TRY", yerel: "tr-TR" } }));
  assert.match(tl, /6\.300,00\s₺/);
  assert.match(tl, /Bugünkü alış maliyetiyle/);
});

test("sayım ekranı para birimine hazır (KP-24b): yabancı para birimli mağazada açık; değer yalnız veri katmanı koyunca", () => {
  assert.equal(EKRAN_PARA_SINIFI["/panel/magaza/sayim/[id]"].sinif, "hazir");
  assert.equal(EKRAN_PARA_SINIFI["/panel/magaza/sayim/[id]/dosya"].sinif, "parasiz");
  assert.equal(ekranParadaAcik("/panel/magaza/sayim/12", "KES"), true);
  const sayfa = read("src/app/panel/magaza/sayim/[id]/page.tsx");
  // Para birimi yalnız değer varken; onay paneline (istemci) anahtarı hiç gitmez
  assert.match(sayfa, /const para = liste\?\.ozet\.deger \? \{ currency: k\.sube\.currency \?\? ulkeOf\(k\.sube\.country\)\.paraBirimi, yerel: k\.yerel \} : undefined;/);
  assert.match(sayfa, /\{\.\.\.\(para \? \{ para \} : \{\}\)\}/);
  const veri = read("src/server/perakende/stok-belgesi.ts");
  const fl = veri.slice(veri.indexOf("export async function farkListesi"), veri.indexOf("async function kapsamUrunSayisi"));
  assert.match(fl, /const deger = maliyetGorur\(kisi\.role\);/);
  // Onay ve işlem geçmişi para yazmaz
  const onay = veri.slice(veri.indexOf("export async function sayimiOnayla"), veri.indexOf("export async function belgeyiIptalEt"));
  assert.doesNotMatch(onay, /maliyet|farkDegeri|deger/i);
});

test("onay: sayılmayan varsa seçim zorunlu, varsayılan yok; yoksa sorulmaz ve 'Değiştirme' gider; yalnız incelemede", () => {
  assert.equal(kararGerekli(0), false);
  assert.equal(kararGerekli(3), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 3, karar: null }), false, "seçim yokken kapalı");
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 3, karar: "sifirla" }), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 3, karar: "degistirme" }), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 0, karar: null }), true);
  assert.equal(onayDugmesiEtkin({ durum: "incelemede", sayilmayan: 0, karar: null, bekliyor: true }), false, "gönderilirken kapalı");
  for (const d of BELGE_DURUMLARI.filter((x) => x !== "incelemede")) assert.equal(onayDugmesiEtkin({ durum: d, sayilmayan: 0, karar: "degistirme" }), false, d);
  assert.equal(gonderilecekKarar(3, null), null);
  assert.equal(gonderilecekKarar(3, "sifirla"), "sifirla");
  assert.equal(gonderilecekKarar(0, null), "degistirme");
  // Onay penceresinin cümlesi
  assert.equal(ONAY_METINLERI.tr.onayGeriAlinmaz, "Onay geri alınmaz; kasa uygulamadan önce geri çekebilirsiniz.");
});

test("süzgeç, arama ve sayfa adresten güvenle okunur", () => {
  assert.deepEqual([...FARK_SUZGECLERI], ["hepsi", "fark", "azalan", "artan", "hesapsiz", "karisik", "sayilmayan", "iki_kez", "bilinmeyen", "kasada_yok", "uygulanmadi"]);
  assert.equal(farkSuzgeciOku("iki_kez"), "iki_kez");
  assert.equal(farkSuzgeciOku("drop table"), "hepsi");
  assert.equal(farkSuzgeciOku(undefined), "hepsi");
  assert.equal(sayfaOku("3"), 3);
  assert.equal(sayfaOku("-1"), 1);
  assert.equal(sayfaOku("1e9"), 1);
  assert.equal(sayfaOku("9999999"), 1);
  assert.equal(sayfaOku(undefined), 1);
  assert.equal(aramaOku("  çarşaf\u0000 "), "çarşaf");
  assert.equal(aramaOku("x".repeat(500)).length, FARK_ARAMA_EN_COK);
  assert.equal(aramaOku(["a"]), "");
});

test("yetkilinin eylemleri belgenin geçişlerinden: devam (kasada, incelemede), iptal (sayılıyor, kasada, incelemede), geri çek (onaylandı)", () => {
  const beklenen: Record<string, string[]> = {
    sayiliyor: ["iptal"],
    taslak: ["iptal"],
    kasada: ["devam", "iptal"],
    incelemede: ["devam", "iptal"],
    onaylandi: ["geri_cek"],
    uygulandi: [],
    iptal: [],
    geri_cekildi: [],
  };
  for (const d of BELGE_DURUMLARI) {
    assert.deepEqual(sayimEylemleriOf(d), beklenen[d], d);
    for (const e of sayimEylemleriOf(d)) assert.equal(gecis(e, "sayim", d).ok, true);
  }
});

// ---------------------------------------------------------------- Hata ve metinler

test("veri katmanının cümlesi ekranın koduna: Bitir'in, onayın, iptalin ve geri çekmenin hataları", () => {
  const ornek: [string, SayimEylemHatasi["kod"]][] = [
    ["Sayımda okutulmuş ürün yok: önce okutun ya da sayımı iptal edin", "okutma_yok"],
    ["Sayım 12.000 ürünü aşıyor: bölüm bölüm sayın", "cok_satir"],
    ["Sayım 12.000 satırı aşıyor: saymaya devam edip bölüm bölüm sayın", "cok_satir"],
    ["Sayımda adetle sayılmayan ürün var (Kumaş): okutmasını geri alın", "kesirli"],
    ["Sayımda adetle sayılmayan ürün var (Kumaş): saymaya devam edip okutmasını geri alın", "kesirli"],
    ["Sayılmayan ürünler için seçim yapın: Değiştirme ya da Sıfırla", "karar_yok"],
    ["Sıfırla seçilemez: belge 12.000 satırı aşıyor; bölüm bölüm sayın ya da Değiştirme'yi seçin", "sifirla_olmaz"],
    ["Sayım zaten bitirildi: fark kasada hesaplanıyor", "zaten_bitti"],
    ["Sayım incelemede: bitirilemez", "zaten_bitti"],
    ["Sayım zaten onaylandı", "zaten_onaylandi"],
    ["Sayım onaylandı: iptal edilmez, kasada uygulanmadıysa geri çekin", "zaten_onaylandi"],
    ["Fark henüz kasada hesaplanıyor: kasanın sonucu gelince onaylayın", "kasada_hesaplaniyor"],
    ["Sayım kasada uygulandı: geri çekilmez, düzeltmeyi yeni sayımla ya da stok çıkışıyla yapın", "uygulandi"],
    ["Sayım iptal edilmiş", "iptal_edilmis"],
    ["Sayım geri çekilmiş", "geri_cekilmis"],
    ["Nedenini yazın (en az 3 karakter)", "neden_kisa"],
    ["Bu işlemi yalnız yönetici ve müdür yapar", "yetki_yok"],
    ["Belge bulunamadı", "belge_yok"],
    ["Kapalı şubede stok belgesi yazılmaz", "sube_kapali"],
    ["Bu mağazada uygulanmış bir sayım var: açılış sayımı yalnız mağazanın ilk sayımıdır", "acilis_olmaz"],
    ["Açılış sayımı yalnız Mağaza'da yapılır", "acilis_olmaz"],
    ["Açılış sayımı tam sayımdır", "acilis_olmaz"],
    ["Sayım kasada uygulandı: açılış sayımına çevrilemez", "acilis_olmaz"],
  ];
  for (const [m, kod] of ornek) assert.equal(sayimEylemHatasi(m).kod, kod, m);
  assert.deepEqual(sayimEylemHatasi("Sayımda adetle sayılmayan ürün var (Kumaş): okutmasını geri alın"), { kod: "kesirli", ad: "Kumaş" });
  assert.deepEqual(sayimEylemHatasi("tuhaf"), { kod: "genel", metin: "tuhaf" });
  // İngilizce mağaza Türkçe cümle görmez (genel hata da)
  for (const [m] of ornek) assert.doesNotMatch(ONAY_METINLERI.en.hata(sayimEylemHatasi(m)).replace("Kumaş", ""), /[çğışöüÇĞİŞÖÜ]/, m);
  assert.doesNotMatch(ONAY_METINLERI.en.hata({ kod: "genel", metin: "Türkçe cümle" }), /[çğışöüÇĞİŞÖÜ]/);
  // Kaynakta adı geçen cümleler gerçekten veri katmanının hata kataloğunda
  const kaynak = read("src/lib/perakende/hata-metin.ts");
  for (const parca of ["okutulmuş ürün yok", "adetle sayılmayan ürün var (", "Sayılmayan ürünler için seçim yapın", "Sıfırla seçilemez", "zaten bitirildi", "zaten onaylandı", "kasada uygulandı: geri çekilmez", "Nedenini yazın"]) {
    assert.ok(kaynak.includes(parca), `veri katmanı hâlâ "${parca}" diyor`);
  }
});

test("kasanın stok desteği cümlesi şubenin dilinde gösterilir", () => {
  for (const [d, metin] of Object.entries(KASA_STOK_METNI)) assert.equal(kasaUyarisiDurumu(metin, KASA_STOK_METNI), d);
  assert.equal(kasaUyarisiDurumu(null, KASA_STOK_METNI), "destekliyor");
  for (const d of ["desteklemiyor", "kapali", "bilinmiyor"] as const) assert.doesNotMatch(ONAY_METINLERI.en.kasaStok[d], /[çğışöüÇĞİŞÖÜ]/);
});

/** Metin ağacının bütün yaprakları (işlevler örnek değerlerle) */
function yapraklar(o: unknown, yol = ""): [string, string][] {
  if (typeof o === "string") return [[yol, o]];
  if (typeof o === "function") {
    const f = o as (...a: unknown[]) => unknown;
    if (yol.endsWith(".hata")) return [];
    const sonuc = f.length >= 3 ? f(1, 2, 3) : f.length === 2 ? f("Deniz", "TC21") : f(2);
    return yapraklar(sonuc, yol);
  }
  if (Array.isArray(o)) return o.flatMap((x, i) => yapraklar(x, `${yol}[${i}]`));
  if (o && typeof o === "object") return Object.entries(o).flatMap(([k, v]) => yapraklar(v, `${yol}.${k}`));
  return [];
}

test("metinler: iki dilde aynı anahtarlar; İngilizcede Türkçe harf yok; başlıklarda sonda nokta yok", () => {
  const tr = yapraklar(ONAY_METINLERI.tr);
  const en = yapraklar(ONAY_METINLERI.en);
  assert.deepEqual(
    en.map(([k]) => k.replace(/\[\d+\]$/, "")),
    tr.map(([k]) => k.replace(/\[\d+\]$/, "")),
  );
  for (const [k, v] of en) assert.doesNotMatch(v, /[çğışöüÇĞİŞÖÜ]/, `en${k}: ${v}`);
  for (const [k, v] of [...tr, ...en]) assert.ok(v.trim().length > 0, `boş metin ${k}`);
  for (const d of [ONAY_METINLERI.tr, ONAY_METINLERI.en]) {
    for (const b of [d.bitirBaslik, d.farkBaslik, d.onayBaslik, d.cihazlarBaslik, d.durumBaslik, d.onayPencereBaslik, d.iptalBaslik, d.geriCekBaslik, d.saymayaDevamBaslik]) assert.doesNotMatch(b, /\.$/, b);
  }
  assert.equal(onayMetinleri("en"), ONAY_METINLERI.en);
  assert.equal(onayMetinleri(null), ONAY_METINLERI.tr);
  // Hata metinleri iki dilde her kod için dolu
  const kodlar: SayimEylemHatasi[] = [
    { kod: "belge_degisti" },
    { kod: "okutma_yok" },
    { kod: "cok_satir" },
    { kod: "kesirli", ad: "X" },
    { kod: "kasaya_sigmaz" },
    { kod: "karar_yok" },
    { kod: "sifirla_olmaz" },
    { kod: "bakilmadi" },
    { kod: "hareket_degisti" },
    { kod: "zaten_bitti" },
    { kod: "zaten_onaylandi" },
    { kod: "kasada_hesaplaniyor" },
    { kod: "uygulandi" },
    { kod: "iptal_edilmis" },
    { kod: "geri_cekilmis" },
    { kod: "neden_kisa" },
    { kod: "neden_uzun" },
    { kod: "yetki_yok" },
    { kod: "belge_yok" },
    { kod: "sube_kapali" },
    { kod: "acilis_olmaz" },
    { kod: "acilis_duze_dondu" },
    { kod: "genel", metin: "" },
  ];
  for (const h of kodlar) for (const d of [ONAY_METINLERI.tr, ONAY_METINLERI.en]) assert.ok(d.hata(h).length > 5, h.kod);
  // Pencere bu kodda "Onayla" yerine "Yeniden yükle"yi gösterir
  for (const dil of ["tr", "en"] as const) assert.equal(sayimEylemHatasi(magazaHata[dil].belge.onay.hareketDegisti).kod, "hareket_degisti", dil);
});

// ---------------------------------------------------------------- Açılış sayımı olmayan ilk sayım: uyarı ve çevirme

test("açılış sayımına çevirme: yalnız onaylanmamış, tam, Mağaza'daki düz sayım", () => {
  const duz = { tur: "sayim" as const, durum: "sayiliyor" as const, kapsam: "tam", acilis: false, depoId: null, egitim: null };
  assert.deepEqual(
    BELGE_DURUMLARI.filter((durum) => acilisaCevirmeHatasi({ ...duz, durum }) === null),
    ["sayiliyor", "kasada", "incelemede"],
  );
  assert.equal(acilisaCevirmeHatasi({ ...duz, acilis: true }), "Bu zaten açılış sayımı");
  assert.equal(acilisaCevirmeHatasi({ ...duz, kapsam: "bolum" }), "Açılış sayımı tam sayımdır");
  assert.equal(acilisaCevirmeHatasi({ ...duz, depoId: 4 }), "Açılış sayımı yalnız Mağaza'da yapılır");
  for (const tur of ["mal_kabul", "cikis", "transfer"] as const) assert.match(acilisaCevirmeHatasi({ ...duz, tur, durum: "taslak" })!, /açılış sayımı/, tur);
  // Kasanın deneme kipinde hesapladığı sayım açılışı kapatmaz: uyarılmaz, çevrilmez; gerçek kipte ikisi de var
  const incelemede = { ...duz, durum: "incelemede" as const };
  assert.match(acilisaCevirmeHatasi({ ...incelemede, egitim: true })!, /deneme kipinde/);
  assert.equal(sayimEylemHatasi(acilisaCevirmeHatasi({ ...incelemede, egitim: true })!).kod, "acilis_olmaz");
  assert.equal(acilisaCevirmeHatasi({ ...incelemede, egitim: false }), null);
  assert.deepEqual([true, false, null].map((egitim) => acilisUyarisiGerekir({ ...incelemede, egitim })), [false, true, true]);
  // Deneme bitince kalan sayım (kasa seviye 4'te) açılışı kapatır: uyarılır, çevrilir
  assert.equal(acilisaCevirmeHatasi({ ...incelemede, egitim: true }, true), null);
  assert.equal(acilisUyarisiGerekir({ ...incelemede, egitim: true }, true), true);
  for (const h of [magazaHata.tr.belge.acilis.isaretYetki, magazaHata.tr.belge.acilis.isaretVar, magazaHata.tr.belge.acilis.isaretIlk]) assert.equal(sayimEylemHatasi(h).kod, "acilis_olmaz", h);
  // Her ret ekranda tek anlamla (sayfayı yeniden yükleyin), İngilizce mağazada Türkçe cümle yok
  for (const durum of BELGE_DURUMLARI) {
    const h = acilisaCevirmeHatasi({ ...duz, durum });
    if (h) assert.equal(sayimEylemHatasi(h).kod, "acilis_olmaz", h);
  }
});

test("açılış sayımı uyarısı: iki dilde aynı içerik; sayım açarken, sayarken ve onayda; çevirme yalnız sunucu izin verince", () => {
  assert.equal(sayimMetinleri("tr").acilisDegil.uyari, "Bu açılış sayımı değil. Onaylanınca açılış sayımı ve dosyadan yükleme kapanır.");
  assert.equal(sayimMetinleri("en").acilisDegil.uyari, "This is not the opening count. Once it is approved, the opening count and loading from a file are closed.");
  // Formun ve kartın çizimi: tests/magaza-acilis-uyarisi.test.ts; burada sayfaların bağı
  const yeni = read("src/app/panel/magaza/sayim/yeni/page.tsx");
  assert.match(yeni, /acilisBekleniyor\(kisi, k\.sube\.id\)/);
  // Sayım sayfası: yalnız yetkilide sorulur; sayılırken ve bitince aynı uyarı, onay penceresinde de
  const sayfa = read("src/app/panel/magaza/sayim/[id]/page.tsx");
  assert.match(sayfa, /beklenenGorur\(k\.me\.role\) \? acilisUyarisi\(kisi, belge\.id, k\.sube\.id\) : null/);
  assert.equal(sayfa.match(/<AcilisUyarisi /g)?.length, 2, "çevirme ve işaretleme");
  assert.match(sayfa, /belge\.durum === "uygulandi" && acilisIsaretlenebilir\(kisi, belge\.id, k\.sube\.id\)/);
  assert.equal(sayfa.match(/\{uyari\}/g)?.length, 2, "sayılırken ve bitmiş sayımda");
  assert.match(sayfa, /<SayimOnayPaneli [^>]*acilisDegil=\{acilisUyar !== null\}/);
  const panel = read("src/components/magaza/sayim-onay-paneli.tsx");
  assert.match(panel, /\{acilisDegil \? <Uyari ton="warn">\{sayimMetinleri\(dil\)\.acilisDegil\.uyari\}<\/Uyari> : null\}/, "onay penceresinde");
  const kart = read("src/components/magaza/acilis-uyarisi.tsx");
  assert.match(kart, /\(isaret \? stokSayiminiAcilisIsaretle : stokSayiminiAcilisaCevir\)\(belgeId, surum\)/, "belgenin sürümüyle");
  assert.match(read("src/server/actions/stok-belgesi.ts"), /export async function stokSayiminiAcilisaCevir\([^)]*\) \{\n\s+return tutucuyla\(async \(\) => \{\n\s+const me = await requireCan\("stok\.onay", "sube"\);/);
});

// ---------------------------------------------------------------- Kör sayım (kaynak)

test("kör sayım: Bitir ve durum kartı sayana rakam taşımaz; fark listesi ve onay yalnız yetkilinin dalında", () => {
  // Bitir'in verisi (sayan da görür): cihazlar, sürüm, kasanın desteği; beklenen, fark, stok yok
  const veri = read("src/server/perakende/stok-belgesi.ts");
  const cihazlar = veri.slice(veri.indexOf("export interface SayimCihazlari"), veri.indexOf("export async function sayimCihazlari"));
  const sonrasi = veri.slice(veri.indexOf("export interface SayimSonrasi"), veri.indexOf("  yetkili?:", veri.indexOf("export interface SayimSonrasi")));
  for (const k of KOR_SAYIM_YASAK_ANAHTARLAR) {
    assert.doesNotMatch(cihazlar, new RegExp(`\\b${k}\\??:`), `Bitir'in verisinde ${k}`);
    assert.doesNotMatch(sonrasi, new RegExp(`\\b${k}\\??:`), `durum kartının sayana giden alanlarında ${k}`);
  }
  const bitir = read("src/components/magaza/sayim-bitir.tsx");
  for (const k of ["beklenen", "fark", "bakiye", "sayilmadi", "egitim"]) assert.doesNotMatch(bitir, new RegExp(`\\.${k}\\b`), `Bitir ${k} okumaz`);
  // Sayfa: fark listesi ve onay paneli yalnız yetkili (sonra.yetkili) varken
  const sayfa = read("src/app/panel/magaza/sayim/[id]/page.tsx");
  assert.match(sayfa, /y && !bolumOnayi && sonra\.durum !== "kasada" \? await farkListesi\(/, "bölüm sayımının onay ekranı kendi listesini taşır");
  assert.match(sayfa, /const bolumOnayi = y && [^;]*await bolumOnayiOku\(/, "o da yalnız yetkiliye");
  assert.match(sayfa, /\{y && liste && sonra\.durum === "incelemede" && !y\.toplama \? \(\s*<SayimOnayPaneli/);
  assert.match(sayfa, /\{y\?\.toplama \? <ToplamaBelgesi /, "önceki sayımların toplamasının kartı da yalnız yetkiliye");
  // Sayana bitmiş sayımda tek cümle
  assert.equal(ONAY_METINLERI.tr.durumMetni.sayanBitti, "Sayım bitti, yetkili onaylayacak");
});

// ---------------------------------------------------------------- Tarayıcı denemeleri yeniden koşulabilir

test("tarayıcı denemeleri belgeyi silmeden önce belgeye bağlı her tabloyu siler (yeni tablo eklenince de)", () => {
  const sema = semaKaynagi();
  // Belgeye yabancı anahtarla bağlı tablolar şemadan bulunur: liste elle tutulmaz
  const bagli = sema
    .split(/\nexport const /)
    .filter((b) => /references\(\(\) => magazaStokBelgeleri\.id/.test(b))
    .map((b) => /pgTable\(\s*"([a-z_]+)"/.exec(b)?.[1])
    .filter((t): t is string => !!t)
    .sort();
  assert.deepEqual(bagli, ["magaza_stok_belge_satirlari", "magaza_stok_bolum_hareketleri", "magaza_stok_cihazlari", "magaza_stok_okutmalari", "magaza_stok_raf_kayitlari"]);
  for (const f of ["scripts/magaza-sayim-e2e.ts", "scripts/magaza-sayim-onay-e2e.ts", "scripts/magaza-sayim-dosya-e2e.ts"]) {
    const k = readFileSync(join(process.cwd(), f), "utf8");
    const belge = k.indexOf("DELETE FROM magaza_stok_belgeleri");
    assert.ok(belge > 0, f);
    for (const t of bagli) {
      const i = k.indexOf(`DELETE FROM ${t} `);
      assert.ok(i >= 0 && i < belge, `${f}: ${t} belgeden önce silinmeli`);
    }
  }
});

test("Bitir'in kuyruk bilgisi: başka cihazın boş kuyruğu son gönderimin anıyla söylenir (çevrimdışı telefon sonra okutmuş olabilir)", () => {
  const tr = onayMetinleri("tr");
  const en = onayMetinleri("en");
  assert.equal(kuyrukMetni(en, { kuyruk: 0, bu: false, saat: "08:19" }), "All sent as of 08:19");
  assert.equal(kuyrukMetni(tr, { kuyruk: 0, bu: false, saat: "08:19" }), "Son gönderimde (08:19) hepsi gönderilmişti");
  // Bu cihazın kuyruğu tarayıcıdan okunur: şimdiki hal
  assert.equal(kuyrukMetni(en, { kuyruk: 0, bu: true, saat: "08:19" }), "All sent");
  assert.equal(kuyrukMetni(en, { kuyruk: 3, bu: false, saat: "08:19" }), "3 scans waiting on the phone");
  assert.equal(kuyrukMetni(en, { kuyruk: null, bu: false, saat: "08:19" }), "Waiting scans unknown");
  for (const om of [tr, en]) assert.ok(om.cevrimdisiNotu.length > 20);
  assert.match(en.cevrimdisiNotu, /offline/);
  assert.match(tr.cevrimdisiNotu, /Çevrimdışı/);
  // Pencere notu ve zamanlı ifadeyi gösterir
  const pencere = readFileSync(join(process.cwd(), "src/components/magaza/sayim-bitir.tsx"), "utf8");
  assert.match(pencere, /om\.cevrimdisiNotu/);
  assert.match(pencere, /kuyrukMetni\(om, \{ kuyruk, bu, saat \}\)/);
  assert.doesNotMatch(pencere, /: om\.hepsiGonderildi\}/);
});

test("onay paneli ve penceresi: sayılmayan tek üründe İngilizce tekil, Türkçesi aynı", () => {
  const en = onayMetinleri("en");
  assert.equal(en.kararAciklama(1), "The till reports 1 product that wasn't counted. What should happen to it? You must choose before approving.");
  assert.equal(en.kararAciklama(3), "The till reports 3 products that weren't counted. What should happen to them? You must choose before approving.");
  assert.equal(en.sayilmayanDegismez(1), "1 product not counted will stay as it is");
  assert.equal(en.sayilmayanDegismez(3), "3 products not counted will stay as they are");
  // Bu cümlenin sayısı adettir, ürün sayısı değil: ürünü tekil ya da çoğul zamirle anmaz
  assert.equal(en.sifirlaAciklama(1), "Stock is set to zero (1 unit removed): nothing is on the shelf.");
  assert.equal(en.sifirlaAciklama(3), "Stock is set to zero (3 units removed): nothing is on the shelf.");
  const tr = onayMetinleri("tr");
  assert.equal(tr.kararAciklama(1), "Kasa 1 ürünün sayılmadığını bildirdi. Ne olsun? Seçmeden onaylanmaz.");
  assert.equal(tr.sayilmayanDegismez(1), "1 sayılmayan ürün değişmeyecek");
});

test("sayılanların hepsi kasada yoksa onay kapalı; bir kısmı yoksa açık; metinler iki dilde", async () => {
  const { hicbiriKasadaYok } = await import("../src/lib/perakende/sayim-onay");
  const yok = satir(3, { kasadaYok: true, beklenen: 0 });
  const sayilmayan = satir(null, { sayilmadi: true, beklenen: 4 });
  assert.equal(hicbiriKasadaYok([yok, yok, sayilmayan]), true);
  assert.equal(hicbiriKasadaYok([yok, satir(0)]), false, "biri kasada");
  assert.equal(hicbiriKasadaYok([sayilmayan]), false, "sayılmış satır yok");
  assert.equal(hicbiriKasadaYok([]), false);
  const o = { durum: "incelemede", sayilmayan: 0, karar: null };
  assert.equal(onayDugmesiEtkin(o), true);
  assert.equal(onayDugmesiEtkin({ ...o, hicbiriKasadaYok: true }), false);
  assert.equal(onayDugmesiEtkin({ ...o, sayilmayan: 2, karar: "sifirla", hicbiriKasadaYok: true }), false);
  const { magazaHata, magazaIngilizcesi } = await import("../src/lib/perakende/hata-metin");
  const tr = magazaHata.tr.belge.onay.hicbiriKasadaYok;
  assert.ok(tr.includes(`“${onayMetinleri("tr").saymayaDevam}”`), "düğmenin adı ekrandaki gibi");
  assert.equal(magazaIngilizcesi(tr), magazaHata.en.belge.onay.hicbiriKasadaYok);
});

test("kasa ne kadar sürer: iki dakikaya kadar olağan, yarım saate kadar uzadı, sonra kasa kapalı olabilir; iki dilde", async () => {
  const { KasaSuresi } = await import("../src/components/magaza/kasa-suresi");
  const { kasaBeklemesi } = await import("../src/lib/perakende/sayim-onay");
  const an = "2026-12-01T09:00:00.000Z";
  const t = Date.parse(an);
  assert.deepEqual([kasaBeklemesi(an, t + 60_000), kasaBeklemesi(an, t + 5 * 60_000), kasaBeklemesi(an, t + 30 * 60_000), kasaBeklemesi(an, t + 31 * 60_000), kasaBeklemesi(null, t), kasaBeklemesi("x", t)], ["olagan", "uzadi", "uzadi", "gecikti", null, null]);
  const ciz = (dil: "tr" | "en", dk: number) => renderToStaticMarkup(createElement(KasaSuresi, { an, dil, simdi: t + dk * 60_000 }));
  assert.match(ciz("tr", 1), /Kasa açıksa birkaç saniye sürer, sayfa kendiliğinden yenilenir/);
  assert.match(ciz("tr", 5), /Kasadan henüz yanıt gelmedi\. Kasa açıksa en çok 10 dakika sürer/);
  assert.doesNotMatch(ciz("tr", 5), /çevrimdışı/);
  assert.match(ciz("tr", 45), /Kasa bilgisayarı kapalı ya da çevrimdışı olabilir/);
  assert.match(ciz("en", 45), /No answer from the till yet.*The till may be off or offline/);
  for (const dosya of ["src/app/panel/magaza/sayim/[id]/page.tsx", "src/app/panel/magaza/_fis/belge.tsx"]) assert.match(readFileSync(join(import.meta.dirname, "..", dosya), "utf8"), /<KasaSuresi an=\{an\} dil=\{dil\} \/>/);
});
