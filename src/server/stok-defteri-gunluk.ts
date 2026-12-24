import "server-only";

import { asc, eq } from "drizzle-orm";

import { BRANCH_PARAM } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { monthLabel } from "@/lib/format";
import { jobErrorEntry } from "@/lib/error-log";
import {
  incompleteSealKey,
  incompleteSealNotice,
  ledgerWorkByDate,
  OPENING_WRITE_FAILED_TEXT,
  SEAL_READ_FAILED_TEXT,
  sealBlockedShort,
  STOCK_LEDGER_PATH,
  type LedgerIncomplete,
  type SealBlocker,
} from "@/lib/stok-defteri";
import { personelIletiMetin } from "@/lib/personel-ileti-metin";
import { logActivity } from "@/server/actions/log";
import { listBranches } from "@/server/branches";
import { loadClosedPeriods } from "@/server/closed-period";
import { getDb, schema as s, type DB } from "@/server/db";
import { reportError } from "@/server/errors/store";
import { yoneticiAlicilari } from "@/server/notify/reachable";
import { sendPush } from "@/server/push/send";
import { AUTO_SEALER, finalizeLedgerOpening, sealLedgerPeriod } from "@/server/stok-defteri-muhur";
import { UserError } from "@/server/user-error";

/**
 * Sabah işinin sürekli stok adımı (ST1-6 dilim 2b; tasarım docs/planlar/surekli-stok.md §10.1, §18 satır 6-2): açık defter
 * dönemi olan her şube için
 *
 * 1. açılış sayımı kesinleştiyse ve açılış henüz dondurulmadıysa açılışı dondurur (`finalizeLedgerOpening`);
 * 2. dönemi kapatan sayım kesinleştiyse (ertesi ayın 11'i 05:00 ya da ay Dönem kapanışı ile kapandı; elle değil) dönemi
 *    `otomatik` adıyla mühürler (`sealLedgerPeriod`). **Bir koşuda şube başına en çok bir mühür:** birikmiş dönem varsa
 *    (iş günlerce çalışmadı ya da mühür uzun süre engellendi) sıradaki dönem sonraki koşuda mühürlenir, adımın notu bunu
 *    söyler. Aynı dönem iki kez mühürlenmez (çekirdek kilidin içinde yeniden bakar).
 *
 * Ön bakış ucuzdur (`ledgerWorkByDate`: dönem satırı ve kapalı aylar, model yok): kesinleşmiş açılış ya da kesinleşmiş bir ay
 * yoksa şubeye hiç inilmez (ayın çoğu sabahı). Kesinleşmemiş sayımda hiçbir şey yazılmaz.
 *
 * Mührün `bekliyor` türleri (src/lib/stok-defteri/muhur.ts SealWait): `kesinlesmedi` olağandır, yazılmaz; `gecici` (yarış, kilit
 * süresi) not olur, ertesi sabah yeniden bakılır; `engel` (maliyeti okunamayan transfer: kendiliğinden çözülmez, o transfer
 * iptal edilince kalkar) adımı HATA yapar (iş "kısmen": zil ve e-posta). Aynı koşuda yeniden denenmez.
 *
 * Eksik sayımda dönem sessizce uzamaz: kapatan tam sayım yok ama açılıştan sonra sayımı kesinleşmiş (eksik) bir ay varsa
 * (`kesinlesmedi` + `incomplete`) yöneticilere aynı yolla bildirim gider, dönem ve ay başına BİR KEZ (anahtar
 * `stok-eksik:<dönem>:<ay>`; sonraki sabahlar kayıt zaten var, ne bildirim ne işlem geçmişi ne not). Hata değil: adımın notu.
 *
 * Şubeler birbirinden yalıtıktır ve sırayla, şube kimliği sırasıyla işlenir: birinin hatası ya da bekleyişi öbürünü durdurmaz
 * (Tuzla ve Marina ayrı). Yazılan her açılış ve mühür işlem geçmişine "Sistem" adıyla düşer ve yöneticilere bildirim gider
 * (`announce`: bildirim kaydı ve telefon bildirimi). İkisi mühürden ayrı sarılır: düşerse şube hata olmaz, mühür başarıdır.
 *
 * Süre: sabah işinin kuyruğu jobStart + 55 sn'de biter (src/server/jobs/capped.ts). `deadlineAt`'ten sonra yeni bir açılış
 * dondurmaya ya da mühre başlanmaz: yapılacak iş varsa şube "süre yetmedi, sonraki koşuda" notunu alır (hata değil); yapılacak
 * işi olmayan şube hiçbir şey yazmaz. Sürmekte olan iş `busy`: adım beklenmeden yazılırsa (kuyruk sınırı) o şubede hangi işin
 * sürdüğü söylenir; o işlem ya tamamlanır ya geri alınır (işlemin boşta süre sınırı), sonucu ertesi sabah görünür.
 */

export interface LedgerDailyBranch {
  branchId: string;
  /** Şubenin adı (Tuzla, Marina) */
  branch: string;
  /** Açılış sayımı bu koşuda dondurulduysa ayı */
  frozen: string | null;
  /** Bu koşuda mühürlenen dönemin kapatan sayım ayı */
  sealed: string | null;
  /** Birikmiş dönem: mühürden sonra yeni dönemi kapatan sayım da kesinleşmişse ayı (sonraki koşuda mühürlenir) */
  next: string | null;
  /** Geçici bekleyiş (yarış, kilit süresi): nedeni; not, ertesi sabah yeniden */
  waiting: string | null;
  /** Kendiliğinden çözülmeyen engel: uzun açıklama (adımın notu, kartla aynı cümle) */
  blocked: string | null;
  /** Engelin kısa satırı (adımın hatası: zil ve e-posta keser; ne olduğu ve ne yapılacağı, şube adı hariç) */
  blockedShort: string | null;
  /** Engelin yapılandırılmış hâli (iki şube aynı sabah engellenirse adım tek kısa satır yazar) */
  blocker: SealBlocker | null;
  /** Eksik sayımda uzayan dönem: yalnız bildirimin bu koşuda İLK kez gittiği sabah (sonraki sabahlar null) */
  extended: Pick<LedgerIncomplete, "month" | "counted" | "total"> | null;
  /** Yapılacak iş vardı ama süre başlatmaya yetmedi (not, sonraki koşuda) */
  late: boolean;
  /** Şu an sürmekte olan iş (bitince null): adım beklenmeden yazılırsa hangi işin sürdüğü */
  busy: "acilis" | "muhur" | null;
  /** Hata metni */
  error: string | null;
}

export interface LedgerDailyRun {
  /** Yapılacak işi olabilen şubeler (ön bakış), şube kimliği sırasıyla */
  branches: LedgerDailyBranch[];
}

/**
 * Adımı çalıştırır. `run` verilirse sonuç ona yazılır (sabah işi süre dolup beklemeyi bırakırsa o ana kadarkini okur).
 * Hata fırlatmaz: şube başına yakalanır; açık dönemler okunamazsa fırlatır (çağıran adımı hata yazar)
 */
export async function runLedgerDailyStep(opts: { now?: Date; db?: DB; deadlineAt?: number; run?: LedgerDailyRun } = {}): Promise<LedgerDailyRun> {
  const db = opts.db ?? getDb();
  const run: LedgerDailyRun = opts.run ?? { branches: [] };
  // `now` her çağrıda yeniden: iş saatlerce sürmez, ama verilmişse (test) aynı an
  const now = () => opts.now ?? new Date();
  const timeLeft = () => opts.deadlineAt === undefined || Date.now() < opts.deadlineAt;
  const p = s.stockLedgerPeriods;
  const rows = await db
    .select({ branchId: p.branchId, openingCountMonth: p.openingCountMonth, openingLayers: p.openingLayers })
    .from(p)
    .where(eq(p.status, "acik"))
    .orderBy(asc(p.branchId));
  if (!rows.length) return run;
  const closed = Object.keys((await loadClosedPeriods(db)).months);
  const today = businessDate(now());
  const kutuk = await listBranches(db);
  const names = new Map(kutuk.map((b) => [b.id, b.name]));
  // Silinenler'deki şubenin defteri kendiliğinden dondurulmaz ve mühürlenmez (kayıtları olduğu gibi durur; geri alınınca sürer)
  const silinen = new Set(kutuk.filter((b) => b.deletedAt).map((b) => b.id));
  for (const row of rows) {
    if (silinen.has(row.branchId)) continue;
    const work = ledgerWorkByDate({ openingMonth: row.openingCountMonth, openingFrozen: row.openingLayers !== null, today, closedMonths: closed });
    if (!work.freeze && !work.seal) continue;
    const { branchId } = row;
    const name = names.get(branchId) ?? branchId;
    const out: LedgerDailyBranch = { branchId, branch: name, frozen: null, sealed: null, next: null, waiting: null, blocked: null, blockedShort: null, blocker: null, extended: null, late: false, busy: null, error: null };
    run.branches.push(out);
    let stage: "acilis" | "muhur" = "acilis";
    try {
      if (work.freeze) {
        if (!timeLeft()) {
          out.late = true;
          continue;
        }
        out.busy = "acilis";
        const frozen = await finalizeLedgerOpening(branchId, { now: now(), db }).finally(() => {
          out.busy = null;
        });
        if (frozen.status === "donduruldu") {
          out.frozen = frozen.month;
          await announce(db, {
            branchId,
            key: `stok-acilis:${frozen.periodId}`,
            action: "Sürekli stok açılışı kesinleşti",
            detail: `${name} · ${monthLabel(frozen.month)} sayımı (günlük iş)`,
            metin: (dil) => ({ title: personelIletiMetin(dil).bildirim.acilisBaslik(name, ortakBicim(dil).monthLabel(frozen.month)), body: personelIletiMetin(dil).bildirim.acilisGovde }),
          });
        } else if (frozen.status === "bekliyor" && frozen.wait === "gecici") {
          out.waiting = `açılış: ${frozen.reason}`;
        }
      }
      if (!work.seal) continue;
      if (!timeLeft()) {
        out.late = true;
        continue;
      }
      out.busy = "muhur";
      stage = "muhur";
      const res = await sealLedgerPeriod(branchId, { by: AUTO_SEALER, now: now(), db }).finally(() => {
        out.busy = null;
      });
      if (res.status === "muhurlendi") {
        out.sealed = res.closingMonth;
        out.next = res.next;
        await announce(db, {
          branchId,
          key: `stok-muhur:${res.periodId}`,
          action: "Sürekli stok dönemi mühürlendi",
          detail: `${name} · ${monthLabel(res.openingMonth)} → ${monthLabel(res.closingMonth)} sayımı; kendiliğinden (günlük iş)`,
          metin: (dil) => ({ title: personelIletiMetin(dil).bildirim.muhurBaslik(name, ortakBicim(dil).monthLabel(res.closingMonth)), body: personelIletiMetin(dil).bildirim.muhurGovde }),
        });
      } else if (res.status === "bekliyor" && res.wait === "engel") {
        out.blocked = res.reason;
        out.blockedShort = sealBlockedShort(res.blocker);
        out.blocker = res.blocker;
      } else if (res.status === "bekliyor" && res.wait === "gecici") {
        out.waiting = res.reason;
      } else if (res.status === "bekliyor" && res.wait === "kesinlesmedi" && res.incomplete) {
        // Sayımı kesinleşmiş ama eksik ay: dönem uzar. Ay başına bir bildirim; işlem geçmişi ve not yalnız ilk sabah
        const x = res.incomplete;
        const sent = await announce(db, {
          branchId,
          key: incompleteSealKey(x),
          action: "Sürekli stok dönemi mühürlenmedi (eksik sayım)",
          detail: `${name} · ${monthLabel(x.month)} sayımı ${x.counted} / ${x.total} kalem; dönem ${monthLabel(x.openingMonth)} sayımından beri açık (günlük iş)`,
          metin: (dil) => incompleteSealNotice(name, x, dil),
          once: true,
        });
        if (sent) out.extended = { month: x.month, counted: x.counted, total: x.total };
      }
      // `kesinlesmedi` (eksik ay yok) ve `yok`: olağan, yazılmaz
    } catch (e) {
      // Veritabanı hatası (okuma ya da yazım): iletisi SQL'i ve parametreleri (özet, açılış JSON'u) taşır; zile ve e-postaya
      // kısa sade satır gider, tam hata yalnız sunucu günlüğüne. Mührün yazım hatası sealLedgerPeriod'dan zaten sade iletiyle
      // döner: buraya ham veritabanı hatası olarak gelen mühür hatası hesabın OKUMA aşamasındadır (hiçbir şey yazılmadı)
      const db = isDbError(e);
      out.error = db ? (stage === "muhur" ? SEAL_READ_FAILED_TEXT : OPENING_WRITE_FAILED_TEXT) : (e as Error).message || "bilinmeyen hata";
      console.error("[stok-defteri] günlük iş", { branchId, stage, error: e });
      // Uygulamanın hata kaydına da (Ayarlar › Hata kaydı): ileti sorgunun yalnız SQL'ini taşır, parametreler alınmaz
      // (jobErrorEntry → describeError). Sade ileti (UserError: mührün yazımı düştü) sunucu tarafında zaten kaydedildi
      if (db || !(e instanceof UserError)) void reportError(() => jobErrorEntry(e, `Sabah işi · stok defteri (${stage === "muhur" ? "mühür" : "açılış"}) · ${name}`));
    }
  }
  return run;
}

/** Postgres'in ya da drizzle'ın sorgu hatası (zincirde: sarmalayıcı → drizzle → postgres) */
function isDbError(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && typeof cur === "object" && i < 4; cur = (cur as { cause?: unknown }).cause, i++) {
    const o = cur as { query?: unknown; name?: unknown };
    if (typeof o.query === "string" || o.name === "PostgresError") return true;
  }
  return false;
}

/**
 * Kendiliğinden yazılan açılış dondurma ya da mühür: işlem geçmişi ("Sistem") ve yöneticilere bildirim (var olan yol: bildirim
 * kaydı `notification_log`, Ödemeler › Son gönderimler'de görünür; etkin yöneticilerin bildirim açık cihazlarına, hatırlatıcı
 * konusuyla telefon bildirimi). Kayıt anahtarı dönem başınadır: aynı dönem için ikinci bildirim gitmez (kayıt bu yüzden
 * bildirimden ÖNCE yazılır). Bildirim hata verirse ya da hiçbir cihaza gidemezse kayıt `ok: false` ve nedeniyle güncellenir
 * (Son gönderimler "gitti" demesin). Hata fırlatmaz: düşerse günlüğe yazılır, açılış ya da mühür başarı sayılır.
 *
 * `once` (her sabah yeniden denk gelen durum: eksik sayım): işlem geçmişi de yalnız kayıt bu koşuda alınınca yazılır (her sabah
 * yeni satır olmasın). Açılış ve mühür bir kez olur: geçmişe kayıttan bağımsız yazılır. Kayıt bu koşuda alındıysa true
 */
async function announce(db: DB, a: { branchId: string; key: string; action: string; detail: string; metin: (dil: Dil) => { title: string; body: string }; once?: boolean }): Promise<boolean> {
  const log = async () => {
    try {
      await logActivity(null, a.action, a.detail, { branchId: a.branchId });
    } catch (e) {
      console.error("[stok-defteri] günlük iş: işlem geçmişine yazılamadı", { branchId: a.branchId, error: (e as Error).message });
    }
  };
  if (!a.once) await log();
  let claimed: { id: number } | undefined;
  try {
    [claimed] = await db
      .insert(s.notificationLog)
      .values({ key: a.key, channel: "push", subject: a.metin("tr").title, recipients: "(yöneticiler)", ok: true, branchId: a.branchId })
      .onConflictDoNothing()
      .returning({ id: s.notificationLog.id });
    if (!claimed) return false;
    if (a.once) await log();
    // Şubelerle sınırlı yönetici yalnız kendi şubesinin defterinde
    const admins = await yoneticiAlicilari(db, a.branchId);
    if (!admins.length) return true;
    const url = `${STOCK_LEDGER_PATH}?${BRANCH_PARAM}=${encodeURIComponent(a.branchId)}`;
    const r = await sendPush("reminders", (dil) => ({ kind: "reminders", ...a.metin(dil), url, tag: a.key }), { userIds: admins, ttl: 24 * 3600, urgency: "normal" });
    if (r.failed > 0 && r.sent === 0) await markFailed(db, claimed.id, `${r.failed} cihaza gönderilemedi`);
  } catch (e) {
    const error = (e as Error).message || "bilinmeyen hata";
    console.error("[stok-defteri] günlük iş: bildirim gönderilemedi", { branchId: a.branchId, error });
    if (claimed) await markFailed(db, claimed.id, error);
  }
  return !!claimed;
}

/** Bildirim kaydını gitmedi olarak işaretler (hata fırlatmaz: kayıt da yazılamazsa yalnız günlüğe) */
async function markFailed(db: DB, id: number, error: string): Promise<void> {
  try {
    await db.update(s.notificationLog).set({ ok: false, error: error.slice(0, 300) }).where(eq(s.notificationLog.id, id));
  } catch (e) {
    console.error("[stok-defteri] günlük iş: bildirim kaydı güncellenemedi", { id, error: (e as Error).message });
  }
}
