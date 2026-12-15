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
