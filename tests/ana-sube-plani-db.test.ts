// Ana şubenin (Tuzla) sitede planlanmış fiyatı, menüsü yalnız panelden gelen (`panel`) kasada (T20; docs/ASILPOS.md › Ana
// şubenin planı), gerçek Postgres'te ve sitenin bellekteki sahtesiyle: plan, iptal, "Hemen", toplu değişiklik ve bağlantı
// kaldırma gerçek eylemlerden geçer, kasanın yanıtı ucun çekirdeğinden (servePosMenu) okunur. Saat testte sabittir
// (3 Ocak 2027). Kurallar:
// - an gelince site işlemese, ulaşılamasa ya da ping kaybolsa da yanıtta yeni fiyat; `nextPriceAt` ve işaret onu sayar;
// - işaret plan değişince ve yalnız anın kendisinde değişir; bir işaret hiçbir zaman iki ayrı yanıt demek değildir;
// - işlenmiş satır sonra yazılan "Hemen" fiyatını örtmez; yazımın yanıtı satırın durumunu değiştirmez;
// - `site`, `karma`, mağaza ve başka para birimli şubenin yanıtı planla bayt bayt aynı;
// - bağ kalkınca ya da site kalemi silinince plan panelde kalır, önizleme, sonuç ve geçmiş aynı cümleyi söyler.
// Saf kurallar: tests/ana-sube-plani.test.ts. Adlar ve tutarlar uydurmadır.
//
// ANA_PLAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_ana_plan_<pid>) açar,
// sonunda siler.
// Çalıştırma: ANA_PLAN_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/ana-sube-plani-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import type { PosMenuItem } from "../src/lib/menu/pos-menu";
import { keptPlansText } from "../src/lib/site-menu/link-prices";
import type { SiteBranchPrice } from "../src/lib/site-menu/schema";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.ANA_PLAN_TEST_DATABASE_URL;
const DB_NAME = `lm_ana_plan_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const SECRET = "ana-plan-testi-site-anahtari-gercek-degil-0123456789";
const KASA = "ana-plan-testi-kasa-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";
const LATTE = "mnu-0001";
const KEK = "mnu-0002";

/** 3 Ocak 2027, İstanbul saati ("10:00", "10:00:05") */
const T = (hm: string) => Date.parse(`2027-01-03T${hm.length === 5 ? `${hm}:00` : hm}+03:00`);
const iso = (hm: string) => new Date(T(hm)).toISOString();
const P = (hm: string) => T(hm) / 1000;

interface FakeItem {
  id: string;
  name: string;
  M: number;
  L: number;
  isActive: boolean;
  updatedAt: string;
}

describe("ana şubenin planı: panel kipindeki kasada", { skip: !SERVER_URL && "ANA_PLAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let menu: typeof import("../src/server/asilpos/menu");
  let sale: typeof import("../src/server/menu/sale-items");
  let sync: typeof import("../src/server/site-menu/sync");
  let link: typeof import("../src/server/site-menu/link");
  let create: typeof import("../src/server/data/product-create");
  let prices: typeof import("../src/server/actions/prices");
  let products: typeof import("../src/server/actions/products");
  let subeler: typeof import("../src/server/actions/sale-item-branches");
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Ali", role: "admin" as const };
  const warns: string[] = [];
  let kategori = 0;
  const ids = { M: 0, L: 0, kek: 0 };

  // ---------------------------------------------------------------- Sahte site
  let items: FakeItem[] = [];
  let rows: SiteBranchPrice[] = [];
  /**
   * `isler`: her istekte anı gelmiş ana şube satırları önce tabana işlenir; `bayat`: yazımda beklenen fiyata bakılmaz;
   * `damga`: `appliedAt` kalemin `updatedAt`'inden kaç ms sonra; `dokunur`: işlerken kalemin `updatedAt`'i de değişir
   */
  const site = { isler: true, duyurur: true, satirlar: true, kapali: false, bozukYanit: false, yanitKayip: false, bayat: false, arada: null as (() => void) | null, damga: 0, dokunur: true };
  /** Oturumdaki kişinin dili (sonuç iletisi onunla, İşlem geçmişi hep Türkçe) */
  let dil: "tr" | "en" = "tr";
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const simdi = () => new Date().toISOString();
  /** Sitenin zamanlı işi: anı gelmiş satır tabana bir kez, eskiden yeniye */
  const uygula = () => {
    for (const r of [...rows].sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))) {
      if (r.branch !== "tuzla" || r.appliedAt || r.priceMinor === null || Date.parse(r.effectiveFrom) > Date.now()) continue;
      r.appliedAt = new Date(Date.now() + site.damga).toISOString();
      const i = items.find((x) => x.id === r.id);
      if (i) Object.assign(i, { M: r.priceMinor / 100, ...(i.L > 0 && r.priceMinorL > 0 ? { L: r.priceMinorL / 100 } : {}), ...(site.dokunur ? { updatedAt: simdi() } : {}) });
    }
  };
  const gorunum = (i: FakeItem) => ({
    id: i.id,
    name: i.name,
    categoryKey: "kahve",
    categoryLabel: "Kahve",
    priceMinor: i.M * 100,
    priceMinorL: i.L * 100,
    isActive: i.isActive,
    sortOrder: 1,
    updatedAt: i.updatedAt,
    branches: ["tuzla", "marina"],
  });
  const satirlari = (id: string, branch: string) => rows.filter((r) => r.id === id && r.branch === branch).map((r) => ({ ...r }));

  async function sahteSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    if (site.kapali) throw new TypeError("fetch failed");
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const h = (init?.headers ?? {}) as Record<string, string>;
    if (!verifySignature(SECRET, { method, url, body, timestamp: h[TIMESTAMP_HEADER] ?? null, signature: h[SIGNATURE_HEADER] ?? null })) return json(401, { error: "unauthorized" });
    if (url.pathname !== "/api/panel/menu") return json(404, { error: "not_found" });
    if (method === "GET") {
      if (site.isler) uygula();
      const kalemler = items.map(gorunum);
      site.arada?.();
      return json(200, {
        version: 1,
        now: simdi(),
        items: kalemler,
        homeBranch: "tuzla",
        categories: [{ key: "kahve", label: "Kahve" }],
        writes: { expect: true, branchPrice: true, ...(site.duyurur ? { homeBranchPrice: true } : {}) },
        ...(site.satirlar ? { branchPrices: rows.map((r) => ({ ...r })) } : {}),
      });
    }
    const b = JSON.parse(body) as { id: string; branch?: string; priceMinor?: number; priceMinorL?: number; isActive?: boolean; expect?: Record<string, unknown>; branchPrice?: { priceMinor?: number | null; priceMinorL?: number; effectiveFrom: string; cancel?: boolean } };
    const i = items.find((x) => x.id === b.id);
    if (!i) return json(404, { error: "not_found" });
    if (b.branchPrice) {
      const from = new Date(b.branchPrice.effectiveFrom).toISOString();
      const branch = b.branch!;
      const held = rows.find((r) => r.id === b.id && r.branch === branch && r.effectiveFrom === from);
      let stale = false;
      if (b.branchPrice.cancel) {
        if (held && Date.parse(from) > Date.now()) rows = rows.filter((r) => r !== held);
        else stale = true;
      } else if (held) stale = held.priceMinor !== b.branchPrice.priceMinor || held.priceMinorL !== b.branchPrice.priceMinorL;
      else rows.push({ id: b.id, branch, priceMinor: b.branchPrice.priceMinor ?? null, priceMinorL: b.branchPrice.priceMinorL ?? 0, effectiveFrom: from, createdAt: simdi() });
      if (site.isler) uygula();
      if (site.bozukYanit) return json(200, {});
      if (site.yanitKayip) throw new TypeError("fetch failed");
      return json(stale ? 409 : 200, { ...(stale ? { error: "stale" } : {}), item: gorunum(i), branchPrices: satirlari(b.id, branch) });
    }
    if (site.isler) uygula();
    const bugun: Record<string, unknown> = { priceMinor: i.M * 100, priceMinorL: i.L * 100, isActive: i.isActive };
    if (!site.bayat && b.expect && Object.entries(b.expect).some(([k, v]) => bugun[k] !== v)) return json(409, { error: "stale", item: gorunum(i) });
    // Fiyat yazımı: site anı gelmiş satırı önce işler, sonra yazılan fiyatı koyar (docs/FIYATLAR.md: sonra yazılan kazanır)
    if (b.priceMinor !== undefined || b.priceMinorL !== undefined) uygula();
    Object.assign(i, { ...(b.priceMinor !== undefined ? { M: b.priceMinor / 100 } : {}), ...(b.priceMinorL !== undefined ? { L: b.priceMinorL / 100 } : {}), ...(b.isActive !== undefined ? { isActive: b.isActive } : {}), updatedAt: simdi() });
    return json(200, site.bozukYanit ? {} : { item: gorunum(i) });
  }

  // ---------------------------------------------------------------- Eylemler
  const saat = (hm: string) => mock.timers.setTime(T(hm));
  const tamam = <R extends { ok: boolean }>(r: R): Extract<R, { ok: true }> => {
    assert.ok(r.ok, JSON.stringify(r));
    return r as Extract<R, { ok: true }>;
  };
  /** Şubenin fiyatı bir andan itibaren (Fiyatlar › Şube fiyatı) */
  const planla = (branch: string, hm: string, set: { M?: number; L?: number; base?: boolean }, siteMenuId = LATTE) => prices.setBranchPrice({ branch, siteMenuId, effectiveFrom: `2027-01-03T${hm}:00+03:00`, ...set, followersOk: true });
  const iptal = (branch: string, hm: string, siteMenuId = LATTE) => prices.cancelBranchPriceRow({ branch, siteMenuId, effectiveFrom: `2027-01-03T${hm}:00+03:00` });
  /** Tuzla'nın "Hemen"i: ürünün fiyat hücresi */
  const hemen = (slot: "M" | "L", price: number) => products.updateProductPrice(ids[slot], price, true);
  const cek = async (beklenen = "ok") => {
    const r = await sync.syncSiteMenu("ping");
    assert.equal(r.status, beklenen, JSON.stringify(r));
  };
  const kip = (branch: string, kaynak: "site" | "karma" | "panel") => db.transaction((tx) => menu.writeMenuKaynagi(tx, branch, kaynak, "test"));
  const kopya = () => sync.readBranchPrices(db);
  const anaSatirlar = async () => (await kopya()).rows.filter((r) => r.branch === "tuzla");
  const sayac = async (branch: string) => Number(((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, `pos_menu:${branch}`)))[0]?.value as { n?: number } | undefined)?.n ?? 0);
  const fiyat = async (id: number) => (await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, id)))[0].price;
  const kalemi = async (id: number) => (await db.select({ id: s.products.saleItemId }).from(s.products).where(eq(s.products.id, id)))[0].id!;
  /** Tablonun Tuzla satırları (bağı kalkmış kalemin panelde kalan planı) */
  const tuzlaSatirlari = async () =>
    (
      await db
        .select({ item: s.saleItemBranchPrices.saleItemId, M: s.saleItemBranchPrices.priceMinor, L: s.saleItemBranchPrices.priceMinorL, an: s.saleItemBranchPrices.effectiveFrom, kaynak: s.saleItemBranchPrices.source, kim: s.saleItemBranchPrices.createdBy })
        .from(s.saleItemBranchPrices)
        .where(eq(s.saleItemBranchPrices.branchId, "tuzla"))
        .orderBy(asc(s.saleItemBranchPrices.effectiveFrom))
    ).map((r) => ({ ...r, an: r.an.toISOString() }));

  /** Kasanın sorusu: ucun çekirdeği, testin saatinde */
  const sor = async (branch: string, etag: string | null = null) => {
    const url = new URL(`https://panel.ornek.invalid/api/panel/pos/menu?sube=${branch}`);
    const h = signedHeaders(KASA, "GET", url, "", Date.now());
    const r = await menu.servePosMenu({ secret: KASA, branchId: branch, url, timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER], ifNoneMatch: etag }, { limiter: { hit: () => true } });
    const body = r.body as { isaret: string; nextPriceAt: string | null; items: PosMenuItem[]; now: string } | null;
    return { status: r.status, etag: r.headers.ETag, body, text: JSON.stringify({ ...body, now: null }) };
  };
  const satilan = (r: Awaited<ReturnType<typeof sor>>, siteMenuId = LATTE) => {
    const i = r.body?.items.find((x) => x.siteMenuId === siteMenuId);
    return i ? [i.priceMinor / 100, i.priceMinorL / 100] : null;
  };
  let n0 = { tuzla: 0, marina: 0 };
  /**
   * Kasanın gördüğü: sayacın testin başından farkı, planın anı (0: yok), sıradaki an ve fiyat. Aynı anda koşullu istek 304
   * ve bağlantı yanıtının işareti aynı
   */
  const gor = async (branch: "tuzla" | "marina", hm: string, bekle: { n: number; p?: string; next?: string; fiyat: [number, number] }, ad = "") => {
    saat(hm);
    const r = await sor(branch);
    const [n, p] = r.body!.isaret.split(".").map(Number);
    assert.deepEqual({ n: n - n0[branch], p, next: r.body!.nextPriceAt, fiyat: satilan(r) }, { n: bekle.n, p: bekle.p ? P(bekle.p) : 0, next: bekle.next ? iso(bekle.next) : null, fiyat: bekle.fiyat }, `${ad} (${branch} ${hm})`);
    assert.equal(r.etag, `"${r.body!.isaret}"`);
    assert.equal((await sor(branch, r.etag)).status, 304, `${ad}: koşullu istek`);
    assert.deepEqual(await menu.baglantiMenu(db, branch), { isaret: r.body!.isaret, kaynak: "panel" });
    return r;
  };
  const sayaclar = async () => ({ tuzla: await sayac("tuzla"), marina: await sayac("marina") });

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "ana-plan-testi-icin-en-az-otuz-iki-karakterlik-anahtar", KARAOKE_SYNC_SECRET: SECRET, LAFFOGATO_URL: SITE });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_UZAKTAN_PANEL_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET"]) delete process.env[k];
    globalThis.fetch = sahteSite as typeof fetch;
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
    await seedBranches(db);
    // Mağaza ve başka para birimiyle satan kafe (uydurma şubeler): plan onları hiç etkilemez
    await db.insert(s.branches).values([
      { id: "magaza", name: "Mağaza", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 5, features: [], businessType: "perakende" },
      { id: "uzak", name: "Uzak Şube", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 6, features: [], currency: "KES", country: "KE" },
    ]);
    const [a] = await db.insert(s.users).values({ email: "ali@ornek.test", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me, getCurrentUser: async () => ({ ...me, locale: dil }) });
    menu = await import("../src/server/asilpos/menu");
    sale = await import("../src/server/menu/sale-items");
    sync = await import("../src/server/site-menu/sync");
    link = await import("../src/server/site-menu/link");
    create = await import("../src/server/data/product-create");
    prices = await import("../src/server/actions/prices");
    products = await import("../src/server/actions/products");
    subeler = await import("../src/server/actions/sale-item-branches");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const id of ["tuzla", "marina"]) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: `${KASA}-${id}` }, "test"));
    mock.method(console, "warn", (...x: unknown[]) => void warns.push(x.map(String).join(" ")));
    mock.method(console, "info", () => {});
  });

  after(async () => {
    mock.timers.reset();
    mock.restoreAll();
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const urunAc = (name: string, size: "M" | "L" | "Tek", price: number) => db.transaction(async (tx) => (await create.insertProduct(tx, { name, size, categoryId: kategori, price }, { changedBy: "Ali" })).id);
  const bagla = (id: number, siteMenuId: string, slot: "M" | "L") =>
    db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await tx.update(s.products).set({ siteMenuId, siteMenuSlot: slot }).where(eq(s.products.id, id));
      await sale.syncSaleItems(tx, [id]);
    });

  /** Her test: 08:30, Latte 200/230 ve Kek 90 bağlı; Tuzla ve Marina `panel` kipinde, site çekilmiş, plan yok */
  const sifirla = async () => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: T("08:30") });
    Object.assign(site, { isler: true, duyurur: true, satirlar: true, kapali: false, bozukYanit: false, yanitKayip: false, bayat: false, arada: null, damga: 0, dokunur: true });
    dil = "tr";
    const eski = "2026-12-01T09:00:00.000Z";
    items = [
      { id: LATTE, name: "Latte", M: 200, L: 230, isActive: true, updatedAt: eski },
      { id: KEK, name: "Kek", M: 90, L: 0, isActive: true, updatedAt: eski },
    ];
    rows = [];
    await db.execute(sql`TRUNCATE products, sale_items, categories, product_prices, recipe_items, recipe_versions, activity_log RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM integration_state WHERE key LIKE 'pos_menu%' OR key IN ('menu_site_items', 'menu_sync', 'menu_site_branch_prices')`);
    await db.execute(sql`DELETE FROM branch_settings WHERE grp = 'pos.menu'`);
    kategori = (await db.insert(s.categories).values({ name: "Kahve", sortOrder: 5 }).returning({ id: s.categories.id }))[0].id;
    ids.M = await urunAc("Latte", "M", 200);
    ids.L = await urunAc("Latte", "L", 230);
    ids.kek = await urunAc("Kek", "Tek", 90);
    await bagla(ids.M, LATTE, "M");
    await bagla(ids.L, LATTE, "L");
    await bagla(ids.kek, KEK, "M");
    for (const b of ["tuzla", "marina"]) await kip(b, "panel");
    await cek();
    n0 = await sayaclar();
    warns.length = 0;
  };
  beforeEach(sifirla);

  // ---------------------------------------------------------------- (a) An gelince yeni fiyat

  test("plan yazılır: işaret bir artar, an önceden bilinir; an gelince site ulaşılamasa da iki kasada yeni fiyat; site işleyince fiyat aynı", async () => {
    await gor("tuzla", "08:31", { n: 0, fiyat: [200, 230] }, "plan yok");
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    assert.deepEqual(await sayaclar(), { tuzla: n0.tuzla + 1, marina: n0.marina + 1 }, "bir yazım, şube başına bir artış");
    for (const b of ["tuzla", "marina"] as const) {
      await gor(b, "09:01", { n: 1, next: "10:00", fiyat: [200, 230] }, "plan yazıldı");
      const once = await sor(b);
      site.kapali = true;
      const an = await gor(b, "10:00:05", { n: 1, p: "10:00", fiyat: [220, 250] }, "an geldi, site kapalı");
      assert.equal((await sor(b, once.etag)).status, 200, "eski işaret artık tutmaz");
      // Kalemin öbür alanları aynı: yalnız fiyat değişti
      const cip = (r: typeof an) => r.body!.items.map((i) => ({ ...i, priceMinor: 0, priceMinorL: 0 }));
      assert.deepEqual(cip(an), cip(once));
      assert.deepEqual(Object.keys(an.body!.items[0]), Object.keys(once.body!.items[0]), "alan sırası aynı");
      await gor(b, "12:59", { n: 1, p: "10:00", fiyat: [220, 250] }, "çekme gelmedi");
      site.kapali = false;
      saat("09:01");
    }
    assert.equal(await fiyat(ids.M), 200, "panelin tabanı çekmeye dek eski");
    // Site 13:00'te işledi, panel çekti: taban yazımı boy başına bir artırır, plan için ayrıca artmaz
    saat("13:00");
    await cek();
    assert.deepEqual([await fiyat(ids.M), await fiyat(ids.L)], [220, 250]);
    for (const b of ["tuzla", "marina"] as const) await gor(b, "13:01", { n: 3, fiyat: [220, 250] }, "işlendi");
    await cek();
    assert.deepEqual(await sayaclar(), { tuzla: n0.tuzla + 3, marina: n0.marina + 3 }, "değişmeyen çekme işareti oynatmaz");
    assert.deepEqual(warns, [], "işaret oynamadan değişen içerik yok");
  });

  test("uçların kendisi: imzalı menü isteği ve bağlantı sorusu aynı işareti söyler; an gelince site kapalıyken 200 ve yeni fiyat", async () => {
    const menuUcu = await import("../src/app/api/panel/pos/menu/route");
    const baglantiUcu = await import("../src/app/api/panel/pos/baglanti/route");
    type Uc = { GET: (r: import("next/server").NextRequest) => Promise<Response> };
    const al = async (uc: Uc, yol: string, etag?: string) => {
      const url = new URL(yol, "https://panel.ornek.invalid");
      const headers = { ...signedHeaders(`${KASA}-tuzla`, "GET", url, "", Date.now()), ...(etag ? { "if-none-match": etag } : {}) };
      const res = await uc.GET(new Request(url, { headers }) as unknown as import("next/server").NextRequest);
      const text = await res.text();
      return { status: res.status, etag: res.headers.get("etag"), body: (text ? JSON.parse(text) : null) as { isaret: string; nextPriceAt: string | null; items: PosMenuItem[]; menu: { isaret: string } } | null };
    };
    const fiyatlar = (r: Awaited<ReturnType<typeof al>>) => r.body!.items.filter((i) => i.siteMenuId === LATTE).map((i) => [i.priceMinor, i.priceMinorL]);
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    const once = await al(menuUcu, "/api/panel/pos/menu?sube=tuzla");
    assert.deepEqual([once.status, fiyatlar(once), once.body!.nextPriceAt], [200, [[20_000, 23_000]], iso("10:00")]);
    assert.equal((await al(menuUcu, "/api/panel/pos/menu?sube=tuzla", once.etag!)).status, 304);
    site.kapali = true;
    saat("10:00");
    const an = await al(menuUcu, "/api/panel/pos/menu?sube=tuzla", once.etag!);
    assert.deepEqual([an.status, fiyatlar(an), an.body!.nextPriceAt], [200, [[22_000, 25_000]], null]);
    assert.equal((await al(baglantiUcu, "/api/panel/pos/baglanti")).body!.menu.isaret, an.body!.isaret);
    assert.equal(an.etag, `"${an.body!.isaret}"`);
  });

  test("tuzak: işlenmiş plan sonra yazılan Hemen'i örtmez", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("10:01");
    await cek();
    saat("11:00");
    tamam(await hemen("M", 215));
    await gor("tuzla", "11:01", { n: 4, fiyat: [215, 250] });
    saat("11:30");
    await cek();
    await gor("marina", "11:31", { n: 4, fiyat: [215, 250] });
  });

  test("Hemen andan önce: o ana dek yazılan fiyat, anda plan; toplu değişiklik planın fiyatına getirirse an sayılmaz", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("09:30");
    tamam(await hemen("M", 210));
    await gor("tuzla", "09:31", { n: 2, next: "10:00", fiyat: [210, 230] });
    await gor("tuzla", "10:01", { n: 2, p: "10:00", fiyat: [220, 250] });
    saat("09:40");
    tamam(await prices.applyBulkPrices({ items: [{ productId: ids.M, from: 210, to: 220 }, { productId: ids.L, from: 230, to: 250 }], note: "deneme" }));
    await gor("tuzla", "09:41", { n: 4, fiyat: [220, 250] }, "an hiçbir şeyi değiştirmez");
    await gor("tuzla", "10:01", { n: 4, fiyat: [220, 250] });
    assert.deepEqual(warns, []);
  });

  test("an geçti, panelin kopyası eski, Hemen yazıldı: site reddederse bir şey yazılmaz; kabul ederse satır kapanır (üç yazım yolu)", async () => {
    for (const yol of ["hücre", "toplu", "reçete kartı"] as const) {
      saat("09:00");
      tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
      const n = await sayac("tuzla");
      const kart = async () => {
        const [p] = await db.select().from(s.products).where(eq(s.products.id, ids.M));
        return products.saveRecipe({ productId: p.id, name: p.name, size: p.size as "M", categoryId: p.categoryId, price: 240, seenPrice: p.price, fireOverride: null, note: null, active: p.active, showOnMenu: p.showOnMenu, items: [] });
      };
      const yaz = () => (yol === "hücre" ? hemen("M", 240) : yol === "toplu" ? prices.applyBulkPrices({ items: [{ productId: ids.M, from: 200, to: 240 }], note: "deneme" }) : kart());
      saat("10:02");
      site.bayat = true;
      tamam(await yaz());
      site.bayat = false;
      const [r] = await anaSatirlar();
      assert.equal(r.appliedAt, iso("10:02"), `${yol}: satır kapandı`);
      assert.ok((await sayac("tuzla")) > n, `${yol}: işaret oynadı`);
      saat("10:03");
      const k = await sor("tuzla");
      assert.deepEqual([satilan(k), k.body!.isaret.split(".")[1], k.body!.nextPriceAt], [[240, 250], "0", null], yol);
      saat("10:05");
      await cek();
      assert.deepEqual(satilan(await sor("tuzla")), [240, 250], `${yol}: çekme doğrular`);
      // Sonraki tur için baştaki taban
      rows = [];
      Object.assign(items[0], { M: 200, L: 230, updatedAt: simdi() });
      saat("10:06");
      await cek();
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date"], now: T("08:40") });
      await db.execute(sql`DELETE FROM integration_state WHERE key = 'menu_sync'`);
      await cek();
    }
  });

  test("an geçti, kopya eski, site Hemen'i reddeder (409): hiçbir şey yazılmaz, kasa planın fiyatında kalır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("10:02");
    const r = await hemen("M", 240);
    assert.equal(r.ok, false);
    assert.deepEqual(satilan(await sor("tuzla")), [220, 250]);
    assert.equal(rows.length, 1);
  });

  test("kapatmanın sınırı: kalemin yazım zamanı andan önceyse satır açık kalır; Tükendi satırı kapatmaz", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("09:59:59");
    tamam(await hemen("M", 205));
    assert.ok(!(await anaSatirlar())[0].appliedAt, "yazım andan önce: satır açık");
    await gor("tuzla", "10:00", { n: 2, p: "10:00", fiyat: [220, 250] });
    // Yalnız menü durumu yazımı (fiyat gitmez): satır açık kalır
    const push = await import("../src/server/site-menu/push");
    const [row] = await db.select().from(s.products).where(eq(s.products.id, ids.M));
    await db.transaction((tx) =>
      push.applyPushed(
        tx,
        { kind: "pushed", item: { ...gorunum({ ...items[0], isActive: false, updatedAt: iso("10:01") }) }, body: { id: LATTE, isActive: false, actor: "Ali" }, price: false, visibility: true, siteMenuId: LATTE, slot: "M" },
        row as Parameters<typeof push.applyPushed>[2],
        { price: row.price, active: row.active, showOnMenu: false },
        new Date(),
      ),
    );
    assert.ok(!(await anaSatirlar())[0].appliedAt, "Tükendi kapatmaz");
  });

  test("yalnız L planı ve okunamayan yanıt: yazılan M örtülmez, öbür boy planın fiyatında kalır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { L: 250 }));
    await gor("tuzla", "10:00:05", { n: 1, p: "10:00", fiyat: [200, 250] });
    saat("10:02");
    site.bayat = true;
    site.bozukYanit = true;
    tamam(await hemen("M", 240));
    const r = await sor("tuzla");
    assert.deepEqual([satilan(r), r.body!.isaret.split(".")[1]], [[240, 250], "0"], "L önce tabana iner, sonra satır kapanır");
    assert.equal(await fiyat(ids.L), 250);
    assert.deepEqual(warns, []);
  });

  // ---------------------------------------------------------------- Planın değişmesi

  test("aynı ana başka fiyat sitede reddedilir (409): işaret oynamaz; iptal edip yeniden planlanınca oynar", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("09:20");
    assert.equal((await planla("tuzla", "10:00", { M: 225 })).ok, false);
    await gor("tuzla", "09:21", { n: 1, next: "10:00", fiyat: [200, 230] });
    tamam(await iptal("tuzla", "10:00"));
    await gor("tuzla", "09:22", { n: 2, fiyat: [200, 230] }, "iptal");
    tamam(await planla("tuzla", "12:00", { M: 225, L: 250 }));
    await gor("tuzla", "10:01", { n: 3, next: "12:00", fiyat: [200, 230] }, "12:00'ye taşındı");
    await gor("tuzla", "12:01", { n: 3, p: "12:00", fiyat: [225, 250] });
  });

  test("işlendi, panel çekmedi, ikinci plan yazıldı: yanıtın işlendi damgası ilk satırı kapatmaz, kasa eski fiyata dönmez", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("10:05");
    tamam(await planla("tuzla", "11:00", { M: 240, L: 250 }));
    assert.ok(rows[0].appliedAt, "site ilkini işlemiş");
    assert.ok(!(await anaSatirlar())[0].appliedAt, "kopyada açık: taban henüz gelmedi");
    await gor("tuzla", "10:06", { n: 2, p: "10:00", next: "11:00", fiyat: [220, 250] });
    // İptalin yanıtı ve 409 da
    tamam(await iptal("tuzla", "11:00"));
    assert.ok(!(await anaSatirlar())[0].appliedAt, "iptalin yanıtı da kapatmaz");
    await gor("tuzla", "10:07", { n: 3, p: "10:00", fiyat: [220, 250] });
    saat("10:08");
    await cek();
    assert.ok((await anaSatirlar())[0].appliedAt, "çekme tabanla birlikte getirir");
    await gor("tuzla", "10:09", { n: 5, fiyat: [220, 250] });
    // Çekmenin işlenmiş dediği satır, sonraki yazımın yanıtıyla açılmaz
    tamam(await planla("tuzla", "12:00", { M: 260 }));
    assert.ok((await anaSatirlar())[0].appliedAt, "yazımın yanıtı işlenmiş satırı açmaz");
    await gor("tuzla", "10:10", { n: 6, next: "12:00", fiyat: [220, 250] });
  });

  test("anı az önce geçmiş plan: site yanıtlamadan işlese de satır açık saklanır; çekmeden sonra yeniden gönderilen aynı satır işlenmiş kalır", async () => {
    saat("10:02");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    assert.ok(rows[0].appliedAt, "yanıt işlendi diyor");
    await gor("tuzla", "10:02:05", { n: 1, p: "10:00", fiyat: [220, 250] }, "hemen yeni fiyat");
    saat("10:03");
    await cek();
    await gor("tuzla", "10:03:30", { n: 3, fiyat: [220, 250] });
    await db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await sync.replaceBranchRows(tx, LATTE, "tuzla", satirlari(LATTE, "tuzla").map((r) => ({ ...r, appliedAt: undefined })));
    });
    assert.ok((await anaSatirlar())[0].appliedAt, "kopyanın durumu kazanır");
    await gor("tuzla", "10:03:40", { n: 3, fiyat: [220, 250] });
  });

  test("iki plan sırayla: ikincinin boş L'si ilkinin L'sini tutar; iki kalemin aynı anı tek an", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "11:00", { M: 240 }));
    assert.equal(rows[0].priceMinorL, 0, "L yazılmadı: tabanı izler");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    tamam(await planla("tuzla", "10:00", { M: 95 }, KEK));
    await gor("tuzla", "09:01", { n: 3, next: "10:00", fiyat: [200, 230] });
    const r = await gor("tuzla", "10:05", { n: 3, p: "10:00", next: "11:00", fiyat: [220, 250] });
    assert.deepEqual(satilan(r, KEK), [95, 0]);
    await gor("tuzla", "11:05", { n: 3, p: "11:00", fiyat: [240, 250] });
    saat("11:10");
    await cek();
    assert.deepEqual([await fiyat(ids.M), await fiyat(ids.L)], [240, 250], "site de sırayla işler");
  });

  // ---------------------------------------------------------------- Kendi fiyatı olan şube

  test("Marina'nın kendi satırları: L tabanı izler, sabit fiyat, planı örten fiyatın dönüşü", async () => {
    // Şubenin kendi satırı: M 210, L tabanı izler
    rows.push({ id: LATTE, branch: "marina", priceMinor: 21_000, priceMinorL: 0, effectiveFrom: iso("08:00"), createdAt: iso("08:00") });
    saat("08:45");
    await cek();
    n0 = await sayaclar();
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220 }));
    assert.deepEqual(await sayaclar(), { tuzla: n0.tuzla + 1, marina: n0.marina }, "yalnız M'yi değiştiren plan Marina'yı oynatmaz");
    await gor("marina", "10:01", { n: 0, p: "08:00", fiyat: [210, 230] });
    saat("09:10");
    tamam(await iptal("tuzla", "10:00"));
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    await gor("marina", "09:11", { n: 1, p: "08:00", next: "10:00", fiyat: [210, 230] });
    await gor("marina", "10:01", { n: 1, p: "10:00", fiyat: [210, 250] });
    // Sabit fiyat: iki boy da kendinin
    Object.assign(rows.find((r) => r.branch === "marina")!, { priceMinor: 20_000, priceMinorL: 23_000 });
    saat("09:20");
    await cek();
    const sabit = await gor("marina", "09:21", { n: 2, p: "08:00", fiyat: [200, 230] });
    await gor("marina", "10:01", { n: 2, p: "08:00", fiyat: [200, 230] }, "an gelince de aynı");
    saat("09:25");
    tamam(await iptal("tuzla", "10:00"));
    tamam(await planla("tuzla", "10:00", { M: 225, L: 255 }));
    saat("10:02");
    assert.equal((await sor("marina", sabit.etag)).status, 304, "plan değişse de sabit şube 304");
    // Kendi fiyatı 12:00'de tabana döner: planın anı örtülü, 12:00'de yeni taban
    saat("09:30");
    rows.push({ id: LATTE, branch: "marina", priceMinor: null, priceMinorL: 0, effectiveFrom: iso("12:00"), createdAt: iso("09:30") });
    await cek();
    await gor("marina", "10:01", { n: 3, p: "08:00", next: "12:00", fiyat: [200, 230] });
    await gor("marina", "12:01", { n: 3, p: "12:00", fiyat: [225, 255] });
    // An örtülüyken iptal: an listesi aynı ama 12:00'nin fiyatı değişti, işaret oynar
    saat("09:35");
    tamam(await iptal("tuzla", "10:00"));
    await gor("marina", "12:01", { n: 4, p: "12:00", fiyat: [200, 230] });
    assert.deepEqual(warns, []);
  });

  test("yalnız bir şubede satılan kalem: plan yalnız o şubenin işaretini oynatır; menüden kalkmış kalemde de sayılır", async () => {
    const item = await kalemi(ids.M);
    await db.delete(s.saleItemBranches).where(and(eq(s.saleItemBranches.saleItemId, item), eq(s.saleItemBranches.branchId, "marina")));
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    assert.deepEqual(await sayaclar(), { tuzla: n0.tuzla + 1, marina: n0.marina });
    saat("10:01");
    const m = await sor("marina");
    assert.deepEqual([satilan(m), m.body!.isaret.split(".")[1], m.body!.nextPriceAt], [null, "0", null]);
    await db.update(s.saleItems).set({ menuRemovedAt: new Date() }).where(eq(s.saleItems.id, item));
    const t = await sor("tuzla");
    assert.deepEqual([satilan(t), t.body!.items.find((i) => i.siteMenuId === LATTE)!.onMenu], [[220, 250], false]);
  });

  // ---------------------------------------------------------------- Çekmenin kenarları

  test("plan sitede yazıldı: çekmeyle öğrenilir; listede yarısı okunmuş işlenme (kalem eski, satır işlendi) eski fiyata döndürmez", async () => {
    rows.push({ id: LATTE, branch: "tuzla", priceMinor: 22_000, priceMinorL: 25_000, effectiveFrom: iso("10:00"), createdAt: iso("08:50") });
    saat("09:00");
    await cek();
    await gor("tuzla", "09:01", { n: 1, next: "10:00", fiyat: [200, 230] });
    // Site kalemleri okuduktan sonra, satırları okumadan önce işledi
    saat("10:00:02");
    site.isler = false;
    site.arada = uygula;
    await cek();
    assert.equal(await fiyat(ids.M), 200);
    assert.ok(!(await anaSatirlar())[0].appliedAt, "taban gelmedi: satır açık");
    await gor("tuzla", "10:00:05", { n: 1, p: "10:00", fiyat: [220, 250] });
    site.arada = null;
    saat("10:01");
    await cek();
    assert.ok((await anaSatirlar())[0].appliedAt, "tam liste: işlenmiş");
    await gor("tuzla", "10:02", { n: 3, fiyat: [220, 250] });
  });

  test("site planı işledi, sonra sitede eski fiyat elle yazıldı (ping kayıp): çekme taban yazmadan işareti oynatır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("10:01");
    uygula();
    Object.assign(items[0], { M: 200, L: 230, updatedAt: iso("10:01") });
    await gor("tuzla", "10:04", { n: 1, p: "10:00", fiyat: [220, 250] });
    saat("10:05");
    await cek();
    await gor("tuzla", "10:06", { n: 2, fiyat: [200, 230] });
    assert.deepEqual(warns, []);
  });

  test("site damgaları hangi sırayla basarsa bassın çekmede işlenmiş satır kapanır; sonra yazılan fiyatı örtmez", async () => {
    for (const [ad, damga, dokunur] of [["aynı an", 0, true], ["işlendi damgası 7 ms sonra", 7, true], ["7 ms önce", -7, true], ["kalemin zamanına dokunulmaz", 0, false]] as const) {
      Object.assign(site, { damga, dokunur });
      saat("09:00");
      tamam(await planla("tuzla", "10:00", { L: 250 }));
      saat("10:00:20");
      await cek();
      assert.ok((await anaSatirlar())[0].appliedAt, `${ad}: taban listede yeni, satır işlenmiş`);
      tamam(await hemen("M", 210));
      for (const hm of ["10:05", "18:00"]) {
        saat(hm);
        await cek();
        assert.ok((await anaSatirlar())[0].appliedAt, `${ad} ${hm}`);
        for (const b of ["tuzla", "marina"]) assert.deepEqual(satilan(await sor(b)), [210, 250], `${ad} ${b} ${hm}`);
      }
      // Sonraki tur için baştaki taban
      rows = [];
      Object.assign(items[0], { M: 200, L: 230, updatedAt: simdi() });
      saat("18:01");
      await cek();
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date"], now: T("08:40") });
      await db.execute(sql`DELETE FROM integration_state WHERE key = 'menu_sync'`);
      Object.assign(items[0], { updatedAt: "2026-12-01T09:00:00.000Z" });
      await cek();
    }
  });

  test("Marina'nın kalemdeki tek planı iptal edilince o fiyat satılmaz (sitede kalemin başka satırı kalmasa da); boş liste öbür satırları silmez", async () => {
    // Kek'in yürürlükteki Marina fiyatı: iptalden ve boş listeden etkilenmez
    rows.push({ id: KEK, branch: "marina", priceMinor: 8_800, priceMinorL: 0, effectiveFrom: iso("08:00"), createdAt: iso("08:00") });
    saat("08:45");
    await cek();
    n0 = await sayaclar();
    saat("09:00");
    tamam(await planla("marina", "10:00", { M: 215 }));
    await gor("marina", "09:01", { n: 1, p: "08:00", next: "10:00", fiyat: [200, 230] });
    saat("09:10");
    tamam(await iptal("marina", "10:00"));
    await gor("marina", "09:11", { n: 2, p: "08:00", fiyat: [200, 230] }, "iptal");
    assert.deepEqual((await sayaclar()).tuzla, n0.tuzla, "Tuzla'nın işareti oynamaz");
    // Site hiç satır göndermezse (veritabanı boş olabilir) kalan satırlara dokunulmaz
    rows = [];
    saat("09:20");
    await cek();
    const r = await gor("marina", "10:01", { n: 2, p: "08:00", fiyat: [200, 230] }, "an geçti");
    assert.deepEqual(satilan(r, KEK), [88, 0]);
    assert.deepEqual(warns, []);
  });

  test("iptalin yanıtı yolda kaybolup yeniden denenince (site: böyle satır yok) iptal edilen fiyat yine satılmaz", async () => {
    saat("09:00");
    tamam(await planla("marina", "10:00", { M: 215 }));
    saat("09:10");
    site.yanitKayip = true;
    assert.ok(!(await iptal("marina", "10:00")).ok, "yanıt gelmedi");
    assert.equal(rows.length, 0, "site iptali yaptı");
    site.yanitKayip = false;
    saat("09:11");
    assert.ok(!(await iptal("marina", "10:00")).ok, "409");
    await gor("marina", "10:01", { n: 2, fiyat: [200, 230] }, "an geçti");
    assert.deepEqual(warns, []);
  });

  test("panelin yazımından önce okunmuş liste: kalemin tabanı da ana şube satırı da yazımın hâlinde kalır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("10:02");
    const eski = { items: items.map((i) => ({ ...i })), rows: rows.map((r) => ({ ...r })) };
    site.bayat = true;
    tamam(await hemen("M", 240));
    // Liste yazımdan önce okundu, zamanı sonra alındı
    const sonra = { items, rows };
    ({ items, rows } = eski);
    site.isler = false;
    saat("10:02:30");
    await cek();
    assert.deepEqual(satilan(await sor("tuzla")), [240, 250], "elle yazılan fiyat kalır");
    ({ items, rows } = sonra);
    saat("10:03");
    await cek();
    assert.deepEqual(satilan(await sor("tuzla")), [240, 250]);
  });

  test("eski ya da geri alınmış site: bayrak düşünce plan kasaya gitmez, satır kopyada kalır; site dönünce yine gider", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    site.duyurur = false;
    saat("09:10");
    await cek();
    await gor("tuzla", "09:11", { n: 2, fiyat: [200, 230] });
    site.duyurur = true;
    saat("09:12");
    await cek();
    await gor("tuzla", "09:13", { n: 3, next: "10:00", fiyat: [200, 230] });
    site.satirlar = false;
    saat("09:14");
    await cek();
    assert.deepEqual([(await kopya()).home, (await anaSatirlar()).length], [false, 1]);
    await gor("tuzla", "10:01", { n: 4, fiyat: [200, 230] });
    saat("10:02");
    await cek();
    assert.deepEqual(await sayac("tuzla"), n0.tuzla + 6, "yalnız tabanın yazımı (iki boy)");
  });

  test("yayının kendisi hiçbir şeyi değiştirmez: bayraksız eski kopyada plan sayılmaz, ilk çekmede bir kez oynar", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    await db.execute(sql`update integration_state set value = value - 'home' where key = 'menu_site_branch_prices'`);
    await db.execute(sql`update integration_state set value = value || jsonb_build_object('n', ${n0.tuzla}::int) where key = 'pos_menu:tuzla'`);
    await gor("tuzla", "09:01", { n: 0, fiyat: [200, 230] });
    await gor("tuzla", "10:01", { n: 0, fiyat: [200, 230] });
    saat("09:02");
    await cek();
    await gor("tuzla", "09:03", { n: 1, next: "10:00", fiyat: [200, 230] });
  });

  // ---------------------------------------------------------------- Değişmeyenler

  test("bayt bayt aynı: plan yokken, yalnız işlenmiş satır varken, `site` ve `karma` kiplerinde, mağazada ve başka para biriminde", async () => {
    const item = await kalemi(ids.M);
    for (const b of ["magaza", "uzak"]) {
      await db.insert(s.saleItemBranches).values({ saleItemId: item, branchId: b, onMenu: true, customerMenu: false }).onConflictDoNothing();
      await kip(b, "panel");
    }
    await db.insert(s.saleItemBranchPrices).values({ saleItemId: item, branchId: "uzak", priceMinor: 50_000, priceMinorL: 60_000, effectiveFrom: new Date(T("08:00")), source: "site", createdBy: "test" });
    const plansiz = async (kopyaDegeri: object | null) => {
      await db.execute(kopyaDegeri ? sql`insert into integration_state (key, value) values ('menu_site_branch_prices', ${JSON.stringify(kopyaDegeri)}::jsonb) on conflict (key) do update set value = excluded.value` : sql`delete from integration_state where key = 'menu_site_branch_prices'`);
    };
    const canli = { id: LATTE, branch: "tuzla", priceMinor: 22_000, priceMinorL: 25_000, effectiveFrom: iso("10:00"), createdAt: iso("09:00") };
    const kopyalar = [
      { now: null, at: iso("09:00"), rows: [] },
      { now: null, at: iso("09:00"), rows: [{ ...canli, appliedAt: iso("10:00:03") }], home: true },
      { now: null, at: iso("09:00"), rows: [canli] },
      { now: null, at: iso("09:00"), rows: [{ ...canli, priceMinor: null }, { ...canli, effectiveFrom: "bozuk" }], home: true },
    ];
    const planli = { now: null, at: iso("09:00"), rows: [canli], home: true };
    const oku = async (branch: string) => {
      const out: string[] = [];
      for (const hm of ["09:05", "10:05"]) {
        saat(hm);
        const r = await sor(branch);
        out.push(r.text, r.etag);
      }
      return out;
    };
    for (const k of ["panel", "karma", "site"] as const) {
      for (const b of ["tuzla", "marina"]) {
        await kip(b, k);
        await plansiz(null);
        const once = await oku(b);
        for (const v of k === "panel" ? kopyalar : [...kopyalar, planli]) {
          await plansiz(v);
          assert.deepEqual(await oku(b), once, `${k} ${b} ${JSON.stringify(v).slice(0, 120)}`);
        }
      }
    }
    for (const b of ["magaza", "uzak"]) {
      await plansiz(null);
      const once = await oku(b);
      await plansiz(planli);
      assert.deepEqual(await oku(b), once, b);
    }
    // Denetimin kendisi: panel kipinde canlı plan yanıtı gerçekten değiştirir
    await kip("tuzla", "panel");
    await plansiz(null);
    const once = await oku("tuzla");
    await plansiz(planli);
    assert.notDeepEqual(await oku("tuzla"), once);
  });

  test("plan yazımı `site` ve `karma` kipindeki, mağaza ve başka para birimli şubenin sayacını oynatmaz", async () => {
    const item = await kalemi(ids.M);
    for (const b of ["magaza", "uzak"]) {
      await db.insert(s.saleItemBranches).values({ saleItemId: item, branchId: b, onMenu: true, customerMenu: false }).onConflictDoNothing();
      await kip(b, "panel");
    }
    await kip("marina", "karma");
    const once = [await sayac("marina"), await sayac("magaza"), await sayac("uzak")];
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    assert.deepEqual([await sayac("marina"), await sayac("magaza"), await sayac("uzak")], once);
    assert.equal(await sayac("tuzla"), n0.tuzla + 1);
  });

  test("değişmez: rastgele yazım, çekme ve saatlerde bir işaret tek yanıttır, eski işaret geri gelmez, kasa sitenin fiyatını satar", async () => {
    let tohum = 20_270_103;
    const zar = (n: number) => {
      tohum = (tohum * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((tohum / 2_147_483_648) * n);
    };
    const gorulen = new Map<string, string>();
    const son = new Map<string, string>();
    const gecmis = new Map<string, Set<string>>([["tuzla", new Set()], ["marina", new Set()]]);
    let t = T("08:31");
    const sitenin = (b: string) => {
      const i = { ...items[0] };
      const taban = [...rows].filter((r) => r.id === LATTE && r.branch === "tuzla" && !r.appliedAt && Date.parse(r.effectiveFrom) <= Date.now()).sort((x, y) => Date.parse(x.effectiveFrom) - Date.parse(y.effectiveFrom));
      for (const r of taban) Object.assign(i, { M: r.priceMinor! / 100, ...(r.priceMinorL > 0 ? { L: r.priceMinorL / 100 } : {}) });
      const kendi = [...rows].filter((r) => r.id === LATTE && r.branch === b && b !== "tuzla" && Date.parse(r.effectiveFrom) <= Date.now()).sort((x, y) => Date.parse(x.effectiveFrom) - Date.parse(y.effectiveFrom)).at(-1);
      return kendi && kendi.priceMinor !== null ? [kendi.priceMinor / 100, kendi.priceMinorL > 0 ? kendi.priceMinorL / 100 : i.L] : [i.M, i.L];
    };
    const bak = async (ne: string) => {
      for (const b of ["tuzla", "marina"] as const) {
        const r = await sor(b);
        const isaret = r.body!.isaret;
        const icerik = JSON.stringify([r.body!.items, r.body!.nextPriceAt]);
        const once = gorulen.get(`${b} ${isaret}`);
        assert.ok(once === undefined || once === icerik, `${ne}: ${b} ${isaret} iki ayrı yanıt`);
        gorulen.set(`${b} ${isaret}`, icerik);
        if (son.get(b) !== isaret) assert.ok(!gecmis.get(b)!.has(isaret), `${ne}: ${b} ${isaret} geri geldi`);
        son.set(b, isaret);
        gecmis.get(b)!.add(isaret);
        assert.deepEqual(satilan(r), sitenin(b), `${ne}: ${b} ${new Date().toISOString()}`);
      }
    };
    for (let k = 0; k < 90; k++) {
      t += (1 + zar(9)) * 60_000;
      mock.timers.setTime(t);
      site.isler = zar(3) > 0;
      const yer = (dk: number) => new Date(Math.floor((t + dk * 60_000) / 60_000) * 60_000 + 3 * 3_600_000).toISOString().slice(11, 16);
      if (t > T("21:00")) break;
      const secim = zar(6);
      const M = 200 + zar(12) * 5;
      const L = 230 + zar(12) * 5;
      // Reddedilen yazım (aynı fiyat, dolu an) da olağandır: yalnız sonrası denetlenir
      if (secim === 0) await planla("tuzla", yer(5 + zar(40)), zar(2) ? { M, L } : { M });
      else if (secim === 1) {
        const acik = (await anaSatirlar()).filter((r) => Date.parse(r.effectiveFrom) > t);
        if (acik.length) await iptal("tuzla", new Date(Date.parse(acik[0].effectiveFrom) + 3 * 3_600_000).toISOString().slice(11, 16));
      } else if (secim === 2) {
        // Site anı gelmiş satırı yazımdan önce işler; panelin tabanı eskiyse 409 olur ve hiçbir şey yazılmaz
        await hemen(zar(2) ? "M" : "L", zar(2) ? M : L);
      } else if (secim === 3) await planla("marina", yer(zar(30)), zar(3) ? { M, ...(zar(2) ? { L } : {}) } : { base: true });
      else if (secim === 4) await cek();
      await bak(`adım ${k} (${secim})`);
    }
    assert.ok(gorulen.size > 60, `yeterince işaret görüldü (${gorulen.size})`);
    assert.deepEqual(warns.filter((w) => w.includes("işaret oynamadan")), []);
  });

  // ---------------------------------------------------------------- (b) Bağ kalkınca plan panelde kalır

  /** Tutarın bölünmez boşluğu düz boşluk (cümle okunur yazılsın) */
  const duz = (x: string | null) => (x ?? "").replaceAll("\u00a0", " ");
  const gecmisMetni = async () => (await db.select({ detail: s.activityLog.detail, action: s.activityLog.action }).from(s.activityLog)).filter((x) => x.action === "Site bağlantısı kaldırıldı").map((x) => x.detail ?? "");

  test("tek boylu ürünün bağı kalkar: Tuzla'nın planı panelin satırı olur, anında geçerli; önizleme, sonuç ve geçmiş aynı cümle; iptal edilir", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 95 }, KEK));
    const on = (await sale.sitePlansKeptOnUnlink(db, [ids.kek])).get(ids.kek)!;
    assert.deepEqual(on, [{ branchName: "Tuzla", effectiveFrom: iso("10:00"), priceMinor: 9_500, priceMinorL: 0 }]);
    saat("09:30");
    const { plansKept } = await link.unlinkProduct(me, ids.kek);
    assert.equal(duz(plansKept), "Sitede planlanmış 1 ileri tarihli şube fiyatı panelde kalır ve günü gelince uygulanır (Tuzla: 3 Ocak 10:00 95 ₺); istemezseniz Fiyatlar › Şube fiyatı'ndan iptal edin.");
    assert.equal(plansKept, keptPlansText(on));
    assert.ok((await gecmisMetni())[0].endsWith(plansKept!), "geçmişte aynı cümle");
    const item = await kalemi(ids.kek);
    assert.deepEqual(await tuzlaSatirlari(), [{ item, M: 9_500, L: 0, an: iso("10:00"), kaynak: "panel", kim: "laffogato.net" }]);
    assert.equal(await fiyat(ids.kek), 90, "bugünkü fiyat kalır");
    // Kalem Tuzla'da yeniden açılınca plan anında uygulanır
    await db.update(s.saleItemBranches).set({ onMenu: true }).where(eq(s.saleItemBranches.saleItemId, item));
    const satis = async () => (await sor("tuzla")).body!.items.find((i) => i.id === String(item))!.priceMinor;
    assert.equal(await satis(), 9_000);
    saat("10:01");
    assert.equal(await satis(), 9_500);
    saat("09:40");
    await db.transaction((tx) => sale.cancelPanelBranchPrice(tx, { saleItemId: item, branchId: "tuzla", effectiveFrom: iso("10:00") }));
    assert.deepEqual(await tuzlaSatirlari(), []);
  });

  test("iki boylu kalem sitede silindi: plan kalır, geçmiş söyler; boş L önceki planın L'sini taşır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "11:00", { M: 240 }));
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    items = items.filter((i) => i.id !== LATTE);
    rows = [];
    saat("09:40");
    await cek();
    assert.deepEqual((await tuzlaSatirlari()).map((r) => [r.an, r.M, r.L, r.kaynak]), [
      [iso("10:00"), 22_000, 25_000, "panel"],
      [iso("11:00"), 24_000, 25_000, "panel"],
    ]);
    const [not] = await gecmisMetni();
    assert.match(duz(not), /Sitede planlanmış 2 ileri tarihli şube fiyatı panelde kalır ve günü gelince uygulanır \(Tuzla: 3 Ocak 10:00 M 220 ₺, L 250 ₺; Tuzla: 3 Ocak 11:00 M 240 ₺, L 250 ₺\)/);
    assert.deepEqual([await fiyat(ids.M), await fiyat(ids.L)], [200, 230]);
  });

  test("anı gelmiş ama tabana işlenmemiş plan: bağ kalkarken önce ürünün fiyatı olur (elle ve silinen kalemde); yalnız kaldırılan boyda", async () => {
    site.isler = false;
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 95 }, KEK));
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    saat("10:00:30");
    assert.equal((await link.unlinkProduct(me, ids.kek)).plansKept, null, "anı gelmiş plan söz değildir");
    assert.equal(await fiyat(ids.kek), 95);
    const [kayit] = await db.select().from(s.productPrices).where(eq(s.productPrices.productId, ids.kek)).orderBy(sql`id desc`).limit(1);
    assert.deepEqual([kayit.source, kayit.changedBy], ["site", "laffogato.net"], "geçmişte sitenin değişikliği");
    assert.deepEqual(await tuzlaSatirlari(), []);
    // Yalnız L'nin bağı kalkar: M bağlı kalır, planı sitenin
    assert.equal((await link.unlinkProduct(me, ids.L)).plansKept, null);
    assert.deepEqual([await fiyat(ids.M), await fiyat(ids.L)], [200, 250]);
    assert.equal(satilan(await sor("tuzla"))![0], 220, "bağlı M planın fiyatında");
    // M'nin kalemi sitede silinir
    items = items.filter((i) => i.id === KEK);
    rows = [];
    saat("10:01");
    await cek();
    assert.equal(await fiyat(ids.M), 220);
  });

  test("tek ürün sitenin L yuvasında: plan L sütunundan; yalnız M'yi değiştiren plan bu ürünün değildir", async () => {
    await db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await tx.update(s.products).set({ siteMenuId: null, siteMenuSlot: null }).where(eq(s.products.id, ids.M));
      await sale.syncSaleItems(tx, [ids.M]);
    });
    await db.delete(s.products).where(eq(s.products.id, ids.M));
    saat("09:00");
    rows.push({ id: LATTE, branch: "tuzla", priceMinor: 22_000, priceMinorL: 0, effectiveFrom: iso("10:00"), createdAt: iso("08:50") }, { id: LATTE, branch: "tuzla", priceMinor: 22_000, priceMinorL: 26_000, effectiveFrom: iso("11:00"), createdAt: iso("08:51") });
    await cek();
    const on = keptPlansText((await sale.sitePlansKeptOnUnlink(db, [ids.L])).get(ids.L)!);
    const { plansKept } = await link.unlinkProduct(me, ids.L);
    assert.match(duz(plansKept), /planlanmış 1 ileri .*\(Tuzla: 3 Ocak 11:00 L 260 ₺\)/);
    assert.equal(plansKept, on);
    assert.deepEqual((await tuzlaSatirlari()).map((r) => [r.M, r.L]), [[26_000, 0]]);
  });

  /** Kasada satılan (panelin kalemi), şubenin yanıtından */
  const satis = async (branch: string, item: number) => {
    const i = (await sor(branch)).body!.items.find((x) => x.id === String(item));
    return i ? [i.priceMinor / 100, i.priceMinorL / 100] : null;
  };
  /** Ürün kartı › Satıldığı şubeler: ürün şubenin menüsüne alınır */
  const ac = async (productId: number, branchId: string) => tamam(await subeler.setProductBranch({ productId, branchId, onMenu: true }));

  test("iki boylu ürünün bağı ekrandaki gibi tek tek kalkar (önce L, sonra M): iki şubenin planı da kalır, önizleme ve sonuç aynı, Fiyatlar'da görünür", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    tamam(await planla("marina", "10:00", { M: 300, L: 330 }));
    assert.equal((await link.unlinkProduct(me, ids.L)).plansKept, null, "M hâlâ bağlı: plan sitenin");
    const lKalemi = await kalemi(ids.L);
    assert.notEqual(lKalemi, await kalemi(ids.M));
    const on = keptPlansText((await sale.sitePlansKeptOnUnlink(db, [ids.M])).get(ids.M) ?? []);
    const { plansKept } = await link.unlinkProduct(me, ids.M);
    assert.equal(await kalemi(ids.M), lKalemi, "M, L'nin kalemine katıldı");
    assert.match(duz(plansKept), /\(Marina: 3 Ocak 10:00 M 300 ₺; Tuzla: 3 Ocak 10:00 M 220 ₺\)/);
    assert.equal(plansKept, on);
    // Cümle "Fiyatlar › Şube fiyatı'ndan iptal edin" der: satır orada, ürün menüde değil
    const [satir] = await sale.loadPanelBranchItems("tuzla", db);
    assert.deepEqual([satir.saleItemId, satir.onMenu, satir.rows.map((r) => [r.effectiveFrom, r.priceMinor])], [lKalemi, false, [[iso("10:00"), 22_000]]]);
    await ac(ids.M, "tuzla");
    assert.deepEqual(await satis("tuzla", lKalemi), [200, 230]);
    saat("10:01");
    assert.deepEqual(await satis("tuzla", lKalemi), [220, 230]);
  });

  test("yalnız bağı kalkan kalemin planı kalır: öbür ürünün Tuzla planı ne söylenir ne bu ürüne yazılır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 95 }, KEK));
    tamam(await planla("tuzla", "10:30", { M: 220, L: 250 }));
    assert.equal((await sale.sitePlansKeptOnUnlink(db, [ids.kek])).get(ids.kek)!.length, 1);
    const { plansKept } = await link.unlinkProduct(me, ids.kek);
    assert.match(duz(plansKept), /planlanmış 1 ileri .*\(Tuzla: 3 Ocak 10:00 95 ₺\)/);
    assert.ok((await gecmisMetni())[0].endsWith(plansKept!));
    assert.deepEqual((await tuzlaSatirlari()).map((r) => [r.an, r.M, r.L]), [[iso("10:00"), 9_500, 0]]);
    await gor("tuzla", "10:31", { n: 3, p: "10:30", fiyat: [220, 250] }, "Latte'nin planı sitenin");
  });

  test("bağdan kalan plan anı geldikten sonra yazılan fiyatı örtmez: Hemen ve toplu değişiklik Tuzla'ya da ulaşır, geçmiş yerinde kalır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 100 }, KEK));
    await link.unlinkProduct(me, ids.kek);
    const item = await kalemi(ids.kek);
    saat("09:10");
    await ac(ids.kek, "tuzla");
    saat("09:30");
    tamam(await products.updateProductPrice(ids.kek, 92, true));
    assert.deepEqual(await satis("tuzla", item), [92, 0], "andan önceki Hemen");
    saat("10:01");
    assert.deepEqual(await satis("tuzla", item), [100, 0], "plan yine anında geçer");
    saat("11:00");
    const once = await sor("tuzla");
    tamam(await products.updateProductPrice(ids.kek, 95, true));
    assert.deepEqual(await satis("tuzla", item), [95, 0], "Hemen");
    assert.equal((await sor("tuzla", once.etag)).status, 200, "işaret oynar");
    saat("11:30");
    tamam(await prices.applyBulkPrices({ items: [{ productId: ids.kek, from: 95, to: 110 }], note: "deneme" }));
    assert.deepEqual(await satis("tuzla", item), [110, 0], "toplu değişiklik");
    assert.deepEqual((await tuzlaSatirlari()).map((r) => [r.an, r.M, r.kaynak, r.kim]), [
      [iso("10:00"), 10_000, "panel", "laffogato.net"],
      [iso("11:00"), null, "panel", "Ali"],
    ]);
    // Tuzla'nın Fiyatlar › Şube fiyatı'ndan yazılan kendi fiyatı ürünün fiyatıyla değişmez
    saat("11:40");
    tamam(await subeler.setPanelBranchPrice({ saleItemId: item, branchId: "tuzla", effectiveFrom: iso("11:40"), M: 105 }));
    saat("11:50");
    tamam(await products.updateProductPrice(ids.kek, 120, true));
    assert.deepEqual(await satis("tuzla", item), [105, 0], "elle yazılan şube fiyatı kalır");
    assert.deepEqual(warns, []);
  });

  test("iki boylu üründe bağdan kalan plan: yalnız yazılan boy ürünün fiyatına döner, öbür boy planda kalır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    items = items.filter((i) => i.id !== LATTE);
    rows = [];
    await cek();
    const item = await kalemi(ids.M);
    saat("09:10");
    await ac(ids.M, "tuzla");
    saat("10:05");
    assert.deepEqual(await satis("tuzla", item), [220, 250]);
    tamam(await hemen("M", 240));
    assert.deepEqual(await satis("tuzla", item), [240, 250]);
    saat("10:10");
    tamam(await hemen("M", 245));
    assert.deepEqual(await satis("tuzla", item), [245, 250]);
    saat("10:15");
    tamam(await hemen("L", 260));
    assert.deepEqual(await satis("tuzla", item), [245, 260]);
    assert.equal((await tuzlaSatirlari()).at(-1)!.M, null, "iki boy da ürünün fiyatında: satır tabana döner");
    // Önce L: M planda kalır; ikisi birden toplu yazılınca ikisi de ürünün fiyatı
    await db.execute(sql`delete from sale_item_branch_prices where effective_from > ${iso("10:00")}::timestamptz`);
    saat("10:20");
    tamam(await hemen("L", 255));
    assert.deepEqual(await satis("tuzla", item), [220, 255]);
    saat("10:25");
    tamam(await prices.applyBulkPrices({ items: [{ productId: ids.M, from: 245, to: 270 }, { productId: ids.L, from: 255, to: 290 }], note: "deneme" }));
    assert.deepEqual(await satis("tuzla", item), [270, 290]);
  });

  test("toplu değişikliğin geri alınması bağdan kalan planı da geri getirir; toplu değişiklikten sonra başlayan plana ve elle yazılan Tuzla fiyatına dokunmaz", async () => {
    const topluYaz = async (listeden: { productId: number; from: number; to: number }[]) => {
      return tamam(await prices.applyBulkPrices({ items: listeden, note: "deneme" })).data.batchId;
    };
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 100 }, KEK));
    await link.unlinkProduct(me, ids.kek);
    const item = await kalemi(ids.kek);
    await ac(ids.kek, "tuzla");
    // Plan toplu değişiklikten sonra başladı: geri almada plan yerinde
    saat("09:30");
    const erken = await topluYaz([{ productId: ids.kek, from: 90, to: 95 }]);
    saat("10:05");
    assert.deepEqual(await satis("tuzla", item), [100, 0], "plan");
    tamam(await prices.undoPriceBatch(erken));
    assert.deepEqual(await satis("tuzla", item), [100, 0], "plan geri almayla bitmez");
    // Toplu değişiklik planın üstüne yazdı: geri alınca plan yine geçerli, işaret oynar
    saat("10:10");
    const sonra = await topluYaz([{ productId: ids.kek, from: 90, to: 95 }]);
    assert.deepEqual(await satis("tuzla", item), [95, 0]);
    const once = await sor("tuzla");
    saat("10:20");
    tamam(await prices.undoPriceBatch(sonra));
    assert.deepEqual(await satis("tuzla", item), [100, 0], "bağdan kalan plan geri geldi");
    assert.equal((await sor("tuzla", once.etag)).status, 200, "işaret oynar");
    // Geri gelen plan yine plan: sonra yazılan fiyat onu izler
    saat("10:30");
    tamam(await products.updateProductPrice(ids.kek, 92, true));
    assert.deepEqual(await satis("tuzla", item), [92, 0]);
    // Araya elle Tuzla fiyatı girdiyse geri alma ona dokunmaz
    saat("10:40");
    const elleOnce = await topluYaz([{ productId: ids.kek, from: 92, to: 97 }]);
    saat("10:50");
    tamam(await subeler.setPanelBranchPrice({ saleItemId: item, branchId: "tuzla", effectiveFrom: iso("10:50"), M: 105 }));
    saat("11:00");
    tamam(await prices.undoPriceBatch(elleOnce));
    assert.deepEqual(await satis("tuzla", item), [105, 0], "elle yazılan şube fiyatı kalır");
  });

  test("iki boylu üründe toplu değişikliğin geri alınması: planın iki boyu da döner; yalnız geri alınan boy döner", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    items = items.filter((i) => i.id !== LATTE);
    rows = [];
    await cek();
    const item = await kalemi(ids.M);
    await ac(ids.M, "tuzla");
    saat("10:05");
    assert.deepEqual(await satis("tuzla", item), [220, 250]);
    const yaz = async (listeden: { productId: number; from: number; to: number }[]) => {
      return tamam(await prices.applyBulkPrices({ items: listeden, note: "deneme" })).data.batchId;
    };
    saat("10:10");
    const yalnizM = await yaz([{ productId: ids.M, from: 200, to: 245 }]);
    assert.deepEqual(await satis("tuzla", item), [245, 250]);
    saat("10:15");
    tamam(await prices.undoPriceBatch(yalnizM));
    assert.deepEqual(await satis("tuzla", item), [220, 250], "yalnız M geri alındı");
    saat("10:20");
    const ikisi = await yaz([{ productId: ids.M, from: 200, to: 260 }, { productId: ids.L, from: 230, to: 290 }]);
    assert.deepEqual(await satis("tuzla", item), [260, 290]);
    saat("10:25");
    tamam(await prices.undoPriceBatch(ikisi));
    assert.deepEqual(await satis("tuzla", item), [220, 250], "iki boy birden");
    // M bu arada elle değişti: geri alma ona dokunmaz, yalnız L planın fiyatına döner
    saat("10:30");
    const yarim = await yaz([{ productId: ids.M, from: 200, to: 260 }, { productId: ids.L, from: 230, to: 290 }]);
    saat("10:35");
    tamam(await products.updateProductPrice(ids.M, 270, true));
    saat("10:40");
    tamam(await prices.undoPriceBatch(yarim));
    assert.deepEqual(await satis("tuzla", item), [270, 250], "M elle yazılan, L plan");
  });

  test("iki boylu üründe üst üste iki toplu değişiklik: hangi sırayla geri alınırsa alınsın Tuzla geri alınmış fiyattan satmaz", async () => {
    // [boylar] toplu değişiklik (+7), sayı o sıradaki toplu değişikliğin geri alınması; `urun` M'nin son fiyatı
    const DIZILER: { adimlar: (("M" | "L")[] | number)[]; urun: number; tuzla: [number, number] }[] = [
      { adimlar: [["M"], ["M"], 1, 0], urun: 200, tuzla: [220, 250] },
      { adimlar: [["M"], ["L"], 1, 0], urun: 200, tuzla: [220, 250] },
      { adimlar: [["M"], ["M", "L"], 1, 0], urun: 200, tuzla: [220, 250] },
      // Birinci geri alınırken M'yi ikincisi değiştirmiştir: yalnız L döner; sonra ikincisi geri alınır
      { adimlar: [["M", "L"], ["M"], 0, 1], urun: 207, tuzla: [207, 250] },
    ];
    for (const { adimlar, urun, tuzla } of DIZILER) {
      const ad = JSON.stringify(adimlar);
      await sifirla();
      saat("09:00");
      tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
      items = items.filter((i) => i.id !== LATTE);
      rows = [];
      await cek();
      const item = await kalemi(ids.M);
      await ac(ids.M, "tuzla");
      const fiyatlar = () => db.select({ id: s.products.id, price: s.products.price }).from(s.products).where(inArray(s.products.id, [ids.M, ids.L]));
      const partiler: string[] = [];
      for (const [n, a] of adimlar.entries()) {
        saat(`10:${(n + 1) * 10}`);
        if (typeof a === "number") {
          tamam(await prices.undoPriceBatch(partiler[a]));
          continue;
        }
        const satirlar = (await fiyatlar()).filter((r) => a.some((b) => ids[b] === r.id));
        partiler.push(tamam(await prices.applyBulkPrices({ items: satirlar.map((r) => ({ productId: r.id, from: r.price, to: r.price + 7 })), note: "deneme" })).data.batchId);
      }
      saat("23:00");
      assert.equal((await fiyatlar()).find((r) => r.id === ids.M)?.price, urun, `${ad}: ürün`);
      assert.deepEqual(await satis("tuzla", item), tuzla, ad);
    }
  });

  test("Tuzla'nın plandan önce de kendi panel fiyatı varsa ürünün fiyatı onu değiştirmez (şubenin kendi fiyatı kuralı)", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 100 }, KEK));
    await link.unlinkProduct(me, ids.kek);
    const item = await kalemi(ids.kek);
    await ac(ids.kek, "tuzla");
    saat("09:20");
    tamam(await subeler.setPanelBranchPrice({ saleItemId: item, branchId: "tuzla", effectiveFrom: iso("09:20"), M: 97 }));
    saat("10:05");
    assert.deepEqual(await satis("tuzla", item), [100, 0]);
    tamam(await products.updateProductPrice(ids.kek, 130, true));
    assert.deepEqual(await satis("tuzla", item), [100, 0]);
  });

  test("bağ kalkıp an geçtikten sonra yeniden bağlanan ürün: bağ ikinci kez kalkınca eski plan fiyatı geri gelmez", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 100 }, KEK));
    await link.unlinkProduct(me, ids.kek);
    const item = await kalemi(ids.kek);
    saat("10:30");
    await cek();
    await bagla(ids.kek, KEK, "M");
    await cek();
    assert.deepEqual(satilan(await sor("tuzla"), KEK), [100, 0]);
    saat("12:00");
    tamam(await products.updateProductPrice(ids.kek, 130, true));
    assert.deepEqual(satilan(await sor("tuzla"), KEK), [130, 0]);
    saat("13:00");
    assert.equal((await link.unlinkProduct(me, ids.kek)).plansKept, null);
    await ac(ids.kek, "tuzla");
    assert.deepEqual(await satis("tuzla", item), [130, 0], "ürünün fiyatı");
  });

  test("plandan kalmayan, elle yazılmış Tuzla satırına yeniden bağlanınca dokunulmaz (yalnız bağdan kalan plan biter)", async () => {
    saat("09:00");
    await link.unlinkProduct(me, ids.kek);
    const item = await kalemi(ids.kek);
    await ac(ids.kek, "tuzla");
    saat("09:10");
    tamam(await subeler.setPanelBranchPrice({ saleItemId: item, branchId: "tuzla", effectiveFrom: iso("09:10"), M: 100 }));
    const once = await tuzlaSatirlari();
    assert.deepEqual(once.map((r) => [r.an, r.M, r.kim]), [[iso("09:10"), 10_000, "Ali"]]);
    saat("09:20");
    // Sitenin fiyatı da aynı: bağlamaya engel değil
    Object.assign(items.find((i) => i.id === KEK)!, { M: 100, updatedAt: simdi() });
    await bagla(ids.kek, KEK, "M");
    await cek();
    assert.deepEqual(satilan(await sor("tuzla"), KEK), [100, 0]);
    assert.deepEqual(await tuzlaSatirlari(), once);
  });

  test("yeniden bağlanırken biten plan, altındaki eski elle fiyatı geri getirmez: bağ ikinci kez kalkınca yazılan Hemen Tuzla'ya da ulaşır", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 100 }, KEK));
    await link.unlinkProduct(me, ids.kek);
    const item = await kalemi(ids.kek);
    await ac(ids.kek, "tuzla");
    saat("09:20");
    tamam(await subeler.setPanelBranchPrice({ saleItemId: item, branchId: "tuzla", effectiveFrom: iso("09:20"), M: 97 }));
    saat("10:30");
    await cek();
    await bagla(ids.kek, KEK, "M");
    await cek();
    assert.deepEqual(satilan(await sor("tuzla"), KEK), [100, 0], "sitenin planı tabanda");
    saat("11:00");
    tamam(await planla("tuzla", "12:00", { M: 110 }, KEK));
    saat("11:30");
    await link.unlinkProduct(me, ids.kek);
    await ac(ids.kek, "tuzla");
    saat("12:05");
    assert.deepEqual(await satis("tuzla", item), [110, 0], "kalan plan");
    tamam(await products.updateProductPrice(ids.kek, 130, true));
    assert.deepEqual(await satis("tuzla", item), [130, 0], "yazılan fiyat");
  });

  test("iki planlı kalem yeniden bağlanınca L'yi taşıyan satır 'kalktı' denmez: site aynı fiyatı uygular", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "11:00", { M: 240 }));
    tamam(await planla("tuzla", "10:00", { M: 220, L: 250 }));
    const [kalem, satirlar] = [items[0], rows];
    items = items.filter((i) => i.id !== LATTE);
    rows = [];
    await cek();
    assert.equal((await tuzlaSatirlari()).length, 2);
    items = [kalem, ...items];
    rows = satirlar;
    saat("09:10");
    await cek();
    const { futurePlanGroups } = await import("../src/server/site-menu/link-prices");
    const { bulkDroppedPlans } = await import("../src/lib/site-menu/link-prices");
    const baglar = [{ productId: ids.M, siteMenuId: LATTE, slot: "M" as const }, { productId: ids.L, siteMenuId: LATTE, slot: "L" as const }];
    assert.deepEqual(bulkDroppedPlans(await futurePlanGroups(db), baglar), [], "önizleme");
    const r = await link.linkProducts(me, baglar);
    assert.deepEqual([r.linked.length, r.plansDropped], [2, null]);
    await gor("tuzla", "11:01", { n: (await sayac("tuzla")) - n0.tuzla, p: "11:00", fiyat: [240, 250] });
  });

  test("tek L'si bağlı ürün: L'yi yeniden aynı fiyata getiren ikinci plan kalmaz ve sayılmaz", async () => {
    await link.unlinkProduct(me, ids.M);
    saat("09:00");
    rows.push({ id: LATTE, branch: "tuzla", priceMinor: 22_000, priceMinorL: 26_000, effectiveFrom: iso("10:00"), createdAt: iso("08:50") }, { id: LATTE, branch: "tuzla", priceMinor: 24_000, priceMinorL: 0, effectiveFrom: iso("11:00"), createdAt: iso("08:51") });
    await cek();
    await db.delete(s.products).where(eq(s.products.id, ids.M));
    const { plansKept } = await link.unlinkProduct(me, ids.L);
    assert.match(duz(plansKept), /planlanmış 1 ileri .*\(Tuzla: 3 Ocak 10:00 L 260 ₺\)/);
    assert.deepEqual((await tuzlaSatirlari()).map((r) => [r.an, r.M]), [[iso("10:00"), 26_000]]);
  });

  test("kalan satır sitede yazıldığı anı taşır; sonuç kişinin dilinde, İşlem geçmişi hep Türkçe", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 95 }, KEK));
    saat("09:30");
    dil = "en";
    const { plansKept } = await link.unlinkProduct(me, ids.kek);
    assert.match(duz(plansKept), /^1 future branch price planned on the site stays in the panel/);
    assert.match(duz((await gecmisMetni())[0]), /Sitede planlanmış 1 ileri tarihli şube fiyatı panelde kalır/);
    const [satir] = await db.select({ at: s.saleItemBranchPrices.createdAt }).from(s.saleItemBranchPrices).where(eq(s.saleItemBranchPrices.branchId, "tuzla"));
    assert.equal(satir.at.toISOString(), iso("09:00"), "Fiyatlar › Geçmiş planın yazıldığı anı söyler");
  });

  test("Tükendi kalemin anı gelmiş planı bağ kalkarken yalnız fiyatı yazar, menü durumuna dokunmaz", async () => {
    site.isler = false;
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 95 }, KEK));
    saat("10:00:30");
    // Kopya "Tükendi" der, panelin satırı henüz menüde (yarıda kalmış eşitleme)
    await db.execute(sql`update integration_state set value = jsonb_set(value, '{items}', (select jsonb_agg(case when e ->> 'id' = ${KEK} then e || '{"isActive": false}'::jsonb else e end) from jsonb_array_elements(value -> 'items') e)) where key = 'menu_site_items'`);
    const oku = async () => (await db.select({ price: s.products.price, active: s.products.active, showOnMenu: s.products.showOnMenu }).from(s.products).where(eq(s.products.id, ids.kek)))[0];
    assert.deepEqual(await oku(), { price: 90, active: true, showOnMenu: true });
    await link.unlinkProduct(me, ids.kek);
    assert.deepEqual(await oku(), { price: 95, active: true, showOnMenu: true });
  });

  test("Tuzla'nın menüsünde satırı olmayan kalem: plan kalmaz, söz de verilmez; yeniden bağlanınca panel satırı kalkar, plan yine sitenin", async () => {
    saat("09:00");
    tamam(await planla("tuzla", "10:00", { M: 95 }, KEK));
    const item = await kalemi(ids.kek);
    await db.delete(s.saleItemBranches).where(and(eq(s.saleItemBranches.saleItemId, item), eq(s.saleItemBranches.branchId, "tuzla")));
    assert.equal((await sale.sitePlansKeptOnUnlink(db, [ids.kek])).size, 0);
    assert.equal((await link.unlinkProduct(me, ids.kek)).plansKept, null);
    assert.deepEqual(await tuzlaSatirlari(), []);
    await bagla(ids.kek, KEK, "M");
    await cek();
    await link.unlinkProduct(me, ids.kek);
    assert.equal((await tuzlaSatirlari()).length, 1);
    await bagla(ids.kek, KEK, "M");
    await cek();
    assert.deepEqual(await tuzlaSatirlari(), [], "panelin satırı kalktı");
    saat("10:01");
    assert.deepEqual(satilan(await sor("tuzla"), KEK), [95, 0], "plan sitenin satırıyla uygulanır");
  });
});
