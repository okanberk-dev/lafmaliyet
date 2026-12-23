import { useParaBicimi } from "@/components/panel/para-kapsami";
import { useDil } from "@/components/dil/dil-saglayici";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";

/**
 * Kasa bileşenlerinin para biçimi (docs/PARA-BICIMI.md › İstemci bileşeni): Kasa raporu sayfasında sayfanın para birimi
 * (`SayfaParasi`). Onaylar'ın kartı aynı bileşeni isteğin şubesinin para birimiyle çizer (`birim`; Onaylar'ın seçimi
 * "Tümü" olabilir). Kanca koşulsuz çağrılır
 */
export function useKasaParasi(birim?: string | null): ParaBicimi {
  const sayfa = useParaBicimi();
  const para = ortakBicim(useDil()).paraBicimi;
  return birim ? para(birim) : sayfa;
}
