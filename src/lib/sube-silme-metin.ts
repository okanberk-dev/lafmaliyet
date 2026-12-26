import { cogul } from "./dil/cogul";
import { katalog } from "./dil/katalog";

/** Silinenler'deki şubenin süresi ve ad onayı okuyanın dilinde (sube-silme.ts; docs/DIL.md) */
export const subeSilmeMetin = katalog("Şube silme", {
  tr: {
    adTutmuyor: "Yazdığınız ad şubenin adıyla aynı değil",
    kaldi: (gun: number) => `${gun} gün kaldı`,
    silinebilir: "Kalıcı silinebilir",
  },
  en: {
    adTutmuyor: "The name you typed isn’t the same as the branch’s name",
    kaldi: (gun) => `${cogul(gun, "day", "days")} left`,
    silinebilir: "Can be deleted for good",
  },
});
