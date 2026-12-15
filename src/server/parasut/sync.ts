import "server-only";

import { and, desc, eq, gte, inArray, isNotNull, like, lt, notInArray, notLike, or, sql } from "drizzle-orm";

import { supplierMatchKey } from "@/app/panel/faturalar/rules";
import { cleanTaxNumber } from "@/app/panel/tedarikciler/logic";
import { takesCreditOnArrival } from "@/lib/cari/balance";
import { COMMISSION_CATEGORY, INVOICE_CATEGORIES, SEPARATE_CATEGORIES } from "@/lib/constants";
import { dateTR, num, tl2 } from "@/lib/format";
import { LINKABLE_CATEGORIES } from "@/lib/invoice-linking";
import { purchaseVat } from "@/lib/kdv";
import { ayniTutar } from "@/lib/money";
import { appliedKeyOf, firstPriceCertain, holdLogText, livePct, previousInvoicePrice, priceStep, reopenApplied, repeatCount, staleHolds } from "@/lib/price-hold";
import { packEvidence } from "@/lib/product-match";
import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";
import { newInvoiceBranch, supplierDefaultValue, tlFaturaSubesi, type InvoiceBranchValue } from "@/lib/invoice-branch";
import { parseIgnored, parseIgnoredSuppliers, type IgnoredProduct, type IgnoredSupplier } from "@/lib/product-ignore";
import { addDays, syncedDueDate, todayTR } from "@/lib/reminders";
import { bulkPrice } from "@/lib/supplier-prices";
import { accountDate, monthTitle, type ClosedPeriods } from "@/lib/closed-period";
import { ACTIVITY_DETAIL_MAX, logActivity } from "@/server/actions/log";
import { closedPeriodsLocked, loadClosedPeriods } from "@/server/closed-period";
import { supersedeHolds } from "@/server/data/price-holds";
import { suspectFactorLine } from "@/server/data/purchase-lots-query";
import { flagStockOnlyInvoices } from "@/server/data/stock-only-invoices";
import { applyCreditOnArrival, arrivalLedgerBase, cardResolver, releaseInvoiceLinks, resettleAfterSync, trackedCardResolver, type TrackedCard, type Tx } from "@/server/cari/settle";
import { loadPaidOnDelivery, loadPaymentsSince, type PaidOnDelivery } from "@/server/data/suppliers";
import { sharedShownFor } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { getDb, schema as s } from "@/server/db";

import { PAGE_SIZE, ParasutAuthError, ParasutClient, ParasutDeadlineError, ParasutError } from "./client";
import { MANAGED_QTY_NOTE, NO_PURCHASE_NOTE } from "./constants";
import { DEFAULT_PARASUT_ACCOUNT, accountNs, parasutKey, parseBillKey, qualifyBillKey } from "@/lib/parasut/accounts";

import { accountInvoiceBranch, invoiceAccountWhere } from "./accounts";
import { readParasutConfig } from "./config";
import { str, type ListResponse, type ShowResponse } from "./jsonapi";
import { categoryNeedsReview, eInvoiceToDraft, eInvoiceUpdateNote, isSupplierReturn, shouldImportEInvoice, withholdingVatFill, type EInvoiceAttrs, type EInvoiceDraft } from "./einvoice";
import { parseLateCursor, runLateScan } from "./late-bills";
import { readEInvoiceLines, type LineReadStats } from "./lines";
import {
  billToDraft,
  CUSTOMER_CONTACT_NOTE,
  customerContactBill,
  eInvoiceDeleted,
  feedsSupplierHistory,
  findByEInvoiceNo,
  findExisting,
  gibNoClash,
  gibNoClashNote,
  missingRateNote,
  newInvoicePayment,
  nextTaxNumber,
  pickCategory,
  invoicedFrom,
  SALES_RETURN,
  salesReturnSender,
  shouldImport,
  supplierHistory,
  supplierKey,
  type BillDraft,
  type CardOf,
  type ExistingInvoice,
  type LineDraft,
} from "./mapping";
import { mergeReturns, parseReturnLog, preferBillSender, RETURN_KEEP_DAYS, salesReturnEntry, type ReturnEntry, type ReturnLog } from "./returns";
import { backfillSupplierTaxNumbers } from "./tax-backfill";
import {
  CONTACTS_KEY,
  CURSOR_KEY,
  DUE_KEY,
  E_CURSOR_KEY,
  HISTORY_KEY,
  IGNORE_KEY,
  LAST_BILL_KEY,
  PENDING_KEY,
  PRICE_KEY,
  PRODUCT_IGNORE_KEY,
  RESUME_KEY,
  SUPPLIER_IGNORE_KEY,
  RETURNS_KEY,
} from "./keys";
import type { InvoiceSource } from "@/lib/import-labels";

const PLACEHOLDER_SUPPLIER = "Paraşüt tedarikçisi";
/** Önceki eşitlemeden sonra değişmiş olabilecek faturalar için geriye bakış */
const LOOKBACK_DAYS = 75;
/** Okuma + yazma toplam süresi (Vercel işlevi 60 sn) */
const DEADLINE_MS = 45_000;
/** Aynı anda tek eşitleme: başlangıç denetimi bu danışma kilidi altında (client.ts TOKEN_LOCK = 7_340_211) */
const SYNC_LOCK = 7_340_212;
/**
 * Bundan eski "sürüyor" kaydı yarıda kesilmiş sayılır (işlev en çok 60 sn çalışır); daha yenisi süren bir
 * eşitlemedir
 */
const STALE_RUN_MS = 120_000;
/** Başka bir eşitleme sürerken verilen yanıt (cron işleri ve "Şimdi eşitle" bunu gösterir) */
export const SYNC_BUSY = "Paraşüt eşitlemesi zaten sürüyor; bir iki dakika sonra yeniden deneyin.";
/** Okumanın payı; kalan süre yazmaya ve doğrulamaya kalır */
const FETCH_SHARE = 0.6;
/** Tedarikçi adlarını /contacts ile okumanın bırakıldığı an (sürenin payı) */
const CONTACTS_SHARE = 0.75;
/** Bir çalışmada tek tek yeniden okunacak en fazla fatura (listede görünmeyenler + pencere dışı ödenmemişler) */
const RECHECK_LIMIT = 8;
/** Geç girilenler için bir çalışmada en çok okunacak sayfa (25'er fatura; günde birkaç fatura girilir) */
const LATE_PAGES = 4;
/**
 * "supplier" belgelenen include listesinde yok ama çalışıyor (topluluk istemcileri); reddedilirse
 * tedarikçisiz, o da olmazsa ürünsüz istenir. Tedarikçi adı gelmeyen faturalar için /contacts/{id} okunur.
 */
const INCLUDES = ["supplier,category,details,details.product,active_e_document", "supplier,category,details,details.product", "category,details,details.product", "category,details"];
/** Tek fatura okumasında (yeniden denetim) belgelenmiş include'lar */
const SHOW_INCLUDE = "category,details,details.product";

type SyncOk = { ok: true; summary: string; runId: number; fetched: number; created: number; updated: number; removed: number; partial: boolean };
/** `busy`: başka bir eşitleme sürdüğü için başlamadı (hata sayılmaz) */
type SyncErr = { ok: false; error: string; runId: number | null; busy?: true };

interface Resume {
  /** Sonraki çalışmanın okuyacağı ilk sayfa (yazılmış son sayfanın bir sonrası) */
  page: number;
  windowStart: string;
  include: string;
  /** Bu tam turda görülen en yeni fatura tarihi (tur bitince imleç olur) */
  maxDate: string;
}

async function getState<T>(key: string): Promise<T | null> {
  const [row] = await getDb().select().from(s.integrationState).where(eq(s.integrationState.key, key)).limit(1);
  return (row?.value as T | undefined) ?? null;
}

async function setState(key: string, value: unknown) {
  await getDb()
    .insert(s.integrationState)
    .values({ key, value })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
}

/** Hesabın durum anahtarı (varsayılan hesapta eski ad; src/lib/parasut/accounts.ts) */
const ak = (account: string, base: string) => parasutKey(base, account);

/** Panelde silinen bir Paraşüt faturasını yok sayılacaklar listesine ekler (anahtar hesabıyla öneklenir) */
export async function ignoreParasutBill(account: string, externalId: string) {
  const key = qualifyBillKey(account, externalId);
  const list = (await getState<string[]>(IGNORE_KEY)) ?? [];
  if (!list.includes(key)) await setState(IGNORE_KEY, [...list, key].slice(-2000));
}

/** Yeni tedarikçi adını paneldeki kısa adla eşler ("SÜTAŞ SÜT ÜRÜNLERİ A.Ş." → "Sütaş"); gelir-gider satırları dağılmasın */
function supplierAliases(names: string[]) {
  const byKey = new Map<string, string>();
  for (const n of names) {
    const k = supplierKey(n);
    if (k.length >= 3 && !byKey.has(k)) byKey.set(k, n);
  }
  return (name: string) => {
    if (name === PLACEHOLDER_SUPPLIER) return name;
    const k = supplierKey(name);
    if (byKey.has(k)) return byKey.get(k)!;
    let best: string | null = null;
    let bestLen = 0;
    for (const [ek, display] of byKey) {
      if (ek.length >= 4 && k.startsWith(`${ek} `) && ek.length > bestLen) {
        best = display;
        bestLen = ek.length;
      }
    }
    return best ?? name;
  };
}

/** Kişi kartlarının önbelleği: ad, vergi no ve tür (`account_type`; eski kayıtlarda yok) */
type ContactCache = Record<string, { name: string; taxNo: string | null; type?: string | null }>;

/** Gider faturası Paraşüt'te: silinmiş ya da iptal ("gone"), duruyor ("present"), okunamadı ("unknown") */
type BillState = "gone" | "present" | "unknown";

type Existing = ExistingInvoice & {
  /** KDV hariç, iskonto öncesi ve iskonto (kapalı ayda Paraşüt'teki değişikliği görmek için: amountChanges) */
  amount: number;
  discount: number;
  vat: number | null;
  eInvoiceId: string | null;
  unpaid: boolean;
  syncedAt: Date | null;
  dueDate: string | null;
  origin: InvoiceSource;
  source: InvoiceSource;
  note: string | null;
  parasutUnpaid: boolean | null;
  outstanding: number | null;
  paidAt: string | null;
  paymentRequestedAt: string | null;
  supplierTaxNumber: string | null;
  /** Dönem kapanışı (src/lib/closed-period.ts): kaydın açıldığı an ve yöneticinin kararı; hesap günü bunlarla bulunur */
  createdAt: Date;
  periodDate: string | null;
};

interface Ctx {
  /** Eşitlenen Paraşüt hesabı (sahibi şube): durum anahtarları ve faturaların hesabı */
  account: string;
  /** Kalem kimliklerinin ve ürün anahtarlarının hesap öneki (varsayılan hesapta boş; accountNs) */
  ns: string;
  /** Bu hesaptan yeni açılan faturanın şubesi (ayrı hesap → o şube; ortak hesap → null: tedarikçinin varsayılanı) */
  invoiceBranch: string | null;
  /** Tedarikçi kartının varsayılan şubesi (Tedarikçiler; yoksa null: şubesi seçilmemiş gelir) */
  supplierBranch: (supplier: string, taxNumber?: string | null) => InvoiceBranchValue;
  /** Hesabın gördüğü faturalar: kendi hesabındakiler ve Paraşüt'e bağlanmamış elle girilmiş ve içe aktarılmış kayıtlar (invoiceAccountWhere) */
  existing: Existing[];
  rules: Awaited<ReturnType<typeof loadRules>>;
  history: Map<string, string>;
  alias: (name: string) => string;
  ignored: Set<string>;
  /**
   * Kalemleri e-fatura belgesinden (UBL) okunmuş kayıtlar: fatura sonradan Paraşüt'te içeri alınınca kalemleri gider
   * faturasınınkiyle değiştirilmez
   */
  ublLines: Set<number>;
  /** Bu çalışmada yazılmış Paraşüt kimlikleri (sayfalar kayarsa aynı fatura iki kez gelebilir) */
  applied: Set<string>;
  touchedMonths: Set<string>;
  counts: { created: number; updated: number; removed: number };
  /** Paraşüt'ün son gönderdiği vadeler (DUE_KEY); `dueDirty` değiştiyse çalışma sonunda yazılır */
  dueSeen: Record<string, string | null>;
  dueDirty: boolean;
  /** Peşin çalışılan tedarikçinin kartı (yeni faturası ödendi gelir); ötekilerin yeni faturası ödenmedi gelir */
  paidOnDelivery: PaidOnDelivery;
  /** Ödeme takibinin başlangıcı: bundan eski yeni fatura (geçmişi yeniden alırken) Paraşüt'teki durumuyla gelir */
  paymentsSince: string;
  /** Bu çalışmada vergi nosu yazılan fatura (yeni ve var olan; özet satırında, "güncellendi"ye sayılmaz) */
  taxFilled: number;
  /** Bu çalışmanın listesinde görünen gider faturaları (yeniden içeri alınan e-fatura: eski fatura hâlâ duruyor mu) */
  listed: Set<string>;
  /** Gider faturası Paraşüt'te silinmiş ya da iptal mi (tek okuma; okunamazsa "unknown") */
  billState: (externalId: string) => Promise<BillState>;
  /** Bu çalışmada görülen, panele girmeyen iadeler (kimliğe göre) */
  returns: { sales: Map<string, Omit<ReturnEntry, "seenAt">>; supplier: Map<string, Omit<ReturnEntry, "seenAt">> };
  /** Bu çalışmada reddedildiği ya da içeri alınmadan arşivlendiği görülen iade e-faturaları ("ei:<kimlik>"; mergeReturns `drop`) */
  returnsDrop: Set<string>;
  /**
   * Cari (docs/TEDARIKCILER.md "Hesap hareketleri"): faturanın kartı takipliyse (ödeme kaydı var) kart ve takibin
   * başladığı gün; yeni faturası takip gününden önceki tarihliyse Paraşüt'te ödenen kısmı, değilse 0 taban alır
   * (arrivalLedgerBase). Liste çalışmanın başında bir kez okunur
   */
  trackedCard: (supplier: string, taxNumber?: string | null) => TrackedCard | null;
  /**
   * Faturanın Tedarikçiler kartı (ad, diğer adlar, vergi no): GİB portalı numarasında "aynı tedarikçi" (findExisting),
   * elle girilmiş "Ahmet Usta" ile Paraşüt'teki "AHMET YILMAZ" aynı karttaysa aynı ustadır
   */
  cardOf: CardOf;
  /** Tutarı değişen faturalar: çalışmanın sonunda dağıtımları yeniden dengelenir (resettleAfterSync) */
  payableChanged: { id: number; from: number; to: number }[];
  /**
   * Peşin ve takipli kartın takip günü ve sonrasının yeni faturaları: çalışmanın sonunda hesaptaki para sayılır
   * (applyCreditOnArrival; takesCreditOnArrival)
   */
  pesinTracked: { id: number; cardId: number }[];
  /** Kapalı aylar (docs/DONEM-KAPANISI.md): kapalı ayda sayılan kayıt eşitlemeyle silinmez (closedMonthOf) */
  closed: ClosedPeriods;
  /**
   * Bu çalışmanın fatura listesi ürün bilgisi olmadan geldi (INCLUDES'un son seçeneği): kalemlerin ürün anahtarı ada
   * dayanır, birimi yok. Kapalı ayda kalemler karşılaştırılmaz, yazılmaz (yoksa her kapalı ay faturası hayalî bir kalem
   * değişikliğiyle bekletilirdi)
   */
  noProducts: boolean;
}

/**
 * Panele girmeyen iadeyi bu çalışmanın listesine ekler (çalışma sonunda saklanır: saveReturns). Aynı satış iadesi iki
 * yoldan görülürse gider faturası yolunun göndereni kalır (preferBillSender)
 */
function noteReturn(ctx: Ctx, kind: keyof ReturnLog, e: Omit<ReturnEntry, "seenAt">) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(e.date)) ctx.returns[kind].set(e.id, kind === "sales" ? preferBillSender(ctx.returns.sales.get(e.id), e) : e);
}

/**
 * Satış iadesinin kaydı (EA-9.4): göndereni satış carisi mi, tedarikçi mi (Tedarikçiler'de kartı ya da panelde faturası
 * var; salesReturnSender). Muhasebe kaydı ikisinde de aynı (gider değil); tedarikçiden geleni Paraşüt sayfası elle
 * incelensin diye ayrı gösterir. `self`: iadenin kendi gider faturası ve e-faturası (panelde durabilir, sayılmaz)
 */
function salesReturnOf(
  ctx: Ctx,
  base: Pick<ReturnEntry, "id" | "date" | "amount" | "invoiceNo" | "senderBy" | "eInvoiceId">,
  from: { supplier: string; taxNumber: string | null; siteProducts?: boolean; contactType?: string | null },
  self: { billId?: string | null; eInvoiceId?: string | null },
): Omit<ReturnEntry, "seenAt"> {
  const knownSupplier = ctx.cardOf(from.supplier, from.taxNumber) !== null || invoicedFrom(from, ctx.existing, self);
  const sender = salesReturnSender({ siteProducts: from.siteProducts, contactType: from.contactType, knownSupplier });
  return salesReturnEntry(base, sender, { supplier: from.supplier, taxNumber: from.taxNumber });
}

/**
 * Bu çalışmanın iadelerini saklanan listeye katar (eskiler RETURN_KEEP_DAYS günde düşer); yeni görülenlerin sayısını
 * döner (eşitleme özeti yalnız yenileri söyler, aynı iade her sabah yeniden yazılmasın)
 */
async function saveReturns(ctx: Ctx, today: string): Promise<Record<keyof ReturnLog, number> & { fromSupplier: number }> {
  let out = { sales: 0, supplier: 0, fromSupplier: 0 };
  if (!ctx.returns.sales.size && !ctx.returns.supplier.size && !ctx.returnsDrop.size) return out;
  await updateReturnLog(ctx.account, (stored) => {
    const { log, fresh, freshFromSupplier } = mergeReturns(
      stored,
      { sales: ctx.returns.sales.values(), supplier: ctx.returns.supplier.values() },
      { now: new Date().toISOString(), cutoff: addDays(today, -RETURN_KEEP_DAYS), drop: ctx.returnsDrop },
    );
    out = { ...fresh, fromSupplier: freshFromSupplier };
    return log;
  });
  return out;
}

/**
 * Hesabın iade listesini (integration_state › parasut.returns) kilitleyip değiştirir: eşitlemenin yazması ile
 * yöneticinin "Kapat"ı (dismissSupplierReturn) birbirini ezmesin. `change` null dönerse yazılmaz
 */
export async function updateReturnLog(account: string, change: (log: ReturnLog) => ReturnLog | null): Promise<ReturnLog | null> {
  const key = ak(account, RETURNS_KEY);
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, key)).for("update").limit(1);
    const value = change(parseReturnLog(row?.value));
    if (!value) return null;
    await tx
      .insert(s.integrationState)
      .values({ key, value })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
    return value;
  });
}

/**
 * Var olan faturanın tedarikçi vergi nosunu Paraşüt'ten gelenle yazar (nextTaxNumber: boşsa yazılır, e-fatura
 * geçer, kişi kartındaki numara e-faturalı kaydı ezmez)
 */
async function fillTaxNumber(ctx: Ctx, row: Existing, raw: string | null | undefined, from: "bill" | "einvoice") {
  const t = nextTaxNumber(row.supplierTaxNumber, raw, { from, hasEInvoice: Boolean(row.eInvoiceId) });
  if (!t) return;
  await getDb().update(s.invoices).set({ supplierTaxNumber: t }).where(eq(s.invoices.id, row.id));
  row.supplierTaxNumber = t;
  ctx.taxFilled++;
}

/** Ödenmemiş faturanın Paraşüt'teki vadesini kaydeder; ödenmiş ya da kaldırılmış faturanın kaydı silinir */
function rememberDue(ctx: Ctx, externalId: string, dueDate: string | null, unpaid: boolean) {
  if (unpaid) {
    if (ctx.dueSeen[externalId] === dueDate) return;
    ctx.dueSeen[externalId] = dueDate;
  } else {
    if (!Object.hasOwn(ctx.dueSeen, externalId)) return;
    delete ctx.dueSeen[externalId];
  }
  ctx.dueDirty = true;
}

const loadRules = () => getDb().select().from(s.parasutCategoryRules);

/** Gider faturasının kalemleri (e-fatura belgesinden okunan `ubl:` kalemleri değil) */
const billLinesOf = (invoiceId: number) => and(eq(s.parasutBillLines.invoiceId, invoiceId), notLike(s.parasutBillLines.externalId, "ubl:%"));

/**
 * Paraşüt'ten açılmış kaydı siler; önce cari bağları aynı işlemde çözülür (K11): bağlı faturasız alımlar eski hâline
 * döner, borçtan gelen ödemeler borca, öteki ödemeler hesaba geçer. Bağı yoksa yalnız silinir. Döner: silindi mi.
 */
async function deleteWithLinks(match: Existing): Promise<boolean> {
  const db = getDb();
  let links: Awaited<ReturnType<typeof releaseInvoiceLinks>>;
  try {
    links = await db.transaction(async (tx) => {
      const l = await releaseInvoiceLinks(tx, match.id);
      await tx.delete(s.invoices).where(eq(s.invoices.id, match.id));
      return l;
    });
  } catch (err) {
    // Bağlar çözülemezse (kilit zaman aşımı, bağlantı kopması) fatura silinmez: bağsız silinirse bağlı alımın gider
    // kaydı geri gelmez ve borcun ödemesi kaybolurdu. Eşitleme durmaz; sonraki çalışma yeniden dener
    console.error("[cari] Paraşüt'te silinen faturanın bağları çözülemedi", match.id, err);
    await logActivity(null, "Sistem · Paraşüt'te silinen fatura", `${match.supplier} · ${match.invoiceNo ?? match.date} · cari bağları çözülemedi; fatura silinmedi, sonraki eşitleme yeniden dener`);
    return false;
  }
  if (!links.allocations.length && !links.debtIds.length) return true;
  const money = links.allocations.reduce((a, x) => a + x.amount, 0);
  const detail = [
    `${match.supplier} · ${match.invoiceNo ?? match.date}`,
    money > 0.005 ? `${money.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺ ödeme hesaba geçti` : "",
    links.debtIds.length ? `${links.debtIds.length} faturasız alım yeniden açık` : "",
  ].filter(Boolean);
  await logActivity(null, "Sistem · Paraşüt'te silinen fatura", detail.join(" · "));
  return true;
}

/**
 * Kaydın hesaplarda sayıldığı ay kapalıysa o ay (YYYY-MM), değilse null. Kapanıştan sonra düşmüş, karar bekleyen kayıt
 * hiçbir hesapta değildir (null: eşitleme onu kaldırabilir); "Bu aya al" kararı verilmiş kayıt karar gününün ayındadır.
 * Elle düzeltme kilidiyle (assertPeriodOpen) aynı kural. Kapalı aylar her seferinde yeniden okunur: eşitleme sürerken
 * (en çok 45 sn) kapatılan ay da korunur (ay kapatma eşitleme kilidini almaz). Bu yol seyrek çalışır (yalnız Paraşüt'te
 * kalkan faturada), sorgu ucuzdur.
 */
async function closedMonthOf(match: Existing, ctx: Ctx): Promise<string | null> {
  ctx.closed = await loadClosedPeriods(getDb());
  if (!Object.keys(ctx.closed.months).length) return null;
  const month = accountDate(match, ctx.closed)?.slice(0, 7);
  return month && ctx.closed.months[month] ? month : null;
}

/**
 * Gider faturasının kalkma nedeninin sade cümlesi ("iptal" → "Paraşüt'te iptal edildi"). `bill`: kayıt e-faturayla
 * kalıyor, kalkan yalnız gider faturası ("Paraşüt'te gider faturası iptal edildi")
 */
function retiredWhat(reason: string, bill = false): string {
  const doc = bill ? "gider faturası " : "";
  if (reason === "iptal") return `Paraşüt'te ${doc}iptal edildi`;
  if (reason === "silinmiş") return `Paraşüt'te ${doc}silindi`;
  if (reason === SALES_RETURN) return "Paraşüt'te satış iadesi olduğu görüldü, gider sayılmaz";
  if (reason === "tekrarlayan şablon") return `Paraşüt'te ${doc}tekrarlayan fatura şablonuna döndü, gider sayılmaz`;
  if (reason === "tarihsiz") return `Paraşüt'te ${doc}tarihsiz kaldı, gider sayılmaz`;
  return `Paraşüt'te ${doc}gider sayılmıyor (${reason})`;
}

/** Gelen e-faturanın gider sayılmama nedeninin sade cümlesi ("reddedildi" → "Paraşüt'te e-fatura reddedildi") */
function eInvoiceRetiredWhat(reason: string): string {
  if (reason === SALES_RETURN) return retiredWhat(SALES_RETURN);
  if (reason === "reddedildi" || reason === "arşivlendi") return `Paraşüt'te e-fatura ${reason}`;
  if (reason === "giden fatura") return "Paraşüt'te e-fatura giden fatura çıktı, gider sayılmaz";
  if (reason === "tarih yok") return "Paraşüt'te e-faturanın tarihi yok, gider sayılmaz";
  const currency = /^döviz \((.+)\)$/.exec(reason)?.[1];
  if (currency) return `Paraşüt'te e-fatura dövizli (${currency}), gider sayılmaz`;
  return `Paraşüt'te e-fatura gider sayılmıyor (${reason})`;
}

/**
 * Kapalı ayda sayılan kayda eşitlemenin dokunmadığını söyleyen not. Kayda bir kez düşülür (`marker` notta varsa yalnız
 * eşitleme anı ilerler; yeniden denetim sırası öbür faturalara geçer), işlem geçmişine bir kez yazılır. `review`: kayıt
 * kontrol bekler
 */
async function noteInClosedMonth(match: Existing, marker: string, add: string, month: string, ctx: Ctx, review: boolean): Promise<void> {
  const syncedAt = new Date();
  if (match.note?.includes(marker)) {
    await getDb().update(s.invoices).set({ syncedAt }).where(eq(s.invoices.id, match.id));
    match.syncedAt = syncedAt;
    return;
  }
  const note = appendNote(match.note, add);
  await getDb()
    .update(s.invoices)
    .set({ note, syncedAt, ...(review ? { needsReview: true } : {}) })
    .where(eq(s.invoices.id, match.id));
  Object.assign(match, { note, syncedAt });
  ctx.counts.updated++;
  await logActivity(null, "Sistem · Kapalı aydaki fatura korundu", `${match.supplier} · ${match.invoiceNo ?? match.date} · ${marker}, kayda dokunulmadı`);
}

/**
 * Paraşüt'te kalkan (iptal edilen, silinen, satış iadesi çıkan) ve panelde silinecek olan fatura kapalı ayda sayılıyor:
 * eşitleme kaydı silmez, bağını çözmez, kalemlerine dokunmaz; ayın beyan edilmiş rakamı değişmez. Kayda bir kez not
 * düşülür, kontrol bekler ve işlem geçmişine yazılır. Ödenmemiş görünüyorsa ödenecekler listesinde kalır: not
 * ödenmemesini söyler. Ay yeniden açılınca kayıt elle silinebilir; Paraşüt bağı durduğu için eşitleme faturayı yeniden
 * görürse (son 75 gün ya da ödenmemiş eski fatura) kendisi de kaldırır.
 */
async function keepInClosedMonth(match: Existing, what: string, month: string, ctx: Ctx): Promise<void> {
  const marker = `${what}; ${monthTitle(month)} dönemi kapalı`;
  const pay = match.unpaid ? " Ödenecekler listesinde görünse de ödemeyin." : "";
  const add = `${marker} olduğu için panelde silinmedi, ayın rakamı değişmedi.${pay} Kaldırmak için Ayarlar › Dönem kapanışı'ndan ayı açıp kaydı silin`;
  await noteInClosedMonth(match, marker, add, month, ctx, true);
}

/** Kapalı ayda bekleyen Paraşüt değişikliğinin notundaki sabit söz (changeWaitsNote); kayıt hâlâ bekliyor mu buna bakılır */
const CHANGE_WAITS = "Paraşüt'teki değişiklik bekliyor";
/**
 * Bekleyen değişikliğin notunun sonu (ne yapılacağı). Değişiklik sonuçlanınca nottan çıkarılır (settleNote); yeni bir
 * bekleyen değişiklik geldiğinde öncekinin yerini bulmak için de buna bakılır (putChange)
 */
const CHANGE_TAIL =
  ", kayıt ve ayın rakamı değişmedi; yazılması için ayı Ayarlar › Dönem kapanışı'ndan açın, sonraki eşitleme yazar (eski faturada Paraşüt › Tarihten eşitle)";
/** Bekleyen değişiklik ay açılınca yazıldığında nota eklenen söz */
const CHANGE_APPLIED = "Paraşüt'te bekleyen değişiklik yazıldı";
/** Bekleyen değişiklik yazılmadan ortadan kalktığında (Paraşüt'te geri alındı) nota eklenen söz */
const CHANGE_SETTLED = "kayıt Paraşüt'teki ile aynı, bekleyen değişiklik kalmadı";
/** Bekleyen değişikliğin nereden geldiği (notun başı): gider faturası yolu (applyDraft) ve e-fatura yolu (applyEInvoice) */
const CHANGE_LEADS = {
  changed: "Paraşüt'te değişti",
  relinked: "Paraşüt'te yeniden içeri alınan faturası kayıttan farklı",
  linked: "Paraşüt'teki faturasına bağlandı, kayıttan farklı",
  eInvoice: "Paraşüt'teki e-faturasına bağlanacak, kayıttan farklı",
  eInvoiceChanged: "Paraşüt'te e-faturası değişti",
  vatFill: "Tevkifatlı e-faturasındaki KDV kayda yazılacak",
} as const;

/** Notta sonuçlanmamış (son "yazıldı" ya da "kalmadı"dan sonra gelen) bekleyen Paraşüt değişikliği var mı */
const changeWaits = (note: string | null): boolean =>
  Boolean(note) && note!.lastIndexOf(CHANGE_WAITS) > Math.max(note!.lastIndexOf(CHANGE_APPLIED), note!.lastIndexOf(CHANGE_SETTLED));

/**
 * Notun en son bekleyen değişikliği tam bu mu (`core`: değişenler, değerleriyle). Öyleyse aynı değişiklik yeniden yazılmaz;
 * arada yazılmış, geri alınmış ya da Paraşüt'te başka bir değere geçmişse yeni değişiklik sayılır, yeniden not düşülür
 */
function sameChangeWaits(note: string | null, core: string): boolean {
  if (!note || !changeWaits(note)) return false;
  const at = note.lastIndexOf(core);
  return at >= 0 && at + core.length === note.lastIndexOf(CHANGE_WAITS) + CHANGE_WAITS.length;
}

/** Nota ekler (appendNote'tan farkı: aynı söz notta daha önce geçse de ekler; bekleyen değişiklik yeniden gelebilir) */
const joinNote = (note: string | null, add: string) => (note ? `${note} · ${add}` : add);

/**
 * Notun son bekleyen değişikliğinin yeri. `tailAt`–`end`: "ne yapılacağı" kısmı (CHANGE_TAIL). `start`–`leadEnd`:
 * değişikliğin nereden geldiği (CHANGE_LEADS); `periodAt`: kapalı dönem sözünün başı (değişenlerden sonra, "); " ile
 * ayrılır; bulunamazsa −1). Baş yalnız son sonuçlanmış değişikliğin ("yazıldı" / "kalmadı") ve önceki bekleyen sözün
 * sonrasında aranır: sahip bekleyenin başını nottan silmişse eski bir sözün başı alınmaz (aradaki metin sahibinindir),
 * `start` null olur. Bekleyen yoksa ya da sonu elle değiştirilmişse null
 */
function pendingSpan(note: string | null): { start: number | null; leadEnd: number; periodAt: number; tailAt: number; end: number } | null {
  if (!note || !changeWaits(note)) return null;
  const waitsAt = note.lastIndexOf(CHANGE_WAITS);
  const tailAt = waitsAt + CHANGE_WAITS.length;
  if (!note.startsWith(CHANGE_TAIL, tailAt)) return null;
  const end = tailAt + CHANGE_TAIL.length;
  const endOf = (word: string, at: number) => (at < 0 ? 0 : at + word.length);
  const previous = waitsAt > 0 ? note.lastIndexOf(CHANGE_WAITS, waitsAt - 1) : -1;
  const floor = Math.max(endOf(CHANGE_APPLIED, note.lastIndexOf(CHANGE_APPLIED)), endOf(CHANGE_SETTLED, note.lastIndexOf(CHANGE_SETTLED)), endOf(CHANGE_WAITS, previous));
  let start: number | null = null;
  let leadEnd = -1;
  for (const lead of Object.values(CHANGE_LEADS)) {
    const at = note.lastIndexOf(lead, waitsAt);
    if (at >= floor && (start === null || at > start)) [start, leadEnd] = [at, at + lead.length];
  }
  const sep = note.lastIndexOf("); ", waitsAt);
  const periodAt = start !== null && note.startsWith(" (", leadEnd) && sep > leadEnd ? sep + 3 : -1;
  return { start, leadEnd, periodAt, tailAt, end };
}

/** Notun son, sonuçlanmamış bekleyen değişikliğinin nereden geldiği (CHANGE_LEADS); yoksa ya da başı elle silinmişse null */
function pendingLead(note: string | null): string | null {
  const span = pendingSpan(note);
  return note && span && span.start !== null ? note.slice(span.start, span.leadEnd) : null;
}

/**
 * Yeni bekleyen değişikliği nota yazar: önceki bekleyen değişiklik (sonuçlanmamışsa) yerinden çıkar, not büyümez (fatura
 * penceresinin not sınırı 1000 karakter); önceki değerler işlem geçmişinde durur. Öncekinin başı elle silinmişse yalnız
 * "ne yapılacağı" kısmı çıkar, sahibin yazdığına dokunulmaz
 */
function putChange(note: string | null, add: string): string {
  const span = pendingSpan(note);
  if (!note || !span) return joinNote(note, add);
  const before = note.slice(0, span.start ?? span.tailAt).replace(/ · $/, "");
  const after = note.slice(span.end).replace(/^ · /, "");
  return joinNote([before, after].filter(Boolean).join(" · ") || null, add);
}

/** `text`'te " · " ile ayrılmış tam bir parça olarak geçen `part`'ın sonuncusunu (ayıracıyla) çıkarır */
function dropPart(text: string, part: string): string {
  for (let at = text.lastIndexOf(part); at >= 0; at = at > 0 ? text.lastIndexOf(part, at - 1) : -1) {
    const end = at + part.length;
    if ((at === 0 || text.startsWith(" · ", at - 3)) && (end === text.length || text.startsWith(" · ", end))) {
      return at === 0 ? text.slice(end).replace(/^ · /, "") : text.slice(0, at - 3) + text.slice(end);
    }
  }
  return text;
}

/**
 * Bekleyen değişikliği sonuçlandırır: notun sonuna `word` ("yazıldı" / "kalmadı") eklenir. Bekleyen söz kısalır: değişenler
 * (değerleri işlem geçmişinde) ve "ne yapılacağı" çıkar; nereden geldiği ve kapalı dönem kalır. Aynı kısa söz aynı
 * sonuçla notta zaten varsa eskisi çıkar: ay her açılıp kapandığında not büyümez (fatura penceresinin not sınırı 1000
 * karakter). Bekleyenin başı elle silinmişse (ya da değişenlerin sonu bulunamazsa) yalnız "ne yapılacağı" çıkar
 */
function settleNote(note: string | null, word: string): string {
  const span = pendingSpan(note);
  if (!note || !span) return joinNote(note, word);
  const rest = note.slice(span.end);
  if (span.start === null || span.periodAt < 0) return joinNote(note.slice(0, span.tailAt) + rest, word);
  const short = `${note.slice(span.start, span.leadEnd)}; ${note.slice(span.periodAt, span.tailAt)}`;
  const before = rest ? note.slice(0, span.start) : dropPart(note.slice(0, span.start).replace(/ · $/, ""), joinNote(short, word));
  return joinNote(rest ? before + short + rest : joinNote(before || null, short), word);
}

type LineFigures = Pick<LineDraft, "productKey" | "productName" | "unit" | "quantity" | "unitPrice" | "discount" | "vatRate" | "netTotal">;

/** Kalemin hesaba giren yanı (ürün, birim, miktar, fiyat, iskonto, KDV oranı, tutar) */
const lineKey = (l: LineFigures) => [l.productKey, l.unit ?? "", ...[l.quantity, l.unitPrice, l.discount, l.vatRate, l.netTotal].map((n) => Number(n.toFixed(6)))].join("|");
/** Kalemin yazısı; notta (`short`) ürün adı kısaltılır */
const lineText = (l: LineFigures, short = false) =>
  `${short && l.productName.length > 40 ? `${l.productName.slice(0, 39)}…` : l.productName} ${num(l.quantity, 3)}${l.unit ? ` ${l.unit}` : ""} × ${tl2(l.unitPrice)}${l.discount ? ` −${num(l.discount, 2)} iskonto` : ""} %${num(l.vatRate, 2)} KDV`;

/**
 * Kalemlerin farkı: `removed` çıkan, `added` giren kalem sayısı; `text(n, short)` ilk n çıkan ve ilk n giren kalemin
 * yazısı, değerleriyle ("kalemler: çıkan …, giren …"; kalanı "ve N kalem daha"; `short`: ürün adı kısaltılır)
 */
type LineChange = { removed: number; added: number; text: (n: number, short: boolean) => string };

/**
 * Kalemlerin farkı (sırası önemsiz); aynıysa null. Notta ilk çıkan ve ilk giren kalem yazılır (`text(1, true)`), işlem
 * geçmişinde sığdığı kadarı (heldLog). Yazısı aynı kalan (yalnız ürün kartı ya da kalem tutarı değişmiş) kalemde neyin
 * değiştiği ayrıca yazılır
 */
function lineChange(stored: readonly LineFigures[], next: readonly LineFigures[]): LineChange | null {
  const pool = new Map<string, LineFigures[]>();
  for (const l of stored) pool.set(lineKey(l), [...(pool.get(lineKey(l)) ?? []), l]);
  const added: LineFigures[] = [];
  for (const l of next) {
    const same = pool.get(lineKey(l));
    if (same?.length) same.pop();
    else added.push(l);
  }
  const removed = [...pool.values()].flat();
  if (!added.length && !removed.length) return null;
  const twin = (l: LineFigures, others: LineFigures[]) => others.find((o) => lineText(o) === lineText(l));
  const text = (l: LineFigures, others: LineFigures[], short: boolean) => {
    const o = twin(l, others);
    if (!o) return lineText(l, short);
    return `${lineText(l, short)} (${l.productKey !== o.productKey ? "başka ürün kartı" : `kalem tutarı ${tl2(l.netTotal)}`})`;
  };
  const list = (ls: LineFigures[], others: LineFigures[], n: number, short: boolean) =>
    `${ls.slice(0, n).map((l) => text(l, others, short)).join("; ")}${ls.length > n ? ` ve ${ls.length - n} kalem daha` : ""}`;
  const build = (n: number, short: boolean) =>
    `kalemler: ${[removed.length ? `çıkan ${list(removed, added, n, short)}` : "", added.length ? `giren ${list(added, removed, n, short)}` : ""].filter(Boolean).join(", ")}`;
  return { removed: removed.length, added: added.length, text: build };
}

type Figures = { date: string; amount: number; discount: number; vat: number | null; payable: number };

/**
 * Tarih ve tutarların ayın rakamına giren farkları, değerleriyle: tarih, tutar (ödenecek), KDV, iskonto (KDV hariç tutar
 * yalnız ödenecek ve KDV aynıyken ayrıca söylenir). KDV iki yanda da faturanın KDV'si olarak okunur (purchaseVat: `vat`
 * yoksa ödenecek − net; elle girilmiş ve içe aktarılmış kayıtta `vat` 0'dır), ham sütun karşılaştırılmaz
 */
function amountChanges(was: Figures, next: Figures): string[] {
  const vatWas = purchaseVat(was);
  const vatNext = purchaseVat(next);
  return [
    was.date !== next.date ? `tarih ${dateTR(was.date)} → ${dateTR(next.date)}` : "",
    !ayniTutar(was.payable, next.payable) ? `tutar ${tl2(was.payable)} → ${tl2(next.payable)}` : "",
    !ayniTutar(vatWas, vatNext) ? `KDV ${tl2(vatWas)} → ${tl2(vatNext)}` : "",
    ayniTutar(was.payable, next.payable) && ayniTutar(vatWas, vatNext) && !ayniTutar(was.amount, next.amount) ? `KDV hariç ${tl2(was.amount)} → ${tl2(next.amount)}` : "",
    !ayniTutar(was.discount, next.discount) ? `iskonto ${tl2(was.discount)} → ${tl2(next.discount)}` : "",
  ].filter(Boolean);
}

/** Ayın rakamına giren farklar: `amounts` tarih ve tutarlar (amountChanges), `lines` kalemler (aynıysa ya da bakılmadıysa null) */
type FigureChange = { amounts: string[]; lines: LineChange | null };

/** Ayın rakamına giren bir fark var mı */
const figuresDiffer = (f: FigureChange) => f.amounts.length > 0 || f.lines !== null;

/**
 * Kayıtla Paraşüt'teki faturanın ayın rakamına giren farkları (amountChanges ve kalemler). `lines` false ise kalemler
 * karşılaştırılmaz: kalemleri e-fatura belgesinden okunmuş kayıtta kalemler eşitlemeyle zaten değişmez; ürün bilgisi
 * gelmeyen çalışmada (Ctx.noProducts) kalemlerin ürün anahtarı ve birimi eksiktir
 */
async function figureChanges(tx: Tx, match: Existing, d: BillDraft, lines: boolean): Promise<FigureChange> {
  const amounts = amountChanges(match, d);
  if (lines) {
    const stored = await tx
      .select({
        productKey: s.parasutBillLines.productKey,
        productName: s.parasutBillLines.productName,
        unit: s.parasutBillLines.unit,
        quantity: s.parasutBillLines.quantity,
        unitPrice: s.parasutBillLines.unitPrice,
        discount: s.parasutBillLines.discount,
        vatRate: s.parasutBillLines.vatRate,
        netTotal: s.parasutBillLines.netTotal,
      })
      .from(s.parasutBillLines)
      .where(eq(s.parasutBillLines.invoiceId, match.id))
      .orderBy(s.parasutBillLines.id);
    return { amounts, lines: lineChange(stored, d.lines) };
  }
  return { amounts, lines: null };
}

/**
 * Kaydın bugün sayıldığı ay ve `nextDate` ile sayılacağı aydan kapalı olanlar (accountDate: kapanıştan sonra düşmüş, karar
 * bekleyen kayıt hiçbir ayda sayılmaz, kilitli değildir)
 */
function closedMonthsTouched(match: Existing, nextDate: string, closed: ClosedPeriods): string[] {
  if (!Object.keys(closed.months).length) return [];
  const now = accountDate(match, closed)?.slice(0, 7);
  const next = accountDate({ date: nextDate, createdAt: match.createdAt, periodDate: match.periodDate }, closed)?.slice(0, 7);
  return [...new Set([now, next])].filter((m): m is string => Boolean(m && closed.months[m])).sort();
}

type ClosedChange = FigureChange & { months: string[] };

/**
 * Bekleyen değişikliğin işlem geçmişi satırı (`record`: tedarikçi ve fatura numarası). Satır ACTIVITY_DETAIL_MAX
 * karakterde kesildiği için önce nereden geldiği, tarih ve tutarlar ve kapalı dönem yazılır, kalemler sonra ve sığdığı
 * kadar (ilk n çıkan ve giren, kalanı "ve N kalem daha"; ürün adı tam sığmazsa kısaltılır, hiç sığmazsa yalnız sayıları)
 */
function heldLog(record: string, lead: string, change: ClosedChange, period: string): string {
  const head = `${record} · ${lead}${change.amounts.length ? ` (${change.amounts.join(", ")})` : ""}; ${period}, kayıt ve ayın rakamı değişmedi`;
  const lines = change.lines;
  if (!lines) return head;
  // Bir kalemin yazısı en az 20 karakter: satıra her listeden 20'den fazla kalem sığmaz
  const most = Math.min(Math.max(lines.removed, lines.added), 20);
  for (const short of [false, true]) {
    for (let n = most; n >= 1; n--) {
      const text = `${head}; ${lines.text(n, short)}`;
      if (text.length <= ACTIVITY_DETAIL_MAX) return text;
    }
  }
  return `${head}; kalemler: ${[lines.removed ? `${lines.removed} kalem çıktı` : "", lines.added ? `${lines.added} kalem girdi` : ""].filter(Boolean).join(", ")}`;
}

/**
 * Kapalı ayda bekleyen değişikliğin notu. `core`: değişenler (değerleriyle) ve kapalı dönem; aynı değişiklik her eşitlemede
 * yeniden yazılmasın diye buna bakılır (sameChangeWaits). `lead`: değişikliğin nereden geldiği (CHANGE_LEADS). `add` nota
 * yazılır (putChange; kalemlerden ilk çıkan ve ilk giren), `log(record)` işlem geçmişine (heldLog)
 */
function changeWaitsNote(lead: string, change: ClosedChange): { core: string; add: string; log: (record: string) => string } {
  const titles = change.months.map(monthTitle);
  const period = `${titles.length > 1 ? `${titles.join(" ve ")} dönemleri` : `${titles[0]} dönemi`} kapalı olduğu için ${CHANGE_WAITS}`;
  const parts = [...change.amounts, ...(change.lines ? [change.lines.text(1, true)] : [])];
  const core = `(${parts.join(", ")}); ${period}`;
  return { core, add: `${lead} ${core}${CHANGE_TAIL}`, log: (record) => heldLog(record, lead, change, period) };
}

/**
 * Kaydın ayın rakamına giren alanları ve notu, satır kilidiyle yeniden okunur: eşitlemenin başında okunan kopya eskimiş
 * olabilir (eşitleme sürerken yönetici "Kapalı aya işle" demiş, not değişmiş olabilir). Kapanış kararı (decideHeldRecord)
 * önce dönem kilidini, sonra satırı alır; eşitleme de aynı sırayla (closedPeriodsLocked, sonra bu). Kayıt silinmişse false
 */
async function refreshForUpdate(tx: Tx, match: Existing): Promise<boolean> {
  const [row] = await tx
    .select({
      date: s.invoices.date,
      createdAt: s.invoices.createdAt,
      periodDate: s.invoices.periodDate,
      amount: s.invoices.amount,
      discount: s.invoices.discount,
      vat: s.invoices.vat,
      payable: s.invoices.payable,
      outstanding: s.invoices.outstanding,
      note: s.invoices.note,
    })
    .from(s.invoices)
    .where(eq(s.invoices.id, match.id))
    .for("update");
  if (!row) return false;
  Object.assign(match, row);
  return true;
}

/** Eşitleme sürerken silinmiş kaydı bu çalışmanın listesinden çıkarır (refreshForUpdate false döndü) */
function forget(ctx: Ctx, match: Existing) {
  const at = ctx.existing.indexOf(match);
  if (at >= 0) ctx.existing.splice(at, 1);
}

/**
 * Paraşüt'te kaldırılmış (iptal, silinmiş) ya da gider sayılmayan (satış iadesi) bir faturanın panel karşılığı.
 *
 * `billOnly`: yalnız gider faturası kalktı (silindi, iptal edildi). Kayıt gelen bir e-faturaya da bağlıysa silinmez:
 * e-fatura duruyor, borç da duruyor. Yalnız gider faturasının bağı çözülür (kategori, ödeme durumu, vade ve not
 * kalır), gider faturasının kalemleri silinir; e-faturanın belgeden okunmuş kalemleri kalır, yoksa sıradaki okumada
 * belgeden okunur. Bundan sonrasını e-fatura eşitlemesi yürütür: e-fatura reddedilir ya da arşivlenirse yalnız ondan
 * açılan kayıt kalkar, yeniden içeri alınırsa kayıt yeni gider faturasına bağlanır. Silinseydi e-fatura aynı çalışmada
 * "ödenmedi" yeni kayıt olarak geri gelir, işaretlenen ödeme kaybolurdu.
 */
async function retire(match: Existing, reason: string, ctx: Ctx, billOnly = false) {
  const db = getDb();
  const keepsEInvoice = billOnly && Boolean(match.eInvoiceId);
  const closedMonth = await closedMonthOf(match, ctx);
  if (closedMonth) {
    // Kapalı ayda kayda hiç dokunulmaz (bağ, kalemler, ödeme durumu). Ay açıkken de silinmeyecek kayıtlarda not silme
    // öğütlemez: e-faturası duran kayıt geçerli bir borçtur; elle girilmiş ya da içe aktarılmış kayıt yöneticinindir
    const title = monthTitle(closedMonth);
    if (keepsEInvoice) {
      const marker = `${retiredWhat(reason, true)}; e-fatura duruyor, kayıt kalıyor`;
      return noteInClosedMonth(match, marker, `${marker}. ${title} dönemi kapalı olduğu için Paraşüt bağına ve kalemlere dokunulmadı`, closedMonth, ctx, false);
    }
    if (match.origin !== "parasut") {
      const marker = `${retiredWhat(reason)} — kontrol edin`;
      return noteInClosedMonth(match, marker, `${marker} (${title} dönemi kapalı olduğu için Paraşüt bağına ve kalemlere dokunulmadı)`, closedMonth, ctx, true);
    }
    return keepInClosedMonth(match, retiredWhat(reason), closedMonth, ctx);
  }
  ctx.touchedMonths.add(match.date.slice(0, 7));
  if (match.externalId) rememberDue(ctx, match.externalId, null, false);
  if (keepsEInvoice) {
    const syncedAt = new Date();
    await db.delete(s.parasutBillLines).where(billLinesOf(match.id));
    const keepsLines = ctx.ublLines.has(match.id);
    await db
      .update(s.invoices)
      .set({ externalId: null, parasutUnpaid: null, outstanding: null, syncedAt, ...(keepsLines ? {} : { ublReadAt: null }) })
      .where(eq(s.invoices.id, match.id));
    Object.assign(match, { externalId: null, parasutUnpaid: null, outstanding: null, syncedAt });
    ctx.counts.updated++;
    return;
  }
  if (match.origin === "parasut") {
    if (!(await deleteWithLinks(match))) return;
    const i = ctx.existing.indexOf(match);
    if (i >= 0) ctx.existing.splice(i, 1);
    ctx.counts.removed++;
  } else {
    // Elle girilmiş ya da içe aktarılmış kayıt silinmez: bağı çözülür ve not düşülür. E-faturaya da bağlıysa belgeden okunan
    // kalemleri kalır; okunmamışsa sıradaki okumada belgeden okunur
    const note = `${match.note ? `${match.note} · ` : ""}Paraşüt'te ${reason} — kontrol edin`;
    const syncedAt = new Date();
    const rereadLines = Boolean(match.eInvoiceId) && !ctx.ublLines.has(match.id);
    await db
      .update(s.invoices)
      .set({ externalId: null, source: match.origin, syncedAt, parasutUnpaid: null, note, ...(rereadLines ? { ublReadAt: null } : {}) })
      .where(eq(s.invoices.id, match.id));
    await db.delete(s.parasutBillLines).where(billLinesOf(match.id));
    Object.assign(match, { externalId: null, source: match.origin, parasutUnpaid: null, note, syncedAt });
    ctx.counts.updated++;
  }
}

/**
 * Tek bir Paraşüt faturasını panele yazar (yeni / güncelle / kaldır). "deferred": bu çalışmada yazılamadı (yeniden
 * içeri alınan e-faturanın eski gider faturası Paraşüt'e sorulamadı), sonraki çalışma yeniden dener
 */
async function applyDraft(d: BillDraft, ctx: Ctx): Promise<"deferred" | undefined> {
  const db = getDb();
  if (ctx.ignored.has(d.externalId) || ctx.applied.has(d.externalId)) return;
  ctx.applied.add(d.externalId);
  // Aynı fatura e-fatura eşitlemesiyle (içeri alınmadan) zaten açılmış olabilir: e-belge kimliği önce bakılır
  const eInvoiceId = d.eDocument?.type === "e_invoices" ? d.eDocument.id : null;
  const byExt = ctx.existing.find((e) => e.externalId === d.externalId) ?? null;
  const holder = !byExt && eInvoiceId ? (ctx.existing.find((e) => e.eInvoiceId === eInvoiceId) ?? null) : null;
  let byEDoc = holder && !holder.externalId ? holder : null;
  // E-faturanın kaydı başka bir gider faturasına bağlı: e-fatura Paraşüt'te o fatura silinip yeniden içeri alındıysa
  // kayıt yenisine geçer (ödeme durumu, kategori, not korunur; tek kayıt). Eski fatura hâlâ duruyorsa aynı e-fatura
  // iki gider faturasında: yenisi açılır ama kontrol bekler, çift sayım görünür olsun
  let relinkFrom: string | null = null;
  let twin: Existing | null = null;
  if (holder?.externalId) {
    const state = ctx.listed.has(holder.externalId) ? "present" : await ctx.billState(holder.externalId);
    if (state === "unknown") {
      // Eski fatura okunamadı (ağ, zaman aşımı, Paraşüt hatası): yeni fatura bu çalışmada yazılmaz, sonraki çalışma
      // yeniden sorar. "Duruyor" sayılsaydı aynı e-fatura ödenmedi ikinci bir kayıt olarak açılır, eski fatura sonra
      // silinmiş görülse de iki kayıt hiç birleşmezdi (ödeme iki kez yapılabilirdi)
      ctx.applied.delete(d.externalId);
      console.warn("Paraşüt: yeniden içeri alınan e-faturanın eski faturası okunamadı, sonraki eşitlemeye kaldı", { bill: d.externalId, previous: holder.externalId });
      return "deferred";
    }
    if (state === "gone") {
      byEDoc = holder;
      relinkFrom = holder.externalId;
    } else twin = holder;
  }
  // Tedarikçinin vergi nosu: gelen e-faturadaki (imzalı belge) önce, yoksa Paraşüt'teki kişi kartındaki
  const taxRaw = d.eDocumentTaxNo ?? d.supplierTaxNo;
  const match = (byExt ?? byEDoc ?? findExisting({ ...d, taxNumber: taxRaw }, ctx.existing, ctx.cardOf)) as Existing | null;
  // Paneldeki e-fatura kaydı silinmiş (ei:<kimlik> yok sayılıyor): Paraşüt'te içeri alınınca gider faturası olarak da
  // geri gelmez; var olan bir kayda denk gelirse o kayıt yine bağlanır/güncellenir
  if (!match && eInvoiceDeleted(d, ctx.ignored)) return;
  // e-fatura kimliği başka bir kayıtta duruyorsa (benzersiz) bu kayda yazılmaz
  const eInvoiceFree = eInvoiceId && !ctx.existing.some((e) => e.eInvoiceId === eInvoiceId && e !== match) ? eInvoiceId : null;
  const verdict = shouldImport(d);
  if (!verdict.ok) {
    // Satış iadesi gider sayılmaz: daha önce gider olarak alındıysa e-faturası olsa da kalkar. İptal edilen gider
    // faturasının yalnız bağı çözülür (e-faturası duruyorsa kayıt e-faturayla kalır)
    const salesReturn = verdict.reason === SALES_RETURN;
    if (salesReturn) {
      const base = { id: d.externalId, date: d.date, amount: Math.abs(d.payable), invoiceNo: d.invoiceNo, senderBy: "bill" as const, eInvoiceId: eInvoiceId ?? undefined };
      const from = { supplier: d.supplier, taxNumber: cleanTaxNumber(taxRaw), siteProducts: d.siteProducts, contactType: d.contactType };
      noteReturn(ctx, "sales", salesReturnOf(ctx, base, from, { billId: d.externalId, eInvoiceId }));
    }
    if (match && match.externalId === d.externalId) await retire(match, verdict.reason, ctx, !salesReturn);
    return;
  }
  const taxFrom = d.eDocumentTaxNo ? ("einvoice" as const) : ("bill" as const);
  // Ayın rakamına giren alanlar (kapalı ayda bekler: figureChanges) ve bağ, numara, Paraşüt'ün ödeme ipucu
  const figures = { date: d.date, amount: d.amount, discount: d.discount, vat: d.vat, payable: d.payable };
  const links = {
    invoiceNo: d.invoiceNo,
    parasutUnpaid: d.unpaid,
    externalId: d.externalId,
    // Kayıt bu hesabındır (eşleşen elle girilmiş kayıt da bağlanınca bu hesaba geçer)
    parasutAccount: ctx.account,
    source: "parasut" as const,
    syncedAt: new Date(),
    ...(eInvoiceFree ? { eInvoiceId: eInvoiceFree } : {}),
  };
  const common = { ...figures, outstanding: d.outstanding, ...links };
  // Fatura satırı ve kalemleri tek işlemde yazılır: stok defteri (mühür, eldeki stok) fatura girişlerini kalemlerden türetir;
  // kalemlerin silinip yeniden yazıldığı ara hâl (kalemsiz fatura) başka bir okuyucuya görünmesin. Hata olursa fatura ve
  // kalemleri birlikte eski hâlinde kalır. İşlemde yalnız bu faturanın yazımları var (Paraşüt'e istek yok)
  const writeLines = async (tx: Tx, id: number) => {
    // Kalemleri e-fatura belgesinden (UBL) okunmuş kayıt: fatura sonradan Paraşüt'te içeri alınınca kalemler korunur;
    // gider faturasının kalemleriyle değişseydi ürün anahtarları (e:… → p:…) değişir, hammadde bağlantıları düşerdi
    if (ctx.ublLines.has(id)) return;
    // Kalemler her seferinde baştan yazılır (aynı kalem başka bir satıra bağlı kalmışsa o da silinir)
    await tx.delete(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, id));
    if (d.lines.length) {
      await tx.delete(s.parasutBillLines).where(inArray(s.parasutBillLines.externalId, d.lines.map((l) => l.externalId)));
      await tx.insert(s.parasutBillLines).values(d.lines.map((l) => ({ ...l, invoiceId: id })));
    }
  };
  if (match) {
    // Kategori, tedarikçi adı ve "ödendi/ödenmedi" panelde kalır: ödeme durumunu kullanıcı işaretler, Paraşüt'ünki
    // yalnız ipucu olarak yazılır (parasutUnpaid; Tedarikçiler'de "Paraşüt'te ödendi"). Vade: panelde ertelenen vade,
    // Paraşüt'teki vade o zamandan beri aynıysa korunur; Paraşüt'te vade yoksa paneldeki vade kalır.
    // Yer tutucu ad, yalnızca gerçek tedarikçi adı okunabildiyse düzeltilir (açıklamayla değil)
    const supplierFix = match.supplier === PLACEHOLDER_SUPPLIER && d.supplierResolved ? { supplier: ctx.alias(d.supplier) } : {};
    // Paraşüt borcu kapattı ama panelde hâlâ ödenmedi: bilinen kalan tutar korunur (Paraşüt'ün 0'ı yazılsa kalan borç
    // faturanın tamamına dönerdi)
    const keepOutstanding = match.unpaid && !d.unpaid;
    // Yer tutucu adla açılmış fatura gerçek adıyla peşin çalışılan tedarikçinin kartına düştü: yeni faturadaki kural
    // (tedarikçi Tedarikçiler'deki gibi adla ve vergi noyla bulunur)
    const card =
      supplierFix.supplier && match.origin === "parasut" && match.unpaid && !match.paidAt && !match.paymentRequestedAt ? ctx.paidOnDelivery(supplierFix.supplier, taxRaw ?? match.supplierTaxNumber) : null;
    const settle = card ? { unpaid: false, paidAt: match.date, paidVia: card.paymentMethod } : {};
    // Yeniden içeri alınan e-faturada eski gider faturasının vadesi: panelde ertelenen vade, Paraşüt'teki vade aynıysa kalır
    const dueKey = match.externalId === d.externalId ? d.externalId : relinkFrom;
    const seenDue = dueKey && Object.hasOwn(ctx.dueSeen, dueKey) ? ctx.dueSeen[dueKey] : undefined;
    const dueDate = syncedDueDate(match.dueDate, d.dueDate, seenDue);
    // Kuru okunamayan döviz faturası (FC-05) bir kez kontrole düşer: not düşülür (onaylanınca her eşitlemede yeniden düşmez)
    const rateNote = d.missingRate ? missingRateNote(d.missingRate) : null;
    // Değişikliğin nereden geldiği (kapalı ayda bekleyen değişikliğin notunda): elle girilmiş kayıt Paraşüt faturasına ilk
    // kez bağlanıyorsa Paraşüt'te bir şey değişmedi
    const lead = match.externalId === d.externalId ? CHANGE_LEADS.changed : relinkFrom ? CHANGE_LEADS.relinked : CHANGE_LEADS.linked;
    // Kapalı ay (docs/DONEM-KAPANISI.md §2; sahibin kararı: "kilitlenir, onaya düşer"): kaydın sayıldığı ay ya da yeni
    // tarihle sayılacağı ay kapalıysa Paraşüt'te değişen tarih, tutarlar ve kalemler yazılmaz. Bağ, numara, vade ve
    // Paraşüt'ün ödeme ipucu her zamanki gibi yazılır (kapalı ayda da serbest). Kayda not düşülür, kontrol bekler, işlem
    // geçmişine yazılır; aynı değişiklik yeniden yazılmaz, Paraşüt'te başka bir değere geçerse yeniden düşülür (notta
    // öncekinin yerine). Ay yeniden açılınca sonraki eşitleme değişikliği yazar, not bunu söyler. Kapalı aylar ve kayıt bu
    // işlemde, kapanışla sıraya girerek okunur: okuma ile yazım arasında ay kapanamaz, kayda kapalı ay kararı verilemez
    const outcome = await db.transaction(async (tx) => {
      ctx.closed = await closedPeriodsLocked(tx);
      // Kayıt eşitleme sürerken silindi: yazılacak bir şey yok (Paraşüt faturası sonraki eşitlemede yeni kayıt olur)
      if (!(await refreshForUpdate(tx, match))) return null;
      const rateFlag: { needsReview?: boolean; note?: string } = rateNote && !match.note?.includes(rateNote) ? { needsReview: true, note: appendNote(match.note, rateNote) } : {};
      const baseNote = rateFlag.note ?? match.note;
      const moved = !ayniTutar(match.payable, d.payable);
      const ubl = ctx.ublLines.has(match.id);
      const months = closedMonthsTouched(match, d.date, ctx.closed);
      // Ürün bilgisi gelmeyen çalışmada kapalı ayın kalemleri karşılaştırılmaz ve yazılmaz (Ctx.noProducts)
      const blindLines = months.length > 0 && ctx.noProducts;
      const figs = months.length ? await figureChanges(tx, match, d, !ubl && !blindLines) : null;
      const change: ClosedChange | null = figs && figuresDiffer(figs) ? { ...figs, months } : null;
      const waits = change ? changeWaitsNote(lead, change) : null;
      // Aynı bekleyen değişiklik (notun son bekleyen değişikliği bu): yeniden not, kontrol, işlem geçmişi yok
      const fresh = waits !== null && !sameChangeWaits(baseNote, waits.core);
      let fix = rateFlag;
      if (fresh) fix = { needsReview: true, note: putChange(baseNote, waits.add) };
      else if (!change && !blindLines && changeWaits(baseNote)) {
        // Bekleyen değişiklik sonuçlandı: ay açıldı ve şimdi yazılıyor ya da Paraşüt'te geri alındı (kayıtla aynı). Ürün
        // bilgisi gelmeyen çalışmada kalemlere bakılmaz (ada dayanan anahtar kayıttakiyle hiç tutmaz, geri alınan
        // değişiklik "yazıldı" görünürdü): söz yalnız tarih ve tutarlardan
        const written = figuresDiffer(await figureChanges(tx, match, d, !ubl && !ctx.noProducts));
        fix = { ...rateFlag, note: settleNote(baseNote, written ? CHANGE_APPLIED : CHANGE_SETTLED) };
      }
      // Bekleyen kayıtta Paraşüt'ün kalanı yeni tutara göredir: tutar değişmediyse yazılır
      const outstanding = keepOutstanding || (change && moved) ? {} : { outstanding: d.outstanding };
      await tx
        .update(s.invoices)
        .set({ ...(change ? {} : figures), ...links, ...outstanding, ...supplierFix, ...settle, dueDate, ...fix })
        .where(eq(s.invoices.id, match.id));
      if (!change && !blindLines) await writeLines(tx, match.id);
      return { held: change !== null, kept: change !== null || blindLines, log: fresh ? waits.log : null, noteFix: fix, payableMoved: moved };
    });
    if (!outcome) {
      forget(ctx, match);
      return;
    }
    const { held, kept, log, noteFix, payableMoved } = outcome;
    // Bellekteki durum yazım tamamlanınca güncellenir (işlem geri dönerse veritabanıyla ayrışmasın)
    if (relinkFrom) rememberDue(ctx, relinkFrom, null, false);
    if (!held) {
      // Cari: tutarı değişen faturanın dağıtımı çalışmanın sonunda yeniden dengelenir (K20)
      if (match.payable !== d.payable) ctx.payableChanged.push({ id: match.id, from: match.payable, to: d.payable });
      if (match.date !== d.date) ctx.touchedMonths.add(match.date.slice(0, 7));
    }
    Object.assign(match, {
      ...supplierFix,
      ...(noteFix.note !== undefined ? { note: noteFix.note } : {}),
      ...links,
      ...(held ? {} : figures),
      dueDate,
      ...(keepOutstanding || (held && payableMoved) ? {} : { outstanding: d.outstanding }),
      ...(card ? { unpaid: false, paidAt: match.date } : {}),
    });
    if (log) await logActivity(null, "Sistem · Kapalı aydaki fatura korundu", log(`${match.supplier} · ${match.invoiceNo ?? match.date}`));
    // E-fatura bağı yukarıda kayda yazıldı: kişi kartındaki numara e-faturalı kaydın numarasını ezmez
    await fillTaxNumber(ctx, match, taxRaw, taxFrom);
    rememberDue(ctx, d.externalId, d.dueDate, match.unpaid);
    ctx.counts.updated++;
    // Bekleyen değişiklikte (ya da ürün bilgisi gelmeyen çalışmada kapalı ayda) kaydın ayı yerinde: kalemler yazılmadı
    if (kept) return;
  } else {
    const supplier = ctx.alias(d.supplier);
    const { category, reason } =
      supplier === PLACEHOLDER_SUPPLIER
        ? pickCategory({ ...d, supplier }, ctx.rules, new Map(), INVOICE_CATEGORIES)
        : pickCategory({ ...d, supplier }, ctx.rules, ctx.history, INVOICE_CATEGORIES);
    const pay = newInvoicePayment(
      // Komisyon yalnız kategori güvenilirse (kural, geçmiş, platform listesi) ödendi sayılır; ipucu tahmini sayılmaz
      { payable: d.payable, date: d.date, parasutUnpaid: d.unpaid, commission: category === COMMISSION_CATEGORY && !categoryNeedsReview(reason) },
      ctx.paidOnDelivery(supplier, taxRaw),
      ctx.paymentsSince,
    );
    const supplierTaxNumber = cleanTaxNumber(taxRaw);
    // Cari takipteki kartın yeni faturası panelde sayılır: taban 0, takip başlamadan önceki tarihliyse (geçmişi alırken,
    // geç girilmiş fatura) Paraşüt'te o güne kadar ödenen kısım
    const trackedCard = ctx.trackedCard(supplier, taxRaw);
    // Aynı e-fatura başka bir (hâlâ duran) gider faturasında, aynı GİB numarası tedarikçisi tutmayan bağsız bir kayıtta
    // (adı başka yazılmış aynı fatura olabilir) ya da kişisi müşteri kartı: kayıt kontrol bekler
    const clash = gibNoClash(d, ctx.existing);
    const doubt = [
      twin ? `aynı e-fatura başka bir gider faturasında da var (${twin.invoiceNo ?? twin.externalId}); çift sayılmasın, kontrol edin` : "",
      clash ? gibNoClashNote(clash) : "",
      customerContactBill(d) ? CUSTOMER_CONTACT_NOTE : "",
      d.missingRate ? missingRateNote(d.missingRate) : "",
    ].filter(Boolean);
    const row = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(s.invoices)
        .values({
          ...common,
          ...pay,
          // Ayrı Paraşüt hesabının faturası o şubenin; yoksa tedarikçinin varsayılanı, o da yoksa şubesi seçilmemiş
          ...newInvoiceBranch({ accountBranch: ctx.invoiceBranch, supplierDefault: ctx.supplierBranch(supplier, taxRaw) }),
          dueDate: d.dueDate,
          origin: "parasut",
          supplier,
          supplierTaxNumber,
          category,
          description: d.description,
          needsReview: categoryNeedsReview(reason) || doubt.length > 0,
          note: [`Paraşüt'ten alındı · kategori: ${reason}`, ...doubt].join(" · "),
          ledgerBase: arrivalLedgerBase(trackedCard, { date: d.date, payable: d.payable, unpaid: pay.unpaid, outstanding: d.outstanding }),
        })
        .returning({ id: s.invoices.id, createdAt: s.invoices.createdAt });
      await writeLines(tx, created.id);
      return created;
    });
    // Peşin çalışılan takipli kart: hesaptaki para çalışmanın sonunda faturaya sayılır (K21); takipten önceki tarihli
    // fatura (Geçmiş faturaları al) kapıda ödenmişti, avans almaz (E-14)
    if (trackedCard !== null && takesCreditOnArrival({ date: d.date, unpaid: pay.unpaid }, trackedCard.since) && ctx.paidOnDelivery(supplier, taxRaw)) {
      ctx.pesinTracked.push({ id: row.id, cardId: trackedCard.id });
    }
    if (twin) console.warn("Paraşüt: aynı e-fatura iki gider faturasında", { eInvoiceId, bills: [twin.externalId, d.externalId] });
    if (supplierTaxNumber) ctx.taxFilled++;
    ctx.existing.push({
      id: row.id,
      amount: common.amount,
      discount: common.discount,
      vat: common.vat,
      eInvoiceId: eInvoiceFree,
      externalId: d.externalId,
      invoiceNo: d.invoiceNo,
      supplier,
      date: d.date,
      payable: d.payable,
      unpaid: pay.unpaid,
      dueDate: d.dueDate,
      origin: "parasut",
      source: "parasut",
      note: null,
      parasutUnpaid: d.unpaid,
      outstanding: d.outstanding,
      paidAt: pay.paidAt,
      paymentRequestedAt: null,
      syncedAt: common.syncedAt,
      supplierTaxNumber,
      createdAt: row.createdAt,
      periodDate: null,
    });
    rememberDue(ctx, d.externalId, d.dueDate, pay.unpaid);
    ctx.counts.created++;
  }
  ctx.touchedMonths.add(d.date.slice(0, 7));
}

/** Şu an süren bir eşitleme var mı ("Kalemleri şimdi oku" aynı kalemleri eşitlemeyle birlikte yazmasın) */
export async function parasutSyncRunning(): Promise<boolean> {
  const [run] = await getDb()
    .select({ id: s.parasutSyncRuns.id })
    .from(s.parasutSyncRuns)
    .where(and(eq(s.parasutSyncRuns.status, "running"), gte(s.parasutSyncRuns.startedAt, new Date(Date.now() - STALE_RUN_MS))))
    .limit(1);
  return Boolean(run);
}

/**
 * Eşitleme kaydını açar; başka bir eşitleme sürüyorsa null. Önceki bir çalışma işlev süresi dolduğu için yarıda
 * kesildiyse "sürüyor" kalmasın. Sabah işi, e-posta işinin yeniden denemesi, "Şimdi eşitle" ve tedarikçi geçmişi aynı
 * anda çalışıp aynı faturaları yazmaya kalkmasın: denetim ve kayıt kilit altında (oturum kilidi havuzlu bağlantıda
 * güvenilmez, işlem kilidi işlem bitince bırakılır)
 */
async function openRun(trigger: "cron" | "manual" | "history", started: number, account: string): Promise<number | null> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${SYNC_LOCK})`);
    await tx
      .update(s.parasutSyncRuns)
      .set({ status: "error", finishedAt: new Date(), message: "Yarıda kesildi (işlev süresi doldu)" })
      .where(and(eq(s.parasutSyncRuns.status, "running"), lt(s.parasutSyncRuns.startedAt, new Date(started - STALE_RUN_MS))));
    const [busy] = await tx.select({ id: s.parasutSyncRuns.id }).from(s.parasutSyncRuns).where(eq(s.parasutSyncRuns.status, "running")).limit(1);
    if (busy) return null;
    const [run] = await tx.insert(s.parasutSyncRuns).values({ trigger, account }).returning({ id: s.parasutSyncRuns.id });
    return run.id;
  });
}

/**
 * Faturaları yazmanın bağlamı: hesabın gördüğü faturalar, kurallar, hesabın yok sayılanları ve vadeleri, peşin kartlar.
 * `client` verilirse yeniden içeri alınan e-faturanın eski gider faturası Paraşüt'e sorulur (yoksa kayıt taşınmaz).
 * Bir hesabın eşitlemesi öbür hesabın faturasını görmez: eşleştirmez, güncellemez, kaldırmaz
 */
async function loadCtx(account: string, listed: Iterable<string> = [], client: ParasutClient | null = null): Promise<Ctx> {
  const db = getDb();
  const [existingRows, rules, ignoredList, dueSeen, ublRows, paidOnDelivery, paymentsSince, trackedCard, cardOf, accountBranch, cardDefaults, closed, branches] = await Promise.all([
    db
      .select({
        id: s.invoices.id,
        externalId: s.invoices.externalId,
        eInvoiceId: s.invoices.eInvoiceId,
        invoiceNo: s.invoices.invoiceNo,
        supplier: s.invoices.supplier,
        date: s.invoices.date,
        payable: s.invoices.payable,
        amount: s.invoices.amount,
        discount: s.invoices.discount,
        vat: s.invoices.vat,
        unpaid: s.invoices.unpaid,
        dueDate: s.invoices.dueDate,
        origin: s.invoices.origin,
        source: s.invoices.source,
        note: s.invoices.note,
        parasutUnpaid: s.invoices.parasutUnpaid,
        outstanding: s.invoices.outstanding,
        paidAt: s.invoices.paidAt,
        paymentRequestedAt: s.invoices.paymentRequestedAt,
        syncedAt: s.invoices.syncedAt,
        category: s.invoices.category,
        needsReview: s.invoices.needsReview,
        supplierTaxNumber: s.invoices.supplierTaxNumber,
        createdAt: s.invoices.createdAt,
        periodDate: s.invoices.periodDate,
      })
      .from(s.invoices)
      .where(invoiceAccountWhere(account)),
    loadRules(),
    getState<string[]>(IGNORE_KEY),
    getState<Record<string, string | null>>(ak(account, DUE_KEY)),
    db
      .selectDistinct({ id: s.parasutBillLines.invoiceId })
      .from(s.parasutBillLines)
      .where(like(s.parasutBillLines.externalId, "ubl:%")),
    loadPaidOnDelivery(),
    loadPaymentsSince(account),
    trackedCardResolver(),
    cardResolver(db),
    accountInvoiceBranch(account),
    db.select({ id: s.suppliers.id, defaultBranchId: s.suppliers.defaultBranchId, defaultCompanyWide: s.suppliers.defaultCompanyWide }).from(s.suppliers),
    loadClosedPeriods(db),
    listBranches(db),
  ]);
  // Para birimi Türk lirası olmayan şube faturanın şubesi olmaz (P3; tlFaturaSubesi): kartın varsayılanı ya da hesabın
  // şubesi öyle bir şubeyi gösteriyorsa yeni fatura şubesi seçilmemiş açılır
  const invoiceBranch = tlFaturaSubesi(accountBranch, branches);
  const defaultOf = new Map(cardDefaults.map((c) => [c.id, tlFaturaSubesi(supplierDefaultValue(c), branches)]));
  // Kısa adlar kaydı ilk açanın (origin) Paraşüt olmadığı faturalardan öğrenilir. Tedarikçi geçmişine eşitlemenin
  // açıp kontrol edilmiş (onaylanmış, kategorisi değiştirilmiş ya da kurala/geçmişe dayanan) faturaları da katılır;
  // kontrol bekleyen tahminler katılmaz (yanlış bir tahmin kendini çoğaltmasın)
  const own = existingRows.filter((i) => i.origin !== "parasut");
  const history = supplierHistory(existingRows.filter(feedsSupplierHistory));
  const alias = supplierAliases(own.map((i) => i.supplier));
  return {
    account,
    ns: accountNs(account),
    invoiceBranch,
    supplierBranch: (supplier, taxNumber) => {
      const card = cardOf(supplier, taxNumber);
      return card === null ? null : (defaultOf.get(card) ?? null);
    },
    existing: existingRows as Existing[],
    rules,
    history,
    alias,
    // Yok sayılanlar tek listede, hesap önekli (qualifyBillKey): yalnız bu hesabınkiler, öneksiz
    ignored: new Set((ignoredList ?? []).map(parseBillKey).flatMap((k) => (k.account === account ? [k.key] : []))),
    ublLines: new Set(ublRows.map((r) => r.id)),
    applied: new Set(),
    touchedMonths: new Set(),
    counts: { created: 0, updated: 0, removed: 0 },
    dueSeen: { ...(dueSeen ?? {}) },
    dueDirty: false,
    paidOnDelivery,
    paymentsSince,
    taxFilled: 0,
    listed: new Set(listed),
    billState: client ? (id) => billState(client, id) : async () => "present",
    returns: { sales: new Map(), supplier: new Map() },
    returnsDrop: new Set(),
    trackedCard,
    cardOf,
    payableChanged: [],
    pesinTracked: [],
    closed,
    noProducts: false,
  };
}

/**
 * Cari son adımları (K20, K21): tutarı değişen faturaların dağıtımı yeniden dengelenir, peşin takipli kartın yeni
 * faturasına hesaptaki para sayılır. Hatası eşitlemeyi bozmaz; özet satırının parçası döner (yoksa boş)
 */
async function cariFinalSteps(ctx: Ctx): Promise<string> {
  try {
    const moved = ctx.payableChanged.length ? await resettleAfterSync(ctx.payableChanged) : null;
    const credited = ctx.pesinTracked.length ? await applyCreditOnArrival(ctx.pesinTracked) : null;
    const parts = [
      moved?.movedInvoices ? `${moved.movedInvoices} faturada ödeme hesaba geçti` : "",
      moved?.reopened ? `${moved.reopened} fatura ödenmemişe döndü` : "",
      credited?.invoices ? `${credited.invoices} peşin faturaya hesaptaki ödeme sayıldı` : "",
    ].filter(Boolean);
    return parts.length ? `Cari: ${parts.join(", ")}` : "";
  } catch (err) {
    console.error("[cari] eşitlemenin son adımları", err);
    return "";
  }
}

/**
 * Gider faturası Paraşüt'te silinmiş (404) ya da iptal edilmiş mi. Okunamazsa (ağ, zaman aşımı, 5xx, süre) "unknown":
 * kayıt taşınmaz, yeni fatura da yazılmaz (applyDraft)
 */
async function billState(client: ParasutClient, externalId: string): Promise<BillState> {
  try {
    const res = await client.show<Record<string, unknown>>(`purchase_bills/${encodeURIComponent(externalId)}`);
    return str(res.data.attributes.item_type) === "cancelled" ? "gone" : "present";
  } catch (e) {
    return e instanceof ParasutError && !(e instanceof ParasutAuthError) && e.status === 404 ? "gone" : "unknown";
  }
}

/**
 * Paraşüt'ten gider faturalarını çeker ve panele yazar: yeni fatura eklenir, değişen güncellenir, iptal edilen ya
 * da Paraşüt'te silinen kaldırılır; kalemler saklanır, hammaddeye bağlı kalemlerden aylık alınan miktar ve
 * (istenirse) hammadde fiyatı güncellenir.
 *
 * Süre: okuma `deadlineMs`in %60'ında bırakılır, kalan süre yazmaya ayrılır; yarım kalan tur kaldığı sayfadan
 * sürer. İmleç (son fatura tarihi) yalnızca tur tamamlanınca ve bugünü geçmeyecek şekilde ilerler.
 */
export async function syncParasut(
  trigger: "cron" | "manual",
  opts: { from?: string; deadlineMs?: number; account?: string } = {},
): Promise<SyncOk | SyncErr> {
  // Hesap (şube başına Paraşüt hesabı; verilmezse varsayılan şubenin tek hesabı): durum anahtarları ve faturalar onun
  const account = opts.account ?? DEFAULT_PARASUT_ACCOUNT;
  const started = Date.now();
  const deadline = opts.deadlineMs ?? DEADLINE_MS;
  const fetchUntil = started + deadline * FETCH_SHARE;
  const overBudget = () => Date.now() - started > deadline;
  const db = getDb();
  let runId: number | null = null;
  try {
    const cfg = await readParasutConfig(account);
    const id = await openRun(trigger, started, account);
    if (id === null) return { ok: false, error: SYNC_BUSY, runId: null, busy: true };
    runId = id;

    const today = todayTR();
    const cursor = await getState<{ lastIssueDate?: string }>(ak(account, CURSOR_KEY));
    const storedResume = await getState<Resume>(ak(account, RESUME_KEY));
    // Elle verilen başlangıç tarihi yeni bir tur başlatır; daha geriden süren yarım tur varsa ona dokunulmaz
    const resume = opts.from ? null : storedResume;
    const anchor = cursor?.lastIssueDate && cursor.lastIssueDate < today ? cursor.lastIssueDate : today;
    const windowStart = opts.from ?? resume?.windowStart ?? (cursor?.lastIssueDate ? addDays(anchor, -LOOKBACK_DAYS) : (cfg.syncFrom ?? `${today.slice(0, 4)}-01-01`));
    const startPage = resume ? Math.max(1, resume.page) : 1;
    const keepStoredResume = Boolean(opts.from && storedResume && storedResume.windowStart < windowStart);

    const client = new ParasutClient(cfg);
    client.setDeadline(started + deadline);
    const drafts: (BillDraft & { page: number })[] = [];
    let partial = false;
    let reachedEnd = false;
    let include = resume?.include ?? INCLUDES[0];

    const fetchPages = async () => {
      for await (const page of client.pages<Record<string, unknown>>("purchase_bills", { sort: "-issue_date", include }, 200, startPage)) {
        const res = page as ListResponse<Record<string, unknown>> & { page: number };
        let older = false;
        for (const bill of res.data) {
          const d = billToDraft(bill, res.included, accountNs(account));
          if (d.date && d.date < windowStart) {
            older = true;
            continue;
          }
          drafts.push({ ...d, page: res.page });
        }
        const total = res.meta?.total_pages;
        if (older || !res.data.length || (total !== undefined && res.page >= total)) {
          reachedEnd = true;
          return;
        }
        if (Date.now() > fetchUntil) {
          partial = true;
          return;
        }
      }
      reachedEnd = true;
    };
    // Okuma payı dolduktan sonra yeni istek başlamaz (son istek en çok REQUEST_TIMEOUT kadar sürer)
    client.setDeadline(fetchUntil + 15_000);
    for (let i = Math.max(0, INCLUDES.indexOf(include)); ; i++) {
      try {
        await fetchPages();
        break;
      } catch (e) {
        if (e instanceof ParasutDeadlineError) {
          partial = true;
          break;
        }
        // Yalnızca fatura isteğinin reddi include'u değiştirir; giriş hatası (yanlış parola) yeniden denenmez
        if (e instanceof ParasutError && !(e instanceof ParasutAuthError) && (e.status === 400 || e.status === 422) && i < INCLUDES.length - 1) {
          include = INCLUDES[i + 1];
          drafts.length = 0;
          continue;
        }
        throw e;
      }
    }
    client.setDeadline(started + deadline);
    const contacts = (await getState<ContactCache>(ak(account, CONTACTS_KEY))) ?? {};
    if (!include.startsWith("supplier")) await fillSupplierNames(client, drafts, contacts, started + deadline * CONTACTS_SHARE);

    // ---- panel verisi
    const ctx = await loadCtx(
      account,
      drafts.map((d) => d.externalId),
      client,
    );
    const listNoProducts = !include.includes("details.product");
    ctx.noProducts = listNoProducts;

    let maxDate = resume?.maxDate ?? "";
    let processedUntilPage = startPage - 1;
    const seen = new Set<string>();
    for (let idx = 0; idx < drafts.length; idx++) {
      const d = drafts[idx];
      // Yazma da süreye dahil; en az bir sayfa yazıldıktan sonra sayfa sınırında bırakılır, kalan sayfa sonraki
      // çalışmada yeniden okunur
      if (idx > 0 && d.page !== drafts[idx - 1].page && overBudget()) {
        partial = true;
        reachedEnd = false;
        break;
      }
      processedUntilPage = d.page;
      seen.add(d.externalId);
      if (shouldImport(d).ok && d.date <= today && d.date > maxDate) maxDate = d.date;
      await applyDraft(d, ctx);
    }

    // ---- tam turdan sonra: listede görünmeyen (Paraşüt'te silinmiş/iptal) ve pencere dışında kalmış ödenmemiş
    // faturalar tek tek yeniden okunur (sınırlı sayıda; kalanı sonraki günlere)
    // Yarım turun devamında ilk sayfalar bu çalışmada okunmadığı için "görünmeyen" denetimi yapılmaz. En uzun
    // süredir denetlenmeyenler önce gelir; her gün başka faturalara sıra gelir. Tek bir faturanın hatası eşitlemeyi
    // bozmaz (kaydedilir, sonraki faturaya geçilir).
    let rechecked = 0;
    if (reachedEnd && !partial) {
      const bySync = (a: Existing, b: Existing) => (a.syncedAt?.getTime() ?? 0) - (b.syncedAt?.getTime() ?? 0);
      const unseen = resume
        ? []
        : ctx.existing.filter((e) => e.source === "parasut" && e.externalId && e.date >= windowStart && !seen.has(e.externalId)).sort(bySync);
      const oldOpen = ctx.existing.filter((e) => e.source === "parasut" && e.externalId && e.unpaid && e.date < windowStart).sort(bySync);
      for (const e of [...unseen, ...oldOpen].slice(0, RECHECK_LIMIT)) {
        if (overBudget()) break;
        const externalId = e.externalId!;
        try {
          // Tek fatura okumasında belgelenmiş include'lar istenir; tedarikçi adı önbellekten gelir
          const res = await client.show<Record<string, unknown>>(`purchase_bills/${encodeURIComponent(externalId)}`, { include: SHOW_INCLUDE });
          const d = billToDraft(res.data, (res as ShowResponse).included, ctx.ns);
          applyContacts([d], contacts);
          // Tek fatura okuması ürün bilgisiyle gelir
          ctx.noProducts = false;
          await applyDraft(d, ctx);
        } catch (err) {
          if (err instanceof ParasutDeadlineError) break;
          if (err instanceof ParasutAuthError) {
            console.error("Paraşüt yeniden denetim: oturum", err);
            break;
          }
          try {
            if (err instanceof ParasutError && err.status === 404) await retire(e, "silinmiş", ctx, true);
            else console.error("Paraşüt yeniden denetim", externalId, err);
          } catch (inner) {
            console.error("Paraşüt yeniden denetim", externalId, inner);
          }
        }
        rechecked++;
      }
    }

    // ---- geç girilen eski tarihli faturalar (kimlik sırasıyla; tam turdan sonra, e-faturalara süre kalacak kadar)
    let late: { created: number; done: boolean } | null = null;
    if (reachedEnd && !partial && Date.now() - started < deadline - 14_000) {
      ctx.noProducts = listNoProducts;
      try {
        late = await catchLateBills(client, ctx, { include, contacts, until: started + deadline * CONTACTS_SHARE });
      } catch (err) {
        if (!(err instanceof ParasutDeadlineError)) console.error("Paraşüt geç girilen faturalar", err);
      }
    }

    // ---- gelen e-faturalar: Paraşüt'te "içeri al" yapılmamış olanlar da gider olarak gelir
    let eStats: EInvoiceStats | null = null;
    let eError: string | null = null;
    if (Date.now() - started < deadline - 10_000) {
      const eCursor = await getState<{ lastIssueDate?: string }>(ak(account, E_CURSOR_KEY));
      const eAnchor = eCursor?.lastIssueDate && eCursor.lastIssueDate < today ? eCursor.lastIssueDate : today;
      const eWindowStart = opts.from ?? (eCursor?.lastIssueDate ? addDays(eAnchor, -LOOKBACK_DAYS) : (cfg.syncFrom ?? `${today.slice(0, 4)}-01-01`));
      try {
        eStats = await syncEInvoices(client, ctx, { windowStart: eWindowStart, until: started + deadline - 6_000, today });
        if (eStats.complete && eStats.maxDate && eStats.maxDate >= (eCursor?.lastIssueDate ?? "")) await setState(ak(account, E_CURSOR_KEY), { lastIssueDate: eStats.maxDate, at: new Date().toISOString() });
        await setState(ak(account, PENDING_KEY), { count: eStats.notImported, total: Math.round(eStats.notImportedTotal * 100) / 100, ingested: true, at: new Date().toISOString() });
      } catch (err) {
        if (!(err instanceof ParasutDeadlineError)) {
          eError = err instanceof Error ? err.message : String(err);
          console.error("Paraşüt e-fatura eşitlemesi", err);
        }
      }
    }

    // ---- e-fatura kalemleri (UBL): ürün, miktar, birim fiyat; süre kaldıkça en yeni faturadan başlayarak
    let lineStats: LineReadStats | null = null;
    if (Date.now() - started < deadline - 8_000) {
      try {
        lineStats = await readEInvoiceLines(client, { until: started + deadline - 4_000 });
        for (const m of lineStats.months) ctx.touchedMonths.add(m);
      } catch (err) {
        if (!(err instanceof ParasutDeadlineError)) console.error("Paraşüt e-fatura kalemleri", err);
      }
    }

    // ---- eski faturaların tedarikçi vergi nosu (bir kerelik, kaldığı yerden sürer; tax-backfill.ts): yalnız artan
    // sürede, hatası eşitlemeyi bozmaz; ilerlemesi yalnız bu özetteki "vergi no yazıldı" sayısında görünür
    let backfill: { filled: number; done: boolean } | null = null;
    if (Date.now() - started < deadline - 6_000) {
      try {
        backfill = await backfillSupplierTaxNumbers(client, { until: started + deadline - 3_000 });
      } catch (err) {
        if (!(err instanceof ParasutDeadlineError)) console.error("Paraşüt vergi no tamamlama", err);
      }
    }

    if (ctx.dueDirty) await setState(ak(ctx.account, DUE_KEY), ctx.dueSeen);
    const returns = await saveReturns(ctx, today);
    const linked = ctx.touchedMonths.size ? await applyProductLinks() : null;
    // Cari: tutarı değişen faturaların dağıtımı ve peşin kartın yeni faturası (docs/TEDARIKCILER.md)
    const cari = await cariFinalSteps(ctx);
    if (partial && !reachedEnd) {
      // Hiç sayfa yazılamadıysa kalınan yer değişmez
      if (!keepStoredResume && processedUntilPage >= startPage) {
        await setState(ak(account, RESUME_KEY), { page: processedUntilPage + 1, windowStart, include, maxDate } satisfies Resume);
      } else if (!keepStoredResume && !resume) {
        await setState(ak(account, RESUME_KEY), { page: startPage, windowStart, include, maxDate } satisfies Resume);
      }
    } else {
      if (!keepStoredResume) await db.delete(s.integrationState).where(eq(s.integrationState.key, ak(account, RESUME_KEY)));
      if (maxDate && maxDate >= (cursor?.lastIssueDate ?? "")) await setState(ak(account, CURSOR_KEY), { lastIssueDate: maxDate, at: new Date().toISOString() });
    }

    const { created, updated, removed } = ctx.counts;
    const fetched = drafts.length + (eStats?.fetched ?? 0);
    // Yeni faturalar, var olanlar, e-fatura belgesinden okunanlar ve eski faturaların tamamlaması birlikte
    const taxFilled = ctx.taxFilled + (lineStats?.taxFilled ?? 0) + (backfill?.filled ?? 0);
    const parts = [
      `${drafts.length} gider faturası${eStats ? ` · ${eStats.fetched} e-fatura` : ""} okundu`,
      `${created} yeni`,
      `${updated} güncellendi`,
      removed ? `${removed} kaldırıldı` : "",
      rechecked ? `${rechecked} yeniden denetlendi` : "",
      taxFilled ? `${taxFilled} faturaya vergi no yazıldı` : "",
      lineStats?.read ? `${lineStats.read} e-faturanın kalemleri okundu` : "",
      lineStats?.corrected ? `${lineStats.corrected} tevkifatlı faturanın tutarı belgeden düzeltildi` : "",
      lineStats?.remaining ? `${lineStats.remaining} faturanın kalemleri sırada` : "",
      late?.created ? `${late.created} geç girilmiş eski fatura alındı` : "",
      returns.sales > returns.fromSupplier ? `${returns.sales - returns.fromSupplier} satış iadesi gider sayılmadı` : "",
      returns.fromSupplier ? `${returns.fromSupplier} tedarikçiden iade e-faturası gider sayılmadı, kontrol edin (Paraşüt sayfasında)` : "",
      returns.supplier ? `${returns.supplier} tedarikçiye iade panele girmedi (Paraşüt sayfasında)` : "",
      linked?.held ? `${linked.held} fiyat onaya düştü (%40'tan fazla fark ya da ilk fiyat)` : "",
      linked?.flagged ? `${linked.flagged} fatura mal alışı sayılmıyor (kalemi hammaddeye bağlı), kontrolde` : "",
      cari,
      partial || (eStats && !eStats.complete) ? "süre doldu, kalanı sonraki eşitlemede sürecek" : "",
      eError ? `e-faturalar okunamadı: ${eError}` : "",
    ].filter(Boolean);
    const summary = parts.join(" · ");
    await db
      .update(s.parasutSyncRuns)
      .set({ status: "ok", finishedAt: new Date(), fetched, created, updated, removed, message: summary })
      .where(eq(s.parasutSyncRuns.id, runId));
    if (created || updated || removed || taxFilled) await logActivity(null, trigger === "cron" ? "Paraşüt eşitlemesi (otomatik)" : "Paraşüt eşitlemesi", summary);
    return { ok: true, summary, runId, fetched, created, updated, removed, partial };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (runId) await db.update(s.parasutSyncRuns).set({ status: "error", finishedAt: new Date(), message: error.slice(0, 1000) }).where(eq(s.parasutSyncRuns.id, runId));
    console.error("Paraşüt eşitlemesi", e);
    return { ok: false, error, runId };
  }
}

/** Bütün hesapların eşitlemesinin sonucu: tek hesapta o hesabınki aynen; `accounts` hesap başına */
export type SyncAllResult = (SyncOk | SyncErr) & {
  /** `deferred`: süre kalmadığı için bu çalışmada denenmedi (hata değil, "kısmen"; sonraki eşitleme alır) */
  accounts: { account: string; name: string; ok: boolean; busy?: boolean; deferred?: boolean; summary?: string; error?: string }[];
};

/**
 * Ayarları tamam her Paraşüt hesabının eşitlemesi (cron işleri; docs/PARASUT.md › Şube başına Paraşüt hesabı): farklı
 * her hesap için bir kez, sırayla (aynı anda tek eşitleme; "aynı" bağlı şubeler tek hesap olduğu için aynı firma iki
 * kez çekilmez). Süre kalan hesaplara bölünür: ilk hesap bütün süreyi yiyip öbürünü hiç çalıştırmamasın. `skip`
 * verilirse (sabah işinin yeniden denemesi: bugün eşitlenmiş hesap) o hesap atlanır. Tek hesaplı kurulumda sonuç
 * eskisiyle aynı; birden çoksa özet ve hata hesap adıyla birleşir, biri hata verirse sonuç hatadır
 */
export async function syncParasutAccounts(
  trigger: "cron",
  opts: { deadlineMs: number; accounts: readonly { id: string; name: string }[]; skip?: (account: string) => boolean },
): Promise<SyncAllResult> {
  const started = Date.now();
  const todo = opts.accounts.filter((a) => !opts.skip?.(a.id));
  const out: SyncAllResult["accounts"] = [];
  const sum = { fetched: 0, created: 0, updated: 0, removed: 0 };
  let last: SyncOk | SyncErr | null = null;
  for (let i = 0; i < todo.length; i++) {
    const left = opts.deadlineMs - (Date.now() - started);
    // Her hesaba en az 15 sn (bir sayfa ve yazımı); kalmadıysa sonraki çalışmaya kalır. İlk hesap her zaman denenir:
    // önünde hiçbir hesap çalışmadı, geçen süre saatin milisaniye sınırından ibaret (çağıranlar en az 20 sn verir; 15 sn
    // tam sınırdayken saatin bir tıkı ilk hesabı da erteliyordu)
    if (i > 0 && left < 15_000) {
      out.push({ account: todo[i].id, name: todo[i].name, ok: false, deferred: true, error: "süre kalmadı; sonraki eşitlemede" });
      continue;
    }
    const r = await syncParasut(trigger, { account: todo[i].id, deadlineMs: Math.max(15_000, Math.floor(left / (todo.length - i))) });
    last = r;
    if (r.ok) for (const k of ["fetched", "created", "updated", "removed"] as const) sum[k] += r[k];
    out.push(r.ok ? { account: todo[i].id, name: todo[i].name, ok: true, summary: r.summary } : { account: todo[i].id, name: todo[i].name, ok: false, error: r.error, ...(r.busy ? { busy: true } : {}) });
  }
  if (opts.accounts.length <= 1 && last) return { ...last, accounts: out };
  // Süresi kalmayan hesap hata değil (tek hesapta süre dolan eşitleme gibi "kısmen"); hiçbir hesap denenmediyse hata
  const failed = out.filter((a) => !a.ok && !a.busy && !a.deferred);
  const busy = out.some((a) => a.busy);
  if (failed.length) return { ok: false, error: failed.map((a) => `${a.name}: ${a.error}`).join(" · "), runId: null, accounts: out };
  if (busy && !out.some((a) => a.ok)) return { ok: false, error: SYNC_BUSY, runId: null, busy: true, accounts: out };
  if (out.length && out.every((a) => a.deferred)) return { ok: false, error: out.map((a) => `${a.name}: ${a.error}`).join(" · "), runId: null, accounts: out };
  const oks = out.filter((a) => a.ok);
  return {
    ok: true,
    summary: out.map((a) => `${a.name}: ${a.ok ? a.summary : a.error}`).join(" · ") || "Eşitlenecek hesap yok",
    runId: last?.runId ?? 0,
    ...sum,
    partial: oks.length < out.length || oks.some((a) => a.summary?.includes("süre doldu")),
    accounts: out,
  };
}

// ---------------------------------------------------------------- Tedarikçinin geçmiş faturaları

/** Ada göre kişi aramasında bakılan en fazla ad ve faturadan kimlik okumada bakılan en fazla fatura */
const HISTORY_LOOKUPS = 4;

export interface SupplierHistoryTarget {
  /** İşlem geçmişinde ve eşitleme kaydında görünen ad */
  label: string;
  /** Tedarikçinin paneldeki Paraşüt faturalarının dış kimlikleri, en yeni önce (kişi kimliği bunlardan okunur) */
  billIds: string[];
  /** Kartta yazılı vergi no: faturası yoksa kişi bununla aranır */
  taxNumber: string | null;
  /** Faturası ve vergi nosu yoksa kişi bu adlarla aranır */
  names: string[];
  /** Paraşüt'teki kişi adı bu tedarikçinin mi: "same" aynı ad (anahtar), "similar" baştaki kelimeleri tutuyor */
  match: (name: string) => "same" | "similar" | null;
}

export type HistoryOk = {
  ok: true;
  summary: string;
  /** Bulunan Paraşüt kişileri (adıyla) */
  contacts: { id: string; name: string }[];
  fetched: number;
  created: number;
  updated: number;
  /** Paraşüt'te iptal edilmiş olduğu için panelden kaldırılan (günlük eşitlemedeki gibi) */
  removed: number;
  /** Okunan faturaların bu eşitlemenin verdiği tedarikçi adları (kartın diğer adlarına eklenebilir) */
  names: string[];
  oldest: string | null;
  /** Süre doldu, okunacak sayfa kaldı: yeniden basınca kaldığı yerden sürer */
  partial: boolean;
  /** Yazılamayan fatura (yeniden içeri alınan e-faturanın eski faturası Paraşüt'e sorulamadı) */
  deferred: number;
  /** Yazılamayan fatura kalınan yeri kendi sayfasına geri aldı: yeniden basınca denenir (yoksa sonraki tam okumada) */
  held: boolean;
  /** Önceki yarım kalan okumanın devamı (ilk sayfalar bu sefer okunmadı) */
  resumed: boolean;
};

/** Paraşüt `filter[supplier_id]`i uygulamadı: liste başka tedarikçinin faturasını getirdi */
class FilterIgnoredError extends Error {}

/**
 * Panel tedarikçisinin Paraşüt kişi kimlikleri: kendi faturalarından, yoksa vergi nosundan, o da yoksa adından. Adla
 * aramada aynı adlı kişiler alınır; yoksa benzer adlı (ör. kısa ad ↔ tam unvan) tek bir kişi varsa o alınır, birden
 * çoksa hiçbiri (yanlış firmanın faturaları gelmesin). Aramalar yalnız tedarikçi kişilerde.
 */
async function findSupplierContacts(client: ParasutClient, t: SupplierHistoryTarget): Promise<{ id: string; name: string }[]> {
  const found = new Map<string, string>();
  for (const id of t.billIds.slice(0, HISTORY_LOOKUPS)) {
    try {
      // İlişkinin kimliği yalnız include edilince gelir (docs/parasut-api-spec.md)
      const bill = await client.show<Record<string, unknown>>(`purchase_bills/${encodeURIComponent(id)}`, { include: "supplier" });
      const rel = bill.data.relationships?.supplier?.data;
      if (rel && !Array.isArray(rel) && !found.has(rel.id)) found.set(rel.id, t.label);
    } catch (e) {
      // Paraşüt'te silinmiş fatura atlanır; oturum ve süre hataları yukarı çıkar
      if (!(e instanceof ParasutError) || e.status !== 404) throw e;
    }
    if (found.size) break;
  }
  if (found.size) return [...found].map(([id, name]) => ({ id, name }));
  const search = async (filter: Record<string, string>) => {
    const res = await client.get<ListResponse<{ name?: string }>>("contacts", { ...filter, "filter[account_type]": "supplier", "page[size]": 25 });
    return res.data.map((c) => ({ id: c.id, name: c.attributes.name?.trim() ?? "" })).filter((c) => c.name);
  };
  if (t.taxNumber) for (const c of await search({ "filter[tax_number]": t.taxNumber })) found.set(c.id, c.name);
  if (found.size) return [...found].map(([id, name]) => ({ id, name }));
  const same = new Map<string, string>();
  const similar = new Map<string, string>();
  for (const n of t.names.slice(0, HISTORY_LOOKUPS)) {
    for (const c of await search({ "filter[name]": n })) {
      const m = t.match(c.name);
      if (m === "same") same.set(c.id, c.name);
      else if (m === "similar") similar.set(c.id, c.name);
    }
  }
  const pick = same.size ? same : similar.size === 1 ? similar : new Map<string, string>();
  return [...pick].map(([id, name]) => ({ id, name }));
}

/** Bitmiş kişi (HISTORY_KEY): bütün kişileri bitince kayıt silinir, sonraki basış baştan okur */
const HISTORY_DONE = -1;

/**
 * Tedarikçinin Paraşüt'teki bütün gider faturaları, tarih sınırı olmadan (tedarikçi sayfasındaki "Geçmiş faturaları
 * al"). Paraşüt kişi kimliğiyle süzülür (`filter[supplier_id]`) ve eşitlemenin kuralıyla yazılır: var olan fatura
 * güncellenir, panelde silinen (yok sayılan) gelmez, Paraşüt'te iptal edilmiş olan kaldırılır, yeni açılan eski
 * fatura Paraşüt'teki ödeme durumuyla gelir (newInvoicePayment, payments.since). Eşitlemeden farkı: listede
 * görünmeyen fatura kaldırılmaz, imleç ve yarım tur kaydı değişmez, gelen e-fatura kutusu okunmaz (o liste tedarikçiye
 * göre süzülemiyor). Kayıt "history" türüyle düşer: günlük eşitlemenin sağlığına (zil, sabah e-postası, yeniden
 * deneme) sayılmaz. Faturalar eskiden yeniye okunur; süre dolarsa okunan sayfalar yazılır ve kalınan sayfa saklanır,
 * yeniden basınca oradan sürer. Yazılamayan fatura (yeniden içeri alınan e-faturanın eski faturası Paraşüt'e
 * sorulamadı) kalınan yeri kendi sayfasına geri alır; o sayfadan yeniden denenip yine yazılamazsa geçilir, sonraki tam
 * okumada denenir. Paraşüt süzgeci uygulamazsa (liste başka tedarikçinin faturasını getirirse) hiçbir şey yazılmaz.
 */
export async function syncSupplierHistory(target: SupplierHistoryTarget, opts: { deadlineMs?: number; account?: string } = {}): Promise<HistoryOk | SyncErr> {
  const account = opts.account ?? DEFAULT_PARASUT_ACCOUNT;
  const started = Date.now();
  const deadline = opts.deadlineMs ?? DEADLINE_MS;
  const fetchUntil = started + deadline * FETCH_SHARE;
  const db = getDb();
  let runId: number | null = null;
  try {
    const cfg = await readParasutConfig(account);
    const client = new ParasutClient(cfg);
    client.setDeadline(fetchUntil + 15_000);
    // Kişi önce bulunur (yalnız okur): bulunamazsa eşitleme kaydı açılmaz
    const contacts = await findSupplierContacts(client, target);
    if (!contacts.length) {
      return { ok: false, error: "Bu tedarikçi Paraşüt'te bulunamadı. Paraşüt'teki adı farklıysa bilgilerine vergi numarasını yazıp yeniden deneyin.", runId: null };
    }
    runId = await openRun("history", started, account);
    if (runId === null) return { ok: false, error: SYNC_BUSY, runId: null, busy: true };

    const progress = (await getState<Record<string, number>>(ak(account, HISTORY_KEY))) ?? {};
    // Bütün kişileri bitmişse baştan; yoksa bitenler atlanır, kalanlar kaldığı sayfadan sürer
    if (contacts.every((c) => progress[c.id] === HISTORY_DONE)) for (const c of contacts) delete progress[c.id];
    const resumed = contacts.some((c) => (progress[c.id] ?? 1) !== 1);
    const drafts: (BillDraft & { contactId: string; page: number })[] = [];
    /** Bu basışta her kişinin okumaya başladığı sayfa */
    const startPages = new Map<string, number>();
    let partial = false;
    let include = INCLUDES[0];
    for (const contact of contacts) {
      if (progress[contact.id] === HISTORY_DONE) continue;
      const startPage = Math.max(1, progress[contact.id] ?? 1);
      startPages.set(contact.id, startPage);
      let next = startPage;
      for (let i = INCLUDES.indexOf(include); ; i++) {
        const got: (BillDraft & { contactId: string; page: number })[] = [];
        next = startPage;
        try {
          for await (const res of client.pages<Record<string, unknown>>("purchase_bills", { "filter[supplier_id]": contact.id, sort: "id", include }, 400, startPage)) {
            for (const bill of res.data) {
              const d = billToDraft(bill, res.included, accountNs(account));
              if (d.supplierId !== contact.id) throw new FilterIgnoredError();
              got.push({ ...d, contactId: contact.id, page: res.page });
            }
            next = res.page + 1;
            const total = res.meta?.total_pages;
            const more = res.data.length > 0 && !(total !== undefined && res.page >= total);
            if (more && Date.now() > fetchUntil) {
              partial = true;
              break;
            }
          }
          if (!partial) next = HISTORY_DONE;
        } catch (e) {
          if (e instanceof ParasutError && !(e instanceof ParasutAuthError) && !(e instanceof ParasutDeadlineError) && (e.status === 400 || e.status === 422) && i < INCLUDES.length - 1) {
            include = INCLUDES[i + 1];
            continue;
          }
          if (!(e instanceof ParasutDeadlineError)) throw e;
          partial = true;
        }
        drafts.push(...got);
        break;
      }
      progress[contact.id] = next;
      if (partial) break;
    }

    client.setDeadline(started + deadline);
    const cache = (await getState<ContactCache>(ak(account, CONTACTS_KEY))) ?? {};
    if (!include.startsWith("supplier")) await fillSupplierNames(client, drafts, cache, started + deadline * CONTACTS_SHARE);

    const ctx = await loadCtx(
      account,
      drafts.map((d) => d.externalId),
      client,
    );
    ctx.noProducts = !include.includes("details.product");
    // Yazılamayan fatura (yeniden içeri alınan e-faturanın eski faturası Paraşüt'e sorulamadı): kalınan yer o faturanın
    // sayfasına geri alınır, yeniden basınca oradan denenir. Yalnız bu basışın başladığı sayfadan sonrasına: kalınan
    // yer her basışta ilerler, okuma hep biter. Başladığı sayfada yine yazılamayan fatura geçilir, sonraki tam okumada
    // denenir (geç girilenlerin LATE_HOLD_RUNS'ı gibi). Para etkilenmez: e-faturanın kaydı yerinde kalır, çift kayıt açılmaz
    let deferred = 0;
    let held = false;
    for (const d of drafts) {
      if ((await applyDraft(d, ctx)) !== "deferred") continue;
      deferred++;
      const at = progress[d.contactId];
      if (d.page > (startPages.get(d.contactId) ?? 1) && (at === HISTORY_DONE || d.page < at)) {
        progress[d.contactId] = d.page;
        held = true;
      }
    }
    // Bütün kişiler bittiyse kayıt silinir, sonraki basış baştan okur (geri alınan yer bitmiş kişiye yazılmasın diye burada)
    if (contacts.every((c) => progress[c.id] === HISTORY_DONE)) for (const c of contacts) delete progress[c.id];
    if (ctx.dueDirty) await setState(ak(ctx.account, DUE_KEY), ctx.dueSeen);
    await saveReturns(ctx, todayTR());
    const linked = ctx.touchedMonths.size ? await applyProductLinks() : null;
    await setState(ak(account, HISTORY_KEY), progress);
    const cari = await cariFinalSteps(ctx);

    const written = new Set(drafts.map((d) => d.externalId));
    const rows = ctx.existing.filter((e) => e.externalId && written.has(e.externalId));
    // Eşitlemenin bu kişinin faturalarına verdiği ad (paneldeki eski faturaların elle değişmiş adları değil)
    const names = [...new Set(drafts.filter((d) => d.supplierResolved).map((d) => ctx.alias(d.supplier)))];
    const oldest = rows.reduce<string | null>((a, r) => (!a || r.date < a ? r.date : a), null);
    const { created, updated, removed } = ctx.counts;
    const summary = [
      `${target.label}: ${drafts.length} gider faturası okundu`,
      `${created} yeni`,
      `${updated} güncellendi`,
      removed ? `${removed} kaldırıldı (Paraşüt'te iptal)` : "",
      linked?.held ? `${linked.held} fiyat onaya düştü (%40'tan fazla fark ya da ilk fiyat)` : "",
      linked?.flagged ? `${linked.flagged} fatura mal alışı sayılmıyor (kalemi hammaddeye bağlı), kontrolde` : "",
      cari,
      deferred ? `${deferred} fatura yazılamadı (yeniden içeri alınan e-faturanın eski faturası Paraşüt'e sorulamadı)` : "",
      partial ? "süre doldu, kalanı için yeniden basın" : held ? "yeniden basınca denenir" : deferred ? "sonraki tam okumada denenir" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    await db
      .update(s.parasutSyncRuns)
      .set({ status: "ok", finishedAt: new Date(), fetched: drafts.length, created, updated, removed, message: `Tedarikçi geçmişi · ${summary}` })
      .where(eq(s.parasutSyncRuns.id, runId));
    return { ok: true, summary, contacts, fetched: drafts.length, created, updated, removed, names, oldest, partial, deferred, held, resumed };
  } catch (e) {
    const error =
      e instanceof FilterIgnoredError
        ? "Paraşüt listeyi tedarikçiye göre süzmedi; karışıklık olmasın diye hiçbir fatura yazılmadı. Paraşüt sayfasındaki “Tarihten eşitle” ile geçmişi alabilirsiniz."
        : e instanceof Error
          ? e.message
          : String(e);
    if (runId) await db.update(s.parasutSyncRuns).set({ status: "error", finishedAt: new Date(), message: `Tedarikçi geçmişi · ${target.label}: ${error}`.slice(0, 1000) }).where(eq(s.parasutSyncRuns.id, runId));
    console.error("Paraşüt tedarikçi geçmişi", e);
    return { ok: false, error, runId };
  }
}

/**
 * Geç girilen faturalar: Paraşüt'e bugün girilen ama tarihi 75 günlük pencereden eski fatura günlük taramada görünmez
 * (liste tarihe göre okunur). Kimliğe göre azalan sırayla (`sort=-id`) önceki taramanın en büyük kimliğine kadar
 * okunur, panelde olmayanlar yazılır (pencere içindekiler bu çalışmada zaten yazıldı, tekrar yazılmaz). Bir çalışmada
 * en çok LATE_PAGES sayfa; tarama bitmezse kaldığı yer saklanır, sonraki çalışma oradan sürer (late-bills.ts). İlk
 * çalışmada yalnız en büyük kimlik kaydedilir (eskiler "Tarihten eşitle" ile alınır). `created`: yeni açılan kayıt
 * (var olan kayda bağlanan fatura sayılmaz; özet aynı faturayı her sabah yeniden saymasın)
 */
async function catchLateBills(
  client: ParasutClient,
  ctx: Ctx,
  opts: { include: string; contacts: ContactCache; until: number },
): Promise<{ created: number; done: boolean }> {
  const before = ctx.counts.created;
  const run = await runLateScan<BillDraft>(
    parseLateCursor(await getState(ak(ctx.account, LAST_BILL_KEY))),
    {
      read: async (page) => {
        let res: ListResponse<Record<string, unknown>>;
        try {
          res = await client.get<ListResponse<Record<string, unknown>>>("purchase_bills", { sort: "-id", include: opts.include, "page[number]": page, "page[size]": PAGE_SIZE });
        } catch (e) {
          // Süre doldu: okunmuş sayfalar yazılır, kalınan yer saklanır
          if (e instanceof ParasutDeadlineError) return null;
          throw e;
        }
        const bills = res.data.map((b) => ({ n: Number(b.id), bill: b })).filter((b) => Number.isSafeInteger(b.n));
        return { bills: bills.map(({ n, bill }) => ({ n, bill: billToDraft(bill, res.included, ctx.ns) })), totalPages: res.meta?.total_pages };
      },
      prepare: async (found) => {
        if (!opts.include.startsWith("supplier")) await fillSupplierNames(client, found, opts.contacts, opts.until);
        for (const d of found) ctx.listed.add(d.externalId);
      },
      apply: (d) => applyDraft(d, ctx),
    },
    { pages: LATE_PAGES, until: opts.until },
  );
  if (run.passed.length) console.warn("Paraşüt geç girilen faturalar: art arda yazılamayan fatura geçildi", run.passed);
  if (run.save) await setState(ak(ctx.account, LAST_BILL_KEY), { ...run.save, at: new Date().toISOString() });
  return { created: ctx.counts.created - before, done: run.complete };
}

/** Önbellekteki tedarikçi adlarını taslaklara yazar; ad henüz okunamadıysa yer tutucu kalır (sonraki eşitlemede düzelir) */
function applyContacts(drafts: BillDraft[], cache: ContactCache) {
  for (const d of drafts) {
    if (d.supplierResolved || !d.supplierId) continue;
    const c = cache[d.supplierId];
    if (c && c.name !== PLACEHOLDER_SUPPLIER) {
      d.supplier = c.name;
      d.supplierTaxNo = c.taxNo;
      d.supplierResolved = true;
      d.contactType = c.type?.toLowerCase() ?? null;
    } else {
      d.supplier = PLACEHOLDER_SUPPLIER;
    }
  }
}

/** Tedarikçi "included"da gelmediyse adları /contacts/{id} ile okunur (önbellekli; `until` anına kadar) */
async function fillSupplierNames(client: ParasutClient, drafts: BillDraft[], cache: ContactCache, until: number) {
  const missing = [...new Set(drafts.filter((d) => !d.supplierResolved && d.supplierId && !cache[d.supplierId]).map((d) => d.supplierId!))];
  let added = 0;
  for (const id of missing) {
    if (Date.now() > until) break;
    try {
      const res = await client.show<{ name?: string; tax_number?: string; account_type?: string }>(`contacts/${encodeURIComponent(id)}`);
      cache[id] = { name: res.data.attributes.name?.trim() || PLACEHOLDER_SUPPLIER, taxNo: res.data.attributes.tax_number ?? null, type: res.data.attributes.account_type ?? null };
      added++;
    } catch (e) {
      if (e instanceof ParasutDeadlineError || e instanceof ParasutAuthError) break;
      // okunamazsa yer tutucuyla devam
    }
  }
  if (added) await setState(ak(client.account, CONTACTS_KEY), cache);
  applyContacts(drafts, cache);
}

interface EInvoiceStats {
  /** Okunan gelen e-fatura */
  fetched: number;
  /** Paraşüt'te içeri alınmamış, panele doğrudan alınan */
  notImported: number;
  notImportedTotal: number;
  maxDate: string;
  /** Pencerenin başına kadar okundu mu (imleç yalnız o zaman ilerler) */
  complete: boolean;
}

/**
 * Gelen e-faturaları okur (yalnız tarihe göre sıralı istek; süzgeç desteklenmiyor) ve panele yazar. Pencere
 * gider faturalarınınkinden bağımsızdır; kayıt kayıt yazılır, süre dolarsa kalanı sonraki çalışmada.
 */
async function syncEInvoices(client: ParasutClient, ctx: Ctx, opts: { windowStart: string; until: number; today: string }): Promise<EInvoiceStats> {
  const stats: EInvoiceStats = { fetched: 0, notImported: 0, notImportedTotal: 0, maxDate: "", complete: false };
  for await (const page of client.pages<EInvoiceAttrs>("e_invoices", { include: "invoice", sort: "-issue_date" }, 60)) {
    let older = false;
    for (const r of page.data) {
      const d = eInvoiceToDraft(r);
      if (d.date && d.date < opts.windowStart) {
        older = true;
        continue;
      }
      // Kafenin tedarikçiye iadesi (giden iade e-faturası) panele girmez, Paraşüt sayfasında listelenir
      if (isSupplierReturn(d)) {
        noteReturn(ctx, "supplier", {
          id: `ei:${d.eInvoiceId}`,
          date: d.date,
          amount: Math.abs(d.payable),
          invoiceNo: d.invoiceNo,
          supplier: d.supplier,
          taxNumber: cleanTaxNumber(d.receiverTaxNo),
        });
      }
      if (!d.inbound) continue;
      stats.fetched++;
      const ok = shouldImportEInvoice(d).ok;
      if (ok && !d.importedBillId) {
        stats.notImported++;
        stats.notImportedTotal += d.payable;
      }
      if (ok && d.date <= opts.today && d.date > stats.maxDate) stats.maxDate = d.date;
      await applyEInvoice(d, ctx);
    }
    const total = page.meta?.total_pages;
    if (older || !page.data.length || (total !== undefined && page.page >= total)) {
      stats.complete = true;
      break;
    }
    if (Date.now() > opts.until) break;
  }
  return stats;
}

/** Notun sonuna ek (aynı ek iki kez yazılmaz) */
function appendNote(note: string | null, add: string): string {
  if (note?.includes(add)) return note;
  return note ? `${note} · ${add}` : add;
}

/**
 * Tek bir gelen e-faturayı panele yazar:
 * - içeri alınmışsa tutarları gider faturası taşır; burada yalnız belge için e-fatura bağı kurulur;
 * - panelde aynı fatura (e-fatura kimliği ya da elle girilmiş / içe aktarılmış aynı numara, tarih, tutar) varsa ona bağlanır;
 *   içe aktarılmış kaydın tutarı e-faturadakiyle aynıysa dokunulmaz, farklıysa e-faturadaki yazılır ve kontrol istenir;
 * - yoksa yeni kayıt açılır (kategori kurallardan / tedarikçinin geçmişinden; ödeme durumu e-faturada olmadığından
 *   "ödenmedi" açılır, ödendiğini kullanıcı işaretler; peşin çalışılan tedarikçininki ödendi);
 * - reddedilen/arşivlenen e-faturanın yalnız ondan açılmış kaydı kaldırılır; bağlı içe aktarılmış / elle kaydın bağı çözülür,
 *   kaynağı eskisine döner.
 */
async function applyEInvoice(d: EInvoiceDraft, ctx: Ctx): Promise<"created" | "linked" | "updated" | "removed" | "skipped"> {
  const db = getDb();
  const key = `ei:${d.eInvoiceId}`;
  if (ctx.ignored.has(key) || ctx.applied.has(key)) return "skipped";
  ctx.applied.add(key);
  const verdict = shouldImportEInvoice(d);
  let match: Existing | null = ctx.existing.find((e) => e.eInvoiceId === d.eInvoiceId) ?? null;
  if (!match && d.importedBillId) match = ctx.existing.find((e) => e.externalId === d.importedBillId) ?? null;
  // Gelen iade e-faturası (satış iadesi): içeri alınmışsa gider faturasının kimliğiyle (iki yoldan bir kez listelenir)
  // Reddedilen (yanıtı "reddedildi" / "iade edildi") ya da içeri alınmadan arşivlenen iade e-faturası listelenmez, saklanan
  // "ei:" girdisi de çıkar: gerçekleşmiş bir iade değil (öbür e-faturalarda olduğu gibi). İçeri alınmışsa gider faturası
  // yolu listeler
  const voided = d.answered || (d.archived && !d.importedBillId);
  if (!verdict.ok && verdict.reason === SALES_RETURN && voided && !d.importedBillId) ctx.returnsDrop.add(key);
  if (!verdict.ok && verdict.reason === SALES_RETURN && !voided) {
    const base = { id: d.importedBillId ?? key, date: d.date, amount: Math.abs(d.payable), invoiceNo: d.invoiceNo, senderBy: "einvoice" as const, eInvoiceId: d.eInvoiceId };
    const from = { supplier: d.supplier, taxNumber: cleanTaxNumber(d.supplierTaxNo) };
    noteReturn(ctx, "sales", salesReturnOf(ctx, base, from, { billId: d.importedBillId, eInvoiceId: d.eInvoiceId }));
  }

  if (!verdict.ok) {
    // Gider faturasına bağlı kayıt (içeri alınmış ya da Paraşüt'e elle girilmiş) gider faturasını izler: e-faturanın
    // arşivlenmesi (elle girdikten sonra olağan temizlik) ya da reddi kayda dokunmaz; Paraşüt'te gider faturası iptal
    // edilirse o eşitleme kaldırır
    if (match?.externalId) return "skipped";
    if (match && match.eInvoiceId === d.eInvoiceId) {
      const closedMonth = match.origin === "parasut" && !match.externalId ? await closedMonthOf(match, ctx) : null;
      if (closedMonth) {
        await keepInClosedMonth(match, eInvoiceRetiredWhat(verdict.reason), closedMonth, ctx);
        return "skipped";
      }
      ctx.touchedMonths.add(match.date.slice(0, 7));
      if (match.origin === "parasut" && !match.externalId) {
        if (!(await deleteWithLinks(match))) return "skipped";
        ctx.existing.splice(ctx.existing.indexOf(match), 1);
        ctx.counts.removed++;
        return "removed";
      }
      // Elle girilmiş ya da içe aktarılmış kayıt hiçbir Paraşüt belgesine bağlı kalmadı: kaynağı geri döner (retire gibi; FC-02),
      // tarih, no ve tutarlar yeniden düzenlenebilir (yoksa saveInvoice onları Paraşüt'e bağlı sayıp yazmazdı)
      const note = appendNote(match.note, `Paraşüt'te e-fatura ${verdict.reason} — kontrol edin`);
      await db.update(s.invoices).set({ eInvoiceId: null, eInvoiceUuid: null, source: match.origin, note, needsReview: true }).where(eq(s.invoices.id, match.id));
      Object.assign(match, { eInvoiceId: null, source: match.origin, note });
      ctx.counts.updated++;
    }
    return "skipped";
  }

  if (d.importedBillId) {
    // İçeri alınmış e-fatura: tutarları gider faturası taşır, imzalı belgedeki vergi no kayda yazılır
    if (match) await fillTaxNumber(ctx, match, d.supplierTaxNo, "einvoice");
    if (match && !match.eInvoiceId && !ctx.existing.some((e) => e.eInvoiceId === d.eInvoiceId)) {
      await db.update(s.invoices).set({ eInvoiceId: d.eInvoiceId, eInvoiceUuid: d.uuid, parasutAccount: ctx.account }).where(eq(s.invoices.id, match.id));
      match.eInvoiceId = d.eInvoiceId;
      return "linked";
    }
    return "skipped";
  }

  if (!match) {
    // İçe aktarılmış ya da elle girilmiş aynı fatura; gider faturasına bağlı ya da başka e-faturaya bağlı olanlar aday değil
    const candidates = ctx.existing.filter((e) => !e.eInvoiceId && !e.externalId);
    match = findExisting({ externalId: key, invoiceNo: d.invoiceNo, date: d.date, payable: d.payable, supplier: d.supplier, taxNumber: d.supplierTaxNo }, candidates, ctx.cardOf) as Existing | null;
  }
  if (!match) {
    // Paraşüt'e "içeri al" yerine elle girilmiş gider faturası (aynı tam e-fatura numarası; aynı çalışmada gider
    // faturaları önce yazılır): yalnız e-fatura bağı kurulur, tutarları ve kalemleri gider faturası taşır
    const bill = findByEInvoiceNo({ ...d, taxNumber: d.supplierTaxNo }, ctx.existing.filter((e) => e.externalId && !e.eInvoiceId), ctx.cardOf);
    if (bill) {
      await db.update(s.invoices).set({ eInvoiceId: d.eInvoiceId, eInvoiceUuid: d.uuid, parasutAccount: ctx.account }).where(eq(s.invoices.id, bill.id));
      bill.eInvoiceId = d.eInvoiceId;
      await fillTaxNumber(ctx, bill, d.supplierTaxNo, "einvoice");
      return "linked";
    }
  }

  const now = new Date();
  const values = { date: d.date, invoiceNo: d.invoiceNo, amount: d.amount, discount: 0, vat: d.vat, payable: d.payable };
  if (match) {
    const firstLink = match.eInvoiceId !== d.eInvoiceId;
    const fromThis = match.origin === "parasut" && !match.externalId;
    const differs = Math.abs(match.payable - d.payable) > 1 || match.date !== d.date;
    // Değişmemiş e-faturada da (eski kayıtta boşsa) vergi no yazılır
    await fillTaxNumber(ctx, match, d.supplierTaxNo, "einvoice");
    // Tevkifatlı e-faturaya bağlı içe aktarılmış / elle kaydın boş KDV'si belgedekiyle dolar (KDV-2 tahmini ondan). Kaydın
    // ayı kapalıysa (docs/DONEM-KAPANISI.md §2; sahibin kararı "kilitlenir, onaya düşer") KDV yazılmaz: ayın indirilecek
    // KDV'si değişirdi. Kayda not düşülür, kontrol bekler, işlem geçmişine bir kez yazılır; ay açılınca sonraki eşitleme
    // yazar, not "yazıldı" der. Kayıt ilk kez bağlanıyor ve tarihi ya da tutarı farklıysa bağlanışın kendi kuralı bekletir
    // (onun notu KDV'yi de söyler): ayrıca not düşülmez. KDV elle girildiyse bekleyen söz "kalmadı" der; KDV hâlâ boşken
    // doldurma yapılamıyorsa (e-faturanın tutarı değişti) söz bekler. Yazılınca bekleyen söz başına bakılmadan sonuçlanır
    // (başı elle silinmiş olabilir; gider faturası yolundaki gibi), bekleyen bağlanışın sözü değilse. Kapalı aylar ve kayıt işlemde, kapanışla sıraya girerek okunur
    if (!fromThis && (withholdingVatFill(match, d) !== null || pendingLead(match.note) === CHANGE_LEADS.vatFill)) {
      const filled = await db.transaction(async (tx): Promise<{ wrote: boolean; log: ((record: string) => string) | null } | null> => {
        ctx.closed = await closedPeriodsLocked(tx);
        if (!(await refreshForUpdate(tx, match))) return null;
        const vat = withholdingVatFill(match, d);
        if (vat === null) {
          // KDV hâlâ boş (ör. e-faturanın tutarı değişti, doldurma şimdilik yapılamıyor): yazılacak söz bekler
          if (pendingLead(match.note) !== CHANGE_LEADS.vatFill || !((match.vat ?? 0) > 0)) return { wrote: false, log: null };
          const note = settleNote(match.note, CHANGE_SETTLED);
          await tx.update(s.invoices).set({ note, syncedAt: now }).where(eq(s.invoices.id, match.id));
          match.note = note;
          return { wrote: false, log: null };
        }
        const months = closedMonthsTouched(match, match.date, ctx.closed);
        const parts = months.length ? amountChanges(match, { ...match, vat }) : [];
        if (parts.length) {
          if (firstLink && differs) return { wrote: false, log: null };
          const waits = changeWaitsNote(CHANGE_LEADS.vatFill, { amounts: parts, lines: null, months });
          if (sameChangeWaits(match.note, waits.core)) return { wrote: false, log: null };
          const note = putChange(match.note, waits.add);
          await tx.update(s.invoices).set({ note, needsReview: true, syncedAt: now }).where(eq(s.invoices.id, match.id));
          match.note = note;
          return { wrote: false, log: waits.log };
        }
        // Bekleyen söz (başı elle silinmiş olsa da: pendingLead null) KDV yazılınca sonuçlanır; başka yoldan gelen söz kendi yolunda.
        // Kayıt ilk kez bağlanıyor ve tarihi farklıysa başı silinmiş söz bağlanışındır (KDV yolu o durumda kendi sözünü
        // düşmez): bağ hâlâ bekleyebilir, sözü bağlanış yazınca kendisi sonuçlandırır
        const from = pendingLead(match.note);
        const own = from === CHANGE_LEADS.vatFill || (from === null && !(firstLink && differs));
        const settle = changeWaits(match.note) && own ? { note: settleNote(match.note, CHANGE_APPLIED) } : {};
        await tx.update(s.invoices).set({ vat, ...settle }).where(eq(s.invoices.id, match.id));
        Object.assign(match, { vat }, settle);
        return { wrote: true, log: null };
      });
      if (!filled) {
        forget(ctx, match);
        return "skipped";
      }
      if (filled.wrote) ctx.touchedMonths.add(match.date.slice(0, 7));
      if (filled.log) {
        ctx.counts.updated++;
        await logActivity(null, "Sistem · Kapalı aydaki fatura korundu", filled.log(`${match.supplier} · ${match.invoiceNo ?? match.date}`));
      }
    }
    if (!firstLink && !(fromThis && differs)) {
      // E-faturadan açılmış kaydın kapalı ayda bekleyen değişikliği Paraşüt'te geri alındı (e-fatura yine kayıttaki gibi):
      // not bekleyen değişiklik kalmadığını söyler (gider faturası yolundaki gibi)
      if (fromThis && changeWaits(match.note)) {
        const settled = await db.transaction(async (tx) => {
          if (!(await refreshForUpdate(tx, match))) return null;
          if (!changeWaits(match.note)) return match.note;
          const note = settleNote(match.note, CHANGE_SETTLED);
          await tx.update(s.invoices).set({ note, syncedAt: now }).where(eq(s.invoices.id, match.id));
          return note;
        });
        if (settled === null) forget(ctx, match);
        else match.note = settled;
      }
      return "skipped";
    }
    // İçe aktarılmış / elle kayıt ilk kez bağlanıyor ve tutarı ya da tarihi farklı: e-faturadaki geçerli (kontrol istenir).
    // E-faturadan açılmış (gider faturası olmayan) kaydın e-faturası Paraşüt'te değişti: e-faturadaki yazılır. İkisinde de
    // kaydın sayıldığı ay ya da e-faturanın tarihiyle sayılacağı ay kapalıysa (docs/DONEM-KAPANISI.md §2; sahibin kararı
    // "kilitlenir, onaya düşer"; Paraşüt gider faturasıyla aynı kural) tutar ve tarih yazılmaz, ilk bağlanışta bağ da
    // kurulmaz, e-faturadan açılmış kaydın kalemleri yeniden okunmaz: kayda not düşülür, kontrol bekler, işlem geçmişine
    // yazılır; aynı değişiklik yeniden yazılmaz. Ay açılınca sonraki eşitleme yine bu kayda denk gelir, yazar, not bunu
    // söyler. Kapalı aylar ve kayıt yazımın işleminde, kapanışla sıraya girerek okunur
    const lead = fromThis && !firstLink ? CHANGE_LEADS.eInvoiceChanged : CHANGE_LEADS.eInvoice;
    const outcome = await db.transaction(async (tx): Promise<{ held: true; log: ((record: string) => string) | null } | { held: false; set: Partial<typeof s.invoices.$inferInsert> } | null> => {
      if (differs) {
        ctx.closed = await closedPeriodsLocked(tx);
        // Kayıt eşitleme sürerken silindi: bağlanacak ya da yazılacak bir şey yok
        if (!(await refreshForUpdate(tx, match))) return null;
        const months = closedMonthsTouched(match, d.date, ctx.closed);
        const parts = months.length ? amountChanges(match, values) : [];
        if (parts.length) {
          const waits = changeWaitsNote(lead, { amounts: parts, lines: null, months });
          if (sameChangeWaits(match.note, waits.core)) return { held: true, log: null };
          const note = putChange(match.note, waits.add);
          await tx.update(s.invoices).set({ note, needsReview: true, syncedAt: now }).where(eq(s.invoices.id, match.id));
          match.note = note;
          return { held: true, log: waits.log };
        }
      }
      const set: Partial<typeof s.invoices.$inferInsert> = { eInvoiceId: d.eInvoiceId, eInvoiceUuid: d.uuid, parasutAccount: ctx.account, source: "parasut", syncedAt: now };
      if (fromThis) Object.assign(set, values);
      // E-fatura değişti: kalemler ve belgedeki tutar sıradaki okumada yenilenir. Kapalı ayda bekleyen değişiklik şimdi
      // yazılıyorsa (ay açıldı) not bunu söyler; kayıt bu arada e-faturayla aynı olduysa bekleyen değişiklik kalmadı
      if (fromThis && differs) {
        // Kayıt yeniden okununca e-faturayla aynı çıktıysa (bu arada yazılmış) kalemler yeniden okunmaz
        const changed = amountChanges(match, values).length > 0;
        if (changed) set.ublReadAt = null;
        if (changeWaits(match.note)) set.note = settleNote(match.note, changed ? CHANGE_APPLIED : CHANGE_SETTLED);
      } else if (differs) {
        // Not değişen alanı söyler (FC-X1: tarihi kayan fatura başka aya geçebilir); kapalı ayda bekleyen değişiklik
        // şimdi yazılıyorsa bunu da
        const note = appendNote(match.note, eInvoiceUpdateNote(match, d));
        Object.assign(set, values, { needsReview: true, note: changeWaits(match.note) ? settleNote(note, CHANGE_APPLIED) : note });
      } else if (changeWaits(match.note) && pendingLead(match.note) !== CHANGE_LEADS.vatFill) set.note = settleNote(match.note, CHANGE_SETTLED);
      await tx.update(s.invoices).set(set).where(eq(s.invoices.id, match.id));
      return { held: false, set };
    });
    if (!outcome) {
      forget(ctx, match);
      return "skipped";
    }
    if (outcome.held) {
      if (outcome.log) {
        ctx.counts.updated++;
        await logActivity(null, "Sistem · Kapalı aydaki fatura korundu", outcome.log(`${match.supplier} · ${match.invoiceNo ?? match.date}`));
      }
      return "skipped";
    }
    const { set } = outcome;
    if (set.payable !== undefined && set.payable !== match.payable) ctx.payableChanged.push({ id: match.id, from: match.payable, to: set.payable });
    if (match.date !== d.date) ctx.touchedMonths.add(match.date.slice(0, 7));
    ctx.touchedMonths.add(d.date.slice(0, 7));
    Object.assign(match, { eInvoiceId: d.eInvoiceId, source: "parasut", syncedAt: now, ...(set.date ? { date: d.date, payable: d.payable, invoiceNo: d.invoiceNo } : {}), ...(set.note ? { note: set.note } : {}) });
    ctx.counts.updated++;
    return firstLink ? "linked" : "updated";
  }

  const supplier = ctx.alias(d.supplier);
  const { category, reason } = pickCategory(
    { supplier, description: null, parasutCategory: null, lines: [] },
    ctx.rules,
    supplier === PLACEHOLDER_SUPPLIER ? new Map() : ctx.history,
    INVOICE_CATEGORIES,
  );
  // Aynı GİB numarası tedarikçisi tutmayan bağsız bir kayıtta (adı başka yazılmış aynı fatura olabilir): kontrol bekler
  const clash = gibNoClash(d, ctx.existing.filter((e) => !e.eInvoiceId));
  const note = [
    `Paraşüt e-faturası (içeri alınmadan) · kategori: ${reason}`,
    d.withholding ? "tevkifatlı: tutarı kontrol edin" : "",
    clash ? gibNoClashNote(clash) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  // E-faturada ödeme bilgisi yok (parasutUnpaid null)
  const pay = newInvoicePayment(
    { payable: d.payable, date: d.date, parasutUnpaid: null, commission: category === COMMISSION_CATEGORY && !categoryNeedsReview(reason) },
    ctx.paidOnDelivery(supplier, d.supplierTaxNo),
    ctx.paymentsSince,
  );
  const supplierTaxNumber = cleanTaxNumber(d.supplierTaxNo);
  const trackedCard = ctx.trackedCard(supplier, d.supplierTaxNo);
  const [row] = await db
    .insert(s.invoices)
    .values({
      ...values,
      supplier,
      supplierTaxNumber,
      category,
      ...pay,
      source: "parasut",
      origin: "parasut",
      eInvoiceId: d.eInvoiceId,
      eInvoiceUuid: d.uuid,
      parasutAccount: ctx.account,
      // Ayrı Paraşüt hesabının faturası o şubenin; yoksa tedarikçinin varsayılanı, o da yoksa şubesi seçilmemiş
      ...newInvoiceBranch({ accountBranch: ctx.invoiceBranch, supplierDefault: ctx.supplierBranch(supplier, d.supplierTaxNo) }),
      syncedAt: now,
      needsReview: categoryNeedsReview(reason) || d.withholding || clash !== null,
      note,
      // E-faturada ödeme bilgisi yok (kalan boş): taban 0
      ledgerBase: arrivalLedgerBase(trackedCard, { date: d.date, payable: d.payable, unpaid: pay.unpaid, outstanding: null }),
    })
    .returning({ id: s.invoices.id, createdAt: s.invoices.createdAt });
  if (trackedCard !== null && takesCreditOnArrival({ date: d.date, unpaid: pay.unpaid }, trackedCard.since) && ctx.paidOnDelivery(supplier, d.supplierTaxNo)) {
    ctx.pesinTracked.push({ id: row.id, cardId: trackedCard.id });
  }
  if (supplierTaxNumber) ctx.taxFilled++;
  ctx.existing.push({
    id: row.id,
    amount: values.amount,
    discount: values.discount,
    vat: d.vat,
    eInvoiceId: d.eInvoiceId,
    externalId: null,
    invoiceNo: d.invoiceNo,
    supplier,
    date: d.date,
    payable: d.payable,
    unpaid: pay.unpaid,
    dueDate: null,
    origin: "parasut",
    source: "parasut",
    note,
    parasutUnpaid: null,
    outstanding: null,
    paidAt: pay.paidAt,
    paymentRequestedAt: null,
    syncedAt: now,
    supplierTaxNumber,
    createdAt: row.createdAt,
    periodDate: null,
  });
  ctx.touchedMonths.add(d.date.slice(0, 7));
  ctx.counts.created++;
  return "created";
}

/**
 * Hammaddeye bağlı Paraşüt kalemlerinden (bağlantıda istenmişse) hammaddenin paket fiyatını en son faturadaki birim
 * fiyatla günceller, sonra bütün ayların alınan miktarlarını yeniden hesaplar (recomputePurchaseQuantities).
 * Şimdikinden %40'tan fazla farklı fiyat ve çarpanı faturanın biriminden gelmeyen ilk fiyat yazılmaz, onaya düşer
 * (`held`; docs/PARASUT.md 5b). Alınan miktar fiyattan sonra: bu çalışmada onaya düşen fiyatın çarpanı da şüpheli sayılır.
 * Yalnız eşitlemenin dokunduğu aylar yazılmaz: açılan ya da geçersiz kalan öneri bağlantının bütün aylarının faturalarını
 * içeri alır ya da dışarıda bırakır (suspectFactorLine), pencere dışındaki aylar eski hâlinde kalırdı (denetim B03).
 */
export async function applyProductLinks() {
  const db = getDb();
  const links = await db.select().from(s.parasutProductLinks);
  if (!links.length) {
    // Bağlantı kalmadıysa yönetilen (Paraşüt kaynaklı) alınan miktar satırları da kalkar, bekleyen fiyat önerileri de
    // geçersiz olur
    await db.delete(s.purchaseQuantities).where(eq(s.purchaseQuantities.note, MANAGED_QTY_NOTE));
    await supersedeHolds(null, "Bağlantı kaldırıldı");
    return { quantities: 0, prices: 0, held: 0, flagged: 0 };
  }
  const byKey = new Map(links.map((l) => [l.productKey, l]));

  const rows = await db
    .select({
      invoiceId: s.invoices.id,
      productKey: s.parasutBillLines.productKey,
      productName: s.parasutBillLines.productName,
      description: s.parasutBillLines.description,
      unit: s.parasutBillLines.unit,
      quantity: s.parasutBillLines.quantity,
      netTotal: s.parasutBillLines.netTotal,
      date: s.invoices.date,
      supplier: s.invoices.supplier,
      invoiceNo: s.invoices.invoiceNo,
    })
    .from(s.parasutBillLines)
    .innerJoin(s.invoices, eq(s.invoices.id, s.parasutBillLines.invoiceId))
    // Kafe dışı faturalar (karaoke box, Alp Koç) kafenin alınan miktarına ve fiyatına girmez (aynı ürün kafeye de gelse)
    .where(and(inArray(s.parasutBillLines.productKey, links.map((l) => l.productKey)), notInArray(s.invoices.category, SEPARATE_CATEGORIES)));

  // Fiyat: her bağlantı için en yeni faturadaki birim fiyat (iskonto sonrası, KDV hariç)
  const applied = (await getState<Record<string, string>>(PRICE_KEY)) ?? {};
  let prices = 0;
  const latest = new Map<number, (typeof rows)[number]>();
  for (const r of rows) {
    const link = byKey.get(r.productKey)!;
    if (!link.updatePrice || r.quantity <= 0 || r.netTotal <= 0) continue;
    const cur = latest.get(link.ingredientId);
    if (!cur || r.date > cur.date) latest.set(link.ingredientId, r);
  }

  // Onay bekleyen fiyatlar (docs/PARASUT.md 5b): bağlantısı silinen, başka hammaddeye geçen, çarpanı değişen, fiyat
  // güncellemesi kapanan ya da kalemi fiyat kapsamından çıkan öneri geçersiz olur. Değerlendirilecek hammaddelerin
  // son kararları da okunur (reddedilen fatura yeniden sorulmaz)
  const hs = s.ingredientPriceHolds;
  const holds = await db
    .select()
    .from(hs)
    .where(latest.size ? or(eq(hs.status, "pending"), inArray(hs.ingredientId, [...latest.keys()])) : eq(hs.status, "pending"))
    .orderBy(desc(hs.createdAt), desc(hs.id));
  const stale = staleHolds(
    holds.filter((h) => h.status === "pending"),
    links,
    rows,
  );
  for (const reason of new Set(stale.map((x) => x.reason))) {
    await supersedeHolds(
      stale.filter((x) => x.reason === reason).map((x) => x.id),
      reason,
    );
  }
  const staleIds = new Set(stale.map((x) => x.id));
  // Geçersiz kalan önerinin fiyatı hiç uygulanmadı: değişiklik geri dönünce (ör. "Fiyatı güncelle" yanlışlıkla kapatılıp
  // açılınca) aynı fatura yeniden değerlendirilir, öneri kaybolmaz
  reopenApplied(applied, holds.filter((h) => staleIds.has(h.id)));
  const pendingBy = new Map(holds.filter((h) => h.status === "pending" && !staleIds.has(h.id)).map((h) => [h.ingredientId, h]));
  const linkOf = new Map(links.map((l) => [l.productKey, { ingredientId: l.ingredientId, factor: l.factor }]));
  const held: string[] = [];

  for (const [ingredientId, r] of latest) {
    const link = byKey.get(r.productKey)!;
    // Anahtar bağlantıyı da içerir: çarpan ya da ürün değişince aynı faturanın fiyatı yeni çarpanla yeniden yazılır
    const appliedKey = appliedKeyOf(ingredientId, link.productKey, link.factor);
    if ((applied[appliedKey] ?? "") >= r.date) continue;
    const packagePrice = Math.round((r.netTotal / r.quantity) * 100) / 100;
    const packageSize = link.factor;
    const [ing] = await db.select().from(s.ingredients).where(eq(s.ingredients.id, ingredientId)).limit(1);
    if (!ing) continue;
    const before = ing.packagePrice / (ing.packageSize || 1);
    const after = packagePrice / (packageSize || 1);
    applied[appliedKey] = r.date;
    // Her zaman hammaddenin şimdiki fiyatına göre: onaylanan fiyat sonrakilerin tabanı olur, reddedilende eski fiyat kalır.
    // İlk fiyat (şimdiki fiyat yok) yalnız çarpanı faturanın ölçü biriminden geliyorsa yazılır, yoksa onaya düşer (E-06)
    const firstCertain = firstPriceCertain(packEvidence({ name: r.productName, description: r.description, unit: r.unit, quantity: r.quantity }, ing.unit), link.factor);
    const step = priceStep({ before, after, exempt: ing.priceSource === "water", firstCertain });
    const pending = pendingBy.get(ingredientId) ?? null;
    if (step === "same") {
      if (pending) await supersedeHolds([pending.id], "Daha yeni faturada fiyat aynı");
      continue;
    }
    if (step === "apply") {
      await db.transaction(async (tx) => {
        // Önce öneri, sonra hammadde: onay ve geri alma da bu sırayla kilitler (aynı anda çalışınca kilitlenmesinler)
        if (pending) await supersedeHolds([pending.id], `Daha yeni faturanın fiyatı uygulandı (${bulkPrice(after, ing.unit)})`, tx);
        await tx.update(s.ingredients).set({ packagePrice, packageSize, isEstimate: false }).where(eq(s.ingredients.id, ingredientId));
        await tx.insert(s.ingredientPrices).values({
          ingredientId,
          packagePrice,
          packageSize,
          changedBy: "Paraşüt",
          note: `${r.supplier}${r.invoiceNo ? ` ${r.invoiceNo}` : ""} (${r.date})`,
        });
      });
      prices++;
      continue;
    }
    // %40'tan fazla fark: yanlış çarpan ya da tek seferlik fatura bütün reçete maliyetlerini sessizce değiştirmesin,
    // çarpan hatası sahte zam uyarısı açmasın. Aynı öneri zaten bekliyorsa (yeniden çalışma, yarıda kalan eşitleme) ya
    // da sahibi bu faturanın fiyatını reddettiyse yeni satır açılmaz
    const same = (x: (typeof holds)[number]) => x.invoiceId === r.invoiceId && x.productKey === r.productKey && x.factor === link.factor;
    if (pending && same(pending)) continue;
    if (holds.some((x) => x.ingredientId === ingredientId && x.status === "rejected" && same(x))) continue;
    const prev = previousInvoicePrice(rows, linkOf, ingredientId, { invoiceId: r.invoiceId, date: r.date });
    const inserted = await db.transaction(async (tx) => {
      if (pending) await supersedeHolds([pending.id], "Daha yeni fatura geldi", tx);
      // Kısmi tekil dizin hammadde başına tek bekleyen öneriyi korur (eşitleme ile elle bağlama aynı anda çalışırsa)
      const [row] = await tx
        .insert(hs)
        .values({
          ingredientId,
          invoiceId: r.invoiceId,
          productKey: r.productKey,
          productName: r.productName,
          factor: link.factor,
          quantity: r.quantity,
          unit: r.unit,
          netTotal: r.netTotal,
          invoiceDate: r.date,
          supplier: r.supplier,
          invoiceNo: r.invoiceNo,
          packagePrice,
          packageSize,
          prevPackagePrice: ing.packagePrice,
          prevPackageSize: ing.packageSize,
          prevIsEstimate: ing.isEstimate,
          lastUnitPrice: prev?.unitPrice ?? null,
          lastDate: prev?.date ?? null,
          lastSupplier: prev?.supplier ?? null,
          repeats: repeatCount(rows, linkOf, ingredientId, { invoiceId: r.invoiceId, date: r.date, unitPrice: after }),
        })
        .onConflictDoNothing({ target: hs.ingredientId, where: sql`status = 'pending'` })
        .returning({ id: hs.id });
      return Boolean(row);
    });
    if (inserted) held.push(holdLogText({ name: ing.name, pct: livePct(after, before), supplier: r.supplier, date: r.date }));
  }
  await setState(PRICE_KEY, applied);
  if (held.length) await logActivity(null, "Fiyat onaya düştü", held.join(", "));
  const quantities = await recomputePurchaseQuantities();
  return { quantities, prices, held: held.length, flagged: await flagStockOnly() };
}

/**
 * Kalemi hammaddeye bağlı ama mal alışı sayılmayan faturalar kontrole düşer (denetim 26 Eki, E-07; "kalsın" denenler
 * hariç): stoğa giriyor, gelir-gidere girmiyor. Yeni işaretlenenler işlem geçmişine; hatası eşitlemeyi bozmaz
 */
async function flagStockOnly(): Promise<number> {
  try {
    const rows = await flagStockOnlyInvoices(getDb());
    if (rows.length) {
      const names = rows.map((r) => `${r.supplier}${r.invoiceNo ? ` ${r.invoiceNo}` : ""} (${r.date})`);
      await logActivity(null, "Sistem · Fatura mal alışı sayılmıyor", `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` ve ${names.length - 5} fatura daha` : ""}: kalemi hammaddeye bağlı, kategorisi mal alışı değil; kontrolde`);
    }
    return rows.length;
  } catch (err) {
    console.error("[fatura] stoğa girip gelir-gidere girmeyen faturalar işaretlenemedi", err);
    return 0;
  }
}

/** Alınan miktarın yeniden hesabı tek seferde (eşitleme, bağlama, fiyat kararı aynı anda çalışınca satırlar çakışmasın) */
const PURCHASE_LOCK = 7_340_213;

/**
 * Alınan miktar (Tutarlılık'ın "alınan"ı): hammaddeye bağlı kafe kalemlerinden ay ve hammadde başına miktar × çarpan.
 * Çarpanı şüpheli kalem sayılmaz (suspectFactorLine: fiyatı bugünkü çarpanla onay bekleyen bağlantının bütün kalemleri,
 * reddedilen fiyatın kendi faturası); stok partileriyle aynı yüklem, Tutarlılık onları "Fiyat onayı bekliyor" diye
 * işaretler (denetim 26 Eki, E-27). Fiyat kararı (onay, red, geri alma) da bunu çağırır.
 *
 * Yönetilen satırlar (notu MANAGED_QTY_NOTE): önce bu ayların (ay verilmediyse bütün ayların) satırları silinir, sonra
 * hesaplananlar yazılır. Kullanıcının elle düzelttiği satırın notu değişir ve artık eşitlemeye ait olmaz. Tutarlılık'ın
 * "Alım yok (0)" satırı (NO_PURCHASE_NOTE) elle girilmiş sayılmaz: o ay için faturası sonradan gelirse yerini faturadaki
 * miktar alır. Ayın toplamı 0 ise (alış ve iadesi) 0 yazılır; eksi toplam (iadesi fazla) yazılmaz.
 */
export async function recomputePurchaseQuantities(months?: string[]): Promise<number> {
  const db = getDb();
  const bl = s.parasutBillLines;
  const ln = s.parasutProductLinks;
  const pq = s.purchaseQuantities;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${PURCHASE_LOCK})`);
    const rows = await tx
      .select({ date: s.invoices.date, ingredientId: ln.ingredientId, quantity: bl.quantity, factor: ln.factor, held: suspectFactorLine(bl) })
      .from(bl)
      .innerJoin(s.invoices, eq(s.invoices.id, bl.invoiceId))
      .innerJoin(ln, eq(ln.productKey, bl.productKey))
      .where(notInArray(s.invoices.category, SEPARATE_CATEGORIES));
    const wanted = months ? new Set(months) : null;
    const qty = new Map<string, number>(); // month|ingredientId → miktar
    for (const r of rows) {
      if (r.held) continue;
      const m = r.date.slice(0, 7);
      if (wanted && !wanted.has(m)) continue;
      const k = `${m}|${r.ingredientId}`;
      qty.set(k, (qty.get(k) ?? 0) + r.quantity * r.factor);
    }
    const managedMonths = months ? [] : (await tx.select({ month: pq.month }).from(pq).where(eq(pq.note, MANAGED_QTY_NOTE))).map((r) => r.month);
    const monthList = months ?? [...new Set([...rows.map((r) => r.date.slice(0, 7)), ...managedMonths])];
    if (!monthList.length) return 0;
    await tx.delete(pq).where(and(inArray(pq.month, monthList), eq(pq.note, MANAGED_QTY_NOTE)));
    const kept = await tx.select({ id: pq.id, month: pq.month, ingredientId: pq.ingredientId, note: pq.note }).from(pq).where(inArray(pq.month, monthList));
    const keyOf = (r: { month: string; ingredientId: number }) => `${r.month}|${r.ingredientId}`;
    const manualKeys = new Set(kept.filter((r) => r.note !== NO_PURCHASE_NOTE).map(keyOf));
    const values = [...qty]
      .map(([k, v]) => [k, Math.round(v * 1000) / 1000] as const)
      .filter(([k, v]) => v >= 0 && !manualKeys.has(k))
      .map(([k, v]) => {
        const [month, ing] = k.split("|");
        return { month, ingredientId: Number(ing), qty: v, note: MANAGED_QTY_NOTE };
      });
    // Faturası sonradan gelen ayın "Alım yok (0)" satırının yerine faturadaki miktar
    const replaced = kept.filter((r) => r.note === NO_PURCHASE_NOTE && values.some((v) => keyOf(v) === keyOf(r))).map((r) => r.id);
    if (replaced.length) await tx.delete(pq).where(inArray(pq.id, replaced));
    if (values.length) await tx.insert(pq).values(values);
    return values.length;
  });
}

// Hammaddeye bağlanmaya aday kalemlerin geldiği fatura kategorileri (mal alışları ve "Diğer") tek yerde tanımlı:
// fatura penceresinin "Hammaddeye bağla" bağlantısı da aynı listeye bakar (src/lib/invoice-linking.ts)
export { LINKABLE_CATEGORIES };

/** "Hammadde değil" denen ürünler (kargo, hizmet, ekipman): bekleyenler listesine ve zil sayısına girmez */
export { IGNORE_KEY, PARASUT_STATE_KEYS, parasutStateKeys, PRODUCT_IGNORE_KEY } from "./keys";

export async function ignoredProducts(): Promise<IgnoredProduct[]> {
  return parseIgnored(await getState(PRODUCT_IGNORE_KEY));
}

/** Listeyi kilitleyip değiştirir (iki sekmede aynı anda işaretlenince biri diğerini ezmesin); önceki listeyi döner */
export async function updateIgnoredProducts(change: (list: IgnoredProduct[]) => IgnoredProduct[]): Promise<IgnoredProduct[]> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, PRODUCT_IGNORE_KEY)).for("update").limit(1);
    const before = parseIgnored(row?.value);
    const value = change(before);
    await tx
      .insert(s.integrationState)
      .values({ key: PRODUCT_IGNORE_KEY, value })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
    return before;
  });
}

/** "Hep hammadde değil" kuralı açık tedarikçiler (anahtar: supplierMatchKey) */
export async function ignoredSuppliers(): Promise<IgnoredSupplier[]> {
  return parseIgnoredSuppliers(await getState(SUPPLIER_IGNORE_KEY));
}

/** Tedarikçi kuralı listesini kilitleyip değiştirir; önceki listeyi döner */
export async function updateIgnoredSuppliers(change: (list: IgnoredSupplier[]) => IgnoredSupplier[]): Promise<IgnoredSupplier[]> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, SUPPLIER_IGNORE_KEY)).for("update").limit(1);
    const before = parseIgnoredSuppliers(row?.value);
    const value = change(before);
    await tx
      .insert(s.integrationState)
      .values({ key: SUPPLIER_IGNORE_KEY, value })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
    return before;
  });
}

/** Hammaddeye bağlanmayı bekleyen ürün sayısı (zil ve ana sayfa için; listeyle aynı süzgeç) */
export async function countUnlinkedProducts(scope: BranchScope = ALL_BRANCHES, shared?: boolean): Promise<number> {
  const db = getDb();
  const withShared = shared ?? (await sharedShownFor(scope));
  const [ignored, rules] = await Promise.all([ignoredProducts(), ignoredSuppliers()]);
  const ignoredKeys = ignored.map((i) => i.productKey);
  const rows = await db
    .selectDistinct({ productKey: s.parasutBillLines.productKey, supplier: s.invoices.supplier })
    .from(s.parasutBillLines)
    .innerJoin(s.invoices, eq(s.invoices.id, s.parasutBillLines.invoiceId))
    .where(
      and(
        inArray(s.invoices.category, LINKABLE_CATEGORIES),
        notInArray(s.parasutBillLines.productKey, db.select({ k: s.parasutProductLinks.productKey }).from(s.parasutProductLinks)),
        ignoredKeys.length ? notInArray(s.parasutBillLines.productKey, ignoredKeys) : undefined,
        // Tek şube seçiliyken o şubenin faturalarının kalemleri; işletme geneli faturalarınki yalnız `shared` iken
        // (unlinkedProducts ile aynı; şube ayrımı, işletme geneli kayıtlar şube ayrımı 2)
        invoiceScopeWhere(scope, withShared),
      ),
    );
  // Tedarikçi kuralı ("hep hammadde değil"): o tedarikçinin kalemi bekleyen sayılmaz
  const ruled = new Set(rules.map((r) => r.supplierKey));
  return new Set(rows.filter((r) => !ruled.has(supplierMatchKey(r.supplier))).map((r) => r.productKey)).size;
}

/**
 * Ekran için: bağlanmamış Paraşüt ürünleri (en çok geçenler önce); `total` kesilmeden önceki sayı. En yeni kalemin
 * açıklaması ve miktarı paket boyunun kanıtı için (src/lib/product-match.ts packEvidence: "150 AD." 1 adet mi 150 mi)
 */
export async function unlinkedProducts(limit = 40, scope: BranchScope = ALL_BRANCHES, shared?: boolean) {
  const db = getDb();
  // İşletme geneli faturaların kalemleri: kipe göre (şube ayrımı 2); verilmezse kişinin tercihi
  const withShared = shared ?? (await sharedShownFor(scope));
  const [lines, links, ignored] = await Promise.all([
    db
      .select({
        productKey: s.parasutBillLines.productKey,
        productName: s.parasutBillLines.productName,
        description: s.parasutBillLines.description,
        unit: s.parasutBillLines.unit,
        quantity: s.parasutBillLines.quantity,
        netTotal: s.parasutBillLines.netTotal,
        date: s.invoices.date,
        supplier: s.invoices.supplier,
      })
      .from(s.parasutBillLines)
      .innerJoin(s.invoices, eq(s.invoices.id, s.parasutBillLines.invoiceId))
      // Tek şube seçiliyken o şubenin ve işletme genelinin faturalarının kalemleri (docs/SUBE.md › Faturanın şubesi)
      .where(and(isNotNull(s.parasutBillLines.productKey), inArray(s.invoices.category, LINKABLE_CATEGORIES), invoiceScopeWhere(scope, withShared)))
      .orderBy(desc(s.invoices.date)),
    db.select({ productKey: s.parasutProductLinks.productKey }).from(s.parasutProductLinks),
    ignoredProducts(),
  ]);
  // Bağlı ve "hammadde değil" denen ürünler bekleyen sayılmaz; "hep hammadde değil" kuralı açık tedarikçinin kalemi de
  const ruled = new Set((await ignoredSuppliers()).map((r) => r.supplierKey));
  const linked = new Set([...links.map((l) => l.productKey), ...ignored.map((i) => i.productKey)]);
  const agg = new Map<
    string,
    { productKey: string; productName: string; description: string | null; unit: string | null; count: number; lastDate: string; lastQuantity: number; lastUnitPrice: number; supplier: string }
  >();
  const unitPrice = (l: (typeof lines)[number]) => (l.quantity > 0 && l.netTotal > 0 ? l.netTotal / l.quantity : 0);
  for (const l of lines) {
    if (linked.has(l.productKey) || ruled.has(supplierMatchKey(l.supplier))) continue;
    const a = agg.get(l.productKey);
    if (a) {
      a.count++;
      // Son fatura bedava (iskonto %100) kalemse fiyat bir önceki ücretli kalemden
      if (!a.lastUnitPrice) a.lastUnitPrice = unitPrice(l);
    } else
      agg.set(l.productKey, {
        productKey: l.productKey,
        productName: l.productName,
        description: l.description,
        unit: l.unit,
        count: 1,
        lastDate: l.date,
        lastQuantity: l.quantity,
        lastUnitPrice: unitPrice(l),
        supplier: l.supplier,
      });
  }
  const all = [...agg.values()].sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate));
  return { items: all.slice(0, limit), total: all.length };
}
