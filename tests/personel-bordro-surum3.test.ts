// Hesap kuralı sürümü 3: personel maliyeti yasal bordrodan (EX1 PR 10; docs/AYARLAR.md §7). Sürüm 3 ayında
// tam zamanlı kişinin brütü, işçi kesintileri ve işveren payları Ayarlar'daki (Maaşlar › SGK oranları) oranlarla değil,
// src/lib/bordro/payroll.ts legalPayslip ile (nakit planının bordrosuyla aynı hesap: gelir vergisi yıl içi kümülatif matrahla,
// asgari ücret istisnası, damga vergisi, PEK sınırı, yılın SGK oranları) bulunur. Tam ay bordrosu hesaplanır, Gelir-gider
// bugünkü gün oranıyla ölçekler; kümülatif yılbaşında sıfırlanır; işe başlama ayı boşsa şubenin ilk satış ayı (uyarıyla).
// Sürüm 3 sürüm 2'nin bütün kurallarını taşır, yalnız personel satırını değiştirir; sürüm 1 ve 2 aylar bit düzeyinde aynı
// kalır (çıpa ve golden: tests/kapali-ay-cipasi.test.ts, tests/calc.test.ts DEĞİŞMEDEN). Part-time yolu değişmez.
// Çalıştırma: npx tsx --test tests/personel-bordro-surum3.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { legalCumPrev, legalPayslip, payrollFromModel, payslipFromNet, payrollRates } from "../src/lib/bordro/payroll";
import { rulesFor } from "../src/lib/bordro/rules";
import { DEFAULT_PAYROLL_SETTINGS } from "../src/lib/bordro/settings";
import { createModel, staffCost, type Model } from "../src/lib/calc/engine";
import type { Dataset, Month, Staff } from "../src/lib/calc/types";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import { kurus, sumKurus, toKurus } from "../src/lib/money";
import { BASE_MONTH, CALC_VERSION_KEY, settingsAt, type SettingVersion } from "../src/lib/month-settings";
import { baseDs, M } from "./helpers/tek-kurus-fikstur";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

/** Sürüm satırları: tabanda 1, verilen aylardan itibaren verilen sürüm */
const versions = (...steps: [string, number][]): SettingVersion[] => [
  { key: CALC_VERSION_KEY, branchId: "", fromMonth: BASE_MONTH, value: 1 },
  ...steps.map(([fromMonth, value]) => ({ key: CALC_VERSION_KEY, branchId: "", fromMonth, value })),
];
const withVersions = (ds: Dataset, steps: [string, number][]): Model => {
  if (!steps.length) return createModel(ds);
  const v = versions(...steps);
  return createModel({ ...ds, settings: settingsAt(ds.settings, v, ds.currentMonth!), settingsBase: ds.settings, settingVersions: v });
};
/** Map'leri sıralı listeye çevirerek serileştirir */
const ser = (x: unknown) => JSON.stringify(x, (_k, val) => (val instanceof Map ? [...val.entries()].sort(([a], [b]) => String(a).localeCompare(String(b))) : val));
const pnlSer = (m: Model, ay: string) => {
  const p = m.pnlMonth(ay);
  return ser({ ...p, cells: [...p.cells] });
};

const person = (id: number, netSalary: number, extra: Partial<Staff> = {}): Staff => ({
  id,
  name: `Kişi ${id}`,
  netSalary,
  extras: 0,
  active: true,
  startMonth: "2026-01",
  endMonth: null,
  branchId: "tuzla",
  ...extra,
});
const AYLAR_2026 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
/** Ayın tamamı açık (gün oranı 1) */
const tamAy = (month: string, posRevenue = 100_000): Month => ({
  month,
  openDays: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate(),
  posRevenue,
  discounts: 0,
  offRevenue: 0,
  note: null,
});

/** Referans fikstürü: dört net maaş, Ocak'tan beri çalışıyor; bütün yıl sürüm 3, hesap dönemi yılbaşı */
const NETLER = [28_075.5, 30_000, 35_000, 45_000];
function referansDs(): Dataset {
  return {
    ...baseDs(),
    currentMonth: "2027-02",
    staff: NETLER.map((n, i) => person(i + 1, n)),
    staffVersions: [],
    payrollSettings: { periodStart: "2026-01-01", overrides: {} },
  };
}
/** Ocak'tan önceki ayların tam ay bordrosuyla kümülatif ve ayın bordrosu (bağımsız referans: payslipFromNet ile zincir) */
function zincir(net: number, ay: string, ilk = "2026-01") {
  const rates = payrollRates(rulesFor(2026).rules);
  let cum = 0;
  let slip = payslipFromNet(net, { month: Number(ilk.slice(5)), cumPrev: 0, rates });
  for (const m of AYLAR_2026.filter((x) => x >= ilk && x <= ay)) {
    slip = payslipFromNet(net, { month: Number(m.slice(5)), cumPrev: cum, rates });
    cum = slip.cumBase;
  }
  return slip;
}

test("sürüm 3 fikstürü: net 28.075,50 / 30.000 / 35.000 / 45.000 için Ocak, Eylül ve Aralık maliyeti payslipFromNet ile tam eşit", () => {
  const model = withVersions(referansDs(), [["2026-01", 3]]);
  for (const ay of ["2026-01", "2026-09", "2026-12"]) {
    const rows = model.personnelFor(ay).rows;
    for (const [i, net] of NETLER.entries()) {
      const r = rows.find((x) => x.staff.id === i + 1)!;
      const ref = zincir(net, ay);
      assert.equal(r.gross, ref.gross, `${net} ${ay} brüt`);
      assert.equal(r.total, ref.cost, `${net} ${ay} maliyet`);
      assert.equal(r.employerSgk, ref.isverenSgk, `${net} ${ay} işveren SGK`);
      assert.equal(r.employerUnemployment, ref.isverenIssizlik, `${net} ${ay} işveren işsizlik`);
      assert.equal(r.deductions, kurus(ref.gross - net), `${net} ${ay} işçi kesintileri = brüt − net`);
      assert.equal(r.legal?.cost, ref.cost);
    }
  }
  // Planın referans tutarları (bulgudaki hesaplar)
  const gross = (net: number, ay: string) => model.personnelFor(ay).rows.find((x) => x.staff.netSalary === net)!.gross;
  assert.equal(gross(35_000, "2026-01"), 42_715.82);
  assert.equal(gross(35_000, "2026-09"), 43_328.02);
  assert.equal(gross(35_000, "2026-12"), 47_534.21);
  assert.equal(gross(45_000, "2026-12"), 63_849.82);
  // Asgari ücret netinde brüt asgari ücret: fark yalnız SGK oranından (Ayarlar %15,75 ↔ yasal %19,75)
  assert.equal(gross(28_075.5, "2026-12"), 33_030);
});

test("tek saf işlev: legalPayslip = payslipFromNet (kural tablosu), legalCumPrev = tam ay bordrolarının zinciri; nakit planıyla aynı kişi maliyeti", () => {
  for (const net of NETLER) {
    const prior = AYLAR_2026.slice(0, 8).map((month) => ({ month, net }));
    const cum = legalCumPrev(prior, "2026-09");
    assert.equal(cum, zincir(net, "2026-08").cumBase);
    const s = legalPayslip(net, "2026-09", cum, { extras: 1_000 });
    assert.equal(s.cost, zincir(net, "2026-09").cost + 1_000);
    assert.equal(s.estimated, false);
    // Başka yılın ayı kümülatife girmez (yılbaşında sıfır)
    assert.equal(legalCumPrev([{ month: "2025-12", net }, ...prior], "2026-09"), cum);
  }
  // Motorun maliyeti nakit planının bordrosuyla (payrollFromModel) aynı (ek ödeme ve yemek kartı yok)
  const model = withVersions(referansDs(), [["2026-01", 3]]);
  const plan = payrollFromModel(model, 2026, { periodStart: "2026-01-01", minWageSupport: false, overrides: {} });
  for (const ay of AYLAR_2026) {
    const people = plan.get(ay)!.people;
    for (const r of model.personnelFor(ay).rows) assert.equal(r.total, people.find((p) => p.staffId === r.staff.id)!.cost, `${ay} ${r.staff.name}`);
  }
  // Elle SGK işveren payı (tax.settings) motora da geçer
  const ov = withVersions({ ...referansDs(), payrollSettings: { periodStart: "2026-01-01", overrides: { "sgk.isverenOran": { value: 0.1475 } } } }, [["2026-01", 3]]);
  const row = ov.personnelFor("2026-09").rows.find((x) => x.staff.id === 2)!;
  assert.equal(row.employerSgk, kurus(row.legal!.pekBase * 0.1475));
});

test("gün oranı: tam ay bordrosu hesaplanır, Gelir-gider bugünkü gün oranıyla (açık gün ÷ ayın günü) ölçekler; kümülatif oranlanmaz", () => {
  // Başlangıç verisi: Ekim 16 / 31 gün, iki kişi net 30.000, işe başlama ayı boş (ilk satış ayı Temmuz)
  const ds = baseDs();
  const model = withVersions(ds, [["2026-07", 3]]);
  const ekim = model.pnlMonth("2026-10");
  const ratio = 16 / 31;
  const prior = ["2026-07", "2026-08", "2026-09"].map((month) => ({ month, net: 30_000 }));
  const slip = legalPayslip(30_000, "2026-10", legalCumPrev(prior, "2026-10"));
  assert.equal(slip.cost, zincir(30_000, "2026-10", "2026-07").cost, "kümülatif tam ay bordrolarıyla (Temmuz 23 gün olsa da)");
  const rows = model.personnelFor("2026-10").rows;
  assert.deepEqual(rows.map((r) => r.total), [slip.cost, slip.cost], "Maaşlar'ın tutarı tam ay");
  assert.equal(ekim.cells.get("personnel:net")!.value, kurus(60_000 * ratio));
  assert.equal(ekim.cells.get("personnel:employer")!.value, kurus((2 * slip.cost - 60_000) * ratio));
  // Bileşim metni yasal kesintileri söyler, parçalar hücreyi tutar
  assert.match(ekim.cells.get("personnel:employer")!.info ?? "", /gelir ve damga vergisi kesintisi/);
  assert.match(ekim.cells.get("personnel:employer")!.info ?? "", /Hesap kuralı sürümü 3/);
  // Temmuz (23 / 31 gün) da aynı kural: tam ay × oran
  const tem = model.pnlMonth("2026-07");
  const julSlip = legalPayslip(30_000, "2026-07", 0);
  assert.equal(tem.cells.get("personnel:employer")!.value, kurus((2 * julSlip.cost - 60_000) * (23 / 31)));
});

test("yıl ortası işe başlama: kümülatif kişinin ilk ayından; işe başlama ayı boşsa şubenin ilk satış ayı ve uyarı; yılbaşında sıfırlanır", () => {
  const ds: Dataset = {
    ...referansDs(),
    months: ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"].map((m) => tamAy(m)),
    staff: [person(1, 35_000, { startMonth: "2026-06" }), person(2, 35_000, { startMonth: null }), person(3, 35_000)],
  };
  const model = withVersions(ds, [["2026-09", 3]]);
  const row = (id: number, ay: string) => model.personnelFor(ay).rows.find((r) => r.staff.id === id)!;
  // Haziran'da başlayan: Haziran–Ağustos tam ay bordroları (sürüm 1 ayları) yalnız kümülatif için
  assert.equal(row(1, "2026-09").total, zincir(35_000, "2026-09", "2026-06").cost);
  assert.equal(model.legalInputOf(ds.staff[0], "2026-09")!.cumPrev, zincir(35_000, "2026-08", "2026-06").cumBase);
  // Başlangıcı boş: ilk satış ayı Temmuz (hesap dönemi yılbaşı)
  assert.equal(row(2, "2026-09").total, zincir(35_000, "2026-09", "2026-07").cost);
  // Ocak'tan beri çalışan: daha yüksek kümülatif, daha yüksek maliyet
  assert.equal(row(3, "2026-09").total, zincir(35_000, "2026-09").cost);
  assert.ok(row(3, "2026-12").total > row(1, "2026-12").total);
  // Uyarı yalnız başlangıcı boş kişi için, yalnız sürüm 3 ayında
  const warn = model.pnlMonth("2026-09").cells.get("personnel:employer")!.warn ?? "";
  assert.match(warn, /işe başlama ayı boş/);
  assert.equal(model.legalStartAssumed("2026-09").map((x) => x.id).join(","), "2");
  assert.equal(model.pnlMonth("2026-08").cells.get("personnel:employer")!.warn, undefined, "sürüm 1 ayında uyarı yok");
  // Kişisiz metin (maaşı görmeyen rol): ad yok
  assert.doesNotMatch(warn, /Kişi 2/);
  assert.match(createModel({ ...ds, settings: model.settings, settingsBase: ds.settings, settingVersions: versions(["2026-09", 3]) }, { personal: true }).pnlMonth("2026-09").cells.get("personnel:employer")!.warn ?? "", /Kişi 2/);
  // Yılbaşında sıfırlanır: Ocak 2027'nin kümülatifi 0
  assert.equal(model.legalInputOf(ds.staff[2], "2027-01")!.cumPrev, 0);
  assert.equal(row(3, "2027-01").gross, legalPayslip(35_000, "2027-01", 0).gross);
  // Ertesi yıl yılbaşı baskın: varsayım rakamı etkilemez, başlangıcı boş kişi için uyarı yok (inceleme bulgusu 3)
  assert.equal(model.legalInputOf(ds.staff[1], "2027-01")!.cumPrev, 0);
  assert.deepEqual(model.legalStartAssumed("2027-01"), []);
  const ocakWarn = model.pnlMonth("2027-01").cells.get("personnel:employer")!.warn ?? "";
  assert.doesNotMatch(ocakWarn, /işe başlama ayı boş/);
  // 2027 bordro değerleri açıklanmadı (kural tablosu tahmin): Gelir-gider'in personel hücresi de söyler; 2026'da söylemez
  assert.equal(legalPayslip(35_000, "2027-01", 0).estimated, true);
  assert.match(ocakWarn, /2027 bordro değerleri henüz açıklanmadı/);
  assert.doesNotMatch(warn, /bordro değerleri henüz açıklanmadı/);
  // Hesap döneminin başı ilk satış ayından sonraysa varsayım etkisiz: uyarı yok
  const donem = withVersions({ ...ds, payrollSettings: { periodStart: "2026-08-01", overrides: {} } }, [["2026-09", 3]]);
  assert.deepEqual(donem.legalStartAssumed("2026-09"), []);
});

test("Maaşlar 'Brüt' = motor brüt: liste (staffList) ve ekranın aynı işlevle hesabı (staffCost › legal) Gelir-gider'in kişisiyle aynı", () => {
  const model = withVersions(referansDs(), [["2026-01", 3]]);
  const now = model.currentMonth;
  const rows = model.personnelFor(now).rows;
  for (const x of model.staffList) {
    const r = rows.find((y) => y.staff.id === x.id)!;
    assert.equal(x.cost.gross, r.gross, `${x.name} brüt`);
    assert.equal(x.cost.total, r.total, `${x.name} maliyet`);
    // Ekran: sayfanın verdiği bağlamla aynı işlev (src/app/panel/personel/staff-editor.tsx costOf)
    const legal = model.legalInputOf(x, x.valueMonth);
    assert.ok(legal);
    const screen = staffCost({ ...x }, DEFAULT_SETTINGS, { asilposDays: null, legal: JSON.parse(JSON.stringify(legal)) });
    assert.equal(screen.gross, r.gross);
    assert.equal(screen.total, r.total);
  }
  // Sayfa ve bileşen bağlamı geçirir; SGK oranları sürüm 3 ayında salt okunur
  const page = read("src/app/panel/personel/page.tsx");
  assert.match(page, /legal: model\.legalInputOf\(x, x\.valueMonth\)/);
  assert.match(page, /model\.yasalBordroAt\(m\)/);
  const editor = read("src/app/panel/personel/staff-editor.tsx");
  assert.match(editor, /asilposDays: x\.asilposMealDays, legal: x\.legal/);
  assert.match(editor, /readOnly=\{ratesLegal\}/);
  assert.match(editor, /disabled=\{ratesBusy \|\| !ratesDirty \|\| ratesLegal\}/);
  assert.match(editor, /Bordro kuralından \(hesap kuralı sürümü 3\)/);
  // Sürüm 1/2 ayında bağlam yok (oranlar düzenlenebilir, Maaşlar bugünkü hesap)
  const v2 = withVersions(referansDs(), [["2026-01", 2]]);
  assert.equal(v2.legalInputOf(v2.ds.staff[0], now), null);
  assert.equal(v2.yasalBordroAt(now), false);
  assert.equal(model.yasalBordroAt(now), true);
});

test("sürüm 1 ve 2 aylar bit düzeyinde aynı: sürüm 3 sonraki aydan girince öncesi değişmez; sürüm 3 yalnız personel satırını değiştirir", () => {
  const ds = baseDs();
  const plain = withVersions(ds, []);
  const v2 = withVersions(ds, [[M, 2]]);
  const v3later = withVersions(ds, [[M, 2], ["2026-10", 3]]);
  for (const ay of ["2026-07", "2026-08"]) {
    assert.equal(pnlSer(v3later, ay), pnlSer(plain, ay), `${ay} sürüm 1`);
    assert.equal(ser(v3later.personnelFor(ay)), ser(plain.personnelFor(ay)), `${ay} Maaşlar sürüm 1`);
  }
  assert.equal(pnlSer(v3later, M), pnlSer(v2, M), "Eylül sürüm 2");
  assert.equal(ser(v3later.personnelFor(M)), ser(v2.personnelFor(M)), "Eylül Maaşlar sürüm 2");
  assert.equal(ser(v3later.monthSales(M)), ser(v2.monthSales(M)));
  // Ekim sürüm 3: yalnız personel:employer ve personel bölümü (ve onları toplayan gider, kâr) değişir
  const a = v2.pnlMonth("2026-10");
  const b = v3later.pnlMonth("2026-10");
  const diff = [...b.cells].filter(([k, c]) => ser(c) !== ser(a.cells.get(k))).map(([k]) => k);
  assert.deepEqual(diff, ["personnel:employer"]);
  for (const k of ["faturalar", "kira", "genel", "komisyon"] as const) assert.equal(b.sections[k], a.sections[k]);
  const delta = toKurus(b.cells.get("personnel:employer")!.value!) - toKurus(a.cells.get("personnel:employer")!.value!);
  assert.equal(toKurus(b.sections.personel) - toKurus(a.sections.personel), delta);
  assert.equal(toKurus(a.profit) - toKurus(b.profit), delta, "kâr personel farkı kadar düşer");
  assert.ok(delta > 0, "yasal bordro Ayarlar'daki %15,75'ten pahalı");
  // Tek kuruş kuralları sürüm 3'te de: her hesaplanan hücre kuruş, Σ hücre = bölüm, Σ bölüm = kâr
  const defs = v3later.pnlRowDefs(["2026-10"]);
  for (const [k, c] of b.cells) if (c.computed !== null) assert.equal(kurus(c.computed), c.computed, k);
  const personelRows = defs.filter((d) => d.section === "personel" && d.kind !== "total").map((d) => v3later.pnlValue(b, d.key).value ?? 0);
  assert.equal(sumKurus(personelRows), b.sections.personel);
  assert.equal(kurus(b.profit), b.profit);
  // Part-time yolu ve varsayılan işveren SGK oranı değişmez
  assert.equal(DEFAULT_SETTINGS.isverenSgk, 0.1575);
  const pt: Staff = { ...person(9, 0), kind: "part_time", dailyWage: 1_500 };
  assert.deepEqual(staffCost(pt, DEFAULT_SETTINGS, { calledDays: 10, legal: { month: "2026-10", cumPrev: 0 } }), staffCost(pt, DEFAULT_SETTINGS, { calledDays: 10 }));
});

/** İki şube: Tuzla Temmuz'dan, Marina Eylül'den satışlı; Tümü'nün ayı şubelerinkini byBranch'te taşır */
function subeDs(view: "tumu" | "tuzla" | "marina"): Dataset {
  const aylar = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  const tuzla = (m: string) => tamAy(m, 200_000);
  const marina = (m: string) => tamAy(m, m >= "2026-09" ? 80_000 : 0);
  const staff = [
    person(1, 30_000, { startMonth: null, branchId: "tuzla" }),
    person(2, 35_000, { startMonth: "2026-08", branchId: "tuzla" }),
    person(3, 45_000, { startMonth: null, branchId: "marina" }),
    person(4, 32_000, { startMonth: "2026-10", branchId: "marina", mealCard: true, extras: 2_000 }),
  ];
  const base = { ...referansDs(), payrollSettings: DEFAULT_PAYROLL_SETTINGS, fixedExpenses: [], pnlEntries: [], invoices: [] };
  const all = aylar.map((m) => ({ ...tamAy(m, 200_000 + marina(m).posRevenue!), byBranch: { tuzla: tuzla(m), marina: marina(m) } }));
  if (view === "tumu") return { ...base, staff, months: all };
  return {
    ...base,
    staff: staff.filter((x) => x.branchId === view),
    months: aylar.map(view === "tuzla" ? tuzla : marina),
    // Şube seçiliyken Tümü'nün ay bilgisi de gelir (src/server/data/dataset.ts companyMonths); yasal bordro onu okumaz
    companyMonths: all,
    branchView: { id: view, name: view === "tuzla" ? "Tuzla" : "Marina", kind: "fiziksel" },
  };
}

test("Tuzla, Marina ve Tümü ayrı doğru: Tümü = Σ şube kuruşu kuruşuna (tam ay); işe başlama ayı boş kişi kendi şubesinin ilk satış ayından", () => {
  const steps: [string, number][] = [["2026-07", 2], ["2026-10", 3]];
  const tumu = withVersions(subeDs("tumu"), steps);
  const tuzla = withVersions(subeDs("tuzla"), steps);
  const marina = withVersions(subeDs("marina"), steps);
  for (const ay of ["2026-10", "2026-11"]) {
    for (const key of ["personnel:net", "personnel:employer", "personnel:meal"]) {
      const v = (m: Model) => m.pnlMonth(ay).cells.get(key)?.value ?? 0;
      assert.equal(toKurus(v(tumu)), toKurus(v(tuzla)) + toKurus(v(marina)), `${ay} ${key}: Tümü = Tuzla + Marina`);
    }
    const sec = (m: Model) => m.pnlMonth(ay).sections.personel;
    assert.equal(toKurus(sec(tumu)), toKurus(sec(tuzla)) + toKurus(sec(marina)), `${ay} personel bölümü`);
    // Kişi kişi aynı maliyet iki görünümde
    const byId = (m: Model) => new Map(m.personnelFor(ay).rows.map((r) => [r.staff.id, r.total]));
    const all = byId(tumu);
    for (const [id, total] of [...byId(tuzla), ...byId(marina)]) assert.equal(all.get(id), total, `${ay} kişi ${id}`);
  }
  // Başlangıcı boş kişi kendi şubesinin ilk satış ayından (Marina Eylül, Tuzla Temmuz). Şube görünümünde Tümü'nün ay bilgisi
  // (companyMonths) olsa da okunmaz: Marina'nın rakamı Tuzla'nın satışına bağlanmaz (şube ayrımı; inceleme bulgusu 2)
  const kasim = (m: Model, id: number) => m.personnelFor("2026-11").rows.find((r) => r.staff.id === id)!.total;
  assert.equal(kasim(tumu, 3), zincir(45_000, "2026-11", "2026-09").cost);
  assert.equal(kasim(marina, 3), zincir(45_000, "2026-11", "2026-09").cost);
  assert.equal(kasim(tumu, 1), zincir(30_000, "2026-11", "2026-07").cost);
  assert.equal(kasim(tuzla, 1), zincir(30_000, "2026-11", "2026-07").cost);
  assert.equal(marina.firstSalesMonthOf("marina"), "2026-09");
  const tuzlaYok = withVersions({ ...subeDs("marina"), companyMonths: subeDs("marina").months }, steps);
  assert.equal(kasim(tuzlaYok, 3), kasim(marina, 3), "Tuzla'nın satışı Marina'nın rakamını değiştirmez");
  // Yemek kartı ve ek ödeme brütleştirilmez, maliyete aynen eklenir
  const r4 = tumu.personnelFor("2026-11").rows.find((r) => r.staff.id === 4)!;
  assert.equal(r4.total, kurus(zincir(32_000, "2026-11", "2026-10").cost + 2_000 + r4.mealCard));
  // Sürüm 2 ayı (Eylül) iki görünümde de bugünkü basit netten brütle
  assert.equal(tumu.personnelFor("2026-09").rows.every((r) => r.legal === undefined), true);
  assert.equal(marina.personnelFor("2026-09").rows.every((r) => r.legal === undefined), true);
});
