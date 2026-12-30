/**
 * Perakende kataloğunun saf kuralları (KP-20; docs/PERAKENDE-KATALOG.md): normalleştirme, barkodun sağlama hanesi, kategori
 * yolunun ayrıştırılması ve yazılması, fiyat ve vergi kodu kuralları, girdinin Zod şeması. Veritabanına ve Next'e bağlı
 * değil: sunucu (src/server/perakende/katalog.ts), ileride ekran (KP-23) ve içe aktarma (KP-21) aynı kuralı kullanır.
 *
 * Alanların anlamı kasanın mağaza ürün alanlarıyla hizalıdır (AsilPOS deposu `shared/urun-alanlari.ts`, docs/03-ENTEGRASYON.md
 * §4j): kod sınırları, nitelik sınırları, satış birimi kodları, barkodun ve kodların saklanan hali aynı. KP-22 kalemi kasaya
 * bu değerlerle gönderir; kasa kendi denetimini yeniden yapar.
 */

import { z } from "zod";

import { gs1SaglamaHanesi, gs1Tutar, upcEGenislet } from "@/lib/gs1";
import { ulkeOf } from "@/lib/sube-tipi";

import { AZ_ESIGI_HATASI, URUN_AZ_ESIGI_EN_AZ, URUN_AZ_ESIGI_EN_COK } from "./az-kalan";
import { magazaHata } from "./hata-metin";
import { gecerliKdvKodu, KRA_ALANLARI, kdvKodlariMetni, kdvKoduGecerli, kraAlanlariVar, magazaVergisi, type KraAlani } from "./vergi";

// ---------------------------------------------------------------- Sınırlar (kasayla aynı)

/** Barkod, stok kodu (SKU) ve grup kodunun en uzun hali (kasada `URUN_KODU_EN_COK`) */
export const URUN_KODU_EN_COK = 40;
/** Bir üründe en çok nitelik çifti */
export const NITELIK_EN_COK = 8;
/** Nitelik adının en uzun hali ("Colour", "Size") */
export const NITELIK_ADI_EN_COK = 30;
/** Nitelik değerinin en uzun hali ("Beige", "200x220") */
export const NITELIK_DEGERI_EN_COK = 60;
/** Ürün adının en uzun hali */
export const URUN_ADI_EN_COK = 200;
/** Kategori yolunda en çok seviye (mağazanın ağacı 3–4 seviyeli) ve bir seviyenin en uzun hali */
export const KATEGORI_SEVIYE_EN_COK = 6;
export const KATEGORI_SEVIYE_UZUNLUGU = 80;
/** Kategori yolunun seviyeleri arasındaki ayraç: "Bedroom > Bed Linen > Duvet Covers" */
export const KATEGORI_AYRACI = " > ";
/** Tutar sütunlarının üst sınırı (Postgres integer): alt birimde, 21 milyon ana birimin biraz üstü */
export const TUTAR_EN_COK = 2_147_483_647;
/**
 * Para biriminin alt birimi: saklanan her tutar ana birimin yüzde biridir (ISO 4217'de TRY ve KES iki ondalıklı; kasada da
 * böyle). Ondalıksız gösterilen para biriminde (KES, profilin `kesir`'i 0) satış ve liste fiyatı tam ana birim olmalıdır
 * (kasanın `tam_birim` kuralı): 1.990 KES = 199000
 */
export const ALT_BIRIM = 100;

/**
 * Satış birimi kodları (kasada `SATIS_BIRIMLERI`; kod KARARLIDIR, eTIMS dalgası KRA'nın miktar birimi kodlarına buradan
 * eşler): yeni birim sona eklenir, var olan kod değişmez ve silinmez. Veritabanında kısıt yok: yeni birim göç istemez
 */
export const SATIS_BIRIMLERI = ["adet", "cift", "takim", "paket", "metre", "kg"] as const;
export type SatisBirimi = (typeof SATIS_BIRIMLERI)[number];
export const VARSAYILAN_SATIS_BIRIMI: SatisBirimi = "adet";

export const SATIS_BIRIMI_ADLARI: Readonly<Record<SatisBirimi, { tr: string; en: string }>> = {
  adet: { tr: "Adet", en: "Piece" },
  cift: { tr: "Çift", en: "Pair" },
  takim: { tr: "Takım", en: "Set" },
  paket: { tr: "Paket", en: "Pack" },
  metre: { tr: "Metre", en: "Metre" },
  kg: { tr: "Kilogram", en: "Kilogram" },
};

export function satisBirimiMi(x: unknown): x is SatisBirimi {
  return typeof x === "string" && (SATIS_BIRIMLERI as readonly string[]).includes(x);
}

/** Vergi kodunun biçimi (kasanın profilindeki gibi: "B", "C", "A"); şubenin ülkesinin kodlarından biri olmalı */
export const VERGI_KODU_BICIMI = /^[A-Z0-9]{1,4}$/;
/** Menşe ülke: ISO 3166-1 alfa-2, büyük harf ("TR", "CN") */
export const MENSE_ULKE_BICIMI = /^[A-Z]{2}$/;
/** KRA ambalaj ve miktar birimi kodu: KRA'nın kod listesi gelene dek yalnız biçim (eTIMS dalgası listeyi bağlar) */
export const KRA_BIRIM_BICIMI = /^[A-Z0-9]{1,5}$/;
/** KRA ürün sınıflandırma kodu (biçim; liste eTIMS dalgasında) */
export const SINIFLANDIRMA_KODU_BICIMI = /^[0-9A-Z]{1,20}$/;

// ---------------------------------------------------------------- Normalleştirme (kasayla aynı)

/**
 * Barkodun saklanan hali: bütün boşluklar atılır, harfler büyür (elle yazılan "6 001234 567890" ve Caps Lock açıkken harfleri
 * ters gönderen okuyucu aynı barkodu bulsun). Boş metin null. Kasada `barkodYaz`
 */
export function barkodYaz(s: string | null | undefined): string | null {
  return (s ?? "").replace(/\s+/g, "").toUpperCase() || null;
}

/**
 * Stok kodu ve grup kodunun saklanan hali: baştaki ve sondaki boşluk atılır, iç boşluklar teke iner, harfler büyür:
 * 'nv-bej-200' ve 'NV-BEJ-200 ' aynı kod. Boş metin null. Kasada `urunKoduYaz`
 */
export function urunKoduYaz(s: string | null | undefined): string | null {
  return (s ?? "").trim().replace(/\s+/g, " ").toUpperCase() || null;
}

/**
 * Stok kodunun sondaki noktasız yazımı ("NV-BEJ-200." → "NV-BEJ-200"). Tedarikçi stok kodunu madde kodu, renk kodu ve
 * bedenden birleştirir; bedensiz üründe beden "." olduğundan kod nokta ile biter: nokta kodun parçası değildir. Yalnız sondaki
 * nokta ve boşluk atılır; iç nokta ve öbür noktalama kalır, yalnız noktadan oluşan kod olduğu gibi döner. Arama, okutma, sayım
 * dosyası ve içe aktarma iki yazımı aynı kod sayar; içe aktarma yeni ürünü bu haliyle yazar
 */
export function noktasizStokKodu(sku: string): string {
  return sku.replace(/[\s.]+$/, "") || sku;
}

/** Stok kodunun ekrandaki yazımı (`noktasizStokKodu`). Saklanan kod, form, indirilen dosya ve kasaya giden değer aynen kalır */
export function skuGosterimi(sku: string): string {
  return noktasizStokKodu(sku);
}

/** Serbest metnin saklanan hali (ad, nitelik): baştaki ve sondaki boşluk atılır, iç boşluklar teke iner (NFC) */
export function metinYaz(s: string | null | undefined): string {
  return (s ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
}

/**
 * Görünmeyen karakterler: denetim (Unicode Cc: NUL, sekme dışı denetimler), biçim karakterleri (Cf: sıfır genişlikli boşluk,
 * yumuşak tire, yön işaretleri), göz ardı edilebilir karakterler (varyasyon seçici, Hangul dolgu harfi, CGJ), eşi olmayan
 * vekil karakter (Cs) ve braille boşluğu. Tablodan ya da web sayfasından kopyalanan metinde olur; koda karışırsa aynı görünen iki
 * barkod ya da stok kodu ayrı sayılırdı, veritabanı da NUL'u almaz
 */
const GORUNMEZ = /[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/u;
/**
 * Kodda birleştirici işaret (Mn, Mc, Me: "0" + U+0301): harfin üstüne biner, ayrı karakter görünmez. Klavyeyle yazılan Türkçe
 * harf (Ç, Ş, İ) tek karakterdir, buna takılmaz; ayrık yazılmış hali (C + U+0327) yeniden yazılınca geçer
 */
const BIRLESTIRICI = /\p{M}/u;
/**
 * Serbest metinde (ad, nitelik, kategori) reddedilen: denetim karakteri (Cc, NUL gibi) ve eşi olmayan vekil karakter (Cs;
 * jsonb sütunu almaz, metin sütunu sessizce bozar). Cf ve varyasyon seçici emojinin parçasıdır, serbesttir
 */
const DENETIM = /[\p{Cc}\p{Cs}]/u;
/**
 * Tam genişlikli ve yarım genişlikli biçimler (U+FF00–U+FFEF: "８６８", "ＭＣ"), Latin olmayan rakamlar ("٨٦٨") ve Latin
 * olmayan harfler (Kiril "О", Yunan "Ο": Latin "O" ile aynı görünür)
 */
const LATIN_DISI = /[\uFF00-\uFFEF]|(?![0-9])\p{Nd}|(?!\p{Script=Latin})\p{L}/u;
/** Barkodun karakterleri: yazdırılabilir ASCII (Code 128 ve EAN yalnız bunları taşır; okuyucu başka karakter göndermez) */
const BARKOD_KARAKTERI = /^[\x21-\x7E]*$/;

/** Kural cümlesinin öznesi olan kod */
export type KodTuru = keyof typeof magazaHata.tr.katalog.kodUzun;

/**
 * Barkodun, stok kodunun ve grup kodunun karakter hatası ya da null: görünmeyen karakter, birleştirici işaret, tam genişlikli
 * ya da Latin olmayan harf ve rakam; barkodda (`yalnizAscii`) ayrıca ASCII dışı karakter (Türkçe harf, simge). Saklanan hal
 * kasanınkiyle aynı kalır (kasanın `barkodYaz`'ı ve `urunKoduYaz`'ı bunları ayıklamaz): panel bu değerleri reddeder, kasaya hiç
 * gitmez
 */
export function kodKarakterHatasi(v: string | null | undefined, kod: KodTuru, yalnizAscii = false): string | null {
  if (!v) return null;
  if (GORUNMEZ.test(v) || BIRLESTIRICI.test(v)) return magazaHata.tr.katalog.kodGorunmez[kod];
  if (LATIN_DISI.test(v)) return magazaHata.tr.katalog.kodLatinDisi[kod];
  if (yalnizAscii && !BARKOD_KARAKTERI.test(v)) return magazaHata.tr.katalog.kodOkutulamaz[kod];
  return null;
}

/** Serbest metinde (ad, nitelik, kategori) denetim karakteri var mı (NUL gibi; veritabanı almaz) */
export function denetimKarakteriVar(v: string | null | undefined): boolean {
  return !!v && DENETIM.test(v);
}

/**
 * Aranan ya da okutulan metin: görünmeyen karakterler (Cc, Cf) atılır, boşluklar düzelir. Kopyalanan barkod da bulunur,
 * veritabanına NUL gitmez
 */
export function aramaMetni(s: string | null | undefined): string {
  return metinYaz((s ?? "").replace(new RegExp(GORUNMEZ.source, "gu"), ""));
}

/** Büyük harfli kodun saklanan hali (vergi kodu, ülke, KRA kodları): boşluklar atılır, büyük harf; boş metin null */
export function kodYaz(s: string | null | undefined): string | null {
  return (s ?? "").replace(/\s+/g, "").toUpperCase() || null;
}

/**
 * Nitelik adının karşılaştırma anahtarı (kasada `nitelikAnahtari`): büyük / küçük harf ayrımı yok, dilden bağımsız; Türkçe
 * kuralıyla küçültülür, ardından ı da i sayılır ('Size' / 'SIZE', 'İpek' / 'ipek' aynı ad)
 */
export function nitelikAnahtari(ad: string): string {
  return ad.trim().normalize("NFC").toLocaleLowerCase("tr-TR").replace(/ı/g, "i");
}

/** Ad ve değer çifti: `{ name: "Colour", value: "Beige" }` (renk ve ebat burada durur) */
export interface UrunNiteligi {
  name: string;
  value: string;
}

/** Nitelik listesinin hatası (yazım sınırları; kasanın `niteliklerGecerli`'siyle aynı kural) ya da null */
export function niteliklerHatasi(liste: readonly UrunNiteligi[]): string | null {
  if (liste.length > NITELIK_EN_COK) return magazaHata.tr.katalog.nitelik.cok(NITELIK_EN_COK);
  const adlar = new Set<string>();
  for (const n of liste) {
    if (denetimKarakteriVar(n.name) || denetimKarakteriVar(n.value)) return magazaHata.tr.katalog.nitelik.karakter;
    if (!n.name) return magazaHata.tr.katalog.nitelik.adOrnekli;
    if (!n.value) return magazaHata.tr.katalog.nitelik.degerAdli(n.name);
    if (n.name.length > NITELIK_ADI_EN_COK) return magazaHata.tr.katalog.nitelik.adUzun(NITELIK_ADI_EN_COK);
    if (n.value.length > NITELIK_DEGERI_EN_COK) return magazaHata.tr.katalog.nitelik.degerUzun(NITELIK_DEGERI_EN_COK);
    const k = nitelikAnahtari(n.name);
    if (adlar.has(k)) return magazaHata.tr.katalog.nitelik.ikiKez(n.name);
    adlar.add(k);
  }
  return null;
}

/** Listede ikincil satır: değerler "Beige · 200x220" */
export function niteliklerOzeti(n: readonly UrunNiteligi[] | null | undefined): string {
  return (n ?? []).map((x) => x.value).join(" · ");
}

// ---------------------------------------------------------------- Barkod sağlama hanesi

/**
 * GS1 sağlama hanesi ve UPC-E genişletmesi tek kopya: src/lib/gs1.ts (okuyucu katmanının biçim tanıması da oradan alır;
 * katalog okuyucu katmanını içe aktarmaz: tests/barkod-kapsam.test.ts). Burada yalnız yeniden verilir: katalog, içe aktarma
 * kitabı ve testler bu modülden alır
 */
export { gs1SaglamaHanesi, gs1Tutar };

/** Barkodun tanınan biçimi: 13 hane EAN-13, 12 hane UPC-A, 8 hane EAN-8 (ya da UPC-E); öbürü "diger" (Code 128, iç kod) */
export type BarkodBicimi = "ean_13" | "upc_a" | "ean_8" | "diger";

export const BARKOD_BICIMI_ADI: Readonly<Record<BarkodBicimi, string>> = { ean_13: "EAN-13", upc_a: "UPC-A", ean_8: "EAN-8", diger: "diğer" };

/** Saklanan barkodun biçimi ve sağlaması (sayısal 8, 12, 13 hanede denetlenir; öbüründe `saglama: null`) */
export function barkodBicimi(kod: string): { bicim: BarkodBicimi; saglama: boolean | null } {
  if (!/^\d+$/.test(kod)) return { bicim: "diger", saglama: null };
  if (kod.length === 13) return { bicim: "ean_13", saglama: gs1Tutar(kod) };
  if (kod.length === 12) return { bicim: "upc_a", saglama: gs1Tutar(kod) };
  if (kod.length === 8) {
    const upcA = upcEGenislet(kod);
    return { bicim: "ean_8", saglama: gs1Tutar(kod) || (upcA !== null && gs1Tutar(upcA)) };
  }
  return { bicim: "diger", saglama: null };
}

/**
 * Barkodun uyarısı (reddedilmez; plan KP-21: "EAN-13 ise sağlama, başka biçim uyarıyla kabul"): sağlaması tutmayan sayısal
 * 8, 12 ya da 13 haneli kod yanlış yazılmış olabilir. Öbür biçimler (mağazanın kendi kodu, Code 128) uyarısız
 */
export function barkodUyarisi(kod: string | null | undefined): string | null {
  if (!kod) return null;
  const b = barkodBicimi(kod);
  if (b.saglama !== false) return null;
  return magazaHata.tr.katalog.barkodUyarisi(kod, BARKOD_BICIMI_ADI[b.bicim]);
}

// ---------------------------------------------------------------- Kategori yolu

/**
 * Kategori yolunu seviyelere ayırır: ">" ile bölünür, her seviyenin boşlukları düzelir. Boş metin boş dizi; boş seviye
 * ("Bedroom > > Sheets") metin olarak kalır ve `kategoriYoluHatasi` onu reddeder
 */
export function kategoriYoluCoz(yol: string | readonly string[] | null | undefined): string[] {
  if (yol == null) return [];
  const parcalar = typeof yol === "string" ? (yol.trim() ? yol.split(">") : []) : [...yol];
  return parcalar.map((p) => metinYaz(p));
}

/** Seviyelerin hatası ya da null: en çok 6 seviye, seviye boş olamaz, en çok 80 karakter, ">" içeremez */
export function kategoriYoluHatasi(seviyeler: readonly string[]): string | null {
  if (seviyeler.length > KATEGORI_SEVIYE_EN_COK) return magazaHata.tr.katalog.kategori.cok(KATEGORI_SEVIYE_EN_COK);
  for (const s of seviyeler) {
    if (!s) return magazaHata.tr.katalog.kategori.bos;
    if (denetimKarakteriVar(s)) return magazaHata.tr.katalog.kategori.karakter;
    if (s.includes(">")) return magazaHata.tr.katalog.kategori.ayirac;
    if (s.length > KATEGORI_SEVIYE_UZUNLUGU) return magazaHata.tr.katalog.kategori.uzun(KATEGORI_SEVIYE_UZUNLUGU);
  }
  return null;
}

/** Seviyelerin saklanan hali ("Bedroom > Bed Linen"); boş dizi null */
export function kategoriYoluYaz(seviyeler: readonly string[]): string | null {
  return seviyeler.length ? seviyeler.join(KATEGORI_AYRACI) : null;
}

/** Yol öneki tutuyor mu: yolun kendisi ya da altındaki bir seviye ("Bedroom", "Bedroom > Sheets"; "Bedrooms" değil) */
export function kategoriOnekiTutar(yol: string | null | undefined, onek: string): boolean {
  if (!yol) return false;
  return yol === onek || yol.startsWith(`${onek}${KATEGORI_AYRACI}`);
}

/**
 * Mağazanın kategorilerinin yazımı: aynı kategori iki yazımla açılmasın ("Bedroom" ve "bedroom" kasada iki ayrı grup olurdu).
 * Yazılan yol seviye seviye mevcut yollarla karşılaştırılır; boşluk ve büyük-küçük harf ayırmaz (Türkiye'deki mağazada Türkçe
 * harf kuralıyla), var olan seviyenin yazımı alınır. Aynı seviye eskiden iki yazımla kayıtlıysa yazılanla birebir aynı olan, o
 * da yoksa ürünü çok olan alınır; kayıtlı çift kategoriler birleştirilmez
 */
export class KategoriYazimi {
  readonly #kok: KategoriYazimDugumu = { n: 0, alt: new Map() };
  readonly #yerel: string;

  constructor(yollar: readonly { yol: string | null; n?: number }[], country: string | null | undefined) {
    this.#yerel = ulkeOf(country).yerel;
    for (const x of yollar) this.ekle(x.yol, x.n);
  }

  ekle(yol: string | null, n = 1): void {
    let d = this.#kok;
    for (const ad of kategoriYoluCoz(yol)) {
      const anahtar = this.#anahtar(ad);
      const yazimlar = d.alt.get(anahtar) ?? new Map<string, KategoriYazimDugumu>();
      d.alt.set(anahtar, yazimlar);
      const alt = yazimlar.get(ad) ?? { n: 0, alt: new Map() };
      alt.n += n;
      yazimlar.set(ad, alt);
      d = alt;
    }
  }

  /** Yolun saklanacak yazımı; mağazada karşılığı olmayan seviye yazıldığı gibi */
  uydur(yol: string | null): string | null {
    let d: KategoriYazimDugumu | undefined = this.#kok;
    const seviyeler = kategoriYoluCoz(yol).map((ad) => {
      const yazimlar: Map<string, KategoriYazimDugumu> | undefined = d?.alt.get(this.#anahtar(ad));
      const kayitli = !yazimlar || yazimlar.has(ad) ? ad : [...yazimlar].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))[0][0];
      d = yazimlar?.get(kayitli);
      return kayitli;
    });
    return kategoriYoluYaz(seviyeler);
  }

  #anahtar(ad: string): string {
    return ad.normalize("NFC").toLocaleLowerCase(this.#yerel);
  }
}

interface KategoriYazimDugumu {
  /** Bu yazımdaki ürün sayısı (altıyla) */
  n: number;
  /** Harf ayırmayan ad → yazımlar */
  alt: Map<string, Map<string, KategoriYazimDugumu>>;
}

/** LIKE kalıbında özel karakterlerin kaçışı (\ % _); kalıp `escape '\'` ile kullanılır */
export function likeKacis(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// ---------------------------------------------------------------- Ürünün bütün kuralları

/** Ürünün şubeye bağlı kurallarının girdisi (alanlar normalleştirilmiş, saklanacak haliyle) */
export interface UrunKuralGirdisi {
  fiyat: number;
  listeFiyati: number | null;
  vergiKodu: string | null;
}

/** Ürün kurallarının şubeden okuduğu: ülke, para birimi ve mağazanın seçtiği varsayılan KDV kodu (şube ayarı `magaza.kdv`) */
export interface UrunKuralSubesi {
  country: string | null;
  currency?: string | null;
  /** Mağazanın varsayılan KDV kodu; seçilmemişse null ya da yok (yalnız hata metninde: "boşsa şubenin varsayılanı …") */
  vergiVarsayilani?: string | null;
}

/**
 * Ürünün alanlar arası ve şubeye bağlı kurallarının ilk hatası ya da null: liste fiyatı satış fiyatından küçük olamaz
 * (eşitse ya da boşsa indirim yok); ondalıksız para biriminde (KES) fiyatlar tam ana birim; vergi kodu şubenin ülkesinin
 * KDV tablosundan biri (src/lib/perakende/vergi.ts: Türkiye'de oranın kendisi "20", "10", "1", "0"; Kenya'da B, C, A)
 */
export function urunKuraliHatasi(u: UrunKuralGirdisi, sube: UrunKuralSubesi): string | null {
  const ulke = ulkeOf(sube.country);
  if (u.listeFiyati != null && u.listeFiyati < u.fiyat) return magazaHata.tr.katalog.listeKucuk;
  if (ulke.kesir === 0) {
    if (u.fiyat % ALT_BIRIM !== 0) return magazaHata.tr.katalog.tutar.fiyat.kurussuz(ulke.paraBirimi);
    if (u.listeFiyati != null && u.listeFiyati % ALT_BIRIM !== 0) return magazaHata.tr.katalog.tutar.liste.kurussuz(ulke.paraBirimi);
  }
  if (u.vergiKodu != null && !kdvKoduGecerli(u.vergiKodu, sube.country)) return vergiKoduHatasi(sube);
  return null;
}

/**
 * Tabloda olmayan vergi kodunun hatası. Kodlu vergili ülkede (Kenya) kodlar ve boş bırakılınca geçen kod ("Vergi kodu B,
 * C, A kodlarından biri olmalı (boşsa şubenin varsayılanı B)"); Türkiye'de oranlar ("KDV oranı %20, %10, %1 ya da %0
 * olmalı")
 */
export function vergiKoduHatasi(sube: UrunKuralSubesi): string {
  const v = magazaVergisi(sube.country);
  if (!v.kodGider) return magazaHata.tr.katalog.kdvOrani(kdvKodlariMetni(sube.country));
  return magazaHata.tr.katalog.vergiKodu(v.oranlar.map((o) => o.kod).join(", "), String(gecerliKdvKodu(null, sube.country, sube.vergiVarsayilani)));
}

/** Türkiye mağazasında ürüne yeni KRA değeri yazılmak istenince (ürün formu, elle gönderilen istek) */
export const KRA_YALNIZ_KENYA = magazaHata.tr.katalog.kraYalnizKenya;

/**
 * KRA alanlarının yazım kuralı (sahibin kararı, 15 Aralık 2026; src/lib/perakende/vergi.ts kraAlanlariVar): KRA alanı olmayan
 * ülkede (Türkiye) yazılacak alanlardan biri null olmayan bir KRA değeri taşıyorsa ret cümlesi, yoksa null. Girdi yalnız YENİ
 * yazımdır: yeni ürünün alanları ya da düzenlemenin DEĞİŞEN alanları (birleşmiş satır değil). Böylece kayıtlı KRA değeri
 * taşıyan eski Türkiye ürünü kaydedilebilir kalır, null'a çekmek (temizlemek) serbesttir, gönderilmeyen alan yerinde kalır
 */
export function kraAlanHatasi(yazilacak: Partial<Record<KraAlani, unknown>>, country: string | null | undefined): string | null {
  if (kraAlanlariVar(country)) return null;
  return KRA_ALANLARI.some((a) => yazilacak[a] != null) ? KRA_YALNIZ_KENYA : null;
}

/**
 * Ürünün geçerli vergi kodu: kendi kodu; boşsa mağazanın geçerli varsayılanı (`subeVarsayilani`); o da yoksa ülkenin
 * varsayılanı (Kenya B; Türkiye'de yok: null). Kural src/lib/perakende/vergi.ts › gecerliKdvKodu
 */
export function gecerliVergiKodu(kod: string | null, ulke: string | null, subeVarsayilani: string | null = null): string | null {
  return gecerliKdvKodu(kod, ulke, subeVarsayilani);
}

// ---------------------------------------------------------------- Girdi şeması

/** Boş metni ve null'u null'a, metni `yaz` ile normalleştiren alan */
const kodAlani = (yaz: (s: string) => string | null) => z.string({ message: magazaHata.tr.katalog.bilgiGecersiz }).nullable().transform((v) => (v == null ? null : yaz(v)));

/** Barkodun, stok kodunun ve grup kodunun sınırı (normalleştirilmiş halde): uzunluk ve karakter (`kodKarakterHatasi`) */
const kodSiniri = (kod: KodTuru, yalnizAscii = false) =>
  z.union([z.string(), z.null()]).superRefine((v, ctx) => {
    if (v == null) return;
    if (v.length > URUN_KODU_EN_COK) ctx.addIssue({ code: "custom", message: magazaHata.tr.katalog.kodUzun[kod](URUN_KODU_EN_COK) });
    else {
      const hata = kodKarakterHatasi(v, kod, yalnizAscii);
      if (hata) ctx.addIssue({ code: "custom", message: hata });
    }
  });

const tutar = (alan: keyof typeof magazaHata.tr.katalog.tutar) =>
  z
    .number({ message: magazaHata.tr.katalog.tutar[alan].sayi })
    .int({ message: magazaHata.tr.katalog.tutar[alan].tam })
    .min(0, { message: magazaHata.tr.katalog.tutar[alan].eksi })
    .max(TUTAR_EN_COK, { message: magazaHata.tr.katalog.tutar[alan].buyuk });

/**
 * Alan şemaları (varsayılansız). Oluşturma şeması zorunlu alanları ve varsayılanları ekler; düzenleme şeması her alanı
 * isteğe bağlı yapar (gönderilmeyen alan değişmez). `.partial()` kullanılmaz: Zod 4'te varsayılanları uygular ve
 * gönderilmeyen alan varsayılanla ezilirdi (bu şemalarda varsayılan yok, kural yine de açıkça yazılır)
 */
export const URUN_ALANLARI = {
  ad: z
    .string({ message: magazaHata.tr.katalog.ad })
    .transform(metinYaz)
    .pipe(
      z
        .string()
        .min(1, { message: magazaHata.tr.katalog.ad })
        .max(URUN_ADI_EN_COK, { message: magazaHata.tr.katalog.adUzun(URUN_ADI_EN_COK) })
        .refine((v) => !denetimKarakteriVar(v), { message: magazaHata.tr.katalog.adKarakter }),
    ),
  barkod: kodAlani(barkodYaz).pipe(kodSiniri("barkod", true)),
  sku: kodAlani(urunKoduYaz).pipe(kodSiniri("sku")),
  grupKodu: kodAlani(urunKoduYaz).pipe(kodSiniri("grup")),
  nitelikler: z
    .union([z.array(z.object({ name: z.string({ message: magazaHata.tr.katalog.nitelik.ad }), value: z.string({ message: magazaHata.tr.katalog.nitelik.deger }) }).strict()), z.null()], {
      message: magazaHata.tr.katalog.nitelik.liste,
    })
    .transform((v) => (v ?? []).map((n) => ({ name: metinYaz(n.name), value: metinYaz(n.value) })))
    .superRefine((v, ctx) => {
      const hata = niteliklerHatasi(v);
      if (hata) ctx.addIssue({ code: "custom", message: hata });
    }),
  kategoriYolu: z
    .union([z.string(), z.array(z.string()), z.null()], { message: magazaHata.tr.katalog.kategori.metin })
    .transform((v) => kategoriYoluCoz(v))
    .superRefine((v, ctx) => {
      const hata = kategoriYoluHatasi(v);
      if (hata) ctx.addIssue({ code: "custom", message: hata });
    })
    .transform((v) => kategoriYoluYaz(v)),
  satisBirimi: z.enum(SATIS_BIRIMLERI, { message: magazaHata.tr.katalog.satisBirimi(SATIS_BIRIMLERI.join(", ")) }),
  fiyat: tutar("fiyat"),
  listeFiyati: tutar("liste").nullable(),
  vergiKodu: kodAlani(kodYaz).refine((v) => v == null || VERGI_KODU_BICIMI.test(v), { message: magazaHata.tr.katalog.vergiKoduBicimi }),
  alisMaliyeti: tutar("maliyet").nullable(),
  azEsigi: z.union(
    [
      z
        .number({ message: AZ_ESIGI_HATASI })
        .int({ message: AZ_ESIGI_HATASI })
        .min(URUN_AZ_ESIGI_EN_AZ, { message: AZ_ESIGI_HATASI })
        .max(URUN_AZ_ESIGI_EN_COK, { message: AZ_ESIGI_HATASI }),
      z.null(),
    ],
    { message: AZ_ESIGI_HATASI },
  ),
  menseUlke: kodAlani(kodYaz).refine((v) => v == null || MENSE_ULKE_BICIMI.test(v), { message: magazaHata.tr.katalog.menseUlke }),
  ambalajBirimi: kodAlani(kodYaz).refine((v) => v == null || KRA_BIRIM_BICIMI.test(v), { message: magazaHata.tr.katalog.ambalajBirimi }),
  miktarBirimi: kodAlani(kodYaz).refine((v) => v == null || KRA_BIRIM_BICIMI.test(v), { message: magazaHata.tr.katalog.miktarBirimi }),
  siniflandirmaKodu: kodAlani(kodYaz).refine((v) => v == null || SINIFLANDIRMA_KODU_BICIMI.test(v), {
    message: magazaHata.tr.katalog.siniflandirma,
  }),
  aktif: z.boolean({ message: magazaHata.tr.katalog.satisDurumu }),
} as const;

type Alanlar = typeof URUN_ALANLARI;

/** Yeni ürünün girdisi: ad ve fiyat zorunlu; öbürü boş, satış birimi adet, ürün satışta */
export const urunOlusturmaSemasi = z
  .object({
    ad: URUN_ALANLARI.ad,
    fiyat: URUN_ALANLARI.fiyat,
    barkod: URUN_ALANLARI.barkod.optional(),
    sku: URUN_ALANLARI.sku.optional(),
    grupKodu: URUN_ALANLARI.grupKodu.optional(),
    nitelikler: URUN_ALANLARI.nitelikler.optional(),
    kategoriYolu: URUN_ALANLARI.kategoriYolu.optional(),
    satisBirimi: URUN_ALANLARI.satisBirimi.optional(),
    listeFiyati: URUN_ALANLARI.listeFiyati.optional(),
    vergiKodu: URUN_ALANLARI.vergiKodu.optional(),
    alisMaliyeti: URUN_ALANLARI.alisMaliyeti.optional(),
    azEsigi: URUN_ALANLARI.azEsigi.optional(),
    menseUlke: URUN_ALANLARI.menseUlke.optional(),
    ambalajBirimi: URUN_ALANLARI.ambalajBirimi.optional(),
    miktarBirimi: URUN_ALANLARI.miktarBirimi.optional(),
    siniflandirmaKodu: URUN_ALANLARI.siniflandirmaKodu.optional(),
    aktif: URUN_ALANLARI.aktif.optional(),
  }, { message: magazaHata.tr.katalog.bilgiGecersiz })
  .strict();

/** Düzenleme (yama): yalnız gönderilen alanlar; boş yama geçersiz */
export const urunDuzenlemeSemasi = z
  .object(Object.fromEntries(Object.entries(URUN_ALANLARI).map(([k, v]) => [k, v.optional()])) as { [K in keyof Alanlar]: z.ZodOptional<Alanlar[K]> }, { message: magazaHata.tr.katalog.bilgiGecersiz })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: magazaHata.tr.katalog.degisiklikYok });

export type UrunOlusturmaGirdisi = z.input<typeof urunOlusturmaSemasi>;
export type UrunDuzenlemeGirdisi = z.input<typeof urunDuzenlemeSemasi>;
export type UrunDuzenlemesi = z.output<typeof urunDuzenlemeSemasi>;

/** Şemanın ilk hatasının metni (kullanıcıya giden; bilinmeyen alan da doğal cümleyle) */
export function semaHatasi(e: z.ZodError): string {
  const i = e.issues[0];
  if (!i) return magazaHata.tr.katalog.bilgiGecersiz;
  if (i.code === "unrecognized_keys") return magazaHata.tr.ortak.taninmayanAlan(i.keys.join(", "));
  return i.message;
}
