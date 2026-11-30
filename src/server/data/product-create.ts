import "server-only";

import { and, eq, max } from "drizzle-orm";

import { categoryFireDefault } from "@/app/panel/urunler/logic";
import { UserError } from "@/server/actions/util";
import { EMPTY_SNAPSHOT } from "@/lib/recipe-change";
import { withPassiveRelist } from "@/server/data/ingredient-usage";
import { recordRecipeVersion } from "@/server/data/recipe-versions";
import { getDb, schema as s } from "@/server/db";
import { setSaleItemBranches, syncSaleItems } from "@/server/menu/sale-items";
import { recordPriceChange } from "@/server/prices/record";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

export interface NewProduct {
  name: string;
  size: "M" | "L" | "Tek";
  categoryId: number;
  /** Satış fiyatı (KDV dahil) */
  price: number;
}

export interface NewRecipeLine {
  ingredientId: number;
  qty: number;
  qtyExpr: string | null;
  note: string | null;
}

/**
 * Yeni ürünü (ve varsa reçetesini) yazar; Ürünler › Yeni ürün (createProduct) ve personelin yeni ürün önerisinin onayı
 * (approveNewProduct) aynı kuralla açar, çağıran kendi işleminde (tx) çağırır. Aynı ad + boyda ürün varsa UserError.
 * Kopyalamada (`copyFromId`) kaynağın ürüne özel fire oranı, notu ve reçetesi de gelir (eski tabloda kart bloğu
 * kopyalanınca G16 ve notlar da taşınır). Kopyasız yeni ürün, kategorisindeki ürünlerin en sık kullandığı zayi oranını
 * alır (categoryFireDefault); `items` verilirse reçetesi o satırlardır. Sıra en sonda; aktiflik ve QR menüde
 * görünürlük varsayılan (açık). laffogato.net menüsüne bağlanmaz (bağlantı Ürünler › Site menüsü'nde). Fiyatı varsa
 * fiyat geçmişinin ilk satırı ("Yeni ürün", `changedBy` adıyla) yazılır; kasanın (ModPOS) listesine girmez (yeni ürün
 * kasaya zaten elle eklenir, sahibin kararı D3; docs/FIYATLAR.md).
 *
 * `branches` (Yeni ürün › "Hangi şubede satılacak"; tasarım docs/planlar/kasa-menu-panelden.md §2.5): ürünün satış kalemi
 * bu şubelerin menüsüne girer (setSaleItemBranches; o şubelerin kasaya giden menü işareti aynı işlemde oynar). Verilmezse
 * kalem şubesiz kalır (öneri onayı, sitede açılan ürün: bağlı kalemin şubeleri sitenin kuralıyla). **Kilit sırası:**
 * çağıran işlemin başında önce menü kilidini (`lockMenu`), sonra yeni ürün önerisinin kilidini (`lockNewProducts`)
 * alır (src/server/menu/sale-items.ts › Kilit sırası): yeni satır var olan bir kaleme girip onun şubelerinin sayacını da
 * kilitleyebilir
 */
export async function insertProduct(
  tx: Tx,
  data: NewProduct,
  opts: {
    copyFromId?: number | null;
    note?: string | null;
    items?: NewRecipeLine[];
    changedBy: string;
    changedById?: number | null;
    requestedByName?: string | null;
    /** Satılacağı şubeler (yalnız bağsız ürün; boş ya da verilmezse şubesiz) */
    branches?: readonly string[];
    /**
     * Şubeler kullanıcının seçimi değil, şube seçiciden geldi (alanı göndermeyen istemci; ürün kartının "Ürünü
     * kopyala"sı): yeni satır var olan bir kaleme (aynı adın öbür boyu) girdiyse kalemin üyeliği devralınır, şube
     * eklenmez (pencere şube göstermedi; kalemin var olan boyu sessizce başka şubenin menüsüne girmesin)
     */
    inheritIfJoined?: boolean;
  },
) {
  const copyFromId = opts.copyFromId ?? null;
  const [dup] = await tx
    .select({ id: s.products.id })
    .from(s.products)
    .where(and(eq(s.products.name, data.name), eq(s.products.size, data.size)));
  if (dup) throw new UserError(`“${data.name} · ${data.size}” zaten var; başka bir boy seçin ya da adı değiştirin`);
  let initial: { fireOverride: number | null; note: string | null };
  if (copyFromId) {
    const [src] = await tx.select({ fireOverride: s.products.fireOverride, note: s.products.note }).from(s.products).where(eq(s.products.id, copyFromId));
    if (!src) throw new UserError("Kopyalanacak ürün bulunamadı; sayfayı yenileyip tekrar deneyin");
    initial = src;
  } else {
    const peers = await tx.select({ id: s.products.id, fireOverride: s.products.fireOverride }).from(s.products).where(eq(s.products.categoryId, data.categoryId));
    initial = { fireOverride: categoryFireDefault(peers), note: opts.note ?? null };
  }
  const [{ m }] = await tx.select({ m: max(s.products.sortOrder) }).from(s.products);
  // Kopyada kaynağın satırları kendi sırasıyla; öneriden gelen satırlar yazıldığı sırayla
  const lines = copyFromId
    ? (await tx.select().from(s.recipeItems).where(eq(s.recipeItems.productId, copyFromId))).map((it) => ({
        ingredientId: it.ingredientId,
        qty: it.qty,
        qtyExpr: it.qtyExpr,
        note: it.note,
        sortOrder: it.sortOrder,
      }))
    : (opts.items ?? []).map((it, i) => ({ ...it, sortOrder: i + 1 }));
  // Aktif yeni ürünün reçetesindeki pasif malzeme (kopyalanan ya da önerilen) sayım listesine bu aydan girer
  const created = await withPassiveRelist(
    tx,
    [],
    lines.map((l) => l.ingredientId),
    async () => {
      const [row] = await tx
        .insert(s.products)
        .values({ ...data, ...initial, sortOrder: (m ?? 0) + 1 })
        .returning({ id: s.products.id });
      if (lines.length) await tx.insert(s.recipeItems).values(lines.map((l) => ({ ...l, productId: row.id })));
      return row;
    },
  );
  // Yeni satır satış kalemiyle doğar (aynı adın öbür boyu varsa onun kalemine; docs/planlar/kasa-menu-panelden.md §2.3)
  await syncSaleItems(tx, [created.id], { by: opts.changedBy });
  /** Bu açılışın üye yaptığı şubeler (kalem devralındıysa boş) */
  let branches: string[] = [];
  if (opts.branches?.length) {
    const [row] = await tx.select({ saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.id, created.id));
    const joined = row?.saleItemId && opts.inheritIfJoined ? (await tx.select({ id: s.products.id }).from(s.products).where(eq(s.products.saleItemId, row.saleItemId))).length > 1 : false;
    if (row?.saleItemId && !joined) {
      await setSaleItemBranches(tx, { saleItemId: row.saleItemId, changes: opts.branches.map((branchId) => ({ branchId, onMenu: true })), by: opts.changedBy });
      branches = [...opts.branches];
    }
  }
  if (data.price > 0) await recordPriceChange(tx, { productId: created.id, before: null, after: data.price, source: "create", changedBy: opts.changedBy }, new Date(), { pos: false });
  // Reçete geçmişinin ilk satırı: ürün reçetesiyle (ya da notuyla) açıldıysa (docs/DONEM-KAPANISI.md › Reçete geçmişi)
  await recordRecipeVersion(tx, { productId: created.id, before: EMPTY_SNAPSHOT, source: "create", by: { id: opts.changedById ?? null, name: opts.changedBy }, requestedByName: opts.requestedByName ?? null });
  return { id: created.id, lines: lines.length, fireOverride: initial.fireOverride, noteCopied: !!(copyFromId && initial.note), branches };
}
