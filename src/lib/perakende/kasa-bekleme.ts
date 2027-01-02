/**
 * Kasanın işini bekleyen belgenin sayfası: sorunun sıklığı ve yeniden çizme kararı (src/components/magaza/kasayi-bekle.tsx).
 * Saf: tarayıcıya ve veritabanına bağlı değil.
 */

import type { BirlikteSayan } from "./birlikte-sayim";

/** Kasanın belgeyi alması olağanda birkaç saniye; bu kadar sürdüyse süre notu değişir */
export const KASA_UZADI_MS = 2 * 60_000;

/** Belgenin kasadan haber beklediği durumlar (sayımda fark ve uygulama, öbür belgede uygulama) */
export const KASAYI_BEKLEYEN_DURUMLAR: readonly string[] = ["kasada", "onaylandi"];

/** Bu kadar beklemişse kasa kapalı ya da çevrimdışı olabilir: sayfa öyle yazar (sayim-onay.ts › kasaBeklemesi) */
export const KASA_GECIKME_MS = 30 * 60_000;
/** Ekrana bu kadar dokunulmadıysa sorulmaz: gecikme notu yazıldıktan sonra, açık unutulan ekran veritabanını uyanık tutmasın */
export const BEKLEME_BIRAKIR_MS = KASA_GECIKME_MS + 5 * 60_000;

/**
 * Sıradaki sorunun beklemesi: ilk dakika 1,5 sn, beş dakikaya kadar 3 sn, yarım saate kadar 10 sn, sonra 30 sn; hatada iki katına.
 * `duran`: sayfa açılalı ya da ekrana son dokunulalı beri; çok durduysa null (ekrana dönünce ya da dokununca yeniden başlar)
 */
export function beklemeAdimi(gecen: number, hata = 0, duran = 0): number | null {
  if (duran > BEKLEME_BIRAKIR_MS) return null;
  const temel = gecen < 60_000 ? 1_500 : gecen < 5 * 60_000 ? 3_000 : gecen < 30 * 60_000 ? 10_000 : 30_000;
  return Math.min(60_000, temel * 2 ** Math.min(Math.max(0, hata), 5));
}

/** Sayfa açılalı geçen süreye göre süre notunun kaçıncı hali (sunucuda yazılır): artınca sayfa bir kez yeniden çizilir */
export const notAdimi = (gecen: number): number => (gecen > KASA_GECIKME_MS ? 2 : gecen > KASA_UZADI_MS ? 1 : 0);

export interface BelgeDurumYaniti {
  durum: string;
  surum: number;
  /** Kasanın son "bekliyor" bildiriminin anı */
  kasaDurum: string | null;
  /** Okutma ekranının sorusunda: şu an okutan öbür cihazlar (src/lib/perakende/birlikte-sayim.ts) */
  sayanlar?: BirlikteSayan[];
}

/** Sunucudaki belge ekrandakinden farklı mı. `kasaAn` verilmediyse (sayanın sayfası nedeni yazmaz) yalnız durum ve sürüm */
export function yenidenCizilmeli(ekran: { durum: string; surum: number; kasaAn?: string | null }, r: BelgeDurumYaniti): boolean {
  return r.durum !== ekran.durum || r.surum !== ekran.surum || (ekran.kasaAn !== undefined && (r.kasaDurum ?? null) !== ekran.kasaAn);
}
