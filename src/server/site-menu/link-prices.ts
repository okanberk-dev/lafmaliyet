import "server-only";

import { and, eq, gt, inArray, isNull } from "drizzle-orm";

import { siteBagli } from "@/lib/branch-features";
import { slotRows } from "@/lib/menu/sale-items";
import { isSiteDown, NOT_TRIED_DOWN, NOT_TRIED_LATE, pushFailureOf } from "@/lib/prices/bulk";
import { branchPriceAt, branchSlotFacts, rowsOf } from "@/lib/prices/branch";
import {
  carryAbortText,
  carryActor,
  carryChangedText,
  carryFailedText,
  carryGoneText,
  carryHomeText,
  carryNoSiteText,
  carryPriceText,
  carryUndoActor,
  carryUnknownText,
  panelOwnPrice,
  planCarry,
  siteKeepers,
  slotLostPlans,
  undoRow,
  type CarryPlan,
  type DroppedPlan,
  type LinkPricePreview,
  type PlanGroup,
  type SiteSide,
  type SlotMinor,
  type UndoLeft,
} from "@/lib/site-menu/link-prices";
import type { SiteMenuItem, SiteMenuList } from "@/lib/site-menu/schema";
import { toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { logActivity } from "@/server/actions/log";
import { UserError } from "@/server/actions/util";
import { getDb, schema as s } from "@/server/db";
import { isPinOnAddActor } from "@/server/menu/sale-items";
import { writeBranchRowOf } from "@/server/prices/branch-write";
import { siteLinkSecret } from "@/server/site-link";

import { fetchSiteMenu, readBranchPrices, readSiteSnapshot } from "./sync";

/**
 * Bağlanan ürünün şube fiyatı (docs/SUBE.md › Hangi şubede satılacak: bağlanırken fiyat; saf kurallar
 * src/lib/site-menu/link-prices.ts). Bağsız ürünün şube fiyatı panelin satırıdır, bağlı ürününki sitenin: bağlanınca
 * panelin satırı okunmaz (src/server/menu/sale-items.ts › loadBranchMenu). Sahibin kuralı "Marina fiyatları şimdiki gibi
 * kalsın": ana şube (sitenin `homeBranch`'i) dışındaki üye şubenin panelde kendi fiyatı varsa o şubenin bugünkü fiyatı
 * bağlamadan ÖNCE sitede kendi satırı olur. Bağlama çekirdeği (src/server/site-menu/link.ts › linkKeepingBranchPrices)
 * üç adımda kullanır:
 *
 * 1. `planBranchCarries`: kilitsiz plan (sitenin taze listesi ve panelin satırları); yazılamayacak satır (şube siteye
 *    bağlı değil, liste şube satırlarını göndermedi) o kalemi reddeder, siteye istek gitmez.
 * 2. `writeBranchCarries`: satırlar siteye (Şube fiyatı'nın yazım yolu, writeBranchRowOf). Bir kalemin bir satırı
 *    yazılamazsa o kalemin yazılmış satırları geri alınır (`undoBranchCarries`) ve kaleme bağlanacak ürünler bağlanmaz.
 *    Site kapalı görünürse (isSiteDown) ya da süre dolarsa sıradaki kalemler denenmez (toplu fiyatın devre kesicisi).
 *    Yazılanlar bağlamadan önce İşlem geçmişine yazılır (`logBranchCarries`): sunucu arada düşse de iz kalır.
 * 3. `assertBranchCarries`: menü kilidi altında, bağlamanın uygulayacağı (yazımdan sonra yeniden okunan) listeyle plan
 *    yeniden kurulur: her şubenin sitedeki fiyatı paneldekiyle aynı olmalı (P5-Ş1-b'nin tazelik ilkesi: panelin bildiği
 *    sitenin yanıtıyla doğrulanır, tutmazsa bağlanmaz). Tutmazsa ya da işlem başka bir nedenle geri dönerse çağıran
 *    yazılan satırları geri alır (`undoBranchCarries`; site yeniden okunur, satır bu arada başkasınınkiyle örtüldüyse
 *    geri alınmaz). Site dış sistemdir, işleme katılamaz: "ya hepsi ya hiç" telafiyle.
 *
 * Kendi fiyatı olmayan (tabanı izleyen) şube için hiçbir şey yazılmaz: davranış eskisi gibi. Bağlı kalemin üyeliği
 * sitenin listesini izler (tasarım §8.1, sale-items.ts › addSiteBranches): sitenin listelemediği site şubesi bağlanınca
 * menüden çıkar, fiyatı taşınmaz; listelediği site şubesi panelde menüde olmasa da (çıkarılmış, bağı çözülmüş kalem)
 * bağlanınca menüye döner, fiyatı taşınır. Ana şubenin satırı hiç yazılmaz.
 */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Reader = Pick<Tx, "select">;

/** Bağlanacak istek (bağlama çekirdeğinin süzgecinden geçmiş) */
export interface CarryRequest {
  productId: number;
  siteMenuId: string;
  slot: SiteMenuSlot;
}

export interface CarryTarget {
  siteMenuId: string;
  branch: string;
  branchName: string;
  /** Sitenin listesindeki kalem (yazımın kalemi; kopyada olmayabilir) */
  item: SiteMenuItem;
  plan: CarryPlan;
  /** Panelin bu şubedeki satırlarının anları (ms): yeni site satırı aynı anı almaz (ayna panelin satırını ezmez) */
  panelAts: number[];
}

export interface CarrySet {
  targets: CarryTarget[];
  /** Kalem → ret nedeni: o kaleme bağlanacak ürünler bağlanmaz */
  refused: Map<string, string>;
}

export interface WrittenCarry {
  target: CarryTarget;
  /** Satırın anı (ISO) */
  at: string;
  /** Siteye giden değerler (tek boylu kalemde L 0): geri alma sitedeki satırın bizimki olduğunu bununla tanır */
  sent: { priceMinor: number; priceMinorL: number };
  /**
   * Yazımdan önce sitede olan satırlar (o kalem ve şube; rowSig): geri alma yalnız bunların dışındaki, yazımdan sonra
   * eklenmiş satırı "bu arada yazılan" sayar (önceden planlanmış ileri tarihli satır sayılmaz)
   */
  known: string[];
}

const key = (t: { siteMenuId: string; branch: string }) => `${t.siteMenuId}\u0000${t.branch}`;
const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());
const priceOf = (t: CarryTarget) => carryPriceText(t.branchName, t.plan.want);

/**
 * İsteklerin şubelere taşınacak fiyatları, `t` anında. Yalnız bağsız kalemin (satış kalemi siteye bağlı değil) satırları
 * taşınır; şube kalemin üyesi, açık, fiziksel ve ana şube değil; panelde kendi fiyatı var (panelOwnPrice); site kalemi
 * şubeyi listeliyor (bağlanınca şube o kalemin menüsünde olacak). Menüde olan sitesiz şubenin kendi fiyatı kalemi reddeder
 * (bağlanınca o şube taban fiyattan satardı); menüde olmayan sitesiz şube bağlanınca da menüye girmez, atlanır. Satırın
 * yuvası (M, L) panelin kalemindeki yeriyle (slotRows), sitenin yuvası isteğinkiyle eşlenir
 */
export async function planBranchCarries(db: Reader, list: SiteMenuList, requests: readonly CarryRequest[], t: number): Promise<CarrySet> {
  const out: CarrySet = { targets: [], refused: new Map() };
  const ids = [...new Set(requests.map((r) => r.productId))];
  if (!ids.length) return out;
  const products = await db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.id, ids));
  const itemOf = new Map(products.map((p) => [p.id, p.saleItemId]));
  const itemIds = [...new Set(products.map((p) => p.saleItemId).filter((i): i is number => i !== null))];
  if (!itemIds.length) return out;
  const free = (
    await db
      .select({ id: s.saleItems.id })
      .from(s.saleItems)
      .where(and(inArray(s.saleItems.id, itemIds), isNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt)))
  ).map((i) => i.id);
  if (!free.length) return out;
  // Sırayla: işlemin içinde de çağrılır (aynı bağlantı)
  const rows = await db
    .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, price: s.products.price, saleItemId: s.products.saleItemId })
    .from(s.products)
    .where(inArray(s.products.saleItemId, free));
  const members = await db
    .select({ saleItemId: s.saleItemBranches.saleItemId, branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu })
    .from(s.saleItemBranches)
    .where(inArray(s.saleItemBranches.saleItemId, free));
  const prices = await db
    .select({
      saleItemId: s.saleItemBranchPrices.saleItemId,
      branchId: s.saleItemBranchPrices.branchId,
      priceMinor: s.saleItemBranchPrices.priceMinor,
      priceMinorL: s.saleItemBranchPrices.priceMinorL,
      effectiveFrom: s.saleItemBranchPrices.effectiveFrom,
    })
    .from(s.saleItemBranchPrices)
    .where(inArray(s.saleItemBranchPrices.saleItemId, free));
  const branches = await db.select({ id: s.branches.id, name: s.branches.name, kind: s.branches.kind, active: s.branches.active, features: s.branches.features }).from(s.branches);
  const home = list.homeBranch;
  const carried = new Map<
    string,
    { siteMenuId: string; branch: string; branchName: string; own: SlotMinor; slots: Partial<Record<SiteMenuSlot, number>>; panelAts: number[]; unknown: boolean }
  >();
  for (const itemId of free) {
    const slots = slotRows(rows.filter((r) => r.saleItemId === itemId));
    if (!slots.M) continue;
    const base = { priceMinor: toMinor(slots.M.price), priceMinorL: slots.L ? toMinor(slots.L.price) : 0 };
    const mine = requests.filter((r) => itemOf.get(r.productId) === itemId);
    for (const m of members.filter((x) => x.saleItemId === itemId)) {
      const b = branches.find((x) => x.id === m.branchId);
      if (!b || !b.active || b.kind !== "fiziksel" || b.id === home) continue;
      // Menüde olmayan sitesiz şube bağlanınca da menüye girmez (addSiteBranches yalnız site şubelerini açar)
      if (!m.onMenu && !siteBagli(b)) continue;
      // Bağsız kalem şubenin bütün satırlarını okur (loadBranchMenu): panelin ve bağı kalkmış kalemin sitedeki geçmişi
      const bRows = prices
        .filter((p) => p.saleItemId === itemId && p.branchId === b.id)
        .map((p) => ({ priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: iso(p.effectiveFrom) }));
      const own = panelOwnPrice(base, bRows, t);
      if (!own) continue;
      for (const r of mine) {
        const panelSlot = slots.M.id === r.productId ? "M" : slots.L?.id === r.productId ? "L" : null;
        if (!panelSlot) continue;
        // Menüdeki şube: ana şube bilinmiyorsa hangi şubenin taban olduğu da bilinmez, sitesizse satırı yazılamaz;
        // taşınmaz, bağlanmaz. Menüde olmayan şubenin reddi aşağıda, yalnız site kalemi onu listeliyorsa
        if (m.onMenu) {
          if (home === null) out.refused.set(r.siteMenuId, carryUnknownText(carryPriceText(b.name, own)));
          else if (!siteBagli(b)) out.refused.set(r.siteMenuId, carryNoSiteText(carryPriceText(b.name, own)));
          if (home === null || !siteBagli(b)) continue;
        }
        const k = key({ siteMenuId: r.siteMenuId, branch: b.id });
        const c = carried.get(k) ?? { siteMenuId: r.siteMenuId, branch: b.id, branchName: b.name, own, slots: {}, panelAts: [], unknown: home === null };
        c.slots[r.slot] ??= panelSlot === "M" ? own.priceMinor : own.priceMinorL;
        c.panelAts.push(...bRows.map((x) => Date.parse(x.effectiveFrom)));
        carried.set(k, c);
      }
    }
  }
  // Ana şubenin elle girilmiş fiyatı (KALANLAR §4 #11 a): sitenin fiyatından farklıysa kalem bağlanmaz
  const homeChecks = requests.flatMap((r) => {
    const item = list.items.find((i) => i.id === r.siteMenuId);
    if (!item || item.archived === true || (home !== null && item.branches && !item.branches.includes(home))) return [];
    return [{ productId: r.productId, siteMenuId: r.siteMenuId, slot: r.slot, siteMinor: r.slot === "L" ? item.priceMinorL : item.priceMinor }];
  });
  for (const [siteMenuId, why] of await homeOwnRefusals(db, home, homeChecks, t)) if (!out.refused.has(siteMenuId)) out.refused.set(siteMenuId, why);
  for (const c of carried.values()) {
    const item = list.items.find((i) => i.id === c.siteMenuId);
    if (!item || out.refused.has(c.siteMenuId)) continue;
    // Sitenin listelemediği şube bağlanınca bu kalemin menüsünden çıkar (eski site `branches` göndermez: bütün site şubeleri)
    if (item.archived === true || (item.branches && !item.branches.includes(c.branch))) continue;
    if (c.unknown || !list.branchPrices) {
      out.refused.set(c.siteMenuId, carryUnknownText(carryPriceText(c.branchName, c.own)));
      continue;
    }
    const siteBase = { priceMinor: item.priceMinor, priceMinorL: item.priceMinorL > 0 ? item.priceMinorL : 0 };
    out.targets.push({ siteMenuId: c.siteMenuId, branch: c.branch, branchName: c.branchName, item, plan: planCarry(siteBase, rowsOf(list.branchPrices, item.id, c.branch), c.slots, t), panelAts: c.panelAts });
  }
  out.targets = out.targets.filter((x) => !out.refused.has(x.siteMenuId));
  return out;
}

/** Ana şubenin denetlenecek bağlaması: sitenin o yuvadaki fiyatı (kuruş) ana şubenin bağlandıktan sonraki fiyatıdır */
export interface HomeCheck {
  productId: number;
  siteMenuId: string;
  slot: SiteMenuSlot;
  siteMinor: number;
}

/**
 * Ana şubenin (sitenin `homeBranch`'i, Tuzla) panelde elle girilmiş yürürlükteki fiyatı (KALANLAR §4 #11 a; §7 "Panelde
 * girilen şube fiyatı ezilmez"). Bağlı kalemde ana şubenin fiyatı sitedeki fiyatın kendisidir (sitede ayrı satırı yok,
 * panelin satırı okunmaz): şubenin bu boyda kendi fiyatı varsa ve sitenin fiyatından farklıysa bağlansaydı ana şube
 * sitenin fiyatından satardı. O kalem bağlanmaz; ürün bağsız kalır, kasa elle girilen fiyattan satmaya devam eder.
 * Kendi fiyatı yoksa (tabanı izliyor) ya da sitenin fiyatına eşitse ret yok: ana şube sitenin fiyatını alır (sahibin
 * 10. soruya yanıtı). Şube menüde değilse (satmıyor) ret yok. Döner: site kalemi → ret metni
 */
export async function homeOwnRefusals(db: Reader, home: string | null, checks: readonly HomeCheck[], t: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const own = await homeOwnPrices(db, home, checks.map((c) => c.productId), t);
  for (const c of checks) {
    const o = own.get(c.productId);
    if (o && !out.has(c.siteMenuId) && o.minor !== c.siteMinor) out.set(c.siteMenuId, carryHomeText(o.branchName, o.minor, c.siteMinor, o.slot));
  }
  return out;
}

/**
 * Ürünlerin ana şubedeki elle girilmiş yürürlükteki fiyatı, `t` anında (homeOwnRefusals ve önizleme): yalnız bağsız ve
 * kapanmamış kalemin satırı, ana şube açık, fiziksel ve kalemin menüsünde; satırın boyunda şubenin kendi fiyatı var
 * (branchSlotFacts). Döner: ürün → kuruş, şubenin adı ve iki boylu kalemde boy (tek boyda null)
 */
async function homeOwnPrices(db: Reader, home: string | null, productIds: readonly number[], t: number): Promise<Map<number, { minor: number; branchName: string; slot: SiteMenuSlot | null }>> {
  const out = new Map<number, { minor: number; branchName: string; slot: SiteMenuSlot | null }>();
  if (home === null || !productIds.length) return out;
  const [branch] = await db.select({ name: s.branches.name, kind: s.branches.kind, active: s.branches.active }).from(s.branches).where(inArray(s.branches.id, [home]));
  if (!branch || !branch.active || branch.kind !== "fiziksel") return out;
  const products = await db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.id, [...new Set(productIds)]));
  const itemIds = [...new Set(products.map((p) => p.saleItemId).filter((i): i is number => i !== null))];
  if (!itemIds.length) return out;
  const free = (
    await db
      .select({ id: s.saleItems.id })
      .from(s.saleItems)
      .where(and(inArray(s.saleItems.id, itemIds), isNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt)))
  ).map((i) => i.id);
  if (!free.length) return out;
  const onMenu = new Set(
    (
      await db
        .select({ saleItemId: s.saleItemBranches.saleItemId, onMenu: s.saleItemBranches.onMenu })
        .from(s.saleItemBranches)
        .where(and(inArray(s.saleItemBranches.saleItemId, free), inArray(s.saleItemBranches.branchId, [home])))
    )
      .filter((m) => m.onMenu)
      .map((m) => m.saleItemId),
  );
  const rows = await db
    .select({ id: s.products.id, name: s.products.name, size: s.products.size, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, price: s.products.price, saleItemId: s.products.saleItemId })
    .from(s.products)
    .where(inArray(s.products.saleItemId, free));
  const prices = await db
    .select({
      saleItemId: s.saleItemBranchPrices.saleItemId,
      priceMinor: s.saleItemBranchPrices.priceMinor,
      priceMinorL: s.saleItemBranchPrices.priceMinorL,
      effectiveFrom: s.saleItemBranchPrices.effectiveFrom,
      createdBy: s.saleItemBranchPrices.createdBy,
    })
    .from(s.saleItemBranchPrices)
    .where(and(inArray(s.saleItemBranchPrices.saleItemId, free), inArray(s.saleItemBranchPrices.branchId, [home])));
  for (const id of new Set(productIds)) {
    const itemId = products.find((p) => p.id === id)?.saleItemId ?? null;
    if (itemId === null || !onMenu.has(itemId)) continue;
    const slots = slotRows(rows.filter((r) => r.saleItemId === itemId));
    if (!slots.M) continue;
    const panelSlot = slots.M.id === id ? "M" : slots.L?.id === id ? "L" : null;
    if (!panelSlot) continue;
    const base = { priceMinor: toMinor(slots.M.price), priceMinorL: slots.L ? toMinor(slots.L.price) : 0 };
    const mine = prices.filter((p) => p.saleItemId === itemId);
    const bRows = mine.map((p) => ({ priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: iso(p.effectiveFrom) }));
    const facts = branchSlotFacts(base, bRows, t, panelSlot);
    // Şubeye eklenirken kendiliğinden yazılan sabitleme satırı (pinOnAddActor) bugünkü tabana eşitse elle girilmiş fiyat
    // değildir: şube tabanı satıyor, bağlanınca sitenin fiyatını alır (10. soru). Tabandan farklıysa şubenin kendi fiyatıdır
    const ms = (v: Date | string) => Date.parse(iso(v));
    const rule = mine.filter((p) => ms(p.effectiveFrom) <= t).sort((a, b) => ms(b.effectiveFrom) - ms(a.effectiveFrom))[0];
    // Yalnız o boy sabitlemeden hemen önce tabanı izliyorduysa: kendi fiyatı olan boy sabitleme satırına aynen kopyalanır,
    // elle girilmiş fiyattır (tabana eşit olsa da)
    if (facts.own && rule && isPinOnAddActor(rule.createdBy) && facts.priceMinor === (panelSlot === "L" ? base.priceMinorL : base.priceMinor)) {
      const pinAt = ms(rule.effectiveFrom);
      const prior = bRows.filter((r) => ms(r.effectiveFrom) < pinAt);
      if (!branchSlotFacts(base, prior, pinAt, panelSlot).own) continue;
    }
    if (facts.own) out.set(id, { minor: facts.priceMinor, branchName: branch.name, slot: slots.L ? panelSlot : null });
  }
  return out;
}

/**
 * Sitenin son kopyası (kalemler ve şube satırları): önizlemeler sitenin kendi planına bununla bakar (siteKeepers;
 * bağlamanın kendisi taze listeyle: src/server/site-menu/link.ts › writeLinks). Bugün yalnız önizlemeler çağırır
 * (linkPricePreview, futurePlanGroups), işlemin dışında. İki okuma yine sırayla: Reader bir işlem de olabilir
 */
export async function copySide(db: Reader): Promise<SiteSide> {
  const items = (await readSiteSnapshot(db)).items;
  return { items, rows: (await readBranchPrices(db)).rows };
}

/** Boyun bağlı satırı ve satırın o boya istediği fiyat (kuruş; null: taban) */
type Intent = { productId: number; intent: number | null };

/** Kalem bağ alınca kalkan satırın satır satır istediği fiyat: M (ya da tek) satırın M'si; L kendi L'si, yoksa taban */
export function wholeIntents(slots: { M: { id: number } | null; L: { id: number } | null }, r: { priceMinor: number | null; priceMinorL: number }): Intent[] {
  return [
    ...(slots.M ? [{ productId: slots.M.id, intent: r.priceMinor }] : []),
    ...(slots.L ? [{ productId: slots.L.id, intent: r.priceMinor === null ? null : r.priceMinorL > 0 ? r.priceMinorL : null }] : []),
  ];
}

/**
 * Planın satır satır sitenin kendi satırıyla yine uygulandığı hedefler (siteKeepers; KALANLAR §4 11b N2): planın
 * `keptOn`'u. Tutan hedef yoksa ya da site bilinmiyorsa plan olduğu gibi
 */
export function withKept<T extends DroppedPlan>(plan: T, side: SiteSide | null, branchId: string | undefined, intents: readonly Intent[]): T {
  if (!side || !branchId) return plan;
  const keptOn: Record<number, string[]> = {};
  for (const x of intents) {
    const k = siteKeepers(side, branchId, plan.effectiveFrom, x.intent);
    if (k.length) keptOn[x.productId] = k;
  }
  return Object.keys(keptOn).length ? { ...plan, keptOn } : plan;
}

const productCols = {
  id: s.products.id,
  name: s.products.name,
  size: s.products.size,
  siteMenuId: s.products.siteMenuId,
  siteMenuSlot: s.products.siteMenuSlot,
  price: s.products.price,
  saleItemId: s.products.saleItemId,
};

/**
 * Kalemlerin ileri tarihli bütün şube fiyatı satırları (`t`'den sonra), satırın kalemi bağ alırsa kalkacaklar
 * (sale-items.ts › dropFuturePrices): panelin yazdıkları ve önceki bir site bağından kalanlar (KALANLAR §4 11b N1;
 * `source` ayrımı yok). `side` verilirse sitenin kendi planı (withKept). Önizlemeler ve bağlamanın kendisi
 * (src/server/site-menu/link.ts › freeItemsBefore) aynı hesabı okur. Yalnız okur
 */
export async function futureItemPlans(db: Reader, itemIds: readonly number[], t: number, side: SiteSide | null): Promise<(DroppedPlan & { saleItemId: number })[]> {
  const ids = [...new Set(itemIds)];
  if (!ids.length) return [];
  const bp = s.saleItemBranchPrices;
  const future = await db
    .select({ saleItemId: bp.saleItemId, branchId: bp.branchId, branchName: s.branches.name, effectiveFrom: bp.effectiveFrom, priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL })
    .from(bp)
    .innerJoin(s.branches, eq(s.branches.id, bp.branchId))
    .where(and(inArray(bp.saleItemId, ids), gt(bp.effectiveFrom, new Date(t))));
  if (!future.length) return [];
  const rows = side ? await db.select(productCols).from(s.products).where(inArray(s.products.saleItemId, [...new Set(future.map((p) => p.saleItemId))])) : [];
  return future.map((p) => {
    const plan = { saleItemId: p.saleItemId, branchName: p.branchName, effectiveFrom: iso(p.effectiveFrom), priceMinor: p.priceMinor, priceMinorL: p.priceMinorL };
    return withKept(plan, side, p.branchId, wholeIntents(slotRows(rows.filter((r) => r.saleItemId === p.saleItemId)), p));
  });
}

/** futureItemPlans'ın satırından kalemin kimliği atılır: önizleme yalnız planı taşır */
function planOnly(p: DroppedPlan & { saleItemId: number }): DroppedPlan {
  const { saleItemId, ...plan } = p;
  void saleItemId;
  return plan;
}

/**
 * Ürün kartının bağlama önizlemesi (KALANLAR §4 #11; saf cümleler src/lib/site-menu/link-prices.ts › linkPreviewNotes):
 * ürünün bağsız kalemindeki satırların ana şubedeki elle fiyatı, kalemin ileri tarihli şube fiyatları (futureItemPlans)
 * ve kalemde başka satır olup olmadığı; planlarda sitenin kendi planı (kopyadan; pencere hedefe göre süzer). Ürün
 * bağlıysa ya da kalemi yoksa null. Yalnız okur
 */
export async function linkPricePreview(db: Reader, productId: number, home: string | null, t: number = Date.now()): Promise<LinkPricePreview | null> {
  const [p] = await db.select({ saleItemId: s.products.saleItemId, siteMenuId: s.products.siteMenuId }).from(s.products).where(inArray(s.products.id, [productId]));
  if (!p || p.saleItemId === null || p.siteMenuId !== null) return null;
  const [item] = await db
    .select({ id: s.saleItems.id })
    .from(s.saleItems)
    .where(and(inArray(s.saleItems.id, [p.saleItemId]), isNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt)));
  if (!item) return null;
  const rowIds = (await db.select({ id: s.products.id }).from(s.products).where(inArray(s.products.saleItemId, [item.id]))).map((r) => r.id);
  const own = await homeOwnPrices(db, home, rowIds, t);
  const side = await copySide(db);
  const plans = await futureItemPlans(db, [item.id], t, side);
  const first = [...own.values()][0];
  const alone = rowIds.length === 1;
  return {
    home: first ? { name: first.branchName, own: [...own.entries()].map(([id, o]) => ({ productId: id, minor: o.minor })) } : null,
    plans: plans.map(planOnly),
    split: alone ? [] : ((await slotLossByProduct(db, [item.id], t, side)).get(productId) ?? []),
    alone,
  };
}

/**
 * Bölünmede bağlanan boyun uygulanmayacak ileri tarihli şube fiyatları (KALANLAR §4 #11 c; saf hesap
 * src/lib/site-menu/link-prices.ts › slotLostPlans), iki boylu her kalemin her satırı için: o satır tek başına bağlanırsa.
 * `side` verilirse sitenin kendi planı (withKept). Önizlemeler ve bağlamanın kendisi (src/server/site-menu/link.ts ›
 * writeLinks) aynı hesabı okur. `itemIds`: bağsız kalemler. Döner: ürün → planlar (yoksa girmez). Yalnız okur
 */
export async function slotLossByProduct(db: Reader, itemIds: readonly number[], t: number, side: SiteSide | null = null): Promise<Map<number, DroppedPlan[]>> {
  const out = new Map<number, DroppedPlan[]>();
  const ids = [...new Set(itemIds)];
  if (!ids.length) return out;
  const bp = s.saleItemBranchPrices;
  const prices = await db
    .select({ saleItemId: bp.saleItemId, branchId: bp.branchId, branchName: s.branches.name, effectiveFrom: bp.effectiveFrom, priceMinor: bp.priceMinor, priceMinorL: bp.priceMinorL })
    .from(bp)
    .innerJoin(s.branches, eq(s.branches.id, bp.branchId))
    .where(inArray(bp.saleItemId, ids));
  const withPlans = ids.filter((id) => prices.some((p) => p.saleItemId === id && Date.parse(iso(p.effectiveFrom)) > t));
  if (!withPlans.length) return out;
  const rows = await db.select(productCols).from(s.products).where(inArray(s.products.saleItemId, withPlans));
  // slotLostPlans şubeyi adıyla gruplar: adın şubesi (withKept'in satırları şube kimliğiyle)
  const branchOf = new Map(prices.map((p) => [p.branchName, p.branchId]));
  for (const id of withPlans) {
    const slots = slotRows(rows.filter((r) => r.saleItemId === id));
    if (!slots.M || !slots.L) continue;
    const base = { priceMinor: toMinor(slots.M.price), priceMinorL: toMinor(slots.L.price) };
    const rules = prices
      .filter((p) => p.saleItemId === id)
      .map((p) => ({ branchName: p.branchName, priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: iso(p.effectiveFrom) }));
    for (const [slot, row] of [
      ["M", slots.M],
      ["L", slots.L],
    ] as const) {
      const lost = slotLostPlans(base, rules, t, slot).map((x) => withKept(x, side, branchOf.get(x.branchName), [{ productId: row.id, intent: x.priceMinor }]));
      if (lost.length) out.set(row.id, lost);
    }
  }
  return out;
}

/**
 * Eşleştirme'nin toplu önizlemesi (KALANLAR §4 #11 c; saf hesap src/lib/site-menu/link-prices.ts › bulkDroppedPlans): ileri
 * tarihli şube fiyatı olan her bağsız kalemin satırları, bağ alırsa kalkacak satırları (futureItemPlans) ve bölünürse
 * satır satır bağlanan boyun uygulanmayacak planları (slotLossByProduct); ikisinde de sitenin kendi planı (kopyadan;
 * seçilen hedefe göre süzülür). Yalnız okur
 */
export async function futurePlanGroups(db: Reader, t: number = Date.now()): Promise<PlanGroup[]> {
  const bp = s.saleItemBranchPrices;
  const ids = [
    ...new Set(
      (
        await db
          .select({ saleItemId: bp.saleItemId })
          .from(bp)
          .innerJoin(s.saleItems, eq(s.saleItems.id, bp.saleItemId))
          .where(and(gt(bp.effectiveFrom, new Date(t)), isNull(s.saleItems.siteMenuId), isNull(s.saleItems.archivedAt)))
      ).map((p) => p.saleItemId),
    ),
  ];
  if (!ids.length) return [];
  const side = await copySide(db);
  const future = await futureItemPlans(db, ids, t, side);
  const rows = await db.select({ id: s.products.id, saleItemId: s.products.saleItemId }).from(s.products).where(inArray(s.products.saleItemId, ids));
  const loss = await slotLossByProduct(db, ids, t, side);
  return ids
    .map((id) => {
      const rowIds = rows.filter((r) => r.saleItemId === id).map((r) => r.id);
      return {
        rowIds,
        plans: future.filter((p) => p.saleItemId === id).map(planOnly),
        split: rowIds.flatMap((productId) => {
          const plans = loss.get(productId);
          return plans ? [{ productId, plans }] : [];
        }),
      };
    })
    .filter((g) => g.plans.length || g.split.length);
}

/**
 * "Hemen" (saniyeye yuvarlı), `notBefore`'dan (ms) önce değil: anı alınmış (panelin şube satırı ya da sitenin o kalem ve
 * şubedeki satırı) saniyeyse bir sonraki saniye. Aynı anda başka değerli satır sitenin 409'u olurdu; panelin satırıyla
 * aynı anda ayna panelin satırını ezmez. Bekler, ileri tarihli an yazmaz: denetim şubenin bugünkü fiyatına bakar
 */
async function freeInstant(taken: readonly number[], notBefore = 0): Promise<string> {
  for (;;) {
    const t = Math.floor(Date.now() / 1000) * 1000;
    if (t >= notBefore && !taken.includes(t)) return new Date(t).toISOString();
    const next = t < notBefore ? notBefore : t + 1_000;
    await new Promise((r) => setTimeout(r, Math.max(0, next + 5 - Date.now())));
  }
}

const instants = (rows: readonly { effectiveFrom: string }[]) => rows.map((r) => Date.parse(r.effectiveFrom));
/** Satırın imzası (an ve değerler): sitenin `createdAt`'i bozuksa boş gelir (şema), satırın kimliği yok */
const rowSig = (r: { effectiveFrom: string; priceMinor: number | null; priceMinorL: number }) => `${Date.parse(r.effectiveFrom)}:${r.priceMinor}:${r.priceMinorL}`;

/**
 * Kalem kalem yazımın süresi: bundan sonra yeni kaleme başlanmaz. Sayfaların `maxDuration`'ı 60 sn; her site isteği en çok
 * 8 sn, yazımdan sonra liste yeniden okunur ve gerekirse geri alınır (docs/SUBE.md › Hangi şubede satılacak: bağlanırken fiyat, ya hepsi ya hiç)
 */
const WRITE_BUDGET_MS = 12_000;

const failureReason = (e: unknown) =>
  pushFailureOf(e)?.kind === "timeout" ? "site 8 saniyede yanıt vermedi" : e instanceof UserError ? e.message : "panelde beklenmeyen bir hata oluştu";

/**
 * Planın satırlarını siteye yazar, kalem kalem. Bir kalemin bir satırı yazılamazsa o kalemin yazılmış (ya da zaman aşımıyla
 * yazılmış olabilecek) satırları geri alınır ve kalem reddedilir (nedeniyle); öbür kalemler sürer. Site kapalı görünürse
 * (ağ, zaman aşımı, 401, 5xx) ya da süre dolduysa sıradaki kalemler denenmez (reddedilir, siteye gitmez). Döner: yazılanlar
 * ve reddedilen kalemler (planın retleri dahil)
 */
export async function writeBranchCarries(user: { name: string }, list: SiteMenuList, set: CarrySet): Promise<{ written: WrittenCarry[]; refused: Map<string, string> }> {
  const written: WrittenCarry[] = [];
  const refused = new Map(set.refused);
  const allRows = list.branchPrices ?? [];
  const groups = new Map<string, CarryTarget[]>();
  for (const t of set.targets) if (t.plan.row) groups.set(t.siteMenuId, [...(groups.get(t.siteMenuId) ?? []), t]);
  const started = Date.now();
  let notTried: string | null = null;
  for (const [siteMenuId, targets] of groups) {
    if (!notTried && Date.now() - started > WRITE_BUDGET_MS) notTried = NOT_TRIED_LATE;
    if (notTried) {
      refused.set(siteMenuId, carryFailedText(priceOf(targets[0]), notTried));
      continue;
    }
    const done: WrittenCarry[] = [];
    let failed: { target: CarryTarget; reason: string } | null = null;
    for (const target of targets) {
      const row = target.plan.row!;
      const sent = { priceMinor: row.priceMinor, priceMinorL: target.item.priceMinorL > 0 ? row.priceMinorL : 0 };
      const seen = rowsOf(allRows, target.item.id, target.branch);
      const known = seen.map(rowSig);
      const at = await freeInstant([...target.panelAts, ...instants(seen)]);
      try {
        await writeBranchRowOf(carryActor(user.name), { item: target.item, allRows, branch: target.branch, effectiveFrom: at, row }, "fiyat yazılmadı");
        done.push({ target, at, sent, known });
      } catch (e) {
        if (!(e instanceof UserError)) console.error("[menu] bağlanan ürünün şube fiyatı", e);
        // Zaman aşımı ya da beklenmeyen hata: satır sitede yazılmış olabilir, geri alınır (geri alma siteyi yeniden okur:
        // satır sitede yoksa bir şey yazmaz)
        const failure = pushFailureOf(e);
        if (!(e instanceof UserError) || failure?.kind === "timeout") done.push({ target, at, sent, known });
        if (failure && isSiteDown(failure)) notTried = NOT_TRIED_DOWN;
        failed = { target, reason: failureReason(e) };
        break;
      }
    }
    if (!failed) {
      written.push(...done);
      continue;
    }
    const left = await undoBranchCarries(user, done);
    refused.set(siteMenuId, carryFailedText(priceOf(failed.target), failed.reason, left));
  }
  return { written, refused };
}

/** Sitenin taze listesi (geri almadan önce); okunamazsa null */
async function freshList(): Promise<SiteMenuList | null> {
  const secret = siteLinkSecret();
  if (!secret) return null;
  try {
    return await fetchSiteMenu(secret);
  } catch (e) {
    console.error("[menu] geri almadan önce site okunamadı", e);
    return null;
  }
}

/**
 * Yazılan satırları geri alır. Önce site yeniden okunur; her satır için:
 * - satır sitede yoksa (zaman aşımında yazılmamış) bir şey yazılmaz;
 * - yazımdan sonra sitede başka bir satır eklendiyse (başka yönetici, başka sekme; anı bizimkinden sonra) geri alınmaz:
 *   geri alma onu ezerdi; iletide sitenin şimdiki fiyatı. Yazımdan önce sitede olan satır (ör. önceden planlanmış ileri
 *   tarihli satır) bu sayılmaz: geri alma onu ezmez (bugüne yazılır), planlı satır yerinde kalır;
 * - yoksa sitenin ondan önceki kuralı yeni satır olarak yazılır (önceki kendi fiyatı ya da "tabana dön", undoRow).
 * Site okunamazsa hiçbiri yazılmaz (sitede ne olduğu bilinmeden yazılmaz). Site geri almada kapalı görünürse sıradakiler
 * denenmez. Döner: geri alınmayanlar (iletinin sonuna); geri alınanlar ve alınmayanlar İşlem geçmişine yazılır
 */
export async function undoBranchCarries(user: { name: string }, written: readonly WrittenCarry[]): Promise<UndoLeft[]> {
  if (!written.length) return [];
  const left: UndoLeft[] = [];
  const undone: string[] = [];
  const fresh = await freshList();
  let down = false;
  for (const w of written) {
    const t = w.target;
    if (!fresh?.branchPrices || down) {
      left.push({ kind: down ? "failed" : "unread", price: priceOf(t) });
      continue;
    }
    const item = fresh.items.find((i) => i.id === t.item.id) ?? t.item;
    const rows = rowsOf(fresh.branchPrices, t.item.id, t.branch);
    const mine = Date.parse(w.at);
    const ours = rows.some((r) => Date.parse(r.effectiveFrom) === mine && r.priceMinor === w.sent.priceMinor && r.priceMinorL === w.sent.priceMinorL);
    if (!ours) continue;
    const known = new Set(w.known);
    if (rows.some((r) => Date.parse(r.effectiveFrom) > mine && !known.has(rowSig(r)))) {
      const now = branchPriceAt({ priceMinor: item.priceMinor, priceMinorL: item.priceMinorL > 0 ? item.priceMinorL : 0 }, rows, Date.now());
      left.push({ kind: "stale", price: carryPriceText(t.branchName, now) });
      continue;
    }
    const at = await freeInstant([...t.panelAts, ...instants(rows)], mine + 1_000);
    try {
      await writeBranchRowOf(carryUndoActor(user.name), { item, allRows: fresh.branchPrices, branch: t.branch, effectiveFrom: at, row: undoRow(rows, mine) }, "geri alınmadı");
      undone.push(`${t.item.name} · ${priceOf(t)}`);
    } catch (e) {
      console.error("[menu] bağlanan ürünün şube fiyatı geri alınamadı", e);
      const failure = pushFailureOf(e);
      if (failure && isSiteDown(failure)) down = true;
      left.push({ kind: "failed", price: priceOf(t) });
    }
  }
  if (undone.length) await logActivity(user, "Bağlanmayan ürünün sitede yazılan şube fiyatı geri alındı", undone.join("; "));
  if (left.length) {
    await logActivity(user, "Bağlanmayan ürünün şube fiyatı sitede geri alınamadı", `${left.map((x) => `${x.price} (${UNDO_LEFT_NOTE[x.kind]})`).join("; ")} · Fiyatlar › Şube fiyatı'ndan bakılmalı`);
  }
  return left;
}

const UNDO_LEFT_NOTE: Record<UndoLeft["kind"], string> = {
  failed: "geri alma yazılamadı, sitede kaldı",
  stale: "sitede bu arada başka fiyat yazıldı, sitenin şimdiki fiyatı",
  unread: "site okunamadı, kalmış olabilir",
};

/** Bağlama isteklerinin etiketleri ve kilit altındaki süzgecin atlama nedenleri, site kalemine göre (iletiler için) */
export interface CarryContext {
  label: (siteMenuId: string) => string;
  skipped: (siteMenuId: string) => string | null;
}

/**
 * Menü kilidi altında, bağlamanın uygulayacağı listeyle: plan yeniden kurulur ve her satır sitede yazılmış görünmeli
 * (şubenin sitedeki fiyatı paneldekiyle aynı ve kendi satırı). Yazılan ama artık gerekmeyen satır da (istek bu arada
 * bağlanamaz oldu) bağlamayı durdurur: çağıran geri alır. Tutmazsa UserError (işlem geri döner, istekteki hiçbir ürün
 * bağlanmaz); ileti hangi ürün olduğunu ve nedenini söyler
 */
export async function assertBranchCarries(tx: Reader, list: SiteMenuList, requests: readonly CarryRequest[], written: readonly WrittenCarry[], t: number, ctx: CarryContext): Promise<void> {
  const set = await planBranchCarries(tx, list, requests, t);
  const [refusal] = set.refused.entries();
  if (refusal) throw new UserError(carryAbortText(ctx.label(refusal[0]), refusal[1]));
  const open = set.targets.find((x) => x.plan.row !== null);
  if (open) throw new UserError(carryChangedText(ctx.label(open.siteMenuId), priceOf(open), carryPriceText(open.branchName, open.plan.site)));
  const needed = new Set(set.targets.map(key));
  const orphan = written.find((w) => !needed.has(key(w.target)));
  if (orphan) throw new UserError(carryGoneText(ctx.label(orphan.target.siteMenuId), ctx.skipped(orphan.target.siteMenuId)));
}

/**
 * Siteye yazılan satırlar, bağlamadan önce İşlem geçmişine (sunucu arada düşse de sitedeki satırın izi kalır). Bağlama
 * kurulmazsa geri alma ayrıca yazılır (undoBranchCarries); kurulursa ikinci kayıt yok
 */
export async function logBranchCarries(user: { name: string }, written: readonly WrittenCarry[]): Promise<void> {
  if (!written.length) return;
  await logActivity(
    user,
    "Bağlanan ürünün şube fiyatı siteye yazıldı",
    `${written.map((w) => `${w.target.item.name} · ${priceOf(w.target)}`).join("; ")} · şubenin fiyatı değişmedi; bağlanmazsa geri alınır`,
  );
}
