/**
 * Eldeki stok (tasarım §11.1): dönemin açılışı + hareketleri FIFO ile yürür, malzeme başına bakiye çıkar. ST1-1'de
 * hareket yalnız başlangıçtır (bakiye = başlangıç sayımı); satış düşüşü (ST1-2) ve fatura girişi (ST1-3) aynı yürüyüşe
 * hareket ekler.
 */
import type { Unit } from "@/lib/calc/types";

import { fromBaseQty, needsRecount } from "./birim";
import { openingMoves, walkFifo } from "./fifo";
import type { LedgerLayer, LedgerMove, LedgerMoveInput, LedgerMoveKind, LedgerOpening } from "./turler";

/** Eldeki stok satırı */
export interface OnHandLine {
  ingredientId: number;
  name: string;
  group: string;
  /** Bakiye, malzemenin kendi biriminde (eksi olabilir: eksik parti) */
  qty: number;
  /** Bakiye, sayım biriminde */
  countQty: number;
  countUnit: string;
  /** FIFO değeri, KDV hariç */
  value: number;
  /** Kalan katmanlar, en eskiden yeniye */
  layers: LedgerLayer[];
  /** Son hareket */
  last: { date: string; kind: LedgerMoveKind } | null;
  moves: LedgerMove[];
  /** Birim ailesi açılıştan sonra değişti: yeniden sayılmalı */
  recount: boolean;
}

/**
 * Açılış ve hareketlerden eldeki stok. `moves`: malzeme başına dönemin öbür hareketleri (ST1-1'de boş). `currentUnit`:
 * malzemenin bugünkü birimi (yoksa açılıştaki). Sıra açılışın sırası (sayım listesinin sırası)
 */
export function onHand(
  opening: LedgerOpening,
  moves: ReadonlyMap<number, readonly LedgerMoveInput[]> = new Map(),
  currentUnit: (ingredientId: number) => Unit | undefined = () => undefined,
): OnHandLine[] {
  return opening.lines.map((l) => {
    const walk = walkFifo([...openingMoves(l.layers, opening.startsOn), ...(moves.get(l.ingredientId) ?? [])], l.fallbackUnit);
    const last = walk.moves.at(-1);
    const now = currentUnit(l.ingredientId) ?? l.unit;
    return {
      ingredientId: l.ingredientId,
      name: l.name,
      group: l.group,
      qty: walk.qty,
      countQty: fromBaseQty(walk.qty, l.factor),
      countUnit: l.countUnit,
      value: walk.value,
      layers: walk.layers,
      last: last ? { date: last.date, kind: last.kind } : null,
      moves: walk.moves,
      recount: needsRecount(l.unit, now),
    };
  });
}

/** Eldeki stoğun toplam değeri: malzemeler + izlenmeyen kalemler (su, listede olmayanlar) */
export function onHandValue(lines: readonly Pick<OnHandLine, "value">[], opening: Pick<LedgerOpening, "extras">): number {
  return lines.reduce((a, l) => a + l.value, 0) + opening.extras.reduce((a, e) => a + e.value, 0);
}
