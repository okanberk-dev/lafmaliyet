// Kasadan mal girişi (ST1-4b; docs/ASILPOS.md › Kasadan mal girişi) gerçek Postgres'te: imzalı malzeme listesi (fiyatsız),
// imzalı mal girişi (şube denetimi, gün, birim, tutar alınmaz, tekrar güvenli, hız sınırı), defterde ve işlem geçmişinde görünür.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/stok-girisi-kasa-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_kasa_${process.pid}`;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const NOW = new Date("2026-12-08T12:00:00+03:00");
const BASE = "https://ladmin.laffogato.net/api/panel/pos/stok";

describe("kasadan mal girişi: imzalı uçlar", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ep: typeof import("../src/server/asilpos/stok-girisi");
  let coffee = 0;
  let syrup = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-kasa-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 500, packageSize: 1000, priceSource: "manual", countUnit: "KG" })
      .returning({ id: s.ingredients.id });
    [{ id: syrup }] = await db.insert(s.ingredients).values({ name: "Eski şurup", category: "Şurup", unit: "ml", packagePrice: 100, packageSize: 700, active: false }).returning({ id: s.ingredients.id });
    await db.insert(s.stockLedgerPeriods).values({ branchId: "marina", openingCountMonth: "2026-11", startsOn: "2026-12-01", status: "acik", createdBy: "test" });
    ep = await import("../src/server/asilpos/stok-girisi");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const call = (method: "GET" | "POST", url: URL, body = "", o: { sign?: boolean } = {}) => {
    const h = o.sign === false ? { "x-laf-timestamp": null, "x-laf-signature": null } : signedHeaders(SECRET, method, url, body, NOW.getTime());
    return { branchId: "marina", secret: SECRET, url, body, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"], now: NOW };
  };
  const open = { hit: () => true };
  const post = (body: Record<string, unknown>, o: { query?: string; limiter?: { hit(): boolean } } = {}) => {
    const url = new URL(`${BASE}/giris${o.query ?? "?sube=marina"}`);
    const text = JSON.stringify(body);
    return ep.receivePosStockEntry(call("POST", url, text), { db, limiter: o.limiter ?? open });
  };
  const entry = (o: Record<string, unknown> = {}) => ({ sube: "marina", gun: "2026-12-08", kalemler: [{ malzeme: coffee, miktar: 2, birim: "KG", carpan: 1000 }], anahtar: "kasa-kayit-0001", kisi: "Ayşe", ...o });

  test("malzemeler: etkin olanlar, birimleriyle, fiyatsız; imzasız 401; başka şube 409", async () => {
    const url = new URL(`${BASE}/malzemeler?sube=marina`);
    const r = await ep.servePosStockIngredients(db, call("GET", url));
    assert.equal(r.status, 200);
    const items = (r.body as { items: Record<string, unknown>[] }).items;
    assert.deepEqual(items, [{ id: coffee, name: "Espresso çekirdeği", category: "Kahve", units: [{ unit: "KG", factor: 1000 }, { unit: "gr", factor: 1 }] }]);
    assert.ok(!JSON.stringify(r.body).match(/price|fiyat|amount|tutar/i), "fiyat yok");
    assert.equal((r.body as { faturali: boolean }).faturali, false, "şubeye fatura gelmedi");
    assert.equal((await ep.servePosStockIngredients(db, call("GET", url, "", { sign: false }))).status, 401);
    const other = new URL(`${BASE}/malzemeler?sube=tuzla`);
    assert.equal((await ep.servePosStockIngredients(db, call("GET", other))).status, 409);
  });

  test("giriş: yazılır (kasa, tutarsız), tekrar yazılmaz; gün, birim, tutar alanı, başka şube ve hız sınırı reddedilir", async () => {
    const r = await post(entry());
    assert.deepEqual([r.status, r.body], [200, { ok: true, kayit: 1, tekrar: false }]);
    const again = await post(entry());
    assert.deepEqual([again.status, again.body], [200, { ok: true, kayit: 1, tekrar: true }]);
    const rows = await db.select().from(s.stockEntries);
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].source, rows[0].amount, rows[0].qty, rows[0].date, rows[0].createdByName, rows[0].branchId], ["kasa", null, 2000, "2026-12-08", "Kasa · Ayşe", "marina"]);
    // Dünkü gün kabul (gece yarısını geçen açık gün); ileri gün ve 14 günden eskisi değil (geç gelen giriş: tests/kasa-gec-mal-girisi-db.test.ts)
    assert.equal((await post(entry({ gun: "2026-12-07", anahtar: "kasa-kayit-0002" }))).status, 200);
    assert.deepEqual((await post(entry({ gun: "2026-12-09", anahtar: "kasa-kayit-0003" }))).body, { error: "invalid", field: "gun" });
    assert.deepEqual((await post(entry({ gun: "2026-11-23", anahtar: "kasa-kayit-0009" }))).body, { error: "invalid", field: "donem" }, "açık dönemin başından önce: sayılmış gün");
    assert.deepEqual((await post(entry({ anahtar: "kasa-kayit-0004", kalemler: [{ malzeme: coffee, miktar: 2, birim: "KG", carpan: 1 }] }))).body, { error: "invalid", field: "birim" });
    assert.equal((await post({ ...entry({ anahtar: "kasa-kayit-0005" }), tutar: 500 })).status, 400, "tutar alanı yok (strict)");
    assert.equal((await post(entry({ sube: "tuzla", anahtar: "kasa-kayit-0006" }))).status, 409);
    assert.equal((await post(entry({ anahtar: "kasa-kayit-0007" }), { query: "?sube=tuzla" })).status, 409);
    const limited = await post(entry({ anahtar: "kasa-kayit-0008" }), { limiter: { hit: () => false } });
    assert.deepEqual([limited.status, limited.headers["Retry-After"]], [429, "60"]);
    assert.equal((await db.select().from(s.stockEntries)).length, 2, "yalnız iki kabul");
    const log = await db.select({ action: s.activityLog.action, user: s.activityLog.userName, branchId: s.activityLog.branchId }).from(s.activityLog).where(eq(s.activityLog.action, "Mal girişi"));
    assert.deepEqual(log, [
      { action: "Mal girişi", user: "Kasa · Ayşe", branchId: "marina" },
      { action: "Mal girişi", user: "Kasa · Ayşe", branchId: "marina" },
    ]);
  });

  test("tekrar her denetimden önce: dünkü kabulün sonraki gün yeniden denemesi 200 tekrar; pasif malzeme ve boş metin", async () => {
    // kasa-kayit-0001 8 Aralık'ta yazıldı; aynı anahtar artık kabul edilmeyen bir günle gelse de "tekrar" (400 değil)
    const retry = await post(entry({ gun: "2026-11-20", kalemler: [{ malzeme: coffee, miktar: 2, birim: "gr", carpan: 1 }, { malzeme: syrup, miktar: 1, birim: "ml", carpan: 1 }] }));
    assert.deepEqual([retry.status, retry.body], [200, { ok: true, kayit: 2, tekrar: true }]);
    assert.deepEqual((await post(entry({ anahtar: "kasa-kayit-0010", kalemler: [{ malzeme: syrup, miktar: 1, birim: "ml", carpan: 1 }] }))).body, { error: "invalid", field: "malzeme" }, "pasif malzeme");
    assert.equal((await post(entry({ anahtar: "kasa-kayit-0011", tedarikci: "  ", not: "", kisi: "" }))).status, 200);
    const [row] = await db.select().from(s.stockEntries).where(eq(s.stockEntries.clientKey, "kasa:marina:kasa-kayit-0011:0"));
    assert.deepEqual([row.supplier, row.note, row.createdByName], [null, null, "Kasa"]);
  });
});
