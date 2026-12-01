// "Eşleştirince ne oluyor?" açıklamasının metinleri (Satışlar'daki ⓘ düğmeleri: Eşleşmeyen ürün kartı, Satış satırları başlığı,
// Ürünle eşleştir penceresi). Saf: tarayıcıda, sunucuda ve testte aynı metin. Panelden bakan kişiye, sade Türkçe.
//
// Sitesiz şubede (siteBagli false; src/lib/branch-features.ts) "site" ya da "laffogato" sözü geçmez: POS ayrı bir ürün olarak
// satılacağı için öbür işletmelerin e-ticareti yoktur. Site cümleleri yalnız siteye bağlı şubede eklenir.

import { siteBagli } from "@/lib/branch-features";
import { ALL_BRANCHES, tillBranches, type BranchRow } from "@/lib/branches";

/** Açıklamanın bölümleri: başlık ve her biri tek fikir taşıyan kısa cümleler */
export interface MatchInfo {
  title: string;
  paragraphs: string[];
}

export function matchInfo(o: { site: boolean }): MatchInfo {
  const paragraphs = [
    "Eşleştirmek, POS'taki satır adını menüdeki bir ürüne bağlamaktır.",
    "Eşleşen satırın maliyeti ürünün reçetesinden gelir; kâr ve marj gerçek maliyetle hesaplanır.",
    "Eşleşmeyen satırın maliyeti ayın ortalama oranıyla tahmin edilir (“tahmini”). Reçetesi boş ürüne bağlı satır da tahminidir: sıfır maliyetle %100 marj gösterilmez.",
    "Seçiminiz hatırlanır; sonraki aylarda aynı ad kendiliğinden eşleşir. “Eşleşmeyi kaldır” geri alır.",
    "HİZMET (ör. karaoke) maliyetsizdir. Menüde olmayan ürün için “Yeni ürün aç”, menüden kalkmış eski ürün için “Eski ürün: tahmini maliyetle bırak” seçin; ikincisi satırı eşleşmeyen sayısından düşürür.",
  ];
  if (o.site) {
    paragraphs.push("Sitenin menü kaleminden gelen satırda “Panelde ürün aç (siteden)” ürünü sitedeki ad ve fiyatla açar; o kalemin sonraki satışları adı değişse de kendiliğinden ona gider.");
  }
  paragraphs.push("Ciro değişmez; yalnız maliyet ve kâr değişir. Ay sayımla kapanmamışsa Gelir-gider'deki mal maliyeti ve ay sonu tahmini de buna göre kayar.");
  return { title: "Eşleştirme ne işe yarar?", paragraphs };
}

/** Ekran okuyucunun ⓘ düğmesine verdiği ad */
export const MATCH_INFO_LABEL = "Eşleştirme nasıl çalışır";

/**
 * Satışlar'ın görünümünde siteye bağlı bir şube var mı (siteBagli): "Panelde ürün aç (siteden)" ve açıklamadaki site cümlesi
 * yalnız o zaman çıkar. Tek şube seçiliyken o şube, "Tümü"de açık kasalar; online kanal seçiliyken kasa yok. Satılan işletmenin
 * şubesinde (site bağı yok) hiç çıkmaz
 */
export function salesSiteBound(scope: string, branches: readonly Pick<BranchRow, "id" | "kind" | "active" | "sortOrder" | "name" | "features">[]): boolean {
  const view = scope === ALL_BRANCHES ? tillBranches(branches) : branches.filter((b) => b.id === scope && b.kind === "fiziksel");
  return view.some((b) => siteBagli(b));
}
