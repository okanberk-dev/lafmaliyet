/**
 * Okuyucu katmanı hangi şubede etkin (KP-47a; docs/BARKOD.md › Yalnız perakende şubede): yalnız iş türü perakende olan
 * ve barkod, sayım ya da mal kabul özelliklerinden biri açık fiziksel şubede. Kafe şubesinde (Tuzla, Marina), online
 * kanalda, pasif şubede ve "Tümü"de etkin değildir; kanca etkin değilken hiçbir dinleyici kurmaz.
 *
 * Saf: DOM'a ve Next'e bağlı değil; tests/barkod-okuyucu.test.ts doğrudan çalıştırır.
 */

import { ALL_BRANCHES, type BranchScope } from "../branches";
import { type BranchFeature, hasFeature } from "../branch-features";
import { isTuruOf } from "../sube-tipi";

/** Okuyucuyu açan perakende özellikleri */
export const OKUYUCU_OZELLIKLERI: readonly BranchFeature[] = ["barkod", "sayim", "malkabul"];

export type OkuyucuSubesi = Parameters<typeof hasFeature>[0];

/** Şubede okuyucu etkin mi; şube yoksa ("Tümü", kütükte olmayan kapsam) false */
export function okuyucuEtkin(sube: OkuyucuSubesi | null | undefined): boolean {
  if (!sube || sube.kind !== "fiziksel" || !sube.active) return false;
  if (isTuruOf(sube.businessType) !== "perakende") return false;
  return OKUYUCU_OZELLIKLERI.some((f) => hasFeature(sube, f));
}

/** Seçili kapsamda okuyucu etkin mi: yalnız tek şube seçiliyken o şubeye göre; "Tümü"de false */
export function okuyucuKapsamdaEtkin(kapsam: BranchScope, subeler: readonly OkuyucuSubesi[]): boolean {
  if (kapsam === ALL_BRANCHES) return false;
  return okuyucuEtkin(subeler.find((b) => b.id === kapsam));
}
