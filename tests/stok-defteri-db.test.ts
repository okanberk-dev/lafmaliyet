// Sürekli stok defteri: başlangıç gerçek Postgres'te (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md §6, §16).
// Başlat yalnız şubenin en son tam sayımından (daha eski ay, açık dönem varken ikinci başlatma, geri alma ve AsilPOS'a
// geçmemiş şube reddedilir); açılış değeri şubenin Stok sayımı tutarıdır, Tuzla ve Marina ayrı (her şubenin FIFO havuzu
// kendi ve işletme genelinin faturaları; kişinin Stok değeri görünümü firma geneli olsa da); başlat ve durdur rakam
// üreten tabloların hiçbirine yazmaz ve loadModel'in verisi aynı kalır; öncesine yazma veritabanının tetiğiyle de kapalı;
// sayımdan sonra birimi başka aileye çevrilen malzeme "yeniden sayılmalı".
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
   * Beklenen tutarlar. Tuzla, şube kipi: kahve 10 KG = 6 KG Tuzla faturası (1800) + 3 KG işletme geneli (1050) + 1 KG ay
   * sonu fiyatı (400) = 3250, bardak 24 × 5 = 120. Firma kipinde Marina'nın 12 Kasım faturası da havuzda: 2 KG Marina
   * (1000) + 6 KG Tuzla (1800) + 2 KG işletme geneli (700) = 3500. Marina, şube kipi: 3 KG = 2 KG Marina (1000) + 1 KG
   * işletme geneli (350), bardak 50, listede olmayan 170; firma kipinde 2 KG Marina + 1 KG Tuzla (300)
   */
  const TUZLA = 1800 + 1050 + 400 + 24 * 5;
  const TUZLA_FIRM = 1000 + 1800 + 700 + 24 * 5;
  const MARINA = 1000 + 350 + 10 * 5 + 2 * 85;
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
    // En eskiden yeniye: faturası bulunamayan kalan (ay sonu fiyatı), işletme geneli, şubenin faturası
    assert.deepEqual(coffeeLayers(tuzla), [
      [1000, null, true],
      [3000, `fatura:${inv.shared}`, false],
      [6000, `fatura:${inv.tuzla}`, false],
    ]);
    assert.deepEqual(coffeeLayers(marina), [
      [1000, `fatura:${inv.shared}`, false],
      [2000, `fatura:${inv.marina}`, false],
    ]);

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

  test("sayımdan sonra birimi adet'e çevrilen malzeme 'yeniden sayılmalı'; sayıldığı birimle yazılır", async () => {
    at();
    // Hammaddeler'de onaylı birim değişikliği (gr → adet): Kasım sayımı KG ile (çarpan 1000) kaldı
    await db.update(s.ingredients).set({ unit: "adet", countUnit: "ADET" }).where(eq(s.ingredients.id, coffee));
    try {
      const view = await reader.loadLedgerView("tuzla");
      const line = view.lines.find((l) => l.ingredientId === coffee)!;
      assert.equal(line.recount, true, "yeniden sayılmalı");
      assert.deepEqual([line.countQty, line.countUnit], [10, "KG"], "sayıldığı birimle");
      assert.equal(view.lines.find((l) => l.ingredientId === cups)!.recount, false, "bardağın birimi değişmedi");
    } finally {
      await db.update(s.ingredients).set({ unit: "gr", countUnit: "KG" }).where(eq(s.ingredients.id, coffee));
    }
    const back = await reader.loadLedgerView("tuzla");
    assert.equal(back.lines.find((l) => l.ingredientId === coffee)!.recount, false, "birim geri alınınca işaret kalkar");
  });
});
