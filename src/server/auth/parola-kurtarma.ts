import "server-only";

import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { after } from "next/server";

import { dateTimeTR } from "@/lib/format";
import { todayTR } from "@/lib/reminders";
import { YONETIM_PAROLA, yonetimLink } from "@/lib/yonetim-host";
import { getDb, schema as s } from "@/server/db";
import { emailLayout, esc, FONT } from "@/server/notify/digest-template";
import { isEmailConfigured, resolveFrom, sendEmail } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";
import { open } from "@/server/secret-box";

import { consumeRecoveryList, consumeTotpStep } from "./login-locks";
import { consumeRecoveryCode, verifyTotp } from "./totp";

/*
 * Parola kurtarma koduyla yeni parolanın veritabanı tarafı ve bildirimi (eylem: src/server/actions/yonetim-parola.ts).
 * Bu dosya bilerek "use server" değil: buradaki işlevler istemciden çağrılamaz.
 */

/** Yazımın geri alındığı durum: ikinci adım tutmadı ya da kod listesi bu arada değişti (başka kod kullanıldı, yenilendi) */
class Geri extends Error {
  constructor(readonly neden: "ikinci" | "yaris") {
    super(neden);
  }
}

export type KurtarmaYazimi = { ok: true; ikinciKurtarmaKalan: number | null } | { ok: false; neden: "ikinci" | "yaris" };

/**
 * Tek işlemde: iki adımlı açıksa ikinci adım (uygulamanın kodu ya da iki adımlının kurtarma kodu; girişteki kural, kod tek
 * yazımda tüketilir), sonra kullanılan parola kurtarma kodu listeden düşer (liste okunduğu hâliyle duruyorsa: karşılaştır
 * ve değiştir), parola yazılır, hatalı deneme sayacı ve hesap kilidi kalkar, oturum sürümü artar (panel ve konsol
 * oturumları kapanır), bekleyen davet / sıfırlama bağlantılarının süresi biter. Herhangi biri tutmazsa hiçbiri yazılmaz
 * (ikinci adım yanlışsa parola kodu da yanmaz). Hesap bu arada pasifleştiyse yazılmaz.
 */
export async function kurtarmaKoduylaYaz(
  u: { id: number; totpEnabled: boolean; totpSecret: string | null; totpLastStep: number | null; recoveryCodes: string[] | null },
  once: readonly string[],
  kalan: readonly string[],
  passwordHash: string,
  ikinci: string,
): Promise<KurtarmaYazimi> {
  try {
    return await getDb().transaction(async (tx): Promise<KurtarmaYazimi> => {
      let ikinciKurtarmaKalan: number | null = null;
      if (u.totpEnabled) {
        const secret = u.totpSecret ? open(u.totpSecret, "totp") : null;
        const step = secret ? verifyTotp(secret, ikinci, u.totpLastStep) : null;
        if (step === null || !(await consumeTotpStep(tx, u.id, step))) {
          const codes = u.recoveryCodes ?? [];
          const rest = await consumeRecoveryCode(u.id, codes, ikinci);
          if (!rest || !(await consumeRecoveryList(tx, u.id, codes, rest))) throw new Geri("ikinci");
          ikinciKurtarmaKalan = rest.length;
        }
      }
      const [row] = await tx
        .update(s.users)
        .set({ passwordRecoveryCodes: [...kalan], passwordHash, failedLogins: 0, lockedUntil: null, sessionVersion: sql`${s.users.sessionVersion} + 1` })
        .where(and(eq(s.users.id, u.id), eq(s.users.active, true), sql`${s.users.passwordRecoveryCodes} = ${JSON.stringify(once)}::jsonb`))
        .returning({ id: s.users.id });
      if (!row) throw new Geri("yaris");
      const now = new Date();
      await tx
        .update(s.userTokens)
        .set({ expiresAt: now })
        .where(and(eq(s.userTokens.userId, u.id), isNull(s.userTokens.usedAt), gt(s.userTokens.expiresAt, now)));
      return { ok: true, ikinciKurtarmaKalan };
    });
  } catch (e) {
    if (e instanceof Geri) return { ok: false, neden: e.neden };
    throw e;
  }
}

/**
 * Asıl yöneticiye "parolanız kurtarma koduyla değişti" e-postası: e-posta gönderimi açıksa, yanıttan sonra (after);
 * hiçbir hatası işlemi bozmaz. Parola, kod, IP ve tarayıcı kimliği yazılmaz
 */
export function parolaKurtarmaBildirimi(user: { id: number; name: string; email: string }, kalan: number): void {
  if (!isEmailConfigured()) return;
  const at = new Date();
  try {
    after(async () => {
      try {
        const settings = await loadNotifySettings();
        const mail = renderParolaKurtarmaBildirimi({ name: user.name, kalan, at, link: yonetimLink(YONETIM_PAROLA) });
        const res = await sendEmail({ from: resolveFrom(settings.from), to: [user.email], ...mail, idempotencyKey: `parola-kurtarma-${user.id}-${at.getTime()}` });
        if (!res.ok) console.error("[parola kurtarma] bildirim e-postası gitmedi:", res.error);
      } catch (e) {
        console.error("[parola kurtarma] bildirim e-postası", e);
      }
    });
  } catch {
    // İstek dışında (betik) e-posta gönderilmez
  }
}

/** E-postanın metni: ne zaman, kaç kod kaldı; kendisi değilse ne yapacağı */
export function renderParolaKurtarmaBildirimi(i: { name: string; kalan: number; at: Date; link: string }) {
  const subject = "Parolanız kurtarma koduyla değiştirildi";
  const when = dateTimeTR(i.at).replace(/ /g, " ");
  const first = i.name.trim().split(/\s+/)[0] || "Merhaba";
  const lead = `${first}, ${when} itibarıyla Asil yönetim panelindeki hesabınızın parolası bir parola kurtarma koduyla yeniden belirlendi. Açık bütün oturumlarınız kapandı. ${i.kalan} parola kurtarma kodunuz kaldı.`;
  const advice =
    i.kalan > 0
      ? "Siz yapmadıysanız kalan bir parola kurtarma kodunuzla parolanızı hemen yeniden belirleyin, sonra Yönetim konsolu › Yöneticiler › Parola kurtarma kodları'ndan yeni kodlar oluşturun (eskiler geçersiz olur)."
      : "Hiç parola kurtarma kodunuz kalmadı: Yönetim konsolu › Yöneticiler › Parola kurtarma kodları'ndan yeni kodlar oluşturun. Siz yapmadıysanız yazılımcınıza hemen başvurun.";
  const p = `margin:12px 0 0;font-family:${FONT};font-size:15px;line-height:22px;color:#3f3f46`;
  const html = emailLayout({
    subject,
    preheader: "Parolanız yeniden belirlendi",
    brandSub: "Güvenlik bildirimi",
    today: todayTR(i.at),
    footer: "Bu e-posta, hesabınızın parolası bir parola kurtarma koduyla değiştiği için hesabınızın adresine gönderildi.",
    card: `<div style="font-family:${FONT};font-size:13px;line-height:18px;color:#71717a;font-weight:600">Parola</div>
    <h1 style="margin:4px 0 10px;font-family:${FONT};font-size:22px;line-height:28px;font-weight:600;letter-spacing:-0.02em;color:#171717">${esc(subject)}</h1>
    <p style="margin:0;font-family:${FONT};font-size:15px;line-height:22px;color:#3f3f46">${esc(lead)}</p>
    <p style="${p}">${esc(advice)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px">
      <tr><td align="center" bgcolor="#171717" style="border-radius:14px;background:#171717">
        <a href="${esc(i.link)}" style="display:block;padding:15px 20px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:14px">Parolamı yenile</a>
      </td></tr>
    </table>`,
  });
  return { subject, html, text: [subject, "", lead, advice, "", `Parolamı yenile: ${i.link}`].join("\n") };
}
