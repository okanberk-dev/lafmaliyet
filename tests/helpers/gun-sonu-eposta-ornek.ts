// Gün sonu e-postalarının Tuzla ve Marina örnekleri (tests/gun-sonu-eposta-duzeni.test.ts): iki şubenin verisi ve
// cihazı farklı (docs/KASA-RAPORU.md, docs/ASILPOS.md). Marina: Pavo (banka gün sonu batch'leriyle), kartla bahşiş,
// yazarkasadan geçmeyen kart, laffogato.net satırı, fotoğraf okundu ve tutuyor, yöneticinin onayı. Tuzla: Beko yazarkasa
// (tokenkablo; AsilPOS'a banka gün sonu gelmez), yemek kartı, kör sayımın uyarısı, panelde kayıtlı ikram, fişsiz çıkış,
// açılış ↔ devir uyarısı, fotoğraftan farklı yazılan. Tutarlar birbirinden ayırt edilir (test hiçbir rakamın
// kaybolmadığını tutarın metniyle arar). VARIANTS: incelemenin bulduğu durumlar (kart farkı, kuruş farkı, fiş sayısı,
// neye çıktığı yazılmayan fişsiz çıkış), iki şubede ayrı.

import type { CashReportFields, CashTextFields, CarryCheck, DayWaste } from "../../src/lib/cash-report";
import type { AsilposDiff } from "../../src/lib/asilpos/diffs";
import type { BankPos, PosDayZ, PosIkram, PosOkc, PosPayment } from "../../src/lib/asilpos/day";
import type { AsilposPhotoCheck } from "../../src/lib/asilpos/foto";
import { TEL_KART_ALANI } from "../../src/lib/asilpos/eski-adlar";
import { autoValuesOfReport, type DayEndMail } from "../../src/lib/asilpos/gun-sonu";
import { ANA_PARA_BICIMI } from "../../src/lib/para";
import type { PhotoDiff } from "../../src/lib/photo-read/kasa";
import type { TillOnlineRow } from "../../src/lib/site-sales/calc";

type CashMeta = Parameters<typeof import("../../src/server/notify/cash-report-template").renderCashReport>[1];

export interface BranchSample {
  branch: { id: string; name: string };
  /** Kaydedilmiş kasa raporu (iki e-postanın da kaynağı) */
  report: CashTextFields & { cashDiff: number };
  /** Elle kaydedilen raporun e-postasının meta'sı (src/server/cash/report-email.ts emailReport'un kurduğu) */
  cashMeta: CashMeta;
  /** AsilPOS gün sonu e-postasının girdisi (WhatsApp bölümleri hariç: test kendisi ekler) */
  dayEnd: DayEndMail;
}

const SUBMITTED = new Date("2026-12-03T22:41:00+03:00");

// ---------------------------------------------------------------- Marina (Pavo)

const MARINA_DATE = "2026-12-03";

const marinaReport: BranchSample["report"] = {
  date: MARINA_DATE,
  zNo: "41",
  receipts: 63,
  zTotal: 14_260,
  cash: 4_310,
  card: 8_750,
  mealCard: 0,
  online: 0,
  other: 1_200,
  openingCash: 1_150,
  cashIn: 120,
  cashOut: 260,
  cashOutNote: "buz",
  countedCash: 5_270,
  handedOver: 4_000,
  handedToName: "Okan",
  bankPos: 8_715,
  offRevenue: 340,
  discounts: 85,
  note: "Kapanış notu (AsilPOS): yoğun gün.",
  okcZNo: "0188",
  okcReceipts: 58,
  okcTotal: 12_910,
  okcVatTotal: 1_173.64,
  okcVat: [{ rate: 10, total: 12_910, vat: 1_173.64 }],
  okcCash: 4_160,
  okcCard: 8_640,
  okcMealCard: null,
  okcOther: null,
  okcOutside: null,
  cashDiff: -50,
};

const marinaOnline: TillOnlineRow = { day: MARINA_DATE, online: 1_240, karaoke: 500, text: "Online (site + uygulama): 1.240 ₺ · Karaoke ön ödeme: 500 ₺ — kasadan geçmez" };

const marinaCashMeta: CashMeta = {
  by: "Ayşe",
  countedBy: "Mehmet",
  revision: 2,
  submittedAt: SUBMITTED,
  para: ANA_PARA_BICIMI,
  waste: { ikram: "2× Latte M", zayi: "Süt 1 LT" } satisfies DayWaste,
  ikramValue: 330,
  asilposIkram: { offRevenue: 340, ikramValue: 330, zayiValue: 45, listValue: 375, notCounted: 1, iptalValue: 65, unprepared: { count: 2, value: 95 } },
  online: marinaOnline,
  approval: "Yönetici onayıyla düzeltildi: Ayşe önerdi, Okan onayladı.",
  branch: { id: "marina", name: "Marina" },
  device: { label: "Pavo", registerNo: "PV778" },
  kasa: "AsilPOS",
  photos: { z: true, okc: true, pos: false },
  photoRead: true,
  photoDiffs: [],
  cashOuts: [{ kind: "harcama", amount: 260, store: "Metro", description: "buz", photo: true }],
  cardExtra: 75,
  offDevice: { card: 110, cash: 150, okcCard: 8_640 },
  asilposDiffs: [{ field: "countedCash", label: "Sayılan nakit", saved: 5_270, asilpos: 5_290 }] satisfies AsilposDiff[],
  changes: [{ key: "countedCash", label: "Sayılan nakit", from: "5.290 ₺", to: "5.270 ₺", sensitive: true }],
};

const MARINA_Z: PosDayZ = {
  zNo: 41,
  receipts: 63,
  zTotal: 14_260,
  cash: 4_310,
  card: 8_750,
  mealCard: 0,
  online: 0,
  other: 1_200,
  offRevenue: 340,
  discounts: 85,
  openingCash: 1_150,
  cashOut: 260,
  countedCash: 5_290,
  handedOver: 0,
  cashDiff: -30,
  cashIn: 120,
  expectedCash: 5_320,
  cardTips: 75,
  cardCollections: 0,
  okcZNo: "0188",
};

const marinaPayments: PosPayment[] = [
  { name: "Nakit", zField: "cash", channel: null, count: 22, amount: 4_310, kind: "nakit" },
  { name: "Kredi kartı", zField: "card", channel: null, count: 37, amount: 8_750, kind: "kart" },
  { name: "Havale", zField: "other", channel: null, count: 2, amount: 1_200, kind: "diger" },
];

const marinaIkram: PosIkram[] = [
  { posName: "LATTE M", siteMenuId: null, slot: null, saleItemId: null, qty: 2, menuValue: 330, reason: "Sadık müşteri", kind: "ikram", personKind: null },
];

const batch = (batchNo: string, total: number, dayClosed: boolean) => ({ batchNo, at: "2026-12-03T21:00:00.000Z", total, trigger: "otomatik" as const, dayClosed });

const MARINA_BANK: BankPos = {
  status: "ok",
  batchNo: "000311",
  at: "2026-12-03T21:10:00.000Z",
  pavoCard: 8_175,
  [TEL_KART_ALANI]: 8_175,
  diff: 0,
  acquirers: [{ name: "Garanti BBVA", count: 33, total: 8_175 }],
  message: null,
  errorCode: null,
  batches: [batch("000310", 540, false), batch("000311", 8_175, true)],
  dayCard: 8_715,
} as BankPos;

const MARINA_OKC: PosOkc = {
  provider: "pavo",
  zReport: false,
  docs: 58,
  cash: 4_160,
  card: 8_640,
  mealCard: 0,
  other: 0,
  total: 12_910,
  voided: { count: 0, cash: 0, card: 0 },
  vat: [{ rate: 10, total: 12_910, vat: 1_173.64 }],
} as PosOkc;

const marinaCheck: AsilposPhotoCheck = {
  at: "2026-12-03T21:20:00.000Z",
  photos: 1,
  state: "uyumlu",
  source: "ai",
  model: "claude-haiku-5-5",
  rows: [{ label: "Banka POS (gün sonu fişi)", photo: "8.715 ₺", asilpos: "8.715 ₺", ok: true }],
  issues: [],
  readBankPos: null,
};

const marinaDayEnd: DayEndMail = {
  branchName: "Marina",
  date: MARINA_DATE,
  para: ANA_PARA_BICIMI,
  z: MARINA_Z,
  payments: marinaPayments,
  ikram: marinaIkram,
  values: autoValuesOfReport(marinaReport),
  missing: [],
  report: "human",
  corrected: false,
  yesterday: { date: "2026-12-02", zTotal: 12_830 },
  lastWeek: { date: "2026-11-26", zTotal: 13_410 },
  online: 1_240,
  link: "https://ladmin.test/panel/kasa?gun=2026-12-03&sube=marina",
  bankPos: MARINA_BANK,
  okc: MARINA_OKC,
  photo: { need: { slip: true, z: false, count: 1 }, attached: 1, check: marinaCheck, reads: [[["Banka gün sonu toplamı", "8.715 ₺"]]] },
  detail: {
    sections: [{ title: "Yazarkasadan geçmeyen", rows: [["Yazarkasadan geçmeyen kart", "110 ₺"], ["Yazarkasadan geçmeyen nakit", "150 ₺"]] }],
    refunds: [],
    correction: null,
  },
};

// ---------------------------------------------------------------- Tuzla (Beko)

const TUZLA_DATE = "2026-12-04";

const tuzlaReport: BranchSample["report"] = {
  date: TUZLA_DATE,
  zNo: "1207",
  receipts: 48,
  zTotal: 9_870,
  cash: 3_640,
  card: 5_330,
  mealCard: 450,
  online: 0,
  other: 0,
  openingCash: 860,
  cashIn: 0,
  cashOut: 735,
  cashOutNote: "süt, simit",
  countedCash: 3_745,
  handedOver: 2_900,
  handedToName: null,
  bankPos: null,
  offRevenue: 210,
  discounts: null,
  note: "Beko yazarkasanın Z'si fotoğrafta.",
  okcZNo: "0973",
  okcReceipts: 46,
  okcTotal: 9_420,
  okcVatTotal: 856.36,
  okcVat: [{ rate: 10, total: 9_420, vat: 856.36 }],
  okcCash: 3_640,
  okcCard: 5_330,
  okcMealCard: 450,
  okcOther: null,
  okcOutside: null,
  cashDiff: -20,
};

const tuzlaCarry: CarryCheck = { date: TUZLA_DATE, prevDate: "2026-12-03", carry: 905, opening: 860, diff: -45, gapDays: 0 };
const tuzlaPhotoDiffs: PhotoDiff[] = [{ field: "okcCard", label: "Yazarkasa kredi kartı", photo: 5_380, saved: 5_330, confidence: "high", excused: false }];

const tuzlaCashMeta: CashMeta = {
  by: "Elif",
  revision: 1,
  submittedAt: new Date("2026-12-04T23:05:00+03:00"),
  para: ANA_PARA_BICIMI,
  waste: { ikram: "1× Çay", zayi: null },
  ikramValue: 185,
  asilposIkram: null,
  online: null,
  approval: null,
  branch: { id: "tuzla", name: "Tuzla" },
  device: { label: "Beko", registerNo: "BK4410" },
  kasa: "AsilPOS",
  photos: { z: true, okc: true, pos: false },
  photoRead: true,
  photoDiffs: tuzlaPhotoDiffs,
  cashOuts: [
    { kind: "harcama", amount: 480, store: "Bim", description: "süt", photo: true },
    { kind: "harcama", amount: 155, store: null, description: "simit", photo: false },
  ],
  unreceipted: 100,
  carry: tuzlaCarry,
  blindCount: "Sayım kilitlendikten sonra değişti: 3.725 ₺ → 3.745 ₺",
};

const TUZLA_Z: PosDayZ = {
  zNo: 1207,
  receipts: 48,
  zTotal: 9_870,
  cash: 3_640,
  card: 5_330,
  mealCard: 450,
  online: 0,
  other: 0,
  offRevenue: 210,
  discounts: 0,
  openingCash: 860,
  cashOut: 735,
  countedCash: 3_745,
  handedOver: 0,
  cashDiff: -20,
  cashIn: 0,
  expectedCash: 3_765,
  cardTips: null,
  cardCollections: null,
  okcZNo: null,
};

const TUZLA_OKC: PosOkc = {
  provider: "tokenkablo",
  zReport: true,
  docs: 46,
  cash: 3_640,
  card: 5_330,
  mealCard: 450,
  other: 0,
  total: 9_420,
  voided: { count: 0, cash: 0, card: 0 },
  vat: [{ rate: 10, total: 9_420, vat: 856.36 }],
} as PosOkc;

const tuzlaCheck: AsilposPhotoCheck = {
  at: "2026-12-04T20:30:00.000Z",
  photos: 1,
  state: "fark",
  source: "ai",
  model: "claude-haiku-5-5",
  rows: [
    { label: "Yazarkasa kredi kartı", photo: "5.380 ₺", asilpos: "5.330 ₺", ok: false },
    { label: "Yazarkasa nakit", photo: "3.640 ₺", asilpos: "3.640 ₺", ok: true },
  ],
  issues: ["Yazarkasa kredi kartı fotoğrafta 5.380 ₺"],
  readBankPos: null,
};

const tuzlaDayEnd: DayEndMail = {
  branchName: "Tuzla",
  date: TUZLA_DATE,
  para: ANA_PARA_BICIMI,
  z: TUZLA_Z,
  payments: [
    { name: "Nakit", zField: "cash", channel: null, count: 19, amount: 3_640, kind: "nakit" },
    { name: "Kredi kartı", zField: "card", channel: null, count: 25, amount: 5_330, kind: "kart" },
    { name: "Pluxee", zField: "meal_card", channel: "pluxee", count: 4, amount: 450, kind: "yemek" },
  ] as PosPayment[],
  ikram: [{ posName: "ÇAY", siteMenuId: null, slot: null, saleItemId: null, qty: 1, menuValue: 185, reason: "Komşu", kind: "ikram", personKind: null }] as PosIkram[],
  values: autoValuesOfReport(tuzlaReport),
  missing: ["bankPos"],
  report: "auto",
  corrected: true,
  yesterday: { date: "2026-12-03", zTotal: null },
  lastWeek: { date: "2026-11-27", zTotal: 10_640 },
  online: null,
  link: "https://ladmin.test/panel/kasa?gun=2026-12-04&sube=tuzla",
  bankPos: null,
  okc: TUZLA_OKC,
  photo: { need: { slip: false, z: true, count: 1, beko: true }, attached: 1, check: tuzlaCheck, reads: [[["Kredi kartı", "5.380 ₺"], ["Nakit", "3.640 ₺"]]] },
  detail: { sections: [], refunds: [], correction: "Düzeltme: sonradan sayım" },
};

export const MARINA: BranchSample = { branch: { id: "marina", name: "Marina" }, report: marinaReport, cashMeta: marinaCashMeta, dayEnd: marinaDayEnd };
export const TUZLA: BranchSample = { branch: { id: "tuzla", name: "Tuzla" }, report: tuzlaReport, cashMeta: tuzlaCashMeta, dayEnd: tuzlaDayEnd };
export const SAMPLES = { tuzla: TUZLA, marina: MARINA } as const;

// ---------------------------------------------------------------- Durum örnekleri (inceleme, 5 Aralık 2026)

/** Örneğin bir durumu: rapor, e-posta meta'sı ve AsilPOS'un Z'si değişir; gün sonu e-postasının değerleri rapordan */
function variant(base: BranchSample, p: { report?: Partial<BranchSample["report"]>; cashMeta?: Partial<CashMeta>; z?: Partial<PosDayZ> }): BranchSample {
  const report = { ...base.report, ...p.report };
  return { ...base, report, cashMeta: { ...base.cashMeta, ...p.cashMeta }, dayEnd: { ...base.dayEnd, z: { ...base.dayEnd.z, ...p.z }, values: autoValuesOfReport(report) } };
}

/**
 * Eski e-postada görünüp ilk düzende kaybolan durumlar, Tuzla ve Marina ayrı:
 * - `kart-175`: yazarkasa kartı AsilPOS kartından 175 ₺ az. Marina'da banka (Pavo) tutuyor: kısa kart satırı "✅" der,
 *   uyarıyı yalnız yazarkasa ↔ AsilPOS satırı söyler. Tuzla'da (banka yok) kısa satır da uyarır; öneri cümlesi kalmalı
 * - `kurus`: sayılan olması gerekenden 0,50 ₺ az (WhatsApp satırı "Kasa tutuyor", konu "0,50 ₺ eksik")
 * - `fis`: yazarkasanın günlük toplamı boş, fiş sayısı dolu
 * - `neye`: fişsiz çıkış var, "Neye çıktı" boş
 */
export const VARIANTS: Record<string, BranchSample> = {
  "marina-kart-175": variant(MARINA, { report: { card: 8_925, zTotal: 14_435, bankPos: 8_890 }, z: { card: 8_925, zTotal: 14_435 } }),
  "tuzla-kart-175": variant(TUZLA, {
    report: { okcCard: 5_155, okcTotal: 9_245, okcVatTotal: 840.45, okcVat: [{ rate: 10, total: 9_245, vat: 840.45 }] },
    cashMeta: { photoDiffs: [{ ...tuzlaPhotoDiffs[0], saved: 5_155 }] },
  }),
  "marina-kurus": variant(MARINA, {
    report: { countedCash: 5_319.5, cashDiff: -0.5 },
    cashMeta: {
      asilposDiffs: [{ field: "countedCash", label: "Sayılan nakit", saved: 5_319.5, asilpos: 5_290 }],
      changes: [{ key: "countedCash", label: "Sayılan nakit", from: "5.290 ₺", to: "5.319,50 ₺", sensitive: true }],
    },
  }),
  "tuzla-kurus": variant(TUZLA, { report: { countedCash: 3_764.5, cashDiff: -0.5 }, z: { countedCash: 3_764.5, cashDiff: -0.5 } }),
  "marina-fis": variant(MARINA, { report: { okcTotal: null, okcVatTotal: null, okcVat: null } }),
  "tuzla-fis": variant(TUZLA, { report: { okcTotal: null, okcVatTotal: null, okcVat: null } }),
  "marina-neye": variant(MARINA, { report: { cashOutNote: null }, cashMeta: { unreceipted: 40 } }),
  "tuzla-neye": variant(TUZLA, { report: { cashOutNote: null } }),
};

/** Örneklerin rapor alanları CashReportFields'a uyar (okcOutside yalnız yöneticinin metninde) */
export const asFields = (r: BranchSample["report"]): CashReportFields => r;
