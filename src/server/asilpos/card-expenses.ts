import "server-only";

import { and, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";

import { ASILPOS_CASH_OUT_BY } from "@/lib/asilpos/cash-moves";
import { ASILPOS_CARD_NOTE, ASILPOS_CARD_PAYMENT, planAsilposCardExpenses } from "@/lib/asilpos/card-expenses";
import type { PosCompanyCardExpense } from "@/lib/asilpos/day";
import { longDateTR } from "@/lib/reminders";
import type { CashOutTx } from "@/server/cash-outs/write";
import { schema as s } from "@/server/db";

/**
 * AsilPOS'ta şirket kartıyla girilen harcamalar → Aylık harcamalar (AsilPOS 0.35.0, 6 Aralık 2026). Plan saf:
 * src/lib/asilpos/card-expenses.ts. Gün sonunun işleminde, (şube, gün) danışma kilidinin altında çağrılır (ingest.ts
 * storePosDay): yalnız kasanın şubesinin sayılan gününde ve gövde `companyCardExpenses` taşıyorsa.
 *
 * - Kasadan çıkanlar'a (cash_outs) yazılmaz: kart harcaması kasanın nakdinden düşmez, kasa raporu ve fişsiz çıkış onu
 *   görmez.
 * - Yeni harcama Aylık harcamalar'a yazılır: şube kasanınki, gün kasanın günü, kategori AsilPOS'ta seçilen (panelde var
 *   olmalı), ödeme "Kart", not "Şirket kartı · AsilPOS · <gün>", yazan "AsilPOS". Kategorisi olmayan ya da panelde
 *   bulunmayan harcama yazılamaz (kategori zorunlu sütun): işlem geçmişine ve günlüğe yazılır.
 * - Bilinen kayıtta yalnız tutar ve gün yeniden yazılır; kategori, açıklama, ödeme şekli ve not panelindir.
 * - Gövdede olmayan, o günün AsilPOS kart kaydı silinir.
 * - Kimliği başka şubenin kaydında olan harcamaya dokunulmaz (cash-moves.ts gibi; benzersiz kimlik gönderimi kalıcı 500'e
 *   düşürürdü).
 */
export interface AsilposCardSync {
  inserted: number;
  updated: number;
  removed: number;
  /** Kategorisi olmadığı ya da panelde bulunmadığı için yazılamayanlar */
  skipped: number;
  /** Kimliği başka şubenin kaydında olduğu için yazılmayanlar */
  foreign: number;
}

export async function syncAsilposCardExpenses(tx: CashOutTx, date: string, allMoves: readonly PosCompanyCardExpense[], branchId: string): Promise<AsilposCardSync> {
  const allIds = allMoves.map((m) => m.id);
  const foreign = new Set(
    allIds.length
      ? (
          await tx
            .select({ asilposId: s.expenseEntries.asilposId })
            .from(s.expenseEntries)
            .where(and(inArray(s.expenseEntries.asilposId, allIds), or(ne(s.expenseEntries.branchId, branchId), isNull(s.expenseEntries.branchId))))
        ).map((r) => r.asilposId)
      : [],
  );
  const moves = allMoves.filter((m) => !foreign.has(m.id));
  const ids = moves.map((m) => m.id);
  const rows = await tx
    .select({ id: s.expenseEntries.id, asilposId: s.expenseEntries.asilposId, date: s.expenseEntries.date, amount: s.expenseEntries.amount })
    .from(s.expenseEntries)
    .where(
      and(
        eq(s.expenseEntries.branchId, branchId),
        isNotNull(s.expenseEntries.asilposId),
        or(eq(s.expenseEntries.date, date), ids.length ? inArray(s.expenseEntries.asilposId, ids) : undefined),
      ),
    )
    .for("update");
  const plan = planAsilposCardExpenses(
    date,
    moves,
    rows.map((r) => ({ id: r.id, asilposId: r.asilposId!, date: r.date, amount: r.amount })),
  );

  const wanted = [...new Set(plan.insert.flatMap((m) => (m.categoryId !== null ? [m.categoryId] : [])))];
  const known = new Set(
    wanted.length ? (await tx.select({ id: s.expenseCategories.id }).from(s.expenseCategories).where(inArray(s.expenseCategories.id, wanted))).map((c) => c.id) : [],
  );
  const out: AsilposCardSync = { inserted: 0, updated: 0, removed: 0, skipped: 0, foreign: foreign.size };

  for (const m of plan.insert) {
    if (m.categoryId === null || !known.has(m.categoryId)) {
      out.skipped += 1;
      continue;
    }
    await tx.insert(s.expenseEntries).values({
      branchId,
      date,
      categoryId: m.categoryId,
      description: m.description || null,
      amount: m.amount,
      paymentMethod: ASILPOS_CARD_PAYMENT,
      note: `${ASILPOS_CARD_NOTE} · ${longDateTR(date)}`,
      createdBy: ASILPOS_CASH_OUT_BY,
      asilposId: m.id,
    });
    out.inserted += 1;
  }
  for (const u of plan.update) {
    await tx.update(s.expenseEntries).set({ amount: u.move.amount, date, updatedAt: new Date() }).where(eq(s.expenseEntries.id, u.rowId));
    out.updated += 1;
  }
  if (plan.remove.length) {
    await tx.delete(s.expenseEntries).where(inArray(s.expenseEntries.id, plan.remove));
    out.removed = plan.remove.length;
  }

  await logCard(tx, date, branchId, [
    out.inserted && `${out.inserted} yeni`,
    out.updated && `${out.updated} güncellendi`,
    out.removed && `${out.removed} kaldırıldı`,
    out.skipped && `${out.skipped} kategorisiz ya da kategorisi panelde yok, yazılmadı`,
    out.foreign && `${out.foreign} harcama başka şubenin kaydı olduğu için yazılmadı`,
  ]);
  if (out.skipped) console.error(`[asilpos] ${branchId} ${date}: ${out.skipped} şirket kartı harcaması kategorisiz ya da kategorisi panelde yok; Aylık harcamalar'a yazılmadı`);
  if (out.foreign) console.error(`[asilpos] ${branchId} ${date}: ${out.foreign} şirket kartı harcamasının kimliği başka şubenin kaydında; yazılmadı`);
  return out;
}

/**
 * Gün sayılmaz olunca (geçiş günü sonraya alındı, deneme günü) günün AsilPOS kart kayıtları kalkar (cash-moves.ts
 * detachAsilposCashOuts "drop" gibi): sayılmayan gün Aylık harcamalar'ı beslemesin. Günün AsilPOS kaydı silinince
 * ("release") kayıtlar bağlarıyla kalır: aynı kasa günü yeniden gönderince aynı kimlikle güncellenir, çift yazılmaz
 */
export async function dropAsilposCardExpenses(tx: CashOutTx, date: string, opts: { by?: { id: number | null; name: string }; branchId: string }): Promise<number> {
  const removed = await tx
    .delete(s.expenseEntries)
    .where(and(eq(s.expenseEntries.date, date), eq(s.expenseEntries.branchId, opts.branchId), isNotNull(s.expenseEntries.asilposId)))
    .returning({ id: s.expenseEntries.id });
  await logCard(tx, date, opts.branchId, [removed.length && `${removed.length} AsilPOS kaydı kaldırıldı`], opts.by, "gün sayılmıyor (geçiş gününden önce)");
  return removed.length;
}

async function logCard(
  tx: CashOutTx,
  date: string,
  branchId: string,
  parts: (string | false | 0)[],
  by: { id: number | null; name: string } = { id: null, name: ASILPOS_CASH_OUT_BY },
  why?: string,
) {
  const text = parts.filter(Boolean);
  if (!text.length) return;
  await tx.insert(s.activityLog).values({ userName: by.name, userId: by.id, action: "Şirket kartı harcamaları (AsilPOS)", detail: `${longDateTR(date)}: ${why ? `${why}; ` : ""}${text.join(", ")}`, branchId });
}
