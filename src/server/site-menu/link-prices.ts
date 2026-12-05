import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";

import { siteBagli } from "@/lib/branch-features";
import { slotRows } from "@/lib/menu/sale-items";
import { pushFailureOf } from "@/lib/prices/bulk";
import { rowsOf } from "@/lib/prices/branch";
import {
  carryActor,
  carryChangedText,
  carryFailedText,
  carryNoSiteText,
  carryPriceText,
  carryUndoActor,
  carryUnknownText,
  panelOwnPrice,
  planCarry,
  type CarryPlan,
  type SlotMinor,
} from "@/lib/site-menu/link-prices";
import type { SiteBranchPrice, SiteMenuItem, SiteMenuList } from "@/lib/site-menu/schema";
import { toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import { logActivity } from "@/server/actions/log";
import { UserError } from "@/server/actions/util";
import { getDb, schema as s } from "@/server/db";
import { writeBranchRowOf } from "@/server/prices/branch-write";

/**
 * Bağlanan ürünün şube fiyatı (docs/SUBE.md › Hangi şubede satılacak: şubeye eklerken fiyat › Bağlanırken; saf kurallar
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
 * 3. `assertBranchCarries`: menü kilidi altında, bağlamanın uygulayacağı (yazımdan sonra yeniden okunan) listeyle plan
 *    yeniden kurulur: her şubenin sitedeki fiyatı paneldekiyle aynı olmalı (P5-Ş1-b'nin tazelik ilkesi: panelin bildiği
 *    sitenin yanıtıyla doğrulanır, tutmazsa bağlanmaz). Tutmazsa ya da işlem başka bir nedenle geri dönerse çağıran
 *    yazılan satırları geri alır (`undoBranchCarries`). Site dış sistemdir, işleme katılamaz: "ya hepsi ya hiç" telafiyle.
 *
 * Kendi fiyatı olmayan (tabanı izleyen) şube için hiçbir şey yazılmaz: davranış eskisi gibi. Sitenin listelemediği site
 * şubesi bağlanınca menüden çıkar (sitenin kuralı, tasarım §8.1): fiyatı taşınmaz. Ana şubenin satırı hiç yazılmaz.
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
  /** Yazımın gördüğü satırlar (geri almanın fiyat bağı kuralı için) */
  allRows: SiteBranchPrice[];
}

const key = (t: { siteMenuId: string; branch: string }) => `${t.siteMenuId}\u0000${t.branch}`;
const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());
const priceOf = (t: CarryTarget) => carryPriceText(t.branchName, t.plan.want);

/**
 * İsteklerin şubelere taşınacak fiyatları, `t` anında. Yalnız bağsız kalemin (satış kalemi siteye bağlı değil) satırları
 * taşınır; şube kalemin menüsünde (`on_menu`), açık, fiziksel ve ana şube değil; panelde kendi fiyatı var (panelOwnPrice).
 * Satırın yuvası (M, L) panelin kalemindeki yeriyle (slotRows), sitenin yuvası isteğinkiyle eşlenir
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
    .select({ saleItemId: s.saleItemBranches.saleItemId, branchId: s.saleItemBranches.branchId })
    .from(s.saleItemBranches)
    .where(and(inArray(s.saleItemBranches.saleItemId, free), eq(s.saleItemBranches.onMenu, true)));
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
  const carried = new Map<string, { siteMenuId: string; branch: string; branchName: string; own: SlotMinor; slots: Partial<Record<SiteMenuSlot, number>>; panelAts: number[] }>();
  for (const itemId of free) {
    const slots = slotRows(rows.filter((r) => r.saleItemId === itemId));
    if (!slots.M) continue;
    const base = { priceMinor: toMinor(slots.M.price), priceMinorL: slots.L ? toMinor(slots.L.price) : 0 };
    const mine = requests.filter((r) => itemOf.get(r.productId) === itemId);
    for (const m of members.filter((x) => x.saleItemId === itemId)) {
      const b = branches.find((x) => x.id === m.branchId);
      if (!b || !b.active || b.kind !== "fiziksel" || b.id === home) continue;
      // Bağsız kalem şubenin bütün satırlarını okur (loadBranchMenu): panelin ve bağı kalkmış kalemin sitedeki geçmişi
      const bRows = prices
        .filter((p) => p.saleItemId === itemId && p.branchId === b.id)
        .map((p) => ({ priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: iso(p.effectiveFrom) }));
      const own = panelOwnPrice(base, bRows, t);
      if (!own) continue;
      for (const r of mine) {
        const panelSlot = slots.M.id === r.productId ? "M" : slots.L?.id === r.productId ? "L" : null;
        if (!panelSlot) continue;
        // Ana şube bilinmiyorsa hangi şubenin taban olduğu da bilinmez: taşınmaz, bağlanmaz
        if (home === null) out.refused.set(r.siteMenuId, carryUnknownText(carryPriceText(b.name, own)));
        else if (!siteBagli(b)) out.refused.set(r.siteMenuId, carryNoSiteText(carryPriceText(b.name, own)));
        if (home === null || !siteBagli(b)) continue;
        const k = key({ siteMenuId: r.siteMenuId, branch: b.id });
        const c = carried.get(k) ?? { siteMenuId: r.siteMenuId, branch: b.id, branchName: b.name, own, slots: {}, panelAts: [] };
        c.slots[r.slot] ??= panelSlot === "M" ? own.priceMinor : own.priceMinorL;
        c.panelAts.push(...bRows.map((x) => Date.parse(x.effectiveFrom)));
        carried.set(k, c);
      }
    }
  }
  for (const c of carried.values()) {
    const item = list.items.find((i) => i.id === c.siteMenuId);
    if (!item || out.refused.has(c.siteMenuId)) continue;
    // Sitenin listelemediği şube bağlanınca bu kalemin menüsünden çıkar (eski site `branches` göndermez: bütün site şubeleri)
    if (item.archived === true || (item.branches && !item.branches.includes(c.branch))) continue;
    if (!list.branchPrices) {
      out.refused.set(c.siteMenuId, carryUnknownText(carryPriceText(c.branchName, c.own)));
      continue;
    }
    const siteBase = { priceMinor: item.priceMinor, priceMinorL: item.priceMinorL > 0 ? item.priceMinorL : 0 };
    out.targets.push({ siteMenuId: c.siteMenuId, branch: c.branch, branchName: c.branchName, item, plan: planCarry(siteBase, rowsOf(list.branchPrices, item.id, c.branch), c.slots, t), panelAts: c.panelAts });
  }
  out.targets = out.targets.filter((x) => !out.refused.has(x.siteMenuId));
  return out;
}

/** "Hemen" (saniyeye yuvarlı): panelin satırlarından biri aynı andaysa bir sonraki saniye */
async function freeInstant(taken: readonly number[]): Promise<string> {
  for (;;) {
    const t = Math.floor(Date.now() / 1000) * 1000;
    if (!taken.includes(t)) return new Date(t).toISOString();
    await new Promise((r) => setTimeout(r, t + 1_005 - Date.now()));
  }
}

/**
 * Planın satırlarını siteye yazar, kalem kalem. Bir kalemin bir satırı yazılamazsa o kalemin yazılmış (ya da zaman aşımıyla
 * yazılmış olabilecek) satırları geri alınır ve kalem reddedilir (nedeniyle); öbür kalemler sürer. Döner: yazılanlar ve
 * reddedilen kalemler (planın retleri dahil)
 */
export async function writeBranchCarries(user: { name: string }, list: SiteMenuList, set: CarrySet): Promise<{ written: WrittenCarry[]; refused: Map<string, string> }> {
  const written: WrittenCarry[] = [];
  const refused = new Map(set.refused);
  const allRows = list.branchPrices ?? [];
  const groups = new Map<string, CarryTarget[]>();
  for (const t of set.targets) if (t.plan.row) groups.set(t.siteMenuId, [...(groups.get(t.siteMenuId) ?? []), t]);
  for (const [siteMenuId, targets] of groups) {
    const done: WrittenCarry[] = [];
    let failed: { target: CarryTarget; reason: string } | null = null;
    for (const target of targets) {
      const at = await freeInstant(target.panelAts);
      try {
        await writeBranchRowOf(carryActor(user.name), { item: target.item, allRows, branch: target.branch, effectiveFrom: at, row: target.plan.row! }, "fiyat yazılmadı");
        done.push({ target, at, allRows });
      } catch (e) {
        if (!(e instanceof UserError)) console.error("[menu] bağlanan ürünün şube fiyatı", e);
        // Zaman aşımı ya da beklenmeyen hata: satır sitede yazılmış olabilir, geri alınır (yazılmadıysa geri alma zararsız)
        const unsure = !(e instanceof UserError) || pushFailureOf(e)?.kind === "timeout";
        if (unsure) done.push({ target, at, allRows });
        failed = { target, reason: pushFailureOf(e)?.kind === "timeout" ? "site 8 saniyede yanıt vermedi" : e instanceof UserError ? e.message : "panelde beklenmeyen bir hata oluştu" };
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

/**
 * Yazılan satırları geri alır: her şubeye sitenin önceki kuralı yeni satır olarak (önceki kendi fiyatı ya da "tabana
 * dön"), yazılan satırdan en az bir saniye sonra. Döner: geri alınamayanların fiyat metni (sitede kalan); varsa İşlem
 * geçmişine de yazılır (Fiyatlar › Şube fiyatı'ndan düzeltilir)
 */
export async function undoBranchCarries(user: { name: string }, written: readonly WrittenCarry[]): Promise<string[]> {
  const left: string[] = [];
  for (const w of written) {
    const t = w.target;
    const at = new Date(Math.max(Math.floor(Date.now() / 1000) * 1000, Date.parse(w.at) + 1_000)).toISOString();
    const row = t.plan.row!;
    const allRows = [...w.allRows, { id: t.item.id, branch: t.branch, priceMinor: row.priceMinor, priceMinorL: row.priceMinorL, effectiveFrom: w.at, createdAt: w.at }];
    try {
      await writeBranchRowOf(carryUndoActor(user.name), { item: t.item, allRows, branch: t.branch, effectiveFrom: at, row: t.plan.undo }, "geri alınmadı");
    } catch (e) {
      console.error("[menu] bağlanan ürünün şube fiyatı geri alınamadı", e);
      left.push(priceOf(t));
    }
  }
  if (left.length) await logActivity(user, "Bağlanmayan ürünün şube fiyatı sitede geri alınamadı", `${left.join("; ")} · Fiyatlar › Şube fiyatı'ndan düzeltilmeli`);
  return left;
}

/**
 * Menü kilidi altında, bağlamanın uygulayacağı listeyle: plan yeniden kurulur ve her satır sitede yazılmış görünmeli
 * (şubenin sitedeki fiyatı paneldekiyle aynı ve kendi satırı). Yazılan ama artık gerekmeyen satır da (istek bu arada
 * bağlanamaz oldu) bağlamayı durdurur: çağıran geri alır. Tutmazsa UserError (işlem geri döner)
 */
export async function assertBranchCarries(tx: Reader, list: SiteMenuList, requests: readonly CarryRequest[], written: readonly WrittenCarry[], t: number): Promise<void> {
  const set = await planBranchCarries(tx, list, requests, t);
  const [refusal] = set.refused.values();
  if (refusal) throw new UserError(refusal);
  const open = set.targets.find((x) => x.plan.row !== null);
  if (open) throw new UserError(carryChangedText(priceOf(open)));
  const needed = new Set(set.targets.map(key));
  const orphan = written.find((w) => !needed.has(key(w.target)));
  if (orphan) throw new UserError(carryChangedText(priceOf(orphan.target)));
}

/** Bağlama kurulunca İşlem geçmişine: hangi kalemin hangi şubesine hangi fiyat yazıldı */
export async function logBranchCarries(user: { name: string }, written: readonly WrittenCarry[]): Promise<void> {
  if (!written.length) return;
  await logActivity(user, "Bağlanan ürünün şube fiyatı siteye yazıldı", written.map((w) => `${w.target.item.name} · ${priceOf(w.target)} (değişmedi)`).join("; "));
}
