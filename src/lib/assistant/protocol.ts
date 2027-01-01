/*
 * Panel asistanının tarayıcı ↔ sunucu sözleşmesi (saf; ikisi de kullanır, tests/panel-asistani.test.ts; docs/ASISTAN.md):
 * isteğin gövdesi ve sınırları, akışın olayları (satır satır JSON) ve tarayıcıda tutulan geçmişten giden kısım.
 *
 * Geçmiş tarayıcıda durur (sessionStorage, kullanıcıya özel anahtar); sunucu hiçbir mesajı saklamaz. Her istekte yalnız
 * önceki turların GÖRÜNEN metni gider (soru ve yanıt; araç çağrısı, araç sonucu, düşünme bloğu yok). Sunucu bu metni
 * olduğu gibi Claude'a verir; içindekini doğrulamaz, yalnız biçimini ve boyunu sınar (aşağıdaki şema).
 */

import { z } from "zod";

import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";

import { cardHistoryLine, isOpCard, isOpStatus, isVerifyState, planStepsOf, restoreSteps, type OpCard, type OpCardState } from "./ops";
import { kartSatirlariTurkce } from "./kart-satiri";
import { assistantPage } from "./page-context";
import { isQuestion, questionLine, type Question } from "./question";
import { sohbetMetin } from "./sohbet-metin";

export const ASSISTANT_LIMITS = {
  /** Kullanıcının bir mesajı (karakter) */
  message: 4000,
  /** Geçmişteki bir asistan yanıtı (karakter; daha uzunu tarayıcıda sonundan kısaltılır) */
  reply: 8000,
  /** Geçmişte en çok bu kadar mesaj (soru + yanıt; 10 tur). Daha eskisi tarayıcıda düşer */
  history: 20,
  /** İstek gövdesi (bayt) */
  bodyBytes: 256 * 1024,
} as const;

/** Yönetici başına günde en çok bu kadar soru (src/server/ai/claude.ts assistantStatus; ai_calls feature "asistan") */
export const ASSISTANT_DAILY_CAP = 60;

/** Derin analiz sorusu günlük sınıra bu kadar soru sayılır (src/server/ai/assistant/loop.ts ASSISTANT_DEEP.weight) */
export const ASSISTANT_DEEP_WEIGHT = 2;

/**
 * Asistan bu kurulumda açık mı: ASISTAN_KAPALI=1 ise düğme çizilmez, uç 404 döner (yalnız asistanı kapatır; fotoğraftan
 * okuma açık kalır). Sunucuda okunur (panel düzeni ve uç)
 */
export function assistantEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ASISTAN_KAPALI !== "1";
}

const turn = z
  .object({
    role: z.enum(["user", "assistant"]),
    text: z.string().trim().min(1, zMetin(sohbetMetin, (m) => m.istek.bosMesaj)),
  })
  .strict();

export type AssistantTurn = z.output<typeof turn>;

/**
 * İsteğin gövdesi: yeni soru, önceki turlar ve açık ekran (yol, seçili ay / gün; isteğe bağlı). Geçmiş soruyla başlar, soru ve yanıt sırayla gelir, yanıtla biter
 * (yeni soru ayrı alanda). Soru en çok 4000, yanıt en çok 8000 karakter, geçmiş en çok 20 mesaj.
 */
export const assistantRequest = z
  .object({
    message: z.string().trim().min(1, zMetin(sohbetMetin, (m) => m.istek.soruBos)).max(ASSISTANT_LIMITS.message, zMetin(sohbetMetin, (m) => m.istek.soruUzun(ASSISTANT_LIMITS.message))),
    history: z.array(turn).max(ASSISTANT_LIMITS.history, zMetin(sohbetMetin, (m) => m.istek.gecmisUzun(ASSISTANT_LIMITS.history))).default([]),
    /** Açık ekran (page-context.ts): bozuksa soru reddedilmez, alan düşer */
    page: assistantPage.optional().catch(undefined),
    /** Derin analiz (efor high, daha çok araç turu; günlük sınıra 2 soru sayılır; loop.ts ASSISTANT_DEEP) */
    deep: z.boolean().default(false),
    /**
     * Geçmişteki yanıtların hiçbiri dış metin okumadı ve fiş eklenmedi (sohbetTemizMi). Alan yoksa geçmiş dış metinli sayılır:
     * hiçbir iş kendiliğinden yapılmaz (eski sekme, cihazdaki geçmişten açılan sohbet)
     */
    gecmisTemiz: z.literal(true).optional(),
    /** İleti asistanın önerdiği cümle (takip önerisi düğmesi; takipIletisi): bu turda hiçbir iş sorulmadan yapılmaz */
    takip: z.literal(true).optional(),
    /**
     * Sohbete eklenen fiş fotoğrafı (src/lib/assistant/receipt.ts): yalnız kimlik; fotoğrafı ve okumasını sunucu kendisi
     * okur ve denetler (bu kullanıcının, fiş türünde, bağlanmamış), okunan değerler mesaja veri bloğu olarak eklenir
     */
    photo: z.object({ id: z.number().int().positive() }).strict().optional(),
    /**
     * İstek sesli asistandan (docs/ASISTAN-SES.md › Yazılı asistana köprü): hafızasız, ayrı günlük sayaçta, ücret kartı
     * açılmaz; `oturum` görüşmenin kimliği. Kanal yetki vermez, yalnız daraltır
     */
    kanal: z.literal("ses").optional(),
    oturum: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional(),
    /**
     * Geçmişin yazıldığı kapsam (kapsamImzasi), yalnız şubelerle sınırlı yöneticide: bugünkü kapsamı değilse geçmiş modele gitmez
     * (arac-kapisi.ts › gecmisKapsamda). Yetki vermez; bozuksa soru reddedilmez, alan düşer
     */
    kapsam: z.string().max(4000).optional().catch(undefined),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.kanal === "ses" ? !v.oturum || v.deep || v.photo : v.oturum !== undefined) ctx.addIssue({ code: "custom", path: ["kanal"], message: zMetin(sohbetMetin, (m) => m.istek.sesIstegi) });
    v.history.forEach((t, i) => {
      const want = i % 2 === 0 ? "user" : "assistant";
      if (t.role !== want) ctx.addIssue({ code: "custom", path: ["history", i, "role"], message: zMetin(sohbetMetin, (m) => m.istek.gecmisSira) });
      const max = t.role === "user" ? ASSISTANT_LIMITS.message : ASSISTANT_LIMITS.reply;
      if (t.text.length > max) ctx.addIssue({ code: "custom", path: ["history", i, "text"], message: zMetin(sohbetMetin, (m) => m.istek.gecmisMesaj(max)) });
    });
    if (v.history.length % 2 !== 0) ctx.addIssue({ code: "custom", path: ["history"], message: zMetin(sohbetMetin, (m) => m.istek.gecmisSon) });
  });

export type AssistantRequest = z.output<typeof assistantRequest>;

// ---------------------------------------------------------------- Akış

/** Asistanın bitiş nedeni (yanıt metni o ana kadar gelenlerdir) */
export type AssistantDone =
  /** Olağan bitiş */
  | "end"
  /** Araç turu ya da süre sınırı doldu: son çağrı araçsızdı, eldeki bilgiyle yanıtladı */
  | "limit"
  /** Kesin süre doldu: yanıt yarıda kesildi */
  | "deadline"
  /** Yanıt token sınırında kesildi */
  | "max_tokens"
  /** Kullanıcı durdurdu */
  | "aborted";

/**
 * Akışın olayları (application/x-ndjson, satır başına bir JSON):
 * - `text`: yanıt metninin parçası (sırayla eklenir)
 * - `tool`: bir araç çalışıyor ("Tedarikçi özeti"); ekranda durum satırı
 * - `card`: onay kartı (sunucunun yazdığı; docs/ASISTAN-ISLEMLER.md); akış hiçbir şey yazmaz. `hemen` sınıfındaki kartı
 *   tarayıcı gelir gelmez uygular (kart-onay.ts), ötekiler kullanıcının onayını bekler
 * - `question`: işlem aracının seçenekli sorusu (question.ts): yanıtın altında düğmeler; kart açılmadı, hiçbir şey değişmedi
 * - `done`: bitti; `left` bugün kalan soru hakkı; `temiz`: bu yanıtta ve geçmişinde dış metin okunmadı (dis-metin.ts)
 * - `error`: hata; `message` ekranda gösterilecek Türkçe metin (yanıt metni o ana kadar gelenlerdir)
 */
export type AssistantEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; label: string }
  | { type: "card"; card: OpCard }
  | { type: "question"; question: Question }
  | { type: "done"; reason: AssistantDone; left: number | null; temiz?: true }
  | { type: "error"; code: string; message: string; left?: number | null };

export const encodeEvent = (e: AssistantEvent): string => `${JSON.stringify(e)}\n`;

const KNOWN = new Set(["text", "tool", "card", "question", "done", "error"]);

/** Satır satır JSON okuyucu: gelen parçaları biriktirir, tamamlanan satırların olaylarını verir (bozuk satır atlanır) */
export function eventReader(): { push(chunk: string): AssistantEvent[]; end(): AssistantEvent[] } {
  let buf = "";
  const parse = (line: string): AssistantEvent | null => {
    if (!line.trim()) return null;
    try {
      const v = JSON.parse(line) as { type?: unknown; card?: unknown; question?: unknown };
      if (!v || typeof v !== "object" || typeof v.type !== "string" || !KNOWN.has(v.type)) return null;
      if ((v.type === "card" && !isOpCard(v.card)) || (v.type === "question" && !isQuestion(v.question))) return null;
      return v as AssistantEvent;
    } catch {
      return null;
    }
  };
  return {
    push(chunk) {
      buf += chunk;
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      return lines.map(parse).filter((e): e is AssistantEvent => e !== null);
    },
    end() {
      const rest = parse(buf);
      buf = "";
      return rest ? [rest] : [];
    },
  };
}

// ---------------------------------------------------------------- Tarayıcıdaki sohbet

/** Ekrandaki bir mesaj (sessionStorage'da durur) */
export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  /** Yanıt hatayla bitti (ret, servis hatası): bu tur sonraki isteğe gitmez */
  failed?: boolean;
  /** Yanıtın altındaki küçük not ("Durduruldu", "Süre doldu") */
  note?: string;
  /** Yanıttaki onay kartları ve son durumları */
  cards?: OpCardState[];
  /** İşlem aracının seçenekli sorusu: yanıtın altında düğmeler (yalnız son yanıtta basılır); geçmişe kısa satırı gider */
  question?: Question;
  /** Soru derin analizle soruldu (ekranda küçük işaret; geçmişe gitmez) */
  deep?: boolean;
  /** İletiyi kişi yazmadı, asistanın önerisine bastı (takipIletisi) */
  takip?: true;
  /** Yanıtın sonundaki takip önerileri (followups.ts; metinden ayrılmış, yalnız ekranda) */
  followups?: string[];
  /** Soruyla gönderilen fiş fotoğrafı (ekranda küçük resmi; geçmişe gitmez, sunucuya istekte ayrı alanla gider) */
  photoId?: number;
  /** Yanıtta ve o ana kadarki sohbette dış metin okunmadı (sunucu söyler; cihazdaki geçmişe yazılmaz) */
  temiz?: true;
}

/**
 * Gönderilen ileti asistanın önerdiği cümleye mi dayanıyor: öneri düğmesine basıldı (`dugme`) ya da öneriyle başlayan işin
 * seçenekli sorusu yanıtlanıyor. `base`: iletinin ekleneceği konuşma
 */
export const takipIletisi = (base: readonly ChatMessage[], dugme: boolean): boolean => dugme || (base.at(-1)?.question !== undefined && base.at(-2)?.takip === true);

/** Sayfa işlem sürerken yenilendiyse kartın iletisi (durum sunucudan yeniden okunana kadar) */
export const RESTORED_RUNNING: string = sohbetMetin.tr.yarimKalanKart;

/**
 * sessionStorage'dan okunan kartlar: biçimi bozuk olan düşer. İşlem sürerken ("işleniyor", "geri alınıyor") kaydedilen
 * kart o hâliyle kalmaz (düğmeler sonsuza dek kapalı kalırdı): "işleniyor" → sonucu belirsiz, "geri alınıyor" → yapıldı
 * olur ve `recheck` ile işaretlenir; kart açılınca planın gerçek durumunu sunucudan okur.
 */
export function restoreCards(v: unknown, dil: Dil = "tr"): OpCardState[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.flatMap((x): OpCardState[] => {
    const c = x as Partial<OpCardState> | null;
    if (!c || !isOpCard(c.card) || !isOpStatus(c.status)) return [];
    const undoUntil = typeof c.undoUntil === "string" ? { undoUntil: c.undoUntil } : {};
    // Çok adımlı planın adımlarının durumu (AS1-4): biçimi bozuksa düşer, kart sunucudan yeniden okununca gelir
    const plan = planStepsOf(c.card);
    const stepStates = plan.length ? restoreSteps(c.steps, plan.length) : undefined;
    const steps = stepStates ? { steps: stepStates } : {};
    if (c.status === "running" || c.status === "undoing" || c.recheck === true) {
      const status = c.status === "running" ? "unknown" : c.status === "undoing" ? "done" : c.status;
      return [{ card: c.card, status, message: sohbetMetin(dil).yarimKalanKart, ...undoUntil, ...steps, recheck: true }];
    }
    const verify = c.status === "done" && isVerifyState(c.verify) ? { verify: c.verify } : {};
    return [{ card: c.card, status: c.status, ...(typeof c.message === "string" ? { message: c.message } : {}), ...undoUntil, ...verify, ...steps }];
  });
  return out.length ? out : undefined;
}

/** Yanıtın geçmişe giden metni: görünen metin + kartların ve seçenekli sorunun kısa satırı (asistan sonraki turda bilsin) */
export function replyText(m: Pick<ChatMessage, "text" | "cards" | "question">): string {
  const lines = (m.cards ?? []).map(cardHistoryLine);
  return [m.text.trim(), ...lines, m.question ? questionLine(m.question) : ""].filter(Boolean).join("\n\n");
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * Geçmişe giden hiçbir yanıt dış metin okumadı ve hiçbir soruya fiş eklenmedi mi. İşareti olmayan yanıt (eski sekme, geçmişten
 * açılan sohbet, durdurulan yanıt, asistanın önerisi) okumuş sayılır. Hatayla biten tur geçmişe gitmez, burada da bakılmaz
 */
export function sohbetTemizMi(messages: readonly ChatMessage[]): boolean {
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const yanit = m.role === "user" ? messages[i + 1] : m;
    if (yanit?.role !== "assistant" || yanit.failed) continue;
    if (m.role === "user" ? m.photoId !== undefined : m.temiz !== true) return false;
  }
  return true;
}

/**
 * Sonraki isteğe giden geçmiş: hatayla biten turlar (soru ve yanıtı birlikte) ve boş yanıtlar düşer, uzun yanıt
 * kısaltılır, en son 20 mesaj kalır; geçmiş her zaman soruyla başlar ve yanıtla biter (şemanın kuralı). Geçmişten açılan
 * sohbetin metnindeki İngilizce kart satırı da model için Türkçeye döner (ekrandaki metin değişmez).
 */
export function historyForRequest(messages: readonly ChatMessage[], max: number = ASSISTANT_LIMITS.history): AssistantTurn[] {
  const pairs: [AssistantTurn, AssistantTurn][] = [];
  for (let i = 0; i + 1 < messages.length; i++) {
    const q = messages[i];
    const a = messages[i + 1];
    if (q.role !== "user" || a.role !== "assistant") continue;
    i++;
    const reply = kartSatirlariTurkce(replyText(a));
    if (a.failed || !q.text.trim() || !reply) continue;
    pairs.push([
      { role: "user", text: clip(q.text.trim(), ASSISTANT_LIMITS.message) },
      { role: "assistant", text: clip(reply, ASSISTANT_LIMITS.reply) },
    ]);
  }
  return pairs.slice(-Math.floor(max / 2)).flat();
}
