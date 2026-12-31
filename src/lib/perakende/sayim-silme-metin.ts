/**
 * Sayımı silmenin ve Silinenler'in metinleri, ekranın dilinde (docs/MAGAZA-STOK.md › Sayımı silme). Başlıklarda ve düğmelerde
 * sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil
 */

import { katalog } from "../dil/katalog";

export const sayimSilmeMetinleri = katalog("sayım silme", {
  tr: {
    sil: "Sil",
    silEtiket: (belge: string) => `${belge}: sil`,
    baslik: (belge: string) => `${belge} silinsin mi?`,
    /** Adetleri bir toplamada olan sayımda; nedeni hata-metin.ts `silme` */
    silinmez: (belge: string) => `${belge} şimdi silinemez`,
    /** Kasanın uyguladığı sayımda: silmek stoğu geri çevirmez */
    uygulandi: "Stok ve kayıp raporu değişmez: kasanın bu sayımla yazdığı adetler yerinde kalır. Stok yanlışsa yeni sayım açın.",
    uygulanmadi: "Bu sayım stoğa yazılmamıştı, stok değişmez. Sayılan adetler artık toplanmaz.",
    sure: (gun: number) => `Sayım listeden kalkar. ${gun} gün içinde bu sayfanın altındaki Silinenler'den geri alabilirsiniz.`,
    silindi: (belge: string) => `${belge} silindi`,
    silinenler: "Silinenler",
    silinenlerAciklama: (gun: number) => `Silinen sayım ${gun} gün burada durur, sonra geri alınamaz.`,
    kim: (ad: string) => `${ad} sildi`,
    kaldi: (gun: number) => (gun === 1 ? "Geri almak için son gün" : `Geri almak için ${gun} gün kaldı`),
    geriAl: "Geri al",
    geriAlEtiket: (belge: string) => `${belge}: geri al`,
    alindi: (belge: string) => `${belge} listeye döndü`,
    /** Silinen sayımın kendi sayfasında */
    sayfada: "Bu sayım silindi",
  },
  en: {
    sil: "Delete",
    silEtiket: (belge) => `${belge}: delete`,
    baslik: (belge) => `Delete ${belge}?`,
    silinmez: (belge) => `${belge} can't be deleted now`,
    uygulandi: "Stock and the loss report don't change: the quantities the till wrote from this count stay. If stock is wrong, start a new count.",
    uygulanmadi: "This count was never written to stock, so stock doesn't change. Its quantities can no longer be added up.",
    sure: (gun) => `The count leaves the list. You can bring it back from Deleted counts at the bottom of this page within ${gun} days.`,
    silindi: (belge) => `${belge} was deleted`,
    silinenler: "Deleted counts",
    silinenlerAciklama: (gun) => `A deleted count stays here for ${gun} days. After that it can't be brought back.`,
    kim: (ad) => `Deleted by ${ad}`,
    kaldi: (gun) => (gun === 1 ? "Last day to bring it back" : `${gun} days left to bring it back`),
    geriAl: "Bring back",
    geriAlEtiket: (belge) => `${belge}: bring back`,
    alindi: (belge) => `${belge} is back on the list`,
    sayfada: "This count was deleted",
  },
});

export type SayimSilmeMetinleri = typeof sayimSilmeMetinleri.tr;
