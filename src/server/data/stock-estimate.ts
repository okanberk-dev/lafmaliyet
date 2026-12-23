import "server-only";

import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import { ALL_BRANCHES, defaultTill, kapsamKasalari, tillBranches, toplamaSubeleri, type BranchScope, tumuMu } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { settingsFromRows } from "@/lib/constants";
import { settingsAt } from "@/lib/month-settings";
import { isCountable } from "@/lib/ingredient-usage";
import { asilposSalesCountFrom } from "@/lib/asilpos/sales";
import type { Dil } from "@/lib/dil";
import { odemeKartiMetin } from "@/lib/odeme-karti-metin";
import { singleTill } from "@/lib/pos/tills";
import { addDays } from "@/lib/reminders";
import { readCoverage, SALES_COVERAGE_BRANCH_KEY, SALES_COVERAGE_KEY } from "@/lib/sales-coverage";
import { buildSiteLinkIndex, siteBranchOf } from "@/lib/site-sales/calc";
import {
  AVG_DAYS,
  displayUnit,
  estimateOnlineMonth,
  estimateStock,
  onlineMonthsNeeded,
  stockQty,
  receiptsInScope,
  recipePerUnit,
  stockAlertItems,
  type EstimateIngredient,
  type StockAlertItem,
  type StockEstimate,
} from "@/lib/stock-estimate";
import { productLabel } from "@/lib/waste";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { currentBranchScope, gorunurKutuk } from "@/server/branch-scope";
import { ekranAcikSubeler } from "@/server/ekran-tipi";
import { closedDaysBetween } from "@/server/closed-days";
import { getDb, schema as s, type DB } from "@/server/db";
import { kapsamliKisiOf, satirGorunur } from "@/server/kapsam-kosulu";
import { listBranches } from "@/server/branches";
import { cafeCategory } from "@/server/invoice-category-where";
import { switchDayOf } from "@/server/pos/tills";
import { siteLinkSecret } from "@/server/site-link";
import { loadBranchSiteSales } from "@/server/site-sales/sync";
import { loadSettingVersions } from "@/server/setting-versions";

import { loadAsilposIkram } from "./asilpos-ikram";
import { suspectFactorLine } from "./purchase-lots-query";

/**
 * Tahmini stoğun okuyucusu (docs/STOK-TAHMINI.md; hesap src/lib/stock-estimate.ts). Yalnız okur ve yalnız verilen
 * şubenin (AsilPOS kasası olan her şube; Tuzla ve Marina aynı kuralla) satırlarını: sayım, AsilPOS gün sonları ve
 * satırları, zayi ve ikram, eşikler, şubeye geldiği işaretli faturalar, şubenin online siparişleri. Stok sayımına,
 * faturalara, FIFO'ya ve mal maliyetine yazmaz. Şubenin geçiş günü boşken (kasa ModPOS ya da gün seçilmemiş) null: tahmin yok.
 */

export interface StockEstimateData {
  /** İş günü (05:00 kuralı) */
  today: string;
  /** AsilPOS'a geçiş günü (şubenin) */
  switchDay: string;
  /** AsilPOS satışlarının sayıldığı ilk gün */
  asilposFrom: string;
  estimate: StockEstimate;
}

/**
 * Şubenin tahmini stoğu; geçiş günü yoksa null. `asOf` (YYYY-MM-DD) verilirse tahmin o günün sonundaki stoktur: o
 * ayın sayımı başlangıç sayılmaz (yalnız önceki ayların), dönem o güne kadar. Kaçak raporu (docs/RAPORLAR.md) ayın son
 * günüyle okur ve ayın sayımıyla karşılaştırır. `leadDays`: eşik önerisinin tedarik süresi (Tahmini stok › Tedarik
 * süresi; verilmezse DEFAULT_LEAD_DAYS)
 */
export async function loadStockEstimate(
  branchId: string,
  db: DB = getDb(),
  now: Date = new Date(),
  opts: { asOf?: string; leadDays?: number } = {},
): Promise<StockEstimateData | null> {
  // Kimlik nereden gelirse gelsin: şubelerle sınırlı yöneticiye başka şubenin tahmini okunmaz
  if (!satirGorunur(branchId)) return null;
  const today = opts.asOf ?? businessDate(now);
  const [settingRows, settingVersions, ingredients, products, recipeRows, counts, thresholds] = await Promise.all([
    db.select({ key: s.settings.key, value: s.settings.value }).from(s.settings),
    // Fire oranı ay bazlı (docs/AYARLAR.md): tahminin günü kendi ayının oranıyla
    loadSettingVersions(db),
    db
      .select({
        id: s.ingredients.id,
        name: s.ingredients.name,
        unit: s.ingredients.unit,
        countUnit: s.ingredients.countUnit,
        category: s.ingredients.category,
        sortOrder: s.ingredients.sortOrder,
        active: s.ingredients.active,
      })
      .from(s.ingredients)
      .orderBy(asc(s.ingredients.sortOrder), asc(s.ingredients.id)),
    db
      .select({ id: s.products.id, name: s.products.name, size: s.products.size, active: s.products.active, siteMenuId: s.products.siteMenuId, siteMenuSlot: s.products.siteMenuSlot })
      .from(s.products),
    db.select({ productId: s.recipeItems.productId, ingredientId: s.recipeItems.ingredientId, qty: s.recipeItems.qty, qtyExpr: s.recipeItems.qtyExpr }).from(s.recipeItems),
    db
      .select({ month: s.stockCounts.month, ingredientId: s.stockCounts.ingredientId, qty: s.stockCounts.qty, factor: s.stockCounts.factor })
      .from(s.stockCounts)
      .where(eq(s.stockCounts.branchId, branchId)),
    db
      .select({ ingredientId: s.stockThresholds.ingredientId, qty: s.stockThresholds.qty })
      .from(s.stockThresholds)
      .where(eq(s.stockThresholds.branchId, branchId)),
  ]);
  const settings = settingsAt(settingsFromRows(settingRows), settingVersions, today.slice(0, 7));
  // Tahmin Marina'nın AsilPOS gün sonlarıyla: Marina'nın kasası AsilPOS değilse tahmin yok (öteki kasalar için tahmin ayrı
  // dilim; docs/SUBE.md › Sırada ne var). Geçiş günü Marina'nın şube ayarından (switchDayOf; çok şube)
  const switchDay = await switchDayOf(branchId, db);
  if (!switchDay) return null;

  // AsilPOS'un sayıldığı ilk gün: geçiş ayında Marina'nın ModPOS listesi varsa onun son gününden sonra (veri kümesiyle
  // aynı kural, src/lib/asilpos/sales.ts)
  const switchMonth = switchDay.slice(0, 7);
  const switchList = await db
    .select({ month: s.salesLines.month, branchId: s.salesLines.branchId })
    .from(s.salesLines)
    .where(and(eq(s.salesLines.month, switchMonth), eq(s.salesLines.branchId, branchId)))
    .limit(1);
  // Ayın satış listesinin son günü integration_state'te (src/server/actions/sales.ts writeCoverage; veri kümesi de oradan
  // okur, src/server/data/dataset.ts): settings'te aranırsa hep boş kalır ve "AsilPOS satışları şu günden beri" yanlış görünür.
  // Marina'nın kendi kaydı, kaydı olmayan ayda ortak kayıt (readCoverage): ortak kayıt son yükleyenindir, Tuzla'nın aynı aya
  // yüklediği liste sınırı kaydırırdı
  const coverageRows = await db
    .select({ key: s.integrationState.key, value: s.integrationState.value })
    .from(s.integrationState)
    .where(inArray(s.integrationState.key, [SALES_COVERAGE_KEY, SALES_COVERAGE_BRANCH_KEY]));
  const stored = (key: string) => coverageRows.find((r) => r.key === key)?.value;
  const coverage = readCoverage(stored(SALES_COVERAGE_KEY), stored(SALES_COVERAGE_BRANCH_KEY), branchId);
  // Tahminin şubesi burada AsilPOS'un şubesidir (switchDay yalnız öyleyse dolu)
  const asilposFrom = asilposSalesCountFrom(switchDay, switchList, coverage, branchId) ?? switchDay;

  // Dönem en erken AsilPOS'un sayıldığı ilk günde başlar (öncesi "AsilPOS öncesi sayım"): okumalar oradan bugüne
  const range = (col: PgColumn) => and(gte(col, asilposFrom), lte(col, today));
  // Online siparişin ayları: dönem en erken AsilPOS'un sayıldığı ilk günde, ortalamanın penceresi dünden geriye
  // AVG_DAYS gün önce başlar; hangisi eskiyse onun ayından bu aya (gerekenleri ve eksikleri saf hesap ayırır)
  const branch = siteBranchOf(branchId);
  const onlineOn = Boolean(siteLinkSecret()) && branch !== null;
  const onlineFrom = [asilposFrom, addDays(today, -AVG_DAYS)].reduce((a, b) => (b < a ? b : a));
  const [days, sales, panelWaste, ikram, purchases, closed, onlineRecords] = await Promise.all([
    db
      .select({ date: s.posDayReports.date })
      .from(s.posDayReports)
      .where(and(eq(s.posDayReports.branchId, branchId), range(s.posDayReports.date))),
    db
      .select({ date: s.posDailySales.date, posName: s.posDailySales.posName, productId: s.posDailySales.productId, isService: s.posDailySales.isService, qty: s.posDailySales.qty })
      .from(s.posDailySales)
      .where(and(eq(s.posDailySales.branchId, branchId), range(s.posDailySales.date))),
    db
      .select({
        date: s.wasteEntries.date,
        kind: s.wasteEntries.kind,
        productId: s.wasteEntries.productId,
        ingredientId: s.wasteEntries.ingredientId,
        name: s.wasteEntries.name,
        qty: s.wasteEntries.qty,
        factor: s.wasteEntries.factor,
      })
      .from(s.wasteEntries)
      .where(and(eq(s.wasteEntries.branchId, branchId), range(s.wasteEntries.date))),
    loadAsilposIkram(db, singleTill(branchId, switchDay), { from: asilposFrom, to: today }, branchId),
    receiptLots(db, asilposFrom, today, branchId),
    closedDaysBetween(asilposFrom, addDays(today, -1), db, branchId),
    onlineOn && branch ? loadBranchSiteSales(branch, onlineMonthsNeeded(onlineFrom, today, 0), db) : Promise.resolve([]),
  ]);

  const byProduct = new Map(products.map((p) => [p.id, p]));
  const siteIndex = buildSiteLinkIndex(products);
  const nameOf = (id: number | null) => {
    const p = id !== null ? byProduct.get(id) : undefined;
    return p ? productLabel(p) : null;
  };
  // Sayım listesindekiler (motorla aynı kural, isCountable): sayım birimi olan aktif malzeme ya da aktif reçetede geçen
  const inActiveRecipe = new Set(recipeRows.filter((r) => byProduct.get(r.productId)?.active).map((r) => r.ingredientId));
  const listed: EstimateIngredient[] = ingredients.filter((i) => isCountable(i, inActiveRecipe.has(i.id)));

  const estimate = estimateStock({
    branchId,
    today,
    asilposFrom,
    receivedDays: days.map((d) => d.date),
    closedDays: closed,
    ingredients: listed,
    counts,
    purchases,
    sales: sales.map((x) => ({ ...x, productName: nameOf(x.productId) })),
    panelWaste,
    asilposWaste: ikram.lines.map((l) => ({ date: l.date, kind: l.kind, posName: l.posName, productId: l.productId, productName: nameOf(l.productId), isService: l.isService, qty: l.qty })),
    // Kasadan geçmeyen online siparişler (site bağlantısı yoksa düşülmez, uyarı da yok)
    online: onlineOn ? { months: onlineRecords.map((r) => estimateOnlineMonth(r, siteIndex, products)) } : null,
    leadDays: opts.leadDays,
    recipe: recipePerUnit(recipeRows, settings),
    fireRate: settings.fire,
    fireExcludesPackaging: settings.fireExcludesPackaging,
    thresholds: new Map(thresholds.map((t) => [t.ingredientId, t.qty])),
  });
  return { today, switchDay, asilposFrom, estimate };
}

/**
 * Şubeye geldiği işaretli faturaların hammaddeye düşen miktarları, fatura ve hammadde başına (kendi biriminde; iade
 * faturasında eksi). Süzgeç stok değerlemenin partileriyle aynı: Paraşüt kaleminin bağlantısı, kafe dışı fatura ve
 * çarpanı şüpheli kalem girmez (src/server/data/purchase-lots-query.ts).
 */
async function receiptLots(db: DB, from: string, to: string, branchId: string) {
  const bl = s.parasutBillLines;
  const inv = s.invoices;
  const ln = s.parasutProductLinks;
  const rows = await db
    .select({
      invoiceId: inv.id,
      ingredientId: ln.ingredientId,
      date: inv.date,
      qty: sql<number>`sum(${bl.quantity} * ${ln.factor})`.mapWith(Number),
    })
    .from(bl)
    .innerJoin(inv, eq(inv.id, bl.invoiceId))
    .innerJoin(ln, eq(ln.productKey, bl.productKey))
    .where(
      and(
        // Faturanın şubesi tek kaynak (invoices.branch_id; docs/SUBE.md › Faturanın şubesi): işletme geneli ve şubesi
        // seçilmemiş fatura hiçbir şubenin tahminine girmez
        eq(inv.branchId, branchId),
        gte(inv.date, from),
        lte(inv.date, to),
        cafeCategory(inv.category),
        sql`not ${suspectFactorLine(bl)}`,
      ),
    )
    .groupBy(inv.id, ln.ingredientId, inv.date);
  return rows.filter((r) => Number.isFinite(r.qty));
}

/**
 * Tahmini stok ekranının, Kaçak raporunun ve asistanın şubesi (şube başına, docs/STOK-TAHMINI.md): seçili şube; tek kasa
 * açıksa o; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa şube sorulur (`ask`; Stok sayımı'yla aynı kural,
 * `defaultTill`). Şubesine kilitli personelin seçimi zaten kendi şubesidir. Soru ve "tek kasa" kişinin görebildiği şubelerle
 * (KP-56 kural b, `gorunurKutuk`): şubesiz personele mağaza ve yurt dışı şubesi sorulmaz; görebildiği tek kasa kalınca o açılır.
 */
export type StockBranchPick = { id: string; name: string } | { ask: true; tills: { id: string; name: string }[] };

export async function pickStockBranch(db: DB = getDb(), opts: { ekran?: string } = {}): Promise<StockBranchPick> {
  const [scope, kutuk] = await Promise.all([currentBranchScope(), listBranches(db)]);
  const branches = await gorunurKutuk(kutuk);
  // `ekran` verilirse (Tahmini stok) yalnız ekranın açık olduğu şubeler sorulur ve sayılır (`ekranAcikSubeler`, sayfanın
  // kapısıyla aynı kural): kafe ekranında mağazanın düğmesi yok, tek kafe + mağazada soru yok. Seçili şube bugünkü gibi
  // kendisidir (ekranı kapalıysa sayfanın kapısı zaten durdurur)
  // para-kapsamı: tillBranches yalnız seçimin bir kasa olup olmadığına bakar, toplama yok; sorulan liste toplamaSubeleri'yle
  const sorulan = opts.ekran && !tillBranches(branches).some((b) => b.id === scope) ? ekranAcikSubeler(opts.ekran, branches) : branches;
  const id = defaultTill(scope, sorulan);
  // Şubelerle sınırlı yöneticinin şubelerinin hiçbirinde ekran (ya da kasa) yoksa varsayılan şubeye (Tuzla) düşülmez: seçenek yok
  if (id !== null && kapsamliKisiOf() && !sorulan.some((b) => b.id === id && b.kind === "fiziksel")) return { ask: true, tills: [] };
  // "Tümü"de sorulan şubeler ana para grubunun kasaları (P4; seçicinin "Tümü" grubu): yabancı para birimli şube seçiciden seçilir
  if (id === null) return { ask: true, tills: toplamaSubeleri(sorulan).map((b) => ({ id: b.id, name: b.name })) };
  return { id, name: branches.find((b) => b.id === id)?.name ?? id };
}

/** Kartın satırı: hangi şubenin malzemesi (tek şubede null) */
export type StockAlertCardItem = StockAlertItem & { branch: string | null };

/** Kartın verisi (Genel bakış, Bugün): kritik kalem varsa; yoksa null */
export interface StockAlertData {
  items: StockAlertCardItem[];
  more: number;
  total: number;
  /** Kartın altındaki şube adı: "Marina", birden çok şubede "Tuzla ve Marina" */
  label: string;
  /** Satırlardan biri sürekli stoktan (defter) mi (ST1-5b): kart "tahmini" demez, Eldeki stok'a bağlanır */
  ledger: boolean;
}

/**
 * Kart seçime göre: şube seçiliyken şubenin; "Tümü"de geçiş günü seçilmiş bütün kasaların kritik kalemleri (satırda şube
 * adıyla). Online kanal seçiliyken (kanalın stoğu yoktur) hiçbir şey okunmaz. Tahmini olmayan şube (geçiş günü yok)
 * karta girmez.
 */
export async function loadStockAlert(opts: { amounts?: boolean; dil?: Dil } = {}): Promise<StockAlertData | null> {
  const amounts = opts.amounts ?? true;
  const dil = opts.dil ?? "tr";
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  // "Tümü"de ana para birimindeki kasalar (P4: kart yabancı para birimli şubenin kalemlerini Tümü'de toplamaz)
  const chosen = kapsamKasalari(scope, branches);
  if (!chosen.length) return null;
  // Sürekli stoğu açık şube (ST1-5b, §11.3): uyarı defterden (eldeki ≤ asgari seviye, ya da bitti); öbür şube Tahmini stok'tan
  const open = new Set(
    // para-kapsamı: kimlikler kapsamKasalari'ndan ("Tümü"de ana para birimindeki kasalar)
    (await getDb().select({ branchId: s.stockLedgerPeriods.branchId }).from(s.stockLedgerPeriods).where(and(eq(s.stockLedgerPeriods.status, "acik"), inArray(s.stockLedgerPeriods.branchId, chosen.map((b) => b.id))))).map(
      (r) => r.branchId,
    ),
  );
  const { loadLedgerView } = await import("./stok-defteri");
  const { ledgerAlertText } = await import("@/lib/stok-defteri/uyari");
  const reads = await Promise.all(
    chosen.map(async (b) => {
      if (open.has(b.id)) {
        const alerts = (await loadLedgerView(b.id, undefined, { dil })).alerts;
        return { name: b.name, ledger: true, total: alerts.length, items: alerts.map((a) => ({ ingredientId: a.ingredientId, name: a.name, text: ledgerAlertText(a, amounts, dil) })) };
      }
      const data = await loadStockEstimate(b.id);
      const critical = data?.estimate.critical ?? [];
      return { name: b.name, ledger: false, total: critical.length, items: stockAlertItems(critical, critical.length, dil).items };
    }),
  );
  const withData = reads.filter((r) => r.total > 0);
  if (!withData.length) return null;
  const many = withData.length > 1;
  const total = withData.reduce((n, r) => n + r.total, 0);
  const items = withData.flatMap((r) => r.items.map((i) => ({ ...i, branch: many ? r.name : null }))).slice(0, 4);
  const names = withData.map((r) => r.name);
  const label = names.length > 1 ? odemeKartiMetin(dil).ve(names.slice(0, -1).join(", "), names[names.length - 1]) : names[0];
  return { items, more: Math.max(0, total - items.length), total, label, ledger: withData.some((r) => r.ledger) };
}

/** Faturanın şubesi kartının satırı (yönetici; tutar yok) */
export interface ReceiptInvoice {
  id: number;
  date: string;
  supplier: string;
  /** Faturanın şubesi (invoices.branch_id); işletme geneli ya da seçilmediyse null */
  branchId: string | null;
  /** Bilinçli işletme geneli (hiçbir şubenin tahminine girmez) */
  companyWide: boolean;
  /** Hammaddeler ve miktarları ("Süt 24 LT"), en çok üçü */
  items: string[];
  more: number;
}

/** Kartta en çok kaç fatura listelenir */
export const RECEIPT_LIMIT = 100;

/** Faturanın şubesi kartı: listelenen faturalar ve dönemin bütün sayıları (liste kesilse de) */
export interface ReceiptList {
  invoices: ReceiptInvoice[];
  /** Dönemin hammaddeye bağlı kalemi olan bütün faturaları (şube seçiliyken listeye girenler) */
  total: number;
  /** Bunlardan şubesi seçilmemiş olanlar (hiçbir şubenin tahminine girmez) */
  unassigned: number;
  /**
   * Şube seçiliyken listede olmayanlar (şube ayrımı parça 5): öbür şubeye ve işletme geneline seçilmiş faturalar ("N
   * fatura başka şubede"). "Tümü"de 0
   */
  elsewhere?: { branches: number; shared: number };
}


/**
 * Dönemin (`from` – `to`) hammaddeye bağlı kalemi olan faturaları ve seçilmiş şubeleri (yönetici; Tahmini stok ›
 * Marina'ya gelen faturalar). Süzgeç stok değerlemenin partileriyle aynı. Önce şubesi seçilmeyenler (iş bekleyen), sonra
 * seçilmişler, ikisi de en yeni önce; en çok RECEIPT_LIMIT. Sayılar kesilmeden önce bütün dönemden (bulgu 42: liste
 * 100'de sessizce kesiliyor, sayaç da yalnız ilk 100'ü sayıyordu; dönem uzunsa eski seçilmeyen fatura görünmüyordu).
 */
export async function loadReceiptInvoices(from: string, to: string, db: DB = getDb(), limit = RECEIPT_LIMIT, scope: BranchScope = ALL_BRANCHES, dil: Dil = "tr"): Promise<ReceiptList> {
  const bl = s.parasutBillLines;
  const inv = s.invoices;
  const ln = s.parasutProductLinks;
  const hepsi = await db
    .select({
      id: inv.id,
      date: inv.date,
      supplier: inv.supplier,
      branchId: inv.branchId,
      companyWide: inv.companyWide,
      ingredientId: ln.ingredientId,
      qty: sql<number>`sum(${bl.quantity} * ${ln.factor})`.mapWith(Number),
    })
    .from(bl)
    .innerJoin(inv, eq(inv.id, bl.invoiceId))
    .innerJoin(ln, eq(ln.productKey, bl.productKey))
    .where(and(gte(inv.date, from), lte(inv.date, to), cafeCategory(inv.category), sql`not ${suspectFactorLine(bl)}`))
    .groupBy(inv.id, inv.date, inv.supplier, inv.branchId, inv.companyWide, ln.ingredientId)
    .orderBy(desc(inv.date), desc(inv.id));
  // Şubelerle sınırlı yönetici: öbür şubenin ve (işletme geneli onun değilse) şubesi seçilmemiş faturanın satırı da sayısı da yok
  const kapsam = kapsamliKisiOf();
  const rows = kapsam ? hepsi.filter((r) => yoneticiSubeyiGorur(kapsam, r.branchId)) : hepsi;
  const ids = [...new Set(rows.map((r) => r.ingredientId))];
  const ings = ids.length
    ? await db.select({ id: s.ingredients.id, name: s.ingredients.name, unit: s.ingredients.unit, countUnit: s.ingredients.countUnit }).from(s.ingredients).where(inArray(s.ingredients.id, ids))
    : [];
  const ingById = new Map(ings.map((i) => [i.id, i]));
  const out = new Map<number, ReceiptInvoice & { all: string[] }>();
  for (const r of rows) {
    const ing = ingById.get(r.ingredientId);
    if (!ing || !Number.isFinite(r.qty)) continue;
    const cur = out.get(r.id) ?? { id: r.id, date: r.date, supplier: r.supplier, branchId: r.branchId ?? null, companyWide: r.companyWide, items: [], more: 0, all: [] };
    cur.all.push(`${ing.name} ${stockQty(r.qty, displayUnit(ing), dil)}`);
    out.set(r.id, cur);
  }
  const { shown: list, elsewhere } = receiptsInScope([...out.values()], scope);
  // Şubesi seçilmemiş: ne şube ne işletme geneli (işletme geneli bilinçli bir seçimdir, iş beklemez)
  // yönetici-kapsamı: sube liste kişinin şubelerine süzüldü (yukarıda)
  const isOpen = (i: { branchId: string | null; companyWide: boolean }) => i.branchId === null && !i.companyWide;
  const open = list.filter(isOpen);
  const ordered = [...open, ...list.filter((i) => !isOpen(i))];
  return {
    invoices: ordered.slice(0, Math.max(0, limit)).map(({ all, ...x }) => {
      const sorted = all.sort((a, b) => a.localeCompare(b, "tr"));
      return { ...x, items: sorted.slice(0, 3), more: Math.max(0, sorted.length - 3) };
    }),
    total: list.length,
    unassigned: open.length,
    ...(tumuMu(scope) ? {} : { elsewhere }),
  };
}
