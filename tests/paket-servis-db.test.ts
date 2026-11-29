// Paket servis bağlantıları gerçek Postgres'te (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları):
// - yalnız yönetici yazar ve siler; yönetici olmayanın eylemi hiçbir satır yazmaz;
// - değer şifreli durur: tabloda, ekranın görünümünde, işlem geçmişinde ve hata iletisinde geçmez;
// - boş bırakılan alan değişmez; silme platformun bütün kayıtlarını kaldırır;
// - kasası AsilPOS olmayan şubeye yazılmaz;
// - GET /api/panel/pos/baglanti: kasa yalnız kendi şubesinin değerlerini alır (Marina'nın kasası Tuzla'nınkini almaz,
//   sorguda başka şube yazsa da); şubede değer yoksa `platform` gitmez; imzasız istek 401.
//
// PAKET_SERVIS_TEST_DATABASE_URL verilmezse atlanır (ör. postgres://localhost:5432/postgres). Test o sunucuda kendi
// geçici veritabanını (lm_paket_servis_<pid>) açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/laffogato_test npm run test:db -- tests/paket-servis-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.PAKET_SERVIS_TEST_DATABASE_URL;
const DB_NAME = `lm_paket_servis_${process.pid}`;
const KEY_M = "marina-kasasi-uydurma-anahtar-0123456789-abcdef";
const KEY_T = "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh";
const URL_ = "https://ladmin.ornek.invalid/api/panel/pos/baglanti";
// Uydurma değerler; gerçek anahtar değil
const M_API_KEY = "marina-uydurma-api-key-7f3a";
const M_API_SECRET = "marina-uydurma-api-secret-91c2";
const M_SUPPLIER = "100200";
const T_API_KEY = "tuzla-uydurma-api-key-55d0";
const T_API_SECRET = "tuzla-uydurma-api-secret-a3e9";
const T_SUPPLIER = "300400";
const YS_PASSWORD = "tuzla-uydurma-parola-6b1e";

describe("Paket servis bağlantıları: veritabanında", { skip: !SERVER_URL && "PAKET_SERVIS_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let me = { id: 0, name: "Ali", role: "admin" as "admin" | "staff", branchId: null as string | null };
  let ps: typeof import("../src/server/asilpos/paket-servis");
  let actions: typeof import("../src/server/actions/paket-servis");
  let route: typeof import("../src/app/api/panel/pos/baglanti/route");
  let branch: typeof import("../src/server/asilpos/branch");
  const asAdmin = { id: 0, name: "Ali" };

  const save = (branchId: string, platform: string, values: Record<string, string>, who = asAdmin) => db.transaction((tx) => ps.savePaketServis(tx, { branchId, platform, values }, who));
  const remove = (branchId: string, platform: string) => db.transaction((tx) => ps.deletePaketServis(tx, { branchId, platform }, asAdmin));
  const rows = () => db.select().from(s.posPlatformKeys);
  const logs = () => db.select().from(s.activityLog).where(eq(s.activityLog.action, "Paket servis bağlantısı"));
  /** Kasanın imzalı sorusu (sorgu imzaya girer) */
  const ask = async (key: string | null, sube: string) => {
    const url = `${URL_}?sube=${encodeURIComponent(sube)}`;
    const headers = key ? signedHeaders(key, "GET", new URL(url), "", Date.now()) : {};
    const res = await route.GET(new Request(url, { headers }) as unknown as NextRequest);
    return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Record<string, unknown> & { platform?: { sube: string; surum: string; anahtarlar: Record<string, string> } } };
  };
  const ALL_VALUES = [M_API_KEY, M_API_SECRET, T_API_KEY, T_API_SECRET, YS_PASSWORD];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "paket-servis-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: () => {} });
    stub(require.resolve("../src/server/auth/dal"), {
      requireAdmin: async () => {
        if (me.role !== "admin") throw new Error("NEXT_REDIRECT yönetici değil");
        return { ...me, email: `${me.name}@test.local`, active: true };
      },
      requireUser: async () => ({ ...me, email: `${me.name}@test.local`, active: true }),
      getCurrentUser: async () => ({ ...me, email: `${me.name}@test.local`, active: true }),
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const [u] = await db.insert(s.users).values({ email: "ali@test.local", name: "Ali", passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me = { ...me, id: u.id };
    asAdmin.id = u.id;
    ps = await import("../src/server/asilpos/paket-servis");
    actions = await import("../src/server/actions/paket-servis");
    route = await import("../src/app/api/panel/pos/baglanti/route");
    branch = await import("../src/server/asilpos/branch");
    // İki şube de AsilPOS'ta, her birinin kendi kasa anahtarı
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { secret: KEY_M }, "test"));
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "tuzla", { secret: KEY_T }, "test"));
    branch.forgetPosKeys();
    branch.forgetPosBranches();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`DELETE FROM pos_platform_keys`);
    await db.execute(sql`DELETE FROM activity_log`);
    me = { ...me, role: "admin" };
  });

  test("kayıt şifreli: tabloda, görünümde ve işlem geçmişinde değer yok; kim ve ne zaman görünür", async () => {
    const out = await save("marina", "trendyol", { TRENDYOL_SUPPLIER_ID: M_SUPPLIER, TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET });
    assert.deepEqual(out.saved, ["TRENDYOL_SUPPLIER_ID", "TRENDYOL_API_KEY", "TRENDYOL_API_SECRET"]);
    const stored = JSON.stringify(await rows());
    for (const v of [M_SUPPLIER, M_API_KEY, M_API_SECRET]) assert.ok(!stored.includes(v), "tabloda düz değer yok");
    const view = await ps.paketServisGorunumu("marina", db);
    const viewText = JSON.stringify(view);
    for (const v of [M_API_KEY, M_API_SECRET]) assert.ok(!viewText.includes(v), "görünümde değer yok");
    const t = view.platforms.find((p) => p.id === "trendyol")!;
    assert.deepEqual(
      t.fields.map((f) => [f.key, f.state, f.updatedBy]),
      [
        ["TRENDYOL_SUPPLIER_ID", "saved", "Ali"],
        ["TRENDYOL_API_KEY", "saved", "Ali"],
        ["TRENDYOL_API_SECRET", "saved", "Ali"],
        ["TRENDYOL_EXECUTOR_EMAIL", "none", null],
      ],
    );
    assert.ok(t.fields[0].updatedAt, "son değişiklik zamanı");
    const log = await logs();
    assert.equal(log.length, 1);
    assert.equal(log[0].branchId, "marina");
    assert.match(log[0].detail ?? "", /Marina · Trendyol: Satıcı no, API anahtarı, Gizli anahtar kaydedildi/);
    const logText = JSON.stringify(await db.select().from(s.activityLog));
    for (const v of ALL_VALUES.concat(M_SUPPLIER)) assert.ok(!logText.includes(v), "işlem geçmişinde değer yok");
  });

  test("boş bırakılan alan değişmez; hepsi boşsa hiçbir şey yazılmaz", async () => {
    await save("marina", "trendyol", { TRENDYOL_SUPPLIER_ID: M_SUPPLIER, TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET });
    const before = await rows();
    const keyBefore = before.find((r) => r.field === "TRENDYOL_API_KEY")!;
    await new Promise((r) => setTimeout(r, 5));
    const out = await save("marina", "trendyol", { TRENDYOL_SUPPLIER_ID: "", TRENDYOL_API_KEY: "   ", TRENDYOL_API_SECRET: "yeni-uydurma-secret-1" });
    assert.deepEqual(out.saved, ["TRENDYOL_API_SECRET"]);
    const after1 = await rows();
    const keyAfter = after1.find((r) => r.field === "TRENDYOL_API_KEY")!;
    assert.equal(keyAfter.sealed, keyBefore.sealed, "API anahtarı aynen");
    assert.equal(keyAfter.updatedAt.getTime(), keyBefore.updatedAt.getTime());
    assert.notEqual(after1.find((r) => r.field === "TRENDYOL_API_SECRET")!.sealed, before.find((r) => r.field === "TRENDYOL_API_SECRET")!.sealed);
    const d = await ps.paketServisDagitimi(db, "marina");
    assert.equal(d?.anahtarlar.TRENDYOL_API_KEY, M_API_KEY);
    assert.equal(d?.anahtarlar.TRENDYOL_API_SECRET, "yeni-uydurma-secret-1");
    const logCount = (await logs()).length;
    assert.deepEqual((await save("marina", "trendyol", { TRENDYOL_API_KEY: "" })).saved, []);
    assert.equal((await logs()).length, logCount, "boş kayıt işlem geçmişine yazılmaz");
  });

  test("geçersiz değer ve bilinmeyen alan reddedilir; ileti değeri taşımaz, hiçbir alan yazılmaz", async () => {
    await assert.rejects(save("marina", "trendyol", { TRENDYOL_SUPPLIER_ID: M_SUPPLIER, TRENDYOL_API_KEY: "iki kelime-uydurma" }), (e: Error) => {
      assert.match(e.message, /^API anahtarı: boşluk ve tırnak olmadan yazın$/);
      assert.ok(!e.message.includes("uydurma"));
      return true;
    });
    await assert.rejects(save("marina", "trendyol", { GETIR_APP_SECRET_KEY: "uydurma" }), /bilinmeyen alan: GETIR_APP_SECRET_KEY/);
    await assert.rejects(save("marina", "getir", { X: "uydurma" }), /Platform bulunamadı/);
    assert.equal((await rows()).length, 0);
    // Eylem yolu da aynı: iletide değer yok
    const r = await actions.savePaketServisBaglantisi({ branchId: "marina", platform: "trendyol", values: { TRENDYOL_API_KEY: "iki kelime-uydurma" } });
    assert.ok(!r.ok && !r.error.includes("uydurma"), "eylemin hatası değeri taşımaz");
  });

  test("yalnız yönetici: yönetici olmayanın kaydı ve silmesi reddedilir, satır yazılmaz", async () => {
    me = { ...me, role: "staff" };
    const r = await actions.savePaketServisBaglantisi({ branchId: "marina", platform: "trendyol", values: { TRENDYOL_API_KEY: M_API_KEY } });
    assert.equal(r.ok, false);
    assert.equal((await rows()).length, 0);
    me = { ...me, role: "admin" };
    const ok = await actions.savePaketServisBaglantisi({ branchId: "marina", platform: "trendyol", values: { TRENDYOL_API_KEY: M_API_KEY } });
    assert.ok(ok.ok && ok.data.saved.length === 1, "yönetici kaydeder");
    me = { ...me, role: "staff" };
    const d = await actions.deletePaketServisBaglantisi({ branchId: "marina", platform: "trendyol" });
    assert.equal(d.ok, false);
    assert.equal((await rows()).length, 1, "silinmedi");
  });

  test("kasası AsilPOS olmayan şubeye yazılmaz, görünüm de verilmez", async () => {
    await db.update(s.branches).set({ posSource: "modpos" }).where(eq(s.branches.id, "tuzla"));
    try {
      await assert.rejects(save("tuzla", "trendyol", { TRENDYOL_API_KEY: T_API_KEY }), /kasası AsilPOS değil/);
      await assert.rejects(ps.paketServisGorunumu("tuzla", db), /kasası AsilPOS değil/);
      await assert.rejects(save("yok-boyle-sube", "trendyol", { TRENDYOL_API_KEY: T_API_KEY }), /Şube bulunamadı/);
      assert.equal((await rows()).length, 0);
    } finally {
      await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    }
  });

  test("silme platformun bütün kayıtlarını kaldırır, öbür platform ve öbür şube kalır; işlem geçmişine yazılır", async () => {
    await save("marina", "trendyol", { TRENDYOL_SUPPLIER_ID: M_SUPPLIER, TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET });
    await save("marina", "yemeksepeti", { YEMEKSEPETI_USERNAME: "uydurma-kullanici" });
    await save("tuzla", "trendyol", { TRENDYOL_API_KEY: T_API_KEY });
    const out = await remove("marina", "trendyol");
    assert.deepEqual(out.removed.sort(), ["TRENDYOL_API_KEY", "TRENDYOL_API_SECRET", "TRENDYOL_SUPPLIER_ID"]);
    assert.deepEqual((await rows()).map((r) => `${r.branchId}:${r.field}`).sort(), ["marina:YEMEKSEPETI_USERNAME", "tuzla:TRENDYOL_API_KEY"]);
    assert.match((await logs()).at(-1)?.detail ?? "", /Marina · Trendyol: bütün bilgiler silindi/);
    assert.deepEqual((await remove("marina", "trendyol")).removed, [], "ikinci silme bir şey yapmaz");
    await remove("marina", "yemeksepeti");
    assert.equal(await ps.paketServisDagitimi(db, "marina"), null, "değer kalmayınca kasaya bölüm gitmez");
  });

  test("uç: kasa yalnız kendi şubesinin değerlerini alır; Marina'nın kasası Tuzla'nınkini almaz; değer yoksa platform yok", async () => {
    // Değer yokken: yanıt bugünkü gibi, platform yok
    const empty = await ask(KEY_M, "marina");
    assert.equal(empty.status, 200);
    assert.equal(empty.body.ok, true);
    assert.ok(!("platform" in empty.body), "değer yokken platform gitmez");
    assert.equal(empty.cache, "no-store");

    await save("marina", "trendyol", { TRENDYOL_SUPPLIER_ID: M_SUPPLIER, TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET });
    await save("tuzla", "trendyol", { TRENDYOL_SUPPLIER_ID: T_SUPPLIER, TRENDYOL_API_KEY: T_API_KEY, TRENDYOL_API_SECRET: T_API_SECRET });
    await save("tuzla", "yemeksepeti", { YEMEKSEPETI_PASSWORD: YS_PASSWORD });

    const m = await ask(KEY_M, "marina");
    assert.equal(m.status, 200);
    assert.equal(m.cache, "no-store");
    assert.equal(m.body.platform?.sube, "marina");
    assert.match(m.body.platform?.surum ?? "", /^[0-9a-f]{16}$/);
    assert.deepEqual(m.body.platform?.anahtarlar, { TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET, TRENDYOL_SUPPLIER_ID: M_SUPPLIER });
    const mText = JSON.stringify(m.body);
    for (const v of [T_API_KEY, T_API_SECRET, T_SUPPLIER, YS_PASSWORD]) assert.ok(!mText.includes(v), "Marina'nın kasası Tuzla'nın değerini almaz");

    // Tuzla'nın kasası sorguda "marina" yazsa da kendi şubesininkini alır (şube imzadaki anahtardan)
    const t = await ask(KEY_T, "marina");
    assert.equal(t.body.platform?.sube, "tuzla");
    assert.deepEqual(t.body.platform?.anahtarlar, { TRENDYOL_API_KEY: T_API_KEY, TRENDYOL_API_SECRET: T_API_SECRET, TRENDYOL_SUPPLIER_ID: T_SUPPLIER, YEMEKSEPETI_PASSWORD: YS_PASSWORD });
    for (const v of [M_API_KEY, M_API_SECRET]) assert.ok(!JSON.stringify(t.body).includes(v), "Tuzla'nın kasası Marina'nınkini almaz");
    assert.notEqual(t.body.platform?.surum, m.body.platform?.surum);

    // Sürüm değerlerin özeti: değişmeyince aynı, değişince başka
    assert.equal((await ask(KEY_M, "marina")).body.platform?.surum, m.body.platform?.surum);
    await save("marina", "trendyol", { TRENDYOL_API_SECRET: "marina-yeni-uydurma-secret" });
    assert.notEqual((await ask(KEY_M, "marina")).body.platform?.surum, m.body.platform?.surum);

    // İmzasız ya da yanlış anahtarla: 401, platform yok
    for (const key of [null, "baska-bir-uydurma-anahtar-0123456789-abcdefghij"]) {
      const bad = await ask(key, "marina");
      assert.equal(bad.status, 401);
      assert.ok(!("platform" in bad.body));
      assert.equal(bad.cache, "no-store");
    }
  });
});
