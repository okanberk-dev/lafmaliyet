import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const zayiIstekMetin = katalog("zayiIstek", {
  tr: {
    windowOld: "Bu gün 14 günden eski; yalnız yönetici girer",
    backToday: "Bugüne dön",
    lateTitle: "Geç kayıt isteği",
    lateHint: "Bu güne kayıt yöneticinin onayıyla girer. Onaylanınca listeye eklenir.",
    messageLabel: "Yöneticiye açıklama",
    send: "Onaya gönder",
    sameRequest: "Aynı istek bekliyor; miktarı birleştirmek için geri çekip yeniden gönderin",
    useDirect: "Bu güne doğrudan girebilirsiniz; istek gerekmez",
    directOnly: "Personel doğrudan yalnız bugüne ya da düne (kasa raporu girilene kadar) kayıt girer; önceki günler için geç kayıt isteği gönderin",
    deleteOnly: "Bu kaydı yalnız giren kişi bugün ya da dün (kasa raporu girilene kadar) siler; öteki durumda silinmesini isteyin",
    deleteDirect: "Bu kaydı kendiniz silebilirsiniz; istek gerekmez",
    deleteOld: "Bu kayıt 14 günden eski; yalnız yönetici siler",
    deleteAsk: "Silinmesini iste",
    reasonLabel: "Neden?",
    pending: "Onay bekliyor",
    withdraw: "Geri çek",
    gone: "Kayıt zaten silinmişti",
    deleted: "Kayıt silindi",
    messageShort: "Açıklama en az 3 karakter olmalı",
  },
  en: {
    windowOld: "This day is more than 14 days ago; only an admin can enter it",
    backToday: "Back to today",
    lateTitle: "Late entry request",
    lateHint: "Entries for this day need an admin’s approval. Once approved, they’re added to the list.",
    messageLabel: "Note to the admin",
    send: "Send for approval",
    sameRequest: "The same request is already waiting; to combine the quantities, withdraw it and send again",
    useDirect: "You can enter this day directly; no request needed",
    directOnly: "Staff can enter directly only for today or yesterday (until the cash report is in); for earlier days, send a late entry request",
    deleteOnly: "Only the person who made this entry can delete it, today or yesterday (until the cash report is in); otherwise ask for it to be deleted",
    deleteDirect: "You can delete this entry yourself; no request needed",
    deleteOld: "This entry is more than 14 days old; only an admin can delete it",
    deleteAsk: "Ask to delete",
    reasonLabel: "Why?",
    pending: "Waiting for approval",
    withdraw: "Withdraw",
    gone: "The entry had already been deleted",
    deleted: "Entry deleted",
    messageShort: "The note must be at least 3 characters",
  },
});
hatalariKaydet(zayiIstekMetin);

export const ikramMetin = katalog("ikram", {
  tr: {
    /** Paneldeki ürün ikramının rozeti, AsilPOS'un gün sonu geldiyse */
    notCounted: "Sayılmıyor: AsilPOS'taki ikram sayılıyor",
    /** AsilPOS'un ikram listesinin başlığı (listede zayi satırları da var) */
    listTitle: "AsilPOS'ta işaretlenen ikram ve zayi",
    /** Bu gün AsilPOS'ta ikram ya da zayi yok */
    none: "AsilPOS'ta bu gün ikram ya da zayi işaretlenmedi.",
    /** AsilPOS günü (bugün), gün sonu henüz gelmedi */
    waiting: "AsilPOS'un bu günün sonu gelmedi; ikram ve zayi gün sonuyla gelir.",
    /** Ürünü bulunamayan satır (yönetici; Ayarlar › AsilPOS'ta bağlanır) */
    unmatched: "ürüne bağlı değil: tüketime girmez",
    /** HİZMET'e bağlı satır (karaoke odası gibi): tüketime girmez, bağlanacak bir şey yok */
    service: "hizmet: tüketime girmez",
    /** Paneldeki ürün zayisinin rozeti: aynı gün aynı ürün AsilPOS'ta da zayi yazıldı (ikisi de sayılır) */
    maybeTwice: "AsilPOS'ta da zayi yazıldı: aynı zayiyse bu kayıt silinmeli",
    /** AsilPOS gününde Zayi formunun notu (ürün zayisi iki yerden girilmesin) */
    zayiNote: "Kasada AsilPOS'ta “Zayi yaz” ile işaretlenen ürün gün sonuyla buraya gelir; panele ayrıca girmeyin.",
    /** Gün sonu gelmeyen geçmiş AsilPOS günü: ürün ikramı panelden girilebilir */
    waitingPast: "AsilPOS'un bu günün sonu gelmedi. Ürün ikramı bu güne panelden girilebilir; gün sonu sonradan gelirse AsilPOS'taki sayılır.",
  },
  en: {
    notCounted: "Not counted: the comp in AsilPOS is counted",
    listTitle: "Comps and waste marked in AsilPOS",
    none: "No comps or waste were marked in AsilPOS on this day.",
    waiting: "The AsilPOS end of day for this day hasn’t arrived; comps and waste arrive with the end of day.",
    unmatched: "not linked to a product: not counted in usage",
    service: "service: not counted in usage",
    maybeTwice: "Also entered as waste in AsilPOS: if it’s the same item, this entry should be deleted",
    zayiNote: "Products marked with “Write off” on the AsilPOS till arrive here with the end of day; don’t enter them here again.",
    waitingPast: "The AsilPOS end of day for this day hasn’t arrived. Product comps can be entered here for this day; if it arrives later, the AsilPOS ones are counted.",
  },
});
hatalariKaydet(ikramMetin);

export const zayiEkMetin = katalog("zayi ekleri", {
  tr: {
    urunIkrami: (gunden: string) => `Ürün ikramı ${gunden} beri AsilPOS'ta işaretlenir. Burada hammadde ikramı ve zayi girilir.`,
    urunIkramiKapali: (gunden: string, nerede: string) => `Ürün ikramı ${gunden} beri AsilPOS'ta işaretlenir, panele girilmez. ${nerede}`,
    buradaGirilir: "Burada hammadde ikramı ve zayi girilir.",
    zayideGirilir: "Hammadde ikramı ve zayi Zayi & ikram'da girilir.",
    kartlaGirilir: "Hammadde ikramı ve zayi buradan kartla girilir.",
    kisi: { personel: "personel", musteri: "müşteri", patron: "patron" },
  },
  en: {
    urunIkrami: (gunden) => `Product comps have been marked in AsilPOS since ${gunden}. Enter ingredient comps and waste here.`,
    urunIkramiKapali: (gunden, nerede) => `Product comps have been marked in AsilPOS since ${gunden} and aren’t entered here. ${nerede}`,
    buradaGirilir: "Enter ingredient comps and waste here.",
    zayideGirilir: "Enter ingredient comps and waste in Waste & comps.",
    kartlaGirilir: "Ingredient comps and waste can be entered from here with a card.",
    kisi: { personel: "staff", musteri: "customer", patron: "owner" },
  },
});
