/**
 * Sayımda raf notu kutusunun saf kuralları (docs/MAGAZA-STOK.md › Raf notları): uzun aradan sonra kutunun boş açılması ve kutunun
 * altındaki raf düğmeleri. Çizen sayim-ekrani.tsx; kutunun metni, son okutmanın anı ve son raflar telefonda durur.
 *
 * Saf: DOM'a, Next'e ve veritabanına bağlı değil.
 */

import { rafAnahtari, rafYaz } from "./raf-yeri";

/** Bu telefonun o sayımdaki son okutmasından bu kadar sonra açılan ekranda kutu boştur: başka rafa eski not yazılmasın */
export const RAF_NOTU_ARASI_MS = 30 * 60_000;
/** Kutunun altındaki düğme sayısı; telefonda saklanan raf da bu kadar */
export const RAF_DUGMESI_EN_COK = 4;

/**
 * Ekran açılırken kutunun metni ve boşaltıldıysa eski metin (ilk düğme olur). Son okutmanın anı bilinmiyorsa (`null`) ya da telefonun
 * saati geri alındıysa metin durur
 */
export function rafKutusuAcilisi(g: { metin: string; sonOkutma: number | null; simdi: number }): { kutu: string; eski: string | null } {
  if (g.sonOkutma === null || !g.metin.trim() || g.simdi - g.sonOkutma <= RAF_NOTU_ARASI_MS) return { kutu: g.metin, eski: null };
  return { kutu: "", eski: rafYaz(g.metin) };
}

/** Düğmeler: verilen sırada, aynı rafın (R1, r 1) ilk yazımı, en çok dört */
export function rafDugmeleri(raflar: readonly (string | null)[]): string[] {
  const m = new Map<string, string>();
  for (const x of raflar) {
    const anahtar = rafAnahtari(x);
    if (x !== null && anahtar !== null && !m.has(anahtar)) m.set(anahtar, rafYaz(x));
  }
  return [...m.values()].slice(0, RAF_DUGMESI_EN_COK);
}

/** Okutulan raf düğmelerde varsa düğmelerin yeri değişmez (parmağın altında kaymasın), yoksa başa gelir */
export function rafDugmesiEkle(dugmeler: readonly string[], raf: string): readonly string[] {
  return dugmeler.some((x) => rafAnahtari(x) === rafAnahtari(raf)) ? dugmeler : rafDugmeleri([raf, ...dugmeler]);
}
