/*
 * Asistana sesle soru (saf yardımcılar; tests/asistan-gelismis.test.ts; docs/ASISTAN.md › Sesle soru). Tarayıcının Web
 * Speech API'si (SpeechRecognition, Safari ve Chrome'da `webkitSpeechRecognition`), dil kişinin panel dili (tr-TR, en-GB). Ses panelin sunucusuna da
 * Anthropic'e de gitmez: yalnız tanınan METİN yazı kutusuna yazılır, kullanıcı okuyup Gönder'e basar. Tarayıcı
 * desteklemiyorsa düğme hiç çizilmez (voice-button.tsx).
 */

import type { Dil } from "@/lib/dil";

import { ASSISTANT_LIMITS } from "./protocol";
import { sohbetMetin } from "./sohbet-metin";

/** Tanıyıcının kullandığımız yüzü (TypeScript'in DOM türlerinde yok: Chrome ve Safari önekli sunar) */
export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/** Tarayıcının tanıyıcısı; yoksa null (Firefox, eski tarayıcılar, sunucu) */
export function speechRecognitionCtor(win: unknown): SpeechRecognitionCtor | null {
  if (!win || typeof win !== "object") return null;
  const w = win as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as SpeechRecognitionCtor) : null;
}

/** Tanıyıcının dinlediği dil */
export const TANIMA_DILI: Readonly<Record<Dil, string>> = { tr: "tr-TR", en: "en-GB" };

/** Tanıyıcının ayarı: kişinin dili, akarken ara sonuç, tek cümle (konuşma bitince durur) */
export function configureRecognition(r: SpeechRecognitionLike, dil: Dil = "tr"): SpeechRecognitionLike {
  r.lang = TANIMA_DILI[dil];
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  return r;
}

/** Tanınan sonuçların metni (kesinleşen + ara) */
export function transcriptOf(results: ArrayLike<ArrayLike<{ transcript: string }>>): string {
  let out = "";
  for (let i = 0; i < results.length; i++) out += results[i][0]?.transcript ?? "";
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Yazı kutusundaki metin + tanınan konuşma: araya boşluk, kutu boşsa ilk harf büyük; soru sınırında kesilir. Denetim
 * karakterleri atılır.
 */
export function mergeTranscript(base: string, spoken: string, dil: Dil = "tr"): string {
  const said = spoken.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!said) return base;
  const head = base.replace(/\s+$/, "");
  const text = head ? `${head} ${said}` : said.charAt(0).toLocaleUpperCase(TANIMA_DILI[dil]) + said.slice(1);
  return text.slice(0, ASSISTANT_LIMITS.message);
}

/** Tanıyıcının hata kodu → kullanıcıya kısa not (sessizlik ve iptal not değil: null) */
export function speechErrorText(code: string, dil: Dil = "tr"): string | null {
  const m = sohbetMetin(dil).ses;
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return m.izin;
    case "audio-capture":
      return m.yok;
    case "network":
      return m.ag;
    case "language-not-supported":
      return m.dilYok;
    case "no-speech":
    case "aborted":
      return null;
    default:
      return m.taninmadi;
  }
}
