// Modelin bölümü: hammaddenin birim maliyeti (bugün ve ay sonunda), ürün kartları, zayi ve ikramın maliyeti.

import { PACKAGING_CATEGORY } from "../../constants";
import type { Ingredient, Product, Settings, WasteEntry } from "../types";
import { productKey, shiftMonth } from "./yardimcilar";
import { priceProduct } from "./urun-ekonomisi";
import type { ProductCalc, RecipeLineCalc } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { ReceteAdetBolumu } from "./model-recete-adet";

export type UrunlerBolumu = ReturnType<typeof urunlerBolumu>;

/** Birim maliyet, ürün hesabı ve reçetede kullanım. Ürün önbelleğini (productCache) yalnız computeProduct yazar ve okur */
export function urunlerBolumu(
  { st }: AyKurallari,
  { ds, ingById, catById, productById, itemsByProduct }: TemelBolumu,
  { evalQty, wasteByMonth, notCountedOf }: ReceteAdetBolumu,
) {
  // --- Hammadde birim maliyeti --------------------------------------------------
  function unitCostOf(ing: Ingredient | undefined): number {
    if (!ing) return 0;
    // Su ve buz maliyetsiz (su fiyatı hesabı 29 Kasım 2026'da kaldırıldı; docs/planlar/modpos-kaldirma.md › Su fiyatı hesabı)
    if (ing.priceSource === "water") return 0;
    return ing.packageSize ? ing.packagePrice / ing.packageSize : 0;
  }
  const unitCost = new Map(ds.ingredients.map((i) => [i.id, unitCostOf(i)]));

  // --- Ay sonunda geçerli birim fiyat (sayımın değeri) ---------------------------
  // Kapanmış ayın devreden malı o ayın sonundaki fiyatla değerlenir: sonraki bir zam (Paraşüt faturası, elle) geçmiş
  // ayın kârını değiştirmez. Fiyat geçmişindeki ay sonundan önceki son kayıt geçerlidir; ondan sonra değişiklik yoksa
  // bugünkü fiyat (aynısı). İlk kayıttan önceki ay (ilk aktarım ya da fiyatsız eklenen kalem, kayıt sonradan) bilinen
  // ilk fiyatla. Sayımdan fiyatıyla eklenen kalemin geçmişi eklendiği anki fiyatla başlar (count-item.ts
  // countItemPriceRow); kalem Tahmini iken yöneticinin düzeltmesi o satırın yerine geçer (correctsCountItemStart), yani
  // eklendiği ay da düzeltilen fiyatla değerlenir. Su ve buz maliyetsiz (geçmişi yok).
  const priceHistory = new Map<number, { at: number; unit: number }[]>();
  for (const r of ds.ingredientPrices ?? []) {
    const at = Date.parse(r.changedAt);
    if (!Number.isFinite(at)) continue;
    const list = priceHistory.get(r.ingredientId) ?? [];
    list.push({ at, unit: r.packageSize ? r.packagePrice / r.packageSize : 0 });
    priceHistory.set(r.ingredientId, list);
  }
  for (const list of priceHistory.values()) list.sort((a, b) => a.at - b.at);
  /** Ayın bittiği an: sonraki ayın 1'i 00:00, Türkiye saati */
  const monthEndAt = (month: string) => Date.parse(`${shiftMonth(month, 1)}-01T00:00:00+03:00`);
  function unitCostAtMonthEnd(ingredientId: number, month: string): number {
    const now = unitCost.get(ingredientId) ?? 0;
    const hist = priceHistory.get(ingredientId);
    if (!hist?.length || ingById.get(ingredientId)?.priceSource === "water") return now;
    const end = monthEndAt(month);
    let i = -1;
    while (i + 1 < hist.length && hist[i + 1].at < end) i++;
    if (i === hist.length - 1) return now;
    return hist[Math.max(i, 0)].unit;
  }

  // --- Ürünler -----------------------------------------------------------------
  const productCache = new Map<number, ProductCalc>();
  function computeProduct(p: Product): ProductCalc {
    let pc = productCache.get(p.id);
    if (pc) return pc;
    const lines: RecipeLineCalc[] = (itemsByProduct.get(p.id) ?? []).map((item) => {
      const ingredient = ingById.get(item.ingredientId);
      const { qty, error } = evalQty(item);
      const uc = unitCost.get(item.ingredientId) ?? 0;
      const vatRate = ingredient?.vatRate ?? 0;
      return {
        item,
        ingredient,
        qty,
        qtyError: error,
        unitCost: uc,
        vatRate,
        total: qty * uc,
        totalVatIncl: qty * uc * (1 + vatRate),
        isPackaging: ingredient?.category === PACKAGING_CATEGORY,
      };
    });
    const econ = priceProduct(p, lines, st);
    pc = { ...econ, product: p, category: catById.get(p.categoryId), key: productKey(p), lines };
    productCache.set(p.id, pc);
    return pc;
  }

  /**
   * Ürünün birim maliyeti ayın fire oranıyla (docs/AYARLAR.md): fire "şu aydan itibaren" değişince geçmiş ayın satış
   * maliyeti ve brüt kârı kendi oranıyla kalır. Ürüne özel fire (fireOverride) ay ayarından bağımsızdır
   */
  const costInMonth = (pc: ProductCalc, sm: Settings): number => (pc.fireOverridden ? pc.cost : pc.ingredientTotal + pc.fireBase * sm.fire);

  const sortedCategories = [...ds.categories].sort((a, b) => a.sortOrder - b.sortOrder);
  const catOrder = new Map(sortedCategories.map((c, i) => [c.id, i]));
  const products: ProductCalc[] = [...ds.products]
    .sort(
      (a, b) =>
        (catOrder.get(a.categoryId) ?? 99) - (catOrder.get(b.categoryId) ?? 99) ||
        a.sortOrder - b.sortOrder ||
        a.id - b.id,
    )
    .map(computeProduct);
  const activeProducts = products.filter((p) => p.product.active);

  /** Her hammaddenin kaç ürün kartında kullanıldığı (pasif ürünler dahil: silme engeli) */
  const usedIn = new Map<number, number[]>();
  /**
   * Yalnız aktif ürünlerin reçeteleri: satışla tüketilen malzeme. "Hiçbir reçetede yok" uyarısı ve çipi bunu kullanır
   * (yalnız emekli ürünlerin kullandığı malzeme "reçetede yok" sayılır); pasif malzeme burada geçiyorsa sayım listesinde
   * kalır (denetim E-04, E-58)
   */
  const usedInActive = new Map<number, number[]>();
  for (const it of ds.recipeItems) {
    const list = usedIn.get(it.ingredientId) ?? [];
    if (!list.includes(it.productId)) list.push(it.productId);
    usedIn.set(it.ingredientId, list);
    if (!productById.get(it.productId)?.active) continue;
    const act = usedInActive.get(it.ingredientId) ?? [];
    if (!act.includes(it.productId)) act.push(it.productId);
    usedInActive.set(it.ingredientId, act);
  }

  /**
   * Ayın zayi ve ikram özeti: malzeme maliyeti (KDV hariç; ürün reçetesinin malzeme toplamı, fire payı olmadan;
   * hammadde birim maliyetiyle) ve ikramın menü fiyatıyla değeri (KDV dahil; ModPOS'un ödenmez tutarıyla
   * karşılaştırılır). Malzeme maliyeti zaten sayım farkının içindedir: gelir-gidere ayrıca gider yazılmaz. Bir kaydın
   * malzeme maliyeti wasteCost (ay özeti, zayi sayfasının kalemleri ve Onaylar'daki geç kayıt kartı aynı fonksiyonu
   * kullanır; bugünkü fiyatlarla).
   */
  function wasteCost(w: Pick<WasteEntry, "productId" | "ingredientId" | "qty" | "factor">): number {
    const product = w.productId !== null ? productById.get(w.productId) : undefined;
    if (product) return computeProduct(product).ingredientTotal * w.qty;
    return w.ingredientId !== null ? (unitCost.get(w.ingredientId) ?? 0) * w.qty * w.factor : 0;
  }

  /**
   * `ikram.asilpos` / `zayi.asilpos`: AsilPOS'tan gelen ikram ve zayi satırı sayısı (count'un içinde; ikramın menü değeri
   * AsilPOS'unki); `notCounted`: AsilPOS'un gün sonu gelen günde panele girilmiş, sayılmayan ürün ikramı kaydı. Geçiş günü
   * yoksa hepsi 0
   */
  function wasteSummary(month: string) {
    const out = { zayi: { count: 0, cost: 0, asilpos: 0 }, ikram: { count: 0, cost: 0, menuValue: 0, asilpos: 0 }, notCounted: notCountedOf(month) };
    for (const w of wasteByMonth.get(month) ?? []) {
      const product = w.productId !== null ? productById.get(w.productId) : undefined;
      const cost = wasteCost(w);
      out[w.kind].count += 1;
      out[w.kind].cost += cost;
      if (w.source === "asilpos") out[w.kind].asilpos += 1;
      // İkramın menü değeri: AsilPOS'unki kendi hesabıyla, panelinki menü fiyatıyla (zayinin menü değeri yok)
      if (w.kind === "ikram" && w.source === "asilpos") out.ikram.menuValue += w.menuValue ?? 0;
      else if (w.kind === "ikram" && product) out.ikram.menuValue += product.price * w.qty;
    }
    return out;
  }

  return {
    unitCost,
    unitCostAtMonthEnd,
    computeProduct,
    costInMonth,
    sortedCategories,
    products,
    activeProducts,
    usedIn,
    usedInActive,
    wasteCost,
    wasteSummary,
  };
}
