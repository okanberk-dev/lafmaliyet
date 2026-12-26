import type { Dil } from "@/lib/dil";
import { geriOku } from "@/lib/dil/geri-oku";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

import { otomatikNotMetin } from "./otomatik-not-metin";

/*
 * Kasanın açılış düzeltmesi (`z.openingCorrection`; docs/ASILPOS.md) hazır Türkçe cümleyle gelir ve öyle saklanır:
 * "Açılış KES 1,500 yazılmıştı, KES 150 olarak düzeltildi". Ekranda okuyanın dilinde gösterilir, tutarlar panelin
 * yazımıyla (docs/DIL.md › Saklanan metin). Çözülemeyen söz ya da tutar kayıttaki gibi kalır, yarım çevrilmez.
 */

/** Metnin yeri: `gonderi` WhatsApp ve e-postadır, orada kasanın cümlesi geldiği gibi kalır */
export type MetinYeri = "ekran" | "gonderi";

/** Kasanın yazdığı tutar: lira "₺1.500,00", öbür birimler kodla "KES 1,500" (araları bölünmez boşluk) */
const TUTAR = "(?:₺|[A-Z]{3}[\u00a0 ])\\d[\\d.,]*"; // para-ağacı: okunan kalıp, tutar yazmaz
/** Notun içinde cümlenin kendisi (tutarları olabildiğince uzun okunur: sondaki nokta cümleden sonra gelir) */
export const DUZELTME_KALIBI = otomatikNotMetin.tr.acilisDuzeltildi("\u0001", "\u0001").replaceAll("\u0001", TUTAR);

function tutarCoz(yazi: string): { birim: string; deger: number } | null {
  const lira = /^₺(\d{1,3}(?:\.\d{3})*),(\d{2})$/.exec(yazi);
  if (lira) return { birim: "TRY", deger: Number(`${lira[1].replaceAll(".", "")}.${lira[2]}`) };
  const kodlu = /^([A-Z]{3})[\u00a0 ](\d{1,3}(?:,\d{3})*)$/.exec(yazi);
  return kodlu && { birim: kodlu[1], deger: Number(kodlu[2].replaceAll(",", "")) };
}

export function acilisDuzeltmesiDilinde(metin: string, dil: Dil): string {
  if (dil === "tr") return metin;
  const yazilar = geriOku(otomatikNotMetin.tr.acilisDuzeltildi, metin);
  const [ilk, son] = (yazilar ?? []).map(tutarCoz);
  if (!ilk || !son || ilk.birim !== son.birim) return metin;
  const para = ortakBicim(dil).paraBicimi(ilk.birim);
  return para.bilinen ? otomatikNotMetin(dil).acilisDuzeltildi(para.money(ilk.deger), para.money(son.deger)) : metin;
}
