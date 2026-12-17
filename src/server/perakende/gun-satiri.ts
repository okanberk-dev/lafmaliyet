import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { schema as s, type DB } from "@/server/db";

/**
 * Gün alımında mağaza satırının kataloğu (KP-20b; docs/PERAKENDE-KATALOG.md, docs/ASILPOS.md › Gün sonu): kasanın gönderdiği
 * perakende kimliklerinden şubenin KENDİ kataloğunda olanlar (arşivdeki ürün de: dün satılıp bugün arşive alınan ürünün
 * satırı yine bağlanır). Başka şubenin ürünü ve olmayan kimlik kümede yoktur: satır ürünsüz kalır (src/lib/asilpos/day.ts
 * perakendePosLine). Yalnız gün alımı (src/server/asilpos/ingest.ts storePosDay) ve yalnız iş türü perakende olan şubede,
 * kimlikli satır geldiğinde çağırır: kafe şubesinde bu dosyaya inilmez, perakende tablosu okunmaz
 * (tests/asilpos-perakende-kimligi-db.test.ts sorgu günlüğüyle). Yalnız kimlik okunur
 */

type Exec = Pick<DB, "select">;

export async function subeKatalogKimlikleri(db: Exec, branchId: string, ids: readonly number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const t = s.perakendeUrunler;
  const rows = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.branchId, branchId), inArray(t.id, [...ids])));
  return new Set(rows.map((r) => r.id));
}
