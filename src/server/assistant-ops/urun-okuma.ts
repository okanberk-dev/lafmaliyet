import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import type { PriceAck } from "@/lib/calc/price-impact";
import { fitsSaleItem, type SaleRow } from "@/lib/menu/sale-items";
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

/** Bu ad ve boyla açılacak ürün aynı adın var olan kalemine girer mi (menü eşitlemesinin kendi kuralı); girmezse ayrı kalem açılır */
export async function kalemineGirer(name: string, size: SaleRow["size"]): Promise<boolean> {
  const db = getDb();
  const p = s.products;
  const ayni = await db.selectDistinct({ id: p.saleItemId }).from(p).where(eq(p.name, name));
  const ids = ayni.flatMap((r) => (r.id === null ? [] : [r.id]));
  if (!ids.length) return false;
  const [kalemler, satirlar] = await Promise.all([
    db.select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId, archivedAt: s.saleItems.archivedAt }).from(s.saleItems).where(inArray(s.saleItems.id, ids)),
    db.select({ id: p.id, name: p.name, size: p.size, siteMenuId: p.siteMenuId, siteMenuSlot: p.siteMenuSlot, saleItemId: p.saleItemId }).from(p).where(inArray(p.saleItemId, ids)),
  ]);
  const yeni: SaleRow = { id: 0, name, size, siteMenuId: null };
  return kalemler.some((k) => fitsSaleItem(yeni, { id: k.id, siteMenuId: k.siteMenuId, archived: k.archivedAt !== null, rows: satirlar.filter((r) => r.saleItemId === k.id) }));
}

/** Ürünün kalemi bu şubenin menüsünde mi */
export async function subeMenusunde(saleItemId: number | null, branchId: string): Promise<boolean> {
  if (saleItemId === null) return false;
  const b = s.saleItemBranches;
  const [r] = await getDb().select({ onMenu: b.onMenu }).from(b).where(and(eq(b.saleItemId, saleItemId), eq(b.branchId, branchId))).limit(1);
  return r?.onMenu ?? false;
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
