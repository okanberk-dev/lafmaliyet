// Modelin temeli: ayın kurallarının tipi ve veri kümesinin birden çok bölümde okunan haritaları. Model bölüm bölüm kurulur
// (model.ts › createModel): her bölüm kendinden önceki bölümlerin işlevlerini alır, kendininkileri döndürür.

import type { Dataset, RecipeItem, SalesLine, Settings } from "../types";
import { currentMonthTR, monthOfDate } from "./yardimcilar";

/**
 * Ayın kuralları: ayarları ve hesap kuralı bayrakları. createModel kurar (kural sürümüne yalnız orada bakılır), bölümler
 * okur; açıklamaları orada
 */
export interface AyKurallari {
  /** Bu ayın ayarları */
  st: Settings;
  /** Ayın ayarları (o ayda geçerli sürümden) */
  stOf: (month: string) => Settings;
  /** Ay tek kuruş politikasında mı (sürüm 2) */
  tekKurus: (month: string) => boolean;
  /** Ayda personel maliyeti yasal bordrodan mı (sürüm 3) */
  yasalBordro: (month: string) => boolean;
}

export type TemelBolumu = ReturnType<typeof temelBolumu>;

/** Veri kümesinin haritaları (kimlikle ve ayla) ve ayları. Hepsi burada bir kez doldurulur, bölümler yalnız okur */
export function temelBolumu(ds: Dataset) {
  const ingById = new Map(ds.ingredients.map((i) => [i.id, i]));
  const catById = new Map(ds.categories.map((c) => [c.id, c]));
  const productById = new Map(ds.products.map((p) => [p.id, p]));
  const itemsByProduct = new Map<number, RecipeItem[]>();
  for (const it of [...ds.recipeItems].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)) {
    const list = itemsByProduct.get(it.productId) ?? [];
    list.push(it);
    itemsByProduct.set(it.productId, list);
  }
  const monthInfo = new Map(ds.months.map((m) => [m.month, m]));
  /** "Tümü"nün ay bilgisi (şube seçiliyken; işletme geneli kalemin günü, Faz 5): yoksa boş */
  const companyInfo = new Map((ds.companyMonths ?? []).map((m) => [m.month, m]));

  /** "Bu ay": listelerde gösterilen güncel tutar ve aktiflik buna göre */
  const currentMonth = ds.currentMonth ?? currentMonthTR();
  const pnlByMonth = new Map<string, Map<string, number>>();
  const pnlNotes = new Map<string, Map<string, string>>();
  for (const e of ds.pnlEntries) {
    const m = pnlByMonth.get(e.month) ?? new Map<string, number>();
    m.set(e.rowKey, e.amount);
    pnlByMonth.set(e.month, m);
    if (e.note) {
      const n = pnlNotes.get(e.month) ?? new Map<string, string>();
      n.set(e.rowKey, e.note);
      pnlNotes.set(e.month, n);
    }
  }
  const linesByMonth = new Map<string, SalesLine[]>();
  for (const l of ds.salesLines) {
    const list = linesByMonth.get(l.month) ?? [];
    list.push(l);
    linesByMonth.set(l.month, list);
  }

  const salesMonths = [...linesByMonth.keys()].sort();

  /** Verisi olan ilk ay (ay bilgisi, fatura, satış, sayım ya da elle giriş); daha önceki aylar boş sayılır */
  const firstDataMonth =
    [
      ...ds.months.map((m) => m.month),
      ...ds.invoices.map((i) => monthOfDate(i.date)),
      ...salesMonths,
      ...ds.stockCounts.map((c) => c.month),
      ...pnlByMonth.keys(),
    ].sort()[0] ?? null;
  /** İşletmenin ("Tümü"nün) ilk veri ayı: şube seçiliyken Tümü'nün ay bilgisi de sayılır (işletme geneli tam ay kalem) */
  const companyFirstDataMonth =
    ds.branchView && ds.companyMonths ? ([...(firstDataMonth ? [firstDataMonth] : []), ...ds.companyMonths.map((x) => x.month)].sort()[0] ?? null) : firstDataMonth;

  return {
    ds,
    ingById,
    catById,
    productById,
    itemsByProduct,
    monthInfo,
    companyInfo,
    currentMonth,
    pnlByMonth,
    pnlNotes,
    linesByMonth,
    salesMonths,
    firstDataMonth,
    companyFirstDataMonth,
  };
}
