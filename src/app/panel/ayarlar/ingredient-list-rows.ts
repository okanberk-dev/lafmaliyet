import { builtInReason, canDeactivateListItem, findListed, ingredientListNameIssue, type IngredientListKind } from "@/lib/ingredient-lists";
import { isListed, type NamedItem, type NamedList } from "@/lib/named-list";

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

/** Hammaddelerin iki listedeki yeri ve sayısı (kategori × sayım grubu) */
export interface IngredientPlaceCount {
  category: string;
  group: string | null;
  n: number;
}
const valueOf = (kind: IngredientListKind, u: IngredientPlaceCount): string | null => (kind === "kategori" ? u.category : u.group);

/**
 * Kartın satırları: kaç hammaddede, öbür listedeki yerleri (en çok malzemeli önce; `otherName` öbür listenin adını verir), stok
 * defterinin geçmiş dönemlerinde duruyor mu (`ledger`)
 */
export function ingredientListItems(kind: IngredientListKind, list: NamedList, used: readonly IngredientPlaceCount[], otherName: (key: string) => string, ledger: ReadonlySet<string>): IngredientListItem[] {
  const other = kind === "kategori" ? "sayim-grubu" : "kategori";
  return list.map((c) => {
    const rows = used.filter((u) => valueOf(kind, u) === c.key);
    const places = new Map<string, number>();
    for (const u of rows) {
      const key = valueOf(other, u);
      if (key) places.set(key, (places.get(key) ?? 0) + u.n);
    }
    return {
      ...c,
      ingredients: rows.reduce((n, u) => n + u.n, 0),
      places: [...places].sort((a, b) => b[1] - a[1] || otherName(a[0]).localeCompare(otherName(b[0]), "tr")).map(([key]) => otherName(key)),
      inLedger: kind === "sayim-grubu" && ledger.has(c.key),
      reason: builtInReason(kind, c.key),
      alwaysActive: !canDeactivateListItem(kind, c.key),
    };
  });
}

/**
 * Hammaddelerde duran ama listede satırı olmayan eski değerlerin notu; yoksa null. Aynı adla eklenen satır değeri üstlenir.
 * Listedeki bir adın başka yazımı ve ad kuralına uymayan değer eklenemez: malzemesi düzeltilir
 */
export function ingredientListNote(kind: IngredientListKind, list: NamedList, used: readonly IngredientPlaceCount[]): string | null {
  const keys = new Set(used.map((u) => valueOf(kind, u)));
  const unlisted = [...keys].filter((k): k is string => Boolean(k) && !isListed(list, k!)).sort((a, b) => a.localeCompare(b, "tr"));
  const blocked = (k: string) => findListed(list, k) !== undefined || ingredientListNameIssue(kind, k) !== null;
  const [addable, rest] = [unlisted.filter((k) => !blocked(k)), unlisted.filter(blocked)];
  const noun = kind === "kategori" ? "kategori" : "grup";
  const where = kind === "kategori" ? "Hammaddeler'de bu adla, sonda görünür" : "Sayımda bu adla, malzemelerinin sırasında görünür";
  return (
    [
      addable.length ? `Listede olmayıp hammaddelerde duran eski ${noun}: ${addable.join(", ")}. ${where}; aynı adla eklerseniz listeye girer.` : null,
      rest.length ? `Bu yazımla listeye eklenemeyen eski ${noun}: ${rest.join(", ")}. Malzemenin kartından listedeki adı seçin.` : null,
    ]
      .filter(Boolean)
      .join(" ") || null
  );
}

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
