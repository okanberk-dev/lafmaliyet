/** Ayarlar › Muhasebe paketi kartı (docs/DIL.md). İndirilen dosya muhasebecinindir, Türkçe kalır */

import { katalog } from "@/lib/dil/katalog";

export const paketMetin = katalog("muhasebe paketi kartı", {
  tr: {
    baslik: "Muhasebe paketi",
    ozet: "İstediğiniz ayı indirin",
    aciklama: (kapsam: string) => `Ayın faturaları, harcamaları, kasa raporları, yazarkasa Z'lerinin KDV dökümü ve sabit giderleri tek çalışma kitabında (.xlsx)${kapsam} E-postayla kimseye gönderilmez.`,
    kapsam: {
      butun: ", bütün şubeler.",
      kendi: ", şubelerinizin hepsi.",
      sube: (sube: string) => `: ${sube} şubesinin paketi.`,
      subeVeButun: (sube: string) => `: ${sube} seçiliyken ${sube} şubesinin paketi (KDV beyanı için bütün şubeler), yanında bütün şubeler.`,
    },
    butunSubeler: "Bütün şubeler",
    subelerimin: "Şubelerimin hepsi",
    ay: "Ay",
    indir: "Paketi indir (.xlsx)",
    indirSube: (sube: string) => `Paketi indir · ${sube} (.xlsx)`,
    indirButun: (ad: string) => `${ad} (.xlsx)`,
  },
  en: {
    baslik: "Accounting package",
    ozet: "Download any month you want",
    aciklama: (kapsam) => `The month’s invoices, spending, cash reports, VAT breakdown of the cash register Z reports and fixed expenses in one workbook (.xlsx)${kapsam} It isn’t emailed to anyone.`,
    kapsam: {
      butun: ", for all branches.",
      kendi: ", for all your branches.",
      sube: (sube) => `, for the ${sube} branch.`,
      subeVeButun: (sube) => `. While ${sube} is selected, you get the package of the ${sube} branch (for the VAT return, use all branches); the button next to it gives all branches.`,
    },
    butunSubeler: "All branches",
    subelerimin: "All my branches",
    ay: "Month",
    indir: "Download package (.xlsx)",
    // Kısa: 320 px'te şubenin adıyla sığsın (kartın başlığı ne indiğini söyler)
    indirSube: (sube) => `Download · ${sube} (.xlsx)`,
    indirButun: (ad) => `${ad} (.xlsx)`,
  },
});
