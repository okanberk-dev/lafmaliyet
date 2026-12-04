/**
 * Geçmiş dönem defter raporu (tasarım docs/planlar/surekli-stok.md ST1-6c; docs/STOK-DEFTERI.md): iki TAM sayım arası (ör.
 * Ekim sayımı → Kasım sayımı) için Eldeki stok'la aynı biçimde, salt okur: açılış (önceki sayım) + faturayla giren − satış ×
 * reçete (fire payıyla) − zayi ve ikram = beklenen; sayılan; fark (miktar ve TL, FIFO değeriyle). Hiçbir yere yazılmaz,
 * Gelir-gider ve kapalı aylar bu rapordan etkilenmez.
 *
 * Satış gün gün değil AY AY gelir: eski kasa ayında ay satış listesinden (sales_lines), AsilPOS günlerinde o günlerin
 * ay toplamından (modelin ay satışı, her gün tek kaynak). Ayın tüketimi ayın son günü düşer; FIFO değeri bu yüzden ay
 * ortalaması kadar kaba olabilir (gün gün FIFO yalnız defter açıkken). Saf: kaynaklar okuyucudan gelir
 * (src/server/data/stok-defteri-donem.ts).
 */
import { monthEnd } from "@/lib/reminders";
import type { StockSheet } from "@/lib/calc/engine";

import { fromBaseQty } from "./birim";
import { onHand, type OnHandLine } from "./eldeki";
import { openingFromSheet } from "./baslangic";
import type { LedgerMoveInput, LedgerMoveKind, LedgerOpening, OpeningLine } from "./turler";

const EPS = 1e-9;

/** Bir ayın tüketimi, malzeme başına, malzemenin kendi biriminde */
export interface MonthConsumption {
  month: string;
  /** Satışın reçeteye göre tüketimi (fire hariç) */
  sale: ReadonlyMap<number, number>;
  /** Satışın fire payı */
  fire: ReadonlyMap<number, number>;
  zayi: ReadonlyMap<number, number>;
  ikram: ReadonlyMap<number, number>;
}

/**
 * Bir ayın tüketimi: satılan adet × ürünün bir adedinin reçetesi; fire her malzemede ürünün (ya da ayın) oranıyla
 * (Ambalaj'a ayar açıksa yok); zayi ve ikram kayıtlı tüketim (fire eklenmez). Reçete ve fire okuyucunun kapanışlarıyla
 */
export function monthConsumption(input: {
  month: string;
  sold: ReadonlyMap<number, number>;
  /** Ürünün bir adedinin malzemesi (malzeme → miktar); reçetesi boşsa boş harita */
  perUnit: (productId: number) => ReadonlyMap<number, number>;
  fireRate: (productId: number, ingredientId: number) => number;
  waste: ReadonlyMap<number, { zayi: number; ikram: number }>;
}): MonthConsumption {
  const sale = new Map<number, number>();
  const fire = new Map<number, number>();
  const add = (m: Map<number, number>, id: number, v: number) => m.set(id, (m.get(id) ?? 0) + v);
  for (const [productId, qty] of input.sold) {
    if (!(qty > 0)) continue;
    for (const [ingredientId, per] of input.perUnit(productId)) {
      const used = per * qty;
      add(sale, ingredientId, used);
      add(fire, ingredientId, used * input.fireRate(productId, ingredientId));
    }
  }
  const zayi = new Map<number, number>();
  const ikram = new Map<number, number>();
  for (const [id, w] of input.waste) {
    if (w.zayi > 0) zayi.set(id, w.zayi);
    if (w.ikram > 0) ikram.set(id, w.ikram);
  }
  return { month: input.month, sale, fire, zayi, ikram };
}

/** Ayın tüketim hareketinin kaynağı ("ay:2026-11") */
export const periodRef = (month: string) => `ay:${month}`;

/**
 * Ayların tüketiminden defter hareketleri (eksi miktar): her ay kendi son gününde, satış ve fire ayrı hareket. `to`'dan
 * sonraki gün olamaz (son ay zaten kapanış ayının sonudur)
 */
export function consumptionMoves(months: readonly MonthConsumption[], to: string): Map<number, LedgerMoveInput[]> {
  const out = new Map<number, LedgerMoveInput[]>();
  const push = (id: number, m: LedgerMoveInput) => {
    const list = out.get(id);
    if (list) list.push(m);
    else out.set(id, [m]);
  };
  for (const c of months) {
    const end = monthEnd(`${c.month}-01`);
    const date = end > to ? to : end;
    const kinds: [LedgerMoveKind, ReadonlyMap<number, number>][] = [
      ["satis", c.sale],
      ["fire", c.fire],
      ["zayi", c.zayi],
      ["ikram", c.ikram],
    ];
    for (const [kind, map] of kinds) for (const [id, qty] of map) if (qty > EPS) push(id, { date, kind, qty: -qty, ref: periodRef(c.month) });
  }
  return out;
}

/**
 * Raporun açılışı: önceki sayımın açılışı (openingFromSheet) ve sonraki sayımda olup öncekinde olmayan kalemler sıfır
 * açılışla (sayım listesine ara dönemde eklenmiş malzeme; girişi ve tüketimi olabilir)
 */
export function periodOpening(before: StockSheet, after: StockSheet, startsOn: string): LedgerOpening {
  const opening = openingFromSheet(before, startsOn);
  const have = new Set(opening.lines.map((l) => l.ingredientId));
  const extra: OpeningLine[] = [];
  for (const g of after.groups)
    for (const l of g.lines) {
      if (l.archived || l.qty === null || have.has(l.ingredient.id) || l.ingredient.priceSource === "water") continue;
      extra.push({
        ingredientId: l.ingredient.id,
        name: l.ingredient.name,
        group: g.name,
        unit: l.ingredient.unit,
        countUnit: l.countUnit,
        factor: l.factor,
        qty: 0,
        layers: [],
        value: 0,
        fallbackUnit: l.fallbackUnit,
      });
    }
  return { ...opening, lines: [...opening.lines, ...extra] };
}

/** Raporun satırı: miktarlar sayım biriminde, değerler KDV hariç TL (FIFO) */
export interface PeriodLine {
  ingredientId: number;
  name: string;
  group: string;
  countUnit: string;
  /** Önceki sayım */
  opening: number;
  /** Faturayla giren (iade düşülmüş) */
  inflow: number;
  /** Satışla düşen (reçete × adet + fire payı) */
  sold: number;
  /** Zayi, ikram ve hazırlanıp iptalle düşen */
  wasted: number;
  /** Yöneticinin düzeltmesi (ST1-4), işaretli: artı eklenen, eksi düşülen; yoksa 0 */
  adjusted: number;
  /** Beklenen = açılış + giren − düşen ± düzeltme (eksi olabilir) */
  expected: number;
  /** Sonraki sayım; sayılmadıysa null */
  counted: number | null;
  /** Fark = sayılan − beklenen (eksi: beklenenden az çıktı); sayılmadıysa null */
  diff: number | null;
  /** Beklenenin FIFO değeri */
  expectedValue: number;
  /** Sayılanın değeri (Stok sayımı'nın FIFO tutarı); sayılmadıysa null */
  countedValue: number | null;
  /** Fark değeri = sayılan değer − beklenen değer; sayılmadıysa null */
  diffValue: number | null;
  /** Birim ailesi sayımdan sonra değişti: tüketim bakiyeye katılmadı, fark hesaplanmaz */
  recount: boolean;
}

export interface PeriodReport {
  from: string;
  to: string;
  lines: PeriodLine[];
  totals: {
    openingValue: number;
    expectedValue: number;
    countedValue: number;
    /** Yalnız sayılan kalemlerin farkı */
    diffValue: number;
    /** Sayılmayan (kapanış sayımında boş) kalem sayısı */
    uncounted: number;
  };
}

const sumKinds = (moves: readonly { kind: LedgerMoveKind; qty: number }[], kinds: readonly LedgerMoveKind[]) =>
  moves.reduce((a, m) => (m.qty < 0 && kinds.includes(m.kind) ? a - m.qty : a), 0);

/**
 * Rapor: açılış ve hareketler FIFO'dan geçer (Eldeki stok'la aynı `onHand`), sayılan kapanış sayımından. Sayılan miktar
 * kapanış sayımının kendi çarpanıyla, açılışın sayım birimine çevrilir (aynı aile)
 */
export function buildPeriodReport(a: {
  opening: LedgerOpening;
  after: StockSheet;
  moves: ReadonlyMap<number, readonly LedgerMoveInput[]>;
  to: string;
  currentUnit?: Parameters<typeof onHand>[2];
}): PeriodReport {
  const lines = onHand(a.opening, a.moves, a.currentUnit);
  const counted = new Map<number, { qty: number; factor: number; amount: number }>();
  for (const g of a.after.groups) for (const l of g.lines) if (l.qty !== null) counted.set(l.ingredient.id, { qty: l.qty, factor: l.factor, amount: l.amount });
  const out: PeriodLine[] = lines.map((l: OnHandLine) => {
    const c = counted.get(l.ingredientId) ?? null;
    const base = c ? c.qty * c.factor : null;
    const countedQty = base === null ? null : fromBaseQty(base, l.factor);
    // Faturayla ve mal girişiyle giren, iade düşülmüş (iade eksi miktarlı hareket; ST1-4 mal girişi `giris`)
    const inflow = l.moves.reduce((s, m) => (m.kind === "fatura" || m.kind === "iade" || m.kind === "giris" ? s + m.qty : s), 0);
    const sold = sumKinds(l.moves, ["satis", "fire", "online"]);
    const wasted = sumKinds(l.moves, ["zayi", "ikram", "iptal"]);
    // Düzeltme işaretli toplanır (sumKinds çıkışları artı verir; düzeltme iki yönlü)
    const adjusted = l.moves.reduce((s, m) => (m.kind === "duzeltme" ? s + m.qty : s), 0);
    const usable = c !== null && !l.recount;
    return {
      ingredientId: l.ingredientId,
      name: l.name,
      group: l.group,
      countUnit: l.countUnit,
      opening: l.openingCountQty,
      inflow: fromBaseQty(inflow, l.factor),
      sold: fromBaseQty(sold, l.factor),
      wasted: fromBaseQty(wasted, l.factor),
      adjusted: fromBaseQty(adjusted, l.factor),
      expected: l.countQty,
      counted: countedQty,
      diff: usable && countedQty !== null ? countedQty - l.countQty : null,
      expectedValue: l.value,
      countedValue: c ? c.amount : null,
      diffValue: usable && c ? c.amount - l.value : null,
      recount: l.recount,
    };
  });
  const diffs = out.filter((l) => l.diffValue !== null);
  return {
    from: a.opening.startsOn,
    to: a.to,
    lines: out,
    totals: {
      openingValue: a.opening.value,
      expectedValue: out.reduce((s, l) => s + l.expectedValue, 0),
      countedValue: out.reduce((s, l) => s + (l.countedValue ?? 0), 0),
      diffValue: diffs.reduce((s, l) => s + (l.diffValue ?? 0), 0),
      uncounted: out.filter((l) => l.counted === null).length,
    },
  };
}

/**
 * İki tam sayım arası aday çiftler (şubenin tam sayımları sırasıyla, ardışık): kapanış sayımının ayı → açılış sayımının ayı.
 * `months`: şubenin sayım kaydı olan aylar; `upto`: en geç bu ay. Tam olmayan ay çifte girmez
 */
export function periodPairs(months: Iterable<string>, isComplete: (month: string) => boolean, upto: string): { from: string; to: string }[] {
  const full = [...new Set(months)].filter((m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m <= upto && isComplete(m)).sort();
  return full.slice(1).map((m, i) => ({ from: full[i], to: m }));
}
