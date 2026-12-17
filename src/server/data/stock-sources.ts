import "server-only";

import { and, eq, gte, lte } from "drizzle-orm";

import { schema as s, type DB } from "@/server/db";

/**
 * Şubenin stok çıkışlarının kaynak satırları, bir gün aralığında: gelen AsilPOS gün sonları, gün sonunun ürün satırları
 * ve panele girilmiş zayi / ikram; sürekli stok defteri (src/server/data/stok-defteri.ts) okur, yalnız okur. Süzgeçler
 * Tahmini stoğun okuyucusuyla (src/server/data/stock-estimate.ts) aynı: şube + gün aralığı. Tahmini stok K10 gereği
 * paralel ayda olduğu gibi kalır (tests/stok-tahmini.test.ts kaynağını metinle denetler); ST1-6b onu bu modüle taşır.
 */

type Reader = Pick<DB, "select">;

/** Şubenin gün sonu gelen günleri (pos_day_reports), `from`–`to` */
export function loadBranchDayReports(db: Reader, branchId: string, from: string, to: string) {
  const r = s.posDayReports;
  return db
    .select({ date: r.date })
    .from(r)
    .where(and(eq(r.branchId, branchId), gte(r.date, from), lte(r.date, to)));
}

/**
 * Şubenin gün sonu ürün satırları (pos_daily_sales), `from`–`to`. Ürün gün sonu yazılırken bulunur (resolvePosLine);
 * sonradan yapılan eşleştirme satırı bağlar (src/server/asilpos/rematch.ts). Sitenin kalemi ve boyu okuma anında yeniden
 * bağlamak için gelir; perakende kimliği (KP-20b) de: kimlikli mağaza satırı okuma anında panelin ürününe bağlanmaz
 */
export function loadBranchDailySales(db: Reader, branchId: string, from: string, to: string) {
  const d = s.posDailySales;
  return db
    .select({ date: d.date, posName: d.posName, productId: d.productId, siteMenuId: d.siteMenuId, slot: d.slot, isService: d.isService, qty: d.qty, perakendeKimligi: d.perakendeKimligi })
    .from(d)
    .where(and(eq(d.branchId, branchId), gte(d.date, from), lte(d.date, to)));
}

/** Şubenin panele girilmiş zayi ve ikram kayıtları (waste_entries), `from`–`to` */
export function loadBranchPanelWaste(db: Reader, branchId: string, from: string, to: string) {
  const w = s.wasteEntries;
  return db
    .select({ id: w.id, date: w.date, kind: w.kind, productId: w.productId, ingredientId: w.ingredientId, name: w.name, qty: w.qty, factor: w.factor })
    .from(w)
    .where(and(eq(w.branchId, branchId), gte(w.date, from), lte(w.date, to)));
}
