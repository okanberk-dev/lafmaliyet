import "server-only";

import { asc, sql } from "drizzle-orm";
import { cache } from "react";

import { isKnownCategory, type InvoiceCategory } from "@/lib/invoice-categories";

import { isLockTimeout, PERIOD_BUSY_TEXT, PERIOD_LOCK_TIMEOUT } from "./closed-period";
import { schema as s, type DB } from "./db";
import { UserError } from "./user-error";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Fatura kategorilerinin okunması (P6a; src/lib/invoice-categories.ts). Sorgu koşulları: src/server/invoice-category-where.ts */
const read = (db: Pick<DB, "select">): Promise<InvoiceCategory[]> => {
  const c = s.invoiceCategories;
  return db.select({ key: c.key, name: c.name, role: c.role, active: c.active }).from(c).orderBy(asc(c.sortOrder), asc(c.name));
};

/** Ayarlar'daki sırayla bütün kategoriler (pasifler dahil); sunucu çiziminde bir kez okunur */
export const loadInvoiceCategories = cache((db: DB) => read(db));
/** İşlemin içinden okuma (bellek yok) */
export const readInvoiceCategories = read;

/**
 * Yazılacak kategoriler listede mi: formdan gelen değer tablodaki bir anahtar olmalı (pasif de olur: kaydın bugünkü
 * kategorisi, "Geri al"). Değilse `message`; listeyi döner
 */
export async function assertInvoiceCategories(db: Pick<DB, "select">, keys: Iterable<string>, message = "Kategori seçin"): Promise<InvoiceCategory[]> {
  const cats = await read(db);
  for (const k of keys) if (!isKnownCategory(cats, k)) throw new UserError(message);
  return cats;
}

/*
 * Kategori listesinin işlem kilidi: listeyi değiştiren işlem (kaydet, sil) özel kilidi, bir kayda kategori yazan işlem
 * paylaşımlı kilidi alır ve listeyi ondan SONRA okur. Böylece denetim ile yazım arasında kategori silinemez: silme açık
 * yazımları bekler ve yeni kaydı sayar; yazım da süren silmeyi bekler ve kategoriyi listede bulamaz. Yazımlar birbirini
 * beklemez. Kayıtlarda yabancı anahtar yoktur (docs/PARASUT.md › 4a), veritabanı bunu kendisi durdurmaz.
 *
 * Sıra sabittir: önce kapalı ay kilidi (closed-period.ts; ikisini birden alan işlemde), sonra kategori kilidi, sonra
 * faturanın ve öbür kayıtların satır kilitleri. Şubenin para kilidi (para.ts, `key share`) yazıcıları bekletmediği için
 * kategori kilidinden önce de sonra da alınabilir. Listeyi değiştiren işlem kategori kilidinden başka kilit almaz (kapalı ay
 * kilidi dahil): elinde kilit tutarken beklemediği için ölü kilit olmaz
 */
const listLock = sql`hashtext('invoice-categories')`;

/** Kategori yazan işlemin içinde: paylaşımlı kilit, sonra assertInvoiceCategories */
export async function lockedInvoiceCategories(tx: Tx, keys: Iterable<string> = [], message = "Seçilen kategori az önce silindi; sayfayı yenileyip yeniden seçin"): Promise<InvoiceCategory[]> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${listLock})`);
  return assertInvoiceCategories(tx, keys, message);
}

/** Listeyi değiştiren işlemin başında. Sınırsız beklemez: sırada bekleyen özel kilidin arkasına bütün fatura yazımları dizilir */
export async function lockInvoiceCategoriesForChange(tx: Tx): Promise<InvoiceCategory[]> {
  await tx.execute(sql.raw(`set local lock_timeout = '${PERIOD_LOCK_TIMEOUT}'`));
  try {
    await tx.execute(sql`select pg_advisory_xact_lock(${listLock})`);
  } catch (e) {
    if (isLockTimeout(e)) throw new UserError(PERIOD_BUSY_TEXT);
    throw e;
  }
  return read(tx);
}
