// ÜE2: Satışlar › eşleştirme, gerçek Postgres'te ve sitenin sahte ucuyla (laffogato.net'e hiç gidilmez):
//   - "Eski ürün: tahmini maliyetle bırak" (setLegacyMatch): ModPOS satırı ve AsilPOS ay toplamı; ad hatırlanır (pos_mappings.legacy),
//     satır eşleşmeyen sayısından düşer, maliyeti tahmini kalır, "Eşleşmeyi kaldır" geri alır, ürün seçilince işaret kalkar.
//   - "Yeni ürün aç" (createProductForSalesLine): ürün reçetesiz açılır, satır ve aynı adlı satırlar ona eşlenir, maliyet tahmini
//     kalır (0 değil, %100 marj yok); hata tek işlemde geri alınır (aynı ad + boy, dolu satır, kategori yok).
//   - "Panelde ürün aç (siteden)" (openSiteProductForSalesLine): ürün sitenin adı, fiyatı ve bağıyla açılır; o kalemin ürünsüz
//     AsilPOS satırları kalem kimliğiyle (adları farklı olsa da) bağlanır; gün sonu bir daha aynı kimlikle kendiliğinden bulur.
//
// SATIS_ESLESTIRME_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi: test kendi geçici veritabanını açar,
// migration'ları uygular, sonunda siler.
// Çalıştırma: SATIS_ESLESTIRME_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/satis-eslestirme-ue2-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, beforeEach, describe, mock, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { resolvePosLine, siteSlotKey } from "../src/lib/asilpos/day";
import { createModel } from "../src/lib/calc/engine";
import { createPosMappingIndex, posMatchKey } from "../src/lib/calc/pos-paste";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { ASILPOS_SUBE, MODPOS_SUBE, seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.SATIS_ESLESTIRME_TEST_DATABASE_URL;
const DB_NAME = `laffogato_satis_eslestirme_${process.pid}`;
const SECRET = "satis-eslestirme-test-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";
/** Testin "şimdi"si: 10 Aralık 2026 öğlen (Kasım geçiş ayı bitti, Aralık AsilPOS'tan sürüyor) */
const NOW = "2026-12-10T12:00:00+03:00";
const SWITCH = "2026-11-10";

describe("Satışlar › eşleştirme: eski ürün, yeni ürün aç, siteden ürün aç", { skip: !SERVER_URL && "SATIS_ESLESTIRME_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let dataset: typeof import("../src/server/data/dataset");
  let sales: typeof import("../src/server/actions/sales");
  let branchScope: typeof import("../src/server/branch-scope");
  let saleItemsLib: typeof import("../src/server/menu/sale-items");
  let status: typeof import("../src/server/asilpos/status");
  let assistantReads: typeof import("../src/server/assistant-reads");
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Ali", role: "admin" as const };
  const ids = { cat: 0, latteM: 0, milk: 0 };

  const item = (id: string, name: string, o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
    id,
    name,
    categoryKey: "sandvic",
    categoryLabel: "Sandviçler",
    priceMinor: 35_000,
    priceMinorL: 0,
    isActive: true,
    sortOrder: 1,
    updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    ...o,
  });
  const site = new Map<string, SiteMenuItem>(
    [item("mnu-0500", "Hindi Fümeli Sandviç"), item("mnu-0600", "Karabuğday Simit", { priceMinor: 9_000 }), item("mnu-0700", "Matcha Latte", { priceMinor: 18_500, priceMinorL: 20_500, categoryKey: "sicak", categoryLabel: "Sıcak" })].map((i) => [i.id, i]),
  );
  let down = false;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const ok = verifySignature(SECRET, { method: init?.method ?? "GET", url, body: "", timestamp: headers[TIMESTAMP_HEADER] ?? null, signature: headers[SIGNATURE_HEADER] ?? null });
    if (!ok) return json(401, { error: "unauthorized" });
    if (url.pathname !== "/api/panel/menu" || (init?.method ?? "GET") !== "GET") return json(404, { error: "not_found" });
    if (down) return json(503, { error: "unavailable" });
    return json(200, { version: 1, now: new Date().toISOString(), items: [...site.values()] });
  }

  const at = (iso: string) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
  };
  const inTuzla = <T>(fn: () => Promise<T>) => branchScope.withBranchScope(MODPOS_SUBE, fn);
  const inMarina = <T>(fn: () => Promise<T>) => branchScope.withBranchScope(ASILPOS_SUBE, fn);
  const setSwitch = async (day: string | null) => {
    await db.delete(s.settings).where(eq(s.settings.key, "asilposGecisGunu"));
    if (day) await db.insert(s.settings).values({ key: "asilposGecisGunu", value: day });
  };
  /** Tuzla'nın (ModPOS) satış listesi satırları */
  const modpos = async (month: string, rows: { posName: string; productId?: number | null; qty: number; revenue: number }[]) => {
    await db.insert(s.months).values({ month, branchId: MODPOS_SUBE }).onConflictDoNothing();
    return db
      .insert(s.salesLines)
      .values(rows.map((r, i) => ({ month, branchId: MODPOS_SUBE, posName: r.posName, productId: r.productId ?? null, qty: r.qty, revenue: r.revenue, isService: false, sortOrder: i + 1 })))
      .returning({ id: s.salesLines.id, posName: s.salesLines.posName });
  };
  /** Marina'nın (AsilPOS) günü: gün sonu özeti ve ürün satırları */
  const day = async (date: string, lines: { posName: string; productId?: number | null; qty: number; revenue: number; siteMenuId?: string | null; slot?: "M" | "L" | null }[]) => {
    const z = { zNo: 1, receipts: 5, zTotal: lines.reduce((a, l) => a + l.revenue, 0), cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    await db.insert(s.posDayReports).values({ date, branchId: ASILPOS_SUBE, z, payments: [], ikram: [], source: "asilpos" });
    await db.insert(s.posDailySales).values(
      lines.map((l) => ({ date, branchId: ASILPOS_SUBE, posName: l.posName, productId: l.productId ?? null, qty: l.qty, revenue: l.revenue, isService: false, siteMenuId: l.siteMenuId ?? null, slot: l.slot ?? null })),
    );
  };
  const mapping = async (posName: string) => (await db.select().from(s.posMappings).where(eq(s.posMappings.posName, posMatchKey(posName))))[0];
  const dailyOf = (posName: string) =>
    db.select({ date: s.posDailySales.date, productId: s.posDailySales.productId }).from(s.posDailySales).where(eq(s.posDailySales.posName, posName)).orderBy(s.posDailySales.date);
  const lineOf = async (id: number) => (await db.select().from(s.salesLines).where(eq(s.salesLines.id, id)))[0];
  const productsNamed = (name: string) => db.select().from(s.products).where(eq(s.products.name, name));
  const productCount = async () => (await db.select({ id: s.products.id }).from(s.products)).length;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "satis-eslestirme-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: SECRET,
      LAFFOGATO_URL: SITE,
    });
    globalThis.fetch = fakeSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [u] = await db.insert(s.users).values({ email: "ali@laffogato.net", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = u.id;
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me });
    dataset = await import("../src/server/data/dataset");
    sales = await import("../src/server/actions/sales");
    branchScope = await import("../src/server/branch-scope");
    saleItemsLib = await import("../src/server/menu/sale-items");
    status = await import("../src/server/asilpos/status");
    assistantReads = await import("../src/server/assistant-reads");
  });

  after(async () => {
    mock.timers.reset();
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    at(NOW);
    down = false;
    await db.execute(sql`TRUNCATE pos_daily_sales, pos_day_reports, sales_lines, pos_mappings, cash_reports, integration_state, activity_log, months, recipe_items, products, sale_items, categories, ingredients RESTART IDENTITY CASCADE`);
    await setSwitch(null);
    const [c] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    ids.cat = c.id;
    // Reçeteli bir ürün: ortalama maliyet oranının dayanağı
    const [milk] = await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "gr", packagePrice: 100, packageSize: 1000, vatRate: 0.01 }).returning({ id: s.ingredients.id });
    ids.milk = milk.id;
    const [latte] = await db.insert(s.products).values({ categoryId: c.id, name: "Latte", size: "M", price: 200 }).returning({ id: s.products.id });
    ids.latteM = latte.id;
    await db.insert(s.recipeItems).values({ productId: latte.id, ingredientId: milk.id, qty: 200 });
  });

  afterEach(() => mock.timers.reset());

  // ------------------------------------------------------------ Eski ürün

  test("Eski ürün (eski kasa satırı): ad hatırlanır, satır eşleşmeyen sayısından düşer, maliyet tahmini kalır, başka ayın aynı adlı satırı da; Eşleşmeyi kaldır geri alır; ürün seçilince işaret kalkar", async () => {
    const [latte, choc] = await modpos("2026-11", [
      { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 30, revenue: 6_000 },
      { posName: "L'AF CHOCOLATE LARGE", qty: 1, revenue: 240 },
    ]);
    const [chocOct] = await modpos("2026-10", [{ posName: "L'AF CHOCOLATE LARGE", qty: 3, revenue: 720 }]);
    await inTuzla(async () => {
      const before = createModel(await dataset.loadDataset()).monthSales("2026-11");
      assert.equal(before.unmatched.length, 1, "eşleşmeyen satır");
      const done = await sales.setLegacyMatch({ month: "2026-11", posName: "L'AF CHOCOLATE LARGE", lineId: choc.id });
      assert.equal(done.ok, true, JSON.stringify(done));
      // Hafıza: ürünü ve hizmeti yok, eski ürün işareti var
      const m = await mapping("L'AF CHOCOLATE LARGE");
      assert.deepEqual([m.productId, m.isService, m.legacy], [null, false, true]);
      // Satırlara dokunulmadı (ürünsüz kalır); model işaretler: eşleşmeyenden düşer, maliyet tahmini
      assert.equal((await lineOf(choc.id)).productId, null);
      const ds = await dataset.loadDataset();
      assert.deepEqual(ds.salesLines.filter((l) => l.legacy).map((l) => l.id).sort(), [choc.id, chocOct.id].sort(), "başka ayın aynı adlı satırı da");
      assert.equal(ds.salesLines.find((l) => l.id === latte.id)?.legacy, undefined, "eşleşmiş satır işaretsiz");
      const model = createModel(ds);
      const nov = model.monthSales("2026-11");
      assert.equal(nov.unmatched.length, 0);
      assert.deepEqual(nov.legacy.map((l) => l.line.posName), ["L'AF CHOCOLATE LARGE"]);
      const l = nov.legacy[0];
      assert.ok(l.cost > 0 && Math.abs(l.cost - l.net * nov.avgCostRatio) < 1e-9, "maliyet net ciro × ortalama oran (tahmini)");
      assert.equal(l.unitCost, null);
      assert.equal(model.monthSales("2026-10").unmatched.length, 0);
      // Tekrar basmak zararsız
      assert.equal((await sales.setLegacyMatch({ month: "2026-11", posName: "L'AF CHOCOLATE LARGE", lineId: choc.id })).ok, true);
      assert.equal((await db.select().from(s.posMappings)).length, 1);
      // Eşleşmiş satır eski ürün yapılmaz (önce Eşleşmeyi kaldır)
      const refused = await sales.setLegacyMatch({ month: "2026-11", posName: "LATTE MEDIUM", lineId: latte.id });
      assert.equal(refused.ok, false);
      assert.equal((await db.select().from(s.posMappings).where(eq(s.posMappings.posName, "LATTE MEDIUM"))).length, 0, "hafızaya yazılmadı");
      // Geri alma: Eşleşmeyi kaldır işareti siler, satır yeniden eşleşmeyen
      const undo = await sales.setLineMatch(choc.id, null, false);
      assert.equal(undo.ok, true, JSON.stringify(undo));
      assert.equal(await mapping("L'AF CHOCOLATE LARGE"), undefined);
      const again = createModel(await dataset.loadDataset()).monthSales("2026-11");
      assert.equal(again.unmatched.length, 1);
      assert.equal(again.legacy.length, 0);
      // Eski ürün olarak bırakılan satıra sonradan ürün seçilirse işaret kalkar
      await sales.setLegacyMatch({ month: "2026-11", posName: "L'AF CHOCOLATE LARGE", lineId: choc.id });
      assert.equal((await sales.setLineMatch(choc.id, ids.latteM, false)).ok, true);
      const picked = await mapping("L'AF CHOCOLATE LARGE");
      assert.deepEqual([picked.productId, picked.legacy], [ids.latteM, false]);
      assert.equal((await dataset.loadDataset()).salesLines.some((x) => x.legacy), false);
      // Hizmet ve eski ürün birbirini dışlar
      await sales.setLineMatch(choc.id, null, false);
      await sales.setLegacyMatch({ month: "2026-11", posName: "L'AF CHOCOLATE LARGE", lineId: choc.id });
      assert.equal((await sales.setLineMatch(choc.id, null, true)).ok, true);
      const svc = await mapping("L'AF CHOCOLATE LARGE");
      assert.deepEqual([svc.isService, svc.legacy], [true, false]);
    });
  });

  test("Eski ürün (AsilPOS ay toplamı): ad hatırlanır, satır eşleşmeyenden düşer; gün sonu o adı bir daha ürüne bağlamaz; geri alınır; eşleşmiş satır reddedilir", async () => {
    await setSwitch(SWITCH);
    await day("2026-12-01", [
      { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 20, revenue: 4_000 },
      { posName: "ESKI KURABIYE", qty: 2, revenue: 300 },
    ]);
    await day("2026-12-02", [{ posName: "ESKI KURABIYE", qty: 1, revenue: 150 }]);
    await inMarina(async () => {
      const ok = await sales.setLegacyMatch({ month: "2026-12", posName: "ESKI KURABIYE", lineId: null });
      assert.equal(ok.ok, true, JSON.stringify(ok));
      assert.equal((await mapping("ESKI KURABIYE")).legacy, true);
      assert.deepEqual((await dailyOf("ESKI KURABIYE")).map((r) => r.productId), [null, null], "günlük satırlara dokunulmadı");
      const model = createModel(await dataset.loadDataset());
      const dec = model.monthSales("2026-12");
      assert.equal(dec.lines.find((l) => l.line.posName === "ESKI KURABIYE")?.legacy, true);
      assert.equal(dec.unmatched.length, 0);
      assert.equal(dec.legacy.length, 1);
      assert.ok(dec.legacy[0].cost > 0 && Math.abs(dec.legacy[0].cost - dec.legacy[0].net * dec.avgCostRatio) < 1e-9, "eski ürünün maliyeti tahmini");
      // Gün sonu aynı adı yine gönderir: eşleştirme "eski ürün" işaretini ürün saymaz
      const index = createPosMappingIndex(await db.select().from(s.posMappings));
      assert.deepEqual(resolvePosLine({ posName: "ESKI KURABIYE", siteMenuId: null, slot: null, isService: false }, new Map(), (n) => index.get(n)), { productId: null, isService: false, via: null });
      // Eşleşmiş AsilPOS satırı eski ürün yapılmaz
      const refused = await sales.setLegacyMatch({ month: "2026-12", posName: "LATTE MEDIUM", lineId: null });
      assert.equal(refused.ok, false);
      assert.equal(await mapping("LATTE MEDIUM"), undefined);
      // Geri alma: Eşleşmeyi kaldır (ürünsüz satırın şimdiki eşleşmesiyle)
      const undo = await sales.matchAsilposName({ month: "2026-12", posName: "ESKI KURABIYE", productId: null, isService: false, current: { productId: null, isService: false } });
      assert.equal(undo.ok, true, JSON.stringify(undo));
      assert.equal(await mapping("ESKI KURABIYE"), undefined);
      const back = createModel(await dataset.loadDataset()).monthSales("2026-12");
      assert.equal(back.unmatched.length, 1);
      assert.equal(back.legacy.length, 0);
    });
  });

  test("Eski ürün bırakılan ad Ayarlar › AsilPOS kartının ve asistanın eşleşmeyen sayımına girmez; geri alınınca girer", async () => {
    await setSwitch(SWITCH);
    await day("2026-12-01", [
      { posName: "ESKI KURABIYE", qty: 3, revenue: 300 },
      { posName: "BASKA URUN", qty: 2, revenue: 200 },
    ]);
    const names = async () => (await status.loadAsilposCard(db, ASILPOS_SUBE)).unmatched.map((u) => u.posName);
    assert.deepEqual((await names()).sort(), ["BASKA URUN", "ESKI KURABIYE"]);
    await inMarina(async () => {
      assert.equal((await sales.setLegacyMatch({ month: "2026-12", posName: "ESKI KURABIYE", lineId: null })).ok, true);
      const card = await status.loadAsilposCard(db, ASILPOS_SUBE);
      assert.deepEqual([card.unmatchedCount, await names()], [1, ["BASKA URUN"]]);
      // Asistanın günlük satış okuması: eski ürün eşleşmeyen sayılmaz (ad "bağlı değil" demez)
      const reads = (await assistantReads.assistantReads.dailySales("2026-12-01", "2026-12-01", ASILPOS_SUBE)).map((r) => [r.name, r.matched]);
      assert.deepEqual(reads.sort(), [["BASKA URUN", false], ["ESKI KURABIYE", true]]);
      // Geri alınınca yine eşleşmeyen
      const undo = await sales.matchAsilposName({ month: "2026-12", posName: "ESKI KURABIYE", productId: null, isService: false, current: { productId: null, isService: false } });
      assert.equal(undo.ok, true, JSON.stringify(undo));
      assert.equal((await status.loadAsilposCard(db, ASILPOS_SUBE)).unmatchedCount, 2);
    });
  });

  // ------------------------------------------------------------ Yeni ürün aç

  test("Yeni ürün aç (eski kasa satırı): ürün reçetesiz ve şubesiz açılır, satır ve aynı adlı satır eşlenir, maliyet tahmini (0 değil, %100 marj yok); hatalar tek işlemde geri alınır", async () => {
    const [latte, waffle, waffle2] = await modpos("2026-11", [
      { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 30, revenue: 6_000 },
      { posName: "WAFFLE", qty: 7, revenue: 2_100 },
      { posName: "Waffle", qty: 2, revenue: 600 },
    ]);
    await inTuzla(async () => {
      const input = { month: "2026-11", posName: "WAFFLE", lineId: waffle.id, name: "Waffle", size: "Tek" as const, categoryId: ids.cat, price: 300 };
      const res = await sales.createProductForSalesLine(input);
      assert.equal(res.ok, true, JSON.stringify(res));
      const [p] = await productsNamed("Waffle");
      assert.deepEqual([p.size, p.price, p.categoryId, p.active, p.siteMenuId], ["Tek", 300, ids.cat, true, null]);
      assert.equal((await db.select().from(s.recipeItems).where(eq(s.recipeItems.productId, p.id))).length, 0, "reçete boş");
      const history = await db.select({ source: s.productPrices.source, price: s.productPrices.price }).from(s.productPrices).where(eq(s.productPrices.productId, p.id));
      assert.deepEqual(history, [{ source: "create", price: 300 }]);
      assert.equal((await db.select().from(s.saleItemBranches)).length, 0, "hiçbir şubenin menüsüne eklenmedi (kasa menüsü değişmez)");
      // Satır ve aynı adlı ("Waffle", büyük/küçük harf farkıyla) satır ürüne bağlandı; ad hatırlandı
      assert.equal((await lineOf(waffle.id)).productId, p.id);
      assert.equal((await lineOf(waffle2.id)).productId, p.id);
      const m = await mapping("WAFFLE");
      assert.deepEqual([m.productId, m.legacy], [p.id, false]);
      // Maliyet: eşleşmeyen sayısından düştü, reçetesiz olduğu için tahmini (0 değil) ve %100 marj değil
      const sale = createModel(await dataset.loadDataset()).monthSales("2026-11");
      assert.equal(sale.unmatched.length, 0);
      const wl = sale.lines.find((l) => l.line.id === waffle.id)!;
      assert.equal(wl.matched, true);
      assert.equal(wl.noRecipe, true);
      assert.ok(wl.cost > 0 && Math.abs(wl.cost - wl.net * sale.avgCostRatio) < 1e-9, "maliyet net ciro × ortalama oran");
      assert.ok(wl.margin < 0.99, `marj %100 değil: ${wl.margin}`);
      const [log] = await db.select({ detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, "Yeni ürün (Satışlar'dan)"));
      assert.match(log?.detail ?? "", /Waffle Tek/);
      // Satır artık eşleşmiş: ikinci açma "bu arada değişmiş" der, kopya ürün açılmaz
      const count = await productCount();
      const again = await sales.createProductForSalesLine({ ...input, name: "Waffle 2" });
      assert.equal(again.ok, false);
      assert.equal(await productCount(), count);
    });
    // Aynı ad + boyda ürün var: açılmaz, satır ve hafıza değişmez
    const [extra] = await modpos("2026-10", [{ posName: "GOFRET", qty: 1, revenue: 100 }]);
    await inTuzla(async () => {
      const count = await productCount();
      const dup = await sales.createProductForSalesLine({ month: "2026-10", posName: "GOFRET", lineId: extra.id, name: "waffle", size: "Tek", categoryId: ids.cat, price: 100 });
      assert.equal(dup.ok, false);
      if (!dup.ok) assert.match(dup.error, /zaten var/);
      assert.equal(await productCount(), count, "ürün açılmadı");
      assert.equal((await lineOf(extra.id)).productId, null);
      assert.equal(await mapping("GOFRET"), undefined);
      // Kategori yok
      const noCat = await sales.createProductForSalesLine({ month: "2026-10", posName: "GOFRET", lineId: extra.id, name: "Gofret", size: "Tek", categoryId: 99_999, price: 100 });
      assert.equal(noCat.ok, false);
      assert.equal(await productCount(), count);
    });
    assert.ok(latte.id > 0, "ürün satırı yazıldı");
  });

  test("Yeni ürün aç (AsilPOS satırı): ay toplamının günleri, aynı adlı başka aydaki ürünsüz günler ve ad hafızası ürüne bağlanır", async () => {
    await setSwitch(SWITCH);
    await day("2026-11-10", [{ posName: "L'AF CASATA", qty: 2, revenue: 500 }]);
    // Reçeteli bir satır ayın ortalama maliyet oranını verir (yoksa tahmini maliyet 0 olurdu: ayrı, var olan sınır)
    await day("2026-12-01", [
      { posName: "L'AF CASATA", qty: 3, revenue: 750 },
      { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 20, revenue: 4_000 },
    ]);
    await day("2026-12-02", [{ posName: "L'AF CASATA", qty: 1, revenue: 250 }]);
    await inMarina(async () => {
      const res = await sales.createProductForSalesLine({ month: "2026-12", posName: "L'AF CASATA", lineId: null, name: "L'af Casata", size: "Tek", categoryId: ids.cat, price: 250 });
      assert.equal(res.ok, true, JSON.stringify(res));
      const [p] = await productsNamed("L'af Casata");
      assert.deepEqual((await dailyOf("L'AF CASATA")).map((r) => r.productId), [p.id, p.id, p.id], "Kasım'ın ürünsüz günü de bağlandı");
      assert.equal((await mapping("L'AF CASATA")).productId, p.id);
      const dec = createModel(await dataset.loadDataset()).monthSales("2026-12");
      const line = dec.lines.find((l) => l.line.posName === "L'AF CASATA")!;
      assert.equal(line.matched, true);
      assert.equal(line.noRecipe, true);
      assert.ok(line.cost > 0 && line.margin < 0.99, "maliyet tahmini, marj %100 değil");
      // Bağlı satıra ikinci kez açılmaz
      assert.equal((await sales.createProductForSalesLine({ month: "2026-12", posName: "L'AF CASATA", lineId: null, name: "L'af Casata 2", size: "Tek", categoryId: ids.cat, price: 250 })).ok, false);
    });
  });

  test("Yeni ürün aç: aynı adın öbür boyu bir şubenin menüsündeyse açılmaz (kasa menüsü oynamaz, işlem geri alınır); menüde değilse açılır", async () => {
    // Bağsız M ürünü ve kalemi; Tuzla'nın menüsünde
    const [chocM] = await db.insert(s.products).values({ categoryId: ids.cat, name: "L'Af Chocolate", size: "M", price: 200 }).returning({ id: s.products.id });
    await db.transaction((tx) => saleItemsLib.syncSaleItems(tx, [chocM.id]));
    const [{ saleItemId }] = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, chocM.id));
    assert.ok(saleItemId, "M'nin kalemi var");
    await db.insert(s.saleItemBranches).values({ saleItemId: saleItemId!, branchId: MODPOS_SUBE, onMenu: true });
    const [line] = await modpos("2026-11", [{ posName: "L'AF CHOCOLATE LARGE", qty: 1, revenue: 240 }]);
    const snapshot = async () => ({ items: await db.select().from(s.saleItems), branches: await db.select().from(s.saleItemBranches), n: await productCount() });
    await inTuzla(async () => {
      const before = await snapshot();
      const res = await sales.createProductForSalesLine({ month: "2026-11", posName: "L'AF CHOCOLATE LARGE", lineId: line.id, name: "L'Af Chocolate", size: "L", categoryId: ids.cat, price: 240 });
      assert.equal(res.ok, false);
      if (!res.ok) assert.match(res.error, /menüsünde/);
      assert.deepEqual(await snapshot(), before, "ürün, kalem, şube üyeliği ve menü sayacı olduğu gibi");
      assert.equal((await lineOf(line.id)).productId, null);
      assert.equal(await mapping("L'AF CHOCOLATE LARGE"), undefined);
    });
    // M'nin kalemi hiçbir şubenin menüsünde değilse (satır yok ya da menüden çıkarılmış) yeni boy açılır; menüye girmez
    await db.update(s.saleItemBranches).set({ onMenu: false, customerMenu: false }).where(eq(s.saleItemBranches.saleItemId, saleItemId!));
    await inTuzla(async () => {
      const res = await sales.createProductForSalesLine({ month: "2026-11", posName: "L'AF CHOCOLATE LARGE", lineId: line.id, name: "L'Af Chocolate", size: "L", categoryId: ids.cat, price: 240 });
      assert.equal(res.ok, true, JSON.stringify(res));
      assert.equal((await db.select().from(s.saleItemBranches).where(eq(s.saleItemBranches.onMenu, true))).length, 0, "hiçbir menüye girmedi");
      assert.equal((await lineOf(line.id)).productId !== null, true);
    });
  });

  test("Yeni ürün aç: kalemsiz ya da farklı adlı ürün menüde olsa da engellemez", async () => {
    const [other] = await db.insert(s.products).values({ categoryId: ids.cat, name: "Başka Ürün", size: "M", price: 100 }).returning({ id: s.products.id });
    await db.transaction((tx) => saleItemsLib.syncSaleItems(tx, [other.id]));
    const [{ saleItemId }] = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, other.id));
    await db.insert(s.saleItemBranches).values({ saleItemId: saleItemId!, branchId: MODPOS_SUBE, onMenu: true });
    const [line] = await modpos("2026-11", [{ posName: "WAFFLE", qty: 7, revenue: 2_100 }]);
    await inTuzla(async () => {
      const res = await sales.createProductForSalesLine({ month: "2026-11", posName: "WAFFLE", lineId: line.id, name: "Waffle", size: "Tek", categoryId: ids.cat, price: 300 });
      assert.equal(res.ok, true, JSON.stringify(res));
      assert.equal((await db.select().from(s.saleItemBranches)).length, 1, "yalnız öbür ürünün üyeliği");
    });
  });

  // ------------------------------------------------------------ Panelde ürün aç (siteden)

  test("Panelde ürün aç (siteden): ürün sitenin adı, fiyatı ve bağıyla açılır; o kalemin ürünsüz AsilPOS satırları adı farklı olsa da kimlikle bağlanır; gün sonu aynı kimlikle kendiliğinden bulur", async () => {
    await setSwitch(SWITCH);
    await day("2026-12-01", [
      { posName: "HİNDİ FÜMELİ SANDVİÇ", qty: 2, revenue: 700, siteMenuId: "mnu-0500", slot: "M" },
      { posName: "KARABUĞDAY SİMİT", qty: 4, revenue: 360, siteMenuId: "mnu-0600", slot: "M" },
      { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 20, revenue: 4_000 },
    ]);
    // Sitede adı sonradan değişmiş kalemin başka adla gelmiş günü (aynı kalem kimliği)
    await day("2026-12-02", [{ posName: "HINDI SANDVIC (ESKI AD)", qty: 1, revenue: 350, siteMenuId: "mnu-0500", slot: "M" }]);
    await inMarina(async () => {
      const res = await sales.openSiteProductForSalesLine({
        month: "2026-12",
        posName: "HİNDİ FÜMELİ SANDVİÇ",
        slot: "M",
        siteMenuId: "mnu-0500",
        name: "Hindi Fümeli Sandviç",
        categoryId: ids.cat,
        rows: [{ slot: "M", size: "Tek" }],
      });
      assert.equal(res.ok, true, JSON.stringify(res));
      const [p] = await productsNamed("Hindi Fümeli Sandviç");
      assert.deepEqual([p.size, p.price, p.siteMenuId, p.siteMenuSlot, p.active, p.showOnMenu], ["Tek", 350, "mnu-0500", "M", true, true], "sitenin fiyatı ve bağı");
      assert.equal(res.ok && res.data.productId, p.id);
      assert.equal((await db.select().from(s.recipeItems).where(eq(s.recipeItems.productId, p.id))).length, 0, "reçete boş");
      // Kalem kimliğiyle bağlandı: adı farklı gün de; başka kalemin satırı değişmedi
      assert.deepEqual((await dailyOf("HİNDİ FÜMELİ SANDVİÇ")).map((r) => r.productId), [p.id]);
      assert.deepEqual((await dailyOf("HINDI SANDVIC (ESKI AD)")).map((r) => r.productId), [p.id], "ad değişse de kimlikle");
      assert.deepEqual((await dailyOf("KARABUĞDAY SİMİT")).map((r) => r.productId), [null]);
      // Satırın adı da hatırlandı (kimliksiz eski günler ve ModPOS satırları için)
      assert.equal((await mapping("HİNDİ FÜMELİ SANDVİÇ")).productId, p.id);
      // Maliyet: reçetesiz, tahmini
      const dec = createModel(await dataset.loadDataset()).monthSales("2026-12");
      const line = dec.lines.find((l) => l.product?.product.id === p.id)!;
      assert.equal(line.noRecipe, true);
      assert.ok(line.cost > 0 && line.margin < 0.99, "maliyet tahmini, marj %100 değil");
      assert.deepEqual(dec.unmatched.map((l) => l.line.posName), ["KARABUĞDAY SİMİT"]);
      // Gün sonu yarın kalemi yine başka adla gönderirse (ingest'in kurduğu arama): kimlikle ürünü bulur
      const bySite = new Map((await db.select().from(s.products)).flatMap((x) => (x.siteMenuId && x.siteMenuSlot ? [[siteSlotKey(x.siteMenuId, x.siteMenuSlot), x.id] as const] : [])));
      assert.deepEqual(resolvePosLine({ posName: "BAMBAŞKA BİR AD", siteMenuId: "mnu-0500", slot: "M", isService: false }, bySite, () => undefined), { productId: p.id, isService: false, via: "site" });
      // Kalem bağlandı: aynı kalemden ikinci kez açılmaz
      const count = await productCount();
      const again = await sales.openSiteProductForSalesLine({ month: "2026-12", posName: "HİNDİ FÜMELİ SANDVİÇ", slot: "M", siteMenuId: "mnu-0500", name: "Hindi Sandviç", categoryId: ids.cat, rows: [{ slot: "M", size: "Tek" }] });
      assert.equal(again.ok, false);
      assert.equal(await productCount(), count);
    });
  });

  test("Panelde ürün aç (siteden): iki fiyatlı kalemde satırın boyu ürüne eşlenir; sitede olmayan kalem ve ulaşılamayan site ürün açmaz", async () => {
    await setSwitch(SWITCH);
    await day("2026-12-01", [{ posName: "MATCHA LATTE LARGE", qty: 3, revenue: 615, siteMenuId: "mnu-0700", slot: "L" }]);
    await inMarina(async () => {
      const count = await productCount();
      // Sitede olmayan kalem
      const gone = await sales.openSiteProductForSalesLine({ month: "2026-12", posName: "MATCHA LATTE LARGE", slot: "L", siteMenuId: "mnu-0999", name: "Matcha Latte", categoryId: ids.cat, rows: [{ slot: "L", size: "L" }] });
      assert.equal(gone.ok, false);
      // Site ulaşılamıyor
      down = true;
      const unreachable = await sales.openSiteProductForSalesLine({ month: "2026-12", posName: "MATCHA LATTE LARGE", slot: "L", siteMenuId: "mnu-0700", name: "Matcha Latte", categoryId: ids.cat, rows: [{ slot: "L", size: "L" }] });
      down = false;
      assert.equal(unreachable.ok, false);
      assert.equal(await productCount(), count, "ürün açılmadı");
      assert.deepEqual((await dailyOf("MATCHA LATTE LARGE")).map((r) => r.productId), [null]);
      // İki boy açılır; satırın boyu (L) ürüne eşlenir, M'nin ürününe değil
      const ok = await sales.openSiteProductForSalesLine({
        month: "2026-12",
        posName: "MATCHA LATTE LARGE",
        slot: "L",
        siteMenuId: "mnu-0700",
        name: "Matcha Latte",
        categoryId: ids.cat,
        rows: [
          { slot: "M", size: "M" },
          { slot: "L", size: "L" },
        ],
      });
      assert.equal(ok.ok, true, JSON.stringify(ok));
      const made = await productsNamed("Matcha Latte");
      const bySize = Object.fromEntries(made.map((x) => [x.size, x]));
      assert.deepEqual([bySize.M.price, bySize.L.price, bySize.M.siteMenuSlot, bySize.L.siteMenuSlot], [185, 205, "M", "L"]);
      assert.deepEqual((await dailyOf("MATCHA LATTE LARGE")).map((r) => r.productId), [bySize.L.id]);
      assert.equal((await mapping("MATCHA LATTE LARGE")).productId, bySize.L.id);
    });
    // Yalnız satırın boyu açılmazsa satır bağlanmaz (bildirim söyler); ürün yine açılır
    await day("2026-12-03", [{ posName: "SIMIT", qty: 1, revenue: 90, siteMenuId: "mnu-0600", slot: "M" }]);
    const [other] = await db.select({ id: s.posDailySales.id }).from(s.posDailySales).where(eq(s.posDailySales.posName, "SIMIT"));
    await inMarina(async () => {
      const r = await sales.openSiteProductForSalesLine({ month: "2026-12", posName: "SIMIT", slot: "L", siteMenuId: "mnu-0600", name: "Karabuğday Simit", categoryId: ids.cat, rows: [{ slot: "M", size: "Tek" }] });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.ok && r.data.productId, null, "satırın boyu (L) açılmadı: satır bağlanmadı");
      assert.equal((await db.select().from(s.posDailySales).where(and(eq(s.posDailySales.id, other.id))))[0].productId !== null, true, "ama kalemin kimliğiyle (M) bağlandı");
    });
  });

  test("Panelde ürün aç (siteden): ad hafızası yalnız aynı ayın ve şubenin eski kasa satırlarını bağlar; satır bu arada eşleştirilmişse ürün açılmaz", async () => {
    await setSwitch(SWITCH);
    await day("2026-12-01", [{ posName: "KARABUĞDAY SİMİT", qty: 4, revenue: 360, siteMenuId: "mnu-0600", slot: "M" }]);
    // Aynı adlı ürünsüz ModPOS satırları: Marina'nın aynı ayı (bağlanır), Marina'nın başka ayı ve Tuzla'nın aynı ayı (bağlanmaz)
    await db.insert(s.months).values([{ month: "2026-12", branchId: ASILPOS_SUBE }, { month: "2026-11", branchId: ASILPOS_SUBE }, { month: "2026-12", branchId: MODPOS_SUBE }]).onConflictDoNothing();
    const rows = await db
      .insert(s.salesLines)
      .values([
        { month: "2026-12", branchId: ASILPOS_SUBE, posName: "Karabuğday Simit", qty: 1, revenue: 90, isService: false, sortOrder: 1 },
        { month: "2026-11", branchId: ASILPOS_SUBE, posName: "Karabuğday Simit", qty: 1, revenue: 90, isService: false, sortOrder: 1 },
        { month: "2026-12", branchId: MODPOS_SUBE, posName: "Karabuğday Simit", qty: 1, revenue: 90, isService: false, sortOrder: 1 },
      ])
      .returning({ id: s.salesLines.id });
    await inMarina(async () => {
      const r = await sales.openSiteProductForSalesLine({ month: "2026-12", posName: "KARABUĞDAY SİMİT", slot: "M", siteMenuId: "mnu-0600", name: "Karabuğday Simit", categoryId: ids.cat, rows: [{ slot: "M", size: "Tek" }] });
      assert.equal(r.ok, true, JSON.stringify(r));
    });
    const [p] = await productsNamed("Karabuğday Simit");
    assert.deepEqual(
      (await Promise.all(rows.map((x) => lineOf(x.id)))).map((l) => l.productId),
      [p.id, null, null],
      "yalnız Marina'nın aynı ayı bağlandı",
    );
    // Satır bu arada başka ürüne eşleştirilmiş: ürün açılmaz, ad hafızası ezilmez
    await day("2026-12-05", [{ posName: "HİNDİ FÜMELİ SANDVİÇ", productId: ids.latteM, qty: 1, revenue: 350, siteMenuId: "mnu-0500", slot: "M" }]);
    await db.insert(s.posMappings).values({ posName: posMatchKey("HİNDİ FÜMELİ SANDVİÇ"), productId: ids.latteM, isService: false });
    const count = await productCount();
    await inMarina(async () => {
      const stale = await sales.openSiteProductForSalesLine({ month: "2026-12", posName: "HİNDİ FÜMELİ SANDVİÇ", slot: "M", siteMenuId: "mnu-0500", name: "Hindi Fümeli Sandviç", categoryId: ids.cat, rows: [{ slot: "M", size: "Tek" }] });
      assert.equal(stale.ok, false);
      if (!stale.ok) assert.match(stale.error, /değişmiş/);
    });
    assert.equal(await productCount(), count, "ürün açılmadı");
    assert.equal((await mapping("HİNDİ FÜMELİ SANDVİÇ")).productId, ids.latteM, "hafıza ezilmedi");
  });
});
