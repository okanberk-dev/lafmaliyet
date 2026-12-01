import "server-only";

import { desc, eq } from "drizzle-orm";

import { tillBranches, type BranchRow } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import type { Unit } from "@/lib/calc/types";
import {
  latestCompleteCount,
  onHand,
  openingFromSheet,
  sheetComplete,
  startIssue,
  startsOnFor,
  type LedgerOpening,
  type OnHandLine,
  type StartCheck,
} from "@/lib/stok-defteri";
import { withBranchView } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s, type DB } from "@/server/db";
import { switchDayOf } from "@/server/pos/tills";

/**
 * Sürekli stok defterinin okuyucusu (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md). Defter yalnız kendi
 * tablolarına yazar; burada okunan kaynaklar (sayım, faturalar) Stok sayımı'nın bugünkü hesabıdır, değişmez.
 *
 * Açılış: şubenin başlangıç sayımı, Stok sayımı'nın o ay için ŞUBE KİPİNDE hesapladığı FIFO katmanlarıyla (§6.3): Stok
 * değeri alanı kişinin tercihinden bağımsız olarak "şube" okunur, böylece açılış değeri şubenin Stok sayımı tutarıdır
 * (yöneticinin varsayılan görünümü). Tek şube açıkken kip anlamsızdır, Stok sayımı'yla aynı (bütün faturalar).
 */

export type LedgerPeriodRow = typeof s.stockLedgerPeriods.$inferSelect;

/** Şubenin dönemleri, en yeni başlangıç önce */
export async function loadLedgerPeriods(branchId: string, db: Pick<DB, "select"> = getDb()): Promise<LedgerPeriodRow[]> {
  return db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, branchId)).orderBy(desc(s.stockLedgerPeriods.openingCountMonth));
}

/** Şubenin modeli, Stok değeri alanı şube kipinde (açılış değeri = şubenin Stok sayımı tutarı) */
export function branchStockModel(branchId: string) {
  return withBranchView({ stok_degeri: "sube" }, () => loadModel({ scope: branchId }));
}

/** Eldeki stok ekranının ve başlatma eyleminin verisi */
export interface LedgerView {
  branch: BranchRow | null;
  periods: LedgerPeriodRow[];
  /** Açık dönem; yoksa en yeni (durdurulmuş ya da mühürlü) dönem; hiç yoksa null */
  current: LedgerPeriodRow | null;
  /** Gösterilen dönemin açılışı (kesinleşmişse kayıttan, değilse sayımdan) */
  opening: LedgerOpening | null;
  lines: OnHandLine[];
  /** Başlatma: seçilebilen tek ay (en son tam sayım), ilk günü, Stok sayımı tutarı ve başlatılamamanın sebebi */
  start: { month: string | null; startsOn: string | null; value: number | null; issue: string | null; check: Omit<StartCheck, "month"> };
}

/**
 * Şubenin defteri: dönemler, gösterilecek dönemin açılışı ve eldeki stok (ST1-1'de yalnız başlangıç bakiyesi), başlatma
 * seçeneği. `now` iş gününü (05:00) verir: en son tam sayım bu aydan ileri gitmez.
 */
export async function loadLedgerView(branchId: string, now: Date = new Date()): Promise<LedgerView> {
  const [branches, periods, switchDay, model] = await Promise.all([listBranches(), loadLedgerPeriods(branchId), switchDayOf(branchId), branchStockModel(branchId)]);
  const branch = tillBranches(branches).find((b) => b.id === branchId) ?? null;
  const months = model.ds.stockCounts.filter((c) => c.branchId === branchId).map((c) => c.month);
  const latest = latestCompleteCount(months, (m) => sheetComplete(model.stockSheet(m)), businessDate(now).slice(0, 7));
  const open = periods.find((p) => p.status === "acik") ?? null;
  const current = open ?? periods[0] ?? null;
  const check: Omit<StartCheck, "month"> = {
    isTill: branch !== null,
    open: open !== null,
    latestComplete: latest,
    lastOpening: periods[0]?.openingCountMonth ?? null,
    switchDay,
  };
  const opening = current ? (current.openingLayers ?? openingFromSheet(model.stockSheet(current.openingCountMonth), current.startsOn)) : null;
  const units = new Map<number, Unit>(model.ds.ingredients.map((i) => [i.id, i.unit]));
  const lines = opening ? onHand(opening, new Map(), (id) => units.get(id)) : [];
  return {
    branch,
    periods,
    current,
    opening,
    lines,
    start: {
      month: latest,
      startsOn: latest ? startsOnFor(latest) : null,
      value: latest ? model.stockSheet(latest).total : null,
      issue: latest ? startIssue({ ...check, month: latest }) : startIssue({ ...check, month: "" }),
      check,
    },
  };
}
