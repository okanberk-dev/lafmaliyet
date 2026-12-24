import { katalog } from "@/lib/dil/katalog";

type Durum = "approved" | "rejected" | "superseded" | "expired" | "revoked";

/** İsteğin sonucunun başlığı İngilizcede bütün türlerde aynı kalıpla: "Request approved: Cash report correction · 22 October" */
const SONUC_EN: Record<Durum, string> = { approved: "approved", rejected: "rejected", superseded: "closed", expired: "expired", revoked: "removed" };

/** Personelin isteğinin sonucu: zil satırı ve telefon bildirimi (docs/ONAYLAR.md › Bildirimler) */
export const istekSonucuMetin = katalog("istek sonucu", {
  tr: {
    yonetici: (not: string) => `Yönetici: ${not}`,
    nedeniPanelde: "Nedeni panelde",
    kapali: (gun: string, durum: Durum) =>
      `${gun}: kapalı gün ${{ approved: "onaylandı", rejected: "reddedildi", revoked: "geri alındı", superseded: "kapandı", expired: "süresi doldu" }[durum]}`,
    kapaliKalkti: "Kapalı işareti kalktı; raporu girin",
    kapaliGec: "Kafe açıktıysa raporu Z fotoğrafıyla geç rapor olarak girin; yönetici onaylar.",
    kapaliYonetici: "Raporu yönetici girecek; Z raporunu yöneticiye iletin.",
    /** Yalnız İngilizcede kullanılır; Türkçe başlık türe göre kurulur (src/lib/cash-requests.ts › staffResultBell) */
    sonuc: (baslik: string, durum: Durum) => `${baslik}: ${{ approved: "onaylandı", rejected: "reddedildi", revoked: "geri alındı", superseded: "kapandı", expired: "süresi doldu" }[durum]}`,
    govde: {
      "kasa-duzeltme": { approved: "Rapor güncellendi", rejected: "Rapor değişmedi" },
      "kasa-silme": { approved: "Rapor silindi", rejected: "Rapor yerinde kaldı" },
      "kasa-gec": { approved: "Rapor kayda geçti", rejected: "Rapor kaydedilmedi" },
      "kasa-cikan": { approved: "Kasaya işlendi", rejected: "Kasa değişmedi" },
      "foto-kaldir": { approved: "Fotoğraf rapordan çıkarıldı", rejected: "Fotoğraf yerinde kaldı" },
      "kapali-gun": { approved: "Eksik rapor ve liste uyarıları kalktı", rejected: "Raporu girin" },
    },
    not: (not: string) => `Not: ${not}`,
    notYok: "Yönetici not yazmadı",
    zayi: {
      baslik: (tur: "zayi-gec" | "zayi-sil", durum: Exclude<Durum, "revoked">, kalem: string) =>
        durum === "superseded" ? `İstek kapandı: ${kalem}` : `${tur === "zayi-gec" ? "Geç kayıt" : "Silme"} ${{ approved: "onaylandı", rejected: "reddedildi", expired: "süresi doldu" }[durum]}: ${kalem}`,
      eklendi: "Kayıt listeye eklendi",
      cikti: "Kayıt listeden çıktı",
      silindi: (kalem: string, gun: string, kim: string) => `Kaydınız silindi: ${kalem} (${gun}) · ${kim} istedi`,
    },
    karaoke: {
      baslik: (durum: Exclude<Durum, "revoked">, zaman: string) =>
        durum === "superseded" ? `İstek kapandı: karaoke sayacı ${zaman}` : `Silme ${{ approved: "onaylandı", rejected: "reddedildi", expired: "süresi doldu" }[durum]}: karaoke sayacı ${zaman}`,
      cikti: "Sayaç listeden çıktı",
    },
  },
  en: {
    yonetici: (not) => `Admin: ${not}`,
    nedeniPanelde: "The reason is in the panel",
    kapali: (gun, durum) => `${gun}: closed day ${SONUC_EN[durum]}`,
    kapaliKalkti: "The closed mark was removed; enter the report",
    kapaliGec: "If the shop was open, enter the report as a late report with the Z photo; an admin approves it.",
    kapaliYonetici: "An admin will enter the report; pass the Z report on to them.",
    sonuc: (baslik, durum) => `Request ${SONUC_EN[durum]}: ${baslik}`,
    govde: {
      "kasa-duzeltme": { approved: "Report updated", rejected: "The report didn’t change" },
      "kasa-silme": { approved: "Report deleted", rejected: "The report was kept" },
      "kasa-gec": { approved: "Report saved", rejected: "The report wasn’t saved" },
      "kasa-cikan": { approved: "Added to the till", rejected: "The till didn’t change" },
      "foto-kaldir": { approved: "Photo removed from the report", rejected: "The photo was kept" },
      "kapali-gun": { approved: "The missing report and checklist warnings are gone", rejected: "Enter the report" },
    },
    not: (not) => `Note: ${not}`,
    notYok: "The admin left no note",
    zayi: {
      baslik: (tur, durum, kalem) => (durum === "superseded" ? `Request closed: ${kalem}` : `${tur === "zayi-gec" ? "Late entry" : "Deletion"} ${SONUC_EN[durum]}: ${kalem}`),
      eklendi: "The entry was added to the list",
      cikti: "The entry was taken off the list",
      silindi: (kalem, gun, kim) => `Your entry was deleted: ${kalem} (${gun}) · requested by ${kim}`,
    },
    karaoke: {
      baslik: (durum, zaman) => (durum === "superseded" ? `Request closed: karaoke timer ${zaman}` : `Deletion ${SONUC_EN[durum]}: karaoke timer ${zaman}`),
      cikti: "The timer was taken off the list",
    },
  },
});
