/*
 * Sohbetin metnindeki onay kartı satırı (saf; tests/dil-asistan-sozler.test.ts). Açık sohbette kart ayrı durur ve modele
 * giden satırı ops.ts › cardHistoryLine yazar; geçmişten açılan sohbette kart yalnız bu satırdır, ekranda kişinin dilinde
 * görünür (history.ts › cardSummary). Netleştirme kuralları (ambiguity.ts) önceki kartı bu satırdan tanır.
 */

import { kartMetin } from "./kart-metin";
import { sohbetMetin } from "./sohbet-metin";

/** Satırın kart başlığından önceki sözü, kataloğun kendisinden */
const bas = (ozet: (baslik: string, durum: string) => string) => ozet("\n", "").split("\n")[0].trimEnd();
const TR = bas(sohbetMetin.tr.kartOzeti);
const EN = bas(sohbetMetin.en.kartOzeti);

const AYRAC = " — ";
const DURUM = new Map<string, string>([
  ...Object.entries(kartMetin.en.durum).map(([k, en]) => [en, kartMetin.tr.durum[k as keyof typeof kartMetin.tr.durum]] as const),
  ...Object.entries(kartMetin.en.dogrulama).map(([k, en]) => [en, kartMetin.tr.dogrulama[k as keyof typeof kartMetin.tr.dogrulama]] as const),
]);

/** Yanıtın metninde kart satırı var mı, hangi dilde yazılmış olursa olsun */
export const kartSatiriVar = (metin: string): boolean => metin.includes(TR) || metin.includes(EN);

/** İngilizce kart satırları modelin okuduğu Türkçe biçime (docs/DIL.md); kartın başlığı ve metnin gerisi olduğu gibi kalır */
export function kartSatirlariTurkce(metin: string): string {
  if (!metin.includes(EN)) return metin;
  return metin
    .split("\n")
    .map((satir) => {
      if (!satir.startsWith(EN)) return satir;
      const son = satir.lastIndexOf(AYRAC);
      const durum = son > 0 && satir.endsWith("]") ? DURUM.get(satir.slice(son + AYRAC.length, -1)) : undefined;
      return TR + (durum === undefined ? satir.slice(EN.length) : `${satir.slice(EN.length, son)}${AYRAC}${durum}]`);
    })
    .join("\n");
}
