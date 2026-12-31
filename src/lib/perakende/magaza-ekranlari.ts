/**
 * Mağaza ekranlarının menü kuralı (KP-48a; docs/MAGAZA-STOK.md › Telefonun sayım ekranları). Mağaza sayımı (`/panel/magaza`
 * altı) yalnız tek perakende şubesi seçiliyken ve o şubede stok özelliği açıkken menüde (kenar çubuğu, çekmece, alt menü)
 * görünür. "Tümü"de, online kanalda, kafe şubesinde (Tuzla, Marina) ve tipi bilinmeyen kapsamda görünmez: kafenin menüsü,
 * Yardım ve asistanın ekran listesi bugünkü gibi kalır (tests/stok-belgesi-sabit-db.test.ts). Yardım'ın ve asistanın ekran
 * listesi NAV_GROUPS'tan kurulur ve mağaza ekranını hiç taşımaz (tests/magaza-sayim.test.ts › palet). Komut paleti mağaza
 * ekranlarını (Sayım, Mal kabul, Stok çıkışı; KP-49; Ürünler, Ürün bul; KP-23; Stok özeti; KP-24a) ayrı listeden (nav.ts MAGAZA_PALETI) screenFeatureOn kapısıyla ekler:
 * kafede ve "Tümü"de kapı kapalıdır, kafe paleti aynı kalır (tests/is-turu-ekranlari.test.ts › sabit).
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import type { BranchFeature } from "../branch-features";
import { isTuruOf, type SubeTipi } from "../sube-tipi";
import { fisTuruMu, type FisTuru } from "./mal-kabul";

export const MAGAZA_YOLU = "/panel/magaza";
export const MAGAZA_SAYIM_YOLU = "/panel/magaza/sayim";
/** Mal kabul ve stok çıkışı ekranları (KP-49) */
export const MAGAZA_MAL_KABUL_YOLU = "/panel/magaza/mal-kabul";
export const MAGAZA_STOK_CIKISI_YOLU = "/panel/magaza/stok-cikisi";
/** Ürünler (katalog.yonet) ve Ürün bul (katalog.yonet ya da stok.say; KP-23) */
export const MAGAZA_URUNLER_YOLU = "/panel/magaza/urunler";
export const MAGAZA_URUN_BUL_YOLU = "/panel/magaza/urun-bul";
/** Etiketler (KP-52; katalog.yonet): yalnız Raf ve ürün etiketi özelliği açıkken */
export const MAGAZA_ETIKET_YOLU = "/panel/magaza/etiket";
/** Ürünleri toplu içe aktarma (KP-21; katalog.yonet): menüye ve palete girmez, Ürünler'in başlığından açılır */
export const MAGAZA_ICE_AKTAR_YOLU = "/panel/magaza/urunler/ice-aktar";
/** Stok özeti (KP-24a; stok.onay): kasanın son bildirdiği kalan, tükenen ve eksiye düşen; para değeri yalnız yöneticide */
export const MAGAZA_STOK_YOLU = "/panel/magaza/stok";
/** Stok özeti'nin az kalan süzgeci (stokOzetiAdresi'nin adresi): Bugün'ün, zilin ve sabah e-postasının bağlantısı */
export const MAGAZA_AZ_KALAN_YOLU = `${MAGAZA_STOK_YOLU}?durum=az`;
/** Mağaza'da eksiye düşen ürünler (stokOzetiAdresi'nin adresi): Bugün'ün mağaza kartının bağlantısı */
export const MAGAZA_EKSI_YOLU = `${MAGAZA_STOK_YOLU}?durum=eksi&yer=magaza`;
/** İç depolar (stok.onay) ve depo transferi (stok.say): yalnız İç depolar özelliği açıkken (docs/MAGAZA-STOK.md › İç depolar) */
export const MAGAZA_DEPOLAR_YOLU = "/panel/magaza/depolar";
export const MAGAZA_DEPO_TRANSFERI_YOLU = "/panel/magaza/depo-transferi";
/** Bölümler arası taşıma (stok.say): menüde ve palette yok; depo transferi, Ürün bul, Stok özeti ve deponun bölümlerinden açılır */
export const MAGAZA_BOLUMLER_ARASI_YOLU = "/panel/magaza/bolumler-arasi";
/** Bölümler (stok.onay): Mağaza'nın ve iç depoların bölümleri tek ekranda, üç boyutlu görünümle; yer `?yer=<depo>` */
export const MAGAZA_BOLUMLER_YOLU = "/panel/magaza/bolumler";

/**
 * Dosyadan açılış sayımı (KP-48c; stok.onay): menüye, palete, Yardım'a ve asistana girmez; açılış sayımının ekranından
 * ("Load counts from a file") açılır
 */
export function sayimDosyaYolu(belgeId: number): string {
  return `${MAGAZA_SAYIM_YOLU}/${belgeId}/dosya`;
}

/** Önceki sayımları toplama (stok.onay), yerin (null: Mağaza; verilmezse sayımı olan ilk yer); sayım listesinden açılır */
export function sayimToplaYolu(yer?: number | null): string {
  return `${MAGAZA_SAYIM_YOLU}/topla${yer === undefined ? "" : `?yer=${yer ?? "magaza"}`}`;
}

/** Mal kabule dosyadan ekleme ekranı: okutma ekranının "Dosyadan ekle" bağlantısıyla açılır (menüde ve palette yok) */
export function malKabulDosyaYolu(belgeId: number): string {
  return `${MAGAZA_MAL_KABUL_YOLU}/${belgeId}/dosya`;
}

/** Sayım aç formu, yerin (null: Mağaza) bu bölümü seçili ("Bu bölümü say") */
export function bolumSayimiYolu(yer: number | null, bolum: number): string {
  return `${MAGAZA_SAYIM_YOLU}/yeni?depo=${yer ?? "magaza"}&bolum=${bolum}`;
}

/** Açık sayım varken yenisi istendi: açık sayımın sayfası hangi adımın beklendiğini söyler */
export function acikSayimYolu(id: number): string {
  return `${MAGAZA_SAYIM_YOLU}/${id}?yeni=1`;
}

/** Bölümler ekranı, yerin (null: Mağaza); `bolum` seçili açılır ("yok": bölümü olmayan mal) */
export function bolumlerYolu(yer: number | null, bolum?: number | "yok"): string {
  const u = new URLSearchParams();
  if (yer !== null) u.set("yer", String(yer));
  if (bolum !== undefined) u.set("bolum", String(bolum));
  const q = u.toString();
  return q ? `${MAGAZA_BOLUMLER_YOLU}?${q}` : MAGAZA_BOLUMLER_YOLU;
}

/** Hedefi (depo ve bölümü) dolu depo transferi formu: ürün satış alanındaysa bölümler arası taşımadan açılır */
export function transferAcmaYolu(hedefDepo: number, bolum?: number): string {
  return `${MAGAZA_DEPO_TRANSFERI_YOLU}/yeni?hedefDepo=${hedefDepo}${bolum === undefined ? "" : `&bolum=${bolum}`}`;
}

/** Ürünün Ürünler'deki sayfası */
export function urunYolu(id: number): string {
  return `${MAGAZA_URUNLER_YOLU}/${id}`;
}

/** Bilinmeyen kodla yeni ürün formu (barkod dolu; katalog.yonet) */
export function yeniUrunYolu(barkod: string): string {
  return `${MAGAZA_URUNLER_YOLU}/yeni?barkod=${encodeURIComponent(barkod)}`;
}

/** Fiş türünün ekran yolu */
export function fisYolu(tur: FisTuru): string {
  switch (tur) {
    case "mal_kabul":
      return MAGAZA_MAL_KABUL_YOLU;
    case "cikis":
      return MAGAZA_STOK_CIKISI_YOLU;
    case "transfer":
      return MAGAZA_DEPO_TRANSFERI_YOLU;
    default: {
      const yok: never = tur;
      return yok;
    }
  }
}

/** Belgenin ekran yolu (türüne göre; tür bilinmiyorsa sayım) */
export function belgeYolu(tur: string | null | undefined, id: number): string {
  return `${fisTuruMu(tur) ? fisYolu(tur) : MAGAZA_SAYIM_YOLU}/${id}`;
}

/** Adres mağaza ekranı mı (`/panel/magaza` ya da altı) */
export function magazaEkraniMi(href: string): boolean {
  const path = href.split(/[?#]/)[0];
  return path === MAGAZA_YOLU || path.startsWith(`${MAGAZA_YOLU}/`);
}

/** Mağaza ekranı seçili kapsamda açık mı: tek perakende şubesi ve stok özelliği açık. Tip ya da özellik bilinmiyorsa kapalı */
export function magazaEkraniAcik(features: readonly BranchFeature[] | null | undefined, tip: SubeTipi | null | undefined): boolean {
  return !!tip && isTuruOf(tip.businessType) === "perakende" && !!features?.includes("stok");
}

/** Depo ekranı mı: Depolar, Depo transferi ya da Bölümler arası taşıma (ve altları) */
export function depoEkraniMi(href: string): boolean {
  const path = href.split(/[?#]/)[0];
  return [MAGAZA_DEPOLAR_YOLU, MAGAZA_DEPO_TRANSFERI_YOLU, MAGAZA_BOLUMLER_ARASI_YOLU].some((y) => path === y || path.startsWith(`${y}/`));
}

/** Depo ekranı seçili kapsamda açık mı: mağaza ekranı açık ve İç depolar özelliği açık */
export function depoEkraniAcik(features: readonly BranchFeature[] | null | undefined, tip: SubeTipi | null | undefined): boolean {
  return magazaEkraniAcik(features, tip) && !!features?.includes("icdepo");
}

/** Mağaza ekranı, istediği özellikle birlikte seçili kapsamda açık mı: depo ekranları İç depolar'ı, Etiketler etiket özelliğini ister */
export function magazaEkraniGorunur(href: string, features: readonly BranchFeature[] | null | undefined, tip: SubeTipi | null | undefined): boolean {
  if (depoEkraniMi(href)) return depoEkraniAcik(features, tip);
  return magazaEkraniAcik(features, tip) && (href.split(/[?#]/)[0] !== MAGAZA_ETIKET_YOLU || !!features?.includes("etiket"));
}
