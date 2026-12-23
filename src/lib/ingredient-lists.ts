/**
 * Hammadde kategorileri ve sayım grupları (P6b; docs/AYARLAR.md › Hammadde kategorileri ve sayım grupları): listeler
 * `ingredient_categories` ve `count_groups` tablolarında, Ayarlar'da düzenlenir. Saf modül; istemci de kullanır. Sunucudaki
 * okuma src/server/ingredient-lists.ts, ortak liste kuralları named-list.ts.
 *
 * - Hammaddede duran değer (`category`, `count_group`) satırın anahtarıdır ve değişmez; ekranda adı görünür. Kodun özel
 *   davrandığı satırlar (ambalaj, pompa, varsayılanlar) anahtarla tanınır: adı değişse de davranışı değişmez.
 * - Kategori malzemenin ne olduğudur (Hammaddeler, reçete, raporlar); sayım grubu sayım listesindeki yeridir. İkisi ayrı
 *   listedir, aralarında kayıtlı bağ yoktur: yeni malzemede grup, kategorinin en çok kullanılan grubundan önerilir
 *   (groupForCategory); sayımda "Listeye ekle" kategoriyi grubun en sık kategorisinden alır (groupDefaults).
 * - Sayım ekranında gruplar malzemelerin sırasıyla dizilir; listenin sırası seçim listelerinin sırasıdır.
 */

import { PACKAGING_CATEGORY, PACKAGING_COUNT_GROUP } from "./constants";
import type { Dil } from "./dil";
import { foldListName, isListed, listIndex, listName, listNameIssue, type NamedItem, type NamedList } from "./named-list";
import { PUREE_CATEGORY, SYRUP_CATEGORY } from "./recipe-pump";

/** Kategorisi seçilmemiş ya da bulunamayan malzemenin yeri: formun varsayılanı, "Listeye ekle"nin yedeği */
export const OTHER_INGREDIENT_CATEGORY = "Diğer";
/** Kategorisinden grubu çıkmayan malzemeye önerilen sayım grubu */
export const OTHER_COUNT_GROUP = "DİĞER GIDA ÜRÜNLERİ";
/** Sayım grubu boş kalemlerin sayım listesindeki başlığı (engine.ts stockSheet): listede satırı yoktur, grup adı olamaz */
export const NO_COUNT_GROUP = "DİĞER";

const seed = (keys: readonly string[]): NamedItem[] => keys.map((key) => ({ key, name: key, active: true }));

/**
 * İlk listeler (göç 0142'nin tohumu). Canlıda liste hep tablodan gelir; bunlar yalnız listesi verilmemiş veri kümesinin
 * (motorun saf kullanımı: testler, betikler) varsayılanı
 */
export const SEED_INGREDIENT_CATEGORIES: NamedList = seed([
  "Kahve",
  "Süt",
  SYRUP_CATEGORY,
  PUREE_CATEGORY,
  "Toz",
  "Dondurma",
  "Tatlı",
  "Atıştırmalık",
  "Şişe İçecek",
  PACKAGING_CATEGORY,
  OTHER_INGREDIENT_CATEGORY,
]);
export const SEED_COUNT_GROUPS: NamedList = seed([
  PACKAGING_COUNT_GROUP,
  "KAHVE & ÇAY",
  "SÜT ÜRÜNLERİ & DONDURMA",
  "SOS / ŞURUP / PÜRE",
  "TOZ ÜRÜNLER",
  "TATLILAR",
  "SANDVİÇ & ATIŞTIRMALIK",
  "İÇECEKLER (şişe)",
  OTHER_COUNT_GROUP,
]);

/** Veri kümesinin listeleri; listesiz kümede ilk listeler */
export const datasetIngredientCategories = (ds: { ingredientCategories?: NamedList }): NamedList => ds.ingredientCategories ?? SEED_INGREDIENT_CATEGORIES;
export const datasetCountGroups = (ds: { countGroups?: NamedList }): NamedList => ds.countGroups ?? SEED_COUNT_GROUPS;

// ---------------------------------------------------------------- Ayarlar'daki düzenleme

/** İki liste aynı kurallarla düzenlenir; `kind` hangisi olduğunu söyler */
export const INGREDIENT_LIST_KINDS = ["kategori", "sayim-grubu"] as const;
export type IngredientListKind = (typeof INGREDIENT_LIST_KINDS)[number];

/** Kodun anahtarıyla özel davrandığı satırlar ve nedeni: silinemez */
const BUILT_IN: Record<IngredientListKind, ReadonlyMap<string, string>> = {
  kategori: new Map([
    [PACKAGING_CATEGORY, "Ambalaj fireden ayrı tutulur ve reçetede ambalaj sayılır"],
    [SYRUP_CATEGORY, "Reçetede şurup pompasıyla ölçülür"],
    [PUREE_CATEGORY, "Reçetede püre pompasıyla ölçülür"],
    [OTHER_INGREDIENT_CATEGORY, "Kategorisi belli olmayan malzeme buraya yazılır"],
  ]),
  "sayim-grubu": new Map([
    [PACKAGING_COUNT_GROUP, "Alış KDV'si ambalaj oranıyla önerilir"],
    [OTHER_COUNT_GROUP, "Grubu belli olmayan malzemeye bu grup önerilir"],
  ]),
};
/** Kod bu satırlara kendisi yazar (formun varsayılanı, "Listeye ekle"nin yedeği): pasif de olamaz */
const ALWAYS_ACTIVE: Record<IngredientListKind, string> = { kategori: OTHER_INGREDIENT_CATEGORY, "sayim-grubu": OTHER_COUNT_GROUP };

/** Yerleşik satırın nedeni ("Reçetede püre pompasıyla ölçülür"); yerleşik değilse null */
export const builtInReason = (kind: IngredientListKind, key: string): string | null => BUILT_IN[kind].get(key) ?? null;
export const canDeactivateListItem = (kind: IngredientListKind, key: string): boolean => ALWAYS_ACTIVE[kind] !== key;

/** Adın sorunu (yoksa null): ortak ad kuralı; sayım grubu, grupsuz kalemlerin başlığının adını alamaz */
export function ingredientListNameIssue(kind: IngredientListKind, name: string): string | null {
  if (kind === "kategori") return listNameIssue(name, { label: "Kategori adı", inName: "Kategori adında" });
  const issue = listNameIssue(name, { label: "Grup adı", inName: "Grup adında" });
  if (issue) return issue;
  if (foldListName(name) === foldListName(NO_COUNT_GROUP)) return `“${NO_COUNT_GROUP}” sayımda grubu boş kalemlerin başlığı; başka bir ad yazın`;
  return null;
}

// ---------------------------------------------------------------- Liste üzerinde sorular

/** Formdaki seçenekler: aktif olanlar ve (pasif ya da listede olmasa da) kaydın bugünkü değeri */
export function selectableItems(list: NamedList, current?: string | null): NamedItem[] {
  const out = list.filter((c) => c.active || c.key === current);
  if (current && !isListed(list, current)) out.push({ key: current, name: current, active: false });
  return out;
}

/** Yeni seçimde önerilebilir mi: listede pasif olan önerilmez; listede olmayan eski değer bugünkü gibi önerilir */
export const canSuggest = (list: NamedList, key: string): boolean => listIndex(list).get(key)?.active ?? true;

/**
 * Yazılan metnin listedeki satırı: önce kayıtlardaki değeri ya da adı aynen, sonra yazım farkıyla adı, en son ilk adı
 * ("Süt", adı "Süt ürünleri" olmuş Süt'tür). İki satır birbirinin adını ya da ilk adını taşıyamaz (Ayarlar'ın kuralı)
 */
export function findListed(list: NamedList, typed: string): NamedItem | undefined {
  const exact = list.find((c) => c.key === typed) ?? list.find((c) => c.name === typed);
  if (exact) return exact;
  const f = foldListName(typed);
  if (!f) return undefined;
  return list.find((c) => foldListName(c.name) === f) ?? list.find((c) => foldListName(c.key) === f);
}

/** Kategorinin sırası (Ayarlar'daki sıra; listede olmayanlar sona) */
export const listOrder = (list: NamedList, key: string): number => {
  const i = orders(list).get(key);
  return i === undefined ? list.length : i;
};
const orderCache = new WeakMap<NamedList, ReadonlyMap<string, number>>();
function orders(list: NamedList): ReadonlyMap<string, number> {
  let m = orderCache.get(list);
  if (!m) orderCache.set(list, (m = new Map(list.map((c, i) => [c.key, i]))));
  return m;
}

/** Listenin sırasıyla tekil değerler (listede olmayanlar sonda, geldikleri sırayla) */
export const sortByList = (list: NamedList, keys: Iterable<string>): string[] => [...new Set(keys)].sort((a, b) => listOrder(list, a) - listOrder(list, b));

/** Sayım grubunun ekrandaki adı; grupsuz kalemlerin başlığı ("DİĞER") kendi adıyla */
export const countGroupName = (groups: NamedList, key: string | null | undefined, dil: Dil = "tr"): string =>
  key && !(dil === "en" && key === NO_COUNT_GROUP) ? listName(groups, key) : dil === "en" ? "OTHER" : NO_COUNT_GROUP;
