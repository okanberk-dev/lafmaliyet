import { fixedMonthly, rentStopajOf } from "@/lib/calc/engine";
import type { FixedExpense, FixedSection, Settings } from "@/lib/calc/types";
import { FIXED_SECTIONS } from "@/lib/constants";

/** Sabit giderler sayfasının bölüm kartı: bölümün bu ayki toplamı */
export type SectionTotal = { key: FixedSection; label: string; total: number };

/**
 * Sabit giderler sayfasının bölüm toplamları (saf; tests/sabit-gider-toplamlari.test.ts). Kalemin aylık tutarı ve resmi
 * kiradan hesaplanan kira stopajı (rentStopajOf) birlikte sayılır; personel bölümüne maaşlar eklenir. Toplamları
 * sayfanın başındaki aylık sabit giderle (createModel(...).fixedStandardTotalFor(ay)) aynıdır: kira stopajı kartta ve
 * listede de görünür, üç yerde aynı rakam
 */
export function fixedSectionTotals(
  own: readonly FixedExpense[],
  settings: Settings,
  month: string,
  personnelTotal: number,
): SectionTotal[] {
  return FIXED_SECTIONS.map((sec) => ({
    key: sec.key,
    label: sec.label,
    total:
      own.filter((f) => f.section === sec.key).reduce((a, f) => a + fixedMonthly(f, settings) + rentStopajOf(f, month), 0) +
      (sec.key === "personel" ? personnelTotal : 0),
  }));
}
