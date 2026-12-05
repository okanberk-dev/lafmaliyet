// Sürekli stok defteri: mühürden SONRA kalemin su ve buz durumu ya da birim ailesi değişirse (sayım değişmeden) yeniden mühür
// kartı çıkmaz, yeniden mühür bir şey yazmaz; gerçek bir sayım düzeltmesi yalnız o kalemi değiştirir (docs/STOK-DEFTERI.md §10d).
//
// Kanıtlananlar (Tuzla faturalı, Marina faturasız; şubeler ayrı ayrı, gerçek Postgres):
// 1. Birim ailesi (bardak adet → gr) sonradan değişir: kart yok, yeniden mühür "değişmedi" der.
// 2. Su ve buz iki yönde (çekirdek su olur, buz su olmaktan çıkar): kart yok, yeniden mühür "değişmedi" der. Esas, mühür
//    fotoğrafındaki hâldir (`seal_inputs.water`). Düzeltmeden önce kart çekirdeği "sayılmadı" diye listeliyor, yeniden mühür
//    çekirdeğin sayım farkını ters satırla geri alıp açılışta çekirdeği izlenen kalemden su ve buza taşıyordu.
// 3. Ardından gerçek bir sayım düzeltmesi (bardak): yalnız bardak değişir; çekirdeğin farkı ve açılış satırı, buzun su ve buz
//    satırı aynen kalır.
//
// Kendi geçici veritabanını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-yeniden-muhur-su-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP, STOCK_LEDGER_GROUP } from "../src/lib/branch-settings/groups";
import type { LedgerOpening, LedgerSealSummary, SealInputs } from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `lm_suy_${process.pid}`;
const P = s.stockLedgerPeriods;
const M = s.stockLedgerMoves;

describe("sürekli stok: mühürden sonra su ve buz ya da birim ailesi değişir", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ledger: typeof import("../src/server/actions/stok-defteri");
  let reader: typeof import("../src/server/data/stok-defteri");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let coffee = 0;
  let cups = 0;
  let ice = 0;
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
    Object.assign(process.env, { DATABASE_URL: url.href, DB_POOL_MAX: "10", AUTH_SECRET: "stok-yeniden-muhur-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const me = async () => ({ ...a, role: "admin" as const, name: "Yönetici", branchId: null });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, getCurrentUser: me, ...dalCapabilities(me), requireAdmin: me });
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
      { branchId: "tuzla", grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [], kip: "faturali" }, updatedBy: "test" },
      { branchId: "marina", grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [], kip: "faturasiz" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    [{ id: coffee }] = await db.insert(s.ingredients).values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 }).returning({ id: s.ingredients.id });
    [{ id: cups }] = await db.insert(s.ingredients).values({ name: "Karton bardak", category: "Ambalaj", unit: "adet", packagePrice: 120, packageSize: 24, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 2 }).returning({ id: s.ingredients.id });
    [{ id: ice }] = await db.insert(s.ingredients).values({ name: "Buz", category: "Su", unit: "gr", packagePrice: 10, packageSize: 1000, priceSource: "water", countUnit: "KG", countGroup: "SU & BUZ", sortOrder: 3 }).returning({ id: s.ingredients.id });
    const months = ["2026-11", "2026-12", "2027-01", "2027-02"];
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => months.map((month) => ({ month, branchId }))));
    for (const [branchId, kg] of [["tuzla", 0.2], ["marina", 0.5]] as const) {
      await setCount("2026-11", branchId, coffee, kg);
      await setCount("2026-11", branchId, cups, 10);
      await setCount("2026-11", branchId, ice, 3);
    }
    ledger = await import("../src/server/actions/stok-defteri");
    reader = await import("../src/server/data/stok-defteri");
    core = await import("../src/server/stok-defteri-muhur");
    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await ledger.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
    at("2026-12-11T05:01:00+03:00");
    for (const branchId of ["tuzla", "marina"]) assert.equal((await core.finalizeLedgerOpening(branchId)).status, "donduruldu");
  });
  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });
  async function setCount(month: string, branchId: string, ingredientId: number, qty: number) {
    const factor = ingredientId === cups ? 1 : 1000;
    await db.delete(s.stockCounts).where(and(eq(s.stockCounts.month, month), eq(s.stockCounts.branchId, branchId), eq(s.stockCounts.ingredientId, ingredientId)));
    await db.insert(s.stockCounts).values({ month, branchId, ingredientId, qty, factor });
  }
  const view = (branchId: string) => reader.loadLedgerView(branchId, undefined, { seal: true });
  const periods = (branchId: string) => db.select().from(P).where(eq(P.branchId, branchId)).orderBy(asc(P.startsOn));
  const nextOf = async (branchId: string) => (await periods(branchId))[1].openingLayers as LedgerOpening;
  /** Dönemin sayım farkı satırları: kalem, kaynak, miktar, değer */
  const diffRows = async (periodId: number) =>
    (await db.select().from(M).where(and(eq(M.periodId, periodId), eq(M.kind, "sayim_farki"))).orderBy(asc(M.id))).map((m) => [m.ingredientId, m.ref, m.qty, m.value]);
  const nothing = async (branchId: string) => {
    const [dec] = await periods(branchId);
    return core.resealLedgerPeriod(branchId, { by: "Yönetici", periodId: dec.id });
  };

  test("mühür: iki şube, Aralık sayımıyla; fotoğraf mühür anının su ve buzunu tutar", async () => {
    at("2027-01-02T12:00:00+03:00");
    for (const [b, kg] of [["tuzla", 0.15], ["marina", 0.3]] as const) {
      await setCount("2026-12", b, coffee, kg);
      await setCount("2026-12", b, cups, 8);
      await setCount("2026-12", b, ice, 2);
      const st = (await view(b)).seal;
      const r = await ledger.sealStockLedger({ branchId: b, periodId: st?.periodId ?? 0, closingMonth: st?.closingMonth ?? "" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
      assert.equal((await view(b)).reseal, null, `${b}: mühürden hemen sonra kart yok`);
      const [dec] = await periods(b);
      assert.deepEqual((dec.sealInputs as SealInputs).water, [ice], `${b}: fotoğrafta su ve buz`);
      const coffeeLine = (dec.summary as LedgerSealSummary).lines.find((l) => l.ingredientId === coffee);
      assert.ok(coffeeLine?.diff && coffeeLine.diff.qty < 0, `${b}: çekirdekte eksi fark`);
    }
  });

  test("birim ailesi sonradan değişir (bardak adet → gr): kart yok, yeniden mühür bir şey yazmaz", async () => {
    await db.update(s.ingredients).set({ unit: "gr", countUnit: "KG" }).where(eq(s.ingredients.id, cups));
    try {
      for (const b of ["tuzla", "marina"]) {
        assert.equal((await view(b)).reseal, null, `${b}: kart yok`);
        assert.deepEqual(await nothing(b), { status: "yok", reason: core.RESEAL_NOTHING_TEXT }, `${b}: yazılmaz`);
      }
    } finally {
      await db.update(s.ingredients).set({ unit: "adet", countUnit: "ADET" }).where(eq(s.ingredients.id, cups));
    }
  });

  test("su ve buz sonradan değişir (çekirdek su olur, buz çıkar): kart yok, yeniden mühür yazmaz; sonra gerçek düzeltme yalnız o kalemi değiştirir", async () => {
    await db.update(s.ingredients).set({ priceSource: "water" }).where(eq(s.ingredients.id, coffee));
    await db.update(s.ingredients).set({ priceSource: "manual" }).where(eq(s.ingredients.id, ice));
    for (const [b, cupsNow] of [["tuzla", 9], ["marina", 7]] as const) {
      const [dec] = await periods(b);
      const diffBefore = await diffRows(dec.id);
      const nextBefore = await nextOf(b);
      assert.equal((await view(b)).reseal, null, `${b}: kart yok (sayım değişmedi)`);
      assert.deepEqual(await nothing(b), { status: "yok", reason: core.RESEAL_NOTHING_TEXT }, `${b}: yazılmaz`);

      // Gerçek düzeltme: yalnız bardak
      await setCount("2026-12", b, cups, cupsNow);
      const st = (await view(b)).reseal;
      assert.ok(st, `${b}: kart`);
      assert.deepEqual(st.changes.map((c) => [c.ingredientId, c.before, c.after]), [[cups, 8, cupsNow]], `${b}: yalnız bardak`);
      assert.equal(st.extrasChanged, false, `${b}: su ve buz değişmedi`);
      const r = await ledger.resealStockLedger({ branchId: b, periodId: st.periodId, key: st.key });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
      const added = (await diffRows(dec.id)).slice(diffBefore.length);
      assert.deepEqual(added.map((m) => [m[0], m[1], m[2]]), [[cups, "sayim:2026-12#2", cupsNow - 8]], `${b}: tek satır, bardak`);
      const nextAfter = await nextOf(b);
      const line = (o: LedgerOpening, id: number) => o.lines.find((l) => l.ingredientId === id);
      assert.deepEqual(line(nextAfter, coffee), line(nextBefore, coffee), `${b}: çekirdek açılışta izlenen kalem, aynen`);
      assert.deepEqual(nextAfter.extras, nextBefore.extras, `${b}: su ve buz satırı aynen`);
      assert.equal(line(nextAfter, cups)?.qty, cupsNow, `${b}: bardak yenilendi`);
      assert.equal((await view(b)).reseal, null, `${b}: kart kalktı`);
    }
  });
});
