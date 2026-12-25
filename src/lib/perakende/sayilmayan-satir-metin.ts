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
const urunler = (n: number) => `${sayiYaz(n, "en")} ${n === 1 ? "product" : "products"}`;
const barkodlar = (n: number) => `${sayiYaz(n, "en")} unknown ${n === 1 ? "barcode" : "barcodes"}`;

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
    /** İptal penceresi: okutulan ürün ve adet; `barkod` ürünü olmayan kodlar, `yalnizBarkod` başka okutma yokken */
    iptal: {
      urun: (n: number, adet: number) => `Bu sayımda ${sayiYaz(n, "tr")} ürün (${sayiYaz(adet, "tr")} adet) okutuldu. İptal ederseniz stoğa girmez, yeniden okutulması gerekir.`,
      barkod: (n: number) => `${sayiYaz(n, "tr")} bilinmeyen barkod da okutuldu.`,
      yalnizBarkod: (n: number) => `Bu sayımda ${sayiYaz(n, "tr")} bilinmeyen barkod okutuldu.`,
    },
    /** Okutmaları stoğa girmeyen sayımda kalan ürünler: o sayımın sayfasında (`burada`) ve sonraki sayımın onayında (`onayda`) */
    unutulan: {
      baslik: "Okutuldu ama stoğa girmedi",
      burada: {
        urun: (n: number, adet: number) => `${sayiYaz(n, "tr")} ürün (${sayiYaz(adet, "tr")} adet) yalnız bu sayımda okutuldu, stoğa girmedi. Yeni bir sayımda okutulması gerekir.`,
        yalnizBarkod: (n: number) => `${sayiYaz(n, "tr")} bilinmeyen barkod yalnız bu sayımda okutuldu.`,
      },
      onayda: {
        urun: (n: number, adet: number, geriCekilen: boolean) => `${sayiYaz(n, "tr")} ürün (${sayiYaz(adet, "tr")} adet) yalnız ${geriCekilen ? "iptal edilen ya da geri çekilen" : "iptal edilen"} bir sayımda okutuldu, stoğa girmedi. Bu sayımda da okutulmadı.`,
        yalnizBarkod: (n: number, geriCekilen: boolean) => `${sayiYaz(n, "tr")} bilinmeyen barkod yalnız ${geriCekilen ? "iptal edilen ya da geri çekilen" : "iptal edilen"} bir sayımda okutuldu.`,
      },
      barkod: (n: number) => `${sayiYaz(n, "tr")} bilinmeyen barkod da yalnız orada okutuldu.`,
      goster: "Ürünleri göster",
      fazla: (n: number) => `ve ${sayiYaz(n, "tr")} ürün daha`,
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
    iptal: {
      urun: (n, adet) => `${urunler(n)} (${parca(adet)}) ${n === 1 ? "was" : "were"} scanned in this count. If you cancel it, ${n === 1 ? "it" : "they"} will not go into the stock and must be scanned again.`,
      barkod: (n) => `${barkodlar(n)} ${n === 1 ? "was" : "were"} scanned too.`,
      yalnizBarkod: (n) => `${barkodlar(n)} ${n === 1 ? "was" : "were"} scanned in this count.`,
    },
    unutulan: {
      baslik: "Scanned but not in the stock",
      burada: {
        urun: (n, adet) => `${urunler(n)} (${parca(adet)}) ${n === 1 ? "was" : "were"} scanned only in this count and did not go into the stock. Scan ${n === 1 ? "it" : "them"} in a new count.`,
        yalnizBarkod: (n) => `${barkodlar(n)} ${n === 1 ? "was" : "were"} scanned only in this count.`,
      },
      onayda: {
        urun: (n, adet, geriCekilen) => `${urunler(n)} (${parca(adet)}) ${n === 1 ? "was" : "were"} scanned only in a cancelled ${geriCekilen ? "or withdrawn " : ""}count and did not go into the stock. ${n === 1 ? "It was" : "They were"} not scanned in this count either.`,
        yalnizBarkod: (n, geriCekilen) => `${barkodlar(n)} ${n === 1 ? "was" : "were"} scanned only in a cancelled ${geriCekilen ? "or withdrawn " : ""}count.`,
      },
      barkod: (n) => `${barkodlar(n)} ${n === 1 ? "was" : "were"} scanned only there too.`,
      goster: "Show the products",
      fazla: (n) => `and ${sayiYaz(n, "en")} more ${n === 1 ? "product" : "products"}`,
    },
  },
});
