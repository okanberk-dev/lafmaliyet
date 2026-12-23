import { birimAdi } from "./birim";
import type { Dil } from "./index";
import { ortakBicim, sayiYa } from "./ortak-bicim";

/**
 * Miktar kutusunun altındaki söz (docs/DIL.md › Sayılar): İngilizcede ayraçlı yazımın nasıl okunduğu, "1.250" KG → "= 1.25 KG".
 * Kutu sorulmadan kabul ettiği yazımı burada söyler. Türkçede, ayraçsız ya da okunamayan yazımda null. `ad`: birimin ekrandaki
 * adı (verilmezse `birim`in kendisi; eşikte okuma birimi KG iken ekrandaki LT olabilir)
 */
export function okunanMiktar(raw: string, birim: string, dil: Dil, ad = birimAdi(birim, dil)): string | null {
  if (dil !== "en" || !/[.,]/.test(raw)) return null;
  const b = ortakBicim(dil);
  const v = sayiYa(b.miktarOku(raw, birim));
  return v === null ? null : `= ${b.num(v, 3)} ${ad}`.trimEnd();
}
