import type { Metadata } from "next";

import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { fisSayfaBasligi } from "@/server/magaza-basligi";

import { FisListesiSayfasi } from "../_fis/liste";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await fisSayfaBasligi(await selectedBranchRow().catch(() => null), "transfer", "liste"));
}

/** Depo transferi listesi (İç depolar): src/app/panel/magaza/_fis/liste.tsx */
export default function DepoTransferiPage() {
  return <FisListesiSayfasi tur="transfer" />;
}
