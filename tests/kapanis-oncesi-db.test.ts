// "Ayı kapat" penceresinin ön kontrolü gerçek Postgres'te (docs/DONEM-KAPANISI.md § 4a; src/server/actions/period-precheck.ts),
// oturum ve next/cache taklit edilerek:
// - seçilen ayın açık işleri Tuzla ve Marina için ayrı ayrı, sayım en üstte; su işletme geneli, bir kez; yabancı para
//   birimli şube (Nairobi, KES) ve online kanal girmez;
// - açıklamalar Genel bakış'ın o şube seçiliyken gösterdiği "Bu ayın işleri" satırının aynısı;
// - bir şubede eksik tamamlanınca yalnız o şubenin satırı kalkar, öbürününki durur;
// - hiçbir şubenin görünümüne girmeyen faturalar (şubesi seçilmemiş; "Yalnız not" kipinde işletme geneli) "İşletme geneli"
//   satırında bir kez: kontrol bekleyenler ve şubesi seçilmemişler; ayda şubesiz fatura varken şubelere "fatura yok" yazılmaz;
// - her ay beklenen harcama şube başına (Genel bakış'ta o şube seçiliyken olduğu gibi): bir şubeye yazılan kayıt yalnız o
//   şubenin satırını kapatır, işletme geneli (şubesiz) kayıt ikisini de (docs/DONEM-KAPANISI.md § 4a);
// - yalnız okur: işlem geçmişine ve kapalı aylara bir şey yazılmaz; ardından ay her zamanki gibi kapanır;
// - yönetici dışı çağrı reddedilir, geçersiz ay reddedilir.
//
// KAPANIS_ONCESI_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen kullanıcı):
// test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db -- tests/kapanis-oncesi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { monthTaskFacts, monthTasks } from "../src/app/panel/dashboard-tasks";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { shiftMonth } from "../src/lib/calc/engine";
import { dashboard } from "../src/lib/calc/insights";
import { businessDate } from "../src/lib/cash-report";
import { monthTitle } from "../src/lib/closed-period";
import { ISLETME_GENELI_AD } from "../src/lib/kapanis-oncesi";
import * as s from "../src/server/db/schema";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.KAPANIS_ONCESI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_kapanis_oncesi_${process.pid}`;
// Kapatılacak ay: bugünün iş gününden önceki ay (yalnız bitmiş ay kapanır)
const AY = shiftMonth(businessDate().slice(0, 7), -1);

describe("ayı kapat ön kontrolü: veritabanında", { skip: !SERVER_URL && "KAPANIS_ONCESI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let precheck: typeof import("../src/server/actions/period-precheck");
  let period: typeof import("../src/server/actions/closed-period");
  let dataset: typeof import("../src/server/data/dataset");
  let branchScope: typeof import("../src/server/branch-scope");
  /** Taklit requireAdmin: false iken yönetici olmayan gibi ana ekranına yönlendirir */
  let adminMi = true;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kapanis-oncesi-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    // Yabancı para birimli şube: "Tümü"ye ve ön kontrole girmez (para dönüşümü yok, ₺ yazılmaz)
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", sortOrder: 4 });
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Okan", passwordHash: "x", role: "admin" }).returning();
    const me = async () => ({ ...a, role: "admin" as const });
    const { redirect } = require("next/navigation") as typeof import("next/navigation");
    const requireAdmin = async () => (adminMi ? me() : redirect("/panel/kasa"));
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, requireAdmin, getCurrentUser: me });
    precheck = await import("../src/server/actions/period-precheck");
    period = await import("../src/server/actions/closed-period");
    dataset = await import("../src/server/data/dataset");
    branchScope = await import("../src/server/branch-scope");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Ayın verisi: yalnız Tuzla'nın açık günü ve cirosu girili; sayım, satış listesi, fatura ve su yok */
  beforeEach(async () => {
    adminMi = true;
    await db.execute(sql`TRUNCATE months, pnl_entries, invoices, expense_entries, expense_categories, activity_log RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM integration_state WHERE key = 'donem.kapali'`);
    await db.insert(s.months).values({ month: AY, branchId: "tuzla", openDays: 30, posRevenue: 100_000 });
  });

  const oku = async () => {
    const r = await precheck.periodPrecheck(AY);
    assert.ok(r.ok, r.ok ? "" : r.error);
    return r.data;
  };

  test("açık işler şube şube (sayım en üstte), su işletme geneli bir kez; Nairobi ve online kanal yok", async () => {
    const r = await oku();
    assert.equal(r.month, AY);
    assert.deepEqual(r.okunamayan, []);
    const adlar = [...new Set(r.satirlar.map((x) => x.subeAdi))];
    assert.deepEqual(adlar, ["Tuzla", "Marina", ISLETME_GENELI_AD]);
    for (const sube of ["tuzla", "marina"]) {
      const rows = r.satirlar.filter((x) => x.subeId === sube);
      assert.equal(rows[0]?.key, "sayim", `${sube}: sayım en üstte`);
      assert.equal(rows[0].href, `/panel/sayim?ay=${AY}&sube=${sube}`);
      assert.ok(rows.some((x) => x.key === "fatura"), `${sube}: fatura yok`);
    }
    // Açık gün ve ciro yalnız Marina'da eksik: Tuzla'nın satırı yok
    assert.ok(!r.satirlar.some((x) => x.subeId === "tuzla" && x.key === "gun"));
    const gun = r.satirlar.find((x) => x.subeId === "marina" && x.key === "gun");
    assert.equal(gun?.href, `/panel/satislar?ay=${AY}&sube=marina#m-days`);
    const su = r.satirlar.filter((x) => x.key === "su");
    assert.equal(su.length, 1, "su işletme geneli: bir kez");
    assert.equal(su[0].subeId, null);
    assert.equal(su[0].href, `/panel/gelir-gider?yil=${AY.slice(0, 4)}&ara=su+gideri&sube=hepsi`);
    assert.ok(!r.satirlar.some((x) => x.subeAdi === "Nairobi" || x.subeId === "nairobi" || x.subeId === "online"));
    assert.ok(!r.satirlar.some((x) => x.key === ("odeme" as string)));
  });

  test("açıklamalar Genel bakış'ın o şube seçiliyken gösterdiği satırla aynı", async () => {
    const r = await oku();
    for (const sube of ["tuzla", "marina"]) {
      const model = await dataset.loadModel({ scope: sube });
      const d = dashboard(model, AY);
      const genel = monthTasks(monthTaskFacts(model, AY, d.monthState, d.refMonth, { payments: null, parasut: null, cashOuts: null }));
      for (const row of r.satirlar.filter((x) => x.subeId === sube)) {
        const t = genel.find((x) => x.key === row.key);
        assert.ok(t, `${sube} ${row.key}: Genel bakış'ta yok`);
        assert.equal(row.aciklama, t.detail, `${sube} ${row.key}`);
        assert.equal(row.baslik, t.title);
        assert.equal(row.eylem, t.action);
        assert.ok(t.status === "todo" || t.status === "warn", `${sube} ${row.key}: ${t.status}`);
      }
      const open = genel.filter((t) => t.key !== "odeme" && t.key !== "su" && (t.status === "todo" || t.status === "warn")).map((t) => t.key).sort();
      assert.deepEqual(r.satirlar.filter((x) => x.subeId === sube).map((x) => x.key).sort(), open, `${sube}: açık işlerin hepsi, yalnız onlar`);
    }
  });

  test("eksik tamamlanınca satırı kalkar: Marina'nın açık günü yalnız Marina'yı, su işletme genelini değiştirir", async () => {
    await db.insert(s.months).values({ month: AY, branchId: "marina", openDays: 28, posRevenue: 80_000 });
    await db.insert(s.pnlEntries).values({ month: AY, rowKey: "manual:su", amount: 1_250 });
    const r = await oku();
    assert.ok(!r.satirlar.some((x) => x.key === "gun"), "iki şubenin açık günü girili");
    assert.ok(!r.satirlar.some((x) => x.key === "su"), "su girili");
    assert.ok(r.satirlar.some((x) => x.subeId === "tuzla" && x.key === "sayim") && r.satirlar.some((x) => x.subeId === "marina" && x.key === "sayim"), "sayımlar hâlâ eksik");
  });

  /** Ayın bir faturası (mal alımı); şubesi, işletme geneli ve kontrol durumu verilir */
  const fatura = (x: { branchId?: string | null; companyWide?: boolean; needsReview?: boolean; supplier?: string; date?: string }) =>
    db.insert(s.invoices).values({ date: `${AY}-10`, supplier: "Sütaş", category: GOODS_CATEGORIES[0], amount: 100, payable: 118, unpaid: false, ...x });

  test("şubesi seçilmemiş ve işletme geneli faturalar: kontrol bekleyenler 'İşletme geneli' satırında bir kez, şubelerin satırı değişmez", async () => {
    await fatura({ branchId: "tuzla", supplier: "Tuzla Gıda" });
    await fatura({ branchId: "marina", supplier: "Marina Gıda" });
    // Şubesi seçilmemiş, kontrol bekleyen Paraşüt faturası ve kontrol bekleyen işletme geneli fatura: hiçbir şubenin
    // görünümüne girmez ("Yalnız not" kipi, varsayılan); Genel bakış'ın "Tümü"sü ikisini de sayar
    await fatura({ branchId: null, needsReview: true, supplier: "Şubesiz Ltd" });
    await fatura({ branchId: null, companyWide: true, needsReview: true, supplier: "Muhasebe Ltd" });
    // Başka ayın şubesiz faturası sayılmaz
    await fatura({ branchId: null, needsReview: true, date: `${shiftMonth(AY, -1)}-15` });
    const r = await oku();
    assert.ok(!r.satirlar.some((x) => x.subeId !== null && x.key === "fatura"), "şubelerin kendi faturaları tamam: şube satırı yok");
    const genel = r.satirlar.filter((x) => x.subeId === null);
    assert.deepEqual(genel.map((x) => x.key), ["fatura", "su"], "işletme geneli: fatura, sonra su");
    const [f] = genel;
    assert.equal(f.subeAdi, ISLETME_GENELI_AD);
    assert.equal(f.baslik, "Faturalar");
    assert.equal(f.href, `/panel/faturalar?ay=${AY}&durum=kontrol&sube=hepsi`);
    assert.equal(f.eylem, "Kontrol et");
    assert.equal(f.sorun, false);
    assert.match(f.aciklama, /^2 fatura kontrol bekliyor/);
    assert.match(f.aciklama, /1 faturanın şubesi seçilmemiş/);
    // Aynı ayda Genel bakış "Tümü": iki fatura kontrol bekliyor (pencere de ikisini söyler)
    const tumu = await dataset.loadModel({ scope: "hepsi" });
    const d = dashboard(tumu, AY);
    const genelBakis = monthTasks(monthTaskFacts(tumu, AY, d.monthState, d.refMonth, { payments: null, parasut: null, cashOuts: null })).find((t) => t.key === "fatura");
    assert.match(genelBakis?.detail ?? "", /^2 fatura kontrol bekliyor/);

    // "Tutarla göster" kipinde işletme geneli fatura şubelerin görünümündedir: şube satırları onu söyler (Genel bakış'taki
    // gibi), işletme geneli satırı yalnız şubesi seçilmemiş olanı sayar (iki kez sayılmaz)
    const firma = await branchScope.withBranchView({ ortak_gider: "firma" }, () => oku());
    for (const sube of ["tuzla", "marina"]) assert.match(firma.satirlar.find((x) => x.subeId === sube && x.key === "fatura")?.aciklama ?? "", /^1 fatura kontrol bekliyor/, sube);
    assert.match(firma.satirlar.find((x) => x.subeId === null && x.key === "fatura")?.aciklama ?? "", /^1 fatura kontrol bekliyor/);
  });

  test("ayda yalnız şubesi seçilmemiş fatura varsa şubelere 'fatura yok' yazılmaz; işletme geneli satırı şubesini seçtirir", async () => {
    await fatura({ branchId: null });
    const r = await oku();
    assert.ok(!r.satirlar.some((x) => x.subeId !== null && x.key === "fatura"), "fatura var: şubelere 'fatura yok' yazılmaz");
    const f = r.satirlar.find((x) => x.subeId === null && x.key === "fatura");
    assert.ok(f, "işletme geneli fatura satırı yok");
    assert.equal(f.aciklama, "1 faturanın şubesi seçilmemiş: şube seçiliyken hiçbir şubede görünmüyor. Şubesini seçin.");
    assert.equal(f.href, `/panel/faturalar?ay=${AY}&durum=subesiz&sube=hepsi`);
    assert.equal(f.eylem, "Şubesini seç");
    // Şubesi seçilince işletme geneli satırı kalkar; faturası olmayan şubeye yine "fatura yok" yazılır (Genel bakış'taki gibi)
    await db.update(s.invoices).set({ branchId: "tuzla" });
    const sonra = await oku();
    assert.ok(!sonra.satirlar.some((x) => x.subeId === null && x.key === "fatura"), "şubesi seçildi: işletme geneli satırı kalkar");
    assert.ok(!sonra.satirlar.some((x) => x.subeId === "tuzla" && x.key === "fatura"), "Tuzla'nın faturası var");
    assert.match(sonra.satirlar.find((x) => x.subeId === "marina" && x.key === "fatura")?.aciklama ?? "", /için fatura yok/);
  });

  test("her ay beklenen harcama şube başına: şubeye yazılan kayıt yalnız o şubenin satırını, işletme geneli kayıt ikisini de kapatır", async () => {
    const [reklam] = await db.insert(s.expenseCategories).values({ name: "Reklam", section: "genel", monthly: true }).returning();
    // Önceki ayın işletme geneli kaydı: iki şubede de bu aydan beklenir
    await db.insert(s.expenseEntries).values({ date: `${shiftMonth(AY, -1)}-05`, categoryId: reklam.id, amount: 1_000, branchId: null });
    const harcama = async () => (await oku()).satirlar.filter((x) => x.key === "harcama").map((x) => x.subeId);
    assert.deepEqual(await harcama(), ["tuzla", "marina"], "girilmedi: iki şubede de");
    const [tuzlaKaydi] = await db.insert(s.expenseEntries).values({ date: `${AY}-05`, categoryId: reklam.id, amount: 1_200, branchId: "tuzla" }).returning();
    assert.deepEqual(await harcama(), ["marina"], "Tuzla'ya yazılan kayıt Marina'nın satırını kapatmaz");
    await db.update(s.expenseEntries).set({ branchId: null }).where(sql`${s.expenseEntries.id} = ${tuzlaKaydi.id}`);
    assert.deepEqual(await harcama(), [], "işletme geneli kayıt iki şubenin satırını da kapatır");
  });

  test("yalnız okur: işlem geçmişine ve kapalı aylara yazmaz; ardından ay her zamanki gibi kapanır", async () => {
    const sayi = async () => (await db.execute(sql`SELECT (SELECT count(*) FROM activity_log)::int AS log, (SELECT count(*) FROM integration_state WHERE key = 'donem.kapali')::int AS donem`))[0];
    const once = await sayi();
    await oku();
    assert.deepEqual(await sayi(), once);
    const r = await period.closePeriod(AY);
    assert.ok(r.ok, r.ok ? "" : r.error);
    const [log] = await db.select().from(s.activityLog);
    assert.equal(log.action, "Dönem kapatıldı");
    assert.equal(log.detail, `${monthTitle(AY)}: 0 fatura, 0 harcama`);
  });

  test("yönetici dışı çağrı reddedilir; geçersiz ay reddedilir", async () => {
    adminMi = false;
    await assert.rejects(() => precheck.periodPrecheck(AY), /NEXT_REDIRECT/);
    adminMi = true;
    const bad = await precheck.periodPrecheck("2026-13");
    assert.deepEqual(bad, { ok: false, error: "Geçersiz ay" });
  });
});
