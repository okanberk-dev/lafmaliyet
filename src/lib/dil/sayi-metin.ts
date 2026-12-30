import type { Dil } from "./index";
import { katalog } from "./katalog";
import { ortakBicim } from "./ortak-bicim";

/** İki türlü okunabilen sayı ("1,5") tahmin edilmez, kişiye sorulur (docs/DIL.md, `belirsizMi`); Türkçe yazımda belirsizlik yoktur */
export const sayiMetin = katalog("sayı girişi", {
  tr: { belirsiz: "Bu sayı iki türlü okunuyor; ondalığı virgülle yazın (ör. 1,5)", binlik: "Bu sayı iki türlü okunuyor; binlik ayırıcısız yazın (ör. 50000)", ikisi: (tam: string, ondalik: string) => `Bu sayı iki türlü okunuyor; ${tam} ya da ${ondalik} diye yazın` },
  en: { belirsiz: "This number can be read two ways; use a dot for decimals (e.g. 1.5)", binlik: "This number can be read two ways; write it without a thousands separator (e.g. 50000)", ikisi: (tam: string, ondalik: string) => `This number can be read two ways; write it as ${tam} or ${ondalik}` },
});

/**
 * İki türlü okunan yazımın sözü: virgülle yazana ondalığı, yalnız noktayla yazana ("1.250") binliği nasıl yazacağı söylenir. Başka
 * dilde yazılıp soru işaretiyle gelen yazımda ("1.250?") iki okunuş da yazar
 */
export function belirsizSozu(raw: string, dil: Dil): string {
  const m = sayiMetin(dil);
  const iki = /^([+-]?\d{1,3})\.(\d{3})\?$/.exec(raw.trim());
  if (iki) return m.ikisi(`${iki[1]}${iki[2]}`, ortakBicim(dil).sayiGirdisi(Number(`${iki[1]}.${iki[2]}`), 3));
  return m[raw.includes(",") ? "belirsiz" : "binlik"];
}
