/*
 * İşlem türünün sorma sınıfı (docs/ASISTAN-ISLEMLER.md § 1.24): tek tablo. Tek başına hiçbir şey çalıştırmaz; kararı sunucuda
 * `sormadanYapilirMi` (src/server/assistant-ops/izin-kapisi.ts) verir ve yalnız onu soran yol sormadan yazabilir (bugün yalnız
 * kalıcı iznin sabah işi). Sohbette her iş, sınıfı ne olursa olsun, onay kartıyla yapılır.
 */

import type { OpName } from "./op-specs";

/**
 * - `hemen`: sormadan yapılabilir (düşük ya da orta riskli ve kartla geri alınan iş)
 * - `ikiKez`: iki kez sorulur
 * - `hic`: asistan hiçbir zaman sormadan yapamaz
 *
 * Bugün `ikiKez` ve `hic` yazılı iş yok; ikisi de sınıfsız iş gibi sorulur
 */
export type SormaSinifi = "hemen" | "ikiKez" | "hic";

export type SormaTablosu = { readonly [N in OpName]?: SormaSinifi };

/** Burada olmayan iş sorulur (varsayılan) */
export const SORMA_SINIFI: SormaTablosu = {
  vardiya_hafta_kopyala: "hemen",
  urun_tukendi_yap: "hemen",
  urun_satisa_ac: "hemen",
};
