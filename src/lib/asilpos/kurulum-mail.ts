// Şube kurulumu e-postası (docs/ASILPOS.md › Şube kurulumu): şubenin panel hesabının davet bağlantısı ve şubeye özel
// AsilPOS kurucusunun indirme bağlantısı tek e-postada. Saf (tests/asilpos-kurulum.test.ts).

import { button, divider, emailShell, heading, para } from "@/lib/email-kit";
import { MARKA_YONETIM_PANELI, type EpostaMarkasi } from "@/lib/eposta-marka";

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
}

export function kurulumMail(m: KurulumMail): { subject: string; html: string; text: string } {
  const subject = `${m.branchName} şubesi: AsilPOS kurulumu`;
  const asil = m.marka === "asil";
  const lead = `${m.branchName} şubesi ${asil ? `${MARKA_YONETIM_PANELI.asil}ine` : "L'Affogato'ya"} eklendi. Kasa bilgisayarına AsilPOS'u aşağıdaki bağlantıyla kurun; kasa şubeye kendiliğinden bağlanır.`;
  const html = emailShell({
    subject,
    preheader: lead,
    brandSubHtml: "Şube kurulumu",
    cardHtml: `${heading(`${m.branchName} şubesi`, { sub: lead })}
${button(m.downloadUrl, "AsilPOS'u indir", { top: 24 })}
${para(`Bağlantı kasa bilgisayarında açılmalı. İnen dosyaya (AsilPOS-Kur) çift tıklayın, Windows izin sorunca Evet deyin. Kurulum bitince kasa ${m.uzaktanBekliyor ? "şubesini ve gün sonu bağlantısını" : "şubesini, gün sonu bağlantısını ve uzaktan yönetimi"} kendiliğinden alır. Bağlantı tek kurulumluktur, son geçerlilik: ${m.until}.`, { top: 16, muted: true, size: 14 })}
${m.inviteUrl ? `${divider(28)}
${para("Şubenin yönetim paneli hesabı da açıldı. Parolanızı belirleyin; AsilPOS indirme bağlantısı Hesabım sayfasında da durur.", { top: 20 })}
${button(m.inviteUrl, "Parolamı belirle", { top: 16, secondary: true })}` : `${divider(28)}
${para(`İndirme bağlantısı panelde Hesabım sayfasında da durur: ${m.loginUrl}`, { top: 20, muted: true, size: 14 })}`}`,
    footer: `Bu e-posta ${MARKA_YONETIM_PANELI[m.marka ?? "laffogato"]}inden gönderildi. Bağlantıyı kimseyle paylaşmayın.`,
    marka: m.marka,
  });
  const text = [
    `${m.branchName} şubesi: AsilPOS kurulumu`,
    "",
    lead,
    "",
    `AsilPOS'u indir (kasa bilgisayarında açın): ${m.downloadUrl}`,
    `Son geçerlilik: ${m.until}. Bağlantı tek kurulumluktur.`,
    "",
    m.inviteUrl ? `Panel hesabınızın parolasını belirleyin: ${m.inviteUrl}` : `Panel: ${m.loginUrl}`,
  ].join("\n");
  return { subject, html, text };
}
