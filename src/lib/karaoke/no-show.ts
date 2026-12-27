import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";

import { karaokeOrtakMetin } from "./karaoke-ortak-metin";
import { dayLabel, isBlock, isCancelledBooking, isHold, timeRange, trClock, type DeskKind, type KaraokeStatus, type PaymentStatus } from "./session";

/**
 * "Gelmedi" işaretinin saf kuralları (sunucu, ekran ve testler paylaşır; docs/KARAOKE.md › Gelmedi). Misafiri gelmeyen
 * rezervasyon başlangıcından sonraki 30 dakikada onaysız işaretlenir; aynı sürede herkes, rezervasyonun bitişine kadar
 * yönetici geri alır. Sayacı kullanılmış
 * (uzatılmış ya da bitirilmiş) rezervasyon, rezervasyonsuz sayaç, kapatılan saat ve iptal işaretlenmez. İşaret ödemeye,
 * iadeye ve siteye dokunmaz. Testler: tests/karaoke-gelmedi.test.ts, tests/karaoke-gelmedi-db.test.ts.
 */

/** Başlangıçtan sonraki bu kadar dakika (0. ve 30. dakika dahil, 31. değil) */
export const NO_SHOW_MINUTES = 30;

const ms = (t: Date | string) => (typeof t === "string" ? Date.parse(t) : t.getTime());

/** Bu an, başlangıçtan sonraki işaretleme süresinde mi */
export function inNoShowWindow(startsAt: Date | string, atMs: number): boolean {
  const minute = Math.floor((atMs - ms(startsAt)) / 60_000);
  return minute >= 0 && minute <= NO_SHOW_MINUTES;
}

/**
 * Satırın geçerli işareti, yoksa null. İşaret konduğu saatin rezervasyonuna aittir: site başlangıcı değiştirince
 * eşitleme iki sütunu boşaltır; burada da yeni saatin süresinde olmayan işaret sayılmaz.
 * SQL'deki eşi: src/server/karaoke/extend.ts › notNoShow
 */
export function noShowAtOf(r: { startsAt: Date; noShowAt?: Date | null }): Date | null {
  return r.noShowAt && inNoShowWindow(r.startsAt, r.noShowAt.getTime()) ? r.noShowAt : null;
}

export const NO_SHOW_TEXT = {
  bookingOnly: zMetin(karaokeOrtakMetin, (m) => m.gelmediYalnizRezervasyon),
  cancelled: zMetin(karaokeOrtakMetin, (m) => m.gelmediIptal),
  extended: zMetin(karaokeOrtakMetin, (m) => m.gelmediUzatilmis),
  ended: zMetin(karaokeOrtakMetin, (m) => m.gelmediBitirilmis),
  window: zMetin(karaokeOrtakMetin, (m) => m.gelmediSuresi(NO_SHOW_MINUTES)),
  undoStaff: zMetin(karaokeOrtakMetin, (m) => m.gelmediGeriAlmaSuresi(NO_SHOW_MINUTES)),
  undoEnded: zMetin(karaokeOrtakMetin, (m) => m.gelmediRezervasyonBitti),
  undoFirst: zMetin(karaokeOrtakMetin, (m) => m.gelmediOnceGeriAlin(NO_SHOW_MINUTES)),
} as const;

/** İşaretlenebilir mi (null: evet). Zaten işaretli satırı çağıran ayırır (ikinci basış bir şey yapmaz) */
export function noShowRefusal(
  s: { source: "site" | "panel"; status: string; paymentStatus: string; startsAt: Date | string; extraMinutes: number; endedAt: Date | string | null; desk?: DeskKind | null },
  nowMs: number,
): string | null {
  const state = { status: s.status as KaraokeStatus, paymentStatus: s.paymentStatus as PaymentStatus };
  if (s.source !== "site" || isBlock(s)) return NO_SHOW_TEXT.bookingOnly;
  if (state.status === "cancelled" || state.paymentStatus === "expired" || isCancelledBooking(state)) return NO_SHOW_TEXT.cancelled;
  if (isHold(state)) return NO_SHOW_TEXT.bookingOnly;
  if (s.endedAt) return NO_SHOW_TEXT.ended;
  if (s.extraMinutes > 0) return NO_SHOW_TEXT.extended;
  return inNoShowWindow(s.startsAt, nowMs) ? null : NO_SHOW_TEXT.window;
}

/**
 * İşaret geri alınabilir mi (null: evet): personel işaretlemeyle aynı sürede, yönetici (`adminLevel`) rezervasyonun
 * bitişine kadar. Bitince kimse: geri alınan işaret süre doldu alarmını çaldırırdı
 */
export function noShowUndoRefusal(s: { startsAt: Date | string; endsAt: Date | string }, role: "admin" | "staff", nowMs: number): string | null {
  if (nowMs >= ms(s.endsAt)) return NO_SHOW_TEXT.undoEnded;
  // yönetici-kapsamı: sube düzey; karaokenin şubesi eylemde
  return role === "admin" || inNoShowWindow(s.startsAt, nowMs) ? null : NO_SHOW_TEXT.undoStaff;
}

/** Yöneticinin bildirimi: gün, saat, kişi sayısı ve kimin işaretlediği; misafirin adı ve tutar yok (kilit ekranı) */
export function noShowMessage(r: { startsAt: number; endsAt: number; guests: number | null; by: string | null }, nowMs: number, dil: Dil = "tr"): { title: string; body: string } {
  const m = karaokeOrtakMetin(dil);
  const when = `${dayLabel(trClock(r.startsAt).date, nowMs, dil)} ${timeRange(r.startsAt, r.endsAt)}`;
  return { title: m.gelmediBildirimi, body: [when, r.guests ? m.olayKisi(r.guests) : null, r.by ? m.gelmediIsaretleyen(r.by) : null].filter(Boolean).join(" · ") };
}
