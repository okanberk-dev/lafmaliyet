// Hesap kuralı sürümü 2: motorda tek kuruş politikası (EX1 PR 9; docs/hesap-sozlesmesi.md §12, docs/AYARLAR.md §7,
// docs/KOMISYON.md §6). Yalnız hesapSurumu ≥ 2 aylarda: hesaplanan her Gelir-gider hücresi çıkışta kuruşa yuvarlanır (elle
// girilen değer olduğu gibi), bölüm ve ay toplamları yuvarlanmış hücrelerden tamsayı kuruşta alınır, şube-ay POS komisyonu
// kuruştur ve "Tümü" şubelerin kuruşlarının toplamıdır, ciro KDV hariç kuruştur (KDV = ciro − net), Satışlar'ın kartsız ay
// komisyonu Gelir-gider'in tutarını satırlara paylaştırır (Satışlar komisyonu = Gelir-gider komisyonu), kasadan gelen paylar
// tutarlardan türetilir. Sürüm 1 aylar (kapalı aylar dahil) bugünkü ham yoldan geçer: bu dosyanın son bölümü onları da sınar
// (çıpa ve golden zaten tests/kapali-ay-cipasi.test.ts ve tests/calc.test.ts'te, DEĞİŞMEDEN).
//
// Fikstürler: kartsız tek şube, kartsız çok şube, karışık (bir şube kartlı), byDay olan ve olmayan ay, elle girilmiş hücre,
// kasadan gelen pay. Her birinde: her hesaplanan hücre ≤ 2 ondalık, Σ hücre = bölüm, Σ bölüm = kâr (tamsayı kuruşta tam
// eşitlik), Tümü = Σ şube, Satışlar komisyonu = Gelir-gider komisyonu, çalışma kitabı hücresi = ekran hücresi; sınır:
// |sürüm 2 − sürüm 1| < 0,005 × hücre sayısı. Zincir: stok, devir ve maliyet oranı her sürümde ham.
// Çalıştırma: npx tsx --test tests/tek-kurus-surum2.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { createModel, type Model } from "../src/lib/calc/engine";
import { resolveMonth, tillMonths, type TillRow } from "../src/lib/cash-month";
import type { Dataset, Month, PnlEntry, StockCount, TillMonth } from "../src/lib/calc/types";
import { ayniTutar, kurus, sumKurus, toKurus } from "../src/lib/money";
import { BASE_MONTH, CALC_VERSION_KEY, settingsAt, type SettingVersion } from "../src/lib/month-settings";
import { salesBreakdowns } from "../src/app/panel/satislar/breakdowns";
import { salesPosSub } from "../src/app/panel/dashboard-breakdowns";
import { datasetFromSeed, investmentSeed, type SeedData } from "./fixtures/baslangic";

const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "..", "tests/fixtures/baslangic/veri.json"), "utf8"));
/** Sınanan ay: başlangıç verisinde Satışlar listesi olan ay (Satışlar komisyonu da sınanır) */
const M = "2026-09";
const NOW = "2027-02";

/** Şubelerin POS oranları BİLEREK farklı; Ayarlar'daki genel oran ikisinden de farklı */
const RATES: NonNullable<Dataset["branchRates"]> = [
  { id: "tuzla", name: "Tuzla", posRate: 0.0185 },
  { id: "marina", name: "Marina", posRate: 0.0229 },
];

const versionRows = (from: string, version: number): SettingVersion[] => [
  { key: CALC_VERSION_KEY, branchId: "", fromMonth: BASE_MONTH, value: 1 },
  { key: CALC_VERSION_KEY, branchId: "", fromMonth: from, value: version },
];

/** `version` verilmezse sürüm satırı yok (her ay sürüm 1, bugünkü yol); verilirse M ayından itibaren o sürüm */
function modelOf(ds: Dataset, version?: number, from = M): Model {
  if (version === undefined) return createModel(ds);
  const versions = versionRows(from, version);
  return createModel({ ...ds, settings: settingsAt(ds.settings, versions, NOW), settingsBase: ds.settings, settingVersions: versions });
}

const baseDs = (): Dataset => ({ ...datasetFromSeed(seed), currentMonth: NOW, branchRates: RATES });
const withMonth = (m: Month, entries: PnlEntry[] = [], extra: Partial<Dataset> = {}): Dataset => {
  const ds = baseDs();
  return { ...ds, months: [...ds.months.filter((x) => x.month !== M), m], pnlEntries: [...ds.pnlEntries.filter((e) => e.month !== M), ...entries], ...extra };
};

type DayVat = NonNullable<TillMonth["dayVat"]>;
interface KasaSecenek {
  dayVat?: DayVat;
  /** Ciro kasadan değil elle yazılmış (kasa kartı uygulanmaz, kartsız ay formülü); kartlı oran kasadan */
  manualRevenue?: number;
}
/** Kasa raporlarından gelen ay: ciro, banka kartı ve yemek kartı kasadan (kartlı oran elle yazılmamış) */
function kasaMonth(posRevenue: number, card: number, mealCard: number, opt: KasaSecenek = {}): Month {
  const share = (v: number) => Math.round((v / posRevenue) * 10_000) / 10_000;
  const till = {
    month: M,
    from: `${M}-01`,
    to: `${M}-30`,
    reported: 30,
    openDays: 30,
    posRevenue,
    discounts: 0,
    discountDays: 0,
    offRevenue: 0,
    offDays: 0,
    cardShare: share(card + mealCard),
    bankShare: share(card),
    card,
    mealCard,
    missing: [],
    partialFrom: null,
    ...(opt.dayVat ? { dayVat: opt.dayVat } : {}),
  } as unknown as TillMonth;
  const revenue = opt.manualRevenue ?? posRevenue;
  const manual = opt.manualRevenue !== undefined;
  return {
    month: M,
    openDays: 30,
    posRevenue: revenue,
    discounts: 0,
    offRevenue: 0,
    note: null,
    cardShare: till.cardShare,
    sources: { openDays: "kasa", posRevenue: manual ? "manual" : "kasa", discounts: "kasa", offRevenue: "kasa", cardShare: "kasa" },
    kasa: { values: { openDays: 30, posRevenue, discounts: 0, offRevenue: 0, cardShare: till.cardShare }, till },
  };
}

/** Cirosu elle yazılmış ay (kasa raporu yok); kartlı oran elle yazıldıysa o, yoksa Ayarlar'daki */
function manualMonth(posRevenue: number, cardShare: number | null): Month {
  return {
    month: M,
    openDays: 30,
    posRevenue,
    discounts: 0,
    offRevenue: 0,
    note: null,
    cardShare,
    sources: { openDays: "manual", posRevenue: "manual", discounts: "none", offRevenue: "none", cardShare: cardShare === null ? "none" : "manual" },
    kasa: null,
  };
}

/** "Tümü"nün ay bilgisi, panelin kendi kuralıyla (cash-month.ts combineMonths): ciro toplam, kartlı oran ciro ağırlıklı */
function allMonth(parts: Record<string, Month>): Month {
  const ms = Object.values(parts);
  const posRevenue = ms.reduce((a, m) => a + (m.posRevenue ?? 0), 0);
  const weighted = ms.filter((m) => m.cardShare != null && (m.posRevenue ?? 0) > 0);
  const weight = weighted.reduce((a, m) => a + m.posRevenue!, 0);
  const cardShare = weighted.length > 1 ? Math.round((weighted.reduce((a, m) => a + m.cardShare! * m.posRevenue!, 0) / weight) * 10_000) / 10_000 : (weighted[0]?.cardShare ?? null);
  const src = (f: "openDays" | "posRevenue" | "discounts" | "offRevenue" | "cardShare") => {
    const of = ms.map((m) => m.sources?.[f] ?? "none");
    return of.includes("manual") ? "manual" : of.includes("kasa") ? "kasa" : "none";
  };
  return {
    month: M,
    openDays: 30,
    posRevenue,
    discounts: 0,
    offRevenue: 0,
    note: null,
    cardShare,
    sources: { openDays: src("openDays"), posRevenue: src("posRevenue"), discounts: src("discounts"), offRevenue: src("offRevenue"), cardShare: src("cardShare") },
    kasa: null,
    byBranch: parts,
  };
}

/** Tümü'nün ve her şubenin kendi görünümünün Gelir-gider POS komisyonu hücresi */
function sube(parts: Record<string, Month>, version?: number) {
  const cell = (ds: Dataset) => modelOf(ds, version).pnlMonth(M).cells.get("commission:pos")?.value ?? Number.NaN;
  const all = cell(withMonth(allMonth(parts)));
  const branch = Object.fromEntries(
    Object.entries(parts).map(([id, m]) => [id, cell(withMonth(m, [], { branchView: { id, name: RATES.find((r) => r.id === id)!.name, kind: "fiziksel" } }))]),
  );
  return { all, branch };
}

// ------------------------------------------------------------------ Fikstürler

interface Fikstur {
  ad: string;
  ds: Dataset;
  /** Satışlar komisyonunun Gelir-gider komisyonuyla tam eşit olduğu (kasa kartı olmayan) ay */
  kartsiz: boolean;
  byDay?: boolean;
}

const DAY_VAT: DayVat = { known: { days: 2, revenue: 16_000.5, base: 14_545.91, vat: 1_454.59 }, days: [20_000.55, 15_000.45] };
const ELLE: PnlEntry[] = [
  // Elle girilen değer olduğu gibi kalır: yarım kuruş altı (hücre ve toplam kuruşa yuvarlanmış sayar) ve kuruşlu bir tutar
  { month: M, rowKey: "fixed:1", amount: 80_000.123, note: "elle" },
  { month: M, rowKey: "commission:pos", amount: 5_000.5, note: "banka dekontu" },
];

const FIKSTURLER: Fikstur[] = [
  { ad: "kartsız tek şube", ds: withMonth(manualMonth(287_433.41, 0.8137)), kartsiz: true },
  {
    ad: "kartsız çok şube",
    ds: withMonth(allMonth({ tuzla: manualMonth(300_000.37, 0.9), marina: manualMonth(200_123.45, null) })),
    kartsiz: true,
  },
  {
    ad: "karışık (Marina kartlı, Tuzla kartsız)",
    ds: withMonth(allMonth({ marina: kasaMonth(190_500, 131_905.65, 12_400), tuzla: manualMonth(287_433.4, 0.8137) })),
    kartsiz: false,
  },
  { ad: "byDay olmayan ay (kasa ciro, gün dökümü yok)", ds: withMonth(kasaMonth(410_000.55, 248_317.35, 31_250)), kartsiz: false, byDay: false },
  { ad: "byDay olan ay (AsilPOS gün dökümü)", ds: withMonth(kasaMonth(410_000.55, 248_317.35, 31_250, { dayVat: DAY_VAT })), kartsiz: false, byDay: true },
  { ad: "elle girilmiş hücre (kartsız tek şube)", ds: withMonth(manualMonth(287_433.41, 0.8137), ELLE), kartsiz: true },
];

const FIXED_SECTION_KEYS = ["personel", "faturalar", "kira", "genel"] as const;
const ALL_SECTION_KEYS = [...FIXED_SECTION_KEYS, "komisyon"] as const;

/** Bir hücrenin ekrandaki değeri */
const valueOf = (model: Model, key: string) => model.pnlValue(model.pnlMonth(M), key).value ?? 0;

/** Sürüm 2'nin değişmezleri; ay modelden okunur. Hesaplanan hücre sayısını döner */
function degismezler(model: Model, ad: string): number {
  const pm = model.pnlMonth(M);
  const defs = model.pnlRowDefs([M]);
  let hesaplanan = 0;
  for (const [k, c] of pm.cells) {
    // 1. Her hesaplanan hücre en çok 2 ondalık (elle girilen değer olduğu gibi kalır, yuvarlanmaz)
    if (c.computed !== null) {
      assert.equal(kurus(c.computed), c.computed, `${ad}: ${k} hesaplanan ${c.computed} 2 ondalıktan fazla`);
      hesaplanan++;
    }
    if (!c.overridden && c.value !== null) assert.equal(kurus(c.value), c.value, `${ad}: ${k} değeri ${c.value} 2 ondalıktan fazla`);
  }
  const rows = (section: string) => defs.filter((d) => d.section === section && d.kind !== "total").map((d) => valueOf(model, d.key));
  // 2. Σ hücre = bölüm (tamsayı kuruşta tam eşitlik)
  assert.equal(sumKurus(rows("mal")), pm.purchases, `${ad}: Σ mal alımı hücreleri ≠ mal alımı`);
  for (const k of ALL_SECTION_KEYS) assert.equal(sumKurus(rows(k)), pm.sections[k], `${ad}: Σ ${k} hücreleri ≠ bölüm`);
  assert.equal(sumKurus([valueOf(model, "stock:opening"), valueOf(model, "stock:purchased"), -valueOf(model, "stock:closing")]), pm.cogs, `${ad}: devir + alınan − devreden ≠ mal maliyeti`);
  // 3. Σ bölüm = kâr
  const giderKurus = toKurus(pm.cogs) + ALL_SECTION_KEYS.reduce((a, k) => a + toKurus(pm.sections[k]), 0);
  assert.equal(toKurus(pm.expenses), giderKurus, `${ad}: giderler ≠ mal maliyeti + Σ bölüm`);
  assert.equal(toKurus(pm.revenueTotalNet ?? 0) - giderKurus, toKurus(pm.profit), `${ad}: kâr ≠ ciro − Σ bölüm`);
  for (const v of [pm.purchases, pm.cogs, pm.expenses, pm.profit, pm.revenueNet ?? 0, ...ALL_SECTION_KEYS.map((k) => pm.sections[k])]) {
    assert.equal(kurus(v), v, `${ad}: toplam ${v} 2 ondalıktan fazla`);
  }
  return hesaplanan;
}

/** Sürüm 1'de en az bir hesaplanan hücre 2 ondalıktan fazla (fikstür anlamlı: sürüm 2'nin farkı görünür) */
function altKurusluHucre(model: Model): string[] {
  return [...model.pnlMonth(M).cells].filter(([, c]) => c.computed !== null && Math.abs(c.computed * 100 - Math.round(c.computed * 100)) > 1e-6).map(([k]) => k);
}

test("sürüm 2: her fikstürde hücre ≤ 2 ondalık, Σ hücre = bölüm, Σ bölüm = kâr (tamsayı kuruşta tam eşitlik)", () => {
  for (const f of FIKSTURLER) {
    const m1 = modelOf(f.ds);
    assert.ok(altKurusluHucre(m1).length > 0, `${f.ad}: sürüm 1'de alt kuruşlu hücre yok, fikstür bir şey sınamıyor`);
    const n = degismezler(modelOf(f.ds, 2), f.ad);
    assert.ok(n >= 12, `${f.ad}: yalnız ${n} hesaplanan hücre`);
  }
});

test("sürüm 1'de aynı fikstürler 2 ondalıktan fazla hücre ve tutmayan toplam üretir (sürüm 2 bunu kapatır)", () => {
  const f = FIKSTURLER[0];
  const pm = modelOf(f.ds).pnlMonth(M);
  assert.ok(altKurusluHucre(modelOf(f.ds)).includes("commission:pos"));
  assert.notEqual(kurus(pm.sections.komisyon), pm.sections.komisyon, "sürüm 1 komisyon bölümü ham");
  // Sürüm 2: aynı ay, aynı veri, kuruş
  const pm2 = modelOf(f.ds, 2).pnlMonth(M);
  assert.equal(pm2.sections.komisyon, kurus(pm.sections.komisyon));
});

test("kartsız tek şube: komisyon = kurus(ciro × Ayarlar oranı × kartlı oran); Gelir-gider ve Satışlar aynı tutar, satırların toplamı tam o", () => {
  const ds = withMonth(manualMonth(287_433.41, 0.8137));
  const raw = 287_433.41 * ds.settings.komisyon * 0.8137;
  assert.notEqual(kurus(raw), raw, "ham tutar alt kuruşlu");
  const model = modelOf(ds, 2);
  const cell = model.pnlMonth(M).cells.get("commission:pos")!;
  assert.equal(cell.value, kurus(raw));
  const sales = model.monthSales(M);
  assert.equal(sales.commission, cell.value, "Satışlar komisyonu = Gelir-gider komisyonu");
  assert.equal(sumKurus(sales.lines.map((l) => l.commission)), sales.commission);
  for (const l of sales.lines) assert.equal(kurus(l.commission), l.commission, `${l.line.posName}: satır komisyonu kuruş`);
  // Pay ciro oranınadır: en büyük satırın payı en büyük
  const big = sales.lines.reduce((a, l) => (l.line.revenue > a.line.revenue ? l : a));
  assert.equal(Math.max(...sales.lines.map((l) => l.commission)), big.commission);
  // Sürüm 1'de iki sayfa bu aydan farklı rakam verir (komisyon ciro × oran × kartlı oran değil, satır cirosu × ...): eski davranış
  const old = modelOf(ds);
  assert.ok(Math.abs(old.monthSales(M).commission - old.pnlMonth(M).cells.get("commission:pos")!.value!) > 0.01, "sürüm 1: Satışlar ≠ Gelir-gider");
});

test("Satışlar komisyonu = Gelir-gider komisyonu: kartsız fikstürlerde tam eşitlik, kartlı ve karışıkta yarım kuruşun altında", () => {
  for (const f of FIKSTURLER) {
    const model = modelOf(f.ds, 2);
    const gelirGider = model.pnlMonth(M).cells.get("commission:pos")!.computed!;
    const satislar = model.monthSales(M).commission;
    if (f.kartsiz) assert.equal(satislar, gelirGider, f.ad);
    else assert.ok(ayniTutar(satislar, gelirGider), `${f.ad}: Satışlar ${satislar}, Gelir-gider ${gelirGider}`);
  }
});

test("elle yazılmış commission:pos hücresi Satışlar'a geçmez: Satışlar hesaplanan (Gelir-gider'in elle yazılmamış) tutarı gösterir (kartlı dalla aynı, belgelenmiş karar)", () => {
  const f = FIKSTURLER[5];
  const model = modelOf(f.ds, 2);
  const cell = model.pnlMonth(M).cells.get("commission:pos")!;
  assert.equal(cell.overridden, true);
  assert.equal(cell.value, 5_000.5, "Gelir-gider elle tutarı gösterir");
  // Satışlar elle tutarı izlemez; hesaplanan tutarın paylaşımıdır (tam eşitlik hesaplanan değerle)
  assert.notEqual(model.monthSales(M).commission, cell.value);
  assert.equal(model.monthSales(M).commission, cell.computed);
  assert.equal(sumKurus(model.monthSales(M).lines.map((l) => l.commission)), cell.computed);
});

/** Kartlı oranı elle yazılmış (kasa kartı yok, kartsız ay) ve satış listesi kasa raporlarından kısa olan süren ay (Aralık) */
function listeKisaKartsizAy() {
  const base: Dataset = { ...datasetFromSeed(seed), currentMonth: "2026-12", branchRates: RATES };
  const rows: TillRow[] = Array.from({ length: 20 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    zTotal: 2000,
    card: 1000,
    mealCard: 0,
    discounts: 0,
    offRevenue: 0,
    payments: 2000,
    branchId: "tuzla",
  }));
  const [dec] = tillMonths(rows, "2026-12-20", undefined, undefined, undefined, undefined, undefined, null);
  const [upto] = tillMonths(rows.filter((r) => r.date <= "2026-12-10"), "2026-12-10", "2026-12-01", undefined, undefined, "2026-12-01", undefined, null);
  const resolved = resolveMonth("2026-12", undefined, dec);
  // Kartlı oran Ay bilgisinde elle yazılmış: kasa kartı uygulanmaz, ay kartsız ay formülüyle
  const month: Month = { ...resolved, cardShare: 0.8, sources: { ...resolved.sources!, cardShare: "manual" } };
  const sept = base.salesLines.filter((l) => l.month === "2026-09");
  const ds: Dataset = {
    ...base,
    branchView: { id: "tuzla", name: "Tuzla", kind: "fiziksel" },
    salesLines: [...base.salesLines, { ...sept[0], id: 99001, month: "2026-12", revenue: 20_000, branchId: "tuzla" }],
    months: [...base.months, month],
    salesCoverage: [{ month: "2026-12", through: "2026-12-10", till: upto }],
  };
  const versions = versionRows("2026-12", 2);
  return createModel({ ...ds, settings: settingsAt(ds.settings, versions, "2026-12"), settingsBase: ds.settings, settingVersions: versions });
}

test("süren ayda satış listesi kasadan kısaysa kartsız dal ayın bütün komisyonunu listenin satırlarına bölmez: satır formülü (listenin cirosuyla orantılı) kalır", () => {
  const model = listeKisaKartsizAy();
  const D = "2026-12";
  assert.ok(model.listPeriod(D), "liste kasa raporlarından kısa");
  assert.equal(model.posCommission(D), null, "kasa kartı uygulanmıyor: kartsız ay");
  const pnl = model.pnlMonth(D).cells.get("commission:pos")!.value!;
  const st = model.settingsAt(D);
  const sales = model.monthSales(D);
  // Ayın bugüne kadarki ciro 40.000 (20 gün × 2.000), liste yalnız 20.000'lik: Satışlar listeyle orantılı, ayın tamamı değil
  assert.ok(pnl > 0);
  assert.equal(sales.commission, 20_000 * st.komisyon * model.cardShareOf(D).rate, "satır formülü (sürüm 1 yolu), yuvarlanmamış");
  assert.ok(sales.commission < pnl * 0.6, `Satışlar ${sales.commission} Gelir-gider ${pnl}: listenin payı, ayın yarısı kadar`);
  // Açıklama: ayın tamamının Gelir-gider tutarı paylaşıldığını söylemez
  assert.equal(model.salesCommissionIsPnl(D), false);
});

test("Satışlar ve Genel bakış komisyon açıklaması: sürüm 2 kartsız ayda Gelir-gider'in banka kartı payıyla (yemek kartı hariç); sürüm 1'de eski metin", () => {
  const ds = withMonth(kasaMonth(303_217.19, 251_113.37, 21_907.11, { manualRevenue: 321_500.43 }));
  const model = modelOf(ds, 2);
  assert.equal(model.salesCommissionIsPnl(M), true);
  const bank = model.bankShareOf(M).rate;
  assert.ok(bank < model.cardShareOf(M).rate, "yemek kartı payı ayrılıyor");
  const sub = (m: Model, on: boolean) =>
    salesBreakdowns(m.monthSales(M), m.settingsAt(M), M, m.cardShareOf(M).rate, m.salesPosCommission(M), on ? { bankShare: m.bankShareOf(M).rate } : null).revenue.flatMap((g) => g.rows).find((r) => r.key === "commission")?.sub ?? "";
  assert.match(sub(model, true), /Gelir-gider'in banka POS komisyonunun ciro payı \(kartsız ay: ciro × .* × banka kartı payı .*, yemek kartı hariç\)/);
  assert.doesNotMatch(sub(model, true), /yemek kartı dahil/);
  // Rakam metinle tutar: gösterilen komisyon ciro × oran × banka payı
  assert.equal(model.monthSales(M).commission, model.pnlMonth(M).cells.get("commission:pos")!.computed);
  // Sürüm 1: koşul yok, eski metin ve eski formül
  const m1 = modelOf(ds);
  assert.equal(m1.salesCommissionIsPnl(M), false);
  assert.match(sub(m1, false), /Ciro × kartlı satış/);
  assert.equal(salesPosSub(m1.salesPosCommission(M)), null);
});

test("ciro girilmemiş ayda Satışlar'ın satır formülü kuruşa yuvarlanıp paylaştırılır (Gelir-gider'in tutarı yok)", () => {
  const noRevenue: Month = { month: M, openDays: 30, posRevenue: null, discounts: 0, offRevenue: 0, note: null, cardShare: null, sources: { openDays: "manual", posRevenue: "none", discounts: "none", offRevenue: "none", cardShare: "none" }, kasa: null };
  const model = modelOf(withMonth(noRevenue), 2);
  const sales = model.monthSales(M);
  const st = model.settingsAt(M);
  const expected = kurus(sales.lines.reduce((a, l) => a + l.line.revenue * st.komisyon * st.kartOrani, 0));
  assert.ok(expected > 0);
  assert.equal(sales.commission, expected);
  assert.equal(model.pnlMonth(M).cells.get("commission:pos")!.value, 0, "ciro yok: Gelir-gider komisyonu 0");
});

test("Tümü = Σ şube, kuruşu kuruşuna: kartsız çok şube ve karışık ay (her şubenin görünümü kuruş)", () => {
  for (const parts of [
    { tuzla: manualMonth(300_000.37, 0.9), marina: manualMonth(200_123.45, null) },
    { marina: kasaMonth(190_500, 131_905.65, 12_400), tuzla: manualMonth(287_433.4, 0.8137) },
    { tuzla: manualMonth(333_333.33, 0.7777), marina: manualMonth(166_666.67, 0.7777) },
  ]) {
    const s = sube(parts, 2);
    for (const [id, v] of Object.entries(s.branch)) assert.equal(kurus(v), v, `${id}: şube görünümü kuruş`);
    assert.equal(s.all, sumKurus(Object.values(s.branch)), "Tümü = Σ şube");
    assert.equal(toKurus(s.all), Object.values(s.branch).reduce((a, v) => a + toKurus(v), 0), "tamsayı kuruşta");
    // Aynı ay Tümü'de motorun posCommission / kartsız ay toplamı da kuruş
    const model = modelOf(withMonth(allMonth(parts)), 2);
    assert.equal(model.pnlMonth(M).cells.get("commission:pos")!.value, s.all);
    const pc = model.posCommission(M);
    if (pc) {
      for (const p of pc.parts) assert.equal(kurus(p.amount), p.amount, `${p.branchId}: parça kuruş`);
      assert.equal(pc.amount, sumKurus(pc.parts.map((p) => p.amount)));
    }
  }
  // Sürüm 1'de aynı şubeler ham toplanır (Tümü'nün kuruşu Σ şubenin kuruşuyla tutar, kendisi 2 ondalıktan fazla)
  const old = sube({ tuzla: manualMonth(300_000.37, 0.9), marina: manualMonth(200_123.45, null) });
  assert.notEqual(kurus(old.all), old.all);
});

test("elle girilen hücre olduğu gibi kalır, hesaplanan yanında kuruş; toplam elle tutarı kuruşa yuvarlanmış sayar", () => {
  const model = modelOf(FIKSTURLER[5].ds, 2);
  const pm = model.pnlMonth(M);
  const fixed = pm.cells.get("fixed:1")!;
  assert.equal(fixed.overridden, true);
  assert.equal(fixed.value, 80_000.123, "elle girilen aynen");
  assert.equal(fixed.computed, kurus(fixed.computed!), "hesaplanan kuruş");
  const pos = pm.cells.get("commission:pos")!;
  assert.equal(pos.value, 5_000.5);
  assert.equal(pos.computed, model.posCommission(M)?.amount ?? kurus(287_433.41 * model.settingsAt(M).komisyon * 0.8137));
  // Bölüm: elle tutar toKurus ile sayılır (80.000,123 → 80.000,12)
  assert.equal(pm.sections.komisyon, sumKurus([5_000.5, ...[...pm.cells].filter(([k]) => k.startsWith("commission:") && k !== "commission:pos").map(([, c]) => c.value ?? 0)]));
  degismezler(model, "elle hücre");
  // Sürüm 1 aynı elle hücreyi aynı tutmuştur
  assert.equal(modelOf(FIKSTURLER[5].ds).pnlMonth(M).cells.get("fixed:1")!.value, 80_000.123);
});

test("ciro KDV hariç kuruş, KDV = ciro − net: byDay olmayan dalda da (sürüm 1'de byDay olmayan dal ham)", () => {
  for (const f of FIKSTURLER.filter((x) => x.byDay !== undefined)) {
    const model = modelOf(f.ds, 2);
    const pn = model.posNet(M)!;
    assert.equal(pn.byDay, f.byDay, f.ad);
    assert.equal(kurus(pn.net), pn.net, `${f.ad}: net kuruş`);
    assert.equal(kurus(pn.vat), pn.vat, `${f.ad}: KDV kuruş`);
    const revenue = model.pnlMonth(M).revenue!;
    assert.equal(toKurus(pn.net) + toKurus(pn.vat), toKurus(revenue), `${f.ad}: net + KDV = ciro`);
    assert.equal(model.pnlMonth(M).revenueNet, pn.net);
  }
  const f1 = FIKSTURLER[3];
  const old = modelOf(f1.ds).posNet(M)!;
  assert.notEqual(kurus(old.net), old.net, "sürüm 1 byDay olmayan dal ham");
  // Başlangıç verisinin ayları (ciro elle) da: net kuruş, net + KDV ciroyu tutar
  const ds = baseDs();
  const m2 = modelOf(ds, 2, "2026-07");
  for (const ay of ["2026-07", "2026-08", "2026-09", "2026-10"]) {
    const p = m2.posNet(ay)!;
    assert.equal(kurus(p.net), p.net, ay);
    assert.equal(toKurus(p.net) + toKurus(p.vat), toKurus(m2.pnlMonth(ay).revenue!), ay);
  }
});

test("kasadan gelen pay tutarlardan türetilir (Σ banka ÷ Σ ciro, 4 ondalığa yuvarlanmaz); elle yazılan oran aynen", () => {
  // Ciro elle, kartlı oran kasadan: kartsız ay formülü, pay kasa tutarlarından
  const till = { card: 251_113.37, mealCard: 21_907.11, posRevenue: 303_217.19 };
  const ds = withMonth(kasaMonth(till.posRevenue, till.card, till.mealCard, { manualRevenue: 321_500.43 }));
  const m1 = modelOf(ds);
  const m2 = modelOf(ds, 2);
  const exactBank = till.card / till.posRevenue;
  const exactCard = (till.card + till.mealCard) / till.posRevenue;
  // Sürüm 1: 4 ondalığa yuvarlanmış pay
  assert.equal(m1.bankShareOf(M).rate, Math.round(exactBank * 10_000) / 10_000);
  assert.equal(m1.cardShareOf(M).rate, Math.round(exactCard * 10_000) / 10_000);
  // Sürüm 2: tutardan, yuvarlanmadan
  assert.equal(m2.bankShareOf(M).rate, exactBank);
  assert.equal(m2.cardShareOf(M).rate, exactCard);
  assert.ok(Math.abs(m2.bankShareOf(M).meal! - till.mealCard / till.posRevenue) < 1e-12);
  assert.notEqual(m2.bankShareOf(M).rate, m1.bankShareOf(M).rate);
  // Komisyon: ciro × oran × tam pay, kuruşa
  const k = m2.settingsAt(M).komisyon;
  assert.equal(m2.pnlMonth(M).cells.get("commission:pos")!.value, kurus(321_500.43 * k * exactBank));
  assert.equal(m2.posCommission(M), null, "kasa kartı uygulanmıyor (ciro elle)");
  // Etki sınırı: ±%0,005 pay × ciro × oran (+ kuruş yuvarlaması). Bu hücre başına yarım kuruş sınırının (FIKSTURLER testi)
  // BİLİNÇLİ istisnasıdır: sürüm 1'in 4 ondalıklı payı ile tam pay arasındaki fark, yüksek cirolu elle yazılmış kartsız
  // ayda komisyonu birkaç on kuruş oynatabilir (321.500 ₺ × %2 × 0,00005 ≈ 0,32 ₺); sürüm notu ve Ayarlar kartı bunu söyler
  const fark = Math.abs(m2.pnlMonth(M).cells.get("commission:pos")!.value! - m1.pnlMonth(M).cells.get("commission:pos")!.value!);
  assert.ok(fark <= 321_500.43 * k * 0.00005 + 0.005 + 1e-9, `pay etkisi ${fark}`);
  // Elle yazılan oran (kasa tutarı olmadan ya da kasa varken) olduğu gibi: cardShareOf aynen
  const elle = withMonth({ ...manualMonth(287_433.41, 0.8137), kasa: kasaMonth(till.posRevenue, till.card, till.mealCard).kasa });
  assert.equal(modelOf(elle, 2).cardShareOf(M).rate, 0.8137);
  assert.equal(modelOf(elle, 2).cardShareOf(M).source, "manual");
  // Elle oran: yemek kartı payı tutardan düşülür, sonuç 4 ondalığa yuvarlanmaz
  const e2 = modelOf(elle, 2).bankShareOf(M);
  assert.ok(Math.abs(e2.rate - (0.8137 - till.mealCard / till.posRevenue)) < 1e-12);
  assert.notEqual(e2.rate, kurus(e2.rate * 10_000) / 10_000, "4 ondalığa yuvarlanmamış");
  assert.equal(modelOf(elle).bankShareOf(M).rate, Math.round((0.8137 - Math.round((till.mealCard / till.posRevenue) * 10_000) / 10_000) * 10_000) / 10_000);
  // Kasa tutarı olmayan eski kayıt (card yok): kayıtlı pay
  const eski = withMonth(kasaMonth(till.posRevenue, till.card, till.mealCard, { manualRevenue: 321_500.43 }));
  const tillOnly = eski.months.find((x) => x.month === M)!.kasa!.till as unknown as Record<string, unknown>;
  delete tillOnly.card;
  delete tillOnly.mealCard;
  assert.equal(modelOf(eski, 2).bankShareOf(M).rate, Math.round(exactBank * 10_000) / 10_000, "tutar yoksa kayıtlı pay geçer");
});

test("sınır: aynı ay sürüm 2 ile sürüm 1 arasında |fark| < 0,005 × hücre sayısı (hücre başına en çok yarım kuruş)", () => {
  for (const f of FIKSTURLER) {
    const p1 = modelOf(f.ds).pnlMonth(M);
    const p2 = modelOf(f.ds, 2).pnlMonth(M);
    const n = p2.cells.size + 1;
    let en = 0;
    for (const [k, c2] of p2.cells) {
      const c1 = p1.cells.get(k);
      if (!c1 || c1.value === null || c2.value === null) continue;
      const d = Math.abs(c2.value - c1.value);
      en = Math.max(en, d);
      assert.ok(d <= 0.005 + 1e-9, `${f.ad}: ${k} farkı ${d}`);
    }
    for (const k of ALL_SECTION_KEYS) assert.ok(Math.abs(p2.sections[k] - p1.sections[k]) < 0.005 * n, `${f.ad}: ${k} bölümü`);
    assert.ok(Math.abs(p2.purchases - p1.purchases) < 0.005 * n);
    assert.ok(Math.abs(p2.expenses - p1.expenses) < 0.005 * n, `${f.ad}: giderler`);
    assert.ok(Math.abs(p2.profit - p1.profit) < 0.005 * n, `${f.ad}: kâr ${p2.profit - p1.profit}`);
    assert.ok(Math.abs((p2.revenueNet ?? 0) - (p1.revenueNet ?? 0)) <= 0.005 + 1e-9, `${f.ad}: ciro KDV hariç`);
    assert.ok(en > 0, `${f.ad}: hiçbir hücre değişmedi, fikstür bir şey sınamıyor`);
  }
});

test("çalışma kitabı: Gelir-Gider sekmesinin ay hücresi ekrandaki (pnlValue) değerle aynı; yıl sütunu hücrelerin kayan nokta toplamı (11c'ye kalır)", async () => {
  const extras = { investments: seed.investments.map(investmentSeed), findings: seed.findings, now: new Date("2027-02-10T10:00:00Z") };
  for (const f of [FIKSTURLER[0], FIKSTURLER[2], FIKSTURLER[4], FIKSTURLER[5]]) {
    const model = modelOf(f.ds, 2);
    const wb = buildWorkbook(model, M, extras);
    const ws = wb.getWorksheet("Gelir-Gider 2026");
    assert.ok(ws, "Gelir-Gider sekmesi");
    // Sütunlar: A bölüm, B ad, C..N Ocak..Aralık, O yıl; Eylül = 11
    const col = 2 + Number(M.slice(5)) + 0;
    const start = (() => {
      for (let r = 1; r <= ws!.rowCount; r++) if (ws!.getRow(r).getCell(2).value === "AÇIK GÜN SAYISI") return r + 1;
      throw new Error("AÇIK GÜN SAYISI satırı yok");
    })();
    const defs = model.pnlRowDefs(Array.from({ length: 12 }, (_, i) => `${M.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`));
    const pm = model.pnlMonth(M);
    const rows: ExcelJS.Row[] = [];
    for (let r = start; r <= ws!.rowCount; r++) if (ws!.getRow(r).getCell(2).value) rows.push(ws!.getRow(r));
    assert.equal(rows.length, defs.length, `${f.ad}: satır sayısı`);
    let karsilastirilan = 0;
    defs.forEach((d, i) => {
      const ekran = model.pnlValue(pm, d.key).value;
      const hucre = rows[i].getCell(col).value;
      if (ekran === null) assert.ok(hucre === null || hucre === undefined, `${f.ad}: ${d.key} ekranda boş, kitapta ${String(hucre)}`);
      else {
        assert.equal(hucre, ekran, `${f.ad}: ${d.key} kitap ${String(hucre)} ≠ ekran ${ekran}`);
        karsilastirilan++;
      }
    });
    assert.ok(karsilastirilan > 20, `${f.ad}: yalnız ${karsilastirilan} hücre karşılaştırıldı`);
    // Kâr satırı kitapta ve ekranda sürüm 2'nin kuruşu
    const profitRow = rows[defs.findIndex((d) => d.key === "profit")];
    assert.equal(profitRow.getCell(col).value, pm.profit);
    assert.equal(kurus(pm.profit), pm.profit);
  }
});

test("zincir: stok, devir ve maliyet oranı her sürümde ham; yuvarlama yalnız Gelir-gider çıktısında", () => {
  const ds0 = baseDs();
  // Alt kuruşlu sayım değeri veren sayımlar: Ağustos ve Eylül (devir zinciri: Ağustos'un devreden malı Eylül'ün açılışı)
  const counts: StockCount[] = ["2026-08", "2026-09"].flatMap((month, k) => ds0.ingredients.slice(0, 7).map((i, j) => ({ month, ingredientId: i.id, qty: 2.3457 + j * 1.1113 + k * 0.7771 })));
  const ds: Dataset = { ...ds0, stockCounts: counts };
  const ayYol = ["2026-07", "2026-08", "2026-09", "2026-10"];
  const m1 = modelOf(ds);
  const m2 = modelOf(ds, 2, "2026-07");
  const zincir = (m: Model, ay: string) => ({
    closing: m.closingStock(ay),
    sheet: m.stockSheet(ay).total,
    cons: m.cogsConsumption(ay),
    sales: (({ lines, avgCostRatio, matchedNet, matchedCost, net, cost }) => ({ avgCostRatio, matchedNet, matchedCost, net, cost, lines: lines.map((l) => [l.net, l.cost, l.unitCost, l.line.revenue]) }))(m.monthSales(ay)),
    online: m.onlineMonth(ay),
  });
  for (const ay of ayYol) assert.equal(JSON.stringify(zincir(m2, ay)), JSON.stringify(zincir(m1, ay)), `${ay}: ara değer sürümle değişti`);
  // Sayım değeri gerçekten alt kuruşlu: yuvarlama sızsaydı fark görünürdü
  const ham = m1.closingStock("2026-08").value;
  assert.ok(ham > 0 && kurus(ham) !== ham, `ham devir ${ham} alt kuruşlu olmalı`);
  assert.equal(m2.closingStock("2026-08").value, ham);
  // Gelir-gider çıktısı sürüm 2'de kuruş, kaynağı ham akıştan: açılış = kurus(önceki ayın ham devri); devreden = kurus(ham)
  const p2 = m2.pnlMonth("2026-09");
  assert.equal(p2.cells.get("stock:opening")!.value, kurus(ham));
  assert.equal(p2.cells.get("stock:closing")!.value, kurus(m2.closingStock("2026-09").value));
  assert.equal(p2.countClosing, m1.pnlMonth("2026-09").countClosing, "pnlMonth'un ham sayım değeri aynı");
  assert.equal(m1.pnlMonth("2026-09").cells.get("stock:opening")!.value, ham, "sürüm 1: açılış ham");
  // Sürüm 2'de devir kuruş hücrelerinden: mal maliyeti = açılış + alınan − devreden tamsayı kuruşta
  degismezler(modelOf(withMonth(manualMonth(287_433.41, 0.8137), [], { stockCounts: counts }), 2), "zincirli fikstür");
});

// ------------------------------------------------------------------ Sürüm 1 aylar bugünkü yolda

/** Map'leri sıralı listeye çevirerek serileştirir */
const ser = (x: unknown) => JSON.stringify(x, (_k, val) => (val instanceof Map ? [...val.entries()].sort(([a], [b]) => String(a).localeCompare(String(b))) : val));

test("sürüm 1 aylar aynen: sürüm 2 M ayından açılınca öncesi (ve hiç sürüm satırı olmayan model) bit düzeyinde aynı", () => {
  for (const f of FIKSTURLER) {
    const plain = modelOf(f.ds);
    // Sürüm satırları var ama M'den sonra (2026-12): M ve öncesi sürüm 1
    const later = modelOf(f.ds, 2, "2026-12");
    // Açık 1 sürümü satırı da bir şey değiştirmez
    const explicit = modelOf(f.ds, 1);
    for (const ay of ["2026-07", "2026-08", M, "2026-10"]) {
      const a = plain.pnlMonth(ay);
      assert.equal(ser({ ...later.pnlMonth(ay), cells: [...later.pnlMonth(ay).cells] }), ser({ ...a, cells: [...a.cells] }), `${f.ad} ${ay} (sürüm 2, sonraki ay)`);
      assert.equal(ser({ ...explicit.pnlMonth(ay), cells: [...explicit.pnlMonth(ay).cells] }), ser({ ...a, cells: [...a.cells] }), `${f.ad} ${ay} (açık sürüm 1)`);
      assert.equal(ser(later.monthSales(ay)), ser(plain.monthSales(ay)), `${f.ad} ${ay} Satışlar`);
      assert.equal(ser(later.posNet(ay)), ser(plain.posNet(ay)), `${f.ad} ${ay} ciro KDV`);
    }
  }
});

test("sürümde ay ay: M'den önceki ay sürüm 1 (ham), M ve sonrası sürüm 2 (kuruş); sürüm 3 de sürüm 2'nin kuralını taşır", () => {
  const ds = withMonth(manualMonth(287_433.41, 0.8137));
  const m = modelOf(ds, 2, "2026-09");
  assert.equal(m.hesapSurumuAt("2026-08"), 1);
  assert.equal(m.hesapSurumuAt(M), 2);
  const aug = m.pnlMonth("2026-08");
  assert.notEqual(kurus(aug.profit), aug.profit, "Ağustos (sürüm 1) ham");
  assert.equal(kurus(m.pnlMonth(M).profit), m.pnlMonth(M).profit, "Eylül (sürüm 2) kuruş");
  const m3 = modelOf(ds, 3, "2026-09");
  assert.equal(ser({ ...m3.pnlMonth(M), cells: [...m3.pnlMonth(M).cells] }), ser({ ...m.pnlMonth(M), cells: [...m.pnlMonth(M).cells] }));
});

test("sürüm 1'de Satışlar'ın kartsız ay komisyonu bugünkü satır formülü (ham), kuruşa paylaştırılmaz", () => {
  const ds = withMonth(manualMonth(287_433.41, 0.8137));
  const model = modelOf(ds);
  const st = model.settingsAt(M);
  const sales = model.monthSales(M);
  for (const l of sales.lines) assert.equal(l.commission, l.line.revenue * st.komisyon * 0.8137);
  assert.equal(sales.commission, sales.lines.reduce((a, l) => a + l.commission, 0));
});
