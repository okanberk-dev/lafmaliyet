import "server-only";

import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { cleanName } from "@/lib/count-item";
import { money } from "@/lib/format";
import { pendingProposalIssue } from "@/lib/recipe-change";
import { karmaLinkBlockedText } from "@/lib/menu/branches";
import { OPEN_EXISTING_LINKED } from "@/lib/site-menu/create";
import { carryUndoFailedText, droppedPlansText, keptBySite, keptPlansText, type DroppedPlan, type SiteSide } from "@/lib/site-menu/link-prices";
import { NEW_FROM_SITE_PENDING_THEN, newFromSiteTaken } from "@/lib/site-menu/new-product";
import { changeText, rowLabel, type MenuSyncPlan, type SaleValues } from "@/lib/site-menu/plan";
import { fromMinor, isSingleSize, slotLabel, slotPriceMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { logActivity } from "@/server/actions/log";
import { UserError } from "@/server/actions/util";
import { currentBranchScope } from "@/server/branch-scope";
import { insertProduct } from "@/server/data/product-create";
import { lockNewProducts, pendingNewProposalRows } from "@/server/data/recipe-requests";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";
import { karmaMemberBranches, sitePlansKeptOnUnlink, syncSaleItems } from "@/server/menu/sale-items";
import { rematchPosSalesBySite } from "@/server/asilpos/rematch";
import { siteLinkSecret } from "@/server/site-link";

import { assertBranchCarries, futureItemPlans, logBranchCarries, planBranchCarries, slotLossByProduct, undoBranchCarries, writeBranchCarries } from "./link-prices";
import { anaPlanTabana, applySiteList, fetchSiteMenu, linkColumns, loadLinkedRows, lockMenu, logApplied, readSiteSnapshot, SiteRequestError, type AppliedList } from "./sync";

/**
 * Ürünü sitedeki bir kalemin bir fiyatına bağlama ve bağlantıyı kaldırma. Bağlama anında sitedeki değer geçerli
 * olur: liste imzalı yeniden çekilir, bağlantı yazılır ve liste (çekmedeki gibi) bütün bağlı satırlara uygulanır;
 * böylece yeni bağlanan ürün sitenin fiyatını ve menü durumunu alır. Bağlantı ürün oluşturmaz, adı ya da kategoriyi
 * değiştirmez; "Yalnız sitede" kalemden ürün açmak ayrı bir eylemdir (createLinkedProducts: aynı çekirdekle bağlar).
 */

export interface LinkRequest {
  productId: number;
  siteMenuId: string;
  slot: SiteMenuSlot;
}

export interface LinkedProduct {
  productId: number;
  label: string;
  siteMenuId: string;
  slot: SiteMenuSlot;
  siteName: string;
  before: SaleValues;
  after: SaleValues;
}

export interface LinkResult {
  linked: LinkedProduct[];
  skipped: { productId: number; label: string | null; reason: string }[];
  /** Bağlanınca kalkan ileri tarihli panel şube fiyatları (droppedPlansText); yoksa null */
  plansDropped: string | null;
}

export const LINK_OFF_ERROR = "Site bağlantısı kurulmamış: iki projede de aynı KARAOKE_SYNC_SECRET tanımlanmalı (docs/SITE-MENU.md).";

/** Bağlantıdan sonra satırın değerleri: planda değiştiyse yenisi, değilse aynısı */
function valuesAfter(plan: MenuSyncPlan, productId: number, before: SaleValues): SaleValues {
  const change = plan.changes.find((c) => c.productId === productId);
  return change ? { ...before, ...change.set } : before;
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type SiteList = Awaited<ReturnType<typeof fetchSiteMenu>>;

/** Sitenin listesi imzalı çekilir; ulaşılamazsa Türkçe hata (`what`: "bağlantı kurulmadı" ya da "ürün açılmadı") */
export async function fetchListOrFail(what: string): Promise<SiteList> {
  const secret = siteLinkSecret();
  if (!secret) throw new UserError(LINK_OFF_ERROR);
  try {
    return await fetchSiteMenu(secret);
  } catch (e) {
    if (e instanceof SiteRequestError) throw new UserError(`${e.message}; ${what}. Tekrar dene.`);
    throw e;
  }
}

interface Screened {
  accepted: { req: LinkRequest; p: Awaited<ReturnType<typeof loadLinkProducts>>[number]; item: SiteList["items"][number] }[];
  skipped: LinkResult["skipped"];
}

async function loadLinkProducts(db: Pick<Tx, "select">, ids: readonly number[]) {
  return db
    .select(linkColumns)
    .from(s.products)
    .where(inArray(s.products.id, ids.length ? [...ids] : [-1]));
}

/**
 * Hangi istek bağlanır (bağlama çekirdeğinin süzgeci; yazmaz): ürün var, karma şubesinin menüsünde bağsız değil, kalem
 * sitede, yuva kalemde var ve boş. Aynı yuvayı isteyen ikinci istek atlanır. Bağlama kilit altında süzer; bağlanan
 * ürünün şube fiyatı (link-prices.ts) aynı süzgeçle kilitsiz önceden planlanır
 */
async function screenLinks(tx: Pick<Tx, "select" | "execute">, list: SiteList, requests: readonly LinkRequest[]): Promise<Screened> {
  const items = new Map(list.items.map((i) => [i.id, i]));
  const ids = [...new Set(requests.map((r) => r.productId))];
  const products = new Map((await loadLinkProducts(tx, ids)).map((p) => [p.id, p]));
  const taken = new Map((await loadLinkedRows(tx)).map((r) => [`${r.siteMenuId}:${r.siteMenuSlot}`, r]));
  // Menüsünü panelden de alan (karma) şubenin menüsündeki bağsız ürün bağlanmaz (kasada ikizi açılırdı; tasarım §4.2)
  const karma = await karmaMemberBranches(tx, ids);
  const accepted: Screened["accepted"] = [];
  const skipped: LinkResult["skipped"] = [];
  const done = new Set<number>();
  for (const req of requests) {
    const p = products.get(req.productId);
    const label = p ? rowLabel(p) : null;
    if (!p) {
      skipped.push({ productId: req.productId, label, reason: "Ürün bulunamadı" });
      continue;
    }
    if (done.has(p.id)) continue;
    const karmaBranches = p.siteMenuId ? undefined : karma.get(p.id);
    if (karmaBranches?.length) {
      skipped.push({ productId: p.id, label, reason: karmaLinkBlockedText(karmaBranches.join(" ve ")) });
      continue;
    }
    const item = items.get(req.siteMenuId);
    if (!item) {
      skipped.push({ productId: p.id, label, reason: `${req.siteMenuId} sitede yok (silinmiş olabilir); listeyi yenile` });
      continue;
    }
    if (req.slot === "L" && isSingleSize(item)) {
      skipped.push({ productId: p.id, label, reason: `${item.name} sitede tek boy; ürünü tek fiyatına (M) bağla` });
      continue;
    }
    const key = `${req.siteMenuId}:${req.slot}`;
    const holder = taken.get(key);
    if (holder && holder.id === p.id) {
      skipped.push({ productId: p.id, label, reason: "Zaten bu kaleme bağlı" });
      continue;
    }
    if (holder) {
      skipped.push({ productId: p.id, label, reason: `${item.name} (${slotLabel(req.slot, item)}) zaten ${rowLabel(holder)} ürününe bağlı` });
      continue;
    }
    if (p.siteMenuId && p.siteMenuSlot) taken.delete(`${p.siteMenuId}:${p.siteMenuSlot}`);
    taken.set(key, { id: p.id, name: p.name, size: p.size, price: p.price, active: p.active, showOnMenu: p.showOnMenu, siteMenuId: req.siteMenuId, siteMenuSlot: req.slot });
    done.add(p.id);
    accepted.push({ req, p, item });
  }
  return { accepted, skipped };
}

/**
 * Süzgeçten geçen bağlantıları menü kilidi altında yazar (çağıran `lockMenu`'yu almıştır): liste bütün bağlı satırlara
 * uygulanır (yeni bağlanan sitenin fiyatını ve menü durumunu alır) ve bu kalemle gelmiş ürünsüz AsilPOS satırları ürüne
 * bağlanır
 */
async function writeLinks(tx: Tx, list: SiteList, screened: Screened, at: Date) {
  const { skipped } = screened;
  const linked: Omit<LinkedProduct, "after">[] = [];
  const before = await freeItemsBefore(
    tx,
    screened.accepted.map((a) => a.req),
    at,
    { items: list.items, rows: list.branchPrices ?? [] },
  );
  for (const { req, p, item } of screened.accepted) {
    await tx.update(s.products).set({ siteMenuId: req.siteMenuId, siteMenuSlot: req.slot, updatedAt: at }).where(eq(s.products.id, p.id));
    linked.push({
      productId: p.id,
      label: rowLabel(p),
      siteMenuId: req.siteMenuId,
      slot: req.slot,
      siteName: item.name,
      before: { price: p.price, active: p.active, showOnMenu: p.showOnMenu },
    });
  }
  if (!linked.length) return { linked: [], skipped, applied: null, plansDropped: null };
  // Sitenin değeri geçerli: liste bütün bağlı satırlara (yeni bağlananlar dahil) uygulanır
  const applied = await applySiteList(tx, list, at);
  if (!applied) throw new UserError("Sitenin menüsü bu sırada değişti; bağlantı kurulmadı. Tekrar dene.");
  // Satış kalemi bağla eşitlenir: sitedeki kalemin kalemine geçer ya da kalemi bağı alır (sitenin adı listeyle yazıldı).
  // Kalem bölündüyse (yalnız M bağlandı) kalan L'nin şube fiyatı bağlamadan önceki gibi kalır (KALANLAR §4 #11 b;
  // eşitleme çevirir: sale-items.ts › keepLoneLPrices)
  await syncSaleItems(tx, linked.map((l) => l.productId), { now: at });
  const plansDropped = await droppedPlans(tx, before);
  // Bu kalemle gelmiş ürünsüz AsilPOS satırları yeniden gönderim olmadan ürüne bağlanır (denetim E-33)
  await rematchPosSalesBySite(
    tx,
    linked.map((l) => ({ productId: l.productId, siteMenuId: l.siteMenuId, slot: l.slot })),
  );
  return { linked: linked.map((l) => ({ ...l, after: valuesAfter(applied.plan, l.productId, l.before) })), skipped, applied, plansDropped };
}

interface FreeBefore {
  /** Bağlanan ürünlerin bağlamadan önceki bağsız kalemleri */
  items: number[];
  /** Bu kalemlerin bağlamadan önceki satırları (kalem → ürünler) */
  rows: Map<number, number[]>;
  /** Bağlanan ürünlerin hedefi (ürün → `kalem:yuva`) */
  targets: Map<number, string>;
  /** Bu kalemlerin ileri tarihli şube fiyatı satırları (futureItemPlans: panelin ve önceki site bağından kalanlar) */
  plans: (DroppedPlan & { saleItemId: number })[];
  /** Kalem bölünürse bağlanan boyların uygulanmayacak ileri tarihli şube fiyatları (slotLossByProduct) */
  split: (DroppedPlan & { saleItemId: number; productId: number })[];
}

/**
 * Bağlamadan önce, bağlanan ürünlerin bağsız kalemleri, ileri tarihli şube fiyatları (`at`'ten sonra) ve bölünmede
 * bağlanan boyların uygulanmayacak planları; ikisinde de sitenin kendi planı (`side`: uygulanacak liste; withKept)
 */
async function freeItemsBefore(tx: Tx, requests: readonly LinkRequest[], at: Date, side: SiteSide): Promise<FreeBefore> {
  const productIds = requests.map((r) => r.productId);
  const targets = new Map(requests.map((r) => [r.productId, `${r.siteMenuId}:${r.slot}`]));
  const ids = [
    ...new Set(
      (await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.id, productIds.length ? [...productIds] : [-1])))
        .map((r) => r.saleItemId)
        .filter((i): i is number => i !== null),
    ),
  ];
  const items = ids.length
    ? (await tx.select({ id: s.saleItems.id }).from(s.saleItems).where(and(inArray(s.saleItems.id, ids), isNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt)))).map((i) => i.id)
    : [];
  if (!items.length) return { items, rows: new Map(), targets, plans: [], split: [] };
  const members = await tx.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.saleItemId, items));
  const rows = new Map(items.map((i) => [i, members.filter((m) => m.saleItemId === i).map((m) => m.id)]));
  const loss = await slotLossByProduct(tx, items, at.getTime(), side);
  const owners = members.filter((m) => targets.has(m.id));
  const split = owners.flatMap((o) => (loss.get(o.id) ?? []).map((x) => ({ ...x, saleItemId: o.saleItemId as number, productId: o.id })));
  return { items, rows, targets, plans: await futureItemPlans(tx, items, at.getTime(), side), split };
}

/**
 * Bağlanınca kalkan ileri tarihli şube fiyatları (KALANLAR §4 #11 c, 11b N1): kalemi bağ aldıysa (syncSaleItems ›
 * dropFuturePrices siler) ya da kalem boşalıp kapandıysa satırları artık uygulanmaz. Bölünmede bağsız kalan kalemin
 * satırları kalır (kalan boyla); bağlanan boyun o satırlardaki planı uygulanmaz, o da söylenir. Hedef site kaleminin
 * aynı anda aynı fiyatı veren kendi planı olan satır söylenmez: bağlandıktan sonra sitenin satırıyla yine uygulanır
 * (keptBySite; 11b N2). Döner: ileti (droppedPlansText) ya da null
 */
async function droppedPlans(tx: Tx, before: FreeBefore): Promise<string | null> {
  if (!before.plans.length && !before.split.length) return null;
  const still = new Set(
    (await tx.select({ id: s.saleItems.id }).from(s.saleItems).where(and(inArray(s.saleItems.id, before.items), isNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt)))).map(
      (i) => i.id,
    ),
  );
  const linkOf = (productId: number) => ({ productId, target: before.targets.get(productId) ?? null });
  return droppedPlansText([
    ...before.plans.filter((x) => !still.has(x.saleItemId) && !keptBySite(x, (before.rows.get(x.saleItemId) ?? []).map(linkOf))),
    ...before.split.filter((x) => still.has(x.saleItemId) && !keptBySite(x, [linkOf(x.productId)])),
  ]);
}

/**
 * Bağlantıları menü kilidi altında yazar (süzgeç ve yazım): yeni açılan ürünlerin bağlanması (createLinkedProducts)
 * böyle çağırır; yeni ürünün şube fiyatı satırı yoktur. Var olan ürünü bağlayan yollar linkKeepingBranchPrices'tan geçer
 */
async function linkUnderLock(tx: Tx, list: SiteList, requests: readonly LinkRequest[], at: Date) {
  return writeLinks(tx, list, await screenLinks(tx, list, requests), at);
}

/**
 * Var olan ürünleri bağlamanın ortak çekirdeği ("Sitede aç ve bağla", "Siteye bağla", Öneriler). Sahibin kuralı ("Marina
 * fiyatları şimdiki gibi kalsın"): ana şube dışındaki üye şubenin panelde kendi fiyatı varsa bağlamadan önce sitede o
 * şubenin kendi satırı olur (src/server/site-menu/link-prices.ts); bağlı kalemin şube fiyatı sitenin, panelin satırı
 * bağlanınca okunmaz. Sıra: liste imzalı çekilir → süzgeç ve fiyat planı (kilitsiz) → satırlar siteye; yazılamayan
 * kalemin istekleri atlanır (nedeniyle), satırı geri alınır → yazılanlar İşlem geçmişine (bağlamadan önce: iz kalsın)
 * → yazım olduysa liste yeniden çekilir (site saati yazımla
 * ilerledi; eski liste uygulanmazdı) → menü kilidi altında `guard`, süzgeç, şube fiyatlarının sitede yazılmış olduğu
 * denetimi ve bağlama tek işlemde. İşlem herhangi bir nedenle geri dönerse sitede yazılan satırlar geri alınır: site
 * işleme katılamadığı için "ya hepsi ya hiç" telafiyle. `allOrNothing`: bir istek bile atlanırsa hiçbiri bağlanmaz
 */
async function linkKeepingBranchPrices(
  user: { name: string },
  requests: readonly LinkRequest[],
  opts: { allOrNothing?: boolean; guard?: (tx: Tx) => Promise<void> } = {},
) {
  let list = await fetchListOrFail("bağlantı kurulmadı");
  const screened = await screenLinks(getDb(), list, requests);
  const plan = await planBranchCarries(
    getDb(),
    list,
    screened.accepted.map((a) => a.req),
    Date.now(),
  );
  const { written, refused } = await writeBranchCarries(user, list, plan);
  try {
    await logBranchCarries(user, written);
    const labels = new Map(screened.accepted.map((a) => [a.req.productId, rowLabel(a.p)]));
    const labelOf = (siteMenuId: string) =>
      [...new Set(screened.accepted.filter((a) => a.req.siteMenuId === siteMenuId).map((a) => rowLabel(a.p)))].join(" ve ") || siteMenuId;
    const early = requests.filter((r) => refused.has(r.siteMenuId)).map((r) => ({ productId: r.productId, label: labels.get(r.productId) ?? null, reason: refused.get(r.siteMenuId)! }));
    if (opts.allOrNothing && early.length) throw new UserError(early[0].reason);
    const go = requests.filter((r) => !refused.has(r.siteMenuId));
    if (written.length) list = await fetchListOrFail("bağlantı kurulmadı");
    const at = new Date();
    const result = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      await opts.guard?.(tx);
      const now = await screenLinks(tx, list, go);
      await assertBranchCarries(
        tx,
        list,
        now.accepted.map((a) => a.req),
        written,
        Date.now(),
        {
          label: labelOf,
          skipped: (siteMenuId) => {
            const ids = new Set(go.filter((r) => r.siteMenuId === siteMenuId).map((r) => r.productId));
            return now.skipped.find((x) => ids.has(x.productId))?.reason ?? null;
          },
        },
      );
      const r = await writeLinks(tx, list, now, at);
      if (opts.allOrNothing && (r.skipped.length || !r.applied || r.linked.length !== requests.length)) throw new UserError(r.skipped[0]?.reason ?? "Bağlantı kurulamadı");
      return r;
    });
    return { ...result, skipped: [...early, ...result.skipped] };
  } catch (e) {
    const left = await undoBranchCarries(user, written);
    if (left.length && e instanceof UserError) throw new UserError(`${e.message} ${carryUndoFailedText(left)}`, { cause: e });
    throw e;
  }
}

/** Bağlanma kaydı: yeni bağlananların sitenin değerini alması bağlama kaydında, öteki satırlarınki çekme kaydında */
async function logLinked(user: { name: string }, linked: LinkedProduct[], applied: AppliedList, action: string, detail?: string, plansDropped: string | null = null) {
  const fresh = new Set(linked.map((l) => l.productId));
  const plan = applied.plan;
  await logApplied({
    plan: { ...plan, changes: plan.changes.filter((c) => !fresh.has(c.productId)) },
    newlyBroken: applied.newlyBroken,
    plansKept: applied.plansKept,
  });
  const text = detail ?? linkLines(linked, applied);
  await logActivity(user, action, plansDropped ? `${text} · ${plansDropped}` : text);
}

/** "Latte M → Latte (mnu-0100, M): fiyat …"; satırlar "; " ile */
function linkLines(linked: readonly LinkedProduct[], applied: AppliedList): string {
  return linked
    .map((l) => {
      const change = applied.plan.changes.find((c) => c.productId === l.productId);
      return `${l.label} → ${l.siteName} (${l.siteMenuId}, ${l.slot})${change ? `: ${changeText(change)}` : ""}`;
    })
    .join("; ");
}

/**
 * Ürün kartı › "Sitede aç ve bağla" (src/server/site-menu/create.ts › openExistingSiteProduct): kalem sitede açıldıktan
 * sonra var olan satırlar bağlama çekirdeğiyle bağlanır, ya hepsi ya hiçbiri (biri atlanırsa işlem geri alınır,
 * UserError). İşlem geçmişinde `action` adıyla; `note` ayrıntının sonuna.
 */
export async function linkAllOrNothing(
  user: { name: string },
  requests: readonly LinkRequest[],
  opts: { action: string; note?: string },
): Promise<{ linked: LinkedProduct[]; plansDropped: string | null }> {
  const result = await linkKeepingBranchPrices(user, requests, {
    allOrNothing: true,
    // Var olan ürün bu arada başka bir kaleme bağlandıysa taşınmaz (bağlama çekirdeği bağlı ürünü yeni yuvaya taşırdı)
    guard: async (tx) => {
      const ids = requests.map((r) => r.productId);
      const already = await tx
        .select({ id: s.products.id })
        .from(s.products)
        .where(and(inArray(s.products.id, ids.length ? ids : [-1]), isNotNull(s.products.siteMenuId)))
        .limit(1);
      if (already.length) throw new UserError(OPEN_EXISTING_LINKED);
    },
  });
  const applied = result.applied!;
  const lines = linkLines(result.linked, applied);
  await logLinked(user, result.linked, applied, opts.action, opts.note ? `${lines} · ${opts.note}` : lines, result.plansDropped);
  return { linked: result.linked, plansDropped: result.plansDropped };
}

export async function linkProducts(user: { name: string }, requests: readonly LinkRequest[]): Promise<LinkResult> {
  const result = await linkKeepingBranchPrices(user, requests);
  if (result.applied) {
    await logLinked(
      user,
      result.linked,
      result.applied,
      result.linked.length === 1 ? "Site menüsüne bağlandı" : `${result.linked.length} ürün site menüsüne bağlandı`,
      undefined,
      result.plansDropped,
    );
  }
  return { linked: result.linked, skipped: result.skipped, plansDropped: result.plansDropped };
}

export interface NewFromSiteInput {
  siteMenuId: string;
  name: string;
  categoryId: number;
  rows: { slot: SiteMenuSlot; size: "M" | "L" | "Tek" }[];
  /** Reçetesi (malzemeler, özel fire oranı, not) her boya kopyalanacak panel ürünü (Yeni ürün'ün kopyalaması); yoksa boş reçete */
  copyFromId?: number | null;
}

export interface NewFromSiteResult {
  siteName: string;
  /** Açılan ürünler, isteğin sırasıyla; fiyat ve menü durumu bağlandıktan sonraki (sitenin) */
  created: { productId: number; size: "M" | "L" | "Tek"; slot: SiteMenuSlot; price: number; showOnMenu: boolean }[];
  /** İlk açılan ürüne ne geldi (kopyalanan satır sayısı, zayi oranı, not): bildirimde söylenir */
  first: { lines: number; fireOverride: number | null; noteCopied: boolean };
}

type Reader = Pick<Tx, "select">;

/**
 * Yeni ürün açılabilir mi: kategori var, aynı ad + boyda panel ürünü ya da bekleyen yeni ürün önerisi yok. Değilse
 * UserError. "Sitede de satılsın" (src/server/site-menu/create.ts) siteye gitmeden önce kilitsiz sorar (site kalemi
 * açılıp panel ürünü aynı adla takılmasın); createLinkedProducts aynı denetimi kilit altında yeniden yapar.
 */
export async function assertNewFromSite(db: Reader, input: { name: string; sizes: readonly ("M" | "L" | "Tek")[]; categoryId: number }, scope: Awaited<ReturnType<typeof currentBranchScope>>): Promise<void> {
  const [category] = await db.select({ id: s.categories.id }).from(s.categories).where(eq(s.categories.id, input.categoryId)).limit(1);
  if (!category) throw new UserError("Kategori bulunamadı; sayfayı yenileyin");
  const taken =
    newFromSiteTaken(input.name, input.sizes, await db.select({ name: s.products.name, size: s.products.size }).from(s.products)) ??
    pendingProposalIssue(input.name, input.sizes, await pendingNewProposalRows(db, scope, "adsiz"), NEW_FROM_SITE_PENDING_THEN);
  if (taken) throw new UserError(taken);
}

/**
 * "Yalnız sitede" kalemden panel ürünü açar ve bağlar (denetim E-48): site listesi imzalı çekilir; menü kilidi altında
 * tek işlemde her boy Ürünler › Yeni ürün'ün kuralıyla (insertProduct: zayi oranı kategoriden, sıra en sonda, fiyat
 * geçmişinin ilk satırı) sitenin fiyatıyla açılır ve bağlama çekirdeğiyle kalemin yuvasına bağlanır. Yuva bu arada
 * dolduysa, kalem sitede yoksa ya da liste bu sırada değiştiyse hiçbir ürün açılmaz. Aynı ad + boyda panel ürünü varsa
 * açılmaz (o ürün bağlanmalı); aynı ad + boyda bekleyen yeni ürün önerisi varsa da (önce öneri onaylanır, ürün
 * reçetesiyle açılır, sonra Öneriler'den bağlanır).
 *
 * "Sitede de satılsın" (Ürünler › Yeni ürün; src/server/site-menu/create.ts) kalemi sitede açtıktan sonra aynı
 * çekirdekle bağlar: `opts.action` işlem geçmişindeki ad ("Yeni ürün (sitede de açıldı)"), `opts.note` ayrıntının sonu.
 */
export async function createLinkedProducts(
  user: { name: string; id?: number },
  input: NewFromSiteInput,
  opts: { action?: string; note?: string; list?: SiteList } = {},
): Promise<NewFromSiteResult> {
  const name = cleanName(input.name);
  // Toplu açma ("Hepsini panelde aç ve bağla") sitenin listesini bir kez çeker, her kaleme verir
  const list = opts.list ?? (await fetchListOrFail("ürün açılmadı"));
  const item = list.items.find((i) => i.id === input.siteMenuId);
  if (!item) throw new UserError(`${input.siteMenuId} sitede yok (silinmiş olabilir); sayfayı yenileyin`);
  const rows = input.rows.map((r) => {
    const minor = slotPriceMinor(item, r.slot);
    if (minor === null) throw new UserError(`${item.name} sitede tek boy; yalnız tek fiyatı açılır. Sayfayı yenileyin`);
    return { ...r, price: fromMinor(minor) };
  });
  const at = new Date();
  // Bekleyen öneri denetimi bütün şubelerin önerisine bakar (menü ortak); öbür şubenin önerisi önerenin adı olmadan
  const scope = await currentBranchScope();
  const result = await getDb().transaction(async (tx) => {
    await lockMenu(tx);
    // Yeni ürün önerisinin kilidi menü kilidinden sonra (öneri ve onay menü kilidini almaz): aynı ad + boyda bekleyen
    // öneri varsa ürün açılmaz, yoksa öneri onayda "zaten var"a takılır ve reçetesi bu ürüne ulaşmaz (denetim B14)
    await lockNewProducts(tx);
    const [category] = await tx.select({ id: s.categories.id }).from(s.categories).where(eq(s.categories.id, input.categoryId)).limit(1);
    if (!category) throw new UserError("Kategori bulunamadı; sayfayı yenileyin");
    const sizes = rows.map((r) => r.size);
    const taken =
      newFromSiteTaken(name, sizes, await tx.select({ name: s.products.name, size: s.products.size }).from(s.products)) ??
      pendingProposalIssue(name, sizes, await pendingNewProposalRows(tx, scope, "adsiz"), NEW_FROM_SITE_PENDING_THEN);
    if (taken) throw new UserError(taken);
    const created: { productId: number; size: "M" | "L" | "Tek"; slot: SiteMenuSlot }[] = [];
    let first: NewFromSiteResult["first"] | null = null;
    for (const r of rows) {
      // Reçete kopyası (Yeni ürün › Sitede de satılsın) her boya; "Panelde aç ve bağla" boş reçeteyle açar
      const p = await insertProduct(tx, { name, size: r.size, categoryId: input.categoryId, price: r.price }, { changedBy: user.name, changedById: user.id ?? null, copyFromId: input.copyFromId ?? null });
      first ??= { lines: p.lines, fireOverride: p.fireOverride, noteCopied: p.noteCopied };
      created.push({ productId: p.id, size: r.size, slot: r.slot });
    }
    const linked = await linkUnderLock(
      tx,
      list,
      created.map((c) => ({ productId: c.productId, siteMenuId: item.id, slot: c.slot })),
      at,
    );
    // Yuva bu arada başka ürüne bağlandıysa ürün de açılmaz (işlem geri alınır)
    if (linked.skipped.length || !linked.applied) throw new UserError(`${linked.skipped[0]?.reason ?? "Bağlantı kurulamadı"}; ürün açılmadı. Sayfayı yenileyin`);
    return { created, first: first!, linked: linked.linked, applied: linked.applied };
  });
  const created = result.created.map((c) => {
    const after = result.linked.find((l) => l.productId === c.productId)?.after;
    return { ...c, price: after?.price ?? rows.find((r) => r.slot === c.slot)!.price, showOnMenu: after?.showOnMenu ?? true };
  });
  // "Matcha Latte M, L → Matcha Latte (mnu-0100): M 185 ₺, L 205 ₺"; Tükendi kalemde QR menüde gizli açıldığı da
  const hidden = created.some((c) => !c.showOnMenu) ? " · QR menüde gizli (sitede Tükendi)" : "";
  const detail = `${name} ${created.map((c) => c.size).join(", ")} → ${item.name} (${item.id}): ${created.map((c) => `${c.size} ${money(c.price)}`).join(", ")}${hidden}${opts.note ? ` · ${opts.note}` : ""}`;
  await logLinked(user, result.linked, result.applied, opts.action ?? "Yeni ürün (siteden)", detail);
  return { siteName: item.name, created, first: result.first };
}

/**
 * Bağlantıyı kaldırır: ürünün fiyatı ve menü durumu olduğu gibi kalır (Tuzla'nın anı gelmiş ama panele henüz ulaşmamış
 * planı fiyata işlenir: anaPlanTabana), bundan sonra yalnız panelde değişir. Sitenin planladığı ileri tarihli şube
 * fiyatları, Tuzla'nınki dahil, panelde kalır ve iptal edilebilir olur (sale-items.ts › adoptSitePlans); onay
 * penceresi önceden söyler (sitePlansKeptOnUnlink), sonuç iletisi ve İşlem geçmişi de. Döner: kalan planın cümlesi (yoksa null)
 */
export async function unlinkProduct(user: { name: string }, productId: number): Promise<{ plansKept: string | null }> {
  const { removed, kept } = await getDb().transaction(async (tx) => {
    await lockMenu(tx);
    const [p] = await tx
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot })
      .from(s.products)
      .where(eq(s.products.id, productId))
      .limit(1);
    if (!p) throw new UserError("Ürün bulunamadı");
    if (!p.siteMenuId) throw new UserError("Bu ürün sitede bir kaleme bağlı değil");
    const now = new Date();
    // Ana şubenin anı gelmiş ama tabana işlenmemiş planı önce ürünün fiyatı olur (kasa onu andan beri satıyor)
    await anaPlanTabana(tx, p.siteMenuId, [p.id], now);
    // Eşitlemeden önce, aynı işlemde ve aynı anla: eşitleme bu satırları panelin satırı yapar
    const plans = (await sitePlansKeptOnUnlink(tx, [p.id], now.getTime())).get(p.id) ?? [];
    await tx.update(s.products).set({ siteMenuId: null, siteMenuSlot: null, updatedAt: now }).where(eq(s.products.id, p.id));
    await syncSaleItems(tx, [p.id], { by: user.name, now, slots: new Map([[p.id, p.siteMenuSlot]]) });
    return { removed: p, kept: plans };
  });
  const item = (await readSiteSnapshot()).items.find((i) => i.id === removed.siteMenuId);
  // Geçmişin cümlesi hep Türkçe, sonuç iletisi isteğin dilinde
  const not = keptPlansText(kept);
  await logActivity(user, "Site bağlantısı kaldırıldı", `${rowLabel(removed)}: ${item?.name ?? removed.siteMenuId} (${removed.siteMenuId}, ${removed.siteMenuSlot})${not ? ` · ${not}` : ""}`);
  return { plansKept: keptPlansText(kept, await istekDili()) };
}
