import "server-only";

import { eq } from "drizzle-orm";

import {
  archiveFailureMessage,
  categoryFailureMessage,
  planArchive,
  planCategory,
  SITE_ITEM_WRITE_PATH,
  type ArchiveBody,
  type CategoryBody,
} from "@/lib/site-menu/item-writes";
import { planMenuSync } from "@/lib/site-menu/plan";
import type { PushFailure } from "@/lib/site-menu/push";
import { errorCode, errorField, errorMessage, parseSiteMenuAnswer, type SiteMenuItem } from "@/lib/site-menu/schema";
import { UserError } from "@/server/actions/util";
import { getDb, schema as s } from "@/server/db";
import { siteLinkSecret } from "@/server/site-link";

import { LINK_OFF_ERROR } from "./link";
import { pullSoon } from "./push";
import {
  advanceSiteClock,
  applyPlan,
  asLinkedRow,
  callSite,
  linkColumns,
  lockMenu,
  readMenuSyncState,
  readSiteSnapshot,
  replaceSnapshotItem,
  SiteRequestError,
} from "./sync";

/**
 * Ürün kartından bağlı kalemin menüdeki yeri, sunucu (P10; kurallar src/lib/site-menu/item-writes.ts; tasarım
 * docs/planlar/kasa-menu-panelden.md §8.3): "Menüden kaldır" / "Menüye geri koy" (`archived`) ve "Menü kategorisi"
 * (`categoryKey`). Önce sitede yazılır; site kabul edince yanıtın kalemi tek işlemde panelin kopyasına, bağlı satırların
 * menü durumuna ve satış kalemine (menüden kaldırılma: `menu_removed_at`; kategori: kopyanın farkı) geçer, kasaya giden
 * işaret yalnız değişen kalemin şubelerinde oynar (src/server/menu/sale-items.ts › mirrorSiteArchived, touchSiteCopy).
 * Site ulaşılamazsa, reddederse ya da bayrağı duyurmadıysa panelde hiçbir şey yazılmaz. Sitede ürün silinmez.
 */

type Failure = (f: PushFailure) => string;

async function postItem(secret: string, body: ArchiveBody | CategoryBody, fail: Failure): Promise<{ status: number; ok: boolean; json: unknown }> {
  try {
    return await callSite(secret, SITE_ITEM_WRITE_PATH, {
      method: "POST",
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (!(e instanceof SiteRequestError)) throw e;
    // Zaman aşımı: istek siteye varmış, site yazmış olabilir; panel yanıttan sonra siteyi yeniden okur
    if (e.failure.kind === "timeout") await pullSoon(false);
    throw new UserError(fail(e.failure), { cause: e.failure });
  }
}

/**
 * Sitenin yanıtındaki kalem panele (menü kilidi altında, tek işlem): bağlı satırların menü durumu (kaldırılan kalem
 * sitede kapalıdır: QR menüden kalkar), kopya, satış kaleminin aynası ve işaret (replaceSnapshotItem), site saati
 */
export async function storeAnsweredItem(item: SiteMenuItem, at: Date = new Date()): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockMenu(tx);
    const rows = (await tx.select(linkColumns).from(s.products).where(eq(s.products.siteMenuId, item.id))).flatMap((r) => asLinkedRow(r) ?? []);
    if (rows.length) await applyPlan(tx, planMenuSync([item], rows, { partial: true }), at);
    await replaceSnapshotItem(tx, item);
    // Site saati ve kalemin zamanı ilerler: yazımdan önce alınmış liste eski hâli geri getirmez
    await advanceSiteClock(tx, item.updatedAt, item);
  });
}

/** Ürünün bağlı olduğu kalem ve bağlantı; bağsızsa UserError (çağıran bağsız kalemi panelde yazar) */
async function linkedItem(productId: number): Promise<{ name: string; siteMenuId: string; secret: string }> {
  const [product] = await getDb()
    .select({ name: s.products.name, siteMenuId: s.products.siteMenuId })
    .from(s.products)
    .where(eq(s.products.id, productId))
    .limit(1);
  if (!product) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
  if (!product.siteMenuId) throw new UserError("Bu ürün laffogato.net menüsüne bağlı değil; sayfayı yenileyin.");
  const secret = siteLinkSecret();
  if (!secret) throw new UserError(LINK_OFF_ERROR, { cause: { kind: "off" } });
  return { name: product.name, siteMenuId: product.siteMenuId, secret };
}

export interface ArchiveWriteResult {
  /** Sitede bir şey değişti (false: zaten öyleydi) */
  changed: boolean;
  /** Ürünün paneldeki adı */
  name: string;
  /** Kalemin sitedeki adı (kopyadan) */
  siteName: string;
  /** Kalemi listeleyen şubeler (kopyadan; eski sitede boş) */
  branches: string[];
}

/**
 * Bağlı ürünün kalemini menüden kaldırır (`archived: true`) ya da geri koyar (`false`). Çağıran yöneticiyi denetlemiştir.
 * Bayrak yoksa ya da kalem kopyada yoksa siteye istek gitmeden UserError
 */
export async function archiveSiteItem(user: { name: string }, input: { productId: number; archived: boolean }): Promise<ArchiveWriteResult> {
  const { name, siteMenuId, secret } = await linkedItem(input.productId);
  const [state, snapshot] = await Promise.all([readMenuSyncState(), readSiteSnapshot()]);
  const item = snapshot.items.find((i) => i.id === siteMenuId) ?? null;
  const plan = planArchive({
    item,
    archived: input.archived,
    writesArchive: state.writesArchive,
    actor: user.name,
  });
  if (plan.kind === "refuse") throw new UserError(plan.error);
  const result = {
    name,
    siteName: item?.name ?? siteMenuId,
    branches: item?.branches ?? [],
  };
  if (plan.kind === "none") return { changed: false, ...result };
  const res = await postItem(secret, plan.body, (f) => archiveFailureMessage(f, input.archived));
  const answer = parseSiteMenuAnswer(res.json);
  if (!res.ok) {
    const failure: PushFailure = {
      kind: "http",
      status: res.status,
      field: errorField(res.json),
      error: errorCode(res.json),
      message: errorMessage(res.json),
    };
    const same = (res.json as { same?: { name?: unknown } } | null)?.same?.name;
    throw new UserError(archiveFailureMessage(failure, input.archived, typeof same === "string" ? same.slice(0, 120) : null), { cause: failure });
  }
  // Yanıt okunamadıysa site yine de yazmıştır: kopya gönderilenle güncellenir, sitenin pingi sonraki çekmeyi getirir
  const stored: SiteMenuItem = answer ?? {
    ...item!,
    archived: input.archived ? true : undefined,
    ...(input.archived ? { isActive: false, onMenu: false } : {}),
  };
  if (!stored.archived) delete stored.archived;
  await storeAnsweredItem(stored);
  return {
    changed: true,
    ...result,
    branches: stored.branches ?? result.branches,
  };
}

export interface CategoryWriteResult {
  changed: boolean;
  name: string;
  from: string;
  to: string;
  branches: string[];
}

/**
 * Bağlı ürünün kalemini sitenin başka bir kategorisine taşır (`categoryKey`, `expect.categoryKey` kopyadaki). Bayrak
 * yoksa, kategori sitenin listesinde yoksa ya da kalem kopyada yoksa siteye istek gitmeden UserError. 409 `stale`:
 * yanıttaki güncel kalem panele yazılır (kart güncel kategoriyi görür), hata söylenir
 */
export async function moveSiteItemCategory(user: { name: string }, input: { productId: number; categoryKey: string }): Promise<CategoryWriteResult> {
  const { name, siteMenuId, secret } = await linkedItem(input.productId);
  const [state, snapshot] = await Promise.all([readMenuSyncState(), readSiteSnapshot()]);
  const item = snapshot.items.find((i) => i.id === siteMenuId) ?? null;
  const plan = planCategory({
    item,
    categoryKey: input.categoryKey,
    categories: state.siteCategories,
    writesCategory: state.writesCategory,
    actor: user.name,
  });
  if (plan.kind === "refuse") throw new UserError(plan.error);
  const label = (key: string) => state.siteCategories.find((c) => c.key === key)?.label ?? key;
  const base = {
    name,
    from: item ? item.categoryLabel || label(item.categoryKey) : "",
    to: label(input.categoryKey),
    branches: item?.branches ?? [],
  };
  if (plan.kind === "none") return { changed: false, ...base };
  const res = await postItem(secret, plan.body, categoryFailureMessage);
  const answer = parseSiteMenuAnswer(res.json);
  if (!res.ok) {
    const failure: PushFailure = {
      kind: "http",
      status: res.status,
      field: errorField(res.json),
      error: errorCode(res.json),
      message: errorMessage(res.json),
    };
    // Sitede bu arada değişti: yanıtın kalemi panele (sitenin dediği), hiçbir şey yazılmadı
    if (res.status === 409 && failure.error === "stale" && answer) await storeAnsweredItem(answer);
    throw new UserError(categoryFailureMessage(failure), { cause: failure });
  }
  await storeAnsweredItem(
    answer ?? {
      ...item!,
      categoryKey: input.categoryKey,
      categoryLabel: label(input.categoryKey),
    },
  );
  return { changed: true, ...base };
}
