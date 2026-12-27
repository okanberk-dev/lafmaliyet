import type { Product } from "@/lib/calc/types";

/**
 * AsilPOS'a giden ürün maliyetleri (saf; docs/ASILPOS.md › Ürün maliyetleri; sözleşme AsilPOS deposunda
 * docs/03-ENTEGRASYON.md §4.1). Yalnız laffogato.net menüsüne bağlı ürünler (`site_menu_id`; AsilPOS ürünü sitenin
 * kalemi ve boyuyla tanır) ve yalnız bu altı alan: fiyat, kâr, marj, reçete ya da hammadde gitmez. `costMinor` reçetenin
 * birim maliyeti (malzeme + fire, KDV hariç; ürün kartındaki "Maliyet", src/lib/calc/engine.ts priceProduct), kuruş.
 * Reçetesi olmayan ürün 0 gider. AsilPOS bunu yalnız `rapor.maliyet` yetkisi olanlara gösterir.
 *
 * İsteğe bağlı yedinci alan `id` (30 Kasım 2026; docs/ASILPOS.md › Kasanın menü ucu): ürünün panelindeki satış kaleminin
 * kimliği (menü ucunun `items[].id`'si), metin. Yalnız eklemedir: kasa bağlı satırı bugün de sitenin kimliğiyle eşleştirir,
 * bu alanı okumaz.
 *
 * Siteye bağlı olmayan ürünler (27 Aralık 2026, `posCostItemsBagsiz`): satırları `siteMenuId`siz, yalnız `id` ile gider ve
 * bağlı satırların ardındadır. Kurulu kasaların ayrıştırıcısı böyle tek satırda listeyi bütünüyle reddettiği için yalnız
 * bunu okuyabildiğini söyleyen kasaya gönderilir (`v=2`; src/lib/asilpos/request.ts kasaCevapSeviyesi).
 */

/** Kasanın bir listede okuduğu en çok satır; fazlası sığmazsa bağsız ürünler sondan kesilir, bağlı satırlar kesilmez */
export const POS_COST_MAX_ROWS = 10_000;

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

/** Siteye bağlı olmayan ürünün satırı: `siteMenuId` anahtarı hiç yoktur (null ya da boş da değil) */
export interface PosCostItemBagsiz {
  /** Panelin satış kalemi kimliği (menü ucunun `items[].id`'si) */
  id: string;
  /** Satırın kendi boyu: L → L, M ve Tek → M */
  slot: "M" | "L";
  name: string;
  size: Product["size"];
  costMinor: number;
  active: boolean;
}

export type PosCostRow = PosCostItem | PosCostItemBagsiz;

/**
 * Satırın iki türde de aynı olan alanları. Hesaplanamayan ya da eksi maliyet 0'dır (bilinmiyor). Yuvarlama kurulu kasaların
 * bugüne dek aldığı listedekidir: `toKurus` (src/lib/money.ts) yarım kuruş sınırında ayrılır ve eski yanıtı değiştirirdi
 */
const satirGovdesi = (p: Product, cost: number, slot: "M" | "L") => ({
  slot,
  name: p.name,
  size: p.size,
  costMinor: Number.isFinite(cost) ? Math.max(0, Math.round(cost * 100)) : 0,
  active: p.active,
});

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
      ...satirGovdesi(p, cost, p.siteMenuSlot),
      ...(saleItemIds?.has(p.siteMenuId) ? { id: String(saleItemIds.get(p.siteMenuId)) } : {}),
    });
  }
  return items.sort((a, b) => (a.siteMenuId < b.siteMenuId ? -1 : a.siteMenuId > b.siteMenuId ? 1 : a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0));
}

/**
 * Siteye bağlı olmayan ürünlerin satırları (saf). `saleItemOf`: ürün → satış kalemi, yalnız kalemi de siteye bağlı olmayan
 * ürünler (src/server/asilpos/products.ts); haritada olmayan ürün listeye girmez. Pasif ürün dahildir (`active: false`): kasa
 * geçmiş satışın maliyetini de gösterir. Sıra kalemin kimliği (sayı olarak), sonra yuva; bir kalemin bir yuvasına en çok bir
 * satır (iki ürün düşerse kimliği küçük olan). `room`: listede kalan yer, fazlası sondan kesilir.
 *
 * Yuva satırın KENDİ boyudur: menü ucu tek satırı L olan kalemin fiyatını M yuvasına koyar (src/lib/menu/sale-items.ts
 * slotRows), gün sonu eşlemesi ise M satışını L ürününe yazmaz (src/lib/asilpos/day.ts buildSaleItemIndex). Maliyet gün
 * sonunu izler; tek fiyatlı kalemde yuvayı kasa çözer.
 */
export function posCostItemsBagsiz(products: readonly { product: Product; cost: number }[], saleItemOf: ReadonlyMap<number, number>, room: number): PosCostItemBagsiz[] {
  const yuvalar = new Map<string, { kalem: number; urun: number; satir: PosCostItemBagsiz }>();
  for (const { product: p, cost } of products) {
    const kalem = p.siteMenuId ? undefined : saleItemOf.get(p.id);
    if (kalem === undefined) continue;
    const slot = p.size === "L" ? "L" : "M";
    const onceki = yuvalar.get(`${kalem}:${slot}`);
    if (onceki && onceki.urun < p.id) continue;
    yuvalar.set(`${kalem}:${slot}`, { kalem, urun: p.id, satir: { id: String(kalem), ...satirGovdesi(p, cost, slot) } });
  }
  return [...yuvalar.values()]
    .sort((a, b) => a.kalem - b.kalem || (a.satir.slot < b.satir.slot ? -1 : 1))
    .slice(0, Math.max(0, room))
    .map((y) => y.satir);
}

/**
 * Listenin tamamı: bağlı satırlar, ardından (kasa ve şube uygunsa, `bagsizKalemler` null değilse) bağsız ürünler. Kasa
 * `POS_COST_MAX_ROWS`'tan uzun listeyi bütünüyle reddeder: bağsızlara yalnız bağlılardan kalan yer verilir, bağlı satır kesilmez
 */
export function posCostRows(products: readonly { product: Product; cost: number }[], saleItemIds: ReadonlyMap<string, number>, bagsizKalemler: ReadonlyMap<number, number> | null): PosCostRow[] {
  const bagli = posCostItems(products, saleItemIds);
  return bagsizKalemler ? [...bagli, ...posCostItemsBagsiz(products, bagsizKalemler, POS_COST_MAX_ROWS - bagli.length)] : bagli;
}
