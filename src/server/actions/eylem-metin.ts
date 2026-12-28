/** Eylemlerin ortak alan denetimlerinin iletileri (src/server/actions/util.ts). Yakalanan hataların metinleri: src/lib/uyari/uyari-metin.ts */

import { katalog } from "@/lib/dil/katalog";

export const eylemMetin = katalog("eylem", {
  tr: {
    alan: {
      sayiGirin: "Sayı girin",
      gecersizSayi: "Geçersiz sayı",
      tutarGirin: "Tutar girin",
      gecersizTutar: "Geçersiz tutar",
      tutarEksi: "Tutar eksi olamaz",
      tutarBuyuk: "Tutar çok büyük",
      oranGirin: "Oran girin",
      oranEksi: "Oran negatif olamaz",
      oranBuyuk: "Oran %100'den büyük olamaz",
      gecersizAy: "Geçersiz ay",
      gecersizTarih: "Geçersiz tarih",
      gerekli: (alan: string) => `${alan} gerekli`,
      uzun: (alan: string) => `${alan} çok uzun`,
    },
  },
  en: {
    alan: {
      sayiGirin: "Enter a number",
      gecersizSayi: "Invalid number",
      tutarGirin: "Enter an amount",
      gecersizTutar: "Invalid amount",
      tutarEksi: "The amount can’t be negative",
      tutarBuyuk: "The amount is too large",
      oranGirin: "Enter a percentage",
      oranEksi: "The percentage can’t be negative",
      oranBuyuk: "The percentage can’t be over 100%",
      gecersizAy: "Invalid month",
      gecersizTarih: "Invalid date",
      gerekli: (alan) => `${alan} is required`,
      uzun: (alan) => `${alan} is too long`,
    },
  },
});
