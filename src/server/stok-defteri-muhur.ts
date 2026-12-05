import "server-only";

import { and, asc, eq, gt, gte, isNull, lt, lte, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { businessDate } from "@/lib/cash-report";
import type { Unit } from "@/lib/calc/types";
import { dateTR } from "@/lib/format";
import {
  countFinalDay,
  countFinality,
  LEDGER_AUTO_SEALER,
  openingFromSheet,
  sealEndsOn,
  sealIssue,
  sealLedger,
  startsOnFor,
  unpinnedTransferPeers,
  type CountFinalReason,
  type LedgerOpening,
  type LedgerSealSummary,
} from "@/lib/stok-defteri";
import { entryRef } from "@/lib/stok-defteri/mal-girisi";
import { closedDaysBetween } from "@/server/closed-days";
import { loadClosedPeriods } from "@/server/closed-period";
import { listBranches } from "@/server/branches";
import { branchStockModel, loadLedger, loadLedgerPeriods, periodClosingCount, periodEnd, type LedgerPeriodRow } from "@/server/data/stok-defteri";
import { loadSealedTransferIns, loadSealedTransferOuts, loadSealedTransferRows } from "@/server/data/stok-girisleri";
import { getDb, schema as s, type DB } from "@/server/db";
import { ledgerBranchLock, ledgerEntriesStamp, lockLedgerBranches } from "@/server/stok-defteri-muhurlu";

/**
 * Sayımın kesinleşmesi ve dönem mührü: sunucu tarafı (tasarım docs/planlar/surekli-stok.md §10.1, §10.2, §4.4; ST1-6
 * dilim 1; saf kurallar src/lib/stok-defteri/muhur.ts). Yetki çağıranın işidir (yöneticinin eylemi
 * src/server/actions/stok-defteri.ts sealStockLedger; günlük iş src/server/stok-defteri-gunluk.ts, dilim 2b).
 *
 * Yazdığı yerler YALNIZ defterin kendi tablolarıdır (§6.2): `stock_ledger_moves` (mühürlenen dönemin hareketleri, yalnız
 * ekleme) ve `stock_ledger_periods` (dönemin durumu, kapanış sayımı, özet, açılışın dondurulması; yeni dönem). Sayım, fatura,
 * satış, zayi, ayar ve Gelir-gider tablolarına hiçbir şey yazılmaz; hiçbir ayın rakamı değişmez.
 *
 * Tek işlemde ve tekrar güvenli: şubenin defter kilidi (başlat / durdur eylemleriyle aynı anahtar) alınır, dönem kilidin
 * içinde yeniden okunur; dönem bu arada mühürlendiyse, durdurulduysa ya da açılışı hesaptan sonra dondurulduysa hiçbir şey
 * yazılmaz. İki kez çalışan mühür ikinci bir şey yazmaz.
 *
 * Gelen transfer (§9.3): gönderen şubenin o günü mühürlüyse maliyet mühürde saklanan çıkıştan okunur (ST1-6 dilim 2a; okuyucu
 * ve mühür aynı yoldan, loadLedger). Dilim 1 koruması yalnız şu durumda kalır: gönderen şubenin o günü ne güncel döneminde ne
 * mühürlü bir dönemde (şube durdurulup yeniden başlatıldı, durdurulan dönemin saklanan kaydı yok): çıkış hiçbir yürüyüşte
 * yoktur, mühür yazmaz (`bekliyor`).
 *
 * Transfer değerleme farkı (§9.3, §18 dördüncü ön koşul): gönderen alıcıdan SONRA mühürlenirken döneminde çıkan transferin
 * alıcı tarafında saklı girişi varsa çıkış o donmuş değere sabitlenir, kendi FIFO değeriyle farkı ayrı satıra yazılır
 * (loadSealedTransferIns → sealLedger `transferPins`); iki şubede çıkış + giriş = 0 (istisnaları src/lib/stok-defteri/muhur.ts
 * baş açıklamasında; miktarı tutmayan eş sabitlenmez, uyarı günlüğü yazılır), mühürlü dönem değişmez. Alıcının mührü
 * gönderenin açık yürüyüşünü her zaman kendi kesimiyle okur (loadLedger `through`; kesim seçimi yok). Mühür şubenin ve
 * transfer ettiği şubelerin kilitlerini kimlik sırasıyla alır ve kilidin içinde karşı şubelerin saklı transfer satırlarının
 * damgasına bakar (transferCounterparts): iki şube aynı anda mühürlenirse sonraki öbürünün saklı satırlarıyla yeniden hesaplar.
 *
 * Elle stok hareketiyle yarış (ST1-6 dilim 2a): mal girişi, düzeltme, transfer ve iptal aynı kilidi alır ve kilidin içinde
 * mühürlü döneme yazmaz (src/server/stok-defteri-muhurlu.ts). Mühür hesaptan önce ve kilidin içinde dönemin elle hareketlerinin
 * damgasına bakar: arada yazılan ya da iptal edilen kayıt varsa yazmaz (hesap eski kayıtlarla yapıldı, `bekliyor`); kilitten
 * sonra gelen yazım dönemi mühürlü bulur ve reddedilir. Böylece mühürlü döneme girmeyen kayıt kalmaz.
 */

/** Açık bir veritabanı işlemi */
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Şubenin defter kilidi (tek tanım src/server/stok-defteri-muhurlu.ts; elle stok hareketi de alır, ST1-6 dilim 2a) */
export { ledgerBranchLock };

/** Günlük işin mühür ve kesinleşmede `sealed_by` / `created_by` olarak yazdığı ad (§4.2; tek tanım saf modülde) */
export const AUTO_SEALER = LEDGER_AUTO_SEALER;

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
  /**
   * Mühürlenecek bir şey yok ya da henüz değil (sebebiyle); hiçbir şey yazılmadı. `notFinal`: dönemi kapatan sayım yok ya da
   * henüz kesinleşmedi (olağan bekleyiş; günlük iş bunu bildirmez). Öteki `bekliyor`lar sayım kesinleşmişken mührü durdurur
   * (okunamayan transfer, okunurken değişen dönem): günlük iş nedenini yazar, aynı koşuda yeniden denemez
   */
  | { status: "yok" | "bekliyor"; reason: string; notFinal?: true };

/** Ay sonu sayımının kesinleştiği iş gününün ekrandaki adı ("11.01.2027") */
const finalDayText = (month: string) => dateTR(countFinalDay(month));

/**
 * Şubenin açık dönemini mühürler (§10.1, §10.2): dönemi kapatan sayım (açılıştan sonraki ilk tam ay sonu sayımı, ayı bitmiş)
 * kesinleştiyse (ertesi ayın 11'i 05:00, ay Dönem kapanışı ile kapandı ya da `manual`: yöneticinin "Dönemi mühürle"si)
 * dönemin hareketlerini sayım farkıyla `stock_ledger_moves`'a, özeti `summary`'ye yazar, açılışı dondurur (henüz
 * dondurulmadıysa), dönemi `muhurlu` yapar ve sayımın kendi FIFO katmanlarıyla yeni dönemi açar. Tuzla ve Marina ayrı ayrı
 * mühürlenir: yalnız `branchId`'nin dönemine yazılır. `periodId` verilirse yalnız o dönem mühürlenir (ekrandaki düğme:
 * çift tıklama ya da arada başka bir mühür, sonraki dönemin kapatan sayımı da tamsa, ikinci bir dönemi mühürlemesin).
 */
export async function sealLedgerPeriod(branchId: string, opts: { by: string; now?: Date; manual?: boolean; db?: DB; periodId?: number }): Promise<SealResult> {
  const now = opts.now ?? new Date();
  const db = opts.db ?? getDb();
  const today = businessDate(now);
  const periods = await loadLedgerPeriods(branchId, db);
  const open = periods.find((p) => p.status === "acik") ?? null;
  if (!open) return { status: "yok", reason: sealIssue({ open: false, closing: null, finality: null })! };
  if (opts.periodId !== undefined && open.id !== opts.periodId) return { status: "yok", reason: "Bu dönem zaten mühürlendi ya da kapandı; sayfayı yenileyin." };

  const model = await branchStockModel(branchId);
  const closingMonth = periodClosingCount(branchId, open.openingCountMonth, model, today);
  if (!closingMonth) return { status: "bekliyor", reason: sealIssue({ open: true, closing: null, finality: null })!, notFinal: true };
  const closed = Object.keys((await loadClosedPeriods(db)).months);
  const finality = countFinality({ month: closingMonth, today, closedMonths: closed, manual: opts.manual });
  if (!finality) return { status: "bekliyor", reason: sealIssue({ open: true, closing: closingMonth, finality: null, finalDay: finalDayText(closingMonth) })!, notFinal: true };

  const endsOn = sealEndsOn(closingMonth);
  // Elle stok hareketlerinin damgası hesaptan ÖNCE: kilidin içinde yeniden bakılır (yarış, yukarıda)
  const stampAtRead = await ledgerEntriesStamp(db, branchId, open.startsOn, endsOn);
  // Karşı şubelerin mühürde saklı transfer satırları da hesaptan ÖNCE (kilidin içinde yeniden bakılır): alıcının saklı girişi
  // olan çıkış o değere sabitlenir (transfer değerleme farkı, §18 dördüncü ön koşul); gelen transfer gönderenin saklı çıkışından
  const counterAtRead = await transferCounterparts(db, branchId, open.startsOn, endsOn);
  const transferPins = await loadSealedTransferIns(branchId, open.startsOn, endsOn, db);
  const { view, moves } = await loadLedger(branchId, now, { through: endsOn });
  if (!view.current || view.current.id !== open.id || !view.opening || view.through !== endsOn) {
    return { status: "bekliyor", reason: "Dönem okunurken değişti; yeniden deneyin." };
  }
  /** Hesabın açılışı dondurulmuş muydu (kilidin içinde yeniden bakılır) */
  const frozenAtRead = view.current.openingLayers !== null;
  // Gelen transferin maliyeti gönderen şubenin güncel döneminin yürüyüşünden ya da (o gün mühürlüyse) saklanan kaydından
  // okunur (§9.3): gönderen şubenin o günü ikisinde de değilse (şube durdurulup yeniden başlatıldı) çıkış hiçbir yürüyüşte yok
  // ve transfer tahmini fiyatla girerdi; böyle bir dönem mühürlenmez. Okumadan SONRA bakılır: bu arada gönderen şube yeniden
  // başlatıldıysa burada görülür
  const blocked = await unreadableSourceTransfers(branchId, open.startsOn, endsOn, now, db);
  if (blocked.length) {
    const names = new Map((await listBranches(db)).map((b) => [b.id, b.name]));
    const first = blocked[0];
    return {
      status: "bekliyor",
      reason: `Bu dönemde ${names.get(first.fromBranch) ?? first.fromBranch} şubesinden gelen transfer var (${dateTR(first.date)}${blocked.length > 1 ? ` ve ${blocked.length - 1} transfer daha` : ""}) ve gönderen şubenin o günü artık güncel döneminde değil (sürekli stok durdurulup yeniden başlatıldı ya da çıkış o günün mühürlü kaydında yok): transferin maliyeti okunamıyor, bu dönem şimdilik mühürlenmez.`,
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
    transferPins,
  });

  return db.transaction(async (tx) => {
    // Şubenin ve transfer ettiği şubelerin kilitleri, kimlik sırasıyla (transfer yazımıyla aynı sıra: kilitlenme yok). Karşı şube
    // aynı anda mühürlenirken birimiz öbürünü bekler ve aşağıdaki yeniden denetimde öbürünün saklı satırlarını görür
    await lockLedgerBranches(tx, [branchId, ...counterAtRead.branches]);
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
    // Hesaptan sonra bu döneme mal girişi, düzeltme, transfer yazıldıysa ya da biri iptal edildiyse hesap eksik: yazılmaz.
    // Kilit alındı: bundan sonra gelen yazım dönemi mühürlü bulur
    if ((await ledgerEntriesStamp(tx, branchId, open.startsOn, endsOn)) !== stampAtRead) {
      return { status: "bekliyor" as const, reason: "Dönem okunurken değişti (bu arada stok hareketi girildi ya da iptal edildi); yeniden deneyin." };
    }
    // Hesaptan sonra karşı şube mühürlendiyse (saklı transfer satırı eklendi) hesap eski okumayla yapıldı: yazılmaz. Gönderen
    // önce mühürlendiyse gelen transfer onun saklı çıkışından, alıcı önce mühürlendiyse çıkış onun saklı girişine sabitlenerek
    // yeniden hesaplanır (iki şubede çıkış + giriş = 0)
    if ((await transferCounterparts(tx, branchId, open.startsOn, endsOn)).stamp !== counterAtRead.stamp) {
      return { status: "bekliyor" as const, reason: "Dönem okunurken değişti (transfer yapılan şube bu arada mühürlendi); yeniden deneyin." };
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
    // Miktarı alıcının saklı girişini tutmayan transfer çıkışı sabitlenmedi (uygulama yollarından oluşmaz): o çiftte iki şubenin
    // toplamı tutmaz, sessiz kalmasın
    for (const peer of unpinnedTransferPeers(seal.moves, transferPins)) {
      console.warn("[stok-defteri] mühür: transfer çıkışı alıcının saklı girişine sabitlenmedi, miktarlar tutmuyor", { branchId, periodId: row.id, ...peer });
    }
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
 * Şubenin `[from, to]` günlerindeki (iptal edilmemiş) transferlerinin karşı şubeleri ve karşı tarafta MÜHÜRDE saklı eş
 * satırların damgası (kaynakları, sıralı). Saklı satırlar yalnız eklenir: karşı şube mühürlenince damga değişir. Mühür hesaptan
 * önce ve kilidin içinde bakar; değiştiyse yazmaz (§18 dördüncü ön koşul: çıkışın sabitlenmesi ve gelen transferin saklı
 * çıkıştan okunması hesabın okuduğu duruma bağlı)
 */
export async function transferCounterparts(db: Pick<DB, "select">, branchId: string, from: string, to: string): Promise<{ branches: string[]; stamp: string }> {
  const e = s.stockEntries;
  const peer = alias(s.stockEntries, "es");
  const rows = await db
    .select({ id: peer.id, branchId: peer.branchId, ingredientId: peer.ingredientId, date: peer.date, qty: peer.qty })
    .from(e)
    .innerJoin(peer, and(eq(peer.transferKey, e.transferKey), ne(peer.id, e.id)))
    .where(and(eq(e.branchId, branchId), eq(e.kind, "transfer"), gte(e.date, from), lte(e.date, to), isNull(e.voidedAt)));
  const branches = [...new Set(rows.map((r) => r.branchId))].filter((b) => b !== branchId).sort();
  const refs: string[] = [];
  for (const b of branches) {
    const mine = rows.filter((r) => r.branchId === b);
    for (const [kind, list] of [
      ["transfer_cikis", mine.filter((r) => r.qty < 0)],
      ["transfer_giris", mine.filter((r) => r.qty > 0)],
    ] as const) {
      for (const r of await loadSealedTransferRows(b, kind, list, db)) refs.push(`${b}|${kind}|${r.ref}`);
    }
  }
  return { branches, stamp: refs.sort().join(",") };
}

/**
 * Şubeye `[startsOn, endsOn]` içinde gelen (iptal edilmemiş) transferlerden maliyeti okunamayanlar (gönderen şube, gün), güne
 * göre. Okuyucu gelen transferin maliyetini gönderen şubenin güncel döneminin yürüyüşünden (açık dönemi, yoksa en yenisi:
 * `open ?? periods[0]`) ya da o günü kapsayan dönem MÜHÜRLÜYSE mühürde saklanan çıkıştan okur (src/server/data/stok-defteri.ts
 * loadLedger; ST1-6 dilim 2a). Kapsayan dönem ikisi de DEĞİLSE (şube durdurulup yeniden başlatıldı: durdurulan dönemin
 * saklanan kaydı yok) transfer tahmini fiyatla girerdi; mühür bunlar varken yazmaz (dilim 1 koruması; tasarım §9.3, §18).
 * Kapsayan dönem mühürlü ama çıkış saklanan kayıtta yoksa ve malzeme o dönemde izleniyorduysa (çıkış mühürden sonra yazılmış:
 * yazım yolları reddeder) yine engellenir. Gönderen şubede o günü kapsayan dönem hiç yoksa engellenmez
 */
export async function unreadableSourceTransfers(branchId: string, startsOn: string, endsOn: string, now: Date, db: DB = getDb()): Promise<{ fromBranch: string; date: string }[]> {
  const inn = s.stockEntries;
  const out = alias(s.stockEntries, "cikan");
  const rows = await db
    .select({ date: inn.date, fromBranch: out.branchId, outId: out.id, ingredientId: out.ingredientId, outDate: out.date })
    .from(inn)
    .innerJoin(out, and(eq(out.transferKey, inn.transferKey), ne(out.id, inn.id), lt(out.qty, 0)))
    .where(and(eq(inn.branchId, branchId), eq(inn.kind, "transfer"), gt(inn.qty, 0), gte(inn.date, startsOn), lte(inn.date, endsOn), isNull(inn.voidedAt)));
  if (!rows.length) return [];
  const sources = new Map<string, LedgerPeriodRow[]>();
  const stored = new Set<string>();
  for (const from of new Set(rows.map((r) => r.fromBranch))) {
    sources.set(from, await loadLedgerPeriods(from, db));
    const outs = await loadSealedTransferOuts(
      from,
      rows.filter((r) => r.fromBranch === from).map((r) => ({ id: r.outId, ingredientId: r.ingredientId, date: r.outDate })),
      db,
    );
    for (const o of outs) if (o.ref) stored.add(o.ref);
  }
  return rows
    .filter((r) => {
      const periods = sources.get(r.fromBranch)!;
      const covering = periods.find((p) => p.startsOn <= r.date && r.date <= periodEnd(p, now));
      if (!covering) return false;
      if (covering.status === "muhurlu") {
        // Okuyucu saklanan çıkışı okur. Saklanan çıkış yoksa: malzeme o dönemde izlenmiyorduysa ya da yeniden sayılmalıysa
        // (çıkış yürüyüşte de yoktu) güncel dönemdeki gibi tahmini, engellenmez; izleniyorduysa çıkış mühürden sonra yazılmış
        // demektir (yazım yolları bunu reddeder; eski ya da elle yazılmış satır), maliyet okunamaz, engellenir
        if (stored.has(entryRef(r.outId))) return false;
        const line = (covering.summary as LedgerSealSummary | null)?.lines.find((l) => l.ingredientId === r.ingredientId);
        return !!line && !line.recount;
      }
      const read = periods.find((p) => p.status === "acik") ?? periods[0];
      return covering.id !== read.id;
    })
    .map(({ date, fromBranch }) => ({ fromBranch, date }))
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
