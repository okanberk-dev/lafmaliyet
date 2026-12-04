/**
 * Elle stok hareketi (ST1-4; tasarım docs/planlar/surekli-stok.md §9.2, §9.4, kullanıcı belgesi docs/STOK-DEFTERI.md):
 * faturasız şubenin **mal girişi** ve yöneticinin **düzeltmesi**. Saf kurallar: formun doğrulaması, satırın malzemenin kendi
 * birimine çevrilmesi, deftere giren hareketler ve tutarı girilmemiş girişin fiyatı (son alış fiyatı, "tahmini maliyet").
 *
 * - Mal girişi artı miktardır; tutar isteğe bağlıdır (KDV hariç, satırın toplamı). Personel girer, tutarı ne görür ne yazar.
 * - Düzeltme ± miktardır, nedeni zorunludur, yalnız yönetici. Eksi düzeltme FIFO ile düşer; artı düzeltme son alış
 *   fiyatıyla girer (tahmini). Düzeltme sayım değildir: dönemi kapatmaz.
 * - Silme yok, iptal var (yönetici, nedenle): iptal edilen satır deftere girmez.
 * - Gelir-gider mal maliyeti değişmez: bu kayıtlar yalnız stok defterini besler.
 */
import { z } from "zod";

import type { Unit } from "@/lib/calc/types";

import { displayUnit, toBaseQty } from "./birim";
import type { LedgerMoveInput } from "./turler";

export const STOCK_ENTRY_KINDS = ["giris", "duzeltme"] as const;
export type StockEntryKind = (typeof STOCK_ENTRY_KINDS)[number];

export const STOCK_ENTRY_LABEL: Record<StockEntryKind, string> = { giris: "Mal girişi", duzeltme: "Düzeltme" };

/** Ekran yolu: Stok sayımı › Mal girişi */
export const STOCK_ENTRY_PATH = "/panel/sayim/mal-girisi";

/** Bir kayıtta en çok bu kadar satır (telefon formu; büyük teslimat iki kayda bölünür) */
export const STOCK_ENTRY_MAX_LINES = 40;

/** Düzeltmenin hazır nedenleri (tasarım §9.4); "Başka" serbest metinle */
export const ADJUST_REASONS = ["Bozuldu", "Kayıt hatası", "Sayım düzeltmesi", "Başka"] as const;

/** Hareketin kaynağı: "giris:12" (mal girişi ya da düzeltme kaydının kimliği) */
export const entryRef = (id: number) => `giris:${id}`;

const zQty = z.number({ message: "Miktar girin" }).finite();

/** Formun bir satırı: malzeme, girilen miktar ve birimi (sayım birimi önerilir), isteğe bağlı tutar */
export const stockEntryLineSchema = z.object({
  ingredientId: z.number().int().positive(),
  qty: zQty.refine((v) => v !== 0, "Miktar sıfır olamaz").refine((v) => Math.abs(v) <= 1_000_000, "Miktar çok büyük"),
  /** Girilen birimin adı (KG, LT, ADET, gr…) ve malzemenin kendi birimine çarpanı (KG → gr: 1000) */
  unit: z.string().trim().min(1).max(12),
  factor: z.number().finite().positive().max(1_000_000),
  /** Satırın tutarı, KDV hariç; boş = son alış fiyatıyla tahmini */
  amount: z.number().finite().min(0, "Tutar eksi olamaz").max(100_000_000).nullable().optional(),
});
export type StockEntryLineInput = z.input<typeof stockEntryLineSchema>;

/** Satırın denetimi: mal girişi artı miktar, düzeltmede tutar yok (artı düzeltme son alış fiyatıyla) */
export function entryLineIssue(kind: StockEntryKind, line: { qty: number; amount?: number | null }): string | null {
  if (kind === "giris" && !(line.qty > 0)) return "Mal girişinde miktar sıfırdan büyük olmalı";
  if (kind === "duzeltme" && line.amount !== null && line.amount !== undefined) return "Düzeltmeye tutar yazılmaz: artı düzeltme son alış fiyatıyla girer";
  return null;
}

/**
 * Malzemenin girilebilen birimleri: önce sayım birimi (KG, LT, ADET…; `displayUnit`), sonra malzemenin kendi birimi (çarpan
 * 1) farklıysa. Form bunları önerir, sunucu yalnız bunları kabul eder
 */
export function entryUnits(ing: { unit: string; countUnit: string | null }): { unit: string; factor: number }[] {
  const shown = displayUnit({ unit: ing.unit as Unit, countUnit: ing.countUnit });
  return shown.factor !== 1 ? [shown, { unit: ing.unit, factor: 1 }] : [shown];
}

/** Saklanan satır (stock_entries) */
export interface StockEntryRow {
  id: number;
  date: string;
  kind: StockEntryKind;
  ingredientId: number;
  /** Malzemenin kendi biriminde, işaretli */
  qty: number;
  amount: number | null;
  voidedAt: Date | string | null;
}

/** Girilen satırın saklanacak miktarı: malzemenin kendi biriminde (çarpanla) */
export function baseQtyOf(line: { qty: number; factor: number }): number {
  return toBaseQty(line.qty, line.factor);
}

/**
 * Deftere giren hareketler, malzeme başına: iptal edilmemiş satırlar `[startsOn, to]` aralığında. Tutarlı girişin birim
 * maliyeti tutar ÷ miktar; tutarsız giriş ve artı düzeltme birim maliyetsiz ve tahmini (`withEntryCosts` son alış
 * fiyatını yürüyüşten önce yazar). Eksi düzeltme çıkıştır (FIFO).
 */
export function entryMoves(rows: readonly StockEntryRow[], startsOn: string, to: string): Map<number, LedgerMoveInput[]> {
  const out = new Map<number, LedgerMoveInput[]>();
  for (const r of rows) {
    if (r.voidedAt || r.date < startsOn || r.date > to || !(Math.abs(r.qty) > 0)) continue;
    const ref = entryRef(r.id);
    let move: LedgerMoveInput;
    if (r.kind === "giris") {
      if (!(r.qty > 0)) continue;
      move = r.amount !== null && r.amount !== undefined ? { date: r.date, kind: "giris", qty: r.qty, unitCost: r.amount / r.qty, ref } : { date: r.date, kind: "giris", qty: r.qty, ref, estimated: true };
    } else {
      move = r.qty > 0 ? { date: r.date, kind: "duzeltme", qty: r.qty, ref, estimated: true } : { date: r.date, kind: "duzeltme", qty: r.qty, ref };
    }
    const list = out.get(r.ingredientId);
    if (list) list.push(move);
    else out.set(r.ingredientId, [move]);
  }
  return out;
}

/**
 * Birim maliyeti olmayan artı hareketlere (tutarsız mal girişi, artı düzeltme) son alış fiyatı: gün sırasıyla kendisinden
 * önceki en yeni giriş hareketinin birim maliyeti (fatura, tutarlı mal girişi, başlangıç katmanı); hiç yoksa `fallback`
 * (malzemenin ay sonu fiyatı). Öbür hareketler olduğu gibi kalır; girdi değişmez
 */
export function withEntryCosts(moves: readonly LedgerMoveInput[], fallback: number): LedgerMoveInput[] {
  const order = moves.map((m, i) => ({ m, i })).sort((a, b) => (a.m.date === b.m.date ? a.i - b.i : a.m.date < b.m.date ? -1 : 1));
  const filled = new Map<number, number>();
  let last: number | null = null;
  for (const { m, i } of order) {
    if (!(m.qty > 0)) continue;
    if (m.unitCost === undefined) filled.set(i, last ?? fallback);
    else last = m.unitCost;
  }
  return moves.map((m, i) => (filled.has(i) ? { ...m, unitCost: filled.get(i)! } : m));
}
