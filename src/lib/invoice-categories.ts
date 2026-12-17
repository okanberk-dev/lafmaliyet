/**
 * Fatura kategorileri (P6a; docs/PARASUT.md › 4. Kategori): liste `invoice_categories` tablosunda, Ayarlar › Fatura
 * kategorileri'nde düzenlenir. Saf modül; istemci de kullanır. Sunucudaki okuma src/server/invoice-categories.ts.
 *
 * - `key` kayıtlarda duran değerdir (fatura, Aylık harcamalar'ın bağlı kategorisi, Paraşüt kuralı) ve hiç değişmez;
 *   `name` ekranda ve raporda görünen addır. Ad değişince kayıtlara dokunulmaz: eski faturalar raporda aynı yerde kalır.
 * - `role` kategorinin gelir-giderdeki yerini söyler. Kod kategoriyi adıyla değil rolüyle tanır; "kafe dışı" ve "ortak
 *   hesabı" faturaları kafenin toplamlarına, gelir-giderine ve mal maliyetine girmez.
 * - Pasif kategori yeni seçimde önerilmez; kaydı olan raporda yerinde kalır.
 * - Listede olmayan değer (eski kayıt) gider rolüyle ve kendi adıyla sayılır.
 */

import { COMMISSION_CATEGORY } from "./constants";

/** Rollerin sırası formdaki sıradır; `komisyon` yalnız yerleşik Komisyon kategorisinindir */
export const INVOICE_CATEGORY_ROLES = ["mal", "gider", "komisyon", "kafe_disi", "ortak_hesabi"] as const;
export type InvoiceCategoryRole = (typeof INVOICE_CATEGORY_ROLES)[number];

export const INVOICE_CATEGORY_ROLE_LABEL: Record<InvoiceCategoryRole, string> = {
  mal: "Mal alışı",
  gider: "Gider",
  komisyon: "Komisyon",
  kafe_disi: "Kafe dışı",
  ortak_hesabi: "Ortak hesabı",
};

export interface InvoiceCategory {
  key: string;
  name: string;
  role: InvoiceCategoryRole;
  active: boolean;
}
/** Sıralı liste (Ayarlar'daki sıra) */
export type InvoiceCategories = readonly InvoiceCategory[];

/** Yeni faturanın varsayılan kategorisi ve "Diğer": kod bu anahtarlara yazar, pasif olamaz */
export const DEFAULT_INVOICE_CATEGORY = "Hammadde & İçecek";
export const OTHER_INVOICE_CATEGORY = "Diğer";
/** "Temizlik & Sarf": kuralsız ama sınıflanmış sarf ve temizlik malzemesi (src/lib/invoice-split.ts) */
export const SUPPLIES_CATEGORY = "Temizlik & Sarf";

const builtIn = (key: string, role: InvoiceCategoryRole): InvoiceCategory => ({ key, name: key, role, active: true });

/**
 * Kodun anahtarıyla bildiği kategoriler (eşitlemenin tahminleri, "hammadde değil" nedenlerinin yerleri): silinemez,
 * pasife alınabilir. Aynı zamanda listesi verilmemiş veri kümesinin (motorun saf kullanımı) varsayılanı; canlıda liste hep
 * tablodan gelir. Ortak hesabının kategorisi burada yoktur: adı sahibin yazdığı addır, yalnız veritabanında durur
 */
export const BUILT_IN_INVOICE_CATEGORIES: InvoiceCategories = [
  builtIn(DEFAULT_INVOICE_CATEGORY, "mal"),
  builtIn("Tatlı & Hazır Ürün", "mal"),
  builtIn("Ambalaj", "mal"),
  builtIn("Kira & AVM", "gider"),
  builtIn("Kuruluş & Demirbaş", "gider"),
  builtIn("Yazılım & POS", "gider"),
  builtIn("Reklam & Tabela", "gider"),
  builtIn("Hizmet", "gider"),
  builtIn(COMMISSION_CATEGORY, "komisyon"),
  builtIn("Karaoke box", "kafe_disi"),
  builtIn(SUPPLIES_CATEGORY, "gider"),
  builtIn(OTHER_INVOICE_CATEGORY, "gider"),
];
const BUILT_IN_KEYS: ReadonlySet<string> = new Set(BUILT_IN_INVOICE_CATEGORIES.map((c) => c.key));
/** Kod bu kategorilere kendisi yazar (formun varsayılanı, eşitlemenin komisyonu ve tahminsiz faturası) */
const ALWAYS_ACTIVE_KEYS: ReadonlySet<string> = new Set([DEFAULT_INVOICE_CATEGORY, COMMISSION_CATEGORY, OTHER_INVOICE_CATEGORY]);

export const isBuiltInCategory = (key: string) => BUILT_IN_KEYS.has(key);
export const canDeactivateCategory = (key: string) => !ALWAYS_ACTIVE_KEYS.has(key);

/**
 * Veri kümesinin listesi. Yükleyici (src/server/data/dataset.ts) tablodan hep koyar; listesiz küme yalnız motorun saf
 * kullanımında (testler, betikler) olur ve yerleşik kategorilerle hesaplanır
 */
export const datasetCategories = (ds: { invoiceCategories?: InvoiceCategories }): InvoiceCategories => ds.invoiceCategories ?? BUILT_IN_INVOICE_CATEGORIES;

// ---------------------------------------------------------------- Ayarlar'daki düzenleme

/** Yeni kategoride seçilebilen roller: komisyon yalnız yerleşik Komisyon'undur (eşitleme komisyonu oraya yazar) */
export const NEW_CATEGORY_ROLES: readonly InvoiceCategoryRole[] = ["gider", "mal", "kafe_disi", "ortak_hesabi"];
export const CATEGORY_NAME_MAX = 60;
/** "Mal alımları" hızlı süzgeci (Faturalar, ?kategori=mal): mal maliyeti sayılan kategoriler; kategori adı olamaz */
export const GOODS_FILTER = "mal";

/** Görünmeyen karakterler (sıfır genişlik, yumuşak tire, yön işareti…): yapıştırılan adda kalır, iki ad ekranda aynı görünürdü */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** Adın kaydedilen hâli: görünmeyen karakterler ayıklanır, iç boşluklar teke iner, baştaki ve sondaki boşluk gider */
export const cleanCategoryName = (name: string): string => name.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();

/** İki yazım aynı ad mı ("Kırtasiye" = "kirtasiye"): büyük/küçük harf, aksan, fazla boşluk ve görünmeyen karakter sayılmaz */
export const foldCategoryName = (name: string): string =>
  cleanCategoryName(
    name
      .toLocaleLowerCase("tr-TR")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/ı/g, "i"),
  );

/**
 * Adın sorunu (yoksa null): boş, uzun, harf ya da rakamla başlamayan ve çalışma kitabının toplam formüllerinde (SUMIFS)
 * joker ya da işleç sayılan karakterli ad olmaz. Kaydedilecek hâline (cleanCategoryName) bakılır; satır sonu ve öbür denetim
 * karakterleri boşluğa çevrilmez, reddedilir
 */
export function categoryNameIssue(name: string): string | null {
  const t = cleanCategoryName(name);
  if (!t) return "Kategori adı gerekli";
  if (t.length > CATEGORY_NAME_MAX) return `Kategori adı en çok ${CATEGORY_NAME_MAX} karakter olabilir`;
  if (!/^[\p{L}\p{N}]/u.test(t)) return "Kategori adı harf ya da rakamla başlamalı";
  if (/[*?~<>="]/.test(t) || /\p{Cc}/u.test(name.trim())) return 'Kategori adında * ? ~ < > = " kullanılamaz';
  if (foldCategoryName(t) === GOODS_FILTER) return "“mal” adı süzgeçte kullanılıyor; daha açık bir ad yazın";
  return null;
}

// ---------------------------------------------------------------- Liste üzerinde sorular

/** Liste başına anahtar → kategori (aynı liste binlerce faturada sorulur) */
const indexes = new WeakMap<InvoiceCategories, ReadonlyMap<string, InvoiceCategory>>();
function indexOf(cats: InvoiceCategories): ReadonlyMap<string, InvoiceCategory> {
  let m = indexes.get(cats);
  if (!m) indexes.set(cats, (m = new Map(cats.map((c) => [c.key, c]))));
  return m;
}

const SEPARATE_ROLES: readonly InvoiceCategoryRole[] = ["kafe_disi", "ortak_hesabi"];
export const isSeparateRole = (role: InvoiceCategoryRole) => SEPARATE_ROLES.includes(role);

/** Kategorinin rolü; listede olmayan değer gider (kafenin faturasıdır, mal alışı sayılmaz) */
export const categoryRole = (cats: InvoiceCategories, key: string): InvoiceCategoryRole => indexOf(cats).get(key)?.role ?? "gider";
/** Ekranda ve raporda görünen ad; listede olmayan değer kendi adıyla */
export const categoryName = (cats: InvoiceCategories, key: string): string => indexOf(cats).get(key)?.name ?? key;
export const isKnownCategory = (cats: InvoiceCategories, key: string): boolean => indexOf(cats).has(key);
/** Mal alışı: gelir-giderde mal maliyeti (Yemeksepeti, AVM vb. "komisyon"dur) */
export const isGoodsCategory = (cats: InvoiceCategories, key: string): boolean => categoryRole(cats, key) === "mal";
/** Kafe dışı ve ortak hesabı: kafenin mal maliyetine, gelir-gidere ve toplamlarına girmez; kalemleri stoğa sayılmaz */
export const isSeparateCategory = (cats: InvoiceCategories, key: string): boolean => isSeparateRole(categoryRole(cats, key));
/** Aylık harcamalar'da bir gidere bağlanabilen kategori: mal alışı, komisyon ve kafe dışı hariç (onların yeri belli) */
export const isMappableCategory = (cats: InvoiceCategories, key: string): boolean => categoryRole(cats, key) === "gider";

const rows = (cats: InvoiceCategories, keep: (c: InvoiceCategory) => boolean) => cats.filter(keep).map((c) => c.key);
export const goodsCategoryKeys = (cats: InvoiceCategories): string[] => rows(cats, (c) => c.role === "mal");

/** Formdaki seçenekler: aktif olanlar ve (pasif ya da listede olmasa da) kaydın bugünkü kategorisi */
export function selectableCategories(cats: InvoiceCategories, current?: string | null): InvoiceCategory[] {
  const out = cats.filter((c) => c.active || c.key === current);
  if (current && !isKnownCategory(cats, current)) out.push({ key: current, name: current, role: "gider", active: false });
  return out;
}

/** Aktif mal kategorilerinin adları: "Kategorisini A, B ya da C yapın" metinlerinde (seçilebilenler) */
export const goodsCategoryNames = (cats: InvoiceCategories): string[] => cats.filter((c) => c.role === "mal" && c.active).map((c) => c.name);

/**
 * Rapor satırlarının kategorileri (Faturalar'ın özeti, çalışma kitabı): listenin sırasıyla aktif olanlar (boşsa da) ve
 * kaydı olan pasifler, sonra listede olmayan değerler (ilk görüldükleri sırada)
 */
export function reportCategories(cats: InvoiceCategories, used: Iterable<string>): string[] {
  const seen = new Set(used);
  const out = rows(cats, (c) => c.active || seen.has(c.key));
  for (const k of seen) if (!isKnownCategory(cats, k)) out.push(k);
  return out;
}

/** "Mal maliyeti = A + B"nin adları: tutara giren bütün mal kategorileri, faturası olan pasifler de (çalışma kitabıyla aynı küme) */
export const goodsCostNames = (cats: InvoiceCategories, used: Iterable<string>): string[] =>
  reportCategories(cats, used)
    .filter((k) => isGoodsCategory(cats, k))
    .map((k) => categoryName(cats, k));
