import { dayLocativeTR } from "@/lib/reminders";

/**
 * Geride kalan kasa sürümü (TUT-1 PR-6, panel payı; docs/ASILPOS.md › Kasanın sürümü). Kasa 10 dakikalık bağlantı
 * sorusunda kendi sürümünü ve derlemesini söyler (`ksurum=0.12.0&kbuild=1796251939`; kasa 0.13.0, kasa deposunun PR 263; yalnız
 * ekleme). Karar derlemeye bakar (sürüm adı yalnız görünür): kasanın derlemesi güncelleme kanalının son derlemesinden
 * (AsilPOS Uzaktan'ın herkese açık `/guncelleme/surum.json`'u, `build`) eskiyse ve kanalın derlemesi iki günden eskiyse
 * (Uzaktan'ın eşiğiyle aynı) zilde uyarı olur: "Marina kasası eski sürümde (0.7.0)". Derlemeyi göndermeyen (eski) kasa için
 * "geride" denmez. Tuzla ve Marina aynı kural.
 * Saf modül; sunucu src/server/asilpos/kasa-surum.ts, testi tests/kasa-surum.test.ts.
 */

/** Kasanın bildirdiği sürüm: "0.12.0" (en çok 3.3.4 hane); bozuk değer yok sayılır */
export const KSURUM_RE = /^\d{1,3}\.\d{1,3}\.\d{1,4}$/;

export function ksurumCoz(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return KSURUM_RE.test(t) ? t : null;
}

/** "0.7.0" < "0.12.0": sayısal karşılaştırma (-1, 0, 1) */
export function surumKarsilastir(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Kasanın derlemesi (commit zamanı, saniye); bozuksa null */
export function kbuildCoz(v: string | null | undefined): number | null {
  const t = (v ?? "").trim();
  return /^\d{9,11}$/.test(t) ? Number(t) : null;
}

/** Kanalın son derlemesi: sürüm, derleme ve tarihi; okunamazsa null */
export interface KanalSurumu {
  version: string;
  build: number;
  /** Kanala çıkış anı (ISO) */
  date: string;
}

export function kanalCoz(json: unknown): KanalSurumu | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  const version = typeof o.version === "string" ? ksurumCoz(o.version) : null;
  const date = typeof o.date === "string" && Number.isFinite(Date.parse(o.date)) ? o.date : null;
  const build = typeof o.build === "number" && Number.isInteger(o.build) && o.build > 0 ? o.build : null;
  return version && date && build ? { version, build, date } : null;
}

/** Kanala çıkan derleme bu kadar eskiyse geride kalan kasa uyarılır (Uzaktan'ın eşiğiyle aynı: iki gün) */
export const GERIDE_ESIK_MS = 48 * 3_600_000;

export interface KasaSurumRaporu {
  branchId: string;
  name: string;
  /** Şubenin para birimi (zil satırının götürdüğü kart: asilposSettingsHref) */
  currency?: string | null;
  surum: string;
  /** Kasanın derlemesi; eski kasa göndermez (null: "geride" denmez) */
  build: number | null;
  /** Kasanın bu sürümü son bildirdiği an */
  at: string;
}

export interface GerideKalanKasa extends KasaSurumRaporu {
  guncel: string;
}

/** Kanalın derlemesinden geride kalan kasalar (kanal yoksa, iki günden yeniyse ya da kasa derlemesini söylemiyorsa hiçbiri) */
export function gerideKalanlar(raporlar: readonly KasaSurumRaporu[], kanal: KanalSurumu | null, now: Date): GerideKalanKasa[] {
  if (!kanal || now.getTime() - Date.parse(kanal.date) < GERIDE_ESIK_MS) return [];
  return raporlar.filter((r) => r.build !== null && r.build < kanal.build).map((r) => ({ ...r, guncel: kanal.version }));
}

/** Zil satırı: başlık ve gövde (sade Türkçe) */
export function gerideKalanMetni(k: GerideKalanKasa, kanal: KanalSurumu): { title: string; body: string } {
  const since = new Date(Date.parse(kanal.date) + 3 * 3_600_000).toISOString().slice(0, 10);
  return {
    title: `${k.name} kasası eski sürümde (${k.surum})`,
    body: `Güncel sürüm ${k.guncel} (${dayLocativeTR(since)} çıktı). Kasa güncellemeyi gün kapalıyken kendisi kurar; kurmuyorsa AsilPOS Uzaktan › Merkez'de bu kasanın güncelleme modu "otomatik" olmalı ya da "Şimdi güncelle".`,
  };
}
