import { NextResponse, type NextRequest } from "next/server";

import { asistanIzniStep, backupStep, countStep, dailyOutcome, digestStep, gunSonuStep, photosStep, quotaStep, reminderStep, requestsStep, stokDefteriStep, vardiyaStep, type CoreStep, type JobOutcome, type OptionalStep, type StepResult } from "@/lib/job-health";
import { KESINTI_ADIMI, KESINTI_KODU } from "@/lib/gunluk-telafi";
import { todayTR } from "@/lib/reminders";
import { weeklyStep, WEEKLY_DEADLINE_MS, type WeeklyRunResult } from "@/lib/weekly/core";
import { birDaha } from "@/server/jobs/bir-daha";
import { capped, JOB_SEND_DEADLINE_MS, JOB_TAIL_DEADLINE_MS, tailStepDeadline } from "@/server/jobs/capped";
import { rejectUnlessCron } from "@/server/jobs/cron-auth";
import type { AutoBackupResult } from "@/lib/backup/auto";
import type { QuotaCheckResult } from "@/lib/db-quota";
import { runAutoBackup } from "@/server/backup/auto";
import { runQuotaCheck } from "@/server/db-quota/check";
import { getDb } from "@/server/db";
import { kesintiSayisi } from "@/server/db/kapali";
import { pruneErrorLog } from "@/server/errors/store";
import { finishJobRun, parasutSyncedToday, recordJobRun, startJobRun } from "@/server/jobs/runs";
import { runStandingPermissions, type StandingSummary } from "@/server/kalici-izin";
import { standingWeekDue } from "@/server/kalici-izin-kayit";
import { dailyKaraoke } from "@/server/karaoke/history";
import { sinaAnahtarlar } from "@/server/asilpos/anahtar-uyumu";
import { asistanKayitlariniTemizle } from "@/server/asistan-ses/kayit";
import { asistanTelaffuzGuncelle } from "@/server/asistan-ses/telaffuz-sunucu";
import { catchUpAsilposDayEnds } from "@/server/asilpos/gun-sonu";
import { pruneMcp } from "@/server/mcp/store";
import { purgeExpiredStatements } from "@/server/mutabakat/store";
import { pushMonthEndCount } from "@/server/notify/count-push";
import { runReminderDigest } from "@/server/notify/digest";
import { birakilanlariTemizle } from "@/server/notify/gunde-bir";
import { kesintiHaberi } from "@/server/notify/kesinti-haberi";
import { pushReminderSummaries } from "@/server/notify/reminder-push";
import { configuredParasutAccounts } from "@/server/parasut/accounts";
import { syncParasutAccounts } from "@/server/parasut/sync";
import { syncSiteMenu } from "@/server/site-menu/sync";
import { syncSiteSales } from "@/server/site-sales/sync";
import { expireStaffRequests } from "@/server/staff-requests/core";
import { cleanupPhotos } from "@/server/storage/photos";
import { runLedgerDailyStep, type LedgerDailyRun } from "@/server/stok-defteri-gunluk";
import { pushPlanReminders } from "@/server/vardiya/notify";
import { runWeeklyStep } from "@/server/weekly/send";

// Her sabah 08:00–09:00 (05:00 UTC; Vercel Hobby'de saat esnek, bir saatlik pencere): sabah e-postası (ödemeler +
// Paraşüt'ten gelen yeni faturalar). Paraşüt eşitlemesi bir saat önce ayrı bir işte çalışır (/api/cron/parasut);
// o iş bu sabah başarıyla çalışmadıysa (atlandı, hata verdi) e-postadan önce burada bir kez daha denenir. Ardından
// kişisel hatırlatıcıların sabah bildirimi, karaoke rezervasyonlarının ve laffogato.net menüsünün (fiyat, Satışta /
// Tükendi; docs/SITE-MENU.md) günlük yedek eşitlemesi (ping kaçtıysa) ve laffogato.net'in online satışları (bu ay ve
// önceki iki ay: geç iadeler; salesMonthsToPull, docs/SITE-SATIS.md), süresi dolan fotoğrafların silinmesi (docs/FOTOGRAF.md),
// Claude bağlantısının eski kod, anahtar ve kayıtlarının temizliği (docs/CLAUDE-BAGLANTISI.md), saklama süresi dolan
// mutabakat ekstrelerinin silinmesi (bölüm kaldırıldı, süre işler; docs/arsiv/MUTABAKAT.md), hata kaydının 30 günden
// eski satırları (docs/HATA-KAYDI.md), sesli ve yazılı asistanın 90 günden eski görüşme ve oturum satırları
// (docs/ASISTAN-SES.md › Saklama) ve adlar değiştiyse asistanın telaffuz sözlüğü (Telaffuz sözlüğü), ayın son günü ay sonu stok sayımı bildirimi (tamamlanmadıysa). Pazartesi (gönderilemezse salı, çarşamba) yöneticilere haftalık özet
// (docs/HAFTALIK-OZET.md). Süresi dolan personel istekleri (kasadan
// çıkan) kapanır ve tuttukları fotoğraflar bırakılır (docs/ONAYLAR.md). Cuma–Pazar gelecek haftanın vardiyası yazılmamış
// şube için yöneticilere bildirim (docs/VARDIYA.md › Bildirimler). (ModPOS kasa föyünün çekimi 29 Kasım 2026'da
// kaldırıldı; docs/planlar/modpos-kaldirma.md.) Günlük tam yedek özel depoya yazılır; son 14 yedek ve son 8 haftanın birer yedeği kalır (docs/YEDEK.md ›
// Otomatik günlük yedek); veritabanının boyutu ölçülür, %70 ve %90 kota eşiği ilk geçildiğinde yöneticilere zil ve
// e-posta gider (docs/YEDEK.md › Veritabanı kotası). AsilPOS Uzaktan ve site panelin kasalara dağıttığı anahtarı
// kabul ediyor mu, sınanır (docs/ASILPOS.md › Anahtar değişimi; reddeden uç Ayarlar › AsilPOS'ta ve zilde uyarı olur).
// Sürekli stok defterinde açılış sayımı kesinleşen şubenin açılışı dondurulur, dönemi kapatan sayımı kesinleşen (ertesi ayın
// 11'i ya da Dönem kapanışı) şubenin dönemi kendiliğinden mühürlenir (docs/STOK-DEFTERI.md › Dönem mührü).
// Asıl yöneticinin Ayarlar'da verdiği asistan kalıcı izinleri günü gelince çalışır; izin yoksa hiçbir şey yazılmaz
// (docs/ASISTAN-ISLEMLER.md § 1.24).
// Her çalışma ve adımlarının sonucu job_runs'a yazılır (Ayarlar › Günlük işler); e-posta gidemezse ya da iş hiç
// çalışmazsa ertesi sabah Paraşüt işinin bekçisi söyler. Zaman bütçesi jobStart'tan: sabah e-postasının gönderimi en
// geç 48 sn'de kesilir (takılan Resend işlevi bitirmesin), kuyruk en geç 55 sn'de biter (src/server/jobs/capped.ts).
// Veritabanı bağlantısı yüzünden düşen adım süre kaldıysa bir kez daha denenir (src/server/jobs/bir-daha.ts); o gün hiç
// yapılamayan iş ya da adım için uç gün içinde bir kez daha çağrılır (src/server/jobs/telafi.ts). Bu yüzden ikinci çalışma
// hiçbir şeyi ikinci kez göndermemelidir: e-postalar ve bildirimler günlükteki anahtarlarıyla, sabah bildirimi ve sayım
// bildirimi günde bir kez sahiplenilerek (docs/BILDIRIMLER.md › Sabah işi yarım kaldıysa).
export const maxDuration = 60;


/**
 * Otomatik günlük yedeğin son anı (jobStart'tan sonra): iş başlarken başlar, öteki adımlarla aynı anda sürer; bu ana
 * kadar okuyamadıysa bırakır, ertesi sabah yeniden dener (docs/YEDEK.md › Otomatik günlük yedek)
 */
const BACKUP_DEADLINE_MS = 40_000;
/** Yedek adımının beklenme sınırı: son anın üstüne depoya yazma ve eskileri silme payı; kuyruğun 55 sn'sini aşmaz */
const BACKUP_CAP_MS = 50_000;
/**
 * Stok defteri adımının son başlama anı (jobStart'tan sonra): bundan sonra yeni açılış dondurmaya ya da mühre başlanmaz (bir
 * mühür birkaç saniye sürer, kilit beklemesi en çok 5 sn × kilit; kuyruğun 55 sn'sine pay kalır). Yapılacak işi olan şube "süre
 * yetmedi, sonraki koşuda" notunu alır (hata değil); işi olmayan şube hiçbir şey yazmaz
 */
const LEDGER_START_DEADLINE_MS = 40_000;
/**
 * Asistanın kalıcı izinlerinin son başlama anı (jobStart'tan sonra): bundan sonra yeni izne başlanmaz (önizleme, asıl eylem ve en
 * çok 8 sn doğrulama; kuyruğun 55 sn'sine pay kalır). Başlanamayan izin izni verenin zilinde "yapılamadı"dır
 */
const STANDING_START_DEADLINE_MS = 40_000;
/** Paraşüt eşitlemesi en çok bu kadar sürer; başlangıcı gecikmişse (hesaplar geç okundu) bitişi SYNC_END_MS'yi aşmaz */
const SYNC_MS = 35_000;
const SYNC_END_MS = 40_000;
/** Düşen eşitleme (hesapların okunması dahil) en geç bu anda bir kez daha denenir */
const SYNC_RETRY_MS = 20_000;

/** Sınırında bitmeyen iş adımının işareti (sınırlı) */
const BITMEDI = Symbol("süre doldu");

/** Site eşitlemelerinin sonucu adım koduna (hata metniyle) */
function siteStep(r: { status: string; error?: string; results?: { month: string; status: string; error?: string }[] }): StepResult {
  if (r.status !== "error") return { code: r.status };
  const months = (r.results ?? []).filter((x) => x.status === "error").map((x) => `${x.month}: ${x.error ?? "hata"}`);
  return { code: "error", error: r.error ?? (months.join(" · ") || null) };
}

export async function GET(request: NextRequest) {
  // Zaman bütçesinin başı: işlevin 60 sn'si istekle başlar
  const jobStart = Date.now();
  const denied = await rejectUnlessCron(request);
  if (denied) return denied;
  const kesintiBasi = kesintiSayisi();
  // İş adımının sınırı: dolarsa hatası yazılır, ayrıca kesinti sayılır. Bağlantıyı alıp yanıt vermeyen veritabanı bağlantı hatası
  // vermez, adım yalnız süresinde bitmez; gün içinde yeniden denenmezse o günün gün sonu e-postası hiç gitmezdi
  let suresiDoldu = false;
  const sinirli = <T,>(p: Promise<T>, ms: number, sonuc: T): Promise<T> =>
    capped<T | typeof BITMEDI>(p, ms, BITMEDI).then((r) => {
      if (r !== BITMEDI) return r as T;
      suresiDoldu = true;
      return sonuc;
    });
  const runId = await startJobRun("gunluk");
  // İş başlarken veritabanı kapalıydı: sahibe haber (günde en çok bir e-posta; docs/BILDIRIMLER.md › Veritabanı kapanınca haber). Yanında sürer,
  // öteki adımları bekletmez. Yanıt vermeyen veritabanında kaydın açılması 20 saniye sürer: beklemeden düşülür, yoksa göndermeye süre kalmaz
  const haberP = runId === null && kesintiSayisi() !== kesintiBasi ? capped(kesintiHaberi({ bekleMs: Math.max(0, jobStart + 15_000 - Date.now()), sonAn: jobStart + JOB_SEND_DEADLINE_MS }), Math.max(0, jobStart + BACKUP_CAP_MS - Date.now()), "gitmedi" as const) : null;
  // Otomatik günlük yedek (bugünün dosyası depoda yoksa) ve veritabanı kotası: yalnız burada ve bir kez başlar
  // (extras() iki kez çalışabilir), öteki adımları bekletmez; ikisi de hata fırlatmaz
  const backupP = sinirli<AutoBackupResult>(
    runAutoBackup(new Date(jobStart), { deadlineAt: jobStart + BACKUP_DEADLINE_MS }).catch((e: Error): AutoBackupResult => ({ status: "error", error: e.message })),
    BACKUP_CAP_MS,
    { status: "error", error: "süre doldu" },
  );
  const quotaP = sinirli<QuotaCheckResult>(
    runQuotaCheck(new Date(jobStart)).catch((e: Error): QuotaCheckResult => ({ status: "error", error: e.message })),
    BACKUP_CAP_MS,
    { status: "error", error: "süre doldu" },
  );
  // Şube başına Paraşüt hesabı: bugün eşitlenmemiş her hesap yeniden denenir (aynı firma iki kez çekilmez). Hesaplar
  // okunamazsa yalnız bu adım düşer, sabah e-postası ve öteki adımlar çalışır
  let alreadySynced = false;
  let sync: { ok: boolean; summary?: string; error?: string } | null = null;
  let syncStep: StepResult = { code: "off" };
  const syncIfNeeded = async () => {
    const accounts = await configuredParasutAccounts();
    if (!accounts.length) return;
    syncStep = { code: "today" };
    alreadySynced = await parasutSyncedToday(accounts.map((a) => a.id));
    if (!alreadySynced) {
      const synced = new Set((await Promise.all(accounts.map(async (a) => ((await parasutSyncedToday([a.id])) ? a.id : null)))).filter(Boolean));
      const r = await syncParasutAccounts("cron", { accounts, deadlineMs: Math.max(5_000, Math.min(SYNC_MS, jobStart + SYNC_END_MS - Date.now())), skip: (a) => synced.has(a) });
      sync = r.ok ? { ok: true, summary: r.summary } : { ok: false, error: r.error };
      syncStep = r.ok ? { code: "ok" } : "busy" in r && r.busy ? { code: "busy" } : { code: "error", error: r.error };
    }
  };
  try {
    await birDaha(syncIfNeeded, { sonAn: jobStart + SYNC_RETRY_MS, hepsi: true });
  } catch (e) {
    sync = { ok: false, error: (e as Error).message };
    syncStep = { code: "error", error: sync.error };
  }
  // Sürekli stok defteri (docs/STOK-DEFTERI.md › Dönem mührü; ST1-6 dilim 2b): açılışı kesinleşen şubenin açılışı dondurulur,
  // kapatan sayımı kesinleşen şubenin dönemi kendiliğinden mühürlenir. Paraşüt eşitlemesinden SONRA başlar (o sabah gelen geç
  // fatura mühre girsin), sabah e-postasıyla aynı anda sürer; yalnız burada ve bir kez başlar (extras() iki kez çalışabilir).
  // Şubeler sırayla ve birbirinden yalıtık, koşu başına şube başına en çok bir mühür (src/server/stok-defteri-gunluk.ts); hata
  // fırlatmaz. Kuyruk sınırında adım beklenmeden o ana kadarki sonuçla (`ledgerRun`) yazılır; o anda süren işlem iptal EDİLMEZ:
  // ya tamamlanır (yazılır; adımın notu "sürüyordu, sonucu ertesi sabah görünür" der) ya da işlev dondurulursa açık işlem boşta
  // süre sınırında (15 sn) sunucuda geri alınır, kilit bırakılır. Hangisi olduysa ertesi sabah görünür: mühürlenmiş dönem
  // ikinci kez yazılmaz, mühürlenmemişse yeniden denenir
  const ledgerRun: LedgerDailyRun = { branches: [] };
  const ledgerP = capped<LedgerDailyRun | { error: string } | null>(
    runLedgerDailyStep({ deadlineAt: jobStart + LEDGER_START_DEADLINE_MS, run: ledgerRun }).catch((e: Error) => ({ error: e.message })),
    jobStart + JOB_TAIL_DEADLINE_MS - Date.now(),
    null,
  ).then((r) => r ?? ledgerRun);
  // Kuyruktaki adım: veritabanı bağlantısı yüzünden düşerse kendi süresi içinde bir kez daha (3 sn'lik adımlarda süre yetmez)
  const dene = <T,>(is: () => Promise<T>) => birDaha(is, { sonAn: tailStepDeadline(jobStart) - 1_000 });
  // Kişisel hatırlatıcı bildirimi, karaoke ve menü eşitlemesi, online satışlar sabah e-postasını bekletmez, bozamaz;
  // her biri kendi hatasını yakalar, biri bozulsa öteki çalışır
  // Süresi dolan fotoğraflar: en çok 100 adet, kendi sınırında (en çok 8 sn, kuyruğun 55 sn'sini aşmadan)
  const photosTask = () => {
    const deadlineAt = tailStepDeadline(jobStart);
    return sinirli(
      dene(() => cleanupPhotos({ limit: 100, deadlineAt })).catch((e: Error) => ({ error: e.message })),
      deadlineAt - Date.now() + 500,
      { error: "süre doldu" },
    );
  };
  // Claude bağlantısının temizliği (süresi dolan kod ve anahtarlar, eski kayıtlar; docs/CLAUDE-BAGLANTISI.md): en çok
  // 3 sn, sonucu yalnız yanıtta (body.mcp). İş adımı değil: temizlik aksarsa "Günlük işler" uyarısı açılmaz
  const mcpTask = () =>
    capped(
      pruneMcp(getDb(), new Date())
        .then(() => "ok" as const)
        .catch((e: Error) => {
          console.error("[mcp] temizlik", e);
          return "error" as const;
        }),
      Math.min(3_000, tailStepDeadline(jobStart) - Date.now()),
      "süre doldu" as const,
    );
  // Mutabakat ekstrelerinin saklama süresi (KVKK; docs/arsiv/MUTABAKAT.md › Saklama): yüklendikten 90 gün sonra ekstre ve
  // satırları silinir. Bölüm 28 Kasım 2026'da kaldırıldı; daha önce yüklenenler için süre işlemeye devam eder. En çok
  // 3 sn, sonucu yalnız yanıtta (body.mutabakat); iş adımı değil, aksarsa ertesi gün yeniden
  const reconTask = () =>
    capped<number | "error" | "süre doldu">(
      purgeExpiredStatements(getDb(), todayTR()).catch((e: Error) => {
        console.error("[mutabakat] saklama süresi", e);
        return "error" as const;
      }),
      Math.min(3_000, tailStepDeadline(jobStart) - Date.now()),
      "süre doldu" as const,
    );
  // Hata kaydının saklama süresi (docs/HATA-KAYDI.md): 30 gündür görülmeyen satırlar ve 2000'i aşan en eskiler silinir,
  // kaydın başlangıcı yoksa yazılır. En çok 3 sn, sonucu yalnız yanıtta (body.hatalar); iş adımı değil, aksarsa ertesi gün
  const errorsTask = () =>
    capped<number | "error" | "süre doldu">(
      pruneErrorLog(getDb(), new Date()).catch((e: Error) => {
        console.error("[hata kaydı] saklama süresi", e.message);
        return "error" as const;
      }),
      Math.min(3_000, tailStepDeadline(jobStart) - Date.now()),
      "süre doldu" as const,
    );
  // Sesli ve yazılı asistanın saklama süresi (docs/ASISTAN-SES.md › Saklama): 90 günden eski görüşme dökümleri ve oturum
  // satırları silinir. En çok 3 sn, sonucu yalnız yanıtta (body.asistan); iş adımı değil, aksarsa ertesi gün yeniden
  const asistanTask = () =>
    capped<{ gorusme: number; oturum: number } | "error" | "süre doldu">(
      asistanKayitlariniTemizle(getDb(), new Date()).catch((e: Error) => {
        console.error("[asistan-ses] saklama süresi", e.message);
        return "error" as const;
      }),
      Math.min(3_000, tailStepDeadline(jobStart) - Date.now()),
      "süre doldu" as const,
    );
  // Asistanın telaffuz sözlüğü (docs/ASISTAN-SES.md › Telaffuz sözlüğü): adlar (şube, işletme, ürün, kategori) değiştiyse
  // sözlüğün tek sürümü yüklenir ve yalnız panelin ajanına bağlanır; aynıysa ElevenLabs'e hiç çağrı yok. Asistan kapalıysa ya
  // da ortam eksikse sessizce atlanır. En çok 20 sn (kuyruğun 55 sn sınırından ölçülür; tailStepDeadline 8 sn'ye keserdi: ilk
  // yükleme ElevenLabs'e art arda üç çağrı yapar), sonucu yalnız yanıtta (body.telaffuz); iş adımı değil, aksarsa ertesi gün
  const telaffuzTask = () =>
    capped<string>(
      asistanTelaffuzGuncelle(new Date())
        .then((r) => {
          if (r.durum !== "hata") return r.durum;
          console.error("[asistan-ses] telaffuz", r.hata);
          return `hata: ${r.hata}`;
        })
        .catch((e: Error) => {
          console.error("[asistan-ses] telaffuz", e.name);
          return "hata";
        }),
      Math.min(20_000, jobStart + JOB_TAIL_DEADLINE_MS - Date.now()),
      "süre doldu",
    );
  // Anahtar uyumu (docs/ASILPOS.md › Anahtar değişimi): Uzaktan ve site panelin kasalara dağıttığı anahtarı kabul ediyor
  // mu (iki imzalı GET, her biri en çok 8 sn). Sonucu yalnız yanıtta (body.anahtar: uç başına durum); iş adımı değil,
  // uyarısı Ayarlar › AsilPOS'ta ve zilde. Panel uç dağıtmıyorsa istek yok ("yok")
  const anahtarTask = () =>
    capped<Record<string, string> | "yok" | "error" | "süre doldu">(
      sinaAnahtarlar(getDb(), { tetik: "cron" })
        .then((r) => (r ? Object.fromEntries(Object.entries(r.sonuc).map(([h, x]) => [h, x?.durum ?? "-"])) : ("yok" as const)))
        .catch((e: Error) => {
          console.error("[asilpos anahtar] sınama", e.message);
          return "error" as const;
        }),
      Math.min(10_000, tailStepDeadline(jobStart) - Date.now()),
      "süre doldu" as const,
    );
  // Ay sonu stok sayımı bildirimi (ayın son günü, sayım tamamlanmadıysa): en çok 8 sn, kuyruğun 55 sn'sini aşmadan;
  // adım yalnız bildirim gönderilince yazılır
  const countTask = () =>
    sinirli(
      dene(() => pushMonthEndCount()).catch((e: Error) => ({ error: e.message })),
      Math.min(8_000, tailStepDeadline(jobStart) - Date.now()),
      { error: "süre doldu" },
    );
  // Haftalık özet (docs/HAFTALIK-OZET.md): sabah e-postasından sonra (bugün ilk kez bildirileni yinelemesin), kuyruktaki
  // öteki adımlarla aynı anda; kendi son anı jobStart + 52 sn (okuma 4 sn, gönderim tek deneme 4 sn), takılan veritabanı
  // için kuyruğun sınırında (55 sn) bırakılır. Adım yalnız çalıştığı gün yazılır, sonucu yanıtta (body.weekly)
  const weeklyTask = () =>
    sinirli<WeeklyRunResult>(
      dene(() => runWeeklyStep(new Date(), { deadlineAt: jobStart + WEEKLY_DEADLINE_MS })).catch((e: Error): WeeklyRunResult => ({ status: "error", weekday: 0, error: e.message })),
      jobStart + WEEKLY_DEADLINE_MS + 3_000 - Date.now(),
      { status: "error", weekday: 0, error: "süre doldu" },
    );
  // Personel istekleri (docs/ONAYLAR.md): süresi dolan bekleyen ve onaylanmış istekler "Süresi doldu" olur; en çok 3 sn,
  // kuyruğun 55 sn'sini aşmadan. Adım yalnız bir istek kapanınca ya da hata verince yazılır
  const requestsTask = () =>
    sinirli(
      expireStaffRequests(getDb(), new Date()).catch((e: Error) => ({ error: e.message })),
      Math.min(3_000, tailStepDeadline(jobStart) - Date.now()),
      { error: "süre doldu" },
    );
  // AsilPOS gün sonu (docs/ASILPOS.md › Gün sonu otomasyonu): son 7 günün Kasa raporu ve gün sonu e-postası eksikse
  // tamamlanır (gece gönderilemeyen e-posta, geçiş günü sonradan girildiyse eksik günler); işlenmiş gün bir şey göndermez.
  // İşi bekleyen günler önce ve yeniden eskiye (dünkü gün ilk), işlenmiş günler sona; son ana az kalınca yeni güne
  // başlanmaz (başlanamayan bekleyen gün adımda hata). E-posta tek deneme, kuyruğun 55 sn'sini aşmadan
  const gunSonuTask = () => {
    const deadlineAt = tailStepDeadline(jobStart);
    return sinirli(
      dene(() => catchUpAsilposDayEnds(getDb(), new Date(), { attempts: 1, deadlineAt })).catch((e: Error) => ({ error: e.message })),
      deadlineAt - Date.now() + 500,
      { error: "süre doldu" },
    );
  };
  // Vardiya (docs/VARDIYA.md › Bildirimler): Cuma–Pazar sabahı gelecek haftanın planı yazılmamış şube için yöneticilere
  // bildirim (şube ve gün başına bir kez); en çok 5 sn, kuyruğun 55 sn'sini aşmadan. Adım yalnız bildirim denenince yazılır.
  // Haftaya bu sabah vardiya yazabilecek kalıcı izin varsa önce o biter: izin haftayı doldururken "planı boş" denmesin. Öyle
  // bir izin yoksa beklenmez; izin adımı uzarsa hatırlatmaya kendi 5 sn'si kalacak kadar beklenir
  const vardiyaTask = async (izinSonu: () => Promise<unknown>) => {
    const izinVar = await capped(standingWeekDue(new Date()).catch(() => false), 3_000, false);
    if (izinVar) await capped(izinSonu(), jobStart + JOB_TAIL_DEADLINE_MS - 5_000 - Date.now(), null);
    return sinirli(
      dene(() => pushPlanReminders(getDb(), new Date())).catch((e: Error) => ({ error: e.message })),
      Math.min(5_000, tailStepDeadline(jobStart) - Date.now()),
      { error: "süre doldu" },
    );
  };
  // Asistanın kalıcı izinleri (docs/ASISTAN-ISLEMLER.md § 1.24; src/server/kalici-izin.ts): menü eşitlemesinden SONRA başlar
  // (izin ürünü Tükendi yapabilir; menünün çekimi eski durumu onun üstüne yazmasın) ve bir kez (extras() iki kez çalışabilir).
  // Eşitleme hata verdiyse "satışa aç" izni çalışmaz: panelin kopyası eskidir, yöneticinin gece kapattığı ürün açılabilirdi.
  // Aynı izin aynı gün iki kez çalışmaz: gün satırda üstlenilir, telafi yalnız çalışmamış olanı alır
  let izinP: Promise<StandingSummary | { error: string }> | null = null;
  const izinTask = (menu: { status: string }) =>
    (izinP ??= sinirli<StandingSummary | { error: string }>(
      runStandingPermissions(new Date(), { deadline: jobStart + STANDING_START_DEADLINE_MS, menuHatasi: menu.status === "error" }).catch((e: Error) => ({ error: e.message })),
      jobStart + JOB_TAIL_DEADLINE_MS - Date.now(),
      { error: "süre doldu" },
    ));
  const extras = async () => {
    const remindersP = dene(() => pushReminderSummaries()).catch((e: Error) => ({ error: e.message }));
    // Karaoke eşitlemesi ve KVKK: 3 × 366 günden eski oturumların adı ve notu silinir (docs/KARAOKE.md › KVKK); ardından
    // karaoke e-postaları (misafirin hatırlatması, personelin sabah listesi), kuyruğun 55 sn'sini aşmadan
    const karaokeP = dailyKaraoke({ mailDeadlineAt: jobStart + JOB_TAIL_DEADLINE_MS - 1_000 }).catch((e: Error) => ({ status: "error" as const, error: e.message }));
    const menuP = dene(() => syncSiteMenu("cron")).catch((e: Error) => ({ status: "error" as const, error: e.message }));
    const izinSonu = menuP.then(izinTask);
    const [reminders, karaoke, menu, sales, photos, mcp, count, weekly, requests, gunSonu, vardiya, backup, quota, ledger, mutabakat, hatalar, anahtar, izin, telaffuz, asistan] = await Promise.all([
      remindersP,
      karaokeP,
      menuP,
      dene(() => syncSiteSales()).catch((e: Error) => ({ status: "error" as const, error: e.message })),
      photosTask(),
      mcpTask(),
      countTask(),
      weeklyTask(),
      requestsTask(),
      gunSonuTask(),
      vardiyaTask(() => izinSonu),
      backupP,
      quotaP,
      ledgerP,
      reconTask(),
      errorsTask(),
      anahtarTask(),
      izinSonu,
      telaffuzTask(),
      asistanTask(),
    ]);
    const vardiyaResult = vardiyaStep(vardiya);
    const countResult = countStep(count);
    const weeklyResult = weeklyStep(weekly);
    const requestsResult = requestsStep(requests);
    const gunSonuResult = gunSonuStep(gunSonu);
    const backupResult = backupStep(backup);
    const quotaResult = quotaStep(quota);
    const ledgerResult = stokDefteriStep(ledger);
    const izinResult = asistanIzniStep(izin);
    const steps: Record<Exclude<CoreStep, "sync" | "digest">, StepResult> & Partial<Record<OptionalStep, StepResult>> = {
      reminders: reminderStep(reminders),
      karaoke: siteStep(karaoke),
      menu: siteStep(menu),
      sales: siteStep(sales),
      photos: photosStep(photos),
      ...(countResult ? { count: countResult } : {}),
      ...(weeklyResult ? { weekly: weeklyResult } : {}),
      ...(requestsResult ? { requests: requestsResult } : {}),
      ...(gunSonuResult ? { gunSonu: gunSonuResult } : {}),
      ...(vardiyaResult ? { vardiya: vardiyaResult } : {}),
      ...(backupResult ? { backup: backupResult } : {}),
      ...(quotaResult ? { quota: quotaResult } : {}),
      ...(ledgerResult ? { stokDefteri: ledgerResult } : {}),
      ...(izinResult ? { asistanIzni: izinResult } : {}),
    };
    return { body: { reminders, karaoke: karaoke.status, menu: menu.status, sales: sales.status, photos, mcp, requests, backup: backup.status, quota: quota.status === "ok" ? { pct: Math.floor(quota.pct), level: quota.level } : "error", stokDefteri: ledger, asistanIzni: izin, hatalar, anahtar, asistan, telaffuz, mutabakat }, steps, weekly: weekly.status };
  };
  let outcome: JobOutcome = { status: "error", steps: {}, message: "İş yarıda kaldı" };
  try {
    // Sistem bölümü (bu sabahki Paraşüt işi) eşitlemenin bugün yapılıp yapılmadığını söyler
    const result = await birDaha(() => runReminderDigest("cron", { syncedToday: alreadySynced || Boolean(sync?.ok), sendDeadlineAt: jobStart + JOB_SEND_DEADLINE_MS }), { sonAn: jobStart + JOB_SEND_DEADLINE_MS - 10_000 });
    // Süresi dolan ya da kesintide okunamayan bölüm yüzünden hiçbir e-posta gitmedi: gün içinde yeniden denensin
    if (result.status === "error" && result.gecici) suresiDoldu = true;
    const ex = await extras();
    outcome = dailyOutcome({ sync: syncStep, digest: digestStep(result), ...ex.steps });
    return NextResponse.json({ ...result, sync, ...ex.body, weekly: ex.weekly }, { status: result.status === "error" ? 500 : 200 });
  } catch (e) {
    const ex = await extras();
    outcome = dailyOutcome({ sync: syncStep, digest: { code: "error", error: (e as Error).message }, ...ex.steps });
    return NextResponse.json({ status: "error", error: (e as Error).message, sync, ...ex.body, weekly: ex.weekly }, { status: 500 });
  } finally {
    // Bir adım düştü ve iş sürerken veritabanı kesikti ya da yanıt vermedi (süresi dolan adım): gün içinde yeniden denensin (src/lib/gunluk-telafi.ts)
    if (outcome.status !== "ok" && (suresiDoldu || kesintiSayisi() !== kesintiBasi)) outcome.steps[KESINTI_ADIMI] = KESINTI_KODU;
    await birakilanlariTemizle();
    await haberP;
    // Kayıt açılamadıysa (veritabanı iş başlarken kapalıydı) sonuç tek satırda yazılır: iş yapıldıysa "çalışmadı" denmesin
    if (runId === null) await recordJobRun("gunluk", new Date(jobStart), outcome);
    else await finishJobRun(runId, outcome);
    // Başarıda da tek satır: Vercel günlüğünden işin çalıştığı görülür (job_runs'a bakmadan)
    console.info("[cron] gunluk", { status: outcome.status, ...outcome.steps, ms: Date.now() - jobStart });
  }
}
