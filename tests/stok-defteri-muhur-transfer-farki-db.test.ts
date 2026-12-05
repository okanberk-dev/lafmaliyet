// Sürekli stok defteri: transfer değerleme farkı, gerçek Postgres'te (ST1-6, plan docs/planlar/surekli-stok.md §9.3, §18
// dördüncü ön koşul). Alıcı gönderenden ÖNCE mühürlenir; alıcının mührü gönderenin açık yürüyüşünü her zaman kendi kesimiyle
// okur (kesim seçimi yok). Gönderen mühürlenirken çıkışını alıcının saklı girişine sabitler, kendi FIFO değeriyle farkı
// "transfer değerleme farkı" satırına yazar. Tuzla faturalı, Marina faturasız (kip ayarı); iki yön, şubeler ayrı ayrı mühürlenir.
// Marina'nın faturası yok: açılışları ve ay sonu fiyatı 0,4 TL/gr (S4, S5'in elle hesabı buna dayanır).
//
// - S1 (Tuzla → Marina; Tuzla'nın sayımı eksik, dönemi Aralık–Ocak): 15 Aralık 1 KG (Tuzla'da 0,2 KG). Marina 2 Ocak'ta
//   mühürlenir: Tuzla'yı Marina'nın kesimiyle okur, yetmeyen parça ay sonu fiyatıyla (400 TL). Tuzla'ya sonra 20 Aralık tarihli
//   geç fatura (2 KG @ 3 TL/gr) gelir: Tuzla'nın FIFO değeri 2480 TL. Tuzla mühürlenince çıkış 400'e sabit, fark −2080 TL satırda.
// - S2 (Marina → Tuzla; kapanış ayları aynı, Şubat): 10 Şubat 2 KG (Marina'da 1,5 KG). Tuzla 1 Mart'ta mühürlenir: Marina'yı
//   Tuzla'nın kesimiyle okur (800 TL). Marina'ya sonra geç mal girişi (20 Şubat, 1 KG @ 2 TL/gr) ve geç düzeltme
//   (5 Şubat, −0,2 KG) girer: Marina'nın FIFO değeri 1920 TL. Marina mühürlenince çıkış 800'e sabit, fark −1120 TL satırda.
// - S3: iki şube aynı anda mühürlenir (iki yönde transfer): kilitler ve kilidin içindeki karşı şube denetimi; bekleyen yeniden
//   denenir; sonunda iki yönde de toplam 0.
// - S4 (Marina → Tuzla; gönderenin sayımı alıcının mühründen SONRA silinir, dönemi uzar): Tuzla 2400 TL dondurur, Marina'nın
//   dönemi Nisan–Mayıs olur, 2 Mayıs girişi yetmeyen parçayı değerler (2820 TL): −420 TL fark.
// - S5 (Marina → Tuzla; ARTI fark): Tuzla yetmeyen parçayı ay sonu fiyatıyla (tahmini) 400 TL dondurur; Marina'ya sonra dönemin
//   içine tarihli daha ucuz giriş girer (190 TL): +210 TL fark; transfer maliyeti = transfer_cikis − transferDiff.
// Her mühür sırasında iki şubenin transfer toplamı 0; iki şubenin özdeşlikleri (açılış + Σ türler = beklenen, beklenen + fark =
// kapanış, saklanan satırların türe göre toplamı = özet, saklanan sayım farkı = özetteki fark, fark satırları = transferDiff).
//
// Kendi geçici veritabanını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-muhur-transfer-farki-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP, STOCK_LEDGER_GROUP } from "../src/lib/branch-settings/groups";
import { isTransferDiffRef, transferDiffRef, type LedgerSealSummary } from "../src/lib/stok-defteri";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_transfer_farki_${process.pid}`;

const close = (actual: number, expected: number, label: string, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

describe("sürekli stok: transfer değerleme farkı (dördüncü ön koşul)", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ledger: typeof import("../src/server/actions/stok-defteri");
  let entries: typeof import("../src/server/actions/stok-girisi");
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
    Object.assign(process.env, { DATABASE_URL: url.href, DB_POOL_MAX: "10", AUTH_SECRET: "stok-transfer-farki-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
      // Tuzla faturalı (girişler faturadan), Marina faturasız (mal girişi ve transfer); kip yalnız uyarıların dili
      { branchId: "tuzla", grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [], kip: "faturali" }, updatedBy: "test" },
      { branchId: "marina", grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [], kip: "faturasiz" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();

    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    // Çekirdek 400 TL / KG (0,4 TL/gr): açılışların ve ay sonu fiyatının tabanı
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    [{ id: cups }] = await db
      .insert(s.ingredients)
      .values({ name: "Karton bardak", category: "Ambalaj", unit: "adet", packagePrice: 120, packageSize: 24, priceSource: "manual", countUnit: "ADET", countGroup: "AMBALAJ", sortOrder: 2 })
      .returning({ id: s.ingredients.id });
    await db.insert(s.parasutProductLinks).values({ productKey: "farki:kahve", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 });
    const months = ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"];
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => months.map((month) => ({ month, branchId }))));
    await counts("2026-11", { tuzla: 0.2, marina: 0.5 });

    ledger = await import("../src/server/actions/stok-defteri");
    entries = await import("../src/server/actions/stok-girisi");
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
  async function counts(month: string, coffeeKg: Partial<Record<"tuzla" | "marina", number>>, cupsFor: readonly string[] = Object.keys(coffeeKg)) {
    await db.insert(s.stockCounts).values([
      ...Object.entries(coffeeKg).map(([branchId, qty]) => ({ month, branchId, ingredientId: coffee, qty: qty!, factor: 1000 })),
      ...cupsFor.map((branchId) => ({ month, branchId, ingredientId: cups, qty: 10, factor: 1 })),
    ]);
  }

  /** Paraşüt faturası (kalem 1 KG = 1000 gr), şubeye seçilmiş */
  async function bill(date: string, kg: number, net: number, branchId: string) {
    const [row] = await db
      .insert(s.invoices)
      .values({ date, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, payable: net * 1.1, vat: net * 0.1, source: "parasut", origin: "parasut", branchId, companyWide: false })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `farki-${row.id}`, productKey: "farki:kahve", productName: "Espresso çekirdeği 1 KG", quantity: kg, unitPrice: net / kg, netTotal: net });
  }

  const entry = (kind: "giris" | "duzeltme", branchId: string, date: string, kg: number, amount: number | null) =>
    entries.addStockEntries({ kind, date, lines: [{ ingredientId: coffee, qty: kg, unit: "KG", factor: 1000, amount }], note: kind === "duzeltme" ? "Kayıt hatası" : null, supplier: null, clientKey: crypto.randomUUID(), branchId });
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
    return moves[0].value;
  }

  async function storedRows(branchId: string, kind: "transfer_giris" | "transfer_cikis", date: string) {
    return db
      .select({ value: s.stockLedgerMoves.value, qty: s.stockLedgerMoves.qty, ref: s.stockLedgerMoves.ref })
      .from(s.stockLedgerMoves)
      .where(and(eq(s.stockLedgerMoves.branchId, branchId), eq(s.stockLedgerMoves.ingredientId, coffee), eq(s.stockLedgerMoves.kind, kind), eq(s.stockLedgerMoves.date, date)));
  }

  /** Saklı transfer satırı (fark satırı hariç) ve varsa fark satırı */
  async function stored(branchId: string, kind: "transfer_giris" | "transfer_cikis", date: string) {
    const rows = await storedRows(branchId, kind, date);
    const main = rows.filter((r) => !isTransferDiffRef(r.ref));
    assert.equal(main.length, 1, `${branchId} ${kind} ${date}: tek saklı satır`);
    const diff = rows.filter((r) => isTransferDiffRef(r.ref));
    assert.ok(diff.length <= 1, "en çok bir fark satırı");
    if (diff[0]) {
      assert.equal(diff[0].ref, transferDiffRef(main[0].ref!), "fark satırı çıkan satırın kaynağına bağlı");
      assert.equal(diff[0].qty, 0, "fark satırı miktarsız");
    }
    return { value: main[0].value, diff: diff[0]?.value ?? null };
  }

  async function lastSealed(branchId: string) {
    const rows = await db.select().from(s.stockLedgerPeriods).where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "muhurlu"))).orderBy(asc(s.stockLedgerPeriods.id));
    return (await core.loadSealedPeriod(rows.at(-1)!.id))!;
  }

  /** Özdeşlikler (kendi içinde ve saklanan satırlarla), sürüm 2, fark satırları = transferDiff */
  async function assertIdentities(branchId: string, label: string) {
    const { summary, moves } = await lastSealed(branchId);
    const sum = summary as LedgerSealSummary;
    assert.equal(sum.version, 2, `${label}: özet sürümü`);
    for (const l of sum.lines) {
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
        close(byKind.get("baslangic")?.[f] ?? 0, l.opening[f], `${label} ${l.name}: başlangıç satırları = açılış (${f})`);
        for (const kind of new Set([...byKind.keys(), ...Object.keys(l.kinds)])) {
          if (kind === "baslangic" || kind === "sayim_farki") continue;
          close(byKind.get(kind)?.[f] ?? 0, l.kinds[kind as keyof typeof l.kinds]?.[f] ?? 0, `${label} ${l.name}: ${kind} satırları = özet (${f})`);
        }
        close(byKind.get("sayim_farki")?.[f] ?? 0, l.diff?.[f] ?? 0, `${label} ${l.name}: saklanan sayım farkı = özetteki fark (${f})`);
      }
      close(
        mine.filter((m) => isTransferDiffRef(m.ref)).reduce((a, m) => a + m.value, 0),
        l.transferDiff ?? 0,
        `${label} ${l.name}: fark satırları = transferDiff`,
      );
    }
    close(sum.totals.transferDiff ?? 0, sum.lines.reduce((a, l) => a + (l.transferDiff ?? 0), 0), `${label}: toplam transferDiff`);
    return sum.lines.find((l) => l.ingredientId === coffee)!;
  }

  // ------------------------------------------------------------------ S1: Tuzla → Marina, geç fatura, Tuzla'nın dönemi uzun

  test("S1 (Tuzla gönderen, faturalı): Marina önce mühürlenir (400 TL); Tuzla'ya iki mühür arasında geç fatura; Tuzla çıkışını 400'e sabitler, −2080 TL transfer değerleme farkı; toplam 0", async () => {
    at("2026-12-16T12:00:00+03:00");
    assert.equal((await transfer("tuzla", "marina", "2026-12-15", 1)).ok, true, "Tuzla → Marina 15 Aralık 1 KG (Tuzla'da 0,2 KG)");
    // Aralık sayımı: Marina tam, Tuzla eksik (bardak sayılmadı): Tuzla'nın dönemi Ocak sayımıyla kapanır
    await counts("2026-12", { tuzla: 0, marina: 1.5 }, ["marina"]);

    at("2027-01-02T12:00:00+03:00");
    // Marina'nın mührü Tuzla'yı Marina'nın kesimiyle okur (Tuzla'nın Aralık sayımı eksik olsa da): giriş yok, ay sonu fiyatı
    close(await viewValue("marina", "transfer_giris", "2026-12-15", "2026-12-31"), 0.2 * 400 + 0.8 * 400, "Marina'nın mühür okuması (400)");
    await seal("marina");
    const marinaIn = await stored("marina", "transfer_giris", "2026-12-15");
    close(marinaIn.value, 400, "Marina'nın saklı girişi");
    assert.equal(marinaIn.diff, null);
    await assertIdentities("marina", "Marina Aralık");

    // İki mühür arasında Tuzla'nın açık dönemine (Aralık) geç fatura: 20 Aralık 2 KG @ 3 TL/gr, yetmeyen 0,8 KG'ı değerler
    at("2027-01-05T12:00:00+03:00");
    await bill("2026-12-20", 2, 6000, "tuzla");
    const fifo = await viewValue("tuzla", "transfer_cikis", "2026-12-15");
    close(fifo, -(0.2 * 400 + 0.8 * 3000), "Tuzla'nın canlı FIFO çıkışı (−2480)");

    await counts("2027-01", { tuzla: 1.2, marina: 1.5 });
    at("2027-02-01T12:00:00+03:00");
    await seal("tuzla");
    const [tDecJan] = await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, "tuzla")).orderBy(asc(s.stockLedgerPeriods.id));
    assert.deepEqual([tDecJan.status, tDecJan.startsOn, tDecJan.closingCountMonth], ["muhurlu", "2026-12-01", "2027-01"], "Tuzla'nın Aralık–Ocak dönemi");
    const tuzlaOut = await stored("tuzla", "transfer_cikis", "2026-12-15");
    close(tuzlaOut.value, -marinaIn.value, "Tuzla'nın saklı çıkışı Marina'nın saklı girişine sabit (−400)");
    close(tuzlaOut.value + marinaIn.value, 0, "iki şubenin transfer toplamı 0");
    close(tuzlaOut.diff!, -2080, "transfer değerleme farkı: 0,8 KG × (3 − 0,4) TL/gr");
    close(tuzlaOut.value + tuzlaOut.diff!, fifo, "çıkış + fark = Tuzla'nın FIFO değeri");
    const line = await assertIdentities("tuzla", "Tuzla Aralık–Ocak");
    close(line.transferDiff!, -2080, "özette ayrı kalem");
    close(line.kinds.transfer_cikis!.value, fifo, "özetin transfer_cikis'i FIFO değeri (yürüyüş değişmedi)");
    close(line.closing.qty, 1200, "Tuzla'nın kapanışı sayımla");
    // Marina'nın mühürlü dönemi değişmedi
    close((await stored("marina", "transfer_giris", "2026-12-15")).value, 400, "Marina'nın saklı girişi aynen");
    // Marina'nın Ocak'ı (transfersiz) kapanır: iki şube de 1 Şubat'tan açık
    await seal("marina");
  });

  // ------------------------------------------------------------------ S2: Marina → Tuzla, aynı kapanış ayı, geç giriş ve düzeltme

  test("S2 (Marina gönderen, faturasız): kapanış ayları aynı, Tuzla önce mühürlenir (kesim, 800 TL); Marina'ya iki mühür arasında geç mal girişi ve düzeltme; Marina çıkışını 800'e sabitler, −1120 TL fark; toplam 0", async () => {
    const opening = (await reader.loadLedger("marina", new Date())).view.lines.find((l) => l.ingredientId === coffee)!;
    close(opening.qty, 1500, "Marina'nın Şubat açılışı 1,5 KG (Ocak sayımı)");
    close(opening.value, 600, "0,4 TL/gr");
    at("2027-02-11T12:00:00+03:00");
    assert.equal((await transfer("marina", "tuzla", "2027-02-10", 2)).ok, true, "Marina → Tuzla 10 Şubat 2 KG (Marina'da 1,5 KG: 0,5 KG yetmez)");
    // Şubat sayımı iki şubede tam: kapanış ayları aynı. Marina'nın sayımı geç girilecek malı da içerir (sayım rafta olandır)
    await counts("2027-02", { tuzla: 3.2, marina: 0.3 });

    at("2027-03-01T12:00:00+03:00");
    const cut = await viewValue("tuzla", "transfer_giris", "2027-02-10", "2027-02-28");
    close(cut, 1500 * 0.4 + 500 * 0.4, "Tuzla'nın mühür okuması: Marina kesimle (yetmeyen parça ay sonu fiyatıyla, 800)");
    await seal("tuzla");
    const tuzlaIn = await stored("tuzla", "transfer_giris", "2027-02-10");
    close(tuzlaIn.value, cut, "Tuzla'nın saklı girişi");
    await assertIdentities("tuzla", "Tuzla Şubat");

    // İki mühür arasında Marina'nın açık Şubat'ına geç kayıt: 5 Şubat düzeltme −0,2 KG, 20 Şubat mal girişi 1 KG @ 2 TL/gr
    at("2027-03-02T12:00:00+03:00");
    assert.equal((await entry("duzeltme", "marina", "2027-02-05", -0.2, null)).ok, true, "geç düzeltme");
    assert.equal((await entry("giris", "marina", "2027-02-20", 1, 2000)).ok, true, "geç mal girişi");
    const fifo = await viewValue("marina", "transfer_cikis", "2027-02-10");
    // Düzeltme 0,2 KG'ı açılıştan yer: çıkış 1,3 KG @ 0,4 + 0,7 KG yetmeyen, 20 Şubat girişiyle 2 TL/gr
    close(fifo, -(1300 * 0.4 + 700 * 2), "Marina'nın canlı FIFO çıkışı (−1920)");

    at("2027-03-05T12:00:00+03:00");
    await seal("marina");
    const marinaOut = await stored("marina", "transfer_cikis", "2027-02-10");
    close(marinaOut.value, -tuzlaIn.value, "Marina'nın saklı çıkışı Tuzla'nın saklı girişine sabit (−800)");
    close(marinaOut.value + tuzlaIn.value, 0, "iki şubenin transfer toplamı 0");
    close(marinaOut.diff!, fifo + tuzlaIn.value, "transfer değerleme farkı = FIFO − sabit (−1120)");
    close(marinaOut.diff!, -1120, "−1120");
    const line = await assertIdentities("marina", "Marina Şubat");
    close(line.transferDiff!, -1120, "özette ayrı kalem");
    close(line.closing.qty, 300, "Marina'nın kapanışı sayımla");
    // Tuzla'nın mühürlü dönemi değişmedi; Tuzla'nın özetinde fark yok (alıcı tarafı sabitlenmez)
    close((await stored("tuzla", "transfer_giris", "2027-02-10")).value, cut, "Tuzla'nın saklı girişi aynen");
    assert.equal((await lastSealed("tuzla")).summary!.lines.find((l) => l.ingredientId === coffee)!.transferDiff, 0);
  });

  // ------------------------------------------------------------------ S3: iki şube aynı anda mühürlenir

  test("S3: iki şube aynı anda mühürlenir (iki yönde transfer): kilitlenme yok, bekleyen yeniden denenince ikisi de mühürlenir, iki yönde toplam 0", async (ctx) => {
    at("2027-03-20T12:00:00+03:00");
    // Marina'nın çıkışı pahalı katmandan (5 TL/gr): Tuzla'nın yetmeyen çıkışını kapatan gelen transferin gerçek maliyeti Tuzla'nın
    // tahmini fiyatından çok farklı. İki mühür birbirinin eski okumasıyla yazsaydı toplam tutmazdı
    assert.equal((await entry("giris", "marina", "2027-03-01", 2, 10000)).ok, true, "Marina 1 Mart 2 KG @ 5 TL/gr");
    assert.equal((await transfer("tuzla", "marina", "2027-03-10", 4)).ok, true, "Tuzla → Marina 10 Mart 4 KG (Tuzla'da 3,2 KG)");
    assert.equal((await transfer("marina", "tuzla", "2027-03-12", 1)).ok, true, "Marina → Tuzla 12 Mart 1 KG (0,3 KG @ 0,4 + 0,7 KG @ 5)");
    await counts("2027-03", { tuzla: 0.2, marina: 5.3 });
    at("2027-04-01T12:00:00+03:00");
    const results: string[] = [];
    let pending = ["tuzla", "marina"];
    for (let round = 0; round < 3 && pending.length; round++) {
      const res = await Promise.all(pending.map((b) => core.sealLedgerPeriod(b, { by: "Yönetici", manual: true })));
      results.push(...res.map((r, i) => `${pending[i]}:${r.status}`));
      pending = pending.filter((_, i) => res[i].status !== "muhurlendi");
    }
    assert.deepEqual(pending, [], `ikisi de mühürlendi (${results.join(", ")})`);
    ctx.diagnostic(`mühür sırası: ${results.join(", ")}`);
    for (const [from, to, date] of [
      ["tuzla", "marina", "2027-03-10"],
      ["marina", "tuzla", "2027-03-12"],
    ] as const) {
      const o = await stored(from, "transfer_cikis", date);
      const i = await stored(to, "transfer_giris", date);
      close(o.value + i.value, 0, `${from} → ${to}: saklı çıkış + saklı giriş = 0`);
    }
    await assertIdentities("tuzla", "Tuzla Mart");
    await assertIdentities("marina", "Marina Mart");
  });
  // ------------------------------------------------------------------ S4: gönderenin sayımı alıcının mühründen sonra silinir

  // Elle hesap (Marina'nın faturası yok, her şey 0,4 TL/gr): Marina'nın Nisan açılışı Mart sayımı 5,3 KG = 2120 TL. 10 Nisan
  // Marina → Tuzla 6 KG: 0,7 KG yetmez.
  // - Tuzla 1 Mayıs'ta mühürlenir, Marina'yı Tuzla'nın kesimiyle (30 Nisan) okur: 2120 + 700 gr × 0,4 = 2400 TL (saklı giriş).
  // - Marina'nın Nisan sayımı sonra silinir: dönemi Mayıs sayımıyla kapanır (Nisan–Mayıs). 2 Mayıs girişi 1 KG @ 1 TL/gr
  //   yetmeyen parçayı değerler: FIFO 2120 + 700 × 1 = 2820 TL.
  // - Marina'nın saklı çıkışı −2400 (sabit), fark −2820 − (−2400) = −420 TL; toplam 2400 − 2400 = 0.
  test("S4 (Marina gönderen): Tuzla önce mühürlenir (2400 TL); Marina'nın Nisan sayımı sonra silinir, dönemi uzar, 2 Mayıs girişi yetmeyen parçayı değerler; çıkış 2400'e sabit, −420 TL fark; toplam 0", async () => {
    await db.insert(s.months).values(["tuzla", "marina"].flatMap((branchId) => ["2027-04", "2027-05", "2027-06", "2027-07"].map((month) => ({ month, branchId }))));
    const opening = (await reader.loadLedger("marina", new Date())).view.lines.find((l) => l.ingredientId === coffee)!;
    close(opening.qty, 5300, "Marina'nın Nisan açılışı 5,3 KG (Mart sayımı)");
    close(opening.value, 2120, "5300 gr × 0,4");
    at("2027-04-11T12:00:00+03:00");
    assert.equal((await transfer("marina", "tuzla", "2027-04-10", 6)).ok, true, "Marina → Tuzla 10 Nisan 6 KG (0,7 KG yetmez)");
    await counts("2027-04", { tuzla: 6.2, marina: 0 });

    at("2027-05-01T12:00:00+03:00");
    close(await viewValue("tuzla", "transfer_giris", "2027-04-10", "2027-04-30"), 2400, "Tuzla'nın mühür okuması: 2120 + 700 × 0,4");
    await seal("tuzla");
    const tuzlaIn = await stored("tuzla", "transfer_giris", "2027-04-10");
    close(tuzlaIn.value, 2400, "Tuzla'nın saklı girişi");

    // Marina'nın Nisan sayımı silinir (dönemi uzar), Marina'ya 2 Mayıs girişi
    await db.delete(s.stockCounts).where(and(eq(s.stockCounts.branchId, "marina"), eq(s.stockCounts.month, "2027-04")));
    at("2027-05-03T12:00:00+03:00");
    assert.equal((await entry("giris", "marina", "2027-05-02", 1, 1000)).ok, true, "Marina 2 Mayıs 1 KG @ 1 TL/gr");
    close(await viewValue("marina", "transfer_cikis", "2027-04-10"), -2820, "Marina'nın canlı FIFO çıkışı: −(2120 + 700 × 1)");
    await counts("2027-05", { tuzla: 6.2, marina: 0.3 });

    at("2027-06-01T12:00:00+03:00");
    await seal("marina");
    const [mAprMay] = (await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, "marina")).orderBy(asc(s.stockLedgerPeriods.id))).slice(-2);
    assert.deepEqual([mAprMay.status, mAprMay.startsOn, mAprMay.closingCountMonth], ["muhurlu", "2027-04-01", "2027-05"], "Marina'nın Nisan–Mayıs dönemi");
    const marinaOut = await stored("marina", "transfer_cikis", "2027-04-10");
    close(marinaOut.value, -2400, "Marina'nın saklı çıkışı Tuzla'nın saklı girişine sabit");
    close(marinaOut.value + tuzlaIn.value, 0, "iki şubenin transfer toplamı 0");
    close(marinaOut.diff!, -420, "transfer değerleme farkı: −2820 − (−2400)");
    close(marinaOut.value + marinaOut.diff!, -2820, "çıkış + fark = Marina'nın FIFO değeri");
    const line = await assertIdentities("marina", "Marina Nisan–Mayıs");
    close(line.transferDiff!, -420, "özette");
    close(line.kinds.transfer_cikis!.value, -2820, "özetin transfer_cikis'i FIFO değeri");
    close(line.kinds.transfer_cikis!.value - line.transferDiff!, -2400, "transfer maliyeti = transfer_cikis − transferDiff");
    // Tuzla'nın Mayıs'ı (transfersiz) kapanır: iki şube de 1 Haziran'dan açık
    await seal("tuzla");
  });

  // ------------------------------------------------------------------ S5: artı yönlü fark

  // Elle hesap: Marina'nın Haziran açılışı Mayıs sayımı 0,3 KG × 0,4 = 120 TL. 10 Haziran Marina → Tuzla 1 KG: 0,7 KG yetmez.
  // - Tuzla 1 Temmuz'da mühürlenir, Marina'yı kesimle okur: yetmeyen parça ay sonu fiyatıyla (tahmini): 120 + 700 × 0,4 = 400 TL.
  // - Marina'ya sonra 20 Haziran tarihli 1 KG @ 0,1 TL/gr (100 TL) giriş girer: yetmeyen parça 0,1 ile değerlenir, FIFO
  //   120 + 700 × 0,1 = 190 TL (alıcının dondurduğundan KÜÇÜK).
  // - Marina'nın saklı çıkışı −400 (sabit), fark −190 − (−400) = +210 TL; transfer maliyeti −190 − 210 = −400.
  test("S5 (Marina gönderen): ARTI fark; Tuzla yetmeyen parçayı tahmini fiyatla 400 TL dondurur, Marina'ya sonra dönemin içine daha ucuz giriş (FIFO 190 TL); çıkış 400'e sabit, +210 TL fark; toplam 0", async () => {
    const opening = (await reader.loadLedger("marina", new Date())).view.lines.find((l) => l.ingredientId === coffee)!;
    close(opening.qty, 300, "Marina'nın Haziran açılışı 0,3 KG (Mayıs sayımı)");
    close(opening.value, 120, "300 gr × 0,4");
    at("2027-06-11T12:00:00+03:00");
    assert.equal((await transfer("marina", "tuzla", "2027-06-10", 1)).ok, true, "Marina → Tuzla 10 Haziran 1 KG (0,7 KG yetmez)");
    await counts("2027-06", { tuzla: 7.2, marina: 0 });

    at("2027-07-01T12:00:00+03:00");
    await seal("tuzla");
    const tuzlaIn = await stored("tuzla", "transfer_giris", "2027-06-10");
    close(tuzlaIn.value, 400, "Tuzla'nın saklı girişi: 120 + 700 × 0,4");

    at("2027-07-02T12:00:00+03:00");
    assert.equal((await entry("giris", "marina", "2027-06-20", 1, 100)).ok, true, "Marina 20 Haziran 1 KG @ 0,1 TL/gr (geç, ucuz)");
    close(await viewValue("marina", "transfer_cikis", "2027-06-10"), -190, "Marina'nın canlı FIFO çıkışı: −(120 + 700 × 0,1)");

    at("2027-07-03T12:00:00+03:00");
    await seal("marina");
    const marinaOut = await stored("marina", "transfer_cikis", "2027-06-10");
    close(marinaOut.value, -400, "Marina'nın saklı çıkışı Tuzla'nın saklı girişine sabit");
    close(marinaOut.value + tuzlaIn.value, 0, "iki şubenin transfer toplamı 0");
    close(marinaOut.diff!, 210, "transfer değerleme farkı ARTI: −190 − (−400)");
    close(marinaOut.value + marinaOut.diff!, -190, "çıkış + fark = Marina'nın FIFO değeri");
    const line = await assertIdentities("marina", "Marina Haziran");
    assert.ok(line.transferDiff! > 0, "özetin transferDiff'i artı");
    close(line.transferDiff!, 210, "özette");
    close((await lastSealed("marina")).summary!.totals.transferDiff!, 210, "toplamda");
    close(line.kinds.transfer_cikis!.value, -190, "özetin transfer_cikis'i FIFO değeri");
    close(line.kinds.transfer_cikis!.value - line.transferDiff!, -400, "transfer maliyeti = transfer_cikis − transferDiff = −(Tuzla'nın girişi)");
  });
});
