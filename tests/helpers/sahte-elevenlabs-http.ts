// ElevenLabs API'sinin kurulumda kullanılan uçları, HTTP düzeyinde ve bellekte: gerçek SDK'nın `fetch`'i yerine geçer
// (tests/asistan-ses-kurulum-db.test.ts; yerel panel denemesi). Gövdeler API'nin adlarıyla (snake_case) tutulur.

type Json = Record<string, unknown>;
const nesne = (v: unknown): v is Json => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const birlestir = (a: Json, b: Json): Json => {
  const o = { ...a };
  for (const [k, v] of Object.entries(b)) o[k] = nesne(v) && nesne(a[k]) ? birlestir(a[k], v) : v;
  return o;
};

const MODEL = { is_checkpoint: false, max_tokens_limit: 1, max_context_limit: 1, supports_image_input: false, supports_document_input: false, supports_parallel_tool_calls: true, available_service_tiers: ["standard"], deprecation_info: null };

export class SahteElevenLabsHttp {
  istekler: { yontem: string; yol: string; govde: Json | null }[] = [];
  ajanlar = new Map<string, Json>();
  araclar = new Map<string, Json>();
  gizliler: Json[] = [];
  modeller: Json[] = [
    { ...MODEL, llm: "claude-opus-5-5", available_reasoning_efforts: ["low", "medium", "high"] },
    { ...MODEL, llm: "claude-sonnet-5-5", available_reasoning_efforts: ["none", "low", "medium", "high"] },
    { ...MODEL, llm: "gpt-6.2-sol", available_reasoning_efforts: ["low", "medium", "high"] },
  ];
  /** Ajan gövdesi reddedilsin mi */
  reddet: (govde: Json) => boolean = () => false;
  private n = 0;

  ajanEkle(id: string, ad: string, conversation_config: Json, platform_settings: Json = {}, tags: string[] = []) {
    this.ajanlar.set(id, { agent_id: id, name: ad, tags, conversation_config, platform_settings, metadata: { created_at_unix_secs: 1, updated_at_unix_secs: 2 } });
  }
  get yazmalar() {
    return this.istekler.filter((i) => i.yontem !== "GET");
  }

  fetch = (async (girdi: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.href : girdi.url);
    return this.yanitla((init?.method ?? "GET").toUpperCase(), url, typeof init?.body === "string" ? init.body : null);
  }) as typeof fetch;

  yanitla(yontem: string, url: URL, ham: string | null): Response {
    const govde = ham ? (JSON.parse(ham) as Json) : null;
    const p = url.pathname;
    this.istekler.push({ yontem, yol: p, govde });
    const yanit = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    const aracYaniti = (id: string, tool_config: unknown) => ({ id, tool_config, access_info: { is_creator: true, creator_name: "x", creator_email: "x@ornek.test", role: "admin" }, usage_stats: { avg_latency_secs: 0 } });
    const toolIds = (a: Json) => ((((a.conversation_config as Json)?.agent as Json)?.prompt as Json)?.tool_ids ?? []) as string[];
    const [, ajanId] = /^\/v1\/convai\/agents\/([^/]+)$/.exec(p) ?? [];
    const [, aracId, bagli] = /^\/v1\/convai\/tools\/([^/]+)(\/dependent-agents)?$/.exec(p) ?? [];

    if (p === "/v1/convai/agents/create" && yontem === "POST") {
      const id = `agent_${++this.n}`;
      this.ajanEkle(id, String(govde!.name), govde!.conversation_config as Json, govde!.platform_settings as Json);
      return yanit({ agent_id: id });
    }
    if (ajanId) {
      const a = this.ajanlar.get(ajanId);
      if (!a) return yanit({ detail: { message: "agent not found" } }, 404);
      if (yontem === "PATCH") {
        if (this.reddet(govde!)) return yanit({ detail: { message: "not allowed" } }, 400);
        this.ajanlar.set(ajanId, birlestir(a, govde!));
      }
      return yanit(this.ajanlar.get(ajanId));
    }
    if (p === "/v1/convai/agents") return yanit({ agents: [], has_more: false });
    if (p === "/v1/convai/llm/list") {
      return yanit({ llms: this.modeller, default_deprecation_config: { warning_start_days: 1, fallback_start_days: 1, fallback_complete_days: 1, fallback_start_percentage: 1, fallback_complete_percentage: 1 } });
    }
    if (p === "/v1/convai/secrets") {
      if (yontem === "GET") return yanit({ secrets: this.gizliler });
      const g = { type: "stored", secret_id: `sec_${++this.n}`, name: govde!.name, used_by: { tools: [], agents: [], others: [], phone_numbers: [] } };
      this.gizliler.push(g);
      return yanit(g);
    }
    if (p === "/v1/convai/tools") {
      if (yontem === "POST") {
        const id = `tool_${++this.n}`;
        this.araclar.set(id, govde!.tool_config as Json);
        return yanit(aracYaniti(id, govde!.tool_config));
      }
      const kullanan = url.searchParams.get("used_by_agent_id") ?? url.searchParams.get("used_by_agent_ids");
      const ara = url.searchParams.get("search");
      const ids = kullanan ? toolIds(this.ajanlar.get(kullanan) ?? {}) : [...this.araclar.keys()];
      const secilen = ids.filter((id) => this.araclar.has(id) && (!ara || String(this.araclar.get(id)!.name).startsWith(ara)));
      return yanit({ tools: secilen.map((id) => aracYaniti(id, this.araclar.get(id))), has_more: false });
    }
    if (aracId && bagli) {
      const ajanlar = [...this.ajanlar].filter(([, a]) => toolIds(a).includes(aracId));
      return yanit({ agents: ajanlar.map(([id, a]) => ({ type: "available", id, name: a.name, created_at_unix_secs: 1, access_level: "admin", referenced_resource_ids: [] })), has_more: false });
    }
    if (aracId && yontem === "PATCH") {
      this.araclar.set(aracId, govde!.tool_config as Json);
      return yanit(aracYaniti(aracId, govde!.tool_config));
    }
    if (p === "/v1/workspace/webhooks") return yanit({ webhooks: [] });
    return yanit({ detail: "yok" }, 404);
  }
}
