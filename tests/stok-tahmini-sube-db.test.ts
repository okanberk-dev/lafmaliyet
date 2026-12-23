// Tahmini stok ve Kaçak raporu şube başına, gerçek Postgres'te (TUT-1 PR-7; docs/STOK-TAHMINI.md): AsilPOS'a geçiş günü
// seçilmiş her kasa (Tuzla ve Marina) kendi sayımı, satışı, gün sonları, zayisi, eşiği ve faturasıyla aynı kuralla tahmin
// eder; Marina'nın rakamı Tuzla'nın verisinden etkilenmez; geçiş günü olmayan şubede "Bu şube için tahmini stok yok";
// şube seçilmemişse (Tümü, iki kasa) şube sorulur; eşik formun şubesine yazılır.
//
// Kendi geçici veritabanını açar (STOK_SUBE_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_SUBE_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-tahmini-sube-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { STOCK_ESTIMATE_OTHER_BRANCH } from "../src/lib/stock-estimate";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.STOK_SUBE_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_sube_${process.pid}`;
const SECRET = "stok-sube-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const NOW = new Date("2026-12-12T12:00:00+03:00");

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

describe("tahmini stok şube başına", { skip: !SERVER_URL && "STOK_SUBE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let dal: typeof import("../src/server/auth/dal");
  let est: typeof import("../src/server/data/stock-estimate");
  let jar = new Jar();
  let adminId = 0;
  let sut = 0;
  let latte = 0;

  const setSwitch = (id: string, switchDay: string | null) =>
    db.transaction(async (tx) => (await import("../src/server/branch-settings")).putBranchSetting(tx, ASILPOS_GROUP, id, { switchDay }, "test"));
  const setSource = async (id: string, posSource: "modpos" | "asilpos") => {
    await db.update(s.branches).set({ posSource }).where(eq(s.branches.id, id));
    (await import("../src/server/pos/tills")).forgetPosTills();
  };
  const signIn = async (secim: string) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, adminId));
    await dal.startSession(u);
    jar.set(BRANCH_COOKIE, secim);
  };
  /** Şubenin gün sonları (1–9 Aralık, 5'i gelmedi) ve ürün satışı */
  async function seedBranch(branchId: string, o: { count: number; latteQty: number }) {
    await db.insert(s.months).values({ month: "2026-11", branchId }).onConflictDoNothing();
    await db.insert(s.stockCounts).values({ month: "2026-11", branchId, ingredientId: sut, qty: o.count, factor: 1000 });
    for (const d of [1, 2, 3, 4, 6, 7, 8, 9, 10, 11]) {
      const date = `2026-12-${String(d).padStart(2, "0")}`;
      const z = { zNo: 1, receipts: 5, zTotal: 100, cash: 0, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null };
      await db.insert(s.posDayReports).values({ date, branchId, z, payments: [], ikram: [], source: "asilpos" });
      await db.insert(s.posDailySales).values({ date, branchId, posName: "LATTE M", productId: latte, qty: o.latteQty, revenue: 100 });
    }
  }
  const sutLine = (e: NonNullable<Awaited<ReturnType<typeof est.loadStockEstimate>>>) => e.estimate.lines.find((l) => l.ingredientId === sut)!;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    adminId = (await db.insert(s.users).values({ name: "Ali", email: "ali@ornek.com", role: "admin", branchId: null, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    dal = await import("../src/server/auth/dal");
    est = await import("../src/server/data/stock-estimate");

    // Ortak: Süt (ml, LT) ve Latte M (200 ml süt)
    sut = (await db.insert(s.ingredients).values({ name: "Süt", category: "Süt ürünleri", unit: "ml", countUnit: "LT" }).returning({ id: s.ingredients.id }))[0].id;
    const cat = (await db.insert(s.categories).values({ name: "Sıcak kahveler", sortOrder: 1 }).returning({ id: s.categories.id }))[0].id;
    latte = (await db.insert(s.products).values({ categoryId: cat, name: "Latte", size: "M", price: 195, sortOrder: 1 }).returning({ id: s.products.id }))[0].id;
    await db.insert(s.recipeItems).values({ productId: latte, ingredientId: sut, qty: 200 });

    // Marina AsilPOS'ta (21 Kasım), Tuzla da AsilPOS'ta (29 Kasım); Kasım sonu sayımı: Marina 10 LT, Tuzla 6 LT
    await setSource("marina", "asilpos");
    await setSource("tuzla", "asilpos");
    await setSwitch("marina", "2026-11-21");
    await setSwitch("tuzla", "2026-11-29");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("Marina'nın tahmini Tuzla'nın verisi yazılınca değişmez; Tuzla kendi verisiyle aynı kuralla hesaplanır", async () => {
    await seedBranch("marina", { count: 10, latteQty: 10 });
    const before = await est.loadStockEstimate("marina", db, NOW);
    assert.ok(before, "Marina'nın geçiş günü var");
    // 10 LT − (10 gün × 10 adet × 200 ml) × (1 + %5 fire) = 10 000 − 21 000: eksiye iner, hesabın kendisi sınanır
    const m = sutLine(before);
    assert.equal(m.status, "tahmin");
    assert.ok(Math.abs((m.sold ?? 0) - 10 * 10 * 200 * 1.05) < 1e-6, `Marina satışı ${m.sold}`);
    assert.ok(Math.abs((m.estimate ?? 0) - (10_000 - 21_000)) < 1e-6, `Marina tahmini ${m.estimate}`);
    assert.equal(before.switchDay, "2026-11-21");

    await seedBranch("tuzla", { count: 6, latteQty: 3 });
    const after = await est.loadStockEstimate("marina", db, NOW);
    assert.deepEqual(after, before, "Marina'nın sonucu Tuzla'nın verisinden etkilenmedi");

    const tuzla = await est.loadStockEstimate("tuzla", db, NOW);
    assert.ok(tuzla, "Tuzla'nın geçiş günü var");
    assert.equal(tuzla.switchDay, "2026-11-29");
    const t = sutLine(tuzla);
    assert.equal(t.status, "tahmin");
    assert.equal(t.counted, 6_000, "Tuzla kendi sayımından başlar");
    assert.ok(Math.abs((t.sold ?? 0) - 10 * 3 * 200 * 1.05) < 1e-6, `Tuzla satışı ${t.sold}`);
    assert.ok(Math.abs((t.estimate ?? 0) - (6_000 - 6_300)) < 1e-6, `Tuzla tahmini ${t.estimate}`);
    assert.deepEqual(tuzla.estimate.missingDays, ["2026-12-05"], "Tuzla'nın gelmeyen gün sonu kendi günleriyle");
  });

  test("eşik şubeye yazılır, tahmin yalnız şubenin eşiğini okur; geçersiz ya da şubesiz yazım reddedilir", async () => {
    const { saveStockThreshold } = await import("../src/server/actions/stock-estimate");
    // Seçici Marina'da, form Tuzla'nın: Tuzla'ya yazılır
    await signIn("marina");
    const ok = await saveStockThreshold({ ingredientId: sut, value: "2", branchId: "tuzla" });
    assert.equal(ok.ok, true);
    const rows = await db.select().from(s.stockThresholds).where(eq(s.stockThresholds.ingredientId, sut));
    assert.deepEqual(rows.map((r) => [r.branchId, r.qty]), [["tuzla", 2000]]);
    assert.equal(sutLine((await est.loadStockEstimate("tuzla", db, NOW))!).threshold, 2000);
    assert.equal(sutLine((await est.loadStockEstimate("marina", db, NOW))!).threshold, null, "Marina'nın eşiği yok");

    // Marina'ya ayrı eşik
    assert.equal((await saveStockThreshold({ ingredientId: sut, value: "5", branchId: "marina" })).ok, true);
    assert.equal(sutLine((await est.loadStockEstimate("marina", db, NOW))!).threshold, 5000);
    assert.equal(sutLine((await est.loadStockEstimate("tuzla", db, NOW))!).threshold, 2000, "Tuzla'nınki değişmedi");

    // Online kanal şube değildir; "Tümü"de iki kasa açıkken şubesiz yazım Tuzla'ya inmez
    assert.equal((await saveStockThreshold({ ingredientId: sut, value: "9", branchId: "online" })).ok, false);
    await signIn(ALL_BRANCHES);
    assert.equal((await saveStockThreshold({ ingredientId: sut, value: "9" })).ok, false);
    const left = await db.select().from(s.stockThresholds).where(and(eq(s.stockThresholds.ingredientId, sut)));
    assert.deepEqual(left.map((r) => [r.branchId, r.qty]).sort(), [["marina", 5000], ["tuzla", 2000]]);
    // Boş değer şubenin eşiğini siler, ötekine dokunmaz
    assert.equal((await saveStockThreshold({ ingredientId: sut, value: "", branchId: "tuzla" })).ok, true);
    assert.deepEqual((await db.select().from(s.stockThresholds)).map((r) => r.branchId), ["marina"]);
  });

  test("eşiğin yazıldığı dil: göndermeyen eski sayfa Türkçe yazmıştır, kişinin dili İngilizce olsa da", async () => {
    const { saveStockThreshold } = await import("../src/server/actions/stock-estimate");
    const yaz = async (value: string, yazim?: "tr" | "en") => {
      const r = await saveStockThreshold({ ingredientId: sut, value, yazim, branchId: "marina" });
      return r.ok ? r.data.value : r.error;
    };
    await db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, adminId));
    await signIn("marina");
    try {
      assert.deepEqual([await yaz("1.500"), await yaz("2,5"), await yaz("1.500", "tr"), await yaz("1.500", "en")], [1_500_000, 2500, 1_500_000, 1500]);
      // Ret yine kişinin dilinde
      assert.match(String(await yaz("-1")), /negative/i);
    } finally {
      await saveStockThreshold({ ingredientId: sut, value: "5", yazim: "tr", branchId: "marina" });
      await db.update(s.users).set({ locale: null }).where(eq(s.users.id, adminId));
      await signIn("marina");
    }
  });

  test("şube seçimi: seçili şube; Tümü'de iki kasa açıkken sorulur; kart seçime göre", async () => {
    await signIn("tuzla");
    assert.deepEqual(await est.pickStockBranch(), { id: "tuzla", name: "Tuzla" });
    await signIn("marina");
    assert.deepEqual(await est.pickStockBranch(), { id: "marina", name: "Marina" });
    for (const secim of [ALL_BRANCHES, "online"]) {
      await signIn(secim);
      const p = await est.pickStockBranch();
      assert.ok("ask" in p, `${secim}: şube sorulur`);
      assert.deepEqual(p.ask && p.tills.map((t) => t.id), ["tuzla", "marina"]);
    }
    // Kritik kalem (kart gerçek günle okur: satış verisi 11 Aralık'a kadar, tahmin her saatte eşiğin altında): Marina'nın eşiği 5 LT; Tuzla'nın eşiği yok
    await signIn("marina");
    const marina = await est.loadStockAlert();
    assert.equal(marina?.label, "Marina");
    assert.equal(marina?.items[0].branch, null);
    await signIn("tuzla");
    assert.equal(await est.loadStockAlert(), null, "Tuzla'nın eşiği yok: kart yok");
    await signIn("online");
    assert.equal(await est.loadStockAlert(), null, "online kanalın stoğu yok");
    // Tümü: tahmini olan şubelerin kritik kalemleri, satırda şube adıyla
    await db.insert(s.stockThresholds).values({ branchId: "tuzla", ingredientId: sut, qty: 5000 });
    await signIn(ALL_BRANCHES);
    const all = await est.loadStockAlert();
    assert.equal(all?.label, "Tuzla ve Marina");
    assert.deepEqual(all?.items.map((i) => i.branch), ["Tuzla", "Marina"]);
    assert.equal(all?.total, 2);
  });

  test("Kaçak raporu şubenin sayımı ve tahminiyle; Tümü'nde şube sorulur", async () => {
    const { loadLeakReport } = await import("../src/server/data/kacak");
    const monthNow = new Date("2026-12-20T12:00:00+03:00");
    // Aralık sayımı: Tuzla 4 LT, Marina yok
    await db.insert(s.months).values({ month: "2026-12", branchId: "tuzla" }).onConflictDoNothing();
    await db.insert(s.stockCounts).values({ month: "2026-12", branchId: "tuzla", ingredientId: sut, qty: 4, factor: 1000 });
    const nextNow = new Date("2027-01-05T12:00:00+03:00");
    await signIn("tuzla");
    const t = await loadLeakReport("2026-12", nextNow);
    assert.equal(t.branchName, "Tuzla");
    assert.deepEqual(t.months, ["2026-11", "2026-12"], "Tuzla'nın sayıldığı aylar");
    assert.equal(t.state, "ok");
    await signIn("marina");
    const m = await loadLeakReport("2026-12", nextNow);
    assert.equal(m.branchName, "Marina");
    assert.equal(m.state, "sayim-yok", "Marina Aralık'ı saymadı");
    await signIn(ALL_BRANCHES);
    const all = await loadLeakReport("2026-12", nextNow);
    assert.equal(all.state, "sube-sec");
    assert.deepEqual(all.tills?.map((x) => x.id), ["tuzla", "marina"]);
    assert.equal((await loadLeakReport("2026-12", monthNow)).state, "sube-sec");
  });

  test("geçiş günü olmayan şubede tahmin ve rapor yok: 'Bu şube için tahmini stok yok'", async () => {
    // Tuzla'nın kasası eski kasaya döndü (ModPOS) ve gün da seçili değil
    await setSource("tuzla", "modpos");
    await setSwitch("tuzla", null);
    assert.equal(await est.loadStockEstimate("tuzla", db, NOW), null);
    assert.ok(await est.loadStockEstimate("marina", db, NOW), "Marina etkilenmez");
    const { loadLeakReport } = await import("../src/server/data/kacak");
    await signIn("tuzla");
    const leak = await loadLeakReport("2026-11", new Date("2027-01-05T12:00:00+03:00"));
    assert.equal(leak.state, "asilpos-yok");
    assert.equal(leak.branchName, "Tuzla");
    assert.equal(STOCK_ESTIMATE_OTHER_BRANCH, "Bu şube için tahmini stok yok");
    // Bir şubede (Marina) hâlâ var: "Tümü" artık iki kasadan yalnız birinin tahminini toplar, kasa sayısı yine iki
    await signIn(ALL_BRANCHES);
    assert.equal((await est.loadStockAlert())?.label, "Marina");
  });
});
