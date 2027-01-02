/** Panel asistanının ucundan kişiye dönen retler ve servis hataları (src/server/ai/run.ts, src/server/ai/assistant/handler.ts) */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const asistanHata = katalog("asistan hataları", {
  tr: {
    servis: {
      nokey: "Asistan bu ortamda kurulu değil (ANTHROPIC_API_KEY yok).",
      off: "Asistan kapalı: Ayarlar › Fotoğraftan okuma kapalıyken Claude'a hiçbir istek gitmez.",
      timeout: "Yanıt çok uzun sürdü. Soruyu daraltıp yeniden deneyin.",
      connection: "Servise ulaşılamadı. İnterneti kontrol edip yeniden deneyin.",
      rate: "Servis şu an yoğun. Biraz sonra yeniden deneyin.",
      overloaded: "Servis şu an yanıt vermiyor. Biraz sonra yeniden deneyin.",
      auth: "Servisin anahtarı geçersiz (ANTHROPIC_API_KEY); Vercel'deki anahtarı kontrol edin.",
      billing: "Servisin kredisi bitmiş; Anthropic hesabını kontrol edin.",
      toolarge: "Konuşma çok uzadı; Yeni sohbet başlatıp yeniden sorun.",
      badrequest: "Servis isteği kabul etmedi; Yeni sohbet başlatıp yeniden deneyin.",
      refusal: "Bu soruyu yanıtlayamıyorum; başka sözcüklerle sorabilirsiniz.",
      incomplete: "Yanıt yarım kaldı. Yeniden deneyin.",
      invalid: "Yanıt anlaşılamadı. Yeniden deneyin.",
    },
    sinir: (n: number | string) => `Bugünkü soru sınırı doldu (${n}); yarın yeniden açılır.`,
    derin: (agirlik: number, kalan: number) => `Derin analiz ${agirlik} soru sayılır; bugün ${kalan} soru hakkı kaldı. Derin analizi kapatıp sorun.`,
    bulunamadi: "Bulunamadı",
    gecersizIstek: "Geçersiz istek",
    oturum: "Oturum kapanmış; sayfayı yenileyip yeniden giriş yapın.",
    /** Soru sürerken hesap kapandı ya da rolü, şubeleri değişti (OturumDegisti): kişi hâlâ girişli olabilir */
    hesapDegisti: "Yanıt sürerken hesabınızın yetkisi değişti; sayfayı yenileyip yeniden sorun.",
    rol: "Panel asistanı yalnız yönetici ve müdür içindir.",
    fisYonetici: "Fiş fotoğrafı yalnız yöneticinin asistanında okunur.",
    fisKapali: "Fiş fotoğrafı bu kurulumda eklenemiyor.",
    beklenmeyen: "Beklenmeyen bir hata oldu. Yeniden deneyin.",
  },
  en: {
    servis: {
      nokey: "The assistant isn’t set up in this environment (no ANTHROPIC_API_KEY).",
      off: "The assistant is off: while Settings › Reading from photos is off, no request goes to Claude.",
      timeout: "The answer took too long. Narrow the question and try again.",
      connection: "The service couldn’t be reached. Check your internet connection and try again.",
      rate: "The service is busy right now. Try again in a little while.",
      overloaded: "The service isn’t responding right now. Try again in a little while.",
      auth: "The service key isn’t valid (ANTHROPIC_API_KEY); check the key in Vercel.",
      billing: "The service has run out of credit; check the Anthropic account.",
      toolarge: "The conversation has become too long; start a New chat and ask again.",
      badrequest: "The service didn’t accept the request; start a New chat and try again.",
      refusal: "I can’t answer this question; you can ask it in other words.",
      incomplete: "The answer was cut short. Please try again.",
      invalid: "The answer couldn’t be read. Please try again.",
    },
    sinir: (n) => `Today’s question limit is reached (${n}); it opens again tomorrow.`,
    derin: (agirlik, kalan) => `Deep analysis counts as ${cogul(agirlik, "question", "questions")}; you have ${cogul(kalan, "question", "questions")} left today. Turn deep analysis off and ask.`,
    bulunamadi: "Not found",
    gecersizIstek: "Invalid request",
    oturum: "You’ve been signed out; refresh the page and sign in again.",
    hesapDegisti: "Your account’s access changed while the answer was coming in; refresh the page and ask again.",
    rol: "The panel assistant is only for admins and managers.",
    fisYonetici: "Receipt photos are only read in an admin’s assistant.",
    fisKapali: "Receipt photos can’t be added in this installation.",
    beklenmeyen: "Something unexpected went wrong. Please try again.",
  },
});
