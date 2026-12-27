import { verifySignature } from "@/lib/karaoke/signature";

import { posEnv } from "./env";
import { ASILPOS_SECRET_MIN } from "./secret-rules";

export { ASILPOS_SECRET_MIN };

/**
 * AsilPOS'un imzalı isteklerinin denetimi (saf; uçlar ve testler paylaşır). İmza laffogato.net bağlantısınınkiyle aynı
 * kural ve aynı kod (src/lib/karaoke/signature.ts: zaman, yöntem, yol, sıralı sorgu, gövdenin SHA-256'sı; ±5 dakika,
 * sabit süreli karşılaştırma); anahtarı ayrı: ASILPOS_SYNC_SECRET, eski adı da okunur (AsilPOS'ta LAFMALIYET_SYNC_SECRET). Böylece kafedeki
 * makinede sitenin anahtarı durmaz, iki anahtar ayrı döndürülür. Ayrıntı: docs/ASILPOS.md.
 */

type Env = Record<string, string | undefined>;

/**
 * Anahtarın sorunu: yok, kısa, sitenin anahtarıyla aynı ya da başka bir şubenin AsilPOS anahtarıyla aynı (çok şube: aynı
 * anahtar bir şubenin günlerini öbürüne yazdırırdı; ikisi de kullanılmaz, src/server/asilpos/branch.ts)
 */
export type SecretProblem = "missing" | "short" | "same_as_site" | "same_as_other_branch";

/**
 * Anahtarın neden kullanılmadığı (Ayarlar'daki AsilPOS kartı söyler): yok, 32 karakterden kısa ya da sitenin anahtarıyla
 * (KARAOKE_SYNC_SECRET) aynı. Aynıysa bağlantı kapalı kalır: kafedeki makinede sitenin anahtarı durmamalı, ikisi ayrı
 * döndürülür (laffogato'nun signed-callers.ts'i aynı engeli koyar). Sorun yoksa null. `secret`: kullanılan anahtarın
 * değeri (panelde saklanan ya da ortamdaki, src/server/asilpos/branch.ts)
 */
export function secretProblem(secret: string | null | undefined, env: Env = process.env): SecretProblem | null {
  const v = secret?.trim();
  if (!v) return "missing";
  if (v.length < ASILPOS_SECRET_MIN) return "short";
  if (v === env.KARAOKE_SYNC_SECRET?.trim()) return "same_as_site";
  return null;
}

/** Anahtar kullanılabiliyorsa kırpılmış değeri; yoksa, 32 karakterden kısaysa ya da sitenin anahtarıyla aynıysa null */
export function secretFrom(secret: string | null | undefined, env: Env = process.env): string | null {
  return secretProblem(secret, env) === null ? secret!.trim() : null;
}

/** Ortamdaki anahtar: ASILPOS_SYNC_SECRET, boşsa eski adı (src/lib/asilpos/env.ts) */
export const envSyncSecret = (env: Env = process.env): string | undefined => posEnv("SYNC_SECRET", env);

/** Ortamdaki anahtarın sorunu (panelde saklanan anahtar yokken) */
export function asilposSecretProblem(env: Env): SecretProblem | null {
  return secretProblem(envSyncSecret(env), env);
}

/** Ortamdaki AsilPOS anahtarı; yoksa, 32 karakterden kısaysa ya da sitenin anahtarıyla aynıysa null (uçlar 503) */
export function asilposSecretFrom(env: Env): string | null {
  return secretFrom(envSyncSecret(env), env);
}

/**
 * Kasanın bildirdiği şube (isteğe bağlı `?sube=`; çok şube, AsilPOS PR #188) anahtarın şubesi değilse 409'un gövdesi
 * (`{ error: "wrong_branch", sube, expected }`: gün sonunun ve personel ucunun gövdesiyle aynı; kurulu kasa bunu okur).
 * Şube gönderilmediyse (eski kasa) ya da aynıysa null
 */
export function wrongBranchBody(url: URL, expected: string): { error: "wrong_branch"; sube: string; expected: string } | null {
  const sube = url.searchParams.get("sube");
  return sube && sube !== expected ? { error: "wrong_branch", sube, expected } : null;
}

/** Panelin bildiği en yüksek yanıt seviyesi (`kasaCevapSeviyesi`) */
const KASA_CEVAP_SEVIYESI = 2;

/**
 * Kasanın anladığı yanıt seviyesi: maliyet listesi ve malzeme listesi isteklerinin sorgusundaki `v` (docs/ASILPOS.md ›
 * Ürün maliyetleri, Kasadan mal girişi). Eksik ya da okunmayan `v` 1'dir (eski kasa: yanıt bayt bayt eskisi), panelin
 * bildiğinden yükseği 2 sayılır. `v` yüzünden istek hiç reddedilmez: kasanın söylediği bir sınır değil, neyi okuyabildiğidir.
 * İki uçta ayrı ayrı söylenir ve panelde saklanmaz: önceki sürümüne dönen kasa bir sonraki isteğinde eski yanıtı alır.
 * (Stok belgesi ucunun `v`'si başkadır, bilinmeyen seviyeyi reddeder: src/lib/perakende/stok-kasa.ts sorguSeviyesi)
 */
export function kasaCevapSeviyesi(url: URL): number {
  const raw = url.searchParams.get("v");
  if (raw === null || !/^\d{1,3}$/.test(raw)) return 1;
  return Math.min(Math.max(Number(raw), 1), KASA_CEVAP_SEVIYESI);
}

export type AsilposCheck = { ok: true } | { ok: false; status: 401 | 413 | 503; error: "unauthorized" | "too_large" | "not_configured" };

/**
 * Anahtar yoksa 503, gövde sınırı aşarsa 413, imza yok / yanlış / 5 dakikadan eski ya da ileriyse 401 (ayrıntı
 * verilmez). İmza yolu da kapsar: bir ucun imzası öteki uçta geçmez.
 */
export function checkAsilposRequest(input: {
  secret: string | null;
  method: "GET" | "POST";
  url: URL;
  body: string;
  timestamp: string | null;
  signature: string | null;
  maxBytes: number;
  now?: number;
}): AsilposCheck {
  if (!input.secret) return { ok: false, status: 503, error: "not_configured" };
  if (Buffer.byteLength(input.body, "utf8") > input.maxBytes) return { ok: false, status: 413, error: "too_large" };
  const ok = verifySignature(input.secret, {
    method: input.method,
    url: input.url,
    body: input.body,
    timestamp: input.timestamp,
    signature: input.signature,
    now: input.now,
  });
  return ok ? { ok: true } : { ok: false, status: 401, error: "unauthorized" };
}
