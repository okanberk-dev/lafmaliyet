import "server-only";

import type { ReactNode } from "react";

import type { BranchScope } from "@/lib/branches";
import { seciliParaDurumu } from "@/server/para";

import { ParaKapsami } from "./para-kapsami";

/**
 * Sayfanın para birimi sağlayıcısı (P5; docs/PARA-BICIMI.md › İstemci bileşeni): para birimine hazır sayfa içeriğini
 * bununla sarar, içindeki istemci bileşenleri `useParaBicimi()` ile sayfanın kendi isteğinde çözülen para birimini görür.
 *
 * Neden sayfada, kabukta değil: Next istemci tarafı gezinmede düzeni (src/app/panel/layout.tsx) yeniden çizmez, sayfayı o
 * anki çerez ve kilitle çizer. Kabuktaki sağlayıcı başka sekmede seçici değişince ya da personelin şubesi değişince eski
 * şubede kalır, sayfanın verisi yenisiyle gelirdi (Kenya verisi "₺" ile, Tuzla verisi "KES" ile). Sağlayıcı sayfada olunca
 * veri ile biçim aynı çizimden gelir; geri gezinmede istemci önbelleğinden gelen sayfa da kendi değeriyle gelir.
 *
 * Değer BEKLENMEDEN verilir (söz): sayfanın durağan kabuğu şube okumasını beklemez (cacheComponents: çerez okuması Suspense
 * içinde çözülür); değeri okuyan bileşen kendi Suspense'inde çözer. `kapsam`: sayfa verisini `withBranchScope(k, …)` ya da
 * `areaScope(alan)` ile okuyorsa aynı kapsam (müdürün kilidi dahil; `seciliPara(k)` ile aynı)
 */
export function SayfaParasi({ kapsam, children }: { kapsam?: BranchScope; children?: ReactNode }) {
  return <ParaKapsami para={seciliParaDurumu(kapsam)}>{children}</ParaKapsami>;
}
