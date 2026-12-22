import "server-only";

import { eq } from "drizzle-orm";

import { epostaMarkasi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Hesabın e-posta markası (src/lib/eposta-marka.ts; docs/BILDIRIMLER.md › E-postanın markası): kişi mağazaya ya da yurt
 * dışı şubesine kilitliyse "asil" (e-postada L'Affogato geçmez), değilse kafelerin markası. Şubesiz hesap, yönetici ve
 * bulunamayan hesap kafelerin markasını alır
 */
export async function hesapMarkasi(userId: number, db: DB = getDb()): Promise<EpostaMarkasi> {
  const [row] = await db
    .select({ country: s.branches.country, businessType: s.branches.businessType })
    .from(s.users)
    .innerJoin(s.branches, eq(s.branches.id, s.users.branchId))
    .where(eq(s.users.id, userId))
    .limit(1);
  return epostaMarkasi(row);
}
