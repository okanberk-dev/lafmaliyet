// AsilPOS Uzaktan'ın fiyat ucu (P7-a; docs/ASILPOS.md › Uzaktan'ın fiyat ucu) gerçek Postgres'te ve sitenin sahte ucuyla
// (laffogato.net'e gidilmez; saf kısım tests/uzaktan-fiyat.test.ts):
// - imza: anahtar yok 503, kasa anahtarıyla aynı 503, GET 405, imzasız 401, kasanın (şubenin) anahtarıyla imzalı 403,
//   önceki anahtar (`_ONCEKI`) geçer, büyük gövde 413;
// - yetki: panelde etkin yönetici olmayan e-posta 403, Uzaktan'da "yalnız görür" 403; kapalı ya da bilinmeyen şube 400;
// - oku: Marina'da siteli ve sitesiz kalem, fiyat, kendi/taban, bekleyen satır, özet; Tuzla'da siteli kalem tabanla ve
//   zamanlı seçimi kapalı, sitesiz kalem zamanlı;
// - fiyat: Marina siteli kalem Yarın 05:00 (önce site, panel kopyası, işaret), aynı istek kimliği ikinci kez yazmaz, özet
//   tutmazsa 409 ve hiçbir şey yazılmaz; sitesiz kalem Hemen (panelin satırı, kim "… (Uzaktan)", işaret, İşlem
//   geçmişi); Tuzla sitesiz kalem zamanlı; Tuzla siteli kalem zamanlı 422, etkilenen şube onaysız 409, onayla taban M ve
//   L (geçmişte kaynak "uzaktan"); site kapalıyken 502 ve hiçbir şey yazılmaz, aynı kimlik sonra yeniden denenebilir;
// - şubeler bağımsız (PR-P1): kasası menüyü siteden alan şubede (kip `site`) sitesiz kalem yazılmaz; Tuzla tabanı
//   `takipci: "sabitle"` ile yazılırken Marina önce bugünkü fiyatında sabitlenir (fiyatı değişmez, Sabitleme kaydı),
//   sabitleme yazılamazsa taban yazılmaz; planlı "tabana dön" satırı sabitlemeyle korunmaz (409, hiçbir şey yazılmaz);
//   `birlikte` yalnız sahibin (yönetici 403; eski `tabanOnay` da aynı denetimle; Marina'nın yazımında denetim yok);
//   sabitlemeden sonra Tuzla yazılamazsa yanıtta `sabitlenen`; sabitleme sitenin kapalı olması dışında bir nedenle
//   yazılamazsa (Tuzla'nın zamanlı fiyatı panele gelmedi) 409; sabitlemeden sonra şube hâlâ tabanı izliyorsa 409.
// - dalga 2: site Tuzla'ya zamanlı satırı duyurunca Tuzla'nın siteli kalemi `anaZamanli` (eski kasa için `zamanli` nedeni
//   kalır), bekleyen satırı görünür (işlenmiş ve anı geçmiş satır sayılmaz); Tuzla'nın zamanlı satırı siteye (taban
//   değişmez), Marina tabanı izliyorsa onaysız 409, `sabitle` ile Marina bugünkü fiyatında; yalnız L'nin zamanlı satırı
//   M'yi bugünkü değeriyle taşır; `iptal`: Tuzla'nın bekleyen satırı (Marina etkileniyorsa yalnız sahip), Marina'nın siteli
//   satırı (iptal Tuzla'nın bekleyen fiyatını Marina'ya geçirecekse yalnız sahip), sitesiz kalemin Marina satırı.
//
// UZAKTAN_FIYAT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Test kendi geçici veritabanını açar,
// migration'ları uygular, sonunda siler. Değerler ve anahtarlar uydurmadır.
// Çalıştırma: UZAKTAN_FIYAT_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/uzaktan-fiyat-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedHeaders, SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "../src/lib/karaoke/signature";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.UZAKTAN_FIYAT_TEST_DATABASE_URL;
const DB_NAME = `lm_uzaktan_fiyat_${process.pid}`;
const SITE = "http://site.test";
const PANEL = "https://panel.ornek.invalid";
// Uydurma anahtarlar; gerçek değil
const SITE_KEY = "uzaktan-fiyat-testi-site-anahtari-0123456789abcdef";
const UZAKTAN_KEY = "uzaktan-fiyat-testi-uzaktan-anahtari-0123456789abc";
const ONCEKI_KEY = "uzaktan-fiyat-testi-onceki-anahtar-0123456789abcdef";
const KASA_KEY = "uzaktan-fiyat-testi-kasa-anahtari-0123456789abcdefg";

describe("Uzaktan'ın fiyat ucu: veritabanında, sahte siteyle", { skip: !SERVER_URL && "UZAKTAN_FIYAT_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let uc: typeof import("../src/server/asilpos/uzaktan-fiyat");
  let sync: typeof import("../src/server/site-menu/sync");
  let menu: typeof import("../src/server/asilpos/menu");
  const realFetch = globalThis.fetch;
  const afters: (() => unknown)[] = [];
  const ids = { latteM: 0, latteL: 0, kek: 0, kekItem: 0, latteItem: 0 };

  const item = (id: string, name: string, o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
    id,
    name,
    categoryKey: "sicak",
    categoryLabel: "Sıcak",
    priceMinor: 20_000,
    priceMinorL: 22_000,
    isActive: true,
    sortOrder: 1,
    updatedAt: "2026-11-01T10:00:00.000Z",
    ...o,
  });
  const items = [item("mnu-0001", "Latte", { branches: ["tuzla", "marina"] })];
  let rows: { id: string; branch: string; priceMinor: number | null; priceMinorL: number; effectiveFrom: string; createdAt: string; appliedAt?: string }[] = [];
  /** `taban500`: şube satırı yazılır, taban (Tuzla) 500; `yut`: şube satırı 200 ama site satırı tutmaz (bu arada geri alındı) */
  let siteMode: "ok" | "500" | "taban500" | "yut" = "ok";
  /** Site Tuzla'ya da zamanlı satır kabul ediyor (`writes.homeBranchPrice`, site #337; dalga 2) */
  let homeTimed = false;
  const posts: Record<string, unknown>[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (!verifySignature(SITE_KEY, { method, url, body, timestamp: headers[TIMESTAMP_HEADER] ?? null, signature: headers[SIGNATURE_HEADER] ?? null })) return json(401, { error: "unauthorized" });
    if (url.pathname !== "/api/panel/menu") return json(200, { ok: true });
    if (method === "GET") {
      return json(200, { version: 1, now: new Date().toISOString(), homeBranch: "tuzla", items, branchPrices: rows, writes: { expect: true, branchPrice: true, ...(homeTimed ? { homeBranchPrice: true } : {}) } });
    }
    const b = JSON.parse(body) as Record<string, unknown>;
    if (siteMode === "500") return json(500, { error: "unavailable" });
    posts.push(b);
    const it = items.find((i) => i.id === b.id)!;
    if (b.branchPrice && siteMode === "yut") return json(200, { branchPrices: rows.filter((r) => r.id === it.id && r.branch === b.branch) });
    if (!b.branchPrice && siteMode === "taban500") return json(500, { error: "unavailable" });
    if (b.branchPrice && (b.branchPrice as { cancel?: boolean }).cancel === true) {
      const from = new Date((b.branchPrice as { effectiveFrom: string }).effectiveFrom).toISOString();
      const had = rows.some((r) => r.id === it.id && r.branch === b.branch && r.effectiveFrom === from);
      if (!had) return json(409, { error: "stale", branchPrices: rows.filter((r) => r.id === it.id && r.branch === b.branch) });
      rows = rows.filter((r) => !(r.id === it.id && r.branch === b.branch && r.effectiveFrom === from));
      return json(200, { branchPrices: rows.filter((r) => r.id === it.id && r.branch === b.branch) });
    }
    if (b.branchPrice) {
      const bp = b.branchPrice as { priceMinor: number | null; priceMinorL: number; effectiveFrom: string };
      const from = new Date(bp.effectiveFrom).toISOString();
      rows = rows.filter((r) => !(r.id === it.id && r.branch === b.branch && r.effectiveFrom === from));
      rows.push({ id: it.id, branch: String(b.branch), priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL, effectiveFrom: from, createdAt: new Date().toISOString() });
      return json(200, { branchPrices: rows.filter((r) => r.id === it.id && r.branch === b.branch) });
    }
    if (typeof b.priceMinor === "number") it.priceMinor = b.priceMinor;
    if (typeof b.priceMinorL === "number") it.priceMinorL = b.priceMinorL;
    it.updatedAt = new Date().toISOString();
    return json(200, { item: it });
  }

  const URL_ = new URL(`${PANEL}/api/asilpos/uzaktan/menu`);
  const call = (body: unknown, key = UZAKTAN_KEY, method = "POST") => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    const h = signedHeaders(key, method, URL_, text);
    return uc.serveUzaktanMenu({ method, url: URL_, body: text, timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER] });
  };
  const actor = { email: "selin@ornek.test", name: "Selin", role: "sahip" };
  /** Şubenin kipi (menünün kaynağı): canlıda Marina `karma`, Tuzla `site` */
  const kip = (branch: string, kaynak: "site" | "karma" | "panel") => db.transaction((tx) => menu.writeMenuKaynagi(tx, branch, kaynak, "Test"));
  const oku = (branch: string, o: Record<string, unknown> = {}) => call({ v: 1, op: "oku", branch, actor, ...o });
  type Kalem = { id: string | null; siteMenuId: string | null; ad: string; kaynak: string; fiyat: { priceMinor: number; priceMinorL: number }; kendi: boolean; bekleyen: { effectiveFrom: string; priceMinor: number | null; priceMinorL: number; kim: string | null }[]; surum: string; can: true | string; zamanli: true | string; anaZamanli?: true };
  const kalem = async (branch: string, ref: Record<string, string>) => {
    const r = await oku(branch, { item: ref });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return (r.body.items as Kalem[])[0];
  };
  const fiyat = (branch: string, ref: Record<string, string>, surum: string, o: Record<string, unknown> = {}) =>
    call({ v: 1, op: "fiyat", requestId: randomUUID(), branch, actor, item: ref, set: { priceMinor: 7_500 }, effectiveFrom: null, surum, ...o });
  const counter = async (branch: string) =>
    Number(((await db.select({ v: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, `pos_menu:${branch}`)))[0]?.v as { n?: number } | undefined)?.n ?? 0);
  const tomorrow0500 = () => {
    const t = new Date(Date.now() + 86_400_000);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
    return `${day}T05:00:00+03:00`;
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "uzaktan-fiyat-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: SITE_KEY,
      LAFFOGATO_URL: SITE,
      ASILPOS_UZAKTAN_PANEL_SECRET: UZAKTAN_KEY,
      // Eski tek kasalı kurulumun anahtarı (Marina'nın kasası)
      ASILPOS_SYNC_SECRET: KASA_KEY,
    });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI"]) delete process.env[k];
    globalThis.fetch = fakeSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    await db.insert(s.users).values([
      { email: "selin@ornek.test", name: "Selin Kaya", passwordHash: "x", role: "admin" },
      { email: "mudur@ornek.test", name: "Mert", passwordHash: "x", role: "manager", branchId: "marina" },
      { email: "eski@ornek.test", name: "Eski", passwordHash: "x", role: "admin", active: false },
    ]);
    uc = await import("../src/server/asilpos/uzaktan-fiyat");
    sync = await import("../src/server/site-menu/sync");
    menu = await import("../src/server/asilpos/menu");
    const sale = await import("../src/server/menu/sale-items");
    const create = await import("../src/server/data/product-create");
    const [c] = await db.insert(s.categories).values({ name: "Sıcak", sortOrder: 1 }).returning({ id: s.categories.id });
    await db.transaction(async (tx) => {
      ids.latteM = (await create.insertProduct(tx, { name: "Latte", size: "M", categoryId: c.id, price: 200 }, { changedBy: "Ali" })).id;
      ids.latteL = (await create.insertProduct(tx, { name: "Latte", size: "L", categoryId: c.id, price: 220 }, { changedBy: "Ali" })).id;
      ids.kek = (await create.insertProduct(tx, { name: "Kek", size: "M", categoryId: c.id, price: 90 }, { changedBy: "Ali" })).id;
    });
    await db.transaction(async (tx) => {
      await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: "M" }).where(eq(s.products.id, ids.latteM));
      await tx.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: "L" }).where(eq(s.products.id, ids.latteL));
      await sale.syncSaleItems(tx, [ids.latteM, ids.latteL, ids.kek]);
    });
    const prod = async (id: number) => (await db.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, id)))[0].saleItemId!;
    ids.kekItem = await prod(ids.kek);
    ids.latteItem = await prod(ids.latteM);
    await db.transaction(async (tx) => {
      await sync.lockMenu(tx);
      await sale.setSaleItemBranches(tx, { saleItemId: ids.kekItem, changes: [{ branchId: "tuzla", onMenu: true }, { branchId: "marina", onMenu: true }], by: "Ali" });
    });
    const r = await sync.syncSiteMenu("manual");
    assert.ok(r.status === "ok" || r.status === "fresh", r.status);
    // Canlıdaki gibi: Marina geçiş döneminde (kasa panelden sitesiz kalemleri de alır), Tuzla siteden (varsayılan)
    await kip("marina", "karma");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("imza: anahtar yok 503, kasa anahtarıyla aynı 503, GET 405, imzasız 401, kasa anahtarıyla 403, önceki anahtar, büyük gövde 413", async () => {
    const body = { v: 1, op: "oku", branch: "marina", actor };
    delete process.env.ASILPOS_UZAKTAN_PANEL_SECRET;
    assert.equal((await call(body)).status, 503);
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET = KASA_KEY;
    assert.equal((await call(body, KASA_KEY)).body.code, "panel_key_invalid");
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET = UZAKTAN_KEY;
    assert.equal((await call(body, UZAKTAN_KEY, "GET")).status, 405);
    const text = JSON.stringify(body);
    assert.equal((await uc.serveUzaktanMenu({ method: "POST", url: URL_, body: text, timestamp: null, signature: null })).status, 401);
    assert.equal((await call(body, "baska-bir-anahtar-0123456789abcdefghijklmnop")).status, 401);
    const kasa = await call(body, KASA_KEY);
    assert.deepEqual([kasa.status, kasa.body.code], [403, "forbidden"], "kasanın anahtarı bu uca giremez");
    assert.equal((await call(body, ONCEKI_KEY)).status, 401);
    process.env.ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI = ONCEKI_KEY;
    assert.equal((await call(body, ONCEKI_KEY)).status, 200, "önceki anahtar değişim süresince geçer");
    delete process.env.ASILPOS_UZAKTAN_PANEL_SECRET_ONCEKI;
    assert.equal((await call({ ...body, pad: "x".repeat(5000) })).status, 413);
    assert.equal((await call("{bozuk")).body.code, "bad_body");
  });

  test("yetki ve şube: yönetici olmayan, pasif, yalnız görür 403; online kanal ve bilinmeyen şube 400", async () => {
    for (const email of ["mudur@ornek.test", "eski@ornek.test", "yok@ornek.test"]) {
      const r = await call({ v: 1, op: "oku", branch: "marina", actor: { ...actor, email } });
      assert.deepEqual([r.status, r.body.code], [403, "not_admin"], email);
    }
    const izleyici = await call({ v: 1, op: "oku", branch: "marina", actor: { ...actor, role: "izleyici" } });
    assert.deepEqual([izleyici.status, izleyici.body.code], [403, "not_admin"]);
    // Büyük harfli e-posta aynı kişidir
    assert.equal((await call({ v: 1, op: "oku", branch: "marina", actor: { ...actor, email: "Selin@Ornek.Test" } })).status, 200);
    for (const branch of ["online", "yok"]) {
      const r = await oku(branch);
      assert.deepEqual([r.status, r.body.field], [400, "branch"], branch);
    }
    // Para birimi Türk lirası olmayan şube (Kenya; P9): okuma da yazım da 400, lira tabanı şilin diye görünmez ve yazılmaz
    await db.execute(sql`INSERT INTO branches (id, name, kind, pos_source, sort_order, features, country, currency, business_type, locale)
      VALUES ('mombasa', 'Mombasa', 'fiziksel', 'asilpos', 9, '{}', 'KE', 'KES', 'kafe', 'en')`);
    try {
      const fiyatlarOnce = await db.select().from(s.saleItemBranchPrices);
      const r = await oku("mombasa");
      assert.deepEqual([r.status, r.body.code, r.body.field], [400, "invalid", "branch"]);
      assert.match(String(r.body.error), /Türk lirası değil/);
      const yaz = await fiyat("mombasa", { siteMenuId: "mnu-0001" }, "0123456789ab");
      assert.deepEqual([yaz.status, yaz.body.field], [400, "branch"]);
      assert.deepEqual(await db.select().from(s.saleItemBranchPrices), fiyatlarOnce, "hiçbir satır yazılmadı");
    } finally {
      await db.execute(sql`DELETE FROM branches WHERE id = 'mombasa'`);
    }
  });

  test("yetki: şubelerle sınırlı yönetici yalnız kendi şubesinin fiyatını okur ve yazar; kod aynı (not_admin), hiçbir şey yazılmaz", async () => {
    const [u] = await db.insert(s.users).values({ email: "sinirli@ornek.test", name: "Sınırlı", passwordHash: "x", role: "admin", branchScoped: true }).returning({ id: s.users.id });
    const kisi = { ...actor, email: "sinirli@ornek.test" };
    try {
      const kapsamsiz = await call({ v: 1, op: "oku", branch: "marina", actor: kisi });
      assert.deepEqual([kapsamsiz.status, kapsamsiz.body.code], [403, "not_admin"], "şubesi yokken hiçbir şube");
      await db.insert(s.userBranchScopes).values({ userId: u.id, branchId: "marina" });
      assert.equal((await call({ v: 1, op: "oku", branch: "marina", actor: kisi })).status, 200);
      const once = await db.select().from(s.saleItemBranchPrices);
      const oku2 = await call({ v: 1, op: "oku", branch: "tuzla", actor: kisi });
      assert.deepEqual([oku2.status, oku2.body.code], [403, "not_admin"]);
      assert.match(String(oku2.body.error), /şubeleri arasında değil/);
      const yaz = await fiyat("tuzla", { siteMenuId: "mnu-0001" }, "0123456789ab", { actor: kisi });
      assert.deepEqual([yaz.status, yaz.body.code], [403, "not_admin"]);
      assert.deepEqual(await db.select().from(s.saleItemBranchPrices), once, "hiçbir satır yazılmadı");
    } finally {
      await db.delete(s.users).where(eq(s.users.id, u.id));
    }
  });

  test("oku: Marina'da siteli ve sitesiz kalem; Tuzla'da siteli kalem zamanlı değil, sitesiz kalem kasaya ulaşmaz (kip site), karmada zamanlı; maliyet yok", async () => {
    const r = await oku("marina");
    assert.equal(r.status, 200);
    const list = r.body.items as Kalem[];
    assert.deepEqual(
      list.map((k) => [k.ad, k.kaynak, k.fiyat.priceMinor, k.fiyat.priceMinorL, k.kendi, k.can, k.zamanli]),
      [
        ["Kek", "panel", 9_000, 0, false, true, true],
        ["Latte", "site", 20_000, 22_000, false, true, true],
      ],
    );
    assert.match(String(r.body.yarin0500Etiket), /^(Bugün|Yarın) 05:00 \(\d+ \S{3}\)$/);
    assert.equal(r.body.home, false);
    assert.doesNotMatch(JSON.stringify(r.body), /cost|maliyet|recipe|recete/i);
    const tuzla = (await oku("tuzla")).body.items as Kalem[];
    assert.deepEqual(
      tuzla.map((k) => [k.ad, k.can === true, k.zamanli === true]),
      [
        ["Kek", false, false],
        ["Latte", true, false],
      ],
    );
    assert.match(String(tuzla[0].can), /kasası bu ürünü Asil yönetim panelinden almıyor/);
    assert.doesNotMatch(String(tuzla[0].can), /site/i, "metinde site sözü yok");
    await kip("tuzla", "karma");
    try {
      const karma = (await oku("tuzla")).body.items as Kalem[];
      assert.deepEqual(
        karma.map((k) => [k.ad, k.can === true, k.zamanli === true]),
        [
          ["Kek", true, true],
          ["Latte", true, false],
        ],
      );
    } finally {
      await kip("tuzla", "site");
    }
  });

  test("fiyat: Marina siteli kalem Yarın 05:00 önce siteye; aynı istek ikinci kez yazmaz; özet tutmazsa 409", async () => {
    const latte = await kalem("marina", { siteMenuId: "mnu-0001" });
    const n0 = await counter("marina");
    const at = tomorrow0500();
    const body = { v: 1, op: "fiyat", requestId: randomUUID(), branch: "marina", actor, item: { siteMenuId: "mnu-0001" }, set: { priceMinor: 21_000, priceMinorL: 23_000 }, effectiveFrom: at, surum: latte.surum };
    posts.length = 0;
    const r = await call(body);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.degisti, true);
    assert.equal(r.body.siteyeYazildi, true);
    assert.deepEqual(r.body.onceki, { priceMinor: 20_000, priceMinorL: 22_000 });
    assert.deepEqual(r.body.sonraki, { priceMinor: 21_000, priceMinorL: 23_000 });
    assert.equal(posts.length, 1);
    assert.deepEqual([posts[0].branch, (posts[0].branchPrice as { priceMinor: number }).priceMinor, posts[0].actor], ["marina", 21_000, "Selin Kaya (Uzaktan)"]);
    const after1 = r.body.item as Kalem;
    assert.deepEqual(after1.fiyat, { priceMinor: 20_000, priceMinorL: 22_000 }, "an gelmeden fiyat aynı");
    assert.deepEqual(after1.bekleyen.map((b) => [b.priceMinor, b.priceMinorL, Date.parse(b.effectiveFrom)]), [[21_000, 23_000, Date.parse(at)]]);
    assert.notEqual(after1.surum, latte.surum);
    assert.ok((await counter("marina")) > n0, "Marina'nın işareti oynadı");
    // Aynı istek: aynı yanıt, siteye ikinci gönderim yok
    const again = await call(body);
    assert.deepEqual(again, r);
    assert.equal(posts.length, 1);
    // Aynı kimlik başka gövdeyle: 409 duplicate
    assert.equal((await call({ ...body, set: { priceMinor: 21_500 } })).body.code, "duplicate");
    // Eski özetle yeni yazım: 409 stale, güncel kalem; hiçbir şey yazılmaz
    const stale = await fiyat("marina", { siteMenuId: "mnu-0001" }, latte.surum);
    assert.deepEqual([stale.status, stale.body.code], [409, "stale"]);
    assert.equal((stale.body.item as Kalem).surum, after1.surum);
    assert.equal(posts.length, 1);
  });

  test("fiyat: sitesiz kalem Hemen Marina'da panelin satırı (kim Uzaktan'dan), İşlem geçmişi; Tuzla'da da zamanlı satır", async () => {
    const kek = await kalem("marina", { id: String(ids.kekItem) });
    const n0 = await counter("marina");
    const t0 = await counter("tuzla");
    posts.length = 0;
    const r = await fiyat("marina", { id: String(ids.kekItem) }, kek.surum, { set: { priceMinor: 9_500 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.hemen, r.body.siteyeYazildi, (r.body.item as Kalem).fiyat.priceMinor, (r.body.item as Kalem).kendi], [true, false, 9_500, true]);
    assert.equal(posts.length, 0, "sitesiz kalem siteye gitmez");
    const row = (await db.select().from(s.saleItemBranchPrices).where(and(eq(s.saleItemBranchPrices.saleItemId, ids.kekItem), eq(s.saleItemBranchPrices.branchId, "marina"))))[0];
    assert.deepEqual([row.priceMinor, row.source, row.createdBy], [9_500, "panel", "Selin Kaya (Uzaktan)"]);
    assert.ok((await counter("marina")) > n0, "Marina'nın işareti oynadı");
    assert.equal(await counter("tuzla"), t0, "Tuzla'nınki oynamadı");
    const log = (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
    assert.deepEqual([log.action, log.userName, log.branchId], ["Uzaktan'dan fiyat", "Selin Kaya (Uzaktan)", "marina"]);
    assert.match(log.detail ?? "", /^Marina · Kek: hemen 90\s₺ → 95\s₺$/u);
    // Aynı fiyat: değişmez, yazılmaz
    const same = await fiyat("marina", { id: String(ids.kekItem) }, (r.body.item as Kalem).surum, { set: { priceMinor: 9_500 } });
    assert.deepEqual([same.status, same.body.degisti], [200, false]);
    // Tuzla (kip site): sitesiz kalemin fiyatı kasaya ulaşmaz, yazılmaz
    const tk = await kalem("tuzla", { id: String(ids.kekItem) });
    const tRows = async () => (await db.select().from(s.saleItemBranchPrices).where(and(eq(s.saleItemBranchPrices.saleItemId, ids.kekItem), eq(s.saleItemBranchPrices.branchId, "tuzla")))).length;
    const blocked = await fiyat("tuzla", { id: String(ids.kekItem) }, tk.surum, { set: { priceMinor: 8_500 } });
    assert.deepEqual([blocked.status, blocked.body.code], [422, "rule"]);
    assert.match(String(blocked.body.error), /kasaya ulaşmaz/);
    assert.equal(await tRows(), 0, "Tuzla'ya satır yazılmadı");
    // Tuzla karmada: sitesiz kalemde zamanlı satır (iki şubede aynı davranış)
    await kip("tuzla", "karma");
    try {
      const tk2 = await kalem("tuzla", { id: String(ids.kekItem) });
      const tz = await fiyat("tuzla", { id: String(ids.kekItem) }, tk2.surum, { set: { priceMinor: 8_500 }, effectiveFrom: tomorrow0500() });
      assert.equal(tz.status, 200, JSON.stringify(tz.body));
      assert.deepEqual((tz.body.item as Kalem).bekleyen.map((b) => [b.priceMinor, b.kim]), [[8_500, "Selin Kaya (Uzaktan)"]]);
      assert.equal((tz.body.item as Kalem).fiyat.priceMinor, 9_000, "Tuzla bugün tabanla");
    } finally {
      await kip("tuzla", "site");
    }
  });

  test("fiyat: kurallar 422 (0, tek boya L, geçmiş, 90 gün), kalem yok 404", async () => {
    const kek = await kalem("marina", { id: String(ids.kekItem) });
    const ref = { id: String(ids.kekItem) };
    assert.equal((await fiyat("marina", ref, kek.surum, { set: { priceMinor: 0 } })).status, 400);
    assert.deepEqual((await fiyat("marina", ref, kek.surum, { set: { priceMinorL: 100 } })).body.code, "rule");
    assert.deepEqual((await fiyat("marina", ref, kek.surum, { set: {} })).body.code, "rule");
    assert.deepEqual((await fiyat("marina", ref, kek.surum, { effectiveFrom: new Date(Date.now() - 3_600_000).toISOString() })).body.code, "rule");
    assert.deepEqual((await fiyat("marina", ref, kek.surum, { effectiveFrom: new Date(Date.now() + 100 * 86_400_000).toISOString() })).body.code, "rule");
    assert.equal((await fiyat("marina", { id: "999999" }, kek.surum)).status, 404);
  });

  test("fiyat: Tuzla siteli kalem zamanlı 422; etkilenen şube onaysız 409; eski tabanOnay bugünkü gibi: taban M ve L önce siteye, Marina da değişir", async () => {
    const latte = await kalem("tuzla", { siteMenuId: "mnu-0001" });
    const ref = { siteMenuId: "mnu-0001" };
    const timed = await fiyat("tuzla", ref, latte.surum, { effectiveFrom: tomorrow0500() });
    assert.deepEqual([timed.status, timed.body.code], [422, "home_timed"]);
    posts.length = 0;
    const ask = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 20_500, priceMinorL: 22_500 } });
    assert.deepEqual([ask.status, ask.body.code, ask.body.subeler], [409, "taban_etkiler", [{ id: "marina", ad: "Marina" }]]);
    assert.equal(posts.length, 0);
    const ok = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 20_500, priceMinorL: 22_500 }, tabanOnay: true });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(posts.map((p) => [p.priceMinor ?? null, p.priceMinorL ?? null]), [
      [20_500, null],
      [null, 22_500],
    ]);
    const prices = await db.select({ id: s.products.id, price: s.products.price }).from(s.products).where(sql`${s.products.siteMenuId} = 'mnu-0001'`);
    assert.deepEqual(prices.map((p) => p.price).sort(), [205, 225]);
    const hist = await db.select().from(s.productPrices).where(eq(s.productPrices.source, "uzaktan"));
    assert.deepEqual(hist.map((h) => [h.price, h.changedBy]).sort(), [
      [205, "Selin Kaya (Uzaktan)"],
      [225, "Selin Kaya (Uzaktan)"],
    ]);
    assert.deepEqual(ok.body.sonraki, { priceMinor: 20_500, priceMinorL: 22_500 });
    assert.deepEqual(ok.body.sabitlenen, [], "eski onay sabitlemez");
    // Eski davranış: kendi fiyatı olmayan Marina tabanla birlikte değişti (sahibin onayı: bugün kurulu Uzaktan çalışır)
    assert.deepEqual((await kalem("marina", ref)).fiyat, { priceMinor: 20_500, priceMinorL: 22_500 });
  });

  test("site kapalı: 502, hiçbir şey yazılmaz; aynı istek kimliği site açılınca yazılır", async () => {
    const latte = await kalem("marina", { siteMenuId: "mnu-0001" });
    const body = { v: 1, op: "fiyat", requestId: randomUUID(), branch: "marina", actor, item: { siteMenuId: "mnu-0001" }, set: { priceMinor: 19_000 }, effectiveFrom: null, surum: latte.surum };
    siteMode = "500";
    const down = await call(body);
    assert.deepEqual([down.status, down.body.code], [502, "site"]);
    assert.equal((await kalem("marina", { siteMenuId: "mnu-0001" })).surum, latte.surum, "panelde değişiklik yok");
    siteMode = "ok";
    const up = await call(body);
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal((up.body.item as Kalem).fiyat.priceMinor, 19_000);
    assert.equal((up.body.item as Kalem).kendi, true);
  });

  test("Tuzla tabanı: Marina'nın yalnız M'si kendi (L tabanı izliyor) iken L değişimi onaysız 409; L satırı bağlı değilse hiçbir boy yazılmaz", async () => {
    // Önceki testte Marina'ya yalnız M yazıldı: satırın L'si 0 (L tabanı izler)
    const ref = { siteMenuId: "mnu-0001" };
    const latte = await kalem("tuzla", ref);
    posts.length = 0;
    const onlyL = await fiyat("tuzla", ref, latte.surum, { set: { priceMinorL: 23_000 } });
    assert.deepEqual([onlyL.status, onlyL.body.code, onlyL.body.subeler], [409, "taban_etkiler", [{ id: "marina", ad: "Marina" }]], "Marina'nın L'si sessiz değişmez");
    assert.equal(posts.length, 0);
    // L ürünü panelde bağlı değil: M de yazılmaz (yarım yazım yok)
    await db.update(s.products).set({ siteMenuId: null, siteMenuSlot: null }).where(eq(s.products.id, ids.latteL));
    try {
      const before = (await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, ids.latteM)))[0].price;
      const r = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_500, priceMinorL: 23_500 }, tabanOnay: true });
      assert.deepEqual([r.status, r.body.code], [422, "rule"]);
      assert.equal(posts.length, 0, "siteye hiçbir boy gitmedi");
      assert.equal((await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, ids.latteM)))[0].price, before, "M değişmedi");
    } finally {
      await db.update(s.products).set({ siteMenuId: "mnu-0001", siteMenuSlot: "L" }).where(eq(s.products.id, ids.latteL));
    }
  });

  test("sabitle: Marina'nın satırı yazılamazsa (site kapalı) Tuzla'nın tabanı da yazılmaz", async () => {
    // Marina'nın M'si kendi (19 000), L'si tabanı izliyor: L değişimi Marina'yı etkiler
    const ref = { siteMenuId: "mnu-0001" };
    const latte = await kalem("tuzla", ref);
    const marina = await kalem("marina", ref);
    const lBefore = (await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, ids.latteL)))[0].price;
    posts.length = 0;
    siteMode = "500";
    try {
      const r = await fiyat("tuzla", ref, latte.surum, { set: { priceMinorL: 23_000 }, takipci: "sabitle" });
      assert.deepEqual([r.status, r.body.code, r.body.subeler], [502, "site", [{ id: "marina", ad: "Marina" }]], JSON.stringify(r.body));
      assert.match(String(r.body.error), /Marina şubesinin bugünkü fiyatı sabitlenemedi/);
    } finally {
      siteMode = "ok";
    }
    assert.equal(posts.length, 0, "siteye hiçbir şey yazılmadı");
    assert.equal((await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, ids.latteL)))[0].price, lBefore, "Tuzla'nın L'si değişmedi");
    assert.equal((await kalem("tuzla", ref)).surum, latte.surum);
    assert.equal((await kalem("marina", ref)).surum, marina.surum, "Marina'da değişiklik yok");
  });

  test("sabitle: Tuzla'nın L'si değişir, Marina bugünkü fiyatında sabitlenir (fiyatı değişmez, Sabitleme kaydı ve İşlem geçmişi)", async () => {
    const ref = { siteMenuId: "mnu-0001" };
    const latte = await kalem("tuzla", ref);
    const marina = await kalem("marina", ref);
    assert.equal(marina.kendi, true);
    posts.length = 0;
    const r = await fiyat("tuzla", ref, latte.surum, { set: { priceMinorL: 23_000 }, takipci: "sabitle" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.sabitlenen, [{ id: "marina", ad: "Marina" }]);
    assert.match(String(r.body.mesaj), / · Marina bugünkü fiyatında kaldı$/);
    // Önce Marina'nın satırı (bugünkü iki boyuyla), sonra Tuzla'nın tabanı
    assert.equal(posts.length, 2);
    assert.deepEqual([posts[0].branch, posts[0].branchPrice && { ...(posts[0].branchPrice as object), effectiveFrom: "-" }], ["marina", { priceMinor: marina.fiyat.priceMinor, priceMinorL: marina.fiyat.priceMinorL, effectiveFrom: "-" }]);
    assert.match(String(posts[0].actor), /\(Sabitleme\)$/);
    assert.deepEqual([posts[1].branchPrice ?? null, posts[1].priceMinorL], [null, 23_000]);
    assert.equal((r.body.item as Kalem).fiyat.priceMinorL, 23_000, "Tuzla'nın L'si yeni fiyat");
    assert.deepEqual((await kalem("marina", ref)).fiyat, marina.fiyat, "Marina'nın fiyatı değişmedi");
    const rec = (await db.select({ v: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, "sube_fiyat_sabitleme:marina")))[0]?.v as { site?: { id: string }[] } | undefined;
    assert.deepEqual(rec?.site?.map((x) => x.id), ["mnu-0001"], "Sabitleme kaydı: Fiyatlar'dan geri alınabilir");
    const logs = await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(2);
    assert.deepEqual(logs.map((l) => [l.action, l.branchId]), [
      ["Uzaktan'dan fiyat", "tuzla"],
      ["Şube fiyatı sabitlendi", "marina"],
    ]);
    // Etkilenen şube kalmadı: sonraki yazımda sabitleme yok
    const again = await fiyat("tuzla", ref, (r.body.item as Kalem).surum, { set: { priceMinorL: 23_500 }, takipci: "sabitle" });
    assert.deepEqual([again.status, again.body.sabitlenen], [200, []]);
  });

  test("sabitle: planlı 'tabana dön' satırı sabitlemeyle korunmaz: 409, hiçbir şey yazılmaz; sahip 'birlikte' ile yazar, yönetici 403", async () => {
    const ref = { siteMenuId: "mnu-0001" };
    // Marina'ya iki gün sonra "tabana dön" satırı (sitede yazılmış, panel eşitlemeyle alır)
    const back = new Date(Date.now() + 2 * 86_400_000);
    back.setUTCSeconds(0, 0);
    rows.push({ id: "mnu-0001", branch: "marina", priceMinor: null, priceMinorL: 0, effectiveFrom: back.toISOString(), createdAt: new Date().toISOString() });
    const synced = await sync.syncSiteMenu("manual");
    assert.ok(synced.status === "ok" || synced.status === "fresh", synced.status);
    assert.ok((await kalem("marina", ref)).bekleyen.some((b) => b.priceMinor === null), "panel satırı aldı");
    const latte = await kalem("tuzla", ref);
    const marina = await kalem("marina", ref);
    const mBefore = (await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, ids.latteM)))[0].price;
    posts.length = 0;
    const r = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_000 }, takipci: "sabitle" });
    assert.deepEqual([r.status, r.body.code, r.body.subeler], [409, "sabitlenemedi", [{ id: "marina", ad: "Marina" }]], JSON.stringify(r.body));
    assert.equal(posts.length, 0, "sabitleme de taban da yazılmadı");
    assert.equal((await db.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, ids.latteM)))[0].price, mBefore);
    assert.equal((await kalem("marina", ref)).surum, marina.surum);
    // Yönetici "birlikte" seçemez (403, hiçbir şey yazılmaz); "sabitle" yöneticiye açık
    const yonetici = { ...actor, role: "yonetici" };
    const no = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_000 }, takipci: "birlikte", actor: yonetici });
    assert.deepEqual([no.status, no.body.code], [403, "not_owner"]);
    assert.equal(posts.length, 0);
    const yS = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_000 }, takipci: "sabitle", actor: yonetici });
    assert.deepEqual([yS.status, yS.body.code], [409, "sabitlenemedi"], "yönetici sabitle ile gelir (aynı ret)");
    // Sahip "birlikte": eski onay gibi taban yazılır (Marina planlı satırla ileride tabana döner)
    const ok = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_000 }, takipci: "birlikte" });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual([ok.body.sabitlenen, (ok.body.item as Kalem).fiyat.priceMinor], [[], 21_000]);
    assert.deepEqual(posts.map((p) => [p.branch ?? null, p.priceMinor ?? null]), [[null, 21_000]], "yalnız taban");
  });
  /** Marina'nın bu kalemdeki bütün satırları silinir: Marina tabanı izler (kendi fiyatı yok) */
  const marinaTabaniIzlesin = async () => {
    rows = rows.filter((r) => !(r.id === "mnu-0001" && r.branch === "marina"));
    const r = await sync.syncSiteMenu("manual");
    assert.ok(r.status === "ok" || r.status === "fresh", r.status);
    assert.equal((await kalem("marina", { siteMenuId: "mnu-0001" })).kendi, false);
  };
  const tabanFiyati = async () => (await db.select({ id: s.products.id, price: s.products.price }).from(s.products).where(sql`${s.products.siteMenuId} = 'mnu-0001'`)).map((p) => p.price).sort();

  test("yetki: yöneticinin eski tabanOnay'ı da 403 not_owner (hiçbir şey yazılmaz); Marina'nın yazımında takipci denetlenmez", async () => {
    await marinaTabaniIzlesin();
    const ref = { siteMenuId: "mnu-0001" };
    const yonetici = { ...actor, role: "yonetici" };
    const latte = await kalem("tuzla", ref);
    const once = await tabanFiyati();
    posts.length = 0;
    const no = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_500 }, tabanOnay: true, actor: yonetici });
    assert.deepEqual([no.status, no.body.code, no.body.subeler], [403, "not_owner", [{ id: "marina", ad: "Marina" }]], JSON.stringify(no.body));
    assert.match(String(no.body.error), /Marina şubesinin fiyatını da birlikte değiştirmeyi yalnız sahip onaylayabilir; Tuzla fiyatı değişmedi/);
    assert.equal(posts.length, 0);
    assert.deepEqual(await tabanFiyati(), once, "Tuzla'nın fiyatı değişmedi");
    // Marina'nın kendi yazımı: takipci anlamsız, yönetici yazar
    const marina = await kalem("marina", ref);
    const m = await fiyat("marina", ref, marina.surum, { set: { priceMinor: 19_500 }, takipci: "birlikte", actor: yonetici });
    assert.equal(m.status, 200, JSON.stringify(m.body));
    assert.deepEqual(await tabanFiyati(), once, "Marina'nın yazımı tabana dokunmaz");
  });

  test("sabitle: Marina sabitlendi ama Tuzla'nın M'si yazılamadı (site 500): 502, yanıtta sabitlenen; Marina'nın fiyatı değişmedi", async () => {
    await marinaTabaniIzlesin();
    const ref = { siteMenuId: "mnu-0001" };
    const latte = await kalem("tuzla", ref);
    const marina = await kalem("marina", ref);
    const once = await tabanFiyati();
    posts.length = 0;
    siteMode = "taban500";
    try {
      const r = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_500 }, takipci: "sabitle" });
      assert.deepEqual([r.status, r.body.code, r.body.sabitlenen], [502, "site", [{ id: "marina", ad: "Marina" }]], JSON.stringify(r.body));
      assert.match(String(r.body.error), /\(Marina bugünkü fiyatında sabitlendi; fiyatı değişmedi, Fiyatlar › Sabitleme'den geri alınabilir\)$/);
    } finally {
      siteMode = "ok";
    }
    assert.deepEqual(posts.map((p) => p.branch ?? null), ["marina", null], "önce Marina'nın satırı, sonra tabanın isteği (site 500 verdi)");
    assert.deepEqual(await tabanFiyati(), once, "Tuzla'nın fiyatı değişmedi");
    const sonra = await kalem("marina", ref);
    assert.deepEqual([sonra.kendi, sonra.fiyat], [true, marina.fiyat], "Marina kendi satırıyla bugünkü fiyatında");
  });

  test("sabitle: Tuzla'nın zamanlı fiyatı panele gelmedi (site açık): 409 sabitlenemedi, hiçbir şey yazılmaz", async () => {
    await marinaTabaniIzlesin();
    const ref = { siteMenuId: "mnu-0001" };
    // Tuzla'nın anı gelmiş ama site tabana işlemediği satırı (appliedAt yok): Marina sitede bu fiyattan satar
    const gecmis = new Date(Date.now() - 3_600_000);
    gecmis.setUTCSeconds(0, 0);
    rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 20_900, priceMinorL: 0, effectiveFrom: gecmis.toISOString(), createdAt: new Date().toISOString() });
    try {
      const synced = await sync.syncSiteMenu("manual");
      assert.ok(synced.status === "ok" || synced.status === "fresh", synced.status);
      const latte = await kalem("tuzla", ref);
      const marina = await kalem("marina", ref);
      const once = await tabanFiyati();
      posts.length = 0;
      const r = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_500 }, takipci: "sabitle" });
      assert.deepEqual([r.status, r.body.code, r.body.subeler, r.body.sabitlenen], [409, "sabitlenemedi", [{ id: "marina", ad: "Marina" }], []], JSON.stringify(r.body));
      assert.match(String(r.body.error), /Tuzla'nın zamanlı fiyatı yürürlüğe girdi/);
      assert.equal(posts.length, 0, "siteye hiçbir şey yazılmadı");
      assert.deepEqual(await tabanFiyati(), once);
      assert.equal((await kalem("marina", ref)).surum, marina.surum);
    } finally {
      rows = rows.filter((x) => x.branch !== "tuzla");
      await sync.syncSiteMenu("manual");
    }
  });

  test("sabitle: sabitlemeden sonra Marina hâlâ tabanı izliyor (site satırı tutmadı): 409 sabitlenemedi + sabitlenen, Tuzla yazılmaz", async () => {
    await marinaTabaniIzlesin();
    const ref = { siteMenuId: "mnu-0001" };
    const latte = await kalem("tuzla", ref);
    const once = await tabanFiyati();
    posts.length = 0;
    siteMode = "yut";
    try {
      const r = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 21_500 }, takipci: "sabitle" });
      assert.deepEqual([r.status, r.body.code, r.body.subeler, r.body.sabitlenen], [409, "sabitlenemedi", [{ id: "marina", ad: "Marina" }], [{ id: "marina", ad: "Marina" }]], JSON.stringify(r.body));
      assert.match(String(r.body.error), /Güncel fiyata bakıp yeniden deneyin$/);
    } finally {
      siteMode = "ok";
    }
    assert.deepEqual(await tabanFiyati(), once, "Tuzla'nın fiyatı değişmedi");
    assert.equal((await kalem("marina", ref)).kendi, false);
  });

  test("oku: panel bildiği takipci değerlerini söyler (Uzaktan iki seçenekli pencereyi buna göre açar)", async () => {
    const r = await oku("tuzla");
    assert.deepEqual(r.body.takipci, ["sabitle", "birlikte"]);
  });
  // ---------------------------------------------------------------- Uzaktan dalga 2: Tuzla'da zamanlı fiyat, iptal

  const iptalEt = (branch: string, ref: Record<string, string>, effectiveFrom: string, surum: string, o: Record<string, unknown> = {}) =>
    call({ v: 1, op: "iptal", requestId: randomUUID(), branch, actor, item: ref, effectiveFrom, surum, ...o });
  const yeniden = async (timed: boolean) => {
    homeTimed = timed;
    const r = await sync.syncSiteMenu("manual");
    assert.ok(r.status === "ok" || r.status === "fresh", r.status);
  };

  test("dalga 2 oku: iptal yeteneği; site Tuzla'ya zamanlı satırı duyurunca Tuzla'nın siteli kalemi zamanlı ve bekleyen satırı görünür", async () => {
    const r = await oku("tuzla");
    assert.equal(r.body.iptal, true);
    const ref = { siteMenuId: "mnu-0001" };
    const once = await kalem("tuzla", ref);
    assert.match(String(once.zamanli), /zamanlı fiyat yok/, "site duyurmadan yalnız Hemen");
    assert.equal(once.anaZamanli, undefined);
    await yeniden(true);
    try {
      const latte = await kalem("tuzla", ref);
      // Eski kasa `zamanli`'deki nedeni görür (notsuz zamanlı pencere açmaz); yeni kasa `anaZamanli` ile açar
      assert.match(String(latte.zamanli), /zamanlı fiyat yok/);
      assert.equal(latte.anaZamanli, true);
      assert.deepEqual(latte.bekleyen, []);
      // Tuzla'nın işlenmiş (appliedAt) ve anı geçmiş satırı sayılmaz, anı gelmemiş satırı bekleyende
      const ileri = tomorrow0500();
      const dun = new Date(Date.now() - 86_400_000).toISOString();
      rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 30_000, priceMinorL: 0, effectiveFrom: new Date(ileri).toISOString(), createdAt: new Date().toISOString() });
      rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 28_000, priceMinorL: 0, effectiveFrom: dun, createdAt: dun, appliedAt: new Date(Date.now() - 80_000_000).toISOString() });
      rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 29_000, priceMinorL: 0, effectiveFrom: new Date(Date.now() - 60_000).toISOString(), createdAt: dun });
      await yeniden(true);
      const sonra = await kalem("tuzla", ref);
      assert.deepEqual(sonra.bekleyen.map((b) => [b.priceMinor, b.effectiveFrom]), [[30_000, new Date(ileri).toISOString()]]);
      assert.deepEqual(sonra.fiyat, latte.fiyat, "bugünkü fiyat değişmedi");
      assert.notEqual(sonra.surum, latte.surum);
    } finally {
      rows = rows.filter((x) => x.branch !== "tuzla");
      await yeniden(false);
    }
  });

  test("dalga 2 fiyat: Tuzla siteli kalem zamanlı satır (site); Marina tabanı izliyorsa onaysız 409, sabitle ile Marina bugünkü fiyatında kalır", async () => {
    await marinaTabaniIzlesin();
    await yeniden(true);
    const ref = { siteMenuId: "mnu-0001" };
    try {
      const latte = await kalem("tuzla", ref);
      const marina = await kalem("marina", ref);
      const once = await tabanFiyati();
      const an = tomorrow0500();
      posts.length = 0;
      const sor = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 24_000 }, effectiveFrom: an });
      assert.deepEqual([sor.status, sor.body.code, sor.body.subeler], [409, "taban_etkiler", [{ id: "marina", ad: "Marina" }]], JSON.stringify(sor.body));
      assert.equal(posts.length, 0);
      const yonetici = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 24_000 }, effectiveFrom: an, takipci: "birlikte", actor: { ...actor, role: "yonetici" } });
      assert.deepEqual([yonetici.status, yonetici.body.code], [403, "not_owner"]);
      assert.equal(posts.length, 0);
      const ok = await fiyat("tuzla", ref, latte.surum, { set: { priceMinor: 24_000 }, effectiveFrom: an, takipci: "sabitle" });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.deepEqual([ok.body.hemen, ok.body.degisti, ok.body.sabitlenen], [false, true, [{ id: "marina", ad: "Marina" }]]);
      // Önce Marina'nın sabitlemesi (Hemen satırı), sonra Tuzla'nın ileri anlı satırı; taban yazılmadı
      const tuzlaSatiri = posts.find((p) => p.branch === "tuzla") as { branchPrice: { priceMinor: number; effectiveFrom: string } } | undefined;
      assert.ok(tuzlaSatiri, "Tuzla satırı siteye gitti");
      assert.equal(tuzlaSatiri.branchPrice.priceMinor, 24_000);
      assert.equal(Date.parse(tuzlaSatiri.branchPrice.effectiveFrom), Date.parse(an));
      assert.ok(posts.some((p) => p.branch === "marina"), "Marina sabitlendi");
      assert.deepEqual(await tabanFiyati(), once, "Tuzla'nın bugünkü fiyatı değişmedi");
      const sonra = await kalem("tuzla", ref);
      assert.deepEqual(sonra.bekleyen.map((b) => [b.priceMinor, Date.parse(b.effectiveFrom)]), [[24_000, Date.parse(an)]]);
      const m = await kalem("marina", ref);
      assert.deepEqual([m.kendi, m.fiyat], [true, marina.fiyat], "Marina kendi satırıyla bugünkü fiyatında");
      const log = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Uzaktan'dan fiyat")).orderBy(desc(s.activityLog.id)).limit(1);
      assert.match(String(log[0]?.detail), /^Tuzla · Latte: .+05:00'ten/);
    } finally {
      rows = rows.filter((x) => x.branch !== "tuzla");
      await yeniden(false);
    }
  });

  test("dalga 2 iptal: Tuzla'nın bekleyen satırı; Marina tabanı izlerken yönetici 403, sahip iptal eder; Marina kendi fiyatındaysa yönetici de", async () => {
    await marinaTabaniIzlesin();
    const ref = { siteMenuId: "mnu-0001" };
    const an = new Date(tomorrow0500()).toISOString();
    rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 25_000, priceMinorL: 0, effectiveFrom: an, createdAt: new Date().toISOString() });
    await yeniden(true);
    try {
      let latte = await kalem("tuzla", ref);
      assert.equal(latte.bekleyen.length, 1);
      posts.length = 0;
      const yonetici = await iptalEt("tuzla", ref, an, latte.surum, { actor: { ...actor, role: "yonetici" } });
      assert.deepEqual([yonetici.status, yonetici.body.code, yonetici.body.subeler], [403, "not_owner", [{ id: "marina", ad: "Marina" }]], JSON.stringify(yonetici.body));
      assert.equal(posts.length, 0, "hiçbir şey silinmedi");
      const eski = await iptalEt("tuzla", ref, an, "000000000000");
      assert.deepEqual([eski.status, eski.body.code], [409, "stale"]);
      const yok = await iptalEt("tuzla", ref, new Date(Date.parse(an) + 3_600_000).toISOString(), latte.surum);
      assert.deepEqual([yok.status, yok.body.code], [409, "stale"]);
      const body = { v: 1, op: "iptal", requestId: randomUUID(), branch: "tuzla", actor, item: ref, effectiveFrom: an, surum: latte.surum };
      const ok = await call(body);
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.body.iptal, true);
      assert.match(String(ok.body.mesaj), /^Tuzla · Latte: .+ bekleyen 250\s₺ iptal edildi$/u);
      assert.deepEqual((ok.body.item as Kalem).bekleyen, []);
      assert.deepEqual((posts[0] as { branchPrice: unknown }).branchPrice, { effectiveFrom: an, cancel: true });
      // Aynı istek kimliği: saklı yanıt, siteye ikinci kez gitmez
      const again = await call(body);
      assert.deepEqual([again.status, posts.length], [200, 1]);
      const log = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Uzaktan'dan fiyat iptali"));
      assert.equal(log.length, 1);
      // Marina kendi fiyatındayken Tuzla'nın satırı onu etkilemez: yönetici iptal eder
      rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 25_500, priceMinorL: 0, effectiveFrom: an, createdAt: new Date().toISOString() });
      rows.push({ id: "mnu-0001", branch: "marina", priceMinor: 19_000, priceMinorL: 21_000, effectiveFrom: new Date(Date.now() - 86_400_000).toISOString(), createdAt: new Date().toISOString() });
      await yeniden(true);
      latte = await kalem("tuzla", ref);
      const y = await iptalEt("tuzla", ref, an, latte.surum, { actor: { ...actor, role: "yonetici" } });
      assert.equal(y.status, 200, JSON.stringify(y.body));
    } finally {
      rows = rows.filter((x) => x.branch !== "tuzla");
      await marinaTabaniIzlesin();
      await yeniden(false);
    }
  });

  test("yetki: yalnız Tuzla'yla sınırlı kişi tabanı izleyen Marina'yı etkileyemez (birlikte, eski onay, sabitle, zamanlı, iptal); şubenin adı söylenmez; Marina da onunsa bugünkü kural", async () => {
    await marinaTabaniIzlesin();
    const [u] = await db.insert(s.users).values({ email: "sinirli@ornek.test", name: "Sınırlı", passwordHash: "x", role: "admin", branchScoped: true }).returning({ id: s.users.id });
    await db.insert(s.userBranchScopes).values({ userId: u.id, branchId: "tuzla" });
    const kisi = { ...actor, email: "sinirli@ornek.test" };
    const ref = { siteMenuId: "mnu-0001" };
    const an = new Date(tomorrow0500()).toISOString();
    try {
      let latte = await kalem("tuzla", ref);
      posts.length = 0;
      const kapali = (r: { status: number; body: Record<string, unknown> }, ne: string) => {
        assert.deepEqual([r.status, r.body.code], [403, "not_admin"], `${ne}: ${JSON.stringify(r.body)}`);
        assert.doesNotMatch(JSON.stringify(r.body), /marina/i, `${ne}: öbür şubenin adı yok`);
        assert.equal(posts.length, 0, `${ne}: hiçbir şey yazılmadı`);
      };
      const set = { priceMinor: latte.fiyat.priceMinor + 700 };
      for (const [ne, ek] of [["sorusuz", {}], ["birlikte", { takipci: "birlikte" }], ["eski onay", { tabanOnay: true }], ["sabitle", { takipci: "sabitle" }]] as const) kapali(await fiyat("tuzla", ref, latte.surum, { set, actor: kisi, ...ek }), ne);
      rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 25_000, priceMinorL: 0, effectiveFrom: an, createdAt: new Date().toISOString() });
      await yeniden(true);
      latte = await kalem("tuzla", ref);
      const sonra = new Date(Date.parse(an) + 86_400_000).toISOString();
      kapali(await fiyat("tuzla", ref, latte.surum, { set, effectiveFrom: sonra, takipci: "birlikte", actor: kisi }), "zamanlı");
      kapali(await iptalEt("tuzla", ref, an, latte.surum, { actor: kisi }), "iptal");
      // Marina da onunsa kural bugünkü gibi: sorulur, adı söylenir
      await db.insert(s.userBranchScopes).values({ userId: u.id, branchId: "marina" });
      const sor = await fiyat("tuzla", ref, latte.surum, { set, effectiveFrom: sonra, actor: kisi });
      assert.deepEqual([sor.status, sor.body.code, sor.body.subeler], [409, "taban_etkiler", [{ id: "marina", ad: "Marina" }]]);
      assert.equal((await iptalEt("tuzla", ref, an, latte.surum, { actor: kisi })).status, 200);
    } finally {
      await db.delete(s.users).where(eq(s.users.id, u.id));
      rows = rows.filter((x) => x.branch !== "tuzla");
      await yeniden(false);
    }
  });

  test("dalga 2 fiyat: Tuzla'da yalnız L'nin zamanlı satırı M'yi bugünkü değeriyle taşır; eski kasanın zamanlı isteği de yazılır", async () => {
    const ref = { siteMenuId: "mnu-0001" };
    // Marina kendi fiyatında: Tuzla'nın satırı onu etkilemez (öteki şubeler sorulmaz)
    rows.push({ id: "mnu-0001", branch: "marina", priceMinor: 19_000, priceMinorL: 21_000, effectiveFrom: new Date(Date.now() - 86_400_000).toISOString(), createdAt: new Date().toISOString() });
    await yeniden(true);
    try {
      const latte = await kalem("tuzla", ref);
      const an = tomorrow0500();
      posts.length = 0;
      const ok = await fiyat("tuzla", ref, latte.surum, { set: { priceMinorL: 26_000 }, effectiveFrom: an });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      const satir = posts.find((p) => p.branch === "tuzla") as { branchPrice: { priceMinor: number; priceMinorL: number } } | undefined;
      assert.ok(satir, "Tuzla satırı siteye gitti");
      assert.deepEqual([satir.branchPrice.priceMinor, satir.branchPrice.priceMinorL], [latte.fiyat.priceMinor, 26_000], "M bugünkü değeriyle satırda");
      const sonra = await kalem("tuzla", ref);
      assert.deepEqual(sonra.bekleyen.map((b) => [b.priceMinor, b.priceMinorL]), [[latte.fiyat.priceMinor, 26_000]]);
      assert.deepEqual(sonra.fiyat, latte.fiyat, "bugünkü fiyat değişmedi");
    } finally {
      rows = rows.filter((x) => x.branch !== "tuzla");
      await marinaTabaniIzlesin();
      await yeniden(false);
    }
  });

  test("dalga 2 iptal: Marina'nın siteli satırı; iptal Tuzla'nın bekleyen fiyatını Marina'ya geçirecekse yalnız sahip, geçirmeyecekse yönetici de", async () => {
    await marinaTabaniIzlesin();
    const ref = { siteMenuId: "mnu-0001" };
    const an = new Date(tomorrow0500()).toISOString();
    const sonra = new Date(Date.parse(an) + 3_600_000).toISOString();
    const yonetici = { ...actor, role: "yonetici" };
    // Marina tabanı izliyor, yarın 05:00'ten kendi fiyatı; Tuzla'nın bekleyen fiyatı bir saat sonra
    rows.push({ id: "mnu-0001", branch: "marina", priceMinor: 19_500, priceMinorL: 21_500, effectiveFrom: an, createdAt: new Date().toISOString() });
    rows.push({ id: "mnu-0001", branch: "tuzla", priceMinor: 26_000, priceMinorL: 0, effectiveFrom: sonra, createdAt: new Date().toISOString() });
    await yeniden(true);
    try {
      let m = await kalem("marina", ref);
      assert.deepEqual(m.bekleyen.map((b) => b.effectiveFrom), [an]);
      posts.length = 0;
      const no = await iptalEt("marina", ref, an, m.surum, { actor: yonetici });
      assert.deepEqual([no.status, no.body.code, no.body.subeler], [403, "not_owner", [{ id: "marina", ad: "Marina" }]], JSON.stringify(no.body));
      assert.match(String(no.body.error), /yalnız sahip/);
      assert.equal(posts.length, 0, "hiçbir şey silinmedi");
      const ok = await iptalEt("marina", ref, an, m.surum);
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.deepEqual((posts[0] as { branch: string; branchPrice: unknown }).branchPrice, { effectiveFrom: an, cancel: true });
      assert.equal((posts[0] as { branch: string }).branch, "marina");
      // Tuzla'nın bekleyen satırı yokken iptal Marina'yı yalnız bugünkü tabana döndürür: yönetici de iptal eder
      rows = rows.filter((x) => x.branch !== "tuzla");
      rows.push({ id: "mnu-0001", branch: "marina", priceMinor: 19_500, priceMinorL: 21_500, effectiveFrom: an, createdAt: new Date().toISOString() });
      await yeniden(true);
      m = await kalem("marina", ref);
      const y = await iptalEt("marina", ref, an, m.surum, { actor: yonetici });
      assert.equal(y.status, 200, JSON.stringify(y.body));
    } finally {
      rows = rows.filter((x) => x.branch !== "tuzla");
      await marinaTabaniIzlesin();
      await yeniden(false);
    }
  });

  test("dalga 2 iptal: sitesiz kalemin Marina'daki bekleyen satırı panelden silinir (işaret oynar); yürürlükteki satır iptal edilmez", async () => {
    const ref = { id: String(ids.kekItem) };
    const kek = await kalem("marina", ref);
    const an = tomorrow0500();
    const w = await fiyat("marina", ref, kek.surum, { set: { priceMinor: 9_900 }, effectiveFrom: an });
    assert.equal(w.status, 200, JSON.stringify(w.body));
    const bekleyen = await kalem("marina", ref);
    assert.deepEqual(bekleyen.bekleyen.map((b) => b.priceMinor), [9_900]);
    const n = await counter("marina");
    const ok = await iptalEt("marina", ref, bekleyen.bekleyen[0].effectiveFrom, bekleyen.surum);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual((ok.body.item as Kalem).bekleyen, []);
    assert.equal((ok.body.item as Kalem).surum, kek.surum, "satırlar iptalden önceki gibi");
    assert.ok((await counter("marina")) > n, "Marina'nın menü işareti oynadı");
    const kalan = await db.select().from(s.saleItemBranchPrices).where(and(eq(s.saleItemBranchPrices.saleItemId, ids.kekItem), eq(s.saleItemBranchPrices.branchId, "marina"), sql`${s.saleItemBranchPrices.effectiveFrom} > now()`));
    assert.equal(kalan.length, 0);
    // Gövde: anı zorunlu, op bilinmiyorsa 400
    const bozuk = await call({ v: 1, op: "iptal", requestId: randomUUID(), branch: "marina", actor, item: ref, surum: kek.surum });
    assert.deepEqual([bozuk.status, bozuk.body.code, bozuk.body.field], [400, "invalid", "effectiveFrom"]);
  });
});
