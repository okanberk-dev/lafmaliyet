import "server-only";

import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";

import { ASILPOS_CASH_OUT_BY } from "@/lib/asilpos/cash-moves";
import {
  ASILPOS_CARD_NOTE,
  ASILPOS_CARD_PAYMENT,
  cardCategoryDecision,
  cardExpenseLines,
  cardTwinIds,
  planAsilposCardExpenses,
  unwrittenCardExpenses,
  type CardExpenseLine,
  type UnwrittenCardExpense,
} from "@/lib/asilpos/card-expenses";
import { posDaySchema, type PosCompanyCardExpense } from "@/lib/asilpos/day";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { switchDayFor } from "@/lib/pos/tills";
import { longDateTR } from "@/lib/reminders";
import { ANA_PARA_BIRIMI } from "@/lib/sube-tipi";
import type { CashOutTx } from "@/server/cash-outs/write";
import { schema as s, type DB } from "@/server/db";
import { loadSwitchDays } from "@/server/pos/tills";

/**
 * AsilPOS'ta şirket kartıyla girilen harcamalar → Aylık harcamalar (AsilPOS 0.35.0, 6 Aralık 2026). Plan saf:
 * src/lib/asilpos/card-expenses.ts. Gün sonunun işleminde, (şube, gün) danışma kilidinin altında çağrılır (ingest.ts
 * storePosDay): yalnız kasanın şubesinin sayılan gününde ve gövde `companyCardExpenses` taşıyorsa.
 *
 * - Kasadan çıkanlar'a (cash_outs) yazılmaz: kart harcaması kasanın nakdinden düşmez, kasa raporu ve fişsiz çıkış onu
 *   görmez.
 * - Yeni harcama Aylık harcamalar'a yazılır: şube kasanınki, gün kasanın günü, kategori AsilPOS'ta seçilen (panelde var
 *   olmalı), ödeme "Kart", not "Şirket kartı · AsilPOS · <gün>", yazan "AsilPOS". Kategorisi olmayan ya da panelde
 *   bulunmayan harcama yazılamaz (kategori zorunlu sütun): işlem geçmişine ve günlüğe yazılır, gün görünümünde ve gün
 *   sonu e-postasında "yazılamadı" diye görünür. Pasif kategorideki harcama yazılır ve işaretlenir (kararın gerekçesi:
 *   src/lib/asilpos/card-expenses.ts cardCategoryDecision).
 * - Aynı gün, aynı tutar ve kategoride elle girilmiş kayıt varsa (cardTwinIds) işlem geçmişine "iki kez sayılmış
 *   olabilir" yazılır; kayıtlar silinmez, birleştirilmez (Aylık harcamalar'da ikisi de "Çift olabilir" rozetiyle).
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
  /** Pasif kategoriye yazılan yeni kayıtlar (işaretli) */
  passive: number;
  /** Bu gönderimde yazılan ya da güncellenen, elle girilmiş eşi olan kayıtlar (olası çift kayıt) */
  twins: number;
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
  const known = new Map(
    wanted.length
      ? (await tx.select({ id: s.expenseCategories.id, active: s.expenseCategories.active }).from(s.expenseCategories).where(inArray(s.expenseCategories.id, wanted))).map(
          (c) => [c.id, c] as const,
        )
      : [],
  );
  const out: AsilposCardSync = { inserted: 0, updated: 0, removed: 0, skipped: 0, foreign: foreign.size, passive: 0, twins: 0 };
  /** Bu gönderimde yazılan ya da güncellenen kayıtlar (olası çift kayıt yalnız bunlar için yazılır: her gönderimde yinelenmez) */
  const touched = new Set<number>();

  for (const m of plan.insert) {
    const decision = cardCategoryDecision(m.categoryId, known);
    if (m.categoryId === null || decision === "kategorisiz" || decision === "kategori-yok") {
      out.skipped += 1;
      continue;
    }
    if (decision === "pasif") out.passive += 1;
    const [row] = await tx.insert(s.expenseEntries).values({
      branchId,
      date,
      categoryId: m.categoryId,
      description: m.description || null,
      amount: m.amount,
      paymentMethod: ASILPOS_CARD_PAYMENT,
      note: `${ASILPOS_CARD_NOTE} · ${longDateTR(date)}`,
      createdBy: ASILPOS_CASH_OUT_BY,
      asilposId: m.id,
    }).returning({ id: s.expenseEntries.id });
    touched.add(row.id);
    out.inserted += 1;
  }
  for (const u of plan.update) {
    await tx.update(s.expenseEntries).set({ amount: u.move.amount, date, updatedAt: new Date() }).where(eq(s.expenseEntries.id, u.rowId));
    touched.add(u.rowId);
    out.updated += 1;
  }
  if (plan.remove.length) {
    await tx.delete(s.expenseEntries).where(inArray(s.expenseEntries.id, plan.remove));
    out.removed = plan.remove.length;
  }
  if (touched.size) {
    const twins = cardTwinIds(await twinCandidates(tx, date, branchId));
    out.twins = [...touched].filter((id) => twins.has(id)).length;
  }

  await logCard(tx, date, branchId, [
    out.inserted && `${out.inserted} yeni`,
    out.updated && `${out.updated} güncellendi`,
    out.removed && `${out.removed} kaldırıldı`,
    out.skipped && `${out.skipped} kategorisiz ya da kategorisi panelde yok, yazılmadı`,
    out.foreign && `${out.foreign} harcama başka şubenin kaydı olduğu için yazılmadı`,
    out.passive && `${out.passive} pasif kategoriye yazıldı (Aylık harcamalar'da kategoriyi düzeltin)`,
    out.twins && `${out.twins} harcamanın aynı gün, aynı tutar ve kategoride elle girilmiş eşi var; iki kez sayılmış olabilir (kayıtlar silinmedi)`,
  ]);
  if (out.skipped) console.error(`[asilpos] ${branchId} ${date}: ${out.skipped} şirket kartı harcaması kategorisiz ya da kategorisi panelde yok; Aylık harcamalar'a yazılmadı`);
  if (out.twins) console.warn(`[asilpos] ${branchId} ${date}: ${out.twins} şirket kartı harcamasının elle girilmiş eşi var (olası çift kayıt)`);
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

type Reader = Pick<DB, "select">;

/**
 * Günün olası çift kayıt adayları: şubenin o günkü kayıtları ve işletme geneli (şubesiz) kayıtlar (cardTwinIds bunlardan
 * eşleri bulur). İşletme geneli kayıt ana para birimindedir (Türk lirası): para birimi başka olan şubede (P12; ör. Kenya)
 * aday değildir, 1.500 KES'lik kart harcaması 1.500 ₺'lik işletme geneli giderin eşi sayılmaz
 */
async function twinCandidates(db: Reader, date: string, branchId: string) {
  const [sube] = await db.select({ currency: s.branches.currency }).from(s.branches).where(eq(s.branches.id, branchId)).limit(1);
  const ortak = !sube || sube.currency === ANA_PARA_BIRIMI;
  return db
    .select({
      id: s.expenseEntries.id,
      date: s.expenseEntries.date,
      branchId: s.expenseEntries.branchId,
      amount: s.expenseEntries.amount,
      description: s.expenseEntries.description,
      categoryId: s.expenseEntries.categoryId,
      asilposId: s.expenseEntries.asilposId,
      cashOutId: s.expenseEntries.cashOutId,
    })
    .from(s.expenseEntries)
    .where(and(eq(s.expenseEntries.date, date), ortak ? or(eq(s.expenseEntries.branchId, branchId), isNull(s.expenseEntries.branchId)) : eq(s.expenseEntries.branchId, branchId)));
}

/**
 * Günün şirket kartı satırları (gün görünümü ve gün sonu e-postası; src/lib/asilpos/gun-ayrinti.ts companyCardSection):
 * saklı liste (`pos_day_reports.company_card_expenses`) ile şubenin Aylık harcamalar'daki AsilPOS kart kayıtları
 * birlikte. Yazılamayan (kategorisiz), pasif kategorideki ve elle girilmiş eşi olan harcama işaretlenir
 */
export async function loadCardExpenseLines(db: Reader, date: string, branchId: string, moves: readonly PosCompanyCardExpense[] | undefined): Promise<CardExpenseLine[]> {
  const ids = (moves ?? []).map((m) => m.id);
  const [candidates, others, categories] = await Promise.all([
    twinCandidates(db, date, branchId),
    // Listedeki kimliklerin başka gündeki ya da başka şubedeki kayıtları
    ids.length
      ? db
          .select({ id: s.expenseEntries.id, asilposId: s.expenseEntries.asilposId, branchId: s.expenseEntries.branchId, amount: s.expenseEntries.amount, description: s.expenseEntries.description, categoryId: s.expenseEntries.categoryId })
          .from(s.expenseEntries)
          .where(inArray(s.expenseEntries.asilposId, ids))
      : Promise.resolve([]),
    db.select({ id: s.expenseCategories.id, name: s.expenseCategories.name, active: s.expenseCategories.active }).from(s.expenseCategories),
  ]);
  if (!ids.length && !candidates.some((e) => e.asilposId !== null && e.branchId === branchId)) return [];
  const own = new Map<number, { id: number; asilposId: string; amount: number; description: string | null; categoryId: number }>();
  for (const e of candidates) {
    if (e.asilposId !== null && e.branchId === branchId) own.set(e.id, { id: e.id, asilposId: e.asilposId, amount: e.amount, description: e.description, categoryId: e.categoryId });
  }
  const foreign = new Set<string>();
  for (const e of others) {
    if (e.branchId !== branchId) foreign.add(e.asilposId!);
    else if (!own.has(e.id)) own.set(e.id, { id: e.id, asilposId: e.asilposId!, amount: e.amount, description: e.description, categoryId: e.categoryId });
  }
  return cardExpenseLines(
    moves,
    [...own.values()],
    new Map(categories.map((c) => [c.id, c])),
    cardTwinIds(candidates),
    foreign,
  );
}

/**
 * Ayın Aylık harcamalar'a yazılmamış şirket kartı harcamaları (Aylık harcamalar'ın uyarısı; saf kısım
 * unwrittenCardExpenses). Saklı listeler (`pos_day_reports.company_card_expenses`) yalnız sayılan AsilPOS gününden okunur
 * (gün sonunun yazımıyla aynı koşul: isAsilposDay, şubenin kendi geçiş günü); deneme günü sayılmaz. `branchIds`: şube
 * seçiliyken yalnız o şube(ler); null "Tümü". Yalnız okur, hiçbir toplamı değiştirmez
 */
export async function loadUnwrittenCardExpenses(db: Reader, month: string, branchIds: readonly string[] | null): Promise<UnwrittenCardExpense[]> {
  if (branchIds && !branchIds.length) return [];
  const rows = await db
    .select({ date: s.posDayReports.date, branchId: s.posDayReports.branchId, moves: s.posDayReports.companyCardExpenses })
    .from(s.posDayReports)
    .where(
      and(
        gte(s.posDayReports.date, `${month}-01`),
        lte(s.posDayReports.date, `${month}-31`),
        isNotNull(s.posDayReports.companyCardExpenses),
        branchIds ? inArray(s.posDayReports.branchId, [...branchIds]) : undefined,
      ),
    );
  if (!rows.length) return [];
  const switchDays = await loadSwitchDays(db);
  const days: { date: string; branchId: string; moves: PosCompanyCardExpense[] }[] = [];
  for (const r of rows) {
    if (!isAsilposDay(r.date, switchDayFor(switchDays, r.branchId))) continue;
    // Saklanırken okunmuş liste; yine de bozuksa (elle değişmiş satır) o gün atlanır, sayfa düşmez
    const parsed = posDaySchema.shape.companyCardExpenses.safeParse(r.moves);
    if (parsed.success && parsed.data?.length) days.push({ date: r.date, branchId: r.branchId, moves: parsed.data });
  }
  const ids = days.flatMap((d) => d.moves.map((m) => m.id));
  if (!ids.length) return [];
  const [written, categories] = await Promise.all([
    db.select({ asilposId: s.expenseEntries.asilposId }).from(s.expenseEntries).where(inArray(s.expenseEntries.asilposId, ids)),
    db.select({ id: s.expenseCategories.id, active: s.expenseCategories.active }).from(s.expenseCategories),
  ]);
  return unwrittenCardExpenses(days, new Set(written.map((w) => w.asilposId!)), new Map(categories.map((c) => [c.id, c])));
}
