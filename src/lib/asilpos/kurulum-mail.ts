// Şube kurulumu e-postası (docs/ASILPOS.md › Şube kurulumu): şubenin panel hesabının davet bağlantısı ve şubeye özel
// AsilPOS kurucusunun indirme bağlantısı tek e-postada. Saf (tests/asilpos-kurulum.test.ts).

import { button, divider, emailShell, heading, para } from "@/lib/email-kit";
import type { Dil } from "@/lib/dil";
import { yonetimPaneliAdi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { kurulumEpostaMetin } from "@/lib/hesap-eposta-metin";

export interface KurulumMail {
  branchName: string;
  /** Şubeye özel kurucunun indirme bağlantısı */
  downloadUrl: string;
  /** Şube hesabının davet bağlantısı (parolayı belirler); hesap zaten varsa null */
  inviteUrl: string | null;
  /** Panelin giriş adresi */
  loginUrl: string;
  /** Bağlantının son günü (gösterim metni) */
  until: string;
  /** Şubenin markası (src/lib/eposta-marka.ts): mağaza ve yurt dışı şubesinde "asil"; verilmezse L'Affogato */
  marka?: EpostaMarkasi;
  /** Şubenin Uzaktan anahtarı bekleniyor (src/lib/asilpos/uzaktan-anahtari.ts): e-posta uzaktan yönetimi vaat etmez */
  uzaktanBekliyor?: boolean;
  /** Alıcının dili: şube hesabının dili, hesabı olmayan adreste şubenin dili (`until` da o dilde). Verilmezse Türkçe */
  dil?: Dil;
}

export function kurulumMail(m: KurulumMail): { subject: string; html: string; text: string } {
  const dil = m.dil ?? "tr";
  const t = kurulumEpostaMetin(dil);
  const subject = t.konu(m.branchName);
  const lead = t.giris(m.branchName, m.marka === "asil" ? yonetimPaneliAdi("asil", dil) : null);
  const html = emailShell({
    subject,
    preheader: lead,
    brandSubHtml: t.ustSatir,
    cardHtml: `${heading(t.baslik(m.branchName), { sub: lead })}
${button(m.downloadUrl, t.indir, { top: 24 })}
${para(t.adimlar(!m.uzaktanBekliyor, m.until), { top: 16, muted: true, size: 14 })}
${m.inviteUrl ? `${divider(28)}
${para(t.hesap, { top: 20 })}
${button(m.inviteUrl, t.parolamiBelirle, { top: 16, secondary: true })}` : `${divider(28)}
${para(t.hesabimda(m.loginUrl), { top: 20, muted: true, size: 14 })}`}`,
    footer: t.altNot(yonetimPaneliAdi(m.marka ?? "laffogato", dil)),
    marka: m.marka,
    dil,
  });
  const text = [subject, "", lead, "", t.metinIndir(m.downloadUrl), t.metinSon(m.until), "", m.inviteUrl ? t.metinParola(m.inviteUrl) : t.metinPanel(m.loginUrl)].join("\n");
  return { subject, html, text };
}
