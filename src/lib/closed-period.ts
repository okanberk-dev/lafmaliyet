/**
 * Dönem kapanışının saf kuralları (docs/DONEM-KAPANISI.md): hangi ay kapanabilir, kapanmış aya sonradan gelen kayıt
 * hesaplarda nerede sayılır, kapanıştaki sağlama bugünküyle tutuyor mu. Veritabanı yok; hem sunucu hem tarayıcı
 * kullanır, tests/donem-kapanisi.test.ts sınar.
 *
 * Kural (en tutucusu): ay kapandıktan SONRA açılan ve tarihi o aya düşen fatura ya da harcama reddedilmez ama hesaplara
 * girmez ("Kapalı döneme düşenler" kutusu). Yönetici karar verir: "Bu aya al" (kayıt karar gününün ayında sayılır,
 * belgenin tarihi değişmez) ya da "Kapalı aya işle" (kapalı ayın rakamı bilerek değişir). Ay yeniden açılırsa bekleyen
 * kayıtlar kendiliğinden o aya girer.
 */

import { kapaliDonemMetin } from "./closed-period-metin";
import type { Dil } from "./dil";
import { bicim } from "./dil/bicim";
import { ortakBicim } from "./dil/ortak-bicim";
import { kurus, surum1Kurus } from "./money";
import { subeMetin } from "./sube-metin";
import { zilMetin } from "./zil-metin";

/** integration_state anahtarı */
export const CLOSED_PERIODS_KEY = "donem.kapali";

/** Ayarlar'daki bölüm: kapalı aylar ve bekleyen kayıtlar (zil buraya götürür) */
export const CLOSED_PERIOD_HREF = "/panel/ayarlar#donem";

/** Kapanış anındaki sağlama: ayın fatura ve harcama sayısı ile toplamı (kuruşa yuvarlı) */
export interface PeriodCheck {
  invoices: number;
  invoiceTotal: number;
  expenses: number;
  expenseTotal: number;
  /**
   * Toplamların yuvarlama kuralı (EX1 PR 11d): 2 = money.ts › kurus (yarım kuruş sıfırdan uzağa). Alanı olmayan eski
   * mühür düz Math.round ile mühürlendi; bugünkü sağlama onunla aynı kuralla hesaplanıp karşılaştırılır (yalancı
   * "Kapanıştan sonra değişti" çıkmasın)
   */
  yuvarlama?: 2;
}

/** Mührün yuvarlama kuralı: alanı olmayan eski mühür 1 */
export const sealRounding = (c: PeriodCheck | undefined): 1 | 2 => (c?.yuvarlama === 2 ? 2 : 1);

/** Sağlamanın toplamı mührün kuralıyla: 2 → kurus, 1 → eski düz yuvarlama (money.ts › surum1Kurus) */
export const sealTotal = (v: number, yuvarlama: 1 | 2): number => (yuvarlama === 2 ? kurus(v) : surum1Kurus(v));

export interface ClosedPeriod {
  /** Kapanış anı (ISO) */
  at: string;
  /** Kapatan yöneticinin adı */
  by: string;
  check?: PeriodCheck;
}

/** Ay (YYYY-MM) → kapanış */
export interface ClosedPeriods {
  months: Record<string, ClosedPeriod>;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isMonthKey = (v: unknown): v is string => typeof v === "string" && MONTH.test(v);
export const isDayKey = (v: unknown): v is string => typeof v === "string" && DAY.test(v);

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Kayıtlı değer; bozuk ay atlanır, hiç yoksa boş */
export function parseClosedPeriods(v: unknown): ClosedPeriods {
  const months: ClosedPeriods["months"] = {};
  const raw = (v as { months?: unknown } | null | undefined)?.months;
  if (!raw || typeof raw !== "object") return { months };
  for (const [month, value] of Object.entries(raw as Record<string, unknown>)) {
    const x = value as Partial<ClosedPeriod> | null;
    if (!isMonthKey(month) || !x || typeof x !== "object" || typeof x.at !== "string" || Number.isNaN(Date.parse(x.at))) continue;
    const c = x.check as Partial<PeriodCheck> | undefined;
    months[month] = {
      at: x.at,
      by: typeof x.by === "string" && x.by.trim() ? x.by : "Yönetici", // dil-sabit: adı okunamayan kapanış; saklı kayda da böyle döner
      ...(c && typeof c === "object"
        ? {
            check: {
              invoices: num(c.invoices),
              invoiceTotal: num(c.invoiceTotal),
              expenses: num(c.expenses),
              expenseTotal: num(c.expenseTotal),
              ...(c.yuvarlama === 2 ? { yuvarlama: 2 as const } : {}),
            },
          }
        : {}),
    };
  }
  return { months };
}

/** Kapalı aylar, yeniden eskiye */
export function closedMonths(p: ClosedPeriods): string[] {
  return Object.keys(p.months).sort().reverse();
}

// dil-sabit: saklanan metnin ay adları; İngilizcesi monthTitle'ın bicim'inden
export const MONTH_NAMES = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
/** "2026-10" → "Ekim 2026" */
export function monthTitle(month: string, dil: Dil = "tr"): string {
  if (dil === "en") return ortakBicim(dil).monthLabel(month);
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[(m ?? 1) - 1] ?? month} ${y}`;
}

/** Bir önceki ay ("2026-01" → "2025-12") */
export function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Ayın son günü (YYYY-MM-DD) */
export function monthLastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

/**
 * Ay kapanabilir mi: yalnız bitmiş ay (bugünün ayı ve sonrası kapanmaz: içinde daha kayıt açılacak). Kapanamıyorsa
 * nedeni, kapanabiliyorsa null. `today`: iş günü (YYYY-MM-DD).
 */
export function closeRefusal(month: string, today: string, p: ClosedPeriods, dil: Dil = "tr"): string | null {
  const m = kapaliDonemMetin(dil);
  if (!isMonthKey(month)) return m.aySecin;
  if (month >= today.slice(0, 7)) return m.bitmedi(monthTitle(month, dil));
  if (p.months[month]) return m.zatenKapali(monthTitle(month, dil));
  return null;
}

/** Kapatılabilecek aylar: bugünün ayından önceki son `count` ay, kapalı olmayanlar (yeniden eskiye) */
export function closableMonths(today: string, p: ClosedPeriods, count = 12): string[] {
  const out: string[] = [];
  let m = prevMonth(today.slice(0, 7));
  for (let i = 0; i < count; i++) {
    if (!p.months[m]) out.push(m);
    m = prevMonth(m);
  }
  return out;
}

/** Kaydın kapalı dönemle ilgisi */
export type PeriodState =
  /** Dönemle işi yok: ayı açık ya da kayıt kapanıştan önce açılmış */
  | { kind: "normal" }
  /** Kapalı aya kapanıştan sonra düştü, karar bekliyor: hesaplara girmez */
  | { kind: "held"; month: string }
  /** Yönetici kapalı aya işledi: kendi tarihinde sayılır */
  | { kind: "accepted"; month: string }
  /** Yönetici açık aya aldı: `on` gününde sayılır */
  | { kind: "moved"; month: string; on: string };

export interface PeriodRecord {
  /** Belgenin tarihi (YYYY-MM-DD) */
  date: string;
  /** Kaydın panelde açıldığı an */
  createdAt: Date | string;
  /** Yöneticinin kararı (YYYY-MM-DD) ya da boş */
  periodDate: string | null;
}

export function periodStateOf(r: PeriodRecord, p: ClosedPeriods): PeriodState {
  const month = r.date.slice(0, 7);
  if (r.periodDate && isDayKey(r.periodDate)) return r.periodDate === r.date ? { kind: "accepted", month } : { kind: "moved", month, on: r.periodDate };
  const closed = p.months[month];
  if (!closed) return { kind: "normal" };
  const created = typeof r.createdAt === "string" ? Date.parse(r.createdAt) : r.createdAt.getTime();
  // Kapanış anında ve öncesinde açılan kayıt ayın rakamındadır; okunamayan an tutucu sayılır (bekler)
  return created <= Date.parse(closed.at) ? { kind: "normal" } : { kind: "held", month };
}

/** Kaydın hesaplarda sayıldığı gün; bekleyen kayıtta null (hiçbir hesaba girmez) */
export function accountDate(r: PeriodRecord, p: ClosedPeriods): string | null {
  const st = periodStateOf(r, p);
  if (st.kind === "held") return null;
  return st.kind === "moved" ? st.on : r.date;
}

/**
 * Elle düzeltme ve silme kilidi: kaydın sayıldığı gün (ya da taşınacağı yeni gün) kapalı aydaysa nedeni. Bekleyen kayıt
 * kilitli değildir (hesapta yok; düzeltilebilir, silinebilir). `dates`: kaydın bugünkü hesap günü ve varsa yeni günü.
 */
export function lockRefusal(dates: readonly (string | null | undefined)[], p: ClosedPeriods, dil: Dil = "tr"): string | null {
  for (const d of dates) {
    if (!d) continue;
    const month = d.slice(0, 7);
    if (p.months[month]) return subeMetin(dil).donem.kapali(monthTitle(month, dil));
  }
  return null;
}

const tl = (v: number, dil: Dil) => (dil === "en" ? bicim(dil).tl2(v) : `${v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺`);

/**
 * Kapanıştaki sağlama bugünküyle tutmuyorsa ne değişti (tek cümle); tutuyorsa null. Kilidin yakalayamadığı yolları
 * (Paraşüt'te sonradan değişen ya da iptal edilen fatura, eski kayıtta tarih değişikliği) görünür kılar.
 */
export function checkDrift(saved: PeriodCheck | undefined, now: PeriodCheck, dil: Dil = "tr"): string | null {
  if (!saved) return null;
  const m = kapaliDonemMetin(dil);
  const parts: string[] = [];
  if (saved.invoices !== now.invoices || Math.abs(saved.invoiceTotal - now.invoiceTotal) >= 0.01)
    parts.push(m.faturalar(saved.invoices, tl(saved.invoiceTotal, dil), now.invoices, tl(now.invoiceTotal, dil)));
  if (saved.expenses !== now.expenses || Math.abs(saved.expenseTotal - now.expenseTotal) >= 0.01)
    parts.push(m.harcamalar(saved.expenses, tl(saved.expenseTotal, dil), now.expenses, tl(now.expenseTotal, dil)));
  return parts.length ? m.degisti(parts.join("; ")) : null;
}

/** Bekleyen kayıtların zildeki ve kutudaki tek satırı */
export function heldSummary(n: { invoices: number; expenses: number }, dil: Dil = "tr"): string | null {
  const { donem, ve } = zilMetin(dil);
  const [ilk, ikinci] = [n.invoices ? donem.fatura(n.invoices) : null, n.expenses ? donem.harcama(n.expenses) : null].filter((x) => x !== null);
  return ilk ? donem.dustu(ikinci ? ve(ilk, ikinci) : ilk) : null;
}

/** Kapalı ay ya da verilmiş karar var mı: yoksa hesaplar kayıtlara hiç dokunmaz */
export const periodsActive = (p: ClosedPeriods, rows: readonly { periodDate: string | null }[] = []) => Object.keys(p.months).length > 0 || rows.some((r) => r.periodDate);

/**
 * Hesaplara giren kayıtlar (src/server/data/dataset.ts): bekleyen kayıt çıkar, açık aya alınan kayıt karar gününe
 * taşınır (`date` hesap günü olur; belgenin tarihi veritabanında değişmez). Sıra tarihe göre korunur. Kapalı ay ve
 * karar yoksa liste olduğu gibi döner
 */
export function countedRecords<T extends PeriodRecord>(rows: readonly T[], p: ClosedPeriods): T[] {
  if (!periodsActive(p, rows)) return rows as T[];
  const out: T[] = [];
  let moved = false;
  for (const r of rows) {
    const d = accountDate(r, p);
    if (d === null) continue;
    if (d !== r.date) moved = true;
    out.push(d === r.date ? r : { ...r, date: d });
  }
  return moved ? out.map((r, i) => ({ r, i })).sort((a, b) => a.r.date.localeCompare(b.r.date) || a.i - b.i).map((x) => x.r) : out;
}

/**
 * Stok değerlemesinin (FIFO) partileri faturanın hesap gününe göre: bekleyen faturanın partisi çıkar, açık aya alınanın
 * partisi karar gününde (kapalı ayın devreden malı sonradan gelen faturayla değişmesin). `dates`: hesap günü kendi
 * tarihinden farklı olan faturalar (id → gün; bekleyen null)
 */
export function redateLots<T extends { invoiceId: number; date: string }>(lots: readonly T[], dates: ReadonlyMap<number, string | null>): T[] {
  if (!dates.size) return lots as T[];
  const out: T[] = [];
  for (const l of lots) {
    if (!dates.has(l.invoiceId)) {
      out.push(l);
      continue;
    }
    const d = dates.get(l.invoiceId) ?? null;
    if (d !== null) out.push({ ...l, date: d });
  }
  return out;
}
