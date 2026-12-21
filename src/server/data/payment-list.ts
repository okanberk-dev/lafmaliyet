import "server-only";

import { inArray } from "drizzle-orm";

import type { PayLineRef, PaymentListData } from "@/lib/payment-list";
import type { UpcomingItem } from "@/lib/reminders";
import { unreachable } from "@/lib/unreachable";
import { getDb, schema as s } from "@/server/db";

import { loadPayees } from "./suppliers";

/**
 * Ödemeler'in ödeme listesinin verisi (yalnız yöneticinin Ödemeler sayfası, src/app/panel/hatirlaticilar/page.tsx;
 * metin src/lib/payment-list.ts): listedeki kalemlerin tedarikçi kartlarının IBAN ve banka alanları, kartsız tedarikçinin
 * sayfası ve satır alanları (faturanın günü ve numarası, faturasız borcun alım günü ve açıklaması). Kalemler loadUpcoming'in
 * şube kapsamıyla zaten süzülmüştür. Faturaların günü ve numarası sayfanın kapsamla okuduğu ödenmemiş faturalardan gelir
 * (`invoices`; fatura burada yeniden okunmaz), faturasız borçlarınki kimlikleriyle okunur; tutar okunmaz (tutar kalemin
 * `amount`'u).
 */
export async function loadPaymentListData(
  items: readonly UpcomingItem[],
  invoices: readonly { id: number; date: string; invoiceNo: string | null }[],
): Promise<PaymentListData> {
  const invoiceIds: number[] = [];
  const debtIds: number[] = [];
  const cardIds = new Set<number>();
  const names = new Set<string>();
  for (const i of items) {
    switch (i.source) {
      case "reminder":
        break;
      case "invoice":
        invoiceIds.push(i.sourceId);
        if (i.supplierId !== undefined) cardIds.add(i.supplierId);
        else names.add(i.title);
        break;
      case "cari":
        debtIds.push(i.sourceId);
        if (i.supplierId !== undefined) cardIds.add(i.supplierId);
        break;
      default:
        unreachable(i.source);
    }
  }
  const db = getDb();
  const [payees, debts] = await Promise.all([
    loadPayees([...cardIds], [...names]),
    debtIds.length
      ? db
          .select({ id: s.supplierEntries.id, date: s.supplierEntries.date, description: s.supplierEntries.description })
          .from(s.supplierEntries)
          .where(inArray(s.supplierEntries.id, debtIds))
      : Promise.resolve([]),
  ]);
  const refs: Record<string, PayLineRef> = {};
  const listed = new Set(invoiceIds);
  for (const r of invoices) if (listed.has(r.id)) refs[`invoice:${r.id}`] = { date: r.date, invoiceNo: r.invoiceNo };
  for (const r of debts) refs[`cari:${r.id}`] = { date: r.date, description: r.description };
  return { cards: payees.cards, nameHrefs: payees.nameHrefs, refs };
}
