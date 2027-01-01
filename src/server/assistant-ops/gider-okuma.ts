import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { createHash } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { foldName, type CashPlanState } from "@/lib/cash-plan";
import { inRange } from "@/lib/calc/engine";
import { personelKalemi } from "@/lib/calc/gider-artisi";
import type { ChannelKey } from "@/lib/commission/channels";
import { markValues } from "@/lib/commission/report";
import { giderKaydi, type GiderKaydi } from "@/lib/sabit-gider-kaydi";
import { loadClosedPeriods } from "@/server/closed-period";
import { loadCashPlanState } from "@/server/data/cash-plan";
import { loadCashSettings } from "@/server/data/cash-reports";
import { fixedAmountPlan } from "@/server/data/data-months";
import { getDb, schema as s } from "@/server/db";
import { sendableRecipients } from "@/server/notify/recipients";

/*
 * Nakit planı, ay kayıtları, sabit gider, yatırım ve kasa e-postası kartlarının kayıtları (T25 2. bölüm; SALT OKUR):
 * önizleme, bayatlık, uygulama ve doğrulama aynı işlevle okur.
 */

export type BakiyeHali = Pick<CashPlanState, "balance" | "balanceDate" | "balanceBy">;
export async function bakiyeHali(): Promise<BakiyeHali> {
  const { balance, balanceDate, balanceBy } = await loadCashPlanState();
  return { balance, balanceDate, balanceBy };
}
type TahminKaydi = { personel: boolean; branchId: string | null; aylik?: true };
/** Nakit tahmininin anahtarla (`fixed:<id>`, `expense:<id>`) bulunan kalemleri: personelin mi, şubesi. Kategori (`aylik`) işletmenindir */
export async function tahminKayitlari(): Promise<Map<string, TahminKaydi>> {
  const [f, k] = [s.fixedExpenses, s.expenseCategories];
  const [giderler, kategoriler] = await Promise.all([
    // para-kapsamı: yalnız bölüm, grup ve şube okunur; plandaki kalemle kimliğiyle eşleşir
    getDb().select({ id: f.id, section: f.section, panelGroup: f.panelGroup, branchId: f.branchId }).from(f),
    getDb().select({ id: k.id, section: k.section, panelGroup: k.panelGroup }).from(k),
  ]);
  return new Map<string, TahminKaydi>([
    ...giderler.map((x) => [`fixed:${x.id}`, { personel: personelKalemi(x), branchId: x.branchId }] as const),
    ...kategoriler.map((x) => [`expense:${x.id}`, { personel: personelKalemi(x), branchId: null, aylik: true }] as const),
  ]);
}
export const tahminDisi = async (): Promise<string[]> => (await loadCashPlanState()).excluded;

export const zHakedis = z.object({ received: z.object({ on: z.string(), amount: z.number() }).nullable(), sales: z.number().nullable(), note: z.string().nullable() });
export type Hakedis = z.output<typeof zHakedis>;
/** Kanalın ay kaydı; satır yoksa üçü de boş */
export async function hakedisOku(channel: ChannelKey, month: string): Promise<Hakedis> {
  const [r] = await getDb().select().from(s.commissionMonths).where(and(eq(s.commissionMonths.channel, channel), eq(s.commissionMonths.month, month))).limit(1);
  return zHakedis.parse(markValues(r));
}

export interface Hucre {
  amount: number | null;
  note: string | null;
}
/** Gelir-gider'in elle yazılan hücresi (işletme geneli, Türk lirası); yoksa ikisi de boş */
export async function hucreOku(month: string, rowKey: string): Promise<Hucre> {
  const [r] = await getDb().select({ amount: s.pnlEntries.amount, note: s.pnlEntries.note }).from(s.pnlEntries).where(and(eq(s.pnlEntries.month, month), eq(s.pnlEntries.rowKey, rowKey))).limit(1);
  return r ?? { amount: null, note: null };
}

export async function ayNotuOku(month: string, branchId: string): Promise<string | null> {
  const [r] = await getDb().select({ note: s.months.note }).from(s.months).where(and(eq(s.months.month, month), eq(s.months.branchId, branchId))).limit(1);
  return r?.note ?? null;
}

/** Sabit giderin tamamı, "şu aydan itibaren" değişiklikleriyle; silindiyse null */
export async function giderOku(id: number): Promise<GiderKaydi | null> {
  // para-kapsamı: tek kalem, kimliğiyle; şubesinin para birimi kartın kapısında
  const [r] = await getDb().select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id)).limit(1);
  if (!r) return null;
  return giderKaydi(r, await getDb().select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, id)));
}

/** Kaydın kartın onayından sonraki hâli, yazmadan: tutarın tabana mı sürüme mi yazılacağı eylemin kararıyla (fixedAmountPlan) */
export async function giderSonrasi(once: GiderKaydi, sonra: Pick<GiderKaydi, "name" | "section" | "period" | "amount" | "note">, ay: string): Promise<GiderKaydi> {
  const { period, amount, ...alanlar } = sonra;
  const plan = await fixedAmountPlan(getDb(), { base: once, versions: once.surumler, next: sonra, effectiveFrom: ay, startMonth: once.startMonth, branchId: once.branchId });
  if (plan.action === "none") return { ...once, ...alanlar };
  if (plan.action === "base") return { ...once, ...sonra, surumler: plan.clearVersions ? [] : once.surumler };
  const kalan = once.surumler.filter((v) => v.fromMonth !== plan.fromMonth);
  return giderKaydi({ ...once, ...alanlar }, plan.action === "delete" ? kalan : [...kalan, { fromMonth: plan.fromMonth, period, amount }]);
}

type Aralik = Pick<GiderKaydi, "startMonth" | "endMonth">;
/** Kalemin hesaba girip girmediği değişecek kapalı aylar (bitiş ayı değişince); `sonra` verilmezse kalemin girdiği bütün kapalı aylar */
export async function etkilenenKapaliAylar(once: Aralik, sonra?: Aralik): Promise<string[]> {
  return Object.keys((await loadClosedPeriods()).months)
    .filter((m) => (sonra ? inRange(once, m) !== inRange(sonra, m) : inRange(once, m)))
    .sort();
}

/** Kaleme elle yazılmış Gelir-gider hücreleri: `ay`ınki var mı, sonrakiler kaç tane */
export async function elleHucreler(id: number, ay: string): Promise<{ buAy: boolean; sonraki: number }> {
  const aylar = (await getDb().select({ month: s.pnlEntries.month }).from(s.pnlEntries).where(eq(s.pnlEntries.rowKey, `fixed:${id}`))).map((r) => r.month);
  return { buAy: aylar.includes(ay), sonraki: aylar.filter((m) => m > ay).length };
}

export const zYatirim = z.object({ name: z.string(), amount: z.number(), date: z.string().nullable(), note: z.string().nullable(), branchId: z.string().nullable() });
export type Yatirim = z.output<typeof zYatirim>;
export async function yatirimOku(id: number): Promise<Yatirim | null> {
  // para-kapsamı: tek kayıt, kimliğiyle; şubesinin para birimi kartın kapısında
  const [r] = await getDb().select().from(s.investments).where(eq(s.investments.id, id)).limit(1);
  return r ? zYatirim.parse(r) : null;
}

/** Aynı ad, tutar, tarih ve şubeyle kayıtlı yatırım var mı (eylemin `tek` denetimiyle aynı kural) */
export async function yatirimVar(y: Omit<Yatirim, "note">): Promise<boolean> {
  // para-kapsamı: tutarı ve adıyla tek kayıt aranır, toplanmaz
  const rows = await getDb().select().from(s.investments).where(eq(s.investments.amount, y.amount));
  return rows.some((r) => foldName(r.name) === foldName(y.name) && r.date === y.date && r.branchId === y.branchId);
}

/** Kasa raporunun e-postasının durumu ve bugün gidecek alıcılar. `ozet`: adresler karta ve plana yazılmaz, yalnız özeti karşılaştırılır */
export async function kasaEpostasi(id: number) {
  const c = s.cashReports;
  const [r] = await getDb().select({ status: c.emailStatus, revision: c.revision, branchId: c.branchId }).from(c).where(eq(c.id, id)).limit(1);
  if (!r) return null;
  const ayar = await loadCashSettings(r.branchId);
  const acik = ayar.emailEnabled && ayar.recipients.length > 0;
  const { to } = acik ? await sendableRecipients(getDb(), ayar.recipients, { subeler: [r.branchId] }) : { to: [] };
  return { status: r.status, revision: r.revision, acik, sayi: to.length, ozet: createHash("sha256").update([...to].map((x) => x.toLowerCase()).sort().join("\n")).digest("hex").slice(0, 24) };
}
