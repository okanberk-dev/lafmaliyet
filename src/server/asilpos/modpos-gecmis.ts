import "server-only";

import { and, asc, count, countDistinct, desc, eq, gte, inArray, isNull, lte, max, min } from "drizzle-orm";

import type { ModposImportDay } from "@/lib/asilpos/modpos-ice-aktarim";
import { schema as s, type DB } from "@/server/db";

/**
 * Eski kasadan içe aktarılmış günlerin ve içe aktarma başlıklarının OKUNMASI (docs/ASILPOS.md › Eski kasa geçmişi). Günler
 * 29 Kasım 2026'da Ayarlar'dan dosyayla içe aktarılmıştı; MK4-c'de o ekran, içe aktarma ve "Geri al" kalktı: veri
 * (modpos_import_days, modpos_imports) yerinde durur, kasaya giden uç (modpos-gunler.ts) ve Kasa ekranı (kasa/page.tsx)
 * bu okumaları kullanır. Yazan yol yoktur.
 */

/** Bir içe aktarma (başlık ve şu an kalan gün, ay, satır sayıları) */
export interface ModposImportBatch {
  batch: string;
  branchId: string;
  /** Günlerin aralığı (gün yoksa boş) */
  from: string;
  to: string;
  days: number;
  /** Ürün listesi yazılan ay ve satır sayısı */
  months: number;
  lines: number;
  at: Date;
  by: string;
  fileName: string | null;
}

/** Geri alınmamış içe aktarmalar, en yenisi önce (en çok `limit`); gün, ay ve satır sayısı şu an kalanlar */
export async function listModposImports(db: DB, limit = 20): Promise<ModposImportBatch[]> {
  const heads = await db.select().from(s.modposImports).where(isNull(s.modposImports.undoneAt)).orderBy(desc(s.modposImports.importedAt)).limit(limit);
  if (!heads.length) return [];
  const ids = heads.map((h) => h.batch);
  const [days, lines] = await Promise.all([
    db
      .select({
        batch: s.modposImportDays.batch,
        from: min(s.modposImportDays.date),
        to: max(s.modposImportDays.date),
        n: count(),
      })
      .from(s.modposImportDays)
      .where(inArray(s.modposImportDays.batch, ids))
      .groupBy(s.modposImportDays.batch),
    db
      .select({
        batch: s.salesLines.importBatch,
        months: countDistinct(s.salesLines.month),
        n: count(),
      })
      .from(s.salesLines)
      .where(inArray(s.salesLines.importBatch, ids))
      .groupBy(s.salesLines.importBatch),
  ]);
  return heads.map((h) => {
    const d = days.find((x) => x.batch === h.batch);
    const l = lines.find((x) => x.batch === h.batch);
    return {
      batch: h.batch,
      branchId: h.branchId,
      from: d?.from ?? "",
      to: d?.to ?? "",
      days: Number(d?.n ?? 0),
      months: Number(l?.months ?? 0),
      lines: Number(l?.n ?? 0),
      at: h.importedAt,
      by: h.importedBy,
      fileName: h.fileName,
    };
  });
}

/** Şubenin [from, to] içindeki içe aktarılmış günleri, güne göre (uç okur) */
export async function loadImportedDays(db: DB, branchId: string, from: string, to: string): Promise<ModposImportDay[]> {
  return db
    .select({
      date: s.modposImportDays.date,
      zNo: s.modposImportDays.zNo,
      receipts: s.modposImportDays.receipts,
      cash: s.modposImportDays.cash,
      card: s.modposImportDays.card,
      mealCard: s.modposImportDays.mealCard,
      online: s.modposImportDays.online,
      other: s.modposImportDays.other,
      discounts: s.modposImportDays.discounts,
      offRevenue: s.modposImportDays.offRevenue,
      vat: s.modposImportDays.vat,
    })
    .from(s.modposImportDays)
    .where(and(eq(s.modposImportDays.branchId, branchId), gte(s.modposImportDays.date, from), lte(s.modposImportDays.date, to)))
    .orderBy(asc(s.modposImportDays.date));
}
