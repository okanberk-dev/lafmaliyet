// Ay bazlı ayarlar, gerçek Postgres'te (göç 0108, src/server/setting-versions.ts, eylemler saveStaffRates / saveSettings /
// restoreSettingChanges / removeSettingChange / updateBranch, src/server/data/dataset.ts): göç bugünkü değerleri ilk aydan
// geçerli ilk sürüm olarak yazar (hiçbir ayın rakamı değişmez); "şu aydan itibaren" değişiklik geçmiş ayı değiştirmez;
// kapalı aya dokunan değişiklik reddedilir; şubenin POS oranı değişince sütun bu ayın oranını gösterir, önceki aylar eski
// oranla kalır; "Geri al" sürümleri tam önceki hâline döndürür; tek şube görünümü öbür şubenin POS oranı geçmişini almaz.
//
// AY_AYARLARI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: AY_AYARLARI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/ay-ayarlari-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { currentMonthTR, shiftMonth } from "../src/lib/calc/engine";
import { CLOSED_PERIODS_KEY } from "../src/lib/closed-period";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.AY_AYARLARI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_ay_ayarlari_${process.pid}`;
const NOW = currentMonthTR();
const PREV = shiftMonth(NOW, -1);
const PREV2 = shiftMonth(NOW, -2);
const NEXT = shiftMonth(NOW, 1);

describe("ay bazlı ayarlar: veritabanında", { skip: !SERVER_URL && "AY_AYARLARI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let costs: typeof import("../src/server/actions/costs");
  let settings: typeof import("../src/server/actions/settings");
  let branches: typeof import("../src/server/actions/branches");
  let dataset: typeof import("../src/server/data/dataset");
  let view: typeof import("../src/server/month-settings-view");

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "ay-ayarlari-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    await db
      .insert(s.branches)
      .values(DEFAULT_BRANCHES.map((b) => ({ ...b, active: true })))
      .onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const me = async () => ({ ...a, role: "admin" as const });
    stub(require.resolve("../src/server/auth/dal"), {
      getCurrentUser: me,
      requireUser: me,
      requireAdmin: me,
      requireAnaAdmin: me,
      getYonetimUser: async () => null,
    });
    costs = await import("../src/server/actions/costs");
    settings = await import("../src/server/actions/settings");
    branches = await import("../src/server/actions/branches");
    dataset = await import("../src/server/data/dataset");
    view = await import("../src/server/month-settings-view");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Göçün tohumlama cümleleri (0108'in INSERT'leri): boş tabloya yeniden uygulanır */
  const seedStatements = readFileSync("drizzle/0108_ay_ayarlari.sql", "utf8")
    .split("--> statement-breakpoint")
    .map((x) => x.replace(/^\s*--.*$/gm, "").trim())
    .filter((x) => x.startsWith("INSERT"));

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE setting_versions, settings, staff, staff_versions, months, activity_log RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM integration_state WHERE key = ${CLOSED_PERIODS_KEY}`);
    await db.update(s.branches).set({ posRate: 0.02 });
    // Bugünkü değerler (Excel'den): işveren SGK %15,75, yemek kartı 330 ₺; Marina'nın POS oranı %2,5
    await db.insert(s.settings).values([
      { key: "isverenSgk", value: 0.1575 },
      { key: "mealCardDaily", value: 330 },
      { key: "publicMenu", value: true },
    ]);
    await db.update(s.branches).set({ posRate: 0.025 }).where(eq(s.branches.id, "marina"));
    for (const q of seedStatements) await db.execute(sql.raw(q));
    await db.insert(s.staff).values({ name: "Ayşe", netSalary: 30_000, extras: 0, mealCard: true, branchId: "marina", startMonth: PREV2 });
  });

  const versions = async () =>
    (await db.select().from(s.settingVersions).orderBy(asc(s.settingVersions.key), asc(s.settingVersions.branchId), asc(s.settingVersions.fromMonth))).map((v) => [
      v.key,
      v.branchId,
      v.fromMonth,
      v.value,
    ]);

  /** Sürümlerin tamamı (kimin girdiği, not, tarih dahil): Geri al değişmeyen sürüme dokunmaz */
  const fullVersions = async () =>
    (await db.select().from(s.settingVersions).orderBy(asc(s.settingVersions.key), asc(s.settingVersions.branchId), asc(s.settingVersions.fromMonth))).map((v) => [
      v.id,
      v.key,
      v.branchId,
      v.fromMonth,
      v.value,
      v.note,
      v.createdBy,
      v.createdAt.toISOString(),
    ]);

  const figures = async (month: string) => {
    const model = await dataset.loadModel({ scope: "marina" });
    const p = model.personnelFor(month);
    return { employer: p.rows.reduce((a, r) => a + r.employerSgk, 0), meal: p.mealCard, st: model.settingsAt(month) };
  };

  test("göç: sayı olan ayar ve fiziksel şubenin POS oranı ilk aydan (2000-01) ilk sürüm; sayı olmayan ve kaydı olmayan anahtar yok", async () => {
    const v = await versions();
    assert.deepEqual(
      v.filter((x) => x[0] !== "posRate"),
      [
        ["isverenSgk", "", "2000-01", 0.1575],
        ["mealCardDaily", "", "2000-01", 330],
      ],
    );
    const pos = v.filter((x) => x[0] === "posRate");
    assert.ok(pos.some((x) => x[1] === "marina" && x[2] === "2000-01" && x[3] === 0.025));
    const fiziksel = DEFAULT_BRANCHES.filter((b) => b.kind === "fiziksel").length;
    assert.equal(pos.length, fiziksel);
  });

  test("göçten sonra rakamlar aynı: her ay bugünkü ayarla (sürümsüz hesapla eşit)", async () => {
    const withVersions = await figures(PREV);
    await db.execute(sql`TRUNCATE setting_versions`);
    const without = await figures(PREV);
    assert.equal(withVersions.employer, without.employer);
    assert.equal(withVersions.meal, without.meal);
    assert.equal(withVersions.st.isverenSgk, 0.1575);
    assert.equal(withVersions.st.mealCardDaily, 330);
  });

  test("SGK oranı bu aydan itibaren değişince geçen ay eski oranla kalır, bu ay ve sonrası yeni oranla", async () => {
    const before = await figures(PREV);
    const res = await costs.saveStaffRates({ isciSgk: 0.14, isciIssizlik: 0.01, isverenSgk: 0.1975, isverenIssizlik: 0.02 }, { mode: "from", month: NOW });
    assert.ok(res.ok, res.ok ? "" : res.error);
    assert.equal(res.data.changes.length, 1, "yalnız değişen oran yazılır");
    const prev = await figures(PREV);
    assert.equal(prev.st.isverenSgk, 0.1575);
    assert.equal(prev.employer, before.employer, "geçen ayın rakamı değişmedi");
    assert.equal((await figures(NOW)).st.isverenSgk, 0.1975);
    assert.equal((await figures(NEXT)).st.isverenSgk, 0.1975);
  });

  test("yemek kartı 'yalnız bu ay': önceki ve sonraki ay eski tutarla", async () => {
    const res = await settings.saveSettings({ mealCardDaily: 400 }, { mode: "only", month: NOW });
    assert.ok(res.ok, res.ok ? "" : res.error);
    assert.equal((await figures(PREV)).st.mealCardDaily, 330);
    assert.equal((await figures(NOW)).st.mealCardDaily, 400);
    assert.equal((await figures(NEXT)).st.mealCardDaily, 330);
    // settings tablosundaki taban değişmez (geçmiş ayların sürümsüz değeri)
    const [row] = await db.select().from(s.settings).where(eq(s.settings.key, "mealCardDaily"));
    assert.equal(row.value, 330);
  });

  test("kapalı aya dokunan değişiklik reddedilir; hiçbir sürüm yazılmaz", async () => {
    await db.insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { [PREV]: { at: new Date().toISOString(), by: "Yönetici" } } } });
    const before = await versions();
    const res = await costs.saveStaffRates({ isciSgk: 0.14, isciIssizlik: 0.01, isverenSgk: 0.1975, isverenIssizlik: 0.02 }, { mode: "from", month: PREV2 });
    assert.equal(res.ok, false);
    assert.match(res.ok ? "" : res.error, /kapalı/);
    assert.deepEqual(await versions(), before);
  });

  test("şubenin POS oranı bu aydan: sütun bu ayın oranı, geçen ay eski oranla; sürümsüz şubenin ilk değişikliği başlangıcı da yazar", async () => {
    const res = await branches.updateBranch({ id: "marina", posRate: 0.03 });
    assert.ok(res.ok, res.ok ? "" : res.error);
    const [b] = await db.select({ posRate: s.branches.posRate }).from(s.branches).where(eq(s.branches.id, "marina"));
    assert.equal(b.posRate, 0.03);
    const v = (await versions()).filter((x) => x[0] === "posRate" && x[1] === "marina");
    assert.deepEqual(v, [
      ["posRate", "marina", "2000-01", 0.025],
      ["posRate", "marina", NOW, 0.03],
    ]);
    // Sürümü olmayan şube (göçten sonra açılmış gibi): ilk değişiklik tabanı başlangıç sürümü olarak yazar
    await db.delete(s.settingVersions).where(eq(s.settingVersions.branchId, "tuzla"));
    const t = await branches.updateBranch({ id: "tuzla", posRate: 0.03 });
    assert.ok(t.ok, t.ok ? "" : t.error);
    const tv = (await versions()).filter((x) => x[0] === "posRate" && x[1] === "tuzla");
    assert.deepEqual(tv, [
      ["posRate", "tuzla", "2000-01", 0.02],
      ["posRate", "tuzla", NOW, 0.03],
    ]);
  });

  test("Geri al seçilen ayın eski değerini geri getirir (bu ayınkini değil); sürümler tam önceki hâline döner", async () => {
    // İlk aydan 330, bu aydan 350; geçen aydan itibaren 340 yazılıp geri alınır (inceleme bulgusu 3)
    const first = await settings.saveSettings({ mealCardDaily: 350 }, { mode: "from", month: NOW });
    assert.ok(first.ok);
    // Bu aydaki sürümü başkası girmiş gibi: geri alma ona dokunmaz (kimin girdiği ve notu korunur)
    await db.update(s.settingVersions).set({ createdBy: "Sahip", note: "Sahibin kaydı" }).where(eq(s.settingVersions.fromMonth, NOW));
    const before = await versions();
    const fullBefore = await fullVersions();
    const res = await settings.saveSettings({ mealCardDaily: 340 }, { mode: "from", month: PREV });
    assert.ok(res.ok, res.ok ? "" : res.error);
    assert.equal((await figures(PREV)).st.mealCardDaily, 340);
    const back = await settings.restoreSettingChanges(res.data.undo);
    assert.ok(back.ok, back.ok ? "" : back.error);
    assert.deepEqual(await versions(), before, "sürümler değişiklikten önceki hâlinde");
    assert.deepEqual(await fullVersions(), fullBefore, "değişmeyen sürümlerin kimin girdiği, notu, tarihi ve kimliği aynı");
    assert.equal((await figures(PREV2)).st.mealCardDaily, 330);
    assert.equal((await figures(PREV)).st.mealCardDaily, 330, "geçen ay eski değerinde (bu ayın 350'si değil)");
    assert.equal((await figures(NOW)).st.mealCardDaily, 350);
    // "Yalnız bu ay" da: ertesi aya yazılan sürüm geri alınınca kalkar
    const only = await settings.saveSettings({ mealCardDaily: 500 }, { mode: "only", month: PREV2 });
    assert.ok(only.ok);
    const b2 = await settings.restoreSettingChanges(only.data.undo);
    assert.ok(b2.ok, b2.ok ? "" : b2.error);
    assert.deepEqual(await versions(), before);
  });

  test("Geri al: değişikliğin sildiği ya da üzerine yazdığı sürüm asıl girenle, notuyla ve tarihiyle geri gelir", async () => {
    const first = await settings.saveSettings({ mealCardDaily: 350 }, { mode: "from", month: NOW });
    assert.ok(first.ok);
    const at = new Date("2026-11-02T09:00:00.000Z");
    await db.update(s.settingVersions).set({ createdBy: "Sahip", note: "Sahibin kaydı", createdAt: at }).where(eq(s.settingVersions.fromMonth, NOW));
    const noId = async () => (await fullVersions()).map((v) => v.slice(1));
    const fullBefore = await noId();
    // Geçen aydan itibaren aynı değer: bu ayın sürümü gereksiz sayılıp silinir; Geri al onu Sahip'in kaydı olarak getirir
    const wide = await settings.saveSettings({ mealCardDaily: 350 }, { mode: "from", month: PREV });
    assert.ok(wide.ok, wide.ok ? "" : wide.error);
    assert.ok(!(await versions()).some((v) => v[0] === "mealCardDaily" && v[2] === NOW), "ön koşul: bu ayın sürümü silindi");
    const back = await settings.restoreSettingChanges(wide.data.undo);
    assert.ok(back.ok, back.ok ? "" : back.error);
    assert.deepEqual(await noId(), fullBefore, "silinip geri gelen sürümün giren, not ve tarihi asıl kayıttaki");
    // Bu aydan itibaren başka değer: sürümün üzerine yazılır; Geri al asıl kaydı getirir
    const over = await settings.saveSettings({ mealCardDaily: 360 }, { mode: "from", month: NOW });
    assert.ok(over.ok, over.ok ? "" : over.error);
    const row = (await db.select().from(s.settingVersions).where(eq(s.settingVersions.fromMonth, NOW)))[0];
    assert.equal(row.createdBy, "Yönetici", "ön koşul: üzerine yazıldı");
    const back2 = await settings.restoreSettingChanges(over.data.undo);
    assert.ok(back2.ok, back2.ok ? "" : back2.error);
    assert.deepEqual(await noId(), fullBefore, "üzerine yazılan sürümün giren, not ve tarihi asıl kayıttaki");
    // Elle hazırlanmış istek başkasının adıyla sürüm yazamaz: kimlik alanları sunucunun mührü, istemcinin değil
    type Snap = (typeof over.data.undo)[number];
    const nowRow = async () => (await db.select().from(s.settingVersions).where(eq(s.settingVersions.fromMonth, NOW)))[0];
    for (const tamper of [
      (u: Snap) => ({ ...u, authors: null, before: u.before.map((v) => ({ ...v, createdBy: "Sahip", note: "Sahibin kaydı" })) }),
      (u: Snap) => ({ ...u, authors: `${u.authors}x` }),
      // Başka bir değişikliğin (önceki listesi farklı) gerçek mührü
      (u: Snap) => ({ ...u, authors: first.data.undo[0].authors }),
    ]) {
      const again = await settings.saveSettings({ mealCardDaily: 370 }, { mode: "from", month: NOW });
      assert.ok(again.ok, again.ok ? "" : again.error);
      const forged = await settings.restoreSettingChanges(again.data.undo.map(tamper) as Snap[]);
      assert.ok(forged.ok, forged.ok ? "" : forged.error);
      const r = await nowRow();
      assert.equal(r.value, 350);
      assert.equal(r.createdBy, "Yönetici", "mühür yoksa ya da tutmuyorsa geri alan kişi yazılır");
      assert.equal(r.note, "Geri alındı");
      await db.update(s.settingVersions).set({ createdBy: "Sahip", note: "Sahibin kaydı", createdAt: at }).where(eq(s.settingVersions.fromMonth, NOW));
    }
  });

  test("Geri al: anahtar bu arada yeniden değiştiyse ya da ay kapandıysa reddedilir, hiçbir sürüm yazılmaz", async () => {
    const res = await settings.saveSettings({ mealCardDaily: 340 }, { mode: "from", month: PREV });
    assert.ok(res.ok);
    const again = await settings.saveSettings({ mealCardDaily: 360 }, { mode: "from", month: NOW });
    assert.ok(again.ok);
    const mid = await versions();
    const back = await settings.restoreSettingChanges(res.data.undo);
    assert.equal(back.ok, false);
    assert.match(back.ok ? "" : back.error, /bu arada yeniden değişti/);
    assert.deepEqual(await versions(), mid);
    // Ay kapanınca: son değişikliğin geri alınması kapalı aya dokunur
    await db.insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { [NOW]: { at: new Date().toISOString(), by: "Yönetici" } } } });
    const closedBack = await settings.restoreSettingChanges(again.data.undo);
    assert.equal(closedBack.ok, false);
    assert.match(closedBack.ok ? "" : closedBack.error, /kapalı/);
    assert.deepEqual(await versions(), mid);
  });

  test("Geri al: kapalı ay sunucuda önceki ve sonraki listenin farkından bulunur (elle hazırlanmış istek kapalı ayı değiştiremez)", async () => {
    await db.insert(s.integrationState).values({ key: CLOSED_PERIODS_KEY, value: { months: { [PREV]: { at: new Date().toISOString(), by: "Yönetici" } } } });
    const mid = await fullVersions();
    // Bildirilen aralık ileride (açık) ama "önceki" liste kapalı ayın değerini değiştiriyor
    const forged = await settings.restoreSettingChanges([
      {
        key: "mealCardDaily",
        branchId: "",
        after: [{ fromMonth: "2000-01", value: 330 }],
        before: [
          { fromMonth: "2000-01", value: 330 },
          { fromMonth: PREV, value: 400 },
          { fromMonth: NOW, value: 330 },
        ],
        affected: { from: NEXT, through: null },
      },
    ]);
    assert.equal(forged.ok, false);
    assert.match(forged.ok ? "" : forged.error, /kapalı/);
    assert.deepEqual(await fullVersions(), mid);
  });

  test("şubenin POS oranı değişikliği kaldırılınca sütun bu ayın oranına döner; şube formunun sonraki kaydı kaldırılanı yeniden yazmaz", async () => {
    const res = await branches.updateBranch({ id: "marina", posRate: 0.03 });
    assert.ok(res.ok, res.ok ? "" : res.error);
    const column = async () => (await db.select({ posRate: s.branches.posRate }).from(s.branches).where(eq(s.branches.id, "marina")))[0].posRate;
    assert.equal(await column(), 0.03);
    const [row] = await db.select().from(s.settingVersions).where(eq(s.settingVersions.fromMonth, NOW));
    const removed = await settings.removeSettingChange(row.id);
    assert.ok(removed.ok, removed.ok ? "" : removed.error);
    assert.match(removed.ok ? removed.data.text : "", /^Marina POS oranı/, "işlem geçmişi şubenin adını taşır");
    assert.equal(await column(), 0.025, "Şubeler listesi ve form kaldırılan oranı göstermez");
    const v = await versions();
    // Form yalnız ad değişirken sütundaki oranı gönderir: bu ayın oranıyla aynı, sürüm yazılmaz
    const again = await branches.updateBranch({ id: "marina", name: "Marina", posRate: await column() });
    assert.ok(again.ok, again.ok ? "" : again.error);
    assert.deepEqual(await versions(), v);
    assert.deepEqual(
      v.filter((x) => x[0] === "posRate" && x[1] === "marina"),
      [["posRate", "marina", "2000-01", 0.025]],
    );
  });

  test("Ay bazlı değişiklikler listesi: başlangıç sürümü yok, kaldırılınca önceki değer geçer; ayarın ayı seçilen ayın değeri", async () => {
    const res = await costs.saveStaffRates({ isciSgk: 0.14, isciIssizlik: 0.01, isverenSgk: 0.1975, isverenIssizlik: 0.02 }, { mode: "from", month: PREV });
    assert.ok(res.ok);
    const model = await dataset.loadModel({ scope: ALL_BRANCHES });
    const rows = view.monthChangeRows(model.ds.settingVersions, model.ds.settingsBase ?? model.settings, new Map([["marina", "Marina"]]), []);
    assert.deepEqual(
      rows.map((r) => [r.label, r.fromMonth, r.valueText, r.backText, r.locked]),
      [["İşveren SGK", PREV, "%19,75", "%15,75", false]],
    );
    // Ayarlar formu seçilen ayın değeriyle karşılaştırır: geçen ay %19,75, iki ay önce %15,75
    const values = view.monthValuesOf(model.settingsAt, [PREV2, PREV, NOW]);
    assert.equal(values[PREV2].isverenSgk, 0.1575);
    assert.equal(values[PREV].isverenSgk, 0.1975);
    // Kapalı aya dokunan kaldırılamaz (satır kilitli, sunucu da reddeder)
    const locked = view.monthChangeRows(model.ds.settingVersions, model.ds.settingsBase ?? model.settings, new Map(), [NOW]);
    assert.equal(locked[0].locked, true);
    const removed = await settings.removeSettingChange(rows[0].id);
    assert.ok(removed.ok, removed.ok ? "" : removed.error);
    assert.equal((await figures(PREV)).st.isverenSgk, 0.1575);
  });

  test("tek şube görünümü yalnız kendi POS oranı sürümünü alır (genel ayarlar herkese; şube ayrımı)", async () => {
    const marina = await dataset.loadModel({ scope: "marina" });
    const keys = new Set(marina.ds.settingVersions!.filter((v) => v.key === "posRate").map((v) => v.branchId));
    assert.deepEqual([...keys], ["marina"]);
    assert.ok(marina.ds.settingVersions!.some((v) => v.key === "isverenSgk" && v.branchId === ""));
    const all = await dataset.loadModel({ scope: ALL_BRANCHES });
    assert.ok(all.ds.settingVersions!.filter((v) => v.key === "posRate").length > 1);
  });
});
