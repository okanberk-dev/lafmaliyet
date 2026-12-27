/**
 * Konsol › Sihirbazlar › Yönetici ekle okuyanın dilinde (docs/DIL.md): adımlar, özet, onay ve sonuç. Yöneticiler
 * sayfasıyla ortak sözler yoneticiler-metin.ts'te, giriş bilgilerininki kullanicilar-metin.ts'te; adımların denetimi
 * src/lib/konsol-sihirbazlari-metin.ts'te
 */

import { katalog } from "@/lib/dil/katalog";

export const yoneticiEkleMetin = katalog("yönetici ekle sihirbazı", {
  tr: {
    aciklama: "Dört kısa adımda yeni yönetici açın ya da var olan bir hesabı yönetici yapın.",
    adim: { kisi: "Kişi", rol: "Rol ve kapsam", giris: "Giriş", ozet: "Gözden geçir" },
    /** İleri kapalıyken nedeni */
    not: {
      varOlan: "Müdür ya da personel hesabının e-postasını yazın",
      yeni: "Adı ve geçerli bir e-posta yazın",
      rol: "Gördüğü şubeleri seçin",
      giris: "Parolayı kurallara uygun yazın",
    },
    /** `subeleri`: "yalnız Tuzla şubesini"; bütün şubelerde null */
    soru: {
      ekle: (subeleri: string | null) =>
        `Yönetici ${subeleri === null ? "bütün şubelerde" : `${subeleri} görür; gördüğü şubelerde`} maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür ve değiştirir.`,
      ver: (ad: string, rol: string, subeleri: string | null) =>
        `${ad} (${rol}) yönetici olacak: ${subeleri === null ? "bütün şubelerde" : `${subeleri} görür; gördüğü şubelerde`} maliyet, kâr, ayarlar ve kullanıcılar dahil her şeyi görür. Açık oturumları kapanır.`,
    },
    eklendi: (ad: string) => `${ad} yönetici olarak eklendi`,
    bitti: {
      baslik: (ad: string) => `${ad} artık yönetici`,
      varOlan: "Açık oturumları kapandı; bir sonraki girişinde yönetici olarak girer.",
      parola: "Giriş bilgilerini kendisine iletin. Parola yeniden gösterilmez; gerekirse Yöneticiler'den giriş bağlantısı oluşturun.",
      davet: "Davet bağlantısını kendisine iletin; parolasını bağlantıyla kendisi belirler.",
    },
    kisi: {
      baslik: "Kim yönetici olacak?",
      aciklama: "Yeni bir hesap açın ya da var olan müdür veya personel hesabına yöneticilik verin.",
      hesap: "Hesap",
      yeni: "Yeni hesap",
      yeniAlt: "Panelde hesabı olmayan biri",
      varOlan: "Var olan hesap",
      varOlanAlt: "Müdür ya da personel hesabı olan biri",
      adayYok: "Müdür ya da personel hesabı yok",
    },
    rol: {
      aciklama: "Yönetim konsolu yalnız yönetici hesaplarını açar.",
      rol: "Rol",
      gorur: "Görür",
      gorduguSey: "Gördüğü şubelerde maliyet, kâr, ayarlar ve kullanıcılar dahil her şey",
      /** Arada Kullanıcılar'ın bağlantısı */
      tekSube: { on: "Tek şubeye bağlı müdür ya da personel mi açacaksınız?", baglanti: "Asil yönetim paneli › Kullanıcılar", son: "'da açın." },
      subeBagi: { baslik: "Şube bağı kalkar", metin: (ad: string) => `${ad} artık müdürü olduğu şubeye bağlı olmaz; gördüğü şubeler yukarıdaki seçimdir.` },
    },
    giris: {
      baslik: "Nasıl giriş yapacak?",
      varOlan: "Var olan hesap bugünkü parolasıyla girmeye devam eder.",
      yeni: "Parolayı siz belirleyin ya da kendisinin belirleyeceği bir davet bağlantısı oluşturun.",
      parolaAlt: "Giriş bilgilerini kendiniz iletirsiniz",
      davetEposta: "Bağlantı e-postayla gider; parolayı kendisi belirler",
      davetKopya: "Bağlantıyı kopyalayıp kendiniz iletirsiniz",
      degismez: { baslik: "Parolası değişmez", metin: "Yönetici yapılınca açık oturumları kapanır; bir sonraki girişinde yönetici olarak girer." },
    },
    ozet: {
      baslik: "Gözden geçirin",
      aciklama: "Göndermek için kendi parolanız sorulur.",
      yazilmadi: "Yazılmadı",
      secilmedi: "Seçilmedi",
      varOlan: (rol: string, aktif: boolean) => `Var olan hesap (${rol}${aktif ? "" : ", pasif"})`,
      bugunku: "Bugünkü parolasıyla",
      sizin: "Sizin belirlediğiniz parolayla",
      davetle: "Davet bağlantısıyla",
      ikiAdimZorunlu: "İki adımlı doğrulama: bu panelde yöneticiler için açık; ilk girişte kurması istenir.",
      ikiAdim: "İki adımlı doğrulama isteğe bağlı: yönetici isterse kendi hesabından açar.",
    },
  },
  en: {
    aciklama: "Add a new admin in four short steps, or make an existing account an admin.",
    adim: { kisi: "Person", rol: "Role and branches", giris: "Sign-in", ozet: "Review" },
    not: {
      varOlan: "Enter the email of a manager or staff account",
      yeni: "Enter the name and a valid email",
      rol: "Choose their branch access",
      giris: "Enter a password that follows the rules",
    },
    soru: {
      ekle: (subeleri) =>
        subeleri === null
          ? "The admin sees and changes everything in all branches, including costs, profit, settings and users."
          : `The admin sees ${subeleri}, and can see and change everything there, including costs, profit, settings and users.`,
      ver: (ad, rol, subeleri) =>
        subeleri === null
          ? `${ad} (${rol}) will become an admin: they see everything in all branches, including costs, profit, settings and users. Their open sessions end.`
          : `${ad} (${rol}) will become an admin and see ${subeleri}; they see everything there, including costs, profit, settings and users. Their open sessions end.`,
    },
    eklendi: (ad) => `${ad} was added as an admin`,
    bitti: {
      baslik: (ad) => `${ad} is now an admin`,
      varOlan: "Their open sessions have ended; the next time they sign in, they are an admin.",
      parola: "Send them the sign-in details. The password isn’t shown again; if needed, create a sign-in link in Admins.",
      davet: "Send them the invitation link; they choose their own password with it.",
    },
    kisi: {
      baslik: "Who will become an admin?",
      aciklama: "Open a new account or make an existing manager or staff account an admin.",
      hesap: "Account",
      yeni: "New account",
      yeniAlt: "Someone with no account in the panel",
      varOlan: "Existing account",
      varOlanAlt: "Someone with a manager or staff account",
      adayYok: "There is no manager or staff account",
    },
    rol: {
      aciklama: "The Management console opens admin accounts only.",
      rol: "Role",
      gorur: "Sees",
      gorduguSey: "Everything in the branches they can see, including costs, profit, settings and users",
      tekSube: { on: "Do you need a manager or staff account for one branch? Open it in the", baglanti: "Asil admin panel › Users", son: "." },
      subeBagi: { baslik: "The link to their branch is removed", metin: (ad) => `${ad} will no longer be tied to the branch they manage; they see the branches selected above.` },
    },
    giris: {
      baslik: "How will they sign in?",
      varOlan: "The existing account keeps its current password.",
      yeni: "Set the password yourself, or create an invitation link so they choose their own.",
      parolaAlt: "You send the sign-in details yourself",
      davetEposta: "The link goes by email; they choose their own password",
      davetKopya: "You copy the link and send it yourself",
      degismez: { baslik: "Their password doesn’t change", metin: "When they become an admin, their open sessions end; the next time they sign in, they are an admin." },
    },
    ozet: {
      baslik: "Check the details",
      aciklama: "You are asked for your own password when you send this.",
      yazilmadi: "Not entered",
      secilmedi: "Not chosen",
      varOlan: (rol, aktif) => `Existing account (${rol}${aktif ? "" : ", inactive"})`,
      bugunku: "With their current password",
      sizin: "With the password you set",
      davetle: "With an invitation link",
      ikiAdimZorunlu: "2-step verification: required for admins in this panel; they are asked to set it up when they first sign in.",
      ikiAdim: "2-step verification is optional: the admin turns it on in their own account if they want to.",
    },
  },
});
