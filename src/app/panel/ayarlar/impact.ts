// Ayar değişikliğinin etkisi (kaydetmeden önce): ürün kârlılığı, durumlar ve başabaş kaydetmeden görünsün diye aynı
// hesap kaydedilmemiş değerlerle tarayıcıda yeniden çalıştırılır.
// Saf modül: hem sunucu sayfası (veriyi hazırlar) hem istemci (hesaplar) hem testler kullanır.

import { createModel, shiftMonth, type Model, type ProductStatus } from "@/lib/calc/engine";
import { latestSalesMonth, onlineCoverFor, referenceSalesMonth, requiredDailyRevenue } from "@/lib/calc/insights";
import type { Dataset, Settings } from "@/lib/calc/types";
import { datasetCategories, isMappableCategory } from "@/lib/invoice-categories";
import { invoiceParts } from "@/lib/invoice-split";
import { DEFAULT_BRANCH_ID } from "@/lib/branches";

/**
 * Önizleme için hesaplama motorunun ihtiyaç duyduğu en küçük veri: ürünler, reçeteler, hammaddeler, son satış ayının
 * ve su faturası ayının satış listesi, aynı ayların laffogato.net satışı (litre online siparişleri de sayar,
 * denetim E-57; şube seçiliyken su ayının bütün şubelerdeki satışı da, denetim 21 Kasım #4), SU GİDERİ satırları,
 * personel (sürüm 3'ün bordro ayarları ve şubelerin ilk satış ayıyla) ve sabit giderler. Başabaş Genel bakış'takiyle aynı kalsın diye (denetim E-59, E-13) başabaşın düştüğü son
 * kapanmış online ay, her ay girilen harcamalar (geçen ay ve bu ay) ve bunlara bağlı fatura kategorisinin faturaları da
 * gelir. Öteki faturalar, sayımlar ve gelir-gider satırları ayarlardan etkilenmediği için gönderilmez.
 */
export type ImpactData = Pick<
  Dataset,
  | "settings"
  | "ingredients"
  | "categories"
  | "products"
  | "recipeItems"
  | "salesLines"
  | "siteSales"
  | "months"
  | "pnlEntries"
  | "staff"
  | "staffVersions"
  | "payrollSettings"
  | "firstSalesMonths"
  | "shifts"
  | "fixedExpenses"
  | "fixedExpenseVersions"
  | "currentMonth"
  | "expenseCategories"
  | "expenseEntries"
  | "invoices"
  | "invoiceCategories"
>;

export function impactData(model: Model): ImpactData {
  const ds = model.ds;
  const cur = ds.currentMonth ?? model.currentMonth;
  const ref = referenceSalesMonth(model, cur);
  const keep = new Set([latestSalesMonth(model), ref].filter((m): m is string => Boolean(m)));
  // Başabaşın düştüğü online brüt kâr (son kapanmış online ay, breakEvenOf): o ayın satışı da gelir
  const cover = onlineCoverFor(model, ref)?.month;
  // Başabaşın her ay girilen harcamaları (monthlyExpensePlan: geçen aydan bu aya) ve bağlı fatura kategorileri
  const from = shiftMonth(cur, -1);
  const invoiceCategories = datasetCategories(ds);
  const linked = new Set(
    (ds.expenseCategories ?? [])
      .map((c) => c.invoiceCategory)
      .filter((c): c is string => Boolean(c) && isMappableCategory(invoiceCategories, c!)),
  );
  return {
    settings: ds.settings,
    // Notlar ve açıklamalar hesaba girmez; istemciye giden veri küçük kalsın
    ingredients: ds.ingredients.map((i) => ({ ...i, note: null, packageDesc: null, supplier: null })),
    categories: ds.categories,
    products: ds.products.map((p) => ({ ...p, note: null })),
    recipeItems: ds.recipeItems.map((r) => ({ ...r, note: null })),
    salesLines: ds.salesLines.filter((l) => keep.has(l.month)).map((l) => ({ ...l, note: null })),
    // Başabaşın online brüt kârı için satış listesiyle aynı ayların online satışı
    siteSales: (ds.siteSales ?? []).filter((r) => keep.has(r.month) || r.month === cover),
    months: ds.months.filter((m) => keep.has(m.month)),
    // Önizleme Gelir-gider hücresi okumaz (su fiyatı hesabı kaldırıldı; SU GİDERİ yalnız bunun için gidiyordu)
    pnlEntries: [],
    staff: ds.staff,
    staffVersions: ds.staffVersions,
    // Hesap kuralı sürümü 3: yasal bordronun saklı ayarları ve işe başlama ayı boş kişinin başı (şubesinin ilk satış ayı).
    // Ay bilgisi yukarıda kırpıldığı için personelin şubelerinin ilk satış ayı modelden gelir: önizleme Genel bakış'la aynı
    // personel maliyetini bulur
    ...(ds.payrollSettings ? { payrollSettings: ds.payrollSettings } : {}),
    firstSalesMonths: Object.fromEntries(
      [...new Set(ds.staff.map((x) => x.branchId ?? DEFAULT_BRANCH_ID))].map((b) => [b, model.firstSalesMonthOf(b)]),
    ),
    // Part-time'ın çağrıldığı günler (Faz 5): yemek kartı tutarı önizlemede de günle (geçen aydan bu aya)
    shifts: (ds.shifts ?? []).filter((d) => d.date.slice(0, 7) >= from),
    fixedExpenses: ds.fixedExpenses,
    fixedExpenseVersions: ds.fixedExpenseVersions,
    currentMonth: cur,
    expenseCategories: ds.expenseCategories ?? [],
    // Kategorilerin rolü (mal, kafe dışı…): motor faturayı ona göre böler
    ...(ds.invoiceCategories ? { invoiceCategories: ds.invoiceCategories } : {}),
    expenseEntries: (ds.expenseEntries ?? []).filter((e) => e.date.slice(0, 7) >= from).map((e) => ({ ...e, description: null, note: null })),
    // Mal, komisyon ve kafe dışı faturalar harcamaya bağlanamaz (motor da saymaz); yalnız bağlı kategorilere payı düşenler.
    // Kalem kalem (src/lib/invoice-split.ts): mal faturasının "Sarf" denmiş kalemi de bağlı kategoriye düşer, bağlı
    // kategorideki faturanın hammadde kalemi düşmez; kalemler de gider (motor payı onlarla böler)
    invoices: ds.invoices
      .filter((i) => i.date.slice(0, 7) >= from && [...invoiceParts(invoiceCategories, i).keys()].some((k) => linked.has(k)))
      .map((i) => ({
        id: i.id,
        date: i.date,
        supplier: i.supplier,
        description: null,
        invoiceNo: null,
        category: i.category,
        amount: i.amount,
        discount: i.discount,
        payable: i.payable,
        unpaid: i.unpaid,
        note: null,
        ...(i.lines ? { lines: i.lines } : {}),
      })),
  };
}

export function impactModel(data: ImpactData, settings: Settings = data.settings): Model {
  return createModel({ ...data, settings, invoices: data.invoices ?? [], stockCounts: [], stockExtras: [], purchaseQuantities: [] });
}

export interface StatusChange {
  id: number;
  label: string;
  before: ProductStatus;
  after: ProductStatus;
  costRatioBefore: number;
  costRatioAfter: number;
  /** true: durum kötüleşti (İyi → Dikkat, Dikkat → Düşük kâr …) */
  worse: boolean;
}

export interface Change {
  before: number;
  after: number;
}

export interface SettingsImpact {
  /** Hesaba etki eden bir fark var mı (yalnızca QR menü değiştiyse false) */
  any: boolean;
  /** Aktif, reçeteli ürün sayısı */
  products: number;
  statusChanges: StatusChange[];
  costChanged: number;
  suggestedChanged: number;
  /** Aktif reçeteli ürünlerin ortalama maliyet oranı (maliyet ÷ KDV hariç fiyat) */
  avgCostRatio: Change;
  /** Son satış ayı (satış listesine göre brüt kâr, ağırlıklı maliyet oranı) */
  month: string | null;
  grossProfit: Change | null;
  salesCostRatio: Change | null;
  /** Bu ayın başabaş günlük cirosu (KDV dahil) */
  breakEvenDaily: Change | null;
  /** Bu ayın standart sabit gider toplamı (günlük giderler açık gün sayısıyla çarpılır) */
  fixedStandard: Change;
}

const RANK: Record<ProductStatus, number> = { İyi: 0, Dikkat: 1, "Düşük kâr": 2, "Reçete yok": -1 };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const differs = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) > eps;

/**
 * Kayıtlı ayarlarla (before) yeni ayarları (after) karşılaştırır. Ürünler ürün kimliğiyle eşlenir; yalnızca aktif ve
 * reçetesi olan ürünler sayılır (Ürünler listesinin kapsamı).
 */
export function settingsImpact(before: Model, after: Model): SettingsImpact {
  const afterById = new Map(after.products.map((p) => [p.product.id, p]));
  const pairs = before.products
    .filter((p) => p.product.active && p.cost > 0)
    .map((b) => ({ b, a: afterById.get(b.product.id)! }))
    .filter((x) => x.a);

  const statusChanges: StatusChange[] = pairs
    .filter(({ a, b }) => a.status !== b.status)
    .map(({ a, b }) => ({
      id: b.product.id,
      label: `${b.product.name} · ${b.product.size}`,
      before: b.status,
      after: a.status,
      costRatioBefore: b.costRatio,
      costRatioAfter: a.costRatio,
      worse: RANK[a.status] > RANK[b.status],
    }))
    // Kötüleşenler önce, sonra oran farkı büyük olanlar
    .sort((x, y) => Number(y.worse) - Number(x.worse) || Math.abs(y.costRatioAfter - y.costRatioBefore) - Math.abs(x.costRatioAfter - x.costRatioBefore));

  const month = latestSalesMonth(before);
  const salesB = month ? before.monthSales(month) : null;
  const salesA = month ? after.monthSales(month) : null;
  const beB = requiredDailyRevenue(before, before.currentMonth, 0);
  const beA = requiredDailyRevenue(after, after.currentMonth, 0);

  const impact: SettingsImpact = {
    any: false,
    products: pairs.length,
    statusChanges,
    costChanged: pairs.filter(({ a, b }) => differs(a.cost, b.cost, 0.005)).length,
    suggestedChanged: pairs.filter(({ a, b }) => differs(a.suggestedPrice, b.suggestedPrice, 0.5)).length,
    avgCostRatio: { before: mean(pairs.map((x) => x.b.costRatio)), after: mean(pairs.map((x) => x.a.costRatio)) },
    month,
    grossProfit: salesB && salesA && salesB.lines.length ? { before: salesB.grossProfit, after: salesA.grossProfit } : null,
    salesCostRatio: salesB && salesA && salesB.matchedNet ? { before: salesB.avgCostRatio, after: salesA.avgCostRatio } : null,
    breakEvenDaily: beB !== null && beA !== null ? { before: beB, after: beA } : null,
    fixedStandard: { before: before.fixedStandardTotal, after: after.fixedStandardTotal },
  };
  impact.any =
    statusChanges.length > 0 ||
    impact.costChanged > 0 ||
    impact.suggestedChanged > 0 ||
    changed(impact.avgCostRatio) ||
    changed(impact.grossProfit, 0.5) ||
    changed(impact.breakEvenDaily, 0.5) ||
    changed(impact.fixedStandard, 0.5);
  return impact;
}

/** Önce ve sonra arasında anlamlı fark var mı (kuruş altı gürültü sayılmaz) */
export function changed(c: Change | null, eps = 1e-6): c is Change {
  return c !== null && differs(c.before, c.after, eps);
}
