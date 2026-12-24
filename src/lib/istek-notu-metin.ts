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
    gecZayi: { zayi: (kalem: string) => `Geç zayi: ${kalem}`, ikram: (kalem: string) => `Geç ikram: ${kalem}` },
    zayiSilme: { zayi: (kalem: string) => `Zayi silme: ${kalem}`, ikram: (kalem: string) => `İkram silme: ${kalem}` },
  },
  en: {
    kasadanCikan: (islem) => `Cash out ${islem}`,
    fotograf: (tur) => `${tur} photo removal`,
    gecZayi: { zayi: (kalem) => `Late waste: ${kalem}`, ikram: (kalem) => `Late comp: ${kalem}` },
    zayiSilme: { zayi: (kalem) => `Waste deletion: ${kalem}`, ikram: (kalem) => `Comp deletion: ${kalem}` },
  },
});

/**
 * Kapalı gün olaylarının işlem geçmişindeki ayrıntısı (src/server/closed-days.ts Türkçe yazar, zil okuyanın dilinde gösterir:
 * src/lib/kapali-olay.ts). `neden`: istekNotuMetin, asilposKanitiMetin ya da zBosluguMetin'in cümlesi
 */
export const kapaliOlayMetin = katalog("kapalı gün olayı", {
  tr: {
    kaldirildi: (gun: string, neden: string) => `${gun} · ${neden}`,
    subede: (sube: string, neden: string) => `${sube}: ${neden}`,
    kapaliKalan: (subeler: string) => `${subeler} kapalı kalıyor`,
    araligaRapor: (gun: string) => `Kapalı aralığın içindeki ${gun} gününe rapor girildi; aralık sürüyorsa Kasa raporu › İleri tarihli kapalı günler'den düzeltin`,
    araligaKanit: (gun: string, neden: string) => `Kapalı aralığın içindeki ${gun} günü için ${neden}; aralık sürüyorsa Kasa raporu › İleri tarihli kapalı günler'den düzeltin`,
    araligaBosluk: (gun: string, bosluk: string) => `${gun} kapalı işaretli ama ${bosluk}; aralık sürüyorsa Kasa raporu › İleri tarihli kapalı günler'den düzeltin`,
    acilis: (gun: string, cumle: string) => `${gun} kapalı işaretli; ${cumle}`,
    /** Ayrıntının yazımı tanınmadıysa (eski kayıt) */
    tanimsiz: "Ayrıntısı işlem geçmişinde",
  },
  en: {
    kaldirildi: (gun, neden) => `${gun} · ${neden}`,
    subede: (sube, neden) => `${sube}: ${neden}`,
    kapaliKalan: (subeler) => `still closed: ${subeler}`,
    araligaRapor: (gun) => `A report was entered for ${gun}, inside a closed period; if the period isn’t over, correct it under Cash report › Upcoming closed days`,
    araligaKanit: (gun, neden) => `${gun}, inside a closed period: ${neden}; if the period isn’t over, correct it under Cash report › Upcoming closed days`,
    araligaBosluk: (gun, bosluk) => `${gun} is marked closed, but ${bosluk}; if the period isn’t over, correct it under Cash report › Upcoming closed days`,
    acilis: (gun, cumle) => `${gun} is marked closed; ${cumle}`,
    tanimsiz: "The details are in the activity log",
  },
});

/** Özel günün türü ve etkisi (src/lib/ozel-gun.ts specialSummary); Türkçesi işlem geçmişine yazılır */
export const ozelGunMetin = katalog("özel gün", {
  tr: {
    tur: { derbi: "Derbi / maç", avm: "AVM etkinliği", kampanya: "Kampanya", kapali: "Kafe kapalı", diger: "Diğer" },
    etkisiBilinmiyor: "etkisi bilinmiyor",
    yuzde: (isaret: string, oran: string) => `${isaret}%${oran}`,
    ozet: (gunler: string, ad: string, tur: string) => `${gunler} · ${ad} (${tur})`,
  },
  en: {
    tur: { derbi: "Derby / match", avm: "Mall event", kampanya: "Campaign", kapali: "Café closed", diger: "Other" },
    etkisiBilinmiyor: "effect unknown",
    yuzde: (isaret, oran) => `${isaret}${oran}%`,
    ozet: (gunler, ad, tur) => `${gunler} · ${ad} (${tur})`,
  },
});
