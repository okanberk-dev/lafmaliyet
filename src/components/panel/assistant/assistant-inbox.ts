"use client";

import type { ChatMessage } from "@/lib/assistant/protocol";

import { setAssistantOpen } from "./assistant-open";

/**
 * Asistanın gelen kutusu (AS1-7, docs/ASISTAN-ISLEMLER.md § 1.20): sayfadaki bir düğmenin hazırladığı mesajlar (İçgörüler
 * kartındaki "Asistanın önerisi"nin kartı) sohbete buradan düşer. Asistan (panel-assistant.tsx) ile sayfa ayrı ağaçlarda
 * çizilir (assistant-open.ts gibi): sayfa mesajı bırakır ve asistanı açar, asistan yanıt akmıyorken alır ve sohbetin sonuna
 * ekler. Model çağrılmaz; mesajın kartını sunucu yazdı.
 */

let queue: ChatMessage[] = [];
const listeners = new Set<() => void>();

/** Mesajları sohbete bırakır ve asistanı açar */
export function sendToAssistant(messages: readonly ChatMessage[]): void {
  queue = [...queue, ...messages];
  for (const fn of listeners) fn();
  setAssistantOpen(true);
}

/** Bekleyen mesajları alır (kutu boşalır) */
export function takeAssistantInbox(): ChatMessage[] {
  const out = queue;
  queue = [];
  return out;
}

export const assistantInboxWaiting = (): boolean => queue.length > 0;

/** Kutuya mesaj düşünce çağrılır; aboneliği bırakan işlevi döner */
export function onAssistantInbox(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
