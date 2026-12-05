// Sürekli stok defteri: mühür koruması gerçek Postgres'te (ST1-6 dilim 6-3a; docs/STOK-DEFTERI.md §10d, migration 0121).
//
// Kanıtlananlar (Tuzla ve Marina ayrı ayrı):
// 1. Tetik: kesinleşmiş açılış izinsiz değişmez; özet ve kesinleşmiş açılış izinle de boşaltılamaz (SQL ya da JSON null); aynı
//    değeri yeniden yazmak serbest (IS DISTINCT FROM). Mühürlü dönemin hareketleri hiç değişmez ve silinmez; mühürlü dönem
//    silinmez, özeti dışında hiçbir alanı değişmez. Durdurma (açık → durduruldu) ve açılış dondurma (boş → dolu) takılmaz.
//    Yeniden mühür kaydı yalnız eklenir.
// 2. Geçiş (6-3b; 0122'den beri aynı işlemde o dönemin yeniden mühür kaydı da gerekir): işlem içinde
//    set_config('stok_defteri.yeniden_muhur', <mühürlü dönem>, true) yalnız o dönemin
//    özetine ve o dönemin kapanış sayımından açılan AÇIK dönemin açılışına izin verir; başka kimlik (kendi kimliği, öbür
//    şubenin mühürlü dönemi) geçmez; durdurulmuş dönemde geçmez; işlem bitince (geri alınsa da yazılsa da) aynı bağlantıda kalmaz.
// 3. Sayım kilidi (paylaşımlı): aynı şubede açık bir sayım yazımı varken sayım kaydı beklemez; özel kilit tutulurken (mührün
//    yazımı) sayım, ek kalem ve listeye ekleme en çok 5 sn bekler, "yeniden kaydedin" der ve hiçbir şey yazmaz; öbür şubenin
//    sayımı beklemez.
// 4. Yarış: damga okunduktan sonra ya da hesaptan sonra kilitten önce kaydedilen sayım mührü durdurur (geçici, hiçbir satır
//    yazılmaz); damgadan önce kaydedilen sayım mühre girer (mühürdeki sayım veritabanındakidir); aynı değeri yeniden kaydetmek
//    durdurmaz. Açılış dondurma da damgadan sonra kaydedilen sayımla dondurmaz. Gerçek eşzamanlılıkta mühür açık sayım yazımını
//    bekler, bitince değişikliği görür. Mührün yazımı sürerken gelen personel kaydı mührü bekler ve kilitten sonra dönemi
//    mühürlü bulur. Damgada malzemelerin birimi ve fiyat kaynağı da var (ad ve paket fiyatı yok): damgadan sonra ya da hesaptan
//    sonra birim ailesi ya da su ve buz değişirse Tuzla'nın mührü yazılmaz; Marina'da iki model okuması arasında kalem su ve buz
//    yapılınca da yazılmaz (eskiden dondurulmamış açılış kalemi "su" diye sıfır değerle, yeni açılış izlenen kalem diye yazıyordu).
// 5. Açık soru 1 (karar b): personel herhangi bir şubede mühürlü olan aya listeye kalem ekleyemez ve kalemi o aya öne çekemez;
//    listede olan adı yazan "zaten sayım listesinde" iletisini görür; yönetici ekler, uyarı görür.
// 6. Açılışın değeri kilidin içinde: hesaptan sonra sonraki dönemin açılışı (geçişle) değiştiyse mühür yazmaz. Veritabanı mührü
//    geri çevirirse düğme ve sabah işi kısa sade satır verir; tam hata yalnız sunucu günlüğünde.
// 7. Geri yükleme: mühürlü dönemli yedek boş veritabanına (migration'lar + TRUNCATE + INSERT) ve dolu veritabanına (--sil)
//    yüklenir; satırlar aynı, tetikler hedefte çalışır.
//
// Kendi geçici veritabanlarını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-muhur-koruma-db.test.ts

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { and, asc, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { stokDefteriStep } from "../src/lib/job-health";
import {
  adminSealedListNote,
  COUNT_LEDGER_BUSY_TEXT,
  SEAL_WRITE_FAILED_TEXT,
  STAFF_SEALED_COUNT_MESSAGE,
  staffSealedListIssue,
  type LedgerOpening,
  type LedgerSealSummary,
} from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_koruma_${process.pid}`;
const RESTORE_DB = `laffogato_stok_koruma_geri_${process.pid}`;

const P = s.stockLedgerPeriods;
const M = s.stockLedgerMoves;
const R = s.stockLedgerReseals;

/** Postgres hatasının iletisi (sürücü sarmalasa da) */
const dbError = (re: RegExp) => (e: unknown) => {
  const msg = `${(e as Error)?.message ?? ""} ${((e as { cause?: Error })?.cause?.message as string | undefined) ?? ""}`;
  assert.match(msg, re);
  return true;
};
const SEALED_ROW = /mühürlü dönem değişmez/;
const SEALED_SUMMARY = /mühürlü dönemin özeti yalnız yeniden mühürde değişir/;
const FROZEN_OPENING = /kesinleşmiş açılış yalnız yeniden mühürde değişir/;
const MOVES = /mühürlü dönemin hareketleri değişmez ve silinmez/;
const EMPTIED_SUMMARY = /mühürlü dönemin özeti boşaltılamaz/;
const EMPTIED_OPENING = /kesinleşmiş açılış boşaltılamaz/;
const dialect = new PgDialect();

describe("sürekli stok: mühür koruması (dilim 6-3a)", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let testUrl = "";
  let ledger: typeof import("../src/server/actions/stok-defteri");
  let counts: typeof import("../src/server/actions/stock");
  let countPage: typeof import("../src/app/panel/sayim/actions");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let gate: typeof import("../src/server/stok-defteri-muhurlu");
  let branches: typeof import("../src/server/branches");
  const who: { role: "admin" | "staff" } = { role: "admin" };
  let coffee = 0;
  let cups = 0;
  /** Sonraki testlerin kullandığı kimlikler ve görüntüler */
  const ids = { tuzlaDec: 0, tuzlaJan: 0, marinaDec: 0, marinaJan: 0 };
  let tuzlaFrozen: LedgerOpening | null = null;
  let tuzlaSealedJson = "";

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
    testUrl = url.href;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-muhur-koruma-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    // Boş şemadan bütün migration'lar (0121 dahil)
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const me = async () => ({ ...a, role: who.role, name: who.role === "admin" ? "Yönetici" : "Ayşe", branchId: null });
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: me,
      getCurrentUser: me,
      ...dalCapabilities(me),
      requireAdmin: async () => {
        if (who.role !== "admin") throw new Error("NEXT_REDIRECT yalnız yönetici");
        return me();
      },
    });

    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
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
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => ["2026-11", "2026-12", "2027-01"].map((month) => ({ month, branchId }))));
    // Kasım sayımı: Tuzla 10 KG çekirdek, 240 bardak; Marina 3 KG, 100 bardak
    await db.insert(s.stockCounts).values([
      { month: "2026-11", branchId: "tuzla", ingredientId: coffee, qty: 10, factor: 1000 },
      { month: "2026-11", branchId: "tuzla", ingredientId: cups, qty: 240, factor: 1 },
      { month: "2026-11", branchId: "marina", ingredientId: coffee, qty: 3, factor: 1000 },
      { month: "2026-11", branchId: "marina", ingredientId: cups, qty: 100, factor: 1 },
    ]);

    ledger = await import("../src/server/actions/stok-defteri");
    counts = await import("../src/server/actions/stock");
    countPage = await import("../src/app/panel/sayim/actions");
    core = await import("../src/server/stok-defteri-muhur");
    gate = await import("../src/server/stok-defteri-muhurlu");
    branches = await import("../src/server/branches");

    // İki şube 1 Aralık'ta Kasım sayımından başlatılır
    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await ledger.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    for (const name of [DB_NAME, RESTORE_DB]) await admin?.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.end();
  });

  afterEach(() => {
    who.role = "admin";
  });

  const periods = (branchId: string) => db.select().from(P).where(eq(P.branchId, branchId)).orderBy(asc(P.id));
  const moveCount = async (periodId: number) => (await db.select({ n: sql<number>`count(*)::int` }).from(M).where(eq(M.periodId, periodId)))[0].n;
  const sealedJson = async (id: number) => JSON.stringify(await core.loadSealedPeriod(id));
  const countOf = async (month: string, branchId: string, ingredientId: number) =>
    (await db.select({ qty: s.stockCounts.qty }).from(s.stockCounts).where(and(eq(s.stockCounts.month, month), eq(s.stockCounts.branchId, branchId), eq(s.stockCounts.ingredientId, ingredientId))))[0]?.qty ?? null;
  const setCount = (month: string, branchId: string, ingredientId: number, qty: number, factor: number) =>
    db
      .insert(s.stockCounts)
      .values({ month, branchId, ingredientId, qty, factor })
      .onConflictDoUpdate({ target: [s.stockCounts.month, s.stockCounts.branchId, s.stockCounts.ingredientId], set: { qty, factor } });

  /** Danışma kilidini bekleyen oturum sayısı en az `n` olana dek (süreye dayanmaz) */
  async function advisoryWaiters(n: number) {
    for (let i = 0; i < 1000; i++) {
      const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock' and wait_event = 'advisory'`;
      if (r.n >= n) return;
      await new Promise((res) => setTimeout(res, 10));
    }
    throw new Error(`danışma kilidini bekleyen ${n} oturum görülmedi`);
  }

  /** Başka bir işlemde kilidi tutar (bırakılana dek); `work` kilitten sonra aynı işlemde (yazılmamış sayım gibi) */
  function hold(lock: SQL, work?: (tx: Tx) => Promise<unknown>) {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let taken!: () => void;
    const ready = new Promise<void>((r) => (taken = r));
    const done = db.transaction(async (tx) => {
      await tx.execute(lock);
      if (work) await work(tx);
      taken();
      await held;
    });
    return {
      ready,
      release: async () => {
        release();
        await done;
      },
    };
  }

  /** Mührün işlemi açılmadan hemen önce `between` çalışır (hesap yapıldı, kilit alınmadı) */
  const raceBefore = (between: () => Promise<void>) =>
    new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return async (fn: Parameters<DB["transaction"]>[0]) => {
          await between();
          return db.transaction(fn);
        };
      },
    });

  /**
   * Mührün (ya da açılış dondurmanın) okumasının içine sayım yazımı sokar: `beforeStamp`/`afterStamp` sayımın damgasını okuyan
   * sorgudan (stock_counts) hemen önce ya da hemen sonra, `beforeTx` işlem açılmadan hemen önce; her biri bir kez
   */
  function racing(hooks: { beforeStamp?: () => Promise<void>; afterStamp?: () => Promise<void>; beforeTx?: () => Promise<void> }) {
    let stampSeen = false;
    return new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "execute") {
          return async (q: SQL) => {
            const hit = !stampSeen && dialect.sqlToQuery(q).sql.includes('"stock_counts"');
            if (hit) stampSeen = true;
            if (hit) await hooks.beforeStamp?.();
            const out = await target.execute(q);
            if (hit) await hooks.afterStamp?.();
            return out;
          };
        }
        if (prop === "transaction" && hooks.beforeTx) {
          return async (fn: Parameters<DB["transaction"]>[0]) => {
            await hooks.beforeTx?.();
            return db.transaction(fn);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
  }

  /**
   * Mührün iki model okumasının arasına `between` sokar: `sealLedgerPeriod` kendi modelini yükledikten sonra, `loadLedger` kendi
   * modelini yüklemeden önce (damgadan sonraki ilk `select`, Dönem kapanışı okuması, beklenmeden hemen önce); bir kez
   */
  function betweenModels(between: () => Promise<void>) {
    let stampSeen = false;
    let done = false;
    const defer = <T extends object>(obj: T): T =>
      new Proxy(obj, {
        get(t, prop) {
          const v = Reflect.get(t, prop, t);
          if (typeof v !== "function") return v;
          if (prop === "then") {
            return (res: (x: unknown) => unknown, rej: (e: unknown) => unknown) => {
              const first = !done;
              done = true;
              return (first ? between() : Promise.resolve()).then(() => v.call(t, res, rej), rej);
            };
          }
          return (...a: unknown[]) => {
            const out = v.apply(t, a);
            return out && typeof out === "object" ? defer(out) : out;
          };
        },
      });
    return new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "execute") {
          return async (q: SQL) => {
            const out = await target.execute(q);
            if (dialect.sqlToQuery(q).sql.includes('"stock_counts"')) stampSeen = true;
            return out;
          };
        }
        if (prop === "select" && stampSeen && !done) return (...a: Parameters<DB["select"]>) => defer(target.select(...a));
        return Reflect.get(target, prop, receiver);
      },
    });
  }

  /** Malzemenin birimini ya da fiyat kaynağını doğrudan değiştirir (hammadde kaydı gibi; defter kilidi almaz) */
  const setIngredient = (id: number, set: Partial<Pick<typeof s.ingredients.$inferInsert, "unit" | "priceSource" | "countUnit" | "name" | "packagePrice">>) =>
    db.update(s.ingredients).set(set).where(eq(s.ingredients.id, id));

  const ROLLBACK = new Error("geri al (deneme)");
  type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
  /** `fn`'i bir işlemde çalıştırır ve geri alır (kalıcı değişiklik yok); `fn`'in hatası fırlar */
  async function rolledBack(fn: (tx: Tx) => Promise<unknown>) {
    try {
      await db.transaction(async (tx) => {
        await fn(tx);
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    }
  }
  /**
   * Yeniden mührün geçişi (6-3b, migration 0122): aynı işlemde dönemin yeniden mühür kaydı (mühürlü dönem ve sonraki dönemi
   * varsa) + `set_config(..., true)`. Kayıt olmadan ayar tek başına geçmez (bkz. yeniden mühür DB testi).
   */
  async function bypass(tx: Tx, periodId: number | string) {
    const id = Number(periodId);
    if (Number.isInteger(id)) {
      await tx.execute(sql`insert into stock_ledger_reseals (period_id, next_period_id, branch_id, seal_no, previous_summary, previous_next_opening, changed_items, created_by)
        select p.id, n.id, p.branch_id, coalesce((select max(r.seal_no) from stock_ledger_reseals r where r.period_id = p.id), 1) + 1, p.summary, n.opening_layers, 0, 'test'
        from stock_ledger_periods p
        join lateral (select q.id, q.opening_layers from stock_ledger_periods q where q.branch_id = p.branch_id and q.starts_on > p.starts_on order by q.starts_on limit 1) n on n.opening_layers is not null
        where p.id = ${id} and p.status = 'muhurlu'`);
    }
    await tx.execute(sql`select set_config('stok_defteri.yeniden_muhur', ${String(periodId)}, true)`);
  }
  /** Yeniden mührün geçişi, sonra `fn`; işlem geri alınır */
  const withBypass = (periodId: number | string, fn: (tx: Tx) => Promise<unknown>) =>
    rolledBack(async (tx) => {
      await bypass(tx, periodId);
      await fn(tx);
    });

  // ------------------------------------------------------------------ 1. Kesinleşmiş açılış (açık dönem)

  test("tetik: açılış dondurma (boş → dolu) takılmaz; kesinleşmiş açılış izinsiz değişmez, boşaltılamaz; aynı değeri yazmak serbest (Tuzla)", async () => {
    at("2026-12-11T05:01:00+03:00");
    const fin = await core.finalizeLedgerOpening("tuzla");
    assert.equal(fin.status, "donduruldu");
    const [tp] = await periods("tuzla");
    const frozen = tp.openingLayers as LedgerOpening;
    assert.ok(frozen, "açılış donduruldu");
    tuzlaFrozen = frozen;
    // Aynı değer (IS DISTINCT FROM): tetik düşmez
    await db.update(P).set({ openingLayers: frozen }).where(eq(P.id, tp.id));
    const changed = { ...frozen, value: frozen.value + 1 };
    await assert.rejects(db.update(P).set({ openingLayers: changed }).where(eq(P.id, tp.id)), dbError(FROZEN_OPENING));
    await assert.rejects(db.update(P).set({ openingLayers: null }).where(eq(P.id, tp.id)), dbError(EMPTIED_OPENING), "boşaltılamaz");
    await assert.rejects(db.execute(sql`update stock_ledger_periods set opening_layers = 'null'::jsonb where id = ${tp.id}`), dbError(EMPTIED_OPENING), "JSON null da");
    // Geçiş yalnız bu dönemi açan MÜHÜRLÜ dönemin kimliğiyle: dönemin kendi kimliği geçmez (Kasım'ı kapatan mühürlü dönem yok)
    await assert.rejects(
      withBypass(tp.id, (tx) => tx.update(P).set({ openingLayers: changed }).where(eq(P.id, tp.id))),
      dbError(FROZEN_OPENING),
    );
    assert.deepEqual((await periods("tuzla"))[0].openingLayers, frozen, "açılış aynen duruyor");
    // Marina'nın açılışı dondurulmadı (mühür kendisi yazacak)
    assert.equal((await periods("marina"))[0].openingLayers, null);
  });

  test("açılış dondurma: damgadan sonra kaydedilen açılış sayımı Marina'nın açılışını dondurmaz (geçici, açılış boş kalır)", async () => {
    at("2026-12-11T05:01:00+03:00");
    const changing = racing({
      afterStamp: async () => {
        const r = await counts.saveStockCounts("2026-11", [{ ingredientId: coffee, qty: 3.1, base: 3 }], "marina");
        assert.equal(r.ok, true, !r.ok ? r.error : "");
      },
    });
    const res = await core.finalizeLedgerOpening("marina", { db: changing });
    assert.deepEqual(res, { status: "bekliyor", reason: core.COUNT_CHANGED_TEXT, wait: "gecici" });
    assert.equal((await periods("marina"))[0].openingLayers, null, "açılış boş");
    assert.equal(await countOf("2026-11", "marina", coffee), 3.1, "sayım yazıldı");
    // Sonraki testler Kasım sayımını 3 KG bekler (Marina'nın açılışını mühür yazar)
    await setCount("2026-11", "marina", coffee, 3, 1000);
  });

  // ------------------------------------------------------------------ 3. Sayım kilidi

  test("sayım kilidi: aynı şubede açık sayım yazımı varken beklemez; özel kilit tutulurken sayım, ek kalem ve listeye ekleme 5 sn sonra 'yeniden kaydedin' der, hiçbir şey yazmaz; Marina beklemez", async () => {
    at("2026-12-20T12:00:00+03:00");
    who.role = "staff";
    // (a) Tuzla'da başka bir kişinin sayım yazımı sürüyor (paylaşımlı kilit, işlem açık): bu kayıt beklemez
    const other = hold(gate.ledgerBranchSharedLock("tuzla"));
    await other.ready;
    const t0 = performance.now();
    const quick = await counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty: 4, base: null }], "tuzla");
    assert.equal(quick.ok, true, !quick.ok ? quick.error : "");
    assert.ok(performance.now() - t0 < 2_000, "paylaşımlı kilitler birbirini beklemez");
    await other.release();
    assert.equal(await countOf("2026-12", "tuzla", coffee), 4);

    // (b) Tuzla'nın kilidi özel biçimde tutuluyor (mührün yazım kısmı gibi): sayım, ek kalem ve listeye ekleme bekler
    const seal = hold(gate.ledgerBranchLock("tuzla"));
    await seal.ready;
    const started = performance.now();
    const waiting = Promise.all([
      counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty: 5, base: 4 }], "tuzla"),
      countPage.saveStaffStockExtras("2026-12", [{ name: "Peçete", unit: "PAKET", qty: 2 }], undefined, "tuzla"),
      // Liste ortak: listeye ekleme defteri olan bütün şubelerin kilidini alır (Marina formundan da)
      countPage.addCountItem({ month: "2026-12", name: "Fındık şurubu", group: "AMBALAJ", countUnit: "ADET", packageSize: 1, packagePrice: null, branchId: "marina" }),
    ]);
    await advisoryWaiters(3);
    // Marina'nın sayımı Tuzla'nın kilidini beklemez
    const m0 = performance.now();
    const marina = await counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty: 2.6, base: null }], "marina");
    assert.equal(marina.ok, true, !marina.ok ? marina.error : "");
    assert.ok(performance.now() - m0 < 2_000, "Marina beklemedi");
    const [c, e, item] = await waiting;
    assert.ok(performance.now() - started >= 4_500, "en çok 5 sn beklendi");
    for (const [name, r] of [
      ["sayım", c],
      ["ek kalem", e],
      ["listeye ekleme", item],
    ] as const) {
      assert.deepEqual(r, { ok: false, error: COUNT_LEDGER_BUSY_TEXT }, name);
    }
    // Özel kilidi mühür dışında mal girişi, transfer, iptal, başlatma ve durdurma da tutar: ileti nedeni mühür diye söylemez
    assert.equal(COUNT_LEDGER_BUSY_TEXT, "Stok defteri şu an başka bir kayıt yazıyor; birkaç saniye sonra yeniden kaydedin.");
    await seal.release();
    // Hiçbir şey yazılmadı: sayım, ek kalem ve kalem yok
    assert.equal(await countOf("2026-12", "tuzla", coffee), 4, "sayım yarım yazılmadı");
    assert.equal((await db.select().from(s.stockExtras).where(eq(s.stockExtras.branchId, "tuzla"))).length, 0, "ek kalem yazılmadı");
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.name, "Fındık şurubu"))).length, 0, "kalem açılmadı");
    // Kilit bırakılınca aynı kayıt yazılır
    assert.equal((await counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty: 5, base: 4 }], "tuzla")).ok, true);
    assert.equal(await countOf("2026-12", "tuzla", coffee), 5);
  });

  // ------------------------------------------------------------------ 4. Yarış

  test("damga: malzemenin birim ailesi ya da fiyat kaynağı damgadan sonra değişirse Tuzla'nın mührü yazılmaz (geçici, hiçbir satır yok); ad ve fiyat damgayı değiştirmez", async () => {
    await setCount("2026-12", "tuzla", coffee, 7.5, 1000);
    await setCount("2026-12", "tuzla", cups, 180, 1);
    at("2027-01-05T12:00:00+03:00");
    const [tp] = await periods("tuzla");
    const nothingWritten = async (label: string) => {
      assert.equal(await moveCount(tp.id), 0, `${label}: hiçbir hareket yazılmadı`);
      assert.deepEqual(
        (await periods("tuzla")).map((p) => [p.id, p.status]),
        [[tp.id, "acik"]],
        label,
      );
    };
    // Damga: birim ve fiyat kaynağı girer; ad ve paket fiyatı girmez (fiyat geçmişi tarihlidir); geri alınınca aynı
    const stamp = () => gate.countStamp(db, "tuzla", "2026-12");
    const s0 = await stamp();
    await setIngredient(coffee, { name: "Espresso çekirdeği (yeni ad)", packagePrice: 410 });
    assert.equal(await stamp(), s0, "ad ve fiyat damgayı değiştirmez");
    await setIngredient(coffee, { name: "Espresso çekirdeği", packagePrice: 400 });
    await setIngredient(coffee, { unit: "adet", countUnit: "ADET" });
    assert.notEqual(await stamp(), s0, "birim ailesi damgada");
    await setIngredient(coffee, { unit: "gr", countUnit: "KG" });
    await setIngredient(cups, { priceSource: "water" });
    assert.notEqual(await stamp(), s0, "fiyat kaynağı damgada");
    await setIngredient(cups, { priceSource: "manual" });
    assert.equal(await stamp(), s0, "geri alınınca aynı");
    // Marina'nın damgası da birimi görür (malzeme işletmede ortak)
    const m0 = await gate.countStamp(db, "marina", "2026-12");
    await setIngredient(coffee, { unit: "adet", countUnit: "ADET" });
    assert.notEqual(await gate.countStamp(db, "marina", "2026-12"), m0, "Marina'nın damgası");
    await setIngredient(coffee, { unit: "gr", countUnit: "KG" });

    const sealWith = (d: DB) => core.sealLedgerPeriod("tuzla", { by: "Yönetici", manual: true, db: d });
    // (a) Damga okunduktan hemen sonra birim ailesi değişti (gr → adet): kilidin içinde damga değişmiş bulunur
    assert.deepEqual(await sealWith(racing({ afterStamp: () => setIngredient(coffee, { unit: "adet", countUnit: "ADET" }).then(() => {}) })), {
      status: "bekliyor",
      reason: core.COUNT_CHANGED_TEXT,
      wait: "gecici",
    });
    await nothingWritten("birim");
    await setIngredient(coffee, { unit: "gr", countUnit: "KG" });
    // (b) Hesaptan sonra, kilitten önce fiyat kaynağı değişti (su ve buz)
    assert.deepEqual(await sealWith(raceBefore(() => setIngredient(cups, { priceSource: "water" }).then(() => {}))), {
      status: "bekliyor",
      reason: core.COUNT_CHANGED_TEXT,
      wait: "gecici",
    });
    await nothingWritten("fiyat kaynağı");
    await setIngredient(cups, { priceSource: "manual" });
  });

  test("yarış: okuma sırasında ya da hesaptan sonra kilitten önce kaydedilen sayım Tuzla'nın mührünü durdurur (geçici, hiçbir satır yok); damgadan önce kaydedilen sayım mühre girer; aynı değeri yeniden kaydetmek durdurmaz; dolu açılış yeniden yazılmaz", async () => {
    // Aralık sayımı (iki şube, tam)
    await setCount("2026-12", "tuzla", coffee, 7.5, 1000);
    await setCount("2026-12", "tuzla", cups, 180, 1);
    await setCount("2026-12", "marina", coffee, 2.6, 1000);
    await setCount("2026-12", "marina", cups, 70, 1);
    at("2027-01-05T12:00:00+03:00");
    const [tp] = await periods("tuzla");
    const save = (qty: number, base: number) => async () => {
      const r = await counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty, base }], "tuzla");
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    };
    const nothingWritten = async (label: string) => {
      assert.equal(await moveCount(tp.id), 0, `${label}: hiçbir hareket yazılmadı`);
      assert.deepEqual(
        (await periods("tuzla")).map((p) => [p.id, p.status]),
        [[tp.id, "acik"]],
        label,
      );
    };
    const sealWith = (d: DB) => core.sealLedgerPeriod("tuzla", { by: "Yönetici", manual: true, db: d });

    // (a) Damga okunduktan hemen sonra, model yüklenmeden: model yeni sayımı okur, kilidin içinde damga değişmiş bulunur
    assert.deepEqual(await sealWith(racing({ afterStamp: save(7.4, 7.5) })), { status: "bekliyor", reason: core.COUNT_CHANGED_TEXT, wait: "gecici" });
    await nothingWritten("damgadan sonra");
    // (b) Hesaptan sonra, kilitten önce
    assert.deepEqual(await sealWith(raceBefore(save(7.3, 7.4))), { status: "bekliyor", reason: core.COUNT_CHANGED_TEXT, wait: "gecici" });
    await nothingWritten("kilitten önce");

    // (c) Damgadan hemen önce kaydedilen sayım mühre girer (inceleme: damga modelden SONRA okunuyordu; model eski sayımı, damga
    // yeniyi görüyor, mühür eski sayımla yazılıyordu). İşlemden hemen önce aynı değeri yeniden kaydetmek (kişi ve zaman değişir,
    // miktar aynı) damgayı değiştirmez: mühür yazılır
    const ok = await sealWith(racing({ beforeStamp: save(7.2, 7.3), beforeTx: save(7.2, 7.2) }));
    assert.equal(ok.status, "muhurlendi", JSON.stringify(ok));
    const [dec, jan] = await periods("tuzla");
    assert.deepEqual([dec.status, dec.closingCountMonth, jan.status, jan.openingCountMonth], ["muhurlu", "2026-12", "acik", "2026-12"]);
    assert.equal(await countOf("2026-12", "tuzla", coffee), 7.2);
    const line = (dec.summary as LedgerSealSummary).lines.find((l) => l.ingredientId === coffee)!;
    assert.ok(Math.abs((line.counted ?? 0) - 7200) < 1e-6, `mühürdeki sayım veritabanındaki sayım (${line.counted})`);
    const next = (jan.openingLayers as LedgerOpening).lines.find((l) => l.ingredientId === coffee)!;
    assert.ok(Math.abs(next.qty - 7200) < 1e-6, `yeni açılış veritabanındaki sayımdan (${next.qty})`);
    // Dondurulmuş açılış yeniden yazılmadı (aynen); yeni dönemin açılışı mühürde yazıldı
    assert.deepEqual(dec.openingLayers, tuzlaFrozen);
    assert.ok((await moveCount(dec.id)) > 0);
    ids.tuzlaDec = dec.id;
    ids.tuzlaJan = jan.id;
    tuzlaSealedJson = await sealedJson(dec.id);
  });

  test("yarış (gerçek eşzamanlı): Marina'nın mührü açık sayım yazımını bekler, yazım bitince sayımın değiştiğini görür ve yazmaz; Tuzla'nın mührü aynı", async () => {
    at("2027-01-05T12:00:00+03:00");
    const [mp] = await periods("marina");
    // Başka bir kişi Marina'nın Aralık sayımını kaydediyor: paylaşımlı kilit alındı, satır yazıldı, işlem henüz bitmedi
    const writer = hold(gate.ledgerBranchSharedLock("marina"), (tx) =>
      tx
        .update(s.stockCounts)
        .set({ qty: 2.5 })
        .where(and(eq(s.stockCounts.month, "2026-12"), eq(s.stockCounts.branchId, "marina"), eq(s.stockCounts.ingredientId, coffee))),
    );
    await writer.ready;
    // Mühür eski sayımla hesaplar, sonra özel kilidi bekler (veritabanında görülür)
    const sealing = core.sealLedgerPeriod("marina", { by: "Yönetici", manual: true });
    await advisoryWaiters(1);
    await writer.release();
    assert.deepEqual(await sealing, { status: "bekliyor", reason: core.COUNT_CHANGED_TEXT, wait: "gecici" });
    assert.equal(await moveCount(mp.id), 0, "hiçbir hareket yazılmadı");
    assert.deepEqual(
      (await periods("marina")).map((p) => [p.status, p.openingLayers]),
      [["acik", null]],
    );
    assert.equal(await countOf("2026-12", "marina", coffee), 2.5, "sayım yazıldı");
    assert.equal(await sealedJson(ids.tuzlaDec), tuzlaSealedJson, "Tuzla'nın mühürlü dönemi aynı");
  });

  // ------------------------------------------------------------------ 5. Açık soru 1

  test("soru 1: personel herhangi bir şubede mühürlü olan aya listeye kalem ekleyemez (Marina'da Tuzla'nın mührüyle de); bu aya ekler; yönetici ekler, uyarı görür", async () => {
    at("2027-01-05T12:00:00+03:00");
    who.role = "staff";
    const add = (month: string, name: string, branchId: string) =>
      countPage.addCountItem({ month, name, group: "AMBALAJ", countUnit: "ADET", packageSize: 1, packagePrice: null, branchId });
    const viaMarina = await add("2026-12", "Badem sütü", "marina");
    assert.deepEqual(viaMarina, { ok: false, error: staffSealedListIssue("2026-12", ["Tuzla"]) });
    assert.equal(staffSealedListIssue("2026-12", ["Tuzla"]), "Aralık 2026 sayımı Tuzla'da mühürlendi; liste şubelerde ortak olduğu için bu aya kalem eklenmez. Malı Listede olmayanlar'a yazın; kalem içinde bulunduğumuz aydan eklenebilir.");
    assert.deepEqual(await add("2026-12", "Badem sütü", "tuzla"), { ok: false, error: STAFF_SEALED_COUNT_MESSAGE }, "kendi şubesi mühürlü");
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.name, "Badem sütü"))).length, 0, "kalem açılmadı");
    // Personelin Marina'daki Listede olmayanlar'ı açık (yalnız Tuzla mühürlü)
    assert.equal((await countPage.saveStaffStockExtras("2026-12", [{ name: "Peçete", unit: "PAKET", qty: 1 }], undefined, "marina")).ok, true);
    // Listede zaten olan adı yazan personel "zaten sayım listesinde" iletisini görür, "Listede olmayanlar'a yazın" değil (çift
    // sayıma iterdi): mühür denetimi yalnız yazan dallarda
    assert.deepEqual(await add("2026-12", "Espresso çekirdeği", "marina"), { ok: false, error: "“Espresso çekirdeği” zaten sayım listesinde." });
    // Bu ay (Ocak) mühürlü değil: eklenir, uyarı yok
    const jan = await add("2027-01", "Yulaf sütü", "marina");
    assert.equal(jan.ok && jan.data.sealedNote, null, JSON.stringify(jan));
    // Ocak'tan listede olan kalemi mühürlü Aralık'a öne çekmek yazımdır: personel yapamaz, kalem Ocak'tan kalır
    assert.deepEqual(await add("2026-12", "Yulaf sütü", "marina"), { ok: false, error: staffSealedListIssue("2026-12", ["Tuzla"]) });
    const [yulaf] = await db.select({ countFrom: s.ingredients.countFrom }).from(s.ingredients).where(eq(s.ingredients.name, "Yulaf sütü"));
    assert.equal(yulaf.countFrom, "2027-01");

    who.role = "admin";
    const adm = await add("2026-12", "Badem sütü", "marina");
    assert.ok(adm.ok, JSON.stringify(adm));
    assert.equal(adm.ok && adm.data.sealedNote, adminSealedListNote("2026-12", ["Tuzla"]));
    assert.equal(
      adminSealedListNote("2026-12", ["Tuzla"]),
      "Aralık 2026 sayımı Tuzla şubesinde mühürlü. Eklenen kalem o şubenin mühürlü stok dönemine kendiliğinden geçmez; kalem sayılana dek o şubenin Aralık 2026 sayımı eksik görünür.",
    );
    assert.equal(
      adminSealedListNote("2026-12", ["Tuzla", "Marina"]),
      "Aralık 2026 sayımı Tuzla ve Marina şubelerinde mühürlü. Eklenen kalem bu şubelerin mühürlü stok dönemine kendiliğinden geçmez; kalem sayılana dek bu şubelerin Aralık 2026 sayımı eksik görünür.",
    );
    // Yönetici listede zaten olan adı yazınca da yalnız "zaten listede" (mühür uyarısı yok)
    assert.deepEqual(await add("2026-12", "Badem sütü", "marina"), { ok: false, error: "“Badem sütü” zaten sayım listesinde." });
    assert.equal(await sealedJson(ids.tuzlaDec), tuzlaSealedJson, "Tuzla'nın mühürlü dönemi aynı");
  });

  test("damga: Marina'nın iki model okuması arasında malzeme su ve buz yapılırsa mühür yazılmaz (geçici; dondurulmamış açılış boş kalır, hiçbir satır yok)", async () => {
    at("2027-01-05T12:00:00+03:00");
    const [badem] = await db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.name, "Badem sütü"));
    assert.equal((await counts.saveStockCounts("2026-12", [{ ingredientId: badem.id, qty: 3, base: null }], "marina")).ok, true);
    const [mp] = await periods("marina");
    assert.equal(mp.openingLayers, null, "açılış dondurulmamış");
    // Mühür kendi modelini (kahve izlenen kalem) okudu; defterin okuyucusu kahveyi su ve buz görür (açılışta "su" olarak)
    const res = await core.sealLedgerPeriod("marina", { by: "Yönetici", manual: true, db: betweenModels(() => setIngredient(coffee, { priceSource: "water" }).then(() => {})) });
    await setIngredient(coffee, { priceSource: "manual" });
    assert.deepEqual(res, { status: "bekliyor", reason: core.COUNT_CHANGED_TEXT, wait: "gecici" });
    assert.equal(await moveCount(mp.id), 0, "hiçbir hareket yazılmadı");
    assert.deepEqual(
      (await periods("marina")).map((p) => [p.id, p.status, p.openingLayers]),
      [[mp.id, "acik", null]],
    );
  });

  test("mührün yazımı sürerken gelen personel kaydı mührü bekler, kilitten sonra Marina'yı mühürlü bulur ve reddedilir; dondurulmamış açılışı mühür yazar", async () => {
    at("2027-01-05T12:00:00+03:00");
    // Yöneticinin eklediği kalem Marina'nın Aralık listesinde: sayılır (sayım tam)
    const [badem] = await db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.name, "Badem sütü"));
    assert.equal((await counts.saveStockCounts("2026-12", [{ ingredientId: badem.id, qty: 3, base: null }], "marina")).ok, true);
    who.role = "staff";
    const pending: { save: ReturnType<typeof counts.saveStockCounts> | null } = { save: null };
    // Mührün işlemi yazdı ama henüz bitmedi: personelin kaydı tam bu anda gelir
    const racing = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return async (fn: Parameters<DB["transaction"]>[0]) =>
          db.transaction(async (tx) => {
            const out = await fn(tx);
            pending.save = counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty: 9, base: 2.5 }], "marina");
            await advisoryWaiters(1);
            return out;
          });
      },
    });
    const res = await core.sealLedgerPeriod("marina", { by: "Yönetici", manual: true, db: racing });
    assert.equal(res.status, "muhurlendi", JSON.stringify(res));
    assert.ok(pending.save, "personelin kaydı gönderildi");
    assert.deepEqual(await pending.save, { ok: false, error: STAFF_SEALED_COUNT_MESSAGE }, "kilitten sonra mühürlü bulundu");
    assert.equal(await countOf("2026-12", "marina", coffee), 2.5, "personelin kaydı yazılmadı");
    const [dec, jan] = await periods("marina");
    assert.deepEqual([dec.status, jan.status], ["muhurlu", "acik"]);
    assert.ok(dec.openingLayers, "dondurulmamış açılışı mühür yazdı (boş → dolu)");
    ids.marinaDec = dec.id;
    ids.marinaJan = jan.id;
    // İki şube de mühürlü: personel Marina'dan da kendi şubesinin iletisini görür
    assert.deepEqual(
      await countPage.addCountItem({ month: "2026-12", name: "Hindistan cevizi sütü", group: "AMBALAJ", countUnit: "ADET", packageSize: 1, packagePrice: null, branchId: "marina" }),
      { ok: false, error: STAFF_SEALED_COUNT_MESSAGE },
    );
  });

  // ------------------------------------------------------------------ 1-2. Mühürlü dönemin tetiği ve geçiş

  test("tetik: mühürlü dönemin hareketleri değişmez ve silinmez; mühürlü dönem silinmez, özeti dışında değişmez; aynı değeri yazmak serbest", async () => {
    const [dec] = await periods("tuzla");
    const before = await sealedJson(dec.id);
    // Hareketler: her zaman yalnız ekleme (aynı değer de reddedilir)
    await assert.rejects(db.update(M).set({ qty: 1 }).where(eq(M.periodId, dec.id)), dbError(MOVES));
    await assert.rejects(db.update(M).set({ qty: sql`${M.qty}` }).where(eq(M.periodId, dec.id)), dbError(MOVES));
    await assert.rejects(db.delete(M).where(eq(M.periodId, dec.id)), dbError(MOVES));
    // Ekleme (0122): yalnız yeniden mühürde (aynı işlemde kayıt + geçiş) sayım farkı satırı; geri alınır. Ayrıntı: yeniden mühür DB testi
    const diffRow = { periodId: dec.id, branchId: "tuzla", ingredientId: coffee, date: "2026-12-31", kind: "sayim_farki" as const, qty: 1, value: 0.4, ref: "sayim:2026-12#2" };
    await assert.rejects(db.insert(M).values(diffRow), dbError(/mühürlü döneme yalnız yeniden mühürde sayım farkı satırı eklenir/), "geçişsiz");
    await withBypass(dec.id, (tx) => tx.insert(M).values(diffRow));
    // Dönem satırı
    await assert.rejects(db.delete(P).where(eq(P.id, dec.id)), dbError(/mühürlü dönem silinmez/));
    const changes: Partial<typeof P.$inferInsert>[] = [
      { status: "acik" },
      { status: "durduruldu" },
      { closingCountMonth: "2027-01" },
      { openingLayers: { ...(dec.openingLayers as LedgerOpening), value: 1 } },
      { sealedAt: new Date("2027-01-06T00:00:00Z") },
      { sealedBy: "Başkası" },
      { stoppedAt: new Date("2027-01-06T00:00:00Z") },
      { stoppedBy: "Başkası" },
      { createdBy: "Başkası" },
    ];
    for (const set of changes) await assert.rejects(db.update(P).set(set).where(eq(P.id, dec.id)), dbError(SEALED_ROW), JSON.stringify(Object.keys(set)));
    // Geçişle de: yeniden mühür yalnız özeti değiştirir
    await assert.rejects(
      withBypass(dec.id, (tx) => tx.update(P).set({ sealedBy: "Başkası" }).where(eq(P.id, dec.id))),
      dbError(SEALED_ROW),
    );
    const summary = { ...(dec.summary as Record<string, unknown>), denemeAlani: 1 };
    await assert.rejects(db.update(P).set({ summary }).where(eq(P.id, dec.id)), dbError(SEALED_SUMMARY), "geçişsiz");
    await assert.rejects(withBypass(ids.marinaDec, (tx) => tx.update(P).set({ summary }).where(eq(P.id, dec.id))), dbError(SEALED_SUMMARY), "öbür şubenin mühürlü dönemi");
    await assert.rejects(withBypass(ids.tuzlaJan, (tx) => tx.update(P).set({ summary }).where(eq(P.id, dec.id))), dbError(SEALED_SUMMARY), "sonraki dönemin kimliği");
    await withBypass(dec.id, (tx) => tx.update(P).set({ summary }).where(eq(P.id, dec.id)));
    // Özet izinle de boşaltılamaz (SQL NULL ya da JSON null); izinsiz de
    await assert.rejects(withBypass(dec.id, (tx) => tx.update(P).set({ summary: null }).where(eq(P.id, dec.id))), dbError(EMPTIED_SUMMARY), "geçişle NULL");
    await assert.rejects(withBypass(dec.id, (tx) => tx.execute(sql`update stock_ledger_periods set summary = 'null'::jsonb where id = ${dec.id}`)), dbError(EMPTIED_SUMMARY), "geçişle JSON null");
    await assert.rejects(db.update(P).set({ summary: null }).where(eq(P.id, dec.id)), dbError(EMPTIED_SUMMARY), "geçişsiz NULL");
    // Aynı değeri yazmak (IS DISTINCT FROM): geçişsiz serbest
    await db
      .update(P)
      .set({ status: "muhurlu", closingCountMonth: dec.closingCountMonth, summary: dec.summary, openingLayers: dec.openingLayers, sealedAt: dec.sealedAt, sealedBy: dec.sealedBy })
      .where(eq(P.id, dec.id));
    assert.equal(await sealedJson(dec.id), before, "mühürlü dönem aynı (geçişli yazımlar geri alındı)");
  });

  test("geçiş: sonraki AÇIK dönemin açılışı yalnız onu açan mühürlü dönemin kimliğiyle değişir; işlem bitince aynı bağlantıda kalmaz; durdurulan dönemde geçmez", async () => {
    const [, jan] = await periods("tuzla");
    const opening = jan.openingLayers as LedgerOpening;
    const changed = { ...opening, value: opening.value + 1 };
    const setJan = (tx: Tx) => tx.update(P).set({ openingLayers: changed }).where(eq(P.id, jan.id));
    await assert.rejects(db.update(P).set({ openingLayers: changed }).where(eq(P.id, jan.id)), dbError(FROZEN_OPENING), "geçişsiz");
    await assert.rejects(withBypass(jan.id, setJan), dbError(FROZEN_OPENING), "dönemin kendi kimliği");
    await assert.rejects(withBypass(ids.marinaDec, setJan), dbError(FROZEN_OPENING), "öbür şubenin mühürlü dönemi");
    await assert.rejects(withBypass("abc", setJan), dbError(FROZEN_OPENING), "bozuk değer");
    await withBypass(ids.tuzlaDec, setJan);
    assert.deepEqual((await periods("tuzla"))[1].openingLayers, opening, "geri alındı");
    // Doğru izinle de boşaltılamaz: boşaltılan açılış izinsiz yeniden yazılabilirdi (boştan dolu serbest)
    await assert.rejects(withBypass(ids.tuzlaDec, (tx) => tx.update(P).set({ openingLayers: null }).where(eq(P.id, jan.id))), dbError(EMPTIED_OPENING), "geçişle NULL");
    await assert.rejects(
      withBypass(ids.tuzlaDec, (tx) => tx.execute(sql`update stock_ledger_periods set opening_layers = 'null'::jsonb where id = ${jan.id}`)),
      dbError(EMPTIED_OPENING),
      "geçişle JSON null",
    );

    // Geçiş işlemle sınırlı: tek bağlantıda yazılan işlemden sonra da, geri alınan işlemden sonra da değer kalmaz
    const one = postgres(testUrl, { max: 1, onnotice: () => {} });
    try {
      await one.begin(async (tx) => {
        await tx`select set_config('stok_defteri.yeniden_muhur', ${String(ids.tuzlaDec)}, true)`;
        const [{ v }] = await tx`select current_setting('stok_defteri.yeniden_muhur', true) as v`;
        assert.equal(v, String(ids.tuzlaDec));
      });
      const [{ v: after }] = await one`select current_setting('stok_defteri.yeniden_muhur', true) as v`;
      assert.ok(after === "" || after === null, `yazılan işlemden sonra boş (${after})`);
      await assert.rejects(
        one.begin(async (tx) => {
          await tx`select set_config('stok_defteri.yeniden_muhur', ${String(ids.tuzlaDec)}, true)`;
          throw ROLLBACK;
        }),
        (e) => e === ROLLBACK,
      );
      const [{ v: afterRollback }] = await one`select current_setting('stok_defteri.yeniden_muhur', true) as v`;
      assert.ok(afterRollback === "" || afterRollback === null, `geri alınan işlemden sonra boş (${afterRollback})`);
      // postgres.js'in json'u düz JSON değeri ister (LedgerOpening arayüzü dizin imzası taşımaz)
      const changedJson = JSON.parse(JSON.stringify(changed)) as postgres.JSONValue;
      await assert.rejects(one`update stock_ledger_periods set opening_layers = ${one.json(changedJson)} where id = ${jan.id}`, dbError(FROZEN_OPENING), "sonraki ifade geçişsiz");
    } finally {
      await one.end();
    }

    // Durdurma (açık → durduruldu, açılış aynı) takılmaz; durdurulan dönemin açılışı geçişle de değişmez
    const st = await ledger.stopStockLedger({ branchId: "marina" });
    assert.equal(st.ok, true, !st.ok ? st.error : "");
    const [, mJan] = await periods("marina");
    assert.equal(mJan.status, "durduruldu");
    await assert.rejects(
      withBypass(ids.marinaDec, (tx) => tx.update(P).set({ openingLayers: { ...(mJan.openingLayers as LedgerOpening), value: 1 } }).where(eq(P.id, mJan.id))),
      dbError(FROZEN_OPENING),
    );
  });

  test("yeniden mühür kaydı yalnız eklenir; şubenin kullanım sayısına girer; mühürlü dönemi olan şubenin dönemleri veritabanında da silinmez", async () => {
    const [dec, jan] = await periods("tuzla");
    const usage = await branches.branchUsageCount(db, "tuzla");
    const [row] = await db
      .insert(R)
      .values({ periodId: dec.id, nextPeriodId: jan.id, branchId: "tuzla", sealNo: 2, previousSummary: dec.summary!, previousNextOpening: jan.openingLayers as LedgerOpening, changedItems: 0, createdBy: "test" })
      .returning();
    assert.equal(await branches.branchUsageCount(db, "tuzla"), usage + 1, "kullanım sayısına girer (şube silinmez)");
    await assert.rejects(db.update(R).set({ changedItems: 1 }).where(eq(R.id, row.id)), dbError(/yeniden mühür kaydı değişmez ve silinmez/));
    await assert.rejects(db.update(R).set({ changedItems: 0 }).where(eq(R.id, row.id)), dbError(/yeniden mühür kaydı değişmez ve silinmez/), "aynı değer de");
    await assert.rejects(db.delete(R).where(eq(R.id, row.id)), dbError(/yeniden mühür kaydı değişmez ve silinmez/));
    await assert.rejects(
      db.insert(R).values({ periodId: dec.id, nextPeriodId: jan.id, branchId: "tuzla", sealNo: 1, previousSummary: {}, previousNextOpening: jan.openingLayers as LedgerOpening }),
      dbError(/stock_ledger_reseals_no_ck/),
      "ilk mühür dönem satırındadır",
    );
    // Şube silme eylemi kullanım sayısıyla önce reddeder (Tuzla ve Marina zaten sabit); veritabanında da mühürlü dönem silinmez
    // Açık dönem de silinmez (0123); hangi satırın önce reddedildiği sıraya bağlı
    await assert.rejects(db.delete(P).where(eq(P.branchId, "tuzla")), dbError(/dönem silinmez/));
    assert.equal((await periods("tuzla")).length, 2);
  });

  // ------------------------------------------------------------------ 6. Açılışın değeri

  test("açılışın değeri kilidin içinde: hesaptan sonra Tuzla'nın Ocak açılışı (geçişle) değiştiyse mühür yazmaz", async () => {
    at("2027-02-05T12:00:00+03:00");
    // Ocak sayımı (Tuzla, tam: listedeki her kalem)
    const listed = await db.select({ id: s.ingredients.id, countUnit: s.ingredients.countUnit }).from(s.ingredients).where(isNotNull(s.ingredients.countUnit));
    for (const i of listed) await setCount("2027-01", "tuzla", i.id, i.id === coffee ? 6 : i.id === cups ? 120 : 1, i.countUnit === "KG" ? 1000 : 1);
    const [, jan] = await periods("tuzla");
    const opening = jan.openingLayers as LedgerOpening;
    const changed = { ...opening, value: opening.value + 1 };
    const reopened = raceBefore(async () => {
      await db.transaction(async (tx) => {
        await bypass(tx, ids.tuzlaDec);
        await tx.update(P).set({ openingLayers: changed }).where(eq(P.id, jan.id));
      });
    });
    const res = await core.sealLedgerPeriod("tuzla", { by: "Yönetici", manual: true, db: reopened });
    assert.equal(res.status, "bekliyor", JSON.stringify(res));
    assert.match(res.status === "bekliyor" ? res.reason : "", /dönemin açılışı bu arada düzeltildi/);
    assert.equal(res.status === "bekliyor" && res.wait, "gecici");
    assert.equal(await moveCount(jan.id), 0, "hiçbir hareket yazılmadı");
    const [, after] = await periods("tuzla");
    assert.equal(after.status, "acik");
    assert.deepEqual(after.openingLayers, changed, "açılış geçişle değişti (mühür onu yazmadı)");
  });

  test("veritabanı mührü geri çevirirse düğme ve sabah işi kısa sade satır verir (SQL ve özet yok); tam hata sunucu günlüğünde, hiçbir şey yazılmaz", async () => {
    at("2027-02-05T12:00:00+03:00");
    const [, jan] = await periods("tuzla");
    // Deneme tetiği: açık dönemi mühürlü yapan yazımı reddeder (0121'in tetiği ya da bir kısıt gibi)
    await db.execute(sql.raw(`CREATE FUNCTION deneme_muhur_red() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF OLD.status = 'acik' AND NEW.status = 'muhurlu' THEN RAISE EXCEPTION 'deneme: mühür reddedildi' USING ERRCODE = 'check_violation'; END IF;
      RETURN NEW; END $$`));
    await db.execute(sql.raw(`CREATE TRIGGER deneme_muhur_red BEFORE UPDATE ON stock_ledger_periods FOR EACH ROW EXECUTE FUNCTION deneme_muhur_red()`));
    const logged: unknown[][] = [];
    const errors = mock.method(console, "error", (...a: unknown[]) => void logged.push(a));
    try {
      // Düğme
      const button = await ledger.sealStockLedger({ branchId: "tuzla", periodId: jan.id, closingMonth: "2027-01" });
      assert.deepEqual(button, { ok: false, error: SEAL_WRITE_FAILED_TEXT });
      // Düğmenin hatası uygulamanın hata kaydına da düşer (kayıt arka planda yazılır); sorgunun parametreleri (özet JSON'u) yok
      let logRow: typeof s.errorLog.$inferSelect | undefined;
      for (let i = 0; i < 200 && !logRow; i++) {
        [logRow] = await db.select().from(s.errorLog).where(and(eq(s.errorLog.source, "action"), sql`${s.errorLog.message} like '%deneme: mühür reddedildi%'`));
        if (!logRow) await new Promise((r) => setTimeout(r, 10));
      }
      assert.ok(logRow, "hata kaydında");
      assert.doesNotMatch(`${logRow.message} ${logRow.stack ?? ""}`, /params|"lines"/, "kayıtta parametre ve özet yok");
      // Sabah işi (11 Şubat: Ocak sayımı kesinleşti)
      at("2027-02-11T08:30:00+03:00");
      const { runLedgerDailyStep } = await import("../src/server/stok-defteri-gunluk");
      const run = await runLedgerDailyStep();
      assert.deepEqual(
        run.branches.map((b) => [b.branchId, b.sealed, b.error]),
        [["tuzla", null, SEAL_WRITE_FAILED_TEXT]],
      );
      const step = stokDefteriStep(run)!;
      assert.deepEqual([step.code, step.error], ["error", `Tuzla: hata: ${SEAL_WRITE_FAILED_TEXT}`]);
      assert.doesNotMatch(JSON.stringify(step), /Failed query|params|"lines"|deneme: mühür/, "zile ve e-postaya SQL, parametre ya da özet gitmez");
    } finally {
      errors.mock.restore();
      await db.execute(sql.raw(`DROP TRIGGER deneme_muhur_red ON stock_ledger_periods; DROP FUNCTION deneme_muhur_red()`));
    }
    // Tam hata yalnız sunucu günlüğünde (düğme ve sabah işi: iki kez)
    const full = logged.filter((a) => /mühür yazılamadı/.test(String(a[0])) && /deneme: mühür reddedildi/.test(JSON.stringify(a[1], (_k, v) => (v instanceof Error ? `${v.message} ${(v.cause as Error | undefined)?.message ?? ""}` : v))));
    assert.equal(full.length, 2, "tam hata günlükte");
    assert.equal(await moveCount(jan.id), 0, "hiçbir hareket yazılmadı");
    assert.deepEqual(
      (await periods("tuzla")).map((p) => p.status),
      ["muhurlu", "acik"],
    );
  });

  // ------------------------------------------------------------------ 7. Geri yükleme

  test("geri yükleme: mühürlü dönemli yedek boş veritabanına ve dolu veritabanına (--sil) yüklenir; satırlar aynı, tetikler hedefte çalışır", async () => {
    const { writeBackupFile, ident } = await import("../src/server/backup/core");
    const { readBackupFile, restoreBackup } = await import("../src/server/backup/restore");
    const fingerprint = async (q: postgres.Sql, table: string) => {
      const [r] = await q.unsafe<{ n: number; md5: string }[]>(
        // created_txid (0122): yeniden mühür kaydının işlem bağı; eklendiği işlemin kimliğiyle yazılır, geri yüklemede de yenilenir
        `SELECT count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(t) - 'created_txid')::text, '|' ORDER BY t.id), '')) AS md5 FROM public.${ident(table)} t`,
      );
      return `${r.n}:${r.md5}`;
    };
    const TABLES = ["stock_ledger_periods", "stock_ledger_moves", "stock_ledger_reseals"];
    const src = db.$client;
    const want = await Promise.all(TABLES.map((t) => fingerprint(src, t)));
    const [{ sealed }] = await src<{ sealed: number }[]>`select count(*)::int as sealed from stock_ledger_periods where status = 'muhurlu'`;
    assert.equal(sealed, 2, "iki mühürlü dönem");
    const dir = mkdtempSync(join(tmpdir(), "laf-muhur-koruma-"));
    const targetUrl = new URL(SERVER_URL!);
    targetUrl.pathname = `/${RESTORE_DB}`;
    // Komut satırının istemcisi gibi (hazırlanmış sorgu yok: canlıdaki havuzlu bağlantı, scripts/restore.ts)
    const target = (await import("../src/server/db")).createDb(targetUrl.href, 1).$client;
    const log = console.log;
    try {
      const file = join(dir, "yedek.jsonl.gz");
      await writeBackupFile(src, file, { documents: true, createdBy: "test", app: "test" });
      const backup = await readBackupFile(file);
      console.log = () => {};
      // Boş veritabanı: migration'lar, TRUNCATE, INSERT (satır tetikleri TRUNCATE'te çalışmaz, INSERT serbest)
      await restoreBackup(target, backup, { wipe: false });
      assert.deepEqual(await Promise.all(TABLES.map((t) => fingerprint(target, t))), want, "boş hedef: satırlar aynı");
      // Dolu hedef (--sil): tablolar düşürülür, migration'lar yeniden (işlevler CREATE OR REPLACE), yine aynı
      await restoreBackup(target, backup, { wipe: true, safetyCopyPath: join(dir, "once.jsonl.gz") });
      console.log = log;
      assert.deepEqual(await Promise.all(TABLES.map((t) => fingerprint(target, t))), want, "dolu hedef: satırlar aynı");
      const triggers = await target<{ name: string }[]>`
        select t.tgname as name from pg_trigger t join pg_class c on c.oid = t.tgrelid
         where not t.tgisinternal and c.relname in ('stock_ledger_periods', 'stock_ledger_moves', 'stock_ledger_reseals') order by 1`;
      assert.deepEqual(
        triggers.map((t) => t.name),
        [
          "stock_ledger_moves_muhurlu_ekleme",
          "stock_ledger_moves_yalniz_ekleme",
          "stock_ledger_periods_ileri",
          "stock_ledger_periods_islem",
          "stock_ledger_periods_muhur",
          "stock_ledger_reseals_islem",
          "stock_ledger_reseals_yalniz_ekleme",
        ],
      );
      // Geri yüklemenin işlemi bittikten sonra mühürlü döneme hareket eklenmez (aynı işlemde eklenen dönem istisnası kalmaz)
      await assert.rejects(
        target`insert into stock_ledger_moves (period_id, branch_id, ingredient_id, date, kind, qty, value, ref)
          select id, branch_id, ${coffee}, starts_on, 'sayim_farki', 1, 0, 'sayim:x#2' from stock_ledger_periods where status = 'muhurlu' limit 1`,
        dbError(/mühürlü döneme yalnız yeniden mühürde sayım farkı satırı eklenir/),
      );
      await assert.rejects(target`update stock_ledger_moves set qty = qty + 1`, dbError(MOVES));
      await assert.rejects(target`delete from stock_ledger_periods where status = 'muhurlu'`, dbError(/mühürlü dönem silinmez/));
      await assert.rejects(target`delete from stock_ledger_reseals`, dbError(/yeniden mühür kaydı değişmez ve silinmez/));
    } finally {
      console.log = log;
      await target.end();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
