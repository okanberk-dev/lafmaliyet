import { readTools, type ReadToolDeps } from "@/server/ai/assistant/read-tools";
import type { ToolDef } from "@/server/mcp/tools";

import type { SesAraci } from "./kapi";
import { SES_ARAC_ADLARI } from "./matris";

/*
 * Asistanın (ElevenLabs ajanı) araçları: TEK KAYNAK, iki tüketici (uç src/app/api/asistan-ses/arac/[ad]/route.ts ve
 * ElevenLabs tanımını üreten betik scripts/elevenlabs-araclar.ts). Araçlar yeniden yazılmaz: panel asistanının okuma
 * araçları (src/server/ai/assistant/read-tools.ts) ve Claude bağlantısının araçları (src/server/mcp/tools.ts) olduğu
 * gibi sarılır; yalnız rol matrisindeki (matris.ts) adlar, matrisin sırasıyla alınır. Onay kartlı işlem araçları
 * (op-tools.ts) ve işlem rehberi buraya hiç gelmez.
 */

/** Matristeki adlarla araçlar: okuma araçları (verilen okuyucularla) + Claude bağlantısının araçları */
export function sesAraclari(deps: ReadToolDeps, mcp: readonly ToolDef[]): SesAraci[] {
  const hepsi = [...readTools(deps), ...mcp] as unknown as SesAraci[];
  return SES_ARAC_ADLARI.map((ad) => {
    const t = hepsi.find((x) => x.name === ad);
    if (!t) throw new Error(`Asistan aracı bulunamadı: ${ad}`);
    return t;
  });
}
