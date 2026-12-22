// Şube fiyatı (LM-5) gerçek Postgres'te ve sitenin sahte ucuyla (laffogato.net'e gidilmez; saf kısım
// tests/sube-fiyat.test.ts):
// - AsilPOS gün sonunun `lines[].listPrices`'ı pos_daily_sales.list_prices'a yazılır (eski AsilPOS: null)
// - menü çekmesi sitenin `branchPrices`'ını integration_state'e, `writes.branchPrice` duyurusunu duruma yazar
// - şube fiyatı yazımı yalnız duyuru varken: tek kalem (M ve L tek gövdede), 409 stale (kopya sitenin satırlarıyla
//   yenilenir), aynı yazımın yeniden gönderimi, anı gelmemiş satırın iptali, toplu yazım (kalem başına tek istek);
//   ürünün panel fiyatı ve satış fiyatı geçmişi değişmez
// - Eski fiyattan satılanlar: değişikliğin durumu ve eski fiyattan satış gün sonunun liste fiyatlarından
// - sabitleme: Tuzla'nın panele gelmemiş zamanlı fiyatı olan kalem yazılmaz; sabitlemeler tek kayıtta birikir; zaman
//   aşımındaki yazım kayda girer (geri alma önce eşitler); listeden düşen kalem kaydı açık tutmaz; geri alma tam
//
// SUBE_FIYAT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Test kendi geçici veritabanını açar,
// migration'ları uygular, sonunda siler.
// Çalıştırma: SUBE_FIYAT_TEST_DATABASE_URL=postgres://ci:ci@localhost:5433/test npx tsx --test tests/sube-fiyat-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import { parsePosDay } from "../src/lib/asilpos/day";
import type { SiteBranchPrice, SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";

import { ASILPOS_SUBE, seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.SUBE_FIYAT_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sube_fiyat_${process.pid}`;
const SECRET = "sube-fiyat-test-anahtari-gercek-degil-0123456789";
const SITE = "http://site.test";
const GOLDEN = () => readFileSync(join(process.cwd(), "tests/fixtures/asilpos-gun.golden.json"), "utf8");

describe("Şube fiyatı: veritabanında, sahte siteyle", { skip: !SERVER_URL && "SUBE_FIYAT_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let sync: typeof import("../src/server/site-menu/sync");
  let actions: typeof import("../src/server/actions/prices");
  let data: typeof import("../src/server/data/branch-prices");
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Ali", role: "admin" as const };
  const ids = { latteM: 0, latteL: 0 };

  const item = (id: string, name: string, o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
    id,
    name,
    categoryKey: "sicak",
    categoryLabel: "Sıcak kahveler",
    priceMinor: 19_500,
    priceMinorL: 21_000,
    isActive: true,
    sortOrder: 1,
    updatedAt: "2026-10-01T10:00:00.000Z",
    // Kalemi satan şubeler (siteSellsAt): sabitleme yalnız şubede satılan kalemi yazar
    branches: ["tuzla", "marina"],
    ...o,
  });
  const items = [item("mnu-0007", "Latte"), item("mnu-0058", "San Sebastian", { priceMinor: 29_000, priceMinorL: 0 }), item("mnu-0081", "Extra Shot", { priceMinor: 5_000, priceMinorL: 0 })];
  // Sitenin şube satırları (bellekte); anahtar kalem + şube + an
  let rows: SiteBranchPrice[] = [];
  let announce = true;
  // Site Tuzla'ya zamanlı satır kabul ediyor (`writes.homeBranchPrice`)
  let homeTimed = false;
  // Bu kalemin yazımı sitede yapılır ama yanıt gelmez (zaman aşımı)
  let timeoutFor: string | null = null;
  const posts: Record<string, unknown>[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const rowsOf = (id: string, branch: string) => rows.filter((r) => r.id === id && r.branch === branch);

  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (!verifySignature(SECRET, { method, url, body, timestamp: headers[TIMESTAMP_HEADER] ?? null, signature: headers[SIGNATURE_HEADER] ?? null })) return json(401, { error: "unauthorized" });
    if (url.pathname !== "/api/panel/menu") return json(404, { error: "not_found" });
    if (method === "GET") {
      return json(200, {
        version: 1,
        now: new Date().toISOString(),
        branch: "tuzla",
        items,
        writes: announce ? { expect: true, branch: true, branchPrice: true, ...(homeTimed ? { homeBranchPrice: true } : {}) } : { expect: true, branch: true },
        ...(announce ? { branchPrices: rows } : {}),
      });
    }
    const taban = JSON.parse(body) as { id: string; priceMinor?: number; priceMinorL?: number; branchPrice?: unknown };
    if (!taban.branchPrice) {
      // Tuzla'nın "Hemen"i: düz taban yazımı
      posts.push(taban);
      const k = items.find((i) => i.id === taban.id)!;
      Object.assign(k, { ...(taban.priceMinor !== undefined ? { priceMinor: taban.priceMinor } : {}), ...(taban.priceMinorL !== undefined ? { priceMinorL: taban.priceMinorL } : {}), updatedAt: new Date().toISOString() });
      return json(200, { item: k });
    }
    const req = JSON.parse(body) as { id: string; branch: string; branchPrice: { priceMinor?: number | null; priceMinorL?: number; effectiveFrom: string; cancel?: boolean } };
    posts.push(req);
    const it = items.find((i) => i.id === req.id)!;
    const bp = req.branchPrice;
    const from = new Date(bp.effectiveFrom).toISOString();
    const answer = (status: number, extra: object = {}) => json(status, { ...extra, item: { ...it, basePriceMinor: it.priceMinor, basePriceMinorL: it.priceMinorL, priceFrom: null }, branchPrices: rowsOf(req.id, req.branch) });
    const held = rows.find((r) => r.id === req.id && r.branch === req.branch && r.effectiveFrom === from);
    if (bp.cancel) {
      if (!held || Date.parse(from) <= Date.now()) return answer(409, { error: "stale" });
      rows = rows.filter((r) => r !== held);
      return answer(200);
    }
    if (held) return held.priceMinor === bp.priceMinor && held.priceMinorL === bp.priceMinorL ? answer(200) : answer(409, { error: "stale" });
    rows.push({ id: req.id, branch: req.branch, priceMinor: bp.priceMinor ?? null, priceMinorL: bp.priceMinorL ?? 0, effectiveFrom: from, createdAt: new Date().toISOString() });
    if (req.id === timeoutFor) throw Object.assign(new Error("yanıt gelmedi"), { name: "TimeoutError" });
    return answer(200);
  }

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "sube-fiyati-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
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
    await seedBranches(db);
    const [a] = await db.insert(s.users).values({ email: "ali@laffogato.net", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me });
    sync = await import("../src/server/site-menu/sync");
    actions = await import("../src/server/actions/prices");
    data = await import("../src/server/data/branch-prices");
    const [c] = await db.insert(s.categories).values({ name: "Sıcak kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    const made = await db
      .insert(s.products)
      .values([
        { categoryId: c.id, name: "Latte", size: "M", price: 195, sortOrder: 1, siteMenuId: "mnu-0007", siteMenuSlot: "M" },
        { categoryId: c.id, name: "Latte", size: "L", price: 210, sortOrder: 2, siteMenuId: "mnu-0007", siteMenuSlot: "L" },
      ])
      .returning({ id: s.products.id });
    [ids.latteM, ids.latteL] = made.map((m) => m.id);
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const inDays = (d: number, hour = 5) => {
    const t = new Date(Date.now() + d * 86_400_000);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
    return `${day}T${String(hour).padStart(2, "0")}:00:00+03:00`;
  };
  const stored = async () => (await sync.readBranchPrices()).rows;
  const panelPrices = async () => (await db.select({ id: s.products.id, price: s.products.price }).from(s.products)).map((p) => p.price).sort();

  test("gün sonu: listPrices pos_daily_sales.list_prices'a yazılır; hizmet satırında null", async () => {
    const { storePosDay } = await import("../src/server/asilpos/ingest");
    const parsed = parsePosDay(GOLDEN(), new Date("2026-10-28T12:00:00+03:00"));
    assert.ok(parsed.ok);
    const r = await storePosDay(db, parsed.data, new Date("2026-10-28T12:00:00+03:00"), "marina");
    assert.ok(r.ok);
    const lines = await db
      .select({ posName: s.posDailySales.posName, listPrices: s.posDailySales.listPrices })
      .from(s.posDailySales)
      .where(and(eq(s.posDailySales.date, "2026-10-26"), eq(s.posDailySales.branchId, ASILPOS_SUBE)));
    const by = new Map(lines.map((l) => [l.posName, l.listPrices]));
    assert.deepEqual(by.get("LATTE MEDIUM"), [{ price: 195, qty: 3 }]);
    assert.deepEqual(by.get("ALTERNATIF SÜT"), [{ price: 0, qty: 1 }, { price: 25, qty: 2 }]);
    assert.equal(by.get("KARAOKE ODASI"), null);
  });

  test("eski site: duyuru yokken şube fiyatı yazılmaz, siteye gidilmez", async () => {
    announce = false;
    const r = await sync.syncSiteMenu("manual");
    assert.equal(r.status, "ok");
    assert.equal((await sync.readMenuSyncState()).writesBranchPrice, false);
    assert.equal(await data.loadBranchBulk(), null, "Toplu değiştir'de Şube seçimi yok");
    const w = await actions.setBranchPrice({ branch: "marina", siteMenuId: "mnu-0007", effectiveFrom: inDays(1), M: 205 });
    assert.equal(w.ok, false);
    assert.match(w.ok ? "" : w.error, /henüz kabul etmiyor/);
    assert.equal(posts.length, 0);
  });

  test("çekme: branchPrices ve writes.branchPrice saklanır", async () => {
    announce = true;
    rows = [{ id: "mnu-0058", branch: "marina", priceMinor: 30_000, priceMinorL: 0, effectiveFrom: "2026-10-20T02:00:00.000Z", createdAt: "2026-10-19T10:00:00.000Z" }];
    const r = await sync.syncSiteMenu("manual");
    assert.ok(r.status === "ok" || r.status === "fresh", r.status);
    assert.equal((await sync.readMenuSyncState()).writesBranchPrice, true);
    assert.deepEqual(await stored(), rows);
    const bulk = await data.loadBranchBulk();
    assert.deepEqual(bulk?.branches, [{ id: "marina", name: "Marina" }]);
    assert.equal(bulk?.items["mnu-0007"]?.priceMinor, 19_500);
  });

  test("tek kalem: M ve L tek gövdede; kopya sitenin yanıtıyla yenilenir; panel fiyatı ve geçmiş değişmez", async () => {
    const at = inDays(2);
    const w = await actions.setBranchPrice({ branch: "marina", siteMenuId: "mnu-0007", effectiveFrom: at, M: 205, L: 225 });
    assert.ok(w.ok, w.ok ? "" : w.error);
    assert.deepEqual(posts.at(-1), { id: "mnu-0007", branch: "marina", actor: "Ali", branchPrice: { priceMinor: 20_500, priceMinorL: 22_500, effectiveFrom: at } });
    assert.deepEqual(
      (await stored()).filter((r) => r.id === "mnu-0007").map((r) => [r.priceMinor, r.priceMinorL, r.effectiveFrom]),
      [[20_500, 22_500, new Date(at).toISOString()]],
    );
    assert.deepEqual(await panelPrices(), [195, 210]);
    assert.equal((await db.select().from(s.productPrices)).length, 0, "taban fiyatın geçmişine girmez");
    // Aynı yazımın yeniden gönderimi: site satırı yazmış, ilk yanıt yolda kalmış (panelin kopyasında yok). Site aynı
    // gövdeyle 200 verir, ikinci satır yazmaz; kopya sitenin satırlarını alır
    const at3 = inDays(3);
    rows.push({ id: "mnu-0007", branch: "marina", priceMinor: 20_700, priceMinorL: 22_500, effectiveFrom: new Date(at3).toISOString(), createdAt: new Date().toISOString() });
    const again = await actions.setBranchPrice({ branch: "marina", siteMenuId: "mnu-0007", effectiveFrom: at3, M: 207 });
    assert.ok(again.ok, again.ok ? "" : again.error);
    assert.deepEqual((posts.at(-1) as { branchPrice: unknown }).branchPrice, { priceMinor: 20_700, priceMinorL: 22_500, effectiveFrom: at3 }, "değişmeyen L şubenin kendi L'siyle");
    assert.equal(rows.filter((r) => r.effectiveFrom === new Date(at3).toISOString()).length, 1);
    assert.equal((await stored()).filter((r) => r.id === "mnu-0007").length, 2);
    // Şubenin o andaki fiyatı zaten buysa siteye gidilmez
    const n = posts.length;
    const same = await actions.setBranchPrice({ branch: "marina", siteMenuId: "mnu-0007", effectiveFrom: at3, M: 207 });
    assert.match(same.ok ? "" : same.error, /zaten bu/);
    assert.equal(posts.length, n);
  });

  test("409 stale: aynı anda başka fiyat; kopya sitenin satırlarıyla yenilenir", async () => {
    const at = inDays(4);
    rows.push({ id: "mnu-0007", branch: "marina", priceMinor: 21_500, priceMinorL: 0, effectiveFrom: new Date(at).toISOString(), createdAt: new Date().toISOString() });
    const w = await actions.setBranchPrice({ branch: "marina", siteMenuId: "mnu-0007", effectiveFrom: at, M: 199 });
    assert.equal(w.ok, false);
    assert.match(w.ok ? "" : w.error, /aynı anda başka bir fiyatı var/);
    assert.ok((await stored()).some((r) => r.id === "mnu-0007" && r.priceMinor === 21_500), "sitenin satırı kopyada");
  });

  test("iptal: anı gelmemiş satır geri alınır; Tuzla ve seçenek reddedilir", async () => {
    const at = inDays(4);
    const c = await actions.cancelBranchPriceRow({ branch: "marina", siteMenuId: "mnu-0007", effectiveFrom: new Date(at).toISOString() });
    assert.ok(c.ok, c.ok ? "" : c.error);
    assert.deepEqual((posts.at(-1) as { branchPrice: unknown }).branchPrice, { effectiveFrom: new Date(at).toISOString(), cancel: true });
    assert.ok(!(await stored()).some((r) => r.priceMinor === 21_500));
    const home = await actions.setBranchPrice({ branch: "tuzla", siteMenuId: "mnu-0007", effectiveFrom: inDays(1), M: 205 });
    assert.equal(home.ok, false);
    const option = await actions.setBranchPrice({ branch: "marina", siteMenuId: "mnu-0081", effectiveFrom: inDays(1), M: 60 });
    assert.match(option.ok ? "" : option.error, /Seçenek/);
  });

  test("toplu: bir kalemin M ve L'si tek istek; bugünkü fiyat önizlemedekinden farklıysa yazılmaz", async () => {
    const before = posts.length;
    const at = inDays(10);
    const r = await actions.applyBranchPrices({
      branch: "marina",
      effectiveFrom: at,
      note: "+10 ₺",
      items: [
        { productId: ids.latteM, from: 207, to: 215 },
        { productId: ids.latteL, from: 225, to: 235 },
      ],
    });
    assert.ok(r.ok, r.ok ? "" : r.error);
    assert.equal(r.ok && r.data.applied.length, 2);
    assert.equal(posts.length, before + 1, "kalem başına tek istek");
    assert.deepEqual((posts.at(-1) as { branchPrice: unknown }).branchPrice, { priceMinor: 21_500, priceMinorL: 23_500, effectiveFrom: at });
    const stale = await actions.applyBranchPrices({ branch: "marina", effectiveFrom: inDays(11), note: "x", items: [{ productId: ids.latteM, from: 999, to: 1000 }] });
    assert.ok(stale.ok);
    assert.match(stale.ok ? stale.data.failed[0].reason : "", /değişti/);
    assert.deepEqual(await panelPrices(), [195, 210]);
  });

  test("sabitleme: tabanı izleyen kalem bugünkü fiyatıyla siteye yazılır (fiyat değişmez); görülen farklıysa gidilmez; geri alma tabana bağlar", async () => {
    const latteNow = async () => (await data.loadBranchPrices("marina")).items.find((i) => i.id === "mnu-0007")!.current;
    assert.deepEqual(await latteNow(), { M: 195, L: 210, from: null }, "Latte Marina'da tabanı izliyor");
    const n = posts.length;
    const stale = await actions.pinBranch({ branch: "marina", site: [{ id: "mnu-0007", M: 200, L: 210 }], panel: [] });
    assert.ok(stale.ok, stale.ok ? "" : stale.error);
    assert.match(stale.ok ? stale.data.failed[0].reason : "", /değişti/);
    assert.equal(posts.length, n, "görülen fiyat farklı: siteye gidilmez");
    // San Sebastian'ın kendi fiyatı var: atlanır, gidilmez
    const r = await actions.pinBranch({ branch: "marina", site: [{ id: "mnu-0007", M: 195, L: 210 }, { id: "mnu-0058", M: 300, L: 0 }], panel: [] });
    assert.ok(r.ok, r.ok ? "" : r.error);
    assert.deepEqual(r.ok && [r.data.applied.length, r.data.skipped.length, r.data.failed.length], [1, 1, 0]);
    assert.equal(posts.length, n + 1, "yalnız Latte siteye gitti");
    const pinAt = r.ok ? r.data.at : "";
    assert.deepEqual(posts.at(-1), { id: "mnu-0007", branch: "marina", actor: "Ali (Sabitleme)", branchPrice: { priceMinor: 19_500, priceMinorL: 21_000, effectiveFrom: pinAt } });
    assert.deepEqual(await latteNow(), { M: 195, L: 210, from: pinAt }, "fiyat değişmedi, artık şubenin kendi satırı");
    assert.deepEqual(await panelPrices(), [195, 210]);
    // Geri alma: tabana dönüş satırı; planlı satırlar kalır
    await new Promise((res) => setTimeout(res, 1100));
    const u = await actions.undoBranchPin({ branch: "marina" });
    assert.ok(u.ok, u.ok ? "" : u.error);
    assert.deepEqual(u.ok && [u.data.applied.length, u.data.failed.length], [1, 0]);
    const back = posts.at(-1) as { actor: string; branchPrice: { priceMinor: number | null; priceMinorL: number } };
    assert.deepEqual([back.actor, back.branchPrice.priceMinor, back.branchPrice.priceMinorL], ["Ali (Sabitleme geri alındı)", null, 0]);
    assert.deepEqual(await latteNow(), { M: 195, L: 210, from: null }, "yeniden tabanı izliyor");
    assert.equal((await stored()).filter((r) => r.id === "mnu-0007" && Date.parse(r.effectiveFrom) > Date.now()).length, 3, "planlı satırlar yerinde");
    const twice = await actions.undoBranchPin({ branch: "marina" });
    assert.equal(twice.ok, false);
  });

  test("Eski fiyattan satılanlar: durum ve eski fiyattan satış gün sonunun liste fiyatından", async () => {
    // 26 Eki 05:00'ten Marina latte M 205: o günün gün sonunda 3 latte 195'ten
    rows.push({ id: "mnu-0007", branch: "marina", priceMinor: 20_500, priceMinorL: 0, effectiveFrom: "2026-10-26T02:00:00.000Z", createdAt: "2026-10-25T10:00:00.000Z" });
    await sync.syncSiteMenu("manual");
    const report = await data.loadOldPriceReport("marina", new Date("2026-10-28T12:00:00+03:00"));
    const change = report.changes.find((c) => c.siteMenuId === "mnu-0007" && c.effectiveFrom === "2026-10-26T02:00:00.000Z" && c.slot === "M");
    assert.deepEqual(change?.status, { kind: "uygulanmadi", day: "2026-10-26" });
    assert.deepEqual(
      report.sales.filter((x) => x.siteMenuId === "mnu-0007"),
      [{ date: "2026-10-26", siteMenuId: "mnu-0007", slot: "M", price: 195, qty: 3, expected: 205, loss: 30 }],
    );
    // San Sebastian 20 Eki'den 300; 26 Eki'de 290'dan: eski fiyat
    assert.ok(report.sales.some((x) => x.siteMenuId === "mnu-0058" && x.price === 290 && x.expected === 300));
    assert.equal(report.hasListPrices, true);
  });
  test("sabitleme: Tuzla'nın panele gelmemiş zamanlı fiyatı beklenir; sabitlemeler birikir, zaman aşımı kayda girer, geri alma hepsini tam döndürür", async () => {
    // Önceki testin geri alma satırıyla aynı saniyeye düşmesin
    await new Promise((res) => setTimeout(res, 1100));
    const hourAgo = new Date(Math.floor(Date.now() / 1000) * 1000 - 3_600_000).toISOString();
    items.push(
      item("mnu-0090", "Mocha", { priceMinor: 20_000, priceMinorL: 0 }),
      item("mnu-0091", "Cortado", { priceMinor: 17_000, priceMinorL: 0 }),
      item("mnu-0092", "Gidecek", { priceMinor: 9_000, priceMinorL: 0 }),
    );
    // Tuzla'nın Mocha satırı bir saat önce yürürlüğe girdi (220); site tabana işlediğini henüz bildirmedi
    rows.push({ id: "mnu-0090", branch: "tuzla", priceMinor: 22_000, priceMinorL: 0, effectiveFrom: hourAgo, createdAt: hourAgo });
    await sync.syncSiteMenu("manual");
    const marina = async () => new Map((await data.loadBranchPrices("marina")).items.map((i) => [i.id, i]));
    let m = await marina();
    assert.equal(m.get("mnu-0090")?.homeAhead, true, "Mocha eşitlemeyi bekler");
    assert.deepEqual(m.get("mnu-0090")?.current, { M: 200, L: 0, from: null }, "panelin kopyası eski tabanı gösterir");
    assert.equal(m.get("mnu-0007")?.homeAhead, false);
    const n = posts.length;
    const first = await actions.pinBranch({
      branch: "marina",
      site: [
        { id: "mnu-0007", M: 195, L: 210 },
        { id: "mnu-0090", M: 200, L: 0 },
        { id: "mnu-0092", M: 90, L: 0 },
      ],
      panel: [],
    });
    assert.ok(first.ok, first.ok ? "" : first.error);
    assert.deepEqual(first.ok && first.data.applied.map((a) => a.name).sort(), ["Gidecek", "Latte"], JSON.stringify(first));
    assert.deepEqual(first.ok && first.data.failed.map((f) => f.name), ["Mocha"]);
    assert.match(first.ok ? first.data.failed[0].reason : "", /siteyle eşitlenince/);
    assert.equal(posts.length, n + 2, "Mocha'ya eski taban yazılmadı (siteye gidilmedi)");
    assert.equal(
      rows.some((r) => r.id === "mnu-0090" && r.branch === "marina"),
      false,
    );
    const at1 = first.ok ? first.data.at : "";

    // Site satırı tabana işler, panel eşitlenir: Mocha artık 220'den sabitlenir. Cortado'nun yazımı zaman aşımına uğrar
    items[items.findIndex((i) => i.id === "mnu-0090")] = item("mnu-0090", "Mocha", { priceMinor: 22_000, priceMinorL: 0 });
    rows = rows.map((r) => (r.id === "mnu-0090" && r.branch === "tuzla" ? { ...r, appliedAt: hourAgo } : r));
    await sync.syncSiteMenu("manual");
    m = await marina();
    assert.equal(m.get("mnu-0090")?.homeAhead, false);
    assert.deepEqual(m.get("mnu-0090")?.current, { M: 220, L: 0, from: null });
    await new Promise((res) => setTimeout(res, 1100));
    timeoutFor = "mnu-0091";
    const second = await actions.pinBranch({
      branch: "marina",
      site: [
        { id: "mnu-0090", M: 220, L: 0 },
        { id: "mnu-0091", M: 170, L: 0 },
      ],
      panel: [],
    });
    timeoutFor = null;
    assert.ok(second.ok, second.ok ? "" : second.error);
    assert.deepEqual(second.ok && second.data.applied.map((a) => a.name), ["Mocha"]);
    assert.deepEqual(second.ok && second.data.failed.map((f) => f.name), ["Cortado"]);
    const at2 = second.ok ? second.data.at : "";
    assert.equal(
      rows.some((r) => r.id === "mnu-0091" && r.branch === "marina" && r.effectiveFrom === at2),
      true,
      "Cortado sitede yazıldı (yanıt gelmedi)",
    );
    // Kayıt birikti: ilk sabitlemenin kalemleri korunur, Cortado belirsiz olarak girer
    const { loadPinRecord } = await import("../src/server/prices/pin");
    const record = await loadPinRecord("marina");
    assert.deepEqual(
      record && [...record.site].sort((a, b) => a.id.localeCompare(b.id)),
      [
        { id: "mnu-0007", ats: [at1] },
        { id: "mnu-0090", ats: [at2] },
        { id: "mnu-0091", ats: [at2], unsure: true },
        { id: "mnu-0092", ats: [at1] },
      ],
    );
    assert.equal(record?.at, at2);

    // Gidecek sitenin listesinden düşer: geri alma onu yazamaz ama kaydı açık tutmaz
    items.splice(
      items.findIndex((i) => i.id === "mnu-0092"),
      1,
    );
    await sync.syncSiteMenu("manual");
    // Panelin kopyası Cortado'nun satırını henüz bilmiyor; geri alma önce eşitler
    rows.push({ id: "mnu-0091", branch: "tuzla", priceMinor: 18_000, priceMinorL: 0, effectiveFrom: new Date(Date.parse(at2) + 1).toISOString(), createdAt: at2, appliedAt: at2 });
    items[items.findIndex((i) => i.id === "mnu-0091")] = item("mnu-0091", "Cortado", { priceMinor: 18_000, priceMinorL: 0 });
    await new Promise((res) => setTimeout(res, 1100));
    const undo = await actions.undoBranchPin({ branch: "marina" });
    assert.ok(undo.ok, undo.ok ? "" : undo.error);
    assert.deepEqual(undo.ok && undo.data.applied.map((a) => a.name).sort(), ["Cortado", "Latte", "Mocha"]);
    assert.deepEqual(undo.ok && undo.data.failed.map((f) => f.name), ["mnu-0092"]);
    assert.equal(await loadPinRecord("marina").then((r) => Boolean(r?.undoneAt)), true, "kayıt kapandı (düşen kalem yeniden denenmez)");
    // Hepsi yeniden Tuzla'yı izler: Tuzla'nın fiyatı sonradan değişince Marina da değişir
    m = await marina();
    assert.deepEqual(m.get("mnu-0007")?.current, { M: 195, L: 210, from: null });
    assert.deepEqual(m.get("mnu-0090")?.current, { M: 220, L: 0, from: null });
    assert.deepEqual(m.get("mnu-0091")?.current, { M: 180, L: 0, from: null }, "zaman aşımındaki sabitleme de geri alındı");
    const second2 = await actions.undoBranchPin({ branch: "marina" });
    assert.equal(second2.ok, false, "ikinci kez geri alınmaz");
  });

  test("şubelerle sınırlı yönetici: Tuzla'nın fiyatını, tabanı izleyen şubelerin hepsi onunsa yazar ve iptal eder; değilse hiçbir şey yazılmaz, şubenin adı geçmez", async () => {
    const { kisiDeposu } = await import("../src/server/auth/istek-tutucusu");
    const { KAPSAM_METINLERI } = await import("../src/lib/yonetici-kapsami");
    const { GENEL } = KAPSAM_METINLERI.tr;
    const id = "mnu-0100";
    items.push(item(id, "Filtre", { priceMinor: 10_000, priceMinorL: 0 }));
    const [c] = await db.select({ id: s.categories.id }).from(s.categories).limit(1);
    await db.insert(s.products).values({ categoryId: c.id, name: "Filtre", size: "M", price: 100, sortOrder: 9, siteMenuId: id, siteMenuSlot: "M" });
    const asil = { ...me };
    const olarak = async <T,>(subeler: string[], fn: () => Promise<T>): Promise<T> => {
      const kisi = Object.assign(me, { subeKapsami: subeler, anaIsletme: false });
      try {
        return await kisiDeposu.run({ kisi, okundu: true } as never, fn);
      } finally {
        for (const k of ["subeKapsami", "anaIsletme"]) delete (me as Record<string, unknown>)[k];
        Object.assign(me, asil);
      }
    };
    const yaz = (M: number, o: object = {}) => actions.setBranchPrice({ branch: "tuzla", siteMenuId: id, effectiveFrom: new Date().toISOString(), immediate: true, M, ...o });
    const fiyat = async () => (await db.select({ p: s.products.price }).from(s.products).where(eq(s.products.siteMenuId, id)))[0].p;
    const kalem = async () => {
      const r = await data.loadBranchPrices("tuzla");
      return { kilitli: r.items.find((i) => i.id === id)?.kilitli === true, metin: JSON.stringify(r) };
    };
    homeTimed = true;
    try {
      const at = new Date(inDays(6)).toISOString();
      rows.push({ id, branch: "tuzla", priceMinor: 13_000, priceMinorL: 0, effectiveFrom: at, createdAt: new Date().toISOString() });
      await new Promise((res) => setTimeout(res, 1100));
      await sync.syncSiteMenu("manual");
      const iptal = () => actions.cancelBranchPriceRow({ branch: "tuzla", siteMenuId: id, effectiveFrom: at });

      // Marina tabanı izliyor, onun değil
      const once = posts.length;
      for (const r of [await olarak(["tuzla"], () => yaz(110)), await olarak(["tuzla"], () => yaz(110, { followersOk: true })), await olarak(["tuzla"], () => yaz(110, { immediate: false, effectiveFrom: inDays(3), followersOk: true })), await olarak(["tuzla"], iptal)])
        assert.deepEqual(r, { ok: false, error: GENEL });
      assert.equal(posts.length, once, "siteye gidilmez");
      assert.equal(await fiyat(), 100);
      const dar = await olarak(["tuzla"], kalem);
      assert.equal(dar.kilitli, true);
      assert.doesNotMatch(dar.metin, /marina/i);

      // İki şube de onun (online kanal değil): bugünkü onayla yazar, iptal eder
      const iki = ["tuzla", "marina"];
      assert.equal((await olarak(iki, kalem)).kilitli, false);
      const onaysiz = await olarak(iki, () => yaz(110));
      assert.match(onaysiz.ok ? "" : onaysiz.error, /Marina/);
      const r = await olarak(iki, () => yaz(110, { followersOk: true }));
      assert.ok(r.ok, r.ok ? "" : r.error);
      assert.equal(await fiyat(), 110);
      const i2 = await olarak(iki, iptal);
      assert.ok(i2.ok, i2.ok ? "" : i2.error);

      // Marina'nın kendi fiyatı varken Tuzla'nınki yalnız Tuzla'yı değiştirir
      const m = await olarak(iki, () => actions.setBranchPrice({ branch: "marina", siteMenuId: id, effectiveFrom: new Date().toISOString(), immediate: true, M: 115 }));
      assert.ok(m.ok, m.ok ? "" : m.error);
      assert.equal((await olarak(["tuzla"], kalem)).kilitli, false);
      const t2 = await olarak(["tuzla"], () => yaz(120));
      assert.ok(t2.ok, t2.ok ? "" : t2.error);
      assert.equal(await fiyat(), 120);
      // Öbür şubenin fiyatı ona kapalı
      assert.deepEqual(await olarak(["tuzla"], () => actions.setBranchPrice({ branch: "marina", siteMenuId: id, effectiveFrom: inDays(1), M: 99 })), { ok: false, error: KAPSAM_METINLERI.tr.YAZIM });
    } finally {
      homeTimed = false;
    }
  });
});
