/**
 * Ayarlar'daki "Kartı aç": kalıcı iznin kartı sohbete iki mesajla düşer (asistanın önerisi gibi; model çağrılmaz, kartı
 * sunucu yazdı). Bekleyen kartta Onayla ve Vazgeç, yapılmışta Geri al (24 saat) kartın kendi düğmeleridir. İstemci içe
 * aktarır: iznin kuralları (kalici-izin.ts, araçların şemaları) tarayıcıya inmez
 */

import type { Dil } from "@/lib/dil";

import { izinMetin } from "./kalici-izin-metin";
import type { OpCardState } from "./ops";
import type { ChatMessage } from "./protocol";

export function izinMesajlari(label: string, state: OpCardState, dil: Dil = "tr"): ChatMessage[] {
  const m = izinMetin(dil).kart;
  const yanit = state.status === "pending" ? m.bekliyor(label) : state.status === "done" ? m.yapildi(label) : m.durum(label);
  return [
    { role: "user", text: m.soru(label) },
    { role: "assistant", text: yanit, cards: [state] },
  ];
}
