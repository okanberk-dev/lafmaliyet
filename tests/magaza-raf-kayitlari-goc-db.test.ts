// Ürünün yazılan yerinin göçü (docs/PERAKENDE-KATALOG.md §9 › Son bilinen yer; göç `*_magaza_raf_kayitlari.sql`), gerçek Postgres'te:
// - göç yalnız ekleme: tek yeni tablo, kısıtları ve dizinleri; var olan tabloya sütun, kısıt ya da dizin eklenmez;
// - göçten önce yazılmış belge, okutma, belge satırı ve özet göçten sonra bayt bayt aynı; yeni tablo boştur (geriye dönük kayıt yok);
// - eski kodun sorguları yeni şemada aynı satırları verir;
// - göçten sonra: en çok on raf, dört kaynak, bir transferde ürünün yerine tek satır; yazılmış ürün, depo ve belge silinmez; kişi
//   silinince adı kalır; ikinci göç bir şey yapmaz.
//
// RAF_KAYITLARI_GOC_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, sonunda siler. Göç dosyası numarayla değil son ekiyle bulunur.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-raf-kayitlari-goc-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const SERVER_URL = process.env.RAF_KAYITLARI_GOC_TEST_DATABASE_URL;
const DB_NAME = `lm_raf_kayitlari_goc_${process.pid}`;
const DOSYA = readdirSync("drizzle").find((f) => f.endsWith("_magaza_raf_kayitlari.sql"));
const ETIKET = DOSYA?.replace(/\.sql$/, "");

/** Göçün izinli deyim biçimleri: hepsi yeni tablonun */
const IZINLI: RegExp[] = [
  /^CREATE TABLE "magaza_stok_raf_kayitlari" \(/,
  /^ALTER TABLE "magaza_stok_raf_kayitlari" ADD CONSTRAINT "[a-z0-9_]+" FOREIGN KEY /,
  /^CREATE (UNIQUE )?INDEX "[a-z0-9_]+" ON "magaza_stok_raf_kayitlari" USING btree /,
];

describe("yazılan yerlerin göçü, veritabanında", { skip: !SERVER_URL && "RAF_KAYITLARI_GOC_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let pg: postgres.Sql;
  let db: ReturnType<typeof drizzle>;
  let eskiGoc = "";

  before(async () => {
    assert.ok(DOSYA && ETIKET, "göç dosyası (_magaza_raf_kayitlari.sql) var");
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    pg = postgres(url.href, { max: 1, onnotice: () => {} });
    db = drizzle(pg);
    // Bir önceki göçte kalmış veritabanı: günlüğün bu göç ve sonraki girdileri çıkarılmış kopya
    eskiGoc = mkdtempSync(join(tmpdir(), "raf-kayitlari-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === ETIKET);
    assert.ok(sira > 0, "göç günlükte");
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: gunluk.entries.slice(0, sira) }));
    await migrate(db, { migrationsFolder: eskiGoc });
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: gunluk.entries.slice(0, sira + 1) }));
  });

  after(async () => {
    await pg?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (eskiGoc) rmSync(eskiGoc, { recursive: true, force: true });
  });

  test("dosya: yalnız yeni tablo; her deyim izinli biçimde", () => {
    const ifadeler = readFileSync(join("drizzle", DOSYA!), "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.replace(/^--.*$/gm, "").trim())
      .filter(Boolean);
    assert.equal(ifadeler.length, 8, "tablo, beş yabancı anahtar, iki dizin");
    for (const x of ifadeler) assert.ok(IZINLI.some((r) => r.test(x)), `izinli olmayan deyim: ${x.slice(0, 160)}`);
    assert.doesNotMatch(ifadeler.join("\n"), /\b(UPDATE\s+"?\w+"?\s+SET|DELETE\s+FROM|INSERT\s+INTO|TRUNCATE|DROP|RENAME|ALTER COLUMN|ADD COLUMN)\b/i);
  });

  test("dolu tabloların kayıtları bayt bayt aynı, yeni tablo boş; kurallar göçten sonra veritabanında", async () => {
    await pg.unsafe(`
      INSERT INTO branches (id, name, sort_order, kind, pos_source, active, country, currency, business_type, sector, locale, features)
      VALUES ('nairobi', 'Nairobi', 4, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ARRAY['barkod','stok','malkabul','sayim','icdepo'])`);
    const ekle = async (sorgu: string) => Number((await pg.unsafe(`${sorgu} RETURNING id`))[0].id);
    const kisi = await ekle(`INSERT INTO users (name, email, role, password_hash) VALUES ('Asıl', 'asil@ornek.com', 'admin', 'x')`);
    const depo = await ekle(`INSERT INTO magaza_depolari (branch_id, ad) VALUES ('nairobi', 'Arka depo')`);
    const urun = await ekle(`INSERT INTO perakende_urunler (branch_id, ad, fiyat) VALUES ('nairobi', 'Pillow', 100000)`);
    const sayim = await ekle(`INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, surum, kapsam, uygulandi_at) VALUES ('nairobi', 'sayim', 'uygulandi', 1, 'tam', now())`);
    const suren = await ekle(`INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, surum, kapsam) VALUES ('nairobi', 'sayim', 'sayiliyor', 2, 'tam')`);
    const transfer = await ekle(`INSERT INTO magaza_stok_belgeleri (branch_id, tur, durum, surum, hedef_depo_id, uygulandi_at) VALUES ('nairobi', 'transfer', 'uygulandi', 3, ${depo}, now())`);
    for (const [i, b] of [sayim, suren].entries())
      await pg.unsafe(`INSERT INTO magaza_stok_okutmalari (id, belge_id, urun_id, adet, bolum, cihaz, zaman, istemci_zamani) VALUES ('00000000-0000-4000-8000-00000000000${i}', ${b}, ${urun}, 2, 'Raf ${i}', 'telefon-01', now(), now())`);
    await pg.unsafe(`INSERT INTO magaza_stok_belge_satirlari (belge_id, urun_id, sayilan) VALUES (${sayim}, ${urun}, 2)`);
    await pg.unsafe(`INSERT INTO magaza_stok_ozetleri (branch_id, egitim, an, neden, bakiyeler, kasa_kimligi, anahtar) VALUES ('nairobi', false, now(), 'belge', '[[${urun}, 2]]'::jsonb, 'kasa_0001', 'a1')`);
    /** Eski kodun okuduğu tabloların bütün satırları ve sütunları */
    const anlik = async () =>
      Object.fromEntries(
        await Promise.all(
          ["magaza_stok_belgeleri", "magaza_stok_okutmalari", "magaza_stok_belge_satirlari", "magaza_stok_ozetleri", "magaza_depolari", "perakende_urunler", "branches"].map(async (t) => [t, (await pg.unsafe(`SELECT row_to_json(x)::text AS j FROM ${t} x ORDER BY 1`)).map((r) => r.j as string)]),
        ),
      );
    const once = await anlik();
    assert.deepEqual([once.magaza_stok_belgeleri.length, once.magaza_stok_okutmalari.length], [3, 2]);

    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), once, "göç var olan kayıtlara ve sütunlara dokunmaz");
    assert.equal((await pg`SELECT count(*)::int AS n FROM magaza_stok_raf_kayitlari`)[0].n, 0, "geriye dönük kayıt yok");

    const yaz = (kaynak: string, belge: number | null, yer: number | null, raflar: string[] = ["R1"]) =>
      pg`INSERT INTO magaza_stok_raf_kayitlari (branch_id, urun_id, depo_id, raflar, kaynak, belge_id, an, kisi_id, kisi_adi) VALUES ('nairobi', ${urun}, ${yer}, ${raflar}, ${kaynak}, ${belge}, now(), ${kisi}, 'Asıl')`;
    const on = Array.from({ length: 10 }, (_, i) => `R${i}`);
    await yaz("elle", null, null, on);
    await assert.rejects(yaz("elle", null, null, [...on, "R10"]), /magaza_stok_raf_kayitlari_raflar_ck/);
    await assert.rejects(yaz("kasa", null, null), /magaza_stok_raf_kayitlari_kaynak_ck/);
    // Transferde ürünün her yerine tek satır (Mağaza da bir yer); öbür kaynaklar yinelenebilir
    await yaz("transfer", transfer, null, []);
    await yaz("transfer", transfer, depo);
    await assert.rejects(yaz("transfer", transfer, null, []), /magaza_stok_raf_kayitlari_transfer_uq/);
    await assert.rejects(yaz("transfer", transfer, depo), /magaza_stok_raf_kayitlari_transfer_uq/);
    for (let i = 0; i < 2; i++) await yaz("toplu", sayim, null);
    await pg`INSERT INTO magaza_stok_raf_kayitlari (branch_id, urun_id, kaynak, an) VALUES ('nairobi', ${urun}, 'bolum', now())`;
    assert.deepEqual((await pg`SELECT raflar, depo_id FROM magaza_stok_raf_kayitlari WHERE kaynak = 'bolum'`).map((r) => [r.raflar, r.depo_id]), [[[], null]], "varsayılan: yeri bilinmiyor, Mağaza");

    for (const [t, id] of [["perakende_urunler", urun], ["magaza_depolari", depo]] as const) await assert.rejects(pg.unsafe(`DELETE FROM ${t} WHERE id = ${id}`), /foreign key constraint/, t);
    await assert.rejects(pg.unsafe(`DELETE FROM magaza_stok_belgeleri WHERE id = ${transfer}`), /magaza_stok_raf_kayitlari_belge_id/);
    await pg`DELETE FROM users WHERE id = ${kisi}`;
    assert.equal((await pg`SELECT count(*)::int AS n FROM magaza_stok_raf_kayitlari WHERE kisi_id IS NULL AND kisi_adi = 'Asıl'`)[0].n, 5, "kişi silinince adı kalır");

    const son = await anlik();
    await migrate(db, { migrationsFolder: eskiGoc });
    assert.deepEqual(await anlik(), son);
  });
});
