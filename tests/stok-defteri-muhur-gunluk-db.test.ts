// Sürekli stok defteri: sabah işinin kesinleşme adımı ve "Dönemi mühürle" eylemi gerçek Postgres'te
// (src/server/stok-defteri-gunluk.ts runLedgerDailyStep, src/server/actions/stok-defteri.ts sealStockLedger; tasarım
// docs/planlar/surekli-stok.md §10.1, §18 satır 6-2; ST1-6 dilim 2b).
//
// Kanıtlananlar:
// - Kesinleşmemiş sayımda hiçbir şey yazılmaz (10 Aralık; 5 Ocak: Aralık bitti, sayım tam ama 11 Ocak'ta kesinleşir).
// - 11 Aralık 08:30: iki şubenin açılışı dondurulur (Marina, Tuzla: şube kimliği sırası), işlem geçmişine "Sistem"; ikinci koşu
//   hiçbir şey yazmaz.
// - 11 Ocak: Marina hata verirken Tuzla mühürlenir (`otomatik`; rakamlar elle hesaplandı); Marina `bekliyor` dönerken aynı koşuda
//   yeniden denenmez (tek çağrı) ve Tuzla'ya ikinci bir şey yazılmaz.
// - 12 Şubat: Marina yetişir (Aralık ve Ocak aynı koşuda), Tuzla Ocak'ı mühürler; ikinci koşu hiçbir şey yazmaz.
// - Eylem: yalnız yönetici (personel ve müdür çağıramaz); eski dönemin kimliğiyle gelen ikinci istek (çift tıklama) yazmaz;
//   mühür durumu (`LedgerView.seal`) düğmenin kuralıyla aynı.
// - Gerçek `bekliyor`: gönderen Tuzla durdurulup yeniden başlatılınca Marina'nın Şubat'ı mühürlenmez; neden adımda yazılır,
//   aynı koşuda bir kez denenir, Tuzla'nın yeni açılışı aynı koşuda dondurulur.
//
// Kendi geçici veritabanını açar (STOK_GUNLUK_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_GUNLUK_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-muhur-gunluk-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { dailyOutcome, stokDefteriStep } from "../src/lib/job-health";
import { isAdmin } from "../src/lib/roles";
import type { LedgerOpening, LedgerSealSummary } from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_GUNLUK_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_gunluk_${process.pid}`;

const close = (actual: number, expected: number, label: string, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

type Role = "admin" | "manager" | "staff";

describe("sürekli stok: sabah işinin kesinleşme adımı ve Dönemi mühürle", { skip: !SERVER_URL && "STOK_GUNLUK_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let actions: typeof import("../src/server/actions/stok-defteri");
  let reader: typeof import("../src/server/data/stok-defteri");
  let daily: typeof import("../src/server/stok-defteri-gunluk");
  const who: { role: Role } = { role: "admin" };
  let users: Record<Role, typeof s.users.$inferSelect>;
  let coffee = 0;
  let latte = 0;
  /** Mühür çağrıları (şube başına) ve deneme için şubeye göre yerine geçen sonuç */
  const sealCalls: string[] = [];
  const override = new Map<string, () => Promise<unknown>>();

  const at = (iso: string) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-gunluk-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const mk = async (email: string, name: string, role: Role, branchId: string | null) =>
      (await db.insert(s.users).values({ email, name, passwordHash: "x", role, branchId }).returning())[0];
    users = {
      admin: await mk("yonetici@laffogato.net", "Yönetici", "admin", null),
      manager: await mk("mudur@laffogato.net", "Müdür", "manager", "tuzla"),
      staff: await mk("ayse@laffogato.net", "Ayşe", "staff", null),
    };
    const me = async () => ({ ...users[who.role], role: who.role });
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: me,
      ...dalCapabilities(me),
      // Gerçek kapının kuralı (src/server/auth/dal.ts requireAdmin): yalnız yönetici
      requireAdmin: async () => {
        const u = await me();
        if (!isAdmin(u.role)) throw new Error("NEXT_REDIRECT yalnız yönetici");
        return u;
      },
    });
    // Mühür çekirdeği: çağrılar sayılır; deneme için bir şubenin sonucu yerine geçer (hata ya da bekliyor)
    const corePath = require.resolve("../src/server/stok-defteri-muhur");
    const realCore = require(corePath) as typeof import("../src/server/stok-defteri-muhur");
    stub(corePath, {
      ...realCore,
      sealLedgerPeriod: (branchId: string, opts: Parameters<typeof realCore.sealLedgerPeriod>[1]) => {
        sealCalls.push(branchId);
        const o = override.get(branchId);
        return o ? o() : realCore.sealLedgerPeriod(branchId, opts);
      },
    });

    // İki şube de AsilPOS'ta
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();

    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    // Tek malzeme: espresso çekirdeği, ay sonu fiyatı 0,4 ₺/gr; latte 20 gr, fire yok (ürüne özel fire 0): rakamlar elle izlensin
    const [c] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    coffee = c.id;
    const [cat] = await db.insert(s.categories).values({ name: "Günlük iş kahveleri", sortOrder: 1 }).returning({ id: s.categories.id });
    const [l] = await db.insert(s.products).values({ categoryId: cat.id, name: "Günlük latte", size: "M", price: 120, fireOverride: 0 }).returning({ id: s.products.id });
    latte = l.id;
    await db.insert(s.recipeItems).values({ productId: latte, ingredientId: coffee, qty: 20, sortOrder: 1 });

    // Kasım sayımı faturayla birebir: Tuzla 6 KG (10 Kasım faturası 6 KG @300 ₺), Marina 2 KG (12 Kasım faturası 2 KG @500 ₺)
    await months("2026-11");
    await counts("2026-11", 6, 2);
    await db.insert(s.parasutProductLinks).values({ productKey: "gunluk:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 });
    await bill("2026-11-10", 6, 1800, "tuzla");
    await bill("2026-11-12", 2, 1000, "marina");
    // Aralık: Tuzla 5 Aralık 100 latte (2000 gr), 10 Aralık fatura 2 KG @320 ₺; Marina 6 Aralık 50 latte (1000 gr)
    await bill("2026-12-10", 2, 640, "tuzla");
    await dayEnd("2026-12-05", "tuzla", 100);
    await dayEnd("2026-12-06", "marina", 50);

    actions = await import("../src/server/actions/stok-defteri");
    reader = await import("../src/server/data/stok-defteri");
    daily = await import("../src/server/stok-defteri-gunluk");

    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await actions.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  afterEach(() => {
    who.role = "admin";
    override.clear();
    sealCalls.length = 0;
  });

  async function months(month: string) {
    await db.insert(s.months).values([
      { month, branchId: "tuzla" },
      { month, branchId: "marina" },
    ]);
  }
  async function counts(month: string, tuzlaKg: number, marinaKg: number) {
    await db.insert(s.stockCounts).values([
      { month, branchId: "tuzla", ingredientId: coffee, qty: tuzlaKg, factor: 1000, countedBy: "Ayşe" },
      { month, branchId: "marina", ingredientId: coffee, qty: marinaKg, factor: 1000, countedBy: "Ayşe" },
    ]);
  }
  async function bill(date: string, kg: number, net: number, branchId: string) {
    const [row] = await db
      .insert(s.invoices)
      .values({ date, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, payable: net * 1.1, vat: net * 0.1, source: "parasut", origin: "parasut", branchId, companyWide: false })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `gunluk-${row.id}`, productKey: "gunluk:kahve", productName: "Espresso çekirdeği 1 KG", quantity: kg, unitPrice: net / kg, netTotal: net });
  }
  async function dayEnd(date: string, branchId: string, lattes: number) {
    const z = { zNo: 1, receipts: 1, zTotal: 0, cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    await db.insert(s.posDayReports).values({ date, branchId, z, payments: [], ikram: [], source: "asilpos" as const }).onConflictDoNothing();
    await db.insert(s.posDailySales).values({ date, branchId, posName: "LATTE M", productId: latte, qty: lattes, revenue: lattes * 120 });
  }

  const periods = (branchId: string) => db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, branchId)).orderBy(asc(s.stockLedgerPeriods.id));
  /** Defterin iki tablosunun ve işlem geçmişinin bütün satırları: "hiçbir şey yazılmadı" bunlarla karşılaştırılır */
  const snapshot = async () =>
    JSON.stringify({
      periods: await db.select().from(s.stockLedgerPeriods).orderBy(asc(s.stockLedgerPeriods.id)),
      moves: (await db.execute(sql`select count(*)::int as n from stock_ledger_moves`))[0],
      log: await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(asc(s.activityLog.id)),
    });
  const systemLog = async () =>
    (await db.select().from(s.activityLog).orderBy(asc(s.activityLog.id))).filter((r) => r.userName === "Sistem").map((r) => [r.action, r.branchId, r.detail]);
  const run = () => daily.runLedgerDailyStep();
  const brief = (r: Awaited<ReturnType<typeof run>>) => r.branches.map((b) => [b.branchId, b.frozen, b.sealed, b.waiting, b.error]);

  test("kesinleşmemiş açılışta hiçbir şey yazılmaz; adım yazılmaz", async () => {
    at("2026-12-10T08:30:00+03:00");
    const before = await snapshot();
    const r = await run();
    assert.deepEqual(brief(r), [
      ["marina", null, [], null, null],
      ["tuzla", null, [], null, null],
    ]);
    assert.deepEqual([r.left, r.running], [[], null]);
    assert.equal(stokDefteriStep(r), undefined, "adım yazılmaz");
    assert.equal(await snapshot(), before, "hiçbir şey yazılmadı");
  });

  test("11 Aralık 08:30: iki şubenin açılışı dondurulur (şube kimliği sırası), Sistem adıyla geçmişe; ikinci koşu hiçbir şey yazmaz", async () => {
    at("2026-12-11T08:30:00+03:00");
    const r = await run();
    assert.deepEqual(brief(r), [
      ["marina", "2026-11", [], null, null],
      ["tuzla", "2026-11", [], null, null],
    ]);
    // Açılış: Kasım sayımı faturayla birebir (Tuzla 6000 gr @0,3 = 1800 ₺; Marina 2000 gr @0,5 = 1000 ₺)
    const [t] = await periods("tuzla");
    const [m] = await periods("marina");
    close((t.openingLayers as LedgerOpening).value, 1800, "Tuzla açılışı");
    close((m.openingLayers as LedgerOpening).value, 1000, "Marina açılışı");
    assert.deepEqual([t.status, m.status], ["acik", "acik"]);
    assert.deepEqual(await systemLog(), [
      ["Sürekli stok açılışı kesinleşti", "marina", "Marina · Kasım 2026 sayımı (günlük iş)"],
      ["Sürekli stok açılışı kesinleşti", "tuzla", "Tuzla · Kasım 2026 sayımı (günlük iş)"],
    ]);
    const step = stokDefteriStep(r);
    assert.deepEqual(step, { code: "frozen", note: "Marina: açılış sayımı (Kasım 2026) kesinleşti · Tuzla: açılış sayımı (Kasım 2026) kesinleşti" });
    // İkinci koşu (aynı gün)
    const before = await snapshot();
    const again = await run();
    assert.deepEqual(brief(again), [
      ["marina", null, [], null, null],
      ["tuzla", null, [], null, null],
    ]);
    assert.equal(stokDefteriStep(again), undefined);
    assert.equal(await snapshot(), before, "ikinci koşu hiçbir şey yazmadı");
  });

  test("5 Ocak: Aralık bitti, sayım tam ama kesinleşmedi: günlük iş yazmaz; düğme basılabilir (mühür durumu)", async () => {
    at("2026-12-20T12:00:00+03:00");
    const mid = (await reader.loadLedgerView("tuzla")).seal;
    assert.equal(mid?.closingMonth, null, "Aralık bitmedi: kapatan sayım yok");
    // Aralık sayımı: Tuzla 5,5 KG, Marina 0,9 KG
    await months("2026-12");
    await counts("2026-12", 5.5, 0.9);
    at("2027-01-05T08:30:00+03:00");
    const before = await snapshot();
    const r = await run();
    assert.equal(stokDefteriStep(r), undefined);
    assert.deepEqual(sealCalls, ["marina", "tuzla"], "her şubede bir kez bakıldı");
    assert.equal(await snapshot(), before, "kesinleşmemiş sayımda hiçbir şey yazılmadı");
    const view = await reader.loadLedgerView("tuzla");
    const [t] = await periods("tuzla");
    assert.deepEqual(view.seal, { periodId: t.id, startsOn: "2026-12-01", openingMonth: "2026-11", closingMonth: "2026-12", finality: null });
  });

  test("eylem yalnız yöneticinin: personel ve müdür mühürleyemez, hiçbir şey yazılmaz", async () => {
    at("2027-01-05T12:00:00+03:00");
    const before = await snapshot();
    const errors = mock.method(console, "error", () => {});
    try {
      for (const role of ["staff", "manager"] as const) {
        who.role = role;
        const [t] = await periods("tuzla");
        const res = await actions.sealStockLedger({ branchId: "tuzla", periodId: t.id }).catch((e: Error) => ({ ok: false as const, error: e.message }));
        assert.equal(res.ok, false, role);
      }
    } finally {
      errors.mock.restore();
    }
    assert.deepEqual(sealCalls, [], "çekirdeğe hiç inilmedi");
    assert.equal(await snapshot(), before);
  });

  test("11 Ocak: Marina hata verirken Tuzla kendiliğinden mühürlenir (rakamlar elle); adım hata, iş kısmen", async () => {
    at("2027-01-11T08:30:00+03:00");
    override.set("marina", () => Promise.reject(new Error("bağlantı koptu (deneme)")));
    const errors = mock.method(console, "error", () => {});
    let r: Awaited<ReturnType<typeof run>>;
    try {
      r = await run();
    } finally {
      errors.mock.restore();
    }
    assert.deepEqual(brief(r), [
      ["marina", null, [], null, "bağlantı koptu (deneme)"],
      ["tuzla", null, ["2026-12"], null, null],
    ]);
    const [old, next] = await periods("tuzla");
    assert.deepEqual([old.status, old.closingCountMonth, old.sealedBy, next.status, next.startsOn, next.createdBy], ["muhurlu", "2026-12", "otomatik", "acik", "2027-01-01", "otomatik"]);
    // Elle: açılış 6000 gr @0,3 = 1800; 5 Aralık satış 2000 gr en eskiden @0,3 = 600; 10 Aralık fatura 2000 gr @0,32 = 640.
    // Beklenen 6000 gr = 4000 @0,3 + 2000 @0,32 = 1840 ₺. Sayılan 5500 gr: fark −500 gr en eskiden @0,3 = −150 ₺, kapanış 1690 ₺.
    // Yeni açılış Aralık sayımından: en yeni fatura 2000 @0,32 + 3500 @0,3 = 1690 ₺ (değerleme farkı 0)
    const line = (old.summary as LedgerSealSummary).lines.find((x) => x.ingredientId === coffee)!;
    close(line.opening.value, 1800, "açılış");
    close(line.kinds.satis!.qty, -2000, "satış miktarı");
    close(line.kinds.satis!.value, -600, "satış değeri");
    close(line.kinds.fatura!.value, 640, "fatura");
    close(line.expected.qty, 6000, "beklenen miktar");
    close(line.expected.value, 1840, "beklenen değer");
    close(line.diff!.qty, -500, "fark miktarı");
    close(line.diff!.value, -150, "fark değeri");
    close(line.closing.value, 1690, "kapanış");
    close((next.openingLayers as LedgerOpening).value, 1690, "yeni açılış");
    close((old.summary as LedgerSealSummary).totals.valuationDiff, 0, "değerleme farkı");
    // Marina'ya dokunulmadı
    assert.deepEqual(
      (await periods("marina")).map((p) => p.status),
      ["acik"],
    );
    assert.equal(Number((await db.execute(sql`select count(*)::int as n from stock_ledger_moves where branch_id = 'marina'`))[0].n), 0);
    assert.deepEqual((await systemLog()).at(-1), ["Sürekli stok dönemi mühürlendi", "tuzla", "Tuzla · Kasım 2026 → Aralık 2026 sayımı; kendiliğinden (günlük iş)"]);
    const step = stokDefteriStep(r)!;
    assert.deepEqual(step, { code: "error", error: "Marina: hata: bağlantı koptu (deneme) · Tuzla: dönem Aralık 2026 sayımıyla mühürlendi" });
    const ok = { code: "ok" };
    const outcome = dailyOutcome({ sync: { code: "today" }, digest: { code: "sent" }, reminders: ok, karaoke: ok, menu: ok, sales: ok, stokDefteri: step });
    assert.equal(outcome.status, "partial");
    assert.equal(outcome.steps.stokDefteri, "error");
    assert.equal(outcome.message, "Stok defteri: Marina: hata: bağlantı koptu (deneme) · Tuzla: dönem Aralık 2026 sayımıyla mühürlendi");
  });

  test("aynı gün: Marina bekliyor dönerken aynı koşuda yeniden denenmez; Tuzla'ya ikinci bir şey yazılmaz; iş tamam, neden notta", async () => {
    at("2027-01-11T09:10:00+03:00");
    override.set("marina", async () => ({ status: "bekliyor", reason: "Deneme: bu dönem şimdilik mühürlenmez." }));
    const tuzlaBefore = JSON.stringify(await periods("tuzla"));
    const r = await run();
    assert.deepEqual(brief(r), [
      ["marina", null, [], "Deneme: bu dönem şimdilik mühürlenmez.", null],
      ["tuzla", null, [], null, null],
    ]);
    assert.deepEqual(sealCalls, ["marina", "tuzla"], "Marina bir kez denendi");
    assert.equal(JSON.stringify(await periods("tuzla")), tuzlaBefore, "Tuzla'ya bir şey yazılmadı");
    const step = stokDefteriStep(r)!;
    assert.deepEqual(step, { code: "waiting", note: "Marina: mühür bekliyor: Deneme: bu dönem şimdilik mühürlenmez." });
    const ok = { code: "ok" };
    const outcome = dailyOutcome({ sync: { code: "today" }, digest: { code: "sent" }, reminders: ok, karaoke: ok, menu: ok, sales: ok, stokDefteri: step });
    assert.deepEqual([outcome.status, outcome.message], ["ok", "Stok defteri: Marina: mühür bekliyor: Deneme: bu dönem şimdilik mühürlenmez."]);
  });

  test("12 Şubat: çift tıklama ikinci dönemi mühürlemez; günlük iş Marina'yı yetiştirir ve Tuzla'nın Ocak'ını mühürler; ikinci koşu yazmaz", async () => {
    at("2027-01-31T20:00:00+03:00");
    await months("2027-01");
    await counts("2027-01", 5.5, 0.9);
    at("2027-02-12T08:30:00+03:00");
    // Marina'nın Aralık'ı ve Ocak'ı mühürlenebilir. Ekranda Aralık dönemi açıkken iki kez basılır: yalnız Aralık mühürlenir
    const [decM] = await periods("marina");
    const view = await reader.loadLedgerView("marina");
    assert.equal(view.seal?.periodId, decM.id);
    assert.deepEqual([view.seal?.closingMonth, view.seal?.finality], ["2026-12", "pencere"]);
    const first = await actions.sealStockLedger({ branchId: "marina", periodId: decM.id });
    assert.equal(first.ok, true, !first.ok ? first.error : "");
    const afterFirst = await snapshot();
    const second = await actions.sealStockLedger({ branchId: "marina", periodId: decM.id });
    assert.deepEqual(second, { ok: false, error: "Bu dönem zaten mühürlendi ya da kapandı; sayfayı yenileyin." });
    assert.equal(await snapshot(), afterFirst, "ikinci tıklama hiçbir şey yazmadı (Ocak'ın sayımı tam olduğu hâlde)");
    const ms = await periods("marina");
    assert.deepEqual(
      ms.map((p) => [p.status, p.closingCountMonth, p.sealedBy]),
      [
        ["muhurlu", "2026-12", "Yönetici"],
        ["acik", null, null],
      ],
    );
    // Elle: Marina açılış 2000 @0,5 = 1000; 6 Aralık satış 1000 gr @0,5 = 500; beklenen 1000 gr / 500 ₺; sayılan 900: fark −100 gr
    // @0,5 = −50 ₺, kapanış 450 ₺; yeni açılış 900 gr, en yeni fatura (12 Kasım @0,5) = 450 ₺
    const decLine = (ms[0].summary as LedgerSealSummary).lines.find((x) => x.ingredientId === coffee)!;
    close(decLine.expected.value, 500, "Marina beklenen");
    close(decLine.diff!.value, -50, "Marina fark");
    close((ms[1].openingLayers as LedgerOpening).value, 450, "Marina yeni açılış");

    // Günlük iş: Marina'nın Ocak'ı ve Tuzla'nın Ocak'ı (değişiklik yok: fark 0, kapanış = açılış)
    const r = await run();
    assert.deepEqual(brief(r), [
      ["marina", null, ["2027-01"], null, null],
      ["tuzla", null, ["2027-01"], null, null],
    ]);
    for (const [branchId, value] of [
      ["marina", 450],
      ["tuzla", 1690],
    ] as const) {
      const [, jan, feb] = await periods(branchId);
      const l = (jan.summary as LedgerSealSummary).lines.find((x) => x.ingredientId === coffee)!;
      assert.deepEqual([jan.status, jan.sealedBy, feb.status, feb.startsOn], ["muhurlu", "otomatik", "acik", "2027-02-01"], branchId);
      close(l.diff?.value ?? 0, 0, `${branchId} Ocak farkı`);
      close(l.closing.value, value, `${branchId} Ocak kapanışı`);
    }
    assert.deepEqual(stokDefteriStep(r), { code: "sealed", note: "Marina: dönem Ocak 2027 sayımıyla mühürlendi · Tuzla: dönem Ocak 2027 sayımıyla mühürlendi" });
    const before = await snapshot();
    const again = await run();
    assert.equal(stokDefteriStep(again), undefined);
    assert.equal(await snapshot(), before, "ikinci koşu hiçbir şey yazmadı");
    // Eski dönemin kimliğiyle gelen istek (bayat sayfa) yazmaz
    const stale = await actions.sealStockLedger({ branchId: "tuzla", periodId: (await periods("tuzla"))[0].id });
    assert.equal(stale.ok, false);
    assert.equal(await snapshot(), before);
  });

  test("yetişme: iş günlerce çalışmadıysa bir koşuda iki dönem mühürlenir", async () => {
    // Şubat ve Mart sayımları (değişiklik yok); iş 12 Nisan'a kadar çalışmadı
    at("2027-03-31T20:00:00+03:00");
    await months("2027-02");
    await counts("2027-02", 5.5, 0.9);
    await months("2027-03");
    await counts("2027-03", 5.5, 0.9);
    at("2027-04-12T08:30:00+03:00");
    const r = await run();
    assert.deepEqual(brief(r), [
      ["marina", null, ["2027-02", "2027-03"], null, null],
      ["tuzla", null, ["2027-02", "2027-03"], null, null],
    ]);
    assert.deepEqual(
      (await periods("tuzla")).map((p) => [p.status, p.openingCountMonth, p.closingCountMonth]),
      [
        ["muhurlu", "2026-11", "2026-12"],
        ["muhurlu", "2026-12", "2027-01"],
        ["muhurlu", "2027-01", "2027-02"],
        ["muhurlu", "2027-02", "2027-03"],
        ["acik", "2027-03", null],
      ],
    );
    const before = await snapshot();
    assert.equal(stokDefteriStep(await run()), undefined);
    assert.equal(await snapshot(), before, "ikinci koşu hiçbir şey yazmadı");
  });

  test("gerçek bekliyor: gönderen Tuzla durdurulup yeniden başlatılınca Marina'nın Nisan'ı mühürlenmez, bir kez denenir; Tuzla'nın yeni açılışı aynı koşuda dondurulur", async () => {
    // 15 Nisan Tuzla → Marina 0,5 KG; Nisan sayımları tam (Tuzla 5 KG, Marina 1,4 KG)
    at("2027-04-20T12:00:00+03:00");
    await db.insert(s.stockEntries).values([
      { branchId: "tuzla", date: "2027-04-15", kind: "transfer" as const, ingredientId: coffee, qty: -500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: "gunluk-1" },
      { branchId: "marina", date: "2027-04-15", kind: "transfer" as const, ingredientId: coffee, qty: 500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: "gunluk-1" },
    ]);
    at("2027-04-30T20:00:00+03:00");
    await months("2027-04");
    await counts("2027-04", 5, 1.4);
    // 5 Mayıs: Tuzla durdurulur ve Nisan sayımıyla yeniden başlatılır (yeni dönem 1 Mayıs): 15 Nisan çıkışı hiçbir yürüyüşte yok
    at("2027-05-05T12:00:00+03:00");
    const st = await actions.stopStockLedger({ branchId: "tuzla" });
    assert.equal(st.ok, true, !st.ok ? st.error : "");
    const rs = await actions.startStockLedger({ branchId: "tuzla", month: "2027-04" });
    assert.equal(rs.ok, true, !rs.ok ? rs.error : "");
    at("2027-05-11T08:30:00+03:00");
    const marinaBefore = JSON.stringify(await periods("marina"));
    const r = await run();
    assert.deepEqual(
      r.branches.map((b) => [b.branchId, b.frozen, b.sealed, b.error]),
      [
        ["marina", null, [], null],
        ["tuzla", "2027-04", [], null],
      ],
    );
    const waiting = r.branches[0].waiting ?? "";
    assert.match(waiting, /^Bu dönemde Tuzla şubesinden gelen transfer var \(15\.04\.2027\) ve gönderen şubenin o günü artık güncel döneminde değil/);
    assert.deepEqual(sealCalls, ["marina", "tuzla"], "Marina bir kez denendi (döngü yeniden denemedi)");
    assert.equal(JSON.stringify(await periods("marina")), marinaBefore, "Marina'ya hiçbir şey yazılmadı");
    const step = stokDefteriStep(r)!;
    assert.equal(step.code, "waiting", "mühür bekliyor, dondurmadan önemli");
    assert.ok(step.note?.startsWith(`Marina: mühür bekliyor: ${waiting} · Tuzla: açılış sayımı (Nisan 2027) kesinleşti`), step.note ?? "");
    assert.equal(step.error, undefined, "bekliyor hata değildir");
    // Ertesi koşu: Marina yine bekler (yazmaz), Tuzla'ya bir şey yazılmaz
    const before = await snapshot();
    const again = await run();
    assert.deepEqual(
      again.branches.map((b) => [b.branchId, b.frozen, b.sealed, b.waiting !== null]),
      [
        ["marina", null, [], true],
        ["tuzla", null, [], false],
      ],
    );
    assert.equal(await snapshot(), before);
  });
});
