import { CASH_TOLERANCE, carryDiffText, computeCash, nextWarning, revenueWord, unreceiptedText, withCardExtra, type CarryCheck, type CashOffDevice, type CashReportFields } from "./cash-report";
import { cashOutNoteText, type CashOutLine } from "./cash-outs";
import type { ParaBicimi } from "./format";
import { asilposDiffText, type AsilposDiff } from "./asilpos/diffs";
import { kasaIc } from "./asilpos/kasa-adi";
import { okcHasFigures, okcReconcile } from "./okc-z";
import { photoDiffText, type PhotoDiff } from "./photo-read/kasa";
import { dayMonthTR } from "./reminders";
import { emailFailedLine } from "./staff-errors";
import type { Dil } from "./dil";
import { kasaRaporuMetin } from "./kasa-raporu-metin";

/**
 * Yöneticinin kasa raporu penceresinin "Kontrol" listesi (sahibin kararı, 4 Kasım 2026: sade, profesyonel, gereksiz
 * bilgi yok): raporun kendi denetimleri ve dış kaynaklarla farkları tek listede, her biri tek satır. Kasa farkı başlıkta
 * olduğu için burada yok. Sıra: e-posta, raporun kendi içi (ödeme türleri, fişsiz çıkış, açılış ↔ devir), kart ve yazarkasa, dış
 * kaynaklar (ModPOS API, AsilPOS, fotoğraf). Saf: tests/kasa-raporu-sade.test.ts
 */
export interface ReportCheck {
  key: string;
  text: string;
  tone: "warn" | "bad";
}

export function reportChecks(i: {
  /** Rapor; `cashOutNoteAuto`: "Neye çıktı" notu AsilPOS'un yazdığı (CashReportDTO) */
  report: CashReportFields & { cashOutNoteAuto?: true };
  cardExtra?: number | null;
  /** AsilPOS gününde yazarkasadan geçmeyen satış ödemeleri (Faz 2): kart karşılaştırması düşer (withCardExtra) */
  offDevice?: CashOffDevice | null;
  kasa?: "Eski kasa" | "AsilPOS";
  carry?: CarryCheck | null;
  next?: CarryCheck | null;
  asilposDiffs?: readonly AsilposDiff[] | null;
  photoDiffs?: readonly PhotoDiff[] | null;
  emailError?: string | null;
  /** Fişsiz çıkış (bulgu 2; unreceiptedCashOut): "Gün içinde çıkan"ın kasadan çıkan satırlarından fazlası */
  unreceipted?: number | null;
  /** Günün kasadan çıkan satırları ("Neye çıktı" onlardan yazıldıysa okuyanın dilinde) */
  outs?: readonly CashOutLine[];
}, para: ParaBicimi, dil: Dil = "tr"): ReportCheck[] {
  const m = kasaRaporuMetin(dil);
  const kasa = i.kasa ?? "Eski kasa";
  const f = withCardExtra(i.report, i.cardExtra, i.offDevice, kasa);
  const c = computeCash(f);
  const out: ReportCheck[] = [];
  // Müdürün sabit metni zaten tam cümle: "E-posta gitmedi:" yinelenmez (emailFailedLine; bulgu 9)
  if (i.emailError) out.push({ key: "email", tone: "bad", text: emailFailedLine(i.emailError, dil) });
  if (Math.abs(c.paymentsDiff) >= CASH_TOLERANCE) {
    out.push({
      key: "payments",
      tone: "warn",
      text: m.cashReportChecks.odemeTurleriToplami(para.money(c.paymentsTotal), revenueWord(c, dil), para.money(Math.abs(c.paymentsDiff)), c.paymentsDiff > 0 ? m.cashReportChecks.fazla : m.cashReportChecks.az),
    });
  }
  // Fişsiz çıkış: satır girilmeden yazılan çıkış olması gerekeni düşürür, açığı örtebilir; neye çıktığı yanında (bulgu 2)
  if (i.unreceipted && i.unreceipted >= CASH_TOLERANCE) {
    const note = i.report.cashOutNote?.trim();
    out.push({ key: "unreceipted", tone: "warn", text: `${unreceiptedText(i.unreceipted, para, dil)}${note ? m.cashReportChecks.neyeCikti(cashOutNoteText(note, dil, { otomatik: i.report.cashOutNoteAuto, lines: i.outs })) : m.cashReportChecks.neyeCiktigiYazilmadi}` });
  }
  if (i.carry) out.push({ key: "carry", tone: "warn", text: m.cashReportChecks.acilisDevri(para.money(i.carry.opening), dayMonthTR(i.carry.prevDate, dil), para.money(i.carry.carry), carryDiffText(i.carry, para, dil)) });
  if (i.next) out.push({ key: "next", tone: "warn", text: nextWarning(i.next, para, dil) });
  if (okcHasFigures(f)) {
    for (const l of okcReconcile({ ...f, bankPos: f.bankPos ?? null }, "admin", para, kasa, dil)) if (l.tone === "warn") out.push({ key: l.key, tone: "warn", text: l.text });
  } else if (c.cardDiff !== null && Math.abs(c.cardDiff) >= CASH_TOLERANCE) {
    out.push({ key: "card", tone: "warn", text: m.cashReportChecks.bankaPosKartindan(kasaIc(kasa, dil), para.money(Math.abs(c.cardDiff)), c.cardDiff > 0 ? m.cashReportChecks.fazla : m.cashReportChecks.az) });
  }
  for (const d of i.asilposDiffs ?? []) out.push({ key: `asilpos:${d.field}`, tone: "warn", text: m.cashReportChecks.asilposFarkli(asilposDiffText(d, para, dil)) });
  for (const [n, d] of (i.photoDiffs ?? []).entries()) out.push({ key: `photo:${n}`, tone: "warn", text: m.cashReportChecks.fotograftanFarkli(photoDiffText(d, para, undefined, dil)) });
  return out;
}
