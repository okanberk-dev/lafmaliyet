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

export const MAGAZA_YOLU = "/panel/magaza";
export const MAGAZA_SAYIM_YOLU = "/panel/magaza/sayim";
/** Mal kabul ve stok çıkışı ekranları (KP-49) */
export const MAGAZA_MAL_KABUL_YOLU = "/panel/magaza/mal-kabul";
export const MAGAZA_STOK_CIKISI_YOLU = "/panel/magaza/stok-cikisi";
/** Ürünler (katalog.yonet) ve Ürün bul (katalog.yonet ya da stok.say; KP-23) */
export const MAGAZA_URUNLER_YOLU = "/panel/magaza/urunler";
export const MAGAZA_URUN_BUL_YOLU = "/panel/magaza/urun-bul";
/** Ürünleri toplu içe aktarma (KP-21; katalog.yonet): menüye ve palete girmez, Ürünler'in başlığından açılır */
export const MAGAZA_ICE_AKTAR_YOLU = "/panel/magaza/urunler/ice-aktar";
/** Stok özeti (KP-24a; stok.onay): kasanın son bildirdiği kalan, tükenen ve eksiye düşen; para değeri yalnız yöneticide */
export const MAGAZA_STOK_YOLU = "/panel/magaza/stok";

/**
 * Dosyadan açılış sayımı (KP-48c; stok.onay): menüye, palete, Yardım'a ve asistana girmez; açılış sayımının ekranından
 * ("Load counts from a file") açılır
 */
export function sayimDosyaYolu(belgeId: number): string {
  return `${MAGAZA_SAYIM_YOLU}/${belgeId}/dosya`;
}

/** Ürünün Ürünler'deki sayfası */
export function urunYolu(id: number): string {
  return `${MAGAZA_URUNLER_YOLU}/${id}`;
}

/** Fiş türünün ekran yolu */
export function fisYolu(tur: "mal_kabul" | "cikis"): string {
  return tur === "mal_kabul" ? MAGAZA_MAL_KABUL_YOLU : MAGAZA_STOK_CIKISI_YOLU;
}

/** Belgenin ekran yolu (türüne göre; tür bilinmiyorsa sayım) */
export function belgeYolu(tur: string | null | undefined, id: number): string {
  return `${tur === "mal_kabul" || tur === "cikis" ? fisYolu(tur) : MAGAZA_SAYIM_YOLU}/${id}`;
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
