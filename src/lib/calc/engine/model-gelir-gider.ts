// Modelin bölümü: ayın Gelir-gider hesabı (pnlMonth) ve "aynı gider iki kez" bulguları.

import { GOODS_PART, goodsPart, invoiceParts } from "../../invoice-split";
import { kurus, sumKurus } from "../../money";
import { COMMISSION_CATEGORY, MANUAL_PNL_ROWS } from "../../constants";
import { DEFAULT_BRANCH_ID } from "../../branches";
import { duplicateCellWarn, duplicateExpenses as findDuplicateExpenses, type DuplicateExpense } from "../duplicate-expense";
import { isRentStopajItem } from "../../fixed-expense-choices";
import { channelOf } from "../../commission/channels";
import { num, tl } from "../../format";
import { categoryName, isGoodsCategory } from "../../invoice-categories";
import type { FixedSection, Month } from "../types";
import { daysInMonth, normalizeSupplier, shiftMonth, sum } from "./yardimcilar";
import { inRange } from "./surumler";
import { pnlMotorMetin } from "./pnl-motor-metin";
import { isPartTime, type PersonnelSummary, personnelSummary } from "./personel";
import { fixedForMonth, officialRentGross, prorationDays, rentStopajTwinText, rentWithholdingRate, stopajKey } from "./sabit-giderler";
import {
  bankShareText,
  legalEstimatedText,
  legalStartAssumedText,
  MEAL_CARD_KEY,
  mealCardText,
  type MonthEndDays,
  PART_TIME_KEY,
  partTimeCountText,
  partTimeText,
  partTimeUnlinkedCountText,
  partTimeUnlinkedText,
  personnelExtraText,
  type PnlCell,
  type PnlMonthCalc,
  posCommissionText,
} from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { PosKomisyonuBolumu } from "./model-pos-komisyonu";
import type { SiteSatislariBolumu } from "./model-site-satislari";
import type { SatislarBolumu } from "./model-satislar";
import type { PersonelSabitBolumu } from "./model-personel-sabit";
import type { HarcamalarBolumu } from "./model-harcamalar";
import type { MalMaliyetiBolumu } from "./model-mal-maliyeti";
import type { CiroKdvBolumu } from "./model-ciro-kdv";

const soz = pnlMotorMetin.tr;

/** Ay sonu görünümünün önbellek anahtarı: ayrı (`${ay}|son`), günleriyle (farklı günle çağrı eski sonucu almasın) */
function monthEndCacheKey(month: string, end: MonthEndDays): string {
  const byBranch = Object.entries(end.byBranch ?? {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, d]) => `${id}=${d}`)
    .join(",");
  return `${month}|son|${end.openDays}|${byBranch}`;
}

export type GelirGiderBolumu = ReturnType<typeof gelirGiderBolumu>;

/**
 * Ayın Gelir-gider hesabı. pnlCache'i ve duplicateCache'i yalnız pnlMonth yazar; duplicateExpenses bulguları okumadan önce
 * pnlMonth'u çağırır. `personal`: hücre metinleri kişi kişi (ModelOptions.personal)
 */
export function gelirGiderBolumu(
  { st, stOf, tekKurus, yasalBordro }: AyKurallari,
  { ds, monthInfo, companyInfo, currentMonth, pnlByMonth, pnlNotes, firstDataMonth, companyFirstDataMonth }: TemelBolumu,
  { bankShareOf, posCommission, kartsizAyPos, branchNameOf }: PosKomisyonuBolumu,
  { siteRevenueOf }: SiteSatislariBolumu,
  { monthSales }: SatislarBolumu,
  {
    allFixed,
    fixedAtMonth,
    calledDaysOf,
    asilposMealDaysOf,
    legalInputOf,
    legalStartAssumed,
    personnelFor,
    sharedHidden,
  }: PersonelSabitBolumu,
  {
    invoiceNet,
    invoiceCats,
    invoicesByMonth,
    expenseCats,
    expenseOwnByMonth,
    expenseSharedByMonth,
    expenseByBranch,
    expenseEntriesByMonth,
    invoiceCategoryMappable,
    expenseAmounts,
  }: HarcamalarBolumu,
  { closingStock, stockFlow }: MalMaliyetiBolumu,
  { posNet, iadeOf }: CiroKdvBolumu,
  personal: boolean,
) {
  // --- Gelir-gider (aylık) ---------------------------------------------------
  const pnlCache = new Map<string, PnlMonthCalc>();

  /** Ayın "aynı gider iki kez" bulguları (pnlMonth hesaplar; duplicateExpenses okur) */
  const duplicateCache = new Map<string, DuplicateExpense[]>();
  /**
   * Ay sonu görünümünün personeli (docs/planlar/ay-sonu-tahmini.md §6.1, §6.3): part-time Vardiya planındaki ayın bütün
   * günleriyle (`planned`); yemek kartının günü Gelir-gider'deki gibi. Biten ayda personnelFor(ay) ile aynı tutarlar
   */
  function personnelEndFor(month: string): PersonnelSummary {
    return personnelSummary(
      ds.staff,
      st,
      month,
      ds.staffVersions,
      (x) => calledDaysOf(x, month, { planned: true }),
      (x) => asilposMealDaysOf(x, month),
      yasalBordro(month) ? (x) => legalInputOf(x, month) : undefined,
    );
  }
  /**
   * Ayın Gelir-gider hesabı. `monthEnd` verilince ayın ay sonu görünümü (docs/planlar/ay-sonu-tahmini.md §6.1): aylık
   * kalemler, maaş ve stopaj ay bitmiş gibi (kasa kaynaklı ayda ilk raporun gününden ay sonuna, elle ayda tahmini açık
   * günle), günlük kalem tahmini açık günle, part-time Vardiya planının bütün günleriyle; ciro, mal maliyeti, komisyon,
   * harcama, fatura ve elle hücreler bugüne kadarki. Ayrı önbellekte durur; "aynı gider iki kez" bulgularını yazmaz.
   * `monthEnd` verilmeyen çağrı bugünkü hesabın aynısıdır
   */
  function pnlMonth(month: string, opts?: { monthEnd?: MonthEndDays }): PnlMonthCalc {
    const monthEnd = opts?.monthEnd;
    const cacheKey = monthEnd ? monthEndCacheKey(month, monthEnd) : month;
    let pm = pnlCache.get(cacheKey);
    if (pm) return pm;
    const info = monthInfo.get(month);
    const overrides = pnlByMonth.get(month) ?? new Map<string, number>();
    const notes = pnlNotes.get(month);
    const noteOf = (key: string) => notes?.get(key) ?? null;
    const dim = daysInMonth(month);
    const openDays = monthEnd ? monthEnd.openDays : (info?.openDays ?? 0);
    // Aylık kalemler ve personel bu günle (kasa raporlarından gelen ayda takvim günü; biten ayda ayın sonuna kadar;
    // prorationDays). Ay sonu görünümü ayı bitmiş sayar, oranlamanın açık günü tahminidir (ay bilgisi yoksa yalnız o)
    const closedMonth = monthEnd ? true : month < currentMonth;
    const prorationInfo: Month | undefined = monthEnd
      ? info
        ? { ...info, openDays: monthEnd.openDays }
        : { month, openDays: monthEnd.openDays, posRevenue: null, discounts: 0, offRevenue: 0, note: null }
      : info;
    const days = prorationDays(prorationInfo, closedMonth);
    const ratio = days / dim;
    // "Tümü": şubeye bağlı kişi ve kalem kendi şubesinin günüyle (şubenin açılış ayında açılış gününden; şube görünümüyle
    // aynı, Tümü şubelerin toplamı). İşletme geneli kalem ve o ay bilgisi olmayan şube işletmenin günüyle. Ay sonu
    // görünümünde şubenin tahmini açık günüyle (verilmişse)
    const branchDays = (branchId: string | null | undefined): { days: number; open: number } => {
      const own = !ds.branchView && branchId ? info?.byBranch?.[branchId] : undefined;
      if (!own) return { days, open: openDays };
      const endOpen = monthEnd && branchId ? monthEnd.byBranch?.[branchId] : undefined;
      const b = endOpen === undefined ? own : { ...own, openDays: endOpen };
      return { days: prorationDays(b, closedMonth), open: b.openDays ?? 0 };
    };
    // İşletme geneli kalemin günü (Faz 5): "Tümü"de işletmenin günü; şube seçiliyken de işletmenin (Dataset.companyMonths,
    // "Tümü"nün ay bilgisi): bilgi satırı Tümü'nün saydığı tutarı gösterir. Verilmemişse (test, eski çağıran) şubenin günü
    const companyDays = (): { days: number; open: number } => {
      if (!ds.branchView || !ds.companyMonths) return { days, open: openDays };
      const c = companyInfo.get(month);
      return c ? { days: prorationDays(c, closedMonth), open: c.openDays ?? 0 } : { days, open: openDays };
    };
    // Sürüm 2 (tek kuruş politikası, tekKurus): hesaplanan her hücre çıkışta kuruşa yuvarlanır, elle girilen değer girildiği
    // gibi kalır; bölüm ve ay toplamları yuvarlanmış hücrelerden tamsayı kuruşta alınır. Ara değerler (stok akışı, oranlar)
    // ham kalır: yuvarlama yalnız bu çıktıda. Sürüm 1 ay bugünkü ham yoldan geçer
    const tek = tekKurus(month);
    const out = (v: number): number => (tek ? kurus(v) : v);
    const cells = new Map<string, PnlCell>();
    const auto = (key: string, computedRaw: number) => {
      const computed = out(computedRaw);
      const ov = overrides.get(key);
      const cell: PnlCell =
        ov !== undefined
          ? { value: ov, computed, overridden: true, note: noteOf(key) }
          : { value: computed, computed, overridden: false, note: null };
      cells.set(key, cell);
      return cell.value as number;
    };
    const manual = (key: string) => {
      const v = overrides.get(key) ?? 0;
      cells.set(key, { value: overrides.has(key) ? v : null, computed: null, overridden: overrides.has(key), note: noteOf(key) });
      return v;
    };

    // Mal alışları (fatura → tedarikçi)
    const invs = invoicesByMonth.get(month) ?? [];
    const bySupplier = new Map<string, number>();
    // Kalem kalem: mal kategorisindeki faturanın tamamı, öbürlerinde hammaddeye bağlı kalemlerin payı
    for (const inv of invs) {
      const g = goodsPart(invoiceCats, inv);
      if (!g && !isGoodsCategory(invoiceCats, inv.category)) continue;
      const s = normalizeSupplier(inv.supplier);
      bySupplier.set(s, (bySupplier.get(s) ?? 0) + g);
    }
    let purchases = 0;
    const purchaseParts: number[] = [];
    for (const [s, raw] of bySupplier) {
      const v = out(raw);
      cells.set(`purchase:${s}`, { value: v, computed: v, overridden: false });
      purchases += v;
      purchaseParts.push(v);
    }
    const otherGoods = manual("manual:diger_mal");
    purchases += otherGoods;
    purchaseParts.push(otherGoods);
    // Aylık harcamalar: mal kategorileri mal alımına (devir hesabından önce), ötekiler aşağıda bölümlerine
    const exp = expenseAmounts(month).filter((x) => x.total || x.cat.active);
    for (const x of exp) {
      if (x.cat.section !== "mal") continue;
      const total = out(x.total);
      cells.set(`expense:${x.cat.id}`, { value: total, computed: total, overridden: false });
      purchases += total;
      purchaseParts.push(total);
    }
    if (tek) purchases = sumKurus(purchaseParts);

    // Devirler: stok akışından (sayım, sayım aralığına dağıtılmış ya da reçeteye göre tahmini devir; stockFlow). Vergi
    // yalnız sayımı kullanır: countOpening / countClosing eski kuraldır (sayım ya da 0)
    const flow = stockFlow(month);
    const prevCount = closingStock(shiftMonth(month, -1)).value;
    const cl = closingStock(month);
    let opening: number;
    let closing: number;
    let cogs: number;
    if (ds.branchView) {
      // Şube görünümü: devir işletmenindir, şubenin maliyeti reçeteden (stockFlow); alınan mal bilgi olarak kalır
      const shared = soz.subeSeciliDevir(ds.branchView.name);
      cells.set("stock:opening", { value: null, computed: null, overridden: false, info: shared });
      cells.set("stock:closing", { value: null, computed: null, overridden: false, info: shared });
      const purchasedInfo = ds.sharedCostsHidden
        ? soz.bilgiSubeFaturalari
        : soz.bilgiSubeVeGenelFaturalar;
      cells.set("stock:purchased", { value: purchases, computed: purchases, overridden: false, info: purchasedInfo });
      opening = 0;
      closing = 0;
      cogs = out(flow.cogs);
    } else {
      opening = auto("stock:opening", overrides.has("stock:opening") ? prevCount : flow.opening);
      cells.set("stock:purchased", { value: purchases, computed: purchases, overridden: false });
      // Devreden mal: elle yazılan olduğu gibi, hesaplanan sürüm 2'de kuruşa (stok akışının kendisi ham: flow)
      const closingValue = cl.overridden ? flow.closing : out(flow.closing);
      const closingCell: PnlCell = { value: closingValue, computed: cl.overridden ? out(cl.computed) : closingValue, overridden: cl.overridden, note: cl.overridden ? noteOf("stock:closing") : null };
      if (flow.estimatedClosing) closingCell.info = soz.tahminiDevir;
      if (flow.method) closingCell.tag = flow.estimatedClosing ? "tahmini" : "sayım";
      cells.set("stock:closing", closingCell);
      closing = closingValue;
      cogs = tek ? sumKurus([opening, purchases, -closing]) : opening + purchases - closing;
    }
    const countOpening = overrides.get("stock:opening") ?? prevCount;

    // Personel, faturalar, kira, genel
    const sections: Record<FixedSection | "komisyon", number> = { personel: 0, faturalar: 0, kira: 0, genel: 0, komisyon: 0 };
    // Bölüme yazılan her tutar (sürüm 2'de bölüm toplamı bunlardan tamsayı kuruşta alınır; sürüm 1'de ham toplam)
    const sectionParts: Record<FixedSection | "komisyon", number[]> = { personel: [], faturalar: [], kira: [], genel: [], komisyon: [] };
    const addSection = (section: FixedSection | "komisyon", amount: number) => {
      sections[section] += amount;
      sectionParts[section].push(amount);
    };
    // Personel: o ay çalışanlar, o ayın maaşıyla (elle girilen bordro tutarı her zaman geçerli). Ay sonu görünümünde
    // part-time Vardiya planının bütün günleriyle (personnelEndFor)
    const pers = monthEnd ? personnelEndFor(month) : personnelFor(month);
    // Tam zamanlı kişinin oranı şubesinin günüyle; şubelerin günü farklıysa (bir şubenin açılış ayı) parçalar kişi kişi
    // oranlanır. Part-time (Faz 5) oranlanmaz: çağrıldığı gün zaten o ayın (bugüne kadarki) günüdür
    const fullRows = pers.rows.filter((r) => !isPartTime(r.staff));
    const partRows = pers.rows.filter((r) => isPartTime(r.staff));
    const rowRatio = (r: PersonnelSummary["rows"][number]) => branchDays(r.staff.branchId).days / dim;
    const mixed = fullRows.some((r) => Math.abs(rowRatio(r) - ratio) > 1e-9);
    const scaled = mixed
      ? {
          net: sum(fullRows.map((r) => r.staff.netSalary * rowRatio(r))),
          total: sum(fullRows.map((r) => r.total * rowRatio(r))),
          deductions: sum(fullRows.map((r) => r.deductions * rowRatio(r))),
          employerSgk: sum(fullRows.map((r) => r.employerSgk * rowRatio(r))),
          employerUnemployment: sum(fullRows.map((r) => r.employerUnemployment * rowRatio(r))),
          extras: sum(fullRows.map((r) => r.staff.extras * rowRatio(r))),
          mealCard: sum(fullRows.map((r) => r.mealCard * rowRatio(r))),
        }
      : null;
    const fullTotal = pers.total - pers.partTime.total;
    addSection("personel", auto("personnel:net", scaled ? scaled.net : pers.net * ratio));
    // Maliyet − net: çalışanların SGK + işsizlik kesintisi, işveren payları ve yemek / yol / prim ekleri (denetim E-44;
    // yalnız işveren payı değil). Yemek kartı kendi alt satırında (Faz 5). Hücre bu ayın bileşimini taşır
    addSection("personel", auto("personnel:employer", scaled ? scaled.total - scaled.net - scaled.mealCard : (fullTotal - pers.net - pers.mealCard) * ratio));
    const legalMonth = fullRows.some((r) => r.legal);
    cells.get("personnel:employer")!.info = scaled
      ? soz.herKisiKendiSubesinin(personnelExtraText(scaled, 1, dim, dim, legalMonth))
      : personnelExtraText(pers, ratio, days, dim, legalMonth);
    // Sürüm 3: işe başlama ayı boş kişinin yıl içi matrahı varsayımla; yılın bordro değerleri açıklanmadıysa son bilinen
    // yılın değerleriyle (tutar hesaplandı, uyarı yalnız söyler)
    const assumed = legalStartAssumed(month);
    const legalWarn = [
      ...(fullRows.some((r) => r.legal?.estimated) ? [legalEstimatedText(month)] : []),
      ...(assumed.length ? [legalStartAssumedText(assumed, personal)] : []),
    ];
    if (legalWarn.length) cells.get("personnel:employer")!.warn = legalWarn.join(" ");
    // Yemek kartı (Faz 5): işaretli kişilerin günlük tutar × günü, brütleştirilmez; tam zamanlıda maaş gibi gün oranıyla,
    // part-time'da çağrıldığı günle. Kimsede yoksa (ve elle yazılmamışsa) hücre yok: tablo bu satırı göstermez, yemek kartı kullanmayan kurulumun görünümü değişmez
    // AsilPOS'ta çalıştığı günle sayılan yemek kartı (LM-4b; yalnız biten ay) gerçek gündür: gün oranıyla bir daha
    // oranlanmaz. Süren ayda yemek kartı Ayarlar'daki günle, maaş gibi oranlanır
    const mealAll = pers.mealCard + pers.partTime.mealCard;
    if (mealAll > 0 || overrides.has(MEAL_CARD_KEY)) {
      const fullMeal = scaled
        ? sum(fullRows.map((r) => (r.asilposDays !== null ? r.mealCard : r.mealCard * rowRatio(r))))
        : (pers.mealCard - pers.mealCardAsilpos) * ratio + pers.mealCardAsilpos;
      addSection("personel", auto(MEAL_CARD_KEY, fullMeal + pers.partTime.mealCard));
      cells.get(MEAL_CARD_KEY)!.info =
        mealCardText(pers.rows, stOf(month), scaled || pers.mealCard === pers.mealCardAsilpos ? 1 : ratio, days, dim, { names: personal }) +
        (scaled ? soz.tamZamanlilarKendiSubesinin : "");
    }
    // Part-time (Faz 5): günlük ücret × çağrıldığı gün + ek ödeme; gün oranı yok. Bağlantısız kişi uyarılır (tahmin yok).
    // Kişi kişi döküm yalnız maaşı görene (ModelOptions.personal); öteki rolde kişi sayısı
    if (partRows.length || overrides.has(PART_TIME_KEY)) {
      addSection("personel", auto(PART_TIME_KEY, pers.partTime.wages + pers.partTime.extras));
      const cell = cells.get(PART_TIME_KEY)!;
      cell.info = personal ? partTimeText(partRows) : partTimeCountText(partRows);
      if (pers.partTime.unlinked.length) {
        cell.warn = personal ? partTimeUnlinkedText(pers.partTime.unlinked) : partTimeUnlinkedCountText(pers.partTime.unlinked.length);
      }
    }
    // Şubeye yazılan giderler (Tümü'nün şube kırılımı): personel kişinin şubesine, tam zamanlı kendi şubesinin günüyle
    const byBranch: Record<string, number> = {};
    const toBranch = (branchId: string | null | undefined, amount: number) => {
      if (branchId && amount) byBranch[branchId] = (byBranch[branchId] ?? 0) + amount;
    };
    for (const r of pers.rows) toBranch(r.staff.branchId ?? DEFAULT_BRANCH_ID, isPartTime(r.staff) ? r.total : r.total * rowRatio(r));
    // Sabit giderler: aralıktaki kalemler o ayın tutarıyla. Aralık dışındaki (ya da silinmiş) kalemin
    // elle girilmiş tutarı yine de sayılır; böylece dondurulmuş geçmiş ay kaybolmaz.
    // "Açık güne göre oranla" kapalı kalem (kira varsayılanı) biten ayda tam ay; süren ayda bugüne kadarki pay (ciroyla
    // aynı dönem). Resmi kirası olan kalemin stopajı ayrı satır: resmi brüt × kira stopajı oranı, kiranın gün payıyla
    // Tam ay yalnız kafenin verisi olan aylarda (ilk veri ayından önce, başlangıç ayı yazılmamış kalem 0 kalır)
    const fullDays = closedMonth && firstDataMonth !== null && month >= firstDataMonth ? dim : days;
    // İşletme geneli tam ay kalem (Faz 5): şube seçiliyken de işletmenin günüyle ve ilk veri ayıyla (bilgi satırı Tümü'nün
    // saydığı tutar; süren ayda işletmenin günü, şubenin verisinden önceki kapanmış ayda tam ay)
    const sharedFullDays = closedMonth && companyFirstDataMonth !== null && month >= companyFirstDataMonth ? dim : companyDays().days;
    const rentRate = rentWithholdingRate(month);
    const officialRent: PnlMonthCalc["officialRent"] = [];
    // İşletme geneli (Faz 5, sahibin kararı 4): şubesi boş sabit gider ve stopajı, silinmiş kalemin elle girişi, elle
    // hücreler, şubesi boş harcama ve harcamaya bağlı faturalar, komisyon faturaları. "Tümü"de bölümlerinde bir kez
    // sayılır; tek şube seçiliyken şubenin kârına girmez, "İşletme geneli payı (bilgi)" satırında toplamı görünür
    // (bölüştürme değil, işletmenin tamamı; işletmenin günüyle oranlanır: companyDays)
    const sharedParts: PnlMonthCalc["shared"]["parts"] = [];
    const sharedKeys = new Set<string>();
    /** Tutarı bölümüne (Tümü ya da şubenin kendi kalemi) ya da şube görünümünde işletme geneli payına yazar */
    const book = (section: FixedSection | "komisyon", key: string, label: string, amount: number, sharedItem: boolean, branchId?: string | null) => {
      if (sharedItem) {
        sharedKeys.add(key);
        if (amount) sharedParts.push({ key, label, amount });
        if (ds.branchView) return;
      } else toBranch(branchId, amount);
      addSection(section, amount);
    };
    for (const fe of allFixed) {
      const key = `fixed:${fe.id}`;
      const sKey = stopajKey(fe.id);
      const sharedItem = (fe.branchId ?? null) === null;
      if (inRange(fe, month)) {
        const own = sharedItem ? companyDays() : branchDays(fe.branchId);
        const d = fe.prorate === false ? (sharedItem ? sharedFullDays : fullDays) : own.days;
        book(fe.section, key, fe.name, auto(key, fixedForMonth(fixedAtMonth(fe, month), st, own.open, dim, d)), sharedItem, fe.branchId);
        if (fe.prorate === false && d !== own.days) cells.get(key)!.info = soz.tamAy;
        const gross = officialRentGross(fe, rentRate);
        if (gross !== null) {
          const share = dim ? d / dim : 0;
          const stopaj = auto(sKey, gross * rentRate * share);
          book(fe.section, sKey, soz.giderStopaji(fe.name), stopaj, sharedItem, fe.branchId);
          cells.get(sKey)!.info = soz.stopajHesabi(tl(gross), fe.officialBasis === "net" ? ` (net ${tl(fe.officialAmount ?? 0)} ÷ ${num(1 - rentRate, 2)})` : "", num(rentRate * 100), share < 1 ? soz.gunPayi(d, dim) : "");
          // Tek kaynak (Faz 5): stopaj resmi kiradan bu satırda; ayrıca girilmiş bir kira stopajı kalemi de sayılıyorsa
          // aynı stopaj iki kez girer. Tutar değişmez, hücre uyarır (Genel bakış da). Kalem kartta "Kira stopajı kalemi"
          // seçilir, seçilmemişse adından ("Kira stopajı"; DP7, src/lib/fixed-expense-choices.ts)
          const twin = allFixed.find((x) => x.id !== fe.id && inRange(x, month) && isRentStopajItem(x));
          if (twin) cells.get(sKey)!.warn = rentStopajTwinText(twin.name);
          officialRent.push({ id: fe.id, gross: gross * share, stopaj });
        }
      } else {
        const ov = overrides.get(key);
        cells.set(key, { value: ov ?? null, computed: null, overridden: ov !== undefined, note: ov !== undefined ? noteOf(key) : null, outOfRange: true });
        if (ov !== undefined) book(fe.section, key, fe.name, ov, sharedItem, fe.branchId);
        const sov = overrides.get(sKey);
        if (sov !== undefined) {
          cells.set(sKey, { value: sov, computed: null, overridden: true, note: noteOf(sKey), outOfRange: true });
          book(fe.section, sKey, soz.giderStopaji(fe.name), sov, sharedItem, fe.branchId);
        }
      }
    }
    for (const [key, ov] of overrides) {
      // Kalemi silinmiş ya da resmi kirası kaldırılmış stopajın elle girişi: kira bölümünde sayılır
      // (işletme geneli: kalemi yok, şubesi bilinmez)
      if (key.startsWith("stopaj:") && !cells.has(key)) {
        cells.set(key, { value: ov, computed: null, overridden: true, note: noteOf(key), outOfRange: true });
        book("kira", key, soz.stopajSilinmisKalem, ov, true);
        continue;
      }
      if (!key.startsWith("fixed:") || cells.has(key)) continue;
      // Kalemi silinmiş eski bir elle giriş: İşletme genel giderlerinde sayılır (işletme geneli)
      cells.set(key, { value: ov, computed: null, overridden: true, note: noteOf(key), outOfRange: true });
      book("genel", key, soz.silinmisGiderNo(key.slice(6)), ov, true);
    }
    // Elle yazılan hücreler (su, doğalgaz, harici…): pnl_entries şubesizdir, işletme geneli
    for (const row of MANUAL_PNL_ROWS) {
      if (row.section === "mal") continue;
      book(row.section, row.key, row.label, manual(row.key), true);
    }
    // Harcamalar: şubesi boş kayıtlar ve kategoriye bağlı faturalar işletme geneli; şube seçiliyken hücre şubenin kendi
    // kayıtlarıdır
    for (const x of exp) {
      if (x.cat.section === "mal") continue;
      const key = `expense:${x.cat.id}`;
      // Şube seçiliyken: şubenin kendi kayıtları ve şubenin faturaları; işletme geneli faturalar bilgi satırında
      const own = out(ds.branchView ? (expenseOwnByMonth.get(month)?.get(x.cat.id) ?? 0) + x.invoicesOwn : x.total);
      cells.set(key, { value: own, computed: own, overridden: false });
      addSection(x.cat.section, own);
      for (const [b, v] of expenseByBranch.get(`${month}|${x.cat.id}`) ?? []) toBranch(b, v);
      for (const [b, v] of x.invoicesByBranch) toBranch(b, v);
      const sharedPart = (expenseSharedByMonth.get(month)?.get(x.cat.id) ?? 0) + x.invoicesShared;
      if (sharedPart) sharedParts.push({ key, label: x.cat.name, amount: sharedPart });
    }
    // Aynı gider iki kez (23 Kasım 2026; duplicate-expense.ts): bu ay sayılan sabit gider kalemi aynı adla bir faturada
    // (Gelir-gider'e giren), harcamada ya da elle yazılmış hücrede de varsa hücrede işaret; Genel bakış'ta uyarı (alerts).
    // Tutar değişmez
    const catById = new Map(expenseCats.map((c) => [c.id, c]));
    const linkedInvoiceCats = new Set(expenseCats.filter((c) => invoiceCategoryMappable(c.invoiceCategory)).map((c) => c.invoiceCategory!));
    const duplicates = findDuplicateExpenses({
      fixed: allFixed.map((fe) => ({ id: fe.id, name: fe.name, amount: cells.get(`fixed:${fe.id}`)?.value ?? 0, branchId: fe.branchId ?? null })),
      // Kalem kalem: faturanın Gelir-gider'e giren her payı (mal alışı, bağlı harcama kategorisi, komisyon); kategori
      // görünen adıyla (karşılaştırılan sabit giderin adıdır)
      invoices: invs.flatMap((i) =>
        [...invoiceParts(invoiceCats, i)]
          .filter(([k]) => k === GOODS_PART || k === COMMISSION_CATEGORY || linkedInvoiceCats.has(k))
          .map(([k, amount]) => ({ supplier: i.supplier, category: categoryName(invoiceCats, k === GOODS_PART ? i.category : k), amount })),
      ),
      expenses: (expenseEntriesByMonth.get(month) ?? []).map((e) => ({
        label: catById.get(e.categoryId)?.name ?? "Harcama",
        description: e.description,
        amount: e.amount,
        branchId: e.branchId ?? null,
      })),
      manual: MANUAL_PNL_ROWS.map((r) => ({ label: r.label, key: r.key, amount: overrides.get(r.key) ?? 0 })),
    });
    for (const d of duplicates) {
      const cell = cells.get(`fixed:${d.fixedId}`);
      if (cell) cell.warn = duplicateCellWarn(d);
    }
    // Ay sonu görünümünün tutarları ayın bulgularını değiştirmez (duplicateExpenses Gelir-gider'in hesabını okur)
    if (!monthEnd) duplicateCache.set(month, duplicates);

    // Komisyonlar. Banka POS komisyonu yalnız banka kartı payıyla (yemek kartınınki aşağıda kendi faturalarıyla; E-43)
    const revenue = info?.posRevenue ?? null;
    const bank = bankShareOf(month);
    // Kasa kartı olan ayda Σ şube (kart × şubenin oranı), Satışlar'la aynı (posCommission); yoksa kartsız ay formülü. İkisi de
    // "Tümü"de şube şube: Tümü şube görünümlerinin toplamıdır
    const pos = posCommission(month);
    addSection("komisyon", auto("commission:pos", pos ? pos.amount : kartsizAyPos(month)));
    const commBySupplier = new Map<string, number>();
    const commInvs = invs.filter((i) => i.category === COMMISSION_CATEGORY);
    for (const inv of commInvs) {
      const s = normalizeSupplier(inv.supplier);
      commBySupplier.set(s, (commBySupplier.get(s) ?? 0) + invoiceNet(inv));
    }
    for (const [s, raw] of commBySupplier) {
      const v = out(raw);
      cells.set(`commission:${s}`, { value: v, computed: v, overridden: false });
      // Komisyon faturaları şubeye bölünmez (işletme geneli)
      book("komisyon", `commission:${s}`, soz.komisyonu(s), v, true);
    }
    const posCell = cells.get("commission:pos")!;
    posCell.info = pos ? posCommissionText(pos, branchNameOf) : bankShareText(bank);
    // Kanalı bulunamayan Komisyon faturası (yemek kartı ya da platform değil): bankanın POS komisyonu faturasıysa tahmin
    // onu ikinci kez sayar. Elle yazılmış hücrede sahip karar vermiştir, uyarı yok (sahibe soru 9; docs/KOMISYON.md).
    // Kanal Komisyon & hakediş'teki gibi tedarikçi kartının adları ve diğer adlarıyla da aranır (channelNames)
    const unknown = [...new Set(commInvs.filter((i) => !channelOf(i.channelNames ?? [i.supplier])).map((i) => normalizeSupplier(i.supplier)))];
    if (unknown.length && !posCell.overridden && posCell.value) {
      posCell.warn = soz.kanalsizKomisyonFaturasi(unknown.join(", "));
    }

    // Sürüm 2: bölüm toplamı = hücrelerin toplamı, gider toplamı = devir maliyeti + bölümler; hepsi tamsayı kuruşta
    if (tek) for (const k of Object.keys(sections) as (keyof typeof sections)[]) sections[k] = sumKurus(sectionParts[k]);
    const expenses = tek
      ? sumKurus([cogs, sections.personel, sections.faturalar, sections.kira, sections.genel, sections.komisyon])
      : cogs + sections.personel + sections.faturalar + sections.kira + sections.genel + sections.komisyon;
    // Kasadan geçen hizmet satışı (karaoke odası) %20, ürünler %10: ayın satış listesindeki HİZMET satırları kadarı
    // hizmet KDV oranıyla ayrılır (ay cirosundan büyük olamaz); satış listesi yüklenmemiş ayda bütün ciro satış KDV'siyle.
    // AsilPOS'un şubesinin günleri gün gün (posNet): AsilPOS gününün KDV'si kendi dökümünden, ay günlerin toplamı
    const serviceRevenue = revenue === null ? 0 : Math.min(Math.max(revenue, 0), monthSales(month).serviceRevenue);
    const posAy = posNet(month);
    const revenueNet = posAy?.net ?? null;
    // Önceki gün iadeleri (PN05): KDV hariç ciroda zaten düşülmüş (posNet); ay hesabına bilgi olarak, yalnız iadeli ayda
    const iade = posAy?.iade ?? iadeOf(month);
    // Online satış: ModPOS cirosuna dokunmadan ayrı gelir satırları (KDV hariç); çekilmemiş ayda hücre yok (boş)
    const siteRaw = siteRevenueOf(month);
    // Sürüm 2: online gelir satırları kuruş, toplamı tamsayı kuruşta (online ara hesabı siteRevenueOf'tan, ham)
    const site = siteRaw && tek ? { ...siteRaw, cafe: kurus(siteRaw.cafe), shop: kurus(siteRaw.shop), karaoke: kurus(siteRaw.karaoke), total: sumKurus([siteRaw.cafe, siteRaw.shop, siteRaw.karaoke]) } : siteRaw;
    if (site) {
      for (const k of ["cafe", "shop", "karaoke"] as const) cells.set(`site:${k}`, { value: site[k], computed: site[k], overridden: false });
    }
    const revenueTotalNet = revenueNet === null && !site ? null : tek ? sumKurus([revenueNet ?? 0, site?.total ?? 0]) : (revenueNet ?? 0) + (site?.total ?? 0);
    pm = {
      month,
      info,
      openDays,
      prorationDays: days,
      dim,
      ratio,
      cells,
      purchases,
      opening,
      closing,
      cogs,
      cogsMethod: flow.method,
      cogsInfo: flow.info,
      countOpening,
      countClosing: cl.value,
      officialRent,
      sections,
      // İşletme geneli giderler alanı "Yalnız not" kipinde (şube ayrımı parça 6): tutar ve bileşim yazılmaz, yalnız not
      shared: sharedHidden
        ? { total: 0, parts: [], keys: sharedKeys, hidden: true }
        : { total: tek ? sumKurus(sharedParts.map((x) => x.amount)) : sum(sharedParts.map((x) => x.amount)), parts: sharedParts, keys: sharedKeys },
      byBranch,
      expenses,
      revenue,
      serviceRevenue,
      revenueNet,
      ...(iade ? { iade } : {}),
      site,
      revenueTotalNet,
      profit: tek ? sumKurus([revenueTotalNet ?? 0, -expenses]) : (revenueTotalNet ?? 0) - expenses,
    };
    pnlCache.set(cacheKey, pm);
    return pm;
  }

  /** Ayın "aynı gider iki kez" bulguları (pnlMonth'un hesabından; duplicate-expense.ts) */
  function duplicateExpenses(month: string): DuplicateExpense[] {
    pnlMonth(month);
    return duplicateCache.get(month) ?? [];
  }

  return { duplicateExpenses, pnlMonth };
}
