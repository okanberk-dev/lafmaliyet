import "server-only";

import { and, count, desc, eq, inArray, ne } from "drizzle-orm";

import { asilposPhotoCheck, type AsilposPhotoReport } from "@/lib/asilpos/foto";
import { deviceCompareReport } from "@/lib/asilpos/gun-sonu";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { epostaMarkasiOf } from "@/lib/eposta-marka";
import { cheapReadingProblems, runAsilposRead, type AsilposReadResult, type ReadStep } from "@/lib/photo-read/asilpos-read";
import { OCR_MODEL } from "@/lib/photo-read/models";
import { slipWithZTraces, type AsilposOkcDevice } from "@/lib/photo-read/okc";
import { parsePavoOcr } from "@/lib/photo-read/pavo-ocr";
import { OKC_SHORT_TASK, OKC_TASK, systemFor } from "@/lib/photo-read/prompts";
import { KasaOkcRaw, type KasaOkc } from "@/lib/photo-read/schemas";
import { aiConfigured, extractImage, loadAiSettings, type AiResult } from "@/server/ai/claude";
import { OKC_EFFORT, OKC_MAX_TOKENS, type AiClient, type AiImageType, type AiTimeouts } from "@/server/ai/run";
import { currentBranches } from "@/server/branch-scope";
import { schema as s, type DB } from "@/server/db";
import { kayitParasi } from "@/server/para";
import { dayPhotoIds, asilposDayDevice } from "@/server/asilpos/foto";
import { switchDayOf } from "@/server/pos/tills";
import { getPhoto, readPhoto } from "@/server/storage/photos";

import { ocrImage, OCR_TIMEOUT_MS } from "./ocr";

/*
 * AsilPOS gününün gün sonu fotoğrafının ekonomik okunuşu (sahibin isteği, 24 Kasım 2026; docs/FOTOGRAF.md › AsilPOS gününün
 * fotoğrafı; sıra src/lib/photo-read/asilpos-read.ts). Önce ucuz model (ayardan, varsayılan Claude Haiku 5.5) kısa istemle;
 * okunuş eksik / tutarsız ya da AsilPOS'un rakamlarından farklıysa bir kez güçlü model (varsayılan Claude Opus 5.5); yapay
 * zekâ yoksa kodla (OCR + Pavo fişinin ayrıştırıcısı). Fotoğrafın kayıtlı okunuşu yeniden kullanılır (ai_calls). Her
 * çağrı ai_calls'a modeli ve tutarıyla yazılır (extractImage); kod okunuşu OCR_MODEL ile, ücretsiz.
 *
 * Süre (fotoğraf yolu 60 sn'de kesilir): ucuz en çok 15 sn, güçlü en çok 25 sn, OCR en çok 15 sn. En kötü yol (ucuz yanıt
 * verip okunuş vermedi, güçlü de düştü, OCR) 55 sn'ye sığar; güçlü okuma süreyi aşarsa ucuz okunuş kalır.
 *
 * Görsel küçültülmez: telefon fotoğrafı zaten en çok 2576 px JPEG'e küçültür (src/lib/photo-compress.ts; modellerin en
 * yüksek çözünürlüğü), termal fişin rakamları bu çözünürlüğe ihtiyaç duyar; sunucu görseli hiç çözmez (sıkıştırma
 * bombasına karşı, src/lib/photo-rules.ts). Görselin tokenı Haiku'da ~4.800 token × 0,10 $/M ≈ 0,0005 $: maliyet
 * modelden gelir (Opus girdi fiyatının kırkta biri), çözünürlükten değil.
 */

/** Ucuz okuma: tek 15 sn'lik deneme (hızlı dönen hata kalan sürede bir kez yeniden denenir) */
export const CHEAP_TIMEOUTS: AiTimeouts = { timeout: 15_000, maxRetries: 1, totalMs: 15_000 };
/** Güçlü okuma (gerekirse): 25 sn */
export const STRONG_TIMEOUTS: AiTimeouts = { timeout: 25_000, maxRetries: 1, totalMs: 25_000 };

export interface AsilposPhotoInput {
  photoId: number;
  bytes: Uint8Array;
  contentType: AiImageType;
  day: string;
  /** Yükleyen; null: kasanın imzalı ucundan gelen fotoğraf (ai_calls.user_id boş kalır) */
  userId: number | null;
  /** Formun kasası (currentTillBranch) */
  branchId: string;
}

/**
 * Raporun karşılaştırılan alanları: günün kasa raporu varsa onunki, yoksa AsilPOS'un cihaz verisinden (otomatik raporun
 * yazacağı değerler: Banka POS = Pavo'nun gün sonları, yazarkasa alanları cihaz belgelerinden)
 */
async function compareReport(db: DB, day: string, branchId: string, device: NonNullable<Awaited<ReturnType<typeof asilposDayDevice>>>): Promise<AsilposPhotoReport> {
  const [rep] = await db
    .select()
    .from(s.cashReports)
    .where(and(eq(s.cashReports.date, day), eq(s.cashReports.branchId, branchId)))
    .limit(1);
  const asilposZNo = device.z.okcZNo ?? null;
  if (rep) {
    return {
      bankPos: rep.bankPos,
      okcZNo: rep.okcZNo ?? null,
      okcTotal: rep.okcTotal ?? null,
      okcCash: rep.okcCash ?? null,
      okcCard: rep.okcCard ?? null,
      okcMealCard: rep.okcMealCard ?? null,
      okcOther: rep.okcOther ?? null,
      okcVat: rep.okcVat ?? null,
      asilposZNo,
    };
  }
  // Otomatik raporun yazacağı yazarkasa alanları (src/lib/asilpos/gun-sonu.ts okcAuto ile aynı eşleme)
  return deviceCompareReport({ bankPos: device.bankPos, okc: device.okc, asilposZNo });
}

/** Fotoğrafın kayıtlı okunuşları (yazarkasa bölümü): son başarılı yapay zekâ okunuşu, güçlü model denendi mi, kod okunuşu */
async function previousReads(db: DB, photoId: number, strongModel: string): Promise<{ reading: KasaOkc | null; model: string | null; strongTried: boolean; ocr: KasaOkc | null }> {
  const rows = await db
    .select({ model: s.aiCalls.model, status: s.aiCalls.status, result: s.aiCalls.result })
    .from(s.aiCalls)
    .where(and(eq(s.aiCalls.photoId, photoId), inArray(s.aiCalls.feature, ["kasa-okc", "kasa-pos"])))
    .orderBy(desc(s.aiCalls.at), desc(s.aiCalls.id));
  const parse = (r: unknown) => {
    const p = KasaOkcRaw.safeParse(r);
    return p.success ? p.data : null;
  };
  const ai = rows.find((r) => r.status === "ok" && r.model !== OCR_MODEL && parse(r.result));
  const ocr = rows.find((r) => r.status === "ok" && r.model === OCR_MODEL && parse(r.result));
  return {
    reading: ai ? parse(ai.result) : null,
    model: ai?.model ?? null,
    strongTried: rows.some((r) => r.model === strongModel && r.status !== "running"),
    ocr: ocr ? parse(ocr.result) : null,
  };
}

/** Okumanın tek günlük satırı (başarılı okuma da iz bıraksın): adımlar, model, belge türü; rakam ve görsel yazılmaz */
export function logPhotoRead(o: { photoId: number; kind: string; steps: readonly string[]; model: string | null; documentType: string | null; ok: boolean }): void {
  console.info("[foto] okuma", { photoId: o.photoId, kind: o.kind, steps: o.steps.join(">"), model: o.model, documentType: o.documentType, ok: o.ok });
}

/**
 * AsilPOS gününün gün sonu fotoğrafını okur (yazarkasa bölümü). AsilPOS günü değilse (şube, geçiş günü, AsilPOS'un gün sonu
 * gelmedi) null: çağıran eski yolla okur. Günün yazarkasa cihazı (`device`; Pavo ayrı mali Z basmaz) okumanın metni için
 * döner. `client` ve `ocr` yalnız testte
 */
export async function readAsilposDayPhoto(
  db: DB,
  input: AsilposPhotoInput,
  o: { client?: AiClient; ocr?: (bytes: Uint8Array) => Promise<Awaited<ReturnType<typeof ocrImage>>>; deadlineAt?: number } = {},
): Promise<(AsilposReadResult & { device: AsilposOkcDevice | null }) | null> {
  const { photoId, day, branchId, userId } = input;
  // Son an verildiyse (yanıttan sonraki iş, günlük iş) süreye sığmayan adım atlanır: zaman aşımı sayılır, sıradaki adıma
  // geçilir (ucuz sığmazsa kod, güçlü sığmazsa ucuz okunuş kalır). Yükleme yolunda son an yok (60 sn'ye sığar)
  const fits = (ms: number) => o.deadlineAt === undefined || o.deadlineAt - Date.now() >= ms + STEP_MARGIN_MS;
  const late: ReadStep = { ok: false, code: "timeout", message: "Süre yetmedi" };
  // Şubenin kendi kasasının AsilPOS günü mü (çok şube; kasası ModPOS olan şubede geçiş günü yok)
  if (!isAsilposDay(day, await switchDayOf(branchId, db))) return null;
  const device = await asilposDayDevice(db, day, branchId);
  if (!device) return null;
  const [settings, report, para] = await Promise.all([loadAiSettings(), compareReport(db, day, branchId, device), kayitParasi(branchId)]);
  // Kütük biçimin okuduğu bellekten (kayitParasi)
  const marka = epostaMarkasiOf(await currentBranches(), branchId);
  const { cheap, strong } = settings.photoModels;
  const image = { bytes: input.bytes, mediaType: input.contentType };
  const base = { feature: "kasa-okc" as const, userId, photoId, image, system: systemFor(para, marka), schema: KasaOkcRaw, maxTokens: OKC_MAX_TOKENS, ...(o.client ? { client: o.client } : {}) };
  // Okuyan model: istenen; sunucu tarafı yedek model yanıt verdiyse o (ai_calls.served_model)
  const step = (res: AiResult<KasaOkc>, model: string): ReadStep => (res.ok ? { ok: true, data: res.data, model: res.fallback ? res.servedModel : model } : { ok: false, code: res.code, message: res.message });
  const differs = (raw: KasaOkc) => {
    const c = asilposPhotoCheck({ day, reads: [{ photoId, raw, error: null, source: "ai" }], bankPos: device.bankPos, okc: device.okc, report }, para);
    return c.state === "fark" || c.state === "okunamadi";
  };
  const result = await runAsilposRead({
    previous: await previousReads(db, photoId, strong),
    strongModel: strong,
    cheap: async () => (fits(CHEAP_TIMEOUTS.totalMs) ? step(await extractImage({ ...base, model: cheap, task: OKC_SHORT_TASK(day), effort: "low", timeouts: CHEAP_TIMEOUTS }), cheap) : late),
    strong: async () => (fits(STRONG_TIMEOUTS.totalMs) ? step(await extractImage({ ...base, model: strong, task: OKC_TASK(day), effort: OKC_EFFORT, timeouts: STRONG_TIMEOUTS }), strong) : late),
    ocr: async () => {
      if (!fits(OCR_TIMEOUT_MS)) return late;
      const t0 = Date.now();
      try {
        const lines = await (o.ocr ?? ((b: Uint8Array) => ocrImage(b, { timeoutMs: OCR_TIMEOUT_MS })))(input.bytes);
        const { raw, found } = parsePavoOcr(lines);
        await db.insert(s.aiCalls).values({ feature: "kasa-okc", model: OCR_MODEL, servedModel: OCR_MODEL, status: "ok", userId, photoId, ms: Date.now() - t0, costUsd: 0, result: raw });
        if (!found.length) console.warn("[foto] kodla okuma: fişte rakam seçilmedi", photoId);
        return { ok: true, data: raw, model: OCR_MODEL };
      } catch (e) {
        const message = (e instanceof Error ? e.message : String(e)).slice(0, 300);
        console.error("[foto] kodla okuma", photoId, message);
        await db.insert(s.aiCalls).values({ feature: "kasa-okc", model: OCR_MODEL, servedModel: OCR_MODEL, status: "error", errorCode: "ocr", error: message, userId, photoId, ms: Date.now() - t0, costUsd: 0 });
        return { ok: false, code: "ocr", message };
      }
    },
    needsSecond: (raw) => cheapReadingProblems(raw, { expectBatches: Boolean(device.bankPos?.batches?.length || device.bankPos?.batchNo) }).length > 0 || differs(raw),
  });
  logPhotoRead({ photoId, kind: "kasa-okc", steps: result.steps, model: result.model, documentType: result.raw?.documentType ?? null, ok: result.raw !== null });
  return { ...result, device: device.okc ? { provider: device.okc.provider, zReport: device.okc.zReport } : null };
}

/** Süreye sığma payı: adımın kendi süresinin üstüne (e-postalara ve kayıtlara pay) */
const STEP_MARGIN_MS = 5_000;
/** Okunmamış fotoğrafın yeniden okunması için en az kalan süre: ucuz okuma sığmalı (güçlü ve kod sığmazsa atlanır) */
const UNREAD_MIN_MS = CHEAP_TIMEOUTS.totalMs + STEP_MARGIN_MS;
/** Okunmamış fotoğrafın ai_calls satırı bu kadarsa (yükleme + iki yeniden okuma) bir daha denenmez */
const UNREAD_MAX_ATTEMPTS = 6;

/**
 * Okunmamış gün sonu fotoğraflarını okur (sahibin isteği, 25 Kasım 2026: "rapor ve z raporları okunmuyor"). Fotoğraf
 * yüklenirken okuma düştüyse (zaman aşımı, yoğunluk, bağlantı, işlev süresi) fotoğraf okunmadan bağlanıyor ve hiçbir yol
 * onu yeniden okumuyordu: karşılaştırma "okunmadı" kalıyor, yöneticiye rakam gitmiyordu. Rapora bağlı ya da bekleyen
 * her fotoğraf için ne yapay zekâ ne kod okunuşu varsa readAsilposDayPhoto (önce ucuz model, gerekirse güçlü, yapay zekâ
 * yoksa kod) bir kez daha dener. Okunan fotoğraf sayısı döner; çağıran karşılaştırmayı yeniler. Fotoğraf eklenince
 * (after) ve gün sonu otomasyonunda (günlük iş) çağrılır
 */
export async function readUnreadDayPhotos(db: DB, date: string, branchId: string, deps: StrongRecheckDeps = {}): Promise<number> {
  if (!isAsilposDay(date, await switchDayOf(branchId, db))) return 0;
  const [st] = await db
    .select({ reportId: s.asilposDayEnds.reportId, autoValues: s.asilposDayEnds.autoValues, pendingPhotos: s.asilposDayEnds.pendingPhotos })
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)))
    .limit(1);
  if (!st) return 0;
  const ids = st.reportId && st.autoValues ? await dayPhotoIds(db, st.reportId) : st.reportId ? [] : st.pendingPhotos;
  const aiOn = aiConfigured() && (await loadAiSettings()).enabled;
  let read = 0;
  for (const photoId of ids) {
    if (deps.deadlineAt !== undefined && deps.deadlineAt - Date.now() < UNREAD_MIN_MS) break;
    const prev = await previousReads(db, photoId, "");
    // Yapay zekâ okunuşu varsa bitti. Yalnız kod okunuşu varsa (yüklemede yapay zekâ düştü) yapay zekâ açıkken yeniden
    // denenir; kapalıyken kod okunuşu kalır
    if (prev.reading || (prev.ocr && !aiOn)) continue;
    // Sınırlı deneme: yükleme ve en çok iki yeniden okuma (her biri yapay zekâ + kod satırı bırakır)
    const [tries] = await db
      .select({ n: count() })
      .from(s.aiCalls)
      .where(and(eq(s.aiCalls.photoId, photoId), inArray(s.aiCalls.feature, ["kasa-okc", "kasa-pos"]), ne(s.aiCalls.status, "running")));
    if ((tries?.n ?? 0) >= UNREAD_MAX_ATTEMPTS) continue;
    // Kasanın imzalı ucundan gelen fotoğrafın yükleyeni yok (createdBy boş): o da okunur
    const photo = await getPhoto(photoId);
    if (!photo) continue;
    const file = await (deps.read ?? readPhoto)(photoId).catch(() => null);
    if (!file) continue;
    const r = await readAsilposDayPhoto(
      db,
      { photoId, bytes: file.bytes, contentType: file.contentType as AiImageType, day: date, userId: photo.createdBy, branchId },
      { ...(deps.client ? { client: deps.client } : {}), ...(deps.deadlineAt !== undefined ? { deadlineAt: deps.deadlineAt } : {}) },
    );
    // Yeni okunuş: yapay zekâ okudu ya da hiç okunuşu olmayan fotoğraf kodla okundu
    if (r?.raw && (r.source === "ai" || !prev.ocr)) read++;
  }
  return read;
}

export interface StrongRecheckDeps {
  /** Yalnız testte */
  client?: AiClient;
  /** Fotoğrafın baytları (testte); verilmezse depodan */
  read?: (photoId: number) => Promise<{ bytes: Uint8Array; contentType: string } | null>;
  /** Bu andan önce bitmeli (after(): e-postalara süre kalsın); kalan süre güçlü okumaya yetmezse denenmez */
  deadlineAt?: number;
}

/** Güçlü okumadan sonra e-postalara kalması gereken süre */
const AFTER_STRONG_MS = 10_000;

/**
 * Sonradan değişen karşılaştırmanın güçlü model bakışı (son denetim, 24 Kasım 2026; docs/FOTOGRAF.md › AsilPOS gününün
 * fotoğrafı). Fotoğraf yüklenirken ucuz okunuş o anki AsilPOS rakamlarıyla karşılaştırılır; Pavo'nun sonucu sonra gelirse
 * (AsilPOS günü yeniden gönderir) karşılaştırma kayıtlı ucuz okunuşla yeniden kurulur ve yalnız ucuzun gördüğü bir "fark"
 * ikinci bakış olmadan yöneticiye giderdi. Otomatik raporun karşılaştırması "fark" ya da "okunamadı" ise, okunuşu ucuz
 * modelden gelen ve güçlü modelin hiç denenmediği her fotoğraf bir kez güçlü modelle okunur (readAsilposDayPhoto: kayıtlı
 * okunuş yeniden kullanılır, AsilPOS'un şimdiki rakamlarıyla farklıysa güçlü model). "Uyumlu" da sessiz kalabilir: ucuz
 * okuma Pavo'nun detaylı Z'sini yalnız banka gün sonu fişi okuduysa (Z'nin izleri var, AsilPOS'un kâğıdı değil;
 * slipWithZTraces) Z no hiç okunmaz; o fotoğraf da bir kez güçlü modelle okunur. Yapay zekâ kapalıysa hiçbir şey
 * yapılmaz. Güçlü okuma denenen fotoğraf sayısı döner (çağıran karşılaştırmayı yeniler, sonra e-postaları gönderir)
 */
export async function strongRecheckDayPhotos(db: DB, date: string, branchId: string, deps: StrongRecheckDeps = {}): Promise<number> {
  const [st] = await db
    .select({ reportId: s.asilposDayEnds.reportId, autoValues: s.asilposDayEnds.autoValues, photoCheck: s.asilposDayEnds.photoCheck })
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)))
    .limit(1);
  const state = st?.photoCheck?.state;
  if (!st?.reportId || !st.autoValues || (state !== "fark" && state !== "okunamadi" && state !== "uyumlu")) return 0;
  // Uyumlu günde yalnız Z izi olan banka fişi okunuşu (öteki fotoğraflara bakılmaz)
  const quiet = state === "uyumlu";
  if (!aiConfigured()) return 0;
  const settings = await loadAiSettings();
  if (!settings.enabled) return 0;
  const strong = settings.photoModels.strong;
  let tried = 0;
  for (const photoId of await dayPhotoIds(db, st.reportId)) {
    if (deps.deadlineAt !== undefined && deps.deadlineAt - Date.now() < STRONG_TIMEOUTS.totalMs + AFTER_STRONG_MS) break;
    const prev = await previousReads(db, photoId, strong);
    if (!prev.reading || prev.model === strong || prev.strongTried) continue;
    if (quiet && !slipWithZTraces(prev.reading)) continue;
    const photo = await getPhoto(photoId);
    if (!photo) continue;
    const file = await (deps.read ?? readPhoto)(photoId).catch(() => null);
    if (!file) continue;
    const r = await readAsilposDayPhoto(db, { photoId, bytes: file.bytes, contentType: file.contentType as AiImageType, day: date, userId: photo.createdBy, branchId }, deps.client ? { client: deps.client } : {});
    if (r?.steps.includes("strong")) tried++;
  }
  return tried;
}
