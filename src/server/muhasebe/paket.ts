import "server-only";

import { and, asc, eq, gte, isNotNull, lte, or } from "drizzle-orm";

import { ALL_BRANCHES, type BranchScope, tumuMu, kapsamIcerir, kapsamAdi } from "@/lib/branches";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { fixedMonthly } from "@/lib/calc/engine";
import { accountDate, monthLastDay, monthTitle, periodStateOf } from "@/lib/closed-period";
import { FIXED_PERIODS, FIXED_SECTIONS } from "@/lib/constants";
import { iadelerOf, iadeVar } from "@/lib/asilpos/iadeler";
import { dateTR, money } from "@/lib/format";
import { sumKurus } from "@/lib/money";
import { invoiceSourceLabel } from "@/lib/import-labels";
import { kapsamMarkasi } from "@/lib/kapsam-markasi";
import { roundedPurchaseVat, roundedPurchaseWithheld } from "@/lib/kdv";
import { SHARED_LABEL, UNASSIGNED_LABEL } from "@/lib/invoice-branch";
import { categoryName, datasetCategories } from "@/lib/invoice-categories";
import { buildPackageWorkbook, packageFileName, type PackageData } from "@/lib/muhasebe/paket";
import { paraBranchWhere, paraBranchWhereWithShared } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadClosedPeriods } from "@/server/closed-period";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { loadModel } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";

/*
 * Muhasebe paketi (docs/MUHASEBE-PAKETI.md): ayın verisini toplar ve .xlsx'i kurar (src/lib/muhasebe/paket.ts); yönetici
 * Ayarlar › Muhasebe paketi'nden indirir. Muhasebeciye e-postayla gönderim 4 Aralık 2026'da kaldırıldı (sahibin kararı);
 * eski ayar satırı (integration_state "muhasebe.paket") okunmaz, silinmedi.
 */

const PAYMENT: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale", diger: "Diğer", cek: "Çek" };
const DOCUMENT: Record<string, string> = { fis: "Fiş", e_arsiv: "e-Arşiv", fatura: "Fatura", yok: "Belgesiz" };

/** Yabancı para birimli şubenin paketi istendi (P6): metni kullanıcıya dönüktür, uç 409 ile verir */
export class PaketKapali extends Error {}

/**
 * Ayın paketi: `scope` verilmezse bütün şubeler (muhasebe şirketindir). Elle indirmede şube
 * seçiliyken o şubenin paketi (şube ayrımı parça 6; `?sube=`): şubenin kasa raporları ve yazarkasa KDV dökümü, şubeye
 * seçilmiş faturalar, şubenin harcamaları ve sabit giderleri; işletme geneli fatura, harcama ve sabit gider İşletme
 * geneli giderler alanının kipiyle ("Tutarla göster"de "İşletme geneli" şube sütunuyla, "Yalnız not"ta yok). KDV
 * sütunları, toplamları ve Z KDV dökümü şubenin kayıtlarından; KDV beyanı firma geneli (`branchFile`: çalışma kitabı
 * KDV toplamlarının altına "beyan için bütün şubelerin paketi" yazar; sahibin açıklaması 27 Kasım 2026). Faturalar
 * ve harcamalar dönem kapanışının hesap gününe göre: belgesi bu aydaki ve bu ayda sayılanlar; kapalı döneme düşüp karar
 * bekleyen ve başka aya alınan kayıt notuyla listelenir, toplama girmez (packageSummary). Kasa raporları ve yazarkasa KDV
 * dökümü ayın günleri, sabit giderler modelin ayı.
 */
export async function loadPackageData(month: string, now = new Date(), scope: BranchScope = ALL_BRANCHES): Promise<PackageData> {
  const db = getDb();
  const from = `${month}-01`;
  const to = monthLastDay(month);
  // Şubenin paketinde modelin veri kümesi İşletme geneli giderler alanının kipini taşır (sharedCostsHidden)
  const model = await loadModel({ scope });
  // İşletme geneli kayıt: "Tümü"de; kapsamlı yöneticinin kümesinde yalnız ortak kümede
  const sharedShown = kapsamIcerir(scope, null) || !model.ds.sharedCostsHidden;
  // Para birimi (P6): "Tümü" paketi ana para birimindeki şubelerin ve işletme geneli kayıtların (paraBranchWhere); yabancı para
  // birimli şubenin paketi henüz yok (uç 409 döner, burası da fırlatır). Kütük sorgulardan önce, aynı sırada okunur
  const periodsP = loadClosedPeriods(db);
  const branches = await listBranches();
  const kapali = yabanciKapsamKapali("dosya:/api/muhasebe/paket", scope, branches);
  if (kapali) {
    await periodsP.catch(() => null);
    throw new PaketKapali(kapali);
  }
  const [periods, invoices, expenses, reports, iadeRows] = await Promise.all([
    periodsP,
    db
      .select()
      .from(s.invoices)
      .where(
        and(
          or(and(gte(s.invoices.date, from), lte(s.invoices.date, to)), and(gte(s.invoices.periodDate, from), lte(s.invoices.periodDate, to))),
          invoiceScopeWhere(scope, sharedShown),
        ),
      )
      .orderBy(asc(s.invoices.date), asc(s.invoices.id)),
    db
      .select({ e: s.expenseEntries, category: s.expenseCategories.name, docType: s.cashOuts.docType })
      .from(s.expenseEntries)
      .leftJoin(s.expenseCategories, eq(s.expenseCategories.id, s.expenseEntries.categoryId))
      .leftJoin(s.cashOuts, eq(s.cashOuts.id, s.expenseEntries.cashOutId))
      .where(
        and(
          or(and(gte(s.expenseEntries.date, from), lte(s.expenseEntries.date, to)), and(gte(s.expenseEntries.periodDate, from), lte(s.expenseEntries.periodDate, to))),
          sharedShown ? paraBranchWhereWithShared(s.expenseEntries.branchId, scope, branches) : paraBranchWhere(s.expenseEntries.branchId, scope, branches),
        ),
      )
      .orderBy(asc(s.expenseEntries.date), asc(s.expenseEntries.id)),
    db
      .select()
      .from(s.cashReports)
      .where(and(gte(s.cashReports.date, from), lte(s.cashReports.date, to), paraBranchWhere(s.cashReports.branchId, scope, branches)))
      .orderBy(asc(s.cashReports.date), asc(s.cashReports.branchId)),
    // Önceki gün iadeleri (KP-17a, mağaza kasası): yalnız iadesi olan gün (kafede satır yok, paket bugünkü gibi); "Tümü"
    // kasa raporları gibi ana para birimindeki şubelerin (paraBranchWhere)
    db
      .select({ date: s.posDayReports.date, branchId: s.posDayReports.branchId, iadeler: s.posDayReports.iadeler })
      .from(s.posDayReports)
      .where(and(gte(s.posDayReports.date, from), lte(s.posDayReports.date, to), isNotNull(s.posDayReports.iadeler), paraBranchWhere(s.posDayReports.branchId, scope, branches)))
      .orderBy(asc(s.posDayReports.date), asc(s.posDayReports.branchId)),
  ]);
  const branchName = (id: string | null | undefined) => (id ? (branches.find((b) => b.id === id)?.name ?? id) : null);
  const closed = periods.months[month] ?? null;
  /** Dönem notu ve hesap günü: bekleyen kaydın hesap günü belgesininki (toplama girmez, `held`) */
  const periodOf = (r: { date: string; createdAt: Date; periodDate: string | null }) => {
    const st = periodStateOf(r, periods);
    const acct = accountDate(r, periods);
    if (st.kind === "held") return { accountDate: r.date, held: true, status: `${monthTitle(st.month)} kapalı döneme düştü, karar bekliyor (toplama girmedi)` };
    if (acct && acct !== r.date) {
      return acct.slice(0, 7) === month
        ? { accountDate: acct, held: false, status: `Belge ${monthTitle(r.date.slice(0, 7))} tarihli; ${dateTR(acct)} gününde bu aya alındı` }
        : { accountDate: acct, held: false, status: `${dateTR(acct)} gününde sayılır (${monthTitle(acct.slice(0, 7))}); bu ayın toplamına girmedi` };
    }
    return { accountDate: acct ?? r.date, held: false, status: st.kind === "accepted" ? "Kapalı aya sonradan işlendi" : null };
  };
  const fixedInMonth = model.fixedInMonth(month);
  const invoiceCategories = datasetCategories(model.ds);
  const iadeler = iadeRows.flatMap((r) => {
    const b = iadelerOf(r.iadeler);
    if (!iadeVar(b)) return [];
    const vatText = b.vat.map((v) => `KDV ${v.code ? `${v.code} ` : ""}%${v.rate}: matrah ${money(v.base)} · KDV ${money(v.vat)}`).join("; ");
    return [{ date: r.date, branch: branchName(r.branchId) ?? "", count: b.count, total: b.total, cash: b.cash, vat: sumKurus(b.vat.map((v) => v.vat)), vatText }];
  });
  return {
    month,
    scope: kapsamAdi(scope, branches),
    ...(tumuMu(scope) ? {} : { branchFile: true }),
    // Yalnız mağazada yazılır: kafelerin verisi ve dosyası bayt bayt aynı kalır (para altını)
    ...(kapsamMarkasi(scope, branches) === "asil" ? { marka: "asil" as const } : {}),
    createdAt: now,
    closed: closed ? { at: closed.at, by: closed.by } : null,
    // Ayın yuvarlama kuralı (EX1 PR 11c): tek kuruş ayında toplamlar tamsayı kuruşta, sürüm 1 ayında bugünkü gibi
    tekKurus: model.tekKurusAt(month),
    invoices: invoices.map((i) => {
      const p = periodOf(i);
      return {
        date: i.date,
        accountDate: p.accountDate,
        held: p.held,
        supplier: i.supplier,
        taxNumber: i.supplierTaxNumber,
        invoiceNo: i.invoiceNo,
        category: categoryName(invoiceCategories, i.category),
        amount: i.amount,
        discount: i.discount,
        // Ham `vat` değil: içe aktarılmış ve tutarı panelde değişmiş faturada 0'dır. Çalışma kitabının Faturalar sekmesiyle
        // tek kaynak (src/lib/kdv.ts roundedPurchaseVat; docs/MUHASEBE-PAKETI.md › Faturaların KDV'si)
        vat: roundedPurchaseVat(i),
        // Çalışma kitabının Tevkifat (KDV-2) sütunu: belgenin ayının yuvarlama kuralıyla
        withheld: roundedPurchaseWithheld(i, model.tekKurusAt(i.date.slice(0, 7))),
        payable: i.payable,
        unpaid: i.unpaid,
        branch: i.companyWide ? SHARED_LABEL : (branchName(i.branchId) ?? UNASSIGNED_LABEL),
        source: invoiceSourceLabel(i.source) ?? "",
        status: p.status,
      };
    }),
    expenses: expenses.map(({ e, category, docType }) => {
      const p = periodOf(e);
      return {
        date: e.date,
        accountDate: p.accountDate,
        held: p.held,
        category: category ?? "",
        description: e.description,
        amount: e.amount,
        vat: e.vat,
        payment: e.paymentMethod ? (PAYMENT[e.paymentMethod] ?? e.paymentMethod) : null,
        document: docType ? (DOCUMENT[docType] ?? docType) : null,
        branch: branchName(e.branchId) ?? SHARED_LABEL,
        status: p.status,
      };
    }),
    cash: reports.map((r) => ({
      date: r.date,
      branch: branchName(r.branchId) ?? "",
      zNo: r.zNo,
      zTotal: r.zTotal,
      cash: r.cash,
      card: r.card,
      mealCard: r.mealCard,
      online: r.online,
      other: r.other,
      cashOut: r.cashOut,
      cashDiff: r.cashDiff,
      okcZNo: r.okcZNo,
      okcTotal: r.okcTotal,
      okcVat: r.okcVatTotal,
    })),
    vat: reports.flatMap((r) =>
      (r.okcVat ?? []).map((v) => ({ date: r.date, branch: branchName(r.branchId) ?? "", zNo: r.okcZNo, rate: v.rate, total: v.total, vat: v.vat })),
    ),
    fixed: fixedInMonth.map((f) => ({
      name: f.name,
      section: FIXED_SECTIONS.find((x) => x.key === f.section)?.label ?? f.section,
      amount: f.amount,
      period: FIXED_PERIODS.find((x) => x.key === f.period)?.label ?? f.period,
      monthly: fixedMonthly(f, model.settings),
      branch: branchName(f.branchId) ?? SHARED_LABEL,
      note: f.note ?? null,
    })),
    ...(iadeler.length ? { iadeler } : {}),
  };
}

/** Ayın paketi .xlsx olarak (indirme); `scope` şubenin paketi (elle indirme), verilmezse bütün şubeler */
export async function packageFile(month: string, now = new Date(), scope: BranchScope = ALL_BRANCHES): Promise<{ data: PackageData; bytes: Uint8Array; filename: string }> {
  const data = await loadPackageData(month, now, scope);
  const buffer = await buildPackageWorkbook(data).xlsx.writeBuffer();
  return { data, bytes: new Uint8Array(buffer as ArrayBuffer), filename: packageFileName(month, tumuMu(scope) ? null : scope, data.marka) };
}
