import "server-only";

import { eq, sql } from "drizzle-orm";

import type { Icgoru } from "@/lib/calc/icgoruler";
import {
  INSIGHT_SUMMARY_KEY,
  INSIGHT_SUMMARY_MONTHLY_USD,
  INSIGHT_SUMMARY_SYSTEM,
  insightSummarySchema,
  parseStoredSummaries,
  summaryFor,
  summaryHash,
  summaryLines,
  summaryTask,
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

export type EnsureOutcome = "var" | "yazildi" | "bos" | "kapali" | "anahtar-yok" | "sinir" | "hata";

/** Kapsamın bugünkü özetini (yoksa) yazar; ne olduğunu döner (günlüğe ve teste) */
export async function ensureInsightSummary(o: { scope: string; scopeName: string; day: string; items: readonly Icgoru[]; userId: number | null }): Promise<EnsureOutcome> {
  if (!o.items.length) return "bos";
  if (!aiConfigured()) return "anahtar-yok";
  const settings = await loadAiSettings();
  if (!settings.enabled || !settings.insightSummary) return "kapali";
  if (await loadInsightSummary(o.scope, o.day)) return "var";
  if ((await summaryUsdThisMonth()) >= INSIGHT_SUMMARY_MONTHLY_USD) return "sinir";
  const lines = summaryLines(o.items);
  const res = await extractSummary({ userId: o.userId, system: INSIGHT_SUMMARY_SYSTEM, task: summaryTask(o.scopeName, lines), schema: insightSummarySchema, maxTokens: 1500 });
  if (!res.ok) return "hata";
  const entry: StoredSummary = { day: o.day, text: res.data.ozet.trim(), hash: summaryHash(lines), at: new Date().toISOString() };
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${INSIGHT_SUMMARY_KEY}))`);
    const [row] = await tx.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, INSIGHT_SUMMARY_KEY)).limit(1);
    const value = { ...parseStoredSummaries(row?.value), [o.scope]: entry };
    await tx.insert(s.integrationState).values({ key: INSIGHT_SUMMARY_KEY, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
  });
  return "yazildi";
}
