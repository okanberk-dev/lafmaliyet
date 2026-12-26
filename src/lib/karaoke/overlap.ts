import type { Dil } from "@/lib/dil";
import { blockReason } from "./desk";
import { karaokeOrtakMetin } from "./karaoke-ortak-metin";
import { dayLabel, isBlock, isHold, isNoShow, timeRange, trClock, type KaraokeSessionDTO } from "./session";
import { sessionName } from "./timer-requests";

/**
 * Rezervasyonsuz oturumun (hızlı sayaç) ya da bir oturumun uzatmasının sitedeki bir rezervasyonla çakışması (saf;
 * sunucu eylemi, ekran ve testler paylaşır; tests/karaoke-cakisma.test.ts). Oda tektir: barda bir grup rezervasyonsuz
 * başlatılırken ya da süre uzatılırken o saatte sitede hâlâ geçerli bir rezervasyon varsa personele sorulur. Kesin
 * engel değildir (bar, gelenin rezervasyonu yapan grup olduğunu bilebilir); onaylanınca yine de kaydedilir.
 *
 * Geçerli rezervasyon: sitenin (source "site"), iptal edilmemiş, ödeme sayfası açık bekleyen tutma değil, süresi dolup
 * düşmemiş ya da iade edilmemiş, panelde "bitti" ya da "Gelmedi" denmemiş. Onay bekleyen (kasada ödenecek) talep, ödenmiş rezervasyon ve
 * köşkte elle alınan rezervasyon geçerlidir. Köşkün kapattığı saatler (elle "Saati kapat") de odayı tutar ama
 * rezervasyon değildir: kendi sözüyle söylenir ("Bu saatler kapatıldı: 14:00–17:00"). Uç uca gelen saatler (20:00'de
 * biten, 20:00'de başlayan) çakışmaz.
 */

export type OverlapSession = Pick<
  KaraokeSessionDTO,
  "id" | "source" | "customerName" | "startsAt" | "endsAt" | "extraMinutes" | "status" | "paymentStatus" | "endedAt"
> &
  Partial<Pick<KaraokeSessionDTO, "desk" | "note" | "noShowAt">>;

/** Bu oturum odayı tutuyor mu (sitede hâlâ geçerli bir rezervasyon) */
export function holdsRoom(s: OverlapSession): boolean {
  if (s.source !== "site") return false;
  if (s.status === "cancelled" || isHold(s)) return false;
  if (s.paymentStatus === "expired" || s.paymentStatus === "refunded") return false;
  return !s.endedAt && !isNoShow(s);
}

const startOf = (s: Pick<OverlapSession, "startsAt">) => Date.parse(s.startsAt);
/** Uzatmalar dahil bitiş */
const endOf = (s: Pick<OverlapSession, "endsAt" | "extraMinutes">) => Date.parse(s.endsAt) + s.extraMinutes * 60_000;

/** [start, end) aralığıyla çakışan geçerli rezervasyonlar, başlangıç sırasıyla; `excludeId` (uzatılan oturum) sayılmaz */
export function siteOverlaps<T extends OverlapSession>(window: { start: number; end: number }, sessions: readonly T[], excludeId?: number): T[] {
  if (!(window.end > window.start)) return [];
  return sessions
    .filter((s) => s.id !== excludeId && holdsRoom(s) && startOf(s) < window.end && endOf(s) > window.start)
    .sort((a, b) => startOf(a) - startOf(b) || a.id - b.id);
}

/** "Deniz adına 20:00–22:00" (bugün değilse "Yarın 00:30–02:00"); adsız rezervasyonda yalnız saat */
function describe(s: OverlapSession, nowMs: number, dil: Dil = "tr"): string {
  const m = karaokeOrtakMetin(dil);
  const start = startOf(s);
  const date = trClock(start).date;
  const range = `${date === trClock(nowMs).date ? "" : `${dayLabel(date, nowMs, dil)} `}${timeRange(start, endOf(s))}`;
  const name = s.customerName?.trim();
  return name ? m.adina(name, range) : range;
}

export type OverlapAction = "start" | "extend";

/** Kapatılan saat: "14:00–17:00 (özel etkinlik)"; bugün değilse günüyle */
function describeBlock(s: OverlapSession, nowMs: number, dil: Dil = "tr"): string {
  const start = startOf(s);
  const date = trClock(start).date;
  const range = `${date === trClock(nowMs).date ? "" : `${dayLabel(date, nowMs, dil)} `}${timeRange(start, endOf(s))}`;
  const reason = blockReason(s.note);
  return reason ? `${range} (${reason})` : range;
}

/**
 * "Bu saatte sitede Deniz adına 20:00–22:00 rezervasyon var."; birden çok rezervasyonda hepsi sayılır. Kapatılan saatler
 * ayrı cümle: "Bu saatler kapatıldı: 14:00–17:00 (özel etkinlik)." Yoksa null
 */
export function overlapText(list: readonly OverlapSession[], nowMs: number, dil: Dil = "tr"): string | null {
  const m = karaokeOrtakMetin(dil);
  if (!list.length) return null;
  const bookings = list.filter((s) => !isBlock(s));
  const blocks = list.filter(isBlock);
  const parts: string[] = [];
  if (bookings.length === 1) parts.push(m.buSaatteSitedeRezervasyon(describe(bookings[0], nowMs, dil)));
  else if (bookings.length) parts.push(m.buSaatteSitedeRezervasyonVar(bookings.length, bookings.map((s) => describe(s, nowMs, dil)).join("; ")));
  if (blocks.length) parts.push(m.buSaatlerKapatildi(blocks.map((s) => describeBlock(s, nowMs, dil)).join("; ")));
  return parts.join(" ");
}

/** Sorunun başlığı: yalnız kapatılan saatse "Bu saatler kapalı", değilse "Sitede rezervasyon var" */
export function overlapTitle(list: readonly OverlapSession[], dil: Dil = "tr"): string {
  const m = karaokeOrtakMetin(dil);
  return list.length && list.every(isBlock) ? m.buSaatlerKapali : m.sitedeRezervasyonVar;
}

/** Personele sorulan metin: "Bu saatte sitede Deniz adına 20:00–22:00 rezervasyon var. Yine de başlatılsın mı?" */
export function overlapMessage(list: readonly OverlapSession[], action: OverlapAction, nowMs: number, dil: Dil = "tr"): string | null {
  const m = karaokeOrtakMetin(dil);
  const text = overlapText(list, nowMs, dil);
  return text ? `${text} ${action === "start" ? m.yineDeBaslatilsinMi : m.yineDeUzatilsinMi}` : null;
}

/** Sunucunun sorduğu çakışma: eylem kaydetmeden döner, ekran onay alıp `force` ile yeniden gönderir */
export interface OverlapConflict {
  /** Sorunun başlığı (overlapTitle) */
  title: string;
  message: string;
  bookings: { id: number; name: string | null; startsAt: string; endsAt: string }[];
}

export function overlapConflict(list: readonly OverlapSession[], action: OverlapAction, nowMs: number, dil: Dil = "tr"): OverlapConflict | null {
  const message = overlapMessage(list, action, nowMs, dil);
  if (!message) return null;
  return {
    title: overlapTitle(list, dil),
    message,
    bookings: list.map((s) => ({ id: s.id, name: s.customerName, startsAt: s.startsAt, endsAt: new Date(endOf(s)).toISOString() })),
  };
}

/** Uzatmanın yeni aldığı aralık: şimdiki bitişten (uzatmalar dahil) yeni bitişe */
export function extensionWindow(s: Pick<OverlapSession, "endsAt" | "extraMinutes">, addMinutes: number): { start: number; end: number } {
  const end = endOf(s);
  return { start: end, end: end + addMinutes * 60_000 };
}

/**
 * Panelde o an süren sayaç (rezervasyonsuz oturum, hızlı sayaç): başlamış, "bitti" denmemiş, uzatmalar dahil bitişi
 * gelmemiş. Silinen sayaç listede yoktur; süresi dolup susturulmamış sayaç da "şu an dolu" sayılmaz (bitişi geçti)
 */
function runningPanelSession(s: OverlapSession, nowMs: number): boolean {
  return s.source === "panel" && s.status !== "cancelled" && !s.endedAt && startOf(s) <= nowMs && endOf(s) > nowMs;
}

/**
 * Ters yön (senkron planı P5 c; tests/karaoke-cakisma.test.ts): bar rezervasyonsuz bir grubu odaya alıp sayacı
 * başlattıktan sonra sitede aynı saate rezervasyon gelirse site bunu bilmez ve kabul eder. Sitedeki geçerli rezervasyonun
 * aralığı o an süren panel sayacının aralığıyla (uzatmalar dahil bitiş) kesişiyorsa sayacın bitişi (ms; birden çok
 * sayaç varsa en geç biteni), yoksa null. Uç uca gelen saatler (sayaç 22:00'de biter, rezervasyon 22:00'de başlar),
 * bitmiş ya da silinmiş sayaç, sitenin olmayan (panelin) satırı ve kapatılan saat (rezervasyon değil) çakışma değildir.
 * Oda tektir (KARAOKE_ROOMS): oda ayrımı yok. Eşitlemenin bildirimi, bar ekranının satırı ve zil aynı işleve bakar
 */
export function roomBusyUntil(booking: OverlapSession, sessions: readonly OverlapSession[], nowMs: number): number | null {
  if (!holdsRoom(booking) || isBlock(booking)) return null;
  const start = startOf(booking);
  const end = endOf(booking);
  if (!(end > start)) return null;
  let until: number | null = null;
  for (const s of sessions) {
    if (!runningPanelSession(s, nowMs) || !(startOf(s) < end && endOf(s) > start)) continue;
    until = Math.max(until ?? endOf(s), endOf(s));
  }
  return until;
}

/**
 * "Gelmedi" geri alınırken odada süren başka oturumlar (`exceptId`: işaretli rezervasyonun kendisi): süren sayaç ve o an
 * odayı tutan öteki rezervasyon (uzaması bitmemiş önceki grup). Kapatılan saat oturum değildir
 */
export function runningOthers<T extends OverlapSession>(sessions: readonly T[], exceptId: number, nowMs: number): T[] {
  return sessions
    .filter((s) => s.id !== exceptId && (runningPanelSession(s, nowMs) || (holdsRoom(s) && !isBlock(s) && startOf(s) <= nowMs && endOf(s) > nowMs)))
    .sort((a, b) => endOf(b) - endOf(a) || a.id - b.id);
}

/** Geri almanın sorusu (sunucu yazmadan döner, ekran onay alıp `force` ile yeniden gönderir): hangi oturum, ne zamana kadar */
export function noShowUndoConflict(running: readonly OverlapSession[], dil: Dil = "tr"): { title: string; message: string } | null {
  if (!running.length) return null;
  const m = karaokeOrtakMetin(dil);
  return { title: m.gelmediOdaDolu, message: m.gelmediGeriAlinsinMi(running.map((s) => m.gelmediSurenOturum(sessionName(s, dil), trClock(endOf(s)).time)).join("; ")) };
}
