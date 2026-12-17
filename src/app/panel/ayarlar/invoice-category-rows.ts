import { canDeactivateCategory, cleanCategoryName, isBuiltInCategory, type InvoiceCategory, type InvoiceCategoryRole } from "@/lib/invoice-categories";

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

/** Satırın değişmeyen kimliği: kayıtlıysa kategorinin anahtarı, değilse ekranın anahtarı */
const keyOf = (r: CategoryRow) => r.saved?.key ?? r.id;

/**
 * Sunucudan liste gelince yalnız kullanıcının `prev`den sonra yaptığını korur: o hâlden farklı olmayan ad, aktiflik ve sıra
 * sunucudaki yeni değeri alır (başkasının değişikliği kaydederken geri alınmasın). Kaydedilen yeni satır anahtarını alır,
 * silinen düşer. `prev`: sayfa yenilenince formun dayandığı listenin satırları, kayıt dönünce GÖNDERİLEN satırlar (kayıt
 * sürerken ilk hâline döndürülen değer de bir değişikliktir, uyarısız silinmesin)
 */
export function mergeRows(rows: readonly CategoryRow[], prev: readonly CategoryRow[], items: readonly InvoiceCategoryItem[]): CategoryRow[] {
  const byKey = new Map(items.map((c) => [c.key, c]));
  const before = new Map(prev.map((r) => [keyOf(r), r]));
  const taken = new Set(rows.flatMap((r) => (r.saved && byKey.has(r.saved.key) ? [r.saved.key] : [])));
  const out: CategoryRow[] = [];
  for (const r of rows) {
    const was = before.get(keyOf(r));
    const name = cleanCategoryName(r.name);
    // Yeni satırın kaydı gönderilen adla aranır: ad o arada yeniden değiştirilmiş olabilir
    const wasName = cleanCategoryName((was ?? r).name);
    const item = r.saved ? byKey.get(r.saved.key) : items.find((c) => !taken.has(c.key) && c.name === wasName);
    if (item) {
      taken.add(item.key);
      out.push({
        ...r,
        saved: item,
        role: item.role,
        name: name !== wasName && name !== item.name ? r.name : item.name,
        active: was && r.active === was.active ? item.active : r.active,
      });
    } else if (!r.saved) out.push(r);
  }
  for (const c of items) if (!taken.has(c.key)) out.push(rowOf(c));
  // Sıraya dokunulmadıysa (yeni satırlar sonda) sunucunun sırası; dokunulduysa kullanıcınınki
  const held = new Set(rows.map(keyOf));
  const moved = prev.filter((r) => held.has(keyOf(r))).some((r, i) => keyOf(rows[i]) !== keyOf(r));
  if (moved) return out;
  const at = new Map(items.map((c, i) => [c.key, i]));
  const place = (r: CategoryRow) => (r.saved ? at.get(r.saved.key)! : items.length);
  return out.sort((a, b) => place(a) - place(b));
}

/** Formun durumu: dayandığı liste (kaydederken sunucuya da gider) ve ekrandaki satırlar */
export interface CategoryForm {
  items: readonly InvoiceCategoryItem[];
  rows: readonly CategoryRow[];
}

export const formOf = (items: readonly InvoiceCategoryItem[]): CategoryForm => ({ items, rows: items.map(rowOf) });

/** Sayfa yeni listeyle geldi */
export const syncForm = (f: CategoryForm, items: readonly InvoiceCategoryItem[]): CategoryForm => ({ items, rows: mergeRows(f.rows, f.items.map(rowOf), items) });

/**
 * Kayıt döndü: form kaydedilen listeye hemen dayanır. Eylemin sonucu sayfanın yeni hâlinden önce gelir (aradaki süre sayfanın
 * en yavaş kartı kadar uzar); eski listeye dayanan ikinci kayıt "siz düzenlerken değişti" diye reddedilirdi. Kullanım
 * sayıları sayfayla gelir, o zamana dek eskisi (yeni kategoride sıfır; kullanılanın silinmesini sunucu da durdurur)
 */
export function savedForm(f: CategoryForm, sent: readonly CategoryRow[], list: readonly InvoiceCategory[]): CategoryForm {
  const known = new Map(f.items.map((c) => [c.key, c]));
  const items = list.map(
    (c): InvoiceCategoryItem => ({
      ...(known.get(c.key) ?? { invoices: 0, rules: 0, expenseName: null, builtIn: isBuiltInCategory(c.key), alwaysActive: !canDeactivateCategory(c.key) }),
      ...c,
    }),
  );
  return { items, rows: mergeRows(f.rows, sent, items) };
}

/** Kategori silindi: dayanılan listeden de düşer (sayfa yenilenmeden yapılan kayıt reddedilmesin) */
export const removedForm = (f: CategoryForm, key: string): CategoryForm => ({ items: f.items.filter((c) => c.key !== key), rows: f.rows.filter((r) => r.saved?.key !== key) });
