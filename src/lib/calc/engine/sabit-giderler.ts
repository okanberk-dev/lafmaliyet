import { paidWithholdingRate } from "../../bordro/stopaj";
import { genelBakisHesapMetin } from "../../genel-bakis-hesap-metin";
import type { FixedExpense, Month, Settings } from "../types";
import { daysInMonth } from "./yardimcilar";

// ============================================================================
// Sabit giderler
// ============================================================================

/** Standart bir ay için aylık karşılık (Sabit Giderler sayfası) */
export function fixedMonthly(fe: Pick<FixedExpense, "period" | "amount">, st: Settings): number {
  switch (fe.period) {
    case "gunluk":
      return fe.amount * st.acikGun;
    case "haftalik":
      return (fe.amount * 52) / 12;
    case "yillik":
      return fe.amount / 12;
    default:
      return fe.amount;
  }
}

/**
 * Belirli bir ay için tutar (Gelir-gider tablosu): günlük kalem × açık gün; ötekiler aylık karşılık × gün ÷ ayın gün
 * sayısı. `days` aylık kalemlerin günü (prorationDays): açık gün elle girildiyse o, kasa raporlarından geliyorsa
 * raporların kapsadığı takvim günü
 */
export function fixedForMonth(fe: Pick<FixedExpense, "period" | "amount">, st: Settings, openDays: number, dim: number, days = openDays): number {
  if (fe.period === "gunluk") return fe.amount * openDays;
  return (fixedMonthly(fe, st) * days) / dim;
}

/** Kira stopajı oranı (yılın kuralından, src/lib/bordro/rules.ts; 2026: %20) */
export function rentWithholdingRate(month: string): number {
  return paidWithholdingRate("kira", Number(month.slice(0, 4)));
}

/**
 * Resmi kiranın brütü: brüt girildiyse o, net girildiyse net ÷ (1 − stopaj oranı); resmi kira yoksa null. Ev sahibi şirketse
 * (Faz 5) stopaj yoktur: resmi kira yazılı olsa da null
 */
export function officialRentGross(fe: Pick<FixedExpense, "officialAmount" | "officialBasis" | "landlordType">, rate: number): number | null {
  if (fe.landlordType === "sirket") return null;
  const a = fe.officialAmount;
  if (a === null || a === undefined || !(a > 0)) return null;
  return fe.officialBasis === "net" && rate < 1 ? a / (1 - rate) : a;
}

/**
 * Kalemin o aydaki aylık kira stopajı: resmi brüt × yılın kira stopajı oranı; resmi kirası yoksa (ya da ev sahibi
 * şirketse) 0. Standart sabit gidere ve Gelir-gider'in "Kira stopajı" satırına giren tutar; Sabit giderler sayfasının
 * kartları ve listesi de bunu sayar (tek kural)
 */
export function rentStopajOf(f: Pick<FixedExpense, "officialAmount" | "officialBasis" | "landlordType">, month: string): number {
  const rate = rentWithholdingRate(month);
  const gross = officialRentGross(f, rate);
  return gross === null ? 0 : gross * rate;
}

/** Resmi kiranın stopaj hücresinin çift sayım uyarısı */
export const rentStopajTwinText = (name: string) =>
  `"${name}" sabit gideri de sayılıyor: kira stopajı resmi kiradan bu satırda hesaplanır, aynı stopaj iki kez girer. Sabit gideri bitirin (Giderler › Sabit giderler). Tutar kendiliğinden değişmez.`;

/** Kira stopajının çift sayım uyarısının başlığı (Genel bakış) */
export const RENT_STOPAJ_TWIN_TITLE = genelBakisHesapMetin.tr.stopajIkiKez;

/** Gelir-gider'in kira stopajı satırının anahtarı (kalem başına) */
export const stopajKey = (fixedId: number) => `stopaj:${fixedId}`;

/**
 * Aylık kalemlerin (aylık, haftalık, yıllık sabit giderler ve personel) ayın kaçta kaçına düştüğü gün sayısı. Açık gün
 * elle girildiyse (ör. açılış ayı Temmuz 23 gün) o gün; kasa raporlarından geliyorsa raporların kapsadığı takvim
 * günü (biten ayda ayın tamamı, süren ayda bugüne kadar). Kapalı bir gün (bayram, raporu hiç girilmemiş gün) kira ve
 * maaşı düşürmez: cirosu zaten 0'dır, gider ise tam ödenir. Günlük kalemler yine açık günle çarpılır.
 *
 * Hiçbir zaman ayın gün sayısını aşmaz: iki şube aynı gün açıkken de oran en çok 1'dir (denetim 13 Kasım KP-X1).
 * `closed`: ay bitti (takvim ayı geçti). Kasadan gelen ay o zaman ayın sonuna kadar sayılır; ayın 1'inde 00:00-05:00
 * arası son günün raporu daha beklenirken (iş günü 05:00'te değişir) personel ve sabit gider bir gün eksik oranlanmaz
 * (HM-10)
 */
export function prorationDays(info: Pick<Month, "month" | "openDays" | "sources" | "kasa"> | undefined, closed = false): number {
  if (!info) return 0;
  const dim = daysInMonth(info.month);
  const open = Math.min(dim, info.openDays ?? 0);
  const till = info.kasa?.till;
  if (info.sources?.openDays !== "kasa" || !till) return open;
  const to = closed ? `${info.month}-${String(dim).padStart(2, "0")}` : till.to;
  const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${till.from}T00:00:00Z`)) / 86_400_000) + 1;
  return Number.isFinite(span) ? Math.min(dim, Math.max(open, span)) : open;
}
