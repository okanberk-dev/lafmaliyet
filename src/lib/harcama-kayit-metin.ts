import { FIXED_ESTIMATE_DESCRIPTION } from "./constants";
import type { Dil } from "./dil";
import { geriOku, kalipCevir } from "./dil/geri-oku";
import { katalog } from "./dil/katalog";
import { longDateTR } from "./reminders";
import { uzunGunOku } from "./uzun-gun";

/**
 * Panelin harcamaya kendi yazdığı sözler. Açıklama: sabit gider aylık girişe çevrilince (src/server/actions/expenses.ts ›
 * convertFixedToMonthly). Not: harcamanın nereden geldiği (kasadan çıkan src/server/cash-outs/write.ts, AsilPOS'un şirket kartı
 * src/server/asilpos/card-expenses.ts, faturasız alım src/server/cari/entries.ts)
 */
export const harcamaKayitMetin = katalog("harcama kaydı", {
  tr: {
    tahmini: FIXED_ESTIMATE_DESCRIPTION,
    tablodan: "Gelir-gider tablosundan aktarıldı",
    tablodanNotlu: (not: string) => `Gelir-gider tablosundan · ${not}`,
    kasadan: (gun: string) => `Kasadan · ${gun}`,
    sirketKarti: (gun: string) => `Şirket kartı · AsilPOS · ${gun}`,
    faturasizAlim: "Cari · faturasız",
  },
  en: {
    tahmini: "The fixed expense’s amount excl. VAT (an estimate): write the amount you paid",
    tablodan: "Moved from the Income & expenses table",
    tablodanNotlu: (not) => `From the Income & expenses table · ${not}`,
    kasadan: (gun) => `From the till · ${gun}`,
    sirketKarti: (gun) => `Company card · AsilPOS · ${gun}`,
    faturasizAlim: "Supplier account · without invoice",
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

function notCevir(metin: string, kaynak: Dil, hedef: Dil): string {
  const [k, h] = [harcamaKayitMetin(kaynak), harcamaKayitMetin(hedef)];
  if (metin === k.faturasizAlim) return h.faturasizAlim;
  for (const ad of ["kasadan", "sirketKarti"] as const) {
    const gun = uzunGunOku(geriOku(k[ad], metin)?.[0] ?? "", kaynak);
    if (gun) return h[ad](longDateTR(gun, hedef));
  }
  return metin;
}

/** Harcamanın notu okuyanın dilinde: yalnız panelin yazdığı kaynak ("Kasadan · 21 Ekim Çarşamba"); kişinin yazdığı ve eklediği olduğu gibi */
export const kayitliNot = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? notCevir(metin, "tr", "en") : metin);

/** Not kutusundaki yazım kayda dönerken: panelin cümlesi yeniden Türkçe */
export const saklananNot = (metin: string, dil: Dil = "tr"): string => (dil === "en" ? notCevir(metin, "en", "tr") : metin);
