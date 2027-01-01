// Asistanın kalıcı izni gerçek Postgres'te (docs/ASISTAN-ISLEMLER.md § 1.24). Sabah işinin adımı (runStandingPermissions) izni
// verenin adına, ÇEREZSİZ çalışır: oturum gerçek src/server/auth/dal.ts'ten okunur (çerez kutusu boş), Next'in refresh()'i rota
// işleyicisindeki gibi fırlatır. Gösterilenler: izin yokken hiçbir şey yazılmaz; sınır içinde kart zinciriyle uygulanır (asıl
// eylem, işlem geçmişi, zil, 24 saat Geri al; arada elle değişen vardiyayı Geri al ezmez); sınır aşılınca yalnız kart ve o kart
// ekranda sınıfıyla sorulur, kendiliğinden uygulanmaz; süresi dolan, vereni ya da şubesi kapanan, asıl
// yöneticiliği düşen izin kapanır; izin dışı iş eylemde, tabloda, kart açılırken ve koşucuda ayrı ayrı reddedilir; elle yazılmış
// hücre ezilmez; kapalı ay ve düşen rol asıl eylemden geçer; aynı gün bir kez (telafi ve aynı anda iki örnek); kapatma anahtarları;
// yarıda kalan ve süresi yetmeyen çalıştırma iz bırakır; ürün kalemine bağlı, elle kapalı ve bugün Tükendi ürün kendiliğinden
// açılmaz. Modele istek gitmez; site sahte uçtan yanıtlar, başka her ağ isteği testi düşürür.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır (npm run test:db bağlar). Test o sunucuda kendi geçici veritabanını
// (lm_asistan_kalici_izin_<pid>) açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lm_test npm run test:db -- tests/asistan-kalici-izin-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { desc, eq, gte, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { yalnizAsilYonetici } from "../src/lib/asil-yonetici";
import { STANDING_CARD_MS, standingRunOf, standingRunText, type StandingGrant, type StandingRun } from "../src/lib/assistant/kalici-izin";
import { izinMetin } from "../src/lib/assistant/kalici-izin-metin";
import { OP_IKINCI_EN_AZ_MS } from "../src/lib/assistant/ops";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { addDays } from "../src/lib/reminders";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_kalici_izin_${process.pid}`;
/** 21 Aralık 2026 Pazartesi, sabah işi (08:00 İstanbul) */
const NOW = "2026-12-21T08:00:00+03:00";
const BUGUN = "2026-12-21";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Bu hafta (kaynak) ve gelecek hafta (hedef) */
const SRC = (i: number) => addDays(BUGUN, i);
const DST = (i: number) => addDays(BUGUN, 7 + i);
const SITE = "http://site.test";
const RET = izinMetin.tr.ret;
const NEDEN = izinMetin.tr.neden;
const SIFIR = { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0, errors: 0 };

/** Tarayıcının çerez kutusu: dal.ts cookies() ile bunu okur ve yazar */
class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  has(name: string) {
    return this.values.has(name);
  }
}

type Key = "asil" | "veli" | "mehmet" | "ayse";

describe("asistanın kalıcı izni: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let url: URL;
  let db: import("../src/server/db").DB;
  let runner: typeof import("../src/server/kalici-izin");
  let kayit: typeof import("../src/server/kalici-izin-kayit");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let plan: typeof import("../src/server/assistant-ops/plan");
  let baglam: typeof import("../src/server/kalici-izin-baglami");
  let bell: typeof import("../src/server/bell/asistan-izni");
  let actions: typeof import("../src/server/actions/asistan-izinleri");
  let menu: typeof import("../src/server/actions/menu-status");
  let ai: typeof import("../src/server/ai/claude");
  let dal: typeof import("../src/server/auth/dal");
  let jar = new Jar();
  /** Sabah işinin rota işleyicisi: Next'in refresh()'i sunucu eylemi dışında fırlatır */
  let cron = false;
  const ids = {} as Record<Key, number>;
  const realFetch = globalThis.fetch;
  const ag: string[] = [];
  let kategori = 0;

  // ------------------------------------------------ sahte site
  const site = new Map<string, SiteMenuItem>();
  let damga = 0;
  const stamp = () => new Date((damga = Math.max(damga + 1, Date.now()))).toISOString();
  const kalem = (id: string, name: string, o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
    id,
    name,
    categoryKey: "kahve",
    categoryLabel: "Kahveler",
    priceMinor: 18_000,
    priceMinorL: 0,
    isActive: true,
    sortOrder: 0,
    updatedAt: new Date(Date.now() - 2 * DAY).toISOString(),
    ...o,
  });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  async function sahteSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (u.origin !== SITE || u.pathname !== "/api/panel/menu") {
      ag.push(u.href);
      throw new Error("Testte ağ yok");
    }
    if ((init?.method ?? "GET") === "GET") return json(200, { version: 1, now: new Date().toISOString(), items: [...site.values()] });
    const req = JSON.parse(String(init?.body)) as { id: string; isActive?: boolean };
    const cur = site.get(req.id);
    if (!cur) return json(404, { error: "not_found" });
    if (req.isActive === undefined || req.isActive === cur.isActive) return json(200, { item: cur });
    const item = { ...cur, isActive: req.isActive, updatedAt: stamp() };
    site.set(req.id, item);
    return json(200, { item });
  }
  /** Panelin kopyası sitenin şimdiki hâline gelir (menü eşitlemesi) */
  async function esitle() {
    const value = { now: new Date().toISOString(), at: new Date().toISOString(), items: [...site.values()] };
    await db.insert(s.integrationState).values({ key: "menu_site_items", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  }

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "asistan-kalici-izin-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      LADMIN_ANA_ADMIN: "asil@test.local",
      KARAOKE_SYNC_SECRET: "kalici-izin-testi-site-baglantisi-anahtari-32+",
      LAFFOGATO_URL: SITE,
    });
    delete process.env.ASISTAN_KAPALI;
    delete process.env.ADMIN_2FA_REQUIRED;
    globalThis.fetch = sahteSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to, digest: `NEXT_REDIRECT;replace;${to};307;` });
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT") throw e;
      },
    });
    stub("next/cache", {
      ...require("next/cache"),
      refresh: () => {
        if (cron) throw new Error("refresh() yalnız sunucu eyleminde çağrılır");
      },
      revalidatePath: () => {},
      revalidateTag: () => {},
      cacheTag: () => {},
      cacheLife: () => {},
    });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const base: Record<Key, { name: string; role: "admin" | "manager" | "staff"; branchId: string | null }> = {
      asil: { name: "Ada Asıl", role: "admin", branchId: null },
      veli: { name: "Veli Yönetici", role: "admin", branchId: null },
      mehmet: { name: "Mehmet Müdür", role: "manager", branchId: "tuzla" },
      ayse: { name: "Ayşe", role: "staff", branchId: "tuzla" },
    };
    for (const k of Object.keys(base) as Key[]) {
      const [u] = await db.insert(s.users).values({ email: `${k}@test.local`, passwordHash: "x", ...base[k] }).returning({ id: s.users.id });
      ids[k] = u.id;
    }
    // Zeynep günlük 1.500 ₺: kopyalanan bir çalışma günü vardiyanın para etkisi
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Zeynep", kind: "part_time", dailyWage: 1500, personRef: "n:zeynep", startMonth: "2026-01" });
    const [c] = await db.insert(s.categories).values({ name: "Kalıcı izin deneme", sortOrder: 99 }).returning({ id: s.categories.id });
    kategori = c.id;
    dal = await import("../src/server/auth/dal");
    runner = await import("../src/server/kalici-izin");
    kayit = await import("../src/server/kalici-izin-kayit");
    confirm = await import("../src/server/assistant-ops/confirm");
    plan = await import("../src/server/assistant-ops/plan");
    baglam = await import("../src/server/kalici-izin-baglami");
    bell = await import("../src/server/bell/asistan-izni");
    actions = await import("../src/server/actions/asistan-izinleri");
    menu = await import("../src/server/actions/menu-status");
    ai = await import("../src/server/ai/claude");
  });

  after(async () => {
    mock.timers.reset();
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    mock.timers.setTime(new Date(NOW).getTime());
    cron = false;
    jar = new Jar();
    ag.length = 0;
    site.clear();
    delete process.env.ASISTAN_KAPALI;
    for (const t of ["assistant_standing", "assistant_ops", "activity_log", "shifts", "integration_state", "product_prices"]) await db.execute(sql.raw(`delete from ${t}`));
    await db.delete(s.products).where(eq(s.products.categoryId, kategori));
    await db.update(s.users).set({ role: "admin", active: true, branchId: null, locale: null }).where(eq(s.users.id, ids.asil));
    await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "tuzla"));
    // Bu hafta (kaynak): Ayşe pazartesi, Zeynep salı
    await db.insert(s.shifts).values([
      { branchId: "tuzla", date: SRC(0), personRef: `u:${ids.ayse}`, userId: ids.ayse, personName: "Ayşe", kind: "work", startMin: 540, endMin: 1080, updatedByName: "Ada" },
      { branchId: "tuzla", date: SRC(1), personRef: "n:zeynep", userId: null, personName: "Zeynep", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ada" },
    ]);
  });

  // ------------------------------------------------ yardımcılar

  /** Bu tarayıcıda (yeni çerez kutusu) oturum: Ayarlar'ın eylemleri ve kartın düğmeleri */
  const signIn = async (k: Key) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
  };
  const ben = () => ({ id: ids.asil, name: "Ada Asıl", role: "admin" as const });
  const grant = (o: Partial<StandingGrant> = {}): StandingGrant => ({
    tool: "vardiya_hafta_kopyala",
    template: { hedef: "gelecek_hafta" },
    branch: "tuzla",
    weekdays: [1],
    maxRecords: 5,
    maxMoney: 2000,
    days: 30,
    ...o,
  });
  const urunIzni = (tool: "urun_tukendi_yap" | "urun_satisa_ac", id: string, urun: string, weekdays = [1]) => grant({ tool, template: { kalem: id, urun }, branch: null, maxRecords: 1, maxMoney: 0, weekdays });
  const ver = (o: Partial<StandingGrant> = {}) => kayit.createStanding(ids.asil, grant(o));
  /** Sabah işinin adımı: çerez yok, refresh() fırlatır */
  async function sabah(opts: { deadline?: number } = {}) {
    jar = new Jar();
    cron = true;
    try {
      return await runner.runStandingPermissions(new Date(), opts);
    } finally {
      cron = false;
    }
  }
  const izin = async (id: number) => (await db.select().from(s.assistantStanding).where(eq(s.assistantStanding.id, id)))[0];
  const sonuc = async (id: number): Promise<StandingRun> => {
    const r = standingRunOf((await izin(id)).lastRun);
    assert.ok(r, "sonuç yazılmamış");
    return r;
  };
  const metin = async (id: number) => standingRunText(await sonuc(id), "tr");
  const zil = (k: Key = "asil", dil: "tr" | "en" = "tr") => bell.standingBell({ id: ids[k] }, dil, new Date());
  const hedef = async () =>
    (await db.select().from(s.shifts).where(gte(s.shifts.date, DST(0))))
      .map((r) => [r.personRef, r.date, r.kind, r.startMin, r.endMin])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const counts = async () => {
    const [r] = await db.execute<{ shifts: number; ops: number; logs: number }>(
      sql`select (select count(*) from shifts)::int as shifts, (select count(*) from assistant_ops)::int as ops, (select count(*) from activity_log)::int as logs`,
    );
    return { ...r };
  };
  const op = async (id: string | undefined) => {
    assert.ok(id, "kart yok");
    return (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  };
  const beklenen = () => [
    [`u:${ids.ayse}`, DST(0), "work", 540, 1080],
    ["n:zeynep", DST(1), "work", 600, 1080],
  ];
  const yazHucre = (date: string, kim: "ayse" | "zeynep", startMin: number | null, endMin: number | null, kind: "work" | "off" = "work") =>
    db.insert(s.shifts).values({
      branchId: "tuzla",
      date,
      personRef: kim === "ayse" ? `u:${ids.ayse}` : "n:zeynep",
      userId: kim === "ayse" ? ids.ayse : null,
      personName: kim === "ayse" ? "Ayşe" : "Zeynep",
      kind,
      startMin,
      endMin,
      updatedByName: "Mehmet",
    });
  async function urunEkle(id: string, name: string, o: Partial<SiteMenuItem> = {}, size: "Tek" | "M" | "L" = "Tek") {
    site.set(id, kalem(id, name, o));
    await db.insert(s.products).values({ categoryId: kategori, name, size, price: 180, siteMenuId: id, siteMenuSlot: "M" });
    await esitle();
  }

  // ------------------------------------------------ varsayılan: hiç izin yok

  test("izin yokken hiçbir şey yazılmaz; kapatılmış ve günü gelmemiş izin de çalışmaz", async () => {
    assert.equal((await db.select().from(s.assistantStanding)).length, 0, "tablo boş başlar");
    const once = await counts();
    assert.deepEqual(await sabah(), SIFIR);
    const kapali = await ver();
    await kayit.closeStanding(kapali.id, "kullanici", ids.asil);
    await ver({ weekdays: [2, 3] });
    assert.deepEqual(await sabah(), SIFIR);
    assert.deepEqual(await counts(), once);
    assert.equal((await izin(kapali.id)).lastRunDay, null);
    assert.deepEqual(await zil(), []);
  });

  // ------------------------------------------------ sınır içinde

  test("sınır içinde: asıl eylemle yazılır (izni verenin adına, çerezsiz), işlem geçmişi ve zilde görünür, 24 saat geri alınır, aynı gün bir kez", async () => {
    const row = await ver();
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 }, await metin(row.id).catch(() => ""));
    assert.deepEqual(await hedef(), beklenen());
    const r = await sonuc(row.id);
    assert.deepEqual([r.status, r.day], ["yapildi", BUGUN]);
    const o = await op(r.opId);
    assert.deepEqual([o.status, o.standingId, o.userId, o.tool], ["done", row.id, ids.asil, "vardiya_hafta_kopyala"]);
    // Kartın izi: kişi dokunmadı, izin yaptı (sohbette iki kez sorulan iş)
    const iz = o.result as { kaliciIzin?: unknown; onay?: unknown; kendiliginden?: unknown };
    assert.deepEqual([iz.kaliciIzin, iz.onay, iz.kendiliginden], [{ saat: Date.now(), izin: row.id }, undefined, undefined]);
    // İşlem geçmişi: izni verenin adına, aracı kalıcı izin
    const logs = await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id));
    assert.ok(logs.length > 0);
    assert.ok(logs.every((l) => l.userId === ids.asil && l.via === `asistan:izin:${row.id}`), JSON.stringify(logs.map((l) => [l.action, l.via])));
    // Zil: yalnız izni verende, okuyanın dilinde
    const [z, ...fazla] = await zil();
    assert.equal(fazla.length, 0);
    assert.match(z.title, /^Asistan yaptı: Haftanın vardiyasını/);
    assert.match(z.body, /24 saat/);
    assert.deepEqual([z.href, z.group], ["/panel/ayarlar#asistan", "onay"]);
    assert.match((await zil("asil", "en"))[0].title, /^Done by the assistant: Copy the week/);
    assert.deepEqual(await zil("veli"), []);
    // Telafi ya da ikinci sabah işi aynı gün hiçbir şey yapmaz
    const once = await counts();
    assert.deepEqual(await sabah(), SIFIR);
    assert.deepEqual(await counts(), once);
    // Kartı aç: yalnız sahibine; Geri al 24 saat
    const kart = await runner.standingCardFor(ben(), row.id);
    assert.ok(kart.ok);
    assert.equal(kart.state.status, "done");
    assert.equal(kart.state.card.izin, row.id);
    assert.ok(o.doneAt, "bitiş anı");
    assert.equal(kart.state.undoUntil, new Date(o.doneAt.getTime() + STANDING_CARD_MS).toISOString());
    assert.deepEqual(await runner.standingCardFor({ id: ids.veli, name: "Veli" }, row.id), { ok: false, error: RET.baskasinin });
    await signIn("asil");
    const gec = await confirm.undoOp(ben(), r.opId, new Date(Date.now() + 24 * HOUR + 60_000));
    assert.notEqual(gec.status, "undone", gec.message);
    assert.deepEqual(await hedef(), beklenen());
    mock.timers.setTime(Date.now() + 23 * HOUR);
    await signIn("asil");
    const geri = await confirm.undoOp(ben(), r.opId);
    assert.equal(geri.status, "undone", geri.message);
    assert.deepEqual(await hedef(), []);
    assert.deepEqual(await zil(), [], "geri alınan iş zilden düşer");
  });

  test("iki örnek aynı anda çalışırsa iş bir kez yapılır", async () => {
    const row = await ver();
    jar = new Jar();
    cron = true;
    const [a, b] = await Promise.all([runner.runStandingPermissions(new Date()), runner.runStandingPermissions(new Date())]).finally(() => {
      cron = false;
    });
    assert.equal(a.ran + b.ran, 1);
    assert.equal(a.applied + b.applied, 1);
    assert.equal(a.errors + b.errors, 0);
    assert.equal((await db.select().from(s.assistantOps)).length, 1, "tek kart");
    assert.deepEqual(await hedef(), beklenen());
    assert.equal((await sonuc(row.id)).status, "yapildi");
  });

  test("birden çok izin sırayla, her biri kendi sahibinin oturumuyla; biri düşse öteki çalışır", async () => {
    await urunEkle("latte", "Latte");
    // Eski asıl yöneticiden kalma izin: kapanır, sonraki çalışır
    const eski = await kayit.createStanding(ids.veli, grant());
    const a = await ver();
    const b = await kayit.createStanding(ids.asil, urunIzni("urun_tukendi_yap", "latte", "Latte"));
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 2, applied: 2, closed: 1 }, `${await metin(a.id)} | ${await metin(b.id)}`);
    assert.equal((await izin(eski.id)).closeReason, "asil");
    assert.equal(site.get("latte")?.isActive, false);
    assert.deepEqual(ag, [], "siteden başka yere istek yok");
  });

  // ------------------------------------------------ sınır aşımı

  test("kayıt sınırı aşılınca yalnız kart: hiçbir vardiya yazılmaz; kart 24 saat bekler, sahibi onaylarsa yazılır", async () => {
    const row = await ver({ maxRecords: 1 });
    const once = await counts();
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, cards: 1 });
    assert.deepEqual(await counts(), { ...once, ops: once.ops + 1 }, "yalnız bekleyen plan satırı");
    assert.equal(await metin(row.id), NEDEN.kayit("2", "1"));
    const r = await sonuc(row.id);
    const o = await op(r.opId);
    assert.deepEqual([o.status, o.standingId, o.expiresAt.getTime()], ["pending", row.id, new Date(NOW).getTime() + STANDING_CARD_MS]);
    assert.match((await zil())[0].title, /^Asistan onayınızı bekliyor: /);
    // Ayarlar › Kartı aç: hiçbir şey yazılmaz
    await signIn("asil");
    const acilan = await actions.kaliciIzinKartiniAc(row.id);
    assert.ok(acilan.ok);
    assert.deepEqual([acilan.data.state.status, acilan.data.state.card.izin], ["pending", row.id]);
    assert.deepEqual(await hedef(), []);
    // Olağan kart 10 dakikada düşerdi
    mock.timers.setTime(Date.now() + 3 * HOUR);
    // Kendiliğinden uygulanmaz (sohbetin "hemen" yolu) ve vardiya kopyası iki kez sorulur
    const kendi = await confirm.confirmOp(ben(), r.opId, new Date(), [], "tr", { niyet: "kendiliginden" });
    assert.deepEqual([kendi.status, kendi.sorulmali], ["refused", true]);
    const ilk = await confirm.confirmOp(ben(), r.opId);
    assert.equal(ilk.status, "refused", ilk.message);
    assert.ok(ilk.ikinci?.anahtar, "ikinci soru");
    assert.deepEqual(await hedef(), [], "ilk onay hiçbir şey yazmaz");
    mock.timers.setTime(Date.now() + OP_IKINCI_EN_AZ_MS + 1000);
    const out = await confirm.confirmOp(ben(), r.opId, new Date(), [], "tr", { anahtar: ilk.ikinci.anahtar });
    assert.equal(out.status, "done", out.message);
    assert.deepEqual(await hedef(), beklenen());
    // Kişi onayladı: işlem geçmişi izni değil, iki onayı söyler
    assert.ok((await db.select().from(s.activityLog)).every((l) => l.via === "asistan:iki-onay"));
    assert.deepEqual(await zil(), [], "onaylanan kart zilden düşer");
  });

  test("bekleyen ürün kartı: taze de olsa kendiliğinden uygulanmaz, tek onayla yapılır; üstünde sohbetin nedeni yazmaz", async () => {
    await urunEkle("kek", "Havuçlu Kek", { isActive: false });
    const row = await kayit.createStanding(ids.asil, urunIzni("urun_satisa_ac", "kek", "Havuçlu Kek"));
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, cards: 1 });
    await signIn("asil");
    const acilan = await actions.kaliciIzinKartiniAc(row.id);
    assert.ok(acilan.ok);
    assert.deepEqual([acilan.data.state.card.sinif, acilan.data.state.card.neden], ["birKez", undefined]);
    const id = (await sonuc(row.id)).opId;
    const kendi = await confirm.confirmOp(ben(), id, new Date(), [], "tr", { niyet: "kendiliginden" });
    assert.deepEqual([kendi.status, kendi.sorulmali, site.get("kek")?.isActive], ["refused", true, false]);
    const out = await confirm.confirmOp(ben(), id);
    assert.equal(out.status, "done", out.message);
    assert.equal(site.get("kek")?.isActive, true);
  });

  test("Geri al 24 saat içinde de elle değiştirileni ezmez: vardiya ve ürün olduğu gibi kalır", async () => {
    await urunEkle("latte", "Latte");
    const vardiya = await ver();
    const urun = await kayit.createStanding(ids.asil, urunIzni("urun_tukendi_yap", "latte", "Latte"));
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 2, applied: 2 });
    // Öğlen müdür Ayşe'nin gününü kısaltır; personel ürünü açıp yeniden Tükendi yapar
    mock.timers.setTime(Date.now() + 5 * HOUR);
    await db.update(s.shifts).set({ endMin: 900, updatedByName: "Mehmet" }).where(eq(s.shifts.date, DST(0)));
    await signIn("ayse");
    for (const soldOut of [false, true]) {
      const t = await menu.setSoldOut({ siteMenuId: "latte", soldOut });
      assert.ok(t.ok, JSON.stringify(t));
      mock.timers.setTime(Date.now() + 10 * 60_000);
    }
    const once = await hedef();
    mock.timers.setTime(Date.now() + 2 * HOUR);
    await signIn("asil");
    for (const id of [vardiya.id, urun.id]) {
      const geri = await confirm.undoOp(ben(), (await sonuc(id)).opId);
      assert.equal(geri.status, "done", geri.message);
    }
    assert.deepEqual(await hedef(), once);
    assert.equal(site.get("latte")?.isActive, false);
  });

  test("para sınırı aşılınca yalnız kart; süresi dolan kart hiçbir şey yazmaz", async () => {
    const row = await ver({ maxRecords: 50, maxMoney: 1499.99 });
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, cards: 1 });
    assert.match(await metin(row.id), /^Para etkisi .*1\.500.*1\.499,99/);
    assert.deepEqual(await hedef(), []);
    mock.timers.setTime(Date.now() + 25 * HOUR);
    const out = await confirm.confirmOp(ben(), (await sonuc(row.id)).opId);
    assert.equal(out.status, "expired", out.message);
    assert.match(out.message, /24 saat/);
    assert.deepEqual(await hedef(), []);
    assert.deepEqual(await zil(), []);
  });

  // ------------------------------------------------ kapanış

  test("süresi dolan izin çalışmaz ve kapanır; 90 günden uzun izin tabloya da yazılamaz", async () => {
    const satir = (gun: number, verildi: Date) => ({ userId: ids.asil, tool: "vardiya_hafta_kopyala", template: { hedef: "gelecek_hafta" }, branch: "tuzla", weekdays: [1], maxRecords: 5, maxMoney: 2000, createdAt: verildi, expiresAt: new Date(verildi.getTime() + gun * DAY) });
    const [eski] = await db.insert(s.assistantStanding).values(satir(90, new Date(Date.now() - 91 * DAY))).returning();
    await assert.rejects(db.insert(s.assistantStanding).values(satir(91, new Date())));
    const once = await counts();
    assert.deepEqual(await sabah(), { ...SIFIR, closed: 1 });
    assert.deepEqual(await counts(), once);
    const r = await izin(eski.id);
    assert.deepEqual([r.active, r.closeReason], [false, "sure"]);
    const [z] = await zil();
    assert.match(z.title, /^Kalıcı izin kapandı: /);
    assert.match(z.body, /Süresi doldu/);
    // Verilirken: 91 gün ret, 90 gün olur; son gün çalışır, ertesi gün çalışmaz
    await signIn("asil");
    assert.deepEqual(await actions.kaliciIzinVer({ ...grant(), days: 91 }), { ok: false, error: RET.sure("90") });
    const ok = await actions.kaliciIzinVer({ ...grant(), days: 7 });
    assert.ok(ok.ok);
    mock.timers.setTime(new Date(NOW).getTime() + 7 * DAY - 60_000);
    assert.equal((await sabah()).ran, 1, "yedinci günün sabahı süre dolmadan");
    mock.timers.setTime(new Date(NOW).getTime() + 14 * DAY);
    assert.deepEqual(await sabah(), { ...SIFIR, closed: 1 });
  });

  test("yetkisi kalkmış veren: hesabı kapanan, rolü düşen, asıl yöneticiliği kalkan kişinin izni kapanır; hiçbir şey yazılmaz", async () => {
    const once = await counts();
    const dene = async (neden: string, boz: () => Promise<unknown>, duzelt: () => Promise<unknown>) => {
      const row = await ver();
      await boz();
      assert.deepEqual(await sabah(), { ...SIFIR, closed: 1 }, neden);
      assert.equal((await izin(row.id)).closeReason, neden);
      await duzelt();
    };
    const kisi = (o: Partial<typeof s.users.$inferInsert>) => () => db.update(s.users).set(o).where(eq(s.users.id, ids.asil));
    await dene("hesap", kisi({ active: false }), kisi({ active: true }));
    await dene("rol", kisi({ role: "manager", branchId: "tuzla" }), kisi({ role: "admin", branchId: null }));
    await dene("asil", async () => (process.env.LADMIN_ANA_ADMIN = "baska@test.local"), async () => (process.env.LADMIN_ANA_ADMIN = "asil@test.local"));
    assert.deepEqual(await counts(), once);
  });

  test("şubesi kapanan izin kapanır; hiçbir şey yazılmaz", async () => {
    const row = await ver();
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "tuzla"));
    const once = await counts();
    assert.deepEqual(await sabah(), { ...SIFIR, closed: 1 });
    assert.deepEqual(await counts(), once);
    assert.equal((await izin(row.id)).closeReason, "sube");
    assert.match((await zil())[0].body, /Şubesi kapalı/);
  });

  // ------------------------------------------------ izin dışı iş

  test("izin dışı iş hiçbir katmandan geçmez: eylem, tablo, kart açma, kart onaylama", async () => {
    await signIn("asil");
    for (const tool of ["fatura_odendi", "tedarikci_odemesi_ekle", "personel_ucret_degistir"]) {
      assert.deepEqual(await actions.kaliciIzinVer({ ...grant(), tool, template: {} }), { ok: false, error: RET.yuksek }, tool);
    }
    for (const tool of ["urun_fiyati_degistir", "hammadde_fiyati_degistir", "sayim_miktari", "mal_girisi_ekle", "zayi_ikram_ekle", "vardiya_gun_bosalt"]) {
      assert.equal((await actions.kaliciIzinVer({ ...grant(), tool, template: {} })).ok, false, tool);
    }
    assert.equal((await actions.kaliciIzinVer({ ...grant(), tool: "yok_boyle" })).ok, false);
    assert.equal((await db.select().from(s.assistantStanding)).length, 0);
    // Tablo: listede olmayan iş ve sınırsız izin elle de yazılamaz
    const satir = { userId: ids.asil, template: {}, branch: "tuzla", weekdays: [1], maxRecords: 5, maxMoney: 0, createdAt: new Date(), expiresAt: new Date(Date.now() + DAY) };
    await assert.rejects(db.insert(s.assistantStanding).values({ ...satir, tool: "fatura_odendi" }));
    await assert.rejects(db.insert(s.assistantStanding).values({ ...satir, tool: "vardiya_hafta_kopyala", maxRecords: 51 }));
    // Kart: koşucunun bağlamında listede olmayan iş açılamaz; bağlam dışında izinli kart açılamaz
    const row = await ver();
    const once = await counts();
    const hucre = { sube: "tuzla", kisi: "Zeynep", tarih: DST(0), baslangic: "10:00", bitis: "18:00" };
    const kapsam = { scope: "tuzla", now: new Date() };
    await assert.rejects(baglam.kaliciIzinAdina({ userId: ids.asil, standingId: row.id }, () => plan.planOp(ben(), "vardiya_hucre_yaz", hucre, { ...kapsam, standing: { id: row.id } })));
    await assert.rejects(baglam.kaliciIzinAdina({ userId: ids.asil, standingId: row.id }, () => plan.planOp(ben(), "vardiya_hafta_kopyala", { sube: "tuzla", kaynakHafta: SRC(0), hedefHafta: DST(0) }, kapsam)));
    await assert.rejects(plan.planOp(ben(), "vardiya_hafta_kopyala", { sube: "tuzla", kaynakHafta: SRC(0), hedefHafta: DST(0) }, { ...kapsam, standing: { id: row.id } }));
    assert.deepEqual(await counts(), once);
    // Onay: bağlam yalnız kendi izninin kartını onaylar (sohbetten kalan bekleyen kart onaylanamaz)
    const sohbet = await plan.planOp(ben(), "vardiya_hafta_kopyala", { sube: "tuzla", kaynakHafta: SRC(0), hedefHafta: DST(0) }, kapsam);
    const out = await baglam.kaliciIzinAdina({ userId: ids.asil, standingId: row.id }, () => confirm.confirmOp(ben(), sohbet.id));
    assert.equal(out.status, "refused", out.message);
    assert.equal((await op(sohbet.id)).status, "pending");
    assert.deepEqual(await hedef(), []);
  });

  test("izni yalnız asıl yönetici verir, kapatır ve kartını açar; öteki yönetici, müdür, personel ve oturumsuz istek geçemez", async () => {
    const row = await ver({ maxRecords: 1 });
    await sabah();
    const uc = [() => actions.kaliciIzinVer(grant()), () => actions.kaliciIzniKapat(row.id), () => actions.kaliciIzinKartiniAc(row.id)];
    await signIn("veli");
    for (const f of uc) assert.deepEqual(await f(), { ok: false, error: yalnizAsilYonetici("asistanIzni") });
    for (const k of ["mehmet", "ayse"] as const) {
      await signIn(k);
      for (const f of uc) await assert.rejects(f(), /NEXT_REDIRECT/, k);
    }
    jar = new Jar();
    for (const f of uc) await assert.rejects(f(), /NEXT_REDIRECT/);
    assert.equal((await db.select().from(s.assistantStanding)).length, 1);
    assert.equal((await izin(row.id)).active, true);
  });

  test("Ayarlar: verilen ve kapatılan izin işlem geçmişine yazılır; en çok 10 açık izin; şube ve ürün kütükten doğrulanır", async () => {
    await signIn("asil");
    const r = await actions.kaliciIzinVer(grant());
    assert.ok(r.ok);
    assert.equal((await izin(r.data.id)).userId, ids.asil);
    assert.deepEqual(await actions.kaliciIzniKapat(r.data.id), { ok: true, data: { closed: true } });
    assert.deepEqual(await actions.kaliciIzniKapat(r.data.id), { ok: true, data: { closed: false } });
    assert.deepEqual([(await izin(r.data.id)).closedBy, (await izin(r.data.id)).closeReason], [ids.asil, "kullanici"]);
    const logs = (await db.select().from(s.activityLog).orderBy(s.activityLog.id)).map((l) => [l.action, l.branchId, l.via]);
    assert.deepEqual(logs, [["Asistana kalıcı izin verildi", "tuzla", null], ["Asistanın kalıcı izni kapatıldı", "tuzla", null]]);
    assert.equal((await sabah()).ran, 0, "kapanan izin çalışmaz");
    await signIn("asil");
    // Kütükte olmayan şube, uydurma ürün
    assert.deepEqual(await actions.kaliciIzinVer(grant({ branch: "yok" })), { ok: false, error: RET.subeKapali });
    assert.deepEqual(await actions.kaliciIzinVer(urunIzni("urun_tukendi_yap", "yok-boyle", "Latte")), { ok: false, error: RET.urun });
    await urunEkle("latte", "Latte");
    const u = await actions.kaliciIzinVer(urunIzni("urun_tukendi_yap", "latte", "Uydurma ad"));
    assert.ok(u.ok);
    assert.deepEqual((await izin(u.data.id)).template, { kalem: "latte", urun: "Latte" }, "adı kütük verir");
    // Aynı anda on istek: sınır birlikte aşılmaz (açık 1 + 10 istek)
    const toplu = await Promise.all(Array.from({ length: 10 }, () => actions.kaliciIzinVer(grant())));
    assert.equal(toplu.filter((x) => x.ok).length, 9);
    assert.deepEqual(toplu.find((x) => !x.ok), { ok: false, error: RET.cok("10") });
    const liste = await kayit.standingViews(await kayit.listStanding(), ids.asil, "en");
    assert.equal(liste.filter((v) => v.active).length, 10);
    assert.equal(liste.at(-1)?.active, false, "kapananlar sonda");
    assert.ok(liste.every((v) => v.mine && v.owner === "Ada Asıl"));
    assert.ok(liste.some((v) => v.label === izinMetin.en.is.urun_tukendi_yap && v.branch === null && v.money === null));
  });

  // ------------------------------------------------ kapatma anahtarları

  test("ASISTAN_KAPALI=1 ve asistanın genel kapatması: hiçbir izin çalışmaz, verilmez; kapatma kalkınca sürer", async () => {
    const row = await ver();
    const dene = async (kapat: () => Promise<unknown>, ac: () => Promise<unknown>) => {
      await kapat();
      const once = await counts();
      assert.deepEqual(await sabah(), SIFIR);
      assert.deepEqual(await counts(), once);
      assert.equal((await izin(row.id)).lastRunDay, null);
      assert.equal((await izin(row.id)).active, true);
      await signIn("asil");
      assert.deepEqual(await actions.kaliciIzinVer(grant()), { ok: false, error: RET.asistanKapali });
      await ac();
    };
    await dene(async () => (process.env.ASISTAN_KAPALI = "1"), async () => delete process.env.ASISTAN_KAPALI);
    await dene(() => ai.saveAiSettings({ enabled: false }), () => ai.saveAiSettings({ enabled: true }));
    // Kapatma hâlâ mümkün: asistan kapalıyken izin kapatılabilir
    process.env.ASISTAN_KAPALI = "1";
    await signIn("asil");
    const b = await ver();
    assert.deepEqual(await actions.kaliciIzniKapat(b.id), { ok: true, data: { closed: true } });
    delete process.env.ASISTAN_KAPALI;
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 });
  });

  test("izin kart açıldıktan sonra kapatılırsa yazılmaz, kart da kapanır", async () => {
    const row = await ver();
    // Kart açılınca (koşucu ara sonucu yazarken) izin kapanır
    await db.execute(sql.raw(`create function test_kapat() returns trigger language plpgsql as $$ begin update assistant_standing set active = false, close_reason = 'kullanici' where id = new.standing_id; return new; end $$`));
    await db.execute(sql`create trigger test_kapat after insert on assistant_ops for each row execute function test_kapat()`);
    try {
      assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, failed: 1 });
    } finally {
      await db.execute(sql`drop trigger test_kapat on assistant_ops`);
      await db.execute(sql`drop function test_kapat()`);
    }
    assert.equal(await metin(row.id), NEDEN.durduruldu);
    assert.equal((await op((await sonuc(row.id)).opId)).status, "cancelled");
    assert.deepEqual(await hedef(), []);
  });

  // ------------------------------------------------ vardiya: yalnız boş hücre

  test("elle yazılmış hücre ezilmez: yalnız boş hücreler dolar; hepsi doluysa hiçbir şey yazılmaz; sohbetin kartı aynı", async () => {
    // Müdür gelecek pazartesiye Ayşe için 12:00–15:00 yazmış (bu haftaki hücre 09:00–18:00)
    await yazHucre(DST(0), "ayse", 720, 900);
    // Sohbetin kartı (insan onaylar) değişmedi: kaynaktaki dolu hücre hedeftekini değiştirir
    const sohbet = await plan.planOp(ben(), "vardiya_hafta_kopyala", { sube: "tuzla", kaynakHafta: SRC(0), hedefHafta: DST(0) }, { scope: "tuzla", now: new Date() });
    assert.equal(sohbet.subject, "2 kişi · 2 hücre");
    assert.equal(sohbet.izin, undefined);
    const row = await ver();
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 }, await metin(row.id).catch(() => ""));
    assert.deepEqual(await hedef(), [
      [`u:${ids.ayse}`, DST(0), "work", 720, 900],
      ["n:zeynep", DST(1), "work", 600, 1080],
    ]);
    const kart = (await op((await sonuc(row.id)).opId)).preview as { card: { subject: string } };
    assert.equal(kart.card.subject, "1 kişi · 1 hücre");
    // Ertesi pazartesi hedefin hücreleri elle farklı yazılmış (biri izin): dokunulmaz
    mock.timers.setTime(Date.now() + 7 * DAY);
    await yazHucre(addDays(DST(0), 7), "ayse", null, null, "off");
    await yazHucre(addDays(DST(1), 7), "zeynep", 780, 960);
    const once = await counts();
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, idle: 1 }, await metin(row.id));
    assert.deepEqual(await counts(), once);
    assert.equal((await sonuc(row.id)).status, "degisiklik-yok");
    assert.deepEqual(await zil(), [], "yapılacak iş yoksa zil satırı yok");
  });

  test("bu haftayı geçen haftadan dolduran izin geçmiş güne yazmaz", async () => {
    mock.timers.setTime(new Date(NOW).getTime() + 8 * DAY); // 29 Aralık Salı: pazartesi geçti
    const row = await ver({ template: { hedef: "bu_hafta" }, weekdays: [2] });
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 }, await metin(row.id).catch(() => ""));
    assert.deepEqual(await hedef(), [["n:zeynep", DST(1), "work", 600, 1080]], "28 Aralık Pazartesi (geçmiş) boş kalır");
  });

  // ------------------------------------------------ asıl eylemin denetimleri

  test("kapalı ay asıl eylemden geçer: kart açıldıktan sonra kapanan ay yazımı durdurur", async () => {
    const row = await ver();
    const other = postgres(url.href, { max: 1, onnotice: () => {} });
    let islem: Promise<Awaited<ReturnType<typeof sabah>>> | undefined;
    try {
      await other.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext('donem.kapali'))`;
        islem = sabah();
        for (let i = 0; ; i++) {
          const [w] = await tx`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock' and wait_event = 'advisory'`;
          if (w.n > 0) break;
          if (i > 400) throw new Error("eylem dönem kilidine hiç gelmedi");
          await new Promise((r) => setTimeout(r, 25));
        }
        await tx`insert into integration_state (key, value) values ('donem.kapali', ${tx.json({ months: { "2026-12": { at: new Date().toISOString(), by: "Veli" } } })})`;
      });
      assert.deepEqual(await islem, { ...SIFIR, ran: 1, failed: 1 });
    } finally {
      await islem?.catch(() => {});
      await other.end();
    }
    const r = await sonuc(row.id);
    assert.equal(r.status, "yapilamadi");
    assert.match(standingRunText(r, "tr"), /dönemi kapalı/);
    assert.equal((await op(r.opId)).status, "failed");
    assert.deepEqual(await hedef(), []);
    assert.match((await zil())[0].title, /^Asistan yapamadı: /);
  });

  test("kart açıldıktan sonra yetkisi düşen kişinin işi eylemin kapısında durur", async () => {
    const row = await ver();
    await db.execute(sql.raw(`create function test_rol() returns trigger language plpgsql as $$ begin if new.status = 'running' then update users set role = 'staff', branch_id = 'tuzla' where id = ${ids.asil}; end if; return new; end $$`));
    await db.execute(sql`create trigger test_rol after update on assistant_ops for each row execute function test_rol()`);
    try {
      assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, failed: 1 });
    } finally {
      await db.execute(sql`drop trigger test_rol on assistant_ops`);
      await db.execute(sql`drop function test_rol()`);
    }
    assert.equal(await metin(row.id), NEDEN.yetki);
    assert.deepEqual(await hedef(), []);
  });

  test("iki adımlı doğrulama zorunluyken kurmamış kişinin izni çalışmaz, kapanmaz", async () => {
    const row = await ver();
    process.env.ADMIN_2FA_REQUIRED = "1";
    try {
      assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, failed: 1 });
    } finally {
      delete process.env.ADMIN_2FA_REQUIRED;
    }
    assert.equal(await metin(row.id), NEDEN.ikiAdim);
    assert.equal((await izin(row.id)).active, true);
    assert.deepEqual(await hedef(), []);
  });

  // ------------------------------------------------ süre ve yarıda kalma

  test("süresi yetmeyen izin iz bırakır ve aynı gün telafide çalışır; günü gelmeyene dokunulmaz", async () => {
    const a = await ver();
    const b = await ver({ weekdays: [2] });
    const once = await counts();
    assert.deepEqual(await sabah({ deadline: Date.now() - 1 }), { ...SIFIR, skipped: 1 });
    assert.deepEqual(await counts(), once);
    assert.equal(await metin(a.id), NEDEN.sure);
    assert.deepEqual([(await izin(a.id)).lastRunDay, (await izin(b.id)).lastRun], [null, null]);
    assert.match((await zil())[0].title, /^Asistan yapamadı: /);
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 });
    assert.deepEqual(await hedef(), beklenen());
  });

  test("yarıda kesilen çalıştırma 'sonucu belirsiz' görünür ve o gün yeniden çalışmaz", async () => {
    const row = await ver();
    assert.ok(await kayit.claimStanding(row.id, BUGUN, { day: BUGUN, at: new Date().toISOString(), status: "belirsiz", neden: { kod: "yarida" } }), "üstlenildi");
    const [z] = await zil();
    assert.match(z.title, /^Asistanın işinin sonucu belirsiz: /);
    assert.equal(z.body, NEDEN.yarida);
    assert.deepEqual(await sabah(), SIFIR);
    assert.deepEqual(await hedef(), []);
    mock.timers.setTime(Date.now() + 7 * DAY);
    assert.equal((await sabah()).ran, 1, "ertesi hafta sürer");
  });

  // ------------------------------------------------ Tükendi / satışa aç

  test("ürün: Tükendi yapılır, ertesi gün satışa açılır; kapanan ürün işlem geçmişinde ve 24 saat geri alınır", async () => {
    await urunEkle("latte", "Latte");
    const kapat = await kayit.createStanding(ids.asil, urunIzni("urun_tukendi_yap", "latte", "Latte", [1]));
    const ac = await kayit.createStanding(ids.asil, urunIzni("urun_satisa_ac", "latte", "Latte", [2]));
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 }, await metin(kapat.id).catch(() => ""));
    assert.equal(site.get("latte")?.isActive, false);
    const [log] = await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id));
    assert.deepEqual([log.action, log.userId, log.via], ["Tükendi", ids.asil, `asistan:izin:${kapat.id}`]);
    mock.timers.setTime(Date.now() + DAY);
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 }, await metin(ac.id).catch(() => ""));
    assert.equal(site.get("latte")?.isActive, true);
    await signIn("asil");
    const geri = await confirm.undoOp(ben(), (await sonuc(ac.id)).opId, new Date(Date.now() + 23 * HOUR));
    assert.equal(geri.status, "undone", geri.message);
    assert.equal(site.get("latte")?.isActive, false);
  });

  test("satışa aç: elle kapatılan ürün ve bugün Tükendi yapılan ürün kendiliğinden açılmaz, kart bekler", async () => {
    await urunEkle("kek", "Havuçlu Kek", { isActive: false });
    const elle = await kayit.createStanding(ids.asil, urunIzni("urun_satisa_ac", "kek", "Havuçlu Kek"));
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, cards: 1 });
    assert.equal(await metin(elle.id), NEDEN.elleKapali);
    assert.equal(site.get("kek")?.isActive, false);
    await kayit.closeStanding(elle.id, "kullanici", ids.asil);
    // Personel bugün Tükendi yapmış; iş gün içinde telafi edilirse kararı ezilmez
    await urunEkle("latte", "Latte");
    mock.timers.setTime(Date.now() + 5 * HOUR);
    await signIn("ayse");
    const t = await menu.setSoldOut({ siteMenuId: "latte", soldOut: true });
    assert.ok(t.ok, JSON.stringify(t));
    const bugun = await kayit.createStanding(ids.asil, urunIzni("urun_satisa_ac", "latte", "Latte"));
    mock.timers.setTime(Date.now() + HOUR);
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, cards: 1 }, await metin(bugun.id).catch(() => ""));
    assert.equal(await metin(bugun.id), NEDEN.bugunTukendi);
    assert.equal(site.get("latte")?.isActive, false);
  });

  test("ürün kalemine bağlı: adı başka ürüne geçse de o ürüne dokunulmaz; bağlantısı kalkan ürün yapılamaz", async () => {
    await urunEkle("latte", "Latte");
    const row = await kayit.createStanding(ids.asil, urunIzni("urun_tukendi_yap", "latte", "Latte"));
    // Ad değişti, eski ad başka kaleme geçti
    await db.update(s.products).set({ name: "Latte Klasik" }).where(eq(s.products.siteMenuId, "latte"));
    await urunEkle("yeni-latte", "Latte");
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 }, await metin(row.id).catch(() => ""));
    assert.deepEqual([site.get("latte")?.isActive, site.get("yeni-latte")?.isActive], [false, true]);
    // Bağlantısı kalkmış ürün
    await db.update(s.products).set({ siteMenuId: null, siteMenuSlot: null }).where(eq(s.products.siteMenuId, "latte"));
    mock.timers.setTime(Date.now() + 7 * DAY);
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, failed: 1 });
    assert.equal(await metin(row.id), NEDEN.urunYok);
  });

  test("aynı adla iki ürün: hiçbir şey yazılmaz, kart kalmaz; zile modele yazılmış soru gitmez", async () => {
    await urunEkle("latte", "Latte");
    const row = await kayit.createStanding(ids.asil, urunIzni("urun_tukendi_yap", "latte", "Latte"));
    await urunEkle("latte-iki", "Latte", {}, "L");
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, failed: 1 });
    const [z] = await zil();
    assert.equal(z.body, NEDEN.soru);
    assert.ok([...site.values()].every((i) => i.isActive));
    assert.ok((await db.select().from(s.assistantOps)).every((o) => o.status !== "pending" && o.status !== "done"));
    assert.equal((await izin(row.id)).active, true);
  });

  test("ürünün adı başka bir kaleme çözülürse açılan kart kapanır, o ürüne dokunulmaz", async () => {
    // Kalemin ilk satırı "Latte", ikinci boyu başka adla; aynı "Latte" adı başka bir kalemde de var
    await urunEkle("latte", "Latte", {}, "M");
    await db.insert(s.products).values({ categoryId: kategori, name: "Latte Büyük", size: "L", price: 210, siteMenuId: "latte", siteMenuSlot: "L" });
    const row = await kayit.createStanding(ids.asil, urunIzni("urun_tukendi_yap", "latte", "Latte"));
    await urunEkle("baska", "Latte", {}, "L");
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, failed: 1 });
    assert.equal(await metin(row.id), NEDEN.soru);
    assert.ok([...site.values()].every((i) => i.isActive));
    assert.deepEqual((await db.select().from(s.assistantOps)).map((o) => o.status), ["cancelled"]);
  });

  // ------------------------------------------------ dil

  test("dil: iş izni verenin dilinde yapılır, kayıt Türkçe kalır", async () => {
    await db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, ids.asil));
    const row = await ver();
    assert.deepEqual(await sabah(), { ...SIFIR, ran: 1, applied: 1 });
    const r = await sonuc(row.id);
    assert.doesNotMatch(standingRunText(r, "en"), /[ğşıİ]|vardiya|hücre/i);
    const kart = ((await op(r.opId)).preview as { card: { title: string } }).card;
    assert.doesNotMatch(kart.title, /vardiya/i);
    const [log] = await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id));
    assert.match(log.action, /Vardiya/);
  });

  test("dil: zaten istenen hâlindeki ürün ve dolu hafta İngilizcede de 'yapılacak bir şey yoktu'dur, 'yapılamadı' değil", async () => {
    await urunEkle("latte", "Latte");
    await urunEkle("kek", "Havuçlu Kek", { isActive: false });
    await yazHucre(DST(0), "ayse", 600, 900);
    await yazHucre(DST(1), "zeynep", 600, 900);
    for (const locale of [null, "en"] as const) {
      await db.update(s.users).set({ locale }).where(eq(s.users.id, ids.asil));
      const izinler = [await ver(), await kayit.createStanding(ids.asil, urunIzni("urun_satisa_ac", "latte", "Latte")), await kayit.createStanding(ids.asil, urunIzni("urun_tukendi_yap", "kek", "Havuçlu Kek"))];
      assert.deepEqual(await sabah(), { ...SIFIR, ran: 3, idle: 3 }, String(locale));
      for (const i of izinler) {
        assert.equal((await sonuc(i.id)).status, "degisiklik-yok");
        await kayit.closeStanding(i.id, "kullanici", ids.asil);
      }
    }
    assert.deepEqual([site.get("latte")?.isActive, site.get("kek")?.isActive], [true, false]);
  });
});
