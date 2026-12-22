import type { Metadata } from "next";

import { fisSayfaBasligi } from "@/lib/perakende/mal-kabul-metin";
import { selectedBranchRow } from "@/server/branch-scope";

import { FisAcSayfasi } from "../../_fis/yeni";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata(): Promise<Metadata> {
  return { title: fisSayfaBasligi(await selectedBranchRow().catch(() => null), "transfer", "yeni") };
}

/** Transfer aç (İç depolar): src/app/panel/magaza/_fis/yeni.tsx */
export default function DepoTransferiAcPage() {
  return <FisAcSayfasi tur="transfer" />;
}
