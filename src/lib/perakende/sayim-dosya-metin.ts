/**
 * Dosyadan açılış sayımının (KP-48c) metinleri, şubenin diline göre (KP-21'in düzeni: src/lib/perakende/ice-aktarma-metin.ts).
 * Her metin iki dilde, aynı anahtarlarla; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok. Sorunun metni koddan ve
 * değişkenlerinden kurulur (`{sutun}` sütunun şubenin dilindeki adıyla, sayılar dilin biçimiyle, `{deger}` hücrenin metni).
 * Ekranın metinleri (sayfa, önizleme, sonuç, dosya listesi) ekranla birlikte eklenir.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import type { SubeDili } from "../sube-tipi";

import { SAYIM_SUTUN_ADLARI, type SayimDosyaSorunKodu, type SayimDosyaSorunu, type SayimSutunu } from "./sayim-dosya";

export interface SayimDosyaMetinleri {
  /** Sorun kodunun cümlesi; `{ad}` gibi yerler sorunun değişkenleriyle dolar */
  sorun: Record<SayimDosyaSorunKodu, string>;
}

const TR: SayimDosyaMetinleri = {
  sorun: {
    tur_desteklenmiyor: ".xlsx ya da .csv dosyası seçin. Eski .xls dosyasını tablo programında açıp .xlsx olarak kaydedin",
    dosya_bos: "Dosya boş",
    veri_yok: "Dosyada sayım satırı yok",
    dosya_cok_buyuk: "Dosya 4 MB'tan büyük: bölün",
    dosya_acilmadi: "Dosya okunamadı: tablo programında açıp .xlsx olarak yeniden kaydedin",
    acilmis_cok_buyuk: "Dosya açılınca çok büyük: kullanılmayan sütunları silin ya da bölün",
    sayfa_yok: "Dosyada dolu sayfa yok",
    baslik_yok: "1. satır sütun adlarını taşımalı (Barkod, Adet, Sayım zamanı)",
    cok_satir: "En çok {en} satır: dosyayı bölün",
    cok_sutun: "En çok 250 sütun",
    tirnak_kapanmadi: "{satir}. satırda açılan tırnak kapanmamış",
    cift_sutun: "{sutun} için iki sütun var ({sutunlar}): birini silin",
    zaman_iki_sutun: "Tarih ve saat tek sütunda olmalı (ör. 2026-12-13 09:30); sütunlar: {sutunlar}",
    kod_sutunu_yok: "Barkod ya da Stok kodu sütunu ekleyin",
    adet_sutunu_yok: "Adet sütunu ekleyin",
    zaman_sutunu_yok: "Sayım zamanı sütunu ekleyin (ör. 2026-12-13 09:30)",
    belge_satir_cok: "Bu dosyayla sayım {en} ürünü aşıyor: bölüm bölüm sayın",
    yok_sayilan_sutunlar: "Yok sayılan sütunlar: {adlar}",
    kodlama_1252: "Dosya UTF-8 değildi, Windows-1252 olarak okundu: özel harfleri denetleyin",
    formul_sonucu: "{sayi} formül hücresinin saklı sonucu kullanıldı",
    gizli_satir: "{sayi} gizli satır da okundu (süzgeç satırı çıkarmaz)",
    okunan_sayfa: "Okunan sayfa: {ad}",
    sayi_hucresi_kod: "{sayi} barkod ya da stok kodu dosyada sayıydı: baştaki sıfırları denetleyin",
    dosya_onceden: "Bu dosya bu sayıma önceden yüklendi: {sayi} satır yeniden yazılmaz",
    kod_yok: "Barkod ya da stok kodu yok",
    hucre_gecersiz: "{sutun} hücresi okunamadı ({deger})",
    bilimsel_gosterim: "Tablo programı barkodu sayıya çevirmiş ({deger}): sütunu Metin yapıp yeniden yazın",
    sayi_kod: "Tablo programı bu kodu sayı olarak saklamış, bozulmuş olabilir: sütunu Metin yapıp yeniden yazın",
    barkod_uzun: "Barkod çok uzun (en çok {en} karakter)",
    bilinmeyen_barkod: "Bilinmeyen barkod: bu mağazanın kataloğunda yok",
    bilinmeyen_sku: "Bilinmeyen stok kodu: bu mağazanın kataloğunda yok",
    adetle_sayilmiyor: "Bu ürün adetle sayılmıyor (metre ya da kilo): sayıma girmez",
    adet_yok: "Adet yok",
    adet_gecersiz: "Adet okunamadı ({deger}): tam sayı yazın",
    adet_kesirli: "Adet kesirli ({deger}): tam sayı yazın",
    adet_eksi: "Adet eksi olamaz",
    adet_binlik: "Adet belirsiz ({deger}): binlik ayırıcı olmadan yazın (ör. 1200)",
    adet_cok: "Adet en çok {en}",
    toplam_cok: "Bu ürünün sayımdaki toplamı {en} adedi aşıyor",
    zaman_yok: "Sayım zamanı yok",
    zaman_gecersiz: "Sayım zamanı okunamadı ({deger}): ör. 2026-12-13 09:30 ya da 13/12/2026 09:30",
    zaman_saatsiz: "Sayım zamanında saat yok ({deger}): saati ekleyin",
    zaman_gun_ay: "Gün önce yazılır (GG/AA/YYYY): ay 12'den büyük olamaz ({deger})",
    zaman_gelecek: "Sayım zamanı gelecekte",
    bolum_gecersiz: "Bölüm en çok {en} karakter olur, yazdırılamayan karakter almaz",
    adet_sifir: "Sıfır yazılmaz: sayılmayan ürünlere onayda karar verilir",
    zaten_sayilmis: "Bu sayımda zaten sayıldı: {sayilan}. Dosya üstüne ekler",
    kapsam_disi: "Sayılan bölümlerin dışında: yine yazılır, onayda işaretli görünür",
    zaman_eski: "Sayım zamanı bir yıldan eski",
  },
};

const EN: SayimDosyaMetinleri = {
  sorun: {
    tur_desteklenmiyor: "Choose an .xlsx or .csv file. For an old .xls file, open it in a spreadsheet app and save it as .xlsx",
    dosya_bos: "The file is empty",
    veri_yok: "The file has no count rows",
    dosya_cok_buyuk: "The file is larger than 4 MB: split it",
    dosya_acilmadi: "The file could not be read: open it in a spreadsheet app and save it as .xlsx again",
    acilmis_cok_buyuk: "The file is too large when unpacked: delete unused columns or split it",
    sayfa_yok: "The file has no sheet with data",
    baslik_yok: "Row 1 must hold the column names (Barcode, Quantity, Counted at)",
    cok_satir: "At most {en} rows: split the file",
    cok_sutun: "At most 250 columns",
    tirnak_kapanmadi: "A quote opened on row {satir} is never closed",
    cift_sutun: "Two columns hold {sutun} ({sutunlar}): delete one",
    zaman_iki_sutun: "Date and time must be in one column (e.g. 2026-12-13 09:30); columns: {sutunlar}",
    kod_sutunu_yok: "Add a Barcode or SKU column",
    adet_sutunu_yok: "Add a Quantity column",
    zaman_sutunu_yok: "Add a Counted at column (e.g. 2026-12-13 09:30)",
    belge_satir_cok: "With this file the count would pass {en} products: count section by section",
    yok_sayilan_sutunlar: "Ignored columns: {adlar}",
    kodlama_1252: "The file was not UTF-8 and was read as Windows-1252: check special characters",
    formul_sonucu: "{sayi} formula cells: their saved results were used",
    gizli_satir: "{sayi} hidden rows were read too (a filter does not remove rows)",
    okunan_sayfa: "Sheet read: {ad}",
    sayi_hucresi_kod: "{sayi} barcodes or SKUs were numbers in the file: check for lost leading zeros",
    dosya_onceden: "This file was already loaded into this count: {sayi} rows are not written again",
    kod_yok: "No barcode or SKU",
    hucre_gecersiz: "The {sutun} cell could not be read ({deger})",
    bilimsel_gosterim: "The barcode was turned into a number by the spreadsheet app ({deger}): format the column as Text and type it again",
    sayi_kod: "The spreadsheet app stored this code as a number and may have changed it: format the column as Text and type it again",
    barkod_uzun: "Barcode too long (at most {en} characters)",
    bilinmeyen_barkod: "Unknown barcode: not in this shop's catalogue",
    bilinmeyen_sku: "Unknown SKU: not in this shop's catalogue",
    adetle_sayilmiyor: "This product is not counted in units (metres or kilograms): it can't go into the count",
    adet_yok: "No quantity",
    adet_gecersiz: "Quantity could not be read ({deger}): write a whole number",
    adet_kesirli: "Quantity has a fraction ({deger}): write a whole number",
    adet_eksi: "Quantity can't be negative",
    adet_binlik: "Quantity is ambiguous ({deger}): write it without a thousands separator (e.g. 1200)",
    adet_cok: "Quantity at most {en}",
    toplam_cok: "This product's total in the count would pass {en}",
    zaman_yok: "No count time",
    zaman_gecersiz: "Count time could not be read ({deger}): e.g. 2026-12-13 09:30 or 13/12/2026 09:30",
    zaman_saatsiz: "The count time has no time of day ({deger}): add the time",
    zaman_gun_ay: "Write the day first (DD/MM/YYYY): the month can't be greater than 12 ({deger})",
    zaman_gelecek: "The count time is in the future",
    bolum_gecersiz: "Section: at most {en} characters, no hidden characters",
    adet_sifir: "Zero is not written: products not counted are decided at approval",
    zaten_sayilmis: "Already counted in this count: {sayilan}. The file adds to it",
    kapsam_disi: "Outside the sections being counted: it is still written and shows as marked at approval",
    zaman_eski: "The count time is more than a year old",
  },
};

/** Şubenin dilindeki metinler; tanınmayan dil Türkçe */
export function sayimDosyaMetinleri(dil: SubeDili | string | null | undefined): SayimDosyaMetinleri {
  return dil === "en" ? EN : TR;
}

/** Dilin sayı biçimi ("en-GB" / "tr-TR") */
export function sayimDosyaYereli(dil: SubeDili | string | null | undefined): string {
  return dil === "en" ? "en-GB" : "tr-TR";
}

/** Sütunun şubenin dilindeki adı (şablon başlığı) */
export function sayimSutunAdi(sutun: string, dil: SubeDili | string | null | undefined): string {
  const a = Object.hasOwn(SAYIM_SUTUN_ADLARI, sutun) ? SAYIM_SUTUN_ADLARI[sutun as SayimSutunu] : null;
  return a ? a[dil === "en" ? "en" : "tr"] : sutun;
}

/** Sorunun şubenin dilindeki cümlesi; `{deger}` değişkende yoksa hücrenin metni */
export function sayimDosyaSorunMetni(s: SayimDosyaSorunu, dil: SubeDili | string | null | undefined): string {
  const yerel = sayimDosyaYereli(dil);
  const p = s.param ?? {};
  return sayimDosyaMetinleri(dil).sorun[s.kod].replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = p[k];
    if (k === "deger" && v === undefined) return s.deger ?? "";
    if (v === undefined) return "";
    if (k === "sutun") return sayimSutunAdi(String(v), dil);
    if (typeof v === "number") return v.toLocaleString(yerel);
    return String(v);
  });
}
