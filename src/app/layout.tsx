import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Space_Grotesk } from "next/font/google";

import { TopLayerToaster } from "@/components/ui/toaster";
import { DIL_SCRIPT } from "@/lib/dil/cerez";
import { MARKA_SCRIPT } from "@/lib/marka-cerez";
import { ERKEN_OKUTMA_SCRIPT } from "@/lib/perakende/erken-okutma";
import { THEME_SCRIPT } from "@/lib/theme";

import "./globals.css";

// AkmanOS'un yazı tipleri: Geist Sans ve Geist Mono
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

// asilpos.com'un başlık yazısı (Space Grotesk 500): yalnız Hesabım'daki profil kartının adı (font-asil). Ön yükleme yok,
// dosya yalnız o ad çizilince iner
const asilDisplay = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin", "latin-ext"],
  weight: "500",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL("https://ladmin.laffogato.net"),
  title: {
    default: "Asil yönetim paneli",
    template: "%s · Asil yönetim paneli",
  },
  description: "Asil yönetim paneli",
  applicationName: "Asil yönetim paneli",
  // Panel arama motorlarında görünmez (ayrıca her yanıtta X-Robots-Tag başlığı; robots.txt taramayı açık bırakır ki
  // Google bu noindex'i görsün)
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true, "max-snippet": 0, "max-image-preview": "none", "max-video-preview": 0 },
  },
  formatDetection: { telephone: false, email: false, address: false },
  // Ana ekrana eklenince uygulama gibi açılır (manifest: src/app/manifest.ts). Durum çubuğu beyaz zeminde koyu
  // yazı ("default"): içerik çubuğun altından başlar, üst çubuğa güvenli alan payı gerekmez.
  appleWebApp: { capable: true, title: "Asil panel", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  // Tarayıcı çubuğu: koyu temada betik (THEME_SCRIPT) #050607 yapar
  themeColor: "#fcfcfa",
  // Açık ve koyu tema (docs/KOYU-TEMA.md): seçim globals.css'teki color-scheme'i belirler; "light dark" ilk boyamadan
  // önceki boş sayfanın sistemin rengiyle gelmesi için (koyu seçende beyaz parlama olmasın)
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  // env(safe-area-inset-*) dolsun: alt menü ve alttan açılan pencereler ana ekran çubuğunun üstünde kalır
  viewportFit: "cover",
  // Android'de ekran klavyesi açılınca düzen küçülür (dvh, alttan açılan pencere klavyenin üstünde kalır)
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: koyu temada betik <html>'e sınıf ekler (sunucu HTML'inden farklı; React'e "DOM'dakini koru")
    <html lang="tr" className={`${geistSans.variable} ${geistMono.variable} ${asilDisplay.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Görünüm seçimi (Sistem / Açık / Koyu) ilk boyamadan önce: src/lib/theme.ts */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* İngilizce gören kişide <html lang> da ilk boyamadan önce (docs/DIL.md): src/lib/dil/cerez.ts */}
        <script dangerouslySetInnerHTML={{ __html: DIL_SCRIPT }} />
        {/* Mağazanın hesabında "Sayfa bulunamadı" ekranı kafenin işaretini göstermesin: src/lib/marka-cerez.ts */}
        <script dangerouslySetInnerHTML={{ __html: MARKA_SCRIPT }} />
        {/* Mağazanın okutma sayfası hazır olmadan okutulan barkod kaybolmasın: src/lib/perakende/erken-okutma.ts */}
        <script dangerouslySetInnerHTML={{ __html: ERKEN_OKUTMA_SCRIPT }} />
      </head>
      <body className="min-h-full bg-background font-sans text-foreground">
        {children}
        {/* Bildirim balonu üst katmanda durur, açık bir pencerenin (alttan açılan sayfa) içinde dokunulabilir; yeri
            ekrana göre değişir (telefonda panelde altta, alt menünün üstünde): components/ui/toast-layout.ts */}
        <TopLayerToaster closeButton />
      </body>
    </html>
  );
}
