import "server-only";

import { and, eq, inArray, isNull, like } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import {
  BACKFILL_KEY_PREFIX,
  BACKFILL_NO_TARGET,
  backfillBatchKey,
  type BackfillBatch,
  backfillForeignTargetText,
  backfillHedefleri,
  backfillKindLabel,
  type BackfillItem,
  type BackfillKind,
  type BackfillPick,
  backfillReference,
  backfillShortId,
  dayBefore,
  fixedReview,
  fixedStartedBefore,
  fixedWhenText,
  investmentDay,
  investmentReview,
  reminderStartDay,
} from "@/lib/branch-backfill";
import { anaParaSubesi } from "@/lib/branches";
import { accountDate, lockRefusal, type ClosedPeriods } from "@/lib/closed-period";
import { dateTR, dayTR, tl } from "@/lib/format";
import { currentVia } from "@/server/activity-via";
import { listBranches } from "@/server/branches";
import { loadClosedPeriods } from "@/server/closed-period";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import { getDb, schema as s, type DB } from "@/server/db";
import { paraKaydiKilidi } from "@/server/para";
import { UserError } from "@/server/user-error";

/*
 * Açılış öncesi kayıtları ilk şubeye toplu atamanın veritabanı tarafı (kurallar src/lib/branch-backfill.ts; belge
 * docs/SUBE.md › Açılış öncesi kayıtlar). Üç iş: önizleme (kayıt kayıt aday listesi; yazmaz), uygula (seçilenleri tek
 * işlemde hedef şubeye yazar, her kayıt işlem geçmişine "eski → yeni şube" düşer, toplu kimlik saklanır) ve geri al
 * (toplu kimlikle; yalnız hâlâ hedef şubede duran kayıtlar işletme geneline döner). Yalnız `branch_id IS NULL` satırlar
 * adaydır: şubesi olan kayıt hiçbir koşulda değişmez. Kasadan çıkan harcama aday değildir (şubesi kasanın; göç 0111 ve
 * Aylık harcamalar'ın düzeltmesi onu kasa satırının şubesine eşitler).
 */

type Reader = DB | Parameters<Parameters<DB["transaction"]>[0]>[0];
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

const PERIOD: Record<string, string> = { aylik: "aylık", gunluk: "günlük", haftalik: "haftalık", yillik: "yıllık" };

/** Önizleme: aday kayıtlar ve dayanak; dayanak yoksa (tek şube, açılış günü yazılı değil) nedeni */
export type BackfillPreview =
  | { ok: false; reason: string; recent: RecentBatch[] }
  | {
      ok: true;
      target: { id: string; name: string };
      targets: { id: string; name: string }[];
      /** Kesim günü ve sonradan açılan şubenin adı ("Marina, 13.11.2026'dan önce") */
      cutoff: string;
      laterName: string;
      items: BackfillItem[];
      recent: RecentBatch[];
    };

/** Son toplu atamalar (Geri al düğmesi için; geri alınmamışlar önce) */
export interface RecentBatch {
  id: string;
  shortId: string;
  at: string;
  by: string;
  targetName: string;
  count: number;
  undone: boolean;
}

/** Kayıt başına bir satır: hedef şube dışındaki adaylar (şubesiz) */
async function candidates(db: Reader, cutoff: string, closed: ClosedPeriods): Promise<BackfillItem[]> {
  const [fixed, investments, expenses, reminders] = await Promise.all([
    db.select().from(s.fixedExpenses).where(isNull(s.fixedExpenses.branchId)).orderBy(s.fixedExpenses.id),
    db.select().from(s.investments).where(isNull(s.investments.branchId)).orderBy(s.investments.id),
    db
      .select({ e: s.expenseEntries, category: s.expenseCategories.name })
      .from(s.expenseEntries)
      .innerJoin(s.expenseCategories, eq(s.expenseCategories.id, s.expenseEntries.categoryId))
      .where(and(isNull(s.expenseEntries.branchId), isNull(s.expenseEntries.cashOutId)))
      .orderBy(s.expenseEntries.date, s.expenseEntries.id),
    db.select().from(s.reminders).where(isNull(s.reminders.branchId)).orderBy(s.reminders.id),
  ]);
  const items: BackfillItem[] = [];
  for (const f of fixed) {
    if (!fixedStartedBefore(f.startMonth, cutoff)) continue;
    items.push({ kind: "sabit", id: f.id, title: f.name, detail: `${tl(f.amount)} · ${PERIOD[f.period] ?? f.period}`, when: fixedWhenText(f.startMonth), skip: null, review: fixedReview(f.startMonth, cutoff) });
  }
  for (const i of investments) {
    const day = investmentDay(i.date);
    if (day !== null && !dayBefore(day, cutoff)) continue;
    items.push({ kind: "yatirim", id: i.id, title: i.name, detail: tl(i.amount), when: day === null ? (i.date?.trim() ? i.date : "Tarihsiz") : i.date!.length === 7 ? i.date! : dateTR(day), skip: null, review: investmentReview(i.date, cutoff) });
  }
  for (const { e, category } of expenses) {
    if (!dayBefore(e.date, cutoff)) continue;
    // Kapalı döneme düşen harcamanın şubesi değişmez (Aylık harcamalar'ın kuralı, assertPeriodOpen): atlanır, nedeniyle listelenir
    const skip = lockRefusal([accountDate(e, closed)], closed);
    items.push({ kind: "harcama", id: e.id, title: e.description ? `${category} · ${e.description}` : category, detail: tl(e.amount, 2), when: dateTR(e.date), skip, review: null });
  }
  for (const r of reminders) {
    const start = reminderStartDay(r.anchorDate, dayTR(r.createdAt));
    if (!dayBefore(start, cutoff)) continue;
    items.push({ kind: "hatirlatici", id: r.id, title: r.title, detail: `${r.amount ? `${tl(r.amount)} · ` : ""}${r.repeat === "none" ? dateTR(r.dueDate) : "tekrarlı"}`, when: dateTR(start), skip: null, review: null });
  }
  return items;
}

/** Son toplu atamalar (en yeni önce, en çok 5) */
async function recentBatches(db: Reader): Promise<RecentBatch[]> {
  const rows = await db
    .select({ key: s.integrationState.key, value: s.integrationState.value })
    .from(s.integrationState)
    .where(like(s.integrationState.key, `${BACKFILL_KEY_PREFIX}%`));
  return rows
    .map((r) => ({ id: r.key.slice(BACKFILL_KEY_PREFIX.length), b: r.value as BackfillBatch }))
    .sort((a, b) => b.b.at.localeCompare(a.b.at))
    .slice(0, 5)
    .map(({ id, b }) => ({ id, shortId: backfillShortId(id), at: b.at, by: b.by, targetName: b.targetName, count: b.records.length, undone: Boolean(b.undoneAt) }));
}

/** Önizleme: `targetId` verilmezse ilk açılan şube. Yazmaz */
export async function previewBackfill(targetId?: string | null, db: Reader = getDb()): Promise<BackfillPreview> {
  const [branches, recent] = await Promise.all([listBranches(), recentBatches(db)]);
  const ref = backfillReference(branches);
  if (!ref.ok) return { ok: false, reason: ref.reason, recent };
  // Hedef listesi yalnız ana para birimli şubeler (P10c artığı; Uygula yabancıyı zaten reddeder)
  const { hedefler, varsayilan } = backfillHedefleri(ref.targets, ref.first);
  if (!varsayilan) return { ok: false, reason: BACKFILL_NO_TARGET, recent };
  const target = hedefler.find((b) => b.id === targetId) ?? varsayilan;
  const closed = await loadClosedPeriods(db);
  return {
    ok: true,
    target: { id: target.id, name: target.name },
    targets: hedefler.map((b) => ({ id: b.id, name: b.name })),
    cutoff: ref.cutoff,
    laterName: ref.later.name,
    items: await candidates(db, ref.cutoff, closed),
    recent,
  };
}

/** İşlem geçmişine yazılan kayıt metni: "Sabit gider · Elektrik: İşletme geneli → Tuzla" */
const logText = (kind: BackfillKind, title: string, from: string, to: string, tail = ""): string => `${backfillKindLabel(kind)} · ${title}: ${from} → ${to}${tail}`;

export interface BackfillResult {
  batchId: string;
  shortId: string;
  target: string;
  targetName: string;
  /** Yazılan kayıt sayısı (tür başına) */
  applied: number;
  /** Seçildi ama yazılmayanlar ve nedeni (kapalı dönem, bu arada değişti) */
  skipped: { kind: BackfillKind; id: number; title: string; reason: string }[];
}

const SKIP_CHANGED = "Bu arada değişti (artık şubesiz ya da aday değil)";

/** Tabloya göre şube güncellemesi: yalnız şubesi hâlâ `expect` olan satırlar (null: şubesiz); yazılan kimlikler döner */
async function setBranch(tx: Tx, kind: BackfillKind, ids: number[], expect: string | null, to: string | null): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const where = <T extends { id: PgColumn; branchId: PgColumn }>(t: T) => and(inArray(t.id, ids), expect === null ? isNull(t.branchId) : eq(t.branchId, expect));
  const set = { branchId: to };
  const rows =
    kind === "sabit"
      ? await tx.update(s.fixedExpenses).set(set).where(where(s.fixedExpenses)).returning({ id: s.fixedExpenses.id })
      : kind === "yatirim"
        ? await tx.update(s.investments).set(set).where(where(s.investments)).returning({ id: s.investments.id })
        : kind === "harcama"
          ? await tx.update(s.expenseEntries).set(set).where(where(s.expenseEntries)).returning({ id: s.expenseEntries.id })
          : await tx.update(s.reminders).set(set).where(where(s.reminders)).returning({ id: s.reminders.id });
  return new Set(rows.map((r) => r.id));
}

/**
 * Seçilen kayıtları hedef şubeye yazar: tek işlem. Sunucu adayları yeniden okur; seçilen kayıt aday değilse (bu arada
 * değişti, şubesi doldu) ya da kapalı dönemdeyse atlanır ve nedeniyle döner. Her kayıt işlem geçmişine eski → yeni şube
 * ile düşer; toplu kimlik saklanır (`undoBackfill`)
 */
export async function applyBackfill(me: { id?: number; name: string }, targetId: string, picks: readonly BackfillPick[], db: DB = getDb()): Promise<BackfillResult> {
  const branches = await listBranches();
  const ref = backfillReference(branches);
  if (!ref.ok) throw new UserError(ref.reason);
  const target = ref.targets.find((b) => b.id === targetId);
  if (!target) throw new UserError("Hedef şube bulunamadı ya da kapalı; sayfayı yenileyin");
  // Adaylar işletme geneli (Türk lirası) kayıtlar: yabancı para birimli şubeye atanmaz (P10c; para dönüşümü yok)
  const hedef = branches.find((b) => b.id === target.id);
  if (hedef && !anaParaSubesi(hedef)) throw new UserError(backfillForeignTargetText(target.name, hedef.currency));
  const batchId = crypto.randomUUID();
  const short = backfillShortId(batchId);
  const result = await db.transaction(async (tx) => {
    // Hedef şube kayıtları alınca para kaydı olur: şube satırı kilitli, Türk lirasında kalmalı (K-05; kapı yukarıda)
    await paraKaydiKilidi(tx, ANA_PARA_BIRIMI, target.id);
    const closed = await loadClosedPeriods(tx);
    const items = await candidates(tx, ref.cutoff, closed);
    const byKey = new Map(items.map((i) => [`${i.kind}:${i.id}`, i]));
    const skipped: BackfillResult["skipped"] = [];
    const wanted = new Map<string, BackfillItem>();
    for (const p of picks) {
      const key = `${p.kind}:${p.id}`;
      const item = byKey.get(key);
      if (!item) {
        skipped.push({ kind: p.kind, id: p.id, title: `${backfillKindLabel(p.kind)} #${p.id}`, reason: SKIP_CHANGED });
      } else if (item.skip) {
        skipped.push({ kind: item.kind, id: item.id, title: item.title, reason: item.skip });
      } else wanted.set(key, item);
    }
    const written: BackfillItem[] = [];
    for (const kind of ["sabit", "yatirim", "harcama", "hatirlatici"] as const) {
      const mine = [...wanted.values()].filter((i) => i.kind === kind);
      const done = await setBranch(tx, kind, mine.map((i) => i.id), null, target.id);
      for (const i of mine) {
        if (done.has(i.id)) written.push(i);
        else skipped.push({ kind, id: i.id, title: i.title, reason: SKIP_CHANGED });
      }
    }
    if (written.length) {
      // İşlem geçmişi: her kayıt kendi satırıyla (eski → yeni şube), hedef şubenin kaydı olarak
      for (const i of written) {
        await tx.insert(s.activityLog).values({
          userName: me.name,
          userId: typeof me.id === "number" ? me.id : null,
          action: "Kaydın şubesi değişti",
          detail: logText(i.kind, i.title, "İşletme geneli", target.name, ` · toplu atama ${short}`).slice(0, 500),
          via: currentVia(),
          branchId: target.id,
        });
      }
      const batch: BackfillBatch = {
        at: new Date().toISOString(),
        by: me.name,
        target: target.id,
        targetName: target.name,
        records: written.map((i) => ({ kind: i.kind, id: i.id, title: i.title })),
      };
      await tx.insert(s.integrationState).values({ key: backfillBatchKey(batchId), value: batch });
    }
    return { written, skipped };
  });
  return { batchId, shortId: short, target: target.id, targetName: target.name, applied: result.written.length, skipped: result.skipped };
}

export interface BackfillUndoResult {
  /** Eski haline (işletme geneli) dönen kayıt sayısı */
  restored: number;
  /** Dönmeyenler ve nedeni (şubesi bu arada değişti, kapalı dönem) */
  skipped: { kind: BackfillKind; id: number; title: string; reason: string }[];
}

/**
 * Toplu atamayı geri alır: toplu kimlikteki her kayıt hâlâ hedef şubedeyse işletme geneline döner (bu arada başka şubeye
 * alınmış kayda dokunulmaz); kapalı döneme düşen harcama dönmez. Bir toplu atama bir kez geri alınır. Her kayıt işlem
 * geçmişine yeni → eski şube ile düşer
 */
export async function undoBackfill(me: { id?: number; name: string }, batchId: string, db: DB = getDb()): Promise<BackfillUndoResult> {
  if (!/^[0-9a-f-]{36}$/.test(batchId)) throw new UserError("Toplu atama bulunamadı; sayfayı yenileyin");
  const key = backfillBatchKey(batchId);
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(s.integrationState).where(eq(s.integrationState.key, key)).for("update").limit(1);
    if (!row) throw new UserError("Toplu atama bulunamadı; sayfayı yenileyin");
    const batch = row.value as BackfillBatch;
    if (batch.undoneAt) throw new UserError("Bu toplu atama zaten geri alındı");
    const closed = await loadClosedPeriods(tx);
    const skipped: BackfillUndoResult["skipped"] = [];
    const restored: BackfillBatch["records"] = [];
    for (const kind of ["sabit", "yatirim", "harcama", "hatirlatici"] as const) {
      let mine = batch.records.filter((r) => r.kind === kind);
      if (kind === "harcama" && mine.length) {
        // Kapalı döneme düşen harcama dönmez (atamadan sonra dönem kapanmış olabilir)
        const rows = await tx.select().from(s.expenseEntries).where(inArray(s.expenseEntries.id, mine.map((r) => r.id)));
        const locked = new Map(rows.map((e) => [e.id, lockRefusal([accountDate(e, closed)], closed)]));
        mine = mine.filter((r) => {
          const why = locked.get(r.id);
          if (why) skipped.push({ ...r, reason: why });
          return !why;
        });
      }
      const done = await setBranch(tx, kind, mine.map((r) => r.id), batch.target, null);
      for (const r of mine) {
        if (done.has(r.id)) restored.push(r);
        else skipped.push({ ...r, reason: "Şubesi bu arada değişti ya da kayıt silindi; dokunulmadı" });
      }
    }
    for (const r of restored) {
      await tx.insert(s.activityLog).values({
        userName: me.name,
        userId: typeof me.id === "number" ? me.id : null,
        action: "Kaydın şubesi değişti",
        detail: logText(r.kind, r.title, batch.targetName, "İşletme geneli", ` · toplu atama ${backfillShortId(batchId)} geri alındı`).slice(0, 500),
        via: currentVia(),
        branchId: batch.target,
      });
    }
    await tx
      .update(s.integrationState)
      .set({ value: { ...batch, undoneAt: new Date().toISOString() } satisfies BackfillBatch, updatedAt: new Date() })
      .where(eq(s.integrationState.key, key));
    return { restored: restored.length, skipped };
  });
}
