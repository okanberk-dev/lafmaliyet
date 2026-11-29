import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { and, asc, count, countDistinct, desc, eq, gte, inArray, isNull, lte, max, min, sql } from "drizzle-orm";

import { modposFoyInput } from "@/lib/asilpos/modpos-gunler";
import {
  matchModposProduct,
  modposImportFingerprintInput,
  previewModposImport,
  type ModposImportDay,
  type ModposImportLine,
  type ModposImportMonth,
  type ModposImportPreview,
  type ModposProductMatch,
} from "@/lib/asilpos/modpos-ice-aktarim";
import { modposImportRule } from "@/lib/asilpos/sales";
import { createPosMappingIndex } from "@/lib/calc/pos-paste";
import { todayTR } from "@/lib/reminders";
import { schema as s, type DB } from "@/server/db";
import { loadModposSheets } from "@/server/modpos/store";
import { writeCoverage } from "@/server/sales-coverage";

import { loadBranchSwitchDay } from "./branch";

/**
 * ModPOS geçmişini içe aktarma, veritabanı tarafı (docs/ASILPOS.md › ModPOS geçmişini içe aktarma). Kurallar ve dosyanın
 * okunuşu saf dosyada (src/lib/asilpos/modpos-ice-aktarim.ts); yetki ve işlem geçmişi sunucu eyleminde
 * (src/server/actions/modpos-gecmis.ts). Kasa raporu ve föy satırlarına hiç yazılmaz.
 */

/** Bir ayın ürün listesinin önizlemedeki yeri: yazılır, listesi zaten var (dokunulmaz) ya da AsilPOS'un ayı (alınmaz) */
export type ModposMonthStatus = "yeni" | "var" | "gecis";

export interface ModposMonthPlan {
  month: string;
  status: ModposMonthStatus;
  through: string | null;
  lines: number;
  /** Ürüne bağlanan (hafızadan ya da ad ve boydan), HİZMET, bağlanmayan satır */
  matched: number;
  service: number;
  unmatched: number;
  revenue: number;
  /** Gerekçe (var / gecis) */
  note: string | null;
}

/** Yazılacak ayın satırları ve eşlemeleri (yalnız sunucuda) */
export interface ModposMonthWrite {
  month: string;
  through: string | null;
  lines: (ModposImportLine & { match: ModposProductMatch })[];
}

/** Bağlanmayan ad (bütün yazılacak aylarda toplam), önerisiyle */
export interface ModposUnmatchedName {
  posName: string;
  qty: number;
  revenue: number;
  suggestions: string[];
}

/** Önizlemenin sonucu ve onayın beklediği parmak izi */
export interface ModposImportPlan extends ModposImportPreview {
  switchDay: string | null;
  fingerprint: string;
  months: ModposMonthPlan[];
  monthWrites: ModposMonthWrite[];
  unmatched: ModposUnmatchedName[];
}

/** Bir içe aktarma (Ayarlar'daki liste) */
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

export function modposImportFingerprint(branchId: string, days: readonly ModposImportDay[], months: readonly ModposImportMonth[] = []): string {
  return createHash("sha256")
    .update(modposImportFingerprintInput(branchId, days, months))
    .digest("hex")
    .slice(0, 32);
}

const UNMATCHED_SHOWN = 40;

/** Ürün listelerinin planı: ay ay durum, eşleme ve bağlanmayan adlar */
async function planMonths(db: DB, branchId: string, switchDay: string | null, months: readonly ModposImportMonth[], today: string) {
  if (!months.length)
    return {
      months: [] as ModposMonthPlan[],
      monthWrites: [] as ModposMonthWrite[],
      unmatched: [] as ModposUnmatchedName[],
    };
  const [existing, mappings, products] = await Promise.all([
    db
      .select({ month: s.salesLines.month, n: count() })
      .from(s.salesLines)
      .where(
        and(
          eq(s.salesLines.branchId, branchId),
          inArray(
            s.salesLines.month,
            months.map((m) => m.month),
          ),
        ),
      )
      .groupBy(s.salesLines.month),
    db.select().from(s.posMappings),
    db
      .select({
        id: s.products.id,
        name: s.products.name,
        size: s.products.size,
      })
      .from(s.products),
  ]);
  const index = createPosMappingIndex(mappings);
  const memory = (posName: string) => {
    const m = index.get(posName);
    return m ? { productId: m.productId ?? null, isService: m.isService } : undefined;
  };
  const plans: ModposMonthPlan[] = [];
  const writes: ModposMonthWrite[] = [];
  const missing = new Map<string, ModposUnmatchedName>();
  for (const m of months) {
    const revenue = Math.round(m.lines.reduce((a, l) => a + Math.round(l.revenue * 100), 0)) / 100;
    const base = {
      month: m.month,
      lines: m.lines.length,
      revenue,
      matched: 0,
      service: 0,
      unmatched: 0,
    };
    const rule = modposImportRule(m.month, switchDay, today, m.through);
    if (!rule.ok) {
      plans.push({ ...base, status: "gecis", through: null, note: rule.error });
      continue;
    }
    const had = existing.find((e) => e.month === m.month)?.n ?? 0;
    if (had > 0) {
      plans.push({
        ...base,
        status: "var",
        through: rule.through,
        note: `Satışlar'da bu ayın ${had} satırı var: dokunulmaz`,
      });
      continue;
    }
    const lines = m.lines.map((l) => ({
      ...l,
      match: matchModposProduct(l, memory, products),
    }));
    for (const l of lines) {
      if (l.match.isService) base.service++;
      else if (l.match.productId !== null) base.matched++;
      else {
        base.unmatched++;
        const row = missing.get(l.posName) ?? {
          posName: l.posName,
          qty: 0,
          revenue: 0,
          suggestions: l.match.kind === "yok" ? l.match.suggestions : [],
        };
        row.qty += l.qty;
        row.revenue = Math.round((row.revenue + l.revenue) * 100) / 100;
        missing.set(l.posName, row);
      }
    }
    plans.push({ ...base, status: "yeni", through: rule.through, note: null });
    writes.push({ month: m.month, through: rule.through, lines });
  }
  const unmatched = [...missing.values()].sort((a, b) => b.revenue - a.revenue).slice(0, UNMATCHED_SHOWN);
  return { months: plans, monthWrites: writes, unmatched };
}

/** Şubenin dosyanın aralığındaki kasa raporu, kapanmış föy ve içe aktarılmış günleri; önizleme */
export async function planModposImport(
  db: DB,
  branchId: string,
  days: readonly ModposImportDay[],
  months: readonly ModposImportMonth[] = [],
  today: string = todayTR(),
): Promise<ModposImportPlan> {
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
  const products = await planMonths(db, branchId, switchDay, months, today);
  return {
    ...preview,
    ...products,
    switchDay,
    fingerprint: modposImportFingerprint(branchId, days, months),
  };
}

/**
 * Önizlemenin yazılacak günlerini ve ürün listelerini tek işlemde yazar: aynı (şube, gün) önceden içe aktarılmışsa
 * satır yeni içe aktarmanınki olur; ürün listesi yalnız şubenin o ayda hiç satırı yoksa yazılır (işlemin içinde yeniden
 * bakılır: önizlemeden sonra Satışlar'dan yüklenen ay ezilmez), ayın kaydı açılır ve listenin son günü Satışlar'ın
 * kuralıyla yazılır. Dönüş: içe aktarmanın kimliği, yazılan gün, ay ve satır sayısı.
 */
export async function writeModposImport(
  db: DB,
  input: {
    branchId: string;
    days: readonly ModposImportDay[];
    monthWrites?: readonly ModposMonthWrite[];
    by: string;
    fileName: string | null;
  },
): Promise<{
  batch: string;
  written: number;
  months: number;
  lines: number;
  skippedMonths: string[];
}> {
  const batch = randomUUID();
  const monthWrites = input.monthWrites ?? [];
  const now = new Date();
  let months = 0;
  let lines = 0;
  const skippedMonths: string[] = [];
  await db.transaction(async (tx) => {
    for (const m of monthWrites) {
      const [{ n }] = await tx
        .select({ n: count() })
        .from(s.salesLines)
        .where(and(eq(s.salesLines.branchId, input.branchId), eq(s.salesLines.month, m.month)));
      if (n > 0) {
        skippedMonths.push(m.month);
        continue;
      }
      await tx.insert(s.months).values({ month: m.month, branchId: input.branchId }).onConflictDoNothing();
      await tx.insert(s.salesLines).values(
        m.lines.map((l, i) => ({
          month: m.month,
          branchId: input.branchId,
          posName: l.posName,
          qty: l.qty,
          revenue: l.revenue,
          productId: l.match.productId,
          isService: l.match.isService,
          sortOrder: i + 1,
          importBatch: batch,
        })),
      );
      await writeCoverage(tx, input.branchId, m.month, m.through);
      months++;
      lines += m.lines.length;
    }
    for (let i = 0; i < input.days.length; i += 200) {
      const chunk = input.days.slice(i, i + 200);
      await tx
        .insert(s.modposImportDays)
        .values(chunk.map((d) => ({ ...d, branchId: input.branchId, batch })))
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
    const writtenMonths = monthWrites.map((m) => m.month).filter((m) => !skippedMonths.includes(m));
    await tx.insert(s.modposImports).values({
      batch,
      branchId: input.branchId,
      importedAt: now,
      importedBy: input.by,
      fileName: input.fileName,
      summary: {
        days: input.days.length,
        months: writtenMonths,
        lines,
        from: dates[0] ?? null,
        to: dates.at(-1) ?? null,
      },
    });
  });
  return { batch, written: input.days.length, months, lines, skippedMonths };
}

/**
 * İçe aktarmanın şu an onda kalan günlerini (sonraki bir içe aktarmanın üstüne yazdığı günler onundur) ve yazdığı ürün
 * satırlarını siler, tek işlemde. Ayın kaydı ve listenin son günü kaydı kalır (satırsız ay ürün bloğuna girmez).
 */
export async function undoModposImport(
  db: DB,
  batch: string,
): Promise<{
  branchId: string | null;
  deleted: number;
  lines: number;
  months: string[];
  from: string | null;
  to: string | null;
}> {
  return db.transaction(async (tx) => {
    const gone = await tx.delete(s.modposImportDays).where(eq(s.modposImportDays.batch, batch)).returning({
      branchId: s.modposImportDays.branchId,
      date: s.modposImportDays.date,
    });
    const goneLines = await tx.delete(s.salesLines).where(eq(s.salesLines.importBatch, batch)).returning({
      branchId: s.salesLines.branchId,
      month: s.salesLines.month,
    });
    await tx
      .update(s.modposImports)
      .set({ undoneAt: new Date() })
      .where(and(eq(s.modposImports.batch, batch), isNull(s.modposImports.undoneAt)));
    const dates = gone.map((g) => g.date).sort();
    return {
      branchId: gone[0]?.branchId ?? goneLines[0]?.branchId ?? null,
      deleted: gone.length,
      lines: goneLines.length,
      months: [...new Set(goneLines.map((l) => l.month))].sort(),
      from: dates[0] ?? null,
      to: dates.at(-1) ?? null,
    };
  });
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
