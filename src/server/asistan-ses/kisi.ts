import "server-only";

import { eq } from "drizzle-orm";

import { getDb, schema as s } from "@/server/db";

import type { SesKullanici } from "./kapi";

/**
 * Asistanın kişisi veritabanından yeniden okunur (araç kapısı, oturum ucu ve ekranın sekme kararı aynı okumayı
 * kullanır): etkinlik, rol, oturum sürümü ve müdürün şubesinin etkinliği
 */
export async function kullanici(id: number): Promise<SesKullanici | null> {
  const [u] = await getDb()
    .select({
      id: s.users.id,
      name: s.users.name,
      email: s.users.email,
      role: s.users.role,
      active: s.users.active,
      sessionVersion: s.users.sessionVersion,
      branchId: s.users.branchId,
      branchActive: s.branches.active,
    })
    .from(s.users)
    .leftJoin(s.branches, eq(s.branches.id, s.users.branchId))
    .where(eq(s.users.id, id))
    .limit(1);
  if (!u) return null;
  return { id: u.id, name: u.name, role: u.role, active: u.active, sessionVersion: u.sessionVersion, branchId: u.branchId, branchActive: u.branchActive };
}
