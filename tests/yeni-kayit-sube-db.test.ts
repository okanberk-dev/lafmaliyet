// Yeni kaydın şubesi (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Yeni kaydın şubesi), gerçek Postgres'te:
// - "Tümü" seçiliyken ve iki etkin fiziksel şube varken şubesiz yeni gider, sabit gider, yatırım, hatırlatıcı ve cari gideri
//   SUNUCUDA reddedilir ("Şubeyi seçin"); "İşletme geneli" yalnız açıkça seçilince (isletme) yazılır, hiçbir kayıt yazılmadan;
// - tek etkin fiziksel şube varken aynı çağrılar kaydı o şubeye yazar (ad gömülmez);
// - şube seçiliyken seçili şubeye;
// - kasadan çıkan şubesiz harcama yalnız kasa satırının şubesine eşitlenebilir (K10), göç 0111 yalnız şubesiz kasa harcamalarını
//   eşitler ve başka satıra dokunmaz.
//
// YENI_KAYIT_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: YENI_KAYIT_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/yeni-kayit-sube-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, BRANCH_REQUIRED, EXPENSE_SHARED } from "../src/lib/branches";
import { todayTR } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.YENI_KAYIT_TEST_DATABASE_URL;
const DB_NAME = `laffogato_yeni_kayit_${process.pid}`;

describe("yeni kaydın şubesi: veritabanında", { skip: !SERVER_URL && "YENI_KAYIT_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let costs: typeof import("../src/server/actions/costs");
  let reminders: typeof import("../src/server/actions/reminders");
  let expenses: typeof import("../src/server/actions/expenses");
  let cari: typeof import("../src/server/actions/cari");
  let withBranchScope: typeof import("../src/server/branch-scope").withBranchScope;
  let catId = 0;
  const today = todayTR();

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "yeni-kayit-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [u] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const me = async () => u;
    stub(require.resolve("../src/server/auth/dal"), { getCurrentUser: me, requireUser: me, requireAdmin: me });
    costs = await import("../src/server/actions/costs");
    reminders = await import("../src/server/actions/reminders");
    expenses = await import("../src/server/actions/expenses");
    cari = await import("../src/server/actions/cari");
    withBranchScope = (await import("../src/server/branch-scope")).withBranchScope;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE supplier_allocations, supplier_entries, expense_entries, expense_categories, suppliers, cash_outs, fixed_expenses, fixed_expense_versions, investments, reminders, activity_log RESTART IDENTITY CASCADE`);
    await db.update(s.branches).set({ active: true });
    const [c] = await db.insert(s.expenseCategories).values({ name: "Reklam", section: "genel" }).returning();
    catId = c.id;
  });

  const ok = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
    if (!r.ok) assert.fail(r.error);
    return r.data;
  };
  /** Marina'yı kapat: tek etkin fiziksel şube Tuzla */
  const closeMarina = () => db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "marina"));

  const fixed = (branchId?: string | null) => ({ id: null, name: "Elektrik", section: "genel" as const, period: "aylik" as const, amount: 12_000, note: null, ...(branchId !== undefined ? { branchId } : {}) });
  const invest = (branchId?: string | null) => ({ id: null, name: "Kahve makinesi", amount: 5_000, date: "2026-12", note: null, ...(branchId !== undefined ? { branchId } : {}) });
  const reminder = (branchId?: string | null) => ({
    id: null,
    title: "Maaş ödemesi",
    kind: "maas" as const,
    amount: 60_000,
    dueDate: today,
    repeat: "monthly" as const,
    remindDaysBefore: 3,
    note: null,
    active: true,
    ...(branchId !== undefined ? { branchId } : {}),
  });
  const expense = (branchId?: string | null) => ({ id: null, date: today, categoryId: catId, description: "Instagram", amount: 1_000, paymentMethod: null, note: null, ...(branchId !== undefined ? { branchId } : {}) });
  const counts = async () => ({
    fixed: (await db.select().from(s.fixedExpenses)).length,
    investments: (await db.select().from(s.investments)).length,
    reminders: (await db.select().from(s.reminders)).length,
    expenses: (await db.select().from(s.expenseEntries)).length,
  });
  const branches = async () => ({
    fixed: (await db.select().from(s.fixedExpenses)).map((r) => r.branchId),
    investments: (await db.select().from(s.investments)).map((r) => r.branchId),
    reminders: (await db.select().from(s.reminders)).map((r) => r.branchId),
    expenses: (await db.select().from(s.expenseEntries)).map((r) => r.branchId),
  });

  test("Tümü + iki şube: şubesiz yeni gider, sabit gider, yatırım ve hatırlatıcı reddedilir; hiçbir şey yazılmaz", async () => {
    const refuse = { ok: false, error: BRANCH_REQUIRED };
    await withBranchScope(ALL_BRANCHES, async () => {
      // Şube verilmedi (eski sekme, asistan), null (eski sekmenin varsayılan işletme geneli) ve boş dize (forma şube seçilmedi)
      assert.deepEqual(await costs.saveFixedExpense(fixed()), refuse);
      assert.deepEqual(await costs.saveFixedExpense(fixed(null)), refuse);
      assert.deepEqual(await costs.saveFixedExpense(fixed("")), refuse);
      assert.deepEqual(await costs.saveInvestment(invest()), refuse);
      assert.deepEqual(await costs.saveInvestment(invest(null)), refuse);
      assert.deepEqual(await costs.saveInvestment(invest("")), refuse);
      assert.deepEqual(await reminders.saveReminder(reminder()), refuse);
      assert.deepEqual(await reminders.saveReminder(reminder(null)), refuse);
      assert.deepEqual(await reminders.saveReminder(reminder("")), refuse);
      assert.deepEqual(await expenses.saveExpenseEntry(expense()), refuse);
      assert.deepEqual(await expenses.saveExpenseEntry(expense("")), refuse);
    });
    assert.deepEqual(await counts(), { fixed: 0, investments: 0, reminders: 0, expenses: 0 });
  });

  test("Tümü + iki şube: 'İşletme geneli' yalnız açıkça seçilince; şube seçilince o şube", async () => {
    await withBranchScope(ALL_BRANCHES, async () => {
      ok(await costs.saveFixedExpense(fixed(EXPENSE_SHARED)));
      ok(await costs.saveFixedExpense(fixed("marina")));
      ok(await costs.saveInvestment(invest(EXPENSE_SHARED)));
      ok(await costs.saveInvestment(invest("tuzla")));
      ok(await reminders.saveReminder(reminder(EXPENSE_SHARED)));
      ok(await reminders.saveReminder(reminder("marina")));
      ok(await expenses.saveExpenseEntry(expense(EXPENSE_SHARED)));
      ok(await expenses.saveExpenseEntry(expense("tuzla")));
    });
    assert.deepEqual(await branches(), { fixed: [null, "marina"], investments: [null, "tuzla"], reminders: [null, "marina"], expenses: [null, "tuzla"] });
  });

  test("şube seçiliyken şubesiz çağrı seçili şubeye yazılır (eski sekme)", async () => {
    await withBranchScope("marina", async () => {
      ok(await costs.saveFixedExpense(fixed()));
      ok(await costs.saveInvestment(invest(null)));
      ok(await reminders.saveReminder(reminder()));
      ok(await expenses.saveExpenseEntry(expense()));
    });
    assert.deepEqual(await branches(), { fixed: ["marina"], investments: ["marina"], reminders: ["marina"], expenses: ["marina"] });
  });

  test("tek etkin fiziksel şube: Tümü'de bile kayıt o şubeye yazılır (ikinci şube açılınca geçmiş şubesiz kalmaz)", async () => {
    await closeMarina();
    await withBranchScope(ALL_BRANCHES, async () => {
      ok(await costs.saveFixedExpense(fixed()));
      ok(await costs.saveFixedExpense(fixed(null)));
      ok(await costs.saveInvestment(invest()));
      ok(await reminders.saveReminder(reminder()));
      ok(await expenses.saveExpenseEntry(expense()));
    });
    assert.deepEqual(await branches(), { fixed: ["tuzla", "tuzla"], investments: ["tuzla"], reminders: ["tuzla"], expenses: ["tuzla"] });
    // Açık seçim yine işletme geneli yazar
    await withBranchScope(ALL_BRANCHES, async () => ok(await costs.saveFixedExpense(fixed(EXPENSE_SHARED))));
    assert.equal((await branches()).fixed.at(-1), null);
  });

  test("cari 'Faturası yok · gider yaz': Tümü + iki şube şubesiz reddedilir; tek şubede şubeye; açık seçim işletme geneli", async () => {
    const [card] = await db.insert(s.suppliers).values({ name: "Bakkal", key: "bakkal" }).returning();
    const debt = (expenseBranch?: string | null) =>
      cari.saveSupplierDebt({
        target: { cardId: card.id },
        id: null,
        date: today,
        amount: 500,
        description: "süt",
        costMode: "gider",
        categoryId: catId,
        adoptExpenseId: null,
        dueDate: null,
        note: null,
        photoId: null,
        applyCredit: false,
        paid: null,
        confirmPast: [],
        ...(expenseBranch !== undefined ? { expenseBranch } : {}),
      });
    const refuse = { ok: false, error: BRANCH_REQUIRED };
    assert.deepEqual(await withBranchScope(ALL_BRANCHES, () => debt()), refuse);
    assert.deepEqual(await withBranchScope(ALL_BRANCHES, () => debt("")), refuse);
    assert.equal((await db.select().from(s.supplierEntries)).length, 0, "red işlemi geri aldı: borç da yazılmadı");
    assert.equal((await db.select().from(s.expenseEntries)).length, 0);
    ok(await withBranchScope(ALL_BRANCHES, () => debt(EXPENSE_SHARED)));
    await closeMarina();
    ok(await withBranchScope(ALL_BRANCHES, () => debt()));
    assert.deepEqual((await db.select().from(s.expenseEntries).orderBy(s.expenseEntries.id)).map((e) => e.branchId), [null, "tuzla"]);
  });

  test("K10: kasadan çıkan şubesiz harcama yalnız kasa satırının şubesine eşitlenir; başka şube ve işletme geneli reddedilir", async () => {
    const [out] = await db.insert(s.cashOuts).values({ date: today, kind: "harcama", amount: 300, branchId: "tuzla", createdByName: "Ayşe" }).returning();
    const [linked] = await db.insert(s.expenseEntries).values({ date: today, categoryId: catId, amount: 300, branchId: null, cashOutId: out.id, createdBy: "Kasa" }).returning();
    const edit = (branchId: string) => expenses.saveExpenseEntry({ ...expense(branchId), id: linked.id, amount: 300 });
    assert.deepEqual(await edit("marina"), { ok: false, error: "Bu harcama kasadan çıkan bir fişten; şubesi o kasanın şubesidir, değiştirilemez" });
    ok(await edit("tuzla"));
    assert.equal((await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.id, linked.id)))[0].branchId, "tuzla");
    // Eşitlendikten sonra başka şubeye ve işletme geneline geçemez
    assert.equal((await edit("marina")).ok, false);
    assert.equal((await edit(EXPENSE_SHARED)).ok, false);
  });

  test("göç 0111: yalnız şubesiz kasa harcamalarını kasa satırının şubesine eşitler; başka satıra dokunmaz, hiçbir şey silmez", async () => {
    const sql0111 = readFileSync("drizzle/0111_kasa_gider_sube.sql", "utf8");
    const [outTuzla] = await db.insert(s.cashOuts).values({ date: "2026-10-24", kind: "harcama", amount: 689.8, branchId: "tuzla", createdByName: "A" }).returning();
    const [outMarina] = await db.insert(s.cashOuts).values({ date: "2026-11-20", kind: "harcama", amount: 100, branchId: "marina", createdByName: "A" }).returning();
    const [outOther] = await db.insert(s.cashOuts).values({ date: "2026-11-21", kind: "harcama", amount: 50, branchId: "marina", createdByName: "A" }).returning();
    const row = (v: Partial<typeof s.expenseEntries.$inferInsert>) => ({ date: "2026-10-24", categoryId: catId, amount: 1, createdBy: "t", ...v });
    const inserted = await db
      .insert(s.expenseEntries)
      .values([
        row({ description: "şubesiz kasa Tuzla", cashOutId: outTuzla.id, branchId: null }),
        row({ description: "şubesiz kasa Marina", cashOutId: outMarina.id, branchId: null }),
        // Şubesi dolu kasa harcaması: kasa satırından farklı olsa da dokunulmaz (yalnız branch_id IS NULL)
        row({ description: "şubesi dolu", cashOutId: outOther.id, branchId: "tuzla" }),
        // Kasa satırı olmayan şubesiz harcama: işletme geneli kalır
        row({ description: "şubesiz kasasız", branchId: null }),
        row({ description: "dolu kasasız", branchId: "marina" }),
      ])
      .returning();
    const snapshot = async () => (await db.select().from(s.expenseEntries).orderBy(s.expenseEntries.id)).map((e) => [e.description, e.branchId, e.amount]);
    const before = await snapshot();
    await db.execute(sql.raw(sql0111));
    const after = await snapshot();
    assert.equal(after.length, before.length, "hiçbir satır silinmedi ya da eklenmedi");
    assert.deepEqual(after, [
      ["şubesiz kasa Tuzla", "tuzla", 1],
      ["şubesiz kasa Marina", "marina", 1],
      ["şubesi dolu", "tuzla", 1],
      ["şubesiz kasasız", null, 1],
      ["dolu kasasız", "marina", 1],
    ]);
    assert.equal(inserted.length, 5);
    // İkinci koşu aynı sonuç
    await db.execute(sql.raw(sql0111));
    assert.deepEqual(await snapshot(), after);
    // Kasa satırlarına dokunulmadı
    assert.deepEqual((await db.select().from(s.cashOuts).orderBy(s.cashOuts.id)).map((c) => [c.branchId, c.amount]), [["tuzla", 689.8], ["marina", 100], ["marina", 50]]);
  });
});
