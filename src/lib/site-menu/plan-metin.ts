/**
 * "Bağlantıyı kaldır"da panelde kalan site planının cümlesi (src/lib/site-menu/link-prices.ts › keptPlansText). Onay
 * penceresi ve sonuç iletisi isteğin dilinde, İşlem geçmişi her zaman Türkçe
 */

import { bir } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const planMetin = katalog("site planı", {
  tr: {
    tabanaDonus: "taban fiyata dönüş",
    kalir: (n: number, liste: string) => `Sitede planlanmış ${n} ileri tarihli şube fiyatı panelde kalır ve günü gelince uygulanır (${liste}); istemezseniz Fiyatlar › Şube fiyatı'ndan iptal edin.`,
  },
  en: {
    tabanaDonus: "back to the base price",
    kalir: (n, liste) =>
      bir(n)
        ? `${n} future branch price planned on the site stays in the panel and applies on its date (${liste}); if you do not want it, cancel it under Prices › Branch price.`
        : `${n} future branch prices planned on the site stay in the panel and apply on their dates (${liste}); if you do not want them, cancel them under Prices › Branch price.`,
  },
});
