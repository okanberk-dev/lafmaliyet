/**
 * Haftalık özetin e-postası (saf; "server-only" yok, tests/haftalik-ozet.test.ts sınar): e-postaların ortak tasarımı
 * (src/lib/email-kit.ts: ferah kart, en çok 600 px, telefonda tek sütun). Maddeler numaralı; başlık ve "… →" bağlantısı
 * aynı panel ekranını açar (Outlook blok bağlantıyı tanımaz, iki ayrı <a>). Bütün kullanıcı metni (ürün, hammadde, kanal
 * adı) esc()'ten geçer. Veriyi src/server/weekly/collect.ts toplar, gönderim send.ts'te.
 */

import { button, C, callout, emailShell, esc, FONT, heading, para, TABLE } from "@/lib/email-kit";
import type { Dil } from "@/lib/dil";
import { markaAdi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { longDateTR } from "@/lib/reminders";
import type { WeeklyItem, WeeklySummary } from "@/lib/weekly/core";
import { haftalikEpostaMetin } from "@/lib/weekly/haftalik-eposta-metin";
import { failedText, headlineOf, subjectOf, weekRangeText } from "@/lib/weekly/text";

import { APP_URL } from "./digest-template";

/** E-postanın alt notu (kabuğun alıcı notunun yerine) */
export const WEEKLY_FOOTER = haftalikEpostaMetin.tr.altNot;

/**
 * Bağlantı yalnız panelin bir yolu olabilir (harf, rakam, tire; sorgu ve # serbest); başka her adres panelin girişine
 * düşer (sabah e-postasının kutu kuralıyla aynı, digest-template.ts boxUrl)
 */
const PANEL_PATH = /^\/panel(?:\/[\w-]+)*\/?(?:[?#]\S*)?$/;
export const weeklyUrl = (href: string) => `${APP_URL}${PANEL_PATH.test(href) ? href : "/panel"}`;

/**
 * Numaralı madde (email-kit'te numaralı liste yok; kitin renk ve yazısıyla): solda sıra karosu, sağda başlık
 * (bağlantı), açıklama ve "… →" bağlantısı. İki bağlantı aynı adresi açar; metin sarılır (telefonda taşmaz)
 */
function itemRow(item: WeeklyItem, i: number): string {
  const url = esc(weeklyUrl(item.href));
  const border = `border-top:1px solid ${i ? C.hair : C.line};`;
  return `<tr>
  <td width="42" style="${border}width:42px;padding:18px 14px 18px 0;vertical-align:top">
    <table role="presentation" width="28" cellspacing="0" cellpadding="0" border="0"><tr><td width="28" height="28" align="center" style="width:28px;height:28px;border-radius:14px;background:${C.note};color:${C.soft};font-family:${FONT};font-size:13px;line-height:28px;font-weight:700">${i + 1}</td></tr></table>
  </td>
  <td style="${border}padding:20px 0 18px;vertical-align:top;font-family:${FONT};word-break:break-word">
    <a href="${url}" style="font-size:16px;line-height:23px;font-weight:600;color:${C.ink};text-decoration:none">${esc(item.title)}</a>${
      item.detail ? `\n    <div style="font-size:14px;line-height:21px;color:${C.mute};margin-top:4px">${esc(item.detail)}</div>` : ""
    }
    <div style="margin-top:10px"><a href="${url}" style="font-size:14px;line-height:21px;font-weight:600;color:${C.ink};text-decoration:underline">${esc(item.action)} →</a></div>
  </td>
</tr>`;
}

export function renderWeekly(s: WeeklySummary, o: { today: string; sample?: boolean; sube?: string; marka?: EpostaMarkasi; dil?: Dil }): { subject: string; html: string; text: string } {
  const sample = Boolean(o.sample);
  const dil = o.dil ?? "tr";
  const m = haftalikEpostaMetin(dil);
  const range = weekRangeText(s.week.lastFrom, s.week.lastTo, dil);
  // Yabancı para birimli şubenin ayrı özeti (PN09): konu ve üst satır şubenin adıyla başlar (Türk lirası özeti değişmez)
  const subePrefix = o.sube ? `${o.sube}: ` : "";
  const subject = `${subePrefix}${subjectOf(s, sample, dil)}`;
  const headline = headlineOf(s, dil);
  const n = s.items.length;
  const preheader = m.onIzleme(range, n);
  const failed = failedText(s.failed, dil);
  const note = [n ? m.siraNotu : null, failed].filter(Boolean).join(" ");
  const eyebrow = `${sample ? m.ornek : ""}${m.ad} · ${o.sube ? `${o.sube} · ` : ""}${range}`;
  const panel = `${APP_URL}/panel`;

  // Sakin hafta yeşil kutuda; bir kaynak okunamadıysa nötr (okunamayan turuncu kutuda ayrıca söylenir). Haftanın
  // satırları (ciro, tahmin) gri kutuda, aralarında boşlukla
  const linesHtml = s.lines.map((l, i) => `<div style="margin-top:${i ? 8 : 0}px">${esc(l)}</div>`).join("");
  const cardHtml = [
    heading(headline, { eyebrow }),
    sample ? callout("warn", [m.ornekNotu], { top: 18 }) : "",
    n ? "" : callout(failed ? "neutral" : "good", [m.sakin], { top: 18 }),
    s.lines.length ? callout("neutral", [], { html: linesHtml, top: sample || !n ? 10 : 18 }) : "",
    n ? `<table ${TABLE} style="border-collapse:collapse;margin-top:24px">${s.items.map(itemRow).join("\n")}</table>` : "",
    n ? para(m.siraNotu, { top: 6, muted: true, size: 13 }) : "",
    failed ? callout("warn", [failed], { top: n ? 14 : 10 }) : "",
    button(panel, m.ac, { top: 28 }),
  ]
    .filter(Boolean)
    .join("\n");

  const html = emailShell({
    subject,
    preheader,
    brandSubHtml: m.ad,
    dateLabel: longDateTR(o.today, dil),
    cardHtml,
    footer: m.altNot,
    marka: o.marka,
    dil,
  });

  const text = [
    `${markaAdi(o.marka ?? "laffogato", dil)} · ${eyebrow}`,
    subject,
    ...(sample ? [m.ornekNotu] : []),
    ...(n ? [] : [m.sakin]),
    ...(s.lines.length ? ["", ...s.lines] : []),
    ...s.items.flatMap((item, i) => ["", `${i + 1}. ${item.title}`, ...(item.detail ? [`   ${item.detail}`] : []), `   ${item.action}: ${weeklyUrl(item.href)}`]),
    ...(note ? ["", note] : []),
    "",
    `${m.ac}: ${panel}`,
  ].join("\n");

  return { subject, html, text };
}
