// Ayarlar › Personel bordrosu gerçek Postgres'te (src/server/actions/payroll-settings.ts savePayrollSettings; kilit
// src/server/staff-legal-lock.ts assertPayrollSettingsKeepClosed; saf kurallar tests/bordro-ayarlari.test.ts):
// - açık ayda değişiklik kabul edilir: kayıt (`tax.settings`) eski Vergi alanları silinmeden birleştirilir, işlem geçmişine
//   "Ayarlar" olarak şubesiz düşer; açık sürüm 3 ayında Tuzla'nın ve Marina'nın personel rakamı ayrı ayrı değişir;
// - kapanmış sürüm 3 ayının personel rakamını değiştiren değişiklik (SGK işveren payı, hesap döneminin başı) reddedilir,
//   hiçbir şey yazılmaz (kayıt, işlem geçmişi); kapalı ayı değiştirmeyen değişiklik (asgari ücret desteği, aynı ay içinde
//   gün) geçer;
// - yönetici olmayan reddedilir (yönlendirilir), hiçbir şey yazılmaz;
// - eski Vergi ekranından kalan %10'un altındaki elle değer (notuyla) dokunulmadan kalır, öbür alanların kaydını engellemez;
// - kapalı ay sürüm 2'deyse değişiklik geçer ve kapalı ayın Tuzla ve Marina rakamı kuruşu kuruşuna aynı kalır, açık sürüm
//   3 ayı değişir.
//
// BORDRO_AYARLARI_TEST_DATABASE_URL verilmezse atlanır (CI: npm run test:db). Test o sunucuda kendi geçici veritabanını
// (lm_bordro_ayar_<pid>) açar, sonunda siler.
// Çalıştırma: BORDRO_AYARLARI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/bordro-ayarlari-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { PAYROLL_SETTINGS_KEY } from "../src/lib/bordro/settings";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.BORDRO_AYARLARI_TEST_DATABASE_URL;
const DB_NAME = `lm_bordro_ayar_${process.pid}`;
const KASIM = "2026-11";
const ARALIK = "2026-12";
const SURUM_ANAHTARI = "hesapSurumu";

/** Eski Vergi bölümünün kaydı: bordroya ait olmayan alanlar ve öbür elle değerler */
const ESKI_KAYIT = {
  periodStart: "2026-06-25",
  minWageSupport: false,
  firstActivity: "ilk",
  muhtasarQuarterly: true,
  carriedLoss: { amount: 1000, note: "", by: "", date: "" },
  overrides: { "damga.gecici": { value: 820, note: "", by: "", date: "" } },
};
const AYAR = { periodStart: "2026-06-25", minWageSupport: false, sgkEmployer: null as number | null };

describe("bordro ayarları: veritabanında", { skip: !SERVER_URL && "BORDRO_AYARLARI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/payroll-settings");
  let closedPeriod: typeof import("../src/server/closed-period");
  let dataset: typeof import("../src/server/data/dataset");
  /** Taklit requireAdmin: false iken müdür gibi reddeder */
  let adminMi = true;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bordro-ayarlari-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    // Gerçek requireAdmin yönetici olmayanı kendi ana ekranına yönlendirir (redirect: attempt yeniden fırlatır)
    const { redirect } = require("next/navigation") as typeof import("next/navigation");
    const requireAdmin = async () => (adminMi ? me() : redirect("/panel/kasa"));
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, requireAdmin, getCurrentUser: me });
    actions = await import("../src/server/actions/payroll-settings");
    closedPeriod = await import("../src/server/closed-period");
    dataset = await import("../src/server/data/dataset");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /**
   * Sürümler (ay → sürüm), kapalı aylar; Tuzla'da Ayşe (net 80.000, Temmuz'dan), Marina'da Mehmet (net 45.000, Ağustos'tan);
   * iki şubenin de Ağustos–Kasım cirosu; eski Vergi kaydı
   */
  const kur = async (opts: { versions: Record<string, number>; closed: string[] }) => {
    await db.execute(sql`TRUNCATE staff, staff_versions, months, activity_log RESTART IDENTITY CASCADE`);
    await db.delete(s.settingVersions).where(eq(s.settingVersions.key, SURUM_ANAHTARI));
    await db.insert(s.settingVersions).values(Object.entries(opts.versions).map(([fromMonth, value]) => ({ key: SURUM_ANAHTARI, branchId: "", fromMonth, value })));
    await db.delete(s.integrationState).where(eq(s.integrationState.key, CLOSED_PERIODS_KEY));
    if (opts.closed.length) {
      await closedPeriod.saveClosedPeriods(db, { months: Object.fromEntries(opts.closed.map((m) => [m, { at: new Date().toISOString(), by: "Test" }])) });
    }
    await db
      .insert(s.integrationState)
      .values({ key: PAYROLL_SETTINGS_KEY, value: ESKI_KAYIT })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value: ESKI_KAYIT } });
    const aylar = ["2026-08", "2026-09", "2026-10", "2026-11"];
    await db.insert(s.months).values(aylar.flatMap((month) => ["tuzla", "marina"].map((branchId) => ({ month, branchId, openDays: 30, posRevenue: 100_000 }))));
    await db.insert(s.staff).values([
      { name: "Ayşe", branchId: "tuzla", netSalary: 80_000, sortOrder: 1, startMonth: "2026-07" },
      { name: "Mehmet", branchId: "marina", netSalary: 45_000, sortOrder: 2, startMonth: "2026-08" },
    ]);
  };
  beforeEach(() => {
    adminMi = true;
    return kur({ versions: { "2026-01": 3 }, closed: [KASIM] });
  });

  const kayit = async () => (await db.select().from(s.integrationState).where(eq(s.integrationState.key, PAYROLL_SETTINGS_KEY)))[0]?.value as Record<string, unknown>;
  const gecmis = () => db.select().from(s.activityLog);
  /** Şubenin ayda personel maliyeti (Gelir-gider'in kişi satırları; şube seçili model) */
  const personel = async (branch: "tuzla" | "marina", ay: string) => {
    const model = await dataset.loadModel({ scope: branch });
    const rows = model.personnelFor(ay).rows;
    assert.ok(rows.length > 0, `${branch} ${ay}: personel satırı yok`);
    return rows.map((r) => `${r.staff.name}:${r.total}`).join("|");
  };
  const red = (res: { ok: boolean; error?: string }, what: string) => {
    assert.equal(res.ok, false, `${what}: kapanmış sürüm 3 ayının rakamını değiştiren kayıt geçti`);
    assert.match(res.ok ? "" : (res.error ?? ""), /Kasım 2026 kapalı ve o ayın personel gideri yasal bordrodan/, what);
  };
  const gecer = (res: { ok: boolean; error?: string }, what: string) => assert.equal(res.ok, true, `${what}: ${res.ok ? "" : res.error}`);

  test("açık ayda değişiklik kabul: kayıt birleştirilir, işlem geçmişine şubesiz düşer, Tuzla ve Marina'nın açık ayı ayrı değişir", async () => {
    await kur({ versions: { "2026-01": 3 }, closed: [] });
    const once = { tuzla: await personel("tuzla", ARALIK), marina: await personel("marina", ARALIK) };
    const res = await actions.savePayrollSettings({ periodStart: "2026-06-25", minWageSupport: true, sgkEmployer: 0.18 });
    gecer(res, "SGK işveren payı ve asgari ücret desteği");
    const v = await kayit();
    assert.deepEqual(v, {
      ...ESKI_KAYIT,
      minWageSupport: true,
      overrides: { "damga.gecici": { value: 820, note: "", by: "", date: "" }, "sgk.isverenOran": { value: 0.18 } },
    });
    const log = await gecmis();
    assert.equal(log.length, 1);
    assert.equal(log[0].action, "Ayarlar");
    assert.equal(log[0].branchId, null, "işletme geneli ayar: kayıt şubesiz");
    assert.match(log[0].detail ?? "", /Asgari ücret desteği: hayır → evet, SGK işveren payı \(bordro\): kural tablosundan → %18/);
    const sonra = { tuzla: await personel("tuzla", ARALIK), marina: await personel("marina", ARALIK) };
    assert.notEqual(sonra.tuzla, once.tuzla, "Tuzla'nın Aralık personeli değişmeli");
    assert.notEqual(sonra.marina, once.marina, "Marina'nın Aralık personeli değişmeli");
    assert.match(sonra.tuzla, /^Ayşe:/);
    assert.match(sonra.marina, /^Mehmet:/);
    // Aynı değer yeniden: yazım ve işlem geçmişi yok
    gecer(await actions.savePayrollSettings({ periodStart: "2026-06-25", minWageSupport: true, sgkEmployer: 0.18 }), "aynı değer");
    assert.equal((await gecmis()).length, 1);
  });

  test("kapanmış sürüm 3 ayını değiştiren değişiklik reddedilir; hiçbir şey yazılmaz", async () => {
    const once = { tuzla: await personel("tuzla", KASIM), marina: await personel("marina", KASIM) };
    red(await actions.savePayrollSettings({ ...AYAR, sgkEmployer: 0.18 }), "SGK işveren payı");
    red(await actions.savePayrollSettings({ ...AYAR, periodStart: "2026-10-01" }), "hesap döneminin başı Ekim");
    red(await actions.savePayrollSettings({ ...AYAR, minWageSupport: true, sgkEmployer: 0.18 }), "destek ve SGK birlikte");
    assert.deepEqual(await kayit(), ESKI_KAYIT, "kayıt değişmemeli");
    assert.equal((await gecmis()).length, 0, "işlem geçmişine kayıt düşmemeli");
    assert.equal(await personel("tuzla", KASIM), once.tuzla);
    assert.equal(await personel("marina", KASIM), once.marina);
  });

  test("yalnız Marina'nın kişisi değişse de reddedilir (ayar işletme geneli, iki şube ayrı denetlenir)", async () => {
    // Tuzla'nın kişisi kapalı aydan önce ayrıldı: kapanmış Kasım'da yalnız Marina'nın kişisi var
    await db.update(s.staff).set({ endMonth: "2026-10" }).where(eq(s.staff.name, "Ayşe"));
    const res = await actions.savePayrollSettings({ ...AYAR, sgkEmployer: 0.18 });
    red(res, "Marina'nın Kasım'ı");
    assert.match(res.ok ? "" : (res.error ?? ""), /\(Mehmet\)/);
  });

  test("kapalı ayı değiştirmeyen değişiklik geçer: asgari ücret desteği, aynı ay içinde gün", async () => {
    gecer(await actions.savePayrollSettings({ ...AYAR, minWageSupport: true }), "asgari ücret desteği");
    gecer(await actions.savePayrollSettings({ ...AYAR, minWageSupport: true, periodStart: "2026-06-01" }), "hesap döneminin başı aynı ay");
    const v = await kayit();
    assert.equal(v.periodStart, "2026-06-01");
    assert.equal(v.minWageSupport, true);
    assert.equal(v.firstActivity, "ilk", "eski alan korunur");
    assert.equal((await gecmis()).length, 2);
  });

  test("kapalı ay sürüm 2'de: değişiklik geçer, kapalı ayın Tuzla ve Marina rakamı aynı kalır, açık sürüm 3 ayı değişir", async () => {
    await kur({ versions: { "2026-01": 2, [ARALIK]: 3 }, closed: [KASIM] });
    const kasim = { tuzla: await personel("tuzla", KASIM), marina: await personel("marina", KASIM) };
    const aralik = { tuzla: await personel("tuzla", ARALIK), marina: await personel("marina", ARALIK) };
    gecer(await actions.savePayrollSettings({ ...AYAR, periodStart: "2026-10-01", sgkEmployer: 0.18 }), "kapalı sürüm 2 ayı olan veride");
    assert.equal(await personel("tuzla", KASIM), kasim.tuzla, "Tuzla'nın kapalı Kasım'ı değişmemeli");
    assert.equal(await personel("marina", KASIM), kasim.marina, "Marina'nın kapalı Kasım'ı değişmemeli");
    assert.notEqual(await personel("tuzla", ARALIK), aralik.tuzla, "Tuzla'nın açık sürüm 3 Aralık'ı değişmeli");
    assert.notEqual(await personel("marina", ARALIK), aralik.marina, "Marina'nın açık sürüm 3 Aralık'ı değişmeli");
  });

  test("yönetici olmayan reddedilir: yönlendirilir, kayıt ve işlem geçmişi değişmez", async () => {
    await kur({ versions: { "2026-01": 3 }, closed: [] });
    adminMi = false;
    await assert.rejects(actions.savePayrollSettings({ ...AYAR, minWageSupport: true }), (e: { digest?: string }) => String(e.digest ?? "").startsWith("NEXT_REDIRECT"));
    assert.deepEqual(await kayit(), ESKI_KAYIT);
    assert.equal((await gecmis()).length, 0);
  });

  test("eski ekranın %10'un altındaki elle değeri: dokunulmadan kalır (notuyla), öbür alanların kaydını engellemez", async () => {
    // Kapanmış sürüm 3 ayı (Kasım) varken: SGK değeri değişmediği için kilide de takılmaz
    const sgk = { value: 0.0975, note: "teşvik", by: "Okan", date: "2026-11-01" };
    const eski = { ...ESKI_KAYIT, overrides: { ...ESKI_KAYIT.overrides, "sgk.isverenOran": sgk } };
    await db.update(s.integrationState).set({ value: eski }).where(eq(s.integrationState.key, PAYROLL_SETTINGS_KEY));
    const kasim = { tuzla: await personel("tuzla", KASIM), marina: await personel("marina", KASIM) };
    gecer(await actions.savePayrollSettings({ periodStart: "2026-06-25", minWageSupport: true }), "alana dokunulmadı");
    assert.deepEqual(await kayit(), { ...eski, minWageSupport: true }, "elle değer ve notu aynen kalır");
    gecer(await actions.savePayrollSettings({ periodStart: "2026-06-01", minWageSupport: true, sgkEmployer: 0.0975 }), "aynı değer geri geldi");
    assert.deepEqual(await kayit(), { ...eski, minWageSupport: true, periodStart: "2026-06-01" });
    const log = await gecmis();
    assert.equal(log.length, 2);
    assert.doesNotMatch(log.map((l) => l.detail).join(" "), /SGK/, "SGK satırı işlem geçmişine düşmez");
    assert.equal(await personel("tuzla", KASIM), kasim.tuzla);
    assert.equal(await personel("marina", KASIM), kasim.marina);
    // Değişen değer ise sınırdan geçer
    const bad = await actions.savePayrollSettings({ periodStart: "2026-06-01", minWageSupport: true, sgkEmployer: 0.095 });
    assert.equal(bad.ok, false);
    assert.match(bad.ok ? "" : (bad.error ?? ""), /%10'dan küçük olamaz/);
  });

  test("geçersiz değer sunucuda da reddedilir; hiçbir şey yazılmaz", async () => {
    const bad = await actions.savePayrollSettings({ ...AYAR, sgkEmployer: 0.3 });
    assert.equal(bad.ok, false);
    assert.match(bad.ok ? "" : (bad.error ?? ""), /en çok %21,75/);
    const date = await actions.savePayrollSettings({ ...AYAR, periodStart: "2026-02-30" });
    assert.equal(date.ok, false);
    assert.deepEqual(await kayit(), ESKI_KAYIT);
  });
});
