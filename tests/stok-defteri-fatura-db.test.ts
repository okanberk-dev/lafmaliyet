// Sürekli stok defteri: fatura girişi gerçek Postgres'te (ST1-3; docs/STOK-DEFTERI.md, tasarım
// docs/planlar/surekli-stok.md §8, §16). Şubenin faturasının malzemeye eşlenmiş kalemi kendi tarihinde FIFO partisi
// olarak girer (Tuzla ve Marina ayrı; başlangıçtan önceki, gelecek tarihli ve kafe dışı fatura girmez); partiler stok
// değerlemesinin (queryPurchaseLots) partileriyle AYNI süzgeçten gelir, testle eşitlik; iade en yeni katmandan düşer;
// faturanın şubesi değişince açık dönemde eski şubeden çıkar, yenisine girer; geç gelen fatura (§8.3) girmez ve bilgi
// satırı olur; elle girilmiş faturanın kalemleri gelince bir kez girer (§8.4); Bekleyenler'in yedi türünün her biri
// nedeniyle ve çözülünce kendiliğinden kalkar; durdurulan dönemde bekleyen yok; okumak hiçbir tabloya yazmaz.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/stok-defteri-fatura-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { eq, gt, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { pendingEntryCount, type PendingEntry } from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_defteri_fatura_${process.pid}`;
/** 8 Aralık 2026 öğlen (İstanbul): iki şubenin defteri 1 Aralık'tan açık */
const NOW = "2026-12-08T12:00:00+03:00";

/** Rakam üreten ve Paraşüt'ün tabloları (tasarım §6.2): okumak bunlara hiçbir şey yazmaz */
const FIGURE_TABLES = [
  "stock_counts",
  "stock_extras",
  "invoices",
  "parasut_bill_lines",
  "parasut_product_links",
  "ingredient_price_holds",
  "integration_state",
  "pos_daily_sales",
  "waste_entries",
  "setting_versions",
  "pnl_entries",
  "months",
  "settings",
  "branch_settings",
  "stock_thresholds",
] as const;

describe("sürekli stok: fatura girişi", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let actions: typeof import("../src/server/actions/stok-defteri");
  let reader: typeof import("../src/server/data/stok-defteri");
  let lotQuery: typeof import("../src/server/data/purchase-lots-query");
  let dataset: typeof import("../src/server/data/dataset");
  let coffee = 0;
  let cups = 0;
  /** Kurulumdaki en büyük fatura kimliği: her test kendi faturalarını (bundan büyük) siler */
  let baseInvoiceId = 0;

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
    const me = async () => ({ ...a, role: "admin" as const });
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: me,
      ...dalCapabilities(me),
      requireAdmin: me,
    });

    // İki şube de AsilPOS'ta (Marina 22, Tuzla 29 Kasım)
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();

    // Sayım listesi: kahve (gr, KG) ve bardak (adet); iki şubenin Kasım sayımı tam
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
      { month: "2026-11", branchId: "tuzla" },
      { month: "2026-11", branchId: "marina" },
    ]);
    await db.insert(s.stockCounts).values([
      count("2026-11", "tuzla", coffee, 10, 1000),
      count("2026-11", "tuzla", cups, 24, 1),
      count("2026-11", "marina", coffee, 3, 1000),
      count("2026-11", "marina", cups, 10, 1),
    ]);
    // Paraşüt bağlantıları: kahve 1 KG = 1000 gr, bardak 1 koli = 24 adet
    await db.insert(s.parasutProductLinks).values([
      { productKey: "defter:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 },
      { productKey: "defter:bardak", productName: "Karton bardak koli", ingredientId: cups, factor: 24 },
    ]);
    // Kasım faturaları (açılış katmanları; başlangıçtan önce): Tuzla'ya 6 KG @ 300, Marina'ya 2 KG @ 500
    const nov = async (date: string, branchId: string, kg: number, net: number) => {
      const [row] = await db
        .insert(s.invoices)
        .values({ date, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, payable: net * 1.1, vat: net * 0.1, source: "parasut", origin: "parasut", branchId, createdAt: new Date(`${date}T12:00:00+03:00`) })
        .returning({ id: s.invoices.id });
      await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `nov-${row.id}`, productKey: "defter:kahve", productName: "Espresso çekirdeği 1 KG", quantity: kg, unitPrice: net / kg, netTotal: net });
    };
    await nov("2026-11-10", "tuzla", 6, 1800);
    await nov("2026-11-12", "marina", 2, 1000);
    const [{ top }] = await db.select({ top: sql<number>`coalesce(max(${s.invoices.id}), 0)::int` }).from(s.invoices);
    baseInvoiceId = top;

    actions = await import("../src/server/actions/stok-defteri");
    reader = await import("../src/server/data/stok-defteri");
    lotQuery = await import("../src/server/data/purchase-lots-query");
    dataset = await import("../src/server/data/dataset");

    // Defterler 1 Aralık'tan açık (Kasım sayımından)
    at();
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

  const at = (now = NOW) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(now) });
  };

  afterEach(async () => {
    at();
    // Testin faturaları (satırları ve fiyat onayı önerileri cascade), ek bağlantılar ve Paraşüt listeleri; birim geri
    await db.delete(s.invoices).where(gt(s.invoices.id, baseInvoiceId));
    await db.execute(sql`DELETE FROM parasut_product_links WHERE product_key like 'test:%'`);
    await db.execute(sql`DELETE FROM integration_state`);
    await db.update(s.ingredients).set({ unit: "adet", countUnit: "ADET" }).where(eq(s.ingredients.id, cups));
    await db.update(s.ingredients).set({ unit: "gr", countUnit: "KG" }).where(eq(s.ingredients.id, coffee));
  });

  /**
   * Fatura ve bir kalemi. `lines`: [ürün anahtarı, miktar (Paraşüt biriminde), net tutar]; yoksa kalemsiz fatura. Varsayılan:
   * Paraşüt'ten gelen mal alışı, `createdAt` fatura tarihinde
   */
  async function invoice(o: {
    date: string;
    branchId?: string | null;
    companyWide?: boolean;
    category?: string;
    source?: "manual" | "parasut";
    supplier?: string;
    invoiceNo?: string;
    createdAt?: string;
    eInvoiceId?: string | null;
    lines?: [string, number, number][];
  }) {
    const [row] = await db
      .insert(s.invoices)
      .values({
        date: o.date,
        supplier: o.supplier ?? "Kavurucu",
        invoiceNo: o.invoiceNo ?? null,
        category: o.category ?? "Hammadde & İçecek",
        amount: 100,
        payable: 110,
        source: o.source ?? "parasut",
        origin: o.source ?? "parasut",
        branchId: o.branchId === undefined ? "tuzla" : o.branchId,
        companyWide: o.companyWide ?? false,
        eInvoiceId: o.eInvoiceId ?? null,
        createdAt: new Date(o.createdAt ?? `${o.date}T12:00:00+03:00`),
      })
      .returning({ id: s.invoices.id });
    for (const [i, [productKey, quantity, netTotal]] of (o.lines ?? []).entries()) {
      await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `t-${row.id}-${i}`, productKey, productName: `Ürün ${productKey}`, quantity, unitPrice: quantity ? netTotal / quantity : 0, netTotal });
    }
    return row.id;
  }

  const view = (branchId: string) => reader.loadLedgerView(branchId);
  const line = (v: Awaited<ReturnType<typeof view>>, id: number) => v.lines.find((l) => l.ingredientId === id)!;
  const kinds = (v: Awaited<ReturnType<typeof view>>, kind: PendingEntry["kind"]) => v.pending.filter((e) => e.kind === kind);

  test("kalem → parti: Tuzla'nın faturası Tuzla'ya, Marina'nınki Marina'ya, kendi tarihinde ve birim maliyetiyle; başlangıçtan önceki, gelecek tarihli ve kafe dışı fatura girmez", async () => {
    const tuzla = await invoice({ date: "2026-12-03", lines: [["defter:kahve", 6, 1800]] });
    const marina = await invoice({ date: "2026-12-03", branchId: "marina", lines: [["defter:kahve", 2, 1000]] });
    await invoice({ date: "2026-12-20", lines: [["defter:kahve", 5, 1500]] }); // gelecek tarihli
    await invoice({ date: "2026-11-30", lines: [["defter:kahve", 4, 1200]] }); // başlangıçtan önce (sayımda)
    await invoice({ date: "2026-12-04", category: "Karaoke box", lines: [["defter:kahve", 3, 900]] }); // kafe dışı
    await invoice({ date: "2026-12-04", category: "Kira & AVM", lines: [["defter:kahve", 3, 900]] }); // bağlı kalem kategorisi ne olursa (stok değerlemesi gibi) girer

    const t = await view("tuzla");
    const c = line(t, coffee);
    // Kira & AVM faturasının bağlı kalemi de girer (stok değerlemesinin kuralı: yalnız kafe dışı kategori dışarıda): 6 + 3 KG
    assert.equal(c.openingCountQty, 10);
    assert.equal(c.inCountQty, 9, "giren: 6 KG (3 Ara) + 3 KG (4 Ara, Kira & AVM kategorisinde ama kalemi bağlı)");
    assert.equal(c.countQty, 19, "eldeki = başlangıç + giren − düşen");
    assert.deepEqual(
      c.moves.filter((m) => m.kind === "fatura").map((m) => [m.date, m.qty, m.ref, m.unitCost]),
      [
        ["2026-12-03", 6000, `fatura:${tuzla}`, 0.3],
        ["2026-12-04", 3000, c.moves.find((m) => m.date === "2026-12-04")!.ref, 0.3],
      ],
    );
    // Kalan en yeni partilerdir: eldeki 19 KG = en yeni iki fatura + açılışın en yeni 10 KG'ı; hiçbir şey düşmedi
    assert.equal(c.layers.at(-2)!.ref, `fatura:${tuzla}`);
    assert.equal(c.moves.some((m) => m.ref === `fatura:${marina}`), false, "Marina'nın faturası Tuzla'ya girmez");

    const m = await view("marina");
    const mc = line(m, coffee);
    assert.deepEqual([mc.openingCountQty, mc.inCountQty, mc.countQty], [3, 2, 5]);
    assert.deepEqual(
      mc.moves.filter((x) => x.kind === "fatura").map((x) => [x.date, x.qty, x.ref]),
      [["2026-12-03", 2000, `fatura:${marina}`]],
    );
    assert.equal(m.inflows!.invoices, 1);
    assert.equal(t.inflows!.invoices, 2);
    // Fatura kaynağının adı hareket geçmişinde (tedarikçi)
    assert.deepEqual(t.invoiceInfo[tuzla], { supplier: "Kavurucu", invoiceNo: null, date: "2026-12-03" });
  });

  test("elle girilen fatura da girer: kaynak ne olursa olsun kalemi hammaddeye bağlı fatura stoğa girer", async () => {
    const id = await invoice({ date: "2026-12-02", source: "manual", lines: [["defter:kahve", 1, 300]] });
    const c = line(await view("tuzla"), coffee);
    assert.equal(c.inCountQty, 1);
    assert.equal(c.moves.find((m) => m.kind === "fatura")!.ref, `fatura:${id}`);
  });

  test("ortak süzgeç: defterin girişleri stok değerlemesinin partileriyle aynı (queryPurchaseLots) ve süzgeç tek yerde", async () => {
    const a = await invoice({ date: "2026-12-02", lines: [["defter:kahve", 6, 1800], ["defter:bardak", 2, 240]] });
    const b = await invoice({ date: "2026-12-05", lines: [["defter:kahve", 5, 2000], ["defter:kahve", 1, 0]] }); // bedava satır birim maliyeti düşürür
    const karaoke = await invoice({ date: "2026-12-03", category: "Karaoke box", lines: [["defter:kahve", 9, 9000]] });
    // Çarpanı şüpheli kalem (bardağın onay bekleyen fiyatı): ürünün bütün kalemleri iki yerden de dışarıda
    const held = await invoice({ date: "2026-12-04", lines: [["defter:bardak", 3, 360]] });
    await db.insert(s.ingredientPriceHolds).values({
      ingredientId: cups,
      invoiceId: held,
      productKey: "defter:bardak",
      productName: "Karton bardak koli",
      factor: 24,
      quantity: 3,
      netTotal: 360,
      invoiceDate: "2026-12-04",
      supplier: "Kavurucu",
      packagePrice: 120,
      packageSize: 24,
      prevPackagePrice: 100,
      prevPackageSize: 24,
    });
    // İşletme geneli fatura: değerlemenin şube havuzunda (şube kipinde işletme geneli girer), defterde değil (Bekleyenler'de)
    const shared = await invoice({ date: "2026-12-04", branchId: null, companyWide: true, lines: [["defter:kahve", 4, 1200]] });

    /** Defterin dönemdeki fatura girişleri ve değerlemenin aynı faturalardaki partileri: kalan miktar ve tutar (fatura kimliği başına) */
    const compare = async (label: string) => {
      const t = await view("tuzla");
      const ledger = new Map<string, { qty: number; cost: number }>();
      for (const l of t.lines)
        for (const x of l.layers) {
          if (x.kind !== "fatura" || !x.ref) continue; // açılış katmanları (Kasım faturaları) giriş değil
          const key = `${l.ingredientId}|${x.ref}`;
          const cur = ledger.get(key) ?? { qty: 0, cost: 0 };
          ledger.set(key, { qty: cur.qty + x.qty, cost: cur.cost + x.qty * x.unitCost });
        }
      const owned = new Set((await db.select({ id: s.invoices.id }).from(s.invoices).where(eq(s.invoices.branchId, "tuzla"))).map((x) => x.id));
      const lots = (await lotQuery.queryPurchaseLots(db, "tuzla")).filter((l) => owned.has(l.invoiceId) && l.date >= "2026-12-01");
      const expected = new Map(lots.map((l) => [`${l.ingredientId}|fatura:${l.invoiceId}`, { qty: l.qty, cost: l.cost }]));
      assert.deepEqual([...ledger.keys()].sort(), [...expected.keys()].sort(), `${label}: aynı partiler`);
      for (const [key, e] of expected) {
        assert.ok(Math.abs(ledger.get(key)!.qty - e.qty) < 1e-6, `${label} ${key}: miktar ${ledger.get(key)!.qty} ≠ ${e.qty}`);
        assert.ok(Math.abs(ledger.get(key)!.cost - e.cost) < 1e-6, `${label} ${key}: tutar`);
      }
      return { t, lots };
    };
    const first = await compare("iadesiz");
    assert.equal(first.lots.length, 2, "kahve a ve kahve b; bardak onay beklerken a faturasının bardağı da iki yerde dışarıda (ürün bazlı)");
    assert.equal(line(first.t, cups).inCountQty, 0);
    const refs = new Set(first.lots.map((l) => l.invoiceId));
    assert.deepEqual([...refs].sort(), [a, b].sort());
    assert.equal(refs.has(karaoke), false, "kafe dışı fatura iki yerde de yok");
    assert.equal(refs.has(held), false, "çarpanı şüpheli kalem iki yerde de yok");
    assert.equal(
      (await lotQuery.queryPurchaseLots(db, "tuzla")).some((l) => l.invoiceId === shared),
      true,
      "işletme geneli fatura değerlemenin şube havuzunda",
    );
    assert.equal(first.t.lines.some((l) => l.moves.some((m) => m.ref === `fatura:${shared}`)), false, "ama defterde değil");
    assert.equal(kinds(first.t, "sube-yok").length, 1, "işletme geneli fatura Bekleyenler'de");

    // İade: değerlemede en yeni (tarihinde ya da öncesinde alınmış) partiyi küçültür, defterde ayrı çıkış hareketi: kalan aynı
    await invoice({ date: "2026-12-06", lines: [["defter:kahve", -2, -600]] });
    await compare("iadeli");

    // Kopya yok: süzgeç ve toplama sorgusu tek yerde, iki okuyucu da aynı işlevden okur
    const src = (f: string) => readFileSync(join(process.cwd(), "src/server/data", f), "utf8");
    assert.match(src("purchase-lots-query.ts"), /export function stockLotLineWhere/);
    assert.match(src("purchase-lots-query.ts"), /export async function queryLotRows/);
    assert.match(src("purchase-lots-query.ts"), /buildLots\(await queryLotRows\(/, "stok değerleme ortak sorgudan");
    assert.match(src("stok-defteri-giris.ts"), /await queryLotRows\(/, "defter ortak sorgudan");
    assert.doesNotMatch(src("stok-defteri-giris.ts"), /sum\(\$\{bl\.quantity\}/, "defterde ikinci toplama sorgusu yok");
  });

  test("iade çıkıştır: tarihinde ya da öncesinde girmiş en yeni partiden düşer, kalan parti ve değer buna göre", async () => {
    const a = await invoice({ date: "2026-12-02", lines: [["defter:kahve", 6, 1800]] }); // 0,30 ₺/gr
    const b = await invoice({ date: "2026-12-05", lines: [["defter:kahve", 5, 2000]] }); // 0,40 ₺/gr
    const r = await invoice({ date: "2026-12-06", lines: [["defter:kahve", -2, -600]] });
    const c = line(await view("tuzla"), coffee);
    assert.equal(c.countQty, 10 + 6 + 5 - 2, "iade bakiyeyi düşürür");
    const refund = c.moves.find((m) => m.kind === "iade")!;
    assert.equal(refund.ref, `fatura:${r}`);
    assert.ok(Math.abs(refund.value - -2000 * 0.4) < 1e-6, `iade en yeni (5 Aralık) partinin birim maliyetiyle: ${refund.value}`);
    assert.deepEqual(
      c.layers.slice(-2).map((l) => [l.ref, l.qty]),
      [
        [`fatura:${a}`, 6000],
        [`fatura:${b}`, 3000],
      ],
    );
    assert.equal(c.outCountQty, 2, "iade düşen sütununda");
  });

  test("faturanın şubesi sonradan değişince açık dönemde eski şubeden çıkar, yenisine girer; seçilmemiş ya da işletme geneli olunca hiçbirine girmez ve bekler", async () => {
    const id = await invoice({ date: "2026-12-04", lines: [["defter:kahve", 3, 900]] });
    const inTuzla = async () => line(await view("tuzla"), coffee).inCountQty;
    const inMarina = async () => line(await view("marina"), coffee).inCountQty;
    assert.deepEqual([await inTuzla(), await inMarina()], [3, 0]);

    await db.update(s.invoices).set({ branchId: "marina" }).where(eq(s.invoices.id, id));
    assert.deepEqual([await inTuzla(), await inMarina()], [0, 3], "yeni şubeye taşındı");

    await db.update(s.invoices).set({ branchId: null, companyWide: false }).where(eq(s.invoices.id, id));
    assert.deepEqual([await inTuzla(), await inMarina()], [0, 0], "şubesi seçilmedi: hiçbirine girmez");
    for (const b of ["tuzla", "marina"]) {
      const [row] = kinds(await view(b), "sube-yok");
      assert.match(row.reason, /Faturanın şubesi seçilmedi/, `${b}: bekleyen`);
      assert.equal(row.lines, 1);
    }

    await db.update(s.invoices).set({ companyWide: true }).where(eq(s.invoices.id, id));
    assert.deepEqual([await inTuzla(), await inMarina()], [0, 0], "işletme geneli de girmez");
    assert.match(kinds(await view("tuzla"), "sube-yok")[0].reason, /işletme geneli/);

    await db.update(s.invoices).set({ branchId: "tuzla", companyWide: false }).where(eq(s.invoices.id, id));
    assert.deepEqual([await inTuzla(), await inMarina()], [3, 0], "şubesi seçilince girer");
    assert.equal(kinds(await view("tuzla"), "sube-yok").length, 0, "bekleyen kalktı");
  });

  test("geç gelen fatura (§8.3): başlangıçtan önceki tarihli fatura deftere girmez ve bilgi satırı olur; dönem içi tarihli geç fatura kendi gününe girer", async () => {
    // Kasım 28 tarihli, 3 Aralık'ta panele düştü: mal Kasım sayımında zaten sayılmıştı
    const late = await invoice({ date: "2026-11-28", createdAt: "2026-12-03T10:00:00+03:00", supplier: "Geç Tedarikçi", lines: [["defter:kahve", 4, 1200]] });
    // Kasım 20 tarihli, Kasım'da düştü: sayımdan önce de biliniyordu, listede yok
    await invoice({ date: "2026-11-20", createdAt: "2026-11-21T10:00:00+03:00", lines: [["defter:kahve", 4, 1200]] });
    // Marina'nın geç faturası yalnız Marina'nın listesinde
    await invoice({ date: "2026-11-29", branchId: "marina", createdAt: "2026-12-04T10:00:00+03:00", supplier: "Marina Geç", lines: [["defter:kahve", 1, 300]] });
    // Dönem içi tarihli (4 Aralık) ama 8 Aralık'ta düşen fatura: kendi gününe girer, geç sayılmaz
    const inPeriod = await invoice({ date: "2026-12-04", createdAt: "2026-12-08T09:00:00+03:00", lines: [["defter:kahve", 2, 600]] });

    const t = await view("tuzla");
    const c = line(t, coffee);
    assert.equal(c.inCountQty, 2, "yalnız dönem içi tarihli fatura girdi");
    // Kasım tarihli geç fatura açılışın değerlemesine girebilir (sayımın havuzu; sayım ekranının bugünkü hesabı) ama giriş değildir
    assert.equal(c.moves.some((m) => m.kind === "fatura" && m.ref === `fatura:${late}`), false);
    assert.deepEqual(c.moves.filter((m) => m.kind === "fatura").map((m) => m.ref), [`fatura:${inPeriod}`]);
    const gec = kinds(t, "gec");
    assert.equal(gec.length, 1);
    assert.match(gec[0].title, /Geç Tedarikçi/);
    assert.match(gec[0].reason, /sayımda zaten sayıldı/);
    assert.equal(gec[0].info, true);
    assert.equal(pendingEntryCount(t.pending), 0, "bilgi satırı iş bekleyen sayılmaz");
    const m = await view("marina");
    assert.deepEqual(kinds(m, "gec").map((e) => e.title.split(" · ")[0]), ["Marina Geç"]);
    assert.equal(line(m, coffee).inCountQty, 0);
  });

  test("Bekleyen: kalem hammaddeye bağlı değil; bağlanınca girer ve kalkar, 'hammadde değil' denen ve tedarikçi kuralı olan düşer, şube ayrı", async () => {
    const id = await invoice({ date: "2026-12-03", lines: [["test:kagit", 10, 500], ["test:kagit", 4, 200], ["test:kargo", 1, 80]] });
    await invoice({ date: "2026-12-03", branchId: "marina", lines: [["test:marina-urun", 2, 100]] });
    await invoice({ date: "2026-12-03", category: "Kira & AVM", lines: [["test:kira", 1, 5000]] }); // bağlanabilir kategori değil
    await invoice({ date: "2026-12-03", supplier: "Temizlik AŞ (Şişli)", lines: [["test:deterjan", 1, 90]] });
    await db.insert(s.integrationState).values([
      { key: "parasut.productIgnore", value: [{ productKey: "test:kargo", productName: "Kargo", at: "2026-12-01T00:00:00Z" }] },
      { key: "parasut.supplierIgnore", value: [{ supplierKey: "temizlik aş", supplierName: "Temizlik AŞ", reason: "sarf", at: "2026-12-01T00:00:00Z" }] },
    ]);
    const t = await view("tuzla");
    const rows = kinds(t, "eslesmedi");
    assert.deepEqual(rows.map((e) => e.title), ["Ürün test:kagit"], "kargo (hammadde değil), deterjan (tedarikçi kuralı), kira (kategori) ve Marina'nın kalemi yok");
    assert.equal(rows[0].lines, 2, "iki kalem");
    assert.match(rows[0].reason, /hammaddeye bağlı değil/);
    assert.deepEqual(kinds(await view("marina"), "eslesmedi").map((e) => e.title), ["Ürün test:marina-urun"], "şube ayrı");

    // Eşlenince kendi gününe girer ve bekleyenden kalkar (eşleme ekranı var olan Paraşüt bağlantıları)
    await db.insert(s.parasutProductLinks).values({ productKey: "test:kagit", productName: "Kağıt", ingredientId: cups, factor: 1 });
    const after = await view("tuzla");
    assert.equal(kinds(after, "eslesmedi").length, 0);
    const c = line(after, cups);
    assert.equal(c.moves.filter((m) => m.kind === "fatura").length, 1);
    assert.equal(c.inCountQty, 14, "10 + 4 adet");
    assert.equal(c.moves.find((m) => m.kind === "fatura")!.ref, `fatura:${id}`);
    assert.equal(c.moves.find((m) => m.kind === "fatura")!.date, "2026-12-03", "faturanın kendi günü");
  });

  test("Bekleyen: faturanın şubesi seçilmedi (şubesiz ve işletme geneli); iki şubede de görünür, kalemi bağlı değilse listelenmez", async () => {
    await invoice({ date: "2026-12-05", branchId: null, supplier: "Şubesiz", lines: [["defter:kahve", 2, 600]] });
    await invoice({ date: "2026-12-05", branchId: null, companyWide: true, supplier: "Ortak", lines: [["defter:kahve", 1, 300]] });
    await invoice({ date: "2026-12-05", branchId: null, supplier: "Bağsız", lines: [["test:baglanmamis", 1, 300]] });
    for (const b of ["tuzla", "marina"]) {
      const rows = kinds(await view(b), "sube-yok");
      assert.deepEqual(rows.map((e) => e.title.split(" · ")[0]).sort(), ["Ortak", "Şubesiz"], b);
      assert.ok(rows.every((e) => !e.info && e.lines === 1));
    }
  });

  test("Bekleyen: çarpan onayı bekliyor ya da fiyatı reddedildi; stoğa girmez, onaylanınca girer ve kalkar", async () => {
    const id = await invoice({ date: "2026-12-05", lines: [["defter:bardak", 2, 240]] });
    const hold = (status: "pending" | "approved" | "rejected") => ({
      ingredientId: cups,
      invoiceId: id,
      productKey: "defter:bardak",
      productName: "Karton bardak koli",
      factor: 24,
      quantity: 2,
      netTotal: 240,
      invoiceDate: "2026-12-05",
      supplier: "Kavurucu",
      packagePrice: 120,
      packageSize: 24,
      prevPackagePrice: 100,
      prevPackageSize: 24,
      status,
    });
    const [h] = await db.insert(s.ingredientPriceHolds).values(hold("pending")).returning({ id: s.ingredientPriceHolds.id });
    let t = await view("tuzla");
    assert.equal(line(t, cups).inCountQty, 0, "onay bekleyen çarpanla kalem girmez");
    let [row] = kinds(t, "carpan");
    assert.equal(row.title, "Ürün defter:bardak → Karton bardak");
    assert.match(row.reason, /fiyat onayı bekliyor/);

    await db.update(s.ingredientPriceHolds).set({ status: "rejected" }).where(eq(s.ingredientPriceHolds.id, h.id));
    t = await view("tuzla");
    [row] = kinds(t, "carpan");
    assert.match(row.reason, /reddedildi/);
    assert.equal(line(t, cups).inCountQty, 0);

    await db.update(s.ingredientPriceHolds).set({ status: "approved" }).where(eq(s.ingredientPriceHolds.id, h.id));
    t = await view("tuzla");
    assert.equal(kinds(t, "carpan").length, 0, "onaylanınca bekleyen kalktı");
    assert.equal(line(t, cups).inCountQty, 48, "2 koli × 24 adet girdi");
  });

  test("Bekleyen: e-faturanın kalemleri okunmadı; okununca listeden çıkar", async () => {
    const id = await invoice({ date: "2026-12-06", eInvoiceId: "e-1", lines: [] });
    await invoice({ date: "2026-12-06", branchId: "marina", eInvoiceId: "e-2", lines: [] });
    await invoice({ date: "2026-12-06", category: "Kira & AVM", eInvoiceId: "e-3", lines: [] }); // bağlanabilir kategori değil
    const t = await view("tuzla");
    const rows = kinds(t, "okunmadi");
    assert.equal(rows.length, 1, "Marina'nın faturası ve kategorisi uygun olmayan fatura yok");
    assert.match(rows[0].reason, /kalemleri henüz okunmadı/);
    assert.equal(kinds(await view("marina"), "okunmadi").length, 1, "şube ayrı");
    await db.update(s.invoices).set({ ublReadAt: new Date("2026-12-07T08:00:00+03:00") }).where(eq(s.invoices.id, id));
    assert.equal(kinds(await view("tuzla"), "okunmadi").length, 0, "okundu");
  });

  test("Bekleyen: elle girilmiş mal alışı faturasının kalemi yok; kalemleri Paraşüt'ten gelince bir kez girer ve listeden çıkar (çift sayım yok, §8.4)", async () => {
    const id = await invoice({ date: "2026-12-04", source: "manual", supplier: "Market", invoiceNo: "B-7", lines: [] });
    await invoice({ date: "2026-12-04", source: "manual", category: "Kira & AVM", lines: [] }); // mal alışı değil
    await invoice({ date: "2026-12-04", source: "manual", branchId: "marina", lines: [] });
    const first = await view("tuzla");
    assert.equal(line(first, coffee).inCountQty, 0, "kalemsiz fatura stoğa girmez");
    const [row] = kinds(first, "elle");
    assert.match(row.title, /Market · B-7/);
    assert.match(row.reason, /kalemi yok/);
    assert.equal(kinds(await view("marina"), "elle").length, 1, "şube ayrı");

    // Paraşüt aynı faturayı bağlar: kayıt aynı kalır (kopya açılmaz), kaynak parasut olur, kalemler gelir
    await db.update(s.invoices).set({ source: "parasut", externalId: "bill-99" }).where(eq(s.invoices.id, id));
    await db.insert(s.parasutBillLines).values({ invoiceId: id, externalId: `t-${id}-0`, productKey: "defter:kahve", productName: "Kahve", quantity: 2, unitPrice: 300, netTotal: 600 });
    const second = await view("tuzla");
    assert.equal(line(second, coffee).inCountQty, 2, "kalemler esas: bir kez girdi");
    assert.equal(line(second, coffee).moves.filter((m) => m.kind === "fatura").length, 1);
    assert.equal(kinds(second, "elle").length, 0, "kalemsiz elle fatura satırı kalktı");
    // Eşitleme kalemleri yeniden yazar (silip ekler): sonuç aynı, çift değil
    await db.delete(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, id));
    await db.insert(s.parasutBillLines).values({ invoiceId: id, externalId: `t-${id}-1`, productKey: "defter:kahve", productName: "Kahve", quantity: 2, unitPrice: 300, netTotal: 600 });
    assert.equal(line(await view("tuzla"), coffee).inCountQty, 2, "yeniden yazılan kalem çift sayılmaz");
  });

  test("Bekleyen: birimi çevrilemedi: bağlantının çarpanı geçersiz; malzemenin birimi sayımdan sonra başka aileye çevrildi", async () => {
    // Çarpan sıfır: miktar çevrilemez, kalem girmez
    await db.insert(s.parasutProductLinks).values({ productKey: "test:bozuk", productName: "Bozuk bağlantı", ingredientId: cups, factor: 0 });
    await invoice({ date: "2026-12-04", lines: [["test:bozuk", 3, 90]] });
    let t = await view("tuzla");
    assert.equal(line(t, cups).inCountQty, 0);
    const bad = kinds(t, "birim");
    assert.equal(bad.length, 1);
    assert.match(bad[0].reason, /çarpanı geçersiz/);
    assert.equal(bad[0].title, "Ürün test:bozuk → Karton bardak");

    // Birim ailesi sayımdan sonra değişti (adet → gr): fatura girişi bakiyeye katılmaz, yeniden sayılana dek bekler
    await db.execute(sql`DELETE FROM parasut_product_links WHERE product_key = 'test:bozuk'`);
    await db.delete(s.invoices).where(gt(s.invoices.id, baseInvoiceId));
    const id = await invoice({ date: "2026-12-04", lines: [["defter:bardak", 1, 120]] });
    await db.update(s.ingredients).set({ unit: "gr", countUnit: "KG" }).where(eq(s.ingredients.id, cups));
    t = await view("tuzla");
    const c = line(t, cups);
    assert.equal(c.recount, true);
    assert.equal(c.countQty, 24, "yalnız sayım");
    const rows = kinds(t, "birim");
    assert.equal(rows.length, 1);
    assert.match(rows[0].reason, /başka aileye/);
    assert.equal(rows[0].title, "Karton bardak");
    assert.equal(rows[0].invoices, 1);
    assert.ok(id > baseInvoiceId);
    await db.update(s.ingredients).set({ unit: "adet", countUnit: "ADET" }).where(eq(s.ingredients.id, cups));
    t = await view("tuzla");
    assert.equal(kinds(t, "birim").length, 0, "birim geri alınınca kalktı");
    assert.equal(line(t, cups).inCountQty, 24, "1 koli × 24 adet girdi");
  });

  test("durdurulan dönem: bekleyen listelenmez, girişler durdurulduğu günde biter; durdurulmamış şube etkilenmez", async () => {
    await invoice({ date: "2026-12-03", branchId: "marina", lines: [["defter:kahve", 2, 1000]] });
    await invoice({ date: "2026-12-06", branchId: "marina", lines: [["defter:kahve", 4, 2000]] }); // durdurmadan sonraki gün
    await invoice({ date: "2026-12-03", branchId: "marina", lines: [["test:baglanmamis", 1, 100]] });
    await invoice({ date: "2026-12-03", lines: [["test:baglanmamis", 1, 100]] });
    assert.equal(kinds(await view("marina"), "eslesmedi").length, 1, "açıkken bekleyen var");
    at("2026-12-04T12:00:00+03:00");
    const stop = await actions.stopStockLedger({ branchId: "marina" });
    assert.equal(stop.ok, true, !stop.ok ? stop.error : "");
    at();
    const m = await view("marina");
    assert.equal(m.current?.status, "durduruldu");
    assert.equal(m.through, "2026-12-04");
    assert.equal(line(m, coffee).inCountQty, 2, "6 Aralık faturası durdurulduktan sonra: girmez");
    assert.deepEqual(m.pending, [], "durdurulan dönemde iş bekleyen yok");
    // Birim ailesi sayımdan sonra değişse de durdurulan dönemin görünümüne "birim" bekleyeni eklenmez (yapılacak iş yok)
    await db.update(s.ingredients).set({ unit: "adet", countUnit: "ADET" }).where(eq(s.ingredients.id, coffee));
    const recount = await view("marina");
    assert.equal(line(recount, coffee).recount, true, "birim ailesi değişti");
    assert.deepEqual(recount.pending, [], "durdurulan dönemde aile bekleyeni de yok");
    assert.equal(kinds(await view("tuzla"), "eslesmedi").length, 1, "Tuzla açık: bekleyen görünür");
  });

  test("okumak hiçbir tabloya yazmaz; Gelir-gider'in verisi ve mühürlü hareket tablosu aynı", async () => {
    await invoice({ date: "2026-12-03", lines: [["defter:kahve", 6, 1800], ["test:bag", 1, 10]] });
    await invoice({ date: "2026-12-04", branchId: null, lines: [["defter:kahve", 1, 300]] });
    await invoice({ date: "2026-12-04", source: "manual", lines: [] });
    await invoice({ date: "2026-11-28", createdAt: "2026-12-03T10:00:00+03:00", lines: [["defter:kahve", 1, 300]] });
    const figures = async () => {
      const out: Record<string, string> = {};
      for (const t of FIGURE_TABLES) out[t] = JSON.stringify([...(await db.execute(sql.raw(`select * from "${t}" order by 1`)))]);
      return out;
    };
    const before = await figures();
    const ds = JSON.stringify(await dataset.loadDataset({ scope: "tuzla" }));
    const v = await view("tuzla");
    assert.ok(v.pending.length >= 3 && v.inflows!.entries === 1);
    await view("marina");
    assert.deepEqual(await figures(), before, "rakam üreten ve Paraşüt tabloları aynı");
    assert.equal(JSON.stringify(await dataset.loadDataset({ scope: "tuzla" })), ds, "Tuzla'nın veri kümesi aynı");
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.stockLedgerMoves);
    assert.equal(n, 0, "açık dönemin hareketleri saklanmaz (K2)");
  });
});
