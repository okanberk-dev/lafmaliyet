import "server-only";

import { missingSettings } from "@/lib/parasut/settings";
import {
  ARACI_MIN_VALID_MS,
  ARACI_RATE,
  ARACI_RATE_KEY,
  ARACI_RETRY_AFTER_S,
  araciLogLine,
  parseAraciBody,
  pickParasutAccount,
  remainingMinutes,
  type AraciError,
} from "@/lib/parasut/araci";
import { checkSitePing } from "@/lib/site-ping";
import { createLimiter } from "@/server/auth/rate-limit";
import { TASINIYOR_BEKLEME_SN, tasiniyorMu } from "@/server/db/tasiniyor";

import { loadParasutAccounts } from "./accounts";
import { brokerAccessToken, ParasutNotConnectedError } from "./client";
import { configFrom, loadParasutSettings } from "./config";

/*
 * Sitenin Paraşüt aracı ucunun çekirdeği (docs/PARASUT.md › Site (laffogato.net) erişimi panelden alır; saf kurallar
 * src/lib/parasut/araci.ts, uç src/app/api/panel/parasut/anahtar/route.ts). İmza panel ↔ site bağlantısının imzasıdır
 * (KARAOKE_SYNC_SECRET, src/lib/karaoke/signature.ts) ve pinglerle aynı denetimden geçer (checkSitePing: anahtar yoksa
 * 503, gövde 4 KB'tan büyükse 413, imza yok / yanlış / 5 dakikadan eski ya da ileriyse 401).
 *
 * Güvenlik: erişim belirteci yalnız 200 yanıtının gövdesinde gider. Günlüğe (tek satır, araciLogLine), hata gövdesine ve
 * işlem geçmişine yazılmaz; refresh_token hiçbir zaman dışarı verilmez. Yanıt önbelleğe alınmaz.
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Dakikada 30 istek (sunucu örneği başına sayılır) */
export const araciLimiter = createLimiter(ARACI_RATE);

export type AraciAccess = { kind: "ok"; access: string; expiresAt: number } | { kind: "not_connected" } | { kind: "refresh_failed"; tasiniyor?: true };

export interface AraciResult {
  status: number;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

export interface AraciDeps {
  limiter?: { hit(key: string, now?: number): boolean };
  /** Panelin Paraşüt hesapları ve firma numaraları */
  accounts?: () => Promise<{ id: string; companyId: string | null }[]>;
  /** Hesabın erişim belirteci (gerekirse yenilenmiş) */
  access?: (account: string) => Promise<AraciAccess>;
  log?: (line: string) => void;
}

/** Açık şubelerin kullandığı Paraşüt hesapları ve her birinin firma numarası (panelde ya da varsayılanda ortamda) */
export async function parasutCompanyAccounts(): Promise<{ id: string; companyId: string | null }[]> {
  const accounts = await loadParasutAccounts();
  return Promise.all(accounts.map(async (a) => ({ id: a.id, companyId: (await loadParasutSettings(a.id)).resolved.companyId.value })));
}

/**
 * Hesabın erişim belirteci: ayarları eksikse ya da kayıtlı oturum yoksa (veya Paraşüt reddettiyse) `not_connected`,
 * yenileme geçici bir hatayla düşerse `refresh_failed`. Hatanın iletisi dışarı taşınmaz.
 */
export async function parasutAccessFor(account: string): Promise<AraciAccess> {
  try {
    const { resolved } = await loadParasutSettings(account);
    if (missingSettings(resolved).length) return { kind: "not_connected" };
    const grant = await brokerAccessToken(configFrom(resolved, account), ARACI_MIN_VALID_MS);
    return { kind: "ok", access: grant.access, expiresAt: grant.expiresAt };
  } catch (e) {
    if (e instanceof ParasutNotConnectedError) return { kind: "not_connected" };
    return { kind: "refresh_failed", ...(tasiniyorMu(e) ? { tasiniyor: true } : {}) };
  }
}

/**
 * Sıra: anahtar yok 503 `not_configured`, gövde büyük 413, imza 401 `unauthorized`, dakikada 30'dan çok istek 429
 * `rate_limited` + `Retry-After` (imzadan sonra sayılır: imzasız istek hakkı tüketemez), bozuk gövde 400 `invalid`, firma
 * panelin hesaplarından biri değilse 409 `company_mismatch`, hesap bağlı değilse 503 `not_connected`, yenileme düşerse
 * 503 `refresh_failed`; başarıda 200 `{ accessToken, expiresAt, companyId }` (`expiresAt` ISO 8601).
 */
export async function serveParasutAraci(
  input: { secret: string | null; url: URL; body: string; timestamp: string | null; signature: string | null; now?: number },
  deps: AraciDeps = {},
): Promise<AraciResult> {
  const now = input.now ?? Date.now();
  const log = deps.log ?? ((line: string) => console.info(line));
  const fail = (status: number, error: AraciError, matched: boolean | null, headers: Record<string, string> = {}): AraciResult => {
    log(araciLogLine({ status, error, matched, remainingMin: null }));
    return { status, body: { error }, headers: { ...NO_STORE, ...headers } };
  };

  const check = checkSitePing({ secret: input.secret, url: input.url, body: input.body, timestamp: input.timestamp, signature: input.signature, now });
  if (!check.ok) return fail(check.status, check.error, null);
  if (!(deps.limiter ?? araciLimiter).hit(ARACI_RATE_KEY, now)) return fail(429, "rate_limited", null, { "Retry-After": String(ARACI_RETRY_AFTER_S) });
  const parsed = parseAraciBody(input.body);
  if (!parsed.ok) return fail(400, "invalid", null);

  const account = pickParasutAccount(await (deps.accounts ?? parasutCompanyAccounts)(), parsed.companyId);
  if (account === null) return fail(409, "company_mismatch", false);
  const access = await (deps.access ?? parasutAccessFor)(account);
  // Panel taşınıyor (veritabanı salt okunur): site birkaç dakika sonra yeniden sorar
  if (access.kind !== "ok") return fail(503, access.kind, true, access.kind === "refresh_failed" && access.tasiniyor ? { "Retry-After": String(TASINIYOR_BEKLEME_SN) } : {});

  log(araciLogLine({ status: 200, matched: true, remainingMin: remainingMinutes(access.expiresAt, now) }));
  return {
    status: 200,
    headers: { ...NO_STORE },
    body: { accessToken: access.access, expiresAt: new Date(access.expiresAt).toISOString(), companyId: parsed.companyId },
  };
}
