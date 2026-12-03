import { cleanName, nameKey } from "@/lib/count-item";
import { pendingProposalIssue } from "@/lib/recipe-change";

import { menuNameKey, similarNames, type SiteGap } from "./names";
import type { SiteMenuItem } from "./schema";
import { isSingleSize, slotPriceMinor, type SiteMenuSlot } from "./slot";

/**
 * "Yalnız sitede" kalemden panel ürünü açma (denetim E-48; Ürünler › Site menüsü › Yalnız sitede › "Panelde aç ve
 * bağla"). Saf: pencerenin ön dolumu (ad, kategori tahmini, boylar ve sitenin fiyatları) ve sunucunun aynı ad + boy
 * denetimi. Ürünler sunucuda tek işlemde açılır ve aynı işlemde kalemin yuvalarına bağlanır
 * (src/server/site-menu/link.ts › createLinkedProducts); fiyat ve menü durumu sitenindir.
 */

export type PanelSize = "M" | "L" | "Tek";

/** Kategori tahmininin dayanağı (pencerede yazılır; yönetici değiştirebilir) */
export type CategorySource = "pair" | "site-category" | "name";

export const CATEGORY_SOURCE_TEXT: Record<CategorySource, string> = {
  pair: "öteki boyun kategorisi",
  "site-category": "sitede aynı kategorideki ürünlerin çoğu burada",
  name: "sitedeki kategori adıyla aynı",
};

export interface NewFromSiteRow {
  slot: SiteMenuSlot;
  /** Panelde açılacak boy: iki boylu kalemde yuvanın boyu, tek boyluda "Tek" (değiştirilebilir) */
  size: PanelSize;
  /** Yuvanın sitedeki fiyatı (kuruş); ürün bu fiyatla açılır */
  priceMinor: number;
}

export interface NewFromSiteDraft {
  siteMenuId: string;
  name: string;
  categoryId: number | null;
  categorySource: CategorySource | null;
  rows: NewFromSiteRow[];
  /** Kalemin öteki yuvası panelde bağlıysa o ürünün adı ve boyu ("Matcha Latte · M"): ad ondan gelir */
  pair: { name: string; size: string } | null;
}

export interface DraftProduct {
  name: string;
  size: string;
  categoryId: number;
  link: { siteMenuId: string; slot: SiteMenuSlot } | null;
}

/** Tek boylu kalemin yuvası M'dir; panelde boyu "Tek" önerilir (yuva boydan bağımsızdır: docs/SITE-MENU.md) */
export function rowSize(item: Pick<SiteMenuItem, "priceMinorL">, slot: SiteMenuSlot): PanelSize {
  return isSingleSize(item) ? "Tek" : slot;
}

/**
 * Pencerenin ön dolumu. Ad: kalemin öteki yuvası panelde bir ürüne bağlıysa onun adı (M/L tek ürün olarak eşleşsin),
 * değilse sitedeki ad. Kategori sırayla: öteki boyun kategorisi; sitede aynı kategorideki kalemlere bağlı panel
 * ürünlerinin en çok bulunduğu kategori (eşitlikte panelin sırası); sitedeki kategori adıyla aynı ya da benzer adlı
 * panel kategorisi; bulunamazsa boş (yönetici seçer).
 */
export function newFromSiteDraft(
  gap: SiteGap,
  items: readonly SiteMenuItem[],
  products: readonly DraftProduct[],
  categories: readonly { id: number; name: string }[],
): NewFromSiteDraft {
  const item = gap.item;
  const rows = gap.slots.flatMap((slot) => {
    const priceMinor = slotPriceMinor(item, slot);
    return priceMinor === null ? [] : [{ slot, size: rowSize(item, slot), priceMinor }];
  });
  const known = new Set(categories.map((c) => c.id));
  const pair = products.find((p) => p.link?.siteMenuId === item.id && known.has(p.categoryId)) ?? products.find((p) => p.link?.siteMenuId === item.id);
  if (pair) {
    return {
      siteMenuId: item.id,
      name: pair.name,
      categoryId: known.has(pair.categoryId) ? pair.categoryId : null,
      categorySource: known.has(pair.categoryId) ? "pair" : null,
      rows,
      pair: { name: pair.name, size: pair.size },
    };
  }
  const base = { siteMenuId: item.id, name: cleanName(item.name), rows, pair: null };

  // Sitede aynı kategorideki kalemlere bağlı ürünler hangi panel kategorisinde
  const sameSiteCategory = new Set(items.filter((i) => i.id !== item.id && i.categoryKey && i.categoryKey === item.categoryKey).map((i) => i.id));
  const votes = new Map<number, number>();
  for (const p of products) if (p.link && sameSiteCategory.has(p.link.siteMenuId) && known.has(p.categoryId)) votes.set(p.categoryId, (votes.get(p.categoryId) ?? 0) + 1);
  if (votes.size) {
    const best = Math.max(...votes.values());
    const winner = categories.find((c) => votes.get(c.id) === best)!;
    return { ...base, categoryId: winner.id, categorySource: "site-category" };
  }

  const label = menuNameKey(item.categoryLabel);
  const byName = label ? (categories.find((c) => menuNameKey(c.name) === label) ?? categories.find((c) => similarNames(menuNameKey(c.name), label))) : undefined;
  if (byName) return { ...base, categoryId: byName.id, categorySource: "name" };
  return { ...base, categoryId: null, categorySource: null };
}

/**
 * Aynı ad + boyda bekleyen yeni ürün önerisi varken (pendingProposalIssue) metnin sonu: öneri onaylanınca ürün
 * personelin reçetesiyle açılır, sitedeki kaleme Öneriler sekmesinden (aynı ad) bağlanır.
 */
export const NEW_FROM_SITE_PENDING_THEN = "önce Onaylar'da onaylayın (ürün reçetesiyle açılır), sonra Öneriler sekmesinden bağlayın";

/**
 * Aynı ad + boyda panel ürünü (Türkçe büyük/küçük harf ve boşluk farkı gözetmeden): açmak yerine o ürün bağlanmalı.
 * Pencere gönderilmeden, sunucu kilit altında aynı kuralla söyler.
 */
export function newFromSiteTaken(name: string, sizes: readonly string[], products: readonly { name: string; size: string }[]): string | null {
  const key = nameKey(name);
  if (!key) return null;
  const hit = products.find((p) => sizes.includes(p.size) && nameKey(p.name) === key);
  if (!hit) return null;
  return `“${hit.name} · ${hit.size}” panelde zaten var: yenisini açmak yerine onu bağlayın (Öneriler ya da Panelde bağlı değil sekmesi)`;
}

/** Toplu açılacak kalem: ön dolumun önerdiği ad, kategori ve boylarla (fiyatlar sitenin) */
export interface BulkNewFromSiteRow {
  siteMenuId: string;
  siteName: string;
  name: string;
  categoryId: number;
  rows: NewFromSiteRow[];
}

/** Toplu açmada atlanan kalem ve nedeni (tek tek "Panelde aç ve bağla"yla açılır) */
export interface BulkNewFromSiteSkip {
  siteMenuId: string;
  siteName: string;
  reason: string;
}

/** Toplu açmanın panel ürünü: ad, boy ve (varsa) site bağı; önerinin adı için kimlik */
export interface BulkProduct {
  id?: number;
  name: string;
  size: string;
  link?: { siteMenuId: string } | null;
}

/**
 * Toplu açmada kalemi atlatan site ve bağ durumu (HER-ÜRÜN inceleme düzeltmesi; ekran ve sunucu aynı kuralla). Toplu açma
 * yalnız gerçekten panelde olmayan kalemi açar; tek tek pencere bunları ya uyarır ya da açmaz:
 * - sitede menüden kaldırılmış (`archived`) ya da menüde değil (`onMenu: false`): açılsa şubesiz ürün olurdu;
 * - Öneriler sekmesinde kaleme önerilen panel ürünü var (eski ad, benzer ad ya da aynı adın başka boyu: sitede tek boy
 *   "Protein Shake", panelde "Protein Shake · L"): yenisini açmak eskisini bağsız bırakıp ürünü ikiye bölerdi;
 * - sitede aynı adlı başka bir kalem panelde zaten bağlı (iki "Elma"dan biri): bağlar düzelmeden açılırsa aynı ürünün
 *   reçetesiz kopyası olurdu (BAĞ-DÜZ).
 */
export function bulkSiteIssue(
  siteMenuId: string,
  items: readonly Pick<SiteMenuItem, "id" | "name" | "archived" | "onMenu">[],
  products: readonly BulkProduct[],
  suggestions: readonly { siteMenuId: string; productId: number }[],
): string | null {
  const item = items.find((i) => i.id === siteMenuId);
  if (item?.archived) return "sitede menüden kaldırılmış; açılmaz";
  if (item?.onMenu === false) return "sitede menüde değil; gerekiyorsa tek tek açın";
  const byId = new Map(products.flatMap((p) => (p.id === undefined ? [] : [[p.id, p] as const])));
  const suggested = suggestions.filter((sg) => sg.siteMenuId === siteMenuId).map((sg) => byId.get(sg.productId));
  if (suggested.length) {
    const names = suggested.map((p) => (p ? `${p.name} · ${p.size}` : "panel ürünü")).join(", ");
    return `önerisi var: ${names}; aynı ürünse yenisini açmak yerine Öneriler sekmesinden bağlayın`;
  }
  const key = item ? menuNameKey(item.name) : "";
  if (key) {
    const twins = new Set(items.filter((i) => i.id !== siteMenuId && menuNameKey(i.name) === key).map((i) => i.id));
    const bound = products.find((p) => p.link && twins.has(p.link.siteMenuId));
    if (bound) return `sitede aynı adlı başka kalem (${bound.link!.siteMenuId}) panelde “${bound.name} · ${bound.size}” ürününe bağlı; önce bağları düzeltin, sonra tek tek açın`;
  }
  return null;
}

/**
 * "Hepsini panelde aç ve bağla" (HER-ÜRÜN): "Yalnız sitede" kalemlerinden ön dolumu eksiksiz olanlar, pencerede
 * değiştirilmeden açılacak hâliyle. Fiyat ve menü durumu sitenindir (değişmez). Atlanır (nedeniyle; tek tek pencereden
 * açılır ya da bağlanır): sitede menüden kaldırılmış ya da menüde olmayan, önerisi olan, sitede aynı adlı başka kalemi
 * panelde bağlı olan (bulkSiteIssue), fiyatı olmayan, kategorisi tahmin edilemeyen, panelde aynı ad + boyda ürünü olan,
 * aynı ad + boyda bekleyen yeni ürün önerisi olan ve toplu listede aynı ad + boyu daha önce alan kalem. Sunucu her kalemi
 * yine tek tek, kilit altında aynı kuralla denetler.
 */
export function bulkNewFromSite(
  drafts: readonly NewFromSiteDraft[],
  items: readonly Pick<SiteMenuItem, "id" | "name" | "archived" | "onMenu">[],
  products: readonly BulkProduct[],
  pendingNew: readonly { name: string; size: PanelSize; by: string | null }[],
  suggestions: readonly { siteMenuId: string; productId: number }[],
): { ready: BulkNewFromSiteRow[]; skipped: BulkNewFromSiteSkip[] } {
  const siteName = new Map(items.map((i) => [i.id, i.name]));
  const ready: BulkNewFromSiteRow[] = [];
  const skipped: BulkNewFromSiteSkip[] = [];
  const claimed: { name: string; size: string }[] = [];
  for (const d of drafts) {
    const base = { siteMenuId: d.siteMenuId, siteName: siteName.get(d.siteMenuId) ?? d.name };
    const name = cleanName(d.name);
    const sizes = d.rows.map((r) => r.size);
    const reason =
      bulkSiteIssue(d.siteMenuId, items, products, suggestions) ??
      (!d.rows.length
        ? "sitede fiyatı yok"
        : d.categoryId === null
          ? "kategorisi tahmin edilemedi; tek tek açıp kategorisini seçin"
          : name.length < 2
            ? "adı çok kısa"
            : (newFromSiteTaken(name, sizes, products) ??
              pendingProposalIssue(name, sizes, pendingNew, NEW_FROM_SITE_PENDING_THEN) ??
              (claimed.some((c) => sizes.includes(c.size as PanelSize) && nameKey(c.name) === nameKey(name)) ? "toplu listede aynı ad ve boyda bir kalem daha var; tek tek açın" : null)));
    if (reason || d.categoryId === null) {
      skipped.push({ ...base, reason: reason ?? "kategorisi yok" });
      continue;
    }
    for (const size of sizes) claimed.push({ name, size });
    ready.push({ ...base, name, categoryId: d.categoryId, rows: d.rows });
  }
  return { ready, skipped };
}

/**
 * Toplu açmanın bir isteğindeki en çok kalem: ekran listeyi bu büyüklükte parçalarla sırayla gönderir (her kalem kendi
 * işleminde; uzun tek istek sunucunun süre sınırına takılıp bildirimi kaybetmesin)
 */
export const BULK_NEW_FROM_SITE_CHUNK = 10;
