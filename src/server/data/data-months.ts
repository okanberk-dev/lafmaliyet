import "server-only";

import { and, eq, inArray, lt } from "drizzle-orm";

import { ALL_BRANCHES, yabanciParaKapsami } from "@/lib/branches";
import { planVersionChange, type VersionPlan } from "@/lib/calc/engine";
import { resolveMonths, tillMonths } from "@/lib/cash-month";
import { businessDate } from "@/lib/cash-report";
import { addDays } from "@/lib/reminders";
import type { GiderKaydi } from "@/lib/sabit-gider-kaydi";
import { paraBranchWhere, paraKutugu, withBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { tillRows } from "@/server/data/cash-reports";
import { schema as s, type DB } from "@/server/db";

type Db = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];

// Maaşın ve sabit giderin geçmişini koruyan aylar (costs.ts) ve sabit gider değişikliğinin tabana mı sürüme mi yazılacağı:
// eylem ve asistanın kartı (assistant-ops/gider-okuma.ts) aynı kararı okur. SALT OKUR

/**
 * Hesabı olan aylar: açık günü olan ay (elle yazılmış ya da kasa raporlarından; giderler/history-text.ts
 * closedDataMonths ile aynı etkin değer) ya da gelir-gider tablosunda elle giriş olan ay. `before` verilirse yalnızca o
 * aydan önceki (kapanmış) aylar. Kasa raporlarından açık günü gelen ay da veri ayıdır: maaş ve sabit gider sürümü onu
 * geriye dönük değiştirmesin.
 */
export async function dataMonths(tx: Db, before?: string, sube: string | null = null): Promise<string[]> {
  // ŞUBE SEÇİMİNDEN BAĞIMSIZ okunur (withBranchScope ile "hepsi"). Çıktısının gittiği her yer bir SİLME /
  // DEĞİŞTİRME ENGELİ: saveStaff, staffDeleteBlockers, deleteFixedExpense, fixedDeleteBlockers — artı ay
  // seçicisinin ilk veri ayı. Seçili şubeye göre süzülürse Marina seçiliyken `past` boşalır, staffUsedMonths
  // hiçbir ay bulmaz ve Tuzla'da maaş hesabına girmiş kişi silinebilir hale gelir (docs/SUBE.md › Neyi süzer,
  // neyi süzmez). Aynısı sabit gider için geçerli. tillRows de bu kapsamın içinde: o da ay rakamını getiriyor.
  // "Tümü" ana para biriminin aylarıdır (P4): yabancı para birimli şubenin (Nairobi) ayı Türkiye şubelerinin maaş ve
  // sabit gider engeline girmez (paraBranchWhere; tillRows da öyle okur). O şubenin sabit gideri (P10b) kendi aylarıyla
  if (sube !== null && yabanciParaKapsami(sube, await listBranches())) return ownDataMonths(tx, sube, before);
  // şube-ayrımı: costs.dataMonths
  return withBranchScope(ALL_BRANCHES, async () => {
    // Kütük istekte bir kez okunur (tillRows da aynısını okur), kasa satırlarıyla birlikte
    const [rows, till] = await Promise.all([
      paraKutugu(ALL_BRANCHES).then((branches) =>
        tx
          .select({
            month: s.months.month,
            openDays: s.months.openDays,
            posRevenue: s.months.posRevenue,
            discounts: s.months.discounts,
            offRevenue: s.months.offRevenue,
            cardShare: s.months.cardShare,
            note: s.months.note,
          })
          .from(s.months)
          .where(paraBranchWhere(s.months.branchId, ALL_BRANCHES, branches)),
      ),
      tillRows(tx),
    ]);
    const ms = resolveMonths(rows, tillMonths(till, addDays(businessDate(), -1)))
      .filter((m) => (m.openDays ?? 0) > 0 && (!before || m.month < before))
      .map((m) => ({ m: m.month }));
    const ps = await tx
      .selectDistinct({ m: s.pnlEntries.month })
      .from(s.pnlEntries)
      .where(before ? lt(s.pnlEntries.month, before) : undefined);
    return [...new Set([...ms, ...ps].map((r) => r.m))].sort();
  });
}

/**
 * Yabancı para birimli şubenin veri ayları (P10b): sabit gideri Sabit giderler'de kendi para biriminde yazılır, silme ve
 * değiştirme engeli o şubenin kendi aylarıyla kurulur: açık günü olan ayı (elle ya da kasa raporlarından) ve kendi sabit
 * giderlerinin elle hücreleri (Gelir-gider'in o şubedeki görünümü gibi, dataset.ts ownFixedCell; öteki elle hücreler
 * işletme geneli, Türk lirası). Türkiye şubelerinin ayı bu engele, bu şubenin ayı Türkiye'nin engeline (dataMonths) girmez.
 * Tek şubenin okuması: tillRows da o şubenin kasasını okur. Maaşı bu eylemlerle yazılamaz (Maaşlar "para"; paraYazilir)
 */
async function ownDataMonths(tx: Db, sube: string, before?: string): Promise<string[]> {
  return withBranchScope(sube, async () => {
    const [rows, till, keys] = await Promise.all([
      tx
        .select({
          month: s.months.month,
          openDays: s.months.openDays,
          posRevenue: s.months.posRevenue,
          discounts: s.months.discounts,
          offRevenue: s.months.offRevenue,
          cardShare: s.months.cardShare,
          note: s.months.note,
        })
        .from(s.months)
        .where(eq(s.months.branchId, sube)),
      tillRows(tx),
      ownFixedCellKeys(tx, sube),
    ]);
    const ms = resolveMonths(rows, tillMonths(till, addDays(businessDate(), -1)))
      .filter((m) => (m.openDays ?? 0) > 0 && (!before || m.month < before))
      .map((m) => ({ m: m.month }));
    const ps = keys.length
      ? await tx
          .selectDistinct({ m: s.pnlEntries.month })
          .from(s.pnlEntries)
          .where(and(before ? lt(s.pnlEntries.month, before) : undefined, inArray(s.pnlEntries.rowKey, keys)))
      : [];
    return [...new Set([...ms, ...ps].map((r) => r.m))].sort();
  });
}

/** Şubenin kendi sabit giderlerinin Gelir-gider hücre anahtarları (`fixed:<id>`, `stopaj:<id>`; dataMonths'un yabancı şubesi) */
async function ownFixedCellKeys(tx: Db, sube: string): Promise<string[]> {
  const rows = await tx.select({ id: s.fixedExpenses.id }).from(s.fixedExpenses).where(eq(s.fixedExpenses.branchId, sube));
  return rows.flatMap((f) => [`fixed:${f.id}`, `stopaj:${f.id}`]);
}

type Tutar = Pick<GiderKaydi, "period" | "amount">;
/** Sabit giderin yeni tutarı ya da dönemi nereye yazılır: tabana mı, o ayın sürümüne mi (motorun kuralı: planVersionChange) */
export async function fixedAmountPlan(
  tx: Db,
  x: { base: Tutar; versions: readonly (Tutar & { fromMonth: string })[]; next: Tutar; effectiveFrom: string; startMonth: string | null; branchId: string | null },
): Promise<VersionPlan> {
  return planVersionChange<Tutar>({
    base: x.base,
    versions: [...x.versions],
    next: x.next,
    effectiveFrom: x.effectiveFrom,
    startMonth: x.startMonth,
    // Yabancı para birimli şubenin kalemi kendi aylarıyla (dataMonths)
    firstDataMonth: (await dataMonths(tx, undefined, x.branchId))[0] ?? null,
    equal: (a, b) => a.period === b.period && Math.abs(a.amount - b.amount) < 1e-9,
  });
}
