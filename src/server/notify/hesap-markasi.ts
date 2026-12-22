import "server-only";

import { eq } from "drizzle-orm";

import { isAnaAdminEmail } from "@/lib/asil-yonetici";
import { epostaMarkasi, kapsaminMarkasi, type EpostaMarkasi } from "@/lib/eposta-marka";
import { kapsamliHesapMi } from "@/lib/yonetici-kapsami";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Hesabın e-posta markası (src/lib/eposta-marka.ts; docs/BILDIRIMLER.md › E-postanın markası): kişi mağazaya ya da yurt
 * dışı şubesine kilitliyse "asil" (e-postada L'Affogato geçmez), değilse kafelerin markası. Şubesiz hesap, yönetici ve
 * bulunamayan hesap kafelerin markasını alır. Şubelerle sınırlı yönetici (docs/ROLLER.md): bütün şubeleri mağaza ya da yurt
 * dışıysa "asil"
 */
export async function hesapMarkasi(userId: number, db: DB = getDb()): Promise<EpostaMarkasi> {
  const [row] = await db
    .select({ role: s.users.role, email: s.users.email, branchScoped: s.users.branchScoped, country: s.branches.country, businessType: s.branches.businessType })
    .from(s.users)
    .leftJoin(s.branches, eq(s.branches.id, s.users.branchId))
    .where(eq(s.users.id, userId))
    .limit(1);
  if (row && kapsamliHesapMi({ role: row.role, branchScoped: row.branchScoped, asil: isAnaAdminEmail(row.email) })) {
    const subeler = await db
      .select({ id: s.branches.id, country: s.branches.country, businessType: s.branches.businessType })
      .from(s.userBranchScopes)
      .innerJoin(s.branches, eq(s.branches.id, s.userBranchScopes.branchId))
      .where(eq(s.userBranchScopes.userId, userId));
    return kapsaminMarkasi(subeler, subeler.map((b) => b.id));
  }
  return epostaMarkasi(row?.country ? row : null);
}
