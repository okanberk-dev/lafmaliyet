// AsilPOS'ta şirket kartıyla girilen harcamalar (AsilPOS 0.35.0, 6 Aralık 2026; sahibin isteği "harcamaya kredi kartı da
// ekle, kasadaki şirket kartı yaz"), gerçek Postgres'te:
// - gövdenin `companyCardExpenses`'ı Aylık harcamalar'a "Kart" ödemesiyle, kimlikle yazılır; Kasadan çıkanlar'a HİÇ girmez,
//   otomatik Kasa raporunun "Gün içinde çıkan"ı ve nakdi değişmez (nakit harcama eskisi gibi satır olur);
// - yeniden gönderim eklemez; panelde düzeltilen kategori ve açıklama kalır; tutar değişirse güncellenir; listede olmayan
//   günün kaydı kalkar; alanı taşımayan gövde (eski AsilPOS ya da kart harcaması yok) kayıtlara dokunmaz;
// - kategorisiz ya da panelde olmayan kategorideki harcama yazılmaz (işlem geçmişine yazılır);
// - sayılmayan günde (geçiş gününden önce) yazılmaz, yazılmış olanlar kalkar;
// - kaydın tutarı, günü ve şubesi panelde değişmez, kayıt silinmez ve borca bağlanmaz;
// - Aylık harcamalar'ın uyarısı (loadUnwrittenCardExpenses): ayın yazılamamış kart harcamaları, yalnız sayılan günden;
//   yazılmış olan ve deneme günü sayılmaz, toplamlar değişmez.
//
// Test kendi geçici veritabanını açar (SIRKET_KARTI_TEST_DATABASE_URL'in sunucusunda), migration'ları uygular, sonunda
// siler. Değişken verilmezse atlanır.
// Çalıştırma: SIRKET_KARTI_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/asilpos-sirket-karti-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, isNotNull } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedHeaders } from "../src/lib/karaoke/signature";
import { ASILPOS_CARD_TEXT } from "../src/lib/asilpos/card-expenses";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { ASILPOS_SUBE, seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.SIRKET_KARTI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sirket_karti_${process.pid}`;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const GUN = new URL("https://ladmin.laffogato.net/api/pos/gun");
/** Marina'nın geçiş günü; 19 Kasım deneme günüdür (sayılmaz) */
const SWITCH = "2026-11-20";
const NOW = new Date("2026-11-28T12:00:00+03:00");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const ulid = (tag: string) => `01M9${tag}`.padEnd(26, "0");

describe("şirket kartı harcamaları: veritabanında", { skip: !SERVER_URL && "SIRKET_KARTI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let status: typeof import("../src/server/asilpos/status");
  let gunSonu: typeof import("../src/server/asilpos/gun-sonu");
  let expenses: typeof import("../src/server/actions/expenses");
  let cardExp: typeof import("../src/server/asilpos/card-expenses");
  let cats = { diger: 0, bakim: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "sirket-karti-testi-icin-en-az-otuz-iki-karakter", ASILPOS_SYNC_SECRET: SECRET });
    delete process.env.KARAOKE_SYNC_SECRET;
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
    const [a] = await db.insert(s.users).values({ email: "sirket-karti-yonetici@ornek.com", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const user = async () => ({ ...a, role: "admin" as const, branchId: null });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: user, requireAdmin: user, getCurrentUser: user });
    const byName = async (name: string) => (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, name)))[0]?.id ?? 0;
    cats = { diger: await byName("Diğer fatura dışı"), bakim: await byName("Bakım & onarım") };
    assert.ok(cats.diger && cats.bakim, "migration'ın kategorileri");
    await db.insert(s.settings).values({ key: "asilposGecisGunu", value: SWITCH });
    status = await import("../src/server/asilpos/status");
    gunSonu = await import("../src/server/asilpos/gun-sonu");
    expenses = await import("../src/server/actions/expenses");
    cardExp = await import("../src/server/asilpos/card-expenses");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  type Card = { id: string; amount: number; description: string; at: string; categoryId: number | null };
  const card = (tag: string, amount: number, categoryId: number | null, description = "Kart alışverişi"): Card => ({ id: ulid(tag), amount, description, at: "2026-11-22T13:45:00.000Z", categoryId });
  const cash = (tag: string, amount: number, categoryId: number | null) => ({ id: ulid(tag), kind: "harcama" as const, amount, description: "Fişsiz", at: "2026-11-22T13:40:00.000Z", categoryId });
  const day = (date: string, o: { cards?: Card[] | null; cashMoves?: ReturnType<typeof cash>[]; revision?: number } = {}) => {
    const moves = o.cashMoves ?? [];
    const out = moves.reduce((a, m) => a + m.amount, 0);
    return {
      version: 1,
      source: "asilpos",
      sube: "marina",
      date,
      ...(o.revision ? { revision: o.revision } : {}),
      z: {
        zNo: 31,
        receipts: 10,
        zTotal: 2_000,
        cash: 1_000,
        card: 1_000,
        mealCard: 0,
        online: 0,
        other: 0,
        offRevenue: 0,
        discounts: 0,
        openingCash: 500,
        // AsilPOS'un harcaması yalnız kasadan çıkan nakit (kart harcaması yok)
        cashOut: out,
        countedCash: 1_500 - out,
        handedOver: 0,
        cashDiff: 0,
        cashIn: 0,
        expectedCash: 1_500 - out,
      },
      lines: [{ posName: `LATTE ${date}`, siteMenuId: null, slot: null, qty: 2, revenue: 400, isService: false }],
      ikram: [],
      payments: [],
      cashMoves: moves,
      ...(o.cards === null || o.cards === undefined ? {} : { companyCardExpenses: o.cards }),
    };
  };
  const send = async (body: unknown, now = NOW) => {
    const raw = JSON.stringify(body);
    const h = signedHeaders(SECRET, "POST", GUN, raw, now.getTime());
    const r = await status.handlePosDay(db, { branchId: "marina", secret: SECRET, url: GUN, body: raw, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"] }, now, { unverifiedWindowMs: 0 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r;
  };
  const cardRows = (date: string) =>
    db
      .select()
      .from(s.expenseEntries)
      .where(and(eq(s.expenseEntries.date, date), eq(s.expenseEntries.branchId, ASILPOS_SUBE), isNotNull(s.expenseEntries.asilposId)))
      .orderBy(asc(s.expenseEntries.id));
  const outsOf = (date: string) => db.select().from(s.cashOuts).where(and(eq(s.cashOuts.date, date), eq(s.cashOuts.branchId, ASILPOS_SUBE)));

  const D = "2026-11-24";

  test("kart harcaması Aylık harcamalar'a Kart ödemesiyle; Kasadan çıkanlar'a ve kasa raporunun nakdine girmez; nakit harcama eskisi gibi", async () => {
    await send(day(D, { cashMoves: [cash("N1", 80, cats.diger)], cards: [card("K1", 1_250, cats.bakim, "Makine servisi"), card("K2", 40, null)] }));
    // Kasadan çıkanlar yalnız nakit harcama
    const outs = await outsOf(D);
    assert.deepEqual(outs.map((o) => [o.kind, o.amount, o.asilposId]), [["harcama", 80, ulid("N1")]]);
    const [nakit] = await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, outs[0].id));
    assert.equal(nakit?.paymentMethod, "nakit", "nakit harcamanın kaydı eskisi gibi");
    // Kart: kategorili olan yazılır, kategorisiz yazılmaz
    const rows = await cardRows(D);
    assert.deepEqual(
      rows.map((e) => [e.asilposId, e.amount, e.categoryId, e.paymentMethod, e.description, e.cashOutId, e.createdBy]),
      [[ulid("K1"), 1_250, cats.bakim, "kart", "Makine servisi", null, "AsilPOS"]],
    );
    assert.match(rows[0].note ?? "", /^Şirket kartı · AsilPOS · 24 Kasım/);
    const log = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Şirket kartı harcamaları (AsilPOS)"));
    assert.ok(log.some((l) => /1 yeni/.test(l.detail ?? "") && /1 kategorisiz/.test(l.detail ?? "")), "işlem geçmişi");
    // Otomatik Kasa raporu: gün içinde çıkan yalnız nakit (80), kart harcaması yok
    assert.equal(await gunSonu.writeAutoReport(db, D, "marina", later(1)), "written");
    const [rep] = await db.select().from(s.cashReports).where(and(eq(s.cashReports.date, D), eq(s.cashReports.branchId, ASILPOS_SUBE)));
    assert.deepEqual([rep.cashOut, rep.countedCash, rep.cash, rep.openingCash], [80, 1_420, 1_000, 500]);
  });

  test("yeniden gönderim eklemez; panelde düzeltilen kategori ve açıklama kalır; tutar değişince güncellenir", async () => {
    const [row] = await cardRows(D);
    await db.update(s.expenseEntries).set({ categoryId: cats.diger, description: "Elle düzeltildi" }).where(eq(s.expenseEntries.id, row.id));
    await send(day(D, { cashMoves: [cash("N1", 80, cats.diger)], cards: [card("K1", 1_250, cats.bakim, "Makine servisi"), card("K2", 40, null)], revision: 2 }), later(2));
    let rows = await cardRows(D);
    assert.deepEqual(rows.map((e) => [e.id, e.amount, e.categoryId, e.description]), [[row.id, 1_250, cats.diger, "Elle düzeltildi"]]);
    await send(day(D, { cashMoves: [cash("N1", 80, cats.diger)], cards: [card("K1", 1_300, cats.bakim)], revision: 3 }), later(3));
    rows = await cardRows(D);
    assert.deepEqual(rows.map((e) => [e.id, e.amount, e.categoryId]), [[row.id, 1_300, cats.diger]]);
  });

  test("alanı taşımayan gövde kayıtlara dokunmaz; listede olmayan kayıt kalkar", async () => {
    await send(day(D, { cashMoves: [cash("N1", 80, cats.diger)], revision: 4 }), later(4));
    assert.equal((await cardRows(D)).length, 1, "alan yok: dokunulmaz");
    await send(day(D, { cashMoves: [cash("N1", 80, cats.diger)], cards: [card("K3", 15, cats.diger)], revision: 5 }), later(5));
    assert.deepEqual((await cardRows(D)).map((e) => [e.asilposId, e.amount]), [[ulid("K3"), 15]]);
    // Kasadan çıkanlar hiç değişmedi
    assert.deepEqual((await outsOf(D)).map((o) => o.amount), [80]);
  });

  test("panelde tutar, gün ve şube değişmez; silinmez; açıklama ve kategori serbest", async () => {
    const [row] = await cardRows(D);
    const base = { id: row.id, date: row.date, categoryId: row.categoryId, description: row.description, amount: row.amount, paymentMethod: row.paymentMethod, note: row.note };
    const amount = await expenses.saveExpenseEntry({ ...base, amount: 99 });
    assert.deepEqual(amount, { ok: false, error: ASILPOS_CARD_TEXT.edit });
    const date = await expenses.saveExpenseEntry({ ...base, date: "2026-11-25" });
    assert.deepEqual(date, { ok: false, error: ASILPOS_CARD_TEXT.edit });
    const del = await expenses.deleteExpenseEntry(row.id);
    assert.deepEqual(del, { ok: false, error: ASILPOS_CARD_TEXT.delete });
    const ok = await expenses.saveExpenseEntry({ ...base, description: "Limon (kart)", categoryId: cats.bakim });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.deepEqual((await cardRows(D)).map((e) => [e.amount, e.description, e.categoryId]), [[15, "Limon (kart)", cats.bakim]]);
  });

  test("sayılmayan gün (geçiş gününden önce) yazmaz; yazılmışsa kalkar", async () => {
    const trial = "2026-11-19";
    await send(day(trial, { cards: [card("T1", 70, cats.diger)] }));
    assert.equal((await cardRows(trial)).length, 0);
    // Gün sayılırken yazıldı, sonra geçiş günü sonraya alındı: kayıt kalkar
    const d2 = "2026-11-21";
    await send(day(d2, { cards: [card("T2", 60, cats.diger)] }));
    assert.equal((await cardRows(d2)).length, 1);
    await db.update(s.settings).set({ value: "2026-11-22" }).where(eq(s.settings.key, "asilposGecisGunu"));
    await send(day(d2, { cards: [card("T2", 60, cats.diger)], revision: 2 }), later(6));
    assert.equal((await cardRows(d2)).length, 0);
    await db.update(s.settings).set({ value: SWITCH }).where(eq(s.settings.key, "asilposGecisGunu"));
  });

  test("Aylık harcamalar uyarısı: ayın yazılamamış kart harcamaları; yazılmış olan ve deneme günü sayılmaz, toplamlar değişmez", async () => {
    const month = "2026-11";
    const monthSum = async () =>
      (await db.select({ amount: s.expenseEntries.amount, date: s.expenseEntries.date }).from(s.expenseEntries)).filter((e) => e.date.startsWith(month)).reduce((a, e) => a + e.amount, 0);
    const D3 = "2026-11-26";
    await send(day(D3, { cards: [card("K5", 300, cats.diger, "Yazılan alım"), card("K6", 45.25, null, "Kategorisiz alım")] }));
    assert.deepEqual((await cardRows(D3)).map((e) => e.asilposId), [ulid("K5")]);
    // 21 Kasım: kategorili harcama, gün sayılmazken kalkmıştı; geçiş günü geri alındı, gün yeniden gönderilmedi
    let list = await cardExp.loadUnwrittenCardExpenses(db, month, null);
    assert.deepEqual(
      list.map((x) => [x.date, x.branchId, x.id, x.amount, x.reason]),
      [
        ["2026-11-21", ASILPOS_SUBE, ulid("T2"), 60, "yazilmadi"],
        [D3, ASILPOS_SUBE, ulid("K6"), 45.25, "kategorisiz"],
      ],
    );
    // Gün yeniden gönderilince yazılır, uyarıdan düşer
    await send(day("2026-11-21", { cards: [card("T2", 60, cats.diger)], revision: 3 }), later(7));
    const before = await monthSum();
    list = await cardExp.loadUnwrittenCardExpenses(db, month, null);
    assert.equal(list.length, 1, JSON.stringify(list));
    assert.deepEqual([list[0].id, list[0].amount, list[0].description, list[0].reason], [ulid("K6"), 45.25, "Kategorisiz alım", "kategorisiz"]);
    // Deneme günü (19 Kasım, T1 kategorili ama yazılmadı) uyarıda yok
    assert.ok(!list.some((x) => x.date === "2026-11-19"), "deneme günü sayılmaz");
    // Okuma toplamları değiştirmez
    assert.equal(await monthSum(), before);
    // Şube seçiliyken yalnız o şube: Tuzla'da (ModPOS) yok, Marina'da aynı satır
    assert.deepEqual(await cardExp.loadUnwrittenCardExpenses(db, month, ["tuzla"]), []);
    assert.deepEqual((await cardExp.loadUnwrittenCardExpenses(db, month, [ASILPOS_SUBE])).map((x) => x.id), [ulid("K6")]);
    // Başka ay boş
    assert.deepEqual(await cardExp.loadUnwrittenCardExpenses(db, "2026-10", null), []);
  });
});
