import { connection } from "next/server";

import { sozluguVer } from "@/server/perakende/sayim-telefon";

/**
 * Telefonun sayım sözlüğü (KP-48a; docs/MAGAZA-STOK.md › Telefonun okutma ucu › Sözlük): barkod → ürün adı, kimliği, birimi ve
 * nitelik özeti; stok ve fiyat yok. Koşullu (ETag). Kapı src/server/perakende/sayim-telefon.ts
 */
export async function GET(request: Request) {
  await connection();
  return sozluguVer(request);
}
