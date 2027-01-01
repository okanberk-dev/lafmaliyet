/** Kişisel hatırlatıcıların ortak sözleri: tekrar, ses, gruplar, zaman (src/lib/user-reminders.ts) ve eylem iletileri */

import { hatalariKaydet, hataKaydet } from "./dil/hata";
import { katalog } from "./dil/katalog";
import { dayLocative } from "./reminders";

export const hatirlaticiOrtakMetin = katalog("hatırlatıcı", {
  tr: {
    ses: { tek: "Tek ses", tekNot: "Bir kez çalar", surekli: "Sürekli", surekliNot: "Durdurana kadar çalar", yok: "Sessiz", yokNot: "Yalnız bildirim" },
    tekrar: { none: "Bir kez", daily: "Her gün", weekly: "Her hafta", monthly: "Her ay" },
    grup: { overdue: "Gecikti", today: "Bugün", tomorrow: "Yarın", week: "Bu hafta", later: "Daha sonra" },
    dun: "Dün",
    gunler: ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"] as readonly string[],
    aylar: ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"] as readonly string[],
    haftalik: (gun: string) => `Her hafta ${gun}`,
    aylik: (gun: number) => `Her ay ${dayLocative(gun)}`,
    azOnce: "az önce",
    dkOnce: (n: number) => `${n} dk önce`,
    saatOnce: (n: number) => `${n} saat önce`,
    gunOnce: (n: number) => `${n} gün önce`,
  },
  en: {
    ses: { tek: "One sound", tekNot: "Rings once", surekli: "Continuous", surekliNot: "Rings until you stop it", yok: "Silent", yokNot: "Notification only" },
    tekrar: { none: "Once", daily: "Every day", weekly: "Every week", monthly: "Every month" },
    grup: { overdue: "Overdue", today: "Today", tomorrow: "Tomorrow", week: "This week", later: "Later" },
    dun: "Yesterday",
    gunler: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    aylar: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    haftalik: (gun) => `Every ${gun}`,
    aylik: (gun) => `Monthly on day ${gun}`,
    azOnce: "just now",
    dkOnce: (n) => `${n} min ago`,
    saatOnce: (n) => `${n} ${n === 1 ? "hour" : "hours"} ago`,
    gunOnce: (n) => `${n} ${n === 1 ? "day" : "days"} ago`,
  },
});

/** Eylemlerin iletileri (src/server/actions/user-reminders.ts): Türkçesi orada, İngilizcesi kayıt defterinde */
export const hatirlaticiHata = katalog("hatırlatıcı iletileri", {
  tr: {
    bulunamadi: "Hatırlatıcı bulunamadı",
    yalnizKendinize: "Hatırlatıcıyı yalnız kendinize kurabilirsiniz",
    yalnizEkibinize: "Hatırlatıcıyı yalnız kendinize ya da kendi şubenizin etkin çalışanlarına kurabilirsiniz",
    kisiYok: "Kişi bulunamadı",
    zatenTamam: "Bu hatırlatıcı zaten tamamlanmış",
    ertelenemez: "Tamamlanmış hatırlatıcı ertelenemez",
    saatBicimi: "Saat SS:DD biçiminde olmalı (ör. 15:30)",
    baslikGerekli: "Başlık gerekli",
    baslikUzun: "Başlık çok uzun",
    /** Asistanın kartı: yazarken bakılır */
    kartDegisti: "Hatırlatıcınız bu arada değişti ya da silindi; kartı yeniden isteyin.",
    ayniVar: "Aynı başlık ve günle bir hatırlatıcınız bu arada eklendi; kartı yeniden isteyin.",
  },
  en: {
    bulunamadi: "Reminder not found",
    yalnizKendinize: "You can set reminders only for yourself",
    yalnizEkibinize: "You can set reminders only for yourself or active staff in your own branch",
    kisiYok: "Person not found",
    zatenTamam: "This reminder is already done",
    ertelenemez: "A reminder that is done can’t be postponed",
    saatBicimi: "The time must be in HH:MM format (e.g. 15:30)",
    baslikGerekli: "Title is required",
    baslikUzun: "Title is too long",
    kartDegisti: "Your reminder changed or was deleted in the meantime; ask for the card again.",
    ayniVar: "A reminder of yours with the same title and day was added in the meantime; ask for the card again.",
  },
});
hatalariKaydet(hatirlaticiHata);

/** Açık hatırlatıcı sınırı: kendi listesi ya da başkasınınki */
export const hatirlaticiSiniri = (kendisi: boolean, n: number): string =>
  kendisi
    ? hataKaydet({ tr: `En fazla ${n} açık hatırlatıcı olabilir; tamamlananları ya da gereksizleri silin`, en: `You can have at most ${n} open reminders; delete the ones that are done or not needed` })
    : hataKaydet({ tr: `Bu kişinin ${n} açık hatırlatıcısı var; önce birkaçını kapatması gerekir`, en: `This person has ${n} open reminders; they need to close a few first` });
