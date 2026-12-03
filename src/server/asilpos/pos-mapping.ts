import "server-only";

import { eq, inArray } from "drizzle-orm";

import { posMatchKey } from "@/lib/calc/pos-paste";
import { schema as s, type DB } from "@/server/db";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/**
 * POS adı hafızasını yazar (anahtar posMatchKey): aynı anahtara düşen eski kayıtlar tek kayıtta birleşir; ürün yoksa ve
 * hizmet değilse hafızadan silinir. Satışlar'ın eşleştirmesi ve Ürünler › "Kasada var, panelde yok" (Panele al, Bağla)
 * aynı yazımı kullanır
 */
export async function writePosMapping(tx: Tx, posName: string, productId: number | null, isService: boolean, storedNames: string[], legacy = false) {
  const key = posMatchKey(posName);
  const stale = storedNames.filter((n) => n !== key);
  if (stale.length) await tx.delete(s.posMappings).where(inArray(s.posMappings.posName, stale));
  // "Eski ürün" kaydı da yazılır: ürünü ve hizmeti yok, işareti var (pos_mappings.legacy); ürün ya da HİZMET seçilince işaret kalkar
  if (productId || isService || legacy) {
    const asLegacy = legacy && !productId && !isService;
    await tx
      .insert(s.posMappings)
      .values({ posName: key, productId, isService, legacy: asLegacy, updatedAt: new Date() })
      .onConflictDoUpdate({ target: s.posMappings.posName, set: { productId, isService, legacy: asLegacy, updatedAt: new Date() } });
  } else {
    await tx.delete(s.posMappings).where(eq(s.posMappings.posName, key));
  }
}
