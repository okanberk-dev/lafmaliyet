/**
 * Personele giden karaoke e-postaları (saf; "server-only" yok, tests/karaoke-hatirlatma.test.ts sınar): rezervasyon
 * günü sabah o günün listesi ve her rezervasyondan 3 saat önce o rezervasyonun kendisi (kurallar src/lib/karaoke/
 * staff-mail.ts, gönderen src/server/karaoke/staff-mail.ts; docs/KARAOKE.md › Personel e-postaları).
 *
 * İkisinde de ödemesi alınmamış rezervasyon en üstte, kırmızı kutuda: "ÖDEME ALINMADI" ve ücretin misafir odaya girmeden,
 * önden alınacağı. Tutar yazılmaz (personel tutar görmez; ücret kasada). Konu ve ön izleme misafirin adını taşımaz
 * (telefonun kilit ekranında görünür); ad yalnız gövdede. Görünüm ortak e-posta tasarımından (src/lib/email-kit.ts:
 * kabuk, başlık, kırmızı kutu, düğme); her rezervasyon kendi kutusunda, ödeme rozeti saatin yanında (dar ekranda altına
 * iner). Renk tek başına anlam taşımaz: kırmızının yanında hep "ÖDEME ALINMADI" yazar.
 */

import { button, C, callout, emailShell, esc, FONT, heading, para, pill, TABLE, TONE } from "@/lib/email-kit";
import { durationLabel, trClock } from "@/lib/karaoke/session";
import { staffPay, type StaffMailSession } from "@/lib/karaoke/staff-mail";
import type { Dil } from "@/lib/dil";
import { dateTR } from "@/lib/format";
import { personelIletiMetin } from "@/lib/personel-ileti-metin";
import { longDateTR } from "@/lib/reminders";

import { APP_URL } from "./digest-template";

export const STAFF_KARAOKE_FOOTER = personelIletiMetin.tr.karaoke.altNot;
/** Ödemesi alınmamış rezervasyonun cümlesi (iki e-postada ve ekranda aynı söz) */
export const COLLECT_FIRST = personelIletiMetin.tr.karaoke.onceAlin;

const KARAOKE_LINK = `${APP_URL}/panel/karaoke`;
const range = (s: Pick<StaffMailSession, "startsAt" | "endsAt">) => `${trClock(Date.parse(s.startsAt)).time}–${trClock(Date.parse(s.endsAt)).time}`;
const who = (s: Pick<StaffMailSession, "customerName" | "guests">, dil: Dil) => [s.customerName?.trim() || personelIletiMetin(dil).karaoke.isimsiz, s.guests ? personelIletiMetin(dil).karaoke.kisi(s.guests) : null].filter(Boolean).join(" · ");

/**
 * Ödeme rozeti: alınmadıysa kırmızı zeminde beyaz, büyük harf (kırmızı kutunun içinde de seçilsin; kitin `pill`'i açık
 * zeminli, bu yüzden yerel), sitede ödendiyse kitin yeşil rozeti
 */
function payBadge(s: StaffMailSession, dil: Dil): string {
  const m = personelIletiMetin(dil).karaoke;
  if (staffPay(s) !== "collect") return pill(m.odendiSitede, "good");
  const text = s.status === "requested" ? m.odemeAlinmadiOnay : m.odemeAlinmadi;
  return `<span style="display:inline-block;padding:4px 11px;border-radius:999px;background:${TONE.bad.dot};color:#ffffff;font-family:${FONT};font-size:12px;line-height:18px;font-weight:700;letter-spacing:0.02em;white-space:nowrap;vertical-align:middle">${esc(text)}</span>`;
}

/** Ödeme alınacak rezervasyonların kırmızı kutusu (kitin `callout`'u, başlığı büyük; yoksa boş) */
function collectBox(count: number, single: boolean, dil: Dil): string {
  if (!count) return "";
  const m = personelIletiMetin(dil).karaoke;
  const title = single ? m.odemeAlinmadi : m.odemeAlinacak(count);
  return callout("bad", [], {
    top: 0,
    html: `<div style="font-size:17px;line-height:24px;font-weight:700;letter-spacing:0.01em">${esc(title)}</div>
  <div style="margin-top:6px;font-size:15px;line-height:22px;font-weight:600">${esc(m.onceAlin)}</div>
  <div style="margin-top:4px">${esc(m.sitedeOdenmedi(count))}</div>`,
  });
}

/**
 * Bir rezervasyonun kutusu: büyük saat ve yanında ödeme rozeti (satıra sığmazsa alta iner), kim, ödenmediyse "önden
 * alın", not. Ödenmemiş rezervasyonun kutusu açık kırmızı (yapılacak iş var), ödenmişinki beyaz ve ince çerçeveli (yeşil
 * rozet seçilsin). Çerçeveli hücrenin köşesi için tablo ayrık kenarlı (kabuğun `border-collapse:collapse`'ı düzleştirir)
 */
function sessionBlock(s: StaffMailSession, first: boolean, dil: Dil): string {
  const m = personelIletiMetin(dil).karaoke;
  const collect = staffPay(s) === "collect";
  const note = s.note?.trim();
  const box = collect ? `background:${TONE.bad.bg};padding:18px 20px` : `background:${C.card};border:1px solid ${C.line};padding:17px 19px`;
  return `<table ${TABLE} style="margin-top:${first ? 0 : 12}px;border-collapse:separate;border-spacing:0"><tr><td style="${box};border-radius:18px;font-family:${FONT};word-break:break-word">
  <div style="line-height:30px"><span style="font-size:22px;line-height:30px;font-weight:700;letter-spacing:-0.02em;color:${C.ink};white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle;padding-right:10px">${esc(range(s))}</span> ${payBadge(s, dil)}</div>
  <div style="margin-top:6px;font-size:15px;line-height:22px;color:${C.soft}">${esc(who(s, dil))}${s.desk === "booking" ? ` <span style="color:${C.mute}">· ${esc(m.elleEklendi)}</span>` : ""}</div>${collect ? `\n  <div style="margin-top:8px;font-size:15px;line-height:22px;font-weight:600;color:${TONE.bad.fg}">${esc(m.onceAlin)}</div>` : ""}${note ? `\n  <div style="margin-top:10px;padding-top:10px;border-top:1px solid ${collect ? C.card : C.hair};font-size:14px;line-height:21px;color:${C.soft}">${esc(m.not(note))}</div>` : ""}
</td></tr></table>`;
}

/** Dikey boşluk (kırmızı kutu ile başlık, başlık ile rezervasyonlar arası): tablo hücresi, Outlook div yüksekliğini bilmez */
const gap = (px: number) => `<table ${TABLE}><tr><td style="height:${px}px;line-height:${px}px;font-size:0">&nbsp;</td></tr></table>`;

function sessionText(s: StaffMailSession, dil: Dil): string[] {
  const m = personelIletiMetin(dil).karaoke;
  const collect = staffPay(s) === "collect";
  return [
    `${range(s)} · ${who(s, dil)}${s.desk === "booking" ? ` · ${m.elleEklendi}` : ""}`,
    collect ? `  ${m.odemeAlinmadiDuz(s.status === "requested")}: ${m.onceAlin}` : `  ${m.odendiSitede}`,
    ...(s.note?.trim() ? [`  ${m.not(s.note.trim())}`] : []),
  ];
}

/** Sabah e-postası: bugünün rezervasyonları (en az bir tane), ödeme alınacaklar üstteki kutuda sayılır */
export function renderStaffMorning(sessions: StaffMailSession[], today: string, dil: Dil = "tr") {
  const m = personelIletiMetin(dil).karaoke;
  const collect = sessions.filter((s) => staffPay(s) === "collect").length;
  const n = sessions.length;
  const times = sessions.map(range).join(", ");
  const subject = n === 1 ? m.konuBir(times, collect > 0) : m.konuCok(n, collect);
  const headline = m.bugunVar(n);
  const box = collectBox(collect, false, dil);
  const card = `${box}${box ? `\n${gap(26)}` : ""}
${heading(headline, { sub: m.hazirlayin })}
${gap(22)}
${sessions.map((s, k) => sessionBlock(s, k === 0, dil)).join("\n")}
${button(KARAOKE_LINK, m.ac, { top: 28 })}`;
  const html = emailShell({
    subject,
    preheader: `${times}${collect ? ` · ${m.onIzlemeAlinacak(collect)}` : ""}`,
    brandSubHtml: esc(m.kabukBugun),
    dateLabel: longDateTR(today, dil),
    cardHtml: card,
    footer: m.altNot,
    dil,
  });
  const text = [
    `L'Affogato · ${dateTR(today)}`,
    headline,
    ...(collect ? ["", `${m.odemeAlinacak(collect)}. ${m.onceAlin}`] : []),
    "",
    ...sessions.flatMap((s) => sessionText(s, dil)),
    "",
    `${m.ekran}: ${KARAOKE_LINK}`,
    "",
    m.altNot,
  ].join("\n");
  return { subject, html, text };
}

/** "3 saat kala" e-postası: tek rezervasyon; ödeme alınmadıysa konu ve en üstteki kutu bunu söyler */
export function renderStaffSoon(s: StaffMailSession, nowMs: number, dil: Dil = "tr") {
  const m = personelIletiMetin(dil).karaoke;
  const collect = staffPay(s) === "collect";
  const start = Date.parse(s.startsAt);
  const from = trClock(start).time;
  // 3 saat kala gider; tetikleyici geciktiyse gerçekte kalan süre yazılır
  const left = durationLabel(Math.max(1, Math.round((start - nowMs) / 60_000 / 5) * 5), dil);
  const subject = m.yakinKonu(from, left, collect);
  const headline = m.yakinBaslik(left);
  const today = trClock(nowMs).date;
  const box = collectBox(collect ? 1 : 0, true, dil);
  const card = `${box}${box ? `\n${gap(26)}` : ""}
${heading(headline)}
${gap(20)}
${sessionBlock(s, true, dil)}
${para(m.sayac(from), { top: 18 })}
${button(KARAOKE_LINK, m.ac, { top: 28 })}`;
  const html = emailShell({
    subject,
    preheader: `${range(s)}${s.guests ? ` · ${m.kisi(s.guests)}` : ""} · ${m.onIzlemeYakin(collect)}`,
    brandSubHtml: esc(m.kabukYakin),
    dateLabel: longDateTR(today, dil),
    cardHtml: card,
    footer: m.altNot,
    dil,
  });
  const text = [`L'Affogato · ${dateTR(today)}`, headline, "", ...sessionText(s, dil), "", `${m.ekran}: ${KARAOKE_LINK}`, "", m.altNot].join("\n");
  return { subject, html, text };
}
