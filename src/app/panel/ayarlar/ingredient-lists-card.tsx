import { sql } from "drizzle-orm";

import { builtInReason, canDeactivateListItem, countGroupName, type IngredientListKind } from "@/lib/ingredient-lists";
import { isListed, listName, type NamedList } from "@/lib/named-list";
import { getDb, schema as s } from "@/server/db";
import { ledgerGroups, loadCountGroups, loadIngredientCategories } from "@/server/ingredient-lists";

import type { IngredientListItem } from "./ingredient-list-rows";
import { IngredientListEditor } from "./ingredient-lists-editor";

/**
 * Ayarlar › Hammadde kategorileri ve Sayım grupları (P6b; docs/AYARLAR.md): iki liste, her satırın kaç hammaddede olduğu ve o
 * hammaddelerin öbür listedeki yeri (aralarında kayıtlı bağ yok, ilişkiyi malzemeler kurar). İşletme geneli, şube seçimi
 * değiştirmez
 */
export async function IngredientListCards() {
  const db = getDb();
  const [categories, groups, used, frozen] = await Promise.all([
    loadIngredientCategories(db),
    loadCountGroups(db),
    db
      .select({ category: s.ingredients.category, group: s.ingredients.countGroup, n: sql<number>`count(*)`.mapWith(Number) })
      .from(s.ingredients)
      .groupBy(s.ingredients.category, s.ingredients.countGroup),
    ledgerGroups(db),
  ]);
  const inLedger = new Set(frozen);
  const itemsOf = (kind: IngredientListKind, list: NamedList, other: (key: string) => string): IngredientListItem[] =>
    list.map((c) => {
      const rows = used.filter((u) => (kind === "kategori" ? u.category : u.group) === c.key);
      const places = new Map<string, number>();
      for (const u of rows) {
        const key = kind === "kategori" ? u.group : u.category;
        if (key) places.set(key, (places.get(key) ?? 0) + u.n);
      }
      return {
        ...c,
        ingredients: rows.reduce((n, u) => n + u.n, 0),
        places: [...places].sort((a, b) => b[1] - a[1] || other(a[0]).localeCompare(other(b[0]), "tr")).map(([key]) => other(key)),
        inLedger: kind === "sayim-grubu" && inLedger.has(c.key),
        reason: builtInReason(kind, c.key),
        alwaysActive: !canDeactivateListItem(kind, c.key),
      };
    });
  const unlisted = (list: NamedList, keys: (string | null)[]) => [...new Set(keys.filter((k): k is string => Boolean(k) && !isListed(list, k!)))].sort((a, b) => a.localeCompare(b, "tr"));
  return (
    <>
      <IngredientListEditor
        kind="kategori"
        items={itemsOf("kategori", categories, (key) => countGroupName(groups, key))}
        unlisted={unlisted(categories, used.map((u) => u.category))}
      />
      <IngredientListEditor
        kind="sayim-grubu"
        items={itemsOf("sayim-grubu", groups, (key) => listName(categories, key))}
        unlisted={unlisted(groups, used.map((u) => u.group))}
      />
    </>
  );
}
