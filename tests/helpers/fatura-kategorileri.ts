// Fatura kategorilerinin testlerdeki listesi: göç 0141'in tohumu (canlının ilk listesi), SQL'in kendisinden okunur. Ortak
// hesabının kategori adı testlere yazılmaz; rolüyle bulunur (docs/PARASUT.md › 4a).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { INVOICE_CATEGORY_ROLES, isSeparateRole, type InvoiceCategory, type InvoiceCategoryRole } from "../../src/lib/invoice-categories";

const sql = readFileSync(join(__dirname, "../../drizzle/0141_fatura_kategorileri.sql"), "utf8");

/** Tohumun satırları, tablodaki sırayla */
export const SEED_CATEGORIES: readonly InvoiceCategory[] = [...sql.matchAll(/^\t\('([^']+)', '([^']+)', '(\w+)', (\d+)\)/gm)]
  .map((m) => ({ key: m[1], name: m[2], role: m[3] as InvoiceCategoryRole, active: true, order: Number(m[4]) }))
  .sort((a, b) => a.order - b.order)
  .map(({ key, name, role, active }) => ({ key, name, role, active }));

if (SEED_CATEGORIES.length !== 13 || SEED_CATEGORIES.some((c) => !INVOICE_CATEGORY_ROLES.includes(c.role))) throw new Error("0141 tohumu okunamadı");

/** Eski sabitlerin karşılıkları: bütün kategoriler, mal alışları, kafe dışı sayılanlar */
export const INVOICE_CATEGORIES = SEED_CATEGORIES.map((c) => c.key);
export const GOODS_CATEGORIES = SEED_CATEGORIES.filter((c) => c.role === "mal").map((c) => c.key);
export const SEPARATE_CATEGORIES = SEED_CATEGORIES.filter((c) => isSeparateRole(c.role)).map((c) => c.key);
/** Ortak hesabı rolündeki kategorinin kayıtlardaki değeri */
export const PARTNER_CATEGORY = SEED_CATEGORIES.find((c) => c.role === "ortak_hesabi")!.key;
