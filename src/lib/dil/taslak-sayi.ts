import type { Dil } from "../dil";
import { ortakBicim, sayiYa } from "./ortak-bicim";

/**
 * Bu cihazda taslak olarak duran sayının dili (docs/DIL.md › Sayılar): taslak kutudaki yazımı tutar, ortak telefonda sonraki
 * kişinin dili başka olabilir ya da kişi arada dilini değiştirir. Taslak yazıldığı dilde okunur, formun dilinde yazılır:
 * Türkçe "1.250" İngilizce formda "1250" gelir, 1,25 diye okunmaz. İşareti olmayan taslak Türkçedir
 */
export const taslakDili = (v: unknown): Dil => (v === "en" ? "en" : "tr");

/** Taslağa yazılacak işaret; Türkçe taslağa eklenmez (saklanan metin bugünkü gibi) */
export const taslakDilIsareti = (dil: Dil): { y?: "en" } => (dil === "en" ? { y: "en" } : {});

/** `birim`: sayım kutusu (KG ve LT'de noktalı yazım ondalıktır). Okunamayan yazım olduğu gibi kalır, kutu hatasını söyler */
export function taslakSayisi(raw: string, yazildigi: Dil, dil: Dil, birim?: string): string {
  if (yazildigi === dil || !raw.trim()) return raw;
  const b = ortakBicim(yazildigi);
  const v = sayiYa(birim === undefined ? b.sayiOku(raw) : b.adetOku(raw, birim));
  return v === null ? raw : ortakBicim(dil).sayiGirdisi(v, 6);
}
