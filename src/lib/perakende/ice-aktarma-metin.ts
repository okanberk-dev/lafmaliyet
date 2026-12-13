/**
 * Toplu içe aktarmanın (KP-21) metinleri, şubenin diline göre (desen src/lib/perakende/urun-metin.ts). Her metin iki dilde,
 * aynı anahtarlarla; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok. Sorunun metni koddan ve değişkenlerinden kurulur;
 * `sema` ve `kural` veri katmanının Türkçe cümlesini taşır, ekran onu `hataMetni` ile çevirir. Ekranın metinleri sonraki
 * parçada bu nesneye eklenir.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import type { SubeDili } from "../sube-tipi";

import { SUTUN, type IceAlan, type IceSorun, type IceSorunKodu } from "./ice-aktarma";
import { fiyatMetni, hataMetni } from "./urun-metin";

export interface IceAktarmaMetinleri {
  /** Sorun kodunun cümlesi; `{ad}` gibi yerler sorunun değişkenleriyle dolar */
  sorun: Record<IceSorunKodu, string>;
}

const TR: IceAktarmaMetinleri = {
  sorun: {
    tur_desteklenmiyor: ".xlsx ya da .csv dosyası seçin. Eski .xls dosyasını tablo programında açıp .xlsx olarak kaydedin",
    dosya_bos: "Dosya boş",
    veri_yok: "Dosyada ürün satırı yok",
    dosya_cok_buyuk: "Dosya 4 MB'tan büyük: bölün",
    dosya_acilmadi: "Dosya okunamadı: tablo programında açıp .xlsx olarak yeniden kaydedin",
    acilmis_cok_buyuk: "Dosya açılınca çok büyük: kullanılmayan sütunları silin ya da bölün",
    sayfa_yok: "Dosyada dolu sayfa yok",
    baslik_yok: "1. satır sütun adlarını taşımalı (ör. SKU, Barkod, Ürün adı, Fiyat)",
    anahtar_sutun_yok: "SKU, Barkod ya da Panel no sütunu ekleyin",
    cift_sutun: "{sutunlar} sütunlarının ikisi de {alan}",
    cift_nitelik_sutunu: '"{ad}" niteliğinin iki sütunu var',
    nitelik_adi_gecersiz: "Nitelik sütununun adı geçersiz: {ad}",
    para_birimi_sutun: "{sutun} sütunu {birim}; bu mağaza {beklenen} kullanır",
    cok_satir: "En çok 10.000 satır: dosyayı bölün",
    cok_sutun: "En çok 250 sütun",
    tirnak_kapanmadi: "{satir}. satırda açılan tırnak kapanmamış",
    yok_sayilan_sutunlar: "Yok sayılan sütunlar: {adlar}",
    maliyet_yok_sayildi: "Maliyet sütunu yok sayıldı: alış maliyetini yalnız yönetici değiştirir",
    kodlama_1252: "Dosya UTF-8 değildi, Windows-1252 olarak okundu: özel harfleri denetleyin",
    formul_sonucu: "{sayi} formül hücresinin saklı sonucu kullanıldı",
    gizli_satir: "{sayi} gizli satır da okundu (süzgeç satırı çıkarmaz)",
    okunan_sayfa: "Okunan sayfa: {ad}",
    sayi_hucresi_kod: "{sayi} barkod ya da SKU dosyada sayıydı: baştaki sıfırları denetleyin",
    sema: "Değer geçersiz",
    kural: "Ürün kuralına uymuyor",
    tarih_hucresi: "Tablo programı bu hücreyi tarihe çevirmiş ({deger}): sütunu Metin yapıp yeniden yazın",
    hata_hucresi: "Hücrede hata var ({deger})",
    formul_sonucsuz: "Değeri olmayan formül: dosyayı tablo programında açıp kaydedin",
    sayi_kod: "Tablo programı bu kodu sayı olarak saklamış, bozulmuş olabilir: sütunu Metin yapıp yeniden yazın",
    bilimsel_gosterim: "Tablo programı bu kodu {deger} diye kısaltmış: sütunu Metin yapıp yeniden yazın",
    tutar_gecersiz: "Tutar okunamadı: {deger}",
    tutar_eksi: "Tutar eksi olamaz",
    birim_gecersiz: "Birim Adet, Çift, Takım, Paket, Metre ya da Kilogram olmalı",
    evet_hayir: "Evet ya da Hayır yazın",
    dogru_yanlis_yeri: "DOĞRU/YANLIŞ yalnız Satışta sütununda",
    temizlenemez: "{alan} buradan silinemez",
    hucre_cok_uzun: "Hücre 1.000 karakterden uzun",
    panel_no_gecersiz: "Panel no geçersiz",
    panel_no_yok: "{panelNo} numaralı ürün bu mağazada yok",
    anahtar_yok: "Her satırda SKU ya da barkod olmalı",
    iki_urun: "Barkod {barkodUrun} ürününün, SKU {skuUrun} ürününün",
    anahtar_baska_urunde: "Bu {alan} {urun} ürününde (kodlar tek dosyada yer değiştiremez)",
    arsivde: "{urun} arşivde: ürün sayfasından geri alın ya da satırı silin",
    ayni_urun: "{satirlar}. satırlar aynı ürün",
    dosyada_cift: "Aynı {alan} {satirlar}. satırda da var",
    yeni_urun_eksik: "Yeni ürünün adı ve fiyatı olmalı",
    barkod_saglama: "Sağlama hanesi tutmuyor ({bicim}): etiketle karşılaştırın",
    sifir_farki: "Baştaki sıfırlar farklı: {saklanan} korundu",
    fiyat_sifir: "Fiyat 0",
    fiyat_sicrama: "Fiyat yarıdan fazla değişiyor: {eski} → {yeni}",
    barkod_degisti: "Barkod değişiyor: {eski} → {yeni}",
  },
};

const EN: IceAktarmaMetinleri = {
  sorun: {
    tur_desteklenmiyor: "Choose an .xlsx or .csv file. For an old .xls file, open it in a spreadsheet app and save it as .xlsx",
    dosya_bos: "The file is empty",
    veri_yok: "The file has no product rows",
    dosya_cok_buyuk: "The file is larger than 4 MB: split it",
    dosya_acilmadi: "The file could not be read: open it in a spreadsheet app and save it as .xlsx again",
    acilmis_cok_buyuk: "The file is too large when unpacked: delete unused columns or split it",
    sayfa_yok: "The file has no sheet with data",
    baslik_yok: "Row 1 must hold the column names (e.g. SKU, Barcode, Name, Price)",
    anahtar_sutun_yok: "Add a SKU, Barcode or Panel ID column",
    cift_sutun: "Columns {sutunlar} are both {alan}",
    cift_nitelik_sutunu: 'Attribute "{ad}" has two columns',
    nitelik_adi_gecersiz: "Attribute column name is not valid: {ad}",
    para_birimi_sutun: "Column {sutun} is in {birim}; this store uses {beklenen}",
    cok_satir: "At most 10,000 rows: split the file",
    cok_sutun: "At most 250 columns",
    tirnak_kapanmadi: "A quote opened on row {satir} is never closed",
    yok_sayilan_sutunlar: "Ignored columns: {adlar}",
    maliyet_yok_sayildi: "Cost column ignored: only the owner changes purchase cost",
    kodlama_1252: "The file was not UTF-8 and was read as Windows-1252: check special characters",
    formul_sonucu: "{sayi} formula cells: their saved results were used",
    gizli_satir: "{sayi} hidden rows were read too (a filter does not remove rows)",
    okunan_sayfa: "Sheet read: {ad}",
    sayi_hucresi_kod: "{sayi} barcodes or SKUs were numbers in the file: check leading zeros",
    sema: "The value is not valid",
    kural: "The product rules are not met",
    tarih_hucresi: "The spreadsheet app turned this cell into a date ({deger}): format the column as Text and type it again",
    hata_hucresi: "The cell shows an error ({deger})",
    formul_sonucsuz: "Formula without a value: open and save the file in a spreadsheet app",
    sayi_kod: "The spreadsheet app stored this code as a number and may have changed it: format the column as Text and type it again",
    bilimsel_gosterim: "The spreadsheet app shortened this code to {deger}: format the column as Text and type it again",
    tutar_gecersiz: "This amount cannot be read: {deger}",
    tutar_eksi: "The amount cannot be negative",
    birim_gecersiz: "Unit must be Piece, Pair, Set, Pack, Metre or Kilogram",
    evet_hayir: "Write Yes or No",
    dogru_yanlis_yeri: "TRUE/FALSE is only for On sale",
    temizlenemez: "{alan} cannot be removed here",
    hucre_cok_uzun: "The cell is longer than 1,000 characters",
    panel_no_gecersiz: "Panel ID is not valid",
    panel_no_yok: "Panel ID {panelNo} is not in this store",
    anahtar_yok: "Each row needs a SKU or a barcode",
    iki_urun: "The barcode belongs to {barkodUrun}, the SKU to {skuUrun}",
    anahtar_baska_urunde: "This {alan} is already on {urun} (codes cannot be swapped in one file)",
    arsivde: "{urun} is archived: restore it on its page or delete the row",
    ayni_urun: "Rows {satirlar} are the same product",
    dosyada_cift: "The same {alan} is also on row(s) {satirlar}",
    yeni_urun_eksik: "A new product needs Name and Price",
    barkod_saglama: "Check digit does not match ({bicim}): compare with the label",
    sifir_farki: "Leading zeros differ: kept {saklanan}",
    fiyat_sifir: "Price is 0",
    fiyat_sicrama: "Price changes by more than half: {eski} → {yeni}",
    barkod_degisti: "Barcode changes: {eski} → {yeni}",
  },
};

/** Şubenin dilindeki metinler; tanınmayan dil Türkçe */
export function iceAktarmaMetinleri(dil: SubeDili | string | null | undefined): IceAktarmaMetinleri {
  return dil === "en" ? EN : TR;
}

/** Sütunun şubenin dilindeki adı: alan sütununun şablon başlığı, nitelikte niteliğin adı */
export function sutunAdi(sutun: string, dil: SubeDili | string | null | undefined): string {
  if (sutun.startsWith("nitelik:")) return sutun.slice("nitelik:".length);
  const s = SUTUN[sutun as IceAlan];
  if (!s) return sutun;
  return dil === "en" ? s.en : s.tr;
}

/**
 * Sorunun şubenin dilindeki cümlesi. `sema` ve `kural` veri katmanının cümlesini `hataMetni`'nden geçirir; öbür kodlar
 * sözlükten, değişkenler yerine konarak: `{alan}` sütunun adıyla, fiyat sıçramasının tutarları şubenin para biriminde,
 * sayılar dilin biçimiyle; `{deger}` değişkende yoksa hücrenin metni
 */
export function iceSorunMetni(s: IceSorun, dil: SubeDili | string | null | undefined): string {
  if ((s.kod === "sema" || s.kod === "kural") && s.metin) return hataMetni(s.metin, dil);
  const yerel = dil === "en" ? "en-GB" : "tr-TR";
  const p = s.param ?? {};
  return iceAktarmaMetinleri(dil).sorun[s.kod].replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = p[k];
    if (k === "deger" && v === undefined) return s.deger ?? "";
    if (v === undefined) return "";
    if (k === "alan") return sutunAdi(String(v), dil);
    if (s.kod === "fiyat_sicrama" && (k === "eski" || k === "yeni") && typeof v === "number") return fiyatMetni(v, typeof p.para === "string" ? p.para : null, yerel);
    if (k === "sayi" && typeof v === "number") return v.toLocaleString(yerel);
    return String(v);
  });
}
