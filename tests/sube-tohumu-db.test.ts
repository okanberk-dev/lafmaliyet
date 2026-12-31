// Şube tohumu (scripts/seed.ts › ensureBranchSeed) gerçek veritabanında: göç 0057 Tuzla'yı eski kasayla açar; hiç kasa kaydı
// olmayan yeni veritabanında kasa AsilPOS olur, kaydı olan (eski yedekten dönmüş) veritabanında satır değişmez.
// Çalıştırma: SUBE_TOHUMU_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/sube-tohumu-db.test.ts

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";

const SUNUCU = process.env.SUBE_TOHUMU_TEST_DATABASE_URL;

/** Göçleri işlenmiş boş veritabanında `once`, sonra tohum; Tuzla'nın kasasını döndürür */
async function tuzlaKasasi(ad: string, once: (db: import("../src/server/db").DB) => Promise<unknown>): Promise<{ onceki: string; sonraki: string }> {
  const { createDb } = await import("../src/server/db");
  const { runSeed } = await import("../scripts/seed");
  const vt = `sube_tohumu_${ad}_${process.pid}`;
  const admin = postgres(SUNUCU!, { max: 1 });
  const url = new URL(SUNUCU!);
  url.pathname = `/${vt}`;
  try {
    await admin.unsafe(`CREATE DATABASE ${vt}`);
    const db = createDb(url.href, 1);
    const kasa = async () => (await db.select({ kasa: s.branches.posSource }).from(s.branches).where(eq(s.branches.id, "tuzla")))[0].kasa;
    try {
      await migrate(db, { migrationsFolder: "drizzle" });
      await once(db);
      const onceki = await kasa();
      await runSeed({ url: url.href });
      return { onceki, sonraki: await kasa() };
    } finally {
      await db.$client.end();
    }
  } finally {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${vt} WITH (FORCE)`);
    await admin.end();
  }
}

describe("şube tohumu", { skip: !SUNUCU && "SUBE_TOHUMU_TEST_DATABASE_URL yok" }, () => {
  test("yeni veritabanında Tuzla'nın kasası AsilPOS olur; kasa kaydı varsa eski kasa kalır", async () => {
    assert.deepEqual(await tuzlaKasasi("bos", async () => {}), { onceki: "modpos", sonraki: "asilpos" });
    const kayitli = await tuzlaKasasi("dolu", (db) => db.insert(s.cashReports).values({ date: "2026-10-20", branchId: "tuzla", submittedByName: "Deneme" }));
    assert.deepEqual(kayitli, { onceki: "modpos", sonraki: "modpos" });
  });
});
