import { katalog } from "./dil/katalog";

/** Ödemeler › E-posta bildirimleri'nin alıcı satırları ve önizleme notları (src/lib/notify-recipients.ts) */
export const aliciEkranMetin = katalog("alıcı ekranı", {
  tr: {
    anaGrup: "Türk lirası şubeleri",
    subelerimin: "Şubelerimin hepsi",
    bilinmeyenPara: "bilinmeyen para birimi",
    yabanciOzet: (subeler: string, yalniz: boolean) =>
      `${subeler} için ayrı sabah özeti gider: şubenin parasıyla, yalnız o para biriminde açık bölümlerle${yalniz ? "" : ". Öteki şubelerin e-postası da gider"}`,
    onizlemeAna: "Türk lirası şubelerinin hepsine bağlı adreslerin e-postası (işletme geneli dahil, yurt dışı şubeler hariç). ",
    onizlemeSube: (sube: string) => `${sube} şubesine bağlı alıcıların e-postası (yalnız şubenin ödemeleri; işletme geneli ve şubesiz kalemler firmaya giden e-postada). `,
    onizlemeFirma: "Firmaya giden e-posta (bütün şubeler). ",
    haftalikYabanci: (sube: string) => `${sube} başka para biriminde: haftalık özeti ayrı gider, şubenin parasıyla ve yalnız o para biriminde açık bölümlerle (işletme geneli özet ayrıca).`,
    haftalikSube: (sube: string) => `Haftalık özet şube şube gitmez: firmaya giden e-posta, bütün şubeler (${sube} seçili olsa da).`,
  },
  en: {
    anaGrup: "Turkish lira branches",
    subelerimin: "All my branches",
    bilinmeyenPara: "unknown currency",
    yabanciOzet: (subeler, yalniz) =>
      `${subeler}: a separate morning summary is sent, in the branch’s currency and only with the sections open in that currency${yalniz ? "" : ". The other branches’ email is sent too"}`,
    onizlemeAna: "The email to the addresses set to all Turkish lira branches (whole business included, branches abroad not). ",
    onizlemeSube: (sube) => `The email to the recipients set to ${sube} (only the branch’s payments; whole-business items and items without a branch are in the company email). `,
    onizlemeFirma: "The company email (all branches). ",
    haftalikYabanci: (sube) => `${sube} uses another currency: its weekly summary is sent separately, in the branch’s currency and only with the sections open in that currency (the whole-business summary is sent as well).`,
    haftalikSube: (sube) => `The weekly summary isn’t sent branch by branch: it is the company email, all branches (even with ${sube} chosen).`,
  },
});
