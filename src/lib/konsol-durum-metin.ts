/**
 * Yönetim konsolu › Genel durum'un metinleri: "Dikkat isteyenler"in maddeleri ve şube kartlarının durumu (saf: konsol-durum.ts)
 * ile sayfanın parçaları (src/app/yonetim/(konsol)/page.tsx ve genel-durum.tsx). Bölümlerin adı yonetim-metin.ts'te,
 * sihirbazların adı konsol-sihirbaz-adlari-metin.ts'te
 */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const konsolDurumMetin = katalog("konsol genel durum", {
  tr: {
    aciklama: "Kasaların, şubelerin ve yönetici hesaplarının bugünkü hâli; bir şey eksikse nereden düzeltileceği.",
    madde: {
      kasaSessiz: {
        baslik: (sube: string, saat: number) => `${sube} kasası ${saat} saattir görülmedi`,
        metin: "Kasa bilgisayarı kapalı ya da internete bağlı değil olabilir. Gün sonları ve güncellemeler kasa bağlanınca gelir.",
        eylem: "Şubeye git",
      },
      kasaLisans: { baslik: (sube: string) => `${sube} kasasının lisansı etkin değil`, metin: "Lisans AsilPOS Merkez'de yönetilir.", eylem: "Lisansa bak" },
      kasaEskiSurum: {
        baslik: (sube: string) => `${sube} kasası eski sürümde`,
        metin: (kasada: string | null, son: string | undefined) => `Kasada ${kasada ?? "eski bir sürüm"} var, son sürüm ${son}. Kasa yeni sürümü gün kapalıyken kurar.`,
        eylem: "Güncellemeye git",
      },
      gecisYok: {
        baslik: (sube: string) => `${sube} şubesinin geçiş günü girilmedi`,
        metin: (gercekGun: boolean) => `${gercekGun ? "Kasadan gerçek günler geliyor ama sayılmıyor." : "Girilene kadar gelen günler deneme sayılır; satışlar ve raporlar boş görünür."} İlk gerçek satış gününü seçin.`,
        eylem: "Günü gir",
      },
      kasaYok: { baslik: (sube: string) => `${sube} şubesinde kasa kurulmadı`, metin: "Kurulum bağlantısını Şubeler ve kasalar'da Bilgisayara kur ile gönderin.", eylem: "Kasayı kur" },
      kurulumBekliyor: { baslik: (sube: string) => `${sube} şubesinde kurulum bekliyor`, metin: "Kurulum bağlantısı gönderildi, kasa henüz bağlanmadı.", eylem: "Şubeye git" },
      personelYok: {
        baslik: (sube: string) => `${sube} şubesinde ilk personel ayarlanmadı`,
        metin: "Kasa ilk açılışta bu kişilerle gelir. Şubeler ve kasalar'da İlk personeli ayarla.",
        eylem: "Personeli ayarla",
      },
      ikiAdimBen: {
        baslik: "Hesabınızda iki adımlı doğrulama kapalı",
        metin: "Yönetici hesaplarını yalnız siz yönettiğiniz için açmanız önerilir. İsteğe bağlıdır; Yöneticiler'deki karttan açılır.",
        eylem: "İki adımlıyı aç",
      },
      kurtarmaKodu: {
        baslik: (kalan: number) => `${kalan} kurtarma kodu kaldı`,
        metin: "Telefonunuz kaybolursa girişte bu kodlar kullanılır. Yöneticiler'deki iki adımlı kartından yeni kodlar alın.",
        eylem: "Yeni kod al",
      },
      parolaKodu: {
        baslik: "Parola kurtarma kodunuz yok",
        metin: "Parolanızı unutursanız bu kodlarla yenilersiniz. Yöneticiler'deki Parola kurtarma kodları kartından oluşturup güvenli bir yerde saklayın.",
        eylem: "Kod oluştur",
      },
      epostaKapali: {
        baslik: "E-posta gönderimi kapalı",
        metin: "Parola sıfırlama e-postası, güvenlik uyarıları, sabah e-postası ve raporlar gitmiyor. Yöneticiler'deki E-posta gönderimi kartı nasıl açılacağını adım adım söyler.",
        eylem: "Nasıl açılır",
      },
      ikiAdimYonetici: {
        baslik: (kac: number) => `${kac} yöneticide iki adımlı doğrulama kapalı`,
        metin: "Her yönetici kendi hesabında açar. Yöneticiler'de kimde kapalı olduğu görünür.",
        eylem: "Yöneticilere git",
      },
    },
    kart: {
      lisans: "Lisans etkin değil",
      cevrimici: "Çevrimiçi",
      cevrimdisi: "Çevrimdışı",
      kurulu: "Kasa kurulu",
      bekliyor: "Kurulum bekliyor",
      "eski-kasa": "Eski kasa",
      "kasa-yok": "Kasa yok",
      kurulmadi: "Kasa kurulmadı",
    },
    bilinmiyor: "Bilinmiyor",
    ozet: {
      cevrimici: "Çevrimiçi kasa",
      kurulu: "Kurulu kasa",
      okunan: "kasa çevrimiçi",
      kaynak: "Açık şubelerin kasaları, AsilPOS Uzaktan'a göre.",
      bagliYok: "AsilPOS Uzaktan'da bu şubelere bağlı kasa yok.",
      alinamadi: "Kasaların çevrimiçi bilgisi alınamadı",
      acikSube: "Açık şube",
      kapaliSube: (n: number) => (n ? `${n} kapalı şube` : "Kapalı şube yok"),
      sonSurum: "Son sürüm",
      buSurumde: (kasa: number, toplam: number) => (toplam ? `${kasa} / ${toplam} kasa bu sürümde` : "Bağlı kasa yok"),
      kanalYok: "Kanal bilgisi alınamadı",
      yonetici: "Yönetici",
      etkinHesap: "Etkin hesap",
    },
    dikkat: {
      baslik: "Dikkat isteyenler",
      aciklama: "Kasalar, şube kurulumu ve yönetici hesapları. Her maddede düzeltileceği yere bağlantı var.",
      madde: (n: number) => `${n} madde`,
      ton: { bad: "Önemli", warn: "Dikkat", info: "Bilgi" },
      /** Bağlantının ekran okuyucudaki adı; `dis`: Asil yönetim paneline gider */
      baglanti: (baslik: string, eylem: string, dis: boolean) => `${baslik}: ${eylem}${dis ? " (Asil yönetim paneli)" : ""}`,
      yolunda: "Her şey yolunda",
      yolundaNot: "Bir kasa susarsa ya da bir kurulum yarım kalırsa burada görünür.",
    },
    sihirbazlar: { baslik: "Sihirbazlar", aciklama: "Adım adım işler." },
    subeler: {
      baslik: "Şubeler",
      kart: (sube: string, durum: string) => `${sube}: ${durum}, şube işlemleri`,
      kasaSurumu: "Kasa sürümü",
      sonGorulme: "Son görülme",
      sonGun: "Son gün sonu",
      gunGelmedi: "Henüz gelmedi",
      yok: "Henüz açık fiziksel şube yok",
      yokNot: "Yeni şube ile ilk şubeyi açın; kasası burada görünür.",
    },
  },
  en: {
    aciklama: "How your tills, branches and admin accounts are doing today, and where to fix anything that is missing.",
    madde: {
      kasaSessiz: {
        baslik: (sube, saat) => `${sube}’s till hasn’t been seen for ${cogul(saat, "hour", "hours")}`,
        metin: "The till computer may be off or not connected to the internet. Ends of day and updates come through once the till connects.",
        eylem: "Go to the branch",
      },
      kasaLisans: { baslik: (sube) => `${sube}’s till has no active licence`, metin: "Licences are managed in AsilPOS Merkez.", eylem: "See the licence" },
      kasaEskiSurum: {
        baslik: (sube) => `${sube}’s till is on an old version`,
        metin: (kasada, son) => `The till has ${kasada ?? "an old version"}; the latest version is ${son}. The till installs the new version while the day is closed.`,
        eylem: "Go to updates",
      },
      gecisYok: {
        baslik: (sube) => `${sube} has no switch-over day`,
        metin: (gercekGun) => `${gercekGun ? "Real days are arriving from the till, but they aren’t counted." : "Until you enter it, the days that arrive count as trial days and the sales and reports look empty."} Choose the first day of real sales.`,
        eylem: "Enter the day",
      },
      kasaYok: { baslik: (sube) => `${sube} has no till set up`, metin: "Send the setup link with Set up on a computer in Branches and tills.", eylem: "Set up the till" },
      kurulumBekliyor: { baslik: (sube) => `${sube}’s till is waiting to be set up`, metin: "The setup link was sent; the till hasn’t connected yet.", eylem: "Go to the branch" },
      personelYok: {
        baslik: (sube) => `${sube}’s first staff aren’t set up`,
        metin: "The till starts with these people the first time it opens. Use Set up the first staff in Branches and tills.",
        eylem: "Set up the staff",
      },
      ikiAdimBen: {
        baslik: "2-step verification is off on your account",
        metin: "Only you manage the admin accounts, so we suggest turning it on. It is optional; you turn it on from the card in Admins.",
        eylem: "Turn on 2-step verification",
      },
      kurtarmaKodu: {
        baslik: (kalan) => `${cogul(kalan, "recovery code", "recovery codes")} left`,
        metin: "If you lose your phone, you log in with these codes. Get new codes from the 2-step verification card in Admins.",
        eylem: "Get new codes",
      },
      parolaKodu: {
        baslik: "You have no password recovery codes",
        metin: "If you forget your password, you reset it with these codes. Create them on the Password recovery codes card in Admins and keep them somewhere safe.",
        eylem: "Create codes",
      },
      epostaKapali: {
        baslik: "Email sending is off",
        metin: "Password reset emails, security alerts, the morning email and reports aren’t sent. The Email sending card in Admins shows how to turn it on, step by step.",
        eylem: "How to turn it on",
      },
      ikiAdimYonetici: {
        baslik: (kac) => `2-step verification is off for ${cogul(kac, "admin", "admins")}`,
        metin: "Each admin turns it on in their own account. Admins shows who has it off.",
        eylem: "Go to Admins",
      },
    },
    kart: {
      lisans: "Licence not active",
      cevrimici: "Online",
      cevrimdisi: "Offline",
      kurulu: "Till set up",
      bekliyor: "Waiting to be set up",
      "eski-kasa": "Old till",
      "kasa-yok": "No till",
      kurulmadi: "Till not set up",
    },
    bilinmiyor: "Unknown",
    ozet: {
      cevrimici: "Tills online",
      kurulu: "Tills set up",
      okunan: "tills online",
      kaynak: "The tills of your open branches, as AsilPOS Uzaktan sees them.",
      bagliYok: "No till of these branches is connected to AsilPOS Uzaktan.",
      alinamadi: "Couldn’t check which tills are online",
      acikSube: "Open branches",
      kapaliSube: (n) => (n ? cogul(n, "closed branch", "closed branches") : "No closed branches"),
      sonSurum: "Latest version",
      // Dar sütun: kısa
      buSurumde: (kasa, toplam) => (toplam ? `${kasa} of ${cogul(toplam, "till has it", "tills have it")}` : "No tills connected"),
      kanalYok: "Couldn’t be read",
      yonetici: "Admins",
      etkinHesap: "Active accounts",
    },
    dikkat: {
      baslik: "Needs attention",
      aciklama: "Tills, branch setup and admin accounts. Each item links to where you fix it.",
      madde: (n) => cogul(n, "item", "items"),
      ton: { bad: "Important", warn: "Warning", info: "Info" },
      baglanti: (baslik, eylem, dis) => `${baslik}: ${eylem}${dis ? " (Asil admin panel)" : ""}`,
      yolunda: "Everything looks fine",
      yolundaNot: "If a till goes silent or a setup is left unfinished, it shows here.",
    },
    sihirbazlar: { baslik: "Wizards", aciklama: "Jobs done step by step." },
    subeler: {
      baslik: "Branches",
      kart: (sube, durum) => `${sube}: ${durum}, open the branch’s page`,
      kasaSurumu: "Till version",
      sonGorulme: "Last seen",
      sonGun: "Last end of day",
      gunGelmedi: "None yet",
      yok: "No open physical branch yet",
      yokNot: "Open your first branch with New branch; its till shows here.",
    },
  },
});
