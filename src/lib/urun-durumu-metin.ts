/** Ürünün maliyet durumunun ekrandaki adı. Anahtar hesap motorunun değeridir (ProductStatus): kayıtta ve karşılaştırmada o durur */

import type { ProductStatus } from "@/lib/calc/engine";
import { katalog } from "@/lib/dil/katalog";

export const urunDurumuMetin = katalog<Record<ProductStatus, string>>("ürün durumu", {
  tr: { İyi: "İyi", Dikkat: "Dikkat", "Düşük kâr": "Düşük kâr", "Reçete yok": "Reçete yok" },
  en: { İyi: "Good", Dikkat: "Attention", "Düşük kâr": "Low profit", "Reçete yok": "No recipe" },
});
