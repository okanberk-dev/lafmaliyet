// Modelin bölümü: stok sayımı ve değerlemesi (ilk giren ilk çıkar ya da ay sonu fiyatı).

import { isCountable } from "../../ingredient-usage";
import { NO_COUNT_GROUP } from "../../ingredient-lists";
import {
  closingLayers,
  FIFO_LOOKBACK_MONTHS,
  invoiceLayer,
  layersValue,
  monthPool,
  lotPool,
  openingLayer,
  valuationFor,
  type PurchaseLot,
  type StockLayer,
} from "../fifo";
import type { Ingredient } from "../types";
import { shiftMonth, sum } from "./yardimcilar";
import { countFactor, countUnitForFactor } from "./sayim-birimi";
import type { StockLine, StockSheet } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { UrunlerBolumu } from "./model-urunler";

export type StokBolumu = ReturnType<typeof stokBolumu>;

/** Sayım, FIFO katmanları ve ayın sayım tablosu. Önbellekleri (fifoCache, stockCache) yalnız bu bölüm yazar ve okur */
export function stokBolumu(
  { stOf }: AyKurallari,
  { ds, ingById }: TemelBolumu,
  { unitCostAtMonthEnd, usedInActive }: UrunlerBolumu,
) {
  // --- Stok sayımı -------------------------------------------------------------
  // Sayım şube başınadır (docs/SUBE.md): "Tümü"de aynı ayın aynı malzemesi her şubeden bir satır gelir ve işletmenin
  // stoğu toplamıdır. Çarpanlar farklıysa (birimi sayımlar arasında değişmiş) ilk satırın birimine çevrilerek toplanır
  const countsByMonth = new Map<string, Map<number, { qty: number; factor: number | null }>>();
  // Ayın malzemesini sayan şubeler: iki ayın sayımı aynı şubelerden değilse karşılaştırılamaz (tutarlılık)
  const countBranchesByMonth = new Map<string, Map<number, Set<string>>>();
  for (const c of ds.stockCounts) {
    const bm = countBranchesByMonth.get(c.month) ?? new Map<number, Set<string>>();
    bm.set(c.ingredientId, (bm.get(c.ingredientId) ?? new Set<string>()).add(c.branchId ?? ""));
    countBranchesByMonth.set(c.month, bm);
    const m = countsByMonth.get(c.month) ?? new Map<number, { qty: number; factor: number | null }>();
    const prev = m.get(c.ingredientId);
    const factor = c.factor ?? null;
    if (!prev) m.set(c.ingredientId, { qty: c.qty, factor });
    else if (prev.factor === factor) m.set(c.ingredientId, { qty: prev.qty + c.qty, factor });
    else {
      const unit = countFactor(ingById.get(c.ingredientId)?.countUnit ?? null);
      const base = prev.qty * (prev.factor ?? unit) + c.qty * (factor ?? unit);
      const into = prev.factor ?? unit;
      m.set(c.ingredientId, { qty: into ? base / into : base, factor: into });
    }
    countsByMonth.set(c.month, m);
  }
  const extrasByMonth = new Map<string, typeof ds.stockExtras>();
  for (const e of ds.stockExtras) {
    const list = extrasByMonth.get(e.month) ?? [];
    list.push(e);
    extrasByMonth.set(e.month, list);
  }
  const bySortOrder = (a: Ingredient, b: Ingredient) => a.sortOrder - b.sortOrder || a.id - b.id;
  /**
   * Bugünkü sayım listesi: sayım birimi olan aktif malzemeler ve aktif bir ürünün reçetesinde geçen pasif malzemeler
   * (satışla tüketilmeye devam eder: listeden düşerse kalan stoğu 0 sayılır, mal maliyeti şişer; denetim E-04).
   * Kural tek yerde: src/lib/ingredient-usage.ts isCountable (sayım kaydı da onu kullanır)
   */
  const countable = ds.ingredients.filter((i) => isCountable(i, usedInActive.has(i.id))).sort(bySortOrder);
  const countableIds = new Set(countable.map((i) => i.id));

  /**
   * Kayıtlı sayımın malzemenin kendi birimindeki miktarı (ör. 2,5 KG → 2500 gr), sayıldığı andaki çarpanla.
   * Sayım yoksa null.
   */
  /**
   * İki ayın sayımı aynı şubelerden mi (tutarlılığın açılışı ile kapanışı karşılaştırılabilir mi): "Tümü"de bir ay yalnız
   * Tuzla, sonraki ay Tuzla + Marina saydıysa açılış Tuzla, kapanış iki şube olur ve fark tüketim değildir. İkisinden
   * biri sayılmamışsa false
   */
  function sameCountBranches(monthA: string, monthB: string, ingredientId: number): boolean {
    const a = countBranchesByMonth.get(monthA)?.get(ingredientId);
    const b = countBranchesByMonth.get(monthB)?.get(ingredientId);
    return Boolean(a && b && a.size === b.size && [...a].every((x) => b.has(x)));
  }

  function countInBaseUnit(month: string, ingredientId: number): number | null {
    const c = countsByMonth.get(month)?.get(ingredientId);
    if (!c) return null;
    const ing = ingById.get(ingredientId);
    return c.qty * (c.factor ?? countFactor(ing?.countUnit ?? null));
  }

  // --- Stok değerleme: ilk giren ilk çıkar (src/lib/calc/fifo.ts, docs/STOK-DEGERLEME.md) ---------------------
  const fifoStart = ds.settings.stokFifoBaslangic ?? null;
  const lotsByIng = new Map<number, Map<string, PurchaseLot[]>>();
  for (const l of ds.purchaseLots ?? []) {
    const byMonth = lotsByIng.get(l.ingredientId) ?? new Map<string, PurchaseLot[]>();
    const m = l.date.slice(0, 7);
    byMonth.set(m, [...(byMonth.get(m) ?? []), l]);
    lotsByIng.set(l.ingredientId, byMonth);
  }
  type FifoCalc = { pool: StockLayer[]; layers: StockLayer[]; uncovered: number; fallbackUnit: number };
  const fifoCache = new Map<string, FifoCalc | null>();
  /**
   * Malzemenin ay sonu katmanları, `from` başlangıç ayıyla (Ayarlar önizlemesi başka bir başlangıcı da sorar).
   * Havuz: bu ayın faturaları en yeniden eskiye + son 12 ayda en son sayıldığı aydan sonraki (boş bırakılmış) ayların
   * faturaları + o sayımın katmanları (tükenmiş parti yeniden sayılmaz); hiç sayılmadıysa son 12 ayın faturaları.
   * O sayım başlangıçtan önceki bir aydaysa (ay sonu fiyatıyla değerlendi) katmanları yerine sayılan miktarın tamamı tek
   * parça, o ayın ay sonu fiyatıyla taşınır: başlangıç ayının açılışı (önceki ayın kapanışı) aynı fiyatta olduğu için
   * hiç tüketilmemiş malın eski fatura fiyatıyla yeniden değerlenmesi mal maliyetine yazılmaz (denetim E-05). `from`
   * null: zincir hiç kesilmez (her ay FIFO). Havuz boşsa (faturası yok, su) ya da yalnız taşınan parçadan oluşuyorsa
   * (bu ayda ve aradaki aylarda fatura yok) null: ay sonu fiyatı. Karar yalnız pencerenin içindeki veriden: pencere
   * dışındaki bir fatura kapanmış ayın değerini değiştirmez.
   */
  function fifoLayersFrom(month: string, ingredientId: number, from: string | null): FifoCalc | null {
    const key = `${from ?? "-"}|${month}|${ingredientId}`;
    if (fifoCache.has(key)) return fifoCache.get(key)!;
    let out: FifoCalc | null = null;
    const byMonth = lotsByIng.get(ingredientId);
    if (byMonth && ingById.get(ingredientId)?.priceSource !== "water") {
      // Son 12 ay içinde en son sayıldığı ay: aradaki sayılmamış (boş bırakılmış) ayların faturaları + o ayın
      // katmanları. Hiç sayılmadıysa son 12 ayın faturaları.
      const raw: PurchaseLot[] = [];
      let counted: string | null = null;
      for (let i = 1; i <= FIFO_LOOKBACK_MONTHS; i++) {
        const m = shiftMonth(month, -i);
        if (countsByMonth.get(m)?.has(ingredientId)) {
          counted = m;
          break;
        }
        raw.push(...(byMonth.get(m) ?? []));
      }
      const opening = !!counted && !!from && counted < from;
      const countedLayers = !counted
        ? []
        : opening
          ? [openingLayer(countInBaseUnit(counted, ingredientId) ?? 0, unitCostAtMonthEnd(ingredientId, counted), counted)]
          : (fifoLayersFrom(counted, ingredientId, from)?.layers ?? []);
      const carried = [...lotPool(raw), ...countedLayers];
      const pool = monthPool(byMonth.get(month) ?? [], carried);
      // Taşınan açılış tek başına havuz kurmaz: bu ayda ve aradaki boş aylarda faturası yoksa malzeme faturasız
      // malzeme gibi ay sonu fiyatıyla değerlenir. Yoksa kapanmış bir ayın değeri, malzemenin pencere dışındaki (ör.
      // sonraki bir aydaki) ilk faturası ya da Paraşüt bağlantısı gelince değişirdi (inceleme B02-D2)
      const invoiceInWindow = raw.length > 0 || (byMonth.get(month)?.length ?? 0) > 0;
      if (pool.length && (!opening || invoiceInWindow)) {
        const fallbackUnit = unitCostAtMonthEnd(ingredientId, month);
        const { layers, uncovered } = closingLayers(countInBaseUnit(month, ingredientId) ?? 0, pool, fallbackUnit);
        out = { pool, layers, uncovered, fallbackUnit };
      }
    }
    fifoCache.set(key, out);
    return out;
  }
  /** Malzemenin ay sonu katmanları, Ayarlar'daki başlangıç ayıyla (stockSheet'in kullandığı) */
  const fifoLayers = (month: string, ingredientId: number) => fifoLayersFrom(month, ingredientId, fifoStart);

  const stockCache = new Map<string, StockSheet>();
  function stockSheet(month: string): StockSheet {
    let s = stockCache.get(month);
    if (s) return s;
    const useFifo = valuationFor(month, fifoStart) === "fifo";
    const counts = countsByMonth.get(month) ?? new Map<number, { qty: number; factor: number | null }>();
    // Bugünkü liste + o ay sayılmış ama sonradan pasif / "Sayılmaz" yapılmış malzemeler (geçmiş ay değeri korunur)
    const archivedIngs = [...counts.keys()]
      .filter((id) => !countableIds.has(id))
      .map((id) => ingById.get(id))
      .filter((i): i is Ingredient => !!i);
    // Sonradan listeye eklenen kalem (sayımda "Listeye ekle", sayim_yeni_kalemler) eklendiği aydan önceki aylarda, o ay
    // sayılmadıysa çıkmaz: sayımı bitmiş eski ay "kalem kaldı" demesin, yazdırılan listeye girmesin
    const listed = countable.filter((i) => !i.countFrom || i.countFrom <= month || counts.has(i.id));
    const lines = [...listed, ...archivedIngs].sort(bySortOrder);
    const groupMap = new Map<string, StockLine[]>();
    for (const ing of lines) {
      const c = counts.get(ing.id);
      const currentFactor = countFactor(ing.countUnit);
      const factor = c?.factor ?? currentFactor;
      const qty = c ? c.qty : null;
      const fallbackUnit = unitCostAtMonthEnd(ing.id, month);
      const f = useFifo ? fifoLayers(month, ing.id) : null;
      const lastPrice = fallbackUnit * factor;
      const amount = f ? layersValue(f.layers) : (qty ?? 0) * lastPrice;
      // FIFO'da birim fiyat tutar ÷ miktar; sayılmamış ya da 0 satırda ay sonu fiyatı (ekrandaki ve boş sayım
      // formundaki fiyatla aynı)
      const unitPrice = f && qty ? amount / qty : lastPrice;
      const archived = !countableIds.has(ing.id);
      const g = ing.countGroup ?? NO_COUNT_GROUP;
      const list = groupMap.get(g) ?? [];
      list.push({
        ingredient: ing,
        qty,
        factor,
        countUnit: countUnitForFactor(ing, factor),
        unitPrice,
        amount,
        amountVatIncl: amount * (1 + ing.vatRate),
        archived,
        passiveInUse: !archived && !ing.active,
        unitChanged: !!c && !archived && factor !== currentFactor,
        valuation: f ? "fifo" : "son-fiyat",
        layers: f?.layers ?? [],
        uncoveredQty: f?.uncovered ?? 0,
        pool: f?.pool ?? [],
        fallbackUnit,
      });
      groupMap.set(g, list);
    }
    const groups = [...groupMap.entries()].map(([name, lines]) => ({
      name,
      lines,
      total: sum(lines.map((l) => l.amount)),
      totalVatIncl: sum(lines.map((l) => l.amountVatIncl)),
    }));
    const extras = (extrasByMonth.get(month) ?? []).map((e) => ({
      id: e.id,
      name: e.name,
      unit: e.unit,
      qty: e.qty,
      unitPrice: e.unitPrice,
      amount: e.qty * e.unitPrice,
    }));
    const extrasTotal = sum(extras.map((e) => e.amount));
    const fifoCovered = sum(groups.flatMap((g) => g.lines.flatMap((l) => l.layers.filter(invoiceLayer).map((x) => x.qty * x.unitCost))));
    s = {
      month,
      valuation: useFifo ? "fifo" : "son-fiyat",
      fifoCovered,
      groups,
      extras,
      extrasTotal,
      total: sum(groups.map((g) => g.total)) + extrasTotal,
      // Listede olmayan kalemin malzeme kaydı (Alış KDV'si) yok: gıda grubunun olağan oranıyla (Ayarlar, %1)
      totalVatIncl: sum(groups.map((g) => g.totalVatIncl)) + extrasTotal * (1 + stOf(month).alisKdvGida),
      hasData: counts.size > 0 || extras.length > 0,
    };
    stockCache.set(month, s);
    return s;
  }

  /**
   * Ayarlar önizlemesi: ayın sayımı iki yöntemle (ay sonu fiyatı ve `from` başlangıç ayıyla FIFO; varsayılan kayıtlı
   * başlangıç). FIFO tutarı başlangıca bağlıdır: başlangıçtan önceki sayım ay sonu fiyatıyla taşınır (fifoLayersFrom).
   * Ek kalemler ikisinde aynı. `covered` FIFO tutarının faturalardan gelen kısmı.
   */
  function valuationPreview(month: string, from: string | null = fifoStart): { old: number; fifo: number; covered: number } {
    let old = 0;
    let fifo = 0;
    let covered = 0;
    for (const [id, c] of countsByMonth.get(month) ?? []) {
      const ing = ingById.get(id);
      if (!ing) continue;
      const last = c.qty * (unitCostAtMonthEnd(id, month) * (c.factor ?? countFactor(ing.countUnit)));
      old += last;
      const f = fifoLayersFrom(month, id, from);
      if (!f) {
        fifo += last;
        continue;
      }
      fifo += layersValue(f.layers);
      covered += layersValue(f.layers.filter(invoiceLayer));
    }
    const extras = sum((extrasByMonth.get(month) ?? []).map((e) => e.qty * e.unitPrice));
    return { old: old + extras, fifo: fifo + extras, covered };
  }

  return {
    countsByMonth,
    sameCountBranches,
    countInBaseUnit,
    fifoStart,
    fifoLayersFrom,
    fifoLayers,
    stockSheet,
    valuationPreview,
  };
}
