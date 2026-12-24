/**
 * Haftalık özetin metinleri (saf; tests/haftalik-ozet.test.ts): kaynak adları, hafta aralığı, ciro eğilimi, konu,
 * başlık, okunamayanlar, Ödemeler'deki durum satırı ve alıcılar. Rakamdan ve tarihten sonra ek gelmez ("Latte: …",
 * "Latte'de" değil): ek okunuşa göre değişir, yanlış yazılmasın.
 */

import { MONTH_NAMES } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { tarihEN } from "@/lib/dil/tarih";
import { dateTimeTR } from "@/lib/format";
import { addDays } from "@/lib/reminders";

import {
  CLAIM_RETRY,
  CLAIM_SENDING,
  CLAIM_UNCERTAIN,
  claimStateOf,
  nextWeeklyTry,
  weekdayName,
  WEEKLY_LOG_PREFIX,
  WEEKLY_SAMPLE_PREFIX,
  type WeekInfo,
  type WeeklySource,
  type WeeklySummary,
} from "./core";
import { haftalikDurumMetin } from "./durum-metin";
import { haftalikEpostaMetin } from "./haftalik-eposta-metin";

export const SOURCE_LABELS: Record<WeeklySource, string> = haftalikDurumMetin.tr.kaynak;

const dayOf = (d: string) => Number(d.slice(8, 10));
const monthOf = (d: string) => MONTH_NAMES[Number(d.slice(5, 7)) - 1];

/** "19–25 Ekim", "26 Ekim – 1 Kasım", "28 Aralık 2026 – 3 Ocak 2027" */
export function weekRangeText(from: string, to: string, dil: Dil = "tr"): string {
  if (dil === "en") return from.slice(0, 4) === to.slice(0, 4) ? tarihEN.aralik(from, to) : `${dayOf(from)} ${tarihEN.ayYil(from)} – ${dayOf(to)} ${tarihEN.ayYil(to)}`;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${dayOf(from)}–${dayOf(to)} ${monthOf(to)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${dayOf(from)} ${monthOf(from)} – ${dayOf(to)} ${monthOf(to)}`;
  return `${dayOf(from)} ${monthOf(from)} ${from.slice(0, 4)} – ${dayOf(to)} ${monthOf(to)} ${to.slice(0, 4)}`;
}

/** Geçen haftanın cirosu önceki haftaların ortalamasına göre: "önceki 4 haftaya göre %12 az", %2'den az farkta "aynı" */
export function trendText(last: number, avg: number, dil: Dil = "tr"): string {
  const m = haftalikEpostaMetin(dil);
  const d = avg > 0 ? (last - avg) / avg : 0;
  if (Math.abs(d) < 0.02) return m.egilimAyni;
  return m.egilim(Math.round(Math.abs(d) * 100), d < 0);
}

const SUBJECT_MAX = 150;

/**
 * Konu: "Haftalık özet: <ilk madde> · +4 madde"; maddesizse "Haftalık özet: bu hafta dikkat isteyen bir şey yok";
 * örnekte başta "Örnek · ". En çok 150 karakter: uzun başlık kısalır ("…"), madde sayısı kalır.
 */
export function subjectOf(s: Pick<WeeklySummary, "items">, sample = false, dil: Dil = "tr"): string {
  const m = haftalikEpostaMetin(dil);
  const head = `${sample ? m.ornek : ""}${m.konuBasi}`;
  if (!s.items.length) return `${head}${m.konuSakin}`;
  const tail = s.items.length > 1 ? m.konuDaha(s.items.length - 1) : "";
  let title = s.items[0].title;
  const room = SUBJECT_MAX - head.length - tail.length;
  if (title.length > room) title = `${title.slice(0, room - 1).trimEnd()}…`;
  return `${head}${title}${tail}`;
}

/** E-postanın başlığı */
export function headlineOf(s: Pick<WeeklySummary, "items">, dil: Dil = "tr"): string {
  return haftalikEpostaMetin(dil).baslik(s.items.length);
}

/** "Bu hafta okunamadı: nakit planı, karaoke doluluğu."; okunamayan yoksa null */
export function failedText(failed: readonly WeeklySource[], dil: Dil = "tr"): string | null {
  return failed.length ? haftalikEpostaMetin(dil).okunamadi(failed.map((f) => haftalikDurumMetin(dil).kaynak[f]).join(", ")) : null;
}

/** Kayıt yazmadan biten adımın (job_runs) nedeni; listede olmayan kod (gitti, kapalı) durum satırını değiştirmez */
const STEP_REASONS = (m: typeof haftalikDurumMetin.tr) =>
  new Map([
    ["late", m.sureYetmedi],
    ["nokey", m.resendYok],
    ["error", ""],
  ]);

const capital = (v: string) => v.charAt(0).toLocaleUpperCase("tr-TR") + v.slice(1);

/**
 * Ödemeler › E-posta bildirimleri › Haftalık özet satırının durumu. `row`: bu haftanın gönderim kaydı
 * (notification_log "haftalik:<hafta>"), `rowDay` son denemesinin iş günü; `weekSentAt`: haftalik.gecmis'teki bu haftanın
 * gönderimi (kayıt silinse de kalır); `lastStep`: bu haftanın son sabah işindeki haftalık adım (süre yetmedi, Resend yok,
 * hiçbir bilgi okunamadı gibi kayıt yazılmadan biten günler); `lastSentAt`: son başarılı gönderim; `hourTR`: İstanbul
 * saati. Gönderilemeyen haftada başarısız günün ve sıradaki denemenin adı yazılır ("bu sabah" sabah işinden önce).
 */
export function weeklyStatusText(i: {
  enabled: boolean;
  week: WeekInfo;
  row: { ok: boolean; error: string | null; sentAt: string } | null;
  rowDay?: string | null;
  weekSentAt?: string | null;
  lastStep?: { day: string; code: string } | null;
  /** Bu haftanın son sabah işinin günü (haftalık adım yazmasa da: kapalıyken salı / çarşamba işi adım yazmaz) */
  lastRunDay?: string | null;
  lastSentAt: string | null;
  now: number;
  hourTR: number;
}, dil: Dil = "tr"): string {
  const m = haftalikDurumMetin(dil);
  const reasons = STEP_REASONS(m);
  const gunAdi = (day: string) => (dil === "en" ? tarihEN.uzunGun(day).split(" ")[0] : weekdayName(day));
  if (!i.enabled) return m.kapali;
  const state = claimStateOf(i.row, i.now);
  if (state === "sent") return m.gonderildi(dateTimeTR(i.row!.sentAt));
  if (i.weekSentAt) return m.gonderildi(dateTimeTR(i.weekSentAt));
  if (state === "busy") return m.gonderiliyor;
  if (state === "unknown") return m.yaridaKaldi;
  // Reddedilen kayıttan sonraki bir gün kayıt yazmadan bittiyse (süre yetmedi, Resend yok, hata) o gün sayılır
  const rowDay = state === "retry" ? (i.rowDay ?? i.week.day) : null;
  const step = i.lastStep && reasons.has(i.lastStep.code) && (state === "free" || (rowDay && i.lastStep.day > rowDay)) ? i.lastStep : null;
  const failedDay = step?.day ?? rowDay;
  const morning = (day: string) => (day === i.week.day ? m.buSabah : m.gunSabahi(gunAdi(day)));
  // Sıradaki deneme, son denenen günden sonra: o günün sabah işi özeti kapalı bulduysa da gün geçmiştir
  const after = (day: string) => (i.lastRunDay && i.lastRunDay > day ? i.lastRunDay : day);
  if (failedDay) {
    const reason = step && reasons.get(step.code) ? ` (${reasons.get(step.code)})` : "";
    const next = nextWeeklyTry(i.week, after(failedDay), i.hourTR);
    if (!next) return m.haftaGonderilemedi(reason);
    return m.gunGonderilemedi(dil === "en" ? gunAdi(failedDay) : capital(gunAdi(failedDay)), reason, morning(next));
  }
  // Hafta içinde açılan özet (pazartesi kapalıydı) bu haftanın sıradaki sabahında gider; bu haftanın sabah işi yoksa
  // bugün henüz denenmemiş sayılır
  const next = nextWeeklyTry(i.week, after(i.lastStep?.day ?? addDays(i.week.day, -1)), i.hourTR);
  if (i.lastSentAt) return m.sonGonderim(dateTimeTR(i.lastSentAt), next ? morning(next) : null);
  return m.ilkOzet(next ? morning(next) : null);
}

/**
 * "Son gönderimler"de haftalık özetin gidemeyen kaydı: başlık ve neden, iç işaretler olmadan ("Yeniden denenecek:" son
 * günden sonra da kalır; sıradaki denemeyi durum satırı söyler). Haftalık olmayan ya da giden kayıt için null.
 */
export function weeklyLogText(l: { key: string; ok: boolean; error: string | null }, dil: Dil = "tr"): { title: string; error: string | null } | null {
  const m = haftalikDurumMetin(dil);
  if (l.ok) return null;
  if (l.key.startsWith(WEEKLY_SAMPLE_PREFIX)) return { title: m.ornekGonderilemedi, error: l.error };
  if (!l.key.startsWith(WEEKLY_LOG_PREFIX)) return null;
  if (l.error === CLAIM_SENDING) return { title: m.kayitYarida, error: null };
  const strip = (marker: string) => (l.error?.startsWith(marker) ? l.error.slice(marker.length).trim() || null : null);
  if (l.error?.startsWith(CLAIM_UNCERTAIN)) return { title: m.kayitBelirsiz, error: strip(CLAIM_UNCERTAIN) };
  return { title: m.kayitGonderilemedi, error: l.error?.startsWith(CLAIM_RETRY) ? strip(CLAIM_RETRY) : l.error };
}

/** "Yöneticilere gider: Okan, Ayşe." / "Etkin yönetici yok." */
export function recipientsText(names: readonly string[], dil: Dil = "tr"): string {
  const m = haftalikDurumMetin(dil);
  return names.length ? m.yoneticilere(names.join(", ")) : m.yoneticiYok;
}
