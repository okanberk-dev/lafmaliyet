import "server-only";

import { and, desc, eq, gt, gte, inArray, isNull, lt, lte, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { isGoodsCategory } from "@/lib/invoice-categories";
import type { LedgerMoveInput } from "@/lib/stok-defteri";
import { entryMoves, entryRef, type EntryMoveOptions, type StockEntryKind, type StockEntryRow } from "@/lib/stok-defteri/mal-girisi";
import { getDb, schema as s, type DB } from "@/server/db";
import { readInvoiceCategories } from "@/server/invoice-categories";

/**
 * Elle stok hareketlerinin okunması (ST1-4; docs/STOK-DEFTERI.md › Mal girişi): deftere giren hareketler ve ekranın son
 * kayıt listesi. Erişim çağıranın kapısındadır; tutar alanı yalnız yöneticiye gider (`withAmount`).
 */

type Reader = Pick<DB, "select">;

/**
 * Dönemin `[startsOn, to]` aralığındaki iptal edilmemiş satırlardan malzeme başına hareketler. `opts`: gelen transferlerin
 * birim maliyeti ve kalemleri gelmiş faturalar (bağlı mal girişi yok sayılır)
 */
export async function loadEntryMoves(branchId: string, startsOn: string, to: string, db: Reader = getDb(), opts: EntryMoveOptions = {}): Promise<Map<number, LedgerMoveInput[]>> {
  const e = s.stockEntries;
  const rows = await db
    .select({ id: e.id, date: e.date, kind: e.kind, ingredientId: e.ingredientId, qty: e.qty, amount: e.amount, voidedAt: e.voidedAt, invoiceId: e.invoiceId })
    .from(e)
    .where(and(eq(e.branchId, branchId), gte(e.date, startsOn), lte(e.date, to), isNull(e.voidedAt)))
    .orderBy(e.date, e.id);
  return entryMoves(rows as StockEntryRow[], startsOn, to, opts);
}

/** Gelen transferin eşi: çıkan satırın kimliği, malzemesi ve günü (saklı kaydı dizinle aramak için) */
export interface TransferOut {
  id: number;
  ingredientId: number;
  date: string;
}

/**
 * Şubeye gelen transferlerin eşleri (§9.3): çıkan şube → (gelen satır kimliği → çıkan satır), `[startsOn, to]` aralığında,
 * iptal edilmemiş. Gelen satırın maliyeti çıkan şubenin yürüyüşünden ya da saklı kaydından okunur (transferCostsFrom)
 */
export async function loadIncomingTransfers(branchId: string, startsOn: string, to: string, db: Reader = getDb()): Promise<Map<string, Map<number, TransferOut>>> {
  const inn = s.stockEntries;
  const out = alias(s.stockEntries, "cikan");
  const rows = await db
    .select({ inId: inn.id, outId: out.id, fromBranch: out.branchId, ingredientId: out.ingredientId, date: out.date })
    .from(inn)
    .innerJoin(out, and(eq(out.transferKey, inn.transferKey), ne(out.id, inn.id), lt(out.qty, 0)))
    .where(and(eq(inn.branchId, branchId), eq(inn.kind, "transfer"), gt(inn.qty, 0), gte(inn.date, startsOn), lte(inn.date, to), isNull(inn.voidedAt)));
  const byBranch = new Map<string, Map<number, TransferOut>>();
  for (const r of rows) {
    const m = byBranch.get(r.fromBranch) ?? new Map<number, TransferOut>();
    m.set(r.inId, { id: r.outId, ingredientId: r.ingredientId, date: r.date });
    byBranch.set(r.fromBranch, m);
  }
  return byBranch;
}

/**
 * Gönderen şubenin MÜHÜRLÜ dönemlerinde saklanan transfer çıkışları (§9.3; ST1-6 dilim 2a): `outs` çıkan satırlar; dönen
 * satırlar `ref` (giris:<kimlik>), işaretli miktar ve FIFO değeri, mühür anındaki yürüyüşten (`stock_ledger_moves`). Gelen
 * transferin maliyeti, gönderenin o günü mühürlüyse buradan okunur (transferCostsFrom): mühürlü gün gönderenin güncel
 * yürüyüşünde yoktur, saklanan değer de bir daha değişmez. Gönderen alıcıdan sonra mühürlendiyse saklı çıkış alıcının saklı
 * girişine sabitlenmiştir (§18 dördüncü ön koşul); transfer değerleme farkı satırı kaynağı ayrı (`transfer-farki:…`) ve miktarsız
 * olduğundan burada okunmaz. Çıkan satırların malzemesi ve günü de süzülür: arama şubenin dizininden
 * (`stock_ledger_moves_branch_idx`: şube, malzeme, gün) gider, şubenin bütün saklı satırları taranmaz
 */
export async function loadSealedTransferOuts(branchId: string, outs: Iterable<TransferOut>, db: Reader = getDb()): Promise<{ ref: string | null; qty: number; value: number }[]> {
  return loadSealedTransferRows(branchId, "transfer_cikis", outs, db);
}

/**
 * Şubenin mühürlü dönemlerinde saklanan, verilen transfer satırlarına (kaynak tam `giris:<kimlik>`) ait `kind` türündeki
 * satırlar (transfer değerleme farkı satırının kaynağı ayrıdır, dönmez)
 */
export async function loadSealedTransferRows(branchId: string, kind: "transfer_cikis" | "transfer_giris", rows: Iterable<TransferOut>, db: Reader): Promise<{ ref: string | null; qty: number; value: number }[]> {
  const list = [...rows];
  if (!list.length) return [];
  const m = s.stockLedgerMoves;
  const p = s.stockLedgerPeriods;
  return db
    .select({ ref: m.ref, qty: m.qty, value: m.value })
    .from(m)
    .innerJoin(p, eq(p.id, m.periodId))
    .where(
      and(
        eq(m.branchId, branchId),
        inArray(m.ingredientId, [...new Set(list.map((o) => o.ingredientId))]),
        inArray(m.date, [...new Set(list.map((o) => o.date))]),
        eq(m.kind, kind),
        inArray(m.ref, [...new Set(list.map((o) => entryRef(o.id)))]),
        eq(p.status, "muhurlu"),
      ),
    );
}

/**
 * Gönderen şubeden `[startsOn, to]` günlerinde çıkan (iptal edilmemiş) transferlerin alıcı tarafında MÜHÜRDE saklı girişleri
 * (§9.3, §18 dördüncü ön koşul): çıkan satırın kaynağı (`giris:<kimlik>`) → alıcının saklı `transfer_giris` satırının miktarı
 * ve değeri. Alıcı gönderenden önce mühürlendiyse girişini o anki okumayla dondurmuştur; gönderen mühürlenirken çıkışını bu
 * değere sabitler (sealLedger `transferPins`), farkı transfer değerleme farkı satırına yazar. Alıcının girişi saklı değilse
 * (alıcı mühürlenmedi; malzeme alıcıda izlenmiyor ya da yeniden sayılmalı) çıkış sabitlenmez
 */
export async function loadSealedTransferIns(branchId: string, startsOn: string, to: string, db: Reader = getDb()): Promise<Map<string, { qty: number; value: number }>> {
  const out = s.stockEntries;
  const inn = alias(s.stockEntries, "giren");
  const rows = await db
    .select({ outId: out.id, inId: inn.id, toBranch: inn.branchId, ingredientId: inn.ingredientId, date: inn.date })
    .from(out)
    .innerJoin(inn, and(eq(inn.transferKey, out.transferKey), ne(inn.id, out.id), gt(inn.qty, 0)))
    .where(and(eq(out.branchId, branchId), eq(out.kind, "transfer"), lt(out.qty, 0), gte(out.date, startsOn), lte(out.date, to), isNull(out.voidedAt)));
  const pins = new Map<string, { qty: number; value: number }>();
  if (!rows.length) return pins;
  for (const toBranch of new Set(rows.map((r) => r.toBranch))) {
    const mine = rows.filter((r) => r.toBranch === toBranch);
    const outOf = new Map(mine.map((r) => [entryRef(r.inId), entryRef(r.outId)]));
    const stored = await loadSealedTransferRows(toBranch, "transfer_giris", mine.map((r) => ({ id: r.inId, ingredientId: r.ingredientId, date: r.date })), db);
    for (const row of stored) {
      const outRef = row.ref ? outOf.get(row.ref) : undefined;
      if (!outRef) continue;
      const prev = pins.get(outRef);
      pins.set(outRef, prev ? { qty: prev.qty + row.qty, value: prev.value + row.value } : { qty: row.qty, value: row.value });
    }
  }
  return pins;
}

/** Transfer çiftinin iki satırı (iptal ikisini birlikte kapatır) */
export async function transferRowIds(transferKey: string, db: Reader = getDb()): Promise<number[]> {
  return (await db.select({ id: s.stockEntries.id }).from(s.stockEntries).where(eq(s.stockEntries.transferKey, transferKey))).map((r) => r.id);
}

/**
 * Mal girişinin bağlanabileceği faturalar (§8.4): şubenin son 62 gündeki elle girilmiş, mal alışı kategorisindeki, kalemi
 * olmayan faturaları (en yeniden) ve her birine bağlı (iptal edilmemiş) giriş satırı sayısı
 */
export async function loadLinkableInvoices(branchId: string, since: string, db: Reader = getDb()): Promise<{ id: number; date: string; supplier: string; invoiceNo: string | null; linked: number }[]> {
  const inv = s.invoices;
  const [rows, cats] = await Promise.all([
    db
      .select({ id: inv.id, date: inv.date, supplier: inv.supplier, invoiceNo: inv.invoiceNo, category: inv.category })
      .from(inv)
      .where(and(eq(inv.branchId, branchId), eq(inv.source, "manual"), gte(inv.date, since)))
      .orderBy(desc(inv.date), desc(inv.id))
      .limit(80),
    readInvoiceCategories(db),
  ]);
  const goods = rows.filter((r) => isGoodsCategory(cats, r.category));
  if (!goods.length) return [];
  const ids = goods.map((r) => r.id);
  const [withLines, linked] = await Promise.all([
    db.select({ id: s.parasutBillLines.invoiceId }).from(s.parasutBillLines).where(inArray(s.parasutBillLines.invoiceId, ids)),
    db
      .select({ id: s.stockEntries.invoiceId })
      .from(s.stockEntries)
      .where(and(inArray(s.stockEntries.invoiceId, ids), isNull(s.stockEntries.voidedAt))),
  ]);
  const hasLines = new Set(withLines.map((r) => r.id));
  const count = new Map<number, number>();
  for (const l of linked) if (l.id !== null) count.set(l.id, (count.get(l.id) ?? 0) + 1);
  return goods.filter((r) => !hasLines.has(r.id)).map((r) => ({ id: r.id, date: r.date, supplier: r.supplier, invoiceNo: r.invoiceNo, linked: count.get(r.id) ?? 0 }));
}

/** Ekranın listesindeki satır */
export interface StockEntryListRow {
  id: number;
  date: string;
  kind: StockEntryKind;
  ingredientId: number;
  ingredientName: string;
  enteredQty: number;
  enteredUnit: string;
  /** Yalnız yöneticiye; personelde her zaman null */
  amount: number | null;
  supplier: string | null;
  note: string | null;
  source: string;
  createdByName: string | null;
  createdAt: Date;
  voided: { at: Date; by: string | null; reason: string | null } | null;
  /** Transferde öbür şube ve yön ("cikis": bu şubeden çıktı) */
  transfer: { otherBranchId: string; dir: "cikis" | "giris" } | null;
  /** Bağlı elle girilmiş fatura */
  invoice: { id: number; supplier: string; date: string } | null;
}

/** Şubenin son kayıtları (en yeniden), en çok `limit` satır */
export async function loadRecentEntries(branchId: string, opts: { withAmount: boolean; limit?: number }, db: Reader = getDb()): Promise<StockEntryListRow[]> {
  const e = s.stockEntries;
  const rows = await db
    .select({
      id: e.id,
      date: e.date,
      kind: e.kind,
      ingredientId: e.ingredientId,
      ingredientName: s.ingredients.name,
      enteredQty: e.enteredQty,
      enteredUnit: e.enteredUnit,
      amount: e.amount,
      supplier: e.supplier,
      note: e.note,
      source: e.source,
      createdByName: e.createdByName,
      createdAt: e.createdAt,
      voidedAt: e.voidedAt,
      voidedBy: e.voidedBy,
      voidReason: e.voidReason,
      qty: e.qty,
      transferKey: e.transferKey,
      invoiceId: e.invoiceId,
      invoiceSupplier: s.invoices.supplier,
      invoiceDate: s.invoices.date,
    })
    .from(e)
    .innerJoin(s.ingredients, eq(s.ingredients.id, e.ingredientId))
    .leftJoin(s.invoices, eq(s.invoices.id, e.invoiceId))
    .where(eq(e.branchId, branchId))
    .orderBy(desc(e.date), desc(e.id))
    .limit(opts.limit ?? 60);
  // Transferin öbür şubesi: eş satırın şubesi
  const keys = [...new Set(rows.map((r) => r.transferKey).filter((k): k is string => !!k))];
  const peers = keys.length
    ? await db
        .select({ key: e.transferKey, branchId: e.branchId })
        .from(e)
        .where(and(inArray(e.transferKey, keys), ne(e.branchId, branchId)))
    : [];
  const peerOf = new Map(peers.map((p) => [p.key, p.branchId]));
  return rows.map(({ voidedAt, voidedBy, voidReason, amount, qty, transferKey, invoiceId, invoiceSupplier, invoiceDate, ...r }) => ({
    ...r,
    amount: opts.withAmount ? amount : null,
    voided: voidedAt ? { at: voidedAt, by: voidedBy, reason: voidReason } : null,
    transfer: transferKey ? { otherBranchId: peerOf.get(transferKey) ?? "?", dir: qty < 0 ? ("cikis" as const) : ("giris" as const) } : null,
    invoice: invoiceId && invoiceSupplier && invoiceDate ? { id: invoiceId, supplier: invoiceSupplier, date: invoiceDate } : null,
  }));
}
