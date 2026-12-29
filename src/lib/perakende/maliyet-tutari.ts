/**
 * Alış maliyetiyle para değerinin ortak kuralı (KP-56 S5: yalnız yönetici görür). Stok özeti'nin stoğun değeri (KP-24a,
 * src/lib/perakende/stok-ozeti.ts) ve sayım onayının farkın değeri (KP-24b, src/lib/perakende/sayim-onay.ts) aynı kuralla
 * hesaplanır:
 *
 * - Maliyet alt birimdedir (kuruş, sent; ALT_BIRIM). Boş (null) ya da sonlu olmayan maliyet "girilmemiş"tir: değere katılmaz,
 *   ayrıca sayılır. 0 girilmiş maliyettir: tutarı 0.
 * - Satırın tutarı `Math.round(miktar × maliyet)`: satırda yuvarlanır, toplam yuvarlanmış satırların toplamıdır. Miktar Stok
 *   özeti'nde kesirli olabilir (kg gibi birimler); sayım belgesine yalnız adetli birim girer, farkı tam sayıdır. Çağıran
 *   miktarı artı verir (eksik de artı tutarla sayılır): yuvarlama iki yönde simetrik.
 *
 * - Farkın her yönü (eksik, fazla) ürün ve adetle de taşınır (DegerYonu): maliyeti olmayan ürün değere girmez ama yok
 *   sayılmaz, adedi yazılır. Yöndeki hiçbir ürünün maliyeti yoksa değer 0 değil, hesaplanamaz (degerBilinmez).
 *
 * Saf: veritabanına ve Next'e bağlı değil; istemci de içe aktarır.
 */

/** Alış maliyeti girilmiş mi (null ya da sonlu olmayan: girilmemiş; 0 girilmiş) */
export function maliyetGirilmis(maliyet: number | null | undefined): maliyet is number {
  return maliyet != null && Number.isFinite(maliyet);
}

/** `miktar × maliyet`, alt birimde, satırda yuvarlanmış */
export function maliyetTutari(miktar: number, maliyet: number): number {
  return Math.round(miktar * maliyet);
}

/** Farkın bir yönü (eksik ya da fazla): ürün sayısı ve adet; `maliyetsiz*` alış maliyeti girilmemiş, değere girmeyen pay */
export interface DegerYonu {
  urun: number;
  adet: number;
  maliyetsizUrun: number;
  maliyetsizAdet: number;
}

export const bosYon = (): DegerYonu => ({ urun: 0, adet: 0, maliyetsizUrun: 0, maliyetsizAdet: 0 });

/** Yöne bir ürün ekler; adet işaretsiz */
export function yoneEkle(yon: DegerYonu, fark: number, maliyetli: boolean): void {
  const adet = Math.abs(fark);
  yon.urun++;
  yon.adet += adet;
  if (maliyetli) return;
  yon.maliyetsizUrun++;
  yon.maliyetsizAdet += adet;
}

/** Yönde ürün var ama hiçbirinin alış maliyeti yok: değer 0 değil, hesaplanamaz */
export const degerBilinmez = (yon: DegerYonu): boolean => yon.urun > 0 && yon.maliyetsizUrun === yon.urun;

/** İki yönün toplamı (net farkın payı; adet işaretsiz toplanır) */
export const yonTopla = (a: DegerYonu, b: DegerYonu): DegerYonu => ({
  urun: a.urun + b.urun,
  adet: a.adet + b.adet,
  maliyetsizUrun: a.maliyetsizUrun + b.maliyetsizUrun,
  maliyetsizAdet: a.maliyetsizAdet + b.maliyetsizAdet,
});
