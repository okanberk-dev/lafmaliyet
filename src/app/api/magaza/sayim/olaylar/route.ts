import { connection } from "next/server";

import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { olaylariAl } from "@/server/perakende/sayim-telefon";

/**
 * Telefonun okutma ucu (KP-48a; sabit sözleşme docs/MAGAZA-STOK.md › Telefonun okutma ucu): sayımın okutmaları (en çok 200)
 * ya da tek elle düzeltme. Oturumla açılır, `stok.say` ister, önbelleğe alınmaz; aynı olay kimliği bir kez yazılır. Kapı ve
 * yanıt src/server/perakende/sayim-telefon.ts
 */
export const POST = kapsamliRota(async (request: Request) => {
  await connection();
  return olaylariAl(request);
});
