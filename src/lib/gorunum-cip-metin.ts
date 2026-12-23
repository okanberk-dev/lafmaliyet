/** Ekranın şube görünümü çipi (src/lib/branch-view.ts `viewChipText`, src/components/panel/branch-view-chip.tsx) kişinin dilinde */

import { katalog } from "./dil/katalog";

export const gorunumCipMetin = katalog("şube görünümü çipi", {
  tr: {
    subeGorunumu: (sube: string) => `${sube} görünümü`,
    firmayaGec: "Firma geneline geç",
    firmaGeneli: (sube: string) => `Firma geneli · ${sube} seçili`,
    /** Şubenin adı belirtme hâlinde ("Marina'yı") */
    yalniz: (subeyi: string) => `Yalnız ${subeyi} göster`,
    butunEkranlar: "Bütün ekranlar için:",
    hesabimda: "Hesabım › Şube görünümü",
  },
  en: {
    subeGorunumu: (sube) => `${sube} view`,
    firmayaGec: "Show the whole company",
    firmaGeneli: (sube) => `Whole company · ${sube} chosen`,
    yalniz: (sube) => `Show only ${sube}`,
    butunEkranlar: "For all screens:",
    hesabimda: "My account › Branch view",
  },
});
