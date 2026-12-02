// Hesap kuralı sürümü 3'te kapanmış ayın personel koruması gerçek Postgres'te (EX1 PR 10-b; src/server/staff-legal-lock.ts,
// eylemler src/server/actions/costs.ts saveStaff / endStaff / deleteStaffVersion; saf kurallar tests/surum3-kapali-ay.test.ts).
//
// Kasım 2026 Dönem kapanışı'nda ve sürüm 3'te: kişinin işe başlama ayı, şubesi, Kasım'a ya da öncesine dokunan maaşı,
// bitiş ayı ve geri alınan maaş değişikliği Kasım'ın personel rakamını değiştirirdi: sunucu reddeder, kayıt yazılmaz.
// Bu aydan itibaren maaş, ad, Kasım'dan sonraki bitiş ayı geçer. Kapalı ay sürüm 2'deyse ya da kapalı ay yoksa bugünkü gibi
// kaydedilir. İşe başlama ayı boş kişide matrah şubenin ilk satış ayından (Ağustos): aynı ay yazılırsa rakam değişmez, geçer.
//
// SURUM3_TEST_DATABASE_URL verilmezse atlanır (CI: npm run test:db).
// Çalıştırma: SURUM3_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npx tsx --test tests/surum3-kapali-ay-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { currentMonthTR } from "../src/lib/calc/engine";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SURUM3_TEST_DATABASE_URL;
const DB_NAME = `laffogato_surum3_kapali_${process.pid}`;
const KASIM = "2026-11";
/** Ayın hesap kuralı sürümü satırının anahtarı (src/lib/month-settings.ts) */
const SURUM_ANAHTARI = "hesapSurumu";

describe("sürüm 3 kapalı ay koruması: veritabanında", { skip: !SERVER_URL && "SURUM3_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let costs: typeof import("../src/server/actions/costs");
  let closedPeriod: typeof import("../src/server/closed-period");
  const CUR = currentMonthTR();

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "surum3-kapali-ay-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const me = async () => ({ ...a, role: "admin" as const });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, requireAdmin: me, getCurrentUser: me });
    costs = await import("../src/server/actions/costs");
    closedPeriod = await import("../src/server/closed-period");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Kasım kapalı; bütün 2026 verilen sürümde (varsayılan 3); Tuzla'nın satışı Ağustos'tan */
  const kur = async (opts: { version?: number; closed?: string[] } = {}) => {
    await db.execute(sql`TRUNCATE staff, staff_versions, months, activity_log RESTART IDENTITY CASCADE`);
    await db.delete(s.settingVersions).where(eq(s.settingVersions.key, SURUM_ANAHTARI));
    await db.insert(s.settingVersions).values({ key: SURUM_ANAHTARI, branchId: "", fromMonth: "2026-01", value: opts.version ?? 3 });
    await db.delete(s.integrationState).where(eq(s.integrationState.key, CLOSED_PERIODS_KEY));
    const closed = opts.closed ?? [KASIM];
    if (closed.length) {
      await closedPeriod.saveClosedPeriods(db, { months: Object.fromEntries(closed.map((m) => [m, { at: new Date().toISOString(), by: "Test" }])) });
    }
    await db.insert(s.months).values(["2026-08", "2026-09", "2026-10", "2026-11"].map((month) => ({ month, branchId: "tuzla", openDays: 30, posRevenue: 100_000 })));
  };
  beforeEach(() => kur());

  /** Net 80.000, Temmuz 2026'dan beri Tuzla'da (matrahın başı kayınca Kasım'ın vergi dilimi değişir) */
  const ayse = async (extra: Partial<typeof s.staff.$inferInsert> = {}) => {
    const [row] = await db
      .insert(s.staff)
      .values({ name: "Ayşe", branchId: "tuzla", netSalary: 80_000, sortOrder: 1, startMonth: "2026-07", ...extra })
      .returning();
    return row;
  };
  const satir = async (id: number) => (await db.select().from(s.staff).where(eq(s.staff.id, id)))[0];
  const red = (res: { ok: boolean; error?: string }, what: string) => {
    assert.equal(res.ok, false, `${what}: kapanmış sürüm 3 ayının rakamını değiştiren kayıt geçti`);
    assert.match(res.ok ? "" : (res.error ?? ""), /Kasım 2026 kapalı ve o ayın personel gideri yasal bordrodan/, what);
  };
  const gecer = (res: { ok: boolean; error?: string }, what: string) => assert.equal(res.ok, true, `${what}: ${res.ok ? "" : res.error}`);
  const kayit = (row: { id: number; name: string }, extra: Record<string, unknown> = {}) => ({ id: row.id, name: row.name, netSalary: 80_000, extras: 0, ...extra });

  test("işe başlama ayı, şube ve kapalı aya dokunan maaş reddedilir; kayıt yazılmaz", async () => {
    const row = await ayse();
    red(await costs.saveStaff([kayit(row, { startMonth: "2026-09" })]), "işe başlama ayı");
    assert.equal((await satir(row.id)).startMonth, "2026-07", "işe başlama ayı yazılmamalı");
    red(await costs.saveStaff([kayit(row, { branchId: "marina" })]), "şube");
    assert.equal((await satir(row.id)).branchId, "tuzla");
    red(await costs.saveStaff([kayit(row, { netSalary: 90_000, effectiveFrom: "all" })]), "net maaş bütün aylar");
    red(await costs.saveStaff([kayit(row, { netSalary: 90_000, effectiveFrom: KASIM })]), "net maaş Kasım'dan");
    assert.equal((await satir(row.id)).netSalary, 80_000);
    assert.equal((await db.select().from(s.staffVersions)).length, 0, "maaş sürümü yazılmamalı");
  });

  test("bu aydan itibaren maaş, ad ve Kasım'ı değiştirmeyen kayıt bugünkü gibi geçer", async () => {
    const row = await ayse();
    gecer(await costs.saveStaff([kayit(row, { name: "Ayşe Y." })]), "ad");
    gecer(await costs.saveStaff([kayit({ ...row, name: "Ayşe Y." }, { netSalary: 90_000, effectiveFrom: CUR })]), "bu aydan itibaren maaş");
    const versions = await db.select().from(s.staffVersions).where(eq(s.staffVersions.staffId, row.id));
    assert.deepEqual(versions.map((v) => [v.fromMonth, v.netSalary]), [[CUR, 90_000]]);
    // Hesap döneminin başından (Haziran 2026) önceki iki başlangıç arasında matrah aynı: Kasım değişmez
    const eski = await ayse({ name: "Eski", startMonth: "2026-01", sortOrder: 2 });
    gecer(await costs.saveStaff([kayit(eski, { startMonth: "2026-03" })]), "hesap döneminden önceki başlangıç");
  });

  test("yeni kişi kapanmış aya girmez; bu aydan başlayan yeni kişi eklenir", async () => {
    red(await costs.saveStaff([{ id: null, name: "Yeni", netSalary: 30_000, extras: 0, startMonth: "2026-10", branchId: "tuzla" }]), "kapalı aydan başlayan yeni kişi");
    assert.equal((await db.select().from(s.staff)).length, 0, "yeni kişi yazılmamalı");
    gecer(await costs.saveStaff([{ id: null, name: "Yeni", netSalary: 30_000, extras: 0, startMonth: CUR, branchId: "tuzla" }]), "bu aydan başlayan yeni kişi");
  });

  test("bitiş ayı: Kasım'ı dışarıda bırakan reddedilir, Kasım'dan sonrası geçer", async () => {
    const row = await ayse();
    red(await costs.endStaff(row.id, "2026-10"), "Ekim sonunda ayrıldı");
    assert.equal((await satir(row.id)).endMonth, null);
    gecer(await costs.endStaff(row.id, "2026-12"), "Aralık sonunda ayrıldı");
    assert.equal((await satir(row.id)).endMonth, "2026-12");
  });

  test("Kasım'ın matrahına giren maaş değişikliği geri alınamaz; Kasım'dan sonraki geri alınır", async () => {
    const row = await ayse();
    const [eylul] = await db.insert(s.staffVersions).values({ staffId: row.id, fromMonth: "2026-09", netSalary: 90_000, extras: 0 }).returning();
    const [aralik] = await db.insert(s.staffVersions).values({ staffId: row.id, fromMonth: "2026-12", netSalary: 95_000, extras: 0 }).returning();
    red(await costs.deleteStaffVersion(eylul.id), "Eylül değişikliğini geri al");
    assert.equal((await db.select().from(s.staffVersions).where(eq(s.staffVersions.id, eylul.id))).length, 1, "sürüm silinmemeli");
    gecer(await costs.deleteStaffVersion(aralik.id), "Aralık değişikliğini geri al");
  });

  test("işe başlama ayı boş kişi: şubenin ilk satış ayı (Ağustos) yazılırsa geçer, Eylül yazılırsa reddedilir", async () => {
    const row = await ayse({ startMonth: null });
    red(await costs.saveStaff([kayit(row, { startMonth: "2026-09" })]), "boş → Eylül");
    assert.equal((await satir(row.id)).startMonth, null);
    gecer(await costs.saveStaff([kayit(row, { startMonth: "2026-08" })]), "boş → Ağustos (ilk satış ayı)");
    assert.equal((await satir(row.id)).startMonth, "2026-08");
  });

  test("kapalı ay sürüm 2'deyse ya da kapalı ay yoksa bugünkü davranış: kayıt geçer", async () => {
    for (const opts of [{ version: 2 }, { closed: [] as string[] }]) {
      await kur(opts);
      const row = await ayse();
      gecer(await costs.saveStaff([kayit(row, { startMonth: "2026-09" })]), `işe başlama ayı (${JSON.stringify(opts)})`);
      gecer(await costs.saveStaff([kayit({ ...row }, { startMonth: "2026-09", branchId: "marina" })]), `şube (${JSON.stringify(opts)})`);
      gecer(await costs.endStaff(row.id, "2026-10"), `bitiş ayı (${JSON.stringify(opts)})`);
      const s2 = await db.select().from(s.staff).where(and(eq(s.staff.id, row.id), eq(s.staff.branchId, "marina")));
      assert.equal(s2.length, 1);
    }
  });
});
