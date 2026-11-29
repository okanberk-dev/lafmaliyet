import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { and, asc, count, desc, eq, gte, lte, max, min, sql } from "drizzle-orm";

import { modposFoyInput } from "@/lib/asilpos/modpos-gunler";
import {
  modposImportFingerprintInput,
  previewModposImport,
  type ModposImportDay,
  type ModposImportPreview,
} from "@/lib/asilpos/modpos-ice-aktarim";
import { schema as s, type DB } from "@/server/db";
import { loadModposSheets } from "@/server/modpos/store";

import { loadBranchSwitchDay } from "./branch";

/**
 * ModPOS geçmişini içe aktarma, veritabanı tarafı (docs/ASILPOS.md › ModPOS geçmişini içe aktarma). Kurallar ve dosyanın
 * okunuşu saf dosyada (src/lib/asilpos/modpos-ice-aktarim.ts); yetki ve işlem geçmişi sunucu eyleminde
 * (src/server/actions/modpos-gecmis.ts). Kasa raporu ve föy satırlarına hiç yazılmaz.
 */

/** Önizlemenin sonucu ve onayın beklediği parmak izi */
export interface ModposImportPlan extends ModposImportPreview {
  switchDay: string | null;
  fingerprint: string;
}

/** Bir içe aktarma (Ayarlar'daki liste) */
export interface ModposImportBatch {
  batch: string;
  branchId: string;
  from: string;
  to: string;
  days: number;
  at: Date;
  by: string;
  fileName: string | null;
}

export function modposImportFingerprint(branchId: string, days: readonly ModposImportDay[]): string {
  return createHash("sha256").update(modposImportFingerprintInput(branchId, days)).digest("hex").slice(0, 32);
}

/** Şubenin dosyanın aralığındaki kasa raporu, kapanmış föy ve içe aktarılmış günleri; önizleme */
export async function planModposImport(db: DB, branchId: string, days: readonly ModposImportDay[]): Promise<ModposImportPlan> {
  const switchDay = await loadBranchSwitchDay(branchId, db);
  const from = days[0]?.date ?? "0000-01-01";
  const to = days.at(-1)?.date ?? "0000-01-01";
  const [reports, sheets, imported] = await Promise.all([
    db
      .select({ date: s.cashReports.date })
      .from(s.cashReports)
      .where(and(eq(s.cashReports.branchId, branchId), gte(s.cashReports.date, from), lte(s.cashReports.date, to))),
    loadModposSheets(from, to, db, { branchId }),
    db
      .select({ date: s.modposImportDays.date })
      .from(s.modposImportDays)
      .where(and(eq(s.modposImportDays.branchId, branchId), gte(s.modposImportDays.date, from), lte(s.modposImportDays.date, to))),
  ]);
  const preview = previewModposImport(days, switchDay, {
    reports: new Set(reports.map((r) => r.date)),
    // Uçla aynı kural: yalnız kapanmış föy günü föy sayılır (açık föyün günü içe aktarılanla dolar)
    sheets: new Set(sheets.filter((sh) => sh.branchId === branchId && modposFoyInput(sh)).map((sh) => sh.day)),
    imported: new Set(imported.map((r) => r.date)),
  });
  return { ...preview, switchDay, fingerprint: modposImportFingerprint(branchId, days) };
}

/**
 * Önizlemenin yazılacak günlerini tek işlemde yazar: aynı (şube, gün) önceden içe aktarılmışsa satır yeni içe
 * aktarmanınki olur. Dönüş: içe aktarmanın kimliği ve yazılan gün sayısı.
 */
export async function writeModposImport(
  db: DB,
  input: { branchId: string; days: readonly ModposImportDay[]; by: string; fileName: string | null },
): Promise<{ batch: string; written: number }> {
  const batch = randomUUID();
  if (!input.days.length) return { batch, written: 0 };
  const now = new Date();
  await db.transaction(async (tx) => {
    for (let i = 0; i < input.days.length; i += 200) {
      const chunk = input.days.slice(i, i + 200);
      await tx
        .insert(s.modposImportDays)
        .values(chunk.map((d) => ({ ...d, branchId: input.branchId, batch, importedAt: now, importedBy: input.by, fileName: input.fileName })))
        .onConflictDoUpdate({
          target: [s.modposImportDays.branchId, s.modposImportDays.date],
          set: {
            batch,
            importedAt: now,
            importedBy: input.by,
            fileName: input.fileName,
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
  });
  return { batch, written: input.days.length };
}

/** İçe aktarmanın şu an onda kalan satırlarını siler (sonraki bir içe aktarmanın üstüne yazdığı günler onundur) */
export async function undoModposImport(db: DB, batch: string): Promise<{ branchId: string | null; deleted: number; from: string | null; to: string | null }> {
  const gone = await db.delete(s.modposImportDays).where(eq(s.modposImportDays.batch, batch)).returning({ branchId: s.modposImportDays.branchId, date: s.modposImportDays.date });
  const dates = gone.map((g) => g.date).sort();
  return { branchId: gone[0]?.branchId ?? null, deleted: gone.length, from: dates[0] ?? null, to: dates.at(-1) ?? null };
}

/** İçe aktarmalar, en yenisi önce (en çok `limit`) */
export async function listModposImports(db: DB, limit = 20): Promise<ModposImportBatch[]> {
  const rows = await db
    .select({
      batch: s.modposImportDays.batch,
      branchId: s.modposImportDays.branchId,
      from: min(s.modposImportDays.date),
      to: max(s.modposImportDays.date),
      days: count(),
      at: max(s.modposImportDays.importedAt),
      by: max(s.modposImportDays.importedBy),
      fileName: max(s.modposImportDays.fileName),
    })
    .from(s.modposImportDays)
    .groupBy(s.modposImportDays.batch, s.modposImportDays.branchId)
    .orderBy(desc(max(s.modposImportDays.importedAt)))
    .limit(limit);
  return rows.map((r) => ({
    batch: r.batch,
    branchId: r.branchId,
    from: r.from ?? "",
    to: r.to ?? "",
    days: Number(r.days),
    at: r.at ?? new Date(0),
    by: r.by ?? "",
    fileName: r.fileName ?? null,
  }));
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
