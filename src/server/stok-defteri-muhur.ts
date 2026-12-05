import "server-only";

import { and, asc, eq, gt, gte, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { businessDate } from "@/lib/cash-report";
import type { Unit } from "@/lib/calc/types";
import { dateTR } from "@/lib/format";
import {
  closingCountOf,
  countFinalDay,
  countFinality,
  openingFromSheet,
  sealEndsOn,
  sealIssue,
  sealLedger,
  sheetComplete,
  startsOnFor,
  type CountFinalReason,
  type LedgerOpening,
  type LedgerSealSummary,
} from "@/lib/stok-defteri";
import { closedDaysBetween } from "@/server/closed-days";
import { loadClosedPeriods } from "@/server/closed-period";
import { listBranches } from "@/server/branches";
import { branchStockModel, loadLedger, loadLedgerPeriods, periodEnd, type LedgerPeriodRow } from "@/server/data/stok-defteri";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Sayımın kesinleşmesi ve dönem mührü: sunucu tarafı (tasarım docs/planlar/surekli-stok.md §10.1, §10.2, §4.4; ST1-6
 * dilim 1; saf kurallar src/lib/stok-defteri/muhur.ts). Yetki çağıranın işidir (yöneticinin eylemi
 * src/server/actions/stok-defteri.ts sealStockLedger; günlük iş sonraki dilimde).
 *
 * Yazdığı yerler YALNIZ defterin kendi tablolarıdır (§6.2): `stock_ledger_moves` (mühürlenen dönemin hareketleri, yalnız
 * ekleme) ve `stock_ledger_periods` (dönemin durumu, kapanış sayımı, özet, açılışın dondurulması; yeni dönem). Sayım, fatura,
 * satış, zayi, ayar ve Gelir-gider tablolarına hiçbir şey yazılmaz; hiçbir ayın rakamı değişmez.
 *
 * Tek işlemde ve tekrar güvenli: şubenin defter kilidi (başlat / durdur eylemleriyle aynı anahtar) alınır, dönem kilidin
 * içinde yeniden okunur; dönem bu arada mühürlendiyse, durdurulduysa ya da açılışı hesaptan sonra dondurulduysa hiçbir şey
 * yazılmaz. İki kez çalışan mühür ikinci bir şey yazmaz.
 *
 * Dilim 1 koruması: gönderen şubenin o günü, okuyucunun maliyet okuduğu dönemde (açık dönem; yoksa en yenisi) olmayan gelen
 * transfer varken mühür yazmaz: o gün mühürlendiyse ya da şube durdurulup yeniden başlatıldıysa çıkış hiçbir yürüyüşte yoktur
 * (saklanan kayıttan okunması dilim 2'nin işi, plan §18).
 */

/** Açık bir veritabanı işlemi */
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Şubenin defter kilidi: başlat, durdur ve mühür aynı şubede aynı anda işlenmesin (işlem bitince bırakılır) */
export const ledgerBranchLock = (branchId: string) => sql`select pg_advisory_xact_lock(hashtext(${`stok-defteri:${branchId}`}))`;

/** Günlük işin mühür ve kesinleşmede `sealed_by` / `created_by` olarak yazdığı ad (§4.2) */
export const AUTO_SEALER = "otomatik";

/** Saklanan hareketler bu kadar satırlık parçalarla yazılır (sorgunun değişken sınırı) */
const MOVE_CHUNK = 1000;

export type SealResult =
  | {
      status: "muhurlendi";
      periodId: number;
      nextPeriodId: number;
      openingMonth: string;
      closingMonth: string;
      endsOn: string;
      finality: CountFinalReason;
      moves: number;
      summary: LedgerSealSummary;
    }
  /** Mühürlenecek bir şey yok ya da henüz değil (sebebiyle); hiçbir şey yazılmadı */
  | { status: "yok" | "bekliyor"; reason: string };

/** Ay sonu sayımının kesinleştiği iş gününün ekrandaki adı ("11.01.2027") */
const finalDayText = (month: string) => dateTR(countFinalDay(month));

/**
 * Şubenin açık dönemini mühürler (§10.1, §10.2): dönemi kapatan sayım (açılıştan sonraki ilk tam ay sonu sayımı, ayı bitmiş)
 * kesinleştiyse (ertesi ayın 11'i 05:00, ay Dönem kapanışı ile kapandı ya da `manual`: yöneticinin "Dönemi mühürle"si)
 * dönemin hareketlerini sayım farkıyla `stock_ledger_moves`'a, özeti `summary`'ye yazar, açılışı dondurur (henüz
 * dondurulmadıysa), dönemi `muhurlu` yapar ve sayımın kendi FIFO katmanlarıyla yeni dönemi açar. Tuzla ve Marina ayrı ayrı
 * mühürlenir: yalnız `branchId`'nin dönemine yazılır.
 */
export async function sealLedgerPeriod(branchId: string, opts: { by: string; now?: Date; manual?: boolean; db?: DB }): Promise<SealResult> {
  const now = opts.now ?? new Date();
  const db = opts.db ?? getDb();
  const today = businessDate(now);
  const periods = await loadLedgerPeriods(branchId, db);
  const open = periods.find((p) => p.status === "acik") ?? null;
  if (!open) return { status: "yok", reason: sealIssue({ open: false, closing: null, finality: null })! };

  const model = await branchStockModel(branchId);
  const months = model.ds.stockCounts.filter((c) => c.branchId === branchId).map((c) => c.month);
  const closingMonth = closingCountOf({ openingMonth: open.openingCountMonth, months, isComplete: (m) => sheetComplete(model.stockSheet(m)), today });
  if (!closingMonth) return { status: "bekliyor", reason: sealIssue({ open: true, closing: null, finality: null })! };
  const closed = Object.keys((await loadClosedPeriods(db)).months);
  const finality = countFinality({ month: closingMonth, today, closedMonths: closed, manual: opts.manual });
  if (!finality) return { status: "bekliyor", reason: sealIssue({ open: true, closing: closingMonth, finality: null, finalDay: finalDayText(closingMonth) })! };

  const endsOn = sealEndsOn(closingMonth);
  const { view, moves } = await loadLedger(branchId, now, { through: endsOn });
  if (!view.current || view.current.id !== open.id || !view.opening || view.through !== endsOn) {
    return { status: "bekliyor", reason: "Dönem okunurken değişti; yeniden deneyin." };
  }
  /** Hesabın açılışı dondurulmuş muydu (kilidin içinde yeniden bakılır) */
  const frozenAtRead = view.current.openingLayers !== null;
  // Gelen transferin maliyeti gönderen şubenin yalnız bir döneminden okunur (açık dönem; yoksa en yenisi, §9.3): gönderen
  // şubenin o günü bu dönemde değilse (mühürlendi ya da şube durdurulup yeniden başlatıldı) çıkış hiçbir yürüyüşte yok ve
  // transfer tahmini fiyatla girerdi. Maliyet saklanan kayıttan okunana kadar (sonraki dilim) böyle bir dönem mühürlenmez.
  // Okumadan SONRA bakılır: bu arada gönderen şube mühürlendiyse ya da yeniden başlatıldıysa burada görülür
  const blocked = await unreadableSourceTransfers(branchId, open.startsOn, endsOn, now, db);
  if (blocked.length) {
    const names = new Map((await listBranches(db)).map((b) => [b.id, b.name]));
    const first = blocked[0];
    return {
      status: "bekliyor",
      reason: `Bu dönemde ${names.get(first.fromBranch) ?? first.fromBranch} şubesinden gelen transfer var (${dateTR(first.date)}${blocked.length > 1 ? ` ve ${blocked.length - 1} transfer daha` : ""}) ve gönderen şubenin o günü artık güncel döneminde değil (o dönem mühürlendi ya da sürekli stok yeniden başlatıldı): transferin maliyeti okunamıyor, bu dönem şimdilik mühürlenmez.`,
    };
  }
  // Gün sonu gelmeyen günler: okuyucu son günü "bugün" sayıp dışarıda bırakır; dönemin son günü de gelmediyse eklenir
  const missingDays = (view.outflows?.missingDays ?? []).filter((d) => d <= endsOn);
  const lastDay = view.outflows?.lastDay ?? null;
  if ((!lastDay || lastDay < endsOn) && !(await closedDaysBetween(endsOn, endsOn, db, branchId)).includes(endsOn)) missingDays.push(endsOn);
  const units = new Map<number, Unit>(model.ds.ingredients.map((i) => [i.id, i.unit]));
  const water = new Set(model.ds.ingredients.filter((i) => i.priceSource === "water").map((i) => i.id));
  const seal = sealLedger({
    opening: view.opening,
    moves,
    closing: model.stockSheet(closingMonth),
    currentUnit: (id) => units.get(id),
    ignore: water,
    warnings: {
      missingDays,
      pendingSales: view.outflows?.pending.length ?? 0,
      pendingEntries: view.pending.length,
    },
  });

  return db.transaction(async (tx) => {
    await tx.execute(ledgerBranchLock(branchId));
    // Kilidin içinde yeniden: başka bir mühür (ya da durdurma) bu arada dönemi kapattıysa ikinci bir şey yazılmaz
    const [row] = await tx.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, open.id)).for("update");
    if (!row || row.status !== "acik" || row.branchId !== branchId) {
      return { status: "yok" as const, reason: "Bu dönem bu arada kapandı (mühürlendi ya da durduruldu); yeniden yazılmadı." };
    }
    // Hesap `view.opening` ile yapıldı: açılış o okunuşta dondurulmamışken bu arada dondurulduysa (finalizeLedgerOpening)
    // saklanacak açılış hesaplanandan farklı olabilir; yazılmaz. Dondurulmuş açılış bir daha değişmez (yalnız boşken yazılır)
    if ((row.openingLayers !== null) !== frozenAtRead) {
      return { status: "bekliyor" as const, reason: "Dönem okunurken değişti; yeniden deneyin." };
    }
    const sealedAt = new Date();
    await insertMoves(tx, row, seal.moves);
    const opening: LedgerOpening = row.openingLayers ?? view.opening!;
    await tx
      .update(s.stockLedgerPeriods)
      .set({ status: "muhurlu", closingCountMonth: closingMonth, summary: seal.summary, openingLayers: opening, sealedAt, sealedBy: opts.by })
      .where(and(eq(s.stockLedgerPeriods.id, row.id), eq(s.stockLedgerPeriods.status, "acik")));
    const [next] = await tx
      .insert(s.stockLedgerPeriods)
      .values({ branchId, openingCountMonth: closingMonth, startsOn: startsOnFor(closingMonth), status: "acik", openingLayers: seal.nextOpening, createdBy: opts.by })
      .returning({ id: s.stockLedgerPeriods.id });
    return {
      status: "muhurlendi" as const,
      periodId: row.id,
      nextPeriodId: next.id,
      openingMonth: row.openingCountMonth,
      closingMonth,
      endsOn,
      finality,
      moves: seal.moves.length,
      summary: seal.summary,
    };
  });
}

async function insertMoves(tx: Tx, period: Pick<LedgerPeriodRow, "id" | "branchId">, moves: readonly { ingredientId: number; date: string; kind: LedgerPeriodMoveKind; qty: number; value: number; ref: string | null }[]) {
  for (let i = 0; i < moves.length; i += MOVE_CHUNK) {
    await tx.insert(s.stockLedgerMoves).values(
      moves.slice(i, i + MOVE_CHUNK).map((m) => ({ periodId: period.id, branchId: period.branchId, ingredientId: m.ingredientId, date: m.date, kind: m.kind, qty: m.qty, value: m.value, ref: m.ref })),
    );
  }
}

type LedgerPeriodMoveKind = (typeof s.stockLedgerMoves.$inferInsert)["kind"];

/**
 * Şubeye `[startsOn, endsOn]` içinde gelen (iptal edilmemiş) transferlerden maliyeti okunamayanlar (gönderen şube, gün), güne
 * göre. Okuyucu gelen transferin maliyetini gönderen şubenin yalnız bir döneminden okur: açık dönemi, yoksa en yenisi
 * (`open ?? periods[0]`, src/server/data/stok-defteri.ts loadLedger). Gönderen şubenin o günü kapsayan dönemi bu dönem
 * DEĞİLSE (mühürlendi ya da şube durdurulup yeniden başlatıldı) transfer tahmini fiyatla girerdi; mühür bunlar varken yazmaz
 * (ST1-6 dilim 1 koruması; tasarım §9.3, §18). Gönderen şubede o günü kapsayan dönem hiç yoksa engellenmez
 */
export async function unreadableSourceTransfers(branchId: string, startsOn: string, endsOn: string, now: Date, db: DB = getDb()): Promise<{ fromBranch: string; date: string }[]> {
  const inn = s.stockEntries;
  const out = alias(s.stockEntries, "cikan");
  const rows = await db
    .select({ date: inn.date, fromBranch: out.branchId })
    .from(inn)
    .innerJoin(out, and(eq(out.transferKey, inn.transferKey), ne(out.id, inn.id), lt(out.qty, 0)))
    .where(and(eq(inn.branchId, branchId), eq(inn.kind, "transfer"), gt(inn.qty, 0), gte(inn.date, startsOn), lte(inn.date, endsOn), isNull(inn.voidedAt)));
  if (!rows.length) return [];
  const sources = new Map<string, LedgerPeriodRow[]>();
  for (const from of new Set(rows.map((r) => r.fromBranch))) sources.set(from, await loadLedgerPeriods(from, db));
  return rows
    .filter((r) => {
      const periods = sources.get(r.fromBranch)!;
      const covering = periods.find((p) => p.startsOn <= r.date && r.date <= periodEnd(p, now));
      if (!covering) return false;
      const read = periods.find((p) => p.status === "acik") ?? periods[0];
      return covering.id !== read.id;
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export type FinalizeOpeningResult = { status: "donduruldu"; periodId: number; month: string; finality: CountFinalReason; value: number } | { status: "yok" | "bekliyor" | "zaten"; reason: string };

/**
 * Açık dönemin açılışını dondurur (§6.3): açılış sayımı kesinleşince (ertesi ayın 11'i 05:00 ya da ay Dönem kapanışı ile
 * kapandı) Stok sayımı'nın o ay için şube kipinde hesapladığı FIFO katmanları dönem satırına (`opening_layers`) yazılır; o
 * ana kadar her okunuşta sayımdan hesaplanır. Dondurulduktan sonra sayımdaki düzeltme ya da geç gelen faturanın dönemsel
 * değerlemesi defterin açılışını değiştirmez. Zaten dondurulmuşsa yazmaz.
 */
export async function finalizeLedgerOpening(branchId: string, opts: { now?: Date; db?: DB } = {}): Promise<FinalizeOpeningResult> {
  const now = opts.now ?? new Date();
  const db = opts.db ?? getDb();
  const [open] = await db
    .select()
    .from(s.stockLedgerPeriods)
    .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")))
    .limit(1);
  if (!open) return { status: "yok", reason: "Bu şubede açık sürekli stok yok." };
  if (open.openingLayers) return { status: "zaten", reason: "Açılış zaten kesinleşmiş." };
  const month = open.openingCountMonth;
  const finality = countFinality({ month, today: businessDate(now), closedMonths: Object.keys((await loadClosedPeriods(db)).months) });
  if (!finality) return { status: "bekliyor", reason: `Açılış sayımı ${finalDayText(month)} 05:00'te kesinleşir.` };
  const model = await branchStockModel(branchId);
  const opening = openingFromSheet(model.stockSheet(month), open.startsOn);
  return db.transaction(async (tx) => {
    await tx.execute(ledgerBranchLock(branchId));
    const done = await tx
      .update(s.stockLedgerPeriods)
      .set({ openingLayers: opening })
      .where(and(eq(s.stockLedgerPeriods.id, open.id), eq(s.stockLedgerPeriods.status, "acik"), isNull(s.stockLedgerPeriods.openingLayers)))
      .returning({ id: s.stockLedgerPeriods.id });
    if (!done.length) return { status: "zaten" as const, reason: "Açılış bu arada kesinleşti ya da dönem kapandı." };
    return { status: "donduruldu" as const, periodId: open.id, month, finality, value: opening.value };
  });
}

/** Mühürlü dönem: satırı (özet ve dondurulmuş açılışla) ve saklanan hareketleri, yazıldığı sırayla */
export interface SealedPeriod {
  period: LedgerPeriodRow;
  summary: LedgerSealSummary | null;
  moves: (typeof s.stockLedgerMoves.$inferSelect)[];
}

/** Mühürlü dönemi kayıttan okur (kaynak tablolara bakmaz: mühürlü rakam sonradan değişmez); dönem mühürlü değilse null */
export async function loadSealedPeriod(periodId: number, db: Pick<DB, "select"> = getDb()): Promise<SealedPeriod | null> {
  const [period] = await db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, periodId));
  if (!period || period.status !== "muhurlu") return null;
  const moves = await db.select().from(s.stockLedgerMoves).where(eq(s.stockLedgerMoves.periodId, periodId)).orderBy(asc(s.stockLedgerMoves.id));
  return { period, summary: period.summary as LedgerSealSummary | null, moves };
}
