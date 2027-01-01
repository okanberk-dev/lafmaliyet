import { createHash } from "node:crypto";

import { TOOLS, type ToolDef } from "@/server/mcp/tools";

import { AKIL_YURUTME, LLM_ADAYLARI, sabitGruplar, TTS_ADAYLARI, YEDEK_BEKLEME_SN, YEDEK_LLMLER } from "./ajan-ayarlari";
import { sesAraclari } from "./araclar";
import { GORUSME_EN_COK_SN } from "./bayrak";
import { elevenLabsAraclari, GIZLI_KIMLIK_YER_TUTUCU, type ElevenLabsAraci } from "./elevenlabs";
import { istemciAracTanimlari, type ElevenLabsIstemciAraci } from "./istemci-tanimi";
import { DEGISKEN_YER_TUTUCULARI, istenenOverride, sabitJson, SISTEM_ISTEMI } from "./kurulum";

/*
 * Kurulumun kod tarafındaki tanımı: araçlar (gerçek araç listesinden) ve imza (docs/ASISTAN-SES.md › Kurulum). Betik ve
 * Ayarlar › Asistan'daki düğme aynı tanımı kullanır. İmza, son kurulumda saklananla karşılaştırılır: farklıysa kart
 * ElevenLabs'e sormadan "Güncelleme var" der. Ağ ve veritabanı yok: araç okuyucuları hiç çağrılmaz.
 */

const cagrilmaz = () => {
  throw new Error("Tanım üretilirken okuyucu çağrılmaz"); // dil-sabit: geliştirici hatası
};

export interface KurulumTanimi {
  araclar: (gizliKimlik: string) => ElevenLabsAraci[];
  istemciAraclari: ElevenLabsIstemciAraci[];
  /** Kod tarafındaki kurulumun imzası (sha256); dinleme sözcükleri (panelin adları) imzaya girmez */
  imza: () => string;
}

/** Panelin kökü `kok` için araç tanımları ve kurulumun imzası */
export function kurulumTanimi(kok: string): KurulumTanimi {
  const deps = new Proxy({}, { get: () => cagrilmaz }) as Parameters<typeof sesAraclari>[0];
  const liste = sesAraclari(deps, TOOLS as unknown as readonly ToolDef[]);
  const araclar = (gizliKimlik: string) => elevenLabsAraclari(liste, { kok, gizliKimlik });
  const istemciAraclari = istemciAracTanimlari();
  const imza = () =>
    createHash("sha256")
      .update(
        sabitJson({
          istem: SISTEM_ISTEMI,
          degiskenler: DEGISKEN_YER_TUTUCULARI,
          araclar: araclar(GIZLI_KIMLIK_YER_TUTUCU),
          istemciAraclari,
          modeller: { llm: LLM_ADAYLARI[0], duzey: AKIL_YURUTME, yedek: YEDEK_LLMLER, bekleme: YEDEK_BEKLEME_SN, tts: TTS_ADAYLARI[0] },
          ayarlar: sabitGruplar(null).map((g) => g.adaylar[0]),
          izinler: istenenOverride(null),
          sure: GORUSME_EN_COK_SN,
        }),
      )
      .digest("hex");
  return { araclar, istemciAraclari, imza };
}
