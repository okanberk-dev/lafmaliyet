/**
 * "Vardiyanız değişti" e-postası (saf; "server-only" yok, tests/vardiya-bildirim.test.ts sınar): bildirimi açık cihazı
 * olmayan personele, vardiyası değişince (kurallar src/lib/vardiya-bildirim.ts, gönderen src/server/vardiya/notify.ts;
 * docs/VARDIYA.md › Bildirimler). Gün gün eski → yeni saat ve "Vardiyayı aç" düğmesi. Tutar yok. Kabuk sabah
 * e-postasıyla aynı (emailLayout). `marka`: kişinin kilitli olduğu şubenin markası (src/lib/eposta-marka.ts).
 */

import type { Dil } from "@/lib/dil";
import { markaAdi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { dateTR } from "@/lib/format";
import { personelIletiMetin } from "@/lib/personel-ileti-metin";

import { APP_URL, emailLayout, esc, FONT } from "./digest-template";

export const SHIFT_MAIL_FOOTER = personelIletiMetin.tr.vardiya.altNot;

export function renderShiftChange(o: { name: string; title: string; branchName: string; week: string; lines: readonly string[]; url: string; marka?: EpostaMarkasi; dil?: Dil }, today: string) {
  const dil = o.dil ?? "tr";
  const m = personelIletiMetin(dil).vardiya;
  const subject = o.title;
  const link = `${APP_URL}${o.url}`;
  const first = o.name.trim().split(/\s+/)[0] || m.merhaba;
  const card = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="font-family:${FONT}">
  <div style="font-size:13px;line-height:18px;font-weight:600;color:#71717a">${esc(o.branchName)} · ${esc(o.week)}</div>
  <h1 style="margin:4px 0 8px;font-size:22px;line-height:28px;font-weight:600;letter-spacing:-0.02em;color:#171717">${esc(subject)}</h1>
  <div style="font-size:15px;line-height:22px;color:#3f3f46">${esc(m.gunler(first))}</div>
  <ul style="margin:10px 0 0;padding-left:18px;font-size:15px;line-height:23px;color:#171717">${o.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:18px"><tr><td align="center" bgcolor="#171717" style="border-radius:14px;background:#171717">
    <a href="${esc(link)}" style="display:block;padding:14px 20px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:14px">${esc(m.ac)}</a>
  </td></tr></table>
</td></tr></table>`;
  const html = emailLayout({ subject, preheader: o.lines.slice(0, 2).join(" · "), brandSub: m.kabuk, today, card, footer: m.altNot, marka: o.marka, dil });
  const text = [`${markaAdi(o.marka ?? "laffogato", dil)} · ${dateTR(today)}`, subject, `${o.branchName} · ${o.week}`, "", m.gunler(first), ...o.lines.map((l) => `- ${l}`), "", `${m.ac}: ${link}`, "", m.altNot].join("\n");
  return { subject, html, text };
}
