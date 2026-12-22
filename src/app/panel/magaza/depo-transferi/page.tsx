import type { Metadata } from "next";

import { fisSayfaBasligi } from "@/lib/perakende/mal-kabul-metin";
import { selectedBranchRow } from "@/server/branch-scope";

import { FisListesiSayfasi } from "../_fis/liste";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata(): Promise<Metadata> {
  return { title: fisSayfaBasligi(await selectedBranchRow().catch(() => null), "transfer", "liste") };
}

/** Depo transferi listesi (İç depolar): src/app/panel/magaza/_fis/liste.tsx */
export default function DepoTransferiPage() {
  return <FisListesiSayfasi tur="transfer" />;
}
