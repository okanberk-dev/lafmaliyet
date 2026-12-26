/**
 * Zayi & ikram'ın ay özetindeki kalem listesi (saf; src/app/panel/zayi/page.tsx › WasteMonth ve Claude ile panel
 * asistanının `zayi_ikram` aracı AYNI listeyi kullanır; tests/claude-isletme.test.ts): panelin sayılan kayıtları ve
 * AsilPOS'un ikram, ödenmez ve zayi satırları kalem kalem, malzeme maliyeti motorun `wasteCost`'uyla.
 */

import { ikramTillDays, panelWasteCounts } from "./asilpos/ikram";
import type { Model } from "./calc/engine";
import { productLabel, type WasteKind } from "./waste";

/** Ayın bir panel kaydı (wasteEntriesBetween'in satırından gerekenler) */
export interface ZayiKaydi {
  date: string;
  kind: WasteKind;
  name: string;
  unit: string;
  qty: number;
  factor: number;
  productId: number | null;
  ingredientId: number | null;
  branchId: string;
}

export interface ZayiKalemi {
  kind: WasteKind;
  asilpos: boolean;
  name: string;
  unit: string;
  qty: number;
  /** Malzeme maliyeti (KDV hariç, Türk lirası; yabancı para birimli şubede 0) */
  cost: number;
  count: number;
}

/**
 * Ayın kalemleri, maliyeti büyükten küçüğe (yabancı para birimli şubede kayıt sayısıyla). Gün sonu gelen (şube, gün)
 * anahtarlarında panele girilmiş ürün ikramı sayılmaz (çok şube: yalnız kendi kasasının günü geldiyse düşer).
 * `adsiz`: ürünü ve adı olmayan AsilPOS satırının adı
 */
export function zayiKalemleri(
  model: Pick<Model, "ds" | "countedWaste" | "productById" | "wasteCost">,
  entries: readonly ZayiKaydi[],
  month: string,
  o: { yabanci: boolean; adsiz: Record<WasteKind, string> },
): ZayiKalemi[] {
  const asilposDays = ikramTillDays(model.ds.asilposIkram);
  // Kalem başına: adet / miktar ve malzeme maliyeti (ürün: reçetenin malzeme toplamı, fire payı olmadan)
  const rows = new Map<string, ZayiKalemi>();
  const add = (key: string, base: Pick<ZayiKalemi, "kind" | "asilpos" | "name" | "unit">, qty: number, cost: number) => {
    const r = rows.get(key) ?? { ...base, qty: 0, cost: 0, count: 0 };
    r.qty += qty;
    r.cost += cost;
    r.count += 1;
    rows.set(key, r);
  };
  for (const e of entries) {
    if (!panelWasteCounts(e, asilposDays)) continue;
    add(`${e.kind}|${e.name}|${e.unit}`, { kind: e.kind, asilpos: false, name: e.name, unit: e.unit }, e.qty, o.yabanci ? 0 : model.wasteCost(e));
  }
  for (const w of model.countedWaste) {
    if (w.source !== "asilpos" || w.date.slice(0, 7) !== month) continue;
    const p = w.productId !== null ? model.productById.get(w.productId) : undefined;
    const name = p ? productLabel(p) : (w.name ?? o.adsiz[w.kind]);
    add(`asilpos|${w.kind}|${name}`, { kind: w.kind, asilpos: true, name, unit: "adet" }, w.qty, o.yabanci ? 0 : model.wasteCost(w));
  }
  return [...rows.values()].sort((a, b) => (o.yabanci ? b.count - a.count : b.cost - a.cost));
}
