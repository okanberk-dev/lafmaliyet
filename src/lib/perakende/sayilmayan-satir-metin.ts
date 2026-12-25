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
const iptalEderseniz = (n: number) => `If you cancel it, ${n === 1 ? "it" : "they"} will not go into the stock and must be scanned again.`;
const urunler = (n: number) => `${sayiYaz(n, "en")} ${n === 1 ? "product" : "products"}`;
const barkodlar = (n: number) => `${sayiYaz(n, "en")} unknown ${n === 1 ? "barcode" : "barcodes"}`;
/** `deneme`: aralarında, gerçek stoğa girmeyen bir deneme sayımında sayılan var */
interface UnutulanEki {
  yer?: string;
  deneme?: boolean;
}
const sayilmadi = (n: number, { yer, deneme }: UnutulanEki, de = "") => `${n === 1 ? "has" : "have"} not been counted ${yer ? `here (${yer}) ` : ""}since${de}${deneme ? ", except in the trial" : ""}`;
const sayilmadiTr = ({ yer, deneme }: UnutulanEki) => `o zamandan beri ${yer ? `burada (${yer}) ` : ""}${deneme ? "deneme dışında " : ""}sayılmadı`;
/** Ürünü olmayan barkod için ne yapılacağı */
const katalogaEkle = (n: number) => (n === 1 ? "Add this product to the catalogue, then scan it in a new count." : "Add these products to the catalogue, then scan them in a new count.");
const katalogaEkleTr = (n: number) => `${n === 1 ? "Bu ürünü" : "Bu ürünleri"} kataloğa ekleyin, sonra yeni bir sayımda okutun.`;

export const sayilmayanSatirMetni = katalog("sayılmayan ürünün satırı", {
  tr: {
    /** Not = durum cümlesi, biliniyorsa stok, gerekiyorsa `say`. `burada`: mağazanın deposu var, stok bu yerin stoğudur */
    eksi: {
      simdi: (burada: boolean): string => (burada ? "Burada sayılmadan satıldığı için buradaki stok sıfırın altında görünüyor." : "Sayılmadan satıldığı için stok sıfırın altında görünüyor."),
      nedensiz: (burada: boolean): string => `${burada ? "Buradaki stok" : "Stok"} sıfırın altında görünüyor.`,
      deneme: (): string => "Eksi, deneme döneminden kaldı.",
      denemeydi: (): string => "Bu sayımdaki eksi deneme dönemindendi.",
      duzeldi: (): string => "Bu sayımda stok sıfırın altındaydı.",
      sifirlanacak: (): string => "Bu sayımda stok sıfırın altındaydı, sıfırlanacak.",
      sifirlandi: (): string => "Bu sayımda stok sıfırın altındaydı, sıfırlandı.",
      /** Deneme cümlesinin ardından */
      denemedeSifirlandi: "Bu sayımda sıfırlandı.",
      say: (burada: boolean): string => (burada ? "Burada sayınca düzelir." : "Sayınca düzelir."),
      stok: (n: number, burada: boolean) => `${burada ? "Buradaki stok şu an" : "Şu anki stok"}: ${stokYaz(n, "tr")}`,
    },
    /** `sayim`: "Sayım #2", başka yerdeyse "Sayım #2 (Arka depo)" */
    baska: {
      iptal: (sayim: string, n: number) => `${sayim}: ${sayiYaz(n, "tr")} adet okutuldu. O sayım iptal edildi, stoğa girmedi.`,
      geri_cekildi: (sayim: string, n: number) => `${sayim}: ${sayiYaz(n, "tr")} adet okutuldu. O sayım geri çekildi, stoğa girmedi.`,
      suruyor: (sayim: string, n: number) => `${sayim}: şu an sayılıyor, ${sayiYaz(n, "tr")} adet okutuldu.`,
      deneme: (sayim: string, n: number) => `${sayim}: ${sayiYaz(n, "tr")} adet sayıldı. O sayım denemedeydi, gerçek stoğa girmedi.`,
      sayildi: (sayim: string, n: number) => `${sayim}: ${sayiYaz(n, "tr")} adet sayıldı.`,
    },
    /** İptal penceresi: okutulan ürün ve adet; `barkod` ürünü olmayan kodlar, `yalnizBarkod` başka okutma yokken */
    iptal: {
      urun: (n: number, adet: number) => `Bu sayımda ${sayiYaz(n, "tr")} ürün (${sayiYaz(adet, "tr")} adet) okutuldu. İptal ederseniz stoğa girmez, yeniden okutulması gerekir.`,
      barkod: (n: number) => `${sayiYaz(n, "tr")} bilinmeyen barkod da okutuldu; ${n === 1 ? "onun" : "onların"} da yeniden okutulması gerekir.`,
      yalnizBarkod: (n: number) => `Bu sayımda ${sayiYaz(n, "tr")} bilinmeyen barkod okutuldu. İptal ederseniz stoğa girmez, yeniden okutulması gerekir.`,
    },
    /** Okutmaları stoğa girmeyen sayımda kalan ürünler: o sayımın sayfasında (`burada`) ve sonraki sayımın onayında (`onayda`). `ek.yer`: sayımın yeri, yalnız mağazanın deposu varsa */
    unutulan: {
      baslik: "Okutuldu ama stoğa girmedi",
      burada: {
        urun: (n: number, adet: number, ek: UnutulanEki) => `Bu sayımda okutulan ${sayiYaz(n, "tr")} ürün (${sayiYaz(adet, "tr")} adet) stoğa girmedi ve ${sayilmadiTr(ek)}. Yeni bir sayımda okutulması gerekir.`,
        barkod: (n: number, ek: UnutulanEki) => `Bu sayımda okutulan ${sayiYaz(n, "tr")} bilinmeyen barkod da ${sayilmadiTr(ek)}. ${katalogaEkleTr(n)}`,
        yalnizBarkod: (n: number, ek: UnutulanEki) => `Bu sayımda okutulan ${sayiYaz(n, "tr")} bilinmeyen barkod ${sayilmadiTr(ek)}. ${katalogaEkleTr(n)}`,
      },
      onayda: {
        urun: (n: number, adet: number, geriCekilen: boolean, ek: UnutulanEki) => `${geriCekilen ? "İptal edilen ya da geri çekilen" : "İptal edilen"} bir sayımda okutulan ${sayiYaz(n, "tr")} ürün (${sayiYaz(adet, "tr")} adet) stoğa girmedi ve ${sayilmadiTr(ek)}. Bu sayımda da okutulmadı. Eklemek için saymaya devam edin ya da yeni bir sayımda okutun.`,
        barkod: (n: number, geriCekilen: boolean, ek: UnutulanEki) => `${geriCekilen ? "İptal edilen ya da geri çekilen" : "İptal edilen"} bir sayımda okutulan ${sayiYaz(n, "tr")} bilinmeyen barkod da ${sayilmadiTr(ek)}. ${katalogaEkleTr(n)}`,
        yalnizBarkod: (n: number, geriCekilen: boolean, ek: UnutulanEki) => `${geriCekilen ? "İptal edilen ya da geri çekilen" : "İptal edilen"} bir sayımda okutulan ${sayiYaz(n, "tr")} bilinmeyen barkod ${sayilmadiTr(ek)}. ${katalogaEkleTr(n)}`,
      },
      /** Listedeki ürünün okutulan adedi */
      adet: (n: number) => `${sayiYaz(n, "tr")} adet`,
      goster: "Ürünleri göster",
      gizle: "Ürünleri gizle",
      fazla: (n: number) => `ve ${sayiYaz(n, "tr")} ürün daha`,
    },
  },
  en: {
    eksi: {
      simdi: (burada) => (burada ? "Sold before it was counted here, so the stock here shows below zero." : "Sold before it was counted, so the stock shows below zero."),
      nedensiz: (burada) => `The stock ${burada ? "here " : ""}shows below zero.`,
      deneme: () => "The minus is from the trial period.",
      denemeydi: () => "At this count the minus was from the trial period.",
      duzeldi: () => "Stock was below zero at this count.",
      sifirlanacak: () => "Stock was below zero at this count. It will be set to zero.",
      sifirlandi: () => "Stock was below zero at this count. It was set to zero.",
      denemedeSifirlandi: "This count set it to zero.",
      say: (burada) => `Count it ${burada ? "here " : ""}to put it right.`,
      stok: (n, burada) => `Stock ${burada ? "here " : ""}now: ${stokYaz(n, "en")}`,
    },
    baska: {
      iptal: (sayim, n) => `Scanned in ${sayim}: ${parca(n)}. That count was cancelled, so it is not in the stock.`,
      geri_cekildi: (sayim, n) => `Scanned in ${sayim}: ${parca(n)}. That count was withdrawn, so it is not in the stock.`,
      suruyor: (sayim, n) => `Being counted in ${sayim}: ${parca(n)}.`,
      deneme: (sayim, n) => `Counted in ${sayim}: ${parca(n)}. That count was in the trial, so it is not in the stock.`,
      sayildi: (sayim, n) => `Counted in ${sayim}: ${parca(n)}.`,
    },
    iptal: {
      urun: (n, adet) => `${urunler(n)} (${parca(adet)}) ${n === 1 ? "was" : "were"} scanned in this count. ${iptalEderseniz(n)}`,
      barkod: (n) => `${barkodlar(n)} ${n === 1 ? "was" : "were"} scanned too; ${n === 1 ? "it" : "they"} must also be scanned again.`,
      yalnizBarkod: (n) => `${barkodlar(n)} ${n === 1 ? "was" : "were"} scanned in this count. ${iptalEderseniz(n)}`,
    },
    unutulan: {
      baslik: "Scanned but not in the stock",
      burada: {
        urun: (n, adet, ek) => `${urunler(n)} (${parca(adet)}) scanned in this count did not go into the stock and ${sayilmadi(n, ek)}. Scan ${n === 1 ? "it" : "them"} in a new count.`,
        barkod: (n, ek) => `${barkodlar(n)} scanned in this count ${sayilmadi(n, ek, " either")}. ${katalogaEkle(n)}`,
        yalnizBarkod: (n, ek) => `${barkodlar(n)} scanned in this count ${sayilmadi(n, ek)}. ${katalogaEkle(n)}`,
      },
      onayda: {
        urun: (n, adet, geriCekilen, ek) => `${urunler(n)} (${parca(adet)}) scanned in a cancelled ${geriCekilen ? "or withdrawn " : ""}count did not go into the stock and ${sayilmadi(n, ek)}. ${n === 1 ? "It was" : "They were"} not scanned in this count either. To add ${n === 1 ? "it" : "them"}, reopen this count or scan ${n === 1 ? "it" : "them"} in a new one.`,
        barkod: (n, geriCekilen, ek) => `${barkodlar(n)} scanned in a cancelled ${geriCekilen ? "or withdrawn " : ""}count ${sayilmadi(n, ek, " either")}. ${katalogaEkle(n)}`,
        yalnizBarkod: (n, geriCekilen, ek) => `${barkodlar(n)} scanned in a cancelled ${geriCekilen ? "or withdrawn " : ""}count ${sayilmadi(n, ek)}. ${katalogaEkle(n)}`,
      },
      adet: parca,
      goster: "Show the products",
      gizle: "Hide the products",
      fazla: (n) => `and ${sayiYaz(n, "en")} more ${n === 1 ? "product" : "products"}`,
    },
  },
});
