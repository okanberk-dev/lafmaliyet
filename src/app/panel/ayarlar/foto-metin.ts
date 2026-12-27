/** Ayarlar › Fotoğraftan okuma: kart, okuma formu, fatura kalemi önerisi ve içgörü özeti (docs/DIL.md). Tutar, boyut ve model adı biçimlenmiş gelir */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const fotoKartMetin = katalog("fotoğraftan okuma kartı", {
  tr: {
    baslik: "Fotoğraftan okuma",
    aciklama: "Z raporu, POS fişi, kasadan çıkan fişler ve faturanın paket boyu fotoğraftan okunur (Claude). Okunanlar kaydedilmeden önce kontrol edilir.",
    buAy: "Bu ay:",
    okuma: (n: string, tutar: string) => `${n} okuma · ${tutar}`,
    bugun: "Bugün:",
    kalemEtiketi: "Fatura kalemi önerisi:",
    kapali: "Fotoğraftan okuma bu ortamda kapalı",
    kapaliTeknik: "Bu ortamda ANTHROPIC_API_KEY yok; okuma kapalı. Canlıda Vercel ortam değişkenine eklenir (docs/FOTOGRAF.md).",
    modeller: (ilk: string, ikinci: string) =>
      `AsilPOS gününün gün sonu fotoğrafı önce ${ilk} ile okunur; okunuş eksik, tutarsız ya da AsilPOS'tan farklıysa bir kez ${ikinci} ile. Yapay zekâ kapalı, kurulu değil ya da sınırdaysa fotoğraf panelde kodla okunur (OCR; Anthropic'e gitmez).`,
    depo: (o: { adet: string; boyut: string; kasaAy: number; fisAy: number; yer: string }) =>
      `Fotoğraflar: ${o.adet} adet · ${o.boyut} · kasa ${o.kasaAy} ay, fiş ${o.fisAy} ay saklanır · ${o.yer}`,
    yer: { blob: "Vercel Blob (özel)", klasor: "Yerel klasör (.data/photos)" },
    depoYok: "Fotoğraf deposu kurulu değil (BLOB_READ_WRITE_TOKEN): fotoğraf düğmeleri görünmez.",
    depoDoluyor: "Fotoğraf deposu 1 GB sınırına yaklaşıyor",
    gizlilik:
      "Okumak için fotoğraf ya da faturanın PDF'i Anthropic'e (ABD) gider; okunan sonuç panelde saklanır. Fotoğraf ve PDF panelde de durur (PDF, Faturayı aç'taki gibi faturanın belgesi olarak). Şahıs firmasının faturasında kişinin adı ve TC kimlik numarası olabilir: istemezseniz okumayı kapatın. Anthropic dolar üzerinden faturalar; tutarlar yaklaşık.",
    okumaFormu: {
      aciklama: "Kapalıyken fotoğraf yine eklenir, rakamlar elle yazılır; fatura da okunmaz.",
      sinir: "Günde en çok",
      sinirNotu: "Sınır dolunca o gün okuma durur.",
      sinirHatasi: "Günde en çok: 0 ile 500 arası bir tam sayı yazın",
      kaydet: "Kaydet",
      kaydediliyor: "Kaydediliyor…",
      acildi: "Fotoğraftan okuma açık",
      kapandi: "Fotoğraftan okuma kapalı",
      gunde: (n: number) => `Günde en çok ${n} okuma`,
    },
    kalem: {
      baslik: "Fatura kalemi önerisi",
      aciklama: "Bağlanmamış fatura kalemine hammadde, paket çarpanı ve birim fiyat önerir (Claude). Siz Uygula demedikçe hiçbir şey yazılmaz.",
      acildi: "Fatura kalemi önerisi açık",
      kapandi: "Fatura kalemi önerisi kapalı",
    },
    icgoru: {
      baslik: "İçgörü özeti",
      aciklama: "İçgörülerden günde bir kez kısa sabah özeti yazar (Claude Haiku; ayda en çok 1 $). Kişi adı ve maaş gitmez.",
      acildi: "İçgörü özeti açık",
      kapandi: "İçgörü özeti kapalı",
    },
  },
  en: {
    baslik: "Reading from photos",
    aciklama: "Z reports, card terminal slips, cash-out receipts and the pack size on an invoice are read from photos (Claude). You check what was read before it is saved.",
    buAy: "This month:",
    okuma: (n, tutar) => `${cogul(n, "reading", "readings")} · ${tutar}`,
    bugun: "Today:",
    kalemEtiketi: "Suggestions for invoice lines:",
    kapali: "Reading from photos is off in this environment",
    kapaliTeknik: "There is no ANTHROPIC_API_KEY in this environment, so reading is off. For the live panel it is added to the environment variables in Vercel (docs/FOTOGRAF.md).",
    modeller: (ilk, ikinci) =>
      `The end-of-day photo of an AsilPOS day is read with ${ilk} first; if the reading is incomplete, doesn’t add up or differs from AsilPOS, it is read once more with ${ikinci}. If AI is off, not set up or at its limit, the photo is read by code in the panel (OCR; it isn’t sent to Anthropic).`,
    depo: (o) => `${cogul(o.adet, "photo", "photos")} · ${o.boyut} · till photos are kept for ${cogul(o.kasaAy, "month", "months")}, receipts for ${cogul(o.fisAy, "month", "months")} · ${o.yer}`,
    yer: { blob: "Vercel Blob (private)", klasor: "Local folder (.data/photos)" },
    depoYok: "Photo storage isn’t set up (BLOB_READ_WRITE_TOKEN): the photo buttons aren’t shown.",
    depoDoluyor: "Photo storage is getting close to its 1 GB limit",
    gizlilik:
      "To be read, the photo or the invoice’s PDF is sent to Anthropic (USA); the result is kept in the panel. The photo and the PDF are kept in the panel too (the PDF as the invoice’s document, as in Open invoice). A sole trader’s invoice can show the person’s name and Turkish ID number: if you don’t want this, turn reading off. Anthropic bills in dollars; the amounts are approximate.",
    okumaFormu: {
      aciklama: "While it is off, photos can still be added and the figures are entered by hand; invoices aren’t read either.",
      sinir: "At most per day",
      sinirNotu: "Once the limit is reached, reading stops for that day.",
      sinirHatasi: "At most per day: enter a whole number between 0 and 500",
      kaydet: "Save",
      kaydediliyor: "Saving…",
      acildi: "Reading from photos is on",
      kapandi: "Reading from photos is off",
      gunde: (n) => `At most ${cogul(n, "reading", "readings")} a day`,
    },
    kalem: {
      baslik: "Suggestions for invoice lines",
      aciklama: "Suggests an ingredient, pack multiplier and unit price for an invoice line that isn’t linked yet (Claude). Nothing is saved until you press Apply.",
      acildi: "Suggestions for invoice lines are on",
      kapandi: "Suggestions for invoice lines are off",
    },
    icgoru: {
      baslik: "Insight summary",
      aciklama: "Writes a short morning summary from the insights once a day (Claude Haiku; 1 $ a month at most). Names and salaries aren’t sent.",
      acildi: "Insight summary is on",
      kapandi: "Insight summary is off",
    },
  },
});
