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

import { ulkeOf } from "@/lib/sube-tipi";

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

/**
 * Barkodun, stok kodunun ve grup kodunun karakter hatası ya da null: görünmeyen karakter, birleştirici işaret, tam genişlikli
 * ya da Latin olmayan harf ve rakam; barkodda (`yalnizAscii`) ayrıca ASCII dışı karakter (Türkçe harf, simge). Saklanan hal
 * kasanınkiyle aynı kalır (kasanın `barkodYaz`'ı ve `urunKoduYaz`'ı bunları ayıklamaz): panel bu değerleri reddeder, kasaya hiç
 * gitmez. `ad` cümlenin öznesidir: "Barkodda", "Stok kodunda (SKU)", "Grup kodunda"
 */
export function kodKarakterHatasi(v: string | null | undefined, ad: string, yalnizAscii = false): string | null {
  if (!v) return null;
  if (GORUNMEZ.test(v) || BIRLESTIRICI.test(v)) return `${ad} görünmeyen bir karakter var (kopyalanan metinde olur): kodu yeniden yazın`;
  if (LATIN_DISI.test(v)) return `${ad} tam genişlikli ya da Latin olmayan karakter var: kodu Latin harf ve rakamla yazın`;
  if (yalnizAscii && !BARKOD_KARAKTERI.test(v)) return `${ad} okutulamayan bir karakter var: barkod Türkçe harf ve simge almaz`;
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
  if (liste.length > NITELIK_EN_COK) return `Bir üründe en çok ${NITELIK_EN_COK} nitelik olur`;
  const adlar = new Set<string>();
  for (const n of liste) {
    if (denetimKarakteriVar(n.name) || denetimKarakteriVar(n.value)) return "Nitelikte yazdırılamayan karakter var";
    if (!n.name) return "Niteliğin adını yazın (ör. Renk)";
    if (!n.value) return `"${n.name}" niteliğinin değerini yazın`;
    if (n.name.length > NITELIK_ADI_EN_COK) return `Nitelik adı en çok ${NITELIK_ADI_EN_COK} karakter`;
    if (n.value.length > NITELIK_DEGERI_EN_COK) return `Nitelik değeri en çok ${NITELIK_DEGERI_EN_COK} karakter`;
    const k = nitelikAnahtari(n.name);
    if (adlar.has(k)) return `"${n.name}" niteliği iki kez yazılmış`;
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
 * GS1 sağlama hanesi (EAN-13, EAN-8, UPC-A): sağdan başlayarak rakamlar sırayla 3 ve 1 ile çarpılır, toplamı 10'un katına
 * tamamlayan rakam. `veri` sağlama hanesi OLMADAN verilir. (KP-47a'nın src/lib/barkod/bicim.ts'i ana dala girince bu
 * yardımcılar onunkine bağlanır; bugün o dosya yok)
 */
export function gs1SaglamaHanesi(veri: string): number {
  let toplam = 0;
  for (let i = 0; i < veri.length; i++) toplam += (veri.charCodeAt(veri.length - 1 - i) - 48) * (i % 2 === 0 ? 3 : 1);
  return (10 - (toplam % 10)) % 10;
}

/** Sağlama hanesi dahil kodun sağlaması tutuyor mu (yalnız rakam, en az 2 hane) */
export function gs1Tutar(kod: string): boolean {
  return /^\d{2,}$/.test(kod) && gs1SaglamaHanesi(kod.slice(0, -1)) === kod.charCodeAt(kod.length - 1) - 48;
}

/** UPC-E'yi (8 hane, sayı sistemi 0 ya da 1) 12 haneli UPC-A'ya genişletir; biçim tutmazsa null */
function upcEGenislet(kod: string): string | null {
  if (!/^[01]\d{7}$/.test(kod)) return null;
  const d = kod.slice(1, 7);
  const son = Number(d[5]);
  const govde =
    son <= 2
      ? `${d[0]}${d[1]}${d[5]}0000${d[2]}${d[3]}${d[4]}`
      : son === 3
        ? `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`
        : son === 4
          ? `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`
          : `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${d[5]}`;
  return `${kod[0]}${govde}${kod[7]}`;
}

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
  return `${kod} barkodunun sağlama hanesi tutmuyor (${BARKOD_BICIMI_ADI[b.bicim]}): yanlış yazılmış olabilir, etiketiyle karşılaştırın`;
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
  if (seviyeler.length > KATEGORI_SEVIYE_EN_COK) return `Kategori yolu en çok ${KATEGORI_SEVIYE_EN_COK} seviye olur`;
  for (const s of seviyeler) {
    if (!s) return "Kategori yolunda boş seviye var";
    if (denetimKarakteriVar(s)) return "Kategori adında yazdırılamayan karakter var";
    if (s.includes(">")) return "Kategori adında > işareti olamaz (seviyeleri ayırır)";
    if (s.length > KATEGORI_SEVIYE_UZUNLUGU) return `Kategori adı en çok ${KATEGORI_SEVIYE_UZUNLUGU} karakter`;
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
  if (u.listeFiyati != null && u.listeFiyati < u.fiyat) return "Liste fiyatı satış fiyatından küçük olamaz";
  if (ulke.kesir === 0) {
    if (u.fiyat % ALT_BIRIM !== 0) return `Fiyat tam ${ulke.paraBirimi} olmalı (bu para biriminde kuruş yok)`;
    if (u.listeFiyati != null && u.listeFiyati % ALT_BIRIM !== 0) return `Liste fiyatı tam ${ulke.paraBirimi} olmalı (bu para biriminde kuruş yok)`;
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
  if (!v.kodGider) return `KDV oranı ${kdvKodlariMetni(sube.country)} olmalı`;
  return `Vergi kodu ${v.oranlar.map((o) => o.kod).join(", ")} kodlarından biri olmalı (boşsa şubenin varsayılanı ${gecerliKdvKodu(null, sube.country, sube.vergiVarsayilani)})`;
}

/** Türkiye mağazasında ürüne yeni KRA değeri yazılmak istenince (ürün formu, elle gönderilen istek) */
export const KRA_YALNIZ_KENYA = "Vergi dairesi (KRA) alanları yalnız Kenya mağazasında kullanılır";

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
const kodAlani = (yaz: (s: string) => string | null) => z.union([z.string(), z.null()]).transform((v) => (v == null ? null : yaz(v)));

/** Barkodun, stok kodunun ve grup kodunun sınırı (normalleştirilmiş halde): uzunluk ve karakter (`kodKarakterHatasi`) */
const kodSiniri = (ad: string, bulunma: string, yalnizAscii = false) =>
  z.union([z.string(), z.null()]).superRefine((v, ctx) => {
    if (v == null) return;
    if (v.length > URUN_KODU_EN_COK) ctx.addIssue({ code: "custom", message: `${ad} en çok ${URUN_KODU_EN_COK} karakter` });
    else {
      const hata = kodKarakterHatasi(v, bulunma, yalnizAscii);
      if (hata) ctx.addIssue({ code: "custom", message: hata });
    }
  });

const tutar = (ad: string) =>
  z
    .number({ message: `${ad} sayı olmalı` })
    .int({ message: `${ad} alt birimde tam sayı olmalı` })
    .min(0, { message: `${ad} eksi olamaz` })
    .max(TUTAR_EN_COK, { message: `${ad} çok büyük` });

/**
 * Alan şemaları (varsayılansız). Oluşturma şeması zorunlu alanları ve varsayılanları ekler; düzenleme şeması her alanı
 * isteğe bağlı yapar (gönderilmeyen alan değişmez). `.partial()` kullanılmaz: Zod 4'te varsayılanları uygular ve
 * gönderilmeyen alan varsayılanla ezilirdi (bu şemalarda varsayılan yok, kural yine de açıkça yazılır)
 */
export const URUN_ALANLARI = {
  ad: z
    .string({ message: "Ürünün adını yazın" })
    .transform(metinYaz)
    .pipe(
      z
        .string()
        .min(1, { message: "Ürünün adını yazın" })
        .max(URUN_ADI_EN_COK, { message: `Ürün adı en çok ${URUN_ADI_EN_COK} karakter` })
        .refine((v) => !denetimKarakteriVar(v), { message: "Ürün adında yazdırılamayan karakter var" }),
    ),
  barkod: kodAlani(barkodYaz).pipe(kodSiniri("Barkod", "Barkodda", true)),
  sku: kodAlani(urunKoduYaz).pipe(kodSiniri("Stok kodu (SKU)", "Stok kodunda (SKU)")),
  grupKodu: kodAlani(urunKoduYaz).pipe(kodSiniri("Grup kodu", "Grup kodunda")),
  nitelikler: z
    .union([z.array(z.object({ name: z.string({ message: "Niteliğin adını yazın" }), value: z.string({ message: "Niteliğin değerini yazın" }) }).strict()), z.null()], {
      message: "Nitelikler ad ve değer çiftlerinin listesi olmalı",
    })
    .transform((v) => (v ?? []).map((n) => ({ name: metinYaz(n.name), value: metinYaz(n.value) })))
    .superRefine((v, ctx) => {
      const hata = niteliklerHatasi(v);
      if (hata) ctx.addIssue({ code: "custom", message: hata });
    }),
  kategoriYolu: z
    .union([z.string(), z.array(z.string()), z.null()], { message: "Kategori yolu metin olmalı" })
    .transform((v) => kategoriYoluCoz(v))
    .superRefine((v, ctx) => {
      const hata = kategoriYoluHatasi(v);
      if (hata) ctx.addIssue({ code: "custom", message: hata });
    })
    .transform((v) => kategoriYoluYaz(v)),
  satisBirimi: z.enum(SATIS_BIRIMLERI, { message: `Satış birimi ${SATIS_BIRIMLERI.join(", ")} kodlarından biri olmalı` }),
  fiyat: tutar("Fiyat"),
  listeFiyati: z.union([tutar("Liste fiyatı"), z.null()]),
  vergiKodu: kodAlani(kodYaz).refine((v) => v == null || VERGI_KODU_BICIMI.test(v), { message: "Vergi kodu en çok 4 harf ya da rakam olur (ör. B)" }),
  alisMaliyeti: z.union([tutar("Alış maliyeti"), z.null()]),
  menseUlke: kodAlani(kodYaz).refine((v) => v == null || MENSE_ULKE_BICIMI.test(v), { message: "Menşe ülke iki harfli ülke kodu olmalı (ör. TR)" }),
  ambalajBirimi: kodAlani(kodYaz).refine((v) => v == null || KRA_BIRIM_BICIMI.test(v), { message: "Ambalaj birimi kodu en çok 5 harf ya da rakam olur" }),
  miktarBirimi: kodAlani(kodYaz).refine((v) => v == null || KRA_BIRIM_BICIMI.test(v), { message: "Miktar birimi kodu en çok 5 harf ya da rakam olur" }),
  siniflandirmaKodu: kodAlani(kodYaz).refine((v) => v == null || SINIFLANDIRMA_KODU_BICIMI.test(v), {
    message: "Sınıflandırma kodu en çok 20 harf ya da rakam olur",
  }),
  aktif: z.boolean({ message: "Satış durumu evet ya da hayır olmalı" }),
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
    menseUlke: URUN_ALANLARI.menseUlke.optional(),
    ambalajBirimi: URUN_ALANLARI.ambalajBirimi.optional(),
    miktarBirimi: URUN_ALANLARI.miktarBirimi.optional(),
    siniflandirmaKodu: URUN_ALANLARI.siniflandirmaKodu.optional(),
    aktif: URUN_ALANLARI.aktif.optional(),
  })
  .strict();

/** Düzenleme (yama): yalnız gönderilen alanlar; boş yama geçersiz */
export const urunDuzenlemeSemasi = z
  .object(Object.fromEntries(Object.entries(URUN_ALANLARI).map(([k, v]) => [k, v.optional()])) as { [K in keyof Alanlar]: z.ZodOptional<Alanlar[K]> })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Değiştirilecek bir alan yok" });

export type UrunOlusturmaGirdisi = z.input<typeof urunOlusturmaSemasi>;
export type UrunDuzenlemeGirdisi = z.input<typeof urunDuzenlemeSemasi>;
export type UrunDuzenlemesi = z.output<typeof urunDuzenlemeSemasi>;

/** Şemanın ilk hatasının metni (kullanıcıya giden; bilinmeyen alan da doğal cümleyle) */
export function semaHatasi(e: z.ZodError): string {
  const i = e.issues[0];
  if (!i) return "Ürün bilgisi geçersiz";
  if (i.code === "unrecognized_keys") return `Tanınmayan alan: ${i.keys.join(", ")}`;
  return i.message;
}
