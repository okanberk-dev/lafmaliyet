/**
 * Ayarlar'ın aya bağlı bölümleri uydurma verilerle: dönem kapanışı, ay bazlı değişiklikler, hesap kuralı sürümü, stok değerleme ve
 * açılış öncesi kayıtlar (tests/dil-ayarlar-ay.test.ts). Her durum, pencere ve bildirim; eylemler ve sunucunun okumaları taklit.
 */

import { createElement, type ComponentProps, type FunctionComponent } from "react";

import type { BackfillItem } from "../../src/lib/branch-backfill";
import type { ClosedPeriods, PeriodCheck } from "../../src/lib/closed-period";
import type { Dil } from "../../src/lib/dil";
import type { AyIsi, OnKontrolDurumu } from "../../src/lib/kapanis-oncesi";
import type { SettingVersion } from "../../src/lib/month-settings";
import type { BackfillPreview } from "../../src/server/branch-backfill";
import type { HeldRecord } from "../../src/server/closed-period";

import { dildeCiz } from "./kullanici-cizimleri";
import { adi, bildirimTaklidi, eylemTaklidi, koy, RET, TAMAM, type Dokunus, type Olay, type Parca } from "./sube-cizimleri";
import { coz } from "./sunucu-cizimi";

const BU_AY = "2026-11";
const AN = "2026-11-24T20:30:00.000Z";

// ---------------------------------------------------------------- Sunucunun okumaları

interface DonemVerisi {
  donemler: ClosedPeriods;
  bekleyen: HeldRecord[];
  /** Ay → bugünkü sağlama */
  bugun: Record<string, PeriodCheck>;
}
let donem: DonemVerisi = { donemler: { months: {} }, bekleyen: [], bugun: {} };
let onizleme: BackfillPreview = { ok: false, reason: "", recent: [] };

export function ayTaklitleri(): void {
  koy("server-only", {});
  eylemTaklidi("../../src/server/actions/closed-period", ["closePeriod", "reopenPeriod", "decideHeldRecord"]);
  eylemTaklidi("../../src/server/actions/period-precheck", ["periodPrecheck"]);
  eylemTaklidi("../../src/server/actions/branch-backfill", ["previewBranchBackfill", "applyBranchBackfill", "undoBranchBackfill"]);
  eylemTaklidi("../../src/server/actions/settings", ["removeSettingChange", "saveCalcRuleVersion", "saveStockValuationStart"]);
  bildirimTaklidi();
  koy("../../src/server/db", { getDb: () => ({}) });
  koy("../../src/server/closed-period", {
    loadClosedPeriods: async () => donem.donemler,
    loadHeldRecords: async () => donem.bekleyen,
    periodCheckOf: async (_db: unknown, ay: string) => donem.bugun[ay],
  });
  koy("../../src/server/branch-backfill", { previewBackfill: async () => onizleme });
}

// ---------------------------------------------------------------- Dönem kapanışı

const saglama = (x: Partial<PeriodCheck> = {}): PeriodCheck => ({ invoices: 12, invoiceTotal: 123456.5, expenses: 3, expenseTotal: 4500, yuvarlama: 2, ...x });
const kapanis = (check?: PeriodCheck, by = "Person 1") => ({ at: AN, by, ...(check ? { check } : {}) });
const kayit = (x: Partial<HeldRecord>): HeldRecord => ({ kind: "invoice", id: 1, date: "2026-10-14", month: "2026-10", title: "Example Foods", detail: "ABC2026000000012", amount: 12345.5, createdAt: AN, source: "parasut", ...x });
const FATURA = kayit({});
const ELLE = kayit({ id: 2, title: "Example Paper", detail: null, amount: 900, source: "elle" });
const HARCAMA = kayit({ kind: "expense", id: 3, title: "Repairs", detail: "Water pump", amount: 250.75, source: null });
/** Panelin kendi açtığı kategori ve kendi yazdığı açıklama: okuyanın dilinde */
const PANEL_HARCAMASI = kayit({ kind: "expense", id: 4, title: "Nakit malzeme alımı", detail: "Gelir-gider tablosundan · Paper", amount: 80, source: null });

const cokAy = Object.fromEntries(Array.from({ length: 14 }, (_, i) => (i < 10 ? `2026-${String(10 - i).padStart(2, "0")}` : `2025-${22 - i}`)).map((ay) => [ay, kapanis(saglama())]));
export const DONEMLER: Record<string, DonemVerisi> = {
  "hiç kapanmamış": { donemler: { months: {} }, bekleyen: [], bugun: {} },
  "bir ay, tutuyor": { donemler: { months: { "2026-10": kapanis(saglama()) } }, bekleyen: [], bugun: { "2026-10": saglama() } },
  "bir ay, bir kayıt": { donemler: { months: { "2026-10": kapanis(saglama({ invoices: 1, expenses: 1 })) } }, bekleyen: [], bugun: { "2026-10": saglama({ invoices: 1, expenses: 1 }) } },
  "bir ay, mühürsüz": { donemler: { months: { "2026-10": kapanis() } }, bekleyen: [], bugun: { "2026-10": saglama() } },
  "iki ay, fatura değişti": {
    donemler: { months: { "2026-10": kapanis(saglama()), "2026-09": kapanis(saglama({ invoices: 1, invoiceTotal: 10 })) } },
    bekleyen: [],
    bugun: { "2026-10": saglama({ invoices: 13, invoiceTotal: 130000 }), "2026-09": saglama({ invoices: 2, invoiceTotal: 20 }) },
  },
  "iki ay, harcama ve ikisi değişti": {
    donemler: { months: { "2026-10": kapanis(saglama()), "2026-09": kapanis(saglama()) } },
    bekleyen: [],
    bugun: { "2026-10": saglama({ expenses: 1, expenseTotal: 1500.25 }), "2026-09": saglama({ invoices: 11, invoiceTotal: 100, expenses: 4, expenseTotal: 5000 }) },
  },
  "on dört ay": { donemler: { months: cokAy }, bekleyen: [], bugun: Object.fromEntries(Object.keys(cokAy).map((ay) => [ay, saglama()])) },
  "bir fatura bekliyor": { donemler: { months: { "2026-10": kapanis(saglama()) } }, bekleyen: [FATURA], bugun: { "2026-10": saglama() } },
  "dört kayıt bekliyor": { donemler: { months: { "2026-10": kapanis(saglama()) } }, bekleyen: [FATURA, ELLE, HARCAMA, PANEL_HARCAMASI], bugun: { "2026-10": saglama() } },
};

const is = (x: Partial<AyIsi> & Pick<AyIsi, "key">, dil: Dil): AyIsi => ({ title: dil === "tr" ? "Sayım" : "Count", status: "todo", detail: dil === "tr" ? "Ay sonu sayımı girilmedi." : "The month-end count is missing.", href: "/panel/stok?ay=2026-10", action: dil === "tr" ? "Sayım gir" : "Enter count", ...x });

/** Ön kontrolün bütün sonuçları: işlerin metni okuyanın dilinde gelir (dashboard-tasks.tsx) */
async function onKontroller(dil: Dil): Promise<Record<string, OnKontrolDurumu>> {
  const { kapanisOnKontrolu } = await import("../../src/lib/kapanis-oncesi");
  const kur = (...a: Parameters<typeof kapanisOnKontrolu>): OnKontrolDurumu => ({ durum: "okundu", sonuc: kapanisOnKontrolu(a[0], a[1], a[2], dil) });
  const kuzey = { id: "tuzla", name: "North" };
  const guney = { id: "marina", name: "South" };
  const isler = [is({ key: "su", href: "/panel/gelir-gider?ay=2026-10#su" }, dil), is({ key: "fatura", status: "warn" }, dil), is({ key: "sayim" }, dil), is({ key: "odeme" }, dil), is({ key: "satis", status: "done" }, dil)];
  return {
    okunuyor: { durum: "okunuyor" },
    okunamadı: { durum: "okunamadi" },
    "açık iş yok": kur("2026-10", [{ sube: kuzey, isler: [] }], { kontrol: 0, subesiz: 0 }),
    "bir açık iş": kur("2026-10", [{ sube: kuzey, isler: [is({ key: "sayim" }, dil)] }], { kontrol: 0, subesiz: 0 }),
    "iki şube, işletme geneli": kur("2026-10", [{ sube: kuzey, isler }, { sube: guney, isler }], { kontrol: 2, subesiz: 1234 }),
    "bir faturanın şubesi yok": kur("2026-10", [{ sube: kuzey, isler: [] }], { kontrol: 0, subesiz: 1 }),
    "bir fatura kontrol bekliyor": kur("2026-10", [{ sube: kuzey, isler: [] }], { kontrol: 1, subesiz: 0 }),
    "bir şube okunamadı": kur("2026-10", [{ sube: kuzey, isler: [is({ key: "gun" }, dil)] }, { sube: guney, isler: null }], { kontrol: 0, subesiz: 0 }),
    "iki şube ve faturalar okunamadı": kur("2026-10", [{ sube: kuzey, isler: null }, { sube: guney, isler: null }], null),
  };
}

// ---------------------------------------------------------------- Açılış öncesi kayıtlar

/** Sunucunun kurduğu biçimde (src/server/branch-backfill.ts › candidates): Türkçe */
const aday = (x: Partial<BackfillItem> & Pick<BackfillItem, "kind" | "id">): BackfillItem => ({ title: `Item ${x.id}`, detail: "12.000 ₺", when: "24.10.2026", skip: null, review: null, ...x });
export const ADAYLAR: BackfillItem[] = [
  aday({ kind: "sabit", id: 1, detail: "12.000 ₺ · aylık", when: "Başlangıç Ekim 2026" }),
  aday({ kind: "sabit", id: 2, detail: "1.250 ₺ · yıllık", when: "Başından beri" }),
  aday({ kind: "sabit", id: 3, detail: "90 ₺ · haftalık", when: "Başlangıç Kasım 2026", review: "Açılış ayında: açılıştan önce mi sonra mı girildiğine siz bakın" }),
  aday({ kind: "sabit", id: 4, detail: "5 ₺ · günlük", when: "Başından beri" }),
  aday({ kind: "yatirim", id: 5, detail: "1.234.567 ₺", when: "Tarihsiz", review: "Tarihi yok: hangi şubenin olduğuna siz bakın" }),
  aday({ kind: "yatirim", id: 6, when: "spring 2026", review: "Tarihi okunamadı: hangi şubenin olduğuna siz bakın" }),
  aday({ kind: "yatirim", id: 7, when: "2026-07" }),
  aday({ kind: "harcama", id: 8, title: "Repairs · Water pump", detail: "1.250,50 ₺", skip: "Ekim 2026 dönemi kapalı; bu ayın kayıtları değiştirilemez. Değiştirmek için Ayarlar › Dönem kapanışı'ndan dönemi açın." }),
  aday({ kind: "harcama", id: 9, title: "Nakit malzeme alımı · Gelir-gider tablosundan aktarıldı", detail: "80,00 ₺" }),
  aday({ kind: "harcama", id: 10, title: "Bakım & onarım", detail: "80,00 ₺" }),
  aday({ kind: "hatirlatici", id: 11, detail: "2.500 ₺ · tekrarlı", when: "01.09.2026" }),
  aday({ kind: "hatirlatici", id: 12, detail: "15.12.2026", when: "02.09.2026" }),
  aday({ kind: "hatirlatici", id: 13, detail: "2.500 ₺ · 15.12.2026", when: "02.09.2026" }),
  aday({ kind: "hatirlatici", id: 14, detail: "tekrarlı", when: "02.09.2026" }),
];
const son = (id: string, x: object = {}) => ({ id: `${id}f8fad5b-d9cb-469f-a165-70867728950e`, shortId: `${id}f8fad5b`, at: AN, by: "Person 1", targetName: "North", count: 12, undone: false, ...x });
const SUBE_ADLARI = [{ id: "tuzla", name: "North" }, { id: "marina", name: "South" }];
const onizle = (items: BackfillItem[], recent: object[] = []): BackfillPreview => ({ ok: true, target: SUBE_ADLARI[0], targets: SUBE_ADLARI, cutoff: "2026-11-13", laterName: "South", items, recent }) as BackfillPreview;
export const ONIZLEMELER: Record<string, BackfillPreview> = {
  "tek şube": { ok: false, reason: "Tek şube var: kayıtların hepsi zaten o şubenin, atanacak bir şey yok.", recent: [] },
  "açılış günü yok": { ok: false, reason: "Sonradan açılan şubenin açılış günü yazılı değil. Şube ayarları'ndan açılış gününü yazın; araç o günden önceki kayıtları listeler.", recent: [son("0"), son("1", { undone: true }), son("2", { count: 1 })] },
  "hedef yok": { ok: false, reason: "Türk lirasıyla çalışan etkin şube yok: işletme geneli kayıtlar Türk lirasıyla tutulur, yabancı para birimli şubeye atanmaz.", recent: [] },
  "kayıt yok": onizle([]),
  "bir kayıt": onizle([ADAYLAR[0]]),
  "her türden": onizle(ADAYLAR, [son("0")]),
};
/** Sunucunun Türkçe önizlemesi okuyanın dilinde: eylemin ve kartın yaptığı gibi */
const dildeOnizle = async (p: BackfillPreview, dil: Dil): Promise<BackfillPreview> => (await import("../../src/lib/branch-backfill-dil")).onizlemeMetni(p, dil);

// ---------------------------------------------------------------- Metin üreten işlevler

export async function ayMetinleri(dil: Dil): Promise<Record<string, unknown>> {
  const cp = await import("../../src/lib/closed-period");
  const ko = await import("../../src/lib/kapanis-oncesi");
  const bf = await import("../../src/lib/branch-backfill");
  const kapali: ClosedPeriods = { months: { "2026-10": kapanis(saglama()) } };
  const sube = (id: string, x: object = {}) => ({ id, name: id, kind: "fiziksel", active: true, openedOn: null, sortOrder: 1, currency: "TRY", ...x }) as unknown as Parameters<typeof bf.backfillReference>[0][number];
  const dayanak = (b: ReturnType<typeof sube>[]) => ((r) => (r.ok ? null : r.reason))(bf.backfillReference(b, dil));
  const onKontrol = await onKontroller(dil);
  return {
    "ay kapanmaz": [["x", kapali], ["2026-11", kapali], ["2026-10", kapali], ["2026-09", kapali]].map(([ay, p]) => cp.closeRefusal(ay as string, "2026-11-25", p as ClosedPeriods, dil)),
    "sağlama değişti": Object.values(DONEMLER).flatMap((d) => Object.entries(d.donemler.months).map(([ay, k]) => cp.checkDrift(k.check, d.bugun[ay], dil))),
    pencere: Object.fromEntries(Object.entries(onKontrol).map(([ad, d]) => [ad, ko.kapanisPenceresi(d, dil)])),
    "işletme faturaları": [[1, 0], [0, 1], [1234, 5678], [0, 0]].map(([kontrol, subesiz]) => ko.isletmeFaturaSatiri("2026-10", { kontrol, subesiz }, dil)),
    dayanak: [dayanak([sube("a")]), dayanak([sube("a"), sube("b")]), dayanak([sube("a"), sube("b", { openedOn: "2026-11-13" })])],
    "yabancı hedef": ["KES", "TRY", "XYZ", null].map((b) => bf.backfillForeignTargetText("South", b, dil)),
    "tür adları": (["sabit", "yatirim", "harcama", "hatirlatici"] as const).map((k) => bf.backfillKindLabel(k, dil)),
    başlangıç: ["2026-10", null].map((ay) => bf.fixedWhenText(ay, dil)),
    önizlemeler: Object.fromEntries(await Promise.all(Object.entries(ONIZLEMELER).map(async ([ad, p]) => [ad, await dildeOnizle(p, dil)]))),
  };
}

// ---------------------------------------------------------------- Ekranın parçaları

const AYLAR = { months: ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"], current: BU_AY, closed: [] as string[] };
const surum = (id: number, fromMonth: string, value: number): SettingVersion => ({ id, key: "hesapSurumu", branchId: "", fromMonth, value, createdBy: "Person 1" }) as unknown as SettingVersion;

const fifo = (value: number, covered: number) => ({ value, covered });
const STOK = [
  { month: "2026-08", old: 10000, fifo: { "2026-08": fifo(11000, 5500), "2026-09": fifo(10000, 0) }, overridden: false },
  { month: "2026-09", old: 20000, fifo: { "2026-08": fifo(20500, 20500), "2026-09": fifo(19000, 9500) }, overridden: false },
  { month: "2026-10", old: 30000, fifo: { "2026-08": fifo(31000.4, 31000.4), "2026-09": fifo(30500, 15250) }, overridden: true },
  { month: "2026-11", old: 0, fifo: { "2026-08": fifo(0, 0), "2026-09": fifo(0, 0) }, overridden: false },
];

/** Ay bazlı değişikliklerin satırları: sunucu okuyanın dilinde hazırlar (src/server/month-settings-view.ts) */
const degisiklikler = (dil: Dil) => {
  const satir = (id: number, tr: [string, string, string, string], en: [string, string, string, string], x: object) => {
    const [label, fromText, valueText, backText] = dil === "tr" ? tr : en;
    return { id, label, fromText, valueText, backText, fromMonth: "2026-11", by: "Person 1", locked: false, ...x };
  };
  return [
    satir(1, ["Hesap kuralı sürümü", "Ocak 2027'den itibaren", "sürüm 2", "sürüm 1"], ["Calculation rule version", "from January 2027", "version 2", "version 1"], { fromMonth: "2027-01" }),
    satir(2, ["POS oranı · South", "Kasım 2026'dan itibaren", "%1,5", "%2"], ["Card terminal rate · South", "from November 2026", "1.5%", "2%"], { by: null }),
    satir(3, ["İşveren SGK", "Eylül 2026'dan itibaren", "%19,75", "%15,75"], ["Employer social security", "from September 2026", "19.75%", "15.75%"], { fromMonth: "2026-09", locked: true }),
  ];
};

export async function ayParcalari(): Promise<Record<string, Parca>> {
  const cp = await import("../../src/lib/closed-period");
  const { ClosedPeriodPanel } = await import("../../src/app/panel/ayarlar/period-client");
  const { MonthChangesCard } = await import("../../src/app/panel/ayarlar/month-history");
  const { CalcVersionCard } = await import("../../src/app/panel/ayarlar/calc-version-card");
  const { StockValuationCard } = await import("../../src/app/panel/ayarlar/stock-valuation");
  const { BackfillPanel } = await import("../../src/app/panel/ayarlar/backfill-client");
  const onizlemeler = { tr: {} as Record<string, BackfillPreview>, en: {} as Record<string, BackfillPreview> };
  for (const dil of ["tr", "en"] as const) for (const [ad, p] of Object.entries(ONIZLEMELER)) onizlemeler[dil][ad] = await dildeOnizle(p, dil);

  const out: Record<string, Parca> = {};
  const ekle = <P extends object>(ad: string, bilesen: FunctionComponent<P>, props: P | ((dil: Dil) => P)) => {
    out[ad] = { bilesen: bilesen as FunctionComponent<never>, props: typeof props === "function" ? (props as (dil: Dil) => P) : () => props };
  };

  ekle("dönem paneli", ClosedPeriodPanel, (dil): ComponentProps<typeof ClosedPeriodPanel> => ({
    closed: [
      { month: "2026-08", title: cp.monthTitle("2026-08", dil), at: "24.11.2026 23:30", by: "Person 1", check: "X", drift: cp.checkDrift(saglama(), saglama({ invoices: 2 }), dil) },
      { month: "2026-07", title: cp.monthTitle("2026-07", dil), at: "24.11.2026 23:30", by: "Person 2", check: null, drift: null },
    ],
    closable: ["2026-10", "2026-09"].map((month) => ({ month, title: cp.monthTitle(month, dil) })),
    heldText: cp.heldSummary({ invoices: 1, expenses: 1 }, dil),
    held: [FATURA, HARCAMA].map((h) => ({ ...h, monthTitle: cp.monthTitle(h.month, dil), createdAt: "24.11.2026 23:30" })),
  }));
  ekle("dönem paneli, kapatılacak ay yok", ClosedPeriodPanel, { closed: [], closable: [], heldText: null, held: [] });

  ekle("değişiklikler", MonthChangesCard, (dil): ComponentProps<typeof MonthChangesCard> => ({ rows: degisiklikler(dil), current: BU_AY }));
  ekle("değişiklikler, bir şube", MonthChangesCard, (dil): ComponentProps<typeof MonthChangesCard> => ({ rows: degisiklikler(dil).slice(1, 2), current: BU_AY, branchOnly: "South" }));
  ekle("değişiklikler, boş", MonthChangesCard, { rows: [], current: BU_AY });

  ekle("sürüm 1", CalcVersionCard, { months: AYLAR, versions: [], base: 1 });
  ekle("sürüm 2", CalcVersionCard, { months: { ...AYLAR, closed: ["2026-08"] }, versions: [surum(1, "2026-10", 2)], base: 1 });
  ekle("sürüm 3", CalcVersionCard, { months: AYLAR, versions: [surum(1, "2026-10", 2), surum(2, "2026-12", 3)], base: 1 });

  const stok = { rows: STOK, months: ["2026-08", "2026-09"] };
  ekle("stok, kapalı", StockValuationCard, { ...stok, start: null });
  ekle("stok, FIFO", StockValuationCard, { ...stok, start: "2026-09", openingOverrides: ["2026-10"] });
  ekle("stok, bir şube", StockValuationCard, { ...stok, start: "2026-08", branch: "South" });
  ekle("stok, sayım yok", StockValuationCard, { rows: [], months: ["2026-11"], start: null });
  ekle("stok, ara ay sayılmamış", StockValuationCard, { rows: [STOK[0]], months: ["2026-08"], start: null });

  for (const ad of Object.keys(ONIZLEMELER)) ekle(`açılış öncesi, ${ad}`, BackfillPanel, (dil) => ({ initial: onizlemeler[dil][ad] }));
  return out;
}

/** Sunucuda çizilen iki kart, bütün durumlarıyla */
export async function aySunucuCizimleri(): Promise<Record<string, (dil: Dil) => Promise<string>>> {
  const { ClosedPeriodCard } = await import("../../src/app/panel/ayarlar/period-card");
  const { BackfillCard } = await import("../../src/app/panel/ayarlar/backfill-card");
  const ciz = async (Kart: (p: { dil?: Dil }) => Promise<unknown>, dil: Dil) => dildeCiz(dil, (await coz(createElement(Kart as unknown as FunctionComponent<{ dil: Dil }>, { dil }))) as never, { yol: "/panel/ayarlar" });
  return Object.fromEntries([
    ...Object.entries(DONEMLER).map(([ad, v]) => [`dönem kapanışı, ${ad}`, (dil: Dil) => ((donem = v), ciz(ClosedPeriodCard, dil))] as const),
    ...Object.entries(ONIZLEMELER).map(([ad, v]) => [`açılış öncesi kartı, ${ad}`, (dil: Dil) => ((onizleme = v), ciz(BackfillCard, dil))] as const),
  ]);
}

// ---------------------------------------------------------------- Dokunuşlar

/** "Ayı kapat" (bekleyen iki kaydın dört düğmesinden sonra) ve kapalı ayların "Yeniden aç" düğmeleri */
const KAPAT = 4;
const YENIDEN_AC = 5;

export async function ayOlaylari(dil: Dil): Promise<Record<string, Olay>> {
  const onKontrol = await onKontroller(dil);
  const sonuc = (ad: string) => {
    const d = onKontrol[ad];
    if (d.durum !== "okundu") throw new Error(ad);
    return { ...d.sonuc, invoices: 12, expenses: 1 };
  };
  const kapat = async (d: Dokunus) => {
    d.bas(KAPAT);
    await d.s.bekle();
    d.onayla();
  };
  const ac = (neden: string) => async (d: Dokunus) => {
    d.bas(YENIDEN_AC);
    d.yaz("donem-gerekce", neden);
    d.pencerede(1);
  };
  const isle = (kaydet: boolean) => async (d: Dokunus) => {
    d.bas(3);
    if (kaydet) d.onayla();
  };
  const kaldir = (n: number, onay = true) => async (d: Dokunus) => {
    (d.s.bul((e) => adi(e) === "IconButton")[n].props.onClick as () => void)();
    if (onay) d.onayla();
  };
  const ay = (d: Dokunus, month: string) => (d.s.tek((e) => adi(e) === "EffectivePicker").props.onChange as (e: object) => void)({ mode: "from", month });
  const eylemde = (d: Dokunus, n: number) => {
    const kaydet = d.s.bul((e) => adi(e) === "Button")[n];
    if (!kaydet.props.disabled) (kaydet.props.onClick as () => void)();
  };
  const surumSec = (v: number, month?: string, kaydet = false) => async (d: Dokunus) => {
    if (month) ay(d, month);
    d.yaz("s-hesap-surumu", String(v));
    if (kaydet) eylemde(d, 1);
  };
  const stokSec = (m: string, kaydet = false) => async (d: Dokunus) => {
    d.yaz("s-fifo", m);
    if (kaydet) eylemde(d, 1);
  };
  const { atlananMetni } = await import("../../src/lib/branch-backfill-dil");
  const ATLANAN: Parameters<typeof atlananMetni>[0] = [
    { kind: "sabit", id: 4, title: "Sabit giderler #4", reason: "Bu arada değişti (artık şubesiz ya da aday değil)" },
    { kind: "harcama", id: 8, title: "Nakit malzeme alımı · Paper", reason: "Ekim 2026 dönemi kapalı; bu ayın kayıtları değiştirilemez. Değiştirmek için Ayarlar › Dönem kapanışı'ndan dönemi açın." },
    { kind: "yatirim", id: 5, title: "Oven", reason: "Şubesi bu arada değişti ya da kayıt silindi; dokunulmadı" },
  ];
  // Tek yanıt: atamanın sonucu ve ardından okunan önizleme (eylem taklidi olay başına bir yanıt verir)
  const atandi = async (skipped: Parameters<typeof atlananMetni>[0], ad = "her türden") => TAMAM({ ...(await dildeOnizle(ONIZLEMELER[ad], dil)), batchId: "b1", shortId: "0f8fad5b", targetName: "North", applied: 11, restored: 11, skipped: atlananMetni(skipped, dil) });
  /** Listenin düğmeleri: Hepsini seç, Hiçbirini seçme, ata, son atamanın Geri al'ı */
  const [HEPSI, HICBIRI, ATA, GERI_AL] = [0, 1, 2, 3];
  return {
    "ayı kapat, okunuyor": ["dönem paneli", (d) => d.bas(KAPAT), TAMAM(sonuc("açık iş yok"))],
    "ayı kapat": ["dönem paneli", kapat, TAMAM(sonuc("açık iş yok"))],
    "ayı kapat, açık işler": ["dönem paneli", kapat, TAMAM(sonuc("iki şube, işletme geneli"))],
    "ayı kapat, bir açık iş": ["dönem paneli", kapat, TAMAM(sonuc("bir açık iş"))],
    "ayı kapat, bir şube okunamadı": ["dönem paneli", kapat, TAMAM(sonuc("bir şube okunamadı"))],
    "ayı kapat, ret": ["dönem paneli", kapat, RET],
    "yeniden aç penceresi": ["dönem paneli", (d) => d.bas(YENIDEN_AC)],
    "yeniden aç": ["dönem paneli", ac("The accountant will correct it"), TAMAM(null)],
    "yeniden aç, ret": ["dönem paneli", ac("The accountant will correct it"), RET],
    "yeniden aç, kısa gerekçe": ["dönem paneli", ac("x"), TAMAM(null)],
    "bu aya al": ["dönem paneli", (d) => d.bas(0), TAMAM({ periodDate: "2026-11-25" })],
    "bu aya al, ret": ["dönem paneli", (d) => d.bas(0), RET],
    "kapalı aya işle sorusu": ["dönem paneli", isle(false)],
    "kapalı aya işle": ["dönem paneli", isle(true), TAMAM({ periodDate: "2026-10-14" })],
    "değişikliği kaldır sorusu": ["değişiklikler", kaldir(1, false)],
    "değişikliği kaldır": ["değişiklikler", kaldir(0), TAMAM({ text: "Change" })],
    "değişikliği kaldır, ret": ["değişiklikler", kaldir(1), RET],
    "sürüm 2 seç": ["sürüm 1", surumSec(2)],
    "sürüm 3 seç": ["sürüm 1", surumSec(3)],
    "sürüm 3 seç, 2'den": ["sürüm 2", surumSec(3)],
    "sürüm 1'e dön": ["sürüm 2", surumSec(1)],
    "sürüm 3 seç, geçmiş ay": ["sürüm 1", surumSec(3, "2026-09")],
    "sürüm 2 seç, ileri ay": ["sürüm 1", surumSec(2, "2027-01")],
    "sürüm ileridekinden büyük": ["sürüm 3", surumSec(3, "2026-08")],
    "sürüm 2 kaydet": ["sürüm 1", surumSec(2, undefined, true), TAMAM({ change: "Change" })],
    "sürüm 3 kaydet": ["sürüm 1", surumSec(3, "2026-12", true), TAMAM({ change: "Change" })],
    "sürüm kaydet, değişiklik yok": ["sürüm 1", surumSec(2, undefined, true), TAMAM({ change: null })],
    "sürüm kaydet, ret": ["sürüm 1", surumSec(2, undefined, true), RET],
    "FIFO seç": ["stok, kapalı", stokSec("2026-08")],
    "FIFO ayını değiştir": ["stok, FIFO", stokSec("2026-08")],
    "FIFO kapat": ["stok, FIFO", stokSec("")],
    "FIFO seç, değer değişmiyor": ["stok, ara ay sayılmamış", stokSec("2026-08")],
    "FIFO kaydet": ["stok, kapalı", stokSec("2026-08", true), TAMAM({ change: "Change" })],
    "FIFO kaydet, değişiklik yok": ["stok, kapalı", stokSec("2026-08", true), TAMAM({ change: null })],
    "FIFO kaydet, ret": ["stok, kapalı", stokSec("2026-08", true), RET],
    "hepsini seç": ["açılış öncesi, her türden", (d) => d.bas(HEPSI)],
    "hiçbirini seçme": ["açılış öncesi, her türden", (d) => d.bas(HICBIRI)],
    "ata sorusu": ["açılış öncesi, her türden", (d) => d.bas(ATA)],
    ata: ["açılış öncesi, her türden", (d) => (d.bas(ATA), d.onayla()), await atandi([])],
    "ata, atlanan var": ["açılış öncesi, her türden", (d) => (d.bas(ATA), d.onayla()), await atandi(ATLANAN)],
    "ata, bir kayıt": ["açılış öncesi, bir kayıt", (d) => (d.bas(ATA), d.onayla()), await atandi(ATLANAN.slice(0, 1), "kayıt yok")],
    "ata, ret": ["açılış öncesi, her türden", (d) => (d.bas(ATA), d.onayla()), RET],
    "geri al": ["açılış öncesi, her türden", (d) => d.bas(GERI_AL), await atandi([])],
    "geri al, dokunulmayan var": ["açılış öncesi, her türden", (d) => d.bas(GERI_AL), await atandi(ATLANAN.slice(1))],
    "geri al, ret": ["açılış öncesi, her türden", (d) => d.bas(GERI_AL), RET],
    "hedefi değiştir": ["açılış öncesi, her türden", (d) => d.yaz("bf-target", "marina"), await atandi([], "kayıt yok")],
  };
}
