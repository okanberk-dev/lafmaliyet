// Mağaza'nın bölümlerinin göçü (docs/MAGAZA-STOK.md › Mağaza'nın bölümleri; göç `*_magaza_bolumleri.sql`), gerçek Postgres'te:
// - göç yalnız gevşetir: bölümün deposu boş kalabilir (boş: Mağaza), bölüm sayımı deposuz da yazılır; veri yazmaz, silmez;
// - göçten önceki bölüm, belge ve hareket kayıtları göçten sonra bayt bayt aynı;
// - göçten sonra ad Mağaza'da şube başına büyük-küçük harf ayrımsız tekil, depodaki tekillik olduğu gibi; bölüm sayımının
//   öteki koşulları durur;
// - önceki sürüm aynı veritabanıyla çalışır: depolu kaydı eskisi gibi yazılır; ikinci göç bir şey yapmaz.
//
// MAGAZA_BOLUMLERI_GOC_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler. Göç dosyası numarayla değil adıyla bulunur.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-bolumleri-goc-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const SERVER_URL = process.env.MAGAZA_BOLUMLERI_GOC_TEST_DATABASE_URL;
const DB_NAME = `lm_magaza_bolumleri_goc_${process.pid}`;
const DOSYA = readdirSync("drizzle").find((f) => /^\d+_magaza_bolumleri\.sql$/.test(f));
const ETIKET = DOSYA?.replace(/\.sql$/, "");

/** Göçün dört deyimi */
const IZINLI: RegExp[] = [
  /^ALTER TABLE "magaza_stok_belgeleri" DROP CONSTRAINT "magaza_stok_belgeleri_sayim_bolumleri_ck";$/,
  /^ALTER TABLE "magaza_depo_bolumleri" ALTER COLUMN "depo_id" DROP NOT NULL;$/,
  /^CREATE UNIQUE INDEX "magaza_depo_bolumleri_magaza_ad_uq" ON "magaza_depo_bolumleri" USING btree \("branch_id",lower\("ad"\)\) WHERE depo_id is null;$/,
  /^ALTER TABLE "magaza_stok_belgeleri" ADD CONSTRAINT "magaza_stok_belgeleri_sayim_bolumleri_ck" CHECK /,
];

test("Mağaza'nın bölümlerinin göçü: yalnız gevşeten dört deyim", () => {
  assert.ok(DOSYA, "göç dosyası (_magaza_bolumleri.sql) var");
  const ifadeler = readFileSync(join("drizzle", DOSYA), "utf8")
    .split("--> statement-breakpoint")
    .map((x) => x.trim())
    .filter(Boolean);
  assert.equal(ifadeler.length, IZINLI.length);
  for (const x of ifadeler) assert.ok(IZINLI.some((r) => r.test(x)), `izinli olmayan deyim: ${x.slice(0, 160)}`);
  assert.doesNotMatch(ifadeler.join("\n"), /\b(UPDATE\s+"?\w+"?\s+SET|DELETE\s+FROM|INSERT\s+INTO|TRUNCATE|RENAME|DROP TABLE|DROP COLUMN)\b/i);
});

describe("Mağaza'nın bölümlerinin göçü, veritabanında", { skip: !SERVER_URL && "MAGAZA_BOLUMLERI_GOC_TEST_DATABASE_URL yok" }, () => {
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
    // Bir önceki göçte kalmış veritabanı
    eskiGoc = mkdtempSync(join(tmpdir(), "magaza-bolumleri-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === ETIKET);
    assert.ok(sira > 0, "göç günlükte");
    const girdiler = gunluk.entries;
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: girdiler.slice(0, sira) }));
    await migrate(db, { migrationsFolder: eskiGoc });
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: girdiler.slice(0, sira + 1) }));
  });

  after(async () => {
    await pg?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (eskiGoc) rmSync(eskiGoc, { recursive: true, force: true });
  });

  test("dolu tablonun kayıtları bayt bayt aynı; Mağaza'nın bölümü ve bölüm sayımı göçten sonra yazılır", async () => {
    for (const [id, sira] of [["nairobi", 4], ["mombasa", 5]] as const)
      await pg.unsafe(`
        INSERT INTO branches (id, name, sort_order, kind, pos_source, active, country, currency, business_type, sector, locale, features)
        VALUES ('${id}', '${id}', ${sira}, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ARRAY['barkod','stok','sayim'])`);
    const depo = Number((await pg.unsafe(`INSERT INTO magaza_depolari (branch_id, ad) VALUES ('nairobi', 'Arka depo') RETURNING id`))[0].id);
    const bolum = async (ad: string, d: number | null, sube = "nairobi") =>
      Number((await pg.unsafe(`INSERT INTO magaza_depo_bolumleri (branch_id, depo_id, ad) VALUES ('${sube}', ${d ?? "NULL"}, '${ad}') RETURNING id`))[0].id);
    let surum = 0;
    const sayim = async (depoId: number | null, bolumler: string | null, kapsam = "bolum") =>
      Number(
        (
          await pg.unsafe(`INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, surum, kapsam, depo_id, sayim_bolumleri)
            VALUES ('nairobi', 'sayim', 'iptal', ${++surum}, '${kapsam}', ${depoId ?? "NULL"}, ${bolumler === null ? "NULL" : `'${bolumler}'::jsonb`}) RETURNING id`)
        )[0].id,
      );
    const raf = await bolum("Raf A1", depo);
    const belge = await sayim(depo, `{"${raf}": {"ad": "Raf A1", "eklendi": "2026-12-20T08:00:00.000Z"}}`);
    const urun = Number((await pg.unsafe(`INSERT INTO perakende_urunler (branch_id, ad, fiyat) VALUES ('nairobi', 'Pillow', 100000) RETURNING id`))[0].id);
    await pg.unsafe(`INSERT INTO magaza_stok_bolum_hareketleri (branch_id, bolum_id, urun_id, miktar, belge_id, an) VALUES ('nairobi', ${raf}, ${urun}, 3, ${belge}, now())`);
    // Göçten önce Mağaza'nın bölümü yazılamıyordu
    await assert.rejects(bolum("Koridor 1", null), /null value in column "depo_id"/);
    await assert.rejects(sayim(null, "{}"), /magaza_stok_belgeleri_sayim_bolumleri_ck/);

    const anlik = async () => {
      const oku = async (t: string) => (await pg.unsafe(`SELECT row_to_json(x)::text AS j FROM ${t} x ORDER BY id`)).map((r) => r.j as string);
      return { bolumler: await oku("magaza_depo_bolumleri"), belgeler: await oku("magaza_stok_belgeleri"), hareketler: await oku("magaza_stok_bolum_hareketleri") };
    };
    const once = await anlik();
    assert.deepEqual([once.bolumler.length, once.belgeler.length, once.hareketler.length], [1, 1, 1]);
    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), once, "göç kayıtlara dokunmaz");

    // Mağaza'nın adı şubede tekil; depodaki ve öteki şubedeki aynı ad serbest
    const koridor = await bolum("Koridor 1", null);
    await assert.rejects(bolum("KORIDOR 1", null), /magaza_depo_bolumleri_magaza_ad_uq/);
    await bolum("Koridor 1", depo);
    await bolum("Raf A1", null);
    await bolum("Koridor 1", null, "mombasa");
    await assert.rejects(bolum("raf a1", depo), /magaza_depo_bolumleri_ad_uq/);
    await assert.rejects(bolum(" Koridor 2", null), /magaza_depo_bolumleri_ad_ck/);

    // Bölüm sayımı Mağaza'da da yazılır; nesne ve kapsam koşulu durur
    const magaza = await sayim(null, `{"${koridor}": {"ad": "Koridor 1"}}`);
    await assert.rejects(sayim(null, "[]"), /magaza_stok_belgeleri_sayim_bolumleri_ck/);
    await assert.rejects(sayim(null, "{}", "tam"), /magaza_stok_belgeleri_sayim_bolumleri_ck/);
    // Kullanılan bölüm silinmez, Mağaza'da da
    await pg.unsafe(`INSERT INTO magaza_stok_bolum_hareketleri (branch_id, bolum_id, urun_id, miktar, belge_id, an) VALUES ('nairobi', ${koridor}, ${urun}, 2, ${magaza}, now())`);
    await assert.rejects(pg.unsafe(`DELETE FROM magaza_depo_bolumleri WHERE id = ${koridor}`), /foreign key constraint/);

    // İkinci göç bir şey yapmaz
    const son = await anlik();
    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), son);
  });
});
