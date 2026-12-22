// Sürekli stok paketi 1 (ST1-5a; docs/STOK-DEFTERI.md) gerçek Postgres'te:
//  - eksik sayımda başlatma iletisi kalem sayısını söyler; "Kalan kalemleri 0 say" yalnız yönetici, yalnız boş satırlara yazar ve
//    geri alınabilir (sonradan düzeltilene dokunmaz; sürekli stok o aydan açılınca geri alınmaz);
//  - reçetesi olmayan sayılan malzeme listesi, ortalama birim maliyet ve son giriş fiyatı Eldeki stok'ta;
//  - "Faturayla stok girişi" ayarı: açıkken bugünkü sonuç aynı (bit düzeyinde), kapalıyken kalem girmez ve Bekleyenler'de
//    "Stoğa ekle bekliyor" durur, kabul edince girer, ayar tarihi öncesi girişler kalır, tarihli, personel yazamaz, faturası
//    olmayan şubede kart/ayar yok;
//  - geçmiş dönem raporu tohum verisinde iki sayım arasında beklenen / sayılan / fark; okumak hiçbir tabloya yazmaz,
//    Gelir-gider aynı.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/stok-defteri-paket-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { and, eq, gt, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_paket_${process.pid}`;
/** 8 Aralık 2026 öğlen (İstanbul): Tuzla'nın defteri 1 Aralık'tan açık */
const NOW = "2026-12-08T12:00:00+03:00";

/** Rakam üreten ve Paraşüt'ün tabloları: okumak bunlara hiçbir şey yazmaz */
const FIGURE_TABLES = [
  "stock_counts",
  "stock_extras",
  "invoices",
  "parasut_bill_lines",
  "parasut_product_links",
  "integration_state",
  "pos_daily_sales",
  "sales_lines",
  "waste_entries",
  "setting_versions",
  "pnl_entries",
  "months",
  "settings",
  "branch_settings",
  "stock_invoice_accepts",
  "stock_count_zero_fills",
  "stock_ledger_periods",
  "stock_ledger_moves",
] as const;

describe("sürekli stok paketi 1", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let actions: typeof import("../src/server/actions/stok-defteri");
  let settingActions: typeof import("../src/server/actions/branch-settings");
  let reader: typeof import("../src/server/data/stok-defteri");
  let periodReader: typeof import("../src/server/data/stok-defteri-donem");
  let dataset: typeof import("../src/server/data/dataset");
  let coffee = 0;
  let cups = 0;
  let milk = 0;
  let latte = 0;
  let baseInvoiceId = 0;
  let role: "admin" | "staff" = "admin";

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    // Tuzla'nın Paraşüt hesabı ayarlı (ortamdan: yalnız varsayılan hesap okur); Marina'nın faturası yok
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "stok-defteri-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      PARASUT_CLIENT_ID: "test-istemci",
      PARASUT_CLIENT_SECRET: "test-gizli",
      PARASUT_COMPANY_ID: "123",
    });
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
    const me = async () => ({ ...a, role });
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: me,
      ...dalCapabilities(me),
      requireAdmin: async () => {
        if (role !== "admin") throw new Error("yalnız yönetici");
        return me();
      },
    });

    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();

    // Sayım listesi: kahve (gr, KG), bardak (adet), süt (ml, LT)
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    const ing = async (v: typeof s.ingredients.$inferInsert) => (await db.insert(s.ingredients).values(v).returning({ id: s.ingredients.id }))[0].id;
    coffee = await ing({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 });
    cups = await ing({ name: "Karton bardak", category: "Ambalaj", unit: "adet", packagePrice: 120, packageSize: 24, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 2 });
    milk = await ing({ name: "Süt", category: "Süt", unit: "ml", packagePrice: 40, packageSize: 1000, priceSource: "manual", countUnit: "LT", countGroup: "SÜT", sortOrder: 3 });
    const count = (month: string, branchId: string, ingredientId: number, qty: number, factor: number) => ({ month, branchId, ingredientId, qty, factor, countedBy: "Ayşe" });
    await db.insert(s.months).values([
      { month: "2026-10", branchId: "tuzla" },
      { month: "2026-11", branchId: "tuzla" },
    ]);
    await db.insert(s.stockCounts).values([
      // Tuzla: Ekim tam (3 / 3), Kasım yarım (kahve ve bardak sayıldı, süt boş: 2 / 3)
      count("2026-10", "tuzla", coffee, 8, 1000),
      count("2026-10", "tuzla", cups, 30, 1),
      count("2026-10", "tuzla", milk, 20, 1000),
      count("2026-11", "tuzla", coffee, 10, 1000),
      count("2026-11", "tuzla", cups, 24, 1),
    ]);
    // Paraşüt bağlantıları (kahve 1 KG = 1000 gr, bardak 1 koli = 24 adet)
    await db.insert(s.parasutProductLinks).values([
      { productKey: "paket:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 },
      { productKey: "paket:bardak", productName: "Karton bardak koli", ingredientId: cups, factor: 24 },
    ]);
    // Kasım'da Tuzla'ya gelen kahve: 10 Kasım 6 KG @300 (Ekim→Kasım raporunun faturayla girişi)
    const [novInv] = await db
      .insert(s.invoices)
      .values({ date: "2026-11-10", supplier: "Kavurucu", category: "Hammadde & İçecek", amount: 1800, payable: 1980, vat: 180, source: "parasut", origin: "parasut", branchId: "tuzla", createdAt: new Date("2026-11-10T12:00:00+03:00") })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: novInv.id, externalId: `nov-${novInv.id}`, productKey: "paket:kahve", productName: "Espresso çekirdeği 1 KG", quantity: 6, unitPrice: 300, netTotal: 1800 });
    const [{ top }] = await db.select({ top: sql<number>`coalesce(max(${s.invoices.id}), 0)::int` }).from(s.invoices);
    baseInvoiceId = top;

    // Satış: Kasım'da 500 latte (18 gr kahve + 1 bardak), eski kasa ay listesi (sales_lines); reçetesi olmayan malzeme süt değil, ek: bardak reçetede
    const [cat] = await db.insert(s.categories).values({ name: "Paket kahveleri", sortOrder: 1 }).returning({ id: s.categories.id });
    const [p] = await db.insert(s.products).values({ categoryId: cat.id, name: "Paket latte", size: "M", price: 120 }).returning({ id: s.products.id });
    latte = p.id;
    await db.insert(s.recipeItems).values([
      { productId: latte, ingredientId: coffee, qty: 18 },
      { productId: latte, ingredientId: cups, qty: 1 },
    ]);
    await db.insert(s.salesLines).values({ month: "2026-11", branchId: "tuzla", posName: "LATTE M", qty: 500, revenue: 60_000, productId: latte });
    await db.insert(s.wasteEntries).values({ date: "2026-11-15", branchId: "tuzla", kind: "zayi", ingredientId: coffee, name: "Espresso çekirdeği", qty: 0.2, unit: "KG", factor: 1000, createdByName: "Ayşe" });

    actions = await import("../src/server/actions/stok-defteri");
    settingActions = await import("../src/server/actions/branch-settings");
    reader = await import("../src/server/data/stok-defteri");
    periodReader = await import("../src/server/data/stok-defteri-donem");
    dataset = await import("../src/server/data/dataset");
  });

  after(async () => {
    mock.timers.reset();
    delete process.env.PARASUT_CLIENT_ID;
    delete process.env.PARASUT_CLIENT_SECRET;
    delete process.env.PARASUT_COMPANY_ID;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const at = (now = NOW) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  };
  at();
  afterEach(async () => {
    at();
    role = "admin";
  });

  const view = (branchId: string) => reader.loadLedgerView(branchId);
  const line = (v: Awaited<ReturnType<typeof view>>, id: number) => v.lines.find((l) => l.ingredientId === id)!;

  async function invoice(o: { date: string; kg: number; net: number; supplier?: string; arrived?: string }) {
    const [row] = await db
      .insert(s.invoices)
      .values({ date: o.date, supplier: o.supplier ?? "Kavurucu", category: "Hammadde & İçecek", amount: o.net, payable: o.net * 1.1, vat: o.net * 0.1, source: "parasut", origin: "parasut", branchId: "tuzla", createdAt: new Date(`${o.arrived ?? o.date}T12:00:00+03:00`) })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `p-${row.id}`, productKey: "paket:kahve", productName: "Espresso çekirdeği 1 KG", quantity: o.kg, unitPrice: o.net / o.kg, netTotal: o.net });
    return row.id;
  }

  // ------------------------------------------------------------ (3) Eksik sayım, "Kalan kalemleri 0 say", geri al

  test("eksik sayım: ileti kalem sayısını söyler, kalan kalemler listelenir; başlatma bu iletiyle reddedilir", async () => {
    const v = await view("tuzla");
    assert.equal(v.start.month, "2026-10", "en son tam sayım Ekim");
    assert.deepEqual(v.start.incomplete && [v.start.incomplete.month, v.start.incomplete.counted, v.start.incomplete.total, v.start.incomplete.missing, v.start.incomplete.names], ["2026-11", 2, 3, 1, ["Süt"]]);
    assert.match(v.start.issue!, /Kasım 2026 sayımı 2 \/ 3 kalem; kalanlar boş/);
    assert.doesNotMatch(v.start.issue!, /gün gün/, "yanıltıcı 'gün gün gelmiyor' iletisi artık yok");
    const r = await actions.startStockLedger({ branchId: "tuzla", month: "2026-10" });
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.error : "", /2 \/ 3 kalem; kalanlar boş/);
    assert.equal(v.start.zeroFill, null);
  });

  test("bu ayın (Aralık) yarım sayımı eksik sayım sayılmaz ve toplu 0 yazılmaz; ileti geçmiş ayın eksiğini söylemeye devam eder", async () => {
    await db.insert(s.months).values({ month: "2026-12", branchId: "tuzla" }).onConflictDoNothing();
    await db.insert(s.stockCounts).values({ month: "2026-12", branchId: "tuzla", ingredientId: coffee, qty: 1, factor: 1000, countedBy: "test", updatedAt: new Date() });
    const v = await view("tuzla");
    assert.equal(v.start.incomplete?.month, "2026-11", "eksik sayım geçmiş ay: Kasım");
    const r = await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2026-12" });
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.error : "", /Bu ayın sayımı ay sonunda yapılır/);
    assert.equal((await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-12"), eq(s.stockCounts.branchId, "tuzla")))).length, 1, "Aralık'a hiçbir satır yazılmadı");
    assert.equal((await db.select().from(s.stockCountZeroFills)).length, 0, "iz kaydı da yok");
    await db.delete(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-12"), eq(s.stockCounts.branchId, "tuzla")));
  });

  test("'Kalan kalemleri 0 say': yalnız yönetici; yalnız boş satırlara 0 yazar; sonrası başlatılabilir; işlem geçmişine yazılır", async () => {
    role = "staff";
    const denied = await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2026-11" });
    assert.equal(denied.ok, false, "personel yapamaz");
    assert.equal((await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.ingredientId, milk)))).length, 0);
    role = "admin";
    // Sayılmış satırlara dokunulmaz: kahve 10 KG kalır
    const r = await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2026-11" });
    assert.equal(r.ok, true, !r.ok ? r.error : "");
    const rows = await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.branchId, "tuzla")));
    assert.deepEqual(rows.map((x) => [x.ingredientId, x.qty, x.factor]).sort((x, y) => Number(x[0]) - Number(y[0])), [[coffee, 10, 1000], [cups, 24, 1], [milk, 0, 1000]]);
    const v = await view("tuzla");
    assert.equal(v.start.month, "2026-11", "Kasım artık tam");
    assert.equal(v.start.issue, null, "başlatılabilir");
    assert.equal(v.start.incomplete, null);
    assert.deepEqual(v.start.zeroFill && [v.start.zeroFill.month, v.start.zeroFill.count], ["2026-11", 1], "geri alınabilir kayıt görünür");
    const [log] = await db.select().from(s.activityLog).where(sql`${s.activityLog.detail} like '%0 sayıldı%'`);
    assert.match(log.detail ?? "", /Kasım 2026: kalan 1 kalem 0 sayıldı/);
    assert.equal(log.branchId, "tuzla");
    // İkinci çağrı: boş kalem kalmadı
    const again = await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2026-11" });
    assert.equal(again.ok, false);
    assert.match(!again.ok ? again.error : "", /zaten tam/);
  });

  test("geri al: sıfırlanan boşa döner; sonradan düzeltilen satıra dokunulmaz; kayıt silinmez (undone_at); personel yapamaz", async () => {
    const v = await view("tuzla");
    const fillId = v.start.zeroFill!.id;
    role = "staff";
    assert.equal((await actions.undoZeroFill({ branchId: "tuzla", fillId })).ok, false);
    role = "admin";
    // Sayfada başkası süt sayımını 3 LT'ye düzeltti: geri alma ona dokunmaz
    await db.update(s.stockCounts).set({ qty: 3, updatedAt: new Date() }).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.ingredientId, milk)));
    const kept = await actions.undoZeroFill({ branchId: "tuzla", fillId });
    assert.equal(kept.ok, true, !kept.ok ? kept.error : "");
    assert.deepEqual(kept.ok && [kept.data.removed, kept.data.kept], [0, 1], "sonradan düzeltilen satır kaldı");
    assert.equal((await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.ingredientId, milk))))[0].qty, 3);
    const [rec] = await db.select().from(s.stockCountZeroFills).where(eq(s.stockCountZeroFills.id, fillId));
    assert.ok(rec.undoneAt, "kayıt silinmedi, geri alındı işaretli");
    assert.equal((await actions.undoZeroFill({ branchId: "tuzla", fillId })).ok, false, "ikinci geri alma yok");

    // Temiz akış: süt satırını sil, yeniden sıfırla, geri al → boşa döner, ileti yeniden kalem sayısını söyler
    await db.delete(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.ingredientId, milk)));
    const z = await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2026-11" });
    assert.equal(z.ok, true);
    const undo = await actions.undoZeroFill({ branchId: "tuzla", fillId: z.ok ? z.data.id : 0 });
    assert.deepEqual(undo.ok && [undo.data.removed, undo.data.kept], [1, 0]);
    assert.equal((await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.ingredientId, milk)))).length, 0, "boşa döndü");
    const v2 = await view("tuzla");
    assert.match(v2.start.issue!, /2 \/ 3 kalem; kalanlar boş/);
    assert.equal(v2.start.zeroFill, null, "geri alınmış kayıt görünmez");
  });

  test("hiç sayılmamış ay sıfırlanmaz; sürekli stok o aydan açıldıysa geri alınamaz ve yeniden sıfırlanamaz", async () => {
    // Bu ay (Aralık; bugün 8 Aralık): sayım ay sonunda yapılır, boş da yarım da 0'a bağlanmaz
    const empty = await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2026-12" });
    assert.equal(empty.ok, false);
    assert.match(!empty.ok ? empty.error : "", /ay sonunda yapılır/);
    assert.equal((await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2027-03" })).ok, false, "ileri tarihli ay");
    const z = await actions.zeroRemainingCounts({ branchId: "tuzla", month: "2026-11" });
    assert.equal(z.ok, true);
    const start = await actions.startStockLedger({ branchId: "tuzla", month: "2026-11" });
    assert.equal(start.ok, true, !start.ok ? start.error : "");
    const undo = await actions.undoZeroFill({ branchId: "tuzla", fillId: z.ok ? z.data.id : 0 });
    assert.equal(undo.ok, false);
    assert.match(!undo.ok ? undo.error : "", /Sürekli stok bu sayımdan açıldı/);
    assert.equal((await view("tuzla")).start.zeroFill, null, "açılan dönemin kaydı artık geri alınabilir sunulmaz");
    assert.equal((await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.ingredientId, milk)))).length, 1);
  });

  // ------------------------------------------------------------ (1) ortalama maliyet, (3) reçetesiz malzeme

  test("Eldeki stok: ortalama birim maliyet eldeki partilerin miktar ağırlıklı ortalaması, son giriş fiyatı en son fatura; çıkış FIFO", async () => {
    const a = await invoice({ date: "2026-12-02", kg: 4, net: 2000 }); // 0,50 ₺/gr
    await invoice({ date: "2026-12-04", kg: 2, net: 1200 }); // 0,60 ₺/gr
    const c = line(await view("tuzla"), coffee);
    const layerValue = c.layers.reduce((x, l) => x + l.qty * l.unitCost, 0);
    const layerQty = c.layers.reduce((x, l) => x + l.qty, 0);
    assert.ok(Math.abs(c.avgUnitCost! - layerValue / layerQty) < 1e-12, "ortalama = Σ miktar × maliyet / Σ miktar");
    assert.ok(Math.abs(c.value - layerValue) < 1e-9, "değer FIFO katmanlarının değeri");
    assert.deepEqual(c.lastEntry && [c.lastEntry.date, c.lastEntry.kind, c.lastEntry.unitCost], ["2026-12-04", "fatura", 0.6], "son giriş fiyatı");
    assert.ok(c.layers.some((l) => l.ref === `fatura:${a}`), "faturanın partisi kuyrukta (çıkış en eskiden: satış ona gelmeden Kasım partisinden düşer)");
    // Satış (bugünkü AsilPOS günü yok) olmadığı için çıkış yok; ortalama gösterimi çıkış sırasını değiştirmez: ilk katman hâlâ en eski
    assert.equal(c.layers[0].date, "2026-12-01", "ilk katman başlangıç sayımının (en eski)");
  });

  test("reçetesi olmayan sayılan malzemeler: sayılan ve hiçbir reçetede geçmeyen; sıfır sayılan ve reçeteli listede yok", async () => {
    const v = await view("tuzla");
    // Reçete: kahve ve bardak latte'de; süt 0 sayıldı (listede olurdu ama 0)
    assert.deepEqual(v.recipeless.map((l) => l.name), ["Süt"].filter(() => false), "reçeteli ve sıfır sayılan malzeme uyarı değil");
    // Bardağı reçeteden çıkar: sayılmış 24 adet, hiçbir reçetede yok → uyarı
    await db.delete(s.recipeItems).where(eq(s.recipeItems.ingredientId, cups));
    const v2 = await view("tuzla");
    assert.deepEqual(v2.recipeless.map((l) => [l.name, l.countQty, l.countUnit]), [["Karton bardak", 24, "ADET"]]);
    await db.insert(s.recipeItems).values({ productId: latte, ingredientId: cups, qty: 1 });
    assert.deepEqual((await view("tuzla")).recipeless, [], "reçeteye girince uyarı kalkar");
  });

  // ------------------------------------------------------------ (4)(5) Faturayla stok girişi ayarı

  test("açıkken (ayarsız, açıkça açık ve ileri tarihli kapatma öncesi) sonuç bit düzeyinde aynı", async () => {
    await db.delete(s.invoices).where(gt(s.invoices.id, baseInvoiceId));
    await invoice({ date: "2026-12-02", kg: 4, net: 2000 });
    await invoice({ date: "2026-12-04", kg: 2, net: 1200 });
    const plain = JSON.stringify((await view("tuzla")).lines);
    const flow0 = (await view("tuzla")).invoiceFlow;
    assert.equal(flow0.linked, true, "Tuzla'nın faturası var, Paraşüt ayarlı");
    assert.equal(flow0.state.on, true);
    // Açıkça "açık" yaz (bir değişiklik satırı): hiç kapanmadığı için aynı satırlar
    await db.insert(s.branchSettings).values({ branchId: "tuzla", grp: "stok.defter", value: { invoiceToStock: [{ from: "2026-12-01", on: true }] }, updatedBy: "test" });
    assert.equal(JSON.stringify((await view("tuzla")).lines), plain, "açıkça açık: bit düzeyinde aynı");
    // İleri tarihli kapatma (bugünden sonra): bugüne kadarki girişler aynı
    await db.update(s.branchSettings).set({ value: { invoiceToStock: [{ from: "2026-12-20", on: false }] } }).where(and(eq(s.branchSettings.branchId, "tuzla"), eq(s.branchSettings.grp, "stok.defter")));
    assert.equal(JSON.stringify((await view("tuzla")).lines), plain, "ileri tarihli kapatma bugünü etkilemez");
    await db.delete(s.branchSettings).where(and(eq(s.branchSettings.branchId, "tuzla"), eq(s.branchSettings.grp, "stok.defter")));
  });

  test("kapalıyken kalem girmez ve 'Stoğa ekle bekliyor' durur; kabul edince girer; ayar tarihi öncesi girişler kalır; tarihli", async () => {
    await db.delete(s.invoices).where(gt(s.invoices.id, baseInvoiceId));
    const before = await invoice({ date: "2026-12-03", kg: 4, net: 2000, supplier: "Önce AŞ" });
    // Ayarı 5 Aralık'ta kapat (bugün = 5 Aralık)
    at("2026-12-05T10:00:00+03:00");
    role = "staff";
    assert.equal((await settingActions.saveInvoiceToStock({ branchId: "tuzla", on: false })).ok, false, "personel ayarı değiştiremez");
    role = "admin";
    assert.equal((await settingActions.saveInvoiceToStock({ branchId: "tuzla", on: false, from: "2026-12-04" })).ok, false, "geçmiş gün seçilemez");
    const off = await settingActions.saveInvoiceToStock({ branchId: "tuzla", on: false });
    assert.equal(off.ok, true, !off.ok ? off.error : "");
    assert.equal((await settingActions.saveInvoiceToStock({ branchId: "tuzla", on: false })).ok, false, "zaten kapalı");
    const [row] = await db.select().from(s.branchSettings).where(and(eq(s.branchSettings.branchId, "tuzla"), eq(s.branchSettings.grp, "stok.defter")));
    assert.deepEqual(row.value, { invoiceToStock: [{ from: "2026-12-05", on: false }], kip: null }, "stok kipi (ST1-4c) seçilmemiş kalır");
    const [log] = await db.select().from(s.activityLog).where(sql`${s.activityLog.action} = 'Şube ayarı' and ${s.activityLog.detail} like '%Faturayla stok girişi%'`);
    assert.match(log.detail ?? "", /Faturayla stok girişi: kapalı \(5\sAralık.tan\sitibaren\)/);
    assert.equal(log.branchId, "tuzla");
    at();

    const b = await invoice({ date: "2026-12-06", kg: 3, net: 1800, supplier: "Sonra AŞ" });
    const c = await invoice({ date: "2026-12-07", kg: 2, net: 1400, supplier: "Sonra2 AŞ" });
    const v = await view("tuzla");
    const k = line(v, coffee);
    assert.equal(k.inCountQty, 4, "yalnız ayar tarihinden önceki fatura (3 Aralık) girdi: geçmiş zıplamadı");
    assert.equal(k.moves.some((m) => m.ref === `fatura:${b}` || m.ref === `fatura:${c}`), false, "kapalıyken 6 ve 7 Aralık faturaları girmedi");
    assert.equal(k.moves.some((m) => m.ref === `fatura:${before}`), true);
    const waiting = v.pending.filter((e) => e.kind === "kabul");
    assert.deepEqual(waiting.map((e) => e.key), [String(b), String(c)], "Bekleyen girişler'de 'Stoğa ekle bekliyor'");
    assert.match(waiting[0].title, /Sonra AŞ/);
    assert.equal(v.invoiceFlow.waiting, 2);
    assert.deepEqual(v.invoiceFlow.state, { on: false, since: "2026-12-05", next: null });

    // Satır satır kabul: b girer, c bekler; kabul kaydı yazıldı
    role = "staff";
    assert.equal((await actions.acceptInvoicesToStock({ branchId: "tuzla", invoiceIds: [b] })).ok, false, "personel kabul edemez");
    role = "admin";
    const one = await actions.acceptInvoicesToStock({ branchId: "tuzla", invoiceIds: [b] });
    assert.deepEqual(one.ok && one.data, { added: 1 });
    const [acc] = await db.select().from(s.stockInvoiceAccepts);
    assert.deepEqual([acc.invoiceId, acc.branchId, acc.acceptedOn, acc.acceptedBy], [b, "tuzla", "2026-12-08", "Yönetici"]);
    const v2 = await view("tuzla");
    const k2 = line(v2, coffee);
    assert.equal(k2.inCountQty, 7, "kabul edilen fatura girdi (4 + 3 KG)");
    assert.deepEqual(k2.moves.find((m) => m.ref === `fatura:${b}`) && [k2.moves.find((m) => m.ref === `fatura:${b}`)!.date, k2.moves.find((m) => m.ref === `fatura:${b}`)!.qty], ["2026-12-08", 3000], "kabul gününden girer (geçmiş zıplamaz)");
    assert.deepEqual(v2.pending.filter((e) => e.kind === "kabul").map((e) => e.key), [String(c)]);
    // Toplu kabul: kalan hepsi; sonra bekleyen yok → ret
    const all = await actions.acceptInvoicesToStock({ branchId: "tuzla", invoiceIds: null });
    assert.deepEqual(all.ok && all.data, { added: 1 });
    assert.equal((await actions.acceptInvoicesToStock({ branchId: "tuzla", invoiceIds: null })).ok, false, "bekleyen kalmadı");
    assert.equal(line(await view("tuzla"), coffee).inCountQty, 9);
    const logs = await db.select().from(s.activityLog).where(sql`${s.activityLog.action} = 'Faturalar stoğa eklendi'`);
    assert.equal(logs.length, 2);
    assert.equal(logs[0].branchId, "tuzla");

    // Yeniden aç (bugünden itibaren, 8 Aralık): bugünkü fatura kendiliğinden girer, kabul edilmiş olanlar çift girmez
    const d = await invoice({ date: "2026-12-08", kg: 1, net: 700, supplier: "Bugün AŞ" });
    assert.equal(line(await view("tuzla"), coffee).moves.some((m) => m.ref === `fatura:${d}`), false, "kapalı: 8 Aralık faturası da bekler");
    const on = await settingActions.saveInvoiceToStock({ branchId: "tuzla", on: true });
    assert.equal(on.ok, true, !on.ok ? on.error : "");
    const v3 = await view("tuzla");
    assert.equal(line(v3, coffee).moves.filter((m) => m.kind === "fatura").length >= 4, true);
    assert.equal(line(v3, coffee).moves.some((m) => m.ref === `fatura:${d}`), true, "açılınca 8 Aralık faturası kendiliğinden girdi");
    assert.equal(v3.pending.filter((e) => e.kind === "kabul").length, 0);
    assert.equal(line(v3, coffee).inCountQty, 10, "4 + 3 + 2 + 1: hiçbir fatura iki kez girmedi");
    assert.deepEqual(v3.invoiceFlow.state, { on: true, since: "2026-12-08", next: null });
    await db.delete(s.stockInvoiceAccepts);
    await db.delete(s.branchSettings).where(and(eq(s.branchSettings.branchId, "tuzla"), eq(s.branchSettings.grp, "stok.defter")));
  });

  test("ayar faturanın panele düştüğü güne bakar: kapalıyken gelen eski tarihli fatura bekler, açıkken gelen sonradan kapansa da girmiş kalır", async () => {
    await db.delete(s.invoices).where(gt(s.invoices.id, baseInvoiceId));
    // 5 Aralık'tan itibaren kapalı; bugün 8 Aralık
    await db.insert(s.branchSettings).values({ branchId: "tuzla", grp: "stok.defter", value: { invoiceToStock: [{ from: "2026-12-05", on: false }] }, updatedBy: "test" });
    const early = await invoice({ date: "2026-12-06", kg: 5, net: 2500, supplier: "Erken AŞ", arrived: "2026-12-04" });
    const late = await invoice({ date: "2026-12-03", kg: 7, net: 3500, supplier: "Geç AŞ", arrived: "2026-12-07" });
    const v = await view("tuzla");
    const k = line(v, coffee);
    assert.equal(k.moves.some((m) => m.ref === `fatura:${early}`), true, "4 Aralık'ta (ayar açıkken) gelen fatura 6 Aralık günüyle girdi");
    assert.equal(k.moves.some((m) => m.ref === `fatura:${late}`), false, "7 Aralık'ta (kapalıyken) gelen 3 Aralık tarihli fatura girmedi");
    assert.deepEqual(v.pending.filter((e) => e.kind === "kabul").map((e) => e.key), [String(late)], "Bekleyenler'de 'Stoğa ekle bekliyor'");
    // Kabul edince girer (kabul gününden: kapalıyken gelen faturanın kendi günü ayar öncesi olsa da geçmiş değişmez)
    const acc = await actions.acceptInvoicesToStock({ branchId: "tuzla", invoiceIds: [late] });
    assert.equal(acc.ok, true, !acc.ok ? acc.error : "");
    const k2 = line(await view("tuzla"), coffee);
    assert.deepEqual(k2.moves.find((m) => m.ref === `fatura:${late}`) && [k2.moves.find((m) => m.ref === `fatura:${late}`)!.date, k2.moves.find((m) => m.ref === `fatura:${late}`)!.qty], ["2026-12-08", 7000], "kabul gününden girer, 3 Aralık bakiyesi zıplamaz");
    await db.delete(s.stockInvoiceAccepts);
    await db.delete(s.branchSettings).where(and(eq(s.branchSettings.branchId, "tuzla"), eq(s.branchSettings.grp, "stok.defter")));
  });

  test("ayar yalnız faturası olan şubede: Marina'da (ortak hesabı kullanan, şubeye fatura seçilmemiş) kart yok ve ayar yazılamaz; Faturaları şimdi çek de", async () => {
    const m = await view("marina");
    assert.equal(m.invoiceFlow.linked, false, "faturasız şube: kart ve düğme görünmez");
    assert.deepEqual(m.pending.filter((e) => e.kind === "kabul"), [], "Bekleyenler boş");
    const set = await settingActions.saveInvoiceToStock({ branchId: "marina", on: false });
    assert.equal(set.ok, false);
    assert.match(!set.ok ? set.error : "", /fatura bağlantısı yok/);
    const pull = await actions.pullInvoicesNow({ branchId: "marina" });
    assert.equal(pull.ok, false);
    assert.match(!pull.ok ? pull.error : "", /fatura bağlantısı yok/);
    // Paraşüt ayarı hiç yoksa (sitesiz ve faturasız işletme) Tuzla'da da kapalı
    const keep = { ...process.env };
    delete process.env.PARASUT_CLIENT_ID;
    assert.equal((await view("tuzla")).invoiceFlow.linked, false, "hesap ayarsız: kart görünmez");
    Object.assign(process.env, { PARASUT_CLIENT_ID: keep.PARASUT_CLIENT_ID });
  });

  test("Faturaları şimdi çek: yalnız yönetici; hız sınırı (iki elle çekim arası en az 2 dakika)", async () => {
    role = "staff";
    assert.equal((await actions.pullInvoicesNow({ branchId: "tuzla" })).ok, false);
    role = "admin";
    // Az önce başlamış bir elle çekim varsa bekletir (Paraşüt'e gitmeden)
    await db.insert(s.parasutSyncRuns).values({ trigger: "manual", status: "ok", startedAt: new Date(Date.now() - 30_000), finishedAt: new Date(Date.now() - 20_000), account: "tuzla" });
    const r = await actions.pullInvoicesNow({ branchId: "tuzla" });
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.error : "", /az önce çekildi; 90 saniye sonra/);
    await db.delete(s.parasutSyncRuns);
  });

  // ------------------------------------------------------------ (6) Geçmiş dönem raporu

  test("geçmiş dönem raporu: Ekim → Kasım; açılış + faturayla giren − satış × reçete (fire) − zayi = beklenen; sayılan; fark (miktar ve TL)", async () => {
    // Ekim (3 / 3) ve Kasım (önceki testlerde 0 sayılan süt 15 LT'ye düzeltildi): iki tam sayım
    await db
      .insert(s.stockCounts)
      .values({ month: "2026-11", branchId: "tuzla", ingredientId: milk, qty: 15, factor: 1000, countedBy: "Ayşe" })
      .onConflictDoUpdate({ target: [s.stockCounts.month, s.stockCounts.branchId, s.stockCounts.ingredientId], set: { qty: 15 } });
    const model = await reader.branchStockModel("tuzla");
    const fire = model.settingsAt("2026-11").fire;
    const view = await periodReader.loadPeriodReport("tuzla");
    assert.deepEqual(view.pairs, [{ from: "2026-10", to: "2026-11" }]);
    assert.deepEqual([view.startsOn, view.endsOn], ["2026-11-01", "2026-11-30"]);
    const r = view.report!;
    const k = r.lines.find((l) => l.ingredientId === coffee)!;
    // Kahve: açılış 8 KG; faturayla 6 KG (10 Kas); satış 500 × 18 gr = 9 KG (+ fire); zayi 0,2 KG
    assert.equal(k.opening, 8);
    assert.equal(k.inflow, 6);
    assert.ok(Math.abs(k.sold - 9 * (1 + fire)) < 1e-9, `satış ve fire ${k.sold}`);
    assert.ok(Math.abs(k.wasted - 0.2) < 1e-9);
    assert.ok(Math.abs(k.expected - (8 + 6 - 9 * (1 + fire) - 0.2)) < 1e-9, "beklenen");
    assert.equal(k.counted, 10);
    assert.ok(Math.abs(k.diff! - (10 - k.expected)) < 1e-9, "fark = sayılan − beklenen");
    // TL farkı: sayılan değer (Stok sayımı'nın FIFO tutarı) − beklenen FIFO değeri
    const sheetLine = model.stockSheet("2026-11").groups.flatMap((g) => g.lines).find((l) => l.ingredient.id === coffee)!;
    assert.ok(Math.abs(k.countedValue! - sheetLine.amount) < 1e-9, "sayılan değer Stok sayımı tutarı");
    assert.ok(Math.abs(k.diffValue! - (k.countedValue! - k.expectedValue)) < 1e-9);
    // Bardak: açılış 30, satış 500 adet (+fire yok: Ambalaj istisnası ayara bağlı; değer ne olursa fark yazılı), sayılan 24
    const b = r.lines.find((l) => l.ingredientId === cups)!;
    assert.deepEqual([b.opening, b.counted], [30, 24]);
    assert.ok(b.sold >= 500 - 1e-9);
    // Süt: reçetede yok: açılış 20, hareket yok, sayılan 15 → fark −5 LT
    const sut = r.lines.find((l) => l.ingredientId === milk)!;
    assert.deepEqual([sut.opening, sut.sold, sut.counted, sut.diff], [20, 0, 15, -5]);
    assert.ok(Math.abs(sut.diffValue! - (sut.countedValue! - sut.expectedValue)) < 1e-9, "TL farkı = sayılan değer − beklenen değer");
    assert.ok(sut.diffValue! < 0, "beklenenden az çıktı: eksi");
    assert.equal(r.totals.uncounted, 0);
    assert.ok(Math.abs(r.totals.diffValue - r.lines.reduce((a, l) => a + (l.diffValue ?? 0), 0)) < 1e-9);
  });

  test("geçmiş dönem raporu salt okur: hiçbir tabloya yazmaz, Gelir-gider ve kapalı ay rakamı aynı; ayarsız faturalı kalem sayılır (ayar geçmişi yeniden yazmaz)", async () => {
    const figures = async () => {
      const out: Record<string, string> = {};
      for (const t of FIGURE_TABLES) out[t] = JSON.stringify([...(await db.execute(sql.raw(`select * from "${t}" order by 1`)))]);
      return out;
    };
    const pnl = async () => {
      const m = await dataset.loadModel({ scope: "tuzla" });
      return JSON.stringify({ pnl: m.pnlMonth("2026-11"), closing: m.closingStock("2026-11"), cogs: m.cogsConsumption("2026-11") });
    };
    const before = await figures();
    const beforePnl = await pnl();
    const first = JSON.stringify((await periodReader.loadPeriodReport("tuzla")).report);
    // Faturayla stok girişi kapalı olsa da geçmiş dönem raporu aynı (ayar yalnız açık dönemin defterinde)
    await db.insert(s.branchSettings).values({ branchId: "tuzla", grp: "stok.defter", value: { invoiceToStock: [{ from: "2026-11-01", on: false }] }, updatedBy: "test" });
    assert.equal(JSON.stringify((await periodReader.loadPeriodReport("tuzla")).report), first, "ayar geçmiş dönemi yeniden yazmaz");
    await db.delete(s.branchSettings).where(and(eq(s.branchSettings.branchId, "tuzla"), eq(s.branchSettings.grp, "stok.defter")));
    assert.deepEqual(await figures(), before, "rakam üreten tablolar aynı");
    assert.equal(await pnl(), beforePnl, "Gelir-gider'in kasım rakamları aynı");
    // Marina'nın sayımı yok: rapor boş
    assert.equal((await periodReader.loadPeriodReport("marina")).pick, null);
  });

  test("kaynak: yeni eylemler yönetici ister, kabul ve sıfırlama yalnız ekler; rapor ve okuyucu yazmaz", async () => {
    const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    const a = src("src/server/actions/stok-defteri.ts");
    for (const fn of ["zeroRemainingCounts", "undoZeroFill", "acceptInvoicesToStock", "pullInvoicesNow"]) {
      const body = a.slice(a.indexOf(`export async function ${fn}`));
      assert.match(body.slice(0, 400), /requireAdmin\((?:"\w+")?\)/, `${fn}: yönetici ister`);
    }
    assert.match(src("src/server/actions/branch-settings.ts").slice(src("src/server/actions/branch-settings.ts").indexOf("export async function saveInvoiceToStock")), /requireAdmin\((?:"\w+")?\)/);
    assert.doesNotMatch(src("src/server/data/stok-defteri-donem.ts"), /\.(insert|update|delete)\(/, "rapor okuyucusu yazmaz");
    assert.doesNotMatch(src("src/server/data/stok-defteri-giris.ts"), /\.(insert|update|delete)\(/, "giriş okuyucusu yazmaz");
    assert.match(src("drizzle/0112_stok_fatura_kabul_sifir_say.sql"), /^(--.*\n)+CREATE TABLE/m);
    assert.doesNotMatch(src("drizzle/0112_stok_fatura_kabul_sifir_say.sql").replace(/^--.*$/gm, ""), /DROP|(?<!ON )DELETE|(?<!ON )UPDATE|ALTER TABLE "(?!stock_(count_zero_fills|invoice_accepts))/, "göç yalnız ekleme");
  });
});
