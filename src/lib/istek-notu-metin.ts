import { katalog } from "./dil/katalog";

/*
 * İsteği kapatan sistemin notları (docs/DIL.md › Saklanan metin). Not veritabanına Türkçe yazılır (zil, işlem geçmişi ve
 * eski kayıtlar değişmez); personelin ekranında okuyanın dilindeki karşılığı gösterilir (src/lib/istek-gorunumu.ts).
 * Türkçe yarı yazan yerlerin metniyle birebir aynıdır: tests/dil-istek-gorunumu.test.ts yazan dosyalarda arar.
 */
export const istekNotuMetin = katalog("istek sistem notları", {
  tr: {
    raporGirildi: "Kasa raporu girildi",
    raporGirildi2: "kasa raporu girildi",
    raporSilindi: "Rapor silindi",
    yoneticiGirdi: "Yönetici günü kendisi girdi",
    gununRaporuGirildi: "Bu günün raporu girildi",
    baskaIstekleGirildi: "Bu günün raporu başka bir istekle girildi",
    baskaIstekleDuzeltildi: "Rapor başka bir istekle düzeltildi",
    zatenBuHalde: "Rapor zaten bu hâlde",
    satirSilindi: "Satır silindi",
    satirBaskaIstekle: "Satır başka bir istekle düzeltildi",
    asilposYazdi: "AsilPOS gün sonundan rapor yazıldı",
    fotografSilindi: "Fotoğraf silindi",
    isaretDegisti: "Yönetici kapalı işaretini değiştirdi",
    isaretKalkti: "Yönetici kapalı işaretini kaldırdı",
    sifirlandi: "Veritabanı sıfırlandı",
  },
  en: {
    raporGirildi: "The cash report was entered",
    raporGirildi2: "the cash report was entered",
    raporSilindi: "The report was deleted",
    yoneticiGirdi: "An admin entered the day",
    gununRaporuGirildi: "This day’s report was entered",
    baskaIstekleGirildi: "This day’s report was entered through another request",
    baskaIstekleDuzeltildi: "The report was corrected through another request",
    zatenBuHalde: "The report already looks like this",
    satirSilindi: "The row was deleted",
    satirBaskaIstekle: "The row was corrected through another request",
    asilposYazdi: "The report was written from the AsilPOS end of day",
    fotografSilindi: "The photo was deleted",
    isaretDegisti: "An admin changed the closed mark",
    isaretKalkti: "An admin removed the closed mark",
    sifirlandi: "The database was reset",
  },
});

/** Kapalı günü kaldıran kanıt (src/server/closed-days.ts): Z no ve fiş sayısıyla */
export const asilposKanitiMetin = katalog("AsilPOS gün sonu geldi", {
  tr: { geldi: (zNo: string, fis: number) => `AsilPOS gün sonu geldi (Z ${zNo}${fis > 0 ? ` · ${fis} fiş` : ""})` },
  en: { geldi: (zNo, fis) => `The AsilPOS end of day arrived (Z ${zNo}${fis > 0 ? ` · ${fis} ${fis === 1 ? "receipt" : "receipts"}` : ""})` },
});

/** Kapalı günü kaldıran Z boşluğu (src/server/closed-days.ts); `bosluk`: zGapOf'un cümlesi */
export const zBosluguMetin = katalog("Z no boşluğu", {
  tr: { kalkti: (bosluk: string) => `Z no boşluğu: ${bosluk}` },
  en: { kalkti: (bosluk) => `Z number gap: ${bosluk}` },
});

/** İsteğin İngilizce başlığı: tür ve gün ("Cash report correction · 22 October"); Türkçesi saklanan başlıktır */
export const istekBaslikMetin = katalog("istek başlığı", {
  tr: {
    kasadanCikan: (islem: string) => `Kasadan çıkan ${islem}`,
    fotograf: (tur: string) => `${tur} fotoğrafı kaldırma`,
  },
  en: {
    kasadanCikan: (islem) => `Cash out ${islem}`,
    fotograf: (tur) => `${tur} photo removal`,
  },
});
