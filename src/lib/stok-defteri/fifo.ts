/**
 * Defterin FIFO yürüyüşü (tasarım §5): bir şube + malzemenin hareketleri tarih sırasıyla katman kuyruğundan geçer.
 *
 * 1. Aynı gün girişler çıkışlardan önce (mal sabah gelir); aynı türde verilen sıra korunur (fatura kimliği sırası).
 *    İstisna: sayım farkı (ST1-6 mühür) artı da olsa o günün bütün hareketlerinden sonra yürür (sayım günün sonundaki
 *    stoktur; artı fark aynı günün satışından önce eksiği kapatmaz). Açık dönemde sayım farkı yoktur.
 * 2. Çıkış en eski katmandan düşer; katman biterse sıradakine geçer; her parça kendi birim maliyetiyle değerlenir.
 * 3. Katman kalmazsa çıkış eksik parti açar (eksi bakiye; K6). Sonradan gelen giriş önce eksiği kapatır ve kapanan
 *    parçanın değeri o girişin birim maliyetine döner; kapanmayan kısım ay sonu fiyatıyla (`fallbackUnit`) kalır.
 * 4. İade (eksi miktarlı fatura) tarihinde ya da öncesinde alınmış EN YENİ katmanlardan düşer (dönemsel FIFO'nun kuralı,
 *    src/lib/calc/fifo.ts buildLots).
 *
 * Saf: açık dönem her okunuşta baştan yürür, böylece sonradan gelen düzeltmeler (gün sonu, fatura kalemi) kendiliğinden
 * yerine oturur (K2).
 */
import type { LedgerLayer, LedgerMove, LedgerMoveInput } from "./turler";

const EPS = 1e-9;

/** Yürüyüşün sonucu */
export interface FifoWalk {
  /** Değerlenmiş hareketler, yürüyüş sırasıyla */
  moves: LedgerMove[];
  /** Kalan katmanlar, en eskiden yeniye */
  layers: LedgerLayer[];
  /** Kapanmamış eksik parti (≥ 0): bakiye eksiyse bu kadar */
  shortQty: number;
  /** Bakiye: kalan katmanlar − eksik parti */
  qty: number;
  /** Bakiyenin değeri: katmanların değeri − eksik parti × ay sonu fiyatı (hareketlerin değer toplamına eşit) */
  value: number;
}

/**
 * Aynı gün içindeki sıra: girişler, çıkışlar, en sonda sayım farkı (ST1-6: sayım günün sonundaki stoktur; fark o günün
 * bütün hareketlerinden sonra yazılır, artı fark o günün satışından önce eksiği kapatmaz). Sayım farkı açık dönemde hiç
 * üretilmez: açık dönemin sırası değişmedi
 */
const dayRank = (m: { qty: number; kind?: LedgerMoveInput["kind"] }) => (m.kind === "sayim_farki" ? 2 : m.qty < 0 ? 1 : 0);

/** Hareketleri yürüyüş sırasına koyar: gün, aynı gün girişler önce, sonra çıkışlar, sayım farkı en son; sonra verilen sıra */
export function orderMoves<T extends Pick<LedgerMoveInput, "date" | "qty"> & { kind?: LedgerMoveInput["kind"] }>(moves: readonly T[]): T[] {
  return moves
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (a.m.date === b.m.date ? dayRank(a.m) - dayRank(b.m) || a.i - b.i : a.m.date < b.m.date ? -1 : 1))
    .map((x) => x.m);
}

/**
 * Hareketleri FIFO ile yürütür. `fallbackUnit`: katman kalmayınca eksik partinin geçici fiyatı (malzemenin ay sonu fiyatı,
 * kendi biriminde). Başlangıç sayımı da bir giriş hareketidir (`baslangic`, katman başına bir hareket).
 */
export function walkFifo(input: readonly LedgerMoveInput[], fallbackUnit: number): FifoWalk {
  const queue: LedgerLayer[] = [];
  /** Kapanmamış eksik parçalar: hangi çıkışın, ne kadarı (en eski önce) */
  const shorts: { move: number; qty: number }[] = [];
  const out: LedgerMove[] = [];
  /** Çıkışların eksik parçalarının kapanınca aldığı değer (çıkış başına, eksi) */
  const covered = new Map<number, number>();

  for (const m of orderMoves(input)) {
    const idx = out.length;
    if (m.qty > EPS) {
      const unitCost = m.unitCost ?? 0;
      let left = m.qty;
      // Önce eksik parti kapanır: kapanan parça girişin fiyatıyla değerlenir
      while (left > EPS && shorts.length) {
        const s = shorts[0];
        const take = Math.min(left, s.qty);
        covered.set(s.move, (covered.get(s.move) ?? 0) - take * unitCost);
        s.qty -= take;
        left -= take;
        if (s.qty <= EPS) shorts.shift();
      }
      if (left > EPS) queue.push({ qty: left, unitCost, date: m.date, kind: m.kind, ref: m.ref ?? null, estimated: !!m.estimated });
      out.push({ ...m, value: m.qty * unitCost, shortQty: 0 });
      continue;
    }
    if (m.qty < -EPS) {
      let left = -m.qty;
      let value = 0;
      // İade en yeni (tarihinde ya da öncesinde girmiş) katmandan, öbür çıkışlar en eskiden
      const order = m.kind === "iade" ? queue.map((_, i) => i).reverse() : queue.map((_, i) => i);
      for (const i of order) {
        if (left <= EPS) break;
        const l = queue[i];
        if (l.qty <= EPS || (m.kind === "iade" && l.date > m.date)) continue;
        const take = Math.min(left, l.qty);
        value -= take * l.unitCost;
        l.qty -= take;
        left -= take;
      }
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].qty <= EPS) queue.splice(i, 1);
      if (left > EPS) shorts.push({ move: idx, qty: left });
      out.push({ ...m, value, shortQty: left > EPS ? left : 0 });
      continue;
    }
    out.push({ ...m, value: 0, shortQty: 0 });
  }

  // Kapanmayan eksik parça ay sonu fiyatıyla; kapananlar girişin fiyatıyla
  const open = new Map<number, number>();
  for (const s of shorts) open.set(s.move, (open.get(s.move) ?? 0) + s.qty);
  for (let i = 0; i < out.length; i++) {
    const mv = out[i];
    if (mv.qty >= 0) continue;
    const still = open.get(i) ?? 0;
    mv.value += (covered.get(i) ?? 0) - still * fallbackUnit;
    mv.shortQty = still;
  }
  const shortQty = shorts.reduce((a, s) => a + s.qty, 0);
  const layersQty = queue.reduce((a, l) => a + l.qty, 0);
  const layersVal = queue.reduce((a, l) => a + l.qty * l.unitCost, 0);
  return { moves: out, layers: queue, shortQty, qty: layersQty - shortQty, value: layersVal - shortQty * fallbackUnit };
}

/** Katmanlardan başlangıç hareketleri: her katman dönemin ilk günü bir giriş (`baslangic`), sırası korunur */
export function openingMoves(layers: readonly LedgerLayer[], startsOn: string): LedgerMoveInput[] {
  return layers
    .filter((l) => l.qty > EPS)
    .map((l) => ({ date: startsOn, kind: "baslangic" as const, qty: l.qty, unitCost: l.unitCost, ref: l.ref, estimated: l.estimated }));
}
