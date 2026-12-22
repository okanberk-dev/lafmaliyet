/** Eylemlerin ortak iletileri (src/server/actions/util.ts): beklenmeyen hata ve ortak alan denetimleri */

import { katalog } from "@/lib/dil/katalog";

export const eylemMetin = katalog("eylem", {
  tr: {
    gecersizVeri: "Geçersiz veri",
    zatenVar: "Bu kayıt zaten var (aynı isim kullanılıyor)",
    kullaniliyor: "Bu kayıt başka yerlerde kullanıldığı için silinemez",
    tamamlanamadi: "İşlem tamamlanamadı. Lütfen tekrar deneyin.",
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
    gecersizVeri: "Invalid data",
    zatenVar: "This record already exists (the name is taken)",
    kullaniliyor: "This record can’t be deleted because it is used elsewhere",
    tamamlanamadi: "Couldn’t complete this. Please try again.",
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
