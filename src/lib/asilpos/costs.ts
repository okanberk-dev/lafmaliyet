import type { Product } from "@/lib/calc/types";

/**
 * AsilPOS'a giden ürün maliyetleri (saf; docs/ASILPOS.md › Ürün maliyetleri; sözleşme AsilPOS deposunda
 * docs/03-ENTEGRASYON.md §4.1). Yalnız laffogato.net menüsüne bağlı ürünler (`site_menu_id`; AsilPOS ürünü sitenin
 * kalemi ve boyuyla tanır) ve yalnız bu altı alan: fiyat, kâr, marj, reçete ya da hammadde gitmez. `costMinor` reçetenin
 * birim maliyeti (malzeme + fire, KDV hariç; ürün kartındaki "Maliyet", src/lib/calc/engine.ts priceProduct), kuruş.
 * Reçetesi olmayan ürün 0 gider. AsilPOS bunu yalnız `rapor.maliyet` yetkisi olanlara gösterir.
 *
 * İsteğe bağlı yedinci alan `id` (30 Kasım 2026; docs/ASILPOS.md › Kasanın menü ucu): ürünün panelindeki satış kaleminin
 * kimliği (menü ucunun `items[].id`'si), metin. Kasa ürünü panelden aldığında maliyeti bu kimlikle de eşleştirir. Yalnız
 * eklemedir: eski kasa bilinmeyen alanı atar. Bağlı olmayan ürün bugün de listede yok: satırı `siteMenuId`siz olurdu ve
 * kurulu kasaların ayrıştırıcısı listeyi bütünüyle reddederdi (kasanın yeni sözleşmesiyle birlikte eklenecek).
 */

export interface PosCostItem {
  siteMenuId: string;
  slot: "M" | "L";
  name: string;
  size: Product["size"];
  /** Reçetenin birim maliyeti, kuruş, KDV hariç */
  costMinor: number;
  /** Ürün panelde etkin mi (Menüde aktif) */
  active: boolean;
  /** Panelin satış kalemi kimliği (menü ucunun `items[].id`'si); bilinmiyorsa alan yok */
  id?: string;
}

/**
 * Maliyet modelinin ürünleri (model.products) → AsilPOS'un listesi, sitenin kimliğine ve boyuna göre sıralı.
 * `saleItemIds`: sitenin kalem kimliği → panelin satış kalemi kimliği; verilirse ve kalem bulunursa satıra `id` eklenir
 */
export function posCostItems(products: readonly { product: Product; cost: number }[], saleItemIds?: ReadonlyMap<string, number>): PosCostItem[] {
  const items: PosCostItem[] = [];
  for (const { product: p, cost } of products) {
    if (!p.siteMenuId || !p.siteMenuSlot) continue;
    items.push({
      siteMenuId: p.siteMenuId,
      slot: p.siteMenuSlot,
      name: p.name,
      size: p.size,
      costMinor: Number.isFinite(cost) ? Math.max(0, Math.round(cost * 100)) : 0,
      active: p.active,
      ...(saleItemIds?.has(p.siteMenuId) ? { id: String(saleItemIds.get(p.siteMenuId)) } : {}),
    });
  }
  return items.sort((a, b) => (a.siteMenuId < b.siteMenuId ? -1 : a.siteMenuId > b.siteMenuId ? 1 : a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0));
}
