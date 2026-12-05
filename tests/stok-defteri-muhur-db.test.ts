// Sürekli stok defteri: sayımın kesinleşmesi ve dönem mührü gerçek Postgres'te (src/server/stok-defteri-muhur.ts; tasarım
// docs/planlar/surekli-stok.md §6.2, §6.3, §10.1, §10.2, §16; ST1-6 dilim 1).
//
// Kanıtlananlar:
// - Açılış sayımı ertesi ayın 11'i 05:00'ten önce dondurulmaz, sonra dondurulur; dondurulan açılış sayımdaki sonraki
//   düzeltmeden etkilenmez. Tuzla ve Marina ayrı.
// - Ay bitmeden ve sayım kesinleşmeden (yöneticinin mührü yoksa) mühür yok; hiçbir satır yazılmaz.
// - Mühür: dönemin hareketleri ve sayım farkı saklanır (her malzemede toplam = sayılan), özet "beklenen"i mühürden önceki
//   eldeki stokla aynı, dönem `muhurlu`, yeni dönem sayımın kendi FIFO katmanlarıyla (değeri = Stok sayımı tutarı).
// - ÖNCESİ DEĞİŞMEZ: mühür rakam üreten hiçbir tabloya yazmaz, şubelerin veri kümesi (loadDataset) bit düzeyinde aynı;
//   Marina'nın Tahmini stok'u (K10) Marina'nın mührüyle değişmez.
// - MÜHÜRLÜ RAKAM DEĞİŞMEZ: mühürden sonra fatura, satış, reçete ve iki sayım değişse de mühürlü dönemin satırı, özeti,
//   hareketleri ve yeni dönemin açılışı aynen kalır.
// - Tekrar güvenli: ikinci mühür bir şey yazmaz; aynı anda iki mühürden yalnız biri yazar. Personel mühürleyemez.
// - Özet kendi içinde ve saklanan satırlarla tutar (eksiyle kapanan şeker dahil): açılış + türler = beklenen, beklenen + fark
//   = kapanış, saklanan satırlar türe göre = özet, saklanan sayım farkı = özetteki fark.
// - `through` okuyucularda keser: Ocak'ın gün sonu, faturası ve mal girişi mühürlü döneme girmez, yeni dönemde görünür.
// - Gönderen şubenin o günü, okuyucunun maliyet okuduğu dönemde (açık dönem; yoksa en yenisi) olmayan gelen transfer varken
//   mühür yazmaz: o gün mühürlüyse de, gönderen şube durdurulup yeniden başlatıldıysa da; yalnız durdurulmuşsa (maliyet
//   okunur) engellemez; sınır günü kapsanır, yeni dönemin ilk günü kapsanmaz. Hesaptan sonra açılış dondurulursa yazmaz.
// - Mühür yazıldıktan sonra şube adı okunamazsa ya da işlem geçmişine yazılamazsa kullanıcıya hata dönmez.
//
// Kendi geçici veritabanını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-muhur-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { sealButtonIssue, type LedgerOpening, type LedgerSealSummary } from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_muhur_${process.pid}`;

/** Rakam üreten tablolar (tasarım §6.2): defter bunlara hiçbir şey yazmaz */
const FIGURE_TABLES = [
  "stock_counts",
  "stock_extras",
  "invoices",
  "parasut_bill_lines",
  "pos_daily_sales",
  "waste_entries",
  "setting_versions",
  "pnl_entries",
  "months",
  "settings",
  "branch_settings",
  "stock_thresholds",
  "recipe_items",
  "integration_state",
] as const;

const close = (actual: number, expected: number, label: string, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

describe("sürekli stok: kesinleşme ve mühür", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let actions: typeof import("../src/server/actions/stok-defteri");
  let reader: typeof import("../src/server/data/stok-defteri");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let dataset: typeof import("../src/server/data/dataset");
  let estimate: typeof import("../src/server/data/stock-estimate");
  const who: { role: "admin" | "staff" } = { role: "admin" };
  const logFails = { on: false };
  let users: { admin: typeof s.users.$inferSelect; staff: typeof s.users.$inferSelect };
  let coffee = 0;
  let cups = 0;
  let sugar = 0;
  let latte = 0;
  /** Mühürlü dönemlerin kimliği ve mühür anındaki görüntüsü (sonraki testler karşılaştırır) */
  const sealed: { tuzla: number; marina: number; tuzlaJson: string; tuzlaNextOpening: string } = { tuzla: 0, marina: 0, tuzlaJson: "", tuzlaNextOpening: "" };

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
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-muhur-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const [p] = await db.insert(s.users).values({ email: "ayse@laffogato.net", name: "Ayşe", passwordHash: "x", role: "staff" }).returning();
    users = { admin: a, staff: p };
    const me = async () => ({ ...users[who.role], role: who.role });
    // İşlem geçmişi yazımı istenince hata atar (mühür sonrası kayıt hatası kullanıcıya dönmemeli)
    const logPath = require.resolve("../src/server/actions/log");
    const realLog = require(logPath) as typeof import("../src/server/actions/log");
    stub(logPath, {
      ...realLog,
      logActivity: (...a: Parameters<typeof realLog.logActivity>) => (logFails.on ? Promise.reject(new Error("işlem geçmişi yazılamadı (deneme)")) : realLog.logActivity(...a)),
    });
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: me,
      ...dalCapabilities(me),
      requireAdmin: async () => {
        if (who.role !== "admin") throw new Error("yalnız yönetici");
        return me();
      },
    });

    // İki şube de AsilPOS'ta (Marina 22, Tuzla 29 Kasım)
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();

    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    const [c] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    const [b] = await db
      .insert(s.ingredients)
      .values({ name: "Karton bardak", category: "Ambalaj", unit: "adet", packagePrice: 120, packageSize: 24, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 2 })
      .returning({ id: s.ingredients.id });
    // Toz şeker (ay sonu fiyatı 0,05 ₺/gr): Tuzla'da Aralık'ı eksiyle kapatır (satış sayılandan ve girenden fazla)
    const [t] = await db
      .insert(s.ingredients)
      .values({ name: "Toz şeker", category: "Kuru gıda", unit: "gr", packagePrice: 50, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KURU GIDA", sortOrder: 3 })
      .returning({ id: s.ingredients.id });
    coffee = c.id;
    cups = b.id;
    sugar = t.id;
    const [cat] = await db.insert(s.categories).values({ name: "Mühür kahveleri", sortOrder: 1 }).returning({ id: s.categories.id });
    const [l] = await db.insert(s.products).values({ categoryId: cat.id, name: "Mühür latte", size: "M", price: 120 }).returning({ id: s.products.id });
    latte = l.id;
    await db.insert(s.recipeItems).values([
      { productId: latte, ingredientId: coffee, qty: 18, sortOrder: 1 },
      { productId: latte, ingredientId: cups, qty: 1, sortOrder: 2 },
      { productId: latte, ingredientId: sugar, qty: 10, sortOrder: 3 },
    ]);

    const count = (month: string, branchId: string, ingredientId: number, qty: number, factor: number) => ({ month, branchId, ingredientId, qty, factor, countedBy: "Ayşe" });
    await db.insert(s.months).values([
      { month: "2026-11", branchId: "tuzla" },
      { month: "2026-11", branchId: "marina" },
      { month: "2026-12", branchId: "tuzla" },
      { month: "2026-12", branchId: "marina" },
    ]);
    await db.insert(s.stockCounts).values([
      count("2026-11", "tuzla", coffee, 10, 1000),
      count("2026-11", "tuzla", cups, 240, 1),
      count("2026-11", "marina", coffee, 3, 1000),
      count("2026-11", "marina", cups, 100, 1),
      count("2026-11", "tuzla", sugar, 0.5, 1000),
      count("2026-11", "marina", sugar, 1, 1000),
    ]);

    // Kasım ve Aralık faturaları (Paraşüt kalemi, 1 KG = 1000 gr): Tuzla'ya 6 KG @300 (10 Kas) ve 2 KG @320 (10 Ara);
    // Marina'ya 2 KG @500 (12 Kas)
    await db.insert(s.parasutProductLinks).values({ productKey: "muhur:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 });
    await bill("2026-11-10", 6, 1800, "tuzla");
    await bill("2026-12-10", 2, 640, "tuzla");
    await bill("2026-11-12", 2, 1000, "marina");

    // Tuzla'ya 2 Aralık şeker mal girişi 200 gr @0,08 (16 ₺): 5 Aralık satışı (1000 gr) 500 + 200 gr'ı yer, 300 gr eksik açar
    await db.insert(s.stockEntries).values({ branchId: "tuzla", date: "2026-12-02", kind: "giris", ingredientId: sugar, qty: 200, enteredQty: 200, enteredUnit: "gr", factor: 1, amount: 16 });

    // Aralık satışları: Tuzla 5 Aralık 100 latte, Marina 6 Aralık 50 latte (gün sonu geldi)
    await dayEnd("2026-12-05", "tuzla", 100);
    await dayEnd("2026-12-06", "marina", 50);

    actions = await import("../src/server/actions/stok-defteri");
    reader = await import("../src/server/data/stok-defteri");
    core = await import("../src/server/stok-defteri-muhur");
    dataset = await import("../src/server/data/dataset");
    estimate = await import("../src/server/data/stock-estimate");

    // İki şube 1 Aralık'ta Kasım sayımından başlatılır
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
  });

  async function bill(date: string, kg: number, net: number, branchId: string) {
    const [row] = await db
      .insert(s.invoices)
      .values({ date, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, payable: net * 1.1, vat: net * 0.1, source: "parasut", origin: "parasut", branchId, companyWide: false })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `muhur-${row.id}`, productKey: "muhur:kahve", productName: "Espresso çekirdeği 1 KG", quantity: kg, unitPrice: net / kg, netTotal: net });
    return row.id;
  }

  async function dayEnd(date: string, branchId: string, lattes: number) {
    const z = { zNo: 1, receipts: 1, zTotal: 0, cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    await db.insert(s.posDayReports).values({ date, branchId, z, payments: [], ikram: [], source: "asilpos" as const }).onConflictDoNothing();
    await db.insert(s.posDailySales).values({ date, branchId, posName: "LATTE M", productId: latte, qty: lattes, revenue: lattes * 120 });
  }

  /** Ekrandaki düğmenin gönderdiği: açık dönem ve kapatan sayımın ayı (ekran okunduğu gibi) */
  const screen = async (branchId: string) => {
    const seal = (await reader.loadLedgerView(branchId, undefined, { seal: true })).seal;
    return { branchId, periodId: seal?.periodId ?? 0, closingMonth: seal?.closingMonth ?? "" };
  };
  const periods = (branchId: string) => db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, branchId)).orderBy(asc(s.stockLedgerPeriods.id));
  const moveCount = async (branchId?: string) => {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.stockLedgerMoves)
      .where(branchId ? eq(s.stockLedgerMoves.branchId, branchId) : sql`true`);
    return n;
  };
  /** Rakam üreten tabloların bütün satırları (tablo başına, sıralı metin) */
  const figures = async () => {
    const out: Record<string, string> = {};
    for (const t of FIGURE_TABLES) out[t] = JSON.stringify([...(await db.execute(sql.raw(`select * from "${t}" order by 1`)))]);
    return out;
  };
  const datasets = async () => JSON.stringify([await dataset.loadDataset({ scope: "tuzla" }), await dataset.loadDataset({ scope: "marina" })]);
  /** Stok sayımı ekranının tutarı: şubenin modeli (Yalnız şube), ayın sayım tablosu */
  const countTotal = async (branchId: string, month: string) => (await reader.branchStockModel(branchId)).stockSheet(month).total;
  const sealedJson = async (id: number) => JSON.stringify(await core.loadSealedPeriod(id));
  /**
   * Özetin kendi içinde ve saklanan satırlarla tutması (her malzemede, miktar ve değer): açılış + Σ türler = beklenen,
   * beklenen + fark = kapanış, saklanan satırların türe göre toplamı = özetteki türler, özetteki fark = saklanan sayım farkı
   */
  const assertIdentities = (summary: LedgerSealSummary, moves: readonly { ingredientId: number; kind: string; qty: number; value: number }[]) => {
    for (const l of summary.lines) {
      const byKind = new Map<string, { qty: number; value: number }>();
      for (const m of moves.filter((x) => x.ingredientId === l.ingredientId)) {
        const k = byKind.get(m.kind) ?? { qty: 0, value: 0 };
        k.qty += m.qty;
        k.value += m.value;
        byKind.set(m.kind, k);
      }
      const kinds = Object.values(l.kinds);
      for (const f of ["qty", "value"] as const) {
        close(l.opening[f] + kinds.reduce((a, k) => a + (k?.[f] ?? 0), 0), l.expected[f], `${l.name}: açılış + türler = beklenen (${f})`);
        close(l.expected[f] + (l.diff?.[f] ?? 0), l.closing[f], `${l.name}: beklenen + fark = kapanış (${f})`);
        close(byKind.get("baslangic")?.[f] ?? 0, l.opening[f], `${l.name}: başlangıç satırları = açılış (${f})`);
        for (const kind of new Set([...byKind.keys(), ...Object.keys(l.kinds)])) {
          if (kind === "baslangic" || kind === "sayim_farki") continue;
          close(byKind.get(kind)?.[f] ?? 0, l.kinds[kind as keyof typeof l.kinds]?.[f] ?? 0, `${l.name}: ${kind} satırları = özet (${f})`);
        }
        close(byKind.get("sayim_farki")?.[f] ?? 0, l.diff?.[f] ?? 0, `${l.name}: saklanan sayım farkı = özetteki fark (${f})`);
      }
    }
  };

  test("açılış sayımı 11 Aralık 05:00'te kesinleşir: önce dondurulmaz, sonra dondurulur; dondurulan açılış sayım düzeltmesinden etkilenmez (yalnız Tuzla)", async () => {
    at("2026-12-10T12:00:00+03:00");
    assert.equal((await core.finalizeLedgerOpening("tuzla")).status, "bekliyor");
    // 11 Aralık 04:59: iş günü hâlâ 10 Aralık (personelin düzeltme penceresi açık)
    at("2026-12-11T04:59:00+03:00");
    assert.equal((await core.finalizeLedgerOpening("tuzla")).status, "bekliyor");
    assert.equal((await periods("tuzla"))[0].openingLayers, null);

    at("2026-12-11T05:01:00+03:00");
    const computed = (await reader.loadLedgerView("tuzla")).opening!;
    const before = await figures();
    const res = await core.finalizeLedgerOpening("tuzla");
    assert.equal(res.status, "donduruldu");
    assert.equal(res.status === "donduruldu" ? res.finality : null, "pencere");
    const [tp] = await periods("tuzla");
    assert.deepEqual(tp.openingLayers, computed, "dondurulan açılış = sayımdan hesaplanan, bit düzeyinde");
    assert.equal(tp.status, "acik");
    assert.equal((await core.finalizeLedgerOpening("tuzla")).status, "zaten", "ikinci kez yazmaz");
    assert.deepEqual(await figures(), before, "rakam üreten tablolar aynı");
    // Marina ayrı: dokunulmadı
    assert.equal((await periods("marina"))[0].openingLayers, null, "Marina'nın açılışı dondurulmadı");

    // Yönetici Tuzla'nın Kasım sayımını sonradan düzeltir (10 → 11 KG): Stok sayımı tutarı değişir, defterin açılışı değişmez
    const totalBefore = await countTotal("tuzla", "2026-11");
    await db
      .update(s.stockCounts)
      .set({ qty: 11 })
      .where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.branchId, "tuzla"), eq(s.stockCounts.ingredientId, coffee)));
    assert.notEqual(await countTotal("tuzla", "2026-11"), totalBefore, "Stok sayımı tutarı değişti");
    const view = await reader.loadLedgerView("tuzla");
    assert.deepEqual(view.opening, computed, "defterin açılışı dondurulduğu gibi");
    assert.equal(view.lines.find((l) => l.ingredientId === coffee)!.openingCountQty, 10);
  });

  test("ay bitmeden ve sayım kesinleşmeden mühür yok; hiçbir satır yazılmaz; personel mühürleyemez", async () => {
    // Aralık sayımı (iki şube, tam) 31 Aralık akşamı girilir
    await db.insert(s.stockCounts).values([
      { month: "2026-12", branchId: "tuzla", ingredientId: coffee, qty: 8.5, factor: 1000, countedBy: "Ayşe" },
      { month: "2026-12", branchId: "tuzla", ingredientId: cups, qty: 150, factor: 1 },
      { month: "2026-12", branchId: "marina", ingredientId: coffee, qty: 2, factor: 1000, countedBy: "Ayşe" },
      { month: "2026-12", branchId: "marina", ingredientId: cups, qty: 52, factor: 1 },
      { month: "2026-12", branchId: "tuzla", ingredientId: sugar, qty: 0.3, factor: 1000 },
      { month: "2026-12", branchId: "marina", ingredientId: sugar, qty: 0.5, factor: 1000 },
    ]);
    at("2026-12-31T20:00:00+03:00");
    // Ekranın düğmesi basılamaz (kapatan sayım yok); çekirdek de yazmaz
    assert.match(sealButtonIssue((await reader.loadLedgerView("tuzla", undefined, { seal: true })).seal) ?? "", /tam bir ay sonu sayımı yok/, "Aralık bitmedi");
    const early = await core.sealLedgerPeriod("tuzla", { by: "Yönetici", manual: true });
    assert.equal(early.status, "bekliyor");
    assert.match(early.status === "bekliyor" ? early.reason : "", /tam bir ay sonu sayımı yok/);
    // 5 Ocak: Aralık bitti ama sayım 11 Ocak'ta kesinleşir; günlük iş (yöneticinin mührü değil) beklemeli
    at("2027-01-05T12:00:00+03:00");
    const auto = await core.sealLedgerPeriod("tuzla", { by: core.AUTO_SEALER });
    assert.equal(auto.status, "bekliyor");
    assert.match(auto.status === "bekliyor" ? auto.reason : "", /kesinleşmedi \(11\.01\.2027/);
    who.role = "staff";
    const staff = await actions.sealStockLedger(await screen("tuzla"));
    assert.equal(staff.ok, false, "yalnız yönetici");
    assert.equal(await moveCount(), 0);
    assert.deepEqual(
      (await periods("tuzla")).map((p) => p.status),
      ["acik"],
    );
  });

  test("yönetici Tuzla'yı mühürler: hareketler ve sayım farkı saklanır, yeni dönem Aralık sayımıyla açılır; Ocak hareketleri mühre girmez, yeni dönemdedir; öncesi değişmez; Marina'ya dokunulmaz", async () => {
    at("2027-01-05T12:00:00+03:00");
    // Ocak hareketleri (mühürden önce girildi): 3 Ocak gün sonu (30 latte), 4 Ocak fatura 1 KG, 4 Ocak bardak mal girişi
    await dayEnd("2027-01-03", "tuzla", 30);
    const janBill = await bill("2027-01-04", 1, 330, "tuzla");
    const [janEntry] = await db
      .insert(s.stockEntries)
      .values({ branchId: "tuzla", date: "2027-01-04", kind: "giris", ingredientId: cups, qty: 50, enteredQty: 50, enteredUnit: "ADET", factor: 1, amount: 250 })
      .returning({ id: s.stockEntries.id });
    const janRefs = [`gun-sonu:2027-01-03`, `fatura:${janBill}`, `giris:${janEntry.id}`];
    // Sınırsız okuyucu (bugüne kadar) Ocak hareketlerini görür; `through` ile okunan görmez: kesen okuyucular
    const full = (await reader.loadLedger("tuzla", new Date())).view;
    const fullRefs = new Set(full.lines.flatMap((l) => l.moves.map((m) => m.ref)));
    for (const ref of janRefs) assert.ok(fullRefs.has(ref), `sınırsız okuyucu ${ref} hareketini görür`);
    const before = await figures();
    const ds = await datasets();
    const marinaEstimate = JSON.stringify(await estimate.loadStockEstimate("marina", db, new Date()));
    // Mühürden önceki eldeki stok (Aralık sonuna kadar): mührün "beklenen"i bu olmalı
    const pre = (await reader.loadLedger("tuzla", new Date(), { through: "2026-12-31" })).view;
    assert.equal(pre.through, "2026-12-31");
    assert.ok(pre.lines.every((l) => l.moves.every((m) => m.date <= "2026-12-31")), "through: okuyucu Ocak hareketini vermez");
    for (const ref of janRefs) assert.equal(pre.lines.some((l) => l.moves.some((m) => m.ref === ref)), false, `through: ${ref} kesildi`);
    const decTotal = await countTotal("tuzla", "2026-12");

    // Mühür yazıldıktan sonra şube adı okunamazsa kullanıcıya hata dönmez (mühür yazılmıştır); geçmişe kimliğiyle yazılır
    const input = await screen("tuzla");
    const realSelect = db.select.bind(db);
    const failing = mock.method(db, "select", (fields?: Record<string, unknown>) => {
      if (fields && Object.keys(fields).length === 1 && fields.name === s.branches.name) throw new Error("şube adı okunamadı (deneme)");
      return realSelect(fields as never);
    });
    const errors = mock.method(console, "error", () => {});
    let res: Awaited<ReturnType<typeof actions.sealStockLedger>>;
    try {
      res = await actions.sealStockLedger(input);
    } finally {
      failing.mock.restore();
      errors.mock.restore();
    }
    assert.equal(res.ok, true, !res.ok ? res.error : "");
    assert.ok(failing.mock.calls.some((c) => c.error), "şube adı okuması gerçekten düştü");
    assert.ok(errors.mock.calls.some((c) => String(c.arguments[0]).includes("şube adı okunamadı")), "yalnız console.error");
    const [old, next] = await periods("tuzla");
    assert.deepEqual([old.status, old.openingCountMonth, old.closingCountMonth, old.sealedBy], ["muhurlu", "2026-11", "2026-12", "Yönetici"]);
    assert.ok(old.sealedAt, "mühür anı");
    assert.deepEqual([next.status, next.openingCountMonth, next.startsOn, next.createdBy], ["acik", "2026-12", "2027-01-01", "Yönetici"]);
    assert.equal(res.ok && res.data.nextPeriodId, next.id);
    // Açılış 11 Aralık'ta dondurulduğu gibi kaldı (sayımdaki sonraki düzeltme girmedi)
    assert.equal((old.openingLayers as LedgerOpening).lines.find((l) => l.ingredientId === coffee)!.qty, 10_000);

    const read = await core.loadSealedPeriod(old.id);
    assert.ok(read, "mühürlü dönem okunur");
    const stored: NonNullable<typeof read> = read;
    const summary = stored.summary as LedgerSealSummary;
    assert.equal(stored.moves.length, res.ok ? res.data.moves : -1);
    assert.ok(stored.moves.every((m) => m.branchId === "tuzla" && m.periodId === old.id && m.date >= "2026-12-01" && m.date <= "2026-12-31"));
    const counted = { [coffee]: 8500, [cups]: 150, [sugar]: 300 } as Record<number, number>;
    for (const id of [coffee, cups, sugar]) {
      const rows = stored.moves.filter((m) => m.ingredientId === id);
      const line = summary.lines.find((l) => l.ingredientId === id)!;
      const preLine = pre.lines.find((l) => l.ingredientId === id)!;
      close(rows.reduce((a, m) => a + m.qty, 0), counted[id], `${line.name}: saklanan hareketlerin toplamı = Aralık sayımı`);
      close(rows.reduce((a, m) => a + m.value, 0), line.closing.value, `${line.name}: değerlerin toplamı = kapanış değeri`);
      close(line.expected.qty, preLine.qty, `${line.name}: beklenen = mühürden önceki eldeki stok`);
      close(line.expected.value, preLine.value, `${line.name}: beklenenin değeri`);
      const diff = rows.filter((m) => m.kind === "sayim_farki");
      assert.equal(diff.length, 1, `${line.name}: tek sayım farkı satırı`);
      assert.deepEqual([diff[0].date, diff[0].ref], ["2026-12-31", "sayim:2026-12"]);
      close(diff[0].qty, counted[id] - preLine.qty, `${line.name}: fark = sayılan − beklenen`);
    }
    // Özet kendi içinde ve saklanan satırlarla tutar (eksiyle kapanan şeker dahil)
    assertIdentities(summary, stored.moves);
    // Şeker: 500 gr açılış + 200 gr giriş − 1000 gr satış − 50 gr gün sonu firesi = −350 gr (eksik parti ay sonu fiyatı 0,05
    // ile); sayılan 300 gr, fark +650 gr son alış fiyatıyla (0,08) önce eksiği kapatır. Satış ve fire açık dönemde görünen
    // değerleriyle kalır, eksiğin yeniden değerlenmesi farktadır
    const sg = summary.lines.find((l) => l.ingredientId === sugar)!;
    const sgPre = pre.lines.find((l) => l.ingredientId === sugar)!;
    assert.equal(sg.short, true, "şeker farktan önce eksi");
    close(sg.expected.qty, -350, "şeker beklenen");
    close(sg.expected.value, 25 + 16 - (500 * 0.05 + 200 * 0.08 + 350 * 0.05), "şeker beklenenin değeri");
    for (const kind of ["satis", "fire"] as const) {
      close(sg.kinds[kind]!.value, sgPre.moves.filter((m) => m.kind === kind).reduce((a, m) => a + m.value, 0), `şeker ${kind} = mühürden önceki eldeki stoktaki değeri`);
    }
    close(sg.diff!.qty, 650, "şeker fark");
    close(sg.closing.value, 300 * 0.08, "şeker kapanış 300 gr @0,08");
    close(sg.diff!.value, 300 * 0.08 - sg.expected.value, "şeker fark = kapanış − beklenen");
    // Ocak hareketleri mühürlü döneme girmedi
    for (const ref of janRefs) assert.equal(stored.moves.some((m) => m.ref === ref), false, `${ref} mühre girmedi`);
    // Gün sonu yalnız 5 Aralık'ta geldi: dönemin son günü dahil gelmeyen günler uyarıda
    assert.equal(summary.warnings.missingDays.includes("2026-12-05"), false);
    assert.ok(summary.warnings.missingDays.includes("2026-12-31"), "dönemin son günü de sayılır");
    assert.ok(summary.warnings.missingDays.includes("2026-12-30"));
    // Aralık faturası ve satışı saklandı
    assert.ok(stored.moves.some((m) => m.ingredientId === coffee && m.kind === "fatura" && m.date === "2026-12-10"));
    assert.ok(stored.moves.some((m) => m.ingredientId === coffee && m.kind === "satis" && m.date === "2026-12-05"));
    // Yeni dönem sayımın kendi FIFO katmanlarıyla: açılış değeri = Aralık Stok sayımı tutarı
    const nextOpening = next.openingLayers as LedgerOpening;
    assert.equal(nextOpening.value, decTotal, "yeni açılış = Aralık Stok sayımı tutarı");
    close(summary.totals.nextOpeningValue, decTotal, "özetteki yeni açılış");
    close(summary.totals.nextOpeningValue, summary.totals.closingValue + summary.totals.valuationDiff + summary.totals.untrackedValue + summary.extras.next, "mutabakat");
    const view = await reader.loadLedgerView("tuzla");
    assert.equal(view.current?.id, next.id, "ekran yeni dönemi gösterir");
    assert.deepEqual(view.opening, nextOpening);
    assert.deepEqual(
      [view.lines.find((l) => l.ingredientId === coffee)!.openingCountQty, view.lines.find((l) => l.ingredientId === cups)!.openingCountQty],
      [8.5, 150],
    );
    // Ocak hareketleri yeni dönemde
    const nextRefs = new Set(view.lines.flatMap((l) => l.moves.map((m) => m.ref)));
    for (const ref of janRefs) assert.ok(nextRefs.has(ref), `${ref} yeni dönemde`);

    // Öncesi değişmez; Marina'ya dokunulmadı; Marina'nın Tahmini stok'u (K10) aynı
    assert.deepEqual(await figures(), before, "rakam üreten tablolar aynı");
    assert.equal(await datasets(), ds, "Tuzla'nın ve Marina'nın veri kümesi aynı");
    assert.deepEqual(
      (await periods("marina")).map((p) => [p.status, p.openingLayers]),
      [["acik", null]],
    );
    assert.equal(await moveCount("marina"), 0);
    assert.equal(JSON.stringify(await estimate.loadStockEstimate("marina", db, new Date())), marinaEstimate, "Marina'nın Tahmini stok'u aynı");
    const log = await db
      .select({ action: s.activityLog.action, branchId: s.activityLog.branchId, detail: s.activityLog.detail })
      .from(s.activityLog)
      .orderBy(asc(s.activityLog.id));
    const sealLog = log.filter((r) => r.action === "Sürekli stok dönemi mühürlendi");
    assert.deepEqual(
      sealLog.map((r) => [r.action, r.branchId]),
      [["Sürekli stok dönemi mühürlendi", "tuzla"]],
    );
    assert.match(sealLog[0].detail ?? "", /^tuzla · /, "şube adı okunamadı: geçmişe kimliğiyle");

    sealed.tuzla = old.id;
    sealed.tuzlaJson = await sealedJson(old.id);
    sealed.tuzlaNextOpening = JSON.stringify(next.openingLayers);
  });

  test("ikinci mühür hiçbir şey yazmaz (yeni dönemi kapatacak sayım yok)", async () => {
    at("2027-01-12T12:00:00+03:00");
    const n = await moveCount();
    assert.match(sealButtonIssue((await reader.loadLedgerView("tuzla", undefined, { seal: true })).seal) ?? "", /tam bir ay sonu sayımı yok/);
    assert.equal((await core.sealLedgerPeriod("tuzla", { by: core.AUTO_SEALER })).status, "bekliyor");
    assert.equal(await moveCount(), n);
    assert.equal((await periods("tuzla")).length, 2);
    assert.equal(await sealedJson(sealed.tuzla), sealed.tuzlaJson);
  });

  test("MÜHÜRLÜ RAKAM DEĞİŞMEZ: mühürden sonra fatura, satış, reçete ve iki sayım değişse de Tuzla'nın mühürlü dönemi ve yeni açılışı aynı", async () => {
    at("2027-01-12T12:00:00+03:00");
    const decTotal = await countTotal("tuzla", "2026-12");
    // Aralık tarihli geç fatura (Ocak'ta geldi), geç girilen Aralık gün sonu, reçete değişikliği, Aralık ve Kasım sayımı düzeltmesi
    await bill("2026-12-20", 3, 1050, "tuzla");
    await dayEnd("2026-12-28", "tuzla", 40);
    await db.update(s.recipeItems).set({ qty: 25 }).where(and(eq(s.recipeItems.productId, latte), eq(s.recipeItems.ingredientId, coffee)));
    await db
      .update(s.stockCounts)
      .set({ qty: 5 })
      .where(and(eq(s.stockCounts.month, "2026-12"), eq(s.stockCounts.branchId, "tuzla"), eq(s.stockCounts.ingredientId, coffee)));
    await db
      .update(s.stockCounts)
      .set({ qty: 12 })
      .where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.branchId, "tuzla"), eq(s.stockCounts.ingredientId, coffee)));
    assert.notEqual(await countTotal("tuzla", "2026-12"), decTotal, "Stok sayımı'nın Aralık tutarı değişti");

    assert.equal(await sealedJson(sealed.tuzla), sealed.tuzlaJson, "mühürlü dönemin satırı, özeti ve hareketleri aynı");
    const [, next] = await periods("tuzla");
    assert.equal(JSON.stringify(next.openingLayers), sealed.tuzlaNextOpening, "yeni dönemin açılışı aynı");
    const view = await reader.loadLedgerView("tuzla");
    assert.equal(JSON.stringify(view.opening), sealed.tuzlaNextOpening, "ekranın açılışı dondurulmuş");
    // Aralık tarihli geç fatura yeni döneme de girmez (mal Aralık sayımında sayıldı; §8.3)
    const c = view.lines.find((l) => l.ingredientId === coffee)!;
    assert.equal(c.moves.some((m) => m.kind === "fatura" && m.date < "2027-01-01"), false, "Aralık faturası Ocak dönemine girmez");
    assert.equal(c.openingCountQty, 8.5, "sayım düzeltmesi dondurulan açılışa girmez");
  });

  test("gelen transfer: gönderenin (Tuzla) mühürlü gününe mühürden sonra yazılmış çıkış saklı kayıtta yok; Marina mühürlenmez, hiçbir şey yazılmaz", async () => {
    at("2027-01-11T05:30:00+03:00");
    // 15 Aralık Tuzla → Marina 0,5 KG çekirdek, doğrudan tabloya (yazım yolları mühürlü güne artık yazmaz): Tuzla'nın Aralık'ı
    // mühürlü, çıkış ne açık dönemde ne saklı kayıtta (ST1-6 dilim 2a: saklı kayıtta olsaydı maliyet oradan okunurdu)
    const key = "muhur-transfer-1";
    const rows = await db
      .insert(s.stockEntries)
      .values([
        { branchId: "tuzla", date: "2026-12-15", kind: "transfer" as const, ingredientId: coffee, qty: -500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: key },
        { branchId: "marina", date: "2026-12-15", kind: "transfer" as const, ingredientId: coffee, qty: 500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: key },
      ])
      .returning({ id: s.stockEntries.id });
    // Bugünkü okuyucu maliyeti bulamaz (tahmini fiyat): mühürlense yanlış rakam yazılırdı
    const v = await reader.loadLedgerView("marina");
    const tr = v.lines.find((l) => l.ingredientId === coffee)!.moves.find((m) => m.kind === "transfer_giris");
    assert.equal(tr?.estimated, true, "transfer tahmini fiyatla");
    const res = await core.sealLedgerPeriod("marina", { by: core.AUTO_SEALER });
    assert.equal(res.status, "bekliyor");
    assert.match(res.status === "bekliyor" ? res.reason : "", /Tuzla şubesinden gelen transfer var \(15\.12\.2026\)/);
    assert.equal(await moveCount("marina"), 0, "hiçbir hareket yazılmadı");
    assert.deepEqual(
      (await periods("marina")).map((p) => [p.status, p.openingLayers]),
      [["acik", null]],
    );
    // Transfer iptal edilince engel kalkar (sonraki test Marina'yı mühürler)
    await db.update(s.stockEntries).set({ voidedAt: new Date(), voidedBy: "test" }).where(inArray(s.stockEntries.id, rows.map((r) => r.id)));
    assert.deepEqual(await core.unreadableSourceTransfers("marina", "2026-12-01", "2026-12-31", new Date(), db), []);
  });

  test("açılış yarışı: hesaptan sonra kilitten önce açılış dondurulursa mühür yazmaz ('Dönem okunurken değişti')", async () => {
    at("2027-01-11T05:30:00+03:00");
    const [mp] = await periods("marina");
    assert.equal(mp.openingLayers, null, "Marina'nın açılışı henüz dondurulmadı");
    const computed = (await reader.loadLedgerView("marina")).opening!;
    // Mührün işleminin başında açılış dondurulur (finalizeLedgerOpening'in yazdığı gibi), hesap dondurulmamış açılışla yapıldı.
    // Dondurma aynı işlemde yapılır ve sonunda geri alınır: kesinleşmiş açılış bir daha boşaltılamaz (migration 0121'deki
    // tetik), sonraki test dondurulmamış açılışla mühürler
    const ROLLBACK = new Error("geri al (deneme)");
    const racing = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return async (fn: Parameters<DB["transaction"]>[0]) => {
          let out: unknown;
          try {
            await db.transaction(async (tx) => {
              await tx.update(s.stockLedgerPeriods).set({ openingLayers: computed }).where(eq(s.stockLedgerPeriods.id, mp.id));
              out = await fn(tx);
              throw ROLLBACK;
            });
          } catch (e) {
            if (e !== ROLLBACK) throw e;
          }
          return out;
        };
      },
    });
    const res = await core.sealLedgerPeriod("marina", { by: core.AUTO_SEALER, db: racing });
    assert.equal(res.status, "bekliyor");
    assert.match(res.status === "bekliyor" ? res.reason : "", /Dönem okunurken değişti; yeniden deneyin\./);
    assert.equal(await moveCount("marina"), 0, "hiçbir hareket yazılmadı");
    assert.deepEqual(
      (await periods("marina")).map((p) => p.status),
      ["acik"],
    );
    assert.equal((await periods("marina"))[0].openingLayers, null, "dondurma geri alındı");
  });

  test("Marina ayrı: 11 Ocak 05:00'ten sonra günlük iş gibi kendiliğinden mühürlenir; aynı anda iki mühürden yalnız biri yazar; Tuzla'nın mührü aynı", async () => {
    at("2027-01-11T05:30:00+03:00");
    const before = await figures();
    const ds = await datasets();
    const marinaEstimate = JSON.stringify(await estimate.loadStockEstimate("marina", db, new Date()));
    const computedOpening = (await reader.loadLedgerView("marina")).opening!;
    const results = await Promise.all([core.sealLedgerPeriod("marina", { by: core.AUTO_SEALER }), core.sealLedgerPeriod("marina", { by: core.AUTO_SEALER })]);
    const done = results.filter((r) => r.status === "muhurlendi");
    assert.equal(done.length, 1, `yalnız biri yazar: ${JSON.stringify(results.map((r) => r.status))}`);
    assert.equal(results.find((r) => r.status !== "muhurlendi")!.status, "yok");
    const r = done[0];
    assert.equal(r.status === "muhurlendi" ? r.finality : null, "pencere");

    const [old, next] = await periods("marina");
    assert.deepEqual([old.status, old.closingCountMonth, old.sealedBy, next.status, next.startsOn, next.createdBy], ["muhurlu", "2026-12", "otomatik", "acik", "2027-01-01", "otomatik"]);
    assert.deepEqual(old.openingLayers, computedOpening, "dondurulmamış açılış mühürde yazıldı");
    const stored = (await core.loadSealedPeriod(old.id))!;
    assert.equal(stored.moves.length, r.status === "muhurlendi" ? r.moves : -1);
    assert.ok(stored.moves.every((m) => m.branchId === "marina"));
    close(stored.moves.filter((m) => m.ingredientId === coffee).reduce((a, m) => a + m.qty, 0), 2000, "Marina çekirdek = Aralık sayımı");
    close(stored.moves.filter((m) => m.ingredientId === cups).reduce((a, m) => a + m.qty, 0), 52, "Marina bardak = Aralık sayımı");
    assert.equal(stored.moves.some((m) => m.kind === "fatura"), false, "Tuzla'nın faturası Marina'ya girmez");
    assertIdentities(stored.summary!, stored.moves);
    assert.equal((next.openingLayers as LedgerOpening).value, await countTotal("marina", "2026-12"));

    assert.deepEqual(await figures(), before, "rakam üreten tablolar aynı");
    assert.equal(await datasets(), ds, "veri kümeleri aynı");
    assert.equal(JSON.stringify(await estimate.loadStockEstimate("marina", db, new Date())), marinaEstimate, "Marina'nın Tahmini stok'u (K10) mühürle değişmez");
    assert.equal(await sealedJson(sealed.tuzla), sealed.tuzlaJson, "Tuzla'nın mühürlü dönemi aynı");
    sealed.marina = old.id;
  });

  test("gelen transfer: gönderen şube (Tuzla) yalnız durdurulduysa engellenmez; durdurulup yeniden başlatılınca Marina mühürlenmez (sınır: dönemin son günü kapsanır, yeni dönemin ilk günü kapsanmaz)", async () => {
    // Ocak sayımları (iki şube, tam); Tuzla → Marina 0,5 KG çekirdek 15 Ocak, 31 Ocak ve 1 Şubat
    at("2027-01-20T12:00:00+03:00");
    await db.insert(s.months).values([
      { month: "2027-01", branchId: "tuzla" },
      { month: "2027-01", branchId: "marina" },
    ]);
    await db.insert(s.stockCounts).values([
      { month: "2027-01", branchId: "tuzla", ingredientId: coffee, qty: 6, factor: 1000 },
      { month: "2027-01", branchId: "tuzla", ingredientId: cups, qty: 120, factor: 1 },
      { month: "2027-01", branchId: "tuzla", ingredientId: sugar, qty: 0.2, factor: 1000 },
      { month: "2027-01", branchId: "marina", ingredientId: coffee, qty: 3, factor: 1000 },
      { month: "2027-01", branchId: "marina", ingredientId: cups, qty: 50, factor: 1 },
      { month: "2027-01", branchId: "marina", ingredientId: sugar, qty: 0.4, factor: 1000 },
    ]);
    const transfer = (date: string, key: string) => [
      { branchId: "tuzla", date, kind: "transfer" as const, ingredientId: coffee, qty: -500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: key },
      { branchId: "marina", date, kind: "transfer" as const, ingredientId: coffee, qty: 500, enteredQty: 0.5, enteredUnit: "KG", factor: 1000, transferKey: key },
    ];
    const rows = await db
      .insert(s.stockEntries)
      .values([...transfer("2027-01-15", "durdur-1"), ...transfer("2027-01-31", "durdur-2"), ...transfer("2027-02-01", "durdur-3")])
      .returning({ id: s.stockEntries.id });
    const incoming = async () =>
      new Map(
        (await reader.loadLedgerView("marina")).lines
          .find((l) => l.ingredientId === coffee)!
          .moves.filter((m) => m.kind === "transfer_giris")
          .map((m) => [m.date, Boolean(m.estimated)]),
      );
    const blocked = async () => (await core.unreadableSourceTransfers("marina", "2027-01-01", "2027-02-28", new Date(), db)).map((r) => [r.fromBranch, r.date]);

    // Tuzla 31 Ocak'ta durdurulur, yeniden başlatılmaz: maliyet durdurulan dönemden okunur, engel yok
    at("2027-01-31T12:00:00+03:00");
    const st = await actions.stopStockLedger({ branchId: "tuzla" });
    assert.equal(st.ok, true, !st.ok ? st.error : "");
    at("2027-02-02T12:00:00+03:00");
    const onlyStopped = await incoming();
    assert.deepEqual([onlyStopped.get("2027-01-15"), onlyStopped.get("2027-01-31")], [false, false], "yalnız durdurulmuş: maliyet doğru okunur");
    assert.equal(onlyStopped.get("2027-02-01"), true, "1 Şubat'ı kapsayan Tuzla dönemi yok: tahmini (bugünkü gibi)");
    assert.deepEqual(await blocked(), [], "yalnız durdurulmuş gönderen engellemez; o günü kapsayan dönemi olmayan gün de engellemez");

    // Tuzla 5 Şubat'ta Ocak sayımıyla yeniden başlatılır (yeni dönem 1 Şubat): 15 ve 31 Ocak çıkışları hiçbir yürüyüşte yok
    at("2027-02-05T12:00:00+03:00");
    const rs = await actions.startStockLedger({ branchId: "tuzla", month: "2027-01" });
    assert.equal(rs.ok, true, !rs.ok ? rs.error : "");
    const restarted = await incoming();
    assert.deepEqual([restarted.get("2027-01-15"), restarted.get("2027-01-31"), restarted.get("2027-02-01")], [true, true, false], "yeniden başlatınca Ocak transferleri tahmini");
    assert.deepEqual(
      await blocked(),
      [
        ["tuzla", "2027-01-15"],
        ["tuzla", "2027-01-31"],
      ],
      "durdurulan dönemin son günü (31 Ocak) kapsanır, yeni dönemin ilk günü (1 Şubat) kapsanmaz",
    );

    at("2027-02-11T05:30:00+03:00");
    const n = await moveCount("marina");
    const before = (await periods("marina")).map((p) => [p.id, p.status, p.openingLayers === null]);
    const res = await core.sealLedgerPeriod("marina", { by: core.AUTO_SEALER });
    assert.equal(res.status, "bekliyor");
    assert.match(res.status === "bekliyor" ? res.reason : "", /Tuzla şubesinden gelen transfer var \(15\.01\.2027 ve 1 transfer daha\) ve gönderen şubenin o günü artık güncel döneminde değil/);
    assert.equal(await moveCount("marina"), n, "hiçbir hareket yazılmadı");
    assert.deepEqual(
      (await periods("marina")).map((p) => [p.id, p.status, p.openingLayers === null]),
      before,
    );

    // İptal edilince engel kalkar; mühür yazıldıktan sonra işlem geçmişine yazılamazsa kullanıcıya hata dönmez
    await db.update(s.stockEntries).set({ voidedAt: new Date(), voidedBy: "test" }).where(inArray(s.stockEntries.id, rows.map((r) => r.id)));
    assert.deepEqual(await blocked(), []);
    const logsBefore = (await db.select({ id: s.activityLog.id }).from(s.activityLog).where(eq(s.activityLog.action, "Sürekli stok dönemi mühürlendi"))).length;
    const errors = mock.method(console, "error", () => {});
    logFails.on = true;
    const marinaInput = await screen("marina");
    let sealedRes: Awaited<ReturnType<typeof actions.sealStockLedger>>;
    try {
      sealedRes = await actions.sealStockLedger(marinaInput);
    } finally {
      logFails.on = false;
      errors.mock.restore();
    }
    assert.equal(sealedRes.ok, true, !sealedRes.ok ? sealedRes.error : "");
    assert.ok(errors.mock.calls.some((c) => String(c.arguments[0]).includes("işlem geçmişine yazılamadı")), "yalnız console.error");
    const [, jan, feb] = await periods("marina");
    assert.deepEqual([jan.status, jan.closingCountMonth, feb.status, feb.startsOn], ["muhurlu", "2027-01", "acik", "2027-02-01"]);
    assert.equal(sealedRes.ok && sealedRes.data.periodId, jan.id);
    const logsAfter = (await db.select({ id: s.activityLog.id }).from(s.activityLog).where(eq(s.activityLog.action, "Sürekli stok dönemi mühürlendi"))).length;
    assert.equal(logsAfter, logsBefore, "işlem geçmişine yazılamadı (deneme)");
  });
});
