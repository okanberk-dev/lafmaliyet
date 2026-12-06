import { connection } from "next/server";

import { belgeIstegi } from "@/server/asistan-ses/belge";
import { belgeDeps } from "@/server/asistan-ses/belge-varsayilan";

/*
 * Sesli asistan sekmesinde dosya ekleme: yalnız POST (docs/ASISTAN-SES.md › Dosya ekleme). Fotoğraf panelin kendi ucuyla
 * (/api/foto, tür fis) yüklenip okunur; bu uç önizlemeyi kurar ve mevcut onay kartını hazırlar, hiçbir kayıt yazmaz.
 * Yalnız yönetici; kapalıyken (sekmenin bayrağı) 404. Kurallar src/server/asistan-ses/belge.ts'te.
 */

export const maxDuration = 15;

export async function POST(request: Request) {
  await connection();
  return belgeIstegi(request, belgeDeps);
}
