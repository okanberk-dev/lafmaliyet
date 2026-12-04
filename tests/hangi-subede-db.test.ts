// "Hangi şubede satılacak" (Ş-E4; tasarım docs/planlar/kasa-menu-panelden.md §2.4, §2.5, §5.1, P3), gerçek Postgres'te,
// eylemlerin ve kasanın menü ucunun kendisiyle:
// - "Tümü"de şube seçmeden yeni ürün reddedilir; seçilen şubelerin menüsüne girer; İşlem geçmişi şubesiyle;
// - Marina için eklenen bağsız ürün yalnız Marina'nın menü ucu yanıtında; işaret yalnız Marina'da oynar; Tuzla'nın yanıtı
//   ve ETag'i bayt bayt aynı;
// - iki şubeye üye kalemde şube fiyatı ve şube üyeliği yalnız değişen şubenin işaretini ve kasaya giden rev'ini oynatır;
//   şube fiyatı satırı panelin (`source = 'panel'`), satış fiyatı geçmişi (taban) değişmez; 0 fiyat reddedilir; iptal;
// - bağlı kalemde şube üyeliği ve panelin şube fiyatı reddedilir;
// - kip site ↔ karma yalnız yönetici; raporsuz panel ve sitesiz şubede karma reddedilir; İşlem geçmişi ve işaret;
// - liste kapsamı: geçişteki ürünlerin hiçbiri listeden kaybolmaz (Şubesiz her şubede; online kanal ve sitesiz şube
//   siteye bağlıları da gösterir);
// - site bağı kalkınca kalem Şubesiz olur (karma kasasına yeni panel ürünü olarak gitmez); bağlanınca panelin anı
//   gelmemiş şube fiyatı silinir, yürürlüktekiler bağlı kalemin fiyatına karışmaz;
// - alanı göndermeyen istemcide (Ürünü kopyala) var olan kaleme giren boy kalemin üyeliğini devralır;
// - bugünkü fiyatları şubeye sabitle: Marina'nın tabanı izleyen bağsız kalemi bugünkü fiyatıyla kendi satırını alır, kasaya
//   giden fiyat değişmez, Tuzla'nın fiyatı sonra değişince Marina değişmez; görülen fiyat farklıysa yazılmaz; Tuzla'da yok;
//   geri alma kalemi yeniden tabana bağlar (sabitlenmemiş gibi), ikinci kez geri alınmaz; şubenin menüsünden kaldırılmış
//   kalem sabitlenmez; arşivlenen kalem "Geri al"ı açık tutmaz;
// - kilit sırası: yeni ürün menü kilidini bekler; yeni ürün, reçete kaydı ve fiyat yazımı eşzamanlı: kilitlenme yok.
//
// SUBE_SECIMI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_sube_secimi_<pid>)
// açar, sonunda siler.
// Çalıştırma: SUBE_SECIMI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/hangi-subede-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { BOUND_BRANCHES_TEXT, inBranchList, NEW_PRODUCT_BRANCHES_REQUIRED, productListScope } from "../src/lib/menu/branches";
import { MENU_KAYNAGI_SITESIZ, type PosMenuItem } from "../src/lib/menu/pos-menu";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SUBE_SECIMI_TEST_DATABASE_URL;
const DB_NAME = `lm_sube_secimi_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const KEY_M = "marina-kasasi-uydurma-anahtar-0123456789-abcdef";
const KEY_T = "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh";
const KEY_K = "kadikoy-kasasi-uydurma-anahtar-0123456789-abcde";
const MENU = "https://panel.ornek.invalid/api/panel/pos/menu";

type Body = Record<string, unknown> & { items?: PosMenuItem[] };

describe("hangi şubede satılacak: veritabanında", { skip: !SERVER_URL && "SUBE_SECIMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let dbUrl = "";
  let db: DB;
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let menu: typeof import("../src/server/asilpos/menu");
  let sale: typeof import("../src/server/menu/sale-items");
  let create: typeof import("../src/server/data/product-create");
  let record: typeof import("../src/server/prices/record");
  let write: typeof import("../src/server/prices/write");
  let products: typeof import("../src/server/actions/products");
  let branchActions: typeof import("../src/server/actions/sale-item-branches");
  let kip: typeof import("../src/server/actions/menu-kaynagi");
  let priceActions: typeof import("../src/server/actions/prices");
  let withBranchScope: typeof import("../src/server/branch-scope").withBranchScope;
  let categoryId = 0;
  const me = { id: 0, name: "Deneme Yönetici", email: "yonetici@ornek.test", role: "admin" as string, branchId: null };
  const afters: (() => unknown)[] = [];
  const warns: string[] = [];

  /** İmzalı GET (koşullu olabilir); `now` alanı ayrıca döner, `text` onsuz (bayt karşılaştırması için) */
  const askMenu = async (key: string, etag?: string) => {
    const u = new URL(MENU);
    const headers: Record<string, string> = signedHeaders(key, "GET", u, "", Date.now());
    if (etag) headers["if-none-match"] = etag;
    const saved = { info: console.info, warn: console.warn };
    console.info = () => {};
    console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
    let res: Response;
    try {
      res = await menuRoute.GET(new Request(u.href, { headers }) as unknown as NextRequest);
    } finally {
      Object.assign(console, saved);
    }
    const text = await res.text();
    for (const fn of afters.splice(0)) await fn();
    return { status: res.status, etag: res.headers.get("etag"), text: text.replace(/"now":"[^"]*",/, ""), body: (text ? JSON.parse(text) : null) as Body | null };
  };
  const state = async (key: string) => ((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value ?? null) as Record<string, unknown> | null;
  const counter = async (branchId: string) => Number((await state(`pos_menu:${branchId}`))?.n ?? 0);
  const counters = async () => ({ tuzla: await counter("tuzla"), marina: await counter("marina"), kadikoy: await counter("kadikoy") });
  const itemOf = async (productId: number) => (await db.select({ id: s.products.saleItemId }).from(s.products).where(eq(s.products.id, productId)))[0].id!;
  const productId = async (name: string, size: "M" | "L" | "Tek") => (await db.select({ id: s.products.id }).from(s.products).where(and(eq(s.products.name, name), eq(s.products.size, size))))[0]?.id ?? null;
  const memberRows = async (saleItemId: number) =>
    (await db.select({ branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu, rev: s.saleItemBranches.rev }).from(s.saleItemBranches).where(eq(s.saleItemBranches.saleItemId, saleItemId))).sort((a, b) => a.branchId.localeCompare(b.branchId));
  const logs = async (action: string) => db.select({ detail: s.activityLog.detail, branchId: s.activityLog.branchId }).from(s.activityLog).where(eq(s.activityLog.action, action));
  const setKip = (branchId: string, kaynak: "site" | "karma" | "panel") => db.transaction((tx) => menu.writeMenuKaynagi(tx, branchId, kaynak, "test"));
  const newProduct = (input: { name: string; size: "M" | "L" | "Tek"; price: number; branches?: string[] | null }, scope = "hepsi") =>
    withBranchScope(scope, () => products.createProduct({ name: input.name, size: input.size, categoryId, price: input.price, copyFromId: null, ...(input.branches !== undefined ? { branches: input.branches } : {}) }));
  const add = (name: string, size: "M" | "L" | "Tek", price = 100) => db.transaction(async (tx) => (await create.insertProduct(tx, { name, size, categoryId, price }, { changedBy: "Ali" })).id);
  /** Bağlı Latte (M 200, L 220): iki site şubesinin (Tuzla, Marina) menüsünde */
  const latte = async () => {
    const m = await add("Latte", "M", 200);
    const l = await add("Latte", "L", 220);
    for (const [id, slot] of [[m, "M"], [l, "L"]] as const) {
      await db.transaction(async (tx) => {
        await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: slot }).where(eq(s.products.id, id));
        await sale.syncSaleItems(tx, [id]);
      });
    }
    return { m, l, item: await itemOf(m) };
  };
  const inMinute = (ms: number) => new Date(Date.now() + ms).toISOString();

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    dbUrl = url.href;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "sube-secimi-testi-icin-en-az-otuz-iki-karakterlik-anahtar", DB_POOL_MAX: "8" });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET", "KARAOKE_SYNC_SECRET"]) delete process.env[k];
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
    const { UserError } = await import("../src/server/user-error");
    const [a] = await db.insert(s.users).values({ email: me.email, name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    // Oturum taklidi: yönetici değilse eylem hiçbir şey yapmadan düşer (gerçek requireAdmin ana ekrana yönlendirir)
    const requireAdmin = async () => {
      if (me.role !== "admin") throw new UserError("Bu işlem yalnız yöneticinin");
      return me;
    };
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin, getCurrentUser: async () => me });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    // Site bağı olmayan üçüncü şube (satılan şube örneği): kasası AsilPOS
    await db.insert(s.branches).values({ id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 4, features: ["yemek_karti"] }).onConflictDoNothing();
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    menu = await import("../src/server/asilpos/menu");
    sale = await import("../src/server/menu/sale-items");
    create = await import("../src/server/data/product-create");
    record = await import("../src/server/prices/record");
    write = await import("../src/server/prices/write");
    products = await import("../src/server/actions/products");
    branchActions = await import("../src/server/actions/sale-item-branches");
    kip = await import("../src/server/actions/menu-kaynagi");
    priceActions = await import("../src/server/actions/prices");
    withBranchScope = (await import("../src/server/branch-scope")).withBranchScope;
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
    await db.execute(sql`TRUNCATE products, sale_items, categories, product_prices, recipe_items, recipe_versions, activity_log RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM integration_state WHERE key LIKE 'pos_menu%' OR key IN ('menu_site_items', 'menu_sync')`);
    await db.execute(sql`DELETE FROM branch_settings WHERE grp = 'pos.menu'`);
    const [c] = await db.insert(s.categories).values({ name: "Kahve", sortOrder: 5 }).returning({ id: s.categories.id });
    categoryId = c.id;
    menu.posMenuLimiter.reset();
    afters.length = 0;
    warns.length = 0;
    me.role = "admin";
  });

  test("Tümü'de şube seçmeden yeni ürün reddedilir; seçilen şubelerin menüsüne girer; İşlem geçmişi şubesiyle; eski istemci bugünkü gibi", async () => {
    const none = await newProduct({ name: "Fıstıklı Kurabiye", size: "Tek", price: 90, branches: [] });
    assert.deepEqual(none, { ok: false, error: NEW_PRODUCT_BRANCHES_REQUIRED });
    assert.equal(await productId("Fıstıklı Kurabiye", "Tek"), null, "ürün açılmadı");
    const bad = await newProduct({ name: "Fıstıklı Kurabiye", size: "Tek", price: 90, branches: ["online"] });
    assert.equal(bad.ok, false, "online kanal satış şubesi değil");
    const ok = await newProduct({ name: "Fıstıklı Kurabiye", size: "Tek", price: 90, branches: ["marina"] });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    const id = (await productId("Fıstıklı Kurabiye", "Tek"))!;
    assert.deepEqual(await memberRows(await itemOf(id)), [{ branchId: "marina", onMenu: true, customerMenu: false, rev: 0 }]);
    assert.deepEqual(await logs("Yeni ürün"), [{ detail: "Fıstıklı Kurabiye Tek · satıldığı şube: Marina", branchId: "marina" }]);
    // İki şube: kayıt işletme geneli, şubeler ayrıntıda
    await newProduct({ name: "Su", size: "Tek", price: 30, branches: ["tuzla", "marina"] });
    assert.deepEqual((await memberRows(await itemOf((await productId("Su", "Tek"))!))).map((r) => r.branchId), ["marina", "tuzla"]);
    assert.deepEqual((await logs("Yeni ürün")).find((l) => l.detail?.startsWith("Su "))?.branchId, null);
    // Alanı göndermeyen eski istemci: seçili şubeyle; Tümü'de şubesiz (reddedilmez)
    await newProduct({ name: "Çay", size: "Tek", price: 50 }, "tuzla");
    assert.deepEqual((await memberRows(await itemOf((await productId("Çay", "Tek"))!))).map((r) => r.branchId), ["tuzla"]);
    await newProduct({ name: "Ayran", size: "Tek", price: 40 }, "hepsi");
    assert.deepEqual(await memberRows(await itemOf((await productId("Ayran", "Tek"))!)), []);
  });

  test("Marina için eklenen bağsız ürün yalnız Marina'nın menü ucu yanıtında; işaret yalnız Marina'da; Tuzla'nın yanıtı ve ETag'i bayt bayt aynı", async () => {
    const { item } = await latte();
    await setKip("marina", "karma");
    await setKip("tuzla", "karma");
    const t0 = await askMenu(KEY_T);
    const m0 = await askMenu(KEY_M);
    assert.deepEqual([t0.status, m0.status], [200, 200]);
    const before = await counters();
    const r = await newProduct({ name: "Fıstıklı Kurabiye", size: "Tek", price: 90, branches: ["marina"] });
    assert.equal(r.ok, true, JSON.stringify(r));
    const newItem = await itemOf((await productId("Fıstıklı Kurabiye", "Tek"))!);
    assert.deepEqual(await counters(), { ...before, marina: before.marina + 1 }, "işaret yalnız Marina'da oynar");
    // Tuzla: koşullu istek 304, tam yanıt (sunucu saati `now` dışında) bayt bayt aynı, ETag aynı
    const t1 = await askMenu(KEY_T, t0.etag!);
    assert.deepEqual([t1.status, t1.etag], [304, t0.etag]);
    const t2 = await askMenu(KEY_T);
    assert.equal(t2.etag, t0.etag);
    assert.equal(t2.text, t0.text, "Tuzla'nın yanıtı bayt bayt aynı");
    // Marina: yeni kalem yanıtta, bağsız, panelin fiyatıyla
    const m1 = await askMenu(KEY_M, m0.etag!);
    assert.equal(m1.status, 200);
    assert.notEqual(m1.etag, m0.etag);
    assert.deepEqual(m1.body!.items!.map((i) => i.id), [String(item), String(newItem)]);
    const k = m1.body!.items!.find((i) => i.id === String(newItem))!;
    assert.deepEqual([k.name, k.priceMinor, k.priceMinorL, k.onMenu, k.siteMenuId, k.rev], ["Fıstıklı Kurabiye", 9000, 0, true, null, 1]);
    // Sitesiz şube etkilenmez
    await setKip("kadikoy", "panel");
    assert.deepEqual((await askMenu(KEY_K)).body!.items, []);
    assert.deepEqual(warns, [], "işaretli yazım: kaçan yazım uyarısı yok");
  });

  test("iki şubeye üye kalem: şube fiyatı ve üyelik yalnız değişen şubenin işaretini ve rev'ini oynatır; fiyat panelin satırı; 0 reddedilir; iptal", async () => {
    await newProduct({ name: "Mocha", size: "M", price: 200, branches: ["tuzla", "marina"] });
    await newProduct({ name: "Mocha", size: "L", price: 220, branches: ["tuzla", "marina"] });
    const m = (await productId("Mocha", "M"))!;
    const l = (await productId("Mocha", "L"))!;
    const item = await itemOf(m);
    assert.equal(await itemOf(l), item, "L aynı kalemde");
    await setKip("marina", "karma");
    await setKip("tuzla", "karma");
    const t0 = await askMenu(KEY_T);
    const m0 = await askMenu(KEY_M);
    const rev0 = m0.body!.items![0].rev;
    const pricesBefore = (await db.select().from(s.productPrices).where(inArray(s.productPrices.productId, [m, l]))).length;
    let c = await counters();
    // Marina'nın şube fiyatı (bir dakika önceden: hemen geçerli)
    const w = await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "marina", effectiveFrom: inMinute(-60_000), M: 210 });
    assert.equal(w.ok, true, JSON.stringify(w));
    assert.deepEqual(w.ok && w.data, { before: { M: 200, L: 220 }, after: { M: 210, L: 220 } });
    assert.deepEqual(await counters(), { ...c, marina: c.marina + 1 }, "yalnız Marina'nın işareti");
    c = await counters();
    const [row] = await db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, item));
    assert.deepEqual([row.branchId, row.priceMinor, row.priceMinorL, row.source, row.createdBy], ["marina", 21000, 0, "panel", me.name]);
    assert.equal((await db.select().from(s.productPrices).where(inArray(s.productPrices.productId, [m, l]))).length, pricesBefore, "taban fiyatın geçmişi değişmez");
    assert.deepEqual((await logs("Şube fiyatı")).map((x) => x.branchId), ["marina"]);
    assert.match((await logs("Şube fiyatı"))[0].detail ?? "", /^Marina · Mocha · .*\s200\s₺\s\/\s220\s₺\s→\s210\s₺\s\/\s220\s₺\s\(panel\)$/);
    assert.equal((await askMenu(KEY_T, t0.etag!)).status, 304, "Tuzla: koşullu istek 304");
    assert.equal((await askMenu(KEY_T)).text, t0.text, "Tuzla'nın yanıtı bayt bayt aynı");
    const m1 = await askMenu(KEY_M, m0.etag!);
    assert.deepEqual([m1.status, m1.body!.items![0].priceMinor, m1.body!.items![0].priceMinorL, m1.body!.items![0].rev], [200, 21000, 22000, rev0 + 1], "Marina'nın kasası yeni fiyatı ve artmış rev'i görür");
    // 0 ve eksi fiyat reddedilir; hiçbir şey yazılmaz
    for (const M of [0, -10]) assert.equal((await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "marina", effectiveFrom: inMinute(60_000), M })).ok, false, String(M));
    assert.deepEqual(await counters(), c);
    // Planlanan satır ve iptali: yalnız Marina; nextPriceAt yanıtta
    const at = new Date(Date.now() + 86_400_000);
    at.setUTCSeconds(0, 0);
    assert.equal((await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "marina", effectiveFrom: at.toISOString(), M: 230, L: 250 })).ok, true);
    assert.equal((await askMenu(KEY_M)).body!.nextPriceAt, at.toISOString());
    const cancel = await branchActions.cancelPanelBranchPriceRow({ saleItemId: item, branchId: "marina", effectiveFrom: at.toISOString() });
    assert.equal(cancel.ok, true, JSON.stringify(cancel));
    assert.equal((await db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, item))).length, 1);
    assert.deepEqual(await counters(), { ...c, marina: c.marina + 2 });
    assert.equal((await branchActions.cancelPanelBranchPriceRow({ saleItemId: item, branchId: "marina", effectiveFrom: row.effectiveFrom.toISOString() })).ok, false, "yürürlükteki satır iptal edilmez");
    // Bağsız kalemde Tuzla da kendi fiyatını alır (taban panelin fiyatıdır): yalnız Tuzla'nın işareti
    c = await counters();
    assert.equal((await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "tuzla", effectiveFrom: inMinute(-60_000), M: 195 })).ok, true);
    assert.deepEqual(await counters(), { ...c, tuzla: c.tuzla + 1 });
    // Şubenin menüsünden çıkarma: yalnız Marina; satır kalır (kasa "kaldırıldı"yı okur), Tuzla etkilenmez
    const t3 = await askMenu(KEY_T);
    c = await counters();
    const off = await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: false });
    assert.deepEqual(off, { ok: true, data: { changed: true, branch: "Marina", pinned: null } });
    assert.deepEqual(await counters(), { ...c, marina: c.marina + 1 });
    assert.deepEqual((await memberRows(item)).map((r) => [r.branchId, r.onMenu]), [["marina", false], ["tuzla", true]]);
    const m2 = (await askMenu(KEY_M)).body!.items![0];
    assert.equal(m2.onMenu, false);
    assert.equal((await askMenu(KEY_T)).text, t3.text);
    assert.deepEqual((await logs("Ürün şubenin menüsünden çıkarıldı")).map((x) => [x.detail, x.branchId]), [["Mocha · Marina", "marina"]]);
    // Aynı değer yeniden: hiçbir şey yazılmaz
    assert.deepEqual(await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: false }), { ok: true, data: { changed: false, branch: "Marina", pinned: null } });
    assert.deepEqual(await counters(), { ...c, marina: c.marina + 1 });
    // Sitesiz şubeye ekleme: o şubenin işareti
    assert.equal((await branchActions.setProductBranch({ productId: m, branchId: "kadikoy", onMenu: true })).ok, true);
    assert.equal(await counter("kadikoy"), c.kadikoy + 1);
    assert.deepEqual(warns, []);
  });

  test("bağlı kalemde şube üyeliği ve panelin şube fiyatı reddedilir; hiçbir şey yazılmaz", async () => {
    const { m, item } = await latte();
    const c = await counters();
    const members = await memberRows(item);
    assert.deepEqual(await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: false }), { ok: false, error: BOUND_BRANCHES_TEXT });
    assert.deepEqual(await branchActions.setProductBranch({ productId: m, branchId: "kadikoy", onMenu: true }), { ok: false, error: BOUND_BRANCHES_TEXT });
    assert.deepEqual(await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "marina", effectiveFrom: inMinute(60_000), M: 210 }), { ok: false, error: BOUND_BRANCHES_TEXT });
    assert.deepEqual(await memberRows(item), members);
    assert.deepEqual(await counters(), c);
    // Yönetici olmayan hiçbir şey yazamaz
    me.role = "staff";
    assert.equal((await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: true })).ok, false);
  });

  test("kip: site ↔ karma yalnız yönetici; panel ve sitesiz şubede karma reddedilir; İşlem geçmişi ve işaret; aynı kip hiçbir şey yazmaz", async () => {
    me.role = "staff";
    assert.equal((await kip.setMenuKaynagi({ branchId: "marina", kaynak: "karma" })).ok, false, "yalnız yönetici");
    assert.equal(await counter("marina"), 0);
    me.role = "admin";
    const r = await kip.setMenuKaynagi({ branchId: "marina", kaynak: "karma" });
    assert.deepEqual(r, { ok: true, data: { changed: true, kaynak: "karma" } });
    assert.deepEqual(await counters(), { tuzla: 0, marina: 1, kadikoy: 0 }, "yalnız o şubenin işareti");
    assert.deepEqual(await logs("Menünün kaynağı"), [{ detail: "Marina: laffogato.net (bugünkü gibi) → laffogato.net ve Asil yönetim paneli (geçiş dönemi)", branchId: "marina" }]);
    assert.equal((await askMenu(KEY_M)).body!.kaynak, "karma");
    assert.equal((await askMenu(KEY_T)).body!.kaynak, "site", "öbür şubenin kipi değişmez");
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "marina", kaynak: "karma" }), { ok: true, data: { changed: false, kaynak: "karma" } });
    assert.equal(await counter("marina"), 1);
    assert.equal((await logs("Menünün kaynağı")).length, 1);
    // panel kasanın raporu olmadan alınamaz (P6; ayrıntı tests/menu-gecis-raporu-db.test.ts); sitesiz şube karma alamaz
    const panelsiz = await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" });
    assert.equal(panelsiz.ok, false);
    assert.match(panelsiz.ok ? "" : panelsiz.error, /Kasanın karşılaştırma raporu yok/);
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "kadikoy", kaynak: "karma" }), { ok: false, error: MENU_KAYNAGI_SITESIZ });
    assert.equal((await askMenu(KEY_M)).body!.kaynak, "karma");
    assert.equal((await askMenu(KEY_K)).body!.kaynak, "site");
    assert.equal((await kip.setMenuKaynagi({ branchId: "online", kaynak: "karma" })).ok, false, "online kanalın kasası yok");
    // Geri dönüş site
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "marina", kaynak: "site" }), { ok: true, data: { changed: true, kaynak: "site" } });
    assert.equal(await counter("marina"), 2);
    assert.deepEqual(warns, []);
  });

  test("liste kapsamı: geçişteki ürünlerin hiçbiri kaybolmaz; şube seçiliyken öbür şubenin ürünü görünmez, Şubesiz her şubede", async () => {
    // Geçiş anı: bağlı ürün (geri doldurma iki site şubesine üye yapar) ve bağsız ürün (hiçbir şubeye üye değil)
    const { m, l } = await latte();
    const cay = await add("Çay", "Tek", 50);
    const existing = [m, l, cay];
    await newProduct({ name: "Fıstıklı Kurabiye", size: "Tek", price: 90, branches: ["marina"] });
    const marinaOnly = (await productId("Fıstıklı Kurabiye", "Tek"))!;
    const memberships = await sale.loadProductMemberships();
    const all = (await db.select({ id: s.products.id }).from(s.products)).map((r) => r.id).sort((a, b) => a - b);
    // Sayfanın kapsamı: şube kütüğünden (online kanal ve sitesiz Kadıköy dahil)
    const { listBranches } = await import("../src/server/branches");
    const { hasFeature } = await import("../src/lib/branch-features");
    const known = (await listBranches()).map((b) => ({ id: b.id, kind: b.kind, active: b.active, site: hasFeature(b, "site") }));
    assert.ok(known.some((b) => b.id === "online" && b.kind === "online"), "online kanal kütükte");
    const visible = (scope: string) => all.filter((id) => inBranchList(memberships.get(id) ?? { branches: [] }, productListScope(scope, known)));
    assert.deepEqual(visible("hepsi"), all);
    // Geçişteki hiçbir ürün hiçbir kapsamda kaybolmaz (bağlı ve bağsız; online kanal ve sitesiz şube dahil)
    for (const scope of ["tuzla", "marina", "kadikoy", "online"]) for (const id of existing) assert.ok(visible(scope).includes(id), `${scope}: geçişteki ürün kaybolmaz (${id})`);
    assert.deepEqual(visible("online"), all, "online kanal süzmez (kasası ve menüsü yok)");
    assert.ok(visible("marina").includes(marinaOnly));
    assert.ok(!visible("tuzla").includes(marinaOnly), "Marina'nın ürünü Tuzla'da görünmez");
    assert.ok(!visible("kadikoy").includes(marinaOnly), "Marina'nın ürünü sitesiz şubede de görünmez");
    assert.deepEqual(memberships.get(cay)?.branches, [], "Şubesiz");
  });

  test("site bağı kalkınca kalem Şubesiz olur: karma şubesinin menü ucunda yeni onMenu:true bağsız kalem çıkmaz; işaret ve rev", async () => {
    const { m, l, item } = await latte();
    await setKip("marina", "karma");
    const m0 = await askMenu(KEY_M);
    assert.deepEqual(m0.body!.items!.map((i) => [i.id, i.onMenu, i.siteMenuId]), [[String(item), true, "mnu-0001"]]);
    const c = await counters();
    // Kalem sitede silindi (sitenin çekmesi iki satırı birlikte çözer) ya da bağlantı kaldırıldı: kalem kimliği kalır
    await db.transaction(async (tx) => {
      await (await import("../src/server/site-menu/sync")).lockMenu(tx);
      await tx.update(s.products).set({ siteMenuId: null, siteMenuSlot: null }).where(inArray(s.products.id, [m, l]));
      await sale.syncSaleItems(tx, [m, l]);
    });
    assert.equal(await itemOf(m), item, "kalem kimliği korunur");
    assert.deepEqual(await memberRows(item), [
      { branchId: "marina", onMenu: false, customerMenu: false, rev: 0 },
      { branchId: "tuzla", onMenu: false, customerMenu: false, rev: 0 },
    ]);
    assert.deepEqual(await counters(), { ...c, tuzla: c.tuzla + 1, marina: c.marina + 1 }, "kalemin şubelerinin işareti");
    const m1 = await askMenu(KEY_M, m0.etag!);
    assert.equal(m1.status, 200);
    // Aynı kalem kaldırıldı olarak gelir (kasa siteden geleni kaldırır, panelden yenisini açmaz); başka kalem yok
    assert.deepEqual(m1.body!.items!.map((i) => [i.id, i.onMenu, i.siteMenuId]), [[String(item), false, null]]);
    assert.ok(m1.body!.items![0].rev > m0.body!.items![0].rev, "rev artar");
    // Ürünler listesinde Şubesiz (kaybolmaz); ürün kartından şubesi seçilince yeniden gider
    assert.deepEqual((await sale.loadProductMemberships()).get(m)?.branches.filter((b) => b.onMenu), []);
    assert.equal((await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: true })).ok, true);
    assert.deepEqual((await askMenu(KEY_M)).body!.items!.map((i) => [i.id, i.onMenu]), [[String(item), true]]);
    assert.deepEqual(warns, []);
  });

  test("bağı kaldır, sonra yeniden bağla: site şubelerinde on_menu ve customer_menu yeniden açık, ürün Şubesiz değil", async () => {
    const { m, l, item } = await latte();
    const siteBranches = [
      { branchId: "marina", onMenu: true, customerMenu: true, rev: 0 },
      { branchId: "tuzla", onMenu: true, customerMenu: true, rev: 0 },
    ];
    assert.deepEqual(await memberRows(item), siteBranches);
    const setLink = async (siteMenuId: string | null) => {
      await db.transaction(async (tx) => {
        await (await import("../src/server/site-menu/sync")).lockMenu(tx);
        for (const [id, slot] of [[m, "M"], [l, "L"]] as const) {
          await tx.update(s.products).set({ siteMenuId, siteMenuSlot: siteMenuId ? slot : null }).where(eq(s.products.id, id));
        }
        await sale.syncSaleItems(tx, [m, l]);
      });
    };
    await setLink(null);
    assert.deepEqual(await memberRows(item), siteBranches.map((b) => ({ ...b, onMenu: false, customerMenu: false })), "bağ kalkınca kapanır");
    assert.deepEqual((await sale.loadProductMemberships()).get(m)?.branches.filter((b) => b.onMenu), [], "Şubesiz");
    const c = await counters();
    await setLink("mnu-0001");
    assert.equal(await itemOf(m), item, "kalem kimliği korunur");
    assert.deepEqual(await memberRows(item), siteBranches, "yeniden bağlanınca site şubeleri yeniden açık");
    assert.deepEqual((await sale.loadProductMemberships()).get(m)?.branches.filter((b) => b.onMenu).map((b) => b.branchId).sort(), ["marina", "tuzla"], "ürün Şubesiz değil");
    assert.deepEqual(await counters(), { ...c, tuzla: c.tuzla + 1, marina: c.marina + 1 }, "açılan şubelerin işareti ilerler");
    assert.deepEqual(warns, []);
  });

  test("bağsız kalem siteye bağlanınca: panelin anı gelmemiş şube fiyatı silinir; yürürlükteki satır bağlı kalemin fiyatına karışmaz", async () => {
    await newProduct({ name: "Kurabiye", size: "Tek", price: 90, branches: ["marina"] });
    const id = (await productId("Kurabiye", "Tek"))!;
    const item = await itemOf(id);
    assert.equal((await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "marina", effectiveFrom: inMinute(-60_000), M: 95 })).ok, true);
    const ahead = new Date(Date.now() + 86_400_000);
    ahead.setUTCSeconds(0, 0);
    assert.equal((await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "marina", effectiveFrom: ahead.toISOString(), M: 99 })).ok, true);
    const before = (await sale.loadBranchMenu("marina")).items[0];
    assert.equal(before.priceMinor, 9500, "bağsızken panelin satırı");
    // Kip site: karma engeli yok, bağlanır (tek satır: kalem bağı alır)
    await db.transaction(async (tx) => {
      await (await import("../src/server/site-menu/sync")).lockMenu(tx);
      await tx.update(s.products).set({ siteMenuId: "mnu-0300", siteMenuSlot: "M" }).where(eq(s.products.id, id));
      await sale.syncSaleItems(tx, [id]);
    });
    assert.equal(await itemOf(id), item);
    const rows = await db.select({ effectiveFrom: s.saleItemBranchPrices.effectiveFrom, source: s.saleItemBranchPrices.source }).from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, item));
    assert.deepEqual(rows.map((r) => [r.source, r.effectiveFrom.getTime() > Date.now()]), [["panel", false]], "anı gelmemiş satır silindi, yürürlükteki geçmiş olarak kaldı");
    const after = (await sale.loadBranchMenu("marina")).items.find((i) => i.id === item)!;
    assert.deepEqual([after.priceMinor, after.priceFrom], [9000, null], "bağlı kalemde panelin satırı okunmaz (sitenin şube fiyatı ya da taban)");
    assert.equal((await menu.readMenuDurumu(db, "marina")).nextPriceAt, null, "sıradaki an kalmadı");
  });

  test("alanı göndermeyen istemci (Ürünü kopyala): var olan kaleme giren boy kalemin üyeliğini devralır, şube eklemez", async () => {
    await newProduct({ name: "Latte", size: "M", price: 200, branches: ["tuzla"] });
    const m = (await productId("Latte", "M"))!;
    const item = await itemOf(m);
    const c = await counters();
    // Kopyalama penceresi şube göndermez; seçici Marina'dayken L boyu açılır
    const copy = await withBranchScope("marina", () => products.createProduct({ name: "Latte", size: "L", categoryId, price: 220, copyFromId: m }));
    assert.equal(copy.ok, true, JSON.stringify(copy));
    assert.equal(await itemOf((await productId("Latte", "L"))!), item, "L aynı kalemde");
    assert.deepEqual((await memberRows(item)).map((r) => [r.branchId, r.onMenu]), [["tuzla", true]], "Marina eklenmedi");
    assert.equal(await counter("marina"), c.marina, "Marina'nın işareti oynamaz");
    assert.equal((await logs("Yeni ürün")).find((x) => x.detail?.startsWith("Latte L"))?.detail?.includes("satıldığı şube"), false);
    // Yeni adda bugünkü kural: seçili şube
    await withBranchScope("marina", () => products.createProduct({ name: "Kopya Mocha", size: "M", categoryId, price: 150, copyFromId: m }));
    assert.deepEqual((await memberRows(await itemOf((await productId("Kopya Mocha", "M"))!))).map((r) => r.branchId), ["marina"]);
  });

  test("kilit sırası: yeni ürün menü kilidini bekler; yeni ürün, reçete kaydı ve fiyat yazımı eşzamanlı: kilitlenme yok", async () => {
    // (a) Menü kilidi başka işlemdeyken yeni ürün hiçbir satıra dokunmadan bekler
    const hold = postgres(dbUrl, { max: 1, onnotice: () => {} });
    try {
      let locked!: () => void;
      let release!: () => void;
      const lockedP = new Promise<void>((r) => (locked = r));
      const gate = new Promise<void>((r) => (release = r));
      const holding = hold.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext('menu-sync'))`;
        locked();
        await gate;
      });
      await lockedP;
      const pending = newProduct({ name: "Bekleyen", size: "Tek", price: 70, branches: ["marina"] });
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(await productId("Bekleyen", "Tek"), null, "menü kilidi bırakılmadan ürün açılmadı");
      const waiting = (await db.execute(sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`)) as unknown as { n: number }[];
      assert.ok(Number(waiting[0].n) >= 1, "yeni ürün danışma kilidinde bekliyor");
      release();
      await holding;
      const done = await pending;
      assert.equal(done.ok, true, JSON.stringify(done));
    } finally {
      await hold.end();
    }
    // (b) Aynı kaleme ve aynı şubelere aynı anda: yeni boy (var olan kaleme girer), fiyat yazımı ve reçete kaydının işlemi
    const recipeSave = (id: number, price: number) =>
      db.transaction(async (tx) => {
        // saveRecipe'nin işlemi: önce menü kilidi, satır, kalemin eşitlenmesi, fiyat geçmişi ve işaret
        await (await import("../src/server/site-menu/sync")).lockMenu(tx);
        const [before] = await tx.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, id));
        await tx.update(s.products).set({ price }).where(eq(s.products.id, id));
        await sale.syncSaleItems(tx, [id], { by: "Ali" });
        await record.recordPriceChange(tx, { productId: id, before: before.price, after: price, source: "manual", changedBy: "Ali" }, new Date());
      });
    for (let i = 0; i < 6; i++) {
      const name = `Eşzamanlı ${i}`;
      await newProduct({ name, size: "M", price: 100, branches: ["tuzla", "marina"] });
      await newProduct({ name: `${name} Yan`, size: "M", price: 100, branches: ["tuzla", "marina"] });
      const mId = (await productId(name, "M"))!;
      const side = (await productId(`${name} Yan`, "M"))!;
      const [mRow] = await db.select().from(s.products).where(eq(s.products.id, mId));
      const results = await Promise.allSettled([
        newProduct({ name, size: "L", price: 120, branches: ["tuzla", "marina"] }),
        write.writeSalePrice({ name: "Ali" }, mRow, 105, { source: "manual", consequence: "fiyat değişmedi" }),
        recipeSave(side, 110 + i),
        branchActions.setPanelBranchPrice({ saleItemId: await itemOf(mId), branchId: "marina", effectiveFrom: inMinute(3_600_000), M: 150 }),
      ]);
      for (const [k, r] of results.entries()) {
        assert.equal(r.status, "fulfilled", `${i}.${k}: ${r.status === "rejected" ? String(r.reason) : ""}`);
        const v = r.status === "fulfilled" ? (r.value as unknown) : null;
        if (v && typeof v === "object" && "ok" in v) assert.equal((v as { ok: boolean }).ok, true, `${i}.${k}: ${JSON.stringify(v)}`);
      }
      assert.equal(await itemOf((await productId(name, "L"))!), await itemOf(mId), "L aynı kalemde");
    }
  });
  test("bugünkü fiyatları şubeye sabitle: fiyat değişmez, Tuzla değişince Marina kalır; geri alma tam; Tuzla'da yok", async () => {
    await db.execute(sql`DELETE FROM integration_state WHERE key LIKE 'sube_fiyat_sabitleme:%'`);
    await newProduct({ name: "Mocha", size: "M", price: 200, branches: ["tuzla", "marina"] });
    await newProduct({ name: "Mocha", size: "L", price: 220, branches: ["tuzla", "marina"] });
    const m = (await productId("Mocha", "M"))!;
    const item = await itemOf(m);
    await setKip("marina", "karma");
    await setKip("tuzla", "karma");
    const priceAt = async (key: string) => {
      const i = (await askMenu(key)).body!.items!.find((x) => x.id === String(item))!;
      return [i.priceMinor, i.priceMinorL];
    };
    assert.deepEqual(await priceAt(KEY_M), [20000, 22000]);
    // Görülen fiyat sunucudakinden farklı: yazılmaz
    const stale = await priceActions.pinBranch({ branch: "marina", site: [], panel: [{ saleItemId: item, M: 210, L: 220 }] });
    assert.equal(stale.ok, true, JSON.stringify(stale));
    assert.deepEqual(stale.ok && [stale.data.applied.length, stale.data.failed.length], [0, 1]);
    assert.equal((await db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, item))).length, 0, "satır yazılmadı");
    // Tuzla'da sabitleme yok
    assert.equal((await priceActions.pinBranch({ branch: "tuzla", site: [], panel: [{ saleItemId: item, M: 200, L: 220 }] })).ok, false);
    // Sabitleme: kendi satırı, aynı fiyat
    const c = await counters();
    const pin = await priceActions.pinBranch({ branch: "marina", site: [], panel: [{ saleItemId: item, M: 200, L: 220 }] });
    assert.equal(pin.ok, true, JSON.stringify(pin));
    assert.deepEqual(pin.ok && pin.data.applied, [{ name: "Mocha", price: { M: 200, L: 220 } }]);
    const rows = await db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, item));
    assert.deepEqual(
      rows.map((r) => [r.branchId, r.priceMinor, r.priceMinorL, r.source, r.createdBy]),
      [["marina", 20000, 22000, "panel", `${me.name} (Sabitleme)`]],
    );
    assert.deepEqual(await counters(), { ...c, marina: c.marina + 1 }, "yalnız Marina'nın işareti");
    assert.deepEqual(await priceAt(KEY_M), [20000, 22000], "kasaya giden fiyat değişmedi");
    assert.deepEqual((await logs("Şube fiyatı sabitlendi")).map((l) => l.branchId), ["marina"]);
    assert.match((await logs("Şube fiyatı sabitlendi"))[0].detail ?? "", /^Marina · Sabitleme: .*1 kalem$/);
    // Tuzla'nın (tabanın) fiyatı değişir: Marina kalır
    const up = await priceActions.applyBulkPrices({ items: [{ productId: m, from: 200, to: 250 }], note: "deneme" });
    assert.equal(up.ok, true, JSON.stringify(up));
    assert.deepEqual(await priceAt(KEY_T), [25000, 22000]);
    assert.deepEqual(await priceAt(KEY_M), [20000, 22000], "sabitlenen Marina değişmez");
    // Geri alma: sabitleme anından en az bir saniye sonra; kalem yeniden tabanı izler
    await new Promise((r) => setTimeout(r, 1100));
    const undo = await priceActions.undoBranchPin({ branch: "marina" });
    assert.equal(undo.ok, true, JSON.stringify(undo));
    assert.deepEqual(undo.ok && [undo.data.applied.length, undo.data.failed.length, undo.data.skipped.length], [1, 0, 0]);
    assert.deepEqual(await priceAt(KEY_M), [25000, 22000], "sabitlenmemiş gibi: tabanı izler");
    const last = (await db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, item))).sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
    assert.deepEqual([last.priceMinor, last.priceMinorL, last.createdBy], [null, 0, `${me.name} (Sabitleme geri alındı)`]);
    assert.equal((await priceActions.undoBranchPin({ branch: "marina" })).ok, false, "ikinci kez geri alınmaz");
    assert.deepEqual((await logs("Şube fiyatı sabitlemesi geri alındı")).map((l) => l.branchId), ["marina"]);
  });
  test("P5-Ş1: başka şubede satılan ürünü şubeye eklemek bugünkü fiyatı o şubenin kendi satırına yazar; fiyat değişmez, taban değişince şube kalır", async () => {
    await newProduct({ name: "Mocha", size: "M", price: 200, branches: ["tuzla"] });
    await newProduct({ name: "Mocha", size: "L", price: 220, branches: ["tuzla"] });
    const m = (await productId("Mocha", "M"))!;
    const item = await itemOf(m);
    await setKip("marina", "karma");
    await setKip("tuzla", "karma");
    const priceRows = async () =>
      (await db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, item))).map((r) => [r.branchId, r.priceMinor, r.priceMinorL, r.source, r.createdBy]);
    const priceAt = async (key: string) => {
      const i = (await askMenu(key)).body!.items!.find((x) => x.id === String(item));
      return i ? [i.priceMinor, i.priceMinorL] : null;
    };
    assert.deepEqual(await priceRows(), [], "yeni ürünün ilk şubesine satır yazılmaz");
    assert.equal(await priceAt(KEY_M), null, "Marina'da yok");
    const c = await counters();
    const add = await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: true });
    assert.deepEqual(add, { ok: true, data: { changed: true, branch: "Marina", pinned: { M: 200, L: 220 } } });
    assert.deepEqual(await priceRows(), [["marina", 20000, 22000, "panel", `${me.name} (şubeye eklenirken)`]], "Marina'nın kendi satırı, tabanın değeriyle");
    assert.deepEqual(await counters(), { ...c, marina: c.marina + 1 }, "yalnız Marina'nın işareti (Tuzla'nın satırı yok)");
    assert.deepEqual(await priceAt(KEY_M), [20000, 22000], "Marina tabanla aynı fiyattan satar: fiyat değişmedi");
    assert.match((await logs("Ürün şubenin menüsüne eklendi"))[0].detail ?? "", /^Mocha · Marina · fiyatı şubenin kendi fiyatı oldu: 200\s₺ \/ 220\s₺ \(değişmedi\)$/);
    // Taban (Tuzla'nın kullandığı ürün fiyatı) değişir: Marina kalır
    const up = await priceActions.applyBulkPrices({ items: [{ productId: m, from: 200, to: 250 }], note: "deneme" });
    assert.equal(up.ok, true, JSON.stringify(up));
    assert.deepEqual(await priceAt(KEY_T), [25000, 22000]);
    assert.deepEqual(await priceAt(KEY_M), [20000, 22000], "Marina tabanı izlemez");
    // Çıkar ve yeniden ekle: kendi fiyatı zaten var, yeni satır yazılmaz
    assert.equal((await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: false })).ok, true);
    const again = await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: true });
    assert.deepEqual(again, { ok: true, data: { changed: true, branch: "Marina", pinned: null } });
    assert.equal((await priceRows()).length, 1);
    assert.deepEqual(await priceAt(KEY_M), [20000, 22000]);
    // Tabanı izleyen satırı olan şube ("tabana dön"): yeniden eklenince bugünkü taban kendi satırına
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal((await branchActions.setPanelBranchPrice({ saleItemId: item, branchId: "marina", effectiveFrom: new Date().toISOString(), base: true, immediate: true })).ok, true);
    assert.deepEqual(await priceAt(KEY_M), [25000, 22000], "tabana döndü");
    assert.equal((await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: false })).ok, true);
    const back = await branchActions.setProductBranch({ productId: m, branchId: "marina", onMenu: true });
    assert.deepEqual(back.ok && back.data.pinned, { M: 250, L: 220 });
    assert.deepEqual(await priceAt(KEY_M), [25000, 22000], "fiyat değişmedi");
    const up2 = await priceActions.applyBulkPrices({ items: [{ productId: m, from: 250, to: 260 }], note: "deneme" });
    assert.equal(up2.ok, true, JSON.stringify(up2));
    assert.deepEqual(await priceAt(KEY_M), [25000, 22000], "yeniden eklenen Marina da tabanı izlemez");
    assert.deepEqual(await priceAt(KEY_T), [26000, 22000]);
    assert.deepEqual(warns, []);
  });

  test("sabitleme: şubenin menüsünden kaldırılmış kalem yazılmaz; arşivlenen kalem geri almayı açık tutmaz", async () => {
    await newProduct({ name: "Filtre", size: "M", price: 120, branches: ["tuzla", "marina"] });
    await newProduct({ name: "Kurabiye", size: "M", price: 60, branches: ["tuzla", "marina"] });
    const filtre = await itemOf((await productId("Filtre", "M"))!);
    const kurabiye = await itemOf((await productId("Kurabiye", "M"))!);
    await db
      .update(s.saleItemBranches)
      .set({ onMenu: false })
      .where(and(eq(s.saleItemBranches.saleItemId, filtre), eq(s.saleItemBranches.branchId, "marina")));
    await new Promise((r) => setTimeout(r, 1100));
    const pin = await priceActions.pinBranch({
      branch: "marina",
      site: [],
      panel: [
        { saleItemId: filtre, M: 120, L: 0 },
        { saleItemId: kurabiye, M: 60, L: 0 },
      ],
    });
    assert.equal(pin.ok, true, JSON.stringify(pin));
    assert.deepEqual(pin.ok && [pin.data.applied.map((a) => a.name), pin.data.skipped.map((x) => x.name)], [["Kurabiye"], ["Filtre"]]);
    assert.equal((await db.select().from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.saleItemId, filtre))).length, 0, "menüde olmayan kaleme satır yazılmadı");
    // Kurabiye arşivlenir: geri alma onu yazamaz, kayıt yine kapanır
    await db.update(s.saleItems).set({ archivedAt: new Date() }).where(eq(s.saleItems.id, kurabiye));
    await new Promise((r) => setTimeout(r, 1100));
    const undo = await priceActions.undoBranchPin({ branch: "marina" });
    assert.equal(undo.ok, true, JSON.stringify(undo));
    assert.deepEqual(undo.ok && [undo.data.applied.length, undo.data.failed.map((f) => f.name)], [0, ["Kurabiye"]]);
    assert.equal((await priceActions.undoBranchPin({ branch: "marina" })).ok, false, "kayıt kapandı: Geri al yeniden önerilmez");
  });
});
