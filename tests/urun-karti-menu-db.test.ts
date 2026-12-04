// P10 ürün kartı › "Menüde" (tasarım docs/planlar/kasa-menu-panelden.md §8.3 M-C2 ve M-E1; sitenin docs/PANEL-MENU.md ›
// "Menüden kaldır", "Kalemin kategorisi") gerçek Postgres'te ve sitenin sahte uçlarıyla: laffogato.net'e hiç gidilmez,
// imzalı GET /api/panel/menu ve POST /api/panel/menu bellekteki bir siteye yönlenir.
//
// - Bağlı ürün: Menüden kaldır önce siteye `{id, archived: true, actor}`; site kabul edince panelin kopyası, satış
//   kalemi (`menu_removed_at`), kasanın menüsü (`onMenu: false`) ve yalnız kalemin şubelerinin işareti; geri koy aynı
//   yoldan döner. Kategori `{id, categoryKey, actor, expect}`; ret (409 duplicate_name, stale, 500, ağ) ve bayrak yokken
//   panelde hiçbir şey yazılmaz, neden söylenir. Sitede silme yok (yalnız archived).
// - Bağsız ürün ve sitesiz şube: siteye istek gitmez, panelin kendi kaydı; yalnız üyesi olduğu şubelerin işareti.
// - Tuzla ve Marina ayrı; menüden kaldırılmış kalemde şube şube müşteri menüsü değişmez; karma ikiz engeli sürer.
// - P5-Ş1-b: Tuzla satarken bağlı ürün Marina'ya eklenince Marina'nın bugünkü fiyatı Sabitleme'nin site yolundan
//   (`{id, branch, actor: "Ad (şubeye eklenirken)", branchPrice}`) kendi satırı olur; fiyat değişmez, taban değişince
//   Marina değişmez; kendi fiyatı olan şubeye ve ana şubeye (Tuzla) yazılmaz. Site şube fiyatını yazamazsa (500, ağ,
//   zaman aşımı, eski site) şube eklenmiş kalır, fiyat değişmez, bildirim ve işlem geçmişi söyler; Sabitleme'den sabitlenir.
//
// URUN_KARTI_TEST_DATABASE_URL verilmezse atlanır (CI'da npm run test:db verir). Bir Postgres sunucusunun adresi
// (veritabanı oluşturabilen kullanıcı): test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: URUN_KARTI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/urun-karti-menu-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.URUN_KARTI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_urun_karti_${process.pid}`;
const SECRET = "urun-karti-test-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";
const SITE_BRANCHES = ["tuzla", "marina"] as const;
const CATEGORIES = [
  { key: "espresso", label: "Espresso bazlı" },
  { key: "cold", label: "Soğuk kahveler" },
  { key: "matcha", label: "Matcha Bar" },
];

interface FakeItem {
  id: string;
  name: string;
  categoryKey: string;
  priceMinor: number;
  onMenu: boolean;
  archived: boolean;
  notListed: Set<string>;
  updatedAt: string;
}

describe("Ürün kartı › Menüde (P10): sahte siteyle", { skip: !SERVER_URL && "URUN_KARTI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let siteActions: typeof import("../src/server/actions/site-menu");
  let menuActions: typeof import("../src/server/actions/urun-menusu");
  let branchActions: typeof import("../src/server/actions/sale-item-branches");
  let productActions: typeof import("../src/server/actions/products");
  let saleItems: typeof import("../src/server/menu/sale-items");
  let branchWrite: typeof import("../src/server/prices/branch-write");
  let UserError: typeof import("../src/server/user-error").UserError;
  let category = 0;
  const realFetch = globalThis.fetch;
  const me = {
    id: 0,
    name: "Deneme Yönetici",
    role: "admin" as "admin" | "staff",
  };

  const site = new Map<string, FakeItem>();
  let seq = 500;
  /** S4 ve S5 bayrakları (writes.archive, writes.category); false: eski site */
  let modern = true;
  /** Yazımın davranışı */
  let writeMode: "ok" | "500" | "network" | "duplicate" | "option" = "ok";
  /** P5-Ş1-b: yalnız şube fiyatı yazımının davranışı (üyelik yazımı etkilenmez) */
  let priceMode: "ok" | "500" | "network" | "timeout" = "ok";
  /** Site okumada `writes.branchPrice` duyuruyor (false: eski site) */
  let priceWrites = true;
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  /** Sitenin şube fiyatı satırları (menu_item_branch_prices) */
  const branchPrices: { id: string; branch: string; priceMinor: number | null; priceMinorL: number; effectiveFrom: string; createdAt: string }[] = [];

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const listedAt = (i: FakeItem, b: string) => !i.notListed.has(b);
  const label = (key: string) => CATEGORIES.find((c) => c.key === key)?.label ?? key;
  const view = (i: FakeItem, branch = "tuzla") => ({
    id: i.id,
    name: i.name,
    categoryKey: i.categoryKey,
    categoryLabel: label(i.categoryKey),
    priceMinor: i.priceMinor,
    priceMinorL: 0,
    isActive: !i.archived && i.onMenu && listedAt(i, branch),
    onMenu: !i.archived && i.onMenu,
    sortOrder: 1,
    updatedAt: i.updatedAt,
    listed: listedAt(i, branch),
    branches: SITE_BRANCHES.filter((b) => listedAt(i, b)),
    ...(modern ? { archived: i.archived } : {}),
  });

  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (
      !verifySignature(SECRET, {
        method,
        url,
        body,
        timestamp: headers[TIMESTAMP_HEADER] ?? null,
        signature: headers[SIGNATURE_HEADER] ?? null,
      })
    ) {
      return json(401, { error: "unauthorized" });
    }
    if (url.pathname === "/api/panel/menu" && method === "GET") {
      return json(200, {
        version: 1,
        now: new Date().toISOString(),
        items: [...site.values()].map((i) => view(i)),
        homeBranch: "tuzla",
        categories: CATEGORIES,
        branchPrices,
        writes: {
          expect: true,
          branchPrice: priceWrites,
          create: true,
          name: true,
          listed: true,
          createBranches: true,
          ...(modern ? { archive: true, category: true } : {}),
        },
      });
    }
    if (url.pathname === "/api/panel/menu" && method === "POST") {
      const b = JSON.parse(body || "{}") as Record<string, unknown>;
      posts.push({ path: url.pathname, body: b });
      if (writeMode === "500") return json(500, { error: "unavailable" });
      if (writeMode === "network") throw new TypeError("fetch failed");
      const i = site.get(String(b.id));
      if (!i) return json(404, { error: "not_found" });
      // Şube fiyatı: satır eklenir (aynı anın satırı yerine), yanıt kalemin o şubedeki satırları
      if (b.branchPrice !== undefined) {
        if (priceMode === "500") return json(500, { error: "unavailable" });
        if (priceMode === "network") throw new TypeError("fetch failed");
        if (priceMode === "timeout") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        const bp = b.branchPrice as { priceMinor: number | null; priceMinorL: number; effectiveFrom: string };
        const branch = String(b.branch);
        const effectiveFrom = new Date(bp.effectiveFrom).toISOString();
        const at = branchPrices.findIndex((r) => r.id === i.id && r.branch === branch && r.effectiveFrom === effectiveFrom);
        if (at >= 0) branchPrices.splice(at, 1);
        branchPrices.push({ id: i.id, branch, priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL, effectiveFrom, createdAt: new Date().toISOString() });
        return json(200, { branchPrices: branchPrices.filter((r) => r.id === i.id && r.branch === branch) });
      }
      // Şube üyeliği (S3b): tek şubeden kaldır / geri koy
      if (b.listed !== undefined) {
        const branch = String(b.branch ?? "");
        if (!(SITE_BRANCHES as readonly string[]).includes(branch)) return json(400, { error: "invalid", field: "branch" });
        const cur = listedAt(i, branch);
        if (cur === b.listed) return json(200, { item: view(i, branch) });
        const expect = (b.expect as { listed?: boolean } | undefined)?.listed;
        if (expect !== undefined && expect !== cur) return json(409, { error: "stale", item: view(i, branch) });
        if (b.listed) i.notListed.delete(branch);
        else i.notListed.add(branch);
        i.updatedAt = new Date().toISOString();
        return json(200, { item: view(i, branch) });
      }
      // Ad (S3)
      if (b.name !== undefined && b.archived === undefined && b.categoryKey === undefined) {
        const expect = (b.expect as { name?: string } | undefined)?.name;
        if (expect !== undefined && expect !== i.name) return json(409, { error: "stale", item: view(i) });
        i.name = String(b.name);
        i.updatedAt = new Date().toISOString();
        return json(200, { item: view(i) });
      }
      if (b.archived !== undefined) {
        if (!modern) return json(400, { error: "invalid", field: "body" });
        if (writeMode === "option") return json(400, { error: "invalid", field: "id" });
        if (i.archived === b.archived) return json(200, { item: view(i) });
        if (writeMode === "duplicate" && b.archived === false)
          return json(409, {
            error: "duplicate_name",
            item: view(i),
            same: { id: "mnu-0999", name: i.name },
          });
        i.archived = b.archived === true;
        i.updatedAt = new Date().toISOString();
        return json(200, { item: view(i) });
      }
      if (b.categoryKey !== undefined) {
        if (!modern) return json(400, { error: "invalid", field: "body" });
        if (!CATEGORIES.some((c) => c.key === b.categoryKey)) return json(400, { error: "invalid", field: "categoryKey" });
        if (i.categoryKey === b.categoryKey) return json(200, { item: view(i) });
        const expect = (b.expect as { categoryKey?: string } | undefined)?.categoryKey;
        if (expect !== undefined && expect !== i.categoryKey) return json(409, { error: "stale", item: view(i) });
        i.categoryKey = String(b.categoryKey);
        i.updatedAt = new Date().toISOString();
        return json(200, { item: view(i) });
      }
      return json(400, { error: "invalid", field: "body" });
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
      AUTH_SECRET: "urun-karti-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: SECRET,
      LAFFOGATO_URL: SITE,
    });
    globalThis.fetch = fakeSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = {
        id: p,
        filename: p,
        loaded: true,
        exports,
      } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", {
      ...require("next/cache"),
      refresh: () => {},
      revalidatePath: () => {},
      revalidateTag: () => {},
      cacheTag: () => {},
      cacheLife: () => {},
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    UserError = (await import("../src/server/user-error")).UserError;
    const [a] = await db
      .insert(s.users)
      .values({
        email: "yonetici@ornek.test",
        name: me.name,
        passwordHash: "x",
        role: "admin",
      })
      .returning({ id: s.users.id });
    me.id = a.id;
    const requireAdmin = async () => {
      if (me.role !== "admin") throw new UserError("Bu işlem yalnız yöneticinin");
      return me;
    };
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: async () => me,
      requireAdmin,
    });
    siteActions = await import("../src/server/actions/site-menu");
    menuActions = await import("../src/server/actions/urun-menusu");
    branchActions = await import("../src/server/actions/sale-item-branches");
    productActions = await import("../src/server/actions/products");
    saleItems = await import("../src/server/menu/sale-items");
    branchWrite = await import("../src/server/prices/branch-write");
    // İki site şubesi ve sitesiz bir şube (adlar uydurma: metinler panelin listesinden okunur)
    await db
      .insert(s.branches)
      .values([
        {
          id: "tuzla",
          name: "Ana Köşk",
          kind: "fiziksel",
          posSource: "modpos",
          sortOrder: 1,
          features: ["karaoke", "site"],
        },
        {
          id: "marina",
          name: "Yan Şube",
          kind: "fiziksel",
          posSource: "asilpos",
          sortOrder: 2,
          features: ["site"],
        },
        {
          id: "kadikoy",
          name: "Satılan Şube",
          kind: "fiziksel",
          posSource: "asilpos",
          sortOrder: 3,
          features: [],
        },
      ])
      .onConflictDoUpdate({
        target: s.branches.id,
        set: { name: sql`excluded.name`, features: sql`excluded.features` },
      });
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
    modern = true;
    writeMode = "ok";
    priceMode = "ok";
    priceWrites = true;
    me.role = "admin";
    const r = await siteActions.syncSiteMenuNow();
    assert.equal(r.ok, true, JSON.stringify(r));
    posts.length = 0;
  });

  const marks = async () => {
    const rows = await db
      .select({
        key: s.integrationState.key,
        value: s.integrationState.value,
      })
      .from(s.integrationState)
      .where(sql`${s.integrationState.key} like 'pos_menu:%'`);
    return Object.fromEntries(rows.map((r) => [r.key.slice("pos_menu:".length), (r.value as { n?: number }).n ?? 0])) as Record<string, number>;
  };
  const removedAt = async (saleItemId: number) =>
    (await db.select({ at: s.saleItems.menuRemovedAt }).from(s.saleItems).where(eq(s.saleItems.id, saleItemId)))[0]?.at ?? null;
  const kasaItem = async (branch: string, saleItemId: number) => (await saleItems.loadBranchMenu(branch)).items.find((i) => i.id === saleItemId) ?? null;
  const copyItem = async (id: string) => {
    const [row] = await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, "menu_site_items"));
    return (
      (
        (
          row?.value as {
            items?: { id: string; archived?: boolean; categoryKey: string }[];
          }
        )?.items ?? []
      ).find((i) => i.id === id) ?? null
    );
  };
  const lastLog = async () =>
    (
      await db
        .select({
          action: s.activityLog.action,
          detail: s.activityLog.detail,
          branchId: s.activityLog.branchId,
        })
        .from(s.activityLog)
        .orderBy(sql`${s.activityLog.id} desc`)
        .limit(1)
    )[0];

  /** Sitede kalemi açıp panelde bağlı Tek ürün; listelenmediği site şubeleri verilir */
  async function boundProduct(name: string, notListed: string[] = []): Promise<{ id: number; siteMenuId: string; saleItemId: number }> {
    const id = `mnu-0${++seq}`;
    site.set(id, {
      id,
      name,
      categoryKey: "espresso",
      priceMinor: 18_500,
      onMenu: true,
      archived: false,
      notListed: new Set(notListed),
      updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    const res = await siteActions.createProductsFromSite({
      siteMenuId: id,
      name,
      categoryId: category,
      rows: [{ slot: "M", size: "Tek" }],
    });
    assert.equal(res.ok, true, JSON.stringify(res));
    const [p] = await db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, name));
    posts.length = 0;
    return { id: p.id, siteMenuId: id, saleItemId: p.saleItemId! };
  }

  /** Şubenin kendi fiyatı, bir dakika önceden (geçerli): Fiyatlar'ın yolu (önce sitede, sonra kopya) */
  async function ownPrice(siteMenuId: string, branch: string, M: number) {
    const w = await branchWrite.writeBranchPrice(me, { siteMenuId, branch, effectiveFrom: new Date(Date.now() - 60_000).toISOString(), set: { M } });
    assert.equal(w.kind, "written");
  }

  /** Yalnız panelde (bağsız) ürün, verilen şubelerin menüsünde */
  async function panelProduct(name: string, branches: string[]): Promise<{ id: number; saleItemId: number }> {
    const made = await productActions.createProduct({
      name,
      size: "Tek",
      categoryId: category,
      price: 90,
      branches,
    });
    assert.equal(made.ok, true, JSON.stringify(made));
    const [p] = await db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, name));
    posts.length = 0;
    return { id: p.id, saleItemId: p.saleItemId! };
  }

  test("bağlı ürün: Menüden kaldır önce sitede (yalnız archived, silme yok); panelde kopya, satış kalemi, kasanın menüsü ve iki şubenin işareti; geri koy aynı yoldan", async () => {
    const p = await boundProduct("Kaldırılacak Latte");
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.onMenu, true);
    const before = await marks();
    const res = await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: true,
    });
    assert.deepEqual(res, { ok: true, data: { changed: true, bound: true } });
    assert.deepEqual(
      posts.map((x) => x.body),
      [{ id: p.siteMenuId, archived: true, actor: me.name }],
      "gövde sözleşmedeki sırayla, expect yok",
    );
    assert.equal(site.get(p.siteMenuId)?.archived, true, "sitede kalem duruyor, yalnız kaldırılmış");
    assert.equal((await copyItem(p.siteMenuId))?.archived, true);
    assert.ok(await removedAt(p.saleItemId), "satış kaleminin aynası");
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.onMenu, false);
    assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, false);
    const mid = await marks();
    for (const b of SITE_BRANCHES) assert.equal(mid[b], (before[b] ?? 0) + 1, `${b} işareti bir kez`);
    assert.equal(mid.kadikoy, before.kadikoy, "üyesi olmadığı şubenin işareti oynamaz");
    const [row] = await db.select({ showOnMenu: s.products.showOnMenu, price: s.products.price }).from(s.products).where(eq(s.products.id, p.id));
    assert.equal(row.showOnMenu, false, "QR menüden de kalkar");
    assert.equal(row.price, 185, "fiyat değişmez");
    const log = await lastLog();
    assert.equal(log.action, "Ürün menüden kaldırıldı");
    assert.match(log.detail ?? "", /Ana Köşk ve Yan Şube/);
    assert.equal(log.branchId, null, "iki şube: işletme geneli kaydı, şubeler metinde");

    // Çekme işareti yeniden oynatmaz (değişmeyen kopya hiçbir şey yazmaz)
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    assert.deepEqual(await marks(), mid, "işaret yalnız değişende");
    // Zaten kaldırılmış: istek gitmez
    posts.length = 0;
    assert.deepEqual(
      await menuActions.setProductMenuRemoved({
        productId: p.id,
        removed: true,
      }),
      { ok: true, data: { changed: false, bound: true } },
    );
    assert.equal(posts.length, 0);

    const back = await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: false,
    });
    assert.deepEqual(back, {
      ok: true,
      data: { changed: true, bound: true },
    });
    assert.deepEqual(
      posts.map((x) => x.body),
      [{ id: p.siteMenuId, archived: false, actor: me.name }],
    );
    assert.equal(await removedAt(p.saleItemId), null);
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.onMenu, true, "geri konunca kasada döner");
    assert.equal((await copyItem(p.siteMenuId))?.archived, undefined, "kopyanın eski biçimi");
    const end = await marks();
    for (const b of SITE_BRANCHES) assert.equal(end[b], mid[b]! + 1);
    assert.equal((await lastLog()).action, "Ürün menüye geri kondu");
  });

  test("Marina'ya özel bağlı ürün: kaldırınca yalnız Marina'nın işareti oynar ve kaydı Marina'nın (Tuzla ile Marina ayrı)", async () => {
    const p = await boundProduct("Yan Şube Tatlısı", ["tuzla"]);
    const before = await marks();
    assert.equal(
      (
        await menuActions.setProductMenuRemoved({
          productId: p.id,
          removed: true,
        })
      ).ok,
      true,
    );
    const after = await marks();
    assert.equal(after.marina, (before.marina ?? 0) + 1);
    assert.equal(after.tuzla, before.tuzla, "Tuzla'nın işareti oynamaz");
    assert.equal((await lastLog()).branchId, "marina");
    // Menüden kaldırılmış kalemde şube şube müşteri menüsü değişmez (siteye gitmez)
    posts.length = 0;
    const listed = await branchActions.setProductCustomerMenu({
      productId: p.id,
      branchId: "marina",
      listed: false,
    });
    assert.equal(listed.ok, false);
    assert.match(listed.ok ? "" : listed.error, /menüden kaldırılmış/);
    assert.equal(posts.length, 0);
    await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: false,
    });
  });

  test("ret yolları: geri koymada aynı ad (409), seçenek kalemi (400), 500 ve ağ hatası: panelde hiçbir şey yazılmaz, neden söylenir", async () => {
    const p = await boundProduct("Ret Latte");
    writeMode = "option";
    const option = await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: true,
    });
    assert.equal(option.ok, false);
    assert.match(option.ok ? "" : option.error, /seçenek kalemi/);
    assert.equal(await removedAt(p.saleItemId), null);

    for (const mode of ["500", "network"] as const) {
      writeMode = mode;
      const m0 = await marks();
      const r = await menuActions.setProductMenuRemoved({
        productId: p.id,
        removed: true,
      });
      assert.equal(r.ok, false, mode);
      assert.match(r.ok ? "" : r.error, /ürün menüde kaldı/, mode);
      assert.equal(await removedAt(p.saleItemId), null, mode);
      assert.deepEqual(await marks(), m0, `${mode}: işaret oynamaz`);
    }

    writeMode = "ok";
    assert.equal(
      (
        await menuActions.setProductMenuRemoved({
          productId: p.id,
          removed: true,
        })
      ).ok,
      true,
    );
    writeMode = "duplicate";
    const m1 = await marks();
    const dup = await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: false,
    });
    assert.equal(dup.ok, false);
    assert.match(dup.ok ? "" : dup.error, /bu adı taşıyan başka bir ürün var \(Ret Latte\); ürün menüye dönmedi/);
    assert.ok(await removedAt(p.saleItemId), "kaldırılmış kalır");
    assert.deepEqual(await marks(), m1);
    writeMode = "ok";
    await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: false,
    });
  });

  test("eski site (bayrak yok): Menüden kaldır ve kategori siteye gitmeden reddedilir, neden yazılı", async () => {
    const p = await boundProduct("Eski Site Latte");
    modern = false;
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    posts.length = 0;
    const r = await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: true,
    });
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.error, /sitenin güncel olması gerekiyor/);
    const c = await menuActions.setProductSiteCategory({
      productId: p.id,
      categoryKey: "cold",
    });
    assert.equal(c.ok, false);
    assert.match(c.ok ? "" : c.error, /sitenin güncel olması gerekiyor/);
    assert.equal(posts.length, 0);
    assert.equal(await removedAt(p.saleItemId), null);
  });

  test("menü kategorisi: önce sitede (expect ile); kopya ve işaret; bilinmeyen kategori istek göndermez; 409 stale: sitenin dediği panele, hata söylenir", async () => {
    const p = await boundProduct("Kategori Latte");
    const before = await marks();
    const r = await menuActions.setProductSiteCategory({
      productId: p.id,
      categoryKey: "cold",
    });
    assert.deepEqual(r, {
      ok: true,
      data: { changed: true, to: "Soğuk kahveler" },
    });
    assert.deepEqual(
      posts.map((x) => x.body),
      [
        {
          id: p.siteMenuId,
          categoryKey: "cold",
          actor: me.name,
          expect: { categoryKey: "espresso" },
        },
      ],
    );
    assert.equal((await copyItem(p.siteMenuId))?.categoryKey, "cold");
    const mid = await marks();
    for (const b of SITE_BRANCHES) assert.ok(mid[b]! > (before[b] ?? 0), `${b} işareti`);
    const log = await lastLog();
    assert.equal(log.action, "Ürünün menü kategorisi değişti");
    assert.match(log.detail ?? "", /Espresso bazlı → Soğuk kahveler/);

    posts.length = 0;
    const unknown = await menuActions.setProductSiteCategory({
      productId: p.id,
      categoryKey: "yok-boyle",
    });
    assert.equal(unknown.ok, false);
    assert.equal(posts.length, 0);

    // Sitede bu arada başkası Matcha'ya taşıdı (kopyada Soğuk kahveler): site yazmaz, yanıtın kalemi panele, hata söylenir
    site.get(p.siteMenuId)!.categoryKey = "matcha";
    const m0 = await marks();
    const stale = await menuActions.setProductSiteCategory({
      productId: p.id,
      categoryKey: "espresso",
    });
    assert.equal(stale.ok, false);
    assert.match(stale.ok ? "" : stale.error, /sitede bu arada değişti; kategori değişmedi/);
    assert.deepEqual(posts.at(-1)?.body, {
      id: p.siteMenuId,
      categoryKey: "espresso",
      actor: me.name,
      expect: { categoryKey: "cold" },
    });
    assert.equal(site.get(p.siteMenuId)!.categoryKey, "matcha", "site yazmadı");
    assert.equal((await copyItem(p.siteMenuId))?.categoryKey, "matcha", "kopya sitenin dediğine çekildi");
    const m1 = await marks();
    for (const b of SITE_BRANCHES) assert.ok(m1[b]! >= m0[b]!, "kopyanın farkı kasaya gider (sitenin değişikliği)");
    // Aynı kategori: istek gitmez, değişiklik yok
    posts.length = 0;
    assert.deepEqual(
      await menuActions.setProductSiteCategory({
        productId: p.id,
        categoryKey: "matcha",
      }),
      { ok: true, data: { changed: false, to: "Matcha Bar" } },
    );
    assert.equal(posts.length, 0);
  });

  test("bağsız ürün ve sitesiz şube: siteye istek gitmez; panelin kaydı, kasanın menüsü ve yalnız üye şubelerin işareti; geri koy eski hâline döner", async () => {
    const p = await panelProduct("Panel Kurabiyesi", ["kadikoy", "marina"]);
    // Tek şubeden kaldır: yalnız Marina'nın menüsünden (bugünkü anahtar)
    const one = await branchActions.setProductBranch({
      productId: p.id,
      branchId: "marina",
      onMenu: false,
    });
    assert.equal(one.ok, true);
    assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, false);
    assert.equal((await kasaItem("kadikoy", p.saleItemId))?.onMenu, true, "öbür şube etkilenmez");
    const before = await marks();
    const r = await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: true,
    });
    assert.deepEqual(r, { ok: true, data: { changed: true, bound: false } });
    assert.equal(posts.length, 0, "siteye istek yok");
    assert.equal((await kasaItem("kadikoy", p.saleItemId))?.onMenu, false);
    const mid = await marks();
    assert.equal(mid.kadikoy, (before.kadikoy ?? 0) + 1);
    assert.equal(mid.marina, (before.marina ?? 0) + 1, "satırı olan şube (menüde olmasa da) sürümü görür");
    assert.equal(mid.tuzla, before.tuzla, "üyesi olmadığı şube");
    // Aynısı yeniden: hiçbir şey yazılmaz
    assert.deepEqual(
      await menuActions.setProductMenuRemoved({
        productId: p.id,
        removed: true,
      }),
      { ok: true, data: { changed: false, bound: false } },
    );
    assert.deepEqual(await marks(), mid);
    await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: false,
    });
    assert.equal((await kasaItem("kadikoy", p.saleItemId))?.onMenu, true, "Kadıköy'de eskisi gibi");
    assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, false, "Marina'dan tek başına kaldırılmış kalır");
    assert.equal((await lastLog()).action, "Ürün menüye geri kondu");
    // Kategori bağsız üründe sitenin değil: reddedilir, istek gitmez
    const c = await menuActions.setProductSiteCategory({
      productId: p.id,
      categoryKey: "cold",
    });
    assert.equal(c.ok, false);
    assert.equal(posts.length, 0);
  });

  test("karma ikiz engeli: Marina geçiş dönemindeyken menüden kaldırılıp geri konan bağsız ürün yine siteye bağlanmaz", async () => {
    const { karmaLinkBlockedText } = await import("../src/lib/menu/branches");
    const menu = await import("../src/server/asilpos/menu");
    await db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", "karma", "test"));
    try {
      const p = await panelProduct("Karma Çöreği", ["marina"]);
      assert.equal(
        (
          await menuActions.setProductMenuRemoved({
            productId: p.id,
            removed: true,
          })
        ).ok,
        true,
      );
      const open = await siteActions.openExistingOnSite({
        requestId: crypto.randomUUID(),
        productId: p.id,
        siteName: "Karma Çöreği",
        categoryKey: "espresso",
        priceMinor: 9_000,
        priceMinorL: 0,
        taxRatePct: null,
        onMenu: true,
      });
      assert.deepEqual(open, {
        ok: false,
        error: karmaLinkBlockedText("Yan Şube"),
      });
      assert.equal(posts.length, 0, "siteye istek gitmez");
      assert.equal(
        (
          await menuActions.setProductMenuRemoved({
            productId: p.id,
            removed: false,
          })
        ).ok,
        true,
      );
      // Marina'nın kasası kalemi panelden almaya devam eder (siteMenuId boş)
      const item = await kasaItem("marina", p.saleItemId);
      assert.equal(item?.siteMenuId, null);
      assert.equal(item?.onMenu, true);
    } finally {
      await db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", "site", "test"));
    }
  });

  test("tek şubeden kaldır, bağlı ürün ve Tuzla: Marina'nın kendi fiyatı yokken reddedilir; varken önce sitede {branch, listed:false}; yalnız Tuzla'nın kasası ve işareti; geri koyma aynı yoldan, fiyatlar ayrı", async () => {
    const p = await boundProduct("Tuzlasız Latte");
    // Fiyat bağı: Marina'nın kendi fiyatı yok (tabanla, Tuzla'nın fiyatıyla satıyor): Tuzla'dan çıkarılmaz, siteye gitmez
    const refused = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "tuzla", listed: false });
    assert.equal(refused.ok, false);
    assert.equal(refused.ok ? "" : refused.error, "Önce Yan Şube için kendi fiyatını girin (Fiyatlar), sonra Ana Köşk'dan kaldırın.");
    assert.equal(posts.length, 0);
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.onMenu, true);
    await ownPrice(p.siteMenuId, "marina", 195);
    assert.deepEqual(posts.map((x) => x.body.branch), ["marina"], "fiyat Marina'nın kendi satırına");
    posts.length = 0;
    const before = await marks();
    const off = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "tuzla", listed: false });
    assert.deepEqual(off, { ok: true, data: { changed: true, branch: "Ana Köşk", pinned: null, pinError: null } });
    assert.deepEqual(
      posts.map((x) => x.body),
      [{ id: p.siteMenuId, branch: "tuzla", listed: false, actor: me.name, expect: { listed: true } }],
      "önce site; expect: kartın gördüğü",
    );
    assert.deepEqual([...site.get(p.siteMenuId)!.notListed], ["tuzla"]);
    assert.equal(site.get(p.siteMenuId)!.archived, false, "menüden kaldırılmadı, silinmedi");
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.onMenu, false);
    assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, true, "Marina etkilenmez");
    assert.equal(await removedAt(p.saleItemId), null);
    const mid = await marks();
    assert.equal(mid.tuzla, (before.tuzla ?? 0) + 1, "Tuzla'nın işareti bir kez");
    assert.equal(mid.marina, before.marina, "Marina'nın işareti oynamaz");
    const log = await lastLog();
    assert.equal(log.action, "Ürün şubenin müşteri menüsünden çıkarıldı");
    assert.equal(log.branchId, "tuzla");
    const [row] = await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, p.id));
    assert.equal(row.price, 185, "fiyat değişmez");
    // Son şube: Marina'dan da çıkarılmaz (hiçbir şubede kalmazdı)
    const last = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: false });
    assert.equal(last.ok ? "" : last.error, 'Ürün başka şubede satılmıyor; tamamen kaldırmak için "Menüden kaldır"ı kullanın.');
    assert.equal(posts.length, 1, "son şube reddi siteye gitmez");
    // Çekme işareti oynatmaz; Marina'nın kendi fiyatı varken Tuzla'ya geri konur
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    assert.deepEqual(await marks(), mid);
    posts.length = 0;
    const on = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "tuzla", listed: true });
    assert.deepEqual(on, { ok: true, data: { changed: true, branch: "Ana Köşk", pinned: null, pinError: null } });
    assert.deepEqual(posts.map((x) => x.body), [{ id: p.siteMenuId, branch: "tuzla", listed: true, actor: me.name, expect: { listed: false } }]);
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.onMenu, true);
    // Fiyatlar ayrı: Tuzla tabanla, Marina kendi satırıyla
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.priceMinor, 18_500);
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 19_500);
    const end = await marks();
    assert.equal(end.tuzla, mid.tuzla! + 1);
    assert.equal(end.marina, mid.marina);
  });

  test("Marina'ya özel bağlı kalem (0106'dan kalan kapalı Tuzla satırıyla): Marina'nın kendi fiyatı yokken Tuzla'ya eklenmez; Fiyatlar'dan kendi fiyatı girilir, sonra eklenir ve fiyatlar ayrı kalır", async () => {
    const p = await boundProduct("Yan Şube Pastası", ["tuzla"]);
    // Göç 0106'nın açtığı kapalı Tuzla satırı: kanıt sayılmaz
    await db.insert(s.saleItemBranches).values({ saleItemId: p.saleItemId, branchId: "tuzla", onMenu: false, customerMenu: false, addedBy: "göç", addedAt: new Date(), updatedAt: new Date() }).onConflictDoNothing();
    const r1 = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "tuzla", listed: true });
    assert.equal(r1.ok ? "" : r1.error, "Önce Yan Şube için kendi fiyatını girin (Fiyatlar), sonra Ana Köşk menüsüne ekleyin.");
    assert.equal(posts.length, 0);
    // Marina-özel kalemde Marina'nın kendi fiyatı yazılabilir (taban değişmez; yazım Marina'nın satırına)
    await ownPrice(p.siteMenuId, "marina", 210);
    assert.deepEqual(posts.map((x) => [x.body.branch, (x.body.branchPrice as { priceMinor: number }).priceMinor]), [["marina", 21_000]]);
    const [base] = await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, p.id));
    assert.equal(base.price, 185, "taban değişmez");
    posts.length = 0;
    const r2 = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "tuzla", listed: true });
    assert.deepEqual(r2, { ok: true, data: { changed: true, branch: "Ana Köşk", pinned: null, pinError: null } });
    assert.deepEqual(posts.map((x) => x.body), [{ id: p.siteMenuId, branch: "tuzla", listed: true, actor: me.name, expect: { listed: false } }]);
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.onMenu, true);
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.priceMinor, 18_500, "Tuzla tabanla");
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 21_000, "Marina kendi fiyatıyla");
  });

  /** Kalemin sitedeki şube fiyatı satırları: [şube, M kuruş] */
  const siteRows = (siteMenuId: string) => branchPrices.filter((r) => r.id === siteMenuId).map((r) => [r.branch, r.priceMinor]);

  test("P5-Ş1-b: Tuzla satarken bağlı ürün Yan Şube'ye eklenince bugünkü fiyatı Sabitleme yolundan siteye, şubenin kendi satırı olur (fiyat değişmez); taban değişince Yan Şube değişmez; kendi fiyatı olana yazılmaz", async () => {
    const p = await boundProduct("Eklenen Latte", ["marina"]);
    const before = await marks();
    const t0 = Date.now();
    const on = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.deepEqual(on, { ok: true, data: { changed: true, branch: "Yan Şube", pinned: { M: 185, L: 0 }, pinError: null } });
    assert.equal(posts.length, 2, JSON.stringify(posts));
    assert.deepEqual(posts[0].body, { id: p.siteMenuId, branch: "marina", listed: true, actor: me.name, expect: { listed: false } }, "önce üyelik");
    const pin = posts[1].body as { id: string; branch: string; actor: string; branchPrice: { priceMinor: number; priceMinorL: number; effectiveFrom: string } };
    assert.deepEqual(
      { id: pin.id, branch: pin.branch, actor: pin.actor, priceMinor: pin.branchPrice.priceMinor, priceMinorL: pin.branchPrice.priceMinorL },
      { id: p.siteMenuId, branch: "marina", actor: `${me.name} (şubeye eklenirken)`, priceMinor: 18_500, priceMinorL: 0 },
      "sonra Sabitleme'nin satırı: bugünkü fiyat, Kim P5-Ş1'inki",
    );
    const at = Date.parse(pin.branchPrice.effectiveFrom);
    assert.ok(at <= Date.now() && at >= t0 - 1_000, "an: Hemen (sunucunun saati)");
    assert.deepEqual(siteRows(p.siteMenuId), [["marina", 18_500]], "sitede Yan Şube'nin kendi satırı; Tuzla'ya yazılmaz");
    // Fiyat değişmez: Yan Şube kasası yine 185 ₺, artık kendi satırından
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500);
    assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, true);
    const [base] = await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, p.id));
    assert.equal(base.price, 185, "taban (ürünün satış fiyatı) değişmez");
    const m = await marks();
    assert.ok(m.marina > (before.marina ?? 0), "Yan Şube'nin işareti");
    assert.equal(m.tuzla, before.tuzla, "Tuzla'nın işareti oynamaz");
    const log = await lastLog();
    assert.equal(log.action, "Ürün şubenin müşteri menüsüne eklendi");
    assert.equal(log.branchId, "marina");
    assert.match(log.detail ?? "", /^Eklenen Latte · Yan Şube \(laffogato\.net: uygulama, masa QR'ı ve kasa\) · fiyatı şubenin kendi fiyatı oldu: 185\s₺ \(değişmedi\)$/);
    // Taban sonra değişir (Tuzla'nın fiyatı sitede 200 ₺): Tuzla değişir, Yan Şube 185 ₺'de kalır
    const it = site.get(p.siteMenuId)!;
    it.priceMinor = 20_000;
    it.updatedAt = new Date().toISOString();
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.priceMinor, 20_000);
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500, "eklenen şube tabanı izlemez");
    // Çıkarılıp yeniden eklenen şubenin kendi fiyatı var: yeniden yazılmaz, fiyatı korunur
    const off = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: false });
    assert.equal(off.ok && off.data.changed, true, JSON.stringify(off));
    assert.equal(off.ok ? off.data.pinned : "?", null, "çıkarmada sabitleme yok");
    posts.length = 0;
    const again = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.deepEqual(again, { ok: true, data: { changed: true, branch: "Yan Şube", pinned: null, pinError: null } });
    assert.deepEqual(posts.map((x) => Object.keys(x.body).includes("listed")), [true], "yalnız üyelik; şube fiyatı yazılmaz");
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500);
    assert.doesNotMatch((await lastLog()).detail ?? "", /fiyat/);
  });

  test("P5-Ş1-b: site şube fiyatını yazamazsa (500, ağ hatası, eski site) şube eklenmiş kalır, fiyatı değişmez; bildirim ve işlem geçmişi nedenini ve Sabitleme yolunu söyler; Sabitleme'den sabitlenir", async () => {
    const cases = [
      { mode: "500", reason: /\(Siteye ulaşılamadı \(HTTP 500\)\)\./, posts: 2 },
      { mode: "network", reason: /\(Siteye ulaşılamadı\)\./, posts: 2 },
      { mode: "old", reason: /\(Site şube fiyatını henüz kabul etmiyor \(laffogato\.net güncel değil ya da menü çekilmedi\)\)\./, posts: 1 },
    ] as const;
    const pinApi = await import("../src/server/prices/pin");
    for (const c of cases) {
      const p = await boundProduct(`Sabitlenemeyen Latte ${c.mode}`, ["marina"]);
      if (c.mode === "old") {
        priceWrites = false;
        assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
        posts.length = 0;
      } else priceMode = c.mode;
      const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
      assert.equal(r.ok, true, `${c.mode}: eylem başarılı (şube eklendi) ${JSON.stringify(r)}`);
      if (!r.ok) continue;
      assert.equal(r.data.changed, true, c.mode);
      assert.equal(r.data.pinned, null, c.mode);
      assert.match(r.data.pinError ?? "", /^Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenemedi /, c.mode);
      assert.match(r.data.pinError ?? "", c.reason, c.mode);
      assert.match(r.data.pinError ?? "", /Yan Şube bu ürünü şimdilik ürünün satış fiyatıyla satıyor \(fiyat değişmedi\)/, c.mode);
      assert.match(r.data.pinError ?? "", /Fiyatlar › Şube fiyatı › Yan Şube › "Bugünkü fiyatları bu şubeye sabitle" ile yeniden deneyin\.$/, c.mode);
      assert.equal(posts.length, c.posts, `${c.mode}: ${JSON.stringify(posts)}`);
      // Yarım durum sessiz değil ama şube eklenmiş: sitede listeli, kasada satışta, tabanla (fiyat değişmedi)
      assert.equal(listedAt(site.get(p.siteMenuId)!, "marina"), true, c.mode);
      assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, true, c.mode);
      assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500, c.mode);
      assert.deepEqual(siteRows(p.siteMenuId), [], `${c.mode}: satır yazılmadı`);
      const log = await lastLog();
      assert.equal(log.action, "Ürün şubenin müşteri menüsüne eklendi", c.mode);
      assert.match(log.detail ?? "", / · fiyatı sabitlenemedi \(.+\); Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli$/, c.mode);
      // Sabitleme'den yeniden: site düzelince aynı kalem bugünkü fiyatıyla sabitlenir (fiyat değişmez)
      priceMode = "ok";
      if (!priceWrites) {
        priceWrites = true;
        assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
      }
      const retry = await pinApi.pinBranchPrices(me, "marina", { site: [{ id: p.siteMenuId, M: 185, L: 0 }], panel: [] });
      assert.equal(retry.applied.length, 1, `${c.mode}: ${JSON.stringify(retry)}`);
      assert.deepEqual(siteRows(p.siteMenuId), [["marina", 18_500]], c.mode);
      assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500, c.mode);
    }
  });

  test("P5-Ş1-b: şube fiyatı yazımı zaman aşımına uğrarsa şube eklenmiş kalır; bildirim sabitlemenin doğrulanamadığını ve nereye bakılacağını söyler", async () => {
    const p = await boundProduct("Yavaş Latte", ["marina"]);
    priceMode = "timeout";
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.data.pinned, null);
    assert.match(r.data.pinError ?? "", /^Yan Şube fiyatının sabitlenmesi doğrulanamadı: site 8 saniyede yanıt vermedi/);
    assert.equal(listedAt(site.get(p.siteMenuId)!, "marina"), true);
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500, "fiyat değişmedi");
    assert.match((await lastLog()).detail ?? "", / · fiyatın sabitlenmesi doğrulanamadı \(site 8 saniyede yanıt vermedi; sitede yapılmış olabilir\)$/);
  });

  test("tek şubeden kaldır, retler siteye gitmez: son şube (Tuzla, Marina, bağsız tek şubeli); site reddi hiçbir şey yazmaz", async () => {
    const lastText = 'Ürün başka şubede satılmıyor; tamamen kaldırmak için "Menüden kaldır"ı kullanın.';
    const only = await boundProduct("Yalnız Köşk Latte", ["marina"]);
    const r1 = await branchActions.setProductCustomerMenu({ productId: only.id, branchId: "tuzla", listed: false });
    assert.equal(r1.ok ? "" : r1.error, lastText);
    const marina = await boundProduct("Yan Şube Kurabiyesi", ["tuzla"]);
    const r2 = await branchActions.setProductCustomerMenu({ productId: marina.id, branchId: "marina", listed: false });
    assert.equal(r2.ok ? "" : r2.error, lastText);
    assert.equal(posts.length, 0);
    assert.equal((await kasaItem("marina", marina.saleItemId))?.onMenu, true);
    // Bağsız tek şubeli ürün: panelin kaydı da reddeder, hiçbir şey yazılmaz
    const solo = await panelProduct("Tek Şube Kurabiyesi", ["kadikoy"]);
    const m = await marks();
    const r4 = await branchActions.setProductBranch({ productId: solo.id, branchId: "kadikoy", onMenu: false });
    assert.equal(r4.ok ? "" : r4.error, lastText);
    assert.equal((await kasaItem("kadikoy", solo.saleItemId))?.onMenu, true);
    assert.deepEqual(await marks(), m);
    // Site reddederse (500) panelde hiçbir şey yazılmaz
    const both = await boundProduct("Ret Şube Latte");
    writeMode = "500";
    const m0 = await marks();
    const r3 = await branchActions.setProductCustomerMenu({ productId: both.id, branchId: "marina", listed: false });
    assert.equal(r3.ok, false);
    assert.match(r3.ok ? "" : r3.error, /Yan Şube müşteri menüsü değişmedi/);
    assert.equal((await kasaItem("marina", both.saleItemId))?.onMenu, true);
    assert.deepEqual(await marks(), m0);
  });

  test("bağsız ürün, sitesiz şube: Bu şubede satılmasın panelin kaydı, siteye istek yok, yalnız o şubenin işareti ve kaydı", async () => {
    const p = await panelProduct("Şube Kurabiyesi", ["kadikoy", "marina"]);
    const before = await marks();
    const r = await branchActions.setProductBranch({ productId: p.id, branchId: "kadikoy", onMenu: false });
    assert.deepEqual(r, { ok: true, data: { changed: true, branch: "Satılan Şube", pinned: null } });
    assert.equal(posts.length, 0);
    assert.equal((await kasaItem("kadikoy", p.saleItemId))?.onMenu, false);
    assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, true);
    const after = await marks();
    assert.equal(after.kadikoy, (before.kadikoy ?? 0) + 1);
    assert.equal(after.marina, before.marina);
    assert.equal((await lastLog()).branchId, "kadikoy");
    // Geri eklenince (Yan Şube'de satılırken) fiyatı panelde şubenin kendi satırına (P5-Ş1): siteye yine istek yok
    const back = await branchActions.setProductBranch({ productId: p.id, branchId: "kadikoy", onMenu: true });
    assert.deepEqual(back, { ok: true, data: { changed: true, branch: "Satılan Şube", pinned: { M: 90, L: 0 } } });
    assert.equal(posts.length, 0, "sitesiz şube ve bağsız ürün: siteye istek yok");
    assert.equal((await kasaItem("kadikoy", p.saleItemId))?.priceMinor, 9_000);
  });

  test("müşteriye görünen ad: kaydın şubesi kalemin şubesi (seçili kapsam değil); iki şubede işletme geneli", async () => {
    const marinaOnly = await boundProduct("Yan Şube Adı", ["tuzla"]);
    const r = await siteActions.renameSiteItem({ siteMenuId: marinaOnly.siteMenuId, name: "Yan Şube Yeni Adı", expectName: "Yan Şube Adı" });
    assert.equal(r.ok, true, JSON.stringify(r));
    let log = await lastLog();
    assert.equal(log.action, "Sitedeki ad değişti");
    assert.equal(log.branchId, "marina");
    assert.match(log.detail ?? "", /Yan Şube Adı → Yan Şube Yeni Adı · Yan Şube$/);
    const both = await boundProduct("İki Şube Adı");
    assert.equal((await siteActions.renameSiteItem({ siteMenuId: both.siteMenuId, name: "İki Şube Yeni", expectName: "İki Şube Adı" })).ok, true);
    log = await lastLog();
    assert.equal(log.branchId, null);
    assert.match(log.detail ?? "", /· Ana Köşk ve Yan Şube$/);
  });

  test("bağlanınca ayna hemen: sitede kaldırılmış kaleme bağlanan ürün kasada kaldırılmış; kaldırılmış bağsız ürün kaldırılmamış kaleme bağlanınca menüye döner", async () => {
    const archivedId = `mnu-0${++seq}`;
    site.set(archivedId, {
      id: archivedId,
      name: "Sitede Kaldırılmış",
      categoryKey: "espresso",
      priceMinor: 12_000,
      onMenu: true,
      archived: true,
      notListed: new Set(),
      updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    const a = await panelProduct("Bağlanacak Kek", ["tuzla"]);
    const linked = await siteActions.linkProductToSite({ productId: a.id, siteMenuId: archivedId, slot: "M" });
    assert.equal(linked.ok, true, JSON.stringify(linked));
    const [pa] = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, a.id));
    assert.ok(await removedAt(pa.saleItemId!), "bağlanır bağlanmaz kaldırılmış (çekmeyi beklemez)");
    assert.equal((await kasaItem("tuzla", pa.saleItemId!))?.onMenu, false);

    const openId = `mnu-0${++seq}`;
    site.set(openId, {
      id: openId,
      name: "Sitede Açık",
      categoryKey: "espresso",
      priceMinor: 12_000,
      onMenu: true,
      archived: false,
      notListed: new Set(),
      updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    const b = await panelProduct("Kaldırılmış Kek", ["tuzla"]);
    assert.equal((await menuActions.setProductMenuRemoved({ productId: b.id, removed: true })).ok, true);
    const linked2 = await siteActions.linkProductToSite({ productId: b.id, siteMenuId: openId, slot: "M" });
    assert.equal(linked2.ok, true, JSON.stringify(linked2));
    const [pb] = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, b.id));
    assert.equal(await removedAt(pb.saleItemId!), null, "sitenin dediği: menüde");
    assert.equal((await kasaItem("tuzla", pb.saleItemId!))?.onMenu, true);
  });

  test("bağsız ürün: zaten kaldırılmışsa değişiklik yok ama hata da yok; panelin QR menüsünden de kalkar", async () => {
    const { loadPublicMenu } = await import("../src/server/data/menu");
    const names = async () => (await loadPublicMenu()).categories.flatMap((c) => c.items.map((i) => i.name));
    const p = await panelProduct("QR Kurabiyesi", ["tuzla"]);
    assert.ok((await names()).includes("QR Kurabiyesi"));
    assert.equal((await menuActions.setProductMenuRemoved({ productId: p.id, removed: true })).ok, true);
    assert.ok(!(await names()).includes("QR Kurabiyesi"), "menüden kaldırılan bağsız ürün QR menüde yok");
    assert.deepEqual(await menuActions.setProductMenuRemoved({ productId: p.id, removed: true }), { ok: true, data: { changed: false, bound: false } });
    assert.equal((await menuActions.setProductMenuRemoved({ productId: p.id, removed: false })).ok, true);
    assert.ok((await names()).includes("QR Kurabiyesi"));
  });

  test("yalnız yönetici: personelin isteği siteye gitmez, hiçbir şey yazılmaz", async () => {
    const p = await boundProduct("Yetki Latte");
    me.role = "staff";
    const r = await menuActions.setProductMenuRemoved({
      productId: p.id,
      removed: true,
    });
    assert.equal(r.ok, false);
    const c = await menuActions.setProductSiteCategory({
      productId: p.id,
      categoryKey: "cold",
    });
    assert.equal(c.ok, false);
    assert.equal(posts.length, 0);
    assert.equal(await removedAt(p.saleItemId), null);
  });
});
