// EX1 PR 2: ölçüm betiğinin gerçek Postgres'te salt okurluğu (scripts/olcum/ex1-fark.ts).
//
// - Salt okur bağlantı yazan her deyimi sunucuda reddeder (SQLSTATE 25006), okuma çalışır.
// - Betik göçlenmiş bir veritabanında baştan sona koşar (uygulamanın kendi okuyucularıyla), rapor üretir ve veritabanında
//   hiçbir satır değişmez (koşu öncesi ve sonrası tablo satır sayıları ve en son değişiklik sayacı aynı).
// - Yerel olmayan adres bağlanmadan reddedilir.
//
// EX1_OLCUM_TEST_DATABASE_URL verilmezse atlanır: bir Postgres sunucusunun adresi (veritabanı oluşturabilen kullanıcı);
// test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: EX1_OLCUM_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/ex1-olcum-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { olcumuCalistir, SALT_OKUR_BAGLANTI } from "../scripts/olcum/ex1-fark";

const SERVER_URL = process.env.EX1_OLCUM_TEST_DATABASE_URL;
const DB_NAME = `laffogato_ex1_olcum_${process.pid}`;

describe("ölçüm betiği: veritabanında salt okur", { skip: !SERVER_URL && "EX1_OLCUM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let url: string;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const u = new URL(SERVER_URL!);
    u.pathname = `/${DB_NAME}`;
    url = u.href;
    const yazan = postgres(url, { max: 1, onnotice: () => {} });
    await migrate(drizzle(yazan), { migrationsFolder: "drizzle" });
    await yazan.end();
  });

  after(async () => {
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("salt okur bağlantı okur, her yazmayı sunucuda reddeder (25006)", async () => {
    const salt = postgres(url, { max: 1, onnotice: () => {}, connection: { ...SALT_OKUR_BAGLANTI } });
    try {
      const [{ transaction_read_only: durum }] = await salt<{ transaction_read_only: string }[]>`show transaction_read_only`;
      assert.equal(durum, "on");
      const [{ n }] = await salt<{ n: number }[]>`select count(*)::int as n from settings`;
      assert.equal(typeof n, "number");
      for (const deyim of ["create table olcum_yazma_denemesi (x int)", "insert into settings (key, value) values ('olcum', '1'::jsonb)", "delete from settings", "update settings set key = key"]) {
        await assert.rejects(salt.unsafe(deyim), (e: { code?: string }) => e.code === "25006", deyim);
      }
    } finally {
      await salt.end();
    }
  });

  test("betik göçlenmiş veritabanında koşar, rapor üretir ve hiçbir satırı değiştirmez", async () => {
    // Her tablonun içeriğinin özeti (satır sayısı ve içerik karması): koşudan önce ve sonra aynı olmalı
    const ozet = async () => {
      const yoklayici = postgres(url, { max: 1, onnotice: () => {} });
      try {
        const adlar = await yoklayici<{ t: string }[]>`select tablename as t from pg_tables where schemaname = 'public' order by 1`;
        const sonuc: Record<string, string> = {};
        for (const { t } of adlar) {
          const [r] = await yoklayici.unsafe<{ n: number; h: string }[]>(`select count(*)::int as n, md5(coalesce(string_agg(x::text, ',' order by x::text), '')) as h from "${t}" x`);
          sonuc[t] = `${r.n}:${r.h}`;
        }
        return sonuc;
      } finally {
        await yoklayici.end();
      }
    };
    const once = await ozet();
    assert.ok(Object.keys(once).length > 50, "tablolar okundu");
    const rapor = await olcumuCalistir(url);
    assert.match(rapor, /# EX1 PR 2/);
    assert.match(rapor, new RegExp(`\`${DB_NAME}\``));
    assert.match(rapor, /transaction_read_only = on/);
    for (const baslik of [/## 1\. Personel maliyeti/, /## 4\. Muhasebe paketinin KDV/, /## 6\. Nakit planı komisyonu/]) assert.match(rapor, baslik);
    assert.deepEqual(await ozet(), once, "hiçbir tablonun içeriği değişmedi");
  });

  test("yerel olmayan adres bağlanmadan reddedilir", async () => {
    await assert.rejects(olcumuCalistir("postgres://kullanici:parola@ep-ornek-123456.eu-central-1.aws.neon.tech/neondb"), /yalnız yerel kopyaya bağlanır/);
  });
});
