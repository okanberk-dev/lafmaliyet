/**
 * Ayarlar sayfasının kendisi ve ayar formu uydurma verilerle: sayfanın kartları, form, kategoriler, işlem geçmişi, bordro,
 * şirket tipi, görünüm, bölüm gezinmesi ve metin üreten işlevler (tests/dil-ayarlar-form.test.ts). Sunucunun okumaları ve
 * eylemler taklit; öbür kartların (kapanış, işler, asistan …) yerinde işaret durur, onların kendi testi var.
 */

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type FunctionComponent, type ReactNode } from "react";

import type { ActivityRow } from "../../src/lib/islem-gecmisi";
import type { BranchRow } from "../../src/lib/branches";
import type { Settings } from "../../src/lib/calc/types";
import type { Dil } from "../../src/lib/dil";
import { datasetFromSeed, type SeedData } from "../fixtures/baslangic";

import { sahteOrtam } from "./kanca-sahnesi";
import { dildeCiz } from "./kullanici-cizimleri";
import { bildirimler, eylemTaklidi, koy, RET, SUBELER as ORTAK_SUBELER, TAMAM, type Olay, type Parca } from "./sube-cizimleri";
import { coz } from "./sunucu-cizimi";

const require = createRequire(import.meta.url);
const PANEL = "../../src/app/panel/ayarlar";
const YOL = "/panel/ayarlar";

// ---------------------------------------------------------------- Taklitler

let istekDil: Dil = "tr";
let dunya: Dunya = { me: {} } as Dunya;
/** Öbür kartlara giden prop'lar, kartın adıyla */
export const kartProplari: Record<string, Record<string, unknown>> = {};
/** Son bildirimin düğmesi ("Geri al") */
export let sonEylem: { label: string; onClick: () => Promise<unknown> } | null = null;

const isaret = (dosya: string, ...adlar: string[]) =>
  koy(`${PANEL}/${dosya}`, Object.fromEntries(adlar.map((ad) => [ad, (props: Record<string, unknown>) => ((kartProplari[ad] = props), createElement("i", { "data-kart": ad }))])));

function bildirimler_taklidi(): void {
  type Ek = { description?: string; action?: typeof sonEylem };
  const bildir = (tur: string) => (metin: string, ek?: Ek) => {
    sonEylem = ek?.action ?? null;
    bildirimler.push({ tur, metin, ...(ek?.description ? { aciklama: ek.description } : {}), ...(ek?.action ? { dugme: ek.action.label } : {}) } as never);
  };
  koy("sonner", { toast: Object.assign(bildir("bilgi"), { success: bildir("success"), error: bildir("error"), warning: bildir("warning") }), Toaster: () => null });
}

/** Ekran modüllerinden önce çağrılır */
export function ayarlarTaklitleri(): void {
  require.extensions[".css"] = (m) => void (m.exports = {});
  (SearchParamsContext as unknown as { _currentValue: unknown })._currentValue = new URLSearchParams();
  (globalThis as Record<string, unknown>).requestAnimationFrame = () => 0;
  koy("server-only", {});
  koy("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
  bildirimler_taklidi();
  eylemTaklidi("../../src/server/actions/products", ["saveCategories", "deleteCategory"]);
  eylemTaklidi("../../src/server/actions/settings", ["saveSettings", "restoreSettingChanges"]);
  eylemTaklidi("../../src/server/actions/payroll-settings", ["savePayrollSettings"]);
  eylemTaklidi("../../src/server/actions/sirket-tipi", ["saveCompanyType"]);

  isaret("backfill-card", "BackfillCard");
  isaret("calc-version-card", "CalcVersionCard");
  isaret("database-card", "DatabaseCard");
  isaret("errors-card", "ErrorLogCard");
  isaret("ingredient-lists-card", "IngredientListCards");
  isaret("invoice-categories-card", "InvoiceCategoriesCard");
  isaret("jobs-card", "JobsCard");
  isaret("package-card", "PackageCard");
  isaret("period-card", "ClosedPeriodCard");
  isaret("photo-card", "PhotoReadingCard");
  isaret("month-history", "MonthChangesCard");
  isaret("stock-valuation", "StockValuationCard");
  isaret("asistan-card", "AsistanCard");
  isaret("asilpos-card", "AsilposCard");
  isaret("gecis-gunu-yolu", "GecisGunuYolu");
  isaret("backup-client", "BackupDownload", "StoredBackupList");
  isaret("site-links-test", "SiteLinksTest");
  isaret("older-activity", "OlderActivity");

  const gecir = ({ children }: { children: ReactNode }) => children;
  koy("../../src/components/panel/tip-kapisi", { EkranBasligi: gecir, EkranKapisi: gecir });
  koy("../../src/server/dil", { istekDili: async () => istekDil, sayfaBasligi: async (f: (dil: Dil) => string) => ({ title: f(istekDil) }) });
  koy("../../src/server/auth/dal", { requireAdmin: async () => dunya.me });
  koy("../../src/server/auth/tokens", { appUrl: () => "https://panel.ornek.com" });
  koy("../../src/server/site-link", { siteLinkSecret: () => (dunya.site ? "x" : null), siteUrl: () => "https://ornek.com" });
  koy("../../src/server/branch-scope", {
    areaScope: async () => "hepsi",
    branchWhereWithShared: () => undefined,
    currentBranchScope: async () => dunya.scope,
    selectedBranchRow: async () => dunya.branches.find((b) => b.id === dunya.scope) ?? null,
  });
  koy("../../src/server/branches", { listBranches: async () => dunya.branches });
  koy("../../src/server/branch-settings", { settingLinks: async () => dunya.links ?? [] });
  koy("../../src/server/kapsam-kosulu", {
    kapsamliKisiOf: () => (dunya.me.subeKapsami ? dunya.me : null),
    satirGorunur: () => true,
    ayarBagiMetni: (mode: never, branches: never, dil?: Dil) => (require("../../src/lib/branch-settings/rules") as typeof import("../../src/lib/branch-settings/rules")).settingModeText(mode, branches, dil),
  });
  koy("../../src/server/backup/state", { loadBackupInfo: async () => (dunya.yedek === undefined ? Promise.reject(new Error("okunamadı")) : dunya.yedek) });
  koy("../../src/server/backup/auto", {
    loadAutoBackupInfo: async (now = new Date(), dil?: Dil) => {
      const { autoBackupStatus } = require("../../src/lib/backup/auto") as typeof import("../../src/lib/backup/auto");
      const o = dunya.otoYedek;
      if (!o) throw new Error("okunamadı");
      return { available: o.available, items: o.items, status: (autoBackupStatus as (i: object, dil?: Dil) => object)({ ...o, now }, dil) };
    },
  });
  koy("../../src/server/data/bordro", { loadPayrollSettings: async () => ({ periodStart: "2026-06-25", minWageSupport: false, overrides: {} }) });
  koy("../../src/server/data/vergi", { loadSirketAyari: async () => ({ companyType: "limited", firstActivity: "ilk", foundedYear: 2026 }) });
  koy("../../src/server/data/islem-gecmisi", { islemHesaplari: async () => [], islemKosulu: () => undefined });
  koy("../../src/server/data/dataset", { loadModel: async () => model() });
  koy("../../src/server/month-settings-view", { loadEffectiveMonths: async () => AYLAR, monthChangeRows: () => [], monthValuesOf: () => ({}) });
  const zincir = (sonuc: unknown) => {
    const z: Record<string, unknown> = { then: (f: (v: unknown) => unknown, r: (e: unknown) => unknown) => Promise.resolve(sonuc).then(f, r) };
    for (const ad of ["from", "where", "orderBy", "limit"]) z[ad] = () => z;
    return z;
  };
  koy("../../src/server/db", { getDb: () => ({ select: (alan?: object) => zincir(alan ? [{ n: dunya.subesiz ?? 0 }] : (dunya.kayitlar ?? [])) }), schema: require("../../src/server/db/schema") });
  const esitle = async () => ({ status: "ok" });
  const site = (ad: "karaoke" | "menu" | "orders" | "sales") => async () => dunya.site?.[ad] ?? BAGSIZ;
  koy("../../src/server/karaoke/sync", { readSyncState: site("karaoke"), syncKaraoke: esitle });
  koy("../../src/server/site-menu/sync", { readMenuSyncState: site("menu"), syncSiteMenu: esitle });
  koy("../../src/server/site-orders/sync", { readOrdersState: site("orders"), syncSiteOrders: esitle });
  koy("../../src/server/site-sales/sync", { readSalesState: site("sales"), syncSiteSales: esitle });
}

// ---------------------------------------------------------------- Uydurma veri

const BUGUN = "2026-11-25";
const AN = "2026-11-24T20:30:00.000Z";
const AYLAR = { months: ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01"], current: "2026-11", closed: ["2026-09"] };

let hazirModel: import("../../src/lib/calc/engine").Model | null = null;
/** Başlangıç verisinin modeli; ürün, kategori ve malzeme adları uydurma */
function model(): import("../../src/lib/calc/engine").Model {
  if (hazirModel) return hazirModel;
  const { createModel } = require("../../src/lib/calc/engine") as typeof import("../../src/lib/calc/engine");
  const veri: SeedData = JSON.parse(readFileSync(join(__dirname, "../fixtures/baslangic/veri.json"), "utf8"));
  const ds = datasetFromSeed(veri);
  return (hazirModel = createModel({
    ...ds,
    currentMonth: "2026-11",
    products: ds.products.map((p) => ({ ...p, name: `Item ${p.id}`, size: p.size ? "M" : p.size })),
    categories: ds.categories.map((c) => ({ ...c, name: `Group ${c.id}` })),
  }));
}
export const ayarlar = (x: Partial<Settings> = {}): Settings => ({ ...model().settings, ...x });

interface Dunya {
  me: { id: number; role: "admin"; name: string; email: string; subeKapsami?: string[]; anaIsletme?: boolean };
  scope: string;
  branches: BranchRow[];
  links?: object[];
  /** undefined: okunamadı */
  yedek?: { last: object | null; uploads: { count: number; bytes: number } };
  otoYedek?: { available: boolean; state: object; items: { name: string; at: string; bytes: number }[] };
  site?: Partial<Record<"karaoke" | "menu" | "orders" | "sales", object>>;
  kayitlar?: ActivityRow[];
  subesiz?: number;
}
const BEN = { id: 1, role: "admin" as const, name: "Person One", email: "one@ornek.com" };
const SUBELER = ORTAK_SUBELER.map((b) => ({ ...b, createdAt: null }) as unknown as BranchRow);
const KAFELER = SUBELER.slice(0, 2);
const BAGSIZ = { lastOkAt: null, lastTryAt: null, lastPullAt: null, lastPingAt: null, lastError: null, missedPingAt: null };
const saglam = { ...BAGSIZ, lastOkAt: AN, lastTryAt: AN, lastPullAt: AN, lastPingAt: AN };
/** Kaydı Türkçe duran bilinen bir site hatası */
const HATALI = { ...saglam, lastOkAt: "2026-11-20T06:00:00.000Z", lastTryAt: "2026-11-25T06:20:00.000Z", lastPullAt: "2026-11-25T06:20:00.000Z", lastError: "Site 8 saniyede yanıt vermedi" };
const SON_YEDEK = { at: "2026-11-12T06:15:00.000Z", by: "Person Two", bytes: 1_250_000, rows: 4312, tables: 41, documents: false, docCount: 0 };
const OTO = [{ name: "a", at: "2026-11-25T05:12:00.000Z", bytes: 1_250_000 }, { name: "b", at: "2026-11-18T05:12:00.000Z", bytes: 900 }];
const BOS_DURUM = { lastAttemptAt: null, lastError: null, lastOk: null };
const kayit = (id: number, x: Partial<ActivityRow> = {}): ActivityRow => ({ id, at: new Date("2026-11-25T06:00:00.000Z"), userName: "Person Two", userId: 2, via: null, action: "Ayarlar", detail: "Satış KDV: %10 → %20", branchId: null, ...x });
const GECMIS = [kayit(3), kayit(2, { at: new Date("2026-11-24T06:00:00.000Z"), userName: null, userId: null, action: "Otomatik yedek alındı", detail: null }), kayit(1, { at: new Date("2026-11-02T06:00:00.000Z"), action: "Fatura eklendi", branchId: "tuzla" })];

/** Sayfanın durumları */
export const SAYFALAR: Record<string, Dunya> = {
  "bütün şubeler": {
    me: BEN, scope: "hepsi", branches: KAFELER, kayitlar: GECMIS,
    links: [{ branchId: "marina", grp: "kasa.rapor", sameAs: "tuzla" }],
    yedek: { last: SON_YEDEK, uploads: { count: 12, bytes: 3_400_000 } },
    otoYedek: { available: true, state: BOS_DURUM, items: OTO },
    site: { karaoke: saglam, menu: saglam, orders: { ...saglam, missedPingAt: "2026-11-24T18:00:00.000Z" }, sales: saglam },
  },
  "şube seçili": {
    me: BEN, scope: "tuzla", branches: KAFELER, kayitlar: GECMIS, subesiz: 4,
    yedek: { last: { ...SON_YEDEK, at: "2026-10-12T06:15:00.000Z", documents: true, docCount: 1800 }, uploads: { count: 1, bytes: 88_000 } },
    otoYedek: { available: true, state: BOS_DURUM, items: [{ ...OTO[1], at: "2026-11-18T05:12:00.000Z" }] },
    site: { karaoke: HATALI, menu: saglam, orders: { ...BAGSIZ }, sales: HATALI },
  },
  "yabancı kafe seçili": {
    me: BEN, scope: "abroad", branches: SUBELER, kayitlar: [],
    yedek: { last: null, uploads: { count: 0, bytes: 0 } },
    otoYedek: { available: true, state: BOS_DURUM, items: [] },
    site: { karaoke: HATALI, menu: saglam, orders: saglam, sales: saglam },
  },
  "hiçbir şey okunamadı": { me: BEN, scope: "marina", branches: KAFELER },
  "otomatik yedek alınamadı": {
    me: BEN, scope: "hepsi", branches: KAFELER, yedek: { last: SON_YEDEK, uploads: { count: 0, bytes: 0 } },
    otoYedek: { available: true, state: { ...BOS_DURUM, lastAttemptAt: "2026-11-25T05:12:00.000Z", lastError: "HTTP 500" }, items: [] },
  },
  "depo yok": { me: BEN, scope: "hepsi", branches: SUBELER, yedek: { last: { ...SON_YEDEK, by: "" }, uploads: { count: 0, bytes: 0 } }, otoYedek: { available: false, state: BOS_DURUM, items: [] } },
  "sınırlı yönetici": { me: { ...BEN, subeKapsami: ["tuzla", "marina"], anaIsletme: false }, scope: "hepsi", branches: KAFELER, kayitlar: GECMIS, links: [{ branchId: "marina", grp: "isletme.takvim", sameAs: "tuzla" }] },
  "sınırlı yönetici, mağazası": { me: { ...BEN, subeKapsami: ["east"], anaIsletme: false }, scope: "east", branches: [SUBELER[3]], kayitlar: [] },
  "sınırlı yönetici, ana işletme": { me: { ...BEN, subeKapsami: ["tuzla", "marina"], anaIsletme: true }, scope: "marina", branches: KAFELER, kayitlar: GECMIS, subesiz: 1 },
};

/** Sayfanın çizimi, istenen dilde: başlığı, okunan metni ve öbür kartlara giden prop'lar */
export async function sayfaCizimi(ad: string, dil: Dil): Promise<{ html: string; baslik: string; proplar: Record<string, Record<string, unknown>> }> {
  istekDil = dil;
  dunya = SAYFALAR[ad];
  for (const k of Object.keys(kartProplari)) delete kartProplari[k];
  const m = (await import("../../src/app/panel/ayarlar/page")) as unknown as { default: () => ReactNode; metadata?: { title: string }; generateMetadata?: () => Promise<{ title: string }> };
  // Çevresi Türkçe: dili sayfanın kendisi verir
  const cizim = dildeCiz("tr", (await coz(m.default())) as ReactNode, { yol: YOL });
  // Sayfanın altında panelin sürümü yazar; sabit çıktı 0.181.0'da alındı, sürüm artınca değişmez
  const html = cizim.replaceAll((await import("../../src/lib/version")).PANEL_VERSION, "0.181.0");
  return { html, baslik: (m.metadata ?? (await m.generateMetadata!())).title, proplar: { ...kartProplari } };
}

// ---------------------------------------------------------------- Metin üreten işlevler

/** Kutulara yazılabilecekler: okunan, okunamayan, sınır dışı ve iki türlü okunan */
const YAZILANLAR = { tr: ["", " ", "abc", "-1", "0", "0,1", "10", "%10", "2,5", "1.800", "31", "40", "101"], en: ["", " ", "abc", "-1", "0", "0.1", "10", "10%", "2.5", "1,800", "31", "40", "101"] };

export async function ayarlarMetinleri(dil: Dil): Promise<Record<string, unknown>> {
  // Çevrilmeden önceki işlevler dili almaz: fazla değer yok sayılır
  type Dilli = (...a: unknown[]) => unknown;
  const f = (await import("../../src/app/panel/ayarlar/fields")) as unknown as { ALL_FIELDS: { key: string; kind: string }[]; problemOf: Dilli; toText: Dilli; shown: Dilli; parseField: Dilli };
  const o = (await import("../../src/app/panel/ayarlar/summaries")) as unknown as Record<string, Dilli>;
  const v = (await import("../../src/lib/vergi/sirket")) as unknown as Record<string, Dilli>;
  const b = (await import("../../src/lib/bordro/settings")) as unknown as Record<string, Dilli>;
  const y = (await import("../../src/lib/backup/format")) as unknown as Record<string, Dilli>;
  const a = (await import("../../src/lib/backup/auto")) as unknown as Record<string, Dilli>;
  const s = (await import("../../src/lib/version")) as unknown as Record<string, Dilli>;
  const out: Record<string, unknown> = {};
  for (const x of f.ALL_FIELDS) {
    out[`sorun ${x.key}`] = YAZILANLAR[dil].map((t) => f.problemOf(x, t, dil));
    out[`yazım ${x.key}`] = [0.0725, 0.1, 1800, 26, 2.5].flatMap((n) => [f.toText(n, x.kind, dil), f.shown(n, x, dil)]);
  }
  const st = ayarlar({ kdv: 0.1, kdvHizmet: 0.2, komisyon: 0.025, kartOrani: 0.856, hedefMaliyet: 0.3, fire: 0.05, mealCardDaily: 330, mealCardDays: 26 });
  out["özet"] = [o.ratesSummary(st, dil), o.measuresSummary(st, dil), o.mealCardSummary(st, dil)];
  out["özet, kategori"] = [[], [{ count: 1 }], [{ count: 1200 }, { count: 3 }]].map((c) => o.categoriesSummary(c, dil));
  out["özet, geçmiş"] = [[], [{ dayLabel: "24.11.2026", time: "09:00", userName: "Person Two" }], [{ dayLabel: "24.11.2026", time: "09:00", userName: null }]].map((c) => o.logSummary(c, dil));
  out["özet, dolar"] = [0, 0.001, 1.24, 1250.5].map((n) => o.usdText(n, dil));
  out["özet, okuma"] = [{ configured: false }, { configured: true, enabled: false }, { configured: true, enabled: true, monthCalls: 12, monthUsd: 0.36 }, { configured: true, enabled: true, monthCalls: 1, monthUsd: 0 }].map((c) => o.photoReadingSummary(c, dil));

  const BOS = { companyType: null, firstActivity: null, foundedYear: null };
  out["şirket, sorun"] = [
    "x", { companyType: "kooperatif" }, { companyType: "sahis" }, { companyType: "anonim", firstActivity: "belki" }, { companyType: "anonim", firstActivity: "ilk" }, { companyType: "anonim", firstActivity: "ilk", foundedYear: 2027 },
    { companyType: "anonim", firstActivity: "ilk", foundedYear: 1899 }, { companyType: "anonim", foundedYear: "2026" }, { companyType: "limited", firstActivity: "ilk", foundedYear: 2026 },
  ].map((i) => v.sirketAyariSorunu(i, BUGUN, BOS, dil));
  const sirketler = [BOS, { companyType: "sahis", firstActivity: null, foundedYear: null }, { companyType: "limited", firstActivity: "ilk", foundedYear: 2026 }, { companyType: "anonim", firstActivity: "devir", foundedYear: 2020 }];
  out["şirket, değişiklik"] = sirketler.map((once, i) => v.sirketAyariDegisiklikleri(once, sirketler[(i + 1) % sirketler.length], dil));

  const iyi = { periodStart: "2026-06-25", minWageSupport: false, sgkEmployer: null };
  out["bordro, sorun"] = [
    "x", iyi, { ...iyi, periodStart: "2026-02-30" }, { ...iyi, periodStart: "" }, { ...iyi, periodStart: "1999-01-01" }, { ...iyi, periodStart: "2029-01-01" }, { ...iyi, minWageSupport: "evet" },
    { ...iyi, sgkEmployer: "x" }, { ...iyi, sgkEmployer: 0.3 }, { ...iyi, sgkEmployer: 0.05 }, { ...iyi, sgkEmployer: 0.2 },
  ].map((i) => b.payrollSettingsProblem(i, BUGUN, null, dil));
  const bordro = (periodStart: string, minWageSupport: boolean, oran: number | null) => ({ periodStart, minWageSupport, overrides: oran === null ? {} : { "sgk.isverenOran": { value: oran } } });
  const bordrolar = [bordro("2026-06-25", false, null), bordro("2026-07-01", true, 0.1975), bordro("2026-07-01", false, 0.2)];
  out["bordro, değişiklik"] = bordrolar.map((once, i) => b.payrollSettingsChanges(once, bordrolar[(i + 1) % 3], dil));
  out["bordro, etki"] = [[null, []], ["2026-12", []], ["2026-12", ["2026-11", "2026-10"]], [null, ["2026-11"]]].map(([ay, kapali]) => b.payrollEffectText(ay, kapali, dil));

  const now = new Date("2026-11-25T06:30:00.000Z");
  out["yedek, özet"] = [null, SON_YEDEK, { ...SON_YEDEK, at: "2026-10-12T06:15:00.000Z" }].map((x) => y.backupCardSummary(x, now, dil));
  out["yedek, satır"] = [SON_YEDEK, { ...SON_YEDEK, by: "", documents: true, docCount: 1 }, { ...SON_YEDEK, documents: true, docCount: 1800 }].map((x) => y.lastBackupText(x, dil));
  out["yedek, listede"] = OTO.map((x) => a.storedBackupLabel(x, dil));
  out["sürüm"] = [s.formatPanelVersion("0.2.0", "6540111", dil), s.formatPanelVersion("0.2.0", "", dil)];
  return out;
}

// ---------------------------------------------------------------- Parçalar

/** Formun önizleme verisi; kayıtlı değer `x` ile değişir */
const formProplari = (x: object = {}, s: Partial<Settings> = {}) => async (dil: Dil) => {
  const { impactData } = await import("../../src/app/panel/ayarlar/impact");
  const { pendingRulesNotices } = await import("../../src/lib/bordro/rules");
  const settings = ayarlar(s);
  return {
    settings,
    data: { ...impactData(model()), settings },
    menuUrls: { panel: "https://panel.ornek.com/menu", site: "https://ornek.com/menu" },
    effectiveMonths: AYLAR,
    monthValues: Object.fromEntries(AYLAR.months.map((m) => [m, { kdv: settings.kdv, isverenSgk: 0.1975 }])),
    payroll: { notices: pendingRulesNotices(["2026-11"], dil), year: 2026, legalEmployer: 0.1975, fullEmployer: 0.2175, settledMonths: ["2026-09"], legalMonths: {}, nowLegal: false },
    ...x,
  };
};
const LEGAL = { notices: [], year: 2026, legalEmployer: 0.1975, fullEmployer: 0.2175, settledMonths: ["2026-09"], legalMonths: { "2026-12": true }, nowLegal: false };
const KATEGORILER = [{ id: 1, name: "Coffee", count: 12 }, { id: 2, name: "Cakes", count: 0 }, { id: 3, name: "Tea", count: 1 }];
const BORDRO = { saved: { periodStart: "2026-06-25", minWageSupport: false, sgkEmployer: null as number | null }, tableRate: 0.1975, maxRate: 0.2175, today: BUGUN };
const SIRKETLER = {
  seçilmedi: { companyType: null, firstActivity: null, foundedYear: null },
  şahıs: { companyType: "sahis", firstActivity: null, foundedYear: null },
  "limited, ilk": { companyType: "limited", firstActivity: "ilk", foundedYear: 2026 },
  "limited, yanıtsız": { companyType: "limited", firstActivity: null, foundedYear: null },
  "anonim, devir": { companyType: "anonim", firstActivity: "devir", foundedYear: null },
};

export async function ayarlarParcalari(): Promise<Record<string, Parca>> {
  const c = await import("../../src/app/panel/ayarlar/settings-client");
  const { PayrollSettingsCard } = await import("../../src/app/panel/ayarlar/payroll-settings-card");
  const { SirketTipiCard } = await import("../../src/app/panel/ayarlar/sirket-tipi-card");
  const { AppearanceCard } = await import("../../src/app/panel/ayarlar/appearance-card");
  const { SettingsNav } = await import("../../src/app/panel/ayarlar/section-nav");
  const { payrollEffectText } = await import("../../src/lib/bordro/settings");
  const { dayLabeler, logBranchLabeler, logEntryOf } = await import("../../src/lib/islem-gecmisi");
  const p = (bilesen: unknown, props: (dil: Dil) => object): Parca => ({ bilesen, props }) as unknown as Parca;
  const out: Record<string, Parca> = {};
  const form = async (ad: string, ...x: Parameters<typeof formProplari>) => {
    const [tr, en] = [await formProplari(...x)("tr"), await formProplari(...x)("en")];
    out[ad] = p(c.SettingsForm, (dil) => (dil === "en" ? en : tr));
  };
  await form("form");
  await form("form, QR menü yayında", {}, { publicMenu: true, fireExcludesPackaging: true });
  await form("form, sürüm 3 ayında", { payroll: { ...LEGAL, nowLegal: true } });
  await form("form, sürüm 3 ileride, SGK yasal değil", { payroll: LEGAL, monthValues: Object.fromEntries(AYLAR.months.map((m) => [m, { isverenSgk: m < "2026-11" ? 0.1575 : 0.1975 }])) }, { isverenSgk: 0.1575 });
  out.kategoriler = p(c.CategoriesEditor, () => ({ categories: KATEGORILER }));
  out["kategoriler, boş"] = p(c.CategoriesEditor, () => ({ categories: [] }));
  const satirlar = (dil: Dil) => {
    const ctx = { accounts: [], accountById: new Map(), dayLabel: (dayLabeler as (now: Date, dil?: Dil) => (d: Date) => string)(new Date(), dil), branch: (logBranchLabeler as (b: typeof KAFELER, s: string, dil?: Dil) => (id: string | null) => string | null)(KAFELER, "hepsi", dil), dil };
    return GECMIS.map((l) => (logEntryOf as (l: ActivityRow, c: object) => object)(l, ctx));
  };
  out.geçmiş = p(c.ActivityLog, (dil) => ({ entries: satirlar(dil) }));
  out["geçmiş, boş"] = p(c.ActivityLog, () => ({ entries: [] }));
  const bordro = (ad: string, x: object = {}, saved: object = {}) => {
    out[`bordro, ${ad}`] = p(PayrollSettingsCard, (dil) => ({ ...BORDRO, effect: (payrollEffectText as (a: string | null, b: string[], dil?: Dil) => string)("2026-12", ["2026-11"], dil), ...x, saved: { ...BORDRO.saved, ...saved } }));
  };
  bordro("olağan");
  bordro("elle değerli, destekli", {}, { minWageSupport: true, sgkEmployer: 0.2 });
  for (const [ad, saved] of Object.entries(SIRKETLER)) out[`şirket, ${ad}`] = p(SirketTipiCard, () => ({ saved, today: BUGUN }));
  out.görünüm = p(AppearanceCard, () => ({}));
  out.gezinme = p(SettingsNav, () => ({}));
  return out;
}

// ---------------------------------------------------------------- Dokunuşlar

type D = Parameters<Olay[1]>[0];
const gonder = (d: D) => (d.s.tek((e) => e.type === "form").props.onSubmit as (e: object) => void)({ preventDefault() {} });
/** Kaydeder, bekler; `geri` verilirse bildirimdeki "Geri al"a da basar */
const kaydet = (geri = false) => async (d: D) => {
  // Hatalı alana gidiş penceresiz ortamda yalnız olay gönderir
  const o = sahteOrtam({ document: { getElementById: () => null } });
  try {
    gonder(d);
    await d.s.bekle();
    if (geri) await sonEylem?.onClick();
  } finally {
    o.kaldir();
  }
};
const yaz = (alanlar: Record<string, string | Record<Dil, string>>, sonra: (d: D) => unknown = () => undefined) => (dil: Dil) => async (d: D) => {
  for (const [id, v] of Object.entries(alanlar)) d.yaz(id, typeof v === "string" ? v : v[dil]);
  await sonra(d);
};
const DEGISIM = TAMAM({ changes: ["Change 1", "Change 2"], undo: [{ key: "kdv" }] });
const etkiyiAc = (d: D) => (d.s.bul((e) => typeof e.props["aria-expanded"] === "boolean")[0].props.onClick as () => void)();

/** Olaylar dile göre kurulur: kutuya her dilde o dilin yazımı yazılır, giden değer iki dilde aynı olmalı */
export const ayarlarOlaylari = (dil: Dil): Record<string, Olay> => {
  const y = (alanlar: Parameters<typeof yaz>[0], sonra?: (d: D) => unknown) => yaz(alanlar, sonra)(dil);
  const out: Record<string, Olay> = {
    "form, değişiklik yok": ["form", kaydet()],
    "form, oran kaydedildi, geri alındı": ["form", y({ "s-kdv": "20", "s-shotTek": { tr: "9,5", en: "9.5" } }, kaydet(true)), DEGISIM],
    "form, kaydedilen değer aynıymış": ["form", y({ "s-kdv": "20" }, kaydet()), TAMAM({ changes: [], undo: [] })],
    "form, ret": ["form", y({ "s-potMl": { tr: "2.000", en: "2,000" } }, kaydet()), RET],
    "form, hatalı alan": ["form", y({ "s-kdv": "abc" }, kaydet())],
    "form, etkisi açık": ["form", y({ "s-hedefMaliyet": "25", "s-shotCift": "17" }, etkiyiAc)],
    "form, etkisi açık, hatalı alanla": ["form", y({ "s-shotCift": "17", "s-kdv": "101", "s-fire": "-1" }, etkiyiAc)],
    "form, yalnız önerilen fiyat": ["form", y({ "s-hedefMaliyet": "29" })],
    "form, etkisi yok": ["form", y({ "s-alisKdvGida": "10" })],
    "form, anahtarlar": ["form", async (d) => (d.cevir(0, true), d.cevir(1, true), etkiyiAc(d), await kaydet()(d)), TAMAM({ changes: ["Change"], undo: [] })],
    "form, başka ay": ["form", (d) => (d.s.bul((e) => typeof e.props.idPrefix === "string")[0].props.onChange as (v: object) => void)({ mode: "only", month: "2026-12" })],
    "form, geri al": ["form", y({ "s-kdv": "20" }, (d) => d.bas(1))],
    "kategori eklendi, ad boş": ["kategoriler", async (d) => (d.bas(0), d.bas(1), await d.s.bekle())],
    "kategori iki kez": ["kategoriler", async (d) => (d.yaz("cat-2", "COFFEE"), d.bas(1), await d.s.bekle())],
    "kategori kaydedildi": ["kategoriler", async (d) => (d.yaz("cat-2", "Desserts"), d.bas(1), await d.s.bekle()), TAMAM({})],
    "kategori ret": ["kategoriler", async (d) => (d.yaz("cat-2", "Desserts"), d.bas(1), await d.s.bekle()), RET],
    "kategori silindi": ["kategoriler", async (d) => ((d.s.bul((e) => e.props.tone === "danger")[1].props.onClick as () => void)(), d.onayla(), await d.s.bekle()), TAMAM({})],
    "geçmiş, daha eski": ["geçmiş", (d) => d.bas(0)],
    "bordro kaydedildi": ["bordro, olağan", async (d) => (d.yaz("s-bordro-sgk", dil === "en" ? "20.5" : "20,5"), d.cevir(0, true), d.bas(1), await d.s.bekle()), TAMAM({ changes: ["Change 1", "Change 2"] })],
    "bordro değişmedi": ["bordro, olağan", async (d) => (d.cevir(0, true), d.bas(1), await d.s.bekle()), TAMAM({ changes: [] })],
    "bordro ret": ["bordro, olağan", async (d) => (d.cevir(0, true), d.bas(1), await d.s.bekle()), RET],
    "bordro oranı okunamadı": ["bordro, olağan", (d) => d.yaz("s-bordro-sgk", "abc")],
    "bordro oranı küçük": ["bordro, olağan", (d) => d.yaz("s-bordro-sgk", dil === "en" ? "0.1975" : "0,1975")],
    "bordro dönemi geçersiz": ["bordro, olağan", (d) => d.yaz("s-bordro-donem", "1999-01-01")],
  };
  const sec = (d: D, name: string, deger: string) => (d.s.tek((e) => e.props.name === name && Array.isArray(e.props.options)).props.onChange as (v: string) => void)(deger);
  Object.assign(out, {
    "şirket tipi kaydedildi": ["şirket, seçilmedi", async (d) => (sec(d, "sirket-tipi", "sahis"), d.bas(1), await d.s.bekle()), TAMAM({ changes: ["Change 1"] })],
    "şirket tipi değişmedi": ["şirket, seçilmedi", async (d) => (sec(d, "sirket-tipi", "anonim"), d.bas(1), await d.s.bekle()), TAMAM({ changes: [] })],
    "şirket tipi ret": ["şirket, seçilmedi", async (d) => (sec(d, "sirket-tipi", "sahis"), d.bas(1), await d.s.bekle()), RET],
    "şirket, yıl yok": ["şirket, anonim, devir", (d) => sec(d, "sirket-ilk", "ilk")],
    "şirket, yıl ileride": ["şirket, limited, ilk", (d) => d.yaz("sirket-kurulus-yili", "2027")],
    "şirket, yıl okunamadı": ["şirket, limited, ilk", (d) => d.yaz("sirket-kurulus-yili", "x")],
  } satisfies Record<string, Olay>);
  return out;
};

/** Adresteki süzgeçle işlem geçmişi; "Daha eski kayıtlar" açıldıysa ona giden prop'lar `kartProplari.OlderActivity`'de */
export async function gecmisSuzgeci(dil: Dil, adres: string): Promise<string> {
  const parca = (await ayarlarParcalari()).geçmiş;
  return dildeCiz(dil, createElement(parca.bilesen as unknown as FunctionComponent<object>, parca.props(dil)), { yol: YOL, adres });
}
