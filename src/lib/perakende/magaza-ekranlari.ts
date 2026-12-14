/**
 * Mağaza ekranlarının menü kuralı (KP-48a; docs/MAGAZA-STOK.md › Telefonun sayım ekranları). Mağaza sayımı (`/panel/magaza`
 * altı) yalnız tek perakende şubesi seçiliyken ve o şubede stok özelliği açıkken menüde (kenar çubuğu, çekmece, alt menü)
 * görünür. "Tümü"de, online kanalda, kafe şubesinde (Tuzla, Marina) ve tipi bilinmeyen kapsamda görünmez: kafenin menüsü,
 * Yardım ve asistanın ekran listesi bugünkü gibi kalır (tests/stok-belgesi-sabit-db.test.ts). Komut paleti ve Yardım'ın ekran
 * listesi NAV_GROUPS'tan kurulur ve mağaza ekranını hiç taşımaz (tests/magaza-sayim.test.ts › palet): paletin Sayım'ı
 * göstermesi ayrı iştir ve kafe paletinin aynı kalması için screenFeatureOn kapısıyla eklenir.
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import type { BranchFeature } from "../branch-features";
import { isTuruOf, type SubeTipi } from "../sube-tipi";

export const MAGAZA_YOLU = "/panel/magaza";
export const MAGAZA_SAYIM_YOLU = "/panel/magaza/sayim";

/** Adres mağaza ekranı mı (`/panel/magaza` ya da altı) */
export function magazaEkraniMi(href: string): boolean {
  const path = href.split(/[?#]/)[0];
  return path === MAGAZA_YOLU || path.startsWith(`${MAGAZA_YOLU}/`);
}

/** Mağaza ekranı seçili kapsamda açık mı: tek perakende şubesi ve stok özelliği açık. Tip ya da özellik bilinmiyorsa kapalı */
export function magazaEkraniAcik(features: readonly BranchFeature[] | null | undefined, tip: SubeTipi | null | undefined): boolean {
  return !!tip && isTuruOf(tip.businessType) === "perakende" && !!features?.includes("stok");
}
