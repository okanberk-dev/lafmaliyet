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

export const sayilmayanSatirMetni = katalog("sayılmayan ürünün satırı", {
  tr: {
    eksi: {
      simdi: "Sayılmadan satıldığı için stok sıfırın altında görünüyor. Sayınca düzelir.",
      deneme: "Eksi, deneme döneminden kaldı.",
      duzeldi: "Bu sayımda stok sıfırın altındaydı.",
      stok: (n: number) => `Şu anki stok: ${stokYaz(n, "tr")}`,
    },
  },
  en: {
    eksi: {
      simdi: "Sold before it was counted, so the stock shows below zero. Count it to put it right.",
      deneme: "The minus is from the trial period.",
      duzeldi: "Stock was below zero at this count.",
      stok: (n) => `Stock now: ${stokYaz(n, "en")}`,
    },
  },
});
