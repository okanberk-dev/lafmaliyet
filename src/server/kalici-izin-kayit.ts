import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import {
  describeStanding,
  isProductTool,
  STANDING_MAX_ACTIVE,
  standingCloseText,
  standingExpiresAt,
  standingLabel,
  standingNeedsBranch,
  standingRunOf,
  standingRunText,
  type StandingCloseReason,
  type StandingGrant,
  type StandingRun,
  type StandingRunStatus,
  type UrunKalibi,
} from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import { type BranchRow, tillBranches } from "@/lib/branches";
import { weekdaysText } from "@/lib/checklists";
import type { Dil } from "@/lib/dil";
import { dilli } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { cleanName } from "@/lib/mcp/answers/common";
import { anaParaBicimi, subeParasi } from "@/lib/para";
import { todayTR } from "@/lib/reminders";
import { notListedAtHome } from "@/lib/site-menu/schema";
import { yabanciParada } from "@/lib/yabanci-rapor";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { readSiteSnapshot } from "@/server/site-menu/sync";
import { UserError } from "@/server/user-error";

/*
 * Kalıcı izinlerin kaydı (docs/ASISTAN-ISLEMLER.md § 1.24): Ayarlar'ın listesi ve seçenekleri, izin verme, kapatma ve zilin
 * satırları. Koşucu (sabah işi) src/server/kalici-izin.ts; kurallar src/lib/assistant/kalici-izin.ts. Burada hiçbir eylem
 * çağrılmaz: yalnız `assistant_standing` yazılır.
 */

export type StandingRow = typeof s.assistantStanding.$inferSelect;

/** Ayarlar'daki satır, okuyanın dilinde */
export interface StandingView {
  id: number;
  /** İzni veren; listede asıl yönetici değişmişse eskisinin izinleri de görünür */
  owner: string;
  mine: boolean;
  label: string;
  /** İznin bir cümlelik okunuşu */
  text: string;
  /** Şube, günler, sınırlar (hazır yazı parçaları) */
  branch: string | null;
  days: string;
  maxRecords: number;
  /** Para sınırı; para etkisi olmayan işte null */
  money: string | null;
  expires: string;
  active: boolean;
  /** Kapanış: nedeni ve günü */
  closed: { neden: string; gun: string } | null;
  lastRun: { status: StandingRunStatus; when: string; text: string; card: boolean } | null;
}

/** Ayarlar'ın listesi: açık izinler (en yeni üstte), sonra son kapananlar (en çok 20) */
export async function listStanding(): Promise<StandingRow[]> {
  const db = getDb();
  const t = s.assistantStanding;
  const [open, closed] = await Promise.all([
    db.select().from(t).where(eq(t.active, true)).orderBy(desc(t.createdAt), desc(t.id)),
    db.select().from(t).where(eq(t.active, false)).orderBy(desc(t.closedAt), desc(t.id)).limit(20),
  ]);
  return [...open, ...closed];
}

/** Satırların ekrandaki hâli */
export async function standingViews(rows: readonly StandingRow[], meId: number, dil: Dil): Promise<StandingView[]> {
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.userId))];
  const [people, branches] = await Promise.all([getDb().select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, ids)), listBranches()]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  const { tarih, tarihSaat } = ortakBicim(dil);
  return rows.map((r) => {
    const run = standingRunOf(r.lastRun);
    return {
      id: r.id,
      owner: names.get(r.userId) ?? "–",
      mine: r.userId === meId,
      label: standingLabel(r.tool, dil),
      text: describeStanding(r.tool, r.template, dil),
      branch: r.branch ? (branches.find((b) => b.id === r.branch)?.name ?? r.branch) : null,
      days: weekdaysText(r.weekdays, dil),
      maxRecords: r.maxRecords,
      money: r.branch ? anaParaBicimi(dil).money(r.maxMoney) : null,
      expires: tarih(todayTR(r.expiresAt)),
      active: r.active,
      closed: r.active ? null : { neden: standingCloseText(r.closeReason, dil), gun: r.closedAt ? tarih(todayTR(r.closedAt)) : "" },
      lastRun: run ? { status: run.status, when: tarihSaat(run.at), text: standingRunText(run, dil), card: !!run.opId } : null,
    };
  });
}

/** İzin verilebilen şubeler: etkin, fiziksel ve para birimi Türk lirası (vardiyanın para etkisi başka birimde hesaplanmaz) */
export const izinSubeleri = (branches: readonly BranchRow[]): BranchRow[] => tillBranches(branches).filter((b) => !yabanciParada(subeParasi(b).birim));

/** İzin verilebilen ürünler: etkin ve ortak site menüsünün bir kalemine bağlı; kalem başına bir (M ve L birlikte), ada göre */
export async function izinUrunleri(): Promise<UrunKalibi[]> {
  const [rows, site] = await Promise.all([
    getDb()
      .select({ urun: s.products.name, kalem: s.products.siteMenuId })
      .from(s.products)
      .where(and(eq(s.products.active, true), isNotNull(s.products.siteMenuId)))
      .orderBy(asc(s.products.id)),
    readSiteSnapshot(),
  ]);
  const kalemler = new Map(site.items.map((i) => [i.id, i]));
  const out = new Map<string, UrunKalibi>();
  for (const r of rows) {
    const item = r.kalem ? kalemler.get(r.kalem) : undefined;
    // Yalnız öbür şubenin menüsündeki kalem: ortak Tükendi ona dokunmaz (preview.ts bagliSiteKalemi)
    if (item && !notListedAtHome(item) && !out.has(item.id)) out.set(item.id, { kalem: item.id, urun: cleanName(r.urun) });
  }
  return [...out.values()].sort((a, b) => a.urun.localeCompare(b.urun, "tr"));
}

/** Kalemin bugünkü ürün adı (izin kaleme bağlıdır; ürünün adı değişmiş olabilir); etkin bağlı ürün yoksa null */
export async function kaleminUrunu(kalem: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ name: s.products.name })
    .from(s.products)
    .where(and(eq(s.products.active, true), eq(s.products.siteMenuId, kalem)))
    .orderBy(asc(s.products.id))
    .limit(1);
  return row?.name ?? null;
}

/**
 * İzin verir (Ayarlar'ın eylemi; taslağı checkStandingDraft denetlemiştir). Şube ve ürün kütükten yeniden doğrulanır, ürünün
 * adını istemci değil kütük verir. Kişi başına en çok STANDING_MAX_ACTIVE açık izin
 */
export async function createStanding(userId: number, grant: StandingGrant, now: Date = new Date()): Promise<StandingRow> {
  let template = grant.template;
  if (standingNeedsBranch(grant.tool)) {
    const branch = tillBranches(await listBranches()).find((b) => b.id === grant.branch);
    if (!branch) throw new UserError(dilli(izinMetin, (m) => m.ret.subeKapali));
    if (!izinSubeleri([branch]).length) throw new UserError(dilli(izinMetin, (m) => m.ret.subePara));
  }
  if (isProductTool(grant.tool)) {
    const urun = (await izinUrunleri()).find((u) => u.kalem === (grant.template as UrunKalibi).kalem);
    if (!urun) throw new UserError(dilli(izinMetin, (m) => m.ret.urun));
    template = urun;
  }
  return getDb().transaction(async (tx) => {
    // Aynı kişinin iki eşzamanlı isteği sınırı birlikte aşmasın
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`asistan-izin:${userId}`}))`);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(s.assistantStanding)
      .where(and(eq(s.assistantStanding.userId, userId), eq(s.assistantStanding.active, true)));
    if (n >= STANDING_MAX_ACTIVE) throw new UserError(dilli(izinMetin, (m) => m.ret.cok(String(STANDING_MAX_ACTIVE))));
    const [row] = await tx
      .insert(s.assistantStanding)
      .values({
        userId,
        tool: grant.tool,
        template,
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
export async function closeStanding(id: number, reason: StandingCloseReason, by: number | null, now: Date = new Date(), run?: StandingRun): Promise<StandingRow | null> {
  const [row] = await getDb()
    .update(s.assistantStanding)
    .set({ active: false, closedAt: now, closedBy: by, closeReason: reason, ...(run ? { lastRun: run } : {}) })
    .where(and(eq(s.assistantStanding.id, id), eq(s.assistantStanding.active, true)))
    .returning();
  return row ?? null;
}

/** Açık ve bugün üstlenilmemiş satır */
const notClaimed = (day: string) => and(eq(s.assistantStanding.active, true), or(isNull(s.assistantStanding.lastRunDay), ne(s.assistantStanding.lastRunDay, day)));

/** Sabah işinin izinleri: açık ve bugün çalışmamış olanlar, sırayla */
export async function openStanding(day: string): Promise<StandingRow[]> {
  return getDb().select().from(s.assistantStanding).where(notClaimed(day)).orderBy(asc(s.assistantStanding.id));
}

/** İzin hâlâ açık mı (yazımın hemen öncesinde) */
export async function standingActive(id: number): Promise<boolean> {
  const [row] = await getDb().select({ active: s.assistantStanding.active }).from(s.assistantStanding).where(eq(s.assistantStanding.id, id)).limit(1);
  return row?.active === true;
}

/**
 * Bugünün çalıştırmasını üstlenir: açık ve bugün çalışmamış satır tek koşullu UPDATE ile bugüne yazılır. Satır dönmezse
 * (başka bir sabah işi aldı, izin kapandı) hiçbir şey yapılmaz: aynı izin aynı gün iki kez çalışmaz. `pending`: sonuç gelene
 * dek satırda duran sonuç (işlev yarıda kesilirse zil ve Ayarlar bunu gösterir)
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
 * Sabah işinin süresi yetmediği için başlanamayan izinlerin sonucu (tek UPDATE). Gün üstlenilmez: aynı gün yeniden çalışan
 * sabah işi dener. Bu arada başka bir koşunun üstlendiği satırın sonucu ezilmez. Yazılan satır sayısı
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

/** Üstlenilen çalıştırmanın sonucu (yalnız o günün üstlenmesi hâlâ duruyorsa) */
export async function saveStandingRun(id: number, run: StandingRun): Promise<void> {
  await getDb()
    .update(s.assistantStanding)
    .set({ lastRun: run })
    .where(and(eq(s.assistantStanding.id, id), eq(s.assistantStanding.lastRunDay, run.day)));
}

/** Zilin satırları: bu kişinin, son sonucu verilen günlerden birinde olan izinleri (kapananlar dahil) */
export async function standingBellRows(userId: number, days: readonly string[]): Promise<StandingRow[]> {
  if (!days.length) return [];
  return getDb()
    .select()
    .from(s.assistantStanding)
    .where(and(eq(s.assistantStanding.userId, userId), inArray(sql`${s.assistantStanding.lastRun} ->> 'day'`, [...days])))
    .orderBy(desc(s.assistantStanding.id))
    .limit(10);
}
