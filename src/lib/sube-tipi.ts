import type { Dil } from "./dil";
import { hataKaydet, ikiDilde } from "./dil/hata";
import { belgeOrtakMetin } from "./staff-docs-metin";
import { subeTipiMetin } from "./sube-tipi-metin";

/**
 * Şube tipi (KP-2, KP-43; kasa deposu docs/03-ENTEGRASYON.md §4i "Şube profili"): şubenin ülkesi, para birimi, iş türü,
 * perakendenin sektörü, varsayılan dili, sahipliği ve tipin özellik kataloğu tek kayıtta. İş türü, sektör ve ülke listesi
 * kodda durur: yeni sektör (market, giyim) ya da ülke göç istemez, yalnız bu dosyaya eklenir.
 *
 * Var olan şubeler (Tuzla, Marina) TR / TRY / kafe / tr / kendi: veritabanının varsayılanları (branches sütunları). Kafenin
 * özellik kataloğu bugünkü beş kimlikten ibarettir (karaoke, siparis, garson, yemek_karti, site); perakende kimlikleri
 * kafe şubesinde görünmez ve yazılamaz, kafe kimlikleri perakende şubesinde (src/lib/branch-features.ts featureListFor,
 * featureChangeError). Kimlikler kasayla aynıdır ve profilin `ozellikler` alanında gider (src/lib/asilpos/profil.ts).
 *
 * Saf: veritabanına ve Next'e bağlı değil; `tests/sube-tipi.test.ts` doğrudan çalıştırır. Bu dosya başka panel dosyası
 * içe aktarmaz (branch-features ve şema bunu içe aktarır).
 */

// ---------------------------------------------------------------- Ülke ve para birimi

export type Ulke = (typeof ULKE_KODLARI)[number];
/** ISO 3166-1 alpha-2; sıra sihirbazın sırası */
export const ULKE_KODLARI = ["TR", "KE"] as const;

export type ParaBirimi = (typeof PARA_BIRIMLERI)[number];
/** ISO 4217 */
export const PARA_BIRIMLERI = ["TRY", "KES"] as const;

export type SubeDili = (typeof SUBE_DILLERI)[number];
/** Şubenin (kasanın arayüzü ve fişi) varsayılan dili; kasada cihaz düzeyinde değiştirilebilir */
export const SUBE_DILLERI = ["tr", "en"] as const;
export const SUBE_DILI_ADI: Record<SubeDili, { tr: string; en: string }> = {
  tr: { tr: "Türkçe", en: "Turkish" },
  en: { tr: "İngilizce", en: "English" },
};

/** Vergi kodu (yalnız kodlu vergi kullanan ülkede; Türkiye'de kasanın bugünkü KDV listeleri geçerlidir) */
export interface VergiKodu {
  kod: string;
  /** Yüzde (16 = %16) */
  oran: number;
  /** Vergiden muaf (oran 0 ama "sıfır oranlı"dan ayrı satır) */
  muaf?: true;
}

export interface VergiTanimi {
  varsayilan: string;
  kodlar: readonly VergiKodu[];
}

export interface UlkeBilgisi {
  kod: Ulke;
  ad: { tr: string; en: string };
  paraBirimi: ParaBirimi;
  /** Sayı ve tarih biçimi (BCP 47) */
  yerel: string;
  /** Fiyat ve toplam gösteriminde ondalık hane (saklanan tutar hep alt birim tam sayıdır) */
  kesir: number;
  varsayilanDil: SubeDili;
  /** Kodlu vergi (profilin `vergi` alanı); yoksa alan gitmez */
  vergi?: VergiTanimi;
}

/**
 * Ülke tablosu. Kenya: KDV kodları B %16 (standart), C %0 (sıfır oranlı), A muaf; varsayılan B. Varsayılan kod mağazanın
 * mali müşaviri KDV kaydını teyit edince değişebilir (sözleşme §4i)
 */
export const ULKELER: Readonly<Record<Ulke, UlkeBilgisi>> = {
  TR: { kod: "TR", ad: { tr: "Türkiye", en: "Turkey" }, paraBirimi: "TRY", yerel: "tr-TR", kesir: 2, varsayilanDil: "tr" },
  KE: {
    kod: "KE",
    ad: { tr: "Kenya", en: "Kenya" },
    paraBirimi: "KES",
    yerel: "en-KE",
    kesir: 0,
    varsayilanDil: "en",
    vergi: {
      varsayilan: "B",
      kodlar: [
        { kod: "B", oran: 16 },
        { kod: "C", oran: 0 },
        { kod: "A", oran: 0, muaf: true },
      ],
    },
  },
};

/** Şubenin varsayılan profili (veritabanının varsayılanları; Tuzla ve Marina) */
export const VARSAYILAN_ULKE: Ulke = "TR";
export const VARSAYILAN_PARA_BIRIMI: ParaBirimi = "TRY";
export const VARSAYILAN_IS_TURU: IsTuru = "kafe";
export const VARSAYILAN_DIL: SubeDili = "tr";
export const VARSAYILAN_SAHIPLIK: Sahiplik = "kendi";

export function isUlke(raw: unknown): raw is Ulke {
  return typeof raw === "string" && (ULKE_KODLARI as readonly string[]).includes(raw);
}

/** Ülkenin bilgisi; tanınmayan ya da boş değer varsayılan ülke (TR) sayılır */
export function ulkeOf(raw: string | null | undefined): UlkeBilgisi {
  return isUlke(raw) ? ULKELER[raw] : ULKELER[VARSAYILAN_ULKE];
}

/** Para birimi ülkeden gelir (istemciden alınmaz) */
export function paraBirimiOf(ulke: string | null | undefined): ParaBirimi {
  return ulkeOf(ulke).paraBirimi;
}

/**
 * Ülkenin standart KDV oranı (0,16 = %16): kodlu vergi tablosunun varsayılan kodunun oranı (Kenya: B, %16). Yabancı para
 * birimli şubenin KDV hariç cirosu bununla bölünür, kasanın gün dökümü olmayan günde (P11; kasa deposunun hesap
 * sözleşmesi §6: "Türkiye dışındaki şubede KDV dökümü olmayan gün ülkenin standart oranıyla"). Türkiye'de ve vergi
 * tablosu olmayan ya da tanınmayan ülkede null: Türkiye'nin oranları Ayarlar'dadır (ay sürümüyle), bu tablo onları
 * vermez; oranı bilinmeyen yabancı ülkede KDV hariç ciro hesaplanmaz
 */
export function ulkeStandartKdv(ulke: string | null | undefined): number | null {
  if (!isUlke(ulke)) return null;
  const vergi = ULKELER[ulke].vergi;
  const kod = vergi?.kodlar.find((k) => k.kod === vergi.varsayilan);
  return kod ? kod.oran / 100 : null;
}

// ---------------------------------------------------------------- Şube açılış kapısı (para birimi)

/** Panelin ana para birimi: ekranlar, "Tümü" toplamları ve e-postalar bugün yalnız bunu gösterir */
export const ANA_PARA_BIRIMI: ParaBirimi = "TRY";

/** Para biriminin adı (şube seçicisinin grup başlığı: "Türk lirası", "Kenya şilini") */
export const PARA_BIRIMI_GRUP_ADI: Readonly<Record<ParaBirimi, string>> = { TRY: "Türk lirası", KES: "Kenya şilini" };

/**
 * Yeni şube açılabilen ve var olan şubenin ülkesinin çevrilebildiği para birimleri. Bu bir AYAR DEĞİL, kod sabitidir: bir
 * para birimi, o para birimli etkin şube Türkiye şubelerinin çıktısını değiştirmeden taşınabildiği gün listeye girer.
 * KES 15 Aralık 2026'da girdi (P9), çünkü yalnız var olan bir KES şubesi artık Tuzla'yı, Marina'yı ve "Tümü"yü
 * değiştirmez: "Tümü" yalnız ana para birimli şubeleri toplar, şube seçicisinde yabancı şube ayrı grupta (P4); özet
 * e-postaları, asistan, Claude bağlantısı, dışa aktarım ve muhasebe paketi para birimlerini karıştırmaz, sabah e-postasının
 * alıcı grupları ana para birimli kasalarla kurulur (P6); Kasa raporu, Bugün, zil, asistanın tutarları ve gün sonu
 * e-postaları şubenin para biriminde (P8). Dönüşmemiş ekranlar o şubede kapalı kalır (src/lib/ekran-para.ts "para"
 * sınıfı; P10). Günün kabulü (src/lib/asilpos/day.ts GUN_KABUL_PARA_BIRIMLERI) P12'den beri bu dizinin kendisidir: şube
 * açılabilen para biriminin kasa günü de kabul edilir.
 *
 * Mekanizma ileride eklenecek para birimi için durur: ülke tablosuna yeni para birimiyle giren ülke bu listeye girene
 * dek sihirbazda "Yakında" (ULKE_YAKINDA_NEDENI) ve seçilmez; createBranch o ülkede şube açmaz, updateBranch var olan
 * şubenin ülkesini ona çevirmez (subeAcilamazMetni, ulkeCevrilemezMetni). Var olan şubenin ülkesi (para birimi) ayrıca
 * kilitlidir: siteye bağlıyken, kasası kuruluyken ya da kullanımdayken, para kaydı, perakende kataloğu ya da mağaza stok
 * belgesi varken değişmez (src/server/actions/branches.ts profilDegisimi; tests/sube-tipi-db.test.ts)
 */
export const SUBE_ACILABILIR_PARA_BIRIMLERI: readonly ParaBirimi[] = [ANA_PARA_BIRIMI, "KES"];

/** Ülkede şube açılabilir mi: ülkenin para birimi açılabilir listede mi (tanınmayan ülke açılmaz) */
export function subeAcilabilir(ulke: string | null | undefined): boolean {
  return isUlke(ulke) && SUBE_ACILABILIR_PARA_BIRIMLERI.includes(ULKELER[ulke].paraBirimi);
}

/** Kapalı ülkenin sihirbazdaki tek satırlık nedeni ("Yakında" rozetiyle); Türkçesi, sihirbaz `subeTipiMetin(dil)`den okur */
export const ULKE_YAKINDA_NEDENI = subeTipiMetin.tr.ulkeYakinda;

/** Kapalı ülkede şube açma denemesinin reddi (sunucu ve sihirbaz aynı cümleyi gösterir) */
export function subeAcilamazMetni(ulke: Ulke, dil: Dil = "tr"): string {
  return subeTipiMetin(dil).subeAcilamaz(ULKELER[ulke].ad[dil], ULKELER[ulke].paraBirimi);
}

/** Var olan şubenin ülkesini kapalı ülkeye çevirme denemesinin reddi */
export function ulkeCevrilemezMetni(ulke: Ulke, dil: Dil = "tr"): string {
  return subeTipiMetin(dil).ulkeCevrilemez(ULKELER[ulke].ad[dil], ULKELER[ulke].paraBirimi);
}

// ---------------------------------------------------------------- İş türü ve sektör

export type IsTuru = (typeof IS_TURLERI)[number];
export const IS_TURLERI = ["kafe", "perakende"] as const;

export interface IsTuruBilgisi {
  id: IsTuru;
  ad: { tr: string; en: string };
  aciklama: { tr: string; en: string };
}

export const IS_TURU_BILGISI: Readonly<Record<IsTuru, IsTuruBilgisi>> = {
  kafe: {
    id: "kafe",
    ad: { tr: "Kafe", en: "Café" },
    aciklama: { tr: "Masa, adisyon, bar ve mutfak; bugünkü şubeler gibi.", en: "Tables, bills, bar and kitchen; like today’s branches." },
  },
  perakende: {
    id: "perakende",
    ad: { tr: "Perakende mağaza", en: "Retail shop" },
    aciklama: { tr: "Barkodla satış, stok, iade ve değişim.", en: "Barcode sales, stock, returns and exchanges." },
  },
};

/** "Kafe" sözcüğü ve ekleri; mağazadaki karşılığının eki */
const KAFE_SOZU = /(?<!\p{L})([Kk])afe(nin|den|de|yi|ye)?(?!\p{L})/gu;
const MAGAZA_EKI: Readonly<Record<string, string>> = { nin: "nın", den: "dan", de: "da", yi: "yı", ye: "ya" };

/**
 * Kafe için yazılmış sabit metin, şubenin iş türünün sözcüğüyle (Kasa raporunun kapalı gün metinleri: "Kafenin kapalı
 * olacağı günler" → "Mağazanın kapalı olacağı günler"). Kafede metin aynen döner. Kişinin yazdığı metne uygulanmaz
 */
export function isYeriMetni(metin: string, isTuru: string | null | undefined): string {
  if (isTuruOf(isTuru) === "kafe") return metin;
  return metin.replace(KAFE_SOZU, (_, k: string, ek?: string) => `${k === "K" ? "M" : "m"}ağaza${ek ? MAGAZA_EKI[ek] : ""}`).replace(/([Cc])afé(s?)/g, (_, c: string, s: string) => `${c === "C" ? "S" : "s"}tore${s}`);
}

export type Sektor = (typeof SEKTORLER)[number];
/** Perakendenin sektörleri (kafede sektör yok). Liste kodda: yeni sektör göç istemez */
export const SEKTORLER = ["ev_yasam", "market", "giyim"] as const;

export interface SektorBilgisi {
  id: Sektor;
  isTuru: IsTuru;
  ad: { tr: string; en: string };
  /** Seçilebilir mi; `false` sihirbazda "yakında" olarak görünür, sunucu reddeder */
  acik: boolean;
}

export const SEKTOR_BILGISI: Readonly<Record<Sektor, SektorBilgisi>> = {
  ev_yasam: { id: "ev_yasam", isTuru: "perakende", ad: { tr: "Ev ve yaşam", en: "Home and living" }, acik: true },
  market: { id: "market", isTuru: "perakende", ad: { tr: "Market", en: "Grocery" }, acik: false },
  giyim: { id: "giyim", isTuru: "perakende", ad: { tr: "Giyim", en: "Fashion" }, acik: false },
};

export type Sahiplik = (typeof SAHIPLIKLER)[number];
/** Kendi şubemiz ya da franchise (KP-44 ilk dilim: yalnız kayıt; rol ve davet yok). Kasaya gitmez */
export const SAHIPLIKLER = ["kendi", "franchise"] as const;
export const SAHIPLIK_ADI: Record<Sahiplik, { tr: string; en: string }> = {
  kendi: { tr: "Kendi şubemiz", en: "Company-owned" },
  franchise: { tr: "Franchise", en: "Franchise" },
};

export function isIsTuru(raw: unknown): raw is IsTuru {
  return typeof raw === "string" && (IS_TURLERI as readonly string[]).includes(raw);
}

export function isSektor(raw: unknown): raw is Sektor {
  return typeof raw === "string" && (SEKTORLER as readonly string[]).includes(raw);
}

export function isSubeDili(raw: unknown): raw is SubeDili {
  return typeof raw === "string" && (SUBE_DILLERI as readonly string[]).includes(raw);
}

/** Okunan iş türü; tanınmayan ya da boş değer kafe (bugünkü şubeler) */
export function isTuruOf(raw: string | null | undefined): IsTuru {
  return isIsTuru(raw) ? raw : VARSAYILAN_IS_TURU;
}

/** İş türünün seçilebilir sektörleri (kafede boş) */
export function acikSektorler(isTuru: IsTuru): Sektor[] {
  return SEKTORLER.filter((s) => SEKTOR_BILGISI[s].isTuru === isTuru && SEKTOR_BILGISI[s].acik);
}

/**
 * İş türü ile sektörün kuralı; sorun yoksa null. Kafede sektör olmaz; perakendede seçilebilir bir sektör gerekir
 * ("yakında" olan seçilemez)
 */
export function sektorHatasi(isTuru: IsTuru, sektor: string | null | undefined, dil: Dil = "tr"): string | null {
  const m = subeTipiMetin(dil).sektor;
  if (isTuru === "kafe") return sektor ? m.kafede : null;
  if (!sektor) return m.secin;
  if (!isSektor(sektor) || SEKTOR_BILGISI[sektor].isTuru !== isTuru) return m.yok;
  if (!SEKTOR_BILGISI[sektor].acik) return m.kapali(SEKTOR_BILGISI[sektor].ad[dil]);
  return null;
}

// ---------------------------------------------------------------- Özellik kataloğu (plan §3.4)

/** Kafenin özellikleri: bugünkü beş kimlik (src/lib/branch-features.ts BRANCH_FEATURE_IDS'in başı); kafeye yeni kimlik eklenmez */
export const KAFE_OZELLIK_IDS = ["karaoke", "siparis", "garson", "yemek_karti", "site"] as const;
/**
 * Perakendenin (ev ve yaşam) özellikleri. Sıra sihirbazın ve Özellikler kartının sırası; branch-features listesinin
 * sonuna bu sırayla eklenir (kafe şubelerinin kayıtlı dizisinin sırası değişmez)
 */
export const PERAKENDE_OZELLIK_IDS = [
  "barkod",
  "varyant",
  "stok",
  "malkabul",
  "sayim",
  "iade",
  "magazakredisi",
  "mobilpara",
  "haricikart",
  "musteri",
  "kurumsal",
  "siparis_telefon",
  "kurye",
  "kampanya",
  "kupon",
  "set",
  "hediyefisi",
  "hediyekarti",
  "sadakat",
  "etiket",
  "pazaryeri",
  "onlineteslim",
  "transfer",
  "icdepo",
] as const;

export type KafeOzelligi = (typeof KAFE_OZELLIK_IDS)[number];
export type PerakendeOzelligi = (typeof PERAKENDE_OZELLIK_IDS)[number];
export type OzellikKimligi = KafeOzelligi | PerakendeOzelligi;

/**
 * Tipin anahtarı: kafe ya da perakendenin sektörü. Özellik bir tipte ya varsayılan açık (`acik`) ya isteğe bağlı
 * (`secimli`); tipte yoksa anahtar yoktur. Market ve giyim açılınca kendi sütunları eklenir
 */
export type TipAnahtari = "kafe" | Sektor;
export type TipteDurum = "acik" | "secimli";

export interface OzellikBilgisi {
  id: OzellikKimligi;
  ad: { tr: string; en: string };
  /** Tek cümle açıklama (Türkçe; sihirbaz ve Özellikler kartı) */
  aciklama: string;
  tipler: Partial<Record<TipAnahtari, TipteDurum>>;
  /** `var`: bugün çalışıyor; `sirada`: kimlik seçilir ve saklanır, davranışı görevi bitince gelir */
  durum: "var" | "sirada";
  /** Planın görevi (yalnız bilgi) */
  gorev?: string;
  /** Yalnız bu ülkelerde (ör. M-Pesa yalnız Kenya); yoksa her ülkede */
  ulkeler?: readonly Ulke[];
  /** Yalnız göçle açılır, formda görünmez (site bağı; branch-features LOCKED_FEATURES) */
  kilitli?: true;
}

const K = (kafe: TipteDurum) => ({ kafe }) as const;
const EV = (ev_yasam: TipteDurum) => ({ ev_yasam }) as const;

/**
 * Özellik kataloğu. Kafe satırları bugünkü Özellikler kartının adları ve açıklamaları (branch-features BRANCH_FEATURES):
 * kafede yalnız yemek kartı varsayılan açık (NEW_BRANCH_FEATURES). Yemek kartı ve platformlar (Sodexo, Multinet,
 * Trendyol, Yemeksepeti, Getir) Türkiye'ye özel: ülkesi TR olmayan kafe şubesinde katalogda yok, o şube yemek kartısız
 * doğar ve seçemez (M-Pesa'nın Kenya koşulunun eşi; KP-10). Perakende satırlarının varsayılanı plan §3.4'ün "Ev ve
 * yaşam" sütunu (+ açık, o isteğe bağlı)
 */
export const OZELLIK_KATALOGU: readonly OzellikBilgisi[] = [
  { id: "karaoke", ad: { tr: "Karaoke", en: "Karaoke" }, aciklama: "Karaoke odası: rezervasyonlar, oda sayacı, alarm ve personel e-postası. Yalnız bir şubede açık olabilir.", tipler: K("secimli"), durum: "var" },
  { id: "siparis", ad: { tr: "Uygulama siparişleri", en: "App orders" }, aciklama: "laffogato.net'ten (uygulama ve web) gelen kafe siparişleri, zili ve bildirimi.", tipler: K("secimli"), durum: "var" },
  { id: "garson", ad: { tr: "Garson çağır", en: "Table calls" }, aciklama: "Masadaki QR'dan gelen masa çağrıları, zili ve bildirimi.", tipler: K("secimli"), durum: "var" },
  { id: "yemek_karti", ad: { tr: "Yemek kartı ve platformlar", en: "Meal cards and delivery platforms" }, aciklama: "Komisyon & hakediş ekranı, uyarıları ve sabah e-postasındaki bölümü.", tipler: K("acik"), durum: "var", ulkeler: ["TR"] },
  { id: "site", ad: { tr: "Site ve uygulama", en: "Website and app" }, aciklama: "laffogato.net ve mobil uygulama bağlantısı; yalnız göçle açılır.", tipler: K("secimli"), durum: "var", kilitli: true },

  { id: "barkod", ad: { tr: "Barkodla satış", en: "Barcode sales" }, aciklama: "Ürün barkod okutularak satılır.", tipler: EV("acik"), durum: "var", gorev: "KP-15" },
  { id: "varyant", ad: { tr: "Renk ve ebat", en: "Variants" }, aciklama: "Aynı ürünün renk, ebat gibi seçenekleri ayrı stokla izlenir.", tipler: EV("acik"), durum: "var", gorev: "KP-13" },
  { id: "stok", ad: { tr: "Stok", en: "Stock" }, aciklama: "Satış ve iadeyle düşen, artan ürün stoğu.", tipler: EV("acik"), durum: "var", gorev: "KP-16" },
  { id: "malkabul", ad: { tr: "Mal kabul", en: "Goods receipt" }, aciklama: "Gelen ürün telefonla ya da okuyucuyla okutularak stoğa girer.", tipler: EV("acik"), durum: "var", gorev: "KP-49" },
  { id: "sayim", ad: { tr: "Sayım", en: "Stock count" }, aciklama: "Raftaki ürün sayılır, fark stoğa düzeltme olarak yazılır.", tipler: EV("acik"), durum: "var", gorev: "KP-16" },
  { id: "iade", ad: { tr: "İade", en: "Returns" }, aciklama: "Satılan ürün fişle iade alınır.", tipler: EV("acik"), durum: "var", gorev: "KP-17" },
  { id: "magazakredisi", ad: { tr: "Mağaza kredisi", en: "Store credit" }, aciklama: "İadenin karşılığı müşteriye sonraki alışverişte kullanacağı kredi olarak verilir.", tipler: EV("acik"), durum: "sirada", gorev: "KP-17" },
  { id: "mobilpara", ad: { tr: "Mobil para (M-Pesa)", en: "Mobile money (M-Pesa)" }, aciklama: "M-Pesa ile ödeme alınır: işlem kodu kasada elle yazılır, otomatik onay sonra gelir.", tipler: EV("acik"), durum: "var", gorev: "KP-18", ulkeler: ["KE"] },
  { id: "haricikart", ad: { tr: "Başka POS'tan kart", en: "Card on other terminal" }, aciklama: "Kartla ödeme kasaya bağlı olmayan bir POS cihazından çekilir ve kasada kart olarak yazılır.", tipler: EV("acik"), durum: "var", gorev: "KP-41" },
  { id: "musteri", ad: { tr: "Müşteri kaydı", en: "Customers" }, aciklama: "Satış müşteri adıyla ve iletişim bilgisiyle kaydedilir.", tipler: EV("acik"), durum: "var" },
  { id: "kurumsal", ad: { tr: "Kurumsal ve toptan satış", en: "B2B and wholesale" }, aciklama: "Şirketlere faturalı ve toptan fiyatla satış.", tipler: EV("acik"), durum: "sirada" },
  { id: "siparis_telefon", ad: { tr: "Telefon ve WhatsApp siparişi", en: "Phone and WhatsApp orders" }, aciklama: "Telefonla ya da WhatsApp'tan gelen sipariş kasada açılır.", tipler: EV("acik"), durum: "sirada" },
  { id: "kurye", ad: { tr: "Kurye teslimatı", en: "Courier delivery" }, aciklama: "Sipariş kuryeyle müşteriye gönderilir.", tipler: EV("secimli"), durum: "sirada" },
  { id: "kampanya", ad: { tr: "Kampanya", en: "Promotions" }, aciklama: "\"4 al 3 öde\" gibi kurallı indirimler.", tipler: EV("acik"), durum: "sirada", gorev: "KP-35" },
  { id: "kupon", ad: { tr: "Kupon", en: "Coupons" }, aciklama: "Kodla kullanılan indirim kuponları.", tipler: EV("acik"), durum: "sirada", gorev: "KP-35" },
  { id: "set", ad: { tr: "Set ve çeyiz paketi", en: "Bundles" }, aciklama: "Birkaç ürün tek fiyatlı set olarak satılır.", tipler: EV("acik"), durum: "sirada" },
  { id: "hediyefisi", ad: { tr: "Hediye fişi", en: "Gift receipt" }, aciklama: "Fiyatı yazmayan, iade ve değişime yarayan fiş.", tipler: EV("acik"), durum: "var", gorev: "KP-36" },
  { id: "hediyekarti", ad: { tr: "Hediye kartı", en: "Gift card" }, aciklama: "Bakiyeli hediye kartı satılır ve ödemede kullanılır.", tipler: EV("secimli"), durum: "sirada" },
  { id: "sadakat", ad: { tr: "Sadakat puanı", en: "Loyalty" }, aciklama: "Müşteri alışverişte puan biriktirir ve harcar.", tipler: EV("secimli"), durum: "sirada", gorev: "KP-36" },
  { id: "etiket", ad: { tr: "Raf ve ürün etiketi", en: "Label printing" }, aciklama: "Fiyatlı raf etiketi ve barkodlu ürün etiketi basılır.", tipler: EV("acik"), durum: "var" },
  { id: "pazaryeri", ad: { tr: "Pazaryeri", en: "Marketplace" }, aciklama: "Pazaryerindeki mağazanın siparişleri ve stoğu.", tipler: EV("secimli"), durum: "sirada" },
  { id: "onlineteslim", ad: { tr: "Mağazadan teslim", en: "Click and collect" }, aciklama: "Online verilen sipariş mağazadan teslim alınır.", tipler: EV("secimli"), durum: "sirada", gorev: "KP-37" },
  { id: "transfer", ad: { tr: "Şubeler arası aktarım", en: "Transfer" }, aciklama: "Ürün bir şubenin stoğundan öbürüne aktarılır.", tipler: EV("secimli"), durum: "sirada", gorev: "KP-38" },
  // İç depolar (docs/MAGAZA-STOK.md › İç depolar ve depo transferi): isteğe bağlı; arka deposu olmayan mağaza yer seçimi görmez.
  // Kasada kapı yok: kasa yalnız sözleşme seviyesine ve gelen depo listesine bakar
  { id: "icdepo", ad: { tr: "İç depolar", en: "Stockrooms" }, aciklama: "Mağazanın arka deposu gibi yerler ayrı izlenir; ürün yerler arasında transferle taşınır.", tipler: EV("secimli"), durum: "var" },
];

// ---------------------------------------------------------------- Özellik grupları

export type OzellikGrubuKimligi = "satis" | "stok" | "iade" | "kampanya" | "siparis";

export interface OzellikGrubu {
  id: OzellikGrubuKimligi;
  ad: { tr: string; en: string };
  /** Grubun özellikleri, ekrandaki sırasıyla (kayıttaki dizinin sırası kataloğun sırasıdır, bu değil) */
  ozellikler: readonly PerakendeOzelligi[];
}

/**
 * Perakende özelliklerinin konu grupları (sihirbazın Özellikler adımı ve Şube ayarları › Özellikler kartı aynı grupları
 * kullanır). Her perakende kimliği tam bir gruptadır (tests/sube-tipi.test.ts denetler). Kafenin özellikleri gruplanmaz:
 * kafe şubesinde kart ve adım bugünkü düz liste
 */
export const OZELLIK_GRUPLARI: readonly OzellikGrubu[] = [
  { id: "satis", ad: { tr: "Satış ve ödeme", en: "Sales and payment" }, ozellikler: ["barkod", "varyant", "haricikart", "mobilpara", "hediyefisi"] },
  { id: "stok", ad: { tr: "Stok", en: "Stock" }, ozellikler: ["stok", "malkabul", "sayim", "icdepo", "etiket", "transfer"] },
  { id: "iade", ad: { tr: "İade ve müşteri", en: "Returns and customers" }, ozellikler: ["iade", "magazakredisi", "musteri", "kurumsal", "sadakat", "hediyekarti"] },
  { id: "kampanya", ad: { tr: "Kampanya", en: "Promotions" }, ozellikler: ["kampanya", "kupon", "set"] },
  { id: "siparis", ad: { tr: "Sipariş ve teslimat", en: "Orders and delivery" }, ozellikler: ["siparis_telefon", "kurye", "onlineteslim", "pazaryeri"] },
];

const GRUP_BY_OZELLIK = new Map<string, OzellikGrubu>(OZELLIK_GRUPLARI.flatMap((g) => g.ozellikler.map((id) => [id, g] as const)));

/** Özelliğin grubu; kafe özelliğinde (gruplanmaz) ya da tanınmayan kimlikte undefined */
export function ozellikGrubu(id: string): OzellikGrubu | undefined {
  return GRUP_BY_OZELLIK.get(id);
}

/**
 * Listeyi (sihirbazın ya da kartın özellikleri) gruplarına böler: grupların sırasıyla, grup içinde grubun sırasıyla.
 * Listede hiç özelliği olmayan grup düşer (Türkiye'de M-Pesa yalnız satırdan düşer, grup kalır). Listede grubu olmayan
 * bir özellik varsa (kafe şubesi) ya da liste boşsa null: çağıran bugünkü düz listeyi gösterir
 */
export function ozellikGruplari<T extends { id: string }>(liste: readonly T[]): { grup: OzellikGrubu; ozellikler: T[] }[] | null {
  if (!liste.length || liste.some((f) => !GRUP_BY_OZELLIK.has(f.id))) return null;
  const byId = new Map(liste.map((f) => [f.id, f]));
  return OZELLIK_GRUPLARI.map((grup) => ({ grup, ozellikler: grup.ozellikler.flatMap((id) => byId.get(id) ?? []) })).filter((g) => g.ozellikler.length > 0);
}

const KATALOG_BY_ID = new Map<string, OzellikBilgisi>(OZELLIK_KATALOGU.map((o) => [o.id, o]));

export function ozellikBilgisi(id: string): OzellikBilgisi | undefined {
  return KATALOG_BY_ID.get(id);
}

/** Şubenin tipi (katalog için yeten alanlar; okunmamış alan bugünkü varsayılan: kafe, TR) */
export interface SubeTipi {
  businessType?: string | null;
  sector?: string | null;
  country?: string | null;
}

/** Tipin anahtarı: kafe ya da perakendenin sektörü; sektörsüz perakende (olmamalı) hiçbir sütuna düşmez */
function tipAnahtari(isTuru: IsTuru, sektor: string | null | undefined): TipAnahtari | null {
  if (isTuru === "kafe") return "kafe";
  return isSektor(sektor) && SEKTOR_BILGISI[sektor].isTuru === isTuru ? sektor : null;
}

/**
 * Tipin kataloğu: o iş türünde, sektörde ve ülkede geçerli özellikler (kataloğun sırasıyla). Kafede bugünkü beş kimlik
 * (site dahil, kilitli; yemek kartı yalnız Türkiye'de); perakendede sektörün kimlikleri, ülke koşullu olan (M-Pesa)
 * yalnız o ülkede
 */
export function tipKatalogu(isTuru: IsTuru, sektor: string | null | undefined, ulke: string | null | undefined): OzellikBilgisi[] {
  const tip = tipAnahtari(isTuru, sektor);
  if (!tip) return [];
  const u = ulkeOf(ulke).kod;
  return OZELLIK_KATALOGU.filter((o) => o.tipler[tip] !== undefined && (!o.ulkeler || o.ulkeler.includes(u)));
}

/** Şubenin kataloğu (şubenin iş türü, sektörü ve ülkesiyle; okunmamış alan kafe ve TR) */
export function subeninKatalogu(sube: SubeTipi): OzellikBilgisi[] {
  return tipKatalogu(isTuruOf(sube.businessType), sube.sector, sube.country);
}

/**
 * Yeni şubenin özellikleri: tipin varsayılan açık kimlikleri (kataloğun sırasıyla). Kafe Türkiye şubesinde bugünkü gibi
 * yalnız yemek kartı (NEW_BRANCH_FEATURES); ülkesi TR olmayan kafe şubesinde hiçbiri (yemek kartı Türkiye'ye özel);
 * kilitli özellik (site) hiç
 */
export function yeniSubeOzellikleri(isTuru: IsTuru, sektor: string | null | undefined, ulke: string | null | undefined): OzellikKimligi[] {
  const tip = tipAnahtari(isTuru, sektor);
  if (!tip) return [];
  return tipKatalogu(isTuru, sektor, ulke)
    .filter((o) => !o.kilitli && o.tipler[tip] === "acik")
    .map((o) => o.id);
}

/**
 * Seçilen özelliklerin kuralı; sorun yoksa null. Her kimlik şubenin tipinin kataloğunda olmalı ve kilitli olmamalı
 * (site formdan açılmaz)
 */
export function ozellikSecimiHatasi(sube: SubeTipi, secim: readonly string[], dil: Dil = "tr"): string | null {
  const m = subeTipiMetin(dil).ozellik;
  const katalog = new Map(subeninKatalogu(sube).map((o) => [o.id as string, o]));
  for (const id of secim) {
    const o = katalog.get(id);
    if (!o) return m.tipteYok(ozellikBilgisi(id)?.ad[dil] ?? id);
    if (o.kilitli) return m.acilamaz(o.ad[dil]);
  }
  return null;
}

/** Retleri Türkçe döndüren kod için her ülkenin, sektörün ve özelliğin cümlesi kayıt defterinde (docs/DIL.md › Hatalar) */
const RET_TURKCESI = new Map<string, string>();
function retKaydet(f: (dil: Dil) => string): void {
  const ret = ikiDilde(f);
  RET_TURKCESI.set(ret.en, hataKaydet(ret));
}
for (const u of ULKE_KODLARI) {
  retKaydet((dil) => subeAcilamazMetni(u, dil));
  retKaydet((dil) => ulkeCevrilemezMetni(u, dil));
}
for (const s of SEKTORLER) {
  retKaydet((dil) => subeTipiMetin(dil).sektor.kapali(SEKTOR_BILGISI[s].ad[dil]));
  retKaydet((dil) => subeTipiMetin(dil).tipKapali(SEKTOR_BILGISI[s].ad[dil]));
}
for (const ad of ["kafede", "secin", "yok"] as const) retKaydet((dil) => subeTipiMetin(dil).sektor[ad]);
for (const o of OZELLIK_KATALOGU) {
  retKaydet((dil) => subeTipiMetin(dil).ozellik.tipteYok(o.ad[dil]));
  if (o.kilitli) retKaydet((dil) => subeTipiMetin(dil).ozellik.acilamaz(o.ad[dil]));
}

/** Ülke, sektör ve özellik reddinin İngilizcesinden Türkçesi; bu dosyanın cümlesi değilse null */
export const tipRetiTurkcesi = (en: string): string | null => RET_TURKCESI.get(en) ?? null;

/** Seçimi kataloğun sırasına dizer, tekrarı atar (kayıttaki dizinin biçimi) */
export function siraliOzellikler(sube: SubeTipi, secim: readonly string[]): OzellikKimligi[] {
  const set = new Set(secim);
  return subeninKatalogu(sube)
    .filter((o) => set.has(o.id))
    .map((o) => o.id);
}

/** Şube varsayılan profilde mi (TR, TRY, kafe, tr): Tuzla ve Marina; profili hiç değişmediyse kasaya profil gitmez */
export function varsayilanProfilde(sube: SubeTipi & { currency?: string | null; locale?: string | null }): boolean {
  return (
    (sube.country ?? VARSAYILAN_ULKE) === VARSAYILAN_ULKE &&
    (sube.currency ?? VARSAYILAN_PARA_BIRIMI) === VARSAYILAN_PARA_BIRIMI &&
    (sube.businessType ?? VARSAYILAN_IS_TURU) === VARSAYILAN_IS_TURU &&
    (sube.locale ?? VARSAYILAN_DIL) === VARSAYILAN_DIL
  );
}

/**
 * Şube kimlik (işletme adı, fiş başlığı) olmadan açılabilir mi: ülkesi TR olmayan ya da perakende şube kimliksiz açılmaz
 * (yoksa kasa L'Affogato başlıklı fiş basar; sözleşme §4i)
 */
export function kimlikZorunlu(sube: { country?: string | null; businessType?: string | null }): boolean {
  return (sube.country ?? VARSAYILAN_ULKE) !== VARSAYILAN_ULKE || (sube.businessType ?? VARSAYILAN_IS_TURU) !== "kafe";
}

/**
 * Ekibi kendisine kilitli şubeler (`kimlikZorunlu`: mağaza ve yurt dışı şubesi): bildirim ve e-postaları kafelerin şubesiz
 * personeline gitmez (docs/ROLLER.md › Mağaza ile kafelerin ayrılığı)
 */
export function ekipSubeleri(branches: readonly { id: string; country?: string | null; businessType?: string | null }[]): Set<string> {
  return new Set(branches.filter(kimlikZorunlu).map((b) => b.id));
}

/**
 * Kurulumda açılan şube hesabının adı: Türkçe şubede "Moda şubesi", İngilizce şubede yalnız şubenin adı (hesabın adı
 * İngilizce ekranlarda görünür). Var olan hesabın adı değişmez (Kullanıcılar'dan değiştirilir)
 */
export function subeHesapAdi(ad: string, dil: string | null | undefined): string {
  return dil === "en" ? ad : `${ad} şubesi`;
}

// ---------------------------------------------------------------- Şube tipine göre ekranlar (KP-10)

/**
 * Ekranın ya da Şube ayarları kartının tip koşulu. İki ayrı koşul: `isTurleri` (yalnız bu iş türlerinde; kafeye özel
 * ekranlar) ve `ulkeler` (yalnız bu ülkelerde; Türkiye'ye özel ekranlar). Verilmeyen koşul her tipte geçerli
 */
export interface TipKosulu {
  isTurleri?: readonly IsTuru[];
  ulkeler?: readonly Ulke[];
}

const KAFEDE: TipKosulu = { isTurleri: ["kafe"] };
const TURKIYEDE: TipKosulu = { ulkeler: ["TR"] };
const KAFEDE_TURKIYEDE: TipKosulu = { isTurleri: ["kafe"], ulkeler: ["TR"] };
const MAGAZADA: TipKosulu = { isTurleri: ["perakende"] };

export interface TipliEkran {
  /** Ekranın adresi; alt adresleri de kapsar (`tam` değilse) */
  href: string;
  /** Kapalı ekranın başlığındaki ad ("Hammaddeler bu şubede kullanılmıyor") */
  ad: string;
  /**
   * Adın İngilizcesi: kapalı kart şubenin dilinde (KP-49 artığı; src/components/panel/tip-kapisi.tsx). İngilizce şubede
   * kafenin Stok sayımı mağazanın "Stock count"ıyla karışmasın diye "Ingredient stock count". Eylemlerin reddi Türkçe kalır
   */
  en: string;
  /** Yalnız bu adres (alt adresleri değil): Maaşlar kapalıyken Personel belgeleri ve avanslar açık kalır */
  tam?: true;
  kosul: TipKosulu;
}

/**
 * Şube tipine bağlı ekranlar (KP-10; docs/SUBE.md › Şube tipine göre ekranlar). Yalnız TEK şube seçiliyken ve o şubenin
 * tipi koşulu tutmuyorsa ekran menüde (kenar çubuğu, çekmece, alt menü, komut paleti, bölüm sekmeleri, Bugün'ün satırları)
 * yoktur; adresiyle açılırsa "Bu şubede kullanılmıyor" der ve ekranın veri yazan eylemleri o şube seçiliyken reddedilir.
 * "Tümü" görünümü, online kanal ve kafe Türkiye şubeleri (Tuzla, Marina) bugünkü gibi: her ekran açık.
 *
 * Kafeye özel (perakende şubede kapalı): uygulama siparişleri ve garson çağırma, karaoke, menü, site menüsü, hammaddeler (fatura
 * okuma ve fiyat onayı dahil), reçete defteri, stok sayımı (sayım, eldeki stok, mal girişi, tahmini stok; hepsi hammadde
 * üstünde), tutarlılık (reçete ve hammadde stoğu üstünde), komisyon ve yemek kartı. Kaçak raporu tipe bağlı değil (PN13):
 * kafede reçete ve hammadde stoğuyla, mağazada mağazanın sayımlarıyla (src/app/panel/raporlar/kacak/magaza.tsx).
 * Türkiye'ye özel (ülkesi TR olmayan şubede kapalı): Paraşüt (fatura okuma ve ürün bağlantıları dahil), Maaşlar (bordro
 * ve SGK oranları), Nakit planı (KDV ve SGK ödemeleri üstünde), Vergi (Türkiye'nin vergisi; 14 Aralık 2026), komisyon ve
 * yemek kartı.
 * Siparişler ve Karaoke ayrıca şube özelliğine de bağlıdır (src/components/panel/nav.ts FEATURE_SCREENS)
 */
export const TIPLI_EKRANLAR: readonly TipliEkran[] = [
  { href: "/panel/siparisler", ad: "Siparişler", en: "Orders", kosul: KAFEDE },
  { href: "/panel/karaoke", ad: "Karaoke", en: "Karaoke", kosul: KAFEDE },
  { href: "/panel/menu", ad: "Şube menüleri", en: "Branch menus", kosul: KAFEDE },
  { href: "/panel/urunler/site", ad: "Site menüsü", en: "Website menu", kosul: KAFEDE },
  { href: "/panel/hammaddeler", ad: "Hammaddeler", en: "Ingredients", kosul: KAFEDE },
  { href: "/panel/receteler", ad: "Reçete defteri", en: "Recipe book", kosul: KAFEDE },
  { href: "/panel/sayim", ad: "Stok sayımı", en: "Ingredient stock count", kosul: KAFEDE },
  // Zayi & ikram kafenin hammadde ve reçete tüketimidir (KP-49): mağazada satış dışı çıkış Stok çıkışı'yla okutulur
  { href: "/panel/zayi", ad: "Zayi & ikram", en: "Waste & comps", kosul: KAFEDE },
  { href: "/panel/tutarlilik", ad: "Tutarlılık", en: "Consistency", kosul: KAFEDE },
  { href: "/panel/komisyonlar", ad: "Komisyon & hakediş", en: "Commissions & payouts", kosul: KAFEDE_TURKIYEDE },
  { href: "/panel/parasut", ad: "Paraşüt", en: "Paraşüt", kosul: TURKIYEDE },
  { href: "/panel/personel", ad: "Maaşlar", en: "Payroll", tam: true, kosul: TURKIYEDE },
  { href: "/panel/hatirlaticilar/nakit", ad: "Nakit planı", en: "Cash plan", kosul: TURKIYEDE },
  { href: "/panel/vergi", ad: "Vergi", en: "Tax", kosul: TURKIYEDE },
];

/** Koşul şubenin tipinde tutuyor mu; tip yoksa (Tümü, online kanal, kütükte olmayan kapsam) her zaman */
export function tipKosuluTutar(kosul: TipKosulu, tip: SubeTipi | null | undefined): boolean {
  if (!tip) return true;
  if (kosul.isTurleri && !kosul.isTurleri.includes(isTuruOf(tip.businessType))) return false;
  if (kosul.ulkeler && !kosul.ulkeler.includes(ulkeOf(tip.country).kod)) return false;
  return true;
}

/** Adresin tip kaydı (yoksa ekran tipe bağlı değil). Sorgu ve kare atılır; en uzun eşleşen kayıt geçer */
export function tipliEkran(href: string): TipliEkran | undefined {
  const path = href.split(/[?#]/)[0].replace(/(.)\/+$/, "$1");
  return TIPLI_EKRANLAR.filter((e) => path === e.href || (!e.tam && path.startsWith(`${e.href}/`))).sort((a, b) => b.href.length - a.href.length)[0];
}

/**
 * Tipte kapalı ekranın kartı (src/components/panel/tip-kapisi.tsx), şubenin dilinde (KP-49 artığı: mağaza ekranları gibi;
 * `locale`): başlık ("Zayi & ikram bu şubede kullanılmıyor" / "Waste & comps is not used in this branch") ve ekranın
 * hiçbir şubede açık olmadığı durumda koşulun cümlesi. Türkçe şubede metin bugünküyle aynı
 */
export function tipKapaliMetni(e: Pick<TipliEkran, "ad" | "en" | "kosul">, dil: SubeDili): { baslik: string; neden: string } {
  const { isTurleri, ulkeler } = e.kosul;
  if (dil === "en") {
    return {
      baslik: `${e.en} is not used in this branch`,
      neden: isTurleri && ulkeler ? "Used in café branches in Turkey." : isTurleri ? "Used in café branches." : "Used in branches in Turkey.",
    };
  }
  return {
    baslik: `${e.ad} bu şubede kullanılmıyor`,
    neden: isTurleri && ulkeler ? "Kafe şubelerinde ve Türkiye'de kullanılır." : isTurleri ? "Kafe şubelerinde kullanılır." : "Türkiye'deki şubelerde kullanılır.",
  };
}

/** Ekran seçili şubenin tipinde açık mı; tip yoksa (Tümü, online kanal) ya da ekran tipe bağlı değilse açık */
export function ekranTipteAcik(href: string, tip: SubeTipi | null | undefined): boolean {
  const e = tipliEkran(href);
  return !e || tipKosuluTutar(e.kosul, tip);
}

/**
 * Şube ayarları sayfasının tipe bağlı kartları ve kart parçaları (src/app/panel/subeler/[id]/page.tsx); listede olmayan
 * kart her şubede
 */
export type TipliAyarKarti = "parasut" | "paketServis" | "kasaCihazi" | "faturaStok" | "stokKipi" | "komisyon";

/**
 * Kartların tip koşulu: Paraşüt hesabı (Türkiye), paket servis platformları (Trendyol, Yemeksepeti, Getir: kafe ve
 * Türkiye), yazarkasa türü (Pavo, TokenX, Beko seçenekleri ve kartın "yazarkasa" adı: Türkiye; "Banka POS" kartı her
 * şubede, ülkesi TR olmayan şubede "Başka bir cihaz"la), faturayla stok girişi ve stok defteri kipi (hammadde stoğu:
 * kafe), komisyon ve yemek kartı kanalları (kafe ve Türkiye). Kafe Türkiye şubesinde sayfa bugünkü gibi
 */
export const TIPLI_AYAR_KARTLARI: Readonly<Record<TipliAyarKarti, TipKosulu>> = {
  parasut: TURKIYEDE,
  paketServis: KAFEDE_TURKIYEDE,
  kasaCihazi: TURKIYEDE,
  faturaStok: KAFEDE,
  stokKipi: KAFEDE,
  komisyon: KAFEDE_TURKIYEDE,
};

/** Kart şubenin tipinde görünür mü */
export function ayarKartiTipteAcik(kart: TipliAyarKarti, tip: SubeTipi): boolean {
  return tipKosuluTutar(TIPLI_AYAR_KARTLARI[kart], tip);
}

/**
 * Var olan ekranın içinde tipe bağlı bölüm (KP-10): kasa raporunun WhatsApp metni (Türkçe kasa metni; Türkiye) ve yabancı
 * şubenin Genel bakış ve Gelir-gider'indeki brüt marj (PN12; mağazanın perakende kataloğunun alış fiyatıyla: perakende);
 * kasa raporu formunun yemek kartı ve yemek platformu alanları (Türkiye; src/lib/kasa-alanlari.ts)
 */
export type TipliBolum = "kasaWhatsapp" | "brutMarj" | "yemekKartiPlatform";

export const TIPLI_BOLUMLER: Readonly<Record<TipliBolum, TipKosulu>> = {
  kasaWhatsapp: TURKIYEDE,
  brutMarj: MAGAZADA,
  yemekKartiPlatform: TURKIYEDE,
};

/** Bölüm şubenin tipinde görünür mü */
export function bolumTipteAcik(bolum: TipliBolum, tip: SubeTipi): boolean {
  return tipKosuluTutar(TIPLI_BOLUMLER[bolum], tip);
}

/**
 * Yeni şube "Diğer şubeyle aynı" sunulan gruplarda (Paraşüt hesabı, komisyon kanalları, eski kasa ay yedeği, çalışma
 * takvimi) satırı yokken varsayılan şubeye (Tuzla) örtük bağlı başlar mı: yalnız kafe Türkiye şubesinde (bugünkü gibi).
 * Ülkesi TR olmayan ya da perakende şube kendi (boş ya da varsayılan) değeriyle başlar; isterse elle bağlanır
 * (src/lib/branch-settings/rules.ts settingMode)
 */
export function varsayilanSubeyeOrtukBaglanir(sube: SubeTipi): boolean {
  return isTuruOf(sube.businessType) === "kafe" && ulkeOf(sube.country).kod === VARSAYILAN_ULKE;
}

/**
 * Personel belgeleri ve avansların "Henüz çalışan yok" metni (KP-10): kişiler Maaşlar'dan eklenir. Maaşlar seçili
 * şubenin tipinde kapalıysa (ülkesi TR olmayan şube) sessiz çıkmaz olmasın diye nereden eklendiği ve maaşın Türkiye'nin
 * SGK oranlarıyla hesaplandığı söylenir; öbür şubelerde metin bugünkü gibi
 */
export function calisanYokMetni(ne: "belge" | "avans", tip: SubeTipi | null | undefined, dil: Dil = "tr"): string {
  const m = belgeOrtakMetin(dil);
  const sonu = ne === "belge" ? m.belgelerBuradaGirilir : m.avanslarBuradaTutulur;
  return ekranTipteAcik("/panel/personel", tip) ? m.onceMaaslardanEkleyin(sonu) : m.maaslarBuSubedeYok(sonu);
}
