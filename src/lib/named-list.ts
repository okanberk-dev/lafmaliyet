/**
 * Ayarlar'da düzenlenen sıralı listelerin ortak kuralları (fatura kategorileri, hammadde kategorileri, sayım grupları). Saf
 * modül; istemci de kullanır.
 *
 * - `key` kayıtlarda duran değerdir ve hiç değişmez; `name` ekranda ve raporda görünen addır. Ad değişince kayıtlara dokunulmaz.
 * - Pasif satır yeni seçimde önerilmez; kaydı olan yerinde kalır.
 * - Listede olmayan değer (eski kayıt) kendi adıyla görünür.
 */

import { ayarListesiMetin } from "./ayar-listesi-metin";
import type { Dil } from "./dil";

export interface NamedItem {
  key: string;
  name: string;
  active: boolean;
}
/** Sıralı liste (Ayarlar'daki sıra) */
export type NamedList = readonly NamedItem[];

export const LIST_NAME_MAX = 60;

/** Görünmeyen karakterler (sıfır genişlik, yumuşak tire, yön işareti…): yapıştırılan adda kalır, iki ad ekranda aynı görünürdü */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** Adın kaydedilen hâli: görünmeyen karakterler ayıklanır, iç boşluklar teke iner, baştaki ve sondaki boşluk gider */
export const cleanListName = (name: string): string => name.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();

/** İki yazım aynı ad mı ("Kırtasiye" = "kirtasiye"): büyük/küçük harf, aksan, fazla boşluk ve görünmeyen karakter sayılmaz */
export const foldListName = (name: string): string =>
  cleanListName(
    name
      .toLocaleLowerCase("tr-TR")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/ı/g, "i"),
  );

/**
 * Adın sorunu (yoksa null): boş, uzun, harf ya da rakamla başlamayan ve tablo programlarında joker ya da işleç sayılan
 * karakterli ad olmaz. Kaydedilecek hâline (cleanListName) bakılır; satır sonu ve öbür denetim karakterleri boşluğa
 * çevrilmez, reddedilir. `tur`: "kategori" → "Kategori adı gerekli"
 */
export function listNameIssue(name: string, tur: "kategori" | "grup", dil: Dil = "tr"): string | null {
  const m = ayarListesiMetin(dil).ad;
  const { ad, adda } = m[tur];
  const t = cleanListName(name);
  if (!t) return m.gerekli(ad);
  if (t.length > LIST_NAME_MAX) return m.uzun(ad, LIST_NAME_MAX);
  if (!/^[\p{L}\p{N}]/u.test(t)) return m.harfle(ad);
  if (/[*?~<>="]/.test(t) || /\p{Cc}/u.test(name.trim())) return m.isaret(adda);
  return null;
}

/** Liste başına anahtar → satır (aynı liste binlerce kayıtta sorulur) */
const indexes = new WeakMap<NamedList, ReadonlyMap<string, NamedItem>>();
export function listIndex<T extends NamedItem>(list: readonly T[]): ReadonlyMap<string, T> {
  let m = indexes.get(list);
  if (!m) indexes.set(list, (m = new Map(list.map((c) => [c.key, c]))));
  return m as ReadonlyMap<string, T>;
}

/** Ekranda ve raporda görünen ad; listede olmayan değer kendi adıyla */
export const listName = (list: NamedList, key: string): string => listIndex(list).get(key)?.name ?? key;
export const isListed = (list: NamedList, key: string): boolean => listIndex(list).has(key);

// ---------------------------------------------------------------- Kaydın denetimleri (sunucu eylemleri)

/** Formun dayandığı liste bugünkü listeyle aynı mı: sıra, ad ve aktiflik */
export const sameList = (a: NamedList, b: NamedList): boolean => a.length === b.length && a.every((c, i) => c.key === b[i].key && c.name === b[i].name && c.active === b[i].active);

/** Form bütün listeyi mi gönderdi: eksik, iki kez gelen ya da tanınmayan anahtarla liste yarım yazılmaz */
export const isWholeList = (keys: readonly string[], list: NamedList): boolean => keys.length === list.length && new Set(keys).size === keys.length && keys.every((k) => isListed(list, k));

/** İki kez yazılan ad (yazım farkı sayılmaz); yoksa undefined */
export function repeatedName(names: readonly string[]): string | undefined {
  const seen = new Set<string>();
  return names.find((name) => {
    const f = foldListName(name);
    if (seen.has(f)) return true;
    seen.add(f);
    return false;
  });
}

/** Ad başka bir satırın kayıtlardaki değeriyse (ilk adı) o satır: iki satır birbirine karışmasın. Değişmeyen ad sorulmaz */
export const firstNameOwner = <T extends NamedItem>(list: readonly T[], was: T | null, name: string): T | undefined =>
  was?.name === name ? undefined : list.find((c) => c.key !== was?.key && foldListName(c.key) === foldListName(name));

/** Listede olmayan değerler, sade adlarıyla; aynı ada düşen birden çok yazım sıralı (seçim belirli olsun) */
export type UnlistedValues = ReadonlyMap<string, readonly string[]>;
export function unlistedByName(values: Iterable<unknown>, isListedValue: (value: string) => boolean): UnlistedValues {
  const out = new Map<string, string[]>();
  for (const v of [...new Set(values)].filter((x): x is string => typeof x === "string" && x !== "" && !isListedValue(x)).sort()) {
    const f = foldListName(v);
    out.set(f, [...(out.get(f) ?? []), v]);
  }
  return out;
}

/**
 * Yeni satırın adıyla kayıtlarda duran eski değer (satır onu üstlenir, kayıtlar listeye girer); yoksa undefined. Önce birebir
 * yazılan ("Meyve" ve "meyve" ikisi de duruyorsa yazılan), yoksa yazım farkıyla ilki
 */
export function adoptedValue(values: UnlistedValues, name: string): string | undefined {
  const same = values.get(foldListName(name));
  return same?.find((v) => v === name) ?? same?.find((v) => cleanListName(v) === cleanListName(name)) ?? same?.[0];
}

/** Listenin sırası değişti mi (yeni satırlar sayılmaz) */
export const orderChanged = (before: NamedList, next: readonly { key: string }[]): boolean => next.filter((r) => isListed(before, r.key)).some((r, i) => r.key !== before[i].key);
