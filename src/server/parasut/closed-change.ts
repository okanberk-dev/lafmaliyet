import "server-only";

import { eq } from "drizzle-orm";

import { accountDate, monthTitle, type ClosedPeriods, type PeriodRecord } from "@/lib/closed-period";
import { dateTR, num, tl2 } from "@/lib/format";
import { purchaseVat } from "@/lib/kdv";
import { ayniTutar } from "@/lib/money";
import { ACTIVITY_DETAIL_MAX } from "@/server/actions/log";
import { schema as s, type DB } from "@/server/db";

import type { LineDraft } from "./mapping";
import { CHANGE_TAIL, pendingPeriod } from "./pending-note";

/*
 * Kapalı ayda bekleyen Paraşüt değişikliğinin farkları ve notu (docs/DONEM-KAPANISI.md §2): tarih ve tutarlar, kalemler,
 * kapalı dönem. Gider faturası ve e-fatura yolu (sync.ts) ile e-fatura belgesinden kalem okuması (lines.ts) kullanır.
 */

/** Açık bir veritabanı işlemi ya da veritabanı */
type Reader = Pick<DB, "select">;

export type LineFigures = Pick<LineDraft, "productKey" | "productName" | "unit" | "quantity" | "unitPrice" | "discount" | "vatRate" | "netTotal">;

/** Kalemin hesaba giren yanı (ürün, birim, miktar, fiyat, iskonto, KDV oranı, tutar) */
const lineKey = (l: LineFigures) => [l.productKey, l.unit ?? "", ...[l.quantity, l.unitPrice, l.discount, l.vatRate, l.netTotal].map((n) => Number(n.toFixed(6)))].join("|");
/** Kalemin yazısı; notta (`short`) ürün adı kısaltılır */
const lineText = (l: LineFigures, short = false) =>
  `${short && l.productName.length > 40 ? `${l.productName.slice(0, 39)}…` : l.productName} ${num(l.quantity, 3)}${l.unit ? ` ${l.unit}` : ""} × ${tl2(l.unitPrice)}${l.discount ? ` −${num(l.discount, 2)} iskonto` : ""} %${num(l.vatRate, 2)} KDV`;

/**
 * Kalemlerin farkı: `removed` çıkan, `added` giren kalem sayısı; `text(n, short)` ilk n çıkan ve ilk n giren kalemin
 * yazısı, değerleriyle ("kalemler: çıkan …, giren …"; kalanı "ve N kalem daha"; `short`: ürün adı kısaltılır)
 */
export type LineChange = { removed: number; added: number; text: (n: number, short: boolean) => string };

/**
 * Kalemlerin farkı (sırası önemsiz); aynıysa null. Notta ilk çıkan ve ilk giren kalem yazılır (`text(1, true)`), işlem
 * geçmişinde sığdığı kadarı (heldLog). Yazısı aynı kalan (yalnız ürün kartı ya da kalem tutarı değişmiş) kalemde neyin
 * değiştiği ayrıca yazılır
 */
export function lineChange(stored: readonly LineFigures[], next: readonly LineFigures[]): LineChange | null {
  const pool = new Map<string, LineFigures[]>();
  for (const l of stored) pool.set(lineKey(l), [...(pool.get(lineKey(l)) ?? []), l]);
  const added: LineFigures[] = [];
  for (const l of next) {
    const same = pool.get(lineKey(l));
    if (same?.length) same.pop();
    else added.push(l);
  }
  const removed = [...pool.values()].flat();
  if (!added.length && !removed.length) return null;
  const twin = (l: LineFigures, others: LineFigures[]) => others.find((o) => lineText(o) === lineText(l));
  const text = (l: LineFigures, others: LineFigures[], short: boolean) => {
    const o = twin(l, others);
    if (!o) return lineText(l, short);
    return `${lineText(l, short)} (${l.productKey !== o.productKey ? "başka ürün kartı" : `kalem tutarı ${tl2(l.netTotal)}`})`;
  };
  const list = (ls: LineFigures[], others: LineFigures[], n: number, short: boolean) =>
    `${ls.slice(0, n).map((l) => text(l, others, short)).join("; ")}${ls.length > n ? ` ve ${ls.length - n} kalem daha` : ""}`;
  const build = (n: number, short: boolean) =>
    `kalemler: ${[removed.length ? `çıkan ${list(removed, added, n, short)}` : "", added.length ? `giren ${list(added, removed, n, short)}` : ""].filter(Boolean).join(", ")}`;
  return { removed: removed.length, added: added.length, text: build };
}

export type Figures = { date: string; amount: number; discount: number; vat: number | null; payable: number };

/**
 * Tarih ve tutarların ayın rakamına giren farkları, değerleriyle: tarih, tutar (ödenecek), KDV, iskonto (KDV hariç tutar
 * yalnız ödenecek ve KDV aynıyken ayrıca söylenir). KDV iki yanda da faturanın KDV'si olarak okunur (purchaseVat: `vat`
 * yoksa ödenecek − net; elle girilmiş ve içe aktarılmış kayıtta `vat` 0'dır), ham sütun karşılaştırılmaz
 */
export function amountChanges(was: Figures, next: Figures): string[] {
  const vatWas = purchaseVat(was);
  const vatNext = purchaseVat(next);
  return [
    was.date !== next.date ? `tarih ${dateTR(was.date)} → ${dateTR(next.date)}` : "",
    !ayniTutar(was.payable, next.payable) ? `tutar ${tl2(was.payable)} → ${tl2(next.payable)}` : "",
    !ayniTutar(vatWas, vatNext) ? `KDV ${tl2(vatWas)} → ${tl2(vatNext)}` : "",
    ayniTutar(was.payable, next.payable) && ayniTutar(vatWas, vatNext) && !ayniTutar(was.amount, next.amount) ? `KDV hariç ${tl2(was.amount)} → ${tl2(next.amount)}` : "",
    !ayniTutar(was.discount, next.discount) ? `iskonto ${tl2(was.discount)} → ${tl2(next.discount)}` : "",
  ].filter(Boolean);
}

/** Ayın rakamına giren farklar: `amounts` tarih ve tutarlar (amountChanges), `lines` kalemler (aynıysa ya da bakılmadıysa null) */
export type FigureChange = { amounts: string[]; lines: LineChange | null };

/** Ayın rakamına giren bir fark var mı */
export const figuresDiffer = (f: FigureChange) => f.amounts.length > 0 || f.lines !== null;

/**
 * Kaydın bugün sayıldığı ay ve `nextDate` ile sayılacağı aydan kapalı olanlar (accountDate: kapanıştan sonra düşmüş, karar
 * bekleyen kayıt hiçbir ayda sayılmaz, kilitli değildir)
 */
export function closedMonthsTouched(match: PeriodRecord, nextDate: string, closed: ClosedPeriods): string[] {
  if (!Object.keys(closed.months).length) return [];
  const now = accountDate(match, closed)?.slice(0, 7);
  const next = accountDate({ date: nextDate, createdAt: match.createdAt, periodDate: match.periodDate }, closed)?.slice(0, 7);
  return [...new Set([now, next])].filter((m): m is string => Boolean(m && closed.months[m])).sort();
}

export type ClosedChange = FigureChange & { months: string[] };

/**
 * Bekleyen değişikliğin işlem geçmişi satırı (`record`: tedarikçi ve fatura numarası). Satır ACTIVITY_DETAIL_MAX
 * karakterde kesildiği için önce nereden geldiği, tarih ve tutarlar ve kapalı dönem yazılır, kalemler sonra ve sığdığı
 * kadar (ilk n çıkan ve giren, kalanı "ve N kalem daha"; ürün adı tam sığmazsa kısaltılır, hiç sığmazsa yalnız sayıları)
 */
function heldLog(record: string, lead: string, change: ClosedChange, period: string): string {
  const head = `${record} · ${lead}${change.amounts.length ? ` (${change.amounts.join(", ")})` : ""}; ${period}, kayıt ve ayın rakamı değişmedi`;
  const lines = change.lines;
  if (!lines) return head;
  // Bir kalemin yazısı en az 20 karakter: satıra her listeden 20'den fazla kalem sığmaz
  const most = Math.min(Math.max(lines.removed, lines.added), 20);
  for (const short of [false, true]) {
    for (let n = most; n >= 1; n--) {
      const text = `${head}; ${lines.text(n, short)}`;
      if (text.length <= ACTIVITY_DETAIL_MAX) return text;
    }
  }
  return `${head}; kalemler: ${[lines.removed ? `${lines.removed} kalem çıktı` : "", lines.added ? `${lines.added} kalem girdi` : ""].filter(Boolean).join(", ")}`;
}

/**
 * Kapalı ayda bekleyen değişikliğin notu. `core`: değişenler (değerleriyle) ve kapalı dönem; aynı değişiklik her eşitlemede
 * yeniden yazılmasın diye buna bakılır (sameChangeWaits). `lead`: değişikliğin nereden geldiği (CHANGE_LEADS). `add` nota
 * yazılır (putChange; kalemlerden ilk çıkan ve ilk giren), `log(record)` işlem geçmişine (heldLog)
 */
export function changeWaitsNote(lead: string, change: ClosedChange): { core: string; add: string; log: (record: string) => string } {
  const titles = change.months.map((a) => monthTitle(a));
  const period = pendingPeriod(titles);
  const parts = [...change.amounts, ...(change.lines ? [change.lines.text(1, true)] : [])];
  const core = `(${parts.join(", ")}); ${period}`;
  return { core, add: `${lead} ${core}${CHANGE_TAIL}`, log: (record) => heldLog(record, lead, change, period) };
}


/** Kaydın yazılı kalemleri, ayın rakamına giren alanlarıyla (lineChange'in karşılaştırdığı) */
export async function storedLines(db: Reader, invoiceId: number): Promise<LineFigures[]> {
  return db
    .select({
      productKey: s.parasutBillLines.productKey,
      productName: s.parasutBillLines.productName,
      unit: s.parasutBillLines.unit,
      quantity: s.parasutBillLines.quantity,
      unitPrice: s.parasutBillLines.unitPrice,
      discount: s.parasutBillLines.discount,
      vatRate: s.parasutBillLines.vatRate,
      netTotal: s.parasutBillLines.netTotal,
    })
    .from(s.parasutBillLines)
    .where(eq(s.parasutBillLines.invoiceId, invoiceId))
    .orderBy(s.parasutBillLines.id);
}
