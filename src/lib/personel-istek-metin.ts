import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const istekTuruMetin = katalog("istekTuru", {
  tr: {
    "kasa-duzeltme": "Kasa düzeltmesi",
    "kasa-silme": "Kasa raporu silme",
    "kasa-gec": "Geç kasa raporu",
    "kasa-cikan": "Kasadan çıkan",
    "foto-kaldir": "Fotoğraf kaldırma",
    "kapali-gun": "Kapalı gün",
    "zayi-gec": "Geç zayi / ikram",
    "zayi-sil": "Zayi silme",
    "mal-taslak": "Mal siparişi taslağı",
    "karaoke-sil": "Karaoke sayacı silme",
  },
  en: {
    "kasa-duzeltme": "Cash report correction",
    "kasa-silme": "Cash report deletion",
    "kasa-gec": "Late cash report",
    "kasa-cikan": "Cash out",
    "foto-kaldir": "Photo removal",
    "kapali-gun": "Closed day",
    "zayi-gec": "Late waste / comp",
    "zayi-sil": "Waste deletion",
    "mal-taslak": "Goods order draft",
    "karaoke-sil": "Karaoke timer deletion",
  },
});

export const istekSayiMetin = katalog("istekSayi", {
  tr: {
    "kasa-duzeltme": "kasa düzeltmesi",
    "kasa-silme": "kasa raporu silme isteği",
    "kasa-gec": "geç kasa raporu",
    "kasa-cikan": "kasadan çıkan isteği",
    "foto-kaldir": "fotoğraf kaldırma isteği",
    "kapali-gun": "kapalı gün bildirimi",
    "zayi-gec": "geç zayi / ikram",
    "zayi-sil": "zayi silme isteği",
    "mal-taslak": "mal siparişi taslağı",
    "karaoke-sil": "karaoke sayacı silme isteği",
  },
  en: {
    "kasa-duzeltme": "cash report correction",
    "kasa-silme": "cash report deletion request",
    "kasa-gec": "late cash report",
    "kasa-cikan": "cash out request",
    "foto-kaldir": "photo removal request",
    "kapali-gun": "closed day notice",
    "zayi-gec": "late waste / comp",
    "zayi-sil": "waste deletion request",
    "mal-taslak": "goods order draft",
    "karaoke-sil": "karaoke timer deletion request",
  },
});

export const istekDurumuMetin = katalog("istekDurumu", {
  tr: {
    pending: "Onay bekliyor",
    approved: "Onaylandı",
    rejected: "Reddedildi",
    withdrawn: "Geri çekildi",
    superseded: "Kapandı",
    expired: "Süresi doldu",
    done: "Tamamlandı",
    cancelled: "Geri alındı",
    revoked: "Kaldırıldı",
  },
  en: {
    pending: "Waiting for approval",
    approved: "Approved",
    rejected: "Rejected",
    withdrawn: "Withdrawn",
    superseded: "Closed",
    expired: "Expired",
    done: "Completed",
    cancelled: "Undone",
    revoked: "Removed",
  },
});

export const istekHataMetin = katalog("istekHata", {
  tr: {
    decided: "Bu istek zaten karara bağlanmış; sayfayı yenileyin",
    changed: "İstek siz bakarken değişti; yeniden bakın",
    self: "Kendi isteğinizi onaylayamazsınız",
    expired: "Süresi doldu",
    notFound: "İstek bulunamadı; sayfayı yenileyin",
    notPending: "İstek bulunamadı ya da artık beklemede değil",
    adminDirect: "Yönetici doğrudan yapar; istek gerekmez",
    adminOnly: "Yalnız yönetici karar verir",
    held: "Bu fotoğraf onay bekleyen bir istekte",
    keyTaken: "Bu istek başka bir hesaptan gönderilmiş; sayfayı yenileyin",
    /** Aynı istemci anahtarıyla yeniden gönderilen istek artık beklemede değil (karara bağlandı, geri çekildi, kapandı) */
    keyClosed: "Bu istek zaten karara bağlandı ya da kapandı; sayfayı yenileyin",
    otherBranch: "Bu istek başka bir şubenin; yalnız kendi şubenizin isteklerini karara bağlayabilirsiniz",
    deletedBranch: "Bu isteğin şubesi Silinenler'de: karar vermek için önce şubeyi geri alın",
    /** src/lib/menu/branches.ts › resolveNewProductBranches: önerinin onayında şube seçimi */
    branchRequired: "Hangi şubede satılacağını seçin",
    branchClosed: "Seçilen şubelerden biri açık bir şube değil; sayfayı yenileyin",
  },
  en: {
    decided: "This request has already been decided; refresh the page",
    changed: "The request changed while you were looking at it; check it again",
    self: "You can’t approve your own request",
    expired: "Expired",
    notFound: "Request not found; refresh the page",
    notPending: "Request not found or no longer waiting",
    adminDirect: "An admin does this directly; no request is needed",
    adminOnly: "Only an admin can decide",
    held: "This photo is part of a request waiting for approval",
    keyTaken: "This request was sent from another account; refresh the page",
    keyClosed: "This request has already been decided or closed; refresh the page",
    otherBranch: "This request belongs to another branch; you can only decide on your own branch’s requests",
    deletedBranch: "This request’s branch is in Deleted: restore the branch first, then decide",
    branchRequired: "Choose which branches will sell it",
    branchClosed: "One of the branches you chose isn’t open; refresh the page",
  },
});
hatalariKaydet(istekHataMetin);

export const istekSiniriMetin = katalog("istek sınırları", {
  tr: {
    acik: (n: string) => `Onay bekleyen ${n} isteğiniz var; yöneticinin karar vermesini bekleyin ya da birini geri çekin`,
    bugun: (n: string) => `Bugün en çok ${n} istek açılabilir; yarın yeniden deneyin`,
    konu: (n: string) => `Bu konuda bugün en çok ${n} istek açılabilir; yöneticiye yazın`,
  },
  en: {
    acik: (n) => `You have ${n} ${String(n) === "1" ? "request" : "requests"} waiting for approval; wait for the admin to decide or withdraw one`,
    bugun: (n) => `Up to ${n} requests can be opened today; try again tomorrow`,
    konu: (n) => `Up to ${n} requests can be opened about this today; write to an admin`,
  },
});
