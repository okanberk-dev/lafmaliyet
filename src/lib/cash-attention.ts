/**
 * Kayıtlı kasa raporunun dikkat isteyen durumları: ay listesinin rozetleri (cash-history.tsx) ve tek gün görünümündeki
 * rapor dökümünün özeti (cash-form.tsx) aynı yerden okur. Gün açıkken ay listesi çizilmediği için döküm bunlardan biri
 * varken açık gelir ve özet satırı kısa adını söyler (inceleme, 25 Kasım 2026: "Yazarkasa tutmuyor" ve "Z tutmuyor"
 * tek gün görünümünde hiçbir yerde görünmüyordu). Saf; tests/kasa-sade-gorunum.test.ts.
 */

import { CASH_TOLERANCE, computeCash, unreceiptedLabel, withCardExtra, type CashOffDevice } from "@/lib/cash-report";
import type { ParaBicimi } from "@/lib/format";
import { okcHasFigures, okcReconcile, type OkcReportFields } from "@/lib/okc-z";
import type { Dil } from "@/lib/dil";
import { kasaAyMetin } from "./kasa-ay-metin";

type ReportLike = Parameters<typeof computeCash>[0] & OkcReportFields;

/** Raporun kendi rakamlarından çıkan üç işaret (ay listesindeki rozetlerle aynı kural) */
export interface ReportFlags {
  /** Ödeme türlerinin toplamı Z'yi tutmuyor ("Z tutmuyor") */
  paymentsOff: boolean;
  /** Kart farkı (tolerans dışında; değilse null): "Kart +120 ₺" */
  cardDiff: number | null;
  /** Yazarkasa Z'si kendi içinde tutmuyor ("Yazarkasa tutmuyor") */
  okcOff: boolean;
}

export function reportFlags(report: ReportLike, para: ParaBicimi, extras: { cardExtra?: number | null; offDevice?: CashOffDevice | null; kasa?: "Eski kasa" | "AsilPOS" } = {}, dil: Dil = "tr"): ReportFlags {
  // AsilPOS gününde kart farkı kartla bahşiş ve cari tahsilatını (G11) ve yazarkasadan geçmeyen kartı (Faz 2) düşer
  const c = computeCash(withCardExtra(report, extras.cardExtra, extras.offDevice, extras.kasa));
  return {
    paymentsOff: Math.abs(c.paymentsDiff) >= CASH_TOLERANCE,
    cardDiff: c.cardDiff !== null && Math.abs(c.cardDiff) >= CASH_TOLERANCE ? c.cardDiff : null,
    okcOff: okcHasFigures(report) && okcReconcile(report, "admin", para, undefined, dil).some((l) => l.key === "okc-self"),
  };
}

export const cardDiffLabel = (d: number, para: ParaBicimi, dil: Dil = "tr") => {
  const m = kasaAyMetin(dil);
  return m.cashAttention.kart(d > 0 ? "+" : "−", para.money(Math.abs(d)));
};

/**
 * Dikkat isteyenlerin kısa adları (sırası ay listesininki): fotoğraftan farklı, AsilPOS'tan farklı,
 * fişsiz çıkış (bulgu 2; "Fişsiz çıkış: 500 ₺", unreceiptedCashOut), Z tutmuyor, kart farkı, yazarkasa tutmuyor. Boşsa her
 * şey yolunda
 */
export function reportAttention(flags: ReportFlags, para: ParaBicimi, o: { photoDiffs?: number; asilposDiffs?: number; unreceipted?: number | null } = {}, dil: Dil = "tr"): string[] {
  const m = kasaAyMetin(dil);
  const out: string[] = [];
  if (o.photoDiffs) out.push(m.cashAttention.fotograftanFarkli);
  if (o.asilposDiffs) out.push(m.cashAttention.asilposFarkli);
  if (o.unreceipted && o.unreceipted >= CASH_TOLERANCE) out.push(unreceiptedLabel(o.unreceipted, para, dil));
  if (flags.paymentsOff) out.push(m.cashAttention.zTutmuyor);
  if (flags.cardDiff !== null) out.push(cardDiffLabel(flags.cardDiff, para, dil));
  if (flags.okcOff) out.push(m.cashAttention.yazarkasaTutmuyor);
  return out;
}
