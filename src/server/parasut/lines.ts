import "server-only";

import { and, count, desc, eq, gte, inArray, isNotNull, isNull, like, lte, notInArray, or } from "drizzle-orm";

import { cleanTaxNumber } from "@/app/panel/tedarikciler/logic";
import { accountDate, monthLastDay, type ClosedPeriods } from "@/lib/closed-period";
import { COMMISSION_CATEGORY } from "@/lib/constants";
import { dateTR, money } from "@/lib/format";
import { isKnownCategory } from "@/lib/invoice-categories";
import { todayTR } from "@/lib/reminders";
import { loadPaymentsSince } from "@/server/data/suppliers";
import { accountNs, parasutKey } from "@/lib/parasut/accounts";
import { logActivity } from "@/server/actions/log";
import { closedPeriodsLocked, loadClosedPeriods } from "@/server/closed-period";
import { getDb, schema as s, type DB } from "@/server/db";
import { lockedInvoiceCategories, readInvoiceCategories } from "@/server/invoice-categories";

import { invoiceAccountWhere } from "./accounts";

import { ParasutAuthError, ParasutClient, ParasutDeadlineError, ParasutError } from "./client";
import { afterTransientFailure, orderLineReads, type UblRetries } from "./line-queue";
import { amountChanges, changeWaitsNote, figuresDiffer, lineChange, storedLines, type FigureChange } from "./closed-change";
import { categoryNeedsReview } from "./einvoice";
import { UBL_RETRY_KEY } from "./keys";
import { NO_MATCH_NOTE, recategorizedNote, recategorizeFromLines } from "./mapping";
import { CHANGE_APPLIED, CHANGE_LEADS, CHANGE_SETTLED, CHANGE_WAITS, changeWaits, pendingLead, putChange, sameChangeWaits, settleNote } from "./pending-note";
import { extractUblXml, parseUbl, ublLinesToDrafts, withholdingCorrection, type UblInvoice } from "./ubl";

/**
 * E-fatura kalemleri. İçeri alınmamış (Paraşüt'te gider faturası olmayan) e-faturalardan açılan kayıtların ve
 * İçe aktarılıp e-faturaya bağlanan kayıtların kalemleri UBL belgesinden okunur ve gider faturası kalemleriyle
 * aynı tabloya (parasut_bill_lines) yazılır; hammaddeye bağlı kalemlerden alınan miktar ve fiyat güncellenir
 * (applyProductLinks, eşitlemenin sonunda). Belgesi bir kez okunan fatura (ubl_read_at) yeniden okunmaz; e-fatura
 * değişirse eşitleme alanı boşaltır.
 * Canlı veride 82 gelen e-faturanın 82'sinde kalem toplamı faturayı kuruşu kuruşuna tuttu (20 Eki 2026).
 */

export interface LineReadStats {
  /** Belgesi okunan fatura */
  read: number;
  /** Yazılan kalem */
  lines: number;
  /** Belgesi alınamayan ya da çözülemeyen fatura (bir daha denenmez) */
  failed: number;
  /** KDV hariç tutarı belgeden düzeltilen fatura (tevkifatlı) */
  corrected: number;
  /** Tedarikçi vergi nosu belgedeki satıcı kimliğinden yazılan fatura */
  taxFilled: number;
  /**
   * Kaydın ayı kapalı, belge kayıttan farklı: yazılmadı, kayda not düşüldü; ay açılınca okunur (docs/DONEM-KAPANISI.md §2)
   */
  held: number;
  /** Sırada kalan (kapalı ayda bekleyenler hariç) */
  remaining: number;
  /**
   * Kalemi değişen aylar, kayıtların sayıldığı ay; kapalı ay girmez, karar bekleyen kaydınki de (hiçbir ayda sayılmaz).
   * Ürün bağlantılarının uygulanması (applyProductLinks: fiyat önerisi, alınan miktar, E-07 işareti) bununla değil
   * `read` ile tetiklenir: karar bekleyen kaydın okunan kalemleri de işaretlenmeli
   */
  months: string[];
  /** Paraşüt yavaş/erişilemez olduğu için yarıda bırakıldıysa nedeni */
  stoppedBy: string | null;
}

/**
 * Kalemi okunacak kayıtlar: e-faturaya bağlı, kendi kalemleri olan gider faturası olmayan, henüz okunmamış. Hesabın
 * belgesi yalnız o hesabın istemcisiyle alınır (şube başına Paraşüt hesabı): öbür hesabın e-faturası sorulmaz
 */
const pendingWhere = (account: string) => and(isNotNull(s.invoices.eInvoiceId), isNull(s.invoices.externalId), isNull(s.invoices.ublReadAt), invoiceAccountWhere(account));

/**
 * Kapalı ayda bekleyen okumalar (docs/DONEM-KAPANISI.md §2): kaydın sayıldığı ay kapalı ve notunda sonuçlanmamış bir
 * bekleyen değişiklik var: belgedeki kalemler kayıttan farklı çıktığı için okumanın kendi notu ("E-fatura belgesindeki
 * kalemler kayıttan farklı …") ya da eşitlemenin öbür yolunun notu (tevkifatlı KDV, e-fatura değişikliği; okuma onun
 * sözünü ezmez, readEInvoiceLines). Belge ay açılana ya da söz sonuçlanana dek yeniden istenmez, sıranın önünü tıkamaz,
 * "sırada" sayılmaz. Kapalı ay yoksa sorgu yok; varsa yalnız kapalı aylara tarihli ya da kararı olan, notunda bekleyen
 * değişiklik geçen kayıtlar okunur (küçük bir küme)
 */
async function parkedLineReads(db: DB, account: string, p: ClosedPeriods): Promise<number[]> {
  const months = Object.keys(p.months).sort();
  if (!months.length) return [];
  const rows = await db
    .select({ id: s.invoices.id, date: s.invoices.date, createdAt: s.invoices.createdAt, periodDate: s.invoices.periodDate, note: s.invoices.note })
    .from(s.invoices)
    .where(
      and(
        pendingWhere(account),
        like(s.invoices.note, `%${CHANGE_WAITS}%`),
        or(isNotNull(s.invoices.periodDate), and(gte(s.invoices.date, `${months[0]}-01`), lte(s.invoices.date, monthLastDay(months[months.length - 1])))),
      ),
    );
  return rows
    .filter((r) => {
      const month = accountDate(r, p)?.slice(0, 7);
      return Boolean(month && p.months[month]) && changeWaits(r.note);
    })
    .map((r) => r.id);
}

/** Okunacak kayıtlar, kapalı ayda bekleyenler (parkedLineReads) hariç */
const readableWhere = (account: string, parked: number[]) => (parked.length ? and(pendingWhere(account), notInArray(s.invoices.id, parked)) : pendingWhere(account));

export async function pendingLineReads(account: string): Promise<number> {
  const db = getDb();
  const parked = await parkedLineReads(db, account, await loadClosedPeriods(db));
  const [{ n }] = await db.select({ n: count() }).from(s.invoices).where(readableWhere(account, parked));
  return n;
}

/**
 * Bir sonraki denemede düzelebilecek hata (Paraşüt yavaş, oturum, hız sınırı): fatura işaretlenmez, UBL_MAX_TRIES
 * denemeye kadar sonraki turlarda yeniden denenir
 */
function transient(e: unknown): boolean {
  if (e instanceof ParasutError) return e.status === 0 || e.status === 401 || e.status === 403 || e.status === 429 || e.status >= 500;
  return false;
}

function appendNote(note: string | null, add: string): string {
  if (note?.includes(add)) return note;
  return note ? `${note} · ${add}` : add;
}

/** Okunan kaydın belgeyle değişebilecek alanları (satır kilidiyle yeniden okunur) */
const readColumns = {
  id: s.invoices.id,
  eInvoiceId: s.invoices.eInvoiceId,
  externalId: s.invoices.externalId,
  ublReadAt: s.invoices.ublReadAt,
  supplier: s.invoices.supplier,
  invoiceNo: s.invoices.invoiceNo,
  date: s.invoices.date,
  createdAt: s.invoices.createdAt,
  periodDate: s.invoices.periodDate,
  dueDate: s.invoices.dueDate,
  unpaid: s.invoices.unpaid,
  paidAt: s.invoices.paidAt,
  paymentRequestedAt: s.invoices.paymentRequestedAt,
  parasutUnpaid: s.invoices.parasutUnpaid,
  origin: s.invoices.origin,
  amount: s.invoices.amount,
  discount: s.invoices.discount,
  vat: s.invoices.vat,
  payable: s.invoices.payable,
  note: s.invoices.note,
  category: s.invoices.category,
  needsReview: s.invoices.needsReview,
  supplierTaxNumber: s.invoices.supplierTaxNumber,
};

/** Açık bir veritabanı işlemi */
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Kayıt, satır kilidiyle (okuma ile yazım arasında kayda karar verilemesin, not değişmesin) */
const lockedRow = (tx: Tx, id: number) => tx.select(readColumns).from(s.invoices).where(eq(s.invoices.id, id)).for("update");

type ReadRow = Awaited<ReturnType<typeof lockedRow>>[number];

/** Belgenin kayda yazdıkları (`patch`) ve kalemlerden yeniden seçilen kategori (`recat`) */
type ReadPlan = { patch: Partial<typeof s.invoices.$inferInsert>; recat: ReturnType<typeof recategorizeFromLines> };

/**
 * Kayda belgeden yazılacaklar. Ödeme (vade) tarihi boş vadeye yazılır; satıcının vergi kimliği boş numarayı doldurur;
 * geçmişi yeniden alırken "ödendi" açılmış, vadesi gelmemiş e-fatura ödenmedi olur; tevkifat KDV hariç tutara geri eklenir;
 * kalemsiz açılıp "eşleşme yok" kalan kaydın kategorisi kalem adlarıyla yeniden denenir
 */
function planRead(
  row: ReadRow,
  inv: UblInvoice,
  drafts: ReturnType<typeof ublLinesToDrafts>,
  ctx: { today: string; since: string; rules: Parameters<typeof recategorizeFromLines>[2]; categories: Parameters<typeof recategorizeFromLines>[3] },
): ReadPlan {
  const { today, since } = ctx;
  const patch: Partial<typeof s.invoices.$inferInsert> = { ublReadAt: new Date() };
  let note = row.note;
  // Ödeme (vade, valör) tarihi boş vadeye yazılır; ödenmemiş fatura vadesiyle Ödemeler & hatırlatıcılar'a düşer
  if (!row.dueDate && inv.dueDate) patch.dueDate = inv.dueDate;
  // Satıcının belgedeki kimliği (VKN / TCKN) yalnız boş numarayı doldurur: e-fatura listesindeki numara (from_vkn)
  // eşitlemede zaten yazılır; ikisi farklıysa her eşitlemede birbirini ezmesin
  const tax = row.supplierTaxNumber ? null : cleanTaxNumber(inv.supplierTaxId);
  if (tax) patch.supplierTaxNumber = tax;
  // Geçmişi yeniden alırken ödeme bilgisi olmadan "ödendi" açılan e-fatura (newInvoicePayment; Paraşüt'te ödeme kaydı
  // yok: parasutUnpaid boş; peşin kartınınki ödeme günüyle açılır) vadesi gelmemişse ödenmedi olur
  const reopen =
    row.origin === "parasut" &&
    row.parasutUnpaid === null &&
    row.date < since &&
    !row.unpaid &&
    !row.paidAt &&
    !row.dueDate &&
    !inv.cashOnDelivery &&
    inv.dueDate !== null &&
    inv.dueDate >= today;
  if (reopen) {
    patch.unpaid = true;
    note = appendNote(note, `vade e-faturadan: ${dateTR(inv.dueDate!)}`);
  }
  // Tutar e-fatura listesinden geldiyse ("ödenecek − KDV") tevkifat geri eklenir: tevkifatlı faturada liste
  // tedarikçiye ödenecek tutarı verir, maliyet eksik kalır. ÖİV/ÖTV maliyette kalır; elle değiştirilmiş tutara
  // dokunulmaz (withholdingCorrection).
  const fix = withholdingCorrection(row, inv);
  if (fix) {
    patch.amount = fix.amount;
    if (fix.vat !== null) patch.vat = fix.vat;
    note = appendNote(
      (note ?? "").replace(" · tevkifatlı: tutarı kontrol edin", "").replace("tevkifatlı: tutarı kontrol edin", "") || null,
      `tevkifatlı: KDV hariç tutar e-fatura belgesinden (önce ${money(fix.was)})`,
    );
  }
  if (!inv.linesMatch) note = appendNote(note, "kalemlerin toplamı faturayı tutmuyor; kalem fiyatlarını kontrol edin");
  // Kalemsiz açılıp "eşleşme yok" kalan kayıt: kategori kalem adlarıyla (kural, ipucu) yeniden denenir; kayıt
  // kontrol bekleyen kalır
  const recat = recategorizeFromLines({ ...row, note }, drafts, ctx.rules, ctx.categories);
  if (recat) {
    if (recat.category !== row.category) patch.category = recat.category;
    note = recat.note;
    // Kalemlerden güvenilir kuralla komisyon çıktı: komisyon hakedişten düşülür, eşitlemedeki gibi ödendi gelir
    const commission = recat.category === COMMISSION_CATEGORY && !categoryNeedsReview(recat.reason);
    if (commission && row.date >= since && (row.unpaid || patch.unpaid) && !row.paidAt && !row.paymentRequestedAt) {
      patch.unpaid = false;
      patch.paidAt = row.date;
    }
  }
  if (note !== row.note) patch.note = note;
  return { patch, recat };
}

/**
 * Okumanın kaydın sayıldığı ayın rakamına giren farkları: kalemler (FIFO partileri, alınan miktar), tevkifatın düzelttiği
 * KDV hariç tutar ve KDV, kalemlerden seçilen kategori
 */
async function readChanges(tx: Tx, row: ReadRow, plan: ReadPlan, drafts: ReturnType<typeof ublLinesToDrafts>): Promise<FigureChange> {
  const { patch } = plan;
  const amounts = patch.amount !== undefined ? amountChanges(row, { ...row, amount: patch.amount, vat: patch.vat ?? row.vat }) : [];
  if (patch.category !== undefined && patch.category !== row.category) amounts.push(`kategori ${row.category} → ${patch.category}`);
  return { amounts, lines: lineChange(await storedLines(tx, row.id), drafts) };
}

type ReadOutcome =
  /** Kayıt okuma sürerken silindi, başka bir okuma yazdı ya da bağı değişti: bu turda bir şey yazılmadı */
  | { kind: "gone" }
  /** Kaydın ayı kapalı, belge kayıttan farklı: yazılmadı, not düşüldü (`log`: işlem geçmişine ilk kez) */
  | { kind: "held"; record: string; log: ((record: string) => string) | null }
  | { kind: "read"; corrected: boolean; taxFilled: boolean; month: string | null };

/**
 * Sıradaki faturaların (en yeni önce; geçici hatayla alınamamış olanlar sonda) UBL kalemlerini okur ve yazar. `until`
 * (epoch ms) geçilince bırakır; kalanı sonraki eşitleme sürdürür. Belgedeki ödeme (vade) tarihi boş vadeye yazılır;
 * ödeme durumuna dokunulmaz (ödendiğini kullanıcı işaretler). Tek ayrık durum: takip başlamadan önceki tarihli,
 * geçmişi yeniden alırken "ödendi" açılmış e-fatura vadesi henüz gelmemişse ödenmedi olur.
 *
 * Kapalı ay (docs/DONEM-KAPANISI.md §2; sahibin kararı "kilitlenir, onaya düşer"): kaydın sayıldığı ay kapalıysa ve
 * belge kaydın kalemlerini, tevkifatla KDV hariç tutarını ya da kategorisini değiştirecekse hiçbiri yazılmaz, kayıt
 * okunmamış kalır (ublReadAt boş). Kayda not düşülür ("E-fatura belgesindeki kalemler kayıttan farklı (…)"), kontrol
 * bekler, işlem geçmişine bir kez yazılır; belge ay açılana dek yeniden istenmez (parkedLineReads). Ay açılınca okuma
 * yazar, not "yazıldı" der (sözün başı elle silinmişse de); belge artık alınamazsa (404) "kalmadı" der. Notta eşitlemenin öbür yolunun bekleyen değişikliği varsa (tevkifatlı KDV, e-fatura
 * değişikliği) okuma onun sözünü ezmez, ayrıca not düşmez; kayıt söz sonuçlanana ya da ay açılana dek okunmaz. Belge
 * kayıttan farklı değilse ay kapalıyken de okunur (ayın rakamı değişmez). Kapanıştan
 * sonra düşmüş, karar bekleyen kayıt hiçbir hesapta olmadığı için kilitli değildir. Kilit sırası: kapalı ay, kategori
 * listesi, kaydın satırı (src/server/invoice-categories.ts)
 */
export async function readEInvoiceLines(client: ParasutClient, opts: { until: number; limit?: number }): Promise<LineReadStats> {
  const db = getDb();
  const stats: LineReadStats = { read: 0, lines: 0, failed: 0, corrected: 0, taxFilled: 0, held: 0, remaining: 0, months: [], stoppedBy: null };
  const today = todayTR();
  const months = new Set<string>();
  const parked = await parkedLineReads(db, client.account, await loadClosedPeriods(db));
  const rows = await db
    .select({ id: s.invoices.id, eInvoiceId: s.invoices.eInvoiceId, supplier: s.invoices.supplier })
    .from(s.invoices)
    .where(readableWhere(client.account, parked))
    .orderBy(desc(s.invoices.date), desc(s.invoices.id))
    .limit(opts.limit ?? 500);
  // Belgesi geçici bir hatayla alınamayan faturaların deneme sayısı (line-queue.ts), hesap başına
  const retryKey = parasutKey(UBL_RETRY_KEY, client.account);
  const [retryRow] = rows.length ? await db.select().from(s.integrationState).where(eq(s.integrationState.key, retryKey)).limit(1) : [];
  const stored = (retryRow?.value as UblRetries | undefined) ?? {};
  // Sıradan çıkmış (okunmuş, silinmiş) faturaların sayısı tutulmaz; kapalı ayda bekleyenlerinki ay açılınca sürer
  const queued = new Set([...rows.map((r) => r.id), ...parked]);
  const retries: UblRetries = Object.fromEntries(Object.keys(stored).filter((id) => stored[id] && queued.has(Number(id))).map((id) => [id, stored[id]]));
  let retriesDirty = Object.keys(retries).length !== Object.keys(stored).length;
  const rules = rows.length ? await db.select().from(s.parasutCategoryRules) : [];
  const categories = rows.length ? await readInvoiceCategories(db) : [];
  const since = rows.length ? await loadPaymentsSince(client.account) : "";

  let streak = 0;
  for (const row of orderLineReads(rows, retries)) {
    if (Date.now() > opts.until) break;
    let inv: UblInvoice | null = null;
    try {
      // 404/204: Paraşüt belgeyi vermedi; fatura okunmuş sayılır
      const file = await client.getBytes(`e_invoices/${encodeURIComponent(row.eInvoiceId!)}/signed_ubl`);
      if (file) inv = parseUbl(extractUblXml(file.bytes));
    } catch (e) {
      if (e instanceof ParasutDeadlineError) break;
      if (transient(e)) {
        stats.stoppedBy = (e as Error).message;
        // Tek bir belgenin kalıcı hatası (ör. hep 500) sıradakileri bekletmesin: fatura bu turda atlanır ve sonraki
        // turlarda sona alınır; art arda iki hata ya da oturum hatası Paraşüt'ün kendisinde sorun demek, bırakılır
        const auth = e instanceof ParasutAuthError || (e as ParasutError).status === 401;
        const next = afterTransientFailure(retries[row.id] ?? 0, streak, auth);
        if (next !== "give-up") {
          if (!auth) {
            retries[row.id] = (retries[row.id] ?? 0) + 1;
            retriesDirty = true;
          }
          if (next === "stop") break;
          streak++;
          continue;
        }
      }
      console.error("E-fatura kalemleri", row.eInvoiceId, e);
    }
    streak = 0;
    if (retries[row.id]) {
      delete retries[row.id];
      retriesDirty = true;
    }

    if (!inv) {
      // Okumanın bekleyen sözü (kapalı ayda belge kayıttan farklıydı, ay açıldı) belge alınamayınca "kalmadı" der: kalemler
      // artık yazılmayacak, not "ayı açın" demeyi sürdürmesin
      await db.transaction(async (tx) => {
        const [rec] = await lockedRow(tx, row.id);
        if (!rec) return;
        const settle = changeWaits(rec.note) && pendingLead(rec.note) === CHANGE_LEADS.eInvoiceLines ? { note: settleNote(rec.note, CHANGE_SETTLED) } : {};
        await tx.update(s.invoices).set({ ublReadAt: new Date(), ...settle }).where(eq(s.invoices.id, rec.id));
      });
      stats.failed++;
      continue;
    }

    // Kalem kimliği hesap önekli (ubl:marina:…; varsayılan hesapta eski biçim): iki firmanın e-fatura kimliği çakışmasın
    const drafts = ublLinesToDrafts(inv, `${accountNs(client.account)}${row.eInvoiceId!}`, row.supplier);

    const outcome = await db.transaction(async (tx): Promise<ReadOutcome> => {
      const p = await closedPeriodsLocked(tx);
      const known = await lockedInvoiceCategories(tx);
      const [rec] = await lockedRow(tx, row.id);
      if (!rec || rec.ublReadAt || rec.externalId || rec.eInvoiceId !== row.eInvoiceId) return { kind: "gone" };
      const plan = planRead(rec, inv, drafts, { today, since, rules, categories });
      const { patch, recat } = plan;
      // Kalemlerden seçilen kategori okuma sürerken silindiyse kayıt eski kategorisinde ve "eşleşme yok" notuyla kalır
      if (recat && patch.category !== undefined && !isKnownCategory(known, patch.category)) {
        delete patch.category;
        patch.note = patch.note?.replace(recategorizedNote(recat.reason), NO_MATCH_NOTE);
      }
      const counted = accountDate(rec, p)?.slice(0, 7) ?? null;
      const closed = counted && p.months[counted] ? counted : null;
      const from = pendingLead(rec.note);
      const waits = changeWaits(rec.note) && from === CHANGE_LEADS.eInvoiceLines;
      // Başı elle silinmiş bekleyen söz de açık ayda okuma yazınca sonuçlanır (KDV yolundaki gibi)
      const own = waits || (changeWaits(rec.note) && from === null && !closed);
      const change = closed || own ? await readChanges(tx, rec, plan, drafts) : null;
      if (closed && change && figuresDiffer(change)) {
        const record = `${rec.supplier} · ${rec.invoiceNo ?? rec.date}`;
        // Eşitlemenin öbür yolunun bekleyen değişikliği notta (tevkifatlı KDV, e-fatura değişikliği; başı elle silinmiş söz
        // de): kayıt zaten bekliyor ve kontrolde. Okuma onun sözünü ezmez, not, kontrol, işlem geçmişi yazmaz; yoksa iki yol
        // tek söz yeri için her eşitlemede birbirinin notunu değiştirirdi (bağlanış ile KDV yolundaki gibi ayrıca not düşülmez)
        if (changeWaits(rec.note) && !waits) return { kind: "held", record, log: null };
        const held = changeWaitsNote(CHANGE_LEADS.eInvoiceLines, { ...change, months: [closed] });
        // Aynı bekleyen değişiklik (notun son bekleyen değişikliği bu): yeniden not, kontrol, işlem geçmişi yok
        if (sameChangeWaits(rec.note, held.core)) return { kind: "held", record, log: null };
        await tx
          .update(s.invoices)
          .set({ note: putChange(rec.note, held.add), needsReview: true })
          .where(eq(s.invoices.id, rec.id));
        return { kind: "held", record, log: held.log };
      }
      // Kapalı ayda bekleyen okuma yazılıyor (ay açıldı) ya da belge artık kayıttan farklı değil
      if (own) patch.note = settleNote(patch.note ?? rec.note, change && figuresDiffer(change) ? CHANGE_APPLIED : CHANGE_SETTLED);
      await tx.delete(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, rec.id));
      if (drafts.length) {
        // Aynı e-fatura başka bir kayda bağlıyken yazılmış kalemler varsa kopya kalmasın
        await tx.delete(s.parasutBillLines).where(inArray(s.parasutBillLines.externalId, drafts.map((d) => d.externalId)));
        await tx.insert(s.parasutBillLines).values(drafts.map((d) => ({ ...d, invoiceId: rec.id })));
      }
      await tx.update(s.invoices).set(patch).where(eq(s.invoices.id, rec.id));
      // Kalemi değişen ay: kaydın sayıldığı ay, kapalı değilse (bekleyen kayıt hiçbir ayda sayılmaz)
      return { kind: "read", corrected: patch.amount !== undefined, taxFilled: patch.supplierTaxNumber !== undefined, month: counted && !closed ? counted : null };
    });
    if (outcome.kind === "gone") continue;
    if (outcome.kind === "held") {
      stats.held++;
      if (outcome.log) await logActivity(null, "Sistem · Kapalı aydaki fatura korundu", outcome.log(outcome.record));
      continue;
    }
    if (outcome.corrected) stats.corrected++;
    if (outcome.taxFilled) stats.taxFilled++;
    if (outcome.month) months.add(outcome.month);
    stats.read++;
    stats.lines += drafts.length;
  }
  if (retriesDirty) {
    await db
      .insert(s.integrationState)
      .values({ key: retryKey, value: retries })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value: retries, updatedAt: new Date() } });
  }
  stats.months = [...months];
  stats.remaining = await pendingLineReads(client.account);
  return stats;
}
