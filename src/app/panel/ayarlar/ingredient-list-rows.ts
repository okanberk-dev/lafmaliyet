import { builtInReason, canDeactivateListItem, type IngredientListKind } from "@/lib/ingredient-lists";
import type { NamedItem } from "@/lib/named-list";

import { listFormOps, type ListRow } from "./list-rows";

/** Ayarlar › Hammadde kategorileri ve Sayım grupları düzenleyicilerinin satırları (saf; docs/AYARLAR.md) */

export interface IngredientListItem extends NamedItem {
  /** Bu değerdeki hammadde sayısı (pasifler dahil) */
  ingredients: number;
  /** Bu hammaddelerin öbür listedeki yerleri, en çok malzemeli önce (kategoride sayım grupları, grupta kategoriler) */
  places: readonly string[];
  /** Stok defterinin geçmiş dönemlerinde duruyor (yalnız sayım grubu) */
  inLedger: boolean;
  /** Kodun özel davrandığı satırın nedeni (silinmez); yoksa null */
  reason: string | null;
  /** Kod buraya kendisi yazar: pasife alınmaz */
  alwaysActive: boolean;
}

export type IngredientListRow = ListRow<IngredientListItem>;

export const ingredientListRowOf = (c: IngredientListItem): IngredientListRow => ({ id: c.key, saved: c, name: c.name, active: c.active });

export const ingredientListForm = (kind: IngredientListKind) =>
  listFormOps<IngredientListItem, IngredientListRow, NamedItem>(ingredientListRowOf, (c) => ({
    ingredients: 0,
    places: [],
    inLedger: false,
    reason: builtInReason(kind, c.key),
    alwaysActive: !canDeactivateListItem(kind, c.key),
    ...c,
  }));

/** Silinemezse nedeni; sunucu aynı denetimi yeniden yapar */
export function ingredientListDeleteBlock(kind: IngredientListKind, c: IngredientListItem): string | null {
  if (c.reason) return `${c.reason}; silinemez${c.alwaysActive ? "" : ", kullanmıyorsanız pasif yapın"}`;
  const what = kind === "kategori" ? "kategori" : "grup";
  if (c.ingredients) return `Kullanılan ${what} silinemez; pasif yapın`;
  if (c.inLedger) return `Geçmiş stok dönemlerinde duran ${what} silinemez; pasif yapın`;
  return null;
}

/** "12 hammadde · sayımda KAHVE & ÇAY" / "8 hammadde · Kahve, Süt ve 2 kategori daha"; adı değiştirildiyse ilk adı da */
export function ingredientListUsage(kind: IngredientListKind, c: IngredientListItem): string {
  const shown = c.places.slice(0, 2).join(", ");
  const more = c.places.length - 2;
  const places = shown ? `${kind === "kategori" ? "sayımda " : ""}${shown}${more > 0 ? ` ve ${more} ${kind === "kategori" ? "grup" : "kategori"} daha` : ""}` : null;
  const parts = [
    c.ingredients ? `${c.ingredients} hammadde` : null,
    places,
    !c.ingredients && c.inLedger ? "geçmiş stok dönemlerinde var" : null,
    c.name !== c.key ? `ilk adı ${c.key}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "kullanılmıyor";
}
