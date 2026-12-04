// Paket servis bağlantıları gerçek Postgres'te (docs/ASILPOS.md › Şube kurulumu › Paket servis bağlantıları):
// - yalnız yönetici yazar ve siler; yönetici olmayanın eylemi hiçbir satır yazmaz;
// - değer şifreli durur: tabloda, ekranın görünümünde, işlem geçmişinde ve hata iletisinde geçmez;
// - boş bırakılan alan değişmez; silme platformun bütün kayıtlarını kaldırır;
// - kasası AsilPOS olmayan şubeye yazılmaz;
// - GET /api/panel/pos/baglanti: kasa yalnız kendi şubesinin değerlerini alır (Marina'nın kasası Tuzla'nınkini almaz,
//   sorguda başka şube yazsa da); şubede değer yoksa `platform` gitmez; imzasız istek 401;
// - kendiliğinden etkinleşme: yanıtta `platform.otomatik` (varsayılan açık, yalnız yönetici değiştirir, özete girmez);
//   kasanın raporu (`psurum`, `pdurum`) yanıttan sonra yalnız imzadaki şubenin satırına yazılır, bozuk rapor isteği
//   düşürmez; kartta kasanın son raporu sade Türkçe görünür.
//
// PAKET_SERVIS_TEST_DATABASE_URL verilmezse atlanır (ör. postgres://localhost:5432/postgres). Test o sunucuda kendi
// geçici veritabanını (lm_paket_servis_<pid>) açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/laffogato_test npm run test:db -- tests/paket-servis-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { KASA_ALMADI_METNI, OTOMATIK_AC_BASLIGI } from "../src/lib/asilpos/paket-servis";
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
/** Yemeksepeti POS kimliği (sır değil; şubeler ayrımını sınamak için uydurma) */
const YS_REMOTE = "ASILPOS-UYDURMA-6B1E";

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
  const states = () => db.select().from(s.posPlatformState);
  const stateOf = async (branchId: string) => (await states()).find((r) => r.branchId === branchId) ?? null;
  /** Yanıttan sonraya bırakılan işler (`after`): uç döndükten sonra sırayla koşulur */
  const afters: (() => unknown)[] = [];
  /** Uçtaki günlük satırları (console.info) */
  const infoLines: string[] = [];
  /**
   * Kasanın imzalı sorusu (sorgu imzaya girer). `extra`: kasanın raporu (`psurum`, `pdurum`) ya da başka sorgu alanı.
   * Yanıt alındıktan sonra `after` işleri koşulur (gerçekte de yanıttan sonra)
   */
  const ask = async (key: string | null, sube: string, extra: Record<string, string> = {}) => {
    const u = new URL(URL_);
    u.searchParams.set("sube", sube);
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    const headers = key ? signedHeaders(key, "GET", u, "", Date.now()) : {};
    const info = console.info;
    console.info = (...a: unknown[]) => void infoLines.push(a.map(String).join(" "));
    let res: Response;
    try {
      res = await route.GET(new Request(u.href, { headers }) as unknown as NextRequest);
    } finally {
      console.info = info;
    }
    const body = (await res.json()) as Record<string, unknown> & { platform?: { sube: string; surum: string; anahtarlar: Record<string, string>; otomatik: boolean } };
    const pending = afters.splice(0);
    for (const fn of pending) await fn();
    return { status: res.status, cache: res.headers.get("cache-control"), body, afters: pending.length };
  };
  // Gizli değerler; Yemeksepeti POS kimliği sır değil (panelde görünür), burada yok
  const ALL_VALUES = [M_API_KEY, M_API_SECRET, T_API_KEY, T_API_SECRET];
  const TRENDYOL_M = { TRENDYOL_SUPPLIER_ID: M_SUPPLIER, TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET };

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
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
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
    await db.execute(sql`DELETE FROM pos_platform_state`);
    await db.execute(sql`DELETE FROM activity_log`);
    me = { ...me, role: "admin" };
    afters.length = 0;
    infoLines.length = 0;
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
    await assert.rejects(save("marina", "uber", { X: "uydurma" }), /Platform bulunamadı/);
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

  test("Yemeksepeti: POS kimliği üretilir ve görünür; varken yalnız yeniden üretmeyle değişir; kasaya gider; eski alanlar bütün silmede gider", async () => {
    const tx = <T>(fn: (t: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>) => db.transaction(fn);
    const ali = { id: me.id, name: "Ali" };
    const out = await tx((t) => ps.uretYemeksepetiKimligi(t, { branchId: "tuzla", kod: "a83x" }, ali));
    assert.match(out.remoteId, /^ASILPOS-TUZLA-[A-HJ-NP-Z2-9]{6}$/);
    const ys = (await ps.paketServisGorunumu("tuzla", db)).platforms.find((p) => p.id === "yemeksepeti")!;
    assert.deepEqual(ys.fields.map((f) => [f.key, f.state, f.value]), [["YEMEKSEPETI_REMOTE_ID", "saved", out.remoteId], ["YEMEKSEPETI_RESTORAN_KODU", "saved", "a83x"]]);
    assert.match((await logs()).at(-1)?.detail ?? "", /Tuzla · Yemeksepeti: POS kimliği, Yemeksepeti restoran kodu kaydedildi/);
    await assert.rejects(tx((t) => ps.uretYemeksepetiKimligi(t, { branchId: "tuzla" }, ali)), /zaten var/);
    // Paneldeki başka şubenin kimliği yeniden üretilmez (çakışmada yenisi)
    let n = 0;
    const m = await tx((t) => ps.uretYemeksepetiKimligi(t, { branchId: "marina" }, ali, new Date(), () => (n++ === 0 ? out.remoteId : "ASILPOS-MARINA-ZZZZZZ")));
    assert.equal(m.remoteId, "ASILPOS-MARINA-ZZZZZZ");
    const yeni = await tx((t) => ps.uretYemeksepetiKimligi(t, { branchId: "tuzla", yenile: true }, ali));
    assert.notEqual(yeni.remoteId, out.remoteId);
    const d = await ps.paketServisDagitimi(db, "tuzla");
    assert.deepEqual(d?.anahtarlar, { YEMEKSEPETI_REMOTE_ID: yeni.remoteId, YEMEKSEPETI_RESTORAN_KODU: "a83x" });
    // Merkeze taşınan eski alanın satırı (paket servis #209'dan kalmış olabilir): kasaya gitmez, bütün silmede gider
    const { seal } = await import("../src/server/secret-box");
    await db.insert(s.posPlatformKeys).values({ branchId: "tuzla", platform: "yemeksepeti", field: "YEMEKSEPETI_PASSWORD", sealed: seal("eski-parola-uydurma", "paket-servis"), updatedBy: "Ali", updatedAt: new Date() });
    assert.ok(!JSON.stringify(await ps.paketServisDagitimi(db, "tuzla")).includes("eski-parola"), "eski alan kasaya gitmez");
    const gone = await remove("tuzla", "yemeksepeti");
    assert.deepEqual(gone.removed.sort(), ["YEMEKSEPETI_PASSWORD", "YEMEKSEPETI_REMOTE_ID", "YEMEKSEPETI_RESTORAN_KODU"]);
  });

  test("silme platformun bütün kayıtlarını kaldırır, öbür platform ve öbür şube kalır; işlem geçmişine yazılır", async () => {
    await save("marina", "trendyol", { TRENDYOL_SUPPLIER_ID: M_SUPPLIER, TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET });
    await save("marina", "yemeksepeti", { YEMEKSEPETI_RESTORAN_KODU: "a83x" });
    await save("tuzla", "trendyol", { TRENDYOL_API_KEY: T_API_KEY });
    const out = await remove("marina", "trendyol");
    assert.deepEqual(out.removed.sort(), ["TRENDYOL_API_KEY", "TRENDYOL_API_SECRET", "TRENDYOL_SUPPLIER_ID"]);
    assert.deepEqual((await rows()).map((r) => `${r.branchId}:${r.field}`).sort(), ["marina:YEMEKSEPETI_RESTORAN_KODU", "tuzla:TRENDYOL_API_KEY"]);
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
    await save("tuzla", "yemeksepeti", { YEMEKSEPETI_REMOTE_ID: YS_REMOTE });

    const m = await ask(KEY_M, "marina");
    assert.equal(m.status, 200);
    assert.equal(m.cache, "no-store");
    assert.equal(m.body.platform?.sube, "marina");
    assert.match(m.body.platform?.surum ?? "", /^[0-9a-f]{16}$/);
    assert.deepEqual(m.body.platform?.anahtarlar, { TRENDYOL_API_KEY: M_API_KEY, TRENDYOL_API_SECRET: M_API_SECRET, TRENDYOL_SUPPLIER_ID: M_SUPPLIER });
    const mText = JSON.stringify(m.body);
    for (const v of [T_API_KEY, T_API_SECRET, T_SUPPLIER, YS_REMOTE]) assert.ok(!mText.includes(v), "Marina'nın kasası Tuzla'nın değerini almaz");

    // Tuzla'nın kasası sorguda "marina" yazsa da kendi şubesininkini alır (şube imzadaki anahtardan)
    const t = await ask(KEY_T, "marina");
    assert.equal(t.body.platform?.sube, "tuzla");
    assert.deepEqual(t.body.platform?.anahtarlar, { TRENDYOL_API_KEY: T_API_KEY, TRENDYOL_API_SECRET: T_API_SECRET, TRENDYOL_SUPPLIER_ID: T_SUPPLIER, YEMEKSEPETI_REMOTE_ID: YS_REMOTE });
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
  test("kendiliğinden aç: varsayılan açık, yanıtta `otomatik`; yalnız yönetici değiştirir; özet değişmez; işlem geçmişine yazılır", async () => {
    await save("marina", "trendyol", TRENDYOL_M);
    assert.equal((await logs()).length, 1);
    // Satır yokken de açık
    assert.equal(await stateOf("marina"), null);
    const first = await ask(KEY_M, "marina");
    assert.equal(first.body.platform?.otomatik, true);
    assert.deepEqual(Object.keys(first.body.platform ?? {}).sort(), ["anahtarlar", "otomatik", "sube", "surum"]);
    assert.equal((await ps.paketServisGorunumu("marina", db)).otomatik, true);

    // Yönetici olmayan değiştiremez
    me = { ...me, role: "staff" };
    const no = await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: false });
    assert.equal(no.ok, false);
    assert.equal(await stateOf("marina"), null);
    assert.equal((await ask(KEY_M, "marina")).body.platform?.otomatik, true);

    // Yönetici kapatır: kasaya false gider, özet (surum) aynı kalır, işlem geçmişine değersiz satır
    me = { ...me, role: "admin" };
    const off = await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: false });
    assert.ok(off.ok && off.data.changed && off.data.otomatik === false, "kapatıldı");
    const second = await ask(KEY_M, "marina");
    assert.equal(second.body.platform?.otomatik, false);
    assert.equal(second.body.platform?.surum, first.body.platform?.surum, "otomatik özete girmez");
    assert.deepEqual(second.body.platform?.anahtarlar, first.body.platform?.anahtarlar);
    assert.equal((await ps.paketServisGorunumu("marina", db)).otomatik, false);
    const log = await logs();
    assert.equal(log.length, 2);
    assert.equal(log.at(-1)?.branchId, "marina");
    assert.equal(log.at(-1)?.detail, `Marina · "${OTOMATIK_AC_BASLIGI}" kapatıldı (kasa en geç 10 dakikada alır)`);
    assert.equal(log.at(-1)?.userName, "Ali");

    // Aynı değer yeniden: hiçbir şey yazılmaz
    const same = await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: false });
    assert.ok(same.ok && !same.data.changed, "değişmedi");
    assert.equal((await logs()).length, 2);

    // Şube başına: Tuzla hâlâ açık
    await save("tuzla", "trendyol", { TRENDYOL_API_KEY: T_API_KEY });
    assert.equal((await ask(KEY_T, "tuzla")).body.platform?.otomatik, true);

    // Yeniden açılır
    const on = await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: true });
    assert.ok(on.ok && on.data.changed, "açıldı");
    assert.equal((await ask(KEY_M, "marina")).body.platform?.otomatik, true);
    assert.match((await logs()).at(-1)?.detail ?? "", /açıldı/);

    // Kasası AsilPOS olmayan şubede işaret de yazılmaz; bozuk girdi reddedilir
    await db.update(s.branches).set({ posSource: "modpos" }).where(eq(s.branches.id, "tuzla"));
    try {
      const r = await actions.savePaketServisOtomatik({ branchId: "tuzla", otomatik: false });
      assert.ok(!r.ok && /kasası AsilPOS değil/.test(r.error), "Eski kasalı şubede reddedilir");
    } finally {
      await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    }
    const bad = await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: "hayir" as unknown as boolean });
    assert.equal(bad.ok, false);
    assert.equal((await stateOf("marina"))?.autoEnable, true);
  });

  test("kasanın raporu: psurum ve pdurum yanıttan sonra şubenin satırına yazılır; kartta sade Türkçe görünür", async () => {
    await save("marina", "trendyol", TRENDYOL_M);
    await save("marina", "yemeksepeti", { YEMEKSEPETI_REMOTE_ID: YS_REMOTE });
    // İlk soru: kasa henüz değer almadı, rapor göndermez; satır yazılmaz, kart "henüz almadı" der
    const first = await ask(KEY_M, "marina");
    assert.equal(first.afters, 0, "rapor yokken yanıttan sonra iş yok");
    assert.equal(await stateOf("marina"), null);
    let view = await ps.paketServisGorunumu("marina", db);
    assert.deepEqual(view.platforms.map((p) => p.rapor), [
      { metin: KASA_ALMADI_METNI, ton: "gray" },
      { metin: KASA_ALMADI_METNI, ton: "gray" },
      null,
    ]);

    // Sonraki soru: kasa uyguladığı özeti ve platform başına durumu söyler
    const surum = first.body.platform!.surum;
    const before = Date.now();
    const second = await ask(KEY_M, "marina", { psurum: surum, pdurum: "trendyol:canli:ok,yemeksepeti:kapali:yetki" });
    assert.equal(second.status, 200);
    assert.equal(second.afters, 1, "rapor yanıttan sonra yazılır");
    const row = await stateOf("marina");
    assert.equal(row?.reportedSurum, surum);
    assert.deepEqual(row?.reportedStatus, { trendyol: { mod: "canli", sonuc: "ok" }, yemeksepeti: { mod: "kapali", sonuc: "yetki" } });
    assert.ok(row?.reportedAt && row.reportedAt.getTime() >= before - 1000 && row.reportedAt.getTime() <= Date.now() + 1000, "raporun zamanı");
    assert.equal(row?.autoEnable, true, "rapor işareti değiştirmez");
    view = await ps.paketServisGorunumu("marina", db);
    const [ty, ys] = view.platforms.map((p) => p.rapor);
    assert.match(ty?.metin ?? "", /^Kasa aldı · bağlantı kuruldu, platform açık \(\d{2}:\d{2}\)$/);
    assert.equal(ty?.ton, "green");
    // Yemeksepeti'nde bilgileri reddeden entegratörün merkezdeki bilgileridir (şubede kullanıcı adı ve parola yok)
    assert.match(ys?.metin ?? "", /^Kasa aldı · Delivery Hero entegratör bilgilerini kabul etmedi; AsilPOS Uzaktan'daki Yemeksepeti bilgileri kontrol edilmeli \(sistemi kuranın işi\) \(\d{2}:\d{2}\)$/);
    assert.equal(ys?.ton, "red");
    // Görünüm (karta giden veri) değer de özet de taşımaz
    const viewText = JSON.stringify(view);
    for (const v of [...ALL_VALUES, M_SUPPLIER, surum]) assert.ok(!viewText.includes(v), "görünümde değer ve özet yok");

    // Değer değişince panelin özeti değişir: kasanın eski raporu "henüz almadı" olur
    await save("marina", "trendyol", { TRENDYOL_API_SECRET: "marina-yeni-uydurma-secret" });
    view = await ps.paketServisGorunumu("marina", db);
    assert.deepEqual(view.platforms.map((p) => p.rapor?.metin), [KASA_ALMADI_METNI, KASA_ALMADI_METNI, undefined]);
    // Kasa eski özetle sormayı sürdürürse de öyle kalır; yenisini bildirince güncellenir
    await ask(KEY_M, "marina", { psurum: surum, pdurum: "trendyol:canli:ok" });
    assert.equal((await ps.paketServisGorunumu("marina", db)).platforms[0].rapor?.metin, KASA_ALMADI_METNI);
    const yeni = (await ask(KEY_M, "marina")).body.platform!.surum;
    assert.notEqual(yeni, surum);
    await ask(KEY_M, "marina", { psurum: yeni, pdurum: "trendyol:kapali:elle" });
    view = await ps.paketServisGorunumu("marina", db);
    assert.match(view.platforms[0].rapor?.metin ?? "", /^Kasa aldı · platform kasada elle kapatıldı; kendiliğinden yeniden açılmaz \(kasada açın\) \(/);
    // Kasa Yemeksepeti'ni bu kez listelemedi: son rapor odur (öncekinin üstüne yazılır)
    assert.match(view.platforms[1].rapor?.metin ?? "", /^Kasa aldı · bu platformun durumunu henüz bildirmedi \(/);
    assert.deepEqual((await stateOf("marina"))?.reportedStatus, { trendyol: { mod: "kapali", sonuc: "elle" } });

    // Bir platformun değerleri silinince o platformun satırı kalkar; hepsi silinince kasanın raporu da silinir
    await remove("marina", "yemeksepeti");
    view = await ps.paketServisGorunumu("marina", db);
    assert.equal(view.platforms[1].rapor, null, "değeri olmayan platformda rapor satırı yok");
    assert.ok((await stateOf("marina"))?.reportedAt, "öbür platformun değeri dururken rapor durur");
    await remove("marina", "trendyol");
    const cleared = await stateOf("marina");
    assert.deepEqual([cleared?.reportedSurum, cleared?.reportedStatus, cleared?.reportedAt], [null, null, null]);
    // Aynı değerler yeniden girilince özet aynı çıkar ama ekran kasa bildirmeden "aldı" demez
    await save("marina", "trendyol", { ...TRENDYOL_M, TRENDYOL_API_SECRET: "marina-yeni-uydurma-secret" });
    assert.equal((await ask(KEY_M, "marina")).body.platform?.surum, (await ps.paketServisDagitimi(db, "marina"))?.surum);
    assert.equal((await ps.paketServisGorunumu("marina", db)).platforms[0].rapor?.metin, KASA_ALMADI_METNI);
  });

  test("bozuk rapor: istek yine 200 döner, bozuk ya da bilinmeyen öğe yok sayılır; geçerli alan yoksa hiçbir şey yazılmaz", async () => {
    await save("marina", "trendyol", TRENDYOL_M);
    const surum = (await ask(KEY_M, "marina")).body.platform!.surum;
    const expected = (await ask(KEY_M, "marina")).body;
    // Hiç geçerli alan yok: yanıt aynı, satır yok, yanıttan sonra iş yok
    for (const extra of [
      { psurum: "bozuk", pdurum: "trendyol:acik:ok" },
      { psurum: surum.toUpperCase(), pdurum: "uber:canli:ok" },
      { psurum: `${surum}0`, pdurum: "trendyol:canli:401 Unauthorized" },
      { psurum: "", pdurum: "" },
      { pdurum: `trendyol:canli:ok,${"x".repeat(200)}` },
      { pdurum: "trendyol:canli:" + M_API_SECRET },
    ] as Record<string, string>[]) {
      const r = await ask(KEY_M, "marina", extra);
      assert.equal(r.status, 200, JSON.stringify(extra));
      assert.deepEqual(r.body, expected, "yanıt rapordan etkilenmez");
      assert.equal(r.afters, 0);
      assert.equal(await stateOf("marina"), null, `yazılmaz: ${JSON.stringify(Object.keys(extra))}`);
    }
    // Karışık: geçerli öğe yazılır, bozuk öğe ve bozuk özet atılır
    const mixed = await ask(KEY_M, "marina", { psurum: "bozuk-ozet", pdurum: "uber:canli:ok,trendyol:kapali:ag,yemeksepeti:kapali:" + YS_REMOTE });
    assert.equal(mixed.status, 200);
    const row = await stateOf("marina");
    assert.equal(row?.reportedSurum, null);
    assert.deepEqual(row?.reportedStatus, { trendyol: { mod: "kapali", sonuc: "ag" } });
    // Saklanan satırda ve günlükte değer yok (bozuk öğenin içindeki metin de yazılmadı)
    const stored = JSON.stringify(await states());
    for (const v of [...ALL_VALUES, "Unauthorized", "bozuk-ozet"]) assert.ok(!stored.includes(v), "satırda serbest metin yok");
    // Özet bozukken kart "aldı" demez (psurum panelin özetine eşit değil)
    assert.equal((await ps.paketServisGorunumu("marina", db)).platforms[0].rapor?.metin, KASA_ALMADI_METNI);
    // Yalnız geçerli özet: o da yazılır (durum boş)
    await ask(KEY_M, "marina", { psurum: surum });
    assert.deepEqual([(await stateOf("marina"))?.reportedSurum, (await stateOf("marina"))?.reportedStatus], [surum, {}]);
    // İmzasız ya da yanlış anahtarlı istek rapor yazamaz
    await db.execute(sql`DELETE FROM pos_platform_state`);
    for (const key of [null, "baska-bir-uydurma-anahtar-0123456789-abcdefghij"]) {
      const bad = await ask(key, "marina", { psurum: surum, pdurum: "trendyol:canli:ok" });
      assert.equal(bad.status, 401);
      assert.equal(bad.afters, 0);
    }
    assert.deepEqual(await states(), []);
  });

  test("başka şubenin raporu yazılamaz: rapor imzadaki kasa anahtarının şubesine yazılır, sorgudaki şubeye değil", async () => {
    await save("marina", "trendyol", TRENDYOL_M);
    await save("tuzla", "trendyol", { TRENDYOL_SUPPLIER_ID: T_SUPPLIER, TRENDYOL_API_KEY: T_API_KEY, TRENDYOL_API_SECRET: T_API_SECRET });
    const mSurum = (await ask(KEY_M, "marina")).body.platform!.surum;
    const tSurum = (await ask(KEY_T, "tuzla")).body.platform!.surum;
    await ask(KEY_M, "marina", { psurum: mSurum, pdurum: "trendyol:kapali:yetki" });
    // Tuzla'nın kasası sorguda "marina" yazıp Marina'nın özetiyle rapor verse de Marina'nın satırı değişmez
    const r = await ask(KEY_T, "marina", { psurum: mSurum, pdurum: "trendyol:canli:ok" });
    assert.equal(r.status, 200);
    assert.equal(r.body.platform?.sube, "tuzla");
    const m = await stateOf("marina");
    assert.equal(m?.reportedSurum, mSurum);
    assert.deepEqual(m?.reportedStatus, { trendyol: { mod: "kapali", sonuc: "yetki" } });
    const t = await stateOf("tuzla");
    assert.equal(t?.reportedSurum, mSurum, "Tuzla'nın satırına yazıldı");
    // Tuzla'nın kartı: bildirilen özet Tuzla'nın güncel özeti değil, "aldı" denmez; Marina'nınki olduğu gibi
    assert.equal((await ps.paketServisGorunumu("tuzla", db)).platforms[0].rapor?.metin, KASA_ALMADI_METNI);
    assert.match((await ps.paketServisGorunumu("marina", db)).platforms[0].rapor?.metin ?? "", /^Kasa aldı · platform bilgileri kabul etmedi/);
    await ask(KEY_T, "tuzla", { psurum: tSurum, pdurum: "trendyol:canli:ok" });
    assert.match((await ps.paketServisGorunumu("tuzla", db)).platforms[0].rapor?.metin ?? "", /^Kasa aldı · bağlantı kuruldu, platform açık/);
    assert.equal((await states()).length, 2);
  });

  test("rapor işarete, işaret rapora dokunmaz; rapor yazımı hata fırlatmaz", async () => {
    await save("marina", "trendyol", TRENDYOL_M);
    const surum = (await ask(KEY_M, "marina")).body.platform!.surum;
    await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: false });
    await ask(KEY_M, "marina", { psurum: surum, pdurum: "trendyol:kapali:ok" });
    let row = await stateOf("marina");
    assert.equal(row?.autoEnable, false, "rapor işareti açmaz");
    assert.equal(row?.reportedSurum, surum);
    // Bağlantı kuruldu ama işaret kapalı: kart nedenini söyler
    assert.match((await ps.paketServisGorunumu("marina", db)).platforms[0].rapor?.metin ?? "", /bağlantı kuruldu, platform kapalı: kendiliğinden açma kapalı; kasada Yönetim › Paket platformları'ndan açılır/);
    await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: true });
    row = await stateOf("marina");
    assert.equal(row?.autoEnable, true);
    assert.equal(row?.reportedSurum, surum, "işaret raporu silmez");
    assert.deepEqual(row?.reportedStatus, { trendyol: { mod: "kapali", sonuc: "ok" } });

    // Boş rapor yazılmaz; yazılamayan rapor (olmayan şube: yabancı anahtar) hata fırlatmaz, günlüğe yalnız ileti düşer
    assert.equal(await ps.notePaketServisRaporu(db, "marina", { psurum: null, durum: {} }), false);
    const errors: string[] = [];
    const err = console.error;
    console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
    try {
      assert.equal(await ps.notePaketServisRaporu(db, "yok-boyle-sube", { psurum: surum, durum: { trendyol: { mod: "canli", sonuc: "ok" } } }), false);
    } finally {
      console.error = err;
    }
    assert.equal(errors.length, 1);
    assert.equal(errors[0], "[asilpos paket servis] kasa raporu yazılamadı (yok-boyle-sube, trendyol:canli:ok): 23503");
    for (const v of [...ALL_VALUES, surum]) assert.ok(!errors[0].includes(v), "hata satırında değer ve özet yok");
    // Tanınmayan kod çağıran çözmeden gelse de yazılmaz
    await ps.notePaketServisRaporu(db, "marina", { psurum: surum, durum: { trendyol: { mod: "canli", sonuc: M_API_SECRET }, uber: { mod: "canli", sonuc: "ok" } } as never });
    assert.deepEqual((await stateOf("marina"))?.reportedStatus, {});
  });

  test("günlük satırı: değer ve özet yok; yalnız şube, güncel/eski ve sabit kodlar", async () => {
    await save("marina", "trendyol", TRENDYOL_M);
    const surum = (await ask(KEY_M, "marina")).body.platform!.surum;
    infoLines.length = 0;
    await ask(KEY_M, "marina", { psurum: surum, pdurum: "yemeksepeti:kapali:yetki,trendyol:canli:ok,trendyol:canli:" + M_API_SECRET });
    await ask(KEY_M, "marina", { psurum: "0123456789abcdef", pdurum: "bozuk" });
    await ask(KEY_M, "marina");
    assert.equal(infoLines.length, 3);
    assert.match(infoLines[0], /^\[asilpos baglanti\] anahtar=marina sube=marina site=[01] uygulanan=- guncel=\S+ psurum=guncel pdurum=trendyol:canli:ok,yemeksepeti:kapali:yetki$/);
    assert.match(infoLines[1], / psurum=eski pdurum=-$/);
    assert.match(infoLines[2], / psurum=- pdurum=-$/);
    const all = infoLines.join("\n");
    for (const v of [...ALL_VALUES, M_SUPPLIER, surum, "0123456789abcdef", "bozuk"]) assert.ok(!all.includes(v), "günlükte değer, özet ve ham sorgu metni yok");
  });

  test("eski kasa: rapor alanı göndermez, yanıtın öbür alanları aynı kalır; değer yokken platform ve otomatik gitmez", async () => {
    // Değer yok: yanıt 0103'ten önceki gibi (platform yok, dolayısıyla otomatik de yok); işaret kapalı olsa da
    await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: false });
    const empty = await ask(KEY_M, "marina", { uygulanan: "0123456789abcdef" });
    assert.equal(empty.status, 200);
    // `menu` (kasanın menü işareti ve kipi; tests/kasa-menu-ucu-db.test.ts) ve `ozellikler` (şube özellikleri; Ş-E6) yalnız eklemedir, platformdan bağımsız
    assert.deepEqual(Object.keys(empty.body).sort(), ["baglanti", "menu", "ok", "ozellikler", "surum"]);
    assert.equal(empty.afters, 0);
    assert.equal((await stateOf("marina"))?.reportedAt, null, "rapor alanı olmayan istek rapor yazmaz");
    // Değer varken: var olan alanlar aynı, yanına platform eklenir
    await save("marina", "trendyol", TRENDYOL_M);
    const full = await ask(KEY_M, "marina", { uygulanan: "0123456789abcdef" });
    assert.deepEqual(Object.keys(full.body).sort(), ["baglanti", "menu", "ok", "ozellikler", "platform", "surum"]);
    assert.deepEqual([full.body.ok, full.body.surum, full.body.baglanti], [empty.body.ok, empty.body.surum, empty.body.baglanti]);
    assert.equal(full.body.platform?.otomatik, false);
    assert.equal((await stateOf("marina"))?.reportedAt, null);
  });

  test("bağlantı özeti (`surum`) platform bölümünden bağımsız: canlı kasaların özeti değişmez", async () => {
    // Canlıdaki iki kasanın bağlantı özeti (29 Kasım 2026: 50a31bc12c8a6efc) yalnız ortamdaki Uzaktan ve site değerlerinden
    // hesaplanır. Uydurma değerlerle: platform bölümü, işaret ve kasanın raporu bu özete hiçbir durumda girmez
    const { dagitilanBaglantilar } = await import("../src/lib/asilpos/baglanti-dagitim");
    const env = { ASILPOS_CLOUD_URL: "https://uzaktan.ornek.invalid", ASILPOS_CLOUD_SECRET: "c".repeat(40), ASILPOS_SITE_URL: "https://site.ornek.invalid", ASILPOS_SITE_SECRET: "s".repeat(40) };
    const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    try {
      const beklenen = dagitilanBaglantilar(env, { site: true });
      assert.equal(beklenen.surum.length, 16);
      const once = await ask(KEY_M, "marina");
      assert.ok(!("platform" in once.body));
      assert.deepEqual([once.body.surum, once.body.baglanti], [beklenen.surum, beklenen.baglanti], "Marina'nın yanıtı ortamdaki değerlerin özeti");
      await save("marina", "trendyol", TRENDYOL_M);
      await save("marina", "yemeksepeti", { YEMEKSEPETI_REMOTE_ID: YS_REMOTE });
      const ile = await ask(KEY_M, "marina");
      const psurum = ile.body.platform!.surum;
      await ask(KEY_M, "marina", { uygulanan: beklenen.surum, psurum, pdurum: "trendyol:canli:ok" });
      await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: false });
      const kapali = await ask(KEY_M, "marina", { uygulanan: beklenen.surum, psurum });
      for (const r of [ile, kapali]) {
        assert.deepEqual([r.body.ok, r.body.surum, r.body.baglanti], [true, beklenen.surum, beklenen.baglanti], "özet ve bağlantı değerleri aynı");
        for (const k of Object.keys(r.body.platform!.anahtarlar)) assert.ok(!(k in (r.body.baglanti as Record<string, string>)), "platform değerleri bağlantı bölümüne girmez");
      }
      assert.equal(kapali.body.platform?.surum, psurum, "işaret platform özetine de girmez");
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  test("kartın görünümü: işaretin anahtarı, platform başına kasanın raporu; sayfada değer ve özet yok", async () => {
    const { PaketServisCard } = await import("../src/app/panel/subeler/[id]/paket-servis-card");
    const html = async () => renderToStaticMarkup(createElement(PaketServisCard, { view: await ps.paketServisGorunumu("marina", db) })).replace(/&#x27;/g, "'");
    await save("marina", "trendyol", TRENDYOL_M);
    const surum = (await ask(KEY_M, "marina")).body.platform!.surum;
    let page = await html();
    // Anahtar: adıyla, açık
    assert.ok(page.includes(OTOMATIK_AC_BASLIGI), "anahtarın başlığı");
    assert.match(page, /role="switch"[^>]*aria-checked="true"|aria-checked="true"[^>]*role="switch"/);
    assert.ok(page.includes("Açık platformu kapatmak her zaman kasada: Yönetim › Paket platformları."), "kapatma yolu yazılı");
    // Kasa henüz bildirmedi: Trendyol'da tek satır; değeri olmayan Yemeksepeti'nde satır yok
    assert.equal(page.split(KASA_ALMADI_METNI).length - 1, 1);
    assert.equal((page.match(/data-kasa-raporu="/g) ?? []).length, 1);
    assert.doesNotMatch(page, /Uber/);
    // Kasa bildirince: sade cümle ve tonu
    await save("marina", "yemeksepeti", { YEMEKSEPETI_REMOTE_ID: YS_REMOTE });
    const surum2 = (await ask(KEY_M, "marina")).body.platform!.surum;
    await ask(KEY_M, "marina", { psurum: surum2, pdurum: "trendyol:canli:ok,yemeksepeti:kapali:yetki" });
    await actions.savePaketServisOtomatik({ branchId: "marina", otomatik: false });
    page = await html();
    assert.match(page, /data-kasa-raporu="green"[\s\S]*?Kasa aldı · bağlantı kuruldu, platform açık \(\d{2}:\d{2}\)/);
    assert.match(page, /data-kasa-raporu="red"[\s\S]*?Kasa aldı · Delivery Hero entegratör bilgilerini kabul etmedi/);
    assert.match(page, /role="switch"[^>]*aria-checked="false"|aria-checked="false"[^>]*role="switch"/);
    // Karta giden hiçbir şey değer ya da değerlerin özeti değil
    for (const v of [...ALL_VALUES, M_SUPPLIER, surum, surum2]) assert.ok(!page.includes(v), "sayfada değer ve özet yok");
  });
});
