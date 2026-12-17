import { canDeactivateCategory, isBuiltInCategory, type InvoiceCategory, type InvoiceCategoryRole } from "@/lib/invoice-categories";

import { listFormOps, type ListForm, type ListRow } from "./list-rows";

/** Ayarlar › Fatura kategorileri düzenleyicisinin satırları (saf; docs/PARASUT.md › 4a): ortak form satırına rol eklenir */

export interface InvoiceCategoryItem extends InvoiceCategory {
  /** Kullanıldığı yerler: fatura ve Paraşüt kuralı sayısı, bağlı olduğu Aylık harcamalar kategorisi */
  invoices: number;
  rules: number;
  expenseName: string | null;
  /** Kodun anahtarıyla bildiği kategori: silinmez */
  builtIn: boolean;
  /** Yeni faturalar buraya yazılır: pasife alınmaz */
  alwaysActive: boolean;
}

export interface CategoryRow extends ListRow<InvoiceCategoryItem> {
  role: InvoiceCategoryRole;
}
export type CategoryForm = ListForm<InvoiceCategoryItem, CategoryRow>;

export const rowOf = (c: InvoiceCategoryItem): CategoryRow => ({ id: c.key, saved: c, name: c.name, role: c.role, active: c.active });

export const categoryForm = listFormOps<InvoiceCategoryItem, CategoryRow, InvoiceCategory>(rowOf, (c) => ({
  invoices: 0,
  rules: 0,
  expenseName: null,
  builtIn: isBuiltInCategory(c.key),
  alwaysActive: !canDeactivateCategory(c.key),
  ...c,
}));
export const { mergeRows, formOf, syncForm, savedForm, removedForm } = categoryForm;
export { nameChanged, rowsDirty } from "./list-rows";
