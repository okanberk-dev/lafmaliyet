// Gün sonu işleri bağlantı havuzunu kilitlemez (gerçek Postgres; docs/ASILPOS.md › Kasa zinciri):
// - panel açılınca kasa bekleyen günleri art arda gönderir; daha sonraki bir günün raporu hazırken 7 eski gün aynı anda gelir
//   (havuz 5 bağlantı, veritabanı 3 ms uzakta): hepsi biter, bu sırada öteki sorgular da yanıt alır, zincir doğru kalır;
//   aynısı bekleyen gün sonu fotoğraflarıyla
// - aynı anda başlayan 5 gün biter
// - kilidi tutan işlem ikinci bir bağlantı istemez: tek bağlantılı havuzda raporun, fotoğrafın ve mal girişinin her yolu biter
// - kasanın sırası başka sunucudayken bekleyen günler havuzu doldurmaz: öteki sorgular ve öteki şubenin günü beklemez
//
// Kendi geçici veritabanını açar (ASILPOS_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: TEST_DATABASE_URL=postgres://ci:ci@localhost:5433/test_lm6b npm run test:db -- tests/gun-sonu-havuz-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import net from "node:net";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { parsePosDay } from "../src/lib/asilpos/day";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { ASILPOS_SUBE, seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.ASILPOS_TEST_DATABASE_URL;
const DB_NAME = `laffogato_gun_sonu_havuz_${process.pid}`;
/** Testin "şimdi"si: 24 Kasım 2026 01:00 (iş günü hâlâ 23 Kasım) */
const NOW = new Date("2026-11-24T01:00:00+03:00");
const SON_GUN = "2026-11-23";
/** Panel kapalıyken kasada bekleyen 7 gün */
const ESKI_GUNLER = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"];
/** Takılan iş bu kadar beklenir (yüklü bilgisayarda da biter) */
const SINIR_MS = 40_000;

const OKC = { provider: "tokenx", zReport: true, docs: 19, cash: 1_000, card: 4_000, mealCard: 0, other: 0, total: 5_000, voided: { count: 0, cash: 0, card: 0 }, vat: [{ rate: 10, total: 5_000, vat: 454.55 }] };
const tutar = (v: number | null) => ({ text: v === null ? null : String(v), value: v, confidence: "high" });
/** Yazarkasa Z'sinin okunuşu (KasaOkcRaw): günün cihaz rakamlarıyla aynı */
const okunus = (gun: string, zNo: number) => ({
  documentType: "z_report",
  fiscalMarks: { mfLogo: true, ekuNo: true, cumulativeLines: true, vatBlock: true },
  readable: true,
  title: "Z RAPORU",
  date: gun,
  time: "23:58",
  dateConfidence: "high",
  zNo: { text: String(zNo), value: zNo, confidence: "high" },
  receiptCount: { text: null, value: null, confidence: "high" },
  dailyTotal: tutar(5_000),
  dailyTotalLabel: "TOPLAM",
  kdvGroups: [{ rate: 10, total: tutar(5_000), vat: tutar(454.55), base: null }],
  totalVat: tutar(454.55),
  payments: [
    { label: "NAKİT", count: null, amount: tutar(1_000), kind: "cash" },
    { label: "KREDİ KARTI", count: null, amount: tutar(4_000), kind: "card" },
  ],
  outside: [],
  voids: tutar(null),
  discounts: tutar(null),
  cumulativeTotal: tutar(null),
  cumulativeVat: tutar(null),
  batches: [],
  issues: [],
});

const gunNo = (gun: string) => Number(gun.slice(8));

describe("gün sonu ve bağlantı havuzu: veritabanında", { skip: !SERVER_URL && "ASILPOS_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let dbModule: typeof import("../src/server/db");
  let ingest: typeof import("../src/server/asilpos/ingest");
  let gun: typeof import("../src/server/asilpos/gun-sonu");
  let foto: typeof import("../src/server/asilpos/foto");
  let reports: typeof import("../src/server/data/cash-reports");
  let stok: typeof import("../src/server/stok-girisi");
  let vekil: net.Server;
  /** Vekilin her yöndeki gecikmesi (ms): veritabanı uzakta */
  let gecikme = 0;
  const ali = { id: 0, name: "Ali", role: "admin" as const, email: "havuz-ali@ornek.com" };
  const ayse = { id: 0, name: "Ayşe", role: "staff" as const, email: "havuz-ayse@ornek.com" };
  const realFetch = globalThis.fetch;

  /** Kasanın gövdesi: açılış önceki günün sayımıyla tutar (zincir tamsa hiçbir notta fark yok), yazarkasa Z no'su ve toplamı dolu */
  const govde = (date: string, o: { sube?: string; z?: Record<string, unknown>; okc?: unknown } = {}) => ({
    version: 1,
    source: "asilpos",
    sube: o.sube ?? "marina",
    date,
    z: {
      zNo: gunNo(date),
      okcZNo: String(gunNo(date)).padStart(4, "0"),
      receipts: 26,
      zTotal: 5_000,
      cash: 1_000,
      card: 4_000,
      mealCard: 0,
      online: 0,
      other: 0,
      offRevenue: 0,
      discounts: 0,
      openingCash: 1_000 + gunNo(date),
      cashOut: 0,
      countedCash: 1_001 + gunNo(date),
      handedOver: 0,
      cashDiff: 0,
      cashIn: 0,
      expectedCash: 1_001 + gunNo(date),
      ...o.z,
    },
    lines: [{ posName: "LATTE", siteMenuId: null, slot: null, qty: 2, revenue: 400, isService: false }],
    ikram: [],
    payments: [],
    ...(o.okc === null ? {} : { okc: o.okc ?? OKC }),
  });
  const yukle = async (date: string, o: Parameters<typeof govde>[1] = {}, sube = "marina") => {
    const parsed = parsePosDay(JSON.stringify(govde(date, { sube, ...o })), NOW);
    assert.ok(parsed.ok, "gövde geçerli");
    assert.ok((await ingest.storePosDay(db, parsed.data, NOW, sube)).ok, "gün yazıldı");
  };
  /** Kasanın gönderimi ve yanıttan sonraki iş (src/app/api/pos/gun/route.ts) */
  const gonder = async (date: string) => {
    await yukle(date);
    return gun.runAsilposDayEnd(db, date, "marina", NOW);
  };
  const raporlar = () => db.select().from(s.cashReports).where(eq(s.cashReports.branchId, ASILPOS_SUBE)).orderBy(asc(s.cashReports.date));
  const yeniFoto = async (date: string) => {
    const [p] = await db
      .insert(s.photos)
      .values({ kind: "kasa-okc", storageKey: `kasa/2026/11/${randomUUID()}.png`, contentType: "image/png", sizeBytes: 100, createdBy: ayse.id, createdByName: ayse.name, expiresAt: new Date("2100-01-01T00:00:00Z") })
      .returning({ id: s.photos.id });
    await db.insert(s.aiCalls).values({ feature: "kasa-okc", model: "test-model", servedModel: "test-model", status: "ok", userId: ayse.id, photoId: p.id, ms: 1, costUsd: 0, result: okunus(date, gunNo(date)) });
    return p.id;
  };
  /** Rapor yokken eklenmiş, bekleyen gün sonu fotoğrafı */
  const bekleyenFoto = async (date: string) => {
    const id = await yeniFoto(date);
    await db.insert(s.asilposDayEnds).values({ date, branchId: ASILPOS_SUBE, pendingPhotos: [id] });
    return id;
  };

  /** Takılan işi süreyle bitirir: kimin neyi beklediğini söyler, bağlantıları koparır (sonraki test temiz başlasın) */
  const biter = async <T>(ad: string, is: Promise<T>, ms = SINIR_MS): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    const sure = new Promise<"takildi">((r) => (timer = setTimeout(() => r("takildi"), ms)));
    is.catch(() => {});
    const out = await Promise.race([is, sure]).finally(() => clearTimeout(timer));
    if (out !== "takildi") return out as T;
    const kim = await admin`select state, wait_event, count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} group by 1, 2`;
    await admin`select pg_terminate_backend(pid) from pg_stat_activity where datname = ${DB_NAME}`;
    throw new Error(`${ad}: ${ms} ms'de bitmedi (${kim.map((k) => `${k.n} ${k.state}/${k.wait_event}`).join(", ")})`);
  };
  /** `is` sürerken art arda `select 1`: yanıt sayısı ve en uzun bekleme (ms) */
  const yoklayarak = async <T>(is: Promise<T>): Promise<{ sonuc: T; yanit: number; enUzun: number }> => {
    let bitti = false;
    is.finally(() => (bitti = true)).catch(() => {});
    let yanit = 0;
    let enUzun = 0;
    const yokla = (async () => {
      while (!bitti) {
        const t0 = performance.now();
        await db.execute(sql`select 1`);
        enUzun = Math.max(enUzun, performance.now() - t0);
        if (!bitti) yanit++;
        await new Promise((r) => setTimeout(r, 20));
      }
    })();
    yokla.catch(() => {});
    const sonuc = await is;
    await yokla;
    return { sonuc, yanit, enUzun };
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    // Uygulamanın bağlantıları vekilden geçer: baytlar sırasıyla, `gecikme` kadar sonra
    const hedef = { host: url.hostname, port: Number(url.port || 5432) };
    vekil = net.createServer((istemci) => {
      const sunucu = net.connect(hedef);
      const tasi = (a: net.Socket, b: net.Socket) => a.on("data", (d) => (gecikme ? setTimeout(() => b.writable && b.write(d), gecikme) : b.write(d)));
      tasi(istemci, sunucu);
      tasi(sunucu, istemci);
      for (const [a, b] of [[istemci, sunucu], [sunucu, istemci]] as const) {
        a.on("error", () => b.destroy());
        a.on("close", () => (gecikme ? setTimeout(() => b.destroy(), gecikme * 2) : b.destroy()));
      }
    });
    await new Promise<void>((r) => vekil.listen(0, "127.0.0.1", r));
    url.hostname = "127.0.0.1";
    url.port = String((vekil.address() as net.AddressInfo).port);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, DB_POOL_MAX: "5", AUTH_SECRET: "gun-sonu-havuz-testi-icin-en-az-otuz-iki-karakterlik-anahtar", RESEND_API_KEY: "re_test_gun_sonu_havuz" });
    delete process.env.ANTHROPIC_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    for (const u of [ali, ayse]) {
      const [row] = await db.insert(s.users).values({ email: u.email, name: u.name, passwordHash: "x", role: u.role }).returning({ id: s.users.id });
      u.id = row.id;
    }
    ingest = await import("../src/server/asilpos/ingest");
    gun = await import("../src/server/asilpos/gun-sonu");
    foto = await import("../src/server/asilpos/foto");
    reports = await import("../src/server/data/cash-reports");
    stok = await import("../src/server/stok-girisi");
    globalThis.fetch = (async (input: string | URL | Request) => {
      const href = String(input instanceof Request ? input.url : input);
      if (href.startsWith("https://api.resend.com/")) return new Response(JSON.stringify({ id: "em_1" }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (href.includes("/api/panel/sales")) return new Response("{}", { status: 503 });
      throw new Error(`Beklenmeyen ağ isteği: ${href}`);
    }) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end({ timeout: 5 });
    vekil?.close();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE asilpos_day_ends, pos_daily_sales, pos_day_reports, pos_day_revisions, activity_log, staff_requests, special_days, cash_report_photos, cash_reports, cash_outs, ai_calls, photos, notification_log, integration_state, stock_entries RESTART IDENTITY CASCADE`);
    await db.delete(s.settings).where(eq(s.settings.key, "asilposGecisGunu"));
    await db.insert(s.settings).values({ key: "asilposGecisGunu", value: "2026-11-10" });
    await reports.saveCashSettings({ recipients: ["sahip@ornek.com"], emailEnabled: true, whatsapp: null });
  });

  afterEach(() => {
    gecikme = 0;
  });

  // ---------------------------------------------------------------- Art arda gelen günler

  const yediGun = async () => {
    await gonder(SON_GUN);
    gecikme = 3;
    const { sonuc, yanit, enUzun } = await biter("7 eski gün", yoklayarak(Promise.all(ESKI_GUNLER.map(gonder))));
    gecikme = 0;
    assert.deepEqual(sonuc.map((r) => [r.report, r.email]), ESKI_GUNLER.map(() => ["written", "sent"]));
    assert.ok(yanit > 0 && enUzun < 5_000, `öteki sorgular bekledi (${yanit} yanıt, en uzun ${Math.round(enUzun)} ms)`);
    const rows = await raporlar();
    assert.deepEqual(rows.map((r) => r.date), [...ESKI_GUNLER, SON_GUN]);
    // Hangi sırayla yazılırsa yazılsın her rapor kendi önceki gününe bakar (sonrakinin notu yeniden hesaplandı)
    assert.deepEqual(rows.filter((r) => r.note?.includes("devrinden")).map((r) => `${r.date}: ${r.note}`), []);
    return rows;
  };

  test("sonraki günün raporu hazırken 7 eski gün aynı anda gelir: hepsi biter, öteki sorgular yanıt alır, zincir doğru", async () => {
    await yediGun();
  });

  test("aynısı bekleyen gün sonu fotoğraflarıyla: fotoğraflar raporlarına bağlanır", async () => {
    for (const d of [...ESKI_GUNLER, SON_GUN]) await bekleyenFoto(d);
    const rows = await yediGun();
    const bagli = await db.select({ reportId: s.cashReportPhotos.reportId }).from(s.cashReportPhotos);
    assert.deepEqual(bagli.map((b) => b.reportId).sort((a, b) => a - b), rows.map((r) => r.id).sort((a, b) => a - b));
  });

  test("5 gün aynı anda başlar: hepsi biter, öteki sorgular yanıt alır", async () => {
    const gunler = ESKI_GUNLER.slice(0, 5);
    for (const d of gunler) await yukle(d);
    // Havuzun beş bağlantısı da hazır: beş işlem birbirini beklemeden açılır
    await Promise.all(gunler.map(() => db.execute(sql`select pg_sleep(0.05)`)));
    const { sonuc, yanit } = await biter("5 gün", yoklayarak(Promise.all(gunler.map((d) => gun.writeAutoReport(db, d, "marina", NOW)))));
    assert.deepEqual(sonuc, gunler.map(() => "written"));
    assert.ok(yanit > 0, "öteki sorgular yanıt almadı");
  });

  // ---------------------------------------------------------------- Kasanın sırası

  test("sıra başka sunucudayken bekleyen 7 gün havuzu doldurmaz: öteki sorgular ve öteki işler sürer, sıra gelince hepsi yazılır", async () => {
    for (const d of ESKI_GUNLER) await yukle(d);
    const baska = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false, onnotice: () => {} });
    let birak!: () => void;
    const kapi = new Promise<void>((r) => (birak = r));
    let aldi!: () => void;
    const alindi = new Promise<void>((r) => (aldi = r));
    const tutan = baska.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('kasa-zinciri:marina'))`;
      aldi();
      await kapi;
    });
    try {
      await alindi;
      const yazilan = Promise.all(ESKI_GUNLER.map((d) => gun.writeAutoReport(db, d, "marina", NOW)));
      yazilan.catch(() => {});
      // Biri sırayı veritabanında bekler
      const bekleyen = async () => (await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event = 'advisory'`)[0].n as number;
      for (const son = Date.now() + 10_000; (await bekleyen()) === 0; ) {
        assert.ok(Date.now() < son, "sırayı bekleyen gün yok");
        await new Promise((r) => setTimeout(r, 20));
      }
      await biter("sıra beklenirken öteki sorgular", Promise.all(Array.from({ length: 10 }, () => db.execute(sql`select pg_sleep(0.05)`))), 10_000);
      assert.equal(await bekleyen(), 1, "bu sunucudan sırayı veritabanında yalnız bir gün bekler");
      birak();
      assert.deepEqual(await biter("sıra gelince", yazilan), ESKI_GUNLER.map(() => "written"));
    } finally {
      birak();
      await tutan.catch(() => {});
      await baska.end({ timeout: 5 });
    }
  });

  test("sıra çok uzun süre başkasındaysa bekleyen gün sınırında düşer, kasanın sonraki günleri ve sabah işi yazar", async () => {
    for (const d of ESKI_GUNLER.slice(0, 2)) await yukle(d);
    const baska = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false, onnotice: () => {} });
    let birak!: () => void;
    const kapi = new Promise<void>((r) => (birak = r));
    let aldi!: () => void;
    const alindi = new Promise<void>((r) => (aldi = r));
    const tutan = baska.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('kasa-zinciri:marina'))`;
      aldi();
      await kapi;
    });
    try {
      await alindi;
      const t0 = Date.now();
      await assert.rejects(gun.writeAutoReport(db, ESKI_GUNLER[0], "marina", NOW, { sinirMs: 300 }), (e: { cause?: { code?: string } }) => e.cause?.code === "57014");
      assert.ok(Date.now() - t0 < 5_000);
    } finally {
      birak();
      await tutan.catch(() => {});
      await baska.end({ timeout: 5 });
    }
    assert.deepEqual(await biter("sonraki günler", Promise.all(ESKI_GUNLER.slice(0, 2).map((d) => gun.writeAutoReport(db, d, "marina", NOW)))), ["written", "written"]);
  });

  test("yanıtı hiç gelmeyen gün kasanın sırasını sınırdan uzun tutmaz", async () => {
    await yukle(ESKI_GUNLER[0]);
    const takilan = Object.assign(Object.create(db), { transaction: () => new Promise(() => {}) }) as DB;
    void gun.writeAutoReport(takilan, ESKI_GUNLER[1], "marina", NOW, { sinirMs: 300 });
    assert.equal(await biter("sıradaki gün", gun.writeAutoReport(db, ESKI_GUNLER[0], "marina", NOW, { sinirMs: 300 }), 5_000), "written");
  });

  test("sırada düşen gün ötekileri durdurmaz", async () => {
    for (const d of ESKI_GUNLER.slice(0, 3)) await yukle(d);
    const bozuk = Object.assign(Object.create(db), { transaction: () => Promise.reject(new Error("bağlantı koptu")) }) as DB;
    const [a, b, c] = await biter(
      "üç gün",
      Promise.allSettled([gun.writeAutoReport(db, ESKI_GUNLER[0], "marina", NOW), gun.writeAutoReport(bozuk, ESKI_GUNLER[1], "marina", NOW), gun.writeAutoReport(db, ESKI_GUNLER[2], "marina", NOW)]),
    );
    assert.deepEqual([a.status, b.status, c.status], ["fulfilled", "rejected", "fulfilled"]);
    assert.equal(await gun.writeAutoReport(db, ESKI_GUNLER[1], "marina", NOW), "written", "sabah işi yeniden dener");
  });

  // ---------------------------------------------------------------- Tek bağlantı

  test("kilidi tutan işlem ikinci bağlantı istemez: tek bağlantılı havuzda her yol biter", async () => {
    const global = globalThis as unknown as { __lafDb?: DB };
    const genis = db;
    const [g1, g2, g3, g4, g5, g6] = ESKI_GUNLER;
    db = global.__lafDb = dbModule.createDb(process.env.DATABASE_URL!, 1);
    const adim = <T>(ad: string, is: () => PromiseLike<T>) => biter(ad, (async () => is())(), 15_000);
    try {
      await adim("günün kaydı", () => yukle(g1));
      assert.equal(await adim("yeni rapor, yazarkasa Z'siyle", () => gun.writeAutoReport(db, g1, "marina", NOW)), "written");
      await adim("bekleyen fotoğraf", () => bekleyenFoto(g2));
      await adim("günün kaydı", () => yukle(g2));
      assert.equal(await adim("yeni rapor, bekleyen fotoğrafla", () => gun.writeAutoReport(db, g2, "marina", NOW)), "written");
      // Düzeltme: yazarkasa toplamı değişti, fotoğraf bağlı
      await adim("günün düzeltmesi", () => yukle(g2, { z: { zTotal: 5_100, cash: 1_100 }, okc: { ...OKC, cash: 1_100, total: 5_100 } }));
      assert.equal(await adim("raporun güncellenmesi", () => gun.writeAutoReport(db, g2, "marina", NOW)), "updated");
      // Elle girilen rapor: boş cihaz alanları ve bekleyen fotoğraf
      await adim("elle girilen rapor", () => db.insert(s.cashReports).values({ date: g3, branchId: ASILPOS_SUBE, zTotal: 5_000, openingCash: 1_018, countedCash: 1_019, submittedBy: ayse.id, submittedByName: ayse.name }));
      await adim("bekleyen fotoğraf", () => bekleyenFoto(g3));
      await adim("günün kaydı", () => yukle(g3));
      assert.equal(await adim("elle girilen raporun cihaz alanları", () => gun.writeAutoReport(db, g3, "marina", NOW)), "human");
      assert.equal((await raporlar()).find((r) => r.date === g3)?.okcTotal, 5_000);
      // Önceki gün kapalı işaretli ve açılış devirle tutmuyor (onNextReport)
      await adim("kapalı gün", () => db.insert(s.specialDays).values({ title: "Kapalı", kind: "kapali", dateFrom: g4, dateTo: g4, branchId: ASILPOS_SUBE, createdBy: ali.id, createdByName: ali.name }));
      await adim("günün kaydı", () => yukle(g5, { z: { openingCash: 900, zNo: gunNo(g3) + 1 } }));
      assert.equal(await adim("kapalı günden sonraki rapor", () => gun.writeAutoReport(db, g5, "marina", NOW)), "written");
      const [zil] = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Kapalı gün: açılış devirle tutmuyor"));
      assert.ok(zil, "açılış denetimi çalıştı");
      // Fotoğraf sonradan eklenir, okuma yenilenir, Banka POS fotoğraftan yazılır
      const f = await adim("fotoğraf", () => yeniFoto(g5));
      assert.equal((await adim("fotoğrafın bağlanması", () => foto.attachAsilposDayPhotoCore(db, ayse, { date: g5, branchId: "marina", photoId: f }, NOW))).status, "linked");
      assert.ok(await adim("karşılaştırmanın yenilenmesi", () => foto.refreshDayPhotoCheck(db, g5, "marina", NOW)), "karşılaştırma var");
      await adim("Banka POS'un fotoğraftan yazılması", () => foto.setAsilposBankPosCore(db, ali, { date: g5, branchId: "marina", amount: 4_000 }, NOW));
      // Günün bütün otomasyonu ve sonraki günün devri
      await adim("günün kaydı", () => yukle(g6));
      const r = await adim("günün otomasyonu", () => gun.runAsilposDayEnd(db, g6, "marina", NOW));
      assert.deepEqual([r.report, r.email], ["written", "sent"]);
      await adim("sabah işi", () => gun.catchUpAsilposDayEnds(db, NOW));
      // Kasadan mal girişi (defterin şube kilidi)
      const [sut] = await db.insert(s.ingredients).values({ name: `Süt ${randomUUID()}`, category: "Süt", unit: "ml", countUnit: "LT" }).returning({ id: s.ingredients.id });
      const giris = await adim("mal girişi", () =>
        stok.writeStockEntries({ branchId: "marina", date: g6, kind: "giris", lines: [{ ingredientId: sut.id, qty: 2, unit: "LT", factor: 1_000, amount: null }], supplier: null, note: null, clientKey: `kasa:marina:${randomUUID()}`, source: "kasa", createdBy: null, createdByName: "Kasa", db }),
      );
      assert.ok(giris.ok, JSON.stringify(giris));
    } finally {
      await db.$client.end({ timeout: 1 }).catch(() => {});
      db = global.__lafDb = genis;
    }
  });
});
