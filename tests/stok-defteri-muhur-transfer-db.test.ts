// Sürekli stok defteri: alıcı gönderenden ÖNCE mühürlenince transferin değeri ve kilidin içindeki yeniden denetim, gerçek
// Postgres'te (ST1-6 dilim 2a, bağımsız inceleme 5 Aralık 2026; tasarım docs/planlar/surekli-stok.md §9.3, §18).
//
// Kanıtlananlar (Tuzla ve Marina ayrı ayrı; transfer iki yönde):
// - E2 (yetmeyen çıkış): Tuzla Ocak'ta stoğundan fazlasını Marina'ya gönderir, Tuzla'nın Ocak'ı açıkken 1 Şubat'ta pahalı giriş
//   olur; Marina önce mühürlenir. Alıcının mührü gönderenin yürüyüşünü ALICININ kesimine (31 Ocak) kadar okur: Marina'nın saklı
//   girişi = Tuzla'nın sonradan saklanan çıkışı (toplam korunur). Kesimsiz canlı okuma (Eldeki stok) bugüne kadar okur, 1 Şubat
//   girişi yetmeyen parçayı değerler: değişmedi.
// - E3 (gönderenin gelen transferi saklı kayıttan): Marina → Tuzla Şubat (Marina'nın Şubat'ı mühürlenir), Tuzla → Marina Mart
//   (Tuzla'nın çıkışı o gelen katmandan da düşer; Tuzla'nın dönemi Şubat–Mart). Marina'nın Mart'ı önce mühürlenir: Tuzla'nın
//   iç görünümü gelen transferini Marina'nın saklı çıkışından okur (tahmini fiyattan değil); toplam korunur.
// - E1 (zincir; dördüncü ön koşul, plan §18): aynı dönemde Marina → Tuzla, sonra Tuzla → Marina (Tuzla'nın çıkışı gelen
//   katmandan); Marina önce mühürlenir. Marina'nın mührü Tuzla'nın gelen katmanını tahmini fiyatla görür (320 TL), Tuzla gerçek
//   maliyetle yürür (680 TL). Tuzla mühürlenirken çıkışını Marina'nın saklı girişine (320) sabitler; 360 TL fark ayrı "transfer
//   değerleme farkı" satırında. İki mühür sırasında da iki şubenin transfer toplamı 0; özdeşlikler tutar.
// - E4 (gönderenin kapanış ayı alıcınınkinden sonra; dördüncü ön koşul): Tuzla'nın sayımı eksik, dönemi uzun. Alıcının
//   mührü Tuzla'yı her zaman kendi kesimiyle okur (520 TL); Tuzla kendi kesimine kadar yürür (2600 TL), çıkışını 520'ye
//   sabitler, −2080 TL fark "transfer değerleme farkı" satırında; toplam 0.
// - E5 (bağımsız incelemenin deneyi; kesim seçimi neden yok): Tuzla'nın sayımı alıcının mührü SIRASINDA eksik, mühürden
//   SONRA tamamlanır. Alıcının mührü kesimle okur (800 TL), Tuzla da aynı ayla mühürlenir: 800 / −800, fark satırı yok. Kesim
//   seçimi olsaydı alıcının mührü Tuzla'yı bugüne kadar okuyup sonraki ayın fiyatını Temmuz'a sokardı (2880 / +2080 fark).
// - Kilidin içindeki yeniden denetim: mühür kilidi tutup henüz işlenmemişken ön denetimi geçmiş yazım, iptal, iki yöndeki
//   transfer ve kasanın girişi kilidi bekler (bekleyiş veritabanından gözlenir, süreye dayanmaz); mühür işlenince hepsi
//   reddedilir (kasa 400 `donem`), hiçbir satır yazılmaz, iptal edilmez.
//
// Kendi geçici veritabanını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-muhur-transfer-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { isTransferDiffRef, transferDiffRef, type LedgerSealSummary } from "../src/lib/stok-defteri";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_muhur_transfer_${process.pid}`;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const BASE = "https://ladmin.laffogato.net/api/panel/pos/stok";

const close = (actual: number, expected: number, label: string, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

describe("sürekli stok: alıcı önce mühürlenince transferin değeri, kilidin içindeki yeniden denetim (dilim 2a)", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ledger: typeof import("../src/server/actions/stok-defteri");
  let entries: typeof import("../src/server/actions/stok-girisi");
  let writer: typeof import("../src/server/stok-girisi");
  let kasa: typeof import("../src/server/asilpos/stok-girisi");
  let reader: typeof import("../src/server/data/stok-defteri");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let coffee = 0;
  let cups = 0;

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
    // Kilit testinde mühür + beş bekleyen istek aynı anda bağlantı tutar
    Object.assign(process.env, { DATABASE_URL: url.href, DB_POOL_MAX: "10", AUTH_SECRET: "stok-muhur-transfer-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    const me = async () => ({ ...a, role: "admin" as const, name: "Yönetici", branchId: null });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, getCurrentUser: me, ...dalCapabilities(me), requireAdmin: me });

    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();

    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    // Çekirdek 400 TL / KG (0,4 TL/gr): açılışların ve tahmini fiyatın tabanı
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    [{ id: cups }] = await db
      .insert(s.ingredients)
      .values({ name: "Karton bardak", category: "Ambalaj", unit: "adet", packagePrice: 120, packageSize: 24, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 2 })
      .returning({ id: s.ingredients.id });
    const months = ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04"];
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => months.map((month) => ({ month, branchId }))));
    // Kasım sayımı: Tuzla 0,2 KG çekirdek, Marina 0 (Marina'nın çekirdeği 1 Aralık'ta 1 TL/gr girer)
    await counts("2026-11", { tuzla: 0.2, marina: 0 });

    ledger = await import("../src/server/actions/stok-defteri");
    entries = await import("../src/server/actions/stok-girisi");
    writer = await import("../src/server/stok-girisi");
    kasa = await import("../src/server/asilpos/stok-girisi");
    reader = await import("../src/server/data/stok-defteri");
    core = await import("../src/server/stok-defteri-muhur");

    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await ledger.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Ayın sayımı: çekirdek (KG) şube başına; bardak 10 adet (`cupsFor` dışındaki şubede bardak sayılmaz: eksik sayım) */
  async function counts(month: string, coffeeKg: Record<"tuzla" | "marina", number>, cupsFor: readonly string[] = ["tuzla", "marina"]) {
    await db.insert(s.stockCounts).values([
      ...Object.entries(coffeeKg).map(([branchId, qty]) => ({ month, branchId, ingredientId: coffee, qty, factor: 1000 })),
      ...cupsFor.map((branchId) => ({ month, branchId, ingredientId: cups, qty: 10, factor: 1 })),
    ]);
  }

  const giris = (branchId: string, date: string, kg: number, amount: number | null) =>
    entries.addStockEntries({ kind: "giris", date, lines: [{ ingredientId: coffee, qty: kg, unit: "KG", factor: 1000, amount }], note: null, supplier: null, clientKey: crypto.randomUUID(), branchId });
  const transfer = (from: string, to: string, date: string, kg: number) =>
    entries.addStockTransfer({ fromBranchId: from, toBranchId: to, date, lines: [{ ingredientId: coffee, qty: kg, unit: "KG", factor: 1000, amount: null }], note: null, clientKey: crypto.randomUUID() });
  const seal = async (branchId: string) => {
    // Ekrandaki düğmenin gönderdiği: açık dönem ve kapatan sayımın ayı
    const st = (await reader.loadLedgerView(branchId, undefined, { seal: true })).seal;
    const r = await ledger.sealStockLedger({ branchId, periodId: st?.periodId ?? 0, closingMonth: st?.closingMonth ?? "" });
    assert.equal(r.ok, true, !r.ok ? r.error : "");
  };

  /** Okuyucunun gördüğü transfer hareketinin değeri (gün + tür), çekirdekte; `through` verilmezse kesimsiz canlı okuma */
  async function viewValue(branchId: string, kind: "transfer_giris" | "transfer_cikis", date: string, through?: string) {
    const lines = (await reader.loadLedger(branchId, new Date(), through ? { through } : {})).view.lines;
    const moves = lines.find((l) => l.ingredientId === coffee)!.moves.filter((m) => m.kind === kind && m.date === date);
    assert.equal(moves.length, 1, `${branchId} ${kind} ${date}: tek hareket`);
    return { value: moves[0].value, estimated: Boolean(moves[0].estimated) };
  }

  /** Mühürde saklanan transfer satırının değeri (gün + tür), çekirdekte; transfer değerleme farkı satırı hariç */
  async function storedValue(branchId: string, kind: "transfer_giris" | "transfer_cikis", date: string) {
    const rows = (await storedRows(branchId, kind, date)).filter((r) => !isTransferDiffRef(r.ref));
    assert.equal(rows.length, 1, `${branchId} ${kind} ${date}: tek saklı satır`);
    return rows[0].value;
  }

  async function storedRows(branchId: string, kind: "transfer_giris" | "transfer_cikis", date: string) {
    return db
      .select({ value: s.stockLedgerMoves.value, qty: s.stockLedgerMoves.qty, ref: s.stockLedgerMoves.ref })
      .from(s.stockLedgerMoves)
      .where(and(eq(s.stockLedgerMoves.branchId, branchId), eq(s.stockLedgerMoves.ingredientId, coffee), eq(s.stockLedgerMoves.kind, kind), eq(s.stockLedgerMoves.date, date)));
  }

  /** Şubenin son mühürlü döneminin özeti ve saklanan satırları */
  async function lastSealed(branchId: string) {
    const rows = await db.select().from(s.stockLedgerPeriods).where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "muhurlu"))).orderBy(asc(s.stockLedgerPeriods.id));
    const p = rows.at(-1)!;
    return (await core.loadSealedPeriod(p.id))!;
  }

  /**
   * Özetin kendi içinde ve saklanan satırlarla tutması (her malzemede, miktar ve değer): açılış + Σ türler = beklenen, beklenen +
   * fark = kapanış, saklanan satırların türe göre toplamı = özetteki türler, özetteki fark = saklanan sayım farkı; transfer
   * değerleme farkı satırları = özetteki `transferDiff` (sürüm 2)
   */
  const assertIdentities = (summary: LedgerSealSummary, moves: readonly { ingredientId: number; kind: string; qty: number; value: number; ref: string | null }[], label: string) => {
    assert.equal(summary.version, 2, `${label}: özet sürümü`);
    for (const l of summary.lines) {
      const mine = moves.filter((x) => x.ingredientId === l.ingredientId);
      const byKind = new Map<string, { qty: number; value: number }>();
      for (const m of mine) {
        const k = byKind.get(m.kind) ?? { qty: 0, value: 0 };
        k.qty += m.qty;
        k.value += m.value;
        byKind.set(m.kind, k);
      }
      const kinds = Object.values(l.kinds);
      for (const f of ["qty", "value"] as const) {
        close(l.opening[f] + kinds.reduce((a, k) => a + (k?.[f] ?? 0), 0), l.expected[f], `${label} ${l.name}: açılış + türler = beklenen (${f})`);
        close(l.expected[f] + (l.diff?.[f] ?? 0), l.closing[f], `${label} ${l.name}: beklenen + fark = kapanış (${f})`);
        for (const kind of new Set([...byKind.keys(), ...Object.keys(l.kinds)])) {
          if (kind === "baslangic" || kind === "sayim_farki") continue;
          close(byKind.get(kind)?.[f] ?? 0, l.kinds[kind as keyof typeof l.kinds]?.[f] ?? 0, `${label} ${l.name}: ${kind} satırları = özet (${f})`);
        }
        close(byKind.get("sayim_farki")?.[f] ?? 0, l.diff?.[f] ?? 0, `${label} ${l.name}: saklanan sayım farkı = özetteki fark (${f})`);
      }
      close(
        mine.filter((m) => isTransferDiffRef(m.ref)).reduce((a, m) => a + m.value, 0),
        l.transferDiff ?? 0,
        `${label} ${l.name}: transfer değerleme farkı satırları = özet`,
      );
    }
  };

  // ------------------------------------------------------------------ E1: zincir (dördüncü ön koşul: transfer değerleme farkı)

  test("E1 zincir: aynı dönemde Marina → Tuzla, Tuzla → Marina; Marina (alıcı) önce mühürlenir (girişi 320 TL), Tuzla çıkışını 320 TL'ye sabitler, 360 TL fark 'transfer değerleme farkı' satırında; iki mühür sırasında da transfer toplamı 0", async () => {
    at("2026-12-10T12:00:00+03:00");
    assert.equal((await giris("marina", "2026-12-01", 2, 2000)).ok, true, "Marina 1 Aralık 2 KG @ 1 TL/gr");
    assert.equal((await transfer("marina", "tuzla", "2026-12-02", 1)).ok, true, "Marina → Tuzla 2 Aralık 1 KG");
    assert.equal((await transfer("tuzla", "marina", "2026-12-05", 0.8)).ok, true, "Tuzla → Marina 5 Aralık 0,8 KG (0,2 açılış + 0,6 gelen katman)");
    await counts("2026-12", { tuzla: 0.4, marina: 1.8 });
    at("2027-01-01T12:00:00+03:00");
    // Mühürden önce Tuzla'nın canlı okuması (kesimsiz): gelen katman tahmini değil, Marina'nın yürüyüşünden (1 TL/gr)
    const liveOut = await viewValue("tuzla", "transfer_cikis", "2026-12-05");
    close(liveOut.value, -(0.2 * 400 + 0.6 * 1000), "Tuzla'nın canlı çıkışı (680)");

    // 1) Marina (alıcı, 5 Aralık) önce
    await seal("marina");
    const marinaIn = await storedValue("marina", "transfer_giris", "2026-12-05");
    close(marinaIn, 0.2 * 400 + 0.6 * 400, "Marina'nın saklı girişi: Tuzla'nın gelen katmanı tahmini fiyatla göründü (320)");
    const out2 = await storedValue("marina", "transfer_cikis", "2026-12-02");
    close(out2, -1000, "Marina'nın 2 Aralık çıkışı (1 KG @ 1 TL/gr)");
    assertIdentities((await lastSealed("marina")).summary!, (await lastSealed("marina")).moves, "Marina Aralık");
    assert.equal((await lastSealed("marina")).moves.some((m) => isTransferDiffRef(m.ref)), false, "Marina'da fark satırı yok (alıcı tarafı sabitlenmez)");

    // 2) Tuzla (gönderen) sonra: çıkış Marina'nın saklı girişine sabit, fark ayrı satır
    await seal("tuzla");
    close(await storedValue("tuzla", "transfer_giris", "2026-12-02"), -out2, "Tuzla'nın 2 Aralık girişi = Marina'nın saklı çıkışı (gönderen önce mühürlenen çift)");
    const tuzlaOut = await storedValue("tuzla", "transfer_cikis", "2026-12-05");
    close(tuzlaOut, -marinaIn, "Tuzla'nın saklı çıkışı Marina'nın saklı girişine sabit (−320)");
    close(marinaIn + tuzlaOut, 0, "iki şubenin transfer toplamı 0");
    const rows = await storedRows("tuzla", "transfer_cikis", "2026-12-05");
    const diff = rows.filter((r) => isTransferDiffRef(r.ref));
    assert.equal(diff.length, 1, "tek transfer değerleme farkı satırı");
    const outRow = rows.find((r) => !isTransferDiffRef(r.ref))!;
    assert.equal(diff[0].ref, transferDiffRef(outRow.ref!), "fark satırı çıkan satırın kaynağına bağlı");
    assert.equal(diff[0].qty, 0, "miktarsız");
    close(diff[0].value, -360, "transfer değerleme farkı: 0,6 KG × (1 − 0,4) TL/gr");
    close(outRow.value + diff[0].value, liveOut.value, "çıkış + fark = Tuzla'nın kendi FIFO değeri (yürüyüş değişmedi)");
    const tuzla = await lastSealed("tuzla");
    assertIdentities(tuzla.summary!, tuzla.moves, "Tuzla Aralık");
    const line = tuzla.summary!.lines.find((l) => l.ingredientId === coffee)!;
    close(line.transferDiff!, -360, "özette transfer değerleme farkı");
    close(line.kinds.transfer_cikis!.value, liveOut.value, "özetin transfer_cikis'i Tuzla'nın FIFO değeri (fark dahil)");
    close(line.kinds.transfer_cikis!.value - line.transferDiff!, -marinaIn, "transfer maliyeti (fark hariç) = Marina'nın girişi");
    close(tuzla.summary!.totals.transferDiff!, -360, "toplamda");
    // Marina'nın canlı okuması (yeni dönemi) ve yeniden okunan saklı değer: sabitlenmiş değer
    close((await core.loadSealedPeriod((await lastSealed("marina")).period.id))!.moves.find((m) => m.kind === "transfer_giris" && m.date === "2026-12-05")!.value, marinaIn, "Marina'nın mühürlü dönemi değişmedi");
  });

  // ------------------------------------------------------------------ E2: yetmeyen çıkış, alıcının kesimi

  test("E2: Tuzla → Marina Ocak'ta yetmeyen çıkış, 1 Şubat'ta pahalı giriş; Marina önce mühürlenir, gönderenin yürüyüşü Marina'nın kesimine kadar okunur, toplam korunur; kesimsiz canlı okuma değişmedi", async () => {
    at("2027-01-20T12:00:00+03:00");
    // Tuzla'nın Ocak açılışı 0,4 KG (Aralık sayımı, 0,4 TL/gr): 1 KG gönderir, 0,6 KG'ı stokta yok
    assert.equal((await transfer("tuzla", "marina", "2027-01-15", 1)).ok, true);
    await counts("2027-01", { tuzla: 0, marina: 2.8 });
    at("2027-02-01T12:00:00+03:00");
    assert.equal((await giris("tuzla", "2027-02-01", 2, 6000)).ok, true, "Tuzla'ya 1 Şubat 2 KG @ 3 TL/gr (Ocak dönemi hâlâ açık)");

    // Kesimsiz canlı okuma (Eldeki stok, kartlar): Marina da Tuzla da bugüne kadar okur; 1 Şubat girişi yetmeyen parçayı değerler
    const liveIn = await viewValue("marina", "transfer_giris", "2027-01-15");
    const liveOut = await viewValue("tuzla", "transfer_cikis", "2027-01-15");
    close(liveIn.value, 0.4 * 400 + 0.6 * 3000, "canlı: Marina'nın girişi bugüne kadarki yürüyüşten (1960)");
    close(liveIn.value, -liveOut.value, "canlı: Marina'nın girişi = Tuzla'nın bugünkü çıkışı");
    // Mühür kesimi (31 Ocak): Tuzla'nın yürüyüşü de 31 Ocak'a kadar; yetmeyen parça ay sonu fiyatıyla
    const cutIn = await viewValue("marina", "transfer_giris", "2027-01-15", "2027-01-31");
    const cutOut = await viewValue("tuzla", "transfer_cikis", "2027-01-15", "2027-01-31");
    close(cutIn.value, 0.4 * 400 + 0.6 * 400, "kesim: Marina'nın girişi 31 Ocak'a kadarki yürüyüşten (400)");
    close(cutIn.value, -cutOut.value, "kesim: Marina'nın girişi = Tuzla'nın kesimdeki çıkışı");
    assert.ok(Math.abs(liveIn.value - cutIn.value) > 1, "canlı okuma kesimle okunmadı (bugüne kadar)");

    await seal("marina");
    await seal("tuzla");
    const marinaIn = await storedValue("marina", "transfer_giris", "2027-01-15");
    const tuzlaOut = await storedValue("tuzla", "transfer_cikis", "2027-01-15");
    close(marinaIn, cutIn.value, "Marina'nın saklı girişi = mühürden önceki kesim okuması");
    close(marinaIn, -tuzlaOut, "Marina'nın saklı girişi = Tuzla'nın sonradan saklanan çıkışı (toplam korunur)");
  });

  // ------------------------------------------------------------------ E3: gönderenin gelen transferi saklı kayıttan

  test("E3: Marina → Tuzla Şubat (Marina mühürlenir), Tuzla → Marina Mart (Tuzla'nın çıkışı o gelen katmandan da düşer); Marina önce mühürlenir, Tuzla'nın gelen transferi Marina'nın saklı çıkışından okunur, toplam korunur", async () => {
    at("2027-02-03T12:00:00+03:00");
    assert.equal((await transfer("marina", "tuzla", "2027-02-02", 1)).ok, true, "Marina → Tuzla 2 Şubat 1 KG (Marina'nın Ocak sayımı 0,4 TL/gr)");
    // Tuzla'nın Şubat sayımı eksik (bardak sayılmadı): Tuzla'nın dönemi Mart sayımıyla kapanır; Marina'nın Şubat'ı kapanır
    await counts("2027-02", { tuzla: 3, marina: 1.8 }, ["marina"]);
    at("2027-03-01T12:00:00+03:00");
    await seal("marina");
    const out2 = await storedValue("marina", "transfer_cikis", "2027-02-02");
    close(out2, -400, "Marina'nın 2 Şubat saklı çıkışı (1 KG @ 0,4 TL/gr)");

    at("2027-03-06T12:00:00+03:00");
    // Tuzla'da 2 KG @ 3 TL/gr (1 Şubat) + 1 KG gelen katman (0,4 TL/gr): 2,5 KG çıkış gelen katmandan 0,5 KG yer
    assert.equal((await transfer("tuzla", "marina", "2027-03-05", 2.5)).ok, true);
    await counts("2027-03", { tuzla: 0.5, marina: 4.3 });
    at("2027-04-01T12:00:00+03:00");
    const real = 2 * 3000 + 0.5 * 400;
    // Tuzla'nın kendi okuyucusu ve Marina'nın mühür kesimi aynı değeri görür (gelen katman saklı kayıttan, tahmini değil;
    // tahmini olsaydı son alış fiyatıyla 3 TL/gr: 7500)
    close((await viewValue("tuzla", "transfer_giris", "2027-02-02", "2027-03-31")).value, 400, "Tuzla'nın 2 Şubat girişi Marina'nın saklı çıkışından");
    close((await viewValue("marina", "transfer_giris", "2027-03-05", "2027-03-31")).value, real, "Marina'nın kesimi: Tuzla'nın iç görünümü gelen katmanı saklı kayıttan okur");

    await seal("marina");
    const marinaIn = await storedValue("marina", "transfer_giris", "2027-03-05");
    close(marinaIn, real, "Marina'nın saklı girişi (6200; tahmini katmanla 7500 olurdu)");
    await seal("tuzla");
    const [, , tFebMar] = await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, "tuzla")).orderBy(asc(s.stockLedgerPeriods.id));
    assert.deepEqual([tFebMar.status, tFebMar.startsOn, tFebMar.closingCountMonth], ["muhurlu", "2027-02-01", "2027-03"], "Tuzla'nın Şubat–Mart dönemi");
    close(await storedValue("tuzla", "transfer_giris", "2027-02-02"), -out2, "Tuzla'nın 2 Şubat girişi = Marina'nın saklı çıkışı");
    close(marinaIn, -(await storedValue("tuzla", "transfer_cikis", "2027-03-05")), "Marina'nın saklı girişi = Tuzla'nın sonradan saklanan çıkışı (toplam korunur)");
  });

  // ------------------------------------------------------------------ Kilidin içindeki yeniden denetim

  /** Bu veritabanında danışma kilidini (defter kilidi) bekleyen oturum sayısı en az `n` olana dek bekler (süre değil, durum) */
  async function advisoryWaiters(n: number) {
    for (let i = 0; i < 1000; i++) {
      const [r] = await admin`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock' and wait_event = 'advisory'`;
      if (r.n >= n) return;
      await new Promise((res) => setTimeout(res, 10));
    }
    throw new Error(`danışma kilidini bekleyen ${n} oturum görülmedi`);
  }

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

  test("kilidin içinde yeniden denetim: mühür kilidi tutup işlenmemişken ön denetimi geçen yazım, iptal, iki yönde transfer ve kasa girişi bekler; mühür işlenince hepsi reddedilir, satır yazılmaz, iptal edilmez", async () => {
    at("2027-04-10T12:00:00+03:00");
    const keep = await entries.addStockEntries({ kind: "giris", date: "2027-04-05", lines: [{ ingredientId: cups, qty: 5, unit: "ADET", factor: 1, amount: 25 }], note: null, supplier: null, clientKey: crypto.randomUUID(), branchId: "tuzla" });
    assert.equal(keep.ok, true);
    const [row] = await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(and(eq(s.stockEntries.branchId, "tuzla"), eq(s.stockEntries.date, "2027-04-05")));
    await counts("2027-04", { tuzla: 0.5, marina: 4.3 });
    at("2027-05-01T12:00:00+03:00");
    const entryCount = async () => (await db.select({ n: sql<number>`count(*)::int` }).from(s.stockEntries))[0].n;
    const n0 = await entryCount();

    // Tuzla'nın Nisan'ı mühürlenir; mührün işlemi yazdıktan sonra kilidi tutar, işlenmeden bekler
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let written!: () => void;
    const sealWritten = new Promise<void>((r) => (written = r));
    const holding = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return (fn: Parameters<DB["transaction"]>[0]) =>
          db.transaction(async (tx) => {
            const r = await fn(tx);
            written();
            await held;
            return r;
          });
      },
    });
    const sealing = core.sealLedgerPeriod("tuzla", { by: "Yönetici", manual: true, db: holding });
    await sealWritten;

    // Ön denetim işlenmiş durumu okur (Tuzla'nın Nisan'ı açık): hepsi geçer, kilidi bekler
    const line = (qty: number) => [{ ingredientId: coffee, qty, unit: "KG", factor: 1000 }];
    const pending = [
      writer.writeStockEntries({ branchId: "tuzla", date: "2027-04-20", kind: "giris", lines: [{ ingredientId: cups, qty: 1, unit: "ADET", factor: 1 }], supplier: null, note: null, clientKey: null, source: "panel", createdBy: null, createdByName: "test" }),
      entries.voidStockEntry({ id: row.id, reason: "Yanlış girildi" }),
      writer.writeStockTransfer({ fromBranchId: "marina", toBranchId: "tuzla", date: "2027-04-20", lines: line(0.1), note: null, clientKey: null, createdBy: null, createdByName: "test" }),
      writer.writeStockTransfer({ fromBranchId: "tuzla", toBranchId: "marina", date: "2027-04-20", lines: line(0.1), note: null, clientKey: null, createdBy: null, createdByName: "test" }),
      kasaPost("tuzla", { sube: "tuzla", gun: "2027-04-30", anahtar: "kasa-kilit-0001", kisi: "Ayşe", kalemler: [{ malzeme: cups, miktar: 2, birim: "ADET", carpan: 1 }] }, new Date()),
    ] as const;
    await advisoryWaiters(pending.length);
    release();
    const res = await sealing;
    assert.equal(res.status, "muhurlendi", res.status !== "muhurlendi" ? res.reason : "");
    const [w, v, inTr, outTr, k] = await Promise.all(pending);

    const msg = "20.04.2027 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.04.2027 – 30.04.2027): o döneme kayıt yazılmaz. O dönemin sayımı o günkü hareketi zaten içerir (gelen mal sayıldı, çıkan mal sayımda yoktu); yeniden girmeyin. Hareket sayımdan sonra olduysa bugünün tarihiyle girin.";
    assert.deepEqual(w, { ok: false, field: "donem", message: msg }, "mal girişi");
    assert.deepEqual(v, { ok: false, error: "Bu kayıt (05.04.2027) Tuzla şubesinin mühürlenmiş stok döneminde (01.04.2027 – 30.04.2027): iptal edilmez. O dönemin sayım farkı bunu zaten içeriyor; yeni döneme düzeltme girmeyin." }, "iptal");
    const trMsg = "20.04.2027 günü Tuzla şubesinin mühürlenmiş stok döneminde (01.04.2027 – 30.04.2027): bu transfer yazılmaz. Tuzla şubesinin sayımı bu hareketi zaten içerir; o şubeye kayıt girmeyin.";
    assert.deepEqual(inTr, { ok: false, field: "donem", message: `${trMsg} Çıkan malı Marina şubesinde aynı günün tarihiyle eksi düzeltme olarak girin.` }, "transfer: giren şube mühürlendi");
    assert.deepEqual(outTr, { ok: false, field: "donem", message: `${trMsg} Malı Marina şubesine aynı günün tarihiyle mal girişi olarak girin.` }, "transfer: çıkan şube mühürlendi");
    assert.deepEqual([k.status, k.body], [400, { error: "invalid", field: "donem" }], "kasa: kilitten sonra 400 donem (kalıcı ret)");
    assert.equal(await entryCount(), n0, "hiçbir satır yazılmadı");
    const [after] = await db.select({ voidedAt: s.stockEntries.voidedAt }).from(s.stockEntries).where(eq(s.stockEntries.id, row.id));
    assert.equal(after.voidedAt, null, "kayıt iptal edilmedi");
    const stored = (await core.loadSealedPeriod(res.periodId))!;
    assert.ok(stored.moves.some((m) => m.ingredientId === cups && m.date === "2027-04-05" && m.kind === "giris"), "iptal edilmek istenen kayıt mühürde kaldı");
  });

  // ------------------------------------------------------------------ E4: gönderenin kapanış ayı alıcınınkinden sonra

  // İkinci bağımsız incelemenin deneyi E4 (aslı Aralık–Ocak; burada dosyanın takvimini paylaşmak için Mayıs–Haziran, yetmeyen
  // parça ve fark aynı): Tuzla'nın Mayıs sayımı eksik (dönemi Mayıs–Haziran), Marina'nın dönemi Mayıs. 15 Mayıs Tuzla → Marina
  // 1,3 KG (Tuzla'da 0,5 KG @ 0,4 TL/gr = 200 TL: 0,8 KG yetmez); 1 Haziran Tuzla'ya 2 KG @ 3 TL/gr. Elle hesap:
  // - Marina'nın mührü Tuzla'yı Marina'nın kesimine (31 Mayıs) kadar okur: yetmeyen parça ay sonu fiyatıyla:
  //   200 + 800 gr × 0,4 = 520 TL (saklı giriş).
  // - Tuzla kendi kesimine (30 Haziran) kadar yürür: 1 Haziran girişi yetmeyen parçayı değerler: 200 + 800 × 3 = 2600 TL.
  // - Tuzla'nın saklı çıkışı −520 (sabit), fark satırı −2600 − (−520) = −2080 TL; toplam 520 − 520 = 0; FIFO = −520 − 2080.
  test("E4: gönderenin kapanış ayı alıcınınkinden sonra (Tuzla'nın sayımı eksik); Marina kesimle 520 TL dondurur, Tuzla çıkışını 520'ye sabitler, −2080 TL transfer değerleme farkı; toplam 0", async () => {
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => ["2027-05", "2027-06", "2027-07"].map((month) => ({ month, branchId }))));
    // Marina'nın Nisan'ı (sayım tam) önce kapanır: iki şubenin de yeni dönemi 1 Mayıs'ta açılır
    at("2027-05-01T12:00:00+03:00");
    await seal("marina");
    const opening = (await reader.loadLedger("tuzla", new Date())).view.lines.find((l) => l.ingredientId === coffee)!;
    close(opening.qty, 500, "Tuzla'nın Mayıs açılışı 0,5 KG (Nisan sayımı)");
    const v0 = 0.5 * 400;

    at("2027-05-20T12:00:00+03:00");
    assert.equal((await transfer("tuzla", "marina", "2027-05-15", 1.3)).ok, true, "Tuzla → Marina 15 Mayıs 1,3 KG (0,8 KG yetmez)");
    // Mayıs sayımı: Marina tam, Tuzla eksik (bardak sayılmadı): Tuzla'nın dönemi Haziran sayımıyla kapanır
    await counts("2027-05", { tuzla: 0, marina: 5.6 }, ["marina"]);
    at("2027-06-02T12:00:00+03:00");
    assert.equal((await giris("tuzla", "2027-06-01", 2, 6000)).ok, true, "Tuzla 1 Haziran 2 KG @ 3 TL/gr");
    const live = await viewValue("marina", "transfer_giris", "2027-05-15");
    const cut = await viewValue("marina", "transfer_giris", "2027-05-15", "2027-05-31");
    close(live.value, v0 + 0.8 * 3000, "canlı (kesimsiz): yetmeyen parça 1 Haziran girişiyle (2600)");
    close(cut.value, 520, "Marina'nın mühür okuması (kesim 31 Mayıs): yetmeyen parça ay sonu fiyatıyla, 200 + 800 × 0,4 (Tuzla'nın sayımına bakılmaz)");

    await seal("marina");
    const marinaIn = await storedValue("marina", "transfer_giris", "2027-05-15");
    close(marinaIn, 520, "Marina'nın saklı girişi = mühür okuması (520)");
    await counts("2027-06", { tuzla: 1.2, marina: 5.6 });
    at("2027-07-01T12:00:00+03:00");
    await seal("tuzla");
    const [tMayJun] = (await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, "tuzla")).orderBy(asc(s.stockLedgerPeriods.id))).slice(-2);
    assert.deepEqual([tMayJun.status, tMayJun.startsOn, tMayJun.closingCountMonth], ["muhurlu", "2027-05-01", "2027-06"], "Tuzla'nın Mayıs–Haziran dönemi");
    const tuzlaOut = await storedValue("tuzla", "transfer_cikis", "2027-05-15");
    close(tuzlaOut, -520, "Tuzla'nın saklı çıkışı Marina'nın saklı girişine sabit (−520)");
    close(marinaIn + tuzlaOut, 0, "iki şubenin transfer toplamı 0");
    const diff = (await storedRows("tuzla", "transfer_cikis", "2027-05-15")).filter((r) => isTransferDiffRef(r.ref));
    assert.equal(diff.length, 1, "tek transfer değerleme farkı satırı");
    assert.equal(diff[0].qty, 0, "miktarsız");
    close(diff[0].value, -2080, "transfer değerleme farkı: −2600 − (−520) = 800 gr × (0,4 − 3) TL/gr");
    close(tuzlaOut + diff[0].value, -2600, "çıkış + fark = Tuzla'nın FIFO değeri (kendi kesimine kadar, 1 Haziran girişiyle: 200 + 800 × 3)");
    const tuzla = await lastSealed("tuzla");
    assertIdentities(tuzla.summary!, tuzla.moves, "Tuzla Mayıs–Haziran");
    const line = tuzla.summary!.lines.find((l) => l.ingredientId === coffee)!;
    close(line.transferDiff!, -2080, "özette transfer değerleme farkı");
    close(line.kinds.transfer_cikis!.value, -2600, "özetin transfer_cikis'i FIFO değeri");
    close(line.kinds.transfer_cikis!.value - line.transferDiff!, -520, "transfer maliyeti = transfer_cikis − transferDiff = −(Marina'nın girişi)");
  });

  // ------------------------------------------------------------------ E5: sayım alıcının mühründen SONRA tamamlanır

  // Bağımsız incelemenin deneyi (aslı Aralık–Ocak; burada Temmuz–Ağustos, rakamlar aynı oranda): Tuzla'nın Temmuz sayımı
  // Marina'nın mührü sırasında eksik, mühürden sonra tamamlanır. Önce Marina'nın Haziran'ı kapanır: iki şube de 1 Temmuz'da
  // açık; Tuzla'nın açılışı Haziran sayımı 1,2 KG @ 0,4 TL/gr = 480 TL. 15 Temmuz Tuzla → Marina 2 KG (0,8 KG yetmez);
  // 2 Ağustos Tuzla'ya 2 KG @ 3 TL/gr; 3 Ağustos Marina elle mühürlenir; 4 Ağustos Tuzla'nın sayımı tamamlanır, Tuzla mühürlenir.
  // Elle hesap:
  // - Marina'nın mührü Tuzla'yı Marina'nın kesimine (31 Temmuz) kadar okur: 480 + 800 gr × 0,4 = 800 TL (saklı giriş).
  // - Tuzla'nın dönemi Temmuz sayımıyla kapanır (kesim 31 Temmuz), 2 Ağustos girişi dönemin dışında: FIFO 480 + 800 × 0,4 = 800.
  // - Saklı çıkış −800 = −(Marina'nın girişi): toplam 0, fark satırı yok.
  // Kesim seçimi olsaydı: 3 Ağustos'ta Tuzla'nın sayımı eksik olduğu için Marina'nın mührü Tuzla'yı bugüne kadar okurdu
  // (480 + 800 × 3 = 2880): Marina'nın Temmuz mührüne Tuzla'nın Ağustos fiyatı girer, Tuzla −2880'e sabitlenip +2080 fark yazardı.
  test("E5: gönderenin sayımı alıcının mühründen SONRA tamamlanır; Marina kesimle 800 TL dondurur, Tuzla aynı ayla 800 TL saklar; fark satırı yok", async () => {
    await db.insert(s.months).values(["tuzla", "marina"].map((branchId) => ({ month: "2027-08", branchId })));
    at("2027-07-01T12:00:00+03:00");
    await seal("marina");
    const opening = (await reader.loadLedger("tuzla", new Date())).view.lines.find((l) => l.ingredientId === coffee)!;
    close(opening.qty, 1200, "Tuzla'nın Temmuz açılışı 1,2 KG (Haziran sayımı)");
    close(opening.value, 480, "1200 gr × 0,4");

    at("2027-07-16T12:00:00+03:00");
    assert.equal((await transfer("tuzla", "marina", "2027-07-15", 2)).ok, true, "Tuzla → Marina 15 Temmuz 2 KG (0,8 KG yetmez)");
    // Temmuz sayımı: Marina tam (5,6 + 2), Tuzla eksik (bardak sayılmadı)
    await counts("2027-07", { tuzla: 0, marina: 7.6 }, ["marina"]);
    at("2027-08-02T12:00:00+03:00");
    assert.equal((await giris("tuzla", "2027-08-02", 2, 6000)).ok, true, "Tuzla 2 Ağustos 2 KG @ 3 TL/gr");
    close((await viewValue("marina", "transfer_giris", "2027-07-15")).value, 2880, "canlı (kesimsiz): 480 + 800 × 3 (kesim seçiminin okuyacağı değer)");
    close((await viewValue("marina", "transfer_giris", "2027-07-15", "2027-07-31")).value, 800, "Marina'nın mühür okuması: 480 + 800 × 0,4");

    at("2027-08-03T12:00:00+03:00");
    await seal("marina");
    const marinaIn = await storedValue("marina", "transfer_giris", "2027-07-15");
    close(marinaIn, 800, "Marina'nın saklı girişi");

    // Tuzla'nın Temmuz sayımı mühürden SONRA tamamlanır (bardak), Tuzla Temmuz'la mühürlenir
    at("2027-08-04T12:00:00+03:00");
    await db.insert(s.stockCounts).values({ month: "2027-07", branchId: "tuzla", ingredientId: cups, qty: 10, factor: 1 });
    await seal("tuzla");
    const [tJul] = (await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, "tuzla")).orderBy(asc(s.stockLedgerPeriods.id))).slice(-2);
    assert.deepEqual([tJul.status, tJul.startsOn, tJul.closingCountMonth], ["muhurlu", "2027-07-01", "2027-07"], "Tuzla'nın Temmuz dönemi");
    const tuzlaOut = await storedValue("tuzla", "transfer_cikis", "2027-07-15");
    close(tuzlaOut, -800, "Tuzla'nın saklı çıkışı (kendi FIFO değeri, sabitlenecek fark yok)");
    close(marinaIn + tuzlaOut, 0, "iki şubenin transfer toplamı 0");
    assert.equal((await storedRows("tuzla", "transfer_cikis", "2027-07-15")).some((r) => isTransferDiffRef(r.ref)), false, "fark satırı yok");
    const tuzla = await lastSealed("tuzla");
    assertIdentities(tuzla.summary!, tuzla.moves, "Tuzla Temmuz");
    assert.equal(tuzla.summary!.lines.find((l) => l.ingredientId === coffee)!.transferDiff, 0, "özette transfer değerleme farkı 0");
  });
});
