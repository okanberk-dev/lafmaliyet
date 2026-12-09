import "server-only";

import { asc } from "drizzle-orm";

import type { BranchScope } from "@/lib/branches";
import { paraBranchWhere, paraBranchWhereWithShared, sharedShownFor } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Tek seferlik yatırımlar (Sabit giderler, dışa aktarımın Sabit Giderler sekmesi): tek şube seçiliyken o şubenin kayıtları;
 * işletme genelinin (şubesi boş) kayıtları yalnız İşletme geneli kayıtlar alanı "Tutarla göster" kipindeyse (`shared`;
 * verilmezse kişinin tercihi, şube ayrımı 2). "Tümü"de ana para birimindekiler ve işletme geneli (P4: yabancı para birimli
 * şubenin yatırımı Tümü'ye girmez; o şube seçiliyken işletme geneli yok); toplamı src/lib/investments.ts
 */
export async function loadInvestments(scope: BranchScope, db: DB = getDb(), shared?: boolean) {
  const [withShared, branches] = await Promise.all([shared ?? sharedShownFor(scope), listBranches(db)]);
  return db
    .select()
    .from(s.investments)
    .where(withShared ? paraBranchWhereWithShared(s.investments.branchId, scope, branches) : paraBranchWhere(s.investments.branchId, scope, branches))
    .orderBy(asc(s.investments.id));
}
