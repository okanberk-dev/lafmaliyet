/**
 * Ay sonu kâr tahmini ve başabaş (docs/planlar/ay-sonu-tahmini.md; testler tests/ay-sonu.test.ts ve
 * tests/ay-sonu-motor.test.ts). Saf: veritabanı ve saat okunmaz, "bugün" parametreyle gelir.
 *
 * - "Bugüne kadar" Gelir-gider'in bu ayki sütunudur (`model.pnlMonth(ay)`), yeniden hesaplanmaz (§3.3).
 * - Kalan günlerin kasa cirosu şube şube, haftanın aynı gününün son dört gözleminin ortancasıyla; aralık alt ve üst
 *   yarının ortalaması (§4). Gözlem Kıyas'ın şube-gün hücresidir (src/lib/kiyas.ts › cellReader).
 * - Ay sonu kârı toplamsal: bugüne kadar + kalan günlerin cirosu × katkı payı − ayın kalan sabit gideri − henüz
 *   girilmemiş giderlerin tahmini (§7). Ayın kalan sabit gideri motorun ay sonu görünümünden (§6.1).
 * - Başabaş kalan günlerde kârı sıfırlayan kasa cirosudur, KDV dahil (§8).
 */

import { DEFAULT_BRANCH_ID } from "../branches";
import { tillOpenedOn, type TillRow } from "../cash-month";
import { MANUAL_PNL_ROWS } from "../constants";
import { dayTR } from "../format";
import { cellReader, type KiyasCell } from "../kiyas";
import type { SwitchDays } from "../pos/tills";
import { addDays } from "../reminders";
import { daysInMonth, isPartTime, prorationDays, shiftMonth, staffShiftRef, type CogsMethod, type Model, type MonthEndDays, type PnlMonthCalc } from "./engine";
import type { FixedSection, Month } from "./types";

/** Kuralların sabitleri (docs/planlar/ay-sonu-tahmini.md §4, §5, §8, §11, §18) */
export const AY_SONU = {
  /** Geçmişin penceresi: kesim − 55 → kesim (8 hafta) */
  HISTORY_DAYS: 56,
  /** Haftanın her günü için en yeni bu kadar gözlem */
  PER_WEEKDAY: 4,
  /** Haftanın gününe göre tahmin için en az bu kadar gözlem; azsa son 28 günün bütün gözlemleri */
  MIN_PER_WEEKDAY: 2,
  /** Kalitenin "iyi" olması için her kalan günün en az bu kadar gözlemi */
  GOOD_PER_WEEKDAY: 3,
  /** Şubenin tahmin verebilmesi için en az bu kadar satışlı gün (açılış günü hariç) */
  MIN_DAYS: 14,
  /** Kalitenin "iyi" olması için en az bu kadar satışlı gün */
  GOOD_DAYS: 21,
  /** Haftanın gününe göre gözlem azsa bakılan son günler */
  FALLBACK_DAYS: 28,
  /** Bu ayın maliyet oranı için en az bu kadar açık gün; azsa geçen ayın oranı */
  RATIO_MIN_OPEN_DAYS: 7,
  /** Bu ayın fatura komisyonu oranı geçen ayınkinin bu katından azsa faturalar gecikmiş sayılır */
  COMMISSION_LAG: 0.5,
  /** Katkı payı bundan düşükse uyarı */
  LOW_CONTRIBUTION: 0.1,
  /** Zil ve haftalık özet kesim ayın en az bu günüyse */
  ALERT_MIN_DAY: 7,
  /** Zarar en az bu kadar … */
  ALERT_MIN_TL: 1_000,
  /** … ve ay sonu cironun en az bu payı */
  ALERT_MIN_SHARE: 0.01,
  /** Zilin kimliği zararın bu basamağıyla değişir */
  ALERT_STEP_TL: 10_000,
  /** Tahminler bu tutara yuvarlanır (metinler) */
  ROUND_TL: 100,
} as const;

/**
 * Veri kümesinin `tillRecent` penceresi bu ayın 1'inden bu kadar gün önce başlar (src/server/data/dataset.ts). Geçmişin
 * penceresi (kesim − 55) her zaman içindedir; aradaki iki hafta şubenin ilk satırının açılışı olup olmadığını ayırır
 */
export const TILL_RECENT_DAYS = 70;

/** Temkinli (alt), orta, iyimser (üst) */
export interface Range {
  low: number;
  mid: number;
  high: number;
}

/** Bir şubenin bir kalan (ya da eksik) günü */
export interface DayEstimate {
  date: string;
  branchId: string;
  /** KDV dahil kasa cirosu */
  value: Range;
  basis: "hafta-gunu" | "genel" | "kaba";
  /** Tahmine giren gözlem sayısı (veri yoksa 0) */
  samples: number;
  /** Geçmiş bir gün, raporu yok (M) */
  missing: boolean;
}

export interface BranchOutlook {
  branchId: string;
  name: string;
  /** kesim_b: Gelir-gider'de sayılan son gün */
  cutoff: string;
  /** |H_b|: geçmişin satışlı günleri (açılış günü hariç) */
  observed: number;
  state: "haftalik" | "kaba" | "yok";
  /** D_b ∪ M_b, tarih sırasıyla ("yok"ta değeri 0) */
  days: DayEstimate[];
  /** Kalan günlerden kapalı işaretliler */
  closedAhead: string[];
  /** K_b */
  total: Range;
}

export interface OutlookInput {
  month: string;
  branches: readonly { id: string; name: string; openedOn: string | null }[];
  rows: readonly TillRow[];
  switchDays: SwitchDays;
  closedByBranch: Readonly<Record<string, readonly string[]>>;
  /** Şube şube kesim ve eksik günler (§4.1, §4.2) */
  cutoffs: Readonly<Record<string, { cutoff: string; missing: readonly string[] }>>;
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const ZERO: Range = { low: 0, mid: 0, high: 0 };
const addRange = (a: Range, b: Range): Range => ({ low: a.low + b.low, mid: a.mid + b.mid, high: a.high + b.high });
/** Haftanın günü (0 pazar) */
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const dayOf = (date: string) => Number(date.slice(8, 10));
const lastDayOf = (month: string) => `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

/**
 * §4.4: gözlemlerin alt yarısının ortalaması (temkinli), ortancası (orta), üst yarısının ortalaması (iyimser); yarı
 * ⌈n/2⌉ değer. 4 gözlemde a ≤ b ≤ c ≤ d: (a+b)/2, (b+c)/2, (c+d)/2. Gözlem yoksa sıfır
 */
export function halves(values: readonly number[]): Range {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (!n) return ZERO;
  const h = Math.ceil(n / 2);
  const mean = (xs: number[]) => sum(xs) / xs.length;
  const mid = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  return { low: mean(s.slice(0, h)), mid, high: mean(s.slice(n - h)) };
}

/**
 * §4.1: ayın (şubenin) Gelir-gider'de sayılan son günü. Ciro kasa raporlarından geliyorsa son raporun günü; elle
 * yazılmışsa ayın 1'i + oranlamanın günü − 1 (motor sabit gideri bu günle oranlar); ay bilgisi yoksa ayın 1'inden önceki gün
 */
export function cutoffOf(info: Pick<Month, "month" | "openDays" | "sources" | "kasa"> | undefined, month: string): string {
  const before = addDays(`${month}-01`, -1);
  if (!info) return before;
  const to = info.sources?.posRevenue === "kasa" ? info.kasa?.till.to : undefined;
  const cutoff = to ?? addDays(`${month}-01`, prorationDays(info) - 1);
  if (cutoff < before) return before;
  const last = lastDayOf(month);
  return cutoff > last ? last : cutoff;
}

/** §4.2: [ilk gün, kesim] içinde raporu olmayan günler; yalnız ciro kasa raporlarından geliyorsa */
export function missingOf(info: Pick<Month, "sources" | "kasa"> | undefined): string[] {
  if (info?.sources?.posRevenue !== "kasa") return [];
  return [...(info.kasa?.till.missing ?? [])];
}

/** §4.2: kesimden sonraki günler (açılış gününden önceki günler hariç), kapalı işaretliler ayrı */
function aheadOf(month: string, cutoff: string, openedOn: string | null, closed: ReadonlySet<string>): { days: string[]; closed: string[] } {
  const days: string[] = [];
  const closedAhead: string[] = [];
  const first = addDays(cutoff, 1) < `${month}-01` ? `${month}-01` : addDays(cutoff, 1);
  const last = lastDayOf(month);
  for (let d = first; d <= last; d = addDays(d, 1)) {
    if (openedOn && d < openedOn) continue;
    (closed.has(d) ? closedAhead : days).push(d);
  }
  return { days, closed: closedAhead };
}

/**
 * Şubenin geçmişten çıkarılan ilk satış günü (§4.3; açılış günü yarım gündür). Açılış günü tillOpenedOn'un kuralıyla:
 * yazılıysa o günden sonraki ilk satış (satırlar açılışı kapsıyorsa); boş ve şube Tuzla değilse ilk satırı açılışıdır
 * (satırlar pencerenin başından sonra başlıyorsa; öncesi okunmadı); Tuzla'nın eski verisinde yok
 */
function openingDayOf(
  branch: { id: string; openedOn: string | null },
  rows: readonly TillRow[],
  read: (b: { id: string; name: string; openedOn: string | null }, date: string) => KiyasCell,
  rowsFrom: string,
): string | null {
  const opened = tillOpenedOn(branch);
  if (opened === null) return null;
  const dates = [...new Set(rows.filter((r) => (r.branchId ?? DEFAULT_BRANCH_ID) === branch.id).map((r) => r.date))].sort();
  if (!dates.length) return null;
  if (opened === true ? dates[0] <= rowsFrom : opened < rowsFrom) return null;
  const b = { id: branch.id, name: "", openedOn: branch.openedOn };
  return dates.find((d) => (opened === true || d >= opened) && read(b, d).kind === "satis") ?? null;
}

/**
 * Kalan ve eksik günlerin kasa cirosu şube şube (§4). Geçmiş: kesim − 55 → kesim arasındaki satışlı günler (Kıyas'ın
 * hücresi; kapalı, satışsız ve verisi olmayan gün gözlem değil), şubenin ilk satış günü hariç. Kalan ya da eksik her gün
 * haftanın aynı gününün en yeni 4 gözleminden; 2'den azsa son 28 günün bütün gözlemlerinden ("genel"). 14'ten az gözlemi
 * olan şube "kaba": her gün bütün gözlemlerin ortancası; hiç gözlemi yoksa "yok" (kalanı 0)
 */
export function revenueOutlook(input: OutlookInput): BranchOutlook[] {
  const { month, branches, rows, switchDays, closedByBranch, cutoffs } = input;
  const closedSets = new Map(branches.map((b) => [b.id, new Set(closedByBranch[b.id] ?? [])]));
  const read = cellReader({
    rows,
    branches,
    today: `${month}-01`,
    switchDays,
    isClosed: (branchId, date) => closedSets.get(branchId)?.has(date) ?? false,
  });
  const rowsFrom = addDays(`${month}-01`, -TILL_RECENT_DAYS);
  return branches.map((b): BranchOutlook => {
    const c = cutoffs[b.id] ?? { cutoff: addDays(`${month}-01`, -1), missing: [] };
    const closed = closedSets.get(b.id) ?? new Set<string>();
    const opening = openingDayOf(b, rows, read, rowsFrom);
    // Geçmiş, en yeniden eskiye
    const history: { date: string; value: number }[] = [];
    for (let d = c.cutoff, from = addDays(c.cutoff, -(AY_SONU.HISTORY_DAYS - 1)); d >= from; d = addDays(d, -1)) {
      if (d === opening) continue;
      const cell = read(b, d);
      if (cell.kind === "satis") history.push({ date: d, value: cell.revenue });
    }
    const observed = history.length;
    const state: BranchOutlook["state"] = observed === 0 ? "yok" : observed < AY_SONU.MIN_DAYS ? "kaba" : "haftalik";
    const ahead = aheadOf(month, c.cutoff, b.openedOn, closed);
    const missing = [...new Set(c.missing)].filter((d) => d.slice(0, 7) === month && d <= c.cutoff && !closed.has(d) && !(b.openedOn && d < b.openedOn));
    const all = history.map((h) => h.value);
    const recentFrom = addDays(c.cutoff, -(AY_SONU.FALLBACK_DAYS - 1));
    const recent = history.filter((h) => h.date >= recentFrom).map((h) => h.value);
    const estimate = (date: string): Pick<DayEstimate, "value" | "basis" | "samples"> => {
      if (state === "yok") return { value: ZERO, basis: "kaba", samples: 0 };
      if (state === "kaba") return { value: halves(all), basis: "kaba", samples: observed };
      const w = weekdayOf(date);
      const same = history.filter((h) => weekdayOf(h.date) === w).slice(0, AY_SONU.PER_WEEKDAY).map((h) => h.value);
      if (same.length >= AY_SONU.MIN_PER_WEEKDAY) return { value: halves(same), basis: "hafta-gunu", samples: same.length };
      const pool = recent.length ? recent : all;
      return { value: halves(pool), basis: "genel", samples: pool.length };
    };
    const days = [...missing.map((date) => ({ date, missing: true })), ...ahead.days.map((date) => ({ date, missing: false }))]
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
      .map(({ date, missing: m }): DayEstimate => ({ date, branchId: b.id, ...estimate(date), missing: m }));
    return {
      branchId: b.id,
      name: b.name,
      cutoff: c.cutoff,
      observed,
      state,
      days,
      closedAhead: ahead.closed,
      total: days.reduce((a, d) => addRange(a, d.value), ZERO),
    };
  });
}

/** Hesabın düz sayıları (altın testler bunu elle kurar) */
export interface AySonuNumbers {
  month: string;
  dim: number;
  scope: { kind: "tumu" } | { kind: "sube"; id: string; name: string };
  todate: {
    /** Rk: kasa cirosu, KDV dahil */
    revenueKasa: number | null;
    /** Kasanın KDV hariç cirosu */
    revenueNet: number | null;
    /** Online, KDV hariç (şubede 0) */
    site: number;
    /** R: TOPLAM CİRO (KDV hariç) */
    total: number;
    cogs: number;
    posCommission: number;
    invoiceCommission: number;
    /** S: personel + faturalar + kira + genel */
    fixed: number;
    /** B: Gelir-gider'in KÂR / ZARAR'ı */
    profit: number;
    openDays: number;
    prorationDays: number;
    /** Kesimin ayın kaçıncı günü olduğu (ay bilgisi yoksa 0) */
    cutoffDay: number;
    cogsMethod: CogsMethod | null;
    cogsInfo: string | null;
  };
  /** S_son: motorun ay sonu görünümünde aynı dört bölüm */
  fixedEnd: number;
  shared: { total: number; hidden: boolean } | null;
  prev: { total: number; revenueKasa: number | null; revenueNet: number | null; cogs: number; posCommission: number; invoiceCommission: number } | null;
  /** E satırları */
  estimates: readonly { key: string; label: string; amount: number; source: string }[];
  outlook: readonly BranchOutlook[];
  /** N */
  remainingDays: number;
  /** s */
  siteRemaining: number;
  kdv: number;
  target: number | null;
  /** Bölüm bölüm bugüne kadar ve ay sonu (döküm, §12.5); verilmezse döküm yalnız toplamlarla */
  sections?: { todate: Record<FixedSection | "komisyon", number>; end: Record<FixedSection | "komisyon", number> };
  /** Ay bilgisi elle yazılmış ve kasa raporları daha ileri bir günü gösteriyor (not `elle-ay`; "Tümü"de şube adıyla) */
  manualMonths?: readonly { name: string | null; typed: number; kasa: number }[];
  /** Vardiya'da ayın kalanı planlanmamış part-time kişi sayısı (not `parttime-plan`; kişi adı yok) */
  partTimeUnplanned?: number;
}

export type AySonuNoteCode =
  | "zarar"
  | "katki-negatif"
  | "katki-dusuk"
  | "eksik-gun"
  | "elle-ay"
  | "tahmini-gider"
  | "komisyon-gecikme"
  | "mal-fatura"
  | "ay-basi"
  | "kaba-sube"
  | "veri-yok-sube"
  | "parttime-plan"
  | "isletme-geneli"
  | "erken"
  | "oran-yok";

export interface AySonu {
  month: string;
  dim: number;
  scope: AySonuNumbers["scope"];
  state: "tahmin" | "erken";
  quality: "iyi" | "az-veri" | null;
  basis: { observed: number; branches: { id: string; name: string; observed: number; state: BranchOutlook["state"] }[] };
  todate: AySonuNumbers["todate"];
  ratios: {
    cogs: number;
    pos: number;
    invoice: number;
    variable: number;
    contribution: number;
    /** q: kasa cirosunu KDV hariçe çeviren oran */
    netRatio: number;
    source: "bu-ay" | "gecen-ay";
    commissionLag: boolean;
  } | null;
  remaining: { days: number; kasa: Range | null; perDay: Range | null; site: number; dayList: DayEstimate[]; closed: { date: string; branchId: string }[] };
  fixedEnd: { engine: number; estimates: AySonuNumbers["estimates"]; commissionLag: number; total: number };
  sections: AySonuNumbers["sections"] | null;
  /** Ay sonu kârı; "erken"de ya da oran yokken null */
  profit: Range | null;
  /** Ay sonu ciro, KDV hariç */
  revenueEnd: Range | null;
  breakEven: { kasaMonth: number; done: number; remaining: number; perDay: number | null; covered: boolean } | null;
  target: { amount: number; remaining: number; perDay: number | null; reached: boolean } | null;
  notes: { code: AySonuNoteCode; data: Record<string, string | number> }[];
  /** Zil ve haftalık özetin koşulu (§11); yoksa null */
  alert: { loss: number; perDay: number | null; recentPerDay: number | null; step: number } | null;
}

/** Oran karşılaştırmalarının kayan nokta payı */
const EPS = 1e-9;

/** q (§3.1): KDV hariç ÷ KDV dahil kasa cirosu; ikisi de > 0 değilse null */
const netRatioOf = (kasa: number | null | undefined, net: number | null | undefined) => (kasa && net && kasa > 0 && net > 0 ? net / kasa : null);

/** Ay sonu tahmini (§4-§8, §11): düz sayılardan */
export function aySonu(n: AySonuNumbers): AySonu {
  const t = n.todate;
  const R = t.total;
  const N = n.remainingDays;
  const s = n.siteRemaining;
  const E = sum(n.estimates.map((e) => e.amount));
  const notes: AySonu["notes"] = [];
  const q = netRatioOf(t.revenueKasa, t.revenueNet) ?? netRatioOf(n.prev?.revenueKasa, n.prev?.revenueNet) ?? 1 / (1 + n.kdv);

  // §5: değişken maliyet oranı
  const prevRatio = n.prev && n.prev.total > 0 ? { cogs: n.prev.cogs / n.prev.total, pos: n.prev.posCommission / n.prev.total, invoice: n.prev.invoiceCommission / n.prev.total } : null;
  let ratios: AySonu["ratios"] = null;
  let commissionLag = 0;
  const ratioNotes: AySonu["notes"] = [];
  const ratioOf = (cogs: number, pos: number, invoice: number, source: "bu-ay" | "gecen-ay", lag: boolean): NonNullable<AySonu["ratios"]> => {
    const variable = cogs + pos + invoice;
    return { cogs, pos, invoice, variable, contribution: 1 - variable, netRatio: q, source, commissionLag: lag };
  };
  if (t.openDays >= AY_SONU.RATIO_MIN_OPEN_DAYS && R > 0) {
    let cogs = t.cogs / R;
    const pos = t.posCommission / R;
    let invoice = t.invoiceCommission / R;
    let lag = false;
    // Komisyon faturaları haftalık ve gecikmeli gelir (yalnız "Tümü"; şubede komisyon faturası yok)
    if (n.scope.kind === "tumu" && prevRatio && prevRatio.invoice > 0 && invoice < prevRatio.invoice * AY_SONU.COMMISSION_LAG) {
      commissionLag = (prevRatio.invoice - invoice) * R;
      invoice = prevRatio.invoice;
      lag = true;
      ratioNotes.push({ code: "komisyon-gecikme", data: { f: prevRatio.invoice } });
    }
    // Hiç sayım yokken mal maliyeti alınan faturalardır, gecikmeli düşer: geçen ayın oranı
    if (t.cogsMethod === null && prevRatio) {
      cogs = prevRatio.cogs;
      ratioNotes.push({ code: "mal-fatura", data: { m: prevRatio.cogs } });
    }
    ratios = ratioOf(cogs, pos, invoice, "bu-ay", lag);
  } else if (prevRatio) {
    ratios = ratioOf(prevRatio.cogs, prevRatio.pos, prevRatio.invoice, "gecen-ay", false);
    ratioNotes.push({ code: "ay-basi", data: {} });
  }
  const c = ratios?.contribution ?? null;
  // Oranın sınırları kayan nokta payıyla: 1 − (0,88 + 0,02) 0,09999999999999998 çıkar, %10 sınırını geçmiş sayılmaz
  const positive = c !== null && c > EPS;
  const low = positive && c! < AY_SONU.LOW_CONTRIBUTION - EPS;

  // §4.5: tahmin var mı
  const outlook = n.outlook;
  const estDays = sum(outlook.map((o) => o.days.length));
  const canEstimate = outlook.some((o) => o.state === "haftalik") || estDays === 0;
  const state: AySonu["state"] = ratios && canEstimate ? "tahmin" : "erken";
  const kasa = state === "tahmin" ? outlook.reduce((a, o) => addRange(a, o.total), ZERO) : null;

  // §7: ay sonu kârı
  const A = t.profit - (n.fixedEnd - t.fixed) - E - commissionLag;
  let profit: Range | null = null;
  let revenueEnd: Range | null = null;
  if (kasa && c !== null) {
    const of = (k: number) => A + (q * k + s) * c;
    const [a, b] = [of(kasa.low), of(kasa.high)];
    profit = { low: Math.min(a, b), mid: of(kasa.mid), high: Math.max(a, b) };
    revenueEnd = { low: R + q * kasa.low + s, mid: R + q * kasa.mid + s, high: R + q * kasa.high + s };
  }

  // §8: başabaş (KDV dahil kasa cirosu)
  const Rk = t.revenueKasa ?? 0;
  let breakEven: AySonu["breakEven"] = null;
  if (positive) {
    const k0 = (-A / c! - s) / q;
    const remaining = Math.max(0, k0);
    breakEven = { kasaMonth: Rk + k0, done: Rk, remaining, perDay: N > 0 ? remaining / N : null, covered: k0 <= 0 };
  }

  // §9: hedef kâr
  let target: AySonu["target"] = null;
  if (n.target !== null && n.target !== undefined) {
    const T = n.target;
    if (positive) {
      const kT = ((T - A) / c! - s) / q;
      const remaining = Math.max(0, kT);
      target = { amount: T, remaining, perDay: N > 0 ? remaining / N : null, reached: profit ? profit.mid >= T : kT <= 0 };
    } else target = { amount: T, remaining: 0, perDay: null, reached: profit ? profit.mid >= T : false };
  }

  // §11: zil ve haftalık özetin ortak koşulu
  let alert: AySonu["alert"] = null;
  if (state === "tahmin" && profit && revenueEnd && t.cutoffDay >= AY_SONU.ALERT_MIN_DAY && profit.mid < 0) {
    const loss = -profit.mid;
    if (loss >= Math.max(AY_SONU.ALERT_MIN_TL, revenueEnd.mid * AY_SONU.ALERT_MIN_SHARE)) {
      alert = { loss, perDay: breakEven?.perDay ?? null, recentPerDay: kasa && N > 0 ? kasa.mid / N : null, step: Math.floor(loss / AY_SONU.ALERT_STEP_TL) };
    }
  }

  // Kalite (§4.5): her kalan gün haftanın gününden en az 3 gözlemle ve her şubenin en az 21 günü varsa "iyi"
  const quality: AySonu["quality"] =
    state !== "tahmin"
      ? null
      : outlook.every((o) => o.state === "haftalik" && o.observed >= AY_SONU.GOOD_DAYS && o.days.every((d) => d.basis === "hafta-gunu" && d.samples >= AY_SONU.GOOD_PER_WEEKDAY))
        ? "iyi"
        : "az-veri";

  // Notlar (§12.4), önem sırasıyla
  const observedMax = Math.max(0, ...outlook.map((o) => o.observed));
  if (!ratios) notes.push({ code: "oran-yok", data: {} });
  else if (!canEstimate) notes.push({ code: "erken", data: { n: observedMax } });
  if (profit && profit.mid < 0) {
    notes.push({
      code: "zarar",
      data: {
        loss: -profit.mid,
        days: N,
        ...(breakEven?.perDay !== null && breakEven?.perDay !== undefined ? { perDay: breakEven.perDay } : {}),
        ...(kasa && N > 0 ? { recent: kasa.mid / N } : {}),
        ...(ratios && !positive ? { v: ratios.variable } : {}),
      },
    });
  }
  if (ratios && !positive) notes.push({ code: "katki-negatif", data: { v: ratios.variable } });
  else if (ratios && low) notes.push({ code: "katki-dusuk", data: { c: c! } });
  const missingDays = [...new Set(outlook.flatMap((o) => o.days.filter((d) => d.missing).map((d) => d.date)))].sort();
  if (missingDays.length) notes.push({ code: "eksik-gun", data: { n: missingDays.length, days: missingDays.join(","), first: missingDays[0] } });
  for (const m of n.manualMonths ?? []) notes.push({ code: "elle-ay", data: { n: m.typed, m: m.kasa, ...(m.name ? { name: m.name } : {}) } });
  if (n.estimates.length) notes.push({ code: "tahmini-gider", data: { n: n.estimates.length, labels: n.estimates.map((e) => e.label).join(", "), total: E } });
  notes.push(...ratioNotes);
  if (n.scope.kind === "tumu") {
    for (const o of outlook) {
      if (o.state === "kaba") notes.push({ code: "kaba-sube", data: { name: o.name, n: o.observed } });
      else if (o.state === "yok") notes.push({ code: "veri-yok-sube", data: { name: o.name } });
    }
  }
  if ((n.partTimeUnplanned ?? 0) > 0 && N > 0) notes.push({ code: "parttime-plan", data: { n: n.partTimeUnplanned! } });
  if (n.scope.kind === "sube" && n.shared && (n.shared.hidden || n.shared.total > 0)) {
    notes.push({ code: "isletme-geneli", data: { total: n.shared.total, hidden: n.shared.hidden ? 1 : 0 } });
  }

  const dayList = outlook
    .flatMap((o) => o.days)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.branchId < b.branchId ? -1 : a.branchId > b.branchId ? 1 : 0));
  const closedList = outlook.flatMap((o) => o.closedAhead.map((date) => ({ date, branchId: o.branchId }))).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  return {
    month: n.month,
    dim: n.dim,
    scope: n.scope,
    state,
    quality,
    basis: { observed: sum(outlook.map((o) => o.observed)), branches: outlook.map((o) => ({ id: o.branchId, name: o.name, observed: o.observed, state: o.state })) },
    todate: t,
    ratios,
    remaining: {
      days: N,
      kasa,
      perDay: kasa && N > 0 ? { low: kasa.low / N, mid: kasa.mid / N, high: kasa.high / N } : null,
      site: s,
      dayList,
      closed: closedList,
    },
    fixedEnd: { engine: n.fixedEnd, estimates: n.estimates, commissionLag, total: n.fixedEnd + E },
    sections: n.sections ?? null,
    profit,
    revenueEnd,
    breakEven,
    target,
    notes,
    alert,
  };
}

/** Gelir-gider'in sabit gider bölümleri (S) */
const fixedOf = (pm: PnlMonthCalc) => pm.sections.personel + pm.sections.faturalar + pm.sections.kira + pm.sections.genel;
/** Banka POS komisyonu hücresi; komisyon bölümünün kalanı komisyon faturalarıdır (şube seçiliyken yok) */
const posOf = (pm: PnlMonthCalc) => pm.cells.get("commission:pos")?.value ?? 0;

/**
 * Modelden girdi ve hesap, süren ay (model.currentMonth) için: pnlMonth(ay), pnlMonth(ay, { monthEnd }),
 * pnlMonth(ay − 1), monthlyExpensePlan(ay), Gelir-gider'in elle satırları (son iki kapanmış ay), veri kümesinin üç
 * alanı. Online kanal seçiliyse ya da kapsamda açık fiziksel şube yoksa null. `today` iş günüdür
 * (src/lib/cash-report.ts › businessDate): online satışın kaydı bu ay çekilmemişse kalan payının günü ondan
 */
export function aySonuOf(model: Model, opts: { today: string; target: number | null }): AySonu | null {
  const ds = model.ds;
  if (ds.branchView?.kind === "online") return null;
  const branches = ds.viewBranches ?? [];
  if (!branches.length) return null;
  const month = model.currentMonth;
  const dim = daysInMonth(month);
  const view = ds.branchView ?? null;
  const pm = model.pnlMonth(month);
  const info = pm.info;
  // Şubenin ay bilgisi: şube seçiliyken ayın kendisi, "Tümü"de şube şube (motorun branchDays'iyle aynı kaynak)
  const infoOf = (id: string): Month | undefined => (view ? info : info?.byBranch ? info.byBranch[id] : branches.length === 1 ? info : undefined);
  const cutoffs = Object.fromEntries(branches.map((b) => [b.id, { cutoff: cutoffOf(infoOf(b.id), month), missing: missingOf(infoOf(b.id)) }]));
  const outlook = revenueOutlook({
    month,
    branches,
    rows: ds.tillRecent ?? [],
    switchDays: ds.posSwitchDays ?? {},
    closedByBranch: ds.closedByBranch ?? {},
    cutoffs,
  });

  // N (§4.2): tek şubede şubenin kalan günü; "Tümü"de Tümü'nün kesiminden sonraki günler, bütün şubelerin kapalı
  // işaretli olduğu (ya da hiçbir şubenin açık olmadığı) günler hariç
  const scopeCutoff = view ? cutoffs[branches[0].id].cutoff : cutoffOf(info, month);
  let remainingDays: number;
  if (view) remainingDays = outlook[0].days.filter((d) => !d.missing).length;
  else {
    const closedSets = new Map(branches.map((b) => [b.id, new Set(ds.closedByBranch?.[b.id] ?? [])]));
    remainingDays = aheadOf(month, scopeCutoff, null, new Set()).days.filter((d) =>
      branches.some((b) => (!b.openedOn || b.openedOn <= d) && !closedSets.get(b.id)!.has(d)),
    ).length;
  }

  // Motorun ay sonu görünümü (§6.1): ayın tahmini açık günü = bugüne kadarki açık gün + kalan ve eksik günler
  const endOf = (i: Month | undefined, extra: number) => Math.min(dim, (i?.openDays ?? 0) + extra);
  const monthEnd: MonthEndDays = view
    ? { openDays: endOf(info, outlook[0].days.length) }
    : {
        openDays: endOf(info, remainingDays + missingOf(info).length),
        byBranch: Object.fromEntries(outlook.map((o) => [o.branchId, endOf(infoOf(o.branchId), o.days.length)])),
      };
  const pmEnd = model.pnlMonth(month, { monthEnd });

  const pmPrev = model.pnlMonth(shiftMonth(month, -1));
  const prevTotal = pmPrev.revenueTotalNet ?? 0;
  const prev =
    prevTotal > 0
      ? {
          total: prevTotal,
          revenueKasa: pmPrev.revenue,
          revenueNet: pmPrev.revenueNet,
          cogs: pmPrev.cogs,
          posCommission: posOf(pmPrev),
          invoiceCommission: pmPrev.sections.komisyon - posOf(pmPrev),
        }
      : null;

  // §6.2: henüz girilmemiş tekrarlayan giderler
  const estimates: { key: string; label: string; amount: number; source: string }[] = [];
  for (const x of model.monthlyExpensePlan(month)) {
    const missing = x.amount - x.entered;
    if (x.source !== "carried" || !(missing > 0.005)) continue;
    estimates.push({ key: `expense:${x.cat.id}`, label: x.cat.name, amount: missing, source: x.entered > 0.005 ? "geçen ayın tutarı; bu ay daha az girildi" : "geçen ayın tutarı; bu ay girilmedi" });
  }
  if (!view) {
    const entries = new Map(ds.pnlEntries.map((e) => [`${e.month}|${e.rowKey}`, e.amount]));
    const [m1, m2] = [shiftMonth(month, -1), shiftMonth(month, -2)];
    for (const row of MANUAL_PNL_ROWS) {
      if (row.section === "mal" || entries.has(`${month}|${row.key}`)) continue;
      const [a1, a2] = [entries.get(`${m1}|${row.key}`) ?? 0, entries.get(`${m2}|${row.key}`) ?? 0];
      if (a1 > 0 && a2 > 0) estimates.push({ key: row.key, label: row.label, amount: a1, source: "geçen ayın tutarı; bu ay yazılmadı" });
    }
  }

  // §4.6: online satışın kalan payı, düz tempoyla (yalnız "Tümü")
  let siteRemaining = 0;
  const site = pm.site;
  if (!view && site && site.total > 0) {
    const rec = model.siteSales(month);
    const pulled = rec ? dayTR(rec.pulledAt) : "";
    const ref = pulled.slice(0, 7) === month ? pulled : opts.today;
    const g = ref.slice(0, 7) === month ? dayOf(ref) - 1 : 0;
    siteRemaining = g >= 1 ? (site.total / g) * (dim - g) : 0;
  }

  // Not `elle-ay` (§12.4) ve `parttime-plan` (§6.3)
  const manualMonths = branches.flatMap((b) => {
    const i = infoOf(b.id);
    const kasaDays = i?.kasa?.values.openDays ?? null;
    if (!i || i.sources?.posRevenue !== "manual" || kasaDays === null || !(kasaDays > (i.openDays ?? 0))) return [];
    return [{ name: view ? null : b.name, typed: i.openDays ?? 0, kasa: kasaDays }];
  });
  const lastPlanned = new Map<string, string>();
  for (const d of ds.shifts ?? []) {
    if (d.date.slice(0, 7) !== month) continue;
    const k = `${d.branchId}|${d.personRef}`;
    if ((lastPlanned.get(k) ?? "") < d.date) lastPlanned.set(k, d.date);
  }
  const partTimeUnplanned = model.personnelFor(month).rows.filter((r) => {
    if (!isPartTime(r.staff)) return false;
    const ref = staffShiftRef(r.staff);
    if (!ref) return false;
    const branchId = r.staff.branchId ?? DEFAULT_BRANCH_ID;
    const cutoff = cutoffs[branchId]?.cutoff ?? scopeCutoff;
    return (lastPlanned.get(`${branchId}|${ref}`) ?? "") < cutoff;
  }).length;

  const sectionsOf = (p: PnlMonthCalc) => ({ ...p.sections });
  return aySonu({
    month,
    dim,
    scope: view ? { kind: "sube", id: view.id, name: view.name } : { kind: "tumu" },
    todate: {
      revenueKasa: pm.revenue,
      revenueNet: pm.revenueNet,
      site: site?.total ?? 0,
      total: pm.revenueTotalNet ?? 0,
      cogs: pm.cogs,
      posCommission: posOf(pm),
      invoiceCommission: pm.sections.komisyon - posOf(pm),
      fixed: fixedOf(pm),
      profit: pm.profit,
      openDays: pm.openDays,
      prorationDays: pm.prorationDays,
      cutoffDay: scopeCutoff >= `${month}-01` ? dayOf(scopeCutoff) : 0,
      cogsMethod: pm.cogsMethod,
      cogsInfo: pm.cogsInfo,
    },
    fixedEnd: fixedOf(pmEnd),
    shared: view ? { total: pmEnd.shared.total, hidden: Boolean(pmEnd.shared.hidden) } : null,
    prev,
    estimates,
    outlook,
    remainingDays,
    siteRemaining,
    kdv: model.settings.kdv,
    target: opts.target,
    sections: { todate: sectionsOf(pm), end: sectionsOf(pmEnd) },
    manualMonths,
    partTimeUnplanned,
  });
}
