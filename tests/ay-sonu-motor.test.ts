// Gelir-gider motorunun ay sonu görünümü (docs/planlar/ay-sonu-tahmini.md §6.1, §15.2): `pnlMonth(ay, { monthEnd })`.
// Biten ayda `pnlMonth(ay)` ile hücre hücre aynıdır (kasa kaynaklı ay, elle ay, "Tümü" iki şube, şube görünümü, yemek
// kartı, part-time, stopaj, tam ay kira, günlük kalem); süren ayda aylık kalem, maaş ve stopaj ayın tamamı, günlük kalem
// tahmini açık günle, part-time Vardiya planıyla, elle hücre aynı; ay ortasında açılan şube açılış gününden. monthEnd'siz
// çağrı değişmez (ayrı önbellek). Ayrıca modelden ay sonu tahmini (aySonuOf). Bütün tutarlar uydurmadır.
// Çalıştırma: npx tsx --test tests/ay-sonu-motor.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { aySonuOf, TILL_RECENT_DAYS } from "../src/lib/calc/ay-sonu";
import { createModel, type MonthEndDays, type PnlMonthCalc } from "../src/lib/calc/engine";
import type { Dataset, ExpenseCategory, FixedExpense, Month, Staff } from "../src/lib/calc/types";
import { resolveBranchMonths, resolveMonths, tillMonths, tillOpenedOn, type MonthEntry, type TillRow } from "../src/lib/cash-month";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import { addDays } from "../src/lib/reminders";

const close = (a: number | null | undefined, b: number, msg: string, eps = 0.01) => {
  assert.ok(typeof a === "number" && Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
};

const NOV = "2026-11";
const THROUGH = "2026-11-20";

const row = (date: string, branchId: string, zTotal = 20_000): TillRow => ({
  date,
  branchId,
  zTotal,
  card: zTotal * 0.6,
  mealCard: 0,
  discounts: null,
  offRevenue: null,
});
const span = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
const entry = (month: string, o: Partial<MonthEntry> = {}): MonthEntry => ({ month, openDays: null, posRevenue: null, discounts: null, offRevenue: null, cardShare: null, note: null, ...o });

/** "Tümü"nün ay bilgisi: şube şube çözülüp toplanır (src/server/data/dataset.ts ile aynı kurgu; tests/sube-kasa-ay.test.ts) */
function tumu(rows: TillRow[], through: string, opened: Record<string, string | null> = {}): Month[] {
  const ids = [...new Set(rows.map((r) => r.branchId!))];
  const first = (rs: TillRow[]) => rs.reduce<TillRow | null>((a, r) => (a === null || r.date < a.date ? r : a), null)?.branchId;
  const of = (rs: TillRow[], id: string | undefined) =>
    tillMonths(rs, through, undefined, undefined, undefined, undefined, undefined, id ? tillOpenedOn({ id, openedOn: opened[id] ?? null }) : null);
  const rowsOf = (sel: readonly string[]) => rows.filter((r) => sel.includes(r.branchId!));
  return resolveBranchMonths(
    ids.map((id) => ({ branchId: id, entries: [], tills: of(rowsOf([id]), id) })),
    of(rows, first(rows)),
    (sel) => of(rowsOf(sel), first(rowsOf(sel))),
  );
}

const FIXED: FixedExpense[] = [
  // Resmi kirası olan kira: stopajı ayrı satır (brüt 50.000 × %20)
  { id: 1, name: "Kira", section: "kira", period: "aylik", amount: 90_000, officialAmount: 50_000, officialBasis: "brut", landlordType: "sahis", branchId: "tuzla", note: null, active: true, sortOrder: 1 },
  { id: 2, name: "Elektrik", section: "faturalar", period: "aylik", amount: 30_000, branchId: null, note: null, active: true, sortOrder: 2 },
  { id: 3, name: "Temizlik", section: "genel", period: "gunluk", amount: 1_000, branchId: "tuzla", note: null, active: true, sortOrder: 3 },
  // "Açık güne göre oranla" kapalı (tam ay)
  { id: 4, name: "Depo", section: "kira", period: "aylik", amount: 15_000, prorate: false, branchId: "tuzla", note: null, active: true, sortOrder: 4 },
  { id: 5, name: "Muhasebe", section: "genel", period: "aylik", amount: 12_000, branchId: null, note: null, active: true, sortOrder: 5 },
];
const STAFF: Staff[] = [
  { id: 1, name: "Kişi A", netSalary: 30_000, extras: 0, mealCard: true, active: true, branchId: "tuzla" },
  { id: 2, name: "Kişi B", netSalary: 0, extras: 0, kind: "part_time", dailyWage: 1_000, userId: 9, active: true, branchId: "tuzla" },
];
/** Part-time'ın Vardiya planı: Ekim'de 4 gün, Kasım'da 5, 15, 25, 28 (kesim 20 Kasım) */
const SHIFTS = ["2026-10-03", "2026-10-10", "2026-10-17", "2026-10-24", "2026-11-05", "2026-11-15", "2026-11-25", "2026-11-28"].map((date) => ({ branchId: "tuzla", personRef: "u:9", date }));
const REKLAM: ExpenseCategory = { id: 7, name: "Reklam", section: "genel", panelGroup: "reklam", invoiceCategory: null, monthly: true, active: true, sortOrder: 1 } as ExpenseCategory;

/** Tek şube (Tuzla), kasa raporları 23 Ağustos → 20 Kasım; Eylül'ün cirosu ve açık günü elle yazılmış */
const TUZLA_ROWS = span(addDays(`${NOV}-01`, -TILL_RECENT_DAYS), THROUGH).map((d) => row(d, "tuzla"));

function dataset(o: Partial<Dataset> = {}): Dataset {
  return {
    settings: DEFAULT_SETTINGS,
    ingredients: [],
    categories: [],
    products: [],
    recipeItems: [],
    months: resolveMonths([entry("2026-09", { openDays: 26, posRevenue: 500_000 })], tillMonths(TUZLA_ROWS, THROUGH)),
    salesLines: [],
    invoices: [],
    staff: STAFF,
    shifts: SHIFTS,
    fixedExpenses: FIXED,
    pnlEntries: [
      { month: "2026-11", rowKey: "fixed:5", amount: 12_345 },
      { month: "2026-09", rowKey: "manual:su", amount: 4_000 },
      { month: "2026-10", rowKey: "manual:su", amount: 4_000 },
    ],
    stockCounts: [],
    stockExtras: [],
    purchaseQuantities: [],
    expenseCategories: [REKLAM],
    expenseEntries: [{ id: 1, date: "2026-10-01", categoryId: 7, description: null, amount: 10_000, paymentMethod: null, note: null, branchId: null }],
    currentMonth: NOV,
    tillRecent: TUZLA_ROWS,
    viewBranches: [{ id: "tuzla", name: "Tuzla", openedOn: null }],
    closedByBranch: { tuzla: [] },
    ...o,
  };
}

/** İki şube: Tuzla Ekim başından, Marina `opened` gününden; ikisinin de personeli ve sabit gideri var */
function twoBranches(opened: string): Dataset {
  const rows = [
    ...span("2026-10-01", THROUGH).map((d) => row(d, "tuzla")),
    ...span(opened, THROUGH).map((d) => row(d, "marina", 12_000)),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
  return dataset({
    months: tumu(rows, THROUGH, { marina: opened }),
    staff: [...STAFF, { id: 3, name: "Kişi C", netSalary: 30_000, extras: 0, mealCard: true, active: true, branchId: "marina" }],
    fixedExpenses: [...FIXED, { id: 11, name: "Marina kira", section: "kira", period: "aylik", amount: 30_000, branchId: "marina", note: null, active: true, sortOrder: 11 }],
    tillRecent: rows,
    viewBranches: [
      { id: "tuzla", name: "Tuzla", openedOn: null },
      { id: "marina", name: "Marina", openedOn: opened },
    ],
    closedByBranch: { tuzla: [], marina: [] },
  });
}

/** Marina'nın şube görünümü (yükleyicinin süzdüğü gibi: şubenin ayı, personeli, kendi ve işletme geneli sabit gideri) */
function marinaView(): Dataset {
  const all = twoBranches("2026-10-10");
  const marinaRows = (all.tillRecent ?? []).filter((r) => r.branchId === "marina");
  return {
    ...all,
    branchView: { id: "marina", name: "Marina", kind: "fiziksel" },
    months: resolveMonths([], tillMonths([...marinaRows], THROUGH, undefined, undefined, undefined, undefined, undefined, "2026-10-10")),
    companyMonths: all.months,
    staff: all.staff.filter((s) => s.branchId === "marina"),
    fixedExpenses: all.fixedExpenses.filter((f) => f.branchId === "marina" || f.branchId === null),
    pnlEntries: [],
    shifts: [],
    tillRecent: marinaRows,
    viewBranches: [{ id: "marina", name: "Marina", openedOn: "2026-10-10" }],
    closedByBranch: { marina: [] },
  };
}

/** Biten ayın ay sonu görünümü: ayın açık günüyle ("Tümü"de şube şube) */
function endOfClosed(info: Month | undefined): MonthEndDays {
  return {
    openDays: info?.openDays ?? 0,
    ...(info?.byBranch ? { byBranch: Object.fromEntries(Object.entries(info.byBranch).map(([id, m]) => [id, m.openDays ?? 0])) } : {}),
  };
}

const fixedSum = (pm: PnlMonthCalc) => pm.sections.personel + pm.sections.faturalar + pm.sections.kira + pm.sections.genel;
const cell = (pm: PnlMonthCalc, key: string) => pm.cells.get(key)?.value ?? null;

// ---------------------------------------------------------------- Özdeşlik

test("özdeşlik: biten her ayda ay sonu görünümü pnlMonth(ay) ile hücre hücre, bölüm bölüm aynı", () => {
  const cases: [string, Dataset][] = [
    ["Tümü tek şube (kasa kaynaklı ay, elle ay, yemek kartı, part-time, stopaj, tam ay kira, günlük kalem, elle hücre)", dataset()],
    ["Tümü iki şube (Marina Ekim'de açıldı)", twoBranches("2026-10-10")],
    ["şube görünümü (Marina)", marinaView()],
  ];
  for (const [name, ds] of cases) {
    const model = createModel(ds, { personal: true });
    const months = ["2026-08", "2026-09", "2026-10"];
    for (const m of months) {
      const plainCalc = model.pnlMonth(m);
      const end = model.pnlMonth(m, { monthEnd: endOfClosed(plainCalc.info) });
      assert.notEqual(end, plainCalc, `${name} ${m}: ayrı önbellek`);
      assert.deepStrictEqual(end, plainCalc, `${name} ${m}`);
    }
    // Denemenin gerçekten bir şey sınadığı: Ekim'de personel, stopaj, günlük kalem ve tam ay kira var
    const oct = model.pnlMonth("2026-10");
    if (!ds.branchView) {
      assert.ok((cell(oct, "personnel:net") ?? 0) > 0 && (cell(oct, "stopaj:1") ?? 0) > 0 && (cell(oct, "fixed:3") ?? 0) > 0 && (cell(oct, "fixed:4") ?? 0) > 0, name);
      assert.ok((cell(oct, "personnel:parttime") ?? 0) > 0 && (cell(oct, "personnel:meal") ?? 0) > 0, name);
    }
  }
});

test("özdeşlik: elle yazılmış ay (Eylül) kendi açık günüyle", () => {
  const model = createModel(dataset());
  const sep = model.pnlMonth("2026-09");
  assert.equal(sep.info?.sources?.openDays, "manual");
  assert.equal(sep.openDays, 26);
  assert.deepStrictEqual(model.pnlMonth("2026-09", { monthEnd: { openDays: 26 } }), sep);
});

// ---------------------------------------------------------------- Süren ay

test("süren ay, kasa kaynaklı: aylık kalem, maaş ve stopaj ayın tamamı; günlük kalem tahmini açık günle; elle hücre aynı", () => {
  const model = createModel(dataset());
  const pm = model.pnlMonth(NOV);
  assert.equal(pm.prorationDays, 20, "bugüne kadar: 1–20 Kasım");
  const end = model.pnlMonth(NOV, { monthEnd: { openDays: 28 } });
  assert.equal(end.prorationDays, 30, "ay sonu: ayın tamamı (kasa kaynaklı ayda kapalı gün oranı düşürmez)");
  // Aylık kalem = aylık karşılık
  close(cell(end, "fixed:1"), 90_000, "kira ay sonu");
  close(cell(pm, "fixed:1"), 60_000, "kira bugüne kadar (20/30)");
  close(cell(end, "fixed:2"), 30_000, "işletme geneli aylık kalem");
  close(cell(end, "stopaj:1"), 10_000, "stopaj tam ay");
  close(cell(pm, "stopaj:1"), 10_000 * (20 / 30), "stopaj bugüne kadar");
  close(cell(end, "fixed:4"), 15_000, "tam ay kira");
  close(cell(pm, "fixed:4"), 10_000, "tam ay kira süren ayda bugüne kadar");
  // Günlük kalem: tutar × ayın tahmini açık günü
  close(cell(end, "fixed:3"), 28_000, "günlük 1.000 × 28");
  close(cell(pm, "fixed:3"), 20_000, "günlük 1.000 × 20");
  // Elle yazılmış hücre ayın tutarıdır: iki görünümde aynı
  assert.equal(cell(end, "fixed:5"), 12_345);
  assert.equal(cell(pm, "fixed:5"), 12_345);
  // Maaş: net maaşların toplamı; yemek kartı Ayarlar'daki günle, oran 1
  close(cell(end, "personnel:net"), 30_000, "net maaş ay sonu");
  close(cell(pm, "personnel:net"), 20_000, "net maaş bugüne kadar");
  close(cell(end, "personnel:meal"), DEFAULT_SETTINGS.mealCardDaily * DEFAULT_SETTINGS.mealCardDays, "yemek kartı ay sonu");
  // Ciro, mal maliyeti, komisyon, harcama ve elle satırlar değişmez
  for (const k of ["revenue", "revenueNet", "revenueTotalNet", "cogs", "purchases", "serviceRevenue"] as const) assert.equal(end[k], pm[k], k);
  assert.equal(end.sections.komisyon, pm.sections.komisyon);
  for (const k of ["commission:pos", "manual:su", "manual:diger", "expense:7"]) assert.deepStrictEqual(end.cells.get(k), pm.cells.get(k), k);
  assert.ok(fixedSum(end) > fixedSum(pm));
  // Farklı günle çağrı eski sonucu almaz
  close(cell(model.pnlMonth(NOV, { monthEnd: { openDays: 25 } }), "fixed:3"), 25_000, "günlük 1.000 × 25");
});

test("süren ay, part-time: bugüne kadarki görünümde kesime kadarki günler, ay sonunda Vardiya'nın bütün planı", () => {
  const model = createModel(dataset());
  close(cell(model.pnlMonth(NOV), "personnel:parttime"), 2_000, "5 ve 15 Kasım");
  close(cell(model.pnlMonth(NOV, { monthEnd: { openDays: 30 } }), "personnel:parttime"), 4_000, "5, 15, 25, 28 Kasım");
});

test("süren ay, elle yazılmış ay: oranlamanın günü tahmini açık gün", () => {
  const months = resolveMonths([entry(NOV, { openDays: 15, posRevenue: 300_000 })], []);
  const model = createModel(dataset({ months }));
  close(cell(model.pnlMonth(NOV), "fixed:1"), 45_000, "bugüne kadar 15/30");
  close(cell(model.pnlMonth(NOV, { monthEnd: { openDays: 28 } }), "fixed:1"), 84_000, "ay sonu 28/30");
});

test("süren ay, ay ortasında açılan şube (Tümü): oran açılış gününden ay sonuna", () => {
  const model = createModel(twoBranches("2026-11-10"));
  const pm = model.pnlMonth(NOV);
  const end = model.pnlMonth(NOV, { monthEnd: { openDays: 30, byBranch: { tuzla: 30, marina: 21 } } });
  // Marina'nın kirası: 10 → 20 Kasım (11 gün), ay sonunda 10 → 30 Kasım (21 gün)
  close(cell(pm, "fixed:11"), 11_000, "Marina kira bugüne kadar");
  close(cell(end, "fixed:11"), 21_000, "Marina kira ay sonu");
  // Personel kişi kişi şubesinin günüyle: Tuzla 20/30 → 30/30, Marina 11/30 → 21/30
  close(cell(pm, "personnel:net"), 20_000 + 11_000, "net maaş bugüne kadar");
  close(cell(end, "personnel:net"), 30_000 + 21_000, "net maaş ay sonu");
  // "Tümü"nün şube kırılımı: Marina'nın kirası + kişinin maliyeti şubenin günüyle
  const marinaCost = model.personnelFor(NOV).rows.find((r) => r.staff.branchId === "marina")!.total;
  close(end.byBranch.marina, 21_000 + marinaCost * (21 / 30), "Marina'ya yazılan gider ay sonu");
  close(pm.byBranch.marina, 11_000 + marinaCost * (11 / 30), "Marina'ya yazılan gider bugüne kadar");
});

test("monthEnd'siz çağrı değişmez: önce ay sonu görünümü çağrılsa da Gelir-gider ve 'aynı gider iki kez' bulguları aynı", () => {
  const fresh = createModel(dataset());
  const touched = createModel(dataset());
  touched.pnlMonth(NOV, { monthEnd: { openDays: 28 } });
  touched.pnlMonth("2026-10", { monthEnd: { openDays: 31 } });
  for (const m of ["2026-10", NOV]) {
    assert.deepStrictEqual(touched.pnlMonth(m), fresh.pnlMonth(m), m);
    assert.deepStrictEqual(touched.duplicateExpenses(m), fresh.duplicateExpenses(m), `${m} bulgular`);
  }
  assert.deepStrictEqual(touched.pnlRowDefs(["2026-10", NOV]), fresh.pnlRowDefs(["2026-10", NOV]));
});

// ---------------------------------------------------------------- Modelden tahmin

test("aySonuOf: bugüne kadar Gelir-gider'in sütunu, ay sonu sabit gider motorun görünümü, tahmini kalemler", () => {
  const model = createModel(dataset());
  const a = aySonuOf(model, { today: "2026-11-21", target: null })!;
  const pm = model.pnlMonth(NOV);
  // §3.3 madde 1: "Bugüne kadar net" Gelir-gider'in KÂR / ZARAR hücresi
  assert.equal(a.todate.profit, pm.profit);
  assert.equal(a.todate.total, pm.revenueTotalNet);
  assert.equal(a.todate.fixed, fixedSum(pm));
  assert.equal(a.todate.cutoffDay, 20);
  assert.equal(a.remaining.days, 10);
  assert.equal(a.state, "tahmin");
  // Ay sonu görünümü bugüne kadarki 20 açık gün + 10 kalan günle
  assert.equal(a.fixedEnd.engine, fixedSum(model.pnlMonth(NOV, { monthEnd: { openDays: 30 } })));
  // Reklam (her ay girilir) bu ay girilmedi; SU GİDERİ son iki ayda yazıldı, bu ay yok
  assert.deepEqual(
    a.fixedEnd.estimates.map((e) => [e.label, e.amount]),
    [
      ["Reklam", 10_000],
      ["SU GİDERİ", 4_000],
    ],
  );
  assert.ok(a.notes.some((n) => n.code === "tahmini-gider"));
  // Kesimden sonra planı olan part-time: not yok
  assert.ok(!a.notes.some((n) => n.code === "parttime-plan"));
  // Kalan ciro: her gün 20.000 (8 haftanın her günü aynı)
  close(a.remaining.kasa?.mid, 200_000, "kalan 10 gün");
});

test("aySonuOf: online kanalda, açık fiziksel şube yokken null; kapalı gün kalan günden düşer", () => {
  assert.equal(aySonuOf(createModel(dataset({ branchView: { id: "online", name: "laffogato.net", kind: "online" } })), { today: "2026-11-21", target: null }), null);
  assert.equal(aySonuOf(createModel(dataset({ viewBranches: [] })), { today: "2026-11-21", target: null }), null);
  const model = createModel(dataset({ closedByBranch: { tuzla: ["2026-11-23", "2026-11-24"] } }));
  const a = aySonuOf(model, { today: "2026-11-21", target: null })!;
  assert.equal(a.remaining.days, 8);
  // Kasa kaynaklı ayda kapalı gün kira ve maaşı düşürmez
  assert.equal(a.fixedEnd.engine, fixedSum(createModel(dataset()).pnlMonth(NOV, { monthEnd: { openDays: 30 } })) - 2_000, "yalnız günlük kalem 2 gün az");
});

test("aySonuOf (Tümü, iki şube): şube şube kesim ve açık gün; ay sonu görünümü şube şube", () => {
  const model = createModel(twoBranches("2026-11-10"));
  const a = aySonuOf(model, { today: "2026-11-21", target: null })!;
  assert.equal(a.scope.kind, "tumu");
  assert.equal(a.remaining.days, 10);
  const marina = a.basis.branches.find((b) => b.id === "marina")!;
  assert.equal(marina.observed, 10, "11–20 Kasım (açılış günü hariç)");
  assert.equal(marina.state, "kaba");
  assert.ok(a.notes.some((n) => n.code === "kaba-sube"));
  assert.equal(a.fixedEnd.engine, fixedSum(model.pnlMonth(NOV, { monthEnd: { openDays: 30, byBranch: { tuzla: 30, marina: 21 } } })));
});
