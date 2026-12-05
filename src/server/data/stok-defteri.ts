import "server-only";

import { and, asc, desc, eq, isNull } from "drizzle-orm";

import { resolvePosLine, siteSlotKey } from "@/lib/asilpos/day";
import { siteBagli } from "@/lib/branch-features";
import { STOCK_LEDGER_GROUP } from "@/lib/branch-settings/groups";
import { tillBranches, type BranchRow } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import type { Model } from "@/lib/calc/engine";
import { createPosMappingIndex, posMatchKey } from "@/lib/calc/pos-paste";
import type { Unit } from "@/lib/calc/types";
import { PACKAGING_CATEGORY } from "@/lib/constants";
import { settingsAt } from "@/lib/month-settings";
import { singleTill } from "@/lib/pos/tills";
import { addDays, monthEnd, shiftMonth } from "@/lib/reminders";
import { buildSiteLinkIndex, siteBranchOf } from "@/lib/site-sales/calc";
import {
  buildPendingEntries,
  closingCountOf,
  incompleteCountOf,
  invoiceIdOfRef,
  invoiceToStockState,
  latestCompleteCount,
  ledgerOutflows,
  mergeMoves,
  onHand,
  openingFromSheet,
  recipelessCounted,
  sheetComplete,
  sheetCounts,
  startIssue,
  startsOnFor,
  type InvoiceInfo,
  type InvoiceToStockChange,
  type LedgerMoveInput,
  type LedgerOpening,
  type LedgerOutflows,
  type OnHandLine,
  type PendingEntry,
  type RecipelessLine,
  type RecipeVersionInput,
  type StartCheck,
} from "@/lib/stok-defteri";
import { estimateOnlineMonth } from "@/lib/stock-estimate";
import { productLabel } from "@/lib/waste";
import { effectiveKip, transferCostsFrom, type StockLedgerKip } from "@/lib/stok-defteri/mal-girisi";
import { ledgerAlerts, type LedgerAlert } from "@/lib/stok-defteri/uyari";
import { withBranchView } from "@/server/branch-scope";
import { resolveBranchSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { closedDaysBetween } from "@/server/closed-days";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s, type DB } from "@/server/db";
import { invoiceSourceOf } from "@/server/parasut/accounts";
import { switchDayOf } from "@/server/pos/tills";
import { siteLinkSecret } from "@/server/site-link";
import { loadBranchSiteSales } from "@/server/site-sales/sync";

import { loadAsilposIkram } from "./asilpos-ikram";
import { loadBranchDailySales, loadBranchDayReports, loadBranchPanelWaste } from "./stock-sources";
import { loadLedgerInflows } from "./stok-defteri-giris";
import { loadEntryMoves, loadIncomingTransfers, loadSealedTransferOuts } from "./stok-girisleri";

/**
 * Sürekli stok defterinin okuyucusu (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md). Defter yalnız kendi
 * tablolarına yazar; burada okunan kaynaklar (sayım, faturalar, gün sonu satırları, zayi ve ikram, reçete geçmişi, online
 * sipariş kaydı) değişmez.
 *
 * Açılış: şubenin başlangıç sayımı, Stok sayımı'nın o ay için ŞUBE KİPİNDE hesapladığı FIFO katmanlarıyla (§6.3): Stok
 * değeri alanı kişinin tercihinden bağımsız olarak "şube" okunur, böylece açılış değeri şubenin Stok sayımı tutarıdır
 * (yöneticinin varsayılan görünümü). Tek şube açıkken kip anlamsızdır, Stok sayımı'yla aynı (bütün faturalar).
 *
 * Çıkışlar (ST1-2, §7): dönemin ilk gününden bugüne (durdurulan dönemde durdurulduğu güne) satış × satış günündeki reçete,
 * fire, zayi / ikram / iptal ve online; her okunuşta kaynaklardan türetilir (K2), hiçbir yere yazılmaz.
 *
 * Girişler (ST1-3, §8): şubenin faturalarının malzemeye eşlenmiş kalemleri FIFO partisi olarak (iade çıkış), stok
 * değerlemesinin partileriyle aynı sorgu ve süzgeçten (src/server/data/stok-defteri-giris.ts); eşlenemeyen her şey
 * "Bekleyen girişler"de nedeniyle.
 */

export type LedgerPeriodRow = typeof s.stockLedgerPeriods.$inferSelect;

/** Şubenin dönemleri, en yeni başlangıç önce */
export async function loadLedgerPeriods(branchId: string, db: Pick<DB, "select"> = getDb()): Promise<LedgerPeriodRow[]> {
  return db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, branchId)).orderBy(desc(s.stockLedgerPeriods.openingCountMonth));
}

/**
 * Şubenin modeli, Stok değeri alanı şube kipinde (açılış değeri = şubenin Stok sayımı tutarı). İşletme geneli kayıtlar da
 * "Yalnız not": havuz yalnız şubeye seçilmiş faturaların partileri, defterin girişleriyle (`eq(inv.branchId, şube)`) aynı kural;
 * kişinin "Tutarla göster" tercihi açılış değerini oynatmaz (şube ayrımı 2, 2 Aralık 2026)
 */
export function branchStockModel(branchId: string) {
  return withBranchView({ stok_degeri: "sube", ortak_gider: "sube" }, () => loadModel({ scope: branchId }));
}

/**
 * Açık dönemi kapatacak sayımın ayı (§10.1; mührün TEK tanımı, src/server/stok-defteri-muhur.ts sealLedgerPeriod de bunu
 * kullanır): şubenin sayım kaydı olan aylarından açılış sayımından sonraki ilk TAM ay sonu sayımı, ayı bitmiş (`today`: iş
 * günü). Yoksa null
 */
export function periodClosingCount(branchId: string, openingMonth: string, model: Pick<Model, "ds" | "stockSheet">, today: string): string | null {
  const months = model.ds.stockCounts.filter((c) => c.branchId === branchId).map((c) => c.month);
  return closingCountOf({ openingMonth, months, isComplete: (m) => sheetComplete(model.stockSheet(m)), today });
}

/**
 * Alıcının mührü gönderenin AÇIK yürüyüşünü alıcının kesimiyle mi okur (§9.3, §18 dördüncü ön koşul; kesim seçimi): gönderenin
 * açık dönemini kapatacak sayım (mührün tanımı, `periodClosingCount`) alıcının kesiminin ayıysa evet: gönderen de sonra aynı
 * kesime kadar okuyup mühürlenir, iki saklı değer tutar. Değilse (gönderenin o ayın sayımı eksik ya da ay bitmedi: dönemi daha
 * uzun; açık dönemi yok) bugüne kadar okunur: gönderenin sonraki mührü kesimden sonraki girişleri de görür, bugünkü okuma ona
 * daha yakındır. İki durumda da gönderen sonra mühürlenirken çıkışını alıcının saklı girişine sabitler (fark görünür satırda);
 * bu seçim yalnız o satırı küçültür
 */
async function senderReadsAtCut(fromBranch: string, through: string, now: Date): Promise<boolean> {
  const open = (await loadLedgerPeriods(fromBranch)).find((p) => p.status === "acik");
  if (!open) return false;
  return periodClosingCount(fromBranch, open.openingCountMonth, await branchStockModel(fromBranch), businessDate(now)) === through.slice(0, 7);
}

/**
 * Dönemin son günü: açık dönemde bugünün iş günü; durdurulan dönemde durdurulduğu iş günü; mühürlü dönemde kapatan sayımın
 * ayının son günü (ST1-6). Dönemin ilk gününden önce olamaz
 */
export function periodEnd(p: Pick<LedgerPeriodRow, "status" | "startsOn" | "stoppedAt" | "closingCountMonth">, now: Date): string {
  const end =
    p.status === "durduruldu" && p.stoppedAt
      ? businessDate(p.stoppedAt)
      : p.status === "muhurlu" && p.closingCountMonth
        ? monthEnd(`${p.closingCountMonth}-01`)
        : businessDate(now);
  return end < p.startsOn ? addDays(p.startsOn, -1) : end;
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
  /** Gösterilen dönemin son günü (bugün ya da durdurulduğu gün); dönem yoksa null */
  through: string | null;
  /** Dönemin çıkışlarının özeti (bekleyen satış, gün sonu gelmeyen günler, online); dönem yoksa ya da istenmediyse null */
  outflows: Omit<LedgerOutflows, "moves"> | null;
  /** Çıkışı ya da girişi olan ama başlangıç sayımında olmayan malzemeler (sayım listesine sonradan girmiş): defterde izlenmedi */
  untracked: { ingredientId: number; name: string }[];
  /** Dönemin fatura girişlerinin özeti (deftere giren fatura, giriş ve iade hareketi, girmeyen satır); dönem okunmadıysa null */
  inflows: { invoices: number; entries: number; refunds: number; dropped: number } | null;
  /** Bekleyen girişler (§8.2, §8.3): nedeniyle; yalnız açık dönemde, dönem okunmadıysa boş */
  pending: PendingEntry[];
  /** Fatura girişlerinin faturaları (kimlik → tedarikçi, numara, tarih): hareket geçmişinde kaynak adı */
  invoiceInfo: Record<number, InvoiceInfo>;
  /**
   * Reçetesi olmayan sayılan malzemeler (ST1-5a): satış bunlardan düşmez, eldeki sayımdaki miktarda sabit kalır; yalnız
   * dönem okunduysa
   */
  recipeless: RecipelessLine[];
  /**
   * Faturayla stok girişi (ST1-5a): şubeye fatura geliyor mu (kart ve "Faturaları şimdi çek" düğmesi yalnız o zaman), ayarın
   * tarihli değişiklikleri ve bugünkü durumu, Paraşüt'ün son başarılı çekimi, kabul bekleyen fatura sayısı
   */
  /** Şubenin stok kipi (ST1-4c, §9.1): seçilen ya da fatura bağlantısından; yalnız uyarıların dili */
  kip: StockLedgerKip;
  /** Ayarda seçilmiş mi (null: varsayılan) */
  kipSet: StockLedgerKip | null;
  /** Asgari seviye (malzeme → kendi biriminde; `stock_thresholds`, Tahmini stok'un eşiğiyle aynı kayıt) */
  thresholds: Record<number, number>;
  /** Azalan ve biten kalemler (ST1-5b, §11.3): yalnız açık dönemde; önce bitenler */
  alerts: LedgerAlert[];
  invoiceFlow: {
    linked: boolean;
    changes: InvoiceToStockChange[];
    state: { on: boolean; since: string | null; next: InvoiceToStockChange | null };
    lastPull: Date | null;
    waiting: number;
  };
  /** Başlatma: seçilebilen tek ay (en son tam sayım), ilk günü, Stok sayımı tutarı ve başlatılamamanın sebebi */
  start: {
    month: string | null;
    startsOn: string | null;
    value: number | null;
    issue: string | null;
    check: Omit<StartCheck, "month">;
    /**
     * Eksik sayım (ST1-5a): başlatmayı geciktiren, en son tam sayımdan yeni ay: "Kasım sayımı N / M kalem; kalanlar boş"; boş
     * kalan kalem adları (en çok 8) ve sayısı "Kalan kalemleri 0 say" onayında
     */
    incomplete: { month: string; counted: number; total: number; missing: number; names: string[] } | null;
    /** "Kalan kalemleri 0 say" ile sıfırlanmış, henüz geri alınmamış ve sürekli stok o sayımdan açılmamış son kayıt */
    zeroFill: { id: number; month: string; count: number; at: Date; by: string | null } | null;
  };
}

/** loadLedgerView'in seçenekleri */
export interface LedgerViewOptions {
  /** false: çıkışları ve girişleri okumaz (başlatma eylemi yalnız başlatma şartlarına bakar) */
  moves?: boolean;
  /**
   * false: gelen transferlerin maliyeti çıkan şubenin yürüyüşünden okunmaz (karşılıklı transferde döngü olmasın); çıkan
   * şubenin o günü mühürlüyse saklı kayıttan yine okunur (veritabanı okuması), yoksa tahmini
   */
  transferCosts?: boolean;
  /**
   * Dönemin en geç bu güne kadar okunması (YYYY-MM-DD; ST1-6 mühür: kapanış sayımının ayının son günü). Dönemin kendi son
   * gününden (bugün ya da durdurulduğu gün) ileri gitmez. Verilince gelen transferin çıkan şubesinin açık yürüyüşü, çıkan şubenin
   * açık dönemini kapatacak sayım bu kesimin ayıysa bu kesimle, değilse bugüne kadar okunur (senderReadsAtCut); verilmezse
   * bugüne kadar
   */
  through?: string;
}

/**
 * Şubenin defteri: dönemler, gösterilecek dönemin açılışı ve eldeki stok (başlangıç + giriş − çıkış), başlatma seçeneği. `now`
 * iş gününü (05:00) verir: en son tam sayım bu aydan ileri gitmez.
 */
export async function loadLedgerView(branchId: string, now: Date = new Date(), opts: LedgerViewOptions = {}): Promise<LedgerView> {
  return (await loadLedger(branchId, now, opts)).view;
}

/**
 * Defter ve yürüyüşün girdisi: malzeme başına dönemin bütün hareketleri (çıkışlar, fatura girişleri, mal girişi, transfer,
 * düzeltme; başlangıç ve sayım farkı hariç), tarih süzülmüş. Mühür (src/server/stok-defteri-muhur.ts) aynı girdiyi sayım
 * farkıyla yeniden yürütür; ekrana yalnız `view` gider
 */
export async function loadLedger(branchId: string, now: Date = new Date(), opts: LedgerViewOptions = {}): Promise<{ view: LedgerView; moves: Map<number, LedgerMoveInput[]> }> {
  const [branches, periods, switchDay, model, setting] = await Promise.all([
    listBranches(),
    loadLedgerPeriods(branchId),
    switchDayOf(branchId),
    branchStockModel(branchId),
    resolveBranchSetting(STOCK_LEDGER_GROUP, branchId),
  ]);
  const branch = tillBranches(branches).find((b) => b.id === branchId) ?? null;
  const months = model.ds.stockCounts.filter((c) => c.branchId === branchId).map((c) => c.month);
  const thisMonth = businessDate(now).slice(0, 7);
  const latest = latestCompleteCount(months, (m) => sheetComplete(model.stockSheet(m)), thisMonth);
  // Başlatmayı geciktiren eksik sayım (ST1-5a): iletide kalem sayısı, "Kalan kalemleri 0 say" onayında boş kalan kalemler
  const incomplete = incompleteCountOf(months, (m) => sheetCounts(model.stockSheet(m)), latest, thisMonth);
  const open = periods.find((p) => p.status === "acik") ?? null;
  const current = open ?? periods[0] ?? null;
  const check: Omit<StartCheck, "month"> = {
    isTill: branch !== null,
    open: open !== null,
    latestComplete: latest,
    lastOpening: periods[0]?.openingCountMonth ?? null,
    switchDay,
    incomplete,
  };
  const opening = current ? (current.openingLayers ?? openingFromSheet(model.stockSheet(current.openingCountMonth), current.startsOn)) : null;
  const end = current ? periodEnd(current, now) : null;
  const through = end && opts.through && opts.through < end ? opts.through : end;
  const run = current && opening && through && opts.moves !== false && through >= current.startsOn ? { current, through } : null;
  const branchRow = branch ?? branches.find((b) => b.id === branchId) ?? null;
  const [flows, inflows, incoming] = run
    ? await Promise.all([
        loadLedgerOutflows({ branch: branchRow, branchId, startsOn: run.current.startsOn, to: run.through, switchDay, model }),
        loadLedgerInflows({ branchId, startsOn: run.current.startsOn, to: run.through, open: run.current.status === "acik", setting: setting.value.invoiceToStock }),
        // ST1-4c: gelen transferlerin eşleri (maliyet çıkan şubenin saklı kaydından ya da yürüyüşünden)
        loadIncomingTransfers(branchId, run.current.startsOn, run.through),
      ])
    : [null, null, null];
  // ST1-4c: gelen transfer çıkan şubenin o çıkıştaki FIFO maliyetiyle girer; çıkan şubenin defteri bir kez, kendi gelen
  // transferleri saklı kayıttan ya da tahmini (son alış fiyatı) yürütülür (karşılıklı transferde döngü olmasın). Bulunamazsa
  // son alış fiyatı.
  // ST1-6 dilim 2a (§9.3): çıkan şubenin o günü mühürlüyse maliyet mühürde saklanan çıkıştan okunur (o gün çıkan şubenin
  // güncel yürüyüşünde yok; veritabanı okuması, özyineleme yok: `transferCosts: false` iç görünüm de bunu yapar). Kalanlar çıkan
  // şubenin güncel döneminin yürüyüşünden. Mühürde (`through` verildi) kesim seçimi (§18 dördüncü ön koşul, senderReadsAtCut):
  // çıkan şubenin açık dönemini kapatacak sayım alıcının kesiminin ayıysa yürüyüş ALICININ kesimine kadar okunur (kesimden sonraki
  // giriş çıkan şubenin yetmeyen çıkışını geriye dönük değerlemesin, fifo.ts kural 3; gönderen de sonra aynı kesimle mühürlenir),
  // değilse bugüne kadar (gönderenin dönemi daha uzun, sonraki mührü kesimden sonraki girişleri de görür). Kalan ayrılık (zincir,
  // iki mühür arasında gönderenin dönemine geç giriş) gönderenin mühründe kapanır: çıkış alıcının saklı girişine sabitlenir, fark
  // "transfer değerleme farkı" satırında (sealLedger `transferPins`). Kesimsiz canlı okuma (Eldeki stok, kartlar) bugüne kadar
  // okur, değişmedi.
  // Durdurulup yeniden başlatılan şubenin eski döneminin saklanan kaydı yoktur: o transfer tahmini kalır, alıcı şubenin mührü
  // bekler (unreadableSourceTransfers)
  const transferCosts = new Map<number, number>();
  for (const [from, outs] of incoming ?? []) {
    const pairs = new Map([...outs].map(([inId, o]) => [inId, o.id]));
    for (const [k, v] of transferCostsFrom(pairs, await loadSealedTransferOuts(from, outs.values()))) transferCosts.set(k, v);
    if (opts.transferCosts === false) continue;
    const rest = new Map([...pairs].filter(([inId]) => !transferCosts.has(inId)));
    if (!rest.size) continue;
    const cut = opts.through !== undefined && run && (await senderReadsAtCut(from, run.through, now)) ? { through: run.through } : {};
    const other = await loadLedgerView(from, now, { transferCosts: false, ...cut });
    for (const [k, v] of transferCostsFrom(rest, other.lines.flatMap((l) => l.moves))) transferCosts.set(k, v);
  }
  // ST1-4: elle mal girişi, düzeltme ve transfer (iptal edilmemiş). Kalemleri deftere girmiş faturaya bağlı mal girişi yok
  // sayılır (§8.4: kalemler esastır)
  const lineInvoices = new Set<number>();
  for (const list of inflows?.moves.values() ?? []) for (const m of list) {
    const id = invoiceIdOfRef(m.ref);
    if (id !== null) lineInvoices.add(id);
  }
  const entries = run ? await loadEntryMoves(branchId, run.current.startsOn, run.through, undefined, { transferCosts, lineInvoices }) : null;
  // Çıkışlar ve girişler tek hareket kümesi: FIFO yürüyüşü hepsini tarih sırasıyla (aynı gün girişler önce) yürür
  const moves = flows && inflows ? mergeMoves(flows.moves, inflows.moves, entries ?? new Map()) : new Map<number, LedgerMoveInput[]>();
  const units = new Map<number, Unit>(model.ds.ingredients.map((i) => [i.id, i.unit]));
  const lines = opening ? onHand(opening, moves, (id) => units.get(id)) : [];
  const tracked = new Set(opening?.lines.map((l) => l.ingredientId) ?? []);
  const water = new Set(model.ds.ingredients.filter((i) => i.priceSource === "water").map((i) => i.id));
  const names = new Map(model.ds.ingredients.map((i) => [i.id, i.name]));
  const untracked = flows
    ? [...moves.keys()]
        .filter((id) => !tracked.has(id) && !water.has(id))
        .map((id) => ({ ingredientId: id, name: names.get(id) ?? `#${id}` }))
        .sort((a, b) => a.name.localeCompare(b.name, "tr"))
    : [];
  let outflows: LedgerView["outflows"] = null;
  if (flows) {
    const { moves: _moves, ...rest } = flows;
    void _moves;
    outflows = rest;
  }
  // Birimi sayımdan sonra başka aileye çevrilen malzemenin fatura girişi bakiyeye katılmaz (§5.5): Bekleyenler'de "birim" türü
  const rawPending = inflows?.pending;
  // Durdurulan dönemin dondurulmuş görünümüne iş bekleyen satır eklenmez: yalnız açık dönemde
  if (inflows && rawPending && open) {
    for (const l of lines) {
      const own = (inflows.moves.get(l.ingredientId) ?? []).filter((m) => m.kind === "fatura" || m.kind === "iade");
      if (!l.recount || !own.length) continue;
      const dates = own.map((m) => m.date).sort();
      rawPending.birim.push({
        key: `aile:${l.ingredientId}`,
        name: l.name,
        invoices: new Set(own.map((m) => m.ref)).size,
        lines: own.length,
        first: dates[0],
        last: dates[dates.length - 1],
        unit: "aile",
      });
    }
  }
  // ST1-5a: eksik sayımın boş kalemleri, geri alınabilir sıfırlama kaydı, fatura kaynağı
  const incompleteView = incomplete ? { ...incomplete, ...missingOf(model.stockSheet(incomplete.month)) } : null;
  const [zero, source, thresholdRows] = await Promise.all([
    loadZeroFill(branchId, latest, periods),
    invoiceSourceOf(branchId),
    getDb().select({ ingredientId: s.stockThresholds.ingredientId, qty: s.stockThresholds.qty }).from(s.stockThresholds).where(eq(s.stockThresholds.branchId, branchId)),
  ]);
  const thresholds = new Map(thresholdRows.map((r) => [r.ingredientId, r.qty]));
  const kip = effectiveKip(setting.value.kip, source.linked);
  const lastPull = source.linked ? await loadLastPull(source.account) : null;
  const pendingList = rawPending ? buildPendingEntries(rawPending) : [];
  const recipeIds = new Set(model.ds.recipeItems.map((r) => r.ingredientId));
  const view: LedgerView = {
    branch,
    periods,
    current,
    opening,
    lines,
    through,
    outflows,
    untracked,
    recipeless: opening ? recipelessCounted(lines, recipeIds) : [],
    kip,
    kipSet: setting.value.kip,
    thresholds: Object.fromEntries(thresholds),
    alerts: open && run ? ledgerAlerts(lines, thresholds, kip) : [],
    invoiceFlow: {
      linked: source.linked,
      changes: setting.value.invoiceToStock,
      state: invoiceToStockState(setting.value.invoiceToStock, thisDay(now)),
      lastPull,
      waiting: pendingList.filter((e) => e.kind === "kabul").length,
    },
    inflows: inflows ? { invoices: inflows.invoices, entries: inflows.entries, refunds: inflows.refunds, dropped: inflows.dropped } : null,
    pending: pendingList,
    invoiceInfo: inflows ? Object.fromEntries(inflows.invoiceInfo) : {},
    start: {
      month: latest,
      startsOn: latest ? startsOnFor(latest) : null,
      value: latest ? model.stockSheet(latest).total : null,
      issue: latest ? startIssue({ ...check, month: latest }) : startIssue({ ...check, month: "" }),
      check,
      incomplete: incompleteView,
      zeroFill: zero,
    },
  };
  return { view, moves };
}

/** İş günü (05:00 kuralı) */
const thisDay = (now: Date) => businessDate(now);

/** Sayımın boş kalan (arşivsiz) kalemleri: sayısı ve ilk sekizinin adı */
function missingOf(sheet: Parameters<typeof sheetCounts>[0]): { missing: number; names: string[] } {
  const c = sheetCounts(sheet);
  return { missing: c.missing.length, names: c.missing.slice(0, 8).map((m) => m.name) };
}

/**
 * "Kalan kalemleri 0 say" ile sıfırlanmış, geri alınmamış son kayıt: yalnız başlatmanın kullanacağı ayın kaydı ve sürekli
 * stok o aydan açılmadıysa (açıldıktan sonra sayım açılışa girdi, geri alınamaz)
 */
async function loadZeroFill(branchId: string, month: string | null, periods: readonly LedgerPeriodRow[]): Promise<LedgerView["start"]["zeroFill"]> {
  if (!month || periods.some((p) => p.openingCountMonth === month)) return null;
  const [row] = await getDb()
    .select()
    .from(s.stockCountZeroFills)
    .where(and(eq(s.stockCountZeroFills.branchId, branchId), eq(s.stockCountZeroFills.month, month), isNull(s.stockCountZeroFills.undoneAt)))
    .orderBy(desc(s.stockCountZeroFills.filledAt))
    .limit(1);
  return row ? { id: row.id, month: row.month, count: row.ingredientIds.length, at: row.filledAt, by: row.filledBy } : null;
}

/** Paraşüt hesabının son başarılı eşitleme anı */
async function loadLastPull(account: string): Promise<Date | null> {
  const [row] = await getDb()
    .select({ at: s.parasutSyncRuns.finishedAt })
    .from(s.parasutSyncRuns)
    .where(and(eq(s.parasutSyncRuns.account, account), eq(s.parasutSyncRuns.status, "ok")))
    .orderBy(desc(s.parasutSyncRuns.startedAt))
    .limit(1);
  return row?.at ?? null;
}

/**
 * Dönemin çıkışlarının kaynakları (§7) ve hesabı (src/lib/stok-defteri/cikis.ts). Okunanlar: şubenin gün sonları, gün
 * sonu ürün satırları (okuma anında ürüne bağlanır: önce kayıttaki ürün, yoksa sitenin kalemi ve boyu, sonra POS adı
 * eşleştirmesi; "eski ürün" işareti), panelin zayi ve ikramı, AsilPOS'un ikram / zayi / hazırlanıp iptal satırları,
 * kapalı günler, reçete geçmişi ve (şube siteye bağlıysa) kasadan geçmeyen online siparişler. Ürünler, bugünkü reçeteler,
 * malzemeler ve ay bazlı ayarlar şubenin modelinden.
 */
export async function loadLedgerOutflows(a: {
  branch: Pick<BranchRow, "id" | "kind" | "active" | "features"> | null;
  branchId: string;
  startsOn: string;
  to: string;
  switchDay: string | null;
  model: Pick<Model, "ds">;
  db?: DB;
}): Promise<LedgerOutflows> {
  const db = a.db ?? getDb();
  const { ds } = a.model;
  const { branchId, startsOn, to } = a;
  // Online yalnız siteye bağlı şubede (Ş-E9; sitesiz işletmede bu tür hiç oluşmaz)
  const siteBranch = a.branch && siteBagli(a.branch) ? siteBranchOf(branchId) : null;
  const onlineOn = siteBranch !== null && Boolean(siteLinkSecret());
  const onlineMonths: string[] = [];
  for (let m = startsOn.slice(0, 7); m <= to.slice(0, 7) && onlineMonths.length < 24; m = shiftMonth(m, 1)) onlineMonths.push(m);
  const [days, sales, panelWaste, ikram, closed, mappings, versions, onlineRecords] = await Promise.all([
    loadBranchDayReports(db, branchId, startsOn, to),
    loadBranchDailySales(db, branchId, startsOn, to),
    loadBranchPanelWaste(db, branchId, startsOn, to),
    a.switchDay ? loadAsilposIkram(db, singleTill(branchId, a.switchDay), { from: startsOn, to }, branchId) : Promise.resolve(null),
    closedDaysBetween(startsOn, addDays(to, -1), db, branchId),
    db.select().from(s.posMappings),
    db
      .select({ productId: s.recipeVersions.productId, source: s.recipeVersions.source, before: s.recipeVersions.before, after: s.recipeVersions.after, createdAt: s.recipeVersions.createdAt })
      .from(s.recipeVersions)
      .orderBy(asc(s.recipeVersions.createdAt), asc(s.recipeVersions.id)),
    onlineOn && siteBranch ? loadBranchSiteSales(siteBranch, onlineMonths, db) : Promise.resolve([]),
  ]);

  const byId = new Map(ds.products.map((p) => [p.id, p]));
  const nameOf = (id: number | null) => {
    const p = id !== null ? byId.get(id) : undefined;
    return p ? productLabel(p) : null;
  };
  // Okuma anındaki bağ (§7.1): sonradan yapılan eşleştirme açık dönemde geçmiş günleri de düşürür
  const bySite = new Map<string, number>();
  for (const p of ds.products) if (p.siteMenuId && p.siteMenuSlot) bySite.set(siteSlotKey(p.siteMenuId, p.siteMenuSlot), p.id);
  const index = createPosMappingIndex(mappings);
  const legacyKeys = new Set(mappings.filter((m) => m.legacy).map((m) => posMatchKey(m.posName)));
  const isLegacy = (posName: string) => legacyKeys.has(posMatchKey(posName));
  const settingsBase = ds.settingsBase ?? ds.settings;
  const siteIndex = buildSiteLinkIndex(ds.products);

  const versionInputs: RecipeVersionInput[] = versions.map((v) => ({
    productId: v.productId,
    day: businessDate(v.createdAt),
    source: v.source,
    before: { items: v.before.items.map((i) => ({ ingredientId: i.ingredientId, qty: i.qty, qtyExpr: i.qtyExpr })) },
    after: { items: v.after.items.map((i) => ({ ingredientId: i.ingredientId, qty: i.qty, qtyExpr: i.qtyExpr })) },
  }));

  return ledgerOutflows({
    branchId,
    startsOn,
    to,
    receivedDays: days.map((d) => d.date),
    closedDays: closed,
    sales: sales.map((x) => {
      const m = x.productId !== null || x.isService ? null : resolvePosLine({ posName: x.posName, siteMenuId: x.siteMenuId, slot: x.slot, isService: false }, bySite, (n) => index.get(n));
      const productId = x.productId ?? m?.productId ?? null;
      const isService = x.isService || (m?.isService ?? false);
      return { date: x.date, posName: x.posName, productId, productName: nameOf(productId), isService, legacy: productId === null && !isService && isLegacy(x.posName), qty: x.qty };
    }),
    panelWaste,
    asilposWaste: (ikram?.lines ?? []).map((l) => ({
      date: l.date,
      kind: l.kind,
      posName: l.posName,
      productId: l.productId,
      productName: nameOf(l.productId),
      isService: l.isService,
      legacy: l.productId === null && !l.isService && isLegacy(l.posName),
      iptal: l.iptal,
      qty: l.qty,
    })),
    online: onlineOn ? onlineRecords.map((r) => estimateOnlineMonth(r, siteIndex, ds.products)) : null,
    recipe: ds.recipeItems,
    versions: versionInputs,
    fireOverride: new Map(ds.products.map((p) => [p.id, p.fireOverride])),
    packaging: new Set(ds.ingredients.filter((i) => i.category === PACKAGING_CATEGORY).map((i) => i.id)),
    settingsFor: (month) => settingsAt(settingsBase, ds.settingVersions, month),
  });
}
