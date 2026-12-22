import "server-only";

import { and, count, eq, gte, inArray, isNotNull, isNull, lt, lte, min, max, sql } from "drizzle-orm";

import { supplierMatchKey } from "@/app/panel/faturalar/rules";
import { businessDate } from "@/lib/cash-report";
import { parseIgnored, parseIgnoredSuppliers } from "@/lib/product-ignore";
import { addDays } from "@/lib/reminders";
import { STOCK_LEDGER_GROUP } from "@/lib/branch-settings/groups";
import {
  emptyPendingRaw,
  invoiceMoves,
  invoiceToStockAlwaysOn,
  splitInvoiceEntries,
  type InvoiceAccepts,
  type InvoiceInfo,
  type InvoiceMoves,
  type InvoiceToStockChange,
  type PendingRaw,
  type PendingRawLine,
  type WaitingInvoice,
} from "@/lib/stok-defteri";
import { resolveBranchSetting } from "@/server/branch-settings";
import { getDb, schema as s, type DB } from "@/server/db";
import { cafeCategory, goodsCategory, linkableCategory } from "@/server/invoice-category-where";
import { PRODUCT_IGNORE_KEY, SUPPLIER_IGNORE_KEY } from "@/server/parasut/keys";

import { ortakGorunur } from "@/server/kapsam-kosulu";
import { pendingFactorLine, queryLotRows, stockLotLineWhere, suspectFactorLine } from "./purchase-lots-query";

/**
 * Sürekli stok defterinin fatura girişi (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md §8, ST1-3). Yalnız okur:
 * faturalar, Paraşüt kalemleri ve bağlantıları, fiyat onayı, "hammadde değil" listeleri değişmez; hareketler her okunuşta
 * kaynaktan türetilir (K2), hiçbir yere yazılmaz.
 *
 * Giren kalemler stok değerlemenin partileriyle AYNI sorgudan ve süzgeçten gelir (queryLotRows, stockLotLineWhere:
 * src/server/data/purchase-lots-query.ts); fark yalnız kapsamdır: şubenin kendi faturaları (`invoices.branch_id` = şube;
 * işletme geneli ve şubesi seçilmemiş fatura hiçbir şubenin defterine girmez, Bekleyenler'de durur) ve dönemin günleri.
 * Girmeyenler (bekleyen girişler) aşağıdaki yedi sorguyla, nedeniyle listelenir.
 */

/** Dönemin giriş okuması */
export interface LedgerInflows extends InvoiceMoves {
  /** Girişlerin faturaları: ekranda "Fatura · Kavurucu · No 123" ve Faturalar'a bağlantı için */
  invoiceInfo: Map<number, InvoiceInfo>;
  /** Bekleyen girişlerin ham satırları (ekran için buildPendingEntries); dönem açık değilse boş */
  pending: PendingRaw;
}

type Reader = Pick<DB, "select">;

async function stateValue(db: Reader, key: string): Promise<unknown> {
  const [row] = await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)).limit(1);
  return row?.value ?? null;
}

/** Şubenin kabul ettiği faturalar (fatura kimliği → kabul günü): "Faturayla stok girişi" kapalıyken yönetici "Stoğa ekle" demişti */
export async function loadInvoiceAccepts(db: Reader, branchId: string): Promise<Map<number, string>> {
  const rows = await db
    .select({ invoiceId: s.stockInvoiceAccepts.invoiceId, acceptedOn: s.stockInvoiceAccepts.acceptedOn })
    .from(s.stockInvoiceAccepts)
    .where(eq(s.stockInvoiceAccepts.branchId, branchId));
  return new Map(rows.map((r) => [r.invoiceId, r.acceptedOn]));
}

/**
 * Şubenin dönem içindeki (`startsOn`–`to`) fatura girişleri ve bekleyenleri. `open`: bekleyenler yalnız açık dönemde
 * okunur (durdurulan dönemin dondurulmuş görünümüne iş bekleyen satır eklenmez). `setting`: şubenin "Faturayla stok girişi"
 * değişiklikleri (verilmezse şube ayarından okunur): faturanın gününde kapalıysa kalemler girmez, kabul edilmedikçe
 * "Stoğa ekle bekliyor" durur (src/lib/stok-defteri/kabul.ts). Hiç kapanmamış ayarda satırlar AYNEN geçer: sonuç bit düzeyinde
 * ayardan önceki okuyucunun sonucudur.
 */
export async function loadLedgerInflows(a: { branchId: string; startsOn: string; to: string; open: boolean; setting?: readonly InvoiceToStockChange[]; db?: Reader }): Promise<LedgerInflows> {
  const db = a.db ?? getDb();
  const { branchId, startsOn, to } = a;
  const inv = s.invoices;
  const changes = a.setting ?? (await resolveBranchSetting(STOCK_LEDGER_GROUP, branchId, db)).value.invoiceToStock;
  // Dönemin günleri ve şubenin faturaları: giriş sorgusunun ek koşulu (süzgeç ortak)
  const all = await queryLotRows(db, and(eq(inv.branchId, branchId), gte(inv.date, startsOn), lte(inv.date, to)));
  const accepts: InvoiceAccepts = invoiceToStockAlwaysOn(changes) ? new Map() : await loadInvoiceAccepts(db, branchId);
  // Ayar faturanın panele düştüğü gündeki durumuyla işler (kapalıyken gelen eski tarihli fatura da bekler)
  const arrivals: Map<number, string> = new Map();
  if (!invoiceToStockAlwaysOn(changes) && all.length) {
    const arrived = await db.select({ id: inv.id, createdAt: inv.createdAt }).from(inv).where(inArray(inv.id, [...new Set(all.map((r) => r.invoiceId))]));
    for (const a of arrived) arrivals.set(a.id, businessDate(a.createdAt));
  }
  const { entering, waiting } = splitInvoiceEntries(all, changes, accepts, to, arrivals);
  const moves = invoiceMoves(entering);
  const ids = [...new Set([...entering.map((r) => r.invoiceId), ...waiting.map((w) => w.invoiceId)])];
  const infos = ids.length ? await db.select({ id: inv.id, supplier: inv.supplier, invoiceNo: inv.invoiceNo, date: inv.date }).from(inv).where(inArray(inv.id, ids)) : [];
  const invoiceInfo = new Map<number, InvoiceInfo>(infos.map((i) => [i.id, { supplier: i.supplier, invoiceNo: i.invoiceNo, date: i.date }]));
  const pending = a.open ? await loadPendingInflows(db, branchId, startsOn, to) : emptyPendingRaw();
  if (a.open) pending.kabul = waitingLines(waiting, invoiceInfo);
  return { ...moves, invoiceInfo, pending };
}

/** Kabul bekleyen faturaların ham satırları (Bekleyen girişler'in `kabul` türü): fatura başına bir satır */
function waitingLines(waiting: readonly WaitingInvoice[], info: ReadonlyMap<number, InvoiceInfo>): PendingRawLine[] {
  return waiting.map((w) => {
    const i = info.get(w.invoiceId);
    return { key: String(w.invoiceId), name: i?.supplier ?? `Fatura ${w.invoiceId}`, invoices: 1, lines: w.lines, first: w.date, last: w.date, invoiceNo: i?.invoiceNo ?? null };
  });
}

/**
 * Bekleyen girişler (§8.2, §8.3): defter dönemindeki, şubeyi ilgilendiren ama stoğa giremeyen kalem ve faturalar. Yedi tür
 * (PENDING_ENTRY_KINDS) ve her biri kendi sorgusu; kapsam şubenin faturaları, yalnız şubesi seçilmemiş faturalar bütün
 * şubelerde görünür (hangi şubeye gireceği bilinmiyor).
 */
async function loadPendingInflows(db: Reader, branchId: string, startsOn: string, to: string): Promise<PendingRaw> {
  const bl = s.parasutBillLines;
  const inv = s.invoices;
  const ln = s.parasutProductLinks;
  const ing = s.ingredients;
  const inPeriod = and(gte(inv.date, startsOn), lte(inv.date, to));
  const own = and(eq(inv.branchId, branchId), inPeriod);
  const pending = pendingFactorLine(bl);

  const [unlinked, productIgnore, supplierIgnore, noBranch, held, unread, manual, late, badFactor] = await Promise.all([
    // 1. Kalem hammaddeye bağlı değil (kafe içi ve bağlanabilir kategori; "hammadde değil" denenler sonra düşer)
    db
      .select({
        productKey: bl.productKey,
        productName: min(bl.productName),
        supplier: inv.supplier,
        lines: count(),
        invoices: sql<number>`count(distinct ${inv.id})`.mapWith(Number),
        first: min(inv.date),
        last: max(inv.date),
      })
      .from(bl)
      .innerJoin(inv, eq(inv.id, bl.invoiceId))
      .leftJoin(ln, eq(ln.productKey, bl.productKey))
      .where(and(isNull(ln.id), linkableCategory(inv.category), own))
      .groupBy(bl.productKey, inv.supplier),
    stateValue(db, PRODUCT_IGNORE_KEY),
    stateValue(db, SUPPLIER_IGNORE_KEY),
    // 2. Faturanın şubesi seçilmedi ya da işletme geneli: kalemi stoğa girebilecek (bağlı, süzgeçten geçen) fatura
    db
      .select({ id: inv.id, supplier: inv.supplier, invoiceNo: inv.invoiceNo, companyWide: inv.companyWide, date: inv.date, lines: count() })
      .from(bl)
      .innerJoin(inv, eq(inv.id, bl.invoiceId))
      .innerJoin(ln, eq(ln.productKey, bl.productKey))
      // Şubesi seçilmemiş fatura işletme genelidir: şubelerle sınırlı yöneticiye yalnız işletme geneli onunsa
      .where(and(stockLotLineWhere(), ortakGorunur() ? isNull(inv.branchId) : sql`false`, inPeriod))
      .groupBy(inv.id, inv.supplier, inv.invoiceNo, inv.companyWide, inv.date),
    // 3. Çarpan onayı bekliyor (ürünün bağlantısı onay bekleyen fiyat taşıyor) ya da fiyatı reddedildi
    db
      .select({
        productKey: bl.productKey,
        productName: min(bl.productName),
        ingredient: ing.name,
        lines: count(),
        invoices: sql<number>`count(distinct ${inv.id})`.mapWith(Number),
        pendingInvoices: sql<number>`count(distinct ${inv.id}) filter (where ${pending})`.mapWith(Number),
        first: min(inv.date),
        last: max(inv.date),
      })
      .from(bl)
      .innerJoin(inv, eq(inv.id, bl.invoiceId))
      .innerJoin(ln, eq(ln.productKey, bl.productKey))
      .innerJoin(ing, eq(ing.id, ln.ingredientId))
      .where(and(own, cafeCategory(inv.category), suspectFactorLine(bl)))
      .groupBy(bl.productKey, ing.id, ing.name),
    // 4. E-faturanın kalemleri henüz okunmadı (okuma sırası src/server/parasut/lines.ts)
    db
      .select({ id: inv.id, supplier: inv.supplier, invoiceNo: inv.invoiceNo, companyWide: inv.companyWide, date: inv.date })
      .from(inv)
      .where(and(own, linkableCategory(inv.category), isNotNull(inv.eInvoiceId), isNull(inv.externalId), isNull(inv.ublReadAt))),
    // 5. Elle girilmiş mal alışı faturası: kalemi yok (kalemi gelen fatura kendiliğinden listeden çıkar ve girer). Mal girişiyle
    // kalemleri girilmiş (bağlı, iptal edilmemiş giriş satırı olan) fatura da çıkar (ST1-4c, §8.4)
    db
      .select({ id: inv.id, supplier: inv.supplier, invoiceNo: inv.invoiceNo, companyWide: inv.companyWide, date: inv.date })
      .from(inv)
      .where(
        and(
          own,
          eq(inv.source, "manual"),
          goodsCategory(inv.category),
          sql`not exists (select 1 from ${bl} where ${bl.invoiceId} = ${inv.id})`,
          sql`not exists (select 1 from ${s.stockEntries} where ${s.stockEntries.invoiceId} = ${inv.id} and ${s.stockEntries.voidedAt} is null)`,
        ),
      ),
    // 6. Geç gelen fatura (§8.3): başlangıçtan önceki tarihli, başlangıçtan sonra panele düşmüş; kalemi stoğa girebilecek
    db
      .select({ id: inv.id, supplier: inv.supplier, invoiceNo: inv.invoiceNo, companyWide: inv.companyWide, date: inv.date, createdAt: inv.createdAt, lines: count() })
      .from(bl)
      .innerJoin(inv, eq(inv.id, bl.invoiceId))
      .innerJoin(ln, eq(ln.productKey, bl.productKey))
      .where(and(stockLotLineWhere(), eq(inv.branchId, branchId), lt(inv.date, startsOn), gte(inv.createdAt, new Date(`${addDays(startsOn, -1)}T00:00:00+03:00`))))
      .groupBy(inv.id, inv.supplier, inv.invoiceNo, inv.companyWide, inv.date, inv.createdAt),
    // 7. Bağlantının çarpanı geçersiz (sıfır ya da eksi): miktar malzemenin birimine çevrilemiyor
    db
      .select({
        productKey: bl.productKey,
        productName: min(bl.productName),
        ingredient: ing.name,
        lines: count(),
        invoices: sql<number>`count(distinct ${inv.id})`.mapWith(Number),
        first: min(inv.date),
        last: max(inv.date),
      })
      .from(bl)
      .innerJoin(inv, eq(inv.id, bl.invoiceId))
      .innerJoin(ln, eq(ln.productKey, bl.productKey))
      .innerJoin(ing, eq(ing.id, ln.ingredientId))
      .where(and(own, cafeCategory(inv.category), lte(ln.factor, 0)))
      .groupBy(bl.productKey, ing.id, ing.name),
  ]);

  const raw = emptyPendingRaw();

  // 1: "hammadde değil" ürünler ve "hep hammadde değil" tedarikçileri bekleyen sayılmaz (Paraşüt'ün Bekleyen listesiyle aynı kural)
  const ignoredProducts = new Set(parseIgnored(productIgnore).map((p) => p.productKey));
  const ignoredSuppliers = new Set(parseIgnoredSuppliers(supplierIgnore).map((r) => r.supplierKey));
  const byProduct = new Map<string, PendingRawLine>();
  for (const r of unlinked) {
    if (ignoredProducts.has(r.productKey) || ignoredSuppliers.has(supplierMatchKey(r.supplier))) continue;
    const cur = byProduct.get(r.productKey);
    const first = r.first ?? startsOn;
    const last = r.last ?? first;
    if (cur) {
      cur.lines += r.lines;
      cur.invoices += r.invoices;
      if (first < cur.first) cur.first = first;
      if (last > cur.last) cur.last = last;
    } else byProduct.set(r.productKey, { key: r.productKey, name: r.productName ?? r.productKey, invoices: r.invoices, lines: r.lines, first, last });
  }
  raw.eslesmedi = [...byProduct.values()];

  const invoiceRow = (r: { id: number; supplier: string; invoiceNo: string | null; companyWide: boolean; date: string }, lines = 0): PendingRawLine => ({
    key: String(r.id),
    name: r.supplier,
    invoices: 1,
    lines,
    first: r.date,
    last: r.date,
    invoiceNo: r.invoiceNo,
    companyWide: r.companyWide,
  });
  raw["sube-yok"] = noBranch.map((r) => invoiceRow(r, r.lines));
  raw.carpan = held.map((r) => ({
    key: r.productKey,
    name: r.productName ?? r.productKey,
    ingredient: r.ingredient,
    invoices: r.invoices,
    lines: r.lines,
    first: r.first ?? startsOn,
    last: r.last ?? startsOn,
    held: r.pendingInvoices > 0 ? ("pending" as const) : ("rejected" as const),
  }));
  raw.okunmadi = unread.map((r) => invoiceRow(r));
  raw.elle = manual.map((r) => invoiceRow(r));
  // 6: başlangıçtan sonra (iş günü) panele düşenler; öncesinde gelen fatura sayımdan önce de biliniyordu
  raw.gec = late.filter((r) => businessDate(r.createdAt) >= startsOn).map((r) => invoiceRow(r, r.lines));
  raw.birim = badFactor.map((r) => ({
    key: r.productKey,
    name: r.productName ?? r.productKey,
    ingredient: r.ingredient,
    invoices: r.invoices,
    lines: r.lines,
    first: r.first ?? startsOn,
    last: r.last ?? startsOn,
    unit: "carpan" as const,
  }));
  return raw;
}
