/** Görünüm seçicisinin metinleri (panel ve konsol; src/lib/theme.ts THEME_OPTIONS) */

import { katalog } from "@/lib/dil/katalog";

import type { ThemePref } from "./theme";

export const temaMetin = katalog("görünüm", {
  tr: {
    gorunum: "Görünüm",
    sistem: "Sistem (cihazın ayarı)",
    sistemKisa: "Sistem",
    acik: "Açık",
    koyu: "Koyu",
  },
  en: {
    gorunum: "Appearance",
    sistem: "System (device setting)",
    sistemKisa: "System",
    acik: "Light",
    koyu: "Dark",
  },
});

/** Seçeneğin adı (THEME_OPTIONS'ın sırasıyla) */
export const temaAdi = (pref: ThemePref, m: typeof temaMetin.tr): string => (pref === "sistem" ? m.sistemKisa : m[pref]);
