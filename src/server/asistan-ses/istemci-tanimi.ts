import { z } from "zod";

import { ISTEMCI_ARAC_TANIMLARI } from "@/lib/asistan-ses/istemci-araclari";
import { KOPRU_TANIMLARI, opAracTanimlari, PANEL_ASISTANI_ARACI } from "@/lib/asistan-ses/op-araclari";

import { elevenLabsGovdeSemasi, girdiAciklamasi, type ElevenLabsAlan } from "./elevenlabs";

/*
 * Sesli asistanın istemci araçlarının ElevenLabs tanımı ("client" türü araç; docs/ASISTAN-SES.md › Ekran ve Sesle iş yapma).
 * Ekran araçları (sayfaAc, formDoldur, kartiGoster) src/lib/asistan-ses/istemci-araclari.ts'ten, iş araçları op-araclari.ts'ten
 * (o da panelin iş kataloğundan) üretilir; burada ayrı liste yok. Kurulum (kurulum.ts › kur, `istemciAraclari`) bunları ajana
 * bağlar. Ağ yok.
 */

/** Ekran aracının yanıtı için en çok bekleme (sn) */
export const ISTEMCI_YANIT_SURESI_SN = 10;
/** Kart açan araç: tarayıcı en geç 25 sn'de yanıt verir (is-oturumu.ts) */
export const KART_YANIT_SURESI_SN = 30;
/** Yazılı asistana köprü: tarayıcı en geç 110 sn'de yanıt verir. Hizmetin üst sınırı */
export const KOPRU_YANIT_SURESI_SN = 120;

export interface ElevenLabsIstemciAraci {
  type: "client";
  name: string;
  description: string;
  parameters: ElevenLabsAlan & { type: "object" };
  expects_response: true;
  response_timeout_secs: number;
}

/** ElevenLabs şeması kalıp (pattern) taşımaz: tarih, ay ve saatin biçimi açıklamaya yazılır, yoksa model "1 Ocak" yollar */
// dil-sabit: ajan okur
const BICIMLER: readonly [ad: string, ornek: string][] = [
  ["YYYY-AA-GG", "2027-01-15"],
  ["YYYY-AA", "2027-01"],
  ["SS:DD", "09:30"],
];

/** Alanın tek kabul ettiği biçim; serbest metinse null */
function bicimi(sema: z.ZodType): string | null {
  const gecer = (v: unknown) => sema.safeParse(v).success;
  if (gecer("abc")) return null;
  return BICIMLER.find(([, ornek]) => gecer(ornek))?.[0] ?? null;
}

function tanim(t: { name: string; description: string; inputSchema: z.ZodObject }, sureSn: number): ElevenLabsIstemciAraci {
  const govde = elevenLabsGovdeSemasi(t.inputSchema, girdiAciklamasi(t.name));
  for (const [ad, alan] of Object.entries(govde.properties ?? {})) {
    const bicim = alan.type === "string" && !alan.enum ? bicimi(t.inputSchema.shape[ad] as z.ZodType) : null;
    if (bicim && !alan.description.includes(bicim)) alan.description = `${alan.description} (${bicim})`;
  }
  return { type: "client", name: t.name, description: t.description, parameters: govde, expects_response: true, response_timeout_secs: sureSn };
}

/** Ekran araçları, kart açan iş araçları, köprü ve kart durumu */
export function istemciAracTanimlari(): ElevenLabsIstemciAraci[] {
  return [
    ...ISTEMCI_ARAC_TANIMLARI.map((t) => tanim(t, ISTEMCI_YANIT_SURESI_SN)),
    ...opAracTanimlari().map((t) => tanim(t, KART_YANIT_SURESI_SN)),
    ...KOPRU_TANIMLARI.map((t) => tanim(t, t.name === PANEL_ASISTANI_ARACI ? KOPRU_YANIT_SURESI_SN : KART_YANIT_SURESI_SN)),
  ];
}
