import "server-only";

import { eq, sql } from "drizzle-orm";

import type { Icgoru } from "@/lib/calc/icgoruler";
import {
  clipSummary,
  INSIGHT_SUMMARY_KEY,
  INSIGHT_SUMMARY_MONTHLY_USD,
  INSIGHT_SUMMARY_SCOPE_TRIES,
  INSIGHT_SUMMARY_SYSTEM,
  INSIGHT_SUMMARY_TRIES_KEY,
  insightSummarySchema,
  parseStoredSummaries,
  summaryFor,
  summaryHash,
  summaryLines,
  summaryTask,
  triesFor,
  type StoredSummary,
} from "@/lib/icgoru-ozeti";
import { aiConfigured, extractSummary, loadAiSettings, summaryUsdThisMonth } from "@/server/ai/claude";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * İçgörülerin günlük yapay zekâ özeti (AI1 Katman 2; docs/ICGORULER.md › Günlük özet): okuma ve yazma. Genel bakış sayfası
 * çizildikten sonra (`after`) `ensureInsightSummary` çağrılır: kapsamın bugünkü özeti yoksa, ayar açıksa, anahtar varsa ve
 * aylık tutar sınırı dolmadıysa bir kez yazılır ve saklanır; sonraki açılışta kartta görünür. Hiçbir hata sayfayı etkilemez.
 */

type Reader = Pick<DB, "select">;

export async function loadInsightSummary(scope: string, day: string, db: Reader = getDb()): Promise<StoredSummary | null> {
  const [row] = await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, INSIGHT_SUMMARY_KEY)).limit(1);
  return summaryFor(row?.value, scope, day);
}

/** Ayarlar › Fotoğraftan okuma › İçgörü özeti açık mı (kapalıyken bugünkü kayıtlı özet de gösterilmez); okunamazsa kapalı */
export async function insightSummaryOn(): Promise<boolean> {
  const settings = await loadAiSettings().catch(() => null);
  return !!settings?.enabled && !!settings.insightSummary;
}

export type EnsureOutcome = "var" | "yazildi" | "bos" | "kapali" | "anahtar-yok" | "sinir" | "deneme-bitti" | "mesgul" | "hata";

/**
 * Kapsamın bugünkü denemesini sayar (kilit altında; `-1` meşgul çıkan denemeyi geri verir); pay dolmuşsa false. Deneme çağrıdan önce yazılır: aynı anda açılan
 * iki sekme de sayılır
 */
async function takeTry(scope: string, day: string, delta: 1 | -1 = 1): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${INSIGHT_SUMMARY_TRIES_KEY}))`);
    const [row] = await tx.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, INSIGHT_SUMMARY_TRIES_KEY)).limit(1);
    const n = triesFor(row?.value, scope, day);
    if (delta > 0 && n >= INSIGHT_SUMMARY_SCOPE_TRIES) return false;
    const old = row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? (row.value as Record<string, unknown>) : {};
    // Yalnız bugünün kayıtları kalır (dünkü kapsamlar birikmez)
    const kept = Object.fromEntries(Object.entries(old).filter(([, v]) => (v as { day?: unknown } | null)?.day === day));
    const value = { ...kept, [scope]: { day, n: Math.max(0, n + delta) } };
    await tx.insert(s.integrationState).values({ key: INSIGHT_SUMMARY_TRIES_KEY, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
    return true;
  });
}

/** Kapsamın bugünkü özetini (yoksa) yazar; ne olduğunu döner (günlüğe ve teste) */
export async function ensureInsightSummary(o: { scope: string; scopeName: string; day: string; items: readonly Icgoru[]; userId: number | null }): Promise<EnsureOutcome> {
  if (!o.items.length) return "bos";
  if (!aiConfigured()) return "anahtar-yok";
  const settings = await loadAiSettings();
  if (!settings.enabled || !settings.insightSummary) return "kapali";
  if (await loadInsightSummary(o.scope, o.day)) return "var";
  if ((await summaryUsdThisMonth()) >= INSIGHT_SUMMARY_MONTHLY_USD) return "sinir";
  if (!(await takeTry(o.scope, o.day))) return "deneme-bitti";
  const lines = summaryLines(o.items);
  // Sınır düşünmeyi ve yanıtı birlikte kapsar: düşünme uzarsa yanıt yarım kalmasın diye geniş (çağrı başı maliyet yine ≈ 0,001 $)
  const res = await extractSummary({ userId: o.userId, system: INSIGHT_SUMMARY_SYSTEM, task: summaryTask(o.scopeName, lines), schema: insightSummarySchema, maxTokens: 3000 });
  // Başka sekmenin çağrısı sürüyor: hata değil (o yazar), sonraki açılışta görünür
  if (!res.ok && res.code === "busy") {
    await takeTry(o.scope, o.day, -1);
    return "mesgul";
  }
  if (!res.ok) return "hata";
  const entry: StoredSummary = { day: o.day, text: clipSummary(res.data.ozet), hash: summaryHash(lines), at: new Date().toISOString() };
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${INSIGHT_SUMMARY_KEY}))`);
    const [row] = await tx.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, INSIGHT_SUMMARY_KEY)).limit(1);
    const value = { ...parseStoredSummaries(row?.value), [o.scope]: entry };
    await tx.insert(s.integrationState).values({ key: INSIGHT_SUMMARY_KEY, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
  });
  return "yazildi";
}
