/**
 * Toplu içe aktarmanın (KP-21; docs/PERAKENDE-KATALOG.md §10) indirilen dosyaları: bugünkü katalog (düzenlenip geri yüklenen
 * şablon), hatalı satırlar (düzeltilip yeniden yüklenir) ve tam fark raporu. exceljs ile yazılır; yalnız sunucu çağırır
 * (src/server/perakende/ice-aktarma.ts iceAktarmaDosyasi, eylemden base64 döner); istemci bileşeni bu dosyayı içe aktarmaz.
 *
 * Kurallar: hiçbir hücre formül değildir, metin her zaman metin değeridir ("=HYPERLINK(...)" adlı ürün düz metin kalır). Kod
 * sütunları (Panel no, SKU, barkod, grup, vergi ve KRA kodları) Metin biçiminde ("@") ve metin değerlidir: tablo programı baştaki
 * sıfırı düşürmez, uzun barkodu bilimsel gösterime çevirmez. Tutarlar sayı hücresidir (ana birim), şubenin kesriyle. Maliyet
 * görmeyen kişinin dosyasında alış maliyeti sütunu da değeri de yoktur. Başlıklar şubenin dilinde; okuyucu (xlsx-oku) iki dili
 * de tanır, şablonun "Products" sayfasını okur, açıklama sayfasını okumaz.
 *
 * Sunucuya ve veritabanına bağlı değil (saf test doğrudan içe aktarır); tablo adı geçmez.
 */

import ExcelJS from "exceljs";

import { fileSlug } from "../documents";
import type { SubeDili } from "../sube-tipi";

import { URUN_AZ_ESIGI_EN_AZ, URUN_AZ_ESIGI_EN_COK } from "./az-kalan";
import { SATIR_ISARETLERI, SUTUN, sutunBasligi, type IceAlan, type IceRapor, type IceSayilar, type IceSorun } from "./ice-aktarma";
import { ICE_AKTARMA_EN_COK, ICE_DOSYA_EN_COK, ICE_SUTUN_EN_COK } from "./ice-aktarma-dosya";
import { alanDegeriMetni, alanEtiketi, iceAktarmaMetinleri, iceSorunMetni, iceYerel, sutunAdi } from "./ice-aktarma-metin";
import type { KatalogSatiri } from "./ice-aktarma-plan";
import { ALT_BIRIM, gs1SaglamaHanesi, NITELIK_EN_COK, nitelikAnahtari, SATIS_BIRIMI_ADLARI, satisBirimiMi } from "./katalog";
import { gecerliKdvKodu, kdvGorunumu, kraAlanlariVar, magazaVergisi } from "./vergi";

// ---------------------------------------------------------------- Ortak

/** Şablonda en çok bu kadar nitelik sütunu (sıklığa göre); aşan nitelik dosyaya girmez, sütunu olmadığı için değişmez */
export const KITAP_NITELIK_SUTUNU = 30;
/** Hücre metninin üst sınırı (tablo programının hücre sınırı 32.767) */
const HUCRE_METNI_EN_COK = 32_000;
const GENISLIK_EN_COK = 50;
/** Başlık satırının zemini (Stok özeti listesi de kullanır: src/lib/perakende/stok-ozeti-kitap.ts) */
export const BASLIK_ZEMINI: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4E4E7" } };
const PANEL_NO_ZEMINI: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFBDBDC2" } };

/** Kod sütunları: Metin biçimi ("@") ve metin değeri */
const KOD_ALANLARI: ReadonlySet<string> = new Set(["panelNo", "sku", "barkod", "grupKodu", "vergiKodu", "menseUlke", "ambalajBirimi", "miktarBirimi", "siniflandirmaKodu"]);

/**
 * XML'e girmeyen karakterler (denetim karakterleri, eşi olmayan vekil, U+FFFE/U+FFFF): U+FFFD olur. Katalogdaki değerler
 * bunları taşımaz; hatalı satırın hücresi taşıyabilir (JSON'a sığsın diye NUL U+0001'e çevrilmişti)
 */
const XML_DISI = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Hücreye yazılan metin: XML'e girmeyen karakter atılır, hücre sınırında kesilir */
export function metin(s: string): string {
  const t = s.replace(XML_DISI, "�");
  return t.length > HUCRE_METNI_EN_COK ? t.slice(0, HUCRE_METNI_EN_COK) : t;
}

/** Sayfanın başlık satırı: kalın, gri zemin, dondurulmuş; süzgeç başlıktan son satıra */
function baslikSatiri(ws: ExcelJS.Worksheet, basliklar: readonly string[]): ExcelJS.Row {
  const r = ws.getRow(1);
  basliklar.forEach((b, i) => {
    const c = r.getCell(i + 1);
    c.value = metin(b);
    c.font = { bold: true };
    c.fill = BASLIK_ZEMINI;
    c.alignment = { vertical: "middle" };
  });
  return r;
}

function sayfaBitir(ws: ExcelJS.Worksheet, sutunSayisi: number, satirSayisi: number): void {
  if (sutunSayisi > 0) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, satirSayisi), column: sutunSayisi } };
  genislikleriAyarla(ws, sutunSayisi);
}

/** Hücrenin gereken genişliği (karakter): metin 40 karaktere dek, sayı biçimiyle (src/app/api/export/workbook.ts'in mantığı) */
function hucreGenisligi(c: ExcelJS.Cell): number {
  const v = c.value;
  if (typeof v === "number") {
    const tam = Math.floor(Math.abs(v)).toString().length;
    const ondalik = (c.numFmt ?? "").match(/\.(0+)/)?.[1].length ?? 0;
    return tam + Math.floor((tam - 1) / 3) + (ondalik ? ondalik + 1 : 0);
  }
  if (typeof v === "string") return v.length <= 40 ? v.length : 40;
  return 0;
}

/** Sütunları içeriğe göre genişletir (en çok 50 karakter) */
export function genislikleriAyarla(ws: ExcelJS.Worksheet, sutunSayisi: number): void {
  for (let i = 1; i <= sutunSayisi; i++) {
    const col = ws.getColumn(i);
    let gerek = 8;
    col.eachCell({ includeEmpty: false }, (c) => {
      gerek = Math.max(gerek, hucreGenisligi(c));
    });
    col.width = Math.min(gerek + 2, GENISLIK_EN_COK);
  }
}

/** Dosyanın baytları */
export async function kitapBaytlari(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/** Çalışma kitabı: yazar ve tarih sabit değil, dosya adı yok */
export function yeniKitap(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Asil";
  wb.created = new Date();
  return wb;
}

// ---------------------------------------------------------------- Metinler

interface KitapMetinleri {
  urunler: string;
  aciklama: string;
  ozet: string;
  degisiklikler: string;
  uygulanmayanlar: string;
  uyarilar: string;
  /** İşaretli satırlar sayfası (tekrar eden, geçersiz barkod, fiyatsız, kategorisiz) */
  gruplar: string;
  sonuc: string;
  isaretli: string;
  birlesen: string;
  nitelikOneki: string;
  varsayilanNitelikler: [string, string];
  panelNoNotu: string;
  hata: string;
  satir: string;
  islem: string;
  sutun: string;
  deger: string;
  neden: string;
  degisiklik: string;
  islemAdi: { ekle: string; guncelle: string; arsivden_al: string };
  yeniUrun: string;
  uygulanmadi: string;
  dosya: string;
  sayfa: string;
  sayilar: { satir: string; yeni: string; guncel: string; arsivden: string; degismeyen: string; hatali: string; uyarili: string; dosyadaOlmayan: string; temizlenen: string };
  alanSayisi: (alan: string) => string;
  uyariSayisi: (kod: string) => string;
  uyariAdi: Record<string, string>;
  dosyaNotlari: string;
  ornek: string;
  /** `kra`: KRA sütunları var mı (yalnız Kenya; vergi.ts kraAlanlariVar); `kdvOrani`: vergi sütunu KDV oranı mı (Türkiye) */
  talimat: (o: { currency: string; kesir: number; vergi: VergiAciklamasi | null; maliyet: boolean; birimler: string; kra: boolean; kdvOrani: boolean }) => string[];
}

const TR_KITAP: KitapMetinleri = {
  urunler: "Ürünler",
  aciklama: "Açıklama",
  ozet: "Özet",
  degisiklikler: "Değişiklikler",
  uygulanmayanlar: "Uygulanmayanlar",
  uyarilar: "Uyarılar",
  gruplar: "Gruplar",
  sonuc: "Sonuç",
  isaretli: "Evet",
  birlesen: "Aynı ürünün satırıyla birleşen (Satır sayısının dışında)",
  nitelikOneki: "Nitelik",
  varsayilanNitelikler: ["Renk", "Ebat"],
  panelNoNotu: "Değiştirmeyin: satırı ürüne bağlar",
  hata: "Hata",
  satir: "Satır",
  islem: "İşlem",
  sutun: "Sütun",
  deger: "Değer",
  neden: "Neden",
  degisiklik: "Değişiklik",
  islemAdi: { ekle: "Yeni", guncelle: "Güncellendi", arsivden_al: "Arşivden döndü" },
  yeniUrun: "Yeni ürün",
  uygulanmadi: "Uygulanmadı",
  dosya: "Dosya",
  sayfa: "Okunan sayfa",
  sayilar: {
    satir: "Satır",
    yeni: "Yeni",
    guncel: "Değişen",
    arsivden: "Arşivden dönen",
    degismeyen: "Değişmeyen",
    hatali: "Uygulanmayan",
    uyarili: "Uyarılı",
    dosyadaOlmayan: "Dosyada olmayan (olduğu gibi kalır)",
    temizlenen: "Silinen değer",
  },
  alanSayisi: (alan) => `Değişen alan: ${alan}`,
  uyariSayisi: (kod) => `Uyarı: ${kod}`,
  uyariAdi: { barkod_saglama: "sağlama hanesi tutmuyor", barkod_rakam_degil: "barkod numarası değil (harf ya da işaret)", barkod_hane: "barkodun hane sayısı tutmuyor", sifir_farki: "baştaki sıfırlar farklı", fiyat_sifir: "fiyat 0", fiyat_sicrama: "fiyat yarıdan fazla değişiyor", barkod_degisti: "barkod değişiyor", barkod_korundu: "barkod yerine kod: kayıtlı barkod kaldı", barkod_devralindi: "barkod arşivdeki kopyadan geçiyor", arsivden_ikiz: "aynı stok kodlu iki ürün satışa dönüyor", dokum_eski_fatura: "en yeni faturanın fiyatı alındı" },
  dosyaNotlari: "Dosya hakkında",
  ornek: "Örnek satır",
  talimat: (o) => [
    "Nasıl kullanılır: bu dosyayı indirin, Ürünler sayfasında satırları değiştirin ya da yeni satır ekleyin, .xlsx olarak kaydedip Ürünleri içe aktar ekranından yükleyin. Hiçbir şey yazılmadan önce neyin değişeceği gösterilir.",
    "Panel no satırı ürüne bağlar: değiştirmeyin. Yeni üründe boş bırakın.",
    "Her satırda Panel no, SKU ya da barkod olmalı. Bilinen SKU ya da barkodlu satır o ürünü günceller.",
    "Yeni ürünün adı ve fiyatı olmalı.",
    `Boş hücre değeri değiştirmez. Bir değeri silmek için - yazın (liste fiyatı, ${o.kdvOrani ? "KDV oranı" : "vergi kodu"}, kategori, grup kodu, nitelikler, az kalan eşiği, ${o.kra ? "KRA kodları, " : ""}alış maliyeti).`,
    o.kesir === 0 ? `Fiyatlar ${o.currency}, tam tutar (kuruşsuz): 1990 ya da 1.990.` : `Fiyatlar ${o.currency}: 1990 ya da 1.990,50.`,
    !o.vergi
      ? "Vergi kodu: bu ülkede kullanılmaz, boş bırakın."
      : o.vergi.kdvOrani
        ? `KDV oranı (% işaretsiz): ${o.vergi.aciklama}. Boş hücre değiştirmez; yeni üründe boş hücre mağazanın oranıdır${o.vergi.varsayilan ? ` (bugün %${o.vergi.varsayilan})` : "; mağaza oran seçmediyse kendi oranı olmayan ürün kasaya gönderilmez"}. Ürünü mağazanın oranına bırakmak için - yazın.`
        : `Vergi kodu: ${o.vergi.aciklama}. Boş hücre ${o.vergi.varsayilan} demektir.`,
    `Satış birimi: ${o.birimler}.`,
    "Kategorinin seviyeleri > ile ayrılır: Yatak odası > Nevresim.",
    `Nitelik sütununun adı "Nitelik: <ad>" biçimindedir, ör. "Nitelik: Renk". Ürün başına en çok ${NITELIK_EN_COK} nitelik.`,
    "Satışta: Evet ya da Hayır.",
    `Az kalan eşiği: ${URUN_AZ_ESIGI_EN_AZ} ile ${URUN_AZ_ESIGI_EN_COK} arasında tam sayı. Ürün stokta bu kadar ya da daha az kalınca Stok özetinde az kalan sayılır; 0 yazılan ürün hiç sayılmaz. Mağazanın eşiğine bırakmak için - yazın.`,
    "SKU ve Barkod sütunlarını Metin biçiminde tutun: sayıya dönen kod baştaki sıfırları kaybeder, uzun kod 6,29E+12 gibi kısalır.",
    "Dosyada olmayan ürün olduğu gibi kalır: satır silmek ürünü silmez ya da arşive kaldırmaz.",
    `Sınırlar: en çok ${ICE_AKTARMA_EN_COK.toLocaleString("tr-TR")} satır, ${ICE_SUTUN_EN_COK} sütun ve ${ICE_DOSYA_EN_COK / 1024 / 1024} MB.`,
    ...(o.maliyet ? ["Alış maliyeti sütununu yalnız yönetici görür ve değiştirir; müdürün dosyasında bu sütun yoktur."] : []),
  ],
};

const EN_KITAP: KitapMetinleri = {
  urunler: "Products",
  aciklama: "Instructions",
  ozet: "Summary",
  degisiklikler: "Changes",
  uygulanmayanlar: "Not applied",
  uyarilar: "Warnings",
  gruplar: "Groups",
  sonuc: "Result",
  isaretli: "Yes",
  birlesen: "Merged into another row of the same product (not in Rows)",
  nitelikOneki: "Attribute",
  varsayilanNitelikler: ["Colour", "Size"],
  panelNoNotu: "Do not change: links the row to the product",
  hata: "Error",
  satir: "Row",
  islem: "Action",
  sutun: "Column",
  deger: "Value",
  neden: "Reason",
  degisiklik: "Changes",
  islemAdi: { ekle: "New", guncelle: "Updated", arsivden_al: "Restored" },
  yeniUrun: "New product",
  uygulanmadi: "Not applied",
  dosya: "File",
  sayfa: "Sheet read",
  sayilar: {
    satir: "Rows",
    yeni: "New",
    guncel: "Updated",
    arsivden: "Restored",
    degismeyen: "Unchanged",
    hatali: "Not applied",
    uyarili: "Warnings",
    dosyadaOlmayan: "Not in the file (stay as they are)",
    temizlenen: "Values removed",
  },
  alanSayisi: (alan) => `Changed field: ${alan}`,
  uyariSayisi: (kod) => `Warning: ${kod}`,
  uyariAdi: { barkod_saglama: "check digit does not match", barkod_rakam_degil: "not a barcode number (letters or symbols)", barkod_hane: "wrong number of digits in the barcode", sifir_farki: "leading zeros differ", fiyat_sifir: "price is 0", fiyat_sicrama: "price changes by more than half", barkod_degisti: "barcode changes", barkod_korundu: "code instead of a barcode: saved barcode kept", barkod_devralindi: "barcode moves from an archived copy", arsivden_ikiz: "two products with the same SKU go back on sale", dokum_eski_fatura: "newest invoice price used" },
  dosyaNotlari: "About the file",
  ornek: "Example row",
  talimat: (o) => [
    "How to use: download this file, change rows or add new ones on the Products sheet, save it as .xlsx and upload it on the Import products screen. You see what changes before anything is written.",
    "Panel ID links a row to a product: do not change it. Leave it empty for a new product.",
    "Each row needs a Panel ID, a SKU or a barcode. A row with a known SKU or barcode updates that product.",
    "A new product needs Name and Price.",
    `An empty cell keeps the value. Type - to remove a value (list price, ${o.kdvOrani ? "VAT rate" : "tax code"}, category, group code, attributes, low-stock threshold, ${o.kra ? "KRA codes, " : ""}cost).`,
    o.kesir === 0 ? `Prices are in ${o.currency}, whole amounts only (no cents): 1990 or 1,990.` : `Prices are in ${o.currency}: 1990 or 1,990.50.`,
    !o.vergi
      ? "Tax code: not used in this country, leave it empty."
      : o.vergi.kdvOrani
        ? `VAT rate (without the % sign): ${o.vergi.aciklama}. An empty cell keeps the value; for a new product an empty cell means the store's rate${o.vergi.varsayilan ? ` (today ${o.vergi.varsayilan}%)` : "; if the store has not chosen one, a product without its own rate is not sent to the till"}. Type - to put a product back on the store's rate.`
        : `Tax code: ${o.vergi.aciklama}. An empty cell means ${o.vergi.varsayilan}.`,
    `Unit: ${o.birimler}.`,
    "Category levels are separated by >: Bedroom > Bed Linen.",
    `An attribute column is named "Attribute: <name>", e.g. "Attribute: Colour". At most ${NITELIK_EN_COK} attributes per product.`,
    "On sale: Yes or No.",
    `Low-stock threshold: a whole number from ${URUN_AZ_ESIGI_EN_AZ} to ${URUN_AZ_ESIGI_EN_COK}. The product counts as low stock in the Stock summary at this many left or fewer; a product with 0 is never counted. Type - to put it back on the store's threshold.`,
    "Keep SKU and Barcode columns as Text: a code stored as a number loses its leading zeros and a long code turns into 6.29E+12.",
    "Products that are not in the file stay as they are: removing a row never deletes or archives a product.",
    `Limits: at most ${ICE_AKTARMA_EN_COK.toLocaleString("en-GB")} rows, ${ICE_SUTUN_EN_COK} columns and ${ICE_DOSYA_EN_COK / 1024 / 1024} MB.`,
    ...(o.maliyet ? ["Only administrators see and change the Cost column; a manager's file has no Cost column."] : []),
  ],
};

/** Dosyaların metinleri (şubenin dilinde; tanınmayan dil Türkçe) */
export function kitapMetinleri(dil: SubeDili | string | null | undefined): KitapMetinleri {
  return dil === "en" ? EN_KITAP : TR_KITAP;
}

/**
 * Şablonun sütun başlığı: şubenin dilinde ve ülkesinde (Türkiye'de vergi sütunu "KDV oranı" / "VAT rate"), para sütununda
 * para birimi, KRA sütununda "(KRA)"
 */
export function sablonBasligi(alan: IceAlan, dil: SubeDili | string | null | undefined, currency: string, country: string | null | undefined): string {
  const s = SUTUN[alan];
  const ad = sutunBasligi(alan, dil, country);
  return s.ek === "para" ? `${ad} (${currency})` : s.ek === "kra" ? `${ad} (KRA)` : ad;
}

/**
 * Şablonun vergi kodu satırı: Kenya'da kodlar ve boş hücrenin kodu ("B 16%, C 0%, A exempt", boşsa B ya da mağazanın
 * seçtiği); Türkiye'de oranlar (kod oranın kendisidir: 20, 10, 1, 0) ve mağazanın oranı (`kdvOrani`; seçilmemişse
 * `varsayilan` null ve örnek satır önerilen oranı yazar)
 */
export interface VergiAciklamasi {
  aciklama: string;
  varsayilan: string | null;
  /** Türkiye: kod oranın kendisi; yalnız Türkiye'nin satırında var */
  kdvOrani?: { oneri: string };
}

/**
 * Şubenin vergi kodlarının açıklaması ve boş hücrenin kodu (kural src/lib/perakende/vergi.ts; `subeVarsayilani` mağazanın
 * seçtiği, şube ayarı `magaza.kdv`). Kenya'nın satırı bugünkü gibi: { aciklama: "B 16%, C 0%, A exempt", varsayilan: "B" }
 */
export function vergiAciklamasi(country: string | null | undefined, dil: SubeDili | string | null | undefined, subeVarsayilani: string | null = null): VergiAciklamasi {
  const g = kdvGorunumu(country, dil, subeVarsayilani);
  const varsayilan = gecerliKdvKodu(null, country, subeVarsayilani);
  if (g.kodlu) return { aciklama: g.aciklama, varsayilan };
  return { aciklama: g.oranlar.map((o) => `${o.kod} (${o.ad})`).join(", "), varsayilan, kdvOrani: { oneri: g.oneri } };
}

/** Örnek satırın vergi kodu: boş hücrenin kodu, yoksa (Türkiye, oran seçilmemiş) önerilen oran */
function ornekVergiKodu(v: VergiAciklamasi): string | null {
  return v.varsayilan ?? v.kdvOrani?.oneri ?? null;
}

// ---------------------------------------------------------------- Dosya adları

/** Şubenin adının dosya adına uygun hali (boşsa "store" / "magaza") */
function subeSlug(subeAdi: string, dil: SubeDili | string): string {
  return fileSlug(subeAdi) || (dil === "en" ? "store" : "magaza");
}

/** Katalog dosyasının adı: `<şube>-products-YYYY-MM-DD.xlsx` (TR `-urunler-`), tarih şubenin saat diliminde */
export function katalogDosyaAdi(subeAdi: string, dil: SubeDili | string, saatDilimi: string, simdi: Date = new Date()): string {
  const gun = new Intl.DateTimeFormat("en-CA", { timeZone: saatDilimi, year: "numeric", month: "2-digit", day: "2-digit" }).format(simdi);
  return `${subeSlug(subeAdi, dil)}-${dil === "en" ? "products" : "urunler"}-${gun}.xlsx`;
}

/** Hata ve rapor dosyasının adı: `<şube>-import-<id>-errors.xlsx` / `-report.xlsx` (TR `-ice-aktarma-<id>-hatalar` / `-rapor`) */
export function aktarmaDosyaAdi(subeAdi: string, dil: SubeDili | string, aktarmaId: number, tur: "hatalar" | "rapor"): string {
  const en = dil === "en";
  const ek = tur === "hatalar" ? (en ? "errors" : "hatalar") : en ? "report" : "rapor";
  return `${subeSlug(subeAdi, dil)}-${en ? "import" : "ice-aktarma"}-${aktarmaId}-${ek}.xlsx`;
}

// ---------------------------------------------------------------- Katalog (şablon)

export interface KatalogKitabiSecenekleri {
  /** Dosyanın yazıları (başlıklar, açıklama, birim, evet / hayır) */
  dil: SubeDili | string;
  /**
   * Şubenin dili: boş katalogda önerilen nitelik adları. Dosyayı indiren kişinin dili başka olabilir, ama ad yüklenince
   * kataloğa yazılır ve herkes onu görür. Verilmezse `dil`
   */
  subeDili?: SubeDili | string;
  currency: string;
  /** Şubenin ülkesi (branches.country): KRA sütunları yalnız Kenya'da, Türkiye'de vergi sütunu "KDV oranı" */
  country: string | null | undefined;
  /** Şubenin kesri (KES 0: tam tutar) */
  kesir: number;
  /** Alış maliyeti sütunu (yalnız yönetici) */
  maliyet: boolean;
  /** Şubenin vergi kodları ve boş hücrenin kodu (`vergiAciklamasi`); verilmezse vergi satırı "kullanılmaz" der */
  vergiAciklama: VergiAciklamasi | null;
}

/**
 * Nitelik sütunları: katalogdaki adlardan (büyük/küçük harf duyarsız tek sütun; en sık yazılış), sıklığa sonra ada göre, en
 * çok 30. Katalogda nitelik yoksa varsayılan iki sütun (`dil`: şubenin dili)
 */
export function nitelikSutunlari(urunler: readonly Pick<KatalogSatiri, "nitelikler">[], dil: SubeDili | string): string[] {
  const sayac = new Map<string, { sayi: number; yazilis: Map<string, number> }>();
  for (const u of urunler) {
    for (const n of u.nitelikler ?? []) {
      const k = nitelikAnahtari(n.name);
      const x = sayac.get(k) ?? { sayi: 0, yazilis: new Map() };
      x.sayi++;
      x.yazilis.set(n.name, (x.yazilis.get(n.name) ?? 0) + 1);
      sayac.set(k, x);
    }
  }
  if (!sayac.size) return [...kitapMetinleri(dil).varsayilanNitelikler];
  const adOf = (x: { yazilis: Map<string, number> }) => [...x.yazilis].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  return [...sayac.values()]
    .map((x) => ({ ad: adOf(x), sayi: x.sayi }))
    .sort((a, b) => b.sayi - a.sayi || a.ad.localeCompare(b.ad))
    .slice(0, KITAP_NITELIK_SUTUNU)
    .map((x) => x.ad);
}

type KatalogSutunu = { tur: "alan"; alan: IceAlan } | { tur: "nitelik"; ad: string };

/**
 * Bugünkü katalog (şablon): "Products" / "Ürünler" sayfası arşivsiz ürünlerle (ada göre), kod sütunları Metin, tutarlar sayı,
 * birim ve Satışta şubenin dilinde; ardından "Instructions" / "Açıklama" sayfası ve örnek satır. KRA sütunları yalnız Kenya'da
 * (Türkiye'nin dosyasında yok: geri yüklenince kayıtlı değer değişmez). Yöneticide sonda Cost
 */
export function katalogKitabi(urunler: readonly KatalogSatiri[], o: KatalogKitabiSecenekleri): ExcelJS.Workbook {
  const m = kitapMetinleri(o.dil);
  const dil = o.dil === "en" ? "en" : "tr";
  const acik = urunler.filter((u) => !u.arsivlendiAt).sort((a, b) => a.ad.localeCompare(b.ad, dil === "en" ? "en" : "tr") || a.id - b.id);
  const nitelikler = nitelikSutunlari(acik, o.subeDili ?? o.dil);
  const sutunlar: KatalogSutunu[] = [
    ...(["panelNo", "sku", "barkod", "ad", "fiyat", "listeFiyati", "vergiKodu", "satisBirimi", "kategoriYolu", "grupKodu"] as const).map((alan) => ({ tur: "alan" as const, alan })),
    ...nitelikler.map((ad) => ({ tur: "nitelik" as const, ad })),
    ...([
      "aktif",
      "azEsigi",
      ...(kraAlanlariVar(o.country) ? (["menseUlke", "ambalajBirimi", "miktarBirimi", "siniflandirmaKodu"] as const) : []),
      ...(o.maliyet ? (["alisMaliyeti"] as const) : []),
    ] as const).map((alan) => ({ tur: "alan" as const, alan })),
  ];
  const basliklar = sutunlar.map((s) => (s.tur === "nitelik" ? `${m.nitelikOneki}: ${s.ad}` : sablonBasligi(s.alan, o.dil, o.currency, o.country)));
  const tutarBicimi = o.kesir === 0 ? "#,##0" : "#,##0.00";

  const wb = yeniKitap();
  const ws = wb.addWorksheet(m.urunler, { views: [{ state: "frozen", ySplit: 1 }] });
  sutunlar.forEach((s, i) => {
    if (s.tur === "alan" && KOD_ALANLARI.has(s.alan)) ws.getColumn(i + 1).numFmt = "@";
  });
  const baslik = baslikSatiri(ws, basliklar);
  const panel = baslik.getCell(1);
  panel.fill = PANEL_NO_ZEMINI;
  panel.note = m.panelNoNotu;

  const nitelikDegeri = (u: KatalogSatiri, ad: string) => {
    const k = nitelikAnahtari(ad);
    return u.nitelikler.find((n) => nitelikAnahtari(n.name) === k)?.value ?? null;
  };
  acik.forEach((u, satirNo) => {
    const r = ws.getRow(satirNo + 2);
    sutunlar.forEach((s, i) => {
      const c = r.getCell(i + 1);
      if (s.tur === "nitelik") {
        const v = nitelikDegeri(u, s.ad);
        if (v) c.value = metin(v);
        return;
      }
      const a = s.alan;
      if (a === "panelNo") {
        c.value = String(u.id);
        c.numFmt = "@";
      } else if (a === "fiyat" || a === "listeFiyati" || a === "alisMaliyeti") {
        const v = u[a];
        if (v != null) {
          c.value = v / ALT_BIRIM;
          c.numFmt = tutarBicimi;
        }
      } else if (a === "azEsigi") {
        if (u.azEsigi != null) c.value = u.azEsigi;
      } else if (a === "satisBirimi") {
        c.value = satisBirimiMi(u.satisBirimi) ? SATIS_BIRIMI_ADLARI[u.satisBirimi][dil] : metin(u.satisBirimi);
      } else if (a === "aktif") {
        c.value = u.aktif ? (dil === "en" ? "Yes" : "Evet") : dil === "en" ? "No" : "Hayır";
      } else {
        const v = u[a as Exclude<IceAlan, "panelNo" | "fiyat" | "listeFiyati" | "alisMaliyeti" | "satisBirimi" | "aktif" | "azEsigi">];
        if (v != null && v !== "") {
          c.value = metin(String(v));
          if (KOD_ALANLARI.has(a)) c.numFmt = "@";
        }
      }
    });
  });
  sayfaBitir(ws, sutunlar.length, acik.length + 1);

  aciklamaSayfasi(wb, o, sutunlar, basliklar, tutarBicimi);
  return wb;
}

/** Açıklama sayfası: kurallar ve bir örnek satır (okuyucu, ürün sayfası varken bu sayfayı okumaz) */
function aciklamaSayfasi(wb: ExcelJS.Workbook, o: KatalogKitabiSecenekleri, sutunlar: readonly KatalogSutunu[], basliklar: readonly string[], tutarBicimi: string): void {
  const m = kitapMetinleri(o.dil);
  const dil = o.dil === "en" ? "en" : "tr";
  const ws = wb.addWorksheet(m.aciklama);
  const birimler = Object.values(SATIS_BIRIMI_ADLARI)
    .map((b) => b[dil])
    .join(", ");
  const satirlar = m.talimat({
    currency: o.currency,
    kesir: o.kesir,
    vergi: o.vergiAciklama,
    maliyet: o.maliyet,
    birimler,
    kra: kraAlanlariVar(o.country),
    kdvOrani: !magazaVergisi(o.country).kodGider,
  });
  ws.getColumn(1).width = 110;
  satirlar.forEach((t, i) => {
    const c = ws.getCell(i + 1, 1);
    c.value = metin(t);
    c.alignment = { wrapText: true, vertical: "top" };
  });
  // Örnek satır: yeni ürün (Panel no boş), geçerli EAN-13
  const bas = satirlar.length + 2;
  const ornekBaslik = ws.getCell(bas, 1);
  ornekBaslik.value = m.ornek;
  ornekBaslik.font = { bold: true };
  const govde = "629123456789";
  const ornek: Partial<Record<IceAlan, string | number>> = {
    sku: "TWL-070-SND",
    barkod: govde + gs1SaglamaHanesi(govde),
    ad: dil === "en" ? "Bath Towel 70x140" : "Banyo havlusu 70x140",
    fiyat: o.kesir === 0 ? 1990 : 1990.5,
    satisBirimi: SATIS_BIRIMI_ADLARI.adet[dil],
    kategoriYolu: dil === "en" ? "Bath > Towels" : "Banyo > Havlular",
    aktif: dil === "en" ? "Yes" : "Evet",
    azEsigi: 10,
    ...(o.vergiAciklama && ornekVergiKodu(o.vergiAciklama) ? { vergiKodu: ornekVergiKodu(o.vergiAciklama)! } : {}),
  };
  basliklar.forEach((b, i) => {
    const h = ws.getCell(bas + 1, i + 1);
    h.value = metin(b);
    h.font = { bold: true };
    h.fill = BASLIK_ZEMINI;
    const s = sutunlar[i];
    const c = ws.getCell(bas + 2, i + 1);
    if (s.tur === "nitelik") {
      if (i === sutunlar.findIndex((x) => x.tur === "nitelik")) c.value = dil === "en" ? "Sand" : "Kum";
      return;
    }
    const v = ornek[s.alan];
    if (v === undefined) return;
    c.value = v;
    if (typeof v === "number") {
      if (SUTUN[s.alan].tur === "tutar") c.numFmt = tutarBicimi;
    } else if (KOD_ALANLARI.has(s.alan)) c.numFmt = "@";
  });
}

// ---------------------------------------------------------------- Hatalı satırlar

export interface RaporKitabiSecenekleri {
  dil: SubeDili | string;
  /** Şubenin ülkesi (branches.country): Türkiye'de vergi sütunu "KDV oranı", değeri "%20" */
  country: string | null | undefined;
  /** Alış maliyeti görünür mü (yalnız yönetici); değilse sütunu, değişikliği ve sorunu dosyaya girmez */
  maliyet: boolean;
}

/** Kişinin görebileceği sorunlar (maliyet görmeyende alış maliyeti sütununun sorunu yok) */
const gorunurSorunlar = (sorunlar: readonly IceSorun[], maliyet: boolean) => (maliyet ? sorunlar : sorunlar.filter((s) => s.sutun !== "alisMaliyeti"));

/** Sorunun dosyadaki nedeni: "Price: This amount cannot be read: 12a" */
function nedenMetni(s: IceSorun, dil: SubeDili | string, country: string | null | undefined): string {
  const t = iceSorunMetni(s, dil, country);
  return s.sutun ? `${sutunAdi(s.sutun, dil, country)}: ${t}` : t;
}

/**
 * Hatalı satırlar: tek sayfa ("Products" / "Ürünler"), ilk sütun satırın nedenleri ("; " ile), ikinci sütun dosyadaki satır
 * numarası, ardından dosyanın özgün başlıklarıyla tanınan sütunlar ve hücrelerin görünen metni. Düzeltilip yeniden
 * yüklenebilir: Error ve Row sütunlarını okuyucu sessizce yok sayar. Maliyet görmeyende maliyet sütunu çıkar
 */
export function hataliSatirKitabi(rapor: IceRapor, o: RaporKitabiSecenekleri): ExcelJS.Workbook {
  const m = kitapMetinleri(o.dil);
  const secili = rapor.sutunlar.map((s, i) => ({ s, i })).filter((x) => o.maliyet || x.s !== "alisMaliyeti");
  const nedenler = new Map<number, string[]>();
  for (const s of gorunurSorunlar(rapor.sorunlar, o.maliyet)) {
    if (s.seviye !== "hata" || s.satir == null) continue;
    nedenler.set(s.satir, [...(nedenler.get(s.satir) ?? []), nedenMetni(s, o.dil, o.country)]);
  }
  const wb = yeniKitap();
  const ws = wb.addWorksheet(m.urunler, { views: [{ state: "frozen", ySplit: 1 }] });
  secili.forEach((x, j) => {
    if (KOD_ALANLARI.has(x.s)) ws.getColumn(j + 3).numFmt = "@";
  });
  baslikSatiri(ws, [m.hata, m.satir, ...secili.map((x) => rapor.basliklar[x.i] || sutunAdi(x.s, o.dil, o.country))]);
  rapor.hataliSatirlar.forEach(([no, hucreler], k) => {
    const r = ws.getRow(k + 2);
    r.getCell(1).value = metin((nedenler.get(no) ?? [m.uygulanmadi]).join("; "));
    r.getCell(2).value = no;
    secili.forEach((x, j) => {
      const v = hucreler[x.i] ?? "";
      if (!v) return;
      const c = r.getCell(j + 3);
      c.value = metin(v);
      if (KOD_ALANLARI.has(x.s)) c.numFmt = "@";
    });
  });
  sayfaBitir(ws, secili.length + 2, rapor.hataliSatirlar.length + 1);
  ws.getColumn(1).width = Math.max(ws.getColumn(1).width ?? 10, 40);
  return wb;
}

// ---------------------------------------------------------------- Tam rapor

export interface TamRaporSecenekleri extends RaporKitabiSecenekleri {
  currency: string;
  dosyaAdi?: string;
}

/**
 * Tam rapor: "Summary" (sayılar, alan ve uyarı kırılımı, dosya notları), "Changes" (ürün başına bir satır: Row, Action, Panel ID,
 * SKU, Barcode, Name, Changes; "Price: 1,990 KES → 2,190 KES; Category: (empty) → Bedroom > Sheets"), "Not applied" ve "Warnings"
 * (Row, Column, Value, Reason). İşaretleri tutan raporda ayrıca "Groups": tekrar eden, geçersiz barkodlu, fiyatsız ve
 * kategorisiz satırlar, işaret başına bir sütunla (süzülebilir). Maliyet görmeyende alış maliyeti hiçbir sayfaya girmez
 */
export function raporKitabi(rapor: IceRapor, sayilar: IceSayilar, o: TamRaporSecenekleri): ExcelJS.Workbook {
  const m = kitapMetinleri(o.dil);
  const yerel = iceYerel(o.dil);
  const wb = yeniKitap();

  // Özet
  const oz = wb.addWorksheet(m.ozet);
  const ozet: [string, string | number][] = [];
  if (o.dosyaAdi) ozet.push([m.dosya, o.dosyaAdi]);
  if (rapor.sayfa) ozet.push([m.sayfa, rapor.sayfa]);
  const k = m.sayilar;
  ozet.push(
    [k.satir, sayilar.satir],
    [k.yeni, sayilar.yeni],
    [k.guncel, sayilar.guncel],
    [k.arsivden, sayilar.arsivden],
    [k.degismeyen, sayilar.degismeyen],
    [k.hatali, sayilar.hatali],
    [k.uyarili, sayilar.uyarili],
    [k.dosyadaOlmayan, sayilar.dosyadaOlmayan],
    [k.temizlenen, sayilar.temizlenen],
  );
  const im = iceAktarmaMetinleri(o.dil);
  if (rapor.birlesen) ozet.push([m.birlesen, rapor.birlesen]);
  if (rapor.isaretliler) for (const i of SATIR_ISARETLERI) ozet.push([im.isaret[i], rapor.isaretliler.filter((x) => x.isaretler.includes(i)).length]);
  for (const [alan, n] of Object.entries(sayilar.alanlar ?? {})) {
    if (!n || (!o.maliyet && alan === "alisMaliyeti")) continue;
    ozet.push([m.alanSayisi(alanEtiketi(alan, o.dil, o.country)), n]);
  }
  for (const [kod, n] of Object.entries(sayilar.uyariKodlari ?? {})) {
    if (!n) continue;
    ozet.push([m.uyariSayisi(m.uyariAdi[kod] ?? kod), n]);
  }
  ozet.forEach(([a, v], i) => {
    oz.getCell(i + 1, 1).value = metin(a);
    oz.getCell(i + 1, 2).value = typeof v === "number" ? v : metin(v);
  });
  let son = ozet.length + 2;
  if (rapor.dosyaNotlari.length) {
    const b = oz.getCell(son, 1);
    b.value = m.dosyaNotlari;
    b.font = { bold: true };
    for (const n of rapor.dosyaNotlari) oz.getCell(++son, 1).value = metin(iceSorunMetni(n, o.dil, o.country));
  }
  oz.getColumn(1).width = 45;
  oz.getColumn(2).width = 40;

  // Değişiklikler
  const dg = wb.addWorksheet(m.degisiklikler, { views: [{ state: "frozen", ySplit: 1 }] });
  for (const i of [3, 4, 5]) dg.getColumn(i).numFmt = "@";
  baslikSatiri(dg, [
    m.satir,
    m.islem,
    sablonBasligi("panelNo", o.dil, o.currency, o.country),
    sablonBasligi("sku", o.dil, o.currency, o.country),
    sablonBasligi("barkod", o.dil, o.currency, o.country),
    sablonBasligi("ad", o.dil, o.currency, o.country),
    m.degisiklik,
  ]);
  rapor.degisiklikler.forEach((d, i) => {
    const r = dg.getRow(i + 2);
    const alanlar = Object.entries(d.alanlar).filter(([a]) => o.maliyet || a !== "alisMaliyeti");
    const fark =
      d.islem === "ekle"
        ? m.yeniUrun
        : alanlar
            .map(
              ([a, [eski, yeni]]) =>
                `${alanEtiketi(a, o.dil, o.country)}: ${alanDegeriMetni(a, eski, { dil: o.dil, currency: o.currency, country: o.country, yerel })} → ${alanDegeriMetni(a, yeni, { dil: o.dil, currency: o.currency, country: o.country, yerel })}`,
            )
            .join("; ");
    r.getCell(1).value = d.satir;
    r.getCell(2).value = m.islemAdi[d.islem];
    if (d.urunId != null) r.getCell(3).value = String(d.urunId);
    if (d.sku) r.getCell(4).value = metin(d.sku);
    if (d.barkod) r.getCell(5).value = metin(d.barkod);
    r.getCell(6).value = metin(d.ad);
    r.getCell(7).value = metin(fark);
    for (const j of [3, 4, 5]) r.getCell(j).numFmt = "@";
  });
  sayfaBitir(dg, 7, rapor.degisiklikler.length + 1);
  dg.getColumn(7).width = GENISLIK_EN_COK * 2;

  // Uygulanmayanlar ve uyarılar
  const sorunlar = gorunurSorunlar(rapor.sorunlar, o.maliyet);
  for (const [ad, seviye] of [
    [m.uygulanmayanlar, "hata"],
    [m.uyarilar, "uyari"],
  ] as const) {
    const ws = wb.addWorksheet(ad, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.getColumn(3).numFmt = "@";
    baslikSatiri(ws, [m.satir, m.sutun, m.deger, m.neden]);
    const liste = sorunlar.filter((s) => s.seviye === seviye);
    liste.forEach((s, i) => {
      const r = ws.getRow(i + 2);
      if (s.satir != null) r.getCell(1).value = s.satir;
      if (s.sutun) r.getCell(2).value = metin(sutunAdi(s.sutun, o.dil, o.country));
      if (s.deger) {
        r.getCell(3).value = metin(s.deger);
        r.getCell(3).numFmt = "@";
      }
      r.getCell(4).value = metin(iceSorunMetni(s, o.dil, o.country));
    });
    sayfaBitir(ws, 4, liste.length + 1);
    ws.getColumn(4).width = GENISLIK_EN_COK * 2;
  }

  // İşaretli satırlar: işaret başına bir sütun
  if (rapor.isaretliler) {
    const ws = wb.addWorksheet(m.gruplar, { views: [{ state: "frozen", ySplit: 1 }] });
    for (const i of [3, 4]) ws.getColumn(i).numFmt = "@";
    const son = 5 + SATIR_ISARETLERI.length + 1;
    baslikSatiri(ws, [
      m.satir,
      m.sonuc,
      sablonBasligi("sku", o.dil, o.currency, o.country),
      sablonBasligi("barkod", o.dil, o.currency, o.country),
      sablonBasligi("ad", o.dil, o.currency, o.country),
      ...SATIR_ISARETLERI.map((i) => im.isaret[i]),
      m.neden,
    ]);
    rapor.isaretliler.forEach((x, n) => {
      const r = ws.getRow(n + 2);
      r.getCell(1).value = x.satir;
      r.getCell(2).value = im.satirDurumu[x.durum];
      if (x.sku) r.getCell(3).value = metin(x.sku);
      if (x.barkod) r.getCell(4).value = metin(x.barkod);
      if (x.ad) r.getCell(5).value = metin(x.ad);
      SATIR_ISARETLERI.forEach((i, j) => {
        if (x.isaretler.includes(i)) r.getCell(6 + j).value = m.isaretli;
      });
      if (x.nedenler.length) r.getCell(son).value = metin(x.nedenler.map((s) => iceSorunMetni(s, o.dil, o.country)).join("; "));
      for (const j of [3, 4]) r.getCell(j).numFmt = "@";
    });
    sayfaBitir(ws, son, rapor.isaretliler.length + 1);
    ws.getColumn(son).width = GENISLIK_EN_COK * 2;
  }
  return wb;
}
