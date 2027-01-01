import type { ElevenLabs, ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

import { panelinAjaniMi } from "./kurulum";
import { PLS_DOSYA_ADI, YabanciAjanHatasi, type TelaffuzIstemcisi } from "./telaffuz";

/*
 * Telaffuz sözlüğünün ElevenLabs istemcisi (src/server/asistan-ses/telaffuz.ts › TelaffuzIstemcisi): ElevenLabs JS SDK'sıyla
 * ince katman, her yöntem tek SDK çağrısı. "server-only" yok: testler (tests/asistan-ses-pel5.test.ts) gerçek SDK ve
 * sahte `fetch` ile çalıştırıp API'ye giden yolları ve alan adlarını sınar. SDK yöntemleri (2.80.0):
 * `pronunciationDictionaries.createFromFile` (POST /v1/pronunciation-dictionaries/add-from-file),
 * `pronunciationDictionaries.rules.set` (POST /v1/pronunciation-dictionaries/{id}/set-rules; yeni sürüm),
 * `conversationalAi.agents.get` / `update` (PATCH /v1/convai/agents/{id}).
 */

const durum = (e: unknown) => (e as { statusCode?: unknown })?.statusCode;

export function telaffuzSdkIstemcisi(el: ElevenLabsClient): TelaffuzIstemcisi {
  return {
    async sozlukOlustur(ad, pls) {
      const r = await el.pronunciationDictionaries.createFromFile({
        name: ad,
        file: { data: Buffer.from(pls, "utf8"), filename: PLS_DOSYA_ADI, contentType: "application/pls+xml" },
      });
      return { sozlukId: r.id, surumId: r.versionId };
    },
    async kurallariYaz(sozlukId, kurallar) {
      try {
        const r = await el.pronunciationDictionaries.rules.set(sozlukId, { rules: kurallar });
        return { sozlukId: r.id, surumId: r.versionId };
      } catch (e) {
        if (durum(e) === 404) return null;
        throw e;
      }
    },
    async ajaninSozlukleri(agentId) {
      try {
        const a = await el.conversationalAi.agents.get(agentId);
        if (!panelinAjaniMi(a)) throw new YabanciAjanHatasi();
        const l = a.conversationConfig?.tts?.pronunciationDictionaryLocators ?? [];
        return l.map((x) => ({ pronunciationDictionaryId: x.pronunciationDictionaryId, ...(x.versionId ? { versionId: x.versionId } : {}) }));
      } catch (e) {
        if (durum(e) === 404) return null;
        throw e;
      }
    },
    async ajanaBagla(agentId, govde) {
      await el.conversationalAi.agents.update(agentId, govde as unknown as ElevenLabs.conversationalAi.UpdateAgentRequest);
    },
  };
}
