import "server-only";

import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { posCostRows, type PosCostRow } from "@/lib/asilpos/costs";
import { ASILPOS_VERSION } from "@/lib/asilpos/day";
import { checkAsilposRequest, kasaCevapSeviyesi, wrongBranchBody } from "@/lib/asilpos/request";
import { anaParaSubesi } from "@/lib/branches";
import { isTuruOf } from "@/lib/sube-tipi";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";

import type { EndpointResult } from "./ingest";

/**
 * `GET /api/panel/pos/urunler`'in çekirdeği (docs/ASILPOS.md › Ürün maliyetleri): yalnız AsilPOS'un imzasıyla (makine
 * ucu; oturumla açılmaz, personel ekranlarında yok). Maliyet panelin modelinden (ürün kartındaki "Maliyet").
 */

/** Kendisi de satış kalemi de siteye bağlı olmayan ürünler: ürün → satış kalemi (kalemi olmayan ürün yok) */
async function loadBagsizKalemler(): Promise<Map<number, number>> {
  const rows = await getDb()
    .select({ id: s.products.id, saleItemId: s.saleItems.id })
    .from(s.products)
    .innerJoin(s.saleItems, eq(s.saleItems.id, s.products.saleItemId))
    .where(and(isNull(s.products.siteMenuId), isNull(s.saleItems.siteMenuId)));
  return new Map(rows.map((r) => [r.id, r.saleItemId]));
}

/**
 * Siteye bağlı ürünlerin maliyetleri (src/lib/asilpos/costs.ts beyaz listesi). Satıra panelin satış kalemi kimliği (`id`)
 * eklenir: sitenin kalemine bağlı satış kalemi (sale_items.site_menu_id benzersizdir; arşivlenen kalemin bağı boşalır).
 * `bagsizlar`: siteye bağlı olmayan ürünler de okunur ve bağlı satırların ARDINA eklenir; bağlı satırlar iki durumda da aynı
 */
export async function loadPosCostItems(bagsizlar = false): Promise<PosCostRow[]> {
  const [model, items, bagsizKalemler] = await Promise.all([
    loadModel(),
    getDb().select({ id: s.saleItems.id, siteMenuId: s.saleItems.siteMenuId }).from(s.saleItems).where(isNotNull(s.saleItems.siteMenuId)),
    bagsizlar ? loadBagsizKalemler() : null,
  ]);
  const ids = new Map<string, number>();
  for (const i of items) if (i.siteMenuId) ids.set(i.siteMenuId, i.id);
  return posCostRows(model.products, ids, bagsizKalemler);
}

/**
 * Bağsız ürünlerin maliyeti yalnız ana para birimindeki kafe şubesine gider: reçete maliyeti Türk lirasıdır ve yurt dışındaki
 * kafenin kasası aynı kalem kimliklerini taşır (lirayı kendi parası sayardı). Mağazanın ürünleri ayrı katalogdadır
 */
async function bagsizMaliyetSubesi(branchId: string): Promise<boolean> {
  const [b] = await getDb().select({ currency: s.branches.currency, businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  return b !== undefined && anaParaSubesi(b) && isTuruOf(b.businessType) === "kafe";
}

/**
 * İmza denetimi, sonra liste: 200 `{ version: 1, now, items }` (`now` liste kurulduktan sonra), 401, 503. Bağlı ürünlerin
 * listesi şubeye göre değişmez; kasanın isteğe bağlı `?sube`'si anahtarın şubesi (`branchId`) değilse 409 `{ error:
 * "wrong_branch", sube, expected }` (yanlış şubeye ayarlı kasa). Sorguda `v=2` söyleyen kasaya (kasaCevapSeviyesi) bağlı
 * olmayan ürünler de gider (`bagsizMaliyetSubesi`); söylemeyen kasada yanıt ve sorgular eskisi gibi. `load`'un argümanı: bağsız
 * ürünler istendi ve şubeye gider
 */
export async function servePosProducts(
  input: { secret: string | null; branchId: string | null; url: URL; timestamp: string | null; signature: string | null; now?: Date },
  load: (bagsizlar: boolean) => Promise<PosCostRow[]> = loadPosCostItems,
): Promise<EndpointResult> {
  const check = checkAsilposRequest({ ...input, method: "GET", body: "", maxBytes: 0, now: (input.now ?? new Date()).getTime() });
  if (!check.ok) return { status: check.status, body: { error: check.error } };
  // yönetici-kapsamı: muaf makine ucu, imzasız istek
  if (input.branchId === null) return { status: 401, body: { error: "unauthorized" } };
  const wrong = wrongBranchBody(input.url, input.branchId);
  if (wrong) return { status: 409, body: wrong };
  const items = await load(kasaCevapSeviyesi(input.url) >= 2 && (await bagsizMaliyetSubesi(input.branchId)));
  return { status: 200, body: { version: ASILPOS_VERSION, now: (input.now ?? new Date()).toISOString(), items } };
}
