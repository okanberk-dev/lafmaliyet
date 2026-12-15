// Satış kalemi (docs/planlar/kasa-menu-panelden.md §2.3, P1), gerçek Postgres'te:
// - göç 0106: eski kurulumun (0104) ürünleri kaleme geri doldurulur: bağlı M ve L tek kalem (sitenin adıyla), bağlı tek
//   boy, bağsız M ve L tek kalem, aynı adın Tek'i ayrı, bağı kopuk L ayrı; bağlı kalem `site` özelliği açık şubelerde,
//   bağsız kalem hiçbir şubede; sitenin şube fiyatı kopyası `source = 'site'` ile; satırların değeri değişmez; ikinci
//   koşu aynı sonuç; saf gruplama (src/lib/menu/sale-items.ts) aynı bölüşümü verir;
// - eşitleme (syncSaleItems): yeni ürün kalemiyle doğar, bağlanınca ve bağ kalkınca kalem eşitlenir, ad değişince ayrılır,
//   silinen ürünün kalemi arşivlenir;
// - okuyucu (loadBranchMenu): Tuzla taban, Marina şube fiyatı (anına göre), şubesiz şubede boş; yabancı para birimli
//   şube (Kenya kafesi; P9) yalnız kendi fiyatıyla, tabanı izleyen kalem ve L düşer.
//
// SATIS_KALEMI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_satis_kalemi_<pid>)
// açar, sonunda siler.
// Çalıştırma: SATIS_KALEMI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/satis-kalemi-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { groupSaleRows, type SaleRow } from "../src/lib/menu/sale-items";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SATIS_KALEMI_TEST_DATABASE_URL;
const DB_NAME = `lm_satis_kalemi_${process.pid}`;

type Item = { id: number; name: string; site_menu_id: string | null; origin: string; category_id: number | null; archived: boolean; rows: string };

describe("satış kalemi: veritabanında", { skip: !SERVER_URL && "SATIS_KALEMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let tmp = "";
  let sale: typeof import("../src/server/menu/sale-items");
  let create: typeof import("../src/server/data/product-create");
  let categoryId = 0;

  /** Kalemler ve satırları ("Latte M,Latte L") kimlik sırasıyla */
  const items = async (): Promise<Item[]> =>
    (await db.execute(sql`
      select si.id, si.name, si.site_menu_id, si.origin, si.category_id, si.archived_at is not null as archived,
        coalesce((select string_agg(p.name || ' ' || p.size, ',' order by p.id) from products p where p.sale_item_id = si.id), '') as rows
      from sale_items si order by si.id`)) as unknown as Item[];
  const live = async () => (await items()).filter((i) => !i.archived).map((i) => [i.name, i.site_menu_id, i.rows]);
  const count = async (q: ReturnType<typeof sql>) => Number(((await db.execute(q)) as unknown as { n: number }[])[0].n);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "satis-kalemi-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    db = (await import("../src/server/db")).getDb();
    // Göçün öncesi: main'in son göçüne (0104) kadar
    tmp = mkdtempSync(join(tmpdir(), "satis-kalemi-goc-"));
    cpSync("drizzle", join(tmp, "drizzle"), { recursive: true });
    const journalPath = join(tmp, "drizzle", "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
    const cut = journal.entries.findIndex((e) => e.tag === "0105_satis_kalemi");
    assert.ok(cut > 0, "0105_satis_kalemi günlükte yok");
    journal.entries = journal.entries.slice(0, cut);
    writeFileSync(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: join(tmp, "drizzle") });
    sale = await import("../src/server/menu/sale-items");
    create = await import("../src/server/data/product-create");
    await db.execute(sql`INSERT INTO branches (id, name, kind, pos_source, sort_order, features) VALUES
      ('tuzla', 'Tuzla', 'fiziksel', 'modpos', 1, '{karaoke,siparis,garson,yemek_karti,site}'),
      ('marina', 'Marina', 'fiziksel', 'asilpos', 2, '{siparis,garson,yemek_karti,site}'),
      ('online', 'laffogato.net', 'online', 'yok', 3, '{}'),
      ('kadikoy', 'Kadıköy', 'fiziksel', 'asilpos', 4, '{yemek_karti}')
      ON CONFLICT (id) DO UPDATE SET features = excluded.features`);
  });

  after(async () => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("göç: ürünler kaleme geri doldurulur, bağlı kalem site şubelerinde, şube fiyatı kopyası taşınır; değerler aynı, ikinci koşu aynı", async () => {
    await db.execute(sql`INSERT INTO categories (id, name) VALUES (900, 'Kahve'), (901, 'Tatlı')`);
    await db.execute(sql`INSERT INTO products (id, category_id, name, size, price, site_menu_id, site_menu_slot, updated_at) VALUES
      (902, 900, 'Latte', 'L', 220, 'mnu-0001', 'L', '2026-11-01T10:00:00Z'),
      (901, 900, 'Latte', 'M', 200, 'mnu-0001', 'M', '2026-11-01T10:00:00Z'),
      (903, 900, 'Espresso', 'Tek', 90, 'mnu-0002', 'M', '2026-11-01T10:00:00Z'),
      (904, 900, 'Çay', 'M', 50, null, null, '2026-11-01T10:00:00Z'),
      (905, 900, 'Çay', 'L', 60, null, null, '2026-11-01T10:00:00Z'),
      (906, 900, 'Su', 'Tek', 20, null, null, '2026-11-01T10:00:00Z'),
      (907, 901, 'Kurabiye', 'Tek', 40, null, null, '2026-11-01T10:00:00Z'),
      (908, 901, 'Kurabiye', 'M', 45, null, null, '2026-11-01T10:00:00Z'),
      (909, 900, 'Mocha', 'M', 210, 'mnu-0003', 'M', '2026-11-01T10:00:00Z'),
      (910, 900, 'Mocha', 'L', 230, null, null, '2026-11-01T10:00:00Z')`);
    const items0 = { now: "2026-11-29T09:00:00.000Z", at: "2026-11-29T09:00:00.000Z", items: [{ id: "mnu-0001", name: "Caffè Latte" }, { id: "mnu-0002", name: " " }] };
    const prices0 = {
      now: "2026-11-29T09:00:00.000Z",
      at: "2026-11-29T09:00:00.000Z",
      rows: [
        { id: "mnu-0001", branch: "marina", priceMinor: 21000, priceMinorL: 23000, effectiveFrom: "2026-11-20T02:00:00.000Z", createdAt: "2026-11-19T12:00:00.000Z" },
        { id: "mnu-0001", branch: "marina", priceMinor: 22000, priceMinorL: 0, effectiveFrom: "2026-12-20T02:00:00.000Z", createdAt: "" },
        { id: "mnu-0002", branch: "marina", priceMinor: null, priceMinorL: 0, effectiveFrom: "2026-11-21T02:00:00.000Z", createdAt: "2026-11-19T12:00:00.000Z" },
        { id: "mnu-9999", branch: "marina", priceMinor: 100, priceMinorL: 0, effectiveFrom: "2026-11-20T02:00:00.000Z", createdAt: "" },
        { id: "mnu-0001", branch: "yok-sube", priceMinor: 100, priceMinorL: 0, effectiveFrom: "2026-11-20T02:00:00.000Z", createdAt: "" },
      ],
    };
    await db.execute(sql`INSERT INTO integration_state (key, value) VALUES ('menu_site_items', ${JSON.stringify(items0)}::jsonb), ('menu_site_branch_prices', ${JSON.stringify(prices0)}::jsonb)`);
    const productsBefore = JSON.stringify(await db.execute(sql`SELECT * FROM products ORDER BY id`));

    await migrate(db, { migrationsFolder: "drizzle" });

    assert.deepEqual(
      (await items()).map((i) => [i.name, i.site_menu_id, i.origin, i.category_id, i.rows]),
      [
        ["Caffè Latte", "mnu-0001", "site", 900, "Latte M,Latte L"],
        ["Espresso", "mnu-0002", "site", 900, "Espresso Tek"],
        ["Çay", null, "panel", 900, "Çay M,Çay L"],
        ["Su", null, "panel", 900, "Su Tek"],
        ["Kurabiye", null, "panel", 901, "Kurabiye Tek"],
        ["Kurabiye", null, "panel", 901, "Kurabiye M"],
        ["Mocha", "mnu-0003", "site", 900, "Mocha M"],
        ["Mocha", null, "panel", 900, "Mocha L"],
      ],
      "sitenin adı (boşsa ve yoksa satırın adı); aynı adın Tek'i ayrı; bağı kopuk L bağsız kalem",
    );
    // Denetim sorguları (tasarım §2.3 bitti ölçütü)
    assert.equal(await count(sql`SELECT count(*)::int AS n FROM products WHERE sale_item_id IS NULL`), 0, "her satırın kalemi var");
    assert.equal(
      await count(sql`SELECT count(*)::int AS n FROM sale_items WHERE site_menu_id IS NOT NULL`),
      await count(sql`SELECT count(DISTINCT site_menu_id)::int AS n FROM products`),
      "bağlı kalem sayısı = farklı site kimliği sayısı",
    );
    assert.equal(await count(sql`SELECT count(*)::int AS n FROM (SELECT sale_item_id FROM products GROUP BY 1 HAVING count(*) > 2) x`), 0, "hiçbir kalemin ikiden çok satırı yok");
    assert.equal(JSON.stringify(await db.execute(sql`SELECT * FROM products ORDER BY id`)).replace(/,"sale_item_id":\d+/g, ""), productsBefore, "satırların hiçbir değeri değişmez (updated_at dahil)");
    // Saf gruplama aynı bölüşümü verir
    const rows = (await db.select().from(s.products)) as (SaleRow & { saleItemId: number | null })[];
    const pure = groupSaleRows(rows).map((g) => g.rows.map((r) => r.id).join(","));
    const byItem = new Map<number, number[]>();
    for (const r of [...rows].sort((a, b) => a.id - b.id)) byItem.set(r.saleItemId!, [...(byItem.get(r.saleItemId!) ?? []), r.id]);
    assert.deepEqual(pure.sort(), [...byItem.values()].map((ids) => ids.join(",")).sort());
    // Şubeler: yalnız bağlı kalemler, site özelliği açık şubelerde
    assert.deepEqual(
      (await db.execute(sql`SELECT si.site_menu_id AS id, b.branch_id AS branch, b.on_menu, b.customer_menu FROM sale_item_branches b JOIN sale_items si ON si.id = b.sale_item_id ORDER BY 1, 2`)).map((r) => Object.values(r)),
      [
        ["mnu-0001", "marina", true, true],
        ["mnu-0001", "tuzla", true, true],
        ["mnu-0002", "marina", true, true],
        ["mnu-0002", "tuzla", true, true],
        ["mnu-0003", "marina", true, true],
        ["mnu-0003", "tuzla", true, true],
      ],
    );
    // Şube fiyatı: kalemi ve şubesi olan satırlar, sitenin kopyası
    assert.deepEqual(
      (
        await db.execute(sql`SELECT si.site_menu_id AS id, p.branch_id, p.price_minor, p.price_minor_l, to_char(p.effective_from AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS t, p.source, p.created_by FROM sale_item_branch_prices p JOIN sale_items si ON si.id = p.sale_item_id ORDER BY 1, p.effective_from`)
      ).map((r) => Object.values(r)),
      [
        ["mnu-0001", "marina", 21000, 23000, "2026-11-20T02:00:00Z", "site", "laffogato.net"],
        ["mnu-0001", "marina", 22000, 0, "2026-12-20T02:00:00Z", "site", "laffogato.net"],
        ["mnu-0002", "marina", null, 0, "2026-11-21T02:00:00Z", "site", "laffogato.net"],
      ],
    );
    // İkinci koşu: aynı sonuç
    const snap = async () => JSON.stringify([await items(), await db.execute(sql`SELECT * FROM sale_item_branches ORDER BY 1, 2`), await db.execute(sql`SELECT * FROM sale_item_branch_prices ORDER BY 1, 2, 5`)]);
    const once = await snap();
    await db.execute(sql.raw(readFileSync("drizzle/0106_satis_kalemi_veri.sql", "utf8").replaceAll("--> statement-breakpoint", "")));
    assert.equal(await snap(), once, "göçün veri adımı ikinci kez koşsa da aynı sonuç");
    // Eşitleme geri doldurmayla aynı kuralı uygular: bütün satırlarda koşunca hiçbir şey değişmez
    await db.transaction(async (tx) => sale.syncSaleItems(tx, rows.map((r) => r.id)));
    assert.equal(await snap(), once, "syncSaleItems geri doldurmanın sonucunu değiştirmez");
  });

  describe("göçten sonra", () => {
    beforeEach(async () => {
      await db.execute(sql`TRUNCATE products, sale_items, categories, product_prices, recipe_items, recipe_versions RESTART IDENTITY CASCADE`);
      const [c] = await db.insert(s.categories).values({ name: "Kahve", sortOrder: 1 }).returning({ id: s.categories.id });
      categoryId = c.id;
    });

    const add = (name: string, size: "M" | "L" | "Tek", price = 100) =>
      db.transaction(async (tx) => (await create.insertProduct(tx, { name, size, categoryId, price }, { changedBy: "Ali" })).id);
    const setLink = (id: number, siteMenuId: string | null, slot: "M" | "L" | null) =>
      db.transaction(async (tx) => {
        await tx.update(s.products).set({ siteMenuId, siteMenuSlot: slot }).where(eq(s.products.id, id));
        await sale.syncSaleItems(tx, [id]);
      });

    test("eşitleme: yeni ürün kalemiyle doğar; bağlanınca sitenin kalemine, bağ kalkınca aynı adın kalemine; boşalan kalem arşivlenir", async () => {
      const m = await add("Kek", "M");
      const l = await add("Kek", "L");
      const tek = await add("Kek", "Tek");
      assert.deepEqual(await live(), [
        ["Kek", null, "Kek M,Kek L"],
        ["Kek", null, "Kek Tek"],
      ]);
      // M bağlandı: L kalemde kaldığı için yeni bağlı kalem; site şubelerine girer
      await setLink(m, "mnu-0100", "M");
      // L de bağlandı: sitenin kalemine geçer; eski kalem boşalır, arşivlenir
      await setLink(l, "mnu-0100", "L");
      assert.deepEqual(await live(), [
        ["Kek", null, "Kek Tek"],
        ["Kek", "mnu-0100", "Kek M,Kek L"],
      ]);
      const [linked] = (await items()).filter((i) => i.site_menu_id === "mnu-0100");
      assert.equal(linked.origin, "site");
      assert.deepEqual((await db.execute(sql`SELECT branch_id FROM sale_item_branches WHERE sale_item_id = ${linked.id} ORDER BY 1`)).map((r) => r.branch_id), ["marina", "tuzla"]);
      assert.equal((await items())[0].archived, true, "M ve L'nin ilk kalemi boşaldı");
      // Tek başına bağlanan satır kalemini korur, bağı alır
      const tekItem = (await items()).find((i) => i.rows === "Kek Tek")!.id;
      await setLink(tek, "mnu-0101", "M");
      assert.equal((await items()).find((i) => i.rows === "Kek Tek")!.id, tekItem);
      assert.equal((await items()).find((i) => i.id === tekItem)!.site_menu_id, "mnu-0101");
      // Bağlar kalkar: L yeni bağsız kaleme, M ona döner; bağlı kalem boşalır, arşivlenir ve site kimliği boşalır
      await setLink(l, null, null);
      await setLink(m, null, null);
      await setLink(tek, null, null);
      assert.deepEqual(await live(), [
        ["Kek", null, "Kek Tek"],
        ["Kek", null, "Kek M,Kek L"],
      ]);
      assert.equal(await count(sql`SELECT count(*)::int AS n FROM sale_items WHERE site_menu_id IS NOT NULL`), 0, "bağlı kalem kalmadı");
      assert.equal(await count(sql`SELECT count(*)::int AS n FROM products WHERE sale_item_id IS NULL`), 0);
    });

    test("eşitleme: ad değişince satır ayrılır, öbür boy da değişince yeni adın kaleminde birleşir; silinen ürünün kalemi arşivlenir", async () => {
      const m = await add("Kek", "M");
      const l = await add("Kek", "L");
      const rename = (id: number, name: string) =>
        db.transaction(async (tx) => {
          await tx.update(s.products).set({ name }).where(eq(s.products.id, id));
          await sale.syncSaleItems(tx, [id]);
        });
      await rename(m, "Kek Büyük");
      assert.deepEqual(await live(), [
        ["Kek", null, "Kek L"],
        ["Kek Büyük", null, "Kek Büyük M"],
      ]);
      await rename(l, "Kek Büyük");
      assert.deepEqual(await live(), [["Kek Büyük", null, "Kek Büyük M,Kek Büyük L"]]);
      // Silme: önce bir satır (kalem kalır), sonra öbürü (kalem arşivlenir)
      const remove = (id: number) =>
        db.transaction(async (tx) => {
          const [p] = await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, id));
          await tx.delete(s.products).where(eq(s.products.id, id));
          await sale.retireEmptySaleItems(tx, [p.saleItemId]);
        });
      await remove(m);
      assert.deepEqual(await live(), [["Kek Büyük", null, "Kek Büyük L"]]);
      await remove(l);
      assert.deepEqual(await live(), []);
    });

    test("eşitleme: iki boy aynı yazımda bağlanınca ve bağı birlikte kalkınca kalem kimliğini korur, boş kalem açılmaz", async () => {
      const m = await add("Matcha", "M");
      const l = await add("Matcha", "L");
      const both = (siteMenuId: string | null) =>
        db.transaction(async (tx) => {
          await tx.update(s.products).set({ siteMenuId, siteMenuSlot: siteMenuId ? "M" : null }).where(eq(s.products.id, m));
          await tx.update(s.products).set({ siteMenuId, siteMenuSlot: siteMenuId ? "L" : null }).where(eq(s.products.id, l));
          await sale.syncSaleItems(tx, [m, l]);
        });
      await both("mnu-0200");
      assert.deepEqual((await items()).map((i) => [i.id, i.site_menu_id, i.archived, i.rows]), [[1, "mnu-0200", false, "Matcha M,Matcha L"]]);
      await both(null);
      assert.deepEqual((await items()).map((i) => [i.id, i.site_menu_id, i.archived, i.rows]), [[1, null, false, "Matcha M,Matcha L"]]);
    });

    test("okuyucu: Tuzla taban, Marina şube fiyatı anına göre; bağsız kalem şubesiz; site özelliği olmayan şubede boş", async () => {
      const m = await add("Latte", "M", 200);
      const l = await add("Latte", "L", 220.5);
      await add("Çay", "M", 50);
      await setLink(m, "mnu-0001", "M");
      await setLink(l, "mnu-0001", "L");
      // Kalemin adı sitenin kopyasındaki ad (ilk testin menu_site_items'ı duruyor)
      const [latte] = (await items()).filter((i) => i.site_menu_id === "mnu-0001");
      // Bağlanınca kopyadaki şube fiyatı satırları aynı işlemde aynaya yazılır (GEÇ-Marina-b; ilk testin
      // menu_site_branch_prices'ı duruyor): Marina'nın iki satırı `source = 'site'`
      const mirrored = await db
        .select({ priceMinor: s.saleItemBranchPrices.priceMinor, priceMinorL: s.saleItemBranchPrices.priceMinorL, effectiveFrom: s.saleItemBranchPrices.effectiveFrom, source: s.saleItemBranchPrices.source })
        .from(s.saleItemBranchPrices)
        .where(and(eq(s.saleItemBranchPrices.saleItemId, latte.id), eq(s.saleItemBranchPrices.branchId, "marina")))
        .orderBy(s.saleItemBranchPrices.effectiveFrom);
      assert.deepEqual(
        mirrored.map((r) => [r.priceMinor, r.priceMinorL, r.effectiveFrom.toISOString(), r.source]),
        [
          [21000, 23000, "2026-11-20T02:00:00.000Z", "site"],
          [22000, 0, "2026-12-20T02:00:00.000Z", "site"],
        ],
      );
      const pick = (menu: Awaited<ReturnType<typeof sale.loadBranchMenu>>) => menu.items.map((i) => [i.name, i.priceMinor, i.priceMinorL, i.priceFrom, i.onMenu, i.customerMenu]);
      const at = new Date("2026-11-25T09:00:00Z");
      assert.deepEqual(pick(await sale.loadBranchMenu("tuzla", at)), [["Caffè Latte", 20000, 22050, null, true, true]], "Çay bağsız: hiçbir şubede değil");
      assert.deepEqual(pick(await sale.loadBranchMenu("marina", at)), [["Caffè Latte", 21000, 23000, "2026-11-20T02:00:00.000Z", true, true]]);
      assert.deepEqual(pick(await sale.loadBranchMenu("marina", new Date("2026-12-21T09:00:00Z"))), [["Caffè Latte", 22000, 22050, "2026-12-20T02:00:00.000Z", true, true]]);
      assert.deepEqual(await sale.loadBranchMenu("kadikoy", at), { items: [], skipped: [] });
    });

    test("okuyucu: yabancı para birimli şube (Kenya kafesi) yalnız kendi fiyatıyla; lira tabanı şilin diye gitmez (P9)", async () => {
      await db.execute(sql`INSERT INTO branches (id, name, kind, pos_source, sort_order, features, country, currency, business_type, locale)
        VALUES ('mombasa', 'Mombasa', 'fiziksel', 'asilpos', 5, '{}', 'KE', 'KES', 'kafe', 'en') ON CONFLICT (id) DO NOTHING`);
      await add("Çay", "M", 50);
      await add("Çay", "L", 60);
      await add("Su", "Tek", 20);
      await add("Kek", "M", 90);
      const ids = new Map((await items()).map((i) => [i.name, i.id]));
      const [cay, su, kek] = [ids.get("Çay")!, ids.get("Su")!, ids.get("Kek")!];
      // Üç kalem hem Kadıköy'de (lira) hem Mombasa'da (şilin); Çay'ın Mombasa satırının L'si yok, Kek'in satırı tabana döner
      for (const branchId of ["kadikoy", "mombasa"])
        await db.insert(s.saleItemBranches).values([cay, su, kek].map((saleItemId, i) => ({ saleItemId, branchId, onMenu: true, sortOrder: i + 1 })));
      await db.insert(s.saleItemBranchPrices).values([
        { saleItemId: cay, branchId: "mombasa", priceMinor: 15000, priceMinorL: 0, effectiveFrom: new Date("2026-11-20T02:00:00Z"), source: "panel" },
        { saleItemId: kek, branchId: "mombasa", priceMinor: 30000, priceMinorL: 0, effectiveFrom: new Date("2026-11-20T02:00:00Z"), source: "panel" },
        { saleItemId: kek, branchId: "mombasa", priceMinor: null, priceMinorL: 0, effectiveFrom: new Date("2026-11-24T02:00:00Z"), source: "panel" },
      ]);
      const pick = (menu: Awaited<ReturnType<typeof sale.loadBranchMenu>>) => menu.items.map((i) => [i.name, i.priceMinor, i.priceMinorL, i.productIdL !== null, i.priceFrom]);
      const at = new Date("2026-11-25T09:00:00Z");
      const kenya = await sale.loadBranchMenu("mombasa", at);
      assert.deepEqual(pick(kenya), [["Çay", 15000, 0, false, "2026-11-20T02:00:00.000Z"]], "L tabanı izlerdi: düşer");
      assert.deepEqual(
        [...kenya.skipped].sort((a, b) => a.id - b.id),
        [
          { id: su, reason: "no_branch_price" },
          { id: kek, reason: "no_branch_price" },
        ].sort((a, b) => a.id - b.id),
        "Su'nun satırı yok, Kek'in satırı tabana döndü",
      );
      // Kek'in satırı tabana dönmeden önce kendi fiyatıyla girer
      assert.deepEqual(
        pick(await sale.loadBranchMenu("mombasa", new Date("2026-11-22T09:00:00Z"))).map((r) => r[0]),
        ["Çay", "Kek"],
      );
      // Aynı kalemler lira şubesinde bugünkü gibi taban fiyatla
      assert.deepEqual(pick(await sale.loadBranchMenu("kadikoy", at)), [
        ["Çay", 5000, 6000, true, null],
        ["Su", 2000, 0, false, null],
        ["Kek", 9000, 0, false, null],
      ]);
    });
  });
});
