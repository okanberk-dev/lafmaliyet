import "server-only";

import { eq, sql, type SQL } from "drizzle-orm";

import { listIndex, type NamedItem, type NamedList } from "@/lib/named-list";

import { isLockTimeout, PERIOD_BUSY_TEXT, PERIOD_LOCK_TIMEOUT } from "./closed-period";
import { schema as s, type DB } from "./db";
import { UserError } from "./user-error";

/*
 * Ayarlar'da düzenlenen listelerin (fatura kategorileri, hammadde kategorileri, sayım grupları) ortak sunucu parçaları: işlem
 * kilidi ve listenin yazılması. Kuralları her listenin kendi modülündedir.
 *
 * Kilit: listeyi değiştiren işlem (kaydet, sil) özel kilidi, bir kayda listedeki değeri yazan işlem paylaşımlı kilidi alır ve
 * listeyi ondan SONRA okur. Böylece denetim ile yazım arasında satır silinemez: silme açık yazımları bekler ve yeni kaydı
 * sayar; yazım da süren silmeyi bekler ve satırı listede bulamaz. Yazımlar birbirini beklemez. Kayıtlarda yabancı anahtar
 * yoktur, veritabanı bunu kendisi durdurmaz
 */

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Listedeki bir değeri kayda yazan işlemin içinde, liste okunmadan önce */
export async function lockListForWrite(tx: Tx, key: SQL): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${key})`);
}

/** Aynı kilit, beklemeden: liste tam o an değiştiriliyorsa (ya da değiştirmek için bekleyen varsa) false */
export async function tryLockListForWrite(tx: Tx, key: SQL): Promise<boolean> {
  const [r] = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock_shared(${key}) as ok`);
  return r.ok;
}

/** Listeyi değiştiren işlemin başında. Sınırsız beklemez: sırada bekleyen özel kilidin arkasına bütün yazımlar dizilir */
export async function lockListForChange(tx: Tx, key: SQL): Promise<void> {
  await tx.execute(sql.raw(`set local lock_timeout = '${PERIOD_LOCK_TIMEOUT}'`));
  try {
    await tx.execute(sql`select pg_advisory_xact_lock(${key})`);
  } catch (e) {
    if (isLockTimeout(e)) throw new UserError(PERIOD_BUSY_TEXT);
    throw e;
  }
}

/** Listelerin tabloları; ortak sütunları aynı adlı (anahtar, ad, aktiflik, sıra) */
type ListTable = typeof s.invoiceCategories | typeof s.ingredientCategories | typeof s.countGroups;

/**
 * Listenin yeni hâlini yazar: var olan satırın adı, aktifliği ve sırası güncellenir, olmayanı `insert` açar. Adlar yer
 * değiştirirken (A ↔ B) tekil ad kısıtı yarı yolda takılmasın: değişenler önce geçici ada alınır
 */
export async function writeNamedList<T extends NamedItem & { sortOrder: number }>(tx: Tx, table: ListTable, before: NamedList, next: readonly T[], insert: (row: T) => Promise<unknown>): Promise<void> {
  // Üç tablonun bu sütunları aynı türde; birleşim türünü sorgu kurucu kabul etmez
  const t = table as typeof s.ingredientCategories;
  const was = listIndex(before);
  for (const r of next) if (was.has(r.key) && was.get(r.key)!.name !== r.name) await tx.update(t).set({ name: `\u0001${r.key}` }).where(eq(t.key, r.key));
  for (const r of next) {
    if (was.has(r.key)) await tx.update(t).set({ name: r.name, active: r.active, sortOrder: r.sortOrder }).where(eq(t.key, r.key));
    else await insert(r);
  }
}
