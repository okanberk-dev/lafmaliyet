import "server-only";

import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";

import { STANDING_CARD_MS } from "@/lib/assistant/kalici-izin";
import { OP_IKINCI_EN_AZ_MS, OP_IKINCI_EN_COK_MS, OP_TTL_MS, OP_UNDO_MS, type OnayIstegi, type OpStatus, type OpVerify } from "@/lib/assistant/ops";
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

/** Var olan sonuca eklenir: onayın izi, iletiyle ve doğrulamayla birlikte durur */
const sonucaEkle = (x: Record<string, unknown>) => sql`coalesce(${s.assistantOps.result}, '{}'::jsonb) || ${JSON.stringify(x)}::jsonb`;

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
      ...(p.result ? { result: sonucaEkle(p.result) } : {}),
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

/** `standingId`: kartı kalıcı izin açtı (docs/ASISTAN-ISLEMLER.md § 1.24) */
export async function createPlan(p: { userId: number; tool: string; input: unknown; preview: unknown; branch: string | null; expiresAt: Date; standingId?: number }): Promise<{ id: string }> {
  const [row] = await getDb()
    .insert(s.assistantOps)
    .values({ userId: p.userId, tool: p.tool, input: p.input, preview: p.preview, branch: p.branch, expiresAt: p.expiresAt, ...(p.standingId ? { standingId: p.standingId } : {}) })
    .returning({ id: s.assistantOps.id });
  return row;
}

/** Bu kullanıcının bekleyen, süresi geçmemiş planı */
const bekleyen = (id: string, userId: number, now: Date) =>
  and(eq(s.assistantOps.id, id), eq(s.assistantOps.userId, userId), eq(s.assistantOps.status, "pending"), gt(s.assistantOps.expiresAt, now), isNull(s.assistantOps.planId));

/**
 * Onayın izi (`result`; sunucunun saati ms, kanal yalnız iz): `onay` kişinin dokunuşu, iki kez sorulan işte birincisi (`ozet`:
 * ikinci çağrının anahtarının özeti) ve içinde ikincisi (`kesin`); `kendiliginden` hiçbir dokunuş olmadan uygulanan `hemen` kart;
 * `kaliciIzin` sabah işinin uyguladığı kart (§ 1.24) ve izninin numarası
 */
export type OnayIzi = { saat: number; kanal: NonNullable<OnayIstegi["kanal"]> };

/**
 * Tek aşamalı onay: bekleyen, süresi geçmemiş ve bu kullanıcının planı "running" olur ve döner; yoksa null (hiçbir şey
 * yapılmaz). İki kez sorulan plan buradan geçmez (confirm.ts): consumeIkinci
 */
export async function consumePlan(id: string, userId: number, now: Date = new Date(), iz?: { onay: OnayIzi } | { kendiliginden: OnayIzi } | { kaliciIzin: { saat: number; izin: number } }): Promise<OpRow | null> {
  const [row] = await getDb()
    .update(s.assistantOps)
    .set({ status: "running", ...(iz ? { result: sonucaEkle(iz) } : {}) })
    .where(bekleyen(id, userId, now))
    .returning();
  return row ?? null;
}

/**
 * İki kez sorulan planın birinci onayı: plan beklemede kalır, yalnız iz ve anahtarın özeti yazılır. Yeniden gelen birinci onay
 * öncekinin yerine geçer: eski anahtar tutmaz. Plan beklemiyorsa false
 */
export async function ilkOnayiYaz(id: string, userId: number, now: Date, onay: OnayIzi & { ozet: string }): Promise<boolean> {
  const rows = await getDb()
    .update(s.assistantOps)
    .set({ result: sonucaEkle({ onay }) })
    .where(bekleyen(id, userId, now))
    .returning({ id: s.assistantOps.id });
  return rows.length > 0;
}

/**
 * İki kez sorulan planın ikinci onayı: anahtarın özeti ve süresi (en az OP_IKINCI_EN_AZ_MS, en çok OP_IKINCI_EN_COK_MS) planı
 * tüketen UPDATE'in kendi koşuludur; tutmazsa null, hiçbir şey yazılmaz. Birinci onayın izi kalır, yanına ikincisi eklenir
 */
export async function consumeIkinci(id: string, userId: number, now: Date, ozet: string, kesin: OnayIzi): Promise<OpRow | null> {
  const saat = sql`(${s.assistantOps.result} #>> '{onay,saat}')::bigint`;
  const [row] = await getDb()
    .update(s.assistantOps)
    .set({ status: "running", result: sql`jsonb_set(${s.assistantOps.result}, '{onay,kesin}', ${JSON.stringify(kesin)}::jsonb)` })
    .where(
      and(
        bekleyen(id, userId, now),
        sql`${s.assistantOps.result} #>> '{onay,ozet}' = ${ozet}`,
        sql`${saat} between ${now.getTime() - OP_IKINCI_EN_COK_MS}::bigint and ${now.getTime() - OP_IKINCI_EN_AZ_MS}::bigint`,
      ),
    )
    .returning();
  return row ?? null;
}

/** Yinelenen söz bu kadar süre içinde gelir (ses tanımanın tekrarı, yeniden gönderme): kartın ömrü kadar */
const AZ_ONCE_MS = OP_TTL_MS;

/**
 * Bu kişi bu işi aynı değerlerle az önce yaptı mı (planın adımı da; geri alınan ve başarısız olan sayılmaz). `args`: kartın
 * sakladığı değerlerden aranan alanlar; `kopyaId`: işin açtığı kaydın kimliği de aynı kayıt sayılır (ertelenen dönemin kopyası)
 */
export async function azOnceYapildi(userId: number, tool: string, args: { by: string } & Record<string, string | number>, now: Date, kopyaId?: number): Promise<boolean> {
  const { by, ...kimlik } = args;
  const iceren = (x: Record<string, string | number>) => sql`${s.assistantOps.preview} -> 'args' @> ${JSON.stringify(x)}::jsonb`;
  const [r] = await getDb()
    .select({ id: s.assistantOps.id })
    .from(s.assistantOps)
    .where(
      and(
        eq(s.assistantOps.userId, userId),
        eq(s.assistantOps.tool, tool),
        inArray(s.assistantOps.status, ["done", "unknown"]),
        gt(s.assistantOps.doneAt, new Date(now.getTime() - AZ_ONCE_MS)),
        iceren({ by }),
        kopyaId === undefined ? iceren(kimlik) : or(iceren(kimlik), sql`${s.assistantOps.undo} @> ${JSON.stringify({ createdId: kopyaId })}::jsonb`),
      ),
    )
    .limit(1);
  return r !== undefined;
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

/** Çalışan planı kapatır (yalnız "running" iken); sonuç onayın izini ezmez, yanına yazılır */
export async function finishPlan(id: string, status: Extract<OpStatus, "done" | "failed" | "unknown">, result: { message: string; verify?: OpVerify }, undo: unknown = null): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({ status, result: sonucaEkle(result), undo: undo ?? null, doneAt: new Date() })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.status, "running"), isNull(s.assistantOps.planId)));
}

/**
 * Doğrulamanın sonucu `result.verify`'a eklenir (iletiye ve durumuna dokunmaz; Geri al araya girdiyse de birleşir). `undo`
 * verilirse geri al görüntüsü okunan değerle yenilenir (types.ts OpVerifier)
 */
export async function saveVerify(id: string, verify: OpVerify, undo?: unknown): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({ result: sonucaEkle({ verify }), ...(undo === undefined ? {} : { undo }) })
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
 * Sabah işinin kendi kapattığı bekleyen kart (kalıcı izin, § 1.24): "failed", nedeniyle. Kişinin vazgeçmesi ("cancelled")
 * değildir: izin aynı haftayı sıradaki gününde yeniden dener
 */
export async function failPending(id: string, userId: number, message: string): Promise<void> {
  await getDb()
    .update(s.assistantOps)
    .set({ status: "failed", result: sonucaEkle({ message }), doneAt: new Date() })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.userId, userId), eq(s.assistantOps.status, "pending"), isNull(s.assistantOps.planId)));
}

/** Planın Geri al penceresi: kalıcı iznin kartında 24 saat, öteki kartlarda 1 saat */
export const undoMsOf = (row: Pick<OpRow, "standingId">): number => (row.standingId ? STANDING_CARD_MS : OP_UNDO_MS);

/**
 * Geri al: yapılmış, geri alma görüntüsü olan, süresi geçmemiş planı "undoing" yapar (tek kullanımlık). Doğrulaması tutmayan
 * plan yalnız farkı gören karttan alınır (`diffSeen`). `standingSince`: kalıcı iznin kartında pencerenin başı (24 saat)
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
 * STUCK_AFTER_MS sonra hâlâ "running" / "undoing" olan plan "unknown" olur (yazım olmuş olabilir). Kalıcı iznin kartı 24
 * saat geçerlidir: onda süre değil onayın anı (`result`: kişinin kesin ya da tek onayı, yoksa iznin sabahki onayı) sayılır.
 * Yalnız bu kullanıcının bu planı; kartın durumu okunurken çağrılır.
 */
export async function settleStuck(id: string, userId: number, now: Date = new Date()): Promise<void> {
  const runningSince = new Date(now.getTime() - STUCK_AFTER_MS);
  const undoingSince = new Date(now.getTime() - OP_UNDO_MS - STUCK_AFTER_MS);
  // Kalıcı iznin kartında pencere 24 saat: pencere içinde süren geri alma yarıda kalmış sayılmaz
  const standingUndoingSince = new Date(now.getTime() - STANDING_CARD_MS - STUCK_AFTER_MS);
  const sonuc = s.assistantOps.result;
  const onayAni = sql`coalesce(${sonuc} #>> '{onay,kesin,saat}', ${sonuc} #>> '{onay,saat}', ${sonuc} #>> '{kaliciIzin,saat}')::numeric`;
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
          and(eq(s.assistantOps.status, "running"), isNotNull(s.assistantOps.standingId), sql`${onayAni} < ${runningSince.getTime()}::numeric`),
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
      result: sonucaEkle({ undoMessage: message }),
    })
    .where(and(eq(s.assistantOps.id, id), eq(s.assistantOps.status, "undoing"), isNull(s.assistantOps.planId)));
}
