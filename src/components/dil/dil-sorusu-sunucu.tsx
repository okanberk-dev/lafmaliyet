import type { CurrentUser } from "@/server/auth/dal";
import { dilOnerisi } from "@/server/dil-cerez";

import { DilSorusuKutusu } from "./dil-sorusu";

/** Girişte dil düğmesini kullanan kişinin bir kezlik sorusu; soru yoksa hiçbir şey çizilmez (docs/DIL.md › Ortak cihaz) */
export async function DilSorusu({ kisi, konsol }: { kisi: CurrentUser; konsol?: boolean }) {
  const dil = await dilOnerisi(kisi);
  return dil ? <DilSorusuKutusu dil={dil} konsol={konsol} /> : null;
}
