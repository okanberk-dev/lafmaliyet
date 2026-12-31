// Sabit gider ve personel ekranlarının "hangi aydan itibaren?" metinleri ve kuralları.
// Saf işlevler: hem sunucu sayfası hem istemci kullanır, testleri tests/giderler-history.test.ts.
//
// Kural: her ay kendi tutarını taşır. Bir tutar değişikliği, yeni kalem, durdurma ya da devam
// ettirme yalnızca seçilen aydan sonrasını değiştirir; kapanmış bir ay etkilenecekse ekran bunu açıkça yazar.

import { inRange, shiftMonth } from "@/lib/calc/engine";
import type { FixedPeriod, MonthRange } from "@/lib/calc/types";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { type ParaBicimi } from "@/lib/format";

import { gecmisMetin } from "./gecmis-metin";

/** "Hangi aydan itibaren?" seçimi: bu ay, seçilen bir ay ya da bütün aylar (düzeltme) */
export type MonthChoice = { mode: "current" | "month" | "all"; month: string };

/** Sunucu eylemine giden değer: "YYYY-MM" ya da "all" */
export function choiceValue(c: MonthChoice, currentMonth: string): string {
  if (c.mode === "all") return "all";
  return c.mode === "current" ? currentMonth : c.month;
}

/** "Temmuz–Eylül 2026", "Eylül 2026", "Aralık 2026 – Ocak 2027" (sunucudaki iletilerle aynı biçim) */
export function spanText(months: string[], dil: Dil = "tr"): string {
  const { monthLabel } = ortakBicim(dil);
  if (!months.length) return "";
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) return monthLabel(first);
  if (first.slice(0, 4) === last.slice(0, 4)) return `${monthLabel(first).replace(/ \d{4}$/, "")}–${monthLabel(last)}`;
  return `${monthLabel(first)} – ${monthLabel(last)}`;
}

/** Kalemin geçerli olduğu aralık metni: "Temmuz–Eylül 2026", "Ekim 2026 ve sonrası", "Baştan beri" */
export function rangeText(r: MonthRange, dil: Dil = "tr"): string {
  const soz = gecmisMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const s = r.startMonth ?? null;
  const e = r.endMonth ?? null;
  if (s && e) return s === e ? monthLabel(s) : spanText([s, e], dil);
  if (s) return soz.veSonrasi(monthLabel(s));
  if (e) return soz.sonunaKadar(monthLabel(e));
  return soz.bastanBeri;
}

/** from…to (dahil) arası aylar; from > to ise boş */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to && out.length < 240; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

/**
 * Hesabı olan kapanmış aylar (bu aydan önce, açık gün girilmiş ya da gelir-gider tablosunda elle giriş olan):
 * sunucudaki silme / değiştirme kuralının (data-months.ts dataMonths) aynısı.
 */
export function closedDataMonths(
  ds: { months: { month: string; openDays: number | null }[]; pnlEntries: { month: string }[] },
  currentMonth: string,
): string[] {
  const set = new Set<string>();
  for (const m of ds.months) if ((m.openDays ?? 0) > 0 && m.month < currentMonth) set.add(m.month);
  for (const e of ds.pnlEntries) if (e.month < currentMonth) set.add(e.month);
  return [...set].sort();
}

/**
 * SGK uyarısının "hesabı oturmuş aylar" listesi: işveren SGK işletme geneli bir anahtardır ve sunucunun kuralı şube
 * seçiminden bağımsızdır (data-months.ts dataMonths: "hepsi"). Bu yüzden şube seçiliyken de işletmenin ay bilgisi
 * (`companyMonths`) okunur; yoksa (Tümü) `months` zaten işletmenindir. Maaşlar ve Ayarlar aynı işlevi çağırır
 */
export function sgkSettledMonths(
  ds: { months: { month: string; openDays: number | null }[]; companyMonths?: { month: string; openDays: number | null }[]; pnlEntries: { month: string }[] },
  currentMonth: string,
): string[] {
  return closedDataMonths({ months: ds.companyMonths ?? ds.months, pnlEntries: ds.pnlEntries }, currentMonth);
}

/** Seçim listesinde gösterilecek aylar: verisi olan ilk aydan (en fazla 12 ay geriden) 12 ay sonrasına */
export function choiceMonths(currentMonth: string, firstDataMonth: string | null, min?: string | null): string[] {
  const floor = shiftMonth(currentMonth, -12);
  let from = firstDataMonth && firstDataMonth > floor ? firstDataMonth : floor;
  if (from > currentMonth) from = currentMonth;
  if (min && min > from) from = min;
  return monthsBetween(from, shiftMonth(currentMonth, 12));
}

const PERIOD_UNIT = (soz: typeof gecmisMetin.tr): Record<FixedPeriod, string> => ({ aylik: soz.ayBirimi, gunluk: soz.gun, haftalik: soz.hafta, yillik: soz.yil });
/**
 * "160.000 ₺/ay", "330 ₺/gün"; küçük tutarda kuruş ("50,00 ₺/yıl"). `para` sayfanın para birimi (P10b; istemcide
 * useParaBicimi): Kenya şubesinde "160.000 KES/ay", kuruşsuz para biriminde kuruş yok
 */
export function periodAmount(period: FixedPeriod, amount: number, para: ParaBicimi, dil: Dil = "tr"): string {
  const soz = gecmisMetin(dil);
  return `${para.tl(amount, Math.abs(amount) < 100 && amount !== 0 ? 2 : 0)}/${PERIOD_UNIT(soz)[period]}`;
}

/** Kapanmış ve kalemin geçerli olduğu aylardan `from` ve sonrası */
function closedFrom(closed: string[], range: MonthRange, from: string | null, until?: string | null): string[] {
  return closed.filter((m) => (!from || m >= from) && (!until || m <= until) && inRange(range, m));
}

export interface EffectText {
  /** Ne olacağı, düz cümle */
  text: string;
  /** Kapanmış bir ay değişecekse uyarı (ekranda turuncu) */
  warn: string | null;
}

/**
 * Tutar değişikliğinin etkisi. `choice` "YYYY-MM" ya da "all".
 * before / after biçimlenmiş tutar ("160.000 ₺/ay"); versions kalemin kayıtlı tutar değişiklikleri (eskiden yeniye).
 * Seçilen aydan sonraki ilk değişiklik yerinde kalır: yeni tutar o aya kadar geçerlidir.
 */
export function amountChangeText(o: {
  choice: string;
  currentMonth: string;
  closed: string[];
  range: MonthRange;
  before: string;
  after: string;
  versions: { fromMonth: string; label: string }[];
}, dil: Dil = "tr"): EffectText {
  const soz = gecmisMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  if (o.choice === "all") {
    const hit = closedFrom(o.closed, o.range, null);
    const lost = o.versions.length ? soz.kayitliTutarDegisikligiSilinir(o.versions.length) : "";
    return {
      text: soz.butunAylardaOlurYanlis(o.after, lost),
      warn: hit.length ? soz.karZarariDaDegisir(spanText(hit, dil)) : null,
    };
  }
  const start = o.range.startMonth ?? null;
  const from = start && start > o.choice ? start : o.choice;
  const later = o.versions.find((v) => v.fromMonth > from) ?? null;
  const parts = [
    start && from <= start
      ? soz.kalemBasladigiIcinYeni(monthLabel(start), o.after)
      : soz.veSonrasindaOncesiEski(monthLabel(from), o.after, o.before),
  ];
  if (later) parts.push(soz.degisikligiYerindeKalir(monthLabel(later.fromMonth), later.label));
  const hit = from < o.currentMonth ? closedFrom(o.closed, o.range, from, later ? shiftMonth(later.fromMonth, -1) : null) : [];
  return { text: parts.join(" "), warn: hit.length ? soz.kapanmisKarZarariDa(spanText(hit, dil)) : null };
}

/** Yeni kalemin / personelin başlangıç ayı etkisi */
export function startText(o: { choice: string; currentMonth: string; closed: string[]; what: "gider" | "personel" }, dil: Dil = "tr"): EffectText {
  const soz = gecmisMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const label = o.what === "gider" ? soz.hesabaGirer : soz.maasHesabinaGirer;
  if (o.choice === "all") {
    return {
      text: soz.bastanBeri2(label),
      warn: o.closed.length ? soz.karZararinaDaEklenir(spanText(o.closed, dil)) : null,
    };
  }
  const hit = o.closed.filter((m) => m >= o.choice);
  return {
    text: soz.veSonrasindaOncekiAylar(monthLabel(o.choice), label),
    warn: hit.length ? soz.kapanmisKarZararinaDa(spanText(hit, dil)) : null,
  };
}

export interface StopPlan extends EffectText {
  /** Hata varsa (son ay başlangıçtan önce) eylem yapılmaz */
  error: string | null;
}

/**
 * Durdurma: `lastMonth` kalemin hesaba girdiği son ay. `deleteBlocker` verilirse (kalem silinemiyor) hata metni
 * silmeyi önermez; verilmezse (null) "silebilirsiniz" der.
 */
export function stopText(o: {
  lastMonth: string;
  currentMonth: string;
  closed: string[];
  range: MonthRange;
  what: "gider" | "personel";
  deleteBlocker?: string | null;
}, dil: Dil = "tr"): StopPlan {
  const soz = gecmisMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const start = o.range.startMonth ?? null;
  if (start && o.lastMonth < start) {
    return {
      text: "",
      warn: null,
      error: o.deleteBlocker
        ? soz.sonAyBaslangicAyindan(monthLabel(start), monthLabel(start))
        : soz.sonAyBaslangicAyindanOnce(monthLabel(start)),
    };
  }
  const next = shiftMonth(o.lastMonth, 1);
  const label = o.what === "gider" ? soz.hesabaGirmez : soz.maasHesabinaGirmez;
  const hit = closedFrom(o.closed, o.range, next, o.range.endMonth ?? null);
  return {
    text: soz.veSonrasindaVeOncesi(monthLabel(next), label, monthLabel(o.lastMonth)),
    warn: hit.length ? soz.kapanmisKarZararindanDa(spanText(hit, dil)) : null,
    error: null,
  };
}

/**
 * Devam ettirme: bitiş ayı hemen ardından devam ediyorsa (ya da bitiş henüz gelmediyse) bitiş ayı kaldırılır.
 * Arada boş kalan aylar varsa onları değiştirmemek için seçilen aydan itibaren yeni bir kayıt açılır.
 */
export function resumePlan(o: { fromMonth: string; endMonth: string | null; currentMonth: string }): { mode: "clear" | "copy"; gap: string[] } {
  const end = o.endMonth;
  if (!end || end >= o.currentMonth || o.fromMonth <= shiftMonth(end, 1)) return { mode: "clear", gap: [] };
  return { mode: "copy", gap: monthsBetween(shiftMonth(end, 1), shiftMonth(o.fromMonth, -1)) };
}

export function resumeText(o: { fromMonth: string; endMonth: string | null; currentMonth: string; what: "gider" | "personel" }, dil: Dil = "tr"): EffectText {
  const soz = gecmisMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const plan = resumePlan(o);
  const label = o.what === "gider" ? soz.hesabaGirer : soz.maasHesabinaGirer;
  if (plan.mode === "clear") return { text: soz.veSonrasindaYenidenOnceki(monthLabel(o.fromMonth), label), warn: null };
  return {
    text: soz.aradaKalanDegismesinDiye(spanText(plan.gap, dil), monthLabel(o.fromMonth)),
    warn: null,
  };
}

/** Sunucudaki personel silme kuralı (saveStaff removedIds): kapanmış bir ayın maaş hesabına girdiyse silinemez */
export function staffDeleteBlocker(range: MonthRange & { active?: boolean }, closed: string[], dil: Dil = "tr"): string | null {
  const soz = gecmisMetin(dil);
  const used = closed.filter((m) => inRange(range, m));
  return used.length ? soz.maasHesabinaGirdi(spanText(used, dil)) : null;
}

/**
 * Geçmişte listede gösterilen ayın girişi ve bir öncekisi ("Ekim 2026'dan beri, önce 160.000 ₺").
 * İlk giriş tabandır (ilk değişiklikten önceki aylar); sonrakiler fromMonth sırasıyla.
 */
export function entryAt<E extends { fromMonth: string | null; versionId: number | null }>(history: E[], month: string): { entry: E | null; prev: E | null } {
  if (!history.length) return { entry: null, prev: null };
  let idx = 0;
  for (let i = 1; i < history.length; i++) {
    const f = history[i].fromMonth;
    if (f !== null && f <= month) idx = i;
  }
  return { entry: history[idx], prev: idx > 0 ? history[idx - 1] : null };
}
