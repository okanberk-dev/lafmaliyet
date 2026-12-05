// Hesap kuralı sürümü 3'te kapanmış ayın personel koruması (EX1 PR 10-b; saf, testleri tests/surum3-kapali-ay.test.ts).
//
// Sürüm 3 ayında tam zamanlı kişinin yasal bordrosu yıl içi önceki ayların birikimli matrahıyla hesaplanır (motor:
// src/lib/calc/engine.ts legalInputOf / legalFromOf / legalStartOf). Bu yüzden Maaşlar'da kişinin işe başlama ayı, bitiş
// ayı, şubesi, çalışma türü ya da kapanmış aydan önceki bir ayın maaşı değişince kapanmış sürüm 3 ayının personel rakamı
// kayabilir. Sunucu (src/server/staff-legal-lock.ts) kişinin kayıttan önceki ve sonraki hâlini burada karşılaştırır.
//
// Anahtar, motorun o ayın kişi maliyetine soktuğu girdilerdir: aralıkta mı, şube, tür, ayın net / ek ödeme / yemek kartı /
// günlük ücreti (part-time'da Vardiya bağlantısı da) ve tam zamanlıda o ayın yasal bordrosunun tutarları (motorla aynı
// işlevler: legalCumPrev ve legalPayslip, aynı matrah başlangıcıyla; bordronun yalnız maliyete giren alanları: brüt, işveren
// SGK ve işsizlik, maliyet). İki hâlin anahtarı aynıysa motor o ayda aynı tutarı bulur; işe başlama ayı ya da önceki maaş
// değişse de o ayın maliyeti aynı kalıyorsa (ör. vergi dilimi değişmiyorsa ya da asgari ücret istisnası gelir vergisini
// sıfırlıyorsa) kayıt geçer. Ayın birikimli matrahı (cumBase) anahtara girmez: o yalnız sonraki ayı etkiler, sonraki ay
// kapalıysa kendi anahtarıyla denetlenir.

import { legalCumPrev, legalPayslip } from "../bordro/payroll";
import type { RuleOverrides } from "../bordro/rules";
import { DEFAULT_BRANCH_ID } from "../branches";
import { monthLabel } from "../format";
import { inRange, isPartTime, shiftMonth, staffAt } from "./engine";
import type { Staff, StaffVersion } from "./types";

/** Kişinin kaydı ve maaş sürümleri (kayıttan önceki ya da sonraki hâli) */
export interface StaffState {
  row: Staff;
  versions: StaffVersion[];
}

/** Motorun birikimli matrah başlangıcını bulduğu bilgiler (engine.ts payrollPeriodMonth ve firstSalesMonthOf) */
export interface LegalBasis {
  /** Bordronun hesap döneminin başı (YYYY-MM) */
  periodMonth: string;
  /** Şubenin ilk satış ayı: işe başlama ayı boş kişinin matrahı buradan başlar */
  firstSalesMonthOf: (branchId: string | null | undefined) => string | null;
  /** Bordronun elle değerleri (`tax.settings` › overrides; motorun payrollSettings.overrides'ı) */
  overrides: RuleOverrides;
}

const latest = (...months: string[]) => months.reduce((a, b) => (a > b ? a : b));

/**
 * Kişinin `month` ayındaki maliyet anahtarı. `basis` verilirse kesin: ayın yasal bordrosu motorun matrah başlangıcıyla
 * hesaplanır. Verilmezse kaba ön eleme (motorsuz): bordro yerine matrahın önceki ayları, yılbaşından (ya da işe başlama
 * ayından) sayılarak, ve işe başlama ayının kendisi. Kaba anahtarlar aynıysa kesin anahtarlar da aynıdır (kesin başlangıç
 * kabanınkinden önce değildir; boş başlangıçta şubenin ilk satış ayı şube aynı kaldıkça değişmez); sunucu motoru yalnız kaba
 * anahtar değişince yükler
 */
export function legalMonthKey(state: StaffState | null, month: string, basis: LegalBasis | null): string {
  if (!state || !inRange(state.row, month)) return "-";
  const x = state.row;
  const at = staffAt(x, state.versions, month);
  const head = [x.branchId ?? DEFAULT_BRANCH_ID, at.kind ?? "full_time", at.netSalary, at.extras, at.mealCard ?? false, at.dailyWage ?? 0];
  // Part-time sürüm 3'te de bugünkü yoldan (gün × ücret); günü Vardiya bağlantısından gelir
  if (isPartTime(at)) return JSON.stringify([...head, x.userId ?? null, x.personRef ?? null]);
  const yearStart = `${month.slice(0, 4)}-01`;
  const from = basis
    ? latest(yearStart, basis.periodMonth, x.startMonth ?? basis.firstSalesMonthOf(x.branchId) ?? basis.periodMonth)
    : latest(yearStart, x.startMonth ?? yearStart);
  const prior: { month: string; net: number }[] = [];
  for (let m = from; m < month; m = shiftMonth(m, 1)) {
    if (!inRange(x, m)) continue;
    const p = staffAt(x, state.versions, m);
    if (!isPartTime(p)) prior.push({ month: m, net: p.netSalary });
  }
  if (!basis) return JSON.stringify([...head, x.startMonth ?? null, prior]);
  // Motorla aynı: legalInputOf (legalCumPrev) ve staffCost › legal (legalPayslip). Yemek kartı tutarı vergisiz ekleme,
  // bordroyu değiştirmez (işareti yukarıda). Anahtara bordronun yalnız maliyete giren alanları girer (staffCost: brüt,
  // işveren SGK ve işsizlik, maliyet; işçi kesintisi brüt − net): asgari ücret istisnasında matrahın dilimi değişince
  // istisnadan önceki gelir vergisi (gvHesap) ve matrah değişir ama brüt ve maliyet aynı kalır, kayıt geçmeli. Ayın
  // birikimli matrahı (cumBase) yalnız sonraki ayı etkiler
  const cumPrev = legalCumPrev(prior, month, basis.overrides);
  const slip = legalPayslip(at.netSalary, month, cumPrev, { extras: at.extras, overrides: basis.overrides });
  return JSON.stringify([...head, slip.gross, slip.isverenSgk, slip.isverenIssizlik, slip.cost, slip.estimated]);
}

/** Verilen aylardan (eskiden yeniye) kişinin maliyet girdisi değişen ilki; yoksa null */
export function firstChangedMonth(before: StaffState | null, after: StaffState | null, months: readonly string[], basis: LegalBasis | null): string | null {
  for (const m of [...months].sort()) {
    if (legalMonthKey(before, m, basis) !== legalMonthKey(after, m, basis)) return m;
  }
  return null;
}

/** Ret metni: hangi kapalı ay, neden, ne yapmalı. `months` kapanmış sürüm 3 aylarının hepsi */
export function legalLockMessage(name: string, month: string, months: readonly string[]): string {
  const next = shiftMonth([...months].sort()[months.length - 1] ?? month, 1);
  return (
    `${name}: ${monthLabel(month)} kapalı ve o ayın personel gideri yasal bordrodan (hesap kuralı sürümü 3, yıl içi birikimli matrahla) hesaplandı; ` +
    `bu değişiklik kapalı ayın personel rakamını değiştirirdi. Maaş değişikliğini ${monthLabel(next)} ya da sonrasından itibaren girin; ` +
    `işe başlama ayı, bitiş ayı, şube, çalışma türü ya da geçmiş maaş düzeltilecekse önce dönemi açın (Ayarlar › Dönem kapanışı).`
  );
}

/**
 * Bordro ayarının ret metni (Ayarlar › Personel bordrosu; src/server/staff-legal-lock.ts assertPayrollSettingsKeepClosed):
 * hangi kapalı ay, kimin rakamı, ne yapmalı. Ayar ay bazlı değil, bütün aylara birden uygulanır: "şu aydan itibaren" seçeneği
 * yok, yalnız dönemi açmak
 */
export function payrollSettingsLockMessage(name: string, month: string): string {
  return (
    `${monthLabel(month)} kapalı ve o ayın personel gideri yasal bordrodan (hesap kuralı sürümü 3, yıl içi birikimli matrahla) hesaplandı; ` +
    `bu bordro ayarı kapalı ayın personel rakamını değiştirirdi (${name}). Hesap döneminin başı ya da SGK işveren payı değişecekse önce dönemi ` +
    `açın (Ayarlar › Dönem kapanışı); asgari ücret desteği kapalı aylara dokunmaz.`
  );
}
