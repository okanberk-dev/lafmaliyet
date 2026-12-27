import { hatalariKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";

/** Dönem kapanışının kurallarının sözleri (src/lib/closed-period.ts): ay neden kapanmaz, kapanıştan sonra ne değişti */
export const kapaliDonemMetin = katalog("dönem kapanışının kuralları", {
  tr: {
    aySecin: "Ay seçin",
    bitmedi: (ay: string) => `${ay} daha bitmedi; yalnız bitmiş ay kapanır`,
    zatenKapali: (ay: string) => `${ay} zaten kapalı`,
    faturalar: (once: number, onceTutar: string, simdi: number, simdiTutar: string) => `faturalar ${once} adet ${onceTutar} idi, şimdi ${simdi} adet ${simdiTutar}`,
    harcamalar: (once: number, onceTutar: string, simdi: number, simdiTutar: string) => `harcamalar ${once} adet ${onceTutar} idi, şimdi ${simdi} adet ${simdiTutar}`,
    degisti: (neler: string) => `Kapanıştan sonra değişti: ${neler}.`,
  },
  en: {
    aySecin: "Choose a month",
    bitmedi: (ay) => `${ay} isn’t over yet; only a finished month can be closed`,
    zatenKapali: (ay) => `${ay} is already closed`,
    faturalar: (once, onceTutar, simdi, simdiTutar) => `invoices from ${once} (${onceTutar}) to ${simdi} (${simdiTutar})`,
    harcamalar: (once, onceTutar, simdi, simdiTutar) => `expenses from ${once} (${onceTutar}) to ${simdi} (${simdiTutar})`,
    degisti: (neler) => `Changed since closing: ${neler}.`,
  },
});

/** Dönem kapanışının eylemlerinin retleri (src/server/actions/closed-period.ts) ve ortak kilidin iletisi (src/server/closed-period.ts › PERIOD_BUSY_TEXT) */
export const donemHataMetin = katalog("dönem kapanışının iletileri", {
  tr: {
    gerekceKisa: "Neden açtığınızı kısaca yazın",
    gerekceUzun: "Gerekçe çok uzun",
    zatenAcik: (ay: string) => `${ay} zaten açık; sayfayı yenileyin`,
    kayitYok: "Kayıt bulunamadı; silinmiş olabilir. Sayfayı yenileyin.",
    beklemiyor: "Bu kayıt artık beklemiyor (karar verilmiş ya da dönem açılmış); sayfayı yenileyin",
    mesgul: "Şu an panelde kayıt yazılıyor; birkaç saniye sonra yeniden deneyin",
  },
  en: {
    gerekceKisa: "Briefly write why you are reopening it",
    gerekceUzun: "The reason is too long",
    zatenAcik: (ay) => `${ay} is already open; refresh the page`,
    kayitYok: "Entry not found; it may have been deleted. Refresh the page.",
    beklemiyor: "This record is no longer waiting (a decision was made or the period was reopened); refresh the page",
    mesgul: "Something is being saved in the panel right now; try again in a few seconds",
  },
});
hatalariKaydet(donemHataMetin);
