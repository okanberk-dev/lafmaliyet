import "server-only";

import { assistantEnabled } from "@/lib/assistant/protocol";
import { loadAiSettings } from "@/server/ai/claude";

/**
 * Asistan açık mı: acil kapatma (`ASISTAN_KAPALI=1`) ve Ayarlar'ın genel kapatması. Kendi dosyasında: Ayarlar sayfası bunu
 * sorarken asistanın işlem zincirini (src/server/kalici-izin.ts) yüklemesin
 */
export const asistanAcik = async (): Promise<boolean> => assistantEnabled() && (await loadAiSettings()).enabled;
