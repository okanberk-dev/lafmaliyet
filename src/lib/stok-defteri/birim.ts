/**
 * Defterin birim kuralları (tasarım §5.5). Her miktar malzemenin kendi biriminde saklanır ve hesaplanır; çeviriler var
 * olan çarpanlardır: sayım (`stock_counts.factor`, KG/LT 1000), fatura (`parasut_product_links.factor`), zayi
 * (`waste_entries.factor`), mal girişi (girildiği birimin çarpanı). Ekran sayım biriminde yazar.
 */
import { countFactor, countUnitForFactor } from "@/lib/calc/engine";
import type { Unit } from "@/lib/calc/types";
import { unitFamilyChanged } from "@/lib/ingredient-unit";

/** Girildiği birimdeki miktarı malzemenin kendi birimine çevirir (çarpan yoksa 1) */
export function toBaseQty(qty: number, factor: number | null | undefined): number {
  return qty * (factor && factor > 0 ? factor : 1);
}

/** Malzemenin kendi birimindeki miktarı girilen birime çevirir (çarpan yoksa 1) */
export function fromBaseQty(base: number, factor: number | null | undefined): number {
  return base / (factor && factor > 0 ? factor : 1);
}

/**
 * Ekranın sayım birimi: malzemenin bugünkü sayım birimi (yoksa kendi biriminin sayım karşılığı) ve çarpanı. Sayılmayan
 * malzemede (sayım birimi boş) gr → KG, ml → LT, adet → ADET, dilim → DİLİM
 */
export function displayUnit(ing: { unit: Unit; countUnit: string | null }): { unit: string; factor: number } {
  if (ing.countUnit) return { unit: ing.countUnit, factor: countFactor(ing.countUnit) };
  const factor = ing.unit === "gr" || ing.unit === "ml" ? 1000 : 1;
  return { unit: countUnitForFactor({ unit: ing.unit, countUnit: null }, factor), factor };
}

/**
 * Dönem açıldıktan sonra malzemenin birim ailesi değişti mi (gr / ml ↔ adet / dilim): o malzeme dönem için "yeniden
 * sayılmalı" işaretlenir, eski birimdeki katmanlar yeni birimin hareketleriyle karıştırılmaz
 */
export function needsRecount(openingUnit: Unit, currentUnit: Unit): boolean {
  return unitFamilyChanged(openingUnit, currentUnit);
}

/**
 * Sayım anındaki malzeme birimi: kaydedilen sayımın çarpanından (`stock_counts.factor`; KG / LT 1000 → gr / ml, ADET /
 * DİLİM 1 → adet / dilim). Bugünkü birim aynı ailedeyse bugünkü birim, değilse sayımın ailesinin birimi. Böylece sayımdan
 * sonra birimi gr'dan adet'e çevrilen malzeme `needsRecount` ile "yeniden sayılmalı" çıkar (§5.5); sayım satırının
 * malzemesi bugünkü kayıttır, birimi sayım anınınki değildir
 */
export function unitAtCount(current: Unit, factor: number | null | undefined, countUnit: string | null | undefined): Unit {
  if (!factor || factor <= 0) return current;
  const counted: Unit = factor > 1 ? (countUnit === "LT" ? "ml" : "gr") : countUnit === "DİLİM" ? "dilim" : "adet";
  return unitFamilyChanged(current, counted) ? counted : current;
}
