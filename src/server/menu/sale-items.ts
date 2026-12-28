import "server-only";

import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import {
  branchMenu,
  chooseSaleItem,
  leadRow,
  slotRows,
  type BranchMenu,
  type SaleItemOrigin,
  type SaleItemState,
  type SaleRow,
} from "@/lib/menu/sale-items";
import { ALL_BRANCHES, anaParaSubesi } from "@/lib/branches";
import { POS_MENU_GROUP } from "@/lib/branch-settings/groups";
import { anaPlanSubesi, boyTabani, canliAnaSatirlar, cizgiMetni, degisenAnaKalemler, kalanAnaPlan, urunTabani, type AnaKopya } from "@/lib/menu/ana-sube-plani";
import { BOUND_BRANCHES_TEXT, planPanelBranchPrice, yabanciMenuSubesiHatasi } from "@/lib/menu/branches";
import { posMenuKasaKey, posMenuStateKey } from "@/lib/menu/pos-menu";
import { AYNA_ANA_SUBE, planSiteFiyatAynasi, siteAdi, type SiteKopyaFarki } from "@/lib/menu/site-aynasi";
import { branchPriceAt, type BranchPriceSet, type SlotPrices } from "@/lib/prices/branch";
import { pinRow } from "@/lib/prices/pin";
import { LAST_BRANCH_TEXT } from "@/lib/site-menu/listed";
import { siteBranchPriceSchema, type SiteBranchPrice } from "@/lib/site-menu/schema";
import { toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { menuIsaretiniTasi } from "@/server/asilpos/menu-isareti-tasiyici";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { getDb, schema as s } from "@/server/db";
import { kapsamKosulu } from "@/server/kapsam-kosulu";
import { paraKaydiKilidi } from "@/server/para";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { kararHata } from "@/lib/karar-hata-metin";
import { GoneError, UserError } from "@/server/user-error";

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
 *   ve sırası (`saveCategories`, `deleteCategory`), kip yazımı (`writeMenuKaynagi`, src/server/asilpos/menu.ts) ve
 *   menüden kaldırma (P10: bağlıda sitenin aynası `mirrorSiteArchived`, bağsızda `setSaleItemMenuRemoved`) ve ana
 *   şubenin sitede planlanan fiyatının kopyası (`anaPlanIsaretle`; yalnız `panel` kipli şube).
 *   Unutulan yol olmasın diye tests/kasa-menu-ucu.test.ts kaynağı tarar; kaçan değişikliği uç kendisi de yakalar
 *   (içerik özeti).
 * - **Kilit sırası:** işareti oynatan panel yazımı işleminin başında, hiçbir satıra dokunmadan önce menü kilidini alır
 *   (`lockMenu`, src/server/site-menu/sync.ts): fiyat yazımı ürün satırını, kalemini ve şubelerin sayaç satırlarını
 *   kilitler; çok ürünlü yazımlarla (toplu değişiklik, sitenin çekmesi) tek ürünlü yazımlar bu satırları ters sırada
 *   isteyip kilitlenmesin. Yeni ürün açan yollar da (`insertProduct`: Yeni ürün, öneri onayı, sitede de açma) aynı
 *   sırayı izler (P3): önce menü kilidi, sonra yeni ürün önerisinin kilidi (`lockNewProducts`), sonra satırlar. Yeni
 *   satır var olan bir kaleme (aynı adın öbür boyu) girebilir ya da şubeye üye olur: kalemi ve şubelerin sayacını
 *   kilitler. Şube üyeliği ve bağsız kalemin şube fiyatı (`setSaleItemBranches`, `writePanelBranchPrice`,
 *   `cancelPanelBranchPrice`) da çağıranın menü kilidi altında yazılır.
 * - **Şubeye özgü yazım** (üyelik, şube fiyatı; tasarım §2.4): yalnız etkilenen şubenin sayacı artar. Kalemin `rev`'i
 *   bütün şubelerin yanıtına girdiği için artmaz; onun yerine şubenin satırının `rev`'i artar (göç 0107): kasaya giden
 *   `rev` ikisinin toplamıdır (src/lib/menu/sale-items.ts › branchMenu). Böylece Marina'nın fiyatı değişince Marina
 *   kasasının gördüğü sürüm artar, Tuzla'nın yanıtı ve ETag'i bayt bayt aynı kalır.
 */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type ReadDb = Pick<ReturnType<typeof getDb>, "select">;
type Exec = Pick<ReturnType<typeof getDb>, "execute">;

// ---------------------------------------------------------------- Menü işareti

/**
 * Şubelerin menü sayacını artırır (integration_state › `pos_menu:<şube>` = `{ n, at, digest, p }`). Kasaya giden bir
 * alanı, şubenin üyeliğini ya da kipini değiştiren yazım bunu **yazımla aynı işlemde** çağırır. Saklanan içerik özeti
 * boşalır: sonraki 200 yanıtı yenisini yazar (özet yalnız "sayaç artmadan içerik değişti"yi yakalamak içindir).
 * Şubeler kimlik sırasıyla yazılır (iki yazım aynı şubeleri ters sırada kilitlemesin). Yanıttan sonra işaret siteye ve
 * AsilPOS Uzaktan'a taşınır (P4, `menuIsaretiniTasi`: yazımı beklemez, hata yazıma ulaşmaz; yalnız işaret oynayan şubeler)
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
  menuIsaretiniTasi(branchIds);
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
 * menüden kaldırılma (P10), satırları (boy ve yuva) ve şubeleri (menüde, müşteri menüsünde). Fiyat burada yok: fiyat yazımı kendi yolundan işaretler (recordPriceChange)
 */
async function menuSignatures(tx: Tx, ids: readonly number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const list = [...ids];
  // Sırayla: aynı işlemin bağlantısı
  const items = await tx
    .select({
      id: s.saleItems.id,
      name: s.saleItems.name,
      categoryId: s.saleItems.categoryId,
      siteMenuId: s.saleItems.siteMenuId,
      archivedAt: s.saleItems.archivedAt,
      menuRemovedAt: s.saleItems.menuRemovedAt,
    })
    .from(s.saleItems)
    .where(inArray(s.saleItems.id, list));
  const rows = await tx
    .select({ id: s.products.id, saleItemId: s.products.saleItemId, size: s.products.size, slot: s.products.siteMenuSlot, siteMenuId: s.products.siteMenuId })
    .from(s.products)
    .where(inArray(s.products.saleItemId, list));
  const branches = await tx
    .select({ saleItemId: s.saleItemBranches.saleItemId, branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu })
    .from(s.saleItemBranches)
    .where(inArray(s.saleItemBranches.saleItemId, list));
  for (const i of items) {
    const r = rows.filter((x) => x.saleItemId === i.id).sort((a, b) => a.id - b.id).map((x) => [x.id, x.size, x.slot, x.siteMenuId]);
    const b = branches.filter((x) => x.saleItemId === i.id).sort((a, c) => a.branchId.localeCompare(c.branchId)).map((x) => [x.branchId, x.onMenu, x.customerMenu]);
    out.set(i.id, JSON.stringify([i.name, i.categoryId, i.siteMenuId, i.archivedAt !== null, r, b, i.menuRemovedAt !== null]));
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

/**
 * Sitenin son listesinin kopyasında kalem menüden kaldırılmış mı (P10, `archived`; yalnız `true` saklanır). Bağ kurulurken
 * satış kaleminin `menu_removed_at`'i bundan yazılır: yoksa ayna bir sonraki çekmeye kadar yanlış kalırdı
 */
async function siteItemArchived(tx: Tx, siteMenuId: string): Promise<boolean> {
  const rows = await tx.execute<{ archived: boolean | null }>(sql`
    select (e ->> 'archived') = 'true' as archived
    from integration_state st,
      jsonb_array_elements(case when jsonb_typeof(st.value -> 'items') = 'array' then st.value -> 'items' else '[]'::jsonb end) e
    where st.key = 'menu_site_items' and e ->> 'id' = ${siteMenuId}
    limit 1`);
  return (rows as unknown as { archived: boolean | null }[])[0]?.archived === true;
}

/** Bağlanan kalemin `menu_removed_at`'i kopyanın `archived`'ına (P10); zaten aynıysa dokunulmaz (damga korunur) */
async function mirrorArchivedOnLink(tx: Tx, saleItemId: number, siteMenuId: string, at: Date): Promise<void> {
  const removed = await siteItemArchived(tx, siteMenuId);
  await tx
    .update(s.saleItems)
    .set({ menuRemovedAt: removed ? at : null })
    .where(and(eq(s.saleItems.id, saleItemId), removed ? isNull(s.saleItems.menuRemovedAt) : isNotNull(s.saleItems.menuRemovedAt)));
}

async function itemStates(tx: Pick<Tx, "select">, ids: number[]): Promise<SaleItemState<Row>[]> {
  if (!ids.length) return [];
  const items = await tx
    .select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId, archivedAt: s.saleItems.archivedAt })
    .from(s.saleItems)
    .where(inArray(s.saleItems.id, ids));
  const rows = await tx.select(rowColumns).from(s.products).where(inArray(s.products.saleItemId, ids));
  return items.map((i) => ({ id: i.id, siteMenuId: i.siteMenuId, archived: i.archivedAt !== null, rows: rows.filter((r) => r.saleItemId === i.id) }));
}

/**
 * Bağlı kalem `site` özelliği açık her şubenin menüsünde ve müşteri yüzünde (göç 0106 madde 3). Var olan satır (bağ
 * kalkınca `dropBranchesOnUnlink`'in kapattığı) ürün yeniden bağlanınca açılır: yoksa kalem bağlı ama hiçbir şubenin
 * menüsünde olmazdı ve bağlı kalemin şube kartı salt okunur olduğundan yönetici düzeltemezdi. Zaten açık satıra
 * dokunulmaz (`updated_at` ve işaret oynamaz).
 *
 * P5 (tasarım §8.1): sitenin son listesi kalemin şubelerini (`branches`) taşıyorsa satırlar onu izler: yalnız kalemi
 * listeleyen site şubeleri açık, öbürleri kapalı (Marina'ya özel kalem Tuzla'nın menüsünde değil). Eski site alanı
 * göndermez: bugünkü kural. İşaret ve `rev` eşitlemenin sonundaki imza karşılaştırmasıyla oynar (syncSaleItems)
 */
async function addSiteBranches(tx: Tx, saleItemId: number, siteMenuId: string, at: Date): Promise<void> {
  const listed = await siteItemBranches(tx, siteMenuId);
  if (listed) {
    await writeSiteBranchRows(tx, saleItemId, listed, await siteBranchIds(tx), at);
    return;
  }
  await tx.execute(sql`
    insert into sale_item_branches (sale_item_id, branch_id, on_menu, customer_menu)
    select ${saleItemId}, b.id, true, true from branches b where 'site' = any (b.features)
    on conflict (sale_item_id, branch_id) do update
      set on_menu = true, customer_menu = true, updated_at = now()
      where not (sale_item_branches.on_menu and sale_item_branches.customer_menu)`);
}

// ---------------------------------------------------------------- Bağlı kalemin şubeleri sitenin (P5)

/** Sitenin son listesinin kopyasında kalemin şubeleri (`branches`); eski sitede ya da kalem kopyada yoksa null */
async function siteItemBranches(tx: Exec, siteMenuId: string): Promise<string[] | null> {
  const rows = (await tx.execute(sql`
    select e -> 'branches' as branches
    from integration_state st,
      jsonb_array_elements(case when jsonb_typeof(st.value -> 'items') = 'array' then st.value -> 'items' else '[]'::jsonb end) e
    where st.key = 'menu_site_items' and e ->> 'id' = ${siteMenuId}
    limit 1`)) as unknown as { branches: unknown }[];
  const v = rows[0]?.branches;
  return Array.isArray(v) && v.every((b) => typeof b === "string") ? (v as string[]) : null;
}

/** `site` özelliği açık şubeler, kimlik sırasıyla (bağlı kalemin satırları yalnız bunlarda sitenin durumunu izler) */
async function siteBranchIds(tx: Pick<Tx, "select">): Promise<string[]> {
  const rows = await tx.select({ id: s.branches.id }).from(s.branches).where(sql`'site' = any (${s.branches.features})`);
  return rows.map((r) => r.id).sort();
}

/**
 * Bağlı kalemin site şubelerindeki satırları sitenin listesine çeker: listelenen şubede `on_menu` ve `customer_menu`
 * açık (satır yoksa açılır), listelenmeyende kapalı (satır silinmez; satırı yoksa açılmaz). Döner: açılan ve dönen
 * satırların şubeleri. İşaret oynatmaz (çağıran oynatır)
 */
async function writeSiteBranchRows(
  tx: Tx,
  saleItemId: number,
  listed: readonly string[],
  siteBranches: readonly string[],
  at: Date,
  known?: readonly { branchId: string; onMenu: boolean; customerMenu: boolean }[],
): Promise<{ added: string[]; flipped: string[] }> {
  const current =
    known ??
    (await tx
      .select({ branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu })
      .from(s.saleItemBranches)
      .where(eq(s.saleItemBranches.saleItemId, saleItemId)));
  const added: string[] = [];
  const flipped: string[] = [];
  for (const branchId of siteBranches) {
    const want = listed.includes(branchId);
    const row = current.find((r) => r.branchId === branchId);
    if (!row) {
      if (!want) continue;
      await tx.insert(s.saleItemBranches).values({ saleItemId, branchId, onMenu: true, customerMenu: true, addedAt: at, updatedAt: at });
      added.push(branchId);
    } else if (row.onMenu !== want || row.customerMenu !== want) {
      await tx
        .update(s.saleItemBranches)
        .set({ onMenu: want, customerMenu: want, updatedAt: at })
        .where(and(eq(s.saleItemBranches.saleItemId, saleItemId), eq(s.saleItemBranches.branchId, branchId)));
      flipped.push(branchId);
    }
  }
  return { added, flipped };
}

/**
 * Sitenin kalem şubeleri (`branches`, P5; tasarım §8.1 "sale_item_branches.on_menu ve customer_menu sitenin
 * branches'ıyla eşit tutulur") bağlı kalemlerin şube satırlarına: çekmede (applySiteList) ve panelin `listed` yazımından
 * sonra (src/server/site-menu/listed.ts). `branches`'ı olmayan kalem (eski site) atlanır: bugünkü davranış. Yalnız
 * değişen şubenin işareti oynar (şubeye özgü yazım: satırın `rev`'i, şubenin sayacı; açılan satır yeni kalem gibi
 * gelir). Çağıranın işleminde, menü kilidi altında
 */
export async function mirrorSiteBranches(tx: Tx, items: readonly { id: string; branches?: readonly string[] }[], at: Date = new Date()): Promise<string[]> {
  const byId = new Map(items.filter((i) => Array.isArray(i.branches)).map((i) => [i.id, i.branches!]));
  if (!byId.size) return [];
  const bound = await tx
    .select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId })
    .from(s.saleItems)
    .where(and(inArray(s.saleItems.siteMenuId, [...byId.keys()]), isNull(s.saleItems.archivedAt)));
  if (!bound.length) return [];
  const siteBranches = await siteBranchIds(tx);
  if (!siteBranches.length) return [];
  // Bütün satırlar tek sorguda: çekme her pingde koşar, değişmeyen kalem hiçbir şey yazmaz
  const rows = await tx
    .select({ saleItemId: s.saleItemBranches.saleItemId, branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu })
    .from(s.saleItemBranches)
    .where(inArray(s.saleItemBranches.saleItemId, bound.map((b) => b.id)));
  const touched = new Set<string>();
  for (const item of bound.sort((a, b) => a.id - b.id)) {
    const listed = byId.get(item.siteMenuId!);
    if (!listed) continue;
    const r = await writeSiteBranchRows(tx, item.id, listed, siteBranches, at, rows.filter((x) => x.saleItemId === item.id));
    await bumpBranchRevs(tx, item.id, r.flipped, at);
    await touchBranchMenu(tx, r.added, at);
    for (const b of [...r.added, ...r.flipped]) touched.add(b);
  }
  return [...touched].sort();
}

// ---------------------------------------------------------------- Sitenin kopyasının aynası (GEÇ-Marina-b, c)

/** Bağlı, arşivlenmemiş kalemler (site kimliği verilirse yalnız onlar) */
async function boundSaleItems(tx: Pick<Tx, "select">, siteMenuIds?: readonly string[]): Promise<{ id: number; siteMenuId: string; name: string }[]> {
  if (siteMenuIds && !siteMenuIds.length) return [];
  const rows = await tx
    .select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId, name: s.saleItems.name })
    .from(s.saleItems)
    .where(and(isNotNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt), siteMenuIds ? inArray(s.saleItems.siteMenuId, [...siteMenuIds]) : undefined));
  return rows.flatMap((r) => (r.siteMenuId ? [{ id: r.id, siteMenuId: r.siteMenuId, name: r.name }] : []));
}

/** Kalemin üyesi olduğu şubeler (satırı olan; menüden kaldırılmış da: kasa "kaldırıldı"yı satırdan okur) */
async function memberBranches(tx: Pick<Tx, "select">, saleItemIds: readonly number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (!saleItemIds.length) return out;
  const rows = await tx
    .select({ saleItemId: s.saleItemBranches.saleItemId, branchId: s.saleItemBranches.branchId })
    .from(s.saleItemBranches)
    .where(inArray(s.saleItemBranches.saleItemId, [...new Set(saleItemIds)]));
  for (const r of rows) out.set(r.saleItemId, [...(out.get(r.saleItemId) ?? []), r.branchId]);
  return out;
}

/**
 * Sitenin şube fiyatı satırlarının aynası (tasarım §2.2: "panel tablosu sitenin satırlarının aynasıdır (`source = 'site'`,
 * her çekmede ve yazımın yanıtıyla yenilenir)"; saf kural src/lib/menu/site-aynasi.ts › planSiteFiyatAynasi). Bağlı
 * kalemlerin `site` özelliği açık, ana şube dışındaki şubelerdeki satırları: yeni satır eklenir, değeri değişen güncellenir,
 * sitenin listesinde artık olmayan (iptal edilmiş) satır anı geçmiş olsa da silinir; aynı değer yazılmaz. Panelin satırı
 * (`source = 'panel'`) hiçbir yolda ezilmez ve silinmez: aynı anda panel satırı varsa sitenin satırı bir milisaniye
 * sonrasına yazılır (bağlı kalemin okuyucusu yalnız sitenin satırlarını okur; panel satırı Fiyatlar › Geçmiş'te kalır).
 * Kapsamın satırı hiç yoksa (boş liste koruması, aynaSilebilir) hiçbir şey silinmez; yalnız panelin iptal ettiği satır
 * (`scope.iptal`, sitenin kabul ettiği iptalin anı) silinir.
 * Değişen kalemin yalnız üyesi olduğu değişen şubesinin satırı (`rev`) ve sayacı oynar (şubeye özgü yazım; Tuzla ile
 * Marina ayrı). `scope`: yalnız o kalem (`branch` ile yalnız o şubesi: şube fiyatı yazımının yanıtı; şubesiz: kalemin
 * bağlanması, syncSaleItems). Çağıranın işleminde, menü kilidi altında.
 * Döner: yazılan (eklenen, güncellenen, silinen) satır sayısı ve panelinki yüzünden atlanan satır sayısı
 */
export async function mirrorSiteBranchPrices(
  tx: Tx,
  siteRows: readonly SiteBranchPrice[],
  at: Date = new Date(),
  scope?: { siteMenuId: string; branch?: string; iptal?: string },
): Promise<{ written: number; skipped: number }> {
  const bound = await boundSaleItems(tx, scope ? [scope.siteMenuId] : undefined);
  if (!bound.length) return { written: 0, skipped: 0 };
  const branches = (await siteBranchIds(tx)).filter((b) => b !== AYNA_ANA_SUBE && (!scope?.branch || b === scope.branch));
  if (!branches.length) return { written: 0, skipped: 0 };
  const existing = await tx
    .select({
      saleItemId: s.saleItemBranchPrices.saleItemId,
      branchId: s.saleItemBranchPrices.branchId,
      priceMinor: s.saleItemBranchPrices.priceMinor,
      priceMinorL: s.saleItemBranchPrices.priceMinorL,
      effectiveFrom: s.saleItemBranchPrices.effectiveFrom,
      source: s.saleItemBranchPrices.source,
    })
    .from(s.saleItemBranchPrices)
    .where(and(inArray(s.saleItemBranchPrices.saleItemId, bound.map((b) => b.id)), inArray(s.saleItemBranchPrices.branchId, branches)));
  const plan = planSiteFiyatAynasi({
    siteRows,
    bound: bound.map((b) => ({ saleItemId: b.id, siteMenuId: b.siteMenuId })),
    branches,
    existing: existing.map((e) => ({ ...e, effectiveFrom: iso(e.effectiveFrom) })),
    scope,
  });
  const by = "laffogato.net";
  for (const r of plan.ekle) {
    await tx
      .insert(s.saleItemBranchPrices)
      .values({ saleItemId: r.saleItemId, branchId: r.branchId, priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: new Date(r.effectiveFrom), source: "site", createdBy: by, createdAt: r.createdAt ? new Date(r.createdAt) : at })
      .onConflictDoNothing();
  }
  // Yalnız sitenin satırı güncellenir ve silinir: koşul `source = 'site'` (panelin satırı hiçbir yolda değişmez)
  const pk = (r: { saleItemId: number; branchId: string; effectiveFrom: string }) =>
    and(eq(s.saleItemBranchPrices.saleItemId, r.saleItemId), eq(s.saleItemBranchPrices.branchId, r.branchId), eq(s.saleItemBranchPrices.effectiveFrom, new Date(r.effectiveFrom)), eq(s.saleItemBranchPrices.source, "site"));
  for (const r of plan.guncelle) {
    await tx.update(s.saleItemBranchPrices).set({ priceMinor: r.priceMinor, priceMinorL: r.priceMinorL }).where(pk(r));
  }
  // Sitenin listesinde artık olmayan satır iptal edilmiştir (anı geçmiş olsa da): yalnız sitenin satırı silinir
  for (const r of plan.sil) await tx.delete(s.saleItemBranchPrices).where(pk(r));
  // İşaret: yalnız kalemin üyesi olduğu şube (üye olmadığı şubenin kasası o kalemi hiç görmez)
  const members = await memberBranches(tx, plan.degisen.map((d) => d.saleItemId));
  for (const d of plan.degisen) await bumpBranchRevs(tx, d.saleItemId, d.branchIds.filter((b) => (members.get(d.saleItemId) ?? []).includes(b)), at);
  return { written: plan.ekle.length + plan.guncelle.length + plan.sil.length, skipped: plan.paneleDokunulmadi };
}

/** Sitenin son kopyasında kalemin şube fiyatı satırları (`menu_site_branch_prices`); kopya hiç yazılmadıysa null */
async function siteItemBranchPriceRows(tx: Exec, siteMenuId: string): Promise<SiteBranchPrice[] | null> {
  const rows = (await tx.execute(sql`
    select coalesce(
      (select jsonb_agg(e) from jsonb_array_elements(case when jsonb_typeof(st.value -> 'rows') = 'array' then st.value -> 'rows' else '[]'::jsonb end) e
        where e ->> 'id' = ${siteMenuId}),
      '[]'::jsonb) as rows
    from integration_state st
    where st.key = 'menu_site_branch_prices'
    limit 1`)) as unknown as { rows: unknown }[];
  if (!rows.length) return null;
  const v = rows[0].rows;
  return (Array.isArray(v) ? v : []).flatMap((r) => {
    const parsed = siteBranchPriceSchema.safeParse(r);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * Kalem siteye bağlandı (syncSaleItems: bağsız kalem bağ aldı ya da bağlı kalem açıldı): sitenin son kopyasındaki şube
 * fiyatı satırları aynı işlemde aynaya yazılır (bağlama akışında çekme kalem bağlanmadan önce koşar; beklenirse kasa
 * sonraki çekmeye dek tabanı satardı). Kopya hiç yazılmadıysa (eski site) dokunulmaz
 */
async function mirrorBoundItemPrices(tx: Tx, siteMenuId: string, at: Date): Promise<void> {
  const rows = await siteItemBranchPriceRows(tx, siteMenuId);
  if (rows) await mirrorSiteBranchPrices(tx, rows, at, { siteMenuId });
}

/** Sitenin son kopyasında ana şubenin satırları ve `home` bayrağı (kalem verilirse yalnız onunkiler); kopya yoksa boş */
async function anaSubeKopyasi(db: ReadDb, siteMenuId?: string): Promise<Required<AnaKopya>> {
  const [row] = await db
    .select({
      home: sql<unknown>`${s.integrationState.value} -> 'home'`,
      rows: sql<unknown>`(select jsonb_agg(e) from jsonb_array_elements(case when jsonb_typeof(${s.integrationState.value} -> 'rows') = 'array' then ${s.integrationState.value} -> 'rows' else '[]'::jsonb end) e
        where e ->> 'branch' = ${AYNA_ANA_SUBE} ${siteMenuId === undefined ? sql`` : sql`and e ->> 'id' = ${siteMenuId}`})`,
    })
    .from(s.integrationState)
    .where(eq(s.integrationState.key, "menu_site_branch_prices"))
    .limit(1);
  const rows = (Array.isArray(row?.rows) ? row.rows : []).flatMap((r) => {
    const parsed = siteBranchPriceSchema.safeParse(r);
    return parsed.success ? [parsed.data] : [];
  });
  return { home: row?.home === true, rows };
}

/**
 * Bağlı kalemin adı sitenin adıdır (tasarım §2.2 `sale_items.name`: "Siteye bağlı kalemde sitedeki ad"). Sitenin kopyası
 * (çekme ya da yazımın yanıtı) bir bağlı kalemin adını değiştirdiyse satış kalemine yazılır; kalemin `rev`'i ve
 * şubelerinin sayacı aynı işlemde artar (touchSaleItems). Aynı ad yazılmaz; boş ad yok sayılır. Çağıranın işleminde,
 * menü kilidi altında. Döner: adı değişen kalemler
 */
export async function mirrorSiteNames(tx: Tx, items: readonly { id: string; name: string }[], at: Date = new Date()): Promise<number[]> {
  const want = new Map<string, string>();
  for (const i of items) {
    const name = siteAdi(i.name);
    if (name) want.set(i.id, name);
  }
  const changed: number[] = [];
  for (const b of (await boundSaleItems(tx, [...want.keys()])).sort((a, c) => a.id - c.id)) {
    const name = want.get(b.siteMenuId);
    if (!name || name === b.name) continue;
    await tx.update(s.saleItems).set({ name }).where(eq(s.saleItems.id, b.id));
    changed.push(b.id);
  }
  await touchSaleItems(tx, changed, at);
  return changed;
}

/**
 * Sitenin kopyası kasaya giden bir alanı değiştirdi (saf fark src/lib/menu/site-aynasi.ts › siteKopyaFarki): kalemin
 * sitedeki kategorisi ya da sırası değişen bağlı kalemin `rev`'i ve şubelerinin sayacı, yalnız kategori adı ya da sırası
 * değişen kalemin şubelerinin sayacı artar (kalemin kendi alanı değişmedi; panelin kategorisindeki touchCategoryMenus
 * gibi). Değişmeyen kopya hiçbir şey yazmaz. Çağıranın işleminde, menü kilidi altında
 */
export async function touchSiteCopy(tx: Tx, diff: SiteKopyaFarki, at: Date = new Date()): Promise<void> {
  if (!diff.kalem.length && !diff.kategori.length) return;
  const bound = await boundSaleItems(tx, [...new Set([...diff.kalem, ...diff.kategori])]);
  const own = new Set(diff.kalem);
  const items = bound.filter((b) => own.has(b.siteMenuId)).map((b) => b.id);
  await touchSaleItems(tx, items, at);
  const rest = bound.filter((b) => !own.has(b.siteMenuId)).map((b) => b.id);
  const members = await memberBranches(tx, rest);
  await touchBranchMenu(tx, [...members.values()].flat(), at);
}

/**
 * Ana şubenin (Tuzla) sitedeki planının kopyası değişti (çekme ya da yazımın yanıtı; src/server/site-menu/sync.ts):
 * menüsü yalnız panelden gelen (`panel`) üye şubelerden, bugün ya da ileride sattığı gerçekten değişenin sayacı artar.
 * Fiyat yazılmaz: kasanın yanıtı planı kopyadan okuma anında hesaplar (src/lib/menu/ana-sube-plani.ts). Karşılaştırma
 * kalemin şubedeki çizgisidir (cizgiMetni), yazımdan sonraki taban ve satırlarla: sabitlenmiş şubenin işareti oynamaz.
 * Plan aynıysa sorgu yok. Kalemin kendi alanı değişmediği için `rev` artmaz (yalnız touchBranchMenu). Çağıranın
 * işleminde, menü kilidi altında, kopya ve ayna yazıldıktan sonra. Döner: işareti oynayan şubeler
 */
export async function anaPlanIsaretle(tx: Tx, eski: AnaKopya, yeni: AnaKopya, at: Date = new Date()): Promise<string[]> {
  const bound = await boundSaleItems(tx, degisenAnaKalemler(eski, yeni));
  if (!bound.length) return [];
  const ids = bound.map((b) => b.id);
  const members = await memberBranches(tx, ids);
  const uyeler = [...new Set([...members.values()].flat())];
  if (!uyeler.length) return [];
  const subeler = (
    await tx
      .select({ id: s.branches.id, businessType: s.branches.businessType, currency: s.branches.currency, kaynak: sql<string | null>`${s.branchSettings.value} ->> 'kaynak'` })
      .from(s.branches)
      .innerJoin(s.branchSettings, and(eq(s.branchSettings.branchId, s.branches.id), eq(s.branchSettings.grp, POS_MENU_GROUP.id), isNull(s.branchSettings.sameAs)))
      .where(inArray(s.branches.id, uyeler))
  ).filter(anaPlanSubesi);
  if (!subeler.length) return [];
  const products = await tx.select({ ...rowColumns, price: s.products.price }).from(s.products).where(inArray(s.products.saleItemId, ids));
  const p = s.saleItemBranchPrices;
  const satirlar = await tx
    .select({ saleItemId: p.saleItemId, branchId: p.branchId, priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: p.effectiveFrom })
    .from(p)
    .where(and(inArray(p.saleItemId, ids), inArray(p.branchId, subeler.map((b) => b.id)), eq(p.source, "site")));
  const now = at.getTime();
  const oynayan = subeler.filter((sube) =>
    bound.some((b) => {
      if (!(members.get(b.id) ?? []).includes(sube.id)) return false;
      const taban = urunTabani(products.filter((x) => x.saleItemId === b.id) as (Row & { price: number })[]);
      if (!taban) return false;
      const kendi = satirlar.filter((r) => r.saleItemId === b.id && r.branchId === sube.id).map((r) => ({ priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: iso(r.effectiveFrom) }));
      const cizgi = (k: AnaKopya) => cizgiMetni(taban, canliAnaSatirlar(k, b.siteMenuId), kendi, now);
      return cizgi(eski) !== cizgi(yeni);
    }),
  );
  const out = oynayan.map((b) => b.id).sort();
  await touchBranchMenu(tx, out, at);
  return out;
}

/**
 * Menüden kaldırma (P10, M-C2; tasarım §8.3): bağlı kalemde sitenin `archived`'ının aynası. Sitenin kopyası (çekme ya da
 * yazımın yanıtı) bir bağlı kalemi menüden kaldırdıysa ya da geri koyduysa satış kaleminin `menu_removed_at`'i yazılır;
 * kalemin `rev`'i ve üyesi olduğu bütün şubelerin sayacı aynı işlemde artar (kaldırma her şubenindir). Durumu zaten aynı
 * olan kaleme dokunulmaz (her pingde koşar, değişmeyen kopya hiçbir şey yazmaz). Eski site alanı göndermez: kaldırılmamış
 * sayılır. Çağıranın işleminde, menü kilidi altında. Döner: durumu değişen kalemler
 */
export async function mirrorSiteArchived(tx: Tx, items: readonly { id: string; archived?: boolean }[], at: Date = new Date()): Promise<number[]> {
  const want = new Map(items.map((i) => [i.id, i.archived === true]));
  if (!want.size) return [];
  const bound = await tx
    .select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId, menuRemovedAt: s.saleItems.menuRemovedAt })
    .from(s.saleItems)
    .where(and(inArray(s.saleItems.siteMenuId, [...want.keys()]), isNull(s.saleItems.archivedAt)));
  const changed: number[] = [];
  for (const b of bound.sort((x, y) => x.id - y.id)) {
    const removed = want.get(b.siteMenuId!) === true;
    if (removed === (b.menuRemovedAt !== null)) continue;
    await tx.update(s.saleItems).set({ menuRemovedAt: removed ? at : null }).where(eq(s.saleItems.id, b.id));
    changed.push(b.id);
  }
  await touchSaleItems(tx, changed, at);
  return changed;
}

/**
 * Bağsız kalemi menüden kaldırır ya da geri koyar (P10; tasarım §2.4 "Taban fiyat, ad, kategori, menüden kaldır: bağlı
 * olmayan kalemde yalnız panel"): `menu_removed_at`. Şube satırları ve fiyatları yerinde kalır; kasaya `onMenu: false`
 * gider ve geri koyunca kalem her şubede eski hâliyle döner. Bağlı kalemde UserError (önce sitede yazılır:
 * src/server/site-menu/item-writes.ts). Değiştiyse kalemin `rev`'i ve üyesi olduğu şubelerin sayacı aynı işlemde artar.
 * Çağıranın işleminde, menü kilidi alındıktan sonra. Döner: değişti mi, kalemin adı ve üyesi olduğu şubeler
 */
export async function setSaleItemMenuRemoved(
  tx: Tx,
  input: { saleItemId: number; removed: boolean; by: string; at?: Date },
): Promise<{ changed: boolean; name: string; branches: string[] }> {
  const at = input.at ?? new Date();
  const [item] = await tx
    .select({ id: s.saleItems.id, name: s.saleItems.name, siteMenuId: s.saleItems.siteMenuId, archivedAt: s.saleItems.archivedAt, menuRemovedAt: s.saleItems.menuRemovedAt })
    .from(s.saleItems)
    .where(eq(s.saleItems.id, input.saleItemId))
    .limit(1);
  if (!item || item.archivedAt !== null) throw new UserError(dilli(kararHata, (m) => m.urunYok));
  if (item.siteMenuId !== null) throw new UserError("Bu ürün laffogato.net'e bağlı: menüden kaldırma önce sitede yazılır; sayfayı yenileyin.");
  const branches = (await saleItemBranchIds(tx, [item.id])).sort();
  if (input.removed === (item.menuRemovedAt !== null)) return { changed: false, name: item.name, branches };
  await tx
    .update(s.saleItems)
    .set({ menuRemovedAt: input.removed ? at : null, updatedBy: input.by })
    .where(eq(s.saleItems.id, item.id));
  await touchSaleItems(tx, [item.id], at);
  return { changed: true, name: item.name, branches };
}

/**
 * Kalemin elle verilen görseli (`image_url`; kural src/lib/menu/urun-gorseli.ts): adres verilir ya da kaldırılır (null).
 * Bağlı kalemde de yazılır (görsel kasaya gider; siteye yazılmaz, sitenin müşteri menüsü değişmez). Adres aynıysa hiçbir
 * şey yazılmaz. Değiştiyse kalemin `rev`'i ve üyesi olduğu şubelerin sayacı aynı işlemde artar. Çağıranın işleminde, menü
 * kilidi alındıktan sonra; adresi çağıran denetler. Döner: değişti mi, kalemin adı ve üyesi olduğu şubeler
 */
export async function setSaleItemImage(
  tx: Tx,
  input: { saleItemId: number; url: string | null; by: string; at?: Date },
): Promise<{ changed: boolean; name: string; branches: string[] }> {
  const at = input.at ?? new Date();
  const [item] = await tx
    .select({ id: s.saleItems.id, name: s.saleItems.name, imageUrl: s.saleItems.imageUrl, archivedAt: s.saleItems.archivedAt })
    .from(s.saleItems)
    .where(eq(s.saleItems.id, input.saleItemId))
    .limit(1);
  if (!item || item.archivedAt !== null) throw new UserError(dilli(kararHata, (m) => m.urunYok));
  const branches = (await saleItemBranchIds(tx, [item.id])).sort();
  const url = input.url?.trim() || null;
  if ((item.imageUrl ?? null) === url) return { changed: false, name: item.name, branches };
  await tx.update(s.saleItems).set({ imageUrl: url, updatedBy: input.by }).where(eq(s.saleItems.id, item.id));
  await touchSaleItems(tx, [item.id], at);
  return { changed: true, name: item.name, branches };
}

/**
 * Kalemin site bağı kalktı (bağlantı kaldırıldı ya da kalem sitede silindi; `retarget` → bağsız): sitenin kuralıyla
 * açılmış şube satırları kapanır (`on_menu = false`, `customer_menu = false`; satır silinmez, kasa "kaldırıldı"yı okur).
 * Kalem bağsız var olan ürünlerin geri doldurma kuralındaki gibi Şubesiz olur (tasarım §2.3 madde 4): kendiliğinden
 * kasaya gitmesin (karma şubesinin kasası bağsız ve menüdeki kalemi yeni panel ürünü olarak açar, siteden gelenin ikizi
 * ya da sitede silinmiş ürünün geri gelmesi olurdu). Yönetici ürün kartından şubesini seçince gider. Kalemin imzası
 * değiştiği için eşitlemenin sonunda `rev` ve şubelerin işareti artar
 */
async function dropBranchesOnUnlink(tx: Tx, saleItemId: number, at: Date): Promise<void> {
  await tx
    .update(s.saleItemBranches)
    .set({ onMenu: false, customerMenu: false, updatedAt: at })
    .where(and(eq(s.saleItemBranches.saleItemId, saleItemId), or(eq(s.saleItemBranches.onMenu, true), eq(s.saleItemBranches.customerMenu, true))));
}

/**
 * Bağsız kalem siteye bağlandı (`retarget` → bağlı): kalemin anı gelmemiş bütün şube fiyatı satırları silinir (bağlı
 * kalemin şube fiyatı sitenin, tasarım §2.4; o satırlar artık hiçbir yoldan iptal edilemezdi). Kaynağı ne olursa olsun:
 * önceki bir bağdan kalmış `site` satırı da gider (KALANLAR §4 11b N1). Bağlanılan kalemin sitede kopyası yoksa ayna
 * hiçbir satırı silmez (`aynaSilebilir`); kalıntı `site` satırı bağlı okuyucuda okunur, kasa ertesi gün eski bağın
 * planladığı fiyatı satardı. Önizleme bu satırları sayar (src/server/site-menu/link-prices.ts › futureItemPlans).
 * Yürürlüğe girmiş satırlar geçmiş olarak kalır; bağlı kalemde panel satırı okunmaz (`loadBranchMenu`)
 */
async function dropFuturePrices(tx: Tx, saleItemId: number, now: Date): Promise<void> {
  await tx
    .delete(s.saleItemBranchPrices)
    .where(and(eq(s.saleItemBranchPrices.saleItemId, saleItemId), sql`${s.saleItemBranchPrices.effectiveFrom} > ${now.toISOString()}::timestamptz`));
}

/**
 * İki boylu bağsız kalemin bir boyu adı ya da boyu değişip yeni açılan bağsız kaleme geçiyor (KALANLAR §4 11b N3; "new").
 * Giden boyun şube fiyatları yeni kaleme taşınır: şube şube `now`'daki kural (kendi anıyla) ve ileri tarihli satırlar,
 * giden boyun değeriyle (M: satırın M'si; L: kendi fiyatıysa L'si, tabanı izliyorsa "tabana dön"). Yeni kalemde tek satır
 * vardır; tek satırlı kalemde satırın M'si o boyun fiyatıdır (slotRows). Değeri değişmeyen satır yazılmaz. Yoksa giden boy
 * şubede tabana düşerdi (Marina'da M 120 yerine 95 ₺) ve geri dönünce (joinsLoneL) önceki kalemden tabanı alırdı. Yazılan
 * satırlar `panel`dir (bağsız kalem, iptal edilebilir). Kalan boyun satırları keepLoneLPrices'la çevrilir. Yeni kalemin
 * `rev`'i 1 kalır; eski kalemin imzası değiştiği için `rev`'i syncSaleItems'ta artar
 */
async function carryLeavingPrices(tx: Tx, from: SaleItemState<Row>, toId: number, row: Row, now: Date): Promise<void> {
  if (row.siteMenuId !== null || from.siteMenuId !== null || from.rows.length !== 2) return;
  const other = from.rows.find((r) => r.id !== row.id);
  if (!other || other.siteMenuId !== null) return;
  /** Giden boy: kalan satır L ise M gidiyor, değilse L */
  const slot: "M" | "L" = other.size === "L" ? "M" : "L";
  const p = s.saleItemBranchPrices;
  const t = now.getTime();
  const rows = await tx
    .select({ branchId: p.branchId, priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: p.effectiveFrom, createdBy: p.createdBy, createdAt: p.createdAt })
    .from(p)
    .where(eq(p.saleItemId, from.id));
  const valueOf = (r: (typeof rows)[number]) => (slot === "M" ? r.priceMinor : r.priceMinor !== null && r.priceMinorL > 0 ? r.priceMinorL : null);
  for (const b of [...new Set(rows.map((r) => r.branchId))].sort()) {
    const mine = rows.filter((r) => r.branchId === b).sort((x, y) => x.effectiveFrom.getTime() - y.effectiveFrom.getTime());
    const rule = mine.filter((r) => r.effectiveFrom.getTime() <= t).at(-1);
    let prev: number | null = null;
    for (const r of [...(rule ? [rule] : []), ...mine.filter((x) => x.effectiveFrom.getTime() > t)]) {
      const v = valueOf(r);
      if (v === prev) continue;
      prev = v;
      await tx
        .insert(p)
        .values({ saleItemId: toId, branchId: b, priceMinor: v, priceMinorL: 0, effectiveFrom: r.effectiveFrom, source: "panel", createdBy: r.createdBy, createdAt: r.createdAt })
        .onConflictDoNothing();
    }
  }
}

/**
 * İki boylu bağsız kalemin bir boyu adı ya da boyu değişip yeni açılan bağsız kaleme geçiyor (KALANLAR §4 11b, DP3;
 * carryLeavingPrices'ın yanında). Yeni kalem eski kalemin şube satırlarını (hangi şubelerde; menüde mi, müşteri
 * menüsünde mi, sırası) ve kalemin kasaya giden ayarlarını devralır: "menüden kaldırıldı" (P10), KDV oranı, hizmet
 * bayrağı ve görsel (tek boylu ürünün adı değişince kalem aynı kalıp bunları korur; iki boyun ikisi de değişince boylar
 * bu yeni kalemde birleşir). Yoksa yeni kalemin hiçbir şubede satırı olmaz, giden boy kasa menüsünden düşerdi (şube
 * fiyatı da yazılamazdı: üye değil). Yalnız var olan satırlar kopyalanır: kalem yeni şubeye girmez, menüden çıkarılmış
 * şube çıkarılmış kalır. Şube satırlarının `rev`'i 0'dan başlar (yeni kalem); şubelerin menü işareti syncSaleItems'ın
 * sonunda (yeni açılan kalemin şubeleri) artar. Eski kalem değişmez
 */
async function carryLeavingMembership(tx: Tx, fromId: number, toId: number, at: Date, by: string | null): Promise<void> {
  const b = s.saleItemBranches;
  const rows = await tx.select({ branchId: b.branchId, onMenu: b.onMenu, customerMenu: b.customerMenu, sortOrder: b.sortOrder }).from(b).where(eq(b.saleItemId, fromId));
  if (rows.length) {
    await tx
      .insert(b)
      .values(rows.map((r) => ({ saleItemId: toId, branchId: r.branchId, onMenu: r.onMenu, customerMenu: r.customerMenu, sortOrder: r.sortOrder, addedBy: by, addedAt: at, updatedAt: at })))
      .onConflictDoNothing();
  }
  const [from] = await tx
    .select({ menuRemovedAt: s.saleItems.menuRemovedAt, kdvRate: s.saleItems.kdvRate, isService: s.saleItems.isService, imageKey: s.saleItems.imageKey, imageUrl: s.saleItems.imageUrl })
    .from(s.saleItems)
    .where(eq(s.saleItems.id, fromId))
    .limit(1);
  if (from) await tx.update(s.saleItems).set(from).where(eq(s.saleItems.id, toId));
}

/** Boylar birleşirken (restoreLoneLPrices) yazılan satırın "Kim"i: Fiyatlar › Geçmiş'te nereden geldiği görünür */
const JOIN_SUFFIX = " (boylar birleşirken)";
const joinActor = (by: string) => `${by}${JOIN_SUFFIX}`;

/**
 * İki boylu bağsız kalem tek L'ye düştü (KALANLAR §4 #11 b): M'si siteye bağlandı (bölünme), adı ya da boyu değişip
 * kalemden çıktı (syncSaleItems) ya da silindi (src/server/actions/products.ts › deleteProduct). Tek satırlı bağsız
 * kalemde L kalemin tek fiyatıdır (M yuvası, slotRows): kalemin şube satırlarının M'si artık L'ye uygulanırdı (Marina'da
 * L 140 yerine 120 ₺). Satırlar L'nin değerine çevrilir: L'si kendi fiyatıysa o, L'si tabanı izliyorsa "tabana dön"
 * (taban artık L'nin fiyatı); "tabana dön" satırı aynı kalır. Bütün satırlar (geçmiş ve ileri tarihli) çevrilir:
 * okuyucular satırları kalemin bugünkü boylarıyla okur. Boylar birleşirken yazılmış satır (joinActor) çevrimde "tabana
 * dön" olur ve hiçbir fiyatı değiştirmiyorsa (önceki satır da "tabana dön" ya da yok) silinir: bağla-kaldır döngüsü satır
 * biriktirmez. Yalnız iki boylu kalemin tek L'ye düştüğü anda çağrılır (iki kez çevrim L'yi siler). Kalemin imzası
 * (satırları) değiştiği için `rev` ve şubelerin işareti çağıranda artar. Döner: satırı çevrilen kalemler
 */
export async function keepLoneLPrices(tx: Tx, ids: readonly number[]): Promise<number[]> {
  const changed: number[] = [];
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    const [item] = await tx.select({ siteMenuId: s.saleItems.siteMenuId, archivedAt: s.saleItems.archivedAt }).from(s.saleItems).where(eq(s.saleItems.id, id)).limit(1);
    if (!item || item.siteMenuId !== null || item.archivedAt !== null) continue;
    const rows = await tx.select({ size: s.products.size, siteMenuId: s.products.siteMenuId }).from(s.products).where(eq(s.products.saleItemId, id));
    if (rows.length !== 1 || rows[0].size !== "L" || rows[0].siteMenuId !== null) continue;
    const p = s.saleItemBranchPrices;
    const done = await tx
      .update(p)
      .set({ priceMinor: sql`case when ${p.priceMinor} is not null and ${p.priceMinorL} > 0 then ${p.priceMinorL} else null end`, priceMinorL: 0 })
      .where(and(eq(p.saleItemId, id), or(isNotNull(p.priceMinor), sql`${p.priceMinorL} > 0`)))
      .returning({ branchId: p.branchId });
    await tx.execute(sql`
      delete from sale_item_branch_prices x
      where x.sale_item_id = ${id} and x.price_minor is null and x.created_by like ${`%${JOIN_SUFFIX}`}
        and coalesce((
          select y.price_minor is null from sale_item_branch_prices y
          where y.sale_item_id = x.sale_item_id and y.branch_id = x.branch_id and y.effective_from < x.effective_from
          order by y.effective_from desc limit 1
        ), true)`);
    if (done.length) changed.push(id);
  }
  return changed;
}

/**
 * keepLoneLPrices'ın tersi (KALANLAR §4 #11 b): bağsız M, satırı yalnız bağsız bir L olan kaleme katılıyor (bağı kalktı:
 * Bağlantıyı kaldır ya da site kalemi silindi; yeni ürün; adı ya da boyu değişip başka kalemden geldi). Tek satırlı
 * kalemde satırların M'si L'nin fiyatıdır (keepLoneLPrices çevirdi ya da L tek başına açıldı); M katılınca okuyucular
 * M'yi M'nin, L'yi L'nin yerinden okur
 */
function joinsLoneL(row: Row, to: SaleItemState<Row>): boolean {
  if (row.siteMenuId !== null || row.size === "L" || to.siteMenuId !== null) return false;
  return to.rows.length === 1 && to.rows[0].size === "L" && to.rows[0].siteMenuId === null;
}

/**
 * Satırları iki boy biçimine döndürür (joinsLoneL). L'nin kendi fiyatı olan tek boy satırı {M: M'nin o andaki fiyatı, L:
 * eski değer} olur; "tabana dön" satırı aynı kalır. L'si 0'dan büyük satır zaten iki boy biçimindedir (bu çevrimden önce
 * bölünmüş kalem): dokunulmaz. M'nin fiyatı şube şube önceki kalemdendir (bağlı kalemde sitenin satırları,
 * loadBranchMenu'nun kuralı, satırın bağ kalkmadan önceki yuvasının sütunundan (`slot`; boyundan değil); bağsız kalemde
 * bütün satırları; yoksa M'nin tabanı), satırın anında (geçmiş satırda `now`):
 * bağ kalkınca sitenin son fiyatı panelin başlangıcı olur, sitede planlanmış ileri tarihli fiyat da kalır. M'nin fiyatı
 * kalemde satırı olmayan bir anda değişiyorsa (`now`'da L tabanı izlerken M tabandan farklı, ya da önceki kalemin ileri
 * tarihli satırı) o ana {M, L'nin o andaki değeri} satırı yazılır (Kim joinActor). Kalemin satırları değiştiği için
 * `rev` ve şubelerin işareti syncSaleItems'ta artar
 */
async function restoreLoneLPrices(
  tx: Tx,
  targetId: number,
  productId: number,
  current: SaleItemState<Row> | null,
  now: Date,
  by: string | null,
  slot: SiteMenuSlot | null | undefined,
): Promise<void> {
  const inputs = await loneLInputs(tx, targetId, productId, current, slot, now.getTime());
  if (!inputs) return;
  const p = s.saleItemBranchPrices;
  // Yazılan satır her zaman `panel`: kalem bağsızdır ve satır iptal edilebilir kalır (KALANLAR §4 11b N1). `site` yazılsaydı
  // kalem sonra başka bir site kalemine bağlanınca dropFuturePrices'tan önce silinmez, kasa eski planı satardı
  const source = "panel" as const;
  const createdBy = joinActor(current !== null && current.siteMenuId !== null ? "laffogato.net" : (by ?? "panel"));
  const yazilan = loneLRestoreWrites(inputs, now.getTime());
  for (const w of yazilan) {
    const value = { priceMinor: w.priceMinor, priceMinorL: w.priceMinorL };
    if (!w.insert) {
      await tx.update(p).set(value).where(and(eq(p.saleItemId, targetId), eq(p.branchId, w.branchId), eq(p.effectiveFrom, w.effectiveFrom)));
    } else {
      await tx
        .insert(p)
        .values({ saleItemId: targetId, branchId: w.branchId, ...value, effectiveFrom: w.effectiveFrom, source, createdBy, createdAt: now })
        .onConflictDoNothing();
    }
  }
  // Boyların bağı ekranda tek tek kalkar: önce kalkan L'nin yeni kaleminin hiçbir şubede satırı yoktur. Ana şubenin kalan
  // planı Fiyatlar › Şube fiyatı'nda görünsün ve iptal edilebilsin diye o şubenin satırı da açılır (menüde değil)
  if (current && current.siteMenuId !== null && yazilan.some((w) => w.insert && w.branchId === AYNA_ANA_SUBE && w.effectiveFrom > now)) {
    await tx
      .insert(s.saleItemBranches)
      .values({ saleItemId: targetId, branchId: AYNA_ANA_SUBE, onMenu: false, customerMenu: false, addedBy: by, addedAt: now, updatedAt: now })
      .onConflictDoNothing();
  }
}

type PriceRow = { branchId: string; priceMinor: number | null; priceMinorL: number; effectiveFrom: Date };
type PriceWrite = PriceRow & { insert: boolean };
interface LoneLInputs {
  /** Katılan M'nin tabanı */
  mBase: number;
  /**
   * Önceki kalemin satırları (bağlı kalemde yalnız sitenin: loadBranchMenu'nun kuralı), M'nin değeriyle: satır sitenin L
   * yuvasındaysa sitenin L sütunu M'ye çevrilmiş (adoptedValue). Ana şubenin sitede planlanan fiyatı da (anaPlaniKalan)
   */
  prev: PriceRow[];
  /** Hedef kalemin (tek L) satırları */
  rows: PriceRow[];
}

/**
 * restoreLoneLPrices'ın girdisi; ürün yoksa null. Önizleme (sitePlansKeptOnUnlink) de bunu okur. `slot`: katılan satırın
 * bağ kalkmadan önceki yuvası (bilinmiyorsa M). Bağlama boy ile yuvayı eşleştirmez: M boylu ürün sitenin L yuvasına
 * bağlıysa sitenin satırlarında fiyatı L sütunundadır; M'nin fiyatı oradan okunur (adoptSitePlans'ın çevrimi), M
 * sütunundan değil. M'nin tabanı ana şubenin anı gelmiş ama işlenmemiş planıyla (bağ kalkarken önce taban o fiyata iner,
 * src/server/site-menu/sync.ts › anaPlanTabana; önizleme yazmadan aynı sonucu okur)
 */
async function loneLInputs(
  tx: Pick<Tx, "select">,
  targetId: number,
  productId: number,
  current: SaleItemState<Row> | null,
  slot: SiteMenuSlot | null | undefined,
  t: number,
): Promise<LoneLInputs | null> {
  const p = s.saleItemBranchPrices;
  const [prod] = await tx.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, productId)).limit(1);
  if (!prod) return null;
  const cols = { branchId: p.branchId, priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: p.effectiveFrom, source: p.source };
  const bound = current !== null && current.siteMenuId !== null;
  const prevRows = current ? (await tx.select(cols).from(p).where(eq(p.saleItemId, current.id))).filter((r) => !(bound && r.source === "panel")) : [];
  const prev: PriceRow[] = bound && slot === "L" ? prevRows.map((r) => ({ ...r, ...adoptedValue("slotL", r) })) : [...prevRows];
  const rows = await tx.select(cols).from(p).where(eq(p.saleItemId, targetId));
  let mBase = toMinor(prod.price);
  if (current && current.siteMenuId !== null) {
    const kopya = await anaSubeKopyasi(tx, current.siteMenuId);
    prev.push(...(await anaPlaniKalan(tx, [targetId, current.id], kopya, slot === "L" ? "slotL" : "slotM", t)));
    mBase = boyTabani(mBase, slot === "L" ? "L" : "M", canliAnaSatirlar(kopya, current.siteMenuId), t);
  }
  return { mBase, prev, rows };
}

const rulesOf = (rows: readonly PriceRow[], b: string) =>
  rows.filter((r) => r.branchId === b).map((r) => ({ priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: iso(r.effectiveFrom) }));

/** restoreLoneLPrices'ın yazacakları (yalnız hesap): güncellenen satırlar ve yazılacak yeni satırlar (`insert`; varsa yazılmaz) */
function loneLRestoreWrites({ mBase, prev, rows }: LoneLInputs, t: number): PriceWrite[] {
  const out: PriceWrite[] = [];
  /** M'nin `at` anındaki fiyatı (geçmiş an `now` sayılır) önceki kalemde; satırı yoksa taban */
  const mAt = (b: string, at: number) => branchPriceAt({ priceMinor: mBase, priceMinorL: 0 }, rulesOf(prev, b), Math.max(at, t)).priceMinor;
  for (const b of new Set([...rows.map((r) => r.branchId), ...prev.map((r) => r.branchId)])) {
    const mine = rows.filter((r) => r.branchId === b).sort((x, y) => x.effectiveFrom.getTime() - y.effectiveFrom.getTime());
    /** L'nin `at` anındaki kendi fiyatı (çevrimden önceki satırlarla; tabanı izliyorsa 0) */
    const lAt = (at: number) => {
      const r = mine.filter((x) => x.effectiveFrom.getTime() <= at).at(-1);
      return !r || r.priceMinor === null ? 0 : r.priceMinorL > 0 ? r.priceMinorL : r.priceMinor;
    };
    for (const r of mine) {
      if (r.priceMinorL > 0) continue;
      if (r.priceMinor === null) {
        // İleri tarihli "tabana dön" L'yi tabana döndürür; M önceki kalemdeki fiyatında kalır
        const m = mAt(b, r.effectiveFrom.getTime());
        if (r.effectiveFrom.getTime() > t && m !== mBase) out.push({ insert: false, branchId: b, effectiveFrom: r.effectiveFrom, priceMinor: m, priceMinorL: 0 });
        continue;
      }
      out.push({ insert: false, branchId: b, effectiveFrom: r.effectiveFrom, priceMinor: mAt(b, r.effectiveFrom.getTime()), priceMinorL: r.priceMinor });
    }
    const planned = prev.filter((r) => r.branchId === b && r.effectiveFrom.getTime() > t).map((r) => r.effectiveFrom.getTime());
    for (const at of [...new Set([t, ...planned])].sort((x, y) => x - y)) {
      if (mine.some((r) => r.effectiveFrom.getTime() === at)) continue;
      const m = mAt(b, at);
      const l = lAt(at);
      // `now`: L tabanı izlerken M tabandan farklıysa (L'nin kendi satırı M'yi zaten taşıyor). İleri tarihli an: M orada değişiyorsa
      if (at === t ? l > 0 || m === mBase : m === mAt(b, at - 1)) continue;
      const value = m === mBase && l === 0 ? { priceMinor: null, priceMinorL: 0 } : { priceMinor: m, priceMinorL: l };
      out.push({ insert: true, branchId: b, effectiveFrom: new Date(at), ...value });
    }
  }
  return out;
}

/**
 * Satır kalan bağsız L'nin kalemine katılınca (restoreLoneLPrices) sitenin planlarından gerçekten kalanlar: yazımlardan
 * sonraki satırlarla M'nin fiyatı planın anında değişiyorsa o an ve M'nin değeri (tabana dönüş: null). L'nin fiyatı
 * panelindir: sitenin planı L'ye uygulanmaz; yalnız L'yi değiştiren plan kalmaz
 */
function loneLKeptPlans(inputs: LoneLInputs, t: number): { branchId: string; effectiveFrom: Date; priceMinor: number | null }[] {
  const final = new Map(inputs.rows.map((r) => [`${r.branchId}|${r.effectiveFrom.getTime()}`, r]));
  for (const w of loneLRestoreWrites(inputs, t)) {
    const k = `${w.branchId}|${w.effectiveFrom.getTime()}`;
    if (!(w.insert && final.has(k))) final.set(k, w);
  }
  const rows = [...final.values()];
  const mOf = (b: string, at: number) => branchPriceAt({ priceMinor: inputs.mBase, priceMinorL: 0 }, rulesOf(rows, b), at).priceMinor;
  const seen = new Set<string>();
  return inputs.prev.flatMap((r) => {
    const at = r.effectiveFrom.getTime();
    const k = `${r.branchId}|${at}`;
    if (at <= t || seen.has(k)) return [];
    seen.add(k);
    const m = mOf(r.branchId, at);
    return m === mOf(r.branchId, at - 1) ? [] : [{ branchId: r.branchId, effectiveFrom: r.effectiveFrom, priceMinor: m === inputs.mBase ? null : m }];
  });
}

/**
 * restoreLoneLPrices'ın karşılığı: bağsız L, satırı yalnız bağsız bir M olan kaleme katılıyor (adı ya da boyu değişip
 * başka bağsız kalemden geldi). Örnek: iki boylu kalemin önce M'sinin, sonra L'sinin adı değişir; M yeni kalemi açıp
 * kendi şube fiyatlarını götürür (carryLeavingPrices), L sonra o kaleme katılır
 */
function joinsLoneM(row: Row, to: SaleItemState<Row>): boolean {
  if (row.siteMenuId !== null || row.size !== "L" || to.siteMenuId !== null) return false;
  return to.rows.length === 1 && to.rows[0].size === "M" && to.rows[0].siteMenuId === null;
}

/**
 * Katılan L'nin şube fiyatları hedefin L sütununa yazılır (joinsLoneM). Yoksa L hedefte tabana düşerdi (Marina'da L 140
 * yerine 110 ₺). L'nin fiyatı şube şube önceki bağsız kalemindendir (tek satırlı kalemde satırın M'si; iki boylu kalemde
 * L kendi fiyatıysa L'si, tabanı izliyorsa taban), satırın anında (geçmiş satırda `now`); önceki kalemde satırı yoksa L
 * tabanı izler. Hedefin satırları şube şube: kendi fiyatlı satırın L'si L'nin o andaki fiyatı olur (0: taban); ileri
 * tarihli "tabana dön" satırı L'nin kendi fiyatı sürüyorsa {M taban, L} olur. L'nin fiyatı hedefte satırı olmayan bir
 * anda değişiyorsa (`now`'da ya da önceki kalemin ileri tarihli satırında) o ana {M'nin o andaki değeri, L} satırı yazılır
 * (Kim joinActor, `panel`: kalem bağsız, satır iptal edilebilir). Bir şubenin satırları öbür şubeyi değiştirmez. Önceki
 * kalem bağlıysa (bağı kalkan L) dokunulmaz. Kalemin satırları değiştiği için `rev` ve şubelerin işareti
 * syncSaleItems'ta artar
 */
async function carryJoiningLPrices(
  tx: Tx,
  targetId: number,
  mProductId: number,
  row: Row,
  current: SaleItemState<Row> | null,
  now: Date,
  by: string | null,
): Promise<void> {
  if (!current || current.siteMenuId !== null || current.rows.length < 1 || current.rows.length > 2) return;
  const other = current.rows.find((r) => r.id !== row.id) ?? null;
  if (current.rows.length === 2 && (!other || other.siteMenuId !== null)) return;
  /** Önceki kalemde L'nin yuvası: tek satırlı kalemde M (slotRows); iki boyluda öbür satır L ise M, değilse L */
  const slot: "M" | "L" = !other || other.size === "L" ? "M" : "L";
  const p = s.saleItemBranchPrices;
  const [prod] = await tx.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, mProductId)).limit(1);
  if (!prod) return;
  const mBase = toMinor(prod.price);
  const t = now.getTime();
  const cols = { branchId: p.branchId, priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: p.effectiveFrom };
  const byTime = (x: { effectiveFrom: Date }, y: { effectiveFrom: Date }) => x.effectiveFrom.getTime() - y.effectiveFrom.getTime();
  const prev = (await tx.select(cols).from(p).where(eq(p.saleItemId, current.id))).sort(byTime);
  const lValue = (r: (typeof prev)[number]) => (r.priceMinor === null ? null : slot === "M" ? r.priceMinor : r.priceMinorL > 0 ? r.priceMinorL : null);
  /** L'nin `at` anındaki kendi fiyatı önceki kalemde (geçmiş an `now` sayılır); tabanı izliyorsa 0 */
  const lAt = (b: string, at: number) => {
    const r = prev.filter((x) => x.branchId === b && x.effectiveFrom.getTime() <= Math.max(at, t)).at(-1);
    return (r ? lValue(r) : null) ?? 0;
  };
  const createdBy = joinActor(by ?? "panel");
  const rows = (await tx.select(cols).from(p).where(eq(p.saleItemId, targetId))).sort(byTime);
  for (const b of [...new Set([...rows, ...prev].map((r) => r.branchId))].sort()) {
    const mine = rows.filter((r) => r.branchId === b);
    /** Hedefin şubedeki satırları yazımdan sonra (an sırasıyla; M null: "tabana dön", L 0: taban), yazılanlar dahil */
    const after: { at: number; m: number | null; l: number }[] = [];
    for (const r of mine) {
      const at = r.effectiveFrom.getTime();
      const l = lAt(b, at);
      const where = and(eq(p.saleItemId, targetId), eq(p.branchId, b), eq(p.effectiveFrom, r.effectiveFrom));
      if (r.priceMinor === null) {
        // "Tabana dön": geçmişteki satır yerinde kalır (gerekirse `now`'a satır yazılır); ileri tarihlide L'nin kendi fiyatı sürüyorsa M taban, L kendi fiyatı
        if (at > t && l > 0) {
          await tx.update(p).set({ priceMinor: mBase, priceMinorL: l }).where(where);
          after.push({ at, m: mBase, l });
        } else after.push({ at, m: null, l: 0 });
        continue;
      }
      if (r.priceMinorL !== l) await tx.update(p).set({ priceMinorL: l }).where(where);
      after.push({ at, m: r.priceMinor, l });
    }
    const planned = prev.filter((r) => r.branchId === b && r.effectiveFrom.getTime() > t).map((r) => r.effectiveFrom.getTime());
    for (const at of [...new Set([t, ...planned])].sort((x, y) => x - y)) {
      if (after.some((x) => x.at === at)) continue;
      const rule = after.filter((x) => x.at <= at).sort((x, y) => x.at - y.at).at(-1);
      const l = lAt(b, at);
      if ((rule?.l ?? 0) === l) continue;
      const m = rule?.m ?? null;
      const value = m === null && l === 0 ? { priceMinor: null, priceMinorL: 0 } : { priceMinor: m ?? mBase, priceMinorL: l };
      await tx
        .insert(p)
        .values({ saleItemId: targetId, branchId: b, ...value, effectiveFrom: new Date(at), source: "panel", createdBy, createdAt: now })
        .onConflictDoNothing();
      after.push({ at, m: value.priceMinor, l });
    }
  }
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

/** Satırın girebileceği kalemler (chooseSaleItem'ın adayları): bağlı satırda aynı site kalemi, bağsızda aynı adın bağsız kalemleri */
async function candidateItemIds(tx: Pick<Tx, "selectDistinct">, row: Pick<Row, "siteMenuId" | "name">): Promise<number[]> {
  const rows = await tx
    .selectDistinct({ id: s.saleItems.id })
    .from(s.saleItems)
    .leftJoin(s.products, eq(s.products.saleItemId, s.saleItems.id))
    .where(
      and(
        isNull(s.saleItems.archivedAt),
        row.siteMenuId ? eq(s.saleItems.siteMenuId, row.siteMenuId) : and(isNull(s.saleItems.siteMenuId), eq(s.products.name, row.name)),
      ),
    );
  return rows.map((c) => c.id);
}

/**
 * Bağı kalkan kalem (`retarget` → bağsız): sitenin planladığı, anı gelmemiş şube fiyatı satırları panelin satırı olur
 * (`source` 'site' → 'panel'; değer, an ve "Kim" aynı). Kalem artık bağsız: okuyucu bütün satırlarını okur (sitenin son
 * fiyatı ve planı panelin başlangıcıdır; boylar birleşirken restoreLoneLPrices'ın yazdığı gibi), ama ayna bağsız kaleme
 * dokunmaz ve iptal (cancelPanelBranchPrice) yalnız panelin satırını siler: `site` kalsaydı plan hiçbir yoldan iptal
 * edilemezdi, Fiyatlar'daki "İptal" "bu satır artık yok" derdi. Kalem sonra bir site kalemine bağlanınca dropFuturePrices
 * bunları da kaldırır. İki satırlı kalemde değer aynı kalır; tek satırlı kalemde satırlar satırın bağ kalkmadan önceki
 * yuvasına göre çevrilir (itemShape; ürünün boyu değil: bağlama boy ile yuvayı eşleştirmez). `slots`: bağı bu yazımda
 * kalkan satırların önceki yuvası. Önizleme: sitePlansKeptOnUnlink (aynı çevrimle: adoptedValue).
 *
 * Ana şubenin (Tuzla) planı tabloda yoktur (aynalanmaz): `siteMenuId`'nin (bağın önceki kalemi) kopyasından okunur ve
 * Tuzla'nın kendi panel satırı olur (anaPlaniKalan)
 */
async function adoptSitePlans(tx: Tx, saleItemId: number, now: Date, slots: ReadonlyMap<number, SiteMenuSlot | null> | undefined, siteMenuId: string | null): Promise<void> {
  const p = s.saleItemBranchPrices;
  const rows = await tx.select({ id: s.products.id, size: s.products.size }).from(s.products).where(eq(s.products.saleItemId, saleItemId));
  const shape = itemShape(rows, (id) => slots?.get(id));
  // Sitenin satırları iki yuva biçimindedir ({M, L}); bağsız tek satırlı kalem satırın M sütununu okur (slotRows): L
  // yuvasındaki satırın fiyatı L sütunundan M'ye taşınır (keepLoneLPrices'ın çevrimi), M yuvasındakinin L'si okunmaz
  // (sıfırlanır). Geçmiş satırlar da: bugünkü fiyat sitenin son satırındandır. Kalem yeniden bağlanınca ayna sitenin
  // satırlarını yeniden yazar
  if (shape === "slotL") {
    await tx
      .update(p)
      .set({ priceMinor: sql`case when ${p.priceMinor} is not null and ${p.priceMinorL} > 0 then ${p.priceMinorL} else null end`, priceMinorL: 0 })
      .where(and(eq(p.saleItemId, saleItemId), eq(p.source, "site"), or(isNotNull(p.priceMinor), sql`${p.priceMinorL} > 0`)));
  } else if (shape === "slotM") {
    await tx
      .update(p)
      .set({ priceMinorL: 0 })
      .where(and(eq(p.saleItemId, saleItemId), eq(p.source, "site"), sql`${p.priceMinorL} > 0`));
  }
  await tx
    .update(p)
    .set({ source: "panel" })
    .where(and(eq(p.saleItemId, saleItemId), eq(p.source, "site"), sql`${p.effectiveFrom} > ${now.toISOString()}::timestamptz`));
  if (siteMenuId === null) return;
  for (const r of await anaPlaniKalan(tx, [saleItemId], await anaSubeKopyasi(tx, siteMenuId), shape, now.getTime())) {
    await tx
      .insert(p)
      .values({ saleItemId, branchId: r.branchId, priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: r.effectiveFrom, source: "panel", createdBy: SITE_KIM, createdAt: r.createdAt ?? now })
      .onConflictDoNothing();
  }
}

/**
 * Bağ kalkınca panelde kalacak ana şube planı: kopyanın anı gelmemiş satırları (kalanAnaPlan), kalemin boyuna çevrilmiş
 * değerle; kalemin boyunu değiştirmeyen satır (tek L'de yalnız M'nin planı, L'yi yeniden aynı fiyata getiren plan) girmez.
 * `saleItemIds`: bağı kalkan kalem ve (boylar birleşirken) katıldığı kalem; ana şubede hiçbirinin satırı yoksa boş: satır
 * Fiyatlar › Şube fiyatı'nda görünmez, iptal edilemezdi. Yazım (adoptSitePlans, restoreLoneLPrices) ve önizleme
 * (sitePlansKeptOnUnlink) aynı hesabı okur. `kopya` tek kalemin satırlarıdır
 */
async function anaPlaniKalan(db: ReadDb, saleItemIds: number[], kopya: AnaKopya, shape: ReturnType<typeof itemShape>, t: number): Promise<(PriceRow & { createdAt: Date | null })[]> {
  const rows = kalanAnaPlan(kopya.rows, t)
    .flatMap((r) => {
      const value = adoptedValue(shape, r);
      return value.priceMinor === null ? [] : [{ branchId: AYNA_ANA_SUBE, ...value, effectiveFrom: new Date(r.effectiveFrom), createdAt: r.createdAt ? new Date(r.createdAt) : null }];
    })
    .filter((r, i, all) => i === 0 || r.priceMinor !== all[i - 1].priceMinor || r.priceMinorL !== all[i - 1].priceMinorL);
  if (!rows.length) return [];
  const uye = await db
    .select({ branchId: s.saleItemBranches.branchId })
    .from(s.saleItemBranches)
    .where(and(inArray(s.saleItemBranches.saleItemId, saleItemIds), eq(s.saleItemBranches.branchId, AYNA_ANA_SUBE)))
    .limit(1);
  return uye.length ? rows : [];
}

/** Bağdan kalan planın "Kim"i: sitenin satırının ya da boylar birleşirken yazılanın */
const SITE_KIM = "laffogato.net";

/** Satır bağdan kalan ana şube planı mı (adoptSitePlans, restoreLoneLPrices) */
const bagdanKalan = (r: { source: string; createdBy: string | null }) => r.source === "panel" && (r.createdBy === SITE_KIM || r.createdBy === joinActor(SITE_KIM));

/**
 * Ana şubenin bağsız kalemde `at` anında yürürlükteki satırı, bağdan kalan plansa (adoptSitePlans, restoreLoneLPrices);
 * değilse null. `kendi`: altında ana şubenin elle yazılmış (ya da sabitlenmiş) kendi fiyatı var. "Tabana dön" satırı
 * (kalanPlaniKapat'ınki de) kendi fiyatı bitirir: onun altındaki daha eski fiyat sayılmaz
 */
async function yururluktekiKalanPlan(tx: Tx, saleItemId: number, at: Date): Promise<{ priceMinor: number; priceMinorL: number; createdBy: string | null; kendi: boolean } | null> {
  const p = s.saleItemBranchPrices;
  const rows = await tx
    .select({ priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, source: p.source, createdBy: p.createdBy })
    .from(p)
    .where(and(eq(p.saleItemId, saleItemId), eq(p.branchId, AYNA_ANA_SUBE), sql`${p.effectiveFrom} <= ${at.toISOString()}::timestamptz`))
    .orderBy(desc(p.effectiveFrom));
  const son = rows.at(0);
  if (!son || son.priceMinor === null || !bagdanKalan(son)) return null;
  return { priceMinor: son.priceMinor, priceMinorL: son.priceMinorL, createdBy: son.createdBy, kendi: (rows.find((r) => r.priceMinor === null || !bagdanKalan(r))?.priceMinor ?? null) !== null };
}

/** Ana şubenin panel satırı, `at` anından itibaren (geçmiş satırlar yerinde kalır); aynı işlemde aynı ana ikinci yazım üstüne yazar */
async function anaPanelSatiri(tx: Tx, saleItemId: number, at: Date, value: { priceMinor: number | null; priceMinorL: number; createdBy: string | null }): Promise<void> {
  const p = s.saleItemBranchPrices;
  await tx
    .insert(p)
    .values({ saleItemId, branchId: AYNA_ANA_SUBE, ...value, effectiveFrom: at, source: "panel", createdAt: at })
    .onConflictDoUpdate({ target: [p.saleItemId, p.branchId, p.effectiveFrom], set: { ...value, source: "panel", createdAt: at } });
}

/**
 * Bağsız ürünün satış fiyatı yazıldı (recordPriceChange): bağdan kalan ve anı gelmiş Tuzla planı yeni fiyatı örtmesin.
 * Bağlıyken plan tabana işlenirdi, sonra yazılan fiyat geçerli olurdu; bağdan kalan satır ise panelin şube fiyatıdır ve
 * tabanın üstündedir. Yazılan boy bu andan sonra ürünün fiyatını izler, öbür boy planın fiyatında kalır; ikisi de
 * tabandaysa satır "tabana dön"dür. Anı gelmemiş plan durur. Tuzla'nın kendi fiyatı (elle ya da sabitlemeyle yazılan)
 * ürünün fiyatıyla değişmez: öyle bir satır yürürlükteyse ya da planın altındaysa dokunulmaz. İşareti çağıran oynatır
 */
export async function kalanPlaniYenile(tx: Tx, productId: number, after: number, by: string, at: Date): Promise<void> {
  const [urun] = await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, productId)).limit(1);
  if (!urun || urun.saleItemId === null) return;
  const plan = await yururluktekiKalanPlan(tx, urun.saleItemId, at);
  if (!plan || plan.kendi) return;
  const { M, L } = slotRows(
    await tx.select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, price: s.products.price }).from(s.products).where(eq(s.products.saleItemId, urun.saleItemId)),
  );
  if (!M || (M.id !== productId && L?.id !== productId)) return;
  const taban = (r: { id: number; price: number }) => toMinor(r.id === productId ? after : r.price);
  const m = M.id === productId ? taban(M) : plan.priceMinor;
  const l = !L || L.id === productId ? 0 : plan.priceMinorL;
  const tabanda = m === taban(M) && (l === 0 || l === taban(L!));
  await anaPanelSatiri(tx, urun.saleItemId, at, tabanda ? { priceMinor: null, priceMinorL: 0, createdBy: by } : { priceMinor: m, priceMinorL: l, createdBy: plan.createdBy });
}

/**
 * Toplu değişiklik geri alındı (recordPriceChange, `source: "undo"`): `toplu` anındaki yazım bağdan kalan planın üstüne
 * yazdıysa (kalanPlaniYenile'nin o andaki satırı hâlâ yürürlükte) geri alınan boy planın fiyatına döner, öbür boy olduğu
 * gibi kalır. Yürürlükteki satır ürünün geri alınan fiyatını (`c.before`) açıkça taşıyorsa (daha sonraki bir toplu
 * değişikliğin geri alınması yazdı) o fiyat da kalmaz: plan bulunursa plana, bulunmazsa ürünün fiyatına döner. Başka her
 * durumda satıra dokunulmaz: plan toplu değişiklikten sonra başladıysa ya da Tuzla'ya bu arada ayrı fiyat yazıldıysa o
 * geçerlidir. İki boy birlikte geri alınırken ikincisi, ilkinin `at` anındaki satırını tamamlar
 */
export async function kalanPlaniGeriAl(tx: Tx, productId: number, toplu: Date, at: Date, c: { before: number; after: number; by: string }): Promise<void> {
  const [urun] = await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, productId)).limit(1);
  if (!urun || urun.saleItemId === null) return;
  const p = s.saleItemBranchPrices;
  const rows = await tx
    .select({ priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: p.effectiveFrom, source: p.source, createdBy: p.createdBy, createdAt: p.createdAt })
    .from(p)
    .where(and(eq(p.saleItemId, urun.saleItemId), eq(p.branchId, AYNA_ANA_SUBE), sql`${p.effectiveFrom} <= ${at.toISOString()}::timestamptz`))
    .orderBy(desc(p.effectiveFrom));
  const son = rows.at(0);
  if (!son) return;
  const { M, L } = slotRows(
    await tx.select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, price: s.products.price }).from(s.products).where(eq(s.products.saleItemId, urun.saleItemId)),
  );
  if (!M || (M.id !== productId && L?.id !== productId)) return;
  const onceki = rows.find((r) => r.effectiveFrom < toplu);
  const topluSatiri = rows.find((r) => r.effectiveFrom.getTime() === toplu.getTime());
  const planDoner = !!topluSatiri && !!onceki && onceki.priceMinor !== null && bagdanKalan(onceki);
  // Panelin yazdığı satır (anaPanelSatiri: yazıldığı an yürürlüğe girer) geri alınan fiyatı taşıyor mu; siteden gelen plan sayılmaz
  const tasiyan =
    son.priceMinor !== null &&
    bagdanKalan(son) &&
    son.createdAt.getTime() === son.effectiveFrom.getTime() &&
    (M.id === productId ? son.priceMinor : son.priceMinorL) === toMinor(c.before);
  if (tasiyan && !planDoner) return kalanPlaniYenile(tx, productId, c.after, c.by, at);
  const topluYururlukte = son === topluSatiri || (son.effectiveFrom.getTime() === at.getTime() && rows[1] === topluSatiri);
  if (!planDoner || (!tasiyan && !topluYururlukte)) return;
  // Satırın boş bıraktığı değer tabandır ("tabana dön"); geri alınmayan boy bugünkü fiyatında kalsın diye açıkça yazılır
  const m = M.id === productId ? onceki.priceMinor : (son.priceMinor ?? toMinor(M.price));
  const l = !L ? 0 : L.id === productId ? onceki.priceMinorL : son.priceMinor === null ? 0 : son.priceMinorL;
  await anaPanelSatiri(tx, urun.saleItemId, at, { priceMinor: m, priceMinorL: l, createdBy: onceki.createdBy });
}

/**
 * Bağsız kalem yeniden siteye bağlandı: Tuzla'nın fiyatı yine kalemin tabanıdır. Yürürlükteki bağdan kalan plan orada
 * biter ("tabana dön"); yoksa bağ bir daha kalkınca eski plan fiyatı geri gelirdi (bağlı kalemde panel satırı okunmaz)
 */
async function kalanPlaniKapat(tx: Tx, saleItemId: number, by: string | null, at: Date): Promise<void> {
  if (await yururluktekiKalanPlan(tx, saleItemId, at)) await anaPanelSatiri(tx, saleItemId, at, { priceMinor: null, priceMinorL: 0, createdBy: by ?? SITE_KIM });
}

/**
 * Bağsız kalacak kalemin biçimi: iki satır ya da tek satır; tek satırın değeri sitenin hangi yuvasındaydı (bağ kalkmadan
 * önceki yuva; bilinmiyorsa ürünün boyu). L boylu ürün tek boylu site kaleminin M yuvasına, M boylu ürün L yuvasına
 * bağlanabilir: çevrim yuvaya göre
 */
function itemShape(rows: readonly { id: number; size: string | null }[], slotOf: (id: number) => SiteMenuSlot | null | undefined): "slotL" | "slotM" | "both" {
  if (rows.length !== 1) return "both";
  return (slotOf(rows[0].id) ?? (rows[0].size === "L" ? "L" : "M")) === "L" ? "slotL" : "slotM";
}

/** adoptSitePlans'ın satıra yazdığı değer (önizleme bununla hesaplar) */
function adoptedValue(shape: ReturnType<typeof itemShape>, r: { priceMinor: number | null; priceMinorL: number }): { priceMinor: number | null; priceMinorL: number } {
  if (shape === "slotL") return { priceMinor: r.priceMinor !== null && r.priceMinorL > 0 ? r.priceMinorL : null, priceMinorL: 0 };
  if (shape === "slotM") return { priceMinor: r.priceMinor, priceMinorL: 0 };
  return r;
}

/** Bağı kalkınca kalemde kalan sitenin planı: şube adı, an (ISO), değer */
export interface KeptSitePlan {
  branchName: string;
  effectiveFrom: string;
  priceMinor: number | null;
  priceMinorL: number;
  /** Planın değeri yalnız bu boyun (kalemde tek boy kalır ya da L panelin kalır); yoksa satırın kendisi (iki boy ya da boysuz) */
  slot?: SiteMenuSlot;
}

/**
 * "Bağlantıyı kaldır"ın önizlemesi: satırın bağı kalkarsa sitenin planladığı hangi ileri tarihli şube fiyatları panelde
 * kalır ve günü gelince uygulanır (Fiyatlar › Şube fiyatı'ndan iptal edilebilir). Eşitlemenin kuralıyla (chooseSaleItem):
 * kalem bağsız kalırsa (`retarget`: adoptSitePlans; kalemin `site` kaynaklı, `t`'den sonraki satırları, kalemin boyuna
 * çevrilmiş değerle; ana şubenin planı kopyadan, anaPlaniKalan) ya da satır kalan bağsız L'nin kalemine katılırsa (restoreLoneLPrices'ın yazımlarından sonra M'nin
 * fiyatını değiştiren planlar, M'nin değeriyle: loneLKeptPlans). Önizleme ve sonuç aynı hesabı yazımla paylaşır. Satır
 * bağlı kalemin tek satırı değilse kalem bağlı kalır, planı sitenin: girmez. `together`: satırların bağı birlikte kalkar
 * (site kalemi silindi: applyPlan). Yalnız okur. Döner: ürün → planlar (planı olmayan girmez)
 */
export async function sitePlansKeptOnUnlink(
  db: ReadDb & Pick<ReturnType<typeof getDb>, "selectDistinct">,
  productIds: readonly number[],
  t: number = Date.now(),
  opts: { together?: boolean } = {},
): Promise<Map<number, KeptSitePlan[]>> {
  const out = new Map<number, KeptSitePlan[]>();
  const ids = [...new Set(productIds)];
  if (!ids.length) return out;
  const rows = ((await db.select(rowColumns).from(s.products).where(and(inArray(s.products.id, ids), isNotNull(s.products.siteMenuId), isNotNull(s.products.saleItemId)))) as Row[]).sort(
    (a, b) => a.id - b.id,
  );
  if (!rows.length) return out;
  const names = new Map((await db.select({ id: s.branches.id, name: s.branches.name }).from(s.branches)).map((b) => [b.id, b.name]));
  const bp = s.saleItemBranchPrices;
  const kopya = await anaSubeKopyasi(db);
  /** Yalnız bellekte (yazım değil): bağı kalkan satırlar (birlikte: hepsi; yoksa yalnız o satır) */
  const off = <T extends Row>(r: T, gone: ReadonlySet<number>): T => (gone.has(r.id) ? { ...r, siteMenuSlot: null, siteMenuId: null } : r);
  const handled = new Set<number>();
  for (const row of rows) {
    if (handled.has(row.saleItemId!)) continue;
    const gone = new Set(opts.together ? rows.map((r) => r.id) : [row.id]);
    const unlinked = off(row, gone);
    const raw = await itemStates(db, [...new Set([...(await candidateItemIds(db, unlinked)), row.saleItemId!])]);
    /** Bağ kalkmadan önceki yuva (adoptSitePlans'a eşitleme iletir) */
    const slotOf = (id: number) => raw.flatMap((st) => st.rows).find((r) => r.id === id)?.siteMenuSlot;
    const states = raw.map((st) => ({ ...st, rows: st.rows.map((r) => off(r, gone)) }));
    const current = states.find((st) => st.id === row.saleItemId) ?? null;
    if (!current || current.siteMenuId === null) continue;
    const choice = chooseSaleItem(unlinked, current, states);
    const to = choice.kind === "move" ? states.find((st) => st.id === choice.to) : undefined;
    let plans: KeptSitePlan[] = [];
    if (choice.kind === "retarget") {
      // Kalem bağsız kalır (adoptSitePlans): kalemin sitenin ileri tarihli satırları, kalemin boylarına çevrilmiş değerle
      handled.add(current.id);
      const shape = itemShape(current.rows, slotOf);
      // Söz ürünün boyunu yazar (kasada satılan o); iki satırlı kalemde satırın kendisi
      const size = current.rows.length === 1 ? current.rows[0].size : null;
      const slot: SiteMenuSlot | undefined = size === "L" || size === "M" ? size : undefined;
      const future = await db
        .select({ branchId: bp.branchId, effectiveFrom: bp.effectiveFrom, priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL })
        .from(bp)
        .where(and(eq(bp.saleItemId, current.id), eq(bp.source, "site"), gt(bp.effectiveFrom, new Date(t))));
      const ana = await anaPlaniKalan(db, [current.id], { rows: kopya.rows.filter((r) => r.id === current.siteMenuId) }, shape, t);
      plans = [...future.map((f) => ({ ...f, ...adoptedValue(shape, f) })), ...ana].map((f) => ({
        branchName: names.get(f.branchId) ?? f.branchId,
        effectiveFrom: iso(f.effectiveFrom),
        priceMinor: f.priceMinor,
        priceMinorL: f.priceMinorL,
        ...(slot ? { slot } : {}),
      }));
    } else if (to && joinsLoneL(unlinked, to)) {
      // Satır kalan bağsız L'nin kalemine katılır: restoreLoneLPrices'ın yazımlarından sonra M'yi değiştiren planlar
      const inputs = await loneLInputs(db, to.id, row.id, current, slotOf(row.id), t);
      plans = inputs
        ? loneLKeptPlans(inputs, t).map((k) => ({ branchName: names.get(k.branchId) ?? k.branchId, effectiveFrom: iso(k.effectiveFrom), priceMinor: k.priceMinor, priceMinorL: 0, slot: "M" as const }))
        : [];
    }
    if (plans.length) out.set(row.id, plans.sort((a, b) => a.branchName.localeCompare(b.branchName, "tr") || Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom)));
  }
  return out;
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
 * `slots`: bağı bu yazımda kalkan satırların önceki yuvası (kalem bağsız kalınca sitenin satırları yuvaya göre çevrilir:
 * adoptSitePlans)
 */
export async function syncSaleItems(
  tx: Tx,
  productIds: readonly number[],
  opts: { by?: string | null; now?: Date; slots?: ReadonlyMap<number, SiteMenuSlot | null> } = {},
): Promise<void> {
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
    const candidateIds = await candidateItemIds(tx, row);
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
      const to = states.find((st) => st.id === target);
      if (to && joinsLoneL(row, to)) await restoreLoneLPrices(tx, target, row.id, current, now, opts.by ?? null, opts.slots?.get(row.id));
      else if (to && joinsLoneM(row, to)) await carryJoiningLPrices(tx, target, to.rows[0].id, row, current, now, opts.by ?? null);
    } else if (choice.kind === "retarget") {
      target = current!.id;
      const name = choice.siteMenuId ? ((await siteItemName(tx, choice.siteMenuId)) ?? row.name) : row.name;
      await tx.update(s.saleItems).set({ siteMenuId: choice.siteMenuId, name, updatedAt: now, updatedBy: opts.by ?? null }).where(eq(s.saleItems.id, target));
      if (choice.siteMenuId) {
        await addSiteBranches(tx, target, choice.siteMenuId, now);
        await mirrorArchivedOnLink(tx, target, choice.siteMenuId, now);
        await dropFuturePrices(tx, target, now);
        await kalanPlaniKapat(tx, target, opts.by ?? null, now);
        await mirrorBoundItemPrices(tx, choice.siteMenuId, now);
      } else {
        await dropBranchesOnUnlink(tx, target, now);
        await adoptSitePlans(tx, target, now, opts.slots, current!.siteMenuId);
      }
    } else {
      const origin: SaleItemOrigin = row.siteMenuId ? "site" : "panel";
      const name = row.siteMenuId ? ((await siteItemName(tx, row.siteMenuId)) ?? row.name) : row.name;
      const [opened] = await tx
        .insert(s.saleItems)
        .values({ name, categoryId: row.categoryId, siteMenuId: row.siteMenuId, origin, updatedBy: opts.by ?? null, createdAt: now, updatedAt: now })
        .returning({ id: s.saleItems.id });
      target = opened.id;
      created.add(target);
      if (row.siteMenuId) {
        await addSiteBranches(tx, target, row.siteMenuId, now);
        await mirrorArchivedOnLink(tx, target, row.siteMenuId, now);
        await mirrorBoundItemPrices(tx, row.siteMenuId, now);
      } else if (current && current.siteMenuId === null && current.rows.length >= 2) {
        await carryLeavingMembership(tx, current.id, target, now, opts.by ?? null);
        await carryLeavingPrices(tx, current, target, row, now);
      }
    }
    if (row.saleItemId !== target) {
      await tx.update(s.products).set({ saleItemId: target }).where(eq(s.products.id, row.id));
      await retireEmptySaleItems(tx, [row.saleItemId], now);
      if (row.saleItemId !== null) await refreshItem(tx, row.saleItemId, now);
      // İki boylu bağsız kalem tek L'ye düştüyse (M bağlandı, adı ya da boyu değişti) satırları L'nin değerine çevrilir
      if (current && current.siteMenuId === null && current.rows.length >= 2) await keepLoneLPrices(tx, [current.id]);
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
 *
 * Para birimi ana para birimi olmayan şube (Kenya; P9) yalnız kendi fiyatıyla okunur (`ownPricesOnly`): kalemin tabanı
 * Türk lirası, o şubenin kasasına şilin diye gitmez. Ana para birimli şubenin (Tuzla, Marina) listesi bugünkü gibi
 */
export async function loadBranchMenu(branchId: string, at: Date = new Date(), db: ReadDb = getDb()): Promise<BranchMenu> {
  const [branchRows, [sube]] = await Promise.all([
    db
      .select({
        saleItemId: s.saleItemBranches.saleItemId,
        onMenu: s.saleItemBranches.onMenu,
        customerMenu: s.saleItemBranches.customerMenu,
        sortOrder: s.saleItemBranches.sortOrder,
        rev: s.saleItemBranches.rev,
      })
      .from(s.saleItemBranches)
      .where(eq(s.saleItemBranches.branchId, branchId)),
    db.select({ currency: s.branches.currency }).from(s.branches).where(eq(s.branches.id, branchId)),
  ]);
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
        imageUrl: s.saleItems.imageUrl,
        siteMenuId: s.saleItems.siteMenuId,
        rev: s.saleItems.rev,
        archivedAt: s.saleItems.archivedAt,
        menuRemovedAt: s.saleItems.menuRemovedAt,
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
        source: s.saleItemBranchPrices.source,
      })
      .from(s.saleItemBranchPrices)
      .where(and(eq(s.saleItemBranchPrices.branchId, branchId), inArray(s.saleItemBranchPrices.saleItemId, ids))),
  ]);
  // Bağlı kalemin şube fiyatı sitenin (tasarım §2.4): kalem bağsızken panelin yazdığı satırlar (bağlanınca kalan geçmiş)
  // okunmaz. Bağsız kalem bütün satırlarını okur (bağı kalkınca sitenin son fiyatı panelin başlangıcı olur)
  const bound = new Set(items.filter((i) => i.siteMenuId !== null).map((i) => i.id));
  const live = prices
    .filter((p) => !(p.source === "panel" && bound.has(p.saleItemId)))
    .map((p) => ({ saleItemId: p.saleItemId, priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: p.effectiveFrom }));
  return branchMenu({ items, branchRows, prices: live, products, at, ownPricesOnly: !!sube && !anaParaSubesi(sube) });
}

// ---------------------------------------------------------------- Şube üyeliği ve bağsız kalemin şube fiyatı (P3)

/**
 * Şubeye özgü yazım: kalemin o şubelerdeki satırının `rev`'i artar (kasaya giden `rev` kalemin rev'i + bu) ve yalnız o
 * şubelerin sayacı oynar. Kalemin kendi `rev`'i ve `updated_at`'i değişmez (bütün şubelerin yanıtına girerler)
 */
export async function bumpBranchRevs(tx: Tx, saleItemId: number, branchIds: readonly string[], at: Date = new Date()): Promise<void> {
  const ids = [...new Set(branchIds)].sort();
  if (!ids.length) return;
  await tx
    .update(s.saleItemBranches)
    .set({ rev: sql`${s.saleItemBranches.rev} + 1`, updatedAt: at })
    .where(and(eq(s.saleItemBranches.saleItemId, saleItemId), inArray(s.saleItemBranches.branchId, ids)));
  await touchBranchMenu(tx, ids, at);
}

/** Kalem: adı, site bağı ve arşivi (yazımlar okur); yoksa UserError */
async function itemForBranchWrite(tx: Pick<Tx, "select">, saleItemId: number): Promise<{ id: number; name: string; bound: boolean }> {
  const [item] = await tx
    .select({ id: s.saleItems.id, name: s.saleItems.name, siteMenuId: s.saleItems.siteMenuId, archivedAt: s.saleItems.archivedAt })
    .from(s.saleItems)
    .where(eq(s.saleItems.id, saleItemId))
    .limit(1);
  if (!item) throw new GoneError(dilli(kararHata, (m) => m.urunYok));
  if (item.archivedAt !== null) throw new GoneError(dilli(kararHata, (m) => m.urunMenudenKalkmis));
  // Bağlı kalemin şubeleri ve şube fiyatı sitenin (tasarım §2.4, §8.1): panelden yazılmaz
  if (item.siteMenuId !== null) throw new UserError(BOUND_BRANCHES_TEXT);
  return { id: item.id, name: item.name, bound: false };
}

/** Kalemin üye olabileceği şubeler: açık, fiziksel (online kanalın kasası yok); adı ve para birimiyle (P10c) */
async function sellingBranches(tx: Pick<Tx, "select">): Promise<{ id: string; name: string; currency: string }[]> {
  return tx
    .select({ id: s.branches.id, name: s.branches.name, currency: s.branches.currency })
    .from(s.branches)
    .where(and(eq(s.branches.kind, "fiziksel"), eq(s.branches.active, true)));
}

/**
 * Bağsız kalemin şube üyeliği (tasarım §2.4: yalnız panel; bağlı kalemde UserError, §8.1). `onMenu: true` şubenin
 * menüsüne alır (satır yoksa açılır), `false` şubenin menüsünden çıkarır (satır silinmez: kasa "kaldırıldı"yı satırdan
 * okur; satırı olmayan şubede hiçbir şey yazılmaz). Değişen şubelerin sayacı artar; var olan satır değiştiyse onun
 * `rev`'i de (yeni açılan satır 0 ile doğar). Kalemi son açık şubesinden çıkarmak reddedilir (P10, LAST_BRANCH_TEXT).
 * **P5-Ş1:** kalem başka bir açık şubede satılırken menüsüne alınan şube, tabanı izleyen boyları için bugünkü fiyatını
 * kendi satırına alır (`pinRow`, an `at`; `source = 'panel'`, siteye gitmez): fiyat değişmez, yalnız ürünün satış fiyatı
 * (taban) sonra değişince bu şubeninki onunla değişmez. Kendi fiyatı zaten olan şubeye ve ilk şubeye (yeni ürün) yazılmaz.
 * Çağıranın işleminde, menü kilidi alındıktan sonra çağrılır. Döner: değişen şubeler (açılan ya da on_menu'su dönen) ve
 * fiyatı sabitlenenler (kuruş)
 */
export async function setSaleItemBranches(
  tx: Tx,
  input: { saleItemId: number; changes: readonly { branchId: string; onMenu: boolean }[]; by: string; at?: Date },
): Promise<{ item: { id: number; name: string }; changed: string[]; added: string[]; pinned: { branchId: string; priceMinor: number; priceMinorL: number }[] }> {
  const at = input.at ?? new Date();
  const item = await itemForBranchWrite(tx, input.saleItemId);
  const selling = await sellingBranches(tx);
  const allowed = selling.map((b) => b.id);
  const wanted = new Map<string, boolean>();
  for (const c of input.changes) wanted.set(c.branchId, c.onMenu);
  const unknown = [...wanted.keys()].find((id) => !allowed.includes(id));
  if (unknown) throw new UserError(dilli(kararHata, (m) => m.subeAcikDegil));
  const current = await tx
    .select({ branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu })
    .from(s.saleItemBranches)
    .where(eq(s.saleItemBranches.saleItemId, item.id));
  // Son şube (P10): açık şubelerin hiçbirinde kalmayacaksa reddedilir; her yerden kaldırmak "Menüden kaldır"ın işi
  const onBefore = allowed.filter((id) => current.some((r) => r.branchId === id && r.onMenu));
  const onAfter = allowed.filter((id) => (wanted.has(id) ? wanted.get(id)! : onBefore.includes(id)));
  if (onBefore.length && !onAfter.length) throw new UserError(LAST_BRANCH_TEXT);
  // P10c: ana para birimi olmayan şube menüye alınmaz (yabanciMenuSubesiHatasi); zaten menüdeyse değişiklik yok, çıkarmak serbest
  for (const [branchId, onMenu] of wanted) {
    if (!onMenu || onBefore.includes(branchId)) continue;
    const sube = selling.find((b) => b.id === branchId)!;
    if (yabanciMenuSubesiHatasi(sube)) throw new UserError(ikiDilde((dil) => yabanciMenuSubesiHatasi(sube, dil)!));
  }
  const added: string[] = [];
  const flipped: string[] = [];
  for (const branchId of [...wanted.keys()].sort()) {
    const onMenu = wanted.get(branchId)!;
    const row = current.find((r) => r.branchId === branchId);
    if (!row) {
      if (!onMenu) continue;
      await tx.insert(s.saleItemBranches).values({ saleItemId: item.id, branchId, onMenu: true, customerMenu: false, addedBy: input.by, addedAt: at, updatedAt: at });
      added.push(branchId);
    } else if (row.onMenu !== onMenu) {
      await tx
        .update(s.saleItemBranches)
        .set({ onMenu, updatedAt: at })
        .where(and(eq(s.saleItemBranches.saleItemId, item.id), eq(s.saleItemBranches.branchId, branchId)));
      flipped.push(branchId);
    }
  }
  const pinned = await pinOpenedBranches(tx, { saleItemId: item.id, opened: [...added, ...flipped.filter((b) => wanted.get(b))], onBefore, by: input.by, at });
  // Var olan satır değişti: o şubenin kasasının gördüğü sürüm artar (fiyat satırı da onunla gider); açılan satır yeni kalem gibi gelir
  await bumpBranchRevs(tx, item.id, flipped, at);
  await touchBranchMenu(tx, added, at);
  return { item: { id: item.id, name: item.name }, changed: [...added, ...flipped].sort(), added, pinned };
}

/** P5-Ş1 satırının "Kim"i: Fiyatlar › Geçmiş'te nereden geldiği görünür */
const PIN_ON_ADD_SUFFIX = " (şubeye eklenirken)";
export const pinOnAddActor = (by: string) => `${by}${PIN_ON_ADD_SUFFIX}`;
/** Satır şubeye eklenirken kendiliğinden yazıldı (pinOnAddActor; elle girilmedi) */
export const isPinOnAddActor = (by: string | null) => by !== null && by.endsWith(PIN_ON_ADD_SUFFIX);

/**
 * P5-Ş1: başka şubede satılan kaleme açılan şubenin bugünkü fiyatı kendi satırına (setSaleItemBranches). `onBefore`:
 * değişiklikten önce kalemin menüsünde olduğu açık şubeler. Satır şubenin `at` anındaki iki boyunu taşır (pinRow):
 * fiyat değişmez. Aynı anda satır varsa (olmaz: an milisaniyeli) yazılmaz
 */
async function pinOpenedBranches(
  tx: Tx,
  input: { saleItemId: number; opened: readonly string[]; onBefore: readonly string[]; by: string; at: Date },
): Promise<{ branchId: string; priceMinor: number; priceMinorL: number }[]> {
  const targets = input.opened.filter((b) => input.onBefore.some((o) => o !== b));
  if (!targets.length) return [];
  // Şubenin fiyat satırı para kaydıdır: açılan şubelerin satırı kilitli (K-05; fiyat başka şubeden kopyalanır, yalnız kilit)
  await paraKaydiKilidi(tx, null, ...targets);
  const base = await itemBase(tx, input.saleItemId);
  const out: { branchId: string; priceMinor: number; priceMinorL: number }[] = [];
  for (const branchId of [...targets].sort()) {
    const row = pinRow(base, await branchPriceRows(tx, input.saleItemId, branchId), input.at.getTime());
    if (!row) continue;
    const written = await tx
      .insert(s.saleItemBranchPrices)
      .values({ saleItemId: input.saleItemId, branchId, priceMinor: row.priceMinor, priceMinorL: row.priceMinorL, effectiveFrom: input.at, source: "panel", createdBy: pinOnAddActor(input.by), createdAt: input.at })
      .onConflictDoNothing()
      .returning({ branchId: s.saleItemBranchPrices.branchId });
    if (written.length) out.push({ branchId, ...row });
  }
  return out;
}

/** Kalemin tabanı (kuruş): M ya da tek satırının fiyatı ve L satırınınki (yoksa 0) */
async function itemBase(tx: Pick<Tx, "select">, saleItemId: number): Promise<{ priceMinor: number; priceMinorL: number }> {
  const rows = await tx
    .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, price: s.products.price })
    .from(s.products)
    .where(eq(s.products.saleItemId, saleItemId));
  const slots = slotRows(rows);
  if (!slots.M) throw new UserError(dilli(kararHata, (m) => m.urununSatiriYok));
  return { priceMinor: toMinor(slots.M.price), priceMinorL: slots.L ? toMinor(slots.L.price) : 0 };
}

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

/** Kalemin bir şubedeki fiyat satırları, eskiden yeniye */
async function branchPriceRows(tx: Pick<Tx, "select">, saleItemId: number, branchId: string) {
  const rows = await tx
    .select({ priceMinor: s.saleItemBranchPrices.priceMinor, priceMinorL: s.saleItemBranchPrices.priceMinorL, effectiveFrom: s.saleItemBranchPrices.effectiveFrom })
    .from(s.saleItemBranchPrices)
    .where(and(eq(s.saleItemBranchPrices.saleItemId, saleItemId), eq(s.saleItemBranchPrices.branchId, branchId)));
  return rows.map((r) => ({ ...r, effectiveFrom: iso(r.effectiveFrom) })).sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom));
}

/** Şubenin menüsünde (satırı olan) mı; değilse UserError (GoneError). Satırın `onMenu`'su (şubede menüden kaldırılmışsa false) */
async function requireMember(tx: Pick<Tx, "select">, saleItemId: number, branchId: string): Promise<{ onMenu: boolean }> {
  const [row] = await tx
    .select({ onMenu: s.saleItemBranches.onMenu })
    .from(s.saleItemBranches)
    .where(and(eq(s.saleItemBranches.saleItemId, saleItemId), eq(s.saleItemBranches.branchId, branchId)))
    .limit(1);
  if (!row) throw new GoneError("Ürün bu şubenin menüsünde değil: önce Satıldığı şubeler kartından şubeye ekleyin");
  return { onMenu: row.onMenu };
}

/** Aynı anda şubenin başka satırı var (iki yazım aynı saniyede): bir saniye sonra yeniden denenir */
export const BRANCH_ROW_BUSY = "Bu anda şubenin başka bir fiyat satırı var; bir saniye sonra tekrar deneyin";

/**
 * Bağsız kalemin şube fiyatı (tasarım §2.2, §2.4: satırın sahibi panel, `source = 'panel'`): bir andan itibaren, saf
 * kuralla (src/lib/menu/branches.ts › planPanelBranchPrice). Satır eklenir, silinmez; aynı anda anı gelmemiş satır varsa
 * yerine yazılır, yürürlüğe girmiş satırın anına yazılmaz. Şubenin satırının `rev`'i ve yalnız o şubenin sayacı artar.
 * Fiyatın geçmişi bu satırlardır (kim, ne zaman; Fiyatlar › Geçmiş): ürünün satış fiyatı geçmişi (product_prices) taban
 * fiyatın çizgisidir, şube satırı oraya yazılmaz. Çağıranın işleminde, menü kilidi alındıktan sonra
 */
export async function writePanelBranchPrice(
  tx: Tx,
  input: { saleItemId: number; branchId: string; effectiveFrom: string; set: BranchPriceSet; by: string; now?: Date },
): Promise<{ kind: "none" } | { kind: "written"; before: SlotPrices; after: SlotPrices; name: string; effectiveFrom: string }> {
  const now = input.now ?? new Date();
  // Şubenin fiyat satırı para kaydıdır: şube satırı kilitli (K-05). Fiyat Türk lirasıyla yazılır (çağıranlar para birimi
  // lira olmayan şubede reddeder)
  await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, input.branchId);
  const item = await itemForBranchWrite(tx, input.saleItemId);
  await requireMember(tx, item.id, input.branchId);
  const plan = planPanelBranchPrice({ base: await itemBase(tx, item.id), rows: await branchPriceRows(tx, item.id, input.branchId), effectiveFrom: input.effectiveFrom, set: input.set, now });
  if (plan.kind === "refuse") throw new UserError(plan.error);
  if (plan.kind === "none") return { kind: "none" };
  const { row } = plan;
  const written = await tx
    .insert(s.saleItemBranchPrices)
    .values({ saleItemId: item.id, branchId: input.branchId, priceMinor: row.priceMinor, priceMinorL: row.priceMinorL, effectiveFrom: new Date(row.effectiveFrom), source: "panel", createdBy: input.by, createdAt: now })
    .onConflictDoUpdate({
      target: [s.saleItemBranchPrices.saleItemId, s.saleItemBranchPrices.branchId, s.saleItemBranchPrices.effectiveFrom],
      set: { priceMinor: row.priceMinor, priceMinorL: row.priceMinorL, source: "panel", createdBy: input.by, createdAt: now },
      // Yalnız anı gelmemiş satırın yerine (yürürlüğe girmiş satır değişmez)
      setWhere: sql`${s.saleItemBranchPrices.effectiveFrom} > ${now.toISOString()}::timestamptz`,
    })
    .returning({ effectiveFrom: s.saleItemBranchPrices.effectiveFrom });
  if (!written.length) throw new UserError("Bu anda yürürlüğe girmiş bir şube fiyatı var; başka bir an seçin");
  await bumpBranchRevs(tx, item.id, [input.branchId], now);
  return { kind: "written", before: plan.before, after: plan.after, name: item.name, effectiveFrom: row.effectiveFrom };
}

/**
 * Bağsız kalemin hazır şube fiyatı satırı (sabitleme ve geri alması, src/server/prices/pin.ts): fiyatı değiştirmeyen satır
 * da yazılır (planPanelBranchPrice onu "değişmiyor" diye yazmazdı). Satırı `make` kalemin tabanı ve satırlarıyla kurar;
 * hata atarsa yazılmaz. Aynı anda satır varsa UserError. Çağıranın işleminde, menü kilidi alındıktan sonra
 */
export async function writePanelBranchRow(
  tx: Tx,
  input: {
    saleItemId: number;
    branchId: string;
    effectiveFrom: string;
    by: string;
    now?: Date;
    make: (
      base: { priceMinor: number; priceMinorL: number },
      rows: { priceMinor: number | null; priceMinorL: number; effectiveFrom: string }[],
      member: { onMenu: boolean },
    ) => { priceMinor: number | null; priceMinorL: number };
  },
): Promise<{ name: string }> {
  const now = input.now ?? new Date();
  // Şubenin fiyat satırı para kaydıdır: şube satırı kilitli (K-05; satır var olanlardan kurulur, yalnız kilit)
  await paraKaydiKilidi(tx, null, input.branchId);
  const item = await itemForBranchWrite(tx, input.saleItemId);
  const member = await requireMember(tx, item.id, input.branchId);
  const base = await itemBase(tx, item.id);
  const row = input.make(base, await branchPriceRows(tx, item.id, input.branchId), member);
  const priceMinorL = row.priceMinor !== null && base.priceMinorL > 0 ? row.priceMinorL : 0;
  const written = await tx
    .insert(s.saleItemBranchPrices)
    .values({ saleItemId: item.id, branchId: input.branchId, priceMinor: row.priceMinor, priceMinorL, effectiveFrom: new Date(input.effectiveFrom), source: "panel", createdBy: input.by, createdAt: now })
    .onConflictDoNothing()
    .returning({ effectiveFrom: s.saleItemBranchPrices.effectiveFrom });
  if (!written.length) throw new UserError(BRANCH_ROW_BUSY);
  await bumpBranchRevs(tx, item.id, [input.branchId], now);
  return { name: item.name };
}

/** Bağsız kalemin anı gelmemiş şube fiyatı satırını geri alır (iptal); yürürlüğe girmiş satır geri alınmaz */
export async function cancelPanelBranchPrice(tx: Tx, input: { saleItemId: number; branchId: string; effectiveFrom: string; now?: Date }): Promise<{ name: string }> {
  const now = input.now ?? new Date();
  const item = await itemForBranchWrite(tx, input.saleItemId);
  const t = Date.parse(input.effectiveFrom);
  if (!(t > now.getTime())) throw new UserError("Yürürlüğe girmiş şube fiyatı geri alınmaz; yeni bir fiyat yazın.");
  const gone = await tx
    .delete(s.saleItemBranchPrices)
    .where(
      and(
        eq(s.saleItemBranchPrices.saleItemId, item.id),
        eq(s.saleItemBranchPrices.branchId, input.branchId),
        eq(s.saleItemBranchPrices.effectiveFrom, new Date(t)),
        eq(s.saleItemBranchPrices.source, "panel"),
        sql`${s.saleItemBranchPrices.effectiveFrom} > ${now.toISOString()}::timestamptz`,
      ),
    )
    .returning({ effectiveFrom: s.saleItemBranchPrices.effectiveFrom });
  if (!gone.length) throw new UserError("Bu satır artık yok ya da yürürlüğe girdi; sayfayı yenileyin");
  await bumpBranchRevs(tx, item.id, [input.branchId], now);
  return { name: item.name };
}

/**
 * İkiz engelinin şube koşulu (tasarım §4.2 madde 4): kasası panel ürünü taşırken siteyi de tam eşitleyebilen şube. Panelin
 * kipi `karma`; ya da panel `panel` istiyor ama kasa `panel`'i henüz bildirmedi (K4: kasa `panel`'e kendiliğinden geçmez,
 * "Panele geç"e basılana dek `karma`da kalır ve site eşitlemesi tam çalışır). Kasanın uyguladığı kip menü ucunun
 * sorgusundan gelir (integration_state › `pos_menu_kasa:<şube>`, src/server/asilpos/menu.ts › noteMenuRaporu); bildirim
 * yoksa ya da başka kipse engel sürer (güvenli taraf). Sorgularda `b` şube üyeliği, `bs` şubenin `pos.menu` satırıdır
 */
const KASA_SITEYI_DE_ESITLER = sql`(bs.value ->> 'kaynak' = 'karma' or (bs.value ->> 'kaynak' = 'panel' and not exists (
  select 1 from integration_state ks where ks.key = ${posMenuKasaKey("")}::text || b.branch_id and ks.value ->> 'kip' = 'panel')))`;

/**
 * Ürün satırlarından menüsünü panelden de alan bir şubenin (`karma`, ya da kasası henüz `panel`'e geçmemiş `panel`;
 * KASA_SITEYI_DE_ESITLER) menüsünde olanlar ve o şubelerin adları (bağlama çekirdeği bunları siteye bağlamaz; tasarım
 * §4.2 madde 4). Kip şubenin ayarıdır (branch_settings › `pos.menu`)
 */
export async function karmaMemberBranches(tx: Exec, productIds: readonly number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  const ids = [...new Set(productIds)];
  if (!ids.length) return out;
  const rows = (await tx.execute(sql`
    select p.id as product_id, br.name as branch_name
    from products p
    join sale_item_branches b on b.sale_item_id = p.sale_item_id and b.on_menu
    join branch_settings bs on bs.branch_id = b.branch_id and bs.grp = 'pos.menu' and bs.same_as is null and ${KASA_SITEYI_DE_ESITLER}
    join branches br on br.id = b.branch_id
    where p.id in (${idList(ids)})
    order by br.sort_order, br.name`)) as unknown as { product_id: number; branch_name: string }[];
  for (const r of rows) out.set(Number(r.product_id), [...(out.get(Number(r.product_id)) ?? []), r.branch_name]);
  return out;
}

/**
 * Siteye istek gitmeden önceki karma denetimi (tasarım §4.2 madde 4): sitede kalem açılıp panelde bağlama reddedilirse
 * kalem sitede sahipsiz kalır ve site eşitlemesiyle karma şubesinin (ya da kasası henüz `panel`'e geçmemiş `panel` şubesinin)
 * kasasına da gelir (engellenmek istenen ikiz). Döner:
 * engelleyen şubelerin adları, sırayla (boşsa engel yok).
 * - `productIds`: bağlanacak var olan satırlar ("Sitede aç ve bağla").
 * - `name`: yeni açılacak satırın adı ("Müşteri menüsünde de göster"): yeni satır aynı adın bağsız kalemine girebilir
 *   (öbür boy); o adın bağsız satırlarından biri karma şubesinin menüsündeyse engel. Bilerek geniş: yeni satır o kaleme
 *   giremese de (ör. Tek) engellenir, güvenli taraf.
 * Kilit almaz; bağlama çekirdeği (src/server/site-menu/link.ts › linkUnderLock) kilit altında yeniden denetler
 */
export async function karmaSiteBlock(tx: Exec, input: { productIds?: readonly number[]; name?: string }): Promise<string[]> {
  const names: string[] = [];
  for (const list of (await karmaMemberBranches(tx, input.productIds ?? [])).values()) names.push(...list);
  if (input.name) {
    const rows = (await tx.execute(sql`
      select br.name as branch_name
      from branches br
      where br.id in (
        select b.branch_id
        from products p
        join sale_items si on si.id = p.sale_item_id and si.site_menu_id is null
        join sale_item_branches b on b.sale_item_id = p.sale_item_id and b.on_menu
        join branch_settings bs on bs.branch_id = b.branch_id and bs.grp = 'pos.menu' and bs.same_as is null and ${KASA_SITEYI_DE_ESITLER}
        where p.name = ${input.name} and p.site_menu_id is null)
      order by br.sort_order, br.name`)) as unknown as { branch_name: string }[];
    names.push(...rows.map((r) => r.branch_name));
  }
  return [...new Set(names)];
}

// ---------------------------------------------------------------- Ekranların okuması (P3)

/**
 * Ürün satırlarının (boyların) kalemi, kalemin site bağı ve şubeleri: Ürünler listesinin şube kapsamı ve sütunu.
 * Kalemsiz satır (eski veri) şubesizdir
 */
export async function loadProductMemberships(db: ReadDb = getDb()): Promise<Map<number, { saleItemId: number | null; bound: boolean; branches: { branchId: string; onMenu: boolean; customerMenu: boolean }[] }>> {
  const [rows, branches] = await Promise.all([
    db
      .select({ id: s.products.id, saleItemId: s.products.saleItemId, siteMenuId: s.saleItems.siteMenuId })
      .from(s.products)
      .leftJoin(s.saleItems, eq(s.saleItems.id, s.products.saleItemId)),
    db.select({ saleItemId: s.saleItemBranches.saleItemId, branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu }).from(s.saleItemBranches).where(kapsamKosulu(s.saleItemBranches.branchId, ALL_BRANCHES)),
  ]);
  const byItem = new Map<number, { branchId: string; onMenu: boolean; customerMenu: boolean }[]>();
  for (const b of branches) byItem.set(b.saleItemId, [...(byItem.get(b.saleItemId) ?? []), { branchId: b.branchId, onMenu: b.onMenu, customerMenu: b.customerMenu }]);
  return new Map(rows.map((r) => [r.id, { saleItemId: r.saleItemId, bound: r.siteMenuId !== null && r.siteMenuId !== undefined, branches: r.saleItemId === null ? [] : (byItem.get(r.saleItemId) ?? []) }]));
}

/** Kalemin şubeleri ve (bağsız kalemde panelin) şube fiyatı satırları: ürün kartının "Satıldığı şubeler" kartı */
export async function loadItemBranches(saleItemId: number, db: ReadDb = getDb()) {
  const [item] = await db
    .select({
      id: s.saleItems.id,
      name: s.saleItems.name,
      categoryId: s.saleItems.categoryId,
      siteMenuId: s.saleItems.siteMenuId,
      imageUrl: s.saleItems.imageUrl,
      archivedAt: s.saleItems.archivedAt,
      menuRemovedAt: s.saleItems.menuRemovedAt,
    })
    .from(s.saleItems)
    .where(eq(s.saleItems.id, saleItemId))
    .limit(1);
  if (!item) return null;
  const [branches, prices, base] = await Promise.all([
    db
      .select({ branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu })
      .from(s.saleItemBranches)
      // Şubelerle sınırlı yönetici yalnız kendi şubelerinin satırlarını görür (docs/ROLLER.md)
      .where(and(eq(s.saleItemBranches.saleItemId, saleItemId), kapsamKosulu(s.saleItemBranches.branchId, ALL_BRANCHES))),
    db
      .select({ branchId: s.saleItemBranchPrices.branchId, priceMinor: s.saleItemBranchPrices.priceMinor, priceMinorL: s.saleItemBranchPrices.priceMinorL, effectiveFrom: s.saleItemBranchPrices.effectiveFrom, source: s.saleItemBranchPrices.source })
      .from(s.saleItemBranchPrices)
      .where(and(eq(s.saleItemBranchPrices.saleItemId, saleItemId), kapsamKosulu(s.saleItemBranchPrices.branchId, ALL_BRANCHES))),
    itemBase(db, saleItemId).catch(() => null),
  ]);
  return {
    id: item.id,
    name: item.name,
    bound: item.siteMenuId !== null,
    archived: item.archivedAt !== null,
    /** Menüden kaldırıldı, her şube (P10) */
    removed: item.menuRemovedAt !== null,
    categoryId: item.categoryId,
    /** Panelde elle verilen görsel (src/lib/menu/urun-gorseli.ts); yoksa null */
    imageUrl: item.imageUrl,
    base,
    branches,
    prices: prices.map((p) => ({ ...p, effectiveFrom: iso(p.effectiveFrom) })).sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom)),
  };
}

/** Ürün satırının (boyun) kalemi ve kalemin şubeleri; satırın kalemi yoksa null */
export async function loadItemBranchesForProduct(productId: number, db: ReadDb = getDb()) {
  const [p] = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, productId)).limit(1);
  return p?.saleItemId ? loadItemBranches(p.saleItemId, db) : null;
}

/**
 * Fiyatlar › Şube fiyatı'nın bağsız kalemleri: şubenin menüsünde satırı olan (kaldırılmış da), arşivlenmemiş, siteye
 * bağlı olmayan kalemler; tabanı (panelin fiyatı), kategorisi ve şubedeki satırları
 */
export async function loadPanelBranchItems(branchId: string, db: ReadDb = getDb()) {
  const members = await db
    .select({ id: s.saleItems.id, name: s.saleItems.name, categoryId: s.saleItems.categoryId, onMenu: s.saleItemBranches.onMenu })
    .from(s.saleItemBranches)
    .innerJoin(s.saleItems, eq(s.saleItems.id, s.saleItemBranches.saleItemId))
    .where(and(eq(s.saleItemBranches.branchId, branchId), isNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt)));
  const ids = members.map((m) => m.id);
  if (!ids.length) return [];
  const [products, prices, categories] = await Promise.all([
    db
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, price: s.products.price, saleItemId: s.products.saleItemId })
      .from(s.products)
      .where(inArray(s.products.saleItemId, ids)),
    db
      .select({ saleItemId: s.saleItemBranchPrices.saleItemId, priceMinor: s.saleItemBranchPrices.priceMinor, priceMinorL: s.saleItemBranchPrices.priceMinorL, effectiveFrom: s.saleItemBranchPrices.effectiveFrom })
      .from(s.saleItemBranchPrices)
      .where(and(eq(s.saleItemBranchPrices.branchId, branchId), inArray(s.saleItemBranchPrices.saleItemId, ids))),
    db.select({ id: s.categories.id, name: s.categories.name }).from(s.categories),
  ]);
  return members.flatMap((m) => {
    const slots = slotRows(products.filter((p) => p.saleItemId === m.id));
    if (!slots.M) return [];
    return [
      {
        saleItemId: m.id,
        productId: slots.M.id,
        productIdL: slots.L?.id ?? null,
        name: m.name,
        category: categories.find((c) => c.id === m.categoryId)?.name ?? "",
        onMenu: m.onMenu,
        base: { priceMinor: toMinor(slots.M.price), priceMinorL: slots.L ? toMinor(slots.L.price) : 0 },
        rows: prices
          .filter((p) => p.saleItemId === m.id)
          .map((p) => ({ priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: iso(p.effectiveFrom) }))
          .sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom)),
      },
    ];
  });
}

/** Panelin yazdığı şube fiyatı satırları (Fiyatlar › Geçmiş), yeni önce; şube verilirse yalnız onunkiler */
export async function loadPanelBranchPriceHistory(branchId: string | null, limit: number, db: ReadDb = getDb()) {
  const rows = await db
    .select({
      saleItemId: s.saleItemBranchPrices.saleItemId,
      branchId: s.saleItemBranchPrices.branchId,
      name: s.saleItems.name,
      priceMinor: s.saleItemBranchPrices.priceMinor,
      priceMinorL: s.saleItemBranchPrices.priceMinorL,
      effectiveFrom: s.saleItemBranchPrices.effectiveFrom,
      createdAt: s.saleItemBranchPrices.createdAt,
      createdBy: s.saleItemBranchPrices.createdBy,
    })
    .from(s.saleItemBranchPrices)
    .innerJoin(s.saleItems, eq(s.saleItems.id, s.saleItemBranchPrices.saleItemId))
    .where(and(eq(s.saleItemBranchPrices.source, "panel"), kapsamKosulu(s.saleItemBranchPrices.branchId, branchId ?? ALL_BRANCHES)))
    .orderBy(desc(s.saleItemBranchPrices.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, effectiveFrom: iso(r.effectiveFrom), createdAt: iso(r.createdAt) }));
}
