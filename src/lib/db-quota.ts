import { bugunOrtakMetin } from "./bugun-ortak-metin";
import type { Dil } from "./dil";
import { ortakBicim } from "./dil/ortak-bicim";

/*
 * Veritabanı kotası uyarısının saf kuralları (tests/db-kota.test.ts; docs/YEDEK.md › Veritabanı kotası).
 *
 * Veritabanının yeri sınırlıdır: Neon'un ücretsiz planı 0,5 GB tutar; dolunca yazma durur (laffogato.net'in veritabanı 24 Kasım
 * 2026'da böyle doldu). Kendi sunucumuzda sınır disktir, ölçü 10 GB. Sabah işi her gün boyuta bakar (pg_database_size); %70 ve %90 eşiği ilk geçildiğinde
 * yöneticilere zil uyarısı ve e-posta gider. Eşik başına bir kez: kullanım eşiğin altına inip yeniden geçerse yine.
 * Kota `DB_QUOTA_MB` ortam değişkeninden; yoksa veritabanının yerine göre (src/server/db-quota/state.ts › kotaMb).
 */

export const DB_QUOTA_DEFAULT_MB = 512;
/** Kendi sunucumuzdaki veritabanının varsayılan ölçüsü (docs/planlar/coolify-tasima.md) */
export const DB_QUOTA_YENI_MB = 10_240;
export const QUOTA_THRESHOLDS = [70, 90] as const;
export type QuotaLevel = 0 | 70 | 90;
/** Eşiğin bu kadar puan altına inmeden seviye düşmez: %70 çevresinde gidip gelen boyut her gün e-posta atmasın */
export const QUOTA_REARM_POINTS = 2;
export const DB_QUOTA_STATE_KEY = "db.quota";
export const DB_QUOTA_HREF = "/panel/ayarlar#veritabani";

const MB = 1024 * 1024;

/** `DB_QUOTA_MB`: pozitif sayı değilse varsayılan */
export function quotaMb(env: string | undefined, varsayilan: number = DB_QUOTA_DEFAULT_MB): number {
  const n = Number(env?.trim() || NaN);
  return Number.isFinite(n) && n > 0 ? n : varsayilan;
}

/** Kullanım yüzdesi (ondalıklı; 100'ü aşabilir) */
export function quotaPct(bytes: number, mb: number): number {
  return mb > 0 ? (Math.max(0, bytes) / (mb * MB)) * 100 : 0;
}

/** O anki kullanımın vardığı eşik (Ayarlar › Veritabanı'ndaki uyarı); bildirilmiş seviye quotaTransition'da */
export const quotaReached = (pct: number): QuotaLevel => (pct >= 90 ? 90 : pct >= 70 ? 70 : 0);

/**
 * Yeni seviye ve bildirilecek eşik. Yukarı geçişte yalnız varılan en yüksek eşik bildirilir (%65'ten %93'e sıçrayan
 * tek "%90" uyarısı alır). Aşağı inişte seviye, eşiğin QUOTA_REARM_POINTS altına inilince düşer; sonra yeniden
 * geçilirse yeniden bildirilir.
 */
export function quotaTransition(prev: QuotaLevel, pct: number): { level: QuotaLevel; notify: 70 | 90 | null } {
  const reached = quotaReached(pct);
  if (reached > prev) return { level: reached, notify: reached as 70 | 90 };
  // Tutulan seviye: eşiğin biraz altına inmek seviyeyi düşürmez
  const held: QuotaLevel = prev === 90 && pct >= 90 - QUOTA_REARM_POINTS ? 90 : prev >= 70 && pct >= 70 - QUOTA_REARM_POINTS ? 70 : 0;
  return { level: held > reached ? held : reached, notify: null };
}

/** integration_state › db.quota: son ölçüm ve bildirilmiş seviye */
export interface DbQuotaState {
  level: QuotaLevel;
  /** Seviyeye varılan an (zildeki uyarının kimliği; okundu işareti yeni bir geçişe kadar kalır) */
  since: string | null;
  /** O geçişin e-postası gitti mi (gidemediyse ertesi sabah yeniden denenir) */
  mailed: boolean;
  bytes: number;
  quotaMb: number;
  checkedAt: string | null;
}

export const EMPTY_DB_QUOTA_STATE: DbQuotaState = { level: 0, since: null, mailed: true, bytes: 0, quotaMb: DB_QUOTA_DEFAULT_MB, checkedAt: null };

export function asDbQuotaState(v: unknown): DbQuotaState {
  if (!v || typeof v !== "object") return EMPTY_DB_QUOTA_STATE;
  const o = v as Record<string, unknown>;
  const iso = (x: unknown) => (typeof x === "string" && Number.isFinite(Date.parse(x)) ? x : null);
  const n = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : d);
  return {
    level: o.level === 70 || o.level === 90 ? o.level : 0,
    since: iso(o.since),
    mailed: o.mailed !== false,
    bytes: n(o.bytes, 0),
    quotaMb: n(o.quotaMb, DB_QUOTA_DEFAULT_MB) || DB_QUOTA_DEFAULT_MB,
    checkedAt: iso(o.checkedAt),
  };
}


/** "361 MB / 512 MB" (1 GB ve üstü kota "1 GB", "1,5 GB") */
export function quotaUsageText(bytes: number, mb: number, dil: Dil = "tr"): string {
  const { num } = ortakBicim(dil);
  const used = bytes / MB;
  const quota = mb >= 1024 ? `${num(mb / 1024, mb % 1024 ? 1 : 0)} GB` : `${num(mb)} MB`;
  return `${num(used, used < 10 ? 1 : 0)} MB / ${quota}`;
}

/** Yüzde ("%70" / "70%"), aşağı yuvarlanır (yazıyorsa eşik gerçekten geçilmiştir) */
export const quotaPctText = (pct: number, dil: Dil = "tr") => (dil === "en" ? `${Math.floor(pct)}%` : `%${Math.floor(pct)}`);

/** Çubuğun rengi: %90 ve üstü kırmızı, %70 ve üstü turuncu */
export function quotaTone(pct: number): "ok" | "warn" | "bad" {
  return pct >= 90 ? "bad" : pct >= 70 ? "warn" : "ok";
}

/** Ne yapılacağı (zil, e-posta ve Ayarlar › Veritabanı'ndaki uyarı) */
export const QUOTA_ADVICE = bugunOrtakMetin.tr.isler.kotaNe;

/** Bildirimin başlığı ve gövdesi (zil ve e-posta aynı sözü kullanır) */
export function quotaMessage(level: 70 | 90, bytes: number, mb: number, dil: Dil = "tr"): { title: string; body: string } {
  const m = bugunOrtakMetin(dil).isler;
  const usage = `${quotaUsageText(bytes, mb, dil)} (${quotaPctText(quotaPct(bytes, mb), dil)})`;
  return { title: m.kota(level), body: `${usage}. ${level === 90 ? m.kota90 : m.kota70} ${m.kotaNe}` };
}

/** Zildeki uyarı (src/lib/job-health.ts › systemAlerts ekler); seviye 0'sa null. %90 Genel bakış şeridinde de görünür */
export function quotaAlert(state: DbQuotaState, dil: Dil = "tr"): { id: string; level: "warning"; title: string; body: string; banner?: boolean; actionLabel?: string } | null {
  if (state.level === 0) return null;
  const msg = quotaMessage(state.level, state.bytes, state.quotaMb, dil);
  return {
    id: `db-kota-${state.level}-${(state.since ?? "").slice(0, 10) || "x"}`,
    level: "warning",
    ...msg,
    ...(state.level === 90 ? { banner: true, actionLabel: bugunOrtakMetin(dil).isler.veritabani } : {}),
  };
}

/** Sabah işindeki sonucu (src/server/db-quota/check.ts runQuotaCheck) */
export type QuotaCheckResult =
  | { status: "ok"; pct: number; level: QuotaLevel; notified: 70 | 90 | null; mail: "sent" | "none" | "error" }
  | { status: "error"; error: string };
