// Kamerayla barkod okutma (KP-47b; docs/BARKOD.md › Kamerayla okutma): algılayıcı seçimi, yeniden yükleme kararı, simge
// kimliği ve sağlama (ITF dahil), okuma bandı ve bantta kod seçimi, yakınlaştırma ve kısıtlar, görüş alanındaki susturma,
// döngünün ölçüsü, ekranın yanıtının sesi (uyarı, ret, söz), hata nedenleri, iki dilli metinler ve panelden sunulan
// WebAssembly dosyası. Tarayıcıda gerçek deneme: scripts/barkod-kamera-e2e.ts (npm run barkod:kamera).
//
// Çalıştırma: npx tsx --test tests/barkod-kamera.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import {
  algilayiciSec,
  bantKirpimi,
  bantSecimi,
  izKisitlari,
  KAMERA_ACILIS_MS,
  KAMERA_ARALIK_MS,
  KAMERA_ARAMA_EN_UZUN_MS,
  KAMERA_BANT,
  KAMERA_BANT_PAYI,
  KAMERA_BICIMLERI,
  KAMERA_BOSTA_MS,
  KAMERA_EN_UZUN_ARALIK_MS,
  KAMERA_KACIS_KARE,
  KAMERA_KARE_UZUN_KENAR,
  KAMERA_PARLAMA_MS,
  KAMERA_SUSTURMA_MS,
  KAMERA_YEREL_UZUN_KENAR,
  kameraHami,
  kameraHatasi,
  kameraOnKosulu,
  KameraSusturma,
  kameraYolu,
  kareOlcusu,
  sonrakiBekleme,
  yakinlikAdimlari,
  yerelBicimleri,
  type Dikdortgen,
  type KameraHatasi,
  type KameraKesinSonuc,
} from "../src/lib/barkod/kamera";
import { kameraSonucunuBildir, sonucuBildir, TITRESIM } from "../src/components/barkod/geri-bildirim";
import { kameraTercihi, kameraTercihiniYaz } from "../src/components/barkod/kamera-tercihi";
import { KAMERA_TERCIH_ANAHTARI, KAMERA_YENILE_ANAHTARI, kameraYeri, kameraYeriOku } from "../src/lib/barkod/kamera-anahtar";
import { KAMERA_TASLAK_ANAHTARI, KAMERA_TASLAK_EN_ESKI_MS, kameraTaslagiOku, kameraTaslagiYaz } from "../src/lib/barkod/kamera-taslak";
import { BARKOD_KALIPLARI, BARKOD_METINLERI, barkodMetinleri, kameraHataMetni } from "../src/lib/barkod/metin";
import { OkutmaIsleyici, TEKRAR_SUSTURMA_MS } from "../src/lib/barkod/okutma";
import { yanitCoz, type OkutmaYaniti } from "../src/lib/barkod/yanit";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const EAN13 = "4006381333931";
const EAN13_BOZUK = "4006381333932";

test("algılayıcı: tarayıcının kendisi EAN-13'ü tanıyorsa o, yoksa çoklu doldurucu", () => {
  assert.equal(algilayiciSec(["qr_code", "ean_13", "code_128"]), "yerel", "Android Chrome");
  assert.equal(algilayiciSec(null), "dolgu", "iPhone Safari, masaüstü Linux ve Windows Chrome: BarcodeDetector yok");
  assert.equal(algilayiciSec(undefined), "dolgu");
  assert.equal(algilayiciSec([]), "dolgu", "bazı masaüstü sürümleri boş liste verir");
  assert.equal(algilayiciSec(["qr_code"]), "dolgu", "yalnız QR tanıyan algılayıcı işe yaramaz");
  assert.deepEqual(yerelBicimleri(["qr_code", "upc_e", "ean_13", "code_128", "aztec"]), ["ean_13", "upc_e", "code_128"], "ITF'siz telefon onu aramaz");
  assert.deepEqual(yerelBicimleri(["itf", "qr_code", "ean_13", "code_128"]), ["ean_13", "code_128", "itf"]);
  assert.deepEqual([...KAMERA_BICIMLERI], ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "itf"], "KP-47a'nın bildikleri ve koli kodu (ITF-14)");
});

test("yeniden yükleme: doldurucu yalnız WebAssembly izinli belgede; izin yoksa bir kez yenile, sonra dene (döngü yok)", () => {
  assert.equal(kameraYolu({ algilayici: "yerel", belgedeWasmIzni: false, yenilendi: false }), "yerel", "yerel algılayıcı WebAssembly istemez");
  assert.equal(kameraYolu({ algilayici: "dolgu", belgedeWasmIzni: true, yenilendi: false }), "dolgu");
  assert.equal(kameraYolu({ algilayici: "dolgu", belgedeWasmIzni: false, yenilendi: false }), "yenile", "sayfaya yumuşak geçişle gelindi");
  assert.equal(kameraYolu({ algilayici: "dolgu", belgedeWasmIzni: false, yenilendi: true }), "dolgu", "yenilendikten sonra bir daha yenilenmez");
});

test("ham metin: simge AIM kimliğiyle; EAN/UPC sağlaması denetlenir, Code 128'in 13 haneli sayısı EAN sanılmaz", () => {
  assert.equal(kameraHami("ean_13", ` ${EAN13} `), `]E0${EAN13}`);
  assert.equal(kameraHami("code_128", "AB-123"), "]C0AB-123");
  assert.equal(kameraHami("qr_code", "x"), "x", "aranmayan biçim kimliksiz");
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  const sonuc = (bicim: string, kod: string) => {
    const ham = kameraHami(bicim, kod);
    assert.ok(ham !== null, `${bicim} ${kod}`);
    return isleyici.isle(ham, "kamera", 0);
  };
  const ean = sonuc("ean_13", EAN13);
  assert.ok(ean.tur === "okundu" && ean.okutma.kod === EAN13 && ean.okutma.bicim === "ean_13" && ean.okutma.kaynak === "kamera", "kod AIM kimliksiz döner");
  const bozuk = sonuc("ean_13", EAN13_BOZUK);
  assert.ok(bozuk.tur === "okunamadi" && bozuk.hata.neden === "saglama", "aynı sağlama denetimi");
  const c128 = sonuc("code_128", EAN13_BOZUK);
  assert.ok(c128.tur === "okundu" && c128.okutma.bicim === "code_128" && c128.okutma.kod === EAN13_BOZUK, "Code 128 etiketi denetimsiz");
  const upcE = sonuc("upc_e", "04252614");
  assert.ok(upcE.tur === "okundu" && upcE.okutma.bicim === "upc_e" && upcE.okutma.upcA === "042100005264");
  const ean8 = sonuc("ean_8", "96385074");
  assert.ok(ean8.tur === "okundu" && ean8.okutma.bicim === "ean_8");
  const upcA = sonuc("upc_a", "036000291452");
  assert.ok(upcA.tur === "okundu" && upcA.okutma.bicim === "upc_a");
  assert.equal(sonuc("ean_13", "12345").tur, "okunamadi", "EAN simgesi 8, 12, 13 hane dışında olamaz");
});

test("ITF: yalnız sağlaması tutan 14 hane; yarım okuma, bozuk sağlama ve harf sessizce atlanır", () => {
  const ITF = "04006381333931";
  assert.equal(kameraHami("itf", ` ${ITF} `), ITF, "AIM kimliksiz: metinden tanınır");
  assert.equal(kameraHami("itf", "14006381333938"), "14006381333938", "ambalaj hanesi 1: geçerli ama başka GTIN (adede çevrilmez)");
  assert.equal(kameraHami("itf", "040063813339"), null, "12 hane: ITF'nin kısa yarım okuması");
  assert.equal(kameraHami("itf", "04006381333932"), null, "sağlama tutmuyor");
  assert.equal(kameraHami("itf", "0400638133393A"), null, "harf");
  assert.equal(kameraHami("itf", "040063813339310"), null, "15 hane");
  assert.equal(kameraHami("itf_14", ITF), ITF, "doldurucunun ITF-14 adı da aynı kuralla");
  assert.equal(kameraHami("itf_14", "1234"), null);
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  const r = isleyici.isle(kameraHami("itf", ITF) ?? "", "kamera", 0);
  assert.ok(r.tur === "okundu" && r.okutma.kod === ITF && r.okutma.bicim === "diger", JSON.stringify(r));
});

test("okuma bandı: çerçevenin videodaki karşılığı (object-fit: cover), pay ve video kenarında kırpma", () => {
  const ortadaBant = (kutu: { genislik: number; yukseklik: number }): Dikdortgen => {
    const genislik = kutu.genislik * KAMERA_BANT.genislik;
    const yukseklik = kutu.yukseklik * KAMERA_BANT.yukseklik;
    return { x: (kutu.genislik - genislik) / 2, y: (kutu.yukseklik - yukseklik) / 2, genislik, yukseklik };
  };
  const icinde = (k: Dikdortgen, video: { genislik: number; yukseklik: number }) =>
    [k.x, k.y, k.genislik, k.yukseklik].every(Number.isInteger) && k.x >= 0 && k.y >= 0 && k.genislik > 0 && k.yukseklik > 0 && k.x + k.genislik <= video.genislik && k.y + k.yukseklik <= video.yukseklik;
  // Elle denetlenen durum: 1280×720 video 320×240 kutuda (ölçek 1/3, yanlardan 160 px kırpılır)
  assert.deepEqual(bantKirpimi({ kutu: { genislik: 320, yukseklik: 240 }, video: { genislik: 1280, yukseklik: 720 }, bant: { x: 20, y: 60, genislik: 280, yukseklik: 120 }, pay: 0 }), {
    x: 220,
    y: 180,
    genislik: 840,
    yukseklik: 360,
  });
  assert.deepEqual(bantKirpimi({ kutu: { genislik: 320, yukseklik: 240 }, video: { genislik: 1280, yukseklik: 720 }, bant: { x: 20, y: 60, genislik: 280, yukseklik: 120 }, pay: 0.1 }), {
    x: 184,
    y: 144,
    genislik: 912,
    yukseklik: 432,
  });
  // 16:9 video 360×250 kutuda: yanlar kırpılır; bant ortada, ~960×330 px (tüm kare 1280×720 yerine)
  const kutu = { genislik: 360, yukseklik: 250 };
  const genis = bantKirpimi({ kutu, video: { genislik: 1280, yukseklik: 720 }, bant: ortadaBant(kutu) });
  assert.ok(genis && icinde(genis, { genislik: 1280, yukseklik: 720 }), JSON.stringify(genis));
  assert.ok(Math.abs(genis.x + genis.genislik / 2 - 640) <= 1 && Math.abs(genis.y + genis.yukseklik / 2 - 360) <= 1, "ortada");
  assert.ok(genis.genislik >= 950 && genis.genislik <= 960 && genis.yukseklik >= 318 && genis.yukseklik <= 326, JSON.stringify(genis));
  // 4:3 video aynı kutuda: üst ve alt kırpılır
  const dort = bantKirpimi({ kutu, video: { genislik: 640, yukseklik: 480 }, bant: ortadaBant(kutu) });
  assert.ok(dort && icinde(dort, { genislik: 640, yukseklik: 480 }), JSON.stringify(dort));
  assert.ok(Math.abs(dort.x + dort.genislik / 2 - 320) <= 1 && Math.abs(dort.y + dort.yukseklik / 2 - 240) <= 1);
  // Dikey akış (720×1280): kutu enine, görüntünün ortasındaki şerit
  const dikey = bantKirpimi({ kutu, video: { genislik: 720, yukseklik: 1280 }, bant: ortadaBant(kutu) });
  assert.ok(dikey && icinde(dikey, { genislik: 720, yukseklik: 1280 }), JSON.stringify(dikey));
  assert.ok(Math.abs(dikey.y + dikey.yukseklik / 2 - 640) <= 1 && dikey.yukseklik < 1280 / 4, JSON.stringify(dikey));
  // Pay video kenarında kırpılır
  assert.deepEqual(bantKirpimi({ kutu: { genislik: 320, yukseklik: 240 }, video: { genislik: 640, yukseklik: 480 }, bant: { x: 0, y: 0, genislik: 320, yukseklik: 240 } }), {
    x: 0,
    y: 0,
    genislik: 640,
    yukseklik: 480,
  });
  // Ölçü yok ya da bant görüntünün dışında: null (döngü bütün kareye döner)
  const bant = ortadaBant(kutu);
  assert.equal(bantKirpimi({ kutu: { genislik: 0, yukseklik: 250 }, video: { genislik: 1280, yukseklik: 720 }, bant }), null);
  assert.equal(bantKirpimi({ kutu, video: { genislik: 0, yukseklik: 0 }, bant }), null);
  assert.equal(bantKirpimi({ kutu, video: { genislik: 1280, yukseklik: 720 }, bant: { ...bant, genislik: 0 } }), null);
  assert.equal(bantKirpimi({ kutu, video: { genislik: 1280, yukseklik: 720 }, bant: { x: 2_000, y: 0, genislik: 100, yukseklik: 50 } }), null);
  // Rastgele ölçülerde sonuç hep videonun içinde
  let t = 7;
  const r = () => ((t = (t * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 500; i++) {
    const k = { genislik: 1 + Math.round(r() * 1200), yukseklik: 1 + Math.round(r() * 900) };
    const v = { genislik: 1 + Math.round(r() * 1920), yukseklik: 1 + Math.round(r() * 1920) };
    const b = { x: r() * k.genislik, y: r() * k.yukseklik, genislik: 1 + r() * k.genislik, yukseklik: 1 + r() * k.yukseklik };
    const s = bantKirpimi({ kutu: k, video: v, bant: b, pay: r() * 0.5 });
    assert.ok(s === null || icinde(s, v), JSON.stringify({ k, v, b, s }));
  }
});

test("bantta iki kod: ortaya en yakın olan; kutusuz sonuçta ilki", () => {
  const kirpim = { genislik: 900, yukseklik: 300 };
  const kenar = { id: "kenar", merkez: { x: 100, y: 150 } };
  const orta = { id: "orta", merkez: { x: 470, y: 140 } };
  assert.equal(bantSecimi([kenar, orta], kirpim)?.id, "orta");
  assert.equal(bantSecimi([orta, kenar], kirpim)?.id, "orta");
  assert.equal(bantSecimi([kenar], kirpim)?.id, "kenar");
  assert.equal(bantSecimi([{ id: "a", merkez: null }, { id: "b", merkez: null }], kirpim)?.id, "a", "kutu yoksa ilki");
  assert.equal(bantSecimi([{ id: "a", merkez: null }, kenar], kirpim)?.id, "kenar", "yeri bilinen kod yeri bilinmeyenden önce");
  assert.equal(bantSecimi([], kirpim), null);
});

test("yakınlaştırma ve kısıtlar: adımlar 1×, 2×, 3×'ten cihazın verdikleri; odak, fener ve yakınlık tek kısıt kümesinde", () => {
  assert.deepEqual(yakinlikAdimlari({ min: 1, max: 1 }), [], "tek adım: düğme yok");
  assert.deepEqual(yakinlikAdimlari({ min: 0.5, max: 8 }), [1, 2, 3]);
  assert.deepEqual(yakinlikAdimlari({ min: 1, max: 2.4 }), [1, 2]);
  assert.deepEqual(yakinlikAdimlari({ min: 1, max: 1.9 }), []);
  assert.deepEqual(yakinlikAdimlari({ max: 4 }), [1, 2, 3]);
  assert.deepEqual(yakinlikAdimlari({ min: 1 }), []);
  assert.deepEqual(yakinlikAdimlari(null), []);
  assert.deepEqual(yakinlikAdimlari(undefined), []);
  assert.deepEqual(izKisitlari({ odak: true, fener: true, yakinlik: 2 }), { advanced: [{ focusMode: "continuous", torch: true, zoom: 2 }] });
  assert.deepEqual(izKisitlari({ odak: true, fener: false, yakinlik: null }), { advanced: [{ focusMode: "continuous", torch: false }] }, "kapalı fener de gönderilir");
  assert.deepEqual(izKisitlari({ yakinlik: 3 }), { advanced: [{ zoom: 3 }] });
  assert.deepEqual(izKisitlari({ odak: false }), { advanced: [{}] });
});

test("aynı kod: görüş alanında kaldıkça bir kez; TEKRAR_SUSTURMA_MS görünmezse yeniden sayılır (sayımda art arda okutma)", () => {
  assert.equal(KAMERA_SUSTURMA_MS, TEKRAR_SUSTURMA_MS, "okuyucunun susturma süresi");
  const s = new KameraSusturma();
  assert.deepEqual(s.gor([EAN13], 0), [EAN13]);
  // Saniyede 10 kare boyunca karede: sayılmaz
  for (let t = 100; t <= 5_000; t += 100) assert.deepEqual(s.gor([EAN13], t), [], `${t} ms`);
  // Birkaç bulanık kare (görülmedi) ve geri geldi: yine sayılmaz
  assert.deepEqual(s.gor([], 5_100), []);
  assert.deepEqual(s.gor([], 5_800), []);
  assert.deepEqual(s.gor([EAN13], 6_000), [], "1 sn görünmedi: aynı ürün hâlâ elde");
  // Ürün çekildi, 1,5 sn sonra yeniden gösterildi: yeniden sayılır
  for (let t = 6_100; t < 6_000 + KAMERA_SUSTURMA_MS; t += 100) assert.deepEqual(s.gor([], t), []);
  assert.deepEqual(s.gor([EAN13], 6_000 + KAMERA_SUSTURMA_MS), [EAN13]);
  // Aynı karede iki kod: ikisi de bir kez; aynı karede aynı kod iki kez: bir kez
  const iki = new KameraSusturma();
  assert.deepEqual(iki.gor(["A", "B", "A"], 0), ["A", "B"]);
  assert.deepEqual(iki.gor(["B"], 100), []);
  // Yan yana iki etiket karede sırayla görünür: sayılar artmaz (başka kod araya girmesi susturmayı bozmaz)
  for (let t = 200; t < 3_000; t += 100) assert.deepEqual(iki.gor([t % 200 ? "A" : "B"], t), []);
  iki.unut();
  assert.deepEqual(iki.gor(["A"], 3_000), ["A"], "pencere yeniden açıldı");
  // Okuyucunun susturması da üstüne uygulanır (ürün bul: tekrarSustur açık)
  const isleyici = new OkutmaIsleyici();
  assert.equal(isleyici.isle(EAN13, "kamera", 0).tur, "okundu");
  assert.equal(isleyici.isle(EAN13, "kamera", 1_000).tur, "susturuldu");
});

test("aynı kod, yavaş cihaz: kareler seyrek gelince tek bulanık kare yeniden saydırmaz (süre ve art arda kaçan kare birlikte)", () => {
  assert.equal(KAMERA_KACIS_KARE, 3);
  // Algılama 400 ms sürüyor: sonrakiBekleme(400) = 400, kareler 800 ms'de bir
  const aralik = 400 + sonrakiBekleme(400);
  assert.equal(aralik, 800);
  const s = new KameraSusturma();
  assert.deepEqual(s.gor([EAN13], 0), [EAN13]);
  assert.deepEqual(s.gor([], aralik), [], "bulanık kare");
  assert.deepEqual(s.gor([EAN13], 2 * aralik), [], "1,6 sn'lik boşluk ama tek kare kaçtı: aynı ürün hâlâ karede");
  // Algılama 300 ms: kareler 600 ms'de bir; art arda iki bulanık kare de yetmez
  const s3 = new KameraSusturma();
  assert.deepEqual(s3.gor([EAN13], 0), [EAN13]);
  assert.deepEqual(s3.gor([], 600), []);
  assert.deepEqual(s3.gor([], 1_200), []);
  assert.deepEqual(s3.gor([EAN13], 1_800), [], "iki kare kaçtı");
  // Ürün gerçekten çekildi: art arda üç kare görünmedi ve süre doldu → yeniden sayılır
  for (let k = 1; k <= KAMERA_KACIS_KARE; k++) assert.deepEqual(s.gor([], 2 * aralik + k * aralik), []);
  assert.deepEqual(s.gor([EAN13], 2 * aralik + (KAMERA_KACIS_KARE + 1) * aralik), [EAN13], "çekilip yeniden gösterildi");
  // Hızlı cihazda süre belirler: 1,5 sn'den önce yeterince kare kaçsa da sayılmaz
  const h = new KameraSusturma();
  assert.deepEqual(h.gor([EAN13], 0), [EAN13]);
  for (let t = 100; t < 1_000; t += 100) h.gor([], t);
  assert.deepEqual(h.gor([EAN13], 1_000), [], "1 sn: süre dolmadı");
});

test("bantta iki etiket: el kayıp öbürü bir süre ortaya geçse de karede duran sayılmış etiket yeniden sayılmaz", () => {
  // Döngünün yaptığı: her karede ortaya en yakın kod sayılabilir, bantta görülen bütün kodlar susturmayı yeniler
  const kirpim = { genislik: 960, yukseklik: 330 };
  const kare = (s: KameraSusturma, t: number, bantta: { ham: string; y: number }[]) => {
    const adaylar = bantta.map((b) => ({ ham: b.ham, merkez: { x: 480, y: b.y } }));
    const secilen = bantSecimi(adaylar, kirpim);
    return s.gor(secilen ? [secilen.ham] : [], t, adaylar.map((a) => a.ham));
  };
  const s = new KameraSusturma();
  const sayilan: string[] = [];
  // Askı etiketinde iki barkod (ya da koli: EAN ve ITF-14) bantta 6 sn duruyor; el kaydıkça ortaya en yakın olan değişiyor
  for (let t = 0; t <= 6_000; t += 100) {
    const ortada = t < 1_000 || (t >= 3_000 && t < 5_000) ? "A" : "B";
    for (const k of kare(s, t, [
      { ham: "A", y: ortada === "A" ? 165 : 100 },
      { ham: "B", y: ortada === "B" ? 165 : 230 },
    ]))
      sayilan.push(`${k}@${t}`);
  }
  assert.deepEqual(sayilan, ["A@0", "B@1000"], "her etiket bir kez; A 2 sn ortada olmasa da karede kaldı");
  // A çekildi (yalnız B bantta) ve 2 sn sonra yeniden kondu: önce kenarda (kaydedilmez), ortaya gelince yeniden sayılır
  for (let t = 6_100; t <= 8_100; t += 100) assert.deepEqual(kare(s, t, [{ ham: "B", y: 165 }]), []);
  assert.deepEqual(kare(s, 8_200, [{ ham: "A", y: 100 }, { ham: "B", y: 165 }]), [], "kenardaki A sayılmaz");
  assert.deepEqual(kare(s, 8_300, [{ ham: "A", y: 165 }, { ham: "B", y: 230 }]), ["A"], "çıkıp gelen A ortada yeniden sayılır");
  // Kenarda duran ama hiç sayılmamış kod susturulmaz: ortaya ilk geldiğinde sayılır
  const y = new KameraSusturma();
  assert.deepEqual(y.gor(["A"], 0, ["A", "C"]), ["A"]);
  for (let t = 100; t <= 3_000; t += 100) assert.deepEqual(y.gor(["A"], t, ["A", "C"]), []);
  assert.deepEqual(y.gor(["C"], 3_100, ["A", "C"]), ["C"]);
  // Hafızadan tek kod silinir ("Yeniden okut"): yalnız o yeniden sayılır
  const u = new KameraSusturma();
  assert.deepEqual(u.gor([EAN13, "B"], 0), [EAN13, "B"]);
  u.unut(EAN13);
  assert.deepEqual(u.gor([EAN13, "B"], 100), [EAN13], "reddedilen kod hemen yeniden okunur, öbürü susturulu");
  assert.deepEqual(u.gor([EAN13, "B"], 200), []);
});

test("ekranın reti kamera penceresine döner: okundu ama ekran kabul etmedi → hata sesi ve titreşimi, pencerede ekranın cümlesi", () => {
  const titresim: unknown[] = [];
  const onceki = Object.getOwnPropertyDescriptor(globalThis.navigator, "vibrate");
  Object.defineProperty(globalThis.navigator, "vibrate", { value: (d: unknown) => titresim.push(d), configurable: true });
  try {
    const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
    const alinan: string[] = [];
    // Sayımda metreyle satılan ürün: ekran ret cümlesini döndürür
    const ret = kameraSonucunuBildir(isleyici.isle(`]E0${EAN13}`, "kamera", 0), { onOkut: (o) => (alinan.push(o.kod), "Curtain fabric isn't counted in units"), ses: false });
    assert.deepEqual(ret, { tur: "reddedildi", kod: EAN13, metin: "Curtain fabric isn't counted in units" });
    assert.deepEqual(titresim, [TITRESIM.hata], "başarı titreşimi değil");
    // Kabul: başarı titreşimi, ekran okutmayı aldıktan sonra
    titresim.length = 0;
    const kabul = kameraSonucunuBildir(isleyici.isle(`]E0${EAN13}`, "kamera", 10), { onOkut: (o) => void alinan.push(o.kod), ses: false });
    assert.equal(kabul.tur, "okundu");
    assert.deepEqual(titresim, [TITRESIM.basari]);
    assert.equal(kameraSonucunuBildir(isleyici.isle(`]E0${EAN13}`, "kamera", 20), { onOkut: () => null, ses: false }).tur, "okundu", "null ret değil");
    // Okunamayan: ekran çağrılmaz, onHata
    titresim.length = 0;
    const hatalar: string[] = [];
    const bozuk = kameraSonucunuBildir(isleyici.isle(`]E0${EAN13_BOZUK}`, "kamera", 30), { onOkut: () => assert.fail("çağrılmaz"), onHata: (h) => void hatalar.push(h.neden), ses: false });
    assert.equal(bozuk.tur, "okunamadi");
    assert.deepEqual([hatalar, titresim], [["saglama"], [TITRESIM.hata]]);
    assert.deepEqual(alinan, [EAN13, EAN13]);
  } finally {
    if (onceki) Object.defineProperty(globalThis.navigator, "vibrate", onceki);
    else delete (globalThis.navigator as { vibrate?: unknown }).vibrate;
  }
});

/** navigator.vibrate'in aldığı desenler (test bitince eski hâline döner) */
function titresimDinle(t: TestContext): unknown[] {
  const titresim: unknown[] = [];
  const onceki = Object.getOwnPropertyDescriptor(globalThis.navigator, "vibrate");
  Object.defineProperty(globalThis.navigator, "vibrate", { value: (d: unknown) => titresim.push(d), configurable: true });
  t.after(() => {
    if (onceki) Object.defineProperty(globalThis.navigator, "vibrate", onceki);
    else delete (globalThis.navigator as { vibrate?: unknown }).vibrate;
  });
  return titresim;
}

test("ekranın yanıtı: metin ret, boş yanıt kabul (bugünkü sözleşme); yanıt nesnesi olduğu gibi", () => {
  assert.deepEqual(yanitCoz(null), { tur: "kabul" });
  assert.deepEqual(yanitCoz(undefined), { tur: "kabul" });
  assert.deepEqual(yanitCoz(""), { tur: "kabul" });
  assert.deepEqual(yanitCoz("Curtain fabric isn't counted in units"), { tur: "ret", metin: "Curtain fabric isn't counted in units" });
  const uyari = { tur: "uyari", metin: "x", ad: "y" } as const;
  assert.equal(yanitCoz(uyari), uyari);
});

test("kamera: katalogda olmayan uyarı ve ret hata sesiyle; kabul adıyla; eylemler pencereye geçer", (t) => {
  const titresim = titresimDinle(t);
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  const oku = (z: number) => isleyici.isle(`]E0${EAN13}`, "kamera", z);
  const metin = `${EAN13} isn't in the catalogue. It was counted anyway and is matched automatically once the product is added; undo it if it was scanned by mistake`;
  assert.deepEqual(kameraSonucunuBildir(oku(0), { onOkut: () => ({ tur: "uyari", metin }), ses: false }), { tur: "uyari", kod: EAN13, metin });
  assert.deepEqual(titresim, [TITRESIM.hata], "yazıldı ama başarı sesi değil");
  assert.deepEqual(kameraSonucunuBildir(oku(5), { onOkut: () => ({ tur: "uyari", metin: "Towel is archived", ad: "Towel" }), ses: false }), {
    tur: "uyari",
    kod: EAN13,
    metin: "Towel is archived",
    ad: "Towel",
  });
  const eylem = { ad: "Scan again", onSec: () => {} };
  titresim.length = 0;
  assert.deepEqual(kameraSonucunuBildir(oku(10), { onOkut: () => ({ tur: "ret", metin: "Not in the catalogue", eylemler: [eylem] }), ses: false }), {
    tur: "reddedildi",
    kod: EAN13,
    metin: "Not in the catalogue",
    eylemler: [eylem],
  });
  assert.deepEqual(titresim, [TITRESIM.hata]);
  titresim.length = 0;
  const kabul = kameraSonucunuBildir(oku(20), { onOkut: () => ({ tur: "kabul", ad: "Bath towel", ayrinti: "Grey · 70×140" }), ses: false });
  assert.ok(kabul.tur === "okundu" && kabul.ad === "Bath towel" && kabul.ayrinti === "Grey · 70×140" && kabul.okutma.kod === EAN13, JSON.stringify(kabul));
  assert.deepEqual(titresim, [TITRESIM.basari]);
});

test("kamera: söz verilen yanıt (Ürün bul, Ürünler) bekliyor olur; ses yanıt gelince; reddedilen söz arama hatası", async (t) => {
  const titresim = titresimDinle(t);
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  const oku = (z: number) => isleyici.isle(`]E0${EAN13}`, "kamera", z);
  let coz: (d: { tur: "kabul"; ad: string } | string) => void = () => {};
  const b = kameraSonucunuBildir(oku(0), { onOkut: () => new Promise((c) => (coz = c)), ses: false });
  assert.ok(b.tur === "bekliyor" && b.kod === EAN13, JSON.stringify(b));
  assert.deepEqual(titresim, [], "ses yanıttan sonra");
  coz({ tur: "kabul", ad: "Bath towel" });
  const kesin: KameraKesinSonuc = await b.sonuc;
  assert.ok(kesin.tur === "okundu" && kesin.ad === "Bath towel" && kesin.okutma.kod === EAN13);
  assert.deepEqual(titresim, [TITRESIM.basari]);
  // Söz ret cümlesiyle sonuçlandı
  titresim.length = 0;
  const yok = kameraSonucunuBildir(oku(10), { onOkut: async () => "Not in the catalogue", ses: false });
  assert.ok(yok.tur === "bekliyor");
  assert.deepEqual(await yok.sonuc, { tur: "reddedildi", kod: EAN13, metin: "Not in the catalogue" });
  assert.deepEqual(titresim, [TITRESIM.hata]);
  // Söz reddedildi (ağ): şubenin dilinde arama hatası
  titresim.length = 0;
  const hata = kameraSonucunuBildir(oku(20), { onOkut: () => Promise.reject(new Error("ağ")), ses: false, dil: "en" });
  assert.ok(hata.tur === "bekliyor");
  assert.deepEqual(await hata.sonuc, { tur: "reddedildi", kod: EAN13, metin: "Couldn't look the product up. Check the connection and scan again" });
  assert.deepEqual(titresim, [TITRESIM.hata]);
});

test("kamera: KAMERA_ARAMA_EN_UZUN_MS'yi aşan arama arama hatasıyla biter; geç gelen yanıt yok sayılır", async (t) => {
  const titresim = titresimDinle(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  let coz: (d: null) => void = () => {};
  const b = kameraSonucunuBildir(isleyici.isle(`]E0${EAN13}`, "kamera", 0), { onOkut: () => new Promise((c) => (coz = c)), ses: false, dil: "tr" });
  assert.ok(b.tur === "bekliyor");
  let bitti = false;
  void b.sonuc.then(() => (bitti = true));
  t.mock.timers.tick(KAMERA_ARAMA_EN_UZUN_MS - 1);
  await Promise.resolve();
  assert.equal(bitti, false);
  t.mock.timers.tick(1);
  assert.deepEqual(await b.sonuc, { tur: "reddedildi", kod: EAN13, metin: barkodMetinleri("tr").kameraAramaHatasi });
  coz(null);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(titresim, [TITRESIM.hata], "geç gelen yanıtın sesi çalmaz");
});

test("kamera: vazgeçilen arama ekranın sinyalini iptal eder (süre doldu ya da pencere kapandı); geç yanıt sayfayı değiştirmez", async (t) => {
  const titresim = titresimDinle(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  const oku = (z: number) => isleyici.isle(`]E0${EAN13}`, "kamera", z);
  /** Ürünler gibi ekran: yanıt gelince, sinyal iptal edilmediyse ürünü açar */
  const acilan: string[] = [];
  const ekran = () => {
    let coz: () => void = () => {};
    let sinyal: AbortSignal | null = null;
    const onOkut = (o: { kod: string }, s: AbortSignal) => {
      sinyal = s;
      return new Promise<OkutmaYaniti>((c) => {
        coz = () => {
          if (!s.aborted) acilan.push(o.kod);
          c({ tur: "kabul" });
        };
      });
    };
    return { onOkut, coz: () => coz(), sinyal: () => sinyal };
  };
  // Zamanında gelen yanıt: sinyal iptal edilmez, ürün açılır
  const e1 = ekran();
  const b1 = kameraSonucunuBildir(oku(0), { onOkut: e1.onOkut, ses: false });
  assert.ok(b1.tur === "bekliyor");
  e1.coz();
  assert.equal((await b1.sonuc).tur, "okundu");
  assert.equal(e1.sinyal()?.aborted, false);
  assert.deepEqual(acilan, [EAN13]);
  // Süre doldu: pencere arama hatasını gösterdi; sinyal iptal, geç gelen yanıt ürünü açmaz
  const e2 = ekran();
  const b2 = kameraSonucunuBildir(oku(10), { onOkut: e2.onOkut, ses: false, dil: "tr" });
  assert.ok(b2.tur === "bekliyor");
  t.mock.timers.tick(KAMERA_ARAMA_EN_UZUN_MS);
  assert.equal((await b2.sonuc).tur, "reddedildi");
  assert.equal(e2.sinyal()?.aborted, true);
  e2.coz();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(acilan, [EAN13], "geç yanıt ürünü açmadı");
  // Pencere kapandı: vazgeçilir; sinyal iptal, ses ve titreşim yok, sonuç susturuldu, geç yanıt ürünü açmaz
  titresim.length = 0;
  const e3 = ekran();
  const b3 = kameraSonucunuBildir(oku(20), { onOkut: e3.onOkut, ses: false });
  assert.ok(b3.tur === "bekliyor");
  b3.vazgec();
  assert.deepEqual(await b3.sonuc, { tur: "susturuldu", kod: EAN13 });
  assert.equal(e3.sinyal()?.aborted, true);
  e3.coz();
  t.mock.timers.tick(KAMERA_ARAMA_EN_UZUN_MS);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([acilan, titresim], [[EAN13], []], "kapanan pencerenin araması ses çalmaz, ürün açmaz");
  b3.vazgec();
  // Yanıt geldikten sonra vazgeçmek bir şey değiştirmez
  b1.vazgec();
  assert.equal(e1.sinyal()?.aborted, false);
});

test("döngü ölçülü: başlangıçlar arası en az 100 ms, yavaş algılamada ara uzar (en çok 500 ms)", () => {
  assert.equal(KAMERA_ARALIK_MS, 100);
  assert.equal(sonrakiBekleme(0), 100);
  assert.equal(sonrakiBekleme(30), 70, "30 ms süren algılama: saniyede 10 kare");
  assert.equal(sonrakiBekleme(80), 80, "yarı yarıya iş ve dinlenme");
  assert.equal(sonrakiBekleme(300), 300);
  assert.equal(sonrakiBekleme(2_000), KAMERA_EN_UZUN_ARALIK_MS);
  assert.equal(sonrakiBekleme(Number.NaN), 100);
  assert.deepEqual(kareOlcusu(1920, 1080), { genislik: 960, yukseklik: 540 });
  assert.deepEqual(kareOlcusu(720, 1280), { genislik: 540, yukseklik: 960 }, "dikey telefon");
  assert.deepEqual(kareOlcusu(640, 480), { genislik: 640, yukseklik: 480 }, "küçük görüntü büyütülmez");
  assert.deepEqual(kareOlcusu(0, 480), { genislik: 0, yukseklik: 0 });
});

test("hata nedenleri: izin, kamera yok, http, meşgul; şubenin dilinde sade cümle", () => {
  assert.equal(kameraOnKosulu({ guvenli: false, medya: false }), "guvensiz", "http: getUserMedia hiç yok");
  assert.equal(kameraOnKosulu({ guvenli: true, medya: false }), "desteklenmiyor");
  assert.equal(kameraOnKosulu({ guvenli: true, medya: true }), null);
  assert.equal(kameraHatasi("NotAllowedError"), "izin");
  assert.equal(kameraHatasi("SecurityError"), "guvensiz");
  assert.equal(kameraHatasi("NotFoundError"), "yok");
  assert.equal(kameraHatasi("OverconstrainedError"), "yok");
  assert.equal(kameraHatasi("NotReadableError"), "mesgul");
  assert.equal(kameraHatasi("AbortError"), "mesgul");
  assert.equal(kameraHatasi("TypeError"), "desteklenmiyor");
  assert.equal(kameraHatasi(null), "acilmadi");
  const nedenler: KameraHatasi[] = ["izin", "yok", "guvensiz", "mesgul", "desteklenmiyor", "yuklenemedi", "acilmadi", "durdu"];
  const tr = new Set(nedenler.map((n) => kameraHataMetni(n, "tr")));
  const en = new Set(nedenler.map((n) => kameraHataMetni(n, "en")));
  assert.equal(tr.size, nedenler.length, "her nedenin kendi cümlesi");
  assert.equal(en.size, nedenler.length);
  for (const t of en) assert.doesNotMatch(t, /[çğışöüÇĞİŞÖÜ]/, t);
  assert.equal(kameraHataMetni("izin", "en"), "Camera access was not allowed. Allow the camera in the browser's site settings, or use the scanner");
  assert.equal(kameraHataMetni("guvensiz", "tr"), "Kamera yalnız güvenli (https) adreste açılır");
  assert.equal(kameraHataMetni("yok", "sw"), kameraHataMetni("yok", "tr"), "tanınmayan dil Türkçe");
  assert.equal(barkodMetinleri("en").kameraAc, "Scan with camera");
  assert.equal(barkodMetinleri("tr").kameraAc, "Kamerayla okut");
  for (const [ad, metin] of Object.entries(BARKOD_METINLERI.en)) assert.doesNotMatch(metin, /[çğışöüÇĞİŞÖÜ]/, `en.${ad}`);
  // İzin metni platformdan bağımsız: iPhone Safari'de adres çubuğunda kilit yok, Android Chrome'da yerinde ayar simgesi var
  for (const dil of ["tr", "en"] as const) assert.doesNotMatch(kameraHataMetni("izin", dil), /kilit|lock|adres çubu|address bar/i, dil);
  assert.equal(barkodMetinleri("tr").kameraBaslat, "Kamerayı başlat");
  assert.equal(barkodMetinleri("en").kameraBaslat, "Start camera");
  assert.equal(kameraHataMetni("durdu", "tr"), "Kamera durdu. Yeniden deneyin");
  assert.equal(kameraHataMetni("durdu", "en"), "The camera stopped. Try again");
});

test("telefonla okutmanın metinleri iki dilde; sayılar şubenin biçiminde, İngilizcede Türkçe harf yok", () => {
  const tr = barkodMetinleri("tr");
  const en = barkodMetinleri("en");
  const ciftler: [string, string, string][] = [
    ["kameraDuraklat", tr.kameraDuraklat, en.kameraDuraklat],
    ["kameraSurdur", tr.kameraSurdur, en.kameraSurdur],
    ["kameraBekletildi", tr.kameraBekletildi, en.kameraBekletildi],
    ["kameraBosta", tr.kameraBosta, en.kameraBosta],
    ["kameraYakinlik", tr.kameraYakinlik(2), en.kameraYakinlik(2)],
    ["kameraListeBos", tr.kameraListeBos, en.kameraListeBos],
    ["kameraListe", tr.kameraListe, en.kameraListe],
    ["kameraSonuc", tr.kameraSonuc("Bath towel Grey", 1_200), en.kameraSonuc("Bath towel Grey", 1_200)],
    ["kameraAzalt", tr.kameraAzalt("Towel"), en.kameraAzalt("Towel")],
    ["kameraArtir", tr.kameraArtir("Towel"), en.kameraArtir("Towel")],
    ["kameraAdetDugmesi", tr.kameraAdetDugmesi("Towel", 3), en.kameraAdetDugmesi("Towel", 3)],
    ["kameraAdet", tr.kameraAdet, en.kameraAdet],
    ["kameraAdetSifir", tr.kameraAdetSifir, en.kameraAdetSifir],
    ["kameraAdetCok", tr.kameraAdetCok(100_000), en.kameraAdetCok(100_000)],
    ["kameraSil", tr.kameraSil, en.kameraSil],
    ["kameraTamam", tr.kameraTamam, en.kameraTamam],
    ["kameraVazgec", tr.kameraVazgec, en.kameraVazgec],
    ["kameraGeriAl", tr.kameraGeriAl, en.kameraGeriAl],
    ["kameraGeriAlindi", tr.kameraGeriAlindi, en.kameraGeriAlindi],
    ["kameraBilinmeyen", tr.kameraBilinmeyen, en.kameraBilinmeyen],
    ["kameraBilinmeyenSayim", tr.kameraBilinmeyenSayim(EAN13), en.kameraBilinmeyenSayim(EAN13)],
    ["kameraBilinmeyenFis", tr.kameraBilinmeyenFis(EAN13), en.kameraBilinmeyenFis(EAN13)],
    ["kameraArsivFis", tr.kameraArsivFis("Towel"), en.kameraArsivFis("Towel")],
    ["kameraAraniyor", tr.kameraAraniyor, en.kameraAraniyor],
    ["kameraAramaHatasi", tr.kameraAramaHatasi, en.kameraAramaHatasi],
    ["kameraYenidenOkut", tr.kameraYenidenOkut, en.kameraYenidenOkut],
    ["kameraListedeAra", tr.kameraListedeAra, en.kameraListedeAra],
    ["kameraBarkodAlani", tr.kameraBarkodAlani, en.kameraBarkodAlani],
    ["kameraTercih", tr.kameraTercih, en.kameraTercih],
    ["kameraTercihAciklama", tr.kameraTercihAciklama, en.kameraTercihAciklama],
    ["kameraYenilemeOnayi", tr.kameraYenilemeOnayi, en.kameraYenilemeOnayi],
    ["kameraYenileVeAc", tr.kameraYenileVeAc, en.kameraYenileVeAc],
    ["kameraHataDurdu", tr.kameraHataDurdu, en.kameraHataDurdu],
    ["kameraBaslatDokunun", tr.kameraBaslatDokunun, en.kameraBaslatDokunun],
  ];
  for (const [ad, t, e] of ciftler) {
    assert.ok(t.trim() && e.trim() && t !== e, ad);
    assert.doesNotMatch(e, /[çğışöüÇĞİŞÖÜ]/, `en.${ad}`);
    assert.doesNotMatch(`${t}\n${e}`, /\.$/m, `${ad}: sonda nokta yok`);
  }
  // Kalıpların hepsi tabloda; iki dilde aynı anahtarlar
  assert.deepEqual(Object.keys(BARKOD_KALIPLARI.tr).sort(), Object.keys(BARKOD_KALIPLARI.en).sort());
  for (const ad of Object.keys(BARKOD_KALIPLARI.en)) assert.ok(ciftler.some(([a]) => a === ad), ad);
  assert.equal(tr.kameraSonuc("Bath towel Grey", 1_200), "Bath towel Grey, adet 1.200");
  assert.equal(en.kameraSonuc("Bath towel Grey", 1_200), "Bath towel Grey, quantity 1,200");
  assert.equal(tr.kameraYakinlik(2), "Yakınlaştırma: 2×");
  assert.equal(en.kameraAdetCok(100_000), "The most you can enter is 100,000");
  assert.equal(tr.kameraBilinmeyenSayim(EAN13), `${EAN13} katalogda yok. Yine de sayıldı: ürün eklenince kendiliğinden eşleşir; yanlış okutulduysa geri alın`);
  assert.equal(tr.kameraBilinmeyenFis(EAN13), `${EAN13} katalogda yok. Bu satır dururken belge tamamlanamaz: ürün eklenince kendiliğinden eşleşir; yanlış okutulduysa geri alın`);
  assert.equal(en.kameraArsivFis("Towel"), "Towel is archived. The document can't be completed while this line is on it");
  assert.equal(en.kameraAramaHatasi, "Couldn't look the product up. Check the connection and scan again");
  assert.equal(tr.kameraTercih, "Bu cihazda kamerayla okut");
  assert.equal(en.kameraTercih, "Scan with the camera on this device");
  // Kendiliğinden açılan pencerenin dokunuş cümlesi: sayfa yenilenmedi, "Sayfa yenilendi" denmez
  assert.equal(tr.kameraBaslatDokunun, "Kamerayı ve okutma sesini açmak için dokunun");
  assert.equal(en.kameraBaslatDokunun, "Tap to start the camera and the scan sound");
  assert.ok(tr.kameraDokunun.endsWith(tr.kameraBaslatDokunun) && en.kameraDokunun.endsWith(en.kameraBaslatDokunun), "yenilenen sayfanın cümlesiyle aynı istek");
  assert.equal(barkodMetinleri("sw").kameraGeriAl, "Geri al", "tanınmayan dil Türkçe");
});

test("sabitler: bant, boşta kapanma, arama süresi, parlama, yerel algılayıcının karesi; değişmeyenler yerinde", () => {
  assert.deepEqual(KAMERA_BANT, { genislik: 0.86, yukseklik: 0.36 });
  assert.equal(KAMERA_BANT_PAYI, 0.12);
  assert.equal(KAMERA_YEREL_UZUN_KENAR, 1280);
  assert.equal(KAMERA_BOSTA_MS, 180_000);
  assert.equal(KAMERA_ARAMA_EN_UZUN_MS, 10_000);
  assert.equal(KAMERA_PARLAMA_MS, 250);
  assert.equal(KAMERA_ARALIK_MS, 100);
  assert.equal(KAMERA_EN_UZUN_ARALIK_MS, 500);
  assert.equal(KAMERA_KARE_UZUN_KENAR, 960);
  assert.equal(KAMERA_SUSTURMA_MS, 1500);
  assert.equal(KAMERA_KACIS_KARE, 3);
  assert.equal(KAMERA_ACILIS_MS, 10_000);
  assert.equal(KAMERA_TERCIH_ANAHTARI, "laf:barkod-kamera:tercih");
  assert.notEqual(KAMERA_TERCIH_ANAHTARI, KAMERA_YENILE_ANAHTARI);
});

test("WebAssembly panelin kendi kökeninden: public/barkod'daki dosya paketin sürümü ve özetiyle aynı; CDN'e gidilmez", async () => {
  const m = await import("barcode-detector/ponyfill");
  const dosya = `public/barkod/zxing_reader-${m.ZXING_WASM_VERSION}.wasm`;
  assert.ok(existsSync(join(root, dosya)), `${dosya} yok: node_modules/zxing-wasm/dist/reader/zxing_reader.wasm buraya kopyalanır (docs/BARKOD.md)`);
  const ozet = createHash("sha256").update(readFileSync(join(root, dosya))).digest("hex");
  assert.equal(ozet, m.ZXING_WASM_SHA256, "paket güncellenince dosya da kopyalanır, eskisi silinir");
  assert.deepEqual(readdirSync(join(root, "public/barkod")), [`zxing_reader-${m.ZXING_WASM_VERSION}.wasm`], "eski sürümler kalmaz");
  const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
  assert.match(pkg.dependencies["barcode-detector"], /^\d+\.\d+\.\d+$/, "sürüm sabit");
  const kamera = read("src/components/barkod/kamera-okutma.tsx");
  assert.match(kamera, /locateFile: \(yol: string, onek: string\) => \(yol\.endsWith\("\.wasm"\) \? `\/barkod\/zxing_reader-\$\{m\.ZXING_WASM_VERSION\}\.wasm` : onek \+ yol\)/);
  assert.match(kamera, /await import\("barcode-detector\/ponyfill"\)/, "doldurucu yalnız gerekince (dinamik)");
  assert.doesNotMatch(kamera, /^import [^;]*barcode-detector/m, "durağan içe aktarma yok");
  assert.doesNotMatch(kamera, /https?:\/\//, "başka kökenden hiçbir şey");
  assert.match(kamera, /facingMode: \{ ideal: "environment" \}/, "arka kamera");
});

test("kamera penceresi: kapanınca, sekme gizlenince ve bileşen kalkınca izler durur; pencere Esc ile kapanır", () => {
  const kamera = read("src/components/barkod/kamera-okutma.tsx");
  assert.match(kamera, /const akisiDurdur = \(\) => \{\s*for \(const t of akis\.current\?\.getTracks\(\) \?\? \[\]\) t\.stop\(\);/);
  assert.match(kamera, /const kapat = \(\) => \{\s*akisiDurdur\(\);/);
  assert.match(kamera, /if \(document\.hidden\) \{[^}]*akisiDurdur\(\);/);
  assert.match(kamera, /return \(\) => \{\s*canli = false;[\s\S]*?akisiDurdur\(\);/, "bileşen kalkınca");
  // Esc ve Android'in geri hareketi: seçim listesi (deponun bölümü) ya da tuş takımı açıksa önce onu kapatır
  assert.match(kamera, /onCancel=\{\(e\) => \{\s*e\.preventDefault\(\);\s*if \(secimAcik\) secimiKapat\(\);\s*else if \(tuslar\) tuslariKapat\(\);\s*else kapat\(\);/, "Esc");
  // Aynı anda tek algılama; duraklatılınca, tuş takımı açıkken ve ekran ararken döngü durur
  assert.match(kamera, /if \(!canli \|\| !tespit \|\| mesgul \|\| bekleme\.current \|\| document\.hidden \|\| !akis\.current\) return;/);
  const kutu = read("src/components/barkod/okutma-kutusu.tsx");
  const dugme = read("src/components/barkod/kamera-dugmesi.tsx");
  assert.match(dugme, /lazy\(\(\) =>\s*import\("\.\/kamera-okutma"\)\.catch\(\(\) => \{[\s\S]*?return \{ default: KameraYuklenemedi \};/, "pencere yalnız düğmeye basılınca yüklenir; parça inmezse sayfa yaşar (hata sınırına çıkmaz)");
  assert.match(kutu, /const isleyici = \(isleyiciRef\.current \?\?= new OkutmaIsleyici\(\)\);\s*isleyici\.tekrarSustur = s\.tekrarSustur;\s*return kameraSonucunuBildir\(isleyici\.isle\(ham, "kamera", performance\.now\(\)\), s\);/, "okutmayla aynı işleyici");
  assert.match(kutu, /<KameraDugmesi\b[^>]*?\sonKod=\{kameradan\}[^>]*?\sdisabled=\{disabled\}/, "kutunun düğmesi kutunun işleyicisini ve kapanışını kullanır");
  assert.match(dugme, /\{kameraAcik && !disabled \? \(/, "kutu kapanınca (belge bitti) pencere de kapanır");
  // Okutma kutusu ve kamera düğmesi bütün mağaza ekranlarının ilk yükünde: kameranın kurallarını (kamera.ts) durağan içe aktarmaz
  for (const [ad, metin] of [["okutma-kutusu", kutu], ["kamera-dugmesi", dugme]]) {
    assert.doesNotMatch(metin, /^import \{[^}]*\} from "@\/lib\/barkod\/kamera";/m, `${ad}: kamera.ts yalnız tip olarak`);
  }
  assert.equal(KAMERA_YENILE_ANAHTARI, "laf:barkod-kamera:ac");
  // İzin istemi açıkken hata çıktıysa (okuyucu yüklenemedi) sonradan gelen akış bırakılır, pencere hatada kalır
  assert.match(kamera, /if \(!canli \|\| hataVar \|\| document\.hidden \|\| akis\.current\) \{\s*for \(const t of s\.getTracks\(\)\) t\.stop\(\);/);
  assert.match(kamera, /const hazir = \(\) => \{\s*if \(!canli \|\| hataVar \|\| akis\.current !== s\) return;/);
  // Yeniden yüklenen sayfada ve cihazın seçeneğiyle dokunuşsuz açılan pencerede ses kilitli: kamera dokunuşla başlar
  assert.match(kamera, /useState<Durum>\(yenilendi \|\| dokunusla \? "dokunus" : "hazirlaniyor"\)/);
  assert.match(kamera, /const \[dokunusBekleniyor, setDokunusBekleniyor\] = useState\(yenilendi \|\| dokunusla\);/);
  assert.match(kamera, /useEffect\(\(\) => \{\s*if \(dokunusBekleniyor\) return;/);
});

test("bu cihazda kamerayla okut: seçenek cihazın deposunda; depo yoksa ya da hata verirse kapalı, yazılamazsa false", (t) => {
  const onceki = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (onceki) Object.defineProperty(globalThis, "localStorage", onceki);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });
  const depo = new Map<string, string>();
  const sahte = {
    getItem: (a: string) => depo.get(a) ?? null,
    setItem: (a: string, d: string) => void depo.set(a, String(d)),
    removeItem: (a: string) => void depo.delete(a),
  };
  Object.defineProperty(globalThis, "localStorage", { value: sahte, configurable: true, writable: true });
  assert.equal(kameraTercihi(), false, "varsayılan kapalı");
  assert.equal(kameraTercihiniYaz(true), true);
  assert.deepEqual([...depo.keys()], [KAMERA_TERCIH_ANAHTARI]);
  assert.equal(kameraTercihi(), true);
  assert.equal(kameraTercihiniYaz(false), true);
  assert.deepEqual([...depo.keys()], [], "kapatınca anahtar silinir");
  assert.equal(kameraTercihi(), false);
  // Depo yazmayı reddediyor (doluluk, Safari'nin eski gizli gezinmesi): seçenek açılmadı
  Object.defineProperty(globalThis, "localStorage", {
    value: { ...sahte, setItem: () => { throw new Error("QuotaExceededError"); } },
    configurable: true,
    writable: true,
  });
  assert.equal(kameraTercihiniYaz(true), false);
  assert.equal(kameraTercihi(), false);
  // Depoya erişim yasak (çerez engeli): okuma da yazma da hatasız, kapalı
  Object.defineProperty(globalThis, "localStorage", {
    get() {
      throw new Error("SecurityError");
    },
    configurable: true,
  });
  assert.equal(kameraTercihi(), false);
  assert.equal(kameraTercihiniYaz(true), false);
  // Depo hiç yok (sunucu)
  Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true, writable: true });
  assert.equal(kameraTercihi(), false);
  assert.equal(kameraTercihiniYaz(true), false);
});

test("pencerenin içindeki kamera sayfayı yenileyince ekranın kamerası değil o pencerenin kamerası açılır", () => {
  assert.equal(kameraYeri("/panel/magaza/mal-kabul/1"), "/panel/magaza/mal-kabul/1");
  assert.notEqual(kameraYeri("/panel/magaza/mal-kabul/1", "barkod-duzelt:A1"), kameraYeri("/panel/magaza/mal-kabul/1"));
  assert.equal(kameraYeriOku(kameraYeri("/x/1", "barkod-duzelt:A#1"), "/x/1"), "barkod-duzelt:A#1");
  for (const v of [null, "/x/1", "/x/12#barkod-duzelt:A1", "/x/2#barkod-duzelt:A1"]) assert.equal(kameraYeriOku(v, "/x/1"), null, String(v));
  const dugme = read("src/components/barkod/kamera-dugmesi.tsx");
  assert.match(read("src/components/barkod/kamera-okutma.tsx"), /sessionStorage\.setItem\(KAMERA_YENILE_ANAHTARI, kameraYeri\(location\.pathname, yer\)\);/);
  assert.match(dugme, /yenilendi = isaret === kameraYeri\(location\.pathname, yer\);/);
  // İşaret aynı sayfanın başka kamerasınınsa cihazın seçeneği de bu kamerayı onun üstüne açmaz
  assert.match(dugme, /if \(kameraYeriOku\(isaret, location\.pathname\) !== null\) \{\s*otomatikDenendi\.current = true;\s*return;\s*\}/);
});

test("bu cihazda kamerayla okut: okutma ekranında pencere sayfa açılınca bir kez açılır; ses kilitliyse dokunuş bekler", () => {
  const dugme = read("src/components/barkod/kamera-dugmesi.tsx");
  const kamera = read("src/components/barkod/kamera-okutma.tsx");
  // Önce yeniden yükleme anahtarı (kamera için yenilenen sayfa), yoksa okutma ekranında cihazın seçeneği; ziyarette bir kez
  const etki = dugme.slice(dugme.indexOf("sessionStorage.getItem(KAMERA_YENILE_ANAHTARI)"), dugme.indexOf("}, [disabled, otomatik, yer]);"));
  assert.ok(etki.length > 0, "yeniden yükleme ve seçenek aynı etkide");
  assert.match(etki, /if \(yenilendi\) \{\s*otomatikDenendi\.current = true;\s*setKameraAcik\(\{ yenilendi: true \}\);\s*return;\s*\}/);
  assert.match(etki, /if \(!otomatik \|\| otomatikDenendi\.current\) return;\s*otomatikDenendi\.current = true;/);
  // Dokunuşsuz açılış: ses açık değilse (tarayıcı sesi yalnız dokunuşla açar; düşük güç kipi de oynatmayı durdurur) dokunuş
  assert.match(etki, /if \(kameraTercihi\(\)\) setKameraAcik\(\{ yenilendi: false, dokunusla: audioState\(\) !== "ready" \}\);/);
  assert.ok(etki.indexOf("if (yenilendi) {") < etki.indexOf("if (!otomatik"), "yenilenen sayfa önce");
  // Elle kapatılan pencere bu ziyarette yeniden açılmaz; sayfaya yeniden gelinince (Next gizli sayfayı yeniden gösterir) açılır
  assert.match(dugme, /useEffect\(\s*\(\) => \(\) => \{\s*otomatikDenendi\.current = false;\s*\},\s*\[\],\s*\);/);
  assert.match(dugme, /import \{ audioState \} from "@\/components\/panel\/live\/sounds";/);
  assert.match(dugme, /import \{ kameraTercihi \} from "\.\/kamera-tercihi";/);
  assert.match(dugme, /dokunusla=\{kameraAcik\.dokunusla\}/);
  assert.match(dugme, /tercih=\{otomatik\}/, "seçenek yalnız ona uyan ekranların penceresinde");
  // Pencere: dokunuş cümlesi yenilenen sayfadan ayrı; seçenek kutusu depoya yazar, depodan okunan değeri gösterir
  assert.match(kamera, /yenilendi \? m\.kameraDokunun : m\.kameraBaslatDokunun/);
  assert.match(kamera, /data-kamera-tercih=""/);
  assert.match(kamera, /kameraTercihiniYaz\(e\.target\.checked\);\s*setTercihAcik\(kameraTercihi\(\)\);/);
  assert.match(kamera, /const \[tercihAcik, setTercihAcik\] = useState\(kameraTercihi\);/);
  // Seçenek dosyası mağaza ekranlarının ilk yükünde: kameranın kurallarını (kamera.ts) içe aktarmaz
  const tercih = read("src/components/barkod/kamera-tercihi.ts");
  assert.doesNotMatch(tercih, /from "@\/lib\/barkod\/kamera";/);
  assert.match(tercih, /import \{ KAMERA_TERCIH_ANAHTARI \} from "@\/lib\/barkod\/kamera-anahtar";/);
});

test("kamera görünümü: liste kamerayı yeniden başlatmaz; bant kesilir; ekran açık kalır; kendiliğinden kapanan kamera hata olur", () => {
  const kamera = read("src/components/barkod/kamera-okutma.tsx");
  // Algılama etkisi yalnız açılışta, dokunuştan sonra ve "Yeniden dene"de çalışır: görünüm (liste, adetler) bağımlılık değil,
  // ref'le okunur; yeni satır kamerayı yeniden açmaz
  assert.equal([...kamera.matchAll(/\}, \[deneme, dokunusBekleniyor\]\);/g)].length, 1, "algılama etkisinin bağımlılıkları");
  assert.doesNotMatch(kamera, /\[[^\]\n]*\bgorunum\b[^\]\n]*\]\)/, "görünüm hiçbir etkinin bağımlılığı değil");
  assert.match(kamera, /useEffect\(\(\) => \{\s*geriCagir\.current = \{ onKod, onKapat, gorunum, yenileme \};/);
  assert.match(kamera, /const kip = geriCagir\.current\.gorunum\?\.kip \?\? "surekli";/, "döngü görünümü ref'ten okur");
  // Bant: ekrandaki çerçevenin videodaki karşılığı her karede ölçülür ve yalnız o alan algılayıcıya verilir
  assert.match(kamera, /const vk = v\.getBoundingClientRect\(\);\s*const bk = b\.getBoundingClientRect\(\);/);
  // Bant çizilmeden (pencere canlıya geçmeden; algılayıcı görüntüden önce hazır olabilir) bütün kare okunmaz: beklenir
  assert.match(kamera, /const b = bant\.current;/);
  assert.match(kamera, /if \(!v \|\| v\.readyState < 2 \|\| !v\.videoWidth \|\| !b\) return kur\(100\);/);
  assert.match(kamera, /cizim\.drawImage\(v, kirpim\.x, kirpim\.y, kirpim\.genislik, kirpim\.yukseklik, 0, 0, o\.genislik, o\.yukseklik\);/);
  assert.match(kamera, /tur === "yerel" \? KAMERA_YEREL_UZUN_KENAR : KAMERA_KARE_UZUN_KENAR/);
  assert.match(kamera, /bantSecimi\(/);
  // Algılama sürerken bekletildiyse (Duraklat, tuş takımı) kare susturmaya girmeden atılır: hiç sayılmamış kod sürünce
  // okunur. Boş kare de sayılır (susturmanın kare sayısı); ortaya en yakın kod sayılabilir, bantta görülen bütün kodlar
  // susturmayı yeniler (sayılmış kod ortadan kayınca yeniden sayılmaz)
  assert.match(kamera, /mesgul = false;\s*if \(!canli \|\| !akis\.current\) return;\s*(?:\/\/[^\n]*\n\s*)*if \(bekleme\.current\) return;\s*const simdi = performance\.now\(\);/);
  assert.match(kamera, /const yeniler = susturma\.gor\(\s*secilen \? \[secilen\.ham\] : \[\],\s*simdi,\s*adaylar\.map\(\(a\) => a\.ham\),?\s*\);\s*for \(const ham of yeniler\) \{/);
  assert.equal([...kamera.matchAll(/susturma\.gor\(/g)].length, 1);
  // Ekran açık kalır (canlı, duraklatılmış, aranıyor); boşta ve sekme gizliyken kilit bırakılır
  assert.match(kamera, /useWakeLock\(gorunen === "canli" \|\| gorunen === "bekletildi" \|\| gorunen === "araniyor"\);/);
  assert.match(kamera, /import \{ useWakeLock \} from "@\/components\/panel\/live\/wake-lock";/);
  // Kamera kendiliğinden kapandı (telefon araması, başka uygulama): "durdu", yeniden denenebilir
  assert.match(kamera, /iz\.addEventListener\("ended", \(\) => \{\s*if \(akis\.current === s\) hataVer\("durdu"\);/);
  // Fener, yakınlık ve odak tek kısıt kümesinde (kamera.ts › izKisitlari)
  assert.equal([...kamera.matchAll(/applyConstraints\(/g)].length, 2, "açılışta ve değişiklikte");
  assert.equal([...kamera.matchAll(/applyConstraints\(izKisitlari\(/g)].length, 2, "hep bütün küme");
  // Boşta kapanma: süre dolunca akış durur; Sürdür kamerayı yeniden açar
  assert.match(kamera, /const bostaOl = \(\) => \{[\s\S]*?akisiDurdur\(\);\s*bosta = true;\s*setDurum\("bosta"\);/);
  // Duraklatılan döngü yeniden başlarken susturma silinmez: çerçevede duran etiket yeniden sayılmaz. Yalnız tek seferlikteki
  // "Yeniden okut" reddedilen kodu çıkarır (bağlantı hatasından sonra çerçevedeki etiket hemen yeniden okunur)
  assert.doesNotMatch(kamera, /susturma\.unut\(\)/);
  assert.equal([...kamera.matchAll(/susturma\.unut\(/g)].length, 1);
  assert.match(kamera, /yeniden: \(\) => \{\s*if \(retHam !== null\) susturma\.unut\(retHam\);\s*retHam = null;\s*\},/);
  assert.match(kamera, /if \(dur\) retHam = ham;/);
  const surdur = kamera.slice(kamera.indexOf("surdur: () => {"), kamera.indexOf("ac: () => {"));
  assert.ok(surdur.length > 0 && !surdur.includes("unut") && !surdur.includes("yeniden"), "Sürdür susturmaya dokunmaz");
  assert.match(kamera, /const yenidenOkut = \(\) => \{\s*setSon\(null\);\s*denetim\.current\?\.yeniden\(\);\s*bekletmeyiDegistir\(\{ ret: false \}\);/);
  const duraklat = kamera.slice(kamera.indexOf("const duraklatDegistir = () => {"), kamera.indexOf("/** Adet (eksi, artı"));
  assert.ok(duraklat.length > 0 && !duraklat.includes("yeniden"), "Duraklat / Sürdür reddedileni unutturmaz");
  // Pencere kapanınca ekranın sürmekte olan aramasından vazgeçilir (Ürünler geç yanıtla ürünü açmaz)
  assert.match(kamera, /bekleyen = r;\s*bekletmeyiDegistir\(\{ arama: true \}\);/);
  assert.match(kamera, /return \(\) => \{\s*canli = false;\s*denetim\.current = null;\s*(?:\/\/[^\n]*\n\s*)*bekleyen\?\.vazgec\(\);/);
  // Tarayıcının kapattığı pencere: olay sıraya girdikten sonra pencere yeniden açıldıysa (React'in geliştirmedeki çift
  // çalıştırması) yok sayılır, yoksa next dev'de pencere açılır açılmaz kapanırdı
  assert.match(kamera, /onClose=\{\(\) => \{\s*if \(!kapandi\.current && !pencere\.current\?\.open\) kapat\(\);\s*\}\}/);
  // Liste ve tuş takımı pencerenin parçasında, liste görünüm değişmedikçe yeniden çizilmez
  const liste = read("src/components/barkod/kamera-listesi.tsx");
  assert.match(liste, /export const KameraListesi = memo\(/);
  assert.match(kamera, /import \{ KameraListesi \} from "\.\/kamera-listesi";/);
  assert.match(kamera, /import \{ KameraTuslari \} from "\.\/kamera-tuslari";/);
  // Tuş takımı açıkken el terminalinin ya da Bluetooth okuyucunun okutması adede yazılmaz (okutma-listesi.ts › klavyeTusu)
  const tuslar = read("src/components/barkod/kamera-tuslari.tsx");
  assert.match(tuslar, /const r = klavyeTusu\(dizi\.current\.d, tus, e\.timeStamp\);\s*if \(r\.karar === "yeni"\) dizi\.current\.once = \{ deger, ilk, cok \};/);
  assert.match(tuslar, /if \(r\.karar !== "atla"\) bas\(tus\);/);
  assert.equal([...tuslar.matchAll(/\bbas\(e\.key\)|bas\("sil"\)|bas\("tamam"\)/g)].length, 0, "klavye tuşu süzgeçten geçmeden basılmaz");
  // Sayfanın satır işareti kullanılmaz (dört betik sayfadaki satırları onunla sayar)
  for (const [ad, metin] of [["kamera-okutma", kamera], ["kamera-listesi", liste], ["kamera-tuslari", read("src/components/barkod/kamera-tuslari.tsx")]]) {
    assert.doesNotMatch(metin, /data-okutma-satiri/, ad);
  }
});

test("sayım ve fiş ekranı: kamera sürekli ve listeli; katalogda olmayan uyarı; adet düz olaylarla tek kuyruk yazımında", () => {
  const ekran = read("src/components/magaza/sayim-ekrani.tsx");
  // Okutma kutusu pencereye ekranın görünümünü ve cihaz seçeneğini verir; görünüm hafızalı (liste her çizimde değişmez)
  assert.match(ekran, /<OkutmaKutusu dil=\{dil\} onOkut=\{okut\} tekrarSustur=\{false\} disabled=\{!acik\} kamera=\{okuyucu\} kameraBekler=\{bolumSorulur\} kameraOtomatik kameraGorunumu=\{kameraGorunumu\} \/>/);
  assert.match(ekran, /const kameraGorunumu = useMemo\(\s*\(\): KameraGorunumu => \(\{\s*kip: "surekli",\s*satirlar: kameraSatirlari,/);
  assert.match(ekran, /onAdet: adetAyarla,\s*adetEnCok: OLAY_ADET_EN_COK,/);
  // Yanıt: iki ret bugünkü cümle; katalogda olmayan ve fişte arşivdeki ürün yazılır ama uyarıdır; sözlük yoksa barkodla kabul
  assert.match(ekran, /\(o: Okutma\): OkutmaYaniti \| string => \{/);
  assert.match(ekran, /if \(!sozlukNesnesi\) return \{ tur: "kabul", ad: o\.kod \};/);
  assert.match(ekran, /if \(!u\) return \{ tur: "uyari", metin: fis \? bm\.kameraBilinmeyenFis\(o\.kod\) : bm\.kameraBilinmeyenSayim\(o\.kod\) \};/);
  assert.match(ekran, /if \(fis && u\.arsiv\) return \{ tur: "uyari", metin: bm\.kameraArsivFis\(u\.ad\), ad: u\.ad \};/);
  // Olay her yanıtta önce yazılır (dönüşten önce kuyruğa)
  const okut = ekran.slice(ekran.indexOf("const okut = useCallback("), ekran.indexOf("// Ölçüm: satırın DOM'a girdiği an"));
  assert.ok(okut.indexOf('void ekle({ tur: "okutma", olay, eklendi: Date.now() });') < okut.indexOf('return { tur: "kabul", ad: o.kod };'));
  // Adet: plan düz okutma olaylarına çevrilir, hepsi tek kuyruk yazımında (önce geri almalar), sonra gönderim
  assert.match(ekran, /adetPlani\(tur, hedef, OLAY_ADET_EN_COK\)/);
  assert.match(ekran, /await kuyrukDegistir\(\(k\) => ogeler\.reduce\(kuyrugaEkle, k\)\);\s*void bosalt\(\);/);
  assert.match(ekran, /adet: -x\.adet, geriAlinan: x\.id/);
  // Eski satıra eklenen olay o satıra bağlanır (listenin başında yeni satır açmaz)
  assert.match(ekran, /if \(yeni && sira > 0\) setBaglar\(\(b\) => new Map\(b\)\.set\(yeni\.id, tur\.anahtar\)\);/);
  assert.match(ekran, /okutmaTurlari\(\s*satiraYerlestir\(son, baglar\)/);
  // Sayfanın kendisi değişmez: "Adedi düzelt" ve son okutmalar yerinde
  assert.match(ekran, /duzeltmeOgesi\(x, yeniAdet\)/);
  assert.match(ekran, /data-okutma-satiri=\{x\.barkod \?\? ""\}/);
});

test("ürün formunun kamera taslağı: aynı sayfa, iki dakikadan genç, tutarsız; okununca bir kez", () => {
  assert.equal(KAMERA_TASLAK_ANAHTARI, "asilpos.urun-formu.kamera-taslak");
  assert.equal(KAMERA_TASLAK_EN_ESKI_MS, 120_000);
  assert.notEqual(KAMERA_TASLAK_ANAHTARI, KAMERA_YENILE_ANAHTARI);
  const yol = "/panel/magaza/urunler/yeni";
  const ham = kameraTaslagiYaz(yol, 1_000, { ad: "Towel", barkod: EAN13, aktif: false });
  assert.deepEqual(JSON.parse(ham), { yol, an: 1_000, alanlar: { ad: "Towel", barkod: EAN13, aktif: false } });
  assert.deepEqual(kameraTaslagiOku(ham, yol, 1_000), { ad: "Towel", barkod: EAN13, aktif: false });
  assert.deepEqual(kameraTaslagiOku(ham, yol, 1_000 + 119_999), { ad: "Towel", barkod: EAN13, aktif: false });
  assert.equal(kameraTaslagiOku(ham, yol, 1_000 + 120_000), null, "iki dakika ve üstü eskidir");
  assert.equal(kameraTaslagiOku(ham, yol, 999), null, "saat geri gittiyse yok");
  assert.equal(kameraTaslagiOku(ham, "/panel/magaza/urunler/7", 1_500), null, "başka sayfanın taslağı");
  for (const bozuk of [null, "", "{", "null", "[]", "7", JSON.stringify({ yol }), JSON.stringify({ yol, an: "1000", alanlar: {} }), JSON.stringify({ yol, an: 1_000, alanlar: [] }), JSON.stringify({ yol, an: 1_000, alanlar: null })]) {
    assert.equal(kameraTaslagiOku(bozuk, yol, 1_500), null, String(bozuk));
  }
  // Tutarlar (fiyat, liste fiyatı, alış maliyeti) cihazda saklanmaz: yazılmaz, depoda olsa da okunmaz
  const tutarli = kameraTaslagiYaz(yol, 1_000, { ad: "Towel", fiyat: "1990", liste: "2490", alis: "900", listeFiyati: 2490, alisMaliyeti: 900 });
  assert.deepEqual(JSON.parse(tutarli).alanlar, { ad: "Towel" });
  const elle = JSON.stringify({ yol, an: 1_000, alanlar: { ad: "Towel", fiyat: "1990", alis: "900" } });
  assert.deepEqual(kameraTaslagiOku(elle, yol, 1_500), { ad: "Towel" });
});

test("tek seferlik ekranlar: Ürün bul, Ürünler araması ve ürün formu kamerayla; yanıt pencereye döner", () => {
  // Ürün bul: okutma aramanın sözünü döndürür (kamera penceresi "Aranıyor…" der; el terminalinin sesi yanıtla çalar)
  const bul = read("src/components/magaza/urun-bul-ekrani.tsx");
  assert.match(bul, /onOkut=\{\(o\) => okut\(o\.kod, o\.kaynak === "kamera"\)\}/);
  assert.match(bul, /kamera=\{okuyucu\}\s+kameraOtomatik\s+kameraGorunumu=\{\{ kip: "tek" \}\}/);
  // Kameranın okuyamadığı kod (sağlaması tutmayan EAN) stok kodu diye aranmaz
  assert.match(bul, /onHata=\{\(h\) => \(h\.kaynak !== "kamera" && h\.kod\.trim\(\) \? okut\(h\.kod\) : undefined\)\}/);
  assert.match(bul, /return \{ tur: "kabul", ad: r\.kart\.urun\.ad \};/);
  assert.match(bul, /const urunEkle = \{ ad: m\.urunEkle, onSec: \(\) => router\.push\(yeniUrunYolu\(kod\)\) \};/);
  assert.match(bul, /\.\.\.\(katalogYonet \? \{ eylemler: \[urunEkle\] \} : \{\}\)/, "Ürün ekle yalnız kataloğu yönetene");
  assert.match(bul, /return \{ tur: "ret", metin: m\.bulHatasi \};/, "bağlantı hatası");
  assert.match(bul, /scrollIntoView\(\{ block: "nearest" \}\)/, "kameranın bulduğu kart görünür alanda");
  // Ürünler: kamera düğmesi arama kutusuyla Ara arasında, yalnız okuyucu etkinken; bulunmazsa "Listede ara"
  const arama = read("src/components/magaza/urun-arama.tsx");
  assert.match(arama, /\{okuyucu \? <KameraDugmesi dil=\{dil\} tekrarSustur=\{false\} onOkut=\{kameradan\} className="h-11 min-w-11" \/> : null\}\s*<Button type="submit"/);
  assert.match(arama, /return \{ tur: "ret", metin: r\.ok \? m\.bulunamadi : hataMetni\(r\.metin, dil\), eylemler: \[listedeAra\] \};/);
  // Pencere aramadan vazgeçtiyse (süre doldu, pencere kapandı) geç gelen yanıt ürünü açmaz
  assert.match(arama, /const kameradan = async \(o: Okutma, sinyal: AbortSignal\): Promise<OkutmaYaniti> => \{/);
  assert.match(arama, /if \(r\.ok && r\.id != null\) \{\s*if \(sinyal\.aborted\) return \{ tur: "ret", metin: bm\.kameraAramaHatasi \};\s*router\.push\(urunYolu\(r\.id\)\);\s*return \{ tur: "kabul" \};/);
  // Ürün formu: okutulan kod Barkod alanına (okuyucuyla aynı yol), kayıt yok; sayfa yenilenecekse önce sorulur, yazılanlar saklanır
  const form = read("src/components/magaza/urun-formu.tsx");
  assert.match(form, /<KameraDugmesi dil=\{dil\} ad=\{bm\.kameraBarkodAlani\} tekrarSustur=\{false\} onOkut=\{kameradan\} onHata=\{okunamadi\} yenileme=\{\{ onay: true, once: taslagiSakla \}\} className="h-11 min-w-11" \/>/);
  assert.match(form, /useBarkodOkuyucu\(\{ etkin: okuyucu, onOkut: \(o\) => barkodaYaz\(o\.kod\), onHata: okunamadi, tekrarSustur: false \}\);/);
  assert.match(form, /const kameradan = \(o: Okutma\): OkutmaYaniti => \{\s*barkodaYaz\(o\.kod\);\s*return \{ tur: "kabul" \};/);
  const sakla = form.slice(form.indexOf("const taslagiSakla = () => {"), form.indexOf("\n  };", form.indexOf("const taslagiSakla = () => {")));
  assert.ok(sakla.includes("kameraTaslagiYaz(location.pathname, Date.now(), {"), "taslak sayfanın yoluyla");
  assert.doesNotMatch(sakla, /\b(?:fiyat|liste|alis)\b/, "tutarlar taslağa girmez");
  assert.match(form, /kameraTaslagiOku\(sessionStorage\.getItem\(KAMERA_TASLAK_ANAHTARI\), location\.pathname, Date\.now\(\)\);\s*sessionStorage\.removeItem\(KAMERA_TASLAK_ANAHTARI\);/, "okununca silinir");
});

test("okunamayan kod: ekranın katalogdan tanıdığı kod okutma sayılır (bozuk sağlama, stok kodu); öbürü okunamadı kalır", () => {
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  const alinan: string[] = [];
  const hatalar: string[] = [];
  const s = { onOkut: (o: { kod: string }) => void alinan.push(o.kod), onHata: (h: { kod: string }) => void hatalar.push(h.kod), taniyor: (kod: string) => kod === EAN13_BOZUK, ses: false };
  sonucuBildir(isleyici.isle(EAN13_BOZUK, "okuyucu", 0), s);
  assert.deepEqual([alinan, hatalar], [[EAN13_BOZUK], []]);
  const k = kameraSonucunuBildir(isleyici.isle(`]E0${EAN13_BOZUK}`, "kamera", 10), s);
  assert.deepEqual([k.tur, alinan.length, hatalar], ["okundu", 2, []]);
  const baska = `${EAN13_BOZUK.slice(0, 12)}${(Number(EAN13_BOZUK[12]) + 1) % 10}`;
  const sonuc = isleyici.isle(baska === EAN13 ? `${EAN13_BOZUK.slice(0, 12)}${(Number(EAN13_BOZUK[12]) + 2) % 10}` : baska, "elle", 20);
  sonucuBildir(sonuc, s);
  assert.equal(sonuc.tur, "okunamadi");
  assert.deepEqual([alinan.length, hatalar.length], [2, 1]);
  // Tanıma verilmeyen ekran eskisi gibi
  sonucuBildir(isleyici.isle(EAN13_BOZUK, "okuyucu", 30), { onOkut: s.onOkut, onHata: s.onHata, ses: false });
  assert.deepEqual([alinan.length, hatalar.length], [2, 2]);
  // Sayım ekranı iki yolda da (okuyucu, okutma kutusu) tanır ve nedeni yazar
  const ekran = read("src/components/magaza/sayim-ekrani.tsx");
  assert.match(ekran, /useBarkodOkuyucu\(\{[^}]*onHata: okunamadi, taniyor/);
  assert.match(ekran, /<OkunamayanKod\.Provider value=\{okunamayan\}>\s*<OkutmaKutusu /);
  assert.match(ekran, /okunamadiMetni\(h\.neden, dil\)/);
});

test("el terminali ve okuyucu: yanıtsız kalan arama süre dolunca pes ton çalar; geç gelen yanıtın sesi çalmaz", async (t) => {
  const titresim = titresimDinle(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
  let coz: (d: null) => void = () => {};
  const oku = (z: number) => sonucuBildir(isleyici.isle(EAN13, "okuyucu", z), { onOkut: () => new Promise((c) => (coz = c)), ses: false });
  oku(0);
  t.mock.timers.tick(KAMERA_ARAMA_EN_UZUN_MS - 1);
  assert.deepEqual(titresim, []);
  t.mock.timers.tick(1);
  assert.deepEqual(titresim, [TITRESIM.hata]);
  coz(null);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(titresim, [TITRESIM.hata]);
  // Zamanında gelen yanıttan sonra süre ses çalmaz
  oku(1);
  coz(null);
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(KAMERA_ARAMA_EN_UZUN_MS);
  assert.deepEqual(titresim, [TITRESIM.hata, TITRESIM.basari]);
});

test("el terminali ve okuyucu: ses ekranın yanıtından sonra; bilinmeyen barkod pes ton, sunucuda aranan ürün yanıt gelince", async () => {
  const titresim: unknown[] = [];
  const eski = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { vibrate: (x: unknown) => titresim.push(x) > 0 }, configurable: true });
  try {
    const isleyici = new OkutmaIsleyici({ tekrarSustur: false });
    const oku = (onOkut: Parameters<typeof sonucuBildir>[1]["onOkut"], ek: Partial<Parameters<typeof sonucuBildir>[1]> = {}, kod = EAN13) => {
      titresim.length = 0;
      sonucuBildir(isleyici.isle(kod, "okuyucu", 0), { onOkut, ses: false, ...ek });
      return [...titresim];
    };
    const [basari, hata] = [[TITRESIM.basari], [TITRESIM.hata]];
    // Ekran önce karar verir, ses sonra çalar
    let sirada = -1;
    oku(() => void (sirada = titresim.length));
    assert.equal(sirada, 0, "ekran sesten önce");
    assert.deepEqual(oku(() => {}), basari, "yanıt vermeyen ekran bugünkü gibi");
    assert.deepEqual(oku(() => null), basari);
    assert.deepEqual(oku(() => ({ tur: "kabul", ad: "Tray" })), basari);
    assert.deepEqual(oku(() => ({ tur: "uyari", metin: "katalogda yok" })), hata, "sayıldı ama katalogda yok");
    assert.deepEqual(oku(() => "Metreyle satılıyor"), hata);
    // Söz: yanıt gelene kadar ses yok
    for (const [soz, beklenen] of [
      [() => Promise.resolve({ tur: "kabul" as const }), basari],
      [() => Promise.resolve({ tur: "ret" as const, metin: "yok" }), hata],
      [() => Promise.reject(new Error("ağ")), hata],
    ] as const) {
      assert.deepEqual(oku(soz), [], "yanıt beklenirken ses yok");
      await new Promise((r) => setTimeout(r, 1));
      assert.deepEqual(titresim, beklenen);
    }
    // Okutma yazmayan ekranda pes ton beklemeden, bir kez
    assert.deepEqual(oku(() => Promise.resolve({ tur: "ret" as const, metin: "önce bölüm" }), { almaz: () => true }), hata);
    await new Promise((r) => setTimeout(r, 1));
    assert.deepEqual(titresim, hata, "ikinci ses yok");
    // Okunamayan kod: ekran stok kodu diye bulduysa başarı, yanıt vermediyse pes ton
    assert.deepEqual(oku(() => {}, { onHata: () => {} }, EAN13_BOZUK), hata);
    assert.deepEqual(oku(() => {}, {}, EAN13_BOZUK), hata);
    assert.deepEqual(oku(() => {}, { onHata: () => Promise.resolve({ tur: "kabul" as const }) }, EAN13_BOZUK), []);
    await new Promise((r) => setTimeout(r, 1));
    assert.deepEqual(titresim, basari, "stok koduyla bulundu");
  } finally {
    if (eski) Object.defineProperty(globalThis, "navigator", eski);
  }
  // Ürünü sunucuda arayan ekranlar yanıtını okuyucuya da verir
  const [bul, arama, arasi, duzelt] = ["urun-bul-ekrani", "urun-arama", "bolumler-arasi", "barkod-duzelt-penceresi"].map((x) => read(`src/components/magaza/${x}.tsx`));
  for (const kaynak of [bul, arama, arasi, duzelt]) assert.doesNotMatch(kaynak, /void (?:okut|ara)\([oh]\.kod\)/);
  assert.doesNotMatch(arasi, /okutmaGeriBildirimi/, "sonradan ayrı ses yok");
});

test("kamera penceresinde deponun bölümü: yalnız ekran verince çizilir; liste açıkken okutma durur, kapanınca sürer", () => {
  const kamera = read("src/components/barkod/kamera-okutma.tsx");
  // Verilmeyen ekranda (kafe, Ürün bul, okutmasız kutular) düğme ve liste yok
  assert.match(kamera, /\{gorunum\?\.secim \? \(\s*<button/);
  assert.match(kamera, /\{secimAcik && gorunum\?\.secim \? \(/);
  assert.match(kamera, /bekleme\.current = [^;]*yeni\.secim;/);
  assert.match(kamera, /const secimiAc = \(\) => \{\s*setSecimAcik\(true\);\s*bekletmeyiDegistir\(\{ secim: true \}\);/);
  assert.match(kamera, /const secimiKapat = \(\) => \{\s*setSecimAcik\(false\);\s*bekletmeyiDegistir\(\{ secim: false \}\);/);
  const ekran = read("src/components/magaza/sayim-ekrani.tsx");
  assert.match(ekran, /\.\.\.\(bolumVar \|\| oneriler\s*\? \{\s*secim: \{/, "bölümü olmayan belgede alan yok; açık sayımda oradan bölüm açılır");
});
