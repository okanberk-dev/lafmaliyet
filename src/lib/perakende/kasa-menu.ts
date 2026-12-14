import { createHash } from "node:crypto";

import { PERAKENDE_KALEM_ONEKI, type PosMenuCategory, type PosMenuContent, type PosMenuItem } from "@/lib/menu/pos-menu";
import { ulkeOf } from "@/lib/sube-tipi";

import { KATEGORI_AYRACI, type UrunNiteligi } from "./katalog";

/**
 * Menü ucunda mağaza kalemi (KP-22), saf kural: perakende kataloğunun satırından kasaya giden kalem ve
 * kategori. Okuma src/server/perakende/kasa-menu.ts'te, uç src/server/asilpos/menu.ts'te (yalnız mağaza şubesinde).
 * Belge docs/ASILPOS.md › Kasanın menü ucu › Mağaza kalemi; alanların kasadaki karşılığı AsilPOS deposu
 * docs/03-ENTEGRASYON.md §4i ve §4j.
 *
 * Kararlar:
 * - Kimlik `r<ürün kimliği>`: kafenin kalem kimliklerinden ayrı ad alanı. Kalemler kimlik sırasıyla (sayfalama için).
 * - KDV, ürünün vergi kodunun oranı (boşsa şubenin ülkesinin varsayılan kodu): Kenya'da B %16, C %0, A muaf (%0). Kodlu
 *   vergi kullanmayan ülkede (Türkiye) vergi kodu yoktur; mağaza kalemi Türkiye'nin genel oranıyla (%20) gider.
 * - Kategori, kategori yolunun kararlı özetinden bir anahtar (`rk-<16 hane>`); adı yolun kendisi (kasanın sınırı 60 harf:
 *   uzun yolun baştaki seviyeleri "…" olur). Kategorisiz ürün tek bir "Diğer" / "Other" kategorisine düşer.
 * - Menüde mi: satışta ve arşivde değil. Arşivlenen ya da satış dışına alınan ürün `onMenu: false` ile iner (kasa ürünü
 *   silmez, satıştan kaldırır); arşivden dönen yeniden `true`.
 * - Fiyatı 0 olan ürün gönderilmez (kasa sıfır fiyatlı kalemi atlar); nedeniyle döner, okuma günlüğe yazar.
 * - Mağaza alanları (barkod, stok kodu, grup, nitelikler, birim, vergi kodu, liste fiyatı) yalnız doluyken yazılır. KRA
 *   alanları gitmez (eTIMS dalgası). Alış maliyeti bu dosyaya hiç girmez: girdi türünde yok.
 */

/** Kodlu vergi kullanmayan ülkede (Türkiye) mağaza kaleminin KDV'si: genel oran */
export const PERAKENDE_GENEL_KDV = 20;
/** Kasanın kategori adı sınırı (60 harf) */
export const KASA_KATEGORI_ADI_EN_COK = 60;
/** Kasanın kalem adı sınırı (120 harf) */
export const KASA_KALEM_ADI_EN_COK = 120;
/** Kategorisiz ürünlerin kategorisinin anahtarı */
export const KATEGORISIZ_ANAHTAR = "rk-0";

/** Katalog satırının kasaya giden alanları (alış maliyeti ve KRA alanları bilerek yok) */
export interface PerakendeKasaSatiri {
  id: number;
  ad: string;
  barkod: string | null;
  sku: string | null;
  grupKodu: string | null;
  nitelikler: readonly UrunNiteligi[] | null;
  kategoriYolu: string | null;
  satisBirimi: string;
  fiyat: number;
  listeFiyati: number | null;
  vergiKodu: string | null;
  aktif: boolean;
  arsivde: boolean;
  rev: number;
  updatedAt: string | null;
}

/** Kasaya gönderilmeyen ürün ve nedeni (günlük için) */
export interface AtlananPerakendeKalemi {
  id: number;
  neden: "fiyat_sifir" | "vergi_kodu";
}

/** Mağaza kaleminin kimliği: `r<ürün kimliği>` */
export function perakendeKalemKimligi(id: number): string {
  return `${PERAKENDE_KALEM_ONEKI}${id}`;
}

/**
 * Ürünün KDV'si ve vergi kodu: kodlu vergili ülkede ürünün kodu (boşsa varsayılan) ve onun oranı; kod ülkenin listesinde
 * yoksa null (ürün gönderilmez). Kodlu vergi yoksa genel oran, kod yok
 */
export function perakendeKdv(vergiKodu: string | null, ulke: string | null): { kdv: number; taxCode: string | null } | null {
  const vergi = ulkeOf(ulke).vergi;
  if (!vergi) return { kdv: PERAKENDE_GENEL_KDV, taxCode: null };
  const kod = vergiKodu ?? vergi.varsayilan;
  const k = vergi.kodlar.find((x) => x.kod === kod);
  return k ? { kdv: k.oran, taxCode: k.kod } : null;
}

/** Kategori yolunun kararlı anahtarı: yolun özetinden `rk-<16 onaltılık hane>` (kasanın anahtar kuralına uyar) */
export function perakendeKategoriAnahtari(yol: string | null): string {
  if (!yol) return KATEGORISIZ_ANAHTAR;
  return `rk-${createHash("sha256").update(yol).digest("hex").slice(0, 16)}`;
}

/**
 * Kategorinin kasadaki adı: yolun kendisi; 60 harfi aşan yolun baştaki seviyeleri "…" olur ("… > Bed Linen > Duvet
 * Covers"); tek seviye bile sığmıyorsa sonu kesilir
 */
export function perakendeKategoriAdi(yol: string): string {
  if (yol.length <= KASA_KATEGORI_ADI_EN_COK) return yol;
  const seviyeler = yol.split(KATEGORI_AYRACI);
  const bas = `…${KATEGORI_AYRACI}`;
  let ad = seviyeler[seviyeler.length - 1];
  for (let i = seviyeler.length - 2; i >= 0; i--) {
    const aday = `${seviyeler[i]}${KATEGORI_AYRACI}${ad}`;
    if (bas.length + aday.length > KASA_KATEGORI_ADI_EN_COK) break;
    ad = aday;
  }
  const tam = `${bas}${ad}`;
  return tam.length <= KASA_KATEGORI_ADI_EN_COK ? tam : `${ad.slice(0, KASA_KATEGORI_ADI_EN_COK - 1).trimEnd()}…`;
}

/** Kategorisiz ürünlerin kategorisinin adı: şubenin dilinde */
export function kategorisizAdi(dil: string | null): string {
  return dil === "en" ? "Other" : "Diğer";
}

/**
 * Şubenin kataloğundan menü ucunun içeriği. Kalemler kimlik sırasıyla; kategoriler yollarının sırasıyla (kategorisiz en
 * sonda). Yalnız gönderilen kalemlerin kategorileri listede
 */
export function perakendeMenuIcerigi(
  satirlar: readonly PerakendeKasaSatiri[],
  sube: { country: string | null; locale: string | null },
): { content: PosMenuContent; atlanan: AtlananPerakendeKalemi[] } {
  const items: PosMenuItem[] = [];
  const atlanan: AtlananPerakendeKalemi[] = [];
  const yollar = new Map<string, string | null>();
  for (const r of [...satirlar].sort((a, b) => a.id - b.id)) {
    if (!(r.fiyat > 0)) {
      atlanan.push({ id: r.id, neden: "fiyat_sifir" });
      continue;
    }
    const vergi = perakendeKdv(r.vergiKodu, sube.country);
    if (!vergi) {
      atlanan.push({ id: r.id, neden: "vergi_kodu" });
      continue;
    }
    const category = perakendeKategoriAnahtari(r.kategoriYolu);
    if (!yollar.has(category)) yollar.set(category, r.kategoriYolu || null);
    const nitelikler = Array.isArray(r.nitelikler) ? r.nitelikler.map((n) => ({ name: n.name, value: n.value })) : [];
    items.push({
      id: perakendeKalemKimligi(r.id),
      rev: r.rev,
      name: r.ad.trim().slice(0, KASA_KALEM_ADI_EN_COK),
      category,
      kdv: vergi.kdv,
      priceMinor: r.fiyat,
      priceMinorL: 0,
      onMenu: r.aktif && !r.arsivde,
      sort: 0,
      image: null,
      siteMenuId: null,
      updatedAt: r.updatedAt,
      ...(r.barkod ? { barcode: r.barkod } : {}),
      ...(r.sku ? { sku: r.sku } : {}),
      ...(r.grupKodu ? { grup: r.grupKodu } : {}),
      ...(nitelikler.length ? { nitelikler } : {}),
      ...(r.satisBirimi ? { birim: r.satisBirimi } : {}),
      ...(vergi.taxCode ? { taxCode: vergi.taxCode } : {}),
      ...(r.listeFiyati != null ? { listPriceMinor: r.listeFiyati } : {}),
    });
  }
  const adli = [...yollar].filter((x): x is [string, string] => x[1] !== null).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const categories: PosMenuCategory[] = adli.map(([key, yol], i) => ({ key, name: perakendeKategoriAdi(yol), sort: i + 1 }));
  if (yollar.has(KATEGORISIZ_ANAHTAR)) categories.push({ key: KATEGORISIZ_ANAHTAR, name: kategorisizAdi(sube.locale), sort: 9999 });
  return { content: { categories, items, perakende: true }, atlanan };
}
