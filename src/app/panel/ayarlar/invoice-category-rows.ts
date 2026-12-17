import { cleanCategoryName, type InvoiceCategory, type InvoiceCategoryRole } from "@/lib/invoice-categories";

/** Ayarlar › Fatura kategorileri düzenleyicisinin satırları (saf; docs/PARASUT.md › 4a) */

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

/** Satır: kayıtlıysa `saved`, yeni eklendiyse boş; `id` yalnız ekranın anahtarı */
export interface CategoryRow {
  id: string;
  saved: InvoiceCategoryItem | null;
  name: string;
  role: InvoiceCategoryRole;
  active: boolean;
}

export const rowOf = (c: InvoiceCategoryItem): CategoryRow => ({ id: c.key, saved: c, name: c.name, role: c.role, active: c.active });

/** Ad değişti mi: sunucunun temizlediği hâliyle (sondaki boşluk, çift boşluk, görünmeyen karakter değişiklik değildir) */
export const nameChanged = (r: CategoryRow) => !r.saved || cleanCategoryName(r.name) !== r.saved.name;
const rowChanged = (r: CategoryRow) => nameChanged(r) || r.active !== r.saved!.active;
export const rowsDirty = (rows: readonly CategoryRow[], items: readonly InvoiceCategoryItem[]): boolean =>
  rows.length !== items.length || rows.some((r, i) => rowChanged(r) || r.saved!.key !== items[i].key);

/**
 * Sunucudan yeni liste gelince (kaydet, sil, yenile) yalnız kullanıcının yazmakta olduğunu korur: dokunulmamış ad, aktiflik
 * ve sıra sunucudaki yeni değeri alır (başkasının değişikliği kaydederken geri alınmasın). Kaydedilen yeni satır anahtarını
 * alır, silinen düşer. `prev`: satırların dayandığı önceki liste
 */
export function mergeRows(rows: readonly CategoryRow[], prev: readonly InvoiceCategoryItem[], items: readonly InvoiceCategoryItem[]): CategoryRow[] {
  const byKey = new Map(items.map((c) => [c.key, c]));
  const taken = new Set(rows.flatMap((r) => (r.saved && byKey.has(r.saved.key) ? [r.saved.key] : [])));
  const out: CategoryRow[] = [];
  for (const r of rows) {
    const name = cleanCategoryName(r.name);
    const item = r.saved ? byKey.get(r.saved.key) : items.find((c) => !taken.has(c.key) && c.name === name);
    if (item) {
      taken.add(item.key);
      out.push({
        ...r,
        saved: item,
        role: item.role,
        name: nameChanged(r) && name !== item.name ? r.name : item.name,
        active: r.saved && r.active === r.saved.active ? item.active : r.active,
      });
    } else if (!r.saved) out.push(r);
  }
  for (const c of items) if (!taken.has(c.key)) out.push(rowOf(c));
  // Sıraya dokunulmadıysa (yeni satırlar sonda) sunucunun sırası; dokunulduysa kullanıcınınki
  const held = new Set(rows.map((r) => r.saved?.key));
  const moved = prev.filter((c) => held.has(c.key)).some((c, i) => rows[i].saved?.key !== c.key);
  if (moved) return out;
  const at = new Map(items.map((c, i) => [c.key, i]));
  const place = (r: CategoryRow) => (r.saved ? at.get(r.saved.key)! : items.length);
  return out.sort((a, b) => place(a) - place(b));
}
