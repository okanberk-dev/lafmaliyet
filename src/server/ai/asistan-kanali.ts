import "server-only";

import { asistanKanaliAcik, type AsistanKanali } from "@/lib/assistant/arac-kapsami";
import { kapsamliMi, type KapsamKisisi } from "@/lib/yonetici-kapsami";

import { listBranches } from "../branches";

/**
 * Asistanın kanalı oturumdaki kişiye açık mı (arac-kapsami.ts › asistanKanaliAcik; docs/ROLLER.md › Şubelerle sınırlı yönetici). Uç,
 * pencere, alt menü, okuyucuların kilidi ve kart düğmeleri aynı cevabı alır. Bütün şubeleri gören yöneticide ve müdürde kütük
 * okunmaz: cevap hep evet, rolü soran kendi kapısını sorar
 */
export async function kanalAcik(kanal: AsistanKanali, kisi: KapsamKisisi): Promise<boolean> {
  return !kapsamliMi(kisi) || asistanKanaliAcik(kanal, kisi, await listBranches());
}
