import "server-only";

import { eq, inArray } from "drizzle-orm";

import { runSiteGroups, pushFailureOf, type SiteWriteOutcome } from "@/lib/prices/bulk";
import { pinRecordKey, pinRow, parsePinRecord, samePin, unpinPlan, type PinRecord } from "@/lib/prices/pin";
import type { SlotPrices } from "@/lib/prices/branch";
import { UserError } from "@/server/actions/util";
import { getDb, schema as s } from "@/server/db";
import { writePanelBranchRow } from "@/server/menu/sale-items";
import { lockMenu } from "@/server/site-menu/sync";

import { CHANGED_ERROR } from "./batch";
import { writeBranchRow } from "./branch-write";

/**
 * Bugünkü fiyatları şubeye sabitle ve geri alması (Fiyatlar › Şube fiyatı; docs/FIYATLAR.md › Sabitleme; saf kural
 * src/lib/prices/pin.ts). Siteye bağlı kalemin satırı önce siteye gider (şube fiyatı yazımının yolu,
 * src/server/prices/branch-write.ts › writeBranchRow), bağsız kalemin satırı panelde (`sale_item_branch_prices`). Bütün
 * satırlar aynı anda ("Hemen", sunucunun saati) yazılır; şubenin son sabitlemesi integration_state'te tutulur, geri alma
 * onunla kalemleri bulur. Kısmi sonuç hata değildir: yazılanlar, yazılamayanlar (nedeniyle) ve atlananlar döner.
 */

export interface PinSeen {
  site: { id: string; M: number; L: number }[];
  panel: { saleItemId: number; M: number; L: number }[];
}

export interface PinResult {
  at: string;
  applied: { name: string; price?: SlotPrices }[];
  failed: { name: string; reason: string }[];
  skipped: { name: string; reason: string }[];
  siteDown: boolean;
}

/** Kalem artık sabitlenecek durumda değil (kendi fiyatı yazılmış) ya da geri alınmayacak: atlanır, hata sayılmaz */
class Skip extends UserError {}

const DEADLINE_MS = 40_000;
const SITE_CONCURRENCY = 4;

/** "Hemen": sunucunun saati, saniyeye yuvarlı (Şube fiyatı'nın Hemen'iyle aynı) */
const serverNow = () => new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();

export async function loadPinRecord(branchId: string): Promise<PinRecord | null> {
  const [row] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, pinRecordKey(branchId))).limit(1);
  return parsePinRecord(row?.value);
}

async function savePinRecord(branchId: string, value: PinRecord): Promise<void> {
  await getDb()
    .insert(s.integrationState)
    .values({ key: pinRecordKey(branchId), value })
    .onConflictDoUpdate({ target: s.integrationState.key, set: { value, updatedAt: new Date() } });
}

/**
 * Siteye bağlı kalemlerin yazımı: her kalem tek istek, sıra ve devre kesici toplu değişikliğinkiyle aynı (runSiteGroups).
 * `make` hata atarsa (Skip ya da UserError) kalem yazılmaz
 */
async function runSite<T extends { id: string }>(
  items: readonly T[],
  write: (item: T) => Promise<{ name: string }>,
  out: PinResult,
  names: Map<string, string>,
  onApplied: (item: T, name: string) => void,
  onFailed: (item: T) => void,
): Promise<void> {
  const started = Date.now();
  const run = await runSiteGroups(
    items.map((i) => [i]),
    async (item): Promise<SiteWriteOutcome> => {
      try {
        const w = await write(item);
        onApplied(item, w.name);
        return { ok: true };
      } catch (e) {
        const name = names.get(item.id) ?? item.id;
        if (e instanceof Skip) {
          out.skipped.push({ name, reason: e.message });
          return { ok: true };
        }
        const reason = e instanceof UserError ? e.message : "İşlem tamamlanamadı; tekrar deneyin";
        if (!(e instanceof UserError)) console.error("[sube-sabitle] site yazımı", e);
        return { ok: false, reason, failure: pushFailureOf(e) };
      }
    },
    { concurrency: SITE_CONCURRENCY, deadline: started + DEADLINE_MS },
  );
  for (const f of run.failed) {
    out.failed.push({ name: names.get(f.item.id) ?? f.item.id, reason: f.reason });
    onFailed(f.item);
  }
  out.siteDown = run.siteDown;
}

/** Bağsız kalemlerin yazımı: tek işlemde, menü kilidi altında; kaleme özgü hata öteki kalemleri durdurmaz */
async function runPanel<T extends { saleItemId: number }>(
  items: readonly T[],
  write: (tx: Parameters<typeof writePanelBranchRow>[0], item: T) => Promise<{ name: string }>,
  out: PinResult,
  onApplied: (item: T, name: string) => void,
  onFailed: (item: T) => void,
): Promise<void> {
  if (!items.length) return;
  const named = await getDb()
    .select({ id: s.saleItems.id, name: s.saleItems.name })
    .from(s.saleItems)
    .where(
      inArray(
        s.saleItems.id,
        items.map((i) => i.saleItemId),
      ),
    );
  const nameOf = (id: number) => named.find((n) => n.id === id)?.name ?? `Ürün #${id}`;
  await getDb().transaction(async (tx) => {
    await lockMenu(tx);
    for (const item of items) {
      try {
        const w = await write(tx, item);
        onApplied(item, w.name);
      } catch (e) {
        // UserError yazımdan önce atılır (okuma ve denetim): işlem bozulmaz, öteki kalemler sürer
        if (!(e instanceof UserError)) throw e;
        if (e instanceof Skip) out.skipped.push({ name: nameOf(item.saleItemId), reason: e.message });
        else {
          out.failed.push({ name: nameOf(item.saleItemId), reason: e.message });
          onFailed(item);
        }
      }
    }
  });
}

/**
 * Şubenin tabanı izleyen kalemlerini bugünkü fiyatlarıyla sabitler. Yalnız önizlemede görülen (`seen`) kalemler yazılır;
 * sunucu şubenin şu anki fiyatını yeniden hesaplar: görülenden farklıysa (bu arada Tuzla'nın fiyatı değişti) o kalem
 * yazılmaz, artık tabanı izlemiyorsa atlanır. Fiyat hiçbir kalemde değişmez (pinRow)
 */
export async function pinBranchPrices(user: { name: string }, branchId: string, seen: PinSeen): Promise<PinResult> {
  const at = serverNow();
  const t = Date.parse(at);
  const out: PinResult = { at, applied: [], failed: [], skipped: [], siteDown: false };
  const siteIds: string[] = [];
  const panelIds: number[] = [];
  const actor = `${user.name} (Sabitleme)`;
  const names = new Map<string, string>();
  await runSite(
    seen.site,
    (item) =>
      writeBranchRow(
        actor,
        {
          siteMenuId: item.id,
          branch: branchId,
          effectiveFrom: at,
          make: (siteItem, rows) => {
            names.set(item.id, siteItem.name);
            const row = pinRow(siteItem, rows, t);
            if (!row) throw new Skip("Şubenin kendi fiyatı zaten var");
            if (!samePin(item, row)) throw new UserError(CHANGED_ERROR);
            return row;
          },
        },
        "sabitlenmedi",
      ),
    out,
    names,
    (item, name) => {
      siteIds.push(item.id);
      out.applied.push({ name, price: { M: item.M, L: item.L } });
    },
    () => {},
  );
  await runPanel(
    seen.panel,
    (tx, item) =>
      writePanelBranchRow(tx, {
        saleItemId: item.saleItemId,
        branchId,
        effectiveFrom: at,
        by: actor,
        make: (base, rows) => {
          const row = pinRow(base, rows, t);
          if (!row) throw new Skip("Şubenin kendi fiyatı zaten var");
          if (!samePin(item, row)) throw new UserError(CHANGED_ERROR);
          return row;
        },
      }),
    out,
    (item, name) => {
      panelIds.push(item.saleItemId);
      out.applied.push({ name, price: { M: item.M, L: item.L } });
    },
    () => {},
  );
  if (siteIds.length || panelIds.length) await savePinRecord(branchId, { at, by: user.name, siteIds, panelIds, undoneAt: null });
  return out;
}

/**
 * Şubenin son sabitlemesini geri alır: sabitleme satırı hâlâ geçerli satırsa sabitlemeden önceki satır şimdi yeniden
 * yazılır (unpinPlan; kalem yine tabanı izler). Arada fiyatı değişen kaleme dokunulmaz. Geri alma kendisi geri alınmaz
 */
export async function unpinBranchPrices(user: { name: string }, branchId: string): Promise<PinResult & { record: PinRecord }> {
  const record = await loadPinRecord(branchId);
  if (!record || record.undoneAt) throw new UserError("Geri alınacak sabitleme yok; sayfayı yenileyin");
  const now = serverNow();
  const t = Date.parse(now);
  if (!(t > Date.parse(record.at))) throw new UserError("Sabitleme az önce yazıldı; bir saniye sonra tekrar deneyin");
  const out: PinResult = { at: now, applied: [], failed: [], skipped: [], siteDown: false };
  const actor = `${user.name} (Sabitleme geri alındı)`;
  const names = new Map<string, string>();
  const failedSite: string[] = [];
  const failedPanel: number[] = [];
  const plan = <R extends { priceMinor: number | null; priceMinorL: number; effectiveFrom: string }>(rows: readonly R[]) => {
    const p = unpinPlan(rows, record.at, t);
    if (p.kind === "skip") throw new Skip(p.reason);
    return p.row;
  };
  await runSite(
    record.siteIds.map((id) => ({ id })),
    (item) =>
      writeBranchRow(
        actor,
        {
          siteMenuId: item.id,
          branch: branchId,
          effectiveFrom: now,
          make: (siteItem, rows) => {
            names.set(item.id, siteItem.name);
            return plan(rows);
          },
        },
        "geri alınmadı",
      ),
    out,
    names,
    (_item, name) => out.applied.push({ name }),
    (item) => failedSite.push(item.id),
  );
  await runPanel(
    record.panelIds.map((saleItemId) => ({ saleItemId })),
    (tx, item) => writePanelBranchRow(tx, { saleItemId: item.saleItemId, branchId, effectiveFrom: now, by: actor, make: (_base, rows) => plan(rows) }),
    out,
    (_item, name) => out.applied.push({ name }),
    (item) => failedPanel.push(item.saleItemId),
  );
  // Yazılamayan kalem varsa kayıt yalnız onlarla açık kalır: "Geri al" yeniden denenebilir, geri alınmış kalem ikinci kez yazılmaz
  const done = !failedSite.length && !failedPanel.length;
  await savePinRecord(branchId, done ? { ...record, undoneAt: now } : { ...record, siteIds: failedSite, panelIds: failedPanel });
  return { ...out, record };
}
