/** Kurulum bağlantısının hata sayfaları (src/server/asilpos/indir-route.ts): oturumsuz, giriş diliyle */

import { katalog } from "@/lib/dil/katalog";

export const indirMetin = katalog("kurulum bağlantısı", {
  tr: {
    gecersiz: { baslik: "Bağlantı geçersiz", not: "Kurulum bağlantısı eksik ya da bozuk. E-postadaki bağlantıyı yeniden açın." },
    eski: {
      baslik: "Bağlantı artık geçerli değil",
      not: "Bu kurulum bağlantısı kullanılmış, yenisiyle değiştirilmiş ya da süresi dolmuş. Panelde Hesabım sayfasındaki güncel bağlantıyı kullanın ya da yöneticiden yenisini isteyin.",
    },
    alinamadi: { baslik: "Kurucu şu an alınamadı", not: "AsilPOS kurucusu indirilemedi. Birkaç dakika sonra bağlantıyı yeniden açın." },
  },
  en: {
    gecersiz: { baslik: "The link isn’t valid", not: "The installation link is incomplete or broken. Open the link in the email again." },
    eski: {
      baslik: "The link is no longer valid",
      not: "This installation link has been used, replaced with a new one or has expired. Use the current link on the My account page in the panel, or ask an admin for a new one.",
    },
    alinamadi: { baslik: "Couldn’t get the installer just now", not: "The AsilPOS installer couldn’t be downloaded. Open the link again in a few minutes." },
  },
});
