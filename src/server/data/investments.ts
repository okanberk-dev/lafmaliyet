import "server-only";

import { asc } from "drizzle-orm";

import type { BranchRow, BranchScope } from "@/lib/branches";
import { currentBranches, paraBranchWhere, paraBranchWhereWithShared, sharedShownFor } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Tek seferlik yatırımlar (Sabit giderler, dışa aktarımın Sabit Giderler sekmesi): tek şube seçiliyken o şubenin kayıtları;
 * işletme genelinin (şubesi boş) kayıtları yalnız İşletme geneli kayıtlar alanı "Tutarla göster" kipindeyse (`shared`;
 * verilmezse kişinin tercihi, şube ayrımı 2). "Tümü"de ana para birimindekiler ve işletme geneli (P4: yabancı para birimli
 * şubenin yatırımı Tümü'ye girmez; o şube seçiliyken işletme geneli yok); toplamı src/lib/investments.ts. Şube kütüğü
 * çağıranınki (`known`) ya da istekteki (currentBranches: istekte bir kez okunur)
 */
export async function loadInvestments(scope: BranchScope, db: DB = getDb(), shared?: boolean, known?: readonly BranchRow[]) {
  const [withShared, branches] = await Promise.all([shared ?? sharedShownFor(scope), known ?? currentBranches()]);
  return db
    .select()
    .from(s.investments)
    .where(withShared ? paraBranchWhereWithShared(s.investments.branchId, scope, branches) : paraBranchWhere(s.investments.branchId, scope, branches))
    .orderBy(asc(s.investments.id));
}
