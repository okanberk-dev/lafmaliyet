import "server-only";

import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { after } from "next/server";

import { isAnaAdmin } from "@/lib/asil-yonetici";
import { dateTimeTR } from "@/lib/format";
import { KILIT_EPOSTA_ARALIK_DK } from "@/lib/giris-kilidi";
import { todayTR } from "@/lib/reminders";
import { appUrl } from "@/server/auth/tokens";
import { getDb, schema as s } from "@/server/db";
import { emailLayout, esc, FONT } from "@/server/notify/digest-template";
import { isEmailConfigured, resolveFrom, sendEmail } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";

/*
 * Asıl yöneticinin hesabı kilitlenince e-posta (docs/planlar/yonetim-konsolu.md › Güvenlik; çağıran
 * src/server/auth/giris-korumalari.ts › logLock): panelin, konsolun ya da kasa açılışının girişinde 5 hatalı deneme.
 * Saatte en çok bir e-posta: sınır veritabanında (users.lock_mail_at), tek yazımda alınır; eşzamanlı kilitler ve
 * sunucusuz örnekler iki e-posta göndermez. E-posta anahtarı yoksa sessizce geçer (işlem geçmişindeki "Hesap
 * kilitlendi" satırı yine yazılır). E-posta yanıttan sonra gider (after), girişi bekletmez; hiçbir hata girişi bozmaz.
 * Parola, IP ve tarayıcı kimliği e-postaya yazılmaz.
 */

export async function kilitUyarisi(user: { id: number; name: string; email: string; role: string }, k: { where: string; sure: string; seri: number }): Promise<void> {
  if (!isAnaAdmin(user)) return;
  if (!isEmailConfigured()) return;
  const [hak] = await getDb()
    .update(s.users)
    .set({ lockMailAt: sql`now()` })
    .where(and(eq(s.users.id, user.id), or(isNull(s.users.lockMailAt), lt(s.users.lockMailAt, sql`now() - interval '${sql.raw(String(KILIT_EPOSTA_ARALIK_DK))} minutes'`))))
    .returning({ id: s.users.id });
  if (!hak) return;
  const at = new Date();
  try {
    after(() => kilitEpostasiGonder(user, k, at));
  } catch {
    // İstek dışında (betik, test) e-posta gönderilmez
  }
}

async function kilitEpostasiGonder(user: { id: number; name: string; email: string }, k: { where: string; sure: string; seri: number }, at: Date): Promise<void> {
  try {
    const settings = await loadNotifySettings();
    const mail = renderKilitUyarisi({ name: user.name, ...k, at, base: appUrl() });
    const res = await sendEmail({ from: resolveFrom(settings.from), to: [user.email], ...mail, idempotencyKey: `hesap-kilidi-${user.id}-${at.getTime()}` });
    if (!res.ok) console.error("[giriş] kilit e-postası gitmedi:", res.error);
  } catch (e) {
    console.error("[giriş] kilit e-postası", e);
  }
}

/** E-postanın metni: ne zaman, nerede, ne kadar; kendisi değilse ne yapacağı */
export function renderKilitUyarisi(i: { name: string; where: string; sure: string; seri: number; at: Date; base: string }) {
  const subject = "Hesabınız hatalı girişler yüzünden kilitlendi";
  const link = `${i.base}/panel/hesap`;
  const when = dateTimeTR(i.at).replace(/\u00a0/g, " ");
  const first = i.name.trim().split(/\s+/)[0] || "Merhaba";
  const lead = `${first}, ${when} itibarıyla Asil yönetim panelindeki hesabınıza art arda hatalı giriş denendi (${i.where}). Hesap ${i.sure} kilitlendi${i.seri > 1 ? `; bu, art arda ${i.seri}. kilit` : ""}.`;
  const advice =
    "Siz değilseniz parolanızı değiştirin ve iki adımlı doğrulamayı açın (Yönetim konsolu › Yöneticiler). Daha önce giriş yaptığınız cihazlar bu kilitten etkilenmez. Bu e-posta saatte en çok bir kez gelir.";
  const p = `margin:12px 0 0;font-family:${FONT};font-size:15px;line-height:22px;color:#3f3f46`;
  const html = emailLayout({
    subject,
    preheader: `Hesap ${i.sure} kilitlendi`,
    brandSub: "Güvenlik bildirimi",
    today: todayTR(i.at),
    footer: "Bu e-posta, hesabınız hatalı giriş denemeleri yüzünden kilitlendiği için hesabınızın adresine gönderildi.",
    card: `<div style="font-family:${FONT};font-size:13px;line-height:18px;color:#71717a;font-weight:600">Hesap kilidi</div>
    <h1 style="margin:4px 0 10px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:600;letter-spacing:-0.02em;color:#171717">${esc(subject)}</h1>
    <p style="margin:0;font-family:${FONT};font-size:15px;line-height:22px;color:#3f3f46">${esc(lead)}</p>
    <p style="${p}">${esc(advice)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px">
      <tr><td align="center" bgcolor="#171717" style="border-radius:14px;background:#171717">
        <a href="${esc(link)}" style="display:block;padding:15px 20px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:14px">Hesabım</a>
      </td></tr>
    </table>`,
  });
  return { subject, html, text: [subject, "", lead, advice, "", `Hesabım: ${link}`].join("\n") };
}
