// Modelin bölümü: laffogato.net online satışlarının ürünlere eşlenmesi, tüketimi ve geliri.

import {
  buildSiteLinkIndex,
  mapSiteLines,
  OPTION_KINDS,
  optionProductId,
  optionTotals,
  siteRevenue,
  type OptionKind,
} from "../../site-sales/calc";
import type { SiteSalesMonth } from "../../site-sales/schema";
import type { Product } from "../types";
import type { SiteLinesCalc, SiteMonthRevenue } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { ReceteAdetBolumu } from "./model-recete-adet";

export type SiteSatislariBolumu = ReturnType<typeof siteSatislariBolumu>;

/** Online satışın ayı, ürünlere eşlenen satırları, tüketimi ve KDV hariç geliri. Önbellekleri yalnız bu bölüm yazar ve okur */
export function siteSatislariBolumu({ stOf }: AyKurallari, { ds, productById }: TemelBolumu, { usageOfSold }: ReceteAdetBolumu) {
  // --- laffogato.net online satışları (docs/SITE-SATIS.md) -------------------------
  // Ay başına bir kayıt; kafe satırları menü bağlantısıyla (products.site_menu_id + yuva) ürünlere eşlenir. ModPOS
  // satışlarından (sales_lines) ayrı bir kaynaktır: satış raporuna yazılmaz, tüketimde ve kâr-zararda ayrı görünür.
  const siteByMonth = new Map((ds.siteSales ?? []).map((r) => [r.month, r]));
  const siteIndex = buildSiteLinkIndex(ds.products);
  function siteSalesOf(month: string): SiteSalesMonth | null {
    return siteByMonth.get(month) ?? null;
  }
  // Seçeneklerin panel ürünü (Extra Shot, Syrup, Alternatif Süt): menü bağlantısı ya da ad (site-sales/calc.ts)
  const optionProduct = new Map<OptionKind, Product | null>(
    OPTION_KINDS.map((k) => {
      const id = optionProductId(k, siteIndex, ds.products);
      return [k, id === null ? null : (productById.get(id) ?? null)];
    }),
  );
  /** Online kafe satırlarının ürünlere eşlenmesi (menü bağlantısı) ve seçenekleri */
  function siteLinesOf(month: SiteSalesMonth | undefined): SiteLinesCalc {
    const lines = month?.cafe.lines ?? [];
    const { mapped, unmapped } = mapSiteLines(lines, siteIndex);
    const totals = optionTotals(lines);
    const c: SiteLinesCalc = {
      mapped: [],
      unmapped,
      // Bağlı olmayan satırın seçeneği de satılmıştır: seçenekler bütün satırlardan
      options: OPTION_KINDS.filter((k) => totals[k] > 0).map((k) => ({ kind: k, qty: totals[k], product: optionProduct.get(k) ?? null })),
    };
    for (const m of mapped) {
      const product = productById.get(m.productId);
      if (product) c.mapped.push({ line: m.line, product });
      else c.unmapped.push(m.line);
    }
    return c;
  }
  const siteLinesCache = new Map<string, SiteLinesCalc>();
  function siteLines(month: string): SiteLinesCalc {
    let c = siteLinesCache.get(month);
    if (!c) {
      c = siteLinesOf(siteByMonth.get(month));
      siteLinesCache.set(month, c);
    }
    return c;
  }
  /** Online satışın ürün başına adedi: eşlenen kafe satırları ve ürünü olan seçenekler (Extra Shot gibi) */
  function soldOfSite(c: SiteLinesCalc): Map<number, number> {
    const sold = new Map<number, number>();
    for (const { line, product } of c.mapped) sold.set(product.id, (sold.get(product.id) ?? 0) + line.qty);
    for (const o of c.options) if (o.product) sold.set(o.product.id, (sold.get(o.product.id) ?? 0) + o.qty);
    return sold;
  }
  function onlineSold(month: string): Map<number, number> {
    return soldOfSite(siteLines(month));
  }
  /**
   * Online kafe siparişlerinin reçeteye göre harcadığı malzeme (fire hariç, malzemenin kendi biriminde): eşlenen
   * satırlar ve ürünü olan seçenekler (ekstra shot → Extra Shot ürününün reçetesi). ModPOS satışlarının tüketimine
   * (ingredientUsage) eklenmez; tutarlılıkta ayrı kaynak olarak gösterilir.
   */
  const onlineCache = new Map<string, Map<number, number>>();
  function onlineUsage(month: string): Map<number, number> {
    let u = onlineCache.get(month);
    if (!u) {
      u = usageOfSold(onlineSold(month));
      onlineCache.set(month, u);
    }
    return u;
  }
  /**
   * Ayın online geliri (KDV hariç; oranı saklı olmayanlar Ayarlar'daki oranla: kafe ve mağaza satış KDV'si, karaoke
   * hizmet KDV'si); çekilmemiş ayda null
   */
  function siteRevenueOf(month: string): SiteMonthRevenue | null {
    const r = siteByMonth.get(month);
    const sm = stOf(month);
    return r ? { ...siteRevenue(r, sm.kdv, sm.kdvHizmet), pulledAt: r.pulledAt, closed: r.closed } : null;
  }

  return { siteByMonth, siteSalesOf, siteLines, onlineSold, onlineUsage, siteRevenueOf };
}
