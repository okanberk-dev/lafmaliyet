/*
 * Sohbetteki son yanıtın durumu (saf; tests/asistan-netlestirme.test.ts): akan olaylar (metin, kart, seçenekli soru, bitti,
 * hata), Durdur ve sekmeden geri yükleme yanıtı nasıl değiştirir, bitince ekran okuyucuya ne söylenir. panel-assistant.tsx
 * yalnız bunları çağırır ve React durumunu tutar.
 */

import type { Dil } from "@/lib/dil";

import { restoreFollowups, splitFollowups } from "./followups";
import { restoreCards, type AssistantDone, type AssistantEvent, type ChatMessage } from "./protocol";
import { restoreQuestion, type Question } from "./question";
import { sohbetMetin } from "./sohbet-metin";

const doneNote = (reason: AssistantDone, dil: Dil): string | undefined => (sohbetMetin(dil).bitis as Partial<Record<AssistantDone, string>>)[reason];

/** Yanıt hatayla bitti. `keepText`: o ana kadar gelen metin kalır (rette atılır) */
export function failReply(m: ChatMessage, message: string, keepText = true): ChatMessage {
  const body = keepText ? splitFollowups(m.text, false, "tr").body : "";
  // Hatayla biten tur sonraki isteğe gitmez: seçeneği dokununca asistan neyin sorulduğunu bilmezdi, düğmeler kalkar
  return { ...m, text: body, failed: !keepText || !body.trim(), note: message, question: undefined };
}

/** Kullanıcı Durdur'a bastı: metin gelmediyse tur başarısız sayılır ve sorunun düğmeleri kalkar */
export function stopReply(m: ChatMessage, dil: Dil = "tr"): ChatMessage {
  const body = splitFollowups(m.text, false, "tr").body;
  return { ...m, text: body, note: sohbetMetin(dil).bitis.aborted, ...(body.trim() ? {} : { failed: true, question: undefined }) };
}

/** Akıştan gelen olay son yanıta işlenir ("tool" yalnız durum satırıdır, yanıtı değiştirmez). `dil`: yanıtın altındaki notun dili */
export function onReplyEvent(m: ChatMessage, e: AssistantEvent, dil: Dil = "tr"): ChatMessage {
  if (e.type === "text") return { ...m, text: m.text + e.text };
  // Kart açıldıysa aynı yanıttaki soru yanıtlanmış demektir
  if (e.type === "card") return { ...m, cards: [...(m.cards ?? []), { card: e.card, status: "pending" }], question: undefined };
  if (e.type === "question") return { ...m, question: e.question };
  // Ret: yarım gelen metin atılır (yanıtın yerine yalnız açıklama)
  if (e.type === "error") return failReply(m, e.message, e.code !== "refusal");
  if (e.type !== "done") return m;
  const note = doneNote(e.reason, dil);
  // Takip önerileri yanıttan ayrılır: metin bloksuz kalır (geçmişe de böyle gider), sorular çip olur
  const split = splitFollowups(m.text, false, dil);
  return {
    ...m,
    // Seçenekli soruda metin gelmediyse sorunun kendisi yazılır; seçenek düğmeleri varken takip önerisi gösterilmez
    text: split.body.trim() ? split.body : (m.question?.text ?? split.body),
    ...(split.followups.length && !m.question?.options.length ? { followups: split.followups } : {}),
    ...(note ? { note } : {}),
    ...(e.temiz === true ? { temiz: true as const } : {}),
    ...(split.body.trim() || m.cards?.length || m.question ? {} : { failed: true, note: note ?? sohbetMetin(dil).bitis.bos }),
  };
}

/** Ekran okuyucu için bitiş duyurusu: seçenekli soruda soru ve düğmelerin yeri, yoksa yanıtın ilk cümlesi (en çok 160 harf) */
export function answerAnnouncement(text: string, question?: Question, dil: Dil = "tr"): string {
  const m = sohbetMetin(dil).duyuru;
  if (question) return `${question.text} ${question.options.length ? m.secenekler : m.yazin}`;
  const plain = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return m.hazir;
  const first = (plain.match(/^.+?[.!?…](?=\s|$)/)?.[0] ?? plain).slice(0, 160);
  return m.hazirIlk(first);
}

/** sessionStorage'dan okunan sohbet: biçimi bozuk mesaj ve alan düşer; kart ve soru düğmeleri geri gelir */
export function restoreMessages(v: unknown, dil: Dil = "tr"): ChatMessage[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((m): m is ChatMessage => !!m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
    .map((m) => {
      const cards = m.role === "assistant" ? restoreCards(m.cards, dil) : undefined;
      const followups = m.role === "assistant" ? restoreFollowups(m.followups, dil) : undefined;
      const question = m.role === "assistant" ? restoreQuestion(m.question) : undefined;
      // Takip bloğu yarım kalmış bir metin (sayfa akış sürerken yenilendi) bloksuz geri gelir
      const text = m.role === "assistant" ? splitFollowups(m.text, false, "tr").body : m.text;
      return {
        role: m.role,
        text,
        ...(m.role === "user" && m.deep === true ? { deep: true } : {}),
        ...(m.role === "user" && m.takip === true ? { takip: true as const } : {}),
        ...(m.role === "user" && typeof m.photoId === "number" && Number.isInteger(m.photoId) && m.photoId > 0 ? { photoId: m.photoId } : {}),
        ...(m.failed ? { failed: true } : {}),
        ...(m.role === "assistant" && m.temiz === true ? { temiz: true as const } : {}),
        ...(typeof m.note === "string" ? { note: m.note } : {}),
        ...(cards ? { cards } : {}),
        ...(followups ? { followups } : {}),
        ...(question ? { question } : {}),
      };
    });
}
