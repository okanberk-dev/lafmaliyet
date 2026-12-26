import { createHash } from "node:crypto";

import { PERAKENDE_KALEM_ONEKI, type PosMenuCategory, type PosMenuContent, type PosMenuItem } from "@/lib/menu/pos-menu";
import { KATEGORI_AYRACI, type UrunNiteligi } from "./katalog";
import { gecerliKdvKodu, kdvOrani, magazaVergisi } from "./vergi";

/**
 * Menü ucunda mağaza kalemi (KP-22), saf kural: perakende kataloğunun satırından kasaya giden kalem ve
 * kategori. Okuma src/server/perakende/kasa-menu.ts'te, uç src/server/asilpos/menu.ts'te (yalnız mağaza şubesinde).
 * Belge docs/ASILPOS.md › Kasanın menü ucu › Mağaza kalemi; alanların kasadaki karşılığı AsilPOS deposu
 * docs/03-ENTEGRASYON.md §4i ve §4j.
 *
 * Kararlar:
 * - Kimlik `r<ürün kimliği>`: kafenin kalem kimliklerinden ayrı ad alanı. Kalemler kimlik sırasıyla (sayfalama için).
 * - KDV (sahibin kararı, 14 Aralık 2026; docs/PERAKENDE-KATALOG.md §7.1): ürünün kendi kodu; boşsa mağazanın seçtiği
 *   varsayılan (şube ayarı `magaza.kdv`); o da yoksa ülkenin varsayılanı. Tablo src/lib/perakende/vergi.ts'te (yalnız panelin).
 *   Kenya: B %16, C %0, A muaf (%0); seçilmemişse B; kalemde `kdv` ve `taxCode`. Türkiye: "20", "10", "1", "0" (oranın
 *   kendisi); kalemde yalnız `kdv`, `taxCode` gitmez. Türkiye'de ülkenin varsayılanı yok: mağaza oran seçmeden ve ürünün
 *   kendi oranı yokken oran tahmin edilmez, ürün `kdv_yok` nedeniyle gönderilmez.
 * - Kategori, kategori yolunun kararlı özetinden bir anahtar (`rk-<16 hane>`); adı yolun kendisi (kasanın sınırı 60 harf:
 *   uzun yolun baştaki seviyeleri "…" olur). Kategorisiz ürün tek bir "Diğer" / "Other" kategorisine düşer.
 * - Menüde mi: satışta ve arşivde değil. Arşivlenen ya da satış dışına alınan ürün `onMenu: false` ile iner (kasa ürünü
 *   silmez, satıştan kaldırır); arşivden dönen yeniden `true`.
 * - Fiyatı 0 olan, vergi kodu tanınmayan ve KDV'si belirsiz ürün gönderilmez; nedeniyle döner, okuma günlüğe yazar.
 * - Mağaza alanları (barkod, stok kodu, grup, nitelikler, birim, vergi kodu, liste fiyatı) yalnız doluyken yazılır; vergi
 *   kodu yalnız kodlu vergili ülkede (Kenya). KRA
 *   alanları gitmez (eTIMS dalgası).
 * - Az kalan eşiği (`azEsigi`): ürününki (0 da), yoksa mağazanın seçtiği; ikisi de yoksa alan yok (panelin varsayılanı
 *   kasanınkiyle aynı sayı; az-kalan.ts). Eşiği değiştiren yazım ürünün `rev`'ini artırmaz ama menü işaretini oynatır.
 *   Alış maliyeti bu dosyaya hiç girmez: girdi türünde yok.
 * - Son bilinen yer (`raf`; raf-yeri.ts kasaRafMetni): bitmiş metin olarak gelir, bilinmiyorsa alan yok. Eşik gibi ürünün
 *   `rev`'ini artırmaz ama menü işaretini oynatır.
 */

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
  /** Ürünün kendi az kalan eşiği (0: hiç az kalan sayılmaz); null ya da yoksa mağazanınki geçer */
  azEsigi?: number | null;
  /** Son bilinen yerin kasaya giden metni; bilinmiyorsa null ya da yok */
  raf?: string | null;
}

/** Kasaya gönderilmeyen ürün ve nedeni (günlük için) */
export interface AtlananPerakendeKalemi {
  id: number;
  /**
   * `fiyat_sifir`: fiyatı 0; `vergi_kodu`: kod ülkenin listesinde yok; `kdv_yok`: oranın kaynağı yok (Türkiye'de mağaza
   * oran seçmemiş, ürünün de kendi oranı yok)
   */
  neden: "fiyat_sifir" | "vergi_kodu" | "kdv_yok";
}

/** Mağaza kaleminin kimliği: `r<ürün kimliği>` */
export function perakendeKalemKimligi(id: number): string {
  return `${PERAKENDE_KALEM_ONEKI}${id}`;
}

/**
 * Ürünün KDV'si ve vergi kodu: ürünün kodu, boşsa mağazanın geçerli varsayılanı (`subeVarsayilani`; tabloda olmayan kayıt
 * yok sayılır), o da yoksa ülkenin varsayılanı (Kenya B). Gönderilmeyecekse neden: kod ülkenin tablosunda yoksa
 * `vergi_kodu`; kullanılacak kod yoksa (Türkiye'de oran seçilmemiş) `kdv_yok`: oran tahmin edilmez. `taxCode` yalnız kodlu
 * vergili ülkede (Kenya) döner
 */
export function perakendeKdv(
  vergiKodu: string | null,
  ulke: string | null,
  subeVarsayilani: string | null = null,
): { ok: true; kdv: number; taxCode?: string } | { ok: false; neden: "vergi_kodu" | "kdv_yok" } {
  const kod = gecerliKdvKodu(vergiKodu, ulke, subeVarsayilani);
  if (kod == null) return { ok: false, neden: "kdv_yok" };
  const k = kdvOrani(kod, ulke);
  if (!k) return { ok: false, neden: "vergi_kodu" };
  return magazaVergisi(ulke).kodGider ? { ok: true, kdv: k.oran, taxCode: k.kod } : { ok: true, kdv: k.oran };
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
 * sonda). Yalnız gönderilen kalemlerin kategorileri listede. `vergiVarsayilani`: mağazanın seçtiği varsayılan KDV kodu
 * (şube ayarı `magaza.kdv`; seçilmemişse null). `azVarsayilan`: mağazanın seçtiği az kalan eşiği (seçilmemişse null)
 */
export function perakendeMenuIcerigi(
  satirlar: readonly PerakendeKasaSatiri[],
  sube: { country: string | null; locale: string | null; vergiVarsayilani?: string | null; azVarsayilan?: number | null },
): { content: PosMenuContent; atlanan: AtlananPerakendeKalemi[] } {
  const items: PosMenuItem[] = [];
  const atlanan: AtlananPerakendeKalemi[] = [];
  const yollar = new Map<string, string | null>();
  for (const r of [...satirlar].sort((a, b) => a.id - b.id)) {
    if (!(r.fiyat > 0)) {
      atlanan.push({ id: r.id, neden: "fiyat_sifir" });
      continue;
    }
    const vergi = perakendeKdv(r.vergiKodu, sube.country, sube.vergiVarsayilani ?? null);
    if (!vergi.ok) {
      atlanan.push({ id: r.id, neden: vergi.neden });
      continue;
    }
    const category = perakendeKategoriAnahtari(r.kategoriYolu);
    if (!yollar.has(category)) yollar.set(category, r.kategoriYolu || null);
    const nitelikler = Array.isArray(r.nitelikler) ? r.nitelikler.map((n) => ({ name: n.name, value: n.value })) : [];
    const azEsigi = r.azEsigi ?? sube.azVarsayilan;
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
      ...(azEsigi != null ? { azEsigi } : {}),
      ...(r.raf ? { raf: r.raf } : {}),
    });
  }
  const adli = [...yollar].filter((x): x is [string, string] => x[1] !== null).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const categories: PosMenuCategory[] = adli.map(([key, yol], i) => ({ key, name: perakendeKategoriAdi(yol), sort: i + 1 }));
  if (yollar.has(KATEGORISIZ_ANAHTAR)) categories.push({ key: KATEGORISIZ_ANAHTAR, name: kategorisizAdi(sube.locale), sort: 9999 });
  return { content: { categories, items }, atlanan };
}
