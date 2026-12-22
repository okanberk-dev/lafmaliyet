import "server-only";

import { isNotNull } from "drizzle-orm";

import { posCostItems, type PosCostItem } from "@/lib/asilpos/costs";
import { ASILPOS_VERSION } from "@/lib/asilpos/day";
import { checkAsilposRequest, wrongBranchBody } from "@/lib/asilpos/request";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";

import type { EndpointResult } from "./ingest";

/**
 * `GET /api/panel/pos/urunler`'in çekirdeği (docs/ASILPOS.md › Ürün maliyetleri): yalnız AsilPOS'un imzasıyla (makine
 * ucu; oturumla açılmaz, personel ekranlarında yok). Maliyet panelin modelinden (ürün kartındaki "Maliyet").
 */

/**
 * Siteye bağlı ürünlerin maliyetleri (src/lib/asilpos/costs.ts beyaz listesi). Satıra panelin satış kalemi kimliği (`id`)
 * eklenir: sitenin kalemine bağlı satış kalemi (sale_items.site_menu_id benzersizdir; arşivlenen kalemin bağı boşalır)
 */
export async function loadPosCostItems(): Promise<PosCostItem[]> {
  const [model, items] = await Promise.all([
    loadModel(),
    getDb().select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId }).from(s.saleItems).where(isNotNull(s.saleItems.siteMenuId)),
  ]);
  const ids = new Map<string, number>();
  for (const i of items) if (i.siteMenuId) ids.set(i.siteMenuId, i.id);
  return posCostItems(model.products, ids);
}

/**
 * İmza denetimi, sonra liste: 200 `{ version: 1, now, items }` (`now` liste kurulduktan sonra), 401, 503. Liste şubeye
 * göre değişmez; kasanın isteğe bağlı `?sube`'si anahtarın şubesi (`branchId`) değilse 409 `{ error: "wrong_branch", sube,
 * expected }` (yanlış şubeye ayarlı kasa)
 */
export async function servePosProducts(
  input: { secret: string | null; branchId: string | null; url: URL; timestamp: string | null; signature: string | null; now?: Date },
  load: () => Promise<PosCostItem[]> = loadPosCostItems,
): Promise<EndpointResult> {
  const check = checkAsilposRequest({ ...input, method: "GET", body: "", maxBytes: 0, now: (input.now ?? new Date()).getTime() });
  if (!check.ok) return { status: check.status, body: { error: check.error } };
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return { status: 401, body: { error: "unauthorized" } };
  const wrong = wrongBranchBody(input.url, input.branchId);
  if (wrong) return { status: 409, body: wrong };
  const items = await load();
  return { status: 200, body: { version: ASILPOS_VERSION, now: (input.now ?? new Date()).toISOString(), items } };
}
