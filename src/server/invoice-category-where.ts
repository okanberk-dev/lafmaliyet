import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { OTHER_INVOICE_CATEGORY, SUPPLIES_CATEGORY } from "@/lib/invoice-categories";

import { schema as s } from "./db";

/**
 * Fatura kategorisinin sorgu koşulları (P6a; src/lib/invoice-categories.ts): rol tablodan alt sorguyla okunur. Liste önceden
 * yüklenmez, "kafe dışı" işaretlenen yeni kategori bütün sorgularda aynı anda sayılmaz olur. Okuma yapmaz, yalnız koşul
 * kurar; eşitleme ve betikler de kullanır (src/server/invoice-scope.ts gibi).
 */
const keysOfRole = (roles: SQL) => sql`(select ${s.invoiceCategories.key} from ${s.invoiceCategories} where ${s.invoiceCategories.role} in (${roles}))`;
const SEPARATE = sql`'kafe_disi', 'ortak_hesabi'`;

/** Kafenin faturası: kafe dışı ve ortak hesabı kategorileri hariç (listede olmayan değer kafenindir) */
export const cafeCategory = (category: AnyPgColumn): SQL => sql`${category} not in ${keysOfRole(SEPARATE)}`;
/** Mal alışı kategorisi */
export const goodsCategory = (category: AnyPgColumn): SQL => sql`${category} in ${keysOfRole(sql`'mal'`)}`;
/** Kalemi hammaddeye bağlanmaya aday kategori (src/lib/invoice-linking.ts isLinkableCategory ile aynı küme) */
export const linkableCategory = (category: AnyPgColumn): SQL => sql`(${goodsCategory(category)} or ${category} in (${SUPPLIES_CATEGORY}, ${OTHER_INVOICE_CATEGORY}))`;
