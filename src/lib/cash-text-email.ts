/**
 * Rapor metninin bölümleri e-postada (saf; "server-only" yok). Sahibin isteği (5 Aralık 2026): gün sonu e-postaları
 * WhatsApp gün sonu metninin düzeninde ve sırasında. Elle kaydedilen kasa raporunun e-postası
 * (src/server/notify/cash-report-template.ts) ve AsilPOS gün sonu e-postası (src/lib/asilpos/gun-sonu.ts renderDayEnd)
 * gövdeyi WhatsApp metninin bölümlerinden (src/lib/cash-report.ts cashReportSections) kurar: aynı sıra, aynı başlıklar,
 * aynı satırlar. Biçim e-postanın: WhatsApp'ın `*kalın*` işareti kalın yazıya, bölüm başlığı email-kit'in başlığına,
 * "Etiket: tutar" satırı etiket–değer satırına döner; uyarı (⚠️, 🔴) turuncu ya da kırmızı, onay (✅) yeşil yazılır.
 * WhatsApp'ta olmayan bilgi (kıyas, laffogato.net, cihazlar…) bu bölümlerden sonra, şablonun kendi bölümleriyle gelir.
 */

import type { CashTextSection } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { C, esc, FONT, rowHtml, sectionTitle, TABLE, TONE, type Tone } from "@/lib/email-kit";
import { raporMetni } from "@/lib/rapor-metni-metin";

/** Satırın düz metni: WhatsApp'ın kalın işareti olmadan (düz metin gövdesi ve karşılaştırma) */
export const plainLine = (line: string) => line.replace(/\*/g, "");

/** Bölümlerin düz metni: WhatsApp metni, yıldızları silinmiş (e-postanın düz metin gövdesi) */
export function cashSectionsText(sections: readonly CashTextSection[]): string {
  return sections.map((s) => s.lines.map(plainLine).join("\n")).join("\n\n");
}

/** Başlıklı bölümün başlığı: ilk satır yalnız `*Başlık*` ise "Başlık", değilse null */
export function sectionTitleOf(s: CashTextSection): string | null {
  const m = /^\*([^*]+)\*$/.exec(s.lines[0] ?? "");
  return m ? m[1] : null;
}

/**
 * Bölüm başlıkları sırasıyla (testler ve belge): başlık bölümü "Başlık", not bölümü "Not", ötekiler kendi başlığıyla.
 * WhatsApp metni ve iki e-posta aynı listeyi verir
 */
export function sectionNames(sections: readonly CashTextSection[]): string[] {
  return sections.map((s) => (s.key === "head" ? "Başlık" : s.key === "note" ? "Not" : // dil-sabit: testlerin ve belgenin bölüm adı
      (sectionTitleOf(s) ?? s.key)));
}

/** Kaçışlı metinde WhatsApp'ın `*kalın*`ı kalın yazı */
const boldHtml = (line: string) => esc(line).replace(/\*([^*]+)\*/g, `<strong style="font-weight:700">$1</strong>`);

/**
 * Satırın tonu: baştaki işarete göre ⚠️ turuncu, 🔴 kırmızı, 🟠 turuncu, ✅ yeşil, ℹ️ gri; satırın ortasındaki ⚠️ ya da 🔴
 * de ("Banka POS: 9.100 ₺ ⚠️ eski kasadan 100 ₺ fazla") satırı turuncu ya da kırmızı yapar (uyarı rengi kaybolmasın)
 */
function lineTone(line: string): Tone | null {
  if (line.startsWith("🔴")) return "bad";
  if (line.startsWith("⚠️") || line.startsWith("🟠")) return "warn";
  if (line.startsWith("✅")) return "good";
  if (line.startsWith("ℹ️")) return "neutral";
  if (line.includes("🔴")) return "bad";
  if (line.includes("⚠️")) return "warn";
  return null;
}

/** İki sütuna yayılan metin satırı: tonlu (uyarı, onay), kalın ya da içeride küçük (kasadan çıkan satırları) */
function textRow(line: string, o: { first: boolean; tone?: Tone | null; strong?: boolean; indent?: boolean }): string {
  const border = o.first || o.indent ? "" : `border-top:1px solid ${C.hair};`;
  const pad = o.indent ? "0 0 8px 14px" : "12px 0";
  const size = o.indent ? "13px;line-height:19px" : o.strong ? "17px;line-height:24px" : "15px;line-height:22px";
  const color = o.tone && o.tone !== "neutral" ? TONE[o.tone].fg : o.indent ? C.mute : C.ink;
  return `<tr><td colspan="2" style="${border}padding:${pad};font-family:${FONT};font-size:${size};color:${color};${o.strong ? "font-weight:700;" : ""}word-break:break-word">${boldHtml(line)}</td></tr>`;
}

/** "Etiket: değer" satırı (etiket kısa, işaretsiz); değer kısaysa sağda, uzunsa etiketin yanında sarılır */
const LABEL_RE = /^([^:*⚠✅ℹ🔴🟠📷]{1,40}?): (.+)$/u;
const SHORT_VALUE = 30;

function bodyRow(line: string, first: boolean): string {
  // Kasadan çıkan satırı: "  · Bim (süt) 150 ₺ 📷" içeride ve küçük
  if (line.startsWith("  · ")) return textRow(line.trimStart(), { first, indent: true });
  const tone = lineTone(line);
  if (tone) return textRow(line, { first, tone, strong: /\*[^*]+\*/.test(line) });
  const bullet = line.startsWith("• ") ? line.slice(2) : line;
  const m = LABEL_RE.exec(bullet);
  if (m && !m[2].includes("*") && m[2].length <= SHORT_VALUE) return rowHtml({ label: m[1], value: m[2] }, first);
  if (m && !m[2].includes("*")) return `<tr><td colspan="2" style="${first ? "" : `border-top:1px solid ${C.hair};`}padding:12px 0;font-family:${FONT};font-size:15px;line-height:22px;color:${C.ink};word-break:break-word"><span style="color:${C.soft}">${esc(m[1])}:</span> ${esc(m[2])}</td></tr>`;
  return textRow(bullet, { first });
}

function table(rows: string[]): string {
  return rows.length ? `<table ${TABLE} style="border-collapse:collapse">${rows.join("")}</table>` : "";
}

/** Başlık bölümü: ilk satır kalın başlık (rapor numarası, şube), altında tarih ve kişi, Z no, fotoğraf; uyarılar tonlu */
function headHtml(s: CashTextSection, dil: Dil): string {
  const [title, ...rest] = s.lines;
  const out = [`<div style="font-family:${FONT};font-size:19px;line-height:26px;font-weight:400;color:${C.ink};word-break:break-word">${boldHtml(title ?? "")}</div>`];
  for (const line of rest) {
    const tone = lineTone(line) ?? (line.startsWith(raporMetni(dil).degisen) ? "warn" : null);
    const color = tone ? TONE[tone].fg : C.soft;
    out.push(`<div style="margin-top:6px;font-family:${FONT};font-size:14px;line-height:20px;color:${color};word-break:break-word">${boldHtml(line)}</div>`);
  }
  return out.join("\n");
}

/** Not bölümü: gri kutuda, "Not:" kalın (bugünkü e-postanın notu gibi) */
function noteHtml(s: CashTextSection, dil: Dil): string {
  const etiket = raporMetni(dil).notEtiketi;
  const satir = s.lines.join("\n");
  const text = satir.startsWith(`${etiket} `) ? satir.slice(etiket.length + 1) : satir;
  return `<table ${TABLE} style="margin-top:28px"><tr><td style="background:${C.note};border-radius:16px;padding:14px 18px;font-family:${FONT};font-size:14px;line-height:21px;color:${C.soft};word-break:break-word;white-space:pre-line"><strong style="font-weight:600;color:${C.ink}">${esc(etiket)}</strong> ${esc(text)}</td></tr></table>`;
}

/**
 * Bölümlerin HTML'i, WhatsApp metnindeki sırayla. Başlıklı bölüm (Z, kasa, kart / yazarkasa, zayi ve ikram) email-kit'in
 * bölüm başlığıyla, satırları alt alta
 */
export function cashSectionsHtml(sections: readonly CashTextSection[], dil: Dil = "tr"): string {
  return sections
    .map((s, i) => {
      if (s.key === "head") return headHtml(s, dil);
      if (s.key === "note") return noteHtml(s, dil);
      const title = sectionTitleOf(s);
      const body = title ? s.lines.slice(1) : s.lines;
      return `${title ? sectionTitle(title, { top: i === 0 ? 0 : 32 }) : ""}${table(body.map((l, j) => bodyRow(l, j === 0)))}`;
    })
    .join("\n");
}
