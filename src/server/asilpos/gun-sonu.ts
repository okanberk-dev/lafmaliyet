import "server-only";

import { and, asc, desc, eq, gt, gte, inArray, isNull, like, lt, lte, or, sql } from "drizzle-orm";

import { businessDate, changesText, computeCash, mobileMoneyOf, revisionChanges, revisionDataOf } from "@/lib/cash-report";
import { cashDaySubject } from "@/lib/cash-requests";
import { cashOutNoteOf, cashOutsTotal, type CashOutKind } from "@/lib/cash-outs";
import { bankPosHash, renderPavoMail } from "@/lib/asilpos/bank-pos";
import { bankPosSchema, posDaySchema, posZSchema, type BankPos, type PosIadeler, type PosIkram, type PosOffDevice, type PosOkc, type PosPayment } from "@/lib/asilpos/day";
import { asilposPhotoNeed, type AsilposPhotoCheck } from "@/lib/asilpos/foto";
import { asilposDayDetail, type AsilposDayDetail } from "@/lib/asilpos/gun-ayrinti";
import { iadelerOf, iadelerOkunamadiOf } from "@/lib/asilpos/iadeler";
import { IADE_NAKIT_ETIKETI, iadeNakdi } from "@/lib/asilpos/prefill";
import {
  AUTO_FIELDS,
  autoMissing,
  autoValuesOf,
  autoValuesOfReport,
  catchUpOrder,
  compareDays,
  dayEndPending,
  dayEndSubjectMarks,
  dayEndSubjectNoCount,
  dayHash,
  humanDeviceFill,
  ASILPOS_AUTO_BY,
  mergeAuto,
  notifyKeys,
  photoCheckHash,
  photoCheckHashLegacy,
  photoMailFresh,
  photoMailNeeded,
  renderDayEnd,
  renderPhotoMail,
  renderStaffDayEnd,
  type AutoValues,
  type ReportState,
} from "@/lib/asilpos/gun-sonu";
import { sistemYazari } from "@/lib/asilpos/otomatik-not";
import { BILDIRIM_ONEKI, RESEND_ONEKI } from "@/lib/asilpos/eski-adlar";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { epostaMarkasi, markaliGonderen } from "@/lib/eposta-marka";
import { emailKey } from "@/lib/notify-recipients";
import { DELETED_REPORT_DAYS } from "@/lib/photo-rules";
import { subeDili, type Dil } from "@/lib/dil";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { paraBicimi, type ParaBicimi } from "@/lib/format";
import { addDays, longDateTR } from "@/lib/reminders";
import { reportTextSections } from "@/server/cash/report-email";
import { adoptPendingDayPhotos, lockCashReport, lockLateDay, okcServerColumns, type CashTx } from "@/server/cash/report-store";
import { onNextReport, onReportSaved } from "@/server/closed-days";
import { loadCashSettings } from "@/server/data/cash-reports";
import { schema as s, type DB } from "@/server/db";
import { loadPosTills, switchDayOf } from "@/server/pos/tills";
import { capped } from "@/server/jobs/capped";
import { APP_URL } from "@/server/notify/digest-template";
import { DIL_ONEKI, dileGoreGonder, dilleriIsaretle, isaretliler } from "@/server/notify/dile-gore";
import { activeDigestRecipients, sendableRecipients } from "@/server/notify/recipients";
import { isEmailConfigured, resolveFrom, type SendOptions } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";
import { readUnreadDayPhotos, strongRecheckDayPhotos, type StrongRecheckDeps } from "@/server/photo-read/asilpos";
import { fetchTillOnlineRow } from "@/server/site-sales/sync";
import { supersede } from "@/server/staff-requests/core";

import { loadCardExpenseLines } from "./card-expenses";
import { applyPhotoZNo, dayPhotoIds, linkPendingPhotos, pendingPhotoCheck, photoCheckOf, photoMailParts, photoMailReads, refreshDayPhotoCheck } from "./foto";
import { kurus } from "@/lib/money";
import { mobilParaAcik } from "@/lib/branch-features";
import { turkiyeCihaziOf } from "@/lib/branch-settings/groups";
import { kutukParasi, subeParasi } from "@/lib/para";

/*
 * AsilPOS gün sonunun otomasyonu (docs/ASILPOS.md › Gün sonu otomasyonu): her AsilPOS kasasının (şubenin; çok şube)
 * gün sonu geçiş gününden itibaren gelince
 *
 * 1. Kasa raporu kendiliğinden yazılır (rapor yoksa; AsilPOS'ta sayım yoksa yazılmaz, uydurulmaz). Düzeltme gelince
 *    yalnız elle değişmemiş alanlar güncellenir. Elle girilmiş raporun Z'sine ve kasasına dokunulmaz; yalnız boş cihaz
 *    alanları (Banka POS, yazarkasa) dolar (humanDeviceFill).
 * 2. Gün sonu e-postası kasa raporu alıcılarına gider (Tuzla'nın kasa e-postası gibi; personel ve pasif hesap düşer),
 *    içerik başına bir kez; düzeltme "düzeltildi" notuyla bir kez daha. Pavo'nun sonucu beklenirken (cihaz Pavo, önceki
 *    gün de geldi) en çok PAVO_WAIT_MS beklenir: karşılaştırma aynı e-postaya girer. Başarısızsa hata kaydedilir, günlük
 *    iş yeniden dener.
 * 3. Çalışanların kısa e-postası (Kasa › Rapor alıcıları › Çalışanlar): sayım varsa "gün sonu alındı" günde bir kez,
 *    sayım yoksa "kasa sayılmadı" uyarısı günde bir kez. Sonucu notification_log'a yazılır; düşerse günlük iş yeniden dener.
 *
 * Tetik: `POST /api/pos/gun` yanıtı döndükten sonra (after(); kasa e-postayı beklemez) ve günlük iş (son 7 gün, işi bekleyen
 * gün önce ve yeniden eskiye; geçiş günü sonradan girildiyse eksik günler). Pavo'yu bekleyen gün (AsilPOS günü yeniden
 * göndermedi) beklemesi dolunca canlı yoklamadan (en çok 5 dakikada bir) ya da kontrol işinden (22:07, 22:37) biter:
 * finishWaitingDayEnds. Tuzla (ModPOS) bu yoldan hiç geçmez.
 */

/** Günlük işin geriye baktığı gün sayısı (geçiş günü sonradan girilse de en çok bu kadar eski gün işlenir) */
export const DAY_END_LOOKBACK_DAYS = 7;
/** Sürmekte olan gönderimin işareti bu kadar eskiyse bırakılmış sayılır */
const SENDING_STALE_MS = 5 * 60_000;
/**
 * Pavo'nun banka gün sonu çoğu zaman günün kapanışından bir iki dakika sonra biter ve AsilPOS günü yeniden gönderir (24
 * Kasım 2026: 58 sn). Cihaz Pavo'ysa gün sonu e-postası Pavo'nun sonucunu en çok bu kadar bekler (günün İLK gelişinden;
 * yeniden gönderim beklemeyi uzatmaz): karşılaştırma aynı e-postaya girer, yöneticiye ikinci bir Pavo e-postası gitmez.
 *
 * Bekleme hiçbir zaman sonraki bir tetiğe kalmaz (25 Kasım 2026 akşamı: AsilPOS ikinci gönderimi yapmadı, gece hiçbir tetik
 * yoktu, e-posta gitmedi): beklemeye alan gönderimin kendi after()'ı süresi içinde Pavo'nun sonucunu yoklar, gelmezse
 * e-postayı Pavo'suz gönderir (settlePavoWait); sonuç sonra gelirse kısa Pavo e-postası gider. Yeni AsilPOS ilk gövdeyi Pavo
 * bitince (ya da atlanınca) gönderir ve `bankPosPending` ile beklenip beklenmeyeceğini açıkça söyler
 */
export const PAVO_WAIT_MS = 2 * 60_000;
/** Canlı yoklamanın bekleyen gün sonuna bakma aralığı (sunucu örneği başına) */
const WAIT_POLL_GAP_MS = 5 * 60_000;

/** Gün sonu otomasyonunun seçenekleri: `noPavoWait` Pavo beklemesini bitirir (settlePavoWait'in süresi doldu) */
export type DayEndOptions = SendOptions & { noPavoWait?: boolean };

export type AutoReportResult = "written" | "updated" | "unchanged" | "human" | "no-count" | "old" | "deleted" | "skipped";
/** "waiting": Pavo'nun sonucu bekleniyor (PAVO_WAIT_MS), sonraki gönderim ya da günlük iş gönderir */
export type DayEndEmailResult = "sent" | "failed" | "off" | "same" | "busy" | "skipped" | "waiting";
/** Çalışanların kısa e-postası: "skipped" alıcı yok, gün eski ya da bu gönderimde sırası değil */
export type StaffEmailResult = "sent" | "failed" | "same" | "skipped";
/** Kısa Pavo e-postası: "included" karşılaştırma gün sonu e-postasıyla gitti; "waiting" gün sonu e-postası henüz gitmedi (onunla gider) */
export type PavoEmailResult = "sent" | "failed" | "off" | "same" | "busy" | "skipped" | "waiting";
/**
 * Fotoğraf e-postası: "skipped" fotoğraf yok ya da AsilPOS'u tutuyor; "waiting" gün sonu e-postası henüz gitmedi (fark onunla
 * gider); "same" bu karşılaştırma daha önce gitti (gün sonu e-postasıyla ya da kendisi)
 */
export type PhotoEmailResult = "sent" | "failed" | "off" | "same" | "busy" | "skipped" | "waiting";

/** Fotoğraf karşılaştırmasının gittiğinin kaydı (notification_log): içerik başına bir anahtar */
const photoMailKey = (branchId: string, date: string, check: AsilposPhotoCheck) => `${BILDIRIM_ONEKI.foto}${branchId}:${date}:${photoCheckHash(check)}`;
/** Z raporu e-postasının kaydı gönderilirken (notification_log.error): yarıda kalırsa SENDING_STALE_MS sonra devralınır */
const PHOTO_SENDING = "gönderiliyor";

interface StoredDay {
  z: ReturnType<typeof posZSchema.parse>;
  payments: PosPayment[];
  ikram: PosIkram[];
  /** Pavo karşılaştırması (gelmediyse ya da okunamıyorsa null); günün özetine (hash) girmez: geldiğinde gün sonu yinelenmez */
  bankPos: BankPos | null;
  /** Faz 2 ayrıntısı (yazarkasadan geçmeyen, iptaller, düzeltme; src/lib/asilpos/gun-ayrinti.ts); özete girmez */
  detail: AsilposDayDetail;
  /** Aynı ayrıntı alıcının dilinde (e-posta); Türkçede `detail`in kendisi */
  detailIn: (dil: Dil) => AsilposDayDetail;
  /** Gün sonu tam: yazarkasanın cihaz belgeleri ve yazarkasadan geçmeyen (raporun yazarkasa alanları ve Banka POS) */
  okc: PosOkc | null;
  offDevice: PosOffDevice | null;
  /** Önceki gün iadeleri (KP-17a, mağaza kasası); kafede ve iadesiz günde null */
  iadeler: PosIadeler | null;
  /** Kasa önceki gün iadelerini gönderdi ama okunamadı (saklı işaret; IadelerOkunamadi): nakit iade düşülemedi */
  iadelerOkunamadi: boolean;
  hash: string;
  /** Son gönderimin geldiği an */
  receivedAt: Date;
  /** Günün şubesinin para biçimi (subeParasi; P8): e-postaların tutarları bununla. Şube kütükte yoksa her tutar "—" */
  para: ParaBicimi;
  /**
   * Şubede Türkiye'nin cihazları (Pavo, ÖKC) beklenir mi: şubenin ülkesi TR (P12; AutoDevice.turkiyeCihazi). Şube
   * okunamazsa true (bugünkü davranış)
   */
  turkiyeCihazi: boolean;
  /** Şubede mobil para açık mı (mobilParaAcik; P12): otomatik raporun mobil parası ödemelerden dolar */
  mobilPara: boolean;
}

async function loadStoredDay(db: DB | CashTx, date: string, branchId: string): Promise<StoredDay | null> {
  const [row] = await db
    .select({
      z: s.posDayReports.z,
      payments: s.posDayReports.payments,
      ikram: s.posDayReports.ikram,
      bankPos: s.posDayReports.bankPos,
      offDevice: s.posDayReports.offDevice,
      refunds: s.posDayReports.refunds,
      iptal: s.posDayReports.iptal,
      revision: s.posDayReports.revision,
      correction: s.posDayReports.correction,
      cashMoves: s.posDayReports.cashMoves,
      companyCardExpenses: s.posDayReports.companyCardExpenses,
      okc: s.posDayReports.okc,
      collections: s.posDayReports.collections,
      shiftCounts: s.posDayReports.shiftCounts,
      discountLines: s.posDayReports.discountLines,
      iadeler: s.posDayReports.iadeler,
      receivedAt: s.posDayReports.receivedAt,
      currency: s.branches.currency,
      // Cihaz ve mobil para ayrımı (P12): şubenin ülkesi ve özellikleri
      branchId: s.branches.id,
      kind: s.branches.kind,
      active: s.branches.active,
      features: s.branches.features,
      businessType: s.branches.businessType,
      sector: s.branches.sector,
      country: s.branches.country,
    })
    .from(s.posDayReports)
    .leftJoin(s.branches, eq(s.branches.id, s.posDayReports.branchId))
    .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, branchId)))
    .limit(1);
  if (!row) return null;
  // Sessizce Türk lirası değil: şube yoksa tutarlar "—"
  const para = row.currency === null ? paraBicimi(null) : subeParasi({ currency: row.currency });
  const z = posZSchema.safeParse(row.z);
  if (!z.success) return null;
  const bankPos = row.bankPos ? bankPosSchema.safeParse(row.bankPos) : null;
  // Saklanan Faz 2 alanları aynı şemayla (bozuk ya da yoksa yok sayılır)
  const sh = posDaySchema.shape;
  const offDevice = row.offDevice ? (sh.offDevice.parse(row.offDevice) ?? null) : null;
  const okc = row.okc ? (sh.okc.parse(row.okc) ?? null) : null;
  const iadeler = iadelerOf(row.iadeler);
  const girdi: Parameters<typeof asilposDayDetail>[0] = {
    z: z.data,
    offDevice: offDevice ?? undefined,
    refunds: row.refunds ? sh.refunds.parse(row.refunds) : undefined,
    iptal: row.iptal ? sh.iptal.parse(row.iptal) : undefined,
    revision: row.revision ?? undefined,
    correction: row.correction ? sh.correction.parse(row.correction) : undefined,
    cashMoves: row.cashMoves ? sh.cashMoves.parse(row.cashMoves) : undefined,
    // Şirket kartı (kasa hareketlerinden ayrı): saklı liste ve Aylık harcamalar'daki kayıtlar
    companyCard: await loadCardExpenseLines(db, date, branchId, row.companyCardExpenses ? sh.companyCardExpenses.parse(row.companyCardExpenses) : undefined),
    okc: okc ?? undefined,
    collections: row.collections ? sh.collections.parse(row.collections) : undefined,
    shiftCounts: row.shiftCounts ? sh.shiftCounts.parse(row.shiftCounts) : undefined,
    discountLines: row.discountLines ? sh.discountLines.parse(row.discountLines) : undefined,
    iadeler: iadeler ?? undefined,
    ...(turkiyeCihaziOf(row.country) ? {} : { turkiyeCihazi: false }),
  };
  const detail = asilposDayDetail(girdi, para);
  return {
    z: z.data,
    payments: row.payments ?? [],
    ikram: row.ikram ?? [],
    bankPos: bankPos?.success ? bankPos.data : null,
    detail,
    detailIn: (dil) => (dil === "tr" ? detail : asilposDayDetail(girdi, paraDilde(para, dil), dil, "gonderi")),
    okc,
    offDevice,
    iadeler,
    iadelerOkunamadi: iadelerOkunamadiOf(row.iadeler) !== null,
    hash: dayHash({ z: row.z, payments: row.payments, ikram: row.ikram, iadeler: row.iadeler }),
    para,
    receivedAt: row.receivedAt,
    turkiyeCihazi: turkiyeCihaziOf(row.country),
    mobilPara:
      row.branchId !== null && row.kind !== null && row.active !== null
        ? mobilParaAcik({ id: row.branchId, kind: row.kind, active: row.active, features: row.features, businessType: row.businessType, sector: row.sector, country: row.country, currency: row.currency })
        : false,
  };
}

/**
 * Günün AsilPOS'tan ilk gelişi (aynı Z'nin sürüm geçmişindeki en eski gönderim; yoksa son gelişi) ve son gövdenin Pavo
 * beklentisi (`bankPosPending`; eski AsilPOS göndermez)
 */
async function dayArrival(db: DB, date: string, branchId: string, day: StoredDay): Promise<{ firstAt: Date; pending: boolean | undefined }> {
  const [first] = await db
    .select({ at: sql<Date | string>`min(${s.posDayRevisions.receivedAt})` })
    .from(s.posDayRevisions)
    .where(and(eq(s.posDayRevisions.date, date), eq(s.posDayRevisions.branchId, branchId), eq(s.posDayRevisions.zNo, day.z.zNo)));
  const [last] = await db
    .select({ body: s.posDayRevisions.body })
    .from(s.posDayRevisions)
    .where(and(eq(s.posDayRevisions.date, date), eq(s.posDayRevisions.branchId, branchId)))
    .orderBy(desc(s.posDayRevisions.id))
    .limit(1);
  const firstAt = first?.at ? new Date(first.at) : day.receivedAt;
  const pending = (last?.body as { bankPosPending?: unknown } | undefined)?.bankPosPending;
  return { firstAt: firstAt.getTime() < day.receivedAt.getTime() ? firstAt : day.receivedAt, pending: typeof pending === "boolean" ? pending : undefined };
}

/**
 * Gün sonu e-postası Pavo'nun sonucunu mu bekler: sonuç henüz yok, günün yazarkasası Pavo ve gün ilk gelişinden bu yana
 * PAVO_WAIT_MS geçmedi. AsilPOS `bankPosPending` gönderdiyse ona uyulur (false: banka gün sonu başlamayacak ya da bitti,
 * beklenmez); göndermediyse (eski AsilPOS) şubenin önceki AsilPOS gününde Pavo sonucu varsa beklenir (otomatik banka gün
 * sonu açık; kapalıysa beklemek boşuna)
 */
async function waitsForPavo(db: DB, date: string, branchId: string, day: StoredDay, now: Date): Promise<boolean> {
  if (day.bankPos || day.okc?.provider !== "pavo") return false;
  const arrival = await dayArrival(db, date, branchId, day);
  if (arrival.pending === false || now.getTime() - arrival.firstAt.getTime() >= PAVO_WAIT_MS) return false;
  if (arrival.pending === true) return true;
  const [prev] = await db
    .select({ bankPos: s.posDayReports.bankPos })
    .from(s.posDayReports)
    .where(and(eq(s.posDayReports.branchId, branchId), lt(s.posDayReports.date, date)))
    .orderBy(desc(s.posDayReports.date))
    .limit(1);
  return Boolean(prev?.bankPos);
}

/**
 * Gün bu kasanın sayılan AsilPOS günü mü: şubenin kasası AsilPOS, geçiş günü seçili ve gün ondan önce değil (çok şube: her
 * kasanın kendi geçiş günü). Bu dosyanın her işi tek bir kasanın (şubenin) günüdür
 */
export async function isCountedAsilposDay(db: DB, date: string, branchId: string): Promise<boolean> {
  return isAsilposDay(date, await switchDayOf(branchId, db));
}

async function ensureState(tx: CashTx, date: string, branchId: string) {
  await tx.insert(s.asilposDayEnds).values({ date, branchId }).onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)))
    .for("update")
    .limit(1);
  return row;
}

/** Bu sunucu sürecinde kasa (şube) başına sıranın sonu */
const kasaSirasi = new Map<string, Promise<unknown>>();

/**
 * Kasanın sırasında en uzun bekleme ve raporun tek sorgusunun en uzun süresi. Olağan gün bir saniyenin altında yazılır; sınırsız
 * sırada takılan tek gün (kilidi bırakmayan işlem, yanıt vermeyen bağlantı) o kasanın sonraki bütün günlerini de durdururdu.
 * Sınırda düşen günü sabah işi tamamlar
 */
const KASA_SIRASI_SINIRI_MS = 20_000;

/**
 * Kasanın günlerini bu süreçte birer birer yazar: sırası gelmeyen gün işlem açmaz, yani havuzdan bağlantı almaz. Yoksa art
 * arda gelen günler `kasa-zinciri` kilidini bağlantılarını tutarak beklerdi; 5 bağlantılı havuz dolar, o sunucudaki her istek
 * dururdu. Başka sunucuların günleriyle sırayı veritabanındaki kilit tutar (süreç başına en çok bir bağlantı bekler). Düşen
 * gün sonrakini durdurmaz
 */
function kasaSirasinda<T>(branchId: string, sinirMs: number, is: () => Promise<T>): Promise<T> {
  const onceki = (kasaSirasi.get(branchId) ?? Promise.resolve()).then(
    () => {},
    () => {},
  );
  // Sınır günün sırası gelene kadarki bütün beklemenindir: öndeki takılırsa sıra veritabanındaki kilitte sürer
  const benim = capped(onceki, sinirMs, undefined).then(is);
  kasaSirasi.set(branchId, benim);
  const bitti = () => {
    if (kasaSirasi.get(branchId) === benim) kasaSirasi.delete(branchId);
  };
  benim.then(bitti, bitti);
  return benim;
}

/**
 * Kasa raporunu AsilPOS'un gün sonundan yazar ya da günceller (tek işlem; geç raporun ve raporun kilidi altında).
 * Rapor yoksa ve AsilPOS'ta sayım varsa yeni rapor (gönderen "AsilPOS (otomatik)", ASILPOS_AUTO_BY); rapor bu otomasyonunsa elle
 * değişmemiş alanlar düzeltmeyle güncellenir (önceki sürüm geçmişe); başka biri girdiyse ("human") Z'ye, kasaya ve nota
 * dokunulmaz, yalnız boş cihaz alanları (Banka POS, yazarkasa) dolar (fillHumanDevice). `yalnizDevir`: önceki gün sonradan
 * geldi, yalnız devir karşılaştırması yenilenecek (sonrakiDevriDuzelt); kişinin dokunduğu rapora hiç dokunulmaz. Sabah
 * işinde kişinin dokunduğu raporun günü aynı içerikteyse yalnız notu yenilenir, gönderen kalır; yeni içerik geldiyse kişinin
 * düzeltmediği alanlar güncellenir ve gönderen AsilPOS olur (kişinin sürümü geçmişte).
 */
export async function writeAutoReport(db: DB, date: string, branchId: string, now = new Date(), opts: { yalnizDevir?: boolean; sinirMs?: number } = {}): Promise<AutoReportResult> {
  if (!(await isCountedAsilposDay(db, date, branchId))) return "skipped";
  return kasaSirasinda(branchId, opts.sinirMs ?? KASA_SIRASI_SINIRI_MS, () => raporuYaz(db, date, branchId, now, opts));
}

/** writeAutoReport'un işlemi. İçindeki her okuma `tx` ile: kilidi tutan işlem havuzdan ikinci bağlantı istemez (tests/gun-sonu-havuz-db.test.ts) */
function raporuYaz(db: DB, date: string, branchId: string, now: Date, opts: { yalnizDevir?: boolean; sinirMs?: number }): Promise<AutoReportResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql.raw(`set local statement_timeout = '${Math.trunc(opts.sinirMs ?? KASA_SIRASI_SINIRI_MS)}ms'`));
    // Kasanın zinciri: aynı kasanın iki günü sırayla yazılır. Panel açılınca kasa bekleyen günleri art arda gönderir; aynı anda
    // yazılan iki gün birbirini görmez, sonrakinin notu yanlış güne bakardı
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`kasa-zinciri:${branchId}`}))`);
    await lockLateDay(tx, date, branchId);
    const day = await loadStoredDay(tx, date, branchId);
    if (!day) return "skipped";
    const state = await ensureState(tx, date, branchId);
    const prev = await lockCashReport(tx, date, branchId);
    if (opts.yalnizDevir && (!prev || state.reportId !== prev.id || !state.autoValues || (await kisiDokundu(tx, prev)))) return "human";
    const device = { bankPos: day.bankPos, okc: day.okc, offDevice: day.offDevice, turkiyeCihazi: day.turkiyeCihazi };
    const outs = await tx
      .select({ kind: s.cashOuts.kind, amount: s.cashOuts.amount, store: s.cashOuts.store, description: s.cashOuts.description })
      .from(s.cashOuts)
      .where(and(eq(s.cashOuts.date, date), eq(s.cashOuts.branchId, branchId)));
    const lines = outs.map((o) => ({ ...o, kind: o.kind as CashOutKind }));
    const [before] = await tx
      .select({ date: s.cashReports.date, counted: s.cashReports.countedCash, handed: s.cashReports.handedOver })
      .from(s.cashReports)
      .where(and(lt(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
      .orderBy(desc(s.cashReports.date))
      .limit(1);
    const carry = before ? { date: before.date, amount: kurus(before.counted - before.handed) } : null;
    // Önceki gün nakit iadesi (KP-17a): gün içinde çıkanın satırı, "Neye çıktı" notunun sonunda (kasanın metni gibi)
    const iade = iadeNakdi(day.iadeler);
    const noteLines = iade > 0 ? [...lines, { kind: "harcama" as const, amount: iade, store: null, description: IADE_NAKIT_ETIKETI }] : lines;
    // Notun tutarları (açılış farkı, kasa zinciri) günün şubesinin para biriminde (P12; Türkiye'de bugünkü Türk lirası
    // işlevleri); mobil para yalnız şubede açıkken ödemelerden (autoMobileOf)
    const next = autoValuesOf(date, day.z, { count: lines.length, total: cashOutsTotal(lines), note: cashOutNoteOf(noteLines) }, carry, day.para, device, iade, day.iadelerOkunamadi, day.mobilPara ? day.payments : null);
    // Eksikler: cihaz boşlukları ve (otomatik rapor varken) gün sonu fotoğrafı; rapor yokken fotoğraf beklemede sayılır
    const missingFor = (attached: number | null, check: typeof state.photoCheck = null) =>
      attached === null ? autoMissing(day.z, device) : autoMissing(day.z, device, { attached, check });
    const setState = (patch: Partial<typeof s.asilposDayEnds.$inferInsert>) =>
      tx
        .update(s.asilposDayEnds)
        .set({ dayHash: day.hash, missing: missingFor(null), updatedAt: now, ...patch })
        .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));

    // Otomatik rapor yönetici tarafından silindiyse yeniden yazılmaz. Rapor adımı yine de bu içeriği işledi (day_hash): silinen
    // günün sonradan gelen düzeltmesi sabah işinde her gün "işi bekleyen" sayılmasın (dayEndPending; yoksa öne geçip süreyi
    // yer, süre yetmezse adım boşuna hata verir)
    if (!prev && state.autoValues) {
      if (state.dayHash !== day.hash) {
        await tx
          .update(s.asilposDayEnds)
          .set({ dayHash: day.hash, updatedAt: now })
          .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
      }
      return "deleted";
    }
    if (!prev) {
      if (next.countedCash === null) {
        await setState({ reportId: null, autoValues: null });
        return "no-count";
      }
      // Geçiş günü çok sonradan girildiyse eski günlere rapor yazılmaz (geç rapor yöneticinin işi)
      if (date < addDays(businessDate(now), -DAY_END_LOOKBACK_DAYS)) {
        await setState({});
        return "old";
      }
      const values = toColumns(next);
      let [row] = await tx
        .insert(s.cashReports)
        .values({
          date,
          branchId,
          ...values,
          cashDiff: computeCash(values).cashDiff,
          submittedBy: null,
          submittedByName: ASILPOS_AUTO_BY,
          countedBy: null,
          countedByName: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      await onReportSaved(tx, date, now, branchId);
      await onNextReport(tx, row, now);
      await supersede(tx, { kinds: ["kasa-gec"], subject: cashDaySubject(date, branchId) }, "AsilPOS gün sonundan rapor yazıldı", now, DELETED_REPORT_DAYS);
      await tx.insert(s.activityLog).values({ userName: ASILPOS_AUTO_BY, userId: null, action: "Kasa raporu (AsilPOS otomatik)", detail: `${longDateTR(date)}: Z ${day.z.zNo}`, branchId });
      // Rapor yokken (sayım yok) eklenen gün sonu fotoğrafları şimdi bağlanır; yazarkasa alanları geldiyse sunucu sütunları
      row = (await linkPendingPhotos(tx, row, state.pendingPhotos, now)).row;
      if (row.okcZNo && row.okcTotal !== null) row = await serverColumns(tx, row);
      const check = await photoCheckOf(tx, row, { ...device, z: day.z }, now);
      await setState({ reportId: row.id, autoValues: next, pendingPhotos: [], photoCheck: check, missing: missingFor((await dayPhotoIds(tx, row.id)).length, check) });
      // AsilPOS yazarkasa Z no'su göndermediyse bekleyen fotoğrafta (Pavo'nun detaylı Z'si) okunan
      await applyPhotoZNo(tx, row, check, now);
      return "written";
    }

    if (state.reportId !== prev.id || !state.autoValues) {
      // Sayım yokken bekleyen gün sonu fotoğrafları elle girilen rapora bağlanır (yoksa sahipsiz kalırdı)
      if (state.pendingPhotos.length && (await adoptPendingDayPhotos(tx, prev, now)) > 0) await serverColumns(tx, prev);
      // Elle girilmiş rapor (yönetici gün sonundan önce ya da sayımsız günde girdi): Z'ye ve kasaya dokunulmaz, yalnız boş
      // cihaz alanları AsilPOS'tan dolar (bulgu 6); elle girilen alan ezilmez
      await fillHumanDevice(tx, (await lockCashReport(tx, date, branchId)) ?? prev, next, now, day.para);
      await setState({ autoValues: null, missing: [] });
      return "human";
    }
    // Mobil para (P12) raporun kayıtlı değeriyle karşılaştırılır; Türkiye'de anahtar yok (birleştirme bugünkü gibi)
    const current: AutoValues = "mobileMoney" in next ? { ...autoValuesOfReport(prev), mobileMoney: mobileMoneyOf(prev) } : autoValuesOfReport(prev);
    const merged = mergeAuto(current, state.autoValues as AutoValues, next);
    const attached = (await dayPhotoIds(tx, prev.id)).length;
    // Kişinin kaydettiği ya da düzelttiği rapor aynı içerikle yeniden yazılmaz (sabah işi): önceki günün raporu değiştiyse
    // yalnız not yenilenir. Sürüm açılmaz, gönderen ve gönderim anı kalır: kişinin yapmadığı düzeltme onun adına görünmez
    const yalnizNot = state.dayHash === day.hash && merged.changed.length === 1 && merged.changed[0] === "note" && (await kisiDokundu(tx, prev));
    if (!merged.changed.length || yalnizNot) {
      let row = prev;
      if (yalnizNot) {
        [row] = await tx.update(s.cashReports).set({ note: toColumns(merged.values).note }).where(eq(s.cashReports.id, prev.id)).returning();
        await tx.insert(s.activityLog).values({ userName: ASILPOS_AUTO_BY, userId: null, action: "Kasa raporu güncellendi (AsilPOS otomatik)", detail: `${longDateTR(date)}: raporun notu yenilendi (rakamlar ve gönderen aynı)`, branchId: prev.branchId });
      }
      // Pavo sonucu geldi ama rakam aynı (ya da elle düzeltildi): karşılaştırma yine yenilenir (Pavo'nun batch'leri)
      const check = await photoCheckOf(tx, row, { ...device, z: day.z }, now);
      await setState({ autoValues: merged.auto, photoCheck: check, missing: missingFor(attached, check) });
      await applyPhotoZNo(tx, row, check, now);
      return "unchanged";
    }
    await tx.insert(s.cashReportRevisions).values({
      reportId: prev.id,
      date: prev.date,
      revision: prev.revision,
      data: revisionDataOf(prev),
      submittedBy: prev.submittedBy,
      submittedByName: prev.submittedByName,
      submittedAt: prev.updatedAt,
    });
    const values = toColumns(merged.values);
    const fields = { ...prev, ...values };
    let [row] = await tx
      .update(s.cashReports)
      .set({ ...values, cashDiff: computeCash(fields).cashDiff, revision: prev.revision + 1, submittedBy: null, submittedByName: ASILPOS_AUTO_BY, emailStatus: null, emailError: null, updatedAt: now })
      .where(eq(s.cashReports.id, prev.id))
      .returning();
    // Yazarkasa Z no'su ya da günlük toplamı değiştiyse sunucu sütunları (kümülatif, yazarkasa dışı) formun kaydındaki gibi
    // yeniden hesaplanır
    if ((prev.okcZNo ?? null) !== (row.okcZNo ?? null) || (prev.okcTotal ?? null) !== (row.okcTotal ?? null)) row = await serverColumns(tx, row);
    const changes = revisionChanges(revisionDataOf(prev), revisionDataOf(row), day.para);
    await tx.insert(s.activityLog).values({
      userName: ASILPOS_AUTO_BY,
      userId: null,
      action: "Kasa raporu güncellendi (AsilPOS otomatik)",
      detail: `${longDateTR(date)}: ${changesText(changes)}${merged.kept.length ? ` · elle düzeltilen korundu: ${merged.kept.length} alan` : ""}`,
      branchId: row.branchId,
    });
    const check = await photoCheckOf(tx, row, { ...device, z: day.z }, now);
    await setState({ autoValues: merged.auto, photoCheck: check, missing: missingFor(attached, check) });
    await applyPhotoZNo(tx, row, check, now);
    return "updated";
  });
}

/** Rapora bir kişi dokundu mu: göndereni ya da önceki sürümlerinden birinin göndereni AsilPOS'un kendisi değil */
async function kisiDokundu(tx: CashTx, rep: typeof s.cashReports.$inferSelect): Promise<boolean> {
  const kisi = (r: { by: number | null; name: string }) => r.by !== null || !sistemYazari(r.name);
  if (kisi({ by: rep.submittedBy, name: rep.submittedByName })) return true;
  const onceki = await tx
    .select({ by: s.cashReportRevisions.submittedBy, name: s.cashReportRevisions.submittedByName })
    .from(s.cashReportRevisions)
    .where(eq(s.cashReportRevisions.reportId, rep.id));
  return onceki.some(kisi);
}

/**
 * Eksik gün sonradan gelince (panel kapalıydı, kasa günleri sırası karışık gönderdi) kasanın hemen sonraki raporu yeniden
 * hesaplanır: açılışı yanlış önceki günle karşılaştırılmıştı, notu öyle diyordu. Yalnız otomatik ve kişinin dokunmadığı rapor
 * (kisiDokundu); e-posta gitmez (giden e-posta gittiği gibi kalır). Zincir yalnız önceki raporun sayım ve teslimine baktığı için
 * daha sonraki raporlar etkilenmez. Bugünün gününden sonra rapor olamaz: her günkü gün sonunda hiçbir şey okunmaz
 */
async function sonrakiDevriDuzelt(db: DB, date: string, branchId: string, now: Date): Promise<void> {
  if (date >= businessDate(now)) return;
  const [sonraki] = await db
    .select({ date: s.cashReports.date })
    .from(s.cashReports)
    .where(and(gt(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .orderBy(asc(s.cashReports.date))
    .limit(1);
  if (sonraki) await writeAutoReport(db, sonraki.date, branchId, now, { yalnizDevir: true });
}

/**
 * Elle girilmiş raporun boş cihaz alanlarını AsilPOS'un gün sonundan doldurur (humanDeviceFill; bulgu 6). Önceki sürüm
 * geçmişe, işlem geçmişine "AsilPOS (otomatik)" adına satır. Gönderen ve sayan değişmez (inceleme, 25 Kasım 2026): Z, kasa
 * ve not elle girenindir; rapor listesi, kart başlığı ve e-posta gönderen olarak onu gösterir. Z, kasa ve not değişmez; e-postanın durumu kalır (rapor yeniden e-postalanmaz, gün sonu e-postası cihazları
 * zaten söyler). Yazarkasa alanları dolduysa sunucu sütunları formun kaydındaki gibi hesaplanır. Yazılacak yoksa hiçbir
 * şey yazılmaz
 */
async function fillHumanDevice(tx: CashTx, prev: typeof s.cashReports.$inferSelect, next: AutoValues, now: Date, para: ParaBicimi): Promise<void> {
  const fill = humanDeviceFill(prev, next);
  if (!Object.keys(fill).length) return;
  await tx.insert(s.cashReportRevisions).values({
    reportId: prev.id,
    date: prev.date,
    revision: prev.revision,
    data: revisionDataOf(prev),
    submittedBy: prev.submittedBy,
    submittedByName: prev.submittedByName,
    submittedAt: prev.updatedAt,
  });
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const set: Partial<typeof s.cashReports.$inferInsert> = {};
  if ("bankPos" in fill) set.bankPos = num(fill.bankPos);
  for (const f of ["okcReceipts", "okcTotal", "okcCash", "okcCard", "okcMealCard", "okcOther", "okcVatTotal"] as const) if (f in fill) set[f] = num(fill[f]);
  if ("okcZNo" in fill) set.okcZNo = typeof fill.okcZNo === "string" ? fill.okcZNo : null;
  if ("okcVat" in fill) set.okcVat = Array.isArray(fill.okcVat) && fill.okcVat.length ? fill.okcVat : null;
  let [row] = await tx
    .update(s.cashReports)
    .set({ ...set, revision: prev.revision + 1, updatedAt: now })
    .where(eq(s.cashReports.id, prev.id))
    .returning();
  if (row.okcZNo && row.okcTotal !== null && ((prev.okcZNo ?? null) !== row.okcZNo || (prev.okcTotal ?? null) !== row.okcTotal)) row = await serverColumns(tx, row);
  const changes = revisionChanges(revisionDataOf(prev), revisionDataOf(row), para);
  await tx.insert(s.activityLog).values({
    userName: ASILPOS_AUTO_BY,
    userId: null,
    action: "Kasa raporu güncellendi (AsilPOS otomatik)",
    detail: `${longDateTR(prev.date)}: elle girilen rapora cihaz alanları yazıldı · ${changesText(changes)}`,
    branchId: prev.branchId,
  });
}

/** Sunucu sütunları (kümülatif, yazarkasa dışı tahsilat; report-store okcServerColumns): değiştiyse yazılır */
async function serverColumns(tx: CashTx, row: typeof s.cashReports.$inferSelect): Promise<typeof s.cashReports.$inferSelect> {
  const server = await okcServerColumns(tx, row);
  if (server.okcCumTotal === row.okcCumTotal && server.okcCumVat === row.okcCumVat && server.okcOutside === row.okcOutside) return row;
  const [next] = await tx.update(s.cashReports).set(server).where(eq(s.cashReports.id, row.id)).returning();
  return next;
}

/** Otomatik değerler → rapor sütunları (sayısal sütunlarda boş 0 değil: çağıran sayımı olmayan raporu yazmaz) */
function toColumns(v: AutoValues) {
  const num = (f: (typeof AUTO_FIELDS)[number]) => (typeof v[f] === "number" ? (v[f] as number) : 0);
  const opt = (f: (typeof AUTO_FIELDS)[number]) => (typeof v[f] === "number" ? (v[f] as number) : null);
  const text = (f: (typeof AUTO_FIELDS)[number]) => (typeof v[f] === "string" ? (v[f] as string) : null);
  // Gün sonu tam: Banka POS (Pavo) ve yazarkasa alanları (AsilPOS'un cihaz belgeleri); cihaz rakamı yoksa boş
  const vat = Array.isArray(v.okcVat) && v.okcVat.length ? v.okcVat : null;
  return {
    bankPos: opt("bankPos"),
    okcReceipts: opt("okcReceipts"),
    okcTotal: opt("okcTotal"),
    okcCash: opt("okcCash"),
    okcCard: opt("okcCard"),
    okcMealCard: opt("okcMealCard"),
    okcOther: opt("okcOther"),
    okcVat: vat,
    okcVatTotal: opt("okcVatTotal"),
    zNo: text("zNo"),
    okcZNo: text("okcZNo"),
    receipts: opt("receipts"),
    zTotal: num("zTotal"),
    cash: num("cash"),
    card: num("card"),
    mealCard: num("mealCard"),
    online: num("online"),
    other: num("other"),
    offRevenue: opt("offRevenue"),
    discounts: opt("discounts"),
    openingCash: num("openingCash"),
    cashIn: num("cashIn"),
    cashOut: num("cashOut"),
    cashOutNote: text("cashOutNote"),
    countedCash: num("countedCash"),
    handedOver: num("handedOver"),
    note: text("note"),
    // Mobil para (P12) yalnız şubede açıkken (anahtar varsa); 0 boş yazılır (kasa formunun kuralı, withMobileOf)
    ...("mobileMoney" in v ? { mobileMoney: typeof v.mobileMoney === "number" && v.mobileMoney > 0 ? v.mobileMoney : null } : {}),
  };
}

/**
 * Günün satışı (Z toplamı): AsilPOS gününde (geçiş günü ve sonrası) AsilPOS gün sonu, yoksa şubenin kasa raporu. Geçiş
 * gününden önceki gün ModPOS günüdür: o güne AsilPOS'tan gelmiş kayıt (deneme günü) sayılmaz, kasa raporu okunur.
 * `switchDay`: şubenin geçiş günü (branchSwitchDay), çağıran bir kez yükler.
 */
async function dayTotal(db: DB, date: string, branchId: string, switchDay: string | null): Promise<number | null> {
  if (isAsilposDay(date, switchDay)) {
    const [pos] = await db
      .select({ z: s.posDayReports.z })
      .from(s.posDayReports)
      .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, branchId)))
      .limit(1);
    const z = pos ? posZSchema.safeParse(pos.z) : null;
    if (z?.success) return z.data.zTotal;
  }
  const [rep] = await db
    .select({ zTotal: s.cashReports.zTotal })
    .from(s.cashReports)
    .where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .limit(1);
  return rep ? rep.zTotal : null;
}

/**
 * Gün sonu e-postasının alıcıları: gün sonunun şubesinin kasa raporu alıcıları (açıksa; şube başına ayar, "aynı"ysa
 * bağlandığı şubeninki), kasa e-postasıyla aynı (src/server/cash/report-email.ts). Sabah e-postasının adresleri girmez:
 * yalnız sabah e-postasını alan adres (ör. muhasebeci) şubelerin kasa sonucunu da ya alır ya almaz. Personel ve pasif
 * hesabın adresi düşer.
 *
 * Rapor alıcıları boş ya da kapalıysa e-posta susmasın diye o şubeye açık etkin bildirim adreslerine gider (bütün
 * şubeler ya da bu şube seçili olanlar; "Yalnız Tuzla" adresi Marina'nın gün sonunu almaz); alıcı listesi kurulunca
 * yalnız ona döner.
 */
export async function dayEndRecipients(db: DB, branchId: string): Promise<string[]> {
  const [cash, notify] = await Promise.all([loadCashSettings(branchId, db), loadNotifySettings()]);
  // E-posta bu şubenin: şubelerle sınırlı yönetici (docs/ROLLER.md) yalnız kendi şubesininkini alır
  const hedef = { subeler: [branchId] };
  const own = cash.emailEnabled ? (await sendableRecipients(db, dedupe(cash.recipients), hedef)).to : [];
  if (own.length) return own;
  if (!notify.emailEnabled) return [];
  const digest = (await activeDigestRecipients(db)).filter((r) => !r.branchIds.length || r.branchIds.includes(branchId)).map((r) => r.email);
  return (await sendableRecipients(db, dedupe(digest), hedef)).to;
}

function dedupe(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((e) => (seen.has(emailKey(e)) ? false : (seen.add(emailKey(e)), true)));
}

/** Çalışanların e-postasının türü: sayım varsa "alındı", yoksa "kasa sayılmadı" (her biri günde bir kez) */
type StaffMailKind = "alindi" | "sayim-yok";
/** Çalışan e-postasının kaydı (notification_log): şube, gün ve tür başına bir anahtar */
const staffMailKey = (branchId: string, date: string, kind: StaffMailKind) => `${BILDIRIM_ONEKI.calisan}${branchId}:${date}:${kind}`;

/**
 * Çalışanların kısa gün sonu e-postası (Kasa raporu ayarları › Çalışanlar), yöneticinin e-postasından ayrı ve sonucu
 * notification_log'da. Sayım varsa (rapor yazıldı ya da elle girildi) "gün sonu alındı", Z no ve fiş sayısı; "tutarlar"
 * açıksa ciro ve ödeme türleri. Günde bir kez: AsilPOS düzeltip yeniden gönderse de ikinci "alındı" gitmez. Sayım yoksa
 * (rapor yazılmadı) teşekkür değil, kısa bir uyarı gider: çekmeceyi AsilPOS'ta sayıp günü yeniden gönderin; o da günde bir
 * kez. Rapor ayrıntısı, kasa farkı ve karaoke ödemesi gitmez.
 *
 * Yalnız dün ve bugün (iş günü): günlük iş eski günleri işlerken personele geçmiş günün e-postası gitmez. `retryOnly`:
 * yöneticinin e-postası daha önce gitti (bu tetikte "same" ya da başka gönderim sürüyor); yalnız daha önce düşen (ok =
 * false) kayıt yeniden denenir. Başarılı kayıt ezilmez: aynı anahtarla yarışan ikinci gönderim (Resend 409) düşse de
 * ilk "gitti" kaydı kalır ve "same" döner
 */
export async function sendStaffDayEnd(db: DB, date: string, branchId: string, now = new Date(), opts?: SendOptions & { retryOnly?: boolean }): Promise<StaffEmailResult> {
  if (date < addDays(businessDate(now), -1)) return "skipped";
  const cash = await loadCashSettings(branchId, db);
  // Çalışanların adresleri personelin kendisi: yöneticinin listesindeki gibi personel adresi düşürülmez
  const to = [...new Map((cash.staffRecipients ?? []).map((e) => [emailKey(e), e])).values()];
  if (!to.length) return "skipped";
  const day = await loadStoredDay(db, date, branchId);
  if (!day) return "skipped";
  const [rep] = await db
    .select({ id: s.cashReports.id })
    .from(s.cashReports)
    .where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .limit(1);
  const kind: StaffMailKind | null = rep ? "alindi" : day.z.countedCash === null ? "sayim-yok" : null;
  if (!kind) return "skipped";
  const key = staffMailKey(branchId, date, kind);
  // Yeni önekli kayıt da okunur (notifyKeys): ikisinden biri gittiyse ikinci kez gitmez
  const prevs = await db.select({ ok: s.notificationLog.ok }).from(s.notificationLog).where(inArray(s.notificationLog.key, notifyKeys(key)));
  const prev = prevs.find((r) => r.ok) ?? prevs[0];
  if (prev?.ok) return "same";
  if (opts?.retryOnly && !prev) return "skipped";
  if (!isEmailConfigured()) return "skipped";
  const [branch] = await db.select({ name: s.branches.name, country: s.branches.country, businessType: s.branches.businessType, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  // Alıcılar şubenin çalışanları: mağazanın e-postasında L'Affogato yok
  const marka = epostaMarkasi(branch);
  // Herkese kendi dilinde: hesabı olan çalışan hesabının, hesapsız adres şubenin dilinde. Anahtar gün ve tür başına
  // sabit: aynı anda iki tetik aynı e-postayı iki kez göndermez (Resend 24 saat hatırlar)
  const { res, subject } = await dileGoreGonder(
    db,
    {
      from: markaliGonderen(resolveFrom((await loadNotifySettings()).from), marka),
      to,
      hesapsiz: subeDili(branch?.locale),
      ileti: (dil) => renderStaffDayEnd({ branchName: branch?.name ?? branchId, date, kind, z: day.z, amounts: cash.staffAmounts === true, marka, dil }, day.para),
      idempotencyKey: key.replace(/:/g, "-"),
      branchId,
    },
    opts,
  );
  await db
    .insert(s.notificationLog)
    .values({ key, channel: "email", subject, recipients: to.join(", "), ok: res.ok, error: res.ok ? null : res.error, branchId })
    .onConflictDoUpdate({
      target: s.notificationLog.key,
      set: { subject, recipients: to.join(", "), ok: res.ok, error: res.ok ? null : res.error, sentAt: new Date() },
      setWhere: eq(s.notificationLog.ok, false),
    });
  if (res.ok) return "sent";
  const logged = await db.select({ ok: s.notificationLog.ok }).from(s.notificationLog).where(inArray(s.notificationLog.key, notifyKeys(key)));
  if (logged.some((r) => r.ok)) return "same";
  console.error("[asilpos] çalışanların gün sonu e-postası gitmedi:", date, kind, res.error);
  return "failed";
}

/**
 * Günün yarım kalan gün sonu gönderimleri (dileGoreGonder'in işareti): hangi dildekilere hangi içerik, hangi (Türkçe) konuyla
 * ulaştı; en yenisi önce. İleti bütün dillerde gidince silinir (sendDayEndEmail)
 */
async function yarimGunSonlari(db: DB, date: string, branchId: string): Promise<{ id: number; dil: string; hash: string; subject: string; to: string[] }[]> {
  const log = s.notificationLog;
  const onek = `${DIL_ONEKI}${RESEND_ONEKI.gun}${branchId}-${date}-`;
  const rows = await db
    .select({ id: log.id, key: log.key, subject: log.subject, recipients: log.recipients })
    .from(log)
    .where(and(like(log.key, `${onek}%`), eq(log.ok, true)))
    .orderBy(desc(log.sentAt), desc(log.id));
  // LIKE'ta "_" her harfe uyar: önek burada kesin
  return rows
    .filter((r) => r.key.startsWith(onek))
    .map((r) => {
      const [hash, dil] = r.key.slice(onek.length).split(":");
      return { id: r.id, dil, hash, subject: r.subject ?? "", to: (r.recipients ?? "").split(", ").filter(Boolean) };
    });
}

/** Kısa Pavo e-postasının Resend anahtarı; karşılaştırmayı gün sonu e-postasıyla almış olanlar da bu anahtarla işaretlenir */
const pavoAnahtari = (branchId: string, date: string, hash: string) => `${RESEND_ONEKI.pavo}${branchId}-${date}-${hash}`;

/** Gün sonu e-postasının gün kaydından okuduğu alanlar (asilpos_day_ends) */
type DayEndMailState = Pick<typeof s.asilposDayEnds.$inferSelect, "emailCount" | "missing" | "reportId" | "photoCheck" | "pendingPhotos" | "autoValues">;

/**
 * Gün sonu e-postasının iletisi: konu, gövde, fotoğraf ekleri ve şubenin markası. Tek yer: gerçek gönderim
 * (sendDayEndEmail) ve deneme e-postası (dayEndTestMessage). `sent`: o günün e-postası bu içerikle zaten gitti, giden
 * e-postanın aynısı kurulur (`report`: o e-postanın raporu nasıl anlattığı, emailed_report; eski kayıtta null). İleti
 * istenen dilde kurulur (`ileti`); düzeltme ve "kasa sayıldı" kararı kayıttaki Türkçe konudan, o dildekilere son ulaşan
 * e-postaya göre: biri düşmüş gönderimde öncekini almış olan "düzeltildi" okur, almamış olan ilk e-postasını alır
 */
async function dayEndMessage(
  db: DB,
  o: { date: string; branchId: string; switchDay: string | null; day: StoredDay; st: DayEndMailState; report: ReportState; now: Date; sent?: { report: ReportState | null } | null },
) {
  const { date, branchId, switchDay, day, st, report, now } = o;
  const [branch] = await db.select({ name: s.branches.name, country: s.branches.country, businessType: s.branches.businessType, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  // Şubenin markası, alıcı kim olursa olsun: mağazanın raporunda L'Affogato yok (src/lib/eposta-marka.ts)
  const marka = epostaMarkasi(branch);
  const days = compareDays(date);
  const [rep, yesterday, lastWeek, online, prevState, yarimlar] = await Promise.all([
    db.select().from(s.cashReports).where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId))).limit(1),
    dayTotal(db, days.yesterday, branchId, switchDay),
    dayTotal(db, days.lastWeek, branchId, switchDay),
    fetchTillOnlineRow(date, branchId),
    db
      .select({ key: s.notificationLog.key, subject: s.notificationLog.subject })
      .from(s.notificationLog)
      .where(inArray(s.notificationLog.key, notifyKeys(`${BILDIRIM_ONEKI.gun}${branchId}:${date}`))),
    yarimGunSonlari(db, date, branchId),
  ]);
  // Önceki e-posta sayımsız günü taşıdıysa bu sayımlı ilk e-posta "kasa sayıldı"dır, düzeltme değil. Kaydın konusu son
  // başarılı gönderiminki (düşen gönderim konuyu değiştirmez, aşağıda)
  // Yeni önekli kayıt varsa onun konusu (notifyKeys sırası)
  const prevSubject = (notifyKeys(`${BILDIRIM_ONEKI.gun}${branchId}:${date}`).map((k) => prevState.find((r) => r.key === k)).find(Boolean) ?? null)?.subject;
  const isaretler = (dil: Dil): { recount: boolean; corrected: boolean } => {
    // Giden e-postanın aynısı istenirse (deneme e-postası) işaret o e-postanın konusundan: sonraki düzeltme gibi yazılmaz
    if (o.sent) return dayEndSubjectMarks(prevSubject ?? "");
    const yarim = yarimlar.find((y) => y.dil === dil);
    if (yarim?.hash === day.hash) return dayEndSubjectMarks(yarim.subject);
    const onceki = yarim ? yarim.subject : st.emailCount > 0 ? (prevSubject ?? "") : null;
    const recount = onceki !== null && dayEndSubjectNoCount(onceki) && report !== "no-count";
    return { recount, corrected: onceki !== null && !recount };
  };
  const values = rep[0] ? autoValuesOfReport(rep[0]) : null;
  // Gün sonu fotoğrafı: otomatik raporda (ya da rapor yokken bekleyen) eklenen; elle girilen raporda bölüm yok
  const auto = rep[0] && st.reportId === rep[0].id && st.autoValues;
  const photoIds = auto ? await dayPhotoIds(db, rep[0].id) : !rep[0] ? st.pendingPhotos : [];
  // Rapor yokken bekleyen fotoğraf otomatik raporun yazacağı değerlerle karşılaştırılır (fotoğraf e-postasıyla aynı)
  const photoCheck = auto ? (st.photoCheck ?? null) : !rep[0] ? await pendingPhotoCheck(db, date, branchId, photoIds, now) : null;
  // Fotoğrafta okunan ve fotoğrafın kendisi (ek): yönetici gün sonu e-postasında da görür
  const parts = photoIds.length ? await photoMailParts(db, date, photoIds, day.para) : null;
  const photo = auto || !rep[0] ? { need: asilposPhotoNeed(day), attached: photoIds.length, check: photoCheck, reads: parts?.reads ?? [] } : null;
  const ileti = async (dil: Dil) => {
    const { recount, corrected } = isaretler(dil);
    // Fotoğrafta okunanlar alıcının dilinde (Türkçesi yukarıda, fotoğraflarla birlikte okundu)
    const reads = dil === "tr" || !photoIds.length ? (parts?.reads ?? []) : (await photoMailReads(db, photoIds, day.para, dil)).reads;
    // Gövde kayıtlı raporun WhatsApp metninin bölümleriyle başlar (sahibin isteği, 5 Aralık 2026). Okunamazsa e-posta yine
    // gider: başlık, Z ve kasa AsilPOS'un gün sonundan (renderDayEnd)
    const sections = rep[0]
      ? await reportTextSections(rep[0], branch?.name ?? branchId, day.para, marka, dil).catch((e) => {
          console.error("[asilpos] gün sonu e-postasının rapor bölümleri okunamadı:", date, e instanceof Error ? e.message : e);
          return null;
        })
      : null;
    return renderDayEnd({
      branchName: branch?.name ?? branchId,
      date,
      marka,
      para: day.para,
      z: day.z,
      payments: day.payments,
      ikram: day.ikram,
      values,
      missing: st.missing ?? [],
      // Giden e-postanın cümlesi kaydından; kaydı olmayan eski e-postada düzeltme, yeniden yazılmış raporu anlatıyordu
      report: o.sent?.report ?? (o.sent && corrected && report === "auto" && (rep[0]?.revision ?? 1) > 1 ? "updated" : report),
      // Sayımsız giden günün yine sayımsız düzeltmesi de "düzeltildi" (konu ilkinden ayrılsın); yalnız ilk sayım değil
      corrected,
      recount,
      yesterday: { date: days.yesterday, zTotal: yesterday },
      lastWeek: { date: days.lastWeek, zTotal: lastWeek },
      online: online ? online.online : null,
      link: `${APP_URL}/panel/kasa?gun=${date}&sube=${encodeURIComponent(branchId)}`,
      bankPos: day.bankPos,
      okc: day.okc,
      // Türkiye'nin cihazı olmayan şubede (P12) gelmeyen Pavo ve yazarkasa e-postada boşluk diye yazılmaz
      ...(day.turkiyeCihazi ? {} : { turkiyeCihazi: false }),
      // Mobil para açık şubede (Kenya) payı Diğer'den ayrı satır
      ...(day.mobilPara ? { mobilPara: true } : {}),
      photo: photo && { ...photo, reads },
      detail: day.detailIn(dil),
      ...(day.iadeler ? { iadeler: day.iadeler } : {}),
      ...(day.iadelerOkunamadi ? { iadelerOkunamadi: true } : {}),
      sections,
      by: rep[0]?.submittedByName ?? null,
      dil,
    });
  };
  return { ileti, marka, parts, hesapsiz: subeDili(branch?.locale) };
}

/**
 * Deneme e-postası (Kasa › Rapor alıcıları) için AsilPOS'un otomatik raporunun gün sonu e-postası: gerçek e-postayla aynı
 * girdiler ve aynı kurucu (dayEndMessage). Raporu otomatik yazılmamış, sonradan bir kişinin düzelttiği (alıcılara son giden
 * o kişinin Kasa raporu e-postasıdır) ya da gün sonu saklanmamış günde null. Yalnız okur
 */
export async function dayEndTestMessage(db: DB, date: string, branchId: string, now = new Date()): Promise<Awaited<ReturnType<typeof dayEndMessage>> | null> {
  const switchDay = await switchDayOf(branchId, db);
  if (!isAsilposDay(date, switchDay)) return null;
  const report = await reportStateOf(db, date, branchId, "skipped");
  if (report !== "auto") return null;
  const [rep] = await db.select({ by: s.cashReports.submittedByName }).from(s.cashReports).where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId))).limit(1);
  if (!sistemYazari(rep?.by)) return null;
  const day = await loadStoredDay(db, date, branchId);
  const [st] = await db.select().from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId))).limit(1);
  if (!day || !st) return null;
  // E-posta raporsuz gidip rapor sonra yazıldıysa cümlesi bugünkü rapora uymaz: yalnız otomatik raporun iki hâli taşınır
  const giden = st.emailedReport === "auto" || st.emailedReport === "updated" ? st.emailedReport : null;
  return dayEndMessage(db, { date, branchId, switchDay, day, st, report, now, sent: st.emailedHash === day.hash ? { report: giden } : null });
}

/**
 * Gün sonu e-postası (içerik başına bir kez). Aynı içerik daha önce gittiyse "same"; başka bir gönderim sürüyorsa "busy";
 * Pavo'nun sonucu bekleniyorsa "waiting" (waitsForPavo). Başarısızsa hata kaydedilir; bir sonraki tetik (düzeltme ya da
 * günlük iş) yeniden dener. Sayımsız giden günün ilk sayımlı e-postası "düzeltildi" değil "kasa sayıldı" der.
 */
export async function sendDayEndEmail(db: DB, date: string, branchId: string, report: ReportState, now = new Date(), opts?: DayEndOptions): Promise<DayEndEmailResult> {
  const switchDay = await switchDayOf(branchId, db);
  if (!isAsilposDay(date, switchDay)) return "skipped";
  const day = await loadStoredDay(db, date, branchId);
  if (!day) return "skipped";
  await db.insert(s.asilposDayEnds).values({ date, branchId }).onConflictDoNothing();
  if (!opts?.noPavoWait && (await waitsForPavo(db, date, branchId, day, now))) {
    const [st] = await db.select({ emailedHash: s.asilposDayEnds.emailedHash }).from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
    if (st?.emailedHash !== day.hash) return "waiting";
  }
  // Gönderimi üstlen: içerik daha önce gitmediyse ve başka bir gönderim sürmüyorsa
  const stale = new Date(now.getTime() - SENDING_STALE_MS);
  const claimed = await db
    .update(s.asilposDayEnds)
    .set({ sendingAt: now })
    .where(
      and(
        eq(s.asilposDayEnds.date, date),
        eq(s.asilposDayEnds.branchId, branchId),
        sql`${s.asilposDayEnds.emailedHash} is distinct from ${day.hash}`,
        or(isNull(s.asilposDayEnds.sendingAt), lt(s.asilposDayEnds.sendingAt, stale)),
      ),
    )
    .returning({
      emailCount: s.asilposDayEnds.emailCount,
      missing: s.asilposDayEnds.missing,
      reportId: s.asilposDayEnds.reportId,
      photoCheck: s.asilposDayEnds.photoCheck,
      pendingPhotos: s.asilposDayEnds.pendingPhotos,
      autoValues: s.asilposDayEnds.autoValues,
    });
  if (!claimed.length) {
    const [st] = await db.select({ emailedHash: s.asilposDayEnds.emailedHash }).from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
    return st?.emailedHash === day.hash ? "same" : "busy";
  }
  const st = claimed[0];
  const finish = (patch: Partial<typeof s.asilposDayEnds.$inferInsert>) =>
    db
      .update(s.asilposDayEnds)
      .set({ sendingAt: null, updatedAt: new Date(), ...patch })
      .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
  try {
    const to = await dayEndRecipients(db, branchId);
    if (!to.length) {
      await finish({ emailError: "Alıcı yok: Kasa › Rapor alıcıları ve bildirim e-postaları boş ya da kapalı" });
      return "off";
    }
    if (!isEmailConfigured()) {
      await finish({ emailError: "E-posta kurulmamış (RESEND_API_KEY)" });
      return "failed";
    }
    const { ileti, marka, parts, hesapsiz } = await dayEndMessage(db, { date, branchId, switchDay, day, st, report, now });
    const notify = await loadNotifySettings();
    // Herkese kendi dilinde; kaydın konusu hep Türkçe (dayEndSubjectNoCount ve dayEndSubjectMarks onu okur)
    const { res, subject, gidenler } = await dileGoreGonder(
      db,
      {
        from: markaliGonderen(resolveFrom(notify.from), marka),
        to,
        hesapsiz,
        ileti,
        attachments: parts?.attachments,
        idempotencyKey: `${RESEND_ONEKI.gun}${branchId}-${date}-${day.hash}`,
        branchId,
      },
      opts,
    );
    await db
      .insert(s.notificationLog)
      .values({ key: `${BILDIRIM_ONEKI.gun}${branchId}:${date}`, channel: "email", subject, recipients: to.join(", "), ok: res.ok, error: res.ok ? null : res.error, branchId })
      // Düşen gönderim konuyu değiştirmez: konu son giden e-postanınkidir (sonraki "kasa sayıldı" kararı ona bakar)
      .onConflictDoUpdate({ target: s.notificationLog.key, set: { ...(res.ok ? { subject, recipients: to.join(", ") } : {}), ok: res.ok, error: res.ok ? null : res.error, sentAt: new Date() } });
    // Pavo karşılaştırması bu e-postayla gittiyse kısa Pavo e-postası ayrıca gitmez. Bir dil düştüyse ya da öbür dildekiler
    // e-postayı daha önce (belki karşılaştırmasız) almışsa karşılaştırma alan alan işaretlenir: kısa e-posta yalnız almayana
    let pavoTamam = Boolean(day.bankPos) && res.ok;
    if (day.bankPos) {
      const anahtar = pavoAnahtari(branchId, date, bankPosHash(day.bankPos));
      const simdi = new Set(gidenler.flatMap((g) => g.to));
      if (res.ok && simdi.size < to.length) {
        const aldi = await isaretliler(db, anahtar);
        pavoTamam = to.every((e) => simdi.has(e) || aldi.has(emailKey(e)));
      }
      if (!pavoTamam) await dilleriIsaretle(db, anahtar, gidenler, { subject, branchId });
    }
    if (!res.ok) {
      await finish({ emailError: res.error });
      return "failed";
    }
    await finish({ emailedHash: day.hash, emailedReport: report, emailCount: st.emailCount + 1, emailedAt: new Date(), emailError: null, ...(day.bankPos && pavoTamam ? { pavoEmailedHash: bankPosHash(day.bankPos) } : {}) });
    // Herkese ulaştı: yarım gönderimlerin işareti kalmaz, sonraki düzeltme kaydın konusuna bakar
    const yarimlar = await yarimGunSonlari(db, date, branchId);
    if (yarimlar.length) await db.delete(s.notificationLog).where(inArray(s.notificationLog.id, yarimlar.map((y) => y.id)));
    // Z raporu e-postası (sendPhotoEmail) ayrıca gider: sahibin isteği (25 Kasım 2026), Z tutsa da ayrı rapor
    return "sent";
  } catch (e) {
    await finish({ emailError: (e instanceof Error ? e.message : "bilinmeyen hata").slice(0, 300) }).catch(() => {});
    throw e;
  }
}

/**
 * Kısa Pavo e-postası (Pavo – AsilPOS kart karşılaştırması): Pavo sonucu gün sonundan birkaç dakika sonra aynı günün ikinci
 * gönderimiyle gelir. Gün sonu e-postası daha önce gittiyse yalnız karşılaştırma gider (fark varsa konuda "FARK VAR");
 * gitmediyse beklenir ("waiting"): karşılaştırma gün sonu e-postasının içinde gider. Aynı karşılaştırma bir kez gider.
 * Gün sonu e-postasının bir dili düştüyse karşılaştırma onu almış olanlara gider, öbürleri gün sonu e-postasıyla alır.
 * Düşerse günlük iş yeniden dener. Hata alanı gün sonu e-postasınınkine yazılmaz (yalnız bildirim kaydında).
 */
export async function sendPavoEmail(db: DB, date: string, branchId: string, now = new Date(), opts?: SendOptions): Promise<PavoEmailResult> {
  if (!isAsilposDay(date, await switchDayOf(branchId, db))) return "skipped";
  const day = await loadStoredDay(db, date, branchId);
  if (!day?.bankPos) return "skipped";
  const hash = bankPosHash(day.bankPos);
  const [st] = await db
    .select({ emailedHash: s.asilposDayEnds.emailedHash, pavoEmailedHash: s.asilposDayEnds.pavoEmailedHash })
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
  const anahtar = pavoAnahtari(branchId, date, hash);
  let yalniz: Set<string> | null = null;
  if (!st?.emailedHash) {
    const aldi = await isaretliler(db, anahtar);
    yalniz = new Set((await yarimGunSonlari(db, date, branchId)).flatMap((y) => y.to.map(emailKey)).filter((e) => !aldi.has(e)));
    if (!yalniz.size) return "waiting";
  } else if (st.pavoEmailedHash === hash) return "same";
  const stale = new Date(now.getTime() - SENDING_STALE_MS);
  const claimed = await db
    .update(s.asilposDayEnds)
    .set({ sendingAt: now })
    .where(
      and(
        eq(s.asilposDayEnds.date, date),
        eq(s.asilposDayEnds.branchId, branchId),
        sql`${s.asilposDayEnds.pavoEmailedHash} is distinct from ${hash}`,
        or(isNull(s.asilposDayEnds.sendingAt), lt(s.asilposDayEnds.sendingAt, stale)),
      ),
    )
    .returning({ date: s.asilposDayEnds.date });
  if (!claimed.length) return "busy";
  const finish = (patch: Partial<typeof s.asilposDayEnds.$inferInsert>) =>
    db
      .update(s.asilposDayEnds)
      .set({ sendingAt: null, updatedAt: new Date(), ...patch })
      .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
  try {
    const alicilar = await dayEndRecipients(db, branchId);
    if (!alicilar.length) {
      await finish({});
      return "off";
    }
    const to = yalniz ? alicilar.filter((e) => yalniz.has(emailKey(e))) : alicilar;
    if (!to.length) {
      await finish({});
      return "waiting";
    }
    if (!isEmailConfigured()) {
      await finish({});
      return "failed";
    }
    const [branch] = await db.select({ name: s.branches.name, country: s.branches.country, businessType: s.branches.businessType, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
    // Şubenin markası, alıcı kim olursa olsun: mağazanın raporunda L'Affogato yok (src/lib/eposta-marka.ts)
    const marka = epostaMarkasi(branch);
    const { bankPos } = day;
    const notify = await loadNotifySettings();
    const { res, subject, gidenler } = await dileGoreGonder(
      db,
      {
        from: markaliGonderen(resolveFrom(notify.from), marka),
        to,
        hesapsiz: subeDili(branch?.locale),
        ileti: (dil) => renderPavoMail({ branchName: branch?.name ?? branchId, date, bankPos, link: `${APP_URL}/panel/kasa?gun=${date}&sube=${encodeURIComponent(branchId)}`, marka, dil }, day.para),
        idempotencyKey: anahtar,
        branchId,
      },
      opts,
    );
    await db
      .insert(s.notificationLog)
      .values({ key: `${BILDIRIM_ONEKI.pavo}${branchId}:${date}`, channel: "email", subject, recipients: to.join(", "), ok: res.ok, error: res.ok ? null : res.error, branchId })
      .onConflictDoUpdate({ target: s.notificationLog.key, set: { subject, ok: res.ok, error: res.ok ? null : res.error, sentAt: new Date() } });
    if (!res.ok) {
      await finish({});
      return "failed";
    }
    if (yalniz) await dilleriIsaretle(db, anahtar, gidenler, { subject, branchId });
    await finish(yalniz ? {} : { pavoEmailedHash: hash });
    return "sent";
  } catch (e) {
    await finish({}).catch(() => {});
    throw e;
  }
}

/**
 * Fotoğraf e-postası (yalnız yöneticinin alıcıları). Sahibin istekleri: 24 Kasım 2026 "mail olarak vs. bilgilerde de farklı
 * olunca belirsin"; 25 Kasım 2026 "gün sonu alınca admine z raporu yükleyince mail gelmedi". Gün sonu e-postası gittikten
 * sonra eklenen her gün sonu fotoğrafı bildirilir (photoMailNeeded): durum (AsilPOS'la aynı / FARKLI / okunamadı / yönetici
 * baksın), karşılaştırma satır satır, fotoğrafta okunan rakamlar, ekleyen ve fotoğrafın kendisi (ek). Rapor yokken
 * (AsilPOS'ta sayım yok) bekleyen fotoğraf otomatik raporun yazacağı değerlerle karşılaştırılır (pendingPhotoCheck). Aynı
 * karşılaştırma bir kez gider (gün sonu e-postasıyla gittiyse de). Çalışanların kısa e-postasına fotoğraf hiç girmez.
 * Fotoğraf eklenince (attachAsilposDayPhoto, after) ve günlük işte (runAsilposDayEnd) çağrılır; düşerse günlük iş yeniden
 * dener. Elle girilmiş raporun fotoğrafı bu yoldan geçmez (raporun kendi e-postası)
 */
export async function sendPhotoEmail(db: DB, date: string, branchId: string, now = new Date(), opts?: SendOptions): Promise<PhotoEmailResult> {
  if (!isAsilposDay(date, await switchDayOf(branchId, db))) return "skipped";
  const [st] = await db
    .select({
      emailedHash: s.asilposDayEnds.emailedHash,
      photoCheck: s.asilposDayEnds.photoCheck,
      reportId: s.asilposDayEnds.reportId,
      autoValues: s.asilposDayEnds.autoValues,
      pendingPhotos: s.asilposDayEnds.pendingPhotos,
    })
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
  if (!st) return "skipped";
  const auto = Boolean(st.reportId && st.autoValues);
  // Elle girilmiş rapor (bekleyen fotoğraf o rapora bağlandı): bu yol değil
  if (!auto && st.reportId) return "skipped";
  const ids = auto ? await dayPhotoIds(db, st.reportId!) : st.pendingPhotos;
  const check = auto ? (st.photoCheck ?? null) : await pendingPhotoCheck(db, date, branchId, ids, now);
  if (!ids.length || !check) return "skipped";
  // Gün sonu e-postası henüz kimseye gitmediyse fotoğraf onunla gider
  if (!st.emailedHash && !(await yarimGunSonlari(db, date, branchId)).length) return photoMailNeeded(check, { fresh: true }) ? "waiting" : "skipped";
  const [newest] = await db.select({ at: sql<Date>`max(${s.photos.createdAt})`.mapWith((v) => new Date(v)) }).from(s.photos).where(inArray(s.photos.id, [...ids]));
  if (!photoMailNeeded(check, { fresh: photoMailFresh(newest?.at ?? null, now) })) return "skipped";
  const key = photoMailKey(branchId, date, check!);
  // Yükseltmeden önce eski özetle gitmiş aynı karşılaştırma ikinci kez gitmez
  const legacy = `${BILDIRIM_ONEKI.foto}${branchId}:${date}:${photoCheckHashLegacy(check!)}`;
  // Ad değişikliği: yeni önekli kayıtlar da (notifyKeys)
  const prior = await db
    .select({ key: s.notificationLog.key, ok: s.notificationLog.ok })
    .from(s.notificationLog)
    .where(inArray(s.notificationLog.key, [...notifyKeys(key), ...notifyKeys(legacy)]));
  if (prior.some((r) => r.ok)) return "same";
  // Kendi kaydıyla üstlenir (gün sonu / Pavo e-postasının sending_at kilidini tutmaz, onlar da bunu bekletmez): kayıt
  // yoksa açılır; düşmüş ya da yarıda kalmış (SENDING_STALE_MS) kayıt devralınır, sürmekte olan gönderim "busy"
  const stale = new Date(now.getTime() - SENDING_STALE_MS);
  const opened = await db.insert(s.notificationLog).values({ key, channel: "email", ok: false, error: PHOTO_SENDING, sentAt: now, branchId }).onConflictDoNothing().returning({ id: s.notificationLog.id });
  if (!opened.length) {
    const taken = await db
      .update(s.notificationLog)
      .set({ error: PHOTO_SENDING, sentAt: now })
      .where(and(eq(s.notificationLog.key, key), eq(s.notificationLog.ok, false), or(isNull(s.notificationLog.error), sql`${s.notificationLog.error} <> ${PHOTO_SENDING}`, lt(s.notificationLog.sentAt, stale))))
      .returning({ id: s.notificationLog.id });
    if (!taken.length) return "busy";
  }
  const done = (patch: { ok: boolean; error: string | null; subject?: string; recipients?: string }) =>
    db
      .update(s.notificationLog)
      .set({ ...patch, sentAt: new Date() })
      .where(eq(s.notificationLog.key, key));
  try {
    const to = await dayEndRecipients(db, branchId);
    if (!to.length) {
      await done({ ok: false, error: "Alıcı yok" });
      return "off";
    }
    if (!isEmailConfigured()) {
      await done({ ok: false, error: "E-posta kurulmamış (RESEND_API_KEY)" });
      return "failed";
    }
    // Şube para birimiyle okunur (okunan tutarlar; P8): kütükte yoksa tutarlar "—"
    const branches = await db.select({ id: s.branches.id, name: s.branches.name, currency: s.branches.currency, country: s.branches.country, businessType: s.branches.businessType, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
    const branch = branches[0];
    const marka = epostaMarkasi(branch);
    const para = kutukParasi(branches, branchId);
    const parts = await photoMailParts(db, date, ids, para);
    const notify = await loadNotifySettings();
    const { res, subject } = await dileGoreGonder(
      db,
      {
        from: markaliGonderen(resolveFrom(notify.from), marka),
        to,
        hesapsiz: subeDili(branch?.locale),
        ileti: async (dil) =>
          renderPhotoMail({
            branchName: branch?.name ?? branchId,
            date,
            check: check!,
            link: `${APP_URL}/panel/kasa?gun=${date}&sube=${encodeURIComponent(branchId)}`,
            reads: dil === "tr" ? parts.reads : (await photoMailReads(db, ids, para, dil)).reads,
            by: parts.by,
            attachments: parts.attachments.length,
            marka,
            dil,
          }),
        attachments: parts.attachments,
        idempotencyKey: key.replace(/:/g, "-"),
        branchId,
      },
      opts,
    );
    await done({ ok: res.ok, error: res.ok ? null : res.error, subject, recipients: to.join(", ") });
    if (!res.ok) console.error("[asilpos] Z raporu e-postası gitmedi:", date, res.error);
    return res.ok ? "sent" : "failed";
  } catch (e) {
    await done({ ok: false, error: (e instanceof Error ? e.message : "bilinmeyen hata").slice(0, 300) }).catch(() => {});
    throw e;
  }
}

/** Raporun e-postadaki durumu: otomatik yazımın sonucundan ve kayıttan */
async function reportStateOf(db: DB, date: string, branchId: string, auto: AutoReportResult): Promise<ReportState> {
  if (auto === "written") return "auto";
  if (auto === "updated") return "updated";
  if (auto === "human") return "human";
  if (auto === "no-count") return "no-count";
  const [st] = await db
    .select({ reportId: s.asilposDayEnds.reportId, autoValues: s.asilposDayEnds.autoValues })
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, date), eq(s.asilposDayEnds.branchId, branchId)));
  if (st?.reportId && st.autoValues) return "auto";
  const [rep] = await db
    .select({ id: s.cashReports.id })
    .from(s.cashReports)
    .where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .limit(1);
  return rep ? "human" : "none";
}

/**
 * Bir kasanın bir gününün otomasyonu (çok şube: `branchId` kasanın şubesi): önce rapor, sonra e-posta. Rapor yazılamazsa
 * (beklenmeyen hata) e-posta yine denenir. Hata fırlatmaz: sonuçları döner (after() ve günlük iş için)
 */
export async function runAsilposDayEnd(
  db: DB,
  date: string,
  branchId: string,
  now = new Date(),
  opts?: DayEndOptions,
  recheck?: StrongRecheckDeps,
): Promise<{
  date: string;
  branchId: string;
  report: AutoReportResult | "error";
  email: DayEndEmailResult | "error";
  pavo: PavoEmailResult | "error";
  photo: PhotoEmailResult | "error";
  staff: StaffEmailResult | "error";
  error?: string;
}> {
  let report: AutoReportResult | "error";
  let error: string | undefined;
  try {
    report = await writeAutoReport(db, date, branchId, now);
  } catch (e) {
    console.error("[asilpos] gün sonu raporu yazılamadı:", branchId, date, e);
    report = "error";
    error = e instanceof Error ? e.message : String(e);
  }
  // Sırası karışan günler: bu gün eksikti, sonraki günün raporu açılışını daha eski bir güne bakarak yazdı (düşerse sabah işi)
  if (report === "written" || report === "updated" || report === "human") {
    try {
      await sonrakiDevriDuzelt(db, date, branchId, now);
    } catch (e) {
      console.error("[asilpos] sonraki günün devri yeniden hesaplanamadı:", branchId, date, e);
    }
  }
  // AsilPOS'un yeni rakamları ucuz okunuşu "fark"a çevirdiyse e-postalardan ve zilden önce bir kez güçlü model bakar
  // (strongRecheckDayPhotos); düşerse kayıtlı karşılaştırma kalır
  if (report === "written" || report === "updated" || report === "unchanged") {
    try {
      if ((await strongRecheckDayPhotos(db, date, branchId, { deadlineAt: opts?.deadlineAt, ...recheck })) > 0) await refreshDayPhotoCheck(db, date, branchId, now);
    } catch (e) {
      console.error("[asilpos] gün sonu fotoğrafının güçlü okuması:", date, e instanceof Error ? e.message : e);
    }
  }
  let email: DayEndEmailResult | "error";
  try {
    email = report === "skipped" ? "skipped" : await sendDayEndEmail(db, date, branchId, await reportStateOf(db, date, branchId, report === "error" ? "skipped" : report), now, opts);
  } catch (e) {
    console.error("[asilpos] gün sonu e-postası gönderilemedi:", date, e);
    email = "error";
    error = error ?? (e instanceof Error ? e.message : String(e));
  }
  // Pavo karşılaştırması: gün sonu e-postası gittiyse ve karşılaştırma onunla gitmediyse kısa e-posta
  let pavo: PavoEmailResult | "error";
  try {
    pavo = report === "skipped" || email === "error" ? "skipped" : await sendPavoEmail(db, date, branchId, now, opts);
  } catch (e) {
    console.error("[asilpos] Pavo e-postası gönderilemedi:", date, e);
    pavo = "error";
    error = error ?? (e instanceof Error ? e.message : String(e));
  }
  // Yüklenirken okunamayan (ya da yalnız kodla okunan) fotoğraf bir kez daha okunur (readUnreadDayPhotos): gün sonu ve
  // Pavo e-postalarından SONRA (onları geciktirmez), Z raporu e-postasından önce; süreye sığmayan adım atlanır
  if (report !== "skipped") {
    try {
      if ((await readUnreadDayPhotos(db, date, branchId, { deadlineAt: opts?.deadlineAt, ...recheck })) > 0) await refreshDayPhotoCheck(db, date, branchId, now);
    } catch (e) {
      console.error("[asilpos] okunmamış gün sonu fotoğrafı:", date, e instanceof Error ? e.message : e);
    }
  }
  // Z raporu: gün sonu e-postasından sonra eklenen fotoğrafın karşılaştırması ve okunanları (gitmediyse)
  let photo: PhotoEmailResult | "error";
  try {
    photo = report === "skipped" || email === "error" ? "skipped" : await sendPhotoEmail(db, date, branchId, now, opts);
  } catch (e) {
    console.error("[asilpos] fotoğraf e-postası gönderilemedi:", date, e);
    photo = "error";
    error = error ?? (e instanceof Error ? e.message : String(e));
  }
  // Çalışanlar: yöneticinin e-postası daha önce gittiyse ("same", "busy") yalnız daha önce düşen kayıt yeniden denenir
  // (sabah işi). Öteki her durumda (gitti, alıcı yok, düştü) kendi kaydına göre gider: yöneticinin e-postası düşse de
  // çalışanlar "alındı"yı ya da "kasa sayılmadı"yı alır. Pavo beklenirken gitmez (yöneticininkiyle gider)
  let staff: StaffEmailResult | "error";
  try {
    staff = report === "skipped" || email === "waiting" ? "skipped" : await sendStaffDayEnd(db, date, branchId, now, { ...opts, retryOnly: email === "same" || email === "busy" });
  } catch (e) {
    console.error("[asilpos] çalışanların gün sonu e-postası:", date, e);
    staff = "error";
  }
  return { date, branchId, report, email, pavo, photo, staff, ...(error ? { error } : {}) };
}

/** Bu sunucu örneğinde canlı yoklamanın bekleyen gün sonuna son baktığı an (ms) */
let lastWaitPoll = 0;

/**
 * Canlı yoklama (/api/canli) bekleyen gün sonuna şimdi baksın mı: e-posta kurulu ve bu örnekte son bakıştan 5 dakika
 * geçti. Evetse anı hemen yazar (aynı anda gelen yoklamalar ikinci kez bakmaz). Birden çok örnek aynı anda bakarsa
 * gönderim yine bir kez (asilpos_day_ends.sending_at)
 */
export function claimAsilposWaitPoll(nowMs: number = Date.now()): boolean {
  if (!isEmailConfigured() || nowMs - lastWaitPoll < WAIT_POLL_GAP_MS) return false;
  lastWaitPoll = nowMs;
  return true;
}

/**
 * Gönderilmemiş gün sonu e-postasının tamamlanması (canlı yoklama ve kontrol işi): dün ve bugünün AsilPOS günü e-postası
 * gitmemiş hâldeyse (içerik özeti gönderilenden farklı, gönderimi düşmemiş, başka gönderim sürmüyor ya da işareti bayat) ve
 * geleli PAVO_WAIT_MS geçtiyse o günün otomasyonu çalışır. İki durum: Pavo'yu bekleyen gün (AsilPOS günü yeniden göndermedi)
 * ve gönderimi yarıda kalan gün (işlev süresi doldu, `sending_at` kaldı). Düşen gönderim (email_error) sabah işine kalır:
 * her yoklamada yeniden denenmez. Bekleyen gün yoksa tek sorgu (çok şube: bütün kasaların günleri, her biri kendi geçiş
 * günüyle; kasası AsilPOS olmayan şubenin günü deneme, işlenmez)
 */
export async function finishWaitingDayEnds(db: DB, now = new Date(), opts?: SendOptions): Promise<Awaited<ReturnType<typeof runAsilposDayEnd>>[]> {
  const today = businessDate(now);
  const { switchDays, active } = await loadPosTills(db);
  const tills = active.filter((id) => switchDays[id]);
  if (!tills.length) return [];
  const stale = new Date(now.getTime() - SENDING_STALE_MS);
  const rows = await db
    .select({ date: s.posDayReports.date, branchId: s.posDayReports.branchId, emailedHash: s.asilposDayEnds.emailedHash, emailError: s.asilposDayEnds.emailError, sendingAt: s.asilposDayEnds.sendingAt })
    .from(s.posDayReports)
    .leftJoin(s.asilposDayEnds, and(eq(s.asilposDayEnds.date, s.posDayReports.date), eq(s.asilposDayEnds.branchId, s.posDayReports.branchId)))
    .where(
      and(
        inArray(s.posDayReports.branchId, tills),
        gte(s.posDayReports.date, addDays(today, -1)),
        lte(s.posDayReports.date, today),
        lte(s.posDayReports.receivedAt, new Date(now.getTime() - PAVO_WAIT_MS)),
      ),
    )
    .orderBy(s.posDayReports.date, s.posDayReports.branchId);
  const out: Awaited<ReturnType<typeof runAsilposDayEnd>>[] = [];
  for (const r of rows) {
    // Düşen gönderim (email_error) sabahki işe kalır: her yoklamada yeniden denenmez. Süren gönderime dokunulmaz
    if (r.emailError || !isAsilposDay(r.date, switchDays[r.branchId] ?? null) || (r.sendingAt && r.sendingAt > stale)) continue;
    const day = await loadStoredDay(db, r.date, r.branchId);
    if (!day || r.emailedHash === day.hash) continue;
    out.push(await runAsilposDayEnd(db, r.date, r.branchId, now, opts));
  }
  return out;
}

/** settlePavoWait'in e-postayı göndermek için süresinin sonunda bıraktığı pay (rapor, Resend; ms) */
export const SETTLE_SEND_MARGIN_MS = 12_000;
/** settlePavoWait'in Pavo'nun sonucuna bakma aralığı (ms) */
const SETTLE_POLL_MS = 3_000;

/**
 * Pavo'yu bekleyen gün sonunun aynı istekte bitmesi (POST /api/pos/gun after()'ı, ilk gönderim "waiting" döndüyse): süre
 * içinde (deadlineAt − SETTLE_SEND_MARGIN_MS) birkaç saniyede bir Pavo'nun sonucu gelmiş mi bakılır. Gelirse ("arrived")
 * e-postayı o gönderimin after()'ı gönderir; e-posta başka yoldan gittiyse "done". Gelmezse e-posta Pavo'suz gider
 * (`noPavoWait`), sonuç sonra gelirse kısa Pavo e-postası. Böylece e-posta hiçbir gece sonraki bir tetiğe kalmaz
 */
export async function settlePavoWait(
  db: DB,
  date: string,
  branchId: string,
  o: { deadlineAt: number; pollMs?: number; nowMs?: () => number; sleep?: (ms: number) => Promise<void> },
): Promise<"arrived" | "done" | Awaited<ReturnType<typeof runAsilposDayEnd>>> {
  const nowMs = o.nowMs ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const sendBy = o.deadlineAt - SETTLE_SEND_MARGIN_MS;
  const check = async () => {
    const [row] = await db
      .select({ bankPos: s.posDayReports.bankPos, emailedHash: s.asilposDayEnds.emailedHash, dayHash: s.asilposDayEnds.dayHash })
      .from(s.posDayReports)
      .leftJoin(s.asilposDayEnds, and(eq(s.asilposDayEnds.date, s.posDayReports.date), eq(s.asilposDayEnds.branchId, s.posDayReports.branchId)))
      .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, branchId)))
      .limit(1);
    if (row?.bankPos) return "arrived" as const;
    if (row?.emailedHash && row.emailedHash === row.dayHash) return "done" as const;
    return null;
  };
  for (;;) {
    const left = sendBy - nowMs();
    if (left <= 0) break;
    await sleep(Math.min(o.pollMs ?? SETTLE_POLL_MS, left));
    const seen = await check();
    if (seen) return seen;
  }
  // Gönderimin son anı gerçek saatle (Resend onu Date.now()'la karşılaştırır); `nowMs` yalnız testte sahte
  return runAsilposDayEnd(db, date, branchId, new Date(nowMs()), { deadlineAt: Date.now() + (o.deadlineAt - nowMs()), noPavoWait: true });
}

/** Sabah işinde yeni güne başlamak için son ana (`deadlineAt`) en az bu kadar kalmalı (rapor ve bir e-posta denemesi; ms) */
export const CATCH_UP_MIN_MS = 2_000;

/**
 * Günlük iş: son DAY_END_LOOKBACK_DAYS gün içindeki (geçiş gününden önce değil) AsilPOS gün sonlarını işler. Rapor
 * yazılmamış, düzeltilmiş ya da e-postası gitmemiş gün tamamlanır; işlenmiş gün hiçbir şey göndermez (idempotent).
 *
 * Sıra (catchUpOrder): adımın bütçesi kısa (sabah işinde yaklaşık 8 sn), eskiden yeniye giderken en yeni gün
 * yetişmeyebilirdi. İşi bekleyen günler (dayEndPending: rapor adımı bugünkü içerikle işlenmedi ya da e-postası gitmedi)
 * önce ve yeniden eskiye (dünkü gün ilk), işlenmiş günler sona. `deadlineAt` verildiyse son ana CATCH_UP_MIN_MS'den az
 * kalınca yeni güne başlanmaz: başlanamayan bekleyen günler `left`te (adım hata sayar, sonraki tetik dener), işlenmiş
 * günler sessizce kalır.
 *
 * Kasa zinciri: yeni gün önce yazıldığından raporunun devir denetimi (açılış ↔ önceki raporun devri, notta) ondan sonra
 * yazılan eski günü görmemiş olabilir. Bu çalışmada bir gün yazıldıysa (ya da düzeltildiyse), en eskisinden sonra ve
 * ondan önce işlenen günlerin (yazılan, düzeltilen ya da değişmeyen; ör. yalnız e-postası düşmüş dünkü gün) raporu eskiden
 * yeniye bir kez daha hesaplanır (writeAutoReport); devir değişmediyse hiçbir şey yazılmaz, ertesi çalışma da yazmaz.
 *
 * Çok şube (27 Kasım 2026): bütün AsilPOS kasaları aynı çalışmada, her biri kendi geçiş günü ve geriye bakışıyla; sıra
 * kasalar arasında ortak (bekleyen en yeni gün önce, hangi kasanınsa), süre de ortak. Devrin yeniden hesabı kasa başına
 * (zincir şubenin kendi raporları). `left`: başlanamayan günler, `<şube>:<gün>`
 */
export async function catchUpAsilposDayEnds(
  db: DB,
  now = new Date(),
  opts?: SendOptions,
): Promise<{ status: "off" | "ok" | "error"; days: Awaited<ReturnType<typeof runAsilposDayEnd>>[]; left: string[] }> {
  const { switchDays, active } = await loadPosTills(db);
  const tills = active.filter((id) => switchDays[id]);
  if (!tills.length) return { status: "off", days: [], left: [] };
  const today = businessDate(now);
  const lookback = addDays(today, -DAY_END_LOOKBACK_DAYS);
  // Her kasanın alt sınırı kendi geçiş günü (geriye bakıştan önce değil): öteki kasanın günü buna göre sayılmaz
  const fromOf = (id: string) => (switchDays[id]! > lookback ? switchDays[id]! : lookback);
  const earliest = tills.map(fromOf).reduce((a, b) => (b < a ? b : a));
  const rows = await db
    .select({
      date: s.posDayReports.date,
      branchId: s.posDayReports.branchId,
      z: s.posDayReports.z,
      payments: s.posDayReports.payments,
      ikram: s.posDayReports.ikram,
      iadeler: s.posDayReports.iadeler,
      doneHash: s.asilposDayEnds.dayHash,
      emailedHash: s.asilposDayEnds.emailedHash,
      seen: s.asilposDayEnds.date,
    })
    .from(s.posDayReports)
    .leftJoin(s.asilposDayEnds, and(eq(s.asilposDayEnds.date, s.posDayReports.date), eq(s.asilposDayEnds.branchId, s.posDayReports.branchId)))
    .where(and(inArray(s.posDayReports.branchId, tills), gte(s.posDayReports.date, earliest), lte(s.posDayReports.date, today)));
  const order = catchUpOrder(
    rows
      .filter((r) => r.date >= fromOf(r.branchId))
      .map((r) => ({ date: r.date, branchId: r.branchId, pending: dayEndPending(r.seen ? r : null, dayHash({ z: r.z, payments: r.payments, ikram: r.ikram, iadeler: r.iadeler })) })),
  );
  const deadlineAt = opts?.deadlineAt;
  const timeLeft = () => deadlineAt === undefined || deadlineAt - Date.now() >= CATCH_UP_MIN_MS;
  const days: Awaited<ReturnType<typeof runAsilposDayEnd>>[] = [];
  const left: string[] = [];
  for (const d of order.filter((x) => x.pending)) {
    if (timeLeft()) days.push(await runAsilposDayEnd(db, d.date, d.branchId, now, opts));
    else left.push(tills.length > 1 ? `${d.branchId}:${d.date}` : d.date);
  }
  // Devir yalnız önceki raporun sayım ve teslimine bakar: kasa başına, yazılan ya da düzeltilen en eski günden sonra bu
  // çalışmada ondan önce işlenen her gün (yazılan, düzeltilen ve değişmeyen; ör. e-postası düşmüş dünkü gün) yeniden hesaplanır
  const redo: { date: string; branchId: string }[] = [];
  for (const id of tills) {
    const own = days.filter((d) => d.branchId === id);
    const wrote = own.filter((d) => d.report === "written" || d.report === "updated").map((d) => d.date).sort();
    if (!wrote.length) continue;
    for (const d of own) if (d.date > wrote[0] && (d.report === "written" || d.report === "updated" || d.report === "unchanged")) redo.push({ date: d.date, branchId: id });
  }
  redo.sort((a, b) => a.date.localeCompare(b.date) || a.branchId.localeCompare(b.branchId));
  for (const { date, branchId } of redo) {
    if (!timeLeft()) break;
    try {
      await writeAutoReport(db, date, branchId, now);
    } catch (e) {
      console.error("[asilpos] gün sonu raporunun devri yeniden hesaplanamadı:", branchId, date, e);
    }
  }
  for (const d of order.filter((x) => !x.pending)) {
    if (!timeLeft()) break;
    days.push(await runAsilposDayEnd(db, d.date, d.branchId, now, opts));
  }
  const failed = (d: (typeof days)[number]) =>
    d.report === "error" || d.email === "error" || d.email === "failed" || d.pavo === "error" || d.pavo === "failed" || d.photo === "error" || d.photo === "failed" || d.staff === "error" || d.staff === "failed";
  return { status: days.some(failed) || left.length ? "error" : "ok", days, left };
}
