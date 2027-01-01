import "server-only";

// yönetici-kapsamı: kapali dosya: kalıcı izin şubelerle sınırlı yöneticiye kapalı (K12); yazılı asistanın açılması onu açmaz

import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import {
  describeStanding,
  isProductTool,
  STANDING_CARD_BLOCK_MS,
  STANDING_CARD_MS,
  STANDING_MAX_ACTIVE,
  standingBugun,
  standingBugunText,
  standingCloseText,
  standingDue,
  standingExpiresAt,
  standingLabel,
  standingNeedsBranch,
  standingOrder,
  standingRunOf,
  standingTemplateOf,
  standingWeek,
  type StandingCloseReason,
  type StandingDurum,
  type StandingGrant,
  type StandingOp,
  type StandingRun,
  type UrunKalibi,
} from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import { yalnizAsilYonetici } from "@/lib/asil-yonetici";
import { type BranchRow, tillBranches } from "@/lib/branches";
import { weekdaysText } from "@/lib/checklists";
import type { Dil } from "@/lib/dil";
import { dilli } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { cleanName } from "@/lib/mcp/answers/common";
import { anaParaBicimi, subeParasi } from "@/lib/para";
import { addDays, todayTR } from "@/lib/reminders";
import { notListedAtHome } from "@/lib/site-menu/schema";
import { weekStart } from "@/lib/vardiya";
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
  /** Aynı işin izinlerini ayıran ad: vardiyada şube, menü işinde ürün (düğmelerin adı ve kapatma penceresi) */
  konu: string | null;
  /** Şube, günler, sınırlar (hazır yazı parçaları) */
  branch: string | null;
  days: string;
  maxRecords: number;
  /** Para sınırı; para etkisi olmayan işte null */
  money: string | null;
  expires: string;
  active: boolean;
  /** Kapanış: nedeni ve günü. Gün null: hesabın oturum sürümü değişmiş, izin artık çalışmaz; satırı sabah işi kapatır */
  closed: { neden: string; gun: string | null } | null;
  /** Son çalıştırma, kartının bugünkü durumuyla (geri alındı, onaylandı, vazgeçildi, süresi doldu) */
  lastRun: { status: StandingDurum; when: string; text: string; card: boolean } | null;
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

/** Son çalıştırmaların kartları (`last_run.opId`), izni verenin kendi kartlarıyla sınırlı */
export async function standingOps(rows: readonly Pick<StandingRow, "userId" | "lastRun">[]): Promise<(row: Pick<StandingRow, "userId" | "lastRun">) => StandingOp | undefined> {
  const ids = [...new Set(rows.flatMap((r) => standingRunOf(r.lastRun)?.opId ?? []))];
  const t = s.assistantOps;
  const ops = ids.length ? await getDb().select({ id: t.id, userId: t.userId, status: t.status, expiresAt: t.expiresAt, result: t.result }).from(t).where(inArray(t.id, ids)) : [];
  const byId = new Map(ops.map((o) => [o.id, o]));
  return (row) => {
    const op = byId.get(standingRunOf(row.lastRun)?.opId ?? "");
    return op?.userId === row.userId ? op : undefined;
  };
}

/** Menü izinlerinin kalıbı, kaleme bugün bağlı ürünün adıyla (ad değişmiş olabilir); bağlı ürün kalmadıysa verildiği adla */
export async function bugunkuKaliplar(rows: readonly StandingRow[]): Promise<(row: StandingRow) => UrunKalibi | null> {
  const kalipOf = (row: StandingRow) => {
    const t = isProductTool(row.tool) ? standingTemplateOf(row.tool, row.template) : null;
    return t?.ok ? (t.value as UrunKalibi) : null;
  };
  const adlar = await kalemAdlari([...new Set(rows.flatMap((r) => kalipOf(r)?.kalem ?? []))]);
  return (row) => {
    const kalip = kalipOf(row);
    return kalip && { kalem: kalip.kalem, urun: adlar.get(kalip.kalem) ?? kalip.urun };
  };
}

/** Satırların ekrandaki hâli */
export async function standingViews(rows: readonly StandingRow[], meId: number, dil: Dil, now: Date = new Date()): Promise<StandingView[]> {
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.userId))];
  const [people, branches, opOf, kalipOf] = await Promise.all([
    getDb().select({ id: s.users.id, name: s.users.name, sessionVersion: s.users.sessionVersion }).from(s.users).where(inArray(s.users.id, ids)),
    listBranches(),
    standingOps(rows),
    bugunkuKaliplar(rows),
  ]);
  const kisiler = new Map(people.map((p) => [p.id, p]));
  const { tarih, tarihSaat } = ortakBicim(dil);
  return rows.map((r) => {
    const run = standingRunOf(r.lastRun);
    const bugun = run && standingBugun(run, opOf(r), now);
    const urun = kalipOf(r);
    const branch = r.branch ? (branches.find((b) => b.id === r.branch)?.name ?? r.branch) : null;
    const veren = kisiler.get(r.userId);
    const oturumBitti = r.active && veren !== undefined && veren.sessionVersion !== r.sessionVersion;
    return {
      id: r.id,
      owner: veren?.name ?? "–",
      mine: r.userId === meId,
      label: standingLabel(r.tool, dil),
      text: describeStanding(r.tool, urun ?? r.template, dil),
      konu: urun?.urun ?? branch,
      branch,
      days: weekdaysText(r.weekdays, dil),
      maxRecords: r.maxRecords,
      money: r.branch ? anaParaBicimi(dil).money(r.maxMoney) : null,
      expires: tarih(todayTR(r.expiresAt)),
      active: r.active,
      closed: oturumBitti ? { neden: standingCloseText("oturum", dil), gun: null } : r.active ? null : { neden: standingCloseText(r.closeReason, dil), gun: r.closedAt ? tarih(todayTR(r.closedAt)) : null },
      lastRun: run && bugun ? { status: bugun.durum, when: tarihSaat(run.at), text: standingBugunText(run, bugun, { tool: r.tool, acik: r.active && !oturumBitti }, dil), card: !!run.opId } : null,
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

/** Kalemlerin bugünkü ürün adları (kaleme bağlı etkin ürün, M ve L'nin ilki); bağlı ürünü olmayan kalem yok */
async function kalemAdlari(kalemler: readonly string[]): Promise<Map<string, string>> {
  if (!kalemler.length) return new Map();
  const rows = await getDb()
    .select({ kalem: s.products.siteMenuId, name: s.products.name })
    .from(s.products)
    .where(and(eq(s.products.active, true), inArray(s.products.siteMenuId, [...kalemler])))
    .orderBy(desc(s.products.id));
  return new Map(rows.map((r) => [r.kalem ?? "", r.name]));
}

/** Kalemin bugünkü ürün adı (izin kaleme bağlıdır; ürünün adı değişmiş olabilir); etkin bağlı ürün yoksa null */
export const kaleminUrunu = async (kalem: string): Promise<string | null> => (await kalemAdlari([kalem])).get(kalem) ?? null;

/**
 * İzin verir (Ayarlar'ın eylemi; taslağı checkStandingDraft denetlemiştir). Şube ve ürün kütükten yeniden doğrulanır, ürünün
 * adını istemci değil kütük verir. Satıra eylemin kapısının gördüğü oturum sürümü yazılır: sürüm değişince izin kapanır,
 * istek beklerken değiştiyse (parola değişimi, oturumları kapatma) izin verilmez. Kişi başına en çok STANDING_MAX_ACTIVE açık izin
 */
export async function createStanding(veren: { id: number; sessionVersion: number }, grant: StandingGrant, now: Date = new Date()): Promise<StandingRow> {
  const userId = veren.id;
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
    const [hesap] = await tx.select({ sessionVersion: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, userId)).limit(1);
    if (hesap?.sessionVersion !== veren.sessionVersion) throw new UserError(yalnizAsilYonetici("asistanIzni"));
    const [row] = await tx
      .insert(s.assistantStanding)
      .values({
        userId,
        sessionVersion: veren.sessionVersion,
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

/** Sabah işinin izinleri: açık ve bugün çalışmamış olanlar, sırayla (bu haftayı dolduranlar önce, sonra verildiği sırayla) */
export async function openStanding(day: string): Promise<StandingRow[]> {
  return standingOrder(await getDb().select().from(s.assistantStanding).where(notClaimed(day)).orderBy(asc(s.assistantStanding.id)));
}

/**
 * Bu sabah haftaya vardiya yazabilecek izin var mı: "gelecek haftanın vardiyası yazılmadı" hatırlatması yalnız o zaman izin
 * adımını bekler (cron/gunluk). Günü bugün olan izin adımdan önce de sonra da sayılır
 */
export async function standingWeekDue(now: Date = new Date()): Promise<boolean> {
  const t = s.assistantStanding;
  const day = todayTR(now);
  const rows = await getDb().select({ weekdays: t.weekdays }).from(t).where(and(eq(t.active, true), eq(t.tool, "vardiya_hafta_kopyala")));
  return rows.some((r) => standingDue({ active: true, weekdays: r.weekdays, lastRunDay: null }, day));
}

/**
 * Bu iznin bugünün hedef haftasına açtığı kartlar, yenisi önce (ürün işinde boş). Yedekten sonra izin numaraları baştan
 * başlayabilir: kartın açılışı (süresi 24 saat) iznin verilişinden eskiyse o kart bu iznin değildir
 */
async function haftaninKartlari(row: Pick<StandingRow, "id" | "userId" | "tool" | "template" | "createdAt">, day: string) {
  const hafta = standingWeek(row.tool, row.template, day);
  if (!hafta) return [];
  const t = s.assistantOps;
  const rows = await getDb()
    .select({ id: t.id, status: t.status, input: t.input, expiresAt: t.expiresAt })
    .from(t)
    .where(and(eq(t.userId, row.userId), eq(t.standingId, row.id), eq(t.tool, row.tool), gte(t.expiresAt, new Date(row.createdAt.getTime() + STANDING_CARD_MS))))
    .orderBy(desc(t.expiresAt));
  return rows.filter((r) => {
    const hedef = (r.input as { hedefHafta?: unknown } | null)?.hedefHafta;
    return typeof hedef === "string" && weekStart(hedef) === hafta;
  });
}

/**
 * Bu izin bugünün hedef haftasına kart açmış mı: yapılmış, geri alınmış, vazgeçilmiş, sonucu belirsiz ya da daha en az
 * `kalan` bekleyecek kart varsa izin o haftaya bir daha yazmaz (elle silinen hücre ve geri alınan hafta yeniden dolmasın).
 * Yapılamayan ve süresi dolan kart sayılmaz; birazdan düşecek kart da (sabah işi bir gün birkaç dakika erken başlayabilir,
 * o gün kartsız kalmasın). Yerine yenisi açılan kart vazgeçilmiş yazılır (bekleyenKartlar): yalnız en yeni kartın
 * vazgeçilmesi kişinin kararıdır, çünkü ondan sonra kart açılmaz
 */
export async function haftayaYazdi(row: Parameters<typeof haftaninKartlari>[0], day: string, now: Date, kalan: number = STANDING_CARD_BLOCK_MS): Promise<boolean> {
  return (await haftaninKartlari(row, day)).some((k, i) => {
    if (k.status === "pending") return k.expiresAt.getTime() > now.getTime() + kalan;
    if (k.status === "cancelled") return i === 0;
    return k.status !== "failed" && k.status !== "expired";
  });
}

/** Yeni kart açılınca aynı haftanın hâlâ bekleyen eski kartları: koşucu vazgeçer, iki kart birden onay beklemez */
export async function bekleyenKartlar(row: Parameters<typeof haftaninKartlari>[0], day: string, yeni: string, now: Date): Promise<string[]> {
  return (await haftaninKartlari(row, day)).filter((k) => k.status === "pending" && k.expiresAt > now && k.id !== yeni).map((k) => k.id);
}

/**
 * "Gelecek hafta" izni bu sabah beklesin mi: aynı şubenin bugün günü gelen "bu hafta" izni haftayı tamamlayamadı (kartı onay
 * bekliyor, yapılamadı ya da sonucu belirsiz). Gelecek hafta bu haftadan kopyalanır ve bir kez yazılır: eksik haftadan
 * yazılırsa sonradan tamamlanmaz. Geçen hafta boşsa beklenmez: o izin bu haftayı zaten doldurmayacak
 */
export async function buHaftaEksik(row: Pick<StandingRow, "tool" | "template" | "branch">, day: string, now: Date): Promise<boolean> {
  const haftasi = (r: Pick<StandingRow, "tool" | "template">) => standingWeek(r.tool, r.template, day);
  if (!row.branch || haftasi(row) !== addDays(weekStart(day), 7)) return false;
  const t = s.assistantStanding;
  const rows = (await getDb().select().from(t).where(and(eq(t.active, true), eq(t.tool, row.tool), eq(t.branch, row.branch)))).filter((r) => haftasi(r) === weekStart(day) && standingDue({ ...r, lastRunDay: null }, day));
  const opOf = await standingOps(rows);
  return rows.some((r) => {
    const run = standingRunOf(r.lastRun);
    if (!run || run.neden?.kod === "kaynakBos") return false;
    const { durum } = standingBugun(run, opOf(r), now);
    return durum === "kart" || (r.lastRunDay === day && (durum === "yapilamadi" || durum === "belirsiz"));
  });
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
 * Başlanamayan izinlerin sonucu (süre yetmedi, sitenin menüsü okunamadı; tek UPDATE). Gün üstlenilmez: aynı gün yeniden çalışan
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
