/**
 * Tahmini stok ve kritik stok uyarısı (docs/STOK-TAHMINI.md). Saf: veritabanı yok; okuyucu
 * src/server/data/stock-estimate.ts, ekran src/app/panel/sayim/tahmini/, testler tests/stok-tahmini.test.ts.
 *
 * AsilPOS kasası olan her şube için (Tuzla ve Marina aynı kuralla, kendi verisiyle): satış gün gün yalnız AsilPOS'tan gelir; ModPOS'un listesi aylıktır, gün gün
 * bölünemez. Her malzeme için, malzemenin kendi biriminde (gr, ml, adet, dilim):
 *
 *   tahmini = son sayım + şubeye gelen faturalı alış − (AsilPOS satışı + kasadan geçmeyen online sipariş) reçeteye
 *             göre × (1 + genel fire) − zayi ve ikram
 *
 * "Kaç gün yeter" son günlerin ortalama günlük kullanımıyla; eşik önerisi günlük kullanım × (tedarik süresi + emniyet
 * günü). Öneri yalnız önerir: eşiği yönetici kaydeder.
 *
 * Stok sayımına, FIFO değerlemeye, mal maliyetine ve Tutarlılık'a dokunmaz: yalnız okuduklarıyla hesaplar.
 */

import { type BranchScope, kapsamIcerir, tumuMu } from "./branches";
import { countFactor } from "./calc/engine";
import { evaluateExpression } from "./calc/expr";
import type { CountUnit, RecipeItem, Settings, Unit } from "./calc/types";
import { PACKAGING_CATEGORY } from "./constants";
import { panelWasteCounts } from "./asilpos/ikram";
import { missingAsilposDays } from "./asilpos/status";
import type { Dil } from "./dil";
import { miktarBirimi } from "./dil/birim";
import { belirsizMi, ortakBicim } from "./dil/ortak-bicim";
import { belirsizSozu } from "./dil/sayi-metin";
import { odemeKartiMetin } from "./odeme-karti-metin";
import { tillDayKey } from "./pos/tills";
import { addDays, shiftMonth, todayTR } from "./reminders";
import { OPTION_KINDS, OPTION_PRODUCTS, optionProductId, optionTotals, productForLine, sizeLabel } from "./site-sales/calc";
import type { SiteSalesMonth } from "./site-sales/schema";
import { sayimOrtakMetin } from "./sayim-metin";

/**
 * Bir şubenin tahmini stoğu ve Kaçak raporu yokken yerindeki metin: şubenin kasası AsilPOS değil ya da AsilPOS'a geçiş günü
 * seçilmemiş (tahmin yalnız AsilPOS'un gün sonlarıyla hesaplanır; panel asistanının stok_tahmini aracı ve Kaçak raporu da
 * aynı metni söyler)
 */
export const stockEstimateOtherBranch = (dil: Dil = "tr") => sayimOrtakMetin(dil).tahmin.buSubeIcinTahmini;
export const STOCK_ESTIMATE_OTHER_BRANCH = stockEstimateOtherBranch();

/** Ekranın adresi (Stok sayımı'nın alt ekranı: personel de açar, src/lib/roles.ts) */
export const STOCK_ESTIMATE_PATH = "/panel/sayim/tahmini";

// ---------------------------------------------------------------- Girdi

/** Listedeki malzeme (sayım listesindekiler: sayım birimi olan aktif ya da aktif reçetede geçen) */
export interface EstimateIngredient {
  id: number;
  name: string;
  /** Kendi birimi: reçete, zayi ve alış bu birimde */
  unit: Unit;
  /** Sayım birimi (KG, LT, ADET, DİLİM): ekran ve eşik bu birimde */
  countUnit: CountUnit | null;
  category: string;
  sortOrder: number;
}

/** Şubenin bir ayın sonundaki sayımı (stock_counts) */
export interface EstimateCount {
  month: string;
  ingredientId: number;
  qty: number;
  /** Sayıldığı birimin çarpanı (KG/LT 1000); eski satırda boş: bugünkü sayım biriminin çarpanı */
  factor: number | null;
}

/** Şubeye geldiği işaretli faturanın bir hammaddeye düşen miktarı (kendi biriminde; iade faturasında eksi) */
export interface EstimatePurchase {
  invoiceId: number;
  ingredientId: number;
  /** Fatura tarihi (YYYY-MM-DD) */
  date: string;
  qty: number;
}

/** AsilPOS'un bir gün sonu satırı (pos_daily_sales, şubenin) */
export interface EstimateSale {
  date: string;
  posName: string;
  productId: number | null;
  /** Paneldeki adı ("Latte M"); atlanan satırın adında kullanılır, yoksa POS adı */
  productName?: string | null;
  isService: boolean;
  qty: number;
}

/** Panele girilmiş zayi ya da ikram (şubenin) */
export interface EstimatePanelWaste {
  date: string;
  kind: "zayi" | "ikram";
  productId: number | null;
  ingredientId: number | null;
  /** Kayıttaki ad (atlanan satırın adı) */
  name: string;
  qty: number;
  /** qty × factor = hammaddenin kendi birimi; ürün kaydında 1 */
  factor: number;
}

/** AsilPOS'un gün sonuyla gelen ikram ya da zayi satırı (şubenin) */
export interface EstimateAsilposWaste {
  date: string;
  kind: "zayi" | "ikram";
  posName: string;
  productId: number | null;
  productName?: string | null;
  isService?: boolean;
  qty: number;
}

/**
 * Şubenin bir ayının laffogato.net online siparişleri (sitenin şubeye göre ay kaydı, `site_sales_sube:<şube>:YYYY-MM`;
 * docs/STOK-TAHMINI.md § 2). Yalnız **kasadan geçmeyen** kafe siparişleri: site kasada ödenen (`counter`) ve panelden
 * elle girilen (`manual`) siparişi kafe satırlarından (`cafe.lines`) çıkarır, onlar AsilPOS'ta çalınıp gün sonuyla gelir.
 * Satırlar menü bağlantısıyla ürüne eşlenmiş gelir, seçenekler (ekstra shot, şurup, alternatif süt) kendi ürünleriyle
 * (Tutarlılık'la aynı kural, src/lib/site-sales/calc.ts). Gün gün gelmez: dönem hep ayın 1'inde başladığı için ay yeter.
 */
export interface EstimateOnlineMonth {
  /** YYYY-MM */
  month: string;
  /** Kaydın kapsadığı son tam gün: çekildiği günün bir öncesi; ay o gün bittiyse ayın son günü */
  through: string;
  /** Kasadan geçmeyen kafe siparişi */
  orders: number;
  /** Kasada ödenen ya da panelden elle girilen online sipariş: AsilPOS'un gün sonunda, burada düşülmez */
  tillOrders: number;
  /** Ürüne eşlenmiş satırlar ve seçenekler; menüye bağlı değilse ya da seçeneğin ürünü yoksa productId null */
  lines: readonly { productId: number | null; name: string; qty: number }[];
}

/** Ürünün bir adedinin harcadığı malzeme (kendi biriminde, fire hariç; formül hesaplanmış) */
export interface EstimateRecipeItem {
  productId: number;
  ingredientId: number;
  qty: number;
}

export interface StockEstimateInput {
  /** Tahminin şubesi (AsilPOS kasası olan şube): gün sonu ve zayi günlerinin anahtarı */
  branchId: string;
  /** İş günü (YYYY-MM-DD, 05:00 kuralı) */
  today: string;
  /** AsilPOS satışlarının sayıldığı ilk gün (asilposSalesCountFrom); null: geçiş günü yok, tahmin yok */
  asilposFrom: string | null;
  /** Şubenin gelen AsilPOS gün sonları */
  receivedDays: readonly string[];
  /** Şubenin kapalı işaretli günleri (gün sonu gelmeyen gün sayılırken düşülür) */
  closedDays?: readonly string[];
  ingredients: readonly EstimateIngredient[];
  counts: readonly EstimateCount[];
  purchases: readonly EstimatePurchase[];
  sales: readonly EstimateSale[];
  panelWaste: readonly EstimatePanelWaste[];
  asilposWaste: readonly EstimateAsilposWaste[];
  /**
   * Şubenin online siparişleri ay ay; null ya da verilmezse site bağlantısı yok: düşülmez, uyarı da çıkmaz. Gereken ama
   * kaydı olmayan ay "çekilmedi" sayılır (`online.missingMonths`)
   */
  online?: { months: readonly EstimateOnlineMonth[] } | null;
  /** Günlük ortalamanın penceresi (gün, dünden geriye); verilmezse AVG_DAYS */
  avgDays?: number;
  /** Tedarik süresi (gün): eşik önerisi bu kadar günün + emniyet gününün kullanımıdır; verilmezse DEFAULT_LEAD_DAYS */
  leadDays?: number;
  recipe: readonly EstimateRecipeItem[];
  /** Genel fire (Ayarlar, 0,05): satış tüketimine bir kez eklenir */
  fireRate: number;
  /** Ayarlar: fire ambalaja uygulanmaz (Ambalaj kategorisi) */
  fireExcludesPackaging?: boolean;
  /** Kritik eşikler, malzemenin kendi biriminde */
  thresholds: ReadonlyMap<number, number>;
}

// ---------------------------------------------------------------- Çıktı

/**
 * Malzemenin durumu: `tahmin` hesaplandı; `sayim-yok` şubede bitmiş bir ayda hiç sayılmadı; `asilpos-oncesi` son
 * sayımdan sonraki dönem AsilPOS'un sayıldığı ilk günden önce başlıyor (o günlerin satışı gün gün bilinmiyor)
 */
export type EstimateStatus = "tahmin" | "sayim-yok" | "asilpos-oncesi";

export interface StockEstimateLine {
  ingredientId: number;
  name: string;
  /** Ekrandaki birim (sayım birimi; yoksa kendi birimi) ve çarpanı */
  unit: string;
  factor: number;
  status: EstimateStatus;
  /** Son sayımın ayı */
  countMonth: string | null;
  /** Dönemin ilk günü (sayımın ertesi ayının 1'i) */
  from: string | null;
  /** Kendi biriminde: sayım, alış, satış tüketimi (fire dahil), zayi ve ikram; tahmin yoksa null */
  counted: number | null;
  purchased: number | null;
  sold: number | null;
  /** Kasadan geçmeyen online siparişin tüketimi (fire dahil; AsilPOS satışından ayrı, çift sayılmaz) */
  online: number | null;
  wasted: number | null;
  estimate: number | null;
  /** Son günlerin ortalama günlük kullanımı (satış, online, zayi ve ikram); gün azsa ya da tahmin yoksa null */
  dailyUse: number | null;
  /** Tahmini stok bu kullanımla kaç gün yeter (kesirli); kullanım yoksa null */
  daysLeft: number | null;
  /** Önerilen eşik (kendi biriminde, ekrandaki birimin adımına yukarı yuvarlanmış); kullanım yoksa null */
  suggestedThreshold: number | null;
  /** Kritik eşik (kendi biriminde); yoksa null */
  threshold: number | null;
  /** Tahmin var, eşik var ve tahmin eşiğe eşit ya da altında */
  critical: boolean;
}

/** Tüketime giremeyen satırlar: ürüne bağlı olmayan ya da reçetesi boş ürün */
export interface SkippedRows {
  /** Satır sayısı (gün sonu satırı ya da zayi / ikram kaydı) */
  lines: number;
  /** Toplam adet */
  qty: number;
  /** Ayrı ad sayısı */
  names: number;
  /** En çok adetli ilk beş ad */
  top: string[];
}

export interface StockEstimate {
  /** Kritikler önce (eşiğe oranla en düşük), sonra sayım listesinin sırası */
  lines: StockEstimateLine[];
  critical: StockEstimateLine[];
  /** Tahmini olan malzemelerin en erken dönem başı; tahmin yoksa null */
  from: string | null;
  /** Hesaba giren son gün sonu; yoksa null */
  lastDay: string | null;
  /** Dönemde gün sonu gelmeyen (kapalı işaretli olmayan) günler, bugün hariç */
  missingDays: string[];
  /** Ürüne bağlı olmayan satış, ikram ve zayi satırları (atlandı) */
  unmatched: SkippedRows;
  /** Reçetesi boş ürünün satış, ikram ve zayi satırları (atlandı) */
  noRecipe: SkippedRows;
  /** Durum sayıları */
  counts: Record<EstimateStatus, number>;
  /** Online siparişlerin özeti; site bağlantısı yoksa null */
  online: EstimateOnlineSummary | null;
  /** Günlük ortalamanın dayandığı gün sayısı (gün sonu gelen ya da kapalı işaretli günler) ve penceresi */
  avgDays: number;
  avgWindow: number;
  /** Eşik önerisinin tedarik süresi (gün) */
  leadDays: number;
}

/** Tahmine giren online siparişlerin özeti (dönemin ayları) */
export interface EstimateOnlineSummary {
  /** Kasadan geçmeyen, tüketimi düşülen kafe siparişi */
  orders: number;
  /** Tüketime giren adet (ürüne bağlı, reçetesi olan satırlar ve seçenekler) */
  qty: number;
  /** Kasada ödenen ya da elle girilen online sipariş: AsilPOS'un satışında sayıldı, ayrıca düşülmedi */
  tillOrders: number;
  /** Panel ürününe bağlı olmayan satırlar ve ürünü olmayan seçenekler (atlandı; Ürünler › Site menüsü'nde bağlanır) */
  unmatched: SkippedRows;
  /** Tahminin ya da ortalamanın gerektirdiği ama kaydı olmayan aylar: o ayların online tüketimi düşülmedi */
  missingMonths: string[];
  /** Süren ayın kaydının kapsadığı son gün; kayıt yoksa null */
  through: string | null;
}

// ---------------------------------------------------------------- Yardımcılar

const EPS = 1e-9;

/** Günlük ortalamanın penceresi: dünden geriye bu kadar gün */
export const AVG_DAYS = 14;
/** Bu kadar günden azıyla ortalama yazılmaz (bir iki günün satışı yanıltır) */
export const MIN_AVG_DAYS = 3;
/** Eşik önerisinin varsayılan tedarik süresi (gün) ve seçenekleri */
export const DEFAULT_LEAD_DAYS = 3;
export const LEAD_DAY_CHOICES = [1, 2, 3, 5, 7] as const;
/** Öneriye eklenen emniyet günü (teslim gecikirse) */
export const SAFETY_DAYS = 1;

/** Adresteki `?tedarik=` değeri → tedarik süresi; tanınmayan değer varsayılan */
export function parseLeadDays(raw: string | string[] | undefined): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return (LEAD_DAY_CHOICES as readonly number[]).includes(n) ? n : DEFAULT_LEAD_DAYS;
}

/** Ayın gün sayısı ("2026-02" → 28) */
function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Ayın son günü ("2026-02" → "2026-02-28") */
const monthEnd = (month: string) => `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

/** [from, to] aralığının ayın içine düşen gün sayısı */
function overlapDays(month: string, from: string, to: string): number {
  const a = from > `${month}-01` ? from : `${month}-01`;
  const b = to < monthEnd(month) ? to : monthEnd(month);
  return a > b ? 0 : Number(b.slice(8)) - Number(a.slice(8)) + 1;
}

/**
 * Şubenin online ay kaydının kapsadığı son tam gün: çekildiği gün (İstanbul takvimi; sitenin günü gece yarısında biter)
 * bitmemişti, bir öncesi; ay o günden önce bittiyse ayın son günü
 */
export function onlineThrough(month: string, pulledDay: string): string {
  const end = monthEnd(month);
  return pulledDay > end ? end : addDays(pulledDay, -1);
}

/**
 * Sitenin şubeye göre ay kaydı → tahminin online ayı. Kafe satırları menü bağlantısıyla ürüne (L → L yuvası, M ve tek
 * boy → M), seçenekler kendi ürünlerine (Tutarlılık'la aynı kural: optionTotals, optionProductId); bağlanamayan satır ve
 * ürünü olmayan seçenek productId null. Kasada ödenen (`counter`) ve elle girilen (`manual`) sipariş satırlarda yoktur,
 * yalnız sayısı bilgi için taşınır.
 */
export function estimateOnlineMonth(
  rec: Pick<SiteSalesMonth, "month" | "pulledAt" | "cafe" | "manual" | "counter">,
  index: ReadonlyMap<string, number>,
  products: readonly { id: number; name: string; active: boolean }[],
): EstimateOnlineMonth {
  const lines: { productId: number | null; name: string; qty: number }[] = rec.cafe.lines.map((l) => ({
    productId: productForLine(l, index),
    name: [l.name, sizeLabel(l.size)].filter(Boolean).join(" "),
    qty: l.qty,
  }));
  const options = optionTotals(rec.cafe.lines);
  for (const kind of OPTION_KINDS) {
    if (options[kind] > 0) lines.push({ productId: optionProductId(kind, index, products), name: OPTION_PRODUCTS[kind].label, qty: options[kind] });
  }
  return {
    month: rec.month,
    through: onlineThrough(rec.month, todayTR(new Date(rec.pulledAt))),
    orders: rec.cafe.orders,
    tillOrders: (rec.counter?.orders ?? 0) + rec.manual.orders,
    lines,
  };
}

/**
 * Tahminin gerektirdiği online aylar: dönemin en erken ayından (ortalamanın penceresi daha eskiye uzanıyorsa ondan)
 * süren aya. Tahmin yoksa boş
 */
export function onlineMonthsNeeded(windowFrom: string | null, today: string, avgWindow = AVG_DAYS): string[] {
  if (windowFrom === null) return [];
  const avgFrom = addDays(today, -Math.max(1, Math.round(avgWindow)));
  const start = (avgFrom < windowFrom ? avgFrom : windowFrom).slice(0, 7);
  const out: string[] = [];
  for (let m = start; m <= today.slice(0, 7) && out.length < 24; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

/**
 * Eşik önerisi: günlük kullanım × (tedarik süresi + emniyet günü), ekrandaki birimin adımına yukarı yuvarlanır (KG ve LT
 * 0,1; adet ve dilim 1). Kullanım yoksa null.
 */
export function suggestThreshold(dailyUse: number | null, leadDays: number, factor: number): number | null {
  if (dailyUse === null || dailyUse <= EPS) return null;
  const step = factor >= 1000 ? factor / 10 : factor;
  return Math.ceil((dailyUse * (leadDays + SAFETY_DAYS)) / step - EPS) * step;
}

/** Miktar günlük kullanımla kaç gün yeter (Tahmini stok ve Eldeki stok aynı hesap); kullanım bilinmiyorsa ya da yoksa null */
export function yeterGun(miktar: number, dailyUse: number | null | undefined): number | null {
  return dailyUse !== null && dailyUse !== undefined && dailyUse > EPS ? Math.max(0, miktar) / dailyUse : null;
}

/** "≈ 4 gün", "1 günden az", "60+ gün"; bilinmiyorsa "–" */
export function daysLeftText(days: number | null, dil: Dil = "tr"): string {
  const m = odemeKartiMetin(dil);
  if (days === null) return "–";
  if (days < 1) return m.birGundenAz;
  if (days > 60) return m.altmisUstu;
  return m.yaklasikGun(ortakBicim(dil).num(Math.floor(days)));
}

/** Ekrandaki birim ve çarpanı: sayım birimi (KG, LT, ADET, DİLİM), yoksa kendi birimi */
export function displayUnit(ing: { unit: Unit; countUnit: CountUnit | null }): { unit: string; factor: number } {
  return ing.countUnit ? { unit: ing.countUnit, factor: countFactor(ing.countUnit) } : { unit: ing.unit, factor: 1 };
}

/** Sayılan miktar kendi biriminde: sayıldığı çarpanla (motorla aynı kural, engine.ts stockSheet) */
export function countedQty(c: Pick<EstimateCount, "qty" | "factor">, countUnit: CountUnit | null): number {
  return c.qty * (c.factor ?? countFactor(countUnit));
}

/** Reçete satırının bir adetteki miktarı: formül Ayarlar'daki değerlerle, hatalıysa yazılı miktar (engine.ts evalQty) */
export function recipeQty(it: Pick<RecipeItem, "qty" | "qtyExpr">, st: Settings): number {
  if (!it.qtyExpr) return it.qty ?? 0;
  try {
    return evaluateExpression(it.qtyExpr, st);
  } catch {
    return it.qty ?? 0;
  }
}

/** Reçete satırları → ürünün bir adedinin malzemesi */
export function recipePerUnit(items: readonly Pick<RecipeItem, "productId" | "ingredientId" | "qty" | "qtyExpr">[], st: Settings): EstimateRecipeItem[] {
  return items.map((it) => ({ productId: it.productId, ingredientId: it.ingredientId, qty: recipeQty(it, st) }));
}

/** Miktar ekrandaki birimde: "1,81 KG", "12 ADET" (KG ve LT iki, öteki birimler bir ondalık) */
export function stockQty(own: number, d: { unit: string; factor: number }, dil: Dil = "tr"): string {
  return miktarBirimi(ortakBicim(dil).num(own / d.factor, d.factor >= 1000 ? 2 : 1), d.unit, dil);
}

/** Yazılan eşik yuvarlanmadan (kutunun üç hanesiyle): "0,125 LT"; asistanın kartı ve sonuç iletisi */
export const esikMetni = (own: number, d: { unit: string; factor: number }, dil: Dil = "tr"): string => miktarBirimi(ortakBicim(dil).num(own / d.factor, 3), d.unit, dil);

/** Eşik kutusunun birimi: çarpanı 1000 olan KG ve LT'dir (gr, ml), üç ondalık orada olağandır */
export const esikBirimi = (factor: number): string => (factor >= 1000 ? "KG" : "ADET"); // dil-sabit: birimin kaydı

/** Eşik alanının değeri (sayım biriminde, binlik ayraçsız): 2500 gr → "2,5" */
export function thresholdInputValue(own: number | null, factor: number, dil: Dil = "tr"): string {
  return own === null ? "" : ortakBicim(dil).miktarGirdisi(own / factor, esikBirimi(factor));
}

/**
 * Yazılan eşik (sayım biriminde) → kendi biriminde: "2,5" KG → 2500. Boş: eşik yok (silinir). Okunamayan, eksi ya da
 * dev değer hata metni döner (eylem de aynı kuralla reddeder). `dil`: kutunun yazıldığı dil, `ileti`: hatanın dili
 */
export function parseThresholdInput(raw: string, factor: number, dil: Dil = "tr", ileti: Dil = dil): { value: number | null } | { error: string } {
  const soz = sayimOrtakMetin(ileti);
  const text = raw.trim();
  if (!text) return { value: null };
  const v = ortakBicim(dil).miktarOku(text, esikBirimi(factor));
  if (belirsizMi(v)) return { error: belirsizSozu(text, ileti) };
  if (v === null) return { error: soz.tahmin.esigiSayiylaYazinOr };
  if (v < 0) return { error: soz.tahmin.esikEksiOlamaz };
  if (v > 100_000) return { error: soz.tahmin.esikCokBuyuk };
  return { value: v * factor };
}

/** Sayımın ertesi ayının 1'i: ay sonu sayımından sonraki dönemin ilk günü */
export function periodStart(countMonth: string): string {
  return `${shiftMonth(countMonth, 1)}-01`;
}

/** Atlanan satırların sayacı */
function skipCounter() {
  const byName = new Map<string, number>();
  let lines = 0;
  let qty = 0;
  return {
    add(name: string, q: number) {
      lines++;
      qty += q;
      const key = name.replace(/\s+/g, " ").trim();
      byName.set(key, (byName.get(key) ?? 0) + q);
    },
    done(): SkippedRows {
      const top = [...byName.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr")).slice(0, 5).map(([n]) => n);
      return { lines, qty, names: byName.size, top };
    },
  };
}

const add = (m: Map<number, number>, id: number, v: number) => m.set(id, (m.get(id) ?? 0) + v);

// ---------------------------------------------------------------- Hesap

/**
 * Şubenin tahmini stoğu. Her malzeme kendi son sayımından başlar: şubenin o malzemeyi saydığı en son bitmiş ay (süren
 * ayın sayımı ay bitince girer). Dönem sayımın ertesi ayının 1'inden bugüne; dönem AsilPOS'un sayıldığı ilk günden önce
 * başlıyorsa tahmin yok (`asilpos-oncesi`). Satış reçeteye göre × (1 + genel fire); zayi ve ikram reçeteden ya da
 * hammadde olarak, fire eklenmeden. Panele girilmiş ürün ikramı AsilPOS'un gün sonu gelen gününde sayılmaz (her gün tek
 * kaynak, panelWasteCounts). Ürüne bağlı olmayan ve reçetesi boş ürünün satırları atlanır ve sayılır; hizmet satırı
 * (karaoke) sayılmaz. Kasadan geçmeyen online sipariş satış gibi × (1 + genel fire) ayrıca düşülür.
 *
 * Günlük kullanım: dünden geriye `avgDays` günde (gün sonu gelen ya da kapalı işaretli günlere bölünür) satış, zayi ve
 * ikram; online payı takvim günüyle. "Kaç gün yeter" = tahmini stok ÷ günlük kullanım; eşik önerisi = günlük kullanım ×
 * (tedarik süresi + emniyet günü). En az MIN_AVG_DAYS gün yoksa ikisi de yok.
 */
export function estimateStock(input: StockEstimateInput): StockEstimate {
  const { today, asilposFrom } = input;
  const running = today.slice(0, 7);
  const received = new Set(input.receivedDays);
  const receivedKeys = new Set(input.receivedDays.map((d) => tillDayKey(input.branchId, d)));

  // Son sayım: bitmiş ayların en yenisi (malzeme başına)
  const lastCount = new Map<number, EstimateCount>();
  for (const c of input.counts) {
    if (c.month >= running) continue;
    const cur = lastCount.get(c.ingredientId);
    if (!cur || c.month > cur.month) lastCount.set(c.ingredientId, c);
  }

  // Dönem ve durum
  const period = new Map<number, { status: EstimateStatus; from: string | null; count: EstimateCount | null }>();
  for (const ing of input.ingredients) {
    const c = lastCount.get(ing.id) ?? null;
    if (!c) {
      period.set(ing.id, { status: "sayim-yok", from: null, count: null });
      continue;
    }
    const from = periodStart(c.month);
    const status: EstimateStatus = asilposFrom !== null && from >= asilposFrom ? "tahmin" : "asilpos-oncesi";
    period.set(ing.id, { status, from, count: c });
  }
  const starts = [...period.values()].filter((p) => p.status === "tahmin").map((p) => p.from as string);
  const windowFrom = starts.length ? starts.reduce((a, b) => (b < a ? b : a)) : null;
  const inWindow = (date: string) => windowFrom !== null && date >= windowFrom && date <= today;
  const inPeriod = (ingredientId: number, date: string) => {
    const p = period.get(ingredientId);
    return p?.status === "tahmin" && date >= (p.from as string) && date <= today;
  };

  const recipeOf = new Map<number, EstimateRecipeItem[]>();
  for (const r of input.recipe) {
    const list = recipeOf.get(r.productId);
    if (list) list.push(r);
    else recipeOf.set(r.productId, [r]);
  }

  const sold = new Map<number, number>();
  const online = new Map<number, number>();
  const wasted = new Map<number, number>();
  const bought = new Map<number, number>();
  // Günlük ortalama: dünden geriye `avgWindow` gün (bugünün satışı gün sonuyla gelir), dönemden bağımsız
  const avgWindow = Math.max(1, Math.round(input.avgDays ?? AVG_DAYS));
  const leadDays = Math.max(0, Math.round(input.leadDays ?? DEFAULT_LEAD_DAYS));
  const avgFrom = addDays(today, -avgWindow);
  const avgTo = addDays(today, -1);
  // Ortalamanın günleri: pencerede gün sonu gelen ya da kapalı işaretli günler. Gün sonu gelmeyen gün ne paya ne paydaya
  // girer (o günün satışı bilinmiyor; panele girilen zayisi de sayılmaz): ortalamayı düşürmez, şişirmez
  const closed = new Set(input.closedDays ?? []);
  const avgDay = (date: string) => received.has(date) || closed.has(date);
  let avgDays = 0;
  for (let d = avgFrom; d <= avgTo; d = addDays(d, 1)) if (avgDay(d)) avgDays++;
  const inAvg = (date: string) => date >= avgFrom && date <= avgTo && avgDay(date);
  const recentSold = new Map<number, number>();
  const recentWasted = new Map<number, number>();
  const recent = (productId: number, qty: number, into: Map<number, number>) => {
    for (const it of recipeOf.get(productId) ?? []) add(into, it.ingredientId, it.qty * qty);
  };
  const unmatched = skipCounter();
  const noRecipe = skipCounter();
  /** Ürünün reçetesini `into`'ya ekler; reçete boşsa false */
  const consume = (productId: number, qty: number, date: string, into: Map<number, number>): boolean => {
    const items = recipeOf.get(productId);
    if (!items?.length) return false;
    for (const it of items) if (inPeriod(it.ingredientId, date)) add(into, it.ingredientId, it.qty * qty);
    return true;
  };

  // Satış: AsilPOS'un gün sonu satırları
  for (const s of input.sales) {
    if (s.isService) continue;
    if (s.productId !== null && inAvg(s.date)) recent(s.productId, s.qty, recentSold);
    if (!inWindow(s.date)) continue;
    if (s.productId === null) unmatched.add(s.posName, s.qty);
    else if (!consume(s.productId, s.qty, s.date, sold)) noRecipe.add(s.productName ?? s.posName, s.qty);
  }

  // Zayi ve ikram: panel (her gün tek kaynak) ve AsilPOS'un gün sonu
  for (const w of input.panelWaste) {
    if (!panelWasteCounts({ ...w, branchId: input.branchId }, receivedKeys)) continue;
    if (inAvg(w.date)) {
      if (w.productId !== null) recent(w.productId, w.qty, recentWasted);
      else if (w.ingredientId !== null) add(recentWasted, w.ingredientId, w.qty * w.factor);
    }
    if (!inWindow(w.date)) continue;
    if (w.productId !== null) {
      if (!consume(w.productId, w.qty, w.date, wasted)) noRecipe.add(w.name, w.qty);
    } else if (w.ingredientId !== null && inPeriod(w.ingredientId, w.date)) {
      add(wasted, w.ingredientId, w.qty * w.factor);
    }
  }
  for (const l of input.asilposWaste) {
    if (l.isService) continue;
    if (l.productId !== null && inAvg(l.date)) recent(l.productId, l.qty, recentWasted);
    if (!inWindow(l.date)) continue;
    if (l.productId === null) unmatched.add(l.posName, l.qty);
    else if (!consume(l.productId, l.qty, l.date, wasted)) noRecipe.add(l.productName ?? l.posName, l.qty);
  }

  // Online sipariş (docs/STOK-TAHMINI.md § 2): yalnız kasadan geçmeyenler, ay ay. Dönem ayın 1'inde başladığı için ay
  // dönemin ayından eski değilse malzemeye düşülür. Kasada ödenen ve elle girilen sipariş kaydın satırlarında yoktur
  // (AsilPOS'un gün sonunda): satışla çift sayılmaz
  const windowMonth = windowFrom?.slice(0, 7) ?? null;
  const onlineMonths = input.online ? input.online.months.filter((m) => m.month <= running) : [];
  /** Ay başına malzemenin online tüketimi (fire hariç) ve kaydın kapsadığı gün: günlük ortalamanın online payı için */
  const onlineUse = new Map<string, { through: string; use: Map<number, number> }>();
  const onlineSkipped = skipCounter();
  let onlineOrders = 0;
  let onlineTill = 0;
  let onlineQty = 0;
  for (const m of onlineMonths) {
    const use = new Map<number, number>();
    onlineUse.set(m.month, { through: m.through, use });
    const counted = windowMonth !== null && m.month >= windowMonth;
    if (counted) {
      onlineOrders += m.orders;
      onlineTill += m.tillOrders;
    }
    for (const o of m.lines) {
      if (o.qty <= 0) continue;
      const items = o.productId !== null ? recipeOf.get(o.productId) : undefined;
      if (items?.length) for (const it of items) add(use, it.ingredientId, it.qty * o.qty);
      if (!counted) continue;
      if (o.productId === null) onlineSkipped.add(o.name, o.qty);
      else if (!items?.length) noRecipe.add(o.name, o.qty);
      else {
        onlineQty += o.qty;
        for (const it of items) {
          const p = period.get(it.ingredientId);
          if (p?.status === "tahmin" && m.month >= (p.from as string).slice(0, 7)) add(online, it.ingredientId, it.qty * o.qty);
        }
      }
    }
  }

  /**
   * Online tüketimin günlük payı: pencerenin değdiği her ayın günlük ortalaması (kaydın kapsadığı günlere bölünür) × o
   * aya düşen pencere günü ÷ pencere. Online sipariş gün sonuna bağlı değil: takvim günüyle sayılır
   */
  const onlineDaily = (ingredientId: number): number => {
    let total = 0;
    for (const [month, { through, use }] of onlineUse) {
      const q = use.get(ingredientId);
      // Ayın ilk günü bitmeden çekilen kayıt (through önceki ayda) tam gün kapsamaz: oranı bilinmez
      if (!q || through < `${month}-01`) continue;
      const overlap = overlapDays(month, avgFrom, avgTo);
      if (!overlap) continue;
      total += (q / Math.max(1, Number(through.slice(8)))) * overlap;
    }
    return total / avgWindow;
  };

  // Alış: şubeye geldiği işaretli faturalar (iade eksi)
  for (const p of input.purchases) if (inPeriod(p.ingredientId, p.date)) add(bought, p.ingredientId, p.qty);

  const lines: StockEstimateLine[] = input.ingredients.map((ing) => {
    const p = period.get(ing.id)!;
    const d = displayUnit(ing);
    const threshold = input.thresholds.get(ing.id) ?? null;
    const base = { ingredientId: ing.id, name: ing.name, unit: d.unit, factor: d.factor, status: p.status, countMonth: p.count?.month ?? null, from: p.from, threshold };
    if (p.status !== "tahmin" || !p.count) {
      return { ...base, counted: null, purchased: null, sold: null, online: null, wasted: null, estimate: null, dailyUse: null, daysLeft: null, suggestedThreshold: null, critical: false };
    }
    const fire = input.fireExcludesPackaging && ing.category === PACKAGING_CATEGORY ? 0 : input.fireRate;
    const counted = countedQty(p.count, ing.countUnit);
    const purchased = bought.get(ing.id) ?? 0;
    const soldQty = (sold.get(ing.id) ?? 0) * (1 + fire);
    const onlineQtyOwn = (online.get(ing.id) ?? 0) * (1 + fire);
    const wastedQty = wasted.get(ing.id) ?? 0;
    const estimate = counted + purchased - soldQty - onlineQtyOwn - wastedQty;
    const dailyUse =
      avgDays >= MIN_AVG_DAYS ? ((recentSold.get(ing.id) ?? 0) * (1 + fire) + (recentWasted.get(ing.id) ?? 0)) / avgDays + onlineDaily(ing.id) * (1 + fire) : null;
    const daysLeft = yeterGun(estimate, dailyUse);
    return {
      ...base,
      counted,
      purchased,
      sold: soldQty,
      online: onlineQtyOwn,
      wasted: wastedQty,
      estimate,
      dailyUse,
      daysLeft,
      suggestedThreshold: suggestThreshold(dailyUse, leadDays, d.factor),
      critical: threshold !== null && estimate <= threshold + EPS,
    };
  });

  const order = new Map(input.ingredients.map((ing, i) => [ing.id, i]));
  // Eşiğe oranla: en çok azalan önce (eşik 0'da tahmin ≤ 0 en önde)
  const ratio = (l: StockEstimateLine) => ((l.threshold ?? 0) > 0 ? (l.estimate as number) / (l.threshold as number) : -1);
  const critical = lines.filter((l) => l.critical).sort((a, b) => ratio(a) - ratio(b) || a.name.localeCompare(b.name, "tr"));
  const rest = lines.filter((l) => !l.critical).sort((a, b) => (order.get(a.ingredientId) ?? 0) - (order.get(b.ingredientId) ?? 0));

  const days = input.receivedDays.filter(inWindow);
  const counts: Record<EstimateStatus, number> = { tahmin: 0, "sayim-yok": 0, "asilpos-oncesi": 0 };
  for (const l of lines) counts[l.status]++;
  return {
    lines: [...critical, ...rest],
    critical,
    from: windowFrom,
    lastDay: days.length ? days.reduce((a, b) => (b > a ? b : a)) : null,
    missingDays: missingAsilposDays(windowFrom, today, received, input.closedDays ?? [], 62),
    unmatched: unmatched.done(),
    noRecipe: noRecipe.done(),
    counts,
    online: input.online
      ? {
          orders: onlineOrders,
          qty: onlineQty,
          tillOrders: onlineTill,
          unmatched: onlineSkipped.done(),
          missingMonths: onlineMonthsNeeded(windowFrom, today, avgWindow).filter((m) => !onlineUse.has(m)),
          // Ayın ilk sabahı çekilen kayıt henüz tam gün kapsamaz (through önceki ayda): gün yazılmaz
          through: (onlineUse.get(running)?.through ?? "") >= `${running}-01` ? onlineUse.get(running)!.through : null,
        }
      : null,
    avgDays,
    avgWindow,
    leadDays,
  };
}

// ---------------------------------------------------------------- Kart

export interface StockAlertItem {
  ingredientId: number;
  name: string;
  /** "≈ 1,81 KG · eşik 2 KG · ≈ 2 gün yeter" */
  text: string;
}

/** Genel bakış ve Bugün'ün kartı: en çok `max` kritik kalem ve kalanların sayısı */
export function stockAlertItems(critical: readonly StockEstimateLine[], max = 4, dil: Dil = "tr"): { items: StockAlertItem[]; more: number } {
  const items = critical.slice(0, max).map((l) => ({
    ingredientId: l.ingredientId,
    name: l.name,
    text: odemeKartiMetin(dil).esik(stockQty(l.estimate ?? 0, l, dil), stockQty(l.threshold ?? 0, l, dil), l.daysLeft !== null ? daysLeftText(l.daysLeft, dil) : null),
  }));
  return { items, more: Math.max(0, critical.length - items.length) };
}

/**
 * Tahmini stok › Marina'ya gelen faturalar kesilince altındaki not (bulgu 42); kesilmediyse null. Liste şubesi
 * seçilmeyenlerle başlar: gizlenenlerin arasında seçilmeyen varsa sayısı söylenir.
 */
export function receiptListNote(shown: number, total: number, unassigned: number, dil: Dil = "tr"): string | null {
  const soz = sayimOrtakMetin(dil);
  const { num } = ortakBicim(dil);
  const hidden = total - shown;
  if (hidden <= 0) return null;
  const open = Math.max(0, unassigned - shown);
  return soz.tahmin.faturaGosteriliyorSubesi(num(shown), num(hidden), open ? soz.tahmin.tanesininSubesiSecilmediSectikce(num(open)) : soz.tahmin.hepsininSubesiSecildi);
}

/**
 * Kartın listesi seçimle (şube ayrımı parça 5): "Tümü"de bütün faturalar; şube seçiliyken şubenin ve şubesi seçilmemiş
 * faturalar (iş bekleyen; seçilince yerine geçer), öbür şubenin ve işletme genelinin faturası sayı olarak
 */
export function receiptsInScope<T extends { branchId: string | null; companyWide: boolean }>(list: readonly T[], scope: BranchScope): { shown: T[]; elsewhere: { branches: number; shared: number } } {
  // Kapsamlı yöneticinin kümesinde yalnız kümenin faturaları (şubesiz fatura ortak kümede); öbürleri sayı olarak da verilmez
  if (tumuMu(scope)) return { shown: list.filter((i) => kapsamIcerir(scope, i.branchId)), elsewhere: { branches: 0, shared: 0 } };
  // yönetici-kapsamı: sube liste çağıranda kişinin şubelerine süzülür
  const shown = list.filter((i) => i.branchId === scope || (i.branchId === null && !i.companyWide));
  return {
    shown,
    elsewhere: {
      branches: list.filter((i) => i.branchId !== null && i.branchId !== scope).length,
      // yönetici-kapsamı: sube liste çağıranda kişinin şubelerine süzülür
      shared: list.filter((i) => i.branchId === null && i.companyWide).length,
    },
  };
}

/** "3 fatura başka şubede, 1 fatura işletme geneli: Tümü'de görünür." (yoksa null) */
export function receiptsElsewhereText(e: { branches: number; shared: number } | undefined, dil: Dil = "tr"): string | null {
  const soz = sayimOrtakMetin(dil);
  const { num } = ortakBicim(dil);
  if (!e || (!e.branches && !e.shared)) return null;
  const parts = [e.branches ? soz.tahmin.faturaBaskaSubede(num(e.branches)) : null, e.shared ? soz.tahmin.faturaIsletmeGeneli(num(e.shared)) : null].filter(Boolean);
  return soz.tahmin.tumuGorunur(parts.join(", "));
}
