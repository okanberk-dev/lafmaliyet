// Şube ayrımı 2 ve 3 (2 Aralık 2026; docs/SUBE.md › İşletme geneli kayıtlar): saf kurallar ve kaynağın biçimi. Şube
// seçiliyken işletme geneli kayıtlar yalnız tek satır not; bütün varsayılanlar "yalnız şube"; seçicinin altındaki firma geneli
// işareti yalnız şube seçili ve bir alan firma kipindeyken. Gerçek Postgres'teki sınama tests/sube-ayrimi-ortak-db.test.ts.
// Çalıştırma: npx tsx --test tests/sube-secili-yalniz-sube.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { branchAccountOf, branchCariNote, hideSharedCariRecords, sharedCariHidden, sharedCariOf, sharedCariParts } from "../src/lib/cari/branch-account";
import {
  companyWideMarkText,
  companyWideScreens,
  defaultView,
  effectiveView,
  sharedRecordsNote,
  sharedRecordsShown,
  VIEW_AREA_KEYS,
  VIEW_AREAS,
  type BranchViewPrefs,
} from "../src/lib/branch-view";
import { ALL_BRANCHES } from "../src/lib/branches";
import { branchCashFlow, branchFlowNote, hideSharedFlow } from "../src/lib/cash-plan-branch";
import type { CashPlan } from "../src/lib/cash-plan";
import { invoiceInScope, isCompanyWide } from "../src/lib/invoice-branch";
import { digestGroups, digestItemInGroup, hasFirmDigestGroup } from "../src/lib/notify-recipients";
import type { UpcomingItem } from "../src/lib/reminders";
import { scopeUpcoming, upcomingPlace, type InvoiceBranchRef } from "../src/lib/upcoming-scope";

const root = join(__dirname, "..");
const read = (f: string) => readFileSync(join(root, f), "utf8");

// ---------------------------------------------------------------- Varsayılanlar ve kip

test("varsayılanlar: yönetici ve muhasebeci dahil bütün alanlar 'yalnız şube'; İşletme geneli kayıtlar 'Yalnız not'", () => {
  for (const a of VIEW_AREA_KEYS) {
    assert.deepEqual(VIEW_AREAS[a].defaults, { admin: "sube", accountant: "sube" }, a);
    for (const role of ["admin", "accountant"] as const) assert.equal(effectiveView(a, role, false, {}), "sube", `${role} ${a}`);
  }
  assert.equal(VIEW_AREAS.ortak_gider.label, "İşletme geneli kayıtlar");
  assert.deepEqual(VIEW_AREAS.ortak_gider.modes, { sube: "Yalnız not", firma: "Tutarla göster" });
  assert.equal(defaultView("ortak_gider", "accountant"), "sube");
  // Tercihi yazılmış hesap değişmez
  assert.equal(effectiveView("ortak_gider", "accountant", false, { ortak_gider: "firma" }), "firma");
});

test("işletme geneli kayıtlar görünür mü: Tümü'de her zaman, tek şubede yalnız Tutarla göster'de", () => {
  assert.equal(sharedRecordsShown(true, "sube"), true, "Tümü");
  assert.equal(sharedRecordsShown(false, "sube"), false, "Yalnız not");
  assert.equal(sharedRecordsShown(false, "firma"), true, "Tutarla göster");
  assert.equal(sharedRecordsNote(3), "3 işletme geneli kayıt · Tümü'de");
});

// ---------------------------------------------------------------- Ödemeler (S1)

const item = (source: UpcomingItem["source"], sourceId: number, amount = 100): UpcomingItem =>
  ({ ref: `${source}:${sourceId}`, source, sourceId, kind: "odeme", title: `${source}${sourceId}`, detail: null, amount, dueDate: "2026-12-05", daysLeft: 3, status: "soon", repeat: "none", hint: null, href: null }) as unknown as UpcomingItem;

const INVOICES = new Map<number, InvoiceBranchRef>([
  [1, { branchId: "marina", companyWide: false }],
  [2, { branchId: "tuzla", companyWide: false }],
  [3, { branchId: null, companyWide: true }],
  [4, { branchId: null, companyWide: false }],
]);
const invoiceOf = (id: number) => INVOICES.get(id);
const REMINDERS = new Map<number, string | null>([
  [10, "marina"],
  [11, null],
]);
const reminderBranch = (id: number) => REMINDERS.get(id) ?? null;

test("Ödemeler: Yalnız not'ta işletme geneli hatırlatıcı, fatura ve faturasız borç listede değil, sayıda", () => {
  const opts = { shared: false, reminderBranch };
  const place = (i: UpcomingItem) => upcomingPlace(i, "marina", invoiceOf, opts);
  assert.equal(place(item("reminder", 10)), "liste");
  assert.equal(place(item("reminder", 11)), "not", "işletme geneli hatırlatıcı");
  assert.equal(place(item("invoice", 1)), "liste");
  assert.equal(place(item("invoice", 2)), "yok", "öbür şubenin faturası hiç");
  assert.equal(place(item("invoice", 3)), "not", "işletme geneli fatura");
  assert.equal(place(item("invoice", 4)), "secilmemis");
  assert.equal(place(item("cari", 7)), "not", "faturasız borç");
  const up = { items: [item("reminder", 10), item("reminder", 11), item("invoice", 1), item("invoice", 3), item("cari", 7), item("invoice", 4)], later: [], covered: [] };
  const scoped = scopeUpcoming(up, "marina", invoiceOf, opts);
  assert.deepEqual(scoped.items.map((i) => i.ref), ["reminder:10", "invoice:1"]);
  assert.deepEqual(scoped.shared, []);
  assert.equal(scoped.hidden, 3);
  assert.equal(scoped.unassigned.count, 1);
  // Tutarla göster: bugünkü davranış
  const shown = scopeUpcoming(up, "marina", invoiceOf, { shared: true, reminderBranch });
  assert.deepEqual(shown.items.map((i) => i.ref), ["reminder:10", "reminder:11", "invoice:1", "invoice:3"]);
  assert.deepEqual(shown.shared.map((i) => i.ref), ["cari:7"]);
  assert.equal(shown.hidden, 0);
  // Tümü'nde kip yok
  const all = scopeUpcoming(up, ALL_BRANCHES, invoiceOf, opts);
  assert.equal(all.items.length, 6);
  assert.equal(all.hidden, 0);
  // Eski çağrı (kip verilmez) bugünkü kuralla
  assert.equal(upcomingPlace(item("invoice", 3), "marina", invoiceOf), "liste");
  assert.equal(upcomingPlace(item("cari", 7), "marina", invoiceOf), "isletme");
});

test("zil: Yalnız not'ta tek satır yalnız zamanı gelen işletme geneli ödemeyi sayar; gecikmiş ayrı sayılır", () => {
  const withStatus = (i: UpcomingItem, status: UpcomingItem["status"]): UpcomingItem => ({ ...i, status });
  const opts = { shared: false, reminderBranch };
  const up = {
    items: [withStatus(item("reminder", 11), "overdue"), withStatus(item("invoice", 3), "soon"), withStatus(item("reminder", 10), "overdue")],
    later: [withStatus(item("cari", 7), "later")],
    covered: [],
  };
  const scoped = scopeUpcoming(up, "marina", invoiceOf, opts);
  assert.equal(scoped.hidden, 3, "not: hepsi");
  assert.equal(scoped.hiddenDue, 2, "vadesi uzak (sonra) olan zilde sayılmaz");
  assert.equal(scoped.hiddenOverdue, 1, "şubenin gecikmişi değil, yalnız işletme geneli gecikmiş");
  const all = scopeUpcoming(up, ALL_BRANCHES, invoiceOf, opts);
  assert.deepEqual([all.hiddenDue, all.hiddenOverdue], [0, 0]);
});

test("tedarikçinin sayfası: Yalnız not'ta cari kayıtlarda faturasız borç, fatura adayı, geç alım ve işletme geneli faturaya sayılan ödeme yok", () => {
  const cari = {
    debts: [
      { id: 1, invoiceId: null as number | null, amount: 1234 },
      { id: 2, invoiceId: 10 as number | null, amount: 500 },
      { id: 3, invoiceId: 99 as number | null, amount: 700 },
    ],
    payments: [
      { id: 100, date: "2026-11-01", amount: 3000, method: "havale" as const, cashOutBranchId: null as string | null },
      { id: 101, date: "2026-11-02", amount: 800, method: "kasa" as const, cashOutBranchId: "marina" as string | null },
      { id: 102, date: "2026-11-03", amount: 900, method: "havale" as const, cashOutBranchId: null as string | null },
    ],
    allocations: [
      { paymentId: 100, invoiceId: 10 as number | null, amount: 200 },
      { paymentId: 100, invoiceId: 99 as number | null, amount: 2800 },
      { paymentId: 102, invoiceId: 99 as number | null, amount: 900 },
      { paymentId: 101, invoiceId: null as number | null, amount: 800 },
    ],
    foreignIn: [{ invoiceId: 10 }, { invoiceId: 99 }],
    strong: [{ invoiceId: 10, debtIds: [1] }],
    weak: [{ invoiceId: 10, debtIds: [1] }],
    late: [1],
    foreign: [{ paymentId: 100 }],
    drift: [10, 99],
    expenses: { 1: { amount: 1234 }, 2: { amount: 500 } } as Record<number, unknown>,
  };
  const hidden = hideSharedCariRecords(cari, new Set([10]), "marina");
  assert.deepEqual(hidden.debts.map((d) => d.id), [2], "yalnız şubenin faturasına bağlı borç");
  assert.deepEqual(hidden.allocations, [{ paymentId: 100, invoiceId: 10, amount: 200 }], "işletme geneli faturaya ve faturasız borca sayılan dağıtım yok");
  assert.deepEqual(hidden.payments.map((p) => [p.id, p.amount]), [[100, 200], [101, 800]], "ödeme yalnız şubenin faturasına sayılan kısmıyla; şubenin kasası tam; yalnız işletme geneline sayılan yok");
  assert.deepEqual(hidden.foreignIn, [{ invoiceId: 10 }]);
  assert.deepEqual([hidden.strong, hidden.weak, hidden.late, hidden.foreign], [[], [], [], []], "aday ve geç alım uyarısı işletme geneli borcun tutarını taşır");
  assert.deepEqual(hidden.drift, [10]);
  assert.deepEqual(Object.keys(hidden.expenses), ["2"]);
  assert.equal(JSON.stringify(hidden).includes("1234"), false, "faturasız borcun tutarı yok");
  assert.equal(JSON.stringify(hidden).includes("2800"), false, "işletme geneli faturaya sayılan ödeme tutarı yok");
});

test("fatura: Yalnız not'ta işletme geneli fatura şubenin kapsamında değil", () => {
  const shared = { branchId: null, companyWide: true };
  assert.equal(isCompanyWide(shared), true);
  assert.equal(isCompanyWide({ branchId: "marina", companyWide: false }), false);
  assert.equal(invoiceInScope(shared, "marina"), true, "eski kural");
  assert.equal(invoiceInScope(shared, "marina", false), false);
  assert.equal(invoiceInScope({ branchId: "marina", companyWide: false }, "marina", false), true);
});

// ---------------------------------------------------------------- Tedarikçi bakiyeleri (S3)

test("Tedarikçi bakiyeleri: Yalnız not'ta işletme geneli fatura bakiyede değil, İşletme geneli satırı yalnız sayı", () => {
  const inv = (id: number, branchId: string | null, companyWide: boolean, payable: number) =>
    ({ id, date: "2026-11-20", supplier: "Sütaş", amount: payable, discount: 0, payable, vat: 0, unpaid: true, dueDate: "2026-12-05", paidAt: null, branchId, companyWide }) as never;
  const invoices = [inv(1, "marina", false, 1000), inv(2, null, true, 200), inv(3, "tuzla", false, 500)];
  const opts = { today: "2026-12-02", termDays: 30 };
  const own = branchAccountOf({ invoices }, "marina", { ...opts, sharedInvoices: false });
  assert.deepEqual(own.invoices.map((i) => (i as { id: number }).id), [1]);
  assert.equal(own.account.open, 1000);
  const withShared = branchAccountOf({ invoices }, "marina", opts);
  assert.deepEqual(withShared.invoices.map((i) => (i as { id: number }).id), [1, 2], "Tutarla göster: bugünkü");
  assert.equal(withShared.account.open, 1200);
  const hidden = sharedCariHidden({ debtOpenCount: 2, credit: 50 }, 1);
  assert.deepEqual(hidden, { debtOpen: 0, debtOpenCount: 0, credit: 0, balance: 0, hidden: 4 });
  assert.equal(sharedCariParts(hidden), null, "tutar yok: satır çizilmez");
  assert.deepEqual(sharedCariOf({ debtOpen: 300, debtOpenCount: 1, credit: 0 }).hidden, undefined);
  assert.match(branchCariNote("Marina", true).title, /şubenin faturaları$/);
  assert.match(branchCariNote("Marina", true).text, /yalnız sayısı yazılır/);
});

// ---------------------------------------------------------------- Nakit planı (K1)

test("Nakit planı: Yalnız not'ta İşletme geneli satırında tutar ve ad yok, yalnız kalem sayısı", () => {
  const plan = {
    opening: null,
    weeks: [
      { index: 0, lines: [{ key: "reminder:11@2026-12-05", kind: "reminder", direction: "out", amount: 6000, title: "Muhasebe" }, { key: "reminder:10@2026-12-05", kind: "reminder", direction: "out", amount: 100, title: "Kira" }] },
      { index: 1, lines: [] },
    ],
  } as unknown as CashPlan;
  const flow = branchCashFlow(plan, { reminders: new Set([11]), invoices: new Set() }, "Marina");
  assert.equal(flow.sharedTotal, 6000);
  assert.equal(flow.sharedCount, 1);
  const hidden = hideSharedFlow(flow);
  assert.equal(hidden.hidden, true);
  assert.equal(hidden.sharedTotal, 0);
  assert.equal(hidden.sharedCount, 1, "kalem sayısı kalır");
  assert.equal(JSON.stringify(hidden).includes("Muhasebe"), false, "ad yok");
  assert.equal(hidden.shared.every((w) => w.amount === 0 && w.top.length === 0), true);
  assert.match(branchFlowNote("Marina", true).text, /Tümü'de \(tutar ve ad yazılmaz/);
});

// ---------------------------------------------------------------- Sabah e-postası (K8)

test("tedarikçinin sayfası cari veriyi Yalnız not'ta süzer ve firmanın bütün faturalarını istemciye vermez (kaynak biçimi)", () => {
  const page = read("src/app/panel/tedarikciler/[cari]/page.tsx");
  assert.match(page, /hideSharedCariRecords\(loaded, shownIds, area\)/);
  assert.match(page, /allInvoices=\{g\.shared && !noteOnly \? g\.allInvoices : undefined\}/);
});

test("sabah e-postasının şube grubu yalnız kendi şubesinin kalemini alır; şubesiz kalem firmaya giden e-postada", () => {
  assert.equal(digestItemInGroup("marina", ["marina"]), true);
  assert.equal(digestItemInGroup("tuzla", ["marina"]), false);
  assert.equal(digestItemInGroup(null, ["marina"]), false, "işletme geneli ve şubesi seçilmemiş kalem şube grubunda yok");
  assert.equal(digestItemInGroup(null, []), true, "firmaya giden e-posta");
  assert.equal(digestItemInGroup("tuzla", []), true);
});

test("sabah e-postası: firmaya giden grup yoksa şubesiz kalem şube gruplarına gider (ödeme hiçbir e-postadan kaçmaz)", () => {
  const tills = [{ id: "marina" }, { id: "tuzla" }];
  const bound = digestGroups([{ email: "a@ornek.com", branchIds: ["marina"] }, { email: "b@ornek.com", branchIds: ["tuzla"] }], tills);
  assert.equal(hasFirmDigestGroup(bound), false);
  assert.equal(digestItemInGroup(null, ["marina"], false), true, "firma grubu yok: şubesiz kalem şube grubunda");
  assert.equal(digestItemInGroup("tuzla", ["marina"], false), false, "öbür şubenin kalemi yine girmez");
  const withFirm = digestGroups([{ email: "a@ornek.com", branchIds: ["marina"] }, { email: "c@ornek.com", branchIds: [] }], tills);
  assert.equal(hasFirmDigestGroup(withFirm), true);
  assert.equal(digestItemInGroup(null, ["marina"], true), false, "firma grubu varsa şubesiz kalem yalnız onda");
  assert.equal(hasFirmDigestGroup([]), false);
});

// ---------------------------------------------------------------- Seçici altındaki işaret (S5)

test("seçicinin altındaki işaret: yalnız şube seçili ve bir alan firma kipindeyken", () => {
  const base = { activeBranches: 2, role: "admin" as const, locked: false };
  const none: BranchViewPrefs = {};
  const firma = (...areas: (typeof VIEW_AREA_KEYS)[number][]): BranchViewPrefs => Object.fromEntries(areas.map((a) => [a, "firma"]));
  // Varsayılan (hepsi yalnız şube): işaret yok
  assert.deepEqual(companyWideScreens({ ...base, scope: "marina", prefs: none }), []);
  assert.equal(companyWideMarkText(0), null);
  // Bir alan firma kipinde: o alanın ekranları
  const ortak = companyWideScreens({ ...base, scope: "marina", prefs: firma("ortak_gider") });
  assert.deepEqual(ortak.sort(), ["/panel/faturalar", "/panel/gelir-gider", "/panel/giderler", "/panel/harcamalar"]);
  assert.equal(companyWideMarkText(ortak.length), "4 ekran firma geneli · Hesabım");
  // Ekran iki alanda ise bir kez sayılır; ayrıntı sayfası (tedarikçinin sayfası) ayrı ekran sayılmaz
  const odeme = companyWideScreens({ ...base, scope: "marina", prefs: firma("odemeler", "tedarikciler") });
  assert.deepEqual(odeme.sort(), ["/panel/hatirlaticilar", "/panel/tedarikciler"]);
  // "Tümü" seçiliyse işaret yok (çip de yok)
  assert.deepEqual(companyWideScreens({ ...base, scope: ALL_BRANCHES, prefs: firma("ortak_gider") }), []);
  // Tek şube açıkken, kilitli hesapta ve bütün şubeleri görmeyen rolde yok
  assert.deepEqual(companyWideScreens({ ...base, activeBranches: 1, scope: "marina", prefs: firma("ortak_gider") }), []);
  assert.deepEqual(companyWideScreens({ ...base, locked: true, scope: "marina", prefs: firma("ortak_gider") }), []);
  assert.deepEqual(companyWideScreens({ ...base, role: "manager", locked: true, scope: "marina", prefs: firma("ortak_gider") }), []);
  assert.deepEqual(companyWideScreens({ ...base, role: "staff", scope: "marina", prefs: firma("ortak_gider") }), []);
  // Muhasebeci yalnız açabildiği ekranların alanını görür
  const acc = companyWideScreens({ ...base, role: "accountant", scope: "marina", prefs: firma("ortak_gider", "nakit") });
  assert.ok(acc.includes("/panel/gelir-gider") && !acc.includes("/panel/hatirlaticilar/nakit"), JSON.stringify(acc));
});

test("kaynak: işaret seçicinin altında ve telefon üst çubuğunda; Hesabım'a bağlanır", () => {
  const picker = read("src/components/panel/branch-picker.tsx");
  assert.match(picker, /companyWide \? \(/);
  assert.match(picker, /href=\{BRANCH_VIEW_HREF\}/);
  const bar = read("src/components/panel/sidebar.tsx");
  assert.match(bar, /barBranch && branch\?\.companyWide \?/);
  assert.match(bar, /data-top-company-wide/);
  const layout = read("src/app/panel/layout.tsx");
  assert.match(layout, /companyWideScreens\(/);
  assert.match(layout, /locked: branch\.locked \|\| user\.role === "manager"/);
});

// ---------------------------------------------------------------- Kaynak: yükleyiciler kipe bakar

test("kaynak: ödemeler, faturalar, tedarikçiler, nakit planı, stok değeri, komisyon, kapalı dönem ve dışa aktarım aynı kipi okur", () => {
  assert.match(read("src/server/branch-scope.ts"), /export async function sharedShownFor\(scope: BranchScope\): Promise<boolean>/);
  assert.match(read("src/server/notify/digest.ts"), /scope\.shared \?\? \(await sharedShownFor\(single\)\)/);
  assert.match(read("src/server/notify/digest.ts"), /sharedHidden: scoped\.hidden,/);
  assert.match(read("src/server/data/suppliers.ts"), /sharedCariHidden\(full, /);
  assert.match(read("src/server/data/cash-plan.ts"), /hideSharedFlow\(flow\)/);
  assert.match(read("src/server/data/purchase-lots.ts"), /queryPurchaseLots\(getDb\(\), scope, await sharedShownFor\(scope\)\)/);
  assert.match(read("src/server/closed-period.ts"), /invoiceScopeWhere\(scope, shared\)/);
  assert.match(read("src/server/actions/notifications.ts"), /heldCounts\(db, scope, shared\)/);
  assert.match(read("src/server/data/fixed-reminders.ts"), /\(withShared && r\.branchId === null\)/);
  assert.match(read("src/server/data/investments.ts"), /branchWhere\(s\.investments\.branchId, scope\)/);
  assert.match(read("src/server/data/cari.ts"), /invoiceInScope\(i, scope, sharedOn\)/);
  assert.match(read("src/app/panel/komisyonlar/page.tsx"), /const companyShown = !branchMode \|\| \(await sharedShownFor\(scope\)\);/);
  assert.match(read("src/app/panel/hatirlaticilar/page.tsx"), /hidden=\{sharedHidden\}/);
  assert.match(read("src/app/panel/faturalar/page.tsx"), /<BranchViewChip area="ortak_gider"/);
  assert.match(read("src/server/data/dataset.ts"), /invoiceScopeWhere\(scope, !sharedHidden \|\|/);
  // Kayıt defterleri (şube ayrımı 3)
  assert.match(read("src/server/notify/digest.ts"), /\.from\(s\.notificationLog\)\.where\(branchWhere\(s\.notificationLog\.branchId, scope\)\)/);
  assert.match(read("src/server/closed-days.ts"), /scope === ALL_BRANCHES \? undefined : eq\(s\.activityLog\.branchId, scope\)/);
});
