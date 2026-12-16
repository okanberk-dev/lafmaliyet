// Sürekli stok defteri: dondurulmuş açılışa eksik kalemleri ekleme, gerçek Postgres'te (src/server/stok-defteri-muhur.ts
// addToLedgerOpening, migration 0137; docs/STOK-DEFTERI.md §3 ve §10d).
//
// Senaryo canlıdaki Tuzla'nın aynısı: iki şube 1 Aralık'ta Kasım sayımından başlar, açılış 11 Aralık sabahı donar; sonra
// yönetici Kasım sayımına "Listeye ekle" ile Kış çayı, Lotus ve Yasemin'i ekler, Tuzla'da çayı (0,2 KG) ve Lotus'u (0) sayar,
// Yasemin'i boş bırakır. Çayın Aralık'ta mal girişi, faturası, satışı ve zayisi vardır.
//
// Kanıtlananlar:
// 1. Eklemeden önce çay "izlenmiyor"; Eldeki stok yalnız yöneticinin sayfasında eklenebilecekleri (çay, Lotus) ve sayılmayanı
//    (Yasemin) söyler. Stok sayımı'nın Listeye ekle uyarısı yalnız yöneticiye ve yalnız donmuş açılış ayında.
// 2. Veritabanı (0137): kayıtsız (ya da oturum ayarıyla, ya da önceki işlemin kaydıyla) değişiklik eski iletiyle reddedilir;
//    kayıtla bile eski satır, öbür alanlar, değer, tekrar eden kalem ve boşaltma reddedilir; kayıt yalnız açık, donmuş, önceli
//    mühürlü olmayan dönemin bugünkü açılışıyla yazılır, sonra değişmez ve silinmez; aynı işlemde eklenen dönemde (geri yükleme)
//    kural uygulanmaz.
// 3. Eylem (yalnız yönetici, ekranın anahtarıyla): yalnız ekler (eski satırlar ve izlenmeyenler bit bit aynı), değer eklenenler
//    kadar artar, kayıt ve işlem geçmişi yazılır. Çayın 1 Aralık'tan beri mal girişi, faturası, satışı ve zayisi kendiliğinden
//    (ve satışın ayın fire oranıyla firesi) işler, çay izlenmeyenlerden çıkar. Marina'nın açılışı ve rakam üreten tablolar değişmez.
// 4. Eşzamanlılık: kilit tutulurken süre sınırı "biraz sonra"; hesaptan sonra sayım kaydedilirse ya da açılış değişirse yazmaz.
// 5. Mühür uyumu: eklenmiş açılışla mühür çayı izlenen kalem sayar (özet ve saklı satırlar tutar); sonraki dönemin (önceli
//    mühürlü) açılışına ekleme uygulamada ve veritabanında reddedilir, o kalemi Yeniden mühürle açılışa geçirir; yeniden mühür
//    eklenmiş açılışı korur.
//
// Kendi geçici veritabanını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-acilis-ekle-db.test.ts

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import {
  OPENING_ADD_NOTHING_TEXT,
  OPENING_ADD_SEALED_TEXT,
  openingFromSheet,
  untrackedNoticeText,
  withAddition,
  type LedgerOpening,
  type LedgerSealSummary,
  type OpeningLine,
} from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_acilis_${process.pid}`;
const RESTORE_DB = `laffogato_stok_acilis_geri_${process.pid}`;

/** Rakam üreten tablolar: ekleme bunlara hiçbir şey yazmaz */
const FIGURE_TABLES = ["stock_counts", "stock_extras", "invoices", "parasut_bill_lines", "pos_daily_sales", "waste_entries", "stock_entries", "pnl_entries", "months", "settings", "recipe_items"] as const;

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

/** Postgres hatasının iletisi (sürücü sarmalasa da) */
const dbError = (re: RegExp) => (e: unknown) => {
  const msg = `${(e as Error)?.message ?? ""} ${((e as { cause?: Error })?.cause?.message as string | undefined) ?? ""}`;
  assert.match(msg, re);
  return true;
};
const NO_PERMISSION = /kesinleşmiş açılış yalnız yeniden mühürde değişir/;
const EMPTIED = /kesinleşmiş açılış boşaltılamaz/;
const OLD_LINES = /açılışa ekleme eski satırları değiştirmez/;
const OTHER_FIELDS = /açılışa ekleme yalnız satır ekler; açılışın öbür alanları değişmez/;
const NOTHING_ADDED = /açılışa ekleme en az bir satır ekler/;
const DUPLICATE = /açılışa eklenen kalem açılışta zaten var/;
const VALUE = /açılışın değeri yalnız eklenen satırların değeri kadar artar/;
const RECORD_MISMATCH = /açılışa ekleme kaydı bu değişiklikle tutmuyor/;
const RECORD_FIXED = /açılışa ekleme kaydı değişmez ve silinmez/;
const RECORD_PREVIOUS = /açılışa ekleme kaydının önceki açılışı dönemin bugünkü açılışı olmalı/;
const RECORD_PERIOD = /açılışa ekleme yalnız şubenin açık ve açılışı kesinleşmiş dönemine yazılır/;
const SEALED_BEFORE = /önceki dönemin mührüyle açılan dönemin açılışı yalnız yeniden mühürde değişir/;
const NO_INGREDIENT = /açılışa eklenen satırın malzemesi yok(?! ya da)/;
const NOT_IN_CATALOG = /açılışa eklenen satırın malzemesi yok ya da su ve buz/;
const LINE = /açılışa eklenen satır katmanlarıyla tutmuyor/;
const TWIN = /açılışa eklenen kalem açılışın izlenmeyenlerinde aynı adla var; iki kez sayılır/;
const ONE_PER_TX = /bir işlemde bir dönemin açılışına tek ekleme yazılır/;
const STRAY = /açılışa ekleme kaydı açılış değişmeden kalamaz/;
const NOT_COUNTED = /açılışa eklenen kalem açılış ayının sayımında bu miktarla sayılmamış/;

describe("sürekli stok: açılışa eksik kalemleri ekleme", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let q: postgres.Sql;
  let actions: typeof import("../src/server/actions/stok-defteri");
  let reader: typeof import("../src/server/data/stok-defteri");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let gate: typeof import("../src/server/stok-defteri-muhurlu");
  const who: { role: "admin" | "staff" } = { role: "admin" };
  let users: { admin: typeof s.users.$inferSelect; staff: typeof s.users.$inferSelect };
  let coffee = 0;
  let cups = 0;
  let tea = 0;
  let lotus = 0;
  let jasmine = 0;
  /** Eşzamanlılık testinde Kasım listesine eklenip sayılan (yanıtı kopan ekleme) */
  let chamomile = 0;
  let latte = 0;
  let teaCup = 0;
  /** Tuzla ve Marina'nın 11 Aralık'ta donan açılışı */
  const frozen: Record<string, LedgerOpening> = {};

  const at = (iso: string) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    for (const name of [DB_NAME, RESTORE_DB]) {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.unsafe(`CREATE DATABASE ${name}`);
    }
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-acilis-ekle-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    db = (await import("../src/server/db")).getDb();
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
    q = postgres(url.href, { max: 1, onnotice: () => {} });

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
    const ingredient = async (v: typeof s.ingredients.$inferInsert) => (await db.insert(s.ingredients).values(v).returning({ id: s.ingredients.id }))[0].id;
    coffee = await ingredient({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 });
    cups = await ingredient({ name: "Karton bardak", category: "Ambalaj", unit: "adet", packagePrice: 120, packageSize: 24, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 2 });
    // Kasım sayımı donduğunda listede yoklar: sayım listesine Aralık'tan girmişler (Kasım'a sonra "Listeye ekle" ile alınacaklar)
    tea = await ingredient({ name: "Kış çayı", category: "Kahve", unit: "gr", packagePrice: 600, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 3, countFrom: "2026-12" });
    lotus = await ingredient({ name: "Lotus bisküvi", category: "Kuru gıda", unit: "adet", packagePrice: 50, packageSize: 25, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 4, countFrom: "2026-12" });
    jasmine = await ingredient({ name: "Yasemin çayı", category: "Kahve", unit: "gr", packagePrice: 900, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 5, countFrom: "2026-12" });
    const [cat] = await db.insert(s.categories).values({ name: "Açılış içecekleri", sortOrder: 1 }).returning({ id: s.categories.id });
    [{ id: latte }] = await db.insert(s.products).values({ categoryId: cat.id, name: "Açılış latte", size: "M", price: 120 }).returning({ id: s.products.id });
    [{ id: teaCup }] = await db.insert(s.products).values({ categoryId: cat.id, name: "Kış çayı bardak", size: "M", price: 90 }).returning({ id: s.products.id });
    await db.insert(s.recipeItems).values([
      { productId: latte, ingredientId: coffee, qty: 18, sortOrder: 1 },
      { productId: latte, ingredientId: cups, qty: 1, sortOrder: 2 },
      { productId: teaCup, ingredientId: tea, qty: 5, sortOrder: 1 },
    ]);
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => ["2026-11", "2026-12"].map((month) => ({ month, branchId }))));
    const count = (month: string, branchId: string, ingredientId: number, qty: number, factor: number) => ({ month, branchId, ingredientId, qty, factor, countedBy: "Ayşe" });
    await db.insert(s.stockCounts).values([count("2026-11", "tuzla", coffee, 10, 1000), count("2026-11", "tuzla", cups, 240, 1), count("2026-11", "marina", coffee, 3, 1000), count("2026-11", "marina", cups, 100, 1)]);
    // Marina Kasım'da peçete kolisini "Listede olmayanlar"a yazdı (malzeme kaydı yok): açılışta izlenmeyen olarak durur
    await db.insert(s.stockExtras).values({ month: "2026-11", branchId: "marina", name: "Peçete kolisi", unit: "KOLİ", qty: 2, unitPrice: 150 });
    await db.insert(s.parasutProductLinks).values([
      { productKey: "acilis:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 },
      { productKey: "acilis:cay", productName: "Kış çayı 1 KG", ingredientId: tea, factor: 1000 },
    ]);
    // Kasım'da Tuzla'ya çekirdek (6 KG @300) ve çay (0,5 KG @300: çayın Kasım havuzu)
    await bill("2026-11-10", "acilis:kahve", 6, 1800, "tuzla");
    await bill("2026-11-20", "acilis:cay", 0.5, 150, "tuzla");

    actions = await import("../src/server/actions/stok-defteri");
    reader = await import("../src/server/data/stok-defteri");
    core = await import("../src/server/stok-defteri-muhur");
    gate = await import("../src/server/stok-defteri-muhurlu");

    // 1 Aralık: iki şube Kasım sayımından başlar; 11 Aralık 05:01: açılışlar donar
    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await actions.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
    at("2026-12-11T05:01:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      assert.equal((await core.finalizeLedgerOpening(branchId)).status, "donduruldu");
      frozen[branchId] = (await open(branchId)).openingLayers!;
    }

    // Aralık: Tuzla'da çaya 5 Aralık mal girişi (300 gr, 90 ₺), 10 Aralık fatura (1 KG, 400 ₺), 12 Aralık satış (10 bardak × 5 gr)
    // ve 14 Aralık zayi (20 gr); latte satışı. Marina'da latte satışı
    await db.insert(s.stockEntries).values({ branchId: "tuzla", date: "2026-12-05", kind: "giris", ingredientId: tea, qty: 300, enteredQty: 0.3, enteredUnit: "KG", factor: 1000, amount: 90 });
    await bill("2026-12-10", "acilis:cay", 1, 400, "tuzla");
    await dayEnd("2026-12-12", "tuzla", [
      [latte, "LATTE M", 20],
      [teaCup, "KIS CAYI", 10],
    ]);
    await db.insert(s.wasteEntries).values({ date: "2026-12-14", branchId: "tuzla", kind: "zayi", ingredientId: tea, name: "Kış çayı", qty: 0.02, unit: "KG", factor: 1000, createdByName: "Ayşe" });
    await dayEnd("2026-12-06", "marina", [[latte, "LATTE M", 5]]);

    // 16 Aralık: yönetici Kasım sayımına üç kalemi ekler (liste şubelerde ortak); Tuzla'da çay 0,2 KG ve Lotus 0 sayılır, Yasemin boş
    at("2026-12-16T10:00:00+03:00");
    await db.update(s.ingredients).set({ countFrom: "2026-11" }).where(sql`${s.ingredients.id} in (${tea}, ${lotus}, ${jasmine})`);
    await db.insert(s.stockCounts).values([count("2026-11", "tuzla", tea, 0.2, 1000), count("2026-11", "tuzla", lotus, 0, 1)]);
  });

  after(async () => {
    mock.timers.reset();
    await q?.end();
    await db?.$client.end();
    for (const name of [DB_NAME, RESTORE_DB]) await admin?.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.end();
  });

  afterEach(() => {
    who.role = "admin";
  });

  async function bill(date: string, productKey: string, kg: number, net: number, branchId: string) {
    const [row] = await db
      .insert(s.invoices)
      .values({ date, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, payable: net * 1.1, vat: net * 0.1, source: "parasut", origin: "parasut", branchId, companyWide: false })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `acilis-${row.id}`, productKey, productName: productKey, quantity: kg, unitPrice: net / kg, netTotal: net });
    return row.id;
  }

  async function dayEnd(date: string, branchId: string, sales: [number, string, number][]) {
    const z = { zNo: 1, receipts: 1, zTotal: 0, cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    await db.insert(s.posDayReports).values({ date, branchId, z, payments: [], ikram: [], source: "asilpos" as const }).onConflictDoNothing();
    for (const [productId, posName, qty] of sales) await db.insert(s.posDailySales).values({ date, branchId, posName, productId, qty, revenue: qty * 100 });
  }

  /** Şubenin açık dönemi */
  const open = async (branchId: string) => {
    const [row] = await db
      .select()
      .from(s.stockLedgerPeriods)
      .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")));
    assert.ok(row, `${branchId}: açık dönem var`);
    return row;
  };
  /** Bu veritabanında danışma kilidini (defter kilidi) bekleyen oturum sayısı en az `n` olana dek bekler (süre değil, durum) */
  async function advisoryWaiters(n: number) {
    for (let i = 0; i < 500; i++) {
      const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock' and wait_event = 'advisory'`;
      if (r.n >= n) return;
      await new Promise((res) => setTimeout(res, 10));
    }
    throw new Error(`danışma kilidini bekleyen ${n} oturum görülmedi`);
  }
  /** Şubenin defter kilidini başka bir işlemde tutar; `release` bırakır */
  async function holdLock(branchId: string, inside?: (tx: Parameters<Parameters<DB["transaction"]>[0]>[0]) => Promise<void>) {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const taken = new Promise<void>((r) => (locked = r));
    const holder = db.transaction(async (tx) => {
      await tx.execute(gate.ledgerBranchLock(branchId));
      locked();
      await held;
      if (inside) await inside(tx);
    });
    await taken;
    return {
      release: async () => {
        release();
        await holder;
      },
    };
  }
  const figures = async () => {
    const out: Record<string, string> = {};
    for (const t of FIGURE_TABLES) out[t] = JSON.stringify([...(await db.execute(sql.raw(`select * from "${t}" order by 1`)))]);
    return out;
  };
  const additions = () => db.select().from(s.stockLedgerOpeningAdditions).orderBy(asc(s.stockLedgerOpeningAdditions.id));

  const ROLLBACK = new Error("geri al");
  /** İşlemde `fn`, sonra geri al (hata `fn`'den geldiyse yukarı iletilir) */
  const rolled = (fn: (tx: postgres.TransactionSql) => Promise<unknown>) =>
    q
      .begin(async (tx) => {
        await fn(tx);
        throw ROLLBACK;
      })
      .catch((e) => {
        if (e !== ROLLBACK) throw e;
      });
  /** Açılışa ekleme kaydı (uygulamanın yazdığı biçim): önceki açılış dönemin bugünkü açılışı */
  const record = (tx: postgres.Sql | postgres.TransactionSql, periodId: number, branchId: string, ids: number[], prev: LedgerOpening, newValue: number) =>
    tx`insert into stock_ledger_opening_additions (period_id, branch_id, ingredient_ids, previous_opening, previous_value, new_value, created_by)
       values (${periodId}, ${branchId}, ${ids}, ${q.json(prev as unknown as postgres.JSONValue)}, ${prev.value}, ${newValue}, 'test')`;
  const setOpening = (tx: postgres.Sql | postgres.TransactionSql, periodId: number, opening: LedgerOpening | null) =>
    tx`update stock_ledger_periods set opening_layers = ${opening === null ? null : q.json(opening as unknown as postgres.JSONValue)} where id = ${periodId}`;

  test("eklemeden önce: çay izlenmiyor; yöneticinin sayfası eklenebilecekleri ve sayılmayanı söyler; Listeye ekle uyarısı yalnız yöneticiye", async () => {
    const view = await reader.loadLedgerView("tuzla", undefined, { seal: true });
    assert.ok(view.untracked.some((u) => u.ingredientId === tea), "çayın hareketleri var ama izlenmiyor");
    assert.ok(!view.lines.some((l) => l.ingredientId === tea), "çay eldeki stokta yok");
    const add = view.addition;
    assert.ok(add, "eklenebilecek kalem durumu var");
    assert.deepEqual(
      add.lines.map((l) => [l.ingredientId, l.qty, l.countUnit]),
      [
        [tea, 200, "KG"],
        [lotus, 0, "ADET"],
      ],
    );
    assert.deepEqual(add.uncounted, [{ ingredientId: jasmine, name: "Yasemin çayı" }]);
    assert.equal(add.periodId, (await open("tuzla")).id);
    close(add.openingValue, frozen.tuzla.value, "açılış değeri donmuşunki");
    // Çay 200 gr, Kasım faturasının 0,3'ünden: 60 ₺
    close(add.value, 60, "eklenecek değer");
    // Hesap sorgusuz: mühür durumunu istemeyen okuyucuda da aynı (Eldeki stok'un "mühür durumu dışında çıktı aynı" kuralı)
    assert.deepEqual((await reader.loadLedgerView("tuzla")).addition, add);
    // Marina'da Kasım'da üç kalem de sayılmadı: eklenecek yok, sayılmayanlar söylenir
    const marina = (await reader.loadLedgerView("marina", undefined, { seal: true })).addition;
    assert.deepEqual(marina?.lines ?? [], []);
    // Sayım tablosunun sırasıyla (sayım grubu: Kahve & çay, sonra Ambalaj)
    assert.deepEqual(marina?.uncounted.map((u) => u.name), ["Kış çayı", "Yasemin çayı", "Lotus bisküvi"]);

    // Stok sayımı › Listeye ekle (sayım kilidinin içindeki denetim): yönetici donmuş açılış ayında uyarı görür, personel görmez
    const note = (await gate.sealedListCheck(db, "admin", "2026-11", "tuzla")).note;
    assert.equal(note, "Bu ay Marina ve Tuzla şubelerinde sürekli stokun dondurulmuş açılışı; kalemi sayınca Eldeki stok'ta Açılışa ekle ile deftere geçirin.");
    assert.deepEqual(await gate.sealedListCheck(db, "staff", "2026-11", "tuzla"), { issue: null, note: null });
    assert.deepEqual(await gate.sealedListCheck(db, "admin", "2026-12", "tuzla"), { issue: null, note: null }, "Aralık donmuş açılış ayı değil");
  });

  test("veritabanı (0137): kayıtsız değişiklik eski iletiyle reddedilir; kayıtla bile yalnız satır eklenir; kayıt yalnız ekleme", async () => {
    const tp = await open("tuzla");
    const old = tp.openingLayers!;
    const view = await reader.loadLedgerView("tuzla", undefined, { seal: true });
    const sheet = (await reader.branchStockModel("tuzla")).stockSheet("2026-11");
    const { openingAddition } = await import("../src/lib/stok-defteri");
    const add = openingAddition(old, sheet);
    const next = withAddition(old, add);
    assert.equal(add.key, view.addition!.key, "ekranın anahtarı sunucunun hesabıyla aynı");
    const ids = add.lines.map((l) => l.ingredientId);

    // Kayıt yok: eski ileti. Oturum ayarı (yeniden mühür izni) da geçmez
    await assert.rejects(rolled((tx) => setOpening(tx, tp.id, next)), dbError(NO_PERMISSION));
    await assert.rejects(
      rolled(async (tx) => {
        await tx`select set_config('stok_defteri.yeniden_muhur', ${String(tp.id)}, true)`;
        await tx`select set_config('stok_defteri.acilis_ekleme', ${String(tp.id)}, true)`;
        await setOpening(tx, tp.id, next);
      }),
      dbError(NO_PERMISSION),
    );
    // Kayıtla olağan ekleme geçer (geri alınır)
    await rolled(async (tx) => {
      await record(tx, tp.id, "tuzla", ids, old, next.value);
      await setOpening(tx, tp.id, next);
    });
    // Kayıtla bile: eski satır değişirse, satır silinirse, öbür alanlar değişirse, değer tutmazsa, var olan kalem yeniden eklenirse,
    // hiç satır eklenmezse, kayıt değişiklikle tutmazsa, açılış boşaltılırsa
    const coffeeLine = old.lines.find((l) => l.ingredientId === coffee)!;
    const cases: [string, LedgerOpening | null, number[], RegExp][] = [
      ["eski satırın miktarı", { ...next, lines: next.lines.map((l) => (l.ingredientId === coffee ? { ...l, qty: l.qty + 1 } : l)) }, ids, OLD_LINES],
      ["eski satırın sırası", { ...next, lines: [...old.lines].reverse().concat(add.lines) }, ids, OLD_LINES],
      ["eski satır silindi", { ...next, lines: next.lines.filter((l) => l.ingredientId !== cups) }, ids, OLD_LINES],
      ["izlenmeyenler", { ...next, extras: [...next.extras, { name: "Peçete", unit: "ADET", qty: 1, value: 5, reason: "listede-yok" as const }] }, ids, OTHER_FIELDS],
      ["ay", { ...next, month: "2026-10" }, ids, OTHER_FIELDS],
      ["değer", { ...next, value: next.value + 1 }, ids, VALUE],
      ["var olan kalem", { ...old, lines: [...old.lines, coffeeLine], value: old.value + coffeeLine.value }, [coffee], DUPLICATE],
      ["aynı kalem iki kez", { ...next, lines: [...next.lines, add.lines[0]], value: next.value + add.lines[0].value }, [...ids, add.lines[0].ingredientId], DUPLICATE],
      ["satır eklenmedi (yalnız değer)", { ...old, value: old.value + 1 }, ids, NOTHING_ADDED],
      ["kayıt tutmuyor", next, [tea], RECORD_MISMATCH],
      ["boşaltma", null, ids, EMPTIED],
    ];
    for (const [label, opening, recordIds, re] of cases) {
      await assert.rejects(
        rolled(async (tx) => {
          await record(tx, tp.id, "tuzla", recordIds, old, opening?.value ?? old.value);
          await setOpening(tx, tp.id, opening);
        }),
        dbError(re),
        label,
      );
    }
    // Eklenen satırın kendisi (kayıt ve açılışın değeri tutsa bile): kimlik, kütük, su ve buz, eksi, katmanlarla tutmayan değer
    // ya da miktar. Tutarlı satır olarak çayın satırı Yasemin'in kimliğiyle (Yasemin açılışta yok)
    const teaAdd = add.lines.find((l) => l.ingredientId === tea)!;
    const base: OpeningLine = { ...teaAdd, ingredientId: jasmine, name: "Yasemin çayı" };
    assert.equal(base.layers.length, 1, "çayın tek katmanı (son fiyat)");
    const lineCases: [string, unknown, number[], RegExp][] = [
      ["kesirli kimlik", { ...base, ingredientId: 1.5 }, [jasmine], NO_INGREDIENT],
      ["metin kimlik", { ...base, ingredientId: "12" }, [jasmine], NO_INGREDIENT],
      ["kütükte olmayan malzeme", { ...base, ingredientId: 999_999 }, [999_999], NOT_IN_CATALOG],
      ["eksi değer", { ...base, qty: 0, layers: [], value: -50 }, [jasmine], LINE],
      ["maliyeti değere girmeyen katman", { ...base, qty: 1000, value: 0, layers: [{ ...base.layers[0], qty: 1000, unitCost: 1000 }] }, [jasmine], LINE],
      ["katmansız değer", { ...base, qty: 0, layers: [], value: 1_000_000 }, [jasmine], LINE],
      ["katmanlar dizi değil", { ...base, layers: "x" }, [jasmine], LINE],
      ["katman nesne değil", { ...base, layers: [5] }, [jasmine], LINE],
      ["katmanlar satırın miktarını tutmuyor", { ...base, qty: base.qty + 100 }, [jasmine], LINE],
      ["eksi miktarlı katman", { ...base, qty: -base.qty, layers: [{ ...base.layers[0], qty: -base.layers[0].qty, unitCost: -base.layers[0].unitCost }] }, [jasmine], LINE],
      ["değer metin", { ...base, value: String(base.value) }, [jasmine], LINE],
    ];
    for (const [label, line, recordIds, re] of lineCases) {
      const value = typeof (line as { value?: unknown }).value === "number" ? (line as { value: number }).value : 0;
      const opening = { ...old, lines: [...old.lines, line as OpeningLine], value: old.value + value };
      await assert.rejects(
        rolled(async (tx) => {
          await record(tx, tp.id, "tuzla", recordIds, old, opening.value);
          await setOpening(tx, tp.id, opening);
        }),
        dbError(re),
        label,
      );
    }
    // Tutarlı satır, Yasemin Kasım'da Tuzla'da sayılmadığı için geçmez; Marina'da sayılması da geçmez, başka miktarla sayılması
    // da. Tuzla'da aynı miktarla (0,2 KG) sayılınca geçer (hepsi geri alınır); aynı satır, malzeme su ve buz olunca geçmez
    const withJasmine = withAddition(old, { lines: [base], value: base.value });
    const countJasmine = (tx: postgres.TransactionSql, branchId: string, qty: number) =>
      tx`insert into stock_counts (month, branch_id, ingredient_id, qty, factor, counted_by) values ('2026-11', ${branchId}, ${jasmine}, ${qty}, 1000, 'test')`;
    for (const [label, branchId, qty] of [["sayılmadı", null, 0], ["öbür şubede sayıldı", "marina", 0.2], ["başka miktarla", "tuzla", 0.3]] as const) {
      await assert.rejects(
        rolled(async (tx) => {
          if (branchId) await countJasmine(tx, branchId, qty);
          await record(tx, tp.id, "tuzla", [jasmine], old, withJasmine.value);
          await setOpening(tx, tp.id, withJasmine);
        }),
        dbError(NOT_COUNTED),
        label,
      );
    }
    await rolled(async (tx) => {
      await countJasmine(tx, "tuzla", 0.2);
      await record(tx, tp.id, "tuzla", [jasmine], old, withJasmine.value);
      await setOpening(tx, tp.id, withJasmine);
    });
    await assert.rejects(
      rolled(async (tx) => {
        await tx`update ingredients set price_source = 'water' where id = ${jasmine}`;
        await record(tx, tp.id, "tuzla", [jasmine], old, withJasmine.value);
        await setOpening(tx, tp.id, withJasmine);
      }),
      dbError(NOT_IN_CATALOG),
      "su ve buz",
    );

    // Kaydın yeni değeri açılışınkiyle tutmazsa
    await assert.rejects(
      rolled(async (tx) => {
        await record(tx, tp.id, "tuzla", ids, old, next.value + 5);
        await setOpening(tx, tp.id, next);
      }),
      dbError(RECORD_MISMATCH),
    );

    // Kayıt: önceki açılış bugünkü değilse, durdurulmuş ya da kesinleşmemiş dönemde, başka şubenin adıyla yazılmaz
    await assert.rejects(rolled((tx) => record(tx, tp.id, "tuzla", ids, next, next.value)), dbError(RECORD_PREVIOUS));
    await assert.rejects(
      rolled(
        (tx) => tx`insert into stock_ledger_opening_additions (period_id, branch_id, ingredient_ids, previous_opening, previous_value, new_value)
                   values (${tp.id}, 'tuzla', ${ids}, ${q.json(old as unknown as postgres.JSONValue)}, ${old.value + 1}, ${next.value})`,
      ),
      dbError(RECORD_PREVIOUS),
      "önceki değer önceki açılışınki değil",
    );
    await assert.rejects(rolled((tx) => record(tx, tp.id, "marina", ids, old, next.value)), dbError(RECORD_PERIOD));
    // Kesinleşmemiş açılış: laffogato.net'te (kasasız; yalnız veritabanı) önceki işlemde açılmış dönem
    const [unfrozen] = await q<{ id: number }[]>`insert into stock_ledger_periods (branch_id, opening_count_month, starts_on, status, created_by) values ('online', '2026-11', '2026-12-01', 'acik', 'test') returning id`;
    await assert.rejects(rolled((tx) => record(tx, unfrozen.id, "online", ids, old, next.value)), dbError(RECORD_PERIOD));

    // Durdurulmuş dönem (durdurma aynı işlemde): kayıt yazılmaz
    await assert.rejects(
      rolled(async (tx) => {
        await tx`update stock_ledger_periods set status = 'durduruldu', stopped_at = now(), stopped_by = 'test' where id = ${unfrozen.id}`;
        await record(tx, unfrozen.id, "online", ids, old, next.value);
      }),
      dbError(RECORD_PERIOD),
      "durdurulmuş dönem",
    );

    // Kayıt bir değişikliğin kaydıdır: açılış değişmeden kalan kayıt işlem biterken reddedilir (Marina: hiçbir şey yazılmaz);
    // bir işlemde dönem başına tek kayıt
    const mp = await open("marina");
    const marinaNext = withAddition(mp.openingLayers!, { lines: add.lines, value: add.value });
    await assert.rejects(record(q, mp.id, "marina", ids, mp.openingLayers!, marinaNext.value), dbError(STRAY), "başıboş kayıt (tek komutluk işlem)");
    await assert.rejects(
      q.begin(async (tx) => {
        await record(tx, mp.id, "marina", ids, mp.openingLayers!, marinaNext.value);
      }),
      dbError(STRAY),
      "başıboş kayıt (işlem)",
    );
    await assert.rejects(
      rolled(async (tx) => {
        await record(tx, mp.id, "marina", [tea], mp.openingLayers!, marinaNext.value);
        await record(tx, mp.id, "marina", ids, mp.openingLayers!, marinaNext.value);
      }),
      dbError(ONE_PER_TX),
      "işlemde iki kayıt",
    );
    assert.equal((await additions()).length, 0, "kayıt yazılmadı");
    // Kaydın işlem kimliği elle verilemez: tetik yazar
    await assert.rejects(
      rolled(async (tx) => {
        const [{ now }] = await tx<{ now: string }[]>`select txid_current()::text as now`;
        await tx`insert into stock_ledger_opening_additions (period_id, branch_id, ingredient_ids, previous_opening, previous_value, new_value, created_txid)
                 values (${mp.id}, 'marina', ${ids}, ${q.json(mp.openingLayers as unknown as postgres.JSONValue)}, ${mp.openingLayers!.value}, 2, ${Number(now) + 1})`;
        const [r] = await tx<{ ok: boolean }[]>`select bool_and(created_txid = txid_current()) as ok from stock_ledger_opening_additions where period_id = ${mp.id} and created_txid >= ${Number(now)}`;
        assert.equal(r.ok, true, "işlem kimliği tetikten");
        // Ekleme yalnız bu işlemin kaydına dayanır: bu kaydın yeni değeri (2) tutmaz (kalemler Marina'da da aynı miktarla sayılmış olsa bile)
        for (const l of add.lines)
          await tx`insert into stock_counts (month, branch_id, ingredient_id, qty, factor, counted_by) values ('2026-11', 'marina', ${l.ingredientId}, ${l.qty / l.factor}, ${l.factor}, 'test')`;
        await setOpening(tx, mp.id, marinaNext);
      }),
      dbError(RECORD_MISMATCH),
    );
    assert.deepEqual((await open("marina")).openingLayers, frozen.marina, "Marina'nın açılışı değişmedi");

    // Geri yükleme: aynı işlemde eklenen dönemin kaydı kuralsız yazılır (eski biçim, durum ne olursa olsun)
    await rolled(async (tx) => {
      await tx`delete from stock_ledger_opening_additions where false`;
      const [p] = await tx<{ id: number }[]>`insert into stock_ledger_periods (branch_id, opening_count_month, starts_on, status, closing_count_month, opening_layers, summary, seal_inputs, sealed_at, created_by)
        values ('online', '2027-02', '2027-03-01', 'muhurlu', '2027-03', ${q.json(old as unknown as postgres.JSONValue)}, '{"eski":true}'::jsonb, '{"version":1}'::jsonb, now(), 'test') returning id`;
      await record(tx, p.id, "online", ids, next, 1);
      // İşlemin sonundaki denetim kuyruğa girmedi: geri yüklemenin aynı işlemdeki sonraki göçleri tabloyu değiştirebilir
      await tx`alter table stock_ledger_opening_additions add column deneme integer`;
    });
    assert.equal((await additions()).filter((r) => r.periodId === tp.id).length, 0, "Tuzla'ya kalıcı kayıt yazılmadı");
    assert.deepEqual((await open("tuzla")).openingLayers, frozen.tuzla, "Tuzla'nın açılışı değişmedi");
  });

  test("eylem: yalnız yönetici, ekranın anahtarıyla; yalnız ekler, kayıt ve işlem geçmişi; çayın Aralık hareketleri kendiliğinden işler; Marina ve rakamlar değişmez", async () => {
    const view = await reader.loadLedgerView("tuzla", undefined, { seal: true });
    const state = view.addition!;
    const marinaBefore = await open("marina");
    const figuresBefore = await figures();

    who.role = "staff";
    const denied = await actions.addToStockLedgerOpening({ branchId: "tuzla", periodId: state.periodId, key: state.key });
    assert.equal(denied.ok, false, "personel ekleyemez");
    who.role = "admin";
    const stale = await actions.addToStockLedgerOpening({ branchId: "tuzla", periodId: state.periodId, key: "[]" });
    assert.equal(stale.ok, false);
    assert.match(!stale.ok ? stale.error : "", /ekrandakinden farklı/);
    const wrongPeriod = await actions.addToStockLedgerOpening({ branchId: "tuzla", periodId: marinaBefore.id, key: state.key });
    assert.equal(wrongPeriod.ok, false, "başka şubenin dönemi");
    assert.deepEqual((await open("tuzla")).openingLayers, frozen.tuzla, "hiçbir şey yazılmadı");

    const res = await actions.addToStockLedgerOpening({ branchId: "tuzla", periodId: state.periodId, key: state.key });
    assert.equal(res.ok, true, !res.ok ? res.error : "");
    assert.equal(res.ok && res.data.count, 2);

    const tp = await open("tuzla");
    const opening = tp.openingLayers!;
    assert.deepEqual(opening.lines.slice(0, frozen.tuzla.lines.length), frozen.tuzla.lines, "eski satırlar bit bit aynı");
    assert.deepEqual(
      opening.lines.slice(frozen.tuzla.lines.length).map((l) => l.ingredientId),
      [tea, lotus],
    );
    assert.deepEqual(opening.extras, frozen.tuzla.extras, "izlenmeyenler aynı");
    close(opening.value, frozen.tuzla.value + 60, "açılış değeri eklenenler kadar arttı");
    const [rec] = (await additions()).filter((r) => r.periodId === tp.id);
    assert.ok(rec, "ekleme kaydı yazıldı");
    assert.deepEqual([rec.branchId, [...rec.ingredientIds].sort((a, b) => a - b), rec.createdBy], ["tuzla", [tea, lotus].sort((a, b) => a - b), "Yönetici"]);
    assert.deepEqual(rec.previousOpening, frozen.tuzla, "önceki açılış saklandı");
    close(rec.previousValue, frozen.tuzla.value, "önceki değer");
    close(rec.newValue, opening.value, "yeni değer");
    const [log] = await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1);
    assert.equal(log.action, "Sürekli stok açılışına kalem eklendi");
    assert.match(log.detail ?? "", /^Tuzla · Kasım 2026 açılışı: Kış çayı, Lotus bisküvi\. 2 kalem açılışa eklendi; açılış /);
    assert.equal(log.branchId, "tuzla");

    // Önceki işlemin kaydı yeni bir değişikliğe izin vermez (Yasemin'i kayıtsız eklemek); kayıt değişmez ve silinmez
    const jasmineLine: OpeningLine = { ...opening.lines.find((l) => l.ingredientId === tea)!, ingredientId: jasmine, name: "Yasemin çayı" };
    await assert.rejects(setOpening(q, tp.id, withAddition(opening, { lines: [jasmineLine], value: jasmineLine.value })), dbError(NO_PERMISSION), "önceki işlemin kaydı");
    await assert.rejects(q`update stock_ledger_opening_additions set created_by = 'başkası' where id = ${rec.id}`, dbError(RECORD_FIXED));
    await assert.rejects(q`delete from stock_ledger_opening_additions where id = ${rec.id}`, dbError(RECORD_FIXED));

    // Hareketler kaynaktan: 200 + 300 (mal girişi) + 1000 (fatura) − 50 (satış) − 2,5 (satışın ayın fire oranıyla firesi)
    // − 20 (zayi) = 1427,5 gr
    const after = await reader.loadLedgerView("tuzla", undefined, { seal: true });
    const teaLine = after.lines.find((l) => l.ingredientId === tea);
    assert.ok(teaLine, "çay eldeki stokta");
    assert.equal(teaLine.openingCountQty, 0.2);
    close(teaLine.qty, 1427.5, "çayın eldeki miktarı");
    assert.deepEqual(
      [...new Set(teaLine.moves.map((m) => m.kind))].sort(),
      ["baslangic", "fatura", "fire", "giris", "satis", "zayi"],
      "mal girişi, fatura, satış ve zayi işledi",
    );
    assert.ok(!after.untracked.some((u) => u.ingredientId === tea), "çay izlenmeyenlerden çıktı");
    assert.equal(after.lines.find((l) => l.ingredientId === lotus)?.qty, 0, "Lotus 0 ile izleniyor");
    assert.deepEqual(after.addition?.lines ?? [], [], "eklenecek kalmadı");
    assert.deepEqual(after.addition?.uncounted.map((u) => u.name), ["Yasemin çayı"]);

    // Marina ve rakam üreten tablolar değişmedi; ikinci basış bir şey yazmaz
    assert.deepEqual(await open("marina"), marinaBefore, "Marina'nın dönemi aynı");
    assert.deepEqual(await figures(), figuresBefore, "rakam üreten tablolar aynı");
    const again = await core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: tp.id, expectKey: state.key });
    assert.equal(again.status, "yok", "aynı ekranla ikinci basış");
    assert.equal((await core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: tp.id })).status, "yok", "eklenecek kalmadı");
    assert.equal((await additions()).filter((r) => r.periodId === tp.id).length, 1, "tek kayıt");
  });

  test("eşzamanlılık: kilit süresi; hesaptan sonra sayım kaydedilirse ya da açılış değişirse yazmaz; yanıt koparsa yazıldığı okunur", async () => {
    // Yönetici Yasemin'i sayar (0,05 KG)
    await db.insert(s.stockCounts).values({ month: "2026-11", branchId: "tuzla", ingredientId: jasmine, qty: 0.05, factor: 1000, countedBy: "Yönetici" });
    const tp = await open("tuzla");
    const before = tp.openingLayers!;
    const key = (await reader.loadLedgerView("tuzla", undefined, { seal: true })).addition!.key;

    // (a) Kilit tutulurken süre sınırı: "biraz sonra"
    const h1 = await holdLock("tuzla");
    const busy = await core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: tp.id, expectKey: key, lockWaitMs: 200 });
    await h1.release();
    assert.deepEqual(busy, { status: "bekliyor", reason: core.LEDGER_BUSY_TEXT });

    // (b) Hesaptan sonra, kilitten önce sayım kaydedildi (çekirdek 10 → 10,5 KG): yazmaz
    const h2 = await holdLock("tuzla");
    const counted = core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: tp.id, expectKey: key });
    await advisoryWaiters(1);
    await db.update(s.stockCounts).set({ qty: 10.5 }).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.branchId, "tuzla"), eq(s.stockCounts.ingredientId, coffee)));
    await h2.release();
    assert.deepEqual(await counted, { status: "bekliyor", reason: core.COUNT_CHANGED_TEXT });
    await db.update(s.stockCounts).set({ qty: 10 }).where(and(eq(s.stockCounts.month, "2026-11"), eq(s.stockCounts.branchId, "tuzla"), eq(s.stockCounts.ingredientId, coffee)));
    assert.deepEqual((await open("tuzla")).openingLayers, before, "yazılmadı");

    // (c) Hesaptan sonra açılış başka bir eklemeyle değişti (kilidi tutan işlem Yasemin'i ekler): yazmaz
    const sheet = (await reader.branchStockModel("tuzla")).stockSheet("2026-11");
    const { openingAddition } = await import("../src/lib/stok-defteri");
    const add = openingAddition(before, sheet);
    const next = withAddition(before, add);
    const h3 = await holdLock("tuzla", async (tx) => {
      await tx.insert(s.stockLedgerOpeningAdditions).values({ periodId: tp.id, branchId: "tuzla", ingredientIds: [jasmine], previousOpening: before, previousValue: before.value, newValue: next.value, createdBy: "öbür sekme" });
      await tx.update(s.stockLedgerPeriods).set({ openingLayers: next }).where(eq(s.stockLedgerPeriods.id, tp.id));
    });
    const raced = core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: tp.id, expectKey: key });
    await advisoryWaiters(1);
    await h3.release();
    const r = await raced;
    assert.equal(r.status, "bekliyor");
    assert.match(r.status === "bekliyor" ? r.reason : "", /açılış bu arada değişti/);
    assert.deepEqual((await open("tuzla")).openingLayers, next, "öbür sekmenin eklemesi duruyor, ikinci kez eklenmedi");
    assert.equal((await additions()).filter((x) => x.periodId === tp.id).length, 2);

    // (d) Yönetici Kasım listesine Papatya çayını ekleyip sayar (0,1 KG). İşlem yazmadan düşerse sade hata, hiçbir şey yazılmaz;
    // yazdıktan sonra yanıt koparsa (COMMIT'in yanıtı gelmedi) açılış yeniden okunur ve başarı sayılır
    [{ id: chamomile }] = await db
      .insert(s.ingredients)
      .values({ name: "Papatya çayı", category: "Kahve", unit: "gr", packagePrice: 800, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 7, countFrom: "2026-11" })
      .returning({ id: s.ingredients.id });
    await db.insert(s.stockCounts).values({ month: "2026-11", branchId: "tuzla", ingredientId: chamomile, qty: 0.1, factor: 1000, countedBy: "Yönetici" });
    const quiet = [mock.method(console, "error", () => {}), mock.method(console, "warn", () => {})];
    try {
      const failing = Object.create(db) as DB;
      failing.transaction = (() => Promise.reject(new Error("bağlantı koptu (deneme)"))) as DB["transaction"];
      await assert.rejects(core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: tp.id, db: failing }), /Açılışa ekleme yazılamadı; ayrıntı sunucu kaydında\./);
      assert.deepEqual((await open("tuzla")).openingLayers, next, "yazılmadı");
      const dropped = Object.create(db) as DB;
      dropped.transaction = (async (fn: Parameters<DB["transaction"]>[0]) => {
        await db.transaction(fn);
        throw new Error("COMMIT'in yanıtı koptu (deneme)");
      }) as DB["transaction"];
      const res = await core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: tp.id, db: dropped });
      assert.equal(res.status, "eklendi", "yazıldığı okundu: başarı");
      assert.deepEqual(res.status === "eklendi" ? res.added : null, [{ ingredientId: chamomile, name: "Papatya çayı" }]);
    } finally {
      for (const m of quiet) m.mock.restore();
    }
    const after = (await open("tuzla")).openingLayers!;
    assert.deepEqual(after.lines.slice(0, next.lines.length), next.lines);
    assert.deepEqual(
      after.lines.slice(next.lines.length).map((l) => l.ingredientId),
      [chamomile],
    );
    assert.equal((await additions()).filter((x) => x.periodId === tp.id).length, 3, "tek kayıt daha");
  });

  test("mühür uyumu: eklenmiş açılışla mühür çayı izler; sonraki dönemin açılışına ekleme reddedilir, kalemi Yeniden mühürle geçirir", async () => {
    // Aralık sayımı (Tuzla, tam): çekirdek 9,5 KG, bardak 220, çay 1,4 KG, Lotus 12, Yasemin 0,05 KG, Papatya 0,1 KG
    const count = (ingredientId: number, qty: number, factor: number) => ({ month: "2026-12", branchId: "tuzla", ingredientId, qty, factor, countedBy: "Ayşe" });
    await db.insert(s.stockCounts).values([count(coffee, 9.5, 1000), count(cups, 220, 1), count(tea, 1.4, 1000), count(lotus, 12, 1), count(jasmine, 0.05, 1000), count(chamomile, 0.1, 1000)]);
    at("2027-01-01T12:00:00+03:00");
    const p1 = await open("tuzla");
    const sealed = await actions.sealStockLedger({ branchId: "tuzla", periodId: p1.id, closingMonth: "2026-12" });
    assert.equal(sealed.ok, true, !sealed.ok ? sealed.error : "");
    const [row] = await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, p1.id));
    assert.equal(row.status, "muhurlu");
    assert.deepEqual(row.openingLayers, p1.openingLayers, "mühür eklenmiş açılışı olduğu gibi saklar");
    const summary = row.summary as LedgerSealSummary;
    close(summary.totals.openingValue, p1.openingLayers!.value, "özetin açılış değeri eklenmişinki");
    const teaLine = summary.lines.find((l) => l.ingredientId === tea);
    assert.ok(teaLine, "çay izlenen kalem");
    assert.deepEqual(
      Object.fromEntries(Object.entries(teaLine.kinds).map(([k, v]) => [k, v!.qty])),
      { giris: 300, fatura: 1000, satis: -50, fire: -2.5, zayi: -20 },
    );
    close(teaLine.expected.qty, 1427.5, "çayın beklenen miktarı");
    close(teaLine.diff!.qty, -27.5, "çayın sayım farkı");
    assert.ok(!summary.untracked.some((u) => u.ingredientId === tea), "çay izlenmeyenlerde değil");
    // Saklı satırlar özetle tutar (çay dahil)
    const moves = await db.select().from(s.stockLedgerMoves).where(eq(s.stockLedgerMoves.periodId, p1.id));
    for (const l of summary.lines) {
      const mine = moves.filter((m) => m.ingredientId === l.ingredientId);
      close(mine.reduce((a, m) => a + m.qty, 0), l.closing.qty, `${l.name}: saklı satırlar = kapanış (miktar)`, 1e-9);
      close(mine.reduce((a, m) => a + m.value, 0), l.closing.value, `${l.name}: saklı satırlar = kapanış (değer)`, 1e-9);
    }

    // Yönetici Aralık sayımına mühürden sonra Ihlamur'u ekleyip sayar: Ocak döneminin (önceli mühürlü) açılışında yok
    const [{ id: linden }] = await db
      .insert(s.ingredients)
      .values({ name: "Ihlamur çayı", category: "Kahve", unit: "gr", packagePrice: 500, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 6, countFrom: "2026-12" })
      .returning({ id: s.ingredients.id });
    await db.insert(s.stockCounts).values(count(linden, 0.2, 1000));
    const p2 = await open("tuzla");
    assert.equal(p2.openingCountMonth, "2026-12");
    assert.ok(!p2.openingLayers!.lines.some((l) => l.ingredientId === linden), "Ihlamur Ocak açılışında yok");
    const view = await reader.loadLedgerView("tuzla", undefined, { seal: true });
    assert.equal(view.addition, null, "önceli mühürlü dönemde Açılışa ekle yok");
    assert.ok(view.reseal?.changes.some((c) => c.ingredientId === linden && !c.tracked), "Yeniden mühürle kartı Ihlamur'u gösterir");
    // Uygulama ve veritabanı reddeder
    assert.deepEqual(await core.addToLedgerOpening("tuzla", { by: "Yönetici", periodId: p2.id }), { status: "yok", reason: OPENING_ADD_SEALED_TEXT });
    const sheet = (await reader.branchStockModel("tuzla")).stockSheet("2026-12");
    const { openingAddition } = await import("../src/lib/stok-defteri");
    const add = openingAddition(p2.openingLayers!, sheet);
    assert.deepEqual(
      add.lines.map((l) => l.ingredientId),
      [linden],
    );
    const next = withAddition(p2.openingLayers!, add);
    await assert.rejects(rolled((tx) => record(tx, p2.id, "tuzla", [linden], p2.openingLayers!, next.value)), dbError(SEALED_BEFORE));
    await assert.rejects(rolled((tx) => setOpening(tx, p2.id, next)), dbError(NO_PERMISSION));
    // Mühürlü dönemin kaydı da reddedilir
    await assert.rejects(rolled((tx) => record(tx, p1.id, "tuzla", [linden], p1.openingLayers!, 1)), dbError(RECORD_PERIOD));
    // Liste uyarısı: Aralık artık Tuzla'nın donmuş açılışı ama önceli mühürlü (Yeniden mühürle yolu): Açılışa ekle önerilmez
    const note = (await gate.sealedListCheck(db, "admin", "2026-12", "tuzla")).note ?? "";
    assert.doesNotMatch(note, /Açılışa ekle/);

    // Yeniden mühür Ihlamur'u Ocak açılışına geçirir; P1'in eklenmiş açılışı değişmez
    const resealed = await actions.resealStockLedger({ branchId: "tuzla", periodId: p1.id, key: view.reseal!.key });
    assert.equal(resealed.ok, true, !resealed.ok ? resealed.error : "");
    assert.ok((await open("tuzla")).openingLayers!.lines.some((l) => l.ingredientId === linden), "Ihlamur Ocak açılışında");
    const [row2] = await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, p1.id));
    assert.deepEqual(row2.openingLayers, p1.openingLayers, "mühürlü dönemin eklenmiş açılışı aynı");
    assert.ok((row2.summary as LedgerSealSummary).lines.some((l) => l.ingredientId === tea), "yeniden mühürden sonra da çay izlenen kalem");
  });

  test("Listede olmayanlar ikizi: Marina'nın açılışında izlenmeyen olarak duran kalem listeye alınıp sayılsa da eklenmez (iki kez sayılmaz)", async () => {
    // Yönetici Kasım listesine peçete kolisini ekler (Stok sayımı'nın ikiz uyarısı: miktarı yeni satıra yazıp ek kalemi kaldırır).
    // Ad farklı yazılmış (büyük harf, çift boşluk): sayımın ad anahtarı aynı
    at("2027-01-02T10:00:00+03:00");
    const [{ id: napkin }] = await db
      .insert(s.ingredients)
      .values({ name: "Peçete  KOLİSİ", category: "Ambalaj", unit: "adet", packagePrice: 150, packageSize: 1, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 8, countFrom: "2026-11" })
      .returning({ id: s.ingredients.id });
    await db.insert(s.stockCounts).values({ month: "2026-11", branchId: "marina", ingredientId: napkin, qty: 2, factor: 1, countedBy: "Yönetici" });
    await db.delete(s.stockExtras).where(and(eq(s.stockExtras.month, "2026-11"), eq(s.stockExtras.branchId, "marina")));
    const mp = await open("marina");
    assert.ok(mp.openingLayers!.extras.some((e) => e.name === "Peçete kolisi" && e.reason === "listede-yok"), "açılışta izlenmeyen");
    assert.deepEqual(mp.openingLayers, frozen.marina, "Marina'nın açılışı donduğu gibi");

    const view = await reader.loadLedgerView("marina", undefined, { seal: true });
    const state = view.addition!;
    assert.ok(!state.lines.some((l) => l.ingredientId === napkin), "eklenecekler arasında değil");
    assert.deepEqual(state.skipped, [{ ingredientId: napkin, name: "Peçete  KOLİSİ", reason: "listede-yok" }]);
    assert.match(untrackedNoticeText({ untracked: view.untracked, addition: state }), /Peçete {2}KOLİSİ \(Listede olmayanlar'da\) açılışta izlenmeyenler arasında aynı adla duruyor; değeri açılışta olduğu için eklenmez/);
    // Marina'da Kasım'da başka sayılan yeni kalem yok: eklenecek yok
    assert.deepEqual(await core.addToLedgerOpening("marina", { by: "Yönetici", periodId: mp.id }), { status: "yok", reason: OPENING_ADD_NOTHING_TEXT });

    // Veritabanı da reddeder: satır tutarlı (sayım tablosundan), kayıt tutuyor; ad anahtarı izlenmeyenlerle aynı
    const sheet = (await reader.branchStockModel("marina")).stockSheet("2026-11");
    const line = openingFromSheet(sheet, mp.startsOn).lines.find((l) => l.ingredientId === napkin)!;
    assert.ok(line && line.value > 0, "peçetenin satırı");
    const twin = withAddition(mp.openingLayers!, { lines: [line], value: line.value });
    await assert.rejects(
      rolled(async (tx) => {
        await record(tx, mp.id, "marina", [napkin], mp.openingLayers!, twin.value);
        await setOpening(tx, mp.id, twin);
      }),
      dbError(TWIN),
    );
    // Aynı satır başka adla (ikiz değil) geçerdi: ret yalnız addan
    await rolled(async (tx) => {
      const other = { ...line, name: "Peçete (yeni)" };
      const next = withAddition(mp.openingLayers!, { lines: [other], value: other.value });
      await record(tx, mp.id, "marina", [napkin], mp.openingLayers!, next.value);
      await setOpening(tx, mp.id, next);
    });
    assert.deepEqual((await open("marina")).openingLayers, frozen.marina, "Marina'nın açılışı değişmedi");
  });

  test("geri yükleme: açılışa ekleme kayıtlı yedek boş veritabanına yüklenir; satırlar aynı, tetikler hedefte çalışır", async () => {
    const { writeBackupFile, ident } = await import("../src/server/backup/core");
    const { readBackupFile, restoreBackup } = await import("../src/server/backup/restore");
    const fingerprint = async (c: postgres.Sql, table: string) => {
      const [r] = await c.unsafe<{ n: number; md5: string }[]>(
        `SELECT count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(t) - 'created_txid')::text, '|' ORDER BY t.id), '')) AS md5 FROM public.${ident(table)} t`,
      );
      return `${r.n}:${r.md5}`;
    };
    const TABLES = ["stock_ledger_periods", "stock_ledger_reseals", "stock_ledger_opening_additions"];
    const src = db.$client;
    const want = await Promise.all(TABLES.map((t) => fingerprint(src, t)));
    assert.equal((await additions()).length, 3, "Tuzla'nın üç eklemesi");
    const dir = mkdtempSync(join(tmpdir(), "laf-acilis-ekle-"));
    const targetUrl = new URL(SERVER_URL!);
    targetUrl.pathname = `/${RESTORE_DB}`;
    const target = (await import("../src/server/db")).createDb(targetUrl.href, 1).$client;
    const log = console.log;
    try {
      const file = join(dir, "yedek.jsonl.gz");
      await writeBackupFile(src, file, { documents: true, createdBy: "test", app: "test" });
      const backup = await readBackupFile(file);
      console.log = () => {};
      await restoreBackup(target, backup, { wipe: false });
      console.log = log;
      assert.deepEqual(await Promise.all(TABLES.map((t) => fingerprint(target, t))), want, "satırlar aynı");
      // Hedefte kurallar çalışır: kayıt değişmez, başıboş kayıt yazılmaz, kayıtsız ekleme olmaz
      await assert.rejects(target`delete from stock_ledger_opening_additions`, dbError(RECORD_FIXED));
      const [mp] = await target<{ id: number }[]>`select id from stock_ledger_periods where branch_id = 'marina' and status = 'acik'`;
      await assert.rejects(
        target`insert into stock_ledger_opening_additions (period_id, branch_id, ingredient_ids, previous_opening, previous_value, new_value, created_by)
               select id, 'marina', array[${tea}::integer], opening_layers, (opening_layers ->> 'value')::float8, 1, 'test' from stock_ledger_periods where id = ${mp.id}`,
        dbError(STRAY),
      );
      await assert.rejects(
        target`update stock_ledger_periods set opening_layers = jsonb_set(opening_layers, '{value}', to_jsonb((opening_layers->>'value')::float8 + 1)) where id = ${mp.id}`,
        dbError(NO_PERMISSION),
      );
    } finally {
      console.log = log;
      await target.end();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
