import type { NextConfig } from "next";

import { cspEnforced, sayfaCspKurallari } from "./src/lib/csp";
import { PANEL_VERSION, panelCommit } from "./src/lib/version";
import { panelYonetimYonlendirmesi } from "./src/lib/yonetim-host";

/** Panelin tek adresi; Vercel'in proje adresi (lafmaliyet.vercel.app) buraya yönlenir */
const PANEL_HOST = "ladmin.laffogato.net";

/**
 * Content-Security-Policy (src/lib/csp.ts; docs/DEPLOY.md › Güvenlik başlıkları): çekirdek (çerçeve, base, form hedefi)
 * uygulanır, kaynak politikası `CSP_ENFORCE=1` olana dek Report-Only. Derlemede kurulur (değişken değişince yeniden
 * deploy). Yalnız sayfalara: API yanıtları kendi başlığını taşır (fotoğrafın `sandbox` CSP'si ezilmesin, PDF açılsın).
 * Kamerayla barkod okutan mağaza sayfaları (WASM_YOLLARI) aynı politikayı yalnız `'wasm-unsafe-eval'` ekiyle alır (KP-47b)
 */
const CSP_KURALLARI = sayfaCspKurallari({ enforce: cspEnforced(process.env), dev: process.env.NODE_ENV === "development", env: process.env });

const SECURITY_HEADERS = [
  // Arama motorlarına kapalı: dizine ekleme, bağlantı izleme, önbellek, önizleme, görsel yok
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, nosnippet, noimageindex" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

/**
 * Panel sayfalarında mikrofon ve kamera yalnız bu site için açık (başka kökenden bir çerçeveye değil; panel zaten
 * çerçeveye alınamaz). Mikrofon: Chrome hoparlörlerin adını (uyarıların hangi hoparlörden çalacağı seçilsin diye, ör.
 * müzik Bluetooth'tayken bilgisayarın kendi hoparlörü) ancak mikrofon izniyle gösterir; mikrofon hiçbir yerde
 * kullanılmaz, izin istenince açılan akış hemen kapatılır (src/components/panel/live/output-client.ts). Kamera: belge
 * tarayıcının canlı vizörü (src/components/panel/live-camera.tsx; docs/FOTOGRAF.md › Canlı vizör): görüntü telefonda
 * işlenir, akış ekrandan çıkınca ya da sekme gizlenince kapanır, yalnız çekilen kare yüklenir. Panelin dışında
 * (giriş, QR menü) ikisi de kapalı.
 */
const PANEL_PERMISSIONS = { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" };

/**
 * Fotoğrafı okuyabilen yollar: yükleme ve yeniden okuma, kasanın gün sonu fotoğrafı, gün sonundan sonraki işi başlatan
 * uçlar (runAsilposDayEnd) ve gün sonu fotoğrafı eklenen ekran (sunucu eylemi ekranın kendi işlevinde çalışır)
 */
const OCR_ROUTES = [
  "/api/foto",
  "/api/foto/\\[id\\]/oku",
  "/api/panel/pos/gun-fotografi",
  "/api/pos/gun",
  "/api/canli",
  "/api/cron/gunluk",
  "/api/cron/kontrol",
  "/panel/kasa",
];

/**
 * Kodla okumanın çalışma anında diskten okuduğu dosyalar (outputFileTracingIncludes). Çekirdek: tesseract.js 7 Node'da
 * yalnız LSTM istense de adı "-lstm" ile bitmeyen tam çekirdeği yükler, işlemciye göre üçünden birini
 * (worker-script/node/getCore.js). Yalnız "-lstm" olanlar konunca canlıda okuma hiç çalışmadı;
 * tests/kodla-okuma-paketi.test.ts yalnız bu dosyalarla okur
 */
const OCR_FILES = [
  "./node_modules/tesseract.js/package.json",
  "./node_modules/tesseract.js/src/**/*",
  "./node_modules/tesseract.js-core/package.json",
  "./node_modules/tesseract.js-core/tesseract-core.{js,wasm}",
  "./node_modules/tesseract.js-core/tesseract-core-simd.{js,wasm}",
  "./node_modules/tesseract.js-core/tesseract-core-relaxedsimd.{js,wasm}",
  "./node_modules/@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz",
  "./node_modules/{bmp-js,is-url,node-fetch,whatwg-url,tr46,webidl-conversions,regenerator-runtime,wasm-feature-detect}/**/*",
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Açık sekmenin sürümü: derlemede tarayıcı koduna gömülür, "Kopyala"nın metnine yazılır (src/lib/uyari/baglam.ts). Sunucudan
  // sorulmaz: güncellemeden önce açılmış sekme kendi eski sürümünü söyler
  env: { SEKME_SURUMU: PANEL_VERSION, SEKME_COMMIT: panelCommit(process.env) },
  // Derleme yalnız uygulamanın dosyalarını denetler: testler ve betiklerle birlikte denetim Node'un varsayılan bellek sınırını
  // aşıyordu. Onları CI'ın "Tip denetimi" adımı denetler (tsconfig.json: bütün depo)
  typescript: { tsconfigPath: "tsconfig.build.json" },
  // Yalnız geliştirmede: Next göstergesi sol altta telefonun alt menüsündeki "Genel bakış"ı örtüyordu. Sol üstte
  // yalnızca üst çubuktaki L'Af karosuyla (ana sayfa bağlantısı, alt menüde de var) çakışır.
  devIndicators: { position: "top-left" },
  // Dosya alan Server Action'lar (ör. personel belgesi, src/server/actions/staff-docs.ts) için varsayılan 1 MB yerine dosya +
  // form payı. Vercel 4,5 MB üstünü zaten reddeder. (Satış raporu dosya yüklemesi MK4-c'de kalktı; sınır başkaları için kaldı.)
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  // Vardiya PDF'inin yazı tipi (src/server/vardiya/pdf.ts) çalışma anında diskten okunur: dosyalar işlevin izine açıkça
  // eklenir (iz sürme `process.cwd()` ile kurulan yolu kendiliğinden bulamayabilir; docs/VARDIYA.md › PDF)
  outputFileTracingIncludes: {
    "/api/vardiya/pdf": ["./src/server/vardiya/fonts/*.ttf"],
    // Kontrol listelerinin aylık PDF'i vardiyanın yazı tipini kullanır (src/server/checklists/month-pdf.ts)
    "/api/kontrol/pdf": ["./src/server/vardiya/fonts/*.ttf"],
    // Mağazanın raf ve ürün etiketi aynı yazı tipiyle basılır (src/server/perakende/etiket-pdf.ts)
    "/api/magaza/etiket": ["./src/server/vardiya/fonts/*.ttf"],
    // Kodla okuma (OCR, src/server/photo-read/ocr.ts): tesseract.js işçisini kendi dosyasından açar, çekirdeği (WebAssembly)
    // ve Türkçe dil verisini diskten okur; iz sürme bunları kendiliğinden bulamayabilir. Yalnız fotoğrafı okuyan yollar
    // (docs/FOTOGRAF.md)
    ...Object.fromEntries(OCR_ROUTES.map((route) => [route, OCR_FILES])),
  },
  // tesseract.js worker_threads ile kendi işçi dosyasını açar: paketlenmez, Node'un require'ıyla yüklenir. drizzle-orm da
  // paketlenmez (node_modules'tan tek kopya; iz sürme onu tesseract.js gibi işleve ekler): yerel üretim ölçümünde Genel
  // bakış 678 → 492 ms, ilk istek ~0,1 sn kısa (docs/planlar/HIZ-OLCUMU.md › 10 Aralık). unzipper (exceljs'in akışlı
  // okuyucusunun zip açıcısı; güvenlik yamasıyla 0.12.5'e zorlandı, docs/DEPLOY.md › Bağımlılık açıkları) da paketlenmez:
  // 0.12'nin S3'ten okuyan işlevi kurulu olmayan `@aws-sdk/client-s3`'ü işlevin içinde `require` eder, Turbopack onu
  // çözemeyince derleme düşer. Node o `require`'ı yalnız işlev çağrılınca arar; exceljs de panel de onu çağırmaz
  serverExternalPackages: ["tesseract.js", "tesseract.js-core", "drizzle-orm", "unzipper"],
  turbopack: {
    rules: {
      "*.css": {
        // CSS modülleri (Arc UI grafikleri, src/components/arc) Tailwind'den geçmez: `as: "*.css"` onları
        // `*.module.css.css` yapıp düz CSS'e çevirirdi (sınıf adları kapsamsız kalırdı)
        condition: { not: { path: /\.module\.css$/ } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    // Aynı başlık iki kurala uyarsa sonraki geçerli: panelde yalnız Permissions-Policy değişir
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Sayfalar (API ve Next'in derlenmiş dosyaları hariç); ardından kamerayla okutan mağaza sayfaları (WebAssembly izni)
      ...CSP_KURALLARI,
      { source: "/panel/:path*", headers: [PANEL_PERMISSIONS] },
      { source: "/panel", headers: [PANEL_PERMISSIONS] },
      // Bağlantı yokken okutma belgesinin yerine açılır (src/lib/perakende/okutma-kabugu.ts)
      { source: "/okutma-kabugu", headers: [PANEL_PERMISSIONS] },
    ];
  },
  async redirects() {
    // Yalnızca sayfalar; zamanlanmış işler (/api/cron) yönlendirmeyi izlemediği için /api hariç
    return [
      {
        source: "/:path((?!api/).*)",
        has: [{ type: "host", value: "lafmaliyet.vercel.app" }],
        destination: `https://${PANEL_HOST}/:path`,
        permanent: true,
      },
      // Deponun bölümleri artık tek Bölümler ekranında (docs/MAGAZA-STOK.md › Depo görünümü): eski adres oraya gider
      { source: "/panel/magaza/depolar/:id(\\d+)", destination: "/panel/magaza/bolumler?yer=:id", permanent: false },
      // Panel adresindeki /yonetim: yalnız ortamda YONETIM_URL açıkça tanımlıysa konsolun adresine (src/lib/yonetim-host.ts).
      // Derlemede okunur: değişken değişince yeniden deploy (docs/DEPLOY.md › Yönetim konsolu alan adı)
      ...panelYonetimYonlendirmesi(PANEL_HOST, process.env),
    ];
  },
};

export default nextConfig;
