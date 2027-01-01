/** Ayarlar › Asistan'ın kayıt retleri (src/server/actions/asistan-ses.ts) ve bu ayın maliyet satırı (src/server/asistan-ses/maliyet.ts) */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const asistanAyarMetin = katalog("asistan ayarı", {
  tr: {
    ret: {
      subeSecin: "Şube seçin",
      rolSecin: "En az bir rol seçin",
      sayi: "Sayı girin",
      tamSayi: "Tam sayı girin",
      arasi: (enAz: number, enCok: number) => `${enAz} ile ${enCok} arası`,
      sifir: "Sıfırdan büyük olmalı",
      buyuk: "Çok büyük",
      harf: (enCok: number) => `En çok ${enCok} harf`,
      tavanYetki: "Sesin aylık harcama sınırını yalnız asıl yönetici değiştirir",
      krediYetki: "Kredi fiyatını yalnız asıl yönetici değiştirir",
      denemeSubesiYok: "Deneme şubesi bulunamadı ya da kapalı",
      denemeSubesiSecin: "Deneme modunda asistanı açmak için deneme şubesini seçin",
    },
    maliyet: {
      satir: (gorusme: string, kredi: string) => `${gorusme} görüşme · ${kredi} kredi`,
      kisiBilinmiyor: "Bilinmiyor",
    },
  },
  en: {
    ret: {
      subeSecin: "Choose a branch",
      rolSecin: "Choose at least one role",
      sayi: "Enter a number",
      tamSayi: "Enter a whole number",
      arasi: (enAz, enCok) => `Between ${enAz} and ${enCok}`,
      sifir: "Must be more than zero",
      buyuk: "Too large",
      harf: (enCok) => `At most ${cogul(enCok, "character", "characters")}`,
      tavanYetki: "Only the primary admin can change the monthly spending limit for voice",
      krediYetki: "Only the primary admin can change the credit rate",
      denemeSubesiYok: "The trial branch wasn’t found or is closed",
      denemeSubesiSecin: "To turn the assistant on in trial mode, choose the trial branch",
    },
    maliyet: {
      satir: (gorusme, kredi) => `${cogul(gorusme, "conversation", "conversations")} · ${cogul(kredi, "credit", "credits")}`,
      kisiBilinmiyor: "Unknown",
    },
  },
});
