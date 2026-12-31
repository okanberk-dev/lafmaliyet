// Modelin bölümü: faturalar, aylık harcamalar, kapalı günler ve başabaşın sabit gideri.

import { categoryPart, goodsPart } from "../../invoice-split";
import { datasetCategories, isMappableCategory } from "../../invoice-categories";
import type { Dataset, ExpenseCategory } from "../types";
import { currentMonthTR, monthOfDate, shiftMonth, sum } from "./yardimcilar";
import type { MonthlyExpensePlan } from "./model-tanimlari";
import type { TemelBolumu } from "./model-temel";
import type { PersonelSabitBolumu } from "./model-personel-sabit";

export type HarcamalarBolumu = ReturnType<typeof harcamalarBolumu>;

/** Ayın faturaları, mal alışı, harcama kategorilerinin tutarı ve her ay girilen harcamalar. Önbelleği yok */
export function harcamalarBolumu({ ds, currentMonth }: TemelBolumu, { fixedStandardTotalFor }: PersonelSabitBolumu) {
  // --- Faturalar -----------------------------------------------------------------
  const invoiceNet = (i: { amount: number; discount: number }) => i.amount - i.discount;
  /** Fatura kategorileri (adı ve gelir-giderdeki yeri; src/lib/invoice-categories.ts) */
  const invoiceCats = datasetCategories(ds);
  const invoicesByMonth = new Map<string, typeof ds.invoices>();
  for (const inv of ds.invoices) {
    const m = monthOfDate(inv.date);
    const list = invoicesByMonth.get(m) ?? [];
    list.push(inv);
    invoicesByMonth.set(m, list);
  }
  /**
   * Ayın mal alışı (KDV hariç, iskonto düşülmüş): kalem kalem (src/lib/invoice-split.ts): mal kategorisindeki faturanın
   * tamamı, öbür kategorilerde hammaddeye bağlı kalemlerin payı; nedenli "hammadde değil" kalem kendi yerine
   */
  function goodsPurchases(month: string): number {
    return sum((invoicesByMonth.get(month) ?? []).map((i) => goodsPart(invoiceCats, i)));
  }

  // --- Aylık harcamalar (reklam, influencer, fatura dışı) -------------------------
  const expenseCats: ExpenseCategory[] = [...(ds.expenseCategories ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const expenseByMonth = new Map<string, Map<number, number>>();
  // Faz 5: harcamanın şubenin kendi kaydı (şube seçiliyken) ve işletme geneli (şubesi boş) kısmı, ay ve kategori başına
  const expenseOwnByMonth = new Map<string, Map<number, number>>();
  const expenseSharedByMonth = new Map<string, Map<number, number>>();
  const addTo = (map: Map<string, Map<number, number>>, m: string, cat: number, v: number) => {
    const byCat = map.get(m) ?? new Map<number, number>();
    byCat.set(cat, (byCat.get(cat) ?? 0) + v);
    map.set(m, byCat);
  };
  // Şubesi seçilmiş kayıtlar şube başına (ay|kategori → şube → tutar): Tümü'nün şube kırılımı (PnlMonthCalc.byBranch)
  const expenseByBranch = new Map<string, Map<string, number>>();
  for (const e of ds.expenseEntries ?? []) {
    const m = monthOfDate(e.date);
    addTo(expenseByMonth, m, e.categoryId, e.amount);
    addTo((e.branchId ?? null) === null ? expenseSharedByMonth : expenseOwnByMonth, m, e.categoryId, e.amount);
    if (e.branchId) {
      const k = `${m}|${e.categoryId}`;
      const byB = expenseByBranch.get(k) ?? new Map<string, number>();
      byB.set(e.branchId, (byB.get(e.branchId) ?? 0) + e.amount);
      expenseByBranch.set(k, byB);
    }
  }
  /** Ayın harcama kayıtları (aynı gider iki kez: duplicateExpenses) */
  const expenseEntriesByMonth = new Map<string, NonNullable<Dataset["expenseEntries"]>>();
  for (const e of ds.expenseEntries ?? []) {
    const m = monthOfDate(e.date);
    const list = expenseEntriesByMonth.get(m) ?? [];
    list.push(e);
    expenseEntriesByMonth.set(m, list);
  }
  /** Kategorinin ilk kaydının ayı: "her ay girilir" hatırlatması bundan önceki aylar için yapılmaz */
  const expenseFirstMonth = new Map<number, string>();
  for (const e of ds.expenseEntries ?? []) {
    const m = monthOfDate(e.date);
    const cur = expenseFirstMonth.get(e.categoryId);
    if (!cur || m < cur) expenseFirstMonth.set(e.categoryId, m);
  }
  /** Her ay girilecek kategori bu ay için bekleniyor mu: ilk kaydından (kaydı yoksa bu aydan) itibaren */
  const expenseExpected = (cat: ExpenseCategory, month: string) => cat.active && cat.monthly && month >= (expenseFirstMonth.get(cat.id) ?? ds.currentMonth ?? currentMonthTR());
  /** Fatura kategorisi harcamaya bağlanabilir mi: mal, komisyon ve kafe dışı faturalar zaten ayrı sayılır */
  const invoiceCategoryMappable = (c: string | null): c is string => Boolean(c) && isMappableCategory(invoiceCats, c!);
  /**
   * Kategorilerin aydaki tutarı: girilen harcamalar + bağlı fatura kategorisindeki faturalar (KDV hariç, iskonto
   * düşülmüş). `invoicesOwn`: şubesi seçilmiş faturalar (şube seçiliyken o şubenin; docs/SUBE.md › Faturanın şubesi),
   * `invoicesShared`: işletme geneli olanlar; `invoicesByBranch` "Tümü"nün şube kırılımı için
   */
  function expenseAmounts(month: string): {
    cat: ExpenseCategory;
    entries: number;
    invoices: number;
    invoicesOwn: number;
    invoicesShared: number;
    invoicesByBranch: Map<string, number>;
    invoicesPayable: number;
    total: number;
  }[] {
    const invs = invoicesByMonth.get(month) ?? [];
    return expenseCats.map((cat) => {
      const entries = expenseByMonth.get(month)?.get(cat.id) ?? 0;
      // Kalem kalem (src/lib/invoice-split.ts): faturanın bu kategoriye düşen payı (karışık faturanın sarf kalemleri,
      // nedeni seçilmiş "hammadde değil" kalemler); kategorisi bu olan faturanın hammaddeye bağlı kalemi mal alışında
      const mappable = invoiceCategoryMappable(cat.invoiceCategory);
      const linked = mappable ? invs.map((i) => ({ i, part: categoryPart(invoiceCats, i, cat.invoiceCategory!) })).filter((x) => x.part !== 0) : [];
      const invoices = sum(linked.map((x) => x.part));
      const invoicesByBranch = new Map<string, number>();
      let invoicesOwn = 0;
      for (const { i, part } of linked) {
        // yönetici-kapsamı: muaf faturalar veri kümesinde kapsamla okundu
        if (!i.branchId) continue;
        invoicesOwn += part;
        invoicesByBranch.set(i.branchId, (invoicesByBranch.get(i.branchId) ?? 0) + part);
      }
      // Ödenecek tutar (KDV dahil; payı kadar); içe aktarılmış, ödenecek tutarı boş faturada KDV hariç tutar
      const invoicesPayable = sum(linked.map(({ i, part }) => (i.payable > 0 ? (invoiceNet(i) ? (i.payable * part) / invoiceNet(i) : 0) : part)));
      return { cat, entries, invoices, invoicesOwn, invoicesShared: invoices - invoicesOwn, invoicesByBranch, invoicesPayable, total: entries + invoices };
    });
  }

  /**
   * Her ay girilen harcamaların (Aylık harcamalar'da "her ay girilir", mal dışı kategori: reklam, influencer…) bir ayın
   * hesabına giren tutarı (denetim E-13). Sabit gider "aylık girişe çevrilince" başabaştan, ay sonu tahmininden ve
   * nakit planından düşmesin diye bunlar standart aylık sabit gidere (fixedStandardTotalFor) ek olarak sayılır:
   * - biten ay: o ayın girilen tutarı;
   * - süren ve gelecek ay: geçen aydan o aya kadarki ayların en büyüğü (süren ay girildiyse ve daha büyükse o; değilse
   *   geçen ayın gerçekleşeni taşınır). Pasif kategori yalnız kendi ayının tutarıyla.
   * Sahibe soru 7 (geçen ayın gerçekleşeni mi, son 3 ay ortalaması mı) cevaplanana kadar geçerli kural.
   * `entries`: tutarın girilen harcamalardan gelen kısmı; `cash`: nakit planının yaydığı ödeme (bağlı faturalar KDV dahil)
   */
  function monthlyExpensePlan(month: string): MonthlyExpensePlan[] {
    const cats = expenseCats.filter((c) => c.monthly && c.section !== "mal");
    if (!cats.length) return [];
    // Şube seçiliyken şubenin kendi kayıtları ve faturaları: şubesi boş kayıtlar ve işletme geneli faturalar dışarıda
    // (Gelir-gider'in harcama hücresi gibi; inceleme bulgusu 3, docs/SUBE.md › Faturanın şubesi). Ödenecek tutar
    // faturaların payıyla
    const amountsOf = (m: string) =>
      new Map(
        expenseAmounts(m).map((x) => {
          if (!ds.branchView) return [x.cat.id, x];
          const own = expenseOwnByMonth.get(m)?.get(x.cat.id) ?? 0;
          const payable = x.invoices ? x.invoicesPayable * (x.invoicesOwn / x.invoices) : 0;
          return [x.cat.id, { ...x, entries: own, invoices: x.invoicesOwn, invoicesPayable: payable, total: own + x.invoicesOwn }];
        }),
      );
    const own = amountsOf(month);
    const out: MonthlyExpensePlan[] = [];
    const window: string[] = [];
    if (month >= currentMonth) for (let m = shiftMonth(currentMonth, -1); m <= month; m = shiftMonth(m, 1)) window.push(m);
    const byMonth = new Map(window.map((m) => [m, m === month ? own : amountsOf(m)]));
    for (const cat of cats) {
      const mine = own.get(cat.id);
      const entered = mine?.total ?? 0;
      let best = { from: month, total: entered, entries: mine?.entries ?? 0, cash: (mine?.entries ?? 0) + (mine?.invoicesPayable ?? 0) };
      if (cat.active && month >= currentMonth) {
        for (const m of window) {
          const x = byMonth.get(m)?.get(cat.id);
          // Eşitlikte ayın kendisi (girilen tutar), sonra en yakın ay
          if (x && x.total > best.total + 0.005) best = { from: m, total: x.total, entries: x.entries, cash: x.entries + x.invoicesPayable };
        }
      }
      if (!(best.total > 0.005)) continue;
      out.push({ cat, amount: best.total, entries: best.entries, cash: best.cash, entered, source: best.from === month ? "entered" : "carried", from: best.from });
    }
    return out;
  }

  const closedByMonth = new Map<string, string[]>();
  for (const d of ds.closedDays ?? []) {
    const m = d.slice(0, 7);
    closedByMonth.set(m, [...(closedByMonth.get(m) ?? []), d]);
  }
  /** Ayın kafe kapalı işaretli günleri (raporsuz; ileri tarihliler dahil): ay sonu öngörüsü bunları açık saymaz (E-41) */
  const closedDaysOf = (month: string): string[] => closedByMonth.get(month) ?? [];

  /**
   * Başabaşın ve ay sonu tahmininin sabit gideri: standart aylık sabit gider (personel dahil) + her ay
   * girilen harcamalar (monthlyExpensePlan). Genel bakış, Sabit giderler, Analiz ve Ayarlar aynı toplamı kullanır
   */
  function breakEvenFixedFor(month: string): number {
    return fixedStandardTotalFor(month) + sum(monthlyExpensePlan(month).map((x) => x.amount));
  }

  return {
    invoiceNet,
    invoiceCats,
    invoicesByMonth,
    goodsPurchases,
    expenseCats,
    expenseOwnByMonth,
    expenseSharedByMonth,
    expenseByBranch,
    expenseEntriesByMonth,
    expenseExpected,
    invoiceCategoryMappable,
    expenseAmounts,
    monthlyExpensePlan,
    closedDaysOf,
    breakEvenFixedFor,
  };
}
