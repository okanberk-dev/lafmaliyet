// İçgörülerin yükleyicisi (AI1-a; src/server/data/icgoruler.ts) gerçek Postgres'te: şube seçimine uyar (Marina seçiliyken
// yalnız Marina, Tuzla seçiliyken Marina'nın içgörüsü yok, "Tümü"de şube adıyla), kasa satırlarından içgörü çıkar (art arda
// eksik kasa), veri yokken `veri: false`, online kanal seçiliyken null; yalnız okur (iş tablolarına yazmaz). Saf kurallar
// tests/icgoruler.test.ts.
//
// ICGORULER_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: ICGORULER_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/icgoruler-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { count, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { addDays } from "../src/lib/reminders";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.ICGORULER_TEST_DATABASE_URL;
const DB_NAME = `lm_icgoruler_${process.pid}`;

describe("içgörülerin yükleyicisi: veritabanında", { skip: !SERVER_URL && "ICGORULER_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let load: typeof import("../src/server/data/icgoruler").loadIcgoruler;
  let scope: typeof import("../src/server/branch-scope");
  const me = { id: 1, name: "Ali", role: "admin" as const };
  const now = new Date();
  const today = businessDate(now);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "icgoruler-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me, requireCan: async () => me });
    scope = await import("../src/server/branch-scope");
    load = (await import("../src/server/data/icgoruler")).loadIcgoruler;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const run = (branch: string) => scope.withBranchScope(branch, () => load({ now }));

  test("veri yokken veri: false ve içgörü yok; online kanal seçiliyken null", async () => {
    const r = await run("marina");
    assert.deepEqual([r?.veri, r?.items.length], [false, 0]);
    assert.equal(await run("online"), null);
  });

  test("Marina'da art arda 4 gün eksik kasa: Marina'da var, Tuzla'da yok, Tümü'nde şube adıyla; yükleyici yazmaz", async () => {
    for (let i = 1; i <= 4; i++) {
      await db.insert(s.cashReports).values({ date: addDays(today, -i), branchId: "marina", zTotal: 1000, cash: 1000, receipts: 20, cashDiff: -150, submittedByName: "Ayşe" });
    }
    await db.insert(s.cashReports).values({ date: addDays(today, -1), branchId: "tuzla", zTotal: 2000, cash: 2000, receipts: 40, cashDiff: 0, submittedByName: "Mert" });
    const before = (await db.select({ n: count() }).from(s.cashReports))[0].n;
    const marina = await run("marina");
    assert.equal(marina?.veri, true);
    const kasa = marina?.items.find((x) => x.tur === "kasa-farki");
    assert.ok(kasa, `Marina'da kasa farkı içgörüsü yok: ${JSON.stringify(marina?.items.map((x) => x.tur))}`);
    assert.match(kasa.baslik, /kasa 4 gün üst üste eksik çıktı/);
    const tuzla = await run("tuzla");
    assert.equal(tuzla?.items.some((x) => x.tur === "kasa-farki"), false, "Tuzla'da Marina'nın kasası yok");
    const tumu = await run(ALL_BRANCHES);
    const t = tumu?.items.find((x) => x.tur === "kasa-farki");
    assert.match(t?.baslik ?? "", /^Marina: kasa 4 gün üst üste eksik çıktı/);
    assert.deepEqual(tumu?.branchNames.sort(), ["Marina", "Tuzla"]);
    assert.equal((await db.select({ n: count() }).from(s.cashReports))[0].n, before, "yalnız okur");
    assert.equal((await db.select({ n: count() }).from(s.activityLog).where(eq(s.activityLog.action, "İçgörü")))[0].n, 0);
  });
});
