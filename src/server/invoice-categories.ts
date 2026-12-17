import "server-only";

import { asc } from "drizzle-orm";
import { cache } from "react";

import { isKnownCategory, type InvoiceCategory } from "@/lib/invoice-categories";

import { schema as s, type DB } from "./db";
import { UserError } from "./user-error";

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
