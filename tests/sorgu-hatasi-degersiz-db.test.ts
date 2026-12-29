// Düşen sorgunun hatası sorgunun değerlerini taşımaz, gerçek Postgres'in kendi iletileriyle: aynı e-posta, boş ve kural dışı
// alan, sayıya çevrilemeyen yazı, bozuk JSON, olmayan kayda bağ, işlemin içi, iç içe işlem (savepoint) ve işlemin sonunda
// (COMMIT) çıkan kısıt hatası. Migration'ın kendi istemcisi de sınanır. src/server/db/degersiz-hata.ts
//
// HATA_TEST_DATABASE_URL verilmezse atlanır. Test kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: HATA_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/sorgu-hatasi-degersiz-db.test.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { inspect } from "node:util";

import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { createDb, type DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.HATA_TEST_DATABASE_URL;
const DB_NAME = `laffogato_degersiz_${process.pid}`;
const DEGERLER = ["ayse@ornek.test", "Ayşe Uydurma", "scrypt$uydurma$ozet", "48215.75", "Uydurma Sokak"];
const KULLANICI = { email: DEGERLER[0], name: DEGERLER[1], passwordHash: DEGERLER[2], role: "staff" as const };

const gunluk = (e: unknown) => [inspect(e, { depth: 12 }), String((e as Error).stack), String(e)].join("\n");
const sizmaz = (e: unknown) => {
  for (const d of DEGERLER) assert.ok(!gunluk(e).includes(d), `"${d}" günlüğe düşüyor\n${gunluk(e)}`);
};
type Hata = Error & { cause?: { code?: string; constraint_name?: string; column_name?: string; detail?: string; message?: string }; code?: string; constraint_name?: string; detail?: string };
const hatasi = async (is: () => PromiseLike<unknown>): Promise<Hata> => {
  try {
    await is();
  } catch (e) {
    return e as Hata;
  }
  throw new Error("hata bekleniyordu");
};

describe("sorgu hatasında değer yok: gerçek Postgres", { skip: !SERVER_URL && "HATA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let adres: string;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    adres = url.href;
    db = createDb(adres, 1);
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.users).values(KULLANICI);
    await db.execute(sql`create table deneme (id int primary key, ust int references deneme (id) deferrable initially deferred, veri jsonb)`);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("aynı e-posta, boş alan, sayı olmayan yazı, bozuk JSON, olmayan bağ", async () => {
    const ayni = await hatasi(() => db.insert(s.users).values(KULLANICI));
    sizmaz(ayni);
    assert.equal(ayni.cause?.code, "23505");
    assert.match(ayni.cause?.constraint_name ?? "", /users/);
    assert.match(ayni.cause?.detail ?? "", /^Key \(.*email.*\)=\(\[gizli\]\) already exists\.$/);

    const bos = await hatasi(() => db.execute(sql`insert into users (email, name, password_hash) values (${"baska@ornek.test"}, ${null}, ${DEGERLER[2]})`));
    sizmaz(bos);
    assert.deepEqual([bos.cause?.code, bos.cause?.column_name, bos.cause?.detail], ["23502", "name", undefined]);

    const sayi = await hatasi(() => db.execute(sql`select ${DEGERLER[1]}::text::numeric`));
    sizmaz(sayi);
    assert.equal(sayi.cause?.message, 'invalid input syntax for type numeric: "[gizli]"');

    const json = await hatasi(() => db.execute(sql`insert into deneme (id, veri) values (1, ${`{"ad": ${DEGERLER[1]}`}::text::jsonb)`));
    sizmaz(json);
    assert.equal(json.cause?.code, "22P02");
  });

  test("işlemin içinde, iç içe işlemde yakalanan hata ve işlemin sonunda çıkan kısıt hatası", async () => {
    const yakalanan: Hata[] = [];
    await db.transaction(async (tx) => {
      yakalanan.push(await hatasi(() => tx.transaction((ic) => ic.insert(s.users).values(KULLANICI))));
      yakalanan.push(await hatasi(() => tx.transaction((ic) => ic.transaction((enIc) => enIc.insert(s.users).values(KULLANICI)))));
      // İç işlem geri alındı, dıştaki sürer
      await tx.execute(sql`insert into deneme (id) values (10)`);
    });
    assert.equal(yakalanan.length, 2);
    for (const e of yakalanan) {
      sizmaz(e);
      assert.equal(e.cause?.code, "23505");
    }
    // Ertelenmiş yabancı anahtar COMMIT'te denetlenir: hata sorgunun değil işlemin
    const sonda = await hatasi(() => db.transaction((tx) => tx.execute(sql`insert into deneme (id, ust) values (11, 4821575)`)));
    assert.equal(sonda.code, "23503");
    assert.equal(sonda.detail, 'Key (ust)=([gizli]) is not present in table "deneme".');
    assert.ok(!gunluk(sonda).includes("4821575"));
  });

  test("migration veriye takılırsa derleme günlüğüne satırın değeri yazılmaz", async () => {
    const klasor = mkdtempSync(path.join(tmpdir(), "degersiz-migration-"));
    try {
      mkdirSync(path.join(klasor, "meta"));
      writeFileSync(path.join(klasor, "meta/_journal.json"), JSON.stringify({ version: "7", dialect: "postgresql", entries: [{ idx: 0, version: "7", when: 4_000_000_000_000, tag: "0000_deneme", breakpoints: true }] }));
      writeFileSync(path.join(klasor, "0000_deneme.sql"), `insert into users (email, name, password_hash) select email, name, password_hash from users;`);
      const { runMigrations } = await import("../scripts/migrate");
      const e = await hatasi(() => runMigrations(adres, { folder: klasor }));
      sizmaz(e);
      assert.match(gunluk(e), /23505/);
    } finally {
      rmSync(klasor, { recursive: true, force: true });
    }
  });
});
