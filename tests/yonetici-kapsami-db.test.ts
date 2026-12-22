// Yöneticinin şube kapsamı, veri modeli (göç 0149; docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te:
// - D1: göç 0149 dolu bir veritabanında yalnız ekler: kişilerin satırları yeni sütun dışında bayt bayt aynı, bayrak
//   herkeste kapalı, kapsam tablosu boş; ikinci göç bir şey yapmaz (kimse kapsamlı değil: bugünkü davranış aynen);
// - D2: bayrak yalnız yöneticide (denetim); kişi silinince kapsam satırları da gider, şube satırı silinince de; ekleyen
//   kişi silinince "ekleyen" boşalır;
// - D10: kalıcı silme: yalnız bu şubeyle sınırlı etkin yönetici engel (öbür şubesi Silinenler'de olan da); pasif ya da
//   başka şubesi olan yöneticinin bu şubedeki satırı silinir, oturumu kapanır; küme boşalırsa bayrak kalır;
// - D11: yedek: kapsam yedeğe girer ve olduğu gibi geri yüklenir; kapsamdan önce alınmış yedek dolu hedefe yüklenince
//   hedefteki sınırlı yöneticiler (asıl yönetici hariç, yalnız yönetici) yine sınırlanır, uyarı yazılır.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi
// geçici veritabanlarını açar, göçleri uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { DB } from "../src/server/db";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const ONEK = `lm_yonetici_kapsami_${process.pid}`;
const ETIKET = "0149_yonetici_sube_kapsami";
const ASIL = "asil@ornek.com";
const ENV = { LADMIN_ANA_ADMIN: ASIL };
/** Parola özeti yerine düz bir işaret: bu testte kimse giriş yapmaz */
const OZET = "davet-bekliyor";

describe("Yöneticinin şube kapsamı: veritabanında", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  const acik: DB[] = [];
  let eskiGoc = "";
  let dir = "";
  let createDb: typeof import("../src/server/db").createDb;
  /** D2'nin kurduğu, D10'un sürdürdüğü veritabanı */
  let veri: DB;

  const adres = (ad: string) => {
    const url = new URL(SERVER_URL!);
    url.pathname = `/${ONEK}_${ad}`;
    return url.href;
  };
  const yeniDb = async (ad: string) => {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${ONEK}_${ad} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${ONEK}_${ad}`);
    const db = createDb(adres(ad), 1);
    acik.push(db);
    return db;
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    Object.assign(process.env, ENV);
    ({ createDb } = await import("../src/server/db"));
    // Göç 0149'den önceki veritabanı: günlüğün 0149 ve sonraki girdileri çıkarılmış kopya
    eskiGoc = mkdtempSync(join(tmpdir(), "yonetici-kapsami-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === ETIKET);
    assert.ok(sira > 0, "göç 0149 günlükte");
    gunluk.entries.splice(sira);
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify(gunluk));
    dir = mkdtempSync(join(tmpdir(), "yonetici-kapsami-yedek-"));
  });

  after(async () => {
    for (const db of acik) await db.$client.end().catch(() => {});
    for (const ad of ["goc", "veri", "eski", "hedef", "bos"]) await admin?.unsafe(`DROP DATABASE IF EXISTS ${ONEK}_${ad} WITH (FORCE)`);
    await admin?.end();
    for (const d of [eskiGoc, dir]) if (d) rmSync(d, { recursive: true, force: true });
  });

  /** Kütük: Tuzla, Marina, Bodrum (silinecek), Silinenler'de Eski, Kenya'da Nairobi */
  const kutukYaz = (sql: postgres.Sql) =>
    sql.unsafe(`
      INSERT INTO branches (id, name, sort_order, kind, pos_source, active) VALUES
        ('tuzla', 'Tuzla', 1, 'fiziksel', 'asilpos', true), ('marina', 'Marina', 2, 'fiziksel', 'asilpos', true),
        ('bodrum', 'Bodrum', 3, 'fiziksel', 'asilpos', false), ('eski', 'Eski', 4, 'fiziksel', 'asilpos', false)
      ON CONFLICT (id) DO NOTHING;
      UPDATE branches SET deleted_at = now() WHERE id IN ('bodrum', 'eski');
      INSERT INTO branches (id, name, sort_order, kind, pos_source, active, country, currency, locale)
        VALUES ('nairobi', 'Nairobi', 5, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'en') ON CONFLICT (id) DO NOTHING;
    `);
  const kisiEkle = async (sql: postgres.Sql, ad: string, role: string, o: { branchId?: string | null; active?: boolean; scoped?: boolean } = {}) => {
    const kolon = o.scoped === undefined ? "" : ", branch_scoped";
    const deger = o.scoped === undefined ? "" : `, ${o.scoped}`;
    const [r] = await sql.unsafe<{ id: number }[]>(
      `INSERT INTO users (name, email, role, password_hash, branch_id, active${kolon}) VALUES ($1, $2, $3, $4, $5, $6${deger}) RETURNING id`,
      [ad, `${ad.toLowerCase()}@ornek.com`, role, OZET, o.branchId ?? null, o.active ?? true],
    );
    return r.id;
  };
  const kapsamYaz = (sql: postgres.Sql, userId: number, subeler: string[], createdBy: number | null = null) =>
    Promise.all(subeler.map((b) => sql.unsafe(`INSERT INTO user_branch_scopes (user_id, branch_id, created_by) VALUES ($1, $2, $3)`, [userId, b, createdBy])));
  const kapsamOku = async (sql: postgres.Sql, userId: number) =>
    (await sql.unsafe<{ b: string }[]>(`SELECT branch_id AS b FROM user_branch_scopes WHERE user_id = $1 ORDER BY branch_id`, [userId])).map((r) => r.b);
  const kisi = async (sql: postgres.Sql, id: number) =>
    (await sql.unsafe<{ branch_scoped: boolean; session_version: number; active: boolean }[]>(`SELECT branch_scoped, session_version, active FROM users WHERE id = $1`, [id]))[0];

  test("D1: göç 0149 yalnız ekler: kişiler yeni sütun dışında aynı, bayrak kapalı, tablo boş; ikinci göç bir şey yapmaz", async () => {
    const db = await yeniDb("goc");
    const sql = db.$client;
    await migrate(db, { migrationsFolder: eskiGoc });
    assert.equal((await sql.unsafe(`SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'branch_scoped'`)).length, 0);
    await kutukYaz(sql);
    await kisiEkle(sql, "Asil", "admin");
    await kisiEkle(sql, "Ali", "admin");
    await kisiEkle(sql, "Mehmet", "manager", { branchId: "marina" });
    await kisiEkle(sql, "Ayse", "staff", { branchId: "tuzla", active: false });
    await kisiEkle(sql, "Zeynep", "accountant");
    const anlik = async () => (await sql.unsafe<{ j: Record<string, unknown> }[]>(`SELECT row_to_json(u) AS j FROM users u ORDER BY id`)).map((r) => r.j);
    const once = await anlik();
    assert.equal(once.length, 5);

    await migrate(db, { migrationsFolder: "drizzle" });
    const sonra = await anlik();
    assert.deepEqual(sonra.map((r) => r.branch_scoped), [false, false, false, false, false], "kimse kapsamlı değil");
    // Sonraki göçlerin boş eklediği sütunlar (0152: kişinin dili) da dışarıda
    assert.ok(sonra.every((r) => r.locale === null), "kimsenin dili seçilmiş değil");
    const sutunsuz = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "branch_scoped" && k !== "locale"));
    assert.deepEqual(sonra.map(sutunsuz), once, "kişilerin satırları yeni sütun dışında aynı");
    assert.equal((await sql.unsafe(`SELECT 1 FROM user_branch_scopes`)).length, 0, "kapsam tablosu boş");
    // Şema: birincil anahtar, şube dizini, denetim
    const [pk] = await sql.unsafe<{ def: string }[]>(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'user_branch_scopes_user_id_branch_id_pk'`);
    assert.equal(pk?.def, "PRIMARY KEY (user_id, branch_id)");
    assert.equal((await sql.unsafe(`SELECT 1 FROM pg_indexes WHERE indexname = 'user_branch_scopes_branch_idx'`)).length, 1);
    assert.equal((await sql.unsafe(`SELECT 1 FROM pg_constraint WHERE conname = 'users_branch_scoped_ck'`)).length, 1);

    // İkinci göç bir şey yapmaz
    await migrate(db, { migrationsFolder: "drizzle" });
    assert.deepEqual(await anlik(), sonra);
  });

  test("D2: bayrak yalnız yöneticide; kişi ya da şube silinince kapsam satırı gider; ekleyen silinince boşalır", async () => {
    const db = (veri = await yeniDb("veri"));
    const sql = db.$client;
    await migrate(db, { migrationsFolder: "drizzle" });
    await kutukYaz(sql);
    const asil = await kisiEkle(sql, "Asil", "admin");
    const ali = await kisiEkle(sql, "Ali", "admin", { scoped: true });
    const ck = /users_branch_scoped_ck/;
    // Müdür, personel ve muhasebeci bayraklı yazılamaz
    await assert.rejects(kisiEkle(sql, "Mehmet", "manager", { branchId: "marina", scoped: true }), ck);
    await assert.rejects(kisiEkle(sql, "Ayse", "staff", { branchId: "tuzla", scoped: true }), ck);
    await assert.rejects(kisiEkle(sql, "Zeynep", "accountant", { scoped: true }), ck);
    // Bayraklı yöneticinin rolü değişmez (önce bayrak kalkar)
    await assert.rejects(sql.unsafe(`UPDATE users SET role = 'manager', branch_id = 'tuzla' WHERE id = $1`, [ali]), ck);
    // Aynı şube iki kez yazılmaz; olmayan şube yazılmaz
    await kapsamYaz(sql, ali, ["tuzla", "marina"], asil);
    await assert.rejects(kapsamYaz(sql, ali, ["tuzla"]), /user_branch_scopes_user_id_branch_id_pk/);
    await assert.rejects(kapsamYaz(sql, ali, ["yok-boyle"]), /user_branch_scopes_branch_id_branches_id_fk/);
    assert.deepEqual(await kapsamOku(sql, ali), ["marina", "tuzla"]);

    // Ekleyen silinince "ekleyen" boşalır, satır kalır
    const veli = await kisiEkle(sql, "Veli", "admin", { scoped: true });
    await kapsamYaz(sql, ali, ["nairobi"], veli);
    await sql.unsafe(`DELETE FROM users WHERE id = $1`, [veli]);
    const [r] = await sql.unsafe<{ created_by: number | null }[]>(`SELECT created_by FROM user_branch_scopes WHERE user_id = $1 AND branch_id = 'nairobi'`, [ali]);
    assert.equal(r.created_by, null);

    // Şube satırı silinince kapsam satırı gider (kalıcı silme bunu kendisi yapar: D10)
    await sql.unsafe(`DELETE FROM branches WHERE id = 'nairobi'`);
    assert.deepEqual(await kapsamOku(sql, ali), ["marina", "tuzla"]);
    // Kişi silinince kapsam satırları gider
    await sql.unsafe(`DELETE FROM users WHERE id = $1`, [ali]);
    assert.equal((await sql.unsafe(`SELECT 1 FROM user_branch_scopes WHERE user_id = $1`, [ali])).length, 0);
    // Yeniden kur (sonraki testler için Nairobi)
    await kutukYaz(sql);
  });

  test("D10: kalıcı silme: yalnız bu şubeyle sınırlı etkin yönetici engel; ötekilerin satırı silinir, oturumu kapanır", async () => {
    const db = veri;
    const sql = db.$client;
    const ks = await import("../src/server/sube-kalici-silme");
    const ali = await kisiEkle(sql, "Ali2", "admin", { scoped: true });
    const can = await kisiEkle(sql, "Can", "admin", { scoped: true });
    const veli = await kisiEkle(sql, "Veli2", "admin", { scoped: true });
    const kemal = await kisiEkle(sql, "Kemal", "admin", { scoped: true, active: false });
    const asil = (await sql.unsafe<{ id: number }[]>(`SELECT id FROM users WHERE email = 'asil@ornek.com'`))[0].id;
    await kapsamYaz(sql, ali, ["bodrum"]);
    await kapsamYaz(sql, can, ["bodrum", "eski"]); // öbür şubesi Silinenler'de: sayılmaz
    await kapsamYaz(sql, veli, ["bodrum", "marina"]);
    await kapsamYaz(sql, kemal, ["bodrum"]); // pasif: engel değil
    const engel = async () => (await ks.kaliciSilmeEngelleri(db, "bodrum", [])).filter((e) => e.metin.includes("yönetici"));
    assert.deepEqual(await engel(), [
      { metin: "2 etkin yönetici yalnız bu şubeyle sınırlı: Şubenin yöneticileri bölümünden başka şube ekleyin ya da erişimini kapatın", sayi: 2 },
    ]);
    // Marina'da Veli engel: öbür şubesi Bodrum Silinenler'de (kural silinmemiş şubeye bakar)
    assert.deepEqual(
      (await ks.kaliciSilmeEngelleri(db, "marina", [])).filter((e) => e.metin.includes("yönetici")).map((e) => e.sayi),
      [1],
    );
    // Asıl yöneticide kalmış kapsam engel değil: o her zaman bütün şubeleri görür
    await sql.unsafe(`UPDATE users SET branch_scoped = true WHERE id = $1`, [asil]);
    await kapsamYaz(sql, asil, ["bodrum"]);
    assert.deepEqual((await engel()).map((e) => e.sayi), [2], "asıl yönetici sayılmaz");
    await sql.unsafe(`DELETE FROM user_branch_scopes WHERE user_id = $1`, [asil]);
    await sql.unsafe(`UPDATE users SET branch_scoped = false WHERE id = $1`, [asil]);
    // Önizleme: dört satır silinecek
    const on = await ks.kaliciSilmeOnizleme(db, "bodrum", []);
    assert.deepEqual(on.silinecek.find((x) => x.tablo === "user_branch_scopes"), { tablo: "user_branch_scopes", sayi: 4 });

    // Ali'ye başka şube eklenir, Can'ın erişimi kapatılır: engel kalkar
    await kapsamYaz(sql, ali, ["tuzla"]);
    await sql.unsafe(`UPDATE users SET active = false WHERE id = $1`, [can]);
    assert.deepEqual(await engel(), []);
    const svOnce = new Map<number, number>();
    for (const id of [ali, can, veli, kemal, asil]) svOnce.set(id, (await kisi(sql, id)).session_version);
    const r = await db.transaction((tx) => ks.kaliciSilmeUygula(tx, "bodrum"));
    assert.deepEqual(r.silinen.find((x) => x.tablo === "user_branch_scopes"), { tablo: "user_branch_scopes", sayi: 4 });
    assert.equal((await sql.unsafe(`SELECT 1 FROM user_branch_scopes WHERE branch_id = 'bodrum'`)).length, 0);
    assert.deepEqual(await kapsamOku(sql, ali), ["tuzla"]);
    assert.deepEqual(await kapsamOku(sql, can), ["eski"]);
    assert.deepEqual(await kapsamOku(sql, veli), ["marina"]);
    assert.deepEqual(await kapsamOku(sql, kemal), [], "küme boşaldı");
    for (const id of [ali, can, veli, kemal]) {
      const k = await kisi(sql, id);
      assert.equal(k.session_version, svOnce.get(id)! + 1, `${id}: oturumu kapandı`);
      assert.equal(k.branch_scoped, true, `${id}: bayrak kalır (boş küme "bütün şubeler" olmaz)`);
    }
    assert.equal((await kisi(sql, asil)).session_version, svOnce.get(asil), "öteki kişiler değişmez");
  });

  test("D11: kapsam yedeğe girer ve olduğu gibi döner; kapsamdan önce alınmış yedek hedefteki sınırlı yöneticileri korur", async () => {
    const { writeBackupFile } = await import("../src/server/backup/core");
    const { readBackupFile, restoreBackup } = await import("../src/server/backup/restore");

    // Kapsamdan önceki sürümde dolu veritabanı: Ali, Veli ve Mehmet (müdür) var
    const eski = await yeniDb("eski");
    await migrate(eski, { migrationsFolder: eskiGoc });
    await kutukYaz(eski.$client);
    for (const [ad, rol, sube] of [["Asil", "admin", null], ["Ali", "admin", null], ["Veli", "admin", null], ["Mehmet", "manager", "marina"]] as const) {
      await kisiEkle(eski.$client, ad, rol, { branchId: sube });
    }
    const eskiYedek = join(dir, "eski.json.gz");
    await writeBackupFile(eski.$client, eskiYedek, { documents: false, createdBy: "test", app: "eski" });
    const eb = await readBackupFile(eskiYedek);
    assert.equal(eb.tables.get("users")?.columns.includes("branch_scoped"), false, "eski yedekte bayrak yok");

    // Hedef bugünkü sürümde: Ali Marina ve Tuzla'yla sınırlı, Mehmet adlı bir yönetici sınırlı (yedekte müdür), asıl
    // yöneticinin satırında bayrak (kural dışı; geri yükleme onu sınırlamaz), Deniz yedekte yok
    const hedef = await yeniDb("hedef");
    const h = hedef.$client;
    await migrate(hedef, { migrationsFolder: "drizzle" });
    await kutukYaz(h);
    const hAsil = await kisiEkle(h, "Asil", "admin", { scoped: true });
    const hAli = await kisiEkle(h, "Ali", "admin", { scoped: true });
    const hMehmet = await kisiEkle(h, "Mehmet", "admin", { scoped: true });
    const hDeniz = await kisiEkle(h, "Deniz", "admin", { scoped: true });
    await kisiEkle(h, "Veli", "admin");
    await kapsamYaz(h, hAsil, ["tuzla"]);
    await kapsamYaz(h, hAli, ["marina", "tuzla", "nairobi"]);
    await h.unsafe(`UPDATE users SET email = 'ALI@ornek.com' WHERE id = $1`, [hAli]); // büyük/küçük harf fark etmez
    await kapsamYaz(h, hMehmet, ["marina"]);
    await kapsamYaz(h, hDeniz, ["tuzla"]);
    const r = await restoreBackup(h, eb, { wipe: true, safetyCopyPath: join(dir, "hedef-once.json.gz"), env: ENV });
    assert.ok(
      r.warnings.includes("Yedek yönetici şube kapsamından önce alınmış: 1 yöneticinin şubeleri geri yüklemeden önceki hâlinden korundu."),
      JSON.stringify(r.warnings),
    );
    const yeni = async (email: string) =>
      (await h.unsafe<{ id: number; branch_scoped: boolean; role: string }[]>(`SELECT id, branch_scoped, role FROM users WHERE lower(email) = $1`, [email]))[0];
    const ali = await yeni("ali@ornek.com");
    assert.equal(ali.branch_scoped, true, "Ali yine sınırlı");
    assert.deepEqual(await kapsamOku(h, ali.id), ["marina", "nairobi", "tuzla"], "şubelerinden yedekte de olanlar");
    assert.equal((await yeni("asil@ornek.com")).branch_scoped, false, "asıl yönetici sınırlanmaz");
    assert.deepEqual([(await yeni("mehmet@ornek.com")).role, (await yeni("mehmet@ornek.com")).branch_scoped], ["manager", false], "yedekte müdür: bayrak yazılmaz");
    assert.equal(await yeni("deniz@ornek.com"), undefined, "yedekte yok");
    assert.equal((await yeni("veli@ornek.com")).branch_scoped, false);
    assert.equal((await h.unsafe(`SELECT 1 FROM user_branch_scopes`)).length, 3, "yalnız Ali'nin satırları");

    // Bugünkü yedek (kapsamla): boş hedefe olduğu gibi yüklenir, uyarı yok
    const yeniYedek = join(dir, "yeni.json.gz");
    await writeBackupFile(h, yeniYedek, { documents: false, createdBy: "test", app: "yeni" });
    const yb = await readBackupFile(yeniYedek);
    assert.ok(yb.tables.get("users")?.columns.includes("branch_scoped"));
    assert.equal(yb.end.tables.user_branch_scopes, 3, "kapsam tablosu yedekte");
    const bos = await yeniDb("bos");
    const r2 = await restoreBackup(bos.$client, yb, { wipe: false, env: ENV });
    assert.ok(!r2.warnings.some((w) => w.includes("şube kapsamı")), JSON.stringify(r2.warnings));
    const dokum = async (sql: postgres.Sql) =>
      (await sql.unsafe<{ j: string }[]>(`SELECT u.email || ':' || u.branch_scoped || ':' || coalesce(string_agg(s.branch_id, ',' ORDER BY s.branch_id), '') AS j
        FROM users u LEFT JOIN user_branch_scopes s ON s.user_id = u.id GROUP BY u.id ORDER BY u.email`)).map((x) => x.j);
    assert.deepEqual(await dokum(bos.$client), await dokum(h));

    // Bugünkü yedek dolu hedefe (--sil): hedefteki farklı kapsam değil, yedekteki geçer (yedek kapsamı taşıyor)
    await h.unsafe(`DELETE FROM user_branch_scopes WHERE branch_id = 'nairobi'`);
    await h.unsafe(`UPDATE users SET branch_scoped = true WHERE lower(email) = 'veli@ornek.com'`);
    await kapsamYaz(h, (await yeni("veli@ornek.com")).id, ["tuzla"]);
    const r3 = await restoreBackup(h, yb, { wipe: true, safetyCopyPath: join(dir, "hedef-once-2.json.gz"), env: ENV });
    assert.ok(!r3.warnings.some((w) => w.includes("şube kapsamı")), JSON.stringify(r3.warnings));
    assert.deepEqual(await dokum(h), await dokum(bos.$client));
  });
});
