// Mal girişi ve düzeltme (ST1-4; docs/STOK-DEFTERI.md › Mal girişi) gerçek Postgres'te: personel bugüne tutarsız mal
// girişi yazar (tutar, geçmiş gün ve düzeltme reddedilir), yönetici tutarlı giriş, düzeltme ve iptal yapar; aynı formun
// tekrarı ikinci kayıt açmaz; Eldeki stok girişleri FIFO'yla sayar, iptal edilen girmez; Gelir-gider mal maliyeti ve rakam
// tabloları değişmez. Muhasebeci yazamaz.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/stok-defteri-mal-girisi-db.test.ts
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
const DB_NAME = `laffogato_stok_giris_${process.pid}`;
/** 8 Aralık 2026 öğlen (İstanbul): Marina'nın defteri 1 Aralık'tan açık (Kasım sayımı) */
const NOW = "2026-12-08T12:00:00+03:00";
const TODAY = "2026-12-08";

describe("mal girişi ve düzeltme", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let actions: typeof import("../src/server/actions/stok-girisi");
  let reader: typeof import("../src/server/data/stok-defteri");
  let dataset: typeof import("../src/server/data/dataset");
  let coffee = 0;
  let role: "admin" | "staff" | "accountant" = "admin";

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-giris-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    await db.insert(s.months).values({ month: "2026-11", branchId: "marina" });
    // Kasım sayımı: 2 KG; defter 1 Aralık'tan açık (başlangıç katmanı ay sonu fiyatı 0,5 ₺/gr)
    await db.insert(s.stockCounts).values({ month: "2026-11", branchId: "marina", ingredientId: coffee, qty: 2, factor: 1000, countedBy: "Ayşe" });
    await db.insert(s.stockLedgerPeriods).values({ branchId: "marina", openingCountMonth: "2026-11", startsOn: "2026-12-01", status: "acik", createdBy: "test" });
    actions = await import("../src/server/actions/stok-girisi");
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

  const kahve = async () => (await reader.loadLedgerView("marina")).lines.find((l) => l.ingredientId === coffee)!;
  const line = (qty: number, amount?: number | null) => ({ ingredientId: coffee, qty, unit: "KG", factor: 1000, amount: amount ?? null });
  const add = (o: { kind?: "giris" | "duzeltme"; date?: string; lines: ReturnType<typeof line>[]; note?: string | null; clientKey?: string }) =>
    actions.addStockEntries({ kind: o.kind ?? "giris", date: o.date ?? TODAY, lines: o.lines, note: o.note ?? null, supplier: null, clientKey: o.clientKey ?? crypto.randomUUID(), branchId: "marina" });

  test("personel: bugüne tutarsız giriş yazar; tutar, geçmiş gün ve düzeltme reddedilir; muhasebeci yazamaz", async () => {
    const before = await kahve();
    assert.equal(before.qty, 2000, "başlangıç 2 KG");
    role = "staff";
    assert.deepEqual(await add({ lines: [line(1)] }), { ok: true, data: { count: 1, repeated: false } });
    const cases: [Parameters<typeof add>[0], RegExp][] = [
      [{ lines: [line(1, 300)] }, /Tutarı yalnız yönetici girer/],
      [{ kind: "duzeltme", lines: [line(-1)], note: "Bozuldu" }, /Düzeltmeyi yalnız yönetici yapar/],
      [{ lines: [{ ingredientId: coffee, qty: 1, unit: "KG", factor: 1, amount: null }] }, /birim değişmiş/],
    ];
    for (const [o, msg] of cases) {
      const r = await add(o);
      assert.ok(!r.ok && msg.test(r.error), JSON.stringify(r));
    }
    // Gece açık kalan sekme dünkü günü gönderse de personelin kaydı bugünün iş gününe yazılır
    const stale = await add({ lines: [line(0.5)], date: "2026-12-07" });
    assert.equal(stale.ok, true);
    const [late] = await db.select().from(s.stockEntries).where(eq(s.stockEntries.qty, 500));
    assert.equal(late.date, TODAY);
    await db.delete(s.stockEntries).where(eq(s.stockEntries.id, late.id));
    role = "accountant";
    const denied = await add({ lines: [line(1)] }).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    assert.equal(denied.ok, false, "muhasebeci yazamaz");
    role = "admin";
    const after = await kahve();
    assert.equal(after.qty, 3000, "personelin girişi deftere girdi");
    assert.ok(Math.abs(after.value - 1500) < 1e-6, "tutarsız giriş son alış fiyatıyla (başlangıç katmanı 0,5)");
    const [stored] = await db.select().from(s.stockEntries).where(eq(s.stockEntries.createdByName, "Ayşe"));
    assert.equal(stored.amount, null);
    assert.equal(stored.qty, 1000);
    assert.equal(stored.enteredUnit, "KG");
  });

  test("\"Tümü\"de şubesi gelmeyen mal girişi reddedilir, hiçbir şubeye yazılmaz; seçili şubede o şubeye", async () => {
    const satirlar = () => db.select({ id: s.stockEntries.id, branchId: s.stockEntries.branchId }).from(s.stockEntries).orderBy(s.stockEntries.id);
    const once = await satirlar();
    const giris = { kind: "giris" as const, date: TODAY, lines: [line(0.1)], note: null, supplier: null };
    for (const branchId of [undefined, null]) {
      assert.deepEqual(await actions.addStockEntries({ ...giris, clientKey: crypto.randomUUID(), branchId }), { ok: false, error: "Hangi şubeye yazılsın? Şubeyi seçin" });
    }
    assert.deepEqual(await satirlar(), once);
    const { withBranchScope } = await import("../src/server/branch-scope");
    assert.deepEqual(await withBranchScope("marina", () => actions.addStockEntries({ ...giris, clientKey: crypto.randomUUID() })), { ok: true, data: { count: 1, repeated: false } });
    const yeni = (await satirlar()).slice(once.length);
    assert.deepEqual(yeni.map((r) => r.branchId), ["marina"]);
    await db.delete(s.stockEntries).where(eq(s.stockEntries.id, yeni[0].id));
  });

  test("yönetici: tutarlı geçmiş gün girişi, düzeltme (nedenle), tekrar güvenli, iptal; Gelir-gider değişmez", async () => {
    const model0 = await dataset.loadModel();
    const cogs0 = model0.pnlMonth("2026-12").cogs;
    const goods0 = model0.goodsPurchases("2026-12");
    const key = crypto.randomUUID();
    assert.deepEqual(await add({ date: "2026-12-03", lines: [line(2, 600)], clientKey: key }), { ok: true, data: { count: 1, repeated: false } });
    assert.deepEqual(await add({ date: "2026-12-03", lines: [line(2, 600)], clientKey: key }), { ok: true, data: { count: 1, repeated: true } }, "aynı formun tekrarı");
    assert.equal((await db.select().from(s.stockEntries).where(eq(s.stockEntries.date, "2026-12-03"))).length, 1);
    // Aynı anahtarla aynı anda iki istek: biri yazar, öbürü "zaten yazılmıştı" der (hata vermez)
    const both = crypto.randomUUID();
    const pair = await Promise.all([add({ date: "2026-12-02", lines: [line(0.1, 30)], clientKey: both }), add({ date: "2026-12-02", lines: [line(0.1, 30)], clientKey: both })]);
    assert.ok(pair.every((r) => r.ok), JSON.stringify(pair));
    assert.deepEqual(pair.map((r) => (r.ok ? r.data.repeated : null)).sort(), [false, true]);
    const twice = await db.select().from(s.stockEntries).where(eq(s.stockEntries.date, "2026-12-02"));
    assert.equal(twice.length, 1);
    await db.delete(s.stockEntries).where(eq(s.stockEntries.id, twice[0].id));
    // Açık dönemin başından önceye yazılmaz
    const early = await add({ date: "2026-11-30", lines: [line(1, 300)] });
    assert.ok(!early.ok && /daha önceye yazılmaz/.test(early.error), JSON.stringify(early));
    let k = await kahve();
    assert.equal(k.qty, 5000);
    assert.ok(Math.abs(k.value - 1900) < 1e-6, `2 KG × 0,5 + 2 KG × 0,3 + personelin 1 KG'ı (8 Aralık, son alış 0,3) = ${k.value}`);
    // Düzeltme: nedensiz reddedilir; eksi düzeltme FIFO ile en eski katmandan
    const noReason = await add({ kind: "duzeltme", lines: [line(-0.5)] });
    assert.ok(!noReason.ok && /nedenini/.test(noReason.error));
    assert.equal((await add({ kind: "duzeltme", lines: [line(-0.5)], note: "Bozuldu" })).ok, true);
    k = await kahve();
    assert.equal(k.qty, 4500);
    assert.ok(Math.abs(k.value - 1650) < 1e-6, `FIFO: en eski katmandan 500 gr × 0,5 düştü = ${k.value}`);
    assert.ok(k.moves.some((m) => m.kind === "duzeltme" && m.qty === -500));
    // İptal: satır kalır, deftere girmez
    const [entry] = await db.select().from(s.stockEntries).where(eq(s.stockEntries.date, "2026-12-03"));
    role = "staff";
    const staffVoid = await actions.voidStockEntry({ id: entry.id, reason: "yanlış gün" }).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    assert.equal(staffVoid.ok, false, "personel iptal edemez");
    role = "admin";
    assert.equal((await actions.voidStockEntry({ id: entry.id, reason: "yanlış gün" })).ok, true);
    assert.equal((await actions.voidStockEntry({ id: entry.id, reason: "yanlış gün" })).ok, false, "iki kez iptal edilmez");
    k = await kahve();
    assert.equal(k.qty, 2500);
    // Gelir-gider ve mal alımı aynı; işlem geçmişinde satırlar var
    const model1 = await dataset.loadModel();
    assert.equal(model1.pnlMonth("2026-12").cogs, cogs0);
    assert.equal(model1.goodsPurchases("2026-12"), goods0);
    const log = await db.select({ action: s.activityLog.action, branchId: s.activityLog.branchId }).from(s.activityLog);
    assert.ok(log.some((l) => l.action === "Mal girişi" && l.branchId === "marina"));
    assert.ok(log.some((l) => l.action === "Düzeltme"));
    assert.ok(log.some((l) => l.action === "Mal girişi iptal edildi"));
  });
});
