import "server-only";

import { and, eq, isNotNull } from "drizzle-orm";
import { cache } from "react";

import { productAliases } from "@/lib/product-aliases";
import { getDb, schema as s } from "@/server/db";
import { readSiteSnapshotOnce } from "@/server/site-menu/sync";

/**
 * Ürünlerin öteki adları (src/lib/product-aliases.ts): bağlı site kaleminin adı (sitenin son okumasının kopyası, siteye
 * gidilmez) ve kasanın adları (`pos_mappings`, hizmet satırı değil). Ürün kimliği → adlar; öteki adı olmayan ürün haritada
 * yok. Okunamazsa boş harita: arama yalnız panel adıyla çalışır, ekran düşmez. İstek başına bir kez okunur (React cache):
 * panelin düzeni (⌘K) her işlemede, Fiyatlar › Şube fiyatı iki kez çağırır.
 */
export const loadProductAliases = cache(async function loadProductAliases(): Promise<Map<number, string[]>> {
  try {
    const db = getDb();
    const [products, maps, snapshot] = await Promise.all([
      db.select({ id: s.products.id, name: s.products.name, siteMenuId: s.products.siteMenuId }).from(s.products),
      db
        .select({ posName: s.posMappings.posName, productId: s.posMappings.productId })
        .from(s.posMappings)
        .where(and(isNotNull(s.posMappings.productId), eq(s.posMappings.isService, false))),
      readSiteSnapshotOnce(),
    ]);
    const siteName = new Map(snapshot.items.map((i) => [i.id, i.name]));
    const posOf = new Map<number, string[]>();
    for (const m of maps) if (m.productId !== null) posOf.set(m.productId, [...(posOf.get(m.productId) ?? []), m.posName]);
    const out = new Map<number, string[]>();
    for (const p of products) {
      const site = p.siteMenuId ? siteName.get(p.siteMenuId) : undefined;
      const aliases = productAliases(p.name, [site, ...(posOf.get(p.id) ?? []).sort((a, b) => a.localeCompare(b, "tr"))]);
      if (aliases.length) out.set(p.id, aliases);
    }
    return out;
  } catch (e) {
    console.error("[urun-adlari] öteki adlar okunamadı", e);
    return new Map();
  }
});
