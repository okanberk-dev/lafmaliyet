import { ISTEMCI_ARAC_TANIMLARI } from "@/lib/asistan-ses/istemci-araclari";

import { elevenLabsGovdeSemasi, type ElevenLabsAlan } from "./elevenlabs";

/*
 * Sesli asistanın istemci araçlarının (sayfaAc, formDoldur, kartiGoster) ElevenLabs tanımı ("client" türü araç;
 * docs/ASISTAN-SES.md › Ekran). Tek kaynak: ad, açıklama ve şema src/lib/asistan-ses/istemci-araclari.ts'ten; tarayıcı
 * aynı zod şemasıyla doğrular. Kurulum betiği (kurulum.ts › kur, `istemciAraclari`) bunları ajana bağlar. Ağ yok.
 */

/** İstemci aracının yanıtı için en çok bekleme (sn) */
export const ISTEMCI_YANIT_SURESI_SN = 10;

export interface ElevenLabsIstemciAraci {
  type: "client";
  name: string;
  description: string;
  parameters: ElevenLabsAlan & { type: "object" };
  expects_response: true;
  response_timeout_secs: number;
}

export function istemciAracTanimlari(): ElevenLabsIstemciAraci[] {
  return ISTEMCI_ARAC_TANIMLARI.map((t) => {
    const govde = elevenLabsGovdeSemasi(t.inputSchema, t.description);
    if (!govde) throw new Error(`İstemci aracının girdisi boş: ${t.name}`);
    return { type: "client", name: t.name, description: t.description, parameters: govde, expects_response: true, response_timeout_secs: ISTEMCI_YANIT_SURESI_SN };
  });
}
