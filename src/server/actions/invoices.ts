"use server";

import { and, desc, eq, inArray, notExists, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import {
  alsoIgnoredOf,
  amountsChanged,
  DELETED_BILLS_KEY,
  DELETED_BILLS_LIMIT,
  isParasutLinked,
  joinTR,
  LOCKED_LABELS,
  lockedChanges,
  parasutKeysOf,
  splitSupplier,
  type LockedField,
} from "@/app/panel/faturalar/rules";
import { cleanTaxNumber, methodLabel, PAYMENT_METHOD_VALUES } from "@/app/panel/tedarikciler/logic";
import { BRANCH_ID_MAX } from "@/lib/branches";
import { debtLabel, invoiceLabel, payableFloorProblem } from "@/lib/cari/account";
import { round2 } from "@/lib/cari/balance";
import { linkedInvoiceProblem, linkedInvoiceRefusal } from "@/lib/cari/match";
import { dilli, ikiDilde, zMetin } from "@/lib/dil/hata";
import { sniffMime } from "@/lib/documents";
import { kararHata } from "@/lib/karar-hata-metin";
import { dateTR, tl } from "@/lib/format";
import { invoiceBranchCols, invoiceBranchError, invoiceBranchLabel, invoiceBranchValue, supplierDefaultValue, tlFaturaSubesi } from "@/lib/invoice-branch";
import { categoryName, isKnownCategory, type InvoiceCategories } from "@/lib/invoice-categories";
import { crossesSeparate, separateMoveMonths } from "@/lib/invoice-linking";
import { parseBillKey, qualifyBillKey } from "@/lib/parasut/accounts";
import { addDays, todayTR } from "@/lib/reminders";
import { requireAdmin } from "@/server/auth/dal";
import { currentExpenseBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import {
  assertNotCovered,
  cardResolver,
  creditFirstForInvoices,
  dropAllocations,
  ledgerBaseForNew,
  reattachInvoiceLinks,
  releaseInvoiceLinks,
  resettleInvoices,
  type CreditUse,
  type InvoiceLinks,
} from "@/server/cari/settle";
import { lockCashOut } from "@/server/cash-outs/write";
import { loadHandledCashOuts, loadPendingCashOutInvoices, updateHandledCashOuts, type PendingCashOutInvoice } from "@/server/data/cash-out-invoices";
import { forgetPaid, rememberPaid } from "@/server/data/recent-paid";
import { kapsamKayitlariKapisi, kapsamYazimKapisi, satirGorunur } from "@/server/kapsam-kosulu";
import { acceptedStockOnly, flagStockOnlyInvoices, stockOnlyIds, updateAcceptedStockOnly } from "@/server/data/stock-only-invoices";
import { assertPeriodOpen } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";
import { storeUpload } from "@/server/documents";
import { assertInvoiceCategories, lockedInvoiceCategories } from "@/server/invoice-categories";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { paraAcikOlmali } from "@/server/ekran-tipi";
import { paraKaydiKilidi } from "@/server/para";
import { invoiceAccountOf, invoiceAccountWhere } from "@/server/parasut/accounts";
import { findSameInvoiceNo, invoiceNoKey } from "@/server/parasut/mapping";
import { applyProductLinks, IGNORE_KEY } from "@/server/parasut/sync";
import { readPhoto } from "@/server/storage/photos";

import { logActivity } from "./log";
import { attempt, UserError, zClientKey, zDate, zOptText, zSignedAmount, zText } from "./util";
import { INVOICE_SOURCES, type InvoiceSource } from "@/lib/import-labels";

const zId = z.number().int().positive();
/** Kategorinin anahtarı; listede olduğu yazımın işleminde lockedInvoiceCategories ile denetlenir (liste tabloda) */
const zCategory = z.string({ message: "Kategori seçin" }).min(1, "Kategori seçin");

const invoiceSchema = z.object({
  id: zId.nullable(),
  date: zDate,
  supplier: zText("Tedarikçi", 120),
  description: zOptText(200),
  invoiceNo: zOptText(60),
  category: zCategory,
  // Eksi tutar iade faturasında olağan; Aylık harcamalar'daki gibi en çok ±100.000.000 ₺ (FC-06)
  amount: zSignedAmount,
  discount: z.number().finite().min(0).max(100_000_000, "Tutar çok büyük"),
  payable: zSignedAmount,
  unpaid: z.boolean(),
  note: zOptText(1000),
  /** Vade; gönderilmezse değişmez */
  dueDate: zDate.nullable().optional(),
  /** Ödeme günü (ödendi faturada; null: bilinmiyor); gönderilmezse ödenmemişten ödendiye geçerken bugün, yoksa değişmez */
  paidAt: zDate.nullable().optional(),
  /**
   * Yeni fatura kasadan faturalı bir alımdan açılıyor (denetim E-42, Faturalar › Kontrol › "Faturalar'a ekle"): satır
   * bekleyen listeden kalkar, fişin fotoğrafı faturanın belgesi olur, ödendiyse ödeme şekli nakit
   */
  cashOutId: zId.nullable().optional(),
  /**
   * Yeni faturanın anahtarı (Fatura ekle penceresinin ürettiği UUID; "Kaydet, yenisini ekle"de yenilenir): aynı anahtarla
   * eklenmiş fatura varsa yenisi açılmaz, o döner (denetim UI-03: Ctrl+Enter'a ikinci basış)
   */
  clientKey: zClientKey,
  /** Aynı tedarikçinin aynı numaralı faturası var dendi, kullanıcı "Yine de ekle" dedi (denetim UI-02) */
  sameNoOk: z.boolean().optional(),
  /**
   * Faturanın şubesi: şube kimliği, "isletme" ya da null (seçilmedi). Gönderilmezse düzenlemede değişmez, yeni faturada
   * tedarikçi kartının varsayılanı (yoksa seçilmemiş; docs/SUBE.md › Faturanın şubesi)
   */
  branch: z.string().max(BRANCH_ID_MAX).nullable().optional(),
});

/** Kasadan açılan faturanın satırı artık beklemiyor */
const CASH_OUT_GONE = "Bu kasa satırı artık beklemiyor (faturası geldi, Aylık harcamalar'a yazıldı ya da listeden çıkarıldı); fatura eklenmedi. Sayfayı yenileyin.";

/** Yeni elle faturayla aynı tedarikçi ve numarayı taşıyan kayıt (pencere "Yine de ekle" diye sorar) */
export type SameNumberInvoice = { id: number; supplier: string; date: string; invoiceNo: string | null; payable: number; source: InvoiceSource };

/**
 * Aynı tedarikçinin aynı numaralı faturası (UI-02; mapping.ts findSameInvoiceNo): numara ayraçsız ve büyük harfle,
 * tedarikçi adla ya da Tedarikçiler kartıyla. Önce numarası tutan kayıtlar okunur; kart çözümü yalnız onlar varsa
 */
async function sameNumberInvoice(supplier: string, invoiceNo: string | null): Promise<SameNumberInvoice | null> {
  const no = invoiceNoKey(invoiceNo);
  if (!no) return null;
  const db = getDb();
  const rows = await db
    .select({
      id: s.invoices.id,
      supplier: s.invoices.supplier,
      supplierTaxNumber: s.invoices.supplierTaxNumber,
      date: s.invoices.date,
      invoiceNo: s.invoices.invoiceNo,
      payable: s.invoices.payable,
      source: s.invoices.source,
      branchId: s.invoices.branchId,
    })
    .from(s.invoices)
    .where(sql`upper(regexp_replace(${s.invoices.invoiceNo}, '[^A-Za-z0-9]', '', 'g')) = ${no}`)
    .orderBy(desc(s.invoices.date), desc(s.invoices.id));
  // Şubelerle sınırlı yöneticiye öbür şubenin faturası (tutarı, günü) söylenmez
  const gorunen = rows.filter((r) => satirGorunur(r.branchId));
  if (!gorunen.length) return null;
  const twin = findSameInvoiceNo({ supplier, invoiceNo }, gorunen, await cardResolver(db));
  return twin ? { id: twin.id, supplier: twin.supplier, date: twin.date, invoiceNo: twin.invoiceNo, payable: twin.payable, source: twin.source } : null;
}

/**
 * Kafe içi ↔ kafe dışı (karaoke box, ortak hesabı) geçen faturalardan kalemi okunmuş olan varsa alınan miktar (ve bağlı
 * fiyat) yeniden hesaplanır: applyProductLinks kafe dışı kalemleri saymaz, eşitleme de kategorisi değişen faturaya
 * dönmez. Silme ve geri almadaki gibi; applyProductLinks bütün ayları yazar (taşınan faturanın bekleyen önerisi
 * geçersiz kalınca eski ayların faturaları da yeniden sayılır).
 */
async function recomputeSeparateMoves(cats: InvoiceCategories, moves: { id: number; date: string; from: string; to: string }[]) {
  const crossed = moves.filter((m) => crossesSeparate(cats, m.from, m.to));
  if (!crossed.length) return;
  const withLines = await getDb()
    .selectDistinct({ id: s.parasutBillLines.invoiceId })
    .from(s.parasutBillLines)
    .where(inArray(s.parasutBillLines.invoiceId, crossed.map((m) => m.id)));
  const months = separateMoveMonths(cats, crossed, new Set(withLines.map((r) => r.id)));
  if (months.length) await applyProductLinks();
}

/**
 * saveInvoice'ın yanıtının varsayılanları. Yeni satır açılmadıysa: `repeated` (aynı anahtarla eklenmiş fatura döndü,
 * UI-03) ya da `duplicate` (aynı tedarikçinin aynı numaralı faturası var, fatura eklenmedi, `id` 0; UI-02)
 */
const blankResult = {
  id: 0,
  kept: [] as LockedField[],
  message: null as string | null,
  credit: { used: 0, closed: 0 },
  stockOnly: false,
  cashOut: null as { document: boolean | null } | null,
  repeated: false,
  /** Tekrarda kayıtlı faturanın tedarikçisi ve ödenecek tutarı: formda sonradan yapılan düzeltme uygulanmaz, pencere bunu söyler */
  repeatedRow: null as { supplier: string; payable: number } | null,
  duplicate: null as SameNumberInvoice | null,
};

/**
 * Faturayı ekler ya da günceller. Paraşüt'e bağlı faturada tarih, fatura no ve tutarlar yazılmaz: eşitleme onları
 * her çalışmada Paraşüt'ten yeniden yazar (bkz. rules.ts PARASUT_LOCKED_FIELDS). Formdan farklı değer geldiyse
 * (eski açık pencere) `kept` ile bildirilir, sessizce yutulmaz. Yeni faturada aynı anahtarın tekrarı var olanı döner
 * (`repeated`), aynı tedarikçinin aynı numaralı faturası varsa ve `sameNoOk` yoksa fatura eklenmez (`duplicate`).
 */
export async function saveInvoice(input: z.input<typeof invoiceSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const { id, paidAt, cashOutId, clientKey, sameNoOk, branch, ...data } = invoiceSchema.parse(input);
    if (paidAt && paidAt > addDays(todayTR(), 1)) throw new UserError(dilli(kararHata, (m) => m.odemeGunuIleride));
    const db = getDb();
    // Şubelerle sınırlı yönetici (docs/ROLLER.md): fatura ve açılacağı kasa satırı onun şubelerinden; yazılacağı şube de
    // (işletme geneli ve seçilmemiş yalnız bütün Türk lirası şubeleri onunsa)
    await kapsamKayitlariKapisi(db, s.invoices, [id], me);
    await kapsamKayitlariKapisi(db, s.cashOuts, [cashOutId], me);
    if (branch !== undefined) kapsamYazimKapisi(invoiceBranchCols(branch).branchId, me);
    // Erken ret; kesin denetim yazımın işleminde, silmeyle sıraya girerek (lockedInvoiceCategories)
    const cats = await assertInvoiceCategories(db, [data.category]);
    if (branch !== undefined) {
      const error = invoiceBranchError(branch, await listBranches());
      if (error) throw new UserError(error);
    }
    // İşletme geneli kayıt Türk lirasıdır (P3; src/lib/ekran-para.ts): para birimi Türk lirası olmayan şube seçiliyken ya
    // da kayıt öyle bir şubeye bağlanırken yazılmaz
    await paraAcikOlmali("/panel/faturalar");
    if (branch) await paraAcikOlmali("/panel/faturalar", branch);
    const none: CreditUse = { allocationIds: [], used: new Map(), closed: [] };
    if (!id) {
      // Aynı anahtarla eklenmiş fatura (UI-03; kısayola ikinci basış, yanıtı yolda kalan isteğin tekrarı): yenisi
      // açılmaz, o döner. Numara denetiminden önce: tekrar kendi faturasını "aynı numaralı" bulmasın
      const repeat = (row: { id: number; supplier: string; payable: number }) => ({ ...blankResult, id: row.id, repeated: true, repeatedRow: { supplier: row.supplier, payable: row.payable } });
      const byKey = async (tx: Pick<typeof db, "select"> = db) =>
        clientKey ? ((await tx.select({ id: s.invoices.id, supplier: s.invoices.supplier, payable: s.invoices.payable }).from(s.invoices).where(eq(s.invoices.clientKey, clientKey)).limit(1))[0] ?? null) : null;
      const prior = await byKey();
      if (prior) return repeat(prior);
      // Aynı tedarikçinin aynı numaralı faturası (UI-02): eşitlemeden sonra elle girilen kâğıt fatura ya da iki kişinin
      // girdiği aynı fatura alımı, borcu ve KDV indirimini iki kez sayardı. Kayıt açılmaz, pencere sorar; "Yine de ekle"
      // (sameNoOk) bilerek ekler
      if (!sameNoOk && invoiceNoKey(data.invoiceNo)) {
        // Kasadan açılan faturada önce satırın hâlâ beklediği (kilitsiz; işlemde yeniden denetlenir): faturası gelmiş ya
        // da kapanmış satır "aynı numaralı fatura var" diye sorulmaz, açılamaz
        if (cashOutId && !(await loadPendingCashOutInvoices(db, { ids: [cashOutId] })).length) throw new UserError(CASH_OUT_GONE);
        const twin = await sameNumberInvoice(data.supplier, data.invoiceNo);
        if (twin) return { ...blankResult, duplicate: twin };
      }
      // Cari takipteki kartın yeni faturası panelde sayılır (taban 0; src/lib/cari/balance.ts)
      const ledgerBase = await ledgerBaseForNew(data.supplier, null);
      // Şube: pencerenin seçimi; gönderilmediyse (eski sekme, asistan) tedarikçi kartının varsayılanı
      let branchCols = invoiceBranchCols(branch !== undefined ? branch : await supplierDefaultFor(data.supplier));
      // Şubelerle sınırlı yöneticinin tek şubeli formu şube sormaz: fatura seçili şubesine (birden çoksa sorulur), seçilmemişe düşmez
      if (branch === undefined && !satirGorunur(branchCols.branchId, me)) branchCols = invoiceBranchCols(await currentExpenseBranch());
      kapsamYazimKapisi(branchCols.branchId, me);
      // Faturanın şubesi kilitli (K-05): şubenin ilk para kaydı para birimi değişikliğiyle yarışmasın. Pencerenin seçtiği şube
      // kapıdan geçti (Türk lirası); tedarikçi kartının varsayılanı kapıya girmez, yalnız kilitlenir (davranış bugünkü gibi)
      const kilitBirimi = branch ? ANA_PARA_BIRIMI : null;
      let fromCash: PendingCashOutInvoice | null = null;
      let row: { id: number };
      let credit = none;
      if (cashOutId) {
        // Kasadan faturalı alımdan açılıyor (E-42): satır hâlâ bekliyor olmalı (arada Aylık harcamalar'a yazıldıysa ya da
        // faturası geldiyse alım iki kez sayılırdı). Satır kilitlenir; denetim, fatura ve satırın kapanması tek işlemde
        // (FC-04): aynı anda gelen ikinci istek (iki sekme, "Aylık harcamalar'a yaz") bekler, sonra satırı kapanmış görür.
        // Kasadan ödenmiş alımın faturası hesaptaki parayı kullanmaz (inceleme D3): parası kasadan çıktı, avans bir
        // sonraki faturanındır. Ödendiyse ödeme şekli nakit, günü pencerenin (kasanın günü)
        const out = await db.transaction(async (tx) => {
          await paraKaydiKilidi(tx, kilitBirimi, branchCols.branchId);
          await lockedInvoiceCategories(tx, [data.category]);
          await lockCashOut(tx, cashOutId);
          // Aynı anahtarla bekleyen ikinci istek: birincinin faturası döner ("artık beklemiyor" denmez)
          const same = await byKey(tx);
          if (same) return { repeat: true as const, same };
          const [pending] = await loadPendingCashOutInvoices(tx, { ids: [cashOutId] });
          if (!pending) throw new UserError(CASH_OUT_GONE);
          const [inserted] = await tx
            .insert(s.invoices)
            .values({ ...data, ...branchCols, clientKey, paidAt: data.unpaid ? null : (paidAt ?? null), ledgerBase, ...(data.unpaid ? {} : { paidVia: "nakit" as const }) })
            .returning({ id: s.invoices.id });
          await updateHandledCashOuts(tx, { add: [{ id: pending.id, invoiceId: inserted.id, by: me.name }] });
          return { repeat: false as const, row: inserted, fromCash: pending };
        });
        if (out.repeat) return repeat(out.same);
        ({ row, fromCash } = out);
      } else {
        // Ödendi eklenen fatura (pencerenin varsayılanı) takipli kartta önce hesaptaki parayı kullanır (K6): ödenmemiş
        // yazılır, hesaptaki para sayılır, karşılanmayan kalan kullanıcının günüyle ödendi işaretlenir. Aynı anahtarla
        // aynı anda gelen ikinci istek satır açmaz (benzersiz dizin), birincinin faturası döner
        const viaCredit = !data.unpaid && ledgerBase !== null;
        const [inserted] = await db.transaction(async (tx) => {
          await paraKaydiKilidi(tx, kilitBirimi, branchCols.branchId);
          await lockedInvoiceCategories(tx, [data.category]);
          return tx
            .insert(s.invoices)
            .values({ ...data, ...branchCols, clientKey, unpaid: data.unpaid || viaCredit, paidAt: data.unpaid || viaCredit ? null : (paidAt ?? null), ledgerBase })
            .onConflictDoNothing({ target: s.invoices.clientKey })
            .returning({ id: s.invoices.id });
        });
        if (!inserted) {
          const same = await byKey();
          if (!same) throw new Error("İstemci anahtarı çakıştı ama fatura bulunamadı");
          return repeat(same);
        }
        row = inserted;
        credit = viaCredit ? await creditFirstForInvoices([row.id], me.name) : none;
        if (viaCredit && !credit.closed.includes(row.id)) {
          await db
            .update(s.invoices)
            .set({ unpaid: false, paidAt: paidAt ?? null, paidByLedger: false })
            .where(and(eq(s.invoices.id, row.id), eq(s.invoices.unpaid, true)));
        }
      }
      const cash = fromCash ? await copyCashOutPhoto(fromCash, row.id, me.name) : null;
      await logActivity(
        me,
        "Fatura eklendi",
        `${dateTR(data.date)} ${data.supplier}: ${tl(data.amount - data.discount, 2)} (KDV hariç)${creditText(credit, [row.id])}${fromCash ? ` · kasadan (${dateTR(fromCash.date)}, ${fromCash.createdByName})` : ""}`,
      );
      refresh();
      // Elle eklenen faturanın kalemi yoktur: stoğa girmez (E-07 yalnız Paraşüt kalemli faturada)
      return { ...blankResult, id: row.id, credit: creditSummary(credit), cashOut: cash };
    }
    const [cur] = await db.select().from(s.invoices).where(eq(s.invoices.id, id)).limit(1);
    if (!cur) throw new UserError("Fatura bulunamadı; başka bir oturumda silinmiş olabilir. Sayfayı yenileyin.");
    // Dönem kapanışı (docs/DONEM-KAPANISI.md): kapalı ayda sayılan faturanın tarihi, tutarları ve kategorisi değişmez,
    // fatura kapalı aya taşınamaz. Ödeme, vade, şube ve not serbest; bekleyen fatura kilitli değil
    const moneyMoved = (a: number, b: number) => Math.abs(a - b) >= 0.005;
    const accountingChanged =
      cur.category !== data.category ||
      (!isParasutLinked(cur) && (cur.date !== data.date || moneyMoved(cur.amount, data.amount) || moneyMoved(cur.discount, data.discount) || moneyMoved(cur.payable, data.payable)));
    if (accountingChanged) await assertPeriodOpen(db, cur, isParasutLinked(cur) ? [] : [data.date]);
    // Cari ödemesi sayılmış faturanın tutarı sayılandan aşağı inemez (Paraşüt'e bağlıda tutar kilitli)
    const floor = isParasutLinked(cur) ? null : payableFloorProblem(cur, data.payable);
    if (floor) throw new UserError(floor);
    // Ödenmedi: hesaptaki ödemeyle kapanmış fatura ödemeden çıkarılmadan açılamaz
    if (!cur.unpaid && data.unpaid) await assertNotCovered(db, [id]);
    // Cari (K23): ödemesi sayılmış ya da faturasız alımı bağlı faturanın tedarikçi adı onu başka tedarikçiye taşımaz
    if (data.supplier !== cur.supplier) await assertInvoiceStays(cur, data.supplier);
    const kept: LockedField[] = isParasutLinked(cur) ? lockedChanges(cur, data) : [];
    // Kilitli alanlar (Paraşüt'e bağlıda tarih, no, tutarlar) atılır; kalanlar yazılır. Kaydetmek faturayı kontrol
    // edilmiş sayar. Bağı çözülmüş kaydın eşitlemeden kalan KDV toplamı tutarlar değişince silinir: KDV ödenecek − net
    // olur (pencerede görünen), fark tevkifat sanılmaz (rules.ts amountsChanged)
    // Şube Paraşüt'e bağlı faturada da düzenlenir (eşitleme var olan faturanın şubesine dokunmaz)
    const branchSet = branch !== undefined ? invoiceBranchCols(branch) : {};
    const fields = isParasutLinked(cur)
      ? { supplier: data.supplier, description: data.description, category: data.category, note: data.note, dueDate: data.dueDate, needsReview: false, ...branchSet }
      : { ...data, ...(amountsChanged(cur, data) ? { vat: 0 } : {}), needsReview: false, ...branchSet };
    const payableChanged = !isParasutLinked(cur) && data.payable !== cur.payable && (cur.allocated > 0 || cur.ledgerBase !== null);
    // Faturasız alımı bağlı fatura kafe dışına, komisyona ya da iadeye geçemez (E-45): kural kilitli satırda okunur,
    // alanlar aynı işlemde yazılır (aynı anda bağlanan fatura bekler)
    const nextLink = { category: data.category, payable: isParasutLinked(cur) ? cur.payable : data.payable };
    // Başka şubeye taşınan fatura o şubenin para kaydı olur: şube satırı kilitli (K-05; şube kapıdan geçti, Türk lirası)
    const yeniSube = branch !== undefined ? invoiceBranchCols(branch).branchId : null;
    const tasinan = yeniSube && yeniSube !== cur.branchId ? yeniSube : null;
    const writeFields = async (set: Partial<typeof s.invoices.$inferInsert>) => {
      await db.transaction(async (tx) => {
        await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, tasinan);
        await lockedInvoiceCategories(tx, [data.category]);
        if (linkedInvoiceProblem(cats, cur, nextLink)) {
          const locked = await tx.select().from(s.invoices).where(eq(s.invoices.id, id)).for("update");
          await assertLinkedStayLinkable(tx, cats, locked, () => nextLink, (_, m) => m.faturaKaldi);
        }
        await tx.update(s.invoices).set(set).where(eq(s.invoices.id, id));
      });
    };
    let credit = none;
    if (cur.unpaid && !data.unpaid) {
      // Ödendiye geçiş: önce alanlar (yeni Ödenecek dahil, fatura henüz ödenmemiş), sonra hesaptaki para yeni tutara
      // göre sayılır (tamamen karşılarsa fatura defterle kapanır, ödeme alanları defterin), en son karşılanmayan
      // kalan kullanıcının günüyle ödendi işaretlenir; yazım hâlâ ödenmemiş olana koşullu
      await writeFields({ ...fields, unpaid: true });
      if (payableChanged) await resettleInvoices([id]);
      credit = await creditFirstForInvoices([id], me.name);
      if (!credit.closed.includes(id)) {
        await db
          .update(s.invoices)
          .set({ unpaid: false, paidAt: paidAt === undefined ? todayTR() : paidAt, paymentRequestedAt: null, paidByLedger: false })
          .where(and(eq(s.invoices.id, id), eq(s.invoices.unpaid, true)));
      }
    } else {
      // Ödeme günü: ödenmediye dönünce silinir (ödeme şekliyle); ödendi kalan faturada gönderildiyse düzeltilir. Ödeme
      // durumunu ya da gününü kullanıcı değiştirince fatura defterin kapattığı fatura sayılmaz; pencere günü hep
      // gönderir, aynı gün işareti bozmaz
      const written = data.unpaid ? (cur.unpaid ? {} : { paidAt: null, paidVia: null }) : paidAt !== undefined ? { paidAt } : {};
      const userPaid = cur.unpaid !== data.unpaid || ("paidAt" in written && written.paidAt !== cur.paidAt);
      await writeFields({ ...fields, unpaid: data.unpaid, ...written, ...(userPaid ? { paidByLedger: false } : {}) });
      // Ödenecek değişince dağıtım ve ödendi işareti yeniden dengelenir (arttıysa defterin kapattığı açılır)
      if (payableChanged) await resettleInvoices([id]);
    }
    // Pencereden "Ödendi" yapılan fatura da Ödemeler › Son ödenenler'den geri alınabilir
    if (cur.unpaid && !data.unpaid)
      await rememberPaid([
        {
          kind: "invoice",
          id,
          title: data.supplier,
          amount: cur.payable,
          dueDate: data.dueDate ?? cur.dueDate ?? cur.date,
          requestedAt: cur.paymentRequestedAt,
          ...(credit.allocationIds.length ? { allocationIds: credit.allocationIds } : {}),
        },
      ]);
    else if (!cur.unpaid && data.unpaid) await forgetPaid("invoice", [id]);
    // Kalem yalnız Paraşüt'e bağlı faturada olur (bağı çözülünce silinir); tarihi kilitli, kalemler kayıtlı ayda
    if (isParasutLinked(cur)) await recomputeSeparateMoves(cats, [{ id, date: cur.date, from: cur.category, to: data.category }]);
    // Kalemi hammaddeye bağlı ama kategorisi mal alışı olmayan fatura kaydedince de kontrolde kalır (E-07); kategori
    // değişince önceki "kalsın" kararı düşer
    if (data.category !== cur.category) await updateAcceptedStockOnly(db, { remove: [id] });
    const stockOnly = (await flagStockOnlyInvoices(db, [id])).length > 0;
    const net = isParasutLinked(cur) ? cur.amount - cur.discount : data.amount - data.discount;
    const usedText = creditText(credit, [id]);
    await logActivity(me, "Fatura düzenlendi", `${dateTR(isParasutLinked(cur) ? cur.date : data.date)} ${data.supplier}: ${tl(net, 2)} (KDV hariç)${usedText}`);
    refresh();
    const names = joinTR(kept.map((k) => LOCKED_LABELS[k]));
    const message = kept.length
      ? // Kilitli alanlar formda salt okunur: fark ancak pencere açıkken eşitleme değeri değiştirdiyse çıkar
        `${names.charAt(0).toLocaleUpperCase("tr-TR")}${names.slice(1)} bu pencere açıkken Paraşüt eşitlemesiyle güncellendi; Paraşüt'teki yeni değer geçerli kaldı. Diğer değişiklikleriniz kaydedildi.`
      : null;
    return { ...blankResult, id, kept, message, credit: creditSummary(credit), stockOnly };
  });
}

/**
 * Kasadan faturalı alımdan açılan faturanın son adımı (E-42; satır faturayla aynı işlemde bekleyen listeden kalktı,
 * fatura silinirse geri gelir): fişin fotoğrafı faturanın belgesi olarak kopyalanır (fotoğrafın süresi dolar, belge
 * kalır). Fotoğraf okunamazsa fatura yine kaydedilmiştir; `document` false döner ve pencere söyler.
 */
async function copyCashOutPhoto(row: PendingCashOutInvoice, invoiceId: number, by: string): Promise<{ document: boolean | null }> {
  if (!row.photoId) return { document: null };
  try {
    const photo = await readPhoto(row.photoId);
    const mime = photo ? sniffMime(photo.bytes) : null;
    if (!photo || !mime) return { document: false };
    await storeUpload(invoiceId, { bytes: Buffer.from(photo.bytes), mime, originalName: null }, by);
    return { document: true };
  } catch (e) {
    console.error("Kasa fişi faturaya belge olarak eklenemedi", e);
    return { document: false };
  }
}

/**
 * Tedarikçi adı değişen faturada cari ödemesi sayılmışsa ya da faturasız alımı bağlıysa fatura aynı kartta kalmalı:
 * yoksa para iki tedarikçi sayfasına bölünür (K23)
 */
async function assertInvoiceStays(cur: Pick<typeof s.invoices.$inferSelect, "id" | "supplier" | "supplierTaxNumber" | "allocated">, supplier: string) {
  const db = getDb();
  const [linked] = await db.select({ id: s.supplierEntries.id }).from(s.supplierEntries).where(eq(s.supplierEntries.invoiceId, cur.id)).limit(1);
  if (!(cur.allocated > 0) && !linked) return;
  const resolve = await cardResolver(db);
  const from = resolve(cur.supplier, cur.supplierTaxNumber);
  if (from === null || from === resolve(supplier, cur.supplierTaxNumber)) return;
  throw new UserError("Bu faturaya tedarikçinin cari ödemesi sayılmış ya da faturasız alımı bağlı; tedarikçi adını değiştirmek onu başka tedarikçiye taşır. Önce Hesap hareketleri'nde ödemeden çıkarın ya da bağı kaldırın.");
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type LinkGuardRow = Pick<typeof s.invoices.$inferSelect, "id" | "supplier" | "invoiceNo" | "date" | "category" | "payable">;

/**
 * Faturasız alımı bağlı fatura bağlanamaz bir hâle geçemez (denetim E-45): kafe dışı (karaoke box, ortak hesabı), komisyon
 * ya da iade. Bağlama alımın gider kaydını sildi; geçseydi alım gelir-giderden ve mal maliyetinden sessizce düşerdi. Satırlar çağıranda kilitli olmalı (linkDebts de faturayı kilitleyip kuralı okur: biri ötekini bekler).
 */
async function assertLinkedStayLinkable(
  tx: Tx,
  cats: InvoiceCategories,
  rows: readonly LinkGuardRow[],
  next: (r: LinkGuardRow) => { category: string; payable: number },
  /** Reddin son cümlesi: neyin değişmediği ve ne yapılmalı (reddedilen fatura sayısıyla), ret metinlerinin dilinde */
  kept: (blocked: number, m: ReturnType<typeof kararHata>["bagliAlim"]) => string,
) {
  const risky = rows.filter((r) => linkedInvoiceProblem(cats, r, next(r)) !== null);
  if (!risky.length) return;
  const debts = await tx
    .select({ invoiceId: s.supplierEntries.invoiceId, description: s.supplierEntries.description, date: s.supplierEntries.date })
    .from(s.supplierEntries)
    .where(and(inArray(s.supplierEntries.invoiceId, risky.map((r) => r.id)), eq(s.supplierEntries.kind, "borc")))
    .orderBy(s.supplierEntries.date, s.supplierEntries.id);
  const blocked = risky.filter((r) => debts.some((d) => d.invoiceId === r.id));
  if (!blocked.length) return;
  throw new UserError(
    ikiDilde((dil) =>
      linkedInvoiceRefusal(
        {
          blocked: blocked.map((r) => ({
            invoice: `${splitSupplier(r.supplier).base} ${invoiceLabel(r, dil)}`,
            purchases: debts.filter((d) => d.invoiceId === r.id).map((d) => debtLabel(d, dil)),
            reason: linkedInvoiceProblem(cats, r, next(r), dil)!,
          })),
          kept: kept(blocked.length, kararHata(dil).bagliAlim),
        },
        dil,
      ),
    ),
  );
}

/** İşlem geçmişinin eki: " · hesaptaki 99,50 ₺ sayıldı" (hesaptaki para kullanılmadıysa boş) */
function creditText(credit: CreditUse, ids: readonly number[]): string {
  const used = ids.reduce((a, id) => a + (credit.used.get(id) ?? 0), 0);
  return used > 0.005 ? ` · hesaptaki ${tl(round2(used), 2)} sayıldı` : "";
}

const categoryChangesSchema = z
  .array(z.object({ id: zId, category: zCategory }))
  .min(1, "Fatura seçin")
  .max(1000, "Tek seferde en fazla 1000 fatura");

/**
 * Bir ya da birçok faturanın kategorisini değiştirir (satır içi seçim, toplu değiştirme, geri alma).
 * Önceki kategoriler döner; "Geri al" aynı eylemle onları geri yazar. Paraşüt eşitlemesi kategoriyi korur.
 */
export async function setInvoiceCategory(changes: z.input<typeof categoryChangesSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const list = categoryChangesSchema.parse(changes);
    const wanted = new Map(list.map((c) => [c.id, c.category]));
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.invoices, [...wanted.keys()], me);
    // Satırlar kilitlenip okunur: faturasız alımı bağlı fatura kafe dışına, komisyona alınamaz (E-45); aynı anda
    // "Faturası geldi" ile bağlanan fatura da bekler, sonra yeni kategoriyi görüp bağlamayı reddeder. Bir tanesi bile
    // reddedilirse toplu değişiklikten hiçbiri yazılmaz ("Geri al" yarım bir listeyi geri yazmasın)
    const { cats, rows, changed, byCategory } = await db.transaction(async (tx) => {
      const cats = await lockedInvoiceCategories(tx, wanted.values(), "Kategori seçin");
      const rows = await tx
        .select({
          id: s.invoices.id,
          category: s.invoices.category,
          supplier: s.invoices.supplier,
          date: s.invoices.date,
          invoiceNo: s.invoices.invoiceNo,
          payable: s.invoices.payable,
          createdAt: s.invoices.createdAt,
          periodDate: s.invoices.periodDate,
        })
        .from(s.invoices)
        .where(inArray(s.invoices.id, [...wanted.keys()]))
        .orderBy(s.invoices.id)
        .for("update");
      if (!rows.length) throw new UserError(dilli(kararHata, (m) => m.faturalarGitmis));
      const changed = rows.filter((r) => wanted.get(r.id) !== r.category);
      // Kapalı ayda sayılan faturanın kategorisi değişmez (docs/DONEM-KAPANISI.md); toplu değişiklikte biri bile
      // kapalı aydaysa hiçbiri yazılmaz
      await assertPeriodOpen(tx, changed);
      // Birden çok fatura (toplu değişiklik ya da "N faturaya da uygula"): hiçbiri değişmez, hangisinin ayrılacağı söylenir
      await assertLinkedStayLinkable(
        tx,
        cats,
        changed,
        (r) => ({ category: wanted.get(r.id)!, payable: r.payable }),
        (blocked, m) => (changed.length === 1 ? m.kategoriKaldi : m.kategorilerKaldi(blocked)),
      );
      const byCategory = new Map<string, number[]>();
      for (const r of changed) {
        const c = wanted.get(r.id)!;
        byCategory.set(c, [...(byCategory.get(c) ?? []), r.id]);
      }
      for (const [category, ids] of byCategory) await tx.update(s.invoices).set({ category, needsReview: false }).where(inArray(s.invoices.id, ids));
      return { cats, rows, changed, byCategory };
    });
    if (changed.length) {
      const targets = [...byCategory.keys()];
      const detail =
        changed.length === 1
          ? `${splitSupplier(changed[0].supplier).base}: ${categoryName(cats, changed[0].category)} → ${categoryName(cats, wanted.get(changed[0].id)!)}`
          : `${changed.length} fatura → ${targets.length === 1 ? categoryName(cats, targets[0]) : "önceki kategorileri"}`;
      await logActivity(me, "Fatura kategorisi değişti", detail);
      // Karaoke box / ortak hesabına giren ya da çıkan faturanın kalemleri o ayın alınan miktarından düşer / eklenir ("Geri al" da)
      await recomputeSeparateMoves(cats, changed.map((r) => ({ id: r.id, date: r.date, from: r.category, to: wanted.get(r.id)! })));
      refresh();
    }
    // Kategorisi zaten doğru olan seçilmiş faturalar da kontrol edilmiş sayılır
    const same = rows.filter((r) => wanted.get(r.id) === r.category).map((r) => r.id);
    if (same.length) {
      await db.update(s.invoices).set({ needsReview: false }).where(and(inArray(s.invoices.id, same), eq(s.invoices.needsReview, true)));
      if (!changed.length) refresh();
    }
    // Kalemi hammaddeye bağlı ama kategorisi mal alışı olmayan fatura kontrolde kalır (E-07): stoğa giriyor, gelir-gidere
    // girmiyor. Kategori değişince önceki "kalsın" kararı düşer (o kategori içindi)
    if (changed.length) await updateAcceptedStockOnly(db, { remove: changed.map((r) => r.id) });
    const stockOnly = (await flagStockOnlyInvoices(db, rows.map((r) => r.id))).map((r) => r.id);
    return {
      previous: changed.map((r) => ({ id: r.id, category: r.category })),
      changed: changed.length,
      missing: wanted.size - rows.length,
      /** Kontrolde kalanlar: kalemi hammaddeye bağlı, kategorisi mal alışı değil */
      stockOnly,
    };
  });
}

/**
 * Tedarikçi kartının varsayılan şubesi (adı, diğer adları ve vergi noyla; kartı yoksa null). Para birimi Türk lirası
 * olmayan şubeyi gösteren varsayılan yok sayılır (P3; tlFaturaSubesi): fatura o şubeye kendiliğinden yazılmaz
 */
async function supplierDefaultFor(supplier: string, taxNumber: string | null = null): Promise<string | null> {
  const db = getDb();
  const card = (await cardResolver(db))(supplier, taxNumber);
  if (card === null) return null;
  const [row] = await db.select({ defaultBranchId: s.suppliers.defaultBranchId, defaultCompanyWide: s.suppliers.defaultCompanyWide }).from(s.suppliers).where(eq(s.suppliers.id, card)).limit(1);
  return tlFaturaSubesi(supplierDefaultValue(row), await listBranches());
}

const branchChangesSchema = z.object({
  ids: z.array(zId).min(1, "Fatura seçin").max(1000, "Tek seferde en fazla 1000 fatura"),
  /** Şube kimliği, "isletme" (işletme geneli) ya da null (seçimi kaldır: şubesi seçilmemiş) */
  value: z.string().max(BRANCH_ID_MAX).nullable(),
  /** Aynı seçimi bu faturaların tedarikçi kartına varsayılan da yap (kartı olanlar) */
  supplierDefault: z.boolean().optional(),
  /** "Geri al": fatura başına önceki değer (verilirse `value` yok sayılır) */
  previous: z.array(z.object({ id: zId, value: z.string().max(BRANCH_ID_MAX).nullable() })).max(1000).optional(),
  /** Asistanın kartının gördüğü şube: faturanınki kilit altında ondan farklıysa yazılmaz; ekran göndermez */
  gorulen: z.string().max(BRANCH_ID_MAX).nullable().optional(),
});

/**
 * Faturanın şubesi (docs/SUBE.md › Faturanın şubesi): bir ya da birçok faturaya şube, "İşletme geneli" ya da "seçilmedi"
 * yazar (fatura penceresi, toplu seçim, "Şubesi seçilmemiş" kutusunun önerisi, Tahmini stok › Marina'ya gelen
 * faturalar). Tek işlem; önceki değerler döner ("Geri al"). Yalnız yönetici. Tutar, ödeme ve cari değişmez; şube
 * yalnız görünümü (Faturalar, Gelir-gider, Maliyet, Paraşüt, tahmini stok) ayırır.
 */
export async function setInvoiceBranch(input: z.input<typeof branchChangesSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const { ids, value, supplierDefault, previous, gorulen } = branchChangesSchema.parse(input);
    const wanted = new Map<number, string | null>(previous ? previous.map((p) => [p.id, p.value]) : ids.map((id) => [id, value]));
    // Şubelerle sınırlı yönetici: faturaların bugünkü ve yeni şubesi onun şubelerinden; tedarikçi kartı işletme genelinindir
    await kapsamKayitlariKapisi(getDb(), s.invoices, [...ids, ...wanted.keys()], me);
    for (const v of new Set(wanted.values())) kapsamYazimKapisi(invoiceBranchCols(v).branchId, me);
    if (supplierDefault) kapsamYazimKapisi(null, me);
    const branches = await listBranches();
    for (const v of new Set(wanted.values())) {
      if (invoiceBranchError(v, branches)) throw new UserError(ikiDilde((dil) => invoiceBranchError(v, branches, dil) ?? ""));
      if (v) await paraAcikOlmali("/panel/faturalar", v);
    }
    // İşletme geneli kayıt Türk lirasıdır (P3; src/lib/ekran-para.ts): para birimi Türk lirası olmayan şube seçiliyken ya
    // da kayıt öyle bir şubeye bağlanırken yazılmaz
    await paraAcikOlmali("/panel/faturalar");
    const db = getDb();
    const result = await db.transaction(async (tx) => {
      // Faturaların yeni şubeleri kilitli (K-05): kapıdan geçtiler (Türk lirası), para birimi değişikliğiyle yarışmasınlar
      await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, ...[...wanted.values()].map((v) => invoiceBranchCols(v).branchId));
      const rows = await tx
        .select({ id: s.invoices.id, supplier: s.invoices.supplier, supplierTaxNumber: s.invoices.supplierTaxNumber, branchId: s.invoices.branchId, companyWide: s.invoices.companyWide })
        .from(s.invoices)
        .where(inArray(s.invoices.id, [...wanted.keys()]))
        .orderBy(s.invoices.id)
        .for("update");
      if (!rows.length) throw new UserError(dilli(kararHata, (m) => m.faturalarGitmis));
      if (gorulen !== undefined && rows.some((r) => invoiceBranchValue(r) !== gorulen)) throw new UserError(dilli(kararHata, (m) => m.faturaSubesiDegisti));
      const changed = rows.filter((r) => invoiceBranchValue(r) !== (wanted.get(r.id) ?? null));
      const byValue = new Map<string, number[]>();
      for (const r of changed) {
        const k = wanted.get(r.id) ?? "";
        byValue.set(k, [...(byValue.get(k) ?? []), r.id]);
      }
      for (const [k, list] of byValue) await tx.update(s.invoices).set(invoiceBranchCols(k || null)).where(inArray(s.invoices.id, list));
      // Tedarikçi kartının varsayılanı: faturaların düştüğü kartlar (kartı olmayan tedarikçiye kart açılmaz)
      let cards = 0;
      if (supplierDefault && !previous) {
        const resolve = await cardResolver(tx);
        const cardIds = [...new Set(rows.map((r) => resolve(r.supplier, r.supplierTaxNumber)).filter((c): c is number => c !== null))];
        if (cardIds.length) {
          const set = invoiceBranchCols(value);
          await tx.update(s.suppliers).set({ defaultBranchId: set.branchId, defaultCompanyWide: set.companyWide, updatedAt: new Date() }).where(inArray(s.suppliers.id, cardIds));
          cards = cardIds.length;
        }
      }
      return { rows, changed, cards };
    });
    if (result.changed.length || result.cards) {
      const label = (v: string | null) => invoiceBranchLabel(v, branches);
      const first = result.changed[0];
      const detail =
        result.changed.length === 1
          ? `${splitSupplier(first.supplier).base}: ${label(invoiceBranchValue(first))} → ${label(wanted.get(first.id) ?? null)}`
          : `${result.changed.length} fatura → ${previous ? "önceki şubeleri" : label(value)}`;
      await logActivity(me, "Faturanın şubesi", `${detail}${result.cards ? ` · ${result.cards} tedarikçinin varsayılanı` : ""}`);
      refresh();
    }
    return {
      changed: result.changed.length,
      missing: wanted.size - result.rows.length,
      cards: result.cards,
      previous: result.changed.map((r) => ({ id: r.id, value: invoiceBranchValue(r) })),
    };
  });
}

/**
 * Eşitlemenin kategorisini tahmin ettiği faturaları "kontrol edildi" yapar (Onayla / Hepsini onayla). `undo`
 * verilirse aynı faturalar yeniden kontrol bekleyene döner (bildirimdeki "Geri al").
 *
 * Kalemi hammaddeye bağlı ama kategorisi mal alışı olmayan fatura (E-07: stoğa giriyor, gelir-gidere girmiyor) böyle
 * onaylanmaz, kontrolde kalır (`kept`): kategorisi mal alışı yapılmalı ya da bilerek "kalsın" denmeli
 * (`acceptStockOnly`: fatura penceresinin ve kategori sayfasının "Kalsın"ı, kontrolde kaldı uyarısının "Kalsın" /
 * "Hepsi kalsın"ı, Kontrol kuyruğunun "Hepsi kalsın"ı; karar listeye yazılır, fatura yeniden kontrole düşmez). Geri al
 * kararı da geri alır.
 */
export async function confirmInvoices(ids: number[], undo = false, opts: { acceptStockOnly?: boolean } = {}) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const list = z.array(zId).min(1, "Fatura seçin").max(1000).parse(ids);
    const back = z.boolean().parse(undo);
    const accept = z.boolean().optional().parse(opts?.acceptStockOnly) ?? false;
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.invoices, list, me);
    const stockOnly = back ? [] : await stockOnlyIds(db, list);
    const accepted = stockOnly.length ? await acceptedStockOnly(db) : new Set<number>();
    const kept = accept ? [] : stockOnly.filter((id) => !accepted.has(id));
    const target = list.filter((id) => !kept.includes(id));
    const rows = target.length
      ? await db
          .update(s.invoices)
          .set({ needsReview: back })
          .where(and(inArray(s.invoices.id, target), eq(s.invoices.needsReview, !back)))
          .returning({ id: s.invoices.id, supplier: s.invoices.supplier })
      : [];
    if (accept && stockOnly.length) {
      await updateAcceptedStockOnly(db, { add: stockOnly });
      const named = await db.select({ supplier: s.invoices.supplier }).from(s.invoices).where(inArray(s.invoices.id, stockOnly));
      await logActivity(me, "Fatura mal alışı sayılmadan onaylandı", `${named.map((r) => splitSupplier(r.supplier).base).join(", ")}: kalemi hammaddeye bağlı, stoğa giriyor, gelir-gidere girmiyor`);
    }
    if (back && rows.length) await updateAcceptedStockOnly(db, { remove: rows.map((r) => r.id) });
    if (rows.length && !back && !accept) await logActivity(me, "Faturalar onaylandı", rows.length === 1 ? splitSupplier(rows[0].supplier).base : `${rows.length} fatura`);
    refresh();
    return { changed: rows.length, ids: rows.map((r) => r.id), kept };
  });
}

/** Panelden yüklenmiş bir belgeyi siler (Paraşüt'ten gelen PDF'in kopyası da silinebilir; gerekirse yeniden indirilir) */
export async function deleteInvoiceDocument(documentId: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const id = zId.parse(documentId);
    const [belge] = await getDb().select({ invoiceId: s.invoiceDocuments.invoiceId }).from(s.invoiceDocuments).where(eq(s.invoiceDocuments.id, id)).limit(1);
    await kapsamKayitlariKapisi(getDb(), s.invoices, [belge?.invoiceId], me);
    const [row] = await getDb().delete(s.invoiceDocuments).where(eq(s.invoiceDocuments.id, id)).returning({ fileName: s.invoiceDocuments.fileName, source: s.invoiceDocuments.source });
    if (!row) throw new UserError("Belge bulunamadı; silinmiş olabilir.");
    await logActivity(me, "Fatura belgesi silindi", row.fileName);
    refresh();
    return { source: row.source };
  });
}

// ---------------------------------------------------------------- Ödeme durumu (ödendi, talep edildi, ödenmedi)

const zMethod = z.enum(PAYMENT_METHOD_VALUES);

/**
 * Ödeme durumu değişikliği. "paid": ödendi (gün verilmezse bugün, Türkiye; null ise gün bilinmiyor), ödeme talebi
 * kapanır; "requested": ödenmedi ama ödemesi istendi (ödeme talebi); "unpaid": ödenmedi, talep de silinir.
 */
const paymentChangeSchema = z.discriminatedUnion("status", [
  // date: null = ödeme günü bilinmiyor (ör. Paraşüt'te ödenmiş görünen faturayı ödendi yapmak)
  z.object({ status: z.literal("paid"), date: zDate.nullable().optional(), via: zMethod.nullable().optional() }),
  z.object({ status: z.literal("requested"), date: zDate.optional() }),
  z.object({ status: z.literal("unpaid") }),
]);
type PaymentChange = z.infer<typeof paymentChangeSchema>;

/** Faturanın ödeme alanları ("Geri al" bunları olduğu gibi geri yazar) */
const paymentStateSchema = z.object({
  id: zId,
  unpaid: z.boolean(),
  paidAt: zDate.nullable(),
  paidVia: zMethod.nullable(),
  paymentRequestedAt: zDate.nullable(),
  /** ✓'nin hesaptaki paradan yazdığı dağıtımlar: "Geri al" önce bunları siler (yalnız cari takipte) */
  allocationIds: z.array(zId).max(1000).optional(),
  /** Defterin (cari ödemelerinin) kapattığı fatura: "Geri al" işareti settle.ts'e yeniden koydurur */
  paidByLedger: z.boolean().optional(),
});
export type InvoicePaymentState = z.infer<typeof paymentStateSchema>;

const zIds = z.array(zId).min(1, "Fatura seçin").max(1000, "Tek seferde en fazla 1000 fatura");

/**
 * Hangi faturalara yazılır: "changing" yalnız ödendi ↔ ödenmedi değişenlere (Faturalar, Ödemeler); "open" ödendi ya
 * da talep edildi seçilince yalnız ödenmemişlere (toplu işlemde zaten ödenmiş faturanın ödeme günü bozulmasın);
 * "all" hepsine (tek faturada ödeme gününü düzeltmek).
 */
type PaymentScope = "changing" | "open" | "all";

/**
 * Ödeme durumunu yazar (`scope`'taki faturalara). Ödenmemişten ödendiye geçen "son ödenenler"e yazılır (Ödemeler'den
 * 30 gün geri alınır), ödendiden geri dönen oradan düşer. Önceki durumlar döner: "Geri al" restoreInvoicePayment ile
 * geri yazar.
 */
async function applyPayment(ids: number[], change: PaymentChange, scope: PaymentScope, opts: { by: string; separately?: boolean; hesaptan?: number }) {
  const db = getDb();
  const before = await db
    .select({
      id: s.invoices.id,
      unpaid: s.invoices.unpaid,
      paidAt: s.invoices.paidAt,
      paidVia: s.invoices.paidVia,
      paymentRequestedAt: s.invoices.paymentRequestedAt,
      paidByLedger: s.invoices.paidByLedger,
    })
    .from(s.invoices)
    .where(inArray(s.invoices.id, ids));
  const paid = change.status === "paid";
  const targets =
    scope === "changing" ? before.filter((r) => r.unpaid === paid) : scope === "open" && change.status !== "unpaid" ? before.filter((r) => r.unpaid) : before;
  const none: CreditUse = { allocationIds: [], used: new Map(), closed: [] };
  if (!targets.length) return { rows: [], previous: [] as InvoicePaymentState[], missing: ids.length - before.length, credit: none, unchanged: 0 };
  // Ödenmedi / Talep edildi: hesaptaki ödemeyle kapanmış fatura önce ödemeden çıkarılır (K7)
  if (!paid) await assertNotCovered(db, targets.map((r) => r.id));
  // Ödendi: önce kartın hesabındaki para (K6); tamamen karşılanan fatura defterle kapanır, kalanı bugünkü gibi
  // işaretlenir. "Ayrıca ödendi" seçilirse hesaptaki para kullanılmaz
  const credit = paid && !opts.separately ? await creditFirstForInvoices(targets.filter((r) => r.unpaid).map((r) => r.id), opts.by, opts.hesaptan) : none;
  const closed = new Set(credit.closed);
  const today = todayTR();
  // Ödeme alanlarını kullanıcı yazdı: fatura defterin kapattığı fatura sayılmaz
  const set =
    change.status === "paid"
      ? { unpaid: false, paidAt: change.date === undefined ? today : change.date, paidVia: change.via ?? null, paymentRequestedAt: null, paidByLedger: false }
      : change.status === "requested"
        ? { unpaid: true, paidAt: null, paidVia: null, paymentRequestedAt: change.date ?? today, paidByLedger: false }
        : { unpaid: true, paidAt: null, paidVia: null, paymentRequestedAt: null, paidByLedger: false };
  const returning = { id: s.invoices.id, supplier: s.invoices.supplier, payable: s.invoices.payable, date: s.invoices.date, dueDate: s.invoices.dueDate };
  const open = targets.filter((r) => !closed.has(r.id));
  // Yazım şimdiki duruma koşullu (okuma kilitsizdi): "ödendi" yalnız hâlâ ödenmemiş faturaya yazılır, bu arada
  // hesaptaki parayla kapanan (eşzamanlı ✓ ya da ödeme) ezilmez; zaten ödenmiş faturada yalnız gün ya da şekil
  // gerçekten değişince yazılır (aynı değerlerle Kaydet defterin işaretini bozmaz)
  const written: { id: number; supplier: string; payable: number; date: string; dueDate: string | null }[] = [];
  if (change.status === "paid") {
    const wasOpen = open.filter((r) => r.unpaid).map((r) => r.id);
    const wasPaid = open.filter((r) => !r.unpaid).map((r) => r.id);
    if (wasOpen.length) written.push(...(await db.update(s.invoices).set(set).where(and(inArray(s.invoices.id, wasOpen), eq(s.invoices.unpaid, true))).returning(returning)));
    if (wasPaid.length)
      written.push(
        ...(await db
          .update(s.invoices)
          .set(set)
          .where(
            and(
              inArray(s.invoices.id, wasPaid),
              eq(s.invoices.unpaid, false),
              or(sql`${s.invoices.paidAt} is distinct from ${set.paidAt}`, sql`${s.invoices.paidVia} is distinct from ${set.paidVia}`),
            ),
          )
          .returning(returning)),
      );
  } else if (open.length) written.push(...(await db.update(s.invoices).set(set).where(inArray(s.invoices.id, open.map((r) => r.id))).returning(returning)));
  const ledger = closed.size ? await db.select(returning).from(s.invoices).where(inArray(s.invoices.id, [...closed])) : [];
  const rows = [...written, ...ledger];
  const wasUnpaid = new Set(targets.filter((r) => r.unpaid).map((r) => r.id));
  const requested = new Map(targets.map((r) => [r.id, r.paymentRequestedAt]));
  // Fatura → ✓'nin hesaptaki paradan yazdığı dağıtımlar ("Geri al" önce bunları siler)
  const allocationsOf = new Map<number, number[]>();
  if (credit.allocationIds.length) {
    const rowsA = await db
      .select({ id: s.supplierAllocations.id, invoiceId: s.supplierAllocations.invoiceId })
      .from(s.supplierAllocations)
      .where(inArray(s.supplierAllocations.id, credit.allocationIds));
    for (const a of rowsA) if (a.invoiceId !== null) allocationsOf.set(a.invoiceId, [...(allocationsOf.get(a.invoiceId) ?? []), a.id]);
  }
  if (paid) {
    // Yalnız durumu gerçekten değişenler "son ödenenler"e yazılır (zaten ödenmiş fatura geri alınacaklara girmesin);
    // ödeme talebi günü de saklanır: oradan geri alınınca "talep edildi" geri gelir
    await rememberPaid(
      rows
        .filter((r) => wasUnpaid.has(r.id))
        .map((r) => ({
          kind: "invoice" as const,
          id: r.id,
          title: r.supplier,
          amount: r.payable,
          dueDate: r.dueDate ?? r.date,
          requestedAt: requested.get(r.id) ?? null,
          ...(allocationsOf.has(r.id) ? { allocationIds: allocationsOf.get(r.id) } : {}),
        })),
    );
  } else {
    await forgetPaid("invoice", rows.map((r) => r.id));
  }
  // "Geri al" yalnız bu işlemin değiştirdiği faturaları geri yazar
  const changed = new Set(rows.map((r) => r.id));
  const previous = targets.filter((r) => changed.has(r.id)).map((r) => paymentStateSchema.parse({ ...r, ...(allocationsOf.has(r.id) ? { allocationIds: allocationsOf.get(r.id) } : {}) }));
  return { rows, previous, missing: ids.length - before.length, credit, unchanged: targets.length - rows.length };
}

const PAYMENT_LOG: Record<PaymentChange["status"], [one: string, many: string]> = {
  paid: ["Fatura ödendi", "Faturalar ödendi"],
  requested: ["Faturanın ödemesi talep edildi", "Faturaların ödemesi talep edildi"],
  unpaid: ["Fatura ödenmedi işaretlendi", "Faturalar ödenmedi işaretlendi"],
};

async function logPayment(me: { name: string }, change: PaymentChange, rows: { id: number; supplier: string; payable: number }[], credit?: CreditUse) {
  if (!rows.length) return;
  const [one, many] = PAYMENT_LOG[change.status];
  const when = change.status === "paid" && change.date ? ` · ${dateTR(change.date)}` : "";
  const via = change.status === "paid" && change.via ? ` · ${methodLabel(change.via)}` : "";
  const used = credit ? creditText(credit, rows.map((r) => r.id)) : "";
  if (rows.length === 1) await logActivity(me, one, `${rows[0].supplier} ${tl(rows[0].payable, 2)}${when}${via}${used}`);
  else await logActivity(me, many, `${rows.length} fatura · ${tl(rows.reduce((a, r) => a + r.payable, 0), 2)}${when}${via}${used}`);
}

/** Bildirim için: hesaptaki paradan sayılan toplam ve defterle kapanan fatura sayısı */
const creditSummary = (credit: CreditUse) => ({ used: round2([...credit.used.values()].reduce((a, v) => a + v, 0)), closed: credit.closed.length });

/**
 * Bir ya da birçok faturayı ödendi / ödenmedi işaretler (Faturalar, Ödemeler). Ödendi işaretlenene ödeme günü olarak
 * bugün yazılır; ödenmediye dönen faturanın ödeme günü silinir. Değişen faturaların önceki durumu döner ("Geri al"
 * restoreInvoicePayment ile geri yazar).
 */
export async function setInvoicePaid(id: number | number[], paid: boolean) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const ids = zIds.parse(Array.isArray(id) ? id : [id]);
    await kapsamKayitlariKapisi(getDb(), s.invoices, ids, me);
    const change: PaymentChange = z.boolean().parse(paid) ? { status: "paid" } : { status: "unpaid" };
    const { rows, previous, credit } = await applyPayment(ids, change, "changing", { by: me.name });
    await logPayment(me, change, rows, credit);
    refresh();
    return { changed: rows.length, previous, credit: creditSummary(credit) };
  });
}

/**
 * Tedarikçiler'den ödeme durumu: ödendi (gün ve ödeme şekliyle), ödemesi talep edildi ya da ödenmedi. Ödeme
 * penceresinde tek faturanın ödeme günü de düzeltilir; birden çok faturada ve `onlyOpen` ile (✓ Ödendi, ödeme talebi,
 * "Ödendi yap": ekranda ödenmemiş görünen faturalar) ödendi / talep edildi yalnız ödenmemişlere yazılır, başka bir
 * oturumda ödenmiş faturanın ödeme günü ezilmez. Önceki durumlar "Geri al" için döner.
 */
export async function setInvoicePayment(ids: number[], change: z.input<typeof paymentChangeSchema>, opts: { onlyOpen?: boolean; separately?: boolean; hesaptan?: number } = {}) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const list = zIds.parse(ids);
    await kapsamKayitlariKapisi(getDb(), s.invoices, list, me);
    const c = paymentChangeSchema.parse(change);
    if (c.status === "paid" && c.date && c.date > addDays(todayTR(), 1)) throw new UserError(dilli(kararHata, (m) => m.odemeGunuIleride));
    // separately: "Ayrıca ödendi" (hesaptaki cari ödemesi kullanılmaz)
    const { rows, previous, missing, credit, unchanged } = await applyPayment(list, c, list.length > 1 || z.boolean().optional().parse(opts.onlyOpen) ? "open" : "all", {
      by: me.name,
      separately: z.boolean().optional().parse(opts.separately),
      // Asistanın kartı tek faturanındır: kartın söylediği tutar sayılmazsa hiçbir şey yazılmaz (creditFirstForInvoices)
      hesaptan: list.length === 1 ? z.number().min(0).optional().parse(opts.hesaptan) : undefined,
    });
    if (missing === list.length) throw new UserError(dilli(kararHata, (m) => m.faturalarGitmis));
    // Ödenmiş faturada aynı gün ve şekille Kaydet: yazılacak bir şey yok
    if (!rows.length && unchanged && list.length === 1 && c.status === "paid") return { changed: 0, previous: [] as InvoicePaymentState[], missing, credit: creditSummary(credit) };
    if (!rows.length) {
      // Başka bir oturumda ödenmiş: ekran yenilenir, satır güncel hâliyle görünür
      refresh();
      throw new UserError(dilli(kararHata, (m) => m.faturalarOdenmis));
    }
    await logPayment(me, c, rows, credit);
    refresh();
    return { changed: rows.length, previous, missing, credit: creditSummary(credit) };
  });
}

/**
 * "Geri al": faturaların ödeme alanlarını setInvoicePayment'tan önceki hâline döndürür. ✓ hesaptaki cari ödemesini
 * kullandıysa önce o dağıtımlar silinir (para hesaba döner); hesaptaki ödemeyle kapanmış fatura ödenmediye dönmez.
 */
export async function restoreInvoicePayment(states: z.input<typeof paymentStateSchema>[]) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const list = z.array(paymentStateSchema).min(1, zMetin(kararHata, (m) => m.geriAlinacakYok)).max(1000).parse(states);
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.invoices, list.map((x) => x.id), me);
    // ✓'nin dağıtımları ve "Ödenmedi" engeli tek işlemde: reddedilirse dağıtımlar silinmez
    await dropAllocations(
      list.flatMap((x) => x.allocationIds ?? []),
      list.map((x) => x.id),
      list.filter((x) => x.unpaid).map((x) => x.id),
    );
    const current = await db
      .select({ id: s.invoices.id, unpaid: s.invoices.unpaid })
      .from(s.invoices)
      .where(inArray(s.invoices.id, list.map((x) => x.id)));
    const wasUnpaid = new Set(current.filter((r) => r.unpaid).map((r) => r.id));
    // Defterin kapattığı fatura ödenmemiş yazılır, settle.ts dağıtımlarına bakıp yeniden kapatır (gün ve şekil son
    // ödemeden); hâlâ karşılanmıyorsa açık kalır
    const ledger = list.filter((x) => x.paidByLedger === true && !x.unpaid).map((x) => x.id);
    const rows = await db.transaction(async (tx) => {
      const out: { id: number; supplier: string; payable: number; date: string; dueDate: string | null }[] = [];
      for (const { id, unpaid, paidAt, paidVia, paymentRequestedAt } of list) {
        const state = ledger.includes(id) ? { unpaid: true, paidAt: null, paidVia: null, paymentRequestedAt: null } : { unpaid, paidAt, paidVia, paymentRequestedAt };
        const [r] = await tx
          .update(s.invoices)
          .set({ ...state, paidByLedger: false })
          .where(eq(s.invoices.id, id))
          .returning({ id: s.invoices.id, supplier: s.invoices.supplier, payable: s.invoices.payable, date: s.invoices.date, dueDate: s.invoices.dueDate });
        if (r) out.push(r);
      }
      return out;
    });
    if (ledger.length) await resettleInvoices(ledger);
    // Son ödenenler de geri döner: yeniden ödenmemiş olan düşer, yeniden ödenmiş olan (ödenmediyken) yazılır
    const unpaidNow = new Set(list.filter((x) => x.unpaid).map((x) => x.id));
    await forgetPaid("invoice", rows.filter((r) => unpaidNow.has(r.id)).map((r) => r.id));
    // Geri alınan değişiklikten önceki talep günü bilinmez (şimdiki, geri alınan değişikliğinki): boş yazılır
    await rememberPaid(
      rows
        .filter((r) => !unpaidNow.has(r.id) && wasUnpaid.has(r.id))
        .map((r) => ({ kind: "invoice" as const, id: r.id, title: r.supplier, amount: r.payable, dueDate: r.dueDate ?? r.date, requestedAt: null })),
    );
    if (rows.length) await logActivity(me, "Ödeme durumu geri alındı", rows.length === 1 ? `${rows[0].supplier} ${tl(rows[0].payable, 2)}` : `${rows.length} fatura`);
    refresh();
    return { changed: rows.length };
  });
}

// ---------------------------------------------------------------- Silme ve geri alma

type InvoiceRow = typeof s.invoices.$inferSelect;
type BillLineRow = typeof s.parasutBillLines.$inferSelect;

/** Silinen satırın yeniden yazılabilir kopyası (kimlik, oluşturma ve eşitleme zamanı hariç) */
function snapshotOf(r: InvoiceRow) {
  return {
    date: r.date,
    supplier: r.supplier,
    description: r.description,
    invoiceNo: r.invoiceNo,
    category: r.category,
    amount: r.amount,
    discount: r.discount,
    payable: r.payable,
    unpaid: r.unpaid,
    note: r.note,
    source: r.source,
    origin: r.origin,
    externalId: r.externalId,
    vat: r.vat,
    dueDate: r.dueDate,
    parasutUnpaid: r.parasutUnpaid,
    outstanding: r.outstanding,
    eInvoiceId: r.eInvoiceId,
    eInvoiceUuid: r.eInvoiceUuid,
    paidAt: r.paidAt,
    paidVia: r.paidVia,
    paymentRequestedAt: r.paymentRequestedAt,
    supplierTaxNumber: r.supplierTaxNumber,
    ledgerBase: r.ledgerBase,
    paidByLedger: r.paidByLedger,
    parasutAccount: r.parasutAccount,
    branchId: r.branchId,
    companyWide: r.companyWide,
  };
}

/**
 * Eşitlemenin tanıdığı Paraşüt anahtarı (listenin ve "Geri al"ın): gider faturası kimliği ya da (içeri alınmamış)
 * "ei:" + e-fatura kimliği. Silmede kaydın bütün anahtarları yok sayılır (parasutKeysOf)
 */
function parasutKeyOf(r: { externalId: string | null; eInvoiceId?: string | null }): string | null {
  return parasutKeysOf(r)[0] ?? null;
}

// Geri alınan kayıt veritabanındaki satırın kopyasıdır: Paraşüt'ten gelen uzun açıklama / tedarikçi adı
// (sınırsız yazılır) geri almayı engellemesin diye sınırlar formdakinden geniştir.
const snapshotSchema = z.object({
  date: zDate,
  supplier: zText("Tedarikçi", 2000),
  description: z.string().max(10000).nullable(),
  invoiceNo: z.string().max(500).nullable(),
  category: zCategory,
  amount: z.number().finite(),
  discount: z.number().finite(),
  payable: z.number().finite(),
  unpaid: z.boolean(),
  note: z.string().max(10000).nullable(),
  source: z.enum(INVOICE_SOURCES),
  origin: z.enum(INVOICE_SOURCES),
  externalId: z.string().nullable(),
  vat: z.number().finite(),
  dueDate: zDate.nullable(),
  parasutUnpaid: z.boolean().nullable(),
  outstanding: z.number().finite().nullable(),
  eInvoiceId: z.string().max(64).nullable().optional(),
  eInvoiceUuid: z.string().max(64).nullable().optional(),
  // Ödeme alanları sonradan eklendi: eski kopyalarda yoktur
  paidAt: zDate.nullable().optional(),
  paidVia: zMethod.nullable().optional(),
  paymentRequestedAt: zDate.nullable().optional(),
  // Tedarikçinin vergi nosu da sonradan eklendi (eski kopya boş geri gelir); saklanan biçimde (yalnız rakam) yazılır
  supplierTaxNumber: z.string().max(20).nullable().optional().transform((v) => cleanTaxNumber(v)),
  // Cari takip (sonradan eklendi; eski kopyada yok): taban ve defterin kapattığı fatura. Sayılan toplam (allocated)
  // kopyada durmaz, dağıtımlar yeniden yazılınca hesaplanır
  ledgerBase: z.number().finite().min(0).nullable().optional(),
  paidByLedger: z.boolean().optional(),
  // Şube başına Paraşüt hesabı (sonradan eklendi; eski kopyada yok: kopyanın anahtarındaki hesap, yoksa varsayılan)
  parasutAccount: z.string().max(BRANCH_ID_MAX).nullable().optional(),
  branchId: z.string().max(BRANCH_ID_MAX).nullable().optional(),
  // Bilinçli işletme geneli (sonradan eklendi; eski kopyada yok: şubesi seçilmemiş geri gelir)
  companyWide: z.boolean().optional(),
});

/** Silinen faturanın cari bağları (releaseInvoiceLinks): geri alınınca yeniden kurulur, sığmayan para hesapta kalır */
const cariLinksSchema = z.object({
  allocations: z
    .array(z.object({ paymentId: zId, amount: z.number().finite().positive(), originDebtId: zId.nullable() }))
    .max(500),
  debtIds: z.array(zId).max(500),
});
type Snapshot = z.infer<typeof snapshotSchema>;

/** Fatura silindikten sonra kategorisi de silindiyse: aynı adla yeniden eklenen kategori aynı anahtarı alır */
const categoryGone = (category: string) => `Bu faturanın kategorisi (“${category}”) silinmiş. Ayarlar › Fatura kategorileri'nde aynı adla yeniden ekleyin, sonra geri alın.`;

/** Silinen faturayı açan kasa satırları (geri almada bağ yeniden kurulur) */
const cashOutIdsSchema = z.array(zId).max(50);

/**
 * Geri alınan fatura "Faturalar'a ekle" ile kasa satırından açılmıştıysa satır yeniden ona bağlanır (bekleyen
 * listeden kalkar). Silinmiş ya da bu arada tedarikçi ödemesine bağlanmış satır bağlanmaz (cari hesabında izlenir).
 * Arada Aylık harcamalar'a yazılmış satır da bağlanır: alım hem faturada hem gider kaydında sayılıyordur, liste onu
 * "iki kez sayılıyor" diye gösterir (src/server/data/cash-out-invoices.ts).
 */
async function relinkCashOuts(tx: Tx, ids: readonly number[], invoiceId: number, by: string) {
  if (!ids.length) return;
  const free = await tx
    .select({ id: s.cashOuts.id })
    .from(s.cashOuts)
    .where(and(inArray(s.cashOuts.id, [...ids]), notExists(tx.select({ one: sql`1` }).from(s.supplierEntries).where(eq(s.supplierEntries.cashOutId, s.cashOuts.id)))));
  await updateHandledCashOuts(tx, { add: free.map((r) => ({ id: r.id, invoiceId, by })) });
}
type DeletedEntry = {
  externalId: string;
  /**
   * Aynı faturanın yok sayılan öteki anahtarı: gider faturasına bağlı e-fatura (`ei:<kimlik>`; denetim 21 Kasım #3).
   * Geri alınınca o da listeden çıkar; listede ayrı satır olmaz (rules.ts ignoredBills)
   */
  alsoIgnored?: string[];
  deletedAt: string;
  deletedBy: string;
  row: Snapshot;
  lines: Omit<BillLineRow, "id" | "invoiceId">[];
  /** Silinirken cari ödemesi sayılmış ya da faturasız alım bağlıydı (eski kopyalar; yenilerde `cari`) */
  hadCari?: boolean;
  /**
   * Silinirken bağlı faturasız alımlar (geri alınınca hâlâ bağsızsa yeniden bağlanır), faturaya doğrudan sayılmış
   * ödemelerin toplamı ve dağıtımları (hesaba geçti; geri alınınca hesapta hâlâ duran kadarı yeniden sayılır, FC-01).
   * `allocations` sonradan eklendi: eski kopyada yoktur, ödeme yeniden sayılmaz
   */
  cari?: { debtIds: number[]; paid: number; allocations?: InvoiceLinks["allocations"] };
  /** "Faturalar'a ekle" ile bu faturayı açan kasa satırları (geri alınınca bağ yeniden kurulur; E-42) */
  cashOutIds?: number[];
};

/** Kalemin yeniden yazılabilir kopyası (satır ve fatura kimliği hariç) */
function lineCopy(l: BillLineRow): DeletedEntry["lines"][number] {
  return {
    externalId: l.externalId,
    productKey: l.productKey,
    productName: l.productName,
    description: l.description,
    quantity: l.quantity,
    unit: l.unit,
    unitPrice: l.unitPrice,
    discount: l.discount,
    vatRate: l.vatRate,
    netTotal: l.netTotal,
  };
}


/** integration_state değerini satırı kilitleyerek okur (aynı anda iki silme listeyi ezmesin) */
async function readStateForUpdate<T>(tx: Tx, key: string): Promise<T | null> {
  const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, key)).for("update").limit(1);
  return (row?.value as T | undefined) ?? null;
}

async function writeState(tx: Tx, key: string, value: unknown) {
  await tx
    .insert(s.integrationState)
    .values({ key, value })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
}

/**
 * Faturayı siler. Elle girilmiş ya da içe aktarılmış faturanın kopyası döner (bildirimdeki "Geri al" restoreInvoice ile
 * geri yazar). Paraşüt faturası yok sayılanlara (parasut.ignore) eklenir, sonraki eşitlemede geri gelmez; kopyası
 * kalemleriyle parasut.deleted'da saklanır, Faturalar'daki "Silinen Paraşüt faturaları"ndan geri alınabilir.
 */
export async function deleteInvoice(id: number) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const invoiceId = zId.parse(id);
    const db = getDb();
    await kapsamKayitlariKapisi(db, s.invoices, [invoiceId], me);
    // Kapalı ayda sayılan fatura silinmez (docs/DONEM-KAPANISI.md)
    const [prior] = await db.select({ date: s.invoices.date, createdAt: s.invoices.createdAt, periodDate: s.invoices.periodDate }).from(s.invoices).where(eq(s.invoices.id, invoiceId)).limit(1);
    if (prior) await assertPeriodOpen(db, prior);
    const result = await db.transaction(async (tx) => {
      // Önce cari bağları (K11): bağlı faturasız alımlar eski hâline döner, borçtan gelen ödemeler borca geri taşınır;
      // faturaya sayılan öteki ödemeler fatura silinince hesaba geçer
      const links = await releaseInvoiceLinks(tx, invoiceId, me.name);
      const hadCari = links.allocations.length > 0 || links.debtIds.length > 0;
      // "Faturalar'a ekle" ile bu faturayı açan kasa satırları (E-42): fatura silinince yeniden bekler, "Geri al" bağı
      // yeniden kurar (inceleme D4; yoksa geri gelen fatura dururken satır yine bekliyor görünürdü)
      const cashOutIds = (await loadHandledCashOuts(tx)).filter((h) => h.invoiceId === invoiceId).map((h) => h.id);
      const lines = await tx.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, invoiceId));
      const [d] = await tx.delete(s.invoices).where(eq(s.invoices.id, invoiceId)).returning();
      if (!d) return null;
      // Kaydın bütün anahtarları yok sayılır: elle girilmiş gider faturasına bağlı e-fatura (ikisi birden) yalnız gider
      // faturası yok sayılınca e-fatura eşitlemesinden yeni kayıt olarak geri gelirdi (denetim 21 Kasım #3)
      // Anahtarlar faturanın Paraşüt hesabıyla öneklenir (şube başına hesap; varsayılan hesapta eski biçim)
      const account = invoiceAccountOf(d);
      const [key, ...also] = parasutKeysOf(d).map((k) => qualifyBillKey(account, k));
      if (key) {
        const ignore = (await readStateForUpdate<string[]>(tx, IGNORE_KEY)) ?? [];
        const add = [key, ...also].filter((k) => !ignore.includes(k));
        if (add.length) await writeState(tx, IGNORE_KEY, [...ignore, ...add].slice(-2000));
        const deleted = ((await readStateForUpdate<DeletedEntry[]>(tx, DELETED_BILLS_KEY)) ?? []).filter((e) => e.externalId !== key && !also.includes(e.externalId));
        const entry: DeletedEntry = {
          externalId: key,
          ...(also.length ? { alsoIgnored: also } : {}),
          deletedAt: new Date().toISOString(),
          deletedBy: me.name,
          row: snapshotOf(d),
          lines: lines.map(lineCopy),
          ...(hadCari ? { hadCari, cari: { debtIds: links.debtIds, paid: round2(links.allocations.reduce((a, x) => a + x.amount, 0)), allocations: links.allocations } } : {}),
          ...(cashOutIds.length ? { cashOutIds } : {}),
        };
        await writeState(tx, DELETED_BILLS_KEY, [...deleted, entry].slice(-DELETED_BILLS_LIMIT));
      }
      return { d, lines: lines.length, links: hadCari ? { allocations: links.allocations, debtIds: links.debtIds } : null, cashOutIds };
    });
    if (!result) throw new UserError("Fatura bulunamadı; başka bir oturumda silinmiş olabilir. Sayfayı yenileyin.");
    const { d } = result;
    // Kalemleri hammaddeye bağlıysa alınan miktar silinen fatura olmadan yeniden hesaplanır (bütün aylar: faturanın
    // bekleyen önerisi de silindi, bağlantının eski aylarının faturaları yeniden sayılır)
    if (result.lines) await applyProductLinks();
    // Silinen fatura Ödemeler › Son ödenenler'de kalmasın ("Geri al" bulamayacağı bir satır olurdu)
    await forgetPaid("invoice", [invoiceId]);
    const cari = result.links
      ? ` · ${[
          result.links.allocations.length ? `${tl(round2(result.links.allocations.reduce((a, x) => a + x.amount, 0)), 2)} ödeme hesaba geçti` : "",
          result.links.debtIds.length ? `${result.links.debtIds.length} faturasız alım yeniden açık` : "",
        ]
          .filter(Boolean)
          .join(" · ")}`
      : "";
    await logActivity(me, "Fatura silindi", `${dateTR(d.date)} ${d.supplier} ${d.invoiceNo ?? ""}`.trim() + cari);
    refresh();
    const ownKey = parasutKeyOf(d);
    return {
      externalId: ownKey ? qualifyBillKey(invoiceAccountOf(d), ownKey) : null,
      /** Elle girilmiş ya da içe aktarılmış fatura için geri alma kopyası (cari bağlarıyla); Paraşüt faturası sunucuda saklanır */
      snapshot: parasutKeyOf(d) ? null : { ...snapshotOf(d), ...(result.links ? { cari: result.links } : {}), ...(result.cashOutIds.length ? { cashOutIds: result.cashOutIds } : {}) },
      quantitiesRecomputed: result.lines > 0,
    };
  });
}

/**
 * Az önce silinen elle girilmiş ya da içe aktarılmış faturayı geri yazar (bildirimdeki "Geri al"). Paraşüt faturası için unignoreParasutBill.
 * Cari bağları varsa yeniden kurulur ve yeniden doğrulanır: bağsız kalmış alım yeniden bağlanır, ödemenin hesabında
 * hâlâ duran para yeniden sayılır; sığmayan hesapta kalır.
 */
export async function restoreInvoice(snapshot: z.input<typeof snapshotSchema> & { cari?: z.input<typeof cariLinksSchema>; cashOutIds?: number[] }) {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const row = snapshotSchema.parse(snapshot);
    const links = snapshot.cari ? cariLinksSchema.parse(snapshot.cari) : null;
    const cashOutIds = cashOutIdsSchema.parse(snapshot.cashOutIds ?? []);
    if (row.externalId || row.eInvoiceId) throw new UserError("Paraşüt faturası “Silinen Paraşüt faturaları” listesinden geri alınır.");
    // Şubelerle sınırlı yönetici kopyayı yalnız kendi şubesine geri alır; kasa satırları da onun kasalarının
    kapsamYazimKapisi(row.branchId ?? null, me);
    await kapsamKayitlariKapisi(getDb(), s.cashOuts, cashOutIds, me);
    // Kopya istemciden gelir: elle girilen faturanın Paraşüt hesabı yoktur; şubesi bilinen bir şube değilse şubesi
    // seçilmemiş yazılır (yabancı anahtar hatası yerine)
    const branchId = row.branchId && (await listBranches()).some((b) => b.id === row.branchId) ? row.branchId : null;
    // Geri alma da saveInvoice'un kapısından geçer (P3): para birimi Türk lirası olmayan şube seçiliyken ya da kopya öyle
    // bir şubeye bağlıyken fatura yazılmaz
    await paraAcikOlmali("/panel/faturalar");
    if (branchId) await paraAcikOlmali("/panel/faturalar", branchId);
    // yönetici-kapsamı: isletme kopyanın şubesi yukarıda kapsamYazimKapisi'ndan geçti
    const values = { ...row, parasutAccount: null, branchId, companyWide: branchId === null && (row.companyWide ?? false) };
    const db = getDb();
    const out = await db.transaction(async (tx) => {
      await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, branchId);
      await lockedInvoiceCategories(tx, [row.category], categoryGone(row.category));
      const [r] = await tx.insert(s.invoices).values(values).returning({ id: s.invoices.id });
      await relinkCashOuts(tx, cashOutIds, r.id, me.name);
      if (!links) return { id: r.id, lost: 0, missed: 0 };
      const res = await reattachInvoiceLinks(tx, r.id, links, me.name, { supplier: row.supplier, taxNumber: row.supplierTaxNumber ?? null });
      return { id: r.id, lost: res.lost, missed: new Set(links.debtIds).size - res.relinked };
    });
    const lost = out.lost > 0.005 ? ` · ${tl(out.lost, 2)} ödeme yeniden sayılamadı, hesapta kaldı` : "";
    // Bu arada değişen (başka faturaya bağlanan, silinen) alım yeniden bağlanmaz: söylenir (gideri Aylık harcamalar'da)
    const missed = out.missed > 0 ? `${out.missed} faturasız alım yeniden bağlanamadı (bu arada değişti); Tedarikçiler'den Faturası geldi ile bağlayın.` : "";
    await logActivity(me, "Silinen fatura geri alındı", `${dateTR(row.date)} ${row.supplier} ${row.invoiceNo ?? ""}`.trim() + lost + (missed ? ` · ${missed}` : ""));
    refresh();
    return missed ? { id: out.id, message: `${splitSupplier(row.supplier).base} · ${dateTR(row.date)}. ${missed}` } : { id: out.id };
  });
}

/**
 * Silinen bir Paraşüt faturasını yok sayılanlardan çıkarır. Kopyası saklıysa fatura (kalemleri ve cari bağlarıyla:
 * bağlı alımlar, hesapta hâlâ duran ödemeler) hemen listeye döner ve eşitleme onu yeniden günceller; kopya yoksa (bu
 * özellikten önce silinmiş) sonraki eşitlemede gelir.
 */
export async function unignoreParasutBill(externalId: string) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    // Listedeki anahtar: hesap önekli olabilir ("marina/123"; qualifyBillKey)
    const ext = z.string().trim().min(1, "Paraşüt kimliği gerekli").max(100).parse(externalId);
    const { account, key: billKey } = parseBillKey(ext);
    const db = getDb();
    const out = await db.transaction(async (tx) => {
      const cats = await lockedInvoiceCategories(tx);
      const ignore = (await readStateForUpdate<string[]>(tx, IGNORE_KEY)) ?? [];
      const deleted = (await readStateForUpdate<DeletedEntry[]>(tx, DELETED_BILLS_KEY)) ?? [];
      const entry = deleted.find((e) => e.externalId === ext) ?? null;
      if (!ignore.includes(ext) && !entry) return { status: "missing" as const, entry: null, lines: 0 };
      // Faturanın bütün anahtarları birlikte çıkar (gider faturası ve bağlı e-faturası; denetim 21 Kasım #3)
      const keys = new Set([ext, ...alsoIgnoredOf(entry)]);
      await writeState(tx, IGNORE_KEY, ignore.filter((x) => !keys.has(x)));
      if (entry) await writeState(tx, DELETED_BILLS_KEY, deleted.filter((e) => e.externalId !== ext));
      if (!entry) return { status: "unignored" as const, entry: null, lines: 0 };
      // Fatura bu arada başka yoldan geri gelmiş olabilir (aynı gider faturası ya da aynı e-fatura; e-fatura kimliği
      // benzersiz): kopya yazılmaz
      const eInvoiceId = billKey.startsWith("ei:") ? billKey.slice(3) : (entry.row.eInvoiceId ?? null);
      const [existing] = await tx
        .select({ id: s.invoices.id })
        .from(s.invoices)
        .where(
          and(
            invoiceAccountWhere(account),
            or(billKey.startsWith("ei:") ? undefined : eq(s.invoices.externalId, billKey), eInvoiceId !== null ? eq(s.invoices.eInvoiceId, eInvoiceId) : undefined),
          ),
        )
        .limit(1);
      if (existing) return { status: "exists" as const, entry, lines: 0 };
      // Silinirken faturaya sayılan ödemeler restoreInvoice'taki gibi yeniden sayılır (FC-01): hesapta hâlâ duran kadarı;
      // sığmayan hesapta kalır, defterin kapattığı fatura karşılanmıyorsa yeniden açılır. Eski kopyada dağıtım listesi
      // yok: ödeme hesapta kalır, ödeme sayılmış fatura ödenmemiş döner ("Borçlara say" onu kapatabilsin; ✓'li kalsaydı
      // tedarikçi alacaklı görünür, açık kalem olmadığı için para hiçbir yere sayılamazdı)
      const snap = snapshotSchema.parse(entry.row);
      if (!isKnownCategory(cats, snap.category)) throw new UserError(categoryGone(snap.category));
      // Eski kopyada hesap yok: kopyanın anahtarındaki hesap (Paraşüt kimliği olan kayıt hesapsız kalmasın)
      const parsed = { ...snap, parasutAccount: snap.parasutAccount ?? (snap.externalId || snap.eInvoiceId ? account : null) };
      const stored = entry.cari ? cariLinksSchema.shape.allocations.safeParse(entry.cari.allocations) : null;
      const allocations = stored?.success ? stored.data : [];
      const unpaidBack = !stored?.success && (parsed.paidByLedger || (entry.cari?.paid ?? 0) > 0.005);
      const row = unpaidBack && !parsed.unpaid ? { ...parsed, unpaid: true, paidAt: null, paidVia: null, paidByLedger: false } : parsed;
      // Kopyanın şubesi ve Paraşüt hesabı kilitli (K-05; kopya şube kapısından geçmez, yalnız kilit)
      await paraKaydiKilidi(tx, null, row.branchId, row.parasutAccount);
      const [r] = await tx.insert(s.invoices).values(row).returning({ id: s.invoices.id });
      await relinkCashOuts(tx, cashOutIdsSchema.catch([]).parse(entry.cashOutIds ?? []), r.id, me.name);
      // Silinirken bağlı faturasız alımlar hâlâ bağsızsa yeniden bağlanır (silme gider kayıtlarını yeniden yazmıştı;
      // bağlanmazsa alım hem faturada hem Aylık harcamalar'da gider olurdu)
      const debtIds = (entry.cari?.debtIds ?? []).filter((x) => Number.isInteger(x) && x > 0);
      const { relinked, lost } =
        debtIds.length || allocations.length
          ? await reattachInvoiceLinks(tx, r.id, { allocations, debtIds }, me.name, { supplier: row.supplier, taxNumber: row.supplierTaxNumber ?? null })
          : { relinked: 0, lost: 0 };
      let lines = 0;
      if (entry.lines?.length) {
        // Aynı Paraşüt kalemi bu arada başka satıra yazıldıysa (benzersiz kimlik) o kalem atlanır
        const taken = new Set(
          (
            await tx
              .select({ externalId: s.parasutBillLines.externalId })
              .from(s.parasutBillLines)
              .where(inArray(s.parasutBillLines.externalId, entry.lines.map((l) => l.externalId)))
          ).map((x) => x.externalId),
        );
        const fresh = entry.lines.filter((l) => !taken.has(l.externalId));
        if (fresh.length) await tx.insert(s.parasutBillLines).values(fresh.map((l) => ({ ...l, invoiceId: r.id })));
        lines = fresh.length;
      }
      return { status: "restored" as const, entry, lines, relinked, lost, unpaidBack: unpaidBack && !parsed.unpaid };
    });
    if (out.status === "missing") throw new UserError("Bu Paraşüt faturası yok sayılanlar listesinde değil; sayfayı yenileyin.");
    if (out.lines && out.entry) await applyProductLinks();
    const label = out.entry ? `${dateTR(out.entry.row.date)} ${splitSupplier(out.entry.row.supplier).base}` : `Paraşüt #${ext}`;
    // Sayılamayan: ödemenin hesabında bu kadar para kalmamış (bu arada başka kaleme sayıldı ya da ödeme silindi)
    const lost = out.status === "restored" && out.lost > 0.005 ? `${tl(out.lost, 2)} ödeme yeniden sayılamadı (bu arada başka kaleme sayıldı ya da silindi)` : "";
    await logActivity(me, "Silinen Paraşüt faturası geri alındı", label + (lost ? ` · ${lost}` : ""));
    refresh();
    const relinked = out.status === "restored" ? out.relinked : 0;
    // Ödemeler yeniden sayılmadı: eski kopya (dağıtım listesi yok; ödeme sayılmış fatura ödenmemiş döndü) ya da daha
    // eskisi (yalnız "cari vardı" işareti)
    const legacy = out.status === "restored" && !Array.isArray(out.entry?.cari?.allocations);
    const paidBack = legacy && (out.entry?.cari ? out.entry.cari.paid > 0.005 : Boolean(out.entry?.hadCari));
    const cariNote = [
      relinked ? ` ${relinked} faturasız alım faturaya yeniden bağlandı.` : "",
      out.status === "restored" && out.entry?.cari && out.entry.cari.debtIds.length > relinked ? " Bağlı alımlardan bazıları bu arada değişti; Tedarikçiler'den Faturası geldi ile bağlayın." : "",
      lost ? ` ${lost}.` : "",
      paidBack
        ? out.status === "restored" && out.unpaidBack
          ? " Ödemeler bu faturaya yeniden sayılmadı, fatura ödenmemiş döndü: Tedarikçiler'den Borçlara say."
          : " Ödemeler bu faturaya yeniden sayılmadı; Tedarikçiler'den Borçlara say."
        : "",
    ].join("");
    const message =
      out.status === "restored"
        ? `${label} listeye geri döndü. Sonraki eşitleme tutarları Paraşüt'ten günceller.${cariNote}`
        : out.status === "exists"
          ? `${label} zaten listede; yok sayma kaldırıldı.`
          : "Yok sayma kaldırıldı. Fatura sonraki Paraşüt eşitlemesinde yeniden alınır; eski bir faturaysa Paraşüt sayfasından o tarihten eşitleyin.";
    return { status: out.status, message };
  });
}
