/**
 * Okuyucu katmanının kullanıcıya görünen metinleri, şubenin diline göre (KP-47a; perakende ekranları şubenin `dil`iyle
 * konuşur, plan KP-48). Ekran okuyucusunun okuduğu ad ve yer tutucu dahil her metin iki dilde.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import type { SubeDili } from "../sube-tipi";

import type { KameraHatasi } from "./kamera";

export interface BarkodMetinleri {
  /** Okutma kutusunun erişilebilir adı */
  kutuAdi: string;
  /** Okutma kutusunun yer tutucusu */
  yerTutucu: string;
  /** Ekran klavyesini açan düğme (elle yazmak için) */
  klavyeAc: string;
  /** Ekran klavyesini kapatan düğme (okutmaya dön) */
  klavyeKapat: string;
  /** Sağlama hanesi tutmadı */
  saglamaHatasi: string;
  /** Okunan metin barkod olamaz */
  gecersizHata: string;
  /** Kamerayla okutma (KP-47b): okutma kutusunun yanındaki düğme ve pencerenin başlığı */
  kameraAc: string;
  /** Kamera penceresini kapatan düğme */
  kameraKapat: string;
  kameraAciliyor: string;
  /** Kamera açık, barkod aranıyor */
  kameraAriyor: string;
  /** Okunan kodun önündeki söz ("Okundu: 869…") */
  kameraOkundu: string;
  /** Sekme gizlenince kamera kapanır */
  kameraDuraklatildi: string;
  /** Belgenin güvenlik başlığı okuyucuya izin vermiyor: sayfa yeniden yükleniyor */
  kameraYenileniyor: string;
  /** Sayfa kamera için yenilendi: ses ve kamera bir dokunuşla açılır */
  kameraDokunun: string;
  /** Yenilenen sayfada kamerayı (ve sesi) başlatan düğme */
  kameraBaslat: string;
  kameraYeniden: string;
  kameraFenerAc: string;
  kameraFenerKapat: string;
  /** Kameranın görüntüsünün erişilebilir adı */
  kameraGoruntu: string;
  /** Kamera açılamadı: izin verilmedi */
  kameraHataIzin: string;
  /** Cihazda kamera yok */
  kameraHataYok: string;
  /** Güvenli olmayan (http) adres */
  kameraHataGuvensiz: string;
  /** Kamera başka uygulamada açık */
  kameraHataMesgul: string;
  /** Tarayıcı kamerayı ya da okumayı desteklemiyor */
  kameraHataDesteklenmiyor: string;
  /** Okuyucu (doldurucu) yüklenemedi */
  kameraHataYuklenemedi: string;
  /** Başka bir nedenle açılamadı */
  kameraHataAcilmadi: string;
}

export const BARKOD_METINLERI: Readonly<Record<SubeDili, BarkodMetinleri>> = {
  tr: {
    kutuAdi: "Barkod okut",
    yerTutucu: "Okutun ya da kodu yazıp Enter'a basın",
    klavyeAc: "Klavyeyle yaz",
    klavyeKapat: "Okutmaya dön",
    saglamaHatasi: "Barkod okunamadı, yeniden okutun",
    gecersizHata: "Bu bir barkod değil, yeniden okutun",
    kameraAc: "Kamerayla okut",
    kameraKapat: "Kapat",
    kameraAciliyor: "Kamera açılıyor…",
    kameraAriyor: "Barkodu çerçevenin içine tutun",
    kameraOkundu: "Okundu",
    kameraDuraklatildi: "Kamera duraklatıldı",
    kameraYenileniyor: "Sayfa yenileniyor, kamera birazdan açılır…",
    kameraDokunun: "Sayfa yenilendi. Kamerayı ve okutma sesini açmak için dokunun",
    kameraBaslat: "Kamerayı başlat",
    kameraYeniden: "Yeniden dene",
    kameraFenerAc: "Feneri aç",
    kameraFenerKapat: "Feneri kapat",
    kameraGoruntu: "Kameranın görüntüsü",
    kameraHataIzin: "Kameraya izin verilmedi. Tarayıcının site ayarlarından kameraya izin verin ya da okuyucuyla okutun",
    kameraHataYok: "Bu cihazda kamera bulunamadı. Okuyucuyla okutun ya da kodu yazın",
    kameraHataGuvensiz: "Kamera yalnız güvenli (https) adreste açılır",
    kameraHataMesgul: "Kamera başka bir uygulamada açık. O uygulamayı kapatıp yeniden deneyin",
    kameraHataDesteklenmiyor: "Bu tarayıcı kamerayla okutmayı desteklemiyor. Okuyucuyla okutun ya da kodu yazın",
    kameraHataYuklenemedi: "Kamera okuyucusu yüklenemedi. Bağlantıyı denetleyip yeniden deneyin",
    kameraHataAcilmadi: "Kamera açılamadı, yeniden deneyin",
  },
  en: {
    kutuAdi: "Scan barcode",
    yerTutucu: "Scan, or type the code and press Enter",
    klavyeAc: "Type with keyboard",
    klavyeKapat: "Back to scanning",
    saglamaHatasi: "Couldn't read the barcode. Scan it again",
    gecersizHata: "That isn't a barcode. Scan again",
    kameraAc: "Scan with camera",
    kameraKapat: "Close",
    kameraAciliyor: "Starting the camera…",
    kameraAriyor: "Hold the barcode inside the frame",
    kameraOkundu: "Scanned",
    kameraDuraklatildi: "Camera paused",
    kameraYenileniyor: "Reloading the page, the camera opens in a moment…",
    kameraDokunun: "The page was reloaded. Tap to start the camera and the scan sound",
    kameraBaslat: "Start camera",
    kameraYeniden: "Try again",
    kameraFenerAc: "Turn on the torch",
    kameraFenerKapat: "Turn off the torch",
    kameraGoruntu: "Camera view",
    kameraHataIzin: "Camera access was not allowed. Allow the camera in the browser's site settings, or use the scanner",
    kameraHataYok: "No camera was found on this device. Use the scanner or type the code",
    kameraHataGuvensiz: "The camera only opens on a secure (https) address",
    kameraHataMesgul: "The camera is open in another app. Close that app and try again",
    kameraHataDesteklenmiyor: "This browser can't scan with the camera. Use the scanner or type the code",
    kameraHataYuklenemedi: "The camera scanner couldn't load. Check the connection and try again",
    kameraHataAcilmadi: "The camera couldn't start. Try again",
  },
};

/** Dilin metinleri; tanınmayan dil Türkçe */
export function barkodMetinleri(dil: string | null | undefined): BarkodMetinleri {
  return dil === "en" ? BARKOD_METINLERI.en : BARKOD_METINLERI.tr;
}

/** Kameranın açılamama nedeninin metni (kamera.ts › KameraHatasi) */
export function kameraHataMetni(neden: KameraHatasi, dil: string | null | undefined): string {
  const m = barkodMetinleri(dil);
  const tablo: Record<KameraHatasi, string> = {
    izin: m.kameraHataIzin,
    yok: m.kameraHataYok,
    guvensiz: m.kameraHataGuvensiz,
    mesgul: m.kameraHataMesgul,
    desteklenmiyor: m.kameraHataDesteklenmiyor,
    yuklenemedi: m.kameraHataYuklenemedi,
    acilmadi: m.kameraHataAcilmadi,
  };
  return tablo[neden];
}

/** Okunamayan okutmanın metni */
export function okunamadiMetni(neden: "saglama" | "gecersiz", dil: string | null | undefined): string {
  const m = barkodMetinleri(dil);
  return neden === "saglama" ? m.saglamaHatasi : m.gecersizHata;
}
