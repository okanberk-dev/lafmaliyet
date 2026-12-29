/**
 * Kamerayla okutmanın saf kuralları (KP-47b; docs/BARKOD.md › Kamerayla okutma). Telefonun arka kamerası açılır, görüntüde
 * barkod aranır; bulunan kod klavye gibi okuyucunun okutmasıyla aynı yoldan (okutma.ts: biçim, sağlama, susturma) ekrana
 * verilir. Burada yalnız kameraya özgü kararlar var:
 *
 * - Algılayıcı: tarayıcının kendi `BarcodeDetector`'ı EAN-13'ü tanıyorsa o; yoksa (iPhone Safari, masaüstü Linux ve
 *   Windows Chrome) çoklu doldurucu (WebAssembly, panelin kendi kökeninden). WebAssembly'nin derlenmesi içerik güvenliği
 *   politikasında `'wasm-unsafe-eval'` ister ve bu izin yalnız kamerayı açabilen mağaza sayfalarının başlığında var
 *   (src/lib/csp.ts › WASM_YOLLARI). Başlık belgeyle gelir: sayfaya panelin başka bir yerinden geçilmişse (Next'in
 *   yumuşak geçişi) belgenin başlığında izin yoktur; o zaman sayfa yeniden yüklenir, kamera kendiliğinden açılır.
 * - Ham metin: algılayıcı simgeyi söyler; kod AIM simge kimliğiyle işleyiciye verilir (`]E0` EAN/UPC: sağlama denetlenir,
 *   `]C0` Code 128: 13 haneli sayı da olsa EAN sanılmaz). ITF (koli kodu) yalnız sağlaması tutan 14 haneyse verilir; ITF'nin
 *   başlangıç ve bitiş çizgileri zayıftır, yarım okuma sessizce atlanır. Koli kodu adede çevrilmez: ambalaj hanesi 0 ise
 *   barkodun denkleri onu 13 haneli ürün barkoduna bağlar, değilse başka bir GTIN'dir.
 * - Okuma bandı: yalnız ekrandaki parlak çerçevenin (bant) içindeki barkod okunur; çerçevenin videodaki karşılığı kesilip
 *   algılayıcıya verilir (`bantKirpimi`), karede birden çok kod varsa ortaya en yakını (`bantSecimi`). Yandaki raf etiketi
 *   sayılmaz.
 * - Fener, yakınlaştırma ve sürekli odak tek kısıt kümesinde gönderilir (`izKisitlari`): sonraki applyConstraints öncekinin
 *   yerini alır.
 * - Aynı kod: kamera aynı kodu her karede görür. Kod görüş alanında kaldıkça bir kez sayılır; çıkıp TEKRAR_SUSTURMA_MS
 *   (okuyucunun susturma süresi) boyunca ve art arda en az KAMERA_KACIS_KARE taranan karede görünmezse yeniden sayılır
 *   (sayımda art arda okutma: ürünü çek, yenisini göster). Kare koşulu yavaş cihaz için: orada kareler seyrek gelir
 *   (algılama 400 ms sürerse 800 ms'de bir), tek bulanık kare 1,5 saniyelik boşluk açmaya yeter. Okuyucunun kendi
 *   susturması (`tekrarSustur`) bunun üstüne yine uygulanır.
 * - Döngü ölçülü: aynı anda tek algılama, iki algılama arası en az KAMERA_ARALIK_MS (saniyede en çok ~10 kare); algılama
 *   uzun sürerse (yavaş telefon) ara uzar, telefon ısınmaz.
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-kamera.test.ts doğrudan çalıştırır.
 */

import { gs1Tutar } from "./bicim";
import { TEKRAR_SUSTURMA_MS, type Okutma, type OkutmaHatasi } from "./okutma";
import type { OkutmaEylemi } from "./yanit";

/**
 * Kameranın aradığı biçimler (BarcodeDetector adlarıyla): KP-47a'nın bildikleri ve ITF (koli kodu; iki algılayıcıda ortak
 * ad `itf`). Yerel algılayıcısı ITF tanımayan telefon onu aramaz (`yerelBicimleri`)
 */
export const KAMERA_BICIMLERI = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "itf"] as const;
export type KameraBicimi = (typeof KAMERA_BICIMLERI)[number];

/** İki algılamanın başlangıçları arası en kısa süre (ms): saniyede en çok ~10 kare */
export const KAMERA_ARALIK_MS = 100;
/** İki algılama arası en uzun bekleme (ms): çok yavaş cihazda da saniyede en az ~2 deneme */
export const KAMERA_EN_UZUN_ARALIK_MS = 500;
/** Doldurucuya verilen karenin uzun kenarı (px): EAN-13 karenin üçte biri kadarsa modül başına ~3 px */
export const KAMERA_KARE_UZUN_KENAR = 960;
/** Aynı kod görüş alanından bu kadar süre çıkmadıkça yeniden sayılmaz (ms) */
export const KAMERA_SUSTURMA_MS = TEKRAR_SUSTURMA_MS;
/** Aynı kod art arda en az bu kadar taranan karede görünmedikçe de yeniden sayılmaz (yavaş cihazda bulanık kare) */
export const KAMERA_KACIS_KARE = 3;
/** Kamera bu sürede görüntü vermezse açılamadı sayılır (ms) */
export const KAMERA_ACILIS_MS = 10_000;
/** Bu kadar süre okutma ve dokunuş olmazsa kamera kapanır, ekran yeniden kararabilir (ms) */
export const KAMERA_BOSTA_MS = 180_000;
/** Okutmadan sonra çerçevenin rengi bu kadar süre sonucu gösterir (ms) */
export const KAMERA_PARLAMA_MS = 250;
/** Yerel algılayıcıya verilen karenin uzun kenarı (px) */
export const KAMERA_YEREL_UZUN_KENAR = 1280;

/**
 * İlk yükte gereken sabitler (kamera-anahtar.ts): yeniden yüklemenin ve cihaz seçeneğinin depo anahtarları, ekranın
 * aramasının en uzun süresi
 */
export { KAMERA_ARAMA_EN_UZUN_MS, KAMERA_TERCIH_ANAHTARI, KAMERA_YENILE_ANAHTARI } from "./kamera-anahtar";

export type KameraAlgilayici = "yerel" | "dolgu";

/** Çoklu doldurucunun WebAssembly dosyası (public/barkod/; adı kurulu paketin sürümünden). Bağlantı yokken açılan okutma sayfası saklar */
export const KAMERA_WASM = "/barkod/zxing_reader-3.1.9.wasm";

/**
 * Kameranın bulduğu kodun pencereye dönen kesin sonucu: işleyicinin sonucu (okundu, okunamadı, susturuldu) ya da ekranın
 * yanıtı (yanit.ts). `okundu`: ekran kabul etti (sonuç satırında ürünün adı). `uyari`: yazıldı ama dikkat ister (ör.
 * katalogda olmayan barkod sayıldı). `reddedildi`: kod okundu ama ekran kabul etmedi ya da bulamadı (ör. sayımda metreyle
 * satılan ürün, okutmaya kapanmış belge, Ürün bul'da bilinmeyen kod); `eylemler` pencerede düğme olur. Uyarıda ve retde
 * başarı sesi yerine hata sesi çalar; ekranın kendi uyarısı tam ekran pencerenin arkasında kalırdı
 */
export type KameraKesinSonuc =
  | ({ tur: "okundu"; okutma: Okutma } & { ad?: string; ayrinti?: string })
  | { tur: "okunamadi"; hata: OkutmaHatasi }
  | { tur: "susturuldu"; kod: string }
  | { tur: "reddedildi"; kod: string; metin: string; eylemler?: readonly OkutmaEylemi[] }
  | { tur: "uyari"; kod: string; metin: string; ad?: string };

/**
 * Pencereye dönen sonuç: kesin ya da ekran ürünü ararken `bekliyor` (ses ve sonuç arama bitince). `vazgec`: pencere
 * kapandı, arama artık beklenmiyor; ekranın sinyali iptal edilir (geç gelen yanıt sayfayı değiştirmez), ses çalmaz,
 * `sonuc` susturuldu olur
 */
export type KameraSonucu = KameraKesinSonuc | { tur: "bekliyor"; kod: string; sonuc: Promise<KameraKesinSonuc>; vazgec: () => void };

/**
 * Hangi algılayıcı: `yerelBicimler` tarayıcının kendi BarcodeDetector'ının desteklediği biçimler (yoksa null). Yerel
 * algılayıcı EAN-13'ü tanımıyorsa (bazı masaüstü sürümleri boş liste verir) doldurucu
 */
export function algilayiciSec(yerelBicimler: readonly string[] | null | undefined): KameraAlgilayici {
  return yerelBicimler?.includes("ean_13") ? "yerel" : "dolgu";
}

/** Yerel algılayıcıya verilecek biçimler: desteklediklerinden bizimkiler */
export function yerelBicimleri(yerelBicimler: readonly string[]): KameraBicimi[] {
  return KAMERA_BICIMLERI.filter((b) => yerelBicimler.includes(b));
}

/**
 * Kamerayı açmadan önce ne yapılacak: yerel algılayıcı varsa doğrudan; yoksa doldurucu, ama yalnız belgenin içerik
 * güvenliği politikası WebAssembly'ye izin veriyorsa (`belgedeWasmIzni`: belgenin ilk yüklendiği yol bir mağaza
 * kamera yolu). İzin yoksa sayfa yeniden yüklenir; yeniden yüklemeden sonra (`yenilendi`) bir daha yüklenmez (döngü
 * olmasın), doldurucu denenir
 */
export function kameraYolu(o: { algilayici: KameraAlgilayici; belgedeWasmIzni: boolean; yenilendi: boolean }): "yerel" | "dolgu" | "yenile" {
  if (o.algilayici === "yerel") return "yerel";
  return o.belgedeWasmIzni || o.yenilendi ? "dolgu" : "yenile";
}

/**
 * Algılayıcının bulduğu kodun işleyiciye verilecek ham metni. Simge AIM kimliğiyle söylenir: EAN/UPC `]E0` (bicim.ts
 * sağlamayı denetler; 8, 12, 13 hane dışı "geçersiz"), Code 128 `]C0` (denetimsiz, olduğu gibi). ITF (doldurucunun
 * `itf_14` adı da) yalnız sağlaması tutan tam 14 haneyse kimliksiz verilir (bicim.ts onu `diger` sayar), değilse null:
 * döngü sessizce atlar (yarım okuma ses çıkarmaz). Başka biçim (aramadık ama yerel algılayıcı verebilir) kimliksiz:
 * metinden tanınır
 */
export function kameraHami(bicim: string, metin: string): string | null {
  const kod = metin.trim();
  if (bicim === "ean_13" || bicim === "ean_8" || bicim === "upc_a" || bicim === "upc_e") return `]E0${kod}`;
  if (bicim === "code_128") return `]C0${kod}`;
  if (bicim === "itf" || bicim === "itf_14") return /^\d{14}$/.test(kod) && gs1Tutar(kod) ? kod : null;
  return kod;
}

/** Dikdörtgen (px) */
export interface Dikdortgen {
  x: number;
  y: number;
  genislik: number;
  yukseklik: number;
}

/** Okuma bandı, kameranın kutusunun oranı olarak (pencerenin çerçevesi de aynı sayılarla çizilir) */
export const KAMERA_BANT = { genislik: 0.86, yukseklik: 0.36 } as const;
/** Kesilirken bandın çevresine eklenen pay, bandın yüksekliğinin oranı olarak (eli titreyen için) */
export const KAMERA_BANT_PAYI = 0.12;

/**
 * Kutudaki bandın (CSS px, kutunun sol üstünden) videodaki karşılığı (video px). Video kutuyu `object-fit: cover` ve ortadan
 * doldurur: ölçek iki oranın büyüğü, taşan kısım iki yandan eşit kırpılır. Bant `pay` kadar (bandın yüksekliğinin oranı)
 * genişletilir, dışa yuvarlanır ve videonun içine kırpılır. Ölçü yoksa ya da bant görüntünün dışındaysa null (döngü bütün
 * kareye bakar)
 */
export function bantKirpimi(o: {
  kutu: { genislik: number; yukseklik: number };
  video: { genislik: number; yukseklik: number };
  bant: Dikdortgen;
  pay?: number;
}): Dikdortgen | null {
  const { kutu, video, bant } = o;
  const olculer = [kutu.genislik, kutu.yukseklik, video.genislik, video.yukseklik, bant.genislik, bant.yukseklik];
  if (!olculer.every((n) => Number.isFinite(n) && n > 0) || !Number.isFinite(bant.x) || !Number.isFinite(bant.y)) return null;
  const olcek = Math.max(kutu.genislik / video.genislik, kutu.yukseklik / video.yukseklik);
  const sol = (video.genislik - kutu.genislik / olcek) / 2;
  const ust = (video.yukseklik - kutu.yukseklik / olcek) / 2;
  const pay = Math.max(0, o.pay ?? KAMERA_BANT_PAYI) * bant.yukseklik;
  const kirp = (n: number, en: number) => Math.min(en, Math.max(0, n));
  const x = kirp(Math.floor((bant.x - pay) / olcek + sol), video.genislik);
  const y = kirp(Math.floor((bant.y - pay) / olcek + ust), video.yukseklik);
  const sag = kirp(Math.ceil((bant.x + bant.genislik + pay) / olcek + sol), video.genislik);
  const alt = kirp(Math.ceil((bant.y + bant.yukseklik + pay) / olcek + ust), video.yukseklik);
  if (sag <= x || alt <= y) return null;
  return { x, y, genislik: sag - x, yukseklik: alt - y };
}

/**
 * Karede birden çok kod: kesilen alanın ortasına en yakın olan (merkez algılayıcının kutusundan). Kutusu olmayan sonuç
 * yeri bilinen sonuçtan sonra gelir; hiçbirinin kutusu yoksa ilki. Sonuç yoksa null
 */
export function bantSecimi<T extends { merkez: { x: number; y: number } | null }>(bulunanlar: readonly T[], kirpim: { genislik: number; yukseklik: number }): T | null {
  const ox = kirpim.genislik / 2;
  const oy = kirpim.yukseklik / 2;
  let en: T | null = null;
  let uzaklik = Number.POSITIVE_INFINITY;
  for (const b of bulunanlar) {
    if (!b.merkez) continue;
    const d = (b.merkez.x - ox) ** 2 + (b.merkez.y - oy) ** 2;
    if (d < uzaklik) {
      en = b;
      uzaklik = d;
    }
  }
  return en ?? bulunanlar[0] ?? null;
}

/** Yakınlaştırma düğmesinin adımları: 1×, 2×, 3×'ten kameranın verebildikleri; ikiden azsa düğme yok (boş liste) */
export function yakinlikAdimlari(y: { min?: number; max?: number } | null | undefined): number[] {
  const min = y?.min ?? 1;
  const max = y?.max;
  if (typeof max !== "number" || !Number.isFinite(max) || !Number.isFinite(min)) return [];
  const adimlar = [1, 2, 3].filter((n) => n >= min && n <= max);
  return adimlar.length >= 2 ? adimlar : [];
}

/**
 * Kamera izinin bütün kısıtları tek kümede: sürekli odak, fener (kapalısı da gönderilir) ve yakınlık. Tanımsız olan
 * gönderilmez. Sonraki applyConstraints öncekinin yerini alır: üçü hep birlikte gönderilir, akış yeniden açılınca da
 */
export function izKisitlari(o: { odak?: boolean; fener?: boolean; yakinlik?: number | null }): MediaTrackConstraints {
  const kume: Record<string, unknown> = {};
  if (o.odak) kume.focusMode = "continuous";
  if (typeof o.fener === "boolean") kume.torch = o.fener;
  if (typeof o.yakinlik === "number" && Number.isFinite(o.yakinlik)) kume.zoom = o.yakinlik;
  return { advanced: [kume as MediaTrackConstraintSet] };
}

/**
 * Aynı kodun görüş alanındaki susturması. `gor(kodlar, zaman, karedekiler)` taranan bir karede sayılabilecek kodları alır
 * (kod yoksa boş liste: o kare de sayılır), yeni sayılacakları döndürür: görüş alanına ilk kez giren ya da son
 * görülüşünden bu yana hem `susturmaMs` geçmiş hem art arda en az `kacisKare` taranan karede görünmemiş kod. Görülen her
 * kodun son görülüşü yenilenir (kod karede kaldıkça sayılmaz; birkaç karede görülmese de, ör. bulanık kare, yeniden
 * sayılmaz; kareler seyrek gelen yavaş cihazda da).
 *
 * `karedekiler`: karede görülen ama bu karede sayılmayacak kodlar (bantta birden çok kod varken ortaya en yakın olmayan).
 * Daha önce sayılmış ve henüz ayrılmamışsa son görülüşü yenilenir, susturması sürer; yeni kod kaydedilmez (ortaya
 * geldiğinde ilk kez sayılır). Bantta iki etiket dururken el kayıp öbürü bir süre ortaya en yakın olsa da ilk etiket
 * yeniden sayılmaz
 */
export class KameraSusturma {
  readonly susturmaMs: number;
  readonly kacisKare: number;
  /** Taranan karelerin sırası */
  private kare = 0;
  private sonGorulus = new Map<string, { zaman: number; kare: number }>();

  constructor(susturmaMs: number = KAMERA_SUSTURMA_MS, kacisKare: number = KAMERA_KACIS_KARE) {
    this.susturmaMs = susturmaMs;
    this.kacisKare = kacisKare;
  }

  /** Kod ayrıldı sayılır mı: son görülüşünden bu yana süre doldu ve arada en az `kacisKare` taranan karede görünmedi */
  private ayrildi(son: { zaman: number; kare: number }, zaman: number): boolean {
    return zaman - son.zaman >= this.susturmaMs && this.kare - son.kare - 1 >= this.kacisKare;
  }

  gor(kodlar: readonly string[], zaman: number, karedekiler: readonly string[] = []): string[] {
    this.kare += 1;
    const yeni: string[] = [];
    for (const kod of new Set(kodlar)) {
      const son = this.sonGorulus.get(kod);
      if (son === undefined || this.ayrildi(son, zaman)) yeni.push(kod);
      this.sonGorulus.set(kod, { zaman, kare: this.kare });
    }
    // Karede duran ama sayılmayan kod: sayılmışsa ve ayrılmadıysa susturması sürer; yeni kod kaydedilmez
    for (const kod of karedekiler) {
      const son = this.sonGorulus.get(kod);
      if (son !== undefined && !this.ayrildi(son, zaman)) this.sonGorulus.set(kod, { zaman, kare: this.kare });
    }
    // Ayrılanlar unutulur (bellek büyümesin)
    for (const [kod, son] of this.sonGorulus) if (this.ayrildi(son, zaman)) this.sonGorulus.delete(kod);
    return yeni;
  }

  /**
   * Hafızayı siler: `kod` verilirse yalnız onu ("Yeniden okut": çerçevede duran etiket hemen yeniden okunur), verilmezse
   * hepsini (pencere yeniden açıldı)
   */
  unut(kod?: string): void {
    if (kod === undefined) this.sonGorulus.clear();
    else this.sonGorulus.delete(kod);
  }
}

/** Bir algılama `sureMs` sürdüyse sonrakine kadar beklenecek süre (ms): en az KAMERA_ARALIK_MS'yi doldurur, yavaşsa uzar */
export function sonrakiBekleme(sureMs: number): number {
  const s = Number.isFinite(sureMs) && sureMs > 0 ? sureMs : 0;
  return Math.min(KAMERA_EN_UZUN_ARALIK_MS, Math.max(KAMERA_ARALIK_MS - s, s));
}

/**
 * Kameranın açılamama ya da durma nedeni (kullanıcıya şubenin dilinde sade cümle; metin.ts). `durdu`: açık kamera kendiliğinden
 * kapandı (ör. telefon araması, başka uygulama kamerayı aldı); yeniden denenebilir
 */
export type KameraHatasi = "izin" | "yok" | "guvensiz" | "mesgul" | "desteklenmiyor" | "yuklenemedi" | "acilmadi" | "durdu";

/**
 * Kamera açılmadan önce tarayıcı uygun mu: güvenli bağlam (https ya da localhost) değilse `guvensiz`, kamera arayüzü
 * yoksa `desteklenmiyor`, uygunsa null
 */
export function kameraOnKosulu(o: { guvenli: boolean; medya: boolean }): KameraHatasi | null {
  if (!o.guvenli) return "guvensiz";
  if (!o.medya) return "desteklenmiyor";
  return null;
}

/** getUserMedia'nın hatası (DOMException adı) → neden */
export function kameraHatasi(ad: string | null | undefined): KameraHatasi {
  switch (ad) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "izin";
    case "SecurityError":
      return "guvensiz";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "yok";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "mesgul";
    case "NotSupportedError":
    case "TypeError":
      return "desteklenmiyor";
    default:
      return "acilmadi";
  }
}

/** Görüntünün doldurucuya verilecek ölçüsü: uzun kenar en çok KAMERA_KARE_UZUN_KENAR, oran korunur, küçük görüntü büyütülmez */
export function kareOlcusu(genislik: number, yukseklik: number, uzunKenar: number = KAMERA_KARE_UZUN_KENAR): { genislik: number; yukseklik: number } {
  if (genislik <= 0 || yukseklik <= 0) return { genislik: 0, yukseklik: 0 };
  const k = Math.min(1, uzunKenar / Math.max(genislik, yukseklik));
  return { genislik: Math.max(1, Math.round(genislik * k)), yukseklik: Math.max(1, Math.round(yukseklik * k)) };
}
