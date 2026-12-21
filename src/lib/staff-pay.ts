/*
 * Bir kişinin maaş zaman çizelgesi (saf; AS1-5, docs/ASISTAN-ISLEMLER.md § 2.6; testi tests/asistan-personel.test.ts): taban
 * değer ve "şu aydan itibaren" sürümleri (staff, staff_versions). Asistanın ücret kartı ve dar eylemi (src/server/actions/
 * costs.ts › setStaffPay, restoreStaffPay) aynı kuralla çalışır:
 *
 * - "Şu aydan itibaren": Maaşlar ekranının kuralı, motorun kendi işleviyle (planVersionChange): o aydaki değer zaten aynıysa
 *   hiçbir şey, öncesinde sürüm yoksa ve ay kişinin başlangıç ayıysa taban, değilse o aya sürüm; yeni değer bir önceki
 *   ayınkine eşitse o aydaki sürüm gereksizdir, kalkar. Sonraki sürümler (planlı zam) olduğu gibi kalır. Ekrandan tek farkı:
 *   verisi olmayan önceki aylar da değişmez (NO_DATA_BEFORE).
 * - "Yalnız bu ay": aynı yazım, ardından sonraki ay eski değerine sabitlenir (o ayda sürüm yoksa eski değerle sürüm).
 *   Kişinin son ayı olsa da: son ay sonradan uzar ya da kalkarsa sonraki aylar "yalnız o ay" denen tutarı almaz (aralık
 *   dışındaki sürüm hesaba girmez, zararsızdır).
 * - Hiçbir zaman "bütün aylar" ('all') yazılmaz; yemek kartı işareti değişmez (o ayın işareti taşınır).
 */

import { planVersionChange, shiftMonth } from "@/lib/calc/engine";

/** Bir ayın ücreti: net maaş, ek ödeme, yemek kartı işareti ve part-time günlük ücret */
export interface PayValues {
  netSalary: number;
  extras: number;
  mealCard: boolean;
  dailyWage: number;
}

export interface PayVersion extends PayValues {
  fromMonth: string;
}

/** Kişinin ücreti: taban (ilk sürümden önce) ve sürümler (aya göre sıralı) */
export interface PayTimeline {
  base: PayValues;
  versions: PayVersion[];
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** İki ücret aynı mı (Maaşlar ekranının kuralı: dört alan) */
export const samePay = (a: PayValues, b: PayValues): boolean => same(a.netSalary, b.netSalary) && same(a.extras, b.extras) && a.mealCard === b.mealCard && same(a.dailyWage, b.dailyWage);

/** Yalnız ücret alanları (kayıttaki öteki alanlar düşer) */
export const payOf = (x: PayValues): PayValues => ({ netSalary: x.netSalary, extras: x.extras, mealCard: x.mealCard, dailyWage: x.dailyWage });

/** Sürümler aya göre sıralı ve yalnız ücret alanlarıyla */
export function timelineOf(base: PayValues, versions: readonly PayVersion[]): PayTimeline {
  return { base: payOf(base), versions: [...versions].map((v) => ({ fromMonth: v.fromMonth, ...payOf(v) })).sort((a, b) => a.fromMonth.localeCompare(b.fromMonth)) };
}

/** O ayda geçerli ücret: ayı o aydan önce ya da o ay olan son sürüm, yoksa taban (motorun staffAt kuralı) */
export function payAt(t: PayTimeline, month: string): PayValues {
  let found: PayVersion | undefined;
  for (const v of t.versions) if (v.fromMonth <= month && (!found || v.fromMonth >= found.fromMonth)) found = v;
  return payOf(found ?? t.base);
}

/** İki çizelge aynı mı (taban ve bütün sürümler, ayıyla) */
export function sameTimeline(a: PayTimeline, b: PayTimeline): boolean {
  if (!samePay(a.base, b.base) || a.versions.length !== b.versions.length) return false;
  const bs = timelineOf(b.base, b.versions).versions;
  return timelineOf(a.base, a.versions).versions.every((v, i) => v.fromMonth === bs[i].fromMonth && samePay(v, bs[i]));
}

/** Verilen aylardan ücreti iki çizelgede farklı olanlar */
export const changedPayMonths = (a: PayTimeline, b: PayTimeline, months: readonly string[]): string[] => months.filter((m) => !samePay(payAt(a, m), payAt(b, m)));

function upsert(t: PayTimeline, fromMonth: string, pay: PayValues): PayTimeline {
  return timelineOf(t.base, [...t.versions.filter((v) => v.fromMonth !== fromMonth), { fromMonth, ...payOf(pay) }]);
}

export interface PayChange {
  /** Değişikliğin ayı (YYYY-AA) */
  month: string;
  /** Yalnız o ay mı (sonraki ay eski değerinde kalır) */
  onlyMonth: boolean;
  /** Değişen alanlar (verilmeyen o ayın değerinde kalır; yemek kartı değişmez) */
  pay: Partial<Pick<PayValues, "netSalary" | "extras" | "dailyWage">>;
  startMonth: string | null;
}

/**
 * planVersionChange'in "hesabı olan ilk ay"ı: hiçbir ay. Taban yalnız değişiklik ayı kişinin başlangıç ayı (ya da öncesi)
 * olduğunda değişir; başlangıç ayı boş kişide her zaman sürüm yazılır. Böylece önceki aylar hiçbir zaman değişmez (verisi
 * olmayan önceki aylar da) ve kart ile eylem aynı çizelgeyi kurar (ekranın veri ayı okuması gerekmez)
 */
const NO_DATA_BEFORE = "0000-01";

/** Değişiklikten sonraki çizelge (değişiklik yoksa aynısı) */
export function payTimelineChange(t: PayTimeline, c: PayChange): PayTimeline {
  const at = payAt(t, c.month);
  const next: PayValues = {
    netSalary: c.pay.netSalary ?? at.netSalary,
    extras: c.pay.extras ?? at.extras,
    mealCard: at.mealCard,
    dailyWage: c.pay.dailyWage ?? at.dailyWage,
  };
  const plan = planVersionChange({ base: t.base, versions: t.versions, next, effectiveFrom: c.month, startMonth: c.startMonth, firstDataMonth: NO_DATA_BEFORE, equal: samePay });
  let out: PayTimeline = timelineOf(t.base, t.versions);
  if (plan.action === "base") out = timelineOf(next, plan.clearVersions ? [] : t.versions);
  else if (plan.action === "upsert") out = upsert(out, plan.fromMonth, next);
  else if (plan.action === "delete") out = timelineOf(t.base, t.versions.filter((v) => v.fromMonth !== plan.fromMonth));
  if (!c.onlyMonth) return out;
  const after = shiftMonth(c.month, 1);
  const was = payAt(t, after);
  return samePay(payAt(out, after), was) ? out : upsert(out, after, was);
}
