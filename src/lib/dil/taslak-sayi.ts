import type { Dil } from "../dil";
import { belirsizMi, ortakBicim, sayiYa, SORU_ISARETI, soruluYazim, type OkunanSayi } from "./ortak-bicim";

/**
 * Bu cihazda taslak olarak duran sayının dili (docs/DIL.md › Sayılar): taslak kutudaki yazımı tutar, ortak telefonda sonraki
 * kişinin dili başka olabilir ya da kişi arada dilini değiştirir. Taslak yazıldığı dilde okunur, formun dilinde yazılır:
 * Türkçe "1.250" İngilizce formda "1250" gelir, 1,25 diye okunmaz. İşareti olmayan taslak Türkçedir
 */
export const taslakDili = (v: unknown): Dil => (v === "en" ? "en" : "tr");

/** Taslağa yazılacak işaret; Türkçe taslağa eklenmez (saklanan metin bugünkü gibi) */
export const taslakDilIsareti = (dil: Dil): { y?: "en" } => (dil === "en" ? { y: "en" } : {});

/**
 * Kutudaki yazım başka dile çevrilir. `birim` verilmezse para tutarı, verilirse sayım kutusu (KG ve LT'de noktalı yazım
 * ondalıktır). Okunamayan yazım olduğu gibi kalır, kutu hatasını söyler. İngilizcede iki türlü okunan noktalı yazım ("1.250")
 * Türkçede sorulmadan bin iki yüz elli olurdu: soru işaretiyle gelir ("1.250?"), kutu sorar (sayisizYazim)
 */
export function taslakSayisi(raw: string, yazildigi: Dil, dil: Dil, birim?: string): string {
  const b = ortakBicim(yazildigi);
  return cevir(raw, yazildigi, dil, birim ?? "", () => (birim === undefined ? b.tutarOku(raw) : b.adetOku(raw, birim)));
}

/** Sayım kutusu olmayan miktar (ek kalem, mal girişi, paket, eşik): Türkçede "1.500" KG'de de bin beş yüzdür */
export const taslakMiktari = (raw: string, yazildigi: Dil, dil: Dil, birim: string): string =>
  cevir(raw, yazildigi, dil, birim, () => ortakBicim(yazildigi).miktarOku(raw, birim));

/** Yazıldığı dilde sayı olmayan yazımın yeni dildeki hâli: iki türlü okunan noktalı yazıma soru işareti eklenir, geri dönünce kalkar */
export function sayisizYazim(raw: string, okunan: OkunanSayi, dil: Dil): string {
  if (!belirsizMi(okunan)) return raw;
  if (dil === "en") return soruluYazim(raw) ? raw.trimEnd().slice(0, -SORU_ISARETI.length) : raw;
  // Virgülle yazılmış ondalığın ("1,5") Türkçesi tek türlüdür: sorulmaz
  return raw.includes(".") && !soruluYazim(raw) ? `${raw.trimEnd()}${SORU_ISARETI}` : raw;
}

function cevir(raw: string, yazildigi: Dil, dil: Dil, birim: string, oku: () => OkunanSayi): string {
  if (yazildigi === dil || !raw.trim()) return raw;
  const okunan = oku();
  const v = sayiYa(okunan);
  return v === null ? sayisizYazim(raw, okunan, dil) : ortakBicim(dil).miktarGirdisi(v, birim, 6);
}
