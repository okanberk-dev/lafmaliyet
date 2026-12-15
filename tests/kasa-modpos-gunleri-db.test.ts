// Kasa raporu › Günden güne'de ModPOS'tan içe aktarılan günler, gerçek Postgres'te (docs/KASA-RAPORU.md › Yönetici;
// docs/ASILPOS.md › ModPOS geçmişini içe aktarma). Sahibin isteği (30 Kasım 2026): Tuzla'nın içe aktarılan ModPOS günleri
// (9 Temmuz – 28 Kasım) Asil yönetim panelinde gün gün görünsün, önceki aylar seçilebilsin; ay rakamı değişmesin.
// - Yükleyici (loadKasaImportedDays) Kasa raporu'nun önceliğiyle (kasa raporu > kapanmış föy > içe aktarılan; MP5'te
//   değişmedi) yalnız içe aktarılandan gelen günleri verir: ucun `ice_aktarim` günlerinin rapor ve föy olmayanlarıyla
//   birebir aynı; aynı gün iki kez gelmez. Uç (MP5, 1 Aralık 2026) içe aktarılanı esas alır: raporlu ve föylü günde de
//   içe aktarılan gider; Tuzla'nın içe aktarımı Marina'ya karışmaz.
// - Yalnız verilen şubenin günleri (Tuzla ile Marina ayrı); geçiş günü ve sonrası gelmez.
// - Ay seçicinin başı (loadKasaFirstDay) şubenin en eski verisi.
// - İçe aktarılan gün ay rakamının yükleyicisine (tillRows: Gelir-gider, Satışlar, Genel bakış, Kasa'nın ay satırı)
//   girmez: içe aktarmadan önce ve sonra satırlar aynı.
//
// Test kendi geçici veritabanını açar (KASA_MODPOS_GUNLERI_TEST_DATABASE_URL'in sunucusunda), migration'ları uygular, siler.
// Değişken verilmezse atlanır.
// Çalıştırma: KASA_MODPOS_GUNLERI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/kasa-modpos-gunleri-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { money } from "../src/lib/format";
import { importedMonthLine, monthDays, monthTotals } from "../src/lib/kasa-gunden-gune";
import { parseKasaFoyu, type KasaFoyu } from "../src/lib/modpos/foy";
import { MODPOS_FALLBACK_KEY } from "../src/lib/modpos/gecmis";
import { addDays } from "../src/lib/reminders";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { storeFoy } from "./helpers/modpos-foy";
import { ASILPOS_SUBE, MODPOS_SUBE, seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.KASA_MODPOS_GUNLERI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_kasa_modpos_gunleri_${process.pid}`;
/** AsilPOS'un şubesinin (testte Marina) geçiş günü */
const SWITCH = "2026-11-22";

const parsed = parseKasaFoyu(readFileSync(join(__dirname, "fixtures/modpos/belge-ornegi.xml"), "utf8"));
assert.ok(parsed.ok, "kitapçığın örneği okunur");
const SAMPLE = parsed.foy;

/** Tek kasalı föy: kart ve nakit satış */
function foy(day: string, o: { kart: number; nakit: number; fis: number; zNo: string; open?: boolean }): KasaFoyu {
  const f = structuredClone(SAMPLE);
  const k = f.kasalar[0];
  const pay = (i: number, kod: string, satis: number) => ({ ...k.odemeler[i], kod, satis, cariTahsilat: 0, sistem: satis, defter: satis, fark: 0, kirilim: [] });
  f.kasaGunu = day;
  f.kasalar = [
    {
      ...k,
      zNo: o.zNo,
      durum: o.open ? "ACIK" : "KAPALI",
      satis: { ...k.satis, ciro: o.kart + o.nakit, ciroDisi: 0, adisyonSayisi: o.fis },
      odemeler: [pay(0, "NAKIT", o.nakit), pay(1, "KREDI_KARTI", o.kart)],
    },
  ];
  return f;
}

/** İçe aktarılan gün (modpos_import_days satırı) */
const imported = (branchId: string, date: string, card: number, o: Partial<typeof s.modposImportDays.$inferInsert> = {}) => ({
  branchId,
  date,
  batch: "test",
  zNo: `Z-${date.slice(5)}`,
  receipts: 7,
  cash: 100,
  card,
  mealCard: 50,
  online: 20,
  other: 5,
  discounts: 12.5,
  offRevenue: 30,
  vat: null,
  ...o,
});

describe("Kasa raporu › Günden güne: içe aktarılan eski kasa günleri, veritabanında", { skip: !SERVER_URL && "KASA_MODPOS_GUNLERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let modpos: typeof import("../src/server/asilpos/modpos-gunler");
  let cash: typeof import("../src/server/data/cash-reports");
  let withBranchScope: typeof import("../src/server/branch-scope").withBranchScope;

  const setting = async (key: string, value: unknown) => {
    await db.delete(s.settings).where(eq(s.settings.key, key));
    if (value !== undefined) await db.insert(s.settings).values({ key, value });
  };
  const saveFoy = (f: KasaFoyu, branchId: string) => storeFoy(db, f, new Date(`${addDays(f.kasaGunu, 1)}T09:00:00+03:00`), null, branchId);
  const report = (branchId: string, date: string, o: Partial<typeof s.cashReports.$inferInsert> = {}) =>
    db.insert(s.cashReports).values({ date, branchId, zNo: "RAPOR", receipts: 3, zTotal: 500, cash: 200, card: 300, discounts: 0, submittedByName: "Ayşe", ...o });
  const allTillRows = async () => [
    ...(await withBranchScope(MODPOS_SUBE, () => cash.tillRows(db))),
    ...(await withBranchScope(ASILPOS_SUBE, () => cash.tillRows(db))),
  ];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasa-modpos-gunleri-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    modpos = await import("../src/server/asilpos/modpos-gunler");
    cash = await import("../src/server/data/cash-reports");
    withBranchScope = (await import("../src/server/branch-scope")).withBranchScope;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE modpos_import_days, modpos_cash_sheets, cash_reports RESTART IDENTITY CASCADE`);
    await setting("asilposGecisGunu", SWITCH);
    // Ay rakamına yedek açık: föy günleri tillRows'a girer (içe aktarılan yine girmemeli)
    await setting(MODPOS_FALLBACK_KEY, true);
    // Marina: 18 Kasım kasa raporu (boş da olsa kazanır), 19 Kasım kapanmış föy, 20 Kasım açık föy (içe aktarılan geçer)
    await report(ASILPOS_SUBE, "2026-11-18");
    await report(ASILPOS_SUBE, "2026-11-15", { zNo: null, receipts: 0, zTotal: 0, cash: 0, card: 0 });
    await saveFoy(foy("2026-11-19", { kart: 700, nakit: 0, fis: 4, zNo: "FOY-19" }), ASILPOS_SUBE);
    await saveFoy(foy("2026-11-20", { kart: 9_999, nakit: 0, fis: 1, zNo: "ACIK", open: true }), ASILPOS_SUBE);
    // Tuzla (ModPOS'ta, geçiş günü yok): Temmuz'da bir kasa raporu
    await report(MODPOS_SUBE, "2026-07-10", { zTotal: 1_000, cash: 400, card: 600 });
  });

  test("Kasa raporu'nun önceliği: rapor (boş da) ve kapanmış föy kazanır, açık föyün günü içe aktarılanla; geçiş günü ve sonrası yok", async () => {
    await db
      .insert(s.modposImportDays)
      .values(["2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-25"].map((d, i) => imported(ASILPOS_SUBE, d, 1_000 + i)));
    const days = await modpos.loadKasaImportedDays(db, ASILPOS_SUBE, "2026-11-01", "2026-11-30");
    assert.deepEqual(
      days.map((d) => d.date),
      ["2026-11-16", "2026-11-17", "2026-11-20", "2026-11-21"],
    );
    assert.ok(days.every((d) => d.kaynak === "ice_aktarim"));
    // Ucun içe aktarılan günleriyle birebir (tek kaynak); uç MP5'ten beri raporlu (15, 18) ve föylü (19) günde de
    // içe aktarılanı verir, Kasa raporu o günlerde raporu ve föyü gösterir
    const endpoint = (await modpos.loadModposDays(db, ASILPOS_SUBE)).days.filter((d) => d.kaynak === "ice_aktarim");
    assert.deepEqual(
      endpoint.map((d) => d.date),
      ["2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"],
    );
    // Kasa'nın satırına yalnız kdvVarsayim eklenir (testin içe aktarılan günlerinde döküm yok: %10 varsayımı söylenir)
    assert.deepEqual(
      days,
      endpoint.filter((d) => !["2026-11-15", "2026-11-18", "2026-11-19"].includes(d.date)).map((d) => ({ ...d, kdvVarsayim: "yok" })),
    );
    // Ayrıntı: ödeme türleri, indirim, ödenmez, fiş, Z no, KDV
    const d16 = days[0];
    assert.deepEqual(
      { ciro: d16.ciro, nakit: d16.nakit, kart: d16.kart, yemek: d16.yemek, online: d16.online, diger: d16.diger, indirim: d16.indirim, odenmez: d16.odenmez, fis: d16.fis, zNo: d16.zNo },
      { ciro: 1_176, nakit: 100, kart: 1_001, yemek: 50, online: 20, diger: 5, indirim: 12.5, odenmez: 30, fis: 7, zNo: "Z-11-16" },
    );
    assert.deepEqual(d16.kdv, [{ rate: 10, base: 1_069.09, vat: 106.91 }]);
    // Aralık ayın içinde: ayın dışındaki gün gelmez
    assert.deepEqual(
      (await modpos.loadKasaImportedDays(db, ASILPOS_SUBE, "2026-11-17", "2026-11-17")).map((d) => d.date),
      ["2026-11-17"],
    );
    assert.deepEqual(await modpos.loadKasaImportedDays(db, ASILPOS_SUBE, SWITCH, "2026-11-30"), [], "geçiş günü ve sonrası AsilPOS'un");
  });

  test("uç (MP5): içe aktarılan varsa raporlu ve föylü günde o, bütün alanlarıyla; yoksa rapor > föy; başka şubenin içe aktarımı karışmaz", async () => {
    // Tuzla'nın içe aktarımı Marina'nın rapor ve föy günlerinde: Marina'nın ucuna girmez
    await db.insert(s.modposImportDays).values([imported(MODPOS_SUBE, "2026-11-18", 8_000), imported(MODPOS_SUBE, "2026-11-19", 8_100), imported(MODPOS_SUBE, "2026-11-21", 8_200)]);
    const before = (await modpos.loadModposDays(db, ASILPOS_SUBE)).days;
    assert.deepEqual(
      before.map((d) => [d.date, d.kaynak, d.ciro, d.zNo]),
      [
        ["2026-11-18", "kasa_raporu", 500, "RAPOR"],
        ["2026-11-19", "foy", 700, "FOY-19"],
      ],
      "Marina'nın içe aktarımı yok: bugünkü sıra; Tuzla'nın günleri karışmaz",
    );
    assert.deepEqual((await modpos.loadModposDays(db, MODPOS_SUBE)).days, [], "Tuzla'nın (testte geçiş günü yok) ucu gün vermez");
    // Marina'nın kendi içe aktarımı: raporlu 18 ve föylü 19 Kasım'da içe aktarılan esas; geçiş günü (22 Kasım) yok
    await db.insert(s.modposImportDays).values([
      imported(ASILPOS_SUBE, "2026-11-18", 3_000, { vat: [{ rate: 10, total: 3_175, vat: 288.64 }] }),
      imported(ASILPOS_SUBE, "2026-11-19", 4_000),
      imported(ASILPOS_SUBE, SWITCH, 9_999),
    ]);
    const after = (await modpos.loadModposDays(db, ASILPOS_SUBE)).days;
    assert.deepEqual(
      after.map((d) => [d.date, d.kaynak, d.ciro, d.zNo]),
      [
        ["2026-11-18", "ice_aktarim", 3_175, "Z-11-18"],
        ["2026-11-19", "ice_aktarim", 4_175, "Z-11-19"],
      ],
    );
    const d18 = after[0];
    assert.deepEqual(
      { kart: d18.kart, nakit: d18.nakit, yemek: d18.yemek, online: d18.online, diger: d18.diger, indirim: d18.indirim, odenmez: d18.odenmez, ikram: d18.ikram, fis: d18.fis, kdv: d18.kdv },
      { kart: 3_000, nakit: 100, yemek: 50, online: 20, diger: 5, indirim: 12.5, odenmez: 30, ikram: 0, fis: 7, kdv: [{ rate: 10, base: 2_886.36, vat: 288.64 }] },
      "Tuzla'nın 18 Kasım'ı (8.000) değil Marina'nınki",
    );
    // Rapor ve föy değişmedi; Kasa raporu › Günden güne o günlerde yine raporu ve föyü gösterir (içe aktarılan satırı yok)
    const [rep] = await db.select().from(s.cashReports).where(eq(s.cashReports.date, "2026-11-18"));
    assert.deepEqual([rep.branchId, rep.zNo, rep.card], [ASILPOS_SUBE, "RAPOR", 300]);
    assert.deepEqual(await modpos.loadKasaImportedDays(db, ASILPOS_SUBE, "2026-11-01", "2026-11-30"), []);
  });

  test("şube ayrımı: Tuzla'nın günü Marina'da, Marina'nınki Tuzla'da görünmez; geçiş günü olmayan şubede her gün eski kasa günü", async () => {
    await db.insert(s.modposImportDays).values([
      imported(MODPOS_SUBE, "2026-07-09", 2_000),
      imported(MODPOS_SUBE, "2026-07-10", 2_100),
      imported(MODPOS_SUBE, "2026-07-11", 2_200),
      imported(ASILPOS_SUBE, "2026-07-11", 9_000),
    ]);
    const tuzla = await modpos.loadKasaImportedDays(db, MODPOS_SUBE, "2026-07-01", "2026-07-31");
    assert.deepEqual(
      tuzla.map((d) => [d.date, d.kart]),
      [
        ["2026-07-09", 2_000],
        ["2026-07-11", 2_200],
      ],
      "10 Temmuz'un kasa raporu kazanır; Marina'nın 11 Temmuz'u Tuzla'ya karışmaz",
    );
    const marina = await modpos.loadKasaImportedDays(db, ASILPOS_SUBE, "2026-07-01", "2026-07-31");
    assert.deepEqual(
      marina.map((d) => [d.date, d.kart]),
      [["2026-07-11", 9_000]],
    );
    // Ay seçicinin başı şubenin kendi en eski verisi
    assert.equal(await modpos.loadKasaFirstDay(db, MODPOS_SUBE), "2026-07-09");
    assert.equal(await modpos.loadKasaFirstDay(db, ASILPOS_SUBE), "2026-07-11");
    await db.execute(sql`TRUNCATE modpos_import_days`);
    assert.equal(await modpos.loadKasaFirstDay(db, MODPOS_SUBE), "2026-07-10", "içe aktarma yokken ilk kasa raporu");
    assert.equal(await modpos.loadKasaFirstDay(db, ASILPOS_SUBE), "2026-11-15");
    assert.equal(await modpos.loadKasaFirstDay(db, "online"), null);
  });

  test("çift sayım yok: ay rakamının satırları (tillRows) ve ayın özeti içe aktarmadan önce ve sonra aynı; içe aktarılanlar ayrı satırda", async () => {
    const before = await allTillRows();
    const reportsBefore = await withBranchScope(MODPOS_SUBE, () => cash.cashReportsBetween("2026-07-01", "2026-07-31", "admin"));
    const totalsBefore = monthTotals(monthDays("2026-07", "2026-11-30", reportsBefore));
    await db.insert(s.modposImportDays).values([
      imported(MODPOS_SUBE, "2026-07-09", 2_000),
      imported(MODPOS_SUBE, "2026-07-11", 2_200),
      imported(ASILPOS_SUBE, "2026-11-16", 3_000),
      imported(ASILPOS_SUBE, "2026-11-20", 3_000),
    ]);
    assert.deepEqual(await allTillRows(), before, "Gelir-gider, Satışlar ve Genel bakış aynı satırları okur");
    const reportsAfter = await withBranchScope(MODPOS_SUBE, () => cash.cashReportsBetween("2026-07-01", "2026-07-31", "admin"));
    const totalsAfter = monthTotals(monthDays("2026-07", "2026-11-30", reportsAfter));
    assert.deepEqual(totalsAfter, totalsBefore);
    assert.deepEqual(totalsAfter, { zTotal: 1_000, cash: 400, card: 600, short: 0, over: 0, reported: 1, days: 31 });
    const tuzla = await modpos.loadKasaImportedDays(db, MODPOS_SUBE, "2026-07-01", "2026-07-31");
    assert.equal(importedMonthLine(tuzla, ANA_PARA_BICIMI), `Eski kasadan içe aktarılan: 2 gün, ${money(2_175 + 2_375)} (ay rakamına ayrıca girmez; ay rakamı Satışlar'dan)`);
  });
});
