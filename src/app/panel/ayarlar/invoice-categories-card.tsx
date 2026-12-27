import { isNotNull, sql } from "drizzle-orm";

import type { Dil } from "@/lib/dil";
import { canDeactivateCategory, isBuiltInCategory } from "@/lib/invoice-categories";
import { getDb, schema as s } from "@/server/db";
import { loadInvoiceCategories } from "@/server/invoice-categories";

import { InvoiceCategoriesEditor } from "./invoice-categories-editor";

/**
 * Ayarlar › Fatura kategorileri (P6a; docs/PARASUT.md › 4a): liste ve her kategorinin kullanıldığı yer sayısı. Liste işletme
 * genelidir, şube seçimi değiştirmez; sayılar da bütün şubelerin kayıtlarıdır (kullanılan kategori silinmez). Kartın metni
 * istemcideki düzenleyicide, kişinin dilinde: `dil` burada kullanılmaz
 */
export async function InvoiceCategoriesCard(_props: { dil?: Dil } = {}) {
  const db = getDb();
  const n = sql<number>`count(*)`.mapWith(Number);
  const [categories, invoices, links, rules] = await Promise.all([
    loadInvoiceCategories(db),
    // Bütün şubelerin faturaları: bir şubede kullanılan kategori öbüründe de silinemez
    db.select({ key: s.invoices.category, n }).from(s.invoices).groupBy(s.invoices.category),
    db.select({ key: s.expenseCategories.invoiceCategory, name: s.expenseCategories.name }).from(s.expenseCategories).where(isNotNull(s.expenseCategories.invoiceCategory)),
    db.select({ key: s.parasutCategoryRules.category, n }).from(s.parasutCategoryRules).groupBy(s.parasutCategoryRules.category),
  ]);
  const invoiceCount = new Map(invoices.map((r) => [r.key, r.n]));
  const ruleCount = new Map(rules.map((r) => [r.key, r.n]));
  const linkName = new Map(links.map((r) => [r.key, r.name]));
  return (
    <InvoiceCategoriesEditor
      categories={categories.map((c) => ({
        ...c,
        invoices: invoiceCount.get(c.key) ?? 0,
        rules: ruleCount.get(c.key) ?? 0,
        expenseName: linkName.get(c.key) ?? null,
        builtIn: isBuiltInCategory(c.key),
        alwaysActive: !canDeactivateCategory(c.key),
      }))}
    />
  );
}
