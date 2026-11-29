// Veritabanı testlerinin ModPOS föyü: canlı bağlantı (ve föyü yazan src/server/modpos/store.ts storeFoy) 29 Kasım 2026'da
// kaldırıldı (docs/planlar/modpos-kaldirma.md); geçmişi okuyan testler saklanmış föyü bu yardımcıyla kurar. Satır
// eski yazımın biçimindedir (durum, kesinlik; aynı gün yeniden yazılınca içerik ve sürüm değişir).

import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";

import type { KasaFoyu } from "../../src/lib/modpos/foy";
import { isFinalFoy, sheetCanonical, sheetState } from "../../src/lib/modpos/z";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

/** Föyü (gün, şube) satırına yazar; varsa içeriği değiştirir ve sürümü artırır (kesinleşmiş gün kesin kalır) */
export async function storeFoy(db: DB, foy: KasaFoyu, fetchedAt: Date, raw: string | null = null, branchId = "tuzla"): Promise<void> {
  const final = isFinalFoy(foy, fetchedAt);
  const generatedAt = foy.olusturulma ? new Date(foy.olusturulma) : null;
  await db
    .insert(s.modposCashSheets)
    .values({
      day: foy.kasaGunu,
      branchId,
      sheet: foy,
      state: sheetState(foy),
      final,
      fingerprint: createHash("sha256").update(sheetCanonical(foy)).digest("hex"),
      revision: 1,
      generatedAt,
      fetchedAt,
      changedAt: fetchedAt,
      raw,
    })
    .onConflictDoUpdate({
      target: [s.modposCashSheets.day, s.modposCashSheets.branchId],
      set: {
        sheet: foy,
        state: sheetState(foy),
        final: sql`${s.modposCashSheets.final} or ${final}`,
        revision: sql`${s.modposCashSheets.revision} + 1`,
        generatedAt,
        fetchedAt,
        changedAt: fetchedAt,
        raw,
      },
    });
}
