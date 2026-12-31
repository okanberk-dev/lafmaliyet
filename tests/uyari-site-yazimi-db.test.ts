// Önce siteye yazan eylem sonra panelde düşerse "Kaydedilmedi" demez (docs/UYARILAR.md; src/server/site-link.ts,
// src/server/db/yazim-izi.ts): laffogato.net'te fiyat değişmiştir, müşteri yenisini görür. Gerçek eylemler, gerçek Postgres
// ve sitenin sahte ucu (laffogato.net'e gidilmez): reçete kaydında seçilen kategori başka sekmede silinmiş, fiyat yazımında
// kilit çakışması, veritabanı sitenin yanıtından hemen sonra kapanmış. Siteye hiç gidilmeyen kayıt "Kaydedilmedi" demeyi
// sürdürür: bağlı olmayan ürün, bağlı ürünün siteyi ilgilendirmeyen değişikliği.
//
// UYARI_SITE_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Test kendi geçici veritabanını açar,
// migration'ları uygular, sonunda siler.
// Çalıştırma: UYARI_SITE_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/uyari-site-yazimi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { SiteBranchPrice, SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.UYARI_SITE_TEST_DATABASE_URL;
const DB_NAME = `laffogato_uyari_site_${process.pid}`;
const SITE = "http://site.test";
const KESIN = /Kaydedilmedi|hiçbir şey yazılmadı/;
const BELKI = /yapılmış olabilir/;

describe("Önce siteye yazan eylemin uyarısı: veritabanında, sahte siteyle", { skip: !SERVER_URL && "UYARI_SITE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let createDb: typeof import("../src/server/db").createDb;
  let urunler: typeof import("../src/server/actions/products");
  let fiyatlar: typeof import("../src/server/actions/prices");
  const realFetch = globalThis.fetch;
  const ortak = globalThis as unknown as { __lafDb?: import("../src/server/db").DB };
  const me = { id: 0, name: "Deneme Yönetici", role: "admin" as const };
  const ids = { kategori: 0, bagli: 0, bagsiz: 0 };

  const kalem: SiteMenuItem = {
    id: "mnu-0007",
    name: "Latte",
    categoryKey: "sicak",
    categoryLabel: "Sıcak kahveler",
    priceMinor: 20_000,
    priceMinorL: 0,
    isActive: true,
    sortOrder: 1,
    updatedAt: "2026-10-01T10:00:00.000Z",
    branches: ["tuzla", "marina"],
  };
  const planlar: SiteBranchPrice[] = [];
  let yazimlar = 0;
  /** Site yazımı kabul ettikten hemen sonra, yanıtı panele varmadan */
  let kabulden: (() => void | Promise<void>) | null = null;
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  async function sahteSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    if ((init?.method ?? "GET") === "GET")
      return json({ version: 1, now: new Date().toISOString(), branch: "tuzla", items: [kalem], writes: { expect: true, branch: true, branchPrice: true }, branchPrices: planlar });
    yazimlar++;
    const b = JSON.parse(String(init?.body)) as { id: string; priceMinor?: number; branch?: string; branchPrice?: { priceMinor: number | null; priceMinorL: number; effectiveFrom: string } };
    if (b.branchPrice) planlar.push({ id: b.id, branch: b.branch!, ...b.branchPrice, effectiveFrom: new Date(b.branchPrice.effectiveFrom).toISOString(), createdAt: new Date().toISOString() });
    else if (b.priceMinor !== undefined) kalem.priceMinor = b.priceMinor;
    kalem.updatedAt = new Date().toISOString();
    await kabulden?.();
    return json({ item: kalem, branchPrices: planlar });
  }

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "uyari-site-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: "uyari-site-test-anahtari-gercek-degil-0123456789",
      LAFFOGATO_URL: SITE,
    });
    globalThis.fetch = sahteSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub(require.resolve("../src/server/errors/action"), { reportActionError: () => {} });
    const vt = await import("../src/server/db");
    createDb = vt.createDb;
    db = vt.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [a] = await db.insert(s.users).values({ email: "yonetici@ornek.test", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me });
    urunler = await import("../src/server/actions/products");
    fiyatlar = await import("../src/server/actions/prices");
    const [c] = await db.insert(s.categories).values({ name: "Sıcak kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    ids.kategori = c.id;
    const acilan = await db
      .insert(s.products)
      .values([
        { categoryId: c.id, name: "Latte", size: "M", price: 200, sortOrder: 1, siteMenuId: kalem.id, siteMenuSlot: "M" },
        { categoryId: c.id, name: "Kurabiye", size: "Tek", price: 200, sortOrder: 2 },
      ])
      .returning({ id: s.products.id });
    [ids.bagli, ids.bagsiz] = acilan.map((x) => x.id);
    // Aynı satıra o anda başkası da yazıyormuş gibi: 299 lira yazılınca veritabanı kilit çakışması bildirir
    await db.execute(sql`create function uyari_kilit() returns trigger language plpgsql as $$ begin if new.price = 299 then raise exception 'deadlock detected' using errcode = '40P01'; end if; return new; end $$`);
    await db.execute(sql`create trigger uyari_kilit before update on products for each row execute function uyari_kilit()`);
    // Kart yazılırken bağlantı tam kayıt onaylanırken kopmuş gibi: sonucu bilinmez
    await db.execute(sql`create function uyari_kopma() returns trigger language plpgsql as $$ begin raise exception 'connection failure' using errcode = '08006'; end $$`);
    await db.execute(sql`create constraint trigger uyari_kopma after update on products deferrable initially deferred for each row when (new.name = 'Latte Kopan') execute function uyari_kopma()`);
    const { syncSiteMenu } = await import("../src/server/site-menu/sync");
    assert.equal((await syncSiteMenu("manual")).status, "ok");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    yazimlar = 0;
    kabulden = null;
  });

  /** Düşen eylemin iletisi; hatanın kendisi günlüğe yazılır, testin çıktısına değil */
  async function iletisi(is: () => Promise<{ ok: boolean; error?: string }>): Promise<string> {
    const { error } = console;
    console.error = () => {};
    try {
      const r = await is();
      assert.equal(r.ok, false);
      return r.error!;
    } finally {
      console.error = error;
      ortak.__lafDb = db;
    }
  }
  /** Bundan sonra açılan her bağlantı boşuna: veritabanının adresinde yanıt veren yok */
  const veritabaniKapanir = () => {
    ortak.__lafDb = createDb("postgres://yok:yok@127.0.0.1:9/yok", 1);
  };
  const paneldeki = async (id: number) => (await db.select({ f: s.products.price }).from(s.products).where(eq(s.products.id, id)))[0].f;
  /** Reçete kartının gönderdiği; kategori bu arada başka sekmede silinmiş */
  const kart = async (id: number, ad: string, boy: "M" | "Tek", fiyat: number) => {
    const [silinen] = await db.insert(s.categories).values({ name: `Silinecek ${id}-${fiyat}`, sortOrder: 9 }).returning({ id: s.categories.id });
    await db.delete(s.categories).where(eq(s.categories.id, silinen.id));
    return { productId: id, name: ad, size: boy, categoryId: silinen.id, price: fiyat, fireOverride: null, note: null, active: true, showOnMenu: true, items: [] };
  };

  test("reçete kaydı: fiyat sitede değişti, seçilen kategori silinmiş; fiyat panele de yazılır, uyarı neyin kaydedildiğini ve kodunu söyler", async () => {
    const girdi = await kart(ids.bagli, "Latte", "M", 245);
    const metin = await iletisi(() => urunler.saveRecipe(girdi));
    assert.equal(kalem.priceMinor, 24_500, "müşteri yeni fiyatı görüyor");
    assert.equal(await paneldeki(ids.bagli), 245);
    assert.equal(metin, "Yeni fiyat kaydedildi, öbür değişiklikler kaydedilmedi; sayfayı yenileyip yeniden deneyin (P-303)");
  });

  test("reçete kaydı: fiyat yazıldı, kartın kalanının sonucu bilinmiyor; 'kaydedilmedi' denmez, geçmişe de yazılmaz", async () => {
    const girdi = { ...(await kart(ids.bagli, "Latte Kopan", "M", 247)), categoryId: ids.kategori };
    const metin = await iletisi(() => urunler.saveRecipe(girdi));
    assert.equal(await paneldeki(ids.bagli), 247);
    assert.match(metin, /^Yeni fiyat kaydedildi; öbür değişiklikler de kaydedilmiş olabilir\. Sayfayı yenileyip bakın, sonra yeniden deneyin \(P-\d{3}(, kayıt \d+)?\)$/);
    const [son] = await db.select({ d: s.activityLog.detail }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1);
    assert.match(son.d!, /247.+öbür değişiklikleri kaydedilmemiş olabilir$/);
  });

  test("ürün fiyatı: site kabul etti, panelde kilit çakıştı", async () => {
    const metin = await iletisi(() => urunler.updateProductPrice(ids.bagli, 299));
    assert.equal(kalem.priceMinor, 29_900);
    assert.equal(await paneldeki(ids.bagli), 247);
    assert.match(metin, /\(P-304, kayıt \d+\)$/);
    assert.doesNotMatch(metin, KESIN);
    assert.match(metin, BELKI);
  });

  test("ürün fiyatı ve şube fiyatı: site kabul etti, veritabanı hemen ardından kapandı", async () => {
    kabulden = veritabaniKapanir;
    const urun = await iletisi(() => urunler.updateProductPrice(ids.bagli, 252));
    assert.equal(kalem.priceMinor, 25_200);
    const sube = await iletisi(() => fiyatlar.setBranchPrice({ branch: "marina", siteMenuId: kalem.id, effectiveFrom: new Date(Date.now() + 86_400_000).toISOString(), M: 260 }));
    assert.equal(planlar.length, 1, "şubenin fiyatı sitede yazılı");
    for (const metin of [urun, sube]) {
      assert.match(metin, /\(P-104\)$/);
      assert.doesNotMatch(metin, KESIN);
      assert.match(metin, BELKI);
    }
  });

  test("siteye hiç gidilmediyse 'Kaydedilmedi' kesindir: bağlı olmayan ürün, bağlı ürünün yalnız adı", async () => {
    const bagsiz = await kart(ids.bagsiz, "Kurabiye", "Tek", 210);
    assert.match(await iletisi(() => urunler.saveRecipe(bagsiz)), /^Kaydedilmedi: seçtiğiniz kayıtlardan biri.+\(P-303\)$/);
    const [{ f }] = await db.select({ f: s.products.price }).from(s.products).where(eq(s.products.id, ids.bagli));
    const yalnizAd = await kart(ids.bagli, "Latte Büyük", "M", f);
    assert.match(await iletisi(() => urunler.saveRecipe(yalnizAd)), /^Kaydedilmedi: seçtiğiniz kayıtlardan biri.+\(P-303\)$/);
    assert.match(await iletisi(() => urunler.updateProductPrice(ids.bagsiz, 299)), /hiçbir şey yazılmadı/);
    // Kural siteye gitmeden reddetti: iletinin kendi metni, kodsuz
    assert.doesNotMatch(await iletisi(() => urunler.updateProductPrice(ids.bagli, 0)), /\(P-/);
    assert.equal(yazimlar, 0);
  });
});
