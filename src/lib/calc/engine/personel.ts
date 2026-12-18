import { kurus } from "../../money";
import { legalPayslip, type LegalPayslip, type LegalSlipInput } from "../../bordro/payroll";
import type { Settings, Staff, StaffVersion } from "../types";
import { sum } from "./yardimcilar";
import { inRange, staffAt } from "./surumler";

// ============================================================================
// Personel
// ============================================================================

export interface StaffCost {
  staff: Staff;
  gross: number;
  deductions: number;
  employerSgk: number;
  employerUnemployment: number;
  /** Yemek kartı: Ayarlar'daki günlük tutar × gün (işaretli kişide), brütleştirilmez; işaretsizde 0 */
  mealCard: number;
  /** Yemek kartının günü: Ayarlar'daki gün, verilen çalışılan gün ya da part-time'ın çağrıldığı gün; işaretsizde 0 */
  mealDays: number;
  /** Part-time: günlük ücret × çağrıldığı gün (brütleştirilmez); tam zamanlıda 0 */
  dailyWages: number;
  /** Part-time: Vardiya'da çağrıldığı gün; bağlantısız part-time ve tam zamanlıda null */
  calledDays: number | null;
  /**
   * AsilPOS'ta çalıştığı gün (LM-4b; model.asilposMealDaysOf, yalnız biten ay): ayın her sayılan AsilPOS günü çalışan
   * listesini taşıyorsa. Tam zamanlıda yemek kartının günü budur (gün oranıyla bir daha oranlanmaz); part-time'da yalnız
   * bilgi (yemek kartı çağrıldığı günle). Bilinmiyorsa null
   */
  asilposDays: number | null;
  total: number;
  /**
   * Hesap kuralı sürümü 3 (EX1 PR 10): tam zamanlı kişinin ayının yasal bordrosu (src/lib/bordro/payroll.ts legalPayslip).
   * Yalnız `opts.legal` verilince var; sürüm 1 ve 2'de alan hiç yoktur (nesne bugünküyle bit düzeyinde aynı)
   */
  legal?: LegalPayslip;
}

export interface StaffCostOptions {
  /**
   * Yemek kartının günü (Faz 5 kancası, LM-4b): verilirse Ayarlar'daki gün yerine bu (AsilPOS'un çalışılan günleri ayın
   * her sayılan gününde geldiğinde). Verilmezse Ayarlar › Yemek kartı günü (26). Part-time'da kullanılmaz
   */
  mealDays?: number;
  /** Part-time: Vardiya'da çağrıldığı gün (model.calledDaysOf); bağlantısızsa null ya da verilmez (tutar tahmin edilmez) */
  calledDays?: number | null;
  /**
   * AsilPOS'ta çalıştığı gün (LM-4b, model.asilposMealDaysOf): verilirse tam zamanlının yemek kartı bu günle (mealDays'ten önce);
   * null ya da verilmezse Ayarlar'daki gün. Part-time'da yalnız satıra yazılır
   */
  asilposDays?: number | null;
  /**
   * Hesap kuralı sürümü 3 (EX1 PR 10; motor `yasalBordro` ayında verir): tam zamanlı kişinin brütü, işçi kesintileri ve
   * işveren payları Ayarlar'daki oranlarla değil yasal bordrodan (ay, yıl içi önceki ayların kümülatif matrahı, bordronun
   * elle değerleri). Part-time'da kullanılmaz. Verilmezse bugünkü basit netten brüt
   */
  legal?: LegalSlipInput | null;
}

/** Yemek kartı ayda: günlük tutar × gün (işaretsiz kişide 0) */
export function mealCardOf(s: Pick<Staff, "mealCard">, st: Pick<Settings, "mealCardDaily" | "mealCardDays">, days: number = st.mealCardDays): number {
  return s.mealCard ? st.mealCardDaily * days : 0;
}

/** Part-time mı (Faz 5; tür yoksa tam zamanlı) */
export const isPartTime = (s: Pick<Staff, "kind">) => s.kind === "part_time";

/**
 * Kişinin Vardiya anahtarı (Faz 5; src/lib/vardiya.ts): bağlı panel hesabı "u:<id>", hesabı olmayan "n:<ad>"; bağlantı
 * yoksa null (part-time'ın günü bilinmez, tahmin edilmez)
 */
export function staffShiftRef(s: Pick<Staff, "userId" | "personRef">): string | null {
  if (s.userId) return `u:${s.userId}`;
  return s.personRef && /^n:./.test(s.personRef) ? s.personRef : null;
}

/**
 * Kişinin aylık işveren maliyeti (Gelir-gider ve Maaşlar):
 * - tam zamanlı, hesap kuralı sürümü 1 ve 2: brüt = net ÷ (1 − işçi kesintileri), işveren SGK + işsizlik brütten (Ayarlar'daki
 *   oranlar); ek ödemeler (yol, prim) ve yemek kartı brütleştirilmeden eklenir;
 * - tam zamanlı, sürüm 3 (`opts.legal`): tam ay yasal bordrosu (legalPayslip: gelir vergisi kümülatif matrahla, asgari ücret
 *   istisnası, damga, PEK sınırı, kural tablosunun SGK oranları); işçi kesintileri = brüt − net (SGK, işsizlik, gelir ve damga
 *   vergisi), maliyet = bordronun maliyeti (brüt + işveren payları + ek ödemeler + yemek kartı);
 * - part-time (Faz 5): günlük ücret × çağrıldığı gün + yemek kartı × çağrıldığı gün + ek ödeme; SGK brütleştirmesi yok
 *   (günlük ücret işletmenin gün başına maliyetidir). Günü bilinmeyen (bağlantısız) part-time'ın ücreti 0: tahmin yok
 */
export function staffCost(s: Staff, st: Settings, opts: StaffCostOptions = {}): StaffCost {
  if (isPartTime(s)) {
    const calledDays = opts.calledDays ?? null;
    const days = calledDays ?? 0;
    const dailyWages = (s.dailyWage ?? 0) * days;
    const mealCard = mealCardOf(s, st, days);
    return {
      staff: s,
      gross: 0,
      deductions: 0,
      employerSgk: 0,
      employerUnemployment: 0,
      mealCard,
      mealDays: s.mealCard ? days : 0,
      dailyWages,
      calledDays,
      asilposDays: opts.asilposDays ?? null,
      total: dailyWages + mealCard + s.extras,
    };
  }
  const asilposDays = opts.asilposDays ?? null;
  const mealDays = s.mealCard ? (asilposDays ?? opts.mealDays ?? st.mealCardDays) : 0;
  const mealCard = mealCardOf(s, st, mealDays);
  if (opts.legal) {
    // Sürüm 3: tam ay yasal bordrosu (Gelir-gider gün oranını sonra uygular); ekler ve yemek kartı vergisiz, maliyete
    const slip = legalPayslip(s.netSalary, opts.legal.month, opts.legal.cumPrev, { extras: s.extras + mealCard, overrides: opts.legal.overrides });
    return {
      staff: s,
      gross: slip.gross,
      deductions: kurus(slip.gross - s.netSalary),
      employerSgk: slip.isverenSgk,
      employerUnemployment: slip.isverenIssizlik,
      mealCard,
      mealDays,
      dailyWages: 0,
      calledDays: null,
      asilposDays,
      total: slip.cost,
      legal: slip,
    };
  }
  const gross = s.netSalary / (1 - st.isciSgk - st.isciIssizlik);
  const deductions = gross * (st.isciSgk + st.isciIssizlik);
  const employerSgk = gross * st.isverenSgk;
  const employerUnemployment = gross * st.isverenIssizlik;
  return {
    staff: s,
    gross,
    deductions,
    employerSgk,
    employerUnemployment,
    mealCard,
    mealDays,
    dailyWages: 0,
    calledDays: null,
    asilposDays,
    total: gross + employerSgk + employerUnemployment + s.extras + mealCard,
  };
}

export type PersonnelSummary = ReturnType<typeof personnelSummary>;

/**
 * Personel toplamları. `legal` verilirse (hesap kuralı sürümü 3 ayı) tam zamanlı kişinin maliyeti yasal bordrodan
 * (staffCost › legal). `month` verilirse o ayda aralığı tutan personel o ayın maaşıyla (sürümler) sayılır;
 * verilmezse (eski kullanım) yalnızca active bakılır ve taban değerler kullanılır. Net, brüt, kesintiler, işveren
 * payları, ekler ve `mealCard` tam zamanlıların (Gelir-gider'in maaş, maliyet − net ve yemek kartı satırları); part-time
 * kişiler `partTime`'da (ücret, yemek kartı, ek; Faz 5). `total` hepsini içerir. `calledDays`: part-time'ın çağrıldığı
 * gün (model.calledDaysOf; verilmezse bilinmiyor). `asilposDays`: AsilPOS'ta çalıştığı gün (model.asilposMealDaysOf, LM-4b;
 * verilmezse ya da null ise yemek kartı Ayarlar'daki günle)
 */
export function personnelSummary(
  staff: Staff[],
  st: Settings,
  month?: string,
  versions?: StaffVersion[],
  calledDays?: (s: Staff) => number | null,
  asilposDays?: (s: Staff) => number | null,
  legal?: (s: Staff) => LegalSlipInput | null,
) {
  const list = month === undefined ? staff.filter((s) => s.active) : staff.filter((s) => inRange(s, month)).map((s) => staffAt(s, versions, month));
  const rows = list.map((s) =>
    staffCost(
      s,
      st,
      isPartTime(s)
        ? { calledDays: calledDays?.(s) ?? null, asilposDays: asilposDays?.(s) ?? null }
        : legal
          ? { asilposDays: asilposDays?.(s) ?? null, legal: legal(s) }
          : { asilposDays: asilposDays?.(s) ?? null },
    ),
  );
  const full = rows.filter((r) => !isPartTime(r.staff));
  const part = rows.filter((r) => isPartTime(r.staff));
  return {
    rows,
    net: sum(full.map((r) => r.staff.netSalary)),
    gross: sum(full.map((r) => r.gross)),
    deductions: sum(full.map((r) => r.deductions)),
    employerSgk: sum(full.map((r) => r.employerSgk)),
    employerUnemployment: sum(full.map((r) => r.employerUnemployment)),
    extras: sum(full.map((r) => r.staff.extras)),
    mealCard: sum(full.map((r) => r.mealCard)),
    /** `mealCard`'ın AsilPOS'ta çalıştığı günle sayılan kısmı (LM-4b): Gelir-gider'de gün oranıyla bir daha oranlanmaz */
    mealCardAsilpos: sum(full.filter((r) => r.asilposDays !== null).map((r) => r.mealCard)),
    partTime: {
      people: part.length,
      wages: sum(part.map((r) => r.dailyWages)),
      mealCard: sum(part.map((r) => r.mealCard)),
      extras: sum(part.map((r) => r.staff.extras)),
      total: sum(part.map((r) => r.total)),
      /** Vardiya bağlantısı olmayan part-time kişiler: günü bilinmez, ücreti sayılmadı */
      unlinked: part.filter((r) => r.calledDays === null).map((r) => r.staff),
    },
    total: sum(rows.map((r) => r.total)),
  };
}
