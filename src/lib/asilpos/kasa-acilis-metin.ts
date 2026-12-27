/**
 * Kasa açılışının Yönetim konsolundaki sözleri iki dilde: "Kasayı serbest bırak"ın onayı ve ilk personelin durumu (şube
 * satırının rozeti, "İlk personeli ayarla" penceresi). Rollerin adı ve listenin hataları ilk-personel-metin.ts'te; kasaya
 * giden sözler kasa-acilis.ts'te ve Türkçedir
 */

import { katalog } from "../dil/katalog";

export const kasaAcilisMetin = katalog("kasa açılışı", {
  tr: {
    serbestOnay: "Bu şubenin kasası Asil yönetim paneli bağlantısını kaybeder; yeni bilgisayar şubeyi kasada seçebilir.",
    personel: {
      yok: "İlk personel ayarlı değil",
      ayarli: "İlk personel ayarlı",
      gonderildi: "İlk personel kasaya gönderildi",
      teslim: "İlk personel teslim edildi",
    },
  },
  en: {
    serbestOnay: "This branch’s till loses its connection to the Asil admin panel; a new computer can then choose the branch on the till.",
    personel: {
      yok: "First staff not set up",
      ayarli: "First staff set up",
      gonderildi: "First staff sent to the till",
      teslim: "First staff received by the till",
    },
  },
});
