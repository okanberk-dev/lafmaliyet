/**
 * Panel asistanının ucu, bağımlılıkları dışarıdan verilerek (saf: oturum, veritabanı ve Claude istemcisi `deps`'ten;
 * tests/panel-asistani.test.ts sahteleriyle sınar). Gerçek bağımlılıklar src/server/ai/assistant/service.ts'te, yol
 * src/app/api/asistan/route.ts'te.
 *
 * Sıra (POST): açık mı (ASISTAN_KAPALI) → aynı köken (tarayıcı POST'ta Origin'i hep yollar) → oturum (401) → yönetici ya
 * da müdür (403; personel düğmeyi hiç görmez; müdür kendi şubesinde, kendi araçlarıyla: AS1-6) → gövde (en çok 256 KB, şema: soru ≤ 4000, geçmiş ≤ 20 mesaj, açık ekran; 400) →
 * kapı (anahtar, Ayarlar › Fotoğraftan okuma, yönetici başına günlük sınır; 503 / 429) → ai_calls'a "running" satırı →
 * akış. Akış satır satır JSON'dur (src/lib/assistant/protocol.ts); bitince satır maliyetle kapanır. Sorunun ve yanıtın
 * METNİ hiçbir yere yazılmaz; sunucu günlüğüne yalnız hata kodu ve Anthropic'in istek kimliği düşer.
 *
 * İşlem araçları (docs/ASISTAN-ISLEMLER.md) bu uçta yalnız onay kartı hazırlar (`card` olayı) ya da belirsizlikte seçenekli
 * soru sorar (`question` olayı): hiçbir eylem burada
 * çağrılmaz (eylemler refresh() çağırır, Route Handler'da hata fırlatır). Yazım kartın Onayla düğmesinin sunucu
 * eyleminde.
 */

import { kisaSoz } from "@/lib/assistant/ad-gecer";
import { errorTag } from "@/lib/assistant/error-tag";
import { asistanHata } from "@/lib/assistant/hata-metin";
import { pageContextLine, type AssistantPage } from "@/lib/assistant/page-context";
import { sinirMetin } from "@/lib/assistant/sinir-metin";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { ASSISTANT_LIMITS, assistantRequest, encodeEvent, type AssistantEvent } from "@/lib/assistant/protocol";

import { kapsamliKisiOf } from "../../kapsam-kosulu";
import { gecmisKapsamda } from "../arac-kapisi";
import type { AiErrorCode } from "../run";
import { ASSISTANT_DEEP, assistantErrorText, runAssistant, type AssistantClient, type AssistantOutcome, type AssistantTiming } from "./loop";
import type { OpToolContext } from "./op-tools";
import { SYSTEM_PROMPT } from "./prompt";
import type { AssistantTool, ToolContext } from "./tool-adapter";

export type AssistantState = "on" | "nokey" | "off" | "cap";

export interface AssistantStatus {
  state: AssistantState;
  usedToday: number;
  cap: number;
}

export interface AssistantUser {
  id: number;
  role: "admin" | "manager" | "staff";
  /** Müdürün şubesi (oturumdan; AS1-6): okumalar ve kartlar bu şubeye kilitli. Yöneticide yok */
  branchId?: string | null;
}

/** Bir isteğin kurulumu: istemci, araçlar, araç bağlamı, değişken bağlam metni ve okumaların şube kapsamı */
export interface AssistantSetup {
  client: AssistantClient;
  /** Sistem istemi (önbellekli sabit blok); verilmezse yöneticininki (SYSTEM_PROMPT). Müdürün kendi istemi var (AS1-6) */
  system?: string;
  tools: readonly AssistantTool[];
  toolCtx: ToolContext;
  context: string;
  /** Kişinin hafıza bloğu (yalnız yöneticide, kaydı varsa; docs/ASISTAN-ISLEMLER.md § 1.21) */
  memory?: string | null;
  /** Araçların okuması bu sarmalayıcının içinde çalışır (seçili şube; withBranchScope) */
  scoped<T>(fn: () => Promise<T>): Promise<T>;
}

/** Sesten gelen isteğin sınırı: deneme modunda yalnız deneme şubesi */
export interface SesKoprusu {
  yalnizSube?: string;
}

export interface AssistantDeps {
  /** ASISTAN_KAPALI=1 değilse true */
  enabled(): boolean;
  sameOrigin(request: Request): boolean;
  /** Soranın dili (istekDili): retlerin, hataların ve kartların yazısı. Verilmezse Türkçe */
  dil?(): Promise<Dil>;
  user(): Promise<AssistantUser | null>;
  status(userId: number, opts?: { ses?: boolean }): Promise<AssistantStatus>;
  /**
   * ai_calls'a "running" satırı; kimliği. Sayım ve ekleme atomik: günlük sınır dolduysa (derin analizde 2 hak
   * kalmadıysa) satır açılmaz, null
   */
  start(userId: number, opts: { deep: boolean; ses?: boolean }): Promise<number | null>;
  /** Satırı sonuçla kapatır (maliyet, token, süre; metin yok) */
  finish(callId: number, outcome: AssistantOutcome, ms: number): Promise<void>;
  /**
   * İsteğin kurulumu; `page` açık ekran (şubesi okumaların kapsamıdır: service.ts), `me` soran (müdürün araçları, istemi ve
   * kilitli şubesi: AS1-6)
   */
  setup(page?: AssistantPage, me?: AssistantUser, ses?: SesKoprusu): Promise<AssistantSetup>;
  /**
   * Sesten gelen istek (docs/ASISTAN-SES.md › Yazılı asistana köprü): sesli asistan bu kişiye açık mı, görüşme onun ve
   * ekran hâlâ görüşmenin şubesinde mi. Verilmezse köprü yok (404)
   */
  sesIzni?(me: AssistantUser, oturum: string, page?: AssistantPage): Promise<({ ok: true } & SesKoprusu) | { ok: false; status: number; error: string }>;
  /**
   * Sohbete eklenen fiş fotoğrafının veri bloğu (src/server/assistant-ops/receipt.ts chatReceiptBlock): fotoğraf bu
   * kullanıcının, fiş türünde ve bağlanmamışsa okunan değerler; değilse kullanıcıya gösterilecek metin (soru sayılmaz).
   * `page`: açık ekran; okumanın parası ekranın şubesinin (service.ts, araçların kapsamıyla aynı kural)
   */
  receipt?(userId: number, photoId: number, page?: AssistantPage): Promise<{ ok: true; text: string } | { ok: false; error: string }>;
  timing?: Partial<AssistantTiming>;
  onToolError?: (tool: string, e: unknown) => void;
}

const NO_STORE = { "Cache-Control": "private, no-store" };

/** Döngü dışında beklenmeyen hata (kayıt kapansın diye) */
const UNEXPECTED: AssistantOutcome = {
  done: null,
  // dil-sabit: yapay zekâ kaydı
  error: { code: "connection", detail: "Beklenmeyen hata", status: null },
  cost: { costUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, fallback: false, priceKnown: true },
  servedModel: null,
  stopReason: null,
  requestId: null,
  apiCalls: 0,
  toolCalls: 0,
};

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: NO_STORE });

const soranDili = async (deps: AssistantDeps): Promise<Dil> => (deps.dil ? deps.dil().catch(() => "tr" as const) : "tr");

const notFound = (dil: Dil) => json(404, { error: asistanHata(dil).bulunamadi });

/** Kapının durumu → hata yanıtı (açıksa null) */
function gateRefusal(s: AssistantStatus, dil: Dil): Response | null {
  if (s.state === "on") return null;
  const code = s.state as AiErrorCode;
  return json(s.state === "cap" ? 429 : 503, { error: assistantErrorText(code, s.cap, dil), code: s.state, left: Math.max(0, s.cap - s.usedToday) });
}

/** Derin analize hak yetmiyor (2 soru sayılır): olağan soru yine sorulabilir; kapının durumu değişmez */
function deepRefusal(s: AssistantStatus, dil: Dil): Response {
  const left = Math.max(0, s.cap - s.usedToday);
  return json(429, { error: asistanHata(dil).derin(ASSISTANT_DEEP.weight, left), code: "deep_cap", left });
}

/** Kimlik ve rol: yanıt (hata) ya da yönetici / şubesi olan müdür (AS1-6) */
async function admin(deps: AssistantDeps, dil: Dil): Promise<Response | AssistantUser> {
  const user = await deps.user();
  if (!user) return json(401, { error: asistanHata(dil).oturum });
  // yönetici-kapsamı: muaf personelin ve müdürün reddi; kanalı kapalı sınırlı yöneticide user null döner (service.ts), yukarıda 401 olur
  if (user.role !== "admin" && !(user.role === "manager" && user.branchId)) return json(403, { error: asistanHata(dil).rol });
  return user;
}

/** GET: panelin açılışında asistanın durumu (yönetici ve müdür) */
export async function handleAssistantGet(deps: AssistantDeps): Promise<Response> {
  const dil = await soranDili(deps);
  if (!deps.enabled()) return notFound(dil);
  const me = await admin(deps, dil);
  if (me instanceof Response) return me;
  const s = await deps.status(me.id);
  return json(200, { state: s.state, left: Math.max(0, s.cap - s.usedToday), cap: s.cap, message: s.state === "on" ? null : assistantErrorText(s.state as AiErrorCode, s.cap, dil) });
}

/** Gövde: en çok ASSISTANT_LIMITS.bodyBytes bayt (büyük gövde belleğe alınmaz) */
async function readBody(request: Request): Promise<unknown | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > ASSISTANT_LIMITS.bodyBytes) return null;
  const text = await request.text().catch(() => null);
  if (text === null || Buffer.byteLength(text) > ASSISTANT_LIMITS.bodyBytes) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** POST: soru → akış */
export async function handleAssistantPost(request: Request, deps: AssistantDeps): Promise<Response> {
  const dil = await soranDili(deps);
  const m = asistanHata(dil);
  if (!deps.enabled()) return notFound(dil);
  if (!deps.sameOrigin(request)) return json(403, { error: m.gecersizIstek });
  const me = await admin(deps, dil);
  if (me instanceof Response) return me;
  const raw = await readBody(request);
  if (raw === null) return json(400, { error: m.gecersizIstek });
  const parsed = assistantRequest.safeParse(raw);
  // dil-sabit: İngilizcesi hata katmanından
  if (!parsed.success) return json(400, { error: cozHata(parsed.error.issues[0]?.message ?? "Geçersiz istek", dil) });
  // Sesten gelen istek: sesli asistanın kapısı ve görüşmesi; sonrası yazılı asistanla aynı, sayacı ve hafızası ayrı
  const { kanal, oturum } = parsed.data;
  let ses: SesKoprusu | undefined;
  if (kanal === "ses") {
    if (!deps.sesIzni || !oturum) return notFound(dil);
    const izin = await deps.sesIzni(me, oturum, parsed.data.page);
    if (!izin.ok) return json(izin.status, { error: cozHata(izin.error, dil) });
    ses = izin.yalnizSube !== undefined ? { yalnizSube: izin.yalnizSube } : {};
  }
  const sayac = ses ? { ses: true } : {};
  const status = await deps.status(me.id, sayac);
  const refused = gateRefusal(status, dil);
  if (refused) return refused;
  // Derin analiz günlük sınıra 2 soru sayılır: tek hak kaldıysa yalnız olağan soru sorulabilir (kapı kapanmaz)
  const { deep } = parsed.data;
  const weight = deep ? ASSISTANT_DEEP.weight : 1;
  if (deep && status.cap - status.usedToday < weight) return deepRefusal(status, dil);
  // Fiş fotoğrafı (docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı): soru sayılmadan önce denetlenir; okunan değerler mesajın
  // sonuna veri bloğu olarak eklenir (geçmişe gitmez: tarayıcı fotoğrafı sohbette tuttukça her istekte yeniden gelir)
  let attachment = "";
  // Fiş kartları (kasadan çıkan, harcama) yöneticinin: müdürün asistanında fiş eklenmez (düğmesi de çizilmez)
  // yönetici-kapsamı: muaf müdürün reddi
  if (parsed.data.photo && me.role !== "admin") return json(400, { error: m.fisYonetici, code: "photo" });
  // Şubelerle sınırlı yöneticide fiş kapalı: numaraya bakılmaz, olmayan fiş ile başkasınınki aynı yanıtı alır
  if (parsed.data.photo && kapsamliKisiOf()) return json(400, { error: sinirMetin(dil).kapali, code: "photo" });
  if (parsed.data.photo) {
    const r = deps.receipt ? await deps.receipt(me.id, parsed.data.photo.id, parsed.data.page) : { ok: false as const, error: m.fisKapali };
    if (!r.ok) return json(400, { error: r.error, code: "photo" });
    attachment = r.text;
  }

  const setup = await deps.setup(parsed.data.page, me, ses);
  const callId = await deps.start(me.id, { deep, ...sayac });
  // Kapıdan sonra aynı anda gelen başka bir soru sınırı doldurduysa (sayım ve ekleme start'ta atomik)
  if (callId === null) {
    if (deep) {
      const now = await deps.status(me.id);
      if (now.state === "on") return deepRefusal(now, dil);
    }
    return gateRefusal({ state: "cap", usedToday: status.cap, cap: status.cap }, dil)!;
  }
  // Bu soru sayıldı: bugün kalan hak
  const left = Math.max(0, status.cap - status.usedToday - weight);
  const stop = new AbortController();
  const onClientAbort = () => stop.abort();
  request.signal?.addEventListener("abort", onClientAbort, { once: true });
  const encoder = new TextEncoder();
  const t0 = Date.now();

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AssistantEvent) => {
        try {
          controller.enqueue(encoder.encode(encodeEvent(e)));
        } catch {
          // Tarayıcı bağlantıyı kapattı
        }
      };
      let outcome: AssistantOutcome | null = null;
      // İşlem araçlarının bağlamı: soran (yönetici ya da müdür), kartı ve seçenekli soruyu akışa koyan işlevler, bu yanıtın kart sayacı
      // (yanıtta en çok bir kart), konuşma (netleştirme kullanıcının sözüne bakar; hiçbir yere yazılmaz)
      const { message, gecmisTemiz, takip } = parsed.data;
      // Şubelerle sınırlı yöneticide başka kapsamda yazılmış geçmiş düşer
      const history = gecmisKapsamda(parsed.data.kapsam) ? parsed.data.history : [];
      // Dış metin (dis-metin.ts): fiş, işareti olmayan geçmiş ve yapıştırılmış olabilecek uzun ileti baştan sayılır
      const disMetin = {
        okundu: attachment !== "" || ((history.length > 0 || ses !== undefined) && !gecmisTemiz) || ![message, ...history.filter((t) => t.role === "user").map((t) => t.text)].every(kisaSoz),
      };
      const toolCtx: OpToolContext = {
        ...setup.toolCtx,
        dil,
        user: { id: me.id, role: me.role, ...(me.role === "manager" ? { branchId: me.branchId ?? null } : {}) },
        emitCard: (card) => send({ type: "card", card }),
        emitQuestion: (question) => send({ type: "question", question }),
        cards: { count: 0 },
        // Seste istek yalnız son sözdür: geçmişin yazdığı bir soru zinciri önceki sözü isteğe katamaz
        turns: ses ? [{ role: "user", text: message }] : [...history, { role: "user", text: message }],
        ...(takip ? { takip } : {}),
        ...(ses ? { kanal: "ses" as const, ...ses } : {}),
        disMetin,
      };
      try {
        outcome = await setup.scoped(() =>
          runAssistant(setup.client, {
            // dil-sabit: model okur
            system: setup.system ?? SYSTEM_PROMPT,
            // Değişken blok (önbellek işaretinden sonra): tarih, şube ve açık ekranın tek satırı
            context: [setup.context, pageContextLine(parsed.data.page, kapsamliKisiOf() !== null)].filter(Boolean).join("\n"),
            memory: setup.memory,
            tools: setup.tools,
            toolCtx,
            disMetin,
            history,
            message: attachment ? `${message}\n\n${attachment}` : message,
            deep,
            emit: send,
            signal: stop.signal,
            timing: deps.timing,
            onToolError: deps.onToolError,
            // Yanıt gövdesinin hata metni (istek kimliği ve API iletisi; istemin hiçbir parçası yok)
            onStrictRejected: (e) => console.warn(`[asistan] strict dilbilgisi reddedildi, tur strict'siz yeniden gönderildi · ${e instanceof Error ? e.message.slice(0, 300) : ""}`),
          }),
        );
        if (outcome.error) send({ type: "error", code: outcome.error.code, message: assistantErrorText(outcome.error.code, undefined, dil), left });
        else send({ type: "done", reason: outcome.done ?? "end", left, ...(disMetin.okundu ? {} : { temiz: true as const }) });
      } catch (e) {
        console.error("[asistan] beklenmeyen hata", errorTag(e));
        send({ type: "error", code: "error", message: m.beklenmeyen, left });
      } finally {
        request.signal?.removeEventListener("abort", onClientAbort);
        try {
          // Beklenmeyen hatada da satır "running" kalmaz
          await deps.finish(callId, outcome ?? UNEXPECTED, Date.now() - t0);
        } catch (e) {
          console.error("[asistan] kayıt kapanmadı", callId, errorTag(e));
        }
        try {
          controller.close();
        } catch {
          // zaten kapalı
        }
      }
    },
    cancel() {
      stop.abort();
    },
  });

  return new Response(body, {
    headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" },
  });
}
