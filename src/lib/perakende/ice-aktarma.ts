/**
 * Toplu içe aktarmanın (KP-21; docs/PERAKENDE-KATALOG.md §10) saf kuralları ve istemcinin de kullandığı türler: sütun tablosu
 * ve başlık tanıma, hücre yorumu (kod, tutar, birim, evet/hayır, "-" ile temizleme), satır okuma, sorun kodları ve veri
 * katmanının dönüş türleri. Eşleme ve plan `ice-aktarma-plan.ts`'te, dosya biçimi `ice-aktarma-dosya.ts`'te, metinler
 * `ice-aktarma-metin.ts`'te.
 *
 * Kurallar: boş hücre değeri değiştirmez, "-" temizler (yalnız temizlenebilir alanda); tarih hücresi, bilimsel gösterim ve
 * kesirli sayı kod sütununda hatadır (kaybolmuş hane geri getirilemez); tutar yerelden bağımsız okunur, yalnız şubenin para
 * işareti atılır. Son kapı katalogun alan şemalarıdır (`URUN_ALANLARI`).
 *
 * Saf: DOM'a, sunucuya ve veritabanına bağlı değil.
 */

import {
  BARKOD_BICIMI_ADI,
  barkodBicimi,
  denetimKarakteriVar,
  gs1Tutar,
  kodYaz,
  metinYaz,
  NITELIK_ADI_EN_COK,
  niteliklerHatasi,
  nitelikAnahtari,
  noktasizStokKodu,
  SATIS_BIRIMI_ADLARI,
  SATIS_BIRIMLERI,
  semaHatasi,
  URUN_ALANLARI,
  urunKoduYaz,
  vergiKoduHatasi,
  type SatisBirimi,
  type UrunNiteligi,
} from "./katalog";
import { azEsigiOku } from "./az-kalan";
import type { EslesmeSonucu } from "./stok-belgesi";
import { kraAlanlariVar, magazaVergisi } from "./vergi";
import {
  hucreMetni,
  ICE_GIRDI_EN_COK,
  ICE_SATIR_SORUN_EN_COK,
  sutunHarfi,
  type HamHucre,
  type OkunanTablo,
} from "./ice-aktarma-dosya";

// ---------------------------------------------------------------- Sorunlar

export type IceSeviye = "hata" | "uyari" | "not";

/**
 * Sorun kodları: seviye ve dosya düzeyinde mi (dosya hatası önizlemeyi durdurur, satır hatası yalnız satırı). Metinleri
 * `ice-aktarma-metin.ts`'te iki dilde
 */
export const ICE_SORUNLARI = {
  // dosya hataları
  tur_desteklenmiyor: { seviye: "hata", dosya: true },
  dosya_bos: { seviye: "hata", dosya: true },
  veri_yok: { seviye: "hata", dosya: true },
  dosya_cok_buyuk: { seviye: "hata", dosya: true },
  dosya_acilmadi: { seviye: "hata", dosya: true },
  acilmis_cok_buyuk: { seviye: "hata", dosya: true },
  sayfa_yok: { seviye: "hata", dosya: true },
  baslik_yok: { seviye: "hata", dosya: true },
  anahtar_sutun_yok: { seviye: "hata", dosya: true },
  cift_sutun: { seviye: "hata", dosya: true },
  cift_nitelik_sutunu: { seviye: "hata", dosya: true },
  nitelik_adi_gecersiz: { seviye: "hata", dosya: true },
  para_birimi_sutun: { seviye: "hata", dosya: true },
  cok_satir: { seviye: "hata", dosya: true },
  cok_sutun: { seviye: "hata", dosya: true },
  tirnak_kapanmadi: { seviye: "hata", dosya: true },
  // dosya notları
  yok_sayilan_sutunlar: { seviye: "not", dosya: true },
  maliyet_yok_sayildi: { seviye: "not", dosya: true },
  kodlama_1252: { seviye: "not", dosya: true },
  formul_sonucu: { seviye: "not", dosya: true },
  gizli_satir: { seviye: "not", dosya: true },
  okunan_sayfa: { seviye: "not", dosya: true },
  sayi_hucresi_kod: { seviye: "not", dosya: true },
  nokta_temizlendi: { seviye: "not", dosya: true },
  nokta_kayitli: { seviye: "not", dosya: true },
  // tedarikçi dökümü (ice-aktarma-dokum.ts)
  dokum_tanindi: { seviye: "not", dosya: true },
  dokum_yinelenen: { seviye: "not", dosya: true },
  dokum_kategori: { seviye: "not", dosya: true },
  // satır hataları
  sema: { seviye: "hata", dosya: false },
  kural: { seviye: "hata", dosya: false },
  tarih_hucresi: { seviye: "hata", dosya: false },
  hata_hucresi: { seviye: "hata", dosya: false },
  formul_sonucsuz: { seviye: "hata", dosya: false },
  sayi_kod: { seviye: "hata", dosya: false },
  bilimsel_gosterim: { seviye: "hata", dosya: false },
  tutar_gecersiz: { seviye: "hata", dosya: false },
  tutar_eksi: { seviye: "hata", dosya: false },
  birim_gecersiz: { seviye: "hata", dosya: false },
  evet_hayir: { seviye: "hata", dosya: false },
  dogru_yanlis_yeri: { seviye: "hata", dosya: false },
  temizlenemez: { seviye: "hata", dosya: false },
  hucre_cok_uzun: { seviye: "hata", dosya: false },
  panel_no_gecersiz: { seviye: "hata", dosya: false },
  panel_no_yok: { seviye: "hata", dosya: false },
  anahtar_yok: { seviye: "hata", dosya: false },
  iki_urun: { seviye: "hata", dosya: false },
  anahtar_baska_urunde: { seviye: "hata", dosya: false },
  stok_kodu_iki_urunde: { seviye: "hata", dosya: false },
  arsivde: { seviye: "hata", dosya: false },
  arsivde_ikiz: { seviye: "hata", dosya: false },
  arsiv_kopyasinda: { seviye: "hata", dosya: false },
  ayni_urun: { seviye: "hata", dosya: false },
  dosyada_cift: { seviye: "hata", dosya: false },
  yeni_urun_eksik: { seviye: "hata", dosya: false },
  // satır uyarıları (satır yine uygulanır)
  barkod_saglama: { seviye: "uyari", dosya: false },
  barkod_rakam_degil: { seviye: "uyari", dosya: false },
  barkod_hane: { seviye: "uyari", dosya: false },
  sifir_farki: { seviye: "uyari", dosya: false },
  fiyat_sifir: { seviye: "uyari", dosya: false },
  fiyat_sicrama: { seviye: "uyari", dosya: false },
  barkod_degisti: { seviye: "uyari", dosya: false },
  barkod_korundu: { seviye: "uyari", dosya: false },
  barkod_devralindi: { seviye: "uyari", dosya: false },
  arsivden_ikiz: { seviye: "uyari", dosya: false },
  dokum_eski_fatura: { seviye: "uyari", dosya: false },
  // satır notu: yalnız tekrar edenlerin nedeninde, uyarı sayılmaz
  dokum_birlesen: { seviye: "not", dosya: false },
} as const satisfies Record<string, { seviye: IceSeviye; dosya: boolean }>;

export type IceSorunKodu = keyof typeof ICE_SORUNLARI;

/** Sorun: satır (dosya sorununda null), sütun (alan anahtarı ya da "nitelik:<ad>"), kod, değişkenler, hücrenin metni */
export interface IceSorun {
  satir: number | null;
  sutun: string | null;
  kod: IceSorunKodu;
  seviye: IceSeviye;
  param?: Record<string, string | number>;
  /** Hücrenin metni, en çok 60 karakter */
  deger?: string;
  /** Yalnız `sema` ve `kural`: veri katmanının Türkçe cümlesi (ekran `hataMetni` ile çevirir) */
  metin?: string;
}

/** Sorunun değişkeninde arşivdeki ürünün işareti: `iceSorunMetni` dile göre "arşivde" / "archived" yazar */
export const ARSIVDE_IZI = "{arsivde}";

/** Sorunun `deger`'inin en uzun hali */
export const ICE_DEGER_EN_COK = 60;

/** Sorun kurar (seviye koddan) */
export function iceSorun(
  kod: IceSorunKodu,
  o: { satir?: number | null; sutun?: string | null; param?: Record<string, string | number>; deger?: string; metin?: string } = {},
): IceSorun {
  const s: IceSorun = { satir: o.satir ?? null, sutun: o.sutun ?? null, kod, seviye: ICE_SORUNLARI[kod].seviye };
  if (o.param) s.param = o.param;
  if (o.deger !== undefined) s.deger = o.deger.slice(0, ICE_DEGER_EN_COK);
  if (o.metin !== undefined) s.metin = o.metin;
  return s;
}

// ---------------------------------------------------------------- Sütunlar

export const ICE_ALANLARI = [
  "panelNo",
  "sku",
  "barkod",
  "ad",
  "fiyat",
  "listeFiyati",
  "vergiKodu",
  "satisBirimi",
  "kategoriYolu",
  "grupKodu",
  "aktif",
  "azEsigi",
  "menseUlke",
  "ambalajBirimi",
  "miktarBirimi",
  "siniflandirmaKodu",
  "alisMaliyeti",
] as const;
export type IceAlan = (typeof ICE_ALANLARI)[number];

/** Hücrenin yorumlanış türü */
export type SutunTuru = "metin" | "kod" | "tutar" | "birim" | "evethayir" | "tamsayi";

/** Sütunun tanımı: şablon başlığı (EN/TR, ayraçsız), ayracı, okurken tanınan eş adlar (normalleştirilmiş), tür ve kurallar */
export interface SutunBilgisi {
  anahtar: IceAlan;
  en: string;
  tr: string;
  /** Şablon başlığının ayracı: para birimi ("Price (KES)") ya da "(KRA)" */
  ek: "para" | "kra" | null;
  /** Eş adlar, `baslikAnahtari` ile normalleştirilmiş ("gtinupceanorisbn") */
  esAdlar: readonly string[];
  tur: SutunTuru;
  /** "-" bu alanı temizler mi */
  temizlenebilir: boolean;
  /** Yalnız yönetici (müdürün dosyasında sütun yok sayılır) */
  yalnizYonetici: boolean;
}

/** Sütun tablosu (şablonun sırası) */
export const SUTUNLAR: readonly SutunBilgisi[] = [
  { anahtar: "panelNo", en: "Panel ID", tr: "Panel no", ek: null, esAdlar: ["panelkimligi"], tur: "kod", temizlenebilir: false, yalnizYonetici: false },
  { anahtar: "sku", en: "SKU", tr: "Stok kodu (SKU)", ek: null, esAdlar: ["stokkodu", "variantsku"], tur: "kod", temizlenebilir: false, yalnizYonetici: false },
  {
    anahtar: "barkod",
    en: "Barcode",
    tr: "Barkod",
    ek: null,
    esAdlar: ["ean", "ean13", "gtin", "upc", "gtinupceanorisbn", "variantbarcode"],
    tur: "kod",
    temizlenebilir: false,
    yalnizYonetici: false,
  },
  { anahtar: "ad", en: "Name", tr: "Ürün adı", ek: null, esAdlar: ["ad", "productname", "title"], tur: "metin", temizlenebilir: false, yalnizYonetici: false },
  { anahtar: "fiyat", en: "Price", tr: "Fiyat", ek: "para", esAdlar: ["sellingprice", "satisfiyati", "variantprice"], tur: "tutar", temizlenebilir: false, yalnizYonetici: false },
  {
    anahtar: "listeFiyati",
    en: "List price",
    tr: "Liste fiyatı",
    ek: "para",
    esAdlar: ["compareatprice", "variantcompareatprice"],
    tur: "tutar",
    temizlenebilir: true,
    yalnizYonetici: false,
  },
  { anahtar: "vergiKodu", en: "Tax code", tr: "Vergi kodu", ek: null, esAdlar: ["vatcode", "taxtycd"], tur: "kod", temizlenebilir: true, yalnizYonetici: false },
  { anahtar: "satisBirimi", en: "Unit", tr: "Satış birimi", ek: null, esAdlar: ["birim"], tur: "birim", temizlenebilir: false, yalnizYonetici: false },
  { anahtar: "kategoriYolu", en: "Category", tr: "Kategori", ek: null, esAdlar: ["kategoriyolu"], tur: "metin", temizlenebilir: true, yalnizYonetici: false },
  { anahtar: "grupKodu", en: "Group code", tr: "Grup kodu", ek: null, esAdlar: [], tur: "kod", temizlenebilir: true, yalnizYonetici: false },
  { anahtar: "aktif", en: "On sale", tr: "Satışta", ek: null, esAdlar: ["active", "aktif"], tur: "evethayir", temizlenebilir: false, yalnizYonetici: false },
  { anahtar: "azEsigi", en: "Low-stock threshold", tr: "Az kalan eşiği", ek: null, esAdlar: ["lowstocklevel"], tur: "tamsayi", temizlenebilir: true, yalnizYonetici: false },
  {
    anahtar: "menseUlke",
    en: "Country of origin",
    tr: "Menşe ülke",
    ek: "kra",
    esAdlar: ["origin", "orgnnatcd", "originnationcode"],
    tur: "kod",
    temizlenebilir: true,
    yalnizYonetici: false,
  },
  { anahtar: "ambalajBirimi", en: "Packaging unit", tr: "Ambalaj birimi", ek: "kra", esAdlar: ["pkgunitcd"], tur: "kod", temizlenebilir: true, yalnizYonetici: false },
  { anahtar: "miktarBirimi", en: "Quantity unit", tr: "Miktar birimi", ek: "kra", esAdlar: ["qtyunitcd"], tur: "kod", temizlenebilir: true, yalnizYonetici: false },
  {
    anahtar: "siniflandirmaKodu",
    en: "Classification code",
    tr: "Sınıflandırma kodu",
    ek: "kra",
    esAdlar: ["itemclscd", "itemclassificationcode", "kraitemclasscode"],
    tur: "kod",
    temizlenebilir: true,
    yalnizYonetici: false,
  },
  { anahtar: "alisMaliyeti", en: "Cost", tr: "Alış maliyeti", ek: "para", esAdlar: ["costprice", "costperitem"], tur: "tutar", temizlenebilir: true, yalnizYonetici: true },
];

/** Alanın sütun bilgisi */
export const SUTUN: Readonly<Record<IceAlan, SutunBilgisi>> = Object.fromEntries(SUTUNLAR.map((s) => [s.anahtar, s])) as Record<IceAlan, SutunBilgisi>;

/** Hata dosyasının ve raporun sütunları: okunurken sessizce yok sayılır (not listesine de girmez) */
export const SESSIZ_BASLIKLAR: ReadonlySet<string> = new Set(["error", "row", "hata", "satir", "result", "sonuc", "details", "ayrinti"]);
const SESSIZ = SESSIZ_BASLIKLAR;
/** Nitelik sütununun öneki ("Attribute: Colour", "Nitelik: Renk") */
const NITELIK_ONEKI = new Set(["attribute", "nitelik"]);

/** Başlığın sadeleşmiş hali: İ ve I "i", küçük harf, Türkçe harfler Latin, harf ve rakam dışı atılır */
function sadelestir(s: string): string {
  return s
    .replace(/[İI]/g, "i")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Başlığın karşılaştırma anahtarı ve sondaki ayraç içeriği: U+FEFF atılır, sondaki `( … )` ayrılır, kalan sadeleşir
 * ("Price (KES)" → `{anahtar: "price", ayrac: "KES"}`; "GTIN, UPC, EAN, or ISBN" → "gtinupceanorisbn")
 */
export function baslikAnahtari(b: string): { anahtar: string; ayrac: string | null } {
  const s = b.replace(/﻿/g, "").trim();
  const m = /^(.*?)\s*\(([^()]*)\)$/.exec(s);
  if (m && m[1].trim()) return { anahtar: sadelestir(m[1]), ayrac: m[2].trim() };
  return { anahtar: sadelestir(s), ayrac: null };
}

/**
 * Türkiye mağazasında vergi sütununun başlığı (sahibin kararı, 15 Aralık 2026): ürünün vergi kodu orada KDV oranının
 * kendisidir, şablon "KDV oranı" / "VAT rate" yazar. Eski "Vergi kodu" / "Tax code" başlığı ve eş adları okunmaya devam eder;
 * bu iki ad (sadeleşmiş: "kdvorani", "vatrate") yalnız Türkiye'de vergi sütunu sayılır. Çıplak "KDV" / "VAT" sayılmaz:
 * tedarikçi dosyasında KDV tutarı taşıyabilir. Kenya'da hiçbiri tanınmaz (bugünkü gibi yok sayılır)
 */
export const KDV_ORANI_BASLIGI = { en: "VAT rate", tr: "KDV oranı" } as const;

/** Alan sütununun şablon başlığı (ayraçsız) şubenin dilinde ve ülkesinde: Türkiye'de vergi kodu "KDV oranı" / "VAT rate" */
export function sutunBasligi(alan: IceAlan, dil: string | null | undefined, country: string | null | undefined): string {
  if (alan === "vergiKodu" && !magazaVergisi(country).kodGider) return dil === "en" ? KDV_ORANI_BASLIGI.en : KDV_ORANI_BASLIGI.tr;
  const s = SUTUN[alan];
  return dil === "en" ? s.en : s.tr;
}

/** Normalleştirilmiş başlık → alan (EN ve TR şablon başlıkları ve eş adlar) */
const BASLIK_ALANI: ReadonlyMap<string, IceAlan> = (() => {
  const m = new Map<string, IceAlan>();
  for (const s of SUTUNLAR) for (const k of [baslikAnahtari(s.en).anahtar, baslikAnahtari(s.tr).anahtar, ...s.esAdlar]) m.set(k, s.anahtar);
  return m;
})();

/** Yalnız Türkiye'de vergi sütunu sayılan adlar (`KDV_ORANI_BASLIGI`'nın sadeleşmiş hali: "kdvorani", "vatrate") */
const KDV_ORANI_ADLARI: ReadonlySet<string> = new Set([baslikAnahtari(KDV_ORANI_BASLIGI.tr).anahtar, baslikAnahtari(KDV_ORANI_BASLIGI.en).anahtar]);

/** Normalleştirilmiş başlığın alanı (yoksa null) */
export function baslikAlani(anahtar: string): IceAlan | null {
  return BASLIK_ALANI.get(anahtar) ?? null;
}

/** Şubenin para işaretleri (büyük harf, uzundan kısaya): tutardan atılır; para sütununun ayracında kabul edilir */
export function paraIsaretleri(currency: string | null | undefined): readonly string[] {
  if (currency === "KES") return ["KSHS", "KSH", "KES", "SHS", "SH"];
  // para-ağacı: Türk lirası şubesinin dosyasındaki tutardan atılan işaretler; okur, hiçbir tutarı biçimlemez
  if (currency === "TRY") return ["TRY", "TL", "₺"];
  return currency ? [currency.toUpperCase()] : [];
}

/** Para sütununun ayracı şubenin para işaretlerinden biri mi (nokta ve boşluk yok sayılır: "K.Sh.", "Ksh") */
export function paraAyraciGecerli(ayrac: string, currency: string | null | undefined): boolean {
  const a = ayrac.replace(/[\s.]/g, "").replace(/[İI]/g, "i").toUpperCase();
  return !a || paraIsaretleri(currency).includes(a);
}

/** Tanınan sütun: alan ya da nitelik; `sutun` sorunlarda geçen ad ("sku", "nitelik:Colour") */
export interface SutunTanimi {
  alan: IceAlan | "nitelik";
  sutun: string;
  /** Nitelik sütununun niteliği (`metinYaz`'lı ad) */
  nitelik?: string;
  tur: SutunTuru;
  temizlenebilir: boolean;
}

export interface BaslikTanima {
  /** Başlıkla aynı sırada; tanınmayan, boş, sessiz ya da yok sayılan sütun null */
  sutunlar: (SutunTanimi | null)[];
  notlar: IceSorun[];
  /** Dosya hataları (önizleme durur) */
  hatalar: IceSorun[];
}

/** Yok sayılan sütunlar notunda en çok bu kadar ad listelenir */
const YOK_SAYILAN_EN_COK = 20;

/**
 * Başlık satırını tanır (1. satır; TR, EN ve eş adlar). Para sütununun ayracı boş ya da şubenin para işareti olmalı; öbür
 * sütunlarda ayraç yok sayılır. Müdürde (`maliyet` false) maliyet sütunu yok sayılır ve not düşülür. KRA sütunları (menşe
 * ülke, ambalaj ve miktar birimi, sınıflandırma kodu) yalnız Kenya'da tanınır (vergi.ts kraAlanlariVar); Türkiye'de tanınmayan
 * sütun gibi "yok sayılan sütunlar" notuna düşer ve hiçbir alanı değiştirmez. Türkiye'de "KDV oranı" / "VAT rate" de vergi
 * sütunudur (`KDV_ORANI_BASLIGI`); dosyada "Vergi kodu" (ya da eş adı) da varsa vergi kodu öncelikli, KDV oranı sütunu yok
 * sayılanlara düşer (çift sütun sayılmaz). Aynı alana iki sütun, aynı niteliğe iki sütun ve geçersiz nitelik adı dosya hatasıdır;
 * hiçbir alan tanınmazsa `baslik_yok`, anahtar sütunu (Panel no, SKU, barkod) yoksa `anahtar_sutun_yok`
 */
export function basliklariTani(
  basliklar: readonly (string | null | undefined)[],
  o: { currency: string | null | undefined; country: string | null | undefined; maliyet: boolean },
): BaslikTanima {
  const kra = kraAlanlariVar(o.country);
  const kdvOrani = !magazaVergisi(o.country).kodGider;
  const sutunlar: (SutunTanimi | null)[] = [];
  const notlar: IceSorun[] = [];
  const hatalar: IceSorun[] = [];
  /** Yok sayılan sütunlar: [sütun sırası, başlık] (not sütun sırasıyla yazılır) */
  const yokSayilan: [number, string][] = [];
  const alanSutunlari = new Map<IceAlan, number[]>();
  /** Türkiye'de KDV oranı adıyla vergi sütunu sayılanlar (vergi kodu sütunu da varsa yok sayılır) */
  const kdvOraniSutunlari = new Set<number>();
  const nitelikSutunlari = new Map<string, { ad: string; sutunlar: number[] }>();
  let maliyetAtildi = false;
  basliklar.forEach((ham, i) => {
    const b = (ham ?? "").replace(/﻿/g, "").trim();
    if (!b) return void sutunlar.push(null);
    const nm = /^([^:]*):([\s\S]*)$/.exec(b);
    if (nm && NITELIK_ONEKI.has(sadelestir(nm[1]))) {
      const ad = metinYaz(nm[2]);
      if (!ad || ad.length > NITELIK_ADI_EN_COK || denetimKarakteriVar(ad)) {
        hatalar.push(iceSorun("nitelik_adi_gecersiz", { param: { ad: ad.slice(0, ICE_DEGER_EN_COK) } }));
        return void sutunlar.push(null);
      }
      const k = nitelikAnahtari(ad);
      const kayit = nitelikSutunlari.get(k) ?? { ad, sutunlar: [] };
      kayit.sutunlar.push(i);
      nitelikSutunlari.set(k, kayit);
      return void sutunlar.push({ alan: "nitelik", sutun: `nitelik:${ad}`, nitelik: ad, tur: "metin", temizlenebilir: true });
    }
    const { anahtar, ayrac } = baslikAnahtari(b);
    if (SESSIZ.has(anahtar)) return void sutunlar.push(null);
    const kodAlani = BASLIK_ALANI.get(anahtar);
    const alan = kodAlani ?? (kdvOrani && KDV_ORANI_ADLARI.has(anahtar) ? "vergiKodu" : undefined);
    if (!alan || (!kra && SUTUN[alan].ek === "kra")) {
      yokSayilan.push([i, b]);
      return void sutunlar.push(null);
    }
    if (!kodAlani) kdvOraniSutunlari.add(i);
    const bilgi = SUTUN[alan];
    if (bilgi.yalnizYonetici && !o.maliyet) {
      maliyetAtildi = true;
      return void sutunlar.push(null);
    }
    if (bilgi.ek === "para" && ayrac && !paraAyraciGecerli(ayrac, o.currency)) {
      hatalar.push(iceSorun("para_birimi_sutun", { param: { sutun: b.slice(0, ICE_DEGER_EN_COK), birim: ayrac.slice(0, 20), beklenen: o.currency ?? "" } }));
      return void sutunlar.push(null);
    }
    alanSutunlari.set(alan, [...(alanSutunlari.get(alan) ?? []), i]);
    sutunlar.push({ alan, sutun: alan, tur: bilgi.tur, temizlenebilir: bilgi.temizlenebilir });
  });
  // "Vergi kodu" ile "KDV oranı" birlikte: vergi kodu öncelikli (eski dosyaya yeni sütun eklenmiş olabilir), KDV oranı yok sayılır
  const vergiSutunlari = alanSutunlari.get("vergiKodu") ?? [];
  if (vergiSutunlari.some((i) => !kdvOraniSutunlari.has(i)) && vergiSutunlari.some((i) => kdvOraniSutunlari.has(i))) {
    for (const i of vergiSutunlari.filter((x) => kdvOraniSutunlari.has(x))) {
      sutunlar[i] = null;
      yokSayilan.push([i, (basliklar[i] ?? "").replace(/﻿/g, "").trim()]);
    }
    alanSutunlari.set("vergiKodu", vergiSutunlari.filter((x) => !kdvOraniSutunlari.has(x)));
  }
  for (const [alan, s] of alanSutunlari) if (s.length > 1) hatalar.push(iceSorun("cift_sutun", { param: { sutunlar: s.map(sutunHarfi).join(", "), alan } }));
  for (const n of nitelikSutunlari.values()) if (n.sutunlar.length > 1) hatalar.push(iceSorun("cift_nitelik_sutunu", { param: { ad: n.ad } }));
  if (!hatalar.length) {
    if (!sutunlar.some(Boolean)) hatalar.push(iceSorun("baslik_yok"));
    else if (!alanSutunlari.has("panelNo") && !alanSutunlari.has("sku") && !alanSutunlari.has("barkod")) hatalar.push(iceSorun("anahtar_sutun_yok"));
  }
  if (yokSayilan.length) {
    const sirali = yokSayilan.sort((x, y) => x[0] - y[0]).map(([, ad]) => ad);
    const adlar = sirali.slice(0, YOK_SAYILAN_EN_COK).join(", ") + (sirali.length > YOK_SAYILAN_EN_COK ? ", …" : "");
    notlar.push(iceSorun("yok_sayilan_sutunlar", { param: { adlar } }));
  }
  if (maliyetAtildi) notlar.push(iceSorun("maliyet_yok_sayildi"));
  return { sutunlar, notlar, hatalar };
}

/**
 * Taslağın sütun adlarından ("sku", "nitelik:Colour") sütun tanımları: önizleme, yeniden önizleme ve uygulama aynı girdiyi
 * aynı biçimde yorumlar (`basliklariTani`'nın verdiği tanımlarla aynı). Tanınmayan ad null; KRA sütunu Kenya dışında null
 * (bu kuraldan önce kaydedilmiş Türkiye taslağı da KRA alanı yazmaz: plan değişir, uygulama "yeniden önizleyin" der)
 */
export function girdiSutunlari(sutunlar: readonly string[], country: string | null | undefined): (SutunTanimi | null)[] {
  const kra = kraAlanlariVar(country);
  return sutunlar.map((s) => {
    if (s.startsWith("nitelik:")) return { alan: "nitelik", sutun: s, nitelik: s.slice("nitelik:".length), tur: "metin", temizlenebilir: true };
    const b = Object.hasOwn(SUTUN, s) ? SUTUN[s as IceAlan] : null;
    if (!b || (!kra && b.ek === "kra")) return null;
    return { alan: b.anahtar, sutun: b.anahtar, tur: b.tur, temizlenebilir: b.temizlenebilir };
  });
}

/** Başlık satırının tanınan sütun sayısı (CSV ayıracını seçmek için puan; şubenin ülkesinde tanınan sütunlar) */
export function baslikPuani(basliklar: readonly string[], currency: string | null | undefined, country: string | null | undefined): number {
  return basliklariTani(basliklar, { currency, country, maliyet: true }).sutunlar.filter(Boolean).length;
}

// ---------------------------------------------------------------- Taslağın girdisi

/** Taslakta saklanan girdi: yalnız tanınan sütunlar (özgün başlıklarıyla), satırlar ve dosya notları */
export interface IceGirdi {
  basliklar: string[];
  /** Sütunların sorun adı ("sku", "nitelik:Colour") */
  sutunlar: string[];
  satirlar: [number, HamHucre[]][];
  notlar: IceSorun[];
  /** Tanınan tedarikçi dökümünün kodu (ice-aktarma-dokum.ts); şablon ve öbür dosyalarda yok */
  dokum?: string;
  /** Dökümde yalnız YENİ ürüne yazılan kategori: [satır no, yol]; var olan ürünün kategorisine dokunulmaz */
  yeniKategoriler?: [number, string][];
  /** Dökümün ön geçişinin satır uyarıları (en yeni fatura seçildi) */
  uyarilar?: IceSorun[];
  /** Dökümde birleşen satırlar: [kalan satır no, ona katılan satırların numaraları]; bu alandan önceki taslakta yok */
  birlesenler?: [number, number[]][];
}

/**
 * Okunan tablodan taslağın girdisi: tanınmayan ve yok sayılan sütunlar (müdürde maliyet de) atılır; tanınan sütunlarda boş
 * olan satır atlanır. Satır kalmazsa `veri_yok`; JSON metni `ICE_GIRDI_EN_COK`'u aşarsa `acilmis_cok_buyuk`
 */
export function girdiKur(tablo: OkunanTablo, tanima: BaslikTanima): { girdi: IceGirdi } | { hata: IceSorun } {
  const sec: number[] = [];
  tanima.sutunlar.forEach((s, i) => {
    if (s) sec.push(i);
  });
  const satirlar: [number, HamHucre[]][] = [];
  for (const [no, hucreler] of tablo.satirlar) {
    const h = sec.map((i) => hucreler[i] ?? null);
    if (h.some((x) => x !== null)) satirlar.push([no, h]);
  }
  if (!satirlar.length) return { hata: iceSorun("veri_yok") };
  const girdi: IceGirdi = {
    basliklar: sec.map((i) => tablo.basliklar[i] ?? ""),
    sutunlar: sec.map((i) => tanima.sutunlar[i]!.sutun),
    satirlar,
    notlar: [...tablo.notlar, ...tanima.notlar],
  };
  if (JSON.stringify(girdi).length > ICE_GIRDI_EN_COK) return { hata: iceSorun("acilmis_cok_buyuk") };
  return { girdi };
}

// ---------------------------------------------------------------- Hücre yorumu

/** Alanların okunmuş (normalleştirilmiş) değerleri */
export interface AlanDegerleri {
  panelNo: number;
  sku: string | null;
  barkod: string | null;
  ad: string;
  fiyat: number;
  listeFiyati: number | null;
  vergiKodu: string | null;
  satisBirimi: SatisBirimi;
  kategoriYolu: string | null;
  grupKodu: string | null;
  aktif: boolean;
  azEsigi: number | null;
  menseUlke: string | null;
  ambalajBirimi: string | null;
  miktarBirimi: string | null;
  siniflandirmaKodu: string | null;
  alisMaliyeti: number | null;
}

/** Hücre yorumunun hatası (satırın sorununa dönüşür) */
export interface HucreHatasi {
  kod: IceSorunKodu;
  param?: Record<string, string | number>;
  metin?: string;
}

/** Hücrenin yorumu: değer, boş (değişmez), temizle ("-") ya da hata */
export type HucreSonucu<T = unknown> = { deger: T } | { bos: true } | { temizle: true } | { hata: HucreHatasi };

/** Okuma bağlamı: şubenin para birimi, ülkesi ve sayaçlar (sayı hücresinden gelen barkod ya da SKU, sondaki noktası atılan SKU) */
export interface HucreBaglami {
  currency: string | null | undefined;
  /**
   * Şubenin ülkesi (null: tanınmayan, Türkiye sayılır; vergi.ts `magazaVergisi`). Türkiye'de vergi kodu hücresi KDV oranı
   * olarak okunur (`kdvOraniOku`); verilmezse vergi kodu yalnız katalog şemasıyla okunur
   */
  country?: string | null;
  sayac?: { sayiKod: number; noktali?: number };
  /** Kataloğun kayıtlı kodları (`kayitliKodlarOf`): birebir kayıtlı kod bilimsel gösterime benzese de kısaltılmış değildir */
  kayitliKodlar?: KayitliKodlar;
}

export type KayitliKodlar = Readonly<Record<"sku" | "grupKodu", ReadonlySet<string>>>;

/** Şubenin kayıtlı stok kodları (sondaki noktasız) ve grup kodları, arşivdekiler dahil */
export function kayitliKodlarOf(katalog: readonly { sku: string | null; grupKodu: string | null }[]): KayitliKodlar {
  const out = { sku: new Set<string>(), grupKodu: new Set<string>() };
  for (const u of katalog) {
    if (u.sku) out.sku.add(noktasizStokKodu(u.sku));
    if (u.grupKodu) out.grupKodu.add(u.grupKodu);
  }
  return out;
}

const BOS: { bos: true } = { bos: true };
const TEMIZLE: { temizle: true } = { temizle: true };
const hata = (kod: IceSorunKodu, param?: Record<string, string | number>, metin?: string): { hata: HucreHatasi } => ({
  hata: { kod, ...(param ? { param } : {}), ...(metin !== undefined ? { metin } : {}) },
});

/** Temizleme işareti: "-", "–" ya da "—" (kırpılmış) */
export function temizleMi(t: string): boolean {
  return t === "-" || t === "–" || t === "—";
}

/** Yalnız rakamdan oluşan kodun sıfırsız eşdeğer anahtarı ("00123" → "123", "000" → "0"); rakam dışı kodda null */
export function rakamAnahtari(v: string | null | undefined): string | null {
  if (!v || !/^\d+$/.test(v)) return null;
  return v.replace(/^0+/, "") || "0";
}

/**
 * Dosyadaki tutar alt birimde (yerelden bağımsız). Sayı hücresi en çok iki ondalıklı olmalı. Metinde boşluklar atılır,
 * baştaki ya da sondaki şube para işareti (KES'te sondaki "/=" ya da "/-" de) atılır; başka işaret hatadır. Hem virgül hem
 * nokta varsa sonda geçen ondalıktır; tek ayıraç birden çok geçerse binliktir; bir kez geçerse ardından 3 hane binlik, 1–2
 * hane ondalık. KES'te kuruş burada okunur, ürün kuralı reddeder ("Fiyat tam KES olmalı")
 */
export function dosyaTutariOku(h: HamHucre, currency: string | null | undefined): { deger: number } | { hata: "tutar_gecersiz" | "tutar_eksi" } {
  if (h != null && typeof h === "object" && "n" in h) {
    const v = h.n;
    if (!Number.isFinite(v)) return { hata: "tutar_gecersiz" };
    if (v < 0) return { hata: "tutar_eksi" };
    const x = v * 100;
    if (Math.abs(x - Math.round(x)) >= 1e-6) return { hata: "tutar_gecersiz" };
    return { deger: Math.round(x) };
  }
  if (typeof h !== "string") return { hata: "tutar_gecersiz" };
  let t = h.replace(/[\s   ]/g, "").toUpperCase();
  if (t.startsWith("-") || t.startsWith("(")) return { hata: "tutar_eksi" };
  if (currency === "KES" && (t.endsWith("/=") || t.endsWith("/-"))) t = t.slice(0, -2);
  const isaretler = paraIsaretleri(currency);
  const bas = isaretler.find((p) => t.startsWith(p));
  if (bas) t = t.slice(bas.length);
  else {
    const son = isaretler.find((p) => t.endsWith(p));
    if (son) t = t.slice(0, -son.length);
  }
  if (t.startsWith("-") || t.startsWith("(")) return { hata: "tutar_eksi" };
  if (!t || /[^0-9.,]/.test(t)) return { hata: "tutar_gecersiz" };
  let tam: string;
  let kurus = "";
  const virgul = t.includes(",");
  const nokta = t.includes(".");
  if (virgul && nokta) {
    const ondalik = t.lastIndexOf(",") > t.lastIndexOf(".") ? "," : ".";
    const kalip = ondalik === "." ? /^\d{1,3}(,\d{3})*\.(\d{1,2})$/ : /^\d{1,3}(\.\d{3})*,(\d{1,2})$/;
    const m = kalip.exec(t);
    if (!m || /^0\d/.test(t)) return { hata: "tutar_gecersiz" };
    tam = t.slice(0, t.lastIndexOf(ondalik)).replace(/[.,]/g, "");
    kurus = m[2];
  } else if (virgul || nokta) {
    const ayirac = virgul ? "," : ".";
    const parcalar = t.split(ayirac);
    if (parcalar.length > 2) {
      if (!/^[1-9]\d{0,2}$/.test(parcalar[0]) || parcalar.slice(1).some((p) => !/^\d{3}$/.test(p))) return { hata: "tutar_gecersiz" };
      tam = parcalar.join("");
    } else {
      const [once, sonra] = parcalar;
      if (/^\d{3}$/.test(sonra) && /^[1-9]\d{0,2}$/.test(once)) tam = once + sonra;
      else if (/^\d{1,2}$/.test(sonra) && /^\d+$/.test(once)) {
        tam = once;
        kurus = sonra;
      } else return { hata: "tutar_gecersiz" };
    }
  } else {
    if (!/^\d+$/.test(t)) return { hata: "tutar_gecersiz" };
    tam = t;
  }
  return { deger: Number(tam) * 100 + Number(kurus.padEnd(2, "0")) };
}

/** Satış birimi eşlemesi (sadeleşmiş metin → kod): kod, TR/EN ad ve yaygın kısaltmalar */
const BIRIMLER: ReadonlyMap<string, SatisBirimi> = (() => {
  const m = new Map<string, SatisBirimi>();
  for (const b of SATIS_BIRIMLERI) {
    m.set(b, b);
    m.set(sadelestir(SATIS_BIRIMI_ADLARI[b].tr), b);
    m.set(sadelestir(SATIS_BIRIMI_ADLARI[b].en), b);
  }
  for (const k of ["pcs", "pc", "piece", "pieces", "each", "ea"]) m.set(k, "adet");
  for (const k of ["pair", "pairs"]) m.set(k, "cift");
  m.set("set", "takim");
  m.set("pack", "paket");
  for (const k of ["m", "meter", "metre"]) m.set(k, "metre");
  m.set("kg", "kg");
  return m;
})();

/** Satış birimi metnin kodu ("pcs" → adet, "Çift" → cift); tanınmazsa null */
export function birimOku(s: string): SatisBirimi | null {
  return BIRIMLER.get(sadelestir(s)) ?? null;
}

/** Evet/hayır eşlemesi (sadeleşmiş): Yes/No, Y/N, True/False, Evet/Hayır, E/H, 1/0; Türkçe tablo programının DOĞRU/YANLIŞ metni */
const EVET_HAYIR: ReadonlyMap<string, boolean> = new Map([
  ["yes", true],
  ["y", true],
  ["true", true],
  ["evet", true],
  ["e", true],
  ["1", true],
  ["dogru", true],
  ["no", false],
  ["n", false],
  ["false", false],
  ["hayir", false],
  ["h", false],
  ["0", false],
  ["yanlis", false],
]);

/** Evet/hayır metni; tanınmazsa null */
export function evetHayirOku(s: string): boolean | null {
  return EVET_HAYIR.get(sadelestir(s)) ?? null;
}

/**
 * Bilimsel gösterim: tablo programının kısalttığı kod. Ondalık ayıracı nokta ya da virgül ("8.68E+12"; Türkçe ve Avrupa
 * yerel ayarlı tablo programının ";" CSV'sinde "8,68E+12"), üs işaretli ya da işaretsiz ("8.68E-3")
 */
const BILIMSEL = /^\d+([.,]\d+)?E[+-]?\d+$/i;
/** Sayı hücresindeki kodun üst sınırı (15 haneden sonra tablo programı sıfıra çevirir) */
export const SAYI_KOD_SINIRI = 1e15;

/** Kod bilimsel gösterimle mi kısaltılmış (boşluklar yok sayılır); dosyadan açılış sayımı da kullanır (KP-48c) */
export function bilimselGosterimMi(kod: string): boolean {
  return BILIMSEL.test(kod.replace(/\s+/g, ""));
}
const PANEL_NO_EN_COK = 2_147_483_647;

/** Dosyadaki barkodun satırı durdurmayan sorunları (`dosyaBarkoduSorunu`) */
export const BARKOD_SORUNLARI = ["barkod_saglama", "barkod_rakam_degil", "barkod_hane"] as const;
export type BarkodSorunu = (typeof BARKOD_SORUNLARI)[number];
/**
 * Sorunlu kodun satırda ne olacağı: yazılır, ürünün kayıtlı geçerli barkodunun yerine geçer, ürünün kayıtlı barkodu zaten bu ya
 * da satır uygulanmıyor (`param.sonuc`; yoksa yazılır)
 */
export type BarkodSonucu = "yazilir" | "degistirir" | "kayitli" | "uygulanmaz";

/** Paketin üstündeki barkod numarasının hane sayıları: EAN-8, UPC-A, EAN-13 ve koli kodu (ITF-14) */
const BARKOD_HANELERI: ReadonlySet<number> = new Set([8, 12, 13, 14]);

/**
 * Dosyadaki barkodun sorunu (satırı durdurmaz) ya da null: harf ya da işaret taşıyan kod (tedarikçinin iç kodu barkod sütununa
 * girmiş olabilir), barkod uzunluğunda olmayan sayı, sağlama hanesi tutmayan numara. Üçü de reddedilmez: okuyucular ve kasa her
 * kodu olduğu gibi okur (Code 128), mağazanın kendi bastığı etiket harfli ya da kısa olabilir. Koli kodunun (14 hane) sağlaması
 * da burada denetlenir: telefonun kamerası sağlaması tutmayanı okumaz. Uyarı dosyaya özeldir; ürün
 * formu yalnız sağlamayı söyler (katalog.ts `barkodUyarisi`)
 */
export function dosyaBarkoduSorunu(kod: string): { kod: BarkodSorunu; param?: Record<string, string | number> } | null {
  if (!/^\d+$/.test(kod)) return { kod: "barkod_rakam_degil" };
  if (!BARKOD_HANELERI.has(kod.length)) return { kod: "barkod_hane", param: { hane: kod.length } };
  // dil-sabit: sağlaması denetlenen kodun biçimi hep GS1 adıdır (EAN-13, UPC-A, EAN-8, ITF-14)
  if (kod.length === 14) return gs1Tutar(kod) ? null : { kod: "barkod_saglama", param: { bicim: "ITF-14" } };
  const b = barkodBicimi(kod);
  return b.saglama === false ? { kod: "barkod_saglama", param: { bicim: BARKOD_BICIMI_ADI[b.bicim] } } : null;
}

/**
 * Hücredeki kod kataloğun birebir kayıtlı kodu mu ("9E0001015": noktası atılmış stok kodu, panelin indirdiği dosyada böyle
 * durur). Barkod sayılmaz: kısaltılmış barkod ürünü tek başına bulur, yanlış ürüne yazılırdı
 */
function kayitliKod(alan: IceAlan | "nitelik", kod: string, ctx: HucreBaglami): boolean {
  if (alan === "sku") return !!ctx.kayitliKodlar?.sku.has(noktasizStokKodu(urunKoduYaz(kod) ?? ""));
  return alan === "grupKodu" && !!ctx.kayitliKodlar?.grupKodu.has(urunKoduYaz(kod) ?? "");
}

/**
 * Hücreyi alanına göre yorumlar. Boş hücre `bos` (değişmez); "-" temizlenebilir alanda `temizle`, öbüründe `temizlenemez`;
 * tarih, hata değeri, sonucu olmayan formül ve kesilmiş uzun metin her alanda hata; doğru/yanlış yalnız Satışta'da. Değer
 * ardından alanın katalog şemasıyla normalleşir (`URUN_ALANLARI`); şema hatası `sema`
 */
export function hucreOku(alan: IceAlan | "nitelik", h: HamHucre, ctx: HucreBaglami): HucreSonucu {
  if (h == null) return BOS;
  const tur: SutunTuru = alan === "nitelik" ? "metin" : SUTUN[alan].tur;
  const temizlenebilir = alan === "nitelik" || SUTUN[alan].temizlenebilir;
  let metin: string | null = null;
  let sayi: { n: number; g?: number } | null = null;
  if (typeof h === "string") {
    const t = h.trim();
    if (!t) return BOS;
    if (temizleMi(t)) return temizlenebilir ? TEMIZLE : hata("temizlenemez", { alan });
    metin = h;
  } else if ("d" in h) return hata("tarih_hucresi", { deger: h.d });
  else if ("e" in h) return hata("hata_hucresi", { deger: h.e });
  else if ("fy" in h) return hata("formul_sonucsuz");
  else if ("u" in h) return hata("hucre_cok_uzun");
  else if ("b" in h) {
    if (alan !== "aktif") return hata("dogru_yanlis_yeri");
    return alanSemasi(alan, h.b);
  } else sayi = h;

  let deger: unknown;
  if (tur === "metin") {
    deger = metin ?? String(sayi!.n);
    if (alan === "nitelik") {
      const v = metinYaz(deger as string);
      const e = niteliklerHatasi([{ name: "x", value: v }]);
      return e ? hata("sema", undefined, e) : { deger: v };
    }
  } else if (tur === "kod") {
    const kdvOrani = alan === "vergiKodu" && ctx.country !== undefined && !magazaVergisi(ctx.country).kodGider;
    let kod: string;
    if (sayi) {
      // Türkiye'nin KDV oranı: tablonun yüzde biçimli hücresi %20'yi 0,2 diye saklar (biçimi okunmaz); tabloda 0 ile 1
      // arasında oran yok, belirsizlik doğmaz
      if (kdvOrani && sayi.n > 0 && sayi.n < 1 && Math.abs(sayi.n * 100 - Math.round(sayi.n * 100)) < 1e-9) return kdvOraniOku(String(Math.round(sayi.n * 100)), ctx.country ?? null);
      if (!Number.isInteger(sayi.n) || sayi.n < 0 || sayi.n >= SAYI_KOD_SINIRI) return hata("sayi_kod");
      kod = sayi.g ? String(sayi.n).padStart(sayi.g, "0") : String(sayi.n);
      if ((alan === "barkod" || alan === "sku") && ctx.sayac) ctx.sayac.sayiKod++;
    } else {
      kod = metin!;
      if (bilimselGosterimMi(kod) && !kayitliKod(alan, kod, ctx)) return hata("bilimsel_gosterim", { deger: kod.trim() });
    }
    if (alan === "panelNo") {
      const t = kod.trim();
      if (!/^\d{1,10}$/.test(t) || Number(t) < 1 || Number(t) > PANEL_NO_EN_COK) return hata("panel_no_gecersiz");
      return { deger: Number(t) };
    }
    if (kdvOrani) return kdvOraniOku(kod, ctx.country ?? null);
    deger = kod;
    if (alan === "sku") {
      // Sondaki nokta kodun parçası değil (`noktasizStokKodu`): eşleme, dosya içi çift denetimi ve yeni ürün noktasız kodla
      const yazilan = urunKoduYaz(kod) ?? "";
      deger = noktasizStokKodu(yazilan);
      if (deger !== yazilan && ctx.sayac) ctx.sayac.noktali = (ctx.sayac.noktali ?? 0) + 1;
    }
  } else if (tur === "tutar") {
    const r = dosyaTutariOku(sayi ?? metin, ctx.currency);
    if ("hata" in r) return hata(r.hata, { deger: hucreMetni(sayi ?? metin) });
    deger = r.deger;
  } else if (tur === "birim") {
    const b = birimOku(metin ?? String(sayi!.n));
    if (!b) return hata("birim_gecersiz");
    deger = b;
  } else if (tur === "tamsayi") {
    // Yalnız rakam: "1.500" ya da "3,5" sessizce başka sayıya dönmez, alanın cümlesiyle reddedilir
    deger = sayi ? sayi.n : azEsigiOku(metin!);
  } else {
    const e = evetHayirOku(metin ?? String(sayi!.n));
    if (e === null) return hata("evet_hayir");
    deger = e;
  }
  return alanSemasi(alan as Exclude<IceAlan, "panelNo">, deger);
}

/**
 * Türkiye mağazasının vergi kodu hücresi: kod KDV oranının kendisidir (src/lib/perakende/vergi.ts). Ekranlardaki gibi
 * yazılan "%20" ya da "20%" 20 okunur, tablonun sıfır ondalığı ("20,00", "%20.00") da atılır; biçimi tutmayan değer
 * Kenya'nın kod örneğini değil ülkenin oranlarını söyler ("KDV oranı %20, %10, %1 ya da %0 olmalı"). Tabloda olmayan oran
 * (ör. 18) planın kuralında aynı cümleyle reddedilir
 */
function kdvOraniOku(kod: string, country: string | null): HucreSonucu {
  const oran = (kodYaz(kod) ?? "").replace(/^%|%$/g, "").replace(/^(\d+)[.,]0+$/, "$1");
  const r = oran ? alanSemasi("vergiKodu", oran) : null;
  return r && !("hata" in r) ? r : hata("sema", undefined, vergiKoduHatasi({ country }));
}

/** Değerin alan şemasıyla normalleşmiş hali ya da `sema` */
function alanSemasi(alan: Exclude<IceAlan, "panelNo">, deger: unknown): HucreSonucu {
  const r = URUN_ALANLARI[alan].safeParse(deger);
  return r.success ? { deger: r.data } : hata("sema", undefined, semaHatasi(r.error));
}

// ---------------------------------------------------------------- Satır

/** Okunan satır: dolu alanların değerleri (`null`: "-" ile temizlenecek), nitelikler ve hücre hataları */
export interface OkunanSatir {
  satir: number;
  alanlar: { [K in IceAlan]?: AlanDegerleri[K] | null };
  /** Dolu nitelik hücreleri; `deger` null ise nitelik kaldırılır */
  nitelikler: { ad: string; deger: string | null }[];
  /** Hücre hataları (en çok `ICE_SATIR_SORUN_EN_COK`); dökümde ardından ön geçişin uyarıları */
  sorunlar: IceSorun[];
  /** Yalnız yeni ürüne yazılan kategori (tedarikçi dökümü; güncellemede okunmaz) */
  yeniKategori?: string;
  /** Bu satırla birleşen öbür satırların numaraları (tedarikçi dökümü) */
  birlesen?: number[];
}

/**
 * Bir satırın hücrelerini yorumlar (`ham`: [satır no, hücreler], hücreler `sutunlar` sırasıyla). Boş hücre alanı değiştirmez;
 * hata satıra yazılır, satır başına en çok beş
 */
export function satirOku(ham: readonly [number, readonly HamHucre[]], sutunlar: readonly (SutunTanimi | null)[], ctx: HucreBaglami): OkunanSatir {
  const [satir, hucreler] = ham;
  const o: OkunanSatir = { satir, alanlar: {}, nitelikler: [], sorunlar: [] };
  const alanlar = o.alanlar as Record<string, unknown>;
  sutunlar.forEach((s, i) => {
    if (!s) return;
    const h = hucreler[i] ?? null;
    const r = hucreOku(s.alan, h, ctx);
    if ("bos" in r) return;
    if ("hata" in r) {
      if (o.sorunlar.length < ICE_SATIR_SORUN_EN_COK) {
        o.sorunlar.push(iceSorun(r.hata.kod, { satir, sutun: s.sutun, param: r.hata.param, deger: hucreMetni(h), metin: r.hata.metin }));
      }
      return;
    }
    const deger = "temizle" in r ? null : r.deger;
    if (s.alan === "nitelik") o.nitelikler.push({ ad: s.nitelik!, deger: deger as string | null });
    else alanlar[s.alan] = deger;
  });
  return o;
}

/**
 * Taslağın girdisinin okunan satırları (önizleme, yeniden önizleme ve uygulama aynı biçimde): her satır `satirOku`'dan geçer;
 * tedarikçi dökümünde satıra yeni ürünün kategorisi, ön geçişin uyarıları ve onunla birleşen satırlar eklenir. Dökümsüz girdide sonuç `satirOku`'nun
 * kendisidir
 */
export function girdiOku(girdi: IceGirdi, sutunlar: readonly (SutunTanimi | null)[], ctx: HucreBaglami): OkunanSatir[] {
  const kategori = new Map(girdi.yeniKategoriler ?? []);
  const birlesen = new Map(girdi.birlesenler ?? []);
  const uyari = new Map<number, IceSorun[]>();
  for (const u of girdi.uyarilar ?? []) if (u.satir != null) uyari.set(u.satir, [...(uyari.get(u.satir) ?? []), u]);
  return girdi.satirlar.map((r) => {
    const o = satirOku(r, sutunlar, ctx);
    const k = kategori.get(r[0]);
    if (k !== undefined) o.yeniKategori = k;
    const u = uyari.get(r[0]);
    if (u) o.sorunlar.push(...u);
    const b = birlesen.get(r[0]);
    if (b) o.birlesen = b;
    return o;
  });
}

// ---------------------------------------------------------------- Veri katmanının dönüş türleri

/** Sayılar: satır, yeni, güncellenecek, arşivden dönecek, değişmeyen, hatalı, uyarılı; alan ve uyarı kırılımları */
export interface IceSayilar {
  satir: number;
  yeni: number;
  guncel: number;
  arsivden: number;
  degismeyen: number;
  hatali: number;
  uyarili: number;
  /** Arşivde olmayan ve hiçbir satırın bağlanmadığı ürün (olduğu gibi kalır) */
  dosyadaOlmayan: number;
  /** "-" ile temizlenen alan sayısı (kaldırılan nitelik dahil) */
  temizlenen: number;
  /** Alan başına değişen ürün sayısı ("fiyat": 120) */
  alanlar: Partial<Record<string, number>>;
  /** Uyarı kodu başına satır sayısı */
  uyariKodlari: Partial<Record<string, number>>;
  /** Geri almanın sayıları (geri alınınca) */
  geri?: { geriDonen: number; arsivlenen: number; atlanan: number };
  /** Uygulamada bekleyen okutmaların sonucu (docs/MAGAZA-STOK.md › Bekleyen barkod); yoksa anahtar yok */
  eslesme?: EslesmeSonucu;
}

/** Satırın aktarmadaki sonucu: her satır tam birindedir (toplamları okunan satır sayısını verir) */
export type SatirDurumu = "yeni" | "degisen" | "arsivden" | "degismeyen" | "uygulanmayan";

/** Satırın işaretleri: sonuçtan bağımsız, bir satır birden çoğunu taşıyabilir (toplamları satır sayısını vermez) */
export const SATIR_ISARETLERI = ["tekrar", "barkod", "fiyatsiz", "kategorisiz"] as const;
export type SatirIsareti = (typeof SATIR_ISARETLERI)[number];

/** İşaretli satır (ekranda işaret başına ilk 50, raporda hepsi) */
export interface IsaretliSatir {
  satir: number;
  durum: SatirDurumu;
  isaretler: SatirIsareti[];
  ad: string | null;
  barkod: string | null;
  sku: string | null;
  /** İşaretlerin nedenleri (kategorisizin ayrı nedeni yok) */
  nedenler: IceSorun[];
}

/** Önizlemenin satır grupları: işaret sayıları ve satırları, işlem türü başına ilk satırlar, birleştirilen satır sayısı */
export interface IceGruplar {
  isaret: Record<SatirIsareti, number>;
  /** İşaret başına ilk 50 */
  isaretli: Record<SatirIsareti, IsaretliSatir[]>;
  /** İşlem türü başına ilk 50 */
  degisiklik: Record<DegisiklikSatiri["islem"], DegisiklikSatiri[]>;
  /** Dosyada okunup başka satırla birleşen satır (tedarikçi dökümü): okunan satırların dışında */
  birlesen: number;
}

/**
 * Raporun satır grupları; işaretleri tutmayan eski raporda null. Döküm birleştirmesi: birebir aynı satırlar ve daha eski
 * faturanın satırları (`birlesen`)
 */
export function gruplariKur(rapor: Pick<IceRapor, "isaretliler" | "birlesen" | "degisiklikler">, enCok: number): IceGruplar | null {
  if (!rapor.isaretliler) return null;
  const isaretlisi = (i: SatirIsareti) => rapor.isaretliler!.filter((s) => s.isaretler.includes(i));
  const islemi = (i: DegisiklikSatiri["islem"]) => rapor.degisiklikler.filter((d) => d.islem === i).slice(0, enCok);
  const hepsi = Object.fromEntries(SATIR_ISARETLERI.map((i) => [i, isaretlisi(i)])) as Record<SatirIsareti, IsaretliSatir[]>;
  return {
    isaret: Object.fromEntries(SATIR_ISARETLERI.map((i) => [i, hepsi[i].length])) as Record<SatirIsareti, number>,
    isaretli: Object.fromEntries(SATIR_ISARETLERI.map((i) => [i, hepsi[i].slice(0, enCok)])) as Record<SatirIsareti, IsaretliSatir[]>,
    degisiklik: { ekle: islemi("ekle"), guncelle: islemi("guncelle"), arsivden_al: islemi("arsivden_al") },
    birlesen: rapor.birlesen ?? 0,
  };
}

/** Girdinin ön geçişte birleşen satırları: birebir aynı olanlar ve yerine en yeni faturası alınanlar */
export function birlesenSatir(girdi: Pick<IceGirdi, "notlar" | "uyarilar">): number {
  const ayni = girdi.notlar.find((n) => n.kod === "dokum_yinelenen")?.param?.sayi;
  return (typeof ayni === "number" ? ayni : 0) + (girdi.uyarilar ?? []).filter((u) => u.kod === "dokum_eski_fatura").length;
}

/** Değişiklik satırı (ekranda ilk 50, raporda hepsi): ekle'de `alanlar` boş */
export interface DegisiklikSatiri {
  satir: number;
  islem: "ekle" | "guncelle" | "arsivden_al";
  urunId: number | null;
  ad: string;
  barkod: string | null;
  sku: string | null;
  alanlar: Record<string, [unknown, unknown]>;
  /** Ekranda adın yanında (yalnız ilk ICE_EKRAN_DEGISIKLIK satırda): ürünün aktarmadan sonraki fiyatı (kuruş) ve varyantı */
  urun?: { fiyat: number | null; nitelikler: UrunNiteligi[] };
}

/**
 * Aktarmanın fark raporu (önizlemede kurulur, uygulamada değişmez; 30 gün saklanır): okunan sayfa, tanınan sütunlar ve dosyadaki
 * başlıkları, dosya notları, bütün satır sorunları, hatalı satırların görünen hücreleri (yeniden yüklenebilir hata dosyası) ve
 * bütün değişiklik satırları
 */
export interface IceRapor {
  sayfa: string | null;
  sutunlar: string[];
  basliklar: string[];
  dosyaNotlari: IceSorun[];
  sorunlar: IceSorun[];
  hataliSatirlar: [number, string[]][];
  degisiklikler: DegisiklikSatiri[];
  /** İşaretli satırların hepsi; bu alandan önce yazılmış raporda yok */
  isaretliler?: IsaretliSatir[];
  /** Ön geçişte birleşen satır sayısı (`birlesenSatir`); sıfırsa yok */
  birlesen?: number;
}

/** Önizleme: dosya hatası ya da taslağın özeti */
export type IceOnizlemeSonucu =
  | { tur: "dosya_hatasi"; hatalar: IceSorun[] }
  | {
      tur: "onizleme";
      aktarmaId: number;
      planOzeti: string;
      dosyaAdi: string;
      bicim: "xlsx" | "csv";
      sayfa: string | null;
      sayilar: IceSayilar;
      dosyaNotlari: IceSorun[];
      /** İlk 100 */
      hatalar: IceSorun[];
      /** İlk 50 */
      uyarilar: IceSorun[];
      /** İlk 50 */
      degisiklikler: DegisiklikSatiri[];
      gruplar: IceGruplar | null;
      oncekiUygulama: { at: string; kisi: string } | null;
    };

export interface IceUygulama {
  aktarmaId: number;
  sayilar: IceSayilar;
  zatenUygulandi: boolean;
}

export type GeriAlmaNedeni = "degisti" | "cakisma" | "stok";

export interface GeriAlmaOnizleme {
  aktarmaId: number;
  planOzeti: string;
  geriDonen: number;
  arsivlenen: number;
  atlanan: { degisti: number; cakisma: number; stok: number };
  /** İlk 20 */
  atlananlar: { ad: string; neden: GeriAlmaNedeni }[];
}

export interface GeriAlmaSonucu {
  aktarmaId: number;
  geriDonen: number;
  arsivlenen: number;
  atlanan: number;
}

export type AktarmaDurumu = "taslak" | "uygulandi" | "geri_alindi";

export interface AktarmaOzeti {
  id: number;
  durum: AktarmaDurumu;
  dosyaAdi: string;
  bicim: string;
  kisi: string;
  at: string;
  sayilar: IceSayilar;
  geriAlinabilir: boolean;
  raporVar: boolean;
}

/**
 * Aktarmanın ayrıntısı (`?aktarma=<id>` sonucu yeniden açar): özet, taslakta plan özeti (uygulamak için), raporun ekranda
 * görünen parçaları ve geri alan
 */
export interface AktarmaDetayi extends AktarmaOzeti {
  /** Yalnız taslakta */
  planOzeti: string | null;
  sayfa: string | null;
  dosyaNotlari: IceSorun[];
  /** İlk 100 */
  hatalar: IceSorun[];
  /** İlk 50 */
  uyarilar: IceSorun[];
  /** İlk 50 */
  degisiklikler: DegisiklikSatiri[];
  /** Satır grupları; raporu silinmiş ya da eski biçimli aktarmada null */
  gruplar: IceGruplar | null;
  oncekiUygulama: { at: string; kisi: string } | null;
  geriAlan: { at: string; kisi: string } | null;
}
