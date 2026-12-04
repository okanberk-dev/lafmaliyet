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

  test("kaynak: kilit panel eylemlerinde; kasanın imzalı gün paketi ucu kilide bağlı değil", () => {
    const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    for (const f of ["src/server/actions/stock.ts", "src/server/actions/sales.ts", "src/server/actions/cash-report.ts", "src/server/actions/closed-days.ts", "src/server/actions/cash-requests.ts", "src/app/panel/sayim/actions.ts", "src/server/actions/stok-defteri.ts"]) assert.match(read(f), /await assertMonthOpen\(/, f);
    // Satışlar'dan ürün açma ve kasa isteklerinin her yolu kilitli (bağımsız inceleme, 4 Aralık)
    const salesSrc = read("src/server/actions/sales.ts");
    for (const fn of ["createProductForSalesLine", "openSiteProductForSalesLine"]) assert.match(salesSrc.slice(salesSrc.indexOf(`function ${fn}`), salesSrc.indexOf(`function ${fn}`) + 600), /assertMonthOpen\(data\.month\)/, fn);
    const reqSrc = read("src/server/actions/cash-requests.ts");
    assert.equal(reqSrc.match(/await assertMonthOpen\(/g)?.length, 4, "üç öneri ve onay");
    assert.doesNotMatch(read("src/app/api/pos/gun/route.ts"), /assertMonthOpen|assertPeriodOpen/);
    assert.doesNotMatch(read("src/server/cash/report-store.ts"), /assertMonthOpen/);
  });
});
