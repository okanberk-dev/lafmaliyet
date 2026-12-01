// Hesap kuralı sürümü 2'nin (EX1 PR 9) fikstürleri: kartsız tek şube, kartsız çok şube, karışık (bir şube kartlı), byDay
// olan ve olmayan ay, elle girilmiş hücre. tests/tek-kurus-surum2.test.ts (motor) ve tests/paket-kitap-yuvarlama.test.ts
// (çalışma kitabı ve muhasebe paketi, EX1 PR 11c) birlikte kullanır: iki test aynı fikstürde sınanır.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createModel, type Model } from "../../src/lib/calc/engine";
import type { Dataset, Month, PnlEntry, TillMonth } from "../../src/lib/calc/types";
import { BASE_MONTH, CALC_VERSION_KEY, settingsAt, type SettingVersion } from "../../src/lib/month-settings";
import { datasetFromSeed, type SeedData } from "../fixtures/baslangic";

export const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "..", "fixtures/baslangic/veri.json"), "utf8"));
/** Sınanan ay: başlangıç verisinde Satışlar listesi olan ay (Satışlar komisyonu da sınanır) */
export const M = "2026-09";
export const NOW = "2027-02";

/** Şubelerin POS oranları BİLEREK farklı; Ayarlar'daki genel oran ikisinden de farklı */
export const RATES: NonNullable<Dataset["branchRates"]> = [
  { id: "tuzla", name: "Tuzla", posRate: 0.0185 },
  { id: "marina", name: "Marina", posRate: 0.0229 },
];

export const versionRows = (from: string, version: number): SettingVersion[] => [
  { key: CALC_VERSION_KEY, branchId: "", fromMonth: BASE_MONTH, value: 1 },
  { key: CALC_VERSION_KEY, branchId: "", fromMonth: from, value: version },
];

/** `version` verilmezse sürüm satırı yok (her ay sürüm 1, bugünkü yol); verilirse M ayından itibaren o sürüm */
export function modelOf(ds: Dataset, version?: number, from = M): Model {
  if (version === undefined) return createModel(ds);
  const versions = versionRows(from, version);
  return createModel({ ...ds, settings: settingsAt(ds.settings, versions, NOW), settingsBase: ds.settings, settingVersions: versions });
}

export const baseDs = (): Dataset => ({ ...datasetFromSeed(seed), currentMonth: NOW, branchRates: RATES });
export const withMonth = (m: Month, entries: PnlEntry[] = [], extra: Partial<Dataset> = {}): Dataset => {
  const ds = baseDs();
  return { ...ds, months: [...ds.months.filter((x) => x.month !== M), m], pnlEntries: [...ds.pnlEntries.filter((e) => e.month !== M), ...entries], ...extra };
};

export type DayVat = NonNullable<TillMonth["dayVat"]>;
export interface KasaSecenek {
  dayVat?: DayVat;
  /** Ciro kasadan değil elle yazılmış (kasa kartı uygulanmaz, kartsız ay formülü); kartlı oran kasadan */
  manualRevenue?: number;
}
/** Kasa raporlarından gelen ay: ciro, banka kartı ve yemek kartı kasadan (kartlı oran elle yazılmamış) */
export function kasaMonth(posRevenue: number, card: number, mealCard: number, opt: KasaSecenek = {}): Month {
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
export function manualMonth(posRevenue: number, cardShare: number | null): Month {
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
export function allMonth(parts: Record<string, Month>): Month {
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
export function sube(parts: Record<string, Month>, version?: number) {
  const cell = (ds: Dataset) => modelOf(ds, version).pnlMonth(M).cells.get("commission:pos")?.value ?? Number.NaN;
  const all = cell(withMonth(allMonth(parts)));
  const branch = Object.fromEntries(
    Object.entries(parts).map(([id, m]) => [id, cell(withMonth(m, [], { branchView: { id, name: RATES.find((r) => r.id === id)!.name, kind: "fiziksel" } }))]),
  );
  return { all, branch };
}

// ------------------------------------------------------------------ Fikstürler

export interface Fikstur {
  ad: string;
  ds: Dataset;
  /** Satışlar komisyonunun Gelir-gider komisyonuyla tam eşit olduğu (kasa kartı olmayan) ay */
  kartsiz: boolean;
  byDay?: boolean;
}

export const DAY_VAT: DayVat = { known: { days: 2, revenue: 16_000.5, base: 14_545.91, vat: 1_454.59 }, days: [20_000.55, 15_000.45] };
export const ELLE: PnlEntry[] = [
  // Elle girilen değer olduğu gibi kalır: yarım kuruş altı (hücre ve toplam kuruşa yuvarlanmış sayar) ve kuruşlu bir tutar
  { month: M, rowKey: "fixed:1", amount: 80_000.123, note: "elle" },
  { month: M, rowKey: "commission:pos", amount: 5_000.5, note: "banka dekontu" },
];

export const FIKSTURLER: Fikstur[] = [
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
