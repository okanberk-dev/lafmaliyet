// Kasanın geçiş raporu ucu ve `panel` kipine alma (tasarım docs/planlar/kasa-menu-panelden.md §5.3, §11.1 P6;
// docs/ASILPOS.md › Kasanın geçiş raporu), gerçek Postgres'te, ucun (route.POST) ve eylemin kendisiyle:
// - imza: imzasız, hiçbir şubenin olmayan anahtarla, başka ucun imzasıyla ve 5 dakikadan eski istek 401; hiçbir şey yazılmaz;
// - başka şubenin anahtarı (gövdede ya da sorguda başka şube) 409 `wrong_branch`; hiçbir şey yazılmaz;
// - bozuk gövde 400 (alanıyla), bilinmeyen sorgu 400, büyük gövde 413, şube başına dakikada 12'den çok 429;
// - geçerli rapor 200; şubenin son raporu panelin aldığı anla saklanır, sonraki üzerine yazar; kip ve işaret değişmez;
// - eylem: rapor yokken, engelleyen satırlı raporda, eski raporda ve şube `karma`da değilken `panel` reddedilir (kip ve
//   işaret aynı); engelsiz ve taze raporda kabul edilir (İşlem geçmişi, işaret, menü ucunun `kaynak`ı); geri alma `karma`;
//   yalnız yönetici;
// - kartın verisi: panelin istediği ve kasanın bildirdiği kip, rapor ve panelin şartı.
// - ikiz engeli (tasarım §4.2 madde 4): panel `panel` istese de kasa `panel`'i bildirene dek şubenin menüsündeki bağsız
//   kalem siteye bağlanmaz (K4: kasa "Panele geç"e dek `karma`da kalır, site eşitlemesi tam çalışır); bildirince serbest.
//
// MENU_GECIS_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_menu_gecis_<pid>) açar,
// sonunda siler.
// Çalıştırma: MENU_GECIS_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/menu-gecis-raporu-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { GECIS_RAPORU_MAX_BYTES, GECIS_RAPORU_TAZE_MS } from "../src/lib/menu/gecis-raporu";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MENU_GECIS_TEST_DATABASE_URL;
const DB_NAME = `lm_menu_gecis_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const KEY_M = "marina-kasasi-uydurma-anahtar-0123456789-abcdef";
const KEY_T = "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh";
const KEY_X = "hicbir-kasanin-olmayan-uydurma-anahtar-0123456789";
const RAPOR = "https://panel.ornek.invalid/api/panel/pos/menu/rapor";
const MENU = "https://panel.ornek.invalid/api/panel/pos/menu";

/** Kasanın gönderdiği gövde (kasa deposu server/sync/panel-menu.ts › raporuGonder) */
const temiz = (sube = "marina") => ({
  version: 1,
  sube,
  isaret: "0.0",
  kaynak: "karma",
  kip: "karma",
  at: new Date().toISOString(),
  engelleyen: 0,
  genel: [] as string[],
  sayilar: { eslesen: 131, alanFarki: 0, kasadaVar: 0, eskiSite: 4, paneldeVar: 2, cakisan: 0, yerel: 3, zatenPanel: 0 },
  satirlar: [{ tur: "panelde-var", ad: "Fıstıklı Kurabiye", panelId: "207", siteMenuId: null, detay: "₺90,00 · Tatlı", engeller: false }] as Record<string, unknown>[],
});
const engelli = () => ({
  ...temiz(),
  engelleyen: 1,
  satirlar: [{ tur: "kasada-var", ad: "Mocha", panelId: null, siteMenuId: "mnu-0200", detay: "kasada satışta, panelin listesinde yok", engeller: true }],
});

describe("kasanın geçiş raporu ve panel kipi: veritabanında", { skip: !SERVER_URL && "MENU_GECIS_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let raporRoute: typeof import("../src/app/api/panel/pos/menu/rapor/route");
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let menu: typeof import("../src/server/asilpos/menu");
  let rapor: typeof import("../src/server/asilpos/menu-rapor");
  let kip: typeof import("../src/server/actions/menu-kaynagi");
  const me = { id: 0, name: "Deneme Yönetici", email: "yonetici@ornek.test", role: "admin" as string, branchId: null };
  const afters: (() => unknown)[] = [];
  const infos: string[] = [];

  /** İmzalı (ya da `key: null` ile imzasız) POST */
  const post = async (key: string | null, body: unknown, o: { query?: Record<string, string>; signUrl?: string; signedAt?: number; length?: number } = {}) => {
    const u = new URL(RAPOR);
    for (const [k, v] of Object.entries(o.query ?? {})) u.searchParams.set(k, v);
    const raw = typeof body === "string" ? body : JSON.stringify(body);
    const headers: Record<string, string> = { "content-type": "application/json", ...(key ? signedHeaders(key, "POST", o.signUrl ? new URL(o.signUrl) : u, raw, o.signedAt ?? Date.now()) : {}) };
    if (o.length !== undefined) headers["content-length"] = String(o.length);
    const saved = { info: console.info };
    console.info = (...a: unknown[]) => void infos.push(a.map(String).join(" "));
    let res: Response;
    try {
      res = await raporRoute.POST(new Request(u.href, { method: "POST", headers, body: raw }) as unknown as NextRequest);
    } finally {
      Object.assign(console, saved);
    }
    const text = await res.text();
    return { status: res.status, cache: res.headers.get("cache-control"), retryAfter: res.headers.get("retry-after"), body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null };
  };
  /** Kasanın menü sorusu (uyguladığı işaret ve kip ile); yanıttan sonraki yazım koşulur */
  const askMenu = async (key: string, query: Record<string, string> = {}) => {
    const u = new URL(MENU);
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    const saved = { info: console.info };
    console.info = () => {};
    let res: Response;
    try {
      res = await menuRoute.GET(new Request(u.href, { headers: signedHeaders(key, "GET", u, "", Date.now()) }) as unknown as NextRequest);
    } finally {
      Object.assign(console, saved);
    }
    const text = await res.text();
    for (const fn of afters.splice(0)) await fn();
    return { status: res.status, body: JSON.parse(text) as Record<string, unknown> };
  };
  const state = async (key: string) => ((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value ?? null) as Record<string, unknown> | null;
  const counter = async (branchId: string) => Number((await state(`pos_menu:${branchId}`))?.n ?? 0);
  const kipOf = async (branchId: string) => ((await db.select({ value: s.branchSettings.value }).from(s.branchSettings).where(sql`${s.branchSettings.branchId} = ${branchId} and ${s.branchSettings.grp} = 'pos.menu'`))[0]?.value as { kaynak?: string } | undefined)?.kaynak ?? "site";
  const logs = async () => db.select({ detail: s.activityLog.detail, branchId: s.activityLog.branchId }).from(s.activityLog).where(eq(s.activityLog.action, "Menünün kaynağı"));
  const setAlindi = (branchId: string, at: Date) =>
    db.execute(sql`update integration_state set value = jsonb_set(value, '{alindi}', to_jsonb(${at.toISOString()}::text)) where key = ${`pos_menu_rapor:${branchId}`}`);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "menu-gecis-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET", "KARAOKE_SYNC_SECRET"]) delete process.env[k];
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
    const { UserError } = await import("../src/server/user-error");
    const [a] = await db.insert(s.users).values({ email: me.email, name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    // Oturum taklidi: yönetici değilse eylem hiçbir şey yapmadan düşer (gerçek requireAdmin ana ekrana yönlendirir)
    const requireAdmin = async () => {
      if (me.role !== "admin") throw new UserError("Bu işlem yalnız yöneticinin");
      return me;
    };
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin, getCurrentUser: async () => me });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    raporRoute = await import("../src/app/api/panel/pos/menu/rapor/route");
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    menu = await import("../src/server/asilpos/menu");
    rapor = await import("../src/server/asilpos/menu-rapor");
    kip = await import("../src/server/actions/menu-kaynagi");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of [["marina", KEY_M], ["tuzla", KEY_T]] as const) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`DELETE FROM integration_state WHERE key LIKE 'pos_menu%'`);
    await db.execute(sql`DELETE FROM branch_settings WHERE grp = 'pos.menu'`);
    await db.execute(sql`DELETE FROM activity_log WHERE action = 'Menünün kaynağı'`);
    rapor.menuRaporuLimiter.reset();
    menu.posMenuLimiter.reset();
    me.role = "admin";
    afters.length = 0;
    infos.length = 0;
  });

  test("imza: imzasız, yabancı anahtarlı, başka ucun imzasını taşıyan ve 5 dakikadan eski istek 401; hiçbir şey yazılmaz", async () => {
    const imzasiz = await post(null, temiz());
    assert.deepEqual([imzasiz.status, imzasiz.body, imzasiz.cache], [401, { error: "unauthorized" }, "no-store"]);
    assert.equal((await post(KEY_X, temiz())).status, 401, "hiçbir kasanın anahtarı değil");
    assert.equal((await post(KEY_M, temiz(), { signUrl: MENU })).status, 401, "menü ucunun imzası rapor ucunda geçmez");
    assert.equal((await post(KEY_M, temiz(), { signedAt: Date.now() - 6 * 60_000 })).status, 401);
    // Gövde imzaya girer: imzalanandan başka gövde geçmez
    const body = JSON.stringify(temiz());
    const u = new URL(RAPOR);
    const headers = { "content-type": "application/json", ...signedHeaders(KEY_M, "POST", u, body, Date.now()) };
    const res = await raporRoute.POST(new Request(u.href, { method: "POST", headers, body: body.replace("131", "132") }) as unknown as NextRequest);
    assert.equal(res.status, 401);
    assert.equal(await state("pos_menu_rapor:marina"), null, "reddedilen istek rapor yazmaz");
    assert.ok(infos.every((l) => /^\[asilpos menu rapor\] anahtar=- durum=401/.test(l)), infos.join("\n"));
  });

  test("başka şubenin anahtarı: gövdede ya da sorguda başka şube 409 wrong_branch; hiçbir şey yazılmaz", async () => {
    const r = await post(KEY_T, temiz("marina"));
    assert.deepEqual([r.status, r.body], [409, { error: "wrong_branch", sube: "marina", expected: "tuzla" }]);
    const q = await post(KEY_M, temiz("marina"), { query: { sube: "tuzla" } });
    assert.deepEqual([q.status, q.body], [409, { error: "wrong_branch", sube: "tuzla", expected: "marina" }]);
    assert.equal(await state("pos_menu_rapor:marina"), null);
    assert.equal(await state("pos_menu_rapor:tuzla"), null);
    // Anahtarın kendi şubesi: kabul
    assert.equal((await post(KEY_T, temiz("tuzla"))).status, 200);
    assert.equal(await state("pos_menu_rapor:marina"), null, "Tuzla'nın raporu Marina'ya yazılmaz");
  });

  test("bozuk gövde 400 alanıyla; bilinmeyen sorgu 400; büyük gövde 413; dakikada 12'den çok 429", async () => {
    assert.deepEqual((await post(KEY_M, "{bozuk")).body, { error: "invalid", field: "body" });
    assert.deepEqual((await post(KEY_M, { ...temiz(), version: 2 })).body, { error: "invalid", field: "version" });
    assert.deepEqual((await post(KEY_M, { ...temiz(), kip: "kasa" })).body, { error: "invalid", field: "kip" });
    assert.deepEqual((await post(KEY_M, { ...temiz(), satirlar: Array(51).fill(temiz().satirlar[0]) })).body, { error: "invalid", field: "satirlar" });
    assert.deepEqual((await post(KEY_M, { ...engelli(), engelleyen: 0 })).body, { error: "invalid", field: "engelleyen" }, "engelleyen satır sayılmadan gelemez");
    const bad = await post(KEY_M, { ...temiz(), version: 2 });
    assert.equal(bad.status, 400);
    assert.deepEqual((await post(KEY_M, temiz(), { query: { baska: "1" } })).body, { error: "invalid", field: "baska" });
    assert.equal(await state("pos_menu_rapor:marina"), null);
    // Büyük gövde: başlığa göre okunmadan, başlıksız da imzadan önce
    assert.deepEqual((await post(KEY_M, temiz(), { length: GECIS_RAPORU_MAX_BYTES + 1 })).body, { error: "too_large" });
    const big = { ...temiz(), genel: ["x".repeat(GECIS_RAPORU_MAX_BYTES)], engelleyen: 1 };
    assert.equal((await post(KEY_M, big)).status, 413);
    // Hız sınırı: şube başına (imzası tutan istekler sayılır); öbür şube etkilenmez
    rapor.menuRaporuLimiter.reset();
    for (let i = 0; i < 12; i++) assert.equal((await post(KEY_M, temiz())).status, 200);
    const limited = await post(KEY_M, temiz());
    assert.deepEqual([limited.status, limited.body, limited.retryAfter], [429, { error: "rate_limited" }, "60"]);
    assert.equal((await post(KEY_T, temiz("tuzla"))).status, 200);
  });

  test("geçerli rapor 200; son rapor panelin aldığı anla saklanır, sonraki üzerine yazar; kip ve işaret değişmez", async () => {
    const c = await counter("marina");
    const r = await post(KEY_M, { ...temiz(), panele: null, kesilen: 0 });
    assert.deepEqual([r.status, r.body, r.cache], [200, { ok: true, engelleyen: 0 }, "no-store"]);
    const saved = await state("pos_menu_rapor:marina");
    assert.ok(saved && typeof saved.alindi === "string" && Math.abs(Date.parse(saved.alindi) - Date.now()) < 60_000);
    assert.equal(saved.panele, undefined, "bilinmeyen alan saklanmaz");
    assert.deepEqual((saved.sayilar as Record<string, number>).eslesen, 131);
    assert.ok(infos.some((l) => l === "[asilpos menu rapor] anahtar=marina durum=200 engelleyen=0"), infos.join("\n"));
    // Sonraki rapor üzerine yazar
    assert.deepEqual((await post(KEY_M, engelli())).body, { ok: true, engelleyen: 1 });
    assert.equal((await state("pos_menu_rapor:marina"))!.engelleyen, 1);
    // Uç kipe ve işarete dokunmaz
    assert.equal(await kipOf("marina"), "site");
    assert.equal(await counter("marina"), c);
    assert.deepEqual(await logs(), []);
  });

  test("eylem: raporsuz, engelli, eski raporda ve karma değilken panel reddedilir; engelsiz ve taze raporda kabul; geri alma karma", async () => {
    // Şube sitede: önce geçiş dönemi
    await post(KEY_M, temiz());
    const sitede = await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" });
    assert.equal(sitede.ok, false);
    assert.match(sitede.ok ? "" : sitede.error, /Önce geçiş dönemine alın/);
    assert.equal(await kipOf("marina"), "site");
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "marina", kaynak: "karma" }), { ok: true, data: { changed: true, kaynak: "karma" } });
    const c = await counter("marina");
    // Rapor yok
    await db.execute(sql`DELETE FROM integration_state WHERE key = 'pos_menu_rapor:marina'`);
    const yok = await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" });
    assert.match(yok.ok ? "" : yok.error, /Kasanın karşılaştırma raporu yok/);
    // Engelleyen satırlı rapor: eylem sunucuda reddeder, kip ve işaret aynı
    assert.equal((await post(KEY_M, engelli())).status, 200);
    const engel = await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" });
    assert.equal(engel.ok, false);
    assert.match(engel.ok ? "" : engel.error, /Kasanın raporunda 1 engel var/);
    // Yalnız genel engel (ör. liste tam gelmedi) de reddeder
    assert.equal((await post(KEY_M, { ...temiz(), genel: ["Asil yönetim panelinin listesi tam gelmedi"], engelleyen: 1 })).status, 200);
    assert.equal((await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" })).ok, false);
    // Engelsiz ama eski rapor
    assert.equal((await post(KEY_M, temiz())).status, 200);
    await setAlindi("marina", new Date(Date.now() - GECIS_RAPORU_TAZE_MS - 60_000));
    const eski = await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" });
    assert.match(eski.ok ? "" : eski.error, /çok eski/);
    assert.equal(await kipOf("marina"), "karma");
    assert.equal(await counter("marina"), c, "reddedilen eylem işareti oynatmaz");
    assert.equal((await logs()).length, 1, "yalnız karma");
    // Yönetici olmayan alamaz
    assert.equal((await post(KEY_M, temiz())).status, 200);
    me.role = "staff";
    assert.equal((await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" })).ok, false);
    assert.equal(await kipOf("marina"), "karma");
    me.role = "admin";
    // Engelsiz ve taze: kabul
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" }), { ok: true, data: { changed: true, kaynak: "panel" } });
    assert.equal(await kipOf("marina"), "panel");
    assert.equal(await counter("marina"), c + 1, "kip yazımı işareti oynatır");
    const log = (await logs()).at(-1)!;
    assert.equal(log.branchId, "marina");
    assert.match(log.detail ?? "", /^Marina: laffogato\.net ve Asil yönetim paneli \(geçiş dönemi\) → Asil yönetim paneli \(kasanın raporu engelsiz: 131 eşleşen, 2 açılacak; /);
    assert.equal((await askMenu(KEY_M)).body.kaynak, "panel");
    assert.equal((await askMenu(KEY_T)).body.kaynak, "site", "öbür şubenin kipi değişmez");
    // Aynı kip yeniden: hiçbir şey yazılmaz (rapor sonradan engelli olsa da)
    assert.equal((await post(KEY_M, engelli())).status, 200);
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" }), { ok: true, data: { changed: false, kaynak: "panel" } });
    // Geri alma: karma (rapor şartı yok)
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "marina", kaynak: "karma" }), { ok: true, data: { changed: true, kaynak: "karma" } });
    assert.equal((await askMenu(KEY_M)).body.kaynak, "karma");
    // Siteye geri al
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "marina", kaynak: "site" }), { ok: true, data: { changed: true, kaynak: "site" } });
  });

  test("ikiz engeli: panel `panel` istese de kasa `panel`'i bildirene dek bağsız kalem siteye bağlanmaz; bildirince serbest", async () => {
    const { karmaMemberBranches, karmaSiteBlock } = await import("../src/server/menu/sale-items");
    const [cat] = await db.insert(s.categories).values({ name: "İkiz Engeli Kategorisi" }).returning({ id: s.categories.id });
    const [item] = await db.insert(s.saleItems).values({ name: "İkiz Kurabiye", categoryId: cat.id, origin: "panel" }).returning({ id: s.saleItems.id });
    const [p] = await db.insert(s.products).values({ categoryId: cat.id, name: "İkiz Kurabiye", size: "Tek", price: 90, saleItemId: item.id }).returning({ id: s.products.id });
    await db.insert(s.saleItemBranches).values({ saleItemId: item.id, branchId: "marina", onMenu: true });
    const setKip = (k: "site" | "karma" | "panel") => db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", k, "test"));
    /** Bağlama çekirdeğinin ve "Sitede aç ve bağla" / "Müşteri menüsünde de göster" denetiminin gördüğü engel */
    const engel = async () => ({
      uye: [...(await karmaMemberBranches(db, [p.id])).values()].flat(),
      bagla: await karmaSiteBlock(db, { productIds: [p.id] }),
      yeni: await karmaSiteBlock(db, { name: "İkiz Kurabiye" }),
    });
    const engelli = { uye: ["Marina"], bagla: ["Marina"], yeni: ["Marina"] };
    const serbest = { uye: [], bagla: [], yeni: [] };
    /** Kasanın menü sorusu: uyguladığı işaret ve kip (panel `pos_menu_kasa:<şube>`'ye yazar) */
    const kasaBildirir = async (key: string, k: "karma" | "panel") => {
      const isaret = String((await askMenu(key)).body.isaret);
      assert.equal((await askMenu(key, { uygulanan: isaret, kip: k })).status, 200);
    };
    assert.deepEqual(await engel(), serbest, "kip site: engel yok");
    await setKip("karma");
    assert.deepEqual(await engel(), engelli, "karma");
    // Panel'e alındı, kasa henüz hiç bildirmedi: engel sürer
    await setKip("panel");
    assert.deepEqual(await engel(), engelli, "panel istendi, kasanın bildirimi yok");
    // Kasa hâlâ karma'da ("Panele geç" bekleniyor): engel sürer
    await kasaBildirir(KEY_M, "karma");
    assert.equal((await state("pos_menu_kasa:marina"))!.kip, "karma");
    assert.deepEqual(await engel(), engelli, "kasa karma'da");
    // Başka şubenin kasasının panel bildirimi Marina'yı serbest bırakmaz
    await db.transaction((tx) => menu.writeMenuKaynagi(tx, "tuzla", "panel", "test"));
    await kasaBildirir(KEY_T, "panel");
    assert.deepEqual(await engel(), engelli, "Tuzla'nın bildirimi Marina'nın değil");
    // Kasa panel'e geçtiğini bildirdi: serbest (site eşitlemesi kasada daraldı, ürün açmaz)
    await kasaBildirir(KEY_M, "panel");
    assert.deepEqual(await engel(), serbest, "kasa panel'de");
    // Panel karma'ya geri alındı (kasa gün kapanınca döner): kasanın eski panel bildirimine bakılmaz, engel geri gelir
    await setKip("karma");
    assert.deepEqual(await engel(), engelli, "panel karma'ya döndü");
    // Kasa menüsünden çıkarılmış kalem engellemez
    await setKip("panel");
    await kasaBildirir(KEY_M, "karma");
    await db.update(s.saleItemBranches).set({ onMenu: false }).where(eq(s.saleItemBranches.saleItemId, item.id));
    assert.deepEqual(await engel(), serbest, "şubenin menüsünde değil");
  });

  test("kartın verisi: panelin istediği ve kasanın bildirdiği kip, rapor ve panelin şartı", async () => {
    let v = await rapor.menuGecisGorunumu("marina", { site: true }, db);
    assert.deepEqual([v.kaynak, v.kasa, v.rapor], ["site", null, null]);
    assert.match(v.panelEngeli ?? "", /Önce geçiş dönemine alın/);
    await kip.setMenuKaynagi({ branchId: "marina", kaynak: "karma" });
    // Kasa menüyü sorar ve uyguladığını bildirir
    const isaret = String((await askMenu(KEY_M)).body.isaret);
    await askMenu(KEY_M, { uygulanan: isaret, kip: "karma" });
    v = await rapor.menuGecisGorunumu("marina", { site: true }, db);
    assert.equal(v.kaynak, "karma");
    assert.equal(v.isaret, isaret);
    assert.deepEqual([v.kasa?.uygulanan, v.kasa?.kip], [isaret, "karma"]);
    assert.match(v.panelEngeli ?? "", /raporu yok/);
    assert.equal((await post(KEY_M, { ...engelli(), isaret })).status, 200);
    v = await rapor.menuGecisGorunumu("marina", { site: true }, db);
    assert.equal(v.rapor?.satirlar[0].ad, "Mocha");
    assert.match(v.panelEngeli ?? "", /1 engel/);
    assert.equal((await post(KEY_M, { ...temiz(), isaret })).status, 200);
    v = await rapor.menuGecisGorunumu("marina", { site: true }, db);
    assert.equal(v.panelEngeli, null);
    assert.equal(v.rapor?.engelleyen, 0);
    // Tuzla'nın verisi Marina'nınkinden ayrı
    const t = await rapor.menuGecisGorunumu("tuzla", { site: true }, db);
    assert.deepEqual([t.kaynak, t.kasa, t.rapor], ["site", null, null]);
    // Siteli şubede `panel` hiçbir zaman raporsuz değil (DS-1 Tuzla ve Marina'yı değiştirmez)
    assert.deepEqual([v.raporsuz, t.raporsuz], [false, false]);
  });

  test("sitesiz şube (DS-1): kasası kurulu değilse panel raporsuz alınır; kurulu kasada bugünkü gibi reddedilir; karma hiç; Marina aynı", async () => {
    const { writeKasaKaydi } = await import("../src/server/asilpos/kasa-durumu");
    const { MENU_KAYNAGI_PANEL_SITESIZ, MENU_KAYNAGI_SITESIZ, MENU_KAYNAGI_SITESIZ_KURULU } = await import("../src/lib/menu/pos-menu");
    await db.insert(s.branches).values({ id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", sortOrder: 9, features: ["yemek_karti"] }).onConflictDoNothing();
    await db.execute(sql`DELETE FROM integration_state WHERE key = 'asilpos.kasa:kadikoy'`);
    // Kartın verisi: kasa kurulu değil, rapor şartı yok
    let v = await rapor.menuGecisGorunumu("kadikoy", { site: false }, db);
    assert.deepEqual([v.kaynak, v.raporsuz, v.panelEngeli, v.rapor], ["site", true, null, null]);
    // karma sitesiz şubede hiç yok
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "kadikoy", kaynak: "karma" }), { ok: false, error: MENU_KAYNAGI_SITESIZ });
    // panel: raporsuz kabul, İşlem geçmişi ve işaret
    const c = await counter("kadikoy");
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "kadikoy", kaynak: "panel" }), { ok: true, data: { changed: true, kaynak: "panel" } });
    assert.equal(await kipOf("kadikoy"), "panel");
    assert.equal(await counter("kadikoy"), c + 1);
    const log = (await logs()).at(-1)!;
    assert.deepEqual([log.branchId, log.detail], ["kadikoy", "Kadıköy: Kasa (bugünkü gibi) → Asil yönetim paneli (kasası kurulu değil; kasanın raporu gerekmez)"]);
    assert.doesNotMatch(log.detail ?? "", /site|uygulama|web|laffogato/i, "sitesiz şubenin satırında site sözü yok");
    // Geri: kasada tutulur (site kipi), serbest
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "kadikoy", kaynak: "site" }), { ok: true, data: { changed: true, kaynak: "site" } });
    // Kasa kuruldu (bugünkü kasa L'Affogato tohumuyla doğar: ürünler kasada): panel bugünkü gibi reddedilir
    await writeKasaKaydi(db, "kadikoy", { durum: "kurulu", kimlik: "kasa-k-00000009", surum: "0.4.1", at: new Date().toISOString(), by: "test", yol: "kod" });
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "kadikoy", kaynak: "panel" }), { ok: false, error: MENU_KAYNAGI_PANEL_SITESIZ });
    // karma da kapalı; nedeni "panel'e alınır" demez (o yol da kapalı)
    assert.deepEqual(await kip.setMenuKaynagi({ branchId: "kadikoy", kaynak: "karma" }), { ok: false, error: MENU_KAYNAGI_SITESIZ_KURULU });
    assert.equal(await kipOf("kadikoy"), "site");
    v = await rapor.menuGecisGorunumu("kadikoy", { site: false }, db);
    assert.equal(v.raporsuz, false);
    // Marina (siteli) bugünkü kuralla: kasası kurulu olmasa da rapor şartı
    const marina = await kip.setMenuKaynagi({ branchId: "marina", kaynak: "panel" });
    assert.match(marina.ok ? "" : marina.error, /Önce geçiş dönemine alın/);
    await db.execute(sql`DELETE FROM integration_state WHERE key = 'asilpos.kasa:kadikoy'`);
  });
});
