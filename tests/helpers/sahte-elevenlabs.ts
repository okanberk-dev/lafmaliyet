// Bellekteki ElevenLabs (src/server/asistan-ses/kurulum.ts › KurulumIstemcisi): kurulum testlerinin sahte ağ katmanı
// (tests/asistan-ses-pel2.test.ts, tests/asistan-ses-kurulum.test.ts). Ağ yok; her yazma sayılır.

import { TELEFON_AJANI, type Json, type KurulumIstemcisi, type LlmSatiri } from "../../src/server/asistan-ses/kurulum";

export const WEBHOOK_GIZLI = "wsec_sahte-webhook-gizli-degeri-SIZMAMALI";

export interface SahteAjan extends Json {
  agentId: string;
  name: string;
}

/** Bellekteki ElevenLabs: telefon ajanı ve kendi aracı hazır; her yazma sayılır */
export class SahteElevenLabs implements KurulumIstemcisi {
  ajanlar = new Map<string, SahteAjan>();
  araclar = new Map<string, { id: string; toolConfig: Json; ajanlar: string[] }>();
  gizliler = new Map<string, { secretId: string; name: string; deger: string }>();
  webhooklarListesi: { webhookId: string; name: string; webhookUrl: string }[] = [];
  yazmaSayisi = 0;
  yazilanAjanlar: string[] = [];
  webhookIzniYok = false;
  /** Gizli değeri kendi ayarında (araç dışında) kullanan ajanlar */
  gizliAjanlari: string[] = [];
  /** Aynı anda süren `aracinAjanlari` sorgusu: şimdiki ve en çok */
  sorgu = { simdi: 0, enCok: 0 };
  sayac = 0;
  /** Her ağ çağrısı (okuma dahil) */
  cagrilar: string[] = [];
  /** Ajana giden gövdeler (oluşturma ve değiştirme), sırayla */
  ajanGovdeleri: Json[] = [];
  /** Ajan gövdesi reddedilsin mi: durum kodu döner (400, 403…) */
  reddet: (govde: Json) => number | null = () => null;
  /** Sunucunun sessizce yok saydığı alanlar (yazılır gibi görünür, geri okununca yoktur) */
  yokSay: (govde: Json) => Json = (g) => g;
  llmListesi: LlmSatiri[] = [
    { llm: "claude-opus-5-5", eskiyor: false, duzeyler: ["low", "medium", "high"] },
    { llm: "claude-sonnet-5-5", eskiyor: false, duzeyler: ["none", "low", "medium", "high"] },
    { llm: "gpt-6.2-sol", eskiyor: false, duzeyler: ["low", "medium", "high"] },
    { llm: "claude-haiku-4-5", eskiyor: false, duzeyler: [] },
    { llm: "gpt-eski", eskiyor: true },
  ];

  constructor() {
    this.ajanlar.set(TELEFON_AJANI, {
      agentId: TELEFON_AJANI,
      name: "Telefon",
      conversationConfig: { agent: { language: "tr", prompt: { prompt: "müşteri ajanı", toolIds: ["tool_tel"] } } },
      platformSettings: { workspaceOverrides: { webhooks: { postCallWebhookId: "wh_tel" } } },
      metadata: { createdAtUnixSecs: 1, updatedAtUnixSecs: 2 },
    });
    this.araclar.set("tool_tel", { id: "tool_tel", toolConfig: { type: "webhook", name: "siparis", description: "telefon" }, ajanlar: [TELEFON_AJANI] });
  }

  private yeniKimlik(on: string) {
    return `${on}_${++this.sayac}`;
  }

  /** Sunucunun yaptığı gibi: varsayılanlar eklenir (alt küme karşılaştırması bunları yok saymalı) */
  private sunucuBicimi(g: Json): Json {
    const cc = (g.conversationConfig ?? {}) as Json;
    const ps = (g.platformSettings ?? {}) as Json;
    const overrides = ((ps.overrides as Json)?.conversationConfigOverride ?? {}) as Json;
    return {
      ...g,
      conversationConfig: { ...cc, asr: { quality: "high", ...(cc.asr as Json) }, turn: { turnTimeout: 7, ...(cc.turn as Json) } },
      platformSettings: {
        ...ps,
        overrides: { conversationConfigOverride: { agent: { firstMessage: false, language: false, prompt: { prompt: false } }, tts: { voiceId: false }, ...overrides } },
      },
      metadata: { createdAtUnixSecs: 10, updatedAtUnixSecs: 10 + this.sayac },
    };
  }

  private birlestir(a: Json, b: Json): Json {
    const out: Json = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? this.birlestir(a[k] as Json, v as Json) : v;
    return out;
  }

  /** Hesapta hazır duran bir ajan (SDK biçiminde); kimliği döner */
  ajanEkle(agentId: string, name: string, conversationConfig: Json, ek: Json = {}): string {
    this.ajanlar.set(agentId, { agentId, name, tags: [], conversationConfig, platformSettings: {}, metadata: { updatedAtUnixSecs: 5 }, ...ek });
    return agentId;
  }

  private red(govde: Json) {
    const kod = this.reddet(govde);
    if (kod) throw Object.assign(new Error("Bad Request"), { statusCode: kod, body: { detail: { message: "ayar kabul edilmedi" } } });
  }

  async ajanGetir(id: string) {
    this.cagrilar.push(`ajanGetir ${id}`);
    const a = this.ajanlar.get(id);
    return a ? (JSON.parse(JSON.stringify(a)) as Json) : null;
  }
  async ajanAra(ad: string) {
    return [...this.ajanlar.values()].filter((a) => a.name.includes(ad)).map((a) => ({ agentId: a.agentId, name: a.name }));
  }
  async ajaninAraclari(agentId: string) {
    const ajan = this.ajanlar.get(agentId);
    const ids = ((((ajan?.conversationConfig as Json)?.agent as Json)?.prompt as Json)?.toolIds ?? []) as string[];
    return ids.map((id) => this.araclar.get(id)).filter((x): x is NonNullable<typeof x> => !!x).map((t) => ({ id: t.id, toolConfig: JSON.parse(JSON.stringify(t.toolConfig)) as Json }));
  }
  async aracinAjanlari(toolId: string) {
    this.cagrilar.push(`aracinAjanlari ${toolId}`);
    this.sorgu.enCok = Math.max(this.sorgu.enCok, ++this.sorgu.simdi);
    await new Promise((r) => setImmediate(r));
    this.sorgu.simdi--;
    const ids: string[] = [];
    for (const a of this.ajanlar.values()) if ((((((a.conversationConfig as Json)?.agent as Json)?.prompt as Json)?.toolIds ?? []) as string[]).includes(toolId)) ids.push(a.agentId);
    return ids;
  }
  async adliAraclar(ad: string) {
    return [...this.araclar.values()].filter((t) => String(t.toolConfig.name ?? "").startsWith(ad)).map((t) => ({ id: t.id, toolConfig: JSON.parse(JSON.stringify(t.toolConfig)) as Json }));
  }
  async gizliDegerler() {
    const kullanan = (secretId: string) => [...this.araclar.values()].filter((t) => JSON.stringify(t.toolConfig).includes(`"secretId":"${secretId}"`)).map((t) => t.id);
    return [...this.gizliler.values()].map((g) => ({ secretId: g.secretId, name: g.name, ajanlar: [...this.gizliAjanlari], araclar: kullanan(g.secretId) }));
  }
  async webhooklar() {
    if (this.webhookIzniYok) throw Object.assign(new Error("forbidden"), { statusCode: 403 });
    return this.webhooklarListesi.map((w) => ({ ...w }));
  }
  async llmler() {
    return this.llmListesi.map((x) => ({ ...x }));
  }
  async ajanOlustur(govde: Json) {
    this.yazmaSayisi++;
    this.ajanGovdeleri.push(govde);
    this.red(govde);
    const id = this.yeniKimlik("agent");
    this.ajanlar.set(id, { ...this.sunucuBicimi(this.yokSay(govde)), agentId: id, name: govde.name as string });
    this.yazilanAjanlar.push(id);
    return { agentId: id };
  }
  async ajanGuncelle(id: string, govde: Json) {
    this.yazmaSayisi++;
    this.yazilanAjanlar.push(id);
    this.ajanGovdeleri.push(govde);
    this.red(govde);
    const a = this.ajanlar.get(id)!;
    this.ajanlar.set(id, { ...(this.birlestir(a, this.yokSay(govde)) as SahteAjan), metadata: { createdAtUnixSecs: 10, updatedAtUnixSecs: 99 } });
  }
  async gercekZamanliKapat(id: string) {
    this.yazmaSayisi++;
    this.yazilanAjanlar.push(id);
    this.red({ conversationConfig: { realtime_model: null } });
    const a = this.ajanlar.get(id)!;
    (a.conversationConfig as Json).realtime_model = null;
  }
  async izinleriKapat(id: string, izinler: Json) {
    await this.ajanGuncelle(id, { platformSettings: { overrides: { conversationConfigOverride: izinler } } });
  }
  async aracOlustur(govde: Json) {
    this.yazmaSayisi++;
    const id = this.yeniKimlik("tool");
    const tc = govde.toolConfig as Json;
    const api = tc.apiSchema as Json;
    // Sunucu şemaya varsayılan alan ekler
    // İstemci aracında (PEL-3, "client" türü) apiSchema yok; sunucu parametre şemasına varsayılan alan ekler
    const toolConfig = api
      ? { ...tc, apiSchema: { ...api, contentType: "application/json", requestBodySchema: api.requestBodySchema ? { ...(api.requestBodySchema as Json), isSystemProvided: false } : undefined } }
      : { ...tc, parameters: { ...(tc.parameters as Json), isSystemProvided: false }, dynamicVariables: { dynamicVariablePlaceholders: {} } };
    this.araclar.set(id, { id, toolConfig, ajanlar: [] });
    return { id };
  }
  async aracGuncelle(id: string, govde: Json) {
    this.yazmaSayisi++;
    this.araclar.get(id)!.toolConfig = govde.toolConfig as Json;
  }
  async gizliOlustur(name: string, deger: string) {
    this.yazmaSayisi++;
    const secretId = this.yeniKimlik("sec");
    this.gizliler.set(secretId, { secretId, name, deger });
    return { secretId };
  }
  async gizliGuncelle(secretId: string, name: string, deger: string) {
    this.yazmaSayisi++;
    this.gizliler.set(secretId, { secretId, name, deger });
  }
  async webhookOlustur(name: string, webhookUrl: string) {
    this.yazmaSayisi++;
    const webhookId = this.yeniKimlik("wh");
    this.webhooklarListesi.push({ webhookId, name, webhookUrl });
    return { webhookId, gizli: WEBHOOK_GIZLI };
  }
}
