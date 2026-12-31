import "server-only";

import { and, eq, gte, isNotNull, isNull, lte, or, sql, type AnyColumn } from "drizzle-orm";

import {
  accountDate,
  CLOSED_PERIODS_KEY,
  lockRefusal,
  monthLastDay,
  parseClosedPeriods,
  periodStateOf,
  sealTotal,
  type ClosedPeriods,
  type PeriodCheck,
  type PeriodRecord,
} from "@/lib/closed-period";
import { ALL_BRANCHES, anaParaSubesi, silinmemisler, tumuMu, type BranchScope } from "@/lib/branches";
import { currentBranches, paraBranchWhere, paraBranchWhereWithShared, paraKutugu } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { ikiDilde } from "@/lib/dil/hata";
import { UserError } from "@/server/user-error";

/*
 * Dönem kapanışının veritabanı tarafı (docs/DONEM-KAPANISI.md; kurallar src/lib/closed-period.ts): kapalı aylar
 * integration_state'te ("donem.kapali"), kararlar faturanın ve harcamanın `period_date` sütununda. Hesaplar kaydı
 * accountDate ile okur (src/server/data/dataset.ts); bekleyen kayıt hiçbir hesaba girmez.
 */

/** Açık bir veritabanı işlemi */
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** Okuma yapan her şey: veritabanı ya da açık bir işlem */
type Reader = DB | Tx;

/*
 * Kapalı ayların işlem kilidi (L7): ayı kapatan, yeniden açan ya da kapalı aya karar yazan işlem özel kilidi alır
 * (lockClosedPeriodsForChange); panelin kapalı aya yazım kilidi (assertMonthOpen) aynı anahtarda paylaşımlı kilidi alır ve
 * listeyi ondan sonra okur. Böylece okuma ile yazım arasında ay kapanamaz: kapanış, açık yazımların bitmesini bekler; yazım
 * da süren kapanışın bitmesini bekler ve kapanmış ayı görür. Yazımlar birbirini beklemez (paylaşımlı). İşlem bitince
 * kendiliğinden bırakılır
 */
const periodLockKey = () => sql`hashtext(${CLOSED_PERIODS_KEY})`;

/**
 * Yazım çekirdeğinin işlemine çağıranın eklediği denetim (kasa çekirdekleri: saveCashReport, istekler, kör sayım…): çekirdek
 * kendi işlemini açınca ilk iş bunu çağırır. Panelin eylemi kapalı ay kilidini böyle verir; kasanın imzalı yolu vermez
 */
export interface WriteHooks {
  beforeWrite?: (tx: Tx) => Promise<void>;
}

/** Ayı kapatan / açan işlemin kilit için en çok beklediği süre */
export const PERIOD_LOCK_TIMEOUT = "5s";
export const PERIOD_BUSY_TEXT = "Şu an panelde kayıt yazılıyor; birkaç saniye sonra yeniden deneyin";

/** Postgres'in kilit süresi doldu hatası (55P03), sürücü sarmalasa da */
export function isLockTimeout(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && i < 4; cur = (cur as { cause?: unknown }).cause, i++) {
    if ((cur as { code?: unknown }).code === "55P03") return true;
  }
  return false;
}

/**
 * Kapalı ay listesini değiştirecek işlemin başında (closePeriod, reopenPeriod, decideHeldRecord). Sınırsız beklemez: Postgres'te
 * sırada bekleyen özel kilidin arkasına bütün paylaşımlı istekler (iki şubenin panel yazımları) dizilir; uzun bir yazım varken
 * "Ayı kapat" herkesi durdurmasın diye işlemin kilit bekleme süresi PERIOD_LOCK_TIMEOUT (işlemin sonraki satır kilitleri de).
 * Süre dolarsa işlem geri alınır, UserError (PERIOD_BUSY_TEXT)
 */
export async function lockClosedPeriodsForChange(tx: Tx): Promise<void> {
  await tx.execute(sql.raw(`set local lock_timeout = '${PERIOD_LOCK_TIMEOUT}'`));
  try {
    await tx.execute(sql`select pg_advisory_xact_lock(${periodLockKey()})`);
  } catch (e) {
    if (isLockTimeout(e)) throw new UserError(PERIOD_BUSY_TEXT);
    throw e;
  }
}

/**
 * Kapalı aylar, kapanışla sıraya girerek (paylaşımlı kilit; assertMonthOpen gibi): yazımın kendi işleminde okunur, okuma ile
 * yazım arasında ay kapanamaz. Birden çok aya dokunan yazımlar (ürünsüz AsilPOS satırlarının bağlanması) kapalı ayları dışarıda
 * bırakmak için
 */
export async function closedMonthsLocked(tx: Reader): Promise<string[]> {
  return Object.keys((await closedPeriodsLocked(tx)).months).sort();
}

/**
 * Kapalı aylar ve kapanış anları, kapanışla sıraya girerek (closedMonthsLocked gibi): kaydın hesap gününü (accountDate) de
 * bilmesi gereken yazım için. Paraşüt eşitlemesi var olan faturayı güncellerken kendi işleminde okur (sync.ts › applyDraft)
 */
export async function closedPeriodsLocked(tx: Reader): Promise<ClosedPeriods> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${periodLockKey()})`);
  return loadClosedPeriods(tx);
}

export async function loadClosedPeriods(db: Reader = getDb()): Promise<ClosedPeriods> {
  const [row] = await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, CLOSED_PERIODS_KEY)).limit(1);
  return parseClosedPeriods(row?.value);
}

export async function saveClosedPeriods(db: Reader, value: ClosedPeriods): Promise<void> {
  await db
    .insert(s.integrationState)
    .values({ key: CLOSED_PERIODS_KEY, value })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
}

/**
 * Elle düzeltme ve silme kilidi: kaydın sayıldığı gün ya da yeni günü kapalı aydaysa UserError. `rec` verilirse sayıldığı
 * gün ondan (birden çok kayıtta biri yeter; bekleyen kayıt kilitli değil), `dates` taşınacağı yeni günler.
 */
export async function assertPeriodOpen(db: Reader, rec: PeriodRecord | readonly PeriodRecord[] | null, dates: readonly (string | null | undefined)[] = []): Promise<void> {
  const p = await loadClosedPeriods(db);
  if (!Object.keys(p.months).length) return;
  const recs: readonly PeriodRecord[] = rec === null ? [] : Array.isArray(rec) ? rec : [rec as PeriodRecord];
  const gunler = [...recs.map((r) => accountDate(r, p)), ...dates];
  if (lockRefusal(gunler, p)) throw new UserError(ikiDilde((dil) => lockRefusal(gunler, p, dil)!));
}

/**
 * Ayın panel yazımı kilidi (L7, docs/DONEM-KAPANISI.md › Kapalı aya yazım): ay (YYYY-MM) ya da gün (YYYY-MM-DD) kapalı
 * aydaysa UserError. Stok sayımı, satış ay bilgisi ve satırları, kasa raporu ve kapalı gün işaretleri panelden kapalı aya
 * yazılmaz; kasanın (AsilPOS) imzalı gün paketi bu kilide bağlı değildir, kabul edilir. Yazımın kendi işleminde çağrılır
 * (okuma ile yazım arasında ay kapanırsa yazım reddedilsin; dosyanın başındaki kilit notu)
 */
export async function assertMonthOpen(tx: Tx, monthOrDay: string | null | undefined): Promise<void> {
  if (!monthOrDay) return;
  // Yazımla aynı işlemde: kapanış bu işlem bitene dek bekler (lockClosedPeriodsForChange)
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${periodLockKey()})`);
  await assertPeriodOpen(tx, null, [monthOrDay.length === 7 ? `${monthOrDay}-01` : monthOrDay]);
}

const monthRange = (month: string) => ({ from: `${month}-01`, to: monthLastDay(month) });

/**
 * Ayın sağlaması: hesapta o aya düşen faturalar (ödenecek toplamı) ve harcamalar. Belgenin tarihi ya da yöneticinin
 * kararı o aydaysa okunur, sayıldığı ay accountDate ile süzülür. Kapanışta saklanır, Ayarlar bugünküyle karşılaştırır.
 */
export async function periodCheckOf(db: Reader, month: string, p: ClosedPeriods, yuvarlama: 1 | 2 = 2): Promise<PeriodCheck> {
  const { from, to } = monthRange(month);
  const inMonth = (date: AnyColumn, periodDate: AnyColumn) => or(and(gte(date, from), lte(date, to)), and(gte(periodDate, from), lte(periodDate, to)));
  const [invoices, expenses] = await Promise.all([
    db
      .select({ date: s.invoices.date, createdAt: s.invoices.createdAt, periodDate: s.invoices.periodDate, payable: s.invoices.payable })
      // para-kapsamı: fatura yabancı para birimli şubeye yazılamaz (P3, src/lib/invoice-branch.ts)
      .from(s.invoices)
      .where(inMonth(s.invoices.date, s.invoices.periodDate)),
    // Dönem kapanışı işletmenindir (Türk lirası): yabancı para birimli şubenin harcaması toplama girmez (P4). Kütük istekte
    // bir kez okunur (aylar birlikte sağlanırken her ay yeniden okunmaz), fatura okumasıyla birlikte
    paraKutugu(ALL_BRANCHES).then((branches) =>
      db
        .select({ date: s.expenseEntries.date, createdAt: s.expenseEntries.createdAt, periodDate: s.expenseEntries.periodDate, amount: s.expenseEntries.amount })
        .from(s.expenseEntries)
        .where(and(inMonth(s.expenseEntries.date, s.expenseEntries.periodDate), paraBranchWhere(s.expenseEntries.branchId, ALL_BRANCHES, branches))),
    ),
  ]);
  const counted = <T extends PeriodRecord>(rows: T[]) => rows.filter((r) => accountDate(r, p)?.slice(0, 7) === month);
  const inv = counted(invoices);
  const exp = counted(expenses);
  return {
    invoices: inv.length,
    invoiceTotal: sealTotal(inv.reduce((a, r) => a + r.payable, 0), yuvarlama),
    expenses: exp.length,
    expenseTotal: sealTotal(exp.reduce((a, r) => a + r.amount, 0), yuvarlama),
    ...(yuvarlama === 2 ? { yuvarlama: 2 as const } : {}),
  };
}

/** Kapalı döneme düşen, karar bekleyen kayıt (Ayarlar › Dönem kapanışı kutusu) */
export interface HeldRecord {
  kind: "invoice" | "expense";
  id: number;
  date: string;
  month: string;
  /** Fatura: tedarikçi; harcama: kategori adı ve açıklama */
  title: string;
  detail: string | null;
  amount: number;
  createdAt: string;
  /** Paraşüt'ten mi, elle mi (faturada) */
  source: string | null;
  /** Yabancı para birimli şubenin harcaması (yalnız loadHeldBox): şubenin adı ve para birimi; tutar onunla yazılır */
  yabanci?: { sube: string; birim: string };
}

/**
 * Kutunun bütün kayıtları (Ayarlar › Dönem kapanışı ve "Tümü"nün zili): `loadHeldRecords` ile yabancı para birimli şubelerin
 * bekleyen harcamaları. "Tümü" para toplamıdır, o şubeleri dışarıda bırakır; kapanış ise bütün şubelerin kaydını bekletir ve
 * karar yalnız bu kutuda verilir, orada görünmeyen harcama hiçbir hesaba giremezdi
 */
export async function loadHeldBox(db: Reader = getDb(), periods?: ClosedPeriods): Promise<HeldRecord[]> {
  const p = periods ?? (await loadClosedPeriods(db));
  if (!Object.keys(p.months).length) return [];
  const yabancilar = silinmemisler(await currentBranches()).filter((b) => !anaParaSubesi(b));
  const hepsi = await Promise.all([
    loadHeldRecords(db, p),
    ...yabancilar.map(async (b) => (await loadHeldRecords(db, p, b.id, false)).filter((h) => h.kind === "expense").map((h) => ({ ...h, yabanci: { sube: b.name, birim: b.currency! } }))),
  ]);
  return hepsi.flat().sort(sirala);
}

const sirala = (a: HeldRecord, b: HeldRecord) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id;

/**
 * Bekleyen kayıtlar: kapalı aya tarihli, kapanıştan sonra açılmış, kararı olmayan faturalar ve harcamalar (eskiden
 * yeniye). Kapalı ay yoksa sorgu yok.
 */
export async function loadHeldRecords(db: Reader = getDb(), periods?: ClosedPeriods, scope: BranchScope = ALL_BRANCHES, shared = true): Promise<HeldRecord[]> {
  const p = periods ?? (await loadClosedPeriods(db));
  const months = Object.keys(p.months).sort();
  if (!months.length) return [];
  const from = `${months[0]}-01`;
  const to = monthLastDay(months[months.length - 1]);
  const [invoices, expenses] = await Promise.all([
    db
      .select({
        id: s.invoices.id,
        date: s.invoices.date,
        createdAt: s.invoices.createdAt,
        periodDate: s.invoices.periodDate,
        supplier: s.invoices.supplier,
        invoiceNo: s.invoices.invoiceNo,
        payable: s.invoices.payable,
        source: s.invoices.source,
      })
      .from(s.invoices)
      // para-kapsamı: fatura yabancı para birimli şubeye yazılamaz (P3, src/lib/invoice-branch.ts)
      .where(and(isNull(s.invoices.periodDate), gte(s.invoices.date, from), lte(s.invoices.date, to), invoiceScopeWhere(scope, shared))),
    // Harcamalar para kaydıdır: "Tümü" ana para birimindekiler, yabancı para birimli şubede işletme geneli yok (P4). Kütük
    // istekte bir kez okunur, fatura okumasıyla birlikte (işletme genelsiz tek şubede okunmaz)
    (shared ? currentBranches() : paraKutugu(scope)).then((branches) =>
      db
        .select({
          id: s.expenseEntries.id,
          date: s.expenseEntries.date,
          createdAt: s.expenseEntries.createdAt,
          periodDate: s.expenseEntries.periodDate,
          description: s.expenseEntries.description,
          amount: s.expenseEntries.amount,
          category: s.expenseCategories.name,
        })
        .from(s.expenseEntries)
        .leftJoin(s.expenseCategories, eq(s.expenseCategories.id, s.expenseEntries.categoryId))
        .where(and(isNull(s.expenseEntries.periodDate), gte(s.expenseEntries.date, from), lte(s.expenseEntries.date, to), shared ? paraBranchWhereWithShared(s.expenseEntries.branchId, scope, branches) : paraBranchWhere(s.expenseEntries.branchId, scope, branches))),
    ),
  ]);
  const held = (r: PeriodRecord) => periodStateOf(r, p).kind === "held";
  const out: HeldRecord[] = [
    ...invoices.filter(held).map((r) => ({
      kind: "invoice" as const,
      id: r.id,
      date: r.date,
      month: r.date.slice(0, 7),
      title: r.supplier,
      detail: r.invoiceNo,
      amount: r.payable,
      createdAt: r.createdAt.toISOString(),
      source: r.source,
    })),
    ...expenses.filter(held).map((r) => ({
      kind: "expense" as const,
      id: r.id,
      date: r.date,
      month: r.date.slice(0, 7),
      title: r.category ?? "Harcama",
      detail: r.description,
      amount: r.amount,
      createdAt: r.createdAt.toISOString(),
      source: null,
    })),
  ];
  return out.sort(sirala);
}

/**
 * Bekleyenlerin sayısı (zil, Bugün): kapalı ay yoksa sorgu yok. `scope` tek şubeyse o şubenin faturaları ve harcamaları;
 * işletme geneli olanlar yalnız `shared` (İşletme geneli kayıtlar alanı "Tutarla göster"; şube ayrımı 2) iken (Faturalar'ın
 * ve Harcamalar'ın süzgeci); "Tümü"de kutunun hepsi (yabancı para birimli şubeninkiler dahil: sayıdır, para toplamı değil)
 */
export async function heldCounts(db: Reader = getDb(), scope: BranchScope = ALL_BRANCHES, shared = true): Promise<{ invoices: number; expenses: number }> {
  const held = await (tumuMu(scope) ? loadHeldBox(db) : loadHeldRecords(db, undefined, scope, shared));
  return { invoices: held.filter((h) => h.kind === "invoice").length, expenses: held.filter((h) => h.kind === "expense").length };
}

/**
 * Hesap günü kendi tarihinden farklı olan faturalar (id → gün; bekleyen null): kararı olanlar ve kapalı aya tarihli
 * olanlar okunur, küçük bir küme. Stok değerlemesinin partileri bununla taşınır (redateLots)
 */
export async function invoiceAccountDates(db: Reader, p: ClosedPeriods): Promise<Map<number, string | null>> {
  const months = Object.keys(p.months).sort();
  const rows = await db
    .select({ id: s.invoices.id, date: s.invoices.date, createdAt: s.invoices.createdAt, periodDate: s.invoices.periodDate })
    // para-kapsamı: fatura yabancı para birimli şubeye yazılamaz (P3), yalnız hesap günü okunur
    .from(s.invoices)
    .where(months.length ? or(isNotNull(s.invoices.periodDate), and(gte(s.invoices.date, `${months[0]}-01`), lte(s.invoices.date, monthLastDay(months[months.length - 1])))) : isNotNull(s.invoices.periodDate));
  const out = new Map<number, string | null>();
  for (const r of rows) {
    const d = accountDate(r, p);
    if (d !== r.date) out.set(r.id, d);
  }
  return out;
}
