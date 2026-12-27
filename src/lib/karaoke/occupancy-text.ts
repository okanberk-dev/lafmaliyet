import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { addDays, dayMonthTR } from "@/lib/reminders";

import type { HistoryRun } from "./history";
import { karaokeOrtakMetin } from "./karaoke-ortak-metin";
import {
  busiestBlock,
  emptiestBlock,
  INSIGHT_MIN_DAYS,
  INSIGHT_MIN_SESSIONS,
  LATE_CANCEL_HOURS,
  type GridCell,
  type OccupancyGrid,
  type OccupancySummary,
  type Period,
  type RoomHours,
} from "./occupancy";
import { karaokeErrorText } from "./sync-text";

/**
 * Doluluk ekranının Türkçe metinleri (saf; tests/karaoke-doluluk.test.ts). Rakamdan ve tarihten sonra ek gelmez
 * ("12 oturumun 3'ü" yerine "3 / 12 oturum"): ek rakamın okunuşuna göre değişir, yanlış yazılmasın.
 */

export const WEEKDAY_NAMES = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"]; // dil-sabit: Türkçe gün adları; İngilizcesi weekdayName
export const WEEKDAY_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"]; // dil-sabit: Türkçe gün adları; İngilizcesi weekdayName

// 5 Ocak 2026 Pazartesi: haftanın gününün adı takvimden okunur
const PAZARTESI = "2026-01-05";
/** Haftanın günü (0 Pazartesi): "Salı" / "Tuesday" */
export const weekdayName = (d: number, dil: Dil = "tr"): string => (dil === "en" ? ortakBicim(dil).gunAdi(addDays(PAZARTESI, d)) : WEEKDAY_NAMES[d]);
/** Kısası: "Sal" / "Tue" */
export const weekdayShort = (d: number, dil: Dil = "tr"): string => (dil === "en" ? weekdayName(d, dil).slice(0, 3) : WEEKDAY_SHORT[d]);

const two = (n: number) => String(n).padStart(2, "0");

/** İş günü saati → "10:00"; 24 → "00:00", 25 → "01:00" */
export function hourLabel(h: number): string {
  return `${two(h % 24)}:00`;
}

/** Saat aralığı: (14, 17) "14–17", gece yarısını geçen (23, 25) "23–01", tam gece yarısında biten (21, 24) "21–24" */
export function hourRangeLabel(h0: number, h1: number): string {
  return `${two(h0 % 24)}–${h1 === 24 ? "24" : two(h1 % 24)}`;
}

/** "10:00–22:00", "12:00–02:00" */
export function hoursText(h: RoomHours): string {
  return `${hourLabel(h.open)}–${hourLabel(h.close)}`;
}

/** Kapanış seçeneği: 22 "22:00", 24 "00:00 (gece yarısı)", 26 "02:00 (ertesi gün)" */
export function closeOptionLabel(h: number, dil: Dil = "tr"): string {
  const soz = karaokeOrtakMetin(dil);
  if (h < 24) return hourLabel(h);
  return `${hourLabel(h)} (${h === 24 ? soz.geceYarisi : soz.ertesiGun})`;
}

/** "Salı", "Salı–Perşembe" */
export function weekdayRange(d0: number, d1: number, dil: Dil = "tr"): string {
  return d0 === d1 ? weekdayName(d0, dil) : `${weekdayName(d0, dil)}–${weekdayName(d1, dil)}`;
}

/** Ardışık saatler aralık olarak: [24, 25] → "00:00–02:00"; [8, 24, 25] → "08:00–09:00, 00:00–02:00" */
export function hourRangesText(hours: number[]): string {
  const sorted = [...hours].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    out.push(`${hourLabel(sorted[i])}–${hourLabel(sorted[j] + 1)}`);
    i = j + 1;
  }
  return out.join(", ");
}

/** "2 sa 10 dk", "35 dk", "2 sa" */
export function minutesText(min: number, dil: Dil = "tr"): string {
  const soz = karaokeOrtakMetin(dil);
  const t = Math.round(min);
  const h = Math.floor(t / 60);
  const m = t % 60;
  return [h ? soz.sa(h) : "", m || !h ? soz.dk(m) : ""].filter(Boolean).join(" ");
}

/** "21 Ekim 2026" */
export function longDayText(date: string, dil: Dil = "tr"): string {
  return `${dayMonthTR(date, dil)} ${date.slice(0, 4)}`;
}

/** "Ocak–Eylül 2026", "Aralık 2025–Ocak 2026", "Eylül 2026" */
export function monthsRange(months: string[], dil: Dil = "tr"): string {
  const { monthLabel } = bicim(dil);
  if (!months.length) return "";
  const sorted = [...months].sort();
  const [a, b] = [sorted[0], sorted[sorted.length - 1]];
  if (a === b) return monthLabel(a);
  const name = (m: string) => monthLabel(m).replace(/ \d{4}$/, "");
  return a.slice(0, 4) === b.slice(0, 4) ? `${name(a)}–${name(b)} ${b.slice(0, 4)}` : `${monthLabel(a)}–${monthLabel(b)}`;
}

/** Oranın yüzdesi (işaretsiz): 0,75 → "75"; sıfır değil ama yuvarlanınca sıfır olacaksa bir ondalık ("0,4") */
function percentNumber(r: number, dil: Dil = "tr"): string {
  const { num } = ortakBicim(dil);
  const p = r * 100;
  return p > 0 && p < 0.5 ? num(p, 1) : num(p, 0);
}

/** "%75", "%0,4" */
export const percentText = (r: number, dil: Dil = "tr") => karaokeOrtakMetin(dil).yuzde(percentNumber(r, dil));

/**
 * Puan farkı tam puan olarak: +0,06 → 6, yarım puandan az fark 0. Rozetin rengi buna göre verilir (metinle aynı
 * yuvarlama): "aynı" yazan rozet gri kalır, yeşil ya da kırmızı olmaz.
 */
export function pointsValue(delta: number): number {
  return Math.round(delta * 100) || 0;
}

/** Puan farkı: +0,06 → "+6 puan", −0,04 → "−4 puan", yarım puandan az fark "aynı" */
export function pointsText(delta: number, dil: Dil = "tr"): string {
  const soz = karaokeOrtakMetin(dil);
  const p = pointsValue(delta);
  if (p === 0) return soz.ayni;
  return p > 0 ? soz.puan(p) : soz.puan2(-p);
}

/** Ekranın üstündeki dönem satırı (bugün hiç sayılmaz; ay bitmediyse dünkü güne kadar) */
export function periodLine(p: Period, hours: RoomHours, dil: Dil = "tr"): string {
  const soz = karaokeOrtakMetin(dil);
  const { monthLabel } = bicim(dil);
  const room = soz.odaSaatleri(hoursText(hours));
  const last = addDays(p.to, -1);
  if (p.kind === "ay" && p.month) {
    const title = monthLabel(p.month);
    if (!p.partial) return soz.gun2(title, p.days, room);
    const span = p.days === 0 ? soz.henuzTamamlanmisGunYok : p.days === 1 ? dayMonthTR(p.from, dil) : `${Number(p.from.slice(8))}–${dayMonthTR(last, dil)}`;
    return soz.bugunSayilmaz(title, span, room);
  }
  return soz.gunBugunSayilmaz(dayMonthTR(p.from, dil), dayMonthTR(last, dil), p.days, room);
}

/** Isı haritasının beş basamağı: 0 | %1–24 | %25–49 | %50–74 | %75+; kapalı saatte (ya da o gün dönemde yoksa) null */
export function bucket(ratio: number | null): 0 | 1 | 2 | 3 | 4 | null {
  if (ratio === null) return null;
  if (ratio <= 0) return 0;
  return ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 0.75 ? 3 : 4;
}

/**
 * Hücredeki rakam (yüzde işaretsiz). Boş hücre ve kapalı saat yazısız (sıfırlar haritayı kalabalıklaştırır; rengi ve
 * ayrıntı satırı söyler), o gün dönemde yoksa "–", sıfır değil ama yuvarlanınca 0 ise "<1"
 */
export function cellNumber(c: GridCell, dil: Dil = "tr"): string {
  const { num } = bicim(dil);
  if (c.ratio === null) return c.open ? "–" : "";
  if (c.ratio === 0) return "";
  if (c.ratio < 0.005) return "<1";
  return num(c.ratio * 100, 0);
}

function sessionsPart(c: GridCell, dil: Dil = "tr"): string | null {
  const soz = karaokeOrtakMetin(dil);
  const parts = [c.site ? soz.rezervasyon(c.site) : null, c.panel ? soz.rezervasyonsuzOturum(c.panel) : null].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** Hücrenin ekran okuyucu adı: "Cuma 21:00, yüzde 75 dolu", "Salı 08:00, kapalı" */
export function cellLabel(c: GridCell, dil: Dil = "tr"): string {
  const soz = karaokeOrtakMetin(dil);
  const { num } = bicim(dil);
  const at = `${weekdayName(c.weekday, dil)} ${hourLabel(c.hour)}`;
  if (!c.open) return c.outsideMin > 0 ? soz.odaSaatleriDisindaDakika(at, num(Math.round(c.outsideMin))) : soz.kapali(at);
  if (c.ratio === null) return soz.buDonemdeBuGun(at);
  return soz.yuzdeDolu(at, percentNumber(c.ratio, dil));
}

/** Seçilen hücrenin ayrıntı satırı */
export function cellDetail(c: GridCell, dil: Dil = "tr"): string {
  const soz = karaokeOrtakMetin(dil);
  const { num } = bicim(dil);
  const at = `${weekdayName(c.weekday, dil)} ${hourLabel(c.hour)}–${hourLabel(c.hour + 1)}`;
  const used = soz.kullanilanGun(c.busyDays, c.days);
  if (!c.open) {
    if (c.outsideMin <= 0) return soz.kapaliOdaSaatleriDisinda(at);
    return [at, soz.odaSaatleriDisinda, soz.dolu(minutesText(c.outsideMin, dil)), used, sessionsPart(c, dil)].filter(Boolean).join(" · ");
  }
  if (c.ratio === null) return soz.buDonemdeBuGunYok(at);
  const guests = c.guestsAvg !== null ? soz.ortalamaKisi(num(c.guestsAvg, 1)) : null;
  return [at, soz.dolu2(percentText(c.ratio, dil)), used, sessionsPart(c, dil), guests].filter(Boolean).join(" · ");
}

/** Öne çıkanlar: en çok iki satır; hesaplanmıyorsa nedeni (ekranda soluk tek satır) */
export function insightLines(grid: OccupancyGrid, s: OccupancySummary, p: Period, dil: Dil = "tr"): { lines: string[]; reason: string | null } {
  const soz = karaokeOrtakMetin(dil);
  const n = s.sessions.site + s.sessions.panel;
  if (p.days === 0) return { lines: [], reason: soz.buAyinTamamlanmisGunu };
  if (n === 0) return { lines: [], reason: soz.buDonemdeOturumYok };
  if (p.days < INSIGHT_MIN_DAYS || n < INSIGHT_MIN_SESSIONS) {
    const now = p.days < INSIGHT_MIN_DAYS ? soz.gunOturum(p.days, n) : soz.oturum(n);
    return { lines: [], reason: soz.oneCikanlarIcinEn(INSIGHT_MIN_SESSIONS, now) };
  }
  const lines: string[] = [];
  const empty = emptiestBlock(grid);
  if (empty) lines.push(soz.enBosSaatlerDolu(weekdayRange(empty.d0, empty.d1, dil), hourRangeLabel(empty.h0, empty.h1), percentText(empty.ratio, dil)));
  const c = s.cancellations;
  if (c.lateRate !== null && c.lateRate >= 0.15 && c.late >= 3) {
    lines.push(soz.sonSaatteIptalRezervasyon(LATE_CANCEL_HOURS, c.late, percentText(c.lateRate, dil)));
  } else {
    const busy = busiestBlock(grid);
    if (busy) lines.push(soz.enDoluSaatlerDolu(weekdayRange(busy.d0, busy.d1, dil), hourRangeLabel(busy.h0, busy.h1), percentText(busy.ratio, dil)));
  }
  return { lines, reason: lines.length ? null : soz.belirginBirBosYa };
}

export type KpiKey = "occupancy" | "revenue" | "extension" | "cancel" | "lead";

/** Saat sayısı: 10'dan azsa bir ondalık ("4,5"), değilse tam */
function hoursNumber(min: number, dil: Dil = "tr"): string {
  const { num } = bicim(dil);
  const h = min / 60;
  return num(h, h > 0 && h < 10 ? 1 : 0);
}

/** Beş göstergenin rakamı ve alt satırı (eğik çizgili biçim: "3 / 12 oturum", rakamdan sonra ek yok) */
export function kpiTexts(s: OccupancySummary, dil: Dil = "tr"): Record<KpiKey, { value: string; sub: string }> {
  const soz = karaokeOrtakMetin(dil);
  const { num, tl } = bicim(dil);
  const occupancy =
    s.ratio === null
      ? { value: "–", sub: s.days ? soz.buDonemdeAcikSaat : soz.tamamlanmisGunYok }
      : { value: percentText(s.ratio, dil), sub: soz.saatDolu(hoursNumber(s.occupiedMin, dil), hoursNumber(s.capacityMin, dil)) };

  const r = s.revenue;
  const revenue =
    r.perHour === null
      ? { value: "–", sub: soz.buDonemdeUcretiBilinen }
      : { value: tl(r.perHour / 100), sub: r.perOpenHour !== null ? soz.rezervasyonUcretleriAcikSaat(tl(r.perOpenHour / 100)) : soz.rezervasyonUcretleri };

  const e = s.extension;
  const extension =
    !e.total || e.rate === null
      ? { value: "–", sub: soz.buDonemdeOturumYok2 }
      : { value: percentText(e.rate, dil), sub: e.extended ? soz.oturumUzatildiOrtalamaDk(e.extended, e.total, num(e.avgMinutes, 0)) : soz.uzatilanOturumYok };

  const c = s.cancellations;
  const cancel =
    !c.bookings || c.lateRate === null
      ? { value: "–", sub: soz.buDonemdeSiteRezervasyonu }
      : {
          value: percentText(c.lateRate, dil),
          sub: [
            ...(c.cancelled
              ? [soz.rezervasyonSonSaatte(c.late, c.bookings, LATE_CANCEL_HOURS), soz.toplamIptal(c.cancelled), c.unknownTime ? soz.iptalinZamaniBilinmiyor(c.unknownTime) : null]
              : [soz.rezervasyonIptalYok(c.bookings)]),
            s.noShows ? soz.gelmediSayisi(s.noShows) : null,
          ]
            .filter(Boolean)
            .join(" · "),
        };

  const l = s.lead;
  let lead: { value: string; sub: string };
  if (!l.n || l.avgDays === null) {
    lead = { value: "–", sub: l.missing ? soz.rezervasyonunTarihiYok(l.missing) : soz.buDonemdeSiteRezervasyonu };
  } else {
    const parts = [soz.ortalama, l.medianDays === 0 ? soz.yarisiAyniGun : soz.yarisiEnCokGun(num(l.medianDays, 1))];
    if (l.medianDays !== 0 && l.sameDayShare) parts.push(soz.ayniGun(percentText(l.sameDayShare, dil)));
    if (l.missing) parts.push(soz.rezervasyonunTarihiYok(l.missing));
    lead = { value: soz.gun3(num(l.avgDays, 1)), sub: parts.join(" · ") };
  }

  return { occupancy, revenue, extension, cancel, lead };
}

/**
 * Geçmişi siteden alma bitince çıkan bildirim (sunucu eyleminin sonucu). İlk almada ilerleme bütün aylara göre
 * ("4 / 10 ay alındı"), yeniden almada bu çalışmada okunan aylara göre (eski aylar zaten alınmıştı)
 */
export function historyToast(r: HistoryRun, dil: Dil = "tr"): { tone: "success" | "info" | "error"; text: string } {
  const soz = karaokeOrtakMetin(dil);
  if (r.status === "ok") return { tone: "success", text: soz.gecmisAlindiAyRezervasyon(Boolean(r.reread), r.read.length, r.reservations) };
  const head = r.reread ? soz.ayYenidenOkundu(r.read.length, r.read.length + r.remaining.length) : soz.ayAlindi(r.done, r.total);
  if (r.status === "partial") return { tone: "info", text: r.reread ? soz.sureYetmediBirazdanYeniden(head) : soz.kalaniIcinDevamEt(head) };
  return { tone: "error", text: `${head}. ${r.error ? karaokeErrorText(r.error, dil) : soz.bilinmeyenHata}` };
}
