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

import { ayarListesiMetin } from "./ayar-listesi-metin";
import { COMMISSION_CATEGORY } from "./constants";
import type { Dil } from "./dil";
import { cleanListName, foldListName, isListed, LIST_NAME_MAX, listIndex, listName, listNameIssue, type NamedItem } from "./named-list";

/** Rollerin sırası formdaki sıradır; `komisyon` yalnız yerleşik Komisyon kategorisinindir */
export const INVOICE_CATEGORY_ROLES = ["mal", "gider", "komisyon", "kafe_disi", "ortak_hesabi"] as const;
export type InvoiceCategoryRole = (typeof INVOICE_CATEGORY_ROLES)[number];

/** Kategorinin gelir-giderdeki yeri; işlem geçmişine Türkçesi yazılır, ekranda okuyanın diliyle (invoiceCategoryRoleLabel) */
export const INVOICE_CATEGORY_ROLE_LABEL: Record<InvoiceCategoryRole, string> = ayarListesiMetin.tr.rol;
export const invoiceCategoryRoleLabel = (role: InvoiceCategoryRole, dil: Dil = "tr"): string => ayarListesiMetin(dil).rol[role];

export interface InvoiceCategory extends NamedItem {
  role: InvoiceCategoryRole;
}
/** Sıralı liste (Ayarlar'daki sıra) */
export type InvoiceCategories = readonly InvoiceCategory[];

/** Yeni faturanın varsayılan kategorisi ve "Diğer": kod bu anahtarlara yazar, pasif olamaz */
export const DEFAULT_INVOICE_CATEGORY = "Hammadde & İçecek"; // dil-sabit: kayıtlı değer
export const OTHER_INVOICE_CATEGORY = "Diğer"; // dil-sabit: kayıtlı değer
/** "Temizlik & Sarf": kuralsız ama sınıflanmış sarf ve temizlik malzemesi (src/lib/invoice-split.ts) */
export const SUPPLIES_CATEGORY = "Temizlik & Sarf"; // dil-sabit: kayıtlı değer

const builtIn = (key: string, role: InvoiceCategoryRole): InvoiceCategory => ({ key, name: key, role, active: true });

/**
 * Kodun anahtarıyla bildiği kategoriler (eşitlemenin tahminleri, "hammadde değil" nedenlerinin yerleri): silinemez,
 * pasife alınabilir. Aynı zamanda listesi verilmemiş veri kümesinin (motorun saf kullanımı) varsayılanı; canlıda liste hep
 * tablodan gelir. Ortak hesabının kategorisi burada yoktur: adı sahibin yazdığı addır, yalnız veritabanında durur. dil-sabit-blok: kayıtlı değerler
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
export const CATEGORY_NAME_MAX = LIST_NAME_MAX;
/** "Mal alımları" hızlı süzgeci (Faturalar, ?kategori=mal): mal maliyeti sayılan kategoriler; kategori adı olamaz */
export const GOODS_FILTER = "mal";

/** Adın kaydedilen hâli ve iki yazımın aynı ad olup olmadığı (src/lib/named-list.ts, öbür listelerle ortak) */
export const cleanCategoryName = cleanListName;
export const foldCategoryName = foldListName;

/** Adın sorunu (yoksa null): ortak ad kuralı (listNameIssue) ve süzgeçte kullanılan "mal" adı */
export function categoryNameIssue(name: string, dil: Dil = "tr"): string | null {
  const issue = listNameIssue(name, "kategori", dil);
  if (issue) return issue;
  if (foldCategoryName(name) === GOODS_FILTER) return ayarListesiMetin(dil).ad.suzgec(GOODS_FILTER);
  return null;
}

// ---------------------------------------------------------------- Liste üzerinde sorular

const SEPARATE_ROLES: readonly InvoiceCategoryRole[] = ["kafe_disi", "ortak_hesabi"];
export const isSeparateRole = (role: InvoiceCategoryRole) => SEPARATE_ROLES.includes(role);

/** Kategorinin rolü; listede olmayan değer gider (kafenin faturasıdır, mal alışı sayılmaz) */
export const categoryRole = (cats: InvoiceCategories, key: string): InvoiceCategoryRole => listIndex(cats).get(key)?.role ?? "gider";
/** Ekranda ve raporda görünen ad; listede olmayan değer kendi adıyla */
export const categoryName = (cats: InvoiceCategories, key: string): string => listName(cats, key);
export const isKnownCategory = (cats: InvoiceCategories, key: string): boolean => isListed(cats, key);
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
