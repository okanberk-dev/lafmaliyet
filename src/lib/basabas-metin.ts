import { katalog } from "./dil/katalog";

/** Standart ayın günlük başabaşının adı (src/lib/calc/break-even-label.ts). Ayrı dosya: Yardım da okur, para işareti taşımaz */
export const basabasMetin = katalog("başabaş adı", {
  tr: {
    olaganBirAydaGunluk: "Olağan bir ayda günlük başabaş",
    olaganBirAydaBasabas: "Olağan bir ayda başabaş (aylık)",
    buStandartBirAyin: "Bu, standart bir ayın günlük başabaşıdır. Bu ayın kalan günleri için Ay sonu tahmini kartına bakın.",
  },
  en: {
    olaganBirAydaGunluk: "Daily break-even in a normal month",
    olaganBirAydaBasabas: "Break-even in a normal month (monthly)",
    buStandartBirAyin: "This is the daily break-even of a standard month. For the remaining days of this month see the Month-end estimate card.",
  },
});
