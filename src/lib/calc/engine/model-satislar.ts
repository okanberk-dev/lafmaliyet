// Modelin bölümü: ayın satış analizi (Satışlar), satış listesinin dönemi ve online satışın reçeteye göre hesabı.

import { dagit, kurus, sumKurus } from "../../money";
import { listDiscountOf } from "../../cash-month";
import { salesFroms } from "../../pos/tills";
import { ratioOrZero, sum } from "./yardimcilar";
import type { ListPeriod, MonthSales, OnlineMonthCalc, SalesLineCalc, SalesPosCommission } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { PosKomisyonuBolumu } from "./model-pos-komisyonu";
import type { ReceteAdetBolumu } from "./model-recete-adet";
import type { SiteSatislariBolumu } from "./model-site-satislari";
import type { UrunlerBolumu } from "./model-urunler";

export type SatislarBolumu = ReturnType<typeof satislarBolumu>;

/** Ayın satışları, komisyonu ve ortalama maliyet oranı. Önbellekleri yalnız bu bölüm yazar ve okur */
export function satislarBolumu(
  { stOf, tekKurus }: AyKurallari,
  { ds, productById, monthInfo, linesByMonth, salesMonths }: TemelBolumu,
  { cardShareOf, posRateOf, posCommission, kartsizAyPos }: PosKomisyonuBolumu,
  { soldByProduct }: ReceteAdetBolumu,
  { siteByMonth, siteLines, onlineSold, siteRevenueOf }: SiteSatislariBolumu,
  { computeProduct, costInMonth }: UrunlerBolumu,
) {
  // --- Satış listesinin dönemi (src/lib/sales-coverage.ts) --------------------------
  const coverageByMonth = new Map((ds.salesCoverage ?? []).map((c) => [c.month, c]));
  const commonByMonth = new Map((ds.commonLists ?? []).map((c) => [c.month, c]));
  /**
   * Süren ayda yapıştırılan satış listesi kasa raporlarından kısa bir dönemi kapsıyorsa o dönem: liste ↔ POS cirosu
   * karşılaştırması, günlük ortalama, "ayda …" adetleri ve reçeteye göre kârın sabit gideri listenin günleriyle yapılır.
   * Liste kasayla aynı dönemi kapsıyorsa (ay bitince yüklenen liste) ya da ayın açık günü ve cirosu kasadan gelmiyorsa
   * (elle yazıldı: listeye göre yazılmıştır) null.
   */
  function listPeriod(month: string): ListPeriod | null {
    const c = coverageByMonth.get(month);
    const info = monthInfo.get(month);
    const till = info?.kasa?.till;
    if (!c?.till || !till || info?.sources?.openDays !== "kasa" || info.sources.posRevenue !== "kasa") return null;
    if (c.through >= till.to || c.till.openDays <= 0) return null;
    const days = Math.round((Date.parse(`${c.through}T00:00:00Z`) - Date.parse(`${c.till.from}T00:00:00Z`)) / 86_400_000) + 1;
    return {
      from: c.till.from,
      through: c.through,
      openDays: c.till.openDays,
      posRevenue: c.till.posRevenue,
      // İndirim kasadan geliyorsa listenin günlerine kadarki; elle yazıldıysa ayın yazılan tutarı. İkisinde de yalnız
      // ModPOS listesi günlerininki: AsilPOS'un satırları indirimden sonradır (listDiscounts)
      discounts:
        info.sources.discounts === "kasa"
          ? Math.max(0, Math.round(((c.till.discounts ?? 0) - (c.till.asilposDiscounts ?? 0)) * 100) / 100)
          : listDiscounts(month),
      days: Math.max(1, days),
      ...(commonByMonth.get(month)?.through === c.through ? { short: commonByMonth.get(month)!.branch } : {}),
    };
  }

  /**
   * Ayın satış listesinden düşülecek indirim (hesap sözleşmesi §11; −90 ₺ hatası, 23 Kasım 2026): ModPOS listesi
   * indirimden öncedir, AsilPOS'un satırları indirimden sonra; AsilPOS günlerinin indirimi satırlardan bir daha düşülmez.
   * Geçiş günü yoksa ayın indirimi (Month.discounts)
   */
  function listDiscounts(month: string): number {
    return listDiscountOf(monthInfo.get(month), salesFroms(ds.asilposSales));
  }

  /**
   * Satışlar'ın banka POS komisyonu (SalesPosCommission; posCommission'ın kuralı): süren ayda liste kasa raporlarından
   * kısaysa (listPeriod) listenin günlerinin kartıyla, şube şube oranla, `period` o dönem (Gelir-gider'in tutarından farklı
   * olabilir; metin posCommissionNote); değilse Gelir-gider'in tutarı. Kasa kartı olmayan ayda null (kartsız ay formülü)
   */
  function salesPosCommission(month: string): SalesPosCommission | null {
    const pc = posCommission(month);
    if (!pc) return null;
    const lp = listPeriod(month);
    const t = lp ? coverageByMonth.get(month)?.till : null;
    if (!lp || !t || typeof t.card !== "number") return { amount: pc.amount, month: pc, period: null };
    const amount = t.cardByBranch
      ? kurus(Object.entries(t.cardByBranch).reduce((a, [b, card]) => a + kurus(card * posRateOf(b, month)), 0))
      : kurus(t.card * posRateOf(ds.branchView?.id ?? null, month));
    return { amount, month: pc, period: { from: lp.from, through: lp.through } };
  }

  /**
   * Sürüm 2, kasa kartı olmayan ayda Satışlar'ın komisyonu Gelir-gider'in komisyonunun (kartsız ay formülü, banka kartı payı,
   * yemek kartı hariç) satırlara ciro payıyla paylaştırılmışı mı? Evet: ayın cirosu yazılı, satış listesi kasadan kısa değil
   * (listPeriod) ve satır var; Satışlar'ın ve Genel bakış'ın komisyon açıklaması buna bakar. Hayır: satır formülü (ciro ×
   * komisyon × kartlı oran, yemek kartı dahil)
   */
  function salesCommissionIsPnl(month: string): boolean {
    return tekKurus(month) && posCommission(month) === null && monthInfo.get(month)?.posRevenue != null && !listPeriod(month) && (linesByMonth.get(month)?.length ?? 0) > 0;
  }

  // --- Aylık satış analizi (Satışlar) ----------------------------------------
  const salesCache = new Map<string, MonthSales>();
  function monthSales(month: string): MonthSales {
    let ms = salesCache.get(month);
    if (ms) return ms;
    const raw = linesByMonth.get(month) ?? [];
    const cardShare = cardShareOf(month).rate;
    // Ayın ayarları (KDV, komisyon): oran sonradan değişse de geçmiş ay kendi değeriyle (docs/AYARLAR.md)
    const sm = stOf(month);
    // Banka POS komisyonu Gelir-gider'in kuralıyla (salesPosCommission: ay bitince aynı tutar, süren ayda liste kısaysa
    // listenin günleriyle), satırlara ciro payıyla; kasa kartı olmayan ayda kartsız ay formülü (satır cirosu × komisyon × kartlı
    // oran)
    const pos = salesPosCommission(month)?.amount ?? null;
    const listRevenue = raw.reduce((a, l) => a + l.revenue, 0);
    // Sürüm 2, kasa kartı olmayan ay: Gelir-gider'in komisyonu (kartsız ay formülü, kuruş) satırlara ciro payıyla
    // paylaştırılır (`dagit`): Satışlar komisyonu = Gelir-gider komisyonu, satırların toplamı tam o tutar. Ayın cirosu
    // girilmemişse Gelir-gider'in tutarı yoktur (0, ay kâra girmez): satır formülünün toplamı kuruşa yuvarlanıp paylaştırılır
    // Süren ayda satış listesi kasadan kısaysa (listPeriod) ayın bugüne kadarki komisyonu listenin günlerine ait değildir:
    // kartlı dalın salesPosCommission'ı gibi Gelir-gider'in tutarından ayrılır ve satır formülü (sürüm 1 yolu) kalır
    let kartsizPaylar: number[] | null = null;
    if (pos === null && tekKurus(month) && raw.length && !listPeriod(month)) {
      const target = monthInfo.get(month)?.posRevenue != null ? kartsizAyPos(month) : kurus(raw.reduce((a, l) => a + l.revenue * sm.komisyon * cardShare, 0));
      const weights = raw.map((l) => Math.max(0, l.revenue));
      kartsizPaylar = weights.some((w) => w > 0) ? dagit(target, weights) : raw.map(() => 0);
    }
    const base = raw.map((line, i) => {
      const product = line.productId ? productById.get(line.productId) : undefined;
      const pc = product ? computeProduct(product) : undefined;
      // Hizmet satışı (karaoke odası) kendi KDV oranıyla; ürünler satış KDV'siyle
      const net = line.revenue / (1 + (line.isService ? sm.kdvHizmet : sm.kdv));
      const commission = kartsizPaylar
        ? kartsizPaylar[i]
        : pos === null
          ? line.revenue * sm.komisyon * cardShare
          : listRevenue > 0
            ? (pos * line.revenue) / listRevenue
            : 0;
      return { line, pc, net, commission };
    });
    // Ortalama maliyet oranı yalnız reçeteli ürünlerden: reçetesi boş ürünün maliyeti 0 sayılırsa oranı düşürür, o
    // düşük oran da eşleşmeyen ve online satırlara uygulanırdı (denetim E-47)
    const costed = base.filter((b) => b.pc && !b.line.isService && b.pc.cost > 0);
    const matchedNet = sum(costed.map((b) => b.net));
    const matchedCost = sum(costed.map((b) => b.line.qty * costInMonth(b.pc!, sm)));
    const avgCostRatio = ratioOrZero(matchedCost, matchedNet);
    const lines: SalesLineCalc[] = base.map(({ line, pc, net, commission }) => {
      const isMatched = !!pc && !line.isService;
      const legacy = !isMatched && !line.isService && line.legacy === true;
      // Mağaza ürünü (PN07): bütün günleri perakende kimlikli satır panelin ürününe bağlanamaz, eşleşmeyen sayılmaz. Maliyeti
      // eşleşmeyen satır gibi ortalama oranla kalır (ay toplamı ve kâr değişmez; alış fiyatıyla brüt marj yabanci-brut-marj.ts)
      const perakende = !isMatched && !line.isService && !legacy && line.perakendeKimlikli !== undefined && !line.perakendeKimlikli.karisik;
      const noRecipe = isMatched && !(pc!.cost > 0);
      const unit = isMatched && !noRecipe ? costInMonth(pc!, sm) : null;
      const cost = line.isService ? 0 : unit !== null ? line.qty * unit : net * avgCostRatio;
      const grossProfit = net - cost - commission;
      return {
        line,
        product: pc,
        matched: isMatched,
        noRecipe,
        legacy,
        ...(perakende ? { perakende: true as const } : {}),
        unitCost: unit,
        net,
        cost,
        commission,
        grossProfit,
        margin: ratioOrZero(grossProfit, net),
      };
    });
    const revenue = sum(lines.map((l) => l.line.revenue));
    const net = sum(lines.map((l) => l.net));
    const grossProfit = sum(lines.map((l) => l.grossProfit));
    ms = {
      month,
      info: monthInfo.get(month),
      lines,
      qty: sum(lines.map((l) => l.line.qty)),
      revenue,
      net,
      cost: sum(lines.map((l) => l.cost)),
      commission: kartsizPaylar ? sumKurus(lines.map((l) => l.commission)) : sum(lines.map((l) => l.commission)),
      grossProfit,
      margin: ratioOrZero(grossProfit, net),
      matchedNet,
      matchedCost,
      avgCostRatio,
      costIncomplete: !(matchedNet > 0) && lines.some((l) => !l.line.isService && l.unitCost === null && l.net > 0),
      unmatched: lines.filter((l) => !l.matched && !l.line.isService && !l.legacy && !l.perakende),
      legacy: lines.filter((l) => l.legacy),
      perakende: lines.filter((l) => l.perakende === true),
      noRecipe: lines.filter((l) => l.noRecipe),
      services: lines.filter((l) => l.line.isService),
      serviceRevenue: sum(lines.filter((l) => l.line.isService).map((l) => l.line.revenue)),
      soldByProduct: soldByProduct(month),
    };
    salesCache.set(month, ms);
    return ms;
  }

  /**
   * Oran ayının (ratioMonth: ayın satış listesi yoksa son satış ayı) ortalama maliyet oranı, `month` ayının ayarıyla:
   * eşleşen reçeteli satırlar adet × costInMonth(ürün, ayın fire'ı) ÷ KDV hariç cirosu (ayın KDV'siyle). Listesiz ayın
   * tahmini malzemesi (online'ın tahmini kısmı, ciroya göre yol, ödenmezler) tabanını ayın KDV'siyle kurar; oran da aynı
   * tabanda kalır, böylece tüketim ayın fire ve KDV'sini taşır, oran ayınınkini değil (oran ayının "yalnız bu ay"
   * değişikliği de listesiz ayı değiştirmez). Fire'ı ürüne özel kalem kendi fire'ında kalır. ratioMonth = month iken satış
   * ayının kendi oranı (birebir)
   */
  function avgCostRatioFor(ratioMonth: string, month: string): number {
    const ref = monthSales(ratioMonth);
    if (ratioMonth === month) return ref.avgCostRatio;
    const sm = stOf(month);
    const costed = ref.lines.filter((l) => l.unitCost !== null);
    const cost = sum(costed.map((l) => l.line.qty * costInMonth(l.product!, sm)));
    const net = sum(costed.map((l) => l.line.revenue / (1 + sm.kdv)));
    return ratioOrZero(cost, net);
  }

  // --- Online satış, reçeteye göre (OnlineMonthCalc) ------------------------------
  const onlineMonthCache = new Map<string, OnlineMonthCalc | null>();
  /** Ayın online satışının reçeteye göre hesabı; ay çekilmediyse null */
  function onlineMonth(month: string): OnlineMonthCalc | null {
    if (onlineMonthCache.has(month)) return onlineMonthCache.get(month)!;
    const r = siteByMonth.get(month);
    let out: OnlineMonthCalc | null = null;
    if (r) {
      const revenue = siteRevenueOf(month)!;
      const sm = stOf(month);
      const soldBy = onlineSold(month);
      const lines = siteLines(month);
      let mappedCost = 0;
      let mappedQty = 0;
      // Reçetesi boş ürün sıfır maliyet sayılmaz: satırı eşlenmemiş gibi ortalama oranla maliyetlenir (denetim E-47)
      const noRecipeBase = new Map<number, number>();
      for (const [productId, qty] of soldBy) {
        const product = productById.get(productId);
        if (!product) continue;
        const pc = computeProduct(product);
        if (pc.cost > 0) mappedCost += qty * costInMonth(pc, sm);
        else noRecipeBase.set(productId, 0);
        mappedQty += qty;
      }
      // Dayanak: satırın liste tutarı (eşlenmeyen satırınki gibi), seçenekte ürünün menü fiyatı (satırın tutarı yok)
      for (const { line, product } of lines.mapped) {
        if (noRecipeBase.has(product.id)) noRecipeBase.set(product.id, noRecipeBase.get(product.id)! + line.listMinor / 100 / (1 + sm.kdv));
      }
      for (const o of lines.options) {
        if (o.product && noRecipeBase.has(o.product.id)) noRecipeBase.set(o.product.id, noRecipeBase.get(o.product.id)! + o.qty * (o.product.price / (1 + sm.kdv)));
      }
      const noRecipe = [...noRecipeBase].map(([productId, base]) => ({ productId, qty: soldBy.get(productId) ?? 0, base }));
      // Eşlenmeyen kafe satırları liste fiyatıyla, mağaza kolileri kargo ücreti (taşıma hizmeti, hizmet KDV'si) düşülerek
      const unmappedNet = sum(lines.unmapped.map((l) => l.listMinor)) / 100 / (1 + sm.kdv);
      const shopGoods = Math.max(0, revenue.shop - r.shop.deliveryMinor / 100 / (1 + sm.kdvHizmet));
      // Ayın satış listesi yoksa (süren ay, liste ay sonunda) son satış ayının oranı, maliyeti bu ayın fire'ıyla
      const ratioMonth = linesByMonth.has(month) ? month : (salesMonths.filter((m) => m <= month).at(-1) ?? salesMonths[0]);
      const avgCostRatio = ratioMonth ? avgCostRatioFor(ratioMonth, month) : 0;
      const estimatedBase = unmappedNet + shopGoods + sum(noRecipe.map((x) => x.base));
      const estimatedCost = estimatedBase * avgCostRatio;
      const material = mappedCost + estimatedCost;
      out = {
        month,
        revenue,
        mappedCost,
        estimatedBase,
        estimatedCost,
        avgCostRatio,
        material,
        grossProfit: revenue.total - material,
        mappedQty,
        soldByProduct: soldBy,
        noRecipe,
      };
    }
    onlineMonthCache.set(month, out);
    return out;
  }

  return { listPeriod, listDiscounts, salesPosCommission, salesCommissionIsPnl, monthSales, avgCostRatioFor, onlineMonth };
}
