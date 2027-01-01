import "server-only";

import type { IzinDuragi } from "@/lib/assistant/kalici-izin";
import { assistantEnabled } from "@/lib/assistant/protocol";
import { loadAiSettings } from "@/server/ai/claude";
import { loadAsistanSesAyari } from "@/server/asistan-ses/ayar";

/**
 * Kalıcı izinler çalışabilir mi: null ise evet, değilse durduran neden. Acil kapatma (`ASISTAN_KAPALI=1`), Ayarlar'ın genel
 * kapatması, Asistan kartının anahtarı ya da deneme modu (başka şubenin kaydını değiştirmez, bütün şubelerde geçerli işi
 * sormadan yapmaz; izin ikisini de yapar). Ayar kaydı yoksa asistan kapalıdır. Kendi dosyasında: Ayarlar sayfası bunu
 * sorarken asistanın işlem zincirini (src/server/kalici-izin.ts) yüklemesin
 */
export async function izinDuragi(): Promise<IzinDuragi | null> {
  if (!assistantEnabled()) return "sunucu";
  const [genel, asistan] = await Promise.all([loadAiSettings(), loadAsistanSesAyari()]);
  if (!genel.enabled) return "genel";
  if (!asistan.enabled) return "anahtar";
  return asistan.deneme ? "deneme" : null;
}
