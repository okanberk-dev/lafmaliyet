import { connection } from "next/server";

import { oturumIstegi } from "@/server/asistan-ses/oturum";
import { sesOturumDeps } from "@/server/asistan-ses/varsayilan";

/*
 * Asistanın (ElevenLabs ajanı) oturum ucu: yalnız POST (docs/ASISTAN-SES.md › Oturum ucu). Panel çerez oturumu ve aynı
 * köken; kapalıyken (ortam değişkenleri, ajan kimliği ya da Ayarlar'da kapalı) 404. Kurallar ve sıra
 * src/server/asistan-ses/oturum.ts'te. Yanıt önbelleğe alınmaz (imzalı adres ve belirteç).
 */

export const maxDuration = 15;

export async function POST(request: Request) {
  await connection();
  return oturumIstegi(request, sesOturumDeps);
}
