// Hammadde kategorilerinin ve sayım gruplarının ilk listeleri: göç 0142'nin tohumu, SQL'in kendisinden okunur
// (docs/AYARLAR.md › Hammadde kategorileri ve sayım grupları).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { NamedItem } from "../../src/lib/named-list";

export const LIST_MIGRATION = "0142_hammadde_kategorileri";
const sql = readFileSync(join(__dirname, `../../drizzle/${LIST_MIGRATION}.sql`), "utf8");

/** Tablonun tohum satırları, sırasıyla */
const seedOf = (table: string): readonly NamedItem[] => {
  const insert = sql.slice(sql.indexOf(`INSERT INTO "${table}"`)).split("ON CONFLICT")[0];
  const rows = [...insert.matchAll(/^\t\('([^']+)', '([^']+)', (\d+)\)/gm)].map((m) => ({ key: m[1], name: m[2], active: true, order: Number(m[3]) }));
  if (!rows.length || rows.some((r, i) => r.order !== i + 1)) throw new Error(`${table} tohumu okunamadı`);
  return rows.map(({ key, name, active }) => ({ key, name, active }));
};

export const SEEDED_INGREDIENT_CATEGORIES = seedOf("ingredient_categories");
export const SEEDED_COUNT_GROUPS = seedOf("count_groups");
