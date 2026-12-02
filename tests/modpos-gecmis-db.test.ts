// ModPOS geçmişini içe aktarma, gerçek Postgres'te (docs/ASILPOS.md › ModPOS geçmişini içe aktarma; Ayarlar › ModPOS
// geçmişi): yönetici ModPOS Patron'dan çıkarılmış gün dosyasını önizler ve içe aktarır; AsilPOS'un ModPOS dönemi ucu
// içe aktarılan günü esas alır (MP5, 1 Aralık 2026: içe aktarılan > kasa raporu > kapanmış föy, `kaynak: "ice_aktarim"`);
// Kasa raporu › Günden güne'de sıra değişmedi (rapor > föy > içe aktarılan).
// Var olan kasa raporu ve föy hiç değişmez; geçiş günü ve sonrası alınmaz; önizleme yazmaz; onay dosya değiştiyse
// yazmaz; yeniden içe aktarma satırı yeniler; geri alma yalnız o içe aktarmanın satırlarını siler; işlem geçmişine düşer.
// Sahibin derdi (29 Kasım 2026): Tuzla'nın ModPOS geçmişi (9 Temmuz – 28 Kasım 2026) kasaya gelmiyordu; panelin föyü
// 1 Kasım'dan beri çekiliyor, öncesi panelde yoktu.
//
// Test kendi geçici veritabanını açar (MODPOS_GECMIS_TEST_DATABASE_URL'in sunucusunda), migration'ları uygular, siler.
// MODPOS_GECMIS_TEST_DATABASE_URL verilmezse atlanır.
// Çalıştırma: MODPOS_GECMIS_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/modpos-gecmis-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { ModposDay } from "../src/lib/asilpos/modpos-gunler";
import { parseKasaFoyu, type KasaFoyu } from "../src/lib/modpos/foy";
import { addDays } from "../src/lib/reminders";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { ASILPOS_SUBE, MODPOS_SUBE, seedBranches } from "./helpers/subeler";
import { storeFoy } from "./helpers/modpos-foy";

const SERVER_URL = process.env.MODPOS_GECMIS_TEST_DATABASE_URL;
const DB_NAME = `laffogato_modpos_gecmis_${process.pid}`;
/** Marina'nın geçiş günü (testin AsilPOS şubesi) */
const SWITCH = "2026-11-22";

const parsed = parseKasaFoyu(readFileSync(join(__dirname, "fixtures/modpos/belge-ornegi.xml"), "utf8"));
assert.ok(parsed.ok, "kitapçığın örneği okunur");
const SAMPLE = parsed.foy;

/** Tek kasalı föy: kart ve nakit satış */
function foy(day: string, o: { kart: number; nakit: number; fis: number; zNo: string; open?: boolean }): KasaFoyu {
  const f = structuredClone(SAMPLE);
  const k = f.kasalar[0];
  const pay = (i: number, kod: string, satis: number) => ({
    ...k.odemeler[i],
    kod,
    satis,
    cariTahsilat: 0,
    sistem: satis,
    defter: satis,
    fark: 0,
    kirilim: [],
  });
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

/** gunler.json'ın bir günü (ModPOS Patron'dan): kart, nakit, yemek kartı, indirim, ödenmez, fiş, Z no */
const gun = (date: string, kart: number, o: Record<string, unknown> = {}) => ({
  date,
  ciro: kart + 100 + 50,
  kart,
  nakit: 100,
  yemek: 50,
  online: 0,
  diger: 0,
  indirim: 12.5,
  odenmez: 270,
  ikram: 0,
  fis: 9,
  zNo: `2026-${date.slice(8)}`,
  kdv: [{ rate: 10, base: Math.round(((kart + 150) * 10000) / 110) / 100, vat: Math.round((kart + 150) * 100 - ((kart + 150) * 10000) / 110) / 100 }],
  ...o,
});

describe("Eski kasa geçmişini içe aktarma: veritabanında", { skip: !SERVER_URL && "MODPOS_GECMIS_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let modpos: typeof import("../src/server/asilpos/modpos-gunler");
  let store: typeof import("../src/server/modpos/store");
  let actions: typeof import("../src/server/actions/modpos-gecmis");
  let core: typeof import("../src/server/asilpos/modpos-gecmis");

  const form = (days: unknown[], o: { branchId?: string; fingerprint?: string; sube?: string | null; urunler?: unknown } = {}) => {
    const fd = new FormData();
    const body = { ...(o.sube === null ? {} : { sube: o.sube ?? ASILPOS_SUBE }), days, ...(o.urunler ? { urunler: o.urunler } : {}) };
    fd.set("file", new File([JSON.stringify(body)], "gunler.json", { type: "application/json" }));
    fd.set("branchId", o.branchId ?? ASILPOS_SUBE);
    if (o.fingerprint) fd.set("fingerprint", o.fingerprint);
    return fd;
  };
  const daysOf = async () => (await modpos.loadModposDays(db, ASILPOS_SUBE)).days as ModposDay[];
  const saveFoy = (f: KasaFoyu) => storeFoy(db, f, new Date(`${addDays(f.kasaGunu, 1)}T09:00:00+03:00`), null, ASILPOS_SUBE);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "modpos-gecmis-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", {
      ...require("next/cache"),
      refresh: () => {},
      revalidatePath: () => {},
      revalidateTag: () => {},
      cacheTag: () => {},
      cacheLife: () => {},
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [u] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    stub(require.resolve("../src/server/auth/dal"), {
      requireAdmin: async () => ({ ...u, role: "admin" }),
      requireUser: async () => ({ ...u, role: "admin" }),
    });
    modpos = await import("../src/server/asilpos/modpos-gunler");
    store = await import("../src/server/modpos/store");
    core = await import("../src/server/asilpos/modpos-gecmis");
    actions = await import("../src/server/actions/modpos-gecmis");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE modpos_imports, modpos_import_days, modpos_cash_sheets, cash_reports, activity_log, sales_lines, months, integration_state, pos_mappings RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM categories`);
    await db.delete(s.settings).where(eq(s.settings.key, "asilposGecisGunu"));
    await db.insert(s.settings).values({ key: "asilposGecisGunu", value: SWITCH });
    // 18 Kasım: kasa raporu; 19 Kasım: kapanmış föy; 20 Kasım: açık föy (içe aktarılan geçer)
    await db
      .insert(s.cashReports)
      .values({
        date: "2026-11-18",
        branchId: ASILPOS_SUBE,
        zNo: "RAPOR",
        receipts: 3,
        zTotal: 500,
        cash: 200,
        card: 300,
        discounts: 0,
        submittedByName: "Ayşe",
      });
    await saveFoy(foy("2026-11-19", { kart: 700, nakit: 0, fis: 4, zNo: "FOY-19" }));
    await saveFoy(foy("2026-11-20", { kart: 9_999, nakit: 0, fis: 1, zNo: "ACIK", open: true }));
  });

  const FILE = [
    gun("2026-11-16", 1_000),
    gun("2026-11-17", 2_000),
    gun("2026-11-18", 3_000),
    gun("2026-11-19", 4_000),
    gun("2026-11-20", 5_000),
    gun("2026-11-21", 6_000),
    gun("2026-11-22", 7_000),
  ];

  test("önizleme yazmaz; onay yazar; uç içe aktarılanı esas alır (MP5), Kasa raporu rapor ve föyü; var olan rapor ve föy değişmez", async () => {
    const pre = await actions.previewModposHistory(form(FILE));
    assert.ok(pre.ok, pre.ok ? "" : pre.error);
    assert.deepEqual(pre.data.counts, { yeni: 4, guncel: 0, rapor: 1, foy: 1, gecis: 1, eski: 0 });
    assert.equal(pre.data.writeCount, 6);
    assert.equal(pre.data.switchDay, SWITCH);
    assert.deepEqual([pre.data.from, pre.data.to], ["2026-11-16", "2026-11-21"]);
    // Kasaya gidecekler: yazılan her gün (MP5: raporlu 18 ve föylü 19 Kasım'da da içe aktarılan gider), 16–21 Kasım
    assert.equal(pre.data.ciro, 1_150 + 2_150 + 3_150 + 4_150 + 5_150 + 6_150);
    assert.equal((await db.select().from(s.modposImportDays)).length, 0, "önizleme yazmaz");

    // Parmak izi tutmazsa (dosya değişti) yazılmaz
    const wrong = await actions.importModposHistory(form(FILE, { fingerprint: "baska" }));
    assert.equal(wrong.ok, false);
    assert.equal((await db.select().from(s.modposImportDays)).length, 0);

    const ok = await actions.importModposHistory(form(FILE, { fingerprint: pre.data.fingerprint }));
    assert.ok(ok.ok, ok.ok ? "" : ok.error);
    assert.equal(ok.data.written, 6, "geçiş günü (22 Kasım) yazılmaz");

    const days = await daysOf();
    assert.deepEqual(
      days.map((d) => [d.date, d.kaynak, d.ciro, d.zNo]),
      [
        ["2026-11-16", "ice_aktarim", 1_150, "2026-16"],
        ["2026-11-17", "ice_aktarim", 2_150, "2026-17"],
        ["2026-11-18", "ice_aktarim", 3_150, "2026-18"],
        ["2026-11-19", "ice_aktarim", 4_150, "2026-19"],
        ["2026-11-20", "ice_aktarim", 5_150, "2026-20"],
        ["2026-11-21", "ice_aktarim", 6_150, "2026-21"],
      ],
      "içe aktarılan esas: 18 Kasım'ın raporu ve 19 Kasım'ın föyü yerine",
    );
    // Kasa raporu › Günden güne değişmedi: raporlu ve föylü gün orada rapor / föy, içe aktarılan yalnız öbür günlerde
    assert.deepEqual(
      (await modpos.loadKasaImportedDays(db, ASILPOS_SUBE, "2026-11-01", "2026-11-30")).map((d) => d.date),
      ["2026-11-16", "2026-11-17", "2026-11-20", "2026-11-21"],
    );
    const d16 = days[0];
    assert.deepEqual(
      { kart: d16.kart, nakit: d16.nakit, yemek: d16.yemek, indirim: d16.indirim, odenmez: d16.odenmez, ikram: d16.ikram, fis: d16.fis, kdv: d16.kdv },
      { kart: 1_000, nakit: 100, yemek: 50, indirim: 12.5, odenmez: 270, ikram: 0, fis: 9, kdv: [{ rate: 10, base: 1_045.45, vat: 104.55 }] },
    );
    // Rapor ve föy değişmedi
    const [rep] = await db.select().from(s.cashReports).where(eq(s.cashReports.date, "2026-11-18"));
    assert.deepEqual([rep.zNo, rep.card, rep.cash], ["RAPOR", 300, 200]);
    assert.equal((await store.loadModposSheet("2026-11-19", db, { branchId: ASILPOS_SUBE }))?.foy.kasalar[0].zNo, "FOY-19");
    // İşlem geçmişi
    const log = await db.select().from(s.activityLog);
    assert.equal(log.length, 1);
    assert.equal(log[0].action, "Eski kasa geçmişi içe aktarıldı");
    assert.match(log[0].detail ?? "", /6 gün \(4 yeni, 2 günde kasa raporu ya da föy de var, kasaya içe aktarılan gider, geçiş günü ve sonrası 1 gün alınmadı\)/);
    assert.equal(log[0].branchId, ASILPOS_SUBE);
  });

  test("yeniden içe aktarma satırı yeniler; geri alma yalnız o içe aktarmanın satırlarını siler", async () => {
    const first = await actions.previewModposHistory(form(FILE.slice(0, 2)));
    assert.ok(first.ok);
    const a = await actions.importModposHistory(form(FILE.slice(0, 2), { fingerprint: first.data.fingerprint }));
    assert.ok(a.ok);
    // İkinci dosya 17 Kasım'ı düzeltir, 21 Kasım'ı ekler
    const second = [gun("2026-11-17", 2_500), gun("2026-11-21", 6_000)];
    const pre = await actions.previewModposHistory(form(second));
    assert.ok(pre.ok);
    assert.deepEqual([pre.data.counts.guncel, pre.data.counts.yeni], [1, 1]);
    const b = await actions.importModposHistory(form(second, { fingerprint: pre.data.fingerprint }));
    assert.ok(b.ok);
    assert.equal((await daysOf()).find((d) => d.date === "2026-11-17")?.ciro, 2_650, "yeni dosyanın rakamı");

    const list = await core.listModposImports(db);
    assert.deepEqual(
      list.map((x) => [x.batch, x.days, x.from, x.to, x.by]),
      [
        [b.data.batch, 2, "2026-11-17", "2026-11-21", "Yönetici"],
        [a.data.batch, 1, "2026-11-16", "2026-11-16", "Yönetici"],
      ],
    );
    const undo = await actions.undoModposHistory(b.data.batch);
    assert.ok(undo.ok);
    assert.equal(undo.data.deleted, 2);
    assert.deepEqual(
      (await daysOf()).filter((d) => d.kaynak === "ice_aktarim").map((d) => d.date),
      ["2026-11-16"],
      "ilk içe aktarmanın günü kalır; ikincinin yazdığı 17 Kasım da gider",
    );
    assert.equal((await actions.undoModposHistory(b.data.batch)).ok, false, "ikinci kez geri alınamaz");
    assert.equal((await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Eski kasa içe aktarması geri alındı"))).length, 1);
  });

  test("şube denetimi ve geçiş günü: başka şubenin dosyası reddedilir; geçiş günü olmayan şubeye yazılır ama uç vermez", async () => {
    const other = await actions.previewModposHistory(form(FILE, { sube: MODPOS_SUBE }));
    assert.equal(other.ok, false);
    assert.match(other.ok ? "" : other.error, /şubesinin; seçili şube Marina/);
    const bad = await actions.previewModposHistory(form([{ ...gun("2026-11-16", 1_000), ciro: 1 }]));
    assert.equal(bad.ok, false);
    // Tuzla'nın kasası testte ModPOS (geçiş günü yok): pencere yok, hepsi "yeni"; uç Tuzla için gün vermez
    const tuzla = await actions.previewModposHistory(form(FILE, { branchId: MODPOS_SUBE, sube: MODPOS_SUBE }));
    assert.ok(tuzla.ok, tuzla.ok ? "" : tuzla.error);
    assert.equal(tuzla.data.switchDay, null);
    assert.equal(tuzla.data.counts.yeni, 7);
    const w = await actions.importModposHistory(form(FILE, { branchId: MODPOS_SUBE, sube: MODPOS_SUBE, fingerprint: tuzla.data.fingerprint }));
    assert.ok(w.ok);
    assert.deepEqual((await modpos.loadModposDays(db, MODPOS_SUBE)).days, []);
    // Marina'nın ucu Tuzla'nın içe aktarılan gününü görmez
    assert.equal((await daysOf()).filter((d) => d.kaynak === "ice_aktarim").length, 0);
  });

  test("ürün listesi: listesi olmayan ay Satışlar'a yazılır, ürünler hafızayla ya da ad ve boyla bağlanır; listesi olan ay ve AsilPOS'un ayı alınmaz; uçta ürün bloğu; geri alma satırları siler", async () => {
    const [cat] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning();
    const [latteM, latteL] = await db
      .insert(s.products)
      .values([
        { categoryId: cat.id, name: "Latte", size: "M", price: 200 },
        { categoryId: cat.id, name: "Latte", size: "L", price: 220 },
      ])
      .returning({ id: s.products.id });
    await db.insert(s.posMappings).values({ posName: "KARAOKE TOPLU", productId: null, isService: true });
    // Ekim'in listesi Satışlar'dan zaten yüklenmiş: dokunulmaz
    await db.insert(s.months).values({ month: "2026-10", branchId: ASILPOS_SUBE });
    await db.insert(s.salesLines).values({ month: "2026-10", branchId: ASILPOS_SUBE, posName: "ELLE", qty: 1, revenue: 100, sortOrder: 1 });
    const urunler = {
      "2026-10": { satirlar: [{ ad: "LATTE", boy: "M", adet: 5, tutar: 1_000 }] },
      "2026-11": {
        to: "2026-11-21",
        satirlar: [
          { ad: "LATTE", boy: "M", adet: 10, tutar: 2_000 },
          { ad: "LATTE", boy: "L", adet: 4, tutar: 880, posAd: "LATTE LARGE" },
          { ad: "Karaoke Toplu", adet: 1, tutar: 1_000 },
          { ad: "SAN SEBASTIAN", adet: 3, tutar: 990 },
        ],
      },
      "2026-12": { satirlar: [{ ad: "LATTE", boy: "M", adet: 1, tutar: 200 }] },
    };
    const pre = await actions.previewModposHistory(form(FILE.slice(0, 2), { urunler }));
    assert.ok(pre.ok, pre.ok ? "" : pre.error);
    assert.deepEqual(
      pre.data.months.map((m) => [m.month, m.status, m.lines, m.matched, m.service, m.unmatched]),
      [
        ["2026-10", "var", 1, 0, 0, 0],
        ["2026-11", "yeni", 4, 2, 1, 1],
        ["2026-12", "gecis", 1, 0, 0, 0],
      ],
    );
    assert.deepEqual(pre.data.unmatched, [{ posName: "SAN SEBASTIAN", qty: 3, revenue: 990, suggestions: [] }]);
    assert.equal(pre.data.monthCount, 1);
    assert.equal((await db.select().from(s.salesLines)).length, 1, "önizleme yazmaz");

    const ok = await actions.importModposHistory(form(FILE.slice(0, 2), { urunler, fingerprint: pre.data.fingerprint }));
    assert.ok(ok.ok, ok.ok ? "" : ok.error);
    assert.deepEqual([ok.data.written, ok.data.months, ok.data.lines], [2, 1, 4]);
    const nov = await db.select().from(s.salesLines).where(eq(s.salesLines.month, "2026-11"));
    assert.deepEqual(
      nov.map((l) => [l.posName, l.productId, l.isService, l.qty, l.revenue, l.importBatch === ok.data.batch]),
      [
        ["LATTE MEDIUM", latteM.id, false, 10, 2_000, true],
        ["LATTE LARGE", latteL.id, false, 4, 880, true],
        ["Karaoke Toplu", null, true, 1, 1_000, true],
        ["SAN SEBASTIAN", null, false, 3, 990, true],
      ],
    );
    const oct = await db.select().from(s.salesLines).where(eq(s.salesLines.month, "2026-10"));
    assert.deepEqual(
      oct.map((l) => [l.posName, l.importBatch]),
      [["ELLE", null]],
      "Ekim'in var olan listesi değişmedi",
    );
    // Listenin son günü şubenin kendi kaydına yazıldı; uç ürün bloğunu verir (bağlı satır panelin adı ve boyuyla)
    const [cov] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "sales.coverage.sube"));
    assert.deepEqual((cov.value as Record<string, Record<string, string>>)[ASILPOS_SUBE], { "2026-11": "2026-11-21" });
    const block = (await modpos.loadModposDays(db, ASILPOS_SUBE)).urunler;
    assert.ok(block, "ürün bloğu var");
    assert.equal(block.to, "2026-11-21");
    assert.deepEqual(
      block.rows.map((r) => [r.ad, r.boy, r.adet, r.tutar]),
      [
        ["Latte", "M", 10, 2_000],
        ["Karaoke Toplu", null, 1, 1_000],
        ["SAN SEBASTIAN", null, 3, 990],
        ["Latte", "L", 4, 880],
        ["ELLE", null, 1, 100],
      ],
      "Ekim'in Satışlar listesi de blokta (listesi olan aylar kesintisiz)",
    );
    const list = await core.listModposImports(db);
    assert.deepEqual(
      list.map((b) => [b.days, b.months, b.lines, b.by, b.fileName]),
      [[2, 1, 4, "Yönetici", "gunler.json"]],
    );
    const log = await db.select().from(s.activityLog);
    assert.match(log[0].detail ?? "", /ürün listesi 1 ay, 4 satır \(3 eşleşti\) · 2 ayın listesi alınmadı/);

    const undo = await actions.undoModposHistory(ok.data.batch);
    assert.ok(undo.ok);
    assert.deepEqual([undo.data.deleted, undo.data.lines], [2, 4]);
    assert.equal((await db.select().from(s.salesLines).where(eq(s.salesLines.month, "2026-11"))).length, 0);
    assert.equal((await db.select().from(s.salesLines)).length, 1, "Ekim'in satırı kalır");
    assert.deepEqual(await core.listModposImports(db), [], "geri alınan içe aktarma listeden çıkar");
  });
});
