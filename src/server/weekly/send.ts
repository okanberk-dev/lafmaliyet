import "server-only";

import { and, desc, eq, gte, like } from "drizzle-orm";

import { businessDate, trHour } from "@/lib/cash-report";
import {
  CLAIM_RETRY,
  CLAIM_SENDING,
  CLAIM_UNCERTAIN,
  claimStateOf,
  isoWeekId,
  parseWeeklyHistory,
  parseWeeklySettings,
  pruneHistory,
  weekInfo,
  weeklyDecision,
  weeklyRetryText,
  WEEKLY_COLLECT_MS,
  WEEKLY_HISTORY_KEY,
  WEEKLY_HISTORY_WEEKS,
  WEEKLY_LAST_WEEKDAY,
  WEEKLY_LOG_PREFIX,
  WEEKLY_SAMPLE_PREFIX,
  WEEKLY_SEND_MS,
  WEEKLY_SETTINGS_KEY,
  type WeeklyHistory,
  type WeeklyRunResult,
  type WeeklySettings,
} from "@/lib/weekly/core";
import { odemelerHata } from "@/lib/odemeler-hata-metin";
import { yabanciKasalar, type BranchRow } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { haftalikGecmisAnahtari, haftalikKayitAnahtari } from "@/lib/ozet-para";
import { epostaMarkasi, markaliGonderen } from "@/lib/eposta-marka";
import { addDays } from "@/lib/reminders";
import { weeklyStatusText } from "@/lib/weekly/text";
import { logActivity } from "@/server/actions/log";
import type { CurrentUser } from "@/server/auth/dal";
import { isPendingInvite } from "@/server/auth/tokens";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { isProductionRuntime } from "@/server/jobs/alerts";
import { capped } from "@/server/jobs/capped";
import { yoneticiKitlesi } from "@/server/notify/reachable";
import { iletiDiliOf } from "@/server/dil";
import { dileGoreGonder, type DilinIletisi } from "@/server/notify/dile-gore";
import { adresDilleri } from "@/server/notify/recipients";
import { isEmailConfigured, resolveFrom, sendEmail, sendFailureText } from "@/server/notify/resend";
import { loadNotifySettings } from "@/server/notify/settings";
import { renderWeekly } from "@/server/notify/weekly-template";

import { buildForeignWeekly, buildWeekly } from "./collect";

/*
 * Haftalık özetin gönderimi (docs/HAFTALIK-OZET.md): sabah işinin adımı (pazartesi; gidemezse salı ve çarşamba),
 * Ödemeler'deki satırın verisi ve yöneticinin kendine örnek göndermesi. Haftada en çok bir kez: gönderimden hemen önce
 * notification_log'a "haftalik:<hafta>" satırı yazılır (tekil anahtar, yarışı tek çalışma kazanır), başarılı gönderim
 * haftalik.gecmis'e de yazılır (db:reset bildirim günlüğünü siler, geçmişi silmez). Resend açıkça reddederse ertesi
 * uygun gün yeniden denenir; gönderim belirsizse (zaman aşımı, ağ, 409) asla.
 */

/** Hiçbir kaynak okunamadığında önizleme ve örneğin iletisi */
export const WEEKLY_ALL_FAILED_TEXT = odemelerHata.tr.ozetHazirlanamadi;

/** Ayar; yoksa ya da bozuksa açık */
export async function loadWeeklySettings(): Promise<WeeklySettings> {
  const [row] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, WEEKLY_SETTINGS_KEY)).limit(1);
  return parseWeeklySettings(row?.value);
}

export async function saveWeeklySettings(v: WeeklySettings): Promise<void> {
  await getDb()
    .insert(s.integrationState)
    .values({ key: WEEKLY_SETTINGS_KEY, value: v })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value: v, updatedAt: new Date() } });
}

async function loadWeeklyHistory(key: string = WEEKLY_HISTORY_KEY): Promise<WeeklyHistory> {
  const [row] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)).limit(1);
  return parseWeeklyHistory(row?.value);
}

/**
 * Alıcılar: etkin yöneticilerin giriş e-postaları (daveti kabul edilmemiş hesap hariç). Bildirim adresleri (muhasebeci
 * olabilir) almaz: e-posta kâr ve kasa rakamları taşır, personel maliyet görmez (src/lib/roles.ts). `subeId`: yabancı para
 * birimli şubenin özeti (şubelerle sınırlı yönetici yalnız o şube onunsa); verilmezse işletme geneli özet (yalnız bütün Türk
 * lirası şubeleri onunsa)
 */
export async function weeklyRecipients(subeId: string | null = null): Promise<{ name: string; email: string }[]> {
  const rows = await getDb()
    .select({ name: s.users.name, email: s.users.email, passwordHash: s.users.passwordHash })
    .from(s.users)
    .where(and(eq(s.users.role, "admin"), eq(s.users.active, true), yoneticiKitlesi(subeId)))
    .orderBy(s.users.id);
  return rows.filter((r) => !isPendingInvite(r.passwordHash)).map((r) => ({ name: r.name, email: r.email }));
}

/**
 * Özetin iletisi alıcıların dillerinde (docs/BILDIRIMLER.md › Alıcının dili), haftanın kaydından ÖNCE kurulur: kayıttan sonra
 * yalnız gönderim kalır. Alıcıların hepsi panel hesabıdır; Türkçesi hep kurulur (kaydın ve geçmişin konusu)
 */
async function dillerde(to: readonly string[], kur: (dil: Dil) => Promise<DilinIletisi>): Promise<{ tr: DilinIletisi; ileti: (dil: Dil) => DilinIletisi }> {
  const tr = await kur("tr");
  const dilOf = await adresDilleri(getDb(), to, "tr");
  const en = to.some((e) => dilOf(e) === "en") ? await kur("en") : tr;
  return { tr, ileti: (dil) => (dil === "en" ? en : tr) };
}

/** Kaynakların okunabileceği süre: gönderime WEEKLY_SEND_MS ve pay kalır (ikinci dilin okuması da kalan süreden yer) */
const okumaSuresi = (deadlineAt: number): number => Math.min(WEEKLY_COLLECT_MS, deadlineAt - Date.now() - WEEKLY_SEND_MS - 500);

type LogRow = { id: number; ok: boolean; error: string | null; sentAt: Date };

async function weekRow(weekId: string, key = `${WEEKLY_LOG_PREFIX}${weekId}`): Promise<LogRow | null> {
  const [row] = await getDb()
    .select({ id: s.notificationLog.id, ok: s.notificationLog.ok, error: s.notificationLog.error, sentAt: s.notificationLog.sentAt })
    .from(s.notificationLog)
    .where(eq(s.notificationLog.key, key))
    .limit(1);
  return row ?? null;
}

const asClaim = (r: LogRow | null) => (r ? { ok: r.ok, error: r.error, sentAt: r.sentAt.toISOString() } : null);
/**
 * Haftanın kaydını gönderimden hemen önce sahiplenir: ilk deneme ekler, açıkça reddedilmiş denemeyi yeniden dener. undefined:
 * başka çalışma kazandı. İleti kurulduktan sonra çağrılır (dileGoreGonder › sahiplen): kayıttan sonra gönderime kadar veritabanı
 * okunmaz, araya giren kesinti haftayı "Gönderiliyor"da bırakmaz. Yazılıp yanıtı kaybolan kayıt geri bırakılır (hiçbir şey gitmedi)
 */
async function haftayiSahiplen(state: "free" | "retry", key: string, kayit: { subject: string; to: readonly string[]; branchId?: string }): Promise<number | undefined> {
  const db = getDb();
  const log = s.notificationLog;
  const sentAt = new Date();
  const recipients = kayit.to.join(", ");
  try {
    const [r] =
      state === "free"
        ? await db
            .insert(log)
            .values({ key, subject: kayit.subject, recipients, ok: false, error: CLAIM_SENDING, sentAt, ...(kayit.branchId ? { branchId: kayit.branchId } : {}) })
            .onConflictDoNothing()
            .returning({ id: log.id })
        : await db
            .update(log)
            .set({ subject: kayit.subject, recipients, error: CLAIM_SENDING, sentAt })
            .where(and(eq(log.key, key), eq(log.ok, false), like(log.error, `${CLAIM_RETRY}%`)))
            .returning({ id: log.id });
    return r?.id;
  } catch (e) {
    await db
      .update(log)
      .set({ error: CLAIM_RETRY })
      .where(and(eq(log.key, key), eq(log.ok, false), eq(log.error, CLAIM_SENDING), eq(log.sentAt, sentAt)))
      .catch(() => {});
    throw e;
  }
}

/** Kayda yazılan hata kısalır (sütun metin; ekranda tek satır) */
const cut = (v: string) => (v.length > 300 ? `${v.slice(0, 299)}…` : v);

/**
 * Sabah işinin `weekly` adımı (src/app/api/cron/gunluk/route.ts, kuyrukta öteki adımlarla aynı anda). `deadlineAt`:
 * jobStart + 52 sn. Yalnız canlıda, pazartesi–çarşamba; okuma en çok 4 sn, gönderim tek deneme, en çok 4 sn.
 * Veritabanı hatası fırlatılır: çağıran yakalar, adım "error" olur.
 */
export async function runWeeklyStep(now: Date, o: { deadlineAt: number }): Promise<WeeklyRunResult> {
  const r = await runFirmWeekly(now, o);
  // Yabancı para birimli kasaların ayrı özetleri işletme geneli özetten SONRA, kalan süreyle (PN09); gidemeyeni adım şubenin
  // adıyla söyler (weeklyStep). Kendi süre sınırıyla beklenir: veritabanı yavaşlasa da işletme geneli özetin sonucu adımın
  // sınırından önce döner (yarıda kalan şube özeti arka planda biter ya da düşer; o ana kadar bitenler sonuçta kalır)
  const subeler: NonNullable<WeeklyRunResult["subeler"]> = [];
  const yabanci = runForeignWeeklies(now, o, subeler).catch((e) => console.error("[haftalik] yabancı şube özetleri", e));
  await capped(yabanci, o.deadlineAt - Date.now(), undefined);
  return subeler.length ? { ...r, subeler: [...subeler] } : r;
}

/** İşletme geneli haftalık özet (Türk lirası; bugünkü gönderim) */
async function runFirmWeekly(now: Date, o: { deadlineAt: number }): Promise<WeeklyRunResult> {
  const week = weekInfo(businessDate(now));
  if (!isProductionRuntime() || week.weekday > WEEKLY_LAST_WEEKDAY) return { status: "skip", weekday: week.weekday };
  const [settings, history] = await Promise.all([loadWeeklySettings(), loadWeeklyHistory()]);
  const decision = weeklyDecision({
    now: Date.now(),
    deadlineAt: o.deadlineAt,
    production: true,
    week,
    enabled: settings.enabled,
    emailConfigured: isEmailConfigured(),
    weekSent: Boolean(history.weeks[week.id]),
  });
  if (!decision.run) return decision.result;
  const row = await weekRow(week.id);
  const state = claimStateOf(asClaim(row), Date.now());
  if (state === "sent" || state === "busy" || state === "unknown") return { status: "skip", weekday: week.weekday };

  const { summary, allFailed, ozetDilde } = await buildWeekly(now, { budgetMs: okumaSuresi(o.deadlineAt) });
  if (allFailed) return { status: "error", weekday: week.weekday, error: `hiçbir bilgi okunamadı; ${weeklyRetryText(week.weekday)}` };
  const [recipients, notify] = await Promise.all([weeklyRecipients(), loadNotifySettings()]);
  if (!recipients.length) return { status: "norecipient", weekday: week.weekday };
  const to = recipients.map((r) => r.email);
  const { tr, ileti } = await dillerde(to, async (dil) => renderWeekly(await ozetDilde(dil, okumaSuresi(o.deadlineAt)), { today: week.day, dil }));
  const { subject } = tr;
  // Gönderime yetecek süre kalmadıysa yazmadan bırakılır: yarın yeniden (yarıda kesilen gönderim belirsiz kalırdı)
  if (o.deadlineAt - Date.now() < 1_500) return { status: "late", weekday: week.weekday };

  const db = getDb();
  const key = `${WEEKLY_LOG_PREFIX}${week.id}`;
  let id: number | undefined;
  // Resend'in tekil anahtarı 24 saat yaşar ve aynı anahtarla farklı içerik 409 alır; ertesi günün denemesi pencerenin
  // erken ucunda 24 saatten önce gelebilir (e-postanın tarihi de değişir): anahtar günü de taşır. Haftada tek gönderimi
  // yukarıdaki kayıt sağlar.
  // Diller ayrı gönderilir: biri reddedilirse ertesi gün yalnız almamış olan dil denenir (işaretin anahtarı günü taşımaz)
  const { res } = await dileGoreGonder(
    db,
    { from: resolveFrom(notify.from), to, hesapsiz: "tr", ileti, idempotencyKey: `haftalik-${week.id}-${week.weekday}`, isaretAnahtari: `haftalik-${week.id}`, belirsizGitmisSayilir: true, sahiplen: async () => (id = await haftayiSahiplen(state, key, { subject, to })) !== undefined },
    { timeoutMs: Math.max(1, Math.min(WEEKLY_SEND_MS, o.deadlineAt - Date.now() - 300)), attempts: 1, deadlineAt: o.deadlineAt - 300 },
  );
  if (id === undefined) return { status: "skip", weekday: week.weekday };
  if (!res.ok) {
    const msg = sendFailureText(res);
    if (res.uncertain) console.error("[haftalik] gönderim belirsiz:", res.error);
    await db
      .update(s.notificationLog)
      .set({ error: cut(`${res.uncertain ? CLAIM_UNCERTAIN : CLAIM_RETRY} ${msg}`), sentAt: new Date() })
      .where(eq(s.notificationLog.id, id))
      .catch((e) => console.error("[haftalik] kayıt", e));
    return { status: res.uncertain ? "uncertain" : "retry", weekday: week.weekday, error: msg };
  }
  // Gönderildi. Kayıt yazılamazsa satır "Gönderiliyor" kalır: ertesi gün "belirsiz" sayılır, yeniden gönderilmez
  try {
    await db.update(s.notificationLog).set({ ok: true, error: null, sentAt: new Date() }).where(eq(s.notificationLog.id, id));
    const fresh = await loadWeeklyHistory();
    fresh.weeks[week.id] = { at: new Date().toISOString(), subject, keys: summary.items.map((i) => i.key) };
    const value = pruneHistory(fresh, isoWeekId(addDays(week.monday, -7 * (WEEKLY_HISTORY_WEEKS - 1))));
    await db
      .insert(s.integrationState)
      .values({ key: WEEKLY_HISTORY_KEY, value })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
  } catch (e) {
    console.error("[haftalik] gönderildi, kayıt yazılamadı", e);
  }
  await logActivity(null, "Haftalık özet (otomatik)", `${subject} → ${to.length} adres`);
  return { status: "sent", weekday: week.weekday, items: summary.items.length };
}

/** Yabancı şubenin haftalık özet kaydının öneki: işletme geneli özetin "haftalik:" kaydıyla karışmaz (loadWeeklyPanel) */
export const WEEKLY_BRANCH_LOG_PREFIX = "haftalik-sube:";

/**
 * Yabancı para birimli kasaların haftalık özetleri (PN09; docs/HAFTALIK-OZET.md › Başka para birimli şube): her kasa için
 * ayrı e-posta, işletme geneli özetin alıcılarına (etkin yöneticiler), şubenin parasıyla ve yalnız ekranı o para biriminde
 * açık kaynaklarla (buildForeignWeekly). İşletme geneli özetle aynı kurallar: canlıda, pazartesi–çarşamba, ayar açık,
 * Resend kurulu; haftada bir kez (kayıt "haftalik-sube:<hafta>:<şube>", şubenin kaydı); açıkça reddedilen ertesi gün
 * yeniden denenir, belirsiz asla. Süre yetmezse kalan kasa yarına kalır. Yabancı kasa yokken hiçbir şey okunmaz. Her kasanın
 * sonucu bittikçe `subeler`e eklenir; birinin hatası ötekini durdurmaz
 */
async function runForeignWeeklies(now: Date, o: { deadlineAt: number }, subeler: NonNullable<WeeklyRunResult["subeler"]>): Promise<void> {
  const week = weekInfo(businessDate(now));
  if (!isProductionRuntime() || week.weekday > WEEKLY_LAST_WEEKDAY || !isEmailConfigured()) return;
  const foreign = yabanciKasalar(await listBranches());
  if (!foreign.length || !(await loadWeeklySettings()).enabled) return;
  for (const sube of foreign) {
    const sonuc = await sendForeignWeekly(now, week, sube, o.deadlineAt).catch((e): WeeklyRunResult => {
      console.error("[haftalik]", sube.id, e);
      return { status: "error", weekday: week.weekday, error: `özet hazırlanamadı; ${weeklyRetryText(week.weekday)}` };
    });
    subeler.push({ ad: sube.name, sonuc });
  }
}

async function sendForeignWeekly(now: Date, week: ReturnType<typeof weekInfo>, sube: BranchRow, deadlineAt: number): Promise<WeeklyRunResult> {
  const { weekday } = week;
  const historyKey = haftalikGecmisAnahtari(WEEKLY_HISTORY_KEY, sube.id);
  if ((await loadWeeklyHistory(historyKey)).weeks[week.id]) return { status: "skip", weekday };
  const key = haftalikKayitAnahtari(WEEKLY_BRANCH_LOG_PREFIX, week.id, sube.id);
  const row = await weekRow(week.id, key);
  const state = claimStateOf(asClaim(row), Date.now());
  if (state === "sent" || state === "busy" || state === "unknown") return { status: "skip", weekday };
  if (deadlineAt - Date.now() < WEEKLY_COLLECT_MS + WEEKLY_SEND_MS + 1_500) return { status: "late", weekday };
  const { summary, allFailed, ozetDilde } = await buildForeignWeekly(now, sube, { budgetMs: okumaSuresi(deadlineAt) });
  if (allFailed) return { status: "error", weekday, error: `hiçbir bilgi okunamadı; ${weeklyRetryText(weekday)}` };
  const [recipients, notify] = await Promise.all([weeklyRecipients(sube.id), loadNotifySettings()]);
  if (!recipients.length) return { status: "norecipient", weekday };
  // Yalnız bu şubeyi anlatır: şubenin markasıyla (işletme geneli özet kafelerin markasıyla kalır)
  const marka = epostaMarkasi(sube);
  const to = recipients.map((r) => r.email);
  const { tr, ileti } = await dillerde(to, async (dil) => renderWeekly(await ozetDilde(dil, okumaSuresi(deadlineAt)), { today: week.day, sube: sube.name, marka, dil }));
  const { subject } = tr;
  if (deadlineAt - Date.now() < 1_500) return { status: "late", weekday };
  const db = getDb();
  let id: number | undefined;
  const { res } = await dileGoreGonder(
    db,
    { from: markaliGonderen(resolveFrom(notify.from), marka), to, hesapsiz: "tr", ileti, idempotencyKey: `haftalik-${week.id}-${sube.id}-${week.weekday}`, isaretAnahtari: `haftalik-${week.id}-${sube.id}`, belirsizGitmisSayilir: true, branchId: sube.id, sahiplen: async () => (id = await haftayiSahiplen(state, key, { subject, to, branchId: sube.id })) !== undefined },
    { timeoutMs: Math.max(1, Math.min(WEEKLY_SEND_MS, deadlineAt - Date.now() - 300)), attempts: 1, deadlineAt: deadlineAt - 300 },
  );
  if (id === undefined) return { status: "skip", weekday };
  if (!res.ok) {
    const msg = sendFailureText(res);
    if (res.uncertain) console.error("[haftalik]", sube.id, "gönderim belirsiz:", res.error);
    await db
      .update(s.notificationLog)
      .set({ error: cut(`${res.uncertain ? CLAIM_UNCERTAIN : CLAIM_RETRY} ${msg}`), sentAt: new Date() })
      .where(eq(s.notificationLog.id, id))
      .catch((e) => console.error("[haftalik] kayıt", e));
    return { status: res.uncertain ? "uncertain" : "retry", weekday, error: msg };
  }
  try {
    await db.update(s.notificationLog).set({ ok: true, error: null, sentAt: new Date() }).where(eq(s.notificationLog.id, id));
    const fresh = await loadWeeklyHistory(historyKey);
    fresh.weeks[week.id] = { at: new Date().toISOString(), subject, keys: summary.items.map((i) => i.key) };
    const value = pruneHistory(fresh, isoWeekId(addDays(week.monday, -7 * (WEEKLY_HISTORY_WEEKS - 1))));
    await db
      .insert(s.integrationState)
      .values({ key: historyKey, value })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
  } catch (e) {
    console.error("[haftalik]", sube.id, "gönderildi, kayıt yazılamadı", e);
  }
  await logActivity(null, "Haftalık özet (otomatik)", `${subject} → ${to.length} adres`);
  return { status: "sent", weekday, items: summary.items.length };
}

/**
 * "Örneği bana gönder": bu haftanın özeti, yalnız tıklayan yöneticinin adresine, "Örnek · " konusuyla. Haftanın kaydına
 * ve geçmişe dokunmaz (asıl özeti engellemez); notification_log'a kendi satırı ("Son gönderimler"de görünür).
 */
export async function sendWeeklySampleTo(me: CurrentUser, now: Date): Promise<{ ok: true; to: string; items: number } | { ok: false; error: string }> {
  const { summary, allFailed, ozetDilde } = await buildWeekly(now, { budgetMs: 6_000 });
  if (allFailed) return { ok: false, error: WEEKLY_ALL_FAILED_TEXT };
  const notify = await loadNotifySettings();
  // Örnek de yöneticinin dilinde; kaydın konusu Türkçe
  const dil = await iletiDiliOf(me.id);
  const { subject } = renderWeekly(summary, { today: summary.week.day, sample: true });
  const ileti = renderWeekly(await ozetDilde(dil), { today: summary.week.day, sample: true, dil });
  const ms = Date.now();
  const res = await sendEmail({ from: resolveFrom(notify.from), to: [me.email], subject: ileti.subject, html: ileti.html, text: ileti.text, idempotencyKey: `haftalik-ornek-${ms}` }, { timeoutMs: 10_000, attempts: 1 });
  const error = res.ok ? null : sendFailureText(res);
  await getDb()
    .insert(s.notificationLog)
    .values({ key: `${WEEKLY_SAMPLE_PREFIX}${ms}`, subject, recipients: me.email, ok: res.ok, error: error ? cut(error) : null })
    .onConflictDoNothing()
    .catch((e) => console.error("[haftalik] örnek kaydı", e));
  return res.ok ? { ok: true, to: me.email, items: summary.items.length } : { ok: false, error: error! };
}

/** Ödemeler › E-posta bildirimleri › Haftalık özet satırı: açık mı, kime gider, bu haftanın durumu */
export async function loadWeeklyPanel(now: Date, dil: Dil = "tr"): Promise<{ enabled: boolean; recipients: string[]; status: string; onStatus: string }> {
  const week = weekInfo(businessDate(now));
  const db = getDb();
  const [settings, recipients, row, [lastOk], history, runs] = await Promise.all([
    loadWeeklySettings(),
    weeklyRecipients(),
    weekRow(week.id),
    db
      .select({ sentAt: s.notificationLog.sentAt })
      .from(s.notificationLog)
      .where(and(like(s.notificationLog.key, `${WEEKLY_LOG_PREFIX}%`), eq(s.notificationLog.ok, true)))
      .orderBy(desc(s.notificationLog.sentAt))
      .limit(1),
    loadWeeklyHistory(),
    // Bu haftanın sabah işleri (iş günü pazartesi 05:00'te başlar; İstanbul sabit UTC+3): kayıt yazmadan biten haftalık
    // adım (süre yetmedi, Resend yok, hiçbir bilgi okunamadı) yalnız burada görünür
    db
      .select({ startedAt: s.jobRuns.startedAt, steps: s.jobRuns.steps })
      .from(s.jobRuns)
      .where(and(eq(s.jobRuns.job, "gunluk"), gte(s.jobRuns.startedAt, new Date(`${week.monday}T05:00:00+03:00`))))
      .orderBy(desc(s.jobRuns.startedAt))
      .limit(10),
  ]);
  const run = runs.find((r) => r.steps?.weekly);
  const input = {
    week,
    row: asClaim(row),
    rowDay: row ? businessDate(row.sentAt) : null,
    weekSentAt: history.weeks[week.id]?.at ?? null,
    lastStep: run ? { day: businessDate(run.startedAt), code: run.steps!.weekly } : null,
    lastRunDay: runs[0] ? businessDate(runs[0].startedAt) : null,
    lastSentAt: lastOk?.sentAt.toISOString() ?? Object.values(history.weeks).map((w) => w.at).sort().at(-1) ?? null,
    now: now.getTime(),
    hourTR: trHour(now),
  };
  return {
    enabled: settings.enabled,
    recipients: recipients.map((r) => r.name),
    status: weeklyStatusText({ ...input, enabled: settings.enabled }, dil),
    // Anahtar açılırken gösterilen satır (sunucunun yanıtından önce): açıkken aynı kural
    onStatus: weeklyStatusText({ ...input, enabled: true }, dil),
  };
}
