// Sürekli stok defteri: dilim 2'nin üç ön koşulu gerçek Postgres'te (ST1-6 dilim 2a; tasarım docs/planlar/surekli-stok.md
// §9.3, §10.1, §18 "Dilim 2'nin kendiliğinden mühür adımı ve Dönemi mühürle düğmesi şu üçü olmadan yayına çıkmaz").
//
// Kanıtlananlar (Tuzla ve Marina ayrı ayrı; transfer iki yönde):
// 1. Gelen transferin maliyeti gönderen şubenin saklı kaydından: Tuzla Aralık'ı mühürleyince Marina'nın 15 Aralık transferi
//    Tuzla'nın `stock_ledger_moves`'taki çıkışından okunur (tahmini değil); Marina'nın mührü bekletilmez; Marina'nın eldeki
//    stoğu = mühür özeti = saklanan satırlar; gönderen ÖNCE mühürlendiğinde gönderenin çıkış değeri = alıcının giriş değeri.
//    Ocak'ta ters yön: Marina önce mühürlenir, Tuzla'nın gelen transferleri Marina'nın kaydından okunur. Alıcı gönderenden
//    önce mühürlenince toplam her zaman korunmaz (plan §18 dördüncü ön koşul; tests/stok-defteri-muhur-transfer-db.test.ts).
// 2. Mühürlü döneme yazım reddi: mal girişi, düzeltme, transfer (iki şubeden biri mühürlüyse) ve iptal (kaydın tarihi)
//    panelde; ileti çift sayıma yönlendirmez (sayımda sayılan mal yeniden girilmez); kasanın ucunda yeni kayıt 400
//    `field: "donem"` (kasa her 400'ü kalıcı ret sayar), mühürden önce kabul edilmiş kaydın yeniden gönderimi 200
//    `tekrar: true`. Mühürlenmemiş şube (Marina) aynı gün için bugünkü gibi yazar.
//    Yarış: yazım şubenin defter kilidini alır (kilit tutulurken bekler; bekleyiş veritabanından gözlenir, süreye dayanmaz);
//    ters yönde aynı anda iki transfer kilitlenmez; mühür hesaptan sonra yazılan kaydı görürse yazmaz.
// 3. Yönetici elle mühürlediyse personelin o aya sayım düzeltme penceresi kapanır (sayım, ek kalemler, listeye ekleme ve
//    reçete önerisinin Yeni malzemesi; şubesi şube kapsamından: liste ortak olduğu için Marina kapsamında da eklenmez ama
//    iletisi başkadır, dilim 6-3a); ileti
//    miktar ve tutar taşımaz (K9); mühürlenmemiş şubede pencere bugünkü gibi açık; yöneticinin kaydı değişmez.
// Muhasebe özdeşlikleri her mühürde: açılış + Σhareket = beklenen; beklenen + fark = kapanış; saklanan satırlar = özet.
//
// Kendi geçici veritabanını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-muhur-yazim-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedHeaders } from "../src/lib/karaoke/signature";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { STAFF_SEALED_COUNT_MESSAGE, staffSealedListIssue, type LedgerSealSummary } from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_muhur_yazim_${process.pid}`;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const BASE = "https://ladmin.laffogato.net/api/panel/pos/stok";

const close = (actual: number, expected: number, label: string, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

describe("sürekli stok: mühürlü dönemin kapısı (dilim 2a)", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ledger: typeof import("../src/server/actions/stok-defteri");
  let entries: typeof import("../src/server/actions/stok-girisi");
  let writer: typeof import("../src/server/stok-girisi");
  let kasa: typeof import("../src/server/asilpos/stok-girisi");
  let counts: typeof import("../src/server/actions/stock");
  let countPage: typeof import("../src/app/panel/sayim/actions");
  let reader: typeof import("../src/server/data/stok-defteri");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let gate: typeof import("../src/server/stok-defteri-muhurlu");
  let recipes: typeof import("../src/server/actions/recipe-requests");
  let scope: typeof import("../src/server/branch-scope");
  const who: { role: "admin" | "staff" } = { role: "admin" };
  let coffee = 0;
  let cups = 0;
  let latte = 0;
  /** Kayıtların kimlikleri (sonraki testler kullanır) */
  const ids = { tuzlaDec2: 0, marinaDec3: 0, decTransfer: [] as number[], tuzlaSealed: 0, marinaSealed: 0 };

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
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-muhur-yazim-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const [cat] = await db.insert(s.categories).values({ name: "Kapı kahveleri", sortOrder: 1 }).returning({ id: s.categories.id });
    [{ id: latte }] = await db.insert(s.products).values({ categoryId: cat.id, name: "Kapı latte", size: "M", price: 120 }).returning({ id: s.products.id });
    await db.insert(s.recipeItems).values([
      { productId: latte, ingredientId: coffee, qty: 18, sortOrder: 1 },
      { productId: latte, ingredientId: cups, qty: 1, sortOrder: 2 },
    ]);
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => ["2026-11", "2026-12", "2027-01"].map((month) => ({ month, branchId }))));
    // Kasım sayımı: Tuzla 10 KG çekirdek, 240 bardak; Marina 3 KG, 100 bardak (açılış ay sonu fiyatıyla)
    await db.insert(s.stockCounts).values([
      { month: "2026-11", branchId: "tuzla", ingredientId: coffee, qty: 10, factor: 1000 },
      { month: "2026-11", branchId: "tuzla", ingredientId: cups, qty: 240, factor: 1 },
      { month: "2026-11", branchId: "marina", ingredientId: coffee, qty: 3, factor: 1000 },
      { month: "2026-11", branchId: "marina", ingredientId: cups, qty: 100, factor: 1 },
    ]);
    // Aralık gün sonları: Tuzla 5 Aralık 100 latte, Marina 6 Aralık 50 latte
    await dayEnd("2026-12-05", "tuzla", 100);
    await dayEnd("2026-12-06", "marina", 50);

    ledger = await import("../src/server/actions/stok-defteri");
    entries = await import("../src/server/actions/stok-girisi");
    writer = await import("../src/server/stok-girisi");
    kasa = await import("../src/server/asilpos/stok-girisi");
    counts = await import("../src/server/actions/stock");
    countPage = await import("../src/app/panel/sayim/actions");
    reader = await import("../src/server/data/stok-defteri");
    core = await import("../src/server/stok-defteri-muhur");
    gate = await import("../src/server/stok-defteri-muhurlu");
    recipes = await import("../src/server/actions/recipe-requests");
    scope = await import("../src/server/branch-scope");

    // İki şube 1 Aralık'ta Kasım sayımından başlatılır
    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await ledger.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
    // Aralık elle hareketleri panelden (yönetici): Tuzla 2 Aralık 50 bardak @5, Marina 3 Aralık 20 bardak @5; 15 Aralık Tuzla →
    // Marina 0,5 KG çekirdek (iki şube açık)
    at("2026-12-16T12:00:00+03:00");
    const t2 = await addEntry({ branchId: "tuzla", date: "2026-12-02", ingredientId: cups, qty: 50, unit: "ADET", amount: 250 });
    const m3 = await addEntry({ branchId: "marina", date: "2026-12-03", ingredientId: cups, qty: 20, unit: "ADET", amount: 100 });
    assert.equal(t2.ok && m3.ok, true, JSON.stringify([t2, m3]));
    ids.tuzlaDec2 = await lastEntryId("tuzla", "2026-12-02");
    ids.marinaDec3 = await lastEntryId("marina", "2026-12-03");
    const tr = await addTransfer("tuzla", "marina", "2026-12-15", 0.5);
    assert.equal(tr.ok, true, JSON.stringify(tr));
    ids.decTransfer = (await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.kind, "transfer")).orderBy(asc(s.stockEntries.id))).map((r) => r.id);
    assert.equal(ids.decTransfer.length, 2);

    // Aralık sayımı (iki şube, tam)
    await db.insert(s.stockCounts).values([
      { month: "2026-12", branchId: "tuzla", ingredientId: coffee, qty: 7.5, factor: 1000 },
      { month: "2026-12", branchId: "tuzla", ingredientId: cups, qty: 180, factor: 1 },
      { month: "2026-12", branchId: "marina", ingredientId: coffee, qty: 2.6, factor: 1000 },
      { month: "2026-12", branchId: "marina", ingredientId: cups, qty: 70, factor: 1 },
    ]);
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  afterEach(() => {
    who.role = "admin";
  });

  async function dayEnd(date: string, branchId: string, lattes: number) {
    const z = { zNo: 1, receipts: 1, zTotal: 0, cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
    await db.insert(s.posDayReports).values({ date, branchId, z, payments: [], ikram: [], source: "asilpos" as const }).onConflictDoNothing();
    await db.insert(s.posDailySales).values({ date, branchId, posName: "LATTE M", productId: latte, qty: lattes, revenue: lattes * 120 });
  }

  /** Bu veritabanında danışma kilidini (defter kilidi) bekleyen oturum sayısı en az `n` olana dek bekler (süre değil, durum) */
  async function advisoryWaiters(n: number) {
    for (let i = 0; i < 500; i++) {
      const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock' and wait_event = 'advisory'`;
      if (r.n >= n) return;
      await new Promise((res) => setTimeout(res, 10));
    }
    throw new Error(`danışma kilidini bekleyen ${n} oturum görülmedi`);
  }

  const factorOf = (unit: string) => (unit === "KG" ? 1000 : 1);
  function addEntry(o: { branchId: string; date: string; ingredientId: number; qty: number; unit: string; amount?: number | null; kind?: "giris" | "duzeltme"; note?: string }) {
    return entries.addStockEntries({
      kind: o.kind ?? "giris",
      date: o.date,
      lines: [{ ingredientId: o.ingredientId, qty: o.qty, unit: o.unit, factor: factorOf(o.unit), amount: o.amount ?? null }],
      note: o.note ?? (o.kind === "duzeltme" ? "Kayıt hatası" : null),
      supplier: null,
      clientKey: crypto.randomUUID(),
      branchId: o.branchId,
    });
  }
  function addTransfer(from: string, to: string, date: string, kg: number) {
    return entries.addStockTransfer({ fromBranchId: from, toBranchId: to, date, lines: [{ ingredientId: coffee, qty: kg, unit: "KG", factor: 1000, amount: null }], note: null, clientKey: crypto.randomUUID() });
  }
  const lastEntryId = async (branchId: string, date: string) =>
    (await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(and(eq(s.stockEntries.branchId, branchId), eq(s.stockEntries.date, date))).orderBy(asc(s.stockEntries.id))).at(-1)!.id;
  const entryCount = async () => (await db.select({ n: sql<number>`count(*)::int` }).from(s.stockEntries))[0].n;
  /** Ekrandaki düğmenin gönderdiği: açık dönem ve kapatan sayımın ayı (ekran okunduğu gibi) */
  const screen = async (branchId: string) => {
    const seal = (await reader.loadLedgerView(branchId, undefined, { seal: true })).seal;
    return { branchId, periodId: seal?.periodId ?? 0, closingMonth: seal?.closingMonth ?? "" };
  };
  const periods = (branchId: string) => db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, branchId)).orderBy(asc(s.stockLedgerPeriods.id));
  const moveCount = async (branchId: string) => (await db.select({ n: sql<number>`count(*)::int` }).from(s.stockLedgerMoves).where(eq(s.stockLedgerMoves.branchId, branchId)))[0].n;

  /** Kasanın imzalı mal girişi (şubenin anahtarıyla; `now` kasanın anı) */
  function kasaPost(branchId: string, body: Record<string, unknown>, now: Date) {
    const url = new URL(`${BASE}/giris?sube=${branchId}`);
    const text = JSON.stringify(body);
    const h = signedHeaders(SECRET, "POST", url, text, now.getTime());
    return kasa.receivePosStockEntry(
      { branchId, secret: SECRET, url, body: text, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"], now },
      { db, limiter: { hit: () => true } },
    );
  }
  const kasaEntry = (branchId: string, gun: string, anahtar: string) => ({ sube: branchId, gun, anahtar, kisi: "Ayşe", kalemler: [{ malzeme: cups, miktar: 10, birim: "ADET", carpan: 1 }] });

  /** Gelen transfer hareketleri (ref → değer, tahmini mi), okuyucudan */
  const incomingMoves = async (branchId: string, through?: string) =>
    (await reader.loadLedger(branchId, new Date(), through ? { through } : {})).view.lines
      .find((l) => l.ingredientId === coffee)!
      .moves.filter((m) => m.kind === "transfer_giris")
      .map((m) => ({ ref: m.ref!, date: m.date, value: m.value, estimated: Boolean(m.estimated) }));

  /** Mühürlü dönemin saklanan transfer satırları (ref → değer) */
  const storedTransfers = async (periodId: number, kind: "transfer_giris" | "transfer_cikis") =>
    new Map(
      (await db.select({ ref: s.stockLedgerMoves.ref, value: s.stockLedgerMoves.value }).from(s.stockLedgerMoves).where(and(eq(s.stockLedgerMoves.periodId, periodId), eq(s.stockLedgerMoves.kind, kind)))).map((r) => [r.ref!, r.value]),
    );

  /** Transfer çiftinin öbür satırı: giriş ref'i → çıkış ref'i */
  const pairRef = async (inRef: string) => {
    const inId = Number(inRef.split(":")[1]);
    const [row] = await db.select({ key: s.stockEntries.transferKey }).from(s.stockEntries).where(eq(s.stockEntries.id, inId));
    const [out] = await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(and(eq(s.stockEntries.transferKey, row.key!), sql`${s.stockEntries.qty} < 0`));
    return `giris:${out.id}`;
  };

  /** Özet kendi içinde ve saklanan satırlarla tutar (her malzemede, miktar ve değer) */
  const assertIdentities = (summary: LedgerSealSummary, moves: readonly { ingredientId: number; kind: string; qty: number; value: number }[], label: string) => {
    for (const l of summary.lines) {
      const byKind = new Map<string, { qty: number; value: number }>();
      for (const m of moves.filter((x) => x.ingredientId === l.ingredientId)) {
        const k = byKind.get(m.kind) ?? { qty: 0, value: 0 };
        k.qty += m.qty;
        k.value += m.value;
        byKind.set(m.kind, k);
      }
      const kinds = Object.values(l.kinds);
      for (const f of ["qty", "value"] as const) {
        close(l.opening[f] + kinds.reduce((a, k) => a + (k?.[f] ?? 0), 0), l.expected[f], `${label} ${l.name}: açılış + türler = beklenen (${f})`);
        close(l.expected[f] + (l.diff?.[f] ?? 0), l.closing[f], `${label} ${l.name}: beklenen + fark = kapanış (${f})`);
        close(byKind.get("baslangic")?.[f] ?? 0, l.opening[f], `${label} ${l.name}: başlangıç satırları = açılış (${f})`);
        for (const kind of new Set([...byKind.keys(), ...Object.keys(l.kinds)])) {
          if (kind === "baslangic" || kind === "sayim_farki") continue;
          close(byKind.get(kind)?.[f] ?? 0, l.kinds[kind as keyof typeof l.kinds]?.[f] ?? 0, `${label} ${l.name}: ${kind} satırları = özet (${f})`);
        }
        close(byKind.get("sayim_farki")?.[f] ?? 0, l.diff?.[f] ?? 0, `${label} ${l.name}: saklanan sayım farkı = özetteki fark (${f})`);
      }
    }
  };

  // ------------------------------------------------------------------ 1. Transferin maliyeti saklı kayıttan

  test("1 Ocak: kasanın 31 Aralık girişi mühürden önce kabul; Tuzla (gönderen) önce elle mühürlenir; Marina'nın 15 Aralık transferi Tuzla'nın saklı çıkışından okunur, toplam korunur, Marina'nın mührü bekletilmez", async () => {
    // Pazartesi 1 Ocak 12:00 (iş günü 1 Ocak): kasa dünkü (31 Aralık) girişi gönderir, Tuzla henüz mühürlenmedi
    at("2027-01-01T12:00:00+03:00");
    const accepted = await kasaPost("tuzla", kasaEntry("tuzla", "2026-12-31", "kasa-muhur-0001"), new Date());
    assert.deepEqual([accepted.status, accepted.body], [200, { ok: true, kayit: 1, tekrar: false }]);

    const before = await incomingMoves("marina", "2026-12-31");
    assert.equal(before.length, 1, "Marina'ya bir transfer");
    assert.equal(before[0].estimated, false, "mühürden önce: Tuzla'nın canlı yürüyüşünden");

    const res = await ledger.sealStockLedger(await screen("tuzla"));
    assert.equal(res.ok, true, !res.ok ? res.error : "");
    const [tDec, tJan] = await periods("tuzla");
    assert.deepEqual([tDec.status, tDec.closingCountMonth, tJan.status, tJan.startsOn], ["muhurlu", "2026-12", "acik", "2027-01-01"]);
    ids.tuzlaSealed = tDec.id;
    const tuzlaOuts = await storedTransfers(tDec.id, "transfer_cikis");
    const outRef = await pairRef(before[0].ref);
    assert.ok(tuzlaOuts.has(outRef), "Tuzla'nın 15 Aralık çıkışı saklandı");
    const stored = (await core.loadSealedPeriod(tDec.id))!;
    assert.ok(stored.moves.some((m) => m.ingredientId === cups && m.date === "2026-12-31" && m.kind === "giris"), "kasanın 31 Aralık girişi mühürde");

    // Mühürden sonra: Marina'nın okuyucusu (mühür sınırıyla ve bugüne kadar) transferi Tuzla'nın saklı kaydından okur
    const afterSeal = await incomingMoves("marina", "2026-12-31");
    const live = await incomingMoves("marina");
    for (const [label, list] of [["mühür sınırı", afterSeal], ["bugüne kadar", live]] as const) {
      assert.equal(list.length, 1, label);
      assert.equal(list[0].estimated, false, `${label}: tahmini değil (saklı kayıttan)`);
      // Bu senaryoda: Tuzla'nın 15 Aralık çıkışı açılış katmanından, kesimden sonraki girişe ve gelen transfere dayanmıyor (genel
      // değil: alıcı önce mühürlenince fark çıkabilir, tests/stok-defteri-muhur-transfer-db.test.ts)
      close(list[0].value, before[0].value, `${label}: bu senaryoda değer mühürden önceki canlı değerle aynı`);
      close(list[0].value, -tuzlaOuts.get(outRef)!, `${label}: alıcının giriş değeri = gönderenin saklı çıkış değeri`);
    }
    assert.deepEqual(await core.unreadableSourceTransfers("marina", "2026-12-01", "2026-12-31", new Date(), db), [], "Marina'nın mührü bekletilmez");
  });

  // ------------------------------------------------------------------ 2. Mühürlü döneme yazım reddi (Tuzla mühürlü, Marina açık)

  test("kasa: mühürden önce kabul edilen kaydın yeniden gönderimi 200 tekrar; yeni kayıt 400 donem (kalıcı ret, gün geçti değil); Marina aynı gün bugünkü gibi yazar; Tuzla'da bugün yazılır", async () => {
    at("2027-01-01T12:00:00+03:00");
    const now = new Date();
    const n = await entryCount();
    const again = await kasaPost("tuzla", kasaEntry("tuzla", "2026-12-31", "kasa-muhur-0001"), now);
    assert.deepEqual([again.status, again.body], [200, { ok: true, kayit: 1, tekrar: true }], "mühürden önce kabul edilmiş: hata değil, tekrar");
    const fresh = await kasaPost("tuzla", kasaEntry("tuzla", "2026-12-31", "kasa-muhur-0002"), now);
    assert.deepEqual([fresh.status, fresh.body], [400, { error: "invalid", field: "donem" }], "yeni kayıt: kasanın kalıcı ret saydığı yanıt (gün geçti değil)");
    // Panel kapalıyken bekleyip geç gelen giriş: günü mühürlüyse yine `donem` (mal o dönemin sayımında sayıldı)
    const late = await kasaPost("tuzla", kasaEntry("tuzla", "2026-12-20", "kasa-muhur-0007"), now);
    assert.deepEqual([late.status, late.body], [400, { error: "invalid", field: "donem" }], "geç gelen, mühürlü gün");
    // 14 günden eski gün: sayılmışsa yine `donem` (kasa `gun`da malı panelden girdirir), sayılmamışsa `gun`
    const old = await kasaPost("tuzla", kasaEntry("tuzla", "2026-12-17", "kasa-muhur-0006"), now);
    assert.deepEqual([old.status, old.body], [400, { error: "invalid", field: "donem" }], "15 gün önce, mühürlü gün");
    const eski = await kasaPost("marina", kasaEntry("marina", "2026-12-17", "kasa-muhur-0008"), now);
    assert.deepEqual([eski.status, eski.body], [400, { error: "invalid", field: "gun" }], "15 gün önce, Marina'nın açık dönemi");
    assert.equal(await entryCount(), n, "hiçbir satır yazılmadı");
    const marina = await kasaPost("marina", kasaEntry("marina", "2026-12-31", "kasa-muhur-0003"), now);
    assert.deepEqual([marina.status, marina.body], [200, { ok: true, kayit: 1, tekrar: false }], "Marina mühürlenmedi: bugünkü gibi");
    const today = await kasaPost("tuzla", kasaEntry("tuzla", "2027-01-01", "kasa-muhur-0004"), now);
    assert.deepEqual([today.status, today.body], [200, { ok: true, kayit: 1, tekrar: false }], "Tuzla'nın yeni dönemi açık");
  });

  test("panel: Tuzla'nın mühürlü gününe mal girişi, düzeltme ve iki yöndeki transfer reddedilir (sayımda sayılan mal yeniden girilmez); Marina'ya aynı gün yazılır; yeni dönem açık", async () => {
    at("2027-01-01T12:00:00+03:00");
    const n = await entryCount();
    const msg = "20.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): o döneme kayıt yazılmaz. O dönemin sayımı o günkü hareketi zaten içerir (gelen mal sayıldı, çıkan mal sayımda yoktu); yeniden girmeyin. Hareket sayımdan sonra olduysa bugünün tarihiyle girin.";
    const giris = await addEntry({ branchId: "tuzla", date: "2026-12-20", ingredientId: cups, qty: 5, unit: "ADET" });
    assert.deepEqual(giris, { ok: false, error: msg }, "mal girişi");
    const duzeltme = await addEntry({ branchId: "tuzla", date: "2026-12-20", ingredientId: coffee, qty: -0.1, unit: "KG", kind: "duzeltme" });
    assert.deepEqual(duzeltme, { ok: false, error: msg }, "düzeltme");
    // Transferde ileti mühürlü şubeyi ve öbür şubede ne girileceğini söyler (Marina açık)
    const sealedTuzla = "20.12.2026 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): bu transfer yazılmaz. Tuzla şubesinin sayımı bu hareketi zaten içerir; o şubeye kayıt girmeyin.";
    assert.deepEqual(await addTransfer("tuzla", "marina", "2026-12-20", 0.1), { ok: false, error: `${sealedTuzla} Malı Marina şubesine aynı günün tarihiyle mal girişi olarak girin.` }, "transfer: çıkan şube mühürlü");
    assert.deepEqual(await addTransfer("marina", "tuzla", "2026-12-20", 0.1), { ok: false, error: `${sealedTuzla} Çıkan malı Marina şubesinde aynı günün tarihiyle eksi düzeltme olarak girin.` }, "transfer: giren şube mühürlü");
    assert.equal(await entryCount(), n, "hiçbir satır yazılmadı");

    // Marina mühürlenmedi: aynı gün bugünkü gibi; Tuzla'nın yeni dönemine (1 Ocak) yazılır
    const m = await addEntry({ branchId: "marina", date: "2026-12-20", ingredientId: cups, qty: 5, unit: "ADET", amount: 25 });
    assert.equal(m.ok, true, JSON.stringify(m));
    const t = await addEntry({ branchId: "tuzla", date: "2027-01-01", ingredientId: cups, qty: 5, unit: "ADET", amount: 25 });
    assert.equal(t.ok, true, JSON.stringify(t));
    assert.equal(await entryCount(), n + 2);
  });

  test("iptal: tarihi Tuzla'nın mühürlü döneminde olan kayıt ve iki şubeden biri mühürlü transfer iptal edilmez (yeni döneme düzeltme girilmez); Marina'nın kaydı iptal edilir", async () => {
    at("2027-01-01T12:00:00+03:00");
    const r = await entries.voidStockEntry({ id: ids.tuzlaDec2, reason: "Yanlış girildi" });
    assert.deepEqual(r, { ok: false, error: "Bu kayıt (02.12.2026) Tuzla şubesinin mühürlenmiş stok döneminde (01.12.2026 – 31.12.2026): iptal edilmez. O dönemin sayım farkı bunu zaten içeriyor; yeni döneme düzeltme girmeyin." });
    // Transfer Marina'nın satırından istense de Tuzla'nın satırı mühürlü: ikisi de kalır
    const marinaSide = ids.decTransfer[1];
    const tr = await entries.voidStockEntry({ id: marinaSide, reason: "Yanlış girildi" });
    assert.equal(tr.ok, false);
    assert.match(!tr.ok ? tr.error : "", /Tuzla şubesinin mühürlenmiş stok döneminde/);
    const voided = await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(and(inArray(s.stockEntries.id, [ids.tuzlaDec2, ...ids.decTransfer]), sql`${s.stockEntries.voidedAt} is not null`));
    assert.deepEqual(voided, [], "hiçbiri iptal edilmedi");
    // Marina'nın kaydı (mühürlenmedi): bugünkü gibi iptal edilir
    assert.deepEqual(await entries.voidStockEntry({ id: ids.marinaDec3, reason: "Yanlış girildi" }), { ok: true, data: null });
  });

  // ------------------------------------------------------------------ 3. Personelin sayım penceresi (Tuzla elle mühürlü, Marina açık)

  test("personel: Tuzla'nın Aralık sayımı (elle mühürlü) 10'una dek açık pencereye rağmen değiştirilemez, ileti miktarsız; Marina'nın penceresi açık; yöneticinin kaydı değişmez", async () => {
    at("2027-01-01T12:00:00+03:00");
    who.role = "staff";
    const save = (branchId: string, qty: number) => counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty, base: qty }], branchId);
    const t = await save("tuzla", 7.5);
    assert.deepEqual(t, { ok: false, error: STAFF_SEALED_COUNT_MESSAGE }, "sayım");
    assert.doesNotMatch(STAFF_SEALED_COUNT_MESSAGE, /\d|₺|TL/, "miktar ve tutar yok (K9)");
    assert.deepEqual(await countPage.saveStaffStockExtras("2026-12", [{ name: "Peçete", unit: "PAKET", qty: 1 }], undefined, "tuzla"), { ok: false, error: STAFF_SEALED_COUNT_MESSAGE }, "ek kalemler");
    const item = await countPage.addCountItem({ month: "2026-12", name: "Kapı şurubu", group: "ŞURUP", countUnit: "ADET", packageSize: 1, packagePrice: null, branchId: "tuzla" });
    assert.deepEqual(item, { ok: false, error: STAFF_SEALED_COUNT_MESSAGE }, "listeye ekleme");
    assert.equal((await db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.name, "Kapı şurubu"))).length, 0, "kalem açılmadı");
    // Reçete önerisinin "Yeni malzeme"si aynı çekirdekten (createCountItem) geçer ve şubeyi şube kapsamından alır
    // (`currentPhysicalBranch`). Kapsam testte `withBranchScope` ile kurulur; Tuzla varsayılan şube olduğundan yalnız Tuzla'yı
    // denemek kapsamın okunduğunu kanıtlamazdı. Sayım listesi şubelerde ortak (açık soru 1, karar b; dilim 6-3a): Marina
    // kapsamında da personel Tuzla'da mühürlü aya yeni kalem ekleyemez, ama iletisi başkadır (liste ortak, Listede olmayanlar
    // Marina'da açık); Tuzla kapsamında kendi şubesinin mühür iletisi. Mühür denetimi yalnız yazan dallarda: var olan malzemenin
    // adı ("Karton bardak") iki kapsamda da yazmadan "var olan" döner (sonraki testlerin sayım listesi değişmez)
    const proposal = (name: string) => recipes.addProposalIngredient({ month: "2026-12", name, group: "ŞURUP", countUnit: "ADET", packageSize: 1, packagePrice: null });
    for (const branchId of ["marina", "tuzla"]) {
      const existing = await scope.withBranchScope(branchId, () => proposal("Karton bardak"));
      assert.equal(existing.ok && existing.data.existing, true, `${branchId} kapsamı: var olan malzeme (${JSON.stringify(existing)})`);
    }
    assert.deepEqual(
      await scope.withBranchScope("marina", () => proposal("Kapı şurubu")),
      { ok: false, error: staffSealedListIssue("2026-12", ["Tuzla"]) },
      "Marina kapsamı: liste ortak, Tuzla'da mühürlü aya yeni kalem eklenmez",
    );
    assert.deepEqual(await scope.withBranchScope("tuzla", () => proposal("Kapı şurubu")), { ok: false, error: STAFF_SEALED_COUNT_MESSAGE }, "reçete önerisinin Yeni malzemesi (Tuzla)");
    assert.equal((await db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.name, "Kapı şurubu"))).length, 0, "kalem açılmadı (öneri yolu)");
    // Marina mühürlenmedi: 1 Ocak'ta geçen ayın penceresi açık (aynı miktar: rakam değişmez)
    assert.equal((await save("marina", 2.6)).ok, true, "Marina'nın penceresi açık");
    assert.equal((await countPage.saveStaffStockExtras("2026-12", [], undefined, "marina")).ok, true);
    // Sayfa da kapalı ayı personele açmaz: mühürlü aylar
    assert.deepEqual(await gate.sealedCountMonths("tuzla"), ["2026-12"]);
    assert.deepEqual(await gate.sealedCountMonths("marina"), []);
    // Yönetici bugünkü gibi kaydeder (mühürden sonra yöneticinin değişikliği dilim 6-3'ün işi)
    who.role = "admin";
    assert.equal((await save("tuzla", 7.5)).ok, true, "yönetici");
  });

  // ------------------------------------------------------------------ 2'. Yarış: kilit ve mührün damgası

  test("yarış: mühür hesaptan sonra yazılan kaydı görürse yazmaz; yazım şubenin kilidi tutulurken bekler; ters yönde aynı anda iki transfer kilitlenmez", async () => {
    at("2027-01-01T12:00:00+03:00");
    // (a) Marina'nın mührü hesaplanırken (kilitten önce) 28 Aralık'a bir kayıt girer: mühür yazmaz
    const [mp] = await periods("marina");
    const racing = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return async (fn: Parameters<DB["transaction"]>[0]) => {
          await db.insert(s.stockEntries).values({ branchId: "marina", date: "2026-12-28", kind: "giris", ingredientId: cups, qty: 4, enteredQty: 4, enteredUnit: "ADET", factor: 1, amount: 20 });
          return db.transaction(fn);
        };
      },
    });
    const res = await core.sealLedgerPeriod("marina", { by: "Yönetici", manual: true, db: racing });
    assert.equal(res.status, "bekliyor");
    assert.match(res.status === "bekliyor" ? res.reason : "", /Dönem okunurken değişti \(bu arada stok hareketi girildi ya da iptal edildi\)/);
    assert.equal(await moveCount("marina"), 0, "hiçbir hareket yazılmadı");
    assert.deepEqual(
      (await periods("marina")).map((p) => [p.id, p.status]),
      [[mp.id, "acik"]],
    );

    // (b) Marina'nın defter kilidi başka bir işlemde tutulurken yazım bekler, bırakılınca yazar
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const lockTaken = new Promise<void>((r) => (locked = r));
    const holder = db.transaction(async (tx) => {
      await tx.execute(gate.ledgerBranchLock("marina"));
      locked();
      await held;
    });
    await lockTaken;
    let done = false;
    const write = writer
      .writeStockEntries({ branchId: "marina", date: "2027-01-01", kind: "giris", lines: [{ ingredientId: cups, qty: 1, unit: "ADET", factor: 1 }], supplier: null, note: null, clientKey: null, source: "panel", createdBy: null, createdByName: "test" })
      .then((r) => {
        done = true;
        return r;
      });
    // Yazım kilidi bekliyor: veritabanında danışma kilidini bekleyen oturum görülür (süreye dayanmaz)
    await advisoryWaiters(1);
    assert.equal(done, false, "kilit tutulurken yazım bekler");
    release();
    await holder;
    assert.equal((await write).ok, true, "kilit bırakılınca yazar");

    // (c) Ters yönde aynı anda iki transfer (kilit sırası şube kimliğiyle): ikisi de yazılır, kilitlenme yok
    const both = await Promise.all([
      writer.writeStockTransfer({ fromBranchId: "tuzla", toBranchId: "marina", date: "2027-01-02", lines: [{ ingredientId: coffee, qty: 0.1, unit: "KG", factor: 1000 }], note: null, clientKey: null, createdBy: null, createdByName: "test" }),
      writer.writeStockTransfer({ fromBranchId: "marina", toBranchId: "tuzla", date: "2027-01-02", lines: [{ ingredientId: coffee, qty: 0.1, unit: "KG", factor: 1000 }], note: null, clientKey: null, createdBy: null, createdByName: "test" }),
    ]);
    assert.deepEqual(
      both.map((r) => r.ok),
      [true, true],
    );
  });

  test("Marina elle mühürlenir: Tuzla'dan gelen transferin değeri okuyucu = özet = saklanan satır = Tuzla'nın saklı çıkışı; özdeşlikler; sonra Marina'nın Aralık'ına da yazılmaz", async () => {
    at("2027-01-01T12:00:00+03:00");
    const view = await incomingMoves("marina", "2026-12-31");
    assert.equal(view.length, 1);
    const res = await ledger.sealStockLedger(await screen("marina"));
    assert.equal(res.ok, true, !res.ok ? res.error : "");
    const [mDec] = await periods("marina");
    ids.marinaSealed = mDec.id;
    const stored = (await core.loadSealedPeriod(mDec.id))!;
    const summary = stored.summary!;
    const line = summary.lines.find((l) => l.ingredientId === coffee)!;
    const ins = await storedTransfers(mDec.id, "transfer_giris");
    const outs = await storedTransfers(ids.tuzlaSealed, "transfer_cikis");
    close(line.kinds.transfer_giris!.value, view[0].value, "özet = okuyucu");
    close(ins.get(view[0].ref)!, view[0].value, "saklanan satır = okuyucu");
    close(ins.get(view[0].ref)!, -outs.get(await pairRef(view[0].ref))!, "Marina'nın girişi = Tuzla'nın çıkışı (toplam korunur)");
    assertIdentities(summary, stored.moves, "Marina Aralık");
    assertIdentities((await core.loadSealedPeriod(ids.tuzlaSealed))!.summary!, (await core.loadSealedPeriod(ids.tuzlaSealed))!.moves, "Tuzla Aralık");
    // Yarışta 28 Aralık'a giren kayıt mühürde
    assert.ok(stored.moves.some((m) => m.ingredientId === cups && m.date === "2026-12-28" && m.kind === "giris"), "28 Aralık kaydı mühre girdi");

    // Marina da mühürlü: aynı gün artık reddedilir, iptal de
    const n = await entryCount();
    const giris = await addEntry({ branchId: "marina", date: "2026-12-20", ingredientId: cups, qty: 5, unit: "ADET" });
    assert.match(!giris.ok ? giris.error : "", /^20\.12\.2026 günü Marina şubesinin mühürlenmiş stok döneminde/);
    // İki şube de mühürlü: transfer iletisi ikisini de adlandırır, hiçbir şubeye kayıt girilmez
    assert.deepEqual(
      await addTransfer("tuzla", "marina", "2026-12-20", 0.1),
      { ok: false, error: "20.12.2026 günü iki şubenin de stok dönemi mühürlenmiş: Tuzla (01.12.2026 – 31.12.2026) ve Marina (01.12.2026 – 31.12.2026). Bu transfer yazılmaz; iki şubenin sayımı da bu hareketi zaten içerir, hiçbir şubeye kayıt girmeyin." },
      "transfer: iki şube mühürlü",
    );
    const kasaNew = await kasaPost("marina", kasaEntry("marina", "2026-12-31", "kasa-muhur-0005"), new Date());
    assert.deepEqual([kasaNew.status, kasaNew.body], [400, { error: "invalid", field: "donem" }]);
    const kasaOld = await kasaPost("marina", kasaEntry("marina", "2026-12-31", "kasa-muhur-0003"), new Date());
    assert.deepEqual([kasaOld.status, kasaOld.body], [200, { ok: true, kayit: 1, tekrar: true }], "Marina'nın mühürden önceki kaydı: tekrar");
    const m20 = await lastEntryId("marina", "2026-12-20");
    const v = await entries.voidStockEntry({ id: m20, reason: "Yanlış girildi" });
    assert.match(!v.ok ? v.error : "", /^Bu kayıt \(20\.12\.2026\) Marina şubesinin mühürlenmiş stok döneminde/);
    assert.equal(await entryCount(), n);
    // Personelin Marina Aralık penceresi de kapandı
    who.role = "staff";
    assert.deepEqual(await counts.saveStockCounts("2026-12", [{ ingredientId: coffee, qty: 2.6, base: 2.6 }], "marina"), { ok: false, error: STAFF_SEALED_COUNT_MESSAGE });
  });

  // ------------------------------------------------------------------ 1'. Ters yön: Marina → Tuzla, Marina önce mühürlenir

  test("ters yön (Ocak): Marina → Tuzla transferi; Marina önce mühürlenir, Tuzla'nın gelen transferleri Marina'nın saklı çıkışından okunur; Tuzla'nın mührü bekletilmez; bu senaryoda toplam her çiftte korunur; özdeşlikler", async () => {
    at("2027-01-16T12:00:00+03:00");
    const tr = await addTransfer("marina", "tuzla", "2027-01-15", 0.3);
    assert.equal(tr.ok, true, JSON.stringify(tr));
    await db.insert(s.stockCounts).values([
      { month: "2027-01", branchId: "tuzla", ingredientId: coffee, qty: 7, factor: 1000 },
      { month: "2027-01", branchId: "tuzla", ingredientId: cups, qty: 170, factor: 1 },
      { month: "2027-01", branchId: "marina", ingredientId: coffee, qty: 2, factor: 1000 },
      { month: "2027-01", branchId: "marina", ingredientId: cups, qty: 75, factor: 1 },
    ]);
    at("2027-02-02T12:00:00+03:00");
    const tuzlaBefore = await incomingMoves("tuzla", "2027-01-31");
    assert.ok(tuzlaBefore.length >= 2, "Tuzla'ya Ocak'ta iki transfer (2 ve 15 Ocak)");
    const m = await ledger.sealStockLedger(await screen("marina"));
    assert.equal(m.ok, true, !m.ok ? m.error : "");
    const [, mJan] = await periods("marina");
    assert.equal(mJan.status, "muhurlu");
    const marinaOuts = await storedTransfers(mJan.id, "transfer_cikis");

    const tuzlaAfter = await incomingMoves("tuzla", "2027-01-31");
    assert.equal(tuzlaAfter.length, tuzlaBefore.length);
    for (const mv of tuzlaAfter) {
      assert.equal(mv.estimated, false, `${mv.date}: saklı kayıttan`);
      const out = marinaOuts.get(await pairRef(mv.ref));
      assert.ok(out !== undefined, `${mv.date}: Marina'nın çıkışı saklandı`);
      close(mv.value, -out, `${mv.date}: Tuzla'nın girişi = Marina'nın saklı çıkışı`);
      close(mv.value, tuzlaBefore.find((b) => b.ref === mv.ref)!.value, `${mv.date}: mühürden önceki canlı değerle aynı`);
    }
    assert.deepEqual(await core.unreadableSourceTransfers("tuzla", "2027-01-01", "2027-01-31", new Date(), db), []);

    const t = await ledger.sealStockLedger(await screen("tuzla"));
    assert.equal(t.ok, true, !t.ok ? t.error : "");
    const [, tJan] = await periods("tuzla");
    const tuzlaStored = (await core.loadSealedPeriod(tJan.id))!;
    const marinaStored = (await core.loadSealedPeriod(mJan.id))!;
    assertIdentities(tuzlaStored.summary!, tuzlaStored.moves, "Tuzla Ocak");
    assertIdentities(marinaStored.summary!, marinaStored.moves, "Marina Ocak");
    // Her çiftte gönderenin çıkışı = alıcının girişi (iki yön: Marina → Tuzla 2 ve 15 Ocak, gönderen önce mühürlendi; Tuzla →
    // Marina 2 Ocak, alıcı önce mühürlendi ama Tuzla'nın çıkışı açılış katmanından düşüyor, kesimden sonraki girişe ve gelen
    // transfere dayanmıyor). Genel değil: alıcı önce mühürlenince fark çıkabilir (plan §18 dördüncü ön koşul)
    const pairs = [
      { ins: await storedTransfers(tJan.id, "transfer_giris"), outs: marinaOuts },
      { ins: await storedTransfers(mJan.id, "transfer_giris"), outs: await storedTransfers(tJan.id, "transfer_cikis") },
    ];
    let checked = 0;
    for (const { ins, outs } of pairs) {
      for (const [ref, value] of ins) {
        close(value, -outs.get(await pairRef(ref))!, `${ref}: toplam korunur`);
        checked++;
      }
    }
    assert.equal(checked, 3, "üç transfer denetlendi");
  });
});
