/**
 * Tedarikçi dökümleri (KP-21b; docs/PERAKENDE-KATALOG.md §10.14): tedarikçinin kendi ürün listesi (barkod listesi) içe
 * aktarmaya OLDUĞU GİBİ yüklenir. Biçim başlık imzasından tanınır ve dosya okunurken şablonun kanonik sütunlarına çevrilir
 * (ön geçiş); taslak kanonik hücreleri saklar, plan, karma, uygulama ve geri alma şablon dosyasındakiyle aynıdır. Kütükte
 * bugün tek kayıt var: Madame Coco. Yeni tedarikçi `TEDARIKCI_BICIMLERI`'ne bir kayıt ekler.
 *
 * Kurallar (sahibin kararı, 20 Aralık 2026):
 * - İmza: normalleştirilmiş başlıklarda (büyük/küçük harf, Türkçe harf, boşluk, satır sonu, noktalama fark etmez) imzanın
 *   bütün sütunları varsa dosya o biçimdir. İmza tutmayan dosya bugünkü yoldan okunur (bu dosya `null` döner).
 * - Eşleme: kayıttaki sütun rolleri. Tutarlar şubenin para biriminde okunur (ayraçsız para sütunu kuralı); para dönüşümü ve
 *   ölçekleme yok. Okunmayan sütunlar (fatura tarihi, fatura numarası, müşteri) yorumlanmaz: oradaki tarih hücresi satırı
 *   hataya düşürmez. Fatura tarihi yalnız yinelenen satırın en yenisini seçmek için okunur.
 * - Yinelenen satır: okunan alanları birebir aynı satırlar tek satıra iner (sayısı notta). Aynı barkodun (barkodsuzda SKU'nun)
 *   satırları yalnız fiyatta ayrışıyor ve fatura tarihleri farklıysa en yeni faturanın satırı alınır, satıra uyarı yazılır;
 *   başka her farkta satırlar olduğu gibi kalır ve planın kuralı (ikisi de hatalı) işler.
 * - Kategori: grup kodunun önekinden (baştaki rakam ve harfler) kaydın tablosuyla, şubenin dilinde; yalnız YENİ ürüne yazılır
 *   (taslakta `yeniKategoriler`; plan güncellemede okumaz). Tabloda olmayan önek kategorisiz kalır.
 *
 * Saf: DOM'a, sunucuya ve veritabanına bağlı değil.
 */

import { kodYaz, metinYaz, noktasizStokKodu } from "./katalog";
import { baslikAnahtari, dosyaTutariOku, ICE_DEGER_EN_COK, iceSorun, paraAyraciGecerli, SESSIZ_BASLIKLAR, type IceGirdi, type IceSorun } from "./ice-aktarma";
import { hucreMetni, ICE_GIRDI_EN_COK, sutunHarfi, type HamHucre, type OkunanTablo } from "./ice-aktarma-dosya";

// ---------------------------------------------------------------- Kütük

/** Döküm sütununun rolü: kanonik alana gider, yalnız seçimde okunur (`tarih`) ya da hiç okunmaz */
export type DokumRolu = "barkod" | "sku" | "grupKodu" | "ad" | "renk" | "beden" | "fiyat" | "listeFiyati" | "tarih" | "okunmaz";

/** Kategori tablosunun bir alt kategorisi: iki dilde ad ve önekleri */
export interface DokumAltKategori {
  tr: string;
  en: string;
  onekler: readonly string[];
  /**
   * Karışık önekin ürün adına göre ayrılan kısmı: önek tutar ve ürünün adında sözcüklerden biri geçerse (Türkçe büyük-küçük
   * harfe duyarsız) ürün bu alt kategoriye girer. Önekin kendi alt kategorisinden (`onekler`) önce denenir; adı tutmayan ürün
   * önekin alt kategorisine, önek tabloda yoksa kategorisiz kalır
   */
  adla?: readonly { onek: string; adlar: readonly string[] }[];
}

/** Kategori tablosunun üst kategorisi (iki seviye) */
export interface DokumKategori {
  tr: string;
  en: string;
  alt: readonly DokumAltKategori[];
}

export interface TedarikciBicimi {
  /** Biçimin kodu (taslakta ve notta saklanır) */
  kod: string;
  /** Tedarikçinin adı (notta ve ekranda) */
  ad: string;
  /** Sütunlar: normalleştirilmiş başlık (`baslikAnahtari`) → rol. İmza `imza`'dakilerdir, öbürleri varsa okunur */
  sutunlar: Readonly<Record<string, DokumRolu>>;
  /** İmza: hepsi varsa dosya bu biçimdir (normalleştirilmiş başlıklar) */
  imza: readonly string[];
  /** Renk değeri bunlardan biriyse (sadeleşmiş) nitelik yazılmaz */
  bosRenk: readonly string[];
  /** Beden değeri bunlardan biriyse (kırpılmış) nitelik yazılmaz */
  bosBeden: readonly string[];
  /** Grup kodunun kategori öneki */
  onek: RegExp;
  /** Önekten kategori (iki seviye, iki dil) */
  kategoriler: readonly DokumKategori[];
  /** Notun okunan-sütun açıklaması: `{renk}`, `{beden}` ve `{para}` yerine konur. İngilizcede Türkçe harf yok */
  aciklama: { tr: string; en: string };
}

/**
 * Madame Coco'nun önek tablosu (20 Aralık 2026'daki gerçek dökümün 113 önekinden ve ürün adlarından). Anlamı ürün adlarından
 * açıkça çıkan önekler. 21 Aralık 2026 (sahip: "en profesyonel şekilde hallet"): önceden bırakılan önekler de yerleşti; karışık
 * önekler ürün adıyla ayrılır (`adla`: 1KKASE kase, adında tabak geçen tabak, fırın tepsisi ve sufle kabı fırın kabı; 1KMGRC'de
 * sabunluk banyo aksesuarı, şişe sürahi ve şişe, öbürü kategorisiz); 1KSUPL supla amerikan servis, 1KBNYO banyo seti ve 1KMSRP
 * maşrapa banyo aksesuarı, 1KALTA şap taşı kişisel bakım. Yalnız 1KRYLS ("royal set": ne olduğu adından çıkmıyor) tabloda yok,
 * o ürünler kategorisiz kalır (ürünün sayfasından elle verilir)
 */
const MADAME_COCO_KATEGORILERI: readonly DokumKategori[] = [
  {
    tr: "Ev tekstili",
    en: "Home textiles",
    alt: [
      { tr: "Nevresim takımı", en: "Duvet cover sets", onekler: ["1KNTFM", "1KNTTC", "1KNTCC", "1KNTKC", "1KNTSK", "1KNTKP", "1KNVRK"] },
      { tr: "Pike", en: "Coverlets", onekler: ["1KPKCS", "1KPKCK", "1KPKKK", "1KPKKS", "1KPKTS"] },
      { tr: "Yatak örtüsü", en: "Bedspreads", onekler: ["1KYOCK", "1KYOKS", "1KYOTK", "1KYURN"] },
      { tr: "Yastık kılıfı", en: "Pillowcases", onekler: ["1KYASK"] },
      { tr: "Çarşaf", en: "Sheets", onekler: ["1KCRSF", "1KCTCC"] },
      { tr: "Battaniye", en: "Blankets", onekler: ["1KBATC", "1KBATT", "1KBATD"] },
      { tr: "Çeyiz seti", en: "Trousseau sets", onekler: ["1KDUGS"] },
      { tr: "Kırlent kılıfı", en: "Cushion covers", onekler: ["1KKIRL"] },
      { tr: "Koltuk şalı", en: "Sofa throws", onekler: ["1KKSAL"] },
      { tr: "Masa örtüsü ve runner", en: "Tablecloths and runners", onekler: ["1KMAOR", "1KRUNR"] },
      { tr: "Amerikan servis", en: "Placemats", onekler: ["1KASRV", "1KSUPL"] },
    ],
  },
  {
    tr: "Banyo",
    en: "Bathroom",
    alt: [
      { tr: "Havlu", en: "Towels", onekler: ["1KHVLU", "1KPSTM"] },
      { tr: "Plaj havlusu", en: "Beach towels", onekler: ["1KPLJH"] },
      { tr: "Bornoz", en: "Bathrobes", onekler: ["1KBORN"] },
      { tr: "Banyo paspası", en: "Bath mats", onekler: ["1KBAPA"] },
      { tr: "Banyo aksesuarı", en: "Bath accessories", onekler: ["1KBNYO", "1KMSRP"], adla: [{ onek: "1KMGRC", adlar: ["sabunluk"] }] },
    ],
  },
  {
    tr: "Sofra",
    en: "Tableware",
    alt: [
      { tr: "Tabak", en: "Plates", onekler: ["1KTABA", "1KCAYT"], adla: [{ onek: "1KKASE", adlar: ["tabak"] }] },
      { tr: "Yemek takımı", en: "Dinner sets", onekler: ["1KYSET"] },
      { tr: "Kahvaltı takımı", en: "Breakfast sets", onekler: ["1KKSET"] },
      { tr: "Kase", en: "Bowls", onekler: ["1KCAME", "1KKASE"] },
      { tr: "Kupa", en: "Mugs", onekler: ["1KKUPA", "1KKUPS", "1KSZKP"] },
      { tr: "Bardak", en: "Glasses", onekler: ["1KBARD"] },
      { tr: "Kadeh", en: "Stemware", onekler: ["1KKADE"] },
      { tr: "Fincan", en: "Cups", onekler: ["1KFINC", "1KCAYF"] },
      { tr: "Çay seti ve demlik", en: "Tea sets and teapots", onekler: ["1KCAYS", "1KCAYD"] },
      { tr: "Sunum tabağı ve tepsi", en: "Serving platters and trays", onekler: ["1KSERV", "1KTEPS"] },
      { tr: "Çerezlik ve sosluk", en: "Snack and sauce dishes", onekler: ["1KCRZL", "1KSOSL"] },
      { tr: "Şekerlik, sütlük ve yumurtalık", en: "Sugar bowls, milk jugs and egg cups", onekler: ["1KSEKR", "1KSTLK", "1KYMRT"] },
      { tr: "Sürahi, şişe ve karaf", en: "Jugs, bottles and carafes", onekler: ["1KSURH", "1KSISE"], adla: [{ onek: "1KMGRC", adlar: ["şişe"] }] },
      { tr: "Peçetelik", en: "Napkin holders", onekler: ["1KPETU"] },
    ],
  },
  {
    tr: "Mutfak",
    en: "Kitchen",
    alt: [
      { tr: "Tencere", en: "Pots", onekler: ["1KTNCR"] },
      { tr: "Tava ve sahan", en: "Pans", onekler: ["1KTAVA", "1KSHAN"] },
      { tr: "Saklama kabı ve kavanoz", en: "Storage containers and jars", onekler: ["1KSAKL", "1KKVNZ", "1KBHRT", "1KYGLK"] },
      { tr: "Kesme tahtası", en: "Chopping boards", onekler: ["1KKEST"] },
      { tr: "Fırın kabı", en: "Bakeware", onekler: ["1KKEKK"], adla: [{ onek: "1KKASE", adlar: ["tepsi", "sufle"] }] },
      { tr: "Mutfak gereçleri", en: "Kitchen tools", onekler: ["1KSYCK", "1KLMNS"] },
      { tr: "Önlük ve eldiven", en: "Aprons and oven gloves", onekler: ["1KONLK", "1KELDV"] },
    ],
  },
  {
    tr: "Temizlik",
    en: "Cleaning",
    alt: [
      { tr: "Temizlik gereçleri", en: "Cleaning tools", onekler: ["1KTMZL", "1KGRGR", "1KYTHA"] },
      { tr: "Çamaşır bakımı", en: "Laundry care", onekler: ["1KSDET", "1KYMST", "1KLKCK"] },
      { tr: "Çöp kovası", en: "Bins", onekler: ["1KCOPK"] },
    ],
  },
  {
    tr: "Dekorasyon",
    en: "Decor",
    alt: [
      { tr: "Abajur", en: "Lamps", onekler: ["1KABJR"] },
      { tr: "Saat", en: "Clocks", onekler: ["1KSAAT"] },
      { tr: "Mumluk ve fener", en: "Candle holders and lanterns", onekler: ["1KMUML", "1KLEDM", "1KFENE"] },
      { tr: "Biblo ve magnet", en: "Ornaments and magnets", onekler: ["1KBIBL", "1KMGNT"] },
      { tr: "Vazo", en: "Vases", onekler: ["1KVAZO"] },
      { tr: "Çerçeve ve ayna", en: "Frames and mirrors", onekler: ["1KCERV", "1KAYNA"] },
      { tr: "Duvar dekoru ve rüzgar çanı", en: "Wall decor and wind chimes", onekler: ["1KDVRS", "1KRCAN"] },
      { tr: "Kutu, sepet ve düzenleyici", en: "Boxes, baskets and organisers", onekler: ["1KKUTU", "1KSEPT", "1KOGNZ"] },
    ],
  },
  {
    tr: "Halı ve paspas",
    en: "Rugs and mats",
    alt: [
      { tr: "Halı", en: "Rugs", onekler: ["1KHALI"] },
      { tr: "Kapı paspası", en: "Door mats", onekler: ["1KPASS"] },
    ],
  },
  {
    tr: "Mobilya",
    en: "Furniture",
    alt: [{ tr: "Sehpa ve tabure", en: "Side tables and stools", onekler: ["1KSEHP", "1KTBRE"] }],
  },
  {
    tr: "Koku ve bakım",
    en: "Fragrance and care",
    alt: [
      { tr: "Oda kokusu", en: "Home fragrance", onekler: ["1KDFZR", "1KPARF", "1KKOKE"] },
      { tr: "Kokulu mum", en: "Scented candles", onekler: ["1KKMUM"] },
      { tr: "Kolonya ve vücut spreyi", en: "Cologne and body mist", onekler: ["1KKLNY", "1KSPRY"] },
      { tr: "Sabun ve duş jeli", en: "Soap and shower gel", onekler: ["1KSBUN", "1KDJEL"] },
      { tr: "Kişisel bakım", en: "Personal care", onekler: ["1KALTA"] },
    ],
  },
  {
    tr: "Giyim ve seyahat",
    en: "Clothing and travel",
    alt: [
      { tr: "Terlik", en: "Slippers", onekler: ["1KTERL"] },
      { tr: "Valiz", en: "Suitcases", onekler: ["1KVALZ"] },
    ],
  },
];

/** Tanımlı tedarikçi biçimleri (kütük) */
export const TEDARIKCI_BICIMLERI: readonly TedarikciBicimi[] = [
  {
    kod: "madame-coco",
    ad: "Madame Coco",
    sutunlar: {
      faturatarihi: "tarih",
      efaturaserinumarasi: "okunmaz",
      musterifirmaadi: "okunmaz",
      maddekodu: "grupKodu",
      maddeaciklamasi: "ad",
      renkkodu: "okunmaz",
      renkaciklamasi: "renk",
      beden: "beden",
      sku: "sku",
      barkod: "barkod",
      etiket: "listeFiyati",
      kasa: "fiyat",
    },
    imza: ["maddekodu", "maddeaciklamasi", "sku", "barkod", "etiket", "kasa"],
    bosRenk: ["standart"],
    bosBeden: ["."],
    onek: /^(\d+[A-Z]+)/,
    kategoriler: MADAME_COCO_KATEGORILERI,
    aciklama: {
      tr:
        "ad Madde Açıklaması'ndan, grup kodu Madde Kodu'ndan, stok kodu SKU'dan, barkod BARKOD'dan; Renk Açıklaması \"{renk}\", Beden \"{beden}\" " +
        'niteliği olur ("Standart" renk ve "." beden yazılmaz); satış fiyatı KASA\'dan, liste fiyatı ETİKET\'ten ({para}; KASA\'ya eşitse liste ' +
        "fiyatı yok). Fatura Tarihi, E-Fatura Seri Numarası, Müşteri Firma Adı ve Renk Kodu okunmaz (renk kodu stok kodunun içinde)",
      en:
        "name from Madde Aciklamasi, group code from Madde Kodu, SKU from SKU, barcode from BARKOD; Renk Aciklamasi becomes the \"{renk}\" " +
        'attribute and Beden the "{beden}" attribute ("Standart" colour and "." size are left out); selling price from KASA, list price from ' +
        "ETIKET (in {para}; no list price when it equals KASA). The invoice date, invoice number, customer and colour code columns are not read " +
        "(the colour code is part of the SKU)",
    },
  },
];

/** Biçimin kodundan kaydı */
export function tedarikciBicimi(kod: string | null | undefined): TedarikciBicimi | null {
  return TEDARIKCI_BICIMLERI.find((b) => b.kod === kod) ?? null;
}

/** Başlıklar bir tedarikçi biçiminin imzasını taşıyor mu: ilk tutan kayıt, yoksa null */
export function tedarikciBicimiBul(basliklar: readonly (string | null | undefined)[]): TedarikciBicimi | null {
  const anahtarlar = new Set(basliklar.map((b) => baslikAnahtari(b ?? "").anahtar).filter(Boolean));
  return TEDARIKCI_BICIMLERI.find((b) => b.imza.every((k) => anahtarlar.has(k))) ?? null;
}

/** Nitelik adları şubenin dilinde (renk şablonun adıyla; beden sahibin kararıyla "Size" / "Beden") */
export function dokumNitelikAdlari(dil: string | null | undefined): { renk: string; beden: string } {
  return dil === "en" ? { renk: "Colour", beden: "Size" } : { renk: "Renk", beden: "Beden" };
}

/**
 * Grup kodunun önekinden (karışık önekte ürünün adıyla, `adla`) kategori yolu şubenin dilinde ("Banyo > Havlu"); tabloda
 * yoksa null
 */
export function dokumKategorisi(
  bicim: TedarikciBicimi,
  grupKodu: string | null | undefined,
  dil: string | null | undefined,
  urunAdi?: string | null,
): string | null {
  const m = bicim.onek.exec((grupKodu ?? "").trim().toUpperCase());
  if (!m) return null;
  const yol = (k: DokumKategori, a: DokumAltKategori) => (dil === "en" ? `${k.en} > ${a.en}` : `${k.tr} > ${a.tr}`);
  const ad = (urunAdi ?? "").toLocaleLowerCase("tr-TR");
  if (ad) {
    for (const k of bicim.kategoriler) {
      for (const a of k.alt) if (a.adla?.some((x) => x.onek === m[1] && x.adlar.some((w) => ad.includes(w.toLocaleLowerCase("tr-TR"))))) return yol(k, a);
    }
  }
  for (const k of bicim.kategoriler) {
    for (const a of k.alt) if (a.onekler.includes(m[1])) return yol(k, a);
  }
  return null;
}

// ---------------------------------------------------------------- Ön geçiş

/** Kanonik sütunların sırası (taslağın sütun adları; nitelikler şubenin dilindeki adla) */
const KANONIK: readonly Exclude<DokumRolu, "tarih" | "okunmaz">[] = ["barkod", "sku", "grupKodu", "ad", "renk", "beden", "fiyat", "listeFiyati"];

/** Fatura tarihi hücresinin ISO günü (tarih hücresi ya da gg.aa.yyyy, gg/aa/yyyy, yyyy-aa-gg metni); okunamazsa null */
export function dokumTarihi(h: HamHucre): string | null {
  if (h != null && typeof h === "object" && "d" in h) return /^\d{4}-\d{2}-\d{2}/.test(h.d) ? h.d.slice(0, 10) : null;
  if (typeof h !== "string") return null;
  const t = h.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

interface DokumSatiri {
  no: number;
  hucreler: HamHucre[];
  tarih: string | null;
  /** Liste fiyatı satış fiyatına eşitti: seçimden sonra hücreye temizleme işareti ("-") yazılır */
  esit: boolean;
  /** Bu satırla birleşen birebir aynı satırların numaraları */
  birlesen: number[];
}

/** Uyarının değişkenleri: boş tutar (liste fiyatı yok) anahtar olarak yazılmaz, metin onu "(boş)" diye yazar */
function tutarlar(p: Record<string, string | number | null | undefined>): Record<string, string | number> {
  return Object.fromEntries(Object.entries(p).filter((x): x is [string, string | number] => x[1] != null));
}

/** Şablon dosyasındaki temizleme işareti (boş hücre "değiştirme" demektir) */
const TEMIZLE_ISARETI = "-";

/** Hücrenin karşılaştırma metni (kırpılmış görünen metin) */
const karsilastir = (h: HamHucre) => hucreMetni(h).trim();

/** Kod gibi okunan roller (boşluk atılır, büyük harf: `kodYaz`); öbür metinler `metinYaz` ile (iç boşluklar teke iner) */
const KOD_ROLLERI: ReadonlySet<DokumRolu> = new Set(["barkod", "sku", "grupKodu"]);
const METIN_ROLLERI: ReadonlySet<DokumRolu> = new Set(["ad", "renk", "beden"]);

/**
 * Hücrenin, alanın okunduğu biçimdeki karşılaştırma metni: okunan değeri aynı iki hücre aynı metni verir (1250 sayısı ile
 * "1,250.00" metni aynı tutardır; okunamayan tutar yazısıyla karşılaştırılır)
 */
function rolMetni(rol: DokumRolu, h: HamHucre, currency: string | null | undefined): string {
  const m = karsilastir(h);
  if (rol === "fiyat" || rol === "listeFiyati") {
    const t = dosyaTutariOku(h, currency);
    return "deger" in t ? `tutar:${t.deger}` : m;
  }
  if (rol === "sku") return noktasizStokKodu(kodYaz(m) ?? "");
  if (KOD_ROLLERI.has(rol)) return kodYaz(m) ?? "";
  if (METIN_ROLLERI.has(rol)) return metinYaz(m);
  return m;
}

/**
 * Tedarikçi dökümünün ön geçişi: imza tutmazsa `null` (dosya bugünkü yoldan okunur, hiçbir şey değişmez). Tutarsa okunan
 * tablo taslağın girdisine çevrilir: sütunlar kanonik adlarla ("barkod", "sku", "grupKodu", "ad", "nitelik:<Renk>",
 * "nitelik:<Beden>", "fiyat", "listeFiyati"), başlıklar dosyanın özgün başlıkları (hatalı satır dosyası özgün biçimde iner ve
 * yeniden yüklenince yine tanınır), hücreler ham (yorum planda: tarih, bilimsel gösterim, tutar kuralları aynı). Boş renk
 * ve beden değeri boş hücre olur; liste fiyatı satış fiyatına eşitse temizleme işareti ("-") olur (var olan ürünün eski
 * liste fiyatı kalkar). Yinelenen satırlar birleşir (notta sayı), yalnız fiyatta ayrışanlarda en yeni fatura kalır (uyarı).
 * Yeni ürünün kategorisi `yeniKategoriler`'de
 */
export function dokumGirdisi(
  tablo: OkunanTablo,
  o: { dil: string | null | undefined; currency: string | null | undefined },
): { bicim: TedarikciBicimi; girdi: IceGirdi } | { hata: IceSorun } | null {
  const bicim = tedarikciBicimiBul(tablo.basliklar);
  if (!bicim) return null;

  // Sütunlar: rol → dosyadaki sıra; aynı role iki sütun dosya hatası; tanınmayan sütun notta
  // Para sütununun ayracı şablondaki kuralla: boş ya da şubenin para işareti ("KASA (TL)" KES şubesinde dosya hatası)
  const yer = new Map<DokumRolu, number[]>();
  const yokSayilan: string[] = [];
  let paraHatasi: IceSorun | null = null;
  tablo.basliklar.forEach((b, i) => {
    const { anahtar: k, ayrac } = baslikAnahtari(b ?? "");
    if (!k) return;
    const rol = Object.hasOwn(bicim.sutunlar, k) ? bicim.sutunlar[k] : undefined;
    if (rol === undefined) {
      if (!SESSIZ_BASLIKLAR.has(k)) yokSayilan.push((b ?? "").replace(/\s+/g, " ").trim());
      return;
    }
    if ((rol === "fiyat" || rol === "listeFiyati") && ayrac && !paraAyraciGecerli(ayrac, o.currency)) {
      paraHatasi ??= iceSorun("para_birimi_sutun", { param: { sutun: (b ?? "").slice(0, ICE_DEGER_EN_COK), birim: ayrac.slice(0, 20), beklenen: o.currency ?? "" } });
    }
    yer.set(rol, [...(yer.get(rol) ?? []), i]);
  });
  if (paraHatasi) return { hata: paraHatasi };
  for (const [rol, s] of yer) {
    if (rol !== "okunmaz" && s.length > 1) return { hata: iceSorun("cift_sutun", { param: { sutunlar: s.map(sutunHarfi).join(", "), alan: rol } }) };
  }
  const ad = dokumNitelikAdlari(o.dil);
  const roller = KANONIK.filter((r) => yer.has(r));
  const sutunAdi = (r: (typeof KANONIK)[number]) => (r === "renk" ? `nitelik:${ad.renk}` : r === "beden" ? `nitelik:${ad.beden}` : r);
  const bosRenk = new Set(bicim.bosRenk);
  const bosBeden = new Set(bicim.bosBeden);
  const tarihYeri = yer.get("tarih")?.[0];
  const fi = roller.indexOf("fiyat");
  const li = roller.indexOf("listeFiyati");

  // Kanonik hücreler
  const satirlar: DokumSatiri[] = [];
  for (const [no, h] of tablo.satirlar) {
    const hucreler = roller.map((r) => {
      const v = h[yer.get(r)![0]] ?? null;
      if (r === "renk" && v !== null && bosRenk.has(baslikAnahtari(karsilastir(v)).anahtar)) return null;
      if (r === "beden" && v !== null && bosBeden.has(karsilastir(v))) return null;
      return v;
    });
    let esit = false;
    if (fi >= 0 && li >= 0 && hucreler[fi] !== null && hucreler[li] !== null) {
      const f = dosyaTutariOku(hucreler[fi], o.currency);
      const l = dosyaTutariOku(hucreler[li], o.currency);
      if ("deger" in f && "deger" in l && f.deger === l.deger) {
        hucreler[li] = null;
        esit = true;
      }
    }
    if (hucreler.every((x) => x === null)) continue;
    satirlar.push({ no, hucreler, tarih: tarihYeri === undefined ? null : dokumTarihi(h[tarihYeri] ?? null), esit, birlesen: [] });
  }

  // 1. Okunan alanları birebir aynı satırlar birleşir (ilk satır kalır)
  const tekil = new Map<string, DokumSatiri>();
  let yinelenen = 0;
  for (const s of satirlar) {
    const k = JSON.stringify(s.hucreler.map((h, i) => rolMetni(roller[i], h, o.currency)));
    const ilk = tekil.get(k);
    if (!ilk) tekil.set(k, s);
    else {
      yinelenen++;
      ilk.birlesen.push(s.no);
      // En yeni fatura tarihi kalır (sonraki seçim için)
      if (s.tarih && (!ilk.tarih || s.tarih > ilk.tarih)) ilk.tarih = s.tarih;
    }
  }

  // 2. Aynı barkodun (barkodsuzda SKU'nun) yalnız fiyatta ayrışan satırları: en yeni fatura kalır, uyarı
  const fiyatRolleri = new Set(["fiyat", "listeFiyati"]);
  const anahtarYeri = roller.indexOf("barkod") >= 0 ? roller.indexOf("barkod") : roller.indexOf("sku");
  const skuYeri = roller.indexOf("sku");
  const gruplar = new Map<string, DokumSatiri[]>();
  const kalan: DokumSatiri[] = [];
  for (const s of tekil.values()) {
    const k =
      (anahtarYeri >= 0 ? rolMetni(roller[anahtarYeri], s.hucreler[anahtarYeri] ?? null, o.currency) : "") ||
      (skuYeri >= 0 ? rolMetni("sku", s.hucreler[skuYeri] ?? null, o.currency) : "");
    if (!k) kalan.push(s);
    else gruplar.set(k, [...(gruplar.get(k) ?? []), s]);
  }
  const uyarilar: IceSorun[] = [];
  const tutar = (s: DokumSatiri, r: "fiyat" | "listeFiyati"): number | null | undefined => {
    const i = roller.indexOf(r);
    if (i < 0 || s.hucreler[i] === null) return null;
    const t = dosyaTutariOku(s.hucreler[i], o.currency);
    return "deger" in t ? t.deger : undefined;
  };
  for (const grup of gruplar.values()) {
    if (grup.length < 2) {
      kalan.push(...grup);
      continue;
    }
    const oz = (s: DokumSatiri) => JSON.stringify(s.hucreler.map((h, i) => (fiyatRolleri.has(roller[i]) ? null : rolMetni(roller[i], h, o.currency))));
    const tarihler = grup.map((s) => s.tarih);
    const enYeni = [...grup].sort((a, b) => (b.tarih ?? "").localeCompare(a.tarih ?? ""))[0];
    const secilebilir =
      new Set(grup.map(oz)).size === 1 &&
      tarihler.every((t) => t !== null) &&
      new Set(tarihler).size === grup.length &&
      grup.every((s) => tutar(s, "fiyat") !== undefined && tutar(s, "listeFiyati") !== undefined);
    if (!secilebilir) {
      kalan.push(...grup);
      continue;
    }
    kalan.push(enYeni);
    for (const s of grup) {
      if (s === enYeni) continue;
      // Eski faturanın kendisi uyarıda yazar, onunla aynı satırlar kalan satırda
      enYeni.birlesen.push(...s.birlesen);
      uyarilar.push(
        iceSorun("dokum_eski_fatura", {
          satir: enYeni.no,
          sutun: "fiyat",
          param: tutarlar({
            eskiTarih: s.tarih!,
            yeniTarih: enYeni.tarih!,
            eskiFiyat: tutar(s, "fiyat"),
            yeniFiyat: tutar(enYeni, "fiyat"),
            eskiListe: tutar(s, "listeFiyati"),
            yeniListe: tutar(enYeni, "listeFiyati"),
            para: o.currency ?? "",
            eskiSatir: s.no,
          }),
        }),
      );
    }
  }
  kalan.sort((a, b) => a.no - b.no);
  // Eşit liste fiyatı "liste fiyatı yok" demektir: var olan üründeki eski liste fiyatı temizlenir (yeni üründe ve liste
  // fiyatı olmayan üründe değişiklik yok). İşaret seçimden SONRA yazılır: önce yazılsa tutar okunamaz sayılırdı
  for (const s of kalan) if (s.esit) s.hucreler[li] = TEMIZLE_ISARETI;
  uyarilar.sort((a, b) => (a.satir ?? 0) - (b.satir ?? 0));
  if (!kalan.length) return { hata: iceSorun("veri_yok") };

  // 3. Yeni ürünün kategorisi
  const gi = roller.indexOf("grupKodu");
  const ai = roller.indexOf("ad");
  const yeniKategoriler: [number, string][] = [];
  if (gi >= 0) {
    for (const s of kalan) {
      const k = dokumKategorisi(bicim, metinYaz(karsilastir(s.hucreler[gi] ?? null)), o.dil, ai >= 0 ? metinYaz(karsilastir(s.hucreler[ai] ?? null)) : null);
      if (k) yeniKategoriler.push([s.no, k]);
    }
  }

  const notlar: IceSorun[] = [
    ...tablo.notlar,
    iceSorun("dokum_tanindi", { param: { bicim: bicim.kod, ad: bicim.ad, renk: ad.renk, beden: ad.beden, para: o.currency ?? "" } }),
  ];
  if (yinelenen) notlar.push(iceSorun("dokum_yinelenen", { param: { sayi: yinelenen } }));
  if (gi >= 0) notlar.push(iceSorun("dokum_kategori", { param: { bulunan: yeniKategoriler.length, bulunmayan: kalan.length - yeniKategoriler.length } }));
  if (yokSayilan.length) notlar.push(iceSorun("yok_sayilan_sutunlar", { param: { adlar: yokSayilan.slice(0, 20).join(", ") + (yokSayilan.length > 20 ? ", …" : "") } }));

  const birlesenler = kalan.filter((s) => s.birlesen.length).map((s): [number, number[]] => [s.no, s.birlesen.sort((a, b) => a - b)]);
  const girdi: IceGirdi = {
    basliklar: roller.map((r) => tablo.basliklar[yer.get(r)![0]] ?? ""),
    sutunlar: roller.map(sutunAdi),
    satirlar: kalan.map((s) => [s.no, s.hucreler]),
    notlar,
    dokum: bicim.kod,
    ...(yeniKategoriler.length ? { yeniKategoriler } : {}),
    ...(uyarilar.length ? { uyarilar } : {}),
    ...(birlesenler.length ? { birlesenler } : {}),
  };
  if (JSON.stringify(girdi).length > ICE_GIRDI_EN_COK) return { hata: iceSorun("acilmis_cok_buyuk") };
  return { bicim, girdi };
}
