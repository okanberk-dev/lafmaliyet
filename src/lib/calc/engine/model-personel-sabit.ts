// Modelin bölümü: ayın personeli (Vardiya ve AsilPOS günleri, yasal bordro bağlamı) ve sabit giderleri.

import { DEFAULT_BRANCH_ID } from "../../branches";
import { legalCumPrev, type LegalSlipInput } from "../../bordro/payroll";
import { DEFAULT_PAYROLL_SETTINGS } from "../../bordro/settings";
import { asilposWorkedDays, asilposWorkedUnseen } from "../../asilpos/personel";
import type { FixedExpense, Staff } from "../types";
import { shiftMonth, sum } from "./yardimcilar";
import {
  activeFromRange,
  fixedHistory,
  groupVersions,
  inRange,
  rangeStatus,
  staffHistory,
  valueMonthFor,
  versionAt,
  withVersion,
} from "./surumler";
import { isPartTime, type PersonnelSummary, personnelSummary, staffCost, staffShiftRef } from "./personel";
import { fixedMonthly, prorationDays, rentStopajOf } from "./sabit-giderler";
import type { FixedItemView, StaffView } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { PosKomisyonuBolumu } from "./model-pos-komisyonu";

export type PersonelSabitBolumu = ReturnType<typeof personelSabitBolumu>;

/**
 * Ayın personeli ve sabit giderleri, bu ayın listeleri ve standart sabit gider. Önbellekleri yalnız bu bölüm yazar ve okur;
 * bu ayın değerleri (personnel, activeFixed, fixedStandardTotal, fixedList, staffList) model kurulurken hesaplanır
 */
export function personelSabitBolumu(
  { st, stOf, yasalBordro }: AyKurallari,
  { ds, monthInfo, currentMonth }: TemelBolumu,
  { branchNameOf }: PosKomisyonuBolumu,
) {
  // --- Personel ve sabit giderler ------------------------------------------------
  // Her ay kendi aralığı ve sürümüyle hesaplanır; böylece bir zam ya da yeni kalem geçmiş ayları değiştirmez.
  const fixedVersions = groupVersions(ds.fixedExpenseVersions, (v) => v.fixedExpenseId);
  const staffVersions = groupVersions(ds.staffVersions, (v) => v.staffId);
  const allFixed = [...ds.fixedExpenses].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const fixedById = new Map(allFixed.map((f) => [f.id, f]));

  /** Sabit giderin o aydaki dönemi ve tutarı */
  function fixedAtMonth(fe: FixedExpense, month: string): FixedExpense {
    const v = versionAt(fixedVersions.get(fe.id), month);
    return v ? { ...fe, period: v.period, amount: v.amount } : fe;
  }
  /** Personelin o aydaki maaşı (net, ek ödemeler, yemek kartı) */
  function staffAtMonth(x: Staff, month: string): Staff {
    const v = versionAt(staffVersions.get(x.id), month);
    return v ? withVersion(x, v) : x;
  }

  const fixedInMonthCache = new Map<string, FixedExpense[]>();
  /** O ayda hesaba giren sabit giderler, o ayın tutarıyla (sıralı) */
  function fixedInMonth(month: string): FixedExpense[] {
    let list = fixedInMonthCache.get(month);
    if (!list) {
      list = allFixed.filter((f) => inRange(f, month)).map((f) => fixedAtMonth(f, month));
      fixedInMonthCache.set(month, list);
    }
    return list;
  }

  // Vardiya'nın çalışma günleri (Faz 5): şube + kişi anahtarı + ay → günler (sıralı)
  const shiftDaysByKey = new Map<string, string[]>();
  for (const d of ds.shifts ?? []) {
    const k = `${d.branchId}|${d.personRef}|${d.date.slice(0, 7)}`;
    const list = shiftDaysByKey.get(k) ?? [];
    list.push(d.date);
    shiftDaysByKey.set(k, list);
  }
  for (const list of shiftDaysByKey.values()) list.sort();
  /**
   * Part-time kişinin aydaki çağrıldığı gün (Faz 5): Vardiya'da kişinin anahtarıyla (staffShiftRef), kendi şubesindeki
   * çalışma günleri. Bağlantısızsa null (tahmin yok). Gelir-gider (planned yok): süren ayda bugüne kadar
   * (calledDaysCutoff; ileri günlerin planı sayılmaz, maaş satırının gün oranı gibi); `planned` (vergi bordrosu, nakit
   * planı): ayın bütün planı
   */
  function calledDaysOf(x: Pick<Staff, "userId" | "personRef" | "branchId">, month: string, opts: { planned?: boolean } = {}): number | null {
    const ref = staffShiftRef(x);
    if (!ref) return null;
    const branchId = x.branchId ?? DEFAULT_BRANCH_ID;
    const days = shiftDaysByKey.get(`${branchId}|${ref}|${month}`) ?? [];
    if (opts.planned || month !== currentMonth) return days.length;
    const to = calledDaysCutoff(month, branchId);
    return days.filter((d) => d <= to).length;
  }
  /**
   * Süren ayda Gelir-gider'in saydığı son vardiya günü (inceleme bulgusu LM-4 2. tur, 2): maaş satırının gün oranıyla aynı
   * kaynak (prorationDays). Kasa raporları varsa son raporun günü; yoksa elle girilen açık gün kadar (ayın başından); ay
   * bilgisi yoksa hiç ("-00": maaş satırı gibi 0). "Tümü"de kişinin şubesinin ay bilgisi (varsa; branchDays gibi): raporu
   * geride kalan şubenin günleri öteki şubenin raporlarıyla sayılmaz
   */
  function calledDaysCutoff(month: string, branchId: string): string {
    const all = monthInfo.get(month);
    const info = (!ds.branchView ? all?.byBranch?.[branchId] : undefined) ?? all;
    const to = info?.kasa?.till.to;
    if (to) return to;
    return `${month}-${String(prorationDays(info)).padStart(2, "0")}`;
  }
  /**
   * Hesabıyla bağlı part-time kişinin, o ay maaş satırı olmayan bir şubedeki çalışma günleri (inceleme bulgusu LM-4 2. tur,
   * 1): başka şubedeki vardiya o şubenin satırına aittir; o şubede kişiye bağlı satır yoksa günler hiçbir yere girmez.
   * Uyarı içindir (personnel.ts parttime-other-branch), tutar değişmez. Yalnız seçili kapsamdaki vardiyalar görülür
   * ("Tümü"de hepsi). Hesabı olmayan ad (n:) şube başınadır: başka şubedeki aynı ad başka kişi sayılır
   */
  function strayPartTimeShifts(month: string): { staff: Staff; branchId: string; branchName: string; days: number }[] {
    const rowsOf = ds.staff.filter((x) => inRange(x, month));
    const linked = new Set(rowsOf.flatMap((x) => (staffShiftRef(x) ? [`${x.branchId ?? DEFAULT_BRANCH_ID}|${staffShiftRef(x)}`] : [])));
    const out: { staff: Staff; branchId: string; branchName: string; days: number }[] = [];
    const seen = new Set<string>();
    for (const x of rowsOf) {
      const ref = staffShiftRef(x);
      if (!ref?.startsWith("u:") || !isPartTime(staffAtMonth(x, month))) continue;
      for (const [key, days] of shiftDaysByKey) {
        const [branchId, r, m] = key.split("|");
        if (r !== ref || m !== month || linked.has(`${branchId}|${ref}`) || seen.has(`${branchId}|${ref}`)) continue;
        seen.add(`${branchId}|${ref}`);
        out.push({ staff: x, branchId, branchName: branchNameOf(branchId) ?? branchId, days: days.length });
      }
    }
    return out;
  }

  /**
   * Kişinin ayda AsilPOS'ta çalıştığı gün (LM-4b; src/lib/asilpos/personel.ts asilposWorkedDays): AsilPOS'un şubesinde, ayın
   * tamamı AsilPOS döneminde, ayın her sayılan günü çalışan listesini taşıyor ve kişinin kimliği en az bir günde geçiyorsa;
   * yoksa null. Süren ayda bugüne kadar gelen gün sonları (bilgi; Maaşlar gösterir)
   */
  function asilposDaysOf(x: Pick<Staff, "id" | "branchId">, month: string): number | null {
    return asilposWorkedDays(ds.asilposWorked, x, month);
  }
  /**
   * Yemek kartının AsilPOS günü: yalnız biten ayda asilposDaysOf; süren ve ileri ayda null (Ayarlar'daki gün). Süren ayın
   * aylık / standart rakamları (başa baş, sabit gider standardı, Maaşlar'ın "Size maliyeti") bugüne kadar gelen günle
   * küçülmesin. Gelir-gider, Maaşlar, dışa aktarım ve vergi bordrosu bunu okur
   */
  function asilposMealDaysOf(x: Pick<Staff, "id" | "branchId">, month: string): number | null {
    return month < currentMonth ? asilposDaysOf(x, month) : null;
  }
  /** Ay biliniyor ama kişinin kimliği ayın AsilPOS günlerinde hiç yok (src/lib/asilpos/personel.ts asilposWorkedUnseen) */
  function asilposUnseenOf(x: Pick<Staff, "id" | "branchId">, month: string): boolean {
    return asilposWorkedUnseen(ds.asilposWorked, x, month);
  }

  // ------------------------------------------------------------------ Sürüm 3: yasal bordro (EX1 PR 10)
  /** Bordronun saklı ayarları (hesap döneminin başı, SGK işveren payının elle değeri); yoksa varsayılan, nakit planı gibi */
  const payrollSettings = ds.payrollSettings ?? DEFAULT_PAYROLL_SETTINGS;
  const payrollPeriodMonth = payrollSettings.periodStart.slice(0, 7);
  const firstSalesCache = new Map<string, string | null>();
  /**
   * Şubenin ilk satış ayı (cirosu girilmiş ilk ay): işe başlama ayı boş kişinin yasal bordrosu buradan başlar (nakit planının
   * varsayımı, payroll.ts firstSalesMonth; burada kişinin şubesinin ayı). "Tümü"de şubenin ay bilgisi (byBranch; yoksa ayın
   * kendisi), şube seçiliyken şubenin ayları: iki görünüm aynı ayı bulur, Tümü = Σ şube. İşletme geneli ay (companyMonths)
   * bilerek kullanılmaz: şube seçiliyken Marina'nın rakamı Tuzla'nın satışına bağlanırdı (şube ayrımı,
   * tests/sube-ayrimi-db.test.ts). Ay bilgisi kırpılmış veri (Ayarlar önizlemesi, src/app/panel/ayarlar/impact.ts) şubelerin
   * ayını `ds.firstSalesMonths`'ta taşır
   */
  function firstSalesMonthOf(branchId: string | null | undefined): string | null {
    const id = branchId ?? DEFAULT_BRANCH_ID;
    if (ds.firstSalesMonths && id in ds.firstSalesMonths) return ds.firstSalesMonths[id];
    if (!firstSalesCache.has(id)) {
      const hit = [...ds.months]
        .sort((a, b) => a.month.localeCompare(b.month))
        .find((m) => ((ds.branchView || !m.byBranch ? m : m.byBranch[id])?.posRevenue ?? 0) > 0);
      firstSalesCache.set(id, hit?.month ?? null);
    }
    return firstSalesCache.get(id)!;
  }
  /** Kişinin yasal bordrosunun ilk ayı: işe başlama ayı, boşsa şubesinin ilk satış ayı, o da yoksa hesap döneminin başı */
  const legalStartOf = (x: Staff): string => x.startMonth ?? firstSalesMonthOf(x.branchId) ?? payrollPeriodMonth;
  /** Kümülatif matrahın başı: yılbaşı, hesap döneminin başı ve kişinin ilk ayından en geç olanı */
  const legalFromOf = (x: Staff, month: string): string => [`${month.slice(0, 4)}-01`, payrollPeriodMonth, legalStartOf(x)].reduce((a, b) => (a > b ? a : b));
  const legalCumCache = new Map<string, number>();
  /**
   * Sürüm 3 ayında tam zamanlı kişinin bordro bağlamı (staffCost › legal): yıl içinde önceki ayların kümülatif matrahı,
   * tam ay bordrolarıyla (gün oranı yok; kapalı ve sürüm 1/2 aylar dahil, onların Gelir-gider'i değişmez). Kümülatif
   * yılbaşında, hesap döneminin başında ve kişinin ilk ayında sıfırdan başlar; part-time ay matrahı artırmaz. Sürüm 1/2 ayda
   * ve part-time'da null
   */
  const staffRowById = new Map(ds.staff.map((r) => [r.id, r]));
  function legalInputOf(row: Staff, month: string): LegalSlipInput | null {
    // Ayın maaşı uygulanmış kopya gelebilir (personnelSummary): önceki ayların maaşı taban satırdan ve sürümlerden okunur
    const x = staffRowById.get(row.id) ?? row;
    if (!yasalBordro(month) || isPartTime(staffAtMonth(x, month))) return null;
    const key = `${x.id}|${month}`;
    let cumPrev = legalCumCache.get(key);
    if (cumPrev === undefined) {
      const prior: { month: string; net: number }[] = [];
      for (let m = legalFromOf(x, month); m < month; m = shiftMonth(m, 1)) {
        if (!inRange(x, m)) continue;
        const at = staffAtMonth(x, m);
        if (!isPartTime(at)) prior.push({ month: m, net: at.netSalary });
      }
      cumPrev = legalCumPrev(prior, month, payrollSettings.overrides);
      legalCumCache.set(key, cumPrev);
    }
    return { month, cumPrev, overrides: payrollSettings.overrides };
  }
  /**
   * Sürüm 3 ayında işe başlama ayı boş tam zamanlı kişiler (uyarı): yasal bordronun yıl içi matrahı şubesinin ilk satış
   * ayından sayıldı (varsayım). Yalnız varsayım ayın rakamını etkiliyorsa: ilk satış ayı yılbaşından ve hesap döneminin
   * başından sonraysa (örneğin ertesi yıl yılbaşı baskın: uyarı yok). Sürüm 1/2 ayda boş
   */
  function legalStartAssumed(month: string): Staff[] {
    if (!yasalBordro(month)) return [];
    return ds.staff.filter(
      (x) =>
        inRange(x, month) &&
        !x.startMonth &&
        !isPartTime(staffAtMonth(x, month)) &&
        legalStartOf(x) > [`${month.slice(0, 4)}-01`, payrollPeriodMonth].reduce((a, b) => (a > b ? a : b)),
    );
  }

  const personnelCache = new Map<string, PersonnelSummary>();
  /** O ayda çalışan personel, o ayın maaşıyla (part-time: Vardiya'da çağrıldığı günle; yemek kartı AsilPOS'un günüyle; sürüm 3'te tam zamanlı yasal bordrodan) */
  function personnelFor(month: string): PersonnelSummary {
    let p = personnelCache.get(month);
    if (!p) {
      p = personnelSummary(
        ds.staff,
        stOf(month),
        month,
        ds.staffVersions,
        (x) => calledDaysOf(x, month),
        (x) => asilposMealDaysOf(x, month),
        yasalBordro(month) ? (x) => legalInputOf(x, month) : undefined,
      );
      personnelCache.set(month, p);
    }
    return p;
  }

  /** Kalem şube seçiliyken işletme geneli mi (şubesi boş; Faz 5, sahibin kararı 4): şubenin kârına ve başabaşına girmez */
  const sharedInView = (f: Pick<FixedExpense, "branchId">) => Boolean(ds.branchView) && (f.branchId ?? null) === null;
  /**
   * İşletme geneli giderlerin tutarı gizli (şube ayrımı parça 6; İşletme geneli giderler alanı "Yalnız not" kipinde, tek
   * şube seçiliyken): bilgi satırı, bileşim ve standart sabit giderin işletme geneli kısmı yazılmaz. Şubenin kârı değişmez
   */
  const sharedHidden = Boolean(ds.branchView && ds.sharedCostsHidden);
  /**
   * O ayda şubenin hesabına giren sabit giderler: "Tümü"de hepsi, şube seçiliyken işletme geneli kalemler hariç
   * (Gelir-gider'in bölümleri gibi; başabaş, standart aylık sabit gider, Analiz ve Sabit giderler'in özeti bunlarla)
   */
  function fixedOwnInMonth(month: string): FixedExpense[] {
    return ds.branchView ? fixedInMonth(month).filter((f) => !sharedInView(f)) : fixedInMonth(month);
  }
  /**
   * Standart bir ayın sabit gider toplamı (personel dahil), o ayın kalemleri ve tutarlarıyla (standart aylık sabit gider).
   * Şube seçiliyken işletme geneli kalemler girmez (sahibin kararı 4, inceleme bulgusu 3): şubenin standart sabit giderli net
   * kârı ve başabaşı kârın temeliyle aynı kalemlerden; dışarıda kalan fixedStandardSharedFor
   */
  function fixedStandardTotalFor(month: string): number {
    return personnelFor(month).total + sum(fixedOwnInMonth(month).map((f) => fixedMonthly(f, st) + rentStopajMonthly(f, month)));
  }
  /**
   * Şube seçiliyken standart sabit gidere girmeyen işletme geneli kalemlerin toplamı (stopajıyla; bilgi). "Tümü"de ve
   * İşletme geneli giderler "Yalnız not" kipindeyken 0 (`sharedHidden`)
   */
  function fixedStandardSharedFor(month: string): number {
    if (sharedHidden) return 0;
    return sum(fixedInMonth(month).filter(sharedInView).map((f) => fixedMonthly(f, st) + rentStopajMonthly(f, month)));
  }

  /** Kalemin aylık kira stopajı (resmi brüt × kira stopajı oranı; resmi kirası yoksa 0): standart sabit gidere dahil */
  function rentStopajMonthly(f: FixedExpense, month: string): number {
    return rentStopajOf(f, month);
  }

  // Bugünkü değerler (listeler, başabaş, tahmin): bu ayın kalemleri ve tutarları
  const personnel = personnelFor(currentMonth);
  const activeFixed = fixedInMonth(currentMonth);
  const fixedStandardTotal = fixedStandardTotalFor(currentMonth);

  /** Sabit gider listesi: bütün kalemler (bitmiş ve başlamamış dahil), bugünkü tutar + geçmiş */
  const fixedList: FixedItemView[] = allFixed.map((f) => {
    const valueMonth = valueMonthFor(f, currentMonth);
    const cur = fixedAtMonth(f, valueMonth);
    const history = fixedHistory(f, fixedVersions.get(f.id));
    return {
      ...cur,
      active: f.startMonth === undefined && f.endMonth === undefined ? f.active : activeFromRange(f.endMonth, currentMonth),
      base: { period: f.period, amount: f.amount },
      history,
      monthly: fixedMonthly(cur, st),
      inRangeNow: inRange(f, currentMonth),
      status: rangeStatus(f, currentMonth),
      valueMonth,
      nextChange: history.find((h) => h.versionId !== null && h.fromMonth! > valueMonth) ?? null,
    };
  });

  /** Personel listesi: herkes (ayrılmış ve başlamamış dahil), bugünkü maaş + geçmiş */
  const staffList: StaffView[] = ds.staff.map((x) => {
    const valueMonth = valueMonthFor(x, currentMonth);
    const cur = staffAtMonth(x, valueMonth);
    const history = staffHistory(x, staffVersions.get(x.id));
    return {
      ...cur,
      active: x.startMonth === undefined && x.endMonth === undefined ? x.active : activeFromRange(x.endMonth, currentMonth),
      base: { netSalary: x.netSalary, extras: x.extras, mealCard: x.mealCard ?? false, dailyWage: x.dailyWage ?? 0 },
      history,
      cost: staffCost(
        cur,
        stOf(valueMonth),
        isPartTime(cur)
          ? { calledDays: calledDaysOf(cur, valueMonth), asilposDays: asilposMealDaysOf(cur, valueMonth) }
          : yasalBordro(valueMonth)
            ? { asilposDays: asilposMealDaysOf(cur, valueMonth), legal: legalInputOf(x, valueMonth) }
            : { asilposDays: asilposMealDaysOf(cur, valueMonth) },
      ),
      asilposDays: asilposDaysOf(cur, valueMonth),
      asilposUnseen: asilposUnseenOf(cur, valueMonth),
      inRangeNow: inRange(x, currentMonth),
      status: rangeStatus(x, currentMonth),
      valueMonth,
      nextChange: history.find((h) => h.versionId !== null && h.fromMonth! > valueMonth) ?? null,
    };
  });

  return {
    allFixed,
    fixedById,
    fixedAtMonth,
    staffAtMonth,
    fixedInMonth,
    calledDaysOf,
    strayPartTimeShifts,
    asilposDaysOf,
    asilposMealDaysOf,
    asilposUnseenOf,
    firstSalesMonthOf,
    legalInputOf,
    legalStartAssumed,
    personnelFor,
    sharedHidden,
    fixedOwnInMonth,
    fixedStandardTotalFor,
    fixedStandardSharedFor,
    rentStopajMonthly,
    personnel,
    activeFixed,
    fixedStandardTotal,
    fixedList,
    staffList,
  };
}
