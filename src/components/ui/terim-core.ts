/**
 * Terim açıklama balonunun yerleşimi (saf; src/components/ui/terim.tsx kullanır, tests/terimler.test.ts sınar).
 * Balon sözcüğün üstüne ortalanır; üstte yer yoksa alta açılır; dar ekranda kenarlardan taşmaz.
 */

/** Balonun genişliği (px; `w-64` = 16rem) ve ekran kenarından en az bırakılan boşluk (px) */
export const BALON_GENISLIK_PX = 256;
export const KENAR_PX = 12;
/** Sözcüğün üstünde bu kadar yer yoksa balon altına açılır (px; iki üç satırlık açıklama + boşluk) */
export const UST_YER_PX = 140;
/** Sözcük ile balon arası (px) */
export const ARA_PX = 8;

export interface BalonKonumu {
  /** Balonun yatay ortası (sol kenar = x − genişlik / 2; `-translate-x-1/2`) */
  x: number;
  /** Balonun üst kenarı (altta) ya da alt kenarı (üstte; `-translate-y-full`) */
  y: number;
  below: boolean;
}

/**
 * `r`: sözcüğün ekrandaki kutusu (ilk satır parçası). Balonun yarı genişliği en çok 16rem'in yarısı, dar ekranda ekranın %40'ı
 * (CSS `max-w-[80vw]`); merkez, balon ekran kenarından en az 12 px içeride kalacak biçimde kıstırılır.
 */
export function balonKonumu(r: { left: number; top: number; width: number; bottom: number }, viewportWidth: number): BalonKonumu {
  const below = r.top < UST_YER_PX;
  const half = Math.min(BALON_GENISLIK_PX / 2, viewportWidth * 0.4) + KENAR_PX;
  const center = r.left + r.width / 2;
  return { x: Math.min(Math.max(center, half), viewportWidth - half), y: below ? r.bottom + ARA_PX : r.top - ARA_PX, below };
}
