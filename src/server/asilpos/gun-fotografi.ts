import "server-only";

import { and, count, eq, gte, inArray, like, lt, sql } from "drizzle-orm";

import { asilposPhotoDone, asilposPhotoLabel, asilposPhotoNeed, type AsilposPhotoCheck, type AsilposPhotoNeed } from "@/lib/asilpos/foto";
import {
  parsePosFotoBody,
  POS_FOTO_GUNLUK,
  POS_FOTO_KIND,
  POS_FOTO_MAX_BYTES,
  POS_FOTO_RATE,
  POS_FOTO_RETRY_AFTER_S,
  posFotoKey,
  posFotoKeys,
} from "@/lib/asilpos/gun-fotografi";
import { checkAsilposRequest } from "@/lib/asilpos/request";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { businessDate, LATE_REPORT_DAYS } from "@/lib/cash-report";
import { validDay } from "@/lib/photo-read/common";
import { MAX_OKC_PHOTOS, MAX_REPORT_PHOTOS, OKC_PHOTOS_TEXT } from "@/lib/photo-rules";
import { addDays, longDateTR } from "@/lib/reminders";
import { createLimiter } from "@/server/auth/rate-limit";
import { getDb, schema as s, type DB } from "@/server/db";
import type { AiClient } from "@/server/ai/run";
import type { CashTx } from "@/server/cash/report-store";
import { switchDayOf } from "@/server/pos/tills";
import { readUnreadDayPhotos } from "@/server/photo-read/asilpos";
import { discardPhotoFiles, PhotoError, savePhoto } from "@/server/storage/photos";
import { UserError } from "@/server/user-error";

import { asilposDayDevice, attachAsilposDayPhotoCore, dayPhotoIds, KASA_PHOTO_ACTION, photoReads, refreshDayPhotoCheck } from "./foto";
import { sendPhotoEmail } from "./gun-sonu";

/*
 * Kasanın gün sonu fotoğrafı (GF1; sözleşme docs/ASILPOS.md › Kasanın gün sonu fotoğrafı). Kasa bilgisayarı, gün sonu
 * panele ulaştıktan sonra yazarkasanın gün sonu fişinin fotoğrafını şubesinin anahtarıyla imzalayıp gönderir. Fotoğraf
 * panelin Kasa sayfasından eklenenin yoluna girer: aynı depo (savePhoto), aynı bağlama (attachAsilposDayPhotoCore:
 * otomatik rapora bağlanır, rapor yoksa günün kaydında bekler), yanıttan sonra aynı okuma (readUnreadDayPhotos: ucuz →
 * güçlü → kod), karşılaştırma ve yöneticinin fotoğraf e-postası. Fotoğraf isteğe bağlıdır: gün sonunu engellemez.
 */

/** Şube başına 10 dakikada 10 istek (sunucu örneği başına; src/server/auth/rate-limit.ts) */
export const posFotoLimiter = createLimiter(POS_FOTO_RATE);

const RATE_HEADERS = { "Retry-After": String(POS_FOTO_RETRY_AFTER_S) };

/**
 * Günün kilidini başka bir istek tutuyor (aynı fotoğrafın yeniden denemesi ya da aynı güne ikinci fotoğraf): beklenmez,
 * 409 `mesgul`; kasa `Retry-After` kadar bekleyip aynı `requestId` ile yeniden dener
 */
export const POS_FOTO_BUSY_RETRY_S = 5;
/**
 * Kilit içinde beklenen öbür kilitlerin her biri (günün geç rapor kilidi, raporun FOR UPDATE'i) en çok bu kadar
 * (`lock_timeout`, ms); aşımı `mesgul`
 */
const LOCK_WAIT_MS = 10_000;
/** Depoya yazmanın ve silmenin süre sınırı (ms): ağ çağrısı kilidi ve bağlantıyı sınırsız tutmasın; aşımı 500 */
export const POS_FOTO_STORE_TIMEOUT_MS = 15_000;
/**
 * İşlem boşta (sorgu yok: depo çağrısı ya da askıya alınmış işlev) en çok bu kadar kalır, sonra sunucu bağlantıyı kapatır
 * ve günün kilidi bırakılır (`idle_in_transaction_session_timeout`)
 */
const IDLE_LIMIT = "30s";

type Reader = DB | CashTx;

export interface PosFotoResult {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
  /** Günlük satırının kısa sonucu (kod; kişisel veri yok) */
  log: string;
  /** Yanıttan sonra okunacak gün (yeni fotoğraf kaydedildiyse) */
  after?: { date: string; branchId: string };
}

type Durum = "acik" | "gun_yok" | "gun_disi" | "rapor_elle";

const DURUM_TEXT: Record<Exclude<Durum, "acik">, string> = {
  gun_yok: "Bu günün gün sonu panelde yok ya da gün AsilPOS günü değil; önce gün sonunu gönderin",
  gun_disi: "Fotoğraf yalnız bugünün ve son 14 günün gün sonuna eklenir",
  rapor_elle: "Bu günün kasa raporu panelde elle girildi; fotoğrafı panelden raporun Düzenle'sinden ekleyin",
};

/** Günün fotoğraf durumu: gönderilebilir mi, istenen ve eklenen */
interface DaySituation {
  durum: Durum;
  need: AsilposPhotoNeed | null;
  /** Yazarkasa bölümüne bağlı (ya da rapor yokken bekleyen) fotoğraf sayısı */
  attached: number;
  /** Rapora bağlı bütün fotoğraflar (rapor başına sınır için) */
  reportPhotos: number;
  check: AsilposPhotoCheck | null;
}

async function daySituation(db: Reader, date: string, branchId: string, now: Date): Promise<DaySituation> {
  const empty = { need: null, attached: 0, reportPhotos: 0, check: null };
  const today = businessDate(now);
  if (date > today || date < addDays(today, -LATE_REPORT_DAYS)) return { durum: "gun_disi", ...empty };
  if (!isAsilposDay(date, await switchDayOf(branchId, db))) return { durum: "gun_yok", ...empty };
  const device = await asilposDayDevice(db, date, branchId);
  if (!device) return { durum: "gun_yok", ...empty };
  // Sırayla (işlemin tek bağlantısında da çalışır)
  const [state] = await db
    .select()
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)))
    .limit(1);
  const [report] = await db
    .select({ id: s.cashReports.id })
    .from(s.cashReports)
    .where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .limit(1);
  const need = asilposPhotoNeed(device);
  if (report && !(state?.reportId === report.id && state.autoValues)) return { durum: "rapor_elle", ...empty, need };
  const attached = report ? (await dayPhotoIds(db, report.id)).length : (state?.pendingPhotos.length ?? 0);
  const reportPhotos = report ? ((await db.select({ n: count() }).from(s.cashReportPhotos).where(eq(s.cashReportPhotos.reportId, report.id)))[0]?.n ?? 0) : attached;
  return { durum: "acik", need, attached, reportPhotos, check: state?.photoCheck ?? null };
}

/**
 * Kasadan o gün kabul edilen fotoğraf sayısı (İşlem geçmişinden: sonradan silinenler de sayılır). Satırın ayrıntısı günü
 * yılsız yazar ("1 Aralık Salı: …"); başka yılın aynı günü sayılmasın diye satırın zamanı da günün gönderilebildiği
 * aralıkta olmalı (günden bir gün önce ile 14 + 2 gün sonrası arası)
 */
export async function kasaPhotosOn(db: Reader, date: string, branchId: string): Promise<number> {
  const from = new Date(`${addDays(date, -1)}T00:00:00+03:00`);
  const to = new Date(`${addDays(date, LATE_REPORT_DAYS + 2)}T00:00:00+03:00`);
  const [row] = await db
    .select({ n: count() })
    .from(s.activityLog)
    .where(
      and(
        eq(s.activityLog.action, KASA_PHOTO_ACTION),
        eq(s.activityLog.branchId, branchId),
        like(s.activityLog.detail, `${longDateTR(date)}:%`),
        gte(s.activityLog.at, from),
        lt(s.activityLog.at, to),
      ),
    );
  return row?.n ?? 0;
}

/** Fotoğrafın okuma durumu: okundu (yapay zekâ ya da kod), okunamadı, sırada (henüz okunmadı) */
async function readState(db: Reader, photoId: number): Promise<"okundu" | "okunamadi" | "sirada"> {
  const [r] = await photoReads(db, [photoId]);
  return r?.raw ? "okundu" : r?.error ? "okunamadi" : "sirada";
}

/** Fotoğraf günün yerinde mi: rapora bağlı ("bagli"), rapor yokken günün kaydında bekliyor ("bekliyor") ya da hiçbiri (null) */
async function placeOf(db: Reader, date: string, branchId: string, photoId: number): Promise<"bagli" | "bekliyor" | null> {
  const [linked] = await db.select({ id: s.cashReportPhotos.id }).from(s.cashReportPhotos).where(eq(s.cashReportPhotos.photoId, photoId)).limit(1);
  if (linked) return "bagli";
  const [state] = await db
    .select({ pending: s.asilposDayEnds.pendingPhotos })
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)))
    .limit(1);
  return state?.pending.includes(photoId) ? "bekliyor" : null;
}

/**
 * Kayıtlı fotoğrafın yanıtı (aynı `requestId` ikinci kez geldiğinde de). `durum`: yerindeyse `bagli` ya da `bekliyor`;
 * değilse `kaldirildi` (kabul edilmişti, sonra panelde kaldırıldı: yönetici kaldırdı ya da rapor silindi)
 */
async function storedBody(db: Reader, date: string, branchId: string, photoId: number, yeni: boolean, now: Date): Promise<Record<string, unknown>> {
  const durum = (await placeOf(db, date, branchId, photoId)) ?? "kaldirildi";
  const day = await daySituation(db, date, branchId, now);
  return { ok: true, date, photoId, yeni, durum, var: day.attached, okuma: yeni ? "sirada" : await readState(db, photoId) };
}

/** Bağlamanın reddi (UserError): bölüm ya da rapor doluysa 429 bolum_dolu, değilse 409 rejected */
function rejected(e: UserError): PosFotoResult {
  const full = e.message === OKC_PHOTOS_TEXT || e.message.startsWith("Bir rapora en çok");
  return full ? { status: 429, body: { error: "bolum_dolu", message: e.message }, log: "bolum_dolu" } : { status: 409, body: { error: "rejected", message: e.message }, log: "rejected" };
}

function busy(): PosFotoResult {
  return {
    status: 409,
    body: { error: "mesgul", message: "Bu günün fotoğrafı şu an kaydediliyor; birkaç saniye sonra yeniden deneyin" },
    headers: { "Retry-After": String(POS_FOTO_BUSY_RETRY_S) },
    log: "mesgul",
  };
}

/** İşlemi geri alıp yanıtı döndürmek için (bağlama reddedildi: yazılan fotoğraf satırı da geri alınır) */
class Rollback extends Error {
  constructor(readonly result: PosFotoResult) {
    super(result.log);
  }
}

const pgCode = (e: unknown) => (e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;

/** Önceki denemenin yanıttan sonraki okuması bu süre içinde biter (uç 60. saniyede kesilir); okunmamışsa yeniden kurulur */
const AFTER_DONE_MS = 90_000;

/**
 * Aynı `requestId` yeniden geldi, fotoğraf kayıtlı: yeni kayıt ve bağlama yok, 200 ve kaydın bugünkü durumu. Satır,
 * bağlamayla aynı işlemde yazılır: kayıtlı fotoğraf ya bağlanmıştır ya da bağı sonradan kasıtlı kalkmıştır (yönetici
 * kaldırdı, rapor silindi); o zaman yeniden bağlanmaz, `durum: "kaldirildi"`. Yerindeyse, okunmamışsa ve önceki
 * denemenin yanıttan sonraki okuma süresi geçmişse okuma yeniden kurulur
 */
async function resume(tx: CashTx, date: string, branchId: string, photo: { id: number; createdAt: Date }, now: Date): Promise<PosFotoResult> {
  const body = await storedBody(tx, date, branchId, photo.id, false, now);
  if (body.durum === "kaldirildi") return { status: 200, body, log: "same_kaldirildi" };
  const reread = body.okuma === "sirada" && now.getTime() - photo.createdAt.getTime() > AFTER_DONE_MS;
  return { status: 200, body, log: "same", after: reread ? { date, branchId } : undefined };
}

/**
 * Geri alınan ya da sonucu bilinmeyen (COMMIT'in yanıtı kayboldu) denemenin dosyası: günün kilidi yeniden alınır
 * (beklenmez) ve o yolda satır yoksa silinir. Kilit tutulurken başka hiçbir istek o güne dosya yazamaz ve satır
 * işleyemez: aynı `requestId`'nin eşzamanlı başarılı denemesinin dosyası silinmez, COMMIT gittiyse satır görülür ve
 * dosya kalır. Kilit alınamazsa ya da silme düşerse dosya kalır: aynı `requestId`'nin yeniden denemesi üzerine yazar,
 * kalmazsa sabah işi süpürür (photos.ts sweepKasaOrphans)
 */
async function discardUnclaimed(db: DB, lockKey: string, storageKey: string): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`set local idle_in_transaction_session_timeout = '${IDLE_LIMIT}'`));
      const [lock] = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(hashtext(${lockKey})) as ok`);
      if (!lock?.ok) return;
      const [row] = await tx.select({ id: s.photos.id }).from(s.photos).where(eq(s.photos.storageKey, storageKey)).limit(1);
      if (row) return;
      await discardPhotoFiles([storageKey], { timeoutMs: POS_FOTO_STORE_TIMEOUT_MS });
    });
  } catch (e) {
    console.error("[asilpos foto] geri alınan denemenin dosyası silinemedi", e instanceof Error ? e.message : e);
  }
}

/** Sorgudaki ya da gövdedeki şube anahtarın şubesi değilse 403'ün gövdesi */
function wrongBranch(sube: string | null, expected: string) {
  return sube && sube !== expected ? { error: "wrong_branch", sube, expected } : null;
}

/**
 * POST: imza (pos/gun ve panel/pos/* ile aynı; ±5 dakika, yol, sorgu ve gövde imzada), gövde, şube, günün kilidi
 * (beklenmez: tutuluyorsa 409 mesgul), hız (kilitten sonra: mesgul sayılmaz), gün ve sınırlar; sonra fotoğraf
 * kaydedilir ve günün raporuna bağlanır (rapor yoksa bekler). Aynı `requestId` (şube ve gün içinde) ikinci kez gelirse
 * yeni kayıt açılmaz: 200 ve aynı kaydın durumu (`yeni: false`; kaldırılmışsa `kaldirildi`, yeniden bağlanmaz). Sıra
 * ve kodlar docs/ASILPOS.md › Kasanın gün sonu fotoğrafı › Hata kodları
 */
export async function servePosDayPhoto(
  input: { secret: string | null; branchId: string | null; url: URL; body: string; timestamp: string | null; signature: string | null; now?: Date },
  deps: { db?: DB; limiter?: { hit(key: string, now?: number): boolean }; lockWaitMs?: number } = {},
): Promise<PosFotoResult> {
  const now = input.now ?? new Date();
  const check = checkAsilposRequest({ ...input, method: "POST", maxBytes: POS_FOTO_MAX_BYTES, now: now.getTime() });
  if (!check.ok) return { status: check.status, body: { error: check.error }, log: check.error };
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return { status: 401, body: { error: "unauthorized" }, log: "unauthorized" };
  const branchId = input.branchId;
  const parsed = parsePosFotoBody(input.body);
  if (!parsed.ok) return { status: parsed.status, body: parsed.body, log: parsed.body.error === "invalid" ? `invalid:${parsed.body.field}` : parsed.body.error };
  const req = parsed.data;
  const wrong = wrongBranch(input.url.searchParams.get("sube"), branchId) ?? wrongBranch(req.sube, branchId);
  if (wrong) return { status: 403, body: wrong, log: "wrong_branch" };
  const db = deps.db ?? getDb();
  const keys = posFotoKeys(branchId, req.date, req.requestId);
  const storageKey = posFotoKey(branchId, req.date, req.requestId, req.mime);
  const lockKey = `asilpos-foto:${branchId}:${req.date}`;
  const lockWait = Math.max(1, Math.round(deps.lockWaitMs ?? LOCK_WAIT_MS));
  // Bütün iş tek işlemde ve onun tek bağlantısında: kilidi tutan istek havuzdan ikinci bir bağlantı beklemez (havuz
  // 5 bağlantı; beklemek kalıcı kilitlenme olurdu). Günün (şube, gün) danışma kilidi beklenmez: tutuluyorsa 409 mesgul.
  // Aynı requestId'nin iki kopyası ya da aynı güne iki fotoğraf böylece sırayla sayılır. Görsel de kilidin altında
  // yazılır (aynı yola yazan ve o yoldan silen hep kilidi tutan istektir), süre sınırıyla: kilidin tutulma süresi
  // sınırlıdır (depo 15 sn, öbür kilitlerin her biri 10 sn, boşta 30 sn; işlev 60. saniyede kesilir)
  let written = false;
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`set local lock_timeout = '${lockWait}ms'`));
      await tx.execute(sql.raw(`set local idle_in_transaction_session_timeout = '${IDLE_LIMIT}'`));
      const [lock] = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(hashtext(${lockKey})) as ok`);
      if (!lock?.ok) return busy();
      // Hız kilitten sonra: mesgul yanıtı (beklenen yeniden deneme) sınırı tüketmez
      if (!(deps.limiter ?? posFotoLimiter).hit(branchId, now.getTime())) {
        return { status: 429, body: { error: "rate_limited", message: "Kısa sürede çok fotoğraf gönderildi; biraz sonra yeniden deneyin" }, headers: RATE_HEADERS, log: "rate_limited" };
      }
      const [existing] = await tx.select({ id: s.photos.id, createdAt: s.photos.createdAt }).from(s.photos).where(inArray(s.photos.storageKey, keys)).limit(1);
      if (existing) return resume(tx, req.date, branchId, existing, now);
      const day = await daySituation(tx, req.date, branchId, now);
      if (day.durum !== "acik") return { status: 409, body: { error: day.durum, message: DURUM_TEXT[day.durum] }, log: day.durum };
      if ((await kasaPhotosOn(tx, req.date, branchId)) >= POS_FOTO_GUNLUK) {
        return { status: 429, body: { error: "gunluk_sinir", message: `Bir güne kasadan en çok ${POS_FOTO_GUNLUK} fotoğraf gönderilir; gerekirse panelden ekleyin` }, log: "gunluk_sinir" };
      }
      if (day.attached >= MAX_OKC_PHOTOS || day.reportPhotos >= MAX_REPORT_PHOTOS) return { status: 429, body: { error: "bolum_dolu", message: OKC_PHOTOS_TEXT }, log: "bolum_dolu" };
      let photoId: number;
      try {
        written = true;
        ({ id: photoId } = await savePhoto({ kind: POS_FOTO_KIND, bytes: req.bytes, contentType: req.mime, userId: null, byName: req.gonderen, storageKey, tx, timeoutMs: POS_FOTO_STORE_TIMEOUT_MS }));
      } catch (e) {
        if (e instanceof PhotoError) {
          written = false;
          if (e.status === 503) return { status: 503, body: { error: "no_storage", message: e.message }, log: "no_storage" };
          if (e.status === 413) return { status: 413, body: { error: "too_large", message: e.message }, log: "too_large" };
          return { status: 400, body: { error: "invalid", field: "gorsel", message: e.message }, log: "invalid:gorsel" };
        }
        throw e;
      }
      try {
        await attachAsilposDayPhotoCore(tx, { kasa: true, sender: req.gonderen }, { date: req.date, branchId, photoId }, now);
      } catch (e) {
        // Bağlanamayan fotoğraf saklanmaz: işlem geri alınır (satır yok), dosya aşağıda silinir
        if (e instanceof UserError) throw new Rollback(rejected(e));
        throw e;
      }
      return { status: 200, body: await storedBody(tx, req.date, branchId, photoId, true, now), log: "ok", after: { date: req.date, branchId } };
    });
  } catch (e) {
    // İşlem geri alındı (ya da COMMIT'in sonucu bilinmiyor): dosya, kilit yeniden alınıp o yolda satır olmadığı görülünce silinir
    if (written) await discardUnclaimed(db, lockKey, storageKey);
    if (e instanceof Rollback) return e.result;
    if (pgCode(e) === "55P03") return busy();
    throw e;
  }
}

/**
 * GET ?date=YYYY-AA-GG: o günün fotoğraf durumu (kasa "Fotoğraf ekle"yi ne zaman göstereceğini buradan bilir). Yalnız
 * okur. `istenir`: gün açık ve fotoğraf tamam değil (Kasa sayfasının "Gün sonu fotoğrafı" satırıyla aynı kural, asilposPhotoDone)
 */
export async function posDayPhotoStatus(
  input: { secret: string | null; branchId: string | null; url: URL; timestamp: string | null; signature: string | null; now?: Date },
  deps: { db?: DB } = {},
): Promise<PosFotoResult> {
  const now = input.now ?? new Date();
  const check = checkAsilposRequest({ ...input, method: "GET", body: "", maxBytes: 0, now: now.getTime() });
  if (!check.ok) return { status: check.status, body: { error: check.error }, log: check.error };
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return { status: 401, body: { error: "unauthorized" }, log: "unauthorized" };
  const branchId = input.branchId;
  for (const k of input.url.searchParams.keys()) {
    if (k !== "date" && k !== "sube") return { status: 400, body: { error: "invalid", field: k, message: "Bilinmeyen sorgu" }, log: `invalid:${k}` };
  }
  const date = input.url.searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !validDay(date)) return { status: 400, body: { error: "invalid", field: "date", message: "İş günü YYYY-AA-GG olmalı" }, log: "invalid:date" };
  const wrong = wrongBranch(input.url.searchParams.get("sube"), branchId);
  if (wrong) return { status: 403, body: wrong, log: "wrong_branch" };
  const db = deps.db ?? getDb();
  const [day, used] = await Promise.all([daySituation(db, date, branchId, now), kasaPhotosOn(db, date, branchId)]);
  const istenir = day.durum === "acik" && day.need !== null && !asilposPhotoDone(day.need, day.attached, day.check);
  return {
    status: 200,
    body: {
      version: 1,
      date,
      tur: POS_FOTO_KIND,
      durum: day.durum,
      istenir,
      var: day.attached,
      // Fotoğraf istenmeyen şubede (P12, need.istenmez) etiket yok: "Pavo gün sonu fişi" demesin
      etiket: day.need && !day.need.istenmez ? asilposPhotoLabel(day.need) : null,
      beko: Boolean(day.need?.beko),
      sinir: { gunluk: POS_FOTO_GUNLUK, kalan: Math.max(0, POS_FOTO_GUNLUK - used), bolum: MAX_OKC_PHOTOS },
    },
    log: day.durum,
  };
}

/**
 * Yanıttan sonra (`after`): panelden eklenen fotoğraftaki gibi okunmamış fotoğraflar okunur (ucuz → güçlü → kod), karşılaştırma
 * yenilenir, yöneticiye fotoğraf e-postası gider. Okuma düşerse fotoğraf kalır; günlük iş yeniden dener. Kasaya hiçbir
 * şey dönmez (yanıt gitti)
 */
export async function afterPosDayPhoto(db: DB, date: string, branchId: string, deps: { deadlineAt?: number; client?: AiClient; read?: (photoId: number) => Promise<{ bytes: Uint8Array; contentType: string } | null> } = {}): Promise<void> {
  try {
    if ((await readUnreadDayPhotos(db, date, branchId, deps)) > 0) await refreshDayPhotoCheck(db, date, branchId);
  } catch (e) {
    console.error("[asilpos foto] okunmamış gün sonu fotoğrafı", e instanceof Error ? e.message : e);
  }
  await sendPhotoEmail(db, date, branchId).catch((e) => console.error("[asilpos foto] fotoğraf e-postası", e instanceof Error ? e.message : e));
}
