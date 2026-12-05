// Sürekli stok defteri: yeniden mühür, gerçek Postgres'te (ST1-6 dilim 6-3b; docs/STOK-DEFTERI.md §10e, migration 0122).
//
// Kanıtlananlar (Tuzla faturalı, Marina faturasız; Tuzla → Marina transferi, şubeler ayrı ayrı):
// 1. Asıl doğruluk: mühür → sayım düzeltmesi → yeniden mühür, düzeltilmiş sayımla baştan mühürle AYNI (özet, sayım farkı
//    toplamları, sonraki dönemin açılışı). Yalnız değişen kalem için ek fark satırı (`sayim:<ay>#n`); eski satırlar değişmez;
//    iki yeniden mühür (#2, #3); her yeniden mühür bir kayıt (önceki özet ve açılış saklı). Personel yeniden mühürleyemez.
// 2. Transfer: gönderen önce (Aralık) ve alıcı önce (Ocak) mühürlendikten sonra iki şube de yeniden mühürlenir; transfer
//    satırları değişmez, iki şubenin transfer toplamı 0; yeniden mühür karşı şubenin kilidini de alır.
// 3. Yarış: hesaptan sonra kilitten önce sayım ya da dönemin faturası değişirse `bekliyor`, hiçbir şey yazılmaz.
// 4. Ret: eksik sayım; girdi fotoğrafı olmayan (eski sürümle mühürlenmiş) dönem; son mühürlü dönem değil; sonraki dönem açık
//    değil (durduruldu).
// 5. Sabah işi: mührün hesabında okuma hatası "okunamadı" der (yazılamadı değil), hata kaydına parametresiz düşer.
// 6. Tetik (0122): izinsiz ekleme, kayıtsız izin, yanlış dönemin izni, oturum düzeyi izin, fark dışı tür reddedilir; girdi
//    fotoğrafı değişmez; durdurulan dönem açılmaz ve mühürlenmez.
//
// Kendi geçici veritabanını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-yeniden-muhur-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { and, asc, eq, like, sql, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP, STOCK_LEDGER_GROUP } from "../src/lib/branch-settings/groups";
import {
  RESEAL_NO_INPUTS_TEXT,
  RESEAL_NOT_LAST_TEXT,
  SEAL_READ_FAILED_TEXT,
  type LedgerOpening,
  type LedgerSealSummary,
} from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `lm_st163b_${process.pid}`;
const P = s.stockLedgerPeriods;
const M = s.stockLedgerMoves;
const R = s.stockLedgerReseals;
const dialect = new PgDialect();

/** Sayılar göreli 1e-9 içinde, gerisi birebir (alan adları dahil) */
function approx(a: unknown, b: unknown, path = "") {
  if (typeof a === "number" && typeof b === "number") {
    assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${path}: ${a} ≠ ${b}`);
    return;
  }
  if (Array.isArray(a)) {
    assert.ok(Array.isArray(b) && a.length === b.length, `${path}: uzunluk`);
    a.forEach((x, i) => approx(x, (b as unknown[])[i], `${path}[${i}]`));
    return;
  }
  if (a && typeof a === "object") {
    assert.ok(b && typeof b === "object", `${path}: nesne`);
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b as object).sort(), `${path}: alanlar`);
    for (const k of Object.keys(a)) approx((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
    return;
  }
  assert.equal(a, b, path);
}

const dbError = (re: RegExp) => (e: unknown) => {
  const msg = `${(e as Error)?.message ?? ""} ${((e as { cause?: Error })?.cause?.message as string | undefined) ?? ""}`;
  assert.match(msg, re);
  return true;
};
const INSERT_DENIED = /mühürlü döneme yalnız yeniden mühürde sayım farkı satırı eklenir/;

describe("sürekli stok: yeniden mühür (dilim 6-3b)", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let testUrl = "";
  let db: DB;
  let ledger: typeof import("../src/server/actions/stok-defteri");
  let entries: typeof import("../src/server/actions/stok-girisi");
  let reader: typeof import("../src/server/data/stok-defteri");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let coffee = 0;
  let cups = 0;
  let asStaff = false;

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
    testUrl = url.href;
    Object.assign(process.env, { DATABASE_URL: url.href, DB_POOL_MAX: "10", AUTH_SECRET: "stok-yeniden-muhur-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    // Migration'lar sıfırdan (0122 dahil) taze veritabanına
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const me = async () => ({ ...a, role: "admin" as const, name: "Yönetici", branchId: null });
    const requireAdmin = async () => {
      if (asStaff) throw new Error("Bu işlem için yönetici yetkisi gerekir.");
      return me();
    };
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, getCurrentUser: me, ...dalCapabilities(me), requireAdmin });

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
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    [{ id: cups }] = await db
      .insert(s.ingredients)
      .values({ name: "Karton bardak", category: "Ambalaj", unit: "adet", packagePrice: 120, packageSize: 24, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 2 })
      .returning({ id: s.ingredients.id });
    await db.insert(s.parasutProductLinks).values({ productKey: "yeniden:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 });
    const months = ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"];
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => months.map((month) => ({ month, branchId }))));
    for (const [branchId, kg] of [["tuzla", 0.2], ["marina", 0.5]] as const) {
      await setCount("2026-11", branchId, coffee, kg);
      await setCount("2026-11", branchId, cups, 10);
    }

    ledger = await import("../src/server/actions/stok-defteri");
    entries = await import("../src/server/actions/stok-girisi");
    reader = await import("../src/server/data/stok-defteri");
    core = await import("../src/server/stok-defteri-muhur");

    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await ledger.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
    // Aralık: Tuzla'ya fatura (2 KG @ 0,5 TL/gr), Marina'ya mal girişi (1 KG, 450 TL), Tuzla → Marina 0,5 KG
    at("2026-12-20T12:00:00+03:00");
    await bill("2026-12-10", 2, 1000, "tuzla");
    const g = await entries.addStockEntries({ kind: "giris", date: "2026-12-12", lines: [{ ingredientId: coffee, qty: 1, unit: "KG", factor: 1000, amount: 450 }], note: null, supplier: null, clientKey: crypto.randomUUID(), branchId: "marina" });
    assert.equal(g.ok, true, !g.ok ? g.error : "");
    await transfer("2026-12-15", 0.5);
    // Açılışlar kesinleşir (mühür açılışa dokunmaz; çekirdek denetimde dönem satırı bire bir geri konur)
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
    const factor = ingredientId === coffee ? 1000 : 1;
    await db.delete(s.stockCounts).where(and(eq(s.stockCounts.month, month), eq(s.stockCounts.branchId, branchId), eq(s.stockCounts.ingredientId, ingredientId)));
    await db.insert(s.stockCounts).values({ month, branchId, ingredientId, qty, factor });
  }
  const dropCount = (month: string, branchId: string, ingredientId: number) =>
    db.delete(s.stockCounts).where(and(eq(s.stockCounts.month, month), eq(s.stockCounts.branchId, branchId), eq(s.stockCounts.ingredientId, ingredientId)));

  async function bill(date: string, kg: number, net: number, branchId: string) {
    const [row] = await db
      .insert(s.invoices)
      .values({ date, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, payable: net * 1.1, vat: net * 0.1, source: "parasut", origin: "parasut", branchId, companyWide: false })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `yeniden-${row.id}`, productKey: "yeniden:kahve", productName: "Espresso çekirdeği 1 KG", quantity: kg, unitPrice: net / kg, netTotal: net });
    return row.id;
  }
  async function transfer(date: string, kg: number) {
    const r = await entries.addStockTransfer({ fromBranchId: "tuzla", toBranchId: "marina", date, lines: [{ ingredientId: coffee, qty: kg, unit: "KG", factor: 1000, amount: null }], note: null, clientKey: crypto.randomUUID() });
    assert.equal(r.ok, true, !r.ok ? r.error : "");
  }
  const view = (branchId: string) => reader.loadLedgerView(branchId, undefined, { seal: true });
  async function seal(branchId: string) {
    const st = (await view(branchId)).seal;
    const r = await ledger.sealStockLedger({ branchId, periodId: st?.periodId ?? 0, closingMonth: st?.closingMonth ?? "" });
    assert.equal(r.ok, true, !r.ok ? r.error : "");
  }
  /** Ekrandaki düğmenin gönderdiği (kartın kimliği ve anahtarı) */
  async function reseal(branchId: string) {
    const st = (await view(branchId)).reseal;
    assert.ok(st, `${branchId}: kartta yeniden mühür uyarısı`);
    assert.equal(st.issue, null, `${branchId}: engel yok`);
    return ledger.resealStockLedger({ branchId, periodId: st.periodId, key: st.key });
  }
  const periods = (branchId: string) => db.select().from(P).where(eq(P.branchId, branchId)).orderBy(asc(P.startsOn));
  const resealRows = (periodId: number) => db.select().from(R).where(eq(R.periodId, periodId)).orderBy(asc(R.sealNo));
  /** Dönemin sayım farkı satırlarının kalem başına toplamı */
  async function diffSums(periodId: number) {
    const rows = await db.select().from(M).where(and(eq(M.periodId, periodId), eq(M.kind, "sayim_farki")));
    const out = new Map<number, { qty: number; value: number }>();
    for (const r of rows) {
      const t = out.get(r.ingredientId) ?? { qty: 0, value: 0 };
      out.set(r.ingredientId, { qty: t.qty + r.qty, value: t.value + r.value });
    }
    return out;
  }
  const allMoves = (periodId: number) => db.select().from(M).where(eq(M.periodId, periodId)).orderBy(asc(M.id));
  const transferRows = () => db.select().from(M).where(like(M.kind, "transfer%")).orderBy(asc(M.id));

  /** Mührün işlemi açılmadan hemen önce `between` çalışır (hesap yapıldı, kilit alınmadı) */
  const raceBefore = (between: () => Promise<unknown>) =>
    new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return async (fn: Parameters<DB["transaction"]>[0]) => {
          await between();
          return db.transaction(fn);
        };
      },
    });

  /** Tetikleri kapatıp çalıştırır (yalnız deneme düzeni: mührü geri almak, fotoğrafsız dönem kurmak) */
  async function withoutTriggers(fn: () => Promise<unknown>) {
    const tables = ["stock_ledger_moves", "stock_ledger_periods", "stock_ledger_reseals"];
    for (const t of tables) await db.execute(sql.raw(`ALTER TABLE ${t} DISABLE TRIGGER USER`));
    try {
      await fn();
    } finally {
      for (const t of tables) await db.execute(sql.raw(`ALTER TABLE ${t} ENABLE TRIGGER USER`));
    }
  }

  // ------------------------------------------------------------------ 1. Asıl doğruluk

  test("asıl doğruluk: mühür → sayım düzeltmesi → yeniden mühür (#2, #3) = düzeltilmiş sayımla baştan mühür; yalnız değişen kaleme fark satırı; personel yapamaz", async () => {
    at("2027-01-02T12:00:00+03:00");
    const [maxMove] = await db.select({ id: sql<number>`coalesce(max(${M.id}), 0)::int` }).from(M);
    const [decBefore] = await periods("tuzla");
    const periodsBefore = (await db.select({ id: P.id }).from(P)).map((p) => p.id);

    // (B) Düzeltilmiş sayımla baştan mühür: kayıt al, sonra mührü geri al (tetikler kapalı, yalnız deneme)
    await setCount("2026-12", "tuzla", coffee, 1.45);
    await setCount("2026-12", "tuzla", cups, 12);
    await setCount("2026-12", "marina", coffee, 1.6);
    await setCount("2026-12", "marina", cups, 10);
    await seal("tuzla");
    const [decB, janB] = await periods("tuzla");
    const sumB = decB.summary as LedgerSealSummary;
    const openB = janB.openingLayers as LedgerOpening;
    const diffB = await diffSums(decB.id);
    assert.ok(decB.sealInputs, "mühür girdi fotoğrafını yazar");
    await withoutTriggers(async () => {
      await db.delete(M).where(sql`${M.id} > ${maxMove.id}`);
      await db.delete(P).where(sql`${P.id} not in (${sql.join(periodsBefore.map((id) => sql`${id}`), sql`, `)})`);
      await db
        .update(P)
        .set({ status: decBefore.status, closingCountMonth: decBefore.closingCountMonth, summary: decBefore.summary, sealedAt: decBefore.sealedAt, sealedBy: decBefore.sealedBy, sealInputs: decBefore.sealInputs, openingLayers: decBefore.openingLayers })
        .where(eq(P.id, decBefore.id));
    });
    assert.deepEqual((await periods("tuzla"))[0], decBefore, "mühür geri alındı");

    // (A) Eski sayımla mühür, sonra düzeltme ve yeniden mühür
    await setCount("2026-12", "tuzla", coffee, 1.2);
    await setCount("2026-12", "tuzla", cups, 8);
    await seal("tuzla");
    const [decA, janA] = await periods("tuzla");
    const sumA = decA.summary as LedgerSealSummary;
    const openA = janA.openingLayers as LedgerOpening;
    assert.equal((await view("tuzla")).reseal, null, "sayım mühürdekiyle aynı: uyarı yok");
    const movesA = await allMoves(decA.id);

    // #2: yalnız çekirdek düzelir
    await setCount("2026-12", "tuzla", coffee, 1.45);
    const st2 = (await view("tuzla")).reseal!;
    assert.ok(st2, "uyarı");
    assert.deepEqual(st2.changes.map((c) => [c.name, c.before, c.after]), [["Espresso çekirdeği", 1200, 1450]]);
    assert.equal(st2.issue, null);
    assert.ok(st2.diffDelta !== null && st2.nextDelta !== null, "önizleme: para farkı");
    // Personel: eylem reddedilir, hiçbir şey yazılmaz
    asStaff = true;
    try {
      const denied = await ledger.resealStockLedger({ branchId: "tuzla", periodId: st2.periodId, key: st2.key });
      assert.equal(denied.ok, false);
    } finally {
      asStaff = false;
    }
    assert.equal((await resealRows(decA.id)).length, 0, "personel: kayıt yok");
    // Eski anahtar (ekran eskidi) reddedilir
    const stale = await ledger.resealStockLedger({ branchId: "tuzla", periodId: st2.periodId, key: "eski" });
    assert.deepEqual(stale, { ok: false, error: core.RESEAL_SCREEN_CHANGED_TEXT });
    const r2 = await ledger.resealStockLedger({ branchId: "tuzla", periodId: st2.periodId, key: st2.key });
    assert.equal(r2.ok, true, !r2.ok ? r2.error : "");
    assert.deepEqual(r2.ok && { sealNo: r2.data.sealNo, changed: r2.data.changed, moves: r2.data.moves }, { sealNo: 2, changed: 1, moves: 1 });
    assert.equal(r2.ok && r2.data.text, "1 kalemin sayım düzeltmesi deftere geçti (1 sayım farkı satırı eklendi).");
    assert.deepEqual(st2.todayPriced, [], "listede mühürden önce olan kalem: fotoğrafla değerlenir");
    const after2 = await allMoves(decA.id);
    assert.deepEqual(after2.slice(0, movesA.length), movesA, "eski satırlar değişmedi");
    const added2 = after2.slice(movesA.length);
    assert.deepEqual(added2.map((m) => [m.ingredientId, m.kind, m.ref, m.date]), [[coffee, "sayim_farki", "sayim:2026-12#2", "2026-12-31"]]);
    approx(added2[0].qty, 250, "çekirdek farkı 250 gr");
    const [row2] = await resealRows(decA.id);
    assert.deepEqual([row2.sealNo, row2.changedItems, row2.nextPeriodId, row2.branchId], [2, 1, janA.id, "tuzla"]);
    assert.deepEqual(row2.previousSummary, sumA, "önceki özet saklı");
    assert.deepEqual(row2.previousNextOpening, openA, "önceki açılış saklı");

    // #3: bardak düzelir; çekirdeğe yeni satır yok
    await setCount("2026-12", "tuzla", cups, 12);
    const r3 = await reseal("tuzla");
    assert.equal(r3.ok, true, !r3.ok ? r3.error : "");
    assert.deepEqual(r3.ok && { sealNo: r3.data.sealNo, changed: r3.data.changed, moves: r3.data.moves }, { sealNo: 3, changed: 1, moves: 1 });
    const added3 = (await allMoves(decA.id)).slice(after2.length);
    assert.deepEqual(added3.map((m) => [m.ingredientId, m.ref]), [[cups, "sayim:2026-12#3"]]);
    approx(added3[0].qty, 4, "bardak farkı 4 adet");

    // Baştan mühürle aynı: özet, sonraki açılış, kalem başına sayım farkı
    const [decR, janR] = await periods("tuzla");
    approx(decR.summary, sumB, "özet");
    approx(janR.openingLayers, openB, "sonraki açılış");
    const diffR = await diffSums(decR.id);
    assert.deepEqual([...diffR.keys()].sort(), [...diffB.keys()].sort());
    for (const [id, t] of diffB) approx(diffR.get(id), t, `sayım farkı ${id}`);
    assert.equal(decR.sealedBy, decA.sealedBy, "mührün kendisi (kim, ne zaman) değişmez");
    assert.deepEqual(decR.sealInputs, decA.sealInputs, "girdi fotoğrafı değişmez");
    assert.equal((await view("tuzla")).reseal, null, "uyarı kalktı");
    assert.equal((await resealRows(decA.id)).length, 2);
  });

  // ------------------------------------------------------------------ 2. Transfer, iki sıra

  test("gönderen önce (Aralık): Marina sonra mühürlenir; iki şube de yeniden mühürlenir; transfer satırları değişmez, toplam 0; karşı şubenin kilidi alınır", async () => {
    at("2027-01-02T13:00:00+03:00");
    await seal("marina");
    const transfersBefore = await transferRows();
    const [tDec] = await periods("tuzla");
    const tSummary = tDec.summary;
    // Marina'nın düzeltmesi Tuzla'yı değiştirmez
    await setCount("2026-12", "marina", coffee, 1.7);
    assert.equal((await view("tuzla")).reseal, null, "Tuzla'da uyarı yok (şubeler ayrı)");
    const rm = await reseal("marina");
    assert.equal(rm.ok, true, !rm.ok ? rm.error : "");
    assert.deepEqual((await periods("tuzla"))[0].summary, tSummary, "Tuzla'nın özeti değişmedi");

    // Tuzla'nın yeniden mührü Marina'nın kilidini de bekler (transfer çifti)
    await setCount("2026-12", "tuzla", coffee, 1.5);
    const holder = postgres(testUrl, { max: 1, onnotice: () => {} });
    try {
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let ready!: () => void;
      const isReady = new Promise<void>((r) => (ready = r));
      const done = holder.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext(${"stok-defteri:marina"}))`;
        ready();
        await held;
      });
      await isReady;
      const busy = await core.resealLedgerPeriod("tuzla", { by: "Yönetici", periodId: tDec.id, lockWaitMs: 300 });
      assert.deepEqual(busy, { status: "bekliyor", reason: core.LEDGER_BUSY_TEXT });
      release();
      await done;
    } finally {
      await holder.end();
    }
    assert.equal((await resealRows(tDec.id)).length, 2, "kilit beklerken yazılmadı");
    const rt = await reseal("tuzla");
    assert.equal(rt.ok, true, !rt.ok ? rt.error : "");
    assert.equal(rt.ok && rt.data.sealNo, 4);
    assert.deepEqual(await transferRows(), transfersBefore, "transfer satırları değişmedi");
    const [{ total }] = await db.select({ total: sql<number>`coalesce(sum(${M.value}), 0)::float8` }).from(M).where(like(M.kind, "transfer%"));
    approx(total, 0, "iki şubenin transfer toplamı");
  });

  test("alıcı önce (Ocak): Marina önce, Tuzla sonra mühürlenir; Tuzla'nın Aralık dönemi artık son değil; iki Ocak dönemi de yeniden mühürlenir", async () => {
    at("2027-01-20T12:00:00+03:00");
    await transfer("2027-01-10", 0.3);
    for (const [branchId, kg] of [["tuzla", 0.9], ["marina", 1.8]] as const) {
      await setCount("2027-01", branchId, coffee, kg);
      await setCount("2027-01", branchId, cups, 6);
    }
    at("2027-02-02T12:00:00+03:00");
    await seal("marina");
    await seal("tuzla");
    const transfersBefore = await transferRows();
    const [tDec, tJan] = await periods("tuzla");
    // Aralık sayımı yine düzeltilse de Aralık dönemi son mühürlü değil
    await setCount("2026-12", "tuzla", coffee, 1.55);
    const dec = await core.resealLedgerPeriod("tuzla", { by: "Yönetici", periodId: tDec.id });
    assert.deepEqual(dec, { status: "yok", reason: RESEAL_NOT_LAST_TEXT });
    await setCount("2026-12", "tuzla", coffee, 1.5);
    for (const branchId of ["marina", "tuzla"]) {
      await setCount("2027-01", branchId, cups, 7);
      const r = await reseal(branchId);
      assert.equal(r.ok, true, !r.ok ? r.error : "");
      assert.equal(r.ok && r.data.sealNo, 2);
    }
    assert.deepEqual(await transferRows(), transfersBefore, "transfer satırları değişmedi");
    const [{ total }] = await db.select({ total: sql<number>`coalesce(sum(${M.value}), 0)::float8` }).from(M).where(like(M.kind, "transfer%"));
    approx(total, 0, "iki şubenin transfer toplamı");
    assert.equal((await resealRows(tJan.id)).length, 1);
  });

  // ------------------------------------------------------------------ 3. Yarış

  test("yarış: hesaptan sonra kilitten önce sayım ya da dönemin faturası değişirse bekliyor, hiçbir şey yazılmaz", async () => {
    const [, tJan] = await periods("tuzla");
    const before = { moves: (await allMoves(tJan.id)).length, reseals: (await resealRows(tJan.id)).length, summary: tJan.summary };
    await setCount("2027-01", "tuzla", coffee, 0.95);
    const counted = await core.resealLedgerPeriod("tuzla", { by: "Yönetici", periodId: tJan.id, db: raceBefore(() => setCount("2027-01", "tuzla", coffee, 0.97)) });
    assert.deepEqual(counted, { status: "bekliyor", reason: core.COUNT_CHANGED_TEXT });
    let billId = 0;
    const invoiced = await core.resealLedgerPeriod("tuzla", {
      by: "Yönetici",
      periodId: tJan.id,
      db: raceBefore(async () => {
        billId = await bill("2027-01-15", 1, 500, "tuzla");
      }),
    });
    assert.deepEqual(invoiced, { status: "bekliyor", reason: core.INVOICES_CHANGED_TEXT });
    const [after] = (await periods("tuzla")).slice(1);
    assert.deepEqual({ moves: (await allMoves(tJan.id)).length, reseals: (await resealRows(tJan.id)).length, summary: after.summary }, before, "hiçbir şey yazılmadı");
    await db.delete(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, billId));
    await db.delete(s.invoices).where(eq(s.invoices.id, billId));
    const ok = await reseal("tuzla");
    assert.equal(ok.ok, true, !ok.ok ? ok.error : "");
  });

  // ------------------------------------------------------------------ 4. Ret

  test("ret: eksik sayım; girdi fotoğrafı olmayan dönem; sonraki dönem durdurulmuş (Tuzla ve Marina ayrı)", async () => {
    const [, tJan] = await periods("tuzla");
    // Eksik sayım: bardak silindi
    await dropCount("2027-01", "tuzla", cups);
    const incomplete = (await view("tuzla")).reseal!;
    assert.ok(incomplete && incomplete.issue && /sayım/i.test(incomplete.issue), JSON.stringify(incomplete?.issue));
    assert.equal(incomplete.diffDelta, null, "engel varken para önizlemesi yok");
    const r1 = await core.resealLedgerPeriod("tuzla", { by: "Yönetici", periodId: tJan.id });
    assert.deepEqual(r1, { status: "yok", reason: incomplete.issue });
    await setCount("2027-01", "tuzla", cups, 7);

    // Girdi fotoğrafı yok (6-3b'den önce mühürlenmiş gibi): uyarı nedenini söyler, yeniden mühür yapılmaz
    const [, mJan] = await periods("marina");
    const inputs = mJan.sealInputs;
    await withoutTriggers(() => db.update(P).set({ sealInputs: null }).where(eq(P.id, mJan.id)));
    await setCount("2027-01", "marina", coffee, 1.9);
    const noInputs = (await view("marina")).reseal!;
    assert.equal(noInputs.issue, RESEAL_NO_INPUTS_TEXT);
    assert.deepEqual(await core.resealLedgerPeriod("marina", { by: "Yönetici", periodId: mJan.id }), { status: "yok", reason: RESEAL_NO_INPUTS_TEXT });
    assert.equal((await view("tuzla")).reseal, null, "Tuzla etkilenmez");
    await withoutTriggers(() => db.update(P).set({ sealInputs: inputs }).where(eq(P.id, mJan.id)));

    // Durdurma: sonraki dönem açık değil
    const st = await ledger.stopStockLedger({ branchId: "marina" });
    assert.equal(st.ok, true, !st.ok ? st.error : "");
    assert.deepEqual(await core.resealLedgerPeriod("marina", { by: "Yönetici", periodId: mJan.id }), { status: "yok", reason: RESEAL_NOT_LAST_TEXT });
    assert.equal((await view("marina")).reseal?.issue ?? RESEAL_NOT_LAST_TEXT, RESEAL_NOT_LAST_TEXT);
  });

  // ------------------------------------------------------------------ 5. Sabah işi

  test("sabah işi: mührün hesabında okuma hatası 'okunamadı' der; hata kaydına parametresiz düşer", async () => {
    // Tuzla Şubat dönemi: açılış kesinleşmiş (Ocak mührü yazdı), Şubat sayımı tam; sayım 11 Mart'ta kesinleşmiş, mühür zamanı
    for (const [id, q] of [[coffee, 0.8], [cups, 5]] as const) await setCount("2027-02", "tuzla", id, q);
    at("2027-03-11T06:00:00+03:00");
    const failing = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "execute") return Reflect.get(target, prop, receiver);
        return async (q: SQL) => {
          const text = dialect.sqlToQuery(q).sql;
          if (text.includes('"stock_counts"')) throw Object.assign(new Error(`Failed query: ${text}\nparams: gizli-parametre-4711`), { query: text, params: ["gizli-parametre-4711"] });
          return target.execute(q);
        };
      },
    });
    const { runLedgerDailyStep } = await import("../src/server/stok-defteri-gunluk");
    const errors = console.error;
    console.error = () => {};
    let run;
    try {
      run = await runLedgerDailyStep({ db: failing as DB });
    } finally {
      console.error = errors;
    }
    const tuzla = run.branches.find((b) => b.branchId === "tuzla");
    assert.equal(tuzla?.error, SEAL_READ_FAILED_TEXT, JSON.stringify(run));
    assert.equal((await periods("tuzla"))[2].status, "acik", "hiçbir şey yazılmadı");
    // Hata kaydı (kayıt arka planda: kısa bekleme)
    let logged: (typeof s.errorLog.$inferSelect)[] = [];
    for (let i = 0; i < 50 && !logged.length; i++) {
      logged = await db.select().from(s.errorLog).where(like(s.errorLog.detail, "Sabah işi · stok defteri (mühür)%"));
      if (!logged.length) await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(logged.length, 1, "hata kaydı yazıldı");
    assert.doesNotMatch(JSON.stringify(logged[0]), /gizli-parametre-4711/);
  });

  // ------------------------------------------------------------------ 6. Tetik (en sonda: kalıcı kayıt yazar)

  test("tetik: izinsiz, kayıtsız, yanlış dönemin ve oturum düzeyi izinle ekleme reddedilir; fark dışı tür reddedilir; fotoğraf değişmez; durdurulan dönem açılmaz", async () => {
    const [, tJan] = await periods("tuzla");
    const [mDec] = await periods("marina");
    const row = { periodId: tJan.id, branchId: "tuzla", ingredientId: coffee, date: tJan.startsOn, kind: "sayim_farki" as const, qty: 1, value: 0.4, ref: "sayim:2027-01#9" };
    const one = postgres(testUrl, { max: 1, onnotice: () => {} });
    const insertSql = (tx: postgres.Sql | postgres.TransactionSql, kind = "sayim_farki") =>
      tx`insert into stock_ledger_moves (period_id, branch_id, ingredient_id, date, kind, qty, value, ref) values (${row.periodId}, 'tuzla', ${coffee}, ${row.date}, ${kind}, 1, 0.4, 'sayim:2027-01#9')`;
    const resealRow = (tx: postgres.TransactionSql, periodId: number, nextId: number, branchId: string) =>
      tx`insert into stock_ledger_reseals (period_id, next_period_id, branch_id, seal_no, previous_summary, previous_next_opening, changed_items, created_by)
         select ${periodId}, ${nextId}, ${branchId}, coalesce((select max(seal_no) from stock_ledger_reseals where period_id = ${periodId}), 1) + 1, p.summary, n.opening_layers, 0, 'test'
         from stock_ledger_periods p, stock_ledger_periods n where p.id = ${periodId} and n.id = ${nextId}`;
    const ROLLBACK = new Error("geri al");
    const rolled = (fn: (tx: postgres.TransactionSql) => Promise<unknown>) =>
      one
        .begin(async (tx) => {
          await fn(tx);
          throw ROLLBACK;
        })
        .catch((e) => {
          if (e !== ROLLBACK) throw e;
        });
    try {
      const [tFeb] = (await periods("tuzla")).slice(2);
      const [, mJan] = await periods("marina");
      await assert.rejects(db.insert(M).values(row), dbError(INSERT_DENIED), "izinsiz");
      await assert.rejects(
        rolled(async (tx) => {
          await tx`select set_config('stok_defteri.yeniden_muhur', ${String(tJan.id)}, true)`;
          await insertSql(tx);
        }),
        dbError(INSERT_DENIED),
        "kayıtsız izin",
      );
      await assert.rejects(
        rolled(async (tx) => {
          // Marina'nın son mühürlü dönemi Ocak (Aralık'ın kaydı 0123'ten beri kendisi reddedilir: son değil)
          const [, , mFeb] = await periods("marina");
          await resealRow(tx, mJan.id, mFeb.id, "marina");
          await tx`select set_config('stok_defteri.yeniden_muhur', ${String(mJan.id)}, true)`;
          await insertSql(tx);
        }),
        dbError(INSERT_DENIED),
        "öbür şubenin dönemiyle izin",
      );
      await assert.rejects(
        rolled(async (tx) => {
          await resealRow(tx, tJan.id, tFeb.id, "tuzla");
          await tx`select set_config('stok_defteri.yeniden_muhur', ${String(mDec.id)}, true)`;
          await insertSql(tx);
        }),
        dbError(INSERT_DENIED),
        "kayıt doğru dönemde, izin yanlış dönemde",
      );
      await assert.rejects(
        rolled(async (tx) => {
          await resealRow(tx, tJan.id, tFeb.id, "tuzla");
          await tx`select set_config('stok_defteri.yeniden_muhur', ${String(tJan.id)}, true)`;
          await insertSql(tx, "satis");
        }),
        dbError(INSERT_DENIED),
        "fark dışı tür",
      );
      // Doğru düzen geçer (geri alınır): kayıt + aynı işlemde izin + sayım farkı
      await rolled(async (tx) => {
        await resealRow(tx, tJan.id, tFeb.id, "tuzla");
        await tx`select set_config('stok_defteri.yeniden_muhur', ${String(tJan.id)}, true)`;
        await insertSql(tx);
      });
      // Oturum düzeyi izin (set_config(..., false)) ve önceki işlemin kaydı sonraki işlemde geçmez
      await one`select set_config('stok_defteri.yeniden_muhur', ${String(tJan.id)}, false)`;
      await one.begin((tx) => resealRow(tx, tJan.id, tFeb.id, "tuzla"));
      await assert.rejects(insertSql(one), dbError(INSERT_DENIED), "oturum düzeyi izin + önceki işlemin kaydı");
      await assert.rejects(
        one`update stock_ledger_periods set summary = summary || '{"deneme":1}'::jsonb where id = ${tJan.id}`,
        dbError(/mühürlü dönemin özeti yalnız yeniden mühürde değişir/),
        "özet de",
      );
      // Kaydın işlem bağı elle verilemez (tetik eklendiği işlemin kimliğini yazar)
      await one.begin(async (tx) => {
        const [{ id, txid, now }] = await tx`insert into stock_ledger_reseals (period_id, next_period_id, branch_id, seal_no, previous_summary, previous_next_opening, created_by, created_txid)
          select ${tJan.id}, ${tFeb.id}, 'tuzla', (select max(seal_no) + 1 from stock_ledger_reseals where period_id = ${tJan.id}), p.summary, n.opening_layers, 'test', txid_current() + 1000
          from stock_ledger_periods p, stock_ledger_periods n where p.id = ${tJan.id} and n.id = ${tFeb.id}
          returning id, created_txid as txid, txid_current() as now`;
        assert.ok(id);
        assert.equal(String(txid), String(now), "created_txid = eklendiği işlem");
      });

      // Girdi fotoğrafı değişmez (izinle de), boşaltılamaz
      await assert.rejects(
        rolled(async (tx) => {
          await resealRow(tx, tJan.id, tFeb.id, "tuzla");
          await tx`select set_config('stok_defteri.yeniden_muhur', ${String(tJan.id)}, true)`;
          await tx`update stock_ledger_periods set seal_inputs = seal_inputs || '{"deneme":1}'::jsonb where id = ${tJan.id}`;
        }),
        dbError(/girdi fotoğrafı yalnız mühürde yazılır/),
      );
      await assert.rejects(db.update(P).set({ sealInputs: null }).where(eq(P.id, tJan.id)), dbError(/girdi fotoğrafı yalnız mühürde yazılır/));

      // Durdurulan dönem (Marina Şubat) yeniden açılmaz ve mühürlenmez
      const [, , mFeb] = await periods("marina");
      assert.equal(mFeb.status, "durduruldu");
      for (const status of ["acik", "muhurlu"]) {
        await assert.rejects(db.update(P).set({ status: status as "acik" }).where(eq(P.id, mFeb.id)), dbError(/durdurulan dönem yeniden açılmaz ve mühürlenmez/), status);
      }
    } finally {
      await one.end();
    }
  });
});
