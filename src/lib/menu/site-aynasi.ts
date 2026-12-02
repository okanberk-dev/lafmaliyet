import { DEFAULT_BRANCH_ID } from "../branches";
import type { SiteBranchPrice, SiteCategory, SiteMenuItem } from "../site-menu/schema";

/**
 * Sitenin kopyasının satış kalemi tablolarına aynası, saf kurallar (GEÇ-Marina-b ve c; tasarım
 * docs/planlar/kasa-menu-panelden.md §2.2 "panel tablosu sitenin satırlarının aynasıdır (`source = 'site'`, her çekmede ve
 * yazımın yanıtıyla yenilenir)", §2.3 madde 5, §5.3; docs/ASILPOS.md › Kip). Sunucu tarafı src/server/menu/sale-items.ts ›
 * `mirrorSiteBranchPrices`, `mirrorSiteNames`, `touchSiteCopy`; çağıran src/server/site-menu/sync.ts.
 *
 * - **Şube fiyatı aynası** (`planSiteFiyatAynasi`): sitenin şube fiyatı satırları (`branchPrices`) bağlı kalemin
 *   `sale_item_branch_prices` satırlarına `source = 'site'` ile yazılır. Yalnız değişen satır yazılır (yeni satır eklenir,
 *   değeri değişen satır güncellenir, aynı değer yeniden yazılmaz). Panelin kendi satırı (`source = 'panel'`) hiçbir zaman
 *   ezilmez ve silinmez: aynı anda anı gelmemiş panel satırı varsa sitenin satırı atlanır (sayısı döner). Aynı anda
 *   yürürlüğe girmiş panel satırı (kalem bağsızken yazılmış, bağlı kalemde okuyucuya görünmez: src/server/menu/sale-items.ts ›
 *   loadBranchMenu) sitenin satırına dönüşür (`devral`): birincil anahtar (kalem, şube, an) iki satıra izin vermez, yoksa
 *   sitenin o andaki fiyatı okuyucudan hiç görünmezdi. Sitenin listesi tamdır (satır eklenir, silinmez; yalnız anı
 *   gelmemiş satır iptal edilir: docs/FIYATLAR.md › Şube fiyatı): listede artık olmayan sitenin satırı, anı geçmiş olsa da,
 *   iptal edilmiş satırdır ve silinir (anı arada geçmiş iptal de). Boş liste (kapsamsız) hiçbir şey silmez: sitenin
 *   veritabanı boş ya da yanlış olabilir (çekmenin boş kalem listesi koruması gibi).
 *   Yalnız `site` özelliği açık, ana şube (Tuzla) dışındaki şubeler: Tuzla bağlı kalemde tabandır, satır almaz; sitesiz
 *   şubeye hiçbir şey yazılmaz. Şubeler ayrıdır: Marina'nın satırı yalnız Marina'yı işaretler.
 * - **Kopyanın kasaya giden alanları** (`siteKopyaFarki`): bağlı kalemin sitedeki kategorisi (`categoryKey`), sırası
 *   (`sortOrder`) ve kategori adı (`categoryLabel`) ile sitenin kategorilerinin adı ve sırası (`categories`) kasaya
 *   `GET /api/panel/pos/menu` ile gider (src/lib/menu/pos-menu.ts › posMenuContent). Önceki ve sonraki kopya
 *   karşılaştırılır; yalnız gerçekten değişen kalemin şubeleri işaretlenir.
 *
 * Tarayıcıya da girebilir: sunucuya özgü hiçbir şey içe aktarmaz.
 */

/** Sitenin ana şubesi: bağlı kalemde fiyatı kalemin kendisidir (taban), şube satırı almaz (src/lib/prices/branch.ts › HOME_BRANCH_ID) */
export const AYNA_ANA_SUBE = DEFAULT_BRANCH_ID;

/** Panelde duran şube fiyatı satırı (bağlı kalemin; her iki kaynak) */
export interface MevcutSubeFiyati {
  saleItemId: number;
  branchId: string;
  priceMinor: number | null;
  priceMinorL: number;
  /** ISO an */
  effectiveFrom: string;
  source: "panel" | "site";
}

/** Aynaya yazılacak satır */
export interface AynaSatiri {
  saleItemId: number;
  branchId: string;
  priceMinor: number | null;
  priceMinorL: number;
  /** ISO an (UTC) */
  effectiveFrom: string;
  /** Sitenin satırı açtığı an (ISO); okunamadıysa null (yazım anı kullanılır) */
  createdAt: string | null;
}

export interface SiteFiyatAynasiPlani {
  /** Yeni satırlar (panelde o anda satır yok) */
  ekle: AynaSatiri[];
  /** Değeri değişen sitenin satırları */
  guncelle: AynaSatiri[];
  /** Yürürlüğe girmiş panel satırı olan andaki sitenin satırları: panel satırı sitenin satırına dönüşür */
  devral: AynaSatiri[];
  /** Sitenin listesinde artık olmayan sitenin satırları (iptal edilmiş) */
  sil: { saleItemId: number; branchId: string; effectiveFrom: string }[];
  /** Aynı anda panelin anı gelmemiş kendi satırı olduğu için atlanan sitenin satırları (panelinki ezilmez) */
  paneleDokunulmadi: number;
  /** Değişen kalem ve şubeler (kalem kimliği sırasıyla; şubeler sıralı): bunların işareti oynar */
  degisen: { saleItemId: number; branchIds: string[] }[];
}

const ms = (iso: string) => Date.parse(iso);
const key = (saleItemId: number, branchId: string, effectiveFrom: string) => `${saleItemId}|${branchId}|${ms(effectiveFrom)}`;

/**
 * Sitenin şube fiyatı satırlarından aynanın yazımı. `bound`: bağlı, arşivlenmemiş kalemler (site kimliği → kalem);
 * `branches`: `site` özelliği açık şubeler (ana şube kendiliğinden çıkarılır); `existing`: bu kalemlerin bu şubelerdeki
 * bütün satırları (iki kaynak). `scope` verilirse yalnız o kalem (`branch` verilirse yalnız o şubesi; şube fiyatı yazımının
 * yanıtı ya da kalemin bağlanması): öbür satırlar ne eklenir ne silinir; kapsamın satırları için liste yetkilidir (boş
 * olsa da). Aynı kalem, şube ve an için sitenin son satırı geçerlidir
 */
export function planSiteFiyatAynasi(input: {
  siteRows: readonly SiteBranchPrice[];
  bound: readonly { saleItemId: number; siteMenuId: string }[];
  branches: readonly string[];
  existing: readonly MevcutSubeFiyati[];
  now: Date;
  scope?: { siteMenuId: string; branch?: string };
}): SiteFiyatAynasiPlani {
  const { scope } = input;
  const branches = new Set(input.branches.filter((b) => b !== AYNA_ANA_SUBE && (!scope?.branch || b === scope.branch)));
  const itemOf = new Map(input.bound.filter((b) => !scope || b.siteMenuId === scope.siteMenuId).map((b) => [b.siteMenuId, b.saleItemId]));
  const boundIds = new Set(itemOf.values());
  const inScope = (saleItemId: number, branchId: string) => branches.has(branchId) && boundIds.has(saleItemId);
  // Sitenin satırları, kalem + şube + an başına son satır
  const want = new Map<string, AynaSatiri>();
  for (const r of input.siteRows) {
    const saleItemId = itemOf.get(r.id);
    if (saleItemId === undefined || !branches.has(r.branch) || !Number.isFinite(ms(r.effectiveFrom))) continue;
    const effectiveFrom = new Date(ms(r.effectiveFrom)).toISOString();
    want.set(key(saleItemId, r.branch, effectiveFrom), {
      saleItemId,
      branchId: r.branch,
      priceMinor: r.priceMinor,
      priceMinorL: r.priceMinorL,
      effectiveFrom,
      createdAt: r.createdAt && Number.isFinite(ms(r.createdAt)) ? new Date(ms(r.createdAt)).toISOString() : null,
    });
  }
  const have = new Map<string, MevcutSubeFiyati>();
  for (const e of input.existing) if (inScope(e.saleItemId, e.branchId)) have.set(key(e.saleItemId, e.branchId, e.effectiveFrom), e);
  const plan: SiteFiyatAynasiPlani = { ekle: [], guncelle: [], devral: [], sil: [], paneleDokunulmadi: 0, degisen: [] };
  const now = input.now.getTime();
  const changed = new Map<number, Set<string>>();
  const mark = (saleItemId: number, branchId: string) => changed.set(saleItemId, (changed.get(saleItemId) ?? new Set()).add(branchId));
  for (const [k, w] of want) {
    const h = have.get(k);
    if (!h) {
      plan.ekle.push(w);
      mark(w.saleItemId, w.branchId);
    } else if (h.source === "panel") {
      if (ms(h.effectiveFrom) > now) plan.paneleDokunulmadi += 1;
      else {
        plan.devral.push(w);
        mark(w.saleItemId, w.branchId);
      }
    } else if (h.priceMinor !== w.priceMinor || h.priceMinorL !== w.priceMinorL) {
      plan.guncelle.push(w);
      mark(w.saleItemId, w.branchId);
    }
  }
  // Kapsamsız boş liste hiçbir şey silmez (sitenin bozuk ya da boş veritabanı aynayı boşaltmasın)
  const canDelete = !!scope || input.siteRows.length > 0;
  for (const [k, h] of have) {
    if (!canDelete || h.source !== "site" || want.has(k)) continue;
    plan.sil.push({ saleItemId: h.saleItemId, branchId: h.branchId, effectiveFrom: new Date(ms(h.effectiveFrom)).toISOString() });
    mark(h.saleItemId, h.branchId);
  }
  const order = (a: { saleItemId: number; branchId: string; effectiveFrom: string }, b: typeof a) =>
    a.saleItemId - b.saleItemId || a.branchId.localeCompare(b.branchId) || ms(a.effectiveFrom) - ms(b.effectiveFrom);
  plan.ekle.sort(order);
  plan.guncelle.sort(order);
  plan.devral.sort(order);
  plan.sil.sort(order);
  plan.degisen = [...changed.entries()].sort((a, b) => a[0] - b[0]).map(([saleItemId, set]) => ({ saleItemId, branchIds: [...set].sort() }));
  return plan;
}

/** Kopyanın karşılaştırılan hâli: kalemler ve sitenin kategorileri (menü sırasıyla) */
export interface SiteKopyasi {
  items: readonly Pick<SiteMenuItem, "id" | "categoryKey" | "categoryLabel" | "sortOrder">[];
  categories: readonly Pick<SiteCategory, "key" | "label">[];
}

export interface SiteKopyaFarki {
  /** Kasaya giden kendi alanı (kategorisi ya da sırası) değişen kalemler (site kimliği): `rev` ve şubelerinin işareti */
  kalem: string[];
  /** Yalnız kategorisinin adı ya da sırası değişen kalemler: şubelerinin işareti (`rev` artmaz; kategori düzeyi) */
  kategori: string[];
}

/**
 * Önceki ve sonraki kopyanın kasaya giden farkı. Kalemin kategorisi ya da sırası değiştiyse (ya da kalem kopyaya yeni
 * girdiyse) `kalem`; yalnız kategori adı değiştiyse ya da kaleminin kategorisi sitenin kategorilerinde ad, sıra ya da
 * varlık değiştirdiyse `kategori`. Kopyadan çıkan kalem burada sayılmaz: bağı kalkar (çekmenin planı) ve eşitleme
 * işaretler. Ad burada yok: kalemin adı satış kalemine yazılır (mirrorSiteNames), karşılaştırma oradadır
 */
export function siteKopyaFarki(before: SiteKopyasi, after: SiteKopyasi): SiteKopyaFarki {
  const old = new Map(before.items.map((i) => [i.id, i]));
  const catAt = (list: SiteKopyasi["categories"]) => new Map(list.map((c, i) => [c.key, `${i}|${c.label}`]));
  const [oldCats, newCats] = [catAt(before.categories), catAt(after.categories)];
  const changedCats = new Set([...oldCats.keys(), ...newCats.keys()].filter((k) => oldCats.get(k) !== newCats.get(k)));
  const kalem = new Set<string>();
  const kategori = new Set<string>();
  for (const i of after.items) {
    const o = old.get(i.id);
    if (!o || o.categoryKey !== i.categoryKey || o.sortOrder !== i.sortOrder) kalem.add(i.id);
    else if (o.categoryLabel !== i.categoryLabel || changedCats.has(i.categoryKey)) kategori.add(i.id);
  }
  return { kalem: [...kalem].sort(), kategori: [...kategori].sort() };
}

/** Kalemin satış kalemine yazılacak adı (kasada görünen ad): sitenin adı, kırpılmış; boşsa null (ad değişmez) */
export function siteAdi(name: string | null | undefined): string | null {
  const t = (name ?? "").trim().slice(0, 120);
  return t ? t : null;
}
