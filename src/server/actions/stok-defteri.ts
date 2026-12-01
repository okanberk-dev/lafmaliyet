"use server";

import { and, desc, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { monthLabel } from "@/lib/format";
import { dayAblativeTR } from "@/lib/reminders";
import { startIssue, startsOnFor } from "@/lib/stok-defteri";
import { requireAdmin } from "@/server/auth/dal";
import { loadLedgerView } from "@/server/data/stok-defteri";
import { getDb, schema as s } from "@/server/db";

import { logActivity } from "./log";
import { attempt, UserError, zMonth } from "./util";

/**
 * Sürekli stok defterinin eylemleri (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md §6, §17). Yalnız yönetici.
 * Defter yalnız kendi tablosuna (`stock_ledger_periods`) ve işlem geçmişine yazar: sayım, fatura, satış, zayi, ayar ve
 * Gelir-gider tablolarına hiçbir şey yazılmaz, hiçbir ayın rakamı değişmez (§6.2).
 */

const zBranch = z.string().trim().min(1, "Şube seçin").max(40);

/** Aynı şubenin iki başlatma / durdurma isteği aynı anda işlenmesin (işlem bitince bırakılır) */
const branchLock = (branchId: string) => sql`select pg_advisory_xact_lock(hashtext(${`stok-defteri:${branchId}`}))`;

/**
 * Sürekli stoğu başlat: şubenin EN SON TAM sayımından yeni bir dönem açar (`starts_on` = sayım ayının ertesi ayının 1'i).
 * Daha eski ay seçilemez; açık dönem varken açılmaz; başlangıç geri alınamaz (yeniden başlatma yalnız daha yeni bir tam
 * sayımla); şubenin satışları o günden itibaren AsilPOS'tan gün gün gelmiyorsa reddedilir. Açılış katmanları burada
 * yazılmaz: sayım kesinleşene dek her okunuşta sayımdan hesaplanır (§6.3, ST1-6 kesinleştirir).
 */
export async function startStockLedger(input: { branchId: string; month: string }) {
  return attempt(async () => {
    const me = await requireAdmin();
    const branchId = zBranch.parse(input.branchId);
    const month = zMonth.parse(input.month);
    const view = await loadLedgerView(branchId, new Date(), { moves: false });
    const issue = startIssue({ ...view.start.check, month });
    if (issue) throw new UserError(issue);
    const startsOn = startsOnFor(month);
    const db = getDb();
    const row = await db.transaction(async (tx) => {
      await tx.execute(branchLock(branchId));
      // Kilidin içinde yeniden: arada başka bir başlatma açık dönem açtıysa ya da daha yeni bir başlangıç yazdıysa
      const rows = await tx
        .select({ status: s.stockLedgerPeriods.status, month: s.stockLedgerPeriods.openingCountMonth })
        .from(s.stockLedgerPeriods)
        .where(eq(s.stockLedgerPeriods.branchId, branchId))
        .orderBy(desc(s.stockLedgerPeriods.openingCountMonth));
      const again = startIssue({ ...view.start.check, open: rows.some((r) => r.status === "acik"), lastOpening: rows[0]?.month ?? null, month });
      if (again) throw new UserError(again);
      const [created] = await tx
        .insert(s.stockLedgerPeriods)
        .values({ branchId, openingCountMonth: month, startsOn, status: "acik", createdBy: me.name })
        .returning({ id: s.stockLedgerPeriods.id, startsOn: s.stockLedgerPeriods.startsOn });
      return created;
    });
    const name = view.branch?.name ?? branchId;
    await logActivity(me, "Sürekli stok başlatıldı", `${name} · ${monthLabel(month)} sayımından, ${dayAblativeTR(startsOn)} itibaren`, { branchId });
    refresh();
    return row;
  });
}

/**
 * Sürekli stoğu durdur (§17): şubenin açık dönemini kapatır (`durduruldu`); dönem ve açılışı okunur kalır. Yeniden
 * başlatma yalnız daha yeni bir tam sayımla. Hiçbir kayıt silinmez.
 */
export async function stopStockLedger(input: { branchId: string }) {
  return attempt(async () => {
    const me = await requireAdmin();
    const branchId = zBranch.parse(input.branchId);
    const db = getDb();
    const stopped = await db.transaction(async (tx) => {
      await tx.execute(branchLock(branchId));
      return tx
        .update(s.stockLedgerPeriods)
        .set({ status: "durduruldu", stoppedAt: new Date(), stoppedBy: me.name })
        .where(and(eq(s.stockLedgerPeriods.branchId, branchId), eq(s.stockLedgerPeriods.status, "acik")))
        .returning({ id: s.stockLedgerPeriods.id, month: s.stockLedgerPeriods.openingCountMonth });
    });
    if (!stopped.length) throw new UserError("Bu şubede açık sürekli stok yok.");
    const [branch] = await db.select({ name: s.branches.name }).from(s.branches).where(eq(s.branches.id, branchId));
    await logActivity(me, "Sürekli stok durduruldu", `${branch?.name ?? branchId} · ${monthLabel(stopped[0].month)} sayımından açılan dönem`, { branchId });
    refresh();
    return { id: stopped[0].id };
  });
}
