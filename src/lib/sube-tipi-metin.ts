/**
 * Şube tipinin cümleleri iki dilde (src/lib/sube-tipi.ts): kapalı ülke, sektör ve özellik seçiminin retleri. Değişkenler (ülkenin,
 * sektörün, özelliğin adı) çağırandan, dilin adıyla gelir; retler sube-tipi.ts'te her ülke ve sektör için kayıt defterine yazılır
 */

import { katalog } from "./dil/katalog";

export const subeTipiMetin = katalog("şube tipi", {
  tr: {
    /** Henüz seçilemeyen ülkenin ve sektörün rozeti */
    yakinda: "Yakında",
    ulkeYakinda: "Panel bu ülkenin para birimine hazır olunca açılır.",
    subeAcilamaz: (ulke: string, para: string) => `${ulke} şubesi henüz açılamıyor: panel bu ülkenin para birimine (${para}) hazır olunca açılacak.`,
    ulkeCevrilemez: (ulke: string, para: string) => `Şubenin ülkesi henüz ${ulke} yapılamıyor: panel bu ülkenin para birimine (${para}) hazır olunca yapılabilecek.`,
    sektor: {
      kafede: "Kafede sektör seçilmez",
      secin: "Sektör seçin",
      yok: "Sektör tanınmadı",
      kapali: (sektor: string) => `${sektor} sektörü henüz açılmadı`,
    },
    tipKapali: (tip: string) => `${tip} henüz açılmadı`,
    ozellik: {
      tipteYok: (ozellik: string) => `${ozellik} bu şube tipinde yok`,
      acilamaz: (ozellik: string) => `${ozellik} panelden açılamaz`,
    },
  },
  en: {
    yakinda: "Soon",
    ulkeYakinda: "Opens once the panel is ready for this country’s currency.",
    subeAcilamaz: (ulke, para) => `A branch in ${ulke} can’t be opened yet: it will be possible once the panel is ready for this country’s currency (${para}).`,
    ulkeCevrilemez: (ulke, para) => `The branch’s country can’t be changed to ${ulke} yet: it will be possible once the panel is ready for this country’s currency (${para}).`,
    sektor: {
      kafede: "A café has no sector",
      secin: "Choose a sector",
      yok: "The sector isn’t recognised",
      kapali: (sektor) => `The ${sektor} sector isn’t open yet`,
    },
    tipKapali: (tip) => `${tip} isn’t open yet`,
    ozellik: {
      tipteYok: (ozellik) => `${ozellik}: not available in this type of branch`,
      acilamaz: (ozellik) => `${ozellik} can’t be turned on in the panel`,
    },
  },
});
