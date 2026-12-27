"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";

import {
  mergePayrollSettings,
  parsePayrollSettings,
  PAYROLL_SETTINGS_KEY,
  payrollSettingsChanges,
  payrollSettingsOf,
  payrollSettingsProblem,
  sgkEmployerOverride,
  type PayrollSettingsInput,
} from "@/lib/bordro/settings";
import { ikiDilde } from "@/lib/dil/hata";
import { todayTR } from "@/lib/reminders";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";
import { assertPayrollSettingsKeepClosed } from "@/server/staff-legal-lock";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/**
 * Ayarlar › Personel bordrosu: bordronun üç saklı ayarı (hesap döneminin başı, asgari ücret desteği, SGK işveren payının
 * elle değeri; src/lib/bordro/settings.ts). Ayarlar'ın öbür kayıtları gibi yalnız yönetici (`requireAdmin`) ve işlem
 * geçmişine "Ayarlar" olarak "eski → yeni" düşer. Ayar işletme genelidir (iki şube de kullanır): işlem geçmişi kaydı
 * şubesiz. Şubelerle sınırlı yönetici yalnız bütün Türk lirası şubeleri onunsa yazar ("isletme").
 *
 * İşlem anahtar başına danışma kilidiyle sıraya girer (satır henüz yokken `for update` kilit tutmaz; aynı anda iki ilk
 * kayıt da öncekini görsün), kayıt satır kilidiyle okunur, eski kayıttaki bordroya ait olmayan alanlar korunarak yazılır
 * (`mergePayrollSettings`; anahtar uyumluluk için `tax.settings`). Doğrulama kayıtlı değeri okuduktan sonra: dokunulmamış
 * SGK değeri yeniden sınırlanmaz (`payrollSettingsProblem` › `keepsStoredRate`). Kapanmış hesap kuralı sürümü 3 ayının
 * personel rakamı değişecekse aynı işlemde UserError ile reddedilir ve hiçbir şey yazılmaz (`assertPayrollSettingsKeepClosed`).
 * Değişmeyen değer yazılmaz.
 */
export async function savePayrollSettings(input: PayrollSettingsInput) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const dil = await istekDili();
    const { changes, kayit } = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${PAYROLL_SETTINGS_KEY}))`);
      const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, PAYROLL_SETTINGS_KEY)).for("update");
      const before = parsePayrollSettings(row?.value);
      const stored = sgkEmployerOverride(before);
      const problem = payrollSettingsProblem(input, todayTR(), stored, "tr");
      if (problem) throw new UserError(ikiDilde((d) => payrollSettingsProblem(input, todayTR(), stored, d) ?? problem));
      const next = payrollSettingsOf(input, stored);
      // İşlem geçmişine Türkçesi, ekrana kişinin dilindeki
      const out = { kayit: payrollSettingsChanges(before, next, "tr"), changes: payrollSettingsChanges(before, next, dil) };
      if (!out.kayit.length) return out;
      await assertPayrollSettingsKeepClosed(tx, before, next);
      const value = mergePayrollSettings(row?.value, next);
      await tx
        .insert(s.integrationState)
        .values({ key: PAYROLL_SETTINGS_KEY, value })
        .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
      return out;
    });
    if (kayit.length) {
      await logActivity(me, "Ayarlar", kayit.join(", "), { branchId: null });
      refresh();
    }
    return { changes };
  });
}
