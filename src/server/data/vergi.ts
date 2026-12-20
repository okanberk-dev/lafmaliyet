import "server-only";

import { and, asc, eq, gte, lte, or } from "drizzle-orm";

import { payrollFromModel } from "@/lib/bordro/payroll";
import { pendingRulesNotice } from "@/lib/bordro/rules";
import { parsePayrollSettings, PAYROLL_SETTINGS_KEY } from "@/lib/bordro/settings";
import { isForeignWithholding } from "@/lib/bordro/stopaj";
import { ALL_BRANCHES } from "@/lib/branches";
import { fixedMonthly } from "@/lib/calc/engine";
import { yearTrend } from "@/lib/calc/insights";
import { paidFixedRatesOf } from "@/lib/cash-plan";
import { countedRecords, monthLastDay } from "@/lib/closed-period";
import { fixedVatRate } from "@/lib/constants";
import { datasetCategories, isSeparateCategory } from "@/lib/invoice-categories";
import { purchaseWithheld, roundedPurchaseVat } from "@/lib/kdv";
import { sumKurus } from "@/lib/money";
import { addDays, shiftMonth, todayTR } from "@/lib/reminders";
import { siteVat } from "@/lib/site-sales/calc";
import { TAKVIM_GUN, type VergiEkrani, vergiEkrani, type VergiGirdisi } from "@/lib/vergi/kartlar";
import { parseSirketAyari, type SirketAyari } from "@/lib/vergi/sirket";
import { paraBranchWhereWithShared } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadClosedPeriods } from "@/server/closed-period";
import { getDb, schema as s } from "@/server/db";

import { loadModel } from "./dataset";

/*
 * Vergi ekranının verisi tek turda (sade Vergi bölümü; görünüm modeli src/lib/vergi/kartlar.ts). Firma geneli: veri
 * seçiciden bağımsız "Tümü"yle okunur ve şube seçimi hesabı değiştirmez ("vergi şubeye bölünmez"); "Tümü" Türk lirasıyla
 * çalışan şubeleri ve işletme geneli kayıtları toplar, para birimi başka olan şube (Kenya) girmez (para kapsamı:
 * loadModel ve paraBranchWhereWithShared). Kaynaklar:
 * - Gelir-gider'in modeli (loadModel): ay ay kâr (yearTrend; Gelir-gider kartlarıyla aynı rakam), satışın KDV'si (kasa
 *   cirosu posNet ve online satış siteVat), faturalar (hesap gününe göre, kapalı döneme düşüp bekleyen yok), bordro
 *   (payrollFromModel), sabit giderlerin stopajı ve doğrudan yurt dışına ödenen sabit giderin KDV'si (KDV-2); takvimin
 *   KDV-2 satırları yalnız tevkifatlı alışı ya da yurt dışı hizmeti olan aylarda (bu ay ve sonrası: kayıtlı faturalar ve
 *   yürürlükteki sabit giderler);
 * - harcamaların KDV'si (harcama satırındaki `vat`): muhasebe paketiyle aynı kapsam ve hesap günü kuralı;
 * - bordro ve şirket tipi ayarı (`integration_state` › `tax.settings`), Ödemeler hatırlatıcıları (etkin; yurt dışı
 *   şubeninkiler hariç).
 * Faturanın KDV'si muhasebe paketiyle aynı işlevden (roundedPurchaseVat); karaoke box ve ortak adına alınan faturalar
 * (kafe dışı kategoriler, Gelir-gider'e girmez) KDV'ye de girmez. Eski Vergi tabloları okunmaz.
 */

/** Ayları sırayla: `from` ve `to` dahil ("YYYY-MM"); from > to ise boş */
function aylar(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

/** Vergi ekranının bütün kartları; `now` testte sabitlenir */
export async function loadVergiEkrani(now = new Date()): Promise<VergiEkrani> {
  const db = getDb();
  const today = todayTR(now);
  const gecen = shiftMonth(today.slice(0, 7), -1);
  const gecenYil = Number(gecen.slice(0, 4));
  const [[state], model, branches, periods] = await Promise.all([
    db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, PAYROLL_SETTINGS_KEY)).limit(1),
    // şube-ayrımı: vergi.firma
    loadModel({ scope: ALL_BRANCHES }),
    listBranches(),
    loadClosedPeriods(db),
  ]);
  const payroll = parsePayrollSettings(state?.value);
  const sirket = parseSirketAyari(state?.value);

  // KDV zinciri: geçen ayın yılının başından (hesap dönemi sonra başladıysa onun ayından) geçen aya
  const yilBasi = `${gecenYil}-01`;
  const donemAyi = payroll.periodStart.slice(0, 7);
  const zincir = aylar(donemAyi > yilBasi ? donemAyi : yilBasi, gecen);
  const [harcamalar, hatirlaticilar] = await Promise.all([
    zincir.length
      ? db
          .select({ date: s.expenseEntries.date, createdAt: s.expenseEntries.createdAt, periodDate: s.expenseEntries.periodDate, vat: s.expenseEntries.vat })
          .from(s.expenseEntries)
          .where(
            and(
              or(
                and(gte(s.expenseEntries.date, `${zincir[0]}-01`), lte(s.expenseEntries.date, monthLastDay(gecen))),
                and(gte(s.expenseEntries.periodDate, `${zincir[0]}-01`), lte(s.expenseEntries.periodDate, monthLastDay(gecen))),
              ),
              paraBranchWhereWithShared(s.expenseEntries.branchId, ALL_BRANCHES, branches),
            ),
          )
      : Promise.resolve([]),
    db
      .select({ kind: s.reminders.kind, title: s.reminders.title, muhtasarRolu: s.reminders.muhtasarRolu, dueDate: s.reminders.dueDate, repeat: s.reminders.repeat, active: s.reminders.active })
      .from(s.reminders)
      .where(and(eq(s.reminders.active, true), paraBranchWhereWithShared(s.reminders.branchId, ALL_BRANCHES, branches)))
      .orderBy(asc(s.reminders.dueDate), asc(s.reminders.id)),
  ]);
  // Harcamanın hesap günü (kapalı döneme düşüp bekleyen sayılmaz): muhasebe paketinin kuralı
  const harcamaKdv = new Map<string, number[]>();
  for (const e of countedRecords(harcamalar, periods)) {
    if (!e.vat) continue;
    const m = e.date.slice(0, 7);
    harcamaKdv.set(m, [...(harcamaKdv.get(m) ?? []), e.vat]);
  }
  // Yurt dışı hizmetin KDV'si (sorumlu sıfatıyla): KDV-2'yle ödenir, aynı ay KDV-1'de indirilir. Ayın yürürlükteki sabit
  // giderlerinden doğrudan yurt dışına ödenenler (stopaj profili "İnternet reklamı, doğrudan yurt dışına" ya da "Yurt dışı
  // hizmet"): aylık tutar × kalemin KDV oranı (boşsa bölümün varsayılanı). Yabancı firma Türk KDV'si kesmez; nakit planı bu
  // oranı ödemeye eklemez (src/lib/bordro/stopaj.ts paidFixedRates)
  const yurtDisiKdv = (m: string) => {
    const st = model.settingsAt(m);
    const yil = Number(m.slice(0, 4));
    return sumKurus(
      model
        .fixedInMonth(m)
        .filter((f) => isForeignWithholding(paidFixedRatesOf(f, yil).taxWithholding))
        .map((f) => fixedMonthly(f, st) * fixedVatRate(f)),
    );
  };
  const kategoriler = datasetCategories(model.ds);
  const faturalari = (m: string) => (model.invoicesByMonth.get(m) ?? []).filter((i) => !isSeparateCategory(kategoriler, i.category));
  const kdvAylari: VergiGirdisi["kdvAylari"] = zincir.map((m) => {
    const st = model.settingsAt(m);
    const site = model.siteSales(m);
    const faturalar = faturalari(m);
    return {
      month: m,
      satis: (model.posNet(m)?.vat ?? 0) + (site ? siteVat(site, st.kdv, st.kdvHizmet) : 0),
      alis: sumKurus([...faturalar.map(roundedPurchaseVat), ...(harcamaKdv.get(m) ?? [])]),
      tevkifat: sumKurus(faturalar.map(purchaseWithheld)),
      yurtDisi: yurtDisiKdv(m),
    };
  });
  // Takvimin KDV-2 satırları için zincirden sonraki aylar (bu aydan ufkun ayına): bugüne kadar kaydedilmiş faturaların
  // tevkifatı ve o ay yürürlükte olan yurt dışı sabit gider (bitiş ayına kadar her ay ödenir). Henüz kaydedilmemiş
  // tevkifatlı fatura bilinmez, sayılmaz
  const kdv2Ileri: VergiGirdisi["kdv2Ileri"] = aylar(today.slice(0, 7), addDays(today, TAKVIM_GUN - 1).slice(0, 7)).map((m) => ({
    month: m,
    tevkifat: sumKurus(faturalari(m).map(purchaseWithheld)),
    yurtDisi: yurtDisiKdv(m),
  }));

  // Gelir-gider'in kârı: geçen yıl ve bu yıl (geçici vergi Ocak–Mart'ta geçen yılın son dönemine bakar)
  const buYil = Number(today.slice(0, 4));
  const satirlar = [...yearTrend(model, buYil - 1), ...yearTrend(model, buYil)];

  // Geçen ayın bordrosu ve sabit giderlerin stopajı (şahsa kira, serbest meslek, reklam; resmi kiranın stopajı)
  const bordro = payrollFromModel(model, gecenYil, payroll).get(gecen)?.totals ?? null;
  const stopaj = sumKurus(
    model.fixedInMonth(gecen).map((f) => fixedMonthly(f, model.settingsAt(gecen)) * paidFixedRatesOf(f, gecenYil).withholdingRate + model.rentStopajMonthly(f, gecen)),
  );
  const notu = pendingRulesNotice(gecenYil);

  return vergiEkrani({
    today,
    sirket,
    periodStart: payroll.periodStart,
    kdvAylari,
    kdv2Ileri,
    karAylari: satirlar.filter((r) => r.active).map((r) => ({ month: r.month, profit: r.profit })),
    eksikAylar: satirlar.filter((r) => r.missingRevenue).map((r) => r.month),
    maas: bordro || stopaj > 0 ? { gv: bordro?.gv ?? 0, dv: bordro?.dv ?? 0, sgk: bordro?.sgkTotal ?? 0, kisi: bordro?.people ?? 0, stopaj } : null,
    maasNotlari: notu ? [notu] : [],
    hatirlaticilar,
  });
}

/** Şirket tipinin kayıtlı hâli (Ayarlar › Şirket tipi); kayıt yoksa ya da bozuksa seçilmedi */
export async function loadSirketAyari(): Promise<SirketAyari> {
  const [row] = await getDb().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, PAYROLL_SETTINGS_KEY)).limit(1);
  return parseSirketAyari(row?.value);
}
