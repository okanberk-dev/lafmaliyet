// Veritabanı testlerinin eski kasa ürün listesi yazıcısı (MK4-c). Satışlar'ın dosya yükleme eylemi (importSales) kalktı;
// eski aylarda yüklenmiş satırlar ve kapsam kaydı veritabanında durur ve okunur. Okuma testleri o durumu kurmak için bunu
// kullanır: eylemin yazdığı şeyin aynısını (ay satırı, satırlar, `sales.coverage` ve şubenin kendi kaydı) bir yazıcıyla yazar,
// eylemin yetki, Z uyarısı ve işlem günlüğü işine girmez. Kapsamın son günü kuralı (modposImportRule) ve yazımı
// (writeCoverage) üretimdeki saf ve paylaşılan kodlardır; sunucu modülleri sonradan (ortam hazır olunca) içe alınır.

import { and, eq, max } from "drizzle-orm";

import { modposImportRule } from "../../src/lib/asilpos/sales";
import { createPosMappingIndex } from "../../src/lib/calc/pos-paste";
import { todayTR } from "../../src/lib/reminders";
import type { DB } from "../../src/server/db";
import * as s from "../../src/server/db/schema";

export interface EskiListeGirdi {
  month: string;
  lines: { posName: string; qty: number; revenue: number }[];
  /** Yazılan şube (şube kapsamı çerezden değil buradan) */
  branchId: string;
  /** "replace": ayın o şubedeki satırları silinip yenisi yazılır (varsayılan); "append": sona eklenir */
  mode?: "replace" | "append";
  /** Süren ayda listenin son günü (verilmezse dün); geçiş ayında en çok geçiş gününden önceki gün */
  through?: string | null;
}

export type EskiListeSonuc = { ok: true; count: number; matched: number; through: string | null } | { ok: false; error: string };

/** Eski eylemin yazdığı kayıtları yazar; AsilPOS ayında (geçiş gününden sonra) eski kural gibi reddeder */
export async function eskiListeYaz(db: DB, i: EskiListeGirdi): Promise<EskiListeSonuc> {
  const { loadBranchSwitchDay } = await import("../../src/server/asilpos/branch");
  const { writeCoverage } = await import("../../src/server/sales-coverage");
  const switchDay = await loadBranchSwitchDay(i.branchId);
  const rule = modposImportRule(i.month, switchDay, todayTR(), i.through ?? null);
  if (!rule.ok) return { ok: false, error: rule.error };
  const mode = i.mode ?? "replace";
  const index = createPosMappingIndex(await db.select().from(s.posMappings));
  let matched = 0;
  await db.insert(s.months).values({ month: i.month, branchId: i.branchId }).onConflictDoNothing();
  await db.transaction(async (tx) => {
    if (mode === "replace") await tx.delete(s.salesLines).where(and(eq(s.salesLines.month, i.month), eq(s.salesLines.branchId, i.branchId)));
    const [{ m }] = await tx
      .select({ m: max(s.salesLines.sortOrder) })
      .from(s.salesLines)
      .where(and(eq(s.salesLines.month, i.month), eq(s.salesLines.branchId, i.branchId)));
    const base = mode === "replace" ? 0 : (m ?? 0);
    await tx.insert(s.salesLines).values(
      i.lines.map((l, k) => {
        const mp = index.get(l.posName);
        if (mp && (mp.productId || mp.isService)) matched++;
        return {
          month: i.month,
          branchId: i.branchId,
          posName: l.posName.trim().replace(/\s+/g, " "),
          qty: l.qty,
          revenue: l.revenue,
          productId: mp?.productId ?? null,
          isService: mp?.isService ?? false,
          sortOrder: base + k + 1,
        };
      }),
    );
    await writeCoverage(tx, i.branchId, i.month, rule.through);
  });
  return { ok: true, count: i.lines.length, matched, through: rule.through };
}
