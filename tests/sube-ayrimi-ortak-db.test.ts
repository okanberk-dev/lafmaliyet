// Şube ayrımı 2 ve 3 (2 Aralık 2026; docs/SUBE.md › İşletme geneli kayıtlar), gerçek Postgres'te: "IZ-ORTAK" tohumu
// (işletme geneli hatırlatıcı, fatura, harcama, sabit gider ve yatırım). Marina seçili ve varsayılan "Yalnız not" kipindeyken
// hiçbir ekranın yükleyicisinde işareti ya da tutarı görünmemeli (yalnız tek satır not için sayı), "Tutarla göster" kipinde ve
// "Tümü"de görünmeli; Tümü'nün rakamı ile şubenin kârı iki kipte aynı kalmalı. Ayrıca şube kipinde işlem geçmişi, Son
// gönderimler, zilin kapalı gün satırları ve sayım uyarısı yalnız şubenin kaydını gösterir (şube ayrımı 3).
//
// SUBE_ORTAK_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: SUBE_ORTAK_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/sube-ayrimi-ortak-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { supplierMatchKey } from "../src/app/panel/faturalar/rules";
import type { BranchViewPrefs } from "../src/lib/branch-view";
import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { addDays, todayTR } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SUBE_ORTAK_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sube_ortak_${process.pid}`;
const SECRET = "sube-ortak-kayit-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const MARK = "IZ-ORTAK";
const MONTH = "2026-10";
const SHARED_AMOUNTS = [66666.66, 77777.77, 55555.55, 44444.44, 33333.33];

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

/** İşletme geneli tohumun işareti ya da tutarı (her biçimde) çıktıda var mı */
const leaks = (v: unknown) => leakAt(v) !== null;
/** İlk eşleşmenin çevresi (hata iletisi için); yoksa null */
function leakAt(v: unknown): string | null {
  const text = JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x)) ?? "";
  const hits = [MARK, ...SHARED_AMOUNTS.flatMap((a) => [String(a), a.toLocaleString("tr-TR")])].map((k) => text.indexOf(k)).filter((i) => i >= 0);
  if (!hits.length) return null;
  const at = Math.min(...hits);
  return text.slice(Math.max(0, at - 80), at + 80);
}

describe("işletme geneli kayıtlar: şube seçiliyken yalnız not (IZ-ORTAK)", { skip: !SERVER_URL && "SUBE_ORTAK_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let scope: typeof import("../src/server/branch-scope");
  let jar = new Jar();
  const ids = { ali: 0, zeynep: 0, mert: 0, invoiceShared: 0, ingredient: 0 };
  const today = todayTR();
  const soon = addDays(today, 3);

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
    const user = async (name: string, email: string, role: "admin" | "accountant" | "manager", branchId: string | null) =>
      (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    ids.ali = await user("Ali", "ali@ornek.com", "admin", null);
    ids.zeynep = await user("Zeynep", "zeynep@ornek.com", "accountant", null);
    ids.mert = await user("Mert", "mert@ornek.com", "manager", "marina");

    // Ekim 2026 (kapanmış ay): iki şubenin ay satırı, Marina'nın sabit gideri ve harcaması, Marina'nın faturası
    await db.insert(s.months).values([
      { month: MONTH, branchId: "tuzla", openDays: 31, posRevenue: 200_000 },
      { month: MONTH, branchId: "marina", openDays: 18, posRevenue: 100_000 },
    ]);
    const [cat] = await db.insert(s.expenseCategories).values({ name: "Reklam (test)", section: "genel", panelGroup: "reklam", invoiceCategory: "Reklam & Tabela" }).returning();
    await db.insert(s.fixedExpenses).values([
      { name: "Marina güvenlik", section: "faturalar", period: "aylik", amount: 2_500, branchId: "marina" },
      { name: `${MARK} kira`, section: "kira", period: "aylik", amount: 44_444.44 },
    ]);
    await db.insert(s.expenseEntries).values([
      { date: `${MONTH}-10`, categoryId: cat.id, description: "Marina afiş", amount: 3_000, branchId: "marina" },
      { date: `${MONTH}-11`, categoryId: cat.id, description: `${MARK} internet`, amount: 55_555.55, branchId: null },
    ]);
    await db.insert(s.investments).values([
      { name: "Marina dolap", amount: 3_000, date: `${MONTH}-05`, branchId: "marina" },
      { name: `${MARK} makine`, amount: 33_333.33, date: `${MONTH}-05`, branchId: null },
    ]);

    // Hatırlatıcılar: Marina'nın ve işletme geneli (şubesiz)
    await db.insert(s.reminders).values([
      { title: "Marina Kira", amount: 1_800, dueDate: soon, anchorDate: soon, branchId: "marina", kind: "kira" },
      { title: `${MARK} Muhasebe`, amount: 66_666.66, dueDate: soon, anchorDate: soon, branchId: null, kind: "odeme" },
      // Gecikmiş ve vadesi uzak işletme geneli ödeme: zilin tek satırı yalnız zamanı gelenleri sayar, gecikmiş kırmızı olur
      { title: `${MARK} Gecikmiş`, amount: 55_555.55, dueDate: addDays(today, -2), anchorDate: addDays(today, -2), branchId: null, kind: "odeme" },
      { title: `${MARK} Uzak`, amount: 44_444.44, dueDate: addDays(today, 40), anchorDate: addDays(today, 40), branchId: null, kind: "odeme" },
    ]);

    // Faturalar: Marina'nın ve bilinçli işletme geneli; işletme geneli faturanın hammaddeye bağlı kalemi (FIFO havuzu)
    const [sup] = await db.insert(s.suppliers).values({ name: `${MARK} Tedarik`, key: supplierMatchKey(`${MARK} Tedarik`) }).returning({ id: s.suppliers.id });
    void sup;
    const invoice = async (supplier: string, amount: number, branchId: string | null, companyWide: boolean) =>
      (
        await db
          .insert(s.invoices)
          .values({ date: `${MONTH}-15`, supplier, category: "Hammadde & İçecek", amount, vat: 0, payable: amount, unpaid: true, dueDate: soon, branchId, companyWide, description: `${supplier} faturası`, source: "parasut", origin: "parasut", externalId: `ortak-${supplier}` })
          .returning({ id: s.invoices.id })
      )[0].id;
    const invoiceMarina = await invoice("Marina Süt", 1_300, "marina", false);
    ids.invoiceShared = await invoice(`${MARK} Tedarik`, 77_777.77, null, true);
    const [ing] = await db.insert(s.ingredients).values({ name: "Süt (test)", category: "Süt", unit: "ml" }).returning({ id: s.ingredients.id });
    ids.ingredient = ing.id;
    await db.insert(s.parasutProductLinks).values({ productKey: "ortak:sut", productName: "Süt 1L", ingredientId: ing.id, factor: 1000 });
    await db.insert(s.parasutBillLines).values([
      { invoiceId: invoiceMarina, externalId: `ortak-m-${invoiceMarina}`, productKey: "ortak:sut", productName: "Süt 1L", quantity: 25, unitPrice: 40, netTotal: 1_000 },
      { invoiceId: ids.invoiceShared, externalId: `ortak-s-${ids.invoiceShared}`, productKey: "ortak:sut", productName: "Süt 1L", quantity: 50, unitPrice: 40, netTotal: 2_000 },
    ]);
    // Son ödenenler: işletme geneli faturanın ve hatırlatıcının ödenmişi
    const [remShared] = await db.select({ id: s.reminders.id }).from(s.reminders).where(eq(s.reminders.title, `${MARK} Muhasebe`));
    const at = new Date().toISOString();
    await db.insert(s.integrationState).values({
      key: "payments.recent",
      value: [
        { kind: "invoice", id: invoiceMarina, title: "Marina Süt", amount: 1_300, dueDate: soon, at },
        { kind: "invoice", id: ids.invoiceShared, title: `${MARK} Tedarik`, amount: 77_777.77, dueDate: soon, at },
        { kind: "reminder", id: remShared.id, title: `${MARK} Muhasebe`, amount: 66_666.66, dueDate: soon, at },
      ],
    });
    // Faturasız borç (cari): işletme geneli
    const [cari] = await db.insert(s.suppliers).values({ name: "Sütaş", key: supplierMatchKey("Sütaş") }).returning({ id: s.suppliers.id });
    await db.insert(s.supplierEntries).values({ supplierId: cari.id, kind: "borc", date: addDays(today, -10), amount: 1_234, dueDate: soon, costMode: "fatura", createdByName: "Ali" });
    // Faturası 45 gündür gelmeyen alım (tedarikçi sayfasının "faturası gelmeyen alım" şeridi)
    await db.insert(s.supplierEntries).values({ supplierId: cari.id, kind: "borc", date: addDays(today, -60), amount: 4_321, dueDate: soon, costMode: "fatura", createdByName: "Ali" });

    dal = await import("../src/server/auth/dal");
    scope = await import("../src/server/branch-scope");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Oturum (`kim`), seçicide `secim`, hesabın şube görünümü tercihi `prefs` (veritabanına yazılır) */
  const signIn = async (kim: number, secim: string, prefs: BranchViewPrefs = {}) => {
    jar = new Jar();
    await db.update(s.users).set({ branchView: prefs }).where(eq(s.users.id, kim));
    const [u] = await db.select().from(s.users).where(eq(s.users.id, kim));
    await dal.startSession(u);
    jar.set(BRANCH_COOKIE, secim);
  };
  const tool = async (name: string) => {
    const { TOOLS } = await import("../src/server/mcp/tools");
    const t = TOOLS.find((x) => x.name === name)!;
    return (args: Record<string, unknown>) => (t.run as (a: unknown, c: unknown) => Promise<Record<string, unknown>>)(t.inputSchema.parse(args), { base: "https://panel.test", now: new Date() });
  };

  /** Marina'nın bütün işletme geneli okumaları (ekranların yükleyicileri); `leaks` bunların hiçbirinde işareti aramaz */
  async function marinaReads() {
    const { loadUpcoming, recentNotifications } = await import("../src/server/notify/digest");
    const { loadAreaCashPlan } = await import("../src/server/data/cash-plan");
    const { loadSupplierLedger } = await import("../src/server/data/suppliers");
    const { loadInvestments } = await import("../src/server/data/investments");
    const { loadFixedForReminders } = await import("../src/server/data/fixed-reminders");
    const { loadRecentPaid } = await import("../src/server/data/recent-paid");
    const { loadPurchaseLots } = await import("../src/server/data/purchase-lots");
    const { loadModel } = await import("../src/server/data/dataset");
    const { loadInvoiceCariLinks, loadCariExport } = await import("../src/server/data/cari");
    const upcoming = await loadUpcoming(undefined, { branch: "marina" });
    const model = await loadModel();
    return {
      // Ödemeler, Bugün, zil, Genel bakış, e-posta: aynı yükleyici (invoiceBranches iç eşleme, ekrana çıkmaz)
      upcoming: { items: upcoming.items, later: upcoming.laterInvoices, covered: upcoming.covered, shared: upcoming.shared, reminders: upcoming.reminders, sharedHidden: upcoming.sharedHidden },
      // Faturalar, Gelir-gider: veri kümesinin faturaları ve Sabit giderler listesi
      invoices: model.ds.invoices,
      fixedList: model.fixedList,
      pnl: { shared: model.pnlMonth(MONTH).shared, profit: model.pnlMonth(MONTH).profit, expenses: model.pnlMonth(MONTH).expenses },
      cash: await loadAreaCashPlan("marina").then((p) => ({ plan: p.view.plan, flow: p.flow })),
      ledger: await loadSupplierLedger("marina").then((l) => ({ groups: l.groups.map((g) => ({ name: g.name, invoices: g.invoices, account: g.account, shared: g.shared })), sharedHidden: l.sharedHidden })),
      investments: await loadInvestments("marina"),
      fixedCandidates: (await loadFixedForReminders(db, MONTH, "marina")).candidates,
      recentPaid: await loadRecentPaid("marina"),
      lots: await loadPurchaseLots("marina"),
      // Hammaddenin tedarikçilere göre fiyatı (hammadde penceresi): işletme geneli faturanın kalemi
      supplierPrices: await (await import("../src/server/data/supplier-prices")).loadSupplierPrices(ids.ingredient, today, "marina"),
      cariLinks: await loadInvoiceCariLinks("marina"),
      cariExport: await loadCariExport("marina"),
      notifications: await recentNotifications(10, "marina"),
    };
  }

  test("Marina'nın varsayılan kipinde işletme geneli tohum hiçbir yükleyicide yok; yalnız sayı", async () => {
    await signIn(ids.ali, "marina");
    const reads = await marinaReads();
    for (const [name, value] of Object.entries(reads)) {
      if (name === "pnl") continue; // tutarlar aşağıda: şubenin kârı
      assert.equal(leakAt(value), null, `${name}: işletme geneli kayıt görünmemeli`);
    }
    const titles = reads.upcoming.items.map((i) => i.title);
    assert.ok(titles.includes("Marina Kira") && titles.includes("Marina Süt"), "Marina'nın ödemesi ve faturası listede");
    assert.ok(reads.upcoming.sharedHidden >= 2, "hatırlatıcı + fatura (+ faturasız borç) tek satır notta sayılır");
    assert.deepEqual(reads.upcoming.shared, [], "faturasız borç da yalnız sayıda");
    assert.equal(reads.pnl.shared.total, 0, "işletme geneli giderlerin tutarı yazılmaz");
    assert.equal((reads.cash.flow as { hidden?: boolean }).hidden, true);
    assert.equal(reads.lots.some((l) => l.invoiceId === ids.invoiceShared), false, "FIFO havuzunda işletme geneli faturanın partisi yok");
    assert.equal(reads.recentPaid.some((e) => e.id === ids.invoiceShared), false);
    assert.equal(reads.recentPaid.some((e) => e.kind === "reminder"), false, "işletme geneli hatırlatıcının ödenmişi yok");
    assert.equal(reads.ledger.sharedHidden !== null && reads.ledger.sharedHidden >= 2, true);
    assert.equal(reads.investments.length, 1, "işletme geneli yatırım yok");
    assert.equal(reads.fixedCandidates.some((f) => f.branchId === null), false, "Sabit giderlerden ekle: işletme geneli kalem aday değil");
    // Faturalar, zil ve Bugün'ün sayıları
    const { loadPanelNotifications } = await import("../src/server/actions/notifications");
    const bell = await loadPanelNotifications();
    assert.equal(leaks(bell), false, "zil: ad ve tutar yok");
    const sharedRow = bell.find((n) => n.id.startsWith("odeme-isletme-geneli-"));
    assert.ok(sharedRow, "zil: tek satır 'işletme geneli ödeme · Tümü'de'");
    // Sayı yalnız zamanı gelenler (vadesi uzak ve "sonra" olanlar değil); gecikmiş varsa kırmızı ve Ödemeler rozetine sayılır
    assert.ok(reads.upcoming.sharedHidden > Number(sharedRow!.title.match(/^(\d+)/)![1]), "vadesi uzak kalem zilin sayısında değil");
    assert.equal(sharedRow!.kind, "danger", "gecikmiş işletme geneli ödeme var: satır kırmızı");
    assert.ok((sharedRow!.overdue ?? 0) >= 1);
    assert.match(sharedRow!.title, /gecikmiş/);
    const { loadToday } = await import("../src/server/data/today");
    const today0 = await loadToday((await dal.getCurrentUser())!);
    assert.equal(leaks(today0.facts), false, "Bugün");
    assert.ok(today0.paymentsSharedHidden >= 1, "Bugün ve Genel bakış: Yaklaşan ödemeler kartında tek satır not için sayı");
    // Bağlantı ve asistanın okumaları
    const odemeler = await tool("odemeler");
    const tedarikci = await tool("tedarikci_ozeti");
    assert.equal(leaks(await odemeler({ aralik: "45gun", nakitPlani: true })), false, "bağlantı: odemeler");
    assert.equal(leaks(await tedarikci({})), false, "bağlantı: tedarikci_ozeti");
    // Dışa aktarımın Faturalar sekmesi
    const { GET } = await import("../src/app/api/export/route");
    const res = await GET({ nextUrl: new URL(`http://panel.test/api/export?ay=${MONTH}&sube=marina`) } as never);
    assert.equal(res.status, 200);
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const sheet = wb.getWorksheet("Faturalar")!;
    const cells: string[] = [];
    sheet.eachRow((r) => r.eachCell((c) => cells.push(String(typeof c.value === "object" && c.value && "result" in c.value ? c.value.result : (c.value ?? "")))));
    assert.equal(cells.some((c) => c.includes(MARK)), false, "dışa aktarım: Faturalar sekmesinde işletme geneli fatura yok");
    assert.equal(cells.some((c) => c.includes("Marina Süt")), true);
  });

  test("tedarikçinin sayfası (keepAll): Yalnız not'ta istemciye giden cari veride işletme geneli fatura, faturasız borç ve geç alım yok", async () => {
    const { loadSupplierLedger } = await import("../src/server/data/suppliers");
    const { loadSupplierCari } = await import("../src/server/data/cari");
    const { hideSharedCariRecords } = await import("../src/lib/cari/branch-account");
    const pageData = async (name: string) => {
      const ledger = await loadSupplierLedger("marina", { keepAll: true });
      const g = ledger.groups.find((x) => x.name === name)!;
      assert.ok(g, `${name}: grup`);
      const loaded = await loadSupplierCari({ card: g.card, invoices: g.allInvoices }, { today: ledger.today, termDays: g.termDays });
      const noteOnly = g.shared?.hidden !== undefined;
      const shown = noteOnly ? g.invoices : g.allInvoices;
      const cari = noteOnly ? hideSharedCariRecords(loaded, new Set(shown.map((i) => i.id)), "marina") : loaded;
      // Sayfanın istemciye verdikleri: fatura listeleri ve cari kayıtlar (ekstre, şeritler, pencereler); `cari.account` firmanın
      // hesabıdır ve şube kipinde sayfa onu kullanmaz (özet kartları g.account'tan)
      const { debts, payments, allocations, foreignIn, strong, weak, late, foreign, drift, expenses } = cari;
      return { noteOnly, loaded, payload: { invoices: g.invoices, allInvoices: noteOnly ? undefined : g.allInvoices, account: g.account, shared: g.shared, cari: { debts, payments, allocations, foreignIn, strong, weak, late, foreign, drift, expenses } } };
    };
    await signIn(ids.ali, "marina");
    for (const name of ["Sütaş", `${MARK} Tedarik`]) {
      const { noteOnly, loaded, payload } = await pageData(name);
      assert.equal(noteOnly, true, name);
      assert.equal(leakAt(payload), null, `${name}: Hesap hareketleri ve şeritler işletme geneli kayıtsız`);
      assert.equal(payload.cari.debts.length, 0, `${name}: faturasız borç yok`);
      assert.equal(payload.cari.late.length, 0, `${name}: faturası gelmeyen alım şeridi yok`);
      if (name === "Sütaş") {
        assert.ok(loaded.debts.length >= 2 && loaded.late.length >= 1, "kayıt gerçekten var (süzülmeden önce)");
        const j = JSON.stringify(payload);
        const at = Math.max(j.indexOf("4321"), j.indexOf("1234"));
        assert.equal(/"amount":(4321|1234)\b/.test(j), false, `faturasız borcun tutarı istemciye gitmez: ${j.slice(Math.max(0, at - 60), at + 60)}`);
      } else {
        assert.equal(payload.invoices.length, 0);
        assert.equal(payload.allInvoices, undefined, "firmanın bütün faturaları istemciye gitmez");
      }
    }
    // Tutarla göster: bugünkü davranış (firmanın bütün kayıtları)
    await signIn(ids.ali, "marina", { ortak_gider: "firma" });
    const shown = await pageData(`${MARK} Tedarik`);
    assert.equal(shown.noteOnly, false);
    assert.equal(leaks(shown.payload), true);
    const { payload: sutas } = await pageData("Sütaş");
    assert.ok(sutas.cari.debts.length >= 2 && sutas.cari.late.length >= 1);
  });

  test("Tutarla göster kipinde ve Tümü'de işletme geneli kayıtlar görünür (bugünkü davranış)", async () => {
    await signIn(ids.ali, "marina", { ortak_gider: "firma" });
    const shown = await marinaReads();
    assert.equal(leaks(shown.upcoming), true, "Ödemeler: işletme geneli hatırlatıcı ve fatura listede");
    assert.equal(leaks(shown.invoices), true, "Faturalar");
    assert.equal(leaks(shown.cash.flow), true, "Nakit planı: İşletme geneli satırı tutarıyla");
    assert.equal(leaks(shown.ledger), true, "Tedarikçiler: işletme geneli faturası bakiyede");
    assert.equal(leaks(shown.investments), true);
    assert.equal(shown.fixedCandidates.some((f) => f.branchId === null), true);
    assert.equal(shown.lots.some((l) => l.invoiceId === ids.invoiceShared), true, "FIFO havuzu");
    assert.equal(leaks(shown.supplierPrices), true, "Hammadde fiyatları: işletme geneli faturanın kalemi");
    assert.equal(shown.upcoming.sharedHidden, 0);
    assert.ok(shown.pnl.shared.total > 0, "bilgi satırı: İşletme geneli payı");
    await signIn(ids.ali, ALL_BRANCHES);
    const all = await marinaReadsAll();
    assert.equal(leaks(all.upcoming), true, "Tümü: ödemeler");
    assert.equal(leaks(all.invoices), true, "Tümü: faturalar");
    assert.equal(leaks(all.investments), true);
  });

  async function marinaReadsAll() {
    const { loadUpcoming } = await import("../src/server/notify/digest");
    const { loadInvestments } = await import("../src/server/data/investments");
    const { loadModel } = await import("../src/server/data/dataset");
    return {
      upcoming: (await loadUpcoming(undefined, { branch: ALL_BRANCHES })).items,
      invoices: (await loadModel()).ds.invoices,
      investments: await loadInvestments(ALL_BRANCHES),
    };
  }

  test("Tümü'nün rakamı ve şubenin kârı iki kipte aynı", async () => {
    const { loadModel } = await import("../src/server/data/dataset");
    const pnl = async (sc: string, prefs: BranchViewPrefs) => {
      await signIn(ids.ali, sc, prefs);
      const m = await loadModel();
      const p = m.pnlMonth(MONTH);
      return { profit: Math.round(p.profit * 100) / 100, expenses: Math.round(p.expenses * 100) / 100, revenue: Math.round((p.revenueTotalNet ?? 0) * 100) / 100 };
    };
    const [noted, shown] = [await pnl("marina", {}), await pnl("marina", { ortak_gider: "firma" })];
    assert.deepEqual(noted, shown, "şubenin kârı, giderleri ve cirosu iki kipte aynı");
    const [allNoted, allShown] = [await pnl(ALL_BRANCHES, {}), await pnl(ALL_BRANCHES, { ortak_gider: "firma" })];
    assert.deepEqual(allNoted, allShown, "Tümü'nün rakamı iki kipte aynı");
    assert.ok(allNoted.expenses > noted.expenses, "Tümü işletme geneli giderleri bir kez sayar");
    // Muhasebecinin varsayılanı da "Yalnız not": işletme geneli fatura onun Faturalar'ında da yok
    await signIn(ids.zeynep, "marina");
    assert.equal(await scope.currentBranchView("ortak_gider"), "sube");
    assert.equal(leaks((await loadModel()).ds.invoices), false);
    // Müdür (Marina'ya kilitli): tercih ne yazarsa yazsın "Yalnız not"
    await signIn(ids.mert, "marina", { ortak_gider: "firma" });
    assert.equal(leaks((await loadModel()).ds.invoices), false);
  });

  test("kapalı döneme düşen kayıt sayısı: işletme geneli yalnız Tutarla göster'de", async () => {
    const { loadHeldRecords } = await import("../src/server/closed-period");
    const old = new Date(Date.now() - 86_400_000 * 40).toISOString();
    const periods = { months: { [MONTH]: { at: old } } } as never;
    const own = await loadHeldRecords(db, periods, "marina", false);
    const withShared = await loadHeldRecords(db, periods, "marina", true);
    assert.equal(own.some((h) => h.title.includes(MARK) || h.detail?.includes(MARK)), false);
    assert.equal(withShared.some((h) => h.title.includes(MARK) || h.detail?.includes(MARK)), true);
    assert.ok(withShared.length > own.length);
  });

  test("kayıt defterleri (şube ayrımı 3): işlem geçmişi, zilin kapalı gün satırları ve sayım uyarısı yalnız şubenin; şubesizler Tümü'de", async () => {
    const closed = await import("../src/server/closed-days");
    const alerts = await import("../src/server/data/count-alerts");
    const { recentNotifications } = await import("../src/server/notify/digest");
    const [staff] = await db.insert(s.users).values({ name: "Personel", email: "personel@ornek.com", role: "staff", branchId: "marina", passwordHash: "x" }).returning({ id: s.users.id });
    await db.insert(s.notificationLog).values([
      { key: "kasa:marina:1", subject: "Marina gün sonu", recipients: "a@ornek.com", branchId: "marina" },
      { key: "digest:1", subject: `${MARK} sabah e-postası`, recipients: "a@ornek.com" },
    ]);
    assert.deepEqual((await recentNotifications(10, "marina")).map((r) => r.subject), ["Marina gün sonu"], "Son gönderimler: firmaya giden e-posta şubenin listesinde değil");
    assert.equal((await recentNotifications(10, ALL_BRANCHES)).length, 2, "Tümü'nde ikisi");
    await db.insert(s.activityLog).values([
      { userId: staff.id, userName: "Personel", action: "Özel gün ekledi", detail: "Marina kaydı", branchId: "marina" },
      { userId: staff.id, userName: "Personel", action: "Özel gün ekledi", detail: `${MARK} şubesiz kayıt`, branchId: null },
    ]);
    const since = new Date(Date.now() - 60_000);
    const rows = await closed.closedInfoRows(since, "marina");
    assert.deepEqual(rows.map((r) => r.detail), ["Marina kaydı"], "zilin kapalı gün satırı: şubesiz kayıt yok");
    assert.equal((await closed.closedInfoRows(since, ALL_BRANCHES)).length, 2, "Tümü'nde ikisi");
    // Sayım uyarısı: şubenin kaydı sayılır; ayrıntısı şubeyi söylemeyen şubesiz eski kayıt şubenin uyarısında değil
    const { monthLabel } = await import("../src/lib/format");
    const { shiftMonth } = await import("../src/lib/calc/engine");
    // Geç kayıt iş gününe bakar: ayın 1'inde 05.00'ten önce bir önceki ay daha bitmemiştir
    const { businessDate } = await import("../src/lib/cash-report");
    const prev = shiftMonth(businessDate().slice(0, 7), -1);
    const label = monthLabel(prev);
    await db.insert(s.activityLog).values([
      { userId: staff.id, userName: "Personel", action: "Stok sayımı", detail: `${label}: 3 kalem`, branchId: "marina" },
      { userId: staff.id, userName: "Personel", action: "Stok sayımı", detail: `${label}: 5 kalem ${MARK}`, branchId: null },
    ]);
    const marinaLate = await alerts.loadStaffLateEdits(prev, "marina");
    assert.equal(marinaLate.reduce((a, e) => a + e.saves, 0), 1, "yalnız şubenin kaydı");
    assert.equal(JSON.stringify(marinaLate).includes(MARK), false);
    const allLate = await alerts.loadStaffLateEdits(prev, ALL_BRANCHES);
    assert.equal(allLate.reduce((a, e) => a + e.saves, 0), 2, "Tümü'nde ikisi");
  });
});
