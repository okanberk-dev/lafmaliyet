import type { Metadata } from "next";

import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { fisSayfaBasligi } from "@/server/magaza-basligi";

import { FisListesiSayfasi } from "../_fis/liste";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await fisSayfaBasligi(await selectedBranchRow().catch(() => null), "mal_kabul", "liste"));
}

/** Mal kabul listesi (KP-49): src/app/panel/magaza/_fis/liste.tsx */
export default function MalKabulPage() {
  return <FisListesiSayfasi tur="mal_kabul" />;
}
