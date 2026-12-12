import type { Metadata } from "next";

import { fisSayfaBasligi } from "@/lib/perakende/mal-kabul-metin";
import { selectedBranchRow } from "@/server/branch-scope";

import { FisBelgeSayfasi } from "../../_fis/belge";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata({ params }: PageProps<"/panel/magaza/stok-cikisi/[id]">): Promise<Metadata> {
  const [{ id }, sube] = await Promise.all([params, selectedBranchRow().catch(() => null)]);
  return { title: fisSayfaBasligi(sube, "cikis", id) };
}

/** Belgenin ekranı (KP-49): src/app/panel/magaza/_fis/belge.tsx */
export default function StokCikisiBelgePage({ params }: PageProps<"/panel/magaza/stok-cikisi/[id]">) {
  return <FisBelgeSayfasi tur="cikis" params={params} />;
}
