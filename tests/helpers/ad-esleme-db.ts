// Ad eşlemesi testlerinin veritabanı kurulumu (tests/ad-esleme-db.test.ts: Tuzla ve Marina'nın bugünkü davranışı;
// tests/ad-esleme-yabanci-db.test.ts: P7, yabancı para birimli şube). Plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md
// §5.1 P7; docs/SUBE.md › Ad eşlemesi ve yabancı şube.
//
// Geçici veritabanı, migration'lar, şube kütüğü (Tuzla ModPOS, Marina AsilPOS, online kanal), yönetici (oturum taklit),
// sitenin sahte menü ucu (laffogato.net'e hiç gidilmez). İsteğe bağlı Kenya şubesi (Nairobi, KES): açılış kapısı eylemi
// reddettiği için satır doğrudan yazılır (tests/para-kapsami-db.test.ts gibi).

import { createRequire } from "node:module";
import { mock } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { parsePosDay } from "../../src/lib/asilpos/day";
import { posMatchKey } from "../../src/lib/calc/pos-paste";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../../src/lib/karaoke/signature";
import type { SiteMenuItem } from "../../src/lib/site-menu/schema";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

import { seedBranches } from "./subeler";

/** Testin "şimdi"si: 10 Aralık 2026 öğlen */
export const SIMDI = "2026-12-10T12:00:00+03:00";
/** Marina'nın (ve Nairobi'nin) AsilPOS geçiş günü */
export const GECIS = "2026-11-01";
const SECRET = "ad-esleme-test-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";

/** Kenya şubesi (ülke KE, para birimi KES, etkin fiziksel, kasası AsilPOS) */
export const NAIROBI = {
  id: "nairobi",
  name: "Nairobi",
  kind: "fiziksel" as const,
  posSource: "asilpos" as const,
  active: true,
  sortOrder: 4,
  country: "KE",
  currency: "KES",
  businessType: "perakende" as const,
  locale: "en" as const,
  features: [] as string[],
};

const siteItem = (id: string, name: string, o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
  id,
  name,
  categoryKey: "sicak",
  categoryLabel: "Sıcak",
  priceMinor: 15_000,
  priceMinorL: 0,
  isActive: true,
  sortOrder: 1,
  updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
  ...o,
});

export interface AdEslemeOrtami {
  db: DB;
  me: { id: number; name: string; email: string; role: "admin"; branchId: null };
  sales: typeof import("../../src/server/actions/sales");
  kasadaVar: typeof import("../../src/server/actions/kasada-var");
  ingest: typeof import("../../src/server/asilpos/ingest");
  ikram: typeof import("../../src/server/data/asilpos-ikram");
  stokDefteri: typeof import("../../src/server/data/stok-defteri");
  dataset: typeof import("../../src/server/data/dataset");
  yerelKayit: typeof import("../../src/server/asilpos/yerel-urunler-kayit");
  saleItems: typeof import("../../src/server/menu/sale-items");
  withBranchScope: typeof import("../../src/server/branch-scope").withBranchScope;
  /** Her testin başı: satış, eşleştirme, ürün ve menü tabloları boşalır; temel ürünler ve ad hafızası yeniden yazılır */
  sifirla: () => Promise<Temel>;
  kapat: () => Promise<void>;
}

/** Her testin ürünleri: reçeteli Espresso (Tek), Latte M (sitenin mnu-0700 M'sine bağlı), Ihlamur (Tek); "ESPRESSO" hafızada */
export interface Temel {
  cat: number;
  sut: number;
  espresso: number;
  latte: number;
  ihlamur: number;
}

/** Sitenin sahte menüsü: Latte (mnu-0700, M/L), Hindi Sandviç (mnu-0500, tek fiyat) */
const SITE_MENU = new Map<string, SiteMenuItem>(
  [siteItem("mnu-0700", "Latte", { priceMinor: 18_500, priceMinorL: 20_500 }), siteItem("mnu-0500", "Hindi Sandviç", { priceMinor: 35_000, categoryKey: "sandvic", categoryLabel: "Sandviçler" })].map((i) => [i.id, i]),
);

export async function kurAdEsleme(serverUrl: string, dbName: string, opts: { kenya: boolean }): Promise<AdEslemeOrtami> {
  const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${dbName}`);
  const url = new URL(serverUrl);
  url.pathname = `/${dbName}`;
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    AUTH_SECRET: "ad-esleme-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
    KARAOKE_SYNC_SECRET: SECRET,
    LAFFOGATO_URL: SITE,
  });
  const realFetch = globalThis.fetch;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (u.origin !== SITE) throw new Error(`ad eşlemesi testi: dış istek yok (${u.href})`);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const ok = verifySignature(SECRET, { method: init?.method ?? "GET", url: u, body: "", timestamp: headers[TIMESTAMP_HEADER] ?? null, signature: headers[SIGNATURE_HEADER] ?? null });
    if (!ok) return json(401, { error: "unauthorized" });
    if (u.pathname !== "/api/panel/menu" || (init?.method ?? "GET") !== "GET") return json(404, { error: "not_found" });
    return json(200, { version: 1, now: new Date().toISOString(), items: [...SITE_MENU.values()] });
  }) as typeof fetch;

  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {}, updateTag: () => {} });
  const db = (await import("../../src/server/db")).getDb();
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedBranches(db);
  if (opts.kenya) await db.insert(s.branches).values(NAIROBI);
  const me = { id: 0, name: "Ali Yönetici", email: "ali@ornek.test", role: "admin" as const, branchId: null };
  const [u] = await db.insert(s.users).values({ email: me.email, name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
  me.id = u.id;
  stub(require.resolve("../../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me, getCurrentUser: async () => me });

  const [sales, kasadaVar, ingest, ikram, stokDefteri, dataset, yerelKayit, saleItems, branchScope] = await Promise.all([
    import("../../src/server/actions/sales"),
    import("../../src/server/actions/kasada-var"),
    import("../../src/server/asilpos/ingest"),
    import("../../src/server/data/asilpos-ikram"),
    import("../../src/server/data/stok-defteri"),
    import("../../src/server/data/dataset"),
    import("../../src/server/asilpos/yerel-urunler-kayit"),
    import("../../src/server/menu/sale-items"),
    import("../../src/server/branch-scope"),
  ]);

  const sifirla = async (): Promise<Temel> => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(SIMDI) });
    await db.execute(
      sql`TRUNCATE pos_daily_sales, pos_day_reports, pos_day_revisions, sales_lines, pos_mappings, activity_log, months, recipe_items, product_prices, sale_item_branches, products, sale_items, categories, ingredients, integration_state RESTART IDENTITY CASCADE`,
    );
    await db.delete(s.settings).where(eq(s.settings.key, "asilposGecisGunu"));
    await db.insert(s.settings).values({ key: "asilposGecisGunu", value: GECIS });
    const [c] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    const [sut] = await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "gr", packagePrice: 100, packageSize: 1000, vatRate: 0.01 }).returning({ id: s.ingredients.id });
    const [espresso] = await db.insert(s.products).values({ categoryId: c.id, name: "Espresso", size: "Tek", price: 100, sortOrder: 1 }).returning({ id: s.products.id });
    const [latte] = await db.insert(s.products).values({ categoryId: c.id, name: "Latte", size: "M", price: 185, sortOrder: 2, siteMenuId: "mnu-0700", siteMenuSlot: "M" }).returning({ id: s.products.id });
    const [ihlamur] = await db.insert(s.products).values({ categoryId: c.id, name: "Ihlamur", size: "Tek", price: 80, sortOrder: 3 }).returning({ id: s.products.id });
    await db.insert(s.recipeItems).values([
      { productId: espresso.id, ingredientId: sut.id, qty: 30 },
      { productId: latte.id, ingredientId: sut.id, qty: 200 },
    ]);
    await db.insert(s.posMappings).values({ posName: posMatchKey("ESPRESSO"), productId: espresso.id, isService: false });
    return { cat: c.id, sut: sut.id, espresso: espresso.id, latte: latte.id, ihlamur: ihlamur.id };
  };

  return {
    db,
    me,
    sales,
    kasadaVar,
    ingest,
    ikram,
    stokDefteri,
    dataset,
    yerelKayit,
    saleItems,
    withBranchScope: branchScope.withBranchScope,
    sifirla,
    kapat: async () => {
      mock.timers.reset();
      globalThis.fetch = realFetch;
      await db.$client.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await admin.end();
    },
  };
}

// ---------------------------------------------------------------- Satır yazıcıları

export interface GunSatiri {
  posName: string;
  productId?: number | null;
  qty?: number;
  revenue?: number;
  siteMenuId?: string | null;
  slot?: "M" | "L" | null;
  isService?: boolean;
}

/** Bir şubenin AsilPOS günü doğrudan (gün sonu özeti ve ürün satırları; ürün bağı verildiği gibi) */
export async function gunYaz(db: DB, branchId: string, date: string, lines: GunSatiri[], ikram: { posName: string; siteMenuId?: string | null; slot?: "M" | "L" | null; qty: number; menuValue: number; reason: string }[] = []): Promise<void> {
  const z = { zNo: 1, receipts: 5, zTotal: lines.reduce((a, l) => a + (l.revenue ?? 100), 0), cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
  await db
    .insert(s.posDayReports)
    .values({ date, branchId, z, payments: [], ikram: ikram.map((i) => ({ siteMenuId: null, slot: null, ...i })), source: "asilpos" })
    .onConflictDoNothing();
  if (lines.length)
    await db.insert(s.posDailySales).values(
      lines.map((l) => ({ date, branchId, posName: l.posName, productId: l.productId ?? null, qty: l.qty ?? 1, revenue: l.revenue ?? 100, isService: l.isService ?? false, siteMenuId: l.siteMenuId ?? null, slot: l.slot ?? null })),
    );
}

/** Bir şubenin eski kasa (ModPOS) ay listesi satırları doğrudan */
export async function listeYaz(db: DB, branchId: string, month: string, rows: { posName: string; productId?: number | null; qty?: number; revenue?: number }[]) {
  await db.insert(s.months).values({ month, branchId }).onConflictDoNothing();
  return db
    .insert(s.salesLines)
    .values(rows.map((r, i) => ({ month, branchId, posName: r.posName, productId: r.productId ?? null, qty: r.qty ?? 1, revenue: r.revenue ?? 100, isService: false, sortOrder: i + 1 })))
    .returning({ id: s.salesLines.id, posName: s.salesLines.posName });
}

/** Kasanın gün sonu gövdesi (uçla aynı ayrıştırma); satırlar POS adı, isteğe bağlı site / kalem kimliği ve hizmet işaretiyle. `currency`: yabancı kasa gönderir, Türkiye'ninki göndermez */
export function gunGovdesi(date: string, lines: (GunSatiri & { saleItemId?: number | null })[], currency?: string) {
  const body = {
    version: 1,
    source: "asilpos",
    date,
    ...(currency ? { currency } : {}),
    z: { zNo: 7, receipts: 3, zTotal: 300, cash: 300, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null },
    lines: lines.map((l) => ({ posName: l.posName, siteMenuId: l.siteMenuId ?? null, slot: l.slot ?? null, qty: l.qty ?? 1, revenue: l.revenue ?? 100, isService: l.isService ?? false, ...(l.saleItemId ? { saleItemId: l.saleItemId } : {}) })),
    ikram: [],
    payments: [],
  };
  const parsed = parsePosDay(JSON.stringify(body), new Date(SIMDI));
  if (!parsed.ok) throw new Error(`gün gövdesi okunamadı: ${parsed.field}`);
  return parsed.data;
}

/** Bir adın şube ve günle satırları (ürün ve hizmet) */
export async function satirlar(db: DB, posName: string) {
  const rows = await db
    .select({ branchId: s.posDailySales.branchId, date: s.posDailySales.date, productId: s.posDailySales.productId, isService: s.posDailySales.isService })
    .from(s.posDailySales)
    .where(eq(s.posDailySales.posName, posName));
  return rows.sort((a, b) => a.branchId.localeCompare(b.branchId) || a.date.localeCompare(b.date));
}

/** Eski kasa satırının ürünü */
export async function listeSatiri(db: DB, id: number) {
  return (await db.select().from(s.salesLines).where(eq(s.salesLines.id, id)))[0];
}

/** Ad hafızasındaki kayıt */
export async function hafiza(db: DB, posName: string) {
  return (await db.select().from(s.posMappings).where(eq(s.posMappings.posName, posMatchKey(posName))))[0];
}

// ---------------------------------------------------------------- Sorgu yakalayıcı

/**
 * `fn` süresince veritabanına giden sorgular: işlem dışındakiler (`$client.unsafe`; drizzle'ın sarmalayıcısı onu her sorguda
 * yeniden okur) ve işlemin içindekiler (`begin`'in gövdesine verilen istemcinin `unsafe`'i)
 */
export async function sorgulariYakala<T>(db: DB, fn: () => Promise<T>): Promise<{ out: T; sorgular: string[] }> {
  type Istemci = { unsafe: (q: string, ...rest: unknown[]) => unknown; begin: (...a: unknown[]) => unknown };
  const client = db.$client as unknown as Istemci;
  const { unsafe, begin } = client;
  const sorgular: string[] = [];
  const sar = (sql: object) =>
    new Proxy(sql, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (prop !== "unsafe" || typeof value !== "function") return value;
        return (q: string, ...rest: unknown[]) => {
          sorgular.push(q);
          return (value as (...x: unknown[]) => unknown).call(target, q, ...rest);
        };
      },
    });
  client.unsafe = (q: string, ...rest: unknown[]) => {
    sorgular.push(q);
    return unsafe.call(client, q, ...rest);
  };
  client.begin = (...a: unknown[]) => {
    const govde = a[a.length - 1] as (sql: object) => unknown;
    return begin.apply(client, [...a.slice(0, -1), (sql: object) => govde(sar(sql))]);
  };
  try {
    return { out: await fn(), sorgular };
  } finally {
    client.unsafe = unsafe;
    client.begin = begin;
  }
}

/** Şube kütüğünü okuyan sorgu sayısı */
export const kutukOkumasi = (sorgular: readonly string[]) => sorgular.filter((q) => /\bfrom "branches"/.test(q)).length;
