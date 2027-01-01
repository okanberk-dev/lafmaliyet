import { z } from "zod";

/*
 * Araçların zod şemasından ElevenLabs sunucu aracı (webhook tool) tanımı (docs/ASISTAN-SES.md › ElevenLabs tanımı).
 * Saf: ağ çağrısı yok, yalnız JSON üretir; betik scripts/elevenlabs-araclar.ts ve testler çağırır. Tek kaynak: uç ve
 * tanım aynı araç listesinden (src/server/asistan-ses/araclar.ts) ve aynı zod şemasından gelir; girdi uçta yine zod'dan
 * geçer (ElevenLabs'in şeması yalnız modele yol gösterir).
 *
 * - URL: `<kök>/api/asistan-ses/arac/<ad>`, yöntem POST, gövde JSON.
 * - Başlıklar: `X-Agent-Secret` ElevenLabs'te "Secret" türü (`{ secret_id }`: çalışma alanındaki gizli değerin kimliği;
 *   değer burada yok), `X-Asistan-Oturum` dinamik değişken türü (`{ variable_name: "secret__oturum" }`; API'nin
 *   ConvAIDynamicVariable biçimi). `secret__` önekli değişken modele gitmez, yalnız başlıkta kullanılır; düz metin
 *   "{{…}}" başlıkta doldurulmayabilir, bu yüzden kullanılmaz.
 * - Şema: ElevenLabs'in desteklediği alt küme (type, description, enum, items, properties, required). Sınırlar (en çok,
 *   biçim) yazılmaz; açıklamada zaten anlatılır, uç zod ile denetler. Her alanın açıklaması zorunludur: yoksa alan adı.
 */

export const ARAC_YOLU = "/api/asistan-ses/arac";
export const GIZLI_BASLIK = "X-Agent-Secret";
export const OTURUM_BASLIGI = "X-Asistan-Oturum";
/** Oturum belirtecinin ElevenLabs dinamik değişkeni: `secret__` önekli değişken modele gitmez, yalnız başlıkta kullanılır */
export const OTURUM_DEGISKENI = "secret__oturum";
/** Gizli değer kimliği verilmezse yer tutucu (kurulum betiği PEL-2'de gerçeğiyle değiştirir) */
export const GIZLI_KIMLIK_YER_TUTUCU = "AGENT_TOOL_SECRET";
export const YANIT_SURESI_SN = 20;

export interface ElevenLabsAlan {
  type: "string" | "number" | "integer" | "boolean" | "array" | "object";
  description: string;
  enum?: (string | number)[];
  items?: ElevenLabsAlan;
  properties?: Record<string, ElevenLabsAlan>;
  required?: string[];
}

export interface ElevenLabsAraci {
  type: "webhook";
  name: string;
  description: string;
  response_timeout_secs: number;
  api_schema: {
    url: string;
    method: "POST";
    /** Başlık değeri: düz metin, gizli değer (`secret_id`) ya da dinamik değişken (`variable_name`) */
    request_headers: Record<string, string | { secret_id: string } | { variable_name: string }>;
    request_body_schema: ElevenLabsAlan & { type: "object" };
  };
}

type Json = Record<string, unknown>;

const TURLER = new Set(["string", "number", "integer", "boolean", "array", "object"]);

/** `anyOf`/tür dizisinden null olmayan dal (isteğe bağlı alan) */
function tekDal(node: Json): Json {
  if (Array.isArray(node.anyOf)) {
    const dallar = (node.anyOf as Json[]).filter((d) => d.type !== "null");
    if (dallar.length === 1) return { ...dallar[0], description: node.description ?? dallar[0].description };
  }
  if (Array.isArray(node.type)) {
    const t = (node.type as string[]).filter((x) => x !== "null");
    if (t.length === 1) return { ...node, type: t[0] };
  }
  return node;
}

function alan(raw: Json, ad: string): ElevenLabsAlan {
  const node = tekDal(raw);
  const tur = (typeof node.type === "string" ? node.type : node.const !== undefined ? typeof node.const : "string") as string;
  if (!TURLER.has(tur)) throw new Error(`ElevenLabs'in desteklemediği tür: ${ad} (${tur})`);
  const description = typeof node.description === "string" && node.description.trim() ? node.description.trim() : ad;
  const out: ElevenLabsAlan = { type: tur as ElevenLabsAlan["type"], description };
  if (Array.isArray(node.enum)) out.enum = node.enum as (string | number)[];
  else if (node.const !== undefined) out.enum = [node.const as string | number];
  if (tur === "array" && node.items && typeof node.items === "object") out.items = alan(node.items as Json, `${ad} öğesi`);
  if (tur === "object") {
    const props = (node.properties ?? {}) as Record<string, Json>;
    out.properties = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, alan(v, k)]));
    const req = Array.isArray(node.required) ? (node.required as string[]) : [];
    if (req.length) out.required = req;
  }
  return out;
}

/**
 * zod girdi şeması → ElevenLabs gövde şeması. Alanı olmayan araçta da boş nesne şeması döner: ElevenLabs POST'lu
 * webhook aracında gövde şeması ister ("POST method requires request_body_schema", 422; 3 Aralık 2026 canlı kurulum).
 */
export function elevenLabsGovdeSemasi(schema: z.ZodType, aciklama: string): ElevenLabsAlan & { type: "object" } {
  const json = z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" }) as Json;
  const kok = alan(json, "girdi");
  if (kok.type !== "object") throw new Error("Araç girdisi nesne olmalı");
  return { ...kok, type: "object", description: aciklama, properties: kok.properties ?? {} };
}

export interface TanimSecenekleri {
  /** Panelin kökü (ör. https://panel.ornek.com); sonundaki / atılır */
  kok: string;
  /** ElevenLabs çalışma alanındaki AGENT_TOOL_SECRET gizli değerinin kimliği (yoksa yer tutucu) */
  gizliKimlik?: string;
  yanitSuresiSn?: number;
}

export function aracUrl(kok: string, ad: string): string {
  const k = kok.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/.test(k)) throw new Error("Kök adres http(s):// ile başlamalı");
  return `${k}${ARAC_YOLU}/${encodeURIComponent(ad)}`;
}

/** Girdinin kendi açıklaması: tek kısa söz. Aracın açıklaması buraya yinelenmez (önbellek soğukken her karakter ücretli) */
// dil-sabit: ajan okur
export const girdiAciklamasi = (ad: string) => `${ad} aracının girdisi`;

/** Tek aracın ElevenLabs tanımı */
export function elevenLabsAraci(arac: { name: string; description: string; inputSchema: z.ZodType }, s: TanimSecenekleri): ElevenLabsAraci {
  const govde = elevenLabsGovdeSemasi(arac.inputSchema, girdiAciklamasi(arac.name));
  return {
    type: "webhook",
    name: arac.name,
    description: arac.description,
    response_timeout_secs: s.yanitSuresiSn ?? YANIT_SURESI_SN,
    api_schema: {
      url: aracUrl(s.kok, arac.name),
      method: "POST",
      request_headers: {
        [GIZLI_BASLIK]: { secret_id: s.gizliKimlik?.trim() || GIZLI_KIMLIK_YER_TUTUCU },
        [OTURUM_BASLIGI]: { variable_name: OTURUM_DEGISKENI },
      },
      request_body_schema: govde,
    },
  };
}

/** Bütün araçların tanımı (araç listesinin sırasıyla) */
export function elevenLabsAraclari(araclar: readonly { name: string; description: string; inputSchema: z.ZodType }[], s: TanimSecenekleri): ElevenLabsAraci[] {
  return araclar.map((a) => elevenLabsAraci(a, s));
}
