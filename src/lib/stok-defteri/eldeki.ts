/**
 * Eldeki stok (tasarım §11.1, §11.2): dönemin açılışı + hareketleri FIFO ile yürür, malzeme başına bakiye ve hareket
 * geçmişi çıkar. Bakiye = başlangıç + giriş − çıkış: çıkışlar satış, fire, zayi, ikram, iptal, online (cikis.ts; ST1-2),
 * girişler faturanın eşlenmiş kalemleri (giris.ts; ST1-3, iade faturası çıkıştır); hepsi aynı yürüyüşten geçer.
 */
import type { Unit } from "@/lib/calc/types";

import { fromBaseQty, needsRecount } from "./birim";
import { openingMoves, walkFifo } from "./fifo";
import { withEntryCosts } from "./mal-girisi";
import type { LedgerLayer, LedgerMove, LedgerMoveInput, LedgerMoveKind, LedgerOpening } from "./turler";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { defterMetin } from "./defter-metin";

const EPS = 1e-9;

/**
 * Eldeki katmanların ağırlıklı ortalama birim maliyeti (miktar ağırlıklı; malzemenin kendi biriminde). YALNIZ gösterim:
 * çıkış FIFO kalır (en eski parti önce), değer ve eldeki miktar bundan etkilenmez. Katman kalmadıysa null
 */
export function weightedAvgUnitCost(layers: readonly Pick<LedgerLayer, "qty" | "unitCost">[]): number | null {
  let qty = 0;
  let value = 0;
  for (const l of layers) {
    if (!(l.qty > EPS)) continue;
    qty += l.qty;
    value += l.qty * l.unitCost;
  }
  return qty > EPS ? value / qty : null;
}

/** Son girişin fiyatı: en son giren parti (fatura, mal girişi, transfer); hiç giriş yoksa başlangıç sayımının en yeni katmanı */
export interface LastEntryCost {
  /** Birim maliyet, malzemenin kendi biriminde (KDV hariç) */
  unitCost: number;
  date: string;
  kind: LedgerMoveKind;
  /** Fiyat tahmini (faturası bulunamayan başlangıç katmanı) */
  estimated: boolean;
}

/** Yürüyüşün hareketlerinden son girişin fiyatı (iade ve çıkışlar giriş değildir); yoksa null */
export function lastEntryCost(moves: readonly LedgerMove[]): LastEntryCost | null {
  const into = moves.filter((m) => m.qty > EPS && m.unitCost !== undefined);
  const real = into.filter((m) => m.kind !== "baslangic");
  const m = (real.length ? real : into).at(-1);
  return m ? { unitCost: m.unitCost ?? 0, date: m.date, kind: m.kind, estimated: Boolean(m.estimated) } : null;
}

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
  /** Sayım biriminin çarpanı (sayım anındaki) */
  factor: number;
  /** Başlangıç sayımı, sayım biriminde */
  openingCountQty: number;
  /** Dönemde giren toplam (artı), sayım biriminde: başlangıç hariç giriş hareketlerinin toplamı (fatura) */
  inCountQty: number;
  /** Dönemde düşen toplam (artı), sayım biriminde: çıkış hareketlerinin toplamı */
  outCountQty: number;
  /** FIFO değeri, KDV hariç */
  value: number;
  /** Kalan katmanlar, en eskiden yeniye */
  layers: LedgerLayer[];
  /** Son hareket */
  last: { date: string; kind: LedgerMoveKind } | null;
  moves: LedgerMove[];
  /**
   * Eldeki katmanların ağırlıklı ortalama birim maliyeti, malzemenin kendi biriminde (gösterim; çıkış FIFO). Eldeki yoksa
   * ya da eksideyse null
   */
  avgUnitCost: number | null;
  /** Son giriş fiyatı (malzemenin kendi biriminde); girişi olmayan satırda null */
  lastEntry: LastEntryCost | null;
  /** Birim ailesi açılıştan sonra değişti: yeniden sayılmalı */
  recount: boolean;
  /**
   * Yeniden sayılmalı satırda bakiyeye katılmayan hareket sayısı (§5.5: eski birimdeki katmanlar yeni birimin
   * hareketleriyle karıştırılmaz); öbür satırlarda 0
   */
  held: number;
}

/**
 * Açılış ve hareketlerden eldeki stok. `moves`: malzeme başına dönemin öbür hareketleri (satış düşüşü vb.). `currentUnit`:
 * malzemenin bugünkü birimi (yoksa açılıştaki). Birim ailesi değişen malzeme "yeniden sayılmalı" olur ve hareketleri
 * bakiyeye katılmaz (eski birimdeki sayımla yeni birimdeki reçete karışmaz). Sıra açılışın sırası (sayım listesinin sırası)
 */
export function onHand(
  opening: LedgerOpening,
  moves: ReadonlyMap<number, readonly LedgerMoveInput[]> = new Map(),
  currentUnit: (ingredientId: number) => Unit | undefined = () => undefined,
): OnHandLine[] {
  return opening.lines.map((l) => {
    const now = currentUnit(l.ingredientId) ?? l.unit;
    const recount = needsRecount(l.unit, now);
    const own = moves.get(l.ingredientId) ?? [];
    // Tutarsız mal girişi ve artı düzeltme son alış fiyatıyla (ST1-4; yoksa ay sonu fiyatı)
    const walk = walkFifo(withEntryCosts([...openingMoves(l.layers, opening.startsOn), ...(recount ? [] : own)], l.fallbackUnit), l.fallbackUnit);
    const last = walk.moves.at(-1);
    const out = walk.moves.reduce((a, m) => (m.qty < 0 ? a - m.qty : a), 0);
    const into = walk.moves.reduce((a, m) => (m.qty > 0 && m.kind !== "baslangic" ? a + m.qty : a), 0);
    return {
      ingredientId: l.ingredientId,
      name: l.name,
      group: l.group,
      qty: walk.qty,
      countQty: fromBaseQty(walk.qty, l.factor),
      countUnit: l.countUnit,
      factor: l.factor,
      openingCountQty: fromBaseQty(l.qty, l.factor),
      inCountQty: fromBaseQty(into, l.factor),
      outCountQty: fromBaseQty(out, l.factor),
      value: walk.value,
      layers: walk.layers,
      last: last ? { date: last.date, kind: last.kind } : null,
      moves: walk.moves,
      avgUnitCost: walk.qty > EPS ? weightedAvgUnitCost(walk.layers) : null,
      lastEntry: lastEntryCost(walk.moves),
      recount,
      held: recount ? own.length : 0,
    };
  });
}

/** Eldeki stoğun toplam değeri: malzemeler + izlenmeyen kalemler (su, listede olmayanlar) */
export function onHandValue(lines: readonly Pick<OnHandLine, "value">[], opening: Pick<LedgerOpening, "extras">): number {
  return lines.reduce((a, l) => a + l.value, 0) + opening.extras.reduce((a, e) => a + e.value, 0);
}

/** Reçetesi olmayan sayılan malzeme (satışla düşmez) */
export interface RecipelessLine {
  ingredientId: number;
  name: string;
  group: string;
  /** Başlangıçta sayılan miktar, sayım biriminde */
  countQty: number;
  countUnit: string;
}

/**
 * Başlangıçta sayılmış (miktarı sıfırdan büyük) ama HİÇBİR reçetede geçmeyen malzemeler: satış bunlardan hiçbir şey
 * düşmez, eldeki stok sayımdaki miktarda sabit kalır (ambalaj, taşıyıcı, yan ürün). `inRecipe`: reçetelerde geçen malzeme
 * kimlikleri. Sıfır sayılan kalem uyarı sayılmaz (0 sayılmış, düşecek bir şey yok). Sayım listesinin sırasıyla
 */
export function recipelessCounted(lines: readonly Pick<OnHandLine, "ingredientId" | "name" | "group" | "openingCountQty" | "countUnit">[], inRecipe: ReadonlySet<number>): RecipelessLine[] {
  return lines
    .filter((l) => l.openingCountQty > EPS && !inRecipe.has(l.ingredientId))
    .map((l) => ({ ingredientId: l.ingredientId, name: l.name, group: l.group, countQty: l.openingCountQty, countUnit: l.countUnit }));
}

/** Hareket geçmişinin satırı (§11.2): gün, tür, kaynak; miktar ve yürüyen bakiye sayım biriminde */
export interface HistoryRow {
  date: string;
  kind: LedgerMoveKind;
  /** Kaynak ("gun-sonu:2026-12-05", "zayi:12", "online:2026-12"); başlangıçta boş */
  ref: string | null;
  /** İşaretli miktar, sayım biriminde */
  qty: number;
  /** FIFO değeri (girişte artı, çıkışta eksi), KDV hariç */
  value: number;
  /** Hareketten sonraki bakiye, sayım biriminde */
  balance: number;
  /** Çıkışın o an katman kalmadığı için eksik partiden karşılanan kısmı (sayım biriminde) */
  short: number;
}

/**
 * Malzemenin hareket geçmişi, yürüyüş sırasıyla, yürüyen bakiyeyle. Başlangıç katmanları tek satırda toplanır (katman
 * başına bir giriş hareketi ekranda gürültüdür; katmanlar ayrıca listelenir)
 */
export function moveHistory(line: Pick<OnHandLine, "moves" | "factor">): HistoryRow[] {
  const rows: HistoryRow[] = [];
  let balance = 0;
  for (const m of line.moves) {
    balance += m.qty;
    const prev = rows.at(-1);
    if (prev && m.kind === "baslangic" && prev.kind === "baslangic" && prev.date === m.date) {
      prev.qty += fromBaseQty(m.qty, line.factor);
      prev.value += m.value;
      prev.balance = fromBaseQty(balance, line.factor);
      continue;
    }
    rows.push({
      date: m.date,
      kind: m.kind,
      ref: m.kind === "baslangic" ? null : (m.ref ?? null),
      qty: fromBaseQty(m.qty, line.factor),
      value: m.value,
      balance: fromBaseQty(balance, line.factor),
      short: m.shortQty > EPS ? fromBaseQty(m.shortQty, line.factor) : 0,
    });
  }
  return rows;
}

/** Faturanın ekranda yazan kimliği (okuyucu faturalar tablosundan verir) */
export interface InvoiceInfo {
  supplier: string;
  invoiceNo: string | null;
  date: string;
}

/**
 * Hareketin kaynağının ekrandaki adı. `invoices` (fatura kimliği → tedarikçi, numara) verilirse fatura kaynağı
 * "Fatura · Kavurucu · No 123" yazar; yoksa yalnız "Fatura"
 */
export function moveSourceText(ref: string | null, invoices?: ReadonlyMap<number, InvoiceInfo>, dil: Dil = "tr"): string {
  const soz = defterMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  if (!ref) return soz.eldeki.baslangicSayimi;
  const [kind, key] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
  if (kind === "gun-sonu") return soz.eldeki.asilposGunSonu;
  if (kind === "zayi") return soz.eldeki.zayiIkramKaydi;
  if (kind === "online") return soz.eldeki.onlineSiparisler(/^\d{4}-\d{2}$/.test(key) ? monthLabel(key) : key);
  if (kind === "fatura") {
    const info = invoices?.get(Number(key));
    return info ? soz.eldeki.fatura(info.supplier, info.invoiceNo ? ` · No ${info.invoiceNo}` : "") : soz.eldeki.fatura2;
  }
  if (kind === "sayim") {
    // Yeniden mührün sayım farkı satırı (muhur.ts resealDiffRef: "sayim:2026-12#2")
    const [month, no] = key.split("#");
    return no ? soz.eldeki.sayimMuhur(month, no) : soz.eldeki.sayim(key);
  }
  if (kind === "giris") return soz.eldeki.malGirisiDuzeltme(key);
  // Mühürde gönderenin transfer değerleme farkı satırı (muhur.ts transferDiffRef: "transfer-farki:giris:12")
  if (kind === "transfer-farki") return soz.eldeki.transferDegerlemeFarki;
  return ref;
}
