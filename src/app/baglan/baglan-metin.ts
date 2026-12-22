/** Claude bağlantısının onay ekranı (/baglan) ve yetki sayfasının hataları (/oauth/authorize) */

import { katalog } from "@/lib/dil/katalog";

export const baglanMetin = katalog("bağlan", {
  tr: {
    baslik: "Claude bağlantısı",
    sayfa: {
      gecersiz: "Bağlantı isteği geçersiz",
      gecersizNot: "Bu isteğin süresi doldu ya da bağlantı bozuk. Claude'a dönüp bağlayıcının yanındaki “Bağlan”a yeniden dokunun.",
      paneleGit: "Panele git",
      yalnizYonetici: "Bu bağlantıyı yalnız yönetici kurabilir",
      yalnizYoneticiNot: "Claude'dan panele soru sormak için yönetici hesabıyla giriş yapın.",
      paneleDon: "Panele dön",
      reddetDon: "Reddet ve Claude'a dön",
      cokUygulama: "Çok fazla bağlı uygulama",
      cokUygulamaNot: "Hesabım › Bağlı uygulamalar'dan kullanmadıklarınızı kaldırıp yeniden deneyin.",
      hesabima: "Hesabım'a git",
    },
    form: {
      reddedildi: "Reddedildi. Claude'a dönülüyor…",
      donuluyor: "Claude'a dönülüyor…",
      hesap: "Hesap:",
      parolaniz: "Parolanız",
      reddet: "Reddet",
      bekleyin: "Bekleyin…",
      izinVer: "İzin ver",
    },
  },
  en: {
    baslik: "Claude connection",
    sayfa: {
      gecersiz: "The connection request isn’t valid",
      gecersizNot: "This request has expired or the link is broken. Go back to Claude and press “Connect” next to the connector again.",
      paneleGit: "Go to the panel",
      yalnizYonetici: "Only an admin can make this connection",
      yalnizYoneticiNot: "To ask the panel questions from Claude, sign in with an admin account.",
      paneleDon: "Back to the panel",
      reddetDon: "Decline and go back to Claude",
      cokUygulama: "Too many connected apps",
      cokUygulamaNot: "Remove the ones you don’t use in My account › Connected apps and try again.",
      hesabima: "Go to My account",
    },
    form: {
      reddedildi: "Declined. Going back to Claude…",
      donuluyor: "Going back to Claude…",
      hesap: "Account:",
      parolaniz: "Your password",
      reddet: "Decline",
      bekleyin: "Please wait…",
      izinVer: "Allow",
    },
  },
});
