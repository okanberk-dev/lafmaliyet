/**
 * Elle stok hareketi (ST1-4; tasarım docs/planlar/surekli-stok.md §9.2, §9.4, kullanıcı belgesi docs/STOK-DEFTERI.md):
 * faturasız şubenin **mal girişi** ve yöneticinin **düzeltmesi**. Saf kurallar: formun doğrulaması, satırın malzemenin kendi
 * birimine çevrilmesi, deftere giren hareketler ve tutarı girilmemiş girişin fiyatı (son alış fiyatı, "tahmini maliyet").
 *
 * - Mal girişi artı miktardır; tutar isteğe bağlıdır (KDV hariç, satırın toplamı). Personel girer, tutarı ne görür ne yazar.
 * - Düzeltme ± miktardır, nedeni zorunludur, yalnız yönetici. Eksi düzeltme FIFO ile düşer; artı düzeltme son alış
 *   fiyatıyla girer (tahmini). Düzeltme sayım değildir: dönemi kapatmaz.
 * - Silme yok, iptal var (yönetici, nedenle): iptal edilen satır deftere girmez.
 * - Transfer (ST1-4c, §9.3; yalnız yönetici): şubeden şubeye, çift satır (çıkan eksi, giren artı, ortak `transfer_key`).
 *   Çıkan şubeden FIFO ile düşer; giren şubeye çıkan şubenin o çıkıştaki FIFO birim maliyetiyle girer (bulunamazsa son alış
 *   fiyatıyla, tahmini). İptal iki satırı birlikte kapatır.
 * - Elle faturaya bağlama (ST1-4c, §8.4): mal girişi kalemsiz elle girilmiş bir faturaya bağlanabilir; faturanın kalemleri
 *   sonradan deftere girerse (Paraşüt'e bağlandı) bağlı giriş yok sayılır, mal iki kez sayılmaz.
 * - Gelir-gider mal maliyeti değişmez: bu kayıtlar yalnız stok defterini besler.
 */
import { z } from "zod";

import type { Unit } from "@/lib/calc/types";
import { addDays } from "@/lib/reminders";

import { displayUnit, toBaseQty } from "./birim";
import type { LedgerMoveInput } from "./turler";
import type { Dil } from "@/lib/dil";
import { zMetin } from "@/lib/dil/hata";
import { defterMetin } from "./defter-metin";

export const STOCK_ENTRY_KINDS = ["giris", "duzeltme", "transfer"] as const;
export type StockEntryKind = (typeof STOCK_ENTRY_KINDS)[number];
/** Mal girişi formunun türleri (transferin kendi eylemi var: iki şube) */
export const ENTRY_FORM_KINDS = ["giris", "duzeltme"] as const;
export type EntryFormKind = (typeof ENTRY_FORM_KINDS)[number];

export const stockEntryLabel = (dil: Dil = "tr"): Record<StockEntryKind, string> => {
  const soz = defterMetin(dil);
  return { giris: soz.malGirisi.malGirisi2, duzeltme: soz.malGirisi.duzeltme, transfer: "Transfer" };
};
export const STOCK_ENTRY_LABEL = stockEntryLabel();

/** Ekran yolu: Stok sayımı › Mal girişi */
export const STOCK_ENTRY_PATH = "/panel/sayim/mal-girisi";

/** Bir kayıtta en çok bu kadar satır (telefon formu; büyük teslimat iki kayda bölünür) */
export const STOCK_ENTRY_MAX_LINES = 40;

/** Düzeltmenin hazır nedenleri (tasarım §9.4); "Başka" serbest metinle */
export const adjustReasons = (dil: Dil = "tr"): readonly string[] => {
  const soz = defterMetin(dil);
  return [soz.malGirisi.bozuldu, soz.malGirisi.kayitHatasi, soz.malGirisi.sayimDuzeltmesi, soz.malGirisi.baska];
};
export const ADJUST_REASONS = adjustReasons();
/** Kayıttaki nedenin sözü: hazır neden kişinin dilinde, serbest metin yazıldığı gibi (kayıtta her zaman Türkçesi durur) */
export const adjustReasonText = (reason: string, dil: Dil = "tr"): string => adjustReasons(dil)[ADJUST_REASONS.indexOf(reason)] ?? reason;
/** Düzeltmenin kayıttaki notu ("Bozuldu · dolap arızası"): baştaki hazır neden okuyanın dilinde, gerisi yazıldığı gibi */
export const adjustNoteText = (note: string, dil: Dil = "tr"): string => {
  const [reason, ...rest] = note.split(" · ");
  return [adjustReasonText(reason, dil), ...rest].join(" · ");
};

/** Hareketin kaynağı: "giris:12" (mal girişi ya da düzeltme kaydının kimliği) */
export const entryRef = (id: number) => `giris:${id}`;

const zQty = z.number({ message: zMetin(defterMetin, (m) => m.malGirisi.miktarGirin) }).finite();

/** Formun bir satırı: malzeme, girilen miktar ve birimi (sayım birimi önerilir), isteğe bağlı tutar */
export const stockEntryLineSchema = z.object({
  ingredientId: z.number().int().positive(),
  qty: zQty.refine((v) => v !== 0, zMetin(defterMetin, (m) => m.malGirisi.miktarSifirOlamaz)).refine((v) => Math.abs(v) <= 1_000_000, zMetin(defterMetin, (m) => m.malGirisi.miktarCokBuyuk)),
  /** Girilen birimin adı (KG, LT, ADET, gr…) ve malzemenin kendi birimine çarpanı (KG → gr: 1000) */
  unit: z.string().trim().min(1).max(12),
  factor: z.number().finite().positive().max(1_000_000),
  /** Satırın tutarı, KDV hariç; boş = son alış fiyatıyla tahmini */
  amount: z.number().finite().min(0, zMetin(defterMetin, (m) => m.malGirisi.tutarEksiOlamaz)).max(100_000_000).nullable().optional(),
});
export type StockEntryLineInput = z.input<typeof stockEntryLineSchema>;

/** Satırın denetimi: mal girişi ve transfer artı miktar; düzeltmede ve transferde tutar yok (son alış fiyatı ya da FIFO) */
export function entryLineIssue(kind: StockEntryKind, line: { qty: number; amount?: number | null }, dil: Dil = "tr"): string | null {
  const soz = defterMetin(dil);
  if (kind === "giris" && !(line.qty > 0)) return soz.malGirisi.malGirisindeMiktarSifirdan;
  if (kind === "transfer" && !(line.qty > 0)) return soz.malGirisi.transferdeMiktarSifirdanBuyuk;
  const amount = line.amount !== null && line.amount !== undefined;
  if (kind === "duzeltme" && amount) return soz.malGirisi.duzeltmeyeTutarYazilmazArti;
  if (kind === "transfer" && amount) return soz.malGirisi.transfereTutarYazilmazMal;
  return null;
}

/** Transferin denetimi: iki ayrı şube */
export function transferIssue(from: string, to: string, dil: Dil = "tr"): string | null {
  const soz = defterMetin(dil);
  return from === to ? soz.malGirisi.cikanVeGirenSube : null;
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
  /** Bağlandığı elle girilmiş fatura (yalnız mal girişinde) */
  invoiceId?: number | null;
}

/** Defter hareketlerinin ek girdileri */
export interface EntryMoveOptions {
  /**
   * Gelen transfer satırının (kimliği) birim maliyeti: çıkan şubenin o çıkıştaki FIFO maliyeti (transferCostsFrom). Yoksa
   * satır son alış fiyatıyla, tahmini girer
   */
  transferCosts?: ReadonlyMap<number, number>;
  /** Kalemleri deftere girmiş faturalar: bunlara bağlı mal girişi yok sayılır (§8.4, supersedeManual) */
  lineInvoices?: ReadonlySet<number>;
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
export function entryMoves(rows: readonly StockEntryRow[], startsOn: string, to: string, opts: EntryMoveOptions = {}): Map<number, LedgerMoveInput[]> {
  const out = new Map<number, LedgerMoveInput[]>();
  for (const r of rows) {
    if (r.voidedAt || r.date < startsOn || r.date > to || !(Math.abs(r.qty) > 0)) continue;
    const ref = entryRef(r.id);
    let move: LedgerMoveInput;
    if (r.kind === "transfer") {
      const cost = opts.transferCosts?.get(r.id);
      move =
        r.qty < 0
          ? { date: r.date, kind: "transfer_cikis", qty: r.qty, ref }
          : cost !== undefined && Number.isFinite(cost) && cost >= 0
            ? { date: r.date, kind: "transfer_giris", qty: r.qty, unitCost: cost, ref }
            : { date: r.date, kind: "transfer_giris", qty: r.qty, ref, estimated: true };
    } else if (r.kind === "giris") {
      // Faturasının kalemleri geldiyse kalemler esastır (§8.4)
      if (r.invoiceId && opts.lineInvoices?.has(r.invoiceId)) continue;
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

/**
 * Gelen transfer satırlarının birim maliyeti (§9.3): çıkan şubenin yürüyüşündeki eş çıkış hareketinin FIFO değeri ÷ miktarı.
 * `pairs`: gelen satır kimliği → çıkan satır kimliği; `outMoves`: çıkan şubenin yürüyüşten çıkmış hareketleri (ref, qty,
 * value). Bulunamayan (çıkan şubede açık dönem yok, malzeme izlenmiyor) satır listede olmaz: son alış fiyatıyla girer
 */
export function transferCostsFrom(pairs: ReadonlyMap<number, number>, outMoves: Iterable<{ ref?: string | null; qty: number; value: number }>): Map<number, number> {
  const byRef = new Map<string, { qty: number; value: number }>();
  for (const m of outMoves) if (m.ref && m.qty < 0) byRef.set(m.ref, m);
  const out = new Map<number, number>();
  for (const [inId, outId] of pairs) {
    const m = byRef.get(entryRef(outId));
    if (m && Math.abs(m.qty) > 0 && Number.isFinite(m.value)) out.set(inId, m.value / m.qty);
  }
  return out;
}

// ---------------------------------------------------------------- Şubenin stok kipi (§9.1)

/**
 * Şubenin sürekli stok kipi (şube ayarı `stok.defter.kip`): **faturalı** şubede girişler faturadan gelir, eksi bakiye "faturası
 * gelmemiş olabilir" (kırmızı); **faturasız** şubede girişler mal girişi ve transferden, eksi bakiye "giriş kaydı yok" (gri).
 * Kip yalnız uyarıların dilini değiştirir; hesap aynıdır. Seçilmemişse şubenin fatura bağlantısından: bağlıysa faturalı
 */
export const STOCK_LEDGER_KIPS = ["faturali", "faturasiz"] as const;
export type StockLedgerKip = (typeof STOCK_LEDGER_KIPS)[number];
export const stockLedgerKipLabel = (dil: Dil = "tr"): Record<StockLedgerKip, string> => {
  const soz = defterMetin(dil);
  return { faturali: soz.malGirisi.faturali, faturasiz: soz.malGirisi.faturasiz };
};
export const STOCK_LEDGER_KIP_LABEL = stockLedgerKipLabel();

export function effectiveKip(kip: StockLedgerKip | null | undefined, invoicesLinked: boolean): StockLedgerKip {
  return kip ?? (invoicesLinked ? "faturali" : "faturasiz");
}

/** Eksi bakiyenin rozeti ve açıklaması, kipe göre */
export function negativeBalanceBadge(kip: StockLedgerKip, dil: Dil = "tr"): { tone: "red" | "gray"; label: string; title: string } {
  const soz = defterMetin(dil);
  return kip === "faturali"
    ? { tone: "red", label: soz.malGirisi.eksi, title: soz.malGirisi.faturasiGelmemisOlabilirBekleyen }
    : { tone: "gray", label: soz.malGirisi.eksi, title: soz.malGirisi.girisKaydiYokGelen };
}

/** Yöneticinin elle stok hareketini (mal girişi, düzeltme, transfer) geçmişe yazabileceği en çok gün */
export const STOCK_ENTRY_BACK_DAYS = 62;

/**
 * Elle stok hareketinin gün kuralı (eylem ve asistanın mal girişi kartı aynı işlevi sorar): ileri güne yazılmaz, bugünün iş
 * gününden `STOCK_ENTRY_BACK_DAYS` günden eskiye yazılmaz. İhlal iletisi ya da null. `what`: iletideki hareketin adı
 */
export function entryDayIssue(date: string, today: string, what: "giris" | "transfer" = "giris", dil: Dil = "tr"): string | null {
  const soz = defterMetin(dil);
  if (date > today) return soz.malGirisi.ileriTariheYazilmaz(soz.malGirisi.hareket[what]);
  if (date < addDays(today, -STOCK_ENTRY_BACK_DAYS)) return soz.malGirisi.enCokGunGeriye(STOCK_ENTRY_BACK_DAYS);
  return null;
}

/** Fatura kaleminin gün ve malzeme anahtarı: "2026-12-08|12" (mal girişi formunun aynı gün uyarısı, ST1-4c (6)) */
export const invoiceLineKey = (date: string, ingredientId: number | string) => `${date}|${ingredientId}`;

/** Anahtarlardan yalnız o günün olanları: personelin formuna yalnız yazabildiği gün (bugün) gider */
export const invoiceLineKeysOn = (keys: readonly string[], date: string): string[] => keys.filter((k) => k.startsWith(`${date}|`));

/** Satırın altındaki uyarının başlığı (sonuç, TASARIM.md §4: ≤ 10 sözcük, sonda nokta yok) ve ne yapılacağı */
export const sameDayInvoiceTitle = (dil: Dil = "tr") => defterMetin(dil).malGirisi.buGunBuMalzemenin;
export const SAME_DAY_INVOICE_TITLE = sameDayInvoiceTitle();
export const sameDayInvoiceText = (dil: Dil = "tr") => defterMetin(dil).malGirisi.faturaliMaliYenidenGirmeyin;
export const SAME_DAY_INVOICE_TEXT = sameDayInvoiceText();
/** Asistanın mal girişi kartındaki aynı uyarı (kartta tek cümle dizisi) */
export const sameDayInvoiceWarning = (dil: Dil = "tr") => `${sameDayInvoiceTitle(dil)}. ${sameDayInvoiceText(dil)}`;
export const SAME_DAY_INVOICE_WARNING = sameDayInvoiceWarning();

/**
 * Mal girişi formunun aynı gün uyarısı gösterilsin mi (ST1-4c (6), §8.4): yalnız mal girişinde (düzeltme ve transfer
 * faturaya bakmaz), satırda malzeme seçiliyken ve seçili gün + malzeme için deftere girmiş fatura kalemi varsa (`keys`:
 * `invoiceLineKey` anahtarları, sunucunun `entryInvoiceLineDays` okuması). Engel değil, uyarı: kayıt yine yazılır.
 */
export function sameDayInvoiceLine(keys: ReadonlySet<string>, kind: StockEntryKind, date: string, ingredientId: number | string | null | undefined): boolean {
  if (kind !== "giris" || ingredientId === null || ingredientId === undefined || ingredientId === "") return false;
  return keys.has(invoiceLineKey(date, ingredientId));
}
