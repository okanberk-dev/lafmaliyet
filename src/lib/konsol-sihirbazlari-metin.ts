/**
 * Konsol sihirbazlarının kurallarının sözleri (konsol-sihirbazlari.ts): kapatmanın sonuçları, güncellenemeyen kasanın
 * nedeni, AsilPOS'a geçişin kontrol listesi ve yönetici taslağının hataları. Ekranların sözleri
 * src/components/konsol-sihirbaz/metin.ts
 */

import { gecisGunuMetin } from "@/lib/asilpos/gecis-metin";
import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";
import { menuKaynagiMetinleri } from "@/lib/menu/menu-kaynagi-metin";

export const sihirbazKuralMetin = katalog("konsol sihirbazlarının kuralları", {
  tr: {
    kapatma: {
      zatenKapali: "Bu şube zaten kapalı",
      canli: "Bu şubenin kasası çalışıyor. Gün açıkken kapatmayın; önce kasada günü kapatın.",
      kasa: {
        baslik: "Kasa kendiliğinden durmaz",
        metin: "Kurulu kasanın anahtarı değişmez. Kasa bilgisayarı kullanılmayacaksa son gün sonunu alıp kapatın ya da Şubeler ve kasalar'da kasayı serbest bırakın.",
      },
      kurulum: {
        baslik: "Bekleyen kurulum bağlantısı iptal olur",
        metin: "Gönderilmiş kasa kurulum bağlantısı artık çalışmaz; şube yeniden açılırsa yeni bağlantı gönderilir.",
      },
      site: {
        baslik: "Şube siteye bağlı",
        metin: "Kapalı şubeye panelden siteye yeni ürün ve şube fiyatı gitmez. Sitedeki şube sayfasını ve online siparişi sitenin kendi yönetiminden kapatın.",
      },
      mudur: {
        baslik: (n: number) => `${n} müdür hesabı kullanılamaz olur`,
        metin: "Şubesi kapalı müdür giriş yapamaz ve bildirim almaz; şube yeniden açılınca hesabı geri gelir. Başka şubeye almak Asil yönetim paneli › Kullanıcılar'da.",
      },
      personel: {
        baslik: (n: number) => `${n} personel hesabının şube kilidi kalkar`,
        metin: "Kapalı şubeye bağlı personel bütün şubeleri seçebilir. İstemiyorsanız önce Asil yönetim paneli › Kullanıcılar'da başka şubeye alın ya da pasif yapın.",
      },
      karaoke: {
        baslik: "Karaoke bu şubede kapanır",
        metin: "Karaoke tek şubede açık olabilir; kapanınca başka şubede açılabilir. Şube yeniden açılırsa karaoke kendiliğinden açılmaz.",
      },
      kayit: {
        baslik: "Kayıtlar silinmez",
        metin: "Şube seçicide ve toplamlarda görünmez, kayıtları olduğu gibi durur. İstediğiniz zaman Şube işlemleri'nden yeniden açılır.",
      },
    },
    guncelleme: {
      eslesmiyor: "Şube kodu panelde bir şubeyle eşleşmiyor",
      eski: "Bu şubede daha yeni bir kurulum var",
      lisans: "Lisansı etkin değil",
      sabit: (surum: string) => `Sürümü sabit (${surum}); sabitlemeyi Lisans ve güncelleme'de kaldırın`,
      adsiz: "Adsız kasa",
      derleme: (no: number) => `derleme ${no}`,
      bilinmiyor: "bilinmiyor",
    },
    gecis: {
      online: "Online kanalın kasası olmaz; yalnız fiziksel şube AsilPOS'a geçer",
      kapali: "Şube kapalı: önce şubeyi yeniden açın",
      kasa: {
        baslik: "AsilPOS kasası kurulu",
        tamam: "Kasa bu şubeye bağlı.",
        bekliyor: "Kurulum bağlantısı gönderildi, kasa henüz bağlanmadı. Bağlantı kaybolduysa yenisini gönderin.",
        sirada: "Kasa bilgisayarına kurulum bağlantısı gönderin. Kasa deneme modunda açılır; satışları henüz hesaba girmez.",
      },
      gunsonu: {
        baslik: "Kasadan deneme gün sonu geldi",
        tamam: (gun: string) => `Son gün sonu ${gun}: kasa panele yazabiliyor.`,
        eskiGun: "Yeni kasadan gün sonu bekleniyor: son gelen gün kasa bağlanmadan önceydi. Kasada bir deneme günü açıp kapatın.",
        bekliyor: "Kasada bir deneme günü açıp kapatın. Gün sonu gelince kasanın panele yazabildiği görülür.",
        kapali: "Önce kasa kurulur.",
      },
      personel: {
        baslik: "İlk personel",
        yok: "İsteğe bağlı: patron, müdür ve baristanın adı ve PIN'i kasaya ilk açılışta gelir. Boş kalırsa kasa PIN'leri kendisi sorar.",
        teslim: "Kasa ilk personeli aldı.",
        bekliyor: "İlk personel ayarlı; kasa bağlanınca alır.",
      },
      program: {
        baslik: "Kasa programı AsilPOS",
        tamam: "Şubenin gün sonu AsilPOS'tan gelir.",
        sirada: "Eski kasa (Gafdigi) yerine AsilPOS seçilir. Geri alınmaz: eski kasa yeniden seçilemez.",
        kapali: "Önce kasa kurulur ve kasadan deneme gün sonu gelir.",
      },
      gun: {
        baslik: gecisGunuMetin.tr.kart.baslik,
        tamam: (gun: string) => `${gun}'den itibaren gün sonu AsilPOS'tan sayılır.`,
        tamamSorunlu: " Kasa bağlantısında sorun var: Şube işlemleri'nde kasa anahtarına bakın.",
        sirada: "Kasada AsilPOS'u kullanmaya başladığınız ilk iş günü. O güne dek gelen günler deneme sayılır.",
        siradaSorunlu: " Kasa bağlantısı kurulmadı: anahtar girilene dek AsilPOS günleri gelmez.",
        anahtarYok: "Şubenin kasa anahtarı yok: kasa bağlanınca seçilir.",
        kapali: "Önce kasa programı AsilPOS olur.",
      },
      menu: {
        baslik: menuKaynagiMetinleri.tr.kart.baslik,
        metin: (kaynak: string) => `Kasa ürünleri ve fiyatları bugün buradan alıyor: ${kaynak}. Değiştirmek Asil yönetim paneli › Şubeler › şube › AsilPOS › Menünün kaynağı'nda.`,
      },
      modpos: {
        baslik: "Eski kasanın günleri",
        metin: "Geçiş gününden önceki eski kasa günleri kasanın raporlarına kendiliğinden gelir. Geçiş gününden sonra eski kasanın gün sonu sayılmaz.",
      },
    },
    yonetici: {
      eposta: "Geçerli bir e-posta girin",
      adayYok: "Bu e-postayla müdür ya da personel hesabı yok",
      adayPasif: "Bu hesap pasif; önce Kullanıcılar'da etkinleştirin",
      ad: "Adı yazın",
    },
  },
  en: {
    kapatma: {
      zatenKapali: "This branch is already closed",
      canli: "This branch’s till is in use. Don’t close the branch while the day is open; close the day on the till first.",
      kasa: {
        baslik: "The till doesn’t stop by itself",
        metin: "The till keeps its key. If its computer won’t be used any more, wait for the last end of day and turn it off, or release the till in Branches and tills.",
      },
      kurulum: {
        baslik: "The setup link that hasn’t been used is cancelled",
        metin: "The till setup link no longer works; if you open the branch again, send a new one.",
      },
      site: {
        baslik: "The branch is linked to the website",
        metin: "The panel doesn’t send new products or branch prices to the website for a closed branch. Turn off the branch’s page and online orders in the website’s own admin screens.",
      },
      mudur: {
        baslik: (n) => `${cogul(n, "manager account", "manager accounts")} will stop working`,
        metin: "A manager whose branch is closed can’t sign in and gets no notifications; the account works again when the branch is opened again. To move a manager to another branch, go to the Asil admin panel › Users.",
      },
      personel: {
        baslik: (n) => (n === 1 ? "1 staff account will no longer be limited to this branch" : `${n} staff accounts will no longer be limited to this branch`),
        metin: "Staff of a closed branch can choose any branch. If you don’t want that, first move them to another branch or make them inactive in the Asil admin panel › Users.",
      },
      karaoke: {
        baslik: "Karaoke is turned off for this branch",
        metin: "Karaoke can be on in one branch only; once this branch is closed, it can be turned on in another. If you open the branch again, karaoke doesn’t come back on by itself.",
      },
      kayit: {
        baslik: "No records are deleted",
        metin: "The branch no longer appears in the branch selector or in totals; its records stay as they are. You can open it again from the branch’s page at any time.",
      },
    },
    guncelleme: {
      eslesmiyor: "The branch code doesn’t match any branch in the panel",
      eski: "This branch has a newer installation",
      lisans: "The licence isn’t active",
      sabit: (surum) => `Version pinned (${surum}); remove the pin in Licence and updates`,
      adsiz: "Unnamed till",
      derleme: (no) => `build ${no}`,
      bilinmiyor: "unknown",
    },
    gecis: {
      online: "An online channel has no till; only a physical branch can switch to AsilPOS",
      kapali: "The branch is closed: open it again first",
      kasa: {
        baslik: "AsilPOS till set up",
        tamam: "The till is connected to this branch.",
        bekliyor: "The setup link has been sent, but the till hasn’t connected yet. If the link is lost, send a new one.",
        sirada: "Send a setup link to the till computer. The till opens in trial mode; its sales don’t count yet.",
      },
      gunsonu: {
        baslik: "Trial end of day received from the till",
        tamam: (gun) => `Last end of day ${gun}: the till can send to the panel.`,
        eskiGun: "Waiting for an end of day from the new till: the last day that arrived is from before it was connected. Open and close a trial day on the till.",
        bekliyor: "Open and close a trial day on the till. When its end of day arrives, you know that the till can send to the panel.",
        kapali: "Set up the till first.",
      },
      personel: {
        baslik: "First staff",
        yok: "Optional: the names and PINs of the owner, the manager and the barista reach the till when it opens for the first time. If you leave this empty, the till asks for the PINs itself.",
        teslim: "The till has received the first staff.",
        bekliyor: "The first staff are ready; the till gets them when it connects.",
      },
      program: {
        baslik: "Till software is AsilPOS",
        tamam: "The branch’s ends of day come from AsilPOS.",
        sirada: "AsilPOS takes the place of the old till (Gafdigi). This can’t be undone: the old till can’t be chosen again.",
        kapali: "First set up the till and wait for a trial end of day from it.",
      },
      gun: {
        baslik: gecisGunuMetin.en.kart.baslik,
        tamam: (gun) => `From ${gun}, the branch’s ends of day count from AsilPOS.`,
        tamamSorunlu: " There is a problem with the till’s connection: check the till key on the branch’s page.",
        sirada: "The first business day you use AsilPOS on the till. Days that arrive before it count as a trial.",
        siradaSorunlu: " The till isn’t connected: no AsilPOS days arrive until a key is entered.",
        anahtarYok: "The branch has no till key: you choose the day once the till is connected.",
        kapali: "First change the till software to AsilPOS.",
      },
      menu: {
        baslik: menuKaynagiMetinleri.en.kart.baslik,
        metin: (kaynak) => `Where the till gets its products and prices today: ${kaynak}. To change it, go to the Asil admin panel › Branches › the branch › AsilPOS › ${menuKaynagiMetinleri.en.kart.baslik}.`,
      },
      modpos: {
        baslik: "Days from the old till",
        metin: "The old till’s days before the switch-over day reach the till’s reports by themselves. After the switch-over day, the old till’s ends of day don’t count.",
      },
    },
    yonetici: {
      eposta: "Enter a valid email",
      adayYok: "No manager or staff account uses this email",
      adayPasif: "This account is inactive; make it active in Users first",
      ad: "Enter the name",
    },
  },
});
