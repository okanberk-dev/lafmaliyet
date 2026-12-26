/**
 * Claude bağlantısının onay ekranı (src/lib/mcp/oauth.ts › consentLines) ve yetki adresinin hata sayfası
 * (src/server/mcp/http.ts › oauthErrorPage). Hata metinlerinin Türkçesi `checkAuthorize`te durur, İngilizcesi hata
 * kayıt defterinden okunur (src/lib/dil/hata.ts).
 */

import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

type Uclu = readonly [string, string, string];

export const onayMetin = katalog("bağlantı onayı", {
  tr: {
    baslik: "Claude panelinize bağlanmak istiyor",
    istek: ["İstek ", " adresinden geliyor."] as readonly [string, string],
    kendiniTanitiyor: (ad: string) => `Uygulama kendini “${ad}” olarak tanıtıyor.`,
    neYapabilir: "Claude neler yapabilir?",
    yapabilir: [
      "Maliyet, kâr, satış, zayi ve ikram, karaoke, fatura, tedarikçi, ödeme ve kasa verilerinizi okuyabilir.",
      "Panelde hiçbir şeyi değiştiremez, silemez, ödendi işaretleyemez.",
      "Parolalar, e-posta adresleri, IBAN ve telefon gibi bilgiler gönderilmez.",
    ] as Uclu,
    gecerlilik: (gun: number): Uclu => ["Bağlantı ", `${gun} gün`, " geçerli. İstediğiniz zaman Hesabım › Bağlı uygulamalar'dan kaldırabilirsiniz."],
    uyari: ["Bu isteği siz başlatmadıysanız (Claude'da az önce “Bağlan”a siz dokunmadıysanız) ", "Reddet", "'e dokunun."] as Uclu,
    localhost: "Bu istek bu bilgisayardaki bir programdan geliyor (localhost). Claude Code ya da MCP Inspector'ı siz başlatmadıysanız Reddet'e dokunun.",
    ikiAdim: "İki adımlı doğrulama kapalı. Hesabım'dan açmanız önerilir.",
    paneleGit: "Panele git",
    urun: "Asil yönetim paneli",
  },
  en: {
    baslik: "Claude wants to connect to your panel",
    istek: ["The request comes from ", "."],
    kendiniTanitiyor: (ad) => `The app calls itself “${ad}”.`,
    neYapabilir: "What can Claude do?",
    yapabilir: [
      "It can read your cost, profit, sales, waste and comp, karaoke, invoice, supplier, payment and till data.",
      "It can’t change, delete or mark anything as paid in the panel.",
      "Passwords, email addresses, IBANs, phone numbers and the like are not sent.",
    ],
    gecerlilik: (gun) => ["The connection is valid for ", `${gun} days`, ". You can remove it at any time in My account › Connected apps."],
    uyari: ["If you didn’t start this request (you didn’t just press “Connect” in Claude), press ", "Decline", "."],
    localhost: "This request comes from a program on this computer (localhost). If you didn’t start Claude Code or MCP Inspector yourself, press Decline.",
    ikiAdim: "2-step verification is off. We recommend turning it on in My account.",
    paneleGit: "Go to the panel",
    urun: "Asil management panel",
  },
});

/** Yetki sayfasının ve onay eylemlerinin iletileri */
export const onayHata = katalog("bağlantı hataları", {
  tr: {
    cokDeneme: "Çok fazla deneme",
    cokDenemeNot: "Çok fazla deneme. Birkaç dakika sonra yeniden deneyin.",
    taninmadi: "Uygulama tanınmadı",
    taninmadiNot: "Bu bağlantı isteği tanınan bir uygulamadan gelmiyor. Claude'a dönüp bağlayıcının yanındaki “Bağlan”a yeniden dokunun.",
    gecersiz: "Bağlantı isteği geçersiz",
    cokKez: "İstekte aynı bilgi birden çok kez var.",
    donusAdresi: "Dönüş adresi bu uygulamaya ait değil ya da izin verilmiyor. Claude'a dönüp yeniden deneyin.",
    istekGecersiz: "Bağlantı isteği geçersiz; Claude'dan yeniden deneyin.",
    oturum: "Oturumunuz kapanmış; sayfayı yenileyip yeniden giriş yapın.",
    kapali: "Claude bağlantısı şu an kapalı.",
    yalnizYonetici: "Bu bağlantıyı yalnız yönetici kurabilir.",
    cokUygulama: "Çok fazla bağlı uygulama var; Hesabım'dan eskileri kaldırın.",
    bulunamadi: "Bağlantı bulunamadı",
  },
  en: {
    cokDeneme: "Too many attempts",
    cokDenemeNot: "Too many attempts. Try again in a few minutes.",
    taninmadi: "App not recognised",
    taninmadiNot: "This connection request doesn’t come from an app we recognise. Go back to Claude and press “Connect” next to the connector again.",
    gecersiz: "The connection request isn’t valid",
    cokKez: "The request contains the same information more than once.",
    donusAdresi: "The return address doesn’t belong to this app or isn’t allowed. Go back to Claude and try again.",
    istekGecersiz: "The connection request isn’t valid; try again from Claude.",
    oturum: "Your session has ended; refresh the page and sign in again.",
    kapali: "The Claude connection is off at the moment.",
    yalnizYonetici: "Only an admin can make this connection.",
    cokUygulama: "There are too many connected apps; remove the old ones in My account.",
    bulunamadi: "Connection not found",
  },
});
hatalariKaydet(onayHata);
