import { katalog } from "@/lib/dil/katalog";

/** Ayarlar › Veritabanı (docs/DIL.md). Uyarının başlığı ve ne yapılacağı zildekiyle aynı (src/lib/bugun-ortak-metin.ts) */
export const veritabaniMetin = katalog("Veritabanı kartı", {
  tr: {
    baslik: "Veritabanı",
    dolu: (yuzde: string) => `${yuzde} dolu`,
    boyutOkunamadi: "Boyut okunamadı",
    aciklama: "Kota dolarsa panel yeni kayıt yazamaz (satış, fatura, kasa raporu). %70 ve %90 geçilince zil ve e-postayla uyarılırsınız.",
    ayrinti: "Ücretsiz planın kotası 0,5 GB; boyut her sabah ölçülür.",
    kullanim: "Kullanım:",
    kullanimEtiketi: "Veritabanı kullanımı",
    an: (gun: string, saat: string) => `${gun} ${saat}`,
    sonOlcum: (an: string) => `Uyarı eşikleri %70 ve %90; sabah işinin son ölçümü ${an}.`,
    olcumYok: "Uyarı eşikleri %70 ve %90; sabah işi her gün ölçer.",
    okunamadi: "Veritabanının boyutu okunamadı; sayfayı yenileyin",
  },
  en: {
    baslik: "Database",
    dolu: (yuzde) => `${yuzde} full`,
    boyutOkunamadi: "The size couldn’t be read",
    aciklama: "If the database fills up, the panel can’t save anything new (sales, invoices, cash reports). The bell and an email warn you at 70% and 90%.",
    ayrinti: "The free plan holds 0.5 GB; the size is measured every morning.",
    kullanim: "Usage:",
    kullanimEtiketi: "Database usage",
    an: (gun, saat) => `${gun} at ${saat}`,
    sonOlcum: (an) => `Warnings at 70% and 90%; the morning job last measured it on ${an}.`,
    olcumYok: "Warnings at 70% and 90%; the morning job measures it every day.",
    okunamadi: "The size of the database couldn’t be read; refresh the page",
  },
});
