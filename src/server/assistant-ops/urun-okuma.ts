import "server-only";

import { eq } from "drizzle-orm";

import type { PriceAck } from "@/lib/calc/price-impact";
import { PRICE_ACK_KEY } from "@/server/data/price-alerts";
import { getDb, schema as s } from "@/server/db";
import { ignoredProducts } from "@/server/parasut/sync";

/*
 * Ürün, hammadde ve fiyat önerisi kartlarının yazdığını okuyan yardımcılar (T25; SALT OKUR): uygulama Geri al için "bizim
 * kaydımız"ın anını, doğrulama yazılanı buradan okur.
 */

/** Ürünün zam uyarısı kapalıysa o kaydı ("böyle kalsın" denen maliyet ve anı); açıksa null */
export async function zamKaydi(productId: number): Promise<PriceAck[string] | null> {
  const [row] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, PRICE_ACK_KEY)).limit(1);
  return ((row?.value ?? {}) as PriceAck)[String(productId)] ?? null;
}

/** Paraşüt ürünü "hammadde değil" işaretliyse işaretin anı; değilse null */
export async function degilIsareti(productKey: string): Promise<string | null> {
  return (await ignoredProducts()).find((p) => p.productKey === productKey)?.at ?? null;
}

/** Fiyat önerisinin kararı ve hammaddesinin şimdiki fiyatı */
export async function oneriKaydi(holdId: number) {
  const h = s.ingredientPriceHolds;
  const [r] = await getDb()
    .select({
      status: h.status,
      decidedAt: h.decidedAt,
      stoppedUpdates: h.stoppedUpdates,
      productKey: h.productKey,
      name: s.ingredients.name,
      unit: s.ingredients.unit,
      packagePrice: s.ingredients.packagePrice,
      packageSize: s.ingredients.packageSize,
      isEstimate: s.ingredients.isEstimate,
    })
    .from(h)
    .innerJoin(s.ingredients, eq(s.ingredients.id, h.ingredientId))
    .where(eq(h.id, holdId))
    .limit(1);
  return r ? { ...r, decidedAt: r.decidedAt?.toISOString() ?? null } : null;
}
