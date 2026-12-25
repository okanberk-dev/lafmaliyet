import type { Dil } from "./index";
import { katalog } from "./katalog";

/** İki türlü okunabilen sayı ("1,5") tahmin edilmez, kişiye sorulur (docs/DIL.md, `belirsizMi`); Türkçe yazımda belirsizlik yoktur */
export const sayiMetin = katalog("sayı girişi", {
  tr: { belirsiz: "Bu sayı iki türlü okunuyor; ondalığı virgülle yazın (ör. 1,5)", binlik: "Bu sayı iki türlü okunuyor; binlik ayırıcısız yazın (ör. 50000)" },
  en: { belirsiz: "This number can be read two ways; use a dot for decimals (e.g. 1.5)", binlik: "This number can be read two ways; write it without a thousands separator (e.g. 50000)" },
});

/** İki türlü okunan yazımın sözü: virgülle yazana ondalığı, yalnız noktayla yazana ("1.250") binliği nasıl yazacağı söylenir */
export const belirsizSozu = (raw: string, dil: Dil): string => sayiMetin(dil)[raw.includes(",") ? "belirsiz" : "binlik"];
