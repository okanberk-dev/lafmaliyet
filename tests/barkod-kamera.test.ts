// Kamerayla barkod okutma (KP-47b; docs/BARKOD.md › Kamerayla okutma): algılayıcı seçimi, yeniden yükleme kararı, simge
// kimliği ve sağlama, görüş alanındaki susturma, döngünün ölçüsü, hata nedenleri, iki dilli metinler ve panelden sunulan
// WebAssembly dosyası. Tarayıcıda gerçek deneme: scripts/barkod-kamera-e2e.ts (npm run barkod:kamera).
//
// Çalıştırma: npx tsx --test tests/barkod-kamera.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  algilayiciSec,
  KAMERA_ARALIK_MS,
  KAMERA_BICIMLERI,
  KAMERA_EN_UZUN_ARALIK_MS,
  KAMERA_KACIS_KARE,
  KAMERA_SUSTURMA_MS,
  kameraHami,
  kameraHatasi,
  kameraOnKosulu,
  KameraSusturma,
  kameraYolu,
  kareOlcusu,
  sonrakiBekleme,
  yerelBicimleri,
  type KameraHatasi,
} from "../src/lib/barkod/kamera";
import { kameraSonucunuBildir, TITRESIM } from "../src/components/barkod/geri-bildirim";
import { KAMERA_YENILE_ANAHTARI } from "../src/lib/barkod/kamera-anahtar";
import { BARKOD_METINLERI, barkodMetinleri, kameraHataMetni } from "../src/lib/barkod/metin";
import { OkutmaIsleyici, TEKRAR_SUSTURMA_MS } from "../src/lib/barkod/okutma";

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
  assert.deepEqual(yerelBicimleri(["qr_code", "upc_e", "ean_13", "code_128", "aztec"]), ["ean_13", "upc_e", "code_128"]);
  assert.deepEqual([...KAMERA_BICIMLERI], ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"], "KP-47a'nın bildikleri");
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
  const sonuc = (bicim: string, kod: string) => isleyici.isle(kameraHami(bicim, kod), "kamera", 0);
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
  const nedenler: KameraHatasi[] = ["izin", "yok", "guvensiz", "mesgul", "desteklenmiyor", "yuklenemedi", "acilmadi"];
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
  assert.match(kamera, /onCancel=\{\(e\) => \{\s*e\.preventDefault\(\);\s*kapat\(\);/, "Esc");
  // Aynı anda tek algılama
  assert.match(kamera, /if \(!canli \|\| !tespit \|\| mesgul \|\| document\.hidden \|\| !akis\.current\) return;/);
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
  // Yeniden yüklenen sayfada ses kilitli: kamera dokunuşla başlar
  assert.match(kamera, /useState<Durum>\(yenilendi \? "dokunus" : "hazirlaniyor"\)/);
  assert.match(kamera, /useEffect\(\(\) => \{\s*if \(dokunusBekleniyor\) return;/);
});
