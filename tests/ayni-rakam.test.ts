// Aynı rakam her yerde (denetim 26 Eki 2026, B15): Analiz senaryosu yarım listede Genel bakış'la aynı tabanı kullanır
// (E-12); aylık girişe çevrilen gider başabaşta, ay sonu tahmininde ve nakit planında kalır (E-13); başabaş tek
// yardımcıdan (E-59); kafe kapalı günler ay sonu öngörüsüne girmez (E-41).
// Çalıştırma: npx tsx --test tests/ayni-rakam.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { breakEvenNeeds, profitGroups, scenarioBreakEvenItems, scenarioFixedItems } from "../src/app/panel/analiz/breakdowns";
import { impactData, impactModel, settingsImpact } from "../src/app/panel/ayarlar/impact";
import { aySonuOf } from "../src/lib/calc/ay-sonu";
import { createModel } from "../src/lib/calc/engine";
import { applyScenario, breakEvenOf, dashboard, expensePlanSub, requiredDailyRevenue, scenarioBase } from "../src/lib/calc/insights";
import type { Dataset, ExpenseCategory, ExpenseEntry, Invoice, SalesLine } from "../src/lib/calc/types";
import { FIXED_ESTIMATE_DESCRIPTION } from "../src/lib/constants";
import { BASE_MONTH, CALC_VERSION_KEY, settingsAt, type SettingVersion } from "../src/lib/month-settings";
import { buildCashPlan, EXCLUDABLE_KEY, fixedReminderDrifts, giderTutarlari, hatirlaticiGiderleri, planInputFromModel, planNotes, reminderDriftText, reminderOccurrences, type CashPlan, type CashPlanInput } from "../src/lib/cash-plan";
import { resolveMonth, tillMonths, type TillRow } from "../src/lib/cash-month";
import { shiftMonth } from "../src/lib/calc/engine";
import { addDays, fixedReminderFollow, fixedReminderFollows, fixedReminderNextAmount, type ReminderRow } from "../src/lib/reminders";
import type { SiteSalesMonth } from "../src/lib/site-sales/schema";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;
const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
const ZERO = { priceChangePct: 0, costChangePct: 0, volumeChangePct: 0, extraFixed: 0 };

function close(actual: number | null | undefined, expected: number | null | undefined, label: string, eps = 1e-6) {
  assert.ok(
    actual !== null && actual !== undefined && expected !== null && expected !== undefined && Math.abs(actual - expected) < eps,
    `${label}: beklenen ${expected}, bulunan ${actual}`,
  );
}

const cat = (p: Partial<ExpenseCategory> & Pick<ExpenseCategory, "id" | "name">): ExpenseCategory => ({
  section: "genel",
  panelGroup: "reklam",
  invoiceCategory: null,
  monthly: true,
  active: true,
  sortOrder: p.id,
  ...p,
});
const entry = (id: number, categoryId: number, date: string, amount: number): ExpenseEntry => ({ id, date, categoryId, amount, description: null, paymentMethod: null, note: null });

const influencer = base.fixedExpenses.find((f) => f.name === "Influencer")!;

/** Influencer sabit gideri Ekim'den aylık girişe çevrildi (convertFixedToMonthly): Eylül'de biter, Ekim'e 50.000 ₺ */
function converted(entries: ExpenseEntry[] = [entry(1, 1, "2026-10-01", 50_000)], over: Partial<ExpenseCategory> = {}): Dataset {
  return {
    ...base,
    fixedExpenses: base.fixedExpenses.map((f) => (f.id === influencer.id ? { ...f, endMonth: "2026-09", active: false } : f)),
    expenseCategories: [cat({ id: 1, name: "Influencer", ...over })],
    expenseEntries: entries,
  };
}

// ---------------------------------------------------------------- E-13: aylık girişe çevrilen gider

test("E-13: sabit gideri aynı tutarlı aylık girişe çevirmek başabaşı ve ay sonu tahmininin başabaşını değiştirmez", () => {
  const before = dashboard(createModel(base), "2026-10");
  const model = createModel(converted());
  const after = dashboard(model, "2026-10");
  // Standart temel çevrilen kalemi artık saymaz; başabaşın sabit gideri sayar
  close(before.fixedStandardTotal - after.fixedStandardTotal, 50_000, "standart temel 50.000 düştü");
  close(after.breakEven.fixed, before.breakEven.fixed, "başabaşın sabit gideri aynı", 1);
  close(after.breakEvenDaily, before.breakEvenDaily, "başabaş günlük ciro (±1 ₺)", 1);
  // Ay sonu tahmini kartının bu ayki başabaşı (aySonuOf; kasa geçmişi olmadan "henüz erken", başabaş yine var)
  const ay = { viewBranches: [{ id: "tuzla", name: "Tuzla", openedOn: null }], tillRecent: [], closedByBranch: { tuzla: [] } };
  const aBefore = aySonuOf(createModel({ ...base, ...ay }), { today: "2026-10-20", target: null });
  const aAfter = aySonuOf(createModel({ ...converted(), ...ay }), { today: "2026-10-20", target: null });
  assert.ok(aBefore?.breakEven && aAfter?.breakEven, "bu ayın başabaşı hesaplandı");
  close(aAfter.breakEven.kasaMonth, aBefore.breakEven.kasaMonth, "bu ayın başabaşı (±1 ₺)", 1);
  assert.deepEqual(
    after.breakEven.expenses.map((x) => ({ name: x.cat.name, amount: x.amount, source: x.source, from: x.from })),
    [{ name: "Influencer", amount: 50_000, source: "entered", from: "2026-10" }],
  );
  // Gelecek ay girilmedi: Ekim'in tutarı taşınır (nakit planı, Sabit giderler'in "gelecek ay"ı)
  const nov = model.monthlyExpensePlan("2026-11");
  assert.deepEqual(nov.map((x) => [x.amount, x.source, x.from]), [[50_000, "carried", "2026-10"]]);
  close(model.breakEvenFixedFor("2026-11"), createModel(base).breakEvenFixedFor("2026-11"), "Kasım aynı");
  // Ayarlar'daki etki tarayıcıdaki küçük modelle (impactModel(impactData)) aynı kuraldan
  close(requiredDailyRevenue(impactModel(impactData(model)), "2026-10", 0), after.breakEvenDaily, "Ayarlar etkisi = Genel bakış");
  close(settingsImpact(impactModel(impactData(model)), impactModel(impactData(model))).breakEvenDaily!.before, after.breakEvenDaily, "Ayarlar önizlemesi");
  // "En büyük giderler": toplam başabaşın sabit gideri, aylık harcama da kalem
  assert.ok(after.topExpenses.some((e) => e.name === "Influencer (Aylık harcamalar)" && e.amount === 50_000));
});

test("E-13: kural: biten ay kendi tutarı; süren ay geçen aydan azsa geçen ayın gerçekleşeni; pasif, mal ve tek seferlik sayılmaz", () => {
  const m = createModel(
    converted(
      [entry(1, 1, "2026-09-05", 40_000), entry(2, 1, "2026-10-02", 10_000), entry(3, 2, "2026-10-03", 9_000), entry(4, 3, "2026-09-10", 7_000), entry(5, 4, "2026-10-04", 3_000)],
      {},
    ),
  );
  const ds = m.ds;
  const model = createModel({
    ...ds,
    expenseCategories: [
      ...ds.expenseCategories!,
      cat({ id: 2, name: "Nakit malzeme", section: "mal", panelGroup: "diger" }),
      cat({ id: 3, name: "Eski reklam", active: false }),
      cat({ id: 4, name: "Tek seferlik", monthly: false, panelGroup: "diger" }),
    ],
  });
  // Eylül (biten ay): kendi tutarı; pasif kategori de kendi ayında sayılır
  assert.deepEqual(
    model.monthlyExpensePlan("2026-09").map((x) => [x.cat.name, x.amount, x.source]),
    [
      ["Influencer", 40_000, "entered"],
      ["Eski reklam", 7_000, "entered"],
    ],
  );
  // Ekim (süren ay): girilen 10.000 < Eylül 40.000 → Eylül taşınır; pasif kategori taşınmaz, mal ve tek seferlik yok
  assert.deepEqual(model.monthlyExpensePlan("2026-10").map((x) => [x.cat.name, x.amount, x.source, x.from]), [["Influencer", 40_000, "carried", "2026-09"]]);
  // Kasım (gelecek): geçen aydan beri en büyüğü
  assert.deepEqual(model.monthlyExpensePlan("2026-11").map((x) => [x.amount, x.from]), [[40_000, "2026-09"]]);
  // Döküm alt satırı: Ekim'de 10.000 girildi (daha az), Kasım'da hiç girilmedi
  assert.equal(expensePlanSub(model.monthlyExpensePlan("2026-10")[0]), "Eylül 2026 tutarı taşındı (bu ay girilen daha az)");
  assert.equal(expensePlanSub(model.monthlyExpensePlan("2026-11")[0]), "Eylül 2026 tutarı taşındı (bu ay girilmedi)");
  assert.equal(expensePlanSub(model.monthlyExpensePlan("2026-09")[0]), "Eylül 2026 girişi");
  // Ağustos: kayıt yok
  assert.deepEqual(model.monthlyExpensePlan("2026-08"), []);
  // Kategori yokken başabaşın sabit gideri standart temelle aynı (başlangıç rakamlarıyla uyum)
  const plain = createModel(base);
  close(plain.breakEvenFixedFor("2026-10"), plain.fixedStandardTotalFor("2026-10"), "kategori yok");
});

// ---------------------------------------------------------------- Hesap kuralı sürümü 3: Ayarlar etkisi = Genel bakış

test("sürüm 3: Ayarlar önizlemesi (kırpılmış ay bilgisi) Genel bakış'la aynı personel maliyetini ve başabaşı bulur", () => {
  // EX1 PR 10 inceleme bulgusu 1: önizleme bordro ayarlarını ve şubelerin ilk satış ayını taşımazsa işe başlama ayı boş
  // kişinin yıl içi matrahı ve elle SGK işveren payı farklı çıkıyordu. Netler dilimi geçecek kadar yüksek
  const versions: SettingVersion[] = [
    { key: CALC_VERSION_KEY, branchId: "", fromMonth: BASE_MONTH, value: 1 },
    { key: CALC_VERSION_KEY, branchId: "", fromMonth: "2026-07", value: 3 },
  ];
  const staff = base.staff.slice(0, 2).map((x) => ({ ...x, netSalary: 60_000, startMonth: null, endMonth: null, active: true, kind: "full_time" as const }));
  for (const overrides of [{}, { "sgk.isverenOran": { value: 0.1475 } }] as Record<string, { value: number }>[]) {
    const ds: Dataset = {
      ...base,
      staff,
      staffVersions: [],
      payrollSettings: { periodStart: "2026-01-01", overrides },
      settings: settingsAt(base.settings, versions, "2026-10"),
      settingsBase: base.settings,
      settingVersions: versions,
    };
    const model = createModel(ds);
    assert.equal(model.yasalBordroAt("2026-10"), true);
    const preview = impactModel(impactData(model));
    const branch = staff[0].branchId;
    assert.equal(preview.firstSalesMonthOf(branch), model.firstSalesMonthOf(branch));
    assert.ok((model.firstSalesMonthOf(branch) ?? "9999") < "2026-10", "ilk satış ayı kırpılan aylardan");
    assert.equal(preview.personnelFor("2026-10").total, model.personnelFor("2026-10").total, "personel maliyeti");
    close(requiredDailyRevenue(preview, "2026-10", 0), dashboard(model, "2026-10").breakEvenDaily, "Ayarlar etkisi = Genel bakış");
    close(settingsImpact(preview, preview).breakEvenDaily!.before, dashboard(model, "2026-10").breakEvenDaily, "Ayarlar önizlemesi");
  }
});

// ---------------------------------------------------------------- E-59: tek başabaş

const none = { orders: 0, grossMinor: 0, discountMinor: 0, deliveryMinor: 0, refundedMinor: 0, netMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 };
function siteMonth(month: string, closed = true): SiteSalesMonth {
  return {
    month,
    pulledAt: `${month}-28T06:00:00.000Z`,
    now: `${month}-28T06:00:00.000Z`,
    from: `${month}-01`,
    to: `${month}-30`,
    closed,
    cafe: { ...none, orders: 120, grossMinor: 5_500_000, netMinor: 5_500_000, kdvMinor: 500_000, lines: [] },
    shop: { ...none },
    karaoke: { bookings: 0, collectedMinor: 0, refundedMinor: 0, netMinor: 0, refundPendingMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 },
    manual: { orders: 0, grossMinor: 0, netMinor: 0 },
  };
}

test("E-59: kapanmış site ayında Genel bakış, Sabit giderler, Analiz ve Ayarlar başabaşı aynı", () => {
  // Eylül'ün online ayı kapandı; seçili ay Eylül (satış listesi olan ay)
  const model = createModel({ ...base, siteSales: [siteMonth("2026-09")] });
  const M = "2026-09";
  const d = dashboard(model, M);
  const be = breakEvenOf(model, M);
  assert.ok(be.onlineCover && be.onlineCover.grossProfit > 0, "online örtü var");
  close(be.daily, d.breakEvenDaily, "Genel bakış");
  close(applyScenario(scenarioBase(model, M), ZERO, model.settings.acikGun).base.breakEvenDaily, d.breakEvenDaily, "Analiz › Şu an");
  close(requiredDailyRevenue(model, M, 0), d.breakEvenDaily, "Ayarlar etkisi");
  // Ayarlar tarayıcıda küçük modelle hesaplar: süren ayın listesi varken de son kapanmış online ay düşülür
  const cur = createModel({ ...base, currentMonth: M, siteSales: [siteMonth("2026-08"), siteMonth("2026-09", false)] });
  const curBe = breakEvenOf(cur, M);
  assert.equal(curBe.onlineCover?.month, "2026-08", "son kapanmış online ay");
  close(requiredDailyRevenue(impactModel(impactData(cur)), M, 0), curBe.daily, "Ayarlar = Genel bakış (online örtü)");
  // Eski Giderler formülü (online düşülmeden) daha yüksekti
  assert.ok(be.fixed / be.grossRatio / be.acikGun > d.breakEvenDaily! + 1);
  // Genel bakış'ın bilgi ipucu formülü paranteze alır: (A + B − C) ÷ oran ÷ gün (döküm gibi)
  assert.match(read("src/app/panel/page.tsx"), /d\.breakEven\.expensesTotal \|\| d\.onlineCover \? "\(" : ""\}standart aylık sabit gider/);
  // Sabit giderler sayfası aynı yardımcıyı çağırır, kartın alt satırı online örtüyü söyler
  const page = read("src/app/panel/giderler/page.tsx");
  // Yabancı para birimli şubede (P10b) başabaş çizilmez: KDV hariç ciro ve brüt marjla (P11)
  assert.match(page, /const be = yabanci \? null : breakEvenOf\(model, cur\);/);
  assert.match(page, /breakEvenDaily=\{be \? be\.daily : null\}/);
  assert.match(read("src/app/panel/giderler/expenses-client.tsx"), /online brüt kârı \(\$\{tl\(breakEvenOnline\.amount\)\}\) düşüldü/);
  // Başabaş kalemleri (Analiz dökümü) başabaşın sabit giderini tutar
  close(
    scenarioBreakEvenItems(model, M).reduce((a, r) => a + r.amount, 0),
    be.fixed,
    "kalemler",
    0.5,
  );
});

// ---------------------------------------------------------------- E-12: yarım ayın listesi

/** 1–22 Kasım her gün 15.000 ₺ Z, 100 ₺ indirim (bugün 23 Kasım) */
function kasa(upto = "2026-11-22"): TillRow[] {
  const out: TillRow[] = [];
  for (let d = "2026-11-01"; d <= upto; d = addDays(d, 1)) out.push({ date: d, zTotal: 15_000, card: 10_000, mealCard: 1_000, discounts: 100, offRevenue: null });
  return out;
}
/** Eylül listesi, 1–15 Kasım'ın cirosuna ölçekli */
function novemberList(): SalesLine[] {
  const sep = base.salesLines.filter((l) => l.month === "2026-09");
  const total = sep.reduce((a, l) => a + l.revenue, 0);
  const k = 226_500 / total;
  return sep.map((l, i) => ({ ...l, id: 900_000 + i, month: "2026-11", qty: l.qty * k, revenue: l.revenue * k }));
}
function november(extra: Partial<Dataset> = {}): Dataset {
  const [till] = tillMonths(kasa(), "2026-11-22");
  return {
    ...base,
    currentMonth: "2026-11",
    months: [...base.months, resolveMonth("2026-11", undefined, till)],
    salesLines: [...base.salesLines, ...novemberList()],
    salesCoverage: [{ month: "2026-11", through: "2026-11-15", till: tillMonths(kasa("2026-11-15"), "2026-11-15")[0] ?? null }],
    ...extra,
  };
}

test("E-12: yarım ayın satış listesinde senaryonun 'Şu an'ı Genel bakış'taki net kârla aynı; zam ihtiyacı makul", () => {
  const model = createModel(november());
  const M = "2026-11";
  const d = dashboard(model, M);
  const t = d.theoretical!;
  assert.ok(t.listPeriod, "liste kasa raporlarından kısa");
  const b = scenarioBase(model, M);
  assert.equal(b.listPeriod, "1–15 Kasım");
  const r = applyScenario(b, ZERO, model.settings.acikGun);
  close(r.base.profit, t.netProfit, "Şu an = Genel bakış net kârı", 1);
  close(b.fixed, t.fixedTotal, "sabit gider liste döneminin payı");
  close(b.discountsNet, t.discountsNet, "indirim listenin döneminden");
  close(r.base.breakEvenDaily, d.breakEvenDaily, "başabaş Genel bakış'la aynı");
  // Eski taban: tam ayın sabit gideri ve kasa raporlarının bütün indirimi → dev sahte zarar ve %100'ü aşan zam
  const old = { ...b, fixed: model.fixedStandardTotalFor(M), discountsNet: (model.monthInfo.get(M)?.discounts ?? 0) / (1 + model.settings.kdv), online: 0 };
  const oldNeed = breakEvenNeeds(old);
  const need = breakEvenNeeds(b);
  assert.ok(old.fixed > b.fixed * 1.4, "eski taban tam ayın sabit gideri");
  assert.ok(need.price! < oldNeed.price!, `zam ihtiyacı küçüldü: ${need.price} < ${oldNeed.price}`);
  // Net kâr kartının kalemleri sabit gideri tutar ve listenin payını söyler
  const items = scenarioFixedItems(model, M);
  close(
    items.reduce((a, x) => a + x.amount, 0),
    b.fixed,
    "kalemler",
    0.5,
  );
  assert.ok(items.some((x) => x.sub?.includes("1–15 Kasım payı")));
});

test("E-12: aylık sabit gider değişimi net kâra tabanın dönemine düşen payıyla, başabaşa tamamıyla girer", () => {
  const model = createModel(november());
  const M = "2026-11";
  const b = scenarioBase(model, M);
  // Kasım 1–22 kasa raporu (22 ÷ 30 gün), liste 1–15 (15 ÷ 22): tam ayın yarısı
  close(b.fixedShare, 0.5, "pay");
  assert.equal(b.period, "1–15 Kasım");
  close(model.pnlMonth(M).ratio, 22 / 30, "süren ayın açık gün oranı");
  const r = applyScenario(b, { ...ZERO, extraFixed: -30_000 }, model.settings.acikGun);
  close(r.scenario.profit - r.base.profit, 15_000, "net kâra 30.000'in yarısı");
  close(r.scenario.breakEvenFixed - r.base.breakEvenFixed, -30_000, "başabaşa tamamı");
  // Döküm satırı aynı payı gösterir
  const gs = profitGroups({ b: r.base, s: r.scenario, dirty: true, extraFixed: -30_000, fixedItems: scenarioFixedItems(model, M), month: M });
  const extra = gs.find((g) => g.key === "sabit")!.rows.find((x) => x.key === "extra")!;
  close(extra.amount, 15_000, "döküm satırı");
  assert.match(extra.sub ?? "", /1–15 Kasım payı \(%50\)/);
  close(
    gs.flatMap((g) => g.rows).reduce((a, x) => a + x.amount, 0),
    r.scenario.profit,
    "döküm net kârı tutar",
    1,
  );
  // Kapanmış tam ayda pay 1, dönem yazılmaz
  const sep = scenarioBase(createModel(base), "2026-09");
  assert.equal(sep.fixedShare, 1);
  assert.equal(sep.period, null);
  // Başlangıç verisinden 16 açık günlü süren Ekim: oran 16 ÷ 31
  const oct = scenarioBase(createModel(base), "2026-10");
  close(oct.fixedShare, 16 / 31, "Ekim payı");
  assert.equal(oct.period, "Ekim 2026, 16 gün");
});

test("E-12: online brüt kâr senaryoda ayrı satır; kaydırıcılar değiştirmez", () => {
  const model = createModel({ ...base, siteSales: [siteMonth("2026-09")] });
  const M = "2026-09";
  const d = dashboard(model, M);
  const b = scenarioBase(model, M);
  assert.ok(b.online > 0);
  close(b.online, d.theoretical!.online!.grossProfit, "online brüt kâr");
  const r = applyScenario(b, { priceChangePct: 0.1, costChangePct: 0.2, volumeChangePct: 0.3, extraFixed: 5_000 }, model.settings.acikGun);
  close(r.scenario.online, b.online, "senaryo online'ı değiştirmez");
  close(r.base.profit, d.theoretical!.netProfit, "Şu an = Genel bakış", 1);
  // Zarar etmemek için: online brüt kâr sabit giderin bir kısmını karşılar
  const n = breakEvenNeeds(b);
  close(n.fixedNet, b.fixed - b.online, "satışın karşılayacağı sabit gider");
});

// E-41 (süren ayda kapalı işaretli gün): ay sonu tahmini kapalı günü kalan günden düşer (tests/ay-sonu.test.ts örnek 3,
// tests/ay-sonu-motor.test.ts); Genel bakış'ın eski "ciro ÷ açık gün × ayın açık günü" tahmini kaldırıldı

// ---------------------------------------------------------------- Nakit planı (E-13, E-41, E-46)

const TODAY = "2026-10-22";
const PAYROLL0 = { net: 0, sgk: 0, people: 0 };
function planInput(over: Partial<CashPlanInput> = {}): CashPlanInput {
  return {
    today: TODAY,
    opening: null,
    excluded: [],
    settings: { komisyon: 0.025, kartOrani: 0.8, acikGun: 30 },
    invoiceTermDays: 30,
    cashReports: [],
    posMonth: null,
    online: null,
    invoices: [],
    reminders: [],
    goods: [],
    goodsSpanDays: 0,
    months: Object.fromEntries(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((m) => [m, { payroll: PAYROLL0, fixed: [] }])),
    fixedNames: [],
    ...over,
  };
}
const planLines = (p: CashPlan) => p.weeks.flatMap((w) => w.lines);
let remId = 500;
const reminder = (over: Partial<ReminderRow>): ReminderRow => ({
  id: remId++,
  title: "Kira",
  kind: "kira",
  amount: 5_000,
  dueDate: "2026-11-01",
  anchorDate: over.dueDate ?? "2026-11-01",
  repeat: "monthly",
  remindDaysBefore: 3,
  note: null,
  active: true,
  muhtasarRolu: null,
  ...over,
});

test("E-13 nakit planı: aylık girişe çevrilen gider her ay yayılır; bu ay ödenen düşülür; hatırlatıcı varsa onun gününde", () => {
  const model = createModel(converted());
  const inp = planInputFromModel(model, TODAY);
  assert.deepEqual(inp.months["2026-10"].expenses, [{ id: 1, name: "Influencer", amount: 50_000, paid: 50_000, from: "2026-10" }]);
  assert.deepEqual(inp.months["2026-11"].expenses, [{ id: 1, name: "Influencer", amount: 50_000, paid: 0, from: "2026-10" }]);
  const plan = buildCashPlan(planInput({ months: inp.months, fixedNames: inp.fixedNames }));
  const exp = planLines(plan).filter((l) => l.key === "expense");
  const total = exp.reduce((a, l) => a + l.amount, 0);
  // Ekim ödendi (kalan 0); Kasım'ın tamamı + 1–2 Aralık
  close(total, 50_000 + (50_000 / 31) * 2, "Kasım + 2 gün Aralık", 1e-3);
  assert.match(exp[1].detail ?? "", /Influencer/);
  assert.equal(exp[1].kind, "expense");
  const row = plan.estimates.find((r) => r.key === "expense:1")!;
  assert.equal(row.status, "on");
  assert.equal(row.monthly, 50_000);
  const note = planNotes(plan, { komisyon: 0.025, acikGun: 30, invoiceTermDays: 30 }).find((n) => n.key === "expense")!.text;
  assert.match(note, /her ay girilen 1 kategori/);
  // Not, belge ve kural aynı şeyi söyler: o ay girilen, daha azsa geçen ayınki (girilmediyse değil)
  assert.match(note, /o ay girilen tutar, daha azsa geçen ayınki/);
  const doc = read("docs/NAKIT-PLANI.md");
  assert.match(doc, /Aylık harcamalar'da her ay\s+girilmeyen \(tek seferlik\) ödemeler/);
  assert.match(doc, /her ay girilen her harcama kategorisi tek tek kapatılabilir/);
  assert.doesNotMatch(doc, /Aylık harcamalar'daki fatura dışı\s+ödemeler \(cari/);
  // Tahmine katılanlar'dan kapatılır
  assert.ok(EXCLUDABLE_KEY.test("expense:1"));
  const off = buildCashPlan(planInput({ months: inp.months, excluded: ["expense:1"] }));
  assert.equal(planLines(off).some((l) => l.key === "expense"), false);
  // Adı aynı tutarsız hatırlatıcı: onun gününde Aylık harcamalar'daki tutar, yayılmaz (iki kez sayılmaz)
  const rem = reminder({ title: "Influencer", kind: "odeme", amount: null, dueDate: "2026-11-05", note: "Sabit giderlerden" });
  const withRem = buildCashPlan(planInput({ months: inp.months, fixedNames: inp.fixedNames, reminders: [rem] }));
  assert.equal(planLines(withRem).some((l) => l.key === "expense"), false);
  const remLines = planLines(withRem).filter((l) => l.key.startsWith(`reminder:${rem.id}@`));
  assert.deepEqual(remLines.map((l) => [l.date, l.amount, l.kind]), [["2026-11-05", 50_000, "expense"]]);
  assert.equal(withRem.estimates.find((r) => r.key === "expense:1")!.status, "covered");
});

test("E-13 nakit planı: süren ayda geçen aydan az girildiyse kalanı ayın kalan günlerine yayılır", () => {
  const model = createModel(converted([entry(1, 1, "2026-09-05", 40_000), entry(2, 1, "2026-10-02", 10_000)]));
  const inp = planInputFromModel(model, TODAY);
  assert.deepEqual(inp.months["2026-10"].expenses, [{ id: 1, name: "Influencer", amount: 40_000, paid: 10_000, from: "2026-09" }]);
  const plan = buildCashPlan(planInput({ months: inp.months }));
  const oct = plan.weeks[0].lines.find((l) => l.key === "expense")!;
  // 23–28 Ekim (ilk haftanın yarından sonraki 6 günü) ÷ 9 kalan gün × 30.000
  close(oct.amount, (30_000 / 9) * 6, "ilk hafta", 1e-6);
});

test("E-41 nakit planı: kapalı işaretli günde satış ve online girişi yok; not ve girdi", () => {
  const reports = Array.from({ length: 10 }, (_, i) => ({ date: addDays(TODAY, -1 - i), zTotal: 10_000, card: 6_000, mealCard: 2_000 }));
  const online = { month: "2026-09", perDay: 1_000 };
  const open = buildCashPlan(planInput({ cashReports: reports, online }));
  const shut = buildCashPlan(planInput({ cashReports: reports, online, closedDays: ["2026-10-25", "2026-10-22"] }));
  const sum = (p: CashPlan, key: string) => p.weeks[0].lines.filter((l) => l.key === key).reduce((a, l) => a + l.amount, 0);
  const perDay = 10_000 * (1 - 0.025 * 0.8);
  close(sum(open, "sales") - sum(shut, "sales"), perDay, "bir günlük satış düştü (bugün zaten yok)");
  close(sum(open, "online") - sum(shut, "online"), 1_000, "bir günlük online düştü");
  assert.deepEqual(shut.basis.closedDays, ["2026-10-25"]);
  assert.match(planNotes(shut, { komisyon: 0.025, acikGun: 30, invoiceTermDays: 30 }).find((n) => n.key === "closed")!.text, /1 günde \(25 Eki\)/);
  // Modelden: ufuktaki kapalı günler
  const m = createModel({ ...base, closedDays: ["2026-10-20", "2026-10-25", "2027-01-01"] });
  assert.deepEqual(planInputFromModel(m, TODAY).closedDays, ["2026-10-25"]);
});

test("E-46 nakit planı: tutarlı sabit gider hatırlatıcısı sonraki sürümle farklıysa satırda ve uyarıda söylenir", () => {
  const months = planInput().months;
  const kira = (amount: number) => ({ payroll: PAYROLL0, fixed: [{ id: 1, name: "Kira", period: "aylik" as const, amount, vatRate: 0.2 }] });
  const plan = buildCashPlan(
    planInput({
      months: { ...months, "2026-10": kira(160_000), "2026-11": kira(200_000), "2026-12": kira(200_000) },
      fixedNames: [{ id: 1, name: "Kira", period: "aylik" }],
      reminders: [reminder({ title: "Kira", amount: 192_000, dueDate: "2026-11-01", note: "Sabit giderlerden" })],
    }),
  );
  const line = planLines(plan).find((l) => l.key.startsWith("reminder:") && l.date === "2026-11-01")!;
  assert.equal(line.amount, 192_000, "plan hatırlatıcının tutarını öder");
  assert.match(line.detail ?? "", /Sabit giderde Kasım 2026 tutarı 240\.000/);
  assert.deepEqual(
    plan.reminderDrift.map((d) => [d.month, d.reminderAmount, d.fixedAmount]),
    [["2026-11", 192_000, 240_000]],
  );
  // Tutar aynıysa uyarı yok
  const same = buildCashPlan(
    planInput({
      months: { ...months, "2026-11": kira(160_000), "2026-12": kira(160_000) },
      fixedNames: [{ id: 1, name: "Kira", period: "aylik" }],
      reminders: [reminder({ title: "Kira", amount: 192_000, dueDate: "2026-11-01" })],
    }),
  );
  assert.deepEqual(same.reminderDrift, []);
});

test("E-46 Ödemeler: hatırlatıcı tutarı bir yıl içindeki sürümle karşılaştırılır; bitmiş ve farklı dönemli kalem karşılaştırılmaz", () => {
  const fixed = [
    { id: 1, name: "Kira", period: "aylik" as const, amount: 160_000, section: "kira" as const, vatRate: null, startMonth: null, endMonth: null },
    { id: 2, name: "Eski reklam", period: "aylik" as const, amount: 10_000, section: "genel" as const, vatRate: null, startMonth: null, endMonth: "2026-09" },
    { id: 3, name: "Sigorta", period: "yillik" as const, amount: 12_000, section: "genel" as const, vatRate: 0, startMonth: null, endMonth: null },
  ];
  const versions = [{ fixedExpenseId: 1, fromMonth: "2027-01", period: "aylik" as const, amount: 200_000 }];
  const rems = [
    reminder({ id: 1, title: "Kira", amount: 192_000, dueDate: "2026-11-01" }),
    reminder({ id: 2, title: "eski reklam", amount: 12_000, dueDate: "2026-11-01" }),
    reminder({ id: 3, title: "Sigorta", amount: 1_000, dueDate: "2026-11-01", repeat: "monthly" }),
    reminder({ id: 4, title: "Kira", amount: 192_000, dueDate: "2026-11-01", active: false }),
  ];
  const drifts = fixedReminderDrifts(rems, fixed, versions, TODAY);
  // Bitmiş kalemin tutarlı hatırlatıcısı bitişten sonraki ilk dönemde söylenir (E-62)
  assert.deepEqual(drifts, [
    { reminderId: 1, title: "Kira", month: "2027-01", reminderAmount: 192_000, fixedAmount: 240_000 },
    { reminderId: 2, title: "eski reklam", month: "2026-11", reminderAmount: 12_000, fixedAmount: 0, ended: "2026-09" },
  ]);
  assert.equal(reminderDriftText(drifts[0]).replace(/\s/g, " "), "Kira: Ocak 2027 döneminde sabit giderde 240.000 ₺ (KDV dahil); hatırlatıcıda 192.000 ₺");
  assert.equal(reminderDriftText(drifts[1]).replace(/\s/g, " "), "eski reklam: sabit gider Eylül 2026 ayında bitti; hatırlatıcı Kasım 2026 döneminde hâlâ 12.000 ₺");
  // Aylık girişe çevrilmiş gider (aynı adlı her ay girilen harcama) bitmiş sayılmaz
  assert.deepEqual(
    fixedReminderDrifts(rems, fixed, versions, TODAY, undefined, ["Eski Reklam"]).map((d) => d.reminderId),
    [1],
  );
  // Zam bir yıldan sonraysa henüz söylenmez
  assert.deepEqual(
    fixedReminderDrifts(rems, fixed, [{ ...versions[0], fromMonth: "2028-01" }], TODAY).map((d) => d.reminderId),
    [2],
  );
  // "Sabit giderlerden ekle" ile açılmış, tutarı sıradaki dönemin sürümü olan hatırlatıcı gideri izler: uyarı yok
  const follows = reminder({ id: 1, title: "Kira", amount: 192_000, dueDate: "2026-11-01", note: "Sabit giderlerden" });
  assert.deepEqual(fixedReminderDrifts([follows], fixed, versions, TODAY), []);
});

test("E-46: iki şubenin aynı adlı giderinde hatırlatıcı kendi şubesinin gideriyle karşılaştırılır, plan ikisini de bir kez sayar", () => {
  const gider = (id: number, branchId: string | null, amount: number) => ({ id, name: "İnternet", branchId, period: "aylik" as const, amount, section: "faturalar" as const, vatRate: 0.2, startMonth: null, endMonth: null });
  const fixed = [gider(1, "tuzla", 650), gider(2, "marina", 500)];
  const rems = [
    reminder({ id: 1, title: "İnternet", branchId: "tuzla", amount: 780, dueDate: "2026-11-05", note: "Sabit giderlerden" }),
    reminder({ id: 2, title: "İnternet", branchId: "marina", amount: 600, dueDate: "2026-11-05", note: "Sabit giderlerden" }),
  ];
  assert.deepEqual(fixedReminderDrifts(rems, fixed, [], TODAY), []);
  const ay = { payroll: { net: 0, sgk: 0, people: 0 }, fixed };
  const plan = buildCashPlan(planInput({ months: { "2026-10": ay, "2026-11": ay, "2026-12": ay, "2027-01": ay }, fixedNames: fixed, reminders: rems }));
  assert.deepEqual(plan.reminderDrift, []);
  assert.ok(!plan.estimates.some((e) => e.key.startsWith("fixed:") && e.status !== "covered"), JSON.stringify(plan.estimates));
  // Eşleşme: önce o ay süren, sonra kendi şubesi (şubesizse işletme geneli), sonra en küçük kimlik; başka şubeninki hiç değil
  const kimlik = (branchId: string | null, xs: readonly (Omit<ReturnType<typeof gider>, "startMonth" | "endMonth"> & AyAraligi)[]) => hatirlaticiGiderleri([reminder({ id: 1, title: "internet", branchId })], xs)({ id: 1 }, "2026-11")?.id;
  assert.deepEqual([kimlik("marina", fixed), kimlik(null, fixed), kimlik(null, [...fixed, gider(3, null, 1)]), kimlik("marina", [fixed[0], gider(3, null, 1)]), kimlik("marina", [fixed[0]])], [2, 1, 3, 3, undefined]);
  const biten = { ...fixed[1], endMonth: "2026-10" };
  const baslayacak = { ...fixed[1], startMonth: "2026-12" };
  assert.deepEqual([kimlik("marina", [biten, gider(3, null, 1)]), kimlik("marina", [baslayacak, gider(3, null, 1)]), kimlik("marina", [biten]), kimlik("marina", [baslayacak]), kimlik(null, [{ ...fixed[0], endMonth: "2026-10" }, fixed[1]])], [3, 3, 2, 2, 2]);
});

interface AyAraligi {
  startMonth: string | null;
  endMonth: string | null;
}
interface PlanGideri extends AyAraligi {
  id: number;
  name: string;
  branchId: string | null;
  amount: number;
  /** "Şu aydan itibaren" yeni tutarı */
  zam?: { ay: string; amount: number };
}
const surumleri = (f: PlanGideri) => (f.zam ? [{ fixedExpenseId: f.id, fromMonth: f.zam.ay, period: "aylik" as const, amount: f.zam.amount }] : []);
const aydaki = (f: PlanGideri, ay: string) => (f.zam && f.zam.ay <= ay ? f.zam.amount : f.amount);
const kdvli = (f: PlanGideri, ay: string) => Math.round(aydaki(f, ay) * 120) / 100;
const UFUK_AYLARI = ["2026-10", "2026-11", "2026-12"];
const ayda = (f: AyAraligi, ay: string) => (f.startMonth === null || f.startMonth <= ay) && (f.endMonth === null || f.endMonth >= ay);
/** Kiraların planı: her ayda yalnız o ay süren kalemler (model.ts gibi), iki ay geriden (planInputFromModel) */
function kiraPlani(giderler: readonly PlanGideri[], reminders: readonly ReminderRow[], bugun = TODAY): CashPlan {
  const kalemler = giderler.map((f) => ({ ...f, period: "aylik" as const, section: "kira" as const, vatRate: 0.2, tutarlar: giderTutarlari({ ...f, period: "aylik", section: "kira", vatRate: 0.2 }, surumleri(f)) }));
  const aylar = [-2, -1, 0, 1, 2].map((n) => shiftMonth(bugun.slice(0, 7), n));
  const months = Object.fromEntries(aylar.map((ay) => [ay, { payroll: PAYROLL0, fixed: kalemler.filter((f) => ayda(f, ay)).map((f) => ({ ...f, amount: aydaki(f, ay) })) }]));
  return buildCashPlan(planInput({ today: bugun, months, fixedNames: kalemler, reminders: [...reminders] }));
}
const planToplami = (p: CashPlan) => planLines(p).reduce((a, l) => a + l.amount, 0);
const kiraGideri = (id: number, branchId: string | null, amount: number, aralik: Partial<AyAraligi> = {}): PlanGideri => ({ id, name: "Kira", branchId, amount, startMonth: null, endMonth: null, ...aralik });

test("nakit planı: biten ya da başlayacak gider hatırlatıcının gideri sayılmaz, süren kira iki kez ödenmez", () => {
  const kira = (over: Partial<ReminderRow>) => reminder({ amount: 48_000, dueDate: "2026-11-05", ...over });
  // Tuzla'nınki Ekim'de bitti: hatırlatıcı süren işletme geneli kiranın
  close(planToplami(kiraPlani([kiraGideri(1, null, 40_000), kiraGideri(2, "tuzla", 40_000, { endMonth: "2026-10" })], [kira({ branchId: "tuzla" })])), 48_000 + ((40_000 * 1.2) / 31) * 9, "Ekim'de bitenin kalan dokuz günü yayılır", 1e-3);
  close(planToplami(kiraPlani([kiraGideri(1, null, 40_000), kiraGideri(2, "tuzla", 40_000, { endMonth: "2026-09" })], [kira({ branchId: "tuzla" })])), 48_000, "biten Tuzla", 1e-3);
  // Tersi: şubesiz hatırlatıcı, biten işletme geneli, süren Tuzla
  close(planToplami(kiraPlani([kiraGideri(1, null, 100_000, { endMonth: "2026-09" }), kiraGideri(2, "tuzla", 160_000)], [kira({ amount: 192_000 })])), 192_000, "biten işletme geneli", 1e-3);
  // Haziran'da başlayacak kira
  close(planToplami(kiraPlani([kiraGideri(1, null, 40_000), kiraGideri(2, "tuzla", 60_000, { startMonth: "2027-06" })], [kira({ branchId: "tuzla" })])), 48_000, "başlayacak Tuzla", 1e-3);
  // Ay ortasında devir: Kasım'a kadar işletme geneli, Aralık'tan Tuzla; hatırlatıcı ikisini de karşılar
  const devir = kiraPlani([kiraGideri(1, null, 40_000, { endMonth: "2026-11" }), kiraGideri(2, "tuzla", 50_000, { startMonth: "2026-12" })], [kira({ dueDate: "2026-11-01", note: "Sabit giderlerden" })]);
  close(planToplami(devir), 48_000 + 60_000, "devreden kira yeni giderin tutarıyla sürer", 1e-3);
  assert.deepEqual(devir.reminderDrift, []);
});

test("nakit planı: biten giderin hatırlatıcısı başka hatırlatıcısı olan gidere geçmez; iki kez sayılmaz, bitti uyarısı kalır", () => {
  const not = { note: "Sabit giderlerden" };
  const suren = (branchId: string | null) => reminder({ id: 2, branchId, amount: 192_000, dueDate: "2026-11-05", ...not });
  for (const [bitenSube, surenSube] of [[null, "tuzla"], ["marina", null]] as const)
    for (const dueDate of ["2026-10-25", "2026-11-25"])
      for (const startMonth of [null, "2026-11"]) {
        const giderler = [kiraGideri(1, bitenSube, 40_000, { endMonth: "2026-10" }), kiraGideri(2, surenSube, 160_000, { startMonth })];
        const biten = reminder({ id: 1, branchId: bitenSube, amount: 48_000, dueDate, anchorDate: "2026-03-25", ...not });
        const plan = kiraPlani(giderler, [biten, suren(surenSube)]);
        const ne = `${bitenSube} ${dueDate} ${startMonth}`;
        close(planToplami(plan), 192_000 + 48_000 * (dueDate === "2026-10-25" ? 2 : 1), ne, 1e-3);
        assert.deepEqual(plan.reminderDrift.map((d) => [d.reminderId, d.month, d.ended]), [[1, "2026-11", "2026-10"]], ne);
      }
  // Süren giderin hatırlatıcısı yok ama biten sürerken de vardı: yerine başlamadı, hatırlatıcı ona geçmez
  const ayri = kiraPlani([kiraGideri(1, null, 40_000, { endMonth: "2026-10" }), kiraGideri(2, "tuzla", 160_000)], [reminder({ id: 1, amount: 48_000, dueDate: "2026-10-25", ...not })]);
  close(planToplami(ayri), 48_000 * 2 + 192_000 * (9 / 31 + 1 + 2 / 31), "ayrı ödeme", 1e-3);
  assert.deepEqual(ayri.reminderDrift.map((d) => d.ended), ["2026-10"]);
});

/** Hatırlatıcının plandaki satırları: [gün, asıl vade, tutar] */
const satirlari = (p: CashPlan, id: number) => planLines(p).filter((l) => l.key.startsWith(`reminder:${id}@`)).map((l) => [l.date, l.key.split("@")[1], l.amount]);
const uyarilari = (p: CashPlan) => p.reminderDrift.map((d) => [d.reminderId, d.month, d.ended ?? d.fixedAmount]);

test("nakit planı: günü elle değişen hatırlatıcı önceki dönemlerin giderini karşılamayı sürdürür (değişmeyen iz: kayıt günü ve son Ödendi)", () => {
  const giderler = [kiraGideri(1, null, 310_000, { endMonth: "2026-12" }), kiraGideri(2, null, 400_000, { startMonth: "2027-01" })];
  // 5 Aralık'ta ödendi, sonra günü 5 Ocak'tan 1 Ocak'a alındı: çapa da 1 Ocak oldu. Aralık'ın kalanı yeniden yayılmaz
  const tasinan = (over: Partial<ReminderRow>) => reminder({ id: 1, amount: 480_000, note: "Sabit giderlerden", dueDate: "2027-01-01", anchorDate: "2027-01-01", lastDoneAt: new Date("2026-12-05T09:00:00Z"), ...over });
  for (const createdAt of [new Date("2026-09-10T09:00:00Z"), new Date("2026-12-02T09:00:00Z"), undefined])
    for (const amount of [480_000, null]) close(planToplami(kiraPlani(giderler, [tasinan({ createdAt, amount })], "2026-12-06")), 480_000, `${createdAt?.toISOString()} ${amount}`, 1e-3);
  // Ocak'ın kirası için Aralık'ta, gününden bir aydan uzun önce açılan hatırlatıcı Aralık'ınkini karşılamaz
  const yeni = reminder({ id: 1, amount: 480_000, note: "Sabit giderlerden", dueDate: "2027-01-10", anchorDate: "2027-01-10", createdAt: new Date("2026-12-06T09:00:00Z") });
  close(planToplami(kiraPlani(giderler, [yeni], "2026-12-06")), 480_000 + 372_000 * (25 / 31), "Ocak için açılan", 1e-3);
  // Mart'ta açılmış, Ekim'de günü 5'ten 1'e alınmış ve Kasım'ı ödenmiş, tutarı elle yazılmış hatırlatıcı Ekim'de biten kiranındır:
  // süren öbür kira gizlenmez
  const iki = [kiraGideri(1, null, 40_000, { endMonth: "2026-10" }), kiraGideri(2, "tuzla", 160_000)];
  const eski = reminder({ id: 1, amount: 50_000, dueDate: "2026-12-01", anchorDate: "2026-11-01", createdAt: new Date("2026-03-02T09:00:00Z"), lastDoneAt: new Date("2026-11-01T09:00:00Z") });
  const plan = kiraPlani(iki, [eski], "2026-11-06");
  close(planToplami(plan), 50_000 + 192_000 * (24 / 30 + 17 / 31), "biten kiranın hatırlatıcısı", 1e-3);
  assert.deepEqual(uyarilari(plan), [[1, "2026-12", "2026-10"]]);
});

test("nakit planı: yeni kiraya, bitişi onun başlangıcına en yakın olanın hatırlatıcısı geçer; kimlik sırası değiştirmez", () => {
  const giderler = [kiraGideri(1, null, 100_000, { endMonth: "2026-11" }), kiraGideri(2, null, 200_000, { endMonth: "2026-12" }), kiraGideri(3, null, 240_000, { startMonth: "2027-01" })];
  for (const [a, b] of [[1, 2], [2, 1]] as const) {
    const r = (id: number, amount: number) => reminder({ id, amount, note: "Sabit giderlerden", dueDate: "2026-12-10", anchorDate: "2026-03-10" });
    const plan = kiraPlani(giderler, [r(a, 120_000), r(b, 240_000)], "2026-12-06");
    close(planToplami(plan), 1.2 * 640_000, `kimlikler ${a} ${b}`, 1e-3);
    assert.deepEqual(uyarilari(plan), [[a, "2026-12", "2026-11"]]);
    assert.deepEqual(satirlari(plan, b), [["2026-12-10", "2026-12-10", 240_000], ["2027-01-10", "2027-01-10", 288_000]]);
  }
});

test("nakit planı: hatırlatıcının geçtiği kiradan önceki kirası başka hatırlatıcıya kalmaz", () => {
  // Eylül'de başlayan iki kiradan ilki 2. hatırlatıcınındı, Aralık'ta Tuzla'nınkine geçti; biten Tuzla'nın hatırlatıcısı öbürünün
  const giderler = [
    kiraGideri(1, null, 125_010, { startMonth: "2026-09", endMonth: "2026-10" }),
    kiraGideri(2, null, 83_010, { startMonth: "2026-09" }),
    kiraGideri(3, "tuzla", 103_010, { endMonth: "2026-09" }),
    kiraGideri(4, "tuzla", 66_010, { startMonth: "2026-12" }),
  ];
  const rems = [
    reminder({ id: 1, branchId: "tuzla", amount: 123_612, dueDate: "2026-11-25", anchorDate: "2026-06-25" }),
    reminder({ id: 2, amount: 79_212, note: "Sabit giderlerden", dueDate: "2026-12-05", anchorDate: "2026-10-05" }),
  ];
  const giderOf = hatirlaticiGiderleri(rems, giderler.map((f) => ({ ...f, tutarlar: giderTutarlari({ ...f, period: "aylik", section: "kira", vatRate: 0.2 }, []) })));
  assert.deepEqual(["2026-11", "2026-12"].map((ay) => rems.map((r) => giderOf(r, ay)?.id)), [[2, 1], [2, 4]]);
});

test("nakit planı: iki şubede aynı ad ve kira yenilemesi birlikte gelince hatırlatıcı kendi kirasının geçmişinde kalır", () => {
  const izler = { note: "Sabit giderlerden" };
  // Yenilenen işletme geneli ve Tuzla kiraları: ikisinin hatırlatıcısı da kendi kirasını öder
  const q = [
    kiraGideri(1, null, 200_000, { endMonth: "2026-11" }),
    kiraGideri(2, null, 210_000, { startMonth: "2026-12" }),
    kiraGideri(3, "tuzla", 80_000, { endMonth: "2026-07" }),
    kiraGideri(4, "tuzla", 93_000, { startMonth: "2026-08", endMonth: "2026-12" }),
  ];
  const qRem = (amount: number | null) => [reminder({ id: 1, amount: 252_000, ...izler, dueDate: "2026-12-18", anchorDate: "2026-09-18" }), reminder({ id: 2, branchId: "tuzla", amount, dueDate: "2026-12-20", anchorDate: "2026-06-20" })];
  close(planToplami(kiraPlani(q, qRem(null), "2026-12-16")), 1.2 * 513_000, "Q tutarsız", 1e-3);
  const elle = kiraPlani(q, qRem(108_000), "2026-12-16");
  close(planToplami(elle), 1.2 * 600_000, "Q elle", 1e-3);
  assert.deepEqual(uyarilari(elle), [[2, "2026-12", 111_600], [2, "2027-01", "2026-12"]]);
  // Tuzla'nın hatırlatıcısız kirası, yenilenen işletme geneli kiranın hatırlatıcısına geçmez
  const v = [kiraGideri(1, null, 100_000, { endMonth: "2026-09" }), kiraGideri(2, null, 155_000, { startMonth: "2026-10" }), kiraGideri(3, "tuzla", 31_000, { endMonth: "2026-10" })];
  close(planToplami(kiraPlani(v, [reminder({ id: 1, amount: 186_000, ...izler, dueDate: "2026-11-08", anchorDate: "2026-06-08" })], "2026-10-14")), 1.2 * 172_000, "V", 1e-3);
  // Yeni kiranın ilk ayı
  const u = [
    kiraGideri(1, null, 200_000, { startMonth: "2026-08", endMonth: "2026-12" }),
    kiraGideri(2, null, 210_000, { startMonth: "2027-01" }),
    kiraGideri(3, "tuzla", 80_000, { endMonth: "2026-08" }),
    kiraGideri(4, "tuzla", 93_000, { startMonth: "2026-10" }),
  ];
  const uRem = [reminder({ id: 1, amount: 252_000, ...izler, dueDate: "2027-02-05", anchorDate: "2026-08-05" }), reminder({ id: 2, branchId: "tuzla", amount: null, dueDate: "2027-02-07", anchorDate: "2026-06-07" })];
  close(planToplami(kiraPlani(u, uRem, "2027-01-08")), 1.2 * 303_000, "U", 1e-3);
});

test("nakit planı: gider başlamadan önceki ay açılmış hatırlatıcının günü değişince de biten kira yeniden yayılmaz", () => {
  const giderler = [kiraGideri(1, null, 310_000, { startMonth: "2026-06", endMonth: "2026-12" }), kiraGideri(2, null, 400_000, { startMonth: "2027-01" })];
  for (const kayit of ["2026-05-20", "2026-06-02"])
    for (const gun of ["2027-01-25", "2027-01-15"])
      close(
        planToplami(kiraPlani(giderler, [reminder({ id: 1, amount: 480_000, note: "Sabit giderlerden", dueDate: gun, anchorDate: gun, createdAt: new Date(`${kayit}T09:00:00Z`), lastDoneAt: new Date("2026-12-05T09:00:00Z") })], "2026-12-20")),
        480_000,
        `${kayit} ${gun}`,
        1e-3,
      );
});

test("nakit planı: ay içinde devreden kirada yeni kira o ay başka hatırlatıcıya geçmez, sonraki ay devredenin olur", () => {
  const izler = { note: "Sabit giderlerden" };
  const baskaSube = [kiraGideri(1, null, 100_000, { endMonth: "2027-01" }), kiraGideri(2, null, 150_000, { startMonth: "2027-01" }), kiraGideri(3, "tuzla", 60_000, { endMonth: "2026-11" })];
  const ayniSube = [kiraGideri(1, null, 100_000, { endMonth: "2026-11" }), kiraGideri(2, null, 200_000, { endMonth: "2027-01" }), kiraGideri(3, null, 240_000, { startMonth: "2027-01" })];
  for (const [a, b] of [[1, 2], [2, 1]] as const) {
    const bir = kiraPlani(baskaSube, [reminder({ id: a, amount: 120_000, ...izler, dueDate: "2027-01-10", anchorDate: "2026-06-10" }), reminder({ id: b, branchId: "tuzla", amount: 72_000, ...izler, dueDate: "2027-01-12", anchorDate: "2026-06-12" })], "2026-12-20");
    close(planToplami(bir), 1.2 * (160_000 + 150_000 * (30 / 31)), `başka şube ${a}`, 1e-3);
    assert.deepEqual(uyarilari(bir), [[b, "2027-01", "2026-11"]]);
    const iki = kiraPlani(ayniSube, [reminder({ id: a, amount: 120_000, ...izler, dueDate: "2027-01-12", anchorDate: "2026-06-12" }), reminder({ id: b, amount: 240_000, ...izler, dueDate: "2027-01-12", anchorDate: "2026-06-12" })], "2027-01-06");
    close(planToplami(iki), 1.2 * (640_000 + 240_000 * (25 / 31)), `aynı şube ${a}`, 1e-3);
    assert.deepEqual(uyarilari(iki), [[a, "2027-01", "2026-11"]]);
  }
});

test("nakit planı: ara veren kiranın hatırlatıcısı işletme geneline geçip kalmaz, kendi şubesinin yeni kirasına döner", () => {
  const giderler = [kiraGideri(1, "tuzla", 50_000, { endMonth: "2026-07" }), kiraGideri(2, "tuzla", 70_000, { startMonth: "2026-09" }), kiraGideri(3, null, 20_000, { startMonth: "2026-08", endMonth: "2026-11" })];
  const r = reminder({ id: 1, branchId: "tuzla", amount: 72_000, dueDate: "2027-03-01", anchorDate: "2026-03-01" });
  close(planToplami(kiraPlani(giderler, [r], "2027-02-22")), 144_000, "iki ödeme", 1e-3);
});

test("nakit planı: tutarsız hatırlatıcının ertelenen ödemesi asıl ayının kirasıyla sayılır", () => {
  const giderler = [kiraGideri(1, null, 50_000, { endMonth: "2027-02" }), kiraGideri(2, null, 90_000, { startMonth: "2027-03" })];
  const rems = [
    reminder({ id: 1, amount: null, dueDate: "2027-03-26", anchorDate: "2026-06-26" }),
    reminder({ id: 2, amount: null, repeat: "none", dueDate: "2027-03-05", anchorDate: "2027-03-05", note: "Ertelendi · asıl tarih 26.02.2027" }),
  ];
  const plan = kiraPlani(giderler, rems, "2027-02-26");
  assert.deepEqual([satirlari(plan, 2)[0][2], satirlari(plan, 1)[0][2]], [60_000, 108_000]);
  close(planToplami(plan), 1.2 * 140_000, "iki dönem", 1e-3);
});

test("nakit planı: ara vermiş kirada geciken dönem ödeme ayında başlayan kiranın tutarını almaz; tutarlı ve tutarsız hatırlatıcı aynı", () => {
  const giderler = [kiraGideri(1, null, 100_000, { endMonth: "2026-09" }), kiraGideri(2, null, 120_000, { startMonth: "2026-11" })];
  const r = (amount: number | null) => reminder({ id: 1, amount, note: "Sabit giderlerden", dueDate: "2026-10-24", anchorDate: "2026-03-24" });
  const tutarsiz = kiraPlani(giderler, [r(null)], "2026-11-03");
  assert.deepEqual(satirlari(tutarsiz, 1), [["2026-11-24", "2026-11-24", 144_000]]);
  close(planToplami(tutarsiz), 144_000, "tutarsız", 1e-3);
  assert.deepEqual(tutarsiz.unknownAmounts.map((u) => [u.reminderId, u.date]), [[1, "2026-11-03"]]);
  // Tutarlı: Ekim'in yazılı tutarı sayılır ve "bitti" denir; Kasım "Ödendi"nin yazacağı yeni kiranın tutarı
  const tutarli = kiraPlani(giderler, [r(120_000)], "2026-11-03");
  assert.deepEqual(satirlari(tutarli, 1), [["2026-11-03", "2026-10-24", 120_000], ["2026-11-24", "2026-11-24", 144_000]]);
  assert.deepEqual(uyarilari(tutarli), [[1, "2026-10", "2026-09"]]);
  // İki aydan uzun geciken dönem kendi giderinin tutarıyla
  const uzun = kiraPlani(giderler, [{ ...r(null), dueDate: "2026-08-24" }], "2026-11-03");
  assert.deepEqual(satirlari(uzun, 1), [["2026-11-03", "2026-08-24", 120_000], ["2026-11-24", "2026-11-24", 144_000]]);
});

test("nakit planı: tutarı süren kiranın KDV'siz tutarı olan eski hatırlatıcı o kiranındır; hiçbiriyle tutmayan biten kirada kalır", () => {
  const giderler = [kiraGideri(1, null, 130_000, { endMonth: "2026-09" }), kiraGideri(2, null, 160_000)];
  const r = (amount: number) => reminder({ id: 1, amount, dueDate: "2026-11-01", anchorDate: "2026-03-01" });
  const eski = kiraPlani(giderler, [r(160_000)]);
  close(planToplami(eski), 320_000, "KDV'siz yazılmış", 1e-3);
  assert.deepEqual(uyarilari(eski), [[1, "2026-11", 192_000]]);
  // KDV dahil tutan gider varsa o: biten 130.000 + KDV = 156.000
  const bitenin = kiraPlani([giderler[0], { ...giderler[1], amount: 156_000 }], [r(156_000)]);
  assert.deepEqual(uyarilari(bitenin), [[1, "2026-11", "2026-09"]]);
  const hicbiri = kiraPlani(giderler, [r(150_000)]);
  close(planToplami(hicbiri), 300_000 + 192_000 * (9 / 31 + 1 + 2 / 31), "hiçbiriyle tutmayan", 1e-3);
  assert.deepEqual(uyarilari(hicbiri), [[1, "2026-11", "2026-09"]]);
});

test("nakit planı: tutar farkı giderin bittiğini gizlemez, ikisi de söylenir", () => {
  const giderler = [kiraGideri(1, null, 160_000, { endMonth: "2026-11" })];
  const r = reminder({ id: 1, amount: 150_000, dueDate: "2026-11-01", anchorDate: "2026-03-01" });
  const beklenen = [[1, "2026-11", 192_000], [1, "2026-12", "2026-11"]];
  assert.deepEqual(uyarilari(kiraPlani(giderler, [r])), beklenen);
  const kalemler = giderler.map((f) => ({ ...f, period: "aylik" as const, section: "kira" as const, vatRate: 0.2 }));
  assert.deepEqual(fixedReminderDrifts([r], kalemler, [], TODAY).map((d) => [d.reminderId, d.month, d.ended ?? d.fixedAmount]), beklenen);
});

test("nakit planı: aynı giderin iki hatırlatıcısından yalnız biri gideri karşılar; tutarsız ikincisi tutarı yeniden saymaz", () => {
  const kira = [kiraGideri(1, "tuzla", 160_000)];
  const r = (id: number, over: Partial<ReminderRow>) => reminder({ id, branchId: "tuzla", dueDate: "2026-11-05", ...over });
  close(planToplami(kiraPlani(kira, [r(1, { amount: null }), r(2, { amount: null, dueDate: "2026-11-20" })])), 192_000, "iki tutarsız", 1e-3);
  close(planToplami(kiraPlani(kira, [r(1, { amount: 96_000 }), r(2, { amount: 96_000, dueDate: "2026-11-20" })])), 192_000, "iki yarım", 1e-3);
});

test("nakit planı: şubesi dolu hatırlatıcı başka şubenin gideriyle eşleşmez; iki kira da sayılır, uyarı çıkmaz", () => {
  const fixed = [kiraGideri(1, "tuzla", 160_000)];
  const r = reminder({ branchId: "marina", amount: 90_000, dueDate: "2026-11-05" });
  const plan = kiraPlani(fixed, [r]);
  // 23 Ekim – 2 Aralık: Ekim'in 9 günü, Kasım, Aralık'ın 2 günü
  close(planToplami(plan), 90_000 + 192_000 * (9 / 31 + 1 + 2 / 31), "Marina'nın hatırlatıcısı ve Tuzla'nın kirası", 1e-3);
  assert.deepEqual(plan.reminderDrift, []);
  assert.deepEqual(fixedReminderDrifts([r], fixed.map((f) => ({ ...f, period: "aylik" as const, section: "kira" as const, vatRate: 0.2 })), [], TODAY), []);
});

/**
 * Rastgele kiralar ve hatırlatıcıları, açıldıkları günden yaşatılarak: her hatırlatıcı bir giderden açılır (bir gider en çok bir
 * hatırlatıcı), ay ay ödenir, gideri bitince kuralla yerine başlayana geçer ya da biten giderde kalır. Arada günü elle değişmiş,
 * dönemi gecikmiş, tutarsız ya da KDV'siz yazılmış olabilir. `beklenen`: ufkun toplamı, `bitenler`: biten gideriyle ödenenler
 */
function kiraSenaryosu(rnd: () => number, ikiSube: boolean) {
  const sec = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  const aylar = Array.from({ length: 10 }, (_, i) => `2026-${String(i + 3).padStart(2, "0")}`);
  const subeler = ikiSube ? [null, "tuzla", "marina"] : [null, "tuzla"];
  // Tutarlar birbirinden farklı, birinin KDV'lisi öbürünün KDV'sizine de eşit değil (+ 10): hatırlatıcının tutarı hangi giderden yazıldığını söyler
  const tutarlar = Array.from({ length: 16 }, (_, i) => 1_000 * (i * 12 + 1 + Math.floor(rnd() * 12)) + 10).sort(() => rnd() - 0.5);
  const giderler: PlanGideri[] = [];
  const zam = () => (rnd() < 0.3 ? { zam: { ay: sec(["2026-10", "2026-11", "2026-12"]), amount: tutarlar.pop()! } } : {});
  for (let i = 0, n = 1 + Math.floor(rnd() * 4); i < n; i++) {
    // Yenilenen kira: öncekinin bittiği ay, ertesi ay ya da bir ay ara verip başlar
    const biten = giderler.filter((f) => f.endMonth !== null && f.endMonth < "2026-12");
    if (biten.length && rnd() < 0.5) {
      const f = sec(biten);
      const startMonth = shiftMonth(f.endMonth!, sec([0, 0, 1, 2]));
      giderler.push(kiraGideri(i + 1, f.branchId, tutarlar.pop()!, { startMonth, endMonth: rnd() < 0.4 ? shiftMonth(startMonth, sec([0, 1, 2, 3])) : null, ...zam() }));
      continue;
    }
    const [a, b] = [rnd() < 0.4 ? sec(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-06"]) : null, rnd() < 0.5 ? sec(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]) : null];
    const ters = a !== null && b !== null && b < a;
    giderler.push(kiraGideri(i + 1, sec(subeler), tutarlar.pop()!, { startMonth: ters ? b : a, endMonth: ters ? a : b, ...zam() }));
  }
  const ayni = (x: string | null, y: string | null) => x === y || x === null || y === null;
  const rems: { r: ReminderRow; gider: PlanGideri; acilis: string; izler: boolean }[] = [];
  let belirsiz = false;
  for (const f of giderler) {
    // Biri biterken öbürü başlayan ayda açılan hatırlatıcının hangisinden açıldığı kaydından bilinmez: üretilmez
    const acilislar = aylar.filter((m) => ayda(f, m) && !giderler.some((g) => g !== f && ((f.endMonth === m && g.startMonth === m) || (f.startMonth === m && g.endMonth === m))));
    if (rnd() < 0.35 || !acilislar.length) continue;
    const acilis = sec(acilislar);
    const gun = sec(["05", "25"]);
    // Eylül ve Ekim'in 5'i gecikmiştir
    const dueAy = sec(["2026-09", "2026-10", "2026-11", "2026-12"].filter((m) => m >= acilis));
    // Şubesi elle değişmiş hatırlatıcı: o şubenin kendi gideri sürmüyorsa; tutarı elle yazılmış: şubesinin tek gideriyse
    const baska = subeler.filter((b) => b !== f.branchId && ayni(b, f.branchId) && !giderler.some((g) => g.branchId === b && (g.endMonth ?? "9") >= acilis));
    const branchId = rnd() < 0.2 && baska.length ? sec(baska) : f.branchId;
    // (devir ayı dışında üst üste binen gideri yoksa)
    const tek = branchId === f.branchId && !giderler.some((g) => g !== f && g.branchId === f.branchId && !((g.startMonth ?? "") >= (f.endMonth ?? "9") || (f.startMonth ?? "") >= (g.endMonth ?? "9")));
    const tutar = rnd() < 0.15 && tek ? "elle" : rnd() < 0.2 && tek ? "yok" : rnd() < 0.15 ? "kdvsiz" : "gider";
    const note = tutar !== "kdvsiz" && rnd() < 0.6 ? "Sabit giderlerden" : null;
    const amount = { elle: kdvli(f, acilis) + 300, yok: null, kdvsiz: aydaki(f, acilis), gider: kdvli(f, acilis) }[tutar];
    // Açıldığı ay ödenmeye başlandıktan sonra günü elle değişmiş (çapa da taşınır); üstüne bir kez daha ödenmiş olabilir
    const [yeniGun, oncekiAy] = [sec(["01", "12", "28"]), shiftMonth(dueAy, -1)];
    const degisti = dueAy > acilis && rnd() < 0.25;
    const sonraOdendi = degisti && oncekiAy > acilis && rnd() < 0.4;
    // Üstüne ödenince değişikliğin izi kalmaz: yeni günü açıldığından bir ay sonraysa ya da o ay kira başlıyorsa, o ay için
    // önceden açılmış hatırlatıcıdan ayrılmaz
    belirsiz ||= sonraOdendi && (oncekiAy <= shiftMonth(acilis, 1) || giderler.some((g) => g.startMonth === oncekiAy && ayni(g.branchId, branchId)));
    // İlk ödemesinden en çok bir ay önce açılmış; günü değişince ilk ödediği ay açıldığı günden kestirilir (ayın ilk yarısında
    // o ay). Kestirim tutmuyor ve o ay kira değişiyorsa kaydından bilinmez
    const [once, sonra] = [shiftMonth(acilis, -1), shiftMonth(acilis, 1)];
    const kayit = sec(gun === "05" ? [`${once}-08`, `${once}-20`, `${acilis}-02`] : [`${once}-28`, `${acilis}-09`, `${acilis}-20`]);
    belirsiz ||= degisti && ((kayit === `${once}-08` && (f.startMonth ?? "") >= once && giderler.some((g) => g !== f && ayda(g, once) && ayni(g.branchId, branchId))) || (kayit === `${acilis}-20` && (f.endMonth ?? "9") <= sonra));
    rems.push({
      r: reminder({
        id: 0, branchId, amount, note,
        dueDate: `${dueAy}-${degisti ? yeniGun : gun}`,
        anchorDate: degisti ? `${sonraOdendi ? oncekiAy : dueAy}-${yeniGun}` : `${acilis}-${gun}`,
        createdAt: !degisti && rnd() < 0.3 ? undefined : new Date(`${kayit}T09:00:00Z`),
        lastDoneAt: dueAy > acilis ? new Date(`${oncekiAy}-${sonraOdendi ? yeniGun : gun}T09:00:00Z`) : null,
      }),
      gider: f,
      acilis,
      izler: note !== null && tutar === "gider",
    });
  }
  rems.sort(() => rnd() - 0.5).forEach((x, i) => (x.r.id = i + 1));
  const acildigi = new Set(rems.map((x) => x.gider.id));
  const ayUzakligi = (a: string, b: string) => Number(b.slice(0, 4)) * 12 + Number(b.slice(5)) - Number(a.slice(0, 4)) * 12 - Number(a.slice(5));
  // Ay ay: hatırlatıcının o ayki gideri. Yerine geçilen giderden önce, hatırlatıcı açılırken süren iki gider varsa önceki
  // aylarda hangisinin olduğu kaydından bilinmez (`belirsiz`)
  const sahibi = new Map<string, PlanGideri>();
  const simdi = new Map(rems.map((x) => [x.r.id, x.gider]));
  /** Kendi şubesindeki son gideri; başka şubeninkine geçtiği ay */
  const kendisi = new Map(rems.filter((x) => x.gider.branchId === x.r.branchId).map((x) => [x.r.id, x.gider]));
  const gectigi = new Map<number, string>();
  for (const ay of aylar) {
    const gecen = new Set<number>();
    const ayrilan = new Set<PlanGideri>();
    for (const kendi of [true, false]) {
      // Yeni gidere, bitişi onun başlangıcına en yakın olanın hatırlatıcısı geçer. Devir ayında iki kira da sürer: o ay eskisi
      // hatırlatıcının, yenisi kimsenin değildir
      const yarisan = rems.flatMap(({ r, acilis, izler }) => {
        const f = simdi.get(r.id)!;
        if (ay < acilis || gecen.has(r.id)) return [];
        // Başka şubenin giderine geçmiş olan, tutarı o gideri izlemiyorsa kendi şubesinin yeni kirasına döner
        const ayrildi = f.branchId !== r.branchId && kendisi.has(r.id) && !(izler && gectigi.get(r.id)! <= r.dueDate.slice(0, 7));
        const biten = kendi && ayrildi ? kendisi.get(r.id)! : f;
        return giderler
          .filter((g) => (biten !== f || !ayda(f, ay) ? ayda(g, ay) : f.endMonth === ay && g.startMonth === ay))
          .filter((g) => g !== biten && ayni(g.branchId, r.branchId!) && (g.branchId === r.branchId) === kendi && biten.endMonth !== null && g.startMonth !== null && g.startMonth >= biten.endMonth && !acildigi.has(g.id))
          .map((g) => ({ r, f, g, acilis, devir: biten === f && ayda(f, ay), uzak: ayUzakligi(biten.endMonth!, g.startMonth!) }));
      });
      for (const { r, f, g, acilis, devir } of yarisan.sort((a, b) => a.uzak - b.uzak || a.r.id - b.r.id || a.g.id - b.g.id)) {
        if (gecen.has(r.id) || ayrilan.has(g) || [...simdi.values()].includes(g)) continue;
        gecen.add(r.id);
        ayrilan.add(g);
        if (devir) continue;
        belirsiz ||= giderler.some((x) => x !== f && ayda(x, acilis) && ayni(x.branchId, r.branchId!) && x.endMonth !== null && x.endMonth <= g.startMonth!);
        // Geçtiği kira da o ay bitip yerine yenisi başlıyorsa (iki ayda iki devir) ödendikten sonraki hâli ayrılmaz
        belirsiz ||= g.endMonth === ay && giderler.some((x) => x !== g && x.startMonth === ay && ayni(x.branchId, r.branchId!));
        simdi.set(r.id, g);
        if (kendi) kendisi.set(r.id, g);
        else gectigi.set(r.id, ay);
      }
    }
    for (const { r, gider, acilis, izler } of rems) {
      const onceki = sahibi.get(`${r.id}@${shiftMonth(ay, -1)}`);
      if (ay >= acilis || ayda(gider, ay)) sahibi.set(`${r.id}@${ay}`, ay < acilis ? gider : simdi.get(r.id)!);
      // "Ödendi" izleyen hatırlatıcıya sıradaki ayın tutarını yazar; biten giderde son tutar kalır
      if (izler && ay > acilis && ay <= r.dueDate.slice(0, 7) && ayda(simdi.get(r.id)!, ay) && r.amount === kdvli(onceki!, shiftMonth(ay, -1))) r.amount = kdvli(simdi.get(r.id)!, ay);
    }
  }
  let beklenen = 0;
  for (let g = addDays(TODAY, 1); g <= addDays(TODAY, 41); g = addDays(g, 1)) {
    const ay = g.slice(0, 7);
    const [y, m] = ay.split("-").map(Number);
    for (const f of giderler) if (ayda(f, ay) && !rems.some((x) => sahibi.get(`${x.r.id}@${ay}`) === f)) beklenen += kdvli(f, ay) / new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  const bitenler: number[] = [];
  for (const { r, izler } of rems) {
    const vade = r.dueDate.slice(0, 7);
    const izliyor = izler && r.amount === kdvli(sahibi.get(`${r.id}@${vade}`)!, vade);
    for (const o of reminderOccurrences(r, TODAY, addDays(TODAY, 41))) {
      const ay = o.due.slice(0, 7);
      const f = sahibi.get(`${r.id}@${ay}`)!;
      // Gideri o ay sürmeyen dönem: yazılı tutarla sayılır ve "bitti" denir; tutarı da yoksa bilinmeyendir
      if (!ayda(f, ay) && r.amount !== null && !bitenler.includes(r.id)) bitenler.push(r.id);
      beklenen += r.amount === null ? (ayda(f, ay) ? kdvli(f, ay) : 0) : izliyor && ayda(f, ay) ? kdvli(f, ay) : r.amount;
    }
  }
  return { giderler, rems: rems.map((x) => x.r), sahibi, beklenen, belirsiz, bitenler };
}

test("nakit planı, rastgele: her gider ayda en çok bir hatırlatıcının, hiçbir gider iki kez sayılmaz (biten, başlayan, zamlı, ara vermiş, şubesiz; izleyen, tutarsız, KDV'siz, gecikmiş, günü değişmiş)", () => {
  // Mulberry32: tohumlu, her koşuda aynı senaryolar
  let t = 20_261_022;
  const rnd = () => {
    t = (t + 0x6d2b79f5) | 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  let atlanan = 0;
  for (let n = 0; n < 4_000; n++) {
    const { giderler, rems, sahibi, beklenen, belirsiz, bitenler } = kiraSenaryosu(rnd, n % 2 === 1);
    if (belirsiz && ++atlanan) continue;
    const senaryo = JSON.stringify({ n, giderler, rems: rems.map((r) => [r.id, r.branchId, r.amount, r.anchorDate, r.dueDate, r.note, r.createdAt, r.lastDoneAt]) });
    const plan = kiraPlani(giderler, rems);
    close(planToplami(plan), beklenen, senaryo, 0.5);
    // Biten gider, tutar farkı da olsa söylenir
    assert.deepEqual(plan.reminderDrift.filter((d) => d.ended).map((d) => d.reminderId).sort(), bitenler.sort(), senaryo);
    // Ödemeler'in uyarısı planınkiyle aynı gideri görür (aynı ufukta)
    const kalemler = giderler.map((f) => ({ ...f, period: "aylik" as const, section: "kira" as const, vatRate: 0.2 }));
    assert.deepEqual(fixedReminderDrifts(rems, kalemler, giderler.flatMap(surumleri), TODAY, 41), plan.reminderDrift, senaryo);
    const giderOf = hatirlaticiGiderleri(rems, kalemler.map((f) => ({ ...f, tutarlar: giderTutarlari(f, surumleri(f)) })));
    for (const ay of UFUK_AYLARI) {
      const surenler = rems.map((r) => giderOf(r, ay)).filter((f) => f && ayda(f, ay));
      assert.equal(new Set(surenler).size, surenler.length, `${ay} ${senaryo}`);
      // O ay süren gider, hatırlatıcının gerçekten ödediği gider
      const suren = (f: { id: number; startMonth: string | null; endMonth: string | null } | undefined) => (f && ayda(f, ay) ? f.id : null);
      for (const r of rems) if (sahibi.has(`${r.id}@${ay}`)) assert.equal(suren(giderOf(r, ay)), suren(sahibi.get(`${r.id}@${ay}`)), `${ay} ${r.id} ${senaryo}`);
    }
  }
  assert.ok(atlanan < 300, String(atlanan));
});

test("E-46: sabit gider değişince otomatik tutarlı hatırlatıcı yeni sürümü izler; elle yazılmışa dokunulmaz", () => {
  const kira = { amount: 160_000, period: "aylik" as const, section: "kira" as const, vatRate: null };
  const r = { amount: 192_000, dueDate: "2026-11-01", repeat: "monthly" as const };
  // Kasım'dan zam: yeni tutar
  assert.deepEqual(fixedReminderFollow(r, kira, [], kira, [{ fromMonth: "2026-11", period: "aylik", amount: 200_000 }]), { kind: "update", amount: 240_000 });
  // Ocak'tan zam: Kasım'ın tutarı kalır, hatırlatıcı gideri izler (Ocak'tan 240.000; nakit planı da öyle öder)
  assert.deepEqual(fixedReminderFollow(r, kira, [], kira, [{ fromMonth: "2027-01", period: "aylik", amount: 200_000 }]), {
    kind: "same",
    later: { month: "2027-01", amount: 240_000 },
  });
  // Kasım'dan zam ve Ocak'tan bir zam daha: Kasım'ın yeni tutarı, Ocak'ınki söylenir
  assert.deepEqual(
    fixedReminderFollow(r, kira, [], kira, [
      { fromMonth: "2026-11", period: "aylik", amount: 170_000 },
      { fromMonth: "2027-01", period: "aylik", amount: 200_000 },
    ]),
    { kind: "update", amount: 204_000, later: { month: "2027-01", amount: 240_000 } },
  );
  // KDV oranı değişti (bütün aylar): yeni brüt
  assert.deepEqual(fixedReminderFollow(r, kira, [], { ...kira, vatRate: 0.1 }, []), { kind: "update", amount: 176_000 });
  // Değişiklik yok
  assert.deepEqual(fixedReminderFollow(r, kira, [], kira, []), { kind: "same" });
  // Elle yazılmış tutar: dokunulmaz; yeni tutar farklıysa uyarılır
  assert.deepEqual(fixedReminderFollow({ ...r, amount: 193_500 }, kira, [], kira, [{ fromMonth: "2026-11", period: "aylik", amount: 200_000 }]), { kind: "manual", expected: 240_000 });
  assert.deepEqual(fixedReminderFollow({ ...r, amount: 193_500 }, kira, [], kira, []), { kind: "manual", expected: 192_000 });
  assert.deepEqual(fixedReminderFollow({ ...r, amount: 192_000.4 }, kira, [], kira, []), { kind: "same" });
  // Tutarsız hatırlatıcı zaten Giderler'i izler; dönemi değişen kalem (aylık → yıllık) boşalır
  assert.deepEqual(fixedReminderFollow({ ...r, amount: null }, kira, [], kira, [{ fromMonth: "2026-11", period: "aylik", amount: 1 }]), { kind: "same" });
  assert.deepEqual(fixedReminderFollow(r, kira, [], { ...kira, period: "yillik", amount: 1_920_000 }, []), { kind: "update", amount: null });
});

test("E-13 nakit planı: bu ay girilmiş harcamanın hatırlatıcısı aynı ay ikinci kez ödenmez", () => {
  const model = createModel(converted());
  const inp = planInputFromModel(model, TODAY);
  // Ekim'in 50.000'i girildi (ödendi); Ekim 30'daki tutarsız hatırlatıcı Ekim için 0, Kasım 30'da 50.000
  const rem = reminder({ title: "Influencer", kind: "odeme", amount: null, dueDate: "2026-10-30" });
  const plan = buildCashPlan(planInput({ months: inp.months, reminders: [rem] }));
  const lines = planLines(plan).filter((l) => l.key.startsWith(`reminder:${rem.id}@`));
  assert.deepEqual(lines.map((l) => [l.date, l.amount]), [["2026-11-30", 50_000]]);
  assert.deepEqual(plan.unknownAmounts, [], "Ekim ödendi: tutarı girilmemiş ödeme de değil");
  // Harcaması hiç olmayan ayda (kategori yok) tutarı girilmemiş ödemedir
  const none = buildCashPlan(planInput({ reminders: [reminder({ title: "Influencer", kind: "odeme", amount: null, dueDate: "2026-11-30" })] }));
  assert.equal(none.unknownAmounts.length, 1);
});

test("E-13 nakit planı: çevirmenin tahmini kaydı ödenmiş sayılmaz; bu ayın kalan günlerine ve tutarsız hatırlatıcıya girer", () => {
  // 1 Ekim'den çevrildi, tahmini 50.000 yazıldı; Influencer'ın gerçek ödemesi henüz girilmedi
  const model = createModel(converted([{ ...entry(1, 1, "2026-10-01", 50_000), description: FIXED_ESTIMATE_DESCRIPTION }]));
  const inp = planInputFromModel(model, TODAY);
  assert.deepEqual(inp.months["2026-10"].expenses, [{ id: 1, name: "Influencer", amount: 50_000, paid: 0, from: "2026-10" }]);
  // Başabaş ve tahmin tahmini tutarı saymaya devam eder
  close(model.monthlyExpensePlan("2026-10")[0].amount, 50_000, "başabaşın tutarı");
  const plan = buildCashPlan(planInput({ months: inp.months }));
  const oct = plan.weeks[0].lines.find((l) => l.key === "expense")!;
  // 23–28 Ekim: Ekim'in kalan 9 gününe yayılan 50.000'in 6 günü
  close(oct.amount, (50_000 / 9) * 6, "ilk hafta");
  // Ekim 30'daki tutarsız hatırlatıcı Ekim'de de tahmini tutarı taşır
  const rem = reminder({ title: "Influencer", kind: "odeme", amount: null, dueDate: "2026-10-30" });
  const withRem = buildCashPlan(planInput({ months: inp.months, reminders: [rem] }));
  assert.deepEqual(
    planLines(withRem)
      .filter((l) => l.key.startsWith(`reminder:${rem.id}@`))
      .map((l) => [l.date, l.amount]),
    [
      ["2026-10-30", 50_000],
      ["2026-11-30", 50_000],
    ],
  );
  // Gerçek kayıt (açıklaması değişmiş) ödenmiş sayılır
  const real = planInputFromModel(createModel(converted([{ ...entry(1, 1, "2026-10-01", 60_000), description: null }])), TODAY);
  assert.equal(real.months["2026-10"].expenses![0].paid, 60_000);
});

test("E-13 nakit planı: bağlı fatura kategorisi faturası gelmemiş aylarda tutarıyla (KDV dahil) yayılır; ayın faturası karşılanmış", () => {
  const inv = (id: number, date: string, amount: number, payable: number): Invoice => ({
    id,
    date,
    supplier: "Meta",
    description: null,
    invoiceNo: null,
    category: "Reklam & Tabela",
    amount,
    discount: 0,
    payable,
    unpaid: false,
    note: null,
  });
  const ds: Dataset = {
    ...converted([], { invoiceCategory: "Reklam & Tabela" }),
    invoices: [...base.invoices.filter((i) => i.category !== "Reklam & Tabela"), inv(990_001, "2026-10-05", 20_000, 24_000), inv(990_002, "2026-10-12", 10_000, 12_000)],
  };
  const model = createModel(ds);
  // Başabaş KDV hariç tutarla (30.000), nakit planı ödenecek tutarla (36.000)
  close(model.monthlyExpensePlan("2026-11")[0].amount, 30_000, "Kasım başabaşı");
  close(breakEvenOf(model, "2026-11").fixed - model.fixedStandardTotalFor("2026-11"), 30_000, "başabaşta");
  const inp = planInputFromModel(model, TODAY);
  // Ekim'in faturaları geldi (ödenmiş ya da Ödemeler'de kesin kalem): kalan yok
  assert.deepEqual(inp.months["2026-10"].expenses, [{ id: 1, name: "Influencer", amount: 36_000, paid: 36_000, from: "2026-10", linked: true }]);
  assert.deepEqual(inp.months["2026-11"].expenses, [{ id: 1, name: "Influencer", amount: 36_000, paid: 0, from: "2026-10", linked: true }]);
  assert.deepEqual(inp.months["2026-12"].expenses, [{ id: 1, name: "Influencer", amount: 36_000, paid: 0, from: "2026-10", linked: true }]);
  const plan = buildCashPlan(planInput({ months: inp.months }));
  const total = planLines(plan)
    .filter((l) => l.key === "expense")
    .reduce((a, l) => a + l.amount, 0);
  close(total, 36_000 + (36_000 / 31) * 2, "Kasım + 1–2 Aralık", 1e-3);
  assert.match(plan.estimates.find((r) => r.key === "expense:1")!.note ?? "", /bağlı faturalar KDV dahil/);
  // Süren ayda faturanın bir kısmı geldiyse kalanı yayılır: 12 Ekim'deki fatura yok, 24.000 geldi
  const part = createModel({ ...ds, invoices: ds.invoices.filter((i) => i.id !== 990_002), expenseEntries: [entry(1, 1, "2026-09-10", 30_000)] });
  const pi = planInputFromModel(part, TODAY);
  assert.deepEqual(pi.months["2026-10"].expenses, [{ id: 1, name: "Influencer", amount: 30_000, paid: 24_000, from: "2026-09" }]);
});

test("U1: sabit gideri izleyen hatırlatıcı zamdan sonraki dönemde sürümün tutarını öder; uyarı yok; Ödendi tutarı taşır", () => {
  const months = planInput().months;
  const kira = (amount: number) => ({ payroll: PAYROLL0, fixed: [{ id: 1, name: "Kira", period: "aylik" as const, amount, vatRate: 0.2 }] });
  const input = (note: string | null) =>
    planInput({
      months: { ...months, "2026-11": kira(160_000), "2026-12": kira(200_000) },
      fixedNames: [{ id: 1, name: "Kira", period: "aylik" }],
      reminders: [reminder({ id: 900, title: "Kira", amount: 192_000, dueDate: "2026-11-01", note })],
    });
  const plan = buildCashPlan(input("Sabit giderlerden"));
  const lines = planLines(plan).filter((l) => l.key.startsWith("reminder:900@"));
  assert.deepEqual(
    lines.map((l) => [l.date, l.amount]),
    [
      ["2026-11-01", 192_000],
      ["2026-12-01", 240_000],
    ],
  );
  assert.match(lines[1].detail ?? "", /Sabit giderdeki Aralık 2026 tutarı \(KDV dahil\); hatırlatıcı gideri izler/);
  assert.deepEqual(plan.reminderDrift, []);
  // Elle açılmış (notsuz) hatırlatıcı izlemez: tutarını öder, uyarır (U3: "ödendi sayıldı" demez)
  const manual = buildCashPlan(input(null));
  const m = planLines(manual).filter((l) => l.key.startsWith("reminder:900@"));
  assert.deepEqual(
    m.map((l) => l.amount),
    [192_000, 192_000],
  );
  assert.equal(m[1].detail, "Sabit giderde Aralık 2026 tutarı 240.000\u00a0₺ (KDV dahil); plan hatırlatıcıdaki 192.000\u00a0₺ tutarını sayar, Ödemeler'de güncelleyin");
  assert.doesNotMatch(m[1].detail ?? "", /ödendi sayıldı/);
  assert.equal(manual.reminderDrift.length, 1);
  // "Ödendi" sıradaki dönemin sürümüne taşır
  const f = { amount: 160_000, period: "aylik" as const, section: "kira" as const, vatRate: null };
  const v = [{ fromMonth: "2026-12", period: "aylik" as const, amount: 200_000 }];
  const rem = { note: "Sabit giderlerden", amount: 192_000, dueDate: "2026-11-01", repeat: "monthly" as const };
  assert.equal(fixedReminderNextAmount(rem, f, v, "2026-12-01"), 240_000);
  assert.equal(fixedReminderNextAmount(rem, f, [], "2026-12-01"), null, "tutar aynı");
  assert.equal(fixedReminderNextAmount({ ...rem, note: null }, f, v, "2026-12-01"), null, "elle açılmış");
  assert.equal(fixedReminderNextAmount({ ...rem, amount: 190_000 }, f, v, "2026-12-01"), null, "elle yazılmış tutar");
  assert.equal(fixedReminderFollows(rem, f, v), true);
});

test("E-62: bitmiş sabit giderin tutarlı hatırlatıcısı bitişten sonra planda söylenir; aylık girişe çevrilmişse söylenmez", () => {
  const months = planInput().months;
  const ig = { payroll: PAYROLL0, fixed: [{ id: 7, name: "Instagram reklamı", period: "aylik" as const, amount: 30_000, vatRate: 0.2 }] };
  const rem = reminder({ id: 901, title: "Instagram reklamı", kind: "odeme", amount: 36_000, dueDate: "2026-11-01", note: "Sabit giderlerden" });
  const input = planInput({
    months: { ...months, "2026-11": ig },
    fixedNames: [{ id: 7, name: "Instagram reklamı", period: "aylik", endMonth: "2026-11" }],
    reminders: [rem],
  });
  const plan = buildCashPlan(input);
  const lines = planLines(plan).filter((l) => l.key.startsWith("reminder:901@"));
  assert.deepEqual(
    lines.map((l) => [l.date, l.amount]),
    [
      ["2026-11-01", 36_000],
      ["2026-12-01", 36_000],
    ],
  );
  assert.match(lines[1].detail ?? "", /Sabit gider Kasım 2026 ayında bitti; plan hatırlatıcıdaki 36\.000\s₺ tutarını sayar/);
  assert.deepEqual(plan.reminderDrift, [{ reminderId: 901, title: "Instagram reklamı", month: "2026-12", reminderAmount: 36_000, fixedAmount: 0, ended: "2026-11" }]);
  // Aylık girişe çevrilmiş (aynı adlı her ay girilen harcama): hatırlatıcı onu karşılar, bitti denmez
  const conv = buildCashPlan({
    ...input,
    months: { ...input.months, "2026-12": { payroll: PAYROLL0, fixed: [], expenses: [{ id: 3, name: "Instagram reklamı", amount: 36_000, paid: 0, from: "2026-11" }] } },
  });
  assert.deepEqual(conv.reminderDrift, []);
  // Modelden: bitiş ayı plan girdisinde
  const m = createModel({ ...base, fixedExpenses: base.fixedExpenses.map((f) => (f.id === influencer.id ? { ...f, endMonth: "2026-11" } : f)) });
  assert.equal(planInputFromModel(m, TODAY).fixedNames.find((f) => f.id === influencer.id)?.endMonth, "2026-11");
});
