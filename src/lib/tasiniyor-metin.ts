/**
 * Panel yeni sunucusuna taşınırken eski veritabanı birkaç dakika salt okunurdur (docs/planlar/coolify-tasima.md): ekranlar
 * açılır, kayıt yazılamaz. Kaydetmeye çalışan herkes aynı cümleyi görür.
 *
 * Eylemin attığı hatanın iletisi üretimde tarayıcıya gitmez, yalnız kodu (`digest`) gider: sunucu kodu `tasiniyor-…` yazar
 * (src/server/db/tasiniyor.ts), ekran cümleyi ondan bulur (`tasiniyorKoduMu`).
 */

import { katalog } from "./dil/katalog";

export const tasiniyorMetin = katalog("tasiniyor", {
  tr: { ileti: "Panel şu an yeni sunucusuna taşınıyor; birkaç dakika sonra yeniden deneyin" },
  en: { ileti: "The panel is moving to its new server right now; try again in a few minutes" },
});

export const TASINIYOR_KODU = "tasiniyor-25006";

/** Atılan hata taşınma sırasındaki yazma reti mi (hata kodundan) */
export function tasiniyorKoduMu(e: unknown): boolean {
  return Boolean(e) && typeof e === "object" && (e as { digest?: unknown }).digest === TASINIYOR_KODU;
}
