import "server-only";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

/*
 * Panelin ElevenLabs'e giden iki işi (docs/ASISTAN-SES.md): oturum ucunda imzalı adres (signed URL) ve webhook'ta imza
 * doğrulama. Sunucu SDK'sı (@elevenlabs/elevenlabs-js); API anahtarı (ELEVENLABS_API_KEY) yalnız sunucuda, hiçbir yanıta
 * ve günlüğe yazılmaz. İmza doğrulaması SDK'nın `webhooks.constructEvent`'i (HMAC-SHA256, `t=…,v0=…` başlığı, 30 dakikalık
 * zaman damgası penceresi): elle HMAC yazılmaz.
 */

/** İmzalı adres isteğinin en uzun süresi */
const ISTEK_SURESI_SN = 8;

let istemci: ElevenLabsClient | null = null;

function el(): ElevenLabsClient {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY tanımsız");
  if (!istemci) istemci = new ElevenLabsClient({ apiKey, timeoutInSeconds: ISTEK_SURESI_SN, maxRetries: 1 });
  return istemci;
}

/** Ajanın imzalı adresi (15 dakika geçerli; ajanda `enable_auth` açık olmalı) */
export async function imzaliAdres(agentId: string): Promise<string> {
  const r = await el().conversationalAi.conversations.getSignedUrl({ agentId });
  return r.signedUrl;
}

let dogrulayici: ElevenLabsClient | null = null;

/** Webhook'un imzasını doğrular; geçersizse hata fırlatır. API anahtarı gerekmez (ağ çağrısı yok) */
export async function webhookDogrula(hamGovde: string, imza: string, gizli: string): Promise<unknown> {
  if (!dogrulayici) dogrulayici = new ElevenLabsClient({ apiKey: "dogrulama-icin-anahtar-gerekmez" });
  return dogrulayici.webhooks.constructEvent(hamGovde, imza, gizli);
}
