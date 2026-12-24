import "server-only";

import { createHash } from "node:crypto";

import { inArray } from "drizzle-orm";

import { emailProblems, jobHealth, systemAlerts, trClock, type EmailProblem, type JobHealth, type JobKey, type JobRunLite, type SystemAlert } from "@/lib/job-health";
import type { Dil } from "@/lib/dil";
import { droppedLogSuffix } from "@/lib/notify-recipients";
import { logActivity } from "@/server/actions/log";
import { readLastBackup } from "@/server/backup/state";
import { getDb, schema as s } from "@/server/db";
import { readDbQuotaState } from "@/server/db-quota/state";
import { renderSystemAlert, type SystemAlertAbout } from "@/server/notify/digest-template";
import { alinanKalemler, dileGoreGonder, kalemeGore, kalemleriIsaretle } from "@/server/notify/dile-gore";
import { activeDigestEmails, sendableRecipients } from "@/server/notify/recipients";
import { isEmailConfigured, resolveFrom } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";

import { lastParasutSyncErrorAt, loadJobRuns, parasutSyncedToday, readWatchSince } from "./runs";

/** Günlük işler yalnız canlıda (Vercel Cron) çalışır; önizlemede ve yerelde uyarı verilmez */
export function isProductionRuntime(): boolean {
  return process.env.VERCEL_ENV === "production";
}

export interface JobsOverview {
  production: boolean;
  cronSecret: boolean;
  runs: JobRunLite[];
  health: Record<JobKey, JobHealth>;
  alerts: SystemAlert[];
}

/**
 * Ayarlar › Günlük işler ve /api/health?isler=1: son çalışmalar, iki işin durumu ve uyarılar (yalnız okur). Uyarılara
 * yedek hatırlatması (Ayarlar › Yedek) ve veritabanı kotası (Ayarlar › Veritabanı) da girer; biri okunamazsa yalnız o
 * atlanır, iş uyarıları etkilenmez.
 */
export async function loadJobsOverview(now = new Date(), dil: Dil = "tr"): Promise<JobsOverview> {
  const [runs, watchSince, parasutSyncErrorAt, lastBackup, dbQuota] = await Promise.all([
    loadJobRuns(),
    readWatchSince(),
    lastParasutSyncErrorAt(),
    readLastBackup().catch((e) => {
      console.error("[sistem uyarıları] son yedek okunamadı", e);
      return undefined;
    }),
    // Veritabanı kotası: sabah işinin son ölçümü (burada boyut yeniden sorulmaz); okunamazsa yalnız o uyarı atlanır
    readDbQuotaState().catch((e) => {
      console.error("[sistem uyarıları] kota durumu okunamadı", e);
      return undefined;
    }),
  ]);
  const production = isProductionRuntime();
  const cronSecret = Boolean(process.env.CRON_SECRET);
  const health = { parasut: jobHealth("parasut", runs, now, { watchSince }), gunluk: jobHealth("gunluk", runs, now, { watchSince }) };
  const lastBackupAt = lastBackup === undefined ? undefined : (lastBackup?.at ?? null);
  return {
    production,
    cronSecret,
    runs,
    health,
    alerts: systemAlerts({ production, cronSecret, now, health, parasutSyncErrorAt, lastBackupAt, dbQuota, runs, dil }),
  };
}

/** Zil, Genel bakış ve (Bugün) için sistem uyarıları; canlı değilse sorgu yapmadan boş */
export async function loadSystemAlerts(now = new Date(), dil: Dil = "tr"): Promise<SystemAlert[]> {
  if (!isProductionRuntime()) return [];
  return (await loadJobsOverview(now, dil)).alerts;
}

/**
 * E-postaya girecek sistem uyarıları: daha önce e-postayla gitmemiş olanlar (notification_log anahtarı). Sabah
 * e-postasında Paraşüt işinin metni bugün eşitleme yapılıp yapılmadığına göre değişir; verilmezse sorulur.
 */
export async function loadEmailProblems(mode: "digest" | "watchdog", opts: { now?: Date; syncedToday?: boolean; dil?: Dil } = {}): Promise<EmailProblem[]> {
  const now = opts.now ?? new Date();
  const [runs, watchSince, syncedToday] = await Promise.all([
    loadJobRuns(),
    readWatchSince(),
    mode === "digest" ? (opts.syncedToday ?? parasutSyncedToday()) : false,
  ]);
  const items = emailProblems({ now, mode, runs, watchSince, syncedToday, dil: opts.dil });
  if (!items.length) return [];
  const sent = await getDb().select({ key: s.notificationLog.key }).from(s.notificationLog).where(inArray(s.notificationLog.key, items.map((i) => i.key)));
  const done = new Set(sent.map((r) => r.key));
  return items.filter((i) => !done.has(i.key));
}

/**
 * Bekçi: Paraşüt işi (07:00–08:00) dünkü sabah işinin çalışıp çalışmadığına bakar; çalışmadıysa ya da hata verdiyse
 * sabah e-postasının alıcılarına kısa bir uyarı gider. Sabah işi kendi bozulduğunu e-postayla söyleyemez. Yalnız
 * canlıda, e-posta açık ve yapılandırılmışsa, etkin alıcı varsa ve sorun daha önce bildirilmemişse.
 */
export async function sendWatchdogAlert(now = new Date()): Promise<"sent" | "none" | "error"> {
  if (!isProductionRuntime()) return "none";
  const settings = await loadNotifySettings();
  if (!settings.emailEnabled || !isEmailConfigured()) return "none";
  const items = await loadEmailProblems("watchdog", { now });
  return sendSystemEmail(items, now, undefined, (dil) => loadEmailProblems("watchdog", { now, dil }));
}

/**
 * Sistem uyarısı e-postası (bekçi ve veritabanı kotası): sabah e-postasının alıcılarına, sorun başına bir kez
 * (notification_log anahtarı). Personel hesabının ya da pasif hesabın adresi düşer (E-53; sabah e-postasıyla aynı
 * alıcılar, aynı kural). Yalnız canlıda, e-posta açık ve yapılandırılmışsa; `about` e-postanın konusunu değiştirir.
 * Alıcı kendi dilinde alır (dileGoreGonder); `dilde`: maddelerin o dildeki metni (anahtarla eşlenir), yoksa verildiği gibi.
 * Bir dil düşerse sorun günlüğe yazılmaz ve sonraki koşuda yalnız almamış olana gider (kalemeGore; sabah e-postasıyla ortak).
 */
export async function sendSystemEmail(items: EmailProblem[], now = new Date(), about?: SystemAlertAbout, dilde?: (dil: Dil) => EmailProblem[] | Promise<EmailProblem[]>): Promise<"sent" | "none" | "error"> {
  if (!isProductionRuntime() || !items.length) return "none";
  const settings = await loadNotifySettings();
  if (!settings.emailEnabled || !isEmailConfigured()) return "none";
  const db = getDb();
  const recipients = await activeDigestEmails(db).then((emails) => sendableRecipients(db, emails));
  const to = recipients.to;
  if (!to.length) return "none";
  const today = trClock(now).day;
  const keys = items.map((i) => i.key);
  let dustu = false;
  let konu = "";
  const alanlar = new Map<string, string[]>(keys.map((key) => [key, []]));
  for (const bolum of kalemeGore(to, keys, await alinanKalemler(db))) {
    const kalan = items.filter((i) => !bolum.gitmis.has(i.key));
    if (!kalan.length) continue;
    const ileti = async (dil: Dil) => {
      const cevrilen = new Map(dil === "tr" || !dilde ? [] : (await dilde(dil)).map((i) => [i.key, i]));
      return renderSystemAlert(kalan.map((i) => cevrilen.get(i.key) ?? i), today, about, dil);
    };
    const gonderim = await dileGoreGonder(db, {
      from: resolveFrom(settings.from),
      to: bolum.to,
      hesapsiz: "tr",
      ileti,
      idempotencyKey: `system-${today}-${createHash("sha256").update([...kalan.map((i) => i.key), ...(bolum.imza ? [bolum.imza] : [])].join("|")).digest("hex").slice(0, 40)}`,
    });
    konu ||= gonderim.subject;
    for (const i of kalan) alanlar.get(i.key)!.push(...gonderim.alanlar);
    if (gonderim.res.ok) {
      await logActivity(null, "Sistem uyarısı e-postası", `${gonderim.subject} → ${bolum.to.length} adres${droppedLogSuffix(recipients.dropped)}`);
      continue;
    }
    dustu = true;
    await db
      .insert(s.notificationLog)
      .values({ key: `error:${today}:${Date.now()}`, subject: gonderim.subject, recipients: bolum.to.join(", "), ok: false, error: gonderim.res.error })
      .onConflictDoNothing();
  }
  if (dustu) {
    await kalemleriIsaretle(db, today, keys.map((kalem) => ({ kalem, subject: konu, to: alanlar.get(kalem)! })));
    return "error";
  }
  if (!konu) return "none";
  await db
    .insert(s.notificationLog)
    .values(keys.map((key) => ({ key, subject: konu, recipients: alanlar.get(key)!.join(", "), ok: true })))
    .onConflictDoNothing();
  return "sent";
}
