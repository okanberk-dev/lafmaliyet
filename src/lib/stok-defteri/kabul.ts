/**
 * Faturayla stok girişi şube ayarı ve "Stoğa ekle" kabulü (tasarım docs/planlar/surekli-stok.md §8; ST1-5a, keşif §4.2).
 * Saf: ayar kütüğü (src/lib/branch-settings/groups.ts STOCK_LEDGER_GROUP), okuyucu (src/server/data/stok-defteri-giris.ts),
 * eylemler ve testler aynı kuralı kullanır.
 *
 * Ayar TARİHLİDİR: "şu günden itibaren aç / kapa". Defter türetilen olduğu için ayar geriye işlese bakiye zıplardı; bu
 * yüzden her değişiklik bir gün ve durumla listeye eklenir. Geçerli olan durum faturanın PANELE DÜŞTÜĞÜ gündeki durumdur
 * (sahibin sözü: "fatura gelince"): ayar kapalıyken gelen fatura, kendi tarihi ayardan eski olsa da bekler; ayar açıkken
 * gelmiş fatura sonradan kapansa da kendi gününde girmiş kalır. Hiç değişiklik yoksa
 * ayar AÇIKTIR (bugünkü davranış: eşlenmiş kalem kendi gününde stoğa girer). Kapalı günün faturası stoğa girmez, Bekleyen
 * girişler'de "Stoğa ekle bekliyor" durur; yönetici kabul edince (`stock_invoice_accepts`) kabul gününden girer (defter
 * geçmişi zıplamaz: mal "o gün eklendi").
 */
import type { LotSourceRow } from "@/lib/calc/fifo";
import type { Dil } from "@/lib/dil";
import { defterMetin } from "./defter-metin";

/** Ayarın bir değişikliği: `from` gününden itibaren fatura girişi açık (`on`) ya da kapalı */
export interface InvoiceToStockChange {
  from: string;
  on: boolean;
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Değişiklik listesi en çok bu kadar tutulur. Eski satır düşse o günden önceki günler varsayılan AÇIĞA dönüp defterin geçmişi
 * zıplayacağı için sınıra gelince yeni değişiklik reddedilir (ayar elle çok değişmez)
 */
export const INVOICE_TO_STOCK_MAX = 60;

/**
 * Kayıttan değişiklik listesi: bozuk satır düşer, gün sırasına dizilir, aynı günün ikinci satırı birincinin yerine geçer
 * (son yazılan kazanır)
 */
export function readInvoiceToStock(raw: unknown): InvoiceToStockChange[] {
  if (!Array.isArray(raw)) return [];
  const byDay = new Map<string, boolean>();
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const { from, on } = x as { from?: unknown; on?: unknown };
    if (typeof from !== "string" || !DAY.test(from) || typeof on !== "boolean") continue;
    byDay.set(from, on);
  }
  return [...byDay.entries()].map(([from, on]) => ({ from, on })).sort((a, b) => (a.from < b.from ? -1 : 1));
}

/** Gün için ayarın durumu: o günden önceki son değişiklik; hiç yoksa AÇIK (varsayılan) */
export function invoiceToStockOn(changes: readonly InvoiceToStockChange[], day: string): boolean {
  let on = true;
  for (const c of changes) {
    if (c.from > day) break;
    on = c.on;
  }
  return on;
}

/** Hiçbir gün kapalı değil mi (ayar hiç dokunulmamış ya da hep açık): defter bugünkü gibi, süzgeç yok */
export function invoiceToStockAlwaysOn(changes: readonly InvoiceToStockChange[]): boolean {
  return changes.every((c) => c.on);
}

/**
 * Yeni değişikliği listeye ekler. Geçmiş bir günden başlayamaz (defterin geçmişi değişmez), durumu zaten o olan güne
 * değişiklik yazılmaz; aynı günün eski satırı ve daha ileri tarihli satırlar düşer (son talimat kazanır).
 */
export function planInvoiceToStock(
  changes: readonly InvoiceToStockChange[],
  today: string,
  next: InvoiceToStockChange,
  dil: Dil = "tr",
): { changes: InvoiceToStockChange[] } | { error: string } {
  const m = defterMetin(dil);
  if (!DAY.test(next.from)) return { error: m.kabul.gecersizTarih };
  if (next.from < today) return { error: m.kabul.gecmisBirGundenBaslatilamaz };
  const kept = changes.filter((c) => c.from < next.from);
  // Durum zaten o ve silinecek (aynı gün ya da ileri tarihli) bir talimat da yok, ya da aynı talimat yinelendi: yazılacak bir şey yok
  const result = [...kept, next];
  const repeated = result.length === changes.length && result.every((c, i) => c.from === changes[i].from && c.on === changes[i].on);
  if (repeated || (invoiceToStockOn(kept, next.from) === next.on && kept.length === changes.length)) {
    return { error: next.on ? m.kabul.faturaylaStokGirisiO : m.kabul.faturaylaStokGirisiO2 };
  }
  if (result.length > INVOICE_TO_STOCK_MAX) return { error: m.kabul.buAyarEnCok(INVOICE_TO_STOCK_MAX) };
  return { changes: result };
}

/** Ayarın bugünkü durumu ve (varsa) bir sonraki değişiklik: ekranın özeti */
export function invoiceToStockState(changes: readonly InvoiceToStockChange[], today: string): { on: boolean; since: string | null; next: InvoiceToStockChange | null } {
  const on = invoiceToStockOn(changes, today);
  const past = changes.filter((c) => c.from <= today).at(-1) ?? null;
  const next = changes.find((c) => c.from > today) ?? null;
  return { on, since: past ? past.from : null, next };
}

/** Kabul kaydı: fatura kimliği → kabul günü (`stock_invoice_accepts`, şubenin) */
export type InvoiceAccepts = ReadonlyMap<number, string>;

/** Girmeyen (bekleyen) fatura: kalemleri ayar kapalıyken geldi, kabul edilmedi */
export interface WaitingInvoice {
  invoiceId: number;
  date: string;
  /** Faturanın stoğa girecek (fatura + malzeme) satır sayısı */
  lines: number;
}

/** Fatura kimliği → faturanın panele düştüğü iş günü (`invoices.created_at`'in iş günü) */
export type InvoiceArrivals = ReadonlyMap<number, string>;

/**
 * Stok partisi satırlarını ayara göre ayırır. Ayarın durumu faturanın PANELE DÜŞTÜĞÜ gündeki durumdur (`arrivals`; yoksa
 * faturanın tarihi): o gün açıksa satır kendi gününde girer; kapalıysa ve kabul edilmediyse bekler; kabul edildiyse
 * (`accepts`, kabul günü ≤ `to`) kabul gününden girer (fatura daha yeniyse kendi gününden). Ayar hiç kapanmadıysa satırlar
 * AYNEN geçer (aynı dizi: açıkken sonuç bit düzeyinde aynı).
 */
export function splitInvoiceEntries(
  rows: readonly LotSourceRow[],
  changes: readonly InvoiceToStockChange[],
  accepts: InvoiceAccepts,
  to: string,
  arrivals: InvoiceArrivals = new Map(),
): { entering: readonly LotSourceRow[]; waiting: WaitingInvoice[] } {
  if (invoiceToStockAlwaysOn(changes)) return { entering: rows, waiting: [] };
  const entering: LotSourceRow[] = [];
  const waiting = new Map<number, WaitingInvoice>();
  for (const r of rows) {
    if (invoiceToStockOn(changes, arrivals.get(r.invoiceId) ?? r.date)) {
      entering.push(r);
      continue;
    }
    const acceptedOn = accepts.get(r.invoiceId);
    if (acceptedOn && acceptedOn <= to) {
      entering.push({ ...r, date: acceptedOn > r.date ? acceptedOn : r.date });
      continue;
    }
    const cur = waiting.get(r.invoiceId);
    if (cur) cur.lines++;
    else waiting.set(r.invoiceId, { invoiceId: r.invoiceId, date: r.date, lines: 1 });
  }
  return { entering, waiting: [...waiting.values()].sort((a, b) => (a.date === b.date ? a.invoiceId - b.invoiceId : a.date < b.date ? -1 : 1)) };
}

/** Ayarın işlem geçmişindeki ve ekrandaki cümlesi ("açık", "5 Aralık'tan itibaren kapalı") */
export function invoiceToStockText(on: boolean, from: string | null, label: (day: string) => string, dil: Dil = "tr"): string {
  const m = defterMetin(dil);
  return `${on ? m.kabul.acik : m.kabul.kapali}${from ? m.kabul.itibaren(label(from)) : ""}`;
}
