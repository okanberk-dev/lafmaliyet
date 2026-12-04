// P5 siteyle şube üyeliği (tasarım docs/planlar/kasa-menu-panelden.md §8.1; sitenin docs/PANEL-MENU.md › Kalemin
// şubeleri) gerçek Postgres'te ve sitenin sahte uçlarıyla: laffogato.net'e hiç gidilmez, imzalı GET /api/panel/menu,
// POST /api/panel/menu ({id, branch, listed}) ve POST /api/panel/menu/items (branches) bellekteki bir siteye yönlenir.
//
// - Marina'ya özel yeni ürün sitede `branches: ["marina"]` ile açılır: sitede yalnız Marina listeler (web ve şubesiz
//   uygulama Tuzla'nın listesidir), panelde ürün bağlı, kalemin Marina satırı açık, Tuzla satırı yok; Tuzla seçiminde
//   gövde bugünkü gibi `branches`'sız.
// - `otherBranchesClosed: false`: aynı requestId'yle yeniden denenir; düzelmezse fazla şubeye `listed: false`; o da
//   olmazsa panelde ürün açılmaz (yarım kayıt yok) ve Tekrar dene aynı isteği gönderir.
// - Ürün kartı "Müşteri menüsünde de göster" (Marina): siteye `{id, branch: "marina", listed, actor, expect}`; site
//   kabul edince panelin satırı ve yalnız Marina'nın kasaya giden işareti; Tuzla satarken eklenen Marina'nın bugünkü
//   fiyatı Sabitleme'nin yolundan kendi satırı olur (P5-Ş1-b); kapatınca `listed: false`. 409 `stale`, ağ hatası, 500
//   ve zaman aşımında panelde hiçbir şey değişmez. Tuzla (ana şube) reddedilir. Yönetici değilse düşer.
// - Eski site (bayrak yok): bugünkü davranış (seçenek Marina için kapalı, bağlı kalem iki site şubesinde, yazım reddedilir).
// - Tek şubeli bağlı kalemde şube fiyatı yazılmaz (fiyat tabanda).
//
// SUBE_UYELIGI_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen
// kullanıcı): test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: SUBE_UYELIGI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/sube-uyeligi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SUBE_UYELIGI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sube_uyeligi_${process.pid}`;
const SECRET = "sube-uyeligi-test-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";
const BRANCHES = ["tuzla", "marina"] as const;
const CATEGORIES = [{ key: "espresso", label: "Espresso bazlı" }];

/** Sitenin bellekteki kalemi: menü bayrağı, şube şube listeli ve Tükendi */
interface FakeItem {
  id: string;
  name: string;
  priceMinor: number;
  priceMinorL: number;
  onMenu: boolean;
  /** Şubenin satırı listesiz mi (yoksa listeli) */
  notListed: Set<string>;
  soldOut: Set<string>;
  updatedAt: string;
}

describe("Siteyle şube üyeliği (P5): sahte siteyle", { skip: !SERVER_URL && "SUBE_UYELIGI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/site-menu");
  let branchActions: typeof import("../src/server/actions/sale-item-branches");
  let priceActions: typeof import("../src/server/actions/prices");
  let UserError: typeof import("../src/server/user-error").UserError;
  let category = 0;
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Deneme Yönetici", role: "admin" as "admin" | "staff" };

  const site = new Map<string, FakeItem>();
  const byRequest = new Map<string, string>();
  let seq = 900;
  /** P5 bayrakları (writes.listed, writes.createBranches) ve kalemde listed / branches; false: eski site */
  let p5 = true;
  /** Kalem açmada ana şubenin satırı: yazılır, ilk açılışta yazılamaz (tekrarda yazılır) ya da hiç yazılamaz */
  let homeRow: "ok" | "fails-once" | "fails" = "ok";
  /** `listed` yazımının davranışı */
  let listedMode: "ok" | "500" | "timeout" | "network" = "ok";
  const posts: { path: string; body: Record<string, unknown>; signed: boolean }[] = [];
  /** Eylemlerin refresh() çağrıları (kart yeniden çizilir) */
  let refreshes = 0;

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const timeout = () => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  };
  const listedAt = (i: FakeItem, b: string) => !i.notListed.has(b);
  /** Kalemin bir şubenin okumasındaki hâli (sitenin toPanelMenuItem'ı) */
  const view = (i: FakeItem, branch = "tuzla") => ({
    id: i.id,
    name: i.name,
    categoryKey: "espresso",
    categoryLabel: "Espresso bazlı",
    priceMinor: i.priceMinor,
    priceMinorL: i.priceMinorL,
    isActive: i.onMenu && listedAt(i, branch) && !i.soldOut.has(branch),
    onMenu: i.onMenu,
    sortOrder: 1,
    updatedAt: i.updatedAt,
    taxRatePct: 10,
    image: null,
    desc: null,
    allergens: [],
    tags: [],
    ...(p5 ? { listed: listedAt(i, branch), branches: BRANCHES.filter((b) => listedAt(i, b)) } : {}),
    // Tuzla dışındaki şubenin görünümü (withBranchPrice): bu sahte site şube satırı tutmaz, şube tabanla satar
    ...(branch !== "tuzla" ? { basePriceMinor: i.priceMinor, basePriceMinorL: i.priceMinorL > 0 ? i.priceMinorL : 0, priceFrom: null } : {}),
  });
  const fake = (id: string, name: string, o: Partial<FakeItem> = {}): FakeItem => ({
    id,
    name,
    priceMinor: 18_500,
    priceMinorL: 0,
    onMenu: true,
    notListed: new Set(),
    soldOut: new Set(),
    updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    ...o,
  });

  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const signed = verifySignature(SECRET, { method, url, body, timestamp: headers[TIMESTAMP_HEADER] ?? null, signature: headers[SIGNATURE_HEADER] ?? null });
    if (!signed) return json(401, { error: "unauthorized" });
    if (url.pathname === "/api/panel/menu" && method === "GET") {
      return json(200, {
        version: 1,
        now: new Date().toISOString(),
        items: [...site.values()].map((i) => view(i)),
        homeBranch: "tuzla",
        categories: CATEGORIES,
        branchPrices: [],
        writes: { expect: true, branchPrice: true, create: true, name: true, ...(p5 ? { listed: true, createBranches: true } : {}) },
      });
    }
    const b = JSON.parse(body || "{}") as Record<string, unknown>;
    if (url.pathname === "/api/panel/menu" && method === "POST") {
      posts.push({ path: url.pathname, body: b, signed });
      const i = site.get(String(b.id));
      // Şube fiyatı (P10: Marina'ya özel kalemde Marina'nın kendi satırı): yanıt kalemin o şubedeki satırları
      if (b.branchPrice !== undefined && i) {
        const bp = b.branchPrice as { priceMinor: number | null; priceMinorL: number; effectiveFrom: string };
        const row = { id: i.id, branch: String(b.branch), priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL, effectiveFrom: new Date(bp.effectiveFrom).toISOString(), createdAt: new Date().toISOString() };
        return json(200, { branchPrices: [row] });
      }
      if (b.listed !== undefined) {
        if (!p5) return json(400, { error: "invalid", field: "body" });
        if (listedMode === "500") return json(500, { error: "unavailable" });
        if (listedMode === "timeout") timeout();
        if (listedMode === "network") throw new TypeError("fetch failed");
        const branch = String(b.branch ?? "");
        if (!BRANCHES.includes(branch as (typeof BRANCHES)[number])) return json(400, { error: "invalid", field: "branch" });
        if (!i) return json(404, { error: "not_found" });
        const current = listedAt(i, branch);
        if (current === b.listed) return json(200, { item: view(i, branch) });
        const expect = (b.expect as { listed?: boolean } | undefined)?.listed;
        if (expect !== undefined && expect !== current) return json(409, { error: "stale", item: view(i, branch) });
        if (b.listed) i.notListed.delete(branch);
        else i.notListed.add(branch);
        return json(200, { item: view(i, branch) });
      }
      if (!i) return json(404, { error: "not_found" });
      if (b.isActive === true && !i.onMenu) {
        // Şubesiz "menüye geri koy": listesiz ana şube satırına dokunulmaz
        i.onMenu = true;
        i.updatedAt = new Date().toISOString();
        return json(200, { item: view(i) });
      }
      if (typeof b.isActive === "boolean") {
        if (!listedAt(i, "tuzla")) return b.isActive ? json(409, { error: "not_listed", item: view(i) }) : json(200, { item: view(i) });
        if (b.isActive) i.soldOut.delete("tuzla");
        else i.soldOut.add("tuzla");
      }
      if (typeof b.priceMinor === "number") i.priceMinor = b.priceMinor;
      i.updatedAt = new Date().toISOString();
      return json(200, { item: view(i) });
    }
    if (url.pathname === "/api/panel/menu/items" && method === "POST") {
      posts.push({ path: url.pathname, body: b, signed });
      if (b.branches !== undefined && !p5) return json(400, { error: "invalid", field: "branches" });
      const wanted = Array.isArray(b.branches) ? (b.branches as string[]) : ["tuzla"];
      const known = byRequest.get(String(b.requestId));
      if (known) {
        // Tekrar: ilk açılışın yazamadığı listesiz satırı şimdi yazar (fillNotListed); taslak taslak kalır
        const i = site.get(known)!;
        if (!wanted.includes("tuzla") && homeRow !== "fails") i.notListed.add("tuzla");
        return json(200, { item: view(i), created: false });
      }
      const id = `mnu-0${++seq}`;
      const i = fake(id, String(b.name), { priceMinor: Number(b.priceMinor), priceMinorL: Number(b.priceMinorL), onMenu: false, updatedAt: new Date().toISOString() });
      site.set(id, i);
      byRequest.set(String(b.requestId), id);
      let closed = true;
      for (const branch of BRANCHES) {
        if (wanted.includes(branch)) continue;
        if (branch === "tuzla" && homeRow !== "ok") {
          closed = false;
          continue;
        }
        i.notListed.add(branch);
      }
      // Ana şubede listesiz olacak kalem önce taslak, Tuzla'nın satırı yazılınca menüye konur
      if (b.onMenu !== false && (wanted.includes("tuzla") || i.notListed.has("tuzla"))) i.onMenu = true;
      if (homeRow === "fails-once") homeRow = "ok";
      return json(201, { item: view(i), created: true, otherBranchesClosed: closed });
    }
    return json(404, { error: "not_found" });
  }

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "sube-uyeligi-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: SECRET,
      LAFFOGATO_URL: SITE,
    });
    globalThis.fetch = fakeSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => void refreshes++, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    UserError = (await import("../src/server/user-error")).UserError;
    const [a] = await db.insert(s.users).values({ email: "yonetici@ornek.test", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    const requireAdmin = async () => {
      if (me.role !== "admin") throw new UserError("Bu işlem yalnız yöneticinin");
      return me;
    };
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin });
    actions = await import("../src/server/actions/site-menu");
    branchActions = await import("../src/server/actions/sale-item-branches");
    priceActions = await import("../src/server/actions/prices");
    // İki site şubesi (adlar uydurma: metinler panelin listesinden okur)
    await db
      .insert(s.branches)
      .values([
        { id: "tuzla", name: "Ana Köşk", kind: "fiziksel", posSource: "modpos", sortOrder: 1, features: ["karaoke", "site"] },
        { id: "marina", name: "Yan Şube", kind: "fiziksel", posSource: "asilpos", sortOrder: 2, features: ["site"] },
      ])
      .onConflictDoUpdate({ target: s.branches.id, set: { name: sql`excluded.name`, features: sql`excluded.features` } });
    const [c] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    category = c.id;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    p5 = true;
    homeRow = "ok";
    listedMode = "ok";
    me.role = "admin";
    const r = await actions.syncSiteMenuNow();
    assert.equal(r.ok, true, JSON.stringify(r));
    posts.length = 0;
  });

  const input = (o: Partial<Parameters<typeof actions.createProductOnSite>[0]> = {}): Parameters<typeof actions.createProductOnSite>[0] => ({
    requestId: crypto.randomUUID(),
    name: "Deneme",
    categoryId: category,
    size: "Tek",
    copyFromId: null,
    siteName: "Deneme",
    categoryKey: "espresso",
    priceMinor: 21_000,
    priceMinorL: 0,
    taxRatePct: null,
    onMenu: true,
    ...o,
  });
  const product = async (name: string) => {
    const [p] = await db
      .select({ id: s.products.id, siteMenuId: s.products.siteMenuId, saleItemId: s.products.saleItemId, showOnMenu: s.products.showOnMenu, active: s.products.active, price: s.products.price })
      .from(s.products)
      .where(eq(s.products.name, name));
    return p;
  };
  const memberRows = async (saleItemId: number) =>
    Object.fromEntries(
      (
        await db
          .select({ branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu })
          .from(s.saleItemBranches)
          .where(eq(s.saleItemBranches.saleItemId, saleItemId))
      ).map((r) => [r.branchId, r.onMenu && r.customerMenu]),
    );
  const marks = async () => {
    const rows = await db.select({ key: s.integrationState.key, value: s.integrationState.value }).from(s.integrationState).where(sql`${s.integrationState.key} like 'pos_menu:%'`);
    return Object.fromEntries(rows.map((r) => [r.key, (r.value as { n?: number }).n ?? 0]));
  };
  /** Sitede kalemi açıp panelde bağlı Tek ürün: listeli şubeleri verilir (yoksa her şube) */
  async function boundProduct(name: string, notListed: string[] = []): Promise<{ id: number; siteMenuId: string; saleItemId: number }> {
    const id = `mnu-0${++seq}`;
    site.set(id, fake(id, name, { notListed: new Set(notListed) }));
    const res = await actions.createProductsFromSite({ siteMenuId: id, name, categoryId: category, rows: [{ slot: "M", size: "Tek" }] });
    assert.equal(res.ok, true, JSON.stringify(res));
    const p = await product(name);
    assert.ok(p?.saleItemId, "ürünün satış kalemi var");
    posts.length = 0;
    return { id: p.id, siteMenuId: id, saleItemId: p.saleItemId! };
  }

  test("Marina'ya özel yeni ürün: gövdede branches ['marina']; sitede yalnız Marina listeler; panelde Marina satırı açık, Tuzla yok; ürün satışta", async () => {
    const req = input({ name: "Marina Tatlısı", siteName: "Marina Tatlısı", branches: ["marina"] });
    const res = await actions.createProductOnSite(req);
    assert.equal(res.ok, true, JSON.stringify(res));
    const r = res.ok ? res.data : null;
    assert.equal(r?.status, "created", JSON.stringify(r));
    if (r?.status !== "created") return;
    const create = posts.filter((p) => p.path === "/api/panel/menu/items");
    assert.equal(create.length, 1);
    assert.deepEqual(create[0].body.branches, ["marina"]);
    assert.equal(create[0].signed, true);
    const item = site.get(r.siteMenuId)!;
    assert.deepEqual(BRANCHES.filter((b) => listedAt(item, b)), ["marina"], "sitede yalnız Marina");
    assert.equal(view(item, "tuzla").isActive, false, "Tuzla'nın (web, şubesiz uygulama) okumasında yok");
    assert.equal(view(item, "marina").isActive, true, "Marina'nın uygulama ve masa QR okumasında var");
    const p = await product("Marina Tatlısı");
    assert.equal(p.siteMenuId, r.siteMenuId);
    assert.equal(p.price, 210, "fiyat tabanda (Marina'nın fiyatı)");
    assert.equal(p.showOnMenu, true, "ana şubede listesiz kalem Tükendi sayılmaz (menü bayrağı)");
    assert.deepEqual(await memberRows(p.saleItemId!), { marina: true });
    assert.deepEqual(r.face, { home: null, others: ["Yan Şube"] });
    // P10 fiyat bağı kuralı: tek şubeli kalemde de Marina'nın kendi fiyatı yazılır (Tuzla'ya eklemenin ön koşulu); yazım
    // Marina'nın satırına gider, taban (ürünün satış fiyatı) değişmez
    const price = await priceActions.setBranchPrice({ branch: "marina", siteMenuId: r.siteMenuId, effectiveFrom: new Date(Date.now() + 86_400_000).toISOString(), M: 230 });
    assert.equal(price.ok, true, JSON.stringify(price));
    const sent = posts.filter((x) => x.path === "/api/panel/menu" && x.body.branchPrice !== undefined);
    assert.deepEqual(sent.map((x) => [x.body.branch, (x.body.branchPrice as { priceMinor: number }).priceMinor]), [["marina", 23_000]]);
    assert.equal((await product("Marina Tatlısı")).price, 210, "taban değişmez");
    // Ürün kartında "QR menüde göster" kapatılamaz: Tuzla'nın satırıdır (Marina'nın Tükendi'si kasadan)
    const n = posts.length;
    const sold = await actions.syncSiteMenuNow();
    assert.equal(sold.ok, true);
    assert.equal((await product("Marina Tatlısı")).showOnMenu, true, "çekme ürünü Tükendi yapmaz");
    assert.equal(posts.length, n);
  });

  test("Tuzla seçimi: gövde bugünkü gibi branches'sız; Tuzla ve Marina birlikte: iki şube", async () => {
    const one = await actions.createProductOnSite(input({ name: "Köşk Kurabiyesi", siteName: "Köşk Kurabiyesi", branches: ["tuzla"] }));
    assert.equal(one.ok, true, JSON.stringify(one));
    const body = posts.find((p) => p.path === "/api/panel/menu/items")!.body;
    assert.equal("branches" in body, false, "bugünkü istek: branches yok");
    const p = await product("Köşk Kurabiyesi");
    assert.deepEqual(await memberRows(p.saleItemId!), { tuzla: true }, "sitenin dediği: yalnız Tuzla");
    posts.length = 0;
    const two = await actions.createProductOnSite(input({ name: "İki Şube Keki", siteName: "İki Şube Keki", branches: ["tuzla", "marina"] }));
    assert.equal(two.ok, true, JSON.stringify(two));
    assert.deepEqual(posts.find((x) => x.path === "/api/panel/menu/items")!.body.branches, ["tuzla", "marina"]);
    const q = await product("İki Şube Keki");
    assert.deepEqual(await memberRows(q.saleItemId!), { tuzla: true, marina: true });
  });

  test("otherBranchesClosed:false: aynı requestId'yle yeniden denenir, site Tuzla satırını yazar; taslak kalan kalem menüye konur", async () => {
    homeRow = "fails-once";
    const req = input({ name: "Gecikmeli Tatlı", siteName: "Gecikmeli Tatlı", branches: ["marina"] });
    const res = await actions.createProductOnSite(req);
    assert.equal(res.ok, true, JSON.stringify(res));
    const r = res.ok ? res.data : null;
    assert.equal(r?.status, "created", JSON.stringify(r));
    const creates = posts.filter((p) => p.path === "/api/panel/menu/items");
    assert.equal(creates.length, 2, "aynı requestId ile bir kez daha");
    assert.equal(creates[1].body.requestId, req.requestId);
    if (r?.status !== "created") return;
    const item = site.get(r.siteMenuId)!;
    assert.deepEqual(BRANCHES.filter((b) => listedAt(item, b)), ["marina"]);
    assert.equal(item.onMenu, true, "şubesiz menüye geri koy: kalem menüde");
    const reopen = posts.find((p) => p.path === "/api/panel/menu" && p.body.isActive === true);
    assert.ok(reopen, "menüye koyma isteği");
    assert.equal("branch" in reopen!.body, false, "şubesiz: listesiz Tuzla satırını açmaz");
    assert.equal(view(item, "tuzla").isActive, false, "web ve şubesiz uygulamada görünmez");
  });

  test("fazla şube kapatılamazsa: panelde ürün açılmaz (yarım kayıt yok), Tekrar dene aynı istekle tamamlar", async () => {
    homeRow = "fails";
    listedMode = "500";
    const req = input({ name: "İnatçı Tatlı", siteName: "İnatçı Tatlı", branches: ["marina"] });
    const res = await actions.createProductOnSite(req);
    assert.equal(res.ok, true, JSON.stringify(res));
    const r = res.ok ? res.data : null;
    assert.equal(r?.status, "retry", JSON.stringify(r));
    assert.match(r && r.status === "retry" ? r.message : "", /Ana Köşk menüsünden çıkarılamadı/);
    assert.equal(await product("İnatçı Tatlı"), undefined, "panelde ürün yok");
    const close = posts.find((p) => p.path === "/api/panel/menu" && p.body.listed === false);
    assert.deepEqual(close?.body, { id: close?.body.id, branch: "tuzla", listed: false, actor: "Deneme Yönetici", expect: { listed: true } });
    // Site düzelince Tekrar dene: aynı requestId, site Tuzla satırını yazar, ürün açılır ve bağlanır
    homeRow = "ok";
    listedMode = "ok";
    posts.length = 0;
    const again = await actions.createProductOnSite(req);
    assert.equal(again.ok, true, JSON.stringify(again));
    assert.equal(again.ok ? again.data.status : null, "created");
    const p = await product("İnatçı Tatlı");
    assert.ok(p?.siteMenuId, "bağlı açıldı");
    assert.deepEqual(await memberRows(p.saleItemId!), { marina: true });
  });

  test("ürün kartı: Tuzla ürününü Marina müşteri menüsüne ekle ve çıkar; yalnız Marina'nın işareti oynar", async () => {
    const b = await boundProduct("Köşk Latte", ["marina"]);
    assert.deepEqual(await memberRows(b.saleItemId), { tuzla: true }, "çekmeden sonra sitenin dediği");
    const before = await marks();
    const on = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: true });
    assert.equal(on.ok, true, JSON.stringify(on));
    assert.deepEqual(posts[0].body, { id: b.siteMenuId, branch: "marina", listed: true, actor: "Deneme Yönetici", expect: { listed: false } });
    assert.equal(posts[0].signed, true);
    // P5-Ş1-b: Tuzla satarken eklenen Marina'nın bugünkü fiyatı (taban) Sabitleme'nin yolundan kendi satırı olur
    assert.equal(posts.length, 2, JSON.stringify(posts));
    assert.deepEqual(
      { branch: posts[1].body.branch, actor: posts[1].body.actor, priceMinor: (posts[1].body.branchPrice as { priceMinor: number }).priceMinor },
      { branch: "marina", actor: "Deneme Yönetici (şubeye eklenirken)", priceMinor: 18_500 },
    );
    assert.deepEqual(on.ok ? on.data.pinned : null, { M: 185, L: 0 });
    assert.deepEqual(await memberRows(b.saleItemId), { tuzla: true, marina: true });
    const mid = await marks();
    assert.ok(mid["pos_menu:marina"] > (before["pos_menu:marina"] ?? 0), "Marina'nın işareti oynar (üyelik ve kendi fiyat satırı)");
    assert.equal(mid["pos_menu:tuzla"], before["pos_menu:tuzla"], "Tuzla'nın işareti oynamaz");
    assert.equal(listedAt(site.get(b.siteMenuId)!, "tuzla"), true, "Tuzla değişmez");
    const log = await db.select({ detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, "Ürün şubenin müşteri menüsüne eklendi"));
    assert.ok(log.some((l) => l.detail?.startsWith("Köşk Latte · Yan Şube")), "işlem geçmişi");
    // Kapat: listed false, satır kapalı (silinmez)
    posts.length = 0;
    const off = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: false });
    assert.equal(off.ok, true, JSON.stringify(off));
    assert.deepEqual(posts.map((p) => p.body), [{ id: b.siteMenuId, branch: "marina", listed: false, actor: "Deneme Yönetici", expect: { listed: true } }]);
    assert.equal(listedAt(site.get(b.siteMenuId)!, "marina"), false);
    assert.deepEqual(await memberRows(b.saleItemId), { tuzla: true, marina: false });
    // Zaten öyle: siteye istek gitmez
    posts.length = 0;
    const same = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: false });
    assert.equal(same.ok && same.data.changed, false);
    assert.equal(posts.length, 0);
  });

  test("ağ hatası, 500 ve zaman aşımı: panelde satır ve işaret değişmez; kopya sitede zaten öyleyse istek gitmez", async () => {
    const b = await boundProduct("Değişken Mocha", ["marina"]);
    const rowsBefore = await memberRows(b.saleItemId);
    const marksBefore = await marks();
    for (const mode of ["network", "500", "timeout"] as const) {
      listedMode = mode;
      const res = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: true });
      assert.equal(res.ok, false, mode);
      assert.match(res.ok ? "" : res.error, mode === "timeout" ? /8 saniyede yanıt vermedi/ : /Yan Şube müşteri menüsü değişmedi/, mode);
      assert.deepEqual(await memberRows(b.saleItemId), rowsBefore, mode);
      assert.deepEqual(await marks(), marksBefore, mode);
    }
    assert.equal(listedAt(site.get(b.siteMenuId)!, "marina"), false, "sitede de değişmedi");
    // Kopyaya göre zaten öyle: istek gitmez
    listedMode = "ok";
    posts.length = 0;
    const same = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: false });
    assert.equal(same.ok && same.data.changed, false);
    assert.equal(posts.length, 0);
  });

  test("409 stale: site yazmaz, panel kopyayı ve satırı sitenin dediğine çeker, hata söylenir", async () => {
    const b = await boundProduct("Çakışan Latte", ["marina"]);
    const it = site.get(b.siteMenuId)!;
    // Sitenin koşullu yazımı: arada başka bir yazım satırı değiştirdi (Marina'yı listeledi, Tuzla'dan çıkardı) → 409
    const realFetchSite = globalThis.fetch;
    globalThis.fetch = (async (i: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof i === "string" ? i : i instanceof URL ? i.href : i.url);
      if (url.pathname === "/api/panel/menu" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posts.push({ path: url.pathname, body, signed: true });
        // Arada başka yazım: site Marina'yı listeledi ve Tuzla'dan çıkardı
        it.notListed.delete("marina");
        it.notListed.add("tuzla");
        return json(409, { error: "stale", item: view(it, "marina") });
      }
      return realFetchSite(i, init);
    }) as typeof fetch;
    try {
      const marksBefore = await marks();
      const refreshed = refreshes;
      const res = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: true });
      assert.equal(res.ok, false);
      assert.match(res.ok ? "" : res.error, /Yan Şube menüsündeki yeri sitede bu arada değişti; güncel durum panele yüklendi/);
      assert.ok(refreshes > refreshed, "kart yenilenir: anahtar sitenin dediğini gösterir");
      assert.deepEqual(await memberRows(b.saleItemId), { tuzla: false, marina: true }, "sitenin dediği");
      const m = await marks();
      assert.ok((m["pos_menu:marina"] ?? 0) > (marksBefore["pos_menu:marina"] ?? 0), "değişen şubelerin işareti");
    } finally {
      globalThis.fetch = realFetchSite;
      it.notListed.delete("tuzla");
    }
  });

  test("409 not_listed: Marina'ya özel taslak kalem sitede bu arada menüye konmuşsa panel bağlantıyı kaldır demez, siteyi yeniden okur", async () => {
    const b = await boundProduct("Taslak Marina Keki", ["tuzla"]);
    const it = site.get(b.siteMenuId)!;
    // Sitede taslak (menüde değil), panelin kopyası bunu görür
    it.onMenu = false;
    assert.equal((await actions.syncSiteMenuNow()).ok, true);
    // Başka bir sekme kalemi sitede menüye koydu; panel henüz çekmedi
    it.onMenu = true;
    posts.length = 0;
    const { pushSaleChange } = await import("../src/server/site-menu/push");
    const { isStaleFailure } = await import("../src/lib/site-menu/push");
    const row = { id: b.id, name: "Taslak Marina Keki", size: "Tek", siteMenuId: b.siteMenuId, siteMenuSlot: "M" as const, price: 185, active: true, showOnMenu: false };
    const err = await pushSaleChange(me, row, { price: 185, active: true, showOnMenu: true }, "değişiklikler kaydedilmedi").then(
      () => null,
      (e: unknown) => e,
    );
    assert.ok(err instanceof UserError, String(err));
    assert.deepEqual(posts.map((p) => p.body), [{ id: b.siteMenuId, isActive: true, actor: "Deneme Yönetici", expect: { isActive: false } }], "taslağı menüye koyma isteği");
    assert.match(err.message, /ana şubenin \(web\) menüsünde değil/);
    assert.match(err.message, /Sitenin güncel durumu panele yüklendi/);
    assert.doesNotMatch(err.message, /Bağlantıyı kaldır|L fiyatı/);
    assert.ok(isStaleFailure(err), "eylem sayfayı yeniler");
    assert.equal(listedAt(it, "tuzla"), false, "Tuzla değişmez");
  });

  test("asistan: Marina'ya özel kalemde Tükendi yap / Satışa aç kartı açılmaz", async () => {
    await boundProduct("Asistan Marina Keki", ["tuzla"]);
    assert.equal((await actions.syncSiteMenuNow()).ok, true);
    const { PREVIEWS, NOT_LISTED_SOLD_OUT } = await import("../src/server/assistant-ops/preview");
    const ctx = { userId: me.id, scope: "all", branches: [], now: new Date() };
    for (const op of ["urun_tukendi_yap", "urun_satisa_ac"] as const) {
      await assert.rejects(PREVIEWS[op].preview({ urun: "Asistan Marina Keki" }, ctx), (e: Error) => e.message === NOT_LISTED_SOLD_OUT, op);
    }
    // Ana şubede listeli kalemde kart bugünkü gibi açılır
    await boundProduct("Asistan Köşk Keki");
    const plan = await PREVIEWS.urun_tukendi_yap.preview({ urun: "Asistan Köşk Keki" }, ctx);
    assert.match(plan.card.title, /Tükendi yapılacak/);
  });

  test("reddedilenler siteye gitmez: son şubeden (Tuzla) çıkarma, Marina'nın kendi fiyatı yokken Tuzla'dan çıkarma, bağsız ürün, yönetici olmayan", async () => {
    const b = await boundProduct("Ret Latte");
    // P10: son şubeden çıkarılmaz; iki şubeli kalem Marina'nın kendi fiyatı yokken Tuzla'dan çıkarılmaz (tests/urun-karti-menu-db.test.ts)
    const tuzlaOnly = await boundProduct("Ret Köşk Latte", ["marina"]);
    const home = await branchActions.setProductCustomerMenu({ productId: tuzlaOnly.id, branchId: "tuzla", listed: false });
    assert.equal(home.ok, false);
    assert.match(home.ok ? "" : home.error, /^Ürün başka şubede satılmıyor; tamamen kaldırmak için "Menüden kaldır"ı kullanın\.$/);
    const linked = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "tuzla", listed: false });
    assert.match(linked.ok ? "" : linked.error, /^Önce Yan Şube için kendi fiyatını girin \(Fiyatlar\), sonra Ana Köşk'dan kaldırın\.$/);
    const [unbound] = await db.insert(s.products).values({ categoryId: category, name: "Bağsız Çay", size: "Tek", price: 50, sortOrder: 9 }).returning({ id: s.products.id });
    const ub = await branchActions.setProductCustomerMenu({ productId: unbound.id, branchId: "marina", listed: true });
    assert.equal(ub.ok, false);
    assert.match(ub.ok ? "" : ub.error, /laffogato\.net menüsüne bağlı değil/);
    me.role = "staff";
    const staff = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: false });
    assert.equal(staff.ok, false);
    assert.equal(posts.length, 0, "hiçbirinde siteye istek yok");
  });

  test("eski site (bayrak yok): Marina seçimi reddedilir, bağlı kalem iki site şubesinde (bugünkü), müşteri menüsü yazımı reddedilir", async () => {
    p5 = false;
    await actions.syncSiteMenuNow();
    posts.length = 0;
    const res = await actions.createProductOnSite(input({ name: "Eski Site Tatlısı", siteName: "Eski Site Tatlısı", branches: ["marina"] }));
    assert.equal(res.ok, false);
    assert.match(res.ok ? "" : res.error, /şimdilik yalnız Ana Köşk için/);
    assert.equal(posts.length, 0, "siteye istek gitmez");
    const b = await boundProduct("Eski Site Latte", ["marina"]);
    assert.deepEqual(await memberRows(b.saleItemId), { tuzla: true, marina: true }, "bugünkü kural: site şubelerinin hepsi");
    const w = await branchActions.setProductCustomerMenu({ productId: b.id, branchId: "marina", listed: false });
    assert.equal(w.ok, false);
    assert.match(w.ok ? "" : w.error, /sitenin güncel olması gerekiyor/);
    assert.equal(posts.length, 0);
    // Yeniden P5 site: çekme satırları sitenin dediğine çeker; eski siteye dönüşte (alan yok) dokunulmaz
    p5 = true;
    await actions.syncSiteMenuNow();
    assert.deepEqual(await memberRows(b.saleItemId), { tuzla: true, marina: false });
    p5 = false;
    site.get(b.siteMenuId)!.notListed.delete("marina");
    await actions.syncSiteMenuNow();
    assert.deepEqual(await memberRows(b.saleItemId), { tuzla: true, marina: false }, "alan yokken satırlara dokunulmaz");
  });

  test("Sitede aç ve bağla: Marina'daki bağsız ürün sitede yalnız Marina'da açılır", async () => {
    const [p] = await db.insert(s.products).values({ categoryId: category, name: "Marina Böreği", size: "Tek", price: 95, sortOrder: 10 }).returning({ id: s.products.id });
    // Ürünün satış kalemi ve Marina üyeliği (Ürün kartı › Satıldığı şubeler)
    const { syncSaleItems } = await import("../src/server/menu/sale-items");
    await db.transaction((tx) => syncSaleItems(tx, [p.id]));
    const set = await branchActions.setProductBranch({ productId: p.id, branchId: "marina", onMenu: true });
    assert.equal(set.ok, true, JSON.stringify(set));
    posts.length = 0;
    const res = await actions.openExistingOnSite({
      requestId: crypto.randomUUID(),
      productId: p.id,
      siteName: "Marina Böreği",
      categoryKey: "espresso",
      priceMinor: 9_500,
      priceMinorL: 0,
      taxRatePct: null,
      onMenu: true,
    });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.ok ? res.data.status : null, "linked", JSON.stringify(res));
    assert.deepEqual(posts.find((x) => x.path === "/api/panel/menu/items")?.body.branches, ["marina"]);
    const [row] = await db.select({ saleItemId: s.products.saleItemId, siteMenuId: s.products.siteMenuId }).from(s.products).where(eq(s.products.id, p.id));
    assert.ok(row.siteMenuId, "bağlandı");
    assert.deepEqual(BRANCHES.filter((b) => listedAt(site.get(row.siteMenuId!)!, b)), ["marina"]);
    assert.deepEqual(await memberRows(row.saleItemId!), { marina: true });
    const [tuzlaRow] = await db
      .select({ onMenu: s.saleItemBranches.onMenu })
      .from(s.saleItemBranches)
      .where(and(eq(s.saleItemBranches.saleItemId, row.saleItemId!), eq(s.saleItemBranches.branchId, "tuzla")));
    assert.equal(tuzlaRow, undefined, "Tuzla'ya satır açılmaz");
  });
});
