import type { Settings } from "../types";
import { ceilTo, ratioOrZero, sum } from "./yardimcilar";

// ============================================================================
// Ürün ekonomisi (Ürünler listesi, reçete kartı, dışa aktarım)
// ============================================================================

export type ProductStatus = "İyi" | "Dikkat" | "Düşük kâr" | "Reçete yok";

export interface LineInput {
  qty: number;
  unitCost: number;
  vatRate: number;
  isPackaging: boolean;
}

export interface ProductEconomics {
  ingredientTotal: number;
  totalVatIncl: number;
  fireRate: number;
  fireOverridden: boolean;
  fireBase: number;
  fire: number;
  cost: number;
  price: number;
  net: number;
  commission: number;
  totalCost: number;
  unitProfit: number;
  margin: number;
  costRatio: number;
  suggestedPrice: number;
  status: ProductStatus;
}

export function statusFor(cost: number, costRatio: number, target: number): ProductStatus {
  if (cost === 0) return "Reçete yok";
  if (costRatio <= target) return "İyi";
  if (costRatio <= target + 0.1) return "Dikkat";
  return "Düşük kâr";
}

/**
 * Ürün ekonomisinin kuralı (Ürünler listesi, reçete kartı, dışa aktarım ve Claude aynı fonksiyondan). Komisyon bir fiyat
 * varsayımıdır: fiyat × Ayarlar'daki komisyon × kartlı oran; gerçekleşen POS komisyonundan (Gelir-gider'deki şube
 * oranları) bilerek bağımsız:
 * TOPLAM = Σ miktar × birim maliyet
 * FİRE = TOPLAM × (ürün fire oranı | genel oran)
 * ÜRÜN MALİYETİ = TOPLAM + FİRE
 * NET = Fiyat ÷ (1 + KDV); KOMİSYON = Fiyat × Komisyon × Kartlı oran
 * KÂR = NET − MALİYET − KOMİSYON
 */
export function priceProduct(
  input: { price: number; fireOverride: number | null },
  lines: LineInput[],
  st: Settings,
): ProductEconomics {
  const totals = lines.map((l) => l.qty * l.unitCost);
  const ingredientTotal = sum(totals);
  const totalVatIncl = sum(lines.map((l, i) => totals[i] * (1 + l.vatRate)));
  const fireOverridden = input.fireOverride !== null && input.fireOverride !== undefined;
  const fireRate = fireOverridden ? (input.fireOverride as number) : st.fire;
  const fireBase = st.fireExcludesPackaging
    ? sum(lines.map((l, i) => (l.isPackaging ? 0 : totals[i])))
    : ingredientTotal;
  const fire = fireBase * fireRate;
  const cost = ingredientTotal + fire;
  const price = input.price;
  const suggestedPrice = ceilTo((cost / st.hedefMaliyet) * (1 + st.kdv), 5);
  return {
    ingredientTotal,
    totalVatIncl,
    fireRate,
    fireOverridden,
    fireBase,
    fire,
    cost,
    price,
    ...priceEconomics(price, cost, st),
    suggestedPrice,
  };
}

/** Birim ekonominin fiyata bağlı kısmı (priceEconomics'in sonucu) */
export type PriceEconomics = Pick<ProductEconomics, "net" | "commission" | "totalCost" | "unitProfit" | "margin" | "costRatio" | "status">;

/**
 * Bir fiyatta ve maliyette birim ekonomi: priceProduct'ın fiyata bağlı kısmının TEK kaynağı (EX1 PR 6). Toplu fiyat
 * (src/lib/prices/bulk.ts › economicsAt), şube fiyatı (src/lib/prices/branch-view.ts › economicsAtPrice) ve asistanın fiyat
 * önizlemesi bunu çağırır; işlem sırası korunur (sonuç bit düzeyinde aynı):
 * NET = Fiyat ÷ (1 + KDV); KOMİSYON = Fiyat × Komisyon × Kartlı oran; KÂR = NET − MALİYET − KOMİSYON.
 * Reçeteli ürünün fiyatı 0 (fiyatı sonra girilecek): oran 0 ("İyi") değil, "Düşük kâr" (zararına satış)
 */
export function priceEconomics(price: number, cost: number, st: Pick<Settings, "kdv" | "komisyon" | "kartOrani" | "hedefMaliyet">): PriceEconomics {
  const net = price / (1 + st.kdv);
  const commission = price * st.komisyon * st.kartOrani;
  const unitProfit = net - cost - commission;
  const costRatio = ratioOrZero(cost, net);
  return {
    net,
    commission,
    totalCost: cost + commission,
    unitProfit,
    margin: ratioOrZero(unitProfit, net),
    costRatio,
    status: cost > 0 && !(net > 0) ? "Düşük kâr" : statusFor(cost, costRatio, st.hedefMaliyet),
  };
}

/** Hedef maliyet oranına ulaşmak için gereken KDV dahil fiyat (yuvarlanmamış) */
export function priceForMargin(cost: number, targetCostRatio: number, st: Settings): number {
  return ratioOrZero(cost, targetCostRatio) * (1 + st.kdv);
}
