import type { Metadata } from "next";

import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { fisSayfaBasligi } from "@/server/magaza-basligi";

import { FisBelgeSayfasi } from "../../_fis/belge";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata({ params }: PageProps<"/panel/magaza/depo-transferi/[id]">): Promise<Metadata> {
  const [{ id }, sube] = await Promise.all([params, selectedBranchRow().catch(() => null)]);
  return hazirBaslik(await fisSayfaBasligi(sube, "transfer", id));
}

/** Transferin ekranı (İç depolar): src/app/panel/magaza/_fis/belge.tsx */
export default function DepoTransferiBelgePage({ params }: PageProps<"/panel/magaza/depo-transferi/[id]">) {
  return <FisBelgeSayfasi tur="transfer" params={params} />;
}
