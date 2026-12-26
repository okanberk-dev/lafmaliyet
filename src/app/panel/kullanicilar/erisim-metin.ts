/**
 * Hesap pencerelerinin ortak sözleri: "Giriş bilgileri", parola onayı, bağlantı sorusu, parola alanı. Panelin Kullanıcılar
 * ekranı ve Yönetim konsolu kullanır (konsolun sayfaları dil vermez, Türkçe kalır). Kişiye giden mesaj burada değildir:
 * o kişinin dilinde, src/lib/hesap-eposta-metin.ts
 */

import { katalog } from "@/lib/dil/katalog";

export const erisimMetin = katalog("hesap erişimi", {
  tr: {
    geriDon: "Geri dön",
    kopyala: "Kopyala",
    kopyalandi: "Kopyalandı",
    kopyalanamadi: "Kopyalanamadı; metni basılı tutup elle kopyalayın",
    parolaKopyalandi: "Parola kopyalandı",
    gucluParola: "Güçlü parola oluştur",
    /** "Giriş bilgileri" penceresi (`accessSheetText`) */
    pencere: {
      parola: { baslik: "Giriş bilgileri", aciklama: (ad: string) => `${ad} eklendi. Bu bilgileri kendisine iletin.` },
      parolaVerildi: { baslik: "Giriş bilgileri", aciklama: (ad: string) => `${ad} için parola belirlendi; davet bağlantısı artık çalışmaz. Bu bilgileri kendisine iletin.` },
      parolaDegisti: { baslik: "Yeni giriş bilgileri", aciklama: (ad: string) => `${ad} için yeni parola kaydedildi. Bu bilgileri kendisine iletin.` },
      davet: { baslik: "Davet bağlantısı hazır", aciklama: (ad: string) => `${ad} eklendi. Bağlantıyı iletin; kişi parolasını kendisi belirler.` },
      yeniDavet: { baslik: "Yeni davet bağlantısı", aciklama: (ad: string) => `${ad} için yeni bağlantı oluşturuldu; önceki bağlantı artık çalışmaz. Bunu iletin, kişi parolasını kendisi belirler.` },
      sifirlama: { baslik: "Parola sıfırlama bağlantısı", aciklama: (ad: string) => `${ad} bu bağlantıyla yeni parolasını belirler. Mevcut parolası o zamana kadar çalışmaya devam eder.` },
      yeniSifirlama: { baslik: "Yeni sıfırlama bağlantısı", aciklama: (ad: string) => `${ad} için yeni bağlantı oluşturuldu; önceki bağlantı artık çalışmaz. Mevcut parolası yenisini belirleyene kadar çalışır.` },
    },
    bilgi: {
      adres: { ad: "Panel adresi", kopyala: "Panel adresi kopyala", kopyalandi: "Panel adresi kopyalandı." },
      eposta: { ad: "Giriş e-postası", kopyala: "Giriş e-postası kopyala", kopyalandi: "Giriş e-postası kopyalandı." },
      parola: { ad: "Parola", kopyala: "Parola kopyala", kopyalandi: "Parola kopyalandı." },
      davet: { ad: "Davet bağlantısı", kopyala: "Davet bağlantısı kopyala", kopyalandi: "Davet bağlantısı kopyalandı." },
      sifirlama: { ad: "Sıfırlama bağlantısı", kopyala: "Sıfırlama bağlantısı kopyala", kopyalandi: "Sıfırlama bağlantısı kopyalandı." },
      tekKullanimlik: "Tek kullanımlık",
      tekKullanimlikSon: (son: string) => `Tek kullanımlık · son geçerlilik ${son}`,
    },
    iletilmedi: {
      parola: { uyari: "Parola henüz iletilmedi.", aciklama: "Kopyalamadınız, paylaşmadınız ya da e-postayla göndermediniz. Pencere kapanınca parola bir daha gösterilmez; yeniden parola belirlemeniz gerekir." },
      baglanti: { uyari: "Bağlantı henüz iletilmedi.", aciklama: "Kopyalamadınız, paylaşmadınız ya da e-postayla göndermediniz. Pencere kapanınca bağlantı bir daha gösterilmez; yeni bağlantı oluşturmanız gerekir." },
      yineKapat: "Yine de kapat",
    },
    gonder: {
      mesajKopyalandi: "Mesaj kopyalandı; WhatsApp'a ya da SMS'e yapıştırın.",
      whatsappAcildi: "WhatsApp açıldı; kişiyi seçip gönderin.",
      whatsapp: "WhatsApp'ta paylaş",
      eposta: "E-postayla gönder",
      gonderiliyor: "Gönderiliyor…",
      gonderildi: "Gönderildi",
      adreseGonderildi: (adres: string) => `${adres} adresine gönderildi. Gelmezse istenmeyen klasörüne baksın.`,
      kapaliParola: "E-posta kapalı · parolayı kopyalayın ya da WhatsApp'la iletin",
      kapaliBaglanti: "E-posta kapalı · bağlantıyı kopyalayın ya da WhatsApp'la iletin",
      kapaliNeden: "Sunucuda RESEND_API_KEY tanımlı değil.",
      mesajiGor: "Gidecek mesajı gör",
    },
    birDaha: {
      parola: { baslik: "Parola bir daha gösterilmez", aciklama: "Unutulursa düzenle › Güvenlik'ten sıfırlama bağlantısı oluşturun." },
      baglanti: { baslik: "Bağlantı bir daha gösterilmez", aciklama: "Kaybolursa yenisini oluşturun; eskisi o an geçersiz olur." },
    },
    /** Geçerli bağlantısı olan kişiye yenisi (`relinkText`); `son`: " (son geçerlilik …)" ya da boş */
    yeniden: {
      son: (tarih: string) => ` (son geçerlilik ${tarih})`,
      sifirlama: {
        baslik: (ad: string) => `${ad} için yeni sıfırlama bağlantısı oluşturulsun mu?`,
        aciklama: (son: string) => `Daha önce oluşturulan sıfırlama bağlantısı${son} hemen çalışmaz olur; kişiye yenisini iletmeniz gerekir. Kişinin mevcut parolası değişmez.`,
      },
      davet: {
        baslik: (ad: string) => `${ad} için yeni davet bağlantısı oluşturulsun mu?`,
        aciklama: (son: string) =>
          `Gönderdiğiniz davet bağlantısı${son} hemen çalışmaz olur; kişiye yenisini iletmeniz gerekir. Yalnızca hatırlatmak istiyorsanız daha önce gönderdiğiniz mesajı yeniden iletin.`,
      },
    },
    /** Parola onayı (`stepUpText`) ve personelde aynı işin onayı */
    onay: {
      kendiParolaniz: "Onaylamak için kendi parolanızı girin.",
      yoneticiEkle: {
        baslik: (ad: string) => `${ad} yönetici olarak eklensin mi?`,
        aciklama: "Yönetici maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür ve değiştirir.",
        parola: "Yöneticiyi ekle",
        davet: "Ekle ve bağlantı oluştur",
      },
      kaydet: { baslik: "Değişiklikleri onaylayın", dugme: "Kaydet" },
      degisen: {
        yoneticiOlur: (ad: string) => `${ad} yönetici olacak: maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür.`,
        davetIptal: "Gönderilen davet bağlantısı iptal olur; yenisini oluşturmanız gerekir.",
        sifirlamaIptal: "Geçerli parola sıfırlama bağlantısı iptal olur.",
        yoneticiOlmaz: (ad: string) => `${ad} artık yönetici olmayacak (personel).`,
        pasif: (ad: string) => `${ad} pasif olacak: giriş yapamaz, açık oturumları kapanır.`,
        girebilir: (ad: string) => `${ad} yeniden giriş yapabilecek.`,
        davetGerekir: (ad: string) => `${ad} yeniden aktif olacak; giriş için yeni davet bağlantısı gerekir.`,
        eposta: (eski: string, yeni: string) => `Giriş e-postası ${eski} yerine ${yeni} olacak.`,
        parola: (ad: string) => `${ad} kullanıcısının parolası değişecek; açık oturumları kapanır.`,
        parolaDavetli: (ad: string) => `${ad} için parola belirlenecek; davet bağlantısı çalışmaz olur.`,
        parolaIlk: (ad: string) => `${ad} için parola belirlenecek.`,
      },
      aktif: {
        baslik: (ad: string) => `${ad} yeniden aktif yapılsın mı?`,
        yonetici: "Bu yönetici hesabıyla yeniden giriş yapılabilir.",
        davetli: "Hesap yeniden aktif olur; giriş için yeni davet bağlantısı oluşturmanız gerekir.",
        dugme: "Aktif yap",
      },
      pasif: {
        baslik: (ad: string) => `${ad} pasif yapılsın mı?`,
        aciklama: "Bu kullanıcı bir daha giriş yapamaz, açık oturumları kapanır. Bilgileri silinmez; istediğiniz zaman yeniden aktif yapabilirsiniz.",
        dugme: "Pasif yap",
      },
      baglanti: {
        davetli: "Bağlantıyı alan kişi yönetici olarak giriş yapabilir.",
        parolali: "Bağlantıyı alan kişi bu yönetici hesabına yeni parola belirleyebilir.",
        sifirlamaBaslik: (ad: string) => `${ad} için parola sıfırlama bağlantısı oluşturulsun mu?`,
        dugme: "Bağlantı oluştur",
        yeniDugme: "Yeni bağlantı oluştur",
      },
      ikiAdim: { baslik: "İki adımlı doğrulama sıfırlansın mı?", dugme: "Sıfırla" },
      sil: {
        baslik: (ad: string) => `${ad} silinsin mi?`,
        aciklama: "Hesap kalıcı olarak silinir, geri alınamaz; işlem geçmişindeki kayıtları durur. Yalnızca girişini durdurmak istiyorsanız Pasif yapın.",
        dugme: "Kalıcı olarak sil",
      },
      yedek: { baslik: "Parolanızla onaylayın", aciklama: "Bu işlem bir yönetici hesabını etkiliyor.", dugme: "Onayla" },
    },
  },
  en: {
    geriDon: "Go back",
    kopyala: "Copy",
    kopyalandi: "Copied",
    kopyalanamadi: "It couldn’t be copied; press and hold the text to copy it by hand",
    parolaKopyalandi: "Password copied",
    gucluParola: "Create a strong password",
    pencere: {
      parola: { baslik: "Sign-in details", aciklama: (ad) => `${ad} was added. Send them these details.` },
      parolaVerildi: { baslik: "Sign-in details", aciklama: (ad) => `A password was set for ${ad}; the invitation link no longer works. Send them these details.` },
      parolaDegisti: { baslik: "New sign-in details", aciklama: (ad) => `A new password was saved for ${ad}. Send them these details.` },
      davet: { baslik: "Invitation link ready", aciklama: (ad) => `${ad} was added. Send them the link; they choose their own password.` },
      yeniDavet: { baslik: "New invitation link", aciklama: (ad) => `A new link was created for ${ad}; the previous link no longer works. Send them this one; they choose their own password.` },
      sifirlama: { baslik: "Password reset link", aciklama: (ad) => `With this link ${ad} can choose a new password. Their current password keeps working until then.` },
      yeniSifirlama: { baslik: "New reset link", aciklama: (ad) => `A new link was created for ${ad}; the previous link no longer works. Their current password works until they choose a new one.` },
    },
    bilgi: {
      adres: { ad: "Panel address", kopyala: "Copy the panel address", kopyalandi: "Panel address copied." },
      eposta: { ad: "Sign-in email", kopyala: "Copy the sign-in email", kopyalandi: "Sign-in email copied." },
      parola: { ad: "Password", kopyala: "Copy the password", kopyalandi: "Password copied." },
      davet: { ad: "Invitation link", kopyala: "Copy the invitation link", kopyalandi: "Invitation link copied." },
      sifirlama: { ad: "Reset link", kopyala: "Copy the reset link", kopyalandi: "Reset link copied." },
      tekKullanimlik: "One-time link",
      tekKullanimlikSon: (son) => `One-time link · valid until ${son}`,
    },
    iletilmedi: {
      parola: { uyari: "The password hasn’t been sent yet.", aciklama: "You haven’t copied it, shared it or sent it by email. Once this window closes, the password isn’t shown again; you would have to set a new one." },
      baglanti: { uyari: "The link hasn’t been sent yet.", aciklama: "You haven’t copied it, shared it or sent it by email. Once this window closes, the link isn’t shown again; you would have to create a new one." },
      yineKapat: "Close anyway",
    },
    gonder: {
      mesajKopyalandi: "Message copied; paste it into WhatsApp or a text message.",
      whatsappAcildi: "WhatsApp opened; choose the person and send it.",
      whatsapp: "Share on WhatsApp",
      eposta: "Send by email",
      gonderiliyor: "Sending…",
      gonderildi: "Sent",
      adreseGonderildi: (adres) => `Sent to ${adres}. If it doesn’t arrive, they should check their spam folder.`,
      kapaliParola: "Email is off · copy the password or send it on WhatsApp",
      kapaliBaglanti: "Email is off · copy the link or send it on WhatsApp",
      kapaliNeden: "RESEND_API_KEY isn’t set on the server.",
      mesajiGor: "See the message",
    },
    birDaha: {
      parola: { baslik: "The password isn’t shown again", aciklama: "If it is forgotten, create a reset link under Edit › Security." },
      baglanti: { baslik: "The link isn’t shown again", aciklama: "If it gets lost, create a new one; the old one stops working straight away." },
    },
    yeniden: {
      son: (tarih) => ` (valid until ${tarih})`,
      sifirlama: {
        baslik: (ad) => `Create a new reset link for ${ad}?`,
        aciklama: (son) => `The reset link created earlier${son} stops working straight away; you need to send them the new one. Their current password doesn’t change.`,
      },
      davet: {
        baslik: (ad) => `Create a new invitation link for ${ad}?`,
        aciklama: (son) => `The invitation link you sent${son} stops working straight away; you need to send them the new one. If you only want to remind them, forward the message you sent earlier.`,
      },
    },
    onay: {
      kendiParolaniz: "Enter your own password to confirm.",
      yoneticiEkle: {
        baslik: (ad) => `Add ${ad} as an admin?`,
        aciklama: "An admin sees and changes everything, including costs, profit, settings and users.",
        parola: "Add admin",
        davet: "Add and create link",
      },
      kaydet: { baslik: "Confirm the changes", dugme: "Save" },
      degisen: {
        yoneticiOlur: (ad) => `${ad} will become an admin and see everything, including costs, profit, settings and users.`,
        davetIptal: "The invitation link that was sent will be cancelled; you need to create a new one.",
        sifirlamaIptal: "The valid password reset link will be cancelled.",
        yoneticiOlmaz: (ad) => `${ad} will no longer be an admin (staff).`,
        pasif: (ad) => `${ad} will become inactive: they can’t sign in, and their open sessions end.`,
        girebilir: (ad) => `${ad} will be able to sign in again.`,
        davetGerekir: (ad) => `${ad} will be active again; they need a new invitation link to sign in.`,
        eposta: (eski, yeni) => `The sign-in email will change from ${eski} to ${yeni}.`,
        parola: (ad) => `The password of ${ad} will change, and their open sessions end.`,
        parolaDavetli: (ad) => `A password will be set for ${ad}; the invitation link stops working.`,
        parolaIlk: (ad) => `A password will be set for ${ad}.`,
      },
      aktif: {
        baslik: (ad) => `Make ${ad} active again?`,
        yonetici: "This admin account will be able to sign in again.",
        davetli: "The account becomes active again; you need to create a new invitation link for them to sign in.",
        dugme: "Make active",
      },
      pasif: {
        baslik: (ad) => `Make ${ad} inactive?`,
        aciklama: "This user can’t sign in any more, and their open sessions end. Their details aren’t deleted; you can make them active again at any time.",
        dugme: "Make inactive",
      },
      baglanti: {
        davetli: "Whoever gets the link can sign in as an admin.",
        parolali: "Whoever gets the link can set a new password for this admin account.",
        sifirlamaBaslik: (ad) => `Create a password reset link for ${ad}?`,
        dugme: "Create link",
        yeniDugme: "Create new link",
      },
      ikiAdim: { baslik: "Reset 2-step verification?", dugme: "Reset" },
      sil: {
        baslik: (ad) => `Delete ${ad}?`,
        aciklama: "The account is deleted for good and can’t be brought back; its entries in the activity log stay. If you only want to stop them signing in, make the account inactive.",
        dugme: "Delete for good",
      },
      yedek: { baslik: "Confirm with your password", aciklama: "This affects an admin account.", dugme: "Confirm" },
    },
  },
});
