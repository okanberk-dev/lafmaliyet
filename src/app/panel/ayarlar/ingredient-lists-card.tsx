import { sql } from "drizzle-orm";

import type { Dil } from "@/lib/dil";
import { countGroupName } from "@/lib/ingredient-lists";
import { listName } from "@/lib/named-list";
import { getDb, schema as s } from "@/server/db";
import { ledgerGroups, loadCountGroups, loadIngredientCategories } from "@/server/ingredient-lists";

import { ingredientListItems, ingredientListNote } from "./ingredient-list-rows";
import { IngredientListEditor } from "./ingredient-lists-editor";

/**
 * Ayarlar › Hammadde kategorileri ve Sayım grupları (P6b; docs/AYARLAR.md): iki liste, her satırın kaç hammaddede olduğu ve o
 * hammaddelerin öbür listedeki yeri (aralarında kayıtlı bağ yok, ilişkiyi malzemeler kurar). İşletme geneli, şube seçimi
 * değiştirmez
 */
export async function IngredientListCards({ dil = "tr" }: { dil?: Dil } = {}) {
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
  const ledger = new Set(frozen);
  return (
    <>
      <IngredientListEditor
        kind="kategori"
        items={ingredientListItems("kategori", categories, used, (key) => countGroupName(groups, key, dil), ledger, dil)}
        note={ingredientListNote("kategori", categories, used, dil)}
      />
      <IngredientListEditor
        kind="sayim-grubu"
        items={ingredientListItems("sayim-grubu", groups, used, (key) => listName(categories, key), ledger, dil)}
        note={ingredientListNote("sayim-grubu", groups, used, dil)}
      />
    </>
  );
}
