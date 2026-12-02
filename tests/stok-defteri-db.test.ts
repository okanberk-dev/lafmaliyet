// Sürekli stok defteri: başlangıç gerçek Postgres'te (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md §6, §16).
// Başlat yalnız şubenin en son tam sayımından (daha eski ay, açık dönem varken ikinci başlatma, geri alma ve AsilPOS'a
// geçmemiş şube reddedilir); açılış değeri şubenin Stok sayımı tutarıdır, Tuzla ve Marina ayrı (her şubenin FIFO havuzu
// kendi ve işletme genelinin faturaları; kişinin Stok değeri görünümü firma geneli olsa da); başlat ve durdur rakam
// üreten tabloların hiçbirine yazmaz ve loadModel'in verisi aynı kalır; öncesine yazma veritabanının tetiğiyle de kapalı;
// sayımdan sonra birimi başka aileye çevrilen malzeme "yeniden sayılmalı". Satış düşüşü (ST1-2): satış günündeki reçete
// (reçete geçmişi), fire, zayi, okuma anındaki POS adı eşleştirmesi, eski ürün, bekleyen satış; Tuzla ile Marina ayrı;
// okumak hiçbir tabloya yazmaz.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/stok-defteri-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_defteri_${process.pid}`;
/** 1 Aralık 2026 öğlen (İstanbul): iş günü Aralık, en son tam sayım Kasım (K1) */
const NOW = "2026-12-01T12:00:00+03:00";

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
] as const;

describe("sürekli stok: başlangıç", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let actions: typeof import("../src/server/actions/stok-defteri");
  let reader: typeof import("../src/server/data/stok-defteri");
  let dataset: typeof import("../src/server/data/dataset");
  let branchUsageCount: typeof import("../src/server/branches").branchUsageCount;
  let withBranchView: typeof import("../src/server/branch-scope").withBranchView;
  const who: { role: "admin" | "staff" } = { role: "admin" };
  let users: { admin: typeof s.users.$inferSelect; staff: typeof s.users.$inferSelect };
  let coffee = 0;
  let cups = 0;
  /** Kasım faturaları (kahve): işletme geneli, Tuzla'ya ve Marina'ya seçilmiş */
  const inv = { shared: 0, tuzla: 0, marina: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-defteri-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: me,
      ...dalCapabilities(me),
      requireAdmin: async () => {
        if (who.role !== "admin") throw new Error("yalnız yönetici");
        return me();
      },
    });

    // İki şube de AsilPOS'ta (Marina 22, Tuzla 29 Kasım); Bodrum ModPOS'ta kalan bir şube
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branches).values({ id: "bodrum", name: "Bodrum", kind: "fiziksel", posSource: "modpos", sortOrder: 9 });
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();

    // Sayım listesi: iki malzeme (bugünkü fiyat: kahve 400 ₺/KG, bardak 5 ₺/adet). Kahvenin Kasım faturaları aşağıda;
    // bardağın faturası yok (ay sonu fiyatıyla)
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
    coffee = c.id;
    cups = b.id;
    const count = (month: string, branchId: string, ingredientId: number, qty: number, factor: number) => ({ month, branchId, ingredientId, qty, factor, countedBy: "Ayşe" });
    await db.insert(s.months).values([
      { month: "2026-10", branchId: "tuzla" },
      { month: "2026-11", branchId: "tuzla" },
      { month: "2026-11", branchId: "marina" },
      { month: "2026-11", branchId: "bodrum" },
      { month: "2026-12", branchId: "tuzla" },
    ]);
    await db.insert(s.stockCounts).values([
      // Tuzla: Ekim tam (daha eski), Kasım tam (en son tam), Aralık yarım (sürüyor)
      count("2026-10", "tuzla", coffee, 8, 1000),
      count("2026-10", "tuzla", cups, 30, 1),
      count("2026-11", "tuzla", coffee, 10, 1000),
      count("2026-11", "tuzla", cups, 24, 1),
      count("2026-12", "tuzla", coffee, 4, 1000),
      // Marina: Kasım tam, başka miktarlar
      count("2026-11", "marina", coffee, 3, 1000),
      count("2026-11", "marina", cups, 10, 1),
      // Bodrum (ModPOS): Kasım tam
      count("2026-11", "bodrum", coffee, 1, 1000),
      count("2026-11", "bodrum", cups, 1, 1),
    ]);
    await db.insert(s.stockExtras).values({ month: "2026-11", branchId: "marina", name: "Kağıt havlu (koli)", unit: "ADET", qty: 2, unitPrice: 85 });

    // Kahvenin Kasım faturaları (Paraşüt kalemi, 1 KG = 1000 gr): işletme geneli 3 KG @ 350 (5 Kas), Tuzla'ya 6 KG @ 300
    // (10 Kas), Marina'ya 2 KG @ 500 (12 Kas). Şube kipinde her şubenin havuzu kendi ve işletme genelinin faturaları
    await db.insert(s.parasutProductLinks).values({ productKey: "defter:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 });
    const bill = async (date: string, kg: number, net: number, branchId: string | null, companyWide = false) => {
      const [row] = await db
        .insert(s.invoices)
        .values({ date, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, payable: net * 1.1, vat: net * 0.1, source: "parasut", origin: "parasut", branchId, companyWide })
        .returning({ id: s.invoices.id });
      await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `defter-${row.id}`, productKey: "defter:kahve", productName: "Espresso çekirdeği 1 KG", quantity: kg, unitPrice: net / kg, netTotal: net });
      return row.id;
    };
    inv.shared = await bill("2026-11-05", 3, 1050, null, true);
    inv.tuzla = await bill("2026-11-10", 6, 1800, "tuzla");
    inv.marina = await bill("2026-11-12", 2, 1000, "marina");

    actions = await import("../src/server/actions/stok-defteri");
    reader = await import("../src/server/data/stok-defteri");
    dataset = await import("../src/server/data/dataset");
    branchUsageCount = (await import("../src/server/branches")).branchUsageCount;
    withBranchView = (await import("../src/server/branch-scope")).withBranchView;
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

  const at = () => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
  };
  const periods = (branchId: string) => db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, branchId)).orderBy(asc(s.stockLedgerPeriods.id));
  /** Rakam üreten tabloların bütün satırları (tablo başına, sıralı metin) */
  const figures = async () => {
    const out: Record<string, string> = {};
    for (const t of FIGURE_TABLES) {
      const rows = await db.execute(sql.raw(`select * from "${t}" order by 1`));
      out[t] = JSON.stringify([...rows]);
    }
    return out;
  };
  /** Stok sayımı ekranının tutarı: şubenin modeli (yöneticinin varsayılan görünümü: Yalnız şube), ayın sayım tablosu */
  const countTotal = async (branchId: string, month: string) => (await dataset.loadModel({ scope: branchId })).stockSheet(month).total;
  /** Kişinin Stok değeri görünümü "Firma geneli" (Stok sayımı'ndaki çip) */
  const firmView = <T>(fn: () => Promise<T>) => withBranchView({ stok_degeri: "firma" }, fn);
  /**
   * Beklenen tutarlar (şube ayrımı 2, 2 Aralık 2026: şube kipinde havuz yalnız şubeye seçilmiş faturalar; işletme geneli fatura
   * "Yalnız not"ta havuzda değil, karşılamadığı miktar ay sonu fiyatıyla). Tuzla, şube kipi: kahve 10 KG = 6 KG Tuzla faturası
   * (1800) + 4 KG ay sonu fiyatı (4 × 400) = 3400, bardak 24 × 5 = 120. Firma kipinde Marina'nın 12 Kasım faturası da havuzda:
   * 2 KG Marina (1000) + 6 KG Tuzla (1800) + 2 KG işletme geneli (700) = 3500. Marina, şube kipi: 3 KG = 2 KG Marina (1000) +
   * 1 KG ay sonu fiyatı (400), bardak 50, listede olmayan 170; firma kipinde 2 KG Marina + 1 KG Tuzla (300)
   */
  const TUZLA = 1800 + 4 * 400 + 24 * 5;
  const TUZLA_FIRM = 1000 + 1800 + 700 + 24 * 5;
  const MARINA = 1000 + 400 + 10 * 5 + 2 * 85;
  const MARINA_FIRM = 1000 + 300 + 10 * 5 + 2 * 85;

  test("başlatmadan önce: seçilebilen tek ay şubenin en son tam sayımı (Tuzla'da Aralık yarım, Ekim eski)", async () => {
    at();
    const view = await reader.loadLedgerView("tuzla");
    assert.equal(view.current, null);
    assert.equal(view.start.month, "2026-11");
    assert.equal(view.start.startsOn, "2026-12-01");
    assert.equal(view.start.issue, null);
    assert.equal(view.start.value, TUZLA);
    assert.equal(view.start.value, await countTotal("tuzla", "2026-11"), "Stok sayımı tutarı");
  });

  test("daha eski ay ve yarım ay seçilemez; personel başlatamaz; hiçbir satır yazılmaz", async () => {
    at();
    const older = await actions.startStockLedger({ branchId: "tuzla", month: "2026-10" });
    assert.equal(older.ok, false);
    assert.match(!older.ok ? older.error : "", /en son tam sayımından/);
    const partial = await actions.startStockLedger({ branchId: "tuzla", month: "2026-12" });
    assert.equal(partial.ok, false);
    who.role = "staff";
    const staff = await actions.startStockLedger({ branchId: "tuzla", month: "2026-11" });
    assert.equal(staff.ok, false, "yalnız yönetici");
    assert.equal((await periods("tuzla")).length, 0);
  });

  test("AsilPOS'a geçmemiş şube başlatılamaz (satışlar gün gün gelmiyor)", async () => {
    at();
    const res = await actions.startStockLedger({ branchId: "bodrum", month: "2026-11" });
    assert.equal(res.ok, false);
    assert.match(!res.ok ? res.error : "", /AsilPOS/);
    assert.equal((await periods("bodrum")).length, 0);
  });

  test("başlat ve durdur rakam üreten hiçbir tabloya yazmaz; loadModel'in verisi aynı kalır; açılış değeri = Stok sayımı tutarı, Tuzla ve Marina ayrı", async () => {
    at();
    const before = await figures();
    const dsBefore = JSON.stringify(await dataset.loadDataset({ scope: "tuzla" }));
    const marinaBefore = JSON.stringify(await dataset.loadDataset({ scope: "marina" }));

    const t = await actions.startStockLedger({ branchId: "tuzla", month: "2026-11" });
    assert.equal(t.ok, true, !t.ok ? t.error : "");
    const m = await actions.startStockLedger({ branchId: "marina", month: "2026-11" });
    assert.equal(m.ok, true, !m.ok ? m.error : "");

    const [tp] = await periods("tuzla");
    assert.deepEqual([tp.openingCountMonth, tp.startsOn, tp.status, tp.openingLayers, tp.createdBy], ["2026-11", "2026-12-01", "acik", null, "Yönetici"]);

    const tuzla = await reader.loadLedgerView("tuzla");
    const marina = await reader.loadLedgerView("marina");
    assert.equal(tuzla.opening!.value, await countTotal("tuzla", "2026-11"), "Tuzla: açılış = Stok sayımı tutarı");
    assert.equal(marina.opening!.value, await countTotal("marina", "2026-11"), "Marina: açılış = Stok sayımı tutarı");
    assert.equal(tuzla.opening!.value, TUZLA);
    assert.equal(marina.opening!.value, MARINA, "Marina'nın listede olmayan kalemi dahil");
    const qty = (v: typeof tuzla, id: number) => v.lines.find((l) => l.ingredientId === id)?.countQty;
    assert.deepEqual([qty(tuzla, coffee), qty(tuzla, cups)], [10, 24], "Tuzla'nın sayımı");
    assert.deepEqual([qty(marina, coffee), qty(marina, cups)], [3, 10], "Marina'nın sayımı");
    assert.equal(tuzla.opening!.extras.length, 0, "Marina'nın ek kalemi Tuzla'ya girmez");

    const stop = await actions.stopStockLedger({ branchId: "marina" });
    assert.equal(stop.ok, true, !stop.ok ? stop.error : "");

    assert.deepEqual(await figures(), before, "rakam üreten tablolar aynı");
    assert.equal(JSON.stringify(await dataset.loadDataset({ scope: "tuzla" })), dsBefore, "Tuzla'nın veri kümesi aynı");
    assert.equal(JSON.stringify(await dataset.loadDataset({ scope: "marina" })), marinaBefore, "Marina'nın veri kümesi aynı");

    const log = await db.select({ action: s.activityLog.action, branchId: s.activityLog.branchId }).from(s.activityLog).orderBy(asc(s.activityLog.id));
    assert.deepEqual(
      log.filter((r) => r.action.startsWith("Sürekli stok")),
      [
        { action: "Sürekli stok başlatıldı", branchId: "tuzla" },
        { action: "Sürekli stok başlatıldı", branchId: "marina" },
        { action: "Sürekli stok durduruldu", branchId: "marina" },
      ],
    );
  });

  test("açılış şubenin fatura havuzuyla: Tuzla'ya Marina'nın faturası, Marina'ya Tuzla'nınki girmez; kişinin görünümü firma geneli olsa da", async () => {
    at();
    const coffeeLayers = (v: Awaited<ReturnType<typeof reader.loadLedgerView>>) =>
      v.opening!.lines.find((l) => l.ingredientId === coffee)!.layers.map((l) => [l.qty, l.ref, l.estimated]);
    const tuzla = await reader.loadLedgerView("tuzla");
    const marina = await reader.loadLedgerView("marina");
    // En eskiden yeniye: faturası bulunamayan kalan (ay sonu fiyatı), şubenin faturası. İşletme geneli fatura havuzda değil
    // (şube ayrımı 2: "Yalnız not"; defterin girişleri de yalnız şubenin faturaları): karşılamadığı miktar ay sonu fiyatıyla
    assert.deepEqual(coffeeLayers(tuzla), [
      [4000, null, true],
      [6000, `fatura:${inv.tuzla}`, false],
    ]);
    assert.deepEqual(coffeeLayers(marina), [
      [1000, null, true],
      [2000, `fatura:${inv.marina}`, false],
    ]);
    assert.equal(JSON.stringify([coffeeLayers(tuzla), coffeeLayers(marina)]).includes(`fatura:${inv.shared}`), false, "işletme geneli faturanın katmanı yok");

    // Kişinin Stok değeri görünümü firma geneli: Stok sayımı ekranı başka tutar gösterir, defterin açılışı şube kipinde kalır
    assert.equal(await firmView(() => countTotal("tuzla", "2026-11")), TUZLA_FIRM, "firma geneli Stok sayımı tutarı");
    assert.equal(await firmView(() => countTotal("marina", "2026-11")), MARINA_FIRM);
    assert.notEqual(TUZLA_FIRM, TUZLA);
    const tuzlaFirm = await firmView(() => reader.loadLedgerView("tuzla"));
    const marinaFirm = await firmView(() => reader.loadLedgerView("marina"));
    assert.equal(tuzlaFirm.opening!.value, TUZLA, "Tuzla'nın açılışı şube kipinde");
    assert.equal(tuzlaFirm.start.value, TUZLA);
    assert.equal(marinaFirm.opening!.value, MARINA, "Marina'nın açılışı şube kipinde");
    assert.deepEqual(coffeeLayers(tuzlaFirm), coffeeLayers(tuzla));
    assert.deepEqual(coffeeLayers(marinaFirm), coffeeLayers(marina));
  });

  test("açık dönem varken ikinci başlatma yok; durdurulan şube aynı sayımla yeniden başlamaz (geri alınamaz)", async () => {
    at();
    const again = await actions.startStockLedger({ branchId: "tuzla", month: "2026-11" });
    assert.equal(again.ok, false);
    assert.match(!again.ok ? again.error : "", /zaten açık/);
    const restart = await actions.startStockLedger({ branchId: "marina", month: "2026-11" });
    assert.equal(restart.ok, false);
    assert.match(!restart.ok ? restart.error : "", /geri alınamaz/);
    const [mp] = await periods("marina");
    assert.equal(mp.status, "durduruldu");
    assert.equal(mp.stoppedBy, "Yönetici");
    const view = await reader.loadLedgerView("marina");
    assert.equal(view.current?.id, mp.id, "durdurulan dönem okunur kalır");
    assert.match(view.start.issue ?? "", /geri alınamaz/);
    const twice = await actions.stopStockLedger({ branchId: "marina" });
    assert.equal(twice.ok, false);
    assert.match(!twice.ok ? twice.error : "", /açık sürekli stok yok/);
  });

  /** Drizzle sorgu hatasını sarar: Postgres'in iletisi `cause`'ta */
  const dbError = (re: RegExp) => (e: unknown) => {
    const msg = `${(e as Error)?.message ?? ""} ${((e as { cause?: Error })?.cause?.message as string | undefined) ?? ""}`;
    assert.match(msg, re);
    return true;
  };

  test("öncesine yazma veritabanında da kapalı: daha eski dönem eklenemez, başlangıç sayımı ve ilk gün değişmez", async () => {
    const insertOld = db.insert(s.stockLedgerPeriods).values({ branchId: "tuzla", openingCountMonth: "2026-10", startsOn: "2026-11-01", status: "durduruldu" });
    await assert.rejects(insertOld, dbError(/daha eski dönem eklenemez/));
    const [tp] = await periods("tuzla");
    await assert.rejects(db.update(s.stockLedgerPeriods).set({ openingCountMonth: "2026-10" }).where(eq(s.stockLedgerPeriods.id, tp.id)), dbError(/değişmez/));
    await assert.rejects(db.update(s.stockLedgerPeriods).set({ startsOn: "2026-11-01" }).where(eq(s.stockLedgerPeriods.id, tp.id)), dbError(/değişmez/));
    // Şube başına tek açık dönem (kısmi benzersiz dizin) ve ilk gün sayım ayından sonra
    await assert.rejects(db.insert(s.stockLedgerPeriods).values({ branchId: "tuzla", openingCountMonth: "2027-01", startsOn: "2027-02-01" }));
    await assert.rejects(db.insert(s.stockLedgerPeriods).values({ branchId: "bodrum", openingCountMonth: "2026-11", startsOn: "2026-11-01" }));
    assert.deepEqual(
      (await periods("tuzla")).map((p) => [p.openingCountMonth, p.startsOn, p.status]),
      [["2026-11", "2026-12-01", "acik"]],
    );
  });

  test("defteri açılmış şube silinmez (kayıt sayımına girer)", async () => {
    assert.ok((await branchUsageCount(db, "marina")) > 0);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, "marina"));
    assert.equal(n, 1);
  });

  test("sayımdan sonra birimi adet'e çevrilen malzeme 'yeniden sayılmalı'; sayıldığı miktarla yazılır", async () => {
    at();
    // Hammaddeler'de onaylı birim değişikliği (gr → adet): Kasım sayımı KG ile (çarpan 1000) kaldı
    await db.update(s.ingredients).set({ unit: "adet", countUnit: "ADET" }).where(eq(s.ingredients.id, coffee));
    try {
      const view = await reader.loadLedgerView("tuzla");
      const line = view.lines.find((l) => l.ingredientId === coffee)!;
      assert.equal(line.recount, true, "yeniden sayılmalı");
      // Sayıldığı miktarla; çarpan (1000) KG ile LT'yi ayırmaz, birim geçmişi yok: yanlış olabilecek tek ad yerine ikisi
      assert.deepEqual([line.countQty, line.countUnit], [10, "KG/LT"], "sayıldığı miktarla");
      assert.equal(view.lines.find((l) => l.ingredientId === cups)!.recount, false, "bardağın birimi değişmedi");
    } finally {
      await db.update(s.ingredients).set({ unit: "gr", countUnit: "KG" }).where(eq(s.ingredients.id, coffee));
    }
    const back = await reader.loadLedgerView("tuzla");
    assert.equal(back.lines.find((l) => l.ingredientId === coffee)!.recount, false, "birim geri alınınca işaret kalkar");
  });

  test("satış düşüşü (ST1-2): satış günündeki reçete, fire, zayi; okuma anındaki eşleştirme; eski ürün ve bekleyen; şube ayrı; hiçbir yere yazmaz", async () => {
    // 8 Aralık öğlen: Tuzla'nın defteri 1 Aralık'tan açık, Marina'nınki 1 Aralık'ta durduruldu
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-08T12:00:00+03:00") });
    const [cat] = await db.insert(s.categories).values({ name: "Defter kahveleri", sortOrder: 1 }).returning({ id: s.categories.id });
    const [latte] = await db.insert(s.products).values({ categoryId: cat.id, name: "Defter latte", size: "M", price: 120 }).returning({ id: s.products.id });
    await db.insert(s.recipeItems).values([
      { productId: latte.id, ingredientId: coffee, qty: 18, sortOrder: 1 },
      { productId: latte.id, ingredientId: cups, qty: 1, sortOrder: 2 },
    ]);
    // Reçete 5 Aralık'ta 16 g'dan 18 g'a çıktı (tek sürüm): 2 Aralık satışı 16 g, 6 Aralık satışı 18 g düşer
    const snap = (g: number) => ({
      note: null,
      items: [
        { ingredientId: coffee, name: "Espresso çekirdeği", unit: "gr", qty: g, qtyExpr: null, note: null },
        { ingredientId: cups, name: "Karton bardak", unit: "adet", qty: 1, qtyExpr: null, note: null },
      ],
    });
    await db.insert(s.recipeVersions).values({ productId: latte.id, source: "edit", before: snap(16), after: snap(18), summary: "çekirdek 16 → 18 g", changedByName: "Yönetici", createdAt: new Date("2026-12-05T12:00:00+03:00") });
    // Eski ürün ve okuma anında bağlanacak POS adı (satır gün sonunda ürünsüz yazıldı, sonradan eşleştirildi)
    await db.insert(s.posMappings).values([
      { posName: "ESKİ KEK", productId: null, isService: false, legacy: true },
      { posName: "LATTE YENİ AD", productId: latte.id, isService: false },
    ]);
    const z = { zNo: 1, receipts: 1, zTotal: 0, cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    await db.insert(s.posDayReports).values(["2026-12-02", "2026-12-06"].map((date) => ({ date, branchId: "tuzla", z, payments: [], ikram: [], source: "asilpos" as const })));
    const line = (date: string, branchId: string, posName: string, productId: number | null, qty: number) => ({ date, branchId, posName, productId, qty, revenue: qty * 120 });
    await db.insert(s.posDailySales).values([
      line("2026-11-30", "tuzla", "LATTE M", latte.id, 50),
      line("2026-12-02", "tuzla", "LATTE M", latte.id, 10),
      line("2026-12-06", "tuzla", "LATTE M", latte.id, 5),
      line("2026-12-06", "tuzla", "LATTE YENİ AD", null, 2),
      line("2026-12-06", "tuzla", "PUMPKIN", null, 3),
      line("2026-12-06", "tuzla", "Eski kek", null, 4),
      line("2026-12-02", "marina", "LATTE M", latte.id, 100),
    ]);
    await db.insert(s.wasteEntries).values({ date: "2026-12-03", branchId: "tuzla", kind: "zayi", ingredientId: coffee, name: "Espresso çekirdeği", qty: 0.1, unit: "KG", factor: 1000, createdByName: "Ayşe" });

    const before = await figures();
    const ds = JSON.stringify(await dataset.loadDataset({ scope: "tuzla" }));
    const view = await reader.loadLedgerView("tuzla");
    assert.equal(view.through, "2026-12-08");
    const c = view.lines.find((l) => l.ingredientId === coffee)!;
    const b = view.lines.find((l) => l.ingredientId === cups)!;
    // Çekirdek: 2 Ara 10 × 16 g, 6 Ara (5 + 2) × 18 g, %5 fire; 3 Ara 0,1 KG zayi (fire yok). 30 Kasım satışı okunmaz
    const coffeeOut = 10 * 16 * 1.05 + 7 * 18 * 1.05 + 100;
    assert.ok(Math.abs(c.qty - (10_000 - coffeeOut)) < 1e-6, `çekirdek bakiyesi ${c.qty}`);
    assert.ok(Math.abs(c.outCountQty - coffeeOut / 1000) < 1e-9, "düşen KG");
    assert.equal(c.openingCountQty, 10);
    assert.ok(Math.abs(b.qty - (24 - 17 * 1.05)) < 1e-9, `bardak bakiyesi ${b.qty}`);
    assert.deepEqual(
      c.moves.filter((m) => m.kind !== "baslangic").map((m) => [m.date, m.kind]),
      [
        ["2026-12-02", "satis"],
        ["2026-12-02", "fire"],
        ["2026-12-03", "zayi"],
        ["2026-12-06", "satis"],
        ["2026-12-06", "fire"],
      ],
    );
    // FIFO: çıkış en eski katmandan (faturası bulunamayan 4 KG, ay sonu fiyatı 0,4 ₺/gr)
    const first = c.moves.find((m) => m.kind === "satis")!;
    assert.ok(Math.abs(first.value - -160 * 0.4) < 1e-6, `ilk satış (160 g, fire ayrı) ay sonu fiyatlı katmandan: ${first.value}`);
    assert.ok(Math.abs(c.layers[0].qty - (4000 - coffeeOut)) < 1e-6 && c.layers[0].estimated, "en eski katman eridi, faturalılar duruyor");
    assert.deepEqual(
      view.outflows!.pending.map((p) => [p.kind, p.name, p.qty]),
      [["eslesmedi", "PUMPKIN", 3]],
      "bağlanmamış satış bekler; eski ürün beklemez",
    );
    assert.deepEqual(view.outflows!.skipped, { service: 0, legacy: 4 });
    assert.deepEqual(view.outflows!.rules, { once: 2, sonra: 1, acilis: 0, ileri: 0, bugun: 0 }, "2 Ara sonraki sürümün before'u, 6 Ara önceki sürümün after'ı");
    assert.deepEqual(view.outflows!.missingDays, ["2026-12-01", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-07"]);
    assert.equal(view.outflows!.online, null, "site anahtarı yok: online düşülmez");
    assert.deepEqual(view.untracked, []);

    // Marina: Tuzla'nın satışı girmez; durdurulan dönem durdurulduğu günde biter (2 Aralık satışı düşmez)
    const m = await reader.loadLedgerView("marina");
    assert.equal(m.through, "2026-12-01");
    assert.equal(m.lines.find((l) => l.ingredientId === coffee)!.countQty, 3, "Marina'nın çekirdeği düşmedi");

    // Okumak hiçbir yere yazmaz; Gelir-gider'in verisi aynı
    assert.deepEqual(await figures(), before, "rakam üreten tablolar aynı");
    assert.equal(JSON.stringify(await dataset.loadDataset({ scope: "tuzla" })), ds, "Tuzla'nın veri kümesi aynı");
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.stockLedgerMoves);
    assert.equal(n, 0, "açık dönemin hareketleri saklanmaz (K2)");
  });
});
