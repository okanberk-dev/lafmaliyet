/**
 * Defterin çıkışları (tasarım docs/planlar/surekli-stok.md §5.7, §7; ST1-2): satış × satış günündeki reçete, fire payı,
 * zayi / ikram / hazırlanıp iptal ve kasadan geçmeyen online sipariş. Saf: kaynak satırlar okuyucudan gelir
 * (src/server/data/stok-defteri.ts), hareketler her okunuşta baştan türetilir (K2); mühür ST1-6.
 *
 * Tahmini stoğun kuralları aynen (src/lib/stock-estimate.ts estimateStock): her gün tek kaynak (panelWasteCounts), satış
 * ve online × (1 + fire), zayi ve ikrama fire eklenmez, HİZMET düşmez. Tanımlı farklar (tasarım §16 test 10): satış günün
 * reçetesiyle (reçete geçmişi), ürüne özel fire, fire oranı satışın ayının ayarıyla, "eski ürün" (pos_mappings.legacy)
 * bekleyen sayılmaz.
 */
import { panelWasteCounts } from "@/lib/asilpos/ikram";
import { missingAsilposDays } from "@/lib/asilpos/status";
import { posMatchKey } from "@/lib/calc/pos-paste";
import type { Settings } from "@/lib/calc/types";
import { tillDayKey } from "@/lib/pos/tills";
import { addDays } from "@/lib/reminders";
import { recipeQty, type EstimateOnlineMonth } from "@/lib/stock-estimate";

import type { LedgerMoveInput, LedgerMoveKind } from "./turler";

const EPS = 1e-9;

// ---------------------------------------------------------------- Satış günündeki reçete (§5.7)

/** Reçetenin bir satırı (recipe_items ya da recipe_versions anlık görüntüsü); formül satışın ayının ayarıyla */
export interface RecipeLineInput {
  ingredientId: number;
  qty: number;
  qtyExpr?: string | null;
}

/** Reçete geçmişinin bir sürümü (recipe_versions), zaman sırasıyla verilir */
export interface RecipeVersionInput {
  productId: number;
  /** Sürümün yazıldığı İŞ GÜNÜ (05:00 kuralı): satış gününün sonu ertesi gün 05:00'tir, bu gün ≤ satış günü "önce"dir */
  day: string;
  source: "edit" | "approval" | "create";
  before: { items: readonly RecipeLineInput[] };
  after: { items: readonly RecipeLineInput[] };
}

/**
 * Hangi kural seçti: `once` satıştan önce (ya da aynı iş gününde) yazılmış son sürümün `after`'ı; `sonra` satıştan
 * sonraki ilk sürümün `before`'u; `acilis` satıştan sonraki ilk sürüm ürünün açılışı (`create`, `before` boş), `after`'ı;
 * `ileri` ürünün reçetesi satış gününde boştu (henüz yazılmamıştı), sonradan yazılan ilk dolu reçete (§7.1: reçete
 * yazılınca geçmiş günler de düşer); `bugun` ürünün hiç sürümü yok, bugünkü reçete
 */
export type RecipeRule = "once" | "sonra" | "acilis" | "ileri" | "bugun";

/**
 * Satış gününün reçetesi (§5.7). `versions` ürünün sürümleri, zaman sırasıyla (eskiden yeniye); `current` bugünkü reçete
 * (recipe_items). Kural: satış gününün sonundan önce sürüm varsa en sonuncusunun `after`'ı; yoksa sonraki ilk sürümün
 * `before`'u (reçete o güne dek bu sürümün değiştirdiği hâldeydi), o sürüm ürünün açılışıysa `after`'ı; hiç sürüm yoksa
 * bugünkü reçete.
 *
 * Boş reçete (§7.1): seçilen reçete boşsa ürünün o gün reçetesi yoktu; satış "bekleyen" kalmasın diye sonradan yazılan
 * ilk dolu reçete alınır (`ileri`). Bu, §5.7'deki `create` istisnasının genel hâlidir: Satışlar'daki "Yeni ürün aç"
 * ürünü reçetesiz açar ve boş reçete sürüm yazmaz, ilk sürüm ürün kartından `edit` olarak `before` boş yazılır. Sonraki
 * sürümlerde de dolu reçete yoksa (sürüm yazmayan eski yol) bugünkü reçete dolu ise o
 */
export function recipeOnDay(versions: readonly RecipeVersionInput[], current: readonly RecipeLineInput[], day: string): { items: readonly RecipeLineInput[]; rule: RecipeRule } {
  if (!versions.length) return { items: current, rule: "bugun" };
  let lastIdx = -1;
  for (let i = 0; i < versions.length; i++) {
    if (versions[i].day <= day) lastIdx = i;
    else break;
  }
  let picked: { items: readonly RecipeLineInput[]; rule: RecipeRule };
  if (lastIdx >= 0) picked = { items: versions[lastIdx].after.items, rule: "once" };
  else {
    const next = versions[0];
    picked = next.source === "create" ? { items: next.after.items, rule: "acilis" } : { items: next.before.items, rule: "sonra" };
  }
  if (picked.items.length) return picked;
  for (let i = lastIdx + 1; i < versions.length; i++) {
    if (versions[i].after.items.length) return { items: versions[i].after.items, rule: "ileri" };
  }
  return current.length ? { items: current, rule: "ileri" } : picked;
}

// ---------------------------------------------------------------- Girdi

/** Gün sonu ürün satırı (pos_daily_sales), ürüne okuma anında bağlanmış (resolvePosLine) */
export interface OutflowSale {
  date: string;
  posName: string;
  productId: number | null;
  /** Paneldeki adı ("Latte M"); bekleyen listesinde, yoksa POS adı */
  productName?: string | null;
  isService: boolean;
  /** POS adı "Eski ürün: tahmini maliyetle bırak" denmiş (pos_mappings.legacy): düşmez, bekleyen de sayılmaz */
  legacy?: boolean;
  qty: number;
}

/** Panele girilmiş zayi ya da ikram (waste_entries, şubenin) */
export interface OutflowPanelWaste {
  id?: number;
  date: string;
  kind: "zayi" | "ikram";
  productId: number | null;
  ingredientId: number | null;
  name: string;
  qty: number;
  /** qty × factor = hammaddenin kendi birimi; ürün kaydında 1 */
  factor: number;
}

/** AsilPOS'un gün sonuyla gelen ikram, zayi ve hazırlanıp iptal satırı (loadAsilposIkram) */
export interface OutflowAsilposWaste {
  date: string;
  kind: "zayi" | "ikram";
  posName: string;
  productId: number | null;
  productName?: string | null;
  isService?: boolean;
  legacy?: boolean;
  /** Hazırlanıp iptal edilen kalem (zayi olarak gelir; defterde `iptal` hareketi) */
  iptal?: boolean;
  qty: number;
}

export interface LedgerOutflowInput {
  branchId: string;
  /** Dönemin ilk günü (başlangıç sayımının ertesi ayının 1'i); öncesi okunmaz */
  startsOn: string;
  /** Son gün (bugünün iş günü; durdurulan dönemde durdurulduğu iş günü) */
  to: string;
  /** Şubenin gelen AsilPOS gün sonları (günler) */
  receivedDays: readonly string[];
  /** Kapalı işaretli günler (gün sonu gelmeyen gün sayılırken düşülür) */
  closedDays?: readonly string[];
  sales: readonly OutflowSale[];
  panelWaste: readonly OutflowPanelWaste[];
  asilposWaste: readonly OutflowAsilposWaste[];
  /** Kasadan geçmeyen online siparişler ay ay; null: şube siteye bağlı değil, bu tür hiç oluşmaz */
  online: readonly EstimateOnlineMonth[] | null;
  /** Bugünkü reçeteler (recipe_items) */
  recipe: readonly (RecipeLineInput & { productId: number })[];
  /** Reçete geçmişi (recipe_versions), zaman sırasıyla */
  versions: readonly RecipeVersionInput[];
  /** Ürüne özel fire (products.fire_override; ay ayarından bağımsız) */
  fireOverride: ReadonlyMap<number, number | null>;
  /** Ambalaj kalemleri (fireExcludesPackaging açıksa fire yok) */
  packaging: ReadonlySet<number>;
  /** Ayın ayarları (settingsAt): formül, fire oranı ve Ambalaj istisnası satışın ayıyla */
  settingsFor: (month: string) => Settings;
}

// ---------------------------------------------------------------- Çıktı

/** Düşemeyen satırın türü: ürüne bağlanmamış ya da ürünün o günkü reçetesi boş */
export type PendingKind = "eslesmedi" | "recetesiz";

/** Bekleyen satış (§7.1): ad başına; Satışlar'da eşleştirilince ya da reçete yazılınca geçmiş günler de düşer */
export interface PendingSale {
  kind: PendingKind;
  name: string;
  qty: number;
  /** Satır sayısı (gün sonu satırı, zayi ya da ikram kaydı, online ay satırı) */
  lines: number;
  first: string;
  last: string;
}

export interface LedgerOutflows {
  /** Malzeme başına çıkış hareketleri (eksi miktar), gün + tür + kaynak başına bir satır, gün sırasıyla */
  moves: Map<number, LedgerMoveInput[]>;
  /** Bekleyen satışlar: önce eşleşmeyenler, sonra reçetesizler; adet çoktan aza */
  pending: PendingSale[];
  /** Düşmeyen ama bekleyen de sayılmayan: HİZMET ve eski ürün (adet) */
  skipped: { service: number; legacy: number };
  /** Satış satırlarının reçete kuralına göre sayısı (§5.7; ekran ve test) */
  rules: Record<RecipeRule, number>;
  /** Hesaba giren son gün sonu; yoksa null */
  lastDay: string | null;
  /** Dönemde gün sonu gelmeyen (kapalı işaretli olmayan) günler, bugün hariç: o günlerin satışı düşmedi */
  missingDays: string[];
  /** Online sipariş özeti; şube siteye bağlı değilse null */
  online: { orders: number; tillOrders: number; months: string[] } | null;
}

/** Hareketin kaynağı: gün sonu, panel zayi kaydı, online ay kaydı */
export function outflowRef(kind: "gun-sonu" | "zayi" | "online", key: string | number): string {
  return `${kind}:${key}`;
}

/** Ayın gün sayısı ("2026-02" → 28) */
function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Dönemin çıkışları. Her satır `startsOn`–`to` aralığında okunur; ürünün o günkü reçetesi (§5.7) × adet. Satış ve online
 * ayrıca fire payı (`fire` hareketi; ürüne özel fire, yoksa satışın ayının genel fire'ı; Ambalaj'a ayar açıksa yok). Zayi,
 * ikram ve iptale fire eklenmez. Panele girilmiş ürün ikramı AsilPOS'un gün sonu gelen gününde sayılmaz (tek kaynak).
 * Online ay kaydı kapsadığı günlere (1'i – `through`) eşit bölünür.
 */
export function ledgerOutflows(input: LedgerOutflowInput): LedgerOutflows {
  const { startsOn, to, branchId } = input;
  const inPeriod = (date: string) => date >= startsOn && date <= to;
  const received = input.receivedDays.filter(inPeriod);
  const tillDays = new Set(received.map((d) => tillDayKey(branchId, d)));

  const current = new Map<number, RecipeLineInput[]>();
  for (const r of input.recipe) {
    const list = current.get(r.productId);
    if (list) list.push(r);
    else current.set(r.productId, [r]);
  }
  const versionsOf = new Map<number, RecipeVersionInput[]>();
  for (const v of input.versions) {
    const list = versionsOf.get(v.productId);
    if (list) list.push(v);
    else versionsOf.set(v.productId, [v]);
  }
  const settingsCache = new Map<string, Settings>();
  const settings = (month: string) => {
    let st = settingsCache.get(month);
    if (!st) settingsCache.set(month, (st = input.settingsFor(month)));
    return st;
  };
  const rules: Record<RecipeRule, number> = { once: 0, sonra: 0, acilis: 0, ileri: 0, bugun: 0 };
  /** Ürünün o günkü bir adedi (malzeme → miktar, formül ayın ayarıyla); reçete boşsa null */
  const recipeCache = new Map<string, { perUnit: Map<number, number>; rule: RecipeRule } | null>();
  const recipeFor = (productId: number, date: string) => {
    const key = `${productId}|${date}`;
    if (recipeCache.has(key)) return recipeCache.get(key)!;
    const { items, rule } = recipeOnDay(versionsOf.get(productId) ?? [], current.get(productId) ?? [], date);
    const st = settings(date.slice(0, 7));
    const perUnit = new Map<number, number>();
    for (const it of items) perUnit.set(it.ingredientId, (perUnit.get(it.ingredientId) ?? 0) + recipeQty({ qty: it.qty, qtyExpr: it.qtyExpr ?? null }, st));
    const out = perUnit.size ? { perUnit, rule } : null;
    recipeCache.set(key, out);
    return out;
  };
  /** Fire oranı: ürüne özel, yoksa ayın genel fire'ı; Ambalaj'a ayar açıksa 0 */
  const fireRate = (productId: number, ingredientId: number, date: string) => {
    const st = settings(date.slice(0, 7));
    if (st.fireExcludesPackaging && input.packaging.has(ingredientId)) return 0;
    const own = input.fireOverride.get(productId);
    return own !== null && own !== undefined ? own : st.fire;
  };

  // Hareketler: gün + malzeme + tür + kaynak başına toplanır (tasarım §4.2)
  const agg = new Map<string, LedgerMoveInput & { ingredientId: number; order: number }>();
  let order = 0;
  const out = (ingredientId: number, date: string, kind: LedgerMoveKind, qty: number, ref: string) => {
    if (!(qty > EPS)) return;
    const key = `${date}|${ingredientId}|${kind}|${ref}`;
    const cur = agg.get(key);
    if (cur) cur.qty -= qty;
    else agg.set(key, { ingredientId, date, kind, qty: -qty, ref, order: order++ });
  };

  const pendingMap = new Map<string, PendingSale>();
  const pend = (kind: PendingKind, name: string, qty: number, date: string) => {
    // Aynı ad (büyük / küçük harf, I / İ ve boşluk farkı gözetmeden; Satışlar'ın eşleştirme anahtarı) tek satır
    const key = `${kind}|${posMatchKey(name)}`;
    const cur = pendingMap.get(key);
    if (cur) {
      cur.qty += qty;
      cur.lines++;
      if (date < cur.first) cur.first = date;
      if (date > cur.last) cur.last = date;
    } else pendingMap.set(key, { kind, name: name.trim(), qty, lines: 1, first: date, last: date });
  };
  const skipped = { service: 0, legacy: 0 };

  /** Ürünün tüketimini yazar (satış ve online fire'la; zayi / ikram / iptal fire'sız); reçete boşsa false */
  const consume = (productId: number, qty: number, date: string, kind: LedgerMoveKind, ref: string, withFire: boolean, countRule = false): boolean => {
    const r = recipeFor(productId, date);
    if (!r) return false;
    if (countRule) rules[r.rule]++;
    for (const [ingredientId, perUnit] of r.perUnit) {
      const used = perUnit * qty;
      out(ingredientId, date, kind, used, ref);
      if (withFire) out(ingredientId, date, "fire", used * fireRate(productId, ingredientId, date), ref);
    }
    return true;
  };

  // Satış: gün sonunun ürün satırları
  for (const s of input.sales) {
    if (!inPeriod(s.date) || !(s.qty > 0)) continue;
    if (s.isService) {
      skipped.service += s.qty;
      continue;
    }
    if (s.productId === null) {
      if (s.legacy) skipped.legacy += s.qty;
      else pend("eslesmedi", s.posName, s.qty, s.date);
      continue;
    }
    if (!consume(s.productId, s.qty, s.date, "satis", outflowRef("gun-sonu", s.date), true, true)) pend("recetesiz", s.productName ?? s.posName, s.qty, s.date);
  }

  // Zayi ve ikram: panel (her gün tek kaynak), sonra AsilPOS'un gün sonu (ikram, zayi, hazırlanıp iptal)
  for (const w of input.panelWaste) {
    if (!inPeriod(w.date) || !(w.qty > 0)) continue;
    if (!panelWasteCounts({ ...w, branchId }, tillDays)) continue;
    const ref = outflowRef("zayi", w.id ?? w.date);
    if (w.productId !== null) {
      if (!consume(w.productId, w.qty, w.date, w.kind, ref, false)) pend("recetesiz", w.name, w.qty, w.date);
    } else if (w.ingredientId !== null) {
      out(w.ingredientId, w.date, w.kind, w.qty * (w.factor > 0 ? w.factor : 1), ref);
    }
  }
  for (const l of input.asilposWaste) {
    if (!inPeriod(l.date) || !(l.qty > 0)) continue;
    if (l.isService) {
      skipped.service += l.qty;
      continue;
    }
    const kind: LedgerMoveKind = l.iptal ? "iptal" : l.kind;
    if (l.productId === null) {
      if (l.legacy) skipped.legacy += l.qty;
      else pend("eslesmedi", l.posName, l.qty, l.date);
      continue;
    }
    if (!consume(l.productId, l.qty, l.date, kind, outflowRef("gun-sonu", l.date), false)) pend("recetesiz", l.productName ?? l.posName, l.qty, l.date);
  }

  // Online (yalnız siteye bağlı şube): kasadan geçmeyen siparişler, ay kaydı kapsadığı günlere eşit bölünür
  let online: LedgerOutflows["online"] = null;
  if (input.online) {
    online = { orders: 0, tillOrders: 0, months: [] };
    const firstMonth = startsOn.slice(0, 7);
    for (const m of input.online) {
      if (m.month < firstMonth || `${m.month}-01` > to) continue;
      online.orders += m.orders;
      online.tillOrders += m.tillOrders;
      online.months.push(m.month);
      // Kaydın kapsadığı günler: ayın 1'i – through (ay başı sabahı çekilen kayıt henüz tam gün kapsamaz: 1'ine)
      const last = m.through >= `${m.month}-01` ? m.through : `${m.month}-01`;
      const span = Math.min(daysInMonth(m.month), Number(last.slice(8)));
      const days: string[] = [];
      for (let d = `${m.month}-01`, i = 0; i < span; d = addDays(d, 1), i++) days.push(d);
      const ref = outflowRef("online", m.month);
      for (const o of m.lines) {
        if (!(o.qty > 0)) continue;
        if (o.productId === null) {
          pend("eslesmedi", o.name, o.qty, `${m.month}-01`);
          continue;
        }
        // Reçetesi boş olan günlerin payı bekler (reçete ay içinde yazıldıysa yalnız öncesi)
        let waiting = 0;
        for (const day of days) {
          if (inPeriod(day) && !consume(o.productId, o.qty / span, day, "online", ref, true)) waiting += o.qty / span;
        }
        if (waiting > EPS) pend("recetesiz", o.name, waiting, `${m.month}-01`);
      }
    }
  }

  const moves = new Map<number, LedgerMoveInput[]>();
  for (const m of [...agg.values()].sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1))) {
    const { ingredientId, order: _o, ...move } = m;
    void _o;
    const list = moves.get(ingredientId);
    if (list) list.push(move);
    else moves.set(ingredientId, [move]);
  }
  const pending = [...pendingMap.values()].sort((a, b) => (a.kind === b.kind ? b.qty - a.qty || a.name.localeCompare(b.name, "tr") : a.kind === "eslesmedi" ? -1 : 1));
  return {
    moves,
    pending,
    skipped,
    rules,
    lastDay: received.length ? received.reduce((a, b) => (b > a ? b : a)) : null,
    missingDays: missingAsilposDays(startsOn, to, received, input.closedDays ?? [], 62),
    online,
  };
}

/** Bekleyenlerin toplamı (adet ve satır) */
export function pendingTotals(pending: readonly PendingSale[]): { qty: number; lines: number; names: number } {
  return { qty: pending.reduce((a, p) => a + p.qty, 0), lines: pending.reduce((a, p) => a + p.lines, 0), names: pending.length };
}
