/**
 * Sayımı silme (docs/MAGAZA-STOK.md › Sayımı silme; sunucu src/server/perakende/sayim-silme.ts): asıl yönetici biten sayımı siler,
 * `SILINENLER_GUN` gün içinde geri alır. Süre dolunca sayım ekrandan kalkar; satırı ve okutmaları veritabanında durur, kalıcı
 * silme yoktur (mağazanın sayım verisi silinmez). Silmek stoğu değiştirmez: kasanın uyguladığı fark stokta kalır.
 *
 * Saf: DOM'a, Next'e ve veritabanına bağlı değil
 */

import { SILINENLER_GUN, silinenKalanGun, silinenSuresiDoldu } from "../sube-silme";
import type { BelgeDurumu } from "./stok-belgesi";

export { SILINENLER_GUN, silinenKalanGun, silinenSuresiDoldu };

/** Biten sayım: kasanın ondan bekleyeceği iş yok */
export const SILINEBILIR_DURUMLAR = ["uygulandi", "iptal", "geri_cekildi"] as const satisfies readonly BelgeDurumu[];

export const sayimSilinebilir = (durum: string): boolean => (SILINEBILIR_DURUMLAR as readonly string[]).includes(durum);
