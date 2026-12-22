// Yöneticinin şube kapsamının konsoldan yazımı (docs/ROLLER.md › Şubelerle sınırlı yönetici; src/server/actions/settings.ts,
// src/server/actions/yonetici-kapsami.ts), gerçek Postgres'te:
// - D5: yönetici açarken şubeler seçilmiş olmalı; hesap ve şube satırları tek işlemde (şubesi yazılamazsa hesap da yok);
// - D6: yöneticilik verirken seçim zorunlu; alınırken satırlar ve bayrak aynı işlemde gider;
// - D7: her kapsam değişikliği oturum sürümünü tam bir artırır, işlem geçmişine şubesiz yazar; değişiklik yoksa hiçbir şey
//   yazmaz; pencere açıkken değişen seçim yazılmaz;
// - D8: yalnız asıl yönetici, yalnız konsol oturumuyla ve kendi parolasıyla;
// - D9: son (açık) şube çıkarılmaz; açık şubesi olmayan yönetici aktif yapılmaz;
// - D14: daraltma yeni kümenin dışındaki hesapların bekleyen bağlantılarını kapatır, içindekilere ve genişletmede dokunmaz;
// - şubenin sayfası: davet edilen yönetici baştan yalnız o şubeyle; ekleme, çıkarma, sınırlama ve listelerin verisi.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-konsol-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { asc, eq, notInArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { KONSOLDA_YAPILIR, yalnizAsilYonetici } from "../src/lib/asil-yonetici";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { STEP_UP_REQUIRED, WRONG_PASSWORD } from "../src/lib/step-up";
import { KONSOL_METINLERI, kapsamParmakIzi, SUBENIN_YONETICILERI, type KapsamSecimi } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_konsol_${process.pid}`;
const ASIL = "asil@ornek.com";
const PAROLA = randomBytes(12).toString("hex");
const PW = { password: PAROLA };

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

type Key = "ana" | "genel" | "n" | "mudur" | "kenyali" | "serbest";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager" | "staff"; branchId: string | null; branchScoped: boolean }> = {
  ana: { name: "Asıl", email: ASIL, role: "admin", branchId: null, branchScoped: false },
  genel: { name: "Genel", email: "genel@ornek.com", role: "admin", branchId: null, branchScoped: false },
  n: { name: "Nehir", email: "n@ornek.com", role: "admin", branchId: null, branchScoped: true },
  mudur: { name: "Mert", email: "mert@ornek.com", role: "manager", branchId: "tuzla", branchScoped: false },
  kenyali: { name: "Kamau", email: "kamau@ornek.com", role: "staff", branchId: "kenya", branchScoped: false },
  serbest: { name: "Selin", email: "selin@ornek.com", role: "staff", branchId: null, branchScoped: false },
};
const sec = (...subeler: string[]): KapsamSecimi => ({ tur: "secili", subeler });
const TUM: KapsamSecimi = { tur: "tum" };
const iz = kapsamParmakIzi;

describe("Yöneticinin şube kapsamı: konsoldan yazım", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let settings: typeof import("../src/server/actions/settings");
  let kapsam: typeof import("../src/server/actions/yonetici-kapsami");
  let veri: typeof import("../src/server/yonetici-hesaplari");
  let tokens: typeof import("../src/server/auth/user-tokens");
  let jar = new Jar();
  let hash = "";
  const ids = {} as Record<Key, number>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: randomBytes(32).toString("hex"), ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test" }) });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "kenya", name: "Kenya", kind: "fiziksel", posSource: "asilpos", sortOrder: 4, currency: "KES", country: "KE", businessType: "perakende", active: true },
      { id: "eski", name: "Eski", kind: "fiziksel", posSource: "asilpos", sortOrder: 5, currency: "KES", country: "KE", businessType: "perakende", active: false },
    ]);
    const { hashPassword } = await import("../src/server/auth/password");
    hash = await hashPassword(PAROLA);
    for (const k of Object.keys(BASE) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...BASE[k], passwordHash: hash }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    dal = await import("../src/server/auth/dal");
    settings = await import("../src/server/actions/settings");
    kapsam = await import("../src/server/actions/yonetici-kapsami");
    veri = await import("../src/server/yonetici-hesaplari");
    tokens = await import("../src/server/auth/user-tokens");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Her test aynı başlangıçtan: Nehir Tuzla ve Marina'yla sınırlı
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE activity_log, user_tokens, user_branch_scopes RESTART IDENTITY CASCADE`);
    await db.delete(s.users).where(notInArray(s.users.id, Object.values(ids)));
    for (const k of Object.keys(BASE) as Key[]) await db.update(s.users).set({ ...BASE[k], active: true, passwordHash: hash }).where(eq(s.users.id, ids[k]));
    await db.insert(s.userBranchScopes).values(["tuzla", "marina"].map((branchId) => ({ userId: ids.n, branchId })));
    await konsol();
  });

  const kisi = async (id: number) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0];
  const byEmail = async (email: string) => (await db.select().from(s.users).where(eq(s.users.email, email)))[0];
  const subeleri = async (id: number) => (await db.select({ b: s.userBranchScopes.branchId }).from(s.userBranchScopes).where(eq(s.userBranchScopes.userId, id)).orderBy(asc(s.userBranchScopes.branchId))).map((r) => r.b);
  const gunluk = async () => db.select({ action: s.activityLog.action, detail: s.activityLog.detail, branchId: s.activityLog.branchId }).from(s.activityLog).orderBy(asc(s.activityLog.id));
  const izle = async () => JSON.stringify([await db.select().from(s.users).orderBy(asc(s.users.id)), await db.select().from(s.userBranchScopes), await db.select().from(s.userTokens), await gunluk()]);
  const panel = async (k: Key) => {
    jar = new Jar();
    await dal.startSession(await kisi(ids[k]));
  };
  const konsol = async () => {
    jar = new Jar();
    await dal.startYonetimSession(await kisi(ids.ana));
  };
  const canli = async (id: number) => (await db.select().from(s.userTokens).where(eq(s.userTokens.userId, id))).some((t) => !t.usedAt && t.expiresAt > new Date());
  const davet = (email: string, k?: KapsamSecimi) => ({ mode: "invite", name: "Yeni", email, role: "admin", active: true, branchId: null, ...(k ? { kapsam: k } : {}) }) as const;
  const seen = async (k: Key) => {
    const u = await kisi(ids[k]);
    return { name: u.name, email: u.email, role: u.role, active: u.active, branchId: u.branchId };
  };

  test("D5: yönetici açarken şubeler seçilmeli; hesap ve şube satırları tek işlemde, yazılamazsa hesap da açılmaz", async () => {
    const once = await izle();
    assert.deepEqual(await settings.createUser(davet("yeni@ornek.com"), PW), { ok: false, error: KONSOL_METINLERI.SECIM_YOK });
    assert.deepEqual(await settings.createUser(davet("yeni@ornek.com", sec()), PW), { ok: false, error: KONSOL_METINLERI.BOS });
    assert.deepEqual(await settings.createUser(davet("yeni@ornek.com", sec("tuzla", "kenya")), PW), { ok: false, error: KONSOL_METINLERI.YABANCI_TEK });
    assert.deepEqual(await settings.createUser(davet("yeni@ornek.com", sec("eski")), PW), { ok: false, error: KONSOL_METINLERI.ACIK_YOK });
    // Şube satırı yazılamıyor (veritabanı hatası): hesap satırı da kalmaz
    await db.execute(sql`CREATE FUNCTION kapsam_dusur() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$`);
    await db.execute(sql`CREATE TRIGGER kapsam_dusur BEFORE INSERT ON user_branch_scopes FOR EACH ROW EXECUTE FUNCTION kapsam_dusur()`);
    try {
      const r = await settings.createUser(davet("yeni@ornek.com", sec("tuzla")), PW).catch(() => ({ ok: false as const }));
      assert.equal(r.ok, false);
    } finally {
      await db.execute(sql`DROP TRIGGER kapsam_dusur ON user_branch_scopes`);
      await db.execute(sql`DROP FUNCTION kapsam_dusur()`);
    }
    assert.equal(await byEmail("yeni@ornek.com"), undefined, "bütün şubeleri gören bir hesap kalmadı");
    assert.equal(await izle(), once);

    assert.ok((await settings.createUser(davet("yeni@ornek.com", sec("marina", "tuzla")), PW)).ok);
    const u = await byEmail("yeni@ornek.com");
    assert.deepEqual([u.role, u.branchScoped, await subeleri(u.id)], ["admin", true, ["marina", "tuzla"]]);
    assert.ok((await settings.createUser(davet("genel2@ornek.com", TUM), PW)).ok);
    const g = await byEmail("genel2@ornek.com");
    assert.deepEqual([g.branchScoped, await subeleri(g.id)], [false, []]);
    assert.deepEqual((await gunluk()).map((r) => r.detail), ["Yeni (yönetici) · gördüğü şubeler: Tuzla ve Marina", "Yeni (yönetici) · gördüğü şubeler: Bütün şubeler"]);
  });

  test("D6: yöneticilik verirken seçim zorunlu; alınırken satırlar ve bayrak aynı işlemde gider", async () => {
    const ver = async (k?: KapsamSecimi) => {
      const g = await seen("mudur");
      return settings.saveUser({ id: ids.mudur, name: g.name, email: g.email, role: "admin", active: true, branchId: null, ...(k ? { kapsam: k } : {}), seen: g }, PW);
    };
    const once = await izle();
    assert.deepEqual(await ver(), { ok: false, error: KONSOL_METINLERI.SECIM_YOK });
    assert.equal(await izle(), once);
    assert.ok((await ver(sec("marina"))).ok);
    let u = await kisi(ids.mudur);
    assert.deepEqual([u.role, u.branchId, u.branchScoped, await subeleri(u.id)], ["admin", null, true, ["marina"]]);
    // Yönetici olarak kalan hesabın düzenlenmesi şubelerine dokunmaz
    const g = await seen("mudur");
    assert.ok((await settings.saveUser({ id: u.id, name: "Mert B.", email: u.email, role: "admin", active: true, branchId: null, kapsam: TUM, seen: g }, PW)).ok);
    u = await kisi(ids.mudur);
    assert.deepEqual([u.branchScoped, await subeleri(u.id)], [true, ["marina"]], "seçim yalnız yöneticilik verirken okunur");
    const g2 = await seen("mudur");
    assert.ok((await settings.saveUser({ id: u.id, name: u.name, email: u.email, role: "manager", active: true, branchId: "tuzla", seen: g2 }, PW)).ok);
    u = await kisi(ids.mudur);
    assert.deepEqual([u.role, u.branchScoped, await subeleri(u.id)], ["manager", false, []]);
  });

  test("D7: kapsam değişikliği sürümü bir artırır, işlem geçmişine şubesiz yazar; değişmeyen yazmaz; eski pencere yazmaz", async () => {
    const v0 = (await kisi(ids.n)).sessionVersion;
    assert.deepEqual(await kapsam.yoneticiKapsaminiKaydet(ids.n, sec("marina", "tuzla"), iz(sec("tuzla", "marina"))), { ok: true, data: { kapanan: 0 } }, "aynı seçim parola da istemez");
    assert.equal((await kisi(ids.n)).sessionVersion, v0);
    assert.equal((await gunluk()).length, 0);
    assert.deepEqual(await kapsam.yoneticiKapsaminiKaydet(ids.n, sec("tuzla"), iz(sec("tuzla", "online")), PW), { ok: false, error: KONSOL_METINLERI.SEEN_DEGISTI });
    assert.deepEqual(await subeleri(ids.n), ["marina", "tuzla"]);
    assert.ok((await kapsam.yoneticiKapsaminiKaydet(ids.n, sec("tuzla"), iz(sec("tuzla", "marina")), PW)).ok);
    let u = await kisi(ids.n);
    assert.deepEqual([u.sessionVersion, u.branchScoped, await subeleri(ids.n)], [v0 + 1, true, ["tuzla"]]);
    assert.ok((await kapsam.yoneticiKapsaminiKaydet(ids.n, TUM, iz(sec("tuzla")), PW)).ok);
    u = await kisi(ids.n);
    assert.deepEqual([u.sessionVersion, u.branchScoped, await subeleri(ids.n)], [v0 + 2, false, []]);
    const [row] = await db.select({ by: s.userBranchScopes.createdBy }).from(s.userBranchScopes).limit(1);
    assert.equal(row, undefined);
    const g = await gunluk();
    assert.deepEqual(g.map((r) => [r.action, r.branchId]), [["Yöneticinin şubeleri değişti", null], ["Yöneticinin şubeleri değişti", null]]);
    assert.equal(g[0].detail, "Nehir (n@ornek.com): Tuzla ve Marina → Tuzla");
    assert.equal(g[1].detail, "Nehir (n@ornek.com): Tuzla → Bütün şubeler");
  });

  test("D8: yalnız asıl yönetici, konsol oturumuyla ve kendi parolasıyla; asıl yönetici ve müdür sınırlanmaz", async () => {
    const once = await izle();
    const isler = (id: number): [string, (c?: { password: string }) => Promise<{ ok: boolean; error?: string }>][] => [
      ["kaydet", (c) => kapsam.yoneticiKapsaminiKaydet(id, sec("tuzla"), iz(sec("tuzla", "marina")), c)],
      ["ekle", (c) => kapsam.subeyiYoneticiyeEkle("online", id, iz(sec("tuzla", "marina")), c)],
      ["çıkar", (c) => kapsam.yoneticiyiSubedenCikar("marina", id, iz(sec("tuzla", "marina")), c)],
      ["davet", (c) => kapsam.subeyeYoneticiDavetEt("tuzla", { name: "Yeni", email: "yeni@ornek.com" }, c)],
    ];
    for (const [ad, is] of isler(ids.n)) {
      await panel("ana");
      assert.deepEqual(await is(PW), { ok: false, error: KONSOLDA_YAPILIR }, `${ad}: panel oturumu`);
      await panel("genel");
      assert.deepEqual(await is(PW), { ok: false, error: yalnizAsilYonetici("yoneticiKapsami") }, `${ad}: genel yönetici`);
      await panel("n");
      await assert.rejects(is(PW), (e: { to?: string }) => e.to === "/panel/kapsam-disi", `${ad}: sınırlı yönetici kendi şubelerini değiştiremez`);
      await konsol();
      assert.deepEqual(await is(), { ok: false, error: STEP_UP_REQUIRED }, `${ad}: parolasız`);
    }
    assert.equal(await izle(), once);
    assert.deepEqual(await isler(ids.n)[0][1]({ password: "yanlis-parola" }), { ok: false, error: WRONG_PASSWORD });
    assert.deepEqual(await kapsam.yoneticiKapsaminiKaydet(ids.ana, sec("tuzla"), "tum", PW), { ok: false, error: KONSOL_METINLERI.ASIL_SINIRLANMAZ });
    assert.deepEqual(await kapsam.yoneticiKapsaminiKaydet(ids.mudur, sec("tuzla"), "tum", PW), { ok: false, error: KONSOL_METINLERI.YALNIZ_YONETICI });
  });

  test("D9: son açık şube çıkarılmaz; açık şubesi olmayan yönetici aktif yapılmaz", async () => {
    assert.ok((await kapsam.yoneticiyiSubedenCikar("marina", ids.n, iz(sec("tuzla", "marina")), PW)).ok);
    assert.deepEqual(await kapsam.yoneticiyiSubedenCikar("tuzla", ids.n, iz(sec("tuzla")), PW), { ok: false, error: KONSOL_METINLERI.SON_SUBE });
    assert.deepEqual([(await kisi(ids.n)).branchScoped, await subeleri(ids.n)], [true, ["tuzla"]], "bütün şubelere açılmadı");
    // Onun yerine erişim kapanır; kapsam yerinde kalır
    assert.ok((await settings.setUserActive(ids.n, false, PW)).ok);
    assert.deepEqual([(await kisi(ids.n)).active, await subeleri(ids.n)], [false, ["tuzla"]]);
    await db.delete(s.userBranchScopes).where(eq(s.userBranchScopes.userId, ids.n));
    await db.insert(s.userBranchScopes).values({ userId: ids.n, branchId: "eski" });
    assert.deepEqual(await settings.setUserActive(ids.n, true, PW), { ok: false, error: KONSOL_METINLERI.AKTIF_SUBESIZ });
    const g = await seen("n");
    assert.deepEqual(await settings.saveUser({ id: ids.n, name: g.name, email: g.email, role: "admin", active: true, branchId: null, seen: g }, PW), { ok: false, error: KONSOL_METINLERI.AKTIF_SUBESIZ });
    await db.insert(s.userBranchScopes).values({ userId: ids.n, branchId: "tuzla" });
    assert.ok((await settings.setUserActive(ids.n, true, PW)).ok, "açık şubesi olunca açılır");
  });

  test("D14: daraltma yeni kümenin dışındaki hesapların bekleyen bağlantılarını kapatır; içindekilere ve genişletmede dokunmaz", async () => {
    for (const k of ["mudur", "kenyali", "serbest", "genel"] as const) await tokens.issueUserToken(ids[k], "reset", 2);
    const v = await veri.yoneticiHesaplariVerisi(ids.ana);
    assert.deepEqual(v.bekleyenBaglantilar, { tuzla: 1, kenya: 1, "": 1 }, "yöneticinin bağlantısı sayılmaz");
    // Genişletme: hiçbirine dokunmaz
    assert.deepEqual(await kapsam.yoneticiKapsaminiKaydet(ids.n, sec("tuzla", "marina", "online"), iz(sec("tuzla", "marina")), PW), { ok: true, data: { kapanan: 0 } });
    for (const k of ["mudur", "kenyali", "serbest", "genel"] as const) assert.equal(await canli(ids[k]), true, k);
    // Bütün şubelerden bütün Türk lirası şubelerine: yalnız Kenya'nınki kapanır (şubesiz personel Türk lirası işletmesinin)
    const r = await kapsam.yoneticiKapsaminiKaydet(ids.genel, sec("tuzla", "marina", "online"), "tum", PW);
    assert.deepEqual(r, { ok: true, data: { kapanan: 1 } });
    assert.deepEqual([await canli(ids.kenyali), await canli(ids.serbest), await canli(ids.mudur), await canli(ids.genel)], [false, true, true, true]);
    assert.match((await gunluk()).at(-1)!.detail!, / · 1 bekleyen bağlantı kapandı$/);
    // Tek şubeye daralınca şubesiz personelinki ve Tuzla müdürününki de kapanır
    assert.deepEqual(await kapsam.yoneticiyiSubedenCikar("tuzla", ids.n, iz(sec("tuzla", "marina", "online")), PW), { ok: true, data: { kapanan: 2 } });
    assert.deepEqual([await canli(ids.serbest), await canli(ids.mudur)], [false, false]);
  });

  test("şubenin sayfası: davet edilen yönetici baştan yalnız bu şubeyle; ekleme, sınırlama; sayfanın verisi", async () => {
    // Yönetici olmayan bir an yok: hesap ve şube satırı birlikte
    const r = await kapsam.subeyeYoneticiDavetEt("kenya", { name: "Wanjiru", email: "wanjiru@ornek.com" }, PW);
    assert.ok(r.ok);
    assert.equal(r.data.kind, "invite");
    const w = await byEmail("wanjiru@ornek.com");
    assert.deepEqual([w.role, w.branchScoped, await subeleri(w.id)], ["admin", true, ["kenya"]]);
    assert.deepEqual(await kapsam.subeyeYoneticiDavetEt("eski", { name: "X", email: "x@ornek.com" }, PW), { ok: false, error: SUBENIN_YONETICILERI.KAPALI });
    assert.deepEqual(await kapsam.subeyeYoneticiDavetEt("yok", { name: "X", email: "x@ornek.com" }, PW), { ok: false, error: KONSOL_METINLERI.SUBE_YOK });

    // Var olan yöneticiye ekleme: yalnız sınırlı olana; yurt dışı şubesi başkasıyla birlikte verilmez
    assert.deepEqual(await kapsam.subeyiYoneticiyeEkle("tuzla", ids.genel, "tum", PW), { ok: false, error: SUBENIN_YONETICILERI.ZATEN_GORUYOR });
    assert.deepEqual(await kapsam.subeyiYoneticiyeEkle("kenya", ids.n, iz(sec("tuzla", "marina")), PW), { ok: false, error: KONSOL_METINLERI.YABANCI_TEK });
    assert.ok((await kapsam.subeyiYoneticiyeEkle("online", ids.n, iz(sec("tuzla", "marina")), PW)).ok);
    assert.deepEqual(await subeleri(ids.n), ["marina", "online", "tuzla"]);
    assert.match((await gunluk()).at(-1)!.detail!, / · Şubenin yöneticileri: laffogato\.net$/);

    // Bütün şubeleri gören yönetici yalnız açık onayla sınırlanır; zaten sınırlı olan bu yoldan değişmez
    assert.deepEqual(await kapsam.yoneticiyiSubeyleSinirla("tuzla", ids.n, iz(sec("tuzla", "marina", "online")), PW), { ok: false, error: SUBENIN_YONETICILERI.ZATEN_SINIRLI });
    assert.ok((await kapsam.yoneticiyiSubeyleSinirla("marina", ids.genel, "tum", PW)).ok);
    assert.deepEqual([(await kisi(ids.genel)).branchScoped, await subeleri(ids.genel)], [true, ["marina"]]);

    const v = await veri.subeYoneticileriVerisi("marina", ids.ana);
    assert.deepEqual(v.sinirli.map((u) => u.email), ["genel@ornek.com", "n@ornek.com"]);
    assert.deepEqual(v.genel.map((u) => [u.email, u.anaAdmin]), [[ASIL, true]]);
    assert.deepEqual(v.eklenebilir.map((a) => [a.u.email, a.engel]), [["wanjiru@ornek.com", SUBENIN_YONETICILERI.YABANCI]]);
    const liste = (await veri.yoneticiHesaplariVerisi(ids.ana)).yoneticiler;
    assert.equal(liste[0].kapsam, null, "asıl yöneticide seçim yok");
    assert.deepEqual(liste.find((u) => u.id === w.id)?.kapsam, { tur: "secili", subeler: [{ id: "kenya", name: "Kenya", active: true }] });
    // Kullanıcılar'daki satır da aynı şubeleri okur
    const { rows } = await (await import("../src/server/data/users")).loadUserRows("hepsi");
    assert.deepEqual(rows.find((u) => u.id === w.id)?.subeKimlikleri, ["kenya"]);
    assert.equal(rows.find((u) => u.id === ids.ana)?.subeKimlikleri, null);
  });

  test("bildirim adresi hesabından ayrılınca: şubelerinden fazlasına yazılı adres aynı işlemde kapanır, kendi şubelerininki açık kalır; ikisi de söylenir", async () => {
    const { activeDigestEmails } = await import("../src/server/notify/recipients");
    const satir = async (email: string) => (await db.select().from(s.notificationRecipients).where(eq(s.notificationRecipients.email, email)))[0];
    const yaz = async (email: string, branchIds: string[]) => {
      await db.delete(s.notificationRecipients);
      await db.insert(s.notificationRecipients).values({ email, branchIds, active: true });
    };
    const notu = (r: { ok: boolean; data?: unknown; error?: string }) => {
      assert.ok(r.ok, r.error);
      return (r.data as { notice?: string | null }).notice ?? "";
    };
    const ac = async (email: string) => {
      const r = await settings.createUser(davet(email, sec("tuzla")), PW);
      return { id: (await byEmail(email)).id, not: notu(r) };
    };
    try {
      // Silme
      for (const [branchIds, acik] of [[[], false], [["tuzla", "marina"], false], [["tuzla"], true]] as [string[], boolean][]) {
        const email = `silinen${branchIds.length}@ornek.com`;
        await yaz(email, branchIds);
        const u = await ac(email);
        if (acik) assert.equal(u.not, "", "yalnız kendi şubesinin adresi: uyarı yok");
        else assert.match(u.not, /şubelerle sınırlı yöneticiye bu e-posta gitmez/, "hesap açılırken söylenir");
        await konsol();
        const not = notu(await settings.deleteUser(u.id, PW));
        const r = await satir(email);
        assert.deepEqual([r.active, r.branchOnly], [acik, acik], email + branchIds.join());
        assert.match(not, acik ? /bu adrese e-posta gider/ : /kapatıldı/);
        if (!acik) assert.doesNotMatch(not, /e-posta gider/);
        assert.deepEqual(await activeDigestEmails(), [], "firmanın e-postasını almaz");
      }
      // Giriş e-postası değişince
      await yaz(BASE.n.email, []);
      const kaydet = async (email: string) => {
        await konsol();
        const g = await seen("n");
        return notu(await settings.saveUser({ id: ids.n, name: g.name, email, role: "admin", active: true, branchId: null, seen: g }, PW));
      };
      assert.match(await kaydet(BASE.n.email), /şubelerle sınırlı yöneticiye bu e-posta gitmez/, "değişmeden kaydedilince de söylenir");
      assert.equal((await satir(BASE.n.email)).active, true);
      assert.match(await kaydet("yeni-n@ornek.com"), /eski adresi n@ornek\.com.*kapatıldı/);
      assert.equal((await satir(BASE.n.email)).active, false);
      // Bütün şubeleri gören yöneticide değişmez
      await yaz(BASE.genel.email, []);
      await konsol();
      const g = await seen("genel");
      assert.equal(notu(await settings.saveUser({ id: ids.genel, name: g.name, email: "yeni-genel@ornek.com", role: "admin", active: true, branchId: null, seen: g }, PW)), "");
      assert.equal((await satir(BASE.genel.email)).active, true);
    } finally {
      await db.delete(s.notificationRecipients);
    }
  });
});
