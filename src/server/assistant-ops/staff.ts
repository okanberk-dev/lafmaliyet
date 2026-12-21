import "server-only";

import { asc, eq, inArray } from "drizzle-orm";

import { payrollFromModel } from "@/lib/bordro/payroll";
import type { PayrollSettings } from "@/lib/bordro/settings";
import { activeFromRange, createModel, type Model } from "@/lib/calc/engine";
import type { Dataset, Staff } from "@/lib/calc/types";
import { timelineOf, type PayTimeline } from "@/lib/staff-pay";
import { loadPayrollSettings } from "@/server/data/bordro";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";

/*
 * Personel kartlarının ortak okuyucuları (SALT OKUR; AS1-5, docs/ASISTAN-ISLEMLER.md § 2.6): kişinin satırı ve ücret
 * çizelgesi, adayları ve bordro maliyetinin farkı. Önizleme (preview.ts), uygulama (apply.ts) ve doğrulama (verify.ts) aynı
 * okumayı kullanır; burada hiçbir eylem çağrılmaz ve içe aktarılmaz.
 *
 * Para etkisi motorun kendi işleviyle (docs/planlar/asistan-2.md § 4.2): bordro (payrollFromModel) önce bugünkü veriyle,
 * sonra kartın yazacağı satırla kurulan modelle; fark kişinin o ayki işveren maliyetidir (brüt, işveren payları, ek ödeme ve
 * yemek kartı; part-time'da Vardiya'da çağrıldığı günle). Hiçbir hesap burada yeniden yazılmaz.
 */

export type StaffRow = typeof s.staff.$inferSelect;

/** Kişinin satırı ve ücret çizelgesi (kayıttan, taze); yoksa null */
export async function staffPayOf(id: number): Promise<{ row: StaffRow; timeline: PayTimeline } | null> {
  const [row] = await getDb().select().from(s.staff).where(eq(s.staff.id, id)).limit(1);
  if (!row) return null;
  const versions = await getDb().select().from(s.staffVersions).where(eq(s.staffVersions.staffId, id));
  return { row, timeline: timelineOf(row, versions) };
}

/** Şubelerin maaş satırları (Maaşlar'ın sırasıyla) */
export async function staffOfBranches(branchIds: readonly string[]): Promise<StaffRow[]> {
  if (!branchIds.length) return [];
  return getDb().select().from(s.staff).where(inArray(s.staff.branchId, [...branchIds])).orderBy(asc(s.staff.sortOrder), asc(s.staff.id));
}

/** Kişinin o ayki bordro maliyeti (işveren); bordronun hesap döneminden önceki ay ya da kişi o ay yoksa null */
function costIn(
  model: Pick<Model, "ds" | "monthInfo" | "staffAtMonth" | "settingsAt" | "calledDaysOf" | "asilposMealDaysOf">,
  settings: PayrollSettings,
  staffId: number,
  months: readonly string[],
): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const year of [...new Set(months.map((m) => Number(m.slice(0, 4))))]) {
    const payroll = payrollFromModel(model, year, settings);
    for (const m of months.filter((x) => Number(x.slice(0, 4)) === year)) {
      const month = payroll.get(m);
      out.set(m, month ? (month.people.find((p) => p.staffId === staffId)?.cost ?? 0) : null);
    }
  }
  return out;
}

/** Kayıttaki satır modelin kişisi olarak (src/server/data/dataset.ts'in eşlemesiyle aynı alanlar; ücret çizelgeden) */
export function staffAsModel(row: Pick<StaffRow, "id" | "name" | "kind" | "userId" | "personRef" | "startMonth" | "endMonth" | "branchId">, timeline: PayTimeline, currentMonth: string): Staff {
  return {
    id: row.id,
    name: row.name,
    ...timeline.base,
    kind: row.kind,
    userId: row.userId,
    personRef: row.personRef,
    active: activeFromRange(row.endMonth, currentMonth),
    startMonth: row.startMonth,
    endMonth: row.endMonth,
    branchId: row.branchId,
  };
}

/** Kartın yazacağı kişi: satırı (yeni kişide uydurma kimlikle) ve ücret çizelgesi */
export interface StaffEdit {
  staff: Staff;
  timeline: PayTimeline;
}

/**
 * Bordro maliyetinin farkı: şubenin modeli bugünkü veriyle ve kartın yazacağı satırla (öteki her şey aynı) kurulur, iki
 * bordroda kişinin her aydaki maliyeti okunur. `before` null: kişi yok (işe giriş). Dönüş ay ay önce ve sonra (null:
 * bordro o ayı hesaplamaz)
 */
export async function payrollCosts(branchId: string, staffId: number, edit: StaffEdit, months: readonly string[], exists = true): Promise<{ month: string; before: number | null; after: number | null }[]> {
  const [model, settings] = await Promise.all([loadModel({ scope: branchId }), loadPayrollSettings()]);
  const ds: Dataset = {
    ...model.ds,
    staff: [...model.ds.staff.filter((x) => x.id !== staffId), { ...edit.staff, ...edit.timeline.base }],
    staffVersions: [
      ...(model.ds.staffVersions ?? []).filter((v) => v.staffId !== staffId),
      ...edit.timeline.versions.map((v, i) => ({ id: -1 - i, staffId, ...v })),
    ],
  };
  const after = costIn(createModel(ds), settings, staffId, months);
  const before = exists ? costIn(model, settings, staffId, months) : new Map<string, number | null>(months.map((m) => [m, 0]));
  return months.map((m) => ({ month: m, before: before.get(m) ?? null, after: after.get(m) ?? null }));
}
