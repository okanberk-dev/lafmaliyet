import "server-only";

import { asc } from "drizzle-orm";

import type { BranchScope } from "@/lib/branches";
import { branchWhere, branchWhereWithShared, sharedShownFor } from "@/server/branch-scope";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Tek seferlik yatırımlar (Sabit giderler, dışa aktarımın Sabit Giderler sekmesi): tek şube seçiliyken o şubenin kayıtları;
 * işletme genelinin (şubesi boş) kayıtları yalnız İşletme geneli kayıtlar alanı "Tutarla göster" kipindeyse (`shared`;
 * verilmezse kişinin tercihi, şube ayrımı 2). "Tümü"de hepsi (şube ayrımı, migration 0101; toplamı src/lib/investments.ts)
 */
export async function loadInvestments(scope: BranchScope, db: DB = getDb(), shared?: boolean) {
  const withShared = shared ?? (await sharedShownFor(scope));
  return db
    .select()
    .from(s.investments)
    .where(withShared ? branchWhereWithShared(s.investments.branchId, scope) : branchWhere(s.investments.branchId, scope))
    .orderBy(asc(s.investments.id));
}
