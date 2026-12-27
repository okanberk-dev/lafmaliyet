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
      `Sunucu: sayfa ve bağlantı hataları. İşlem: bir düğmenin "İşlem tamamlanamadı" dediği hata. Tarayıcı: ekranın kendi hatası. CSP: güvenlik politikasının engellediği kaynak. Kişisel veri ve parola yazılmaz. Günde sunucu ve işlemde ${sunucu}, tarayıcı ve CSP'de ${tarayici} farklı hata satır açar; sonrakiler yalnız sayılır.`,
    acikYok: "Açık hata yok",
    son: (an: string) => `son ${an}`,
    ilk: (an: string) => `ilk ${an}`,
    hataKodu: "hata kodu",
    ayrinti: "Ayrıntı",
    ad: "Ad:",
    yer: "Yer:",
    sonGorulen: (n: number, toplam: number) => `Son görülen ${n} açık satır gösteriliyor (toplam ${toplam}).`,
    gizli: (n: number) => `${n} çözülmüş satır gizli; aynı hata yeniden görülürse açılır.`,
    cozuldu: "Çözüldü",
    hepsiCozuldu: (n: number) => `Hepsi çözüldü (${n})`,
    isaretlendi: (n: number) => `${n} satır çözüldü işaretlendi`,
    acikSatirYok: "Açık satır yok",
  },
  en: {
    baslik: "Error log",
    kayitOkunamadi: "The log couldn’t be read",
    okunamadi: "The error log couldn’t be read; refresh the page",
    aciklama: (gun) => `The panel’s errors are kept for ${cogul(gun, "day", "days")}; the same error stays on one line. For a server error, admins get at most one email a day. Mark an error as resolved once it’s fixed; if it comes back, its line opens again.`,
    ayrintili: (sunucu, tarayici) =>
      `Server: page and connection errors. Action: an error where a button said “Couldn’t complete this”. Browser: an error of the screen itself. CSP: a source blocked by the security policy. Personal data and passwords are never saved. Each day, up to ${sunucu} different server and action errors and ${tarayici} browser and CSP errors get their own line; the rest are only counted.`,
    acikYok: "No open errors",
    son: (an) => `last seen ${an}`,
    ilk: (an) => `first seen ${an}`,
    hataKodu: "error code",
    ayrinti: "Details",
    ad: "Name:",
    yer: "Where:",
    sonGorulen: (n, toplam) => `Showing the ${cogul(n, "open line", "open lines")} seen most recently (${num(toplam)} in total).`,
    gizli: (n) => (bir(n) ? "1 resolved line is hidden; it opens again if the same error comes back." : `${num(n)} resolved lines are hidden; a line opens again if the same error comes back.`),
    cozuldu: "Mark as resolved",
    hepsiCozuldu: (n) => `Mark all as resolved (${num(n)})`,
    isaretlendi: (n) => (bir(n) ? "1 line marked as resolved" : `${num(n)} lines marked as resolved`),
    acikSatirYok: "No open lines",
  },
});
