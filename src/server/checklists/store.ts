// "server-only" yok: veritabanıyla gidip gelen test (tests/kontrol-listeleri-db.test.ts) bu dosyayı doğrudan çalıştırır
// (Claude bağlantısının src/server/mcp/store.ts'i gibi). Her işlev veritabanını parametre alır; sunucu tarafındaki
// sarmalayıcılar (getDb, fotoğraf deposu, işlem geçmişi) src/server/data/checklists.ts'te. "use client" dosyası buraya
// uzanmaz.

import { and, asc, eq, gte, inArray, isNull, lte, min, or } from "drizzle-orm";

import { ALL_BRANCHES, BRANCH_REQUIRED, type BranchScope, tumuMu } from "@/lib/branches";
import type { AlertList } from "@/lib/checklist-alerts";
import { businessDate } from "@/lib/cash-report";
import {
  absentReason,
  ANSWER_GRACE_MIN,
  appliesOn,
  branchLockAllows,
  canAnswerDay,
  staffSeesRun,
  DAY_CLOSED_TEXT,
  inRange,
  LIST_CHANGED_TEXT,
  opensMinute,
  ortakListeKapsamda,
  ortakListeSubeleri,
  ortakListeSubesi,
  OTHER_BRANCH_TEXT,
  rangeText,
  runSummary,
  sameAnswer,
  sharedListName,
  sharedRunBranches,
  nextVersions,
  nowBusinessMinute,
  slotLocked,
  slotLockedText,
  snapshotItems,
  type AnswerContent,
  type AnswerLite,
  type ChecklistItemSnap,
  type ChecklistItemType,
  type ChecklistLite,
  type RunLite,
  type TemplateTiming,
} from "@/lib/checklists";
import { listeMetin } from "@/lib/checklists-metin";
import type { Dil } from "@/lib/dil";
import { dilli, ikiDilde, zMetin, type DilliMetin } from "@/lib/dil/hata";
import { keepUntil } from "@/lib/photo-rules";
import { addDays } from "@/lib/reminders";
import { KAPSAM_METINLERI, kapsamliMi, kontrolKaydiAcik, yoneticiSubeyiGorur, type KapsamKisisi } from "@/lib/yonetici-kapsami";
import type { DB } from "@/server/db";
import * as s from "@/server/db/schema";
import { kapsamKosulu } from "@/server/kapsam-kosulu";

import { UserError } from "../user-error";

/*
 * Kontrol listelerinin veritabanı tarafı (docs/KONTROL-LISTELERI.md): şablonlar, günün listeleri, doldurma ekranı,
 * geçmiş ve yanıt yazımı. Kurallar src/lib/checklists.ts'te (saf). Yanıt tek işlemde yazılır: şablon paylaşımlı,
 * günün kaydı yazma kilidiyle okunur; aynı listeyi iki telefon aynı anda doldurursa tamamlanma bir kez yazılır, aynı
 * maddede son yazan geçer, öncekinin hâli sürümlere geçer.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Db = DB | Tx;

/** Doldurma ekranının ret nedenleri: değeri Türkçedir (ekran anahtar olarak da okur), `cozHata` İngilizcesini bilir */
const REFUSAL = {
  closed: zMetin(listeMetin, (m) => m.buListeKapali),
  notToday: zMetin(listeMetin, (m) => m.buListeBugunYok),
  empty: zMetin(listeMetin, (m) => m.buListedeMaddeYok),
} as const;

/** Yanıt yazılamadı: metin kişiye gösterilir, `status` fotoğraf yolunun HTTP kodu */
export class ChecklistError extends UserError {
  constructor(
    metin: string | DilliMetin,
    readonly status = 400,
  ) {
    super(metin);
  }
}

export interface ItemDTO extends ChecklistItemSnap {
  sortOrder: number;
  active: boolean;
}

export interface TemplateDTO {
  id: number;
  name: string;
  description: string | null;
  /** Listenin şubesi; boş: bütün şubeler */
  branchId: string | null;
  opensAt: string;
  dueAt: string;
  weekdays: number[];
  staffAllowed: boolean;
  /** "Personel doldurabilir"in açıldığı an (ISO); boş: baştan beri. Personel bundan önceki günleri görmez */
  staffSince: string | null;
  active: boolean;
  activeFrom: string;
  inactiveFrom: string | null;
  sortOrder: number;
  createdAt: string;
  /** Etkin maddeler, sırasıyla */
  items: ItemDTO[];
  /** Kaldırılan (arşivlenen) maddeler */
  archived: ItemDTO[];
  /** Kaydı var mı (varsa silinmez, pasife alınır) */
  hasRuns: boolean;
}

type TemplateRow = typeof s.checklistTemplates.$inferSelect;
type ItemRow = typeof s.checklistItems.$inferSelect;
type RunRow = typeof s.checklistRuns.$inferSelect;
type AnswerRow = typeof s.checklistAnswers.$inferSelect;

const itemDto = (i: ItemRow): ItemDTO => ({
  id: i.id,
  label: i.label,
  type: i.type,
  section: i.section,
  hint: i.hint,
  required: i.required,
  unit: i.unit,
  min: i.min,
  max: i.max,
  sortOrder: i.sortOrder,
  active: i.active,
});

/** Şablonun bir güne uygulanıp uygulanmadığına bakılan alanları */
export const timingOf = (t: Pick<TemplateDTO, "weekdays" | "opensAt" | "activeFrom" | "inactiveFrom">): TemplateTiming => ({
  weekdays: t.weekdays,
  opensAt: t.opensAt,
  activeFrom: t.activeFrom,
  inactiveFrom: t.inactiveFrom,
});

const rowTiming = (t: TemplateRow): TemplateTiming => ({
  weekdays: t.weekdays,
  opensAt: t.opensAt ?? "08:00",
  activeFrom: t.activeFrom.toISOString(),
  inactiveFrom: t.inactiveFrom?.toISOString() ?? null,
});

export function answerLite(a: AnswerRow): AnswerLite {
  return {
    id: a.id,
    itemId: a.itemId,
    status: a.status,
    value: a.value,
    textValue: a.textValue,
    note: a.note,
    photoId: a.photoId,
    photoAt: a.photoAt?.toISOString() ?? null,
    by: a.answeredByName,
    at: a.answeredAt.toISOString(),
    history: a.history ?? [],
  };
}

/** Kapsamda bütün şubelerin (kafelerin) listeleri görünür mü; kütük `db`'den */
async function ortakSablonlar(db: Db, scope: BranchScope): Promise<boolean> {
  return ortakListeKapsamda(scope, await db.select({ id: s.branches.id, country: s.branches.country, businessType: s.branches.businessType }).from(s.branches));
}

/**
 * Şablonlar (yalnız günlük listeler), maddeleriyle; `ids` verilirse yalnız onlar. `runs`: kaydı olanı da işaretle (bir
 * sorgu daha; düzenleme ekranı için). `branch`: tek şube seçiliyken o şubenin ve bütün şubelerin (şubesiz) listeleri;
 * "Tümü" ya da verilmemişse hepsi. Bütün şubelerin listesi kafelerindir: mağaza ya da yurt dışı şubesi seçiliyken yok
 * (`ortakListeKapsamda`)
 */
export async function loadTemplates(db: Db, o: { ids?: number[]; runs?: boolean; branch?: BranchScope } = {}): Promise<TemplateDTO[]> {
  const t = s.checklistTemplates;
  // Bütün şubelerin listesi (şubesiz) kapsamlı yöneticiye de açık: kendi şubelerinin kaydını doldurur
  const sube = o.branch ? kapsamKosulu(t.branchId, o.branch) : undefined;
  const branch = sube && ((await ortakSablonlar(db, o.branch!)) ? or(sube, isNull(t.branchId)) : sube);
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.schedule, "daily"), o.ids ? inArray(t.id, o.ids) : undefined, branch))
    .orderBy(asc(t.sortOrder), asc(t.id));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [items, used] = await Promise.all([
    db
      .select()
      .from(s.checklistItems)
      .where(inArray(s.checklistItems.templateId, ids))
      .orderBy(asc(s.checklistItems.sortOrder), asc(s.checklistItems.id)),
    o.runs ? db.selectDistinct({ id: s.checklistRuns.templateId }).from(s.checklistRuns).where(inArray(s.checklistRuns.templateId, ids)) : Promise.resolve([]),
  ]);
  const usedIds = new Set(used.map((u) => u.id));
  return rows.map((r) => {
    const mine = items.filter((i) => i.templateId === r.id).map(itemDto);
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      branchId: r.branchId,
      opensAt: r.opensAt ?? "08:00",
      dueAt: r.dueAt ?? "11:00",
      weekdays: r.weekdays,
      staffAllowed: r.staffAllowed,
      staffSince: r.staffSince?.toISOString() ?? null,
      active: r.active,
      activeFrom: r.activeFrom.toISOString(),
      inactiveFrom: r.inactiveFrom?.toISOString() ?? null,
      sortOrder: r.sortOrder,
      createdAt: r.createdAt.toISOString(),
      items: mine.filter((i) => i.active),
      archived: mine.filter((i) => !i.active),
      hasRuns: usedIds.has(r.id),
    };
  });
}

/** Günlük listenin o günkü, o şubedeki kaydı (günlük listede sıra 1; şube ayrımı: kayıt şube başına, migration 0101) */
function runWhere(templateId: number, date: string, branchId: string) {
  const r = s.checklistRuns;
  return and(eq(r.templateId, templateId), eq(r.date, date), eq(r.branchId, branchId), eq(r.seq, 1));
}

/**
 * Bir listenin ekrandaki satırı: hangi şubenin kaydı (şube ayrımı, 27 Kasım 2026). Şubeli liste tek satır, kaydı listenin
 * şubesinde. Bütün şubelerin listesi her kafe şubesinin kendi satırı (`sharedRunBranches`): tek şube seçiliyken yalnız
 * o şubeninki, "Tümü"de her açık kafe şubesininki (birden çok şube açıkken ad şubeyle başlar), online kanalda hiç.
 */
interface ListCopy {
  branchId: string;
  shared: boolean;
  /** "Tümü"de yan yana satırların şube adı (sharedListName); yoksa null */
  label: string | null;
}

/** Bütün şubelerin listesinin satırları: etkin kafe şubeleri, sırasıyla (`ortakListeSubeleri`); `ctx.physical` verilmişse o */
async function physicalOf(db: Db, ctx: Pick<DayCtx, "physical">): Promise<{ id: string; name: string }[]> {
  if (ctx.physical) return ctx.physical;
  const rows = await db.select().from(s.branches);
  return ortakListeSubeleri(rows).map((b) => ({ id: b.id, name: b.name }));
}

function copiesOf(t: Pick<TemplateDTO, "branchId">, scope: BranchScope, physical: readonly { id: string; name: string }[]): ListCopy[] {
  if (t.branchId) return [{ branchId: t.branchId, shared: false, label: null }];
  const side = tumuMu(scope) && physical.length > 1;
  return sharedRunBranches(
    scope,
    physical.map((b) => b.id),
  ).map((id) => ({ branchId: id, shared: true, label: side ? (physical.find((b) => b.id === id)?.name ?? id) : null }));
}

/** Kayıt yoksa şablonun bugünkü maddeleri (fotoğraf deposu yoksa fotoğraflı maddeler çıkar) */
const currentItems = (t: TemplateDTO, photos: boolean) => snapshotItems(t.items, { photos });

/** Bir listenin günü (bir şubenin satırı): kayıt varsa kaydın adı, aralığı ve maddeleri, yoksa şablonunki */
function liteOf(t: TemplateDTO, run: RunRow | undefined, answers: AnswerLite[], photos: boolean, copy: ListCopy, dil?: Dil): ChecklistLite {
  const items = run ? run.items : currentItems(t, photos);
  const summary: RunLite | null = run ? runSummary(items, answers, run.completedAt?.toISOString() ?? null, dil) : null;
  return {
    templateId: t.id,
    name: sharedListName(run?.name ?? t.name, copy.label),
    opensAt: run?.opensAt ?? t.opensAt,
    dueAt: run?.dueAt ?? t.dueAt,
    required: items.filter((i) => i.required).length,
    photos: items.filter((i) => i.required && i.type === "photo").length,
    staffAllowed: t.staffAllowed,
    run: summary,
    branchId: copy.branchId,
    ...(copy.shared ? { shared: true } : {}),
  };
}

/**
 * Liste o gün beklenir mi: bugün için şablon etkin olmalı ve güne uymalı (appliesOn); geçmiş bir gün için yalnız o
 * günün kuralı (o gün etkin miydi). Kaydı olan liste her zaman listelenir.
 */
const expectedOn = (t: TemplateDTO, day: string, today: string) => (day < today || t.active) && appliesOn(timingOf(t), day);

/** Açılış saatine, sonra şablonun sırasına göre */
const byOpening = (templates: TemplateDTO[]) => (a: ChecklistLite, b: ChecklistLite) =>
  opensMinute(a.opensAt) - opensMinute(b.opensAt) || templates.findIndex((t) => t.id === a.templateId) - templates.findIndex((t) => t.id === b.templateId);

export interface DayCtx {
  /** Bugünün iş günü (bugünün listesi için şablon etkin olmalı) */
  today: string;
  /** Fotoğraf deposu var mı (yoksa fotoğraflı maddeler yeni kayda girmez) */
  photos: boolean;
  /** Sorun satırlarının dili (alıcının e-postası, zil); verilmezse Türkçe */
  dil?: Dil;
  /**
   * Şube seçimi: günün listeleri ve geçmiş bu şubenin ve bütün şubelerin listelerini, kayıtların yalnız bu şubedekini
   * gösterir (yoksa hepsi; "Tümü"de bütün şubelerin listesi her fiziksel şubenin satırı)
   */
  branch?: BranchScope;
  /** Bütün şubelerin listesinin satırları (`ortakListeSubeleri`: etkin kafe şubeleri); verilmezse kütükten okunur */
  physical?: { id: string; name: string }[];
  /**
   * Kişinin göremediği şubeler (KP-56 kural b; src/server/branch-scope.ts gorunurSubeler: kilitsiz personelde mağaza ve
   * yurt dışı şubesi): bu şubelerin şubeli listeleri hiç çıkmaz ("Tümü"de de); bütün şubelerin listesinin bu şubedeki
   * satırı da yok (`physical` onlarsız verilir). Verilmezse hepsi görünür
   */
  gizli?: readonly string[];
}

/** Şablon kişiye görünür mü: şubeli listenin şubesi kişinin göremediği şubelerden değil (DayCtx `gizli`) */
// yönetici-kapsamı: genel ortak liste her şubenin; satırları kişinin şubelerinden
const gorunurSablon = (t: Pick<TemplateDTO, "branchId">, ctx: Pick<DayCtx, "gizli">) => !t.branchId || !ctx.gizli?.includes(t.branchId);

/**
 * Günlerin listeleri (Bugün, zil, sabah e-postası, Kontrol listeleri ekranı): her gün o gün beklenen ve o gün kaydı olan
 * etkin listeler, açılış saatine göre. Pasif liste o gün kaydı olsa da çıkmaz (kaydı Geçmiş'te kalır): pasife alınan
 * liste ne Bugün'de ne zilde ne e-postada hatırlatılır. Personel yalnız "Personel doldurabilir" listeleri görür. Günler
 * birlikte okunur (zil: bugün ve dün): şablon, madde, kayıt ve yanıt için birer sorgu, maliyet modeli yok.
 */
export async function loadChecklistDays(db: Db, days: string[], role: "admin" | "staff", ctx: DayCtx): Promise<Map<string, ChecklistLite[]>> {
  const out = new Map<string, ChecklistLite[]>(days.map((d) => [d, []]));
  const scope = ctx.branch ?? ALL_BRANCHES;
  const templates = await loadTemplates(db, { branch: scope });
  // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
  const visible = templates.filter((t) => t.active && (role === "admin" || t.staffAllowed) && gorunurSablon(t, ctx));
  if (!visible.length || !days.length) return out;
  // yönetici-kapsamı: genel ortak liste her şubenin; satırları kişinin şubelerinden
  const physical = visible.some((t) => !t.branchId) ? await physicalOf(db, ctx) : [];
  const r = s.checklistRuns;
  // Tek şube seçiliyken yalnız o şubenin kayıtları (bütün şubelerin listesinin öbür şubedeki kaydı okunmaz)
  const runs = await db
    .select()
    .from(r)
    .where(and(inArray(r.date, days), eq(r.seq, 1), inArray(r.templateId, visible.map((t) => t.id)), kapsamKosulu(r.branchId, scope)));
  const answers = runs.length ? (await db.select().from(s.checklistAnswers).where(inArray(s.checklistAnswers.runId, runs.map((x) => x.id)))).map((a) => ({ runId: a.runId, a: answerLite(a) })) : [];
  for (const day of out.keys()) {
    // Personel: liste personele açılmadan önceki günler (dünkü kayıt, Bugün'ün dünkü listeler satırı) görünmez
    const lists = visible.flatMap((t) => {
      // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
      if (role !== "admin" && !staffSeesRun(t, day)) return [];
      return copiesOf(t, scope, physical).flatMap((copy) => {
        const run = runs.find((x) => x.templateId === t.id && x.date === day && x.branchId === copy.branchId);
        if (!run && !expectedOn(t, day, ctx.today)) return [];
        return [liteOf(t, run, run ? answers.filter((x) => x.runId === run.id).map((x) => x.a) : [], ctx.photos, copy, ctx.dil)];
      });
    });
    out.set(day, lists.sort(byOpening(templates)));
  }
  return out;
}

/**
 * Personele e-posta hatırlatmasının listeleri (saatlik iş, src/server/notify/checklist-alerts.ts): bir günün etkin ve
 * personelin doldurabildiği, o gün beklenen ya da kaydı olan listeleri; kaydın (yoksa şablonun) maddeleri, yanıtlar ve
 * kaydın olup olmadığı (kapalı işaretli günde yalnız açılmış liste hatırlatılır).
 */
export async function loadAlertLists(db: Db, day: string, ctx: DayCtx): Promise<AlertList[]> {
  const templates = (await loadTemplates(db)).filter((t) => t.active && t.staffAllowed);
  if (!templates.length) return [];
  // İşletmenin tamamı: bütün şubelerin listesi her fiziksel şubenin kendi listesi (alıcısı o şubenin vardiyası)
  // yönetici-kapsamı: genel ortak liste her şubenin; satırları kişinin şubelerinden
  const physical = templates.some((t) => !t.branchId) ? await physicalOf(db, ctx) : [];
  const r = s.checklistRuns;
  const runs = await db
    .select()
    .from(r)
    .where(and(eq(r.date, day), eq(r.seq, 1), inArray(r.templateId, templates.map((t) => t.id))));
  const answers = runs.length ? await db.select().from(s.checklistAnswers).where(inArray(s.checklistAnswers.runId, runs.map((x) => x.id))) : [];
  return templates.flatMap((t) =>
    copiesOf(t, ALL_BRANCHES, physical).flatMap((copy): AlertList[] => {
      const run = runs.find((x) => x.templateId === t.id && x.branchId === copy.branchId);
      if (!run && !expectedOn(t, day, ctx.today)) return [];
      return [
        {
          templateId: t.id,
          name: sharedListName(run?.name ?? t.name, copy.label),
          branchId: copy.branchId,
          ...(copy.shared ? { shared: true } : {}),
          opensAt: run?.opensAt ?? t.opensAt,
          dueAt: run?.dueAt ?? t.dueAt,
          items: run ? run.items : currentItems(t, ctx.photos),
          answers: run ? answers.filter((a) => a.runId === run.id).map((a) => ({ itemId: a.itemId, photoAt: a.photoAt?.toISOString() ?? null })) : [],
          hasRun: Boolean(run),
        },
      ];
    }),
  );
}

/** Bir günün listeleri (loadChecklistDays'in tek günlüğü) */
export async function loadChecklistDay(db: Db, day: string, role: "admin" | "staff", ctx: DayCtx): Promise<ChecklistLite[]> {
  return (await loadChecklistDays(db, [day], role, ctx)).get(day) ?? [];
}

/** Doldurma ekranının verisi */
export interface RunViewData {
  template: TemplateDTO;
  day: string;
  /**
   * Kaydın şubesi: şubeli listede listenin şubesi, bütün şubelerin listesinde çağıranın verdiği şube. Boş: bütün
   * şubelerin listesi şube verilmeden açıldı ("Tümü"de birden çok fiziksel şube): ekran önce şubeyi sorar, kayıt okunmaz
   */
  branchId: string | null;
  /** Kayıt varsa kaydın (açıldığı andaki) adı ve aralığı */
  name: string;
  opensAt: string;
  dueAt: string;
  run: { id: number; completedAt: string | null; completedByName: string | null } | null;
  items: ChecklistItemSnap[];
  answers: AnswerLite[];
  summary: RunLite;
  /** Form yerine gösterilecek ret ("Bu liste kapalı." …); null: doldurulabilir */
  refusal: string | null;
  /** Liste bugün neden yok (yönetici ipucu): pasif, haftanın günleri, "yarından" */
  absent: string | null;
}

/**
 * Doldurma ekranı: şablon, günün o şubedeki kaydı (yoksa şablonun bugünkü maddeleri) ve yanıtlar; şablon yoksa null.
 * `runBranch`: bütün şubelerin listesinde kaydın şubesi (şubeli listede yok sayılır); verilmezse kayıt okunmaz
 */
export async function loadRunView(db: Db, templateId: number, day: string, ctx: DayCtx, runBranch: string | null = null): Promise<RunViewData | null> {
    const [t] = await loadTemplates(db, { ids: [templateId] });
  if (!t) return null;
  const branchId = t.branchId ?? runBranch;
  const [run] = branchId ? await db.select().from(s.checklistRuns).where(runWhere(t.id, day, branchId)).limit(1) : [];
  const answers = run ? (await db.select().from(s.checklistAnswers).where(eq(s.checklistAnswers.runId, run.id))).map(answerLite) : [];
  const items = run ? run.items : currentItems(t, ctx.photos);
  const absent = absentReason({ ...timingOf(t), active: t.active }, day);
  const refusal = !t.active ? REFUSAL.closed : !run && absent ? REFUSAL.notToday : !items.length ? REFUSAL.empty : null;
  return {
    template: t,
    day,
    branchId,
    name: run?.name ?? t.name,
    opensAt: run?.opensAt ?? t.opensAt,
    dueAt: run?.dueAt ?? t.dueAt,
    run: run ? { id: run.id, completedAt: run.completedAt?.toISOString() ?? null, completedByName: run.completedByName } : null,
    items,
    answers,
    summary: runSummary(items, answers, run?.completedAt?.toISOString() ?? null),
    refusal,
    absent,
  };
}

/**
 * Doldurulan günün görünümü (doldurma ekranı ve asistanın kartı): 05:00–05:30 arasında bugünün kaydı yoksa dünün başlamış
 * ama bitmemiş kaydı (lib/checklists.ts canAnswerDay), yoksa verilen `bugun`
 */
export async function openRunView(db: Db, bugun: RunViewData, now: Date, ctx: DayCtx): Promise<RunViewData> {
  // yönetici-kapsamı: sube bugünün görünümünü çağıran süzdü; dünkü kayıt aynı listenin aynı şubesinde
  if (bugun.run || !bugun.branchId || nowBusinessMinute(now) >= ANSWER_GRACE_MIN) return bugun;
  const dun = await loadRunView(db, bugun.template.id, addDays(bugun.day, -1), ctx, bugun.branchId);
  return dun?.run && !dun.summary.complete && dun.summary.lastAt ? dun : bugun;
}

/** Bir günün geçmiş görünümündeki listesi: şablon, kayıt (yoksa null), maddeler ve yanıtlar */
export interface HistoryList {
  template: TemplateDTO;
  lite: ChecklistLite;
  run: { id: number; opensAt: string; dueAt: string; completedAt: string | null; completedByName: string | null } | null;
  items: ChecklistItemSnap[];
  answers: AnswerLite[];
}

/**
 * Geçmiş: [from, to] günlerinin listeleri, en yeni gün önce. Her gün o gün beklenen ve kaydı olan listeler; kaydı
 * olmayan günün maddeleri şablonun bugünkü maddeleridir (yaklaşık: haftanın günleri de bugünkü seçimden). Pasif liste
 * de listelenir (kaydı geçmişte kalır). Personel (dalga 10 §2.5) yalnız "Personel doldurabilir" listeleri, listenin
 * personele açıldığı günden itibaren görür: yönetici listelerinin kaydı SQL'de süzülür, hiç okunmaz. Pencere (son 7
 * gün) çağıranın aralığıdır (historyRange).
 */
export async function loadHistory(db: Db, from: string, to: string, role: "admin" | "staff", ctx: DayCtx): Promise<{ day: string; lists: HistoryList[] }[]> {
  const scope = ctx.branch ?? ALL_BRANCHES;
  const templates = await loadTemplates(db, { branch: scope });
  // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
  const visible = templates.filter((t) => (role === "admin" || t.staffAllowed) && gorunurSablon(t, ctx));
  // yönetici-kapsamı: genel ortak liste her şubenin; satırları kişinin şubelerinden
  const physical = visible.some((t) => !t.branchId) ? await physicalOf(db, ctx) : [];
  const r = s.checklistRuns;
  const runs = visible.length
    ? await db
        .select()
        .from(r)
        .where(
          and(gte(r.date, from), lte(r.date, to), eq(r.seq, 1), inArray(r.templateId, visible.map((t) => t.id)), kapsamKosulu(r.branchId, scope)),
        )
    : [];
  // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
  const shown = runs.filter((x) => role === "admin" || staffSeesRun(visible.find((t) => t.id === x.templateId)!, x.date));
  const answers = shown.length ? await db.select().from(s.checklistAnswers).where(inArray(s.checklistAnswers.runId, shown.map((x) => x.id))) : [];
  const out: { day: string; lists: HistoryList[] }[] = [];
  for (let day = to; day >= from; day = addDays(day, -1)) {
    const lists = visible.flatMap((t): HistoryList[] => {
      // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
      if (role !== "admin" && !staffSeesRun(t, day)) return [];
      return copiesOf(t, scope, physical).flatMap((copy): HistoryList[] => {
        const run = shown.find((x) => x.templateId === t.id && x.date === day && x.branchId === copy.branchId);
        if (!run && !expectedOn(t, day, ctx.today)) return [];
        const mine = run ? answers.filter((a) => a.runId === run.id).map(answerLite) : [];
        const lite = liteOf(t, run, mine, ctx.photos, copy, ctx.dil);
        return [
          {
            template: t,
            lite,
            run: run ? { id: run.id, opensAt: lite.opensAt, dueAt: lite.dueAt, completedAt: run.completedAt?.toISOString() ?? null, completedByName: run.completedByName } : null,
            items: run ? run.items : currentItems(t, ctx.photos),
            answers: mine,
          },
        ];
      });
    });
    lists.sort((a, b) => byOpening(templates)(a.lite, b.lite));
    out.push({ day, lists });
  }
  return out;
}

/**
 * İlk kontrol listesi günü (geçmiş bundan eskiye gitmez): ilk kayıt ya da ilk şablonun eklendiği iş günü. `branch`: tek
 * şube seçiliyken o şubenin ilk kaydı ve o şubenin ya da bütün şubelerin ilk listesi (şube ayrımı; "Tümü"de hepsi)
 */
export async function firstChecklistDay(db: Db, branch: BranchScope = ALL_BRANCHES): Promise<string | null> {
  const sablonSubesi = kapsamKosulu(s.checklistTemplates.branchId, branch);
  const [[run], [tpl]] = await Promise.all([
    db
      .select({ d: min(s.checklistRuns.date) })
      .from(s.checklistRuns)
      .where(kapsamKosulu(s.checklistRuns.branchId, branch)),
    db
      .select({ at: min(s.checklistTemplates.createdAt) })
      .from(s.checklistTemplates)
      .where(sablonSubesi && ((await ortakSablonlar(db, branch)) ? or(sablonSubesi, isNull(s.checklistTemplates.branchId)) : sablonSubesi)),
  ]);
  const days = [run?.d ?? null, tpl?.at ? businessDate(new Date(tpl.at)) : null].filter((d): d is string => Boolean(d)).sort();
  return days[0] ?? null;
}

// ---------------------------------------------------------------- Yanıt yazımı

/** Yanıtın işlemi: tamam, sorun var, ölçüm, kısa not, fotoğrafın notu, geri al, fotoğraf (yalnız fotoğraf yolundan) */
export type AnswerOp =
  | { op: "ok" }
  | { op: "issue"; note: string }
  | { op: "value"; value: number; note: string | null }
  | { op: "text"; text: string }
  | { op: "note"; note: string | null }
  | { op: "clear" }
  | { op: "photo"; photoId: number };

export type AnswerInput = { templateId: number; date: string; itemId: number } & AnswerOp;

/** Hangi madde türü hangi işlemi alır (fotoğraf yalnız fotoğraf yolundan gelir) */
const OPS: Record<ChecklistItemType, AnswerOp["op"][]> = {
  check: ["ok", "issue", "clear"],
  number: ["value", "clear"],
  text: ["text", "clear"],
  photo: ["photo", "note", "clear"],
};

export interface WriteResult {
  /** Yazılan yanıt; geri alındıysa null */
  answer: AnswerLite | null;
  prev: AnswerLite | null;
  /** Değişen ya da geri alınan fotoğraf: yanıttan sonra silinir */
  previousPhotoId: number | null;
  item: ChecklistItemSnap;
  /** Kaydın şubesi işlem geçmişine yazılır (logAnswerActivity) */
  run: { id: number; name: string; date: string; branchId: string };
  summary: RunLite;
  /** Bu yanıtla tamamlandı / tamamlanmışken eksildi */
  completedNow: boolean;
  reopened: boolean;
  /** false: yanıt öncekiyle aynıydı, bir şey yazılmadı */
  changed: boolean;
}

export interface WriteDeps {
  /** Fotoğraf deposu var mı (yoksa yeni kaydın anlık görüntüsüne fotoğraflı madde girmez) */
  photos: boolean;
  /** Fotoğrafı yanıta bağlar, aynı işlemde (src/server/storage/photos.ts keepPhoto) */
  linkPhoto(photoId: number, until: Date, tx: Tx): Promise<void>;
  /**
   * Asistanın kartı (docs/ASISTAN-ISLEMLER.md § 2.8). `gorulen`: kartın gördüğü madde ve yanıt; kayıt kilitliyken ondan
   * farklıysa yazılmaz. `geri`: kişi kendi kartını geri alıyor; önceki yanıt kimin ve hangi anın yanıtıysa öyle döner
   */
  kart?: { gorulen: GorulenYanit; geri?: true };
}

export interface GorulenYanit {
  madde: Pick<ChecklistItemSnap, "label" | "type" | "unit" | "min" | "max">;
  yanit: Pick<AnswerContent, "status" | "value" | "textValue" | "note"> | null;
}

function gorulenMi(g: GorulenYanit, item: ChecklistItemSnap, prev: AnswerContent | null): boolean {
  const madde = item.label === g.madde.label && item.type === g.madde.type && item.unit === g.madde.unit && item.min === g.madde.min && item.max === g.madde.max;
  return madde && (prev && g.yanit ? sameAnswer({ ...prev, photoId: null }, { ...g.yanit, photoId: null }) : prev === null && g.yanit === null);
}

interface Me {
  id: number;
  name: string;
  role: "admin" | "staff";
  /**
   * Şubesine kilitli personelin şubesi (src/server/branch-scope.ts staffBranchLock; sarmalayıcı
   * src/server/data/checklists.ts her yazımda verir): başka şubenin listesine yazamaz. Boş: serbest
   */
  lock?: string | null;
  /**
   * Kişinin göremediği şubeler (KP-56 kural b; sarmalayıcı her yazımda verir: kilitsiz personelde mağaza ve yurt dışı
   * şubesi): bu şubelerin şubeli listesine yazamaz. Bütün şubelerin listesinde kaydın şubesini `runBranch` reddeder
   */
  gizli?: readonly string[];
  /**
   * Bütün şubelerin listesinde kaydın şubesi (şube ayrımı; sarmalayıcı formun gönderdiği şubeyi `formBranch(…,
   * "checklist")` kuralıyla seçer): `{ id }` ya da kullanıcıya gösterilecek ret. Şubeli listede yok sayılır (kayıt
   * listenin şubesinde). Verilmezse bütün şubelerin listesine yazılmaz
   */
  runBranch?: { id: string } | { error: string } | null;
  /**
   * Kişinin şube kapsamı (docs/ROLLER.md › Şubelerle sınırlı yönetici): sınırlı yönetici yalnız kendi şubelerinin listesini ve
   * ortak listenin kendi şubelerindeki kaydını doldurur. Kapsamsız hesapta etkisi yok
   */
  kapsam?: KapsamKisisi;
}

/** Sınırlı yöneticiye kapalı liste ya da kayıt (`kayitSubesi` verilmezse yalnız listenin kendisi denetlenir) */
function kapsamDenetle(me: Me, sablonSubesi: string | null, kayitSubesi?: string): void {
  if (!me.kapsam || !kapsamliMi(me.kapsam)) return;
  const acik = kayitSubesi === undefined ? sablonSubesi === null || yoneticiSubeyiGorur(me.kapsam, sablonSubesi) : kontrolKaydiAcik(me.kapsam, sablonSubesi, kayitSubesi);
  if (!acik) throw new ChecklistError(KAPSAM_METINLERI.tr.KAYIT, 403);
}

/**
 * Kaydın şubesi: şubeli listede listenin şubesi, bütün şubelerin listesinde yazanın (yoksa ChecklistError). Bütün şubelerin
 * listesi mağazada ve yurt dışı şubesinde doldurulmaz (`ortakListeSubesi`)
 */
async function runBranchOf(db: Db, templateBranch: string | null, me: Me): Promise<string> {
  if (templateBranch) return templateBranch;
  if (me.runBranch && "id" in me.runBranch) {
    const { id } = me.runBranch;
    const [sube] = await db.select({ country: s.branches.country, businessType: s.branches.businessType }).from(s.branches).where(eq(s.branches.id, id)).limit(1);
    if (sube && !ortakListeSubesi(sube)) throw new ChecklistError(OTHER_BRANCH_TEXT, 403);
    return id;
  }
  throw new ChecklistError(me.runBranch && "error" in me.runBranch ? me.runBranch.error : BRANCH_REQUIRED, 409);
}

type NextAnswer = AnswerContent & { photoAt: Date | null };

/**
 * Bir yanıtı yazar (sunucu eylemi ve fotoğraf yolu ortak): yetki (liste etkin, personelse "Personel doldurabilir" ve
 * şubesine kilitliyse kendi şubesinin ya da bütün şubelerin listesi), gün kuralı (yalnız bugün; açılmış kayıt 05:30'a
 * kadar), günün kaydını ilk yanıtta açma (anlık görüntü), yanıtı yazma (öncekinin hâli sürümlere), tamamlanma.
 * Fotoğraf: yükleyenin, bağlanmamış "kontrol" fotoğrafı olmalı; aynı işlemde 60 gün saklanmak üzere bağlanır. Sorunlu
 * (aralık dışı ya da "Sorun var") yanıt geri alınamaz: kayıt silinmesin, değeri değiştirilir.
 */
export async function writeAnswer(db: DB, me: Me, input: AnswerInput, now: Date, deps: WriteDeps): Promise<WriteResult> {
  return db.transaction(async (tx) => {
    const t = s.checklistTemplates;
    const [tpl] = await tx
      .select()
      .from(t)
      .where(and(eq(t.id, input.templateId), eq(t.schedule, "daily")))
      .for("share")
      .limit(1);
    if (!tpl) throw new ChecklistError(dilli(listeMetin, (m) => m.listeBulunamadi), 404);
    kapsamDenetle(me, tpl.branchId);
    if (!tpl.active) throw new ChecklistError(dilli(listeMetin, (m) => m.buListeKapali), 409);
    // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
    if (me.role !== "admin" && !tpl.staffAllowed) throw new ChecklistError(dilli(listeMetin, (m) => m.buListeyiYalnizYonetici), 403);
    // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
    if (me.role !== "admin" && !branchLockAllows(tpl.branchId, me.lock, me.gizli)) throw new ChecklistError(OTHER_BRANCH_TEXT, 403);
    if (input.date > businessDate(now)) throw new ChecklistError(dilli(listeMetin, (m) => m.buGunIcinListe), 400);
    const branchId = await runBranchOf(tx, tpl.branchId, me);
    kapsamDenetle(me, tpl.branchId, branchId);

    let [run] = await tx.select().from(s.checklistRuns).where(runWhere(tpl.id, input.date, branchId)).for("update").limit(1);
    if (!canAnswerDay(input.date, now, Boolean(run))) throw new ChecklistError(DAY_CLOSED_TEXT, 409);
    if (!run) {
      // Geri alınacak ya da notu yazılacak yanıt yokken kayıt açılmaz
      if (input.op === "clear" || input.op === "note") throw new ChecklistError(LIST_CHANGED_TEXT, 409);
      if (!appliesOn(rowTiming(tpl), input.date)) throw new ChecklistError(dilli(listeMetin, (m) => m.buListeBugunYok), 409);
      const rows = await tx.select().from(s.checklistItems).where(eq(s.checklistItems.templateId, tpl.id));
      const snap = snapshotItems(rows.map(itemDto), { photos: deps.photos });
      if (!snap.length) throw new ChecklistError(dilli(listeMetin, (m) => m.buListedeMaddeYok), 409);
      // İki telefon aynı anda ilk yanıtı verirse ikincisi kaydı açmaz, birincinin kaydını kilitleyip ona yazar
      await tx
        .insert(s.checklistRuns)
        .values({ templateId: tpl.id, date: input.date, branchId, seq: 1, name: tpl.name, opensAt: tpl.opensAt, dueAt: tpl.dueAt, items: snap })
        .onConflictDoNothing();
      [run] = await tx.select().from(s.checklistRuns).where(runWhere(tpl.id, input.date, branchId)).for("update").limit(1);
      if (!run) throw new ChecklistError(LIST_CHANGED_TEXT, 409);
    }

    const item = run.items.find((i) => i.id === input.itemId);
    if (!item) throw new ChecklistError(LIST_CHANGED_TEXT, 409);
    if (!OPS[item.type].includes(input.op)) throw new ChecklistError(dilli(listeMetin, (m) => m.buMaddeBuSekilde), 400);
    // Saatlik bölüm (Tuvalet çizelgesi): saati gelmeden işaretlenmez
    if (slotLocked(input.date, item.section, now)) throw new ChecklistError(ikiDilde((dil) => slotLockedText(item.section, dil)), 409);

    const a = s.checklistAnswers;
    const [prevRow] = await tx
      .select()
      .from(a)
      .where(and(eq(a.runId, run.id), eq(a.itemId, item.id)))
      .limit(1);
    const prev = prevRow ? answerLite(prevRow) : null;
    if (deps.kart && !gorulenMi(deps.kart.gorulen, item, prev)) throw new ChecklistError(dilli(listeMetin, (m) => m.yanitDegisti), 409);
    const runRef = { id: run.id, name: run.name, date: run.date, branchId: run.branchId };

    // Yeni hâl
    let next: NextAnswer | null;
    switch (input.op) {
      case "ok":
        next = { status: "ok", value: null, textValue: null, note: null, photoId: null, photoAt: null };
        break;
      case "issue":
        if (!input.note.trim()) throw new ChecklistError(dilli(listeMetin, (m) => m.sorunuKisacaYazin));
        next = { status: "issue", value: null, textValue: null, note: input.note.trim(), photoId: null, photoAt: null };
        break;
      case "value": {
        const ok = inRange(item, input.value);
        const note = input.note?.trim() || null;
        if (!ok && !note) throw new ChecklistError(ikiDilde((dil) => listeMetin(dil).degerAralikDisindaNe(rangeText(item, dil))));
        next = { status: ok ? "ok" : "issue", value: input.value, textValue: null, note, photoId: null, photoAt: null };
        break;
      }
      case "text":
        if (!input.text.trim()) throw new ChecklistError(dilli(listeMetin, (m) => m.notuYazin));
        next = { status: "ok", value: null, textValue: input.text.trim(), note: null, photoId: null, photoAt: null };
        break;
      case "note":
        if (!prev?.photoAt) throw new ChecklistError(dilli(listeMetin, (m) => m.onceFotografiCekin), 409);
        next = { status: prev.status, value: prev.value, textValue: prev.textValue, note: input.note?.trim() || null, photoId: prev.photoId, photoAt: prevRow!.photoAt };
        break;
      case "photo": {
        const [photo] = await tx
          .select({ id: s.photos.id, kind: s.photos.kind, createdBy: s.photos.createdBy, linkedAt: s.photos.linkedAt, expiresAt: s.photos.expiresAt })
          .from(s.photos)
          .where(eq(s.photos.id, input.photoId))
          .for("update")
          .limit(1);
        if (!photo || photo.kind !== "kontrol" || photo.createdBy !== me.id || photo.linkedAt !== null || (photo.expiresAt !== null && photo.expiresAt <= now)) {
          throw new ChecklistError(dilli(listeMetin, (m) => m.fotografBulunamadiYenidenCekin), 409);
        }
        await deps.linkPhoto(photo.id, keepUntil("kontrol", input.date), tx);
        // Fotoğrafın notu yeniden çekince kalır
        next = { status: "ok", value: null, textValue: null, note: prev?.note ?? null, photoId: photo.id, photoAt: now };
        break;
      }
      case "clear":
        next = null;
        break;
    }

    let answer: AnswerLite | null = prev;
    let changed = false;
    if (next === null) {
      if (prev) {
        // Sorun kaydı silinmez (ilk aralık dışı ölçüm kaybolmasın): değer değiştirilir, geri alınmaz
        if (prev.status === "issue" || prev.history.some((v) => v.status === "issue")) {
          throw new ChecklistError(dilli(listeMetin, (m) => m.sorunBildirilenMaddeGeri), 409);
        }
        await tx.delete(a).where(eq(a.id, prev.id));
        answer = null;
        changed = true;
      }
    } else if (!prev || !sameAnswer(prev, next)) {
      // Geri al: yanlış işaret silinir, önceki yanıt sahibiyle ve saatiyle döner; kartın yazdığı sorunsa sürümlerde kalır
      const eski = deps.kart?.geri && prev && prevRow!.answeredBy === me.id ? prev.history.at(-1) : undefined;
      const donen = eski && sameAnswer({ ...eski, photoId: null }, next) ? eski : null;
      const values = {
        status: next.status,
        value: next.value,
        textValue: next.textValue,
        note: next.note,
        photoId: next.photoId,
        photoAt: next.photoAt,
        history: donen && prev!.status === "ok" ? prev!.history.slice(0, -1) : nextVersions(prev && { ...prev, byId: prevRow.answeredBy }, next),
        answeredBy: donen ? await hesapVarsa(tx, donen.byId) : me.id,
        answeredByName: donen?.by ?? me.name,
        answeredAt: donen ? new Date(donen.at) : now,
      };
      const [row] = prev
        ? await tx.update(a).set(values).where(eq(a.id, prev.id)).returning()
        : await tx
            .insert(a)
            .values({ runId: run.id, itemId: item.id, ...values })
            .returning();
      answer = answerLite(row);
      changed = true;
    }

    const previousPhotoId = prev?.photoId != null && prev.photoId !== (answer?.photoId ?? null) ? prev.photoId : null;
    const all = (await tx.select().from(a).where(eq(a.runId, run.id))).map(answerLite);
    const summary = runSummary(run.items, all, run.completedAt?.toISOString() ?? null);
    let completedNow = false;
    let reopened = false;
    if (summary.complete && !run.completedAt) {
      await tx.update(s.checklistRuns).set({ completedAt: now, completedBy: me.id, completedByName: me.name, updatedAt: now }).where(eq(s.checklistRuns.id, run.id));
      summary.completedAt = now.toISOString();
      completedNow = true;
    } else if (!summary.complete && run.completedAt) {
      await tx.update(s.checklistRuns).set({ completedAt: null, completedBy: null, completedByName: null, updatedAt: now }).where(eq(s.checklistRuns.id, run.id));
      summary.completedAt = null;
      reopened = true;
    } else if (changed) {
      await tx.update(s.checklistRuns).set({ updatedAt: now }).where(eq(s.checklistRuns.id, run.id));
    }
    return { answer, prev, previousPhotoId, item, run: runRef, summary, completedNow, reopened, changed };
  });
}

/** Geri dönen yanıtın sahibinin hesabı; silinmişse ya da sürümde kimlik yoksa null (adı kalır) */
async function hesapVarsa(tx: Db, id: number | null | undefined): Promise<number | null> {
  const [u] = id ? await tx.select({ id: s.users.id }).from(s.users).where(eq(s.users.id, id)).limit(1) : [];
  return u?.id ?? null;
}

/**
 * Fotoğraf yüklemeden önce: bu maddeye fotoğraf yazılabilir mi (writeAnswer'ın ilk adımları, yazmadan). Olmayacak bir
 * yanıt için fotoğraf depoya hiç girmesin.
 */
export async function checkPhotoTarget(db: Db, me: Me, target: { templateId: number; date: string; itemId: number }, now: Date, photos: boolean): Promise<void> {
  const [t] = await loadTemplates(db, { ids: [target.templateId] });
  if (!t) throw new ChecklistError(dilli(listeMetin, (m) => m.listeBulunamadi), 404);
  kapsamDenetle(me, t.branchId);
  if (!t.active) throw new ChecklistError(dilli(listeMetin, (m) => m.buListeKapali), 409);
  // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
  if (me.role !== "admin" && !t.staffAllowed) throw new ChecklistError(dilli(listeMetin, (m) => m.buListeyiYalnizYonetici), 403);
  // yönetici-kapsamı: sube şablon ve kayıt kapsamla okundu; yazımda kapsamDenetle
  if (me.role !== "admin" && !branchLockAllows(t.branchId, me.lock, me.gizli)) throw new ChecklistError(OTHER_BRANCH_TEXT, 403);
  if (target.date > businessDate(now)) throw new ChecklistError(dilli(listeMetin, (m) => m.buGunIcinListe), 400);
  if (!photos) throw new ChecklistError(dilli(listeMetin, (m) => m.fotografDeposuBuOrtamda), 503);
  const branchId = await runBranchOf(db, t.branchId, me);
  kapsamDenetle(me, t.branchId, branchId);
  const [run] = await db.select({ items: s.checklistRuns.items }).from(s.checklistRuns).where(runWhere(t.id, target.date, branchId)).limit(1);
  if (!canAnswerDay(target.date, now, Boolean(run))) throw new ChecklistError(DAY_CLOSED_TEXT, 409);
  if (!run && !appliesOn(timingOf(t), target.date)) throw new ChecklistError(dilli(listeMetin, (m) => m.buListeBugunYok), 409);
  const item = (run ? run.items : currentItems(t, photos)).find((i) => i.id === target.itemId);
  if (!item) throw new ChecklistError(LIST_CHANGED_TEXT, 409);
  if (item.type !== "photo") throw new ChecklistError(dilli(listeMetin, (m) => m.buMaddeBuSekilde), 400);
  if (slotLocked(target.date, item.section, now)) throw new ChecklistError(ikiDilde((dil) => slotLockedText(item.section, dil)), 409);
}

/**
 * Fotoğrafın bağlı olduğu kaydın günü, listenin personele açık olup olmadığı, açıldığı an ve kaydın şubesi (fotoğrafı
 * kim görür; bütün şubelerin listesinde fotoğraf çekildiği şubenin); bağlı değilse null
 */
export async function photoRun(db: Db, photoId: number): Promise<{ date: string; staffAllowed: boolean; staffSince: string | null; branchId: string | null } | null> {
  const [row] = await db
    .select({
      date: s.checklistRuns.date,
      staffAllowed: s.checklistTemplates.staffAllowed,
      staffSince: s.checklistTemplates.staffSince,
      branchId: s.checklistRuns.branchId,
    })
    .from(s.checklistAnswers)
    .innerJoin(s.checklistRuns, eq(s.checklistRuns.id, s.checklistAnswers.runId))
    .innerJoin(s.checklistTemplates, eq(s.checklistTemplates.id, s.checklistRuns.templateId))
    .where(eq(s.checklistAnswers.photoId, photoId))
    .limit(1);
  return row ? { date: row.date, staffAllowed: row.staffAllowed, staffSince: row.staffSince?.toISOString() ?? null, branchId: row.branchId } : null;
}
