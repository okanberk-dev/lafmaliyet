import { connection } from "next/server";

import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { durumuVer } from "@/server/perakende/sayim-telefon";

/**
 * Mağaza belgesinin durumu (docs/MAGAZA-STOK.md › Kasayı bekleyen sayfa): kasanın işini bekleyen sayfa durum değişince kendini
 * yeniler. Rakam taşımaz (kör sayım). Kapı src/server/perakende/sayim-telefon.ts
 */
export const GET = kapsamliRota(async (request: Request) => {
  await connection();
  return durumuVer(request);
});
