import "server-only";

import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import {
  describeStanding,
  STANDING_MAX_ACTIVE,
  standingExpiresAt,
  standingLabel,
  standingRunOf,
  weekdaysText,
  type StandingGrant,
  type StandingRun,
} from "@/lib/assistant/kalici-izin";
import { tillBranches } from "@/lib/branches";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { UserError } from "@/server/user-error";

/*
 * Kalıcı izinlerin kaydı (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21): Ayarlar'ın listesi, izin verme, kapatma ve
 * zilin satırları. Koşucu (sabah işi) src/server/kalici-izin.ts; kurallar src/lib/assistant/kalici-izin.ts. Burada hiçbir
 * eylem çağrılmaz: yalnız `assistant_standing` okunur ve yazılır.
 */

export type StandingRow = typeof s.assistantStanding.$inferSelect;

/** Ayarlar'daki satır (bütün yöneticilerin izinleri; veren kişinin adıyla) */
export interface StandingView {
  id: number;
  userId: number;
  /** İzni veren */
  owner: string;
  tool: string;
  /** Sözleşmenin Ayarlar'daki adı */
  label: string;
  /** İznin okunuşu ("Bu haftanın boş vardiya hücreleri geçen haftadan doldurulur …") */
  text: string;
  /** Şubenin adı (menü işinde null) */
  branch: string | null;
  days: string;
  maxRecords: number;
  maxMoney: number;
  /** Para sınırının birimi (şubeli işte şubenin, değilse ana para birimi; ISO) */
  currency: string | null;
  money: boolean;
  expiresAt: string;
  createdAt: string;
  active: boolean;
  closedAt: string | null;
  closeReason: string | null;
  lastRun: StandingRun | null;
}

/** Ayarlar'ın listesi: açık izinler önce (en yeni üstte), sonra son kapananlar (en çok 20) */
export async function listStanding(): Promise<StandingRow[]> {
  const db = getDb();
  const [open, closed] = await Promise.all([
    db.select().from(s.assistantStanding).where(eq(s.assistantStanding.active, true)).orderBy(desc(s.assistantStanding.createdAt), desc(s.assistantStanding.id)),
    db.select().from(s.assistantStanding).where(eq(s.assistantStanding.active, false)).orderBy(desc(s.assistantStanding.closedAt), desc(s.assistantStanding.id)).limit(20),
  ]);
  return [...open, ...closed];
}

/** Satırların ekrandaki hâli (izni verenin adı, şubenin adı ve para birimi kütükten) */
export async function standingViews(rows: readonly StandingRow[], money: (tool: string) => boolean): Promise<StandingView[]> {
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.userId))];
  const [people, branches] = await Promise.all([getDb().select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, ids)), listBranches()]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  return rows.map((r) => {
    const b = r.branch ? branches.find((x) => x.id === r.branch) : null;
    return {
      id: r.id,
      userId: r.userId,
      owner: names.get(r.userId) ?? "—",
      tool: r.tool,
      label: standingLabel(r.tool),
      text: describeStanding(r.tool, r.template),
      branch: r.branch ? (b?.name ?? r.branch) : null,
      days: weekdaysText(r.weekdays),
      maxRecords: r.maxRecords,
      maxMoney: r.maxMoney,
      currency: r.branch ? (b?.currency ?? null) : null,
      money: money(r.tool),
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      active: r.active,
      closedAt: r.closedAt?.toISOString() ?? null,
      closeReason: r.closeReason,
      lastRun: standingRunOf(r.lastRun),
    };
  });
}

/**
 * İzin verir (Ayarlar'ın eylemi; denetimi checkStandingDraft yapmıştır). Şubeli işte şube kütükte etkin bir fiziksel şube
 * olmalı. Yönetici başına en çok STANDING_MAX_ACTIVE açık izin. Satır `active` başlar; ilk çalışması günü gelen sabahtır
 */
export async function createStanding(userId: number, grant: StandingGrant, now: Date = new Date()): Promise<StandingRow> {
  if (grant.branch) {
    const ok = tillBranches(await listBranches()).some((b) => b.id === grant.branch);
    if (!ok) throw new UserError("Şube bulunamadı ya da kapalı.");
  }
  return getDb().transaction(async (tx) => {
    // Aynı kişinin iki eşzamanlı isteği sınırı birlikte aşmasın
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`asistan-izin:${userId}`}))`);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(s.assistantStanding)
      .where(and(eq(s.assistantStanding.userId, userId), eq(s.assistantStanding.active, true)));
    if (n >= STANDING_MAX_ACTIVE) throw new UserError(`En çok ${STANDING_MAX_ACTIVE} kalıcı izniniz açık olabilir; önce birini kapatın.`);
    const [row] = await tx
      .insert(s.assistantStanding)
      .values({
        userId,
        tool: grant.tool,
        template: grant.template,
        branch: grant.branch,
        weekdays: grant.weekdays,
        maxRecords: grant.maxRecords,
        maxMoney: grant.maxMoney,
        expiresAt: standingExpiresAt(now, grant.days),
        createdAt: now,
      })
      .returning();
    return row;
  });
}

/** İzni kapatır (yalnız açıksa); kapanan satır ya da null (zaten kapalı, yok) */
export async function closeStanding(id: number, reason: string, by: number | null, now: Date = new Date(), run?: StandingRun): Promise<StandingRow | null> {
  const [row] = await getDb()
    .update(s.assistantStanding)
    .set({ active: false, closedAt: now, closedBy: by, closeReason: reason, ...(run ? { lastRun: run } : {}) })
    .where(and(eq(s.assistantStanding.id, id), eq(s.assistantStanding.active, true)))
    .returning();
  return row ?? null;
}

/** Sabah işinin açık izinleri (bugün çalışmamış olanlar), sırayla */
export async function openStanding(day: string): Promise<StandingRow[]> {
  return getDb()
    .select()
    .from(s.assistantStanding)
    .where(and(eq(s.assistantStanding.active, true), or(isNull(s.assistantStanding.lastRunDay), ne(s.assistantStanding.lastRunDay, day))))
    .orderBy(asc(s.assistantStanding.id));
}

/** Açık ve bugün üstlenilmemiş satır */
const notClaimed = (day: string) => and(eq(s.assistantStanding.active, true), or(isNull(s.assistantStanding.lastRunDay), ne(s.assistantStanding.lastRunDay, day)));

/**
 * Bugünün çalıştırmasını üstlenir: açık ve bugün çalışmamış satır tek koşullu UPDATE ile bugüne yazılır. Satır dönmezse
 * (başka bir sabah işi aldı, izin kapandı) hiçbir şey yapılmaz: aynı izin aynı gün iki kez çalışmaz. `pending`: sonuç gelene
 * dek satırda duran sonuç ("sonucu belirsiz"; işlev yarıda kesilirse zil ve Ayarlar bunu gösterir)
 */
export async function claimStanding(id: number, day: string, pending: StandingRun): Promise<StandingRow | null> {
  const [row] = await getDb()
    .update(s.assistantStanding)
    .set({ lastRunDay: day, lastRun: pending })
    .where(and(eq(s.assistantStanding.id, id), notClaimed(day)))
    .returning();
  return row ?? null;
}

/**
 * Sabah işinin süresi yetmediği için başlanamayan izinlerin sonucu (tek UPDATE). Gün üstlenilmez; bu arada başka bir koşunun
 * üstlendiği satırın sonucu ezilmez. Yazılan satır sayısı
 */
export async function markStandingLate(ids: readonly number[], day: string, result: StandingRun): Promise<number> {
  if (!ids.length) return 0;
  const rows = await getDb()
    .update(s.assistantStanding)
    .set({ lastRun: result })
    .where(and(inArray(s.assistantStanding.id, [...ids]), notClaimed(day)))
    .returning({ id: s.assistantStanding.id });
  return rows.length;
}

/** Çalıştırmanın sonucu */
export async function saveStandingRun(id: number, run: StandingRun): Promise<void> {
  await getDb().update(s.assistantStanding).set({ lastRun: run }).where(eq(s.assistantStanding.id, id));
}

/** Zilin satırları: bu kişinin, son çalıştırması bugün ya da dün olan izinleri (kapananlar dahil) */
export async function standingBellRows(userId: number, days: readonly string[]): Promise<StandingRow[]> {
  if (!days.length) return [];
  return getDb()
    .select()
    .from(s.assistantStanding)
    .where(and(eq(s.assistantStanding.userId, userId), sql`${s.assistantStanding.lastRun} ->> 'day' in (${sql.join(days.map((d) => sql`${d}`), sql`, `)})`))
    .orderBy(desc(s.assistantStanding.id))
    .limit(10);
}
