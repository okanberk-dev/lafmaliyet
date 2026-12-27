/** Şubenin kayıtlarını indirmenin ret sözleri (route.ts); inen dosya Türkçedir ve çevrilmez (docs/DIL.md) */

import { katalog } from "@/lib/dil/katalog";

export const subeKayitlariMetin = katalog("şube kayıtlarını indirme", {
  tr: {
    yalnizAsil: "Bu dosyayı yalnız asıl yönetici Yönetim konsolundan indirebilir",
    yalnizKonsol: "Dosya yalnız Yönetim konsolunun kendi sayfasından indirilir",
    subeYok: "Şube bulunamadı",
  },
  en: {
    yalnizAsil: "Only the primary admin can download this file, from the Management console",
    yalnizKonsol: "The file can only be downloaded from the Management console’s own page",
    subeYok: "Branch not found",
  },
});
