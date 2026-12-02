import "server-only";

import { eq } from "drizzle-orm";

import { urunBaglantisiHedefi, urunBaglantisiOku, urunBaglantisiVarMi, type UrunBaglantisiHedefi } from "@/lib/urun-baglantisi";

import { getDb, schema as s } from "./db";

/**
 * Ürünler sayfasının sorgusundan (`?kalem=`, `?site=`, `?sube=`) derin bağlantının hedefi (src/lib/urun-baglantisi.ts).
 * Bağlantıda ürün yoksa veritabanına dokunmaz. Yalnız okur; çağıran sayfa yönetici girişini ister (`requireAdmin`)
 */
export async function urunBaglantisiCoz(sp: Record<string, string | string[] | undefined>): Promise<UrunBaglantisiHedefi> {
  const b = urunBaglantisiOku(sp);
  if (!urunBaglantisiVarMi(b)) return { tur: "yok" };
  const where = b.kalem !== null ? eq(s.products.saleItemId, Number(b.kalem)) : eq(s.products.siteMenuId, b.site ?? "");
  const rows = await getDb()
    .select({ id: s.products.id, saleItemId: s.products.saleItemId, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot, size: s.products.size })
    .from(s.products)
    .where(where);
  return urunBaglantisiHedefi(b, rows);
}
