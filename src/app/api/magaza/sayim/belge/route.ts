import { connection } from "next/server";

import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { belgeyiVer } from "@/server/perakende/sayim-telefon";

/**
 * Telefonun sayım ekranının verisi (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu): başlık, sayılan toplamlar ve bu
 * cihazın son okutmaları. Kör sayım: beklenen ve fark yok. Kapı src/server/perakende/sayim-telefon.ts
 */
export const GET = kapsamliRota(async (request: Request) => {
  await connection();
  return belgeyiVer(request);
});
