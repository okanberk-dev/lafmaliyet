// Sitenin kopyasının aynası, gerçek Postgres'te, çekmenin kendisiyle (applySiteList; GEÇ-Marina-b ve c; tasarım
// docs/planlar/kasa-menu-panelden.md §2.2, §5.3; saf kurallar tests/site-aynasi.test.ts):
// - her çekmede sitenin şube fiyatı satırları sale_item_branch_prices'a `source = 'site'` ile: yeni, değişen, aynı değer
//   (yazılmaz, işaret oynamaz), sitenin listesinde artık olmayan (iptal) satır anı geçmiş olsa da silinir, boş liste
//   hiçbir şey silmez; panelin satırı (ileri ya da yürürlüğe girmiş) hiçbir yolda ezilmez ve silinmez, Fiyatlar › Geçmiş'te
//   kalır, aynı andaki sitenin satırı yan ana yazılır ve Marina sitenin fiyatını okur; Tuzla ve sitesiz şube yazılmaz;
//   yalnız Marina'nın işareti oynar; menü ucunun okuyucusu Marina'ya sitenin fiyatını verir;
// - şube fiyatı yazımının yanıtı (replaceBranchRows) ve kalemin bağlanması (syncSaleItems) aynayı da yeniler; boş liste
//   koruması bağlamada da (boş kopya aynayı boşaltmaz); yazımın yanıtı site saatini ilerletir (yazımdan önce alınmış liste
//   yeni satırı ya da yeni adı geri almaz);
// - uygulanmayan (eski) liste sitenin kategorilerini yazmaz: sonraki uygulanan çekme farkı görür ve işaretler;
// - sitenin adı, kalemin sitedeki kategorisi ve sırası, sitenin kategorileri ve kalemin sitede silinmesi yalnız gerçek
//   değişimde ilgili şubelerin (kalemin satırı olan; kapalı satır da: kasa "kaldırıldı"yı satırdan okur) işaretini oynatır;
// - P4: işaret oynayınca taşıyıcı işlemden sonra bir kez kurulur ve siteye yalnız oynayan şubeyi gönderir; değişmeyen
//   çekim taşıyıcı kurmaz.
//
// SITE_AYNA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Test o sunucuda kendi geçici veritabanını
// (lm_site_ayna_<pid>) açar, sonunda siler. Değerler ve anahtarlar uydurmadır.
// Çalıştırma: SITE_AYNA_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/site-aynasi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { parseSiteMenuList, type SiteBranchPrice, type SiteMenuItem } from "../src/lib/site-menu/schema";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SITE_AYNA_TEST_DATABASE_URL;
const DB_NAME = `lm_site_ayna_${process.pid}`;
const SITE = "https://site.ornek.invalid";
// Uydurma anahtar; gerçek değil
const SECRET = "site-aynasi-testi-icin-uydurma-anahtar-0123456789";

const PAST = "2026-11-25T02:00:00.000Z";
const FUTURE = new Date(Date.now() + 3 * 86_400_000).toISOString();
const FUTURE2 = new Date(Date.now() + 4 * 86_400_000).toISOString();

describe("sitenin kopyasının aynası: veritabanında", { skip: !SERVER_URL && "SITE_AYNA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let sync: typeof import("../src/server/site-menu/sync");
  let sale: typeof import("../src/server/menu/sale-items");
  let create: typeof import("../src/server/data/product-create");
  let tasiyici: typeof import("../src/server/asilpos/menu-isareti-tasiyici");
  let categoryId = 0;
  /** Yanıttan sonraya bırakılan işler (`after`): taşıyıcının turları */
  const afters: (() => unknown)[] = [];
  /** Sahte sitenin aldığı işaret gövdeleri */
  const marks: string[] = [];
  const realFetch = globalThis.fetch;
  let clock = Date.now();
  /** Sahte sitenin menü okumasının gövdesi (GET /api/panel/menu; syncSiteMenu) */
  let menuBody: unknown = null;

  const item = (id: string, name: string, o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
    id,
    name,
    categoryKey: "kahve",
    categoryLabel: "Kahve",
    priceMinor: 20_000,
    priceMinorL: 22_000,
    isActive: true,
    sortOrder: 1,
    updatedAt: "2026-11-01T10:00:00.000Z",
    ...o,
  });
  const row = (id: string, branch: string, priceMinor: number | null, priceMinorL: number, effectiveFrom: string): SiteBranchPrice => ({
    id,
    branch,
    priceMinor,
    priceMinorL,
    effectiveFrom,
    createdAt: "2026-11-20T10:00:00.000Z",
  });
  const CATS = [
    { key: "kahve", label: "Kahve" },
    { key: "tatli", label: "Tatlı" },
  ];
  /** Sitenin bir listesi; her çağrıda site saati ilerler (eski liste yenisinin üstüne yazılmaz) */
  const listOf = (items: SiteMenuItem[], branchPrices?: SiteBranchPrice[], categories = CATS) =>
    parseSiteMenuList({
      version: 1,
      now: new Date((clock += 1000)).toISOString(),
      items,
      categories,
      writes: { expect: true, branchPrice: true },
      ...(branchPrices ? { branchPrices } : {}),
    });
  const yan = (iso: string) => new Date(Date.parse(iso) + 1).toISOString();
  /** Çekme: sitenin çekmesi gibi taşıyıcının sarmalında (syncSiteMenu) */
  const pull = (list: ReturnType<typeof listOf>) => tasiyici.isaretleriIslemdenSonraTasi(() => db.transaction((tx) => sync.applySiteList(tx, list, new Date())));

  const state = async (key: string) => ((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value ?? null) as Record<string, unknown> | null;
  const counter = async (branchId: string) => Number((await state(`pos_menu:${branchId}`))?.n ?? 0);
  const counters = async () => ({ tuzla: await counter("tuzla"), marina: await counter("marina"), kadikoy: await counter("kadikoy") });
  const rev = async (saleItemId: number) => (await db.select({ rev: s.saleItems.rev, name: s.saleItems.name }).from(s.saleItems).where(eq(s.saleItems.id, saleItemId)))[0];
  const branchRev = async (saleItemId: number, branchId: string) =>
    (await db.select({ rev: s.saleItemBranches.rev }).from(s.saleItemBranches).where(and(eq(s.saleItemBranches.saleItemId, saleItemId), eq(s.saleItemBranches.branchId, branchId))))[0]?.rev ?? null;
  const prices = async () =>
    (
      await db
        .select({
          saleItemId: s.saleItemBranchPrices.saleItemId,
          branchId: s.saleItemBranchPrices.branchId,
          priceMinor: s.saleItemBranchPrices.priceMinor,
          priceMinorL: s.saleItemBranchPrices.priceMinorL,
          effectiveFrom: s.saleItemBranchPrices.effectiveFrom,
          source: s.saleItemBranchPrices.source,
        })
        .from(s.saleItemBranchPrices)
    )
      .map((r) => [r.saleItemId, r.branchId, r.priceMinor, r.priceMinorL, r.effectiveFrom.toISOString(), r.source] as const)
      .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]) || a[4].localeCompare(b[4]));
  const itemOf = async (productId: number) => (await db.select({ id: s.products.saleItemId }).from(s.products).where(eq(s.products.id, productId)))[0].id!;
  const add = (name: string, size: "M" | "L" | "Tek", price: number) =>
    db.transaction(async (tx) => (await create.insertProduct(tx, { name, size, categoryId, price }, { changedBy: "Ali" })).id);
  const bind = (id: number, siteMenuId: string, slot: "M" | "L") =>
    db.transaction(async (tx) => {
      await tx.update(s.products).set({ siteMenuId, siteMenuSlot: slot }).where(eq(s.products.id, id));
      await sale.syncSaleItems(tx, [id]);
    });
  /** Taşıyıcının turlarını koşar; sahte siteye giden işaret gövdeleri döner */
  const runCarrier = async () => {
    const pending = afters.splice(0);
    marks.length = 0;
    for (const fn of pending) await fn();
    return { turns: pending.length, marks: [...marks].sort() };
  };

  /** Bağlı Latte (M 200, L 220; mnu-0001) ve Marina'ya özel Kek (Tek 90; mnu-0002) */
  const seed = async () => {
    const m = await add("Latte", "M", 200);
    const l = await add("Latte", "L", 220);
    await bind(m, "mnu-0001", "M");
    await bind(l, "mnu-0001", "L");
    const k = await add("Kek", "M", 90);
    await bind(k, "mnu-0002", "M");
    const latte = await itemOf(m);
    const kek = await itemOf(k);
    const items = [item("mnu-0001", "Latte", { branches: ["tuzla", "marina"] }), item("mnu-0002", "Kek", { priceMinor: 9_000, priceMinorL: 0, categoryKey: "tatli", categoryLabel: "Tatlı", branches: ["marina"] })];
    // İlk çekme kopyayı kurar (taban); işaretleri ve taşıyıcıyı sıfırla
    await pull(listOf(items));
    afters.length = 0;
    return { latte, kek, items };
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "site-aynasi-testi-icin-en-az-otuz-iki-karakterlik-anahtar", KARAOKE_SYNC_SECRET: SECRET, LAFFOGATO_URL: SITE });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_UZAKTAN_PANEL_SECRET"]) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (u.origin !== SITE) return realFetch(input, init);
      if (u.pathname === "/api/panel/menu" && (init?.method ?? "GET") === "GET" && menuBody) {
        return new Response(JSON.stringify(menuBody), { status: 200, headers: { "content-type": "application/json" } });
      }
      marks.push(`${u.pathname} ${typeof init?.body === "string" ? init.body : ""}`);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    // Site bağı olmayan şube (satılan şube örneği)
    await db.insert(s.branches).values({ id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 4, features: ["yemek_karti"] }).onConflictDoNothing();
    sync = await import("../src/server/site-menu/sync");
    sale = await import("../src/server/menu/sale-items");
    create = await import("../src/server/data/product-create");
    tasiyici = await import("../src/server/asilpos/menu-isareti-tasiyici");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE products, sale_items, categories, product_prices, recipe_items, recipe_versions RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM integration_state WHERE key LIKE 'pos_menu%' OR key IN ('menu_site_items', 'menu_sync', 'menu_site_branch_prices')`);
    const [c] = await db.insert(s.categories).values({ name: "Kahve", sortOrder: 5 }).returning({ id: s.categories.id });
    categoryId = c.id;
    tasiyici.tasiyiciDurumunuSifirla();
    afters.length = 0;
    marks.length = 0;
    menuBody = null;
  });

  test("şube fiyatı aynası her çekmede: yeni, aynı (yazılmaz), değişen, iptal; yalnız Marina işaretlenir; taşıyıcı Marina'yı gönderir", async () => {
    const { latte, items } = await seed();
    const c0 = await counters();
    const r0 = await branchRev(latte, "marina");
    // Yeni: Marina'da latte 210 / 230 (geçmiş an) ve 215 / 0 (ileri an)
    await pull(listOf(items, [row("mnu-0001", "marina", 21_000, 23_000, PAST), row("mnu-0001", "marina", 21_500, 0, FUTURE)]));
    assert.deepEqual(await prices(), [
      [latte, "marina", 21_000, 23_000, PAST, "site"],
      [latte, "marina", 21_500, 0, FUTURE, "site"],
    ]);
    const c1 = await counters();
    assert.deepEqual([c1.tuzla, c1.marina > c0.marina, c1.kadikoy], [c0.tuzla, true, 0], "yalnız Marina");
    assert.equal(await branchRev(latte, "marina"), (r0 ?? 0) + 1, "şubeye özgü yazım: Marina satırının rev'i");
    assert.equal(await branchRev(latte, "tuzla"), 0);
    // P4: tur işlemden sonra bir kez kurulur; siteye yalnız Marina
    const carried = await runCarrier();
    assert.equal(carried.turns, 1);
    assert.deepEqual(carried.marks, ['/api/panel/menu/mark {"branch":"marina"}']);
    // Menü ucunun okuyucusu: Marina'ya sitenin fiyatı, Tuzla'ya taban
    const marina = await sale.loadBranchMenu("marina");
    const tuzla = await sale.loadBranchMenu("tuzla");
    assert.deepEqual(
      marina.items.filter((i) => i.id === latte).map((i) => [i.priceMinor, i.priceMinorL]),
      [[21_000, 23_000]],
    );
    assert.deepEqual(
      tuzla.items.filter((i) => i.id === latte).map((i) => [i.priceMinor, i.priceMinorL]),
      [[20_000, 22_000]],
    );
    // Aynı satırlar yeniden: hiçbir şey yazılmaz, işaret oynamaz, taşıyıcı kurulmaz
    await pull(listOf(items, [row("mnu-0001", "marina", 21_000, 23_000, PAST), row("mnu-0001", "marina", 21_500, 0, FUTURE)]));
    assert.deepEqual(await counters(), c1);
    assert.equal(afters.length, 0, "değişmeyen çekim taşıyıcı kurmaz");
    // Değişen (ileri anın değeri) ve iptal (sitede kalkan ileri satır yerine başka ileri an): satırlar yenilenir
    await pull(listOf(items, [row("mnu-0001", "marina", 21_000, 23_000, PAST), row("mnu-0001", "marina", 22_000, 24_000, FUTURE2)]));
    assert.deepEqual(await prices(), [
      [latte, "marina", 21_000, 23_000, PAST, "site"],
      [latte, "marina", 22_000, 24_000, FUTURE2, "site"],
    ]);
    const c2 = await counters();
    assert.deepEqual([c2.tuzla, c2.marina > c1.marina], [c1.tuzla, true]);
    // Eski site (branchPrices göndermez): ayna olduğu gibi kalır
    await pull(listOf(items));
    assert.equal((await prices()).length, 2);
    // Boş liste (kapsamsız; sitenin veritabanı boş ya da yanlış olabilir): hiçbir şey silinmez, işaret oynamaz
    await pull(listOf(items, []));
    assert.equal((await prices()).length, 2);
    assert.deepEqual(await counters(), c2);
    // Sitenin listesi tamdır: listede artık olmayan satır iptal edilmiştir, anı geçmiş olsa da silinir (anı arada
    // geçmiş iptal aynada kalırsa Marina'ya sitenin vermediği fiyatı verirdi); Marina işaretlenir
    await pull(listOf(items, [row("mnu-0001", "marina", 22_000, 24_000, FUTURE2)]));
    assert.deepEqual(await prices(), [[latte, "marina", 22_000, 24_000, FUTURE2, "site"]]);
    const c3 = await counters();
    assert.deepEqual([c3.tuzla, c3.marina > c2.marina], [c2.tuzla, true]);
    const marinaNow = await sale.loadBranchMenu("marina");
    assert.deepEqual(
      marinaNow.items.filter((i) => i.id === latte).map((i) => [i.priceMinor, i.priceMinorL]),
      [[20_000, 22_000]],
      "iptal edilen satır gitti: Marina'ya taban (sitenin verdiği)",
    );
  });

  test("panelin satırı ezilmez (sitenin satırı yan ana); Tuzla'nın ve sitesiz şubenin satırı yazılmaz", async () => {
    const { latte, items } = await seed();
    // Panelin kendi satırı (ileri an): sitenin aynı andaki satırı onu ezmez, bir milisaniye sonrasına yazılır
    await db.insert(s.saleItemBranchPrices).values({ saleItemId: latte, branchId: "marina", priceMinor: 19_000, priceMinorL: 0, effectiveFrom: new Date(FUTURE), source: "panel", createdBy: "Ali" });
    const c0 = await counters();
    await pull(
      listOf(items, [
        row("mnu-0001", "marina", 25_000, 0, FUTURE),
        row("mnu-0001", "tuzla", 30_000, 0, PAST),
        row("mnu-0001", "kadikoy", 30_000, 0, PAST),
        row("mnu-0009", "marina", 30_000, 0, PAST),
      ]),
    );
    assert.deepEqual(await prices(), [
      [latte, "marina", 19_000, 0, FUTURE, "panel"],
      [latte, "marina", 25_000, 0, yan(FUTURE), "site"],
    ]);
    const c1 = await counters();
    assert.deepEqual([c1.tuzla, c1.marina > c0.marina, c1.kadikoy], [c0.tuzla, true, 0], "yalnız Marina");
    // Panelin satırı sitede yoksa da silinmez (boş liste hiçbir şey silmez; dolu listede yalnız sitenin satırı gider)
    await pull(listOf(items, []));
    assert.equal((await prices()).length, 2);
    await pull(listOf(items, [row("mnu-0002", "marina", 9_500, 0, PAST)]));
    assert.deepEqual(
      (await prices()).filter((p) => p[0] === latte),
      [[latte, "marina", 19_000, 0, FUTURE, "panel"]],
    );
  });

  test("aynı andaki yürürlüğe girmiş panel satırı (kalem bağsızken yazılmış) ezilmez, Geçmiş'te kalır; Marina sitenin fiyatını okur", async () => {
    const { latte, items } = await seed();
    // Bağlı kalemde okunmayan geçmiş panel satırı, sitenin satırıyla aynı anda
    const written = new Date("2026-11-24T09:00:00.000Z");
    await db.insert(s.saleItemBranchPrices).values({ saleItemId: latte, branchId: "marina", priceMinor: 19_000, priceMinorL: 0, effectiveFrom: new Date(PAST), source: "panel", createdBy: "Ali", createdAt: written });
    const history = async () => (await sale.loadPanelBranchPriceHistory("marina", 50)).map((r) => [r.saleItemId, r.priceMinor, r.effectiveFrom, r.createdBy, r.createdAt]);
    const h0 = await history();
    assert.deepEqual(h0, [[latte, 19_000, PAST, "Ali", written.toISOString()]]);
    const c0 = await counters();
    await pull(listOf(items, [row("mnu-0001", "marina", 21_000, 23_000, PAST)]));
    assert.deepEqual(await prices(), [
      [latte, "marina", 19_000, 0, PAST, "panel"],
      [latte, "marina", 21_000, 23_000, yan(PAST), "site"],
    ]);
    assert.deepEqual(await history(), h0, "panelin kaydı Fiyatlar › Geçmiş'te olduğu gibi");
    const c1 = await counters();
    assert.deepEqual([c1.tuzla, c1.marina > c0.marina], [c0.tuzla, true]);
    // Menü ucu (kasanın geçiş raporunun karşılaştırdığı): Marina'ya sitenin fiyatı, fark kalmaz
    const marina = await sale.loadBranchMenu("marina");
    assert.deepEqual(
      marina.items.filter((i) => i.id === latte).map((i) => [i.priceMinor, i.priceMinorL]),
      [[21_000, 23_000]],
    );
    // Yeniden: aynı değer, hiçbir şey; değişen değer yan andaki satırı günceller, panelinki aynı
    await pull(listOf(items, [row("mnu-0001", "marina", 21_000, 23_000, PAST)]));
    assert.deepEqual(await counters(), c1);
    await pull(listOf(items, [row("mnu-0001", "marina", 21_500, 23_000, PAST)]));
    assert.deepEqual(await prices(), [
      [latte, "marina", 19_000, 0, PAST, "panel"],
      [latte, "marina", 21_500, 23_000, yan(PAST), "site"],
    ]);
    // Kalemin bağlanma yolu da (mirrorBoundItemPrices, kopyadan): panel satırı ezilmez
    const [product] = await db.select({ id: s.products.id }).from(s.products).where(and(eq(s.products.saleItemId, latte), eq(s.products.size, "M")));
    await db.transaction(async (tx) => {
      await tx.update(s.products).set({ siteMenuId: null, siteMenuSlot: null }).where(eq(s.products.saleItemId, latte));
      await sale.syncSaleItems(tx, [product.id]);
    });
    // İki boy birlikte bağlanır: yalnız M bağlansa kalem bölünür, kalan L'nin satırları L'nin değerine çevrilirdi
    // (sale-items.ts › keepLoneLPrices); burada sınanan aynanın panel satırına dokunmaması
    const [productL] = await db.select({ id: s.products.id }).from(s.products).where(and(eq(s.products.saleItemId, latte), eq(s.products.size, "L")));
    await db.transaction(async (tx) => {
      await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: "M" }).where(eq(s.products.id, product.id));
      await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: "L" }).where(eq(s.products.id, productL.id));
      await sale.syncSaleItems(tx, [product.id, productL.id]);
    });
    assert.deepEqual(await history(), h0);
    assert.ok((await prices()).some((p) => p[4] === PAST && p[5] === "panel" && p[2] === 19_000));
  });

  test("boş liste koruması bağlamada da: boş kopya yeniden bağlanan kalemin aynasını (geçmiş anlar dahil) silmez", async () => {
    const cay = item("mnu-0003", "Çay", { priceMinor: 20_000, priceMinorL: 0, branches: ["tuzla", "marina"] });
    const id = await add("Çay", "M", 200);
    const PAST2 = "2026-11-28T02:00:00.000Z";
    await pull(listOf([cay], [row("mnu-0003", "marina", 21_000, 0, PAST), row("mnu-0003", "marina", 21_500, 0, PAST2)]));
    await bind(id, "mnu-0003", "M");
    const saleItemId = await itemOf(id);
    const mirrored = [
      [saleItemId, "marina", 21_000, 0, PAST, "site"],
      [saleItemId, "marina", 21_500, 0, PAST2, "site"],
    ];
    assert.deepEqual(await prices(), mirrored);
    // Bağ kalktı: sitenin satırları geçmiş olarak kalır
    await db.transaction(async (tx) => {
      await tx.update(s.products).set({ siteMenuId: null, siteMenuSlot: null }).where(eq(s.products.id, id));
      await sale.syncSaleItems(tx, [id]);
    });
    // Site geçici olarak boş şube fiyatı listesi gönderdi: ayna korunur ama kopya boş yazılır
    await pull(listOf([cay], []));
    assert.deepEqual((await sync.readBranchPrices()).rows, []);
    assert.deepEqual(await prices(), mirrored);
    // Yeniden bağlama boş kopyayı okur: kalemin kopyada hiç satırı yok, hiçbir şey silinmez, işaret oynamaz
    await bind(id, "mnu-0003", "M");
    assert.equal(await itemOf(id), saleItemId);
    assert.deepEqual(await prices(), mirrored);
    const marina = await sale.loadBranchMenu("marina");
    assert.deepEqual(marina.items.filter((i) => i.id === saleItemId).map((i) => i.priceMinor), [21_500]);
  });

  test("kalemin bağlanması kopyadaki şube fiyatını aynı işlemde aynalar (sonraki çekmeyi beklemez)", async () => {
    const { items } = await seed();
    // Sitede Marina'da 210 ₺ olan Çay (mnu-0003); panelde henüz bağsız
    const cay = item("mnu-0003", "Çay", { priceMinor: 20_000, priceMinorL: 0, branches: ["tuzla", "marina"] });
    await pull(listOf([...items, cay], [row("mnu-0003", "marina", 21_000, 0, PAST)]));
    assert.deepEqual(await prices(), [], "bağsız kalem aynalanmaz");
    const id = await add("Çay", "M", 200);
    afters.length = 0;
    const c0 = await counters();
    await bind(id, "mnu-0003", "M");
    const saleItemId = await itemOf(id);
    assert.deepEqual(await prices(), [[saleItemId, "marina", 21_000, 0, PAST, "site"]]);
    assert.ok((await counters()).marina > c0.marina);
    const marina = await sale.loadBranchMenu("marina");
    assert.deepEqual(marina.items.filter((i) => i.id === saleItemId).map((i) => i.priceMinor), [21_000]);
  });

  test("uygulanmayan (eski) liste sitenin kategorilerini yazmaz; sonraki uygulanan çekme farkı görür ve işaretler", async () => {
    const { items } = await seed();
    const c0 = await counters();
    // Panelin yazımı site saatini ileri aldı; arada okunmuş liste (kategorilerin sırası değişmiş) uygulanmaz
    await sync.patchMenuState({ lastSiteNow: new Date(clock + 60_000).toISOString() });
    const reordered = [CATS[1], CATS[0]];
    menuBody = { version: 1, now: new Date((clock += 1000)).toISOString(), items, categories: reordered, writes: { expect: true, branchPrice: true } };
    const r = await sync.syncSiteMenu("manual");
    assert.equal(r.status, "fresh");
    assert.deepEqual((await sync.readMenuSyncState()).siteCategories, CATS, "eski listenin kategorileri yazılmadı");
    assert.deepEqual(await counters(), c0);
    // Sonraki uygulanan çekme: kategorilerin sırası değişti, iki kalemin şubeleri işaretlenir
    clock += 120_000;
    await pull(listOf(items, undefined, reordered));
    const c1 = await counters();
    assert.deepEqual([c1.tuzla > c0.tuzla, c1.marina > c0.marina], [true, true]);
    assert.deepEqual((await sync.readMenuSyncState()).siteCategories, reordered);
  });

  test("şube fiyatı yazımının yanıtı aynayı da yeniler (yalnız o kalemin o şubesi)", async () => {
    const { latte } = await seed();
    const c0 = await counters();
    await db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await sync.replaceBranchRows(tx, "mnu-0001", "marina", [row("mnu-0001", "marina", 20_500, 0, FUTURE)]);
    });
    assert.deepEqual(await prices(), [[latte, "marina", 20_500, 0, FUTURE, "site"]]);
    const c1 = await counters();
    assert.deepEqual([c1.tuzla, c1.marina > c0.marina], [c0.tuzla, true]);
  });

  test("yazımın yanıtı site saatini ilerletir: yazımdan önce alınmış liste yeni şube fiyatını ve yeni adı geri almaz", async () => {
    // Site saati panelinkine yakın (bir dakikadan ileri zaman sayılmaz: advanceSiteClock)
    clock = Date.now();
    const { latte, items } = await seed();
    await pull(listOf(items, [row("mnu-0001", "marina", 21_000, 0, PAST)]));
    // Liste şube fiyatı yazımından önce alındı (site saati yazımdan önce)
    const before = listOf(items, [row("mnu-0001", "marina", 21_000, 0, PAST)]);
    const createdAt = new Date((clock += 1000)).toISOString();
    await db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await sync.replaceBranchRows(tx, "mnu-0001", "marina", [row("mnu-0001", "marina", 21_000, 0, PAST), { ...row("mnu-0001", "marina", 22_000, 0, FUTURE), createdAt }]);
    });
    const written = [
      [latte, "marina", 21_000, 0, PAST, "site"],
      [latte, "marina", 22_000, 0, FUTURE, "site"],
    ];
    assert.deepEqual(await prices(), written);
    assert.equal((await sync.readMenuSyncState()).lastSiteNow, createdAt);
    const c0 = await counters();
    assert.equal(await pull(before), null, "eski liste uygulanmaz");
    assert.deepEqual(await prices(), written, "yeni satır aynada kalır");
    assert.equal((await sync.readBranchPrices()).rows.length, 2, "kopyada da");
    assert.deepEqual(await counters(), c0);
    // Yanıt okunamadı (panelin tahmini satırları): site saati ilerlemez
    await db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await sync.replaceBranchRows(tx, "mnu-0001", "marina", [{ ...row("mnu-0001", "marina", 22_500, 0, FUTURE), createdAt: new Date(clock + 3_600_000).toISOString() }], false);
    });
    assert.equal((await sync.readMenuSyncState()).lastSiteNow, createdAt);
    // Ad yazımı (src/server/site-menu/rename.ts): yanıttaki kalem kopyaya, site saati ve kalemin zamanı ilerler
    const oldNameList = listOf(items);
    const renamed = item("mnu-0001", "Caffè Latte", { branches: ["tuzla", "marina"], updatedAt: new Date(Date.parse(oldNameList.now) + 500).toISOString() });
    await db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await sync.replaceSnapshotItem(tx, renamed);
      await sync.advanceSiteClock(tx, renamed.updatedAt, renamed);
    });
    assert.equal((await rev(latte)).name, "Caffè Latte");
    assert.equal(await pull(oldNameList), null, "yazımdan önce alınmış liste uygulanmaz");
    // Listenin zamanı yazımdan sonra alınmış ama kalemi önce okunmuş (eski updatedAt): kalem eski sayılır, ad geri dönmez
    clock = Date.parse(renamed.updatedAt) + 1000;
    await pull(listOf(items, [row("mnu-0001", "marina", 21_000, 0, PAST), { ...row("mnu-0001", "marina", 22_000, 0, FUTURE), createdAt }]));
    assert.equal((await rev(latte)).name, "Caffè Latte");
  });

  test("sitenin adı, sitedeki kategori ve sıra, sitenin kategorileri, silinme: yalnız gerçek değişimde ilgili şubeler", async () => {
    const { latte, kek, items } = await seed();
    const before = await counters();
    const latteRev = (await rev(latte)).rev;
    // Değişmeyen çekim: hiçbir şey
    await pull(listOf(items));
    assert.deepEqual(await counters(), before);
    assert.equal(afters.length, 0);
    // Ad (sitede yeniden adlandırıldı): satış kalemine yazılır, rev ve iki şube
    const renamed = [item("mnu-0001", "Caffè Latte", { branches: ["tuzla", "marina"] }), items[1]];
    await pull(listOf(renamed));
    assert.deepEqual(await rev(latte), { rev: latteRev + 1, name: "Caffè Latte" });
    const c1 = await counters();
    assert.deepEqual([c1.tuzla > before.tuzla, c1.marina > before.marina, c1.kadikoy], [true, true, 0]);
    assert.deepEqual((await runCarrier()).marks, ['/api/panel/menu/mark {"branch":"marina"}', '/api/panel/menu/mark {"branch":"tuzla"}']);
    // Marina'ya özel kalemin sırası: yalnız Marina (Tuzla'nın satırı kapalı da olsa kalem Tuzla'nın listesinde değil)
    const kekRev = (await rev(kek)).rev;
    const tuzlaKek = await branchRev(kek, "tuzla");
    const sorted = [renamed[0], { ...renamed[1], sortOrder: 7 }];
    await pull(listOf(sorted));
    const c2 = await counters();
    assert.equal((await rev(kek)).rev, kekRev + 1, "sıra kalemin kendi alanı");
    assert.equal(c2.marina, c1.marina + 1);
    // Kek'in Tuzla satırı yoksa Tuzla oynamaz; satırı (kapalı) varsa kasa "kaldırıldı"yı okur ve o da işaretlenir
    assert.equal(c2.tuzla, tuzlaKek === null ? c1.tuzla : c1.tuzla + 1);
    // Sitenin kategorisinin adı: o kategorideki kalemlerin şubeleri, rev artmaz
    await pull(listOf(sorted, undefined, [CATS[0], { key: "tatli", label: "Tatlılar" }]));
    const c3 = await counters();
    assert.equal((await rev(kek)).rev, kekRev + 1, "kategori düzeyi: rev aynı");
    assert.equal(c3.marina, c2.marina + 1);
    // Kalemin sitedeki kategorisi değişti: rev ve şubeleri
    const moved = [{ ...sorted[0], categoryKey: "tatli", categoryLabel: "Tatlılar" }, sorted[1]];
    await pull(listOf(moved, undefined, [CATS[0], { key: "tatli", label: "Tatlılar" }]));
    assert.equal((await rev(latte)).rev, latteRev + 2);
    const c4 = await counters();
    assert.deepEqual([c4.tuzla > c3.tuzla, c4.marina > c3.marina], [true, true]);
    // Aynı liste yeniden: hiçbir şey
    afters.length = 0;
    await pull(listOf(moved, undefined, [CATS[0], { key: "tatli", label: "Tatlılar" }]));
    assert.deepEqual(await counters(), c4);
    assert.equal(afters.length, 0, "değişmeyen çekim taşıyıcı kurmaz");
    // Kaldırma: kalem sitede silindi (listede yok) → bağ kalkar, kalemin şubeleri kapanır ve işaretlenir
    afters.length = 0;
    await pull(listOf([moved[0]], undefined, [CATS[0], { key: "tatli", label: "Tatlılar" }]));
    const c5 = await counters();
    assert.equal(c5.marina > c4.marina, true);
    assert.equal(afters.length, 1, "taşıyıcı işlemden sonra bir kez");
  });
});
