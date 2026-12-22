// Kasanın bağlantı yanıtındaki şube özellikleri (Ş-E6 panel payı; docs/ASILPOS.md › Şube özellikleri), gerçek Postgres'te,
// ucun kendisiyle (GET /api/panel/pos/baglanti):
// - garson açık şube → ozellikler.garson true; kapalı (features dizisinde yok) → false;
// - site bağı olmayan şubede de alan var;
// - alan yalnız eklenir: ok, surum, baglanti aynı; surum özeti (yalnız baglanti değerlerinden) garson açılıp kapanınca değişmez;
//   günlük satırı eski kalıpta;
// - imzadaki anahtarın şubesi esas: sorgudaki `sube` ne derse desin başka şubenin özelliği sızmaz;
// - mağaza ve yurt dışı şubesi Uzaktan'a kendi anahtarıyla bağlanır (tanımlı değilse çift yok); kasası ortak değerlerin uyum
//   raporuna yazılmaz; Tuzla ve Marina'nın yanıtı aynı (docs/ASILPOS.md › Şubenin Uzaktan anahtarı).
// (Özelliği null satır ve şube yok durumu saf testte: tests/asilpos-baglanti-ozellikler.test.ts; sütun NOT NULL.)
//
// KASA_BAGLANTI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_kasa_baglanti_<pid>)
// açar, sonunda siler.
// Çalıştırma: KASA_BAGLANTI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/kasa-baglanti-ozellikler-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { TEL_UZAK_ADRES_ENV } from "../src/lib/asilpos/eski-adlar";
import { ASILPOS_GROUP, BRANCH_IDENTITY_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.KASA_BAGLANTI_TEST_DATABASE_URL;
const DB_NAME = `lm_kasa_baglanti_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const KEY_M = "marina-kasasi-uydurma-anahtar-0123456789-abcdef";
const KEY_T = "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh";
const KEY_K = "kadikoy-kasasi-uydurma-anahtar-0123456789-abcde";
const KEY_N = "nairobi-kasasi-uydurma-anahtar-0123456789-abcde";
const BAGLANTI = "https://ladmin.ornek.invalid/api/panel/pos/baglanti";
const ENV = { ASILPOS_CLOUD_URL: "https://uzaktan.ornek.invalid", ASILPOS_CLOUD_SECRET: "c".repeat(40), ASILPOS_SITE_URL: "https://site.ornek.invalid", ASILPOS_SITE_SECRET: "s".repeat(40) };
/** Üç şubenin başlangıç özellikleri (Tuzla ve Marina: garson açık, site bağlı; Kadıköy: yalnız yemek kartı) */
const BASLANGIC: Record<string, string[]> = {
  tuzla: ["karaoke", "siparis", "garson", "yemek_karti", "site"],
  marina: ["siparis", "garson", "yemek_karti", "site"],
  kadikoy: ["yemek_karti"],
};

type Body = Record<string, unknown> & { ozellikler?: { garson: boolean }; baglanti?: Record<string, unknown>; kimlik?: Record<string, string> };

describe("kasa bağlantı yanıtı: şube özellikleri, veritabanında", { skip: !SERVER_URL && "KASA_BAGLANTI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let route: typeof import("../src/app/api/panel/pos/baglanti/route");
  const afters: (() => unknown)[] = [];
  const infos: string[] = [];

  const ask = async (key: string | null, query: Record<string, string> = {}) => {
    const u = new URL(BAGLANTI);
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    const headers: Record<string, string> = key ? signedHeaders(key, "GET", u, "", Date.now()) : {};
    const saved = { info: console.info, warn: console.warn, error: console.error };
    console.info = (...a: unknown[]) => void infos.push(a.map(String).join(" "));
    console.warn = () => {};
    let res: Response;
    try {
      res = await route.GET(new Request(u.href, { headers }) as unknown as NextRequest);
    } finally {
      Object.assign(console, saved);
    }
    const text = await res.text();
    for (const fn of afters.splice(0)) await fn();
    return { status: res.status, cache: res.headers.get("cache-control"), text, body: (text ? JSON.parse(text) : null) as Body | null };
  };
  const setFeatures = (id: string, features: string[]) => db.update(s.branches).set({ features }).where(eq(s.branches.id, id));

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasa-baglanti-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ...ENV });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    // Site bağı olmayan üçüncü şube (satılan şube örneği): kasası AsilPOS
    await db.insert(s.branches).values({ id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 4, features: ["yemek_karti"] }).onConflictDoNothing();
    route = await import("../src/app/api/panel/pos/baglanti/route");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of [["marina", KEY_M], ["tuzla", KEY_T], ["kadikoy", KEY_K]] as const) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    for (const [id, features] of Object.entries(BASLANGIC)) await setFeatures(id, features);
    afters.length = 0;
    infos.length = 0;
  });

  test("garson açık şube true, garson kapalı şube false (features dizisinde yok)", async () => {
    const m = await ask(KEY_M, { sube: "marina" });
    assert.equal(m.status, 200);
    assert.equal(m.cache, "no-store");
    assert.deepEqual(m.body!.ozellikler, { garson: true });
    assert.deepEqual((await ask(KEY_T, { sube: "tuzla" })).body!.ozellikler, { garson: true });
    await setFeatures("marina", ["siparis", "yemek_karti", "site"]);
    assert.deepEqual((await ask(KEY_M, { sube: "marina" })).body!.ozellikler, { garson: false });
    // Öbür şube etkilenmez
    assert.deepEqual((await ask(KEY_T, { sube: "tuzla" })).body!.ozellikler, { garson: true });
    await setFeatures("marina", []);
    assert.deepEqual((await ask(KEY_M, { sube: "marina" })).body!.ozellikler, { garson: false }, "boş dizi: kapalı");
  });

  test("sitesiz şubede de alan var (kapalı → false, açık → true); site çifti yine yok", async () => {
    const kapali = await ask(KEY_K, { sube: "kadikoy" });
    assert.equal(kapali.status, 200);
    assert.deepEqual(kapali.body!.ozellikler, { garson: false });
    assert.ok(!("LAFFOGATO_URL" in kapali.body!.baglanti!), "site bağı olmayan şubede site çifti yok");
    await setFeatures("kadikoy", ["yemek_karti", "garson"]);
    const acik = await ask(KEY_K, { sube: "kadikoy" });
    assert.deepEqual(acik.body!.ozellikler, { garson: true });
    assert.deepEqual(acik.body!.baglanti, kapali.body!.baglanti);
  });

  test("alan yalnız eklenir: ok, surum, baglanti aynı; surum özeti garson açılıp kapanınca değişmez; günlük satırı eski kalıpta", async () => {
    const { dagitilanBaglantilar } = await import("../src/lib/asilpos/baglanti-dagitim");
    for (const [key, id, site] of [[KEY_M, "marina", true], [KEY_K, "kadikoy", false]] as const) {
      const beklenen = dagitilanBaglantilar(process.env, { site });
      assert.equal(beklenen.surum, createHash("sha256").update(JSON.stringify(beklenen.baglanti)).digest("hex").slice(0, 16));
      const sonuc: Body[] = [];
      for (const garson of [true, false, true]) {
        await setFeatures(id, [...BASLANGIC[id].filter((f) => f !== "garson"), ...(garson ? ["garson"] : [])]);
        infos.length = 0;
        const r = await ask(key, { sube: id, uygulanan: beklenen.surum });
        assert.equal(r.status, 200, id);
        assert.deepEqual([r.body!.ok, r.body!.surum, r.body!.baglanti], [true, beklenen.surum, beklenen.baglanti], `${id}: eski alanlar ve özet aynı`);
        assert.deepEqual(r.body!.ozellikler, { garson }, id);
        assert.deepEqual(Object.keys(r.body!).sort(), ["baglanti", "menu", "ok", "ozellikler", "surum"], id);
        assert.deepEqual(Object.keys(r.body!.baglanti!).sort(), Object.keys(beklenen.baglanti).sort(), "ozellikler bağlantı değerlerine karışmaz");
        // Günlük: tek satır, eski kalıp, özellik bilgisi yok
        assert.equal(infos.length, 1);
        assert.match(infos[0], new RegExp(`^\\[asilpos baglanti\\] anahtar=${id} sube=${id} site=${site ? 1 : 0} uygulanan=${beklenen.surum} guncel=${beklenen.surum} psurum=- pdurum=-$`));
        sonuc.push(r.body!);
      }
      assert.equal(new Set(sonuc.map((b) => b.surum)).size, 1, `${id}: surum özeti değişmedi`);
      assert.equal(new Set(sonuc.map((b) => JSON.stringify(b.baglanti))).size, 1, `${id}: bağlantı değerleri değişmedi`);
    }
  });

  test("kimlik (TUT-1 PR-4): şube ayarından yalnız dolu alanlar; boşken alan yok; özet ve günlük değişmez; başka şubeye sızmaz", async () => {
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const yaz = (id: string, v: Record<string, string | null>) => db.transaction((tx) => putBranchSetting(tx, BRANCH_IDENTITY_GROUP, id, v, "test"));
    const { dagitilanBaglantilar } = await import("../src/lib/asilpos/baglanti-dagitim");
    const beklenen = dagitilanBaglantilar(process.env, { site: true });
    // Boşken alan gitmez (bugünkü yanıt)
    assert.equal((await ask(KEY_M, { sube: "marina" })).body!.kimlik, undefined, "boşken kimlik yok");
    await yaz("marina", { isletme: "L'Affogato", adres: "Marina adresi (uydurma)", telefon: null, fisUst: "Üst\nİkinci satır", fisAlt: "  " });
    infos.length = 0;
    const m = await ask(KEY_M, { sube: "marina", uygulanan: beklenen.surum });
    assert.equal(m.status, 200);
    assert.deepEqual(m.body!.kimlik, { isletme: "L'Affogato", adres: "Marina adresi (uydurma)", fisUst: "Üst\nİkinci satır" });
    assert.deepEqual([m.body!.ok, m.body!.surum, m.body!.baglanti], [true, beklenen.surum, beklenen.baglanti], "eski alanlar ve özet aynı");
    assert.deepEqual(Object.keys(m.body!).sort(), ["baglanti", "kimlik", "menu", "ok", "ozellikler", "surum"]);
    assert.equal(infos.length, 1);
    assert.doesNotMatch(infos[0], /kimlik|Marina adresi/);
    // Tuzla'nın kaydı yok: alan yok; sorgudaki sube Marina dese de Tuzla'nın anahtarı Marina'nın kimliğini almaz
    assert.equal((await ask(KEY_T, { sube: "marina" })).body!.kimlik, undefined);
    await yaz("tuzla", { isletme: "L'Affogato", adres: "Tuzla adresi (uydurma)", telefon: "0216 000 00 00", fisUst: null, fisAlt: null });
    const t = await ask(KEY_T, { sube: "tuzla" });
    assert.deepEqual(t.body!.kimlik, { isletme: "L'Affogato", adres: "Tuzla adresi (uydurma)", telefon: "0216 000 00 00" });
    assert.deepEqual((await ask(KEY_M, { sube: "tuzla" })).body!.kimlik!.adres, "Marina adresi (uydurma)");
    // Bütün alanlar boşaltılınca alan yine gitmez (kasa kendi ayarına döner)
    await yaz("marina", { isletme: null, adres: null, telefon: null, fisUst: null, fisAlt: null });
    await yaz("tuzla", { isletme: null, adres: null, telefon: null, fisUst: null, fisAlt: null });
    assert.equal((await ask(KEY_M, { sube: "marina" })).body!.kimlik, undefined);
    assert.equal((await ask(KEY_T, { sube: "tuzla" })).body!.kimlik, undefined);
  });

  test("anahtarın şubesi esas: sorgudaki sube başka şubenin özelliğini sızdırmaz", async () => {
    await setFeatures("marina", ["siparis", "yemek_karti", "site"]); // Marina: garson kapalı
    // Tuzla'nın anahtarı, sorguda Marina: Tuzla'nın değeri (true)
    assert.deepEqual((await ask(KEY_T, { sube: "marina" })).body!.ozellikler, { garson: true });
    // Marina'nın anahtarı, sorguda Tuzla: Marina'nın değeri (false)
    assert.deepEqual((await ask(KEY_M, { sube: "tuzla" })).body!.ozellikler, { garson: false });
    // Sorgudaki şube bilinmiyor ya da yok: yine anahtarın şubesi
    assert.deepEqual((await ask(KEY_M, { sube: "yok-boyle-sube" })).body!.ozellikler, { garson: false });
    assert.deepEqual((await ask(KEY_K)).body!.ozellikler, { garson: false });
    await setFeatures("kadikoy", ["garson"]);
    assert.deepEqual((await ask(KEY_K, { sube: "marina" })).body!.ozellikler, { garson: true });
  });

  test("mağaza ve yurt dışı şubesi kendi Uzaktan anahtarıyla, tanımlı değilse çiftsiz; Tuzla ve Marina'nın yanıtı aynı", async () => {
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", sortOrder: 5, features: [], country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" });
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { secret: KEY_N }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    const SUBE = "n".repeat(44);
    const uyum = async () => ((await db.select().from(s.integrationState).where(eq(s.integrationState.key, "asilpos-anahtar-uyumu")))[0]?.value ?? {}) as { kasalar?: Record<string, unknown> };
    const kafeler = async () => [(await ask(KEY_T, { sube: "tuzla" })).text, (await ask(KEY_M, { sube: "marina" })).text];
    const once = await kafeler();
    for (const t of once) assert.ok(t.includes(ENV.ASILPOS_CLOUD_SECRET), "kafe ortak anahtarla");
    try {
      // Şubenin anahtarı tanımlı değil: çift yok, özet boş (kasa hiçbir şey yazmaz)
      infos.length = 0;
      const r = await ask(KEY_N, { sube: "nairobi", uygulanan: "0123456789abcdef" });
      assert.equal(r.status, 200);
      assert.deepEqual([r.body!.ok, r.body!.surum, r.body!.baglanti], [true, "", {}]);
      assert.ok(!r.text.includes(ENV.ASILPOS_CLOUD_SECRET), "yalnız şubenin kendi değerleri");
      assert.match(infos[0], /^\[asilpos baglanti\] anahtar=nairobi sube=nairobi site=0 uygulanan=0123456789abcdef guncel=- /);
      assert.ok(!infos.join("\n").includes(ENV.ASILPOS_CLOUD_SECRET));
      // Kendi anahtarıyla bağlanan kasa ortak değerlerin uyum raporuna yazılmaz (kartta "gün kapanınca uygulayacak" denmez)
      assert.deepEqual(Object.keys((await uyum()).kasalar ?? {}).filter((k) => k === "nairobi"), []);
      // Sorguda başka şube yazsa da imzanın şubesi esas
      assert.deepEqual((await ask(KEY_N, { sube: "tuzla" })).body!.baglanti, {});

      process.env.ASILPOS_CLOUD_SECRET_NAIROBI = SUBE;
      const a = await ask(KEY_N, { sube: "nairobi" });
      assert.deepEqual(a.body!.baglanti, { ASILPOS_CLOUD_SUBE_SECRET: SUBE, [TEL_UZAK_ADRES_ENV]: ENV.ASILPOS_CLOUD_URL });
      assert.match(String(a.body!.surum), /^[0-9a-f]{16}$/);
      assert.ok(!a.text.includes(ENV.ASILPOS_CLOUD_SECRET));
      assert.deepEqual(await kafeler(), once, "Tuzla ve Marina'nın yanıtı bayt bayt aynı, Kenya'nın anahtarı onlara gitmez");

      // Geçersiz şube anahtarı (ortak anahtarla aynı) kullanılmaz
      process.env.ASILPOS_CLOUD_SECRET_NAIROBI = ENV.ASILPOS_CLOUD_SECRET;
      assert.deepEqual((await ask(KEY_N, { sube: "nairobi" })).body!.baglanti, {});
    } finally {
      delete process.env.ASILPOS_CLOUD_SECRET_NAIROBI;
    }
  });

  test("kendi anahtarıyla bağlanan açık şubeler: yalnız mağaza ve yurt dışı; kart onları ortak değerlerin uyumuna saymaz", async () => {
    const { kendiAnahtarliSubeler, loadAnahtarUyumuKarti } = await import("../src/server/asilpos/anahtar-uyumu");
    assert.deepEqual(await kendiAnahtarliSubeler(db), [{ id: "nairobi", name: "Nairobi" }]);
    const { dagitilanBaglantilar } = await import("../src/lib/asilpos/baglanti-dagitim");
    const guncel = dagitilanBaglantilar(process.env).surum;
    const at = new Date().toISOString();
    const value = { kasalar: { marina: { uygulanan: guncel, guncel, at }, nairobi: { uygulanan: "", guncel, at } } };
    await db.insert(s.integrationState).values({ key: "asilpos-anahtar-uyumu", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
    assert.deepEqual((await loadAnahtarUyumuKarti(db))!.kasalar, { uygulayan: ["marina"], bekleyen: [] });
  });

  test("imzasız ya da yanlış anahtarlı istek yine 401 (alan sızmaz)", async () => {
    const r = await ask(null, { sube: "marina" });
    assert.deepEqual([r.status, r.body], [401, { error: "unauthorized" }]);
    const y = await ask("hicbir-kasanin-olmayan-uydurma-anahtar-0123456789", { sube: "marina" });
    assert.deepEqual([y.status, y.body], [401, { error: "unauthorized" }]);
  });
});
