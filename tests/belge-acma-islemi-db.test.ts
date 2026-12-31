// Belge açma isteğinin işlem numarası (docs/MAGAZA-STOK.md › Açma isteğinin numarası), gerçek Postgres'te, veri katmanının kendisiyle:
// - yanıtı kaybolan açma aynı numarayla yinelenince ilk belge döner: mal kabul, stok çıkışı, depo transferi, tam sayım ve yeni
//   bölümlü bölüm sayımı; ikinci belge, ikinci bölüm ve ikinci işlem geçmişi satırı yok;
// - aynı anda gelen iki istek de tek belge açar;
// - başka numara ve numarasız istek (eski sekme) bugünkü gibi yeni belge açar;
// - dönen belge kullanılmışsa söylenir (form yenisini açar); aynı belge numarası sorusu isteğin kendi belgesini saymaz;
// - numara başkasının ya da başka türün belgesini vermez; bozuk numara reddedilir;
// - göç yalnız ekleme: eski belgeler aynen durur, numarasız kalır; numara şubede tekildir.
//
// BELGE_ACMA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/belge-acma-islemi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, describe, test } from "node:test";

import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.BELGE_ACMA_TEST_DATABASE_URL;
const DB_NAME = `lm_belge_acma_${process.pid}`;
const DOSYA = readdirSync("drizzle").find((f) => f.endsWith("_belge_acma_islemi.sql"));
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "tr" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type Kisi = { id: number; name: string; role: "manager" | "staff"; branchId: string };

describe("belge açma isteğinin numarası, veritabanında", { skip: !SERVER_URL && "BELGE_ACMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let yb: typeof import("../src/server/perakende/yer-bolumleri");
  let depo: number;
  let eskiGoc = "";
  let eskiBelge: { once: string; sonra: string };
  const kisi = {} as Record<"mudur" | "personel" | "oteki" | "mombasa", Kisi>;

  before(async () => {
    assert.ok(DOSYA, "göç dosyası (_belge_acma_islemi.sql) var");
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "belge-acma-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();

    // Bir önceki göçte kalmış veritabanında yazılmış belge
    eskiGoc = mkdtempSync(join(tmpdir(), "belge-acma-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === DOSYA!.replace(/\.sql$/, ""));
    assert.ok(sira > 0, "göç günlükte");
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: gunluk.entries.slice(0, sira) }));
    await migrate(db, { migrationsFolder: eskiGoc });
    await db.execute(sql`insert into branches (id, name, sort_order, kind, pos_source, active, country, currency, business_type, sector, locale, features)
      values ('nairobi', 'Nairobi', 4, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'perakende', 'ev_yasam', 'tr', array['barkod','varyant','stok','malkabul','sayim','icdepo'])`);
    await db.execute(sql`insert into magaza_stok_belgeleri (branch_id, tur, durum, surum, kaynak_tur, "not") values ('nairobi', 'mal_kabul', 'taslak', 1, 'duzeltme', 'Eski'), ('nairobi', 'mal_kabul', 'taslak', 2, 'duzeltme', 'Eski')`);
    // Sonraki göçlerin sütunları (sayım silme) eski belgede boş gelir
    const oku = async () => JSON.stringify(((await db.execute(sql`select row_to_json(b)::text j from magaza_stok_belgeleri b order by id`)) as unknown as { j: string }[]).map((x) => x.j.replace(/,"acma_islemi":null(?:,"silindi_at":null,"silen_id":null,"silen_adi":null)?\}$/, "}")));
    const once = await oku();
    await migrate(db, { migrationsFolder: "drizzle" });
    eskiBelge = { once, sonra: await oku() };
    await db.execute(sql`truncate magaza_stok_belgeleri restart identity cascade`);

    await db.insert(s.branches).values({ id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA });
    const u = async (name: string, email: string, role: Kisi["role"], branchId = "nairobi"): Promise<Kisi> => ({ id: (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id, name, role, branchId });
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff");
    kisi.oteki = await u("Achieng", "achieng@ornek.com", "staff");
    kisi.mombasa = await u("Barasa", "barasa@ornek.com", "staff", "mombasa");
    depo = (await db.insert(s.magazaDepolari).values({ branchId: "nairobi", ad: "Arka depo" }).returning({ id: s.magazaDepolari.id }))[0].id;
    for (const sube of ["nairobi", "mombasa"]) await db.execute(sql`insert into integration_state (key, value) values (${`pos_kasa_stok:${sube}`}, ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
    b = await import("../src/server/perakende/stok-belgesi");
    yb = await import("../src/server/perakende/yer-bolumleri");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (eskiGoc) rmSync(eskiGoc, { recursive: true, force: true });
  });

  afterEach(async () => {
    await db.execute(sql`truncate magaza_stok_belgeleri, magaza_depo_bolumleri, activity_log restart identity cascade`);
  });

  const say = async () => {
    const [r] = (await db.execute(sql`select (select count(*)::int from magaza_stok_belgeleri) belge, (select count(*)::int from magaza_depo_bolumleri) bolum, (select count(*)::int from activity_log) gecmis`)) as unknown as { belge: number; bolum: number; gecmis: number }[];
    return { belge: r.belge, bolum: r.bolum, gecmis: r.gecmis };
  };
  const MAL_KABUL = { tur: "mal_kabul" as const, kaynakTur: "tedarikci" as const, kaynakNo: "F-1", tedarikciAdi: "Deneme Tekstil" };

  test("göç yalnız ekleme; eski belgeler aynen durur ve numarasız kalır; numara şubede tekildir", async () => {
    const ifadeler = readFileSync(join("drizzle", DOSYA!), "utf8").split("--> statement-breakpoint").map((x) => x.trim()).filter(Boolean);
    assert.equal(ifadeler.length, 2);
    assert.match(ifadeler[0], /^ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "acma_islemi" uuid;$/);
    assert.match(ifadeler[1], /^CREATE UNIQUE INDEX "magaza_stok_belgeleri_acma_islemi_uq" ON "magaza_stok_belgeleri" /);
    assert.equal(eskiBelge.sonra, eskiBelge.once);
    const yaz = (sube: string, islem: string) => db.execute(sql`insert into magaza_stok_belgeleri (branch_id, tur, durum, surum, kaynak_tur, "not", acma_islemi) values (${sube}, 'mal_kabul', 'taslak', 1, 'duzeltme', 'Raf', ${islem}::uuid)`);
    const islem = randomUUID();
    await yaz("nairobi", islem);
    await yaz("mombasa", islem);
    await assert.rejects(yaz("nairobi", islem), (e: Error & { cause?: { constraint_name?: string } }) => e.cause?.constraint_name === "magaza_stok_belgeleri_acma_islemi_uq");
  });

  test("yanıtı kaybolan açma aynı numarayla yinelenince ilk belge döner: mal kabul, stok çıkışı, transfer, tam sayım", async () => {
    for (const girdi of [MAL_KABUL, { tur: "cikis" as const, neden: "hasar" as const }, { tur: "transfer" as const, depo: null, hedefDepo: depo }, { tur: "sayim" as const, kapsam: "tam" as const }]) {
      const once = await say();
      const islem = randomUUID();
      const ilk = await b.belgeAc(kisi.personel, "nairobi", girdi, db, islem);
      const ikinci = await b.belgeAc(kisi.personel, "nairobi", girdi, db, islem.toUpperCase());
      assert.deepEqual(ikinci, ilk, girdi.tur);
      assert.deepEqual(await say(), { ...once, belge: once.belge + 1, gecmis: once.gecmis + 1 }, `${girdi.tur}: tek belge, tek geçmiş satırı`);
    }
  });

  test("ilk belge bu arada okutulup tamamlandıysa da o döner, yenisi açılmaz", async () => {
    const islem = randomUUID();
    const ilk = await b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, islem);
    await b.belgeyiIptalEt(kisi.mudur, ilk.id, "Yanlış açıldı", db);
    const ikinci = await b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, islem);
    assert.deepEqual([ikinci.id, ikinci.durum], [ilk.id, "iptal"]);
    assert.equal((await say()).belge, 1);
  });

  test("dönen belgenin kullanıldığı söylenir (okutulmuş, bitirilmiş, iptal): form yenisini açar; el değmemişse söylenmez", async () => {
    const islem = randomUUID();
    const ac = () => b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, islem);
    const { id } = await ac();
    assert.equal("kullanildi" in (await ac()), false);
    await b.okutmalariYaz(kisi.personel, id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: new Date().toISOString(), adet: 1, barkod: "8690000000017" }] }, db);
    assert.deepEqual([(await ac()).id, (await ac()).kullanildi], [id, true]);
    const iptal = randomUUID();
    const ikinci = await b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, iptal);
    await b.belgeyiIptalEt(kisi.mudur, ikinci.id, "Yanlış açıldı", db);
    assert.equal((await b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, iptal)).kullanildi, true);
  });

  test("aynı belge numarası sorusu isteğin kendi açtığı belgeyi saymaz; başkasınınkini ve başka numarayla açılanı sayar", async () => {
    const islem = randomUUID();
    const benim = await b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, islem);
    const sor = async (kim: Kisi, no?: string | null) => (await b.ayniBelgeNoluMalKabuller(kim, "nairobi", "F-1", db, undefined, no)).map((x) => x.id);
    assert.deepEqual([await sor(kisi.personel, islem), await sor(kisi.personel, randomUUID()), await sor(kisi.personel), await sor(kisi.oteki, islem)], [[], [benim.id], [benim.id], [benim.id]]);
    const baska = await b.belgeAc(kisi.oteki, "nairobi", MAL_KABUL, db, randomUUID());
    assert.deepEqual(await sor(kisi.personel, islem), [baska.id]);
  });

  test("aynı anda gelen aynı numaralı istekler tek belge açar (çift dokunma, birincisi sürerken yineleme)", async () => {
    for (const girdi of [MAL_KABUL, { tur: "sayim" as const, kapsam: "tam" as const }]) {
      const once = await say();
      const islem = randomUUID();
      const r = await Promise.all([1, 2, 3, 4].map(() => b.belgeAc(kisi.personel, "nairobi", girdi, db, islem)));
      assert.equal(new Set(r.map((x) => x.id)).size, 1, girdi.tur);
      assert.equal((await say()).belge, once.belge + 1);
    }
  });

  test("yeni bölümlü bölüm sayımı: ikinci istek ilk sayımı ve bölümlerini verir, bölüm yeniden açılmaz", async () => {
    const islem = randomUUID();
    const ac = () => yb.yeniBolumluSayimAc(kisi.personel, "nairobi", { depo, bolumler: [], yeni: [2, 1] }, db, islem);
    const ilk = await ac();
    assert.equal(ilk.bolumler.length, 2);
    assert.deepEqual(await ac(), ilk);
    assert.deepEqual(await Promise.all([ac(), ac()]), [ilk, ilk]);
    const { belge, bolum } = await say();
    assert.deepEqual({ belge, bolum }, { belge: 1, bolum: 2 });
  });

  test("başka numara yeni belge açar; numarasız istek (eski sekme) bugünkü gibi çalışır", async () => {
    const idler = [];
    for (const islem of [randomUUID(), randomUUID(), undefined, null]) idler.push((await b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, islem)).id);
    assert.equal(new Set(idler).size, 4);
    await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db, randomUUID());
    await assert.rejects(b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db, randomUUID()), { message: b.ACIK_SAYIM_VAR });
  });

  test("numara başkasının ya da başka türün belgesini vermez; başka şubede ayrı belgedir; bozuk numara reddedilir", async () => {
    const islem = randomUUID();
    const ilk = await b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, islem);
    const gecersiz = { message: magazaHata.tr.belge.bilgiGecersiz };
    await assert.rejects(b.belgeAc(kisi.oteki, "nairobi", MAL_KABUL, db, islem), gecersiz);
    await assert.rejects(b.belgeAc(kisi.personel, "nairobi", { tur: "cikis", neden: "hasar" }, db, islem), gecersiz);
    await assert.rejects(b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, "9"), gecersiz);
    await assert.rejects(b.belgeAc(kisi.personel, "nairobi", MAL_KABUL, db, 9 as never), gecersiz);
    assert.equal((await say()).belge, 1);
    assert.notEqual((await b.belgeAc(kisi.mombasa, "mombasa", MAL_KABUL, db, islem)).id, ilk.id);
  });
});
