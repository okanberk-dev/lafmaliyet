import type { CountUnit, Ingredient, Unit } from "../types";

// ============================================================================
// Sayım birimi
// ============================================================================

export function countFactor(countUnit: string | null): number {
  return countUnit === "KG" || countUnit === "LT" ? 1000 : 1;
}

/** Malzeme birimine uyan sayım birimleri (ilki önerilen). gr → KG, ml → LT, adet → ADET, dilim → DİLİM ya da ADET. */
export function countUnitsFor(unit: Unit): CountUnit[] {
  switch (unit) {
    case "gr":
      return ["KG"];
    case "ml":
      return ["LT"];
    case "adet":
      return ["ADET"];
    case "dilim":
      return ["DİLİM", "ADET"];
  }
}

/** Kaydedilmiş çarpandan sayım birimi adı (eski sayımı hangi birimle girildiyse onunla göstermek için) */
export function countUnitForFactor(ing: Pick<Ingredient, "unit" | "countUnit">, factor: number): string {
  if (ing.countUnit && countFactor(ing.countUnit) === factor) return ing.countUnit;
  if (factor === 1000) return ing.unit === "ml" ? "LT" : "KG";
  return ing.unit === "dilim" ? "DİLİM" : "ADET";
}
