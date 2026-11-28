// AsilPOS'a geçen şubede ModPOS'a hiç gidilmez, gerçek Postgres'te (src/lib/modpos/kapsam.ts; src/server/modpos/sync.ts,
// src/server/bell/modpos.ts; docs/MODPOS-API.md › Hangi şubede görünür). Canlıdaki durum: Tuzla ModPOS'ta, Marina AsilPOS'ta
// (sahibin sözü, 28 Kasım 2026: "Marina için ModPOS artık yok"). Marina'nın anahtarı ortamda dursa da sabah işi ve "Bu günü
// çek"in koşucusu Marina için istek göndermez, föy yazmaz, durum satırı açmaz; zil Marina'nın anahtarını sormaz. Tuzla'nın
// çekimi, föyü ve uyarısı bugünkü gibi.
//
// Test kendi geçici veritabanını açar (MODPOS_TEST_DATABASE_URL'in sunucusunda), migration'ları uygular, sonunda siler.
// Anahtarlar sahtedir; ağa çıkılmaz (istekler sahte fetch'e gider).
//
// MODPOS_TEST_DATABASE_URL verilmezse atlanır.
// Çalıştırma: MODPOS_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/modpos-asilpos-sube-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { SUBE_AYAR_GRUBU } from "../src/lib/asilpos/eski-adlar";
import { addDays } from "../src/lib/reminders";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MODPOS_TEST_DATABASE_URL;
const DB_NAME = `laffogato_modpos_asilpos_${process.pid}`;
const FIX = join(__dirname, "fixtures", "modpos");

const TUZLA_KEY = "sk_test_tuzla_0123456789abcdef0123";
const MARINA_KEY = "sk_test_marina_0123456789abcdef012";
/** 12 Kasım 08:00; çekilen gün 10 Kasım (kesin) */
const NOW = new Date("2026-11-12T08:00:00+03:00");
const DAY = "2026-11-10";

/** İki kasalı föy (KASA-1, KASA-2), kasaların şube adlarıyla: Tuzla'nın anahtarı markaya bağlıysa Marina'nın kasası da gelir */
function foyXml(day: string, subeler: [string, string]): string {
  let i = 0;
  return readFileSync(join(FIX, "iki-kasa.xml"), "utf8")
    .replace("<kasaGunu>2026-10-31</kasaGunu>", `<kasaGunu>${day}</kasaGunu>`)
    .replace("<olusturulma>2026-11-01T08:05:00+03:00</olusturulma>", `<olusturulma>${addDays(day, 1)}T07:30:00+03:00</olusturulma>`)
    .replace(/<sube>Örnek Şube<\/sube>/g, () => `<sube>${subeler[i++]}</sube>`);
}

const ok = (body: string, kalan = 1) =>
  new Response(body, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "X-Kota-Hak": "2", "X-Kota-Kalan": String(kalan), "X-Kota-Yenilenme": "2026-11-13T00:00:00+03:00" } });

/** Sahte ModPOS: her anahtar yanıt alır (Marina'nınki de), istekler kaydedilir: Marina'nın anahtarıyla istek gitmemeli */
function modpos() {
  const calls: { key: string; day: string }[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const key = new Headers(init?.headers).get("x-api-key") ?? "";
    const day = new URL(String(input)).searchParams.get("tarih")!;
    calls.push({ key, day });
    return ok(foyXml(day, ["LAF FOGATO TUZLA", "LAF FOGATO MARINA"]));
  }) as typeof fetch;
  return { impl, calls };
}

describe("AsilPOS'a geçen şubede ModPOS yok: veritabanında", { skip: !SERVER_URL && "MODPOS_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let store: typeof import("../src/server/modpos/store");
  let sync: typeof import("../src/server/modpos/sync");
  let bell: typeof import("../src/server/bell/modpos");

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, DB_POOL_MAX: "5" });
    const require = createRequire(import.meta.url);
    const marker = require.resolve("server-only");
    require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    // Canlıdaki gibi: Tuzla ModPOS'ta (göç 0057'nin kaydı), Marina AsilPOS'ta ve geçiş günü 22 Kasım (şube ayarı)
    await db.insert(s.branches).values({ id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", sortOrder: 2 }).onConflictDoNothing();
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "marina"));
    await db.insert(s.branchSettings).values({ branchId: "marina", grp: SUBE_AYAR_GRUBU, value: { switchDay: "2026-11-22" } }).onConflictDoNothing();
    store = await import("../src/server/modpos/store");
    sync = await import("../src/server/modpos/sync");
    bell = await import("../src/server/bell/modpos");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE modpos_cash_sheets, integration_state`);
  });

  const rowOf = async (branchId: string, day = DAY) =>
    (await db.select().from(s.modposCashSheets).where(and(eq(s.modposCashSheets.day, day), eq(s.modposCashSheets.branchId, branchId))))[0];
  const opts = (fetchImpl: typeof fetch, o: Partial<Parameters<typeof import("../src/server/modpos/sync").syncModpos>[1]> = {}) => ({
    now: NOW,
    deadlineAt: Date.now() + 60_000,
    db,
    fetchImpl,
    // İki şubenin de anahtarı ortamda: Marina'nınki kalmış olsa da kullanılmamalı
    env: { MODPOS_SYNC_FROM: "2026-11-01", MODPOS_API_KEY: TUZLA_KEY, MODPOS_API_KEY_MARINA: MARINA_KEY },
    ...o,
  });

  test("kütük: Marina'nın kasa programı AsilPOS, ModPOS'lu tek şube Tuzla (tek kural: kapsam.ts)", async () => {
    const { listBranches } = await import("../src/server/branches");
    const { hasModpos, modposNames } = await import("../src/lib/modpos/kapsam");
    const branches = await listBranches(db);
    assert.equal(branches.find((b) => b.id === "marina")?.posSource, "asilpos");
    assert.equal(hasModpos(branches.find((b) => b.id === "marina")), false);
    assert.deepEqual(modposNames(branches), ["Tuzla"]);
  });

  test("sabah işi: yalnız Tuzla'nın anahtarıyla istek; Tuzla'nın föyü bugünkü gibi yazılır, Marina'ya föy ve durum yazılmaz", async () => {
    const m = modpos();
    const r = await sync.syncModposAll("cron", opts(m.impl, { days: [DAY] }));
    assert.equal(r.status, "ok");
    assert.deepEqual(m.calls, [{ key: TUZLA_KEY, day: DAY }], "Marina'nın anahtarıyla istek yok");
    assert.deepEqual(
      r.days.map((d) => [d.branchId, d.day, d.result]),
      [["tuzla", DAY, "yeni"]],
    );
    // Tuzla'nın föyü yazıldı (kendi kasası); föyde görünen Marina kasası hiçbir yere yazılmadı
    const tuzla = await rowOf("tuzla");
    assert.ok(tuzla, "Tuzla'nın föyü yazılmalı");
    assert.deepEqual(tuzla.sheet.kasalar.map((k) => k.kasaAdi), ["KASA-1"]);
    assert.equal(await rowOf("marina"), undefined, "Marina'nın günü yazılmadı");
    // Durum yalnız Tuzla'nın (integration_state › modpos); Marina'nın satırı açılmadı
    const keys = (await db.select({ key: s.integrationState.key }).from(s.integrationState)).map((x) => x.key).sort();
    assert.deepEqual(keys, ["modpos"]);
    assert.equal((await store.readModposState(db, "marina")).runs.length, 0);
    assert.equal((await store.readModposState(db, "tuzla")).runs.length, 1);
  });

  test("'Bu günü çek'in koşucusu Marina için çalışmaz (istek yok, 'off'); Tuzla için çalışır", async () => {
    const m = modpos();
    const off = await sync.syncModpos("elle", opts(m.impl, { days: [DAY], branchId: "marina" }));
    assert.deepEqual(off, { status: "off", days: [], left: null });
    assert.deepEqual(m.calls, [], "Marina için istek gitmedi");
    assert.equal((await store.readModposState(db, "marina")).runs.length, 0);
    const on = await sync.syncModpos("elle", opts(m.impl, { days: [DAY], branchId: "tuzla" }));
    assert.equal(on.status, "ok");
    assert.deepEqual(m.calls, [{ key: TUZLA_KEY, day: DAY }]);
  });

  test("zil: Marina'nın anahtarı bozuk olsa da 'ModPOS'tan veri çekilemiyor' uyarısı yok; Tuzla'nın uyarısı bugünkü gibi", async () => {
    const saved = { t: process.env.MODPOS_API_KEY, m: process.env.MODPOS_API_KEY_MARINA, v: process.env.VERCEL_ENV };
    try {
      // İkisi de biçimi bozuk (kısa): ModPOS'lu şubede uyarı olur, AsilPOS'lu şubede hiç sorulmaz
      Object.assign(process.env, { MODPOS_API_KEY: "kisa", MODPOS_API_KEY_MARINA: "kisa" });
      delete process.env.VERCEL_ENV;
      const all = await bell.modposKeyBell("hepsi", NOW);
      assert.deepEqual(
        all.map((n) => n.id),
        ["modpos-anahtar-bicim"],
        "yalnız Tuzla'nın uyarısı",
      );
      assert.deepEqual(await bell.modposKeyBell("marina", NOW), [], "Marina seçiliyken satır yok");
      assert.equal((await bell.modposKeyBell("tuzla", NOW)).length, 1);
    } finally {
      for (const [k, v] of [
        ["MODPOS_API_KEY", saved.t],
        ["MODPOS_API_KEY_MARINA", saved.m],
        ["VERCEL_ENV", saved.v],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
