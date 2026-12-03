import "server-only";

import { and, asc, eq, inArray, lt } from "drizzle-orm";

import { businessDate } from "@/lib/cash-report";
import { leakReport, type LeakReport } from "@/lib/kacak";
import { addDays, shiftMonth } from "@/lib/reminders";
import { countedQty, STOCK_ESTIMATE_BRANCH } from "@/lib/stock-estimate";
import { ALL_BRANCHES } from "@/lib/branches";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { closedDaysBetween } from "@/server/closed-days";
import { loadModel } from "@/server/data/dataset";
import { loadStockEstimate } from "@/server/data/stock-estimate";
import { getDb, schema as s } from "@/server/db";

export type LeakState =
  /** Rapor var */
  | "ok"
  /** Marina AsilPOS'a geçmedi (geçiş günü yok): satış gün gün bilinmiyor, tahmin yok */
  | "asilpos-yok"
  /** Seçilen ay Marina'da sayılmadı */
  | "sayim-yok"
  /** Ay bitmedi: ay sonu sayımı ay bitince */
  | "ay-bitmedi"
  /** Soldan Marina dışında bir şube (ya da kanal) seçili: o şube için tahmini stok yok (şube ayrımı, 27 Kasım 2026) */
  | "baska-sube";

export interface LeakData {
  month: string;
  state: LeakState;
  /** Şubenin adı (Marina) */
  branchName: string;
  /** "baska-sube": seçili şubenin adı */
  selectedName?: string;
  /** Marina'nın sayıldığı bitmiş aylar (seçici) */
  months: string[];
  /** AsilPOS satışlarının sayıldığı ilk gün: tahmin bu günden sonra başlayan dönemde var */
  asilposFrom: string | null;
  report: LeakReport | null;
}

/**
 * Marina ay sonu kaçak raporu (docs/RAPORLAR.md › Kaçak raporu; hesap src/lib/kacak.ts). Yalnız yönetici; Marina'nın
 * (tahmini stoğun şubesi, AsilPOS'un şubesi): "Tümü" ya da Marina seçiliyken. Başka şube seçiliyken rapor yok, ekran
 * "Bu şube için tahmini stok yok" der (şube ayrımı, 27 Kasım 2026: önceden Tuzla seçiliyken Marina'nın raporu görünüyordu). Tahmin ayın son günüyle okunur
 * (loadStockEstimate, o ayın sayımı başlangıç sayılmaz), ayın sayımıyla karşılaştırılır, fark Stok sayımı'nın ay sonu
 * birim maliyetiyle (unitCostAtMonthEnd) TL'ye çevrilir. Yalnız okur.
 */
export async function loadLeakReport(month: string | null, now: Date = new Date()): Promise<LeakData> {
  await requireAdmin();
  return leakReportOf(month, now);
}

/**
 * loadLeakReport'un oturumsuz gövdesi: rol denetimi çağıranda (Raporlar sayfası requireAdmin; asistanın kapısı yalnız
 * yöneticiye, src/server/asistan-ses). Kapsam seçili şubeden (withBranchScope ile verilir). Yalnız okur
 */
export async function leakReportOf(month: string | null, now: Date = new Date()): Promise<LeakData> {
  const db = getDb();
  const current = businessDate(now).slice(0, 7);
  const [branches, scope, countMonths] = await Promise.all([
    listBranches(db),
    currentBranchScope(),
    db
      .selectDistinct({ month: s.stockCounts.month })
      .from(s.stockCounts)
      .where(and(eq(s.stockCounts.branchId, STOCK_ESTIMATE_BRANCH), lt(s.stockCounts.month, current)))
      .orderBy(asc(s.stockCounts.month)),
  ]);
  const months = countMonths.map((r) => r.month);
  const branchName = branches.find((b) => b.id === STOCK_ESTIMATE_BRANCH)?.name ?? "Marina";
  // Varsayılan: Marina'nın sayıldığı son bitmiş ay; hiç yoksa geçen ay
  const chosen = month ?? months[months.length - 1] ?? shiftMonth(current, -1);
  const base = { month: chosen, branchName, months, asilposFrom: null, report: null };
  if (scope !== ALL_BRANCHES && scope !== STOCK_ESTIMATE_BRANCH) {
    return { ...base, months: [], state: "baska-sube", selectedName: branches.find((b) => b.id === scope)?.name ?? scope };
  }
  if (chosen >= current) return { ...base, state: "ay-bitmedi" };

  const monthEnd = addDays(`${shiftMonth(chosen, 1)}-01`, -1);
  const data = await loadStockEstimate(db, now, { asOf: monthEnd });
  if (!data) return { ...base, state: "asilpos-yok" };

  const [countRows, model, monthEndReceived, monthEndClosed] = await Promise.all([
    db
      .select({ ingredientId: s.stockCounts.ingredientId, qty: s.stockCounts.qty, factor: s.stockCounts.factor })
      .from(s.stockCounts)
      .where(and(eq(s.stockCounts.branchId, STOCK_ESTIMATE_BRANCH), eq(s.stockCounts.month, chosen))),
    loadModel({ scope: STOCK_ESTIMATE_BRANCH }),
    db
      .select({ date: s.posDayReports.date })
      .from(s.posDayReports)
      .where(and(eq(s.posDayReports.branchId, STOCK_ESTIMATE_BRANCH), eq(s.posDayReports.date, monthEnd)))
      .limit(1),
    closedDaysBetween(monthEnd, monthEnd, db, STOCK_ESTIMATE_BRANCH),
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
