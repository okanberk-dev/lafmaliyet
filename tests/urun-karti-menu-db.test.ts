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
//   Marina değişmez; kendi fiyatı olan şubeye ve ana şubeye (Tuzla) yazılmaz; iki boy tek satırda, seçenek kalemi hiç.
//   Sahte site üyelik yanıtında kalemi gerçeği gibi şubenin görünümüyle döndürür (`basePriceMinor`, `priceFrom`): kopya
//   eşitleme kaçırdıysa (Tuzla'nın fiyatı sitede değişti, Marina'nın sitede bilinmeyen kendi satırı var, Tuzla'nın zamanlı
//   fiyatı panele gelmedi) ya da site 409 `stale` derse yazılmaz, panel siteyi yeniden okur. Site yazamazsa (500, ağ, uzun
//   nedenli ret, zaman aşımı, eski site) şube eklenmiş kalır, fiyat değişmez, bildirim ve işlem geçmişi nedene göre söyler.
// - P5-Ş1-c: yeni bağlı ürün Tuzla ve Yan Şube birlikte açılınca (POST /api/panel/menu/items) Yan Şube'nin bugünkü fiyatı
//   aynı yoldan kendi satırı olur (kanıt: bağlamanın okuduğu liste); tek şubede, sitede kendi fiyatı varken ve liste şube
//   satırlarını göndermezken yazılmaz; yazılamazsa ürün açılmış kalır, uyarı ve işlem geçmişi nedene göre.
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
/** Kasadaki görsel testinin site kökü (görsel yalnız https kökten): yalnız o testte LAFFOGATO_URL */
const IMAGE_SITE = "https://gorsel.test";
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
  /** İki boylu kalemin L'si (yoksa tek boy) */
  priceMinorL?: number;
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
  let imageActions: typeof import("../src/server/actions/urun-gorseli");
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
  /** P5-Ş1-b: yalnız şube fiyatı yazımının davranışı (üyelik yazımı etkilenmez); `stale`: 409 (aynı anda başka satır) */
  let priceMode: "ok" | "500" | "network" | "timeout" | "stale" | "refused" = "ok";
  /** Sitenin uzun nedenli reddi (400 `invalid` + `message`; en çok 300 karakter okunur) */
  const LONG_REFUSAL = `Bu şubenin fiyatı şimdi yazılamaz: ${"uzun açıklama ".repeat(30)}`;
  /** Sitenin menü okumaları (panel siteyi yeniden okudu mu) */
  let gets = 0;
  /** Site okumada `writes.branchPrice` duyuruyor (false: eski site) */
  let priceWrites = true;
  /** P5-Ş1-c: site okumada şube fiyatı satırlarını (`branchPrices`) gönderiyor (false: kanıt yok) */
  let listRows = true;
  /** P5-Ş1-c: kalem açılırken sitede Yan Şube'nin kendi satırı da yazılır (kuruş; null: yazılmaz) */
  let createOwnRow: number | null = null;
  /** Kalem açmanın requestId'si → kalem (aynı istek ikinci kez gelirse aynı kalem döner) */
  const createdBy = new Map<string, string>();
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
  /** Şubenin `now` anında geçerli satırı (anı gelmiş en son satır) */
  const ruleAt = (id: string, branch: string, now: number) =>
    branchPrices
      .filter((r) => r.id === id && r.branch === branch && Date.parse(r.effectiveFrom) <= now)
      .sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))
      .at(-1) ?? null;
  /** Sitenin baseAt'i: anı gelmiş Tuzla satırı tabandır (sitenin okuması onu tabana işler) */
  const baseOf = (i: FakeItem, now = Date.now()) => {
    const L = i.priceMinorL ?? 0;
    const home = ruleAt(i.id, "tuzla", now);
    return home && home.priceMinor !== null ? { M: home.priceMinor, L: L > 0 ? (home.priceMinorL > 0 ? home.priceMinorL : L) : 0 } : { M: i.priceMinor, L };
  };
  /**
   * Fiyatlar okumanın şubesine göre (sitenin shape'i): Tuzla'da taban; öbür şubede şubenin şu anki fiyatı, yanında taban
   * ve şubenin kendi satırının anı (withBranchPrice; "tabana dön" satırında ya da satır yokken null)
   */
  const prices = (i: FakeItem, branch: string) => {
    const now = Date.now();
    const base = baseOf(i, now);
    if (branch === "tuzla") return { priceMinor: base.M, priceMinorL: base.L };
    const own = ruleAt(i.id, branch, now);
    const price =
      own && own.priceMinor !== null
        ? { priceMinor: own.priceMinor, priceMinorL: base.L > 0 ? (own.priceMinorL > 0 ? own.priceMinorL : base.L) : 0, priceFrom: own.effectiveFrom }
        : { priceMinor: base.M, priceMinorL: base.L, priceFrom: null };
    return { priceMinor: price.priceMinor, priceMinorL: price.priceMinorL, basePriceMinor: base.M, basePriceMinorL: base.L, priceFrom: price.priceFrom };
  };
  const view = (i: FakeItem, branch = "tuzla") => ({
    id: i.id,
    name: i.name,
    categoryKey: i.categoryKey,
    categoryLabel: label(i.categoryKey),
    ...prices(i, branch),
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
    // Kasadaki görsel testi: görselin açılıp açılmadığı (yalnız başlık); .webp görsel, gerisi sayfa
    if (url.origin === IMAGE_SITE) {
      return url.pathname.endsWith(".webp")
        ? new Response(null, { status: 200, headers: { "content-type": "image/webp" } })
        : new Response(null, { status: 404, headers: { "content-type": "text/html" } });
    }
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
      gets++;
      return json(200, {
        version: 1,
        now: new Date().toISOString(),
        items: [...site.values()].map((i) => view(i)),
        homeBranch: "tuzla",
        categories: CATEGORIES,
        ...(listRows ? { branchPrices } : {}),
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
        if (priceMode === "stale") return json(409, { error: "stale", item: view(i, branch), branchPrices: branchPrices.filter((r) => r.id === i.id && r.branch === branch) });
        if (priceMode === "refused") return json(400, { error: "invalid", field: "branchPrice", message: LONG_REFUSAL });
        const effectiveFrom = new Date(bp.effectiveFrom).toISOString();
        const at = branchPrices.findIndex((r) => r.id === i.id && r.branch === branch && r.effectiveFrom === effectiveFrom);
        if (at >= 0) branchPrices.splice(at, 1);
        branchPrices.push({ id: i.id, branch, priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL, effectiveFrom, createdAt: new Date().toISOString() });
        return json(200, { item: view(i, branch), branchPrices: branchPrices.filter((r) => r.id === i.id && r.branch === branch) });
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
    // Kalem açma (Yeni ürün › Müşteri menüsünde de göster): istenen şubelerde listeli, Tuzla'nın görünümüyle döner
    if (url.pathname === "/api/panel/menu/items" && method === "POST") {
      const b = JSON.parse(body || "{}") as Record<string, unknown>;
      posts.push({ path: url.pathname, body: b });
      const known = createdBy.get(String(b.requestId));
      if (known) return json(200, { item: view(site.get(known)!), created: false });
      const id = `mnu-0${++seq}`;
      const wanted = Array.isArray(b.branches) ? (b.branches as string[]) : ["tuzla"];
      const L = Number(b.priceMinorL);
      site.set(id, {
        id,
        name: String(b.name),
        categoryKey: String(b.categoryKey),
        priceMinor: Number(b.priceMinor),
        ...(L > 0 ? { priceMinorL: L } : {}),
        onMenu: b.onMenu !== false,
        archived: false,
        notListed: new Set(SITE_BRANCHES.filter((x) => !wanted.includes(x))),
        updatedAt: new Date().toISOString(),
      });
      createdBy.set(String(b.requestId), id);
      if (createOwnRow !== null) {
        const from = new Date(Date.now() - 60_000).toISOString();
        branchPrices.push({ id, branch: "marina", priceMinor: createOwnRow, priceMinorL: 0, effectiveFrom: from, createdAt: new Date().toISOString() });
      }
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
    imageActions = await import("../src/server/actions/urun-gorseli");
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
    listRows = true;
    createOwnRow = null;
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

  /** Sitede kalemi açıp panelde bağlı Tek ürün (`L` verilirse M ve L); listelenmediği site şubeleri verilir */
  async function boundProduct(name: string, notListed: string[] = [], L = 0): Promise<{ id: number; siteMenuId: string; saleItemId: number }> {
    const id = `mnu-0${++seq}`;
    site.set(id, {
      id,
      name,
      categoryKey: "espresso",
      priceMinor: 18_500,
      ...(L ? { priceMinorL: L } : {}),
      onMenu: true,
      archived: false,
      notListed: new Set(notListed),
      updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    const res = await siteActions.createProductsFromSite({
      siteMenuId: id,
      name,
      categoryId: category,
      rows: L
        ? [
            { slot: "M", size: "M" },
            { slot: "L", size: "L" },
          ]
        : [{ slot: "M", size: "Tek" }],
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

  const STALE_TAIL =
    'Fiyat yazılmadı; panel siteyi yeniden okuyor. Birkaç dakika sonra Fiyatlar › Şube fiyatı › Yan Şube › "Bugünkü fiyatları bu şubeye sabitle" listesine bakın: ürün oradaysa oradan sabitleyin, yoksa şubenin kendi fiyatı zaten var.';
  const LOG_HEAD = (name: string) => `${name} · Yan Şube (laffogato.net: uygulama, masa QR'ı ve kasa) · `;

  test("P5-Ş1-b: site şube fiyatını yazamazsa (500, ağ hatası, uzun nedenli ret) şube eklenmiş kalır, fiyatı değişmez; bildirim nedeni ve Sabitleme yolunu, işlem geçmişi önce yolu söyler; Sabitleme'den sabitlenir", async () => {
    const cases = [
      { mode: "500", core: "Siteye ulaşılamadı (HTTP 500)" },
      { mode: "network", core: "Siteye ulaşılamadı" },
      { mode: "refused", core: `Site kabul etmedi: ${LONG_REFUSAL.replace(/\s+/g, " ").trim().slice(0, 300).replace(/[.;\s]+$/, "")}` },
    ] as const;
    const pinApi = await import("../src/server/prices/pin");
    for (const c of cases) {
      // Uzun ürün adı da (120 karakter): işlem geçmişinin 500 karakterinde yapılacak iş kesilmez
      const name = c.mode === "refused" ? `Sabitlenemeyen ${"Uzun Adlı ".repeat(10)}Latte`.slice(0, 120) : `Sabitlenemeyen Latte ${c.mode}`;
      const p = await boundProduct(name, ["marina"]);
      priceMode = c.mode;
      const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
      assert.equal(r.ok, true, `${c.mode}: eylem başarılı (şube eklendi) ${JSON.stringify(r)}`);
      if (!r.ok) continue;
      assert.equal(r.data.changed, true, c.mode);
      assert.equal(r.data.pinned, null, c.mode);
      assert.equal(
        r.data.pinError,
        `Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenemedi (${c.core}); fiyat değişmedi. Sabitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir: Fiyatlar › Şube fiyatı › Yan Şube › "Bugünkü fiyatları bu şubeye sabitle" ile yeniden deneyin.`,
        c.mode,
      );
      assert.equal(posts.length, 2, `${c.mode}: üyelik ve sabitleme ${JSON.stringify(posts)}`);
      // Yarım durum sessiz değil ama şube eklenmiş: sitede listeli, kasada satışta, tabanla (fiyat değişmedi)
      assert.equal(listedAt(site.get(p.siteMenuId)!, "marina"), true, c.mode);
      assert.equal((await kasaItem("marina", p.saleItemId))?.onMenu, true, c.mode);
      assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500, c.mode);
      assert.deepEqual(siteRows(p.siteMenuId), [], `${c.mode}: satır yazılmadı`);
      const log = await lastLog();
      assert.equal(log.action, "Ürün şubenin müşteri menüsüne eklendi", c.mode);
      const full = `${LOG_HEAD(name)}fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (${c.core})`;
      assert.equal(log.detail, full.slice(0, 500), c.mode);
      assert.match(log.detail ?? "", /fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli/, `${c.mode}: kesilse de yapılacak iş kayıtta`);
      if (c.mode === "refused") assert.ok(full.length > 500, "kayıt gerçekten kesildi");
      // Sabitleme'den yeniden: site düzelince aynı kalem bugünkü fiyatıyla sabitlenir (fiyat değişmez)
      priceMode = "ok";
      const retry = await pinApi.pinBranchPrices(me, "marina", { site: [{ id: p.siteMenuId, M: 185, L: 0 }], panel: [] });
      assert.equal(retry.applied.length, 1, `${c.mode}: ${JSON.stringify(retry)}`);
      assert.deepEqual(siteRows(p.siteMenuId), [["marina", 18_500]], c.mode);
      assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500, c.mode);
    }
  });

  test("P5-Ş1-b: site şube fiyatını kabul etmiyorsa (eski site) şube eklenmiş kalır; bildirim Sabitleme'yi ancak site kabul edince önerir (kart o zamana dek listelemez)", async () => {
    const p = await boundProduct("Eski Sitede Latte", ["marina"]);
    priceWrites = false;
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    posts.length = 0;
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.data.pinned, null);
    assert.equal(
      r.data.pinError,
      'Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenemedi: site şube fiyatını henüz kabul etmiyor (laffogato.net güncel değil ya da menü çekilmedi). Fiyat değişmedi; sabitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir. Site şube fiyatını kabul edince Fiyatlar › Şube fiyatı › Yan Şube › "Bugünkü fiyatları bu şubeye sabitle" bu ürünü de listeler; oradan sabitleyin.',
    );
    assert.doesNotMatch(r.data.pinError ?? "", /ile yeniden deneyin/, "kartın listelemediği kalem için yeniden deneme önerilmez");
    assert.deepEqual(posts.map((x) => Object.keys(x.body).includes("listed")), [true], "yalnız üyelik");
    assert.equal(listedAt(site.get(p.siteMenuId)!, "marina"), true);
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500);
    assert.equal(
      (await lastLog()).detail,
      `${LOG_HEAD("Eski Sitede Latte")}fiyatı sabitlenemedi; site şube fiyatını kabul edince Fiyatlar › Şube fiyatı › Sabitleme'den sabitlenmeli (site şube fiyatını henüz kabul etmiyor)`,
    );
  });

  test("P5-Ş1-b: şube fiyatı yazımı zaman aşımına uğrarsa şube eklenmiş kalır; panel siteyi yeniden okur, bildirim sabitlemenin doğrulanamadığını ve nereye bakılacağını söyler", async () => {
    const p = await boundProduct("Yavaş Latte", ["marina"]);
    priceMode = "timeout";
    const g = gets;
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.data.pinned, null);
    assert.match(r.data.pinError ?? "", /^Yan Şube fiyatının sabitlenmesi doğrulanamadı: site 8 saniyede yanıt vermedi/);
    assert.ok(gets > g, "panel siteyi yeniden okudu");
    assert.equal(listedAt(site.get(p.siteMenuId)!, "marina"), true);
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 18_500, "fiyat değişmedi");
    assert.equal(
      (await lastLog()).detail,
      `${LOG_HEAD("Yavaş Latte")}fiyatın sabitlenmesi doğrulanamadı; Fiyatlar › Şube fiyatı › Sabitleme listesine bakılmalı (site 8 saniyede yanıt vermedi; sitede yapılmış olabilir)`,
    );
  });

  test("P5-Ş1-b tazelik: Tuzla'nın fiyatı sitede değişmiş ama panele gelmemişse (kaçan eşitleme) eski taban sabitlenmez; panel siteyi yeniden okur, eşitlenince Sabitleme'den bugünkü fiyatla", async () => {
    const p = await boundProduct("Kaçan Latte", ["marina"]);
    // Sitede taban 200 ₺ oldu; panelin haberi yok (kopyada 185 ₺)
    const it = site.get(p.siteMenuId)!;
    it.priceMinor = 20_000;
    it.updatedAt = new Date().toISOString();
    const g = gets;
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.data.changed, true);
    assert.equal(r.data.pinned, null);
    assert.equal(r.data.pinError, `Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenmedi: site ile panelin bildiği fiyat aynı değil. ${STALE_TAIL}`);
    assert.deepEqual(posts.map((x) => Object.keys(x.body).includes("listed")), [true], "yalnız üyelik; 185 ₺ yazılmadı");
    assert.deepEqual(siteRows(p.siteMenuId), []);
    assert.ok(gets > g, "panel siteyi yeniden okudu");
    // Yeniden okunan kopya sitenin tabanında: Yan Şube sitede olduğu gibi tabanla (200 ₺)
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.priceMinor, 20_000);
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 20_000);
    assert.equal(
      (await lastLog()).detail,
      `${LOG_HEAD("Kaçan Latte")}fiyatı sabitlenmedi; eşitlenince Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (site ile panelin bildiği fiyat aynı değil)`,
    );
    // Eşitlendi: Sabitleme bugünkü (200 ₺) fiyatla sabitler
    const pinApi = await import("../src/server/prices/pin");
    const retry = await pinApi.pinBranchPrices(me, "marina", { site: [{ id: p.siteMenuId, M: 200, L: 0 }], panel: [] });
    assert.equal(retry.applied.length, 1, JSON.stringify(retry));
    assert.deepEqual(siteRows(p.siteMenuId), [["marina", 20_000]]);
  });

  test("P5-Ş1-b tazelik: Yan Şube'nin sitede panelin bilmediği kendi fiyatı varsa üstüne taban yazılmaz; panel siteyi yeniden okur, kendi fiyatı korunur ve Sabitleme'de listelenmez", async () => {
    const p = await boundProduct("Gizli Fiyatlı Latte", ["marina"]);
    // Sitede Yan Şube'nin kendi satırı (195 ₺, bir saat önceden); panelin kopyasında yok
    branchPrices.push({
      id: p.siteMenuId,
      branch: "marina",
      priceMinor: 19_500,
      priceMinorL: 0,
      effectiveFrom: new Date(Date.now() - 3_600_000).toISOString(),
      createdAt: new Date().toISOString(),
    });
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.data.pinned, null);
    assert.equal(r.data.pinError, `Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenmedi: site ile panelin bildiği fiyat aynı değil. ${STALE_TAIL}`);
    assert.deepEqual(posts.map((x) => Object.keys(x.body).includes("listed")), [true], "yalnız üyelik");
    assert.deepEqual(siteRows(p.siteMenuId), [["marina", 19_500]], "sitedeki kendi satırı olduğu gibi");
    // Yeniden okunan kopyada satır var: Yan Şube kendi fiyatıyla, Tuzla tabanla
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 19_500);
    assert.equal((await kasaItem("tuzla", p.saleItemId))?.priceMinor, 18_500);
    // Sabitleme'nin sunucusu da yazmaz: kendi fiyatı var
    posts.length = 0;
    const pinApi = await import("../src/server/prices/pin");
    const retry = await pinApi.pinBranchPrices(me, "marina", { site: [{ id: p.siteMenuId, M: 195, L: 0 }], panel: [] });
    assert.deepEqual(
      { applied: retry.applied.length, skipped: retry.skipped.map((x) => x.reason) },
      { applied: 0, skipped: ["Şubenin kendi fiyatı zaten var"] },
    );
    assert.equal(posts.length, 0);
  });

  test("P5-Ş1-b: Tuzla'nın zamanlı fiyatı yürürlüğe girdi ama panele gelmediyse eklerken sabitlenmez (eski taban yazılırdı); panel siteyi yeniden okur", async () => {
    const p = await boundProduct("Zamanlı Latte", ["marina"]);
    // Tuzla'nın zamanlı fiyatı (200 ₺) birazdan: panel çeker (anı gelmemiş satır), sonra anı gelir; panel yeniden çekmez
    const at = Math.ceil(Date.now() / 1000) * 1000 + 1000;
    branchPrices.push({ id: p.siteMenuId, branch: "tuzla", priceMinor: 20_000, priceMinorL: 0, effectiveFrom: new Date(at).toISOString(), createdAt: new Date().toISOString() });
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    posts.length = 0;
    await new Promise((done) => setTimeout(done, at - Date.now() + 1_100));
    const g = gets;
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.data.pinned, null);
    assert.equal(r.data.pinError, `Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenmedi: Tuzla'nın yürürlüğe giren zamanlı fiyatı panele henüz gelmedi. ${STALE_TAIL}`);
    assert.deepEqual(posts.map((x) => Object.keys(x.body).includes("listed")), [true], "yalnız üyelik; 185 ₺ yazılmadı");
    assert.deepEqual(siteRows(p.siteMenuId), [["tuzla", 20_000]]);
    assert.ok(gets > g, "panel siteyi yeniden okudu");
    assert.equal((await kasaItem("marina", p.saleItemId))?.priceMinor, 20_000, "Yan Şube sitede olduğu gibi yeni tabanla");
    assert.match((await lastLog()).detail ?? "", /fiyatı sabitlenmedi; eşitlenince Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli \(Tuzla'nın yürürlüğe giren zamanlı fiyatı panele henüz gelmedi\)$/);
  });

  test("P5-Ş1-b: site sabitlemeyi 409 stale ile reddederse şube eklenmiş kalır; bildirim kendi metniyle (tabanla sattığını söylemez), panel siteyi yeniden okur", async () => {
    const p = await boundProduct("Çakışan Latte", ["marina"]);
    priceMode = "stale";
    const g = gets;
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.data.pinned, null);
    assert.equal(r.data.pinError, `Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenmedi: sitede bu şubeye aynı anda başka bir fiyat yazıldı. ${STALE_TAIL}`);
    assert.doesNotMatch(r.data.pinError ?? "", /satış fiyatıyla satıyor|Önce o satırı iptal edin|başka bir an seçin/);
    assert.equal(posts.length, 2, JSON.stringify(posts));
    assert.deepEqual(siteRows(p.siteMenuId), []);
    assert.ok(gets > g, "panel siteyi yeniden okudu");
    assert.equal(listedAt(site.get(p.siteMenuId)!, "marina"), true);
    assert.equal(
      (await lastLog()).detail,
      `${LOG_HEAD("Çakışan Latte")}fiyatı sabitlenmedi; eşitlenince Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (sitede bu şubeye aynı anda başka bir fiyat yazıldı)`,
    );
  });

  test("P5-Ş1-b: iki boylu ürün: eklenen şubenin bugünkü M ve L fiyatı tek satırda sabitlenir; Tuzla'nın iki fiyatı değişince şubeninkiler değişmez", async () => {
    const p = await boundProduct("İki Boy Latte", ["marina"], 22_000);
    const r = await branchActions.setProductCustomerMenu({ productId: p.id, branchId: "marina", listed: true });
    assert.deepEqual(r, { ok: true, data: { changed: true, branch: "Yan Şube", pinned: { M: 185, L: 220 }, pinError: null } });
    const pin = posts[1].body.branchPrice as { priceMinor: number; priceMinorL: number };
    assert.deepEqual({ M: pin.priceMinor, L: pin.priceMinorL }, { M: 18_500, L: 22_000 });
    const marina = await kasaItem("marina", p.saleItemId);
    assert.deepEqual({ M: marina?.priceMinor, L: marina?.priceMinorL }, { M: 18_500, L: 22_000 });
    assert.match((await lastLog()).detail ?? "", /· fiyatı şubenin kendi fiyatı oldu: 185\s₺ \/ 220\s₺ \(değişmedi\)$/);
    const it = site.get(p.siteMenuId)!;
    it.priceMinor = 19_000;
    it.priceMinorL = 23_000;
    it.updatedAt = new Date().toISOString();
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    const tuzla = await kasaItem("tuzla", p.saleItemId);
    const after = await kasaItem("marina", p.saleItemId);
    assert.deepEqual({ M: tuzla?.priceMinor, L: tuzla?.priceMinorL }, { M: 19_000, L: 23_000 });
    assert.deepEqual({ M: after?.priceMinor, L: after?.priceMinorL }, { M: 18_500, L: 22_000 }, "iki boy da şubenin kendi fiyatı");
  });

  test("P5-Ş1-b: seçenek kalemi (fiyatı her şubede sitenin tabanı) eklenen şubeye sabitlenmez; siteye şube fiyatı gitmez", async () => {
    // Sitenin üyelik ucu seçenek kalemini zaten reddeder (400 `id`); sunucu da sabitlemez
    site.set("mnu-0080", { id: "mnu-0080", name: "Ekstra Shot", categoryKey: "espresso", priceMinor: 2_500, onMenu: true, archived: false, notListed: new Set(), updatedAt: new Date().toISOString() });
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    posts.length = 0;
    const pinApi = await import("../src/server/prices/pin");
    const view = { priceMinor: 2_500, priceMinorL: 0, basePriceMinor: 2_500, basePriceMinorL: 0, priceFrom: null };
    const r = await pinApi.pinAddedBranch(me, { siteMenuId: "mnu-0080", branch: "marina", branches: ["tuzla", "marina"], view });
    assert.deepEqual(r, { kind: "none" });
    assert.equal(posts.length, 0);
    site.delete("mnu-0080");
  });

  /** Yeni ürün › "Müşteri menüsünde de göster" (P5-Ş1-c): seçilen şubelerle sitede açılır ve bağlanır */
  async function newOnSite(name: string, branches: string[], o: { priceMinor?: number; priceMinorL?: number } = {}) {
    const r = await siteActions.createProductOnSite({
      requestId: crypto.randomUUID(),
      name,
      categoryId: category,
      size: o.priceMinorL ? "M" : "Tek",
      copyFromId: null,
      siteName: name,
      categoryKey: "espresso",
      priceMinor: o.priceMinor ?? 21_000,
      priceMinorL: o.priceMinorL ?? 0,
      taxRatePct: null,
      onMenu: true,
      branches,
    });
    assert.equal(r.ok, true, JSON.stringify(r));
    const data = r.ok ? r.data : null;
    assert.equal(data?.status, "created", JSON.stringify(data));
    if (data?.status !== "created") throw new Error("ürün açılmadı");
    const [p] = await db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, name)).limit(1);
    return { r: data, siteMenuId: data.siteMenuId, saleItemId: p.saleItemId! };
  }
  const pinPosts = () => posts.filter((x) => x.path === "/api/panel/menu" && x.body.branchPrice !== undefined);
  /** Taban (Tuzla'nın fiyatı) sitede değişir ve panele gelir */
  async function baseChanges(siteMenuId: string, M: number, L?: number) {
    const it = site.get(siteMenuId)!;
    it.priceMinor = M;
    if (L !== undefined) it.priceMinorL = L;
    it.updatedAt = new Date().toISOString();
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
  }

  test("P5-Ş1-c: yeni bağlı ürün Tuzla ve Yan Şube birlikte seçilerek açılınca Yan Şube'nin bugünkü fiyatı kendi satırı olur; Tuzla'nın fiyatı sonra değişince Yan Şube değişmez", async () => {
    const t0 = Date.now();
    const n = await newOnSite("Birlikte Latte", ["tuzla", "marina"]);
    assert.deepEqual(
      posts.map((x) => x.path),
      ["/api/panel/menu/items", "/api/panel/menu"],
      "önce kalem açılır, sonra Yan Şube'nin satırı",
    );
    const pin = pinPosts()[0]?.body as { id: string; branch: string; actor: string; branchPrice: { priceMinor: number; priceMinorL: number; effectiveFrom: string } } | undefined;
    assert.ok(pin, "Yan Şube'nin satırı siteye yazıldı");
    assert.deepEqual(
      { id: pin.id, branch: pin.branch, actor: pin.actor, priceMinor: pin.branchPrice.priceMinor, priceMinorL: pin.branchPrice.priceMinorL },
      { id: n.siteMenuId, branch: "marina", actor: `${me.name} (şubeye eklenirken)`, priceMinor: 21_000, priceMinorL: 0 },
      "bugünkü fiyat (açılıştaki), Kim P5-Ş1'inki; Tuzla'ya yazılmaz",
    );
    const at = Date.parse(pin.branchPrice.effectiveFrom);
    assert.ok(at <= Date.now() && at >= t0 - 1_000, "an: Hemen");
    assert.deepEqual(n.r.pinned, [{ branch: "Yan Şube", price: { M: 210, L: 0 } }]);
    assert.equal(n.r.pinError, null);
    assert.deepEqual(siteRows(n.siteMenuId), [["marina", 21_000]]);
    assert.equal((await kasaItem("marina", n.saleItemId))?.priceMinor, 21_000, "fiyat değişmez");
    const log = await lastLog();
    assert.equal(log.branchId, "marina");
    assert.match(log.detail ?? "", /^Birlikte Latte · Yan Şube · fiyatı şubenin kendi fiyatı oldu: 210\s₺ \(değişmedi\)$/);
    // Tuzla'nın fiyatı (taban) sonra 230 ₺: Tuzla değişir, Yan Şube 210 ₺'de kalır
    await baseChanges(n.siteMenuId, 23_000);
    assert.equal((await kasaItem("tuzla", n.saleItemId))?.priceMinor, 23_000);
    assert.equal((await kasaItem("marina", n.saleItemId))?.priceMinor, 21_000, "Yan Şube Tuzla'yı izlemez");
  });

  test("P5-Ş1-c: yalnız Tuzla ya da yalnız Yan Şube seçilerek açılan üründe şube fiyatı yazılmaz (ilk şube); iki boylu üründe M ve L tek satırda", async () => {
    const tuzla = await newOnSite("Yalnız Köşk Keki", ["tuzla"]);
    const marina = await newOnSite("Yalnız Yan Keki", ["marina"]);
    assert.deepEqual(pinPosts(), [], "tek şubede sabitleme yok");
    assert.deepEqual([tuzla.r.pinned, tuzla.r.pinError, marina.r.pinned, marina.r.pinError], [[], null, [], null]);
    posts.length = 0;
    const two = await newOnSite("İki Boy Birlikte", ["tuzla", "marina"], { priceMinor: 18_000, priceMinorL: 22_000 });
    const body = pinPosts()[0]?.body.branchPrice as { priceMinor: number; priceMinorL: number } | undefined;
    assert.deepEqual(body && { M: body.priceMinor, L: body.priceMinorL }, { M: 18_000, L: 22_000 });
    assert.deepEqual(two.r.pinned, [{ branch: "Yan Şube", price: { M: 180, L: 220 } }]);
    await baseChanges(two.siteMenuId, 19_000, 23_000);
    const after = await kasaItem("marina", two.saleItemId);
    assert.deepEqual({ M: after?.priceMinor, L: after?.priceMinorL }, { M: 18_000, L: 22_000 }, "iki boy da Yan Şube'nin kendi fiyatı");
  });

  test("P5-Ş1-c: Yan Şube'nin sitede kendi fiyatı varsa ezilmez; site şube satırlarını göndermiyorsa (kanıt yok) hiçbir fiyat yazılmaz, uyarı verilir", async () => {
    createOwnRow = 19_500;
    const own = await newOnSite("Kendi Fiyatlı Kek", ["tuzla", "marina"]);
    assert.deepEqual(pinPosts(), [], "kendi fiyatının üstüne yazılmaz");
    assert.deepEqual([own.r.pinned, own.r.pinError], [[], null]);
    assert.deepEqual(siteRows(own.siteMenuId), [["marina", 19_500]]);
    assert.equal((await kasaItem("marina", own.saleItemId))?.priceMinor, 19_500);
    createOwnRow = null;
    listRows = false;
    posts.length = 0;
    const g = gets;
    const blind = await newOnSite("Kanıtsız Kek", ["tuzla", "marina"]);
    assert.deepEqual(pinPosts(), [], "kanıt yok: yazılmaz");
    assert.deepEqual(blind.r.pinned, []);
    assert.equal(blind.r.pinError, `Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenmedi: sitenin yanıtı şubenin fiyatını doğrulamadı. ${STALE_TAIL}`);
    assert.ok(gets > g, "panel siteyi yeniden okur");
    assert.match((await lastLog()).detail ?? "", /^Kanıtsız Kek · Yan Şube · fiyatı sabitlenmedi; eşitlenince Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli \(sitenin yanıtı şubenin fiyatını doğrulamadı\)$/);
  });

  test("P5-Ş1-c: kalem açıldı ama Yan Şube'nin fiyatı yazılamadı (500, zaman aşımı, eski site): ürün açılmış kalır, fiyat değişmez; uyarı ve işlem geçmişi nedene göre", async () => {
    priceMode = "500";
    const failed = await newOnSite("Yazılamayan Kek", ["tuzla", "marina"]);
    assert.equal(pinPosts().length, 1, "denendi");
    assert.deepEqual(failed.r.pinned, []);
    assert.equal(
      failed.r.pinError,
      'Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenemedi (Siteye ulaşılamadı (HTTP 500)); fiyat değişmedi. Sabitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir: Fiyatlar › Şube fiyatı › Yan Şube › "Bugünkü fiyatları bu şubeye sabitle" ile yeniden deneyin.',
    );
    assert.deepEqual(siteRows(failed.siteMenuId), []);
    assert.equal(listedAt(site.get(failed.siteMenuId)!, "marina"), true, "ürün Yan Şube'de açık");
    assert.equal((await kasaItem("marina", failed.saleItemId))?.priceMinor, 21_000, "fiyat değişmedi");
    assert.equal((await lastLog()).detail, "Yazılamayan Kek · Yan Şube · fiyatı sabitlenemedi; Fiyatlar › Şube fiyatı › Sabitleme'den yeniden denenmeli (Siteye ulaşılamadı (HTTP 500))");
    priceMode = "timeout";
    posts.length = 0;
    const slow = await newOnSite("Yavaş Kek", ["tuzla", "marina"]);
    assert.match(slow.r.pinError ?? "", /^Yan Şube fiyatının sabitlenmesi doğrulanamadı: site 8 saniyede yanıt vermedi/);
    assert.deepEqual(slow.r.pinned, []);
    priceMode = "ok";
    priceWrites = false;
    assert.equal((await siteActions.syncSiteMenuNow()).ok, true);
    posts.length = 0;
    const old = await newOnSite("Eski Sitede Kek", ["tuzla", "marina"]);
    assert.deepEqual(pinPosts(), [], "şube fiyatını kabul etmeyen siteye yazılmaz");
    assert.equal(
      old.r.pinError,
      'Yan Şube fiyatı şubenin kendi fiyatı olarak sabitlenemedi: site şube fiyatını henüz kabul etmiyor (laffogato.net güncel değil ya da menü çekilmedi). Fiyat değişmedi; sabitlenene dek ürünün fiyatı değişirse bu şubedeki fiyat da değişebilir. Site şube fiyatını kabul edince Fiyatlar › Şube fiyatı › Yan Şube › "Bugünkü fiyatları bu şubeye sabitle" bu ürünü de listeler; oradan sabitleyin.',
    );
    assert.equal((await kasaItem("marina", old.saleItemId))?.priceMinor, 21_000);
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
  test("kasadaki görsel (7 Ara): yalnız yönetici; adres sitenin kökünde ve açılıyor; rev ve üye şubelerin işareti; kaldırma; arşivli kalem reddedilir", async () => {
    const p = await panelProduct("Görselli Kurabiye", ["tuzla"]);
    const rev = async () => (await db.select({ rev: s.saleItems.rev, url: s.saleItems.imageUrl }).from(s.saleItems).where(eq(s.saleItems.id, p.saleItemId)))[0];
    const site0 = process.env.LAFFOGATO_URL;
    process.env.LAFFOGATO_URL = IMAGE_SITE;
    try {
      const url = `${IMAGE_SITE}/menu/studio/kurabiye.webp`;
      // Yönetici olmayan: hiçbir şey yazılmaz
      me.role = "staff";
      const denied = await imageActions.setProductImage({ productId: p.id, url });
      assert.equal(denied.ok, false);
      assert.match(!denied.ok ? denied.error : "", /yalnız yönetici/);
      me.role = "admin";
      const r0 = await rev();
      assert.equal(r0.url, null);

      // Kök dışı, http ve açılmayan adres: hiçbir şey yazılmaz
      for (const bad of ["https://baska.example/a.webp", `http://gorsel.test/a.webp`, `${IMAGE_SITE}/sayfa`]) {
        const r = await imageActions.setProductImage({ productId: p.id, url: bad });
        assert.equal(r.ok, false, bad);
      }
      assert.deepEqual(await rev(), r0);

      const before = await marks();
      const ok = await imageActions.setProductImage({ productId: p.id, url });
      assert.deepEqual(ok, { ok: true, data: { changed: true, url } });
      const r1 = await rev();
      assert.equal(r1.url, url);
      assert.equal(r1.rev, r0.rev + 1, "kalemin sürümü bir artar");
      const mid = await marks();
      assert.equal(mid.tuzla, (before.tuzla ?? 0) + 1, "üye şubenin işareti");
      assert.equal(mid.marina ?? 0, before.marina ?? 0, "üye olmayan şubenin işareti oynamaz");
      assert.equal((await kasaItem("tuzla", p.saleItemId))?.imageUrl, url);
      assert.equal((await lastLog()).action, "Ürünün kasadaki görseli verildi");

      // Aynı adres: yazım ve işaret yok
      assert.deepEqual(await imageActions.setProductImage({ productId: p.id, url }), { ok: true, data: { changed: false, url } });
      assert.equal((await rev()).rev, r1.rev);
      assert.deepEqual(await marks(), mid);

      // Kaldır
      assert.deepEqual(await imageActions.setProductImage({ productId: p.id, url: null }), { ok: true, data: { changed: true, url: null } });
      assert.deepEqual(await rev(), { rev: r1.rev + 1, url: null });

      // Arşivli (emekli) kalem: reddedilir, yazılmaz
      await db.update(s.saleItems).set({ archivedAt: new Date() }).where(eq(s.saleItems.id, p.saleItemId));
      const archived = await imageActions.setProductImage({ productId: p.id, url });
      assert.equal(archived.ok, false);
      assert.equal((await rev()).url, null);
      await db.update(s.saleItems).set({ archivedAt: null }).where(eq(s.saleItems.id, p.saleItemId));
    } finally {
      process.env.LAFFOGATO_URL = site0;
      me.role = "admin";
    }
  });
});
