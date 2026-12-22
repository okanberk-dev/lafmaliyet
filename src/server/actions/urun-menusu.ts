"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { isStaleFailure } from "@/lib/site-menu/push";
import { SITE_CATEGORY_KEY } from "@/lib/site-menu/schema";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { setSaleItemMenuRemoved } from "@/server/menu/sale-items";
import { archiveSiteItem, moveSiteItemCategory } from "@/server/site-menu/item-writes";
import { lockMenu } from "@/server/site-menu/sync";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/**
 * Ürün kartı › "Menüde" (P10; tasarım docs/planlar/kasa-menu-panelden.md §2.4, §8.3): menüden kaldır / geri koy ve menü
 * kategorisi. Bağlı üründe (laffogato.net'te de olan) önce sitede yazılır, site kabul edince panel (kopya, satış kalemi,
 * kasaya giden işaret); site reddederse ya da bayrağı duyurmadıysa hiçbir şey yazılmaz ve neden söylenir. Bağsız üründe
 * panelin kendi verisine yazılır (sitesiz şube dahil; site yokken de çalışır). Yalnız yönetici; İşlem geçmişine
 * etkilenen şubelerle (tek şubeyse o şubenin kaydı, birden çoksa işletme geneli ve şubeler metinde).
 * Müşteriye görünen ad bugünkü yoldan (src/server/actions/site-menu.ts › renameSiteItem); bağsız ürünün adı ve
 * kategorisi ürün bilgilerinden (saveRecipe).
 */

const zId = z.number().int().positive();

/** Şube kimliklerinin adları ("Tuzla ve Marina") ve kaydın şubesi (tek şubeyse o, değilse işletme geneli) */
async function branchScope(ids: readonly string[]): Promise<{ text: string; branchId: string | null }> {
  const all = await listBranches();
  const names = ids.map((id) => all.find((b) => b.id === id)?.name ?? id);
  return {
    text: names.join(" ve ") || "hiçbir şubede değil",
    branchId: ids.length === 1 ? ids[0]! : null,
  };
}

const removedInput = z.object({ productId: zId, removed: z.boolean() });

/**
 * "Menüden kaldır" (`removed: true`) / "Menüye geri koy" (`false`): ürün her şubede, kasada ve (bağlıysa) uygulamada ve
 * webde menüden kalkar ya da eski hâliyle döner. Ürün, reçetesi, fiyatı ve geçmiş satışlar yerinde kalır
 */
export async function setProductMenuRemoved(input: z.input<typeof removedInput>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const d = removedInput.parse(input);
    const [p] = await getDb()
      .select({
        siteMenuId: s.products.siteMenuId,
        saleItemId: s.products.saleItemId,
      })
      .from(s.products)
      .where(eq(s.products.id, d.productId))
      .limit(1);
    if (!p) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
    const action = d.removed ? "Ürün menüden kaldırıldı" : "Ürün menüye geri kondu";
    if (p.siteMenuId) {
      const r = await archiveSiteItem(me, {
        productId: d.productId,
        archived: d.removed,
      });
      if (r.changed) {
        const scope = await branchScope(r.branches);
        await logActivity(me, action, `${r.siteName} · ${scope.text} (laffogato.net: uygulama, web, masa QR'ı ve kasalar)`, { branchId: scope.branchId });
      }
      refresh();
      return { changed: r.changed, bound: true };
    }
    if (p.saleItemId === null) throw new UserError("Ürünün satış kalemi yok; sayfayı yenileyin");
    const saleItemId = p.saleItemId;
    const r = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      return setSaleItemMenuRemoved(tx, {
        saleItemId,
        removed: d.removed,
        by: me.name,
      });
    });
    if (r.changed) {
      const scope = await branchScope(r.branches);
      await logActivity(me, action, `${r.name} · ${scope.text} (kasa)`, {
        branchId: scope.branchId,
      });
    }
    // Değişmediyse de (başka biri az önce aynısını yaptı) kart güncel durumu görsün
    refresh();
    return { changed: r.changed, bound: false };
  });
}

const categoryInput = z.object({
  productId: zId,
  categoryKey: z.string().trim().regex(SITE_CATEGORY_KEY, "Kategori seçin"),
});

/** "Menü kategorisi" (bağlı ürün): kalem sitenin başka bir kategorisine taşınır; uygulama, web, QR ve kasalar onu okur */
export async function setProductSiteCategory(input: z.input<typeof categoryInput>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const d = categoryInput.parse(input);
    const r = await moveSiteItemCategory(me, {
      productId: d.productId,
      categoryKey: d.categoryKey,
    }).catch((e: unknown) => {
      // Site "bu arada değişti" dedi ve panel kopyayı sitenin dediğine çekti: kart güncel kategoriyi görsün
      if (isStaleFailure(e)) refresh();
      throw e;
    });
    if (r.changed) {
      const scope = await branchScope(r.branches);
      await logActivity(
        me,
        "Ürünün menü kategorisi değişti",
        `${r.name} · ${r.from || "?"} → ${r.to} · ${scope.text} (laffogato.net: uygulama, web, masa QR'ı ve kasalar)`,
        {
          branchId: scope.branchId,
        },
      );
      refresh();
    }
    return { changed: r.changed, to: r.to };
  });
}
