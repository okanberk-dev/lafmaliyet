import type { PosCompanyCardExpense } from "./day";

/**
 * AsilPOS'ta şirket kartıyla girilen harcamalar → Aylık harcamalar (AsilPOS 0.35.0, 6 Aralık 2026; sahibin isteği
 * "harcamaya kredi kartı da ekle, kasadaki şirket kartı yaz"). Saf kısım: gövdenin `companyCardExpenses`'ıyla şubenin
 * kayıtlarının planı. Yazımı src/server/asilpos/card-expenses.ts yapar; testleri tests/asilpos-sirket-karti.test.ts.
 *
 * - Kart harcaması kasadan çıkmaz: Kasadan çıkanlar'a (cash_outs) hiç girmez, kasa raporunun nakdine, "Gün içinde
 *   çıkan"a ve fişsiz çıkışa dokunmaz. Gider olarak Aylık harcamalar'a "Kart" ödemesiyle yazılır
 *   (`expense_entries.asilpos_id` = hareketin kimliği, benzersiz).
 * - Aynı gün yeniden gönderilince aynı kimlikli kayıt güncellenir (yalnız tutar ve gün kasanındır; kategori, açıklama,
 *   ödeme şekli ve not panelde düzeltilir, ezilmez).
 * - Listeyi taşıyan gövdede olmayan, o günün AsilPOS kart kaydı kaldırılır. Alan gelmezse (kart harcaması yok ya da eski
 *   AsilPOS) kayıtlara dokunulmaz.
 */

/** Notu: ödeme yolu ve kaynağı listede görünsün ("Şirket kartı · AsilPOS · 7 Aralık Pazartesi") */
export const ASILPOS_CARD_NOTE = "Şirket kartı · AsilPOS";

/** Kaydın ödeme şekli (Aylık harcamalar'da "Kart") */
export const ASILPOS_CARD_PAYMENT = "kart" as const;

/** Panelde AsilPOS kart kaydının kilitli alanlarının iletisi */
export const ASILPOS_CARD_TEXT = {
  edit: "Bu harcama AsilPOS'ta şirket kartıyla girildi; tutarı, günü ve şubesi kasadan gelir (kategori, açıklama ve not düzeltilebilir)",
  delete: "Bu harcama AsilPOS'ta şirket kartıyla girildi; silinemez (gün yeniden gönderilince geri gelirdi)",
} as const;

/** Şubenin, planın gördüğü kaydı */
export interface AsilposCardRow {
  id: number;
  asilposId: string;
  date: string;
  amount: number;
}

export interface AsilposCardPlan {
  /** Yeni kayıt olacak harcamalar (gövdedeki sırayla) */
  insert: PosCompanyCardExpense[];
  /** Kimliği bilinen kaydın tutarı ya da günü değişti */
  update: { rowId: number; move: PosCompanyCardExpense }[];
  /** Günün, gövdede olmayan AsilPOS kart kayıtları */
  remove: number[];
}

const sameAmount = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100);

/**
 * `rows`: şubenin o günkü AsilPOS kart kayıtları ve (olmaması gereken) başka güne düşmüş aynı kimlikli kayıtları. Başka
 * güne düşmüş kayıt bu güne döner (güncellenir), silinmez
 */
export function planAsilposCardExpenses(date: string, moves: readonly PosCompanyCardExpense[], rows: readonly AsilposCardRow[]): AsilposCardPlan {
  const byId = new Map(rows.map((r) => [r.asilposId, r]));
  const ids = new Set(moves.map((m) => m.id));
  const plan: AsilposCardPlan = { insert: [], update: [], remove: [] };
  for (const m of moves) {
    const row = byId.get(m.id);
    if (!row) plan.insert.push(m);
    else if (!sameAmount(row.amount, m.amount) || row.date !== date) plan.update.push({ rowId: row.id, move: m });
  }
  for (const r of rows) if (r.date === date && !ids.has(r.asilposId)) plan.remove.push(r.id);
  return plan;
}
