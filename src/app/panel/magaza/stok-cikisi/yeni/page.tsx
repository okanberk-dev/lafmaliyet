import type { Metadata } from "next";

import { selectedBranchRow } from "@/server/branch-scope";
import { hazirBaslik } from "@/server/dil";
import { fisSayfaBasligi } from "@/server/magaza-basligi";

import { FisAcSayfasi } from "../../_fis/yeni";

/** Sekme başlığı şubenin dilinde */
export async function generateMetadata(): Promise<Metadata> {
  return hazirBaslik(await fisSayfaBasligi(await selectedBranchRow().catch(() => null), "cikis", "yeni"));
}

/** Yeni belge (KP-49): src/app/panel/magaza/_fis/yeni.tsx */
export default function StokCikisiAcPage() {
  return <FisAcSayfasi tur="cikis" />;
}
