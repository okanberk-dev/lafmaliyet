/**
 * Derin bağlantı: AsilPOS'un (kasa ve AsilPOS Uzaktan) "Asil yönetim panelinde aç" bağlantısı (menü yönetimi M-A4'ün
 * kalanı, panelin A3 adımı = M-A3). Kasa ürün satırından panelin Ürünler sayfasını bir sorguyla açar; panel sorguyu
 * okuyup ürünün kartına götürür:
 *
 * - `?kalem=<kalem kimliği>`: panelden gelen ürün (`PosMenuItem.id` = `sale_items.id`, kasadaki `extId`);
 * - `?site=<site kimliği>`: siteden gelen ya da siteye bağlı ürün (laffogato.net kalemi, `mnu-0123`);
 * - `?sube=<şube kimliği>`: bağlantıyı açan kasanın şubesi (panelin şube seçicisi bunu çereze benimser).
 *
 * Sözleşme kasa deposundaki `shared/urun-kaynagi.ts › panelUrunAdresi` ile aynıdır (kasa `kalem`'i önce dener, yoksa
 * `site`, ikisi de yoksa bağlantı yok; `sube` yalnız varsa eklenir); `urunBaglantisiUret` onun panel tarafı karşılığıdır
 * ve tests/urun-baglantisi.test.ts kasanın ürettiği adreslerle aynı çıktıyı sınar. Eski kasa ve eski Uzaktan bu
 * sorguları zaten gönderir: panel yalnız okur, sorguyu tanımayan kasa değişmez. Saf modül (veritabanı yok).
 */

import { BRANCH_ID_PATTERN } from "./branches";

/** Bağlantının açıldığı sayfa */
export const URUN_BAGLANTISI_YOLU = "/panel/urunler";
/** Site kalemlerinin paneldeki eşleme sayfası (bağlı panel ürünü yoksa bağlantı buraya düşer) */
export const SITE_MENUSU_YOLU = "/panel/urunler/site";

export interface UrunBaglantisi {
  /** Panelin kalem kimliği (pozitif tam sayı, metin) */
  kalem: string | null;
  /** laffogato.net kalem kimliği */
  site: string | null;
  /** Şube kimliği */
  sube: string | null;
}

/** Kalem kimliği: `sale_items.id` (serial; en çok 9 hane: veritabanında `integer`), baştaki sıfır yok */
const KALEM = /^[1-9][0-9]{0,8}$/;
/** Site kalem kimliği (mnu-0123); sitenin kimlik kuralından geniş, yalnız güvenli karakterler */
const SITE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

type Sorgu = Record<string, string | string[] | undefined> | URLSearchParams;

function deger(sp: Sorgu, ad: string): string | null {
  const v = sp instanceof URLSearchParams ? sp.get(ad) : sp[ad];
  const ilk = Array.isArray(v) ? v[0] : v;
  return typeof ilk === "string" && ilk.trim() ? ilk.trim() : null;
}

/** Sorgudan bağlantıyı okur; biçimi tutmayan değer yok sayılır (null). Birden çok değerde ilki geçer */
export function urunBaglantisiOku(sp: Sorgu): UrunBaglantisi {
  const kalem = deger(sp, "kalem");
  const site = deger(sp, "site");
  const sube = deger(sp, "sube");
  return {
    kalem: kalem !== null && KALEM.test(kalem) ? kalem : null,
    site: site !== null && SITE.test(site) ? site : null,
    sube: sube !== null && BRANCH_ID_PATTERN.test(sube) ? sube : null,
  };
}

/** Bağlantıda ürünü gösteren bir değer var mı (şube tek başına ürün göstermez) */
export function urunBaglantisiVarMi(b: UrunBaglantisi): boolean {
  return b.kalem !== null || b.site !== null;
}

/**
 * Ürünün panel adresi (kasanın `panelUrunAdresi`'sinin karşılığı): panelden gelen ürün `kalem`, siteden gelen `site`
 * ile; ikisi de yoksa null. `kok` panelin kökeni (boşsa göreli adres). Şube yalnız varsa eklenir
 */
export function urunBaglantisiUret(p: { kalem?: string | number | null; site?: string | null; sube?: string | null }, kok = ""): string | null {
  const url = new URLSearchParams();
  if (p.kalem !== null && p.kalem !== undefined && KALEM.test(String(p.kalem))) url.set("kalem", String(p.kalem));
  else if (p.site && SITE.test(p.site)) url.set("site", p.site);
  else return null;
  if (p.sube && BRANCH_ID_PATTERN.test(p.sube)) url.set("sube", p.sube);
  return `${kok.replace(/\/+$/, "")}${URUN_BAGLANTISI_YOLU}?${url.toString()}`;
}

/** Hedef çözümünün satırı: panel ürünü (bir kalemin en çok iki boyu olur) */
export interface BaglantiUrunu {
  id: number;
  saleItemId: number | null;
  siteMenuId: string | null;
  siteMenuSlot: "M" | "L" | null;
  /** Ürünün boyu (siteye bağlı olmayan kalemde slot yoktur; boy belirler) */
  size: "M" | "L" | "Tek";
}

export type UrunBaglantisiHedefi =
  /** Ürünün kartı */
  | { tur: "kart"; urunId: number; href: string }
  /** Site kalemi, bağlı panel ürünü yok: Site menüsü eşleme sayfası */
  | { tur: "site-menusu"; href: string }
  /** Kalem ya da ürün panelde yok: Ürünler listesi kalır, kısa not çıkar */
  | { tur: "bulunamadi" }
  /** Bağlantıda ürün yok: sayfa bugünkü gibi */
  | { tur: "yok" };

/** Satırın M tarafında olup olmadığı: site slotu varsa o, yoksa boy (L değilse M ya da Tek; src/lib/menu/sale-items.ts ile aynı kural) */
const mTarafi = (u: BaglantiUrunu): boolean => (u.siteMenuSlot ?? (u.size === "L" ? "L" : "M")) === "M";

/** Kalemin kartta açılacak satırı: M (ya da Tek) boyu önce, yoksa en küçük kimlik */
function birinciSatir(rows: readonly BaglantiUrunu[]): BaglantiUrunu | null {
  return [...rows].sort((a, b) => Number(mTarafi(b)) - Number(mTarafi(a)) || a.id - b.id)[0] ?? null;
}

const sorguEki = (sube: string | null) => (sube ? `?sube=${encodeURIComponent(sube)}` : "");

/**
 * Bağlantının nereye gideceği. `urunler`: bağlantıdaki kalemin ya da site kaleminin panel satırları (sunucu okur;
 * `kalem` önce, yoksa `site`; kasa ikisini birden göndermez). Şube kimliği hedefe taşınır: panelin seçicisi kartta
 * çereze benimser
 */
export function urunBaglantisiHedefi(b: UrunBaglantisi, urunler: readonly BaglantiUrunu[]): UrunBaglantisiHedefi {
  if (!urunBaglantisiVarMi(b)) return { tur: "yok" };
  const eslesen =
    b.kalem !== null
      ? urunler.filter((u) => u.saleItemId !== null && String(u.saleItemId) === b.kalem)
      : urunler.filter((u) => u.siteMenuId !== null && u.siteMenuId === b.site);
  const satir = birinciSatir(eslesen);
  if (satir) return { tur: "kart", urunId: satir.id, href: `${URUN_BAGLANTISI_YOLU}/${satir.id}${sorguEki(b.sube)}` };
  // Panelde karşılığı olmayan site kalemi: eşleme sayfası (kalem kimliği panelde yoksa liste ve not)
  if (b.kalem === null) return { tur: "site-menusu", href: `${SITE_MENUSU_YOLU}${sorguEki(b.sube)}` };
  return { tur: "bulunamadi" };
}
