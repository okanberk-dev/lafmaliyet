import { errorTag } from "@/lib/assistant/error-tag";

import { asistanSesAyariOku, type AsistanSesAyari } from "./bayrak";
import type { AsistanKanali } from "./belirtec";

/*
 * ElevenLabs'in görüşme sonrası webhook'u (docs/ASISTAN-SES.md › Görüşme kaydı; EL1 planı §4 madde 6). Saf: imza
 * doğrulayıcı ve kayıt dışarıdan verilir (gerçekleri src/server/asistan-ses/varsayilan.ts; testler sahte
 * bağımlılıkla çağırır).
 *
 * Sıra:
 * 1. Uç ancak oturum ucuyla aynı koşulda açık: ELEVENLABS_WEBHOOK_SECRET ve ELEVENLABS_PANEL_AGENT_ID tanımlı, ortamın
 *    geri kalanı hazır (asistanSesAyariOku: API anahtarı, iki gizli değer) ve Ayarlar'da asistan AÇIK. Değilse 404 (uç
 *    yokmuş gibi; gövde okunmaz, hiçbir şey saklanmaz). Asistan kapalıyken gelen dökümler böylece birikmez.
 * 2. Gövde HAM okunur (en çok GOVDE_EN_UZUN); `ElevenLabs-Signature` başlığı SDK'nın `constructEvent`'iyle doğrulanır
 *    (HMAC-SHA256 ve zaman damgası; elle HMAC yazılmaz). İmzasız, bozuk imzalı ya da zaman damgası eski istek 401.
 * 3. Yalnız `post_call_transcription` işlenir; başka olay (ses, başlatma hatası) 200 ile yok sayılır, ses saklanmaz.
 * 4. Yalnız `agent_id === ELEVENLABS_PANEL_AGENT_ID` saklanır: başka ajanın (telefon ajanının müşteri görüşmeleri)
 *    dökümü ASLA saklanmaz, 200 ile yok sayılır.
 * 5. Saklanan: tarih, kişi (oturum kaydından; modele giden zararsız `oturum_kimligi` ile), rol, kanal, süre, araç
 *    çağrılarının sayısı ve adları, maliyet (kredi; varsa LLM kredisi ve USD), durum ve hata (yalnız metadata.error ya da
 *    "failed" durumundan; olağan bitiş nedeni, ör. "Client disconnected: 1000", hata sayılmaz), döküm (yalnız rol, metin
 *    ve araç adı). Dinamik değişkenler, `secret__` önekliler ve başlatma verisi (conversation_initiation_client_data)
 *    SAKLANMAZ; metinde `secret__…` ya da belirtece benzeyen dize geçerse "[gizli]" olur.
 * 6. `conversation_id` ile tekilleşir (aynı olay iki kez gelirse tek satır). Yanıt hızlı 200.
 */

/** Ham gövdenin en uzun boyu (bayt): uzun dökümler sığsın, Vercel'in istek sınırının altında */
export const GOVDE_EN_UZUN = 4 * 1024 * 1024;
/** Döküm sınırları */
export const DOKUM_EN_COK_SATIR = 400;
export const DOKUM_METIN_EN_UZUN = 4_000;
export const ARAC_ADI_EN_COK = 200;
/** Webhook'un imza başlığı */
export const IMZA_BASLIGI = "elevenlabs-signature";
/** Oturum ucunun verdiği, modele zararsız oturum kimliğinin dinamik değişkeni */
export const OTURUM_KIMLIGI_DEGISKENI = "oturum_kimligi";

export interface DokumSatiri {
  rol: "kullanici" | "asistan";
  metin: string;
  araclar?: string[];
}

export interface GorusmeKaydi {
  conversationId: string;
  oturumId: number | null;
  userId: number | null;
  userName: string | null;
  rol: string | null;
  kanal: AsistanKanali | null;
  baslangic: Date | null;
  sureSn: number | null;
  aracSayisi: number;
  aracAdlari: string[];
  kredi: number | null;
  llmKredi: number | null;
  usd: number | null;
  durum: string | null;
  hata: string | null;
  dokum: DokumSatiri[];
}

export interface WebhookOturumu {
  id: number;
  userId: number | null;
  userName: string;
  rol: string;
  kanal: AsistanKanali;
}

export interface WebhookDeps {
  env: Record<string, string | undefined>;
  /** Ayarlar › Asistan (asistan.settings): kapalıysa uç 404 */
  ayar: () => Promise<AsistanSesAyari>;
  /** SDK'nın constructEvent'i: imza ya da zaman damgası geçersizse hata fırlatır */
  dogrula: (hamGovde: string, imza: string, gizli: string) => Promise<unknown>;
  oturumBul: (kimlik: string) => Promise<WebhookOturumu | null>;
  kaydet: (k: GorusmeKaydi) => Promise<"yeni" | "vardi">;
  /** Sunucu günlüğü (testte susturulur); gizli değer, imza ve gövde yazılmaz */
  uyar?: (neden: string, bilgi?: Record<string, string | number | null>) => void;
}

const BASLIK = { "Cache-Control": "no-store" } as const;
const yanit = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: BASLIK });

type Json = Record<string, unknown>;
const nesne = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const sayi = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const metin = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Metindeki gizli görünen dizeler: `secret__…` değişken adları ve oturum belirtecine benzeyen dizeler */
const GIZLI_KALIP = [/secret__[\w-]*/gi, /[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{43}/g];

/** Döküm metni: gizli görünen dizeler "[gizli]", boy sınırlı */
export function dokumMetni(v: string): string {
  let out = v;
  for (const re of GIZLI_KALIP) out = out.replace(re, "[gizli]");
  return out.slice(0, DOKUM_METIN_EN_UZUN);
}

const ARAC_ADI = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * Olayın `data`'sından saklanacak kayıt (oturum bağlantısı hariç): yalnız izinli alanlar okunur; dinamik değişkenler ve
 * başlatma verisi kayda girmez (oturum kimliği yalnız `oturumKimligiOf` ile ayrıca okunur ve saklanmaz)
 */
export function gorusmeKaydiOf(data: Json): Omit<GorusmeKaydi, "oturumId" | "userId" | "userName" | "rol" | "kanal"> & { yaziMi: boolean | null } {
  const meta = nesne(data.metadata) ?? {};
  const charging = nesne(meta.charging) ?? {};
  const transcript = Array.isArray(data.transcript) ? data.transcript.slice(0, DOKUM_EN_COK_SATIR) : [];
  const aracAdlari: string[] = [];
  let aracSayisi = 0;
  const dokum: DokumSatiri[] = [];
  for (const raw of transcript) {
    const t = nesne(raw);
    if (!t) continue;
    const rol = t.role === "user" ? "kullanici" : t.role === "agent" ? "asistan" : null;
    if (!rol) continue;
    const araclar: string[] = [];
    for (const c of Array.isArray(t.tool_calls) ? t.tool_calls : []) {
      const ad = nesne(c)?.tool_name;
      aracSayisi++;
      if (typeof ad === "string" && ARAC_ADI.test(ad)) {
        araclar.push(ad);
        if (aracAdlari.length < ARAC_ADI_EN_COK) aracAdlari.push(ad);
      }
    }
    const m = typeof t.message === "string" ? dokumMetni(t.message.trim()) : "";
    if (!m && !araclar.length) continue;
    dokum.push({ rol, metin: m, ...(araclar.length ? { araclar } : {}) });
  }
  const bas = sayi(meta.start_time_unix_secs);
  const sure = sayi(meta.call_duration_secs);
  const fiat = sayi(meta.cost_fiat);
  const llmPrice = sayi(charging.llm_price);
  const platformPrice = sayi(charging.platform_price);
  const usd = fiat ?? (llmPrice !== null || platformPrice !== null ? (llmPrice ?? 0) + (platformPrice ?? 0) : null);
  const err = nesne(meta.error);
  const durum = metin(data.status, 40);
  // Hata yalnız metadata.error'dan; o yoksa ve durum "failed" ise bitiş nedeni (ya da "hata"). Olağan bitişin nedeni
  // (termination_reason: "Client disconnected: 1000", "end_call tool was called." gibi) hata değildir, saklanmaz
  const hata = err
    ? [sayi(err.code), metin(err.reason, 300)].filter((x) => x !== null).join(" ") || "hata"
    : durum === "failed"
      ? (metin(meta.termination_reason, 300) ?? "hata")
      : null;
  return {
    conversationId: String(data.conversation_id),
    baslangic: bas !== null ? new Date(bas * 1000) : null,
    sureSn: sure !== null ? Math.max(0, Math.round(sure)) : null,
    aracSayisi,
    aracAdlari,
    kredi: sayi(meta.cost),
    llmKredi: sayi(charging.llm_charge),
    usd,
    durum,
    hata,
    dokum,
    yaziMi: typeof meta.text_only === "boolean" ? meta.text_only : null,
  };
}

/** Oturum kimliği: başlatma verisinin dinamik değişkenlerinden (yalnız bağlantı için okunur, saklanmaz) */
export function oturumKimligiOf(data: Json): string | null {
  const v = nesne(nesne(data.conversation_initiation_client_data)?.dynamic_variables)?.[OTURUM_KIMLIGI_DEGISKENI];
  return typeof v === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(v) ? v : null;
}

async function hamGovde(req: Request): Promise<string | null> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(len) && len > GOVDE_EN_UZUN) return null;
  try {
    const text = await req.text();
    return Buffer.byteLength(text) > GOVDE_EN_UZUN ? null : text;
  } catch {
    return null;
  }
}

/** POST /api/asistan-ses/webhook */
export async function webhookIstegi(req: Request, deps: WebhookDeps): Promise<Response> {
  const gizli = deps.env.ELEVENLABS_WEBHOOK_SECRET?.trim();
  const ajan = deps.env.ELEVENLABS_PANEL_AGENT_ID?.trim();
  if (!gizli || !ajan) return yanit(404, { error: "not_found" });
  // Ortamın tamamı hazır ve Ayarlar'da asistan açık değilse uç yok (oturum ucuyla aynı bayrak; ayar okunamazsa kapalı)
  if (!(await asistanSesAyariOku(deps.env, deps.ayar))) return yanit(404, { error: "not_found" });
  const uyar = deps.uyar ?? ((neden, bilgi) => console.warn("[asistan-ses webhook]", neden, bilgi ? JSON.stringify(bilgi) : ""));
  const imza = req.headers.get(IMZA_BASLIGI);
  if (!imza) {
    uyar("imza-yok");
    return yanit(401, { error: "imza" });
  }
  const ham = await hamGovde(req);
  if (ham === null) return yanit(413, { error: "govde" });
  let olay: unknown;
  try {
    olay = await deps.dogrula(ham, imza, gizli);
  } catch (e) {
    uyar("imza", { hata: errorTag(e) });
    return yanit(401, { error: "imza" });
  }
  const o = nesne(olay);
  if (!o || o.type !== "post_call_transcription") return yanit(200, { tamam: true, islendi: false });
  const data = nesne(o.data);
  if (!data || typeof data.conversation_id !== "string" || !data.conversation_id.trim() || data.conversation_id.length > 200) return yanit(200, { tamam: true, islendi: false });
  // Yalnız panelin ajanı: telefon ajanının (ve başka her ajanın) müşteri dökümü saklanmaz
  if (data.agent_id !== ajan) {
    uyar("baska-ajan");
    return yanit(200, { tamam: true, islendi: false });
  }
  const { yaziMi, ...kayit } = gorusmeKaydiOf(data);
  const kimlik = oturumKimligiOf(data);
  try {
    const oturum = kimlik ? await deps.oturumBul(kimlik) : null;
    const sonuc = await deps.kaydet({
      ...kayit,
      oturumId: oturum?.id ?? null,
      userId: oturum?.userId ?? null,
      userName: oturum?.userName ?? null,
      rol: oturum?.rol ?? null,
      // Mikrofonla geçen görüşme, oturumu yazılı açılmış olsa da seslidir: harcaması sesin sınırına girer
      kanal: yaziMi === false ? "sesli" : (oturum?.kanal ?? (yaziMi ? "yazili" : null)),
    });
    return yanit(200, { tamam: true, islendi: true, yeni: sonuc === "yeni" });
  } catch (e) {
    // Kayıt yazılamadı: 500 (ElevenLabs yeniden dener; tekilleşme ikinci yazmayı engeller)
    console.error("[asistan-ses webhook] kayıt", errorTag(e));
    return yanit(500, { error: "kayit" });
  }
}
