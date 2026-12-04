import "server-only";

import { and, eq, gte, lte } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";

import { businessDate } from "@/lib/cash-report";
import { addDays } from "@/lib/reminders";
import { SPECIAL_AHEAD_DAYS, SPECIAL_PAST_DAYS, type SpecialDay } from "@/lib/ozel-gun";

import { branchWhereWithShared } from "./branch-scope";
import { getDb, schema as s } from "./db";

/**
 * Özel günler (special_days): yöneticinin ve personelin girdiği takvim notları — derbi, AVM etkinliği, kampanya,
 * kafe kapalı. Satış tahmini 4 Kasım 2026'da kaldırıldı; özel günler kaldı, çünkü kapalı gün akışı, Bugün ekranı,
 * zil ve komisyon ekranı bunları okuyor. Eskiden tahminin penceresi olan sınırlar burada sürüyor.
 * Özel günler ekranı 4 Aralık 2026'da kaldırıldı (L5): satırlar kalır, okuyucular (asistan, Bugün, zil) çalışır;
 * ileri tarihli kapalı günler Kasa raporu'nda (`loadClosedDaysAhead`).
 */

/* Sınırlar saf dosyada (src/lib/ozel-gun.ts): istemci bileşeni de okuyor, "server-only" oradan geçmez */
export { SPECIAL_AHEAD_DAYS, SPECIAL_MAX_AHEAD_DAYS, SPECIAL_MAX_SPAN_DAYS, SPECIAL_PAST_DAYS } from "@/lib/ozel-gun";

/** Listenin penceresi: bugünden SPECIAL_PAST_DAYS geriye, SPECIAL_AHEAD_DAYS ileriye */
export function specialWindow(today = businessDate()): { from: string; to: string } {
  return { from: addDays(today, -SPECIAL_PAST_DAYS), to: addDays(today, SPECIAL_AHEAD_DAYS) };
}

/**
 * Penceredeki özel günler (en yakın başta). `scope`: tek şube seçiliyken o şubenin ve işletme genelinin (şubesi boş)
 * günleri (şube kapsamı C P1-10; docs/SUBE.md › Özel günlerin şubesi)
 */
export async function loadSpecialDays(today = businessDate(), scope: BranchScope = ALL_BRANCHES): Promise<SpecialDay[]> {
  const { from, to } = specialWindow(today);
  const rows = await getDb()
    .select()
    .from(s.specialDays)
    .where(and(gte(s.specialDays.dateTo, from), lte(s.specialDays.dateFrom, to), branchWhereWithShared(s.specialDays.branchId, scope)))
    .orderBy(s.specialDays.dateFrom);
  return rows.map((r) => ({
    id: r.id,
    dateFrom: r.dateFrom,
    dateTo: r.dateTo,
    kind: r.kind,
    title: r.title,
    effect: r.effect,
    note: r.note,
    byStaff: r.byStaff,
    addedBy: r.byStaff ? r.createdByName : null,
    branchId: r.branchId,
  }));
}

/** Kasa raporu › İleri tarihli kapalı günler'in satırı */
export interface ClosedDayAhead {
  id: number;
  dateFrom: string;
  dateTo: string;
  /** Satırın adı (notu; boşsa "Kafe kapalı") */
  title: string;
  /** Boş = bütün şubeler (işletme geneli, eski satırlar) */
  branchId: string | null;
  /** Yarından sonra başlıyor (başlamış aralıkta false: silinirse geçmiş günleri de açık sayılır) */
  ahead: boolean;
  /** Bitmiş çok günlük aralık (son 60 gün): kafe arada açıldıysa yanlış kalmasın diye buradan silinebilir */
  ended: boolean;
  createdByName: string | null;
}

/**
 * Şubenin bugünden sonra süren `kapali` günleri (kendi ve bütün şubelerin satırı), en yakın başta. Kasa raporu ›
 * İleri tarihli kapalı günler okur (yönetici ve müdür; müdürde kasa kendi şubesi). Öteki türler (maç, AVM, kampanya)
 * gelmez: takvim notudur, ekranı kalktı.
 */
/**
 * Kapalı aralık kartta görünür ve silinebilir mi: bugünden sonra sürüyor ya da son 60 günde bitmiş çok günlük aralık
 * (tek geçmiş gün Kasa raporu'nda o günden düzeltilir). Kapalı ayın kilidi ayrıca eylemde
 */
export function closedRangeEditable(row: { dateFrom: string; dateTo: string }, today: string): boolean {
  return row.dateTo > today || (row.dateFrom < row.dateTo && row.dateTo >= addDays(today, -SPECIAL_PAST_DAYS));
}

export async function loadClosedDaysAhead(branchId: string, today = businessDate()): Promise<ClosedDayAhead[]> {
  const rows = await getDb()
    .select({
      id: s.specialDays.id,
      dateFrom: s.specialDays.dateFrom,
      dateTo: s.specialDays.dateTo,
      title: s.specialDays.title,
      branchId: s.specialDays.branchId,
      createdByName: s.specialDays.createdByName,
    })
    .from(s.specialDays)
    .where(and(eq(s.specialDays.kind, "kapali"), gte(s.specialDays.dateTo, addDays(today, -SPECIAL_PAST_DAYS)), branchWhereWithShared(s.specialDays.branchId, branchId)))
    .orderBy(s.specialDays.dateFrom, s.specialDays.id)
    .limit(100);
  return rows.filter((r) => closedRangeEditable(r, today)).map((r) => ({ ...r, ahead: r.dateFrom > today, ended: r.dateTo <= today }));
}
