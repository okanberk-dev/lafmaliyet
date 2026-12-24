import "server-only";

import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { after } from "next/server";

import { isAnaAdmin } from "@/lib/asil-yonetici";
import type { Dil } from "@/lib/dil";
import { dateTimeTR } from "@/lib/format";
import { KILIT_EPOSTA_ARALIK_DK, kilitSuresi } from "@/lib/giris-kilidi";
import { guvenlikEpostaMetin } from "@/lib/hesap-eposta-metin";
import { todayTR } from "@/lib/reminders";
import { appUrl } from "@/server/auth/tokens";
import { getDb, schema as s } from "@/server/db";
import { iletiDiliOf } from "@/server/dil";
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

/** `where`: hatalı girişin yeri, işlem geçmişindeki Türkçesiyle; `dakika`: kilidin süresi, `yalnizCihaz`: yalnız denenen cihaz kilitli */
interface Kilit {
  where: string;
  dakika: number;
  yalnizCihaz?: boolean;
  seri: number;
}

/** Yerin sözü alıcının dilinde; kataloğun tanımadığı yer yazıldığı gibi */
function yerSozu(where: string, dil: Dil): string {
  const anahtar = (Object.keys(guvenlikEpostaMetin.tr.yer) as (keyof typeof guvenlikEpostaMetin.tr.yer)[]).find((k) => guvenlikEpostaMetin.tr.yer[k] === where);
  return anahtar ? guvenlikEpostaMetin(dil).yer[anahtar] : where;
}

export async function kilitUyarisi(user: { id: number; name: string; email: string; role: string }, k: Kilit): Promise<void> {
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

async function kilitEpostasiGonder(user: { id: number; name: string; email: string }, k: Kilit, at: Date): Promise<void> {
  try {
    const [settings, dil] = await Promise.all([loadNotifySettings(), iletiDiliOf(user.id)]);
    const sure = kilitSuresi(k.dakika, dil);
    const mail = renderKilitUyarisi({ name: user.name, where: k.where, sure: k.yalnizCihaz ? guvenlikEpostaMetin(dil).kilit.yalnizCihaz(sure) : sure, seri: k.seri, at, base: appUrl(), dil });
    const res = await sendEmail({ from: resolveFrom(settings.from), to: [user.email], ...mail, idempotencyKey: `hesap-kilidi-${user.id}-${at.getTime()}` });
    if (!res.ok) console.error("[giriş] kilit e-postası gitmedi:", res.error);
  } catch (e) {
    console.error("[giriş] kilit e-postası", e);
  }
}

/** E-postanın metni: ne zaman, nerede, ne kadar; kendisi değilse ne yapacağı */
export function renderKilitUyarisi(i: { name: string; where: string; sure: string; seri: number; at: Date; base: string; dil?: Dil }) {
  const dil = i.dil ?? "tr";
  const g = guvenlikEpostaMetin(dil);
  const m = g.kilit;
  const subject = m.konu;
  const link = `${i.base}/panel/hesap`;
  const when = dateTimeTR(i.at).replace(/\u00a0/g, " ");
  const first = i.name.trim().split(/\s+/)[0] || g.merhaba;
  const lead = `${m.cumle(first, when, yerSozu(i.where, dil))} ${m.kilitlendi(i.sure, i.seri)}`;
  const advice = m.oneri;
  const p = `margin:12px 0 0;font-family:${FONT};font-size:15px;line-height:22px;color:#3f3f46`;
  const html = emailLayout({
    subject,
    preheader: m.on(i.sure),
    brandSub: g.ustSatir,
    dil,
    today: todayTR(i.at),
    footer: m.altNot,
    card: `<div style="font-family:${FONT};font-size:13px;line-height:18px;color:#71717a;font-weight:600">${esc(m.ust)}</div>
    <h1 style="margin:4px 0 10px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:600;letter-spacing:-0.02em;color:#171717">${esc(subject)}</h1>
    <p style="margin:0;font-family:${FONT};font-size:15px;line-height:22px;color:#3f3f46">${esc(lead)}</p>
    <p style="${p}">${esc(advice)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px">
      <tr><td align="center" bgcolor="#171717" style="border-radius:14px;background:#171717">
        <a href="${esc(link)}" style="display:block;padding:15px 20px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:14px">${esc(m.dugme)}</a>
      </td></tr>
    </table>`,
  });
  return { subject, html, text: [subject, "", lead, advice, "", `${m.dugme}: ${link}`].join("\n") };
}
