// Bağlanan ürünün şube fiyatı (sahibin kalıcı kuralı: "Marina fiyatları şimdiki gibi kalsın"; docs/SUBE.md › Hangi şubede
// satılacak: bağlanırken fiyat) gerçek Postgres'te ve sitenin sahte uçlarıyla: laffogato.net'e hiç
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

  // ------------------------------------------------------------------ Menüde olmayan şube (bağlanınca sitenin listesiyle menüye döner)

  test("menüden çıkarılmış şube: Yan Şube kendi fiyatıyla (120 ₺) menüde değilken Siteye bağla; site kalemi şubeyi listelediği için şube menüye kendi fiyatıyla döner, Tuzla değişmez", async () => {
    const p = await panelProduct("Çıkmış Keki", { own: { M: 120 } });
    const off = await branchActions.setProductBranch({ productId: p.id, branchId: "marina", onMenu: false });
    assert.equal(off.ok, true, JSON.stringify(off));
    posts.length = 0;
    const id = siteItem("Çıkmış Keki");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const si = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(await kasa("marina", si), [12_000, 0], "Yan Şube menüye kendi fiyatıyla döndü");
    assert.equal((await saleItems.loadBranchMenu("marina")).items.find((x) => x.id === si)?.onMenu, true, "Yan Şube menüde");
    assert.deepEqual(await kasa("tuzla", si), [9_500, 0], "Tuzla değişmez");
    assert.deepEqual(
      pricePosts().map((x) => [x.body.id, x.body.branch, (x.body.branchPrice as { priceMinor: number }).priceMinor]),
      [[id, "marina", 12_000]],
    );
  });

  test("menüden çıkarılmış şube, site kalemi şubeyi listelemiyor: şube menüye dönmez, fiyatı taşınmaz, bağlantı kurulur", async () => {
    const p = await panelProduct("Listesiz Keki", { own: { M: 120 } });
    const off = await branchActions.setProductBranch({ productId: p.id, branchId: "marina", onMenu: false });
    assert.equal(off.ok, true, JSON.stringify(off));
    posts.length = 0;
    const id = siteItem("Listesiz Keki");
    site.get(id)!.notListed.add("marina");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const si = (await productOf(p.id)).saleItemId!;
    assert.equal(pricePosts().length, 0, "siteye şube fiyatı gitmez");
    assert.deepEqual(await kasa("tuzla", si), [9_500, 0]);
    const marina = (await saleItems.loadBranchMenu("marina")).items.find((x) => x.id === si);
    assert.equal(marina?.onMenu ?? false, false, "Yan Şube menüde değil");
  });

  test("bağ çözülüp başka kaleme bağlanır: çözülünce şubeler menüden çıkar; yeni kaleme bağlanırken Yan Şube'nin kendi fiyatı (120 ₺) yeni kalemde de korunur", async () => {
    const p = await panelProduct("Çözülen Keki", { own: { M: 120 } });
    const id = siteItem("Çözülen Keki");
    const r1 = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(r1.ok, true, JSON.stringify(r1));
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.equal(u.ok, true, JSON.stringify(u));
    posts.length = 0;
    const id2 = siteItem("Çözülen Keki 2");
    const r2 = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id2, slot: "M" });
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.equal((await productOf(p.id)).siteMenuId, id2);
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    const si = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(await kasa("marina", si), [12_000, 0], "Yan Şube kendi fiyatında (eşitlemeden sonra da)");
    assert.deepEqual(await kasa("tuzla", si), [9_500, 0], "Tuzla değişmez");
    assert.deepEqual(
      pricePosts().map((x) => [x.body.id, x.body.branch, (x.body.branchPrice as { priceMinor: number }).priceMinor]),
      [[id2, "marina", 12_000]],
    );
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

  const logsSince = async (id: number) =>
    (await db.select({ id: s.activityLog.id, action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog).orderBy(s.activityLog.id)).filter((l) => l.id > id);
  const lastLogId = async () => (await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(sql`${s.activityLog.id} desc`).limit(1))[0]?.id ?? 0;

  test("bayat geri alma: satır yazıldıktan sonra sitede başka biri Yan Şube'yi 110 ₺ yaptıysa geri alma onu ezmez; ileti sitenin şimdiki fiyatını (110 ₺) söyler", async () => {
    const p = await panelProduct("Bayat Keki", { own: { M: 120 } });
    const id = siteItem("Bayat Keki");
    afterPriceWrite = async () => {
      await new Promise((r) => setTimeout(r, 1_100));
      branchPrices.push({ id, branch: "marina", priceMinor: 11_000, priceMinorL: 0, effectiveFrom: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(), createdAt: new Date().toISOString(), actor: "Öbür Yönetici" });
    };
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.ok(!res.ok, JSON.stringify(res));
    assert.match(res.error, /Bağlantı kurulmadı/);
    assert.match(res.error, /şimdi Yan Şube: 110\s₺/, "sitenin şimdiki fiyatı");
    assert.doesNotMatch(res.error, /120\s₺ kaldı/);
    assert.equal(pricePosts().length, 1, "geri alma yazılmadı (öbür yöneticinin satırını ezerdi)");
    await new Promise((r) => setTimeout(r, 1_100));
    assert.equal(sitePrice(site.get(id)!, "marina").priceMinor, 11_000, "sitede öbür yöneticinin fiyatı kaldı");
    assert.equal((await productOf(p.id)).siteMenuId, null, "bağlanmadı");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0], "panelde Yan Şube değişmedi");
  });

  test("sitede önceden planlanmış ileri tarihli Yan Şube satırı (yarın 130 ₺) varken bağlama düşerse geri alma yine yazılır (planlı satır 'bu arada yazılan' sayılmaz); planlı satır yerinde kalır", async () => {
    const p = await panelProduct("Planlı Keki", { own: { M: 120 } });
    const id = siteItem("Planlı Keki");
    const tomorrow = new Date(Math.floor(Date.now() / 1000) * 1000 + 86_400_000).toISOString();
    branchPrices.push({ id, branch: "marina", priceMinor: 13_000, priceMinorL: 0, effectiveFrom: tomorrow, createdAt: new Date(Date.now() - 60_000).toISOString(), actor: "Önceden" });
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    posts.length = 0;
    afterPriceWrite = async () => {
      await new Promise((r) => setTimeout(r, 1_100));
      await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: new Date().toISOString(), M: 125, immediate: true });
    };
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.ok(!res.ok, JSON.stringify(res));
    assert.doesNotMatch(res.error, /geri alınmadı|geri alınamadı/);
    assert.deepEqual(
      pricePosts().map((x) => (x.body.branchPrice as { priceMinor: number | null }).priceMinor),
      [12_000, null],
      "yazım ve geri alma (tabana dön)",
    );
    await new Promise((r) => setTimeout(r, 1_100));
    assert.equal(sitePrice(site.get(id)!, "marina").priceMinor, 9_500, "sitede Yan Şube bugün yine tabanla");
    assert.ok(branchPrices.some((r) => r.id === id && r.effectiveFrom === tomorrow && r.priceMinor === 13_000), "yarınki planlı satır yerinde");
    assert.equal((await productOf(p.id)).siteMenuId, null);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
  });

  test("sitede ileri tarihli Yan Şube satırı varken başarılı bağlama o satıra dokunmaz; bugün Yan Şube kendi fiyatında", async () => {
    const p = await panelProduct("Planlı Tart", { own: { M: 120 } });
    const id = siteItem("Planlı Tart");
    const tomorrow = new Date(Math.floor(Date.now() / 1000) * 1000 + 86_400_000).toISOString();
    branchPrices.push({ id, branch: "marina", priceMinor: 13_000, priceMinorL: 0, effectiveFrom: tomorrow, createdAt: new Date(Date.now() - 60_000).toISOString(), actor: "Önceden" });
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    posts.length = 0;
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(
      pricePosts().map((x) => (x.body.branchPrice as { priceMinor: number }).priceMinor),
      [12_000],
      "yalnız bugünkü satır",
    );
    assert.deepEqual(
      branchPrices.filter((r) => r.id === id && r.effectiveFrom === tomorrow).map((r) => r.priceMinor),
      [13_000],
      "yarınki satır değişmedi",
    );
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0]);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
  });

  test("İşlem geçmişi: yazılan satır bağlamadan önce bir kez yazılır (başarıda ikinci kayıt yok); bağlanmazsa geri alma da yazılır", async () => {
    const p = await panelProduct("İz Keki", { own: { M: 120 } });
    const id = siteItem("İz Keki");
    let since = await lastLogId();
    let seenBeforeLink = false;
    afterPriceWrite = async () => {};
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const ok = await logsSince(since);
    const carry = ok.filter((l) => /şube fiyatı siteye yazıldı/.test(l.action));
    assert.equal(carry.length, 1, JSON.stringify(ok));
    assert.match(carry[0].detail ?? "", /İz Keki · Yan Şube: 120\s₺/);
    const linkLog = ok.find((l) => l.action === "Site menüsüne bağlandı");
    assert.ok(linkLog && linkLog.id > carry[0].id, "şube fiyatının kaydı bağlamanınkinden önce");
    seenBeforeLink = true;
    assert.ok(seenBeforeLink);
    // Bağlanmazsa: yazıldı ve geri alındı
    const q = await panelProduct("İz Tart", { own: { M: 120 } });
    const id2 = siteItem("İz Tart");
    since = await lastLogId();
    afterPriceWrite = async () => {
      await new Promise((r) => setTimeout(r, 1_100));
      await branchActions.setPanelBranchPrice({ saleItemId: q.saleItemId, branchId: "marina", effectiveFrom: new Date().toISOString(), M: 130, immediate: true });
    };
    const bad = await siteActions.linkProductToSite({ productId: q.id, siteMenuId: id2, slot: "M" });
    assert.ok(!bad.ok, JSON.stringify(bad));
    const actions = (await logsSince(since)).map((l) => l.action).filter((a) => /şube fiyatı/.test(a));
    assert.deepEqual(actions, ["Bağlanan ürünün şube fiyatı siteye yazıldı", "Bağlanmayan ürünün sitede yazılan şube fiyatı geri alındı"]);
  });

  test("Öneriler: bir ürünün denetimi tutmazsa ileti hangi ürün olduğunu ve hiçbir ürünün bağlanmadığını söyler; yazılan bütün satırlar geri alınır", async () => {
    const a = await panelProduct("Toplu A", { own: { M: 120 } });
    const b = await panelProduct("Toplu B", { own: { M: 125 } });
    const c = await panelProduct("Toplu C");
    const ia = siteItem("Toplu A");
    const ib = siteItem("Toplu B");
    const ic = siteItem("Toplu C");
    afterPriceWrite = async () => {
      await new Promise((r) => setTimeout(r, 1_100));
      await branchActions.setPanelBranchPrice({ saleItemId: a.saleItemId, branchId: "marina", effectiveFrom: new Date().toISOString(), M: 130, immediate: true });
    };
    const res = await siteActions.linkSuggestedProducts([
      { productId: a.id, siteMenuId: ia, slot: "M" },
      { productId: b.id, siteMenuId: ib, slot: "M" },
      { productId: c.id, siteMenuId: ic, slot: "M" },
    ]);
    assert.ok(!res.ok, JSON.stringify(res));
    assert.match(res.error, /Toplu A/, "hangi ürün");
    assert.match(res.error, /panelde Yan Şube: 130\s₺; sitede Yan Şube: 120\s₺/);
    assert.match(res.error, /hiçbir ürün bağlanmadı/);
    for (const x of [a, b, c]) assert.equal((await productOf(x.id)).siteMenuId, null);
    await new Promise((r) => setTimeout(r, 1_100));
    assert.equal(sitePrice(site.get(ia)!, "marina").priceMinor, 9_500, "A'nın satırı geri alındı");
    assert.equal(sitePrice(site.get(ib)!, "marina").priceMinor, 9_500, "B'nin satırı geri alındı");
    assert.deepEqual(await kasa("marina", b.saleItemId), [12_500, 0], "panelde B değişmedi");
    assert.deepEqual(await kasa("tuzla", b.saleItemId), [9_500, 0]);
  });

  test("Öneriler: satır yazıldıktan sonra yuva başka ürüne bağlandıysa ileti gerçek nedeni söyler ('fiyat değişti' demez); satır geri alınır", async () => {
    const a = await panelProduct("Yuva Keki", { own: { M: 120 } });
    const other = await panelProduct("Yuva Rakip");
    const ia = siteItem("Yuva Keki");
    afterPriceWrite = async () => {
      const r = await siteActions.linkProductToSite({ productId: other.id, siteMenuId: ia, slot: "M" });
      assert.equal(r.ok, true, JSON.stringify(r));
    };
    const res = await siteActions.linkSuggestedProducts([{ productId: a.id, siteMenuId: ia, slot: "M" }]);
    assert.ok(!res.ok, JSON.stringify(res));
    assert.match(res.error, /Yuva Keki/);
    assert.match(res.error, /bağlanamaz oldu/);
    assert.match(res.error, /zaten Yuva Rakip/);
    assert.doesNotMatch(res.error, /fiyatı bu sırada değişti/);
    assert.equal((await productOf(a.id)).siteMenuId, null);
    await new Promise((r) => setTimeout(r, 1_100));
    assert.equal(sitePrice(site.get(ia)!, "marina").priceMinor, 9_500, "satır geri alındı: rakibin Yan Şube'si tabanla");
  });

  test("iki boylu üründen yalnız M bağlanır, sonra L: ikisi de bağlanır (aynı saniyedeki site satırı 409 vermez); her bağlamada Yan Şube'nin kasadaki fiyatı aynı kalır, Tuzla sitenin fiyatını alır", async () => {
    const p = await panelProduct("Yarım Mocha", { L: 110, own: { M: 120, L: 140 } });
    const id = siteItem("Yarım Mocha", 11_500);
    const r1 = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(r1.ok, true, JSON.stringify(r1));
    const siM = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(await kasa("marina", siM), [12_000, 0], "Yan Şube'nin M'si 120 ₺");
    assert.deepEqual(await kasa("tuzla", siM), [9_500, 0]);
    // L'nin kalemi bölündü: kalan L Yan Şube'de bağlamadan önceki fiyatında (KALANLAR §4 #11 b)
    const siL = (await productOf(p.idL!)).saleItemId!;
    const beforeL = await kasa("marina", siL);
    assert.deepEqual(beforeL, [14_000, 0], "bölünmeden sonra Yan Şube'de L 140 ₺");
    const r2 = await siteActions.linkProductToSite({ productId: p.idL!, siteMenuId: id, slot: "L" });
    assert.equal(r2.ok, true, JSON.stringify(r2));
    const si2 = (await productOf(p.idL!)).saleItemId!;
    const after = await kasa("marina", si2);
    assert.equal(si2, siM, "L, M'nin bağlı kalemine geçti");
    assert.deepEqual(after, [12_000, beforeL[0]], "Yan Şube: M 120 ₺ kaldı, L bağlamadan önceki fiyatında");
    assert.deepEqual(await kasa("tuzla", si2), [9_500, 11_500], "Tuzla: M 95 ₺, L sitenin 115 ₺'si");
    const at = pricePosts().map((x) => (x.body.branchPrice as { effectiveFrom: string }).effectiveFrom);
    assert.equal(new Set(at).size, at.length, "iki satır ayrı anlarda");
  });

  test("sitede aynı saniyede Yan Şube'nin başka bir satırı varsa yeni satır bir sonraki saniyeye yazılır (sitenin 409'u yok), bağlanır", async () => {
    const p = await panelProduct("Saniye Keki", { own: { M: 120 } });
    const id = siteItem("Saniye Keki");
    const now = Math.floor(Date.now() / 1000) * 1000;
    // Bu saniyede ve sonraki saniyede sitede "tabana dön" satırları (başka bir yazımdan): yeni satır onlarla çakışmamalı
    for (const t of [now, now + 1_000]) {
      branchPrices.push({ id, branch: "marina", priceMinor: null, priceMinorL: 0, effectiveFrom: new Date(t).toISOString(), createdAt: new Date().toISOString(), actor: "Öbür Yönetici" });
    }
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const [post] = pricePosts();
    assert.ok(Date.parse((post.body.branchPrice as { effectiveFrom: string }).effectiveFrom) >= now + 2_000, "boş saniye");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0]);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
  });

  test("Yan Şube'nin kendi satırı tabana eşit (95 ₺, P5-Ş1 sabitlemesi), site tabanı 100 ₺: bağlanınca Yan Şube 95 ₺'de kalır, Tuzla sitenin 100 ₺'sini alır", async () => {
    const made = await productActions.createProduct({ name: "Eşit Keki", size: "Tek", categoryId: category, price: 95, branches: ["tuzla"] });
    assert.equal(made.ok, true, JSON.stringify(made));
    const [row] = await db.select({ id: s.products.id, si: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "Eşit Keki"));
    const add = await branchActions.setProductBranch({ productId: row.id, branchId: "marina", onMenu: true });
    assert.equal(add.ok, true, JSON.stringify(add));
    assert.deepEqual(await kasa("marina", row.si!), [9_500, 0]);
    posts.length = 0;
    const id = siteItem("Eşit Keki");
    site.get(id)!.priceMinor = 10_000;
    const res = await siteActions.linkProductToSite({ productId: row.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const si = (await productOf(row.id)).saleItemId!;
    assert.deepEqual(await kasa("marina", si), [9_500, 0], "Yan Şube kendi satırının fiyatında");
    assert.deepEqual(await kasa("tuzla", si), [10_000, 0], "Tuzla sitenin tabanını alır (eskisi gibi)");
  });

  test("ileri tarihli panel satırı (yarın 130 ₺): bağlanırken bugünkü fiyat (120 ₺) taşınır, yarınki siteye gitmez", async () => {
    const p = await panelProduct("Yarın Keki", { own: { M: 120 } });
    const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: new Date(Date.now() + 86_400_000).toISOString(), M: 130 });
    assert.equal(w.ok, true, JSON.stringify(w));
    posts.length = 0;
    const id = siteItem("Yarın Keki");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(
      pricePosts().map((x) => (x.body.branchPrice as { priceMinor: number }).priceMinor),
      [12_000],
    );
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0]);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
  });
  // ------------------------------------------------------------------ KALANLAR §4 #11: bağlarken kalan fiyat işleri

  /** Tuzla'nın (ana şube) panelde elle girilmiş şube fiyatı, Hemen */
  async function homeOwn(saleItemId: number, M: number, L?: number) {
    const w = await branchActions.setPanelBranchPrice({ saleItemId, branchId: "tuzla", effectiveFrom: new Date().toISOString(), M, ...(L ? { L } : {}), immediate: true });
    assert.equal(w.ok, true, JSON.stringify(w));
    posts.length = 0;
    priceWritesSeen = 0;
  }
  /** Metin parçaların hepsini içeriyor mu (para biçimindeki bölünmez boşluk düz boşluk sayılır) */
  const has = (text: string | null | undefined, ...parts: string[]) => !!text && parts.every((x) => text.replace(/\s/g, " ").includes(x));
  const tomorrow = () => new Date(Math.floor((Date.now() + 86_400_000) / 1000) * 1000).toISOString();
  const futureRows = async (saleItemId: number) =>
    db
      .select({ branchId: s.saleItemBranchPrices.branchId, priceMinor: s.saleItemBranchPrices.priceMinor, priceMinorL: s.saleItemBranchPrices.priceMinorL })
      .from(s.saleItemBranchPrices)
      .where(sql`${s.saleItemBranchPrices.saleItemId} = ${saleItemId} and ${s.saleItemBranchPrices.effectiveFrom} > now()`);

  test("(b) Yan Şube: iki boylu üründen yalnız M bağlanınca panelde kalan L, Yan Şube'de bağlamadan önceki fiyatında (140 ₺) satar; Tuzla'da 110 ₺", async () => {
    const p = await panelProduct("Bölünen Mocha", { L: 110, own: { M: 120, L: 140 } });
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000]);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 11_000]);
    const id = siteItem("Bölünen Mocha", 11_500);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const siL = (await productOf(p.idL!)).saleItemId!;
    assert.equal(siL, p.saleItemId, "L eski kaleminde kaldı (kalem bölündü)");
    assert.deepEqual(await kasa("marina", siL), [14_000, 0], "Yan Şube: L bağlamadan önceki gibi 140 ₺ (120 ₺ değil)");
    assert.deepEqual(await kasa("tuzla", siL), [11_000, 0], "Tuzla: L 110 ₺");
    const siM = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(await kasa("marina", siM), [12_000, 0], "Yan Şube: bağlanan M kendi fiyatında");
    assert.deepEqual(await kasa("tuzla", siM), [9_500, 0]);
  });

  test("(b) Yan Şube'nin yalnız M'si kendi fiyatı (L tabanı izliyor): yalnız M bağlanınca kalan L Yan Şube'de tabanın 110 ₺'sinde kalır", async () => {
    const p = await panelProduct("Bölünen Latte", { L: 110, own: { M: 120 } });
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 11_000]);
    const id = siteItem("Bölünen Latte", 11_500);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const siL = (await productOf(p.idL!)).saleItemId!;
    assert.deepEqual(await kasa("marina", siL), [11_000, 0], "Yan Şube: L 110 ₺ (120 ₺ değil)");
    assert.deepEqual(await kasa("tuzla", siL), [11_000, 0]);
  });

  test("(b) Tuzla: elle girilmiş M 95 ₺ (sitenin fiyatı) ve L 100 ₺; yalnız M bağlanınca kalan L Tuzla'da 100 ₺'de kalır; Yan Şube'de taban 110 ₺", async () => {
    const p = await panelProduct("Bölünen Çay", { L: 110 });
    await homeOwn(p.saleItemId, 95, 100);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 10_000]);
    const id = siteItem("Bölünen Çay", 11_500);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const siL = (await productOf(p.idL!)).saleItemId!;
    assert.deepEqual(await kasa("tuzla", siL), [10_000, 0], "Tuzla: L 100 ₺ (95 ₺ değil)");
    assert.deepEqual(await kasa("marina", siL), [11_000, 0], "Yan Şube: L 110 ₺");
  });

  test("(b) yalnız L bağlanınca kalan M iki şubede de bağlamadan önceki fiyatında (Yan Şube 120 ₺, Tuzla 95 ₺)", async () => {
    const p = await panelProduct("Ters Mocha", { L: 110, own: { M: 120, L: 140 } });
    const id = siteItem("Ters Mocha", 11_500);
    const res = await siteActions.linkProductToSite({ productId: p.idL!, siteMenuId: id, slot: "L" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const siM = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(await kasa("marina", siM), [12_000, 0]);
    assert.deepEqual(await kasa("tuzla", siM), [9_500, 0]);
    const siL = (await productOf(p.idL!)).saleItemId!;
    assert.notEqual(siL, siM, "L bağlı kaleme geçti");
  });

  test("(b) bölünmede ileri tarihli Yan Şube satırı kalan L'yle kalır ve L'nin fiyatını taşır; M'nin planı (125 ₺) uygulanmaz: önizleme, sonuç iletisi ve İşlem geçmişi söyler", async () => {
    const { linkPricePreview } = await import("../src/server/site-menu/link-prices");
    const p = await panelProduct("Bölünen Yarın", { L: 110, own: { M: 120, L: 140 } });
    const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: tomorrow(), M: 125, L: 145 });
    assert.equal(w.ok, true, JSON.stringify(w));
    const pre = await linkPricePreview(db, p.id, "tuzla", Date.now());
    assert.deepEqual(pre?.split.map((x) => [x.branchName, x.slot, x.priceMinor]), [["Yan Şube", "M", 12_500]], "önizleme M'nin planını bilir");
    assert.deepEqual(pre?.plans.length, 1);
    const since = await lastLogId();
    const id = siteItem("Bölünen Yarın", 11_500);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const text = res.ok ? res.data.plansDropped : null;
    assert.ok(has(text, "Bağlanan boyun 1 ileri tarihli şube fiyatı uygulanmayacak", "Yan Şube", "M 125 ₺"), String(text));
    assert.ok(!has(text, "kalktı"), "satır kalkmadı");
    const log = (await logsSince(since)).find((l) => l.action === "Site menüsüne bağlandı");
    assert.ok(has(log?.detail, "M 125 ₺"), JSON.stringify(log));
    assert.deepEqual(await futureRows(p.saleItemId), [{ branchId: "marina", priceMinor: 14_500, priceMinorL: 0 }], "yarınki satır L'nin 145 ₺'si");
  });

  test("(c) Yan Şube: ileri tarihli panel satırı (yarın 130 ₺) bağlanınca kalkar; sonuç iletisi ve İşlem geçmişi bunu söyler", async () => {
    const p = await panelProduct("Yarınlı Kurabiye", { own: { M: 120 } });
    const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: tomorrow(), M: 130 });
    assert.equal(w.ok, true, JSON.stringify(w));
    const since = await lastLogId();
    const id = siteItem("Yarınlı Kurabiye");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const text = res.ok ? res.data.plansDropped : null;
    assert.ok(has(text, "1 ileri tarihli şube fiyatı", "Yan Şube", "130 ₺"), String(text));
    assert.deepEqual(await futureRows(p.saleItemId), [], "satır kalktı");
    const log = (await logsSince(since)).find((l) => l.action === "Site menüsüne bağlandı");
    assert.ok(has(log?.detail, "Yan Şube", "130 ₺"), JSON.stringify(log));
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0]);
  });

  test("(c) Tuzla: ileri tarihli panel satırı (yarın 100 ₺) bağlanınca kalkar; Öneriler'in sonucu ve İşlem geçmişi bunu söyler", async () => {
    const p = await panelProduct("Yarınlı Pasta");
    const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "tuzla", effectiveFrom: tomorrow(), M: 100 });
    assert.equal(w.ok, true, JSON.stringify(w));
    const since = await lastLogId();
    const id = siteItem("Yarınlı Pasta");
    const res = await siteActions.linkSuggestedProducts([{ productId: p.id, siteMenuId: id, slot: "M" }]);
    assert.equal(res.ok, true, JSON.stringify(res));
    const text = res.ok ? res.data.plansDropped : null;
    assert.ok(has(text, "1 ileri tarihli şube fiyatı", "Ana Köşk", "100 ₺"), String(text));
    const log = (await logsSince(since)).find((l) => /site menüsüne bağlandı/i.test(l.action));
    assert.ok(has(log?.detail, "Ana Köşk", "100 ₺"), JSON.stringify(log));
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
  });

  test("(c) ileri tarihli satır yoksa iletide kalkan satır yok", async () => {
    const p = await panelProduct("Plansız Keki", { own: { M: 120 } });
    const id = siteItem("Plansız Keki");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.ok(res.ok && res.data.plansDropped === null, JSON.stringify(res));
  });

  test("(a) Tuzla: panelde elle girilmiş yürürlükteki fiyat (90 ₺) sitenin fiyatından (95 ₺) farklıysa bağlanmaz; Tuzla kasada 90 ₺'den satmaya devam eder, siteye istek gitmez", async () => {
    const p = await panelProduct("Elle Keki");
    await homeOwn(p.saleItemId, 90);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_000, 0]);
    const id = siteItem("Elle Keki");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.ok(!res.ok && has(res.error, "Ana Köşk", "(90 ₺)", "(95 ₺)", "satmaya devam"), JSON.stringify(res));
    assert.equal((await productOf(p.id)).siteMenuId, null, "bağlanmadı");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_000, 0], "Tuzla 90 ₺'den satmaya devam eder");
    assert.deepEqual(await kasa("marina", p.saleItemId), [9_500, 0]);
    assert.equal(posts.length, 0, "siteye istek gitmez");
  });

  test("(a) Tuzla: Sitede aç ve bağla sitenin fiyatı 95 ₺ ile reddedilir (kalem sitede açılmaz); 90 ₺ ile açılır ve bağlanır, Tuzla 90 ₺'de kalır", async () => {
    const p = await panelProduct("Elle Çörek");
    await homeOwn(p.saleItemId, 90);
    const no = await openOnSite(p.id, "Elle Çörek");
    assert.equal(no.ok, false, JSON.stringify(no));
    assert.ok(!no.ok && has(no.error, "Ana Köşk", "(90 ₺)", "(95 ₺)"), JSON.stringify(no));
    assert.equal(posts.length, 0, "kalem sitede açılmadı");
    const yes = await siteActions.openExistingOnSite({ requestId: crypto.randomUUID(), productId: p.id, siteName: "Elle Çörek", categoryKey: "espresso", priceMinor: 9_000, priceMinorL: 0, taxRatePct: null, onMenu: true });
    assert.ok(yes.ok && yes.data.status === "linked", JSON.stringify(yes));
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_000, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [9_000, 0], "Yan Şube tabanı izliyordu: sitenin fiyatını alır");
  });

  test("(a) Tuzla'nın elle girilmiş fiyatı sitenin fiyatına eşitse (90 ₺) bağlanır, Tuzla'nın fiyatı değişmez", async () => {
    const p = await panelProduct("Eşit Elle Keki");
    await homeOwn(p.saleItemId, 90);
    const id = siteItem("Eşit Elle Keki");
    site.get(id)!.priceMinor = 9_000;
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_000, 0]);
  });

  test("(a) Tuzla elle fiyatı yoksa sitenin tabanını alır (panel tabanı 95 ₺, site 100 ₺)", async () => {
    const p = await panelProduct("Tabanlı Keki");
    const id = siteItem("Tabanlı Keki");
    site.get(id)!.priceMinor = 10_000;
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [10_000, 0]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [10_000, 0]);
  });

  test("(a) Yan Şube: elle girilmiş fiyatı (90 ₺) bağlanınca korunur (sitede kendi satırı); Tuzla sitenin 95 ₺'sini alır", async () => {
    const p = await panelProduct("Yan Elle Keki", { own: { M: 90 } });
    const id = siteItem("Yan Elle Keki");
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(await kasa("marina", p.saleItemId), [9_000, 0]);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
  });

  test("(a) Öneriler: Tuzla'nın elle fiyatı farklı olan ürün atlanır (nedeniyle), öbürü bağlanır", async () => {
    const own = await panelProduct("Öneri Elle");
    await homeOwn(own.saleItemId, 90);
    const plain = await panelProduct("Öneri Düz");
    const a = siteItem("Öneri Elle");
    const b = siteItem("Öneri Düz");
    const res = await siteActions.linkSuggestedProducts([
      { productId: own.id, siteMenuId: a, slot: "M" },
      { productId: plain.id, siteMenuId: b, slot: "M" },
    ]);
    assert.ok(res.ok && res.data.linked === 1 && res.data.skipped.length === 1 && /Ana Köşk/.test(res.data.skipped[0].reason), JSON.stringify(res));
    assert.equal((await productOf(own.id)).siteMenuId, null);
    assert.deepEqual(await kasa("tuzla", own.saleItemId), [9_000, 0]);
  });
  // Bölünmeden sonra M'nin bağı kalkıp kalan L'nin kalemine geri katılması (bağlantıyı kaldır ya da site kalemi silinip
  // eşitleme): satırlar iki boy biçimine döner, iki şube bağlamadan önceki M ve L'sine döner (sale-items.ts › restoreLoneLPrices)
  for (const how of ["Bağlantıyı kaldır", "site kalemi silindi"] as const) {
    const undo = async (productId: number, siteMenuId: string) => {
      if (how === "Bağlantıyı kaldır") {
        const u = await siteActions.unlinkProductFromSite(productId);
        assert.equal(u.ok, true, JSON.stringify(u));
      } else {
        site.delete(siteMenuId);
        assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
      }
      assert.equal((await productOf(productId)).siteMenuId, null, "M'nin bağı kalktı");
    };

    test(`(b) Yan Şube: bölünmeden sonra ${how}: M kalan L'nin kalemine döner, Yan Şube M 120 ₺ ve L 140 ₺ satar; Tuzla 95 ve 110 ₺`, async () => {
      const name = `Dönen Mocha ${how}`;
      const p = await panelProduct(name, { L: 110, own: { M: 120, L: 140 } });
      const id = siteItem(name, 11_500);
      const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
      assert.equal(res.ok, true, JSON.stringify(res));
      assert.deepEqual(await kasa("marina", p.saleItemId), [14_000, 0], "bölünmede L 140 ₺");
      await undo(p.id, id);
      const si = (await productOf(p.id)).saleItemId!;
      assert.equal(si, p.saleItemId, "M, L'nin kalemine döndü");
      assert.equal((await productOf(p.idL!)).saleItemId, si);
      assert.deepEqual(await kasa("marina", si), [12_000, 14_000], "Yan Şube: M 120 ₺, L 140 ₺ (M'ye L'nin fiyatı geçmez)");
      assert.deepEqual(await kasa("tuzla", si), [9_500, 11_000], "Tuzla: tabanlar");
    });

    test(`(b) Yan Şube'nin yalnız M'si kendi fiyatı: bölünmeden sonra ${how}: Yan Şube M 120 ₺'de kalır, L tabanı (110 ₺) izler`, async () => {
      const name = `Dönen Latte ${how}`;
      const p = await panelProduct(name, { L: 110, own: { M: 120 } });
      const id = siteItem(name, 11_500);
      const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
      assert.equal(res.ok, true, JSON.stringify(res));
      await undo(p.id, id);
      const si = (await productOf(p.id)).saleItemId!;
      assert.deepEqual(await kasa("marina", si), [12_000, 11_000], "Yan Şube: M sitedeki son fiyatı 120 ₺, L taban");
      assert.deepEqual(await kasa("tuzla", si), [9_500, 11_000]);
    });

    test(`(b) Tuzla: elle M 95 ₺ ve L 100 ₺; bölünmeden sonra ${how}: Tuzla M 95 ₺ ve L 100 ₺ satar; Yan Şube tabanlar`, async () => {
      const name = `Dönen Çay ${how}`;
      const p = await panelProduct(name, { L: 110 });
      await homeOwn(p.saleItemId, 95, 100);
      const id = siteItem(name, 11_500);
      const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
      assert.equal(res.ok, true, JSON.stringify(res));
      assert.deepEqual(await kasa("tuzla", p.saleItemId), [10_000, 0], "bölünmede L 100 ₺");
      await undo(p.id, id);
      const si = (await productOf(p.id)).saleItemId!;
      assert.equal(si, p.saleItemId);
      assert.deepEqual(await kasa("tuzla", si), [9_500, 10_000], "Tuzla: M 95 ₺, L 100 ₺ (M'ye L'nin fiyatı geçmez)");
      assert.deepEqual(await kasa("marina", si), [9_500, 11_000], "Yan Şube: tabanlar");
    });
  }

  test("(b) L'si tek başına açılmış kaleme M eklenince Yan Şube'nin L fiyatı (140 ₺) L'de kalır, M tabandan (95 ₺) satar; Tuzla'nın elle L'si (100 ₺) de L'de", async () => {
    const made = await productActions.createProduct({ name: "Yalnız L Çay", size: "L", categoryId: category, price: 110, branches: ["tuzla", "marina"] });
    assert.equal(made.ok, true, JSON.stringify(made));
    const [l] = await db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "Yalnız L Çay"));
    const si = l.saleItemId!;
    for (const [branchId, M] of [["marina", 140], ["tuzla", 100]] as const) {
      const w = await branchActions.setPanelBranchPrice({ saleItemId: si, branchId, effectiveFrom: new Date().toISOString(), M, immediate: true });
      assert.equal(w.ok, true, JSON.stringify(w));
    }
    assert.deepEqual(await kasa("marina", si), [14_000, 0]);
    assert.deepEqual(await kasa("tuzla", si), [10_000, 0]);
    const m = await productActions.createProduct({ name: "Yalnız L Çay", size: "M", categoryId: category, price: 95, branches: ["tuzla", "marina"] });
    assert.equal(m.ok, true, JSON.stringify(m));
    const rows = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "Yalnız L Çay"));
    assert.ok(rows.every((r) => r.saleItemId === si), "M, L'nin kalemine katıldı");
    assert.deepEqual(await kasa("marina", si), [9_500, 14_000], "Yan Şube: L 140 ₺ L'de kalır");
    assert.deepEqual(await kasa("tuzla", si), [9_500, 10_000], "Tuzla: L 100 ₺ L'de kalır");
  });

  test("(a) şubeye eklenirken yazılan sabitleme satırı (tabana eşit) elle fiyat sayılmaz: Tuzla sitedeki 100 ₺'yi alır; Yan Şube değişmez", async () => {
    const p = await panelProduct("Sonradan Tuzla Keki", { branches: ["marina"] });
    const add = await branchActions.setProductBranch({ productId: p.id, branchId: "tuzla", onMenu: true });
    assert.equal(add.ok, true, JSON.stringify(add));
    const pins = await db
      .select({ createdBy: s.saleItemBranchPrices.createdBy, priceMinor: s.saleItemBranchPrices.priceMinor })
      .from(s.saleItemBranchPrices)
      .where(sql`${s.saleItemBranchPrices.saleItemId} = ${p.saleItemId} and ${s.saleItemBranchPrices.branchId} = 'tuzla'`);
    assert.ok(pins.some((x) => /şubeye eklenirken/.test(x.createdBy ?? "") && x.priceMinor === 9_500), JSON.stringify(pins));
    const { linkPricePreview } = await import("../src/server/site-menu/link-prices");
    assert.equal((await linkPricePreview(db, p.id, "tuzla", Date.now()))?.home, null, "önizleme de elle fiyat görmez");
    posts.length = 0;
    const id = siteItem("Sonradan Tuzla Keki");
    site.get(id)!.priceMinor = 10_000;
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [10_000, 0], "Tuzla sitenin fiyatını aldı");
    assert.deepEqual(await kasa("marina", p.saleItemId), [10_000, 0], "Yan Şube tabanı izliyordu: sitenin tabanı");
  });

  test("(a) şubeye eklenirken yazılan sabitleme satırı tabandan farklıysa (taban sonra değişti) şubenin kendi fiyatıdır: bağlanmaz, Tuzla 95 ₺'de kalır", async () => {
    const p = await panelProduct("Sabit Tuzla Keki", { branches: ["marina"] });
    const add = await branchActions.setProductBranch({ productId: p.id, branchId: "tuzla", onMenu: true });
    assert.equal(add.ok, true, JSON.stringify(add));
    await db.update(s.products).set({ price: 97 }).where(eq(s.products.id, p.id));
    posts.length = 0;
    const id = siteItem("Sabit Tuzla Keki");
    site.get(id)!.priceMinor = 10_000;
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.equal((await productOf(p.id)).siteMenuId, null);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0]);
  });

  test("toplu önizleme: Eşleştirme seçili önerilerden kalkacak ileri tarihli satırları bağlamadan önce bilir (bölünecek kalemde bağlanan boyun planı)", async () => {
    const { futurePlanGroups } = await import("../src/server/site-menu/link-prices");
    const { bulkDroppedPlans } = await import("../src/lib/site-menu/link-prices");
    const one = await panelProduct("Toplu Yarın Keki", { own: { M: 120 } });
    const w = await branchActions.setPanelBranchPrice({ saleItemId: one.saleItemId, branchId: "marina", effectiveFrom: tomorrow(), M: 130 });
    assert.equal(w.ok, true, JSON.stringify(w));
    const two = await panelProduct("Toplu Yarın Mocha", { L: 110 });
    const w2 = await branchActions.setPanelBranchPrice({ saleItemId: two.saleItemId, branchId: "tuzla", effectiveFrom: tomorrow(), M: 100, L: 115 });
    assert.equal(w2.ok, true, JSON.stringify(w2));
    const groups = (await futurePlanGroups(db)).filter((g) => g.rowIds.some((r) => [one.id, two.id, two.idL].includes(r)));
    assert.equal(groups.length, 2);
    const a = siteItem("Toplu Yarın Keki");
    const b = siteItem("Toplu Yarın Mocha", 11_000);
    assert.deepEqual(
      bulkDroppedPlans(groups, [{ productId: one.id, siteMenuId: a }]).map((x) => [x.branchName, x.priceMinor]),
      [["Yan Şube", 13_000]],
      "Yan Şube'nin yarınki satırı kalkar",
    );
    assert.deepEqual(
      bulkDroppedPlans(groups, [{ productId: two.id, siteMenuId: b }]).map((x) => [x.branchName, x.slot, x.priceMinor]),
      [["Ana Köşk", "M", 10_000]],
      "yalnız M: kalem bölünür, Tuzla'nın satırı kalır; M'nin yarınki 100 ₺'si uygulanmaz",
    );
    assert.deepEqual(
      bulkDroppedPlans(groups, [
        { productId: two.id, siteMenuId: b },
        { productId: two.idL!, siteMenuId: b },
      ]).map((x) => [x.branchName, x.priceMinor, x.priceMinorL]),
      [["Ana Köşk", 10_000, 11_500]],
      "iki boy birlikte: Tuzla'nın yarınki satırı kalkar",
    );
  });

  test("önizleme: ürün kartı Tuzla'nın elle fiyatını (90 ₺) ve ileri tarihli satırları (Yan Şube yarın 130 ₺) bağlamadan önce bilir; bölünecek kalemde ileri tarihli satır kalkmaz", async () => {
    const { linkPricePreview } = await import("../src/server/site-menu/link-prices");
    const p = await panelProduct("Önizleme Keki", { own: { M: 120 } });
    await homeOwn(p.saleItemId, 90);
    const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: tomorrow(), M: 130 });
    assert.equal(w.ok, true, JSON.stringify(w));
    const pre = await linkPricePreview(db, p.id, "tuzla", Date.now());
    assert.deepEqual(pre?.home, { name: "Ana Köşk", own: [{ productId: p.id, minor: 9_000 }] });
    assert.deepEqual(pre?.plans.map((x) => [x.branchName, x.priceMinor]), [["Yan Şube", 13_000]]);
    assert.equal(pre?.alone, true);
    const two = await panelProduct("Önizleme Mocha", { L: 110 });
    const pre2 = await linkPricePreview(db, two.id, "tuzla", Date.now());
    assert.deepEqual(pre2, { home: null, plans: [], split: [], alone: false });
  });

  // ------------------------------------------------------------------ İkinci inceleme (#410): tek L'nin satırları her yolda tek boy biçiminde

  /** Kalemin şube satırlarından boylar birleşirken yazılanlar (sale-items.ts › joinActor) */
  const joinRows = async (saleItemId: number) =>
    db
      .select({ createdBy: s.saleItemBranchPrices.createdBy })
      .from(s.saleItemBranchPrices)
      .where(sql`${s.saleItemBranchPrices.saleItemId} = ${saleItemId} and ${s.saleItemBranchPrices.createdBy} like '%(boylar birleşirken)'`);
  const revOf = async (saleItemId: number) => (await db.select({ rev: s.saleItems.rev }).from(s.saleItems).where(eq(s.saleItems.id, saleItemId)))[0].rev;
  /** Ürünün adını değiştirir ve kalemini eşitler (Ürünler › ürün kartındaki ad değişikliğinin kalem tarafı) */
  const rename = async (productId: number, name: string) =>
    db.transaction(async (tx) => {
      await tx.update(s.products).set({ name }).where(eq(s.products.id, productId));
      await saleItems.syncSaleItems(tx, [productId]);
    });

  test("(b) bu sürümden önce bölünmüş kalem (satırlar iki boy biçiminde, Yan Şube {120, 140}): M'nin bağı kalkınca L'nin 140 ₺'si silinmez, Yan Şube 120/140", async () => {
    const p = await panelProduct("Eski Bölünme", { L: 110, own: { M: 120, L: 140 } });
    const id = siteItem("Eski Bölünme", 11_500);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    // Eski sürümün bölünmesi satırları çevirmezdi
    await db.execute(sql`update sale_item_branch_prices set price_minor = 12000, price_minor_l = 14000 where sale_item_id = ${p.saleItemId} and branch_id = 'marina'`);
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.equal(u.ok, true, JSON.stringify(u));
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M, L'nin kalemine döndü");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000], "Yan Şube: M 120 ₺, L 140 ₺");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 11_000]);
  });

  test("(b) M silinince kalan L Yan Şube'de 140 ₺'de satar (120 ₺ değil); aynı adla yeni M açılınca M tabandan (95 ₺), L 140 ₺", async () => {
    const p = await panelProduct("Silinen M Mocha", { L: 110, own: { M: 120, L: 140 } });
    const del = await productActions.deleteProduct(p.id);
    assert.equal(del.ok, true, JSON.stringify(del));
    assert.deepEqual(await kasa("marina", p.saleItemId), [14_000, 0], "Yan Şube: L 140 ₺");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [11_000, 0]);
    const m = await productActions.createProduct({ name: "Silinen M Mocha", size: "M", categoryId: category, price: 95, branches: ["tuzla", "marina"] });
    assert.equal(m.ok, true, JSON.stringify(m));
    const rows = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "Silinen M Mocha"));
    assert.ok(rows.every((r) => r.saleItemId === p.saleItemId), "yeni M, L'nin kalemine katıldı");
    assert.deepEqual(await kasa("marina", p.saleItemId), [9_500, 14_000], "Yan Şube: M taban, L 140 ₺");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 11_000]);
  });

  test("(b) M'nin adı değişip kalemden çıkınca kalan L Yan Şube'de 140 ₺'de; adı geri dönünce M kaleme katılır, L yine 140 ₺, M 120 ₺ (11b N3: M şube fiyatını yeni kalemine götürür)", async () => {
    const p = await panelProduct("Adı Dönen Mocha", { L: 110, own: { M: 120, L: 140 } });
    await rename(p.id, "Adı Dönen Mocha Yeni");
    assert.notEqual((await productOf(p.id)).saleItemId, p.saleItemId, "M başka kaleme geçti");
    assert.deepEqual(await kasa("marina", p.saleItemId), [14_000, 0], "Yan Şube: L 140 ₺");
    await rename(p.id, "Adı Dönen Mocha");
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M geri katıldı");
    const [m, l] = await kasa("marina", p.saleItemId);
    assert.equal(l, 14_000, "Yan Şube: L 140 ₺ (M'ye geçmedi)");
    assert.equal(m, 12_000, "Yan Şube: M 120 ₺ (ara kalemine götürdüğü fiyat; tabana düşmez)");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 11_000], "Tuzla tabanlar");
  });

  test("(b) bağla-kaldır döngüsü (yalnız M'si kendi fiyatı): üç döngüde fiyatlar sabit, boylar birleşirken yazılan satır birikmez, her dönüşte rev artar", async () => {
    const p = await panelProduct("Döngü Latte", { L: 110, own: { M: 120 } });
    const id = siteItem("Döngü Latte", 11_500);
    let rev = await revOf(p.saleItemId);
    for (let i = 0; i < 3; i++) {
      const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
      assert.equal(res.ok, true, JSON.stringify(res));
      assert.deepEqual(await kasa("marina", p.saleItemId), [11_000, 0], `döngü ${i + 1}: bölünmede L taban`);
      const u = await siteActions.unlinkProductFromSite(p.id);
      assert.equal(u.ok, true, JSON.stringify(u));
      assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 11_000], `döngü ${i + 1}: Yan Şube M 120 ₺, L taban`);
      assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 11_000]);
      assert.ok((await joinRows(p.saleItemId)).length <= 1, `döngü ${i + 1}: en çok bir birleşme satırı`);
      const now = await revOf(p.saleItemId);
      assert.ok(now > rev, `döngü ${i + 1}: rev ${rev} → ${now}`);
      rev = now;
    }
    assert.ok((await joinRows(p.saleItemId)).every((r) => r.createdBy === "laffogato.net (boylar birleşirken)"));
  });

  test("(b) sitede planlanmış ileri tarihli Yan Şube M fiyatı (yarın 130 ₺) bağ kalkınca da uygulanır; L 140 ₺'de kalır", async () => {
    const p = await panelProduct("Planlı Dönüş", { L: 110, own: { M: 120, L: 140 } });
    const id = siteItem("Planlı Dönüş", 11_500);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const when = tomorrow();
    branchPrices.push({ id, branch: "marina", priceMinor: 13_000, priceMinorL: 0, effectiveFrom: when, createdAt: new Date().toISOString(), actor: "Sitede" });
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.equal(u.ok, true, JSON.stringify(u));
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000], "bugün");
    const later = (await saleItems.loadBranchMenu("marina", new Date(Date.parse(when) + 3_600_000))).items.find((x) => x.id === p.saleItemId);
    assert.deepEqual([later?.priceMinor, later?.priceMinorL], [13_000, 14_000], "yarın: M sitenin planladığı 130 ₺, L 140 ₺");
  });

  test("toplu bağlama: iki boy ayrı site kalemlerine bağlanınca önizleme ve sunucu aynı satırı söyler (kalem bağ alır, Tuzla'nın yarınki satırı kalkar); yalnız M bağlanınca da ikisi aynı", async () => {
    const { futurePlanGroups } = await import("../src/server/site-menu/link-prices");
    const { bulkDroppedPlans, droppedPlansText } = await import("../src/lib/site-menu/link-prices");
    for (const both of [true, false]) {
      const name = both ? "Ayrı Kalem Mocha" : "Yarım Kalem Mocha";
      const p = await panelProduct(name, { L: 110 });
      const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "tuzla", effectiveFrom: tomorrow(), M: 100, L: 115 });
      assert.equal(w.ok, true, JSON.stringify(w));
      const a = siteItem(`${name} Küçük`);
      const b = siteItem(`${name} Büyük`);
      const links = [{ productId: p.id, siteMenuId: a, slot: "M" as const }, ...(both ? [{ productId: p.idL!, siteMenuId: b, slot: "M" as const }] : [])];
      const preview = bulkDroppedPlans(await futurePlanGroups(db), links);
      assert.ok(preview.length > 0, JSON.stringify(preview));
      assert.equal(preview.some((x) => x.slot), !both, both ? "iki boy: satırın kendisi kalkar" : "yalnız M: M'nin planı");
      const res = await siteActions.linkSuggestedProducts(links);
      assert.equal(res.ok, true, JSON.stringify(res));
      assert.ok(res.ok && res.data.linked === links.length, JSON.stringify(res));
      assert.equal(res.ok ? res.data.plansDropped : null, droppedPlansText(preview), "sunucunun iletisi önizlemeyle aynı");
    }
  });

  test("(a) Tuzla'nın elle M'si (90 → 95 ₺, tabana eşit) şubeden çıkarılıp geri eklenince sabitleme satırına kopyalansa da elle fiyattır: önizleme görür, site 100 ₺ ile bağlanmaz", async () => {
    const { linkPricePreview } = await import("../src/server/site-menu/link-prices");
    const p = await panelProduct("Çıkar Ekle Keki", { L: 110 });
    await homeOwn(p.saleItemId, 90);
    await new Promise((r) => setTimeout(r, 1_100));
    await homeOwn(p.saleItemId, 95);
    for (const onMenu of [false, true]) {
      const r = await branchActions.setProductBranch({ productId: p.id, branchId: "tuzla", onMenu });
      assert.equal(r.ok, true, JSON.stringify(r));
    }
    const pins = await db
      .select({ createdBy: s.saleItemBranchPrices.createdBy })
      .from(s.saleItemBranchPrices)
      .where(sql`${s.saleItemBranchPrices.saleItemId} = ${p.saleItemId} and ${s.saleItemBranchPrices.branchId} = 'tuzla'`);
    assert.ok(pins.some((x) => /şubeye eklenirken/.test(x.createdBy ?? "")), JSON.stringify(pins));
    const pre = await linkPricePreview(db, p.id, "tuzla", Date.now());
    assert.deepEqual(pre?.home?.own, [{ productId: p.id, minor: 9_500 }], "önizleme Tuzla'nın elle M'sini görür");
    posts.length = 0;
    const id = siteItem("Çıkar Ekle Keki", 11_500);
    site.get(id)!.priceMinor = 10_000;
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: id, slot: "M" });
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.equal((await productOf(p.id)).siteMenuId, null);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 11_000], "Tuzla 95 ₺'de kalır");
  });

  // ------------------------------------------------------------------ Üçüncü inceleme (#410) küçükleri: KALANLAR §4 11b

  /** Şubenin `when` anından bir saat sonraki fiyatı (kasanın menü ucunun okuması): [M ya da tek, L] */
  const at = async (branch: string, saleItemId: number, when: string) => {
    const i = (await saleItems.loadBranchMenu(branch, new Date(Date.parse(when) + 3_600_000))).items.find((x) => x.id === saleItemId);
    assert.ok(i, `${branch} menüsünde kalem ${saleItemId} var`);
    return [i.priceMinor, i.priceMinorL];
  };
  /** Sitede kalemin şube satırı (planlı da olabilir), ardından eşitleme */
  const sitePlan = async (id: string, branch: string, priceMinor: number | null, priceMinorL: number, effectiveFrom: string) => {
    branchPrices.push({ id, branch, priceMinor, priceMinorL, effectiveFrom, createdAt: new Date().toISOString(), actor: "Sitede" });
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
  };
  /** Ürünün boyunu değiştirir ve kalemini eşitler (ürün kartındaki boy değişikliğinin kalem tarafı) */
  const setSize = async (productId: number, size: "M" | "L" | "Tek") =>
    db.transaction(async (tx) => {
      await tx.update(s.products).set({ size }).where(eq(s.products.id, productId));
      await saleItems.syncSaleItems(tx, [productId], { by: "Boy Değiştiren" });
    });
  const futureSources = async (saleItemId: number) =>
    (
      await db
        .select({ source: s.saleItemBranchPrices.source })
        .from(s.saleItemBranchPrices)
        .where(sql`${s.saleItemBranchPrices.saleItemId} = ${saleItemId} and ${s.saleItemBranchPrices.effectiveFrom} > now()`)
    ).map((r) => r.source);

  test("(11b N1) bölünmeden sonra M'nin bağı kalkar (sitede X için yarın Yan Şube M 130 planı, bugün taban); iki boy birlikte satırı olmayan Y'ye bağlanınca yarın Yan Şube Y'nin fiyatından satar, planlı satır kalkar ve önizleme de sonuç da söyler", async () => {
    const { linkPricePreview, futurePlanGroups } = await import("../src/server/site-menu/link-prices");
    const { bulkDroppedPlans, droppedPlansText } = await import("../src/lib/site-menu/link-prices");
    const p = await panelProduct("N1 Bölünen Mocha", { L: 110 });
    const x = siteItem("N1 Bölünen Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 0, when);
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.equal(u.ok, true, JSON.stringify(u));
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M, L'nin kalemine döndü");
    assert.deepEqual(await at("marina", p.saleItemId, when), [13_000, 11_000], "bağ kalkınca sitenin planı panelde sürer (yarın M 130)");
    // Birleşme satırı bağsız kalemin, panelin satırıdır: önizlemeler sayar, Fiyatlar › Şube fiyatı'ndan iptal edilebilir
    assert.deepEqual(await futureSources(p.saleItemId), ["panel"], "ileri tarihli birleşme satırı panelin");
    const pre = await linkPricePreview(db, p.id, "tuzla", Date.now());
    assert.deepEqual(pre?.plans.map((x) => [x.branchName, x.priceMinor]), [["Yan Şube", 13_000]], "önizleme yarınki satırı bilir");
    const y = siteItem("N1 Bölünen Mocha Y", 11_500);
    const links = [
      { productId: p.id, siteMenuId: y, slot: "M" as const },
      { productId: p.idL!, siteMenuId: y, slot: "L" as const },
    ];
    const preview = bulkDroppedPlans(await futurePlanGroups(db), links);
    assert.deepEqual(preview.map((x) => [x.branchName, x.priceMinor]), [["Yan Şube", 13_000]], "toplu önizleme de bilir");
    const rev = await revOf(p.saleItemId);
    const res = await siteActions.linkSuggestedProducts(links);
    assert.ok(res.ok && res.data.linked === 2, JSON.stringify(res));
    const si = (await productOf(p.id)).saleItemId!;
    assert.equal((await productOf(p.idL!)).saleItemId, si);
    assert.deepEqual(await at("marina", si, when), [9_500, 11_500], "yarın Yan Şube Y'nin fiyatından (130 ₺ değil)");
    assert.deepEqual(await at("tuzla", si, when), [9_500, 11_500], "Tuzla Y'nin fiyatı");
    assert.deepEqual(await futureRows(si), [], "planlı satır kalktı");
    const text = res.ok ? res.data.plansDropped : null;
    assert.ok(has(text, "1 ileri tarihli şube fiyatı kalktı", "Yan Şube", "130 ₺"), String(text));
    assert.equal(text, droppedPlansText(preview), "sunucunun iletisi önizlemeyle aynı");
    assert.ok((await revOf(si)) > rev, "kalemin rev'i arttı (kasa görür)");
  });

  test("(11b N1) bölünmeden sonra bağı kalkan M'nin ileri tarihli birleşme satırı Fiyatlar › Şube fiyatı'ndan iptal edilebilir; Tuzla değişmez", async () => {
    const p = await panelProduct("N1 İptal Mocha", { L: 110 });
    const x = siteItem("N1 İptal Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 0, when);
    assert.equal((await siteActions.unlinkProductFromSite(p.id)).ok, true);
    const rev = await saleItems.loadBranchMenu("marina").then((m) => m.items.find((i) => i.id === p.saleItemId)!.rev);
    const c = await branchActions.cancelPanelBranchPriceRow({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: when });
    assert.equal(c.ok, true, JSON.stringify(c));
    assert.deepEqual(await at("marina", p.saleItemId, when), [9_500, 11_000], "yarın Yan Şube tabanla");
    assert.deepEqual(await at("tuzla", p.saleItemId, when), [9_500, 11_000], "Tuzla değişmez");
    const after = (await saleItems.loadBranchMenu("marina")).items.find((i) => i.id === p.saleItemId)!.rev;
    assert.ok(after > rev, "Yan Şube kasasının gördüğü rev arttı");
  });

  test("(11b N1) tek boylu ürünün bağı kalkar (sitede X için yarın Yan Şube 130 planı, bugün taban); satırı olmayan Y'ye bağlanınca yarın Yan Şube Y'nin fiyatından satar; önizleme ve sonuç söyler", async () => {
    const { linkPricePreview } = await import("../src/server/site-menu/link-prices");
    const p = await panelProduct("N1 Tek Keki");
    const x = siteItem("N1 Tek Keki X");
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 0, when);
    assert.equal((await siteActions.unlinkProductFromSite(p.id)).ok, true);
    const si0 = (await productOf(p.id)).saleItemId!;
    const pre = await linkPricePreview(db, p.id, "tuzla", Date.now());
    assert.deepEqual(pre?.plans.map((x) => [x.branchName, x.priceMinor]), [["Yan Şube", 13_000]], "önizleme sitenin bıraktığı yarınki satırı da sayar");
    const y = siteItem("N1 Tek Keki Y");
    site.get(y)!.priceMinor = 10_000;
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: y, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const si = (await productOf(p.id)).saleItemId!;
    assert.equal(si, si0, "kalem bağ aldı");
    assert.deepEqual(await at("marina", si, when), [10_000, 0], "yarın Yan Şube Y'nin fiyatı (130 ₺ değil)");
    assert.deepEqual(await at("tuzla", si, when), [10_000, 0]);
    assert.deepEqual(await futureRows(si), [], "X'in planı kalktı");
    assert.ok(has(res.ok ? res.data.plansDropped : null, "1 ileri tarihli şube fiyatı kalktı", "Yan Şube", "130 ₺"), JSON.stringify(res));
  });

  test("(11b N1, N2) tek boylu ürünün bağı kalkıp aynı X'e yeniden bağlanınca sitenin planı (yarın 130) yine uygulanır; 'kalktı' denmez, önizleme de söylemez", async () => {
    const { linkPricePreview, futurePlanGroups } = await import("../src/server/site-menu/link-prices");
    const { bulkDroppedPlans, linkPreviewNotes } = await import("../src/lib/site-menu/link-prices");
    const p = await panelProduct("N1 Aynı Keki");
    const x = siteItem("N1 Aynı Keki X");
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 0, when);
    assert.equal((await siteActions.unlinkProductFromSite(p.id)).ok, true);
    const pre = await linkPricePreview(db, p.id, "tuzla", Date.now());
    assert.ok(pre, "önizleme var");
    const y = siteItem("N1 Aynı Keki Y");
    assert.deepEqual(linkPreviewNotes(pre, [{ productId: p.id, siteMinor: 9_500, target: `${x}:M` }], false), [], "aynı kaleme: uyarı yok");
    assert.equal(linkPreviewNotes(pre, [{ productId: p.id, siteMinor: 9_500, target: `${y}:M` }], false).length, 1, "başka kaleme: kalkar uyarısı");
    const groups = await futurePlanGroups(db);
    assert.deepEqual(bulkDroppedPlans(groups, [{ productId: p.id, siteMenuId: x, slot: "M" }]), [], "toplu önizleme: aynı kaleme söz yok");
    assert.equal(bulkDroppedPlans(groups, [{ productId: p.id, siteMenuId: y, slot: "M" }]).length, 1);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.ok ? res.data.plansDropped : "?", null, "iletide kalkan satır yok");
    const si = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(await at("marina", si, when), [13_000, 0], "yarın Yan Şube sitenin planıyla 130 ₺");
    assert.deepEqual(await at("tuzla", si, when), [9_500, 0]);
  });

  test("(11b N2) sitede bağlıyken Yan Şube M için yarın 'tabana dön' planı; bağ kalkıp M yine aynı kaleme bağlanınca 'uygulanmayacak' denmez (sitenin planı uygulanır); başka kaleme bağlanacaksa önizleme söyler", async () => {
    const { linkPricePreview, futurePlanGroups } = await import("../src/server/site-menu/link-prices");
    const { bulkDroppedPlans, linkPreviewNotes } = await import("../src/lib/site-menu/link-prices");
    const p = await panelProduct("N2 Taban Mocha", { L: 110, own: { M: 120, L: 140 } });
    const x = siteItem("N2 Taban Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", null, 0, when);
    assert.equal((await siteActions.unlinkProductFromSite(p.id)).ok, true);
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000]);
    assert.deepEqual(await at("marina", p.saleItemId, when), [9_500, 14_000], "yarın M sitenin planıyla tabana, L 140");
    const pre = await linkPricePreview(db, p.id, "tuzla", Date.now());
    assert.ok(pre?.split.length, "bölünmede M'nin planı hesaplanır");
    const y = siteItem("N2 Taban Mocha Y", 11_500);
    assert.deepEqual(linkPreviewNotes(pre, [{ productId: p.id, siteMinor: 9_500, target: `${x}:M` }], false), [], "aynı kaleme: uyarı yok");
    assert.equal(linkPreviewNotes(pre, [{ productId: p.id, siteMinor: 9_500, target: `${y}:M` }], false).length, 1, "başka kaleme: uygulanmaz uyarısı");
    const groups = await futurePlanGroups(db);
    assert.deepEqual(bulkDroppedPlans(groups, [{ productId: p.id, siteMenuId: x, slot: "M" }]), []);
    assert.equal(bulkDroppedPlans(groups, [{ productId: p.id, siteMenuId: y, slot: "M" }]).length, 1);
    const res = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.ok ? res.data.plansDropped : "?", null, "iletide 'uygulanmayacak' yok");
    const siM = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(await at("marina", siM, when), [9_500, 0], "yarın bağlı M sitenin planıyla taban");
    assert.deepEqual(await at("marina", p.saleItemId, when), [14_000, 0], "kalan L yarın da 140");
    assert.deepEqual(await at("tuzla", p.saleItemId, when), [11_000, 0], "Tuzla L 110");
  });

  test("(11b N3) M'nin boyu Tek yapılıp yeni kaleme çıkar, sonra M'ye döner: Yan Şube M 120 ve L 140, yarınki planı 125/145; Tuzla'nın elle 100/105'i ayrı; her adımda rev artar", async () => {
    const p = await panelProduct("N3 Boy Mocha", { L: 110, own: { M: 120, L: 140 } });
    await homeOwn(p.saleItemId, 100, 105);
    const when = tomorrow();
    const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: when, M: 125, L: 145 });
    assert.equal(w.ok, true, JSON.stringify(w));
    let rev = await revOf(p.saleItemId);
    await setSize(p.id, "Tek");
    const si = (await productOf(p.id)).saleItemId!;
    assert.notEqual(si, p.saleItemId, "M yeni kaleme çıktı");
    assert.ok((await revOf(p.saleItemId)) > rev, "kalan L'nin kaleminde rev arttı");
    rev = await revOf(p.saleItemId);
    assert.deepEqual(await kasa("marina", p.saleItemId), [14_000, 0], "kalan L Yan Şube'de 140");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [10_500, 0], "kalan L Tuzla'da 105");
    // Yeni kalem şube fiyatlarını götürdü (şube üyeliğini de devralır: DP3); satırları dönüşte okunur
    const carried = await db
      .select({ branchId: s.saleItemBranchPrices.branchId, priceMinor: s.saleItemBranchPrices.priceMinor, priceMinorL: s.saleItemBranchPrices.priceMinorL, source: s.saleItemBranchPrices.source })
      .from(s.saleItemBranchPrices)
      .where(eq(s.saleItemBranchPrices.saleItemId, si));
    assert.deepEqual(
      carried.map((r) => [r.branchId, r.priceMinor, r.priceMinorL, r.source]).sort(),
      [
        ["marina", 12_000, 0, "panel"],
        ["marina", 12_500, 0, "panel"],
        ["tuzla", 10_000, 0, "panel"],
      ],
    );
    await setSize(p.id, "M");
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M kaleme döndü");
    assert.ok((await revOf(p.saleItemId)) > rev, "dönüşte rev arttı");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000], "Yan Şube: M 120 (tabana düşmez), L 140");
    assert.deepEqual(await at("marina", p.saleItemId, when), [12_500, 14_500], "yarın Yan Şube 125/145");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [10_000, 10_500], "Tuzla: elle 100/105");
    assert.deepEqual(await at("tuzla", p.saleItemId, when), [10_000, 10_500]);
  });

  test("(11b N4) silme ile ad değişikliği aynı anda: ad değişikliği M'yi kalemden çıkarıp L'yi çevirdikten sonra silme L'yi ikinci kez çevirmez; Yan Şube L 140, Tuzla L 110", async () => {
    const p = await panelProduct("N4 Yarış Mocha", { L: 110, own: { M: 120, L: 140 } });
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const gotLock = new Promise<void>((r) => (locked = r));
    // Ad değişikliği menü kilidini tutar; silme ürünü okur ve kilidi bekler; ad değişikliği yazılıp işlem biter
    const renamer = db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('menu-sync'))`);
      locked();
      await held;
      await tx.update(s.products).set({ name: "N4 Yarış Mocha Yeni" }).where(eq(s.products.id, p.id));
      await saleItems.syncSaleItems(tx, [p.id]);
    });
    await gotLock;
    const deleting = productActions.deleteProduct(p.id);
    const waiting = async () =>
      Number(
        ((await db.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and wait_event = 'advisory'`)) as unknown as { n: number }[])[0].n,
      );
    for (let i = 0; i < 100 && (await waiting()) < 1; i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok((await waiting()) >= 1, "silme menü kilidini bekliyor");
    release();
    await renamer;
    const del = await deleting;
    assert.equal(del.ok, true, JSON.stringify(del));
    assert.deepEqual(await kasa("marina", p.saleItemId), [14_000, 0], "Yan Şube: L 140 (110 değil)");
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [11_000, 0], "Tuzla: L 110");
    assert.equal((await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.id, p.id))).length, 0, "M silindi");
  });

  /** Kalemi iki şubenin menüsüne koyar (yalnız üyelik, fiyat satırı yazılmaz): bağı kalkan kalem şubelerden çıkar */
  const onBothBranches = async (saleItemId: number) =>
    db.execute(
      sql`insert into sale_item_branches (sale_item_id, branch_id, on_menu, customer_menu) values (${saleItemId}, 'tuzla', true, true), (${saleItemId}, 'marina', true, true) on conflict do nothing`,
    );

  for (const first of ["M", "L"] as const) {
    test(`iki boyun da adı değişir, önce ${first}: boylar yeni adın kaleminde birleşir; Yan Şube M 120 ve L 140, yarınki planı 125/145; Tuzla'nın elle 100/105'i ayrı`, async () => {
      const name = `İki Ad ${first} Mocha`;
      const p = await panelProduct(name, { L: 110, own: { M: 120, L: 140 } });
      await homeOwn(p.saleItemId, 100, 105);
      const when = tomorrow();
      const w = await branchActions.setPanelBranchPrice({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: when, M: 125, L: 145 });
      assert.equal(w.ok, true, JSON.stringify(w));
      const [a, b] = first === "M" ? [p.id, p.idL!] : [p.idL!, p.id];
      await rename(a, `${name} Yeni`);
      const si = (await productOf(a)).saleItemId!;
      assert.notEqual(si, p.saleItemId, `${first} yeni kaleme çıktı`);
      const rev = await revOf(si);
      await rename(b, `${name} Yeni`);
      assert.equal((await productOf(b)).saleItemId, si, "öbür boy aynı kaleme katıldı");
      assert.ok((await revOf(si)) > rev, "katılınca rev arttı");
      // Ad değişikliğiyle açılan kalem eski kalemin şube üyeliğini devralır (DP3): elle şubeye konmadan iki şubede satar
      assert.deepEqual(await kasa("marina", si), [12_000, 14_000], "Yan Şube: M 120, L 140 (L tabana düşmez)");
      assert.deepEqual(await at("marina", si, when), [12_500, 14_500], "yarın Yan Şube 125/145");
      assert.deepEqual(await kasa("tuzla", si), [10_000, 10_500], "Tuzla: elle 100/105");
      assert.deepEqual(await at("tuzla", si, when), [10_000, 10_500], "Tuzla yarın da 100/105");
    });
  }

  // ------------------------------------------------------------------ Bağ çözülünce sitenin planı (#415 incelemesi)

  test("bağ çözülünce: tek boylu ürünün bağı kalkınca sitenin yarınki Yan Şube planı (130 ₺) panelin satırı olur; önizleme, sonuç ve İşlem geçmişi söyler, Fiyatlar'dan iptal edilebilir", async () => {
    const { keptPlansText } = await import("../src/lib/site-menu/link-prices");
    const p = await panelProduct("Bağı Çözülen Planlı Keki");
    const x = siteItem("Bağı Çözülen Planlı Keki X");
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 0, when);
    assert.deepEqual(await futureSources(p.saleItemId), ["site"], "bağlıyken sitenin satırı");
    const pre = await saleItems.sitePlansKeptOnUnlink(db, [p.id]);
    assert.deepEqual(pre.get(p.id)?.map((r) => [r.branchName, r.priceMinor]), [["Yan Şube", 13_000]], "önizleme yarınki planı bilir");
    const since = await lastLogId();
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.equal(u.ok, true, JSON.stringify(u));
    const text = u.ok ? u.data.plansKept : null;
    assert.ok(has(text, "Sitede planlanmış 1 ileri tarihli şube fiyatı panelde kalır", "Yan Şube", "130 ₺", "iptal"), String(text));
    assert.equal(text, keptPlansText(pre.get(p.id)!), "sonuç önizlemeyle aynı");
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "kalem aynı (bağsız kaldı)");
    assert.deepEqual(await futureSources(p.saleItemId), ["panel"], "plan panelin satırı oldu");
    const log = (await logsSince(since)).find((l) => /Site bağlantısı kaldırıldı/.test(l.action));
    assert.ok(has(log?.detail, "panelde kalır", "Yan Şube", "130 ₺"), JSON.stringify(log));
    // Bir sonraki tam çekme bağsız kaleme dokunmaz: satır panelde kalır
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    assert.deepEqual(await futureSources(p.saleItemId), ["panel"], "çekmeden sonra da panelin");
    const c = await branchActions.cancelPanelBranchPriceRow({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: when });
    assert.equal(c.ok, true, JSON.stringify(c));
    assert.deepEqual(await futureSources(p.saleItemId), [], "iptal edildi");
    assert.equal((await saleItems.sitePlansKeptOnUnlink(db, [p.id])).size, 0, "bağsız ürünün önizlemesi boş");
  });

  test("bağ çözülünce: planı olmayan üründe söz yok; iki boy aynı kaleme bağlıyken yalnız M'nin bağı kalkarsa kalem bağlı kalır, plan sitenin satırı olarak kalır, önizleme söz etmez", async () => {
    const q = await panelProduct("Bağı Çözülen Plansız Keki");
    const qx = siteItem("Bağı Çözülen Plansız Keki X");
    assert.equal((await siteActions.linkProductToSite({ productId: q.id, siteMenuId: qx, slot: "M" })).ok, true);
    const uq = await siteActions.unlinkProductFromSite(q.id);
    assert.ok(uq.ok && uq.data.plansKept === null, JSON.stringify(uq));

    const p = await panelProduct("İki Bağlı Mocha", { L: 110 });
    const x = siteItem("İki Bağlı Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    assert.equal((await siteActions.linkProductToSite({ productId: p.idL!, siteMenuId: x, slot: "L" })).ok, true);
    const si = (await productOf(p.idL!)).saleItemId!;
    assert.equal((await productOf(p.id)).saleItemId, si, "iki boy aynı bağlı kalemde");
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 14_500, when);
    assert.equal((await saleItems.sitePlansKeptOnUnlink(db, [p.id, p.idL!])).size, 0, "kalem bağlı kalacak: söz yok");
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.ok(u.ok && u.data.plansKept === null, JSON.stringify(u));
    assert.deepEqual(await futureSources(si), ["site"], "L'nin bağlı kaleminde plan sitenin");
  });

  test("bağ çözülünce: bölünmeden sonra M'nin bağı kalkıp kalan L'nin kalemine dönerken önizleme ve sonuç sitenin planını söyler", async () => {
    const p = await panelProduct("Planlı Dönen Mocha", { L: 110 });
    const x = siteItem("Planlı Dönen Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 0, when);
    const pre = await saleItems.sitePlansKeptOnUnlink(db, [p.id]);
    assert.deepEqual(pre.get(p.id)?.map((r) => [r.branchName, r.priceMinor]), [["Yan Şube", 13_000]]);
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.ok(u.ok && has(u.data.plansKept, "1 ileri tarihli şube fiyatı panelde kalır", "130 ₺"), JSON.stringify(u));
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M, L'nin kalemine döndü");
    assert.deepEqual(await at("marina", p.saleItemId, when), [13_000, 11_000], "yarın M 130 (söylendiği gibi)");
    assert.deepEqual(await futureSources(p.saleItemId), ["panel"]);
  });

  test("bağ çözülünce: site kalemi sitede silinince (çekme bağı kaldırır) sitenin planı panelin satırı olur ve iptal edilebilir", async () => {
    const p = await panelProduct("Silinen Keki");
    const x = siteItem("Silinen Keki X");
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 0, when);
    site.delete(x);
    const since = await lastLogId();
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    assert.equal((await productOf(p.id)).siteMenuId, null, "bağ kalktı");
    assert.deepEqual(await futureSources(p.saleItemId), ["panel"]);
    const log = (await logsSince(since)).find((l) => /Site bağlantısı kaldırıldı/.test(l.action));
    assert.ok(has(log?.detail, "Kalem sitede silinmiş", "panelde kalır", "Yan Şube", "130 ₺"), JSON.stringify(log));
    const c = await branchActions.cancelPanelBranchPriceRow({ saleItemId: p.saleItemId, branchId: "marina", effectiveFrom: when });
    assert.equal(c.ok, true, JSON.stringify(c));
  });

  test("bağ çözülünce: L değeri olan plan (130/145): bölünmüş kalemde M kalan L'ye dönerken söz yalnız M 130'u söyler, yarın L panelin 110'unda kalır; tek boylu ürün iki boylu site kaleminin M'sine bağlıysa söz L'yi anmaz", async () => {
    const { keptPlansText } = await import("../src/lib/site-menu/link-prices");
    const p = await panelProduct("L Planlı Dönen Mocha", { L: 110 });
    const x = siteItem("L Planlı Dönen Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 14_500, when);
    const pre = await saleItems.sitePlansKeptOnUnlink(db, [p.id]);
    assert.deepEqual(pre.get(p.id)?.map((r) => [r.branchName, r.priceMinor, r.slot]), [["Yan Şube", 13_000, "M"]]);
    const u = await siteActions.unlinkProductFromSite(p.id);
    const text = u.ok ? u.data.plansKept : null;
    assert.ok(has(text, "1 ileri tarihli şube fiyatı panelde kalır", "M 130 ₺") && !text!.includes("145"), String(text));
    assert.equal(text, keptPlansText(pre.get(p.id)!), "sonuç önizlemeyle aynı");
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M, L'nin kalemine döndü");
    assert.deepEqual(await at("marina", p.saleItemId, when), [13_000, 11_000], "yarın M 130, L 110 (söylendiği gibi)");

    const q = await panelProduct("Tek Boy İki Boya Bağlı Keki");
    const qx = siteItem("Tek Boy İki Boya Bağlı Keki X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: q.id, siteMenuId: qx, slot: "M" })).ok, true);
    await sitePlan(qx, "marina", 13_000, 14_500, when);
    const uq = await siteActions.unlinkProductFromSite(q.id);
    const tq = uq.ok ? uq.data.plansKept : null;
    assert.ok(has(tq, "1 ileri tarihli şube fiyatı panelde kalır", "130 ₺") && !tq!.includes("145"), String(tq));
    await onBothBranches(q.saleItemId);
    assert.equal((await at("marina", q.saleItemId, when))[0], 13_000, "yarın 130");
  });

  test("bağ çözülünce: yalnız L'yi değiştiren plan (M 95 aynı, L 145): bölünmüş kalemde M kalan L'ye dönerken plan kalmaz, söz yok; yarın M 95, L 110", async () => {
    const p = await panelProduct("Yalnız L Planlı Mocha", { L: 110 });
    const x = siteItem("Yalnız L Planlı Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "M" })).ok, true);
    const when = tomorrow();
    await sitePlan(x, "marina", 9_500, 14_500, when);
    assert.equal((await saleItems.sitePlansKeptOnUnlink(db, [p.id])).size, 0, "önizleme söz etmez");
    const u = await siteActions.unlinkProductFromSite(p.id);
    assert.ok(u.ok && u.data.plansKept === null, JSON.stringify(u));
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M, L'nin kalemine döndü");
    assert.deepEqual(await at("marina", p.saleItemId, when), [9_500, 11_000], "yarın M 95, L 110");
  });

  test("bağ çözülünce: tek L'li bağlı kalem (M başka site kalemine bağlı) bağsız kalınca sitenin planı L'nin değeriyle (145) kalır; şube yeniden seçilince Yan Şube yarın L'yi 145'e satar, 130'a değil", async () => {
    const { keptPlansText } = await import("../src/lib/site-menu/link-prices");
    const p = await panelProduct("Tek L Kalan Mocha", { L: 110 });
    const y = siteItem("Tek L Kalan Mocha Y");
    const x = siteItem("Tek L Kalan Mocha X", 11_500);
    assert.equal((await siteActions.linkProductToSite({ productId: p.id, siteMenuId: y, slot: "M" })).ok, true);
    assert.equal((await siteActions.linkProductToSite({ productId: p.idL!, siteMenuId: x, slot: "L" })).ok, true);
    const si = (await productOf(p.idL!)).saleItemId!;
    assert.notEqual((await productOf(p.id)).saleItemId, si, "M başka kalemde");
    const when = tomorrow();
    await sitePlan(x, "marina", 13_000, 14_500, when);
    const pre = await saleItems.sitePlansKeptOnUnlink(db, [p.idL!]);
    assert.deepEqual(pre.get(p.idL!)?.map((r) => [r.branchName, r.priceMinor, r.slot]), [["Yan Şube", 14_500, "L"]]);
    const u = await siteActions.unlinkProductFromSite(p.idL!);
    const text = u.ok ? u.data.plansKept : null;
    assert.ok(has(text, "1 ileri tarihli şube fiyatı panelde kalır", "L 145 ₺") && !text!.includes("130"), String(text));
    assert.equal(text, keptPlansText(pre.get(p.idL!)!), "sonuç önizlemeyle aynı");
    assert.equal((await productOf(p.idL!)).saleItemId, si, "kalem aynı (bağsız kaldı)");
    assert.deepEqual(await futureSources(si), ["panel"]);
    await onBothBranches(si);
    assert.deepEqual(await at("marina", si, when), [14_500, 0], "yarın L 145");
    assert.deepEqual(await at("marina", si, new Date().toISOString()), [11_500, 0], "bugün L 115 (bağlanınca sitenin fiyatı ürüne yazıldı)");
  });
  for (const c of [
    { size: "L" as const, slot: "M" as const, siteL: 0, today: [12_500, 0], plan: [13_000, 0], sells: [12_500, 13_000] },
    { size: "M" as const, slot: "L" as const, siteL: 11_500, today: [12_000, 12_500], plan: [13_000, 14_500], sells: [12_500, 14_500] },
  ]) {
    test(`bağ çözülünce: ${c.size} boylu ürün sitenin ${c.slot} yuvasına bağlıyken bağı kalkınca satırlar yuvaya göre çevrilir; şube yeniden seçilince Yan Şube bugün ${c.sells[0] / 100}, yarın ${c.sells[1] / 100} ₺ satar`, async () => {
      const name = `${c.size} Boy ${c.slot} Yuva Keki`;
      const made = await productActions.createProduct({ name, size: c.size, categoryId: category, price: 110, branches: ["tuzla", "marina"] });
      assert.equal(made.ok, true, JSON.stringify(made));
      const [row] = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.name, name));
      const x = siteItem(`${name} X`, c.siteL);
      const l = await siteActions.linkProductToSite({ productId: row.id, siteMenuId: x, slot: c.slot });
      assert.equal(l.ok, true, JSON.stringify(l));
      const si = (await productOf(row.id)).saleItemId!;
      await sitePlan(x, "marina", c.today[0], c.today[1], new Date(Date.now() - 60_000).toISOString());
      const when = tomorrow();
      await sitePlan(x, "marina", c.plan[0], c.plan[1], when);
      const pre = await saleItems.sitePlansKeptOnUnlink(db, [row.id]);
      assert.deepEqual(pre.get(row.id)?.map((r) => [r.priceMinor, r.priceMinorL]), [[c.sells[1], 0]], "önizleme yuvanın değeri");
      const u = await siteActions.unlinkProductFromSite(row.id);
      const text = u.ok ? u.data.plansKept : null;
      assert.ok(has(text, "panelde kalır", `${c.sells[1] / 100} ₺`), String(text));
      assert.equal((await productOf(row.id)).saleItemId, si, "kalem aynı (bağsız kaldı)");
      await onBothBranches(si);
      assert.deepEqual(await at("marina", si, new Date().toISOString()), [c.sells[0], 0], "bugün");
      assert.deepEqual(await at("marina", si, when), [c.sells[1], 0], "yarın");
    });
  }
  for (const way of ["Bağlantıyı kaldır", "site kalemi silindi"] as const) {
    test(`bağ çözülünce (${way}): bölünmüş kalemin M'si sitenin L yuvasına bağlıyken kalan L'nin kalemine dönünce M'nin fiyatı sitenin L sütunundan okunur; Yan Şube bugün 125, yarın 145; Tuzla tabanda`, async () => {
      const p = await panelProduct(`M L Yuvada Dönen Mocha ${way}`, { L: 110 });
      const x = siteItem(`M L Yuvada Dönen Mocha ${way} X`, 11_500);
      const l = await siteActions.linkProductToSite({ productId: p.id, siteMenuId: x, slot: "L" });
      assert.equal(l.ok, true, JSON.stringify(l));
      assert.notEqual((await productOf(p.id)).saleItemId, p.saleItemId, "M bağlı kaleme geçti (bölünme)");
      await sitePlan(x, "marina", 12_000, 12_500, new Date(Date.now() - 60_000).toISOString());
      const when = tomorrow();
      await sitePlan(x, "marina", 13_000, 14_500, when);
      const pre = await saleItems.sitePlansKeptOnUnlink(db, [p.id], Date.now(), { together: way === "site kalemi silindi" });
      assert.deepEqual(pre.get(p.id)?.map((r) => [r.branchName, r.priceMinor, r.slot]), [["Yan Şube", 14_500, "M"]], "önizleme L yuvasının değeri");
      if (way === "Bağlantıyı kaldır") {
        const u = await siteActions.unlinkProductFromSite(p.id);
        const text = u.ok ? u.data.plansKept : null;
        assert.ok(has(text, "1 ileri tarihli şube fiyatı panelde kalır", "M 145 ₺") && !text!.includes("130"), String(text));
      } else {
        site.delete(x);
        assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
      }
      const after = await productOf(p.id);
      assert.deepEqual([after.siteMenuId, after.saleItemId], [null, p.saleItemId], "M, L'nin kalemine döndü");
      const now = new Date().toISOString();
      assert.deepEqual(await at("marina", p.saleItemId, now), [12_500, 11_000], "Yan Şube bugün M 125 (sitenin L sütunu), L 110");
      assert.deepEqual(await at("marina", p.saleItemId, when), [14_500, 11_000], "Yan Şube yarın M 145, L 110");
      const base = Math.round(after.price * 100);
      assert.deepEqual(await at("tuzla", p.saleItemId, now), [base, 11_000], "Tuzla: M ürünün tabanı, L 110");
      assert.deepEqual(await at("tuzla", p.saleItemId, when), [base, 11_000], "Tuzla yarın da aynı");
    });
  }
});
