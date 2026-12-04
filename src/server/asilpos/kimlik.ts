import "server-only";

import { type BaglantiKimlik, baglantiKimlik } from "@/lib/asilpos/baglanti-kimlik";
import { BRANCH_IDENTITY_GROUP } from "@/lib/branch-settings/groups";
import { resolveBranchSetting } from "@/server/branch-settings";
import type { DB } from "@/server/db";

/**
 * Şubenin kasaya giden kimliği (bağlantı yanıtı ve kurulum yanıtı; docs/ASILPOS.md › Kimlik). Yardımcı alan: okunamazsa
 * null (alan gitmez, kasa son değeri ya da kendi ayarını kullanır), hata yanıtın gerisini durdurmaz
 */
export async function kasaKimligi(db: DB, branchId: string): Promise<BaglantiKimlik | null> {
  try {
    return baglantiKimlik((await resolveBranchSetting(BRANCH_IDENTITY_GROUP, branchId, db)).value);
  } catch (e) {
    console.error("[asilpos] şubenin kasa kimliği okunamadı", e instanceof Error ? e.message : e);
    return null;
  }
}
