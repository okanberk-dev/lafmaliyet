import "server-only";

import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";

import { surumKarsilastir } from "@/lib/asilpos/kasa-surum";
import { gecerliDil, type Dil } from "@/lib/dil";
import { readKasaSurumleri } from "@/server/asilpos/kasa-surum";
import { getDb, schema as s, type DB } from "@/server/db";

/**
 * Kasanın kişi dilleri (docs/ASILPOS.md › Personel bağlantısı › Kişi dilleri): şubenin personelinden, panel hesabında dil
 * seçmiş olanlar; anahtar personel bağlantısının kimliği (`s:<staff.id>`), değer hesabın dili. Ad gitmez. Dil seçmemiş kişi
 * haritada yoktur: kasa bugünkü gibi davranır
 */
export const KISI_DILLERI_MAX = 500;

export async function kisiDilleri(db: Pick<DB, "select">, branchId: string): Promise<Record<string, Dil>> {
  const rows = await db
    .select({ id: s.staff.id, locale: s.users.locale })
    .from(s.staff)
    .innerJoin(s.users, eq(s.users.id, s.staff.userId))
    .where(and(eq(s.staff.branchId, branchId), isNotNull(s.users.locale)))
    .orderBy(asc(s.staff.id))
    .limit(KISI_DILLERI_MAX);
  return Object.fromEntries(rows.flatMap((r) => (gecerliDil(r.locale) ? [[`s:${r.id}`, r.locale] as const] : [])));
}

/**
 * Bağlantı yanıtının alanı: harita doluyken ya da kasa elinde dil tuttuğunu bildirirken (`kdil`; boş harita "artık
 * kimsenin dili yok" der). Hiçbiri yoksa ve okunamazsa null (alan gitmez, kasa elindekini korur)
 */
export async function baglantiKisiDilleri(branchId: string, kdil: string | null, db: Pick<DB, "select"> = getDb()): Promise<Record<string, Dil> | null> {
  try {
    const harita = await kisiDilleri(db, branchId);
    return Object.keys(harita).length || /^[1-9]\d{0,3}$/.test(kdil ?? "") ? harita : null;
  } catch (e) {
    console.error("[asilpos] kişi dilleri okunamadı:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Hesabın dilini uygulayan ilk AsilPOS sürümü */
export const KISI_DILI_KASA_SURUMU = "0.94.0";

/** Daha eski sürüm bildiren kasanın şubesinde çalışan hesaplar: Kullanıcılar'daki dil alanı bunu söyler */
export async function eskiKasaliHesaplar(userIds: readonly number[], db: DB = getDb()): Promise<Set<number>> {
  if (!userIds.length) return new Set();
  const surumler = (await readKasaSurumleri(db)).filter((r) => surumKarsilastir(r.surum, KISI_DILI_KASA_SURUMU) < 0).map((r) => r.branchId);
  if (!surumler.length) return new Set();
  const rows = await db
    .selectDistinct({ userId: s.staff.userId })
    .from(s.staff)
    .where(and(inArray(s.staff.branchId, surumler), inArray(s.staff.userId, [...userIds])));
  return new Set(rows.flatMap((r) => (r.userId === null ? [] : [r.userId])));
}
