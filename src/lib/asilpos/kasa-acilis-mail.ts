// Kasa açılışının asıl yöneticiye giden e-postaları (docs/ASILPOS.md › Kasa açılışı): şubenin kasası yeni bir
// bilgisayara bağlandı ya da serbest bırakıldı. Yön gösteren metin adres yazmaz, "Yönetim konsolu" der. Parola, PIN,
// belirteç ve anahtar içermez. Saf (tests/kasa-acilis.test.ts).

import { emailShell, heading, para } from "@/lib/email-kit";

import type { Dil } from "@/lib/dil";
import { kasaAcilisEpostaMetin } from "@/lib/hesap-eposta-metin";

export interface KasaMailBilgisi {
  sube: string;
  /** İşlemi yapan hesap (e-posta) */
  kim: string;
  /** Gösterim metni ("28 Kasım 2026 14:05") */
  zaman: string;
  /** Kasanın kimliği (bağlanmada) */
  kasa?: string | null;
}

function mail(dil: Dil, subject: string, lead: string, detay: string, uyari: string) {
  const m = kasaAcilisEpostaMetin(dil);
  const html = emailShell({
    subject,
    preheader: lead,
    brandSubHtml: m.ustSatir,
    cardHtml: `${heading(subject, { sub: lead })}
${para(detay, { top: 16, muted: true, size: 14 })}
${para(uyari, { top: 16 })}`,
    footer: m.altNot,
    dil,
  });
  return { subject, html, text: [subject, "", lead, "", detay, "", uyari].join("\n") };
}

/** "<şube> kasası yeni bir bilgisayara bağlandı"; `dil`: alıcının dili (`zaman` da o dilde yazılır) */
export function baglandiMail(m: KasaMailBilgisi, dil: Dil = "tr"): { subject: string; html: string; text: string } {
  const t = kasaAcilisEpostaMetin(dil);
  return mail(dil, t.baglandiKonu(m.sube), t.baglandi(m.sube, m.zaman, m.kim), t.kimlik(m.kasa || null), t.baglandiUyari);
}

/** "<şube> kasası serbest bırakıldı" */
export function serbestMail(m: KasaMailBilgisi, dil: Dil = "tr"): { subject: string; html: string; text: string } {
  const t = kasaAcilisEpostaMetin(dil);
  return mail(dil, t.serbestKonu(m.sube), t.serbest(m.sube, m.zaman, m.kim), t.serbestAyrinti, t.serbestUyari);
}
