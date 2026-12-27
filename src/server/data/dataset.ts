import "server-only";

import { and, asc, eq, gte, inArray, or } from "drizzle-orm";

import { channelNameResolver } from "@/app/panel/tedarikciler/logic";
import { CALENDAR_GROUP } from "@/lib/branch-settings/groups";
import { ALL_BRANCHES, branchPnlEntry, DEFAULT_BRANCH_ID, DEFAULT_POS_RATE, kapsamKasalari, monthWriteLock, yabanciParaKapsami, tumuDisindakiSubeIdleri, type BranchScope, tumuMu, kapsamIcerir, ONLINE_BRANCH_ID } from "@/lib/branches";
import { parsePayrollSettings, PAYROLL_SETTINGS_KEY } from "@/lib/bordro/settings";
import { TILL_RECENT_DAYS } from "@/lib/calc/ay-sonu";
import { activeFromRange, createModel, currentMonthTR, type ModelOptions } from "@/lib/calc/engine";
import { defaultMonthOf } from "@/lib/calc/insights";
import { posMatchKey } from "@/lib/calc/pos-paste";
import type { Dataset, SalesLine, Settings } from "@/lib/calc/types";
import { isReportRow, pendingLateDays, resolveBranchMonths, resolveMonths, tillMonths, tillOpenedOn, type MonthEntry, type TillRow } from "@/lib/cash-month";
import { businessDate } from "@/lib/cash-report";
import { raporBaslangici } from "@/lib/kasa-gunden-gune";
import { closedDaysIn, closedRowApplies } from "@/lib/closed-days";
import { countedRecords, redateLots } from "@/lib/closed-period";
import { channelOf } from "@/lib/commission/channels";
import { COMMISSION_CATEGORY, settingsFromRows } from "@/lib/constants";
import { settingsAt } from "@/lib/month-settings";
import { isTuruOf, ulkeStandartKdv } from "@/lib/sube-tipi";
import { modposZBetween, otherBranchLists, type OtherBranchList } from "@/lib/asilpos/sales";
import type { AsilposWorked } from "@/lib/asilpos/personel";
import { countedTillIds, earliestSwitchDay, scopeSwitchDay, scopeSwitchDays, type SwitchDays } from "@/lib/pos/tills";
import { addDays, monthEnd } from "@/lib/reminders";
import { magazaKapsami, readCoverage, SALES_COVERAGE_BRANCH_KEY, SALES_COVERAGE_KEY } from "@/lib/sales-coverage";
import { sharedCostsHidden } from "@/lib/branch-view";
import { areaScope, branchWhere, currentBranchScope, currentBranchView, currentWriteBranch, paraBranchWhere, paraBranchWhereWithShared, withBranchScope } from "@/server/branch-scope";
import { invoiceAccountDates, loadClosedPeriods } from "@/server/closed-period";
import { loadCountGroups, loadIngredientCategories } from "@/server/ingredient-lists";
import { loadInvoiceCategories } from "@/server/invoice-categories";
import { invoiceScopeWhere } from "@/server/invoice-scope";
import { kapsamliKisiOf, ortakGorunur, satirGorunur, takvimSubesi } from "@/server/kapsam-kosulu";
import { loadSplitLines } from "./invoice-split";
import { resolveBranchSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { getDb, schema as s, type DB } from "@/server/db";
import { loadPosTills, loadSwitchDays } from "@/server/pos/tills";
import { loadSettingVersions } from "@/server/setting-versions";
import { requestBranches } from "@/server/staff-requests/branch";
import { loadSiteSales } from "@/server/site-sales/sync";

import { tillRows } from "./cash-reports";
import { loadAsilposIkram } from "./asilpos-ikram";
import { mergeWithAsilpos } from "./asilpos-sales";
import { loadHeldPurchases, loadPurchaseLots } from "./purchase-lots";

/**
 * Sürümsüz (taban) ayarlar. Kaydı olmayan ayar varsayılanı okur (settingsFromRows): yeni bir ayar için veri taşıması gerekmez. Şube başına
 * tutulan iki alan şube ayarından gelir (docs/SUBE.md › Şube başına ayarlar): AsilPOS'a geçiş günü kasaların en erkeni
 * (çok şube; ana para birimindeki şubelerin; grup SUBE_AYAR_GRUBU, her kasanın kendi günü: veri kümesi görünümün kasasınınkini koyar), ayda açık gün
 * varsayılan şubenin (grup isletme.takvim; veri kümesi seçili şubeninkini koyar)
 */
export async function loadBaseSettings(db: DB = getDb()): Promise<Settings> {
  const [rows, tumGunler, calendar, branches] = await Promise.all([db.select().from(s.settings), loadSwitchDays(db), resolveBranchSetting(CALENDAR_GROUP, DEFAULT_BRANCH_ID, db), listBranches(db)]);
  const switchDays = anaParaGecisGunleri(tumGunler, new Set(tumuDisindakiSubeIdleri(branches)));
  return { ...settingsFromRows(rows), asilposGecisGunu: earliestSwitchDay(switchDays), acikGun: calendar.value.openDays };
}

/** İşletme geneli geçiş günleri: "Tümü" yalnız ana para birimini topladığından yabancı para birimli şubenin kasası sayılmaz */
export function anaParaGecisGunleri(gunler: SwitchDays, yabanciIds: ReadonlySet<string>): SwitchDays {
  return yabanciIds.size ? Object.fromEntries(Object.entries(gunler).filter(([id]) => !yabanciIds.has(id))) : gunler;
}

/**
 * Bir ayın ayarları (verilmezse bu ay, Türkiye saati): ay bazlı anahtarlar (KDV, komisyon, SGK, yemek kartı …) o ayda
 * geçerli sürümden (docs/AYARLAR.md, src/lib/month-settings.ts), ötekiler tabandan (loadBaseSettings)
 */
export async function loadSettings(month?: string): Promise<Settings> {
  const db = getDb();
  const [base, versions] = await Promise.all([loadBaseSettings(db), loadSettingVersions(db)]);
  return settingsAt(base, versions, month ?? currentMonthTR());
}

/** Veri kümesinin şube kapsamı: verilmezse seçicinin seçimi (docs/SUBE.md › Seçici) */
export interface DatasetOptions {
  /**
   * "hepsi" seçiciden bağımsız işletme geneli okur (firma geneli ödemeler ve nakit planı, muhasebe paketi: para ve
   * beyan işletmenindir); bir şube kimliği o şubeyi okur (stok sayımı yazdığı şubeyi gösterir)
   */
  scope?: BranchScope;
}

/**
 * Hesaplama motorunun ihtiyaç duyduğu bütün veriyi tek seferde, paralel okur. Şube seçiliyken (ya da `scope` bir
 * şubeyse) ciro, kasa, satış, personel, sayım, zayi o şubenin; gider ve sabit gider şubenin + işletme genelinin
 * (docs/SUBE.md › Neyi süzer); fatura şubenin + işletme genelinin (şubesi seçilmemiş fatura yalnız "Tümü"de; docs/SUBE.md ›
 * Faturanın şubesi). Menü, reçete ve hammadde ortak: hiç süzülmez.
 */
export async function loadDataset(opts: DatasetOptions = {}): Promise<Dataset> {
  return opts.scope === undefined ? readDataset() : withBranchScope(opts.scope, readDataset);
}

async function readDataset(): Promise<Dataset> {
  const db = getDb();
  // Satışlar'ın içe aktarmasının yazdığı şube (seçili şube, "Tümü"de Tuzla): kartın listesinin son günü (writeCoverage)
  // İşletme geneli giderler alanının kipi (şube ayrımı parça 6): "Yalnız not" kipinde tek şube seçiliyken işletme geneli
  // giderlerin tutarı yazılmaz (sharedCostsHidden; şubenin kârı değişmez, işletme geneli zaten ona girmez)
  const [scope, branches, writeBranch, posTills, sharedMode] = await Promise.all([currentBranchScope(), listBranches(), currentWriteBranch(), loadPosTills(db), currentBranchView("ortak_gider")]);
  const branch = tumuMu(scope) ? null : (branches.find((b) => b.id === scope) ?? null);
  // "Tümü" yalnız ana para birimini toplar (P4; docs/SUBE.md › Tümü ve para birimi): para birimi başka olan şubenin (Nairobi,
  // KES) ay satırı, satışı, kasası, gideri, sabit gideri, personeli, sayımı ve zayisi "Tümü"ye girmez (paraBranchWhere);
  // o şube seçiliyken yalnız kendi verisi, işletme geneli kayıt yok (`yabanci`). Yabancı şube yokken koşul eklenmez
  const yabanciIds = new Set(tumuDisindakiSubeIdleri(branches));
  const yabanci = yabanciParaKapsami(scope, branches);
  // Yabancı para birimli şubede işletme geneli giderler hiç yazılmaz (sharedShownFor ile aynı): "İşletme geneli payı (bilgi)"
  // satırı Türk lirası tutarı şilin ekranına taşımaz, kip "Tutarla göster" olsa da
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): işletme geneli kayıt yalnız bütün Türk lirası şubeleri onunsa; öbür hesaplarda true
  const ortak = ortakGorunur();
  // Kafelerin ortak kataloğu (ürün, hammadde, reçete): şubelerinde ne kafe ne online kanal olan sınırlı yöneticide okunmaz
  // (mağazanın ürünleri kendi kataloğundadır, src/server/perakende)
  const katalogYok = kapsamliKisiOf() !== null && !branches.some((b) => b.kind === "online" || isTuruOf(b.businessType) === "kafe");
  const katalog = <T,>(sorgu: PromiseLike<T[]>): PromiseLike<T[]> => (katalogYok ? Promise.resolve([]) : sorgu);
  const sharedHidden = sharedCostsHidden(branch !== null, sharedMode) || yabanci || (branch !== null && !ortak);
  const [
    storedSettings,
    settingVersions,
    ingredients,
    categories,
    products,
    recipeItems,
    months,
    salesLines,
    rawInvoices,
    invoiceCategories,
    ingredientCategories,
    countGroups,
    supplierCards,
    staff,
    staffVersions,
    fixedExpenses,
    fixedExpenseVersions,
    pnlEntries,
    stockCounts,
    ingredientPrices,
    rawLots,
    heldPurchases,
    pendingPriceHolds,
    stockExtras,
    purchaseQuantities,
    expenseCategories,
    expenseEntries,
    wasteEntries,
    shiftDays,
    siteSales,
    coverageRows,
    till,
    lateWaiting,
    closedRows,
    calendar,
    periods,
  ] = await Promise.all([
    loadBaseSettings(db),
    // Ay bazlı ayarların sürümleri (docs/AYARLAR.md): motor her ayı kendi ayarıyla hesaplar
    loadSettingVersions(db, tumuMu(scope) ? undefined : scope),
    katalog(db.select().from(s.ingredients).orderBy(asc(s.ingredients.sortOrder), asc(s.ingredients.id))),
    katalog(db.select().from(s.categories).orderBy(asc(s.categories.sortOrder))),
    katalog(db.select().from(s.products).orderBy(asc(s.products.sortOrder), asc(s.products.id))),
    katalog(db.select().from(s.recipeItems).orderBy(asc(s.recipeItems.sortOrder), asc(s.recipeItems.id))),
    db.select().from(s.months).where(paraBranchWhere(s.months.branchId, scope, branches)).orderBy(asc(s.months.month)),
    db.select().from(s.salesLines).where(paraBranchWhere(s.salesLines.branchId, scope, branches)).orderBy(asc(s.salesLines.sortOrder), asc(s.salesLines.id)),
    // Faturanın şubesi (docs/SUBE.md › Faturanın şubesi): tek şube seçiliyken o şubenin faturaları; bilinçli işletme geneli
    // faturalar yalnız İşletme geneli kayıtlar alanı "Tutarla göster" kipindeyse (şube ayrımı 2; "Yalnız not"ta Faturalar'ın
    // listesine, toplamına ve sayısına girmez, ekran yalnız sayısını söyler: `sharedInvoiceCount`). Öbür şubenin ve şubesi
    // seçilmemiş faturalar okunmaz. Firma geneli Nakit "Tümü"yle okur. Yabancı para birimli şubede işletme geneli fatura yok
    // para-kapsamı: fatura yabancı para birimli şubeye yazılamaz (P3, src/lib/invoice-branch.ts), "Tümü"nün faturaları Türk lirasıdır
    db.select().from(s.invoices).where(invoiceScopeWhere(scope, !yabanci && (!sharedHidden || branches.filter((b) => b.active).length < 2))).orderBy(asc(s.invoices.date), asc(s.invoices.id)),
    // Fatura kategorilerinin adı ve gelir-giderdeki yeri (Ayarlar › Fatura kategorileri)
    loadInvoiceCategories(db),
    // Hammadde kategorilerinin ve sayım gruplarının adı ve sırası (Ayarlar)
    loadIngredientCategories(db),
    loadCountGroups(db),
    // Tedarikçi kartlarının adları ve vergi no: komisyon faturasının kanalı Komisyon & hakediş'teki gibi bulunur
    db.select({ id: s.suppliers.id, name: s.suppliers.name, aliases: s.suppliers.aliases, taxNumber: s.suppliers.taxNumber }).from(s.suppliers),
    // Maaşlar Gelir-gider'in personel giderine girer: personel modelde para kaydıdır (Personel belgeleri ve vardiyanın kişi
    // listesi "Tümü"de bütün şubeleri gösterir: src/server/staff-docs.ts listScopeStaff)
    db.select().from(s.staff).where(paraBranchWhere(s.staff.branchId, scope, branches)).orderBy(asc(s.staff.sortOrder), asc(s.staff.id)),
    db.select().from(s.staffVersions).orderBy(asc(s.staffVersions.staffId), asc(s.staffVersions.fromMonth)),
    // para-kapsamı: sabit giderler küçük tablo, hepsi okunur, kapsam aşağıda (fixedInScope: "Tümü"de yabancı para birimli şubeninki düşer)
    db.select().from(s.fixedExpenses).orderBy(asc(s.fixedExpenses.sortOrder), asc(s.fixedExpenses.id)),
    db.select().from(s.fixedExpenseVersions).orderBy(asc(s.fixedExpenseVersions.fixedExpenseId), asc(s.fixedExpenseVersions.fromMonth)),
    db.select().from(s.pnlEntries),
    db.select().from(s.stockCounts).where(paraBranchWhere(s.stockCounts.branchId, scope, branches)),
    // Sayımlar ay sonunda geçerli fiyatla değerlenir (engine.ts stockSheet)
    db
      .select({
        ingredientId: s.ingredientPrices.ingredientId,
        packagePrice: s.ingredientPrices.packagePrice,
        packageSize: s.ingredientPrices.packageSize,
        changedAt: s.ingredientPrices.changedAt,
      })
      .from(s.ingredientPrices)
      .orderBy(asc(s.ingredientPrices.changedAt), asc(s.ingredientPrices.id)),
    // Stok değerleme (FIFO) partileri: Paraşüt faturalarının hammaddeye bağlı kalemleri (purchase-lots.ts). Stok değeri
    // alanının kipiyle (şube ayrımı parça 5): şube kipinde şubenin ve işletme genelinin faturaları, firma kipinde ve
    // "Tümü"de bütün faturalar
    // şube-ayrımı: alan.stok_degeri
    areaScope("stok_degeri").then(loadPurchaseLots),
    // Çarpanı onay bekleyen alışlar: alınan miktara girmedi, Tutarlılık işaretler (aynı yüklem)
    loadHeldPurchases(),
    // Fiyatı onay bekleyen hammaddeler: fiyatsızsa "paket fiyatını girin" değil, onaya götürülür (Genel bakış, zil)
    db.selectDistinct({ id: s.ingredientPriceHolds.ingredientId }).from(s.ingredientPriceHolds).where(eq(s.ingredientPriceHolds.status, "pending")),
    // "Listede olmayanlar" sayım gibi şube başına (21 Kasım denetimi #19/#24): "Tümü"de bütün şubelerinki toplanır
    db.select().from(s.stockExtras).where(paraBranchWhere(s.stockExtras.branchId, scope, branches)).orderBy(asc(s.stockExtras.id)),
    db.select().from(s.purchaseQuantities),
    db.select().from(s.expenseCategories).orderBy(asc(s.expenseCategories.sortOrder), asc(s.expenseCategories.id)),
    // Kasadan çıkan satırın belgesi (fiş / e-Arşiv / fatura / yok)
    db
      .select({ entry: s.expenseEntries, docType: s.cashOuts.docType })
      .from(s.expenseEntries)
      .leftJoin(s.cashOuts, eq(s.cashOuts.id, s.expenseEntries.cashOutId))
      // Şubenin giderleri ve işletme geneli giderler (şubesi boş): kira, muhasebe, abonelik her şubede görünür
      .where(paraBranchWhereWithShared(s.expenseEntries.branchId, scope, branches))
      .orderBy(asc(s.expenseEntries.date), asc(s.expenseEntries.id)),
    db
      .select({
        date: s.wasteEntries.date,
        kind: s.wasteEntries.kind,
        productId: s.wasteEntries.productId,
        ingredientId: s.wasteEntries.ingredientId,
        qty: s.wasteEntries.qty,
        factor: s.wasteEntries.factor,
        // AsilPOS günü yalnız AsilPOS'un şubesinin panel ikramını düşürür (panelWasteCounts)
        branchId: s.wasteEntries.branchId,
      })
      .from(s.wasteEntries)
      .where(paraBranchWhere(s.wasteEntries.branchId, scope, branches)),
    // Vardiya'nın çalışma günleri (Faz 5): part-time kişinin çağrıldığı gün (şubenin; "Tümü"de bütün şubelerin)
    db
      .select({ branchId: s.shifts.branchId, personRef: s.shifts.personRef, date: s.shifts.date })
      .from(s.shifts)
      .where(and(eq(s.shifts.kind, "work"), branchWhere(s.shifts.branchId, scope))),
    // laffogato.net online satışları (ay başına kayıt; docs/SITE-SATIS.md): işletmenin cirosu, şubelerin değil. "Tümü"de
    // ve online kanal seçiliyken okunur; fiziksel şube seçiliyken yok
    // Sitenin satışı online kanalın: kapsamlı yöneticinin kümesinde kanal varsa
    kapsamIcerir(scope, ONLINE_BRANCH_ID) || branch?.kind === "online" ? loadSiteSales() : Promise.resolve([]),
    // Süren ayda yüklenen satış listesinin son günü (src/lib/sales-coverage.ts): ayın ortak kaydı ve şube şube kayıt
    db
      .select({ key: s.integrationState.key, value: s.integrationState.value })
      .from(s.integrationState)
      // Bordronun saklı ayarları (tax.settings; hesap kuralı sürümü 3'ün yasal bordrosu, nakit planıyla aynı kayıt)
      .where(inArray(s.integrationState.key, [SALES_COVERAGE_KEY, SALES_COVERAGE_BRANCH_KEY, PAYROLL_SETTINGS_KEY])),
    // Kasa raporlarının ay bilgisine giden sütunları (src/lib/cash-month.ts)
    tillRows(),
    // Personelin onay bekleyen geç kasa raporlarının günleri: ay bilgisinde eksik sayılmaya devam eder, "onay bekliyor".
    // Şubesiyle (şube ayrımı): her şubenin ayı yalnız kendi bekleyen günlerini söyler (requestBranches, requestInScope kuralı)
    db
      .select({ id: s.staffRequests.id, kind: s.staffRequests.kind, subject: s.staffRequests.subject, payload: s.staffRequests.payload, day: s.staffRequests.day })
      .from(s.staffRequests)
      .where(and(eq(s.staffRequests.kind, "kasa-gec"), eq(s.staffRequests.status, "pending")))
      .then(async (rows) => {
        const branchOf = await requestBranches(db, rows);
        return rows.map((r) => ({ day: r.day, branchId: branchOf.get(r.id) ?? null })).filter((r) => satirGorunur(r.branchId));
      }),
    // Kapalı işaretli günler (özel günlerin `kapali` satırı): ay bilgisinde eksik sayılmaz, ayrı yazılır
    // Şubesiyle (boş = işletme geneli): şubenin ayında yalnız kendi kapalı günleri ve işletme geneli sayılır (KP-05)
    db
      .select({ kind: s.specialDays.kind, dateFrom: s.specialDays.dateFrom, dateTo: s.specialDays.dateTo, branchId: s.specialDays.branchId })
      .from(s.specialDays)
      .where(eq(s.specialDays.kind, "kapali"))
      // Bütün şubelerin kapalı günü (şubesiz) her şubenindir: sınırlı yöneticide de okunur; öbür şubenin kapalı günü değil
      // yönetici-kapsamı: genel şubesiz kapalı gün her şubeye uygulanır
      .then((rows) => rows.filter((r) => r.branchId === null || satirGorunur(r.branchId))),
    // Çalışma takvimi seçili şubenin (şube ayarı isletme.takvim; "Tümü"de ve online kanalda varsayılan şubenin, sınırlı
    // yöneticide onun şubelerinden: takvimSubesi)
    resolveBranchSetting(CALENDAR_GROUP, takvimSubesi(scope, branches), db),
    // Kapalı dönemler (docs/DONEM-KAPANISI.md): kapanıştan sonra kapalı aya düşen fatura ve harcama hiçbir hesaba girmez,
    // açık aya alınan kararın gününde sayılır; FIFO partileri de faturanın hesap gününe göre
    loadClosedPeriods(db).then(async (p) => ({ p, lotDates: await invoiceAccountDates(db, p) })),
  ]);
  const invoices = countedRecords(rawInvoices, periods.p);
  const purchaseLots = redateLots(rawLots, periods.lotDates);

  // AsilPOS'a geçiş günleri görünümün kasalarınınki (çok şube, 27 Kasım 2026; denetim 21 Kasım #5): kasası ModPOS olan
  // şube (Tuzla) ya da online kanal seçiliyken yok (AsilPOS hiç okunmaz, ekranlar ModPOS der); kasası AsilPOS olan şube
  // seçiliyken yalnız onunki; "Tümü"de her kasa kendi geçiş günüyle (para hesapları şube şube: R1, R2). Settings'in tek
  // geçiş günü metinler içindir: tek şubede o şubenin, "Tümü"de kasaların en erkeni. Veri kümesini okuyan her ekran
  // (Satışlar, Genel bakış, Gelir-gider, Ürünler, Analiz, Zayi) bunu görür
  const allSwitchDays = posTills.switchDays;
  // "Tümü"nün kasaları yalnız ana para birimindekiler (P4): yabancı para birimli şubenin AsilPOS günü "Tümü"de sayılmaz
  const viewSwitchDays: SwitchDays =
    // yönetici-kapsamı: sube genel "Tümü"; küme scopeSwitchDays ile yalnız kendi kasaları
    scope === ALL_BRANCHES && yabanciIds.size ? Object.fromEntries(Object.entries(allSwitchDays).filter(([id]) => !yabanciIds.has(id))) : scopeSwitchDays(allSwitchDays, scope);
  // Ayda açık gün seçili şubenin (şube ayarı isletme.takvim; "Tümü"de ve online kanalda varsayılan şubenin). Taban
  // ayarlar sürümsüz; veri kümesinin `settings`'i bu ayınkiler (ay bazlı anahtarlar bu ayda geçerli sürümden,
  // src/lib/month-settings.ts), `settingsBase` bu
  const settings = { ...storedSettings, asilposGecisGunu: scopeSwitchDay(allSwitchDays, scope), acikGun: calendar.value.openDays };
  // yönetici-kapsamı: sube genel "Tümü"nün günü ana para birimindeki kasalarınki (viewSwitchDays); küme ve şube scopeSwitchDay ile kendi kasaları
  if (scope === ALL_BRANCHES) settings.asilposGecisGunu = scopeSwitchDay(viewSwitchDays, scope);
  // Kalem kalem sınıflandırma (src/lib/invoice-split.ts): payı faturanın kategorisinden ayrılan kalemler
  const splitOf = await loadSplitLines(db, invoiceCategories, invoices);
  // Okumalardan sonra: "bu ay" Türkiye saatine göre (aktiflik ve listelerdeki güncel tutar buna bakar)
  const currentMonth = currentMonthTR();
  // Sabit giderler küçük tablo: hepsi okunur, şubeninkiler ve işletme genelinkiler burada ayrılır (silinmiş ya da
  // başka şubenin kaleminin elle girilmiş hücresi de buna göre ayıklanır: branchPnlEntry). İşletme geneli giderler "Yalnız
  // not" kipindeyken işletme geneli kalem şubenin görünümüne hiç gelmez (Sabit giderler listesi, dışa aktarım; parça 6)
  // "Tümü"de yabancı para birimli şubenin kalemi düşer, o şube seçiliyken işletme geneli kalem gelmez (P4)
  const fixedInScope = fixedExpenses.filter((f) =>
    // yönetici-kapsamı: isletme şubesiz kalem yalnız işletme geneli de onunsa (satirGorunur); öbür şubenin kalemi hiç
    satirGorunur(f.branchId) && (branch === null ? f.branchId === null || !yabanciIds.has(f.branchId) : f.branchId === null ? !sharedHidden : f.branchId === branch.id),
  );
  const fixedIds = new Set(fixedInScope.map((f) => f.id));
  const allFixedIds = new Set(fixedExpenses.map((f) => f.id));
  // "Tümü"de düşen (yabancı para birimli şubenin) sabit giderinin elle girilmiş hücresi de düşer; yabancı şube yokken liste aynı
  const droppedFixed = new Set([...allFixedIds].filter((id) => !fixedIds.has(id)));
  // Yabancı para birimli şube seçiliyken yalnız kendi sabit giderinin hücreleri: elle yazılan hücreler (pnl_entries şubesizdir,
  // Türk lirası) ve silinmiş kalemin hücresi işletme genelidir, şilin hesabına girmez (P4)
  const ownFixedCell = (rowKey: string) => fixedIds.has(Number(/^(?:fixed|stopaj):(\d+)$/.exec(rowKey)?.[1]));
  const pnlInScope =
    // Elle yazılan hücreler (pnl_entries şubesizdir) işletme genelidir: sınırlı yöneticide yalnız kendi sabit giderlerininki
    !ortak
      ? pnlEntries.filter((e) => ownFixedCell(e.rowKey))
      : branch === null
      ? droppedFixed.size
        ? pnlEntries.filter((e) => !droppedFixed.has(Number(/^(?:fixed|stopaj):(\d+)$/.exec(e.rowKey)?.[1])))
        : pnlEntries
      : yabanci
        ? pnlEntries.filter((e) => ownFixedCell(e.rowKey))
        : pnlEntries.filter((e) => branchPnlEntry(e.rowKey, fixedIds, allFixedIds));
  // Adı bir kanala bağlanmayan Komisyon faturası: kanal tedarikçi kartının adları ve diğer adlarıyla da aranır (ekranın
  // kuralı, vergi no öteki faturalar üzerinden de; Gelir-gider'in POS komisyonu uyarısı, denetim B16)
  const channelNamesOf = invoices.some((i) => i.category === COMMISSION_CATEGORY && !channelOf([i.supplier]))
    ? channelNameResolver(
        supplierCards.map((c) => ({ ...c, aliases: Array.isArray(c.aliases) ? c.aliases.filter((a): a is string => typeof a === "string") : [] })),
        invoices.map((i) => ({ supplier: i.supplier, supplierTaxNumber: i.supplierTaxNumber })),
      )
    : null;
  // Kasa raporlarının eksik günleri düne kadar aranır (bugünün raporu akşam girilir); saat de okumalardan sonra
  const today = businessDate();
  const through = addDays(today, -1);
  // Yalnız kasa raporları: yedek ay satırları (AsilPOS G6, ModPOS föyü) rapor değildir
  const reportRows = till.filter(isReportRow);
  // Listelerin son günü (src/lib/sales-coverage.ts readCoverage): şube seçiliyken şubenin kendi kaydı (Tuzla'nın listesi
  // Marina'nın son gününü kaydırmaz), "Tümü"de ayın ortak kaydı. AsilPOS'un sayıldığı ilk gün ve geçiş ayının çakışması her
  // görünümde kasanın şubesinin kendi kaydından (tillCoverage). Satışlar'ın eski kasa notunun "… tarihine kadar"ı yazılan
  // şubenin kaydından (writeCoverage; "Tümü"de Tuzla'nın)
  const storedCoverage = (key: string) => coverageRows.find((r) => r.key === key)?.value;
  const coverageOf = (branchId: string | null) => readCoverage(storedCoverage(SALES_COVERAGE_KEY), storedCoverage(SALES_COVERAGE_BRANCH_KEY), branchId);
  const coverage = coverageOf(tumuMu(scope) ? null : scope);
  const tillCoverage = (branchId: string) => coverageOf(branchId);
  // Yurt dışı mağazasının listesi elle satırlardır: geçiş ayında geçiş gününden önce biter (magazaKapsami)
  const listeKapsami = yabanci && isTuruOf(branch?.businessType) === "perakende" ? (b: string) => magazaKapsami(tillCoverage(b), settings.asilposGecisGunu) : tillCoverage;
  // Satış satırları AsilPOS'la birleşir (mergeSales). AsilPOS'un ikramları geçiş gününden itibaren kayıtlı tüketime
  // (src/lib/asilpos/ikram.ts); geçiş günü yoksa okunmaz
  // "Tümü"de ayın dönemi şubelerin en kısa listesiyle (bulgu 62): ModPOS'ta kalan şubelerin (Tuzla) listesi ve kasa
  // raporu olan ayları, şubenin kendi kaydıyla. Şube seçiliyken yok (görünümün kendi kaydı)
  const others =
    tumuMu(scope)
      ? otherBranchLists({ switchDays: viewSwitchDays, salesLines, reportDays: reportRows, coverageOf: (b) => coverageOf(b) })
      : [];
  const [sales, asilposIkram, asilposWorked, legacyNames] = await Promise.all([
    mergeSales(db, { switchDays: viewSwitchDays, salesLines: salesLines.map(salesLineOf), coverage, coverageOf: listeKapsami, today, till, others }),
    // Kütük bu okumanınki (para koşulu ve P7'nin yabancı şubesi; ikram okuması kütüğü yeniden okumaz)
    settings.asilposGecisGunu ? loadAsilposIkram(db, viewSwitchDays, {}, undefined, branches) : Promise.resolve(null),
    // Personel bağlantısı (LM-4b): görünümün kasalarının sayılan günlerinin çalışan kimlikleri (yemek kartının günü);
    // görünümde kasa yoksa okunmaz
    settings.asilposGecisGunu ? loadAsilposWorked(db, viewSwitchDays) : Promise.resolve(null),
    // "Eski ürün: tahmini maliyetle bırak" denen POS adları (pos_mappings.legacy; Satışlar): ürünsüz satır bu adlarla
    // işaretlenir, eşleşmeyen sayısından düşer
    db.select({ posName: s.posMappings.posName }).from(s.posMappings).where(eq(s.posMappings.legacy, true)),
  ]);
  // İşaret Türkiye'nin ad hafızasındandır: yabancı para birimli şubenin satırında okunmaz (P7: src/lib/ad-esleme.ts)
  const legacyKeys = new Set(yabanci ? [] : legacyNames.map((m) => posMatchKey(m.posName)));
  // Satış listesinin son gününe kadarki kasa raporları (aynı ilk rapor günüyle: ay ortasında başlayan ilk ay aynı tanınır).
  // Eksik gün, ay bilgisindeki gibi ilk kasa raporundan (ya da AsilPOS gün sonundan) aranır: raporlar başlamadan önceki
  // ModPOS föy günleri eksik değildir (docs/arsiv/MODPOS-API.md › Ay rakamına yedek); ModPOS satırı yokken ikisi aynı gün
  const firstEver = till.reduce<string | null>((a, r) => (a === null || r.date < a ? r.date : a), null);
  const firstReport = till.filter((r) => r.source !== "modpos").reduce<string | null>((a, r) => (a === null || r.date < a ? r.date : a), null);
  // Şube görünümünde şubenin açılışı: sonradan açılan şubenin ilk ayı "kasa raporları ay ortasında başladı" sayılmaz
  // (src/lib/cash-month.ts tillOpenedOn; Tuzla ve "Tümü" bugünkü kural)
  const opened = tillOpenedOn(branch);
  // Raporun beklendiği ilk gün (Kasa raporu'nun listesiyle aynı kural): ondan önceki raporsuz gün ay bilgisinde de eksik değil.
  // Şubenin satırlarıyla; "Tümü"nün birleşik satırlarında sınır yok
  const baslangicOf = (id: string, rows: readonly TillRow[]) =>
    raporBaslangici(branches.find((b) => b.id === id), allSwitchDays[id] ?? null, rows.reduce<string | null>((a, r) => (a === null || r.date < a ? r.date : a), null));
  const baslangic = branch ? baslangicOf(branch.id, till) : null;
  // AsilPOS satışlarının sayıldığı ilk gün: o günden itibaren AsilPOS'un şubesinin indirimi satırlarda zaten düşülmüş
  // (TillMonth.asilposDiscounts; satış listesi ↔ POS karşılaştırması, engine listDiscounts)
  // Yabancı para birimli şube (P11): kasasının bütün günleri KDV'de gün gün (dayVatOf; dökümü olmayan gün ülkenin oranıyla).
  // Kasası AsilPOS olan fiziksel şube zaten kasalardadır (yeni şubenin kasası hep AsilPOS); değilse burada eklenir. Türkiye
  // şubelerinin ve "Tümü"nün kasaları değişmez
  const posFroms = { froms: sales.asilposSales?.froms ?? null, tills: yabanci && branch && !posTills.ids.includes(branch.id) ? [...posTills.ids, branch.id] : posTills.ids };
  const salesCoverage = Object.entries(sales.coverage).map(([month, upto]) => ({
    month,
    through: upto,
    till: tillMonths(till.filter((r) => r.date.slice(0, 7) === month && r.date <= upto), upto, firstEver, undefined, undefined, firstReport, undefined, opened, posFroms, baslangic)[0] ?? null,
  }));

  // Etkin ay bilgisi: elle yazılan, yoksa kasa raporlarından (hiçbir şey months'a kopyalanmaz); yalnız kasa raporu olan
  // ay da gelir. Kaynaklar (sources) ve kasanın değerleri (kasa) ekranlar için Month'ta taşınır. Eksik günler onay
  // bekleyen geç raporları ve kapalı işaretli günleri ayrı söyler
  // Onay bekleyen geç raporun günü yalnız kendi şubesinin ayında (şube ayrımı); "Tümü"nün birleşik satırlarında hepsi
  const lateDays = pendingLateDays(lateWaiting, branch?.id ?? null);
  const lateDaysOf = (id: string) => pendingLateDays(lateWaiting, id);
  // Kapalı gün şubenin (docs/SUBE.md › Kapalı gün): şube görünümünde ve "Tümü"nün şube şube çözümünde yalnız o şubenin
  // ve işletme genelinin kapalı günleri (Tuzla'nın kapalı günü Marina'nın eksik gününü "kapalı" yapmaz); birleşik
  // satırlarda (bütün şubeler) herhangi bir şubenin işareti, raporlu gün hariç
  const scopeClosedRows = closedRows.filter((r) => closedRowApplies(r, branch?.id));
  const closedFor = (rows: typeof closedRows, reports: readonly TillRow[]) => closedDaysIn(rows, "2000-01-01", through, reports.filter(isReportRow).map((r) => r.date));
  const closedPast = closedFor(scopeClosedRows, reportRows);
  const monthsOf = (rows: TillRow[], openedOn: ReturnType<typeof tillOpenedOn>, closed: string[] = closedPast, late: string[] = lateDays, ilkGun: string | null = null) =>
    tillMonths(rows, through, undefined, late, closed, undefined, undefined, openedOn, posFroms, ilkGun);
  const entriesOf = (rows: typeof months): MonthEntry[] =>
    rows.map((m) => ({ month: m.month, openDays: m.openDays, posRevenue: m.posRevenue, discounts: m.discounts, offRevenue: m.offRevenue, cardShare: m.cardShare, note: m.note }));
  // "Tümü": her şube kendi elle yazılanı ve kasasıyla (açılış günüyle: tillOpenedOn) çözülür, sonra toplanır; bir şubenin
  // elle yazdığı öteki şubenin kasa cirosunu ezmez, açık gün günde bir kez (denetim 13 Kasım HM-01, HM-02). Bütün
  // satırların ayı kasa bilgisi olarak taşınır (açılış günü en eski satırın şubesinin; Tuzla ise bugünkü kural); açık
  // günü kasadan gelen şubelerin günleri yalnız o şubelerin satırlarıyla birleşir
  const openedOfFirst = (rows: readonly TillRow[]) => {
    const first = rows.reduce<TillRow | null>((a, r) => (a === null || r.date < a.date ? r : a), null);
    return first?.branchId ? tillOpenedOn(branches.find((b) => b.id === first.branchId)) : null;
  };
  /** "Tümü"nün ay bilgisi: şubeler kendi elle yazdığı ve kasasıyla çözülür, sonra toplanır (yukarıdaki kural) */
  const allBranchMonths = (ms: typeof months, rowsAll: TillRow[], closedAll: string[]) => {
    const rowsOf = (ids: readonly string[]) => rowsAll.filter((r) => r.branchId !== undefined && ids.includes(r.branchId));
    const branchIds = [...new Set([...ms.map((m) => m.branchId), ...rowsAll.flatMap((r) => (r.branchId ? [r.branchId] : []))])];
    return resolveBranchMonths(
      branchIds.map((id) => ({
        branchId: id,
        entries: entriesOf(ms.filter((m) => m.branchId === id)),
        tills: monthsOf(
          rowsOf([id]),
          tillOpenedOn(branches.find((b) => b.id === id)),
          closedFor(closedRows.filter((r) => closedRowApplies(r, id)), rowsOf([id])),
          // Şubenin kendi bekleyen geç raporları (Tuzla'nın isteği Marina'nın eksik gününü "onay bekliyor" yapmaz)
          lateDaysOf(id),
          baslangicOf(id, rowsOf([id])),
        ),
      })),
      monthsOf(rowsAll, openedOfFirst(rowsAll), closedAll),
      (ids) => {
        const rows = rowsOf(ids);
        return monthsOf(rows, openedOfFirst(rows), closedAll);
      },
    );
  };
  const monthInfo = branch !== null ? resolveMonths(entriesOf(months), monthsOf(till, opened, closedPast, lateDays, baslangic)) : allBranchMonths(months, till, closedPast);
  // Şube seçiliyken "Tümü"nün ay bilgisi (Faz 5, sahibin kararı 4): işletme geneli giderler işletmenin günüyle
  // oranlanır, "İşletme geneli payı (bilgi)" satırı Tümü'nün saydığı tutarı gösterir (engine.ts companyDays)
  // Yabancı para birimli şubede yok: işletmenin (Türk lirası şubelerinin) günü ve ilk veri ayı şilin hesabına girmez; işletme
  // geneli kalem zaten gelmez (nakit planının "firmanın planına hiç bakılmaz" kuralı)
  const companyMonths =
    branch === null || yabanci
      ? null
      // şube-ayrımı: dataset.companyMonths
      : await withBranchScope(ALL_BRANCHES, async () => {
          const [allMonths, allTill] = await Promise.all([db.select().from(s.months).where(paraBranchWhere(s.months.branchId, ALL_BRANCHES, branches)).orderBy(asc(s.months.month)), tillRows()]);
          return allBranchMonths(allMonths, allTill, closedFor(closedRows, allTill));
        });

  // Ay sonu tahmininin girdileri (docs/planlar/ay-sonu-tahmini.md §14.2): yeni sorgu yok, zaten okunan kasa satırlarından
  // (till), kapalı satırlardan (closedRows) ve şube kütüğünden (branches). Görünümün açık fiziksel şubeleri ("Tümü"de
  // hepsi, şube seçiliyken o şube; online kanalda yok); kapalı günler şube şube, şubenin kendi ve işletme geneli satırıyla,
  // raporu olan gün hariç (closedDays'in kuralı). Yalnız ay sonu tahmini okur: başka hiçbir hesabın girdisi değil
  const recentFrom = addDays(`${currentMonth}-01`, -TILL_RECENT_DAYS);
  const recentTo = monthEnd(`${currentMonth}-01`);
  const viewBranches = kapsamKasalari(scope, branch === null ? branches : [branch]).map((b) => ({ id: b.id, name: b.name, openedOn: b.openedOn }));
  const closedByBranch = Object.fromEntries(
    viewBranches.map((b) => [
      b.id,
      closedDaysIn(
        closedRows.filter((r) => closedRowApplies(r, b.id)),
        recentFrom,
        recentTo,
        till.filter((r) => (r.branchId ?? DEFAULT_BRANCH_ID) === b.id && (isReportRow(r) || r.zTotal > 0 || (r.receipts ?? 0) > 0)).map((r) => r.date),
      ),
    ]),
  );

  return {
    settings: settingsAt(settings, settingVersions, currentMonth),
    settingsBase: settings,
    settingVersions,
    posTills: posTills.ids,
    posSwitchDays: allSwitchDays,
    currentMonth,
    branchView: branch ? { id: branch.id, name: branch.name, kind: branch.kind } : null,
    ...(sharedHidden ? { sharedCostsHidden: true } : {}),
    // Yabancı para birimli şube seçiliyken KDV hariç ciro ülkenin standart oranıyla (P11; Ayarlar'ın Türk oranı bu şubeye
    // uygulanmaz, oranı bilinmeyen ülkede null: hesaplanmaz)
    ...(yabanci ? { yabanciKdv: { oran: ulkeStandartKdv(branch?.country) } } : {}),
    // Ay hücreleri yazılmaz: "Tümü"de birden çok kasanın toplamı, online kanalda kasa satışı yok (monthWriteLock)
    monthTotalsLocked: monthWriteLock(scope, branches) !== null,
    monthLockText: monthWriteLock(scope, branches),
    salesCoverage,
    ...(Object.keys(sales.short).length
      ? {
          commonLists: Object.entries(sales.short).map(([month, x]) => ({ month, branch: branches.find((b) => b.id === x.branchId)?.name ?? x.branchId, through: x.through })),
        }
      : {}),
    writeCoverage: coverageOf(writeBranch),
    ingredients: ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      category: i.category,
      supplier: i.supplier,
      packageDesc: i.packageDesc,
      packagePrice: i.packagePrice,
      packageSize: i.packageSize,
      unit: i.unit,
      vatRate: i.vatRate,
      note: i.note,
      isEstimate: i.isEstimate,
      priceSource: i.priceSource,
      countUnit: i.countUnit,
      countGroup: i.countGroup,
      countFrom: i.countFrom,
      sortOrder: i.sortOrder,
      active: i.active,
    })),
    categories,
    products: products.map((p) => ({
      id: p.id,
      categoryId: p.categoryId,
      name: p.name,
      size: p.size,
      price: p.price,
      fireOverride: p.fireOverride,
      note: p.note,
      active: p.active,
      showOnMenu: p.showOnMenu,
      sortOrder: p.sortOrder,
      siteMenuId: p.siteMenuId,
      siteMenuSlot: p.siteMenuSlot,
    })),
    recipeItems,
    months: monthInfo,
    ...(companyMonths ? { companyMonths } : {}),
    // Eski ürün işaretli ad yoksa satırlar olduğu gibi (alan hiç yok: veri kümesi bayt bayt aynı)
    salesLines: legacyKeys.size ? sales.salesLines.map((l) => (!l.productId && !l.isService && legacyKeys.has(posMatchKey(l.posName)) ? { ...l, legacy: true } : l)) : sales.salesLines,
    ...(sales.asilposSales ? { asilposSales: sales.asilposSales } : {}),
    ...(asilposIkram ? { asilposIkram } : {}),
    ...(asilposWorked ? { asilposWorked } : {}),
    // Kapalı işaretli bütün günler (ileri tarihliler dahil): süren ayın ay sonu öngörüsü bunları açık saymaz (E-41).
    // Raporlu gün ve satışlı yedek satır (AsilPOS gün sonu, ModPOS föyü) kapalı sayılmaz (tillMonths ile aynı kural)
    // Şubelerin banka POS oranı (Şubeler): banka POS komisyonu şube şube kart × oran (engine.ts posCommission)
    // para-kapsamı: oran tablosu (şube kimliğiyle aranır), toplanmaz
    branchRates: branches.filter((b) => b.kind === "fiziksel").map((b) => ({ id: b.id, name: b.name, posRate: b.posRate ?? DEFAULT_POS_RATE })),
    closedDays: closedDaysIn(
      scopeClosedRows,
      "2000-01-01",
      "9999-12-31",
      till.filter((r) => isReportRow(r) || r.zTotal > 0 || (r.receipts ?? 0) > 0).map((r) => r.date),
    ),
    tillRecent: till.filter((r) => r.date >= recentFrom && r.date <= recentTo),
    viewBranches,
    closedByBranch,
    invoices: invoices.map((i) => ({
      id: i.id,
      date: i.date,
      supplier: i.supplier,
      description: i.description,
      invoiceNo: i.invoiceNo,
      category: i.category,
      amount: i.amount,
      discount: i.discount,
      payable: i.payable,
      vat: i.vat,
      unpaid: i.unpaid,
      note: i.note,
      source: i.source,
      externalId: i.externalId,
      dueDate: i.dueDate,
      outstanding: i.outstanding,
      allocated: i.allocated,
      ledgerBase: i.ledgerBase,
      paidByLedger: i.paidByLedger,
      eInvoiceId: i.eInvoiceId,
      needsReview: i.needsReview,
      paidAt: i.paidAt,
      paymentRequestedAt: i.paymentRequestedAt,
      supplierTaxNumber: i.supplierTaxNumber,
      eInvoiceUuid: i.eInvoiceUuid,
      branchId: i.branchId,
      companyWide: i.companyWide,
      ...(splitOf.has(i.id) ? { lines: splitOf.get(i.id) } : {}),
      ...(channelNamesOf && i.category === COMMISSION_CATEGORY && !channelOf([i.supplier]) ? { channelNames: channelNamesOf(i.supplier, i.supplierTaxNumber) } : {}),
    })),
    // netSalary / extras ve period / amount taban değerlerdir (ilk sürümden önceki aylar).
    // active sütuna değil aralığa göre hesaplanır: ay değişince kendiliğinden doğru olur.
    staff: staff.map((x) => ({
      id: x.id,
      name: x.name,
      netSalary: x.netSalary,
      extras: x.extras,
      mealCard: x.mealCard,
      kind: x.kind,
      dailyWage: x.dailyWage,
      userId: x.userId,
      personRef: x.personRef,
      active: activeFromRange(x.endMonth, currentMonth),
      startMonth: x.startMonth,
      endMonth: x.endMonth,
      branchId: x.branchId,
    })),
    shifts: shiftDays,
    staffVersions: (kapsamliKisiOf() ? staffVersions.filter((v) => staff.some((x) => x.id === v.staffId)) : staffVersions).map((v) => ({ id: v.id, staffId: v.staffId, fromMonth: v.fromMonth, netSalary: v.netSalary, extras: v.extras, mealCard: v.mealCard, dailyWage: v.dailyWage })),
    payrollSettings: (({ periodStart, overrides }) => ({ periodStart, overrides }))(parsePayrollSettings(storedCoverage(PAYROLL_SETTINGS_KEY))),
    fixedExpenses: fixedInScope.map((f) => ({
      id: f.id,
      name: f.name,
      section: f.section,
      period: f.period,
      amount: f.amount,
      vatRate: f.vatRate,
      note: f.note,
      active: activeFromRange(f.endMonth, currentMonth),
      startMonth: f.startMonth,
      endMonth: f.endMonth,
      sortOrder: f.sortOrder,
      taxWithholding: f.taxWithholding,
      officialAmount: f.officialAmount,
      officialBasis: f.officialBasis,
      landlordType: f.landlordType,
      prorate: f.prorate,
      branchId: f.branchId,
      // Kalem kartının seçimleri (DP7); boş = addan
      panelGroup: f.panelGroup,
      rentStopajItem: f.rentStopajItem,
    })),
    fixedExpenseVersions: fixedExpenseVersions.filter((v) => fixedIds.has(v.fixedExpenseId)).map((v) => ({
      id: v.id,
      fixedExpenseId: v.fixedExpenseId,
      fromMonth: v.fromMonth,
      period: v.period,
      amount: v.amount,
    })),
    pnlEntries: pnlInScope.map((e) => ({ month: e.month, rowKey: e.rowKey, amount: e.amount, note: e.note })),
    stockCounts: stockCounts.map((c) => ({ month: c.month, ingredientId: c.ingredientId, qty: c.qty, factor: c.factor, branchId: c.branchId })),
    ingredientPrices: ingredientPrices.map((r) => ({ ...r, changedAt: r.changedAt.toISOString() })),
    purchaseLots,
    heldPurchases,
    pendingPriceHolds: pendingPriceHolds.map((r) => r.id),
    stockExtras: stockExtras.map((e) => ({
      id: e.id,
      month: e.month,
      name: e.name,
      unit: e.unit,
      qty: e.qty,
      unitPrice: e.unitPrice,
    })),
    // Alım miktarları işletme genelidir (şube sütunu yok): sınırlı yöneticide yalnız bütün Türk lirası şubeleri onunsa
    purchaseQuantities: (ortak ? purchaseQuantities : []).map((p) => ({
      month: p.month,
      ingredientId: p.ingredientId,
      qty: p.qty,
      note: p.note,
    })),
    invoiceCategories,
    ingredientCategories,
    countGroups,
    expenseCategories: expenseCategories.map((c) => ({
      id: c.id,
      name: c.name,
      section: c.section,
      panelGroup: c.panelGroup,
      invoiceCategory: c.invoiceCategory,
      monthly: c.monthly,
      active: c.active,
      sortOrder: c.sortOrder,
    })),
    wasteEntries,
    siteSales,
    expenseEntries: countedRecords(
      expenseEntries.map(({ entry, docType }) => ({ ...entry, docType })),
      periods.p,
    ).map((e) => ({
      id: e.id,
      date: e.date,
      categoryId: e.categoryId,
      description: e.description,
      amount: e.amount,
      paymentMethod: e.paymentMethod,
      note: e.note,
      cashOutId: e.cashOutId,
      docType: e.docType,
      supplierEntryId: e.supplierEntryId,
      branchId: e.branchId,
    })),
  };
}

/** Veritabanının satış satırı → modelin satış satırı */
/**
 * Kasaların her birinin kendi geçiş gününden itibaren gelen gün sonları ve her günün çalışan kimlikleri (LM-4b; çok şube:
 * "Tümü"de kasa başına; pos_day_reports.worked_staff, gelmediyse null). Yemek kartının günü bundan
 * (src/lib/asilpos/personel.ts asilposWorkedDays). Yalnız gün ve kimlik okunur
 */
async function loadAsilposWorked(db: DB, switchDays: SwitchDays): Promise<AsilposWorked | null> {
  const tills = Object.entries(switchDays).filter((e): e is [string, string] => e[1] !== null);
  if (!tills.length) return null;
  const rows = await db
    .select({ date: s.posDayReports.date, branchId: s.posDayReports.branchId, refs: s.posDayReports.workedStaff })
    .from(s.posDayReports)
    .where(or(...tills.map(([id, sd]) => and(eq(s.posDayReports.branchId, id), gte(s.posDayReports.date, sd)))))
    .orderBy(asc(s.posDayReports.date), asc(s.posDayReports.branchId));
  return {
    switchDays: Object.fromEntries(tills),
    days: rows.map((r) => ({ branchId: r.branchId, date: r.date, refs: Array.isArray(r.refs) ? r.refs.filter((x): x is string => typeof x === "string") : null })),
  };
}

function salesLineOf(l: typeof s.salesLines.$inferSelect): SalesLine {
  return {
    id: l.id,
    month: l.month,
    posName: l.posName,
    qty: l.qty,
    revenue: l.revenue,
    productId: l.productId,
    isService: l.isService,
    note: l.note,
    // Geçiş günü yalnız AsilPOS'un şubesinin listesini düşürür (mergeSalesSources; denetim 21 Kasım #5)
    branchId: l.branchId,
  };
}

/**
 * Satış satırları: Satışlar'a yüklenen ModPOS listeleri; AsilPOS'a geçiş günü seçiliyse o günden itibaren AsilPOS'un
 * günlük satışları ay toplamı olarak (her gün tek kaynak; src/lib/asilpos/sales.ts). Geçiş günü yoksa AsilPOS okunmaz,
 * satırlar ve kapsam bugünkü gibi. AsilPOS gün sonları ve `till` (kasa raporları) o anki kapsamın şubesinden. `coverage`
 * görünümün listelerinin son günü (engine listPeriod), `coverageOf(kasa)` kasanın şubesininki (sayıldığı ilk gün).
 * `switchDays`: görünümün kasaları (çok şube)
 */
function mergeSales(
  db: DB,
  input: {
    switchDays: SwitchDays;
    salesLines: SalesLine[];
    coverage: Record<string, string>;
    coverageOf: (branchId: string) => Record<string, string>;
    today: string;
    till: readonly TillRow[];
    /** Yalnız "Tümü": ModPOS'ta kalan şubelerin listeleri (ortak dönem; bulgu 62) */
    others?: readonly OtherBranchList[];
  },
) {
  // Yalnız kasa raporları: AsilPOS'un yedek ay satırları (G6, source "asilpos") ve ModPOS föyü rapor değildir. AsilPOS'un
  // günleriyle yalnız sayılan AsilPOS kasalarının (geçiş günü olan) kasa raporları karşılaştırılır ("Tümü"de ModPOS'ta
  // kalan şubeninki ve geçiş günü olmayan kasanınki değil: onların listesi ModPOS listesidir; denetim 21 Kasım #5)
  const tills = new Set(countedTillIds(input.switchDays));
  const reportRows = input.till.filter((r) => isReportRow(r) && tills.has(r.branchId ?? DEFAULT_BRANCH_ID));
  // Kasa başına kasa raporlarının son günü: süren ayın sonraki AsilPOS günleri o kasanın raporu girilince sayılır (bir
  // kasanın raporu öbürünün gününü saydırmaz; "Tümü" şube görünümlerinin toplamı, inceleme 27 Kasım)
  const lastTillDays: Record<string, string> = {};
  for (const r of reportRows) {
    const b = r.branchId ?? DEFAULT_BRANCH_ID;
    if (!(b in lastTillDays) || r.date > lastTillDays[b]) lastTillDays[b] = r.date;
  }
  return mergeWithAsilpos(db, {
    switchDays: input.switchDays,
    salesLines: input.salesLines,
    coverage: input.coverage,
    coverageOf: input.coverageOf,
    today: input.today,
    lastTillDays,
    reportDays: reportRows.map((r) => r.date),
    // Z ve indirim: ModPOS listesi indirimden öncedir, liste − indirim Z ile karşılaştırılır ("%8 fazla", 23 Kasım 2026)
    zOf: (from, upto) => modposZBetween(reportRows, from, upto),
    others: input.others,
  });
}

/**
 * Veri + hesaplama motoru. `personal` (ModelOptions) varsayılan kapalı: Gelir-gider'in personel hücreleri kişi kişi metin
 * taşımaz; yalnız maaşı gören rolün ekranı `personal: can(rol, "maas")` ile açar
 */
export async function loadModel(opts: DatasetOptions & ModelOptions = {}) {
  const { personal, ...dataset } = opts;
  return createModel(await loadDataset(dataset), { personal });
}

/** URL'deki ?ay= değeri geçerli bir aysa o (YYYY-MM), değilse null */
export function monthParam(param: string | string[] | undefined): string | null {
  const v = Array.isArray(param) ? param[0] : param;
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null;
}

/**
 * URL'deki ?ay= değerini doğrular; yoksa satış verisi olan son ayı döner (bu aydan sonraki aylar, ör. ileri tarihli
 * deneme verisi, varsayılan olmaz). Kural: defaultMonthOf (src/lib/calc/insights.ts, tests/insights-month.test.ts).
 */
export function resolveMonth(param: string | string[] | undefined, model: ReturnType<typeof createModel>): string {
  return monthParam(param) ?? defaultMonthOf(model.salesMonths, [...model.monthInfo.keys()], model.ds.currentMonth ?? currentMonthTR());
}

/** Ay seçicide gösterilecek aylar (veri olan aylar + bir sonraki ay) */
export function availableMonths(model: ReturnType<typeof createModel>): string[] {
  const set = new Set<string>(model.monthInfo.keys());
  for (const m of model.salesMonths) set.add(m);
  for (const inv of model.ds.invoices) set.add(inv.date.slice(0, 7));
  for (const c of model.ds.stockCounts) set.add(c.month);
  const sorted = [...set].sort();
  if (sorted.length) {
    const last = sorted[sorted.length - 1];
    const [y, m] = last.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    sorted.push(next);
  }
  return sorted;
}
