/** Grafiklerin eksen, ipucu ve değer adları (src/components/charts.tsx) */

import { katalog } from "@/lib/dil/katalog";

export const grafikMetin = katalog("grafikler", {
  tr: {
    deger: "Değer",
    birimMaliyet: "Birim maliyet",
    satisPayiAdet: "Satış payı (adet)",
    birimKar: "Birim kâr",
    satis: "Satış",
    adetPay: (adet: string, pay: string) => `${adet} adet (${pay})`,
    sinif: "Sınıf",
  },
  en: {
    deger: "Value",
    birimMaliyet: "Unit cost",
    satisPayiAdet: "Sales share (units)",
    birimKar: "Unit profit",
    satis: "Sales",
    adetPay: (adet, pay) => `${adet} ${adet === "1" ? "pc" : "pcs"} (${pay})`,
    sinif: "Group",
  },
});
