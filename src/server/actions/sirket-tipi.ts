"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";

import { PAYROLL_SETTINGS_KEY } from "@/lib/bordro/settings";
import { ikiDilde } from "@/lib/dil/hata";
import { todayTR } from "@/lib/reminders";
import { mergeSirketAyari, parseSirketAyari, sirketAyariDegisiklikleri, sirketAyariOf, sirketAyariSorunu, type SirketAyariInput } from "@/lib/vergi/sirket";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";
import { paraAcikOlmali } from "@/server/ekran-tipi";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/**
 * Ayarlar › Şirket tipi (ve Vergi ekranındaki aynı seçim): şirket tipi, kurumda ilk kez kuruluş sorusu ve kuruluş yılı
 * (src/lib/vergi/sirket.ts). Yalnız yönetici (`requireAdmin`); para birimi Türk lirası olmayan şube seçiliyken Ayarlar
 * kapalıdır, eylem de reddeder. Ayar firma genelidir: işlem geçmişine "Ayarlar" olarak şubesiz "eski → yeni" düşer.
 *
 * Kayıt bordronun ayar kaydıdır (`tax.settings`): Ayarlar › Personel bordrosu'nun yazım deseniyle aynı danışma kilidi ve
 * satır kilidiyle okunur, bilinmeyen alanlar (bordro ayarları, eski Vergi alanları) korunarak birleştirilir
 * (mergeSirketAyari). Doğrulama kayıtlı değeri okuduktan sonra (gönderilmeyen soru ve yıl kayıtlı değerdir). Değişmeyen
 * değer yazılmaz.
 */
export async function saveCompanyType(input: SirketAyariInput) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    await paraAcikOlmali("/panel/ayarlar");
    const dil = await istekDili();
    const { changes, kayit } = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${PAYROLL_SETTINGS_KEY}))`);
      const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, PAYROLL_SETTINGS_KEY)).for("update");
      const before = parseSirketAyari(row?.value);
      const problem = sirketAyariSorunu(input, todayTR(), before, "tr");
      if (problem) throw new UserError(ikiDilde((d) => sirketAyariSorunu(input, todayTR(), before, d) ?? problem));
      const next = sirketAyariOf(input, before);
      // İşlem geçmişine Türkçesi, ekrana kişinin dilindeki
      const out = { kayit: sirketAyariDegisiklikleri(before, next, "tr"), changes: sirketAyariDegisiklikleri(before, next, dil) };
      if (!out.kayit.length) return out;
      const value = mergeSirketAyari(row?.value, next);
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
