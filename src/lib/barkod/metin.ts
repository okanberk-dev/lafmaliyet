/**
 * Okuyucu katmanının kullanıcıya görünen metinleri, şubenin diline göre (KP-47a; perakende ekranları şubenin `dil`iyle
 * konuşur, plan KP-48). Ekran okuyucusunun okuduğu ad ve yer tutucu dahil her metin iki dilde.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import type { SubeDili } from "../sube-tipi";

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
}

export const BARKOD_METINLERI: Readonly<Record<SubeDili, BarkodMetinleri>> = {
  tr: {
    kutuAdi: "Barkod okut",
    yerTutucu: "Okutun ya da kodu yazıp Enter'a basın",
    klavyeAc: "Klavyeyle yaz",
    klavyeKapat: "Okutmaya dön",
    saglamaHatasi: "Barkod okunamadı, yeniden okutun",
    gecersizHata: "Bu bir barkod değil, yeniden okutun",
  },
  en: {
    kutuAdi: "Scan barcode",
    yerTutucu: "Scan, or type the code and press Enter",
    klavyeAc: "Type with keyboard",
    klavyeKapat: "Back to scanning",
    saglamaHatasi: "Couldn't read the barcode. Scan it again",
    gecersizHata: "That isn't a barcode. Scan again",
  },
};

/** Dilin metinleri; tanınmayan dil Türkçe */
export function barkodMetinleri(dil: string | null | undefined): BarkodMetinleri {
  return dil === "en" ? BARKOD_METINLERI.en : BARKOD_METINLERI.tr;
}

/** Okunamayan okutmanın metni */
export function okunamadiMetni(neden: "saglama" | "gecersiz", dil: string | null | undefined): string {
  const m = barkodMetinleri(dil);
  return neden === "saglama" ? m.saglamaHatasi : m.gecersizHata;
}
