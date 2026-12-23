import "server-only";

import { eq } from "drizzle-orm";

import { WRONG_PASSWORD } from "@/lib/step-up";
import { logActivity } from "@/server/actions/log";
import { getDb, schema as s } from "@/server/db";
import { iletiCevir } from "@/server/dil";

import type { CurrentUser } from "./dal";
import type { OturumYenile } from "./iki-adim";
import { hashPassword, passwordProblem } from "./password";
import { confirmPassword, type StepUpWhere } from "./step-up";
import { expireUserTokens } from "./user-tokens";

/*
 * Kendi parolasını değiştirmenin gövdesi: tek gövde, iki kapı (iki adımlının iki-adim.ts düzeni). Panel › Hesabım
 * (src/server/actions/auth.ts › changePasswordAction, panel oturumu) ve Yönetim konsolu › Yöneticiler › Parolamı değiştir
 * (src/server/actions/yonetim-hesap.ts › konsolParolaDegistir, konsol oturumu). Kapı kişiyi (`me`) bulur ve oturum
 * sürümünü artırıp kendi oturumunu yenileyen işlevi (`rotate`) verir: bu cihaz açık kalır, öteki oturumlar kapanır.
 * Bu dosya bilerek "use server" değil: istemciden çağrılamaz.
 */

export type PasswordState = { error?: string; ok?: boolean };

/**
 * Mevcut parola (Hesabım'ın onay payı, step-up.ts), yeni parola ve tekrarı. Parola kuralı ve tekrar onaydan önce
 * denetlenir (yazım hatası onay hakkından düşmez). Başarıda bekleyen sıfırlama / davet bağlantıları ve öteki oturumlar
 * kapanır, işlem geçmişine yazılır (parola yazılmaz). `where`: yanlış mevcut parolanın işlem geçmişindeki yeri
 */
export async function parolayiDegistir(me: CurrentUser, formData: FormData, rotate: OturumYenile, where: StepUpWhere = "Hesabım"): Promise<PasswordState> {
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const repeat = String(formData.get("repeat") ?? "");
  const problem = passwordProblem(next, me.email);
  if (problem) return iletiCevir({ error: problem });
  if (next !== repeat) return iletiCevir({ error: "Yeni parolalar aynı değil" });
  const c = await confirmPassword(me, current, where);
  if (!c.ok) return iletiCevir({ error: c.error === WRONG_PASSWORD ? "Mevcut parola hatalı" : c.error });
  await getDb().update(s.users).set({ passwordHash: await hashPassword(next) }).where(eq(s.users.id, me.id));
  // Bekleyen sıfırlama / davet bağlantıları eski parolayla birlikte geçersiz olur
  await expireUserTokens(me.id);
  await rotate(me.id);
  await logActivity(me, "Parola değiştirildi", me.email);
  return { ok: true };
}
