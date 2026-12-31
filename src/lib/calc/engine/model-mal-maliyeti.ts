// Modelin bölümü: mal maliyeti ve stok akışı (sayım aralığına dağıtım, sayımsız ayın tahmini).

import { monthLabel, pct, tl } from "../../format";
import { shiftMonth, sum } from "./yardimcilar";
import { malMaliyetiMetin } from "./mal-maliyeti-metin";
import type { CogsConsumption, StockFlow } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { UrunlerBolumu } from "./model-urunler";
import type { SatislarBolumu } from "./model-satislar";
import type { StokBolumu } from "./model-stok";
import type { HarcamalarBolumu } from "./model-harcamalar";

export type MalMaliyetiBolumu = ReturnType<typeof malMaliyetiBolumu>;

/**
 * Ayın devri, reçeteye göre tüketimi ve mal maliyeti. Önbellekleri (consumptionCache, flowCache, anyKnownClosing) yalnız bu
 * bölüm yazar ve okur; stockFlow bir sayım aralığının bütün aylarını birlikte yazar
 */
export function malMaliyetiBolumu(
  { stOf }: AyKurallari,
  { ds, monthInfo, currentMonth, pnlByMonth, salesMonths, firstDataMonth }: TemelBolumu,
  { costInMonth }: UrunlerBolumu,
  { monthSales, avgCostRatioFor, onlineMonth }: SatislarBolumu,
  { countsByMonth, stockSheet }: StokBolumu,
  { goodsPurchases, expenseAmounts }: HarcamalarBolumu,
) {
  function closingStock(month: string): { value: number; computed: number; overridden: boolean } {
    const computed = stockSheet(month).total;
    const ov = pnlByMonth.get(month)?.get("stock:closing");
    return ov !== undefined ? { value: ov, computed, overridden: true } : { value: computed, computed, overridden: false };
  }

  // --- Mal maliyeti: sayım aralığına dağıtım ve sayımsız ayın tahmini (docs/STOK-DEGERLEME.md › Mal maliyeti) -------
  /** Ayın alınan malı (Gelir-gider'in "ALINAN MAL"ı): mal faturaları + elle "diğer mal" + mal bölümündeki harcamalar */
  function goodsInTotal(month: string): number {
    const manualOther = pnlByMonth.get(month)?.get("manual:diger_mal") ?? 0;
    const expenses = sum(expenseAmounts(month).filter((x) => x.cat.section === "mal").map((x) => x.total));
    return goodsPurchases(month) + manualOther + expenses;
  }

  /**
   * Ayın kapanışı biliniyor mu: Gelir-gider'de elle yazılan devreden mal, o ayın sayımı ya da sonraki ayın elle yazılan
   * "Önceki aydan devir"i (bir sonraki ayın açılışı bu ayın kapanışıdır). Biliniyorsa değeri, yoksa null
   */
  function knownClosing(month: string): number | null {
    const ov = pnlByMonth.get(month)?.get("stock:closing");
    if (ov !== undefined) return ov;
    if (countsByMonth.has(month)) return stockSheet(month).total;
    const nextOpening = pnlByMonth.get(shiftMonth(month, 1))?.get("stock:opening");
    return nextOpening ?? null;
  }

  const consumptionCache = new Map<string, CogsConsumption>();
  /**
   * Ayın reçeteye göre mal tüketimi (KDV hariç), fire bir kez: ürün maliyetindeki ürün fire payı çıkarılır
   * (ingredientTotal ÷ maliyet oranıyla, eşleşen reçeteli satırlardan), genel fire oranı (Ayarlar, %5) bütün tüketime
   * eklenir. Malzeme + ambalaj Satışlar'daki gibi (ModPOS satış listesi + laffogato.net online). Satış listesi ve online
   * yoksa ciroya göre: KDV hariç ciro × son satış ayının maliyet oranı (maliyeti ayın fire'ıyla). Ödenmezlerin tahmini malzeme maliyeti Tutarlılık'taki
   * gibi: ödenmez ÷ (1 + KDV) × ortalama maliyet oranı (ayın listesi yoksa son satış ayınınki).
   */
  function cogsConsumption(month: string): CogsConsumption {
    const hit = consumptionCache.get(month);
    if (hit) return hit;
    const sales = monthSales(month);
    const online = onlineMonth(month);
    // Oranın ayı: ayın listesi, yoksa son satış ayı (öncesinde yoksa ilk satış ayı; onlineMonth'taki gibi)
    const ratioMonth = sales.lines.length ? month : (salesMonths.filter((m) => m <= month).at(-1) ?? salesMonths[0] ?? null);
    const ref = ratioMonth ? monthSales(ratioMonth) : null;
    // Ayın fire ve KDV oranı (docs/AYARLAR.md): oran sonradan değişse de geçmiş ayın tüketimi kendi değeriyle
    const sm = stOf(month);
    // Ürün fire payının dışındaki oran: eşleşen reçeteli satırların malzeme toplamı ÷ maliyeti. Maliyet BU ayın fire'ıyla
    // (costInMonth); malzemenin her parçası da öyle (satış, online eşlenen, online tahmini ve ciroya göre yol
    // avgCostRatioFor ile): oranın ayı (ratioMonth) başka bir ay olsa da tek tabanda kalır, ayın fire'ı bir kez uygulanır
    let ing = 0;
    let cost = 0;
    for (const l of ref?.lines ?? []) {
      if (!l.product || l.noRecipe || !l.matched || !(l.product.cost > 0)) continue;
      ing += l.line.qty * l.product.ingredientTotal;
      cost += l.line.qty * costInMonth(l.product, sm);
    }
    const fireFreeRatio = cost > 0 ? ing / cost : 1 / (1 + sm.fire);
    const ratio = ratioMonth ? avgCostRatioFor(ratioMonth, month) : 0;
    let basis: CogsConsumption["basis"] = "recipe";
    let material = sales.cost + (online?.material ?? 0);
    if (!sales.lines.length && !online) {
      const info = monthInfo.get(month);
      const revenue = info?.posRevenue ?? null;
      material = revenue && ref ? (revenue / (1 + sm.kdv)) * ratio : 0;
      basis = material > 0 ? "revenue" : "none";
    }
    const fireFree = material * fireFreeRatio;
    const recipe = fireFree * (1 + sm.fire);
    const offRevenue = monthInfo.get(month)?.offRevenue ?? 0;
    const offCost = ref ? (offRevenue / (1 + sm.kdv)) * ratio : 0;
    const out: CogsConsumption = { basis, material, fireFree, fireRate: sm.fire, recipe, offCost, total: recipe + offCost };
    consumptionCache.set(month, out);
    return out;
  }

  let anyKnownClosing: boolean | null = null;
  /** Bu aya kadar en az bir ayın kapanışı biliniyor (sayım ya da Gelir-gider'de elle yazılan devir) */
  function hasKnownClosing(): boolean {
    if (anyKnownClosing === null) {
      anyKnownClosing = [...countsByMonth.keys(), ...[...pnlByMonth].filter(([, m]) => m.has("stock:closing") || m.has("stock:opening")).map(([k]) => k)].some(
        (m) => m <= shiftMonth(currentMonth, 1),
      );
    }
    return anyKnownClosing;
  }

  const flowCache = new Map<string, StockFlow>();
  /**
   * Ayın stok akışı: açılış, kapanış (sayım ya da tahmini devir), mal maliyeti ve yöntemi.
   * - Kapanışı bilinen ay (knownClosing) ve önceki ayın kapanışı da biliniyorsa: sayım (açılış + alınan − kapanış).
   * - İki bilinen kapanış (ya da ilk veri ayı) arasındaki aylar: aralığın toplam maliyeti (açılış + aralıktaki alınan −
   *   aralığın sonundaki kapanış) aylara reçeteye göre tüketim (cogsConsumption) oranında dağıtılır; ara ayların devri
   *   açılış + alınan − dağıtılan maliyet. Tüketim yoksa alınan mal oranında, o da yoksa hepsi aralığın son ayına.
   * - Ardından kapanışı henüz bilinmeyen aylar (şu an süren ay): reçeteye göre tahmini; tahmini kapanış açılış + alınan −
   *   tahmini maliyet. Ay sonu sayımı girilince aralık dağıtımına döner.
   * Bu aydan sonraki aylarda, verisi olan ilk aydan önce ve hiç bilinen kapanış yokken eski kural (sayım ya da 0; ilk aktarımdan
 * aktarılan veri). Vergi bu hesabı kullanmaz
   * (countOpening / countClosing: yalnız sayım).
   */
  function stockFlow(month: string): StockFlow {
    const hit = flowCache.get(month);
    if (hit) return hit;
    const M = malMaliyetiMetin.tr;
    // Tek şube seçili: faturalar (alınan mal) ve stok devri işletme genelidir, şubeye bölünmez. Şubenin mal maliyeti
    // kendi satışından reçeteye göre (sahibin kararı, 4 Kasım 2026; docs/SUBE.md › Şube görünümünde maliyet)
    if (ds.branchView) {
      const c = cogsConsumption(month);
      const basis =
        c.basis === "revenue"
          ? M.dayanakOran(tl(c.material))
          : c.basis === "none"
            ? M.dayanakYok
            : M.dayanakRecete(tl(c.fireFree));
      const info = M.sube(ds.branchView.name, basis, Math.round(c.fireRate * 100), c.offCost ? M.odenmezMaliyeti(tl(c.offCost)) : "");
      const out: StockFlow = { opening: 0, closing: 0, cogs: c.total, method: "sube", estimatedClosing: false, info };
      flowCache.set(month, out);
      return out;
    }
    const first = firstDataMonth;
    // Hiç bilinen kapanış (sayım ya da elle yazılan devir) yoksa dağıtılacak aralık da tahminin dayanağı da yok: eski
    // kural (devreden 0; ilk aktarılan veri böyledir). İlk sayımla yeni hesap başlar
    if (!first || month < first || month > currentMonth || !hasKnownClosing()) {
      const opening = pnlByMonth.get(month)?.get("stock:opening") ?? closingStock(shiftMonth(month, -1)).value;
      const closing = closingStock(month).value;
      const out: StockFlow = { opening, closing, cogs: opening + goodsInTotal(month) - closing, method: null, estimatedClosing: false, info: null };
      flowCache.set(month, out);
      return out;
    }
    // Aralığın başı: bu aydan geriye, kapanışı bilinen ilk ayın ertesi (yoksa verisi olan ilk ay)
    let start = month;
    while (start > first && knownClosing(shiftMonth(start, -1)) === null) start = shiftMonth(start, -1);
    // Açılış: elle yazılan, önceki ayın bilinen kapanışı; verisi olan ilk ayda (kafenin açıldığı ay) 0
    const startOpening = pnlByMonth.get(start)?.get("stock:opening") ?? knownClosing(shiftMonth(start, -1)) ?? 0;
    // Aralığın sonu: bu aydan ileriye, kapanışı bilinen ilk ay (bu aya kadar); yoksa açık aralık
    let end: string | null = null;
    for (let m = month; m <= currentMonth; m = shiftMonth(m, 1)) {
      if (knownClosing(m) !== null) {
        end = m;
        break;
      }
    }
    const months: string[] = [];
    for (let m = start; m <= (end ?? currentMonth); m = shiftMonth(m, 1)) months.push(m);
    if (end !== null) {
      const closingEnd = knownClosing(end)!;
      const purchases = months.map(goodsInTotal);
      const total = startOpening + sum(purchases) - closingEnd;
      // Tek aylık aralık (önceki ayın kapanışı da biliniyor ya da kafenin ilk ayı): düz sayım
      const single = months.length === 1;
      let weights = months.map((m) => cogsConsumption(m).total);
      if (!(sum(weights) > 0.005)) weights = purchases.map((p) => Math.max(0, p));
      if (!(sum(weights) > 0.005)) weights = months.map((m) => (m === end ? 1 : 0));
      const wsum = sum(weights);
      const span = `${monthLabel(start)} – ${monthLabel(end)}`;
      let opening = startOpening;
      months.forEach((m, i) => {
        const last = m === end;
        const cogs = last ? opening + purchases[i] - closingEnd : (total * weights[i]) / wsum;
        const closing = last ? closingEnd : opening + purchases[i] - cogs;
        const info = single
          ? M.sayim(tl(opening), tl(purchases[i]), tl(closingEnd))
          : M.dagitim(span, tl(total), tl(startOpening), tl(sum(purchases)), monthLabel(end), tl(closingEnd), pct(weights[i] / wsum), last ? "" : M.devir);
        flowCache.set(m, { opening, closing, cogs, method: single ? "sayim" : "dagitim", estimatedClosing: !last, info });
        opening = closing;
      });
    } else {
      let opening = startOpening;
      for (const m of months) {
        const c = cogsConsumption(m);
        const purchases = goodsInTotal(m);
        const cogs = c.total;
        const closing = opening + purchases - cogs;
        const basis =
          c.basis === "revenue"
            ? M.dayanakOran(tl(c.material))
            : c.basis === "none"
              ? M.dayanakYok
              : M.dayanakRecete(tl(c.fireFree));
        const info = M.tahmin(basis, Math.round(c.fireRate * 100), c.offCost ? M.odenmezMaliyeti(tl(c.offCost)) : "");
        flowCache.set(m, { opening, closing, cogs, method: "tahmin", estimatedClosing: true, info });
        opening = closing;
      }
    }
    return flowCache.get(month)!;
  }

  return { closingStock, cogsConsumption, stockFlow };
}
