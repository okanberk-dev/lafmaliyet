/**
 * Yönetim konsolu › Yöneticiler'in saf metinleri: "E-posta gönderimi" kartı (src/lib/eposta-durumu.ts) ve parola kurtarma
 * kodlarının indirilen, kopyalanan, yazdırılan sayfası (src/lib/parola-kodlari-metni.ts). Resend ve Vercel ekranlarındaki
 * adlar iki dilde aynı yazılır
 */

import { katalog } from "./dil/katalog";

/** Türkçe adımlar ve liste docs/DEPLOY.md › E-posta gönderimini açmak'takiyle aynı (tests/parola-kurtarma.test.ts) */
export const epostaDurumuMetin = katalog("e-posta gönderimi", {
  tr: {
    kapaliyken: [
      "\"Parolamı unuttum\" ile e-postayla parola sıfırlama bağlantısı",
      "Giriş bilgilerini, davet ve sıfırlama bağlantısını e-postayla gönderme (kopyala ve WhatsApp çalışır)",
      "Yeni cihazdan giriş, hesap kilidi ve parola kurtarma kodu kullanıldı uyarıları",
      "Sabah e-postası ve haftalık özet",
      "Kasa raporu ve gün sonu e-postaları",
      "Ödeme, kontrol listesi ve karaoke hatırlatma e-postaları",
      "Kasa kurulum bağlantısını e-postayla gönderme",
      "Vardiya, kasa açılışı ve Claude bağlantısı e-posta bildirimleri",
    ],
    /** `gonderen`: örnek EMAIL_FROM değeri (veridir) */
    adimlar: (gonderen: string): readonly string[] => [
      "Resend hesabına girin (resend.com; laffogato.net sitesinin kullandığı hesap varsa o, yoksa yeni hesap açın).",
      "Resend › Domains: laffogato.net \"Verified\" değilse Add Domain ile ekleyin; verilen DNS kayıtlarını alan adının DNS yönetimine girin ve doğrulanmasını bekleyin.",
      "Resend › API Keys › Create API Key: yalnız gönderme izniyle bir anahtar oluşturun ve kopyalayın (bir kez gösterilir).",
      `Vercel › proje › Settings › Environment Variables: Production için RESEND_API_KEY (anahtar) ve EMAIL_FROM (ör. ${gonderen}) ekleyin.`,
      "Vercel › Deployments › son Production yayını › ⋯ › Redeploy: değişkenler yeniden yayından sonra geçerli olur.",
      "Yönetim konsolu › Yöneticiler › E-posta gönderimi \"Açık\" der; giriş sayfasındaki \"Parolamı unuttum\" ile kendinize bir sıfırlama e-postası göndererek deneyin.",
    ],
    acik: "Açık",
    kapali: "Kapalı",
    acikOzet: "Panel e-posta gönderebiliyor: parola sıfırlama, güvenlik uyarıları, sabah e-postası ve raporlar gidiyor.",
    kapaliOzet: "Panel e-posta gönderemiyor (RESEND_API_KEY tanımlı değil). Şunlar çalışmaz:",
    gonderenVar: "Gönderen adresi ortamda tanımlı (EMAIL_FROM).",
    /** `adres`: hiçbiri tanımlı değilken kullanılan adres */
    gonderenYok: (adres: string) => `Gönderen adresi ortamda tanımlı değil (EMAIL_FROM): Ödemeler & hatırlatıcılar › Gönderim ayarları'ndaki adres, o da yoksa ${adres} kullanılır.`,
  },
  en: {
    kapaliyken: [
      "Password reset link by email with “I forgot my password”",
      "Sending sign-in details, invitation links and reset links by email (copy and WhatsApp work)",
      "Alerts for a sign-in from a new device, a locked account and a used password recovery code",
      "The morning email and the weekly summary",
      "Cash report and end of day emails",
      "Payment, checklist and karaoke reminder emails",
      "Sending the till’s setup link by email",
      "Email notifications for shifts, till opening and the Claude connection",
    ],
    adimlar: (gonderen) => [
      "Sign in to Resend (resend.com; use the account of the laffogato.net website if there is one, otherwise open a new account).",
      "Resend › Domains: if laffogato.net isn’t “Verified”, add it with Add Domain; enter the DNS records you are given in the domain’s DNS settings and wait until they are verified.",
      "Resend › API Keys › Create API Key: create a key with sending permission only and copy it (it is shown once).",
      `Vercel › project › Settings › Environment Variables: add RESEND_API_KEY (the key) and EMAIL_FROM (e.g. ${gonderen}) for Production.`,
      "Vercel › Deployments › latest Production deployment › ⋯ › Redeploy: the variables work after the panel is published again.",
      "Management console › Admins › Email sending then says “On”; try it by sending yourself a reset email with “I forgot my password” on the sign-in page.",
    ],
    acik: "On",
    kapali: "Off",
    acikOzet: "The panel can send email: password resets, security alerts, the morning email and reports are being sent.",
    kapaliOzet: "The panel can’t send email (RESEND_API_KEY isn’t set). These don’t work:",
    gonderenVar: "The sender address is set on the server (EMAIL_FROM).",
    gonderenYok: (adres) => `The sender address isn’t set on the server (EMAIL_FROM): the address in Payments › Sending settings is used, or ${adres} if there is none.`,
  },
});

export const parolaKodlariMetin = katalog("parola kurtarma kodlarının sayfası", {
  tr: {
    baslik: "Asil yönetim paneli: parola kurtarma kodları",
    hesap: (email: string) => `Hesap: ${email}`,
    kullanim: "Parolanızı unutursanız Yönetim konsolunun giriş sayfasındaki \"Parolamı unuttum\" ile bu kodlardan biriyle yeni parola belirleyin.",
    not: "Her kod bir kez çalışır. Yeni kodlar oluşturulunca bunlar geçersiz olur. Güvenli bir yerde saklayın.",
  },
  en: {
    baslik: "Asil admin panel: password recovery codes",
    hesap: (email) => `Account: ${email}`,
    kullanim: "If you forget your password, set a new one with one of these codes: choose “I forgot my password” on the Management console’s sign-in page.",
    not: "Each code works once. When you create new codes, these stop working. Keep them in a safe place.",
  },
});
