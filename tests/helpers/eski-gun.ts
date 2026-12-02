// Veritabanı testlerinin içe aktarılmış eski kasa günü yazıcısı (MK4-c). Ayarlar › Eski kasa geçmişi ekranı (dosyayla içe
// aktarma ve "Geri al") kalktı; içe aktarılmış günler (modpos_import_days) ve başlıkları (modpos_imports) veritabanında
// durur ve kasaya giden uç ile Kasa ekranı tarafından okunur. Okuma testleri o durumu kurmak için bunu kullanır: eski
// ekranın yazdığı satırların aynısını (gün + içe aktarma başlığı) yazar, geri alma da aynı satırları siler.

import { randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";

import type { ModposImportDay } from "../../src/lib/asilpos/modpos-ice-aktarim";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

/** Günleri ve içe aktarma başlığını tek işlemde yazar; aynı (şube, gün) yeniden yazılınca satır yeni içe aktarmanınki olur */
export async function eskiGunYaz(db: DB, input: { branchId: string; days: readonly ModposImportDay[]; by?: string; fileName?: string | null }): Promise<{ batch: string }> {
  const batch = randomUUID();
  await db.transaction(async (tx) => {
    if (input.days.length) {
      await tx
        .insert(s.modposImportDays)
        .values(input.days.map((d) => ({ ...d, branchId: input.branchId, batch })))
        .onConflictDoUpdate({
          target: [s.modposImportDays.branchId, s.modposImportDays.date],
          set: {
            batch,
            zNo: sql`excluded.z_no`,
            receipts: sql`excluded.receipts`,
            cash: sql`excluded.cash`,
            card: sql`excluded.card`,
            mealCard: sql`excluded.meal_card`,
            online: sql`excluded.online`,
            other: sql`excluded.other`,
            discounts: sql`excluded.discounts`,
            offRevenue: sql`excluded.off_revenue`,
            vat: sql`excluded.vat`,
          },
        });
    }
    const dates = input.days.map((d) => d.date).sort();
    await tx.insert(s.modposImports).values({
      batch,
      branchId: input.branchId,
      importedBy: input.by ?? "Yönetici",
      fileName: input.fileName ?? null,
      summary: { days: input.days.length, months: [], lines: 0, from: dates[0] ?? null, to: dates.at(-1) ?? null },
    });
  });
  return { batch };
}

/** İçe aktarmanın şu an onda kalan günlerini siler, başlığı `undone_at` ile bırakır (eski "Geri al"ın yaptığı) */
export async function eskiGunGeriAl(db: DB, batch: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(s.modposImportDays).where(eq(s.modposImportDays.batch, batch));
    await tx
      .update(s.modposImports)
      .set({ undoneAt: new Date() })
      .where(and(eq(s.modposImports.batch, batch), isNull(s.modposImports.undoneAt)));
  });
}
