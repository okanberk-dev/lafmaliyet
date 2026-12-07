/**
 * Kasalara giden ürün görseli (sahibin 7 Ara isteği: "laffogato.net'teki fotoğraflar kasalara gitsin; panelde fotoğraf
 * ekleme de olsun, isteğe bağlı"). Saf kurallar; tarayıcıya da girer.
 *
 * - **Hangi görsel:** satış kaleminde panelde elle verilmiş adres (`sale_items.image_url`) varsa o; yoksa kalem siteye
 *   bağlıysa laffogato.net'teki görseli (sitenin son listesinin kopyası, `menu_site_items`; bağ `site_menu_id` ile, ad
 *   tahmini yok); o da yoksa görsel yok. Sitenin çekmesi elle verilen adrese hiç yazmaz: elle konan ezilmez; elle konan
 *   kaldırılınca bağlı kalemde yine sitenin görseli gider.
 * - **Hangi adres:** yalnız sitenin kendi kökündeki https adresi. Kasa küçük kopyayı yalnız sitenin adresinden indirir
 *   (AsilPOS `server/services/media.ts` › thumbSource): başka yerdeki adres kasada hiç görünmezdi. Görsel deposu (R2)
 *   gelene dek yükleme yok; dosya kopyalanmaz, sitenin adresi kullanılır.
 * - Sitenin okuması görseli site yolu (`/menu/studio/latte.webp`, `/gorsel/menu/mnu-0007?v=…`) ya da tam adres olarak
 *   verir (site src/lib/admin/menu-panel-images.ts): yol sitenin köküne eklenir.
 */

/** Adresin en uzun hâli (AsilPOS ürün görseli alanı 300 karakter) */
export const URUN_GORSEL_MAX = 300;

/** Sitenin kökü (`https://laffogato.net`); adres okunamaz ya da https değilse null */
export function siteKoku(siteUrl: string | null | undefined): string | null {
  if (!siteUrl) return null;
  try {
    const u = new URL(siteUrl);
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * Kasanın menü yanıtının `imageBase`'i: sitenin kökü ve `/` (`https://laffogato.net/`); her `image` bu kökte. Kasa
 * `image`'ı yalnız bu alan doluyken okur. Site adresi https değilse null
 */
export function posMenuImageBase(siteUrl: string | null | undefined): string | null {
  const kok = siteKoku(siteUrl);
  return kok ? `${kok}/` : null;
}

/**
 * Sitenin verdiği görsel değerinden kasaya gidecek tam adres: site yolu sitenin köküne eklenir; tam adres yalnız https
 * ve sitenin kökündeyse kabul edilir. `data:`, başka site, http ya da çok uzun adres: null
 */
export function siteGorselAdresi(raw: string | null | undefined, siteUrl: string | null | undefined): string | null {
  const kok = siteKoku(siteUrl);
  if (!kok || typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || /^data:/i.test(v)) return null;
  let adres: URL;
  try {
    adres = v.startsWith("/") && !v.startsWith("//") ? new URL(v, kok) : new URL(v);
  } catch {
    return null;
  }
  if (adres.protocol !== "https:" || adres.origin !== kok || adres.username || adres.password) return null;
  const out = adres.href;
  return out.length <= URUN_GORSEL_MAX ? out : null;
}

/**
 * Panelde elle girilen adresin sorunu (yöneticiye gösterilecek metin); sorun yoksa null. Kural kasanınkiyle aynı: yalnız
 * laffogato.net'teki bir görselin https adresi
 */
export function gorselAdresiSorunu(input: string, siteUrl: string | null | undefined): string | null {
  const v = input.trim();
  const kok = siteKoku(siteUrl);
  const host = kok ? new URL(kok).host : "laffogato.net";
  if (!v) return "Görselin adresini yapıştırın";
  if (v.length > URUN_GORSEL_MAX) return `Adres çok uzun (en çok ${URUN_GORSEL_MAX} karakter)`;
  if (!/^https:\/\//i.test(v)) return `Adres https:// ile başlamalı (ör. https://${host}/menu/…)`;
  if (!siteGorselAdresi(v, siteUrl)) return `Şimdilik yalnız ${host}'teki bir görselin adresi verilebilir: kasalar görseli yalnız oradan alır`;
  return null;
}

/** Kasaya giden görsel: elle verilen adres, yoksa bağlı kalemde sitenin görseli, yoksa null */
export function kasaGorseli(item: { imageUrl?: string | null; siteMenuId: string | null }, siteGorseli: string | null): string | null {
  const elle = item.imageUrl?.trim();
  if (elle) return elle;
  return item.siteMenuId ? siteGorseli : null;
}

/** Görselin nereden geldiği (ürün kartı) */
export type GorselKaynagi = "panel" | "site" | null;

export function gorselKaynagi(item: { imageUrl?: string | null; siteMenuId: string | null }, siteGorseli: string | null): GorselKaynagi {
  if (item.imageUrl?.trim()) return "panel";
  return item.siteMenuId && siteGorseli ? "site" : null;
}
