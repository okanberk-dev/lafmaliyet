import type { MetadataRoute } from "next";

/**
 * Web uygulaması bildirimi (/manifest.webmanifest): panel telefonun ana ekranına eklenince kendi penceresinde açılır.
 * Renkler tasarım belirteçlerinden (globals.css --background: AsilPOS'un sis zemini #fcfcfa); ikonlar AsilPOS'un
 * (kasa deposu, AsilPOS Uzaktan'ın ikonları: gece karosunda noktalı "A", turuncu çizgi): public/icons/icon-192.png,
 * icon-512.png ve işaretin güvenli alanda küçüldüğü icon-maskable-512.png. Panel arama motorlarına kapalı kalır
 * (robots.ts, X-Robots-Tag); bildirim yalnızca kurulum içindir.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/panel",
    name: "Asil yönetim paneli",
    short_name: "Asil panel",
    description: "L'Affogato maliyet, kârlılık ve stok yönetim paneli",
    lang: "tr",
    dir: "ltr",
    start_url: "/panel",
    scope: "/",
    display: "standalone",
    // Ana ekrandan ikinci kez açınca yeni pencere yerine açık olan öne gelir ve istenen adrese gider (Chrome, Edge)
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    // Mağazada ayrı uygulama yok: tarayıcı bu web uygulamasının yüklenmesini önerir
    prefer_related_applications: false,
    background_color: "#fcfcfa",
    theme_color: "#fcfcfa",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Uzun basınca açılan kısayollar: günün ekranları (iki rol). Personel yöneticinin ekranına (Ödemeler) dokunursa proxy
    // onu kendi ana ekranına (Bugün) götürür
    shortcuts: [
      { name: "Bugün", url: "/panel/bugun", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Siparişler", url: "/panel/siparisler", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Kasa raporu", url: "/panel/kasa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Ödemeler", url: "/panel/hatirlaticilar", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Karaoke", url: "/panel/karaoke", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Stok sayımı", url: "/panel/sayim", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
