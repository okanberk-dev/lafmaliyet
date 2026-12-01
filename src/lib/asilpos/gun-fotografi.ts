import { createHash } from "node:crypto";

import { sniffMime } from "@/lib/documents";
import { validDay } from "@/lib/photo-read/common";
import { MAX_PHOTO_BYTES, photoExt, type PhotoMime } from "@/lib/photo-rules";

/*
 * Kasanın gün sonu fotoğrafı ucunun saf kuralları (GF1; sözleşme docs/ASILPOS.md › Kasanın gün sonu fotoğrafı, uç
 * src/app/api/panel/pos/gun-fotografi/route.ts, çekirdek src/server/asilpos/gun-fotografi.ts). Kasa bilgisayarı gün sonu
 * alındıktan sonra yazarkasanın gün sonu fişinin (Marina: Pavo'nun detaylı Z'si; Tuzla: Beko'nun Z raporu) fotoğrafını
 * gönderir; fotoğraf panelin Kasa sayfasından eklenenle aynı depoya, aynı biçimde ve aynı okuma hattına (kasa-okc) girer.
 *
 * Göç yok: kasadan gelen fotoğraf depodaki yolundan tanınır. Yol panelin bugünkü biçimindedir (`kasa-okc/YYYY/AA/<36
 * karakter>.jpg`; src/server/storage/drivers.ts PHOTO_KEY_RE), ama kimlik rastgele değil, iş günü, şube ve kasanın
 * `requestId`'sinden türetilir:
 *
 *   <YYYYAAGG>-<şube özeti 4>-a<şube özeti 3>-<istek özeti 4>-<istek özeti 12>
 *
 * Üçüncü öbeğin ilk karakteri `a`'dır; panelin rastgele kimliği (randomUUID, sürüm 4) orada her zaman `4` taşır: iki yol
 * karışmaz. Aynı `requestId` ikinci kez gelirse aynı yol çıkar (yolun benzersiz indeksi: yeni kayıt açılmaz); yol iş
 * gününü ve şubeyi taşıdığı için günün kasa fotoğrafları yoldan sayılır.
 */

/** Gövdenin sınırı: 2 MB'lık görselin base64'ü (~2,67 MB) ve alanlar. Fazlası okunmadan 413 */
export const POS_FOTO_MAX_BYTES = 3 * 1024 * 1024;
/** Görselin sınırı: panelin bugünkü yüklemesiyle aynı (src/lib/photo-rules.ts MAX_PHOTO_BYTES) */
export const POS_FOTO_IMAGE_MAX_BYTES = MAX_PHOTO_BYTES;
/** Şube ve iş günü başına kasadan en çok bu kadar fotoğraf kabul edilir (sahibin adına karar, 30 Kasım 2026) */
export const POS_FOTO_GUNLUK = 6;
/** Hız sınırı: şube başına 10 dakikada en çok bu kadar istek (sunucu örneği başına; imzadan sonra sayılır) */
export const POS_FOTO_RATE = { limit: 10, windowMs: 10 * 60_000 } as const;
export const POS_FOTO_RETRY_AFTER_S = 600;
/** Gönderenin adı en çok */
export const POS_FOTO_SENDER_MAX = 80;
/** Kabul edilen tek tür: yazarkasanın gün sonu fişi (panelde "Yazarkasa Z" bölümü) */
export const POS_FOTO_KIND = "kasa-okc" as const;

/** Kasanın isteği: 8–64 karakter, harf, rakam, `_` ve `-` (ULID, UUID ya da benzeri) */
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
/** Kasanın bildirdiği şube (pos/gun'daki `sube` ile aynı kural) */
const SUBE_RE = /^[a-z][a-z0-9-]{1,23}$/;
/** Base64 (standart ya da URL alfabesi, dolgulu ya da dolgusuz); `data:` öneki kabul edilmez */
const BASE64_RE = /^[A-Za-z0-9+/_-]+={0,2}$/;

export interface PosFotoBody {
  date: string;
  requestId: string;
  /** Kasiyerin adı (boşsa null) */
  gonderen: string | null;
  /** Kasanın bildirdiği şube (eski biçimde yok) */
  sube: string | null;
  bytes: Uint8Array;
  mime: PhotoMime;
}

export type PosFotoParse =
  | { ok: true; data: PosFotoBody }
  | { ok: false; status: 400 | 413; body: { error: "invalid"; field: string; message: string } | { error: "too_large"; message: string } };

const invalid = (field: string, message: string): PosFotoParse => ({ ok: false, status: 400, body: { error: "invalid", field, message } });

/** Gönderenin adı: kontrol karakterleri boşluk olur, boşluklar sadeleşir, en çok 80 karakter; boşsa null */
export function cleanSender(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const clean = v
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean ? [...clean].slice(0, POS_FOTO_SENDER_MAX).join("") : null;
}

/**
 * Gövdeyi çözer ve denetler (sırayla; ilk sorunlu alan döner): JSON nesnesi, `version` 1, `date` takvimde olan gün,
 * `tur` yalnız `kasa-okc`, `requestId`, isteğe bağlı `gonderen` (metin, ≤ 80; uzunu kesilmez, 400) ve `sube`, `gorsel`
 * base64. Görsel 2 MB'tan büyükse 413; içeriği (sihirli baytlar) JPEG, PNG ya da WebP değilse 400. Bilinmeyen alan atılır.
 */
export function parsePosFotoBody(text: string): PosFotoParse {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return invalid("body", "Gövde JSON değil");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return invalid("body", "Gövde JSON nesnesi değil");
  const b = raw as Record<string, unknown>;
  if (b.version !== 1) return invalid("version", "Sürüm 1 olmalı");
  if (typeof b.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !validDay(b.date)) return invalid("date", "İş günü YYYY-AA-GG olmalı");
  if (b.tur !== POS_FOTO_KIND) return invalid("tur", "Yalnız yazarkasa gün sonu fişi (kasa-okc) gönderilir");
  if (typeof b.requestId !== "string" || !REQUEST_ID_RE.test(b.requestId)) return invalid("requestId", "requestId 8-64 karakter: harf, rakam, _ ve -");
  if (b.gonderen !== undefined && b.gonderen !== null && (typeof b.gonderen !== "string" || [...b.gonderen].length > POS_FOTO_SENDER_MAX)) {
    return invalid("gonderen", `Gönderenin adı en çok ${POS_FOTO_SENDER_MAX} karakter`);
  }
  if (b.sube !== undefined && b.sube !== null && (typeof b.sube !== "string" || !SUBE_RE.test(b.sube))) return invalid("sube", "Şube kimliği geçersiz");
  if (typeof b.gorsel !== "string" || !b.gorsel || b.gorsel.length % 4 === 1 || !BASE64_RE.test(b.gorsel)) return invalid("gorsel", "Görsel base64 olmalı");
  // Base64'ün çözülmüş boyutu çözmeden: sınırı aşan görsel belleğe ikinci kez alınmasın
  if (Math.floor((b.gorsel.length * 3) / 4) - 2 > POS_FOTO_IMAGE_MAX_BYTES) return tooLarge();
  const bytes = new Uint8Array(Buffer.from(b.gorsel, "base64"));
  if (!bytes.length) return invalid("gorsel", "Görsel boş");
  if (bytes.length > POS_FOTO_IMAGE_MAX_BYTES) return tooLarge();
  const mime = sniffMime(bytes);
  if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") return invalid("gorsel", "Yalnız JPG, PNG ya da WebP fotoğraf gönderilir");
  return { ok: true, data: { date: b.date, requestId: b.requestId, gonderen: cleanSender(b.gonderen), sube: typeof b.sube === "string" ? b.sube : null, bytes, mime } };
}

function tooLarge(): PosFotoParse {
  return { ok: false, status: 413, body: { error: "too_large", message: "Fotoğraf 2 MB'tan büyük; küçültüp yeniden gönderin" } };
}

const hex = (v: string) => createHash("sha256").update(v, "utf8").digest("hex");

/** Şubenin yoldaki 7 karakterlik özeti (iki öbeğe bölünür) */
const branchDigest = (branchId: string) => hex(`asilpos-foto-sube:${branchId}`).slice(0, 7);

/** Yolun gün ve şube öneki: `kasa-okc/YYYY/AA/YYYYAAGG-xxxx-axxx-` (günün kasa fotoğraflarını saymak için) */
export function posFotoKeyPrefix(branchId: string, date: string): string {
  const [y, m] = date.split("-");
  const b = branchDigest(branchId);
  return `${POS_FOTO_KIND}/${y}/${m}/${date.replace(/-/g, "")}-${b.slice(0, 4)}-a${b.slice(4, 7)}-`;
}

/**
 * Kasanın fotoğrafının depodaki yolu (uzantısız; uzantı görselin türünden): aynı şube, gün ve `requestId` hep aynı yolu
 * verir
 */
export function posFotoKeyBase(branchId: string, date: string, requestId: string): string {
  const r = hex(`asilpos-foto-istek:${branchId}\n${date}\n${requestId}`);
  return `${posFotoKeyPrefix(branchId, date)}${r.slice(0, 4)}-${r.slice(4, 16)}`;
}

export function posFotoKey(branchId: string, date: string, requestId: string, mime: PhotoMime): string {
  return `${posFotoKeyBase(branchId, date, requestId)}.${photoExt(mime)}`;
}

/** Yolun üç uzantılı hâli (aynı `requestId` başka türde gelse de aynı kayıt bulunur) */
export function posFotoKeys(branchId: string, date: string, requestId: string): string[] {
  const base = posFotoKeyBase(branchId, date, requestId);
  return [`${base}.jpg`, `${base}.png`, `${base}.webp`];
}

const KASA_KEY_RE = /^kasa-okc\/\d{4}\/\d{2}\/(\d{4})(\d{2})(\d{2})-[0-9a-f]{4}-a[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/** Fotoğraf kasadan mı geldi (yolundan; panelin rastgele kimliği bu biçime uymaz) */
export function isPosFotoKey(key: string | null | undefined): boolean {
  return typeof key === "string" && KASA_KEY_RE.test(key);
}

/** Kasanın yolundaki iş günü (`YYYY-AA-GG`); kasanın yolu değilse null */
export function posFotoKeyDay(key: string): string | null {
  const m = KASA_KEY_RE.exec(key);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Kasa yollarının iki iş günü arasındaki ay önekleri ("2026/10", "2026/11", "2026/12"), uçlar dahil, yıl sınırını
 * geçerek. Satırsız dosya süpürmesi (src/server/storage/photos.ts › sweepKasaOrphans) bunları listeler: 31 günlük
 * pencere üç takvim ayına yayılabilir, ortadaki ay atlanmamalı.
 */
export function posFotoMonthPrefixes(from: string, through: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const last = through.slice(0, 7);
  for (let guard = 0; guard < 240; guard++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key > last) break;
    out.push(key.replace("-", "/"));
    if (m === 12) { y += 1; m = 1; } else m += 1;
  }
  return out;
}
