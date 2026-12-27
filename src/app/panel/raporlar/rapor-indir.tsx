import { Download } from "lucide-react";

import { buttonClass } from "@/components/ui/button";
import type { Dil } from "@/lib/dil";
import { raporDosyaMetin } from "@/lib/rapor-dosya-metin";
import { raporAdresi, type RaporAdi, type RaporSuzgeci } from "@/lib/rapor-suzgec";
import { currentBranchScope } from "@/server/branch-scope";

/**
 * Ekrandaki raporu aynı ay, dönem, görünüm ve şubeyle .xlsx dosyası olarak dışa aktarır (src/app/api/export/rapor;
 * docs/RAPORLAR.md › Dışa aktarma). Yalnız rapor varken çizilir. `ad` raporun ekrandaki adı, `dil` ekranın dili
 */
export async function RaporIndir({ rapor, ad, dil, ...suzgec }: { rapor: RaporAdi; ad: string; dil: Dil } & RaporSuzgeci) {
  const m = raporDosyaMetin(dil);
  const adres = raporAdresi(rapor, await currentBranchScope(), suzgec);
  return (
    <a href={adres} download className={buttonClass("secondary")} aria-label={m.indirEtiketi(ad)}>
      <Download size={16} aria-hidden="true" /> <span>{m.indir}</span>
    </a>
  );
}
