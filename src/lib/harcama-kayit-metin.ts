import { FIXED_ESTIMATE_DESCRIPTION } from "./constants";
import type { Dil } from "./dil";
import { kalipCevir } from "./dil/geri-oku";
import { katalog } from "./dil/katalog";

/** Panelin harcamaya kendi yazdığı açıklamalar (sabit gider aylık girişe çevrilince; src/server/actions/expenses.ts › convertFixedToMonthly) */
export const harcamaKayitMetin = katalog("harcama kaydı", {
  tr: {
    tahmini: FIXED_ESTIMATE_DESCRIPTION,
    tablodan: "Gelir-gider tablosundan aktarıldı",
    tablodanNotlu: (not: string) => `Gelir-gider tablosundan · ${not}`,
  },
  en: {
    tahmini: "The fixed expense’s amount excl. VAT (an estimate): write the amount you paid",
    tablodan: "Moved from the Income & expenses table",
    tablodanNotlu: (not) => `From the Income & expenses table · ${not}`,
  },
});

type Metin = typeof harcamaKayitMetin.tr;

function cevir(metin: string, kaynak: Metin, hedef: Metin): string {
  if (metin === kaynak.tahmini) return hedef.tahmini;
  if (metin === kaynak.tablodan) return hedef.tablodan;
  return kalipCevir(kaynak.tablodanNotlu, hedef.tablodanNotlu, metin) ?? metin;
}

/** Kayıttaki açıklama okuyanın dilinde (docs/DIL.md › Saklanan metin); kişinin yazdığı olduğu gibi */
export const kayitliAciklama = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? cevir(metin, harcamaKayitMetin.tr, harcamaKayitMetin.en) : metin);

/** Kutudaki yazım kayda dönerken: panelin cümlesi yeniden Türkçe (nakit planı tahmini kaydı bu metinden tanır) */
export const saklananAciklama = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? cevir(metin, harcamaKayitMetin.en, harcamaKayitMetin.tr) : metin);
