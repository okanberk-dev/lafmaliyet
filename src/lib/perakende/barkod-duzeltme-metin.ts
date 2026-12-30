/**
 * Yanlış okutulan barkodu ve ürünü belgede düzeltmenin metinleri, şubenin dilinde (docs/MAGAZA-STOK.md › Barkodu düzeltme). Ret cümleleri
 * hata-metin.ts › belge.duzeltme'de. Cümlelerde sonda nokta yok.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";
import type { SubeDili } from "../sube-tipi";
import { kodlu, uyariOku } from "../uyari/cumle";

export interface BarkodDuzeltmeMetinleri {
  dugme: string;
  dugmeAdi: (kod: string) => string;
  kapat: string;
  vazgec: string;
  okutulanKod: (kod: string) => string;
  aciklama: string;
  okutEtiket: string;
  secin: string;
  araniyor: string;
  yok: (q: string) => string;
  /** Okutmalar bu ürüne geçirilemez: seçilemez, nedeni yazar */
  engel: Record<"arsiv" | "birim", string>;
  barkod: (barkod: string) => string;
  stokKodu: (sku: string) => string;
  kodsuz: string;
  sonuc: (adet: number, once: number, sonra: number) => string;
  baskaUrun: string;
  onayla: string;
  yaziliyor: string;
  bekleyen: string;
  /** Sonuç bilinmiyor: aynı düğme aynı isteği yineler */
  yanitYok: string;
  duzeldi: (adet: number, urun: string) => string;
  geriAlinmis: (kisi: string) => string;
  /** Son okutmalar'daki düzeltilmiş okutmanın işareti */
  rozet: string;
  liste: {
    baslik: string;
    satir: (kod: string, adet: number, kisi: string) => string;
    geriAl: string;
    geriAlAdi: (kod: string) => string;
    geriAliniyor: string;
    geriAlindi: (kod: string, adet: number) => string;
    eslesti: (kod: string, adet: number) => string;
    /** Yanlış okutulan ürünün düzeltmesi */
    urunSatiri: (urun: string, adet: number, kisi: string) => string;
    urunGeriAlindi: (urun: string, adet: number) => string;
  };
  /** Katalogda olan ama yanlış okutulmuş ürün: hepsi ya da bir kısmı doğru ürüne geçer */
  urun: {
    dugme: string;
    dugmeAdi: (ad: string) => string;
    baslik: string;
    aciklama: string;
    okutulan: string;
    adet: string;
    belgede: (n: number) => string;
    /** Bir kısmı daha önce düzeltmeyle gelmiş: yalnız kalanı geçirilebilir */
    gecebilir: (n: number, gecebilir: number) => string;
    hepsi: string;
    adetHatasi: (enCok: number) => string;
    bolum: string;
    bolumSecin: string;
    bolumAdedi: (ad: string, n: number) => string;
    yeniden: string;
    /** Onay düğmesi: sonuç cümlesindeki "bu ürün" yanlış okutulandır */
    onayla: string;
    /** Sonuç cümlesindeki "bu ürün" ve "öbürü" */
    bu: (ad: string) => string;
    oburu: string;
    sonuc: (adet: number, kaynak: { once: number; sonra: number }, hedef: { once: number; sonra: number }) => string;
    /** İncelemedeki sayımda; `dugme`: sayımı yeniden açan düğmenin adı */
    sayimKapali: (dugme: string) => string;
  };
  /** Sayım okutmaya kapalıyken bilinmeyen barkodun yanında: düzeltme yalnız sayım sürerken yapılır. `dugme`: sayımı açan düğmenin adı */
  sayimKapali: (dugme: string) => string;
}

const tr = (n: number) => n.toLocaleString("tr-TR");
const en = (n: number) => n.toLocaleString("en-GB");
const units = (n: number) => `${en(n)} ${n === 1 ? "unit" : "units"}`;

export const barkodDuzeltmeMetinleri = katalog<BarkodDuzeltmeMetinleri>("barkod düzeltme", {
  tr: {
    dugme: "Barkodu düzelt",
    dugmeAdi: (kod) => `Barkodu düzelt: ${kod}`,
    kapat: "Kapat",
    vazgec: "Vazgeç",
    okutulanKod: (kod) => `Okutulan kod: ${kod}`,
    aciklama: "Bu belgede bu kodla yapılmış bütün okutmalar seçtiğiniz ürüne geçer. Ürünün katalogdaki barkodu değişmez",
    okutEtiket: "Doğru ürünü okutun ya da kodunu yazın",
    secin: "Doğru ürüne dokunun",
    araniyor: "Aranıyor…",
    yok: (q) => `“${q}” ile ürün bulunamadı: ürünün kendi etiketini okutun ya da adıyla arayın`,
    engel: { arsiv: "Arşivde: seçilemez", birim: "Metre ya da kiloyla satılıyor: seçilemez" },
    barkod: (b) => `Barkod ${b}`,
    stokKodu: (sku) => `Stok kodu ${sku}`,
    kodsuz: "Barkodu yok",
    sonuc: (adet, once, sonra) => `${tr(adet)} adet bu ürüne geçer: ${tr(once)} yerine ${tr(sonra)}`,
    baskaUrun: "Başka ürün seç",
    onayla: "Bu ürüne geçir",
    yaziliyor: "Düzeltiliyor…",
    bekleyen: "Önce bu telefonda bekleyen okutmalar gitmeli: bağlantıyı kontrol edip yeniden deneyin",
    yanitYok: "Yanıt gelmedi. Yeniden deneyin: aynı düzeltme iki kez yapılmaz",
    duzeldi: (adet, urun) => `${tr(adet)} adet “${urun}” ürününe geçti`,
    geriAlinmis: (kisi) => `Bu düzeltme yapılmıştı, sonra ${kisi} geri aldı`,
    rozet: "Barkodu düzeltildi",
    liste: {
      baslik: "Düzeltilen barkodlar",
      satir: (kod, adet, kisi) => `Okutulan kod ${kod} · ${tr(adet)} adet · ${kisi}`,
      geriAl: "Düzeltmeyi geri al",
      geriAlAdi: (kod) => `Düzeltmeyi geri al: ${kod}`,
      geriAliniyor: "Geri alınıyor…",
      geriAlindi: (kod, adet) => `Düzeltme geri alındı: ${kod} yeniden bilinmeyen barkod (${tr(adet)} adet)`,
      eslesti: (kod, adet) => `Düzeltme geri alındı. ${kod} bu arada bir ürüne tanıtılmış: ${tr(adet)} adet o ürüne geçti`,
      urunSatiri: (urun, adet, kisi) => `Okutulan ürün ${urun} · ${tr(adet)} adet · ${kisi}`,
      urunGeriAlindi: (urun, adet) => `Düzeltme geri alındı: ${tr(adet)} adet yeniden “${urun}”`,
    },
    urun: {
      dugme: "Ürünü düzelt",
      dugmeAdi: (ad) => `Yanlış ürünü düzelt: ${ad}`,
      baslik: "Yanlış ürünü düzelt",
      aciklama: "Bu ürün yerine başkası okutulmalıydıysa okutmaları doğru ürüne geçer. Belgenin toplam adedi değişmez",
      okutulan: "Yanlış okutulan ürün",
      adet: "Kaç adet geçecek?",
      belgede: (n) => `Bu belgede ${tr(n)} adet var`,
      gecebilir: (n, gecebilir) => `Bu belgede ${tr(n)} adet var, ${tr(gecebilir)} adedi geçirilebilir: kalanı buraya bir düzeltmeyle geldi`,
      hepsi: "Hepsi",
      adetHatasi: (enCok) => `1 ile ${tr(enCok)} arasında bir adet yazın`,
      bolum: "Yanlış okutulanlar hangi bölümde?",
      bolumSecin: "Bölüm seçin",
      bolumAdedi: (ad, n) => `${ad} (${tr(n)} adet)`,
      yeniden: "Yeniden dene",
      onayla: "Doğru ürüne geçir",
      bu: (ad) => `Bu ürün: ${ad}`,
      oburu: "Öbürü:",
      sonuc: (adet, k, h) => `${tr(adet)} adet geçer: bu üründe ${tr(k.once)} yerine ${tr(k.sonra)}, öbüründe ${tr(h.once)} yerine ${tr(h.sonra)}`,
      sayimKapali: (dugme) => `Yanlış ürün okutulduysa önce “${dugme}” düğmesine dokunun, sonra sayım ekranında o ürünün yanındaki “Ürünü düzelt” ile doğru ürüne geçirin`,
    },
    sayimKapali: (dugme) => `Barkod yanlış okutulduysa önce “${dugme}” düğmesine dokunun, sonra sayım ekranında “Barkodu düzelt” ile doğru ürüne geçirin`,
  },
  en: {
    dugme: "Correct barcode",
    dugmeAdi: (kod) => `Correct barcode: ${kod}`,
    kapat: "Close",
    vazgec: "Cancel",
    okutulanKod: (kod) => `Scanned code: ${kod}`,
    aciklama: "Every scan of this code in this document moves to the product you choose. The product's barcode in the catalogue does not change",
    okutEtiket: "Scan the right product or type its code",
    secin: "Tap the right product",
    araniyor: "Searching…",
    yok: (q) => `Nothing found for “${q}”: scan the product's own label or search by name`,
    engel: { arsiv: "Archived: can't be chosen", birim: "Sold by the metre or kilo: can't be chosen" },
    barkod: (b) => `Barcode ${b}`,
    stokKodu: (sku) => `SKU ${sku}`,
    kodsuz: "No barcode",
    sonuc: (adet, once, sonra) => `${units(adet)} will move to this product: ${en(sonra)} instead of ${en(once)}`,
    baskaUrun: "Choose another product",
    onayla: "Move to this product",
    yaziliyor: "Correcting…",
    bekleyen: "The scans waiting on this phone have to be sent first: check the connection and try again",
    yanitYok: "No reply. Try again: the same correction is never made twice",
    duzeldi: (adet, urun) => `${units(adet)} moved to “${urun}”`,
    geriAlinmis: (kisi) => `This correction was made and then undone by ${kisi}`,
    rozet: "Barcode corrected",
    liste: {
      baslik: "Corrected barcodes",
      satir: (kod, adet, kisi) => `Scanned code ${kod} · ${units(adet)} · ${kisi}`,
      geriAl: "Undo correction",
      geriAlAdi: (kod) => `Undo correction: ${kod}`,
      geriAliniyor: "Undoing…",
      geriAlindi: (kod, adet) => `Correction undone: ${kod} is an unknown barcode again (${units(adet)})`,
      eslesti: (kod, adet) => `Correction undone. ${kod} was given to a product in the meantime: ${units(adet)} moved to that product`,
      urunSatiri: (urun, adet, kisi) => `Scanned product ${urun} · ${units(adet)} · ${kisi}`,
      urunGeriAlindi: (urun, adet) => `Correction undone: ${units(adet)} went back to “${urun}”`,
    },
    urun: {
      dugme: "Correct product",
      dugmeAdi: (ad) => `Correct wrong product: ${ad}`,
      baslik: "Correct wrong product",
      aciklama: "If another product should have been scanned instead, the scans move to the right product. The document's total does not change",
      okutulan: "Product scanned by mistake",
      adet: "How many units should move?",
      belgede: (n) => `${units(n)} in this document`,
      gecebilir: (n, gecebilir) => `${units(n)} in this document, ${en(gecebilir)} can be moved: the rest came here by a correction`,
      hepsi: "All",
      adetHatasi: (enCok) => `Enter a quantity between 1 and ${en(enCok)}`,
      bolum: "Which section are the wrong scans in?",
      bolumSecin: "Choose a section",
      bolumAdedi: (ad, n) => `${ad} (${units(n)})`,
      yeniden: "Try again",
      onayla: "Move to right product",
      bu: (ad) => `This product: ${ad}`,
      oburu: "The other:",
      sonuc: (adet, k, h) => `${units(adet)} will move: this product goes from ${en(k.once)} to ${en(k.sonra)}, the other from ${en(h.once)} to ${en(h.sonra)}`,
      sayimKapali: (dugme) => `If the wrong product was scanned, tap “${dugme}” first, then use “Correct product” next to that product on the count screen to move it to the right one`,
    },
    sayimKapali: (dugme) => `If the wrong barcode was scanned, tap “${dugme}” first, then use “Correct barcode” on the count screen to move it to the right product`,
  },
});

/** Yanıtı gelmeyen düzeltmenin cümlesi: aynı kimlikle yinelendiği için genel "yenileyip bakın" yerine yeniden denemesi söylenir. Öteki hatalarda null */
export const yanitsizDuzeltme = (metin: string, dil: SubeDili): string | null => (uyariOku(metin)?.kod === "P-202" ? kodlu(barkodDuzeltmeMetinleri(dil).yanitYok, "P-202", null, dil) : null);
