/**
 * Az kalanın tek kuralı (docs/MAGAZA-STOK.md › Az kalan eşiği): ürüne geçen eşik ve miktarın az kalan sayılıp sayılmadığı.
 * Az kalanı sayan, süzen ya da adlandıran her yer (Stok özetinin sayacı, süzgeci ve indirilen listesi) bunu çağırır; ikinci
 * bir kural yazılmaz.
 *
 * Eşik üründe yazılıysa o (`az_esigi`; 0: ürün hiç az kalan sayılmaz), boşsa mağazanın varsayılanı (şube ayarı
 * "magaza.az-kalan"), o da seçilmemişse `STOK_AZ_ESIGI`. Katalogda olmayan ürün varsayılanı kullanır.
 *
 * Saf: veritabanına, Next'e ve ürün kataloğuna bağlı değil.
 */

import { magazaHata } from "./hata-metin";

/** Panelin varsayılanı: kasanın Yönetim › Stok ekranının varsayılanı (kasa deposu, shared/stok-listesi.ts STOK_ESIK_VARSAYILAN) ile aynı sayı */
export const STOK_AZ_ESIGI = 3;

/** Ürünün kendi eşiğinin sınırları (şemadaki `perakende_urunler_az_esigi_ck` ile aynı); 0: hiç az kalan sayılmaz */
export const URUN_AZ_ESIGI_EN_AZ = 0;
export const URUN_AZ_ESIGI_EN_COK = 9_999;

/** Ürünün eşiği sınırın dışındaysa (form, toplu işlem) */
export const AZ_ESIGI_HATASI = magazaHata.tr.katalog.azEsigi(URUN_AZ_ESIGI_EN_AZ, URUN_AZ_ESIGI_EN_COK);

/** Mağazanın varsayılan eşiğinin sınırları (0 yok: az kalanı kapatmak ürünün işidir) */
export const MAGAZA_AZ_ESIGI_EN_AZ = 1;
export const MAGAZA_AZ_ESIGI_EN_COK = 999;

/** Mağazanın varsayılanı sınırın dışındaysa (Stok özeti ekranı) */
export const AZ_VARSAYILAN_HATASI = magazaHata.tr.katalog.azVarsayilan(MAGAZA_AZ_ESIGI_EN_AZ, MAGAZA_AZ_ESIGI_EN_COK);

export function magazaAzEsigiGecerli(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= MAGAZA_AZ_ESIGI_EN_AZ && v <= MAGAZA_AZ_ESIGI_EN_COK;
}

/** Ürüne geçen eşik: kendi eşiği (0 da geçerli), yoksa mağazanın varsayılanı */
export function gecerliAzEsigi(urunEsigi: number | null | undefined, magazaVarsayilani: number = STOK_AZ_ESIGI): number {
  return urunEsigi ?? magazaVarsayilani;
}

/**
 * Az kalan (kasanın kuralı): sıfırdan büyük, ürüne geçen eşikten küçük ya da eşit. Tükenen ve eksiye düşen girmez, eşiği 0
 * olan ürün hiç girmez. Durumu yine "kalan"
 */
export function azKalan(miktar: number, esik: number): boolean {
  return esik > 0 && miktar > 0 && miktar <= esik;
}

/**
 * Kutuya yazılan eşik: boş → null (varsayılan), yalnız rakam → sayı; başka her şey NaN ("3,5", "-1", "3 adet" sessizce başka
 * sayıya dönmez). Sınır çağıranda (ürün 0 ile 9999, mağazanın varsayılanı 1 ile 999) ve sunucuda
 */
export function azEsigiOku(metin: string): number | null {
  const t = metin.trim();
  if (!t) return null;
  return /^\d{1,9}$/.test(t) ? Number(t) : Number.NaN;
}
