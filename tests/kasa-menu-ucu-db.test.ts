// Kasanın menü ucu (docs/ASILPOS.md › Kasanın menü ucu; tasarım docs/planlar/kasa-menu-panelden.md §3, §5.1, P2), gerçek
// Postgres'te, uçların kendisiyle (route.GET):
// - imza: imzasız, yanlış anahtarla, başka ucun imzasıyla ve 5 dakikadan eski istek 401; hiçbir şey yazılmaz;
// - kip `site` (varsayılan): `items` ve `categories` boş, işaret "0.0"; koşullu istek 304;
// - 409 (sorgudaki şube anahtarın şubesi değil), 400 (bilinmeyen sorgu, bozuk `after`), 429 (şube başına dakikada 12);
// - kip değişince işaret oynar (yalnız o şubede); kip yazılmadan değiştiyse uç kendini onarır;
// - içerik: kalemler kimlik sırasıyla, sitenin kategorisi ve panelin kategorisi, KDV, hizmet, `onMenu`; maliyet yok;
// - fiyat anı: an geçince işaret (p) ve fiyat değişir, sayaç artmaz, uyarı düşmez; `nextPriceAt`;
// - kendini onarma: işaret oynamadan değişen içerik sayacı artırır ve uyarı düşürür;
// - işaret yazım yolları: fiyat (recordPriceChange), eşitleme (yalnız değişen kalem), silme; şube ayrımı;
// - kalemi değiştirmeyen eşitleme (reçete kaydı) uçtan uca: kalem yazılmaz, koşullu istek 304, uyarı yok;
// - var olan kaleme boy eklenince (M'nin yanına L) rev ve işaret artar; kategori adı ve silinmesi işareti oynatır;
// - bağlantı yanıtı: eski alanlar ve özet (`surum`) aynı, `menu` yalnız eklenir;
// - kasanın raporu (`uygulanan`, `kip`) yanıttan sonra yazılır; maliyet ucunda `id`.
//
// KASA_MENU_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_kasa_menu_<pid>) açar,
// sonunda siler.
// Çalıştırma: KASA_MENU_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/kasa-menu-ucu-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { PosMenuContent, PosMenuItem } from "../src/lib/menu/pos-menu";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.KASA_MENU_TEST_DATABASE_URL;
const DB_NAME = `lm_kasa_menu_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const KEY_M = "marina-kasasi-uydurma-anahtar-0123456789-abcdef";
const KEY_T = "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh";
const KEY_K = "kadikoy-kasasi-uydurma-anahtar-0123456789-abcde";
const KEY_X = "hicbir-kasanin-olmayan-uydurma-anahtar-0123456789";
const MENU = "https://ladmin.ornek.invalid/api/panel/pos/menu";
const BAGLANTI = "https://ladmin.ornek.invalid/api/panel/pos/baglanti";

type Body = Record<string, unknown> & { items?: PosMenuItem[]; categories?: PosMenuContent["categories"]; menu?: { isaret: string; kaynak: string } };

describe("kasanın menü ucu: veritabanında", { skip: !SERVER_URL && "KASA_MENU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let baglantiRoute: typeof import("../src/app/api/panel/pos/baglanti/route");
  let menu: typeof import("../src/server/asilpos/menu");
  let sale: typeof import("../src/server/menu/sale-items");
  let create: typeof import("../src/server/data/product-create");
  let record: typeof import("../src/server/prices/record");
  let categoryId = 0;
  /** Yanıttan sonraya bırakılan işler (`after`) */
  const afters: (() => unknown)[] = [];
  /** Uçların uyarı satırları (console.warn) */
  const warns: string[] = [];

  /** İmzalı (ya da `key: null` ile imzasız) GET; yanıttan sonra `after` işleri koşulur */
  const get = async (
    route: { GET: (r: NextRequest) => Promise<Response> },
    base: string,
    key: string | null,
    query: Record<string, string> = {},
    o: { etag?: string; signUrl?: string; signedAt?: number } = {},
  ) => {
    const u = new URL(base);
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    const headers: Record<string, string> = key ? signedHeaders(key, "GET", o.signUrl ? new URL(o.signUrl) : u, "", o.signedAt ?? Date.now()) : {};
    if (o.etag) headers["if-none-match"] = o.etag;
    const saved = { info: console.info, warn: console.warn, error: console.error };
    console.info = () => {};
    console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
    let res: Response;
    try {
      res = await route.GET(new Request(u.href, { headers }) as unknown as NextRequest);
    } finally {
      Object.assign(console, saved);
    }
    const text = await res.text();
    const pending = afters.splice(0);
    for (const fn of pending) await fn();
    return {
      status: res.status,
      etag: res.headers.get("etag"),
      cache: res.headers.get("cache-control"),
      retryAfter: res.headers.get("retry-after"),
      text,
      body: (text ? JSON.parse(text) : null) as Body | null,
      afters: pending.length,
    };
  };
  const askMenu = (key: string | null, query: Record<string, string> = {}, o: Parameters<typeof get>[4] = {}) => get(menuRoute, MENU, key, query, o);
  const askBaglanti = (key: string | null, query: Record<string, string> = {}) => get(baglantiRoute, BAGLANTI, key, query);

  const state = async (key: string) => ((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value ?? null) as Record<string, unknown> | null;
  /** Şubenin yazım sayacı; satır yoksa 0 */
  const counter = async (branchId: string) => Number((await state(`pos_menu:${branchId}`))?.n ?? 0);
  const rev = async (saleItemId: number) => (await db.select({ rev: s.saleItems.rev }).from(s.saleItems).where(eq(s.saleItems.id, saleItemId)))[0].rev;
  const itemOf = async (productId: number) => (await db.select({ id: s.products.saleItemId }).from(s.products).where(eq(s.products.id, productId)))[0].id!;
  const setKip = (branchId: string, kaynak: "site" | "karma" | "panel") => db.transaction((tx) => menu.writeMenuKaynagi(tx, branchId, kaynak, "test"));
  const add = (name: string, size: "M" | "L" | "Tek", price = 100) =>
    db.transaction(async (tx) => (await create.insertProduct(tx, { name, size, categoryId, price }, { changedBy: "Ali" })).id);
  const setLink = (id: number, siteMenuId: string | null, slot: "M" | "L" | null) =>
    db.transaction(async (tx) => {
      await tx.update(s.products).set({ siteMenuId, siteMenuSlot: slot }).where(eq(s.products.id, id));
      await sale.syncSaleItems(tx, [id]);
    });
  /** Bağlı Latte (M 200, L 220): iki site şubesinin (Tuzla, Marina) menüsünde */
  const latte = async () => {
    const m = await add("Latte", "M", 200);
    const l = await add("Latte", "L", 220);
    await setLink(m, "mnu-0001", "M");
    await setLink(l, "mnu-0001", "L");
    return { m, l, item: await itemOf(m) };
  };
  const setPrice = (productId: number, before: number, after_: number) =>
    db.transaction(async (tx) => {
      await tx.update(s.products).set({ price: after_ }).where(eq(s.products.id, productId));
      await record.recordPriceChange(tx, { productId, before, after: after_, source: "manual", changedBy: "Ali" }, new Date());
    });

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasa-menu-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET"]) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    // Site bağı olmayan üçüncü şube (satılan şube örneği): kasası AsilPOS
    await db.insert(s.branches).values({ id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 4, features: ["yemek_karti"] }).onConflictDoNothing();
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    baglantiRoute = await import("../src/app/api/panel/pos/baglanti/route");
    menu = await import("../src/server/asilpos/menu");
    sale = await import("../src/server/menu/sale-items");
    create = await import("../src/server/data/product-create");
    record = await import("../src/server/prices/record");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of [["marina", KEY_M], ["tuzla", KEY_T], ["kadikoy", KEY_K]] as const) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE products, sale_items, categories, product_prices, recipe_items, recipe_versions RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM integration_state WHERE key LIKE 'pos_menu%' OR key IN ('menu_site_items', 'menu_sync')`);
    await db.execute(sql`DELETE FROM branch_settings WHERE grp = 'pos.menu'`);
    const [c] = await db.insert(s.categories).values({ name: "Kahve", sortOrder: 5 }).returning({ id: s.categories.id });
    categoryId = c.id;
    menu.posMenuLimiter.reset();
    afters.length = 0;
    warns.length = 0;
  });

  test("imza: imzasız, yanlış anahtarlı, başka ucun imzasını taşıyan ve 5 dakikadan eski istek 401; hiçbir şey yazılmaz", async () => {
    const imzasiz = await askMenu(null, { sube: "marina" });
    assert.deepEqual([imzasiz.status, imzasiz.body, imzasiz.cache, imzasiz.etag], [401, { error: "unauthorized" }, "no-store", null]);
    assert.deepEqual([(await askMenu(KEY_X, { sube: "marina" })).status, (await askMenu(KEY_X)).body], [401, { error: "unauthorized" }], "hiçbir kasanın anahtarı değil");
    // İmza yolu kapsar: bağlantı ucunun imzası menü ucunda geçmez
    assert.equal((await askMenu(KEY_M, {}, { signUrl: BAGLANTI })).status, 401);
    // Sorgu imzaya girer: imzalanandan başka sorgu geçmez
    assert.equal((await askMenu(KEY_M, { sube: "marina" }, { signUrl: MENU })).status, 401);
    // ±5 dakika
    assert.equal((await askMenu(KEY_M, {}, { signedAt: Date.now() - 6 * 60_000 })).status, 401);
    assert.equal((await askMenu(KEY_M, {}, { signedAt: Date.now() + 6 * 60_000 })).status, 401);
    assert.equal(await state("pos_menu:marina"), null, "reddedilen istek durum yazmaz");
    assert.equal(await state("pos_menu_kasa:marina"), null);
    // Geçerli imza
    assert.equal((await askMenu(KEY_M)).status, 200);
  });

  test("kip site (varsayılan): kalem ve kategori gitmez, kasa yalnız kipi öğrenir; koşullu istek 304", async () => {
    // Şubenin kalemi olsa da (bağlı ürün site şubelerinin menüsündedir) `site` kipinde liste boş
    await latte();
    const r = await askMenu(KEY_M, { sube: "marina" });
    assert.equal(r.status, 200);
    assert.equal(r.cache, "no-store");
    const n = await counter("marina");
    assert.deepEqual(Object.keys(r.body!), ["version", "now", "sube", "kaynak", "isaret", "nextPriceAt", "complete", "imageBase", "categories", "items"]);
    const { now, ...rest } = r.body!;
    assert.ok(Math.abs(Date.parse(String(now)) - Date.now()) < 60_000, "now sunucunun saati");
    assert.deepEqual(rest, { version: 1, sube: "marina", kaynak: "site", isaret: `${n}.0`, nextPriceAt: null, complete: true, imageBase: "https://laffogato.net/", categories: [], items: [] });
    assert.equal(r.etag, `"${n}.0"`, "ETag işaretin kendisi");
    // Şube göndermeyen istek de anahtarın şubesine yanıtlanır
    assert.equal((await askMenu(KEY_M)).body!.sube, "marina");
    // Koşullu istek: işaret aynıysa gövdesiz 304, ETag yine gelir
    const same = await askMenu(KEY_M, {}, { etag: r.etag! });
    assert.deepEqual([same.status, same.text, same.etag, same.cache], [304, "", r.etag, "no-store"]);
    assert.equal((await askMenu(KEY_M, {}, { etag: `W/${r.etag}` })).status, 304, "zayıf ETag de tutar");
    assert.equal((await askMenu(KEY_M, {}, { etag: '"99.0"' })).status, 200, "başka işaret tutmaz");
    assert.deepEqual(warns, []);
    // Hiç yazım görmemiş şube: sayaç 0, işaret "0.0"
    const k = await askMenu(KEY_K);
    assert.deepEqual([k.status, k.body!.sube, k.body!.kaynak, k.body!.isaret, k.etag], [200, "kadikoy", "site", "0.0", '"0.0"']);
  });

  test("409 ve 400: sorgudaki şube anahtarın şubesi değilse wrong_branch; bilinmeyen sorgu ve bozuk after invalid", async () => {
    const wrong = await askMenu(KEY_M, { sube: "tuzla" });
    assert.deepEqual([wrong.status, wrong.body, wrong.cache], [409, { error: "wrong_branch", sube: "tuzla", expected: "marina" }, "no-store"]);
    assert.deepEqual([(await askMenu(KEY_T, { sube: "marina" })).status], [409]);
    const unknown = await askMenu(KEY_M, { sube: "marina", sayfa: "2" });
    assert.deepEqual([unknown.status, unknown.body], [400, { error: "invalid", field: "sayfa" }]);
    for (const bad of ["abc", "0", "-1", "1.5", "99999999999"]) {
      const r = await askMenu(KEY_M, { after: bad });
      assert.deepEqual([r.status, r.body], [400, { error: "invalid", field: "after" }], bad);
    }
    assert.equal((await askMenu(KEY_M, { after: "12" })).status, 200);
    assert.equal(await state("pos_menu_kasa:marina"), null);
  });

  test("429: şube başına dakikada 12 istek; Retry-After; imzasız istek hakkı tüketmez, öbür şube etkilenmez", async () => {
    for (let i = 0; i < 15; i++) assert.equal((await askMenu(null)).status, 401);
    for (let i = 0; i < 12; i++) assert.equal((await askMenu(KEY_M)).status, 200, `${i + 1}. istek`);
    const r = await askMenu(KEY_M);
    assert.deepEqual([r.status, r.body, r.retryAfter, r.cache, r.etag], [429, { error: "rate_limited" }, "60", "no-store", null]);
    assert.equal((await askMenu(KEY_M, {}, { etag: '"0.0"' })).status, 429, "koşullu istek de sayılır");
    assert.equal((await askMenu(KEY_T)).status, 200, "öbür şubenin hakkı ayrı");
  });

  test("kip değişince işaret oynar (yalnız o şubede); kip yazılmadan değiştiyse uç kendini onarır", async () => {
    const first = await askMenu(KEY_M);
    assert.deepEqual([first.body!.kaynak, first.body!.isaret], ["site", "0.0"]);
    assert.deepEqual(await setKip("marina", "karma"), { changed: true });
    assert.equal(await counter("marina"), 1);
    assert.equal(await counter("tuzla"), 0, "öbür şubenin işareti oynamaz");
    const karma = await askMenu(KEY_M, {}, { etag: first.etag! });
    assert.deepEqual([karma.status, karma.body!.kaynak, karma.body!.isaret, karma.etag], [200, "karma", "1.0", '"1.0"']);
    assert.deepEqual([(await askMenu(KEY_T)).body!.kaynak, (await askMenu(KEY_T)).body!.isaret], ["site", "0.0"]);
    // Aynı kip yeniden yazılırsa hiçbir şey oynamaz
    assert.deepEqual(await setKip("marina", "karma"), { changed: false });
    assert.equal(await counter("marina"), 1);
    assert.equal((await askMenu(KEY_M, {}, { etag: karma.etag! })).status, 304);
    // Bağlantı yanıtı aynı işareti ve kipi söyler
    assert.deepEqual((await askBaglanti(KEY_M, { sube: "marina" })).body!.menu, { isaret: "1.0", kaynak: "karma" });
    assert.deepEqual((await askBaglanti(KEY_T, { sube: "tuzla" })).body!.menu, { isaret: "0.0", kaynak: "site" });
    assert.deepEqual(warns, []);
    // Kip işaret oynatılmadan değişirse (yazım yolu touchBranchMenu'yü unutursa): uç sayacı kendisi artırır, uyarı düşer
    await db.execute(sql`UPDATE branch_settings SET value = '{"kaynak":"panel"}'::jsonb WHERE branch_id = 'marina' AND grp = 'pos.menu'`);
    const panel = await askMenu(KEY_M, {}, { etag: karma.etag! });
    assert.deepEqual([panel.status, panel.body!.kaynak, panel.body!.isaret], [200, "panel", "2.0"]);
    assert.equal(warns.length, 1);
    assert.match(warns[0], /^\[asilpos menu\] sube=marina içerik işaret oynamadan değişmiş: sayaç 1 → 2/);
    // Site kipine dönüş: liste yine boş
    await setKip("marina", "site");
    const back = await askMenu(KEY_M);
    assert.deepEqual([back.body!.kaynak, back.body!.isaret, back.body!.items], ["site", "3.0", []]);
  });

  test("içerik: kalemler kimlik sırasıyla; sitenin ve panelin kategorisi, KDV, hizmet, onMenu; maliyet ve reçete yok; şubeler ayrı", async () => {
    const { item } = await latte();
    // Bağsız kalem: hiçbir şubede değil; Marina'ya üye yapılır (P3'ün ekranı yapacak), hizmet ve KDV %20
    const karaoke = await itemOf(await add("Karaoke saati", "Tek", 450));
    const cay = await itemOf(await add("Çay", "Tek", 50));
    await db.execute(sql`UPDATE sale_items SET is_service = true, kdv_rate = 20 WHERE id = ${karaoke}`);
    await db.transaction(async (tx) => {
      await tx.insert(s.saleItemBranches).values({ saleItemId: karaoke, branchId: "marina", onMenu: true, customerMenu: false, sortOrder: 5 });
      await sale.touchBranchMenu(tx, ["marina"]);
    });
    // Sitenin son listesinin kopyası: kalemin kategorisi ve sırası; sitenin kategorileri menü sırasıyla
    await db.execute(sql`INSERT INTO integration_state (key, value) VALUES
      ('menu_site_items', ${JSON.stringify({ items: [{ id: "mnu-0001", name: "Caffè Latte", categoryKey: "espresso", categoryLabel: "Espresso", sortOrder: 40 }] })}::jsonb),
      ('menu_sync', ${JSON.stringify({ siteCategories: [{ key: "sicak", label: "Sıcak" }, { key: "espresso", label: "Espresso Bar" }] })}::jsonb)`);
    await setKip("marina", "karma");
    const r = await askMenu(KEY_M);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body!.categories, [
      { key: "espresso", name: "Espresso Bar", sort: 2, siteKey: "espresso" },
      { key: `pc-${categoryId}`, name: "Kahve", sort: 5 },
    ]);
    const items = r.body!.items!;
    for (const i of items) assert.ok(Number.isFinite(Date.parse(String(i.updatedAt))), "updatedAt bir an");
    assert.deepEqual(
      items.map((i) => Object.fromEntries(Object.entries(i).filter(([k]) => k !== "updatedAt"))),
      [
        { id: String(item), rev: await rev(item), name: "Latte", category: "espresso", kdv: 10, priceMinor: 20000, priceMinorL: 22000, onMenu: true, sort: 40, image: null, siteMenuId: "mnu-0001" },
        { id: String(karaoke), rev: await rev(karaoke), name: "Karaoke saati", category: `pc-${categoryId}`, kdv: 20, priceMinor: 45000, priceMinorL: 0, onMenu: true, sort: 5, image: null, siteMenuId: null, service: true },
      ],
    );
    assert.ok(!items.some((i) => i.id === String(cay)), "şubeye üye olmayan kalem gitmez");
    // Maliyet, reçete, kâr, Tükendi ve kasanın kendi alanları yok
    assert.doesNotMatch(r.text, /cost|recipe|margin|profit|soldOut|isActive|station/i);
    assert.equal(r.body!.complete, true);
    assert.ok(!("nextAfter" in r.body!));
    // Şubenin menüsünden kaldırılan kalem listede kalır, onMenu false (kasa "kaldırıldı"yı satırdan okur)
    await db.transaction(async (tx) => {
      await tx.update(s.saleItemBranches).set({ onMenu: false }).where(eq(s.saleItemBranches.saleItemId, karaoke));
      await sale.touchBranchMenu(tx, ["marina"]);
    });
    const kaldirildi = await askMenu(KEY_M, {}, { etag: r.etag! });
    assert.deepEqual(kaldirildi.body!.items!.map((i) => [i.id, i.onMenu]), [[String(item), true], [String(karaoke), false]]);
    assert.deepEqual(warns, [], "işaretli yazım uyarı düşürmez");
    // Tuzla `karma`ya alınınca yalnız kendi kalemlerini görür (Karaoke Marina'nın)
    await setKip("tuzla", "karma");
    assert.deepEqual((await askMenu(KEY_T)).body!.items!.map((i) => i.id), [String(item)]);
    // Site bağı olmayan şube: kalemi yok
    await setKip("kadikoy", "panel");
    const k = await askMenu(KEY_K);
    assert.deepEqual([k.body!.kaynak, k.body!.items, k.body!.categories], ["panel", [], []]);
  });

  test("fiyat anı: an geçince işaretin p'si ve fiyat değişir, sayaç artmaz, uyarı düşmez; nextPriceAt sıradaki anı söyler", async () => {
    const { item } = await latte();
    await setKip("marina", "karma");
    await db.insert(s.saleItemBranchPrices).values([
      { saleItemId: item, branchId: "marina", priceMinor: 21000, priceMinorL: 23000, effectiveFrom: new Date("2026-11-20T02:00:00Z"), source: "site" },
      { saleItemId: item, branchId: "marina", priceMinor: 22500, priceMinorL: 0, effectiveFrom: new Date("2026-12-20T02:00:00Z"), source: "site" },
    ]);
    await db.transaction((tx) => sale.touchBranchMenu(tx, ["marina"]));
    const n = await counter("marina");
    const u = new URL(MENU);
    const at = async (now: Date, etag?: string) => {
      const h = signedHeaders(KEY_M, "GET", u, "", now.getTime());
      const saved = { info: console.info, warn: console.warn };
      console.info = () => {};
      console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
      try {
        return await menu.servePosMenu({ secret: KEY_M, branchId: "marina", url: u, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"], ifNoneMatch: etag ?? null, now });
      } finally {
        Object.assign(console, saved);
      }
    };
    const p1 = Date.parse("2026-11-20T02:00:00Z") / 1000;
    const p2 = Date.parse("2026-12-20T02:00:00Z") / 1000;
    const once = await at(new Date("2026-12-01T09:00:00Z"));
    assert.equal(once.status, 200);
    const b1 = once.body as Body;
    assert.deepEqual([b1.isaret, b1.nextPriceAt, once.headers.ETag], [`${n}.${p1}`, "2026-12-20T02:00:00.000Z", `"${n}.${p1}"`]);
    assert.deepEqual([b1.items![0].priceMinor, b1.items![0].priceMinorL], [21000, 23000]);
    assert.equal((await at(new Date("2026-12-01T09:05:00Z"), once.headers.ETag)).status, 304, "an gelmeden işaret aynı");
    // An geçti: yazım olmadan işaret değişir (kasa koşullu isteğinde yeni listeyi alır)
    const sonra = await at(new Date("2026-12-20T02:00:01Z"), once.headers.ETag);
    assert.equal(sonra.status, 200);
    const b2 = sonra.body as Body;
    assert.deepEqual([b2.isaret, b2.nextPriceAt], [`${n}.${p2}`, null]);
    assert.deepEqual([b2.items![0].priceMinor, b2.items![0].priceMinorL], [22500, 22000], "L 0: taban L");
    assert.equal(await counter("marina"), n, "fiyat anı sayacı artırmaz");
    assert.deepEqual(warns, [], "fiyat anı kaçan yazım sayılmaz");
    assert.equal((await at(new Date("2026-12-20T02:05:00Z"), sonra.headers.ETag)).status, 304);
    // Tuzla'nın şube fiyatı yok: p 0, sıradaki an yok
    await setKip("tuzla", "karma");
    const t = (await askMenu(KEY_T)).body!;
    assert.deepEqual([String(t.isaret).split(".")[1], t.nextPriceAt, t.items![0].priceMinor], ["0", null, 20000]);
  });

  test("kendini onarma: işaret oynamadan değişen içerik sayacı artırır ve uyarı düşer; işaretli yazım uyarısızdır", async () => {
    const { m, item } = await latte();
    await setKip("marina", "karma");
    const ilk = await askMenu(KEY_M);
    const n = await counter("marina");
    assert.equal(ilk.body!.isaret, `${n}.0`);
    assert.equal(typeof (await state("pos_menu:marina"))!.digest, "string", "200 yanıtı içeriğin özetini saklar");
    assert.equal((await askMenu(KEY_M, {}, { etag: ilk.etag! })).status, 304);
    // Bir yazım yolu işareti unuttu: ad doğrudan değişti
    await db.execute(sql`UPDATE sale_items SET name = 'Latte Yeni' WHERE id = ${item}`);
    const onarim = await askMenu(KEY_M, {}, { etag: ilk.etag! });
    assert.deepEqual([onarim.status, onarim.body!.isaret, onarim.body!.items![0].name], [200, `${n + 1}.0`, "Latte Yeni"]);
    assert.equal(await counter("marina"), n + 1);
    assert.equal(warns.length, 1);
    assert.match(warns[0], new RegExp(`sayaç ${n} → ${n + 1}`));
    assert.equal((await askMenu(KEY_M, {}, { etag: onarim.etag! })).status, 304, "onarımdan sonra işaret durur");
    assert.equal(await counter("marina"), n + 1);
    // İşaretli yazım (fiyat): sayaç yazımla artar, uç uyarı düşürmez
    warns.length = 0;
    await setPrice(m, 200, 215);
    assert.equal(await counter("marina"), n + 2);
    assert.equal((await state("pos_menu:marina"))!.digest ?? null, null, "yazım saklanan özeti boşaltır");
    const fiyat = await askMenu(KEY_M, {}, { etag: onarim.etag! });
    assert.deepEqual([fiyat.status, fiyat.body!.isaret, fiyat.body!.items![0].priceMinor], [200, `${n + 2}.0`, 21500]);
    assert.deepEqual(warns, []);
  });

  test("işaret yazım yolları: fiyat, kalemi değiştiren eşitleme ve silme şubelerin sayacını ve rev'i artırır; değiştirmeyen yazım artırmaz", async () => {
    const { m, l, item } = await latte();
    const cay = await add("Çay", "Tek", 50);
    const cayItem = await itemOf(cay);
    assert.equal(await rev(cayItem), 1, "yeni kalem rev 1 ile doğar");
    const snap = async () => ({ marina: await counter("marina"), tuzla: await counter("tuzla"), kadikoy: await counter("kadikoy"), rev: await rev(item) });
    let prev = await snap();
    assert.ok(prev.marina > 0 && prev.tuzla > 0, "bağlanan kalem site şubelerinin işaretini oynatır");
    assert.equal(prev.kadikoy, 0, "üyesi olmadığı şubenin işareti oynamaz");
    const moved = async (label: string, by: number) => {
      const cur = await snap();
      assert.deepEqual([cur.marina - prev.marina, cur.tuzla - prev.tuzla, cur.kadikoy - prev.kadikoy, cur.rev - prev.rev], [by, by, 0, by], label);
      prev = cur;
    };
    // Satış fiyatı (her yazım yolu recordPriceChange'ten geçer; tests/fiyatlar.test.ts)
    await setPrice(m, 200, 210);
    await moved("fiyat değişti", 1);
    await setPrice(m, 210, 210.004);
    await moved("kuruşu aynı fiyat", 0);
    // Reçete kaydı gibi kalemi değiştirmeyen eşitleme
    await db.transaction((tx) => sale.syncSaleItems(tx, [m, l]));
    await moved("değişmeyen eşitleme", 0);
    // Kategori değişti (kalemin kategorisi ana satırınki)
    const [c2] = await db.insert(s.categories).values({ name: "Soğuk", sortOrder: 6 }).returning({ id: s.categories.id });
    await db.transaction(async (tx) => {
      await tx.update(s.products).set({ categoryId: c2.id }).where(eq(s.products.id, m));
      await sale.syncSaleItems(tx, [m]);
    });
    await moved("kategori değişti", 1);
    // Bağsız, şubesiz kalemin fiyatı: rev artar, hiçbir şubenin işareti oynamaz
    await setPrice(cay, 50, 55);
    assert.equal(await rev(cayItem), 2);
    await moved("şubesiz kalem", 0);
    // Silme (deleteProduct'ın işlemi): L gitti, kalem tek boy kaldı
    await db.transaction(async (tx) => {
      await tx.delete(s.products).where(eq(s.products.id, l));
      await sale.retireEmptySaleItems(tx, [item]);
      await sale.touchSaleItems(tx, [item]);
    });
    await moved("L silindi", 1);
    // Bağ kalktı: kalem site bağını yitirir
    await setLink(m, null, null);
    await moved("bağ kalktı", 1);
    assert.equal((await state("pos_menu:marina"))!.digest ?? null, null);
  });

  test("kalemi değiştirmeyen eşitleme (reçete kaydı): kalem yazılmaz, koşullu istek 304 kalır, kaçan yazım uyarısı düşmez", async () => {
    const { m, l, item } = await latte();
    await setKip("marina", "karma");
    const ilk = await askMenu(KEY_M);
    assert.equal(ilk.status, 200);
    assert.equal((await askMenu(KEY_M, {}, { etag: ilk.etag! })).status, 304);
    const row = async () => (await db.select({ rev: s.saleItems.rev, updatedAt: s.saleItems.updatedAt, name: s.saleItems.name, categoryId: s.saleItems.categoryId }).from(s.saleItems).where(eq(s.saleItems.id, item)))[0];
    const once = await row();
    const n = await counter("marina");
    // saveRecipe her kayıtta eşitler (ad, boy, kategori aynı kalsa da); saat ilerlemiş olsun
    const sonra = new Date(Date.now() + 60_000);
    await db.transaction((tx) => sale.syncSaleItems(tx, [m, l], { by: "Ali", now: sonra }));
    await db.transaction((tx) => sale.syncSaleItems(tx, [l], { by: "Ali", now: sonra }));
    assert.deepEqual(await row(), once, "kalemin hiçbir sütunu (updated_at dahil) yazılmadı");
    assert.equal(await counter("marina"), n);
    const kosullu = await askMenu(KEY_M, {}, { etag: ilk.etag! });
    assert.deepEqual([kosullu.status, kosullu.etag], [304, ilk.etag], "içerik aynı: kasa yeniden çekmez");
    assert.equal(await counter("marina"), n, "uç sayacı kendisi artırmadı");
    assert.deepEqual(warns, [], "yanlış 'kaçan yazım' uyarısı yok");
    const tam = await askMenu(KEY_M);
    assert.deepEqual([tam.body!.isaret, tam.body!.items], [ilk.body!.isaret, ilk.body!.items], "updatedAt dahil bayt bayt aynı liste");
    // Gerçek değişiklik (kategori) yine yazılır, işareti ve rev'i oynatır; uç uyarısız yeni listeyi verir
    const [c2] = await db.insert(s.categories).values({ name: "Soğuk", sortOrder: 6 }).returning({ id: s.categories.id });
    await db.transaction(async (tx) => {
      await tx.update(s.products).set({ categoryId: c2.id }).where(eq(s.products.id, m));
      await sale.syncSaleItems(tx, [m], { now: sonra });
    });
    const degisti = await row();
    assert.deepEqual([degisti.rev, degisti.categoryId, degisti.updatedAt.getTime()], [once.rev + 1, c2.id, sonra.getTime()]);
    assert.equal(await counter("marina"), n + 1);
    const yeni = await askMenu(KEY_M, {}, { etag: ilk.etag! });
    assert.deepEqual([yeni.status, yeni.body!.isaret, yeni.body!.items![0].rev], [200, `${n + 1}.0`, once.rev + 1]);
    assert.deepEqual(warns, []);
  });

  test("var olan kaleme boy eklenir (M'nin yanına L): rev ve şubenin işareti artar; aynı eşitlemede açılan kalemin rev'i 1 kalır", async () => {
    // Bağsız Mocha M, Marina'ya üye (P3'ün ekranı yapacak)
    const m = await add("Mocha", "M", 210);
    const item = await itemOf(m);
    await db.transaction(async (tx) => {
      await tx.insert(s.saleItemBranches).values({ saleItemId: item, branchId: "marina", onMenu: true, customerMenu: false });
      await sale.touchBranchMenu(tx, ["marina"]);
    });
    await setKip("marina", "karma");
    const ilk = await askMenu(KEY_M);
    assert.deepEqual(ilk.body!.items!.map((i) => [i.id, i.rev, i.priceMinor, i.priceMinorL]), [[String(item), 1, 21000, 0]]);
    const n = await counter("marina");
    // L eklenir: satır var olan kaleme taşınır. Kasaya giden alan (priceMinorL) değişti: rev de artmalı (kasanın
    // bildirimi gördüğü rev'le çakışma denetler, tasarım §4.4)
    const l = await add("Mocha", "L", 230);
    assert.equal(await itemOf(l), item, "L aynı kalemde");
    assert.equal(await rev(item), 2, "var olan kalem 'yeni açıldı' sayılmaz");
    assert.equal(await counter("marina"), n + 1);
    assert.equal(await counter("tuzla"), 0, "üyesi olmadığı şube oynamaz");
    const sonra = await askMenu(KEY_M, {}, { etag: ilk.etag! });
    assert.deepEqual([sonra.status, sonra.body!.isaret], [200, `${n + 1}.0`]);
    assert.deepEqual(sonra.body!.items!.map((i) => [i.id, i.rev, i.priceMinor, i.priceMinorL]), [[String(item), 2, 21000, 23000]]);
    assert.deepEqual(warns, []);
    // İkinci yuvanın bağlanması da var olan kaleme taşımadır: bağlı Latte'nin L'si bağlanınca kalemin rev'i artar
    const lm = await add("Latte", "M", 200);
    const ll = await add("Latte", "L", 220);
    await setLink(lm, "mnu-0001", "M");
    const bagli = await itemOf(lm);
    const once = await rev(bagli);
    await setLink(ll, "mnu-0001", "L");
    assert.equal(await itemOf(ll), bagli);
    assert.equal(await rev(bagli), once + 1);
    // Tek eşitlemede iki satırla açılan kalem yenidir: ikinci satır ona taşınsa da rev 1 kalır
    const cm = await add("Chai", "M", 150);
    const cl = await add("Chai", "L", 170);
    const yeni = await db.transaction(async (tx) => {
      await tx.update(s.products).set({ saleItemId: null }).where(inArray(s.products.id, [cm, cl]));
      await sale.syncSaleItems(tx, [cm, cl]);
      return (await tx.select({ id: s.products.saleItemId }).from(s.products).where(inArray(s.products.id, [cm, cl]))).map((r) => r.id!);
    });
    assert.equal(yeni[0], yeni[1], "iki satır tek yeni kalemde");
    assert.equal(await rev(yeni[0]), 1);
  });

  test("kategori: adı değişince o kategorideki kalemlerin şubelerinin işareti oynar (rev değil); silinirken de", async () => {
    const { item } = await latte();
    // Bağsız kalem Kadıköy'e üye, başka kategoride
    const [etkinlik] = await db.insert(s.categories).values({ name: "Etkinlik", sortOrder: 9 }).returning({ id: s.categories.id });
    const karaoke = await itemOf(await db.transaction(async (tx) => (await create.insertProduct(tx, { name: "Karaoke saati", size: "Tek", categoryId: etkinlik.id, price: 450 }, { changedBy: "Ali" })).id));
    await db.transaction(async (tx) => {
      await tx.insert(s.saleItemBranches).values({ saleItemId: karaoke, branchId: "kadikoy", onMenu: true, customerMenu: false });
      await sale.touchBranchMenu(tx, ["kadikoy"]);
    });
    await setKip("marina", "karma");
    await setKip("kadikoy", "panel");
    const ilk = await askMenu(KEY_M);
    const ilkK = await askMenu(KEY_K);
    assert.deepEqual(ilk.body!.categories, [{ key: `pc-${categoryId}`, name: "Kahve", sort: 5 }]);
    assert.deepEqual(ilkK.body!.categories, [{ key: `pc-${etkinlik.id}`, name: "Etkinlik", sort: 9 }]);
    const snap = async () => ({ marina: await counter("marina"), tuzla: await counter("tuzla"), kadikoy: await counter("kadikoy"), rev: await rev(item), revK: await rev(karaoke) });
    const once = await snap();
    // saveCategories'in işlemi: ad değişti, işaret aynı işlemde
    await db.transaction(async (tx) => {
      await tx.update(s.categories).set({ name: "Sıcak kahve" }).where(eq(s.categories.id, categoryId));
      await sale.touchCategoryMenus(tx, [categoryId]);
    });
    assert.deepEqual(await snap(), { ...once, marina: once.marina + 1, tuzla: once.tuzla + 1 }, "yalnız o kategorideki kalemlerin şubeleri; rev aynı");
    // Kasa değişikliği 10 dakikalık bağlantı sorusundan öğrenir
    assert.deepEqual((await askBaglanti(KEY_M, { sube: "marina" })).body!.menu, { isaret: `${once.marina + 1}.0`, kaynak: "karma" });
    const sonra = await askMenu(KEY_M, {}, { etag: ilk.etag! });
    assert.deepEqual([sonra.status, sonra.body!.categories], [200, [{ key: `pc-${categoryId}`, name: "Sıcak kahve", sort: 5 }]]);
    assert.equal((await askMenu(KEY_K, {}, { etag: ilkK.etag! })).status, 304, "öbür kategorinin şubesi etkilenmez");
    assert.deepEqual(warns, [], "işaretli yazım: kaçan yazım uyarısı yok");
    // Hiç kalemi olmayan kategori ve boş liste hiçbir şubeyi oynatmaz
    const [bos] = await db.insert(s.categories).values({ name: "Boş", sortOrder: 10 }).returning({ id: s.categories.id });
    await db.transaction(async (tx) => {
      await sale.touchCategoryMenus(tx, [bos.id]);
      await sale.touchCategoryMenus(tx, []);
    });
    assert.deepEqual(await snap(), { ...once, marina: once.marina + 1, tuzla: once.tuzla + 1 });
    // deleteCategory'nin işlemi (emniyet): kalemin kategorisi ana satırınınkinden ayrışmışsa ve silinirse kalemde
    // boşalır, kasada "Diğer"e düşer; işaret silmeden önce aynı işlemde oynar
    await db.execute(sql`UPDATE products SET category_id = ${categoryId} WHERE sale_item_id = ${karaoke}`);
    const nK = await counter("kadikoy");
    await db.transaction(async (tx) => {
      await sale.touchCategoryMenus(tx, [etkinlik.id]);
      await tx.delete(s.categories).where(eq(s.categories.id, etkinlik.id));
    });
    assert.equal(await counter("kadikoy"), nK + 1);
    const silindi = await askMenu(KEY_K, {}, { etag: ilkK.etag! });
    assert.deepEqual([silindi.status, silindi.body!.categories, silindi.body!.items!.map((i) => i.category)], [200, [{ key: "pc-0", name: "Diğer", sort: 9999 }], ["pc-0"]]);
    assert.equal(await rev(karaoke), once.revK, "kategori kalemin rev'ini artırmaz");
    assert.deepEqual(warns, []);
  });

  test("sayfalama: 2.000 kalemi aşan liste complete false ve nextAfter ile gelir; after sürdürür", async () => {
    await setKip("marina", "karma");
    const items: PosMenuItem[] = Array.from({ length: 2001 }, (_, i) => ({
      id: String(i + 1), rev: 1, name: `Ürün ${i + 1}`, category: "pc-1", kdv: 10, priceMinor: 1000, priceMinorL: 0, onMenu: true, sort: 0, image: null, siteMenuId: null, updatedAt: null,
    }));
    const load = async (): Promise<PosMenuContent> => ({ categories: [{ key: "pc-1", name: "Kahve", sort: 1 }], items });
    const serve = async (query: string) => {
      const u = new URL(`${MENU}${query}`);
      const h = signedHeaders(KEY_M, "GET", u, "");
      const info = console.info;
      console.info = () => {};
      try {
        return await menu.servePosMenu({ secret: KEY_M, branchId: "marina", url: u, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"] }, { load });
      } finally {
        console.info = info;
      }
    };
    const ilk = (await serve("")).body as Body;
    assert.deepEqual([ilk.items!.length, ilk.complete, ilk.nextAfter], [2000, false, "2000"]);
    const son = (await serve("?after=2000")).body as Body;
    assert.deepEqual([son.items!.map((i) => i.id), son.complete, "nextAfter" in son, son.isaret], [["2001"], true, false, ilk.isaret]);
  });

  test("bağlantı yanıtı: eski alanlar ve özet (surum) aynı; menu yalnız eklenir, kip site iken 'site' der", async () => {
    const { dagitilanBaglantilar } = await import("../src/lib/asilpos/baglanti-dagitim");
    const env = { ASILPOS_CLOUD_URL: "https://uzaktan.ornek.invalid", ASILPOS_CLOUD_SECRET: "c".repeat(40), ASILPOS_SITE_URL: "https://site.ornek.invalid", ASILPOS_SITE_SECRET: "s".repeat(40) };
    Object.assign(process.env, env);
    try {
      const beklenen = dagitilanBaglantilar(env, { site: true });
      // Özet yalnız `baglanti` nesnesinin değerlerinden (kodun dışından, aynı hesap): menu alanı girmez
      assert.equal(beklenen.surum, createHash("sha256").update(JSON.stringify(beklenen.baglanti)).digest("hex").slice(0, 16));
      const eskiAlanlar = (b: Body) => [b.ok, b.surum, b.baglanti];
      const ilk = await askBaglanti(KEY_M, { sube: "marina", uygulanan: beklenen.surum });
      assert.equal(ilk.status, 200);
      assert.deepEqual(Object.keys(ilk.body!).sort(), ["baglanti", "menu", "ok", "ozellikler", "surum"], "ozellikler (Ş-E6) yalnız eklenir");
      assert.deepEqual(eskiAlanlar(ilk.body!), [true, beklenen.surum, beklenen.baglanti]);
      assert.deepEqual(ilk.body!.menu, { isaret: "0.0", kaynak: "site" }, "kip site: kasa için hiçbir şey değişmez");
      assert.deepEqual(Object.keys(ilk.body!.baglanti as object).sort(), Object.keys(beklenen.baglanti).sort(), "menu bağlantı değerlerine karışmaz");
      // Menü, fiyat anı ve kip değişse de eski alanlar ve özet bayt bayt aynı
      const { item } = await latte();
      await db.insert(s.saleItemBranchPrices).values({ saleItemId: item, branchId: "marina", priceMinor: 21000, priceMinorL: 0, effectiveFrom: new Date("2020-01-20T02:00:00Z"), source: "site" });
      await setKip("marina", "karma");
      const sonra = await askBaglanti(KEY_M, { sube: "marina", uygulanan: beklenen.surum });
      assert.equal(JSON.stringify(eskiAlanlar(sonra.body!)), JSON.stringify(eskiAlanlar(ilk.body!)));
      assert.deepEqual(sonra.body!.menu, { isaret: `${await counter("marina")}.${Date.parse("2020-01-20T02:00:00Z") / 1000}`, kaynak: "karma" });
      // Menü ucunun işareti bağlantı yanıtındakiyle aynı
      assert.equal((await askMenu(KEY_M)).body!.isaret, sonra.body!.menu!.isaret);
      // Site bağı olmayan şube: kendi özeti (site çifti yok), menu yine eklenir
      const sitesiz = dagitilanBaglantilar(env, { site: false });
      const k = await askBaglanti(KEY_K, { sube: "kadikoy" });
      assert.deepEqual([k.body!.ok, k.body!.surum, k.body!.baglanti, k.body!.menu], [true, sitesiz.surum, sitesiz.baglanti, { isaret: "0.0", kaynak: "site" }]);
      // İmzasız bağlantı sorusu yine 401
      assert.equal((await askBaglanti(null, { sube: "marina" })).status, 401);
    } finally {
      for (const k of Object.keys(env)) delete process.env[k];
    }
  });

  test("kasanın raporu: uygulanan ve kip yanıttan sonra şubenin satırına yazılır; bozuk değer yazılmaz, istek yine yanıtlanır", async () => {
    const yok = await askMenu(KEY_M);
    assert.equal(yok.afters, 0);
    const bozuk = await askMenu(KEY_M, { uygulanan: "abc", kip: "baska" });
    assert.deepEqual([bozuk.status, bozuk.afters], [200, 0]);
    assert.equal(await state("pos_menu_kasa:marina"), null);
    const r = await askMenu(KEY_M, { sube: "marina", uygulanan: "7.1796436000", kip: "karma" });
    assert.deepEqual([r.status, r.afters], [200, 1]);
    const kayit = (await state("pos_menu_kasa:marina"))!;
    assert.deepEqual([kayit.uygulanan, kayit.kip], ["7.1796436000", "karma"]);
    assert.ok(Number.isFinite(Date.parse(String(kayit.at))));
    assert.equal(await state("pos_menu_kasa:tuzla"), null, "rapor yalnız anahtarın şubesine");
    // 304 yanıtında da yazılır (kasa işareti zaten uygulamıştır)
    const kosullu = await askMenu(KEY_M, { uygulanan: "0.0" }, { etag: r.etag! });
    assert.deepEqual([kosullu.status, kosullu.afters], [304, 1]);
    assert.deepEqual([(await state("pos_menu_kasa:marina"))!.uygulanan, (await state("pos_menu_kasa:marina"))!.kip], ["0.0", null]);
  });

  test("maliyet ucu: bağlı ürünün satırına panelin kalem kimliği (id) eklenir; öbür alanlar ve sıra aynı", async () => {
    const { item } = await latte();
    await add("Çay", "Tek", 50);
    const products = await import("../src/server/asilpos/products");
    const items = await products.loadPosCostItems();
    assert.deepEqual(items, [
      { siteMenuId: "mnu-0001", slot: "L", name: "Latte", size: "L", costMinor: 0, active: true, id: String(item) },
      { siteMenuId: "mnu-0001", slot: "M", name: "Latte", size: "M", costMinor: 0, active: true, id: String(item) },
    ]);
    // Menü ucunun kalem kimliğiyle aynı
    await setKip("marina", "karma");
    assert.deepEqual((await askMenu(KEY_M)).body!.items!.map((i) => i.id), [String(item)]);
  });
});
