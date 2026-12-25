// Depo bölümlerinin göçü (docs/MAGAZA-STOK.md › Depo bölümleri; göç `*_magaza_depo_bolumleri.sql`), gerçek Postgres'te:
// - göç yalnız ekleme: iki yeni tablo, iki boş bırakılabilir sütun, kısıtlar ve dizinler; hiçbir DROP yok;
// - göçten önce yazılmış belge, okutma ve özet kayıtları göçten sonra bayt bayt aynı (yeni sütunlar boş);
// - göçten sonra: bölümün adı depoda büyük-küçük harf ayrımsız tekil ve 1 ile 40 harf; miktar sıfır olmaz; hareketin kaynağı ya
//   belge ya işlem; belgede bölüm ve ürün başına tek satır; sayımda ve deposuz belgede varsayılan bölüm yazılmaz; kullanılan
//   bölüm silinmez;
// - ikinci göç bir şey yapmaz.
//
// DEPO_BOLUMLERI_GOC_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler. Göç dosyası numarayla değil son ekiyle bulunur.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-depo-bolumleri-goc-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const SERVER_URL = process.env.DEPO_BOLUMLERI_GOC_TEST_DATABASE_URL;
const DB_NAME = `lm_depo_bolumleri_goc_${process.pid}`;
const DOSYA = readdirSync("drizzle").find((f) => f.endsWith("_magaza_depo_bolumleri.sql"));
const ETIKET = DOSYA?.replace(/\.sql$/, "");

/** Göçün izinli deyim biçimleri: her deyim bunlardan birine uyar */
const IZINLI: RegExp[] = [
  /^CREATE TABLE "(magaza_depo_bolumleri|magaza_stok_bolum_hareketleri)" \(/,
  /^ALTER TABLE "(magaza_stok_belgeleri|magaza_stok_okutmalari)" ADD COLUMN "bolum_id" integer;$/,
  /^ALTER TABLE "(magaza_depo_bolumleri|magaza_stok_bolum_hareketleri|magaza_stok_belgeleri|magaza_stok_okutmalari)" ADD CONSTRAINT "[a-z0-9_]+" (FOREIGN KEY|CHECK) /,
  /^CREATE (UNIQUE )?INDEX "[a-z0-9_]+" ON "(magaza_depo_bolumleri|magaza_stok_bolum_hareketleri|magaza_stok_okutmalari)" USING btree /,
];

describe("depo bölümlerinin göçü, veritabanında", { skip: !SERVER_URL && "DEPO_BOLUMLERI_GOC_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let pg: postgres.Sql;
  let db: ReturnType<typeof drizzle>;
  let eskiGoc = "";

  before(async () => {
    assert.ok(DOSYA && ETIKET, "göç dosyası (_magaza_depo_bolumleri.sql) var");
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    pg = postgres(url.href, { max: 1, onnotice: () => {} });
    db = drizzle(pg);
    // Bir önceki göçte kalmış veritabanı: günlüğün bu göç ve sonraki girdileri çıkarılmış kopya
    eskiGoc = mkdtempSync(join(tmpdir(), "depo-bolumleri-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === ETIKET);
    assert.ok(sira > 0, "göç günlükte");
    const girdiler = gunluk.entries;
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: girdiler.slice(0, sira) }));
    await migrate(db, { migrationsFolder: eskiGoc });
    // Sonra yalnız bu göçe kadar göçülür: sonraki göçler bu testin konusu değil (tabloya boş sütun ekleyebilirler; kendi
    // testleri denetler)
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: girdiler.slice(0, sira + 1) }));
  });

  after(async () => {
    await pg?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (eskiGoc) rmSync(eskiGoc, { recursive: true, force: true });
  });

  test("dosya: yalnız ekleme; her deyim izinli biçimde; yeni sütunlar boş bırakılabilir ve varsayılansız", () => {
    const ifadeler = readFileSync(join("drizzle", DOSYA!), "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.replace(/^--.*$/gm, "").trim())
      .filter(Boolean);
    assert.ok(ifadeler.length > 10);
    for (const x of ifadeler) assert.ok(IZINLI.some((r) => r.test(x)), `izinli olmayan deyim: ${x.slice(0, 160)}`);
    assert.doesNotMatch(ifadeler.join("\n"), /\b(UPDATE\s+"?\w+"?\s+SET|DELETE\s+FROM|INSERT\s+INTO|TRUNCATE|DROP|RENAME|ALTER COLUMN)\b/i);
    assert.equal(ifadeler.filter((x) => /ADD COLUMN/.test(x)).length, 2);
  });

  test("dolu tablonun kayıtları bayt bayt aynı; bölüm ve hareket kuralları göçten sonra veritabanında", async () => {
    await pg.unsafe(`
      INSERT INTO branches (id, name, sort_order, kind, pos_source, active, country, currency, business_type, sector, locale, features)
      VALUES ('nairobi', 'Nairobi', 4, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ARRAY['barkod','stok','malkabul','sayim','icdepo'])`);
    const depo = Number((await pg.unsafe(`INSERT INTO magaza_depolari (branch_id, ad) VALUES ('nairobi', 'Arka depo') RETURNING id`))[0].id);
    const ust = Number((await pg.unsafe(`INSERT INTO magaza_depolari (branch_id, ad) VALUES ('nairobi', 'Üst kat') RETURNING id`))[0].id);
    let surum = 0;
    const belge = async (tur: string, ek: Record<string, string | number | null>) => {
      const a: Record<string, string | number | null> = { branch_id: "nairobi", tur, durum: tur === "sayim" ? "iptal" : "taslak", surum: ++surum, ...(tur === "sayim" ? { kapsam: "tam" } : {}), ...ek };
      const deger = (v: string | number | null) => (v === null ? "NULL" : typeof v === "string" ? `'${v}'` : String(v));
      return Number((await pg.unsafe(`INSERT INTO magaza_stok_belgeleri (${Object.keys(a).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(a).map(deger).join(", ")}) RETURNING id`))[0].id);
    };
    const mk = await belge("mal_kabul", { kaynak_tur: "duzeltme", not: "Raf", depo_id: depo });
    await belge("transfer", { hedef_depo_id: depo });
    await belge("sayim", { depo_id: depo });
    await pg.unsafe(`INSERT INTO magaza_stok_okutmalari (id, belge_id, barkod, barkod_norm, adet, bolum, cihaz, zaman, istemci_zamani)
      VALUES ('00000000-0000-4000-8000-000000000001', ${mk}, '8680000000013', '8680000000013', 2, 'Raf 1', 'telefon-01', now(), now())`);
    await pg.unsafe(`
      INSERT INTO magaza_stok_ozetleri (branch_id, egitim, an, neden, bakiyeler, depo_bakiyeleri, kasa_kimligi, anahtar)
      VALUES ('nairobi', false, now(), 'belge', '[[1, 4]]'::jsonb, '[[${depo}, 1, 2]]'::jsonb, 'kasa_0001', 'a1')`);
    const anlik = async () => ({
      belgeler: (await pg.unsafe(`SELECT row_to_json(b)::text AS j FROM magaza_stok_belgeleri b ORDER BY id`)).map((r) => (r.j as string).replace(/,"bolum_id":null\}$/, "}")),
      okutmalar: (await pg.unsafe(`SELECT row_to_json(b)::text AS j FROM magaza_stok_okutmalari b ORDER BY id`)).map((r) => (r.j as string).replace(/,"bolum_id":null\}$/, "}")),
      ozetler: (await pg.unsafe(`SELECT row_to_json(o)::text AS j FROM magaza_stok_ozetleri o`)).map((r) => r.j as string),
    });
    const once = await anlik();
    assert.deepEqual([once.belgeler.length, once.okutmalar.length], [3, 1]);

    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), once, "göç kayıtlara dokunmaz (yeni sütunlar boş)");

    // Bölümün adı: depoda büyük-küçük harf ayrımsız tekil, kırpılmış, en çok 40
    const bolum = async (ad: string, d = depo) => Number((await pg.unsafe(`INSERT INTO magaza_depo_bolumleri (branch_id, depo_id, ad) VALUES ('nairobi', ${d}, '${ad}') RETURNING id`))[0].id);
    const raf = await bolum("Raf A1");
    await assert.rejects(bolum("RAF A1"), /magaza_depo_bolumleri_ad_uq/);
    await bolum("Raf A1", ust);
    for (const ad of [" Raf", "", "x".repeat(41)]) await assert.rejects(bolum(ad), /magaza_depo_bolumleri_ad_ck/);
    await assert.rejects(bolum("Raf", 999_999), /magaza_depo_bolumleri_depo_id_magaza_depolari_id_fk/);

    // Varsayılan bölüm: yalnız deposu olan ve sayım olmayan belgede
    await belge("cikis", { depo_id: depo, bolum_id: raf });
    await belge("transfer", { hedef_depo_id: depo, bolum_id: raf });
    await assert.rejects(belge("cikis", { bolum_id: raf }), /magaza_stok_belgeleri_bolum_ck/);
    await assert.rejects(belge("sayim", { depo_id: depo, bolum_id: raf }), /magaza_stok_belgeleri_bolum_ck/);

    // Hareket: sıfır olmaz, kaynağı ya belge ya işlem, belgede bölüm ve ürün başına tek satır
    const urun = Number((await pg.unsafe(`INSERT INTO perakende_urunler (branch_id, ad, fiyat) VALUES ('nairobi', 'Pillow', 100000) RETURNING id`))[0].id);
    const hareket = (miktar: number, belgeId: number | null, islem: string | null) =>
      pg.unsafe(`INSERT INTO magaza_stok_bolum_hareketleri (branch_id, bolum_id, urun_id, miktar, belge_id, islem_id, an) VALUES ('nairobi', ${raf}, ${urun}, ${miktar}, ${belgeId ?? "NULL"}, ${islem ? `'${islem}'` : "NULL"}, now())`);
    const islem = "00000000-0000-4000-8000-000000000009";
    await hareket(3, mk, null);
    await assert.rejects(hareket(1, mk, null), /magaza_stok_bolum_hareketleri_belge_uq/);
    await assert.rejects(hareket(0, null, islem), /magaza_stok_bolum_hareketleri_miktar_ck/);
    await assert.rejects(hareket(1, null, null), /magaza_stok_bolum_hareketleri_kaynak_ck/);
    await assert.rejects(hareket(1, mk, islem), /magaza_stok_bolum_hareketleri_kaynak_ck/);
    await hareket(-1, null, islem);
    await assert.rejects(hareket(-1, null, islem), /magaza_stok_bolum_hareketleri_islem_uq/);
    // Kullanılan bölüm ve bölümü olan depo silinmez
    await assert.rejects(pg.unsafe(`DELETE FROM magaza_depo_bolumleri WHERE id = ${raf}`), /foreign key constraint/);
    await assert.rejects(pg.unsafe(`DELETE FROM magaza_depolari WHERE id = ${ust}`), /magaza_depo_bolumleri_depo_id_magaza_depolari_id_fk/);

    // İkinci göç bir şey yapmaz
    const son = await anlik();
    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), son);
  });
});
