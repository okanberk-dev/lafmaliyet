import { dayMonthYearTR } from "@/lib/asilpos/switch";
import type { Dil } from "@/lib/dil";
import { kasaRaporuMetin } from "@/lib/kasa-raporu-metin";
import { dayMonthTR, todayTR } from "@/lib/reminders";

/**
 * Saklanan ModPOS föylerinin (geçmiş) görünümü için saf yardımcılar. ModPOS'la canlı bağlantı 29 Kasım 2026'da
 * kaldırıldı (docs/planlar/modpos-kaldirma.md): föy artık çekilmez, eski günlerin föyü Kasa ekranında okunur.
 */

/** Günün yazısı: bu yılsa "2 Kasım", değilse "2 Kasım 2025" */
export function modposDayText(day: string, now: Date, dil: Dil = "tr"): string {
  return day.slice(0, 4) === todayTR(now).slice(0, 4) ? dayMonthTR(day, dil) : dayMonthYearTR(day, dil);
}

/** "bugün 08:02", "dün 23:10", "2 Kasım 08:02" (TR) */
export function timeText(iso: string, now: Date, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil).gecmis;
  const t = new Date(iso);
  // Bozuk saklanmış an sayfayı düşürmesin
  if (Number.isNaN(t.getTime())) return m.bilinmeyenAn;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(t);
  const hm = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(t);
  const today = todayTR(now);
  if (day === today) return m.bugun(hm);
  const y = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (day === y) return m.dun(hm);
  return `${modposDayText(day, now, dil)} ${hm}`;
}

/**
 * Ay rakamına yedeğin eski genel kaydı (settings › `modposAyYedegi`; bugün şube ayarı `modpos`, src/server/modpos/fallback.ts):
 * açıkken kasa raporu (ve AsilPOS gün sonu) olmayan eski günün cirosu kapanmış ModPOS föyünden aya girer. Ekrandaki
 * anahtarı kaldırıldı, değer olduğu gibi okunur (docs/planlar/modpos-kaldirma.md › C1)
 */
export const MODPOS_FALLBACK_KEY = "modposAyYedegi";
