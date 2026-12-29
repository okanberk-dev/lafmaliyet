import { KOPYA_EN_COK, type CizilmemeNedeni, type EtiketBoyu } from "./etiket";

import type { SubeDili } from "../sube-tipi";
import { birimAdi } from "./urun-metin";

/*
 * Etiket penceresinin metinleri (KP-52), ekranın dilinde (docs/PERAKENDE-KATALOG.md › Etiket). Etiketin kendisinde panelin
 * yazdığı tek sözcük adetten başka satış biriminin adıdır; ad, renk ve ebat dosyadaki gibi basılır
 */

/** Fiyatın birimi: adet, çift, takım ve paket fiyatı ürünün kendisinindir (boş); metre ve kilogramda fiyatın yanında yazar ("/ metre") */
export function etiketBirimi(birim: string, dil: SubeDili): string {
  if (birim !== "metre" && birim !== "kg") return "";
  return `/ ${birim === "kg" ? "kg" : birimAdi(birim, dil, true)}`;
}

const TR = {
  ac: "Etiket bas",
  baslik: "Etiket bas",
  kapat: "Kapat",
  yukleniyor: "Ürünler okunuyor",
  urunSayisi: (n: string) => `${n} ürün`,
  arsiv: (n: string) => `${n} ürün arşivde: etiketi basılmaz`,
  fiyatsiz: (n: string) => `${n} ürünün fiyatı 0: etiketi basılmaz. Önce fiyatını yazın`,
  satisDisi: (n: string) => `${n} ürün satış dışı: etiketi yine de basılır`,
  boy: "Etiket boyu",
  boyAdi: { kucuk: "Küçük ürün etiketi", orta: "Ürün ve küçük raf etiketi", raf: "Raf etiketi" } satisfies Record<EtiketBoyu, string>,
  boyOlcusu: (en: string, boy: string, n: number) => `${en} × ${boy} mm, sayfada ${n}`,
  kopya: "Ürün başına kopya",
  kabulKadar: "Kabul edilen adet kadar bas",
  kopyaHatasi: `1 ile ${KOPYA_EN_COK} arasında bir sayı yazın`,
  eskiFiyat: "Eski fiyatı üstü çizili yaz",
  indirimli: (n: string) => `${n} ürün indirimde`,
  kasaUyarisi: "Kasa yeni fiyatı ürünleri yenileyince alır; etiketi ondan önce rafa koymayın",
  baslangic: "İlk boş etiket",
  baslangicIpucu: "Yarım kalan sayfada soldan sağa, yukarıdan aşağıya sayın ya da resimde yerine dokunun",
  baslangicHatasi: (n: number) => `1 ile ${n} arasında bir sayı yazın`,
  onizleme: (etiket: string, sayfa: string) => `${etiket} etiket, ${sayfa} sayfa`,
  ilkSayfa: "İlk sayfa",
  cokEtiket: (n: string) => `Bir dosyada en çok ${n} etiket olur: ürünü ya da kopyayı azaltın`,
  yazdirma: "A4 etiket kâğıdına, yazdırma ölçeği %100 (gerçek boyut) seçiliyken basın. Önce düz kâğıda bir sayfa basıp etiketlerle karşılaştırın.",
  yazici: "Etiket yazıcısı için: kasada Yönetim › Etiket › Fiyatı değişenler",
  a4: "A4 etiket PDF'i",
  indir: "PDF'i indir",
  hazirlaniyor: "PDF hazırlanıyor",
  indi: "PDF indirildi",
  barkodsuz: (n: string) => `${n} ürünün barkodu yok: etiketi çizgisiz basılır`,
  kodIpucu: "Mağaza içi kod 2 ile başlar ve yalnız bu mağazanın ürününü gösterir. Barkodu olan ürüne dokunulmaz.",
  kodVer: (n: string) => `${n} ürüne mağaza içi kod ver`,
  kodVeriliyor: (yapilan: string, toplam: string) => `Kod veriliyor: ${yapilan} / ${toplam}`,
  kodVerildi: (n: string) => `${n} ürüne kod verildi`,
  kodZatenVar: (n: string) => `${n} ürünün bu arada barkodu yazılmış, olduğu gibi kaldı`,
  kodOlmayan: (n: string) => `${n} ürüne kod verilemedi`,
  neden: {
    yok: "barkodu yok",
    saglama: "son hanesi tutmuyor, okuyucu bu kodu okumaz",
    karakter: "barkoda yazılamayan karakter var",
    uzun: "bu etiketteki yerine sığmıyor, başka etiket boyu seçin",
  } satisfies Record<CizilmemeNedeni, string>,
  cizgisiz: (n: string) => `${n} ürünün barkodu çizilmez, kodu yalnız yazıyla basılır`,
  karakter: (n: string) => `${n} ürünün adında ya da niteliğinde basılamayan karakter var, yerine soru işareti basılır`,
  kisalan: (n: string) => `${n} ürünün adı ya da niteliği bu etikete sığmıyor, kısaltılarak basılır: benzer ürünün etiketiyle karıştırmayın`,
  sigan: (boylar: string) => `tam sığdığı boy: ${boylar}`,
  sigmaz: "hiçbir boya tam sığmıyor, kodundan ayırın",
  dahaVar: (n: string) => `ve ${n} ürün daha`,
};

const EN: typeof TR = {
  ac: "Print labels",
  baslik: "Print labels",
  kapat: "Close",
  yukleniyor: "Reading the products",
  urunSayisi: (n) => (n === "1" ? "1 product" : `${n} products`),
  arsiv: (n) => `Archived products are left out: ${n}`,
  fiyatsiz: (n) => `Products with a price of 0: ${n}. Their labels are not printed, set the price first`,
  satisDisi: (n) => `Products that are off sale: ${n}. Their labels still print`,
  boy: "Label size",
  boyAdi: { kucuk: "Small product label", orta: "Product and small shelf label", raf: "Shelf label" },
  boyOlcusu: (en, boy, n) => `${en} × ${boy} mm, ${n} per page`,
  kopya: "Copies per product",
  kabulKadar: "Print as many as were received",
  kopyaHatasi: `Enter a number from 1 to ${KOPYA_EN_COK}`,
  eskiFiyat: "Show the old price struck through",
  indirimli: (n) => (n === "1" ? "1 product is discounted" : `${n} products are discounted`),
  kasaUyarisi: "The till charges a new price after it refreshes its products; don't put the label on the shelf before that",
  baslangic: "First empty label",
  baslangicIpucu: "On a half-used sheet, count left to right and top to bottom, or tap the place in the picture",
  baslangicHatasi: (n) => `Enter a number from 1 to ${n}`,
  onizleme: (etiket, sayfa) => `${etiket} ${etiket === "1" ? "label" : "labels"} on ${sayfa} ${sayfa === "1" ? "page" : "pages"}`,
  ilkSayfa: "First page",
  cokEtiket: (n) => `One file holds at most ${n} labels: choose fewer products or copies`,
  yazdirma: "Print on A4 label sheets at 100% scale (actual size). Print one page on plain paper first and hold it against the label sheet.",
  yazici: "For the label printer: on the till, Admin › Labels › Prices changed",
  a4: "A4 label PDF",
  indir: "Download the PDF",
  hazirlaniyor: "Preparing the PDF",
  indi: "The PDF was downloaded",
  barkodsuz: (n) => `Products without a barcode: ${n}. Their labels print without bars`,
  kodIpucu: "An in-store code starts with 2 and points to a product of this store only. Products that have a barcode are not touched.",
  kodVer: (n) => `Give an in-store code to ${n} ${n === "1" ? "product" : "products"}`,
  kodVeriliyor: (yapilan, toplam) => `Giving codes: ${yapilan} of ${toplam}`,
  kodVerildi: (n) => `Products given a code: ${n}`,
  kodZatenVar: (n) => `Products that got a barcode in the meantime and kept it: ${n}`,
  kodOlmayan: (n) => `Products that could not be given a code: ${n}`,
  neden: {
    yok: "no barcode",
    saglama: "the last digit doesn't match, so a reader rejects this code",
    karakter: "it has a character a barcode can't hold",
    uzun: "it doesn't fit this label, choose another label size",
  },
  cizgisiz: (n) => `Barcodes that can't be drawn: ${n}. The code prints as text only`,
  karakter: (n) => `Products with a character that can't be printed in the name or attributes: ${n}. A question mark prints instead`,
  kisalan: (n) => `Products whose name or attributes don't fit this label: ${n}. They print shortened, so don't mix them up with a similar product`,
  sigan: (boylar) => `fits in full: ${boylar}`,
  sigmaz: "doesn't fit any size in full, tell it apart by its code",
  dahaVar: (n) => `and ${n} more`,
};

export type EtiketMetinleri = typeof TR;

export function etiketMetinleri(dil: SubeDili): EtiketMetinleri {
  return dil === "en" ? EN : TR;
}

/** İnen dosyanın adı: "etiketler-2026-12-22.pdf" */
export function etiketDosyaAdi(dil: SubeDili, gun: string): string {
  return `${dil === "en" ? "labels" : "etiketler"}-${gun}.pdf`;
}
