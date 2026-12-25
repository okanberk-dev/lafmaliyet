// Şube karşılaştırma (Raporlar › Şube karşılaştırma; docs/RAPORLAR.md): seçilen aylar için şubeler yan yana. Saf:
// rakamları yükleyici verir (src/server/data/sube-karsilastirma.ts), her biri başka bir ekranın rakamıdır (Gelir-gider'in
// ay hesabı, Zayi & ikram'ın ay özeti, kasa raporları, Kıyas'ın fiş kuralı); burada yalnız toplanır ve orana çevrilir.
// Testi tests/sube-karsilastirma.test.ts.

import type { Dil } from "./dil";
import type { KiyasCell } from "./kiyas";
import { raporSatirMetin } from "./rapor-satir-metin";

/** Bir şubenin bir ayı. "Bilinmiyor" null'dır, sıfır değildir (ciro girilmemiş ay, fiş sayısı yazılmamış gün) */
export interface BranchMonthFigures {
  /** Kasa cirosu, KDV dahil, ödenmez / ikram hariç (Gelir-gider'in ciro hücresi); girilmediyse null */
  revenue: number | null;
  /** Kârın ve oranların cirosu, KDV hariç (Gelir-gider: kasa + online); yoksa null */
  revenueNet: number | null;
  /** Açık gün (Gelir-gider); bilinmiyorsa null */
  openDays: number | null;
  /** Mal maliyeti (KDV hariç; şubede satışından reçeteye göre) */
  cogs: number;
  /** Personel gideri (işveren maliyeti; Gelir-gider'in personel bölümü) */
  labor: number;
  /** Mal maliyeti ve bütün giderler */
  expenses: number;
  profit: number;
  /** Z'deki ödenmez / ikram tutarı (menü fiyatıyla); girilmediyse null */
  offRevenue: number | null;
  /** Z'deki indirim; girilmediyse null */
  discounts: number | null;
  /** Kayıtlı zayinin ve ikramın malzeme maliyeti (Zayi & ikram'ın ay özeti) */
  zayiCost: number;
  ikramCost: number;
  /** Kasa raporlarının kasa farkı toplamı (eksik eksi, fazla artı) ve rapor girilen gün; rapor yoksa null ve 0 */
  cashDiff: number | null;
  cashDiffDays: number;
  /** Fiş (adisyon) sayısı ve o günlerin cirosu: sepet yalnız fişi bilinen günlerden */
  receipts: number | null;
  receiptRevenue: number;
}

export const EMPTY_FIGURES: BranchMonthFigures = {
  revenue: null,
  revenueNet: null,
  openDays: null,
  cogs: 0,
  labor: 0,
  expenses: 0,
  profit: 0,
  offRevenue: null,
  discounts: null,
  zayiCost: 0,
  ikramCost: 0,
  cashDiff: null,
  cashDiffDays: 0,
  receipts: null,
  receiptRevenue: 0,
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** null'lar atlanarak toplam; hepsi null ise null (bilinmeyen sıfır sayılmaz) */
function sumKnown(xs: readonly (number | null)[]): number | null {
  const known = xs.filter((x): x is number => x !== null);
  return known.length ? r2(known.reduce((a, b) => a + b, 0)) : null;
}

/** Ayların toplamı (dönem sütunu) ya da şubelerin toplamı */
export function sumFigures(list: readonly BranchMonthFigures[]): BranchMonthFigures {
  const of = (k: keyof BranchMonthFigures) => list.map((f) => f[k] as number | null);
  const total = (k: keyof BranchMonthFigures) => r2(list.reduce((a, f) => a + ((f[k] as number | null) ?? 0), 0));
  return {
    revenue: sumKnown(of("revenue")),
    revenueNet: sumKnown(of("revenueNet")),
    openDays: sumKnown(of("openDays")),
    cogs: total("cogs"),
    labor: total("labor"),
    expenses: total("expenses"),
    profit: total("profit"),
    offRevenue: sumKnown(of("offRevenue")),
    discounts: sumKnown(of("discounts")),
    zayiCost: total("zayiCost"),
    ikramCost: total("ikramCost"),
    cashDiff: sumKnown(of("cashDiff")),
    cashDiffDays: total("cashDiffDays"),
    receipts: sumKnown(of("receipts")),
    receiptRevenue: total("receiptRevenue"),
  };
}

export type CompareFormat = "tl" | "pct" | "int";

export interface CompareRowDef {
  key: string;
  label: string;
  format: CompareFormat;
  /** Satırın açıklaması (⚠ değil, bilgi): rakam hangi ekranın rakamı */
  hint: string;
  /** Küçük olan mı iyi (gider, oran, fark); "en iyi" işareti buna göre. Yönü olmayan satırda undefined */
  better?: "high" | "low" | "zero";
  value: (f: BranchMonthFigures) => number | null;
}

const share = (num: number | null, den: number | null): number | null => (num === null || !den || den <= 0 ? null : num / den);

const satir = raporSatirMetin.tr.satir;

/** Karşılaştırmanın satırları, ekranda bu sırayla. Adları Türkçedir; ekran kişinin dilindekini `karsilastirmaSatiri`ndan yazar */
export const COMPARE_ROWS: readonly CompareRowDef[] = [
  { key: "ciro", label: satir.ciro.ad, format: "tl", better: "high", hint: satir.ciro.ipucu, value: (f) => f.revenue },
  { key: "acik-gun", label: satir["acik-gun"].ad, format: "int", hint: satir["acik-gun"].ipucu, value: (f) => f.openDays },
  { key: "gunluk", label: satir.gunluk.ad, format: "tl", better: "high", hint: satir.gunluk.ipucu, value: (f) => share(f.revenue, f.openDays) },
  { key: "fis", label: satir.fis.ad, format: "int", better: "high", hint: satir.fis.ipucu, value: (f) => f.receipts },
  {
    key: "sepet",
    label: satir.sepet.ad,
    format: "tl",
    better: "high",
    hint: satir.sepet.ipucu,
    value: (f) => (f.receipts ? r2(f.receiptRevenue / f.receipts) : null),
  },
  { key: "kasa-farki", label: satir["kasa-farki"].ad, format: "tl", better: "zero", hint: satir["kasa-farki"].ipucu, value: (f) => f.cashDiff },
  { key: "ikram", label: satir.ikram.ad, format: "tl", better: "low", hint: satir.ikram.ipucu, value: (f) => f.offRevenue },
  { key: "ikram-oran", label: satir["ikram-oran"].ad, format: "pct", better: "low", hint: satir["ikram-oran"].ipucu, value: (f) => share(f.offRevenue, f.revenue) },
  { key: "indirim", label: satir.indirim.ad, format: "tl", better: "low", hint: satir.indirim.ipucu, value: (f) => f.discounts },
  { key: "zayi", label: satir.zayi.ad, format: "tl", better: "low", hint: satir.zayi.ipucu, value: (f) => f.zayiCost },
  { key: "ikram-maliyet", label: satir["ikram-maliyet"].ad, format: "tl", better: "low", hint: satir["ikram-maliyet"].ipucu, value: (f) => f.ikramCost },
  { key: "ciro-net", label: satir["ciro-net"].ad, format: "tl", better: "high", hint: satir["ciro-net"].ipucu, value: (f) => f.revenueNet },
  { key: "mal", label: satir.mal.ad, format: "tl", better: "low", hint: satir.mal.ipucu, value: (f) => f.cogs },
  { key: "mal-oran", label: satir["mal-oran"].ad, format: "pct", better: "low", hint: satir["mal-oran"].ipucu, value: (f) => share(f.cogs, f.revenueNet) },
  { key: "iscilik", label: satir.iscilik.ad, format: "tl", better: "low", hint: satir.iscilik.ipucu, value: (f) => f.labor },
  { key: "iscilik-oran", label: satir["iscilik-oran"].ad, format: "pct", better: "low", hint: satir["iscilik-oran"].ipucu, value: (f) => share(f.labor, f.revenueNet) },
  { key: "gider", label: satir.gider.ad, format: "tl", better: "low", hint: satir.gider.ipucu, value: (f) => f.expenses },
  { key: "kar", label: satir.kar.ad, format: "tl", better: "high", hint: satir.kar.ipucu, value: (f) => (f.revenueNet === null ? null : f.profit) },
  { key: "kar-oran", label: satir["kar-oran"].ad, format: "pct", better: "high", hint: satir["kar-oran"].ipucu, value: (f) => (f.revenueNet === null ? null : share(f.profit, f.revenueNet)) },
];

/** Satırın kişinin dilindeki adı ve açıklaması (Türkçesi `COMPARE_ROWS`'unkiyle aynı) */
export const karsilastirmaSatiri = (key: string, dil: Dil): { ad: string; ipucu: string } => raporSatirMetin(dil).satir[key as keyof typeof satir];

export interface CompareBranchInput {
  id: string;
  name: string;
  /** Ay (YYYY-MM) → rakamlar; ayı olmayan şube o ay boş (EMPTY_FIGURES) */
  months: Readonly<Record<string, BranchMonthFigures>>;
}

export interface CompareCell {
  value: number | null;
  /** Yönü olan satırda en iyi şube (en az iki şubenin rakamı biliniyorsa ve eşit değillerse) */
  best: boolean;
}

export interface CompareRow {
  def: CompareRowDef;
  /** Şubelerin sırasıyla */
  cells: CompareCell[];
}

export interface ComparePeriod {
  /** "YYYY-MM" ya da dönem toplamı için "toplam" */
  key: string;
  rows: CompareRow[];
}

function bestIndex(def: CompareRowDef, values: readonly (number | null)[]): number {
  if (!def.better) return -1;
  const known = values.flatMap((v, i) => (v === null ? [] : [{ v, i }]));
  if (known.length < 2) return -1;
  const score = (v: number) => (def.better === "high" ? v : def.better === "low" ? -v : -Math.abs(v));
  const sorted = [...known].sort((a, b) => score(b.v) - score(a.v));
  return Math.abs(score(sorted[0].v) - score(sorted[1].v)) < 0.005 ? -1 : sorted[0].i;
}

function periodRows(figures: readonly BranchMonthFigures[]): CompareRow[] {
  return COMPARE_ROWS.map((def) => {
    const values = figures.map((f) => def.value(f));
    const best = bestIndex(def, values);
    return { def, cells: values.map((value, i) => ({ value, best: i === best })) };
  });
}

/**
 * Karşılaştırma: önce dönemin toplamı (birden çok ay seçiliyse), sonra aylar yeniden eskiye. Oranlar toplamların
 * oranıdır (ayların oranlarının ortalaması değil)
 */
export function branchCompare(branches: readonly CompareBranchInput[], months: readonly string[]): ComparePeriod[] {
  const at = (b: CompareBranchInput, m: string) => b.months[m] ?? EMPTY_FIGURES;
  const out: ComparePeriod[] = [];
  if (months.length > 1) out.push({ key: "toplam", rows: periodRows(branches.map((b) => sumFigures(months.map((m) => at(b, m))))) });
  for (const m of [...months].sort().reverse()) out.push({ key: m, rows: periodRows(branches.map((b) => at(b, m))) });
  return out;
}

/** Seçilebilen dönem uzunlukları (ay) */
export const COMPARE_SPANS = [1, 3, 6, 12] as const;

/** `last` ayında biten `span` ay, eskiden yeniye ("2026-11", 3 → Eylül, Ekim, Kasım) */
export function monthsEnding(last: string, span: number): string[] {
  const [y, m] = last.split("-").map(Number);
  const out: string[] = [];
  for (let i = span - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** URL'deki ?sure= değeri (1, 3, 6, 12); geçersizse 3 */
export function spanParam(raw: string | string[] | undefined): (typeof COMPARE_SPANS)[number] {
  const v = Number(Array.isArray(raw) ? raw[0] : raw);
  return (COMPARE_SPANS as readonly number[]).includes(v) ? (v as (typeof COMPARE_SPANS)[number]) : 3;
}

/** Ayın günleri, `to` dahil (YYYY-MM-DD); `to` ayın içindeyse orada kesilir, aydan önceyse boş */
export function monthDays(month: string, to: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: string[] = [];
  for (let d = 1; d <= dim; d++) {
    const day = `${month}-${String(d).padStart(2, "0")}`;
    if (day > to) break;
    out.push(day);
  }
  return out;
}

/**
 * Fiş sayısı ve fişi bilinen günlerin cirosu, Kıyas'ın şube-gün hücrelerinden (src/lib/kiyas.ts cellReader; fiş kuralı
 * aynı: satış varken 0 fiş bilinmiyor): satış olan ve fişi yazılmış gün sayılır, fişi bilinmeyen günün cirosu sepete
 * girmez. Hiçbir günün fişi yoksa `receipts` null
 */
export function receiptFigures(cells: readonly KiyasCell[]): Pick<BranchMonthFigures, "receipts" | "receiptRevenue"> {
  let receipts = 0;
  let revenue = 0;
  let known = 0;
  for (const c of cells) {
    if (c.kind !== "satis" || c.receipts === null) continue;
    known++;
    receipts += c.receipts;
    revenue += c.revenue;
  }
  return known ? { receipts, receiptRevenue: r2(revenue) } : { receipts: null, receiptRevenue: 0 };
}

/** Kasa raporlarının kasa farkı şube ve ay başına (`şube|YYYY-MM`; eksik eksi, fazla artı) ve rapor girilen gün */
export function cashDiffByMonth(rows: readonly { branchId: string; date: string; cashDiff: number }[]): Map<string, { sum: number; days: number }> {
  const out = new Map<string, { sum: number; days: number }>();
  for (const r of rows) {
    const k = `${r.branchId}|${r.date.slice(0, 7)}`;
    const cur = out.get(k) ?? { sum: 0, days: 0 };
    out.set(k, { sum: r2(cur.sum + r.cashDiff), days: cur.days + 1 });
  }
  return out;
}
