// Stok çıkışının ayrı "numune" nedeni (S-14, KP-49; göç 0144), gerçek Postgres'te:
// - göç 0144 yalnız nedenin denetimini genişletir: göç 0143'te kalmış dolu tabloda kayıtlar bayt bayt aynı kalır (eski
//   `ic_kullanim` çıkışı `ic_kullanim` kalır, numuneye çevrilmez);
// - göçten önce `numune` yazılamaz, sonra yazılır; bilinmeyen neden ve çıkış olmayan belgede neden hâlâ reddedilir;
// - ikinci göç bir şey yapmaz.
//
// NUMUNE_GOC_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-stok-numune-goc-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const SERVER_URL = process.env.NUMUNE_GOC_TEST_DATABASE_URL;
const DB_NAME = `lm_numune_goc_${process.pid}`;
const GOC = "drizzle/0144_magaza_stok_numune.sql";
const ETIKET = "0144_magaza_stok_numune";

describe("numune çıkış nedeninin göçü, veritabanında", { skip: !SERVER_URL && "NUMUNE_GOC_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let pg: postgres.Sql;
  let db: ReturnType<typeof drizzle>;
  let eskiGoc = "";

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    pg = postgres(url.href, { max: 1, onnotice: () => {} });
    db = drizzle(pg);
    // Göç 0143'te kalmış veritabanı: günlüğün 0144 ve sonraki girdileri çıkarılmış kopya
    eskiGoc = mkdtempSync(join(tmpdir(), "numune-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === ETIKET);
    assert.ok(sira > 0, "göç 0144 günlükte");
    const girdiler = gunluk.entries;
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: girdiler.slice(0, sira) }));
    await migrate(db, { migrationsFolder: eskiGoc });
    // Sonra yalnız 0144'e kadar göçülür: sonraki göçler bu testin konusu değil (tabloya boş sütun ekleyebilirler; kendi
    // testleri denetler)
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: girdiler.slice(0, sira + 1) }));
  });

  after(async () => {
    await pg?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (eskiGoc) rmSync(eskiGoc, { recursive: true, force: true });
  });

  test("göç 0144: yalnız denetim genişler; dolu tablonun kayıtları aynı; numune göçten sonra yazılır, bilinmeyen neden yazılmaz", async () => {
    // Dosya: yalnız nedenin denetimini kaldırıp aynı listeye numune ekleyerek kurar; veri yazmaz, sütun silmez
    const ifadeler = readFileSync(GOC, "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.replace(/^--.*$/gm, "").trim())
      .filter(Boolean);
    assert.equal(ifadeler.length, 2);
    assert.match(ifadeler[0], /^ALTER TABLE "magaza_stok_belgeleri" DROP CONSTRAINT "magaza_stok_belgeleri_neden_ck";$/);
    assert.match(ifadeler[1], /^ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_neden_ck" CHECK .*'ic_kullanim', 'numune', 'diger'\)\)\);$/);
    assert.doesNotMatch(ifadeler.join("\n"), /\b(UPDATE|DELETE|INSERT|DROP COLUMN|DROP TABLE)\b/i);

    // Göç 0143 şemasında dolu tablo: Kenya mağazası, her nedenle çıkış, mal kabul ve sayım
    await pg.unsafe(`
      INSERT INTO branches (id, name, sort_order, kind, pos_source, active, country, currency, business_type, sector, locale, features)
      VALUES ('nairobi', 'Nairobi', 4, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ARRAY['barkod','stok','malkabul','sayim'])`);
    const ekle = (tur: string, durum: string, surum: number, neden: string | null, ek = "") =>
      pg.unsafe(
        `INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, surum, neden${ek ? ", kaynak_tur" : ""}${tur === "sayim" ? ", kapsam" : ""})
         VALUES ('nairobi', '${tur}', '${durum}', ${surum}, ${neden === null ? "NULL" : `'${neden}'`}${ek ? `, '${ek}'` : ""}${tur === "sayim" ? ", 'tam'" : ""})`,
      );
    let surum = 0;
    for (const neden of ["hasar", "kayip", "tedarikciye_iade", "ic_kullanim", "diger"]) await ekle("cikis", "onaylandi", ++surum, neden);
    await ekle("cikis", "taslak", ++surum, null);
    await ekle("mal_kabul", "taslak", ++surum, null, "duzeltme");
    await ekle("sayim", "sayiliyor", ++surum, null);
    // Göçten önce numune yazılamaz
    await assert.rejects(ekle("cikis", "taslak", ++surum, "numune"), /magaza_stok_belgeleri_neden_ck/);
    const anlik = async () => (await pg.unsafe(`SELECT row_to_json(b)::text AS j FROM magaza_stok_belgeleri b ORDER BY id`)).map((r) => r.j as string);
    const once = await anlik();
    assert.equal(once.length, 8);

    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), once, "göç kayıtlara dokunmaz (bayt bayt)");
    assert.deepEqual(
      (await pg.unsafe(`SELECT neden FROM magaza_stok_belgeleri WHERE neden IS NOT NULL ORDER BY id`)).map((r) => r.neden),
      ["hasar", "kayip", "tedarikciye_iade", "ic_kullanim", "diger"],
      "eski iç kullanım çıkışı iç kullanım kalır",
    );

    // Göçten sonra: numune yazılır; bilinmeyen neden ve çıkış olmayan belgede neden yazılmaz
    await ekle("cikis", "taslak", ++surum, "numune");
    await assert.rejects(ekle("cikis", "taslak", ++surum, "hediye"), /magaza_stok_belgeleri_neden_ck/);
    await assert.rejects(ekle("mal_kabul", "taslak", ++surum, "numune", "duzeltme"), /magaza_stok_belgeleri_neden_ck/);

    // İkinci göç bir şey yapmaz
    const sonra = await anlik();
    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), sonra);
  });
});
