/**
 * Hata kaydının saf kuralları (docs/HATA-KAYDI.md; tests/hata-kaydi.test.ts sınar). Sunucu hataları, sunucu eylemlerinin
 * beklenmeyen hataları, tarayıcı hataları ve CSP ihlal raporları veritabanında kısa ömürlü bir tabloya (`error_log`)
 * yazılır; burada yazılacak satırın temizlenmesi (kişisel veri ve anahtar yok, metinler kısaltılır), aynı hatanın
 * özeti (gruplama), sınırlar, sunucu örneği başına yazma kapısı ve ekrandaki metinler var. Veritabanı ve `node:crypto`
 * yok: tarayıcı bileşenleri de içe aktarabilir (tests/csp.test.ts). Yazan: src/server/errors/store.ts.
 */

import type { Dil } from "./dil";
import { anBicimi, anSaati } from "./dil/an";
import { geriOku } from "./dil/geri-oku";
import { hataKaydiMetin } from "./error-log-metin";
import { ozetEpostaMetin } from "./ozet-eposta-metin";

export type ErrorSource = "server" | "action" | "client" | "csp";
export type ErrorLevel = "error" | "warning";

export const ERROR_SOURCES: readonly ErrorSource[] = ["server", "action", "client", "csp"];

/** Ekrandaki ve e-postadaki adları */
export const SOURCE_LABELS: Record<ErrorSource, string> = ozetEpostaMetin.tr.sistem.kaynak;

/** Kayda girecek hata (temizlenmemiş) */
export interface ErrorEntry {
  source: ErrorSource;
  level?: ErrorLevel;
  /** Hatanın adı (TypeError…) ya da CSP yönergesi */
  name?: string | null;
  message: string;
  /** Sayfanın ya da yolun adresi; sorgu dizgesi atılır */
  path?: string | null;
  /** Gruplamada adresin yerine geçen yol kalıbı (Next'in `routePath`: /panel/faturalar/[id]); saklanmaz */
  route?: string | null;
  /** Bağlam (sayfa / API yolu / eylem, tarayıcı, CSP kaynağı) */
  detail?: string | null;
  digest?: string | null;
  stack?: string | null;
}

/** Temizlenmiş, yazılmaya hazır hata */
export interface CleanEntry {
  source: ErrorSource;
  level: ErrorLevel;
  name: string | null;
  message: string;
  path: string | null;
  route: string | null;
  detail: string | null;
  digest: string | null;
  stack: string | null;
}

// ---------------------------------------------------------------- Sınırlar

export const LIMITS = {
  message: 500,
  name: 80,
  path: 200,
  detail: 200,
  digest: 64,
  stackLines: 12,
  stackLine: 200,
  stack: 1500,
} as const;

/** Ham girdinin temizlikten önce kısaltıldığı uzunluk (alanın sınırının katı): temizlik düzenli ifadelerle yapılır,
 * çok uzun girdide (64 KB'lık ileti) saniyelerce işlemci tutardı */
const RAW_FACTOR = 4;
/** Yığının ham hâli en çok bu kadar karakter, satırı en çok bu kadar okunur */
const RAW_STACK = 16_000;
const RAW_STACK_LINE = 500;

/** Kaynak başına günde (İstanbul) en çok bu kadar YENİ satır; aşılınca tek bir "sınır doldu" satırı sayılır */
export const DAILY_NEW_CAP: Record<ErrorSource, number> = { server: 50, action: 50, client: 30, csp: 30 };
/**
 * Sunucu örneği başına dakikada en çok yazım, KAYNAK BAŞINA ayrı kapı: oturumsuz CSP raporları ve tarayıcı hataları
 * sunucu ve işlem hatalarının payını tüketemez (bir CSP yağmurunda gerçek sunucu hatası yine yazılır, e-postası gider)
 */
export const GATE_PER_MINUTE: Record<ErrorSource, number> = { server: 30, action: 30, client: 10, csp: 10 };
/** Satır son bu kadar hata kodunu tutar (Next'in kodu iletiye ve yığına göre değişir: her yayında, her farklı sayıda) */
export const DIGEST_KEEP = 5;
/** Bu kadar gündür görülmeyen satır sabah işinde silinir */
export const RETENTION_DAYS = 30;
/** Tablo en çok bu kadar satır tutar (fazlası en eski son görülüşten silinir) */
export const MAX_ROWS = 2000;
/** Yazma en çok bu kadar beklenir (istek beklemez; işlevin açık kalma süresi) */
export const WRITE_TIMEOUT_MS = 3_000;
/** Kritik hatanın e-postası en çok bu kadar beklenir; işlev yazımdan ayrı olarak bu süre açık kalır */
export const ALERT_TIMEOUT_MS = 10_000;
/** Tarayıcının gönderdiği gövde en çok (bayt) */
export const CLIENT_BODY_MAX = 8 * 1024;
/** Ekranda listelenen satır */
export const LIST_LIMIT = 50;

/** "Sınır doldu" satırının özeti: kaynak ve gün başına bir tane */
export const overflowFingerprint = (source: ErrorSource, day: string) => `sinir:${source}:${day}`;
export const isOverflowFingerprint = (fp: string) => fp.startsWith("sinir:");

/** "Sınır doldu" satırının iletisi (kayda Türkçe yazılır; ekranda `rowMessage`): satır 30 gün durur, "bugün" yazılmaz, gün yazılır */
export function overflowMessage(source: ErrorSource, day: string): string {
  const m = hataKaydiMetin.tr;
  return m.sinir(anBicimi("tr").gunAyKisa(`${day}T12:00:00Z`), DAILY_NEW_CAP[source], m.sinirKaynagi[source]);
}

/** Satırın hata kodları (sütunda boşlukla ayrılmış, yeni önce) */
export const splitDigests = (v: string | null | undefined): string[] => (v ? v.split(" ").filter(Boolean) : []);

const TR_OFFSET_MS = 3 * 3600_000;
/** İstanbul'a göre gün (YYYY-MM-DD; UTC+3, yaz saati yok) */
export const trDay = (at: Date) => new Date(at.getTime() + TR_OFFSET_MS).toISOString().slice(0, 10);
/** İstanbul'da günün başı */
export const trDayStart = (at: Date) => new Date(Date.parse(`${trDay(at)}T00:00:00Z`) - TR_OFFSET_MS);

// ---------------------------------------------------------------- Temizleme

const cut = (v: string, n: number) => (v.length > n ? `${v.slice(0, n - 1)}…` : v);

/** Denetim karakterleri (NUL…): Postgres metinde NUL'u reddeder, satır hiç yazılamazdı. Satır sonu ve sekme kalır */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Ham metin: önce kısaltılır (temizlik uzun girdide yavaş), denetim karakterleri atılır */
const prep = (raw: string, max: number) => raw.slice(0, max).replace(CONTROL, "");

/** Adresin yolu: köken, sorgu dizgesi ve parça atılır; anahtar gibi görünen kesim `:anahtar` olur */
export function cleanPath(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let v = prep(raw, LIMITS.path * RAW_FACTOR * 2).trim();
  try {
    if (/^[a-z][\w+.-]*:\/\//i.test(v)) v = new URL(v).pathname;
  } catch {
    // olduğu gibi
  }
  v = v.replace(/[?#][\s\S]*$/, "");
  const parts = v.split("/").map((seg) => (looksSecret(seg) ? ":anahtar" : seg));
  return cut(parts.join("/") || "/", LIMITS.path);
}

/** Yol kesimi bir anahtar mı (davet / sıfırlama bağlantısı, uzun rastgele dizgi, UUID) */
function looksSecret(seg: string): boolean {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return true;
  return seg.length >= 20 && /^[A-Za-z0-9_~.%-]+$/.test(seg) && /[A-Za-z]/.test(seg) && /\d/.test(seg);
}

/** Gruplamada yol: sayısal kesimler `:n` (aynı hatanın /faturalar/12 ve /faturalar/13'te tek satır olması) */
const groupPath = (p: string | null) => (p ? p.replace(/\/\d+(?=\/|$)/g, "/:n") : "");

// dil-sabit: iletide aranan anahtar adları
const SECRET_KEYS = "password|passwd|parola|şifre|sifre|secret|token|api[_-]?key|apikey|authorization|cookie|session|signature|imza|otp";

/**
 * Metindeki kişisel veri ve anahtarlar: veritabanı hatasının parametreleri (drizzle'ın "params:" kısmı: kayda giden
 * ad, adres, tutar, e-posta), bağlantı adresindeki parola, Bearer / JWT / API anahtarı, `parola=…` gibi çiftler,
 * adreslerin sorgu dizgesi, ulaşılamayan sunucu, e-posta, IBAN, telefon / kimlik / kart gibi uzun sayılar.
 */
export function redactText(raw: string): string {
  let v = raw;
  // Drizzle: "Failed query: <sql>\nparams: a,b,c". Değer çok satırlı olabilir (not, adres): params'tan SONUNA kadar
  // atılır. describeError sorgu hatasının iletisine params'ı hiç koymaz ve sorguyu sona alır; bu yalnız yedek.
  v = v.replace(/(^|\n)[ \t]*params:[\s\S]*$/i, "$1params: [gizli]");
  v = v.replace(/\b(postgres(?:ql)?|mysql|redis|rediss|mongodb(?:\+srv)?|amqp):\/\/[^\s@/]+@/gi, "$1://[gizli]@");
  // Adresler: köken + yol (sorgu ve parça atılır); anahtar çiftlerinden önce, adres bütün kalsın
  v = v.replace(/\bhttps?:\/\/[^\s"'<>()]+/gi, (url) => {
    try {
      const u = new URL(url);
      return `${u.origin}${cleanPath(u.pathname) ?? ""}`;
    } catch {
      return url.replace(/[?#].*$/, "");
    }
  });
  // Şemasız yol + sorgu dizgesi: /panel/x?t=… → /panel/x
  v = v.replace(/(\/[\w\-./%~]*)\?[^\s"'<>)]*/g, "$1");
  v = v.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [gizli]");
  v = v.replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.?[A-Za-z0-9_-]*/g, "[anahtar]");
  v = v.replace(/\b(?:sk|pk|rk|re|whsec|vercel_blob_rw)[-_][A-Za-z0-9_-]{10,}/g, "[anahtar]");
  v = v.replace(new RegExp(`\\b(${SECRET_KEYS})(["']?\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^\\s,;&)]+)`, "gi"), "$1$2[gizli]");
  v = v.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-posta]");
  // Ulaşılamayan sunucunun adı ya da adresi ("getaddrinfo ENOTFOUND …", "write CONNECT_TIMEOUT …:443"): veritabanınınki olabilir.
  // Derleme günlüğünün süzgeciyle aynı kalıp (scripts/gunluk-suzgeci.ts)
  v = v.replace(/\b(ENOTFOUND|EAI_\w+|ECONN\w+|ETIMEDOUT|EHOST\w+|ENET\w+|CONNECT_TIMEOUT|CONNECTION_\w+)(\s+)[^\s,;)]*[.:][^\s,;)]*/g, "$1$2[sunucu]");
  v = v.replace(/\bTR\d{2}(?:\s?[0-9]{2,4}){5,7}\b/gi, "[IBAN]");
  // Geriye bakış yok: eski Safari'de (iOS < 16.4) düzenli ifade modülü hiç yükletmezdi
  // dil-sabit: kayda yazılır
  v = v.replace(/(^|[^\w.])\+?\d(?:[ -]?\d){9,}(?![\w.])/g, "$1[sayı]");
  // Harf ve rakam karışık uzun rastgele dizgi (anahtar, belirteç)
  v = v.replace(/\b(?=[A-Za-z0-9_-]{32,}\b)(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]+\b/g, "[anahtar]");
  return v;
}

/** Günlük işin kaydedilen iletisi (Ayarlar › Günlük işler): ulaşılamayan sunucunun adresi, e-posta ve anahtar ekrana çıkmaz */
export function jobMessage(message: string | null | undefined): string | null {
  return message == null ? null : redactText(message).slice(0, 500);
}

/** Tek satırlık kısa metin: temizlenir, boşluklar sadeleşir, kısaltılır */
function cleanLine(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const v = redactText(prep(raw, max * RAW_FACTOR)).replace(/\s+/g, " ").trim();
  return v ? cut(v, max) : null;
}

/** İleti: temizlenir, satır sonları korunur (en çok 500 karakter) */
function cleanMessage(raw: unknown): string {
  const v = typeof raw === "string" ? redactText(prep(raw, LIMITS.message * RAW_FACTOR)).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim() : "";
  return v ? cut(v, LIMITS.message) : hataKaydiMetin.tr.iletisiz;
}

/** Yığın satırı mı (V8: "    at f (file:1:2)"; Safari / Firefox: "f@https://…:1:2") */
const V8_FRAME = /^\s*at\s/;
const FRAME = /@\S*:\d+:\d+\s*$|^\s*\S*@\S+$/;

/**
 * Yığının ilk satırları: yalnız çerçeve satırları (ileti yinelenmez; V8 yığınında yalnız "at" satırları, iletinin
 * "x@y" gibi satırı çerçeve sanılmasın), sunucudaki mutlak yollar `src/`, `.next/`, `node_modules/`'tan başlar,
 * tarayıcıdaki adresler yola iner (sorgu dizgesi yok), her satır kısaltılır.
 */
export function cleanStack(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const all = prep(raw, RAW_STACK)
    .split("\n")
    .map((l) => l.slice(0, RAW_STACK_LINE));
  const frame = all.some((l) => V8_FRAME.test(l)) ? V8_FRAME : FRAME;
  const lines = all
    .filter((l) => frame.test(l))
    .slice(0, LIMITS.stackLines)
    .map((l) => {
      let v = l.trim();
      v = v.replace(/webpack-internal:\/\/\/(?:\([^)]*\)\/)?\.?\/?/g, "");
      v = v.replace(/(^|[\s(])(?:file:\/\/)?(?:\/[^\s/():]+)*?\/((?:\.next|node_modules|src)\/)/g, "$1$2");
      v = v.replace(/\bhttps?:\/\/[^/\s)]+(\/[^\s?#)]*)(?:[?#][^\s:)]*)?/g, "$1");
      return cut(redactText(v), LIMITS.stackLine);
    });
  if (!lines.length) return null;
  return cut(lines.join("\n"), LIMITS.stack);
}

/** Hatayı yazılmaya hazırlar: her alan temizlenir ve kısaltılır */
export function sanitizeEntry(e: ErrorEntry): CleanEntry {
  return {
    source: e.source,
    level: e.level ?? (e.source === "csp" ? "warning" : "error"),
    name: cleanLine(e.name, LIMITS.name),
    message: cleanMessage(e.message),
    path: cleanPath(e.path),
    route: cleanPath(e.route),
    detail: cleanLine(e.detail, LIMITS.detail),
    digest: typeof e.digest === "string" && /^[\w;:.-]{1,64}$/.test(e.digest) ? e.digest : null,
    stack: cleanStack(e.stack),
  };
}

/**
 * Aynı hatanın özeti (src/server/errors/store.ts bunun sha256'sını alır): kaynak, ad, iletinin sayıları atılmış hâli ve
 * yol kalıbı (yoksa sayısal kesimleri atılmış adres). Yığın girmez: her yayında satır numarası değişir, aynı hata yeni
 * satır açmasın. CSP'de yol da girmez: aynı ihlal (yönerge + engellenen kaynak) hangi ekranda olursa olsun tek satır
 * (yoksa bir ihlal her ekranda, /panel/kasa/2026-11-01 gibi her günde ayrı satır açıp günlük sınırı doldururdu).
 */
export function fingerprintBasis(e: CleanEntry): string {
  const message = e.message
    .replace(/[0-9a-f]{8,}/gi, "#")
    .replace(/\d+/g, "#")
    .slice(0, 300);
  const where = e.source === "csp" ? "" : (e.route ?? groupPath(e.path));
  return [e.source, e.name ?? "", message, where].join("|");
}

/** Yöneticiye e-postayla bildirilecek hata: sunucuda (sayfa, API yolu, eylem) olan hata */
export function isCritical(e: Pick<CleanEntry, "source" | "level">): boolean {
  return (e.source === "server" || e.source === "action") && e.level === "error";
}

// ---------------------------------------------------------------- Sunucu ve eylem hataları

/** Next'in kendi akış sinyalleri (yönlendirme, 404, dinamik oluşturma): hata değildir */
const FRAMEWORK_DIGEST = /^(NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING|NEXT_PRERENDER_INTERRUPTED|HANGING_PROMISE_REJECTION|NEXT_STATIC_GEN_BAILOUT)/;

const asObject = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);

/** Drizzle'ın sorgu hatası (DrizzleQueryError): iletisi "Failed query: <sql>\nparams: <değerler>" */
const isQueryError = (o: Record<string, unknown>) => typeof o.query === "string" && "params" in o;
const QUERY_PREFIX = "Failed query: ";

/**
 * Hatanın kendi iletisi. Sorgu hatasında yalnız SQL: parametreler (kayda gidecek ad, adres, tutar, kart hanesi) hiç
 * alınmaz; değer çok satırlı olabildiği için "params:" satırını sonradan temizlemek yetmez.
 */
const ownMessage = (o: Record<string, unknown>) => (isQueryError(o) ? `${QUERY_PREFIX}${o.query as string}` : (str(o.message) ?? ""));

/**
 * Hatanın adı, iletisi (sarmalanmış hatanın nedenleri dahil: drizzle → postgres), yığını ve kodu. Sorgu (uzun SQL)
 * iletinin sonuna gider: önce asıl neden ("canceling statement due to statement timeout", "relation … does not
 * exist"); ekranın ilk satırları, e-postanın konusu ve gruplama onu görür, 500 karakterlik kısaltma SQL'i keser.
 */
export function describeError(err: unknown): { name: string | null; message: string; stack: string | null; digest: string | null } {
  const o = asObject(err);
  if (!o) return { name: null, message: typeof err === "string" ? err : String(err), stack: null, digest: null };
  // Zincir: hata, nedeni, nedeninin nedeni (sarmalayıcı → drizzle → postgres); döngüye karşı en çok üç halka
  const chain: Record<string, unknown>[] = [];
  for (let c: Record<string, unknown> | null = o; c && chain.length < 3 && !chain.includes(c); c = asObject(c.cause)) chain.push(c);
  const parts: string[] = [];
  for (const c of chain) {
    const m = ownMessage(c).trim();
    if (m && !parts.some((p) => p.includes(m))) parts.push(m);
  }
  const query = (p: string) => p.startsWith(QUERY_PREFIX);
  const message = [...parts.filter((p) => !query(p)), ...parts.filter(query)].join("\n");
  const code = chain.map((c) => str(c.code)).find(Boolean) ?? null;
  const name = str(o.name) ?? (err instanceof Error ? err.constructor.name : null);
  // Yığının başı iletiyi yineler (sorgu hatasında parametreler dahil): yalnız çerçeveler kalsın
  const raw = str(o.message);
  const stack = str(o.stack);
  return { name: code && name ? `${name} (${code})` : name, message, stack: stack && raw ? stack.replace(raw, "") : stack, digest: str(o.digest) };
}

/** Bağlantı kesildi (kullanıcı sayfadan çıktı): hata sayılmaz */
const isAbort = (name: string | null, message: string) => /^(AbortError|ResponseAborted)/.test(name ?? "") || /^(aborted|The operation was aborted)/i.test(message);

const YER = hataKaydiMetin.tr.yer;
const ROUTE_TYPES: Record<string, string> = { render: YER.render, route: YER.route, action: YER.action, proxy: YER.proxy };

/**
 * `onRequestError` (src/instrumentation.ts) girdisinden kayıt. İsteğin başlıkları (çerez, oturum, yetki) ve gövdesi
 * hiç okunmaz; adres yola iner. Next'in akış sinyalleri ve kesilen bağlantı kaydedilmez (null).
 */
export function requestErrorEntry(
  err: unknown,
  request: { path?: string; method?: string },
  context: { routePath?: string; routeType?: string; renderSource?: string },
): ErrorEntry | null {
  const d = describeError(err);
  if (d.digest && FRAMEWORK_DIGEST.test(d.digest)) return null;
  if (isAbort(d.name, d.message)) return null;
  const type = ROUTE_TYPES[context.routeType ?? ""] ?? context.routeType ?? null;
  const detail = [type, context.renderSource, request.method].filter(Boolean).join(" · ");
  return { source: "server", name: d.name, message: d.message, stack: d.stack, digest: d.digest, path: request.path ?? null, route: context.routePath ?? null, detail };
}

/** `attempt()`'in yakaladığı beklenmeyen hata: adres eylemin çağrıldığı sayfa (Referer'in yolu) */
export function actionErrorEntry(err: unknown, page: string | null): ErrorEntry | null {
  const d = describeError(err);
  if (d.digest && FRAMEWORK_DIGEST.test(d.digest)) return null;
  return { source: "action", name: d.name, message: d.message, stack: d.stack, digest: d.digest, path: page, detail: YER.action };
}

/**
 * Arka plan işinin (sabah işi) yakaladığı ve kendi satırına kısa iletiyle yazdığı beklenmeyen hata: sunucu hatası olarak, adres
 * olmadan. İleti `describeError`'dan: sorgu hatasında yalnız SQL, parametreler (özet JSON'u, tutarlar) hiç alınmaz
 */
export function jobErrorEntry(err: unknown, job: string): ErrorEntry | null {
  const d = describeError(err);
  if (d.digest && FRAMEWORK_DIGEST.test(d.digest)) return null;
  return { source: "server", name: d.name, message: d.message, stack: d.stack, digest: d.digest, path: null, route: null, detail: job };
}

// ---------------------------------------------------------------- Tarayıcı hataları

/** Tarayıcının gönderdiği hata türü */
export const CLIENT_KINDS = { error: YER.error, rejection: YER.rejection, boundary: YER.boundary } as const;
export type ClientKind = keyof typeof CLIENT_KINDS;

/** Tarayıcı ailesi ve işletim sistemi (tam kullanıcı aracısı saklanmaz) */
export function coarseAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung"
        : /CriOS|Chrome\//.test(ua)
          ? "Chrome"
          : /FxiOS|Firefox\//.test(ua)
            ? "Firefox"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;
  return [browser, os].filter(Boolean).join(" · ") || null;
}

/** Tarayıcının gönderdiği gövde (src/lib/client-error-report.ts kurar, /api/hata doğrular) */
export interface ClientErrorBody {
  kind: ClientKind;
  name?: string | null;
  message: string;
  stack?: string | null;
  path: string;
  digest?: string | null;
}

/** `/api/hata` gövdesinden kayıt */
export function clientErrorEntry(b: ClientErrorBody, userAgent: string | null): ErrorEntry {
  const detail = [CLIENT_KINDS[b.kind], coarseAgent(userAgent)].filter(Boolean).join(" · ");
  return { source: "client", name: b.name ?? null, message: b.message, stack: b.stack ?? null, path: b.path, digest: b.digest ?? null, detail };
}

// ---------------------------------------------------------------- CSP ihlalleri

/** Tarayıcı eklentisinin ürettiği ihlal (src/lib/csp.ts safeUrl "eklenti" yazar) */
export const EXTENSION_MARK = "eklenti";

/** İhlal bir tarayıcı eklentisinden mi (engellenen kaynak ya da betik dosyası `chrome-extension://` …) */
export const isExtensionViolation = (v: { blocked: string; source: string | null }) => v.blocked === EXTENSION_MARK || (v.source ?? "").startsWith(`${EXTENSION_MARK}:`);

/**
 * CSP raporundan kayıt (src/lib/csp.ts parseCspReports'un çıktısı). Eklentinin ihlali kayda girmez (null; yalnız
 * günlüğe): panelin kodu değildir, karara girmemeli; satır paylaşsaydı panelin gerçek ihlalini karardan silebilirdi,
 * her ekranda ayrı ihlal üreterek günlük sınırı da doldururdu.
 */
export function cspEntry(v: { directive: string; blocked: string; page: string; disposition: string; source: string | null }): ErrorEntry | null {
  if (isExtensionViolation(v)) return null;
  const enforce = v.disposition === "enforce";
  return {
    source: "csp",
    level: enforce ? "error" : "warning",
    name: v.directive,
    message: `${v.directive} ${v.blocked}`,
    path: v.page,
    detail: [enforce ? YER.engellendi : "Report-Only", v.source ? hataKaydiMetin.tr.yerKaynagi(v.source) : null].filter(Boolean).join(" · "),
  };
}

export interface CspRow {
  count: number;
  lastSeen: Date;
  resolvedAt: Date | null;
  /** Günün "sınır doldu" satırı: ihlal sayılmaz ama içinde ne olduğu bilinmez */
  overflow: boolean;
}

/** CSP kararının penceresi: bu kadar gün temiz kalırsa `CSP_ENFORCE=1` önerilir */
export const CSP_CLEAN_DAYS = 7;

export interface CspVerdict {
  tone: "good" | "warn" | "neutral";
  /** Sonuç, sade dille */
  title: string;
  text: string;
  /** Geliştiricinin yapacağı (değişken adı) */
  tech: string;
  /** Pencerede sayılan açık ihlaller (çözülmüşler ve sınır satırı hariç) */
  violations: number;
}

/**
 * `CSP_ENFORCE` kararı kanıtla (docs/HATA-KAYDI.md § 6): panelin kendi kodundan son ihlalden (ya da kaydın
 * başlangıcından) bu yana 7 gün geçtiyse ve açık ihlal yoksa açılabilir. Çözüldü işaretlemek bekleme süresini
 * atlatmaz: çözülmüş satır da son görülüşünden 7 gün pencerede kalır (temiz günler oradan sayılır). Günün "sınır
 * doldu" satırı ihlal sayısına girmez ama içinde ne olduğu bilinmediği için o da temiz günleri yeniden başlatır.
 * `since`: kaydın başladığı an (integration_state › errors.since).
 */
export function cspVerdict(rows: readonly CspRow[], i: { enforced: boolean; since: string | null; now: Date }, dil: Dil = "tr"): CspVerdict {
  const m = hataKaydiMetin(dil).csp;
  const now = i.now.getTime();
  const from = now - CSP_CLEAN_DAYS * 86_400_000;
  const recent = rows.filter((r) => r.lastSeen.getTime() >= from);
  const live = recent.filter((r) => !r.overflow && !r.resolvedAt);
  const violations = live.reduce((a, r) => a + r.count, 0);
  const kinds = live.length;
  const overflowed = recent.some((r) => r.overflow);
  const note = overflowed ? ` ${m.sinirNotu}` : "";
  if (i.enforced) {
    if (violations || overflowed) {
      return { tone: "warn", violations, title: violations ? m.engelleme(CSP_CLEAN_DAYS, violations, kinds) : m.engellemeSinir, text: `${m.engellemeNe}${note}`, tech: m.engellemeTeknik };
    }
    return { tone: "good", violations, title: m.temiz, text: m.temizNe, tech: m.temizTeknik };
  }
  if (violations) return { tone: "warn", violations, title: m.ihlal(CSP_CLEAN_DAYS, violations, kinds), text: `${m.ihlalNe}${note}`, tech: m.ihlalTeknik };
  // Temiz günlerin başı: kaydın başlangıcı, penceredeki çözülmüş ihlalin ya da sınır satırının son görülüşü
  const sinceMs = i.since ? Date.parse(i.since) : NaN;
  const lastSeen = Math.max(-Infinity, ...recent.map((r) => r.lastSeen.getTime()));
  const cleanFrom = Number.isFinite(sinceMs) ? Math.max(sinceMs, lastSeen) : NaN;
  if (!Number.isFinite(cleanFrom) || cleanFrom > from) {
    const elapsed = Number.isFinite(cleanFrom) ? Math.max(0, Math.floor((now - cleanFrom) / 86_400_000)) : 0;
    const why = overflowed ? `${m.sinirNotu} ${m.toplaniyorSinir}` : recent.length ? m.toplaniyorDuzeldi : m.toplaniyorNe(CSP_CLEAN_DAYS);
    return { tone: "neutral", violations, title: m.toplaniyor(elapsed, CSP_CLEAN_DAYS), text: why, tech: m.toplaniyorTeknik };
  }
  return { tone: "good", violations, title: m.hazir(CSP_CLEAN_DAYS), text: m.hazirNe, tech: m.hazirTeknik };
}

// ---------------------------------------------------------------- Yazma kapısı (sunucu örneği başına)

export interface WriteGate {
  /** Bu hata şimdi yazılsın mı: yazılacaksa artış (bekleyenler + 1), yazılmayacaksa null (bekleyene eklenir) */
  take(key: string, now: number): number | null;
  /** Yazma düştü: artış bekleyene geri döner, kapı bir süre kapanır (veritabanı yoksa her istek denemesin) */
  failed(key: string, increment: number, now: number): void;
  /** Veritabanı kapalı: bir süre hiç denenmez, gelenler bekleyene eklenir */
  close(now: number): void;
}

/**
 * Döngüdeki bir hata veritabanını boğmasın: aynı hata `perKeyMs` içinde bir kez yazılır (aradakiler sayılır, sonraki
 * yazıma eklenir), örnek başına dakikada en çok `perMinute` yazım; yazma düşünce `coolOffMs` hiç denenmez. Sayı bu yüzden
 * yaklaşıktır (yazılmadan kapanan örneğin bekleyenleri kaybolur).
 */
export function createWriteGate({ perKeyMs = 10_000, perMinute = 30, coolOffMs = 60_000, maxKeys = 500 } = {}): WriteGate {
  const keys = new Map<string, { last: number; pending: number }>();
  let windowStart = 0;
  let writes = 0;
  let closedUntil = 0;
  const hold = (key: string, now: number, n = 1) => {
    const k = keys.get(key) ?? { last: 0, pending: 0 };
    k.pending += n;
    keys.set(key, k);
    if (keys.size > maxKeys) {
      for (const [id, v] of keys) {
        if (keys.size <= maxKeys) break;
        if (now - v.last >= perKeyMs || !v.pending) keys.delete(id);
      }
    }
  };
  return {
    take(key, now) {
      if (now < closedUntil) {
        hold(key, now);
        return null;
      }
      const k = keys.get(key);
      if (k && now - k.last < perKeyMs) {
        k.pending += 1;
        return null;
      }
      if (now - windowStart >= 60_000) {
        windowStart = now;
        writes = 0;
      }
      if (writes >= perMinute) {
        hold(key, now);
        return null;
      }
      writes += 1;
      const increment = (k?.pending ?? 0) + 1;
      keys.delete(key);
      keys.set(key, { last: now, pending: 0 });
      return increment;
    },
    failed(key, increment, now) {
      closedUntil = now + coolOffMs;
      const k = keys.get(key) ?? { last: now, pending: 0 };
      k.pending += increment;
      keys.set(key, k);
    },
    close(now) {
      closedUntil = now + coolOffMs;
    },
  };
}

// ---------------------------------------------------------------- Ekran ve e-posta

/** Ekrandaki satır */
export interface ErrorRow {
  id: number;
  source: ErrorSource;
  level: ErrorLevel;
  name: string | null;
  message: string;
  path: string | null;
  detail: string | null;
  /** Son görülüşlerin hata kodları (yeni önce, en çok DIGEST_KEEP) */
  digests: string[];
  stack: string | null;
  count: number;
  firstSeen: Date;
  lastSeen: Date;
  resolvedAt: Date | null;
  overflow: boolean;
}

/** Ayarlar › Hata kaydı'nın telefondaki kapalı satırı ve tonu: son 24 saatte açık sunucu / işlem hatası varsa kırmızı (satır sayısı) */
export function errorSummary(rows: readonly Pick<ErrorRow, "source" | "level" | "lastSeen" | "resolvedAt" | "count">[], now: Date, dil: Dil = "tr"): { text: string; tone?: "warn" | "bad" } {
  const m = hataKaydiMetin(dil).ozet;
  const open = rows.filter((r) => !r.resolvedAt);
  if (!open.length) return { text: m.yok };
  const day = now.getTime() - 86_400_000;
  const recentCritical = open.filter((r) => isCritical(r) && r.lastSeen.getTime() >= day).length;
  if (recentCritical) return { text: recentCritical === 1 ? m.birKritik : m.kritik(recentCritical), tone: "bad" };
  const errors = open.filter((r) => r.level === "error").length;
  return errors ? { text: m.hata(errors), tone: "warn" } : { text: m.uyari(open.length) };
}

/** "bugün 11:40" / "dün 09:12" / "25 Kas 10:02" (İstanbul) */
export function seenText(at: Date, now: Date, dil: Dil = "tr"): string {
  const m = hataKaydiMetin(dil);
  const day = trDay(at);
  const time = anSaati(at);
  if (day === trDay(now)) return m.bugun(time);
  if (day === trDay(new Date(now.getTime() - 86_400_000))) return m.dun(time);
  return `${anBicimi(dil).gunAyKisa(at)} ${time}`;
}

/** Satırın iletisi ekranda: sistemin kendi yazdığı ("sınır doldu", iletisiz hata) okuyanın dilinde, hatanın iletisi olduğu gibi */
export function rowMessage(r: Pick<ErrorRow, "source" | "message" | "firstSeen" | "overflow">, dil: Dil): string {
  if (dil === "tr") return r.message;
  const m = hataKaydiMetin(dil);
  if (r.message === hataKaydiMetin.tr.iletisiz) return m.iletisiz;
  // Günün satırı o gün açılır: gün ilk görülüşten, sayı satırdan (sınır sonradan değişmiş olabilir)
  const eski = r.overflow ? geriOku(hataKaydiMetin.tr.sinir, r.message) : null;
  return eski ? m.sinir(anBicimi(dil).gunAyKisa(r.firstSeen), eski[1], m.sinirKaynagi[r.source]) : r.message;
}

const YER_ANAHTARI = new Map(Object.entries(YER).map(([k, v]) => [v, k as keyof typeof YER]));

/** Satırın "Yer"i ekranda: sistemin yazdığı parçalar okuyanın dilinde, gerisi (tarayıcı, yöntem, işin adı) olduğu gibi */
export function rowDetail(detail: string, dil: Dil): string {
  if (dil === "tr") return detail;
  const m = hataKaydiMetin(dil);
  return detail
    .split(" · ")
    .map((p) => {
      const k = YER_ANAHTARI.get(p);
      if (k) return m.yer[k];
      const kaynak = geriOku(hataKaydiMetin.tr.yerKaynagi, p);
      return kaynak ? m.yerKaynagi(kaynak[0]) : p;
    })
    .join(" · ");
}

/** Kritik hata e-postasının anahtarı (notification_log): günde bir */
export const alertKey = (day: string) => `hata-kaydi:${day}`;

/** Kritik hata e-postasının maddesi: ilk hatanın kısa iletisi, kaynağı, yeri */
export function alertItem(e: Pick<CleanEntry, "source" | "name" | "message" | "path" | "route" | "digest">, at: Date, dil: Dil = "tr"): { key: string; title: string; body: string } {
  const time = at.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
  const where = e.route ?? e.path;
  const first = e.message.split("\n")[0];
  return {
    key: alertKey(trDay(at)),
    title: ozetEpostaMetin(dil).sistem.panelHata(cut(first, 90)),
    body: [
      `${ozetEpostaMetin(dil).sistem.kaynak[e.source]}${where ? ` · ${where}` : ""} · ${time}${e.digest ? ` · ${ozetEpostaMetin(dil).sistem.hataKodu(e.digest)}` : ""}.`,
      ozetEpostaMetin(dil).sistem.gundeBir,
    ].join(" "),
  };
}
