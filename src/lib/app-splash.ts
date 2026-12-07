/**
 * Ana ekrandan açılışın ilk karesi (iPhone / iPad): iOS manifestteki renk ve ikondan açılış ekranı çizmez, her ekran
 * boyu için hazır görüntü ister (`apple-touch-startup-image`); yoksa uygulama açılırken beyaz boş ekran görünür.
 * Görüntüler public/splash/: AsilPOS'un sis zemini (#fcfcfa, manifestin background_color'ı) ortasında AsilPOS karosu
 * (telefonda 96, iPad'de 128 nokta). Medya sorgusu ekranın CSS boyu ve piksel yoğunluğu, dikey; iOS eşleşeni seçer.
 * Yalnız panelin düzeninde (src/app/panel/layout.tsx): konsol adresi ve müşterinin QR menüsü kendi başlarına.
 */

/** [CSS genişlik, CSS yükseklik, piksel yoğunluğu]: iPhone SE'den 17 Pro Max'e, iPad mini'den 12.9" iPad Pro'ya */
export const SPLASH_SCREENS: readonly (readonly [number, number, number])[] = [
  [440, 956, 3],
  [430, 932, 3],
  [428, 926, 3],
  [420, 912, 3],
  [414, 896, 3],
  [414, 896, 2],
  [414, 736, 3],
  [402, 874, 3],
  [393, 852, 3],
  [390, 844, 3],
  [375, 812, 3],
  [375, 667, 2],
  [1024, 1366, 2],
  [834, 1194, 2],
  [834, 1112, 2],
  [820, 1180, 2],
  [768, 1024, 2],
  [744, 1133, 2],
];

export function splashPath([w, h, dpr]: readonly [number, number, number]): string {
  return `/splash/splash-${w * dpr}x${h * dpr}.png`;
}

/** Next'in `appleWebApp.startupImage` biçimi */
export const SPLASH_IMAGES = SPLASH_SCREENS.map((s) => ({
  url: splashPath(s),
  media: `(device-width: ${s[0]}px) and (device-height: ${s[1]}px) and (-webkit-device-pixel-ratio: ${s[2]}) and (orientation: portrait)`,
}));
