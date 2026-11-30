// Ürünler › Yeni ürün › "Sitede de satılsın" (B2; docs/SITE-MENU.md › Sitede de satılsın) gerçek Postgres'te ve sitenin
// sahte uçlarıyla: laffogato.net'e hiç gidilmez, imzalı GET /api/panel/menu ve POST /api/panel/menu/items bellekteki bir
// siteye yönlenir. Kalem sitede açılır, panel ürün(ler)i aynı istekte açılıp bağlanır. Sitenin üç yanıtı (201
// `created:true`, 200 `created:false`, 409 `duplicate_name`) site ile sözleşme notundaki gibi işlenir: sonucu bilinmeyen
// denemeden (zaman aşımı) sonra gelen 409 "ilk denemede açılmış" sayılır. Zaman aşımında ve 5xx'te panelde hiçbir
// ürün yazılmaz; sitenin `writes.create` duyurusu yokken, site bağı yokken ve yönetici olmayanda eylem reddeder. Bu
// adımda seçenek yalnız ana şube (sitenin `homeBranch`'ı) için ürün açar: şube seçimi Tümü ya da ana şubeyken açılır,
// başka şube seçiliyken eylem reddeder ve siteye istek gitmez.
//
// SITE_EKLE_TEST_DATABASE_URL (yoksa FIFO_TEST_DATABASE_URL) verilmezse atlanır. Bir Postgres sunucusunun adresi
// (veritabanı oluşturabilen kullanıcı): test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: SITE_EKLE_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/site-urun-ekle-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SITE_EKLE_TEST_DATABASE_URL ?? process.env.FIFO_TEST_DATABASE_URL;
const DB_NAME = `laffogato_site_ekle_${process.pid}`;
const SECRET = "site-urun-ekle-test-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";
const CATEGORIES = [
  { key: "espresso", label: "Espresso bazlı" },
  { key: "soguk", label: "Soğuk kahveler" },
];

describe("Yeni ürün sitede de açılır: sahte siteyle", { skip: !SERVER_URL && "SITE_EKLE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/site-menu");
  let productActions: typeof import("../src/server/actions/products");
  let UserError: typeof import("../src/server/user-error").UserError;
  let withBranchScope: typeof import("../src/server/branch-scope").withBranchScope;
  let category = 0;
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Deneme Yönetici", role: "admin" as "admin" | "staff" };

  // Bellekteki site
  const site = new Map<string, SiteMenuItem>();
  let seq = 900;
  /** writes.create duyurusu */
  let announce = true;
  /** homeBranch duyurusu (eski site göndermez) */
  let sendHome = true;
  /** Site aynı requestId'yi tanır mı (200 created:false); tanımazsa aynı ad 409 (sözleşme notu) */
  let remembers = true;
  /** POST'un davranışı: normal, açıp yanıtı kaybetme (zaman aşımı), açmadan zaman aşımı, 500 */
  let postMode: "normal" | "timeout-after" | "timeout-before" | "500" = "normal";
  /** GET 503 döner (sitede açıldı, panel listeyi alamadı) */
  let getDown = false;
  const posts: { body: Record<string, unknown>; signed: boolean }[] = [];
  /** Sitenin menüsünü okuma sayısı (sayfanın eşitlemesi) */
  let gets = 0;
  const byRequest = new Map<string, string>();

  const item = (id: string, name: string, o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
    id,
    name,
    categoryKey: "espresso",
    categoryLabel: "Espresso bazlı",
    priceMinor: 18_500,
    priceMinorL: 20_500,
    isActive: true,
    sortOrder: 1,
    updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
    ...o,
  });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const key = (n: string) => n.replace(/\s+/g, " ").trim().toLocaleLowerCase("tr-TR");
  const timeout = () => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  };

  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const signed = verifySignature(SECRET, { method, url, body, timestamp: headers[TIMESTAMP_HEADER] ?? null, signature: headers[SIGNATURE_HEADER] ?? null });
    if (url.pathname === "/api/panel/menu" && method === "GET") {
      if (!signed) return json(401, { error: "unauthorized" });
      gets++;
      if (getDown) return json(503, { error: "unavailable" });
      return json(200, {
        version: 1,
        now: new Date().toISOString(),
        items: [...site.values()],
        ...(sendHome ? { homeBranch: "tuzla" } : {}),
        categories: CATEGORIES,
        writes: { expect: true, ...(announce ? { create: true } : {}) },
      });
    }
    if (url.pathname === "/api/panel/menu/items" && method === "POST") {
      const b = JSON.parse(body) as Record<string, unknown>;
      posts.push({ body: b, signed });
      if (!signed) return json(401, { error: "unauthorized" });
      if (postMode === "timeout-before") timeout();
      if (postMode === "500") return json(500, { error: "unavailable" });
      const known = byRequest.get(String(b.requestId));
      if (known && remembers) return json(200, { item: site.get(known), created: false });
      const same = [...site.values()].find((i) => key(i.name) === key(String(b.name)));
      if (same) return json(409, { error: "duplicate_name", item: same });
      const id = `mnu-0${++seq}`;
      const created = item(id, String(b.name), {
        categoryKey: String(b.categoryKey),
        categoryLabel: CATEGORIES.find((c) => c.key === b.categoryKey)?.label ?? "",
        priceMinor: Number(b.priceMinor),
        priceMinorL: Number(b.priceMinorL),
        isActive: b.onMenu !== false,
        updatedAt: new Date().toISOString(),
      });
      site.set(id, created);
      byRequest.set(String(b.requestId), id);
      if (postMode === "timeout-after") timeout();
      return json(201, { item: created, created: true });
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
      AUTH_SECRET: "site-urun-ekle-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: SECRET,
      LAFFOGATO_URL: SITE,
    });
    globalThis.fetch = fakeSite as typeof fetch;
    // "server-only" Next'in sunucu derlemesi dışında hata fırlatır; oturum ve sayfa yenileme taklit edilir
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
    // Yönetici olmayan: gerçek requireAdmin ana ekrana yönlendirir; burada eylem hiçbir şey yapmadan düşer
    const requireAdmin = async () => {
      if (me.role !== "admin") throw new UserError("Bu işlem yalnız yöneticinin");
      return me;
    };
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin });
    actions = await import("../src/server/actions/site-menu");
    productActions = await import("../src/server/actions/products");
    withBranchScope = (await import("../src/server/branch-scope")).withBranchScope;
    // Şube kütüğü: ana şube ve öteki şube (adlar uydurma: ad panelin listesinden okunur, koda gömülü değil)
    await db
      .insert(s.branches)
      .values([
        { id: "tuzla", name: "Ana Köşk", kind: "fiziksel", posSource: "modpos", sortOrder: 1 },
        { id: "marina", name: "Yan Şube", kind: "fiziksel", posSource: "asilpos", sortOrder: 2 },
      ])
      .onConflictDoUpdate({ target: s.branches.id, set: { name: sql`excluded.name` } });
    const [c] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    category = c.id;
    await db.insert(s.products).values([{ categoryId: category, name: "Latte", size: "M", price: 170, sortOrder: 1 }]);
    site.set("mnu-0100", item("mnu-0100", "Latte"));
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    announce = true;
    sendHome = true;
    remembers = true;
    postMode = "normal";
    getDown = false;
    me.role = "admin";
    process.env.KARAOKE_SYNC_SECRET = SECRET;
    // Panelin site kopyası ve bayrağı güncel (sayfanın çekmesi)
    const r = await actions.syncSiteMenuNow();
    assert.equal(r.ok, true, JSON.stringify(r));
    posts.length = 0;
  });

  const rows = (name: string) =>
    db
      .select({ id: s.products.id, size: s.products.size, price: s.products.price, showOnMenu: s.products.showOnMenu, siteMenuId: s.products.siteMenuId, slot: s.products.siteMenuSlot })
      .from(s.products)
      .where(eq(s.products.name, name))
      .orderBy(s.products.size);
  const productCount = async () => (await db.select({ id: s.products.id }).from(s.products)).length;
  const logs = async (action: string) => (await db.select({ detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, action))).map((l) => l.detail);
  const input = (o: Partial<Parameters<typeof actions.createProductOnSite>[0]> = {}): Parameters<typeof actions.createProductOnSite>[0] => ({
    requestId: crypto.randomUUID(),
    name: "Fıstıklı Latte",
    categoryId: category,
    size: "M",
    copyFromId: null,
    siteName: "Fıstıklı Latte",
    categoryKey: "espresso",
    priceMinor: 19_000,
    priceMinorL: 21_000,
    taxRatePct: null,
    onMenu: true,
    ...o,
  });
  const siteNamed = (name: string) => [...site.values()].filter((i) => key(i.name) === key(name));

  test("seçenek kapalı: bugünkü Yeni ürün, siteye istek gitmez, ürün bağlı açılmaz", async () => {
    const res = await productActions.createProduct({ name: "Panel Çayı", size: "Tek", categoryId: category, price: 60 });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(posts.length, 0);
    const [p] = await rows("Panel Çayı");
    assert.deepEqual([p.size, p.price, p.siteMenuId], ["Tek", 60, null]);
    assert.ok((await logs("Yeni ürün")).includes("Panel Çayı Tek"), "bugünkü işlem geçmişi satırı");
  });

  test("201: siteye doğru gövde ve imza; M ve L sitenin fiyatıyla açılır ve yeni kaleme bağlanır", async () => {
    const req = input();
    const res = await actions.createProductOnSite(req);
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(posts.length, 1);
    assert.equal(posts[0].signed, true, "panelin anahtarıyla imzalı");
    assert.deepEqual(posts[0].body, {
      requestId: req.requestId,
      actor: "Deneme Yönetici",
      name: "Fıstıklı Latte",
      categoryKey: "espresso",
      priceMinor: 19_000,
      priceMinorL: 21_000,
      taxRatePct: null,
      onMenu: true,
    });
    const r = res.ok ? res.data : null;
    assert.equal(r?.status, "created");
    if (r?.status !== "created") return;
    assert.equal(r.recovered, false);
    assert.equal(r.onMenu, true);
    assert.equal(r.adminUrl, `${SITE}/admin/menu/${r.siteMenuId}/duzenle`);
    const got = await rows("Fıstıklı Latte");
    assert.deepEqual(
      got.map((p) => [p.size, p.price, p.siteMenuId, p.slot, p.showOnMenu]),
      [
        ["L", 210, r.siteMenuId, "L", true],
        ["M", 190, r.siteMenuId, "M", true],
      ],
    );
    assert.deepEqual(await logs("Yeni ürün (sitede de açıldı)"), [`Fıstıklı Latte M, L → Fıstıklı Latte (${r.siteMenuId}): M 190 ₺, L 210 ₺`]);
  });

  test("tek fiyat, menüde gizli, KDV oranlı: seçilen boyda tek ürün, QR menüde gizli", async () => {
    const res = await actions.createProductOnSite(input({ name: "Limonata", siteName: "Ev Limonatası", categoryKey: "soguk", priceMinor: 12_050, priceMinorL: 0, size: "Tek", taxRatePct: 10, onMenu: false }));
    assert.equal(res.ok && res.data.status, "created", JSON.stringify(res));
    assert.deepEqual([posts[0].body.name, posts[0].body.taxRatePct, posts[0].body.onMenu, posts[0].body.priceMinorL], ["Ev Limonatası", 10, false, 0]);
    const [p] = await rows("Limonata");
    assert.deepEqual([p.size, p.price, p.slot, p.showOnMenu], ["Tek", 120.5, "M", false]);
  });

  test("200 created:false: zaman aşımından sonra Tekrar dene aynı kalemi döner, tek kalem açılır", async () => {
    const req = input({ name: "Kestaneli Latte", siteName: "Kestaneli Latte" });
    const before = await productCount();
    postMode = "timeout-after";
    const first = await actions.createProductOnSite(req);
    assert.equal(first.ok && first.data.status, "retry", JSON.stringify(first));
    assert.match(first.ok && first.data.status === "retry" ? first.data.message : "", /Tekrar dene güvenlidir/);
    assert.equal(await productCount(), before, "zaman aşımında panelde ürün yazılmaz");
    postMode = "normal";
    const again = await actions.createProductOnSite(req);
    assert.equal(again.ok && again.data.status, "created", JSON.stringify(again));
    assert.equal(again.ok && again.data.status === "created" && again.data.recovered, true);
    assert.equal(posts.length, 2);
    assert.equal(posts[1].body.requestId, req.requestId, "aynı requestId");
    assert.equal(siteNamed("Kestaneli Latte").length, 1, "sitede tek kalem");
    assert.equal((await rows("Kestaneli Latte")).length, 2);
  });

  test("409 duplicate_name: ilk denemede hata, hiçbir şey yazılmaz; sonucu bilinmeyen denemeden sonra ilk denemede açılmış sayılıp bağlanır", async () => {
    // Sitede panelin kopyası alındıktan sonra açılmış aynı adlı kalem: panel bilmez, site 409 der
    site.set("mnu-0700", item("mnu-0700", "Muzlu Latte"));
    const before = await productCount();
    const dup = await actions.createProductOnSite(input({ name: "Muzlu Latte", siteName: "MUZLU  latte" }));
    assert.equal(dup.ok && dup.data.status, "duplicate", JSON.stringify(dup));
    if (dup.ok && dup.data.status === "duplicate") {
      assert.equal(dup.data.message, "Sitede aynı adla bir ürün var: Muzlu Latte. Onu bağlayın ya da başka ad yazın.");
      assert.equal(dup.data.siteMenuId, "mnu-0700");
    }
    assert.equal(await productCount(), before);
    assert.deepEqual(await rows("Muzlu Latte"), []);

    // Site requestId'yi tanımıyor: zaman aşımından sonra aynı istek 409 alır, kalem o denemede açılmıştır
    remembers = false;
    const req = input({ name: "Hindistan Cevizli Latte", siteName: "Hindistan Cevizli Latte", priceMinorL: 0 });
    postMode = "timeout-after";
    const first = await actions.createProductOnSite(req);
    assert.equal(first.ok && first.data.status, "retry", JSON.stringify(first));
    postMode = "normal";
    const again = await actions.createProductOnSite(req);
    assert.equal(again.ok && again.data.status, "created", JSON.stringify(again));
    const id = siteNamed("Hindistan Cevizli Latte")[0]?.id;
    assert.ok(id, "kalem sitede");
    assert.deepEqual(
      (await rows("Hindistan Cevizli Latte")).map((p) => [p.siteMenuId, p.slot]),
      [[id, "M"]],
    );
    const detail = (await logs("Yeni ürün (sitede de açıldı)")).find((d) => d?.startsWith("Hindistan Cevizli Latte"));
    assert.match(detail ?? "", /kalem ilk denemede sitede açılmıştı/);
  });

  test("panelin kopyasında aynı adlı kalem: istek gitmez", async () => {
    const res = await actions.createProductOnSite(input({ name: "Yeni Latte", siteName: "latte" }));
    assert.equal(res.ok && res.data.status, "duplicate", JSON.stringify(res));
    assert.equal(posts.length, 0);
  });

  test("panelde aynı ad + boy: istek gitmez", async () => {
    const res = await actions.createProductOnSite(input({ name: "LATTE", siteName: "Sütlü Latte" }));
    assert.equal(res.ok, false, JSON.stringify(res));
    assert.match(res.ok ? "" : res.error, /“Latte · M” panelde zaten var/);
    assert.equal(posts.length, 0);
  });

  test("zaman aşımı ve 5xx: panelde hiçbir şey yazılmaz, sitede kalem yok", async () => {
    const before = await productCount();
    const logged = (await logs("Yeni ürün (sitede de açıldı)")).length;
    postMode = "timeout-before";
    const slow = await actions.createProductOnSite(input({ name: "Ballı Latte", siteName: "Ballı Latte" }));
    assert.equal(slow.ok && slow.data.status, "retry", JSON.stringify(slow));
    postMode = "500";
    const broken = await actions.createProductOnSite(input({ name: "Ballı Latte", siteName: "Ballı Latte" }));
    assert.equal(broken.ok && broken.data.status, "retry", JSON.stringify(broken));
    assert.equal(broken.ok && broken.data.status === "retry" ? broken.data.message : "", "Siteye ulaşılamadı; ürün eklenmedi. Tekrar dene.");
    assert.equal(await productCount(), before);
    assert.equal((await logs("Yeni ürün (sitede de açıldı)")).length, logged);
    assert.deepEqual(siteNamed("Ballı Latte"), []);
  });

  test("sitede açıldı ama panelde açılamadı: kalem sitede kalır, kurtarma yolu söylenir; Tekrar dene siteye yeniden gitmeden bağlar", async () => {
    const req = input({ name: "Karamelli Latte", siteName: "Karamelli Latte" });
    getDown = true;
    const first = await actions.createProductOnSite(req);
    assert.equal(first.ok && first.data.status, "site-only", JSON.stringify(first));
    assert.match(first.ok && first.data.status === "site-only" ? first.data.message : "", /^Ürün sitede açıldı ama panelde açılamadı: .*Site menüsü › Yalnız sitede.*Panelde aç ve bağla/);
    assert.equal(siteNamed("Karamelli Latte").length, 1);
    assert.deepEqual(await rows("Karamelli Latte"), []);
    getDown = false;
    const again = await actions.createProductOnSite(req);
    assert.equal(again.ok && again.data.status, "created", JSON.stringify(again));
    assert.equal(posts.length, 1, "Tekrar dene siteye yeniden yazmaz");
    assert.equal((await rows("Karamelli Latte")).length, 2);
  });

  test("sitenin writes.create duyurusu yokken eylem reddeder, istek gitmez", async () => {
    announce = false;
    const r = await actions.syncSiteMenuNow();
    assert.equal(r.ok, true, JSON.stringify(r));
    const res = await actions.createProductOnSite(input({ name: "Eski Site Latte", siteName: "Eski Site Latte" }));
    assert.equal(res.ok, false);
    assert.match(res.ok ? "" : res.error, /sitenin bu sürümü panelden ürün açmayı desteklemiyor/);
    assert.equal(posts.length, 0);
  });

  test("Hangi şubede satılacak (Ş-E4): ana şube seçildiyse bugünkü gibi sitede açılır (şube seçici ne olursa olsun); seçilmediyse reddeder, istek gitmez", async () => {
    const before = await productCount();
    const marina = await withBranchScope("hepsi", () => actions.createProductOnSite(input({ name: "Yalnız Yan Latte", siteName: "Yalnız Yan Latte", branches: ["marina"] })));
    assert.equal(marina.ok, false, JSON.stringify(marina));
    assert.equal(marina.ok ? "" : marina.error, "Bu seçenek şimdilik yalnız Ana Köşk için. Bu şubenin ürününü kasadan ya da telefondan (AsilPOS Uzaktan) ekleyin.");
    assert.equal(posts.length, 0);
    assert.equal(await productCount(), before);
    // Ana şube seçili: bugünkü davranış (siteye gider, M ve L bağlı açılır); şube seçici Yan Şube olsa da
    const home = await withBranchScope("marina", () => actions.createProductOnSite(input({ name: "Şubeli Latte", siteName: "Şubeli Latte", branches: ["tuzla", "marina"] })));
    assert.equal(home.ok && home.data.status, "created", JSON.stringify(home));
    assert.equal(posts.length, 1);
    const created = await rows("Şubeli Latte");
    assert.deepEqual(created.map((r) => [r.size, Boolean(r.siteMenuId)]).sort(), [["L", true], ["M", true]]);
    // Bağlı ürünün şubeleri sitenin kuralıyla: site özelliği açık şubeler (bugünkü gibi; seçim onları değiştirmez)
    const [p] = await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "Şubeli Latte")).limit(1);
    const branchesOf = await db.select({ b: s.saleItemBranches.branchId }).from(s.saleItemBranches).where(eq(s.saleItemBranches.saleItemId, p.saleItemId!));
    const siteBranches = (await db.execute(sql`SELECT id FROM branches WHERE 'site' = ANY (features) ORDER BY id`)).map((r) => String(r.id));
    assert.deepEqual(branchesOf.map((x) => x.b).sort(), siteBranches);
  });

  test("yalnız ana şube için: başka şube seçiliyken reddeder, istek gitmez; ana şubede ve Tümü'de açılır", async () => {
    const before = await productCount();
    const other = await withBranchScope("marina", () => actions.createProductOnSite(input({ name: "Yan Şube Latte", siteName: "Yan Şube Latte" })));
    assert.equal(other.ok, false, JSON.stringify(other));
    assert.equal(other.ok ? "" : other.error, "Bu seçenek şimdilik yalnız Ana Köşk için. Bu şubenin ürününü kasadan ya da telefondan (AsilPOS Uzaktan) ekleyin.");
    assert.equal(posts.length, 0);
    assert.equal(await productCount(), before);
    // Başka şubede bugünkü Yeni ürün (yalnız panel) çalışır
    const local = await withBranchScope("marina", () => productActions.createProduct({ name: "Yan Şube Latte", size: "M", categoryId: category, price: 150 }));
    assert.equal(local.ok, true, JSON.stringify(local));
    assert.equal(posts.length, 0);
    const home = await withBranchScope("tuzla", () => actions.createProductOnSite(input({ name: "Ana Köşk Latte", siteName: "Ana Köşk Latte" })));
    assert.equal(home.ok && home.data.status, "created", JSON.stringify(home));
    assert.equal(home.ok && home.data.status === "created" ? home.data.homeName : "", "Ana Köşk");
    const all = await withBranchScope("hepsi", () => actions.createProductOnSite(input({ name: "Tümü Latte", siteName: "Tümü Latte", priceMinorL: 0 })));
    assert.equal(all.ok && all.data.status, "created", JSON.stringify(all));
    assert.equal(posts.length, 2);
  });

  test("sitenin ana şubesi okunamadıysa (eski site) eylem reddeder, istek gitmez", async () => {
    sendHome = false;
    const r = await actions.syncSiteMenuNow();
    assert.equal(r.ok, true, JSON.stringify(r));
    const res = await actions.createProductOnSite(input({ name: "Şubesiz Latte", siteName: "Şubesiz Latte" }));
    assert.equal(res.ok, false);
    assert.match(res.ok ? "" : res.error, /sitenin bu sürümü panelden ürün açmayı desteklemiyor/);
    assert.equal(posts.length, 0);
  });

  test("sitenin listesinde olmayan kategori reddedilir", async () => {
    const res = await actions.createProductOnSite(input({ name: "Kategorisiz Latte", siteName: "Kategorisiz Latte", categoryKey: "yok" }));
    assert.equal(res.ok, false);
    assert.equal(posts.length, 0);
  });

  test("site bağı yokken eylem reddeder, istek gitmez", async () => {
    delete process.env.KARAOKE_SYNC_SECRET;
    const res = await actions.createProductOnSite(input({ name: "Bağsız Latte", siteName: "Bağsız Latte" }));
    assert.equal(res.ok, false);
    assert.match(res.ok ? "" : res.error, /Site bağlantısı kurulmamış/);
    assert.equal(posts.length, 0);
  });

  test("yönetici olmayan reddedilir, istek gitmez", async () => {
    me.role = "staff";
    const before = await productCount();
    const res = await actions.createProductOnSite(input({ name: "Personel Latte", siteName: "Personel Latte" }));
    assert.equal(res.ok, false);
    assert.equal(posts.length, 0);
    assert.equal(await productCount(), before);
  });
  // Ürün kartı › Site menüsü › "Sitede aç ve bağla" (docs/SITE-MENU.md › Var olan ürünü sitede açmak): seçenek
  // görünmeden önce yalnız panelde açılmış ürün sitede açılır ve var olan satırları bağlanır; yeni ürün açılmaz
  const panelOnly = async (name: string, sizes: { size: "M" | "L" | "Tek"; price: number }[]) =>
    (
      await db
        .insert(s.products)
        .values(sizes.map((x, i) => ({ categoryId: category, name, size: x.size, price: x.price, sortOrder: 50 + i })))
        .returning({ id: s.products.id, size: s.products.size })
    ).sort((a, b) => a.size.localeCompare(b.size));
  const openInput = (productId: number, o: Partial<Parameters<typeof actions.openExistingOnSite>[0]> = {}): Parameters<typeof actions.openExistingOnSite>[0] => ({
    requestId: crypto.randomUUID(),
    productId,
    siteName: "Java Chip",
    categoryKey: "soguk",
    priceMinor: 18_000,
    priceMinorL: 20_000,
    taxRatePct: null,
    onMenu: true,
    ...o,
  });

  test("var olan ürün: sitede açılır, M ve L satırları kaleme bağlanır, yeni panel ürünü açılmaz", async () => {
    const [l, m] = await panelOnly("Java Chip", [
      { size: "M", price: 180 },
      { size: "L", price: 200 },
    ]);
    const before = await productCount();
    const req = openInput(m.id);
    const res = await actions.openExistingOnSite(req);
    assert.equal(res.ok && res.data.status, "linked", JSON.stringify(res));
    assert.equal(posts.length, 1);
    assert.equal(posts[0].signed, true);
    assert.deepEqual(posts[0].body, { requestId: req.requestId, actor: "Deneme Yönetici", name: "Java Chip", categoryKey: "soguk", priceMinor: 18_000, priceMinorL: 20_000, taxRatePct: null, onMenu: true });
    const r = res.ok && res.data.status === "linked" ? res.data : null;
    assert.equal(r?.homeName, "Ana Köşk");
    assert.equal(r?.recovered, false);
    assert.equal(await productCount(), before, "yeni panel ürünü açılmaz");
    assert.deepEqual(
      (await rows("Java Chip")).map((p) => [p.id, p.size, p.price, p.siteMenuId, p.slot]),
      [
        [l.id, "L", 200, r?.siteMenuId, "L"],
        [m.id, "M", 180, r?.siteMenuId, "M"],
      ],
    );
    const [log] = await logs("Ürün sitede açıldı ve bağlandı");
    assert.match(log ?? "", /^Java Chip [ML] → Java Chip \(mnu-\d+, [ML]\); Java Chip [ML] → /);
    // Aynı ürün ikinci kez: satırlar bağlı, istek gitmez
    const again = await actions.openExistingOnSite(openInput(l.id, { siteName: "Java Chip 2" }));
    assert.equal(again.ok, false);
    assert.equal(again.ok ? "" : again.error, "Bu ürün sitede zaten bir kaleme bağlı; Site menüsü kartından değiştirin.");
    assert.equal(posts.length, 1);
  });

  test("var olan ürün: tek fiyat, panelin fiyatı sitedeki fiyatla aynı kalır; bağlı satırı olan ürün reddedilir", async () => {
    const [tek] = await panelOnly("Ev Çayı", [{ size: "Tek", price: 60 }]);
    const res = await actions.openExistingOnSite(openInput(tek.id, { siteName: "Ev Çayı", priceMinor: 6_550, priceMinorL: 0 }));
    assert.equal(res.ok && res.data.status, "linked", JSON.stringify(res));
    const [p] = await rows("Ev Çayı");
    assert.deepEqual([p.id, p.price, p.slot], [tek.id, 65.5, "M"]);
    // L fiyatı tek fiyatlı üründe reddedilir; M'si bağlı ürünün L'si de
    const [solo] = await panelOnly("Tek Mocha", [{ size: "M", price: 150 }]);
    const wrong = await actions.openExistingOnSite(openInput(solo.id, { siteName: "Tek Mocha", priceMinorL: 17_000 }));
    assert.equal(wrong.ok, false);
    const [latteM] = await rows("Latte");
    const link = await actions.linkProductToSite({ productId: latteM.id, siteMenuId: "mnu-0100", slot: "M" });
    assert.equal(link.ok, true, JSON.stringify(link));
    const [latteL] = await panelOnly("Latte", [{ size: "L", price: 200 }]);
    const linked = await actions.openExistingOnSite(openInput(latteL.id, { siteName: "Latte Büyük" }));
    assert.equal(linked.ok ? "" : linked.error, "Bu ürün sitede zaten bir kaleme bağlı; Site menüsü kartından değiştirin.");
    assert.equal(posts.length, 1);
  });

  test("var olan ürün: başka şube seçiliyken reddeder, istek gitmez; yönetici olmayan reddedilir", async () => {
    const [m] = await panelOnly("Şube Mocha", [{ size: "M", price: 150 }]);
    const other = await withBranchScope("marina", () => actions.openExistingOnSite(openInput(m.id, { siteName: "Şube Mocha", priceMinorL: 0 })));
    assert.equal(other.ok ? "" : other.error, "Bu seçenek şimdilik yalnız Ana Köşk için. Bu şubenin ürününü kasadan ya da telefondan (AsilPOS Uzaktan) ekleyin.");
    me.role = "staff";
    const staff = await actions.openExistingOnSite(openInput(m.id, { siteName: "Şube Mocha", priceMinorL: 0 }));
    assert.equal(staff.ok, false);
    assert.equal(posts.length, 0);
    assert.deepEqual((await rows("Şube Mocha")).map((p) => p.siteMenuId), [null]);
  });

  test("karma şubesinin menüsündeki bağsız ürün (tasarım §4.2 madde 4): Sitede aç ve bağla ve öbür boyun sitede açılması siteye istek göndermeden reddedilir", async () => {
    const { karmaLinkBlockedText } = await import("../src/lib/menu/branches");
    const menu = await import("../src/server/asilpos/menu");
    await db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", "karma", "test"));
    try {
      const made = await productActions.createProduct({ name: "Karma Kurabiye", size: "Tek", categoryId: category, price: 90, branches: ["marina"] });
      assert.equal(made.ok, true, JSON.stringify(made));
      const [k] = await rows("Karma Kurabiye");
      const items = site.size;
      const open = await actions.openExistingOnSite(openInput(k.id, { siteName: "Karma Kurabiye", priceMinorL: 0 }));
      assert.deepEqual(open, { ok: false, error: karmaLinkBlockedText("Yan Şube") });
      assert.equal(posts.length, 0, "siteye istek gitmedi");
      assert.equal(site.size, items, "sitede kalem açılmadı");
      assert.deepEqual((await rows("Karma Kurabiye")).map((p) => p.siteMenuId), [null]);
      // Yeni ürün › Müşteri menüsünde de göster: yeni M, karma şubesindeki bağsız L'nin kalemine girerdi
      const l = await productActions.createProduct({ name: "Karma Latte", size: "L", categoryId: category, price: 120, branches: ["marina"] });
      assert.equal(l.ok, true, JSON.stringify(l));
      const before = await productCount();
      const fresh = await actions.createProductOnSite(input({ name: "Karma Latte", siteName: "Karma Latte", size: "M", priceMinorL: 0, branches: ["tuzla", "marina"] }));
      assert.deepEqual(fresh, { ok: false, error: karmaLinkBlockedText("Yan Şube") });
      assert.equal(posts.length, 0, "siteye istek gitmedi");
      assert.equal(siteNamed("Karma Latte").length, 0);
      assert.equal(await productCount(), before);
      // Kip site iken engel yok (karma'dan dönülünce bağlanabilir): denetim istek göndermeden geçer
      await db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", "site", "test"));
      const ok = await actions.openExistingOnSite(openInput(k.id, { siteName: "Karma Kurabiye", priceMinorL: 0 }));
      assert.equal(ok.ok && ok.data.status, "linked", JSON.stringify(ok));
      assert.equal(posts.length, 1);
    } finally {
      await db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", "site", "test"));
    }
  });

  test("var olan ürün: 409 ilk denemede hata, hiçbir şey bağlanmaz; zaman aşımından sonra yeniden denemede bağlanır", async () => {
    const [m] = await panelOnly("Fındıklı Mocha", [{ size: "M", price: 160 }]);
    site.set("mnu-0710", item("mnu-0710", "Fındıklı Mocha"));
    const dup = await actions.openExistingOnSite(openInput(m.id, { siteName: "FINDIKLI  mocha", priceMinorL: 0 }));
    assert.equal(dup.ok && dup.data.status, "duplicate", JSON.stringify(dup));
    assert.equal(dup.ok && dup.data.status === "duplicate" ? dup.data.siteMenuId : "", "mnu-0710");
    assert.deepEqual((await rows("Fındıklı Mocha")).map((p) => p.siteMenuId), [null]);

    remembers = false;
    const req = openInput(m.id, { siteName: "Fındıklı Mocha Sıcak", priceMinorL: 0 });
    postMode = "timeout-after";
    const first = await actions.openExistingOnSite(req);
    assert.equal(first.ok && first.data.status, "retry", JSON.stringify(first));
    assert.deepEqual((await rows("Fındıklı Mocha")).map((p) => p.siteMenuId), [null], "zaman aşımında bağlanmaz");
    postMode = "normal";
    const again = await actions.openExistingOnSite(req);
    assert.equal(again.ok && again.data.status, "linked", JSON.stringify(again));
    assert.equal(again.ok && again.data.status === "linked" && again.data.recovered, true);
    const id = siteNamed("Fındıklı Mocha Sıcak")[0]?.id;
    assert.ok(id);
    assert.equal(siteNamed("Fındıklı Mocha Sıcak").length, 1, "sitede tek kalem");
    assert.deepEqual((await rows("Fındıklı Mocha")).map((p) => [p.id, p.siteMenuId]), [[m.id, id]]);
    assert.ok((await logs("Ürün sitede açıldı ve bağlandı")).some((d) => d?.includes("kalem ilk denemede sitede açılmıştı")));
  });

  test("var olan ürün: zaman aşımında ve 5xx'te hiçbir şey bağlanmaz; sitede açılıp bağlanamazsa Tekrar dene siteye gitmeden bağlar", async () => {
    const [m] = await panelOnly("Ballı Mocha", [{ size: "M", price: 160 }]);
    postMode = "timeout-before";
    const slow = await actions.openExistingOnSite(openInput(m.id, { siteName: "Ballı Mocha", priceMinorL: 0 }));
    assert.equal(slow.ok && slow.data.status, "retry", JSON.stringify(slow));
    postMode = "500";
    const broken = await actions.openExistingOnSite(openInput(m.id, { siteName: "Ballı Mocha", priceMinorL: 0 }));
    assert.equal(broken.ok && broken.data.status, "retry", JSON.stringify(broken));
    assert.deepEqual((await rows("Ballı Mocha")).map((p) => p.siteMenuId), [null]);
    assert.deepEqual(siteNamed("Ballı Mocha"), []);

    postMode = "normal";
    getDown = true;
    posts.length = 0;
    const req = openInput(m.id, { siteName: "Ballı Mocha", priceMinorL: 0 });
    const first = await actions.openExistingOnSite(req);
    assert.equal(first.ok && first.data.status, "site-only", JSON.stringify(first));
    assert.match(first.ok && first.data.status === "site-only" ? first.data.message : "", /^Ürün sitede açıldı ama bu ürüne bağlanamadı: .*Tekrar dene.*Yalnız sitede/);
    assert.deepEqual((await rows("Ballı Mocha")).map((p) => p.siteMenuId), [null]);
    getDown = false;
    const again = await actions.openExistingOnSite(req);
    assert.equal(again.ok && again.data.status, "linked", JSON.stringify(again));
    assert.equal(posts.length, 1, "Tekrar dene siteye yeniden yazmaz");
    assert.deepEqual((await rows("Ballı Mocha")).map((p) => [p.id, p.siteMenuId]), [[m.id, siteNamed("Ballı Mocha")[0]?.id]]);
  });

  test("sayfa: panelin kopyasında writes.create yokken eşitlemeyi bekler ve bayrak yazılır; bayrak varken beklemez", async () => {
    const sync = await import("../src/server/site-menu/sync");
    // Güncellemeden önceki durum: bayraksız, son deneme beş dakikadan eski
    await db.execute(sql`update integration_state set value = value - 'writesCreate' || jsonb_build_object('lastPullAt', ${new Date(Date.now() - 6 * 60_000).toISOString()}::text) where key = 'menu_sync'`);
    assert.equal((await sync.readMenuSyncState()).writesCreate, false);
    let scheduled = 0;
    const schedule = () => void scheduled++;
    gets = 0;
    assert.equal(await sync.syncSiteMenuForPage(schedule), true, "beklendi");
    assert.equal(gets, 1);
    assert.equal(scheduled, 0);
    assert.equal((await sync.readMenuSyncState()).writesCreate, true, "bayrak yazıldı");
    // Bayrak bir kez yazılınca: eşitleme yanıttan sonraya bırakılır
    gets = 0;
    assert.equal(await sync.syncSiteMenuForPage(schedule), false);
    assert.equal(scheduled, 1);
    assert.equal(gets, 0);
    // Saf kural: bağ yokken ve son deneme yeniyken de beklemez
    assert.equal(sync.pageSyncMustWait({ writesCreate: false, lastPullAt: null }, false), false);
    assert.equal(sync.pageSyncMustWait({ writesCreate: false, lastPullAt: new Date().toISOString() }, true), false);
    assert.equal(sync.pageSyncMustWait({ writesCreate: false, lastPullAt: null }, true), true);
    // Site ulaşılamazken bekler ama sayfayı düşürmez
    await db.execute(sql`update integration_state set value = value - 'writesCreate' - 'lastPullAt' where key = 'menu_sync'`);
    getDown = true;
    assert.equal(await sync.syncSiteMenuForPage(schedule), true);
    assert.match((await sync.readMenuSyncState()).lastError ?? "", /./);
  });
});
