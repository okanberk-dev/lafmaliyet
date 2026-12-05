/**
 * Bordronun saklı ayarları: eski Vergi bölümünün ayar kaydından (`integration_state` › `tax.settings`; anahtar adı uyumluluk
 * için aynı kaldı) bordronun okuduğu üç alan. Vergi bölümü 27 Kasım 2026'da kaldırıldı; 6 Aralık 2026'dan beri üç alan
 * Ayarlar › Personel bordrosu'nda düzenlenir (`src/server/actions/payroll-settings.ts` `savePayrollSettings`, yalnız
 * yönetici): kayıt birleştirilerek yazılır, bordroya ait olmayan eski alanlar silinmez (`mergePayrollSettings`). Ayar işletme
 * genelidir (şube başına değil): Tuzla ve Marina aynı değerleri kullanır. Kapanmış hesap kuralı sürümü 3 ayının personel
 * rakamını değiştiren değişiklik reddedilir (`src/server/staff-legal-lock.ts` `assertPayrollSettingsKeepClosed`). Kayıt yoksa
 * ya da alan bozuksa varsayılan. Saf modül; tests/bordro.test.ts, tests/bordro-ayarlari.test.ts.
 *
 * - `periodStart`: hesap döneminin başı (işe başlama günü); bordro bu aydan önce hesaplanmaz.
 * - `minWageSupport`: asgari ücret desteği SGK'dan düşülsün (şartlı); yalnız nakit planı okur.
 * - `overrides`: kural tablosunun elle değerleri; yalnız elle değiştirilebilen bordro kuralı (SGK işveren payı) okunur.
 */

import { monthLabel } from "../format";
import { fromMonthAblative } from "../month-settings";
import { findRule, overrideAllowed, PAYROLL_RULES, RULES_LATEST_YEAR } from "./rules";

/** Saklı kaydın anahtarı (eski Vergi ayarları; adı değişmedi, kayıt yerinde) */
export const PAYROLL_SETTINGS_KEY = "tax.settings";

/** Vergi levhasındaki işe başlama günü (laffogato src/lib/legal/entity.ts startedAt) */
export const DEFAULT_PERIOD_START = "2026-06-25";

export interface PayrollSettings {
  /** Hesap döneminin başı (YYYY-MM-DD) */
  periodStart: string;
  /** Asgari ücret desteği SGK'dan düşülsün (şartlı) */
  minWageSupport: boolean;
  /** Elle değerler: yalnız elle değiştirilebilen bordro kuralları ("sgk.isverenOran") */
  overrides: Record<string, { value: number }>;
}

export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = { periodStart: DEFAULT_PERIOD_START, minWageSupport: false, overrides: {} };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** integration_state'ten okunan değer; bozuk alanlar varsayılana düşer, bordroya ait olmayan alanlar atılır */
export function parsePayrollSettings(v: unknown): PayrollSettings {
  const o = isObj(v) ? v : {};
  const d = DEFAULT_PAYROLL_SETTINGS;
  const overrides: PayrollSettings["overrides"] = {};
  if (isObj(o.overrides)) {
    for (const [key, e] of Object.entries(o.overrides)) {
      if (!isObj(e)) continue;
      const rule = findRule(PAYROLL_RULES[RULES_LATEST_YEAR], key);
      if (rule && overrideAllowed(rule, e.value)) overrides[key] = { value: e.value as number };
    }
  }
  return {
    periodStart: isDay(o.periodStart) && o.periodStart >= "2000-01-01" ? o.periodStart : d.periodStart,
    minWageSupport: typeof o.minWageSupport === "boolean" ? o.minWageSupport : d.minWageSupport,
    overrides,
  };
}

// ---------------------------------------------------------------- Ekrandan yazım (Ayarlar › Personel bordrosu)

/** Elle değiştirilebilen tek bordro kuralı: SGK işveren payı */
export const SGK_EMPLOYER_OVERRIDE_KEY = "sgk.isverenOran";

/**
 * SGK işveren payının elle değerinin alt sınırı (%10). Üst sınır kuralın kendisinde (indirimsiz yasal oran, %21,75).
 * Yasal oran %19,75; teşvikli bir işyerinde bile işveren payı %10'un altına inmez: daha küçük değer büyük olasılıkla yüzde
 * yerine kesir yazmaktır ("19,75" yerine "0,1975" → %0,2)
 */
export const SGK_EMPLOYER_OVERRIDE_MIN = 0.1;

/**
 * Ekrandan gelen değerler: SGK işveren payı null = elle değer yok (kural tablosunun değeri), undefined = alana dokunulmadı
 * (kayıtlı değer olduğu gibi kalır)
 */
export interface PayrollSettingsInput {
  periodStart: string;
  minWageSupport: boolean;
  sgkEmployer?: number | null;
}

/**
 * Ekrandan gelen SGK işveren payı kayıtlı elle değerle aynı mı: kart değeri yüzde olarak 4 ondalıkla gösterip geri
 * gönderir (kesirde en çok 5e-7 yuvarlama), daha hassas saklanmış değer de "aynı" sayılır. En küçük gerçek değişiklik
 * (yüzdede 0,0001 = kesirde 1e-6) bu payın dışında kalır
 */
export function keepsStoredRate(input: unknown, stored: number | null): boolean {
  if (input === undefined) return true;
  if (input === null || stored === null) return input === stored;
  return typeof input === "number" && Number.isFinite(input) && Math.abs(input - stored) <= 5e-7 + 1e-12;
}

/** Elle değiştirilebilen SGK işveren payı kuralı (okumayla aynı yıl: parsePayrollSettings) */
export function sgkEmployerRule() {
  return findRule(PAYROLL_RULES[RULES_LATEST_YEAR], SGK_EMPLOYER_OVERRIDE_KEY);
}

/** Kayıtlı ayarın SGK işveren payı elle değeri; yoksa null */
export function sgkEmployerOverride(settings: Pick<PayrollSettings, "overrides">): number | null {
  return settings.overrides[SGK_EMPLOYER_OVERRIDE_KEY]?.value ?? null;
}

/**
 * Ekrandan gelen değerlerin sorunu (sade Türkçe), yoksa null. `today` YYYY-MM-DD. Hesap döneminin başı geçerli bir gün,
 * 2000'den önce ve gelecek yılın sonundan sonra olamaz; asgari ücret desteği evet / hayır; SGK işveren payı yalnız elle
 * değiştirilebilen kuraldan, %10 ile kuralın üst sınırı arasında. Sınırlar yalnız değişen SGK değerine uygulanır:
 * `stored` (kayıtlı elle değer) ile aynı ya da dokunulmamış değer (`keepsStoredRate`) yeniden doğrulanmaz; eski Vergi
 * ekranı elle değeri 0 ile %21,75 arasında kabul ediyordu, %10'un altında kayıtlı değer öbür alanların kaydını engellemesin
 */
export function payrollSettingsProblem(input: unknown, today: string, stored: number | null = null): string | null {
  if (!isObj(input)) return "Bordro ayarları okunamadı; sayfayı yenileyin";
  const { periodStart, minWageSupport, sgkEmployer } = input;
  // Takvimde olan gün: 30 Şubat gibi tarihler Date.parse'ta ertesi aya kayar, reddedilir
  if (!isDay(periodStart) || new Date(`${periodStart}T00:00:00Z`).toISOString().slice(0, 10) !== periodStart) return "Hesap döneminin başı geçerli bir gün olmalı";
  if (periodStart < "2000-01-01") return "Hesap döneminin başı 2000'den önce olamaz";
  const latest = `${Number(today.slice(0, 4)) + 1}-12-31`;
  if (periodStart > latest) return `Hesap döneminin başı ${latest.slice(0, 4)} sonundan sonra olamaz`;
  if (typeof minWageSupport !== "boolean") return "Asgari ücret desteği evet ya da hayır olmalı";
  if (sgkEmployer !== null && !keepsStoredRate(sgkEmployer, stored)) {
    const rule = sgkEmployerRule();
    if (typeof sgkEmployer !== "number" || !Number.isFinite(sgkEmployer)) return "SGK işveren payı bir oran olmalı";
    if (!rule || !overrideAllowed(rule, sgkEmployer)) {
      const max = rule?.overrideMax;
      return max !== undefined ? `SGK işveren payı en çok %${pctText(max)} olabilir (indirimsiz yasal oran)` : "SGK işveren payı elle değiştirilemez";
    }
    if (sgkEmployer < SGK_EMPLOYER_OVERRIDE_MIN - 1e-9) {
      return `SGK işveren payı %${pctText(SGK_EMPLOYER_OVERRIDE_MIN)}'dan küçük olamaz; yüzde olarak yazın (ör. %19,75 için 19,75)`;
    }
  }
  return null;
}

/**
 * Ekrandan gelen (doğrulanmış) değerlerin ayarı: elle değer yalnız SGK işveren payı. `stored`: kayıtlı elle değer;
 * dokunulmamış ya da onunla aynı değer (`keepsStoredRate`) kayıtlı değer olarak birebir kalır (yeniden yuvarlanmaz)
 */
export function payrollSettingsOf(input: PayrollSettingsInput, stored: number | null = null): PayrollSettings {
  const { sgkEmployer } = input;
  // Yüzde alanından gelen kesrin kayan nokta artığı saklanmasın (19,75 / 100 → 0,1975)
  const rate = keepsStoredRate(sgkEmployer, stored) ? stored : sgkEmployer == null ? null : Math.round(sgkEmployer * 1e6) / 1e6;
  return {
    periodStart: input.periodStart,
    minWageSupport: input.minWageSupport,
    overrides: rate === null ? {} : { [SGK_EMPLOYER_OVERRIDE_KEY]: { value: rate } },
  };
}

/** İki elle değer aynı mı (null = elle değer yok) */
const sameRate = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) <= 1e-12);

/**
 * Saklı kayda yazılacak değer: eski kayıttaki bordroya ait olmayan alanlar (eski Vergi bölümünün öbür ayarları) ve
 * `overrides` içindeki öbür anahtarlar olduğu gibi kalır; yalnız üç alan değişir. SGK işveren payı elle değeri
 * değişmediyse kayıtlı girdi (eski ekranın not, kim, tarih alanlarıyla) dokunulmadan kalır; değişince `{ value }` yazılır,
 * elle değer kaldırılınca anahtar `overrides`'tan çıkar
 */
export function mergePayrollSettings(stored: unknown, next: PayrollSettings): Record<string, unknown> {
  const o = isObj(stored) ? stored : {};
  const overrides: Record<string, unknown> = { ...(isObj(o.overrides) ? o.overrides : {}) };
  const sgk = sgkEmployerOverride(next);
  if (!sameRate(sgkEmployerOverride(parsePayrollSettings(stored)), sgk)) {
    if (sgk !== null) overrides[SGK_EMPLOYER_OVERRIDE_KEY] = { value: sgk };
    else delete overrides[SGK_EMPLOYER_OVERRIDE_KEY];
  }
  return { ...o, periodStart: next.periodStart, minWageSupport: next.minWageSupport, overrides };
}

/**
 * Motorun okuduğu kısım değişiyor mu: hesap döneminin başının ayı ya da SGK işveren payı elle değeri (engine.ts
 * payrollPeriodMonth, legalInputOf). Asgari ücret desteği ve aynı ay içinde gün değişikliği motora girmez (yalnız nakit planı)
 */
export function payrollEngineChanged(before: PayrollSettings, after: PayrollSettings): boolean {
  return before.periodStart.slice(0, 7) !== after.periodStart.slice(0, 7) || !sameRate(sgkEmployerOverride(before), sgkEmployerOverride(after));
}

const pctText = (v: number) => (v * 100).toLocaleString("tr-TR", { maximumFractionDigits: 4 });
const dayText = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const sgkText = (v: number | null) => (v === null ? "kural tablosundan" : `%${pctText(v)}`);

/** İşlem geçmişi metinleri ("Hesap döneminin başı: 25.06.2026 → 01.07.2026"); değişmeyen alan yazılmaz */
export function payrollSettingsChanges(before: PayrollSettings, after: PayrollSettings): string[] {
  const out: string[] = [];
  if (before.periodStart !== after.periodStart) out.push(`Hesap döneminin başı: ${dayText(before.periodStart)} → ${dayText(after.periodStart)}`);
  if (before.minWageSupport !== after.minWageSupport) {
    out.push(`Asgari ücret desteği: ${before.minWageSupport ? "evet" : "hayır"} → ${after.minWageSupport ? "evet" : "hayır"}`);
  }
  const a = sgkEmployerOverride(before);
  const b = sgkEmployerOverride(after);
  if (!sameRate(a, b)) out.push(`SGK işveren payı (bordro): ${sgkText(a)} → ${sgkText(b)}`);
  return out;
}

/**
 * Ekrandaki "nereden itibaren etkili" cümlesi. `openLegalFrom`: hesap kuralı sürümü 3'teki ilk açık ay (yoksa null);
 * `closedLegal`: kapanmış sürüm 3 ayları. Motor iki değeri (hesap döneminin başı, SGK işveren payı) yalnız sürüm 3 ayında
 * okur; asgari ücret desteği yalnız nakit planına girer. Kapalı ayların hiçbir rakamı değişmez
 */
export function payrollEffectText(openLegalFrom: string | null, closedLegal: readonly string[]): string {
  const head = openLegalFrom
    ? `Hesap döneminin başı ve SGK işveren payı ${fromMonthAblative(openLegalFrom)} itibaren personel giderini (hesap kuralı sürümü 3 ayları) ve nakit planını değiştirir; asgari ücret desteği yalnız nakit planını.`
    : "Hesap kuralı sürümü 3'te açık ay yok: bu ayarlar bugün yalnız nakit planını değiştirir; sürüm 3 girilince o aydan itibaren personel giderini de.";
  const last = closedLegal.length ? [...closedLegal].sort()[closedLegal.length - 1] : null;
  const tail = last ? `; kapanmış sürüm 3 aylarının (son: ${monthLabel(last)}) personel rakamını değiştirecek kayıt reddedilir.` : ".";
  return `${head} Sürüm 1 ve 2 ayları ve kapalı aylar değişmez${tail}`;
}
