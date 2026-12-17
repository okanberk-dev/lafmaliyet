import "server-only";

import { asc, eq, sql } from "drizzle-orm";
import { cache } from "react";

import { adoptedValue, cleanListName, foldListName, isListed, listIndex, unlistedByName, type NamedItem, type NamedList, type UnlistedValues } from "@/lib/named-list";
import { findListed, ingredientListNameIssue, NO_COUNT_GROUP, type IngredientListKind } from "@/lib/ingredient-lists";

import { schema as s, type DB } from "./db";
import { lockListForChange, lockListForWrite, tryLockListForWrite, type Tx } from "./named-list";
import { UserError } from "./user-error";

/** Hammadde kategorilerinin ve sayım gruplarının okunması (P6b; src/lib/ingredient-lists.ts) */

/** Listenin tablosu ve hammaddede durduğu sütun */
export const ingredientListTable = (kind: IngredientListKind) => (kind === "kategori" ? s.ingredientCategories : s.countGroups);
export const ingredientListColumn = (kind: IngredientListKind) => (kind === "kategori" ? s.ingredients.category : s.ingredients.countGroup);

const read = (db: Pick<DB, "select">, kind: IngredientListKind): Promise<NamedItem[]> => {
  const t = ingredientListTable(kind);
  return db.select({ key: t.key, name: t.name, active: t.active }).from(t).orderBy(asc(t.sortOrder), asc(t.name));
};

/** Ayarlar'daki sırayla bütün satırlar (pasifler dahil); sunucu çiziminde bir kez okunur */
export const loadIngredientCategories = cache((db: DB) => read(db, "kategori"));
export const loadCountGroups = cache((db: DB) => read(db, "sayim-grubu"));

/**
 * Yalnız gösteren sorgular için hammadde kategorisinin ekrandaki adı (listede olmayan değer kendi adıyla). Sonucu anahtar
 * olarak kullanan (ambalaj, pompa) yer `ingredients.category`yi okur
 */
export const ingredientCategoryName = sql<string>`coalesce((select ${s.ingredientCategories.name} from ${s.ingredientCategories} where ${s.ingredientCategories.key} = ${s.ingredients.category}), ${s.ingredients.category})`;

export interface IngredientLists {
  categories: NamedList;
  groups: NamedList;
}
const readBoth = async (tx: Tx): Promise<IngredientLists> => ({ categories: await read(tx, "kategori"), groups: await read(tx, "sayim-grubu") });

/*
 * İki listenin tek işlem kilidi (ortak kural: src/server/named-list.ts). Hammadde yazan işlem (hammadde formu, "Listeye ekle")
 * paylaşımlı kilidi işlemin İLK işi olarak alır: sonra aldığı kilitleri (sayım listesi, stok defteri, satır) tutan hiçbir işlem
 * bu kilidi beklemez, ölü kilit olmaz. Ayarlar'ın kaydı ve silmesi özel kilidi alır, başka kilit almaz. Formda yazılan yeni
 * kategori listeyi de değiştirir: hammadde kaydı o zaman özel kilitle başlar; bekleme süresi (5 sn) işlemin sonraki satır
 * kilitlerinde de geçerlidir, özel kilit elde uzun beklenmez (çağıran süre dolmasını anlaşılır iletiye çevirir)
 */
const listLock = sql`hashtext('ingredient-lists')`;

/** Hammadde yazan işlemin başında: kilit, sonra iki liste. `adding`: formda yeni kategori yazıldı */
export async function lockedIngredientLists(tx: Tx, { adding = false }: { adding?: boolean } = {}): Promise<IngredientLists> {
  await (adding ? lockListForChange(tx, listLock) : lockListForWrite(tx, listLock));
  return readBoth(tx);
}

/** Ayarlar'da listeyi değiştiren işlemin başında (en çok 5 sn bekler) */
export async function lockIngredientListForChange(tx: Tx, kind: IngredientListKind): Promise<NamedItem[]> {
  await lockListForChange(tx, listLock);
  return read(tx, kind);
}

/**
 * Listede olmayan ama kayıtlarda duran değerler, sade adıyla: hammaddeler ve (sayım grubunda) stok defterinin dondurulmuş
 * açılış ve mühür satırları
 */
export async function unlistedRecordValues(tx: Tx, kind: IngredientListKind, list: NamedList): Promise<UnlistedValues> {
  const column = ingredientListColumn(kind);
  const values = (await tx.selectDistinct({ v: column }).from(s.ingredients)).map((r) => r.v);
  if (kind === "sayim-grubu") values.push(...(await ledgerGroups(tx)));
  return unlistedByName(values, (v) => isListed(list, v));
}

/** Stok defterinin dondurulmuş dönemlerinde (açılış ve mühür özeti) duran sayım grupları: geçmiş dönem o değerle gösterilir */
export async function ledgerGroups(db: Pick<DB, "execute">): Promise<string[]> {
  const p = s.stockLedgerPeriods;
  const lines = (column: typeof p.openingLayers | typeof p.summary) =>
    sql`select l->>'group' as g from ${p}, jsonb_array_elements(case when jsonb_typeof(${column}->'lines') = 'array' then ${column}->'lines' else '[]'::jsonb end) l`;
  const rows = await db.execute<{ g: string | null }>(sql`select distinct g from (${lines(p.openingLayers)} union all ${lines(p.summary)}) x where g is not null`);
  return rows.map((r) => r.g!);
}

const GROUPS_BUSY_TEXT = "Hammadde listeleri şu an düzenleniyor; biraz sonra yeniden deneyin.";
const GROUP_DELETED_TEXT = "Dönem okunurken değişti (bu arada bir sayım grubu silindi); yeniden deneyin.";

/**
 * Stok defterine satır yazan işlemde (açılış dondurma, mühür, yeniden mühür, açılışa ekleme) yazılacak satırların grupları
 * yerinde mi; değilse nedeni (çağıran yazmaz, sonra yeniden dener). Defter kilidinden ÖNCE çağrılır, sıra "Listeye ekle"yle aynı:
 * liste, defter. Paylaşımlı liste kilidi işlem bitene dek durur: grup bundan sonra silinemez, silme bu yazımın satırlarını görür.
 * Kilit beklenmez: liste tam o an düzenleniyorsa defterin toplam bekleme süresine eklenmeden geri dönülür. Listede hiç olmamış eski
 * değer, hammaddede ya da defterde durdukça kendi adıyla yazılır
 */
export async function ledgerGroupsIssue(tx: Tx, lines: Iterable<{ group: string }>): Promise<string | null> {
  if (!(await tryLockListForWrite(tx, listLock))) return GROUPS_BUSY_TEXT;
  const list = await read(tx, "sayim-grubu");
  const unlisted = [...new Set([...lines].map((l) => l.group))].filter((g) => g !== NO_COUNT_GROUP && !isListed(list, g));
  if (!unlisted.length) return null;
  const inUse = await tx.selectDistinct({ g: s.ingredients.countGroup }).from(s.ingredients);
  const known = new Set([...inUse.map((r) => r.g), ...(await ledgerGroups(tx))]);
  return unlisted.every((g) => known.has(g)) ? null : GROUP_DELETED_TEXT;
}

const passiveText = (what: string, name: string) => `“${name}” ${what} pasif; başka birini seçin ya da Ayarlar'dan yeniden açın`;

/**
 * Formdan gelen kategorinin kayda yazılacak değeri. Kaydın bugünkü değeri listede olmasa ya da pasif olsa da kalır. `isNew`:
 * form "yeni kategori" dedi; bu arada aynı adla eklenmişse o seçilir, değilse listenin sonuna eklenir (bu adla kayıtlı eski
 * değer varsa onu üstlenir). "Yeni" demeyen formun değeri listede yoksa az önce silinmiştir: sessizce yeniden açılmaz
 */
export async function resolveIngredientCategory(
  tx: Tx,
  list: NamedList,
  { typed, isNew, current }: { typed: string; isNew: boolean; current: string | null },
): Promise<{ key: string; added: string | null }> {
  if (typed === current) return { key: typed, added: null };
  const found = findListed(list, typed);
  if (found) {
    if (!found.active && found.key !== current) throw new UserError(passiveText("kategorisi", found.name));
    return { key: found.key, added: null };
  }
  if (current !== null && foldListName(typed) === foldListName(current)) return { key: current, added: null };
  if (!isNew) throw new UserError("Seçilen kategori az önce silindi; sayfayı yenileyip yeniden seçin");
  const issue = ingredientListNameIssue("kategori", typed);
  if (issue) throw new UserError(issue);
  const name = cleanListName(typed);
  const key = adoptedValue(await unlistedRecordValues(tx, "kategori", list), name) ?? name;
  await tx.insert(s.ingredientCategories).values({ key, name, sortOrder: sql`(select coalesce(max(${s.ingredientCategories.sortOrder}), 0) + 1 from ${s.ingredientCategories})` });
  return { key, added: name };
}

/**
 * Formdan gelen sayım grubu: boş olabilir; kaydın bugünkü değeri kalır, yeni seçilen listede ve aktif olmalı. Listede olmayan
 * eski değer, hammaddesi varken bugünkü gibi geçer (kullanılmayan grup silinmiştir)
 */
export async function resolveCountGroup(tx: Tx, list: NamedList, chosen: string | null, current: string | null): Promise<string | null> {
  if (chosen === null || chosen === current) return chosen;
  const found = listIndex(list).get(chosen);
  if (!found) {
    const [used] = await tx.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.countGroup, chosen)).limit(1);
    if (!used) throw new UserError("Seçilen sayım grubu az önce silindi; sayfayı yenileyip yeniden seçin");
    return chosen;
  }
  if (!found.active) throw new UserError(passiveText("sayım grubu", found.name));
  return chosen;
}
