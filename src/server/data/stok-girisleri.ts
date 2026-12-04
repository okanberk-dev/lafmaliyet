import "server-only";

import { and, desc, eq, gte, isNull, lte } from "drizzle-orm";

import type { LedgerMoveInput } from "@/lib/stok-defteri";
import { entryMoves, type StockEntryKind, type StockEntryRow } from "@/lib/stok-defteri/mal-girisi";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Elle stok hareketlerinin okunması (ST1-4; docs/STOK-DEFTERI.md › Mal girişi): deftere giren hareketler ve ekranın son
 * kayıt listesi. Erişim çağıranın kapısındadır; tutar alanı yalnız yöneticiye gider (`withAmount`).
 */

type Reader = Pick<DB, "select">;

/** Dönemin `[startsOn, to]` aralığındaki iptal edilmemiş satırlardan malzeme başına hareketler */
export async function loadEntryMoves(branchId: string, startsOn: string, to: string, db: Reader = getDb()): Promise<Map<number, LedgerMoveInput[]>> {
  const e = s.stockEntries;
  const rows = await db
    .select({ id: e.id, date: e.date, kind: e.kind, ingredientId: e.ingredientId, qty: e.qty, amount: e.amount, voidedAt: e.voidedAt })
    .from(e)
    .where(and(eq(e.branchId, branchId), gte(e.date, startsOn), lte(e.date, to), isNull(e.voidedAt)))
    .orderBy(e.date, e.id);
  return entryMoves(rows as StockEntryRow[], startsOn, to);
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
    })
    .from(e)
    .innerJoin(s.ingredients, eq(s.ingredients.id, e.ingredientId))
    .where(eq(e.branchId, branchId))
    .orderBy(desc(e.date), desc(e.id))
    .limit(opts.limit ?? 60);
  return rows.map(({ voidedAt, voidedBy, voidReason, amount, ...r }) => ({
    ...r,
    amount: opts.withAmount ? amount : null,
    voided: voidedAt ? { at: voidedAt, by: voidedBy, reason: voidReason } : null,
  }));
}
