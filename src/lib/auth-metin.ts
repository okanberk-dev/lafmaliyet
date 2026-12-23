/**
 * Giriş, parola, iki adımlı doğrulama ve hesap eylemlerinin iletileri (docs/DIL.md › Hata iletileri). Türkçeleri kendi
 * yerlerinde sabit olarak durur (src/server/auth, src/lib/step-up.ts…); burada aynıları İngilizceleriyle kayıt defterine
 * yazılır, ileti kişinin dilinde `cozHata` ile okunur. Türkçesi değişen iletinin karşılığı tests/dil-auth.test.ts'te
 * kırılır.
 */

import { hatalariKaydet, hataKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";

export const authMetin = katalog("giriş ve hesap iletileri", {
  tr: {
    ad: "Ad",
    giris: {
      eposta: "Geçerli bir e-posta girin",
      parolaGerekli: "Parola gerekli",
      hatali: "E-posta ya da parola hatalı",
      cokDeneme: "Çok fazla deneme yapıldı. 15 dakika sonra yeniden deneyin.",
      sureDoldu: "Süre doldu, yeniden giriş yapın.",
      koduGirin: "Kodu girin",
      acilamadi: "Oturum açılamadı, yeniden giriş yapın.",
      mudurSubesiz: "Müdür hesabınızın şubesi seçili değil ya da şube kapalı. Yöneticiden Kullanıcılar & roller'de şubenizi seçmesini isteyin.",
      personelSubesiKapali: "Hesabınızın şubesi kapalı: mağaza ve yurt dışı şubelerinin hesabı yalnız kendi şubesinde açılır. Yöneticiden Kullanıcılar & roller'de şubenizi değiştirmesini isteyin.",
      kodGecersiz: "Kod geçersiz ya da süresi geçmiş. Uygulamadaki güncel kodu girin.",
      kurtarmaKoduGecersiz: "Kurtarma kodu geçersiz ya da daha önce kullanılmış. Her kod bir kez çalışır; kullanmadığınız bir kodu girin.",
      konsolKurulum: "İki adımlı doğrulama zorunlu. Önce Asil yönetim paneline girip kurun, sonra buradan girin.",
    },
    unuttum: {
      gonderildi: "Bu e-posta kayıtlıysa parola sıfırlama bağlantısı gönderildi. Gelen kutunuza (ve istenmeyen klasörüne) bakın; bağlantı 2 saat geçerli.",
      kapali:
        "Bu panelde e-posta gönderimi kapalı. Asıl yöneticiyseniz parolanızı Yönetim konsolunun giriş sayfasındaki \"Parolamı unuttum\" ile parola kurtarma kodunuzla yenileyin. Öteki hesaplarda yöneticiniz Kullanıcılar › Giriş bağlantısı ile size tek kullanımlık bir bağlantı iletir.",
      cokIstek: "Çok fazla istek yapıldı. Biraz sonra yeniden deneyin.",
      kurtarmaKoduYok: "Parola kurtarma kodunu girin",
      yenilenemedi: "Parola yenilenemedi. E-postayı ve parola kurtarma kodunu denetleyin; iki adımlı doğrulamanız açıksa uygulamadaki kodu (ya da iki adımlı kurtarma kodunu) da girin.",
    },
    parola: {
      enAz: "Parola en az 8 karakter olmalı",
      enFazla: "Parola en fazla 200 karakter olabilir",
      kolay: "Bu parola çok kolay tahmin edilir; kelime, sayı ve işaret karışık daha uzun bir parola seçin",
      kafeAdi: "Parolada kafenin adı olmasın",
      epostaIcermesin: "Parola e-posta adresinizi içermesin",
      ikiParola: "İki parola aynı değil",
      yeniParolalar: "Yeni parolalar aynı değil",
      mevcutHatali: "Mevcut parola hatalı",
    },
    onay: {
      gerekli: "Bu işlem için kendi parolanızı girin",
      girin: "Parolanızı girin",
      hatali: "Parola hatalı",
      cokHatali: "Çok fazla hatalı parola. 15 dakika sonra yeniden deneyin.",
    },
    ikiAdim: {
      kapatmaKoduYok: "Doğrulama uygulamasındaki kodu ya da bir kurtarma kodunu girin",
      cokHataliKod: "Çok fazla hatalı kod. 15 dakika sonra yeniden deneyin.",
      zatenAcik: "İki adımlı doğrulama zaten açık",
      onceBaslatin: "Önce kurulumu başlatın",
      kodTutmadi: "Kod tutmadı. Telefonun saati doğru mu? Uygulamadaki güncel kodu girin.",
      kapali: "İki adımlı doğrulama kapalı",
      sureDoldu: "Kurulumun süresi doldu (15 dakika). İki adımlı doğrulamayı yeniden açın.",
      durduruldu: "Kod 5 kez tutmadı; güvenlik için kurulum durduruldu. İki adımlı doğrulamayı yeniden açın.",
      buHesaptaZorunlu: "Bu hesapta zorunlu",
      istegeBagli: "İsteğe bağlı",
      zorunlu: "Yönetici ve müdür hesaplarında iki adımlı doğrulama zorunludur. Kurulum bitince panel açılır.",
      kapatmaNotu:
        "Yönetici ve müdür hesaplarında iki adımlı doğrulama zorunludur: kapatınca panel yerine kurulum ekranı açılır, yeniden kurana kadar paneli kullanamazsınız (telefon değiştirirken böyle yapılır).",
    },
    hesap: {
      onayParolasi: "Değişikliği onaylamak için parolanızı girin",
      epostaKayitli: "Bu e-posta başka bir kullanıcıda kayıtlı",
      adKayitli: "Bu ad başka bir kullanıcıda kayıtlı; ayırt edilecek bir ad yazın (ör. soyadının baş harfiyle)",
      epostaOlamaz: "Bu adres giriş e-postanız olamaz; başka bir adres yazın ya da yöneticiye sorun.",
      epostaListede: "Giriş e-postanız bildirim listesinde; değiştirmek için yöneticiye yazın.",
      asilEpostaVerilemez: "Bu adres asıl yöneticinin; başka bir hesaba verilemez",
      asilEpostaSabit:
        "Asıl yöneticinin e-postası buradan değişmez: asıl yönetici yetkisi bu adrese bağlıdır. Değiştirmek için yazılımcınız önce hesabın adresini komut satırından değiştirir, sonra Vercel'de LADMIN_ANA_ADMIN yeni adrese çevrilip panel yeniden yayınlanır; arada asıl yönetici işleri kapalı kalır.",
      subeyeBagli: "Hesabınız şubenize bağlı",
      uzaktanBekleniyor: "Uzaktan için şube anahtarı bekleniyor",
    },
    kurulum: {
      bekliyor: "Kurulum bekliyor",
      kuruldu: "Kasa kuruldu",
      sureDoldu: "Süresi doldu",
      iptal: "İptal edildi",
    },
  },
  en: {
    ad: "Name",
    giris: {
      eposta: "Enter a valid email",
      parolaGerekli: "Password is required",
      hatali: "The email or password is wrong",
      cokDeneme: "Too many attempts. Try again in 15 minutes.",
      sureDoldu: "Time’s up; sign in again.",
      koduGirin: "Enter the code",
      acilamadi: "Couldn’t sign you in; sign in again.",
      mudurSubesiz: "Your manager account has no branch selected, or the branch is closed. Ask your admin to select your branch in Users & roles.",
      personelSubesiKapali: "Your account’s branch is closed: accounts of stores and branches abroad open only at their own branch. Ask your admin to change your branch in Users & roles.",
      kodGecersiz: "The code is wrong or has expired. Enter the current code from the app.",
      kurtarmaKoduGecersiz: "The recovery code is wrong or has already been used. Each code works once; enter one you haven’t used.",
      konsolKurulum: "2-step verification is required. First sign in to the Asil admin panel and set it up, then sign in here.",
    },
    unuttum: {
      gonderildi: "If this email is registered, a password reset link has been sent. Check your inbox (and your spam folder); the link is valid for 2 hours.",
      kapali:
        "Email is off in this panel. If you are the primary admin, renew your password with your password recovery code from “I forgot my password” on the Management console’s sign-in page. For other accounts, your admin sends you a one-time link from Users › Sign-in link.",
      cokIstek: "Too many requests. Try again in a little while.",
      kurtarmaKoduYok: "Enter the password recovery code",
      yenilenemedi: "The password couldn’t be renewed. Check the email and the password recovery code; if your 2-step verification is on, also enter the code from the app (or a 2-step recovery code).",
    },
    parola: {
      enAz: "The password must be at least 8 characters",
      enFazla: "The password can be at most 200 characters",
      kolay: "This password is very easy to guess; choose a longer one that mixes words, numbers and symbols",
      kafeAdi: "The password can’t contain the business’s name",
      epostaIcermesin: "The password can’t contain your email address",
      ikiParola: "The two passwords aren’t the same",
      yeniParolalar: "The new passwords aren’t the same",
      mevcutHatali: "The current password is wrong",
    },
    onay: {
      gerekli: "Enter your own password for this action",
      girin: "Enter your password",
      hatali: "Wrong password",
      cokHatali: "Too many wrong passwords. Try again in 15 minutes.",
    },
    ikiAdim: {
      kapatmaKoduYok: "Enter the code from the authenticator app or a recovery code",
      cokHataliKod: "Too many wrong codes. Try again in 15 minutes.",
      zatenAcik: "2-step verification is already on",
      onceBaslatin: "Start the setup first",
      kodTutmadi: "The code didn’t match. Is the phone’s clock right? Enter the current code from the app.",
      kapali: "2-step verification is off",
      sureDoldu: "The setup has timed out (15 minutes). Turn on 2-step verification again.",
      durduruldu: "The code didn’t match 5 times; the setup was stopped for security. Turn on 2-step verification again.",
      buHesaptaZorunlu: "Required for this account",
      istegeBagli: "Optional",
      zorunlu: "2-step verification is required for admin and manager accounts. The panel opens when the setup is done.",
      kapatmaNotu:
        "2-step verification is required for admin and manager accounts: when you turn it off, the setup screen opens instead of the panel, and you can’t use the panel until you set it up again (this is how you change phones).",
    },
    hesap: {
      onayParolasi: "Enter your password to confirm the change",
      epostaKayitli: "This email is registered to another user",
      adKayitli: "This name is registered to another user; enter a name that can be told apart (for example with the initial of the surname)",
      epostaOlamaz: "This address can’t be your sign-in email; enter another one or ask your admin.",
      epostaListede: "Your sign-in email is in the notification list; write to your admin to change it.",
      asilEpostaVerilemez: "This address belongs to the primary admin; it can’t be given to another account",
      asilEpostaSabit:
        "The primary admin’s email can’t be changed here: the primary admin’s rights are tied to this address. To change it, your developer first changes the account’s address from the command line, then LADMIN_ANA_ADMIN is set to the new address on Vercel and the panel is published again; primary admin actions stay closed in between.",
      subeyeBagli: "Your account is tied to your branch",
      uzaktanBekleniyor: "Waiting for the branch key for remote management",
    },
    kurulum: {
      bekliyor: "Waiting for installation",
      kuruldu: "Till installed",
      sureDoldu: "Expired",
      iptal: "Cancelled",
    },
  },
});

hatalariKaydet(authMetin);

/** Kilidin iletisi: Türkçesini `lockedMessage` kurar (kalan süresiyle), İngilizcesi burada */
export function kilitIletisi(tr: string, kalan: string): string {
  const [n, birim] = kalan.split(" ");
  const sure = birim === "saat" ? `${n} ${n === "1" ? "hour" : "hours"}` : `${n} ${n === "1" ? "minute" : "minutes"}`;
  return hataKaydet({ tr, en: `Too many wrong attempts. Try again in ${sure}.` });
}
