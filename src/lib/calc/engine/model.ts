import { aylarToplami } from "../../money";
import { monthSettingsResolver } from "../../month-settings";
import type { Dataset, Settings } from "../types";
import { currentMonthTR } from "./yardimcilar";
import type { ModelOptions, PnlMonthCalc } from "./model-tanimlari";
import { type AyKurallari, temelBolumu } from "./model-temel";
import { posKomisyonuBolumu } from "./model-pos-komisyonu";
import { receteAdetBolumu } from "./model-recete-adet";
import { siteSatislariBolumu } from "./model-site-satislari";
import { urunlerBolumu } from "./model-urunler";
import { satislarBolumu } from "./model-satislar";
import { personelSabitBolumu } from "./model-personel-sabit";
import { stokBolumu } from "./model-stok";
import { harcamalarBolumu } from "./model-harcamalar";
import { malMaliyetiBolumu } from "./model-mal-maliyeti";
import { ciroKdvBolumu } from "./model-ciro-kdv";
import { gelirGiderBolumu } from "./model-gelir-gider";
import { gelirGiderSatirlariBolumu } from "./model-gelir-gider-satirlari";

export type Model = ReturnType<typeof createModel>;

/** Yıl toplamı olmayan Gelir-gider satırları: stok bir andaki değerdir, toplanmaz */
export const NO_YEAR_TOTAL: ReadonlySet<string> = new Set(["stock:opening", "stock:closing"]);

/**
 * Gelir-gider satırının verilen aylardaki toplamı (ekranın yıl sütunu ve çalışma kitabının "YILI" sütunu; tek kaynak, EX1
 * PR 6). Hangi ayların sayılacağı çağıranın kararıdır. Oranlar (`ratio:*`) toplamların bütün ciroya (ModPOS + online)
 * oranı; stok satırları toplanmaz (null); bütün aylar boşsa null. Toplama ayın kuralıyla: sürüm 1 ayları ham, tek kuruş
 * ayları tamsayı kuruşta (EX1 PR 11c, src/lib/money.ts › aylarToplami)
 */
export function pnlYearValue(model: Pick<Model, "pnlValue" | "tekKurusAt">, calcs: readonly PnlMonthCalc[], key: string): number | null {
  if (key.startsWith("ratio:")) {
    const rn = aylarToplami(model.tekKurusAt, calcs.map((c) => ({ month: c.month, v: c.revenueTotalNet ?? 0 })));
    if (!rn) return null;
    const of = key.slice(6);
    const numerator = pnlYearValue(model, calcs, of === "expenses" ? "total:expenses" : of === "profit" ? "profit" : `total:${of}`);
    return numerator === null ? null : numerator / rn;
  }
  if (NO_YEAR_TOTAL.has(key)) return null;
  const vals = calcs.map((c) => model.pnlValue(c, key).value);
  if (vals.every((v) => v === null)) return null;
  return aylarToplami(model.tekKurusAt, calcs.map((c, i) => ({ month: c.month, v: vals[i] ?? 0 })));
}

/**
 * Hesap modeli: ayın kurallarını kurar, sonra bölümleri (model-*.ts) sırayla. Her bölüm kendinden önceki bölümlerin
 * işlevlerini alır; sıra bağımlılık sırasıdır
 */
export function createModel(ds: Dataset, opts: ModelOptions = {}) {
  const personal = opts.personal === true;
  /** Bu ayın ayarları: ürün kartı, reçete maliyeti, önerilen fiyat ve bugünün listeleri bununla */
  const st = ds.settings;
  /**
   * Ayın ayarları (docs/AYARLAR.md, src/lib/month-settings.ts): KDV, komisyon, kartlı oran, fire, SGK oranları, yemek
   * kartı ve alış KDV'leri o ayda geçerli sürümden. Ayın kâr-zararı, personeli, POS komisyonu ve tüketimi bununla: bir
   * oran "şu aydan itibaren" değişince önceki aylar değişmez. Sürüm yoksa her ay `st`; bu ay her zaman `st`
   */
  const resolveMonth = monthSettingsResolver(ds.settingsBase ?? st, ds.settingVersions);
  const stNow = ds.currentMonth ?? currentMonthTR();
  const stOf = (month: string): Settings => (month === stNow || !ds.settingVersions?.length ? st : resolveMonth(month));
  /**
   * Ayın hesap kuralı sürümü (EX1 PR 8; `hesapSurumu` ay ayarı, docs/AYARLAR.md §7): rakam değiştiren kuralın ayda işleyip
   * işlemeyeceğini söyler. Kural koduna yalnız `tekKurus` (sürüm ≥ 2) ve `yasalBordro` (sürüm ≥ 3) aracılığıyla bakılır
   * (tests/hesap-kurali-surumu.test.ts)
   */
  const calcVersionOf = (month: string): number => stOf(month).hesapSurumu;
  /**
   * Sürüm 2: tek kuruş politikası (EX1 PR 9; docs/hesap-sozlesmesi.md §12). Ayın sürümü 2 ve üstüyse motorun ürettiği
   * çıktı tutarı (Gelir-gider hücresi, şube-ay POS komisyonu, ciro KDV hariç) kuruşa yuvarlanır, toplamlar yuvarlanmış
   * tutarlardan tamsayı kuruşta alınır, Satışlar'ın kartsız ay komisyonu Gelir-gider'in tutarını satırlara paylaştırır ve
   * kasadan gelen paylar tutarlardan türetilir. Sürüm 1 aylar (kapalı aylar dahil) bölümlerdeki "sürüm 1" dallarından, bugünkü
   * ham yoldan geçer: o dallar silinmez (kapanışta sürüm 2 ile kapanmış ay olabilir ama sürüm 1 ayları da vardır).
   * Ara değerler (stok, devir, ürün maliyeti, maliyet oranı, oranlar) her sürümde ham kalır; yuvarlama yalnız çıktıdadır
   */
  const tekKurus = (month: string): boolean => calcVersionOf(month) >= 2;
  /**
   * Sürüm 3: personel maliyeti yasal bordrodan (EX1 PR 10; sürüm 2'nin bütün kurallarını da taşır). Ayın sürümü 3 ve
   * üstüyse tam zamanlı kişinin brütü, işçi kesintileri ve işveren payları Ayarlar'daki SGK oranlarıyla değil, yılın
   * bordro kuralıyla ve yıl içi önceki ayların kümülatif matrahıyla hesaplanır (legalInputOf, staffCost › legal). Gün
   * oranı, part-time ve yemek kartı aynı kalır. Sürüm 1 ve 2 aylar bugünkü basit netten brütle
   */
  const yasalBordro = (month: string): boolean => calcVersionOf(month) >= 3;

  const kural: AyKurallari = { st, stOf, tekKurus, yasalBordro };
  const temel = temelBolumu(ds);
  const pos = posKomisyonuBolumu(kural, temel);
  const recete = receteAdetBolumu(kural, temel);
  const site = siteSatislariBolumu(kural, temel, recete);
  const urunler = urunlerBolumu(kural, temel, recete);
  const satislar = satislarBolumu(kural, temel, pos, recete, site, urunler);
  const personel = personelSabitBolumu(kural, temel, pos);
  const stok = stokBolumu(kural, temel, urunler);
  const harcamalar = harcamalarBolumu(temel, personel);
  const malMaliyeti = malMaliyetiBolumu(kural, temel, urunler, satislar, stok, harcamalar);
  const ciro = ciroKdvBolumu(kural, temel, satislar);
  const gelirGider = gelirGiderBolumu(kural, temel, pos, site, satislar, personel, harcamalar, malMaliyeti, ciro, personal);
  const satirlar = gelirGiderSatirlariBolumu(kural, temel, pos, site, personel, harcamalar, gelirGider);

  return {
    /**
     * Bu ayın ayarları. Yalnız bugüne ait şeyler bununla okunur: ürün kartı, reçete maliyeti, önerilen fiyat, fiyat
     * onayları, yeni malzemeye önerilen alış KDV'si, kasa fiyat listesi, Ayarlar formu ve ileriye dönük nakit planı.
     * Bir ayın rakamı ve metni (Gelir-gider, Genel bakış, Satışlar, Sayım, Maaşlar, Tutarlılık, dışa aktarım) `settingsAt(ay)`
     * ile okunur (docs/AYARLAR.md §2)
     */
    settings: st,
    /** Ayın ayarları (ay bazlı anahtarlar o ayda geçerli sürümden; docs/AYARLAR.md) */
    settingsAt: stOf,
    /** Ayın hesap kuralı sürümü (kurallar tekKurus ve yasalBordro bayraklarından bakar) */
    hesapSurumuAt: calcVersionOf,
    /** Ayda personel maliyeti yasal bordrodan mı (hesap kuralı sürümü 3; Maaşlar'ın SGK oranları o ayda salt okunur) */
    yasalBordroAt: yasalBordro,
    /** Sürüm 3 ayında tam zamanlı kişinin bordro bağlamı (Maaşlar ekranı aynı tutarı staffCost › legal ile bulur); yoksa null */
    legalInputOf: personel.legalInputOf,
    legalStartAssumed: personel.legalStartAssumed,
    /** Şubenin ilk satış ayı (sürüm 3'te işe başlama ayı boş kişinin yasal bordrosunun başı; Ayarlar önizlemesine gider) */
    firstSalesMonthOf: personel.firstSalesMonthOf,
    /**
     * Ay tek kuruş politikasında mı (sürüm ≥ 2): kural kodunun baktığı tek bayrak. Dışa aktarım ve muhasebe paketi kendi
     * toplamlarını bununla `money.ts`'in `ayKurus` / `ayToplam`'ından alır (EX1 PR 11c): sürüm 1 ayında bugünkü çıktı aynen
     */
    tekKurusAt: tekKurus,
    /** Şubenin ayda geçerli banka POS oranı (kütükte olmayan şube Ayarlar'daki komisyonla) */
    posRateAt: pos.posRateOf,
    ds,
    unitCost: urunler.unitCost,
    ingById: temel.ingById,
    catById: temel.catById,
    productById: temel.productById,
    itemsByProduct: temel.itemsByProduct,
    categories: urunler.sortedCategories,
    products: urunler.products,
    activeProducts: urunler.activeProducts,
    computeProduct: urunler.computeProduct,
    evalQty: recete.evalQty,
    usedIn: urunler.usedIn,
    /** Yalnız aktif ürünlerin reçeteleri: "hiçbir (aktif) reçetede yok" ve sayım listesi */
    usedInActive: urunler.usedInActive,
    monthInfo: temel.monthInfo,
    /** Ayın kartlı satış oranı ve kaynağı (elle, kasa raporlarından ya da Ayarlar) */
    cardShareOf: pos.cardShareOf,
    /** Banka POS komisyonunun kart payı: yemek kartı hariç (kasa raporu olan ayda; E-43) */
    bankShareOf: pos.bankShareOf,
    /** Banka POS komisyonu: Σ şube (kart × şubenin oranı); kasa kartı olmayan ayda null (kartsız ay formülü). İki sayfada aynı */
    posCommission: pos.posCommission,
    /** Satışlar'ın banka POS komisyonu: süren ayda listenin dönemiyle (SalesPosCommission) */
    salesPosCommission: satislar.salesPosCommission,
    salesCommissionIsPnl: satislar.salesCommissionIsPnl,
    salesMonths: temel.salesMonths,
    monthSales: satislar.monthSales,
    /** Süren ayda yapıştırılan satış listesinin dönemi (kasa raporlarından kısaysa; yoksa null) */
    listPeriod: satislar.listPeriod,
    /** Ayın satış listesinden düşülecek indirim: yalnız ModPOS listesi günlerininki (AsilPOS satırları indirimden sonra) */
    listDiscounts: satislar.listDiscounts,
    /**
     * Ayın "aynı gider iki kez" bulguları: sabit gider kalemi aynı adla fatura, harcama ya da elle hücre olarak da sayılıyor
     * (duplicate-expense.ts; Genel bakış uyarısı ve Gelir-gider hücresinin işareti)
     */
    duplicateExpenses: gelirGider.duplicateExpenses,
    /** Ayın online satışı reçeteye göre (gelir, malzeme, brüt kâr); çekilmemiş ayda null */
    onlineMonth: satislar.onlineMonth,
    /** Online satışın ürün başına adedi (eşlenen kafe satırları ve seçenek ürünleri) */
    onlineSold: site.onlineSold,
    soldByProduct: recete.soldByProduct,
    ingredientUsage: recete.ingredientUsage,
    recordedUsage: recete.recordedUsage,
    /** Sayılan zayi ve ikram kayıtları: panelinkiler (AsilPOS gününde ürün ikramı hariç) ve AsilPOS'un ikramı */
    countedWaste: recete.countedWaste,
    wasteCost: urunler.wasteCost,
    wasteSummary: urunler.wasteSummary,
    /** laffogato.net online satışları: ayın kaydı, ürünlere eşlenen satırlar, tüketim ve KDV hariç gelir */
    siteSales: site.siteSalesOf,
    siteLines: site.siteLines,
    onlineUsage: site.onlineUsage,
    siteRevenue: site.siteRevenueOf,
    /** Online satışı çekilmiş aylar */
    siteMonths: [...site.siteByMonth.keys()].sort(),
    /** "Bu ay" (YYYY-MM, Türkiye saati) */
    currentMonth: temel.currentMonth,
    /** Verisi olan ilk ay */
    firstDataMonth: temel.firstDataMonth,
    /** Bu ayın personel toplamı (listeler); belirli bir ay için personnelFor(ay) */
    personnel: personel.personnel,
    personnelFor: personel.personnelFor,
    /** Bu ay hesaba giren sabit giderler, bu ayın tutarıyla; belirli bir ay için fixedInMonth(ay) */
    activeFixed: personel.activeFixed,
    fixedInMonth: personel.fixedInMonth,
    /** Sabit giderin o aydaki dönemi ve tutarı: fixedAtMonth(kalem, "2026-11") */
    fixedAtMonth: personel.fixedAtMonth,
    /** Personelin o aydaki maaşı: staffAtMonth(kişi, "2026-11") */
    staffAtMonth: personel.staffAtMonth,
    /** Part-time kişinin aydaki çağrıldığı gün (Vardiya; bağlantısızsa null; `planned`: ayın bütün planı) */
    calledDaysOf: personel.calledDaysOf,
    /** AsilPOS'ta çalıştığı gün (LM-4b): `asilposDaysOf` bilgi (süren ayda bugüne kadar), `asilposMealDaysOf` yemek kartının günü (yalnız biten ay) */
    asilposDaysOf: personel.asilposDaysOf,
    asilposMealDaysOf: personel.asilposMealDaysOf,
    asilposUnseenOf: personel.asilposUnseenOf,
    strayPartTimeShifts: personel.strayPartTimeShifts,
    /** Bütün sabit giderler (bitmiş / başlamamış dahil), bugünkü tutar + geçmiş */
    fixedList: personel.fixedList,
    /** Bütün personel (ayrılmış / başlamamış dahil), bugünkü maaş + geçmiş */
    staffList: personel.staffList,
    /** Bu ayın standart sabit gider toplamı; belirli bir ay için fixedStandardTotalFor(ay) */
    fixedStandardTotal: personel.fixedStandardTotal,
    fixedStandardTotalFor: personel.fixedStandardTotalFor,
    /** Şube seçiliyken standart sabit gidere girmeyen işletme geneli kalemler (bilgi); "Tümü"de 0 */
    fixedStandardSharedFor: personel.fixedStandardSharedFor,
    /** O ayın şubenin hesabına giren sabit giderleri ("Tümü"de hepsi; şube seçiliyken işletme geneli hariç) */
    fixedOwnInMonth: personel.fixedOwnInMonth,
    rentStopajMonthly: personel.rentStopajMonthly,
    stockSheet: stok.stockSheet,
    /** Malzemenin ay sonu FIFO katmanları ve havuzu, Ayarlar'daki başlangıç ayıyla */
    fifoLayers: stok.fifoLayers,
    /** Aynısı başka bir başlangıç ayıyla (null: zincir kesilmez) */
    fifoLayersFrom: stok.fifoLayersFrom,
    /** Stok değerleme başlangıcı (Ayarlar; null = her ay ay sonu fiyatı) */
    fifoStart: stok.fifoStart,
    valuationPreview: stok.valuationPreview,
    /** Sayım girilmiş aylar (sıralı) */
    countedMonths: [...stok.countsByMonth.keys()].sort(),
    /** Sayımın birim fiyatı: ayın sonunda geçerli fiyat (kapanmış ay sonraki zamla değişmez); FIFO'da fallback */
    unitCostAtMonthEnd: urunler.unitCostAtMonthEnd,
    countInBaseUnit: stok.countInBaseUnit,
    sameCountBranches: stok.sameCountBranches,
    closingStock: malMaliyeti.closingStock,
    /** Ayın reçeteye göre mal tüketimi (mal maliyetinin tahmini ve sayım aralığı dağıtımının ağırlığı) */
    cogsConsumption: malMaliyeti.cogsConsumption,
    invoicesByMonth: harcamalar.invoicesByMonth,
    goodsPurchases: harcamalar.goodsPurchases,
    pnlMonth: gelirGider.pnlMonth,
    posNet: ciro.posNet,
    pnlRowDefs: satirlar.pnlRowDefs,
    pnlValue: satirlar.pnlValue,
    /** Aylık harcama kategorileri (sıralı) ve bir aydaki tutarları */
    expenseCategories: harcamalar.expenseCats,
    expenseAmounts: harcamalar.expenseAmounts,
    expenseExpected: harcamalar.expenseExpected,
    /** Her ay girilen harcamaların bir ayın başabaşına ve tahminine giren tutarı (E-13) */
    monthlyExpensePlan: harcamalar.monthlyExpensePlan,
    /** Başabaşın sabit gideri: standart aylık sabit gider + her ay girilen harcamalar */
    breakEvenFixedFor: harcamalar.breakEvenFixedFor,
    closedDaysOf: harcamalar.closedDaysOf,
  };
}
