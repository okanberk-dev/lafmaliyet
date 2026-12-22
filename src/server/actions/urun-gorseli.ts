"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { gorselAdresiSorunu, siteGorselAdresi } from "@/lib/menu/urun-gorseli";
import { requireAdmin } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { setSaleItemImage } from "@/server/menu/sale-items";
import { lockMenu } from "@/server/site-menu/sync";
import { siteUrl } from "@/server/site-link";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/**
 * Ürün kartı › Menüde › "Kasadaki görsel" (sahibin 7 Ara isteği; kural src/lib/menu/urun-gorseli.ts): yönetici ürüne
 * laffogato.net'teki bir görselin https adresini verir ya da verdiğini kaldırır. Görsel deposu (R2) gelene dek yükleme
 * yok. Elle verilen görsel sitenin çekmesiyle ezilmez; kaldırılınca bağlı üründe yine sitenin görseli kasaya gider.
 * Yazım satış kalemine, kalemin `rev`'i ve şubelerinin menü işareti aynı işlemde (kasalar bir sonraki menü
 * güncellemesinde alır). Yalnız yönetici; İşlem geçmişine yazılır. Para ve fiyat değişmez.
 */

const input = z.object({
  productId: z.number().int().positive(),
  /** null: elle verilen görsel kaldırılır */
  url: z.string().max(2000).nullable(),
});

/** Görsel açılıyor mu (sitenin kökünde, yalnız başlık): açılmazsa yönetici yanlış adresi kaydetmesin */
async function gorselAciliyor(url: string): Promise<boolean> {
  const sor = async (method: "HEAD" | "GET") => {
    const res = await fetch(url, { method, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6_000) });
    if (method === "GET") await res.body?.cancel().catch(() => {});
    return res;
  };
  try {
    let res = await sor("HEAD");
    if (res.status === 405) res = await sor("GET");
    return res.ok && (res.headers.get("content-type") ?? "").toLowerCase().startsWith("image/");
  } catch {
    return false;
  }
}

export async function setProductImage(raw: z.input<typeof input>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const d = input.parse(raw);
    const site = siteUrl();
    let url: string | null = null;
    if (d.url !== null) {
      const sorun = gorselAdresiSorunu(d.url, site);
      if (sorun) throw new UserError(sorun);
      url = siteGorselAdresi(d.url, site);
      if (!url) throw new UserError("Adres okunamadı");
      if (!(await gorselAciliyor(url))) throw new UserError("Bu adreste bir görsel açılmadı: adresi tarayıcıda açıp denetleyin");
    }
    const [p] = await getDb().select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, d.productId)).limit(1);
    if (!p) throw new UserError("Ürün bulunamadı; sayfayı yenileyin");
    if (p.saleItemId === null) throw new UserError("Ürünün satış kalemi yok; sayfayı yenileyin");
    const saleItemId = p.saleItemId;
    const r = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      return setSaleItemImage(tx, { saleItemId, url, by: me.name });
    });
    if (r.changed) {
      await logActivity(me, url ? "Ürünün kasadaki görseli verildi" : "Ürünün elle verilen görseli kaldırıldı", url ? `${r.name} · ${url}` : r.name, {
        branchId: r.branches.length === 1 ? r.branches[0]! : null,
      });
    }
    refresh();
    return { changed: r.changed, url };
  });
}
