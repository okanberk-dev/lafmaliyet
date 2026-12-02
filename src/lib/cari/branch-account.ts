/**
 * Tedarikçi bakiyelerinin şube kipi (şube ayrımı D parça 4, 27 Kasım 2026; docs/SUBE.md › Şube ayrımı, docs/TEDARIKCILER.md).
 * Saf: tedarikçinin carisi firmanındır (borç, ödeme ve mahsup tek hesapta); şube kipinde ekran onu ikiye ayırır:
 *
 * - **şubenin bakiyesi**: şubenin faturaları; işletme geneli faturalar yalnız İşletme geneli kayıtlar alanı "Tutarla göster"
 *   kipindeyse (`invoiceInScope`; Faturalar'ın ve Ödemeler'in kuralı; şube ayrımı 2). "Yalnız not" kipinde (varsayılan) işletme
 *   geneli fatura bakiyede, vadede ve "Bu ay ödenen"de yok, yalnız sayıda (`hidden`).
 *   Faturanın kalanı dağıtımlardan sonradır (fatura kendi kalanını taşır), yani onlara yapılan ödemeler düşülmüş gelir.
 *   Ödemeler: şubenin kasasından yapılanların tamamı, öbür ödemelerin şubenin faturalarına sayılan kısmı;
 * - **İşletme geneli**: faturasız borç (elle girilen alım, eski borç) ve hesaptaki (hiçbir kaleme sayılmamış) para.
 *
 * Şubesi seçilmemiş fatura hiçbir şubenin bakiyesinde yok ("Tümü"de var); öbür şubenin faturası da. Bu yüzden
 * "Tümü"deki cari = şubelerin bakiyeleri + İşletme geneli + şubesi seçilmemiş faturalar (işletme geneli fatura her şubenin
 * bakiyesinde görünür, toplamda bir kez sayılır).
 */

import { invoiceInScope } from "../invoice-branch";

import { accountOf, lastPaymentOf, paymentEvents, type AccountInvoice, type CariAccount, type CariAllocation, type CariPayment } from "./account";

const r2 = (v: number) => Math.round(v * 100) / 100;

/** İşletme geneli satırı: firmanın faturasız borcu ve hesaptaki parası (şubenin bakiyesine girmez) */
export interface SharedCari {
  /** Açık faturasız borçların kalanı ve sayısı */
  debtOpen: number;
  debtOpenCount: number;
  /** Hesapta duran, hiçbir kaleme sayılmamış ödeme */
  credit: number;
  /** Faturasız borç − hesaptaki para (eksiyse alacak) */
  balance: number;
  /**
   * "Yalnız not" kipinde (şube ayrımı 2): işletme geneli kayıtların (açık işletme geneli fatura ve faturasız borç) SAYISI;
   * tutarlar sıfırlanır, ad ve tutar yazılmaz. Kip "Tutarla göster" ya da alan yoksa tanımsız
   */
  hidden?: number;
}

/** Firmanın hesabından İşletme geneli satırı */
export function sharedCariOf(full: Pick<CariAccount, "debtOpen" | "debtOpenCount" | "credit">): SharedCari {
  return { debtOpen: full.debtOpen, debtOpenCount: full.debtOpenCount, credit: full.credit, balance: r2(full.debtOpen - full.credit) };
}

/**
 * "Yalnız not" kipinin İşletme geneli satırı (şube ayrımı 2): tutarlar yok, yalnız işletme geneli kayıtların sayısı: açık
 * faturasız borçlar (`debtOpenCount`), hesapta para varsa o (bir kayıt) ve tedarikçinin açık işletme geneli faturaları
 */
export function sharedCariHidden(full: Pick<CariAccount, "debtOpenCount" | "credit">, sharedInvoices: number): SharedCari {
  return { debtOpen: 0, debtOpenCount: 0, credit: 0, balance: 0, hidden: full.debtOpenCount + (full.credit > 0.005 ? 1 : 0) + sharedInvoices };
}

/** Kasadan ödemenin kasası (Kasa satırının şubesi) */
export type BranchPayment = Pick<CariPayment, "id" | "date" | "amount" | "method"> & { cashOutBranchId?: string | null };

/**
 * Şubenin ödemeleri (Bu ay ödenen, Son ödeme): şubenin kasasından yapılan ödemenin tamamı; öbür ödemenin yalnız şubenin
 * faturalarına sayılan kısmı (hesapta duran ve öbür şubenin faturasına sayılan kısım şubenin değil). Tutarı sıfır
 * kalan ödeme düşer
 */
export function branchPayments(payments: readonly BranchPayment[], allocations: readonly Pick<CariAllocation, "paymentId" | "invoiceId" | "amount">[], invoiceIds: ReadonlySet<number>, branch: string): BranchPayment[] {
  return payments.flatMap((p) => {
    if (p.cashOutBranchId === branch) return [p];
    const counted = r2(allocations.filter((a) => a.paymentId === p.id && a.invoiceId !== null && invoiceIds.has(a.invoiceId)).reduce((x, a) => x + a.amount, 0));
    return counted > 0.005 ? [{ ...p, amount: counted }] : [];
  });
}

/**
 * "Yalnız not" kipinde (şube ayrımı 2) tedarikçinin sayfasına giden cari kayıtlar (`loadSupplierCari`'nin çıktısı): yalnız
 * şubenin görünen faturalarına bağlı olanlar kalır. Faturasız borç, hesaptaki para, fatura adayı ("faturası geldi mi"),
 * faturası gelmeyen alım uyarısı, başka gruptaki faturaya sayılan ödeme ve işletme geneli faturaya sayılan dağıtımlar
 * çıkar; ödemeler `branchPayments`'in kuralıyla (şubenin kasasından yapılan tamam, öbürü yalnız şubenin faturalarına
 * sayılan kısım). Tutar ve ad istemciye hiç gitmez (yalnız sayı yazılır; `SharedCari.hidden`)
 */
export function hideSharedCariRecords<
  P extends BranchPayment,
  C extends {
    debts: { id: number; invoiceId: number | null }[];
    payments: P[];
    allocations: Pick<CariAllocation, "paymentId" | "invoiceId" | "amount">[];
    foreignIn: { invoiceId: number }[];
    strong: unknown[];
    weak: unknown[];
    late: number[];
    foreign: unknown[];
    drift: number[];
    expenses: Record<number, unknown>;
  },
>(cari: C, visible: ReadonlySet<number>, branch: string): C {
  const debts = cari.debts.filter((d) => d.invoiceId !== null && visible.has(d.invoiceId));
  const keptDebt = new Set(debts.map((d) => d.id));
  const allocations = cari.allocations.filter((a) => a.invoiceId !== null && visible.has(a.invoiceId));
  const payments = cari.payments.flatMap((p): P[] => {
    if (p.cashOutBranchId === branch) return [p];
    const counted = r2(allocations.filter((a) => a.paymentId === p.id).reduce((x, a) => x + a.amount, 0));
    return counted > 0.005 ? [{ ...p, amount: counted }] : [];
  });
  return {
    ...cari,
    debts,
    payments,
    allocations,
    foreignIn: cari.foreignIn.filter((f) => visible.has(f.invoiceId)),
    strong: [],
    weak: [],
    late: [],
    foreign: [],
    drift: cari.drift.filter((id) => visible.has(id)),
    expenses: Object.fromEntries(Object.entries(cari.expenses).filter(([id]) => keptDebt.has(Number(id)))),
  };
}

/**
 * Tedarikçinin şube kipindeki hesabı: kapsamdaki faturalarla kurulan özet (faturasız borç ve hesaptaki para yok:
 * İşletme geneli satırında), ödeme olayları şubenin ödemeleriyle. `scope` "Tümü"yse çağrılmaz
 */
export function branchAccountOf<I extends AccountInvoice & { branchId?: string | null; companyWide?: boolean | null }>(
  input: { invoices: readonly I[]; payments?: readonly BranchPayment[]; allocations?: readonly Pick<CariAllocation, "paymentId" | "invoiceId" | "amount">[] },
  scope: string,
  opts: { today: string; termDays: number; quietInvoiceIds?: ReadonlySet<number>; sharedInvoices?: boolean },
): { invoices: I[]; account: CariAccount } {
  const invoices = input.invoices.filter((i) => invoiceInScope(i, scope, opts.sharedInvoices ?? true));
  const base = accountOf({ invoices }, opts);
  const pays = branchPayments(input.payments ?? [], input.allocations ?? [], new Set(invoices.map((i) => i.id)), scope);
  const events = paymentEvents(invoices, pays);
  const last = lastPaymentOf(events);
  return { invoices, account: { ...base, events, lastPaid: last?.date ?? null, lastPaidAmount: last?.amount ?? 0 } };
}

/** Şube kipinin ekrandaki notu (Tedarikçiler ve tedarikçinin sayfası) */
export function branchCariNote(name: string, hidden = false): { title: string; text: string } {
  if (hidden) {
    return {
      title: `${name} görünümü: şubenin faturaları`,
      text:
        "Kalan borç, vade ve ödemeler yalnız bu şubeye seçilmiş faturalardan (onlara sayılan ödemeler düşülmüş). İşletme geneli faturalar, faturasız borç ve hesaptaki para bu şubenin bakiyesine girmez: İşletme geneli kayıtlar alanı “Yalnız not” kipinde, yalnız sayısı yazılır (Tümü'de görünür).",
    };
  }
  return {
    title: `${name} görünümü: şubenin ve işletme genelinin faturaları`,
    text:
      "Kalan borç, vade ve ödemeler yalnız bu şubenin ve işletme genelinin faturalarından (onlara sayılan ödemeler düşülmüş). Faturasız borç ve hesaptaki para firmanındır: “İşletme geneli” satırında. " +
      "Şube bakiyeleri + işletme geneli = tedarikçinin carisi (Tümü'de; şubesi seçilmemiş faturalar yalnız orada).",
  };
}

/** "İşletme geneli · faturasız borç 1.200,00 ₺ · hesaptaki para 300,00 ₺" için parçalar; ikisi de yoksa null */
export function sharedCariParts(s: Pick<SharedCari, "debtOpen" | "debtOpenCount" | "credit">): { debt: number; debtCount: number; credit: number } | null {
  if (s.debtOpen <= 0.005 && s.credit <= 0.005) return null;
  return { debt: s.debtOpen, debtCount: s.debtOpenCount, credit: s.credit };
}
