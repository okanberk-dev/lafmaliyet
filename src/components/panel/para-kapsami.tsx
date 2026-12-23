"use client";

import { createContext, use, type ReactNode } from "react";

import { useDil } from "@/components/dil/dil-saglayici";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import type { ParaDurumu } from "@/lib/para";

/**
 * Seçili şubenin para birimi, istemci bileşenleri için (P5; docs/PARA-BICIMI.md › İstemci bileşeni). Sağlayıcıyı yalnız
 * sayfanın `SayfaParasi`'si kurar (src/components/panel/para-sayfasi.tsx; tests/para-bicimi.test.ts denetler): değer
 * sayfanın kendi isteğinde çözülür, sayfanın verisiyle aynı çizimden gelir. Panelin kabuğunda sağlayıcı yok: Next
 * gezinmede düzeni yeniden çizmez, kabuktaki değer eski şubede kalırdı. Kabuğun parçaları (zil, asistan) tutarı kendi
 * eylemlerinde `seciliPara()` ile üretir ya da eylemin döndürdüğü `birim` ile `paraBicimi(birim)` kurar.
 *
 * Varsayılan YOK: sağlayıcının dışında ya da sunucu para birimini okuyamadıysa biçimleyici her tutara "—" yazar; Türk
 * lirası varsayılmaz, yabancı para birimli şubede "₺" çıkmaz.
 */
const ParaBaglami = createContext<Promise<ParaDurumu> | null>(null);

/** Yalnız `SayfaParasi` kurar; başka yerde kurulmaz (değer sunucudaki `seciliParaDurumu()`'ndan gelmeli) */
export function ParaKapsami({ para, children }: { para: Promise<ParaDurumu>; children?: ReactNode }) {
  return <ParaBaglami value={para}>{children}</ParaBaglami>;
}

/**
 * Seçili şubenin biçimleyicileri (`tl`, `money`, `tl2`, `tlUnit`, `simge`, `kesir`; src/lib/format.ts paraBicimi). Değer
 * gelene dek bileşen ASKIDA kalır (React `use`): en yakın Suspense'in yükleniyor görünümü çizilir, "—" ya da yanlış işaret
 * çizilmez. Türkiye'de (Tuzla, Marina, "Tümü") değer gelince bugünkü Türk lirası işlevleri döner. Sağlayıcı yoksa ya da
 * para birimi okunamadıysa her tutar "—". Rakamlar bölümün dilinde yazılır (İngilizcede "1,250.50")
 */
export function useParaBicimi(): ParaBicimi {
  const { paraBicimi } = ortakBicim(useDil());
  const soz = use(ParaBaglami);
  if (!soz) return paraBicimi(null);
  return paraBicimi(use(soz).birim);
}
