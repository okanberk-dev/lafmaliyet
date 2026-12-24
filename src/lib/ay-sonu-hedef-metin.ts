/** Ay sonu tahmininin "Hedef kâr" düğmesi ve penceresi (src/app/panel/ay-sonu-hedef.tsx); ret sebepleri karar-hata-metin.ts'te */

import { katalog } from "./dil/katalog";

export const aySonuHedefMetin = katalog("ay sonu hedefi", {
  tr: {
    hedefKar: "Hedef kâr",
    baslik: "Aylık hedef kâr",
    kaldir: "Hedefi kaldır",
    vazgec: "Vazgeç",
    kaydet: "Kaydet",
    alan: "Hedef kâr (KDV hariç)",
    ornek: "Ör. 50.000",
    /** `sube` boşsa kapsam bütün şubeler */
    aciklama: (sube: string | null) => `${sube ?? "Tümü"} için her ay aynı hedef. Kâr Gelir-gider'deki gibi KDV hariçtir. Boş bırakırsanız hedef satırı görünmez.`,
    kaldirildi: "Hedef kaldırıldı",
    kaydedildi: "Hedef kâr kaydedildi",
  },
  en: {
    hedefKar: "Profit target",
    baslik: "Monthly profit target",
    kaldir: "Remove target",
    vazgec: "Cancel",
    kaydet: "Save",
    alan: "Profit target (excl. VAT)",
    ornek: "E.g. 50,000",
    aciklama: (sube) => `The same target every month for ${sube ?? "all branches"}. Profit excludes VAT, as in Income & expenses. Leave it empty to hide the target row.`,
    kaldirildi: "Target removed",
    kaydedildi: "Profit target saved",
  },
});
