import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { dilli } from "@/lib/dil/hata";
import { kararHata } from "@/lib/karar-hata-metin";
import type { PriceSource } from "@/lib/prices/history";
import { priceChangedText } from "@/lib/prices/seen";
import { toMinor } from "@/lib/site-menu/slot";
import { UserError } from "@/server/actions/util";
import { withPassiveRelist } from "@/server/data/ingredient-usage";
import { getDb, schema as s } from "@/server/db";
import { applyPushed, pushSaleChange, type PushOutcome } from "@/server/site-menu/push";
import { lockMenu } from "@/server/site-menu/sync";

import { recordPriceChange } from "./record";

type ProductRow = typeof s.products.$inferSelect;

/**
 * Fiyat okunduktan (ya da ekranda görüldükten) sonra başka yerde değişti; hiçbir şey yazılmadı. Eylem sayfayı yeniler
 * (refresh): liste ve kart güncel fiyatı görür.
 */
export class PriceChangedError extends UserError {
  constructor(
    message: string,
    /** Veritabanındaki güncel fiyat */
    readonly current: number,
  ) {
    super(message);
  }
}

/**
 * Tek ürünün satış fiyatını yazar: listedeki fiyat hücresi ve zam önerisi (updateProductPrice), toplu değişiklik ve geri
 * alması siteye bağlı ürünler için (src/server/prices/batch.ts). Önce site (pushSaleChange, sitenin yazma ucu, en çok
 * 8 sn), site kabul edince tek işlemde sitenin döndürdüğü değerler (applyPushed: önce menü kilidi, aynı kalemin öteki
 * boyu, site saati), fiyat geçmişi ve kasanın (ModPOS) durumu. Bağlı değilse yalnız panelde.
 * `expectFrom`: önizlemedeki (ya da hücrenin son gördüğü) fiyat; bu arada değiştiyse (başka bir yönetici, sitenin
 * çekmesi) hiçbir şey yazılmaz. Panelde yazımı da koşulludur: fiyat okumadan sonra değiştiyse ya da ürün bu arada
 * siteye bağlandıysa yazılmaz (denetim E-11). Sitenin hatası UserError'dır (nedeni `cause`'ta; devre kesici bunu okur).
 */
export async function writeSalePrice(
  user: { name: string },
  before: ProductRow,
  price: number,
  opts: { source: PriceSource; batchId?: string | null; note?: string | null; consequence: string; expectFrom?: number },
): Promise<{ price: number; site: boolean; posPending: boolean }> {
  if (opts.expectFrom !== undefined && toMinor(opts.expectFrom) !== toMinor(before.price)) throw new PriceChangedError(priceChangedText(before.price), before.price);
  const desired = { price, active: before.active, showOnMenu: before.showOnMenu };
  const push = await pushSaleChange(user, before, desired, opts.consequence);
  const { source, batchId, note } = opts;
  if (push.kind === "pushed") {
    const yazilan = await writePushedSale(before, desired, push, { source, changedBy: user.name, batchId, note });
    return { price: yazilan?.price ?? price, site: push.price, posPending: yazilan?.posPending ?? false };
  }
  const now = new Date();
  return getDb().transaction(async (tx) => {
    // Önce menü kilidi (bağlı üründe applyPushed alır): fiyat yazımı satırın satış kalemini ve şubelerin menü işaretini
    // de kilitler; toplu değişiklikle ters sırada kilitlenmesin (src/server/menu/sale-items.ts › Kilit sırası)
    await lockMenu(tx);
    // Okumadan sonra fiyat değiştiyse (eşitleme, toplu değişiklik, başka sekme) ya da ürün siteye bağlandıysa yazılmaz
    const [hit] = await tx
      .update(s.products)
      .set({ price, updatedAt: now })
      .where(
        and(
          eq(s.products.id, before.id),
          sql`abs(${s.products.price} - ${before.price}) < 0.005`,
          before.siteMenuId ? eq(s.products.siteMenuId, before.siteMenuId) : isNull(s.products.siteMenuId),
        ),
      )
      .returning({ id: s.products.id });
    if (!hit) {
      const [cur] = await tx.select({ price: s.products.price }).from(s.products).where(eq(s.products.id, before.id));
      if (!cur) throw new UserError(dilli(kararHata, (m) => m.urunBulunamadi));
      throw new PriceChangedError(priceChangedText(cur.price), cur.price);
    }
    const pos = await recordPriceChange(
      tx,
      { productId: before.id, before: before.price, after: price, source, onSite: false, changedBy: user.name, batchId, note },
      now,
    );
    return { price, site: false, posPending: pos.posPending };
  });
}

type SaleValues = Parameters<typeof applyPushed>[3];

/**
 * Sitenin kabul ettiği satış alanlarını panele yazar (kendi işleminde): sitenin döndürdüğü değerler, fiyat geçmişi ve
 * kasanın durumu. Tek fiyat yazımının bağlı ürün yolu; ürün kartı da (saveRecipe) kartın kalanı yazılamazsa bunu çağırır.
 * Ürün bu arada silindiyse null
 */
export async function writePushedSale(
  before: ProductRow,
  desired: SaleValues,
  push: Extract<PushOutcome, { kind: "pushed" }>,
  opts: { source: PriceSource; changedBy: string; batchId?: string | null; note?: string | null },
): Promise<(SaleValues & { posPending: boolean }) | null> {
  const now = new Date();
  return getDb().transaction(async (tx) => {
    const final = await applyPushed(tx, push, before, desired, now);
    // Site "Satışta" derse pasif ürün aktif olur: reçetesindeki pasif malzeme sayım listesine bu aydan girer
    const yazilan = await withPassiveRelist(tx, [before.id], [], () =>
      tx.update(s.products).set({ ...final, updatedAt: now }).where(eq(s.products.id, before.id)).returning({ id: s.products.id }),
    );
    const pos = await recordPriceChange(tx, { productId: before.id, before: before.price, after: final.price, onSite: push.price, ...opts }, now);
    return yazilan.length ? { ...final, posPending: pos.posPending } : null;
  });
}
