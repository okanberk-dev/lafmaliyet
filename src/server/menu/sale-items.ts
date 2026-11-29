import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import {
  branchMenu,
  chooseSaleItem,
  leadRow,
  type BranchMenu,
  type SaleItemOrigin,
  type SaleItemState,
  type SaleRow,
} from "@/lib/menu/sale-items";
import { getDb, schema as s } from "@/server/db";

/**
 * Satış kalemi, sunucu tarafı (docs/planlar/kasa-menu-panelden.md §2.2–2.3; saf kurallar src/lib/menu/sale-items.ts).
 *
 * - `loadBranchMenu(şube, an)`: şubenin kalemleri ve o andaki fiyatları. Yalnız okur; bugün hiçbir ekran ve uç
 *   çağırmaz (kasanın menü ucu P2'de).
 * - `syncSaleItems(tx, ürünler)`: ürün satırı açılınca, bağlanınca, bağı kalkınca, adı / boyu / kategorisi değişince
 *   satırın kalemini geri doldurmanın kuralıyla eşitler (göç 0105). Yazımın işleminde çağrılır; ekranın gördüğü hiçbir
 *   değeri değiştirmez. Kalem silinmez: satırı kalmayan kalem `archived_at` alır, site bağı boşalır.
 */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type ReadDb = Pick<ReturnType<typeof getDb>, "select">;

/** Kalem eşitlemesinin kilidi: iki yazım aynı adın iki boyunu aynı anda ayrı kaleme koymasın */
const SALE_ITEMS_LOCK = sql`select pg_advisory_xact_lock(hashtext('sale-items'))`;

const rowColumns = {
  id: s.products.id,
  name: s.products.name,
  size: s.products.size,
  categoryId: s.products.categoryId,
  siteMenuId: s.products.siteMenuId,
  siteMenuSlot: s.products.siteMenuSlot,
  saleItemId: s.products.saleItemId,
};
type Row = SaleRow & { categoryId: number; saleItemId: number | null };

/** Sitenin son listesinin kopyasındaki ad (integration_state › menu_site_items); yoksa null */
async function siteItemName(tx: Tx, siteMenuId: string): Promise<string | null> {
  const rows = await tx.execute<{ name: string | null }>(sql`
    select nullif(btrim(e ->> 'name'), '') as name
    from integration_state st,
      jsonb_array_elements(case when jsonb_typeof(st.value -> 'items') = 'array' then st.value -> 'items' else '[]'::jsonb end) e
    where st.key = 'menu_site_items' and e ->> 'id' = ${siteMenuId}
    limit 1`);
  return (rows as unknown as { name: string | null }[])[0]?.name ?? null;
}

async function itemStates(tx: Tx, ids: number[]): Promise<SaleItemState<Row>[]> {
  if (!ids.length) return [];
  const items = await tx
    .select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId, archivedAt: s.saleItems.archivedAt })
    .from(s.saleItems)
    .where(inArray(s.saleItems.id, ids));
  const rows = await tx.select(rowColumns).from(s.products).where(inArray(s.products.saleItemId, ids));
  return items.map((i) => ({ id: i.id, siteMenuId: i.siteMenuId, archived: i.archivedAt !== null, rows: rows.filter((r) => r.saleItemId === i.id) }));
}

/** Bağlı kalem `site` özelliği açık her şubenin menüsünde ve müşteri yüzünde (göç 0105 madde 3) */
async function addSiteBranches(tx: Tx, saleItemId: number): Promise<void> {
  await tx.execute(sql`
    insert into sale_item_branches (sale_item_id, branch_id, on_menu, customer_menu)
    select ${saleItemId}, b.id, true, true from branches b where 'site' = any (b.features)
    on conflict do nothing`);
}

/** Kalemin adı ve kategorisi satırlarından: bağsız kalemde ad satırın adı; kategori her kalemde ana satırınki */
async function refreshItem(tx: Tx, saleItemId: number, now: Date): Promise<void> {
  const [item] = await itemStates(tx, [saleItemId]);
  const lead = item ? leadRow(item.rows) : null;
  if (!item || !lead) return;
  await tx
    .update(s.saleItems)
    .set({ categoryId: lead.categoryId, ...(item.siteMenuId ? {} : { name: lead.name }), updatedAt: now })
    .where(eq(s.saleItems.id, saleItemId));
}

/** Satırı kalmayan kalem arşivlenir, site bağı boşalır (kimlik bir daha verilmez) */
export async function retireEmptySaleItems(tx: Tx, ids: readonly (number | null)[], now: Date = new Date()): Promise<void> {
  const list = [...new Set(ids.filter((i): i is number => i !== null))];
  if (!list.length) return;
  await tx
    .update(s.saleItems)
    .set({ archivedAt: now, siteMenuId: null, updatedAt: now })
    .where(
      and(
        inArray(s.saleItems.id, list),
        isNull(s.saleItems.archivedAt),
        sql`not exists (select 1 from products p where p.sale_item_id = ${s.saleItems.id})`,
      ),
    );
}

/**
 * Ürün satırlarının kalemini eşitler (yazımın işleminde, satır yazıldıktan sonra). Kural göç 0105 ile aynı
 * (src/lib/menu/sale-items.ts › chooseSaleItem): bağlı satır sitedeki kalemin kalemine, bağsız satır aynı adın kalemine.
 */
export async function syncSaleItems(tx: Tx, productIds: readonly number[], opts: { by?: string | null; now?: Date } = {}): Promise<void> {
  const ids = [...new Set(productIds)].sort((a, b) => a - b);
  if (!ids.length) return;
  const now = opts.now ?? new Date();
  await tx.execute(SALE_ITEMS_LOCK);
  for (const id of ids) {
    const [row] = await tx.select(rowColumns).from(s.products).where(eq(s.products.id, id)).limit(1);
    if (!row) continue;
    const candidateIds = (
      await tx
        .selectDistinct({ id: s.saleItems.id })
        .from(s.saleItems)
        .leftJoin(s.products, eq(s.products.saleItemId, s.saleItems.id))
        .where(
          and(
            isNull(s.saleItems.archivedAt),
            row.siteMenuId ? eq(s.saleItems.siteMenuId, row.siteMenuId) : and(isNull(s.saleItems.siteMenuId), eq(s.products.name, row.name)),
          ),
        )
    ).map((c) => c.id);
    const states = await itemStates(tx, [...new Set([...candidateIds, ...(row.saleItemId ? [row.saleItemId] : [])])]);
    const current = states.find((st) => st.id === row.saleItemId) ?? null;
    const choice = chooseSaleItem(row, current, states);
    let target: number;
    if (choice.kind === "stay") {
      target = current!.id;
    } else if (choice.kind === "move") {
      target = choice.to;
    } else if (choice.kind === "retarget") {
      target = current!.id;
      const name = choice.siteMenuId ? ((await siteItemName(tx, choice.siteMenuId)) ?? row.name) : row.name;
      await tx.update(s.saleItems).set({ siteMenuId: choice.siteMenuId, name, updatedAt: now, updatedBy: opts.by ?? null }).where(eq(s.saleItems.id, target));
      if (choice.siteMenuId) await addSiteBranches(tx, target);
    } else {
      const origin: SaleItemOrigin = row.siteMenuId ? "site" : "panel";
      const name = row.siteMenuId ? ((await siteItemName(tx, row.siteMenuId)) ?? row.name) : row.name;
      const [created] = await tx
        .insert(s.saleItems)
        .values({ name, categoryId: row.categoryId, siteMenuId: row.siteMenuId, origin, updatedBy: opts.by ?? null, createdAt: now, updatedAt: now })
        .returning({ id: s.saleItems.id });
      target = created.id;
      if (row.siteMenuId) await addSiteBranches(tx, target);
    }
    if (row.saleItemId !== target) {
      await tx.update(s.products).set({ saleItemId: target }).where(eq(s.products.id, row.id));
      await retireEmptySaleItems(tx, [row.saleItemId], now);
      if (row.saleItemId !== null) await refreshItem(tx, row.saleItemId, now);
    }
    await refreshItem(tx, target, now);
  }
}

/**
 * Şubenin satış kalemleri ve `at` anındaki fiyatları (saf okuyucu; src/lib/menu/sale-items.ts › branchMenu). Yalnız
 * okur. Kasanın menü ucu (P2) ve Ürünler / Fiyatlar (P3) kullanacak.
 */
export async function loadBranchMenu(branchId: string, at: Date = new Date(), db: ReadDb = getDb()): Promise<BranchMenu> {
  const branchRows = await db
    .select({
      saleItemId: s.saleItemBranches.saleItemId,
      onMenu: s.saleItemBranches.onMenu,
      customerMenu: s.saleItemBranches.customerMenu,
      sortOrder: s.saleItemBranches.sortOrder,
    })
    .from(s.saleItemBranches)
    .where(eq(s.saleItemBranches.branchId, branchId));
  const ids = branchRows.map((r) => r.saleItemId);
  if (!ids.length) return { items: [], skipped: [] };
  const [items, products, prices] = await Promise.all([
    db
      .select({
        id: s.saleItems.id,
        name: s.saleItems.name,
        categoryId: s.saleItems.categoryId,
        kdvRate: s.saleItems.kdvRate,
        isService: s.saleItems.isService,
        imageKey: s.saleItems.imageKey,
        siteMenuId: s.saleItems.siteMenuId,
        rev: s.saleItems.rev,
        archivedAt: s.saleItems.archivedAt,
      })
      .from(s.saleItems)
      .where(inArray(s.saleItems.id, ids)),
    db
      .select({ ...rowColumns, price: s.products.price, active: s.products.active })
      .from(s.products)
      .where(inArray(s.products.saleItemId, ids)),
    db
      .select({
        saleItemId: s.saleItemBranchPrices.saleItemId,
        priceMinor: s.saleItemBranchPrices.priceMinor,
        priceMinorL: s.saleItemBranchPrices.priceMinorL,
        effectiveFrom: s.saleItemBranchPrices.effectiveFrom,
      })
      .from(s.saleItemBranchPrices)
      .where(and(eq(s.saleItemBranchPrices.branchId, branchId), inArray(s.saleItemBranchPrices.saleItemId, ids))),
  ]);
  return branchMenu({ items, branchRows, prices, products, at });
}
