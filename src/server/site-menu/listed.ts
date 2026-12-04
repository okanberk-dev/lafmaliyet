import "server-only";

import { eq } from "drizzle-orm";

import { siteBagli } from "@/lib/branch-features";
import { branchesAfter, buildListedBody, listedFailureMessage, ownPricedBranches, planListed, SITE_LISTED_PATH, type ListedBody } from "@/lib/site-menu/listed";
import type { PushFailure } from "@/lib/site-menu/push";
import { errorCode, errorField, errorMessage, parseBranchView, parseSiteMenuAnswer, type SiteBranchView, type SiteMenuItem } from "@/lib/site-menu/schema";
import { UserError } from "@/server/actions/util";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { mirrorSiteBranches } from "@/server/menu/sale-items";
import { siteLinkSecret } from "@/server/site-link";

import { pullSoon } from "./push";
import { callSite, lockMenu, readBranchPrices, readMenuSyncState, readSiteSnapshot, replaceSnapshotBranches, SiteRequestError } from "./sync";

/**
 * Siteyle şube üyeliği, sunucu (P5; kurallar src/lib/site-menu/listed.ts; tasarım docs/planlar/kasa-menu-panelden.md
 * §8.1; sitenin docs/PANEL-MENU.md › Kalemin şubeleri). Bağlı kalemin bir şubenin müşteri menüsünde (uygulama, o
 * şubenin masa QR'ı ve kasası; kasalar menüyü siteden alır) olup olmadığı önce sitede yazılır; site kabul edince panel
 * kopyadaki şube listesini ve kalemin şube satırlarını (`sale_item_branches`) tek işlemde yeniler, yalnız o şubenin
 * kasaya giden işareti oynar. Site ulaşılamazsa ya da reddederse panelde hiçbir şey yazılmaz.
 */

/** Sitenin yazma ucunun yanıtı; ağ hatası ve zaman aşımı UserError (nedeni `cause`'ta) */
export async function postListed(secret: string, body: ListedBody, branchName: string): Promise<{ status: number; ok: boolean; json: unknown }> {
  try {
    return await callSite(secret, SITE_LISTED_PATH, { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (!(e instanceof SiteRequestError)) throw e;
    // Zaman aşımı: istek siteye varmış, site yazmış olabilir; panel yanıttan sonra siteyi yeniden okur
    if (e.failure.kind === "timeout") await pullSoon(false);
    throw new UserError(listedFailureMessage(e.failure, branchName), { cause: e.failure });
  }
}

/** Sitenin söylediği şube listesini kopyaya ve kalemin şube satırlarına yazar (menü kilidi altında, tek işlem) */
export async function storeSiteBranches(siteMenuId: string, branches: readonly string[], at: Date = new Date()): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockMenu(tx);
    await replaceSnapshotBranches(tx, siteMenuId, branches);
    await mirrorSiteBranches(tx, [{ id: siteMenuId, branches }], at);
  });
}

export interface ListedWriteResult {
  /** Sitede bir şey değişti (false: zaten öyleydi) */
  changed: boolean;
  /** Ürünün (kalemin) paneldeki adı */
  name: string;
  /** Ürünün bağlı olduğu site kalemi */
  siteMenuId: string;
  branchName: string;
  /** Yazımdan sonra kalemi listeleyen şubeler */
  branches: string[];
  /**
   * Sitenin yanıtındaki kalemin o şubedeki fiyatı (Tuzla dışında; parseBranchView): şubeye eklerken sabitleme kopyanın
   * taze olduğunu bununla kanıtlar. Site bir şey yazmadıysa (`changed: false`) ya da yanıtta yoksa null
   */
  view: SiteBranchView | null;
}

/**
 * Ürün kartı › Satıldığı şubeler › "Müşteri menüsünde de göster" ve Menüde › "Bu şubede satılmasın / satılsın" (P10):
 * ürünün bağlı olduğu kalemi `branch`'ın menüsüne koyar (`listed: true`) ya da çıkarır. Çağıran yöneticiyi denetlemiştir.
 * Ret (bayrak yok, son şubeden çıkarma, fiyat bağı kuralı, site şubesi değil, bağsız ürün; src/lib/site-menu/listed.ts)
 * siteye istek göndermeden UserError'dur.
 */
export async function writeSiteListed(user: { name: string }, input: { productId: number; branch: string; listed: boolean }): Promise<ListedWriteResult> {
  const secret = siteLinkSecret();
  const branches = await listBranches();
  const target = branches.find((b) => b.id === input.branch);
  const branchName = target?.name ?? input.branch;
  if (!secret) throw new UserError(listedFailureMessage({ kind: "off" }, branchName), { cause: { kind: "off" } });
  if (!target || !target.active || target.kind !== "fiziksel" || !siteBagli(target)) {
    throw new UserError("Bu şubenin müşteri menüsü yok (laffogato.net'e bağlı açık bir şube değil); sayfayı yenileyin.");
  }
  const [product] = await getDb()
    .select({ id: s.products.id, name: s.products.name, siteMenuId: s.products.siteMenuId })
    .from(s.products)
    .where(eq(s.products.id, input.productId))
    .limit(1);
  if (!product) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
  if (!product.siteMenuId) throw new UserError("Bu ürün laffogato.net menüsüne bağlı değil: önce Site menüsü kartından sitede açın ya da bağlayın.");
  const [state, snapshot] = await Promise.all([readMenuSyncState(), readSiteSnapshot()]);
  const item = snapshot.items.find((i) => i.id === product.siteMenuId) ?? null;
  const names = Object.fromEntries(branches.map((b) => [b.id, b.name]));
  // Fiyat bağı kuralı (P10): kendi geçerli fiyatı olan şubeler sitenin şube fiyatı kopyasından (panelin Tuzla satırı kanıt değil)
  const ownPriced = item ? ownPricedBranches(item, (await readBranchPrices()).rows, state.homeBranch, Date.now()) : [];
  const plan = planListed({ item, branch: input.branch, listed: input.listed, homeBranch: state.homeBranch, writesListed: state.writesListed, names, ownPriced });
  if (plan.kind === "refuse") throw new UserError(plan.error);
  if (plan.kind === "none") {
    // Sitede zaten öyle: panelin satırı ayrışmışsa yine sitenin dediğine çekilir (kopya zaten sitenin)
    if (item?.branches) await storeSiteBranches(item.id, item.branches);
    return { changed: false, name: product.name, siteMenuId: product.siteMenuId, branchName, branches: item?.branches ?? [], view: null };
  }
  const siteMenuId = item!.id;
  const body = buildListedBody({ id: siteMenuId, branch: input.branch, listed: input.listed, actor: user.name, expect: plan.current });
  const res = await postListed(secret, body, branchName);
  const answer = parseSiteMenuAnswer(res.json);
  if (!res.ok) {
    const failure: PushFailure = { kind: "http", status: res.status, field: errorField(res.json), error: errorCode(res.json), message: errorMessage(res.json) };
    // 409 `stale`: sitede bu arada değişti; yanıttaki kalemin şubeleri panele yazılır (kart güncel durumu görür)
    if (res.status === 409 && failure.error === "stale" && answer?.branches) await storeSiteBranches(siteMenuId, answer.branches);
    throw new UserError(listedFailureMessage(failure, branchName), { cause: failure });
  }
  const after = answer?.branches ?? branchesAfter(item!.branches ?? [], input.branch, input.listed);
  await storeSiteBranches(siteMenuId, after);
  return { changed: true, name: product.name, siteMenuId, branchName, branches: after, view: parseBranchView(res.json) };
}

/**
 * Kalem açmada (`branches` ile, src/server/site-menu/create.ts) sitenin istenmeyen şubede de listelediği kalemi o
 * şubeden çıkarır: `{id, branch, listed: false, expect: {listed: true}}`. Döner: kalemin son hâli (şubeleri yanıttan);
 * yazılamazsa UserError (çağıran panelde ürün açmaz)
 */
export async function closeExtraBranch(secret: string, item: SiteMenuItem, branch: string, actor: string, branchName: string): Promise<SiteMenuItem> {
  const res = await postListed(secret, buildListedBody({ id: item.id, branch, listed: false, actor, expect: true }), branchName);
  const answer = parseSiteMenuAnswer(res.json);
  if (res.ok) return { ...item, branches: answer?.branches ?? branchesAfter(item.branches ?? [], branch, false) };
  // Başka bir yazım arada aynısını yaptıysa 409 `stale` güncel şubelerle gelir
  if (res.status === 409 && errorCode(res.json) === "stale" && answer?.branches) return { ...item, branches: answer.branches };
  const failure: PushFailure = { kind: "http", status: res.status, field: errorField(res.json), error: errorCode(res.json), message: errorMessage(res.json) };
  throw new UserError(listedFailureMessage(failure, branchName), { cause: failure });
}
