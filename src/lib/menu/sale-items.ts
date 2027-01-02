import { branchPriceAt, ownBranchPriceAt, type BranchPriceRule } from "@/lib/prices/branch";
import { toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";

/**
 * Satış kalemi (docs/planlar/kasa-menu-panelden.md §2.2): kasada ve müşteri yüzünde tek ürün olan şey (M ve L birlikte).
 * Panelde boylar `products` satırıdır; kalem onları `products.sale_item_id` ile toplar. Saf modül: satırları kaleme
 * gruplama (geri doldurma göçü 0106 ile aynı kural), yuva (M / L) kuralı, satırın kalemini seçme (eşitleme,
 * src/server/menu/sale-items.ts › syncSaleItems) ve şubenin listesi ile şubedeki fiyat (src/lib/prices/branch.ts ›
 * branchPriceAt). Şubenin listesini kasanın menü ucu okur (`GET /api/panel/pos/menu`, src/server/asilpos/menu.ts).
 */

export const SALE_ITEM_ORIGINS = ["panel", "site", "uzaktan", "kasa"] as const;
export type SaleItemOrigin = (typeof SALE_ITEM_ORIGINS)[number];
/** Bir kalemin en çok bu kadar satırı olur: M ya da Tek satırı ve L satırı */
export const SALE_ITEM_MAX_ROWS = 2;

export type ProductSize = "M" | "L" | "Tek";

/** Kalem kuralının okuduğu `products` alanları */
export interface SaleRow {
  id: number;
  name: string;
  size: ProductSize;
  siteMenuId: string | null;
  siteMenuSlot?: SiteMenuSlot | null;
}

/**
 * Satırın grubu (göç 0106'in `GROUP BY`'ı): bağlı satır sitedeki kalemin kimliğiyle; bağsız satır adıyla, Tek satırı
 * aynı adın M ve L'sinden ayrı.
 */
export function saleGroupKey(row: SaleRow): string {
  if (row.siteMenuId) return `site:${row.siteMenuId}`;
  return `panel:${row.size === "Tek" ? "tek" : "ml"}:${row.name}`;
}

export interface SaleGroup<T extends SaleRow> {
  key: string;
  siteMenuId: string | null;
  rows: T[];
}

/** Satırları kaleme gruplar; gruplar ilk satırlarının kimliği sırasıyla (göçün kimlik sırası) */
export function groupSaleRows<T extends SaleRow>(rows: readonly T[]): SaleGroup<T>[] {
  const groups = new Map<string, SaleGroup<T>>();
  for (const r of [...rows].sort((a, b) => a.id - b.id)) {
    const key = saleGroupKey(r);
    const g = groups.get(key) ?? { key, siteMenuId: r.siteMenuId, rows: [] };
    g.rows.push(r);
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** Kalemin "ana" satırı (adı ve kategorisi ondan): M ya da Tek satırı, yoksa L; eşitlikte küçük kimlik */
export function leadRow<T extends SaleRow>(rows: readonly T[]): T | null {
  return [...rows].sort((a, b) => Number(a.size === "L") - Number(b.size === "L") || a.id - b.id)[0] ?? null;
}

/**
 * Satırların kalemdeki yuvası: bağlı satır sitedeki yuvasıyla; bağsız satırda M ya da Tek satırı M, L satırı L. Bağsız
 * kalemin tek satırı L ise kalemin tek fiyatıdır (M yuvası). Aynı yuvaya iki satır düşerse ikincisi yok sayılır.
 */
export function slotRows<T extends SaleRow>(rows: readonly T[]): { M: T | null; L: T | null } {
  const out: { M: T | null; L: T | null } = { M: null, L: null };
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  for (const r of sorted) {
    const slot: SiteMenuSlot = r.siteMenuId ? (r.siteMenuSlot ?? (r.size === "L" ? "L" : "M")) : r.size === "L" ? "L" : "M";
    if (!out[slot]) out[slot] = r;
  }
  if (!out.M && out.L && !out.L.siteMenuId) return { M: out.L, L: null };
  return out;
}

// ---------------------------------------------------------------- Satırın kalemi (eşitleme)

/** Eşitlemenin gördüğü kalem: kimliği, site bağı ve şu an bağlı satırları */
export interface SaleItemState<T extends SaleRow = SaleRow> {
  id: number;
  siteMenuId: string | null;
  archived: boolean;
  rows: T[];
}

export type SaleItemChoice =
  /** Satır kaleminde kalır */
  | { kind: "stay" }
  /** Var olan başka bir kaleme geçer */
  | { kind: "move"; to: number }
  /** Kalemin öbür satırı da aynı bağda (ya da satır tek başına): kalem satırın yeni site bağını alır (kimlik korunur) */
  | { kind: "retarget"; siteMenuId: string | null }
  /** Yeni kalem açılır */
  | { kind: "new" };

/** Satır bu kaleme uyar mı: bağlı satırda aynı site kalemi; bağsız satırda aynı ad, bağsız, yuvası boş (Tek tek başına) */
export function fitsSaleItem(row: SaleRow, item: SaleItemState): boolean {
  if (item.archived) return false;
  const others = item.rows.filter((r) => r.id !== row.id);
  if (row.siteMenuId) return item.siteMenuId === row.siteMenuId;
  if (item.siteMenuId !== null) return false;
  if (!others.every((o) => !o.siteMenuId && o.name === row.name)) return false;
  if (row.size === "Tek") return others.length === 0;
  return others.length < SALE_ITEM_MAX_ROWS && others.every((o) => o.size !== "Tek" && o.size !== row.size);
}

/**
 * Satırın kalemi (geri doldurmanın kuralı, yazımdan sonra): kalemine uyuyor ve kalemde başka satır varsa kalır; uyan başka
 * bir kalem varsa ona geçer (bağlı satırda aynı site kalemi; bağsızda aynı adın öbür boyu); kaleminde tek başınaysa kalır;
 * kalemin bütün satırları aynı yeni bağdaysa (ya da satır tek başınaysa) kalem yeni bağı alır; yoksa yeni kalem. Böylece M
 * ve L birlikte ya da ayrı ayrı bağlanıp çözülse de tek kalemde kalır ya da birleşir.
 */
export function chooseSaleItem(row: SaleRow, current: SaleItemState | null, candidates: readonly SaleItemState[]): SaleItemChoice {
  const live = current !== null && !current.archived ? current : null;
  const others = live ? live.rows.filter((r) => r.id !== row.id) : [];
  const alone = live !== null && others.length === 0;
  if (live && fitsSaleItem(row, live) && !alone) return { kind: "stay" };
  const other = [...candidates].sort((a, b) => a.id - b.id).find((c) => c.id !== current?.id && fitsSaleItem(row, c));
  if (other) return { kind: "move", to: other.id };
  if (live && fitsSaleItem(row, live)) return { kind: "stay" };
  if (live && others.every((o) => o.siteMenuId === row.siteMenuId) && fitsSaleItem(row, { ...live, siteMenuId: row.siteMenuId })) {
    return { kind: "retarget", siteMenuId: row.siteMenuId };
  }
  return { kind: "new" };
}

// ---------------------------------------------------------------- Şubenin listesi

export interface SaleItemRecord {
  id: number;
  name: string;
  categoryId: number | null;
  kdvRate: number | null;
  isService: boolean;
  imageKey: string | null;
  /** Panelde elle verilen görselin adresi (`image_url`); verilmezse yok */
  imageUrl?: string | null;
  siteMenuId: string | null;
  rev: number;
  archivedAt: Date | string | null;
  /** Menüden kaldırıldı, her şube (P10; `menu_removed_at`): kasaya `onMenu: false` gider. Verilmezse menüde */
  menuRemovedAt?: Date | string | null;
  /** Kalemin son değiştiği an (kasaya giden alanlar; touchSaleItems da yazar) */
  updatedAt?: Date | string | null;
}

export interface SaleItemBranchRecord {
  saleItemId: number;
  onMenu: boolean;
  customerMenu: boolean;
  sortOrder: number | null;
  /** Yalnız bu şubeyi değiştiren yazımların sayacı (göç 0107; yoksa 0): kasaya giden `rev` kalemin rev'i + bu */
  rev?: number;
}

export interface SaleItemPriceRecord {
  saleItemId: number;
  priceMinor: number | null;
  priceMinorL: number;
  effectiveFrom: Date | string;
}

export interface SaleProductRecord extends SaleRow {
  saleItemId: number | null;
  /** Taban fiyat, TL (KDV dahil) */
  price: number;
  active: boolean;
}

export interface BranchMenuItem {
  id: number;
  name: string;
  categoryId: number | null;
  kdvRate: number | null;
  isService: boolean;
  imageKey: string | null;
  /** Panelde elle verilen görselin adresi; yoksa null (kasaya giden görsel: src/lib/menu/urun-gorseli.ts › kasaGorseli) */
  imageUrl: string | null;
  siteMenuId: string | null;
  /** Bu şubenin kasasına giden sürüm: kalemin `rev`'i + şubenin satırının `rev`'i (yalnız o şubeyi değiştiren yazımlar) */
  rev: number;
  /** Şubenin menüsünde (kalem arşivliyse ya da menüden kaldırılmışsa false) */
  onMenu: boolean;
  customerMenu: boolean;
  sortOrder: number | null;
  /** M (ya da tek boy) ve L satırı */
  productId: number;
  productIdL: number | null;
  /** O anda şubedeki fiyat, kuruş; L yoksa 0 */
  priceMinor: number;
  priceMinorL: number;
  /** Geçerli şube fiyatı satırının anı; taban geçerliyse null */
  priceFrom: string | null;
  /** Kalemin son değiştiği an (ISO); bilinmiyorsa null */
  updatedAt: string | null;
}

export interface BranchMenu {
  items: BranchMenuItem[];
  /**
   * Listeye giremeyen kalemler: satırı yok, bağlı kalemin M satırı yok ya da (yalnız `ownPricesOnly`) şubenin o anda
   * yürürlükte kendi fiyatı yok
   */
  skipped: { id: number; reason: "no_rows" | "no_main_row" | "no_branch_price" }[];
}

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : v);

/**
 * Şubenin satış kalemleri ve `t` anındaki fiyatları: şubede satırı olan her kalem (menüden kaldırılan da, `onMenu`
 * false), taban fiyat kalemin satırlarından (`products.price`, kuruşa `toMinor`), şube fiyatı şubenin yürürlükteki
 * satırından (branchPriceAt). Sıra: şubedeki sıra (boşlar sonda), ad, kimlik.
 *
 * `ownPricesOnly` (para birimi ana para birimi olmayan şube; P9): taban Türk lirasıdır, o şubenin parasıyla satılamaz.
 * Kalem yalnız şubenin yürürlükteki kendi fiyatıyla girer; kendi fiyatı yoksa (ya da "Taban fiyata dön" satırı
 * yürürlükteyse) `no_branch_price` ile düşer, L'si kendi fiyatı olmayan (tabanı izleyen) kalem yalnız M'siyle girer.
 * Lira tabanı şilin diye kasaya gitmez. Ana para birimli şubede (Tuzla, Marina) bayrak verilmez, liste bugünkü gibi
 */
export function branchMenu(input: {
  items: readonly SaleItemRecord[];
  branchRows: readonly SaleItemBranchRecord[];
  prices: readonly SaleItemPriceRecord[];
  products: readonly SaleProductRecord[];
  at: Date;
  ownPricesOnly?: boolean;
}): BranchMenu {
  const items = new Map(input.items.map((i) => [i.id, i]));
  const rowsOf = new Map<number, SaleProductRecord[]>();
  for (const p of input.products) if (p.saleItemId !== null) rowsOf.set(p.saleItemId, [...(rowsOf.get(p.saleItemId) ?? []), p]);
  const pricesOf = new Map<number, BranchPriceRule[]>();
  for (const r of input.prices)
    pricesOf.set(r.saleItemId, [...(pricesOf.get(r.saleItemId) ?? []), { priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: iso(r.effectiveFrom) }]);
  const out: BranchMenu = { items: [], skipped: [] };
  for (const b of input.branchRows) {
    const item = items.get(b.saleItemId);
    if (!item) continue;
    const rows = rowsOf.get(item.id) ?? [];
    // Son satırı silinen kalem arşivlenir, şube satırı kalır (src/server/menu/sale-items.ts › retireEmptySaleItems):
    // satılacak bir şey yok, eksik sayılmaz
    if (!rows.length && item.archivedAt !== null) continue;
    if (!rows.length) {
      out.skipped.push({ id: item.id, reason: "no_rows" });
      continue;
    }
    const slots = slotRows(rows);
    if (!slots.M) {
      out.skipped.push({ id: item.id, reason: "no_main_row" });
      continue;
    }
    const base = { priceMinor: toMinor(slots.M.price), priceMinorL: slots.L ? toMinor(slots.L.price) : 0 };
    const rules = pricesOf.get(item.id) ?? [];
    let price = branchPriceAt(base, rules, input.at.getTime());
    let productIdL = slots.L?.id ?? null;
    if (input.ownPricesOnly) {
      // Yabancı para birimli şube: yalnız şubenin kendi satırı; tabana düşen M kalemi düşürür, tabanı izleyen L düşer
      const own = ownBranchPriceAt(rules, input.at.getTime());
      if (!own) {
        out.skipped.push({ id: item.id, reason: "no_branch_price" });
        continue;
      }
      const priceMinorL = base.priceMinorL > 0 && own.priceMinorL > 0 ? own.priceMinorL : 0;
      price = { priceMinor: own.priceMinor, priceMinorL, from: own.from };
      if (!priceMinorL) productIdL = null;
    }
    out.items.push({
      id: item.id,
      name: item.name,
      categoryId: item.categoryId,
      kdvRate: item.kdvRate,
      isService: item.isService,
      imageKey: item.imageKey,
      imageUrl: item.imageUrl ?? null,
      siteMenuId: item.siteMenuId,
      rev: item.rev + (b.rev ?? 0),
      onMenu: b.onMenu && item.archivedAt === null && !item.menuRemovedAt,
      customerMenu: b.customerMenu,
      sortOrder: b.sortOrder,
      productId: slots.M.id,
      productIdL,
      priceMinor: price.priceMinor,
      priceMinorL: price.priceMinorL,
      priceFrom: price.from,
      updatedAt: item.updatedAt ? iso(item.updatedAt) : null,
    });
  }
  out.items.sort(
    (a, b) =>
      (a.sortOrder ?? Number.POSITIVE_INFINITY) - (b.sortOrder ?? Number.POSITIVE_INFINITY) || a.name.localeCompare(b.name, "tr") || a.id - b.id,
  );
  return out;
}
