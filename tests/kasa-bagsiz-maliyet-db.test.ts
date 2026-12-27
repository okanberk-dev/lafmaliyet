// Siteye bağlı olmayan ürünlerin maliyeti kasada (docs/ASILPOS.md › Ürün maliyetleri), gerçek Postgres'te, ucun kendisiyle
// (route.GET):
// - seviye söylemeyen kasaya (ve `v=1`, okunmayan `v`) yanıt bayt bayt bugünkü: yalnız bağlı ürünler, yeni sorgu yok;
// - `v=2`: bağlı satırlar aynen ve önce, ardından bağsız ürünler satış kaleminin kimliğiyle, kendi boyuyla; pasif ürün dahil,
//   kalemi siteye bağlı ya da kalemi olmayan ürün yok; `siteMenuId` anahtarı hiç yok;
// - yeni satırlar yalnız ana para birimindeki kafe şubesine gider: şilinle çalışan kafe ve mağaza bugünkü listeyi alır;
// - satırın kimliği menü ucunun `items[].id`'siyle aynı; tek satırı L olan ürün menüde tek fiyat, maliyette L;
// - seviye imzanın içinde; başka şube 409, imzasız 401.
//
// KASA_BAGSIZ_MALIYET_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda
// kendi geçici veritabanını (lm_kasa_bagsiz_<pid>) açar, sonunda siler.
// Çalıştırma: KASA_BAGSIZ_MALIYET_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/kasa-bagsiz-maliyet-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.KASA_BAGSIZ_MALIYET_TEST_DATABASE_URL;
const DB_NAME = `lm_kasa_bagsiz_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const ANAHTAR: Record<string, string> = {
  marina: "marina-kasasi-uydurma-anahtar-0123456789-abcdef",
  "yurtdisi-kafe": "yurtdisi-kafe-uydurma-anahtar-0123456789-abcdef",
  "yurtdisi-magaza": "yurtdisi-magaza-uydurma-anahtar-0123456789-abc",
  "yurtici-magaza": "yurtici-magaza-uydurma-anahtar-0123456789-abcd",
};
const URUNLER = "https://ladmin.ornek.invalid/api/panel/pos/urunler";
const MENU = "https://ladmin.ornek.invalid/api/panel/pos/menu";

/** Seviye 2'nin iki sorgusu: şubenin para birimi ile iş türü ve kalemi siteye bağlı olmayan ürünler */
const SUBE_KAPISI = /^select "currency", "business_type" from "branches"/;
const BAGSIZ_OKUMASI = /from "products" inner join "sale_items"/;

type Satir = { siteMenuId?: string; id?: string; slot: string; name: string; size: string; costMinor: number; active: boolean };

describe("kasanın maliyet ucu: siteye bağlı olmayan ürünler", { skip: !SERVER_URL && "KASA_BAGSIZ_MALIYET_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let gunlukluIstemci: postgres.Sql;
  let gunlukluDb: DB;
  const gunluk: string[] = [];
  let urunlerRoute: { GET: (r: NextRequest) => Promise<Response> };
  let menuRoute: { GET: (r: NextRequest) => Promise<Response> };
  const u = { latteM: 0, latteL: 0, soda: 0, ihlamurM: 0, ihlamurL: 0, yalnizL: 0, pasif: 0, kalemsiz: 0, kalemiBagli: 0 };
  let latteKalemi = 0;
  const globalDb = globalThis as unknown as { __lafDb?: DB };

  /** İmzalı GET (uçla); `sorgu` imzaya girer. `imzalanan`: imzanın hesaplandığı başka adres */
  const iste = async (route: { GET: (r: NextRequest) => Promise<Response> }, adres: string, sube: string, sorgu: Record<string, string>, o: { imzalanan?: string; imzasiz?: boolean } = {}) => {
    const url = new URL(adres);
    for (const [k, v] of Object.entries(sorgu)) url.searchParams.set(k, v);
    const headers: Record<string, string> = o.imzasiz ? {} : signedHeaders(ANAHTAR[sube], "GET", o.imzalanan ? new URL(o.imzalanan) : url, "", Date.now());
    const sakli = { info: console.info, warn: console.warn };
    console.info = () => {};
    console.warn = () => {};
    try {
      const res = await route.GET(new Request(url.href, { headers }) as unknown as NextRequest);
      return { status: res.status, cache: res.headers.get("cache-control"), text: await res.text() };
    } finally {
      Object.assign(console, sakli);
    }
  };
  const maliyet = async (sube: string, sorgu: Record<string, string> = {}) => {
    const r = await iste(urunlerRoute, URUNLER, sube, { sube, ...sorgu });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.cache, "no-store");
    const body = JSON.parse(r.text) as { version: number; now: string; items: Satir[] };
    assert.deepEqual(Object.keys(body), ["version", "now", "items"]);
    assert.equal(body.version, 1, "gövdenin sürümü seviyeyle değişmez");
    // Yanıtın saati dışındaki gövdesi, bayt bayt
    return { items: body.items, metin: r.text.replace(JSON.stringify(body.now), '"AN"') };
  };
  /** İş süresince uçlar günlüklü bağlantıyı kullanır (getDb() her istekte globali okur) */
  const sorgular = async (is: () => Promise<unknown>): Promise<string[]> => {
    const asil = globalDb.__lafDb;
    gunluk.length = 0;
    globalDb.__lafDb = gunlukluDb;
    try {
      await is();
      return [...gunluk];
    } finally {
      globalDb.__lafDb = asil;
    }
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "bagsiz-maliyet-testi-icin-en-az-otuz-iki-karakter" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const ek = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, openedOn: null };
    await db.insert(s.branches).values([
      { ...ek, id: "yurtdisi-kafe", name: "Yurt dışı kafe", sortOrder: 5, country: "KE", currency: "KES", locale: "en" },
      { ...ek, id: "yurtdisi-magaza", name: "Yurt dışı mağaza", sortOrder: 6, country: "KE", currency: "KES", locale: "en", businessType: "perakende", sector: "ev_yasam" },
      { ...ek, id: "yurtici-magaza", name: "Yurt içi mağaza", sortOrder: 7, businessType: "perakende", sector: "ev_yasam" },
    ]);
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, secret] of Object.entries(ANAHTAR)) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();

    const create = await import("../src/server/data/product-create");
    const sale = await import("../src/server/menu/sale-items");
    const [c] = await db.insert(s.categories).values({ name: "Örnek kategori", sortOrder: 5 }).returning({ id: s.categories.id });
    const ekle = (name: string, size: "M" | "L" | "Tek") =>
      db.transaction(async (tx) => (await create.insertProduct(tx, { name, size, categoryId: c.id, price: 100 }, { changedBy: "Deneme" })).id);
    const kalemOf = async (id: number) => (await db.select({ k: s.products.saleItemId }).from(s.products).where(eq(s.products.id, id)))[0].k!;
    u.latteM = await ekle("Örnek Latte", "M");
    u.latteL = await ekle("Örnek Latte", "L");
    for (const [id, slot] of [[u.latteM, "M"], [u.latteL, "L"]] as const)
      await db.transaction(async (tx) => {
        await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: slot }).where(eq(s.products.id, id));
        await sale.syncSaleItems(tx, [id]);
      });
    latteKalemi = await kalemOf(u.latteM);
    u.soda = await ekle("Vişneli Soda", "Tek");
    u.ihlamurM = await ekle("Buzlu Ihlamur", "M");
    u.ihlamurL = await ekle("Buzlu Ihlamur", "L");
    u.yalnizL = await ekle("Yalnız Büyük", "L");
    u.pasif = await ekle("Ev Kurabiyesi", "Tek");
    await db.update(s.products).set({ active: false }).where(eq(s.products.id, u.pasif));
    // Kasanın listesine girmeyenler: satış kalemi olmayan ürün ve kalemi siteye bağlı (kendi bağı boş) ürün
    u.kalemsiz = await ekle("Kalemsiz Ürün", "Tek");
    await db.update(s.products).set({ saleItemId: null }).where(eq(s.products.id, u.kalemsiz));
    u.kalemiBagli = await ekle("Kalemi Bağlı Ürün", "Tek");
    await db.update(s.products).set({ saleItemId: latteKalemi }).where(eq(s.products.id, u.kalemiBagli));
    // Reçeteler: 100 ₺ / 1000 gr malzemeden gramla
    const [malzeme] = await db.insert(s.ingredients).values({ name: "Örnek malzeme", category: "Örnek", unit: "gr", packagePrice: 100, packageSize: 1000 }).returning({ id: s.ingredients.id });
    for (const [productId, qty] of [[u.latteM, 200], [u.soda, 150], [u.ihlamurM, 80], [u.ihlamurL, 110], [u.yalnizL, 60]] as const)
      await db.insert(s.recipeItems).values({ productId, ingredientId: malzeme.id, qty });

    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, sorgu) => void gunluk.push(sorgu) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
    urunlerRoute = await import("../src/app/api/panel/pos/urunler/route");
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Ürün → maliyeti (kuruş), panelin modelinden (ürün kartındaki "Maliyet") */
  const modelden = async (): Promise<Map<number, number>> => {
    const { loadModel } = await import("../src/server/data/dataset");
    return new Map((await loadModel()).products.map((p) => [p.product.id, Math.round(p.cost * 100)]));
  };
  /** Bugünkü liste, elle yazılmış metin: alanlar ve sıra kurulu kasaların okuduğu */
  const bugunkuMetin = async () => {
    const m = await modelden();
    assert.ok(m.get(u.latteM)! >= 2000, "200 gr malzeme en az 20 ₺");
    const satir = (slot: "L" | "M", id: number) => `{"siteMenuId":"mnu-0001","slot":"${slot}","name":"Örnek Latte","size":"${slot}","costMinor":${m.get(id)},"active":true,"id":"${latteKalemi}"}`;
    return `{"version":1,"now":"AN","items":[${satir("L", u.latteL)},${satir("M", u.latteM)}]}`;
  };

  test("eski kasa: seviye yok, 1 ya da okunmuyor: yanıt bayt bayt bugünkü, yeni sorgu yok; bağsız ürünün adı bile gitmez", async () => {
    const beklenen = await bugunkuMetin();
    for (const v of [undefined, "1", "0", "", "abc", "2.0", "-1", "1000"]) {
      const r = await maliyet("marina", v === undefined ? {} : { v });
      assert.equal(r.metin, beklenen, `v=${v}`);
    }
    // Şubesini söylemeyen (daha da eski) kasa
    assert.equal((await iste(urunlerRoute, URUNLER, "marina", {})).text.replace(/"now":"[^"]+"/, '"now":"AN"'), beklenen);
    // Sorgu günlüğü (ilk istek günlüklü bağlantının kendi açılış sorgularını da taşır, sayılmaz)
    await sorgular(() => maliyet("marina"));
    const eski = new Set(await sorgular(() => maliyet("marina")));
    assert.ok(eski.size > 0, "sorgu günlüğü boş: günlüklü bağlantı kullanılmadı");
    assert.deepEqual([...eski].filter((q) => BAGSIZ_OKUMASI.test(q) || SUBE_KAPISI.test(q)), [], "şubenin para birimi ve bağsız ürünler sorulmaz");
  });

  test("seviye 2: bağlı satırlar aynen ve önce, ardından bağsız ürünler; kalem kimliği, kendi boyu, maliyet modelden", async () => {
    const m = await modelden();
    const eski = await maliyet("marina");
    const r = await maliyet("marina", { v: "2" });
    assert.ok(r.metin.startsWith(eski.metin.slice(0, -2)), "bağlı satırlar bayt bayt aynı ve önce");
    const kalem = new Map((await db.select({ id: s.products.id, k: s.products.saleItemId }).from(s.products)).map((x) => [x.id, String(x.k)]));
    const yeni = r.items.slice(eski.items.length);
    assert.deepEqual(yeni, [
      { id: kalem.get(u.soda), slot: "M", name: "Vişneli Soda", size: "Tek", costMinor: m.get(u.soda), active: true },
      { id: kalem.get(u.ihlamurM), slot: "L", name: "Buzlu Ihlamur", size: "L", costMinor: m.get(u.ihlamurL), active: true },
      { id: kalem.get(u.ihlamurM), slot: "M", name: "Buzlu Ihlamur", size: "M", costMinor: m.get(u.ihlamurM), active: true },
      { id: kalem.get(u.yalnizL), slot: "L", name: "Yalnız Büyük", size: "L", costMinor: m.get(u.yalnizL), active: true },
      { id: kalem.get(u.pasif), slot: "M", name: "Ev Kurabiyesi", size: "Tek", costMinor: 0, active: false },
    ]);
    for (const i of yeni) assert.deepEqual(Object.keys(i), ["id", "slot", "name", "size", "costMinor", "active"], "siteMenuId anahtarı hiç yok");
    assert.ok(yeni.slice(0, 4).every((i) => i.costMinor > 0), "reçetesi olanın maliyeti dolu");
    assert.doesNotMatch(r.metin, /Kalemsiz Ürün|Kalemi Bağlı Ürün/);
    assert.doesNotMatch(r.metin, /price|fiyat|margin|marj|profit|recipe|Örnek malzeme|marina/i);
    // Bilinmeyen daha yüksek seviye 2 gibi yanıtlanır
    assert.equal((await maliyet("marina", { v: "7" })).metin, r.metin);
  });

  test("satırın kimliği menü ucunun kalem kimliği; tek satırı L olan ürün menüde tek fiyat (M yuvası), maliyette kendi boyu L", async () => {
    const menu = await import("../src/server/asilpos/menu");
    const kalemler = [...new Set((await db.select({ k: s.products.saleItemId }).from(s.products)).flatMap((x) => (x.k && x.k !== latteKalemi ? [x.k] : [])))];
    await db.insert(s.saleItemBranches).values(kalemler.map((saleItemId, i) => ({ saleItemId, branchId: "marina", onMenu: true, customerMenu: false, sortOrder: i }))).onConflictDoNothing();
    await db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", "panel", "test"));
    const r = await iste(menuRoute, MENU, "marina", { sube: "marina" });
    assert.equal(r.status, 200, r.text);
    const items = (JSON.parse(r.text) as { items: { id: string; name: string; siteMenuId: string | null; priceMinor: number; priceMinorL: number }[] }).items;
    const yeni = (await maliyet("marina", { v: "2" })).items.filter((i) => !("siteMenuId" in i));
    for (const ad of ["Vişneli Soda", "Buzlu Ihlamur", "Yalnız Büyük"]) {
      const kalem = items.find((i) => i.name === ad && i.siteMenuId === null);
      assert.ok(kalem, `${ad} kasanın menüsünde`);
      const satirlar = yeni.filter((i) => i.name === ad);
      assert.ok(satirlar.length > 0, `${ad} maliyet listesinde`);
      assert.deepEqual([...new Set(satirlar.map((i) => i.id))], [kalem.id], ad);
    }
    const tek = items.find((i) => i.name === "Yalnız Büyük")!;
    assert.deepEqual([tek.priceMinor, tek.priceMinorL], [10_000, 0]);
    assert.deepEqual(yeni.filter((i) => i.name === "Yalnız Büyük").map((i) => i.slot), ["L"]);
  });

  test("yeni satırlar yalnız ana para birimindeki kafeye: şilinle çalışan kafe ve iki mağaza seviye 2'de de bugünkü listeyi alır", async () => {
    const beklenen = await bugunkuMetin();
    for (const sube of ["yurtdisi-kafe", "yurtdisi-magaza", "yurtici-magaza"]) {
      assert.equal((await maliyet(sube)).metin, beklenen, sube);
      assert.equal((await maliyet(sube, { v: "2" })).metin, beklenen, `${sube} v=2`);
    }
  });

  test("seviye 2 yalnız iki okuma ekler: şubenin para birimi ile iş türü ve bağsız ürünler; şube tutmazsa ürünler hiç sorulmaz", async () => {
    await sorgular(() => maliyet("marina"));
    const eski = new Set(await sorgular(() => maliyet("marina")));
    const eklenen = [...new Set(await sorgular(() => maliyet("marina", { v: "2" })))].filter((q) => !eski.has(q));
    assert.deepEqual([eklenen.length, eklenen.filter((q) => SUBE_KAPISI.test(q)).length, eklenen.filter((q) => BAGSIZ_OKUMASI.test(q)).length], [2, 1, 1], eklenen.join("\n"));
    const yabanci = await sorgular(() => maliyet("yurtdisi-kafe", { v: "2" }));
    assert.deepEqual([yabanci.filter((q) => SUBE_KAPISI.test(q)).length, yabanci.filter((q) => BAGSIZ_OKUMASI.test(q)).length], [1, 0]);
  });

  test("seviye imzanın içinde; denetim sırası aynı: imzasız 401, başka şube 409, ikisinde de liste okunmaz", async () => {
    // İmzalandıktan sonra sorguya eklenen seviye geçmez
    const eklenen = await iste(urunlerRoute, URUNLER, "marina", { sube: "marina", v: "2" }, { imzalanan: `${URUNLER}?sube=marina` });
    assert.deepEqual([eklenen.status, eklenen.text], [401, '{"error":"unauthorized"}']);
    assert.equal((await iste(urunlerRoute, URUNLER, "marina", { sube: "marina", v: "2" }, { imzasiz: true })).status, 401);
    let baska = { status: 0, text: "" };
    const okuma = await sorgular(async () => {
      baska = await iste(urunlerRoute, URUNLER, "marina", { sube: "tuzla", v: "2" });
    });
    assert.deepEqual([baska.status, baska.text], [409, '{"error":"wrong_branch","sube":"tuzla","expected":"marina"}']);
    assert.deepEqual(okuma.filter((q) => /"products"|"sale_items"/.test(q) || SUBE_KAPISI.test(q)), []);
  });
});
