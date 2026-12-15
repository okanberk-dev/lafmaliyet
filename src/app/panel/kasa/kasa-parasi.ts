import { useParaBicimi } from "@/components/panel/para-kapsami";
import { paraBicimi, type ParaBicimi } from "@/lib/format";

/**
 * Kasa bileşenlerinin para biçimi (docs/PARA-BICIMI.md › İstemci bileşeni): Kasa raporu sayfasında sayfanın para birimi
 * (`SayfaParasi`). Onaylar'ın kartı aynı bileşeni isteğin şubesinin para birimiyle çizer (`birim`; Onaylar'ın seçimi
 * "Tümü" olabilir). Kanca koşulsuz çağrılır
 */
export function useKasaParasi(birim?: string | null): ParaBicimi {
  const sayfa = useParaBicimi();
  return birim ? paraBicimi(birim) : sayfa;
}
