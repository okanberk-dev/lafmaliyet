/**
 * Sayılmayan ürünün satırının metinleri, kişinin dilinde (docs/DIL.md). Hangisinin yazılacağı ./sayilmayan-satir.ts. "Sıfırla"
 * hiçbir metinde önerilmez.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";
import { sayiYaz } from "./sayim-onay-metin";

/** Eksi stok "−2" diye yazılır (fark sütunundaki gibi) */
const stokYaz = (n: number, dil: "tr" | "en") => (n < 0 ? `−${sayiYaz(-n, dil)}` : sayiYaz(n, dil));

const parca = (n: number) => `${sayiYaz(n, "en")} ${n === 1 ? "pc" : "pcs"}`;

export const sayilmayanSatirMetni = katalog("sayılmayan ürünün satırı", {
  tr: {
    eksi: {
      simdi: "Sayılmadan satıldığı için stok sıfırın altında görünüyor. Sayınca düzelir.",
      deneme: "Eksi, deneme döneminden kaldı.",
      duzeldi: "Bu sayımda stok sıfırın altındaydı.",
      stok: (n: number) => `Şu anki stok: ${stokYaz(n, "tr")}`,
    },
    /** `sayim`: "Sayım #2" */
    baska: {
      iptal: (sayim: string, n: number) => `${sayim}: ${sayiYaz(n, "tr")} adet okutuldu. O sayım iptal edildi, stoğa girmedi.`,
      geri_cekildi: (sayim: string, n: number) => `${sayim}: ${sayiYaz(n, "tr")} adet okutuldu. O sayım geri çekildi, stoğa girmedi.`,
      suruyor: (sayim: string, n: number) => `${sayim}: şu an sayılıyor, ${sayiYaz(n, "tr")} adet okutuldu.`,
      sayildi: (sayim: string, n: number) => `${sayim}: ${sayiYaz(n, "tr")} adet sayıldı.`,
    },
  },
  en: {
    eksi: {
      simdi: "Sold before it was counted, so the stock shows below zero. Count it to put it right.",
      deneme: "The minus is from the trial period.",
      duzeldi: "Stock was below zero at this count.",
      stok: (n) => `Stock now: ${stokYaz(n, "en")}`,
    },
    baska: {
      iptal: (sayim, n) => `Scanned in ${sayim}: ${parca(n)}. That count was cancelled, so it is not in the stock.`,
      geri_cekildi: (sayim, n) => `Scanned in ${sayim}: ${parca(n)}. That count was withdrawn, so it is not in the stock.`,
      suruyor: (sayim, n) => `Being counted in ${sayim}: ${parca(n)}.`,
      sayildi: (sayim, n) => `Counted in ${sayim}: ${parca(n)}.`,
    },
  },
});
