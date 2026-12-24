/**
 * Şubesine kilitli müdürün ve personelin ekranları şubesinin diline geçebilir mi (docs/DIL.md › Mağaza müdürünün ve
 * personelinin yolları). Açabildikleri bir ekranın İngilizcesi yoksa o şubede ekran kapısı kapalı kalır: kimse yarı
 * çevrilmiş panel görmez. `tests/dil-magaza-yollari.test.ts` listeyi çevrilmiş dosyalarla karşılaştırır: eksik yolu adıyla
 * yazar, çevrilen ekran listede kalırsa da kırılır.
 */

import { ekranParadaAcik } from "@/lib/ekran-para";
import { ekranTipteAcik, paraBirimiOf, type SubeTipi } from "@/lib/sube-tipi";

/** Müdürün ve personelin açabildiği, henüz çevrilmemiş ekranlar: Reçete defteri (yalnız Türk lirası kafesinde açık) */
export const CEVRILMEMIS_SUBE_EKRANLARI: readonly string[] = ["/panel/receteler"];

/** Şubede müdürün ve personelin açabildiği bütün ekranlar iki dilde mi */
export const subeEkranlariTamam = (sube: SubeTipi): boolean =>
  !CEVRILMEMIS_SUBE_EKRANLARI.some((yol) => ekranTipteAcik(yol, sube) && ekranParadaAcik(yol, paraBirimiOf(sube.country), sube));
