// Hammadde formunun saf yardımcıları (istemci formu ve testler kullanır).

import { countFactor } from "@/lib/calc/engine";
import type { Settings } from "@/lib/calc/types";
import { DEFAULT_SETTINGS, groupVatRate, PACKAGING_CATEGORY, PACKAGING_COUNT_GROUP } from "@/lib/constants";
import { num } from "@/lib/format";
import { canSuggest, findListed, ingredientListNameIssue, OTHER_COUNT_GROUP } from "@/lib/ingredient-lists";
import { foldListName, listName, type NamedItem, type NamedList } from "@/lib/named-list";

/** Silmeyi engelleyen geçmiş kayıt sayıları */
export interface IngredientDeps {
  counts: number;
  purchases: number;
  links: number;
  /** Zayi / ikram kayıtları (silinirse geçmiş ayların zayi maliyeti ve kayıtlı tüketimi 0'a düşerdi) */
  waste: number;
  /** Şubelerin kritik stok eşikleri (birim değişince söylenir; src/lib/ingredient-unit.ts) */
  thresholds?: number;
  /** Son 90 günün zayi / ikram kayıtları (birim değişince söylenir) */
  recentWaste?: number;
}

/** Silmeyi engelleyen geçmiş: "2 sayım, 1 alım miktarı, 3 zayi / ikram" (boşsa null) */
export function historyText(d: IngredientDeps): string | null {
  const parts = [
    d.counts ? `${num(d.counts)} sayım` : "",
    d.purchases ? `${num(d.purchases)} alım miktarı` : "",
    d.links ? `${num(d.links)} Paraşüt eşleştirmesi` : "",
    d.waste ? `${num(d.waste)} zayi / ikram` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** Karşılaştırma anahtarı: büyük/küçük harf, Türkçe harf ve boşluk/noktalama farkı sayılmaz ("AEM/Mipak" = "AEM / Mipak") */
export const looseKey = (v: string) =>
  v
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Yazılan değer listedeki bir değerle aynı ama farklı yazılmışsa o değer (ör. "kaldı" → "Kaldi") */
export function nearMatch(value: string, list: string[]): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  if (list.includes(v)) return undefined;
  const k = looseKey(v);
  return list.find((x) => looseKey(x) === k);
}

/**
 * Kategori alanında yazılanın kategorisi; yoksa undefined (yeni kategori). Dokunulmamış alan kaydın bugünkü değeridir:
 * listede olmayan eski değer, listedeki bir adın başka yazımı olsa da ("kahve") kaydederken değişmez
 */
export function typedCategoryItem(categories: NamedList, typed: string, current?: string): NamedItem | undefined {
  const own = current !== undefined ? { key: current, name: listName(categories, current), active: true } : undefined;
  if (own && typed === own.name) return own;
  return findListed(categories, typed) ?? (own && foldListName(typed) === foldListName(own.name) ? own : undefined);
}

/** Kategori alanının durumu: kayda giden değer, hata ve ipuçları */
export interface CategoryField {
  /** Kayda giden: tanınan kategorinin değeri, değilse yazılan ad */
  category: string;
  /** Yazılan ad yeni kategori olarak gider; sunucu seçilmiş ama az önce silinmiş kategoriyi bundan ayırır */
  categoryNew: boolean;
  error: string | null;
  /** Hata "Ekle"ye basılmadan görünür (pasif kategori, kurala uymayan ad) */
  errorNow: boolean;
  /** Başka yazılmış bilinen ad ("Onu kullan") */
  near: string | undefined;
  /** "Yeni kategori … oluşturulur" */
  creates: boolean;
}

/** `names`: önerilen adlar; `current`: düzenlenen malzemenin kategorisi */
export function categoryField(categories: NamedList, value: string, names: string[], current?: string): CategoryField {
  const typed = value.trim();
  const item = typedCategoryItem(categories, typed, current);
  const near = nearMatch(value, names);
  const passive = item && !item.active && item.key !== current ? `“${item.name}” pasif; başka bir kategori seçin ya da Ayarlar › Hammadde kategorileri'nden açın` : null;
  // Tanınmayan ad yeni kategori olur: sunucudaki ad kuralı burada da söylenir
  const badName = typed && !item ? ingredientListNameIssue("kategori", typed) : null;
  return {
    category: item?.key ?? typed,
    categoryNew: !item,
    error: typed ? (passive ?? badName) : "Kategori yazın ya da listeden seçin",
    errorNow: passive !== null || badName !== null,
    near,
    creates: typed !== "" && !item && !near && !badName && !names.includes(typed),
  };
}

/**
 * Yeni malzemede yazılan kategoriye göre sayım grubu ve KDV önerilir: kategorinin kayıttaki değeri. Başka yazım ve ilk ad da
 * tanınır; pasif ya da henüz tanınmayan adda undefined (öneri değişmez)
 */
export function suggestionCategory(categories: NamedList, value: string, names: string[]): string | undefined {
  const typed = value.trim();
  const item = typedCategoryItem(categories, typed);
  if (item) return item.active ? item.key : undefined;
  return names.includes(typed) ? typed : undefined;
}

/**
 * Kategorinin en sık kullanılan sayım grubu (yeni malzemede öneri); eşitlikte `groups`taki (Ayarlar › Sayım grupları) sıra.
 * Pasif grup önerilmez
 */
export function groupForCategory(rows: { category: string; countGroup: string | null }[], category: string, groups: NamedList): string {
  const at = (key: string) => groups.findIndex((g) => g.key === key);
  const tally = new Map<string, number>();
  for (const r of rows) if (r.category === category && r.countGroup && canSuggest(groups, r.countGroup)) tally.set(r.countGroup, (tally.get(r.countGroup) ?? 0) + 1);
  let best = "";
  let n = 0;
  for (const [g, c] of tally) if (c > n || (c === n && at(g) < at(best))) [best, n] = [g, c];
  return best || (category === PACKAGING_CATEGORY && canSuggest(groups, PACKAGING_COUNT_GROUP) ? PACKAGING_COUNT_GROUP : OTHER_COUNT_GROUP);
}

/** Sayım gruplarının olağan alış KDV'si (Ayarlar › Oranlar: ambalaj ve gıda) */
export type GroupVatRates = Pick<Settings, "alisKdvAmbalaj" | "alisKdvGida">;

/** Yeni malzemeye önerilen Alış KDV'si: sayım grubunun olağan oranı (Ayarlar; elle değiştirilebilir) */
export const vatForGroup = (group: string, rates: GroupVatRates = DEFAULT_SETTINGS) => groupVatRate(rates, group);

/** "1 KG = 1.000 gr" (sayım listesinde nasıl girileceği) */
export const countUnitHint = (countUnit: string, unit: string) => (countUnit ? `Sayımda 1 ${countUnit} = ${num(countFactor(countUnit))} ${unit}` : "Sayım listesinde görünmez");
