// Sürekli stok defteri: sabah işinin kesinleşme adımı ve "Dönemi mühürle" eylemi gerçek Postgres'te
// (src/server/stok-defteri-gunluk.ts runLedgerDailyStep, src/server/actions/stok-defteri.ts sealStockLedger; tasarım
// docs/planlar/surekli-stok.md §10.1, §18 satır 6-2; ST1-6 dilim 2b).
//
// Kanıtlananlar (rakamlar elle hesaplandı):
// - Ön bakış: kesinleşmemiş sayımda şubeye hiç inilmez, hiçbir şey yazılmaz (10 Aralık; 5 Ocak: Aralık bitti, sayım tam ama 11
//   Ocak'ta kesinleşir); süre dolsa da adım yok (iş "tamam").
// - 11 Aralık 08:30: iki şubenin açılışı dondurulur (Marina, Tuzla: şube kimliği sırası), işlem geçmişine "Sistem", yöneticilere
//   bildirim kaydı; ikinci koşu hiçbir şey yazmaz.
// - 11 Ocak: süre mühre başlamaya yetmezse iki şube "süre yetmedi" notu (hata değil), hiçbir şey yazılmaz. Sonra Marina hata
//   verirken Tuzla mühürlenir (`otomatik`); adım hata, Tuzla'nın mührü ayrı notta. Geçici `bekliyor` not, iş tamam, tek çağrı.
// - 12 Şubat: eylem `periodId` ve `closingMonth` ister; ay uyuşmazsa ve çift tıklamada yazmaz. Kilit süre sınırında alınamazsa
//   geçici `bekliyor`, hiçbir şey yazılmaz. Marina mühürlendikten sonra süre biterse mühür başarıdır, Tuzla "süre yetmedi"
//   (süren işin notu da); sonraki koşu Tuzla'yı mühürler.
// - Tek mühür kuralı: üç aylık birikim (Şubat, Mart, Nisan) üç koşuda, her koşuda bir mühür; not sıradakini söyler.
// - Engel: gönderen Tuzla durdurulup yeniden başlatılınca Marina'nın Mayıs'ı mühürlenmez: adım HATA (iş kısmen), neden ve ne
//   yapılacağı; ekranın mühür durumu aynı engeli söyler, kendiliğinden mühür vaat etmez, eylem aynı nedenle reddeder; transfer
//   iptal edilince sonraki koşu mühürler.
// - Eksik sayım: sayımı kesinleşmiş ama eksik ayda dönem uzar; yöneticilere dönem ve ay başına bir kez bildirim (ertesi sabah ne
//   bildirim ne geçmiş ne not), sonraki ayın eksiği ayrı; sayım tamamlanınca uzamış dönem mühürlenir. Tuzla ve Marina ayrı.
// - Yanıt kopunca (COMMIT'ten sonra bağlantı düştü): yazılan mühür ve açılış dondurma adımda başarı, bildirim gider.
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
import { sealButtonIssue, sealStateText, type LedgerOpening, type LedgerSealSummary } from "../src/lib/stok-defteri";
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
  let core: typeof import("../src/server/stok-defteri-muhur");
  let dbUrl = "";
  const who: { role: Role } = { role: "admin" };
  let users: Record<Role, typeof s.users.$inferSelect>;
  let coffee = 0;
  let latte = 0;
  /** Mühür çağrıları (şube başına) ve deneme için şubeye göre yerine geçen sonuç */
  const sealCalls: string[] = [];
  const override = new Map<string, (opts: { by: string; now?: Date; db?: DB }) => Promise<unknown>>();
  let realCore: typeof import("../src/server/stok-defteri-muhur");
  /** Telefon bildirimi: deneme bir başlık için düşürebilir ya da cihaza gidemedi diyebilir (varsayılan: gerçek gönderim) */
  type Push = typeof import("../src/server/push/send").sendPush;
  let pushImpl: ((...a: Parameters<Push>) => ReturnType<Push>) | null = null;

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
    dbUrl = url.href;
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
    const pushPath = require.resolve("../src/server/push/send");
    const realPush = require(pushPath) as typeof import("../src/server/push/send");
    stub(pushPath, { ...realPush, sendPush: (...a: Parameters<Push>) => (pushImpl ?? realPush.sendPush)(...a) });
    // Mühür çekirdeği: çağrılar sayılır; deneme için bir şubenin sonucu yerine geçer (hata ya da bekliyor)
    const corePath = require.resolve("../src/server/stok-defteri-muhur");
    realCore = require(corePath) as typeof import("../src/server/stok-defteri-muhur");
    stub(corePath, {
      ...realCore,
      sealLedgerPeriod: (branchId: string, opts: Parameters<typeof realCore.sealLedgerPeriod>[1]) => {
        sealCalls.push(branchId);
        const o = override.get(branchId);
        return o ? o(opts) : realCore.sealLedgerPeriod(branchId, opts);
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
    core = realCore;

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
  /** Defterin iki tablosunun, işlem geçmişinin ve bildirim kaydının bütün satırları: "hiçbir şey yazılmadı" bunlarla karşılaştırılır */
  const snapshot = async () =>
    JSON.stringify({
      periods: await db.select().from(s.stockLedgerPeriods).orderBy(asc(s.stockLedgerPeriods.id)),
      moves: (await db.execute(sql`select count(*)::int as n from stock_ledger_moves`))[0],
      log: await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(asc(s.activityLog.id)),
      notes: await db.select({ key: s.notificationLog.key }).from(s.notificationLog).orderBy(asc(s.notificationLog.id)),
    });
  const systemLog = async () =>
    (await db.select().from(s.activityLog).orderBy(asc(s.activityLog.id))).filter((r) => r.userName === "Sistem").map((r) => [r.action, r.branchId, r.detail]);
  const notices = async () => (await db.select().from(s.notificationLog).orderBy(asc(s.notificationLog.id))).map((r) => [r.key, r.subject, r.branchId]);
  const run = (o: { deadlineAt?: number; run?: Awaited<ReturnType<typeof daily.runLedgerDailyStep>> } = {}) => daily.runLedgerDailyStep(o);
  const brief = (r: Awaited<ReturnType<typeof run>>) => r.branches.map((b) => [b.branchId, b.frozen, b.sealed, b.next, b.waiting, b.blocked, b.late, b.error]);
  const ok = { code: "ok" };
  const outcomeOf = (step: ReturnType<typeof stokDefteriStep>) =>
    dailyOutcome({ sync: { code: "today" }, digest: { code: "sent" }, reminders: ok, karaoke: ok, menu: ok, sales: ok, ...(step ? { stokDefteri: step } : {}) });
  /** Şubenin defter kilidini başka bir oturumda tutar (elle stok hareketi ya da başka mühür yazılıyormuş gibi) */
  async function holdingLock<T>(branchId: string, fn: () => Promise<T>): Promise<T> {
    const other = postgres(dbUrl, { max: 1, onnotice: () => {} });
    try {
      await other`select pg_advisory_lock(hashtext(${`stok-defteri:${branchId}`}))`;
      return await fn();
    } finally {
      await other`select pg_advisory_unlock_all()`;
      await other.end();
    }
  }

  test("kesinleşmemiş açılışta şubeye inilmez, hiçbir şey yazılmaz; süre dolsa da adım yok (iş tamam)", async () => {
    at("2026-12-10T08:30:00+03:00");
    const before = await snapshot();
    const r = await run();
    assert.deepEqual(brief(r), [], "ön bakış: iş yok");
    assert.deepEqual(sealCalls, [], "mühür çekirdeğine inilmedi");
    assert.equal(stokDefteriStep(r), undefined, "adım yazılmaz");
    // Süre dolmuş: yapılacak iş yok, kimse "süre yetmedi" yazmaz
    const late = await run({ deadlineAt: Date.now() - 1 });
    assert.deepEqual(brief(late), []);
    assert.equal(stokDefteriStep(late), undefined);
    assert.equal(outcomeOf(stokDefteriStep(late)).status, "ok");
    assert.equal(await snapshot(), before, "hiçbir şey yazılmadı");
  });

  test("11 Aralık 08:30: iki şubenin açılışı dondurulur (şube kimliği sırası), Sistem adıyla geçmişe ve bildirim kaydına; ikinci koşu hiçbir şey yazmaz", async () => {
    at("2026-12-11T08:30:00+03:00");
    // Defter kilidi başka işlemdeyken açılış dondurma beklemez: kilit süresi geçici bekleyiş, hiçbir şey yazılmaz
    const untouched = await snapshot();
    const busy = await holdingLock("marina", () => core.finalizeLedgerOpening("marina", { lockWaitMs: 200 }));
    assert.deepEqual(busy, { status: "bekliyor", reason: core.LEDGER_BUSY_TEXT, wait: "gecici" });
    assert.equal(await snapshot(), untouched, "açılış donmadı, geçmişe ve bildirime yazılmadı");
    // Marina'nın bildirimi düşer, Tuzla'nınki bir cihaza gider: Son gönderimler Marina'yı "gitmedi" gösterir, açılış yine başarı
    pushImpl = async (_topic, msg) => {
      if ((typeof msg === "function" ? msg("tr") : msg).title.startsWith("Marina")) throw new Error("bildirim düştü (deneme)");
      return { sent: 1, removed: 0, failed: 1 };
    };
    const quiet = mock.method(console, "error", () => {});
    let r: Awaited<ReturnType<typeof run>>;
    try {
      r = await run();
    } finally {
      quiet.mock.restore();
      pushImpl = null;
    }
    assert.deepEqual(brief(r), [
      ["marina", "2026-11", null, null, null, null, false, null],
      ["tuzla", "2026-11", null, null, null, null, false, null],
    ]);
    assert.deepEqual(sealCalls, [], "kapatacak ay yok: mühre inilmedi");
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
    assert.deepEqual(await notices(), [
      [`stok-acilis:${m.id}`, "Marina: Kasım 2026 stok açılışı kesinleşti", "marina"],
      [`stok-acilis:${t.id}`, "Tuzla: Kasım 2026 stok açılışı kesinleşti", "tuzla"],
    ]);
    assert.deepEqual(
      (await db.select().from(s.notificationLog).orderBy(asc(s.notificationLog.id))).map((n) => [n.branchId, n.ok, n.error]),
      [
        ["marina", false, "bildirim düştü (deneme)"],
        ["tuzla", true, null],
      ],
    );
    assert.deepEqual(stokDefteriStep(r), { code: "frozen", note: "Marina: açılış sayımı (Kasım 2026) kesinleşti · Tuzla: açılış sayımı (Kasım 2026) kesinleşti" });
    // İkinci koşu (aynı gün)
    const before = await snapshot();
    const again = await run();
    assert.deepEqual(brief(again), []);
    assert.equal(stokDefteriStep(again), undefined);
    assert.equal(await snapshot(), before, "ikinci koşu hiçbir şey yazmadı");
  });

  test("5 Ocak: Aralık bitti, sayım tam ama kesinleşmedi: günlük iş inmez; düğme basılabilir, bekleyen kayıtlar sayılır", async () => {
    at("2026-12-20T12:00:00+03:00");
    const mid = (await reader.loadLedgerView("tuzla", undefined, { seal: true })).seal;
    assert.equal(mid?.closingMonth, null, "Aralık bitmedi: kapatan sayım yok");
    assert.deepEqual(mid?.pending, { entries: 0, sales: 0, missingDays: 0 }, "kapatan sayım yokken sayılmaz");
    // Aralık sayımı: Tuzla 5,5 KG, Marina 0,9 KG
    await months("2026-12");
    await counts("2026-12", 5.5, 0.9);
    at("2027-01-05T08:30:00+03:00");
    const before = await snapshot();
    const r = await run();
    assert.equal(stokDefteriStep(r), undefined);
    assert.deepEqual(sealCalls, [], "ön bakış: Aralık 11 Ocak'ta kesinleşir, çekirdeğe inilmedi");
    assert.equal(await snapshot(), before, "kesinleşmemiş sayımda hiçbir şey yazılmadı");
    const view = await reader.loadLedgerView("tuzla", undefined, { seal: true });
    // Mühür durumunu istemeyen okuyucu (kartlar, Tahmini stok, asistan, eylemler): `seal` null, ek sorgu yok; geri kalan aynı
    const plain = await reader.loadLedgerView("tuzla");
    assert.equal(plain.seal, null);
    assert.equal(JSON.stringify({ ...plain, seal: undefined }), JSON.stringify({ ...view, seal: undefined }), "mühür durumu dışında çıktı aynı");
    const [t] = await periods("tuzla");
    // Elle: Aralık'ta Tuzla'nın gün sonu yalnız 5 Aralık'ta geldi: 31 − 1 = 30 gün gün sonu yok; fatura deftere girdi, satış ürüne bağlı
    assert.deepEqual(view.seal, {
      periodId: t.id,
      startsOn: "2026-12-01",
      openingMonth: "2026-11",
      closingMonth: "2026-12",
      finality: null,
      blocked: null,
      pending: { entries: 0, sales: 0, missingDays: 30 },
    });
    assert.equal(sealButtonIssue(view.seal), null);
  });

  test("eylem yalnız yöneticinin: personel ve müdür mühürleyemez, hiçbir şey yazılmaz", async () => {
    at("2027-01-05T12:00:00+03:00");
    const before = await snapshot();
    const errors = mock.method(console, "error", () => {});
    try {
      for (const role of ["staff", "manager"] as const) {
        who.role = role;
        const [t] = await periods("tuzla");
        const res = await actions.sealStockLedger({ branchId: "tuzla", periodId: t.id, closingMonth: "2026-12" }).catch((e: Error) => ({ ok: false as const, error: e.message }));
        assert.equal(res.ok, false, role);
      }
    } finally {
      errors.mock.restore();
    }
    assert.deepEqual(sealCalls, [], "çekirdeğe hiç inilmedi");
    assert.equal(await snapshot(), before);
  });

  test("11 Ocak: süre mühre yetmezse not (hata değil, hiçbir şey yazılmaz); sonra Marina hata verirken Tuzla mühürlenir (rakamlar elle), hata ile not ayrı", async () => {
    at("2027-01-11T08:30:00+03:00");
    const before = await snapshot();
    const late = await run({ deadlineAt: Date.now() - 1 });
    assert.deepEqual(brief(late), [
      ["marina", null, null, null, null, null, true, null],
      ["tuzla", null, null, null, null, null, true, null],
    ]);
    assert.deepEqual(sealCalls, [], "mühre başlanmadı");
    assert.deepEqual(stokDefteriStep(late), { code: "late", note: "Marina: süre yetmedi, sonraki koşuda · Tuzla: süre yetmedi, sonraki koşuda" });
    assert.deepEqual([outcomeOf(stokDefteriStep(late)).status, outcomeOf(stokDefteriStep(late)).steps.stokDefteri], ["ok", "late"]);
    assert.equal(await snapshot(), before);

    override.set("marina", () => Promise.reject(new Error("bağlantı koptu (deneme)")));
    // Tuzla'nın mühür bildirimi hiçbir cihaza gidemez: kayıt "gitmedi", mühür yine başarı
    pushImpl = async () => ({ sent: 0, removed: 0, failed: 2 });
    const errors = mock.method(console, "error", () => {});
    let r: Awaited<ReturnType<typeof run>>;
    try {
      r = await run();
    } finally {
      errors.mock.restore();
      pushImpl = null;
    }
    assert.deepEqual(brief(r), [
      ["marina", null, null, null, null, null, false, "bağlantı koptu (deneme)"],
      ["tuzla", null, "2026-12", null, null, null, false, null],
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
    assert.deepEqual((await notices()).at(-1), [`stok-muhur:${old.id}`, "Tuzla: Aralık 2026 stok dönemi kendiliğinden mühürlendi", "tuzla"]);
    const [lastNotice] = await db.select().from(s.notificationLog).where(eq(s.notificationLog.key, `stok-muhur:${old.id}`));
    assert.deepEqual([lastNotice.ok, lastNotice.error], [false, "2 cihaza gönderilemedi"]);
    const step = stokDefteriStep(r)!;
    assert.deepEqual(step, { code: "error", error: "Marina: hata: bağlantı koptu (deneme)", note: "Tuzla: dönem Aralık 2026 sayımıyla mühürlendi" });
    const outcome = outcomeOf(step);
    assert.equal(outcome.status, "partial");
    assert.equal(outcome.steps.stokDefteri, "error");
    assert.equal(outcome.message, "Stok defteri: Marina: hata: bağlantı koptu (deneme) — Bilgi: Stok defteri: Tuzla: dönem Aralık 2026 sayımıyla mühürlendi");
  });

  test("aynı gün: Marina geçici bekliyor (not, iş tamam), aynı koşuda yeniden denenmez; Tuzla'da iş yok", async () => {
    at("2027-01-11T09:10:00+03:00");
    override.set("marina", async () => ({ status: "bekliyor", reason: "Dönem okunurken değişti; yeniden deneyin.", wait: "gecici" }));
    const tuzlaBefore = JSON.stringify(await periods("tuzla"));
    const r = await run();
    assert.deepEqual(brief(r), [["marina", null, null, null, "Dönem okunurken değişti; yeniden deneyin.", null, false, null]]);
    assert.deepEqual(sealCalls, ["marina"], "Marina bir kez denendi; Tuzla'nın yeni döneminde kesinleşmiş ay yok");
    assert.equal(JSON.stringify(await periods("tuzla")), tuzlaBefore, "Tuzla'ya bir şey yazılmadı");
    const step = stokDefteriStep(r)!;
    assert.deepEqual(step, { code: "waiting", note: "Marina: mühür bekliyor: Dönem okunurken değişti; yeniden deneyin." });
    assert.deepEqual([outcomeOf(step).status, outcomeOf(step).message], ["ok", "Stok defteri: Marina: mühür bekliyor: Dönem okunurken değişti; yeniden deneyin."]);
  });

  test("12 Şubat: eylem ekrandaki ay uyuşmazsa ve çift tıklamada yazmaz; kilit süresi dolunca geçici bekliyor; mühürden sonra süre biterse mühür başarı", async () => {
    at("2027-01-31T20:00:00+03:00");
    await months("2027-01");
    await counts("2027-01", 5.5, 0.9);
    at("2027-02-12T08:30:00+03:00");
    // Marina'nın Aralık'ı ve Ocak'ı mühürlenebilir. Ekranda Aralık dönemi açık
    const [decM] = await periods("marina");
    const view = await reader.loadLedgerView("marina", undefined, { seal: true });
    assert.equal(view.seal?.periodId, decM.id);
    assert.deepEqual([view.seal?.closingMonth, view.seal?.finality, view.seal?.blocked], ["2026-12", "pencere", null]);
    // Ekranın ayı sunucunun mühürleyeceği aydan farklı (bayat sayfa): yazılmaz
    const before = await snapshot();
    const wrong = await actions.sealStockLedger({ branchId: "marina", periodId: decM.id, closingMonth: "2027-01" });
    assert.deepEqual(wrong, { ok: false, error: "Ekrandaki dönem değişti; sayfayı yenileyin." });
    assert.equal(await snapshot(), before, "ay uyuşmazlığında hiçbir şey yazılmadı");
    // İki kez basılır: yalnız Aralık mühürlenir
    const first = await actions.sealStockLedger({ branchId: "marina", periodId: decM.id, closingMonth: "2026-12" });
    assert.equal(first.ok, true, !first.ok ? first.error : "");
    const afterFirst = await snapshot();
    const second = await actions.sealStockLedger({ branchId: "marina", periodId: decM.id, closingMonth: "2026-12" });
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

    // Kilit: Tuzla'nın defter kilidi başka bir oturumda tutulurken mühür süre sınırında vazgeçer (geçici), hiçbir şey yazılmaz
    const lockBefore = await snapshot();
    const busy = await holdingLock("tuzla", () => core.sealLedgerPeriod("tuzla", { by: core.AUTO_SEALER, lockWaitMs: 200 }));
    assert.deepEqual(busy, { status: "bekliyor", reason: core.LEDGER_BUSY_TEXT, wait: "gecici" });
    assert.equal(await snapshot(), lockBefore, "kilit alınamadı: hiçbir şey yazılmadı");

    // Günlük iş: Marina'nın Ocak'ı mühürlenir, mühürden sonra süre biter (saat 60 sn ileri): Tuzla'ya başlanmaz, not; mühür başarı.
    // Marina'nın mühür çağrısı sürerken adım beklenmeden yazılsaydı "sürüyordu" notu olurdu
    const live: Awaited<ReturnType<typeof run>> = { branches: [] };
    let midway: ReturnType<typeof stokDefteriStep>;
    override.set("marina", async (opts) => {
      midway = stokDefteriStep(live);
      const res = await realCore.sealLedgerPeriod("marina", opts);
      mock.timers.tick(60_000);
      return res;
    });
    const r = await run({ deadlineAt: Date.now() + 30_000, run: live });
    assert.deepEqual(midway!, { code: "waiting", note: "Marina: süre doldu, mühür işlemi sürüyordu; sonucu ertesi sabah görünür (yazıldıysa ikinci kez yazılmaz)" });
    assert.deepEqual(brief(r), [
      ["marina", null, "2027-01", null, null, null, false, null],
      ["tuzla", null, null, null, null, null, true, null],
    ]);
    const step = stokDefteriStep(r)!;
    assert.deepEqual(step, { code: "sealed", note: "Marina: dönem Ocak 2027 sayımıyla mühürlendi · Tuzla: süre yetmedi, sonraki koşuda" });
    assert.equal(outcomeOf(step).status, "ok", "mühür hata olarak raporlanmaz, süre yetmedi not");
    // Sonraki koşu Tuzla'nın Ocak'ını mühürler (değişiklik yok: fark 0, kapanış = açılış)
    override.clear();
    const r2 = await run();
    assert.deepEqual(brief(r2), [["tuzla", null, "2027-01", null, null, null, false, null]]);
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
    const settled = await snapshot();
    assert.equal(stokDefteriStep(await run()), undefined);
    assert.equal(await snapshot(), settled, "üçüncü koşu hiçbir şey yazmadı");
    // Eski dönemin kimliğiyle gelen istek (bayat sayfa) yazmaz
    const stale = await actions.sealStockLedger({ branchId: "tuzla", periodId: (await periods("tuzla"))[0].id, closingMonth: "2026-12" });
    assert.equal(stale.ok, false);
    assert.equal(await snapshot(), settled);
  });

  test("tek mühür kuralı: birikim her koşuda bir mühür; not yalnız kesinleşmiş sıradakini söyler (tam ama kesinleşmemiş sayımda vaat yok), iş bitince yazmaz", async () => {
    // Şubat, Mart ve Nisan sayımları (değişiklik yok); iş 12 Mayıs'a kadar çalışmadı
    at("2027-04-30T20:00:00+03:00");
    for (const m of ["2027-02", "2027-03", "2027-04"]) {
      await months(m);
      await counts(m, 5.5, 0.9);
    }
    // 5 Mayıs: Şubat (11 Mart) ve Mart (11 Nisan) kesinleşti; Nisan sayımı TAM ama 11 Mayıs'ta kesinleşir. 12 Mayıs: Nisan da
    const expected: [string, string, string | null][] = [
      ["2027-05-05T08:30:00+03:00", "2027-02", "2027-03"],
      ["2027-05-05T08:30:00+03:00", "2027-03", null],
      ["2027-05-12T08:30:00+03:00", "2027-04", null],
    ];
    for (const [day, sealed, next] of expected) {
      at(day);
      const r = await run();
      assert.deepEqual(brief(r), [
        ["marina", null, sealed, next, null, null, false, null],
        ["tuzla", null, sealed, next, null, null, false, null],
      ]);
      const label = (m: string) => ({ "2027-02": "Şubat 2027", "2027-03": "Mart 2027", "2027-04": "Nisan 2027" })[m];
      const tail = next ? `, sıradaki dönem (${label(next)} sayımı) sonraki koşuda` : "";
      assert.deepEqual(stokDefteriStep(r), {
        code: "sealed",
        note: `Marina: dönem ${label(sealed)} sayımıyla mühürlendi${tail} · Tuzla: dönem ${label(sealed)} sayımıyla mühürlendi${tail}`,
      });
      if (sealed === "2027-03") {
        // Nisan sayımı tam ama kesinleşmedi: bu sabah başka bir şey yok (ön bakış şubeye inmez)
        const quiet = await snapshot();
        assert.deepEqual(brief(await run()), []);
        assert.equal(await snapshot(), quiet, "kesinleşmemiş Nisan için hiçbir şey yazılmadı");
      }
    }
    assert.deepEqual(
      (await periods("tuzla")).map((p) => [p.status, p.openingCountMonth, p.closingCountMonth]),
      [
        ["muhurlu", "2026-11", "2026-12"],
        ["muhurlu", "2026-12", "2027-01"],
        ["muhurlu", "2027-01", "2027-02"],
        ["muhurlu", "2027-02", "2027-03"],
        ["muhurlu", "2027-03", "2027-04"],
        ["acik", "2027-04", null],
      ],
    );
    const before = await snapshot();
    assert.equal(stokDefteriStep(await run()), undefined);
    assert.equal(await snapshot(), before, "dördüncü koşu hiçbir şey yazmadı");
  });

  test("engel: gönderen Tuzla durdurulup yeniden başlatılınca Marina'nın Mayıs'ı mühürlenmez: adım hata, ekran ve eylem aynı nedeni söyler; transfer iptal edilince mühürlenir", async () => {
    // 15 Mayıs Tuzla → Marina 0,5 KG; Mayıs sayımları tam (Tuzla 5 KG, Marina 1,4 KG)
    at("2027-05-20T12:00:00+03:00");
    await db.insert(s.stockEntries).values([
      { branchId: "tuzla", date: "2027-05-15", kind: "transfer" as const, ingredientId: coffee, qty: -500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: "gunluk-1" },
      { branchId: "marina", date: "2027-05-15", kind: "transfer" as const, ingredientId: coffee, qty: 500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: "gunluk-1" },
    ]);
    at("2027-05-31T20:00:00+03:00");
    await months("2027-05");
    await counts("2027-05", 5, 1.4);
    // 5 Haziran: Tuzla durdurulur ve Mayıs sayımıyla yeniden başlatılır (yeni dönem 1 Haziran): 15 Mayıs çıkışı hiçbir yürüyüşte yok
    at("2027-06-05T12:00:00+03:00");
    const st = await actions.stopStockLedger({ branchId: "tuzla" });
    assert.equal(st.ok, true, !st.ok ? st.error : "");
    const rs = await actions.startStockLedger({ branchId: "tuzla", month: "2027-05" });
    assert.equal(rs.ok, true, !rs.ok ? rs.error : "");
    // Ekran (kesinleşmeden önce de): engel, ne yapılacağı; düğme basılamaz, kendiliğinden mühür vaadi yok
    const engel =
      "Bu dönemde Tuzla şubesinden gelen transfer var (15.05.2027) ve gönderen şubenin o günü artık güncel döneminde değil (sürekli stok durdurulup yeniden başlatıldı ya da çıkış o günün mühürlü kaydında yok): transferin maliyeti okunamıyor. Bu kendiliğinden düzelmez: dönem, o transfer iptal edilince mühürlenir (Stok sayımı › Mal girişi › Son kayıtlar, yönetici).";
    const early = (await reader.loadLedgerView("marina", undefined, { seal: true })).seal!;
    assert.deepEqual([early.closingMonth, early.finality, early.blocked], ["2027-05", null, engel]);
    assert.equal(sealButtonIssue(early), engel);
    assert.equal(sealStateText(early), `Dönem Mayıs 2027 sayımıyla mühürlenemiyor, günlük iş de mühürlemez. ${engel}`);
    assert.doesNotMatch(sealStateText(early), /kendiliğinden mühürle|sabah/);

    at("2027-06-11T08:30:00+03:00");
    const marinaBefore = JSON.stringify(await periods("marina"));
    const r = await run();
    assert.deepEqual(brief(r), [
      ["marina", null, null, null, null, engel, false, null],
      ["tuzla", "2027-05", null, null, null, null, false, null],
    ]);
    assert.deepEqual(sealCalls, ["marina"], "Marina bir kez denendi; Tuzla'nın yeni döneminde kapatacak ay yok");
    assert.equal(JSON.stringify(await periods("marina")), marinaBefore, "Marina'ya hiçbir şey yazılmadı");
    const step = stokDefteriStep(r)!;
    // Hata KISA satır (şube, ne olduğu, ne yapılacağı); uzun açıklama notta
    const short = "Marina: dönem mühürlenemiyor; Tuzla şubesinden gelen 15.05.2027 transferinin maliyeti okunamıyor. Transfer iptal edilince mühürlenir (Mal girişi › Son kayıtlar).";
    assert.deepEqual(step, { code: "error", error: short, note: `Marina: engel: ${engel} · Tuzla: açılış sayımı (Mayıs 2027) kesinleşti` });
    const outcome = outcomeOf(step);
    assert.deepEqual([outcome.status, outcome.steps.stokDefteri], ["partial", "error"], "iş kısmen: zil ve e-posta");
    // Zil iletiyi 200, sabah e-postası 300 karakterde keser: hata satırı ikisinden önce biter, "iptal" kesilmez
    assert.ok(outcome.message!.startsWith(`Stok defteri: ${short}`) && `Stok defteri: ${short}`.length < 200, `${`Stok defteri: ${short}`.length} karakter`);
    // Eylem aynı nedenle reddeder
    const mayM = (await periods("marina")).find((x) => x.status === "acik")!;
    const manual = await actions.sealStockLedger({ branchId: "marina", periodId: mayM.id, closingMonth: "2027-05" });
    assert.deepEqual(manual, { ok: false, error: engel });
    // Ertesi koşu: Marina yine hata, Tuzla'da iş yok, hiçbir şey yazılmaz
    const before = await snapshot();
    const again = await run();
    assert.deepEqual(brief(again), [["marina", null, null, null, null, engel, false, null]]);
    assert.equal(await snapshot(), before);
    // Transfer iptal edilince engel kalkar: sonraki koşu mühürler
    await db.update(s.stockEntries).set({ voidedAt: new Date(), voidedBy: "Yönetici", voidReason: "deneme" }).where(eq(s.stockEntries.transferKey, "gunluk-1"));
    assert.equal((await reader.loadLedgerView("marina", undefined, { seal: true })).seal?.blocked, null);
    const cleared = await run();
    assert.deepEqual(brief(cleared), [["marina", null, "2027-05", null, null, null, false, null]]);
  });

  /** Yazımı tamamlayıp yanıtı koparan bağlantı: işlem veritabanında tamamlanır, çağırana hata döner (COMMIT'in yanıtı gelmedi) */
  const lostReply = (base: DB): DB =>
    new Proxy(base, {
      get(t, k) {
        if (k === "transaction") {
          return async (...a: Parameters<DB["transaction"]>) => {
            await t.transaction(...a);
            throw Object.assign(new Error("write CONNECTION_CLOSED localhost:5432 (deneme)"), { code: "CONNECTION_CLOSED" });
          };
        }
        const v = Reflect.get(t, k, t);
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
  const extendedOf = (r: Awaited<ReturnType<typeof run>>) => r.branches.map((b) => [b.branchId, b.extended]);

  test("eksik sayım: Tuzla'nın Haziran sayımı yok, dönem uzar: yöneticilere bir kez bildirim (ertesi sabah yok); Marina ayrı mühürlenir, yanıt kopsa da başarı", async () => {
    // Haziran sayımı yalnız Marina'da (1,2 KG); Tuzla'da hiç sayılmadı
    at("2027-06-30T20:00:00+03:00");
    await months("2027-06");
    await db.insert(s.stockCounts).values({ month: "2027-06", branchId: "marina", ingredientId: coffee, qty: 1.2, factor: 1000, countedBy: "Ayşe" });
    // 5 Temmuz: Haziran kesinleşmedi (11 Temmuz): Tuzla'nın sayımı hâlâ girilebilir, bildirim yok, şubeye inilmez
    at("2027-07-05T08:30:00+03:00");
    const quietBefore = await snapshot();
    assert.deepEqual(brief(await run()), []);
    assert.equal(await snapshot(), quietBefore);
    // 11 Temmuz: Marina'nın mührü yazılır ama yanıt kopar (bağlantı COMMIT'ten sonra düştü)
    at("2027-07-11T08:30:00+03:00");
    const tOpen = (await periods("tuzla")).find((p) => p.status === "acik")!;
    const mOpen = (await periods("marina")).find((p) => p.status === "acik")!;
    override.set("marina", (opts) => realCore.sealLedgerPeriod("marina", { ...opts, db: lostReply(opts.db ?? db) }));
    const warn = mock.method(console, "warn", () => {});
    let r: Awaited<ReturnType<typeof run>>;
    try {
      r = await run();
    } finally {
      warn.mock.restore();
    }
    assert.deepEqual(brief(r), [
      ["marina", null, "2027-06", null, null, null, false, null],
      ["tuzla", null, null, null, null, null, false, null],
    ]);
    assert.deepEqual(extendedOf(r), [
      ["marina", null],
      ["tuzla", { month: "2027-06", counted: 0, total: 1 }],
    ]);
    assert.equal(warn.mock.calls.length, 1, "yanıtın koptuğu sunucu günlüğünde");
    assert.deepEqual(
      (await periods("marina")).slice(-2).map((p) => [p.status, p.openingCountMonth, p.closingCountMonth, p.sealedBy]),
      [
        ["muhurlu", "2027-05", "2027-06", "otomatik"],
        ["acik", "2027-06", null, null],
      ],
      "Marina'nın mührü yazıldı",
    );
    assert.equal(JSON.stringify((await periods("tuzla")).find((p) => p.id === tOpen.id)), JSON.stringify(tOpen), "Tuzla'nın dönemine hiçbir şey yazılmadı");
    // Bildirimler: Marina'nın mührü ve Tuzla'nın eksik sayımı ayrı ayrı; işlem geçmişinde "Sistem"
    assert.deepEqual((await notices()).slice(-2), [
      [`stok-muhur:${mOpen.id}`, "Marina: Haziran 2027 stok dönemi kendiliğinden mühürlendi", "marina"],
      [`stok-eksik:${tOpen.id}:2027-06`, "Tuzla: Haziran 2027 sayımı eksik, stok dönemi mühürlenmedi", "tuzla"],
    ]);
    assert.deepEqual((await systemLog()).slice(-2), [
      ["Sürekli stok dönemi mühürlendi", "marina", "Marina · Mayıs 2027 → Haziran 2027 sayımı; kendiliğinden (günlük iş)"],
      ["Sürekli stok dönemi mühürlenmedi (eksik sayım)", "tuzla", "Tuzla · Haziran 2027 sayımı 0 / 1 kalem; dönem Mayıs 2027 sayımından beri açık (günlük iş)"],
    ]);
    // Adım: mühür başarı (hata değil), eksik sayım not; iş tamam
    const step = stokDefteriStep(r)!;
    assert.deepEqual(step, {
      code: "sealed",
      note: "Marina: dönem Haziran 2027 sayımıyla mühürlendi · Tuzla: Haziran 2027 sayımı eksik (0 / 1 kalem sayıldı): dönem mühürlenmedi, sonraki tam ay sonu sayımına uzar; yöneticilere bildirim gönderildi",
    });
    assert.equal(outcomeOf(step).status, "ok");
    // Ertesi sabah: Tuzla yine eksik, ama ne bildirim ne işlem geçmişi ne not (adım yok); Marina'da iş yok
    at("2027-07-12T08:30:00+03:00");
    const before = await snapshot();
    const again = await run();
    assert.deepEqual(brief(again), [["tuzla", null, null, null, null, null, false, null]]);
    assert.deepEqual(extendedOf(again), [["tuzla", null]]);
    assert.equal(stokDefteriStep(again), undefined, "adım yok");
    assert.equal(await snapshot(), before, "ikinci bildirim yok, geçmişe yazılmadı");
  });

  test("eksik sayım: sonraki ayın eksiği ayrı bildirim; sayım tamamlanınca uzamış dönem (Mayıs → Temmuz) ertesi sabah mühürlenir", async () => {
    at("2027-07-31T20:00:00+03:00");
    await months("2027-07");
    await db.insert(s.stockCounts).values({ month: "2027-07", branchId: "marina", ingredientId: coffee, qty: 1.1, factor: 1000, countedBy: "Ayşe" });
    at("2027-08-11T08:30:00+03:00");
    const tOpen = (await periods("tuzla")).find((p) => p.status === "acik")!;
    const r = await run();
    assert.deepEqual(brief(r), [
      ["marina", null, "2027-07", null, null, null, false, null],
      ["tuzla", null, null, null, null, null, false, null],
    ]);
    assert.deepEqual(extendedOf(r), [
      ["marina", null],
      ["tuzla", { month: "2027-07", counted: 0, total: 1 }],
    ]);
    const tuzlaNotices = (await notices()).filter(([k]) => String(k).startsWith("stok-eksik:"));
    assert.deepEqual(tuzlaNotices, [
      [`stok-eksik:${tOpen.id}:2027-06`, "Tuzla: Haziran 2027 sayımı eksik, stok dönemi mühürlenmedi", "tuzla"],
      [`stok-eksik:${tOpen.id}:2027-07`, "Tuzla: Temmuz 2027 sayımı eksik, stok dönemi mühürlenmedi", "tuzla"],
    ]);
    // Yönetici Temmuz sayımını geç tamamlar (4,8 KG): ertesi sabah dönem Temmuz sayımıyla mühürlenir (Haziran'ı da kapsar)
    at("2027-08-15T12:00:00+03:00");
    await db.insert(s.stockCounts).values({ month: "2027-07", branchId: "tuzla", ingredientId: coffee, qty: 4.8, factor: 1000, countedBy: "Yönetici" });
    at("2027-08-16T08:30:00+03:00");
    const done = await run();
    assert.deepEqual(brief(done), [["tuzla", null, "2027-07", null, null, null, false, null]]);
    assert.deepEqual(extendedOf(done), [["tuzla", null]]);
    assert.deepEqual(
      (await periods("tuzla")).slice(-2).map((p) => [p.status, p.openingCountMonth, p.closingCountMonth, p.startsOn]),
      [
        ["muhurlu", "2027-05", "2027-07", "2027-06-01"],
        ["acik", "2027-07", null, "2027-08-01"],
      ],
    );
    assert.equal((await notices()).filter(([k]) => String(k).startsWith("stok-eksik:")).length, 2, "mühürlenince yeni eksik bildirimi yok");
  });

  test("yanıt kopunca: açılış dondurma ve mühür yazıldıysa adım başarı (Marina açılış, Tuzla mühür; ayrı ayrı), bildirim gider", async () => {
    // Ağustos sayımları tam; 5 Eylül Marina durdurulup Ağustos sayımıyla yeniden başlatılır (açılış dondurulmamış)
    at("2027-08-31T20:00:00+03:00");
    await months("2027-08");
    await counts("2027-08", 4.5, 1.0);
    at("2027-09-05T12:00:00+03:00");
    const st = await actions.stopStockLedger({ branchId: "marina" });
    assert.equal(st.ok, true, !st.ok ? st.error : "");
    const rs = await actions.startStockLedger({ branchId: "marina", month: "2027-08" });
    assert.equal(rs.ok, true, !rs.ok ? rs.error : "");
    at("2027-09-11T08:30:00+03:00");
    const mOpen = (await periods("marina")).find((p) => p.status === "acik")!;
    const tOpen = (await periods("tuzla")).find((p) => p.status === "acik")!;
    assert.equal(mOpen.openingLayers, null);
    const warn = mock.method(console, "warn", () => {});
    let r: Awaited<ReturnType<typeof run>>;
    try {
      r = await daily.runLedgerDailyStep({ db: lostReply(db) });
    } finally {
      warn.mock.restore();
    }
    assert.deepEqual(brief(r), [
      ["marina", "2027-08", null, null, null, null, false, null],
      ["tuzla", null, "2027-08", null, null, null, false, null],
    ]);
    assert.equal(warn.mock.calls.length, 2, "iki yazımın da yanıtı koptu");
    assert.notEqual((await periods("marina")).find((p) => p.id === mOpen.id)!.openingLayers, null, "Marina'nın açılışı dondu");
    assert.deepEqual(
      (await periods("tuzla")).slice(-2).map((p) => [p.status, p.openingCountMonth, p.closingCountMonth]),
      [
        ["muhurlu", "2027-07", "2027-08"],
        ["acik", "2027-08", null],
      ],
    );
    assert.deepEqual((await notices()).slice(-2), [
      [`stok-acilis:${mOpen.id}`, "Marina: Ağustos 2027 stok açılışı kesinleşti", "marina"],
      [`stok-muhur:${tOpen.id}`, "Tuzla: Ağustos 2027 stok dönemi kendiliğinden mühürlendi", "tuzla"],
    ]);
    const step = stokDefteriStep(r)!;
    assert.deepEqual([step.code, step.error], ["sealed", undefined], "hata değil");
  });
});
