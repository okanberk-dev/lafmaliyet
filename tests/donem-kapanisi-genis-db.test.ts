// Dönem kapanışının genişlemesi (L7; docs/DONEM-KAPANISI.md › Kapalı aya yazım) gerçek Postgres'te: kapalı aya panelden
// stok sayımı, satış ay bilgisi ve satırı, kapalı gün işareti yazılmaz (iletisi dönemi açmayı söyler); açık ayda aynı
// yazımlar geçer. Kasanın imzalı gün paketi (AsilPOS) bu kilide bağlı değildir (kaynak denetimi).
//
// Kendi geçici veritabanını açar (DONEM_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: DONEM_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/donem-kapanisi-genis-db.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.DONEM_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_donem_genis_${process.pid}`;
const CLOSED = "2026-10";
const OPEN = "2026-11";

describe("dönem kapanışı: kapalı aya panel yazımı", { skip: !SERVER_URL && "DONEM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let stock: typeof import("../src/server/actions/stock");
  let sales: typeof import("../src/server/actions/sales");
  let closedDays: typeof import("../src/server/actions/closed-days");
  let ingredientId = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "donem-genis-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Okan", passwordHash: "x", role: "admin" }).returning();
    const user = async () => ({ ...a, role: "admin" as const });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: user, requireAdmin: user, getCurrentUser: user, ...dalCapabilities(user) });
    [{ id: ingredientId }] = await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "ml", packagePrice: 40, packageSize: 1000, countUnit: "LT" }).returning({ id: s.ingredients.id });
    // Ekim kapalı (Ayarlar › Dönem kapanışı'nın kaydı)
    await db.insert(s.integrationState).values({ key: "donem.kapali", value: { months: { [CLOSED]: { at: "2026-11-20T09:00:00Z", by: "Okan" } } } });
    stock = await import("../src/server/actions/stock");
    sales = await import("../src/server/actions/sales");
    closedDays = await import("../src/server/actions/closed-days");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const refused = (r: { ok: boolean; error?: string }) => assert.ok(!r.ok && /Ekim 2026 dönemi kapalı/.test(r.error ?? ""), JSON.stringify(r));

  test("kapalı ay: sayım, ay bilgisi, satış satırı ve kapalı gün reddedilir; hiçbir satır yazılmaz", async () => {
    refused(await stock.saveStockCounts(CLOSED, [{ ingredientId, qty: 5 }], "tuzla"));
    refused(await sales.saveMonthInfo({ month: CLOSED, openDays: 30, posRevenue: 100_000, discounts: 0, offRevenue: 0, note: null, branchId: "tuzla" } as never));
    refused(await sales.saveLine({ id: null, month: CLOSED, posName: "LATTE M", qty: 10, revenue: 1_200, branchId: "tuzla" }));
    refused(await closedDays.markClosedDay({ date: `${CLOSED}-15`, note: null, branchId: "tuzla" }));
    refused(await sales.createProductForSalesLine({ month: CLOSED, posName: "YENI KAHVE", lineId: null, name: "Yeni kahve", size: "M", categoryId: 1, price: 100 }));
    assert.equal((await db.select().from(s.products)).length, 0, "kapalı ayda ürün açılmadı");
    assert.equal((await db.select().from(s.stockCounts)).length, 0);
    assert.equal((await db.select().from(s.salesLines)).length, 0);
    assert.equal((await db.select().from(s.months)).length, 0);
  });

  test("açık ay: aynı yazımlar geçer", async () => {
    assert.equal((await stock.saveStockCounts(OPEN, [{ ingredientId, qty: 5 }], "tuzla")).ok, true);
    const line = await sales.saveLine({ id: null, month: OPEN, posName: "LATTE M", qty: 10, revenue: 1_200, branchId: "tuzla" });
    assert.equal(line.ok, true, JSON.stringify(line));
  });

  test("dönem yeniden açılınca (Ayarlar › Dönem kapanışı) aynı yazım geçer", async () => {
    await db.update(s.integrationState).set({ value: { months: {} } }).where(eq(s.integrationState.key, "donem.kapali"));
    assert.equal((await stock.saveStockCounts(CLOSED, [{ ingredientId, qty: 3 }], "tuzla")).ok, true);
  });

  test("yarış: açık yazım bitmeden ay kapanmaz; kapanış sürerken başlayan yazım kapanmış ayı görür", async () => {
    const period = await import("../src/server/closed-period");
    const periodActions = await import("../src/server/actions/closed-period");
    const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // 1) Yazım kilidi aldı (ay açık), henüz yazmadı: kapanış bekler, yazım biter, sonra kapanır
    const RACE = "2026-09";
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let checked!: () => void;
    const passed = new Promise<void>((r) => (checked = r));
    const writer = db.transaction(async (tx) => {
      await period.assertMonthOpen(tx, RACE);
      checked();
      await gate;
      await tx.insert(s.months).values({ month: RACE, branchId: "tuzla" }).onConflictDoNothing();
    });
    await passed;
    let closedAt = 0;
    const closing = periodActions.closePeriod(RACE).then((r) => ((closedAt = Date.now()), r));
    await tick(300);
    const waited = closedAt === 0;
    const wroteAt = Date.now();
    // Kilit yoksa da açık işlem bırakılır (test asılı kalmasın)
    release();
    await writer.catch(() => {});
    assert.ok(waited, "kapanış açık yazımı bekler");
    const closed = await closing;
    assert.equal(closed.ok, true, JSON.stringify(closed));
    assert.ok(closedAt >= wroteAt, "kapanış yazımdan sonra");
    assert.equal((await db.select().from(s.months).where(eq(s.months.month, RACE))).length, 1, "yazım geçti");

    // 2) Kapanış kilidi aldı, ayı kapattı, henüz bitmedi: o sırada başlayan sayım bekler ve kapanmış ayı görüp reddedilir
    const RACE2 = "2026-08";
    let release2!: () => void;
    const gate2 = new Promise<void>((r) => (release2 = r));
    let locked!: () => void;
    const holding = new Promise<void>((r) => (locked = r));
    const closer = db.transaction(async (tx) => {
      await period.lockClosedPeriodsForChange(tx);
      const p = await period.loadClosedPeriods(tx);
      await period.saveClosedPeriods(tx, { months: { ...p.months, [RACE2]: { at: new Date().toISOString(), by: "Okan" } } });
      locked();
      await gate2;
    });
    await holding;
    let doneAt = 0;
    const counting = stock.saveStockCounts(RACE2, [{ ingredientId, qty: 7 }], "tuzla").then((r) => ((doneAt = Date.now()), r));
    await tick(300);
    const waited2 = doneAt === 0;
    release2();
    await closer;
    assert.ok(waited2, "sayım süren kapanışı bekler");
    const r = await counting;
    assert.ok(!r.ok && /Ağustos 2026 dönemi kapalı/.test(r.error ?? ""), JSON.stringify(r));
    assert.equal((await db.select().from(s.stockCounts).where(eq(s.stockCounts.month, RACE2))).length, 0, "kapanmış aya sayım yazılmadı");
    assert.equal((await db.select().from(s.months).where(eq(s.months.month, RACE2))).length, 0, "ay satırı da açılmadı");
  });

  test("kapanış sınırsız beklemez: açık yazım kilidi tutarken \"Ayı kapat\" kısa sürede anlaşılır iletiyle düşer, yazımlar durmaz", async () => {
    const period = await import("../src/server/closed-period");
    const periodActions = await import("../src/server/actions/closed-period");
    const RACE = "2026-07";
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let checked!: () => void;
    const passed = new Promise<void>((r) => (checked = r));
    const writer = db.transaction(async (tx) => {
      await period.assertMonthOpen(tx, RACE);
      checked();
      await gate;
    });
    await passed;
    try {
      const t0 = Date.now();
      const closing = periodActions.closePeriod(RACE);
      // Kapanış beklerken başka bir yazım da kilidi alabilir (en çok kilit süresi kadar sıraya girer, sonsuza dek değil)
      const other = await db.transaction((tx) => period.assertMonthOpen(tx, "2026-06")).then(() => Date.now() - t0);
      const r = await closing;
      const took = Date.now() - t0;
      assert.ok(!r.ok && r.error === period.PERIOD_BUSY_TEXT, JSON.stringify(r));
      assert.ok(took < 9000, `kapanış ${took} ms'de düştü`);
      assert.ok(other < 9000, `öbür yazım ${other} ms bekledi`);
    } finally {
      release();
      await writer.catch(() => {});
    }
    const closed = Object.keys((await period.loadClosedPeriods(db)).months);
    assert.ok(!closed.includes(RACE), "ay kapanmadı");
  });

  test("ürünsüz AsilPOS satırlarının sonradan bağlanması kapalı ayın satırına dokunmaz", async () => {
    const { rematchPosSalesByName } = await import("../src/server/asilpos/rematch");
    // Ekim yeniden kapalı (önceki test dönemi açmıştı)
    await db.update(s.integrationState).set({ value: { months: { [CLOSED]: { at: "2026-11-20T09:00:00Z", by: "Okan" } } } }).where(eq(s.integrationState.key, "donem.kapali"));
    const [c] = await db.insert(s.categories).values({ name: "Kahveler (dönem testi)", sortOrder: 1 }).returning({ id: s.categories.id });
    const [p] = await db.insert(s.products).values({ name: "Filtre kahve", size: "M", categoryId: c.id }).returning({ id: s.products.id });
    await db.insert(s.posDailySales).values([
      { date: `${CLOSED}-12`, branchId: "tuzla", posName: "FILTRE KAHVE", qty: 1, revenue: 90 },
      { date: `${OPEN}-12`, branchId: "tuzla", posName: "FILTRE KAHVE", qty: 2, revenue: 180 },
    ]);
    const n = await db.transaction((tx) => rematchPosSalesByName(tx, "Filtre Kahve", { productId: p.id, isService: false }));
    assert.equal(n, 1, "yalnız açık ayın satırı");
    const rows = await db.select({ date: s.posDailySales.date, productId: s.posDailySales.productId }).from(s.posDailySales).where(eq(s.posDailySales.posName, "FILTRE KAHVE"));
    assert.deepEqual(rows.map((r) => [r.date.slice(0, 7), r.productId]).sort(), [
      [CLOSED, null],
      [OPEN, p.id],
    ]);
  });

  test("kaynak: kilit panel eylemlerinde; kasanın imzalı gün paketi ucu kilide bağlı değil", () => {
    const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    // Kilit yazımın kendi işleminde (ilk argüman işlem; tip de bunu ister): okuma ile yazım arasında ay kapanamaz
    for (const f of ["src/server/actions/stock.ts", "src/server/actions/sales.ts", "src/server/actions/cash-report.ts", "src/server/actions/closed-days.ts", "src/server/actions/cash-requests.ts", "src/app/panel/sayim/actions.ts", "src/server/actions/stok-defteri.ts", "src/server/actions/special-days.ts"]) {
      const src = read(f);
      assert.match(src, /await assertMonthOpen\(tx, /, f);
      assert.doesNotMatch(src, /assertMonthOpen\((?!tx, )/, f);
    }
    // Ayı kapatan, açan ve kapalı aya karar yazan işlem özel kilidi alır; kilit süresi dolarsa anlaşılır ileti
    const closer = read("src/server/actions/closed-period.ts");
    assert.equal(closer.match(/await lockClosedPeriodsForChange\(tx\);\n\s*const p = await loadClosedPeriods\(tx\);/g)?.length, 3);
    assert.equal(closer.match(/\}\)\.catch\(busy\);/g)?.length, 3);
    assert.match(read("src/server/closed-period.ts"), /set local lock_timeout/);
    // Kasa çekirdekleri kilidi kendi işleminde çağıranın kancasıyla alır (dış işlem yok: işlem içinde havuzdan ikinci bağlantı istenmez)
    for (const f of ["src/server/actions/cash-report.ts", "src/server/actions/cash-requests.ts", "src/server/actions/closed-days.ts"]) assert.doesNotMatch(read(f), /getDb\(\)\.transaction\(async \(tx\) => \{\s*await assertMonthOpen/, f);
    // Satışlar'dan ürün açma ve kasa isteklerinin her yolu kilitli (bağımsız inceleme, 4 Aralık)
    const salesSrc = read("src/server/actions/sales.ts");
    for (const fn of ["createProductForSalesLine", "openSiteProductForSalesLine"]) assert.match(salesSrc.slice(salesSrc.indexOf(`function ${fn}`), salesSrc.indexOf(`function ${fn}`) + 1500), /assertMonthOpen\(tx, data\.month\)/, fn);
    const reqSrc = read("src/server/actions/cash-requests.ts");
    assert.equal(reqSrc.match(/assertMonthOpen\(tx, /g)?.length, 4, "üç öneri ve onay");
    assert.doesNotMatch(read("src/app/api/pos/gun/route.ts"), /assertMonthOpen|assertPeriodOpen/);
    assert.doesNotMatch(read("src/server/cash/report-store.ts"), /assertMonthOpen/);
  });
});
