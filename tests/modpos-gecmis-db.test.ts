// ModPOS geçmişini içe aktarma, gerçek Postgres'te (docs/ASILPOS.md › ModPOS geçmişini içe aktarma; Ayarlar › ModPOS
// geçmişi): yönetici ModPOS Patron'dan çıkarılmış gün dosyasını önizler ve içe aktarır; AsilPOS'un ModPOS dönemi ucu
// içe aktarılan günü en düşük öncelikle verir (kasa raporu > kapanmış föy > içe aktarılan, `kaynak: "ice_aktarim"`).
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

describe("ModPOS geçmişini içe aktarma: veritabanında", { skip: !SERVER_URL && "MODPOS_GECMIS_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let modpos: typeof import("../src/server/asilpos/modpos-gunler");
  let store: typeof import("../src/server/modpos/store");
  let actions: typeof import("../src/server/actions/modpos-gecmis");
  let core: typeof import("../src/server/asilpos/modpos-gecmis");

  const form = (days: unknown[], o: { branchId?: string; fingerprint?: string; sube?: string | null } = {}) => {
    const fd = new FormData();
    const body = { ...(o.sube === null ? {} : { sube: o.sube ?? ASILPOS_SUBE }), days };
    fd.set("file", new File([JSON.stringify(body)], "gunler.json", { type: "application/json" }));
    fd.set("branchId", o.branchId ?? ASILPOS_SUBE);
    if (o.fingerprint) fd.set("fingerprint", o.fingerprint);
    return fd;
  };
  const daysOf = async () => (await modpos.loadModposDays(db, ASILPOS_SUBE)).days as ModposDay[];
  const saveFoy = (f: KasaFoyu) => store.storeFoy(db, f, new Date(`${addDays(f.kasaGunu, 1)}T09:00:00+03:00`), null, ASILPOS_SUBE);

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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [u] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    stub(require.resolve("../src/server/auth/dal"), { requireAdmin: async () => ({ ...u, role: "admin" }), requireUser: async () => ({ ...u, role: "admin" }) });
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
    await db.execute(sql`TRUNCATE modpos_import_days, modpos_cash_sheets, cash_reports, activity_log RESTART IDENTITY CASCADE`);
    await db.delete(s.settings).where(eq(s.settings.key, "asilposGecisGunu"));
    await db.insert(s.settings).values({ key: "asilposGecisGunu", value: SWITCH });
    // 18 Kasım: kasa raporu; 19 Kasım: kapanmış föy; 20 Kasım: açık föy (içe aktarılan geçer)
    await db.insert(s.cashReports).values({ date: "2026-11-18", branchId: ASILPOS_SUBE, zNo: "RAPOR", receipts: 3, zTotal: 500, cash: 200, card: 300, discounts: 0, submittedByName: "Ayşe" });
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

  test("önizleme yazmaz; onay yazar; uç rapor > föy > içe aktarılan sırasıyla verir; var olan rapor ve föy değişmez", async () => {
    const pre = await actions.previewModposHistory(form(FILE));
    assert.ok(pre.ok, pre.ok ? "" : pre.error);
    assert.deepEqual(pre.data.counts, { yeni: 4, guncel: 0, rapor: 1, foy: 1, gecis: 1, eski: 0 });
    assert.equal(pre.data.writeCount, 6);
    assert.equal(pre.data.switchDay, SWITCH);
    assert.deepEqual([pre.data.from, pre.data.to], ["2026-11-16", "2026-11-21"]);
    // Kasaya gidecekler: 16, 17, 20, 21 Kasım
    assert.equal(pre.data.ciro, 1_150 + 2_150 + 5_150 + 6_150);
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
        ["2026-11-18", "kasa_raporu", 500, "RAPOR"],
        ["2026-11-19", "foy", 700, "FOY-19"],
        ["2026-11-20", "ice_aktarim", 5_150, "2026-20"],
        ["2026-11-21", "ice_aktarim", 6_150, "2026-21"],
      ],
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
    assert.equal(log[0].action, "ModPOS geçmişi içe aktarıldı");
    assert.match(log[0].detail ?? "", /6 gün \(4 yeni, 2 günde kasa raporu ya da föy geçer, geçiş günü ve sonrası 1 gün alınmadı\)/);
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
    assert.equal((await db.select().from(s.activityLog).where(eq(s.activityLog.action, "ModPOS içe aktarması geri alındı"))).length, 1);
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
});
