import "server-only";

import { and, asc, desc, eq, gte, isNull, lte, ne, sql } from "drizzle-orm";
import type { Dil } from "@/lib/dil";
import { hataKaydet, ikiDilde, zMetin } from "@/lib/dil/hata";
import { stokHata } from "@/lib/stok-hata-metin";
import { alias } from "drizzle-orm/pg-core";

import { businessDate } from "@/lib/cash-report";
import type { Unit } from "@/lib/calc/types";
import { prevMonth } from "@/lib/closed-period";
import { jobErrorEntry } from "@/lib/error-log";
import { dateTR } from "@/lib/format";
import {
  additionLineIssue,
  countFinalDay,
  countFinality,
  LEDGER_AUTO_SEALER,
  OPENING_ADD_CHANGED_TEXT,
  OPENING_ADD_NOT_OPEN_TEXT,
  OPENING_ADD_NOTHING_TEXT,
  OPENING_ADD_SCREEN_CHANGED_TEXT,
  OPENING_ADD_WRITE_FAILED_TEXT,
  openingAddition,
  openingAdditionIssue,
  openingFromSheet,
  overdueCountMonth,
  RESEAL_NO_INPUTS_TEXT,
  RESEAL_NOT_LAST_TEXT,
  RESEAL_WRITE_FAILED_TEXT,
  resealIssue,
  resealLedger,
  SEAL_WRITE_FAILED_TEXT,
  sheetCounts,
  sealBlockedText,
  sealEndsOn,
  sealIssue,
  sealLedger,
  startsOnFor,
  unpinnedTransferPeers,
  withAddition,
  type CountFinalReason,
  type LedgerIncomplete,
  type LedgerOpening,
  type LedgerSealSummary,
  type SealBlocker,
  type SealWait,
} from "@/lib/stok-defteri";
import { closedDaysBetween } from "@/server/closed-days";
import { isLockTimeout, loadClosedPeriods } from "@/server/closed-period";
import { branchStockModel, loadLedger, loadLedgerPeriods, periodClosingCount, sealBlocker, unreadableSourceTransfers, type LedgerPeriodRow } from "@/server/data/stok-defteri";
import { loadLedgerInflows, type LedgerInflows } from "@/server/data/stok-defteri-giris";
import { loadSealedTransferIns, loadSealedTransferRows } from "@/server/data/stok-girisleri";
import { getDb, schema as s, type DB } from "@/server/db";
import { reportActionError } from "@/server/errors/action";
import { reportError } from "@/server/errors/store";
import { ledgerGroupsIssue } from "@/server/ingredient-lists";
import { countStamp, ledgerBranchLock, ledgerEntriesStamp, lockLedgerBranches } from "@/server/stok-defteri-muhurlu";
import { UserError } from "@/server/user-error";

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
 * Süre sınırları (ST1-6 dilim 2b): mühür ve açılış dondurma işlemi her kilit için en çok LEDGER_LOCK_WAIT_MS bekler (şubeler
 * ve dönem satırı ayrı ayrı), aşarsa işlem geri alınır ve sonuç geçici `bekliyor` olur (hata fırlamaz); işlem boşta en çok
 * LEDGER_IDLE_LIMIT kalır (işlev kesilip bağlantı açık kalırsa sunucu işlemi geri alır, kilit bırakılır).
 *
 * Elle stok hareketiyle yarış (ST1-6 dilim 2a): mal girişi, düzeltme, transfer ve iptal aynı kilidi alır ve kilidin içinde
 * mühürlü döneme yazmaz (src/server/stok-defteri-muhurlu.ts). Mühür hesaptan önce ve kilidin içinde dönemin elle hareketlerinin
 * damgasına bakar: arada yazılan ya da iptal edilen kayıt varsa yazmaz (hesap eski kayıtlarla yapıldı, `bekliyor`); kilitten
 * sonra gelen yazım dönemi mühürlü bulur ve reddedilir. Böylece mühürlü döneme girmeyen kayıt kalmaz.
 *
 * Sayım yazımıyla yarış (ST1-6 dilim 6-3a): sayım, ek kalem ve listeye ekleme aynı kilidin paylaşımlı biçimini alır
 * (src/server/stok-defteri-muhurlu.ts lockLedgerForCount). Mühür hesaptan önce ve kilidin içinde sayımın damgasına bakar
 * (`countStamp`, kapatan aya kadar): arada kaydedilen sayım varsa yazmaz (`bekliyor`, geçici); kilitten sonra gelen sayım
 * kaydı mührü bekler, sonra dönemi mühürlü bulur (personel reddedilir, yöneticinin düzeltmesi mühre kendiliğinden geçmez).
 * Sayım grubunun silinmesiyle yarış (docs/AYARLAR.md §10): satırlar grubun değerini saklar. Defter kilidinden önce hammadde
 * listelerinin paylaşımlı kilidi alınır (beklemeden) ve yazılacak grupların yerinde olduğuna bakılır (ledgerGroupsIssue): hesaptan
 * sonra silinmiş grup varsa yazılmaz (`bekliyor`, geçici); bundan sonra gelen silme bu satırları görür ve reddedilir.
 * Kesinleşmiş açılış kilidin içinde değeriyle de karşılaştırılır: hesap okunduğundan farklıysa (yeniden mühür sonraki dönemin
 * açılışını değiştirir, dilim 6-3b) yazılmaz. Mühür dolu açılışı yeniden yazmaz (yalnız boşsa yazar; migration 0121'deki
 * tetik kesinleşmiş açılışın izinsiz değişmesini reddeder).
 */

/** Açık bir veritabanı işlemi */
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Şubenin defter kilidi (tek tanım src/server/stok-defteri-muhurlu.ts; elle stok hareketi de alır, ST1-6 dilim 2a) */
export { ledgerBranchLock };

/** Günlük işin mühür ve kesinleşmede `sealed_by` / `created_by` olarak yazdığı ad (§4.2; tek tanım saf modülde) */
export const AUTO_SEALER = LEDGER_AUTO_SEALER;

/** Saklanan hareketler bu kadar satırlık parçalarla yazılır (sorgunun değişken sınırı) */
const MOVE_CHUNK = 1000;

/**
 * Mühür ve açılış dondurma işleminin her kilidi (şubelerin defter kilidi, dönem satırının FOR UPDATE'i) için en çok bekleme
 * (`lock_timeout`, ms). Kilidi tutanlar kısa yazımlardır: elle stok hareketi ve öbür mührün yalnız yazım kısmı (hesap kilitten
 * önce yapılır), ikisi de saniyenin altında. 5 sn Dönem kapanışının kilidiyle aynı (src/server/closed-period.ts
 * PERIOD_LOCK_TIMEOUT; src/server/asilpos/gun-fotografi.ts 10 sn ama orada depo yazımı bekleniyor); sabah işinde son başlama
 * jobStart + 40 sn, üç kilitte en kötü 15 sn bekleme kuyruğun 55 sn'sini aşmaz. Aşımı geçici `bekliyor` (yönetici yeniden
 * dener, günlük iş ertesi sabah bakar)
 */
export const LEDGER_LOCK_WAIT_MS = 5_000;
/**
 * İşlem boşta (ifade yok) en çok bu kadar kalır (`idle_in_transaction_session_timeout`). Mühür işleminin içinde ağ çağrısı yok,
 * ifadeler arasında yalnız birkaç milisaniyelik hesap var; sabah işi kuyruk sınırında beklemeyi bırakıp yanıt verir ve işlev
 * dondurulursa açık kalan işlem ve şubenin kilidi en çok bu kadar sürer, sonra sunucu işlemi geri alır. Örnek
 * src/server/asilpos/gun-fotografi.ts 30 sn (içinde depo çağrısı var); burada daha kısa
 */
export const LEDGER_IDLE_LIMIT = "15s";

/** Kilit beklemesi süre sınırına takıldı: işlem geri alındı, hiçbir şey yazılmadı (geçici) */
export const LEDGER_BUSY_TEXT = zMetin(stokHata, (m) => m.defterMesgul);

/** İşlemin başında süre sınırları (SET LOCAL: yalnız bu işlem) */
async function txLimits(tx: Pick<DB, "execute">, lockWaitMs: number) {
  await tx.execute(sql.raw(`set local lock_timeout = '${Math.max(1, Math.round(lockWaitMs))}ms'`));
  await tx.execute(sql.raw(`set local idle_in_transaction_session_timeout = '${LEDGER_IDLE_LIMIT}'`));
}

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
      /**
       * Birikmiş dönem: yeni açılan dönemi kapatan sayım da kesinleşmişse (kendiliğinden mühür kuralıyla, elle değil) ayı; yoksa
       * null. Günlük iş bir koşuda şube başına tek mühür yazar, bunu "sıradaki dönem sonraki koşuda" diye not eder
       */
      next: string | null;
    }
  /** Mühürlenecek dönem yok, dönem bu arada kapandı ya da ekrandaki dönem değişti (sebebiyle); hiçbir şey yazılmadı */
  | { status: "yok"; reason: string }
  /**
   * Mühür şimdi yazılmadı (sebebiyle; hiçbir şey yazılmadı). `wait`: nedenin türü (src/lib/stok-defteri/muhur.ts SealWait).
   * `incomplete`: kapatan tam sayım yok AMA açılıştan sonra kesinleşmiş bir ay var (sayımı eksik): dönem uzar; sabah işi
   * yöneticilere ay başına bir kez bildirir
   */
  | { status: "bekliyor"; reason: string; wait: Exclude<SealWait, "engel">; incomplete?: LedgerIncomplete }
  /** Engel: `reason` uzun metin (kart, not), `blocker` yapılandırılmış hâli (sabah işinin kısa hata satırı) */
  | { status: "bekliyor"; reason: string; wait: "engel"; blocker: SealBlocker };

/** Okunurken değişen dönem (yarış; geçici) */
const CHANGED_TEXT = zMetin(stokHata, (m) => m.donemDegisti);
/** Hesaptan sonra sayım kaydedildi ya da bir malzemenin birimi / fiyat kaynağı değişti (sayımın damgası; yarış; geçici) */
export const COUNT_CHANGED_TEXT = zMetin(stokHata, (m) => m.donemSayimDegisti);
/** Hesaptan sonra bir faturanın stok girişi değişti (Paraşüt eşitlemesi, şube, ürün bağlantısı ya da çarpan; yarış; geçici) */
export const INVOICES_CHANGED_TEXT = zMetin(stokHata, (m) => m.donemFaturaDegisti);

/** Fatura girişlerinin damgası: malzeme başına hareketler (tarih, tür, miktar, maliyet, fatura), malzeme sırasıyla */
const inflowStamp = (inflows: LedgerInflows | null): string => JSON.stringify([...(inflows?.moves ?? new Map<number, unknown[]>())].sort(([a], [b]) => a - b));

/**
 * İki JSON değeri aynı mı (anahtar sırasından bağımsız). Dönem satırının jsonb alanları iki ayrı okunuşta karşılaştırılır
 * (dondurulmuş açılış: hesaptaki ve kilidin içindeki)
 */
export function sameJson(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}
/** Ekrandaki dönem artık açık değil (çift tıklama, bayat sayfa) */
const PERIOD_GONE_TEXT = zMetin(stokHata, (m) => m.donemKapandi);
/** Ekrandaki kapatan sayımın ayı sunucunun mühürleyeceği aydan farklı */
export const SCREEN_CHANGED_TEXT = zMetin(stokHata, (m) => m.ekrandakiDonemDegisti);

/** Ay sonu sayımının kesinleştiği iş gününün ekrandaki adı ("11.01.2027") */
const finalDayText = (month: string) => dateTR(countFinalDay(month));

/**
 * Şubenin açık dönemini mühürler (§10.1, §10.2): dönemi kapatan sayım (açılıştan sonraki ilk tam ay sonu sayımı, ayı bitmiş)
 * kesinleştiyse (ertesi ayın 11'i 05:00, ay Dönem kapanışı ile kapandı ya da `manual`: yöneticinin "Dönemi mühürle"si)
 * dönemin hareketlerini sayım farkıyla `stock_ledger_moves`'a, özeti `summary`'ye yazar, açılışı dondurur (henüz
 * dondurulmadıysa), dönemi `muhurlu` yapar ve sayımın kendi FIFO katmanlarıyla yeni dönemi açar. Tuzla ve Marina ayrı ayrı
 * mühürlenir: yalnız `branchId`'nin dönemine yazılır.
 *
 * `expect` (ekrandaki düğme): ekranın gösterdiği açık dönem ve kapatan sayımın ayı. Sunucu, ağır hesaptan önce, açık dönemin ve
 * kapatan sayımın ayının bunlarla aynı olduğuna bakar, değilse yazmaz: çift tıklama, bayat sayfa ya da arada değişen sayım
 * başka bir dönemi ya da ayı mühürlemez. Kilidin içinde ise dönemin hâlâ açık olduğu (arada başka bir mühür ya da durdurma),
 * açılışın, elle stok hareketi damgasının ve karşı şubelerin saklı transfer satırlarının değişmediği yeniden denetlenir. `lockWaitMs`: kilit beklemesi (sınama; varsayılan LEDGER_LOCK_WAIT_MS).
 *
 * `bekliyor` türleri (`wait`): `kesinlesmedi` (kapatan sayım yok ya da kesinleşmedi; kapatan sayım yokken açılıştan sonra sayımı
 * kesinleşmiş eksik bir ay varsa `incomplete` onu söyler: dönem uzar, sabah işi bildirir), `gecici` (okunurken değişen dönem, kilit
 * süresi), `engel` (maliyeti okunamayan gelen transfer; `sealBlocker`, ekranla aynı ön denetim).
 *
 * İşlem hata verirse (COMMIT'in yanıtı koptu) mührün yine de yazılıp yazılmadığı yeniden okunur (`sealCommitted`: dönem bu
 * yazımın anıyla ve adıyla mühürlü): yazılmışsa `muhurlendi` döner, yoksa hata.
 */
export async function sealLedgerPeriod(
  branchId: string,
  opts: { by: string; now?: Date; manual?: boolean; db?: DB; expect?: { periodId: number; closingMonth: string }; lockWaitMs?: number },
): Promise<SealResult> {
  const now = opts.now ?? new Date();
  const db = opts.db ?? getDb();
  const today = businessDate(now);
  const periods = await loadLedgerPeriods(branchId, db);
  const open = periods.find((p) => p.status === "acik") ?? null;
  if (!open) return { status: "yok", reason: hataKaydet(ikiDilde((dil) => sealIssue({ open: false, closing: null, finality: null }, dil)!)) };
  // Ekrandaki dönem ve ay: ağır hesaptan önce (kilidin içindeki yeniden denetim dönemin açık kaldığına bakar: aynı satır)
  if (opts.expect && open.id !== opts.expect.periodId) return { status: "yok", reason: PERIOD_GONE_TEXT };

  // Sayımın damgası modelden ÖNCE (kilidin içinde yeniden bakılır): model yüklendikten sonra kaydedilen sayım damgada görünür
  // ama hesaba girmezdi. Kapatan ay modelden çıkar; damga onu kesin kapsayan ayla alınır: kapatan ay ayı bitmiş bir aydır
  // (closingCountOf), en geç geçen ay. Açılış dondurulmamışsa açılış sayımı da içinde. Sayım yazımı paylaşımlı kilitle
  // beklediği için kilitten sonra değişemez
  const countsThrough = prevMonth(today.slice(0, 7));
  const countsAtRead = await countStamp(db, branchId, countsThrough);
  const model = await branchStockModel(branchId);
  const closingMonth = periodClosingCount(branchId, open.openingCountMonth, model, today);
  if (opts.expect && closingMonth !== opts.expect.closingMonth) return { status: "yok", reason: SCREEN_CHANGED_TEXT };
  const closed = Object.keys((await loadClosedPeriods(db)).months);
  if (!closingMonth) {
    // Kesinleşmiş ama eksik sayım: dönem sessizce uzamasın (sabah işi bildirir; kart zaten sealIssue'yu yazar)
    const overdue = overdueCountMonth({ openingMonth: open.openingCountMonth, today, closedMonths: closed });
    const c = overdue ? sheetCounts(model.stockSheet(overdue)) : null;
    const incomplete: LedgerIncomplete | null = overdue && c ? { periodId: open.id, openingMonth: open.openingCountMonth, month: overdue, counted: c.counted, total: c.total } : null;
    return { status: "bekliyor", reason: hataKaydet(ikiDilde((dil) => sealIssue({ open: true, closing: null, finality: null }, dil)!)), wait: "kesinlesmedi", ...(incomplete ? { incomplete } : {}) };
  }
  const finality = countFinality({ month: closingMonth, today, closedMonths: closed, manual: opts.manual });
  if (!finality) return { status: "bekliyor", reason: hataKaydet(ikiDilde((dil) => sealIssue({ open: true, closing: closingMonth, finality: null, finalDay: finalDayText(closingMonth) }, dil)!)), wait: "kesinlesmedi" };

  const endsOn = sealEndsOn(closingMonth);
  // Elle stok hareketlerinin damgası hesaptan ÖNCE: kilidin içinde yeniden bakılır (yarış, yukarıda)
  const stampAtRead = await ledgerEntriesStamp(db, branchId, open.startsOn, endsOn);
  // Karşı şubelerin mühürde saklı transfer satırları da hesaptan ÖNCE (kilidin içinde yeniden bakılır): alıcının saklı girişi
  // olan çıkış o değere sabitlenir (transfer değerleme farkı, §18 dördüncü ön koşul); gelen transfer gönderenin saklı çıkışından
  const counterAtRead = await transferCounterparts(db, branchId, open.startsOn, endsOn);
  const transferPins = await loadSealedTransferIns(branchId, open.startsOn, endsOn, db);
  const { view, moves, inflows } = await loadLedger(branchId, now, { through: endsOn });
  if (!view.current || view.current.id !== open.id || !view.opening || view.through !== endsOn) {
    return { status: "bekliyor", reason: CHANGED_TEXT, wait: "gecici" };
  }
  /** Hesabın okuduğu fatura girişleri (kilidin içinde aynı dönem ve şubeyle yeniden okunup karşılaştırılır) */
  const inflowsAtRead = inflowStamp(inflows);
  /** Hesabın açılışı dondurulmuş muydu (kilidin içinde yeniden bakılır) */
  const frozenAtRead = view.current.openingLayers !== null;
  /** Hesabın okuduğu dondurulmuş açılış (kilidin içinde değeriyle karşılaştırılır) */
  const openingAtRead = view.current.openingLayers;
  // Gelen transferin maliyeti gönderen şubenin güncel döneminin yürüyüşünden ya da (o gün mühürlüyse) saklanan kaydından
  // okunur (§9.3): gönderen şubenin o günü ikisinde de değilse (şube durdurulup yeniden başlatıldı) çıkış hiçbir yürüyüşte yok
  // ve transfer tahmini fiyatla girerdi; böyle bir dönem mühürlenmez. Okumadan SONRA bakılır: bu arada gönderen şube yeniden
  // başlatıldıysa burada görülür
  // Engel: kendiliğinden çözülmez (o transfer iptal edilince kalkar); ekran aynı ön denetimi kullanır (sealBlocker)
  const blocker = await sealBlocker(branchId, open.startsOn, endsOn, now, db);
  if (blocker) return { status: "bekliyor", reason: hataKaydet(ikiDilde((dil) => sealBlockedText(blocker, dil))), wait: "engel", blocker };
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

  // Birikmiş dönem (günlük işin notu): yeni dönemi kapatan sayım da kesinleşmiş mi (kendiliğinden kuralıyla; yazımdan bağımsız)
  const nextClosing = periodClosingCount(branchId, closingMonth, model, today);
  const backlog = nextClosing && countFinality({ month: nextClosing, today, closedMonths: closed }) ? nextClosing : null;

  const lockWaitMs = opts.lockWaitMs ?? LEDGER_LOCK_WAIT_MS;
  /** Yazılan mührün anı (işlemin içinde atanır): işlem hata verirse yazımın yine de tamamlanıp tamamlanmadığı bununla bakılır */
  let writtenAt = null as Date | null;
  const sealedResult = (nextPeriodId: number) => ({
    status: "muhurlendi" as const,
    periodId: open.id,
    nextPeriodId,
    openingMonth: open.openingCountMonth,
    closingMonth,
    endsOn,
    finality,
    moves: seal.moves.length,
    summary: seal.summary,
    next: backlog,
  });
  try {
    return await db.transaction(async (tx) => {
      await txLimits(tx, lockWaitMs);
      const groupsIssue = await ledgerGroupsIssue(tx, [...view.opening!.lines, ...seal.summary.lines, ...seal.nextOpening.lines]);
      if (groupsIssue) return { status: "bekliyor" as const, reason: groupsIssue, wait: "gecici" as const };
      // Şubenin ve transfer ettiği şubelerin kilitleri, kimlik sırasıyla (transfer yazımıyla aynı sıra: kilitlenme yok). Karşı şube
      // aynı anda mühürlenirken birimiz öbürünü bekler ve aşağıdaki yeniden denetimde öbürünün saklı satırlarını görür
      await lockLedgerBranches(tx, [branchId, ...counterAtRead.branches]);
      // Kilidin içinde yeniden: başka bir mühür (ya da durdurma) bu arada dönemi kapattıysa ikinci bir şey yazılmaz
      const [row] = await tx.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, open.id)).for("update");
      if (!row || row.status !== "acik" || row.branchId !== branchId) {
        return { status: "yok" as const, reason: opts.expect ? PERIOD_GONE_TEXT : "Bu dönem bu arada kapandı (mühürlendi ya da durduruldu); yeniden yazılmadı." };
      }
      // Hesap `view.opening` ile yapıldı: açılış o okunuşta dondurulmamışken bu arada dondurulduysa (finalizeLedgerOpening)
      // saklanacak açılış hesaplanandan farklı olabilir; yazılmaz. Dondurulmuş açılış bir daha değişmez (yalnız boşken yazılır)
      if ((row.openingLayers !== null) !== frozenAtRead) {
        return { status: "bekliyor" as const, reason: CHANGED_TEXT, wait: "gecici" as const };
      }
      // Dondurulmuş açılışın DEĞERİ de hesabınkiyle aynı olmalı: yeniden mühür (dilim 6-3b) sonraki dönemin açılışını aynı
      // satırda değiştirir; arada değiştiyse hesap eski açılışla yapıldı, yazılmaz
      if (frozenAtRead && !sameJson(row.openingLayers, openingAtRead)) {
        return { status: "bekliyor" as const, reason: "Dönem okunurken değişti (dönemin açılışı bu arada düzeltildi); yeniden deneyin.", wait: "gecici" as const };
      }
      // Modelden sonra bu şubenin sayımı (geçen aya kadar; kapatan ay içinde) değiştiyse hesap eski sayımla yapıldı: yazılmaz.
      // Kilit alındı: bundan sonra gelen sayım kaydı mührü bekler
      if ((await countStamp(tx, branchId, countsThrough)) !== countsAtRead) {
        return { status: "bekliyor" as const, reason: COUNT_CHANGED_TEXT, wait: "gecici" as const };
      }
      // Hesaptan sonra bu döneme mal girişi, düzeltme, transfer yazıldıysa ya da biri iptal edildiyse hesap eksik: yazılmaz.
      // Kilit alındı: bundan sonra gelen yazım dönemi mühürlü bulur
      if ((await ledgerEntriesStamp(tx, branchId, open.startsOn, endsOn)) !== stampAtRead) {
        return { status: "bekliyor" as const, reason: "Dönem okunurken değişti (bu arada stok hareketi girildi ya da iptal edildi); yeniden deneyin.", wait: "gecici" as const };
      }
      // Faturalar damgada değil, her okunuşta kalemlerinden türetilir: hesaptan sonra bu dönemin bir faturası eşitlendiyse,
      // şubesi, tarihi, ürün bağlantısı ya da çarpanı değiştiyse hesap eski girişlerle yapıldı: yazılmaz. Paraşüt eşitlemesi defter
      // kilidini beklemez; faturayı ve kalemlerini tek işlemde yazar, burada yarım hâli görülmez. Bekleyenler hareket değildir
      // (`open: false`)
      const inflowsNow = await loadLedgerInflows({ branchId, startsOn: open.startsOn, to: endsOn, open: false, db: tx });
      if (inflowStamp(inflowsNow) !== inflowsAtRead) {
        return { status: "bekliyor" as const, reason: INVOICES_CHANGED_TEXT, wait: "gecici" as const };
      }
      // Hesaptan sonra karşı şube mühürlendiyse (saklı transfer satırı eklendi) hesap eski okumayla yapıldı: yazılmaz. Gönderen
      // önce mühürlendiyse gelen transfer onun saklı çıkışından, alıcı önce mühürlendiyse çıkış onun saklı girişine sabitlenerek
      // yeniden hesaplanır (iki şubede çıkış + giriş = 0)
      if ((await transferCounterparts(tx, branchId, open.startsOn, endsOn)).stamp !== counterAtRead.stamp) {
        return { status: "bekliyor" as const, reason: zMetin(stokHata, (m) => m.donemTransferMuhurlendi), wait: "gecici" as const };
      }
      const sealedAt = new Date();
      writtenAt = sealedAt;
      await insertMoves(tx, row, seal.moves);
      // Açılış yalnız boşsa yazılır (dondurulmamış açılış hesaptakidir); dolu açılış yeniden yazılmaz (migration 0121'deki
      // tetik kesinleşmiş açılışın değişmesini reddeder; aynı değer reddedilmezdi ama yazmaya gerek yok)
      const opening: { openingLayers?: LedgerOpening } = row.openingLayers === null ? { openingLayers: view.opening! } : {};
      await tx
        .update(s.stockLedgerPeriods)
        .set({ status: "muhurlu", closingCountMonth: closingMonth, summary: seal.summary, sealInputs: seal.inputs, ...opening, sealedAt, sealedBy: opts.by })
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
      return sealedResult(next.id);
    });
  } catch (e) {
    // Kilit süre sınırında alınamadı: işlem geri alındı, hiçbir şey yazılmadı (geçici)
    if (isLockTimeout(e)) return { status: "bekliyor", reason: LEDGER_BUSY_TEXT, wait: "gecici" };
    // Yazım tamamlandı ama yanıt koptu (COMMIT'in yanıtı gelmeden bağlantı düştü): mühür veritabanında, bu yazımın anıyla. Başarı
    // döner (sabah işi "mühürlendi" yazar, bildirim gider); yeniden okunamazsa aşağıdaki gibi hata
    const committed = writtenAt ? await sealCommitted(db, open.id, closingMonth, writtenAt, opts.by) : null;
    if (committed !== null) {
      console.warn("[stok-defteri] mühür yazıldı, yanıt koptu; mühür başarı sayıldı", { branchId, periodId: open.id, error: (e as Error).message });
      return sealedResult(committed);
    }
    // Veritabanı mührü geri çevirdi (migration 0121'in tetiği, kısıt) ya da yazım düştü: işlem geri alındı. Sorgu iletisi SQL'i
    // ve parametreleri (özet JSON'u) taşır: zile, e-postaya ve düğmeye kısa sade satır, tam hata yalnız sunucu günlüğüne
    console.error("[stok-defteri] mühür yazılamadı", { branchId, periodId: open.id, error: e });
    // Düğme (UserError'ı attempt() hata kaydına yazmaz): beklenmeyen hata uygulamanın hata kaydına da düşer (kayıt sorgunun
    // parametrelerini almaz, src/lib/error-log.ts describeError). Sabah işinin hatası zile ve e-postaya kısa satırla gider
    if (opts.manual) reportActionError(e);
    else void reportError(() => jobErrorEntry(e, `Sabah işi · stok mührü yazılamadı · ${branchId}`));
    throw new UserError(SEAL_WRITE_FAILED_TEXT);
  }
}

/**
 * İşlem hata verdikten sonra mühür yine de yazılmış mı (COMMIT tamamlandı, yanıtı koptu): dönem `muhurlu`, kapatan ay, yazan ve
 * yazılan an bu yazımınki. Yazılmışsa sonraki dönemin kimliği, değilse ya da okunamazsa null (çağıran hatayı sürdürür)
 */
async function sealCommitted(db: DB, periodId: number, closingMonth: string, sealedAt: Date, by: string): Promise<number | null> {
  try {
    const p = s.stockLedgerPeriods;
    const [row] = await db.select({ branchId: p.branchId, status: p.status, closingCountMonth: p.closingCountMonth, sealedAt: p.sealedAt, sealedBy: p.sealedBy }).from(p).where(eq(p.id, periodId));
    if (!row || row.status !== "muhurlu" || row.closingCountMonth !== closingMonth || row.sealedBy !== by || row.sealedAt?.getTime() !== sealedAt.getTime()) return null;
    const [next] = await db
      .select({ id: p.id })
      .from(p)
      .where(and(eq(p.branchId, row.branchId), eq(p.openingCountMonth, closingMonth)))
      .orderBy(desc(p.id))
      .limit(1);
    return next?.id ?? null;
  } catch (e) {
    console.error("[stok-defteri] mühür: yazıldı mı diye yeniden okunamadı", { periodId, error: (e as Error).message });
    return null;
  }
}

export type ResealResult =
  | {
      status: "yeniden_muhurlendi";
      periodId: number;
      nextPeriodId: number;
      closingMonth: string;
      /** Kaçıncı mühür (ilki dönem satırında; yeniden mühürler 2'den başlar) */
      sealNo: number;
      /** Sayımı değişen kalem sayısı (Listede olmayanlar değiştiyse +1) */
      changed: number;
      /** Sayımı değişen kalem sayısı (izlenmeyenler dahil) ve Listede olmayanlar değişti mi (bildirimin metni) */
      items: number;
      extras: boolean;
      /** Eklenen sayım farkı satırı */
      moves: number;
      diffDelta: number;
      nextDelta: number;
      summary: LedgerSealSummary;
    }
  /** Yeniden mühürlenemez ya da yapılacak bir şey yok (sebebiyle); hiçbir şey yazılmadı */
  | { status: "yok"; reason: string }
  /** Şimdi yazılmadı (yarış ya da kilit süresi; geçici): hiçbir şey yazılmadı */
  | { status: "bekliyor"; reason: string };

/** Ekrandaki değişiklik listesi sunucunun bugünkü hesabından farklı (bu arada sayım değişti) */
export const RESEAL_SCREEN_CHANGED_TEXT = zMetin(stokHata, (m) => m.sayimEkrandakindenFarkli);
/** Sayım mühürden sonra değişmedi */
export const RESEAL_NOTHING_TEXT = zMetin(stokHata, (m) => m.yenidenMuhurlenecekYok);

/**
 * Şubenin SON mühürlü dönemini, kapatan ayın bugünkü sayımıyla yeniden mühürler (ST1-6 dilim 6-3b; plan §18, saf hesap
 * src/lib/stok-defteri/muhur.ts resealLedger). Yalnız yönetici (çağıran denetler). Koşullar: dönem şubenin son mühürlü dönemi,
 * sonraki dönem AÇIK (zincirleme yok), kapatan ay Dönem kapanışı'nda açık, kapatan sayım tam, mühür girdi fotoğraflı
 * (`seal_inputs`; fotoğrafsız eski mühür yeniden mühürlenmez). Kendiliğinden çalışmaz.
 *
 * Kaynaklardan (satış, fatura, mal girişi) hesap için hiçbir şey okunmaz: yalnız fotoğraf ve bugünkü sayım. Mührün okuduğu
 * fatura girişleri (`loadLedgerInflows`, aynı okuyucu) ve sayımın damgası hesaptan ÖNCE ve kilidin içinde yeniden okunur;
 * değiştiyse yazılmaz (`bekliyor`). Kilit: şubenin ve dönemde transfer ettiği şubelerin defter kilidi (`lockLedgerBranches`).
 *
 * Yazdıkları, tek işlemde: `stock_ledger_reseals`'e önceki özet ve sonraki dönemin önceki açılışıyla bir satır; aynı işlemde
 * geçiş (`set_config(..., true)`; migration 0122'nin tetiği geçişi o satıra bağlar); değişen her izlenen kalem için bir
 * `sayim_farki` satırı (`sayim:<ay>#n`; mevcut satırlar değişmez); dönemin özeti; sonraki dönemin açılışı (yalnız değişen
 * kalemler, değerine yalnız Δ). `expectKey` (ekran): onay penceresinin gösterdiği değişiklik; sunucunun hesabı farklıysa yazmaz.
 */
export async function resealLedgerPeriod(
  branchId: string,
  opts: { by: string; periodId: number; expectKey?: string; now?: Date; db?: DB; lockWaitMs?: number },
): Promise<ResealResult> {
  const db = opts.db ?? getDb();
  const periods = await loadLedgerPeriods(branchId, db);
  const target = periods.find((p) => p.id === opts.periodId);
  if (!target || target.status !== "muhurlu" || !target.closingCountMonth || !target.summary || !target.openingLayers) {
    return { status: "yok", reason: zMetin(stokHata, (m) => m.donemMuhurluDegil) };
  }
  const last = periods.filter((p) => p.status === "muhurlu").sort((a, b) => (a.startsOn < b.startsOn ? 1 : a.startsOn > b.startsOn ? -1 : 0))[0];
  const closingMonth = target.closingCountMonth;
  const next = periods.find((p) => p.openingCountMonth === closingMonth) ?? null;
  const inputs = target.sealInputs ?? null;
  if (!inputs) return { status: "yok", reason: RESEAL_NO_INPUTS_TEXT };
  if (last.id !== target.id || !next || next.status !== "acik" || !next.openingLayers) return { status: "yok", reason: RESEAL_NOT_LAST_TEXT };
  const endsOn = sealEndsOn(closingMonth);
  const monthClosed = closingMonth in (await loadClosedPeriods(db)).months;

  // Damgalar hesaptan ÖNCE (kilidin içinde yeniden bakılır): sayım (kapatan aya kadar; ay sonu tablosunun havuzu önceki
  // sayımlara dayanır), dönemin fatura girişleri (mührün okuyucusu) ve transfer yapılan şubelerin saklı satırları
  const countsAtRead = await countStamp(db, branchId, closingMonth);
  const inflowsAtRead = inflowStamp(await loadLedgerInflows({ branchId, startsOn: target.startsOn, to: endsOn, open: false, db }));
  const counterAtRead = await transferCounterparts(db, branchId, target.startsOn, endsOn);
  const model = await branchStockModel(branchId);
  const sheet = model.stockSheet(closingMonth);
  const reseal = (dil: Dil) => resealIssue({ hasInputs: true, nextOpen: true, closingMonth, monthClosed, count: sheetCounts(sheet) }, dil);
  if (reseal("tr")) return { status: "yok", reason: hataKaydet(ikiDilde((dil) => reseal(dil)!)) };
  const resealsAtRead = await resealCount(db, target.id);
  const summaryAtRead = target.summary as LedgerSealSummary;
  const plan = resealLedger({
    summary: summaryAtRead,
    opening: target.openingLayers,
    inputs,
    closing: sheet,
    nextOpening: next.openingLayers,
    sealNo: resealsAtRead + 2,
  });
  if (opts.expectKey !== undefined && (plan?.key ?? null) !== opts.expectKey) return { status: "yok", reason: RESEAL_SCREEN_CHANGED_TEXT };
  if (!plan) return { status: "yok", reason: RESEAL_NOTHING_TEXT };

  try {
    return await db.transaction(async (tx) => {
      await txLimits(tx, opts.lockWaitMs ?? LEDGER_LOCK_WAIT_MS);
      const groupsIssue = await ledgerGroupsIssue(tx, [...plan.summary.lines, ...plan.nextOpening.lines]);
      if (groupsIssue) return { status: "bekliyor" as const, reason: groupsIssue };
      await lockLedgerBranches(tx, [branchId, ...counterAtRead.branches]);
      const [row] = await tx.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, target.id)).for("update");
      const [nextRow] = await tx.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, next.id)).for("update");
      if (!row || row.status !== "muhurlu" || !nextRow || nextRow.status !== "acik") return { status: "yok" as const, reason: RESEAL_NOT_LAST_TEXT };
      // Kilidin içinde yeniden: başka bir yeniden mühür, sonraki dönemin mührü ya da açılışın değişmesi
      if (!sameJson(row.summary, summaryAtRead) || !sameJson(nextRow.openingLayers, next.openingLayers) || (await resealCount(tx, target.id)) !== resealsAtRead) {
        return { status: "bekliyor" as const, reason: zMetin(stokHata, (m) => m.donemYenidenMuhurlendi) };
      }
      if (closingMonth in (await loadClosedPeriods(tx)).months) return { status: "yok" as const, reason: hataKaydet(ikiDilde((dil) => resealIssue({ hasInputs: true, nextOpen: true, closingMonth, monthClosed: true, count: { counted: 1, total: 1 } }, dil)!)) };
      if ((await countStamp(tx, branchId, closingMonth)) !== countsAtRead) return { status: "bekliyor" as const, reason: COUNT_CHANGED_TEXT };
      const inflowsNow = await loadLedgerInflows({ branchId, startsOn: target.startsOn, to: endsOn, open: false, db: tx });
      if (inflowStamp(inflowsNow) !== inflowsAtRead) return { status: "bekliyor" as const, reason: INVOICES_CHANGED_TEXT };
      if ((await transferCounterparts(tx, branchId, target.startsOn, endsOn)).stamp !== counterAtRead.stamp) {
        return { status: "bekliyor" as const, reason: zMetin(stokHata, (m) => m.donemTransferMuhurlendi) };
      }
      const sealNo = resealsAtRead + 2;
      const changed = plan.changes.length + (plan.extrasChanged ? 1 : 0);
      // Önce kayıt (önceki rakamlar), sonra aynı işlemde geçiş: tetik geçişi bu kayda bağlar (oturum düzeyi izin geçmez)
      await tx.insert(s.stockLedgerReseals).values({
        periodId: row.id,
        nextPeriodId: nextRow.id,
        branchId,
        sealNo,
        previousSummary: row.summary as LedgerSealSummary,
        previousNextOpening: nextRow.openingLayers!,
        changedItems: changed,
        createdBy: opts.by,
      });
      await tx.execute(sql`select set_config('stok_defteri.yeniden_muhur', ${String(row.id)}, true)`);
      await insertMoves(tx, row, plan.moves);
      await tx
        .update(s.stockLedgerPeriods)
        .set({ summary: plan.summary })
        .where(and(eq(s.stockLedgerPeriods.id, row.id), eq(s.stockLedgerPeriods.status, "muhurlu")));
      await tx
        .update(s.stockLedgerPeriods)
        .set({ openingLayers: plan.nextOpening })
        .where(and(eq(s.stockLedgerPeriods.id, nextRow.id), eq(s.stockLedgerPeriods.status, "acik")));
      return {
        status: "yeniden_muhurlendi" as const,
        periodId: row.id,
        nextPeriodId: nextRow.id,
        closingMonth,
        sealNo,
        changed,
        items: plan.changes.length,
        extras: plan.extrasChanged,
        moves: plan.moves.length,
        diffDelta: plan.diffDelta,
        nextDelta: plan.nextDelta,
        summary: plan.summary,
      };
    });
  } catch (e) {
    if (isLockTimeout(e)) return { status: "bekliyor", reason: LEDGER_BUSY_TEXT };
    // Veritabanı yeniden mührü geri çevirdi (tetik, kısıt) ya da yazım düştü: işlem geri alındı. Sorgu iletisi SQL'i ve
    // parametreleri (özet JSON'u) taşır: kullanıcıya kısa sade satır, tam hata sunucu günlüğüne ve (parametresiz) hata kaydına
    console.error("[stok-defteri] yeniden mühür yazılamadı", { branchId, periodId: target.id, error: e });
    reportActionError(e);
    throw new UserError(RESEAL_WRITE_FAILED_TEXT);
  }
}

/** Dönemin yeniden mühür sayısı (kayıtlar yalnız eklenir) */
async function resealCount(db: Pick<DB, "select">, periodId: number): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.stockLedgerReseals).where(eq(s.stockLedgerReseals.periodId, periodId));
  return r?.n ?? 0;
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

/** Maliyeti okunamayan gelen transferler (tek tanım src/server/data/stok-defteri.ts; mührün engeli `sealBlocker`) */
export { unreadableSourceTransfers };

export type FinalizeOpeningResult =
  | { status: "donduruldu"; periodId: number; month: string; finality: CountFinalReason; value: number }
  | { status: "yok" | "zaten"; reason: string }
  /** `wait`: açılış sayımı kesinleşmedi (olağan) ya da kilit süre sınırında alınamadı (geçici) */
  | { status: "bekliyor"; reason: string; wait: Exclude<SealWait, "engel"> };

/**
 * Açık dönemin açılışını dondurur (§6.3): açılış sayımı kesinleşince (ertesi ayın 11'i 05:00 ya da ay Dönem kapanışı ile
 * kapandı) Stok sayımı'nın o ay için şube kipinde hesapladığı FIFO katmanları dönem satırına (`opening_layers`) yazılır; o
 * ana kadar her okunuşta sayımdan hesaplanır. Dondurulduktan sonra sayımdaki düzeltme ya da geç gelen faturanın dönemsel
 * değerlemesi defterin açılışını değiştirmez. Zaten dondurulmuşsa yazmaz. Kilit süre sınırında alınamazsa geçici `bekliyor`.
 */
export async function finalizeLedgerOpening(branchId: string, opts: { now?: Date; db?: DB; lockWaitMs?: number } = {}): Promise<FinalizeOpeningResult> {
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
  if (!finality) return { status: "bekliyor", reason: `Açılış sayımı ${finalDayText(month)} 05:00'te kesinleşir.`, wait: "kesinlesmedi" };
  // Sayımın damgası hesaptan ÖNCE (açılış ayına kadar), kilidin içinde yeniden bakılır: arada kaydedilen sayım açılışa girmezdi
  const countsAtRead = await countStamp(db, branchId, month);
  const model = await branchStockModel(branchId);
  const opening = openingFromSheet(model.stockSheet(month), open.startsOn);
  /** İşlem açılışı yazdı mı (hata verirse yazımın tamamlanıp tamamlanmadığı yeniden okunur) */
  let wrote = false as boolean;
  try {
    return await db.transaction(async (tx) => {
      await txLimits(tx, opts.lockWaitMs ?? LEDGER_LOCK_WAIT_MS);
      const groupsIssue = await ledgerGroupsIssue(tx, opening.lines);
      if (groupsIssue) return { status: "bekliyor" as const, reason: groupsIssue, wait: "gecici" as const };
      await tx.execute(ledgerBranchLock(branchId));
      if ((await countStamp(tx, branchId, month)) !== countsAtRead) {
        return { status: "bekliyor" as const, reason: COUNT_CHANGED_TEXT, wait: "gecici" as const };
      }
      const done = await tx
        .update(s.stockLedgerPeriods)
        .set({ openingLayers: opening })
        .where(and(eq(s.stockLedgerPeriods.id, open.id), eq(s.stockLedgerPeriods.status, "acik"), isNull(s.stockLedgerPeriods.openingLayers)))
        .returning({ id: s.stockLedgerPeriods.id });
      if (!done.length) return { status: "zaten" as const, reason: "Açılış bu arada kesinleşti ya da dönem kapandı." };
      wrote = true;
      return { status: "donduruldu" as const, periodId: open.id, month, finality, value: opening.value };
    });
  } catch (e) {
    if (isLockTimeout(e)) return { status: "bekliyor", reason: LEDGER_BUSY_TEXT, wait: "gecici" };
    // Yazım tamamlandı ama yanıt koptu: dönemin açılışı bu yazımın değeriyse başarı (sabah işi "kesinleşti" yazar, bildirim gider)
    if (wrote && (await openingCommitted(db, open.id, opening))) {
      console.warn("[stok-defteri] açılış dondu, yanıt koptu; başarı sayıldı", { branchId, periodId: open.id, error: (e as Error).message });
      return { status: "donduruldu", periodId: open.id, month, finality, value: opening.value };
    }
    throw e;
  }
}

/** İşlem hata verdikten sonra açılış yine de bu değerle yazılmış mı (okunamazsa false: çağıran hatayı sürdürür) */
async function openingCommitted(db: DB, periodId: number, opening: LedgerOpening): Promise<boolean> {
  try {
    const [row] = await db.select({ openingLayers: s.stockLedgerPeriods.openingLayers }).from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, periodId));
    return !!row && row.openingLayers !== null && sameJson(row.openingLayers, opening);
  } catch (e) {
    console.error("[stok-defteri] açılış: yazıldı mı diye yeniden okunamadı", { periodId, error: (e as Error).message });
    return false;
  }
}

/**
 * Dönemin önceli mühürlü mü: şubede kapanış sayımı dönemin açılış ayı olan mühürlü dönem var (dönem o mührün sonraki açılışıyla
 * açıldı; migration 0137 `stok_onceki_muhurlu_var` ile aynı tanım). Öyleyse açılışı yalnız yeniden mühür değiştirir
 */
export async function sealedBeforePeriod(db: Pick<DB, "select">, period: { branchId: string; openingCountMonth: string }): Promise<boolean> {
  const p = s.stockLedgerPeriods;
  const rows = await db
    .select({ id: p.id })
    .from(p)
    .where(and(eq(p.branchId, period.branchId), eq(p.status, "muhurlu"), eq(p.closingCountMonth, period.openingCountMonth)))
    .limit(1);
  return rows.length > 0;
}

export type OpeningAddResult =
  | { status: "eklendi"; periodId: number; month: string; added: { ingredientId: number; name: string }[]; previousValue: number; value: number }
  /** Eklenemez ya da eklenecek yok (sebebiyle); hiçbir şey yazılmadı */
  | { status: "yok"; reason: string }
  /** Şimdi yazılmadı (yarış ya da kilit süresi; geçici); hiçbir şey yazılmadı */
  | { status: "bekliyor"; reason: string };

/**
 * Açık dönemin dondurulmuş açılışına eksik kalemleri ekler (docs/STOK-DEFTERI.md §10d "Açılışa eksik kalemleri ekle"; saf
 * kurallar src/lib/stok-defteri/acilis-ekle.ts): açılış ayının bugünkü sayımında sayılmış olup açılışta olmayan kalemler
 * `openingFromSheet` satırlarıyla (şube kipi) açılışın sonuna eklenir, değer eklenenler kadar artar; eski satırlar ve
 * izlenmeyenler değişmez. Yalnız önceli mühürlü olmayan dönemde (öbüründe kalemi Yeniden mühürle geçirir). Yetki çağıranın işidir
 * (yöneticinin eylemi src/server/actions/stok-defteri.ts addToStockLedgerOpening).
 *
 * Yazdıkları, tek işlemde: `stock_ledger_opening_additions`'a önceki açılışla bir kayıt, sonra dönemin açılışı (migration 0137'nin
 * tetiği değişikliği aynı işlemdeki kayda bağlar ve yalnız ekleme olduğunu denetler). Sayım, fatura, satış ve Gelir-gider
 * tablolarına hiçbir şey yazılmaz.
 *
 * Yarış (açılış dondurma ve mühürle aynı düzen): sayımın damgası hesaptan önce alınır; şubenin defter kilidi (`lockWaitMs`,
 * varsayılan LEDGER_LOCK_WAIT_MS) ve dönem satırının FOR UPDATE'i içinde dönemin hâlâ açık olduğu, açılışın hesaptakiyle aynı
 * olduğu (başka bir ekleme) ve sayımın damgası yeniden denetlenir; değiştiyse yazılmaz (`bekliyor`). `expectKey` (ekran): onay
 * penceresinin gösterdiği ekleme; sunucunun hesabı farklıysa yazmaz. İşlem hata verirse (COMMIT'in yanıtı koptu) açılışın bu
 * yazımın değeriyle yazılıp yazılmadığı yeniden okunur: yazılmışsa başarı.
 */
export async function addToLedgerOpening(
  branchId: string,
  opts: { by: string; periodId: number; expectKey?: string; db?: DB; lockWaitMs?: number },
): Promise<OpeningAddResult> {
  const db = opts.db ?? getDb();
  const [open] = await db
    .select()
    .from(s.stockLedgerPeriods)
    .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")))
    .limit(1);
  if (!open || open.id !== opts.periodId) return { status: "yok", reason: OPENING_ADD_NOT_OPEN_TEXT };
  const issue = openingAdditionIssue({ open: true, frozen: open.openingLayers !== null, sealedBefore: await sealedBeforePeriod(db, open) });
  if (issue) return { status: "yok", reason: issue };
  const frozen = open.openingLayers!;
  const month = open.openingCountMonth;
  // Sayımın damgası hesaptan ÖNCE (açılış ayına kadar), kilidin içinde yeniden bakılır: arada kaydedilen sayım hesaba girmezdi
  const countsAtRead = await countStamp(db, branchId, month);
  const model = await branchStockModel(branchId);
  const add = openingAddition(frozen, model.stockSheet(month));
  if (opts.expectKey !== undefined && add.key !== opts.expectKey) {
    return { status: "yok", reason: add.lines.length ? OPENING_ADD_SCREEN_CHANGED_TEXT : OPENING_ADD_NOTHING_TEXT };
  }
  if (!add.lines.length) return { status: "yok", reason: OPENING_ADD_NOTHING_TEXT };
  // Veritabanının satır denetimiyle aynı kural (migration 0137): tutmayan satır sade iletiyle döner, yazım denenmez
  const bad = (dil: Dil) => add.lines.map((l) => additionLineIssue(l, dil)).filter((x): x is string => x !== null);
  if (bad("tr").length) return { status: "yok", reason: hataKaydet(ikiDilde((dil) => stokHata(dil).acilisaEklenemedi(bad(dil).join("; ")))) };
  const next = withAddition(frozen, add);
  const added = add.lines.map((l) => ({ ingredientId: l.ingredientId, name: l.name }));
  /** İşlem açılışı yazdı mı (hata verirse yazımın tamamlanıp tamamlanmadığı yeniden okunur) */
  let wrote = false as boolean;
  try {
    return await db.transaction(async (tx): Promise<OpeningAddResult> => {
      await txLimits(tx, opts.lockWaitMs ?? LEDGER_LOCK_WAIT_MS);
      const groupsIssue = await ledgerGroupsIssue(tx, next.lines);
      if (groupsIssue) return { status: "bekliyor", reason: groupsIssue };
      await tx.execute(ledgerBranchLock(branchId));
      const [row] = await tx.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.id, open.id)).for("update");
      if (!row || row.status !== "acik" || row.branchId !== branchId || !row.openingLayers) return { status: "yok", reason: OPENING_ADD_NOT_OPEN_TEXT };
      // Kilidin içinde yeniden: başka bir ekleme (öbür sekme) ya da sayım kaydı
      if (!sameJson(row.openingLayers, frozen)) return { status: "bekliyor", reason: OPENING_ADD_CHANGED_TEXT };
      if ((await countStamp(tx, branchId, month)) !== countsAtRead) return { status: "bekliyor", reason: COUNT_CHANGED_TEXT };
      // Önce kayıt (önceki açılış), sonra aynı işlemde açılış: tetik değişikliği bu kayda bağlar (oturum ayarı geçmez)
      await tx.insert(s.stockLedgerOpeningAdditions).values({
        periodId: row.id,
        branchId,
        ingredientIds: added.map((a) => a.ingredientId),
        previousOpening: row.openingLayers,
        previousValue: row.openingLayers.value,
        newValue: next.value,
        createdBy: opts.by,
      });
      const done = await tx
        .update(s.stockLedgerPeriods)
        .set({ openingLayers: next })
        .where(and(eq(s.stockLedgerPeriods.id, row.id), eq(s.stockLedgerPeriods.status, "acik")))
        .returning({ id: s.stockLedgerPeriods.id });
      if (!done.length) throw new Error("açılışa ekleme: kilitli dönem satırı güncellenmedi");
      wrote = true;
      return { status: "eklendi", periodId: row.id, month, added, previousValue: frozen.value, value: next.value };
    });
  } catch (e) {
    if (isLockTimeout(e)) return { status: "bekliyor", reason: LEDGER_BUSY_TEXT };
    // Yazım tamamlandı ama yanıt koptu: dönemin açılışı bu yazımın değeriyse başarı
    if (wrote && (await openingCommitted(db, open.id, next))) {
      console.warn("[stok-defteri] açılışa ekleme yazıldı, yanıt koptu; başarı sayıldı", { branchId, periodId: open.id, error: (e as Error).message });
      return { status: "eklendi", periodId: open.id, month, added, previousValue: frozen.value, value: next.value };
    }
    // Veritabanı eklemeyi geri çevirdi (tetik, kısıt) ya da yazım düştü: işlem geri alındı. Sorgu iletisi açılışın JSON'unu
    // taşır: kullanıcıya kısa sade satır, tam hata sunucu günlüğüne ve (parametresiz) hata kaydına
    console.error("[stok-defteri] açılışa ekleme yazılamadı", { branchId, periodId: open.id, error: e });
    reportActionError(e);
    throw new UserError(OPENING_ADD_WRITE_FAILED_TEXT);
  }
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
