"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { cleanName } from "@/lib/count-item";
import type { SlotPrices } from "@/lib/prices/branch";
import { pinFailedOnAddText, pinOnAddLogText, pinPriceText } from "@/lib/prices/pin";
import { SITE_ITEM_NAME_MAX, SITE_TAX_CHOICES, validSitePrice } from "@/lib/site-menu/create";
import { unlinkedSuggestions } from "@/lib/site-menu/names";
import { BULK_NEW_FROM_SITE_CHUNK, bulkSiteIssue } from "@/lib/site-menu/new-product";
import { rowLabel } from "@/lib/site-menu/plan";
import { SITE_CATEGORY_KEY, SITE_MENU_ID, type SiteMenuItem } from "@/lib/site-menu/schema";
import type { SiteMenuSlot } from "@/lib/site-menu/slot";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { siteLinkSecret } from "@/server/site-link";
import { createSiteProduct, openExistingSiteProduct } from "@/server/site-menu/create";
import { createLinkedProducts, fetchListOrFail, LINK_OFF_ERROR, linkProducts, unlinkProduct } from "@/server/site-menu/link";
import { renameSiteItems } from "@/server/site-menu/rename";
import { fetchSiteMenu, loadLinkedRows, SiteRequestError, syncSiteMenu } from "@/server/site-menu/sync";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

// laffogato.net menü bağlantısı (docs/SITE-MENU.md): elle eşitleme, bağlama ve bağlantıyı kaldırma. Hepsi
// yöneticinin; fiyat ve menü durumunun siteye yazılması ürün eylemlerinde (products.ts).

const zLink = z.object({
  productId: z.number().int().positive(),
  siteMenuId: z.string().regex(SITE_MENU_ID, "Geçersiz kalem"),
  slot: z.enum(["M", "L"], { message: "Fiyat seçin (M ya da L)" }),
});

/** "Siteyle eşitle": sitenin menüsünü hemen çeker ve bağlı ürünlere uygular */
export async function syncSiteMenuNow() {
  return attempt(async () => {
    await requireAdmin();
    const r = await syncSiteMenu("manual");
    if (r.status === "off") throw new UserError(LINK_OFF_ERROR);
    if (r.status === "error") throw new UserError(r.error);
    refresh();
    return r;
  });
}

export interface SiteMenuChoices {
  items: SiteMenuItem[];
  /** Bağlı yuvalar: kalem + yuva → panel ürünü */
  links: { siteMenuId: string; slot: SiteMenuSlot; productId: number; label: string }[];
}

/** Bağlama penceresinin listesi: sitenin bütün kalemleri (imzalı, o an) ve hangi yuvaların bağlı olduğu */
export async function loadSiteMenuChoices() {
  return attempt<SiteMenuChoices>(async () => {
    await requireAdmin();
    const secret = siteLinkSecret();
    if (!secret) throw new UserError(LINK_OFF_ERROR);
    let items: SiteMenuItem[];
    try {
      items = (await fetchSiteMenu(secret)).items;
    } catch (e) {
      if (e instanceof SiteRequestError) throw new UserError(e.message);
      throw e;
    }
    const links = (await loadLinkedRows(getDb())).map((r) => ({ siteMenuId: r.siteMenuId, slot: r.siteMenuSlot, productId: r.id, label: rowLabel(r) }));
    return { items, links };
  });
}

/** Ürünü sitedeki kalemin bir fiyatına bağlar; ürün sitenin fiyatını ve menü durumunu alır */
export async function linkProductToSite(input: z.input<typeof zLink>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = zLink.parse(input);
    const r = await linkProducts(me, [data]);
    const linked = r.linked[0];
    if (!linked) throw new UserError(r.skipped[0]?.reason ?? "Bağlantı kurulamadı");
    refresh();
    return linked;
  });
}

/** Eşleştirme ekranında seçilen önerileri bağlar (her ürün sitenin değerini alır); bağlanamayanlar nedeniyle döner */
export async function linkSuggestedProducts(input: z.input<typeof zLink>[]) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = z.array(zLink).min(1, "Öneri seçin").max(300).parse(input);
    const r = await linkProducts(me, data);
    if (r.linked.length) refresh();
    return { linked: r.linked.length, skipped: r.skipped };
  });
}

const zNewFromSite = z.object({
  siteMenuId: z.string().regex(SITE_MENU_ID, "Geçersiz kalem"),
  name: z
    .string({ message: "Ürün adını yazın" })
    .transform(cleanName)
    .pipe(z.string().min(2, "Ürün adı en az 2 harf olmalı").max(120, "Ürün adı çok uzun")),
  categoryId: z.number({ message: "Kategori seçin" }).int().positive("Kategori seçin"),
  rows: z
    .array(z.object({ slot: z.enum(["M", "L"], { message: "Fiyat seçin (M ya da L)" }), size: z.enum(["M", "L", "Tek"], { message: "Boy seçin" }) }))
    .min(1, "En az bir boy seçin")
    .max(2, "Bir kalemin en çok iki fiyatı var")
    .refine((rows) => new Set(rows.map((r) => r.slot)).size === rows.length, "Aynı fiyat iki kez seçildi")
    .refine((rows) => new Set(rows.map((r) => r.size)).size === rows.length, "İki fiyata aynı boy seçildi"),
});

/**
 * "Yalnız sitede" kalemden panel ürünü açar ve bağlar (denetim E-48): seçilen her fiyat (M / L / tek) bir boy olarak
 * sitenin adı (değiştirilebilir), fiyatı ve menü durumuyla açılır ve aynı işlemde o yuvaya bağlanır. Reçete sonra
 * ürün kartında girilir.
 */
export async function createProductsFromSite(input: z.input<typeof zNewFromSite>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = zNewFromSite.parse(input);
    const r = await createLinkedProducts(me, data);
    refresh();
    return r;
  });
}

/**
 * "Hepsini panelde aç ve bağla" (HER-ÜRÜN; Site menüsü › Yalnız sitede): ekranın gösterdiği listedeki her kalem
 * "Panelde aç ve bağla"nın çekirdeğiyle (createLinkedProducts) sitenin adı, fiyatı ve menü durumuyla açılır ve bağlanır.
 * Fiyat değişmez (sitenin fiyatı). Ekran listeyi parça parça gönderir (bir istekte en çok BULK_NEW_FROM_SITE_CHUNK).
 * Sitenin listesi bir kez çekilir; ekranın kuralı (bulkSiteIssue: sitede menüden kaldırılmış ya da menüde değil, önerisi
 * var, sitede aynı adlı başka kalemi panelde bağlı) sunucuda panelin güncel ürünleriyle yeniden denetlenir (bayat sayfa,
 * iki sekme). Her kalem kendi işleminde ve kilidinde denetlenir: açılamayan (aynı ad + boy, bekleyen öneri, yuva bu arada
 * bağlandı) atlanır, nedeni yanıtta; öbürleri açılır. Her açılan kalem İşlem geçmişine ayrı satır yazar.
 */
export async function createAllProductsFromSite(input: z.input<typeof zNewFromSite>[]) {
  return attempt(async () => {
    const me = await requireAdmin();
    const list = z
      .array(zNewFromSite)
      .min(1, "Açılacak kalem yok")
      .max(BULK_NEW_FROM_SITE_CHUNK, `Bir seferde en çok ${BULK_NEW_FROM_SITE_CHUNK} kalem; sayfayı yenileyin`)
      .parse(input);
    const site = await fetchListOrFail("hiçbir ürün açılmadı");
    const rows = await getDb()
      .select({
        id: s.products.id,
        name: s.products.name,
        size: s.products.size,
        price: s.products.price,
        active: s.products.active,
        siteMenuId: s.products.siteMenuId,
        siteMenuSlot: s.products.siteMenuSlot,
      })
      .from(s.products);
    const products = rows.map((r) => ({ ...r, link: r.siteMenuId && r.siteMenuSlot ? { siteMenuId: r.siteMenuId, slot: r.siteMenuSlot } : null }));
    const suggestions = unlinkedSuggestions(
      products,
      site.items,
      products.flatMap((p) => (p.link ? [p.link] : [])),
    );
    const created: { siteMenuId: string; name: string; sizes: string[] }[] = [];
    const skipped: { siteMenuId: string; name: string; reason: string }[] = [];
    try {
      for (const data of list) {
        const issue = bulkSiteIssue(data.siteMenuId, site.items, products, suggestions);
        if (issue) {
          skipped.push({ siteMenuId: data.siteMenuId, name: data.name, reason: issue });
          continue;
        }
        try {
          const r = await createLinkedProducts(me, data, { list: site, action: "Yeni ürün (siteden, toplu)" });
          created.push({ siteMenuId: data.siteMenuId, name: data.name, sizes: r.created.map((c) => c.size) });
        } catch (e) {
          if (!(e instanceof UserError)) throw e;
          skipped.push({ siteMenuId: data.siteMenuId, name: data.name, reason: e.message });
        }
      }
    } finally {
      // Beklenmeyen hatada da o ana dek açılanlar ekranda görünsün
      if (created.length) refresh();
    }
    return { created, skipped };
  });
}

/** Bağlantıyı kaldırır; ürünün fiyatı ve menü durumu kalır, bundan sonra yalnız panelde değişir */
export async function unlinkProductFromSite(productId: number) {
  return attempt(async () => {
    const me = await requireAdmin();
    await unlinkProduct(me, z.number().int().positive().parse(productId));
    refresh();
    return null;
  });
}

const zSitePrice = (label: string) =>
  z
    .number({ message: `${label} girin` })
    .int(`${label} kuruşu tam olmalı`)
    .refine(validSitePrice, `${label} 0'dan büyük ve sitenin üst sınırının altında olmalı`);

const zSiteProduct = z.object({
  requestId: z.uuid({ message: "Pencereyi kapatıp yeniden açın" }),
  name: z
    .string({ message: "Ürün adını yazın" })
    .transform(cleanName)
    .pipe(z.string().min(2, "Ürün adı en az 2 harf olmalı").max(120, "Ürün adı çok uzun")),
  categoryId: z.number({ message: "Kategori seçin" }).int().positive("Kategori seçin"),
  size: z.enum(["M", "L", "Tek"], { message: "Boy seçin" }),
  copyFromId: z.number().int().positive().nullable(),
  siteName: z
    .string({ message: "Sitedeki adı yazın" })
    .trim()
    .min(1, "Sitedeki adı yazın")
    .max(SITE_ITEM_NAME_MAX, "Sitedeki ad çok uzun (en çok 120 karakter)"),
  categoryKey: z.string({ message: "Sitenin kategorisini seçin" }).regex(SITE_CATEGORY_KEY, "Sitenin kategorisini seçin"),
  priceMinor: zSitePrice("Fiyat"),
  priceMinorL: z.union([z.literal(0), zSitePrice("L fiyatı")]),
  taxRatePct: z
    .number()
    .int()
    .nullable()
    .refine((v) => SITE_TAX_CHOICES.includes(v), "KDV seçin"),
  onMenu: z.boolean(),
  /** Yeni ürün › Hangi şubede satılacak (Ş-E4); eski istemci göndermez (bugünkü kural: şube seçici) */
  branches: z.array(z.string().max(24)).max(20).optional(),
});

/**
 * Ürünler › Yeni ürün › "Sitede de satılsın" (B2; docs/SITE-MENU.md): kalem önce laffogato.net'te açılır, sonra aynı
 * istekte panel ürün(ler)i açılır ve kaleme bağlanır; uygulamaya, webe ve AsilPOS kasalarına kendiliğinden gider.
 * Seçenek kapalıyken pencere bugünkü createProduct'ı çağırır. Site bağı ve sitenin `writes.create` duyurusu sunucuda
 * yeniden denetlenir (istemcideki gizleme yalnız kolaylık).
 */
export async function createProductOnSite(input: z.input<typeof zSiteProduct>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = zSiteProduct.parse(input);
    const r = await createSiteProduct(me, data);
    if (r.status !== "created") return r;
    // P5-Ş1-c: Tuzla ile birlikte açılan şubenin fiyatı kendi satırı oldu ya da olamadı: bildirim ve İşlem geçmişi
    // (şubeye eklerken P5-Ş1-b'nin diliyle; ürün her durumda açıldı)
    const names = new Map((await listBranches()).map((b) => [b.id, b.name]));
    const pinned: { branch: string; price: SlotPrices }[] = [];
    const errors: string[] = [];
    for (const { branch, result } of r.pins) {
      const branchName = names.get(branch) ?? branch;
      if (result.kind === "pinned") pinned.push({ branch: branchName, price: result.price });
      else errors.push(pinFailedOnAddText(branchName, result));
      const note = result.kind === "pinned" ? `fiyatı şubenin kendi fiyatı oldu: ${pinPriceText(result.price)} (değişmedi)` : pinOnAddLogText(result);
      await logActivity(me, "Yeni ürünün şube fiyatı", `${data.name} · ${branchName} · ${note}`, { branchId: branch });
    }
    refresh();
    return { ...r, pinned, pinError: errors.length ? errors.join(" ") : null };
  });
}

const zExistingOnSite = z.object({
  requestId: z.uuid({ message: "Pencereyi kapatıp yeniden açın" }),
  productId: z.number().int().positive(),
  siteName: zSiteProduct.shape.siteName,
  categoryKey: zSiteProduct.shape.categoryKey,
  priceMinor: zSitePrice("Fiyat"),
  priceMinorL: z.union([z.literal(0), zSitePrice("L fiyatı")]),
  taxRatePct: zSiteProduct.shape.taxRatePct,
  onMenu: z.boolean(),
});

/**
 * Ürün kartı › Site menüsü › "Sitede aç ve bağla" (docs/SITE-MENU.md › Var olan ürünü sitede açmak): yalnız panelde
 * açılmış ürünü laffogato.net'te açar ve var olan satır(lar)ı kaleme bağlar; yeni panel ürünü açılmaz. Koşullar
 * "Sitede de satılsın"ınkiyle aynı, sunucuda yeniden denetlenir.
 */
export async function openExistingOnSite(input: z.input<typeof zExistingOnSite>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = zExistingOnSite.parse(input);
    const r = await openExistingSiteProduct(me, data);
    if (r.status === "linked") refresh();
    return r;
  });
}

const zSiteName = z
  .string({ message: "Sitedeki adı yazın" })
  .trim()
  .min(1, "Sitedeki adı yazın")
  .max(SITE_ITEM_NAME_MAX, "Sitedeki ad çok uzun (en çok 120 karakter)");

const zRename = z.object({
  siteMenuId: z.string().regex(SITE_MENU_ID, "Geçersiz kalem"),
  name: zSiteName,
  /** Kartın gördüğü ad (sitede bu arada değiştiyse site yazmaz) */
  expectName: z.string().max(500).optional(),
});

/**
 * Ürün kartı › Site menüsü › "Sitedeki adı" (docs/SITE-MENU.md › Sitedeki ad): laffogato.net'teki kalemin adı. Panel
 * ürününün adı değişmez; M ve L aynı kalemin boyları olduğundan ikisinin kartı da aynı adı gösterir. Kasa adı siteden alır.
 */
export async function renameSiteItem(input: z.input<typeof zRename>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const data = zRename.parse(input);
    const r = await renameSiteItems(me, [{ id: data.siteMenuId, name: data.name, expectName: data.expectName }]);
    if (r.failed[0]) throw new UserError(r.failed[0].error);
    if (r.done.length) refresh();
    return r;
  });
}

