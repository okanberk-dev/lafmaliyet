import { connection } from "next/server";

import { belgeyiVer } from "@/server/perakende/sayim-telefon";

/**
 * Telefonun sayım ekranının verisi (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu): başlık, sayılan toplamlar ve bu
 * cihazın son okutmaları. Kör sayım: beklenen ve fark yok. Kapı src/server/perakende/sayim-telefon.ts
 */
export async function GET(request: Request) {
  await connection();
  return belgeyiVer(request);
}
