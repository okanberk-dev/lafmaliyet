import { connection } from "next/server";

import { islemIstegi } from "@/server/asistan-ses/islem";
import { islemDeps } from "@/server/asistan-ses/islem-varsayilan";

/*
 * Sesli asistanın iş ucu: yalnız POST (docs/ASISTAN-SES.md › Sesle iş yapma). Kişinin tarayıcısı çağırır; onay kartı hazırlar,
 * hiçbir kaydı değiştirmez. Yalnız yönetici; sekmenin bayrağı kapalıyken 404. Kurallar src/server/asistan-ses/islem.ts'te.
 */

export const maxDuration = 20;

export async function POST(request: Request) {
  await connection();
  return islemIstegi(request, islemDeps);
}
