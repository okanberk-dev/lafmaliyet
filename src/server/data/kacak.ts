import "server-only";

import { and, asc, eq, inArray, lt } from "drizzle-orm";

import { businessDate } from "@/lib/cash-report";
import { leakReport, type LeakReport } from "@/lib/kacak";
import { addDays, shiftMonth } from "@/lib/reminders";
import { countedQty } from "@/lib/stock-estimate";
import { requireAdmin } from "@/server/auth/dal";
import { closedDaysBetween } from "@/server/closed-days";
import { loadModel } from "@/server/data/dataset";
import { loadStockEstimate, pickStockBranch } from "@/server/data/stock-estimate";
import { getDb, schema as s } from "@/server/db";

export type LeakState =
  /** Rapor var */
  | "ok"
  /** Şube AsilPOS'a geçmedi (geçiş günü yok): satış gün gün bilinmiyor, tahmin yok ("Bu şube için tahmini stok yok") */
  | "asilpos-yok"
  /** Seçilen ay şubede sayılmadı */
  | "sayim-yok"
  /** Ay bitmedi: ay sonu sayımı ay bitince */
  | "ay-bitmedi"
  /** "Tümü" ya da online kanal seçili ve birden çok kasa açık: şube sorulur (`tills`) */
  | "sube-sec";

export interface LeakData {
  month: string;
  state: LeakState;
  /** Raporun şubesinin adı ("sube-sec"te boş) */
  branchName: string;
  /** "sube-sec": seçilebilecek şubeler */
  tills?: { id: string; name: string }[];
  /** Şubenin sayıldığı bitmiş aylar (seçici) */
  months: string[];
  /** AsilPOS satışlarının sayıldığı ilk gün: tahmin bu günden sonra başlayan dönemde var */
  asilposFrom: string | null;
  report: LeakReport | null;
}

/**
 * Şubenin ay sonu kaçak raporu (docs/RAPORLAR.md › Kaçak raporu; hesap src/lib/kacak.ts). Yalnız yönetici; Tuzla ve
 * Marina aynı kuralla, kendi verisiyle: seçili şubenin; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa şube
 * sorulur ("sube-sec"; Stok sayımı gibi). AsilPOS'a geçmemiş şubede rapor yok, ekran "Bu şube için tahmini stok yok" der.
 * Tahmin ayın son günüyle okunur (loadStockEstimate, o ayın sayımı başlangıç sayılmaz), ayın sayımıyla karşılaştırılır,
 * fark Stok sayımı'nın ay sonu birim maliyetiyle (unitCostAtMonthEnd) TL'ye çevrilir. Yalnız okur.
 */
export async function loadLeakReport(month: string | null, now: Date = new Date()): Promise<LeakData> {
  await requireAdmin("sube");
  return leakReportOf(month, now);
}

/**
 * loadLeakReport'un oturumsuz gövdesi: rol denetimi çağıranda (Raporlar sayfası requireAdmin; asistanın kapısı yalnız
 * yöneticiye, src/server/asistan-ses). Kapsam seçili şubeden (withBranchScope ile verilir). Yalnız okur
 */
export async function leakReportOf(month: string | null, now: Date = new Date()): Promise<LeakData> {
  const db = getDb();
  const current = businessDate(now).slice(0, 7);
  const pick = await pickStockBranch(db);
  if ("ask" in pick) {
    return { month: month ?? shiftMonth(current, -1), state: "sube-sec", branchName: "", tills: pick.tills, months: [], asilposFrom: null, report: null };
  }
  const branchId = pick.id;
  const countMonths = await db
    .selectDistinct({ month: s.stockCounts.month })
    .from(s.stockCounts)
    .where(and(eq(s.stockCounts.branchId, branchId), lt(s.stockCounts.month, current)))
    .orderBy(asc(s.stockCounts.month));
  const months = countMonths.map((r) => r.month);
  const branchName = pick.name;
  // Varsayılan: şubenin sayıldığı son bitmiş ay; hiç yoksa geçen ay
  const chosen = month ?? months[months.length - 1] ?? shiftMonth(current, -1);
  const base = { month: chosen, branchName, months, asilposFrom: null, report: null };
  if (chosen >= current) return { ...base, state: "ay-bitmedi" };

  const monthEnd = addDays(`${shiftMonth(chosen, 1)}-01`, -1);
  const data = await loadStockEstimate(branchId, db, now, { asOf: monthEnd });
  if (!data) return { ...base, state: "asilpos-yok" };

  const [countRows, model, monthEndReceived, monthEndClosed] = await Promise.all([
    db
      .select({ ingredientId: s.stockCounts.ingredientId, qty: s.stockCounts.qty, factor: s.stockCounts.factor })
      .from(s.stockCounts)
      .where(and(eq(s.stockCounts.branchId, branchId), eq(s.stockCounts.month, chosen))),
    loadModel({ scope: branchId }),
    db
      .select({ date: s.posDayReports.date })
      .from(s.posDayReports)
      .where(and(eq(s.posDayReports.branchId, branchId), eq(s.posDayReports.date, monthEnd)))
      .limit(1),
    closedDaysBetween(monthEnd, monthEnd, db, branchId),
  ]);
  if (!countRows.length) return { ...base, asilposFrom: data.asilposFrom, state: "sayim-yok" };

  const ids = [...new Set(countRows.map((r) => r.ingredientId))];
  const ings = await db.select({ id: s.ingredients.id, countUnit: s.ingredients.countUnit }).from(s.ingredients).where(inArray(s.ingredients.id, ids));
  const unitOf = new Map(ings.map((i) => [i.id, i.countUnit]));
  const counts = countRows.map((r) => ({ ingredientId: r.ingredientId, qty: countedQty(r, unitOf.get(r.ingredientId) ?? null) }));
  // Tahmin "bugün hariç" gün sonu arar: ayın son günü gelmediyse (kapalı da değilse) o da eksik
  const extraMissing = data.estimate.from !== null && monthEnd >= data.estimate.from && !monthEndReceived.length && !monthEndClosed.length ? [monthEnd] : [];
  const report = leakReport(
    chosen,
    data.estimate,
    counts,
    (id) => {
      const v = model.unitCostAtMonthEnd(id, chosen);
      return v > 0 ? v : null;
    },
    { extraMissing },
  );
  return { ...base, asilposFrom: data.asilposFrom, state: "ok", report };
}
