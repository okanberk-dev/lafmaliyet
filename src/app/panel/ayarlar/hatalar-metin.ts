import { yonetimYolu } from "@/lib/asilpos/kasa-yollari";
import { bir, cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

const { num } = ortakBicim("en");

/** Ayarlar › Hata kaydı (docs/DIL.md): kart, satır ve düğmeler. Özetin, kararın ve satırın sözleri src/lib/error-log-metin.ts'te */
export const hatalarMetin = katalog("Hata kaydı kartı", {
  tr: {
    baslik: "Hata kaydı",
    kayitOkunamadi: "Kayıt okunamadı",
    okunamadi: "Hata kaydı okunamadı; sayfayı yenileyin",
    aciklama: (gun: number) => `Panelin hataları ${gun} gün durur; aynı hata tek satırda. Sunucu hatasında yöneticilere günde en çok bir e-posta gider. Düzeleni Çözüldü işaretleyin; yeniden görülürse satır geri gelir.`,
    ayrintili: (sunucu: number, tarayici: number) =>
      `Sunucu: sayfa ve bağlantı hataları. İşlem: bir düğmenin "tamamlanamadı" ya da "uzun sürdü" dediği hata. Tarayıcı: ekranın kendi hatası. CSP: güvenlik politikasının engellediği kaynak. Kişisel veri ve parola yazılmaz. Günde sunucu ve işlemde ${sunucu}, tarayıcı ve CSP'de ${tarayici} farklı hata satır açar; sonrakiler yalnız sayılır.`,
    acikYok: "Açık hata yok",
    son: (an: string) => `son ${an}`,
    ilk: (an: string) => `ilk ${an}`,
    hataKodu: "kod",
    ayrinti: "Ayrıntı",
    ad: "Ad:",
    yer: "Yer:",
    sonGorulen: (n: number, toplam: number) => `Son görülen ${n} açık satır gösteriliyor (toplam ${toplam}).`,
    gizli: (n: number) => `${n} çözülmüş satır gizli; aynı hata yeniden görülürse açılır.`,
    cozuldu: "Çözüldü",
    cozulmus: "Çözülmüş",
    hepsiCozuldu: (n: number) => `Hepsi çözüldü (${n})`,
    isaretlendi: (n: number) => `${n} satır çözüldü işaretlendi`,
    acikSatirYok: "Açık satır yok",
    /** Uyarının koduyla arama (?kod=) */
    arama: {
      etiket: "Uyarıda yazan kod ya da kayıt numarası",
      yerTutucu: "P-900 ya da 483920",
      ara: "Ara",
      kaldir: "Aramayı kaldır",
      anlasilmadi: "Kod ya da kayıt numarası okunamadı",
      ornek: "Uyarının sonunda ayraç içinde yazar: (P-900, kayıt 483920). Kopyala'nın metnini de yapıştırabilirsiniz.",
      kasanin: (kod: string) => `${kod} panelin değil, kasanın kodu`,
      kasada: `Kasada ${yonetimYolu("hataKaydi")}'na bakın.`,
      taninmiyor: (kod: string) => `${kod} bu sürümde tanınmıyor`,
      yok: "Bu aramayla hata kaydında satır yok",
      yokNeden: (gun: number) => `Satırlar ${gun} gün durur. Veritabanına ulaşılamazken, sonraki bir dakikada ve kişinin düzeltebileceği uyarılarda kayıt yazılmaz.`,
      bulunan: (n: number) => `${n} satır bulundu, çözülmüş olanlar da içinde`,
      yakin: "Bu numara satırlarda yok: satır son 5 numarayı tutar, 10 saniye içinde yinelenen hatanınkini yazmaz. Aynı kodlu satırlar gösteriliyor; saatine bakın.",
    },
  },
  en: {
    baslik: "Error log",
    kayitOkunamadi: "The log couldn’t be read",
    okunamadi: "The error log couldn’t be read; refresh the page",
    aciklama: (gun) => `The panel’s errors are kept for ${cogul(gun, "day", "days")}; the same error stays on one line. For a server error, admins get at most one email a day. Mark an error as resolved once it’s fixed; if it comes back, its line opens again.`,
    ayrintili: (sunucu, tarayici) =>
      `Server: page and connection errors. Action: an error where a button said “Couldn’t finish” or “This took too long”. Browser: an error of the screen itself. CSP: a source blocked by the security policy. Personal data and passwords are never saved. Each day, up to ${sunucu} different server and action errors and ${tarayici} browser and CSP errors get their own line; the rest are only counted.`,
    acikYok: "No open errors",
    son: (an) => `last seen ${an}`,
    ilk: (an) => `first seen ${an}`,
    hataKodu: "code",
    ayrinti: "Details",
    ad: "Name:",
    yer: "Where:",
    sonGorulen: (n, toplam) => `Showing the ${cogul(n, "open line", "open lines")} seen most recently (${num(toplam)} in total).`,
    gizli: (n) => (bir(n) ? "1 resolved line is hidden; it opens again if the same error comes back." : `${num(n)} resolved lines are hidden; a line opens again if the same error comes back.`),
    cozuldu: "Resolve",
    cozulmus: "Resolved",
    hepsiCozuldu: (n) => `Mark all as resolved (${num(n)})`,
    isaretlendi: (n) => (bir(n) ? "1 line marked as resolved" : `${num(n)} lines marked as resolved`),
    acikSatirYok: "No open lines",
    arama: {
      etiket: "The code or record number shown on the alert",
      yerTutucu: "P-900 or 483920",
      ara: "Search",
      kaldir: "Clear search",
      anlasilmadi: "Couldn’t find a code or a record number in that",
      ornek: "It’s in brackets at the end of the alert: (P-900, record 483920). You can also paste the text from Copy.",
      kasanin: (kod) => `${kod} is a till code, not a panel code`,
      kasada: "On the till, look in Admin › Error log.",
      taninmiyor: (kod) => `${kod} isn’t known in this version`,
      yok: "No line in the error log matches this search",
      yokNeden: (gun) => `Lines are kept for ${cogul(gun, "day", "days")}; nothing is written while the database can’t be reached, for a minute after that, or for alerts the person can fix.`,
      bulunan: (n) => `${cogul(n, "line", "lines")} found, including resolved ones`,
      yakin: "That number isn’t on a line: a line keeps its last 5 numbers and leaves out one that repeats within 10 seconds. Showing the lines with the same code; check the time.",
    },
  },
});
