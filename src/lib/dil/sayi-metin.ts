import { katalog } from "./katalog";

/** İki türlü okunabilen sayı ("1,5") tahmin edilmez, kişiye sorulur (docs/DIL.md, `belirsizMi`); Türkçe yazımda belirsizlik yoktur */
export const sayiMetin = katalog("sayı girişi", {
  tr: { belirsiz: "Bu sayı iki türlü okunuyor; ondalığı virgülle yazın (ör. 1,5)" },
  en: { belirsiz: "This number can be read two ways; use a dot for decimals (e.g. 1.5)" },
});
