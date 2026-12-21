import "server-only";

import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";

import { STANDING_CARD_MS } from "@/lib/assistant/kalici-izin";
import { OP_UNDO_MS, type OpStatus, type OpVerify } from "@/lib/assistant/ops";
import { getDb, schema as s } from "@/server/db";

/*
 * Onay kartlarının planları (assistant_ops; docs/ASISTAN-ISLEMLER.md › Tek kullanımlık onay). Her geçiş tek koşullu
 * UPDATE'tir: sahibi, durumu ve süresi aynı sorguda denetlenir. Satır dönmezse hiçbir şey yapılmaz; çift dokunuş ve
 * yeniden gönderilen istek ikinci kayıt açamaz.
 *
 * Çok adımlı planın (AS1-4, § 1.17) adım satırları (`plan_id` dolu) kendi başına tüketilmez, vazgeçilmez, geri alınmaz ve
 * okunmaz: kartın düğmelerinin bütün geçişleri `plan_id` boş satırda. Adımların durumu yalnız planın onayı ve Geri al'ı
 * sırasında, planın satırı "running" / "undoing" iken yazılır (setStep).
 */

export type OpRow = typeof s.assistantOps.$inferSelect;

/** Kimlik uuid değilse sorgu hiç gitmez (Postgres'in tür hatası yerine "bulunamadı") */
export const parseOpId = (raw: unknown): string | null => {
  const r = z.uuid().safeParse(raw);
  return r.success ? r.data : null;
};

/** Çok adımlı plan: planın satırı ve sırayla adımlarınınki tek işlemde (biri yazılamazsa hiçbiri) */
export async function createStepPlan(p: {
  userId: number;
  tool: string;
  input: unknown;
  preview: unknown;
  branch: string | null;
  expiresAt: Date;
  steps: readonly { tool: string; input: unknown; preview: unknown; branch: string | null }[];
}): Promise<{ id: string }> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .insert(s.assistantOps)
      .values({ userId: p.userId, tool: p.tool, input: p.input, preview: p.preview, branch: p.branch, expiresAt: p.expiresAt })
      .returning({ id: s.assistantOps.id });
    await tx
      .insert(s.assistantOps)
      .values(p.steps.map((st, i) => ({ userId: p.userId, tool: st.tool, input: st.input, preview: st.preview, branch: st.branch, expiresAt: p.expiresAt, planId: row.id, step: i })));
    return row;
  });
}

/** Planın adım satırları, sırayla */
export async function getSteps(planId: string): Promise<OpRow[]> {
  return getDb().select().from(s.assistantOps).where(eq(s.assistantOps.planId, planId)).orderBy(asc(s.assistantOps.step));
}

/**
 * Adımın durumu ve sonucu (yalnız planın onayı ve Geri al'ı içinden). `result` verilirse var olan sonuca eklenir (geri
 * almanın iletisi yapılmanınkini silmez)
 */
export async function setStep(id: string, p: { status: OpStatus; result?: Record<string, unknown>; undo?: unknown; doneAt?: Date; undoneAt?: Date }): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({
      status: p.status,
      ...(p.result ? { result: sql`coalesce(${s.assistantOps.result}, '{}'::jsonb) || ${JSON.stringify(p.result)}::jsonb` } : {}),
      ...(p.undo === undefined ? {} : { undo: p.undo ?? null }),
      ...(p.doneAt ? { doneAt: p.doneAt } : {}),
      ...(p.undoneAt ? { undoneAt: p.undoneAt } : {}),
    })
    .where(and(eq(s.assistantOps.id, id), isNotNull(s.assistantOps.planId)));
}

/** Sırası gelmeyen adımlar planla birlikte kapanır (plan yapılamadı, vazgeçildi ya da süresi doldu) */
export async function closeSteps(planId: string, status: Extract<OpStatus, "cancelled" | "expired">, from: readonly OpStatus[] = ["pending"]): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({ status })
    .where(and(eq(s.assistantOps.planId, planId), inArray(s.assistantOps.status, [...from])));
}

export async function createPlan(p: { userId: number; tool: string; input: unknown; preview: unknown; branch: string | null; expiresAt: Date; standingId?: number }): Promise<{ id: string }> {
  const [row] = await getDb()
    .insert(s.assistantOps)
    .values({ userId: p.userId, tool: p.tool, input: p.input, preview: p.preview, branch: p.branch, expiresAt: p.expiresAt, ...(p.standingId ? { standingId: p.standingId } : {}) })
    .returning({ id: s.assistantOps.id });
  return row;
}

/** Planın Geri al penceresi: kalıcı iznin kartında 24 saat (AS1-8), öteki kartlarda 1 saat */
export const undoMsOf = (row: Pick<OpRow, "standingId">): number => (row.standingId !== null && row.standingId !== undefined ? STANDING_CARD_MS : OP_UNDO_MS);

/** Onay: bekleyen, süresi geçmemiş ve bu kullanıcının planı "running" olur ve döner; yoksa null (hiçbir şey yapılmaz) */
export async function consumePlan(id: string, userId: number, now: Date = new Date()): Promise<OpRow | null> {
  const [row] = await getDb()
    .update(s.assistantOps)
    .set({ status: "running" })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.userId, userId), eq(s.assistantOps.status, "pending"), gt(s.assistantOps.expiresAt, now), isNull(s.assistantOps.planId)))
    .returning();
  return row ?? null;
}

/** Bu kullanıcının planı (başkasınınki yokmuş gibi) */
export async function getPlan(id: string, userId: number): Promise<OpRow | null> {
  const [row] = await getDb()
    .select()
    .from(s.assistantOps)
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.userId, userId), isNull(s.assistantOps.planId)))
    .limit(1);
  return row ?? null;
}

/** Çalışan planı kapatır (yalnız "running" iken) */
export async function finishPlan(id: string, status: Extract<OpStatus, "done" | "failed" | "unknown">, result: { message: string; verify?: OpVerify }, undo: unknown = null): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({ status, result, undo: undo ?? null, doneAt: new Date() })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.status, "running"), isNull(s.assistantOps.planId)));
}

/**
 * Doğrulamanın sonucu `result.verify`'a eklenir (iletiye ve durumuna dokunmaz; Geri al araya girdiyse de birleşir). `undo`
 * verilirse geri al görüntüsü okunan değerle yenilenir (types.ts OpVerifier)
 */
export async function saveVerify(id: string, verify: OpVerify, undo?: unknown): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({ result: sql`coalesce(${s.assistantOps.result}, '{}'::jsonb) || ${JSON.stringify({ verify })}::jsonb`, ...(undo === undefined ? {} : { undo }) })
    .where(eq(s.assistantOps.id, id));
}

/** Süresi geçen bekleyen planı "expired" yapar */
export async function expirePlan(id: string, now: Date = new Date()): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({ status: "expired" })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.status, "pending"), lte(s.assistantOps.expiresAt, now), isNull(s.assistantOps.planId)));
}

/** Vazgeç: yalnız bekleyen ve bu kullanıcının planı */
export async function cancelPlan(id: string, userId: number): Promise<boolean> {
  const rows = await getDb()
    .update(s.assistantOps)
    .set({ status: "cancelled", doneAt: new Date() })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.userId, userId), eq(s.assistantOps.status, "pending"), isNull(s.assistantOps.planId)))
    .returning({ id: s.assistantOps.id });
  return rows.length > 0;
}

/**
 * Geri al: yapılmış, geri alma görüntüsü olan, süresi geçmemiş planı "undoing" yapar (tek kullanımlık). Doğrulaması tutmayan
 * plan yalnız farkı gören karttan alınır (`diffSeen`)
 */
export async function claimUndo(id: string, userId: number, since: Date, diffSeen: boolean, standingSince: Date = since): Promise<OpRow | null> {
  const [row] = await getDb()
    .update(s.assistantOps)
    .set({ status: "undoing" })
    .where(
      and(
        eq(s.assistantOps.id, id),
        eq(s.assistantOps.userId, userId),
        isNull(s.assistantOps.planId),
        eq(s.assistantOps.status, "done"),
        isNotNull(s.assistantOps.undo),
        sql`${s.assistantOps.undo} <> 'null'::jsonb`,
        // Kalıcı iznin kartında pencere 24 saat (`standingSince`; AS1-8); öteki kartlarda `since`
        or(gt(s.assistantOps.doneAt, since), and(isNotNull(s.assistantOps.standingId), gt(s.assistantOps.doneAt, standingSince))),
        diffSeen ? undefined : sql`${s.assistantOps.result} #>> '{verify,state}' is distinct from 'mismatch'`,
      ),
    )
    .returning();
  return row ?? null;
}

/** Bir eylemin en uzun süresinden epey fazla: bundan eski "running" / "undoing" satırı yarıda kalmıştır */
export const STUCK_AFTER_MS = 15 * 60_000;

/**
 * Yarıda kalan planlar (sunucu eylemi kesildi, süreç yeniden başladı): süresi (onay) ya da geri al penceresi bittikten
 * STUCK_AFTER_MS sonra hâlâ "running" / "undoing" olan plan "unknown" olur (yazım olmuş olabilir). Yalnız bu
 * kullanıcının bu planı; kartın durumu okunurken çağrılır.
 */
export async function settleStuck(id: string, userId: number, now: Date = new Date()): Promise<void> {
  const runningSince = new Date(now.getTime() - STUCK_AFTER_MS);
  const undoingSince = new Date(now.getTime() - OP_UNDO_MS - STUCK_AFTER_MS);
  // Kalıcı iznin kartının Geri al penceresi 24 saat (AS1-8): pencere içinde süren geri alma yarıda sayılmaz
  const standingUndoingSince = new Date(now.getTime() - STANDING_CARD_MS - STUCK_AFTER_MS);
  await getDb()
    .update(s.assistantOps)
    .set({ status: "unknown" })
    .where(
      and(
        eq(s.assistantOps.id, id),
        eq(s.assistantOps.userId, userId),
        isNull(s.assistantOps.planId),
        or(
          and(eq(s.assistantOps.status, "running"), lt(s.assistantOps.expiresAt, runningSince)),
          and(eq(s.assistantOps.status, "undoing"), lt(s.assistantOps.doneAt, undoingSince), or(isNull(s.assistantOps.standingId), lt(s.assistantOps.doneAt, standingUndoingSince))),
        ),
      ),
    );
}

/** Geri almanın sonucu: başardıysa "undone", olmadıysa yeniden "done" (kart yapılmış kalır), beklenmeyende "unknown" */
export async function finishUndo(id: string, status: "undone" | "done" | "unknown", message: string): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({
      status,
      ...(status === "undone" ? { undoneAt: new Date() } : {}),
      result: sql`coalesce(${s.assistantOps.result}, '{}'::jsonb) || ${JSON.stringify({ undoMessage: message })}::jsonb`,
    })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.status, "undoing"), isNull(s.assistantOps.planId)));
}
