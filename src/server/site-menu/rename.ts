import "server-only";

import { sql } from "drizzle-orm";

import { cleanSiteName } from "@/lib/site-menu/create";
import {
  buildRenameBody,
  nameProblem,
  planUndo,
  RENAME_BATCH_KEEP,
  renameFailureMessage,
  SITE_RENAME_UNSUPPORTED,
  type RenameBatch,
  type RenameBody,
} from "@/lib/site-menu/rename";
import { errorCode, errorField, parseSiteMenuAnswer, type SiteMenuItem } from "@/lib/site-menu/schema";
import { logActivity } from "@/server/actions/log";
import { UserError } from "@/server/actions/util";
import { getDb, schema as s } from "@/server/db";
import { siteLinkSecret } from "@/server/site-link";

import { LINK_OFF_ERROR } from "./link";
import { callSite, lockMenu, readMenuSyncState, readSiteSnapshot, replaceSnapshotItem, SiteRequestError, syncSiteMenu } from "./sync";

/**
 * Panel → site: laffogato.net'teki kalemin adı (docs/SITE-MENU.md › Sitedeki ad). Ad yalnız sitede durur; panel
 * kendi ürününün adını değiştirmez (iki taraf adları bilerek ayrı tutar, menu-yonetimi.md K15). Site kabul edince
 * yanıtın kalemi panelin kopyasına yazılır, işlem geçmişine düşer; toplu uygulamanın eski adları geri alma için saklanır
 * (integration_state › `menu_site_renames`). Kasa (AsilPOS) adı siteden aldığı için yeni ad kasaya da gider.
 */

const BATCHES_KEY = "menu_site_renames";
/** Aynı anda siteye giden yazım sayısı (40-50 kalem sayfanın süresine sığsın) */
const PARALLEL = 4;
/** Bir uygulamada en çok bu kadar kalem */
export const RENAME_MAX = 200;

export interface RenameChange {
  id: string;
  name: string;
  /** Sitenin beklenen şimdiki adı; verilmezse panelin kopyasındaki ad */
  expectName?: string;
}

export interface RenameResult {
  done: { id: string; from: string; to: string }[];
  failed: { id: string; name: string; error: string }[];
  /** Kopyada adı zaten istenen olan kalemler (istek gitmedi) */
  same: number;
}

/** Saklanan son uygulamalar, yeniden eskiye */
export async function readRenameBatches(db: Pick<ReturnType<typeof getDb>, "select"> = getDb()): Promise<RenameBatch[]> {
  const [row] = await db.select({ value: s.integrationState.value }).from(s.integrationState).where(sql`${s.integrationState.key} = ${BATCHES_KEY}`).limit(1);
  const v = row?.value as { batches?: unknown } | undefined;
  return Array.isArray(v?.batches) ? (v.batches as RenameBatch[]) : [];
}

async function writeRenameBatches(batches: RenameBatch[]): Promise<void> {
  const value = JSON.stringify({ batches: batches.slice(0, RENAME_BATCH_KEEP) });
  await getDb().execute(sql`
    insert into integration_state (key, value) values (${BATCHES_KEY}, ${value}::jsonb)
    on conflict (key) do update set value = ${value}::jsonb, updated_at = now()`);
}

/** Bağlantı ve sitenin desteği: anahtar yoksa ya da site `writes.name` duyurmadıysa UserError */
async function renameSecret(): Promise<string> {
  const secret = siteLinkSecret();
  if (!secret) throw new UserError(LINK_OFF_ERROR);
  if (!(await readMenuSyncState()).writesName) throw new UserError(SITE_RENAME_UNSUPPORTED);
  return secret;
}

/** Tek kalemin yazımı; başarıda sitenin döndürdüğü kalem (okunamadıysa null) */
async function postRename(secret: string, body: RenameBody): Promise<{ ok: true; item: SiteMenuItem | null } | { ok: false; error: string; stale: boolean }> {
  let res: Awaited<ReturnType<typeof callSite>>;
  try {
    res = await callSite(secret, "/api/panel/menu", { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof SiteRequestError) return { ok: false, error: renameFailureMessage(e.failure), stale: e.failure.kind === "timeout" };
    throw e;
  }
  if (res.ok) return { ok: true, item: parseSiteMenuAnswer(res.json) };
  const error = errorCode(res.json);
  const same = (res.json as { same?: { name?: unknown } } | null)?.same?.name;
  return {
    ok: false,
    error: renameFailureMessage({ kind: "http", status: res.status, field: errorField(res.json), error }, typeof same === "string" ? same.slice(0, 120) : null),
    stale: res.status === 409 && error === "stale",
  };
}

/**
 * Adları siteye yazar (her kalem ayrı istek, `expect` ile); başarılı olanlar kopyaya ve işlem geçmişine yazılır.
 * `batch`: toplu uygulama (ya da geri alma) kaydı saklansın mı. Hata bir kalemi düşürür, ötekiler sürer.
 */
export async function renameSiteItems(user: { id?: number; name: string }, changes: readonly RenameChange[], opts: { batch: boolean; undoOf?: string | null }): Promise<RenameResult> {
  if (!changes.length) throw new UserError("Değiştirilecek ad seçin");
  if (changes.length > RENAME_MAX) throw new UserError(`Bir seferde en çok ${RENAME_MAX} kalem`);
  for (const c of changes) {
    const problem = nameProblem(c.name);
    if (problem) throw new UserError(`${c.id}: ${problem}`);
  }
  if (new Set(changes.map((c) => c.id)).size !== changes.length) throw new UserError("Aynı kalem iki kez seçildi");
  const secret = await renameSecret();
  const snapshot = await readSiteSnapshot();
  const byId = new Map(snapshot.items.map((i) => [i.id, i]));
  const result: RenameResult = { done: [], failed: [], same: 0 };
  const queue: { change: RenameChange; from: string | null; body: RenameBody }[] = [];
  for (const c of changes) {
    const from = c.expectName ?? byId.get(c.id)?.name ?? null;
    const name = cleanSiteName(c.name);
    if (from === name) {
      result.same++;
      continue;
    }
    queue.push({ change: c, from, body: buildRenameBody({ id: c.id, name, actor: user.name, expectName: from }) });
  }
  const answered: SiteMenuItem[] = [];
  let anyStale = false;
  for (let i = 0; i < queue.length; i += PARALLEL) {
    const part = queue.slice(i, i + PARALLEL);
    const outs = await Promise.all(part.map((q) => postRename(secret, q.body)));
    outs.forEach((out, k) => {
      const q = part[k]!;
      if (out.ok) {
        result.done.push({ id: q.change.id, from: q.from ?? "", to: q.body.name });
        if (out.item) answered.push(out.item);
      } else {
        anyStale ||= out.stale;
        result.failed.push({ id: q.change.id, name: q.body.name, error: out.error });
      }
    });
  }
  if (answered.length) {
    await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      for (const item of answered) await replaceSnapshotItem(tx, item);
    });
  }
  // Başkasının değişikliği (409 stale) ya da zaman aşımı: sitenin güncel adları hemen okunur
  if (anyStale) {
    try {
      await syncSiteMenu("manual");
    } catch (e) {
      console.error("[menu] ad yazımından sonra çekme", e);
    }
  }
  if (result.done.length) {
    const lines = result.done.map((d) => `${d.id}: ${d.from || "?"} → ${d.to}`);
    const action = opts.undoOf ? "Sitedeki adlar geri alındı" : result.done.length > 1 ? "Sitedeki adlar değişti" : "Sitedeki ad değişti";
    await logActivity(user, action, `${result.done.length} kalem · ${lines.join("; ")}`);
    if (opts.batch) {
      const at = new Date().toISOString();
      const batches = await readRenameBatches();
      const next = batches.map((b) => (opts.undoOf && b.at === opts.undoOf ? { ...b, undoneAt: at } : b));
      await writeRenameBatches([{ at, by: user.name, rows: result.done, undoOf: opts.undoOf ?? null, undoneAt: null }, ...next]);
    }
  }
  return result;
}

/** Bir toplu uygulamayı geri alır: adı hâlâ uygulanan olan kalemler eski adına döner */
export async function undoRenameBatch(user: { id?: number; name: string }, at: string): Promise<RenameResult & { skipped: number }> {
  const batch = (await readRenameBatches()).find((b) => b.at === at);
  if (!batch) throw new UserError("Bu uygulama bulunamadı (en son 10 uygulama saklanır)");
  if (batch.undoneAt) throw new UserError("Bu uygulama zaten geri alındı");
  const plan = planUndo(batch, (await readSiteSnapshot()).items);
  if (!plan.changes.length) throw new UserError("Geri alınacak ad kalmadı: kalemlerin adı sitede sonradan değişmiş");
  const r = await renameSiteItems(user, plan.changes, { batch: true, undoOf: at });
  return { ...r, skipped: plan.skipped.length };
}
