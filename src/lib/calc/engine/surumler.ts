import type { FixedExpense, FixedExpenseVersion, FixedPeriod, MonthRange, Staff, StaffVersion } from "../types";

// ============================================================================
// Geçerlilik aralığı ve "şu aydan itibaren" sürümler (personel, sabit giderler)
// ============================================================================
//
// Kural: her ay kendi sabit tutarını taşır (ör. kira 160.000 × açık gün ÷ 31); kira değişince geçmiş aylar
// değişmez. Bunu iki şey sağlar:
//  - startMonth / endMonth: kalem yalnızca bu aralıktaki aylarda hesaba girer (null = sınırsız)
//  - sürümler: tutar "X ayından itibaren" değişir; ilk sürümden önceki aylarda taban değer geçerlidir.

/** Kalem bu ayda hesaba giriyor mu? Aralık hiç verilmemişse (eski biçim veri) `active` bakılır. */
export function inRange(item: MonthRange & { active?: boolean }, month: string): boolean {
  if (item.startMonth === undefined && item.endMonth === undefined) return item.active !== false;
  return (!item.startMonth || item.startMonth <= month) && (!item.endMonth || item.endMonth >= month);
}

/** Veritabanındaki active sütununun karşılığı: bitiş ayı yok ya da bu aydan sonra */
export function activeFromRange(endMonth: string | null | undefined, currentMonth: string): boolean {
  return !endMonth || endMonth >= currentMonth;
}

/** Sürümleri kaleme göre gruplar, her grubu fromMonth'a göre sıralar */
export function groupVersions<V extends { fromMonth: string }>(versions: V[] | undefined, keyOf: (v: V) => number): Map<number, V[]> {
  const out = new Map<number, V[]>();
  for (const v of versions ?? []) {
    const list = out.get(keyOf(v)) ?? [];
    list.push(v);
    out.set(keyOf(v), list);
  }
  for (const list of out.values()) list.sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  return out;
}

/** Ayda geçerli sürüm: fromMonth ≤ ay olan en son sürüm (yoksa undefined = taban değer) */
export function versionAt<V extends { fromMonth: string }>(versions: V[] | undefined, month: string): V | undefined {
  let found: V | undefined;
  for (const v of versions ?? []) {
    if (v.fromMonth <= month && (!found || v.fromMonth >= found.fromMonth)) found = v;
  }
  return found;
}

/** Sabit giderin o aydaki dönemi ve tutarı (sürüm varsa sürümden, yoksa tabandan) */
export function fixedAt(fe: FixedExpense, versions: FixedExpenseVersion[] | undefined, month: string): FixedExpense {
  const v = versionAt(versions?.filter((x) => x.fixedExpenseId === fe.id), month);
  return v ? { ...fe, period: v.period, amount: v.amount } : fe;
}

/** Sürümün tutarları kişiye (net maaş, ek ödemeler, yemek kartı) */
export const withVersion = (s: Staff, v: StaffVersion): Staff => ({ ...s, netSalary: v.netSalary, extras: v.extras, mealCard: v.mealCard ?? false, dailyWage: v.dailyWage ?? 0 });

/** Personelin o aydaki net maaşı, ek ödemeleri ve yemek kartı (sürüm varsa sürümden, yoksa tabandan) */
export function staffAt(s: Staff, versions: StaffVersion[] | undefined, month: string): Staff {
  const v = versionAt(versions?.filter((x) => x.staffId === s.id), month);
  return v ? withVersion(s, v) : s;
}

/** Tutar geçmişi, eskiden yeniye. İlk satır tabandır (fromMonth = kalemin başlangıç ayı ya da null = baştan beri). */
export interface FixedHistoryEntry {
  fromMonth: string | null;
  /** Silinebilir sürüm kimliği (taban satırında null) */
  versionId: number | null;
  period: FixedPeriod;
  amount: number;
}

export interface StaffHistoryEntry {
  fromMonth: string | null;
  versionId: number | null;
  netSalary: number;
  extras: number;
  mealCard: boolean;
  dailyWage: number;
}

export function fixedHistory(fe: FixedExpense, versions: FixedExpenseVersion[] | undefined): FixedHistoryEntry[] {
  const own = (versions ?? []).filter((v) => v.fixedExpenseId === fe.id).sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  return [
    { fromMonth: fe.startMonth ?? null, versionId: null, period: fe.period, amount: fe.amount },
    ...own.map((v) => ({ fromMonth: v.fromMonth, versionId: v.id, period: v.period, amount: v.amount })),
  ];
}

export function staffHistory(s: Staff, versions: StaffVersion[] | undefined): StaffHistoryEntry[] {
  const own = (versions ?? []).filter((v) => v.staffId === s.id).sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  return [
    { fromMonth: s.startMonth ?? null, versionId: null, netSalary: s.netSalary, extras: s.extras, mealCard: s.mealCard ?? false, dailyWage: s.dailyWage ?? 0 },
    ...own.map((v) => ({ fromMonth: v.fromMonth, versionId: v.id, netSalary: v.netSalary, extras: v.extras, mealCard: v.mealCard ?? false, dailyWage: v.dailyWage ?? 0 })),
  ];
}

/**
 * Bir tutar değişikliğinin nasıl kaydedileceği (sunucu eylemleri kullanır; saf olduğu için test edilir).
 * - effectiveFrom "all": taban yeniden yazılır, bütün sürümler silinir (yanlış girilmiş tutarı düzeltmek)
 * - effectiveFrom ayı: o aydaki geçerli değer zaten aynıysa hiçbir şey; o aydan önce kalemin geçerli olduğu
 *   verili bir ay yoksa (ve öncesinde sürüm yoksa) taban değişir; aksi halde o aya sürüm yazılır. Yeni değer
 *   bir önceki ayın değerine eşitse o aydaki sürüm gereksizdir ve silinir.
 */
export type VersionPlan =
  | { action: "none" }
  | { action: "base"; clearVersions: boolean }
  | { action: "upsert"; fromMonth: string }
  | { action: "delete"; fromMonth: string };

export function planVersionChange<T>(opts: {
  base: T;
  versions: (T & { fromMonth: string })[];
  next: T;
  effectiveFrom: string;
  startMonth: string | null;
  /** Hesabı olan ilk ay (bundan önceki aylar boş sayılır) */
  firstDataMonth: string | null;
  equal: (a: T, b: T) => boolean;
}): VersionPlan {
  const { base, versions, next, effectiveFrom: from, startMonth, firstDataMonth, equal } = opts;
  if (from === "all") {
    return equal(base, next) && !versions.length ? { action: "none" } : { action: "base", clearVersions: versions.length > 0 };
  }
  const at = versionAt(versions, from) ?? base;
  if (equal(at, next)) return { action: "none" };
  const earliest = startMonth && firstDataMonth ? (startMonth > firstDataMonth ? startMonth : firstDataMonth) : (startMonth ?? firstDataMonth);
  if (!versions.some((v) => v.fromMonth <= from) && (!earliest || from <= earliest)) return { action: "base", clearVersions: false };
  const prev = versionAt(
    versions.filter((v) => v.fromMonth < from),
    from,
  ) ?? base;
  return equal(prev, next) ? { action: "delete", fromMonth: from } : { action: "upsert", fromMonth: from };
}

/**
 * Yemek kartı işareti "şu aydan itibaren" değişince sonraki sürümlere taşınır (inceleme bulgusu 8). Sürüm maaşın tam
 * anlık görüntüsüdür: önceden girilmiş bir zam sürümü eski işareti taşır ve kart o ayda sessizce düşerdi. `from` ayından
 * sonraki sürümler sırayla, eski işareti (`before`) taşıdıkça yeni işarete (`after`) çevrilir; eski işaretten farklı
 * işaretli ilk sürümde (sahibin o aydaki ayrı kararı) durulur. Döner: güncellenecek sürümler (sıralı)
 */
export function mealCardCarry<V extends { fromMonth: string; mealCard: boolean }>(versions: readonly V[], from: string, before: boolean, after: boolean): V[] {
  if (before === after) return [];
  const out: V[] = [];
  for (const v of [...versions].filter((x) => x.fromMonth > from).sort((a, b) => a.fromMonth.localeCompare(b.fromMonth))) {
    if (v.mealCard !== before) break;
    out.push(v);
  }
  return out;
}

/** Listelerde gösterilecek ay: bu ay; kalem bitmişse son ayı, henüz başlamadıysa ilk ayı */
export function valueMonthFor(item: MonthRange, currentMonth: string): string {
  if (item.endMonth && item.endMonth < currentMonth) return item.endMonth;
  if (item.startMonth && item.startMonth > currentMonth) return item.startMonth;
  return currentMonth;
}

/** Kalemin bu aya göre durumu */
export type RangeStatus = "active" | "ended" | "upcoming";
export function rangeStatus(item: MonthRange & { active?: boolean }, currentMonth: string): RangeStatus {
  if (item.startMonth === undefined && item.endMonth === undefined) return item.active === false ? "ended" : "active";
  if (item.endMonth && item.endMonth < currentMonth) return "ended";
  if (item.startMonth && item.startMonth > currentMonth) return "upcoming";
  return "active";
}
