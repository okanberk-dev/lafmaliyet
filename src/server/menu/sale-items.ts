import "server-only";

import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import {
  branchMenu,
  chooseSaleItem,
  leadRow,
  type BranchMenu,
  type SaleItemOrigin,
  type SaleItemState,
  type SaleRow,
} from "@/lib/menu/sale-items";
import { posMenuStateKey } from "@/lib/menu/pos-menu";
import { getDb, schema as s } from "@/server/db";

/**
 * Satış kalemi, sunucu tarafı (docs/planlar/kasa-menu-panelden.md §2.2–2.3; saf kurallar src/lib/menu/sale-items.ts).
 *
 * - `loadBranchMenu(şube, an)`: şubenin kalemleri ve o andaki fiyatları. Yalnız okur; kasanın menü ucu çağırır
 *   (`GET /api/panel/pos/menu`, src/server/asilpos/menu.ts).
 * - `syncSaleItems(tx, ürünler)`: ürün satırı açılınca, bağlanınca, bağı kalkınca, adı / boyu / kategorisi değişince
 *   satırın kalemini geri doldurmanın kuralıyla eşitler (göç 0106). Yazımın işleminde çağrılır; ekranın gördüğü hiçbir
 *   değeri değiştirmez. Kalem silinmez: satırı kalmayan kalem `archived_at` alır, site bağı boşalır.
 * - **Menü işareti** (tasarım §2.2, §3.3): kasaya giden bir alanı değiştiren her yazım, yazımla aynı işlemde kalemin
 *   `rev`'ini ve şubelerinin sayacını artırır. Tek kapı `touchBranchMenu` (şubenin sayacı; integration_state ›
 *   `pos_menu:<şube>`); `touchSaleItems`, `touchProductMenus` ve `touchCategoryMenus` kalemden, ürün satırından ve
 *   kategoriden ona varır. Çağıranlar: `syncSaleItems` (ad, kategori, site bağı, boylar, şube üyeliği, arşiv; yalnız
 *   gerçekten değişen kalemde: değiştirmeyen eşitleme, örneğin her reçete kaydı, kalemin hiçbir sütununu yazmaz),
 *   satış fiyatı yazımı (`recordPriceChange`, src/server/prices/record.ts), ürün silme (`deleteProduct`), kategori adı
 *   ve sırası (`saveCategories`, `deleteCategory`) ve kip yazımı (`writeMenuKaynagi`, src/server/asilpos/menu.ts).
 *   Unutulan yol olmasın diye tests/kasa-menu-ucu.test.ts kaynağı tarar; kaçan değişikliği uç kendisi de yakalar
 *   (içerik özeti).
 * - **Kilit sırası:** işareti oynatan panel yazımı işleminin başında, hiçbir satıra dokunmadan önce menü kilidini alır
 *   (`lockMenu`, src/server/site-menu/sync.ts): fiyat yazımı ürün satırını, kalemini ve şubelerin sayaç satırlarını
 *   kilitler; çok ürünlü yazımlarla (toplu değişiklik, sitenin çekmesi) tek ürünlü yazımlar bu satırları ters sırada
 *   isteyip kilitlenmesin. Yeni ürün açan yollar (`insertProduct`: Yeni ürün, öneri onayı) menü kilidini almaz: yeni
 *   satırı kimse beklemez, bağsız kalemin şubesi de yoktur (P3'te şube üyeliği gelince yeniden bakılır;
 *   docs/planlar/DEVAM.md).
 */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type ReadDb = Pick<ReturnType<typeof getDb>, "select">;
type Exec = Pick<ReturnType<typeof getDb>, "execute">;

// ---------------------------------------------------------------- Menü işareti

/**
 * Şubelerin menü sayacını artırır (integration_state › `pos_menu:<şube>` = `{ n, at, digest, p }`). Kasaya giden bir
 * alanı, şubenin üyeliğini ya da kipini değiştiren yazım bunu **yazımla aynı işlemde** çağırır. Saklanan içerik özeti
 * boşalır: sonraki 200 yanıtı yenisini yazar (özet yalnız "sayaç artmadan içerik değişti"yi yakalamak içindir).
 * Şubeler kimlik sırasıyla yazılır (iki yazım aynı şubeleri ters sırada kilitlemesin)
 */
export async function touchBranchMenu(tx: Exec, branchIds: readonly string[], now: Date = new Date()): Promise<void> {
  const at = now.toISOString();
  for (const id of [...new Set(branchIds)].sort()) {
    await tx.execute(sql`
      insert into integration_state (key, value) values (${posMenuStateKey(id)}, jsonb_build_object('n', 1, 'at', ${at}::text))
      on conflict (key) do update
        set value = jsonb_build_object(
              'n', case when jsonb_typeof(integration_state.value -> 'n') = 'number' then (integration_state.value ->> 'n')::numeric::int else 0 end + 1,
              'at', ${at}::text),
            updated_at = now()`);
  }
}

const idList = (ids: readonly number[]) => sql.join(ids.map((i) => sql`${i}`), sql`, `);

async function saleItemBranchIds(tx: Pick<Tx, "selectDistinct">, ids: readonly number[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await tx.selectDistinct({ branchId: s.saleItemBranches.branchId }).from(s.saleItemBranches).where(inArray(s.saleItemBranches.saleItemId, [...ids]));
  return rows.map((r) => r.branchId);
}

/**
 * Kalemlerin kasaya giden bir alanı değişti: `rev` artar (çakışma denetimi, tasarım §4.4), `updated_at` yenilenir ve
 * kalemin üyesi olduğu şubelerin sayacı artar. Yazımın işleminde çağrılır
 */
export async function touchSaleItems(tx: Tx, saleItemIds: readonly (number | null)[], now: Date = new Date()): Promise<void> {
  const ids = [...new Set(saleItemIds.filter((i): i is number => i !== null))].sort((a, b) => a - b);
  if (!ids.length) return;
  await tx.execute(sql`update sale_items set rev = rev + 1, updated_at = ${now.toISOString()}::timestamptz where id in (${idList(ids)})`);
  await touchBranchMenu(tx, await saleItemBranchIds(tx, ids), now);
}

/** Ürün satırlarının (boyların) kalemleri: satış fiyatı yazımı (`recordPriceChange`) böyle çağırır. Kalemsiz satır atlanır */
export async function touchProductMenus(tx: Tx, productIds: readonly number[], now: Date = new Date()): Promise<void> {
  const ids = [...new Set(productIds)];
  if (!ids.length) return;
  const rows = await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.id, ids));
  await touchSaleItems(tx, rows.map((r) => r.saleItemId), now);
}

/**
 * Panelin kategorisinin adı ya da sırası değişti (ya da kategori siliniyor): kasaya `categories[]` ile gider. O
 * kategorideki kalemlerin şubelerinin sayacı artar; kalemin `rev`'i artmaz (kalemin kendi alanı değişmedi, `category`
 * anahtarı aynı). Siteye bağlı kalem kasada sitenin kategorisinde görünebilir; onun şubesi de işaretlenir (fazladan bir
 * çekim zararsız, kaçan değişiklik değil). Silmeden önce çağrılır (silinince kalemin kategorisi boşalır)
 */
export async function touchCategoryMenus(tx: Tx, categoryIds: readonly number[], now: Date = new Date()): Promise<void> {
  const ids = [...new Set(categoryIds)];
  if (!ids.length) return;
  const rows = await tx
    .selectDistinct({ branchId: s.saleItemBranches.branchId })
    .from(s.saleItemBranches)
    .innerJoin(s.saleItems, eq(s.saleItems.id, s.saleItemBranches.saleItemId))
    .where(inArray(s.saleItems.categoryId, ids));
  await touchBranchMenu(tx, rows.map((r) => r.branchId), now);
}

/**
 * Kalemlerin kasaya giden hâlinin imzası (eşitlemeden önce ve sonra karşılaştırılır): ad, kategori, site bağı, arşiv,
 * satırları (boy ve yuva) ve şubeleri. Fiyat burada yok: fiyat yazımı kendi yolundan işaretler (recordPriceChange)
 */
async function menuSignatures(tx: Tx, ids: readonly number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const list = [...ids];
  // Sırayla: aynı işlemin bağlantısı
  const items = await tx
    .select({ id: s.saleItems.id, name: s.saleItems.name, categoryId: s.saleItems.categoryId, siteMenuId: s.saleItems.siteMenuId, archivedAt: s.saleItems.archivedAt })
    .from(s.saleItems)
    .where(inArray(s.saleItems.id, list));
  const rows = await tx
    .select({ id: s.products.id, saleItemId: s.products.saleItemId, size: s.products.size, slot: s.products.siteMenuSlot, siteMenuId: s.products.siteMenuId })
    .from(s.products)
    .where(inArray(s.products.saleItemId, list));
  const branches = await tx
    .select({ saleItemId: s.saleItemBranches.saleItemId, branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu })
    .from(s.saleItemBranches)
    .where(inArray(s.saleItemBranches.saleItemId, list));
  for (const i of items) {
    const r = rows.filter((x) => x.saleItemId === i.id).sort((a, b) => a.id - b.id).map((x) => [x.id, x.size, x.slot, x.siteMenuId]);
    const b = branches.filter((x) => x.saleItemId === i.id).sort((a, c) => a.branchId.localeCompare(c.branchId)).map((x) => [x.branchId, x.onMenu]);
    out.set(i.id, JSON.stringify([i.name, i.categoryId, i.siteMenuId, i.archivedAt !== null, r, b]));
  }
  return out;
}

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

/** Bağlı kalem `site` özelliği açık her şubenin menüsünde ve müşteri yüzünde (göç 0106 madde 3) */
async function addSiteBranches(tx: Tx, saleItemId: number): Promise<void> {
  await tx.execute(sql`
    insert into sale_item_branches (sale_item_id, branch_id, on_menu, customer_menu)
    select ${saleItemId}, b.id, true, true from branches b where 'site' = any (b.features)
    on conflict do nothing`);
}

/**
 * Kalemin adı ve kategorisi satırlarından: bağsız kalemde ad satırın adı; kategori her kalemde ana satırınki. Yalnız
 * biri gerçekten değişiyorsa yazar: `updated_at` kasaya gider (`updatedAt`), kalemi değiştirmeyen eşitleme (her reçete
 * kaydı) onu yenilerse menü ucu işaret oynamadan değişen içerik görür (yanlış "kaçan yazım" uyarısı, gereksiz çekim)
 */
async function refreshItem(tx: Tx, saleItemId: number, now: Date): Promise<void> {
  const [item] = await itemStates(tx, [saleItemId]);
  const lead = item ? leadRow(item.rows) : null;
  if (!item || !lead) return;
  await tx
    .update(s.saleItems)
    .set({ categoryId: lead.categoryId, ...(item.siteMenuId ? {} : { name: lead.name }), updatedAt: now })
    .where(
      and(
        eq(s.saleItems.id, saleItemId),
        or(sql`${s.saleItems.categoryId} is distinct from ${lead.categoryId}`, item.siteMenuId ? undefined : ne(s.saleItems.name, lead.name)),
      ),
    );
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
 * Ürün satırlarının kalemini eşitler (yazımın işleminde, satır yazıldıktan sonra). Kural göç 0106 ile aynı
 * (src/lib/menu/sale-items.ts › chooseSaleItem): bağlı satır sitedeki kalemin kalemine, bağsız satır aynı adın kalemine.
 */
export async function syncSaleItems(tx: Tx, productIds: readonly number[], opts: { by?: string | null; now?: Date } = {}): Promise<void> {
  const ids = [...new Set(productIds)].sort((a, b) => a - b);
  if (!ids.length) return;
  const now = opts.now ?? new Date();
  await tx.execute(SALE_ITEMS_LOCK);
  // Menü işareti: eşitlemenin dokunduğu kalemlerin önceki ve sonraki hâli karşılaştırılır; yalnız değişen işaretlenir
  // (reçete kaydı gibi kalemi değiştirmeyen yazım kasaya haber vermez)
  const involved = new Set<number>();
  for (const r of await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.id, ids))) {
    if (r.saleItemId !== null) involved.add(r.saleItemId);
  }
  const before = await menuSignatures(tx, [...involved]);
  /** Bu eşitlemenin açtığı kalemler: `rev`'leri 1 kalır */
  const created = new Set<number>();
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
      // Var olan kaleme satır taşınıyor (M'nin yanına L, ikinci yuva): ona dokunmadan önceki hâli de alınır. Yoksa hedef
      // "yeni açıldı" sayılır, kasaya giden alanı (priceMinorL) değiştiği hâlde `rev`'i artmazdı
      if (!before.has(target) && !created.has(target)) for (const [k, v] of await menuSignatures(tx, [target])) before.set(k, v);
    } else if (choice.kind === "retarget") {
      target = current!.id;
      const name = choice.siteMenuId ? ((await siteItemName(tx, choice.siteMenuId)) ?? row.name) : row.name;
      await tx.update(s.saleItems).set({ siteMenuId: choice.siteMenuId, name, updatedAt: now, updatedBy: opts.by ?? null }).where(eq(s.saleItems.id, target));
      if (choice.siteMenuId) await addSiteBranches(tx, target);
    } else {
      const origin: SaleItemOrigin = row.siteMenuId ? "site" : "panel";
      const name = row.siteMenuId ? ((await siteItemName(tx, row.siteMenuId)) ?? row.name) : row.name;
      const [opened] = await tx
        .insert(s.saleItems)
        .values({ name, categoryId: row.categoryId, siteMenuId: row.siteMenuId, origin, updatedBy: opts.by ?? null, createdAt: now, updatedAt: now })
        .returning({ id: s.saleItems.id });
      target = opened.id;
      created.add(target);
      if (row.siteMenuId) await addSiteBranches(tx, target);
    }
    if (row.saleItemId !== target) {
      await tx.update(s.products).set({ saleItemId: target }).where(eq(s.products.id, row.id));
      await retireEmptySaleItems(tx, [row.saleItemId], now);
      if (row.saleItemId !== null) await refreshItem(tx, row.saleItemId, now);
    }
    await refreshItem(tx, target, now);
    involved.add(target);
  }
  const after = await menuSignatures(tx, [...involved]);
  const changed = [...after.keys()].filter((id) => after.get(id) !== before.get(id));
  // Yeni açılan kalemin `rev`'i 1 kalır; şubeleri (bağlı kalem site şubelerine girer) yine işaretlenir. Var olan her
  // kalem (satır taşınan hedef dahil) `rev`'iyle birlikte işaretlenir
  await touchSaleItems(tx, changed.filter((id) => !created.has(id)), now);
  await touchBranchMenu(tx, await saleItemBranchIds(tx, changed.filter((id) => created.has(id))), now);
}

/**
 * Şubenin satış kalemleri ve `at` anındaki fiyatları (saf okuyucu; src/lib/menu/sale-items.ts › branchMenu). Yalnız
 * okur. Kasanın menü ucu okur (src/server/asilpos/menu.ts); Ürünler ve Fiyatlar P3'te.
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
        updatedAt: s.saleItems.updatedAt,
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
