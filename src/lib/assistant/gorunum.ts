/*
 * Panelin şube görünümünün sözdeki adı ve hâli (saf; docs/ASISTAN-ISLEMLER.md § 2.9, § 1.3b). Görünüm kartının kaydı yoktur: sözde
 * aranan ad, gösterilecek şubenin ya da bütün şubelerin adıdır. Aynı fiil hâle göre başka iş söyler: "Marina'ya geç" görünümü
 * değiştirir, "Marina'yı geç" atla demektir; "Marina'yı göster" görünümdür, "Marina'nın satışlarını göster" değildir.
 */

import { adGeciyor, adinEkleri, kucuk, sade } from "./ad-gecer";

// dil-sabit: söz tanıma
const TUMU = "Tümü";
/** Bütün şubelerin sözdeki adları; `TUMU` şube demediği için yalnız "tümüne geç"te yeter */
// dil-sabit: söz tanıma
const TUM_ADLARI = ["Bütün şubeler", "Tüm şubeler", "All branches", "All the branches", "All locations", "All shops", TUMU];

/** Kişi bütün şubeleri hangi adla söyledi ("bütün şubelere geç" → "Bütün şubeler"); hiçbiriyle değilse "Tümü": sözde geçmez, sorulur */
export const tumuSozu = (soz: string): string => TUM_ADLARI.find((x) => adGeciyor(x, soz)) ?? TUMU;

/** Adın sözdeki hâli: "Marina'yı", "Marina'ya", "Marina (şubesi)" */
export type GorunumHali = "belirtme" | "yonelme" | "yalin";

/** Adında nokta olan şube noktasıyla söylenmeli: "laffogato neti" net ciro da olabilir */
const noktasiz = (ad: string, soz: string): boolean => /\S\.\S/.test(ad) && !sade(kucuk(soz)).includes(sade(kucuk(ad)));

/** Ad sözde tam bir kez geçmeli; başka ek ("Marina'nın", "Marina'da") görünümü söylemez */
export function gorunumHali(ad: string, soz: string): GorunumHali | null {
  if (noktasiz(ad, soz)) return null;
  const ekler = adinEkleri(ad, soz);
  if (ekler.length !== 1) return null;
  const { ek } = ekler[0];
  if (!ek) return "yalin";
  if (/^[yn]?[ae]$/.test(ek)) return "yonelme";
  return /^[yn]?[iu]$/.test(ek) && ad !== TUMU ? "belirtme" : null;
}
