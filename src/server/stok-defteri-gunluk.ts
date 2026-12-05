import "server-only";

import { asc, eq } from "drizzle-orm";

import { monthLabel } from "@/lib/format";
import { listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { AUTO_SEALER, finalizeLedgerOpening, sealLedgerPeriod } from "@/server/stok-defteri-muhur";
import { logActivity } from "@/server/actions/log";

/**
 * Sabah işinin sürekli stok adımı (ST1-6 dilim 2b; tasarım docs/planlar/surekli-stok.md §10.1, §18 satır 6-2): açık defter
 * dönemi olan her şube için
 *
 * 1. açılış sayımı kesinleştiyse ve açılış henüz dondurulmadıysa açılışı dondurur (`finalizeLedgerOpening`);
 * 2. dönemi kapatan sayım kesinleştiyse (ertesi ayın 11'i 05:00 ya da ay Dönem kapanışı ile kapandı; elle değil) dönemi
 *    `otomatik` adıyla mühürler (`sealLedgerPeriod`). Mühürden sonra yeni dönemin kapatan sayımı da kesinleşmişse (iş günlerce
 *    çalışmadı ya da mühür uzun süre bekledi) aynı koşuda o da mühürlenir: iş her koşuda şubeyi yetişmiş duruma getirir, aynı
 *    gün ikinci koşu bir şey yazmaz.
 *
 * Kesinleşmemiş sayımda hiçbir şey yazılmaz (iki çekirdek de yazmadan döner). `bekliyor` hata değildir ve aynı koşuda YENİDEN
 * DENENMEZ: okunamayan transferin (durdurulup yeniden başlatılan gönderen) engeli kendiliğinden çözülmez, yalnız o transfer
 * iptal edilince kalkar (plan §18 "Sonraki dilimlere notlar"); nedeni adımın notuna yazılır, ertesi sabah yeniden bakılır.
 *
 * Şubeler birbirinden yalıtıktır ve sırayla, şube kimliği sırasıyla işlenir: birinin hatası ya da `bekliyor`u öbürünü
 * durdurmaz (Tuzla ve Marina ayrı). Tekrar güvenli: çekirdekler şubenin defter kilidini alır ve dondurulmuş açılışa ya da
 * mühürlü döneme ikinci kez yazmaz. Yazılan her açılış ve mühür işlem geçmişine "Sistem" adıyla düşer.
 *
 * Süre: sabah işinin kuyruğu jobStart + 55 sn'de biter (src/server/jobs/capped.ts). `deadlineAt`'ten sonra yeni şubeye ya da
 * yeni mühre başlanmaz; başlanamayan şube `left`'e yazılır (adım hata verir, ertesi sabah yeniden). Sürmekte olan iş `running`
 * (süre dolarsa hangi şubede kaldığı söylenir).
 */

/** Bir koşuda bir şubede en çok bu kadar mühür (yetişme; normalde 0 ya da 1) */
const MAX_SEALS_PER_RUN = 3;

export interface LedgerDailyBranch {
  branchId: string;
  /** Şubenin adı (Tuzla, Marina) */
  branch: string;
  /** Açılış sayımı bu koşuda dondurulduysa ayı */
  frozen: string | null;
  /** Bu koşuda mühürlenen dönemlerin kapatan sayım ayları (sırayla) */
  sealed: string[];
  /** Sayım kesinleşmiş ama mühür yazılamadı: nedeni (hata değil, aynı koşuda yeniden denenmez) */
  waiting: string | null;
  /** Hata metni */
  error: string | null;
}

export interface LedgerDailyRun {
  branches: LedgerDailyBranch[];
  /** Süre yetmediği için başlanamayan şubelerin adı */
  left: string[];
  /** Şu an işlenen şubenin adı (bitince null): süre dolup adım beklenmeden kesilirse hangi şubede kaldığı */
  running: string | null;
}

/**
 * Adımı çalıştırır. `run` verilirse sonuç ona yazılır (sabah işi süre dolup beklemeyi bırakırsa o ana kadarkini okur).
 * Hata fırlatmaz: şube başına yakalanır; şubelerin listesi okunamazsa fırlatır (çağıran adımı hata yazar)
 */
export async function runLedgerDailyStep(opts: { now?: Date; db?: DB; deadlineAt?: number; run?: LedgerDailyRun } = {}): Promise<LedgerDailyRun> {
  const db = opts.db ?? getDb();
  const run: LedgerDailyRun = opts.run ?? { branches: [], left: [], running: null };
  const timeLeft = () => opts.deadlineAt === undefined || Date.now() < opts.deadlineAt;
  const rows = await db
    .selectDistinct({ branchId: s.stockLedgerPeriods.branchId })
    .from(s.stockLedgerPeriods)
    .where(eq(s.stockLedgerPeriods.status, "acik"))
    .orderBy(asc(s.stockLedgerPeriods.branchId));
  const names = new Map((await listBranches(db)).map((b) => [b.id, b.name]));
  for (const { branchId } of rows) {
    const name = names.get(branchId) ?? branchId;
    if (!timeLeft()) {
      run.left.push(name);
      continue;
    }
    const out: LedgerDailyBranch = { branchId, branch: name, frozen: null, sealed: [], waiting: null, error: null };
    run.branches.push(out);
    run.running = name;
    try {
      // `now` her çağrıda yeniden: iş saatlerce sürmez, ama verilmişse (test) aynı an
      const now = () => opts.now ?? new Date();
      const frozen = await finalizeLedgerOpening(branchId, { now: now(), db });
      if (frozen.status === "donduruldu") {
        out.frozen = frozen.month;
        await logActivity(null, "Sürekli stok açılışı kesinleşti", `${name} · ${monthLabel(frozen.month)} sayımı (günlük iş)`, { branchId });
      }
      for (let i = 0; i < MAX_SEALS_PER_RUN; i++) {
        if (!timeLeft()) {
          run.left.push(name);
          break;
        }
        const res = await sealLedgerPeriod(branchId, { by: AUTO_SEALER, now: now(), db });
        if (res.status === "muhurlendi") {
          out.sealed.push(res.closingMonth);
          await logActivity(
            null,
            "Sürekli stok dönemi mühürlendi",
            `${name} · ${monthLabel(res.openingMonth)} → ${monthLabel(res.closingMonth)} sayımı; kendiliğinden (günlük iş)`,
            { branchId },
          );
          continue;
        }
        // Kesinleşmemiş ya da kapatan sayımı olmayan dönem: olağan, bildirilmez. Öteki bekleyiş nedeniyle yazılır, yeniden denenmez
        if (res.status === "bekliyor" && !res.notFinal) out.waiting = res.reason;
        break;
      }
    } catch (e) {
      out.error = (e as Error).message || "bilinmeyen hata";
      console.error("[stok-defteri] günlük iş", { branchId, error: out.error });
    }
    run.running = null;
  }
  return run;
}
