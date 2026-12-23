/** Fatura kalemine yapay zekâ önerisinin iletileri: servis hataları (src/server/ai/run.ts) ve Uygula'nın retleri */

import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const kalemOneriHata = katalog("fatura kalemi önerisi hataları", {
  tr: {
    nokey: "Yapay zekâ önerisi bu ortamda kurulu değil; elle bağlayın.",
    off: "Fatura kalemi önerisi kapalı (Ayarlar › Fotoğraftan okuma); elle bağlayın.",
    timeout: "Yanıt çok uzun sürdü. Yeniden deneyin ya da elle bağlayın.",
    connection: "Servise ulaşılamadı. İnterneti kontrol edip yeniden deneyin.",
    rate: "Servis şu an yoğun. Biraz sonra yeniden deneyin.",
    overloaded: "Servis şu an yanıt vermiyor. Biraz sonra yeniden deneyin.",
    auth: "Servisin anahtarı geçersiz (ANTHROPIC_API_KEY); elle bağlayın.",
    billing: "Servisin kredisi bitmiş; elle bağlayın.",
    toolarge: "İstek çok büyük; yöneticiye haber verin.",
    badrequest: "Servis isteği kabul etmedi; elle bağlayın.",
    refusal: "Bu kalem için öneri alınamadı; elle bağlayın.",
    incomplete: "Yanıt yarım kaldı. Yeniden deneyin.",
    invalid: "Yanıt anlaşılamadı; elle bağlayın.",
    busy: "Bu kalem için öneri zaten soruluyor; biraz sonra sayfayı yenileyin.",
    cap: (sinir: string | number) => `Fatura kalemi önerisinin bugünkü sınırı doldu (${sinir} çağrı); elle bağlayın.`,
    bulunamadi: "Bu kalem faturalarda bulunamadı; sayfayı yenileyin.",
    oneriYok: "Bu kalem için uygulanacak öneri yok.",
    uygulanamiyor: "Öneri uygulanamıyor (hammadde ya da çarpan eksik); elle bağlayın.",
  },
  en: {
    nokey: "AI suggestions aren’t set up in this environment; link the line by hand.",
    off: "Suggestions for invoice lines are off (Settings › Reading from photos); link the line by hand.",
    timeout: "The answer took too long. Try again or link the line by hand.",
    connection: "The service can’t be reached. Check the internet and try again.",
    rate: "The service is busy right now. Try again shortly.",
    overloaded: "The service isn’t responding right now. Try again shortly.",
    auth: "The service’s key isn’t valid (ANTHROPIC_API_KEY); link the line by hand.",
    billing: "The service has run out of credit; link the line by hand.",
    toolarge: "The request is too large; tell your admin.",
    badrequest: "The service rejected the request; link the line by hand.",
    refusal: "No suggestion could be given for this line; link it by hand.",
    incomplete: "The answer was cut short. Try again.",
    invalid: "The answer couldn’t be understood; link the line by hand.",
    busy: "A suggestion for this line is already being asked for; refresh the page shortly.",
    cap: (sinir) => `Today’s limit for invoice line suggestions is used up (${sinir} calls); link the line by hand.`,
    bulunamadi: "This line was not found on the invoices; refresh the page.",
    oneriYok: "There is no suggestion to apply for this line.",
    uygulanamiyor: "The suggestion can’t be applied (the ingredient or the multiplier is missing); link the line by hand.",
  },
});
hatalariKaydet(kalemOneriHata);
