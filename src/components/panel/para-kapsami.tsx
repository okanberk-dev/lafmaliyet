"use client";

import { createContext, use, type ReactNode } from "react";

import { paraBicimi, type ParaBicimi } from "@/lib/format";
import type { ParaDurumu } from "@/lib/para";

/**
 * Seçili şubenin para birimi, istemci bileşenleri için (P5; docs/PARA-BICIMI.md › İstemci bileşeni). Tek sağlayıcı panelin
 * kabuğunda (src/app/panel/layout.tsx): sayfalar, zil ve asistan aynı değeri görür; sayfa başına sağlayıcı gerekmez.
 *
 * Kabuk değeri BEKLEMEDEN verir (sunucudaki `seciliParaDurumu()` sözü): kabuk ve sayfanın durağan kabuğu şube okumasını
 * beklemez (cacheComponents: çerez okuması Suspense içinde çözülür). Söz, şube seçimi değişince (seçicinin eylemi ve
 * yenilemesi) kabukla birlikte yeniden kurulur.
 *
 * Varsayılan YOK: sağlayıcının dışında (panelin dışındaki bir sayfada kullanılırsa) ya da sunucu para birimini okuyamadıysa
 * biçimleyici her tutara "—" yazar; Türk lirası varsayılmaz, yabancı para birimli şubede "₺" çıkmaz.
 */
const ParaBaglami = createContext<Promise<ParaDurumu> | null>(null);

export function ParaKapsami({ para, children }: { para: Promise<ParaDurumu>; children?: ReactNode }) {
  return <ParaBaglami value={para}>{children}</ParaBaglami>;
}

/**
 * Seçili şubenin biçimleyicileri (`tl`, `money`, `tl2`, `tlUnit`, `simge`, `kesir`; src/lib/format.ts paraBicimi). Değer
 * gelene dek bileşen ASKIDA kalır (React `use`): en yakın Suspense'in yükleniyor görünümü çizilir, "—" ya da yanlış işaret
 * çizilmez. Türkiye'de (Tuzla, Marina, "Tümü") değer gelince bugünkü Türk lirası işlevleri döner. Sağlayıcı yoksa ya da
 * para birimi okunamadıysa her tutar "—"
 */
export function useParaBicimi(): ParaBicimi {
  const soz = use(ParaBaglami);
  if (!soz) return paraBicimi(null);
  return paraBicimi(use(soz).birim);
}
