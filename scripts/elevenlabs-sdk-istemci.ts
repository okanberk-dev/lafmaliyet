// Kurulum betiğinin (scripts/elevenlabs-setup.ts) ElevenLabs istemcisi: ElevenLabs JS SDK'sıyla ince katman
// (src/server/asistan-ses/kurulum.ts › KurulumIstemcisi). Her yöntem tek SDK çağrısı; sayfalı listeler sonuna dek okunur.
// Gövdeler SDK'nın alan adlarıyla (camelCase) verilir, SDK API'nin snake_case biçimine çevirir. Testler (tests/asistan-ses-
// pel2.test.ts) bu katmanı gerçek SDK ve sahte `fetch` ile çalıştırıp API'ye giden alan adlarını sınar.

import type { ElevenLabs, ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

import type { Json, KurulumIstemcisi } from "../src/server/asistan-ses/kurulum";

/** SDK'nın yanıt nesnesi → düz JSON (Date ISO olur) */
const duz = (v: unknown): Json => JSON.parse(JSON.stringify(v ?? null)) as Json;

const durum = (e: unknown) => (e as { statusCode?: unknown })?.statusCode;

/** ElevenLabs JS SDK'sıyla ince istemci: her yöntem tek SDK çağrısı (sayfalı listeler sonuna dek) */
export function sdkIstemcisi(el: ElevenLabsClient): KurulumIstemcisi {
  const c = el.conversationalAi;
  return {
    async ajanGetir(agentId) {
      try {
        return duz(await c.agents.get(agentId));
      } catch (e) {
        if (durum(e) === 404) return null;
        throw e;
      }
    },
    async ajanAra(ad) {
      const out: { agentId: string; name: string }[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const r = await c.agents.list({ search: ad, pageSize: 100, cursor });
        out.push(...r.agents.map((a) => ({ agentId: a.agentId, name: a.name })));
        if (!r.hasMore || !r.nextCursor) break;
        cursor = r.nextCursor;
      }
      return out;
    },
    async ajaninAraclari(agentId) {
      const out: { id: string; toolConfig: Json }[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const r = await c.tools.list({ usedByAgentId: agentId, pageSize: 100, cursor });
        out.push(...r.tools.map((t) => ({ id: t.id, toolConfig: duz(t.toolConfig) })));
        if (!r.hasMore || !r.nextCursor) break;
        cursor = r.nextCursor;
      }
      return out;
    },
    async aracinAjanlari(toolId) {
      const out: string[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const r = await c.tools.getDependentAgents(toolId, { pageSize: 100, cursor });
        out.push(...r.agents.map((a) => (a.type === "available" ? a.id : "?")));
        if (!r.hasMore || !r.nextCursor) break;
        cursor = r.nextCursor;
      }
      return out;
    },
    async adliAraclar(ad) {
      const out: { id: string; toolConfig: Json }[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const r = await c.tools.list({ search: ad, pageSize: 100, cursor });
        out.push(...r.tools.map((t) => ({ id: t.id, toolConfig: duz(t.toolConfig) })));
        if (!r.hasMore || !r.nextCursor) break;
        cursor = r.nextCursor;
      }
      return out;
    },
    async gizliDegerler() {
      const out: { secretId: string; name: string; ajanlar: string[]; araclar: string[] }[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const r = await c.secrets.list({ pageSize: 100, dependencyLimit: 100, cursor });
        for (const s of r.secrets) {
          const ajanlar = s.usedBy.agents.map((a) => (a.type === "available" ? a.id : "?"));
          if (s.usedBy.agentsHasMore) ajanlar.push("?");
          out.push({ secretId: s.secretId, name: s.name, ajanlar, araclar: s.usedBy.tools.map((t) => (t.type === "available" ? t.id : "?")) });
        }
        if (!r.nextCursor) break;
        cursor = r.nextCursor;
      }
      return out;
    },
    async webhooklar() {
      const r = await el.webhooks.list();
      return r.webhooks.map((w) => ({ webhookId: w.webhookId, name: w.name, webhookUrl: w.webhookUrl }));
    },
    async llmler() {
      const r = await c.llm.list();
      return r.llms.map((x) => ({ llm: String(x.llm), eskiyor: Boolean(x.deprecationInfo?.isDeprecated || x.deprecationInfo?.isInWarningPeriod) }));
    },
    async ajanOlustur(govde) {
      const r = await c.agents.create(govde as unknown as ElevenLabs.conversationalAi.BodyCreateAgentV1ConvaiAgentsCreatePost);
      return { agentId: r.agentId };
    },
    async ajanGuncelle(agentId, govde) {
      await c.agents.update(agentId, govde as unknown as ElevenLabs.conversationalAi.UpdateAgentRequest);
    },
    async aracOlustur(govde) {
      const r = await c.tools.create(govde as unknown as ElevenLabs.ToolRequestModel);
      return { id: r.id };
    },
    async aracGuncelle(toolId, govde) {
      await c.tools.update(toolId, govde as unknown as ElevenLabs.ToolRequestModel);
    },
    async gizliOlustur(ad, deger) {
      const r = await c.secrets.create({ name: ad, value: deger });
      return { secretId: r.secretId };
    },
    async gizliGuncelle(secretId, ad, deger) {
      await c.secrets.update(secretId, { name: ad, value: deger });
    },
    async webhookOlustur(ad, url) {
      const r = await el.webhooks.create({ settings: { authType: "hmac", name: ad, webhookUrl: url } });
      return { webhookId: r.webhookId, gizli: r.webhookSecret ?? null };
    },
  };
}

