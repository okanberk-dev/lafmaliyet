/**
 * Ürün formunun kamera taslağı (telefonla okutma; docs/BARKOD.md › Kamerayla okutma). Tarayıcının kendi barkod algılayıcısı
 * olmayan telefonda (iPhone Safari) forma panelin başka bir yerinden gelindiyse kamera için sayfa bir kez yenilenir
 * (kamera-okutma.tsx); pencere önce sorar, form yazılanları sekmenin oturum deposuna bırakır, yenilenen sayfa onları bir
 * kez geri alır. Yalnız aynı sayfanın ve KAMERA_TASLAK_EN_ESKI_MS'den genç taslağı okunur. Tutarlar (fiyat, liste fiyatı,
 * alış maliyeti) cihazda saklanmaz: yazılmaz, depoda bulunsa da okunmaz; kullanıcı onları yeniden yazar.
 *
 * Saf: depoya form erişir (sessionStorage), burada yalnız biçim ve kurallar.
 */

/** Oturum deposundaki anahtar (değeri: `{ yol, an, alanlar }` JSON) */
export const KAMERA_TASLAK_ANAHTARI = "asilpos.urun-formu.kamera-taslak";

/** Taslağın geçerli kaldığı süre (ms): yenileme bundan uzun sürdüyse taslak yok sayılır */
export const KAMERA_TASLAK_EN_ESKI_MS = 120_000;

/** Taslağa hiç girmeyen alanlar: tutarlar (formun alan adlarıyla ve katalogdaki adlarıyla) */
const TUTARLAR: ReadonlySet<string> = new Set(["fiyat", "liste", "alis", "listeFiyati", "alisMaliyeti"]);

function tutarsiz(alanlar: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(alanlar).filter(([k]) => !TUTARLAR.has(k)));
}

/** Depoya yazılacak taslak: sayfanın yolu, an (ms) ve tutarlar dışındaki alanlar */
export function kameraTaslagiYaz(yol: string, an: number, alanlar: Record<string, unknown>): string {
  return JSON.stringify({ yol, an, alanlar: tutarsiz(alanlar) });
}

/** Depodaki taslağın alanları: aynı sayfanın ve süresi dolmamış taslağı; yoksa, başka sayfanınsa ya da bozuksa null */
export function kameraTaslagiOku(ham: string | null, yol: string, simdi: number): Record<string, unknown> | null {
  if (!ham) return null;
  let t: unknown;
  try {
    t = JSON.parse(ham);
  } catch {
    return null;
  }
  if (!t || typeof t !== "object" || Array.isArray(t)) return null;
  const { yol: tYol, an, alanlar } = t as { yol?: unknown; an?: unknown; alanlar?: unknown };
  if (tYol !== yol || typeof an !== "number" || !alanlar || typeof alanlar !== "object" || Array.isArray(alanlar)) return null;
  const yas = simdi - an;
  if (!(yas >= 0 && yas < KAMERA_TASLAK_EN_ESKI_MS)) return null;
  return tutarsiz(alanlar as Record<string, unknown>);
}
