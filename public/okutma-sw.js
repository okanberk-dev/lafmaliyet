/*
 * Okutma sayfasının işçisi (kapsamı /panel/magaza/; docs/MAGAZA-STOK.md › Bağlantı yokken açılış). Bağlantı varken her sayfa
 * sunucudan gelir. Telefon sunucuya ulaşamazsa okutma belgesinin yerine saklanmış kabuğu verir; kabuğun derlenmiş dosyaları ve
 * kameranın okuyucusu da depodan gelir. Hiçbir yanıtı saklamaz: depoyu yalnız sayfa doldurur
 * (src/components/magaza/okutma-kabugu-deposu.ts), çıkış siler. Bildirimler /sw.js'te kalır.
 */

// src/lib/perakende/okutma-kabugu.ts ile aynı (tests/okutma-kabugu.test.ts)
const DEPO = "laf-okutma-kabugu";
const KABUK = "/okutma-kabugu";
const OKUTMA_SAYFASI = /^\/panel\/magaza\/(sayim|mal-kabul|stok-cikisi|depo-transferi)\/\d+\/?$/;
const DOSYA = /^\/(_next\/static|barkod)\//;
/** Çeken ama yanıt vermeyen bağlantı: bu süreden sonra kabuk açılır */
const BEKLEME_MS = 10000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const saklanan = (yol) => caches.match(yol, { cacheName: DEPO, ignoreSearch: true, ignoreVary: true }).catch(() => undefined);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && OKUTMA_SAYFASI.test(url.pathname)) event.respondWith(sayfa(request));
  else if (DOSYA.test(url.pathname)) event.respondWith(saklanan(url.pathname).then((r) => r || fetch(request)));
});

/** Sunucunun yanıtı (hata ve giriş yönlendirmesi de); ulaşılamazsa kabuk, o da yoksa tarayıcının kendi hatası */
function sayfa(request) {
  return new Promise((coz, red) => {
    fetch(request).then(coz, async (hata) => {
      const kabuk = await saklanan(KABUK);
      if (kabuk) coz(kabuk);
      else red(hata);
    });
    setTimeout(async () => {
      const kabuk = await saklanan(KABUK);
      if (kabuk) coz(kabuk);
    }, BEKLEME_MS);
  });
}
