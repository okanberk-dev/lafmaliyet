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
 *   `]C0` Code 128: 13 haneli sayı da olsa EAN sanılmaz).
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

import { TEKRAR_SUSTURMA_MS, type IslemSonucu } from "./okutma";

/** Kameranın aradığı biçimler (BarcodeDetector adlarıyla): KP-47a'nın bildikleri */
export const KAMERA_BICIMLERI = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] as const;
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

/** Yeniden yüklemeden sonra kameranın kendiliğinden açılması için oturum deposundaki anahtar (kamera-anahtar.ts) */
export { KAMERA_YENILE_ANAHTARI } from "./kamera-anahtar";

export type KameraAlgilayici = "yerel" | "dolgu";

/**
 * Kameranın bulduğu kodun pencereye dönen sonucu: işleyicinin sonucu (okundu, okunamadı, susturuldu) ya da ekranın reti.
 * `reddedildi`: kod okundu ama ekran kabul etmedi (ör. sayımda metreyle satılan ürün, okutmaya kapanmış belge); pencere
 * ekranın cümlesini uyarı olarak gösterir, başarı sesi yerine hata sesi çalar (ret ekranda pencerenin arkasında kalırdı)
 */
export type KameraSonucu = IslemSonucu | { tur: "reddedildi"; kod: string; metin: string };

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
 * sağlamayı denetler; 8, 12, 13 hane dışı "geçersiz"), Code 128 `]C0` (denetimsiz, olduğu gibi). Başka biçim (aramadık
 * ama yerel algılayıcı verebilir) kimliksiz: metinden tanınır
 */
export function kameraHami(bicim: string, metin: string): string {
  const kod = metin.trim();
  if (bicim === "ean_13" || bicim === "ean_8" || bicim === "upc_a" || bicim === "upc_e") return `]E0${kod}`;
  if (bicim === "code_128") return `]C0${kod}`;
  return kod;
}

/**
 * Aynı kodun görüş alanındaki susturması. `gor(kodlar, zaman)` taranan bir karede görülen kodları alır (kod yoksa boş
 * liste: o kare de sayılır), yeni sayılacakları döndürür: görüş alanına ilk kez giren ya da son görülüşünden bu yana hem
 * `susturmaMs` geçmiş hem art arda en az `kacisKare` taranan karede görünmemiş kod. Görülen her kodun son görülüşü
 * yenilenir (kod karede kaldıkça sayılmaz; birkaç karede görülmese de, ör. bulanık kare, yeniden sayılmaz; kareler
 * seyrek gelen yavaş cihazda da)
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

  gor(kodlar: readonly string[], zaman: number): string[] {
    this.kare += 1;
    const yeni: string[] = [];
    for (const kod of new Set(kodlar)) {
      const son = this.sonGorulus.get(kod);
      if (son === undefined || this.ayrildi(son, zaman)) yeni.push(kod);
      this.sonGorulus.set(kod, { zaman, kare: this.kare });
    }
    // Ayrılanlar unutulur (bellek büyümesin)
    for (const [kod, son] of this.sonGorulus) if (this.ayrildi(son, zaman)) this.sonGorulus.delete(kod);
    return yeni;
  }

  /** Hafızayı siler (pencere yeniden açıldı) */
  unut(): void {
    this.sonGorulus.clear();
  }
}

/** Bir algılama `sureMs` sürdüyse sonrakine kadar beklenecek süre (ms): en az KAMERA_ARALIK_MS'yi doldurur, yavaşsa uzar */
export function sonrakiBekleme(sureMs: number): number {
  const s = Number.isFinite(sureMs) && sureMs > 0 ? sureMs : 0;
  return Math.min(KAMERA_EN_UZUN_ARALIK_MS, Math.max(KAMERA_ARALIK_MS - s, s));
}

/** Kameranın açılamama nedeni (kullanıcıya şubenin dilinde sade cümle; metin.ts) */
export type KameraHatasi = "izin" | "yok" | "guvensiz" | "mesgul" | "desteklenmiyor" | "yuklenemedi" | "acilmadi";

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
