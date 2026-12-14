import type { Metadata } from "next";

import { fisSayfaBasligi } from "@/lib/perakende/mal-kabul-metin";
import { selectedBranchRow } from "@/server/branch-scope";

import { FisListesiSayfasi } from "../_fis/liste";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata(): Promise<Metadata> {
  return { title: fisSayfaBasligi(await selectedBranchRow().catch(() => null), "cikis", "liste") };
}

/** Stok çıkışı listesi (KP-49): src/app/panel/magaza/_fis/liste.tsx */
export default function StokCikisiPage() {
  return <FisListesiSayfasi tur="cikis" />;
}
