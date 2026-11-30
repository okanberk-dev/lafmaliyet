/*
 * Sitenin (laffogato.net) Paraşüt erişimi panelden alır: aracı ucunun saf kuralları (docs/PARASUT.md › Site
 * (laffogato.net) erişimi panelden alır). Veritabanına ve ağa dokunmaz; uç src/app/api/panel/parasut/anahtar/route.ts,
 * çekirdek src/server/parasut/araci.ts.
 *
 * Paraşüt kullanıcı adı ve parolayla belirteç almayı kapatıyor (docs/parasut-api-spec.md). Panel Paraşüt'e DevHub
 * istemcisiyle (OAuth 2.0 Authorization Code + PKCE) bağlı ve DevHub uygulamasının dönüş adresi panele sabit: site kendi
 * OAuth'unu yapamaz. Site e-Arşiv ve e-Fatura için erişim belirtecini bu uçtan ister; refresh_token panelde kalır,
 * yenilemeyi yalnız panel yapar.
 */

/** Ucun yolu (imza yolu da kapsar: başka bir bağlantının imzalı isteği burada geçmez) */
export const ARACI_PATH = "/api/panel/parasut/anahtar";

/** Kayıtlı erişim belirtecinin bitişine en az bu kadar varsa o döner; yoksa panel yeniler */
export const ARACI_MIN_VALID_MS = 5 * 60_000;

/** Dakikada en çok 30 istek (sunucu örneği başına; src/server/auth/rate-limit.ts). İmzadan sonra sayılır */
export const ARACI_RATE = { limit: 30, windowMs: 60_000 } as const;
export const ARACI_RETRY_AFTER_S = ARACI_RATE.windowMs / 1000;

/** Hız sınırının anahtarı: bağlantı tek (site); imzalı istek başka bir kaynaktan gelemez */
export const ARACI_RATE_KEY = "site";

export type AraciError =
  | "unauthorized"
  | "too_large"
  | "not_configured"
  | "rate_limited"
  | "invalid"
  | "company_mismatch"
  | "not_connected"
  | "refresh_failed"
  | "server_error";

/** Firma numarası: Paraşüt'ün sayısal kimliği (adres çubuğundaki sayı) */
const COMPANY_ID = /^\d{1,20}$/;

/**
 * Gövde `{"companyId":"123456"}` (sayı da kabul edilir). Başka alan yok sayılır; bozuk JSON, eksik ya da sayısal olmayan
 * firma numarası geçersizdir.
 */
export function parseAraciBody(body: string): { ok: true; companyId: string } | { ok: false } {
  let j: unknown;
  try {
    j = JSON.parse(body);
  } catch {
    return { ok: false };
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { ok: false };
  const raw = (j as { companyId?: unknown }).companyId;
  const id = typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0 ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  return COMPANY_ID.test(id) ? { ok: true, companyId: id } : { ok: false };
}

/**
 * İstenen firmanın panel hesabı: açık şubelerin kullandığı hesaplardan ("Diğer şubeyle aynı" bağları çözülmüş;
 * src/lib/parasut/accounts.ts) firma numarası aynı olan. İki hesap aynı firmayı alamaz (companyClash); yoksa null.
 */
export function pickParasutAccount(accounts: readonly { id: string; companyId: string | null }[], companyId: string): string | null {
  return accounts.find((a) => a.companyId !== null && a.companyId.trim() === companyId)?.id ?? null;
}

/** Belirtecin kalan süresi, tam dakika (geçmişse 0) */
export function remainingMinutes(expiresAt: number, now: number): number {
  return Math.max(0, Math.floor((expiresAt - now) / 60_000));
}

/**
 * Günlüğün tek satırı. Belirteç, gövde ve firma numarası yazılmaz: yalnız durum, firmanın eşleşip eşleşmediği (imza
 * tutmadıysa ya da gövde okunamadıysa "-") ve belirtecin kalan dakikası (başarıda). Hata kodu `neden=` ile eklenir.
 */
export function araciLogLine(input: { status: number; error?: AraciError; matched: boolean | null; remainingMin: number | null }): string {
  const firma = input.matched === null ? "-" : input.matched ? "eşleşti" : "eşleşmedi";
  const kalan = input.remainingMin === null ? "-" : String(input.remainingMin);
  return `[parasut araci] durum=${input.status} firma=${firma} kalan=${kalan}${input.error ? ` neden=${input.error}` : ""}`;
}
