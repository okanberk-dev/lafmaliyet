/*
 * Kurulumun ElevenLabs istemcisi: ElevenLabs JS SDK'sıyla ince katman (kurulum.ts › KurulumIstemcisi). Betik
 * (scripts/elevenlabs-setup.ts) ve Ayarlar › Asistan'daki düğme (kurulum-sunucu.ts) aynı katmanı kullanır; "server-only"
 * yok: testler gerçek SDK ve sahte `fetch` ile çalıştırıp API'ye giden alan adlarını sınar. Her yöntem tek SDK çağrısı;
 * sayfalı listeler sonuna dek okunur. Gövdeler SDK'nın alan adlarıyla (camelCase) verilir, SDK API'nin snake_case biçimine
 * çevirir (tanımadığı alanı sessizce atar: kurulum bu yüzden yazdıktan sonra geri okur).
 */

import { ElevenLabsEnvironment, type ElevenLabs, type ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

import type { Json, KurulumIstemcisi } from "./kurulum";

/** SDK'nın yanıt nesnesi → düz JSON (Date ISO olur) */
const duz = (v: unknown): Json => JSON.parse(JSON.stringify(v ?? null)) as Json;

/** Yazma yeniden denenmez: yanıtı kaybolan oluşturma ikinci bir araç ya da ajan doğurmasın */
const TEK_DENEME = { maxRetries: 0 } as const;

const durum = (e: unknown) => (e as { statusCode?: unknown })?.statusCode;

/**
 * SDK gövdeyi göndermeden denetler: bilmediği değerde (ör. listesinde olmayan olay) istek çıkmadan JsonError atar. Kurulum
 * bunu ElevenLabs'in reddi gibi karşılasın (ayar atlanır, kurulum düşmez)
 */
async function sdkYaz<T>(is: () => PromiseLike<T>): Promise<T> {
  try {
    return await is();
  } catch (e) {
    if (e instanceof Error && e.name === "JsonError") throw Object.assign(new Error("SDK"), { statusCode: 422, body: { detail: { message: e.message } } });
    throw e;
  }
}

/** SDK alan adı → API alan adı ("firstMessage" → "first_message"; API'nin adıyla kalmış alan değişmez) */
const apiAdlari = (v: unknown): unknown =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/[A-Z]/g, (h) => `_${h.toLowerCase()}`), apiAdlari(x)])) : v;

/** ElevenLabs JS SDK'sıyla ince istemci: her yöntem tek SDK çağrısı (sayfalı listeler sonuna dek) */
export function sdkIstemcisi(el: ElevenLabsClient): KurulumIstemcisi {
  const c = el.conversationalAi;
  /** SDK'nın tanımadığı ajan alanı: gövde API'nin adlarıyla, aynı anahtar ve adresle gider */
  const ajanaHam = async (agentId: string, govde: Json, hata: string) => {
    const r = await el.fetch(
      `${ElevenLabsEnvironment.Production}/v1/convai/agents/${encodeURIComponent(agentId)}`,
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) },
      TEK_DENEME,
    );
    if (!r.ok) throw Object.assign(new Error(hata), { statusCode: r.status, body: await r.json().catch((e) => ({ detail: `yanıt okunamadı (${e instanceof Error ? e.name : "hata"})` })) });
  };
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
          const araclar = s.usedBy.tools.map((t) => (t.type === "available" ? t.id : "?"));
          if (s.usedBy.toolsHasMore) araclar.push("?");
          out.push({ secretId: s.secretId, name: s.name, ajanlar, araclar });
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
      return r.llms.map((x) => {
        // SDK'nın türünde olmayan alanlar yanıtta API'nin adıyla kalır
        const ham = x as unknown as Json;
        const duzeyler = ham.availableReasoningEfforts ?? ham.available_reasoning_efforts;
        const izin = ham.isApprovedForWorkspace ?? ham.is_approved_for_workspace;
        return {
          llm: String(x.llm),
          eskiyor: Boolean(x.deprecationInfo?.isDeprecated || x.deprecationInfo?.isInWarningPeriod),
          kapali: izin === false,
          ...(duzeyler === undefined ? {} : { duzeyler: Array.isArray(duzeyler) ? duzeyler.map(String) : [] }),
        };
      });
    },
    async ajanOlustur(govde) {
      const r = await sdkYaz(() => c.agents.create(govde as unknown as ElevenLabs.conversationalAi.BodyCreateAgentV1ConvaiAgentsCreatePost, TEK_DENEME));
      return { agentId: r.agentId };
    },
    async ajanGuncelle(agentId, govde) {
      await sdkYaz(() => c.agents.update(agentId, govde as unknown as ElevenLabs.conversationalAi.UpdateAgentRequest, TEK_DENEME));
    },
    async gercekZamanliKapat(agentId) {
      await ajanaHam(agentId, { conversation_config: { realtime_model: null } }, "Sesli model kapatılamadı");
    },
    async izinleriKapat(agentId, izinler) {
      await ajanaHam(agentId, { platform_settings: { overrides: { conversation_config_override: apiAdlari(izinler) } } }, "İzinler kapatılamadı");
    },
    async aracOlustur(govde) {
      const r = await c.tools.create(govde as unknown as ElevenLabs.ToolRequestModel, TEK_DENEME);
      return { id: r.id };
    },
    async aracGuncelle(toolId, govde) {
      await sdkYaz(() => c.tools.update(toolId, govde as unknown as ElevenLabs.ToolRequestModel, TEK_DENEME));
    },
    async gizliOlustur(ad, deger) {
      const r = await c.secrets.create({ name: ad, value: deger }, TEK_DENEME);
      return { secretId: r.secretId };
    },
    async gizliGuncelle(secretId, ad, deger) {
      await c.secrets.update(secretId, { name: ad, value: deger }, TEK_DENEME);
    },
    async webhookOlustur(ad, url) {
      const r = await el.webhooks.create({ settings: { authType: "hmac", name: ad, webhookUrl: url } }, TEK_DENEME);
      return { webhookId: r.webhookId, gizli: r.webhookSecret ?? null };
    },
  };
}

