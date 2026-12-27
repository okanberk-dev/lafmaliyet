import "server-only";

import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";

import { anaParaSubesi } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import {
  branchChangeReports,
  branchPriceAt,
  branchPriceTargets,
  branchViewList,
  dayStartMs,
  defaultEffectiveFrom,
  foldHomeRows,
  HOME_BRANCH_ID,
  homeFollowers,
  homeOthers,
  homeReportRows,
  OPTION_MENU_ITEM_IDS,
  oldPriceSales,
  pickViewBranch,
  rowsOf,
  siteSellsAt,
  storedRowsOf,
  type BaseTimeline,
  type HomeOther,
  type BranchChangeReport,
  type BranchSaleRow,
  type OldPriceSale,
  type PriceSources,
} from "@/lib/prices/branch";
import { homeAhead } from "@/lib/prices/pin";
import { addDays } from "@/lib/reminders";
import type { SiteBranchPrice, SiteMenuItem } from "@/lib/site-menu/schema";
import { fromMinor } from "@/lib/site-menu/slot";
import { productAliases } from "@/lib/product-aliases";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { listBranches, listBranchesTam } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { kapsamliKisiOf, satirGorunur } from "@/server/kapsam-kosulu";
import { siteLinkSecret } from "@/server/site-link";
import { loadPanelBranchItems, loadPanelBranchPriceHistory } from "@/server/menu/sale-items";
import { loadProductAliases } from "@/server/data/product-aliases";
import { readBranchPrices, readMenuSyncState, readSiteSnapshotOnce } from "@/server/site-menu/sync";

/**
 * Fiyatlar › Şube fiyatı ve Eski fiyattan satılanlar (docs/FIYATLAR.md › Şube fiyatı). Satırlar sitenin son okumasının
 * kopyasından (`menu_site_branch_prices`), taban sitenin kaleminden ve panelin fiyat geçmişinden (siteye bağlı ürünün
 * product_prices'ı), satışlar AsilPOS gün sonundan (pos_daily_sales, `list_prices`). Siteye gidilmez.
 */

export interface BranchTarget {
  id: string;
  name: string;
  /** Ana şube (Tuzla): fiyatı sitenin tabanıdır; "Hemen" tabanı yazar, ileri an site duyurduysa satır olur */
  home?: boolean;
}

export interface BranchPriceItem {
  id: string;
  name: string;
  category: string;
  /** Taban (sitenin kalemi), TL; L yoksa 0 */
  base: { M: number; L: number };
  /** Şubede şu an geçerli, TL; `from` şubenin kendi satırının anı (taban geçerliyse null) */
  current: { M: number; L: number; from: string | null };
  /** Kalemin bu şubedeki satırları, eskiden yeniye */
  rows: SiteBranchPrice[];
  /** Öteki adları: bağlı panel ürünlerinin ve kasanın adları (sitede "Tea", panelde "Çay"); aranır, adın altında görünür */
  aliases?: string[];
  /** Kalem bu şubede satılıyor (sitenin listesi, siteSellsAt). Tuzla'nın satmadığı kalemde "Değiştir" yok: taban yalnız öteki şubelerin fiyatıdır */
  sold: boolean;
  /**
   * Yalnız Tuzla'da: kalemi satan öteki şubeler ve satırları. Pencere Tuzla'nın fiyatı değişince değişecek şubeleri
   * bunlarla hesaplar (homeFollowers) ve onay ister
   */
  others?: HomeOther[];
  /**
   * Tuzla dışında: Tuzla'nın zamanlı fiyatı yürürlüğe girdi ama panelin taban kopyasına henüz gelmedi (src/lib/prices/pin.ts
   * › homeAhead). Sabitleme bu kalemi siteyle eşitlenene dek yazmaz
   */
  homeAhead?: boolean;
  /**
   * Yalnız Tuzla'da, şubelerle sınırlı yöneticide (docs/ROLLER.md): kalemin bütün boylarında tabanı onun olmayan bir şube de
   * izliyor, fiyatı yazamaz ("Değiştir" ve "İptal" yok; sunucu yazarken yeniden denetler). Hangi şube olduğu istemciye gitmez
   */
  kilitli?: boolean;
}

export interface BranchPriceContext {
  /** KARAOKE_SYNC_SECRET kurulu */
  configured: boolean;
  /** Site son çekmede `writes.branchPrice` duyurdu: yazım önerilir */
  writes: boolean;
  /** Site ana şubeye (Tuzla) zamanlı satır kabul ediyor (`writes.homeBranchPrice`, site #337); yoksa Tuzla'da yalnız Hemen */
  writesHome: boolean;
  /** Satırlar hiç alındı mı (eski site ya da henüz çekilmedi: null) */
  rowsAt: string | null;
  /** Sekmelerin okuduğu şubeler: açık, fiziksel, Tuzla dahil ve başta (branchViewList) */
  branches: BranchTarget[];
  /**
   * Toplu değiştir'in Şube seçimindeki yazılabilen şubeler (Tuzla hariç: orada "Tuzla (ana şube · taban)" boş değerdir;
   * yabancı para birimli şube hariç: önizleme lira tabanıyla, kayıt reddedilir)
   */
  targets: BranchTarget[];
  /** "Başka an"ın ilk değeri ve "Yarın 05:00": sonraki iş günü 05:00 İstanbul (seçimin varsayılanı Hemen) */
  defaultEffective: string;
}

async function context(now: Date) {
  const [state, snapshot, prices, branches] = await Promise.all([readMenuSyncState(), readSiteSnapshotOnce(), readBranchPrices(), listBranches()]);
  const ctx: BranchPriceContext = {
    configured: Boolean(siteLinkSecret()),
    writes: state.writesBranchPrice === true,
    writesHome: state.writesBranchPrice === true && state.writesHomeBranchPrice === true,
    rowsAt: prices.at,
    branches: branchViewList(branches).map((b) => ({ id: b.id, name: b.name, home: b.id === HOME_BRANCH_ID })),
    targets: branchPriceTargets(branches.filter(anaParaSubesi)).map((b) => ({ id: b.id, name: b.name })),
    defaultEffective: defaultEffectiveFrom(now),
  };
  return { ctx, items: snapshot.items, rows: prices.rows, branchList: branches };
}

/**
 * Seçilen şube: panelin seçimi (şube kapsamı C P2-5) açık bir fiziksel şubeyse o (Tuzla dahil), değilse ("Tümü", online
 * kanal) Tuzla. Önceden yalnız yazılabilen şubelerden seçiliyor, Tuzla seçiliyken Marina açılıyordu
 */
export function pickBranch(branches: readonly BranchTarget[], wanted: string | string[] | undefined): BranchTarget | null {
  return pickViewBranch(branches, wanted);
}

/**
 * Toplu değiştir'in Şube seçimi: site şube fiyatını duyurduysa ve yazılabilen şube varsa şubeler, kalemlerin tabanı ve
 * satırlar (önizleme şubenin Geçerlilik anındaki fiyatını gösterir); değilse null (Şube seçimi görünmez).
 */
export async function loadBranchBulk(now: Date = new Date()): Promise<{
  branches: BranchTarget[];
  defaultEffective: string;
  items: Record<string, { priceMinor: number; priceMinorL: number }>;
  rows: SiteBranchPrice[];
} | null> {
  const { ctx, items, rows } = await context(now);
  if (!ctx.configured || !ctx.writes || !ctx.targets.length) return null;
  return {
    branches: ctx.targets,
    defaultEffective: ctx.defaultEffective,
    items: Object.fromEntries(items.map((i) => [i.id, { priceMinor: i.priceMinor, priceMinorL: i.priceMinorL }])),
    rows,
  };
}

/** Şube fiyatı sekmesi: şubenin kalemleri (seçenekler hariç), tabanı, şu anki fiyatı ve satırları */
export async function loadBranchPrices(
  wanted: string | string[] | undefined,
  now: Date = new Date(),
  /** `aliases`: kalemlerin öteki adları (yalnız Şube fiyatı sekmesinin araması; öteki okuyucular istemez) */
  opts: { aliases?: boolean } = {},
): Promise<{ ctx: BranchPriceContext; branch: BranchTarget | null; items: BranchPriceItem[] }> {
  const { ctx, items, rows, branchList } = await context(now);
  const branch = pickBranch(ctx.branches, wanted);
  if (!branch) return { ctx, branch, items: [] };
  const t = now.getTime();
  const aliasesOf = opts.aliases ? await siteItemAliases(items) : new Map<string, string[]>();
  const home = branch.id === HOME_BRANCH_ID;
  const kisi = home ? kapsamliKisiOf() : null;
  // yönetici-kapsamı: tam-kutuk tabanı izleyen, onun olmayan şubeler: yalnız "yazılabilir mi" bilgisi çıkar
  const disi = kisi ? (await listBranchesTam()).filter((b) => !yoneticiSubeyiGorur(kisi, b.id)) : [];
  const kilitli = (i: SiteMenuItem) => {
    const others = homeOthers(i, rows, disi);
    return (i.priceMinorL > 0 ? (["M", "L"] as const) : (["M"] as const)).every((slot) => homeFollowers({ base: i, others, slots: [slot], at: t, next: i }).length > 0);
  };
  const list = items
    .filter((i) => !OPTION_MENU_ITEM_IDS.includes(i.id))
    .map((i): BranchPriceItem => {
      const own = rowsOf(rows, i.id, branch.id);
      const p = branchPriceAt(i, own, t);
      return {
        id: i.id,
        name: i.name,
        category: i.categoryLabel || i.categoryKey,
        base: { M: fromMinor(i.priceMinor), L: fromMinor(i.priceMinorL) },
        current: { M: fromMinor(p.priceMinor), L: fromMinor(p.priceMinorL), from: p.from },
        rows: own,
        aliases: aliasesOf.get(i.id),
        sold: siteSellsAt(i, branch.id),
        ...(home ? { others: homeOthers(i, rows, branchList), ...(disi.length && kilitli(i) ? { kilitli: true } : {}) } : { homeAhead: homeAhead(i, rowsOf(rows, i.id, HOME_BRANCH_ID), t) }),
      };
    });
  return { ctx, branch, items: list };
}

/**
 * Site kaleminin öteki adları (Şube fiyatı araması): bağlı panel ürünlerinin adı ve onların kasa adları
 * (src/server/data/product-aliases.ts). Okunamazsa boş: arama yalnız sitenin adıyla
 */
async function siteItemAliases(items: readonly SiteMenuItem[]): Promise<Map<string, string[]>> {
  try {
    const [linked, productAliasMap] = await Promise.all([
      getDb().select({ id: s.products.id, name: s.products.name, siteMenuId: s.products.siteMenuId }).from(s.products).where(isNotNull(s.products.siteMenuId)),
      loadProductAliases(),
    ]);
    const names = new Map<string, string[]>();
    for (const p of linked) if (p.siteMenuId) names.set(p.siteMenuId, [...(names.get(p.siteMenuId) ?? []), p.name, ...(productAliasMap.get(p.id) ?? [])]);
    const out = new Map<string, string[]>();
    for (const i of items) {
      const a = productAliases(i.name, names.get(i.id) ?? []);
      if (a.length) out.set(i.id, a);
    }
    return out;
  } catch (e) {
    console.error("[sube-fiyati] öteki adlar okunamadı", e);
    return new Map();
  }
}

/**
 * Fiyatlar › Şube fiyatı'nın bağsız kalemi (Ş-E4; satırın sahibi panel, tasarım §2.2): şubenin menüsünde satırı olan ve
 * siteye bağlı olmayan ürünler, tabanı (panelin fiyatı), şubede şu anki fiyatı ve satırları. Site bağlantısından bağımsız
 */
export interface PanelBranchPriceItem {
  saleItemId: number;
  name: string;
  category: string;
  /** Şubenin menüsünde mi (kaldırılmışsa false; fiyatı yine yazılır) */
  onMenu: boolean;
  /** Taban (panelin fiyatı), TL; L yoksa 0 */
  base: { M: number; L: number };
  current: { M: number; L: number; from: string | null };
  rows: { priceMinor: number | null; priceMinorL: number; effectiveFrom: string }[];
  /** Öteki adları (kasanın adları; src/server/data/product-aliases.ts) */
  aliases?: string[];
}

/** Şubenin bağsız kalemleri (Fiyatlar › Şube fiyatı'nın ikinci kartı) */
export async function loadPanelBranchPrices(branchId: string, now: Date = new Date()): Promise<PanelBranchPriceItem[]> {
  const t = now.getTime();
  const [panelItems, aliases] = await Promise.all([loadPanelBranchItems(branchId), loadProductAliases()]);
  return panelItems
    .map((i) => {
      const p = branchPriceAt(i.base, i.rows, t);
      return {
        saleItemId: i.saleItemId,
        name: i.name,
        category: i.category,
        onMenu: i.onMenu,
        base: { M: fromMinor(i.base.priceMinor), L: fromMinor(i.base.priceMinorL) },
        current: { M: fromMinor(p.priceMinor), L: fromMinor(p.priceMinorL), from: p.from },
        rows: i.rows,
        aliases: productAliases(i.name, [...(aliases.get(i.productId) ?? []), ...(i.productIdL !== null ? (aliases.get(i.productIdL) ?? []) : [])]),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

/**
 * Ürünler listesinin şube görünümü: bağsız ürünün (boyun) şubede geçerli kendi fiyatı (panelin satırı), TL. Şubenin
 * kendi satırı yoksa (taban geçerli) ürün haritada yok
 */
export async function loadPanelBranchProductPrices(branchId: string, now: Date = new Date()): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const t = now.getTime();
  for (const it of await loadPanelBranchItems(branchId)) {
    const p = branchPriceAt(it.base, it.rows, t);
    if (p.from === null) continue;
    out.set(it.productId, fromMinor(p.priceMinor));
    if (it.productIdL !== null && p.priceMinorL > 0) out.set(it.productIdL, fromMinor(p.priceMinorL));
  }
  return out;
}

/** Eski fiyattan satılanlar en çok bu kadar gün geriye bakar */
export const OLD_PRICE_DAYS = 90;

export interface OldPriceReport {
  ctx: BranchPriceContext;
  branch: BranchTarget | null;
  /** Kalem adları (id → ad) */
  names: Record<string, string>;
  changes: BranchChangeReport[];
  sales: OldPriceSale[];
  /** Raporun ilk günü ve AsilPOS'un liste fiyatı gönderdiği gün var mı (yoksa her durum Bilinmiyor) */
  from: string;
  hasListPrices: boolean;
}

/** Taban fiyatın zaman çizgisi: siteye bağlı ürünün fiyat geçmişi (panelin yazdığı ya da siteden gelen) */
async function baseTimelines(items: readonly SiteMenuItem[]): Promise<Map<string, PriceSources["base"]>> {
  const db = getDb();
  const linked = await db
    .select({ id: s.products.id, siteMenuId: s.products.siteMenuId, slot: s.products.siteMenuSlot })
    .from(s.products)
    .where(isNotNull(s.products.siteMenuId));
  const ids = linked.map((p) => p.id);
  const history = ids.length
    ? await db
        .select({ productId: s.productPrices.productId, before: s.productPrices.priceBefore, after: s.productPrices.price, at: s.productPrices.changedAt })
        .from(s.productPrices)
        .where(inArray(s.productPrices.productId, ids))
        .orderBy(asc(s.productPrices.changedAt))
    : [];
  const byProduct = new Map<number, BaseTimeline["changes"]>();
  for (const h of history) byProduct.set(h.productId, [...(byProduct.get(h.productId) ?? []), { at: h.at.getTime(), before: h.before, after: h.after }]);
  const out = new Map<string, PriceSources["base"]>();
  for (const i of items) {
    const changesOf = (slot: "M" | "L") => {
      const p = linked.find((x) => x.siteMenuId === i.id && x.slot === slot);
      return p ? (byProduct.get(p.id) ?? []) : [];
    };
    out.set(i.id, { M: { current: fromMinor(i.priceMinor), changes: changesOf("M") }, L: { current: fromMinor(i.priceMinorL), changes: i.priceMinorL > 0 ? changesOf("L") : [] } });
  }
  return out;
}

/** Eski fiyattan satılanlar sekmesi: şubenin fiyat değişiklikleri (durumuyla) ve eski fiyattan satışlar */
export async function loadOldPriceReport(wanted: string | string[] | undefined, now: Date = new Date()): Promise<OldPriceReport> {
  const { ctx, items, rows } = await context(now);
  const branch = pickBranch(ctx.branches, wanted);
  const from = addDays(businessDate(now), -OLD_PRICE_DAYS);
  const names = Object.fromEntries(items.map((i) => [i.id, i.name]));
  if (!branch) return { ctx, branch, names, changes: [], sales: [], from, hasListPrices: false };
  // Taban: panelin fiyat geçmişi, sitede tabana işlenmiş Tuzla satırları kendi anlarında (eşitleme anında değil)
  const homeRows = rows.filter((r) => r.branch === HOME_BRANCH_ID);
  const bases = new Map([...(await baseTimelines(items))].map(([id, b]) => [id, foldHomeRows(b, storedRowsOf(homeRows, id, HOME_BRANCH_ID))] as const));
  const branchRows = rows.filter((r) => r.branch === branch.id);
  const sources = new Map<string, PriceSources>();
  for (const i of items) {
    if (OPTION_MENU_ITEM_IDS.includes(i.id)) continue;
    sources.set(i.id, { base: bases.get(i.id)!, rows: rowsOf(branchRows, i.id, branch.id) });
  }
  // Tuzla'nın değişiklikleri: kendi satırları ve tabanın değişiklikleri (Hemen ve Toplu değiştir de Tuzla'nın fiyatıdır)
  const reportRows =
    branch.id === HOME_BRANCH_ID ? homeReportRows(branchRows, new Map([...sources].map(([id, src]) => [id, src.base])), dayStartMs(from)) : branchRows;
  const raw = await getDb()
    .select({ date: s.posDailySales.date, siteMenuId: s.posDailySales.siteMenuId, slot: s.posDailySales.slot, qty: s.posDailySales.qty, listPrices: s.posDailySales.listPrices })
    .from(s.posDailySales)
    .where(
      and(
        eq(s.posDailySales.branchId, branch.id),
        gte(s.posDailySales.date, from),
        isNotNull(s.posDailySales.siteMenuId),
        isNotNull(s.posDailySales.slot),
        eq(s.posDailySales.isAddon, false),
        eq(s.posDailySales.isService, false),
      ),
    );
  const sales: BranchSaleRow[] = raw.flatMap((r) =>
    r.siteMenuId && r.slot ? [{ date: r.date, siteMenuId: r.siteMenuId, slot: r.slot, qty: r.qty, listPrices: Array.isArray(r.listPrices) ? r.listPrices : null }] : [],
  );
  return {
    ctx,
    branch,
    names,
    changes: branchChangeReports({ rows: reportRows, sources, sales, now: now.getTime() }),
    sales: oldPriceSales({ sales, sources }),
    from,
    hasListPrices: sales.some((x) => x.listPrices),
  };
}

/** Fiyatlar › Geçmiş'in şube fiyatı satırı (şube kapsamı C P2-8): sitedeki şube fiyatı kaydı, kalemin adıyla */
export interface BranchPriceHistoryRow {
  key: string;
  branch: string;
  name: string;
  /** TL, KDV dahil (M ya da tek fiyat; null: şube bu boyu tabandan alır) */
  price: number | null;
  /** TL; 0 = tek boy ya da tabandan */
  priceL: number;
  effectiveFrom: string;
  createdAt: string;
}

/**
 * Şube fiyatlarının geçmişi (Fiyatlar › Geçmiş; şube kapsamı C P2-8): panelin ürün fiyatı geçmişi (product_prices) şube
 * fiyatını taşımaz; sitenin şube fiyatı satırları burada, yeni önce, en çok `limit`. Seçili şube açık bir fiziksel şubeyse
 * (Tuzla dahil) yalnız onunkiler, değilse ("Tümü") bütün şubelerin. Bağlantı kurulmamışsa ya da satır yoksa boş
 */
export async function loadBranchPriceHistory(wanted: string, limit = 100, now: Date = new Date()): Promise<BranchPriceHistoryRow[]> {
  const { ctx, items, rows } = await context(now);
  const branchList = await listBranches();
  const branchName = new Map(branchList.map((b) => [b.id, b.name]));
  // Bağsız kalemin şube fiyatı panelde (Ş-E4): seçili şube açık bir şubeyse yalnız onunkiler (Tuzla dahil: bağsız kalemde
  // her şube satır alır), değilse hepsi. Okunamazsa yalnız sitenin satırları
  const panelOnly = branchList.some((b) => b.id === wanted && b.kind === "fiziksel") ? wanted : null;
  const panel = (await loadPanelBranchPriceHistory(panelOnly, limit).catch(() => [])).map((r) => ({
    key: `panel|${r.branchId}|${r.saleItemId}|${r.effectiveFrom}|${r.createdAt}`,
    branch: branchName.get(r.branchId) ?? r.branchId,
    name: r.name,
    price: r.priceMinor === null ? null : fromMinor(r.priceMinor),
    priceL: fromMinor(r.priceMinorL),
    effectiveFrom: r.effectiveFrom,
    createdAt: r.createdAt,
  }));
  if (!ctx.configured || !rows.length) return panel;
  // Seçili şube açık bir fiziksel şubeyse (Tuzla dahil) yalnız onunkiler; önceden Tuzla seçiliyken Marina'nınki de görünüyordu
  const only = ctx.branches.some((b) => b.id === wanted) ? wanted : null;
  const nameOf = new Map(items.map((i) => [i.id, i.name]));
  const site = rows
    // Şubelerle sınırlı yönetici yalnız kendi şubelerininkini görür
    .filter((r) => (only === null || r.branch === only) && satirGorunur(r.branch))
    .map((r) => ({
      key: `${r.branch}|${r.id}|${r.effectiveFrom}|${r.createdAt}`,
      branch: branchName.get(r.branch) ?? r.branch,
      name: nameOf.get(r.id) ?? r.id,
      price: r.priceMinor === null ? null : fromMinor(r.priceMinor),
      priceL: fromMinor(r.priceMinorL),
      effectiveFrom: r.effectiveFrom,
      createdAt: r.createdAt,
    }));
  return [...site, ...panel].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.effectiveFrom.localeCompare(a.effectiveFrom)).slice(0, limit);
}
