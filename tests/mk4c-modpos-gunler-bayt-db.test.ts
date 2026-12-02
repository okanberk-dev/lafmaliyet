// MK4-c (docs/planlar/modpos-veri-aktarimi.md §5.4'ün ekran kısmı): eski kasa veri yükleme ekranları kalktı, VERİ ve kasaya
// giden uç aynen kalır. Bu test ucun yanıtını (GET /api/panel/pos/modpos-gunler; serveModposDays gövdesi: version, now, sube,
// switchDay, days, urunler, urunlerAylik) sabit tarihli, üç kaynağı birden içeren (kasa raporu, kapanmış föy, içe aktarılan
// gün) ve Satışlar'a yüklenmiş ürün listeli bir veriyle BAYT düzeyinde sabitler: gövdenin SHA-256'sı MK4-c'den ÖNCEKİ
// kodla (origin/main a5cbecb0) alınmış ve yeni kodda aynı çıkmıştır. Anahtar sırası, kaynak değerleri ve sıra kuralı
// (içe aktarılan > kasa raporu > föy) da ayrıca denetlenir. Veri değişirse bu özet bilerek güncellenir.
//
// Test kendi geçici veritabanını açar (MK4C_TEST_DATABASE_URL'in sunucusunda), migration'ları uygular, siler.
// Değişken verilmezse atlanır.
// Çalıştırma: MK4C_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/mk4c-modpos-gunler-bayt-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, mock, test } from "node:test";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { parseKasaFoyu, type KasaFoyu } from "../src/lib/modpos/foy";
import { addDays } from "../src/lib/reminders";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { eskiListeYaz } from "./helpers/eski-liste";
import { storeFoy } from "./helpers/modpos-foy";
import { ASILPOS_SUBE, seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.MK4C_TEST_DATABASE_URL;
const DB_NAME = `laffogato_mk4c_bayt_${process.pid}`;
/** Testin "şimdi"si ve uç gövdesinin `now`'ı */
const NOW = "2026-12-02T09:00:00.000Z";
/** AsilPOS'un şubesinin (Marina) geçiş günü */
const SWITCH = "2026-11-22";
/** MK4-c'den önceki kodla alınan gövdenin SHA-256'sı */
const GOLDEN = "439ced8b52cb4c5085f2d7d991c8054acc6b5fe509c53cebf9ed942609180461";

const parsed = parseKasaFoyu(readFileSync(join(__dirname, "fixtures/modpos/belge-ornegi.xml"), "utf8"));
assert.ok(parsed.ok, "kitapçığın örneği okunur");
const SAMPLE = parsed.foy;

function foy(day: string, kart: number, zNo: string): KasaFoyu {
  const f = structuredClone(SAMPLE);
  const k = f.kasalar[0];
  const pay = (i: number, kod: string, satis: number) => ({ ...k.odemeler[i], kod, satis, cariTahsilat: 0, sistem: satis, defter: satis, fark: 0, kirilim: [] });
  f.kasaGunu = day;
  f.kasalar = [{ ...k, zNo, durum: "KAPALI", satis: { ...k.satis, ciro: kart, ciroDisi: 0, adisyonSayisi: 4 }, odemeler: [pay(0, "NAKIT", 0), pay(1, "KREDI_KARTI", kart)] }];
  return f;
}

describe("modpos-gunler ucu: MK4-c sonrası gövde baytı aynı (veritabanında)", { skip: !SERVER_URL && "MK4C_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "mk4c-bayt-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("üç kaynak ve ürün listeleri: gövde SHA-256'sı MK4-c'den önceki kodla aynı; anahtar sırası ve kaynak değerleri sabit", async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    await db.insert(s.settings).values({ key: "asilposGecisGunu", value: SWITCH });
    const { forgetPosBranches } = await import("../src/server/asilpos/branch");
    forgetPosBranches();
    // Kasa raporu (15, 18 Kasım), kapanmış föy (19), içe aktarılan gün (16, 17, 18, 19, 21; 18 ve 19'da rapor/föy de var)
    await db.insert(s.cashReports).values([
      { date: "2026-11-18", branchId: ASILPOS_SUBE, zNo: "RAPOR-18", receipts: 3, zTotal: 500, cash: 200, card: 300, discounts: 10, submittedByName: "Ayşe" },
      { date: "2026-11-15", branchId: ASILPOS_SUBE, zNo: null, receipts: 0, zTotal: 0, cash: 0, card: 0, discounts: 0, submittedByName: "Ayşe" },
    ]);
    await storeFoy(db, foy("2026-11-19", 700, "FOY-19"), new Date(`${addDays("2026-11-19", 1)}T09:00:00+03:00`), null, ASILPOS_SUBE);
    const gun = (date: string, card: number, vat: { rate: number; total: number; vat: number }[] | null = null) => ({
      branchId: ASILPOS_SUBE,
      date,
      batch: "bayt-testi",
      zNo: `Z-${date.slice(5)}`,
      receipts: 7,
      cash: 100,
      card,
      mealCard: 50,
      online: 20,
      other: 5,
      discounts: 12.5,
      offRevenue: 30,
      vat,
    });
    await db.insert(s.modposImports).values({ batch: "bayt-testi", branchId: ASILPOS_SUBE, importedBy: "Yönetici", fileName: "gunler.json", summary: { days: 5, months: [], lines: 0, from: "2026-11-16", to: "2026-11-21" } });
    await db.insert(s.modposImportDays).values([
      gun("2026-11-16", 1_001),
      gun("2026-11-17", 1_002),
      gun("2026-11-18", 3_000, [{ rate: 10, total: 3_175, vat: 288.64 }]),
      gun("2026-11-19", 4_000),
      gun("2026-11-21", 1_004),
    ]);
    // Satışlar'a yüklenmiş eski kasa ürün listeleri (Ekim ayın tamamı, Kasım 21'ine kadar)
    assert.ok(
      (
        await eskiListeYaz(db, {
          month: "2026-10",
          lines: [
            { posName: "LATTE MEDIUM", qty: 40, revenue: 8_000 },
            { posName: "TIRAMISU", qty: 12, revenue: 2_400.5 },
          ],
          branchId: ASILPOS_SUBE,
        })
      ).ok,
    );
    assert.ok((await eskiListeYaz(db, { month: "2026-11", lines: [{ posName: "LATTE MEDIUM", qty: 25, revenue: 5_000 }], branchId: ASILPOS_SUBE, through: "2026-11-21" })).ok);

    const { loadModposDays } = await import("../src/server/asilpos/modpos-gunler");
    const data = await loadModposDays(db, ASILPOS_SUBE);
    const body = { version: 1, now: new Date(NOW).toISOString(), sube: ASILPOS_SUBE, ...data };
    const json = JSON.stringify(body);

    // Anahtar sırası ve gün alanlarının sırası (kasa bilmediği alanı yok sayar; sıra sözleşmenin parçası)
    assert.deepEqual(Object.keys(body), ["version", "now", "sube", "switchDay", "days", "urunler", "urunlerAylik"]);
    assert.deepEqual(Object.keys(body.days[0]), ["date", "ciro", "kart", "nakit", "yemek", "online", "diger", "indirim", "odenmez", "ikram", "fis", "zNo", "kdv", "kaynak"]);
    // Sıra kuralı: içe aktarılan > kasa raporu > kapanmış föy; aynı gün ilki kazanır, boş gün (15 Kasım raporu) düşer
    assert.deepEqual(
      body.days.map((d) => [d.date, d.kaynak]),
      [
        ["2026-11-16", "ice_aktarim"],
        ["2026-11-17", "ice_aktarim"],
        ["2026-11-18", "ice_aktarim"],
        ["2026-11-19", "ice_aktarim"],
        ["2026-11-21", "ice_aktarim"],
      ],
    );
    assert.equal(body.urunler?.rows.length, 2, "dönem bloğu eski aylardaki yüklenmiş satırlardan");
    assert.equal(createHash("sha256").update(json).digest("hex"), GOLDEN, "gövde baytı değişti (MK4-c uç yanıtına dokunmaz)");
  });
});
