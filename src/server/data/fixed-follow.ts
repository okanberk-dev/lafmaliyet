import "server-only";

import { and, eq, inArray, like } from "drizzle-orm";
import { z } from "zod";

import { foldName, paidFixedRatesOf } from "@/lib/cash-plan";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { ayDegeriMetin } from "@/lib/month-settings-metin";
import { FIXED_REMINDER_NOTE, fixedReminderFollow } from "@/lib/reminders";
import { schema as s, type DB } from "@/server/db";
import { satirGorunur } from "@/server/kapsam-kosulu";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

// Sabit gideri izleyen hatırlatıcılar (denetim E-46): Giderler'de tutar, dönem, KDV ya da ev sahibi türü değişince (costs.ts
// saveFixedExpense) aynı kuralla güncellenir.

/**
 * Sabit gider değişince "Sabit giderlerden ekle" ile açılmış (notu FIXED_REMINDER_NOTE), adı eski ya da yeni adla aynı
 * etkin hatırlatıcılar (denetim E-46): otomatik tutarı sıradaki ödeme ayının yeni sürümüne uyar (sonraki bir aydan
 * değişiyorsa bu ayınki kalır; hatırlatıcı gideri izler, nakit planı zamdan sonra yeni tutarı öder, mesaj söyler; dönemi
 * değişirse boşalır); elle başka tutar yazılmışsa dokunulmaz, sonuç mesajında uyarılır. Kaydın işleminde
 */
export async function followFixedReminders(
  tx: Tx,
  before: typeof s.fixedExpenses.$inferSelect,
  beforeVersions: (typeof s.fixedExpenseVersions.$inferSelect)[],
  after: typeof s.fixedExpenses.$inferSelect,
): Promise<FollowResult> {
  const out: FollowResult = { updated: [], manual: [], later: [] };
  const names = new Set([foldName(before.name), foldName(after.name)]);
  const rems = (
    await tx
      .select({ id: s.reminders.id, title: s.reminders.title, amount: s.reminders.amount, dueDate: s.reminders.dueDate, repeat: s.reminders.repeat, note: s.reminders.note, branchId: s.reminders.branchId })
      .from(s.reminders)
      .where(and(eq(s.reminders.active, true), like(s.reminders.note, `${FIXED_REMINDER_NOTE}%`)))
    // Şubelerle sınırlı yöneticinin kaydı öbür şubenin aynı adlı hatırlatıcısını değiştirmez
  ).filter((r) => names.has(foldName(r.title)) && satirGorunur(r.branchId));
  if (!rems.length) return out;
  const afterVersions = await tx.select().from(s.fixedExpenseVersions).where(eq(s.fixedExpenseVersions.fixedExpenseId, before.id));
  for (const r of rems) {
    // Stopajlı kalemde hatırlatıcının tutarı bankadan çıkan nettir (stopajı muhasebeci muhtasarla öder); yurt dışı
    // hizmette KDV yok
    const year = Number(r.dueDate.slice(0, 4));
    const rated = (x: typeof before) => paidFixedRatesOf(x, year);
    const f = fixedReminderFollow(r, rated(before), beforeVersions, rated(after), afterVersions);
    if (f.kind === "update") {
      await tx.update(s.reminders).set({ amount: f.amount }).where(eq(s.reminders.id, r.id));
      out.updated.push({ id: r.id, title: r.title, from: r.amount!, to: f.amount });
    } else if (f.kind === "manual") out.manual.push({ title: r.title, amount: r.amount!, expected: f.expected });
    if (f.kind !== "manual" && f.later) out.later.push({ title: r.title, ...f.later });
  }
  return out;
}

/** Kaydın değiştirdiği hatırlatıcı: önceki tutarı ve yazılan (null: tutar boşaldı) */
export const zDegisenHatirlatici = z.object({ id: z.number().int().positive(), eski: z.number().min(0), yazilan: z.number().nullable() });
export type DegisenHatirlatici = z.output<typeof zDegisenHatirlatici>;

export interface RestoreResult {
  donen: { title: string; eski: number; yazilan: number | null }[];
  /** Tutarı bu arada değişmiş: dokunulmadı */
  kalan: { title: string }[];
}

/**
 * Sabit gider değişikliği geri alınınca (costs.ts restoreFixedExpense): yalnız verilen hatırlatıcılar, tutarları hâlâ
 * yazılansa eski tutarına döner. Silinmiş olan geçilir. Geri alma işleminin içinde
 */
export async function restoreFixedReminders(tx: Tx, degisenler: readonly DegisenHatirlatici[]): Promise<RestoreResult> {
  const out: RestoreResult = { donen: [], kalan: [] };
  if (!degisenler.length) return out;
  const r = s.reminders;
  const satirlar = await tx.select({ id: r.id, title: r.title, amount: r.amount, branchId: r.branchId }).from(r).where(inArray(r.id, degisenler.map((d) => d.id))).orderBy(r.id).for("update");
  // Şubelerle sınırlı yönetici öbür şubenin hatırlatıcısını değiştirmez (followFixedReminders gibi)
  for (const x of satirlar.filter((x) => satirGorunur(x.branchId))) {
    const { eski, yazilan } = degisenler.find((d) => d.id === x.id)!;
    if (x.amount !== yazilan) out.kalan.push({ title: x.title });
    else {
      await tx.update(r).set({ amount: eski }).where(eq(r.id, x.id));
      out.donen.push({ title: x.title, eski, yazilan });
    }
  }
  return out;
}

export interface FollowResult {
  updated: { id: number; title: string; from: number; to: number | null }[];
  manual: { title: string; amount: number; expected: number }[];
  /** Gideri izleyen hatırlatıcı: sonraki bir aydan değişen tutar (hatırlatıcı o aydan yeni tutarla sayılır) */
  later: { title: string; month: string; amount: number }[];
}

/** Sonuç mesajının hatırlatıcı cümlesi: "Ödemeler'deki “Kira” hatırlatıcısı 192.000 ₺ → 240.000 ₺." */
export function fixedReminderMessage(r: FollowResult, dil: Dil = "tr"): string | null {
  const soz = ayDegeriMetin(dil);
  const { monthLabel, tl } = bicim(dil);
  const parts = [
    ...r.updated.map((u) =>
      u.to === null
        ? soz.hatirlaticiTutariKalkti(u.title, tl(u.from))
        : soz.hatirlaticiGuncellendi(u.title, tl(u.from), tl(u.to)),
    ),
    ...r.later.map((l) => soz.hatirlaticiSonra(l.title, monthLabel(l.month), tl(l.amount))),
    ...r.manual.map((m) => soz.hatirlaticiElle(m.title, tl(m.amount), tl(m.expected))),
  ];
  return parts.length ? parts.join(" ") : null;
}

/** Geri alma iletisinin hatırlatıcı cümleleri */
export function restoredReminderMessage(r: RestoreResult, dil: Dil = "tr"): string[] {
  const soz = ayDegeriMetin(dil);
  const { tl } = bicim(dil);
  return [...r.donen.map((h) => soz.hatirlaticiGeriDondu(h.title, tl(h.eski))), ...r.kalan.map((h) => soz.hatirlaticiDokunulmadi(h.title))];
}
