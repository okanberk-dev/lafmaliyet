// AsilPOS satışları aylık modele, gerçek Postgres'te (docs/ASILPOS.md › Günlük satış; denetim B08: E-08, E-33, E-34):
// geçiş günü boşken veri kümesi AsilPOS satırları varken de bayt bayt aynı (deneme günleri hiçbir
// hesaba girmez); geçiş günü seçilince geçiş ayında ModPOS listesi kendi son gününe kadar, AsilPOS geçiş gününden itibaren
// sayılır, sonraki ayda yalnız AsilPOS (yüklü ModPOS listesi sayılmaz), AsilPOS ayına sentetik kapsam; eski listenin
// kapsam kaydı (MK4-c: dosya yükleme kalktı, liste tests/helpers/eski-liste.ts ile kurulur; AsilPOS ayında elle satır
// yok); ürünsüz satırların sonradan
// bağlanması (site kalemi, POS adı eşleştirmesi, Satışlar ve Ayarlar eylemleri); AsilPOS satırı olan ürün silinmez.
// (Satış tahmininin denetimi tahminle birlikte 4 Kasım 2026'da kalktı.)
//
// AsilPOS'un şubesi Marina'dır (ASILPOS_BRANCH_ID): gün sonları, o şubenin ModPOS listesi (geçiş gününden önceki günler)
// ve kasa raporları Marina'nındır, testler o şubenin seçiminde çalışır (withBranchScope; panelde seçiciden Marina
// seçilmiş gibi). ModPOS'ta kalan şubenin (Tuzla) listesi her ay sayılır, AsilPOS onda hiç okunmaz.
//
// Ayarlar ve satış satırları veritabanında tektir: test kendi geçici veritabanını açar (ASILPOS_TEST_DATABASE_URL'in
// sunucusunda), migration'ları uygular, sonunda siler; öteki testlerin verisine dokunmaz.
//
// ASILPOS_TEST_DATABASE_URL verilmezse atlanır.
// Çalıştırma: ASILPOS_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/asilpos-satis-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, beforeEach, describe, mock, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES } from "../src/lib/branches";
import { createModel } from "../src/lib/calc/engine";
import { posMatchKey } from "../src/lib/calc/pos-paste";
import { parsePosDay } from "../src/lib/asilpos/day";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { eskiListeYaz } from "./helpers/eski-liste";
import { ASILPOS_SUBE, MODPOS_SUBE, seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.ASILPOS_TEST_DATABASE_URL;
const DB_NAME = `laffogato_asilpos_satis_${process.pid}`;
/** Testin "şimdi"si: 10 Aralık 2026 öğlen (Kasım geçiş ayı bitti, Aralık AsilPOS'tan sürüyor) */
const NOW = "2026-12-10T12:00:00+03:00";
const S = "2026-11-10";

describe("AsilPOS satışları aylık modele: veritabanında", { skip: !SERVER_URL && "ASILPOS_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let dataset: typeof import("../src/server/data/dataset");
  let sales: typeof import("../src/server/actions/sales");
  let products: typeof import("../src/server/actions/products");
  let history: typeof import("../src/server/data/product-history");
  let rematch: typeof import("../src/server/asilpos/rematch");
  let ingest: typeof import("../src/server/asilpos/ingest");
  let branchScope: typeof import("../src/server/branch-scope");
  /** AsilPOS'un şubesinin (Marina) seçiminde: veri kümesi, içe aktarma ve eşleştirme o şubeye bakar */
  const asilposTest = (name: string, fn: () => Promise<void>) => test(name, () => branchScope.withBranchScope(ASILPOS_SUBE, fn));
  /** Aynı okuma ModPOS'ta kalan şubenin (Tuzla) seçiminde */
  const inTuzla = <T>(fn: () => Promise<T>) => branchScope.withBranchScope(MODPOS_SUBE, fn);
  const ids = { cat: 0, desserts: 0, latteM: 0, latteL: 0, mocha: 0, tiramisu: 0, only: 0, milk: 0 };

  const at = (iso: string) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
  };
  const setSwitch = async (day: string | null) => {
    await db.delete(s.settings).where(eq(s.settings.key, "asilposGecisGunu"));
    if (day) await db.insert(s.settings).values({ key: "asilposGecisGunu", value: day });
  };
  const z = (zTotal: number, zNo = 1) => ({
    zNo,
    receipts: 10,
    zTotal,
    cash: zTotal,
    card: 0,
    mealCard: 0,
    online: 0,
    other: 0,
    offRevenue: 0,
    discounts: 0,
    openingCash: 0,
    cashOut: 0,
    countedCash: null,
    handedOver: 0,
    cashDiff: null,
  });
  /** AsilPOS günü doğrudan (imza ve gövde tests/asilpos-db.test.ts'te) */
  const day = async (date: string, zTotal: number, lines: { posName: string; productId?: number | null; qty: number; revenue: number; isService?: boolean; siteMenuId?: string | null; slot?: "M" | "L" | null }[]) => {
    await db.insert(s.posDayReports).values({ date, branchId: ASILPOS_SUBE, z: z(zTotal), payments: [], ikram: [], source: "asilpos" });
    if (lines.length) {
      await db.insert(s.posDailySales).values(
        lines.map((l) => ({ date, branchId: ASILPOS_SUBE, posName: l.posName, productId: l.productId ?? null, qty: l.qty, revenue: l.revenue, isService: l.isService ?? false, siteMenuId: l.siteMenuId ?? null, slot: l.slot ?? null })),
      );
    }
  };
  /** Kasa raporu ve ModPOS listesi; şube verilmezse AsilPOS'un şubesinde (Marina: geçiş gününden önce kasası ModPOS'tu) */
  const report = (date: string, zTotal: number, branchId: string = ASILPOS_SUBE) => db.insert(s.cashReports).values({ date, branchId, zTotal, cash: zTotal, submittedByName: "Ayşe" });
  const modpos = async (month: string, rows: { posName: string; productId?: number | null; qty: number; revenue: number }[], branchId: string = ASILPOS_SUBE) => {
    await db.insert(s.months).values({ month, branchId }).onConflictDoNothing();
    await db.insert(s.salesLines).values(rows.map((r, i) => ({ month, branchId, posName: r.posName, productId: r.productId ?? null, qty: r.qty, revenue: r.revenue, isService: false, sortOrder: i + 1 })));
  };
  const setCoverage = (value: Record<string, string>) =>
    db
      .insert(s.integrationState)
      .values({ key: "sales.coverage", value })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  const rowsOf = (posName: string) =>
    db
      .select({ date: s.posDailySales.date, productId: s.posDailySales.productId, isService: s.posDailySales.isService })
      .from(s.posDailySales)
      .where(eq(s.posDailySales.posName, posName))
      .orderBy(asc(s.posDailySales.date));
  /** Veri kümesinin JSON'u: "bayt bayt aynı" karşılaştırması */
  const snapshot = async () => JSON.stringify(await dataset.loadDataset());

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asilpos-satis-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const [u] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    stub(require.resolve("../src/server/auth/dal"), { requireAdmin: async () => ({ ...u, role: "admin" }), requireUser: async () => ({ ...u, role: "admin" }) });
    dataset = await import("../src/server/data/dataset");
    sales = await import("../src/server/actions/sales");
    products = await import("../src/server/actions/products");
    history = await import("../src/server/data/product-history");
    rematch = await import("../src/server/asilpos/rematch");
    ingest = await import("../src/server/asilpos/ingest");
    branchScope = await import("../src/server/branch-scope");
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    at(NOW);
    await db.execute(sql`TRUNCATE pos_daily_sales, pos_day_reports, sales_lines, pos_mappings, cash_reports, integration_state, activity_log, months RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM categories`);
    await db.execute(sql`DELETE FROM ingredients`);
    await setSwitch(null);
    const [c] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning();
    const [t] = await db.insert(s.categories).values({ name: "Tatlılar", sortOrder: 2 }).returning();
    ids.cat = c.id;
    ids.desserts = t.id;
    const product = async (categoryId: number, name: string, size: "M" | "L" | "Tek", siteMenuId: string | null = null, siteMenuSlot: "M" | "L" | null = null) =>
      (await db.insert(s.products).values({ categoryId, name, size, price: 200, siteMenuId, siteMenuSlot }).returning({ id: s.products.id }))[0].id;
    ids.latteM = await product(c.id, "Latte", "M", "mnu-0003", "M");
    ids.latteL = await product(c.id, "Latte", "L", "mnu-0003", "L");
    ids.mocha = await product(c.id, "Mocha", "Tek");
    ids.tiramisu = await product(t.id, "Tiramisu", "Tek");
    ids.only = await product(c.id, "Yalnız AsilPOS", "Tek");
    const [milk] = await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "gr", packagePrice: 100, packageSize: 1000, vatRate: 0.01 }).returning();
    ids.milk = milk.id;
    await db.insert(s.recipeItems).values({ productId: ids.latteM, ingredientId: milk.id, qty: 200 });
    // Ekim: ModPOS (ayın tamamı); Kasım: ModPOS listesi 1-9 Kasım (kapsam kaydı); Aralık'a eskiden yüklenmiş liste
    await modpos("2026-10", [
      { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 100, revenue: 20_000 },
      { posName: "TIRAMISU", productId: ids.tiramisu, qty: 10, revenue: 2_000 },
    ]);
    await modpos("2026-11", [
      { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 30, revenue: 6_000 },
      { posName: "PUMPKIN LATTE", qty: 2, revenue: 400 },
    ]);
    await modpos("2026-12", [{ posName: "LATTE MEDIUM", productId: ids.latteM, qty: 999, revenue: 199_800 }]);
    await setCoverage({ "2026-11": "2026-11-09" });
    // Kasa raporları: 1-9 Kasım (8 Kasım yok), 10 Kasım
    for (const d of ["01", "02", "03", "04", "05", "06", "07", "09", "10"]) await report(`2026-11-${d}`, 1_000);
    // AsilPOS: 8 Kasım deneme (geçiş gününden önce; raporu da yok), 10-12 Kasım, 1-3 Aralık
    await day("2026-11-08", 7_777, [{ posName: "LATTE MEDIUM", productId: ids.latteM, qty: 50, revenue: 10_000 }]);
    for (const d of ["2026-11-10", "2026-11-11", "2026-11-12"]) {
      await day(d, 2_500, [
        { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 10, revenue: 2_000 },
        { posName: "KARAOKE KİŞİ BAŞI", qty: 2, revenue: 400, isService: true },
        { posName: "PUMPKIN LATTE", qty: 1, revenue: 200 },
      ]);
    }
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      await day(d, 1_800, [
        { posName: "LATTE MEDIUM", productId: ids.latteM, qty: 5, revenue: 1_000 },
        { posName: "TIRAMISU", productId: ids.tiramisu, qty: 4, revenue: 800 },
      ]);
    }
  });

  afterEach(() => mock.timers.reset());

  asilposTest("geçiş günü boşken veri kümesi AsilPOS satırları varken de bayt bayt aynı", async () => {
    const withAsilpos = await snapshot();
    const ds = await dataset.loadDataset();
    assert.equal("asilposSales" in ds, false);
    assert.ok(ds.salesLines.every((l) => l.id > 0 && !l.asilpos), "yalnız sales_lines");
    assert.equal(ds.salesLines.length, 5, "Aralık'a yüklenmiş liste de bugünkü gibi sayılır");
    await db.execute(sql`TRUNCATE pos_daily_sales, pos_day_reports`);
    assert.equal(await snapshot(), withAsilpos);
  });

  asilposTest("geçiş günü seçilince: geçiş ayında liste 1-9 Kasım + AsilPOS 10 Kasım'dan, Aralık yalnız AsilPOS; deneme günü sayılmaz", async () => {
    await setSwitch(S);
    const ds = await dataset.loadDataset();
    const by = (month: string) => ds.salesLines.filter((l) => l.month === month).map((l) => [l.posName, l.qty, l.revenue, l.productId, l.isService, l.asilpos?.days ?? null]);
    assert.deepEqual(by("2026-10"), [
      ["LATTE MEDIUM", 100, 20_000, ids.latteM, false, null],
      ["TIRAMISU", 10, 2_000, ids.tiramisu, false, null],
    ]);
    assert.deepEqual(by("2026-11"), [
      ["LATTE MEDIUM", 30, 6_000, ids.latteM, false, null],
      ["PUMPKIN LATTE", 2, 400, null, false, null],
      // AsilPOS 10-12 Kasım (8 Kasım deneme: 50 latte sayılmaz), ciroya göre
      ["LATTE MEDIUM", 30, 6_000, ids.latteM, false, 3],
      ["KARAOKE KİŞİ BAŞI", 6, 1_200, null, true, 3],
      ["PUMPKIN LATTE", 3, 600, null, false, 3],
    ]);
    assert.deepEqual(by("2026-12"), [
      ["LATTE MEDIUM", 15, 3_000, ids.latteM, false, 3],
      ["TIRAMISU", 12, 2_400, ids.tiramisu, false, 3],
    ]);
    assert.ok(ds.salesLines.filter((l) => l.asilpos).every((l) => l.id < 0), "AsilPOS satırları eksi kimlikli");
    // Kapsam: Kasım'da son AsilPOS günü 12 Kasım, Aralık'ta 3 Aralık (Aralık'ın ModPOS kaydı yok sayılır)
    assert.deepEqual(
      ds.salesCoverage?.map((c) => [c.month, c.through]),
      [
        ["2026-11", "2026-11-12"],
        ["2026-12", "2026-12-03"],
      ],
    );
    // Ayların kaynağı (Satışlar'ın bandı)
    const months = ds.asilposSales?.months ?? [];
    assert.equal(ds.asilposSales?.switchDay, S);
    assert.equal(ds.asilposSales?.countFrom, S);
    const nov = months.find((m) => m.month === "2026-11");
    assert.deepEqual(nov && [nov.source, nov.from, nov.asilpos, nov.modpos, nov.modposZ, nov.gap, nov.overlap], [
      "gecis",
      S,
      { days: 3, last: "2026-11-12" },
      { lines: 2, revenue: 6_400, through: "2026-11-09", counted: true },
      8_000,
      null,
      null,
    ]);
    const dec = months.find((m) => m.month === "2026-12");
    assert.deepEqual(dec && [dec.source, dec.from, dec.modpos?.lines, dec.modpos?.counted], ["asilpos", "2026-12-01", 1, false]);
    // Model: karaoke payı hizmet satırlarından (KDV %20), AsilPOS'un latte'si reçeteye göre süt tüketir
    const model = createModel(ds);
    assert.equal(model.monthSales("2026-11").serviceRevenue, 1_200);
    assert.equal(model.ingredientUsage("2026-12").get(ids.milk), 15 * 200);
    assert.equal(model.ingredientUsage("2026-11").get(ids.milk), 60 * 200, "Eski kasa 30 + AsilPOS 30");
    assert.ok(model.salesMonths.includes("2026-12"));
    // Geçiş günü yalnız AsilPOS'un şubesinin kasasınındır (docs/ASILPOS.md › Şubeler). Tuzla seçiliyken geçiş günü yok
    // sayılır: AsilPOS hiç okunmaz, Tuzla'nın ModPOS listesi geçiş gününden sonraki ayda da sayılır
    await modpos("2026-12", [{ posName: "FILTRE", qty: 7, revenue: 700 }], MODPOS_SUBE);
    const tuzla = await inTuzla(() => dataset.loadDataset());
    assert.equal(tuzla.settings.asilposGecisGunu, null);
    assert.equal("asilposSales" in tuzla, false);
    assert.deepEqual(
      tuzla.salesLines.map((l) => [l.month, l.posName, l.qty, l.asilpos?.days ?? null]),
      [["2026-12", "FILTRE", 7, null]],
    );
    // "Tümü"de ayar geçerli, satırlar şube şube: Tuzla'nın Aralık listesi sayılır, Marina'nın Aralık listesi (999 latte)
    // sayılmaz, AsilPOS'un günleri sayılır
    const all = await branchScope.withBranchScope(ALL_BRANCHES, () => dataset.loadDataset());
    assert.equal(all.settings.asilposGecisGunu, S);
    assert.deepEqual(
      all.salesLines
        .filter((l) => l.month === "2026-12")
        .map((l) => [l.posName, l.qty, l.asilpos?.days ?? null])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      [
        ["FILTRE", 7, null],
        ["LATTE MEDIUM", 15, 3],
        ["TIRAMISU", 12, 3],
      ],
    );
    assert.equal(all.asilposSales?.countFrom, S, "sayım Marina'nın listesine göre: Tuzla'nın listesi AsilPOS'un başlangıcını değiştirmez");
  });

  asilposTest("Tümü'nün dönemi şube şube: Tuzla'nın listesi 2 Aralık'a kadarsa Marina'nın AsilPOS'u da 2 Aralık'a kadar, listesi yoksa ayın satırları sayılmaz (bulgu 62)", async () => {
    await setSwitch(S);
    // Aralık: iki şubenin kasa raporları 1-3 Aralık, Marina'nın AsilPOS günleri 1-3 Aralık (beforeEach), Tuzla'nın listesi
    // 2 Aralık'a kadar (kendi kaydı); Marina'nın eski Aralık listesi (999 latte) zaten sayılmaz
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      await report(d, 1_800);
      await report(d, 3_000, MODPOS_SUBE);
    }
    await modpos("2026-12", [{ posName: "FILTRE", qty: 7, revenue: 700 }], MODPOS_SUBE);
    await db.insert(s.integrationState).values({ key: "sales.coverage.sube", value: { [MODPOS_SUBE]: { "2026-12": "2026-12-02" } } });
    const decOf = (ds: Awaited<ReturnType<typeof dataset.loadDataset>>) =>
      ds.salesLines
        .filter((l) => l.month === "2026-12")
        .map((l) => [l.posName, l.qty, l.asilpos?.days ?? null])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));

    const all = await branchScope.withBranchScope(ALL_BRANCHES, () => dataset.loadDataset());
    assert.deepEqual(
      decOf(all),
      [
        ["FILTRE", 7, null],
        ["LATTE MEDIUM", 10, 2],
        ["TIRAMISU", 8, 2],
      ],
      "Marina'nın 3 Aralık'ı Tümü'de sayılmaz: Tuzla'nın listesi 2 Aralık'a kadar",
    );
    assert.equal(all.salesCoverage?.find((c) => c.month === "2026-12")?.through, "2026-12-02");
    assert.deepEqual(all.commonLists, [{ month: "2026-12", branch: "Tuzla", through: "2026-12-02" }]);
    // Dönem iki şubenin kasasıyla 2 Aralık'a kadar (önceden Marina'nın 3 Aralık'ı: Tuzla'nın iki günlük listesi üç günün
    // sabit gideriyle düşülüyordu)
    const lp = createModel(all).listPeriod("2026-12");
    assert.ok(lp, "kısa liste: dönem var");
    assert.deepEqual([lp.through, lp.openDays, lp.posRevenue, lp.short], ["2026-12-02", 2, 2 * (1_800 + 3_000), "Tuzla"]);
    const dec = all.asilposSales?.months.find((m) => m.month === "2026-12");
    assert.equal(dec?.held, undefined, "kesilen gün kasa raporunu bekleyen gün sayılmaz");
    // Marina seçiliyken Tuzla'nın listesine bakılmaz: AsilPOS'un üç günü
    const marina = await dataset.loadDataset();
    assert.deepEqual(decOf(marina), [
      ["LATTE MEDIUM", 15, 3],
      ["TIRAMISU", 12, 3],
    ]);
    assert.equal(marina.commonLists, undefined);

    // Tuzla'nın Aralık listesi silindi (kasa raporları duruyor): Tümü'de Aralık'ın ortak dönemi yok, satırları sayılmaz
    await db.delete(s.salesLines).where(and(eq(s.salesLines.month, "2026-12"), eq(s.salesLines.branchId, MODPOS_SUBE)));
    const none = await branchScope.withBranchScope(ALL_BRANCHES, () => dataset.loadDataset());
    assert.deepEqual(decOf(none), []);
    assert.deepEqual(none.commonLists, [{ month: "2026-12", branch: "Tuzla", through: null }]);
    assert.equal(none.salesCoverage?.find((c) => c.month === "2026-12"), undefined);
    // Satışlar bandı AsilPOS'un gelen günlerini yine söyler (Marina'nın özeti)
    assert.equal(none.asilposSales?.months.find((m) => m.month === "2026-12")?.asilpos?.days, 3);
  });

  asilposTest("süren ayda kasa raporu girilmemiş AsilPOS günü rapor girilince sayılır: liste ↔ POS cirosu aynı günlerle karşılaştırılır", async () => {
    at("2026-12-10T23:30:00+03:00");
    await setSwitch("2026-12-01");
    await db.execute(sql`TRUNCATE pos_daily_sales, pos_day_reports, cash_reports RESTART IDENTITY CASCADE`);
    for (let d = 1; d <= 9; d++) await report(`2026-12-${String(d).padStart(2, "0")}`, 2_000);
    for (let d = 1; d <= 10; d++) await day(`2026-12-${String(d).padStart(2, "0")}`, 2_000, [{ posName: "LATTE MEDIUM", productId: ids.latteM, qty: 10, revenue: 2_000 }]);
    const insights = await import("../src/lib/calc/insights");
    const asilposNotes = (await import("../src/lib/asilpos/sales")).asilposMonthNotes;
    const titles = (m: ReturnType<typeof createModel>) => insights.alerts(m, "2026-12").map((a) => a.title);
    // AsilPOS'un 10 Aralık'ı geldi, kasa raporu henüz yok: 1-9 Aralık sayılır, kasa dönemiyle aynı
    const ds = await dataset.loadDataset();
    const dec = () => ds.salesLines.filter((l) => l.month === "2026-12").map((l) => [l.posName, l.qty, l.revenue, l.asilpos?.days ?? null]);
    assert.deepEqual(dec(), [["LATTE MEDIUM", 90, 18_000, 9]]);
    assert.equal(ds.salesCoverage?.find((c) => c.month === "2026-12")?.through, "2026-12-09");
    const st = ds.asilposSales?.months.find((m) => m.month === "2026-12");
    assert.deepEqual([st?.asilpos, st?.held], [{ days: 10, last: "2026-12-10" }, { from: "2026-12-10", to: "2026-12-10" }]);
    assert.match(asilposNotes(st!, "2026-12-01").info.replace(/ /g, " "), /\(10 gün geldi, son gün 10 Aralık; 10 Aralık kasa raporu girilince sayılır\)/);
    const model = createModel(ds);
    assert.ok(!titles(model).includes("Satış listesi ile POS cirosu tutmuyor"), JSON.stringify(titles(model)));
    // Ertesi sabah rapor hâlâ girilmemiş: kasa dönemi düne kadar uzar, liste 1-9 Aralık dönemiyle karşılaştırılır
    at("2026-12-11T09:00:00+03:00");
    const morning = createModel(await dataset.loadDataset());
    assert.equal(morning.listPeriod("2026-12")?.through, "2026-12-09");
    assert.ok(!titles(morning).includes("Satış listesi ile POS cirosu tutmuyor"));
    // Rapor girilince 10 Aralık sayılır, bekleyen gün kalmaz
    await report("2026-12-10", 2_000);
    const done = await dataset.loadDataset();
    assert.deepEqual(done.salesLines.filter((l) => l.month === "2026-12").map((l) => [l.qty, l.asilpos?.days ?? null]), [[100, 10]]);
    assert.equal(done.asilposSales?.months.find((m) => m.month === "2026-12")?.held, undefined);
    assert.ok(!titles(createModel(done)).includes("Satış listesi ile POS cirosu tutmuyor"));
    assert.equal(done.asilposSales?.months.find((m) => m.month === "2026-12")?.missing, undefined);
    // Kasa raporu olan ama AsilPOS gün sonu gelmemiş gün Satışlar'ın ve Genel bakış'ın uyarısı olur
    await db.delete(s.posDayReports).where(eq(s.posDayReports.date, "2026-12-05"));
    await db.delete(s.posDailySales).where(eq(s.posDailySales.date, "2026-12-05"));
    const gap = (await dataset.loadDataset()).asilposSales?.months.find((m) => m.month === "2026-12");
    assert.deepEqual(gap?.missing, ["2026-12-05"]);
    assert.match(asilposNotes(gap!, "2026-12-01").warnings[0], /^1 günün AsilPOS gün sonu gelmedi, kasa raporu var: 5 Aralık\./);
  });

  asilposTest("geçiş ayına sonradan ayın tamamının listesi yüklendiyse AsilPOS'un o ayki günleri sayılmaz (çift sayım yok)", async () => {
    await setSwitch(S);
    await setCoverage({});
    const ds = await dataset.loadDataset();
    assert.equal(ds.asilposSales?.countFrom, "2026-12-01");
    assert.deepEqual(
      ds.salesLines.filter((l) => l.month === "2026-11").map((l) => [l.posName, l.asilpos ? "asilpos" : "modpos"]),
      [
        ["LATTE MEDIUM", "modpos"],
        ["PUMPKIN LATTE", "modpos"],
      ],
    );
    const nov = ds.asilposSales?.months.find((m) => m.month === "2026-11");
    assert.deepEqual([nov?.from, nov?.overlap], [null, { from: S, to: "2026-11-30" }]);
  });

  describe("AsilPOS'un başlangıcı Marina'nın kendi kapsam kaydından (ortak kayıt ayın tek, şubesiz kaydı)", () => {
    const G = "2026-11-22";
    const marinaList = [
      { posName: "LATTE MEDIUM", qty: 30, revenue: 6_000 },
      { posName: "PUMPKIN LATTE", qty: 2, revenue: 400 },
    ];
    const tuzlaList = [{ posName: "TUZLA FILTRE", qty: 500, revenue: 100_000 }];
    const stored = async (key: string) => (await db.select().from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value;
    /** Marina'nın Kasım'ı: ModPOS ve AsilPOS satırları (gün sayısıyla), sayılan ilk gün, ayın ModPOS listesinin son günü */
    const marinaNovember = async () => {
      const ds = await dataset.loadDataset();
      const nov = ds.asilposSales?.months.find((m) => m.month === "2026-11");
      return {
        countFrom: ds.asilposSales?.countFrom,
        lines: ds.salesLines.filter((l) => l.month === "2026-11").map((l) => [l.posName, l.qty, l.revenue, l.asilpos?.days ?? null]),
        through: nov?.modpos?.through,
        overlap: nov?.overlap,
      };
    };
    const expected = {
      countFrom: G,
      lines: [
        ["LATTE MEDIUM", 30, 6_000, null],
        ["PUMPKIN LATTE", 2, 400, null],
        // AsilPOS 22–27 Kasım: 6 gün
        ["LATTE MEDIUM", 60, 12_000, 6],
      ],
      through: "2026-11-21",
      overlap: null,
    };

    beforeEach(async () => {
      // 28 Kasım: Kasım süren ay; Marina 22 Kasım'da AsilPOS'a geçti (ModPOS listesi 13–21 Kasım)
      at("2026-11-28T12:00:00+03:00");
      await setSwitch(G);
      await db.execute(sql`TRUNCATE pos_daily_sales, pos_day_reports, sales_lines, cash_reports, integration_state, months RESTART IDENTITY CASCADE`);
      for (let d = 22; d <= 27; d++) await day(`2026-11-${d}`, 2_000, [{ posName: "LATTE MEDIUM", productId: ids.latteM, qty: 10, revenue: 2_000 }]);
    });

    asilposTest("Tuzla aynı aya 27 Kasım'a kadar yükleyince AsilPOS yine 22 Kasım'dan sayılır; Tuzla seçiliyken liste Tuzla'nın kendi son günüyle", async () => {
      const marina = await eskiListeYaz(db, { month: "2026-11", lines: marinaList, branchId: ASILPOS_SUBE, through: "2026-11-21" });
      assert.ok(marina.ok, JSON.stringify(marina));
      assert.deepEqual(await marinaNovember(), expected, "Marina'nın yüklemesinden sonra");
      // Tuzla (ModPOS'ta kalan şube) Kasım listesini 27 Kasım'a kadar yükler: ortak kayıt 27 Kasım olur
      const tuzla = await eskiListeYaz(db, { month: "2026-11", lines: tuzlaList, branchId: MODPOS_SUBE, through: "2026-11-27" });
      assert.ok(tuzla.ok, JSON.stringify(tuzla));
      assert.deepEqual(await stored("sales.coverage"), { "2026-11": "2026-11-27" }, "ortak kayıt son yükleyenin");
      assert.deepEqual(await marinaNovember(), expected, "Marina'nın AsilPOS'u 22–27 Kasım sayılmaya devam eder");
      // "Tümü"de de sınır Marina'nın listesi
      const all = await branchScope.withBranchScope(ALL_BRANCHES, () => dataset.loadDataset());
      assert.equal(all.asilposSales?.countFrom, G);
      assert.deepEqual(
        all.salesLines.filter((l) => l.month === "2026-11" && l.asilpos).map((l) => [l.posName, l.qty, l.asilpos?.days]),
        [["LATTE MEDIUM", 60, 6]],
      );
      // Marina listesini yeniden yükler: ortak kayıt 21 Kasım olur, Tuzla seçiliyken listenin son günü yine Tuzla'nınki
      assert.ok((await eskiListeYaz(db, { month: "2026-11", lines: marinaList, branchId: ASILPOS_SUBE, through: "2026-11-21" })).ok);
      assert.deepEqual(await stored("sales.coverage"), { "2026-11": "2026-11-21" });
      const tuzlaView = await inTuzla(() => dataset.loadDataset());
      assert.deepEqual(
        tuzlaView.salesCoverage?.map((c) => [c.month, c.through]),
        [["2026-11", "2026-11-27"]],
        "Tuzla'nın listesi 27 Kasım'a kadar (Marina'nın 21 Kasım'ı değil)",
      );
      // İçe aktarma kartının "… tarihine kadar"ı yazılan şubenin listesinden: "Tümü"de içe aktarma Tuzla'ya yazar, gün
      // Tuzla'nın 27 Kasım'ı (Marina'nın 21 Kasım'ı da, son yükleyenin ortak kaydı da değil); şube seçiliyken şubenin kendisi
      const allAfter = await branchScope.withBranchScope(ALL_BRANCHES, () => dataset.loadDataset());
      assert.deepEqual(allAfter.writeCoverage, { "2026-11": "2026-11-27" }, "Tümü: yazılan şube Tuzla");
      assert.deepEqual((await dataset.loadDataset()).writeCoverage, { "2026-11": "2026-11-21" }, "Marina seçiliyken Marina'nın kaydı");
      assert.deepEqual(tuzlaView.writeCoverage, { "2026-11": "2026-11-27" }, "Tuzla seçiliyken Tuzla'nın kaydı");
    });

    asilposTest("Tuzla Kasım'ın tamamını Aralık'ta yükleyince (ortak kayıttan Kasım silinir) Marina'nın AsilPOS'u yine 22 Kasım'dan", async () => {
      assert.ok((await eskiListeYaz(db, { month: "2026-11", lines: marinaList, branchId: ASILPOS_SUBE, through: "2026-11-21" })).ok);
      at("2026-12-05T12:00:00+03:00");
      const tuzla = await eskiListeYaz(db, { month: "2026-11", lines: tuzlaList, branchId: MODPOS_SUBE });
      assert.ok(tuzla.ok, JSON.stringify(tuzla));
      assert.equal(tuzla.through, null, "biten ay: ayın tamamı");
      assert.deepEqual(await stored("sales.coverage"), {}, "ortak kayıttan Kasım silindi");
      assert.deepEqual(await marinaNovember(), expected);
    });

    asilposTest("bu değişiklikten önce yüklenmiş liste (yalnız ortak kayıt): öteki şubenin yüklemesi ortak kaydı ezmeden önce Marina'nın son gününü onun kaydına yazar", async () => {
      // Marina'nın listesi eskiden yüklendi: şube kaydı yok, ortak kayıt 21 Kasım
      await modpos("2026-11", marinaList);
      await setCoverage({ "2026-11": "2026-11-21" });
      assert.deepEqual(await marinaNovember(), expected, "eski kayıtta ortak kayıt okunur");
      // Tuzla süren ayda yükler: Marina'nın 21 Kasım'ı onun kendi kaydına geçer
      assert.ok((await eskiListeYaz(db, { month: "2026-11", lines: tuzlaList, branchId: MODPOS_SUBE, through: "2026-11-27" })).ok);
      assert.deepEqual(await stored("sales.coverage.sube"), { [ASILPOS_SUBE]: { "2026-11": "2026-11-21" }, [MODPOS_SUBE]: { "2026-11": "2026-11-27" } });
      assert.deepEqual(await marinaNovember(), expected);
      // Aralık'ta ayın tamamını yeniden yükler: Marina'nın kaydı değişmez
      at("2026-12-05T12:00:00+03:00");
      assert.ok((await eskiListeYaz(db, { month: "2026-11", lines: tuzlaList, branchId: MODPOS_SUBE })).ok);
      assert.deepEqual(await stored("sales.coverage.sube"), { [ASILPOS_SUBE]: { "2026-11": "2026-11-21" }, [MODPOS_SUBE]: { "2026-11": null } });
      assert.deepEqual(await marinaNovember(), expected);
    });
  });

  asilposTest("elle satır: AsilPOS ayında yazılmaz (eski kasa ürün listesi yüklemesi MK4-c'de kalktı)", async () => {
    await setSwitch(S);
    const add = await sales.saveLine({ id: null, month: "2026-12", posName: "ESPRESSO", qty: 1, revenue: 100 });
    assert.equal(add.ok, false);
    assert.match(!add.ok ? add.error : "", /^Aralık 2026 AsilPOS'tan geliyor/);
  });

  asilposTest("bant: geçiş ayının listesinin günlerinin Z'si ve indirimi yalnız listenin şubesinin kasa raporlarından (Marina Kasım)", async () => {
    // Marina 22 Kasım'da AsilPOS'a geçti; ModPOS günleri 13–21 Kasım (hesap sözleşmesi §6): Z 27.348,75, indirim 2.066,25
    const marina = 22;
    await setSwitch(`2026-11-${marina}`);
    await db.execute(sql`TRUNCATE cash_reports RESTART IDENTITY CASCADE`);
    const days: [number, number, number][] = [
      [13, 390, 0],
      [14, 3311, 249],
      [15, 5753, 517],
      [16, 2670, 0],
      [17, 1641.25, 153.75],
      [18, 2419.25, 315.75],
      [19, 2535.75, 204.25],
      [20, 4008, 397],
      [21, 4620.5, 229.5],
    ];
    for (const [d, zTotal, discounts] of days) {
      await db.insert(s.cashReports).values({ date: `2026-11-${d}`, branchId: ASILPOS_SUBE, zTotal, cash: zTotal, discounts, submittedByName: "Ayşe" });
      // Tuzla'nın aynı günlerdeki raporu Marina'nın listesinin Z'sine girmez (eskiden girip uyarıyı saklıyordu)
      await report(`2026-11-${d}`, 5_000, MODPOS_SUBE);
    }
    // Marina'nın Kasım listesi 21 Kasım'a kadar (liste indirim öncesidir: 29.415,00 = Z + indirim)
    const ok = await eskiListeYaz(db, {
      month: "2026-11",
      lines: [
        { posName: "LATTE MEDIUM", qty: 100, revenue: 20_000 },
        { posName: "TIRAMISU", qty: 47, revenue: 9_415 },
      ],
      branchId: ASILPOS_SUBE,
      through: "2026-11-21",
    });
    assert.ok(ok.ok, JSON.stringify(ok));
    // Bant (veri kümesi): listenin günlerinin Z'si ve indirimi Marina'nın raporlarından
    const ds = await dataset.loadDataset();
    const nov = ds.asilposSales?.months.find((m) => m.month === "2026-11");
    assert.deepEqual([nov?.modposZ, nov?.modposDiscounts], [27_348.75, 2_066.25]);
  });

  asilposTest("geçiş ayının ilk elle satırı eski kasa ürün listesini geçiş gününden önceki güne kadar başlatır: AsilPOS günleri hesaptan düşmez", async () => {
    await setSwitch(S);
    // Kasım'ın listesi yok (yüklenmedi ya da "Ayı temizle"): AsilPOS 10 Kasım'dan sayılıyor
    await db.delete(s.salesLines).where(eq(s.salesLines.month, "2026-11"));
    await setCoverage({});
    const before = await dataset.loadDataset();
    assert.equal(before.asilposSales?.countFrom, S);
    const add = await sales.saveLine({ id: null, month: "2026-11", posName: "ESPRESSO", qty: 5, revenue: 500 });
    assert.ok(add.ok, JSON.stringify(add));
    const [cov] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "sales.coverage"));
    assert.deepEqual(cov.value, { "2026-11": "2026-11-09" }, "içe aktarmadaki kural: en çok geçiş gününden önceki gün");
    const ds = await dataset.loadDataset();
    assert.equal(ds.asilposSales?.countFrom, S, "AsilPOS'un Kasım günleri sayılmaya devam eder");
    assert.deepEqual(
      ds.salesLines.filter((l) => l.month === "2026-11").map((l) => [l.posName, l.asilpos ? "asilpos" : "modpos"]),
      [
        ["ESPRESSO", "modpos"],
        ["LATTE MEDIUM", "asilpos"],
        ["KARAOKE KİŞİ BAŞI", "asilpos"],
        ["PUMPKIN LATTE", "asilpos"],
      ],
    );
    assert.equal(createModel(ds).ingredientUsage("2026-11").get(ids.milk), 30 * 200);
    // Listesi olan aya eklenen satır kapsamı değiştirmez (kullanıcının seçtiği son gün kalır)
    await setCoverage({ "2026-11": "2026-11-05" });
    assert.ok((await sales.saveLine({ id: null, month: "2026-11", posName: "MOCHA", qty: 1, revenue: 100 })).ok);
    const [cov2] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "sales.coverage"));
    assert.deepEqual(cov2.value, { "2026-11": "2026-11-05" });
  });

  asilposTest("Satışlar'da AsilPOS'un hizmet işaretli ya da sitenin bağlı kalemiyle gelen satırı başka ürüne bağlanmaz (sonraki gün sonu geri alırdı)", async () => {
    await setSwitch(S);
    const push = async (date: string, zNo: number, lines: { posName: string; siteMenuId?: string | null; slot?: "M" | "L" | null; qty: number; revenue: number; isService?: boolean }[]) => {
      const parsed = parsePosDay(
        JSON.stringify({
          version: 1,
          source: "asilpos",
          date,
          z: z(lines.reduce((a, l) => a + l.revenue, 0), zNo),
          lines: lines.map((l) => ({ siteMenuId: null, slot: null, isService: false, ...l })),
          ikram: [],
          payments: [],
        }),
        new Date(NOW),
      );
      assert.ok(parsed.ok);
      assert.equal((await ingest.storePosDay(db, parsed.data, new Date(NOW), "marina")).ok, true);
    };
    await push("2026-12-05", 205, [
      { posName: "LATTE ORTA", siteMenuId: "mnu-0003", slot: "M", qty: 10, revenue: 2_000 },
      { posName: "KARAOKE SAAT", qty: 1, revenue: 500, isService: true },
    ]);
    assert.deepEqual((await rowsOf("LATTE ORTA")).map((x) => x.productId), [ids.latteM]);
    const moved = await sales.matchAsilposName({ month: "2026-12", posName: "LATTE ORTA", productId: ids.mocha, isService: false, current: { productId: ids.latteM, isService: false } });
    assert.equal(moved.ok, false);
    assert.match(!moved.ok ? moved.error : "", /sitenin kalemiyle geliyor ve Latte · M ürününe bağlı; .*Ürünler › Site menüsü/);
    const cleared = await sales.matchAsilposName({ month: "2026-12", posName: "LATTE ORTA", productId: null, isService: false, current: { productId: ids.latteM, isService: false } });
    assert.equal(cleared.ok, false, "eşleşmeyi kaldırmak da kalıcı olmaz");
    const service = await sales.matchAsilposName({ month: "2026-12", posName: "KARAOKE SAAT", productId: ids.mocha, isService: false, current: { productId: null, isService: true } });
    assert.equal(service.ok, false);
    assert.match(!service.ok ? service.error : "", /hizmet \(karaoke\) olarak geliyor/);
    // Hiçbir şey değişmedi: satırlar, ad hafızası
    assert.deepEqual((await rowsOf("LATTE ORTA")).map((x) => x.productId), [ids.latteM]);
    assert.deepEqual((await rowsOf("KARAOKE SAAT")).map((x) => [x.productId, x.isService]), [[null, true]]);
    assert.equal((await db.select().from(s.posMappings)).length, 0);
    // Bağlı kalemin kendi ürünü seçilirse ret yok; adla bağlanan satır kalıcı: sonraki gün sonu ve düzeltme gönderimi aynı ürüne yazar
    assert.ok((await sales.matchAsilposName({ month: "2026-12", posName: "LATTE ORTA", productId: ids.latteM, isService: false, current: { productId: ids.latteM, isService: false } })).ok);
    await push("2026-12-06", 206, [{ posName: "SAHLEP", qty: 1, revenue: 150 }]);
    assert.ok((await sales.matchAsilposName({ month: "2026-12", posName: "SAHLEP", productId: ids.mocha, isService: false, current: { productId: null, isService: false } })).ok);
    await push("2026-12-07", 207, [{ posName: "SAHLEP", qty: 2, revenue: 300 }]);
    await push("2026-12-06", 206, [{ posName: "SAHLEP", qty: 1, revenue: 150 }]);
    assert.deepEqual((await rowsOf("SAHLEP")).map((x) => x.productId), [ids.mocha, ids.mocha]);
  });

  asilposTest("POS-KİMLİK: panelin satış kalemiyle gelen satır Satışlar'da başka ürüne bağlanmaz; boysuz satır M'ye gitmez; HİZMET kararı kalıcı", async () => {
    await setSwitch(S);
    const push = async (date: string, zNo: number, lines: { posName: string; slot?: "M" | "L" | null; saleItemId?: number; isAddon?: boolean; qty: number; revenue: number }[]) => {
      const parsed = parsePosDay(
        JSON.stringify({
          version: 1,
          source: "asilpos",
          date,
          z: z(lines.reduce((a, l) => a + l.revenue, 0), zNo),
          lines: lines.map((l) => ({ siteMenuId: null, slot: null, isService: false, ...l })),
          ikram: [],
          payments: [],
        }),
        new Date(NOW),
      );
      assert.ok(parsed.ok);
      assert.equal((await ingest.storePosDay(db, parsed.data, new Date(NOW), "marina")).ok, true);
    };
    // Panel kaynaklı, siteye bağsız iki boylu kalem
    const [item] = await db.insert(s.saleItems).values({ name: "Panel Latte", origin: "panel" }).returning({ id: s.saleItems.id });
    const row = async (size: "M" | "L") =>
      (await db.insert(s.products).values({ categoryId: ids.cat, name: "Panel Latte", size, price: 200, saleItemId: item.id }).returning({ id: s.products.id }))[0].id;
    const pm = await row("M");
    const pl = await row("L");
    await push("2026-12-05", 305, [
      { posName: "PANEL LATTE ORTA", slot: "M", saleItemId: item.id, qty: 3, revenue: 600 },
      { posName: "PANEL LATTE BÜYÜK", slot: "L", saleItemId: item.id, qty: 2, revenue: 500 },
      // Bugünkü kasa bağsız üründe boy yazmaz: boysuz satır kalemle bulunmaz (L satışı M'ye yazılmaz), ürünsüz kalır
      { posName: "PANEL LATTE BOYSUZ", saleItemId: item.id, qty: 1, revenue: 250 },
    ]);
    assert.deepEqual((await rowsOf("PANEL LATTE ORTA")).map((x) => x.productId), [pm]);
    assert.deepEqual((await rowsOf("PANEL LATTE BÜYÜK")).map((x) => x.productId), [pl]);
    assert.deepEqual((await rowsOf("PANEL LATTE BOYSUZ")).map((x) => x.productId), [null]);
    // Kalemle gelen satırı başka ürüne bağlamak ya da eşleşmeyi kaldırmak reddedilir; düzeltmenin yeri söylenir, hafızaya yazılmaz
    const moved = await sales.matchAsilposName({ month: "2026-12", posName: "PANEL LATTE BÜYÜK", productId: pm, isService: false, current: { productId: pl, isService: false } });
    assert.equal(moved.ok, false);
    assert.match(!moved.ok ? moved.error : "", /panelin satış kalemiyle geliyor ve Panel Latte · L ürününe bağlı; .*Ürünler'de kalemin satırını/);
    const cleared = await sales.matchAsilposName({ month: "2026-12", posName: "PANEL LATTE BÜYÜK", productId: null, isService: false, current: { productId: pl, isService: false } });
    assert.equal(cleared.ok, false, "eşleşmeyi kaldırmak da kalıcı olmaz");
    assert.deepEqual((await rowsOf("PANEL LATTE BÜYÜK")).map((x) => x.productId), [pl]);
    assert.equal((await db.select().from(s.posMappings)).length, 0);
    // Kalemin kendi ürünü seçilirse ret yok
    assert.ok((await sales.matchAsilposName({ month: "2026-12", posName: "PANEL LATTE BÜYÜK", productId: pl, isService: false, current: { productId: pl, isService: false } })).ok);
    // Boysuz satır kalemle bulunmadığı için adla bağlanabilir ve kalıcıdır: düzeltme gönderimi aynı ürüne yazar
    assert.ok((await sales.matchAsilposName({ month: "2026-12", posName: "PANEL LATTE BOYSUZ", productId: pl, isService: false, current: { productId: null, isService: false } })).ok);
    // Siteye bağsız kalem satırını HİZMET yapmak kalıcıdır: adın HİZMET eşleştirmesi kalem adımını atlatır
    assert.ok((await sales.matchAsilposName({ month: "2026-12", posName: "PANEL LATTE ORTA", productId: null, isService: true, current: { productId: pm, isService: false } })).ok);
    await push("2026-12-05", 305, [
      { posName: "PANEL LATTE ORTA", slot: "M", saleItemId: item.id, qty: 3, revenue: 600 },
      { posName: "PANEL LATTE BÜYÜK", slot: "L", saleItemId: item.id, qty: 2, revenue: 500 },
      { posName: "PANEL LATTE BOYSUZ", saleItemId: item.id, qty: 1, revenue: 250 },
    ]);
    assert.deepEqual((await rowsOf("PANEL LATTE ORTA")).map((x) => [x.productId, x.isService]), [[null, true]]);
    assert.deepEqual((await rowsOf("PANEL LATTE BÜYÜK")).map((x) => x.productId), [pl]);
    assert.deepEqual((await rowsOf("PANEL LATTE BOYSUZ")).map((x) => x.productId), [pl]);
  });

  asilposTest("sonradan eşleştirme: POS adı (Satışlar'ın eski kasa satırı ya da AsilPOS adı) ve site kalemi ürünsüz satırları yeniden gönderimsiz bağlar", async () => {
    await setSwitch(S);
    // ModPOS satırının eşleştirmesi: aynı adlı ürünsüz AsilPOS satırları her ayda (deneme günü dahil) bağlanır
    await day("2026-11-07", 100, [{ posName: "Pumpkin  latte", qty: 1, revenue: 200 }]);
    const [line] = await db.select().from(s.salesLines).where(and(eq(s.salesLines.month, "2026-11"), eq(s.salesLines.posName, "PUMPKIN LATTE")));
    const r = await sales.setLineMatch(line.id, ids.mocha, false);
    assert.ok(r.ok);
    assert.deepEqual(
      (await rowsOf("PUMPKIN LATTE")).map((x) => x.productId),
      [ids.mocha, ids.mocha, ids.mocha],
    );
    assert.equal((await rowsOf("Pumpkin  latte"))[0].productId, ids.mocha, "büyük / küçük harf ve boşluk farkı yok");
    // Bağlı satırın ürünü değişmez
    assert.ok((await rowsOf("LATTE MEDIUM")).every((x) => x.productId === ids.latteM));

    // Satışlar'da AsilPOS satırı: o ayın bu adlı satırları seçilene geçer, hafıza yazılır, başka aydaki ürünsüzler bağlanır
    await day("2026-12-04", 100, [{ posName: "CHAI", qty: 1, revenue: 100 }]);
    await day("2026-11-20", 100, [{ posName: "CHAI", qty: 1, revenue: 100 }]);
    const m = await sales.matchAsilposName({ month: "2026-12", posName: "CHAI", productId: ids.latteL, isService: false, current: { productId: null, isService: false } });
    assert.deepEqual(m, { ok: true, data: { days: 1, others: 1 } });
    assert.deepEqual((await rowsOf("CHAI")).map((x) => x.productId), [ids.latteL, ids.latteL]);
    const [mapping] = await db.select().from(s.posMappings).where(eq(s.posMappings.posName, "CHAI"));
    assert.deepEqual([mapping.productId, mapping.isService], [ids.latteL, false]);
    // Eşleşmeyi kaldırmak: o ayın satırları ürünsüz, hafızadan silinir; öteki ayın satırı kalır
    const off = await sales.matchAsilposName({ month: "2026-12", posName: "CHAI", productId: null, isService: false, current: { productId: ids.latteL, isService: false } });
    assert.ok(off.ok);
    assert.deepEqual((await rowsOf("CHAI")).map((x) => x.productId), [ids.latteL, null]);
    assert.equal((await db.select().from(s.posMappings).where(eq(s.posMappings.posName, "CHAI"))).length, 0);
    // Ayarlar kartının eşleşmeyen adı (ay yok): yalnız ürünsüzler, HİZMET de olur
    const card = await sales.matchAsilposName({ month: null, posName: "chai", productId: null, isService: true });
    assert.deepEqual(card, { ok: true, data: { days: 0, others: 1 } });
    assert.deepEqual((await rowsOf("CHAI")).map((x) => [x.productId, x.isService]), [
      [ids.latteL, false],
      [null, true],
    ]);
    assert.equal((await sales.matchAsilposName({ month: null, posName: "X", productId: null, isService: false })).ok, false, "ay yokken boş seçim");
    assert.equal((await sales.matchAsilposName({ month: "2026-12", posName: "CHAI", productId: null, isService: false })).ok, false, "satırın eşleşmesi olmadan kaldırma");
    assert.equal(
      (await sales.matchAsilposName({ month: "2026-12", posName: "YOK", productId: ids.mocha, isService: false, current: { productId: null, isService: false } })).ok,
      false,
      "o ayda satırı yok",
    );
    // Aynı ad ayın günlerinde iki ürüne bağlı (ör. eşleştirme ay içinde değişti): tıklanan ay toplamının satırları ve aynı
    // adlı ürünsüzler değişir, öteki ürüne bağlı günler değişmez (ModPOS satırının eşleştirmesi gibi)
    await day("2026-12-07", 100, [{ posName: "COLD BREW", productId: ids.latteM, qty: 1, revenue: 100 }]);
    await day("2026-12-08", 100, [{ posName: "COLD BREW", productId: ids.latteL, qty: 1, revenue: 100 }]);
    await day("2026-12-09", 100, [{ posName: "COLD BREW", qty: 1, revenue: 100 }]);
    await db.insert(s.posDailySales).values({ date: "2026-11-12", branchId: ASILPOS_SUBE, posName: "Cold  Brew", qty: 1, revenue: 100 });
    const cold = await sales.matchAsilposName({ month: "2026-12", posName: "COLD BREW", productId: ids.mocha, isService: false, current: { productId: ids.latteM, isService: false } });
    assert.deepEqual(cold, { ok: true, data: { days: 2, others: 1 } });
    const coldOf = async () =>
      new Map(
        (await db.select({ date: s.posDailySales.date, posName: s.posDailySales.posName, productId: s.posDailySales.productId }).from(s.posDailySales))
          .filter((x) => posMatchKey(x.posName) === "COLD BREW")
          .map((x) => [x.date, x.productId]),
      );
    assert.deepEqual(Object.fromEntries(await coldOf()), { "2026-11-12": ids.mocha, "2026-12-07": ids.mocha, "2026-12-08": ids.latteL, "2026-12-09": ids.mocha });
    // Kaldırmak yalnız tıklanan ay toplamını ürünsüz bırakır; öteki ay ve öteki ürün kalır
    const coldOff = await sales.matchAsilposName({ month: "2026-12", posName: "COLD BREW", productId: null, isService: false, current: { productId: ids.mocha, isService: false } });
    assert.deepEqual(coldOff, { ok: true, data: { days: 2, others: 0 } });
    assert.deepEqual(Object.fromEntries(await coldOf()), { "2026-11-12": ids.mocha, "2026-12-07": null, "2026-12-08": ids.latteL, "2026-12-09": null });
    const stale = await sales.matchAsilposName({ month: "2026-12", posName: "COLD BREW", productId: ids.mocha, isService: false, current: { productId: ids.latteM, isService: false } });
    assert.deepEqual(stale, { ok: false, error: "Bu AsilPOS satırı bu arada değişmiş; sayfayı yenileyin." });
    // Önerileri toplu uygulamak: yalnız hâlâ ürünsüz olan ad
    await day("2026-12-05", 100, [{ posName: "FLAT WHITE", qty: 2, revenue: 300 }]);
    const bulk = await sales.applyAsilposMatches("2026-12", [
      { posName: "FLAT WHITE", productId: ids.mocha },
      { posName: "LATTE MEDIUM", productId: ids.mocha },
    ]);
    assert.deepEqual(bulk, { ok: true, data: { applied: 1, skipped: 1 } });
    assert.equal((await rowsOf("FLAT WHITE"))[0].productId, ids.mocha);
    assert.ok((await rowsOf("LATTE MEDIUM")).every((x) => x.productId === ids.latteM), "bağlı ad atlanır");

    // Site kalemi: gün sonu kalemi ve boyu saklar; ürün sonra o kaleme bağlanınca satır bağlanır
    const parsed = parsePosDay(
      JSON.stringify({ version: 1, source: "asilpos", date: "2026-12-06", z: z(300, 7), lines: [{ posName: "SALEP", siteMenuId: "mnu-0099", slot: "M", qty: 1, revenue: 150, isService: false }], ikram: [], payments: [] }),
      new Date(NOW),
    );
    assert.ok(parsed.ok);
    assert.deepEqual(await ingest.storePosDay(db, parsed.data, new Date(NOW), "marina"), { ok: true, lines: 1, matched: 0, unmatched: ["SALEP"] });
    assert.equal((await rowsOf("SALEP"))[0].productId, null);
    await db.update(s.products).set({ siteMenuId: "mnu-0099", siteMenuSlot: "M" }).where(eq(s.products.id, ids.only));
    assert.equal(await rematch.rematchPosSalesBySite(db, [{ productId: ids.only, siteMenuId: "mnu-0099", slot: "M" }]), 1);
    assert.equal((await rowsOf("SALEP"))[0].productId, ids.only);
    assert.equal(await rematch.rematchPosSalesBySite(db, [{ productId: ids.mocha, siteMenuId: "mnu-0099", slot: "M" }]), 0, "bağlı satır değişmez");
  });

  asilposTest("Ayarlar › AsilPOS › Bağla ile öğrenilen yalnız-AsilPOS ad kasadaki (eski kasa) fiyat listesinde \"Kasada\" diye görünmez", async () => {
    // Geçiş günü boş (deneme): AsilPOS adı bir ürüne bağlanır, ad hafızası ModPOS'la ortak
    await day("2026-11-05", 300, [{ posName: "PUMPKIN CHAI LATTE", qty: 1, revenue: 300 }]);
    assert.ok((await sales.matchAsilposName({ month: null, posName: "PUMPKIN CHAI LATTE", productId: ids.mocha, isService: false })).ok);
    // Mocha'nın ModPOS adı da var (Ekim listesi), kasada fiyatı eski
    await modpos("2026-09", [{ posName: "MOCHA", productId: ids.mocha, qty: 1, revenue: 100 }]);
    await db.insert(s.posMappings).values({ posName: "MOCHA", productId: ids.mocha });
    // Hiçbir listede geçmeyen ad (ayı temizlenmiş liste) bugünkü gibi kalır
    await db.insert(s.posMappings).values({ posName: "MOCHA ESKI", productId: ids.mocha });
    // Kasa şube başına (pos_stale; şube kapsamı A3): okuyucular seçili şubenin (Marina) kasasına bakar
    await db.insert(s.posStale).values({ branchId: ASILPOS_SUBE, productId: ids.mocha, stalePrice: 180, staleSince: new Date(NOW) }).onConflictDoNothing();
    const staff = await import("../src/server/data/pos-staff");
    const prices = await import("../src/server/data/prices");
    assert.deepEqual((await staff.loadStaffPosList()).find((i) => i.productId === ids.mocha)?.posNames, ["MOCHA", "MOCHA ESKI"]);
    assert.deepEqual((await prices.loadPosChecklist()).find((i) => i.productId === ids.mocha)?.posNames, ["MOCHA", "MOCHA ESKI"]);
    // Ad bir ModPOS listesinde de geçerse kasada vardır
    await modpos("2026-08", [{ posName: "Pumpkin Chai  Latte", productId: ids.mocha, qty: 1, revenue: 100 }]);
    assert.deepEqual((await staff.loadStaffPosList()).find((i) => i.productId === ids.mocha)?.posNames, ["MOCHA", "MOCHA ESKI", "PUMPKIN CHAI LATTE"]);
  });

  asilposTest("silme engeli: yalnız AsilPOS günlük satırı olan ürün silinmez (bağ sessizce kopmaz)", async () => {
    await db.insert(s.posDailySales).values({ date: "2026-11-05", branchId: ASILPOS_SUBE, posName: "YALNIZ", productId: ids.only, qty: 1, revenue: 10 });
    const counts = await history.productHistoryCounts({ id: ids.only, siteMenuId: null, siteMenuSlot: null });
    assert.deepEqual(counts, { salesLines: 0, posDailySales: 1, waste: 0, priceChanges: 0, onlineMonths: 0 });
    const res = await products.deleteProduct(ids.only);
    assert.equal(res.ok, false);
    assert.match(!res.ok ? res.error : "", /^Bu ürünün 1 AsilPOS günlük satış satırı kaydı var/);
    assert.equal((await db.select().from(s.products).where(eq(s.products.id, ids.only))).length, 1);
    assert.equal((await rowsOf("YALNIZ"))[0].productId, ids.only);
    // Geçmişi olmayan ürün silinir
    const [fresh] = await db.insert(s.products).values({ categoryId: ids.cat, name: "Yeni", size: "Tek", price: 1 }).returning({ id: s.products.id });
    assert.equal((await products.deleteProduct(fresh.id)).ok, true);
    // Tek geçmişi AsilPOS ayına yüklenmiş (sayılmayan) ModPOS listesi: aylık model onu içermez, kart ve eylem aynı sayıyı
    // veritabanından alır (denetim B08 incelemesi)
    await setSwitch("2026-12-01");
    const [mocha] = await db.insert(s.products).values({ categoryId: ids.cat, name: "Mocha yalnız liste", size: "Tek", price: 1 }).returning({ id: s.products.id });
    await db.insert(s.salesLines).values({ month: "2026-12", branchId: ASILPOS_SUBE, posName: "MOCHA LİSTE", productId: mocha.id, qty: 3, revenue: 600, isService: false, sortOrder: 9 });
    assert.equal((await dataset.loadDataset()).salesLines.filter((l) => l.productId === mocha.id).length, 0, "model sayılmayan listeyi okumaz");
    assert.equal(await history.salesLinesCount(mocha.id), 1);
    const blocked = await products.deleteProduct(mocha.id);
    assert.match(!blocked.ok ? blocked.error : "", /^Bu ürünün 1 satış satırı kaydı var/);
  });

});
