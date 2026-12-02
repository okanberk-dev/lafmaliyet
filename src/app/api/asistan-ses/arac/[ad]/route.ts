import type { NextRequest } from "next/server";

import { aracIstegi } from "@/server/asistan-ses/kapi";
import { sesAracDeps } from "@/server/asistan-ses/varsayilan";

/*
 * Asistanın (ElevenLabs ajanı) sunucu aracı ucu: yalnız POST, yalnız okuma araçları (docs/ASISTAN-SES.md). Kapalıyken
 * (ortam değişkenleri yok ya da Ayarlar'da kapalı) 404; kapı ve araçlar src/server/asistan-ses/kapi.ts'te. Çerez
 * okunmaz: kimlik `X-Agent-Secret` ve `X-Asistan-Oturum` başlıklarından.
 */

export const maxDuration = 30;

export async function POST(request: NextRequest, ctx: RouteContext<"/api/asistan-ses/arac/[ad]">) {
  const { ad } = await ctx.params;
  return aracIstegi(request, ad, sesAracDeps);
}
