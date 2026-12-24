import { ALERT_MISSING_MAX, alertSubject, alertText, alertTitle, type ChecklistAlert } from "@/lib/checklist-alerts";
import { checklistHref, listTitle } from "@/lib/checklists";
import { button, C, divider, emailShell, esc, FONT, heading, para, pill, TABLE, type Tone } from "@/lib/email-kit";
import type { Dil } from "@/lib/dil";
import { markaAdi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { dateTR } from "@/lib/format";
import { personelIletiMetin } from "@/lib/personel-ileti-metin";
import { longDateTR } from "@/lib/reminders";

import { APP_URL } from "./digest-template";

/** Personel e-postasının alt notu */
export const ALERT_FOOTER = personelIletiMetin.tr.kontrol.altNot;

/** Listenin doldurma ekranı; bütün şubelerin listesinin şube satırında o şubenin kaydı (`?sube=`, şube ayrımı) */
export const alertLink = (a: Pick<ChecklistAlert, "templateId" | "branchId" | "shared">) => `${APP_URL}${checklistHref(a)}`;

/** Uyarının rozeti: gecikme kırmızı, zamanı gelen turuncu (sabah e-postasının "gecikmiş" ve "bugün"üyle aynı ton; kelime yanında) */
const KIND_TONE: Record<ChecklistAlert["kind"], Tone> = { late: "bad", due: "warn" };

/** İkinci ve sonraki uyarının başlığı (email-kit'in heading()'i h1; e-postada tek h1 kalsın diye kitin ölçüleriyle h2) */
const subHeading = (text: string) =>
  `<h2 style="margin:0;font-family:${FONT};font-size:20px;line-height:27px;font-weight:700;letter-spacing:-0.01em;color:${C.ink};word-break:break-word">${esc(text)}</h2>`;

/**
 * Boş onay kutusu: 16 px'lik çerçeveli hücre. Tablo, çünkü Outlook masaüstü div'in genişlik ve yüksekliğini bilmez (kutu
 * sütun boyu çizgiye dönerdi); `separate`, çünkü kabuğun `border-collapse:collapse`'ı köşe yuvarlamasını siler
 */
const CHECKBOX = `<table role="presentation" width="16" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate"><tr><td width="12" height="12" style="width:12px;height:12px;border:2px solid ${C.quiet};border-radius:5px;font-size:0;line-height:0;mso-line-height-rule:exactly">&nbsp;</td></tr></table>`;

/**
 * Yapılmayan maddeler (email-kit'te onay kutulu liste yok; kitin renk ve yazısıyla): her madde boş bir onay kutusuyla
 * (doldurma ekranındaki gibi), satırlar ince çizgiyle ayrılır, metin sarılır; fazlası kutusuz gri "ve N madde daha"
 */
function todoList(items: readonly string[], more: number, dil: Dil): string {
  const row = (html: string, i: number, mark: boolean) => {
    const border = `border-top:1px solid ${i ? C.hair : C.line};`;
    return `<tr>
  <td width="30" style="${border}width:30px;padding:15px 0 12px;vertical-align:top">${mark ? CHECKBOX : ""}</td>
  <td style="${border}padding:12px 0;font-family:${FONT};font-size:${mark ? 15 : 14}px;line-height:22px;color:${mark ? C.ink : C.mute};vertical-align:top;word-break:break-word">${html}</td>
</tr>`;
  };
  const list = [...items.map((m, i) => row(esc(m), i, true)), ...(more > 0 ? [row(esc(personelIletiMetin(dil).kontrol.daha(more)), items.length, false)] : [])];
  return list.length ? `<table ${TABLE} style="border-collapse:collapse;margin-top:18px">${list.join("\n")}</table>` : "";
}

/** Bir uyarı: rozet, başlık (ilki h1), son saat ve eksik sayısı, yapılmayan maddeler, "Listeyi aç" (ilki ana düğme) */
function alertBlock(a: ChecklistAlert, n: number, dil: Dil): string {
  const m = personelIletiMetin(dil).kontrol;
  const missing = a.missing.slice(0, ALERT_MISSING_MAX);
  const title = alertTitle(a, listTitle, dil);
  return [
    n ? divider(36) : "",
    `<div style="margin:${n ? 30 : 0}px 0 12px">${pill(m.rozet[a.kind], KIND_TONE[a.kind])}</div>`,
    n ? subHeading(title) : heading(title),
    para(alertText(a, dil), { top: 8 }),
    todoList(missing, a.missing.length - missing.length, dil),
    button(alertLink(a), m.ac, { top: 22, secondary: n > 0 }),
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Personele kontrol listesi hatırlatması (saatlik iş): bir ya da birkaç uyarı (gecikmeler önce), her biri rozet,
 * başlık, son saat, eksik maddeler (en çok ALERT_MISSING_MAX) ve "Listeyi aç" düğmesi. E-postaların ortak tasarımı
 * (src/lib/email-kit.ts); ödeme ya da maliyet taşımaz. `marka`: kişinin kilitli olduğu şubenin markası
 * (src/lib/eposta-marka.ts); `dil`: kişinin iletilerinin dili.
 */
export function renderChecklistAlert(alerts: ChecklistAlert[], today: string, marka: EpostaMarkasi = "laffogato", dil: Dil = "tr") {
  const m = personelIletiMetin(dil).kontrol;
  const subject = alertSubject(alerts, listTitle, dil);
  const late = alerts.some((a) => a.kind === "late");
  const html = emailShell({
    subject,
    preheader: alerts.map((a) => alertTitle(a, listTitle, dil)).join(" · "),
    brandSubHtml: esc(late ? m.kabukGecikti : m.kabuk),
    dateLabel: longDateTR(today, dil),
    cardHtml: alerts.map((a, n) => alertBlock(a, n, dil)).join("\n"),
    footer: m.altNot,
    marka,
    dil,
  });
  const text = [
    `${markaAdi(marka, dil)} · ${dateTR(today)}`,
    subject,
    ...alerts.flatMap((a) => [
      "",
      `${m.rozetDuz[a.kind]}: ${alertTitle(a, listTitle, dil)}`,
      alertText(a, dil),
      ...a.missing.slice(0, ALERT_MISSING_MAX).map((m) => `- ${m}`),
      ...(a.missing.length > ALERT_MISSING_MAX ? [m.daha(a.missing.length - ALERT_MISSING_MAX)] : []),
      `${m.ac}: ${alertLink(a)}`,
    ]),
    "",
    m.altNot,
  ].join("\n");
  return { subject, html, text };
}
