// Sürekli stok ST1-4c gerçek Postgres'te (docs/STOK-DEFTERI.md › Transfer, Faturaya bağlama, Stok kipi): yönetici Tuzla'dan
// Marina'ya transfer yazar; Tuzla'nın defterinden FIFO ile düşer, Marina'ya Tuzla'nın o çıkıştaki maliyetiyle girer; iptal iki
// satırı birlikte kapatır; personel transfer yazamaz. Mal girişi elle girilmiş kalemsiz faturaya bağlanır, fatura Bekleyenler'den
// çıkar; faturanın kalemleri gelince bağlı giriş deftere girmez (kalemler esas). Stok kipi kaydedilir, faturayla stok girişi
// ayarını bozmaz. Gelir-gider mal maliyeti değişmez.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/stok-defteri-transfer-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_transfer_${process.pid}`;
/** 8 Aralık 2026 öğlen (İstanbul): iki şubenin defteri 1 Aralık'tan açık (Kasım sayımı) */
const NOW = "2026-12-08T12:00:00+03:00";
const TODAY = "2026-12-08";

describe("transfer, faturaya bağlama ve stok kipi", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let actions: typeof import("../src/server/actions/stok-girisi");
  let settings: typeof import("../src/server/actions/branch-settings");
  let reader: typeof import("../src/server/data/stok-defteri");
  let dataset: typeof import("../src/server/data/dataset");
  let coffee = 0;
  let role: "admin" | "staff" = "admin";

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-transfer-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const me = async () => ({ ...a, role, name: role === "admin" ? "Yönetici" : "Ayşe", branchId: role === "staff" ? "marina" : null });
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: me,
      getCurrentUser: me,
      ...dalCapabilities(me),
      requireAdmin: async () => {
        if (role !== "admin") throw new Error("NEXT_REDIRECT yalnız yönetici");
        return me();
      },
    });
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 500, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    // İki şubede Kasım sayımı 2 KG; defterler 1 Aralık'tan açık (başlangıç katmanı ay sonu fiyatı 0,5 ₺/gr)
    for (const b of ["tuzla", "marina"]) {
      await db.insert(s.months).values({ month: "2026-11", branchId: b });
      await db.insert(s.stockCounts).values({ month: "2026-11", branchId: b, ingredientId: coffee, qty: 2, factor: 1000, countedBy: "Ayşe" });
      await db.insert(s.stockLedgerPeriods).values({ branchId: b, openingCountMonth: "2026-11", startsOn: "2026-12-01", status: "acik", createdBy: "test" });
    }
    actions = await import("../src/server/actions/stok-girisi");
    settings = await import("../src/server/actions/branch-settings");
    reader = await import("../src/server/data/stok-defteri");
    dataset = await import("../src/server/data/dataset");
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });
  afterEach(() => {
    role = "admin";
  });

  const kahve = async (b: string) => (await reader.loadLedgerView(b)).lines.find((l) => l.ingredientId === coffee)!;
  const line = (qty: number, amount?: number | null) => ({ ingredientId: coffee, qty, unit: "KG", factor: 1000, amount: amount ?? null });

  test("transfer: Tuzla'dan FIFO ile düşer, Marina'ya aynı maliyetle girer; tekrar güvenli; iptal iki satırı kapatır; personel yazamaz", async () => {
    const model0 = await dataset.loadModel();
    const cogs0 = model0.pnlMonth("2026-12").cogs;
    // Tuzla'ya 2 Aralık'ta 1 KG 1.000 ₺ (1 ₺/gr) tutarlı giriş: katmanlar 2 KG × 0,5 + 1 KG × 1
    assert.equal((await actions.addStockEntries({ kind: "giris", date: "2026-12-02", lines: [line(1, 1000)], note: null, supplier: null, clientKey: crypto.randomUUID(), branchId: "tuzla" })).ok, true);
    const key = crypto.randomUUID();
    const t = () => actions.addStockTransfer({ fromBranchId: "tuzla", toBranchId: "marina", date: "2026-12-03", lines: [line(3)], note: "Marina'ya", clientKey: key });
    assert.deepEqual(await t(), { ok: true, data: { count: 1, repeated: false } });
    assert.deepEqual(await t(), { ok: true, data: { count: 1, repeated: true } }, "aynı formun tekrarı");
    const rows = await db.select().from(s.stockEntries).where(eq(s.stockEntries.kind, "transfer"));
    assert.equal(rows.length, 2);
    assert.equal(rows[0].transferKey, rows[1].transferKey);
    assert.deepEqual(rows.map((r) => [r.branchId, r.qty]).sort(), [
      ["marina", 3000],
      ["tuzla", -3000],
    ]);
    // Tuzla: 3000 gr çıktı (2000 × 0,5 + 1000 × 1 = 2000 ₺); Marina: 2000 × 0,5 + 3000 × (2000 / 3000) = 3000 ₺
    const tz = await kahve("tuzla");
    assert.equal(tz.qty, 0);
    // ST1-5b: biten kalem uyarıda (asgari seviye girilmemiş olsa da; dönemde girişi var)
    const tzView = await reader.loadLedgerView("tuzla");
    assert.deepEqual(tzView.alerts.map((x) => [x.ingredientId, x.status]), [[coffee, "bitti"]]);
    await db.insert(s.stockThresholds).values({ branchId: "marina", ingredientId: coffee, qty: 6000, updatedByName: "test" });
    assert.deepEqual((await reader.loadLedgerView("marina")).alerts.map((x) => x.status), ["azaldi"], "Marina 5 KG ≤ asgari 6 KG");
    await db.delete(s.stockThresholds);
    assert.ok(Math.abs(tz.value) < 1e-6, String(tz.value));
    const mr = await kahve("marina");
    assert.equal(mr.qty, 5000);
    assert.ok(Math.abs(mr.value - 3000) < 1e-6, `Marina değeri ${mr.value}`);
    const inMove = mr.moves.find((m) => m.kind === "transfer_giris")!;
    assert.ok(inMove && !inMove.estimated, "çıkan şubenin maliyetiyle, tahmini değil");
    assert.ok(tz.moves.some((m) => m.kind === "transfer_cikis" && m.qty === -3000));
    // Aynı şube ve personel reddedilir
    const same = await actions.addStockTransfer({ fromBranchId: "tuzla", toBranchId: "tuzla", date: TODAY, lines: [line(1)], note: null, clientKey: crypto.randomUUID() });
    assert.ok(!same.ok && /aynı olamaz/.test(same.error));
    role = "staff";
    const staff = await actions.addStockTransfer({ fromBranchId: "tuzla", toBranchId: "marina", date: TODAY, lines: [line(1)], note: null, clientKey: crypto.randomUUID() }).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    assert.equal(staff.ok, false, "personel transfer yazamaz");
    role = "admin";
    // Açık dönemin başından önceye yazılmaz
    const early = await actions.addStockTransfer({ fromBranchId: "tuzla", toBranchId: "marina", date: "2026-11-30", lines: [line(1)], note: null, clientKey: crypto.randomUUID() });
    assert.ok(!early.ok && /daha önceye yazılmaz/.test(early.error), JSON.stringify(early));
    // İptal (Marina'daki satırdan): iki satır birlikte
    const marinaRow = rows.find((r) => r.branchId === "marina")!;
    assert.equal((await actions.voidStockEntry({ id: marinaRow.id, reason: "yanlış şube" })).ok, true);
    const after = await db.select().from(s.stockEntries).where(eq(s.stockEntries.kind, "transfer"));
    assert.ok(after.every((r) => r.voidedAt !== null), "iki satır da iptal");
    assert.equal((await kahve("tuzla")).qty, 3000);
    assert.equal((await kahve("marina")).qty, 2000);
    // Gelir-gider aynı; işlem geçmişi iki şubede
    assert.equal((await dataset.loadModel()).pnlMonth("2026-12").cogs, cogs0);
    const log = await db.select({ action: s.activityLog.action, branchId: s.activityLog.branchId }).from(s.activityLog).where(eq(s.activityLog.action, "Transfer"));
    assert.deepEqual(log.map((l) => l.branchId).sort(), ["marina", "tuzla"]);
  });

  test("faturaya bağlama: elle kalemsiz fatura Bekleyenler'den çıkar; kalemleri gelince bağlı giriş düşer; bağlanamayan fatura reddedilir", async () => {
    const [inv] = await db
      .insert(s.invoices)
      .values({ date: "2026-12-04", supplier: "Kahveci", category: "Hammadde & İçecek", amount: 400, payable: 480, source: "manual", origin: "manual", branchId: "marina" })
      .returning();
    let view = await reader.loadLedgerView("marina");
    assert.ok(view.pending.some((p) => p.kind === "elle"), "bağlanmadan önce Bekleyenler'de");
    role = "staff";
    const staff = await actions.addStockEntries({ kind: "giris", date: TODAY, lines: [line(1)], note: null, supplier: null, clientKey: crypto.randomUUID(), branchId: "marina", invoiceId: inv.id });
    assert.ok(!staff.ok && /yalnız yönetici/.test(staff.error));
    role = "admin";
    const linked = await actions.addStockEntries({ kind: "giris", date: "2026-12-04", lines: [line(1, 400)], note: null, supplier: "Kahveci", clientKey: crypto.randomUUID(), branchId: "marina", invoiceId: inv.id });
    assert.equal(linked.ok, true, JSON.stringify(linked));
    view = await reader.loadLedgerView("marina");
    assert.ok(!view.pending.some((p) => p.kind === "elle"), "bağlı giriş yazılınca Bekleyenler'den çıkar");
    assert.equal(view.lines.find((l) => l.ingredientId === coffee)!.qty, 3000);
    // Başka şubenin faturasına bağlanmaz
    const other = await actions.addStockEntries({ kind: "giris", date: TODAY, lines: [line(1)], note: null, supplier: null, clientKey: crypto.randomUUID(), branchId: "tuzla", invoiceId: inv.id });
    assert.ok(!other.ok && /bu şubenin değil/.test(other.error), JSON.stringify(other));
    // Faturanın kalemleri gelir (Paraşüt'e bağlandı): kalem esas, bağlı mal girişi deftere girmez (çift sayım yok)
    await db.insert(s.parasutBillLines).values({ invoiceId: inv.id, externalId: `l-${inv.id}`, productKey: "p:espresso", productName: "ESPRESSO 1 KG", unit: "KG", quantity: 1, unitPrice: 400, netTotal: 400 });
    await db.insert(s.parasutProductLinks).values({ productKey: "p:espresso", productName: "ESPRESSO 1 KG", ingredientId: coffee, factor: 1000 });
    const k = (await reader.loadLedgerView("marina")).lines.find((l) => l.ingredientId === coffee)!;
    assert.equal(k.qty, 3000, "1 KG bir kez: faturanın kalemiyle");
    assert.ok(k.moves.some((m) => m.kind === "fatura"));
    assert.ok(!k.moves.some((m) => m.kind === "giris"), "bağlı mal girişi düştü");
    const again = await actions.addStockEntries({ kind: "giris", date: TODAY, lines: [line(1)], note: null, supplier: null, clientKey: crypto.randomUUID(), branchId: "marina", invoiceId: inv.id });
    assert.ok(!again.ok && /kalemleri zaten geldi/.test(again.error), JSON.stringify(again));
  });

  test("stok kipi: kaydedilir, faturayla stok girişi değişiklikleri korunur, görünüm kipi okur", async () => {
    await db.insert(s.branchSettings).values({ branchId: "marina", grp: "stok.defter", value: { invoiceToStock: [{ from: "2026-12-05", on: false }] }, updatedBy: "test" }).onConflictDoNothing();
    const before = await reader.loadLedgerView("marina");
    assert.equal(before.kipSet, null);
    assert.equal((await settings.saveStockLedgerKip({ branchId: "marina", kip: "faturasiz" })).ok, true);
    const view = await reader.loadLedgerView("marina");
    assert.equal(view.kip, "faturasiz");
    assert.equal(view.kipSet, "faturasiz");
    assert.deepEqual(view.invoiceFlow.changes, before.invoiceFlow.changes, "faturayla stok girişi ayarı bozulmadı");
    assert.equal((await settings.saveStockLedgerKip({ branchId: "marina", kip: null })).ok, true);
    assert.equal((await reader.loadLedgerView("marina")).kipSet, null);
  });
});
