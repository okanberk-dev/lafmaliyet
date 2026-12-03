// Geride kalan kasa sürümü (TUT-1 PR-6) gerçek Postgres'te: bağlantı sorusunun `ksurum`'u şubenin satırına yazılır (aynı
// sürüm 6 saatte bir), açık kasaların sürümleri okunur, zil kanalın derlemesinden iki günden uzun geride kalan kasayı söyler
// (Tuzla ve Marina aynı kural), kanal okunamazsa uyarı yok. Saf kısım tests/kasa-surum.test.ts.
//
// KASA_SURUM_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: KASA_SURUM_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/kasa-surum-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.KASA_SURUM_TEST_DATABASE_URL;
const DB_NAME = `lm_kasa_surum_${process.pid}`;

describe("kasa sürümü: veritabanında", { skip: !SERVER_URL && "KASA_SURUM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ks: typeof import("../src/server/asilpos/kasa-surum");

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasa-surum-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const p = require.resolve("server-only");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    // İki şube de AsilPOS (canlıdaki gibi)
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    ks = await import("../src/server/asilpos/kasa-surum");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const at = async (branch: string) =>
    ((await db.execute(sql`select value from integration_state where key = ${`pos_kasa_surum:${branch}`}`)) as unknown as { value: { surum: string; at: string } }[])[0]?.value ?? null;

  test("yazım: ilk sürüm, aynı sürüm 6 saat içinde yeniden yazılmaz, yeni sürüm hemen", async () => {
    const t0 = new Date("2026-12-02T18:00:00Z");
    await ks.noteKasaSurum(db, "marina", "0.7.0", 1796150000, t0);
    await ks.noteKasaSurum(db, "marina", "0.7.0", 1796150000, new Date(t0.getTime() + 3_600_000));
    assert.deepEqual(await at("marina"), { surum: "0.7.0", build: 1796150000, at: t0.toISOString() }, "aynı sürüm bir saat sonra yazılmaz");
    const t7 = new Date(t0.getTime() + 7 * 3_600_000);
    await ks.noteKasaSurum(db, "marina", "0.7.0", 1796150000, t7);
    assert.equal((await at("marina"))?.at, t7.toISOString(), "6 saatten sonra son görülme yenilenir");
    await ks.noteKasaSurum(db, "tuzla", "0.11.0", 1796200000, t0);
    await ks.noteKasaSurum(db, "tuzla", "0.12.0", 1796251939, new Date(t0.getTime() + 60_000));
    assert.equal((await at("tuzla"))?.surum, "0.12.0", "yeni sürüm hemen");
    assert.deepEqual((await ks.readKasaSurumleri(db)).map((r) => [r.branchId, r.name, r.surum]).sort(), [
      ["marina", "Marina", "0.7.0"],
      ["tuzla", "Tuzla", "0.12.0"],
    ]);
  });

  test("zil: kanaldan geride kalan kasa (Marina), güncel olan (Tuzla) yok; kanal okunamazsa yok", async () => {
    const kanal = { v: 1, version: "0.12.0", build: 1796251939, date: "2026-12-02T22:52:19.000Z" };
    const fake = (async () => new Response(JSON.stringify(kanal), { status: 200 })) as unknown as typeof fetch;
    ks.kanalOnbellegiSifirla();
    const rows = await ks.kasaSurumBell(db, new Date("2026-12-05T09:00:00Z"), fake);
    assert.deepEqual(
      rows.map((r) => [r.id, r.kind, r.title, r.href, r.group]),
      [["kasa-surum-marina-1796150000-1796251939", "warning", "Marina kasası eski sürümde (0.7.0)", "/panel/ayarlar?sube=marina#asilpos", "sistem"]],
    );
    ks.kanalOnbellegiSifirla();
    assert.deepEqual(await ks.kasaSurumBell(db, new Date("2026-12-04T09:00:00Z"), fake), [], "kanal iki günden yeni");
    ks.kanalOnbellegiSifirla();
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    assert.deepEqual(await ks.kasaSurumBell(db, new Date("2026-12-05T09:00:00Z"), down), [], "kanal okunamazsa uyarı yok");
  });
});
