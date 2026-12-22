import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import type { SalesLine } from "@/lib/calc/types";
import type { SatisUrunu } from "@/lib/perakende/satis-gruplari";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Mağazanın Satışlar'ında ayın satırlarının bağlı olduğu katalog ürünleri (ad, stok kodu, nitelikler; arşivdeki de): yalnız
 * şubenin kendi kataloğu, başka şubenin kimliği sonuçta yok (satır bağsız sayılır). Fiyat ve alış maliyeti okunmaz. Bağlı
 * satır yoksa okuma da yok
 */
export async function satisUrunleri(subeId: string, lines: readonly Pick<SalesLine, "perakendeBaglari">[], db: DB = getDb()): Promise<Map<number, SatisUrunu>> {
  const ids = [...new Set(lines.flatMap((l) => (l.perakendeBaglari ?? []).map((b) => b.id)))];
  if (!ids.length) return new Map();
  const t = s.perakendeUrunler;
  const rows = await db
    .select({ id: t.id, ad: t.ad, sku: t.sku, nitelikler: t.nitelikler })
    .from(t)
    .where(and(eq(t.branchId, subeId), inArray(t.id, ids)));
  return new Map(rows.map(({ id, ...u }) => [id, u]));
}
