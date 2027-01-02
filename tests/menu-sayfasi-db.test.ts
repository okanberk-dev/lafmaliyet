// Menü sayfası (`/panel/menu`; docs/ASILPOS.md › Menü sayfası) gerçek Postgres'te ve sitenin sahte uçlarıyla:
// - liste kasaya giden listenin aynısı (menü ucunun yanıtı), kategori sırasıyla; menüde olmayan kalem ayrı;
// - fiyat Uzaktan'ın çekirdeğiyle: "Yalnız Tuzla" öbür şubenin fiyatını değiştirmez (izleyen şube önce bugünkü fiyatında
//   sabitlenir), "İki şubede de" ikisini de değiştirir; okumadan sonra değişen fiyat ezilmez;
// - kapsam dışı şube reddedilir, hiçbir şey yazılmaz; menüden kaldır / geri koy listede görünür;
// - kasa yeni listeyi alınca (menü ucunun yanıtı) "güncel", panelde bir şey değişince "gidiyor".
//
// MENU_SAYFASI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: MENU_SAYFASI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/menu-sayfasi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import { kasaListesiGuncel } from "../src/lib/menu/gecis-raporu";
import type { MenuKalemi } from "../src/lib/menu/menu-sayfasi";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.MENU_SAYFASI_TEST_DATABASE_URL;
const DB_NAME = `lm_menu_sayfasi_${process.pid}`;
const SITE = "http://site.test";
// Uydurma anahtar; gerçek değil
const SITE_KEY = "menu-sayfasi-testi-site-anahtari-0123456789abcdefgh";
const KASA_KEY = "menu-sayfasi-testi-kasa-anahtari-0123456789abcdefgh";
const SUBELER = ["tuzla", "marina"] as const;

interface SahteKalem {
  id: string;
  name: string;
  priceMinor: number;
  priceMinorL: number;
  archived: boolean;
  kapali: Set<string>;
  updatedAt: string;
}

describe("Menü sayfası: veritabanında, sahte siteyle", { skip: !SERVER_URL && "MENU_SAYFASI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let menu: typeof import("../src/server/asilpos/menu");
  let sayfa: typeof import("../src/server/menu/menu-sayfasi");
  let eylem: typeof import("../src/server/actions/menu-sayfasi");
  let urunEylem: typeof import("../src/server/actions/urun-menusu");
  let subeEylem: typeof import("../src/server/actions/sale-item-branches");
  const realFetch = globalThis.fetch;
  const me: { id: number; name: string; role: "admin"; subeKapsami: string[] | null; anaIsletme: boolean } = { id: 0, name: "Deneme Yönetici", role: "admin", subeKapsami: null, anaIsletme: true };
  const site = new Map<string, SahteKalem>();
  let satirlar: { id: string; branch: string; priceMinor: number | null; priceMinorL: number; effectiveFrom: string; createdAt: string }[] = [];
  /** `marina`: Marina'nın şube fiyatı yazımı 500 verir (yarım yazım) */
  let siteMode: "ok" | "marina500" | "araya" = "ok";
  const posts: Record<string, unknown>[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const gorunum = (i: SahteKalem, branch = "tuzla") => ({
    id: i.id,
    name: i.name,
    categoryKey: "espresso",
    categoryLabel: "Espresso bazlı",
    priceMinor: i.priceMinor,
    priceMinorL: i.priceMinorL,
    isActive: !i.archived && !i.kapali.has(branch),
    onMenu: !i.archived,
    sortOrder: 1,
    updatedAt: i.updatedAt,
    listed: !i.kapali.has(branch),
    branches: SUBELER.filter((b) => !i.kapali.has(b)),
    archived: i.archived,
  });

  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const h = (init?.headers ?? {}) as Record<string, string>;
    if (!verifySignature(SITE_KEY, { method, url, body, timestamp: h[TIMESTAMP_HEADER] ?? null, signature: h[SIGNATURE_HEADER] ?? null })) return json(401, { error: "unauthorized" });
    if (url.pathname !== "/api/panel/menu") return json(200, { ok: true });
    if (method === "GET")
      return json(200, {
        version: 1,
        now: new Date().toISOString(),
        homeBranch: "tuzla",
        items: [...site.values()].map((i) => gorunum(i)),
        categories: [{ key: "espresso", label: "Espresso bazlı" }],
        branchPrices: satirlar,
        writes: { expect: true, branchPrice: true, listed: true, archive: true },
      });
    const b = JSON.parse(body) as Record<string, unknown>;
    posts.push(b);
    const i = site.get(String(b.id));
    if (!i) return json(404, { error: "not_found" });
    const branch = String(b.branch ?? "tuzla");
    const subeninki = () => satirlar.filter((r) => r.id === i.id && r.branch === branch);
    i.updatedAt = new Date().toISOString();
    if (b.branchPrice) {
      if (siteMode === "marina500" && branch === "marina") return json(500, { error: "unavailable" });
      const bp = b.branchPrice as { priceMinor: number | null; priceMinorL: number; effectiveFrom: string };
      const effectiveFrom = new Date(bp.effectiveFrom).toISOString();
      satirlar = satirlar.filter((r) => !(r.id === i.id && r.branch === branch && r.effectiveFrom === effectiveFrom));
      satirlar.push({ id: i.id, branch, priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL, effectiveFrom, createdAt: new Date().toISOString() });
      return json(200, { item: gorunum(i, branch), branchPrices: subeninki() });
    }
    if (b.listed !== undefined) {
      if (b.listed) i.kapali.delete(branch);
      else i.kapali.add(branch);
    }
    if (b.archived !== undefined) i.archived = b.archived === true;
    if (typeof b.priceMinor === "number") i.priceMinor = b.priceMinor;
    // Tuzla'nın yazımı sürerken başka bir yönetici Marina'nın fiyatını değiştirdi (sitede ve panelin kopyasında)
    if (siteMode === "araya" && typeof b.priceMinor === "number") {
      satirlar = satirlar.map((r) => (r.id === i.id && r.branch === "marina" && r.priceMinor === 21_000 ? { ...r, priceMinor: 25_000 } : r));
      await db.execute(sql`update integration_state set value = replace(value::text, '"priceMinor": 21000', '"priceMinor": 25000')::jsonb where key = 'menu_site_branch_prices'`);
    }
    if (typeof b.priceMinorL === "number") i.priceMinorL = b.priceMinorL;
    return json(200, { item: gorunum(i, branch) });
  }

  const subeler = [
    { id: "tuzla", name: "Tuzla" },
    { id: "marina", name: "Marina" },
  ];
  const oku = (branchId: string) => sayfa.loadMenuSayfasi(branchId, subeler, new Date(), db);
  const kalem = async (branchId: string, ad: string): Promise<MenuKalemi> => {
    const k = (await oku(branchId)).kalemler.find((x) => x.ad === ad);
    assert.notEqual(k, undefined, `${branchId}: ${ad} listede`);
    return k!;
  };
  /** Kasanın menü ucunun yanıtı (kasa karma kipte sorar) */
  const kasaSorar = async (branchId: string, uygulanan = "0.0") => {
    const now = new Date();
    const url = new URL(`https://panel.test/api/panel/pos/menu?sube=${branchId}&uygulanan=${uygulanan}&kip=karma`);
    const h = signedHeaders(KASA_KEY, "GET", url, "");
    const r = await menu.servePosMenu({ secret: KASA_KEY, branchId, url, timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER], now }, { db, limiter: { hit: () => true } });
    assert.equal(r.status, 200);
    await menu.noteMenuRaporu(db, r.rapor!.branchId, r.rapor!.rapor, now);
    return r.body as { isaret: string; categories: { key: string; name: string }[]; items: { id: string; name: string; category: string; priceMinor: number; priceMinorL: number; onMenu: boolean; image: string | null }[] };
  };
  const yaz = async (branchId: string, ad: string, set: { M?: number; L?: number }, kapsam: "yalniz" | "hepsi") => {
    // "Hemen" saniyeye yazılır ve bir ana tek satır düşer: ardışık yazımlar ayrı saniyede
    await new Promise((r) => setTimeout(r, 1005 - (Date.now() % 1000)));
    const k = await kalem(branchId, ad);
    return eylem.setMenuItemPrice({ branchId, saleItemId: k.saleItemId, set, kapsam, surum: k.fiyat!.surum, digerleri: k.digerleri.map((d) => ({ branchId: d.id, surum: d.surum })) });
  };
  const fiyatlar = async (ad: string) => Object.fromEntries(await Promise.all(SUBELER.map(async (b) => [b, await kalem(b, ad).then((k) => [k.priceMinor, k.priceMinorL])])));

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "menu-sayfasi-testi-icin-en-az-otuz-iki-karakterlik-anahtar", KARAOKE_SYNC_SECRET: SITE_KEY, LAFFOGATO_URL: SITE });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET"]) delete process.env[k];
    globalThis.fetch = fakeSite as typeof fetch;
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
    const [u] = await db.insert(s.users).values({ email: "yonetici@ornek.test", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = u.id;
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me, getCurrentUser: async () => me });
    menu = await import("../src/server/asilpos/menu");
    sayfa = await import("../src/server/menu/menu-sayfasi");
    eylem = await import("../src/server/actions/menu-sayfasi");
    urunEylem = await import("../src/server/actions/urun-menusu");
    subeEylem = await import("../src/server/actions/sale-item-branches");
    const sale = await import("../src/server/menu/sale-items");
    const sync = await import("../src/server/site-menu/sync");
    const { insertProduct } = await import("../src/server/data/product-create");

    site.set("mnu-0001", { id: "mnu-0001", name: "Caffè Latte", priceMinor: 20_000, priceMinorL: 22_000, archived: false, kapali: new Set(), updatedAt: "2026-11-01T10:00:00.000Z" });
    site.set("mnu-0002", { id: "mnu-0002", name: "Yalnız Sitede", priceMinor: 15_000, priceMinorL: 0, archived: false, kapali: new Set(), updatedAt: "2026-11-01T10:00:00.000Z" });
    const [sicak, tatli] = await db
      .insert(s.categories)
      .values([
        { name: "Sıcak", sortOrder: 2 },
        { name: "Tatlı", sortOrder: 1 },
      ])
      .returning({ id: s.categories.id });
    await db.transaction(async (tx) => {
      const ekle = async (name: string, size: "M" | "L", categoryId: number, price: number) => (await insertProduct(tx, { name, size, categoryId, price }, { changedBy: "Ali" })).id;
      const latteM = await ekle("Latte", "M", sicak.id, 200);
      const latteL = await ekle("Latte", "L", sicak.id, 220);
      const kek = await ekle("Kek", "M", tatli.id, 90);
      const cay = await ekle("Çay", "M", sicak.id, 50);
      const hayalet = await ekle("Hayalet", "M", sicak.id, 50);
      await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: "M" }).where(eq(s.products.id, latteM));
      await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: "L" }).where(eq(s.products.id, latteL));
      await sale.syncSaleItems(tx, [latteM, latteL, kek, cay, hayalet]);
      const itemOf = async (id: number) => (await tx.select({ id: s.products.saleItemId }).from(s.products).where(eq(s.products.id, id)))[0].id!;
      await sync.lockMenu(tx);
      await sale.setSaleItemBranches(tx, { saleItemId: await itemOf(kek), changes: SUBELER.map((branchId) => ({ branchId, onMenu: true })), by: "Ali" });
      await sale.setSaleItemBranches(tx, { saleItemId: await itemOf(cay), changes: [{ branchId: "tuzla", onMenu: true }], by: "Ali" });
      // Ürün satırı silinen kalem: arşivlenir, şube satırı kalır; sayfa onu eksik saymaz
      const h = await itemOf(hayalet);
      await sale.setSaleItemBranches(tx, { saleItemId: h, changes: [{ branchId: "tuzla", onMenu: true }], by: "Ali" });
      await tx.delete(s.products).where(eq(s.products.id, hayalet));
      await sale.retireEmptySaleItems(tx, [h]);
    });
    const r = await sync.syncSiteMenu("manual");
    assert.ok(r.status === "ok" || r.status === "fresh", r.status);
    // Canlıdaki gibi iki kafe de geçiş döneminde
    for (const b of SUBELER) await db.transaction((tx) => menu.writeMenuKaynagi(tx, b, "karma", "Test"));
  });

  beforeEach(() => {
    me.subeKapsami = null;
    me.anaIsletme = true;
    siteMode = "ok";
    posts.length = 0;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("liste kasaya giden listenin aynısı; kategori sırası; öbür şube, panelde kartı olmayan site ürünü ve arşivli kalem", async () => {
    for (const b of SUBELER) {
      const [v, kasa] = [await oku(b), await kasaSorar(b)];
      const ayni = (x: { id: string | number; ad: string; kategori: string; p: number; l: number; onMenu: boolean; gorsel: string | null }) => [String(x.id), x.ad, x.kategori, x.p, x.l, x.onMenu, x.gorsel];
      const sirali = (rows: unknown[][]) => rows.sort((p, q) => String(p[0]).localeCompare(String(q[0])));
      assert.deepEqual(
        sirali(v.kalemler.map((k) => ayni({ id: k.saleItemId, ad: k.ad, kategori: k.kategori, p: k.priceMinor, l: k.priceMinorL, onMenu: k.onMenu, gorsel: k.gorsel }))),
        sirali(kasa.items.map((k) => ayni({ id: k.id, ad: k.name, kategori: k.category, p: k.priceMinor, l: k.priceMinorL, onMenu: k.onMenu, gorsel: k.image }))),
        b,
      );
    }
    const tuzla = await oku("tuzla");
    assert.deepEqual(tuzla.kategoriler.map((k) => k.ad).sort(), ["Espresso bazlı", "Sıcak", "Tatlı"]);
    const sira = tuzla.kalemler.map((k) => tuzla.kategoriler.findIndex((c) => c.key === k.kategori));
    assert.deepEqual(sira, [...sira].sort((a, b) => a - b), "kalemler kategori sırasıyla");
    assert.deepEqual(
      tuzla.kalemler.map((k) => [k.ad, k.bagli, k.digerleri.map((d) => d.ad)]).sort((a, b) => String(a[0]).localeCompare(String(b[0]), "tr")),
      [
        ["Caffè Latte", true, ["Marina"]],
        ["Çay", false, []],
        ["Kek", false, ["Marina"]],
      ],
    );
    assert.equal(tuzla.yalnizSitede, 1, "Yalnız Sitede kasaya siteden gelir, panelde kartı yok");
    assert.deepEqual(tuzla.atlanan, [], "satırı silinen kalem arşivli: eksik sayılmaz");
    assert.equal(tuzla.kaynak, "karma");
  });

  test("kasa listeyi alınca güncel; panelde değişince gidiyor; yeniden alınca güncel", async () => {
    const isaret = (await kasaSorar("tuzla")).isaret;
    const once = await oku("tuzla");
    assert.equal(once.isaret, isaret);
    assert.equal(kasaListesiGuncel(once.kasa, once.isaret), true, "kasanın bildirdiği işaret eski olsa da liste verildi");
    const r = await yaz("tuzla", "Çay", { M: 55 }, "yalniz");
    assert.equal(r.ok, true, JSON.stringify(r));
    const sonra = await oku("tuzla");
    assert.equal(kasaListesiGuncel(sonra.kasa, sonra.isaret), false);
    await kasaSorar("tuzla", isaret);
    const son = await oku("tuzla");
    assert.equal(kasaListesiGuncel(son.kasa, son.isaret), true);
  });

  test("Yalnız Tuzla: bağsız ürün ve siteli ürün; Marina'nın fiyatı değişmez (siteli üründe önce sabitlenir)", async () => {
    const kek = await yaz("tuzla", "Kek", { M: 95 }, "yalniz");
    assert.equal(kek.ok, true, JSON.stringify(kek));
    assert.deepEqual(await fiyatlar("Kek"), { tuzla: [9_500, 0], marina: [9_000, 0] });
    assert.equal(posts.length, 0, "bağsız ürün siteye gitmez");

    const latte = await yaz("tuzla", "Caffè Latte", { M: 205 }, "yalniz");
    assert.equal(latte.ok, true, JSON.stringify(latte));
    assert.deepEqual(await fiyatlar("Caffè Latte"), { tuzla: [20_500, 22_000], marina: [20_000, 22_000] });
    assert.equal(site.get("mnu-0001")!.priceMinor, 20_500, "Tuzla'nın fiyatı sitede de");
    assert.match(latte.ok ? latte.data.mesaj : "", /Marina/, "sabitlenen şube söylenir");
    const gunluk = await db.select({ action: s.activityLog.action, detail: s.activityLog.detail }).from(s.activityLog);
    assert.ok(gunluk.some((g) => g.action === "Menüden fiyat"), "İşlem geçmişi");
    assert.ok(!gunluk.some((g) => `${g.action} ${g.detail}`.includes("Uzaktan")), "Uzaktan sözü yok");
  });

  test("İki şubede de: kendi fiyatı olan şube de yeni fiyata geçer; bir şube yazılamazsa hangisinin yazıldığı söylenir", async () => {
    const latte = await yaz("marina", "Caffè Latte", { M: 210, L: 230 }, "hepsi");
    assert.equal(latte.ok, true, JSON.stringify(latte));
    assert.deepEqual(await fiyatlar("Caffè Latte"), { tuzla: [21_000, 23_000], marina: [21_000, 23_000] });
    const kek = await yaz("tuzla", "Kek", { M: 99 }, "hepsi");
    assert.equal(kek.ok, true, JSON.stringify(kek));
    assert.deepEqual(await fiyatlar("Kek"), { tuzla: [9_900, 0], marina: [9_900, 0] });

    siteMode = "marina500";
    const yarim = await yaz("tuzla", "Caffè Latte", { M: 215 }, "hepsi");
    assert.equal(yarim.ok, false);
    assert.match(yarim.ok ? "" : yarim.error, /^Tuzla fiyatı yazıldı, Marina yazılamadı/);
    assert.deepEqual(await fiyatlar("Caffè Latte"), { tuzla: [21_500, 23_000], marina: [21_000, 23_000] });

    siteMode = "araya";
    const gonderilen = posts.length;
    const arada = await yaz("tuzla", "Caffè Latte", { M: 220 }, "hepsi");
    assert.equal(arada.ok, false, JSON.stringify(arada));
    assert.match(arada.ok ? "" : arada.error, /^Tuzla fiyatı yazıldı, Marina yazılmadı: Fiyat bu arada değişti/);
    assert.deepEqual(posts.slice(gonderilen).map((b) => "branchPrice" in b), [false], "siteye yalnız Tuzla'nın fiyatı gitti");
    assert.equal((await kalem("marina", "Caffè Latte")).fiyat!.priceMinor, 25_000, "başkasının yazdığı fiyat ezilmez");
  });

  test("okumadan sonra değişen fiyat ezilmez; öbür şubenin özeti tutmazsa hiçbiri yazılmaz; 0 ve boş reddedilir", async () => {
    const k = await kalem("tuzla", "Kek");
    const govde = { branchId: "tuzla", saleItemId: k.saleItemId, set: { M: 120 }, kapsam: "hepsi" as const, surum: k.fiyat!.surum, digerleri: [{ branchId: "marina", surum: "0123456789ab" }] };
    for (const bozuk of [govde, { ...govde, kapsam: "yalniz" as const, surum: "0123456789ab" }, { ...govde, digerleri: [] }]) {
      const r = await eylem.setMenuItemPrice(bozuk);
      assert.equal(r.ok, false, JSON.stringify(bozuk));
      assert.match(r.ok ? "" : r.error, /değişti/);
    }
    for (const set of [{}, { M: 0 }]) assert.equal((await eylem.setMenuItemPrice({ ...govde, kapsam: "yalniz", set })).ok, false);
    assert.deepEqual(await fiyatlar("Kek"), { tuzla: [9_900, 0], marina: [9_900, 0] });
  });

  test("şubelerle sınırlı yönetici: kapsam dışı şubenin fiyatı yazılmaz, metinde şube adı yok", async () => {
    const k = await kalem("tuzla", "Kek");
    me.subeKapsami = ["marina"];
    me.anaIsletme = false;
    const govde = { saleItemId: k.saleItemId, set: { M: 130 }, surum: k.fiyat!.surum, digerleri: [{ branchId: "marina", surum: k.digerleri[0].surum }] };
    const r = await eylem.setMenuItemPrice({ ...govde, branchId: "tuzla", kapsam: "yalniz" });
    assert.equal(r.ok, false);
    assert.doesNotMatch(r.ok ? "" : r.error, /Tuzla/);
    const hepsi = await eylem.setMenuItemPrice({ ...govde, branchId: "marina", kapsam: "hepsi", surum: k.digerleri[0].surum, digerleri: [{ branchId: "tuzla", surum: k.fiyat!.surum }] });
    assert.equal(hepsi.ok, false);
    me.subeKapsami = null;
    assert.deepEqual(await fiyatlar("Kek"), { tuzla: [9_900, 0], marina: [9_900, 0] });
  });

  test("menüden kaldır / geri koy: yalnız bu şube ve her şube; kalem 'Menüde olmayanlar'a geçer, fiyatı kalır", async () => {
    const kek = await kalem("tuzla", "Kek");
    assert.equal((await subeEylem.setProductBranch({ productId: kek.productId, branchId: "tuzla", onMenu: false })).ok, true);
    const [t, m] = [await kalem("tuzla", "Kek"), await kalem("marina", "Kek")];
    assert.deepEqual([t.onMenu, t.kapali, m.onMenu, m.kapali, m.digerleri.length], [false, "bu-sube", true, null, 0]);
    assert.equal((await subeEylem.setProductBranch({ productId: kek.productId, branchId: "tuzla", onMenu: true })).ok, true);
    assert.deepEqual([(await kalem("tuzla", "Kek")).onMenu, await fiyatlar("Kek")], [true, { tuzla: [9_900, 0], marina: [9_900, 0] }]);

    const latte = await kalem("tuzla", "Caffè Latte");
    assert.equal((await urunEylem.setProductMenuRemoved({ productId: latte.productId, removed: true })).ok, true);
    for (const b of SUBELER) assert.deepEqual([(await kalem(b, "Caffè Latte")).onMenu, (await kalem(b, "Caffè Latte")).kapali], [false, "her-sube"], b);
    assert.equal((await urunEylem.setProductMenuRemoved({ productId: latte.productId, removed: false })).ok, true);
    for (const b of SUBELER) assert.equal((await kalem(b, "Caffè Latte")).onMenu, true, b);

    // Marina'da ayrıca kapatılmış ürün her şubeden kaldırılıp geri konunca Marina'da kapalı kalır: pencere orada da açar
    const sat = (listed: boolean) => subeEylem.setProductCustomerMenu({ productId: latte.productId, branchId: "marina", listed });
    assert.equal((await sat(false)).ok, true);
    for (const removed of [true, false]) assert.equal((await urunEylem.setProductMenuRemoved({ productId: latte.productId, removed })).ok, true);
    assert.deepEqual([(await kalem("tuzla", "Caffè Latte")).onMenu, (await kalem("marina", "Caffè Latte")).kapali], [true, "bu-sube"]);
    assert.equal((await sat(true)).ok, true);
    assert.equal((await kalem("marina", "Caffè Latte")).onMenu, true);
  });
});
