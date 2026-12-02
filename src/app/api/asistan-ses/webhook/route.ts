import { connection } from "next/server";

import { sesWebhookDeps } from "@/server/asistan-ses/varsayilan";
import { webhookIstegi } from "@/server/asistan-ses/webhook";

/*
 * ElevenLabs'in görüşme sonrası webhook'u: yalnız POST (docs/ASISTAN-SES.md › Görüşme kaydı). Çerez okunmaz: kimlik
 * `ElevenLabs-Signature` imzasından (SDK constructEvent, ELEVENLABS_WEBHOOK_SECRET). Ortam eksikse ya da Ayarlar'da asistan
 * kapalıysa 404;
 * imzasız, bozuk ya da eski imzalı istek 401; yalnız panelin ajanının dökümü saklanır. Kurallar
 * src/server/asistan-ses/webhook.ts'te.
 */

export const maxDuration = 15;

export async function POST(request: Request) {
  await connection();
  return webhookIstegi(request, sesWebhookDeps);
}
