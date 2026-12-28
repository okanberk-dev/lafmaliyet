import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { stokDurumuOf, type GecisStokDurumu } from "@/lib/asilpos/gecis-stok";
import type { BranchRow } from "@/lib/branches";
import { getDb, schema as s, type DB } from "@/server/db";

import { denemeUyarisiOku } from "./deneme-uyarisi";
import { stokOzeti, stokSubesi } from "./stok-kasa";

/**
 * Geçiş günü penceresinin stok durumu (kural src/lib/asilpos/gecis-stok.ts). Yalnız okur, kapısı yok: konsolun sayfası
 * yönetim oturumunu ister. Kafede ve stoğu kapalı mağazada sorgusuz null. Deneme özeti gerçek özet gelene kadar durur ve
 * ondan yenidir; bu yüzden varsa o okunur.
 */
export async function gecisStokDurumu(sube: Pick<BranchRow, "id" | "country" | "kind" | "active" | "businessType" | "features">, db: DB = getDb()): Promise<GecisStokDurumu | null> {
  if (!stokSubesi(sube)) return null;
  const b = s.magazaStokBelgeleri;
  const [ozet, sayimlar, deneme] = await Promise.all([
    stokOzeti(sube.id, db),
    db
      .select({ id: b.id })
      .from(b)
      .where(and(eq(b.branchId, sube.id), eq(b.tur, "sayim"), eq(b.durum, "incelemede")))
      .orderBy(asc(b.id)),
    denemeUyarisiOku(sube, db),
  ]);
  return { ulke: sube.country ?? null, ozet: stokDurumuOf(ozet.deneme ?? ozet.gercek), sayimlar: sayimlar.map((x) => x.id), denemede: deneme };
}
