/** Ayarlar › laffogato.net: "Bağlantıları sına" düğmesi ve bildirimi (docs/DIL.md). Bağlantının hatası src/lib/site-menu/site-hata-metin.ts'ten */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const siteSinamaMetin = katalog("site bağlantısı sınaması", {
  tr: {
    baglanti: { karaoke: "Karaoke", menu: "Menü", orders: "Siparişler", sales: "Online satışlar" },
    sina: "Bağlantıları sına",
    sinaniyor: "Sınanıyor…",
    calisiyor: "Dört bağlantı da çalışıyor",
    hata: (n: number) => `${n} bağlantıda hata`,
    kurulmamis: "laffogato.net bağlantısı kurulmamış (iki projede de aynı KARAOKE_SYNC_SECRET)",
  },
  en: {
    baglanti: { karaoke: "Karaoke", menu: "Menu", orders: "Orders", sales: "Online sales" },
    sina: "Test the connections",
    sinaniyor: "Testing…",
    calisiyor: "All four connections work",
    hata: (n) => `Error in ${cogul(n, "connection", "connections")}`,
    kurulmamis: "The laffogato.net connection isn’t set up (the same KARAOKE_SYNC_SECRET in both projects)",
  },
});
