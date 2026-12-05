// Bağlanan ürünün şube fiyatı (sahibin kalıcı kuralı: "Marina fiyatları şimdiki gibi kalsın"; docs/SUBE.md › Hangi şubede
// satılacak: şubeye eklerken fiyat › Bağlanırken) gerçek Postgres'te ve sitenin sahte uçlarıyla: laffogato.net'e hiç
// gidilmez, imzalı GET /api/panel/menu, POST /api/panel/menu ve POST /api/panel/menu/items bellekteki bir siteye yönlenir.
//
// Hata: bağsız ürünün ana şube dışındaki şubede (testte "marina", adı "Yan Şube") panelde kendi fiyatı varken ürün sitedeki
// kaleme bağlanınca o şube kendi fiyatını kaybedip tabana düşüyordu (bağlı kalemin şube fiyatı sitenin; panelin satırı
// okunmaz). Düzeltme bağlama çekirdeğinde (src/server/site-menu/link-prices.ts): bağlamadan önce şubenin bugünkü fiyatı
// sitede kendi satırı olur; yazılamazsa bağlanmaz, yazılan satır geri alınır. Üç yol: "Sitede aç ve bağla", "Siteye bağla"
// ve Öneriler. Tuzla (ana şube) ve Yan Şube ayrı ayrı doğrulanır; Tuzla'nın fiyatı hiçbir durumda değişmez.
//
// MARINA_BAGLA_TEST_DATABASE_URL verilmezse atlanır (CI'da npm run test:db verir). Bir Postgres sunucusunun adresi
// (veritabanı oluşturabilen kullanıcı): test kendi geçici veritabanını (lm_marina_bagla_<pid>) açar, migration'ları uygular,
// sonunda siler. Çalıştırma: MARINA_BAGLA_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/marina-bagla-fiyat-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MARINA_BAGLA_TEST_DATABASE_URL;
const DB_NAME = `lm_marina_bagla_${process.pid}`;
const SECRET = "marina-bagla-test-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";
const SITE_BRANCHES = ["tuzla", "marina"] as const;
const CATEGORIES = [{ key: "espresso", label: "Espresso bazlı" }];

interface FakeItem {
  id: string;
  name: string;
  priceMinor: number;
  /** İki boylu kalemin L'si (yoksa tek boy) */
  priceMinorL?: number;
  onMenu: boolean;
  notListed: Set<string>;
  updatedAt: string;
}

interface FakeRow {
  id: string;
  branch: string;
  priceMinor: number | null;
  priceMinorL: number;
  effectiveFrom: string;
  createdAt: string;
  actor: string;
}

describe("Bağlanan ürünün şube fiyatı: sahte siteyle", { skip: !SERVER_URL && "MARINA_BAGLA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let siteActions: typeof import("../src/server/actions/site-menu");
  let branchActions: typeof import("../src/server/actions/sale-item-branches");
  let productActions: typeof import("../src/server/actions/products");
  let saleItems: typeof import("../src/server/menu/sale-items");
  let UserError: typeof import("../src/server/user-error").UserError;
  let category = 0;
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Deneme Yönetici", role: "admin" as "admin" | "staff" };

  const site = new Map<string, FakeItem>();
  let seq = 700;
  /**
   * Şube fiyatı yazımının davranışı. `timeout-once`: ilk yazım sitede yapılır ama yanıt gelmez (zaman aşımı), sonrakiler
   * olağan; `500-after-first`: ilk yazım olur, sonrakiler 500 (geri alma yazılamaz)
   */
  let priceMode: "ok" | "500" | "network" | "refused" | "timeout-once" | "500-after-first" = "ok";
  /** Site okumada `writes.branchPrice` duyuruyor (false: eski site) */
  let priceWrites = true;
  /** Şube fiyatı yazımı sitede yapıldıktan hemen sonra bir kez çalışır (yarış: panelde bu arada bir şey değişir) */
  let afterPriceWrite: (() => Promise<void>) | null = null;
  const createdBy = new Map<string, string>();
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const branchPrices: FakeRow[] = [];
  let priceWritesSeen = 0;

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const listedAt = (i: FakeItem, b: string) => !i.notListed.has(b);
  const ruleAt = (id: string, branch: string, now: number) =>
    branchPrices
      .filter((r) => r.id === id && r.branch === branch && Date.parse(r.effectiveFrom) <= now)
      .sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))
      .at(-1) ?? null;
  /** Sitenin şubedeki fiyatı (priceAtBranch): Tuzla'da taban; öbür şubede kendi satırı, yoksa ya da "tabana dön"de taban */
  const sitePrice = (i: FakeItem, branch: string, now = Date.now()) => {
    const L = i.priceMinorL ?? 0;
    if (branch === "tuzla") return { priceMinor: i.priceMinor, priceMinorL: L, basePriceMinor: i.priceMinor, basePriceMinorL: L, priceFrom: null as string | null };
    const own = ruleAt(i.id, branch, now);
    if (own && own.priceMinor !== null) {
      return { priceMinor: own.priceMinor, priceMinorL: L > 0 ? (own.priceMinorL > 0 ? own.priceMinorL : L) : 0, basePriceMinor: i.priceMinor, basePriceMinorL: L, priceFrom: own.effectiveFrom };
    }
    return { priceMinor: i.priceMinor, priceMinorL: L, basePriceMinor: i.priceMinor, basePriceMinorL: L, priceFrom: null };
  };
  const view = (i: FakeItem, branch = "tuzla") => {
    const p = sitePrice(i, branch);
    return {
      id: i.id,
      name: i.name,
      categoryKey: "espresso",
      categoryLabel: "Espresso bazlı",
      priceMinor: p.priceMinor,
      priceMinorL: p.priceMinorL,
      ...(branch !== "tuzla" ? { basePriceMinor: p.basePriceMinor, basePriceMinorL: p.basePriceMinorL, priceFrom: p.priceFrom } : {}),
      isActive: i.onMenu && listedAt(i, branch),
      onMenu: i.onMenu,
      sortOrder: 1,
      updatedAt: i.updatedAt,
      listed: listedAt(i, branch),
      branches: SITE_BRANCHES.filter((b) => listedAt(i, b)),
      archived: false,
    };
  };
  /** Sitenin yanıtındaki satır ("Kim" sitede kalır, yanıta girmez) */
  const answerRow = (r: FakeRow) => ({ id: r.id, branch: r.branch, priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: r.effectiveFrom, createdAt: r.createdAt });
  const rowsAnswer = (id: string, branch: string) => branchPrices.filter((r) => r.id === id && r.branch === branch).map(answerRow);

  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (!verifySignature(SECRET, { method, url, body, timestamp: headers[TIMESTAMP_HEADER] ?? null, signature: headers[SIGNATURE_HEADER] ?? null })) {
      return json(401, { error: "unauthorized" });
    }
    if (url.pathname === "/api/panel/menu" && method === "GET") {
      return json(200, {
        version: 1,
        now: new Date().toISOString(),
        items: [...site.values()].map((i) => view(i)),
        homeBranch: "tuzla",
        categories: CATEGORIES,
        branchPrices: branchPrices.map(answerRow),
        writes: { expect: true, branchPrice: priceWrites, create: true, name: true, listed: true, createBranches: true, archive: true, category: true },
      });
    }
    const b = JSON.parse(body || "{}") as Record<string, unknown>;
    if (url.pathname === "/api/panel/menu" && method === "POST") {
      posts.push({ path: url.pathname, body: b });
      const i = site.get(String(b.id));
      if (!i) return json(404, { error: "not_found" });
      if (b.branchPrice !== undefined) {
        const n = ++priceWritesSeen;
        if (!priceWrites) return json(400, { error: "invalid", field: "body" });
        if (priceMode === "500" || (priceMode === "500-after-first" && n > 1)) return json(500, { error: "unavailable" });
        if (priceMode === "network") throw new TypeError("fetch failed");
        if (priceMode === "refused") return json(400, { error: "invalid", field: "branchPrice", message: "Bu şubenin fiyatı şimdi yazılamaz" });
        const branch = String(b.branch);
        if (!(SITE_BRANCHES as readonly string[]).includes(branch)) return json(400, { error: "invalid", field: "branch" });
        const bp = b.branchPrice as { priceMinor: number | null; priceMinorL: number; effectiveFrom: string };
        const effectiveFrom = new Date(bp.effectiveFrom).toISOString();
        const same = branchPrices.findIndex((r) => r.id === i.id && r.branch === branch && r.effectiveFrom === effectiveFrom);
        if (same >= 0) {
          const r = branchPrices[same];
          if (r.priceMinor !== bp.priceMinor || r.priceMinorL !== bp.priceMinorL) return json(409, { error: "stale", item: view(i, branch), branchPrices: rowsAnswer(i.id, branch) });
        } else {
          branchPrices.push({ id: i.id, branch, priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL, effectiveFrom, createdAt: new Date().toISOString(), actor: String(b.actor) });
        }
        const hook = afterPriceWrite;
        afterPriceWrite = null;
        if (hook) await hook();
        if (priceMode === "timeout-once" && n === 1) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        return json(200, { item: view(i, branch), branchPrices: rowsAnswer(i.id, branch) });
      }
      return json(400, { error: "invalid", field: "body" });
    }
    // Kalem açma ("Sitede aç ve bağla"): istenen şubelerde listeli, Tuzla'nın görünümüyle döner
    if (url.pathname === "/api/panel/menu/items" && method === "POST") {
      posts.push({ path: url.pathname, body: b });
      const known = createdBy.get(String(b.requestId));
      if (known) return json(200, { item: view(site.get(known)!), created: false });
      const id = `mnu-0${++seq}`;
      const wanted = Array.isArray(b.branches) ? (b.branches as string[]) : ["tuzla"];
      const L = Number(b.priceMinorL);
      site.set(id, {
        id,
        name: String(b.name),
        priceMinor: Number(b.priceMinor),
        ...(L > 0 ? { priceMinorL: L } : {}),
        onMenu: b.onMenu !== false,
        notListed: new Set(SITE_BRANCHES.filter((x) => !wanted.includes(x))),
        updatedAt: new Date().toISOString(),
      });
      createdBy.set(String(b.requestId), id);
      return json(201, { item: view(site.get(id)!), created: true, otherBranchesClosed: true });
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
      AUTH_SECRET: "marina-bagla-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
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
    siteActions = await import("../src/server/actions/site-menu");
    branchActions = await import("../src/server/actions/sale-item-branches");
    productActions = await import("../src/server/actions/products");
    saleItems = await import("../src/server/menu/sale-items");
    // İki site şubesi ve sitesiz bir şube (adlar uydurma: metinler panelin listesinden okunur)
    await db
      .insert(s.branches)
      .values([
        { id: "tuzla", name: "Ana Köşk", kind: "fiziksel", posSource: "modpos", sortOrder: 1, features: ["karaoke", "site"] },
        { id: "marina", name: "Yan Şube", kind: "fiziksel", posSource: "asilpos", sortOrder: 2, features: ["site"] },
        { id: "kadikoy", name: "Sitesiz Şube", kind: "fiziksel", posSource: "asilpos", sortOrder: 3, features: [] },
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
    priceMode = "ok";
    priceWrites = true;
    afterPriceWrite = null;
    me.role = "admin";
    const r = await siteActions.syncSiteMenuNow();
    assert.equal(r.ok, true, JSON.stringify(r));
    posts.length = 0;
    priceWritesSeen = 0;
  });

  /** Kasanın menü ucunun okuduğu fiyat (kuruş): [M ya da tek, L] */
  const kasa = async (branch: string, saleItemId: number) => {
    const i = (await saleItems.loadBranchMenu(branch)).items.find((x) => x.id === saleItemId);
    assert.ok(i, `${branch} menüsünde kalem ${saleItemId} var`);
    return [i.priceMinor, i.priceMinorL];
  };
  const pricePosts = () => posts.filter((p) => p.path === "/api/panel/menu" && p.body.branchPrice !== undefined);
  const productOf = async (id: number) =>
    (await db.select({ siteMenuId: s.products.siteMenuId, saleItemId: s.products.saleItemId, price: s.products.price }).from(s.products).where(eq(s.products.id, id)))[0];

  /**
   * Yalnız panelde (bağsız) ürün, Tuzla ve Yan Şube'nin menüsünde (ikisi birlikte: ilk şube sabitlenmez, ikisi de tabanı
   * izler), taban 95 ₺ (L verilirse M ve L). `own` verilirse Yan Şube'nin panelde kendi fiyatı (Fiyatlar › Şube fiyatı, Hemen)
   */
  async function panelProduct(name: string, opts: { own?: { M: number; L?: number }; L?: number; branches?: string[] } = {}) {
    const branches = opts.branches ?? ["tuzla", "marina"];
    const made = await productActions.createProduct({ name, size: opts.L ? "M" : "Tek", categoryId: category, price: 95, branches });
    assert.equal(made.ok, true, JSON.stringify(made));
    if (opts.L) {
      const madeL = await productActions.createProduct({ name, size: "L", categoryId: category, price: opts.L, branches });
      assert.equal(madeL.ok, true, JSON.stringify(madeL));
    }
    const rows = await db.select({ id: s.products.id, size: s.products.size, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, name));
    const main = rows.find((r) => r.size !== "L")!;
    const saleItemId = main.saleItemId!;
    assert.ok(rows.every((r) => r.saleItemId === saleItemId), "boylar aynı satış kaleminde");
    if (opts.own) {
      const w = await branchActions.setPanelBranchPrice({ saleItemId, branchId: "marina", effectiveFrom: new Date().toISOString(), M: opts.own.M, ...(opts.own.L ? { L: opts.own.L } : {}), immediate: true });
      assert.equal(w.ok, true, JSON.stringify(w));
    }
    posts.length = 0;
    priceWritesSeen = 0;
    return { id: main.id, idL: rows.find((r) => r.size === "L")?.id ?? null, saleItemId };
  }

  /** Sitede var olan kalem (Tuzla ve Yan Şube'de listeli), taban 95 ₺ */
  function siteItem(name: string, L = 0): string {
    const id = `mnu-0${++seq}`;
    site.set(id, { id, name, priceMinor: 9_500, ...(L ? { priceMinorL: L } : {}), onMenu: true, notListed: new Set(), updatedAt: new Date(Date.now() - 3_600_000).toISOString() });
    return id;
  }

  const openOnSite = (productId: number, siteName: string, o: { L?: number; requestId?: string } = {}) =>
    siteActions.openExistingOnSite({
      requestId: o.requestId ?? crypto.randomUUID(),
      productId,
      siteName,
      categoryKey: "espresso",
      priceMinor: 9_500,
      priceMinorL: o.L ?? 0,
      taxRatePct: null,
      onMenu: true,
    });

  // ------------------------------------------------------------------ Üç yol: Yan Şube'nin kendi fiyatı korunur

  test("Sitede aç ve bağla: Yan Şube'nin paneldeki kendi fiyatı (120 ₺) bağlamadan önce sitede kendi satırı olur; Tuzla 95 ₺'de kalır", async () => {
    const p = await panelProduct("Bağla Keki", { own: { M: 120 } });
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0], "önce: Tuzla tabanla");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0], "önce: Yan Şube kendi fiyatıyla");
    const res = await openOnSite(p.id, "Bağla Keki");
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.ok(res.ok && res.data.status === "linked", JSON.stringify(res));
    const siteMenuId = (await productOf(p.id)).siteMenuId!;
    assert.ok(siteMenuId, "ürün bağlandı");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0], "Tuzla değişmez");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0], "Yan Şube kendi fiyatında kalır");
    const pins = pricePosts();
    assert.equal(pins.length, 1, "yalnız Yan Şube'nin satırı yazılır (Tuzla'ya hiç)");
    const pin = pins[0].body as { id: string; branch: string; actor: string; branchPrice: { priceMinor: number; priceMinorL: number } };
    assert.deepEqual(
      { id: pin.id, branch: pin.branch, actor: pin.actor, priceMinor: pin.branchPrice.priceMinor, priceMinorL: pin.branchPrice.priceMinorL },
      { id: siteMenuId, branch: "marina", actor: `${me.name} (siteye bağlanırken)`, priceMinor: 12_000, priceMinorL: 0 },
    );
    assert.equal(sitePrice(site.get(siteMenuId)!, "marina").priceMinor, 12_000, "sitede de Yan Şube 120 ₺");
    assert.equal((await productOf(p.id)).price, 95, "taban (Tuzla) 95 ₺");
  });

  test("Siteye bağla: var olan kaleme bağlanan ürünün Yan Şube fiyatı korunur; Tuzla değişmez", async () => {
    const p = await panelProduct("Bağla Latte", { own: { M: 120 } });
    const id = siteItem("Bağla Latte");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal((await productOf(p.id)).siteMenuId, id);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0], "Tuzla değişmez");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0], "Yan Şube kendi fiyatında kalır");
    assert.deepEqual(
      pricePosts().map((x) => [x.body.branch, (x.body.branchPrice as { priceMinor: number }).priceMinor]),
      [["marina", 12_000]],
    );
  });

  test("Öneriler: kendi fiyatı olan ürünün Yan Şube fiyatı korunur; kendi fiyatı olmayanda siteye şube fiyatı gitmez, eskisi gibi tabanı izler", async () => {
    const own = await panelProduct("Öneri Keki", { own: { M: 120 } });
    const plain = await panelProduct("Öneri Tart");
    const ownSite = siteItem("Öneri Keki");
    const plainSite = siteItem("Öneri Tart");
    const res = await siteActions.linkSuggestedProducts([
      { productId: own.id, siteMenuId: ownSite, slot: "M" },
      { productId: plain.id, siteMenuId: plainSite, slot: "M" },
    ]);
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.ok(res.ok && res.data.linked === 2 && res.data.skipped.length === 0, JSON.stringify(res));
    assert.deepEqual(
      pricePosts().map((x) => [x.body.id, x.body.branch]),
      [[ownSite, "marina"]],
      "yalnız kendi fiyatı olan ürünün kalemine, yalnız Yan Şube",
    );
    assert.deepEqual(await kasa("tuzla", own.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", own.saleItemId), [12_000, 0]);
    assert.deepEqual(await kasa("tuzla", plain.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", plain.saleItemId), [9_500, 0], "kendi fiyatı yoktu: tabanı izler (eskisi gibi)");
  });

  test("iki boylu ürün: Yan Şube'nin kendi M ve L fiyatı tek satırda sitede kendi satırı olur; Tuzla'nın M ve L'si değişmez", async () => {
    const p = await panelProduct("Bağla Mocha", { L: 110, own: { M: 120, L: 140 } });
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000]);
    const res = await openOnSite(p.id, "Bağla Mocha", { L: 11_000 });
    assert.ok(res.ok && res.data.status === "linked", JSON.stringify(res));
    assert.deepEqual(
      pricePosts().map((x) => [x.body.branch, (x.body.branchPrice as { priceMinor: number }).priceMinor, (x.body.branchPrice as { priceMinorL: number }).priceMinorL]),
      [["marina", 12_000, 14_000]],
    );
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 11_000], "Tuzla değişmez");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000], "Yan Şube kendi M ve L'sinde");
  });

  test("Yan Şube'nin kendi fiyatı yoksa davranış eskisiyle aynı: siteye şube fiyatı gitmez, iki şube de tabanla (Sitede aç ve bağla, Siteye bağla)", async () => {
    const a = await panelProduct("Düz Kurabiye");
    const b = await panelProduct("Düz Çörek");
    const id = siteItem("Düz Çörek");
    const res = await openOnSite(a.id, "Düz Kurabiye");
    assert.ok(res.ok && res.data.status === "linked", JSON.stringify(res));
    const r2 = await siteActions.linkProductToSite({ productId: b.id, siteMenuId: id, slot: "M" });
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.equal(pricePosts().length, 0, "şube fiyatı yazılmaz");
    assert.deepEqual(
      posts.map((x) => x.path),
      ["/api/panel/menu/items"],
      "siteye yalnız kalem açma gider (eskisi gibi)",
    );
    for (const x of [a, b]) {
      assert.deepEqual(await kasa("tuzla", x.saleItemId), [9_500, 0]);
      assert.deepEqual(await kasa("marina", x.saleItemId), [9_500, 0]);
    }
  });

  // ------------------------------------------------------------------ Yazılamazsa bağlanmaz, hiçbir fiyat değişmez

  for (const mode of ["500", "network", "refused", "eski site"] as const) {
    test(`Siteye bağla: Yan Şube'nin satırı yazılamazsa (${mode}) bağlanmaz; panelde ve sitede hiçbir fiyat değişmez, ileti ne yapılacağını söyler`, async () => {
      const p = await panelProduct(`Yazılamaz ${mode}`, { own: { M: 120 } });
      const id = siteItem(`Yazılamaz ${mode}`);
      if (mode === "eski site") {
        priceWrites = false;
        assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
        posts.length = 0;
      } else priceMode = mode;
      const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
      assert.equal(res.ok, false, JSON.stringify(res));
      assert.ok(!res.ok);
      assert.match(res.error, /Bağlantı kurulmadı/);
      assert.match(res.error, /Yan Şube: 120\s₺/);
      assert.equal((await productOf(p.id)).siteMenuId, null, "bağlanmadı");
      assert.equal((await productOf(p.id)).price, 95, "taban değişmedi");
      assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0], "Tuzla değişmedi");
      assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0], "Yan Şube değişmedi");
      assert.equal(sitePrice(site.get(id)!, "marina").priceMinor, 9_500, "sitede Yan Şube'nin fiyatı değişmedi");
      assert.equal(branchPrices.filter((r) => r.id === id).length, 0, "sitede satır kalmadı");
    });
  }

  test("Sitede aç ve bağla: Yan Şube'nin satırı yazılamazsa (500) kalem sitede açılır ama ürün bağlanmaz, fiyatlar değişmez; Tekrar dene (aynı istek) yazar ve bağlar", async () => {
    const p = await panelProduct("Sonra Bağla", { own: { M: 120 } });
    priceMode = "500";
    const requestId = crypto.randomUUID();
    const res = await openOnSite(p.id, "Sonra Bağla", { requestId });
    assert.ok(res.ok && res.data.status === "site-only", JSON.stringify(res));
    assert.match(res.ok && res.data.status === "site-only" ? res.data.message : "", /Yan Şube: 120\s₺/);
    assert.equal((await productOf(p.id)).siteMenuId, null, "bağlanmadı");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0]);
    priceMode = "ok";
    posts.length = 0;
    const again = await openOnSite(p.id, "Sonra Bağla", { requestId });
    assert.ok(again.ok && again.data.status === "linked", JSON.stringify(again));
    assert.equal(
      posts.filter((x) => x.path === "/api/panel/menu/items").length,
      0,
      "kalem yeniden açılmaz",
    );
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0]);
  });

  test("sitesiz şubede kendi fiyatı varsa (siteye yazılamaz) bağlanmaz; siteye hiçbir istek gitmez", async () => {
    const p = await panelProduct("Sitesiz Keki", { branches: ["tuzla", "kadikoy"] });
    const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "kadikoy", effectiveFrom: new Date().toISOString(), M: 130, immediate: true });
    assert.equal(w.ok, true, JSON.stringify(w));
    posts.length = 0;
    const id = siteItem("Sitesiz Keki");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.ok(!res.ok, JSON.stringify(res));
    assert.match(res.error, /Sitesiz Şube: 130\s₺/);
    assert.equal(posts.length, 0, "siteye istek gitmez");
    assert.equal((await productOf(p.id)).siteMenuId, null);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("kadikoy", p.saleItemId), [13_000, 0]);
  });

  // ------------------------------------------------------------------ Ya hepsi ya hiç: yazılan satır geri alınır

  test("yarış: satır sitede yazıldıktan sonra Yan Şube'nin paneldeki fiyatı değişirse bağlanmaz; sitedeki satır geri alınır, Tuzla değişmez", async () => {
    const p = await panelProduct("Yarış Keki", { own: { M: 120 } });
    const id = siteItem("Yarış Keki");
    afterPriceWrite = async () => {
      await new Promise((r) => setTimeout(r, 1_100));
      const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: new Date().toISOString(), M: 130, immediate: true });
      assert.equal(w.ok, true, JSON.stringify(w));
    };
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.ok(!res.ok, JSON.stringify(res));
    assert.match(res.error, /değişti/);
    assert.equal((await productOf(p.id)).siteMenuId, null, "bağlanmadı");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [13_000, 0], "panelin yeni fiyatı (aynı anda yazılan) yerinde");
    const written = pricePosts().map((x) => (x.body.branchPrice as { priceMinor: number | null }).priceMinor);
    assert.deepEqual(written, [12_000, null], "önce Yan Şube'nin fiyatı, sonra geri alma (tabana dön)");
    assert.equal(pricePosts()[1].body.actor, `${me.name} (siteye bağlanırken, geri alındı)`);
    await new Promise((r) => setTimeout(r, 1_100));
    assert.equal(sitePrice(site.get(id)!, "marina").priceMinor, 9_500, "sitede Yan Şube önceki fiyatına döndü");
  });

  test("zaman aşımı: satır sitede yazılmış olabilir; bağlanmaz, satır geri alınır, fiyatlar değişmez", async () => {
    const p = await panelProduct("Zaman Keki", { own: { M: 120 } });
    const id = siteItem("Zaman Keki");
    priceMode = "timeout-once";
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.ok(!res.ok, JSON.stringify(res));
    assert.match(res.error, /Bağlantı kurulmadı/);
    assert.equal((await productOf(p.id)).siteMenuId, null);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0]);
    assert.equal(pricePosts().length, 2, "yazım ve geri alma");
    await new Promise((r) => setTimeout(r, 1_100));
    assert.equal(sitePrice(site.get(id)!, "marina").priceMinor, 9_500, "sitede Yan Şube önceki fiyatında");
  });

  test("geri alma da yazılamazsa ileti sitede kalan fiyatı ve yapılacak işi söyler; ürün bağlanmaz, panelde fiyat değişmez", async () => {
    const p = await panelProduct("Kalan Keki", { own: { M: 120 } });
    const id = siteItem("Kalan Keki");
    priceMode = "500-after-first";
    afterPriceWrite = async () => {
      await new Promise((r) => setTimeout(r, 1_100));
      await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: new Date().toISOString(), M: 125, immediate: true });
    };
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.ok(!res.ok, JSON.stringify(res));
    assert.match(res.error, /geri alınamadı/);
    assert.match(res.error, /Fiyatlar › Şube fiyatı/);
    assert.equal((await productOf(p.id)).siteMenuId, null);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_500, 0]);
    const [log] = await db.select({ action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog).orderBy(sql`${s.activityLog.id} desc`).limit(1);
    assert.match(log.action, /geri alınamadı/);
  });
});
