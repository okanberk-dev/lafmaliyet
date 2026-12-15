// Kasa bileşenlerini testte sayfanın para birimiyle çizmek (P8a): sayfada `SayfaParasi` sağlar, testte bu. Değer
// çözülmüş söz olarak verilir (React `use` "fulfilled" sözü beklemeden okur): renderToStaticMarkup eşzamanlı çizer.

import { createElement, type ReactNode } from "react";

import { ParaKapsami } from "../../src/components/panel/para-kapsami";
import type { ParaDurumu } from "../../src/lib/para";

/** Çözülmüş söz: React `use` durumunu okur, askıya almaz */
function cozulmus(birim: string | null): Promise<ParaDurumu> {
  const deger: ParaDurumu = { birim };
  return Object.assign(Promise.resolve(deger), { status: "fulfilled", value: deger });
}

/** Düğümü sayfanın para birimi sağlayıcısıyla sarar (varsayılan Türk lirası: Tuzla ve Marina'nın sayfası) */
export function paraKapsaminda(node: ReactNode, birim: string | null = "TRY"): ReactNode {
  return createElement(ParaKapsami, { para: cozulmus(birim) }, node);
}
