/*
 * Şubenin açılış saatleri (site ↔ panel sözleşmesi; sitenin `docs/PANEL-HOURS.md`'si, panelde docs/SUBE.md › Açılış
 * saatleri). Saatin tek kaynağı sitedir: panel kopya tutmaz, şube sayfası her açılışta okur ve yazınca siteye gönderir.
 * Saf; tarayıcı (kart) ve sunucu (eylem, okuyucu) aynı kuralı kullanır. Testi tests/site-saatler.test.ts.
 */

import type { Dil } from "./dil";
import { siteSaatHata, siteSaatMetin } from "./site-saat-metin";

export const HOUR_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type HourDay = (typeof HOUR_DAYS)[number];

export interface DayHours {
  open: string;
  close: string;
  closed: boolean;
}
export type WeeklyHours = Record<HourDay, DayHours>;

/** Sitenin okuduğu kaynak: `settings` sitenin Ayarlar'ı, `panel` panelden yazılan, `site` kodun varsayılanı, `none` bilinmiyor */
export type HoursSource = "settings" | "panel" | "site" | "none";

export interface BranchHours {
  branch: string;
  weeklyHours: WeeklyHours | null;
  source: HoursSource;
  /** Sitenin ve uygulamanın bastığı satır ("Her gün 09:00 - 02:00") */
  label: string;
  updatedAt: string;
}

/** "HH:MM", 00:00–23:59, iki haneli saat (sitenin kuralı) */
export const HOUR_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const SOURCES = new Set<HoursSource>(["settings", "panel", "site", "none"]);

function dayOf(v: unknown): DayHours | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  if (typeof d.open !== "string" || typeof d.close !== "string" || typeof d.closed !== "boolean") return null;
  return { open: d.open, close: d.close, closed: d.closed };
}

/** Sitenin haftası; yedi günden biri eksik ya da bozuksa null */
export function weeklyOf(v: unknown): WeeklyHours | null {
  if (!v || typeof v !== "object") return null;
  const out = {} as WeeklyHours;
  for (const day of HOUR_DAYS) {
    const d = dayOf((v as Record<string, unknown>)[day]);
    if (!d) return null;
    out[day] = d;
  }
  return out;
}

/** GET yanıtının bir öğesi; bozuksa null */
export function branchHoursOf(v: unknown): BranchHours | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.branch !== "string" || !SOURCES.has(o.source as HoursSource)) return null;
  const weeklyHours = o.weeklyHours === null ? null : weeklyOf(o.weeklyHours);
  if (o.weeklyHours !== null && !weeklyHours) return null;
  return { branch: o.branch, weeklyHours, source: o.source as HoursSource, label: typeof o.label === "string" ? o.label : "", updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : "" };
}

/** GET yanıtı: yalnız `version: 1`; başka sürümde ya da bozuk yanıtta null (panel kullanmaz) */
export function hoursResponseOf(json: unknown): BranchHours[] | null {
  if (!json || typeof json !== "object") return null;
  const o = json as { version?: unknown; branches?: unknown };
  if (o.version !== 1 || !Array.isArray(o.branches)) return null;
  return o.branches.map(branchHoursOf).filter((b): b is BranchHours => b !== null);
}

/** Formun denetimi (site de aynı kuralla denetler): ilk hatalı alan ve iletisi, ya da null */
export function weeklyHoursError(w: WeeklyHours, dil: Dil = "tr"): { day: HourDay; field: "open" | "close"; message: string } | null {
  for (const day of HOUR_DAYS) {
    const d = w[day];
    if (d.closed) continue;
    if (!HOUR_TIME.test(d.open)) return { day, field: "open", message: siteSaatHata(dil).gun[day].acilisBicimi };
    if (!HOUR_TIME.test(d.close)) return { day, field: "close", message: siteSaatHata(dil).gun[day].kapanisBicimi };
  }
  return null;
}

/** Sitenin 400 yanıtındaki alan ("weeklyHours.mon.open") → günün ve alanın iletisi (Türkçesi; İngilizcesi kayıt defterinde) */
export function siteFieldMessage(field: unknown): string | null {
  if (typeof field !== "string") return null;
  const m = /^weeklyHours\.(mon|tue|wed|thu|fri|sat|sun)\.(open|close|closed)$/.exec(field);
  if (m) return siteSaatHata.tr.gun[m[1] as HourDay][m[2] as "open" | "close" | "closed"];
  if (field === "branch") return siteSaatHata.tr.subeYok;
  if (field === "weeklyHours") return siteSaatHata.tr.varsayilanYok;
  return null;
}

/** Kartın kaynak cümlesi */
export function hoursSourceText(h: Pick<BranchHours, "source" | "label">, dil: Dil = "tr"): string {
  const m = siteSaatMetin(dil).kaynak;
  switch (h.source) {
    case "panel":
      return m.panel;
    case "settings":
      // Sitenin Ayarlar › Saatler sekmesi salt okunur oldu (site #340): saatin tek yazanı bu kart
      return m.ayarlar;
    case "site":
      return m.site(h.label);
    case "none":
      return m.yok;
  }
}

/** "Sitenin varsayılanına dön" (weeklyHours: null) yalnız panelden girilmiş saatte; Tuzla'nın haftası ("settings") için site 400 döner */
export const canResetToSiteDefault = (h: Pick<BranchHours, "source"> | null | undefined) => h?.source === "panel";

/** İki hafta aynı mı (kaydet düğmesi) */
export const sameWeek = (a: WeeklyHours, b: WeeklyHours) => HOUR_DAYS.every((d) => a[d].closed === b[d].closed && (a[d].closed || (a[d].open === b[d].open && a[d].close === b[d].close)));

/** Saati bilinmeyen şubenin formu: her gün 10:00–23:00 */
export const BLANK_WEEK: WeeklyHours = Object.fromEntries(HOUR_DAYS.map((d) => [d, { open: "10:00", close: "23:00", closed: false }])) as WeeklyHours;

/** Günlerin kısa adı, HOUR_DAYS sırasıyla; hepsi farklı (adın ilk üç harfi değil: Pazar ve Pazartesi aynı olurdu) */
const GUN_KISA: Readonly<Record<HourDay, string>> = { mon: "Pzt", tue: "Sal", wed: "Çar", thu: "Per", fri: "Cum", sat: "Cmt", sun: "Paz" }; // dil-sabit: işlem geçmişi

/** Haftanın işlem geçmişindeki özeti (Türkçe): "Pzt 10:00-23:00, …, Paz kapalı"; null: sitenin varsayılanı */
export const weeklyHoursLog = (w: WeeklyHours | null) =>
  w ? HOUR_DAYS.map((d) => `${GUN_KISA[d]} ${w[d].closed ? "kapalı" : `${w[d].open}-${w[d].close}`}`).join(", ") : "sitenin varsayılanı"; // dil-sabit: işlem geçmişi
