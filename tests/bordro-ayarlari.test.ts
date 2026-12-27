// Ayarlar › Personel bordrosu (bordronun üç saklı ayarı, `tax.settings`; src/lib/bordro/settings.ts), veritabanısız:
// ekrandan gelen değerin doğrulanması, eski kaydın bordroya ait olmayan alanlarıyla birleştirilmesi, işlem geçmişi
// metinleri, "nereden itibaren etkili" cümlesi; motorla: hesap döneminin başı ve SGK işveren payı yalnız hesap kuralı
// sürümü 3 aylarının personel rakamını değiştirir (sürüm 1/2 aylarında Tuzla'nın da Marina'nın da rakamı aynı kalır),
// kilidin anahtarı (legalMonthKey) motorun rakam değişikliğini birebir yakalar. Veritabanında uçtan uca:
// tests/bordro-ayarlari-db.test.ts.
// Çalıştırma: npx tsx --test tests/bordro-ayarlari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ayarBolumuMetin } from "../src/app/panel/ayarlar/sayfa-metin";
import {
  keepsStoredRate,
  mergePayrollSettings,
  parsePayrollSettings,
  payrollEffectText,
  payrollEngineChanged,
  payrollSettingsChanges,
  payrollSettingsOf,
  payrollSettingsProblem,
  SGK_EMPLOYER_OVERRIDE_KEY,
  type PayrollSettings,
} from "../src/lib/bordro/settings";
import { legalMonthKey, payrollSettingsLockMessage, type LegalBasis, type StaffState } from "../src/lib/calc/legal-lock";
import { createModel, type Model } from "../src/lib/calc/engine";
import type { Dataset, Month, Staff } from "../src/lib/calc/types";
import { BASE_MONTH, CALC_VERSION_KEY, settingsAt, type SettingVersion } from "../src/lib/month-settings";
import { baseDs } from "./helpers/tek-kurus-fikstur";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const TODAY = "2026-12-06";
const ok = { periodStart: "2026-06-25", minWageSupport: false, sgkEmployer: null };

test("doğrulama: geçerli gün, evet / hayır, SGK işveren payı yalnız %10 ile indirimsiz yasal oran arasında", () => {
  assert.equal(payrollSettingsProblem(ok, TODAY), null);
  assert.equal(payrollSettingsProblem({ ...ok, minWageSupport: true, sgkEmployer: 0.1975 }, TODAY), null);
  assert.equal(payrollSettingsProblem({ ...ok, sgkEmployer: 0.2175 }, TODAY), null, "üst sınırın kendisi");
  assert.equal(payrollSettingsProblem({ ...ok, sgkEmployer: 0.1 }, TODAY), null, "alt sınırın kendisi");
  assert.equal(payrollSettingsProblem({ ...ok, periodStart: "2027-12-31" }, TODAY), null, "gelecek yılın sonu");
  const bad: [string, unknown, RegExp][] = [
    ["30 Şubat", { ...ok, periodStart: "2026-02-30" }, /geçerli bir gün/],
    ["13. ay", { ...ok, periodStart: "2026-13-01" }, /geçerli bir gün/],
    ["biçim", { ...ok, periodStart: "25.06.2026" }, /geçerli bir gün/],
    ["2000'den önce", { ...ok, periodStart: "1999-12-31" }, /2000/],
    ["çok ileri", { ...ok, periodStart: "2028-01-01" }, /2027 sonundan sonra/],
    ["boolean değil", { ...ok, minWageSupport: "evet" }, /evet ya da hayır/],
    ["üst sınırın üstü", { ...ok, sgkEmployer: 0.2176 }, /en çok %21,75/],
    ["eksi", { ...ok, sgkEmployer: -0.01 }, /en çok %21,75/],
    ["kesir yazılmış (%0,2)", { ...ok, sgkEmployer: 0.001975 }, /%10'dan küçük olamaz; yüzde olarak yazın/],
    ["sayı değil", { ...ok, sgkEmployer: "19,75" }, /bir oran olmalı/],
    ["sonsuz", { ...ok, sgkEmployer: Number.POSITIVE_INFINITY }, /bir oran olmalı/],
    ["nesne değil", null, /okunamadı/],
  ];
  for (const [ad, input, re] of bad) assert.match(payrollSettingsProblem(input, TODAY) ?? "", re, ad);
});

test("dokunulmamış SGK değeri: sınır yalnız değişen değere uygulanır, kayıtlı değer yeniden yuvarlanmaz", () => {
  // Eski Vergi ekranının kabul ettiği %9,75 (teşvik): yalnız asgari ücret desteği değişince kayıt engellenmez
  assert.equal(payrollSettingsProblem({ ...ok, minWageSupport: true, sgkEmployer: undefined }, TODAY, 0.0975), null, "alan gönderilmedi");
  assert.equal(payrollSettingsProblem({ periodStart: "2026-06-25", minWageSupport: true }, TODAY, 0.0975), null, "anahtar yok");
  assert.equal(payrollSettingsProblem({ ...ok, minWageSupport: true, sgkEmployer: 0.0975 }, TODAY, 0.0975), null, "aynı değer geri geldi");
  // Değişen değer yine sınırdan geçer
  assert.match(payrollSettingsProblem({ ...ok, sgkEmployer: 0.095 }, TODAY, 0.0975) ?? "", /%10'dan küçük olamaz/);
  assert.match(payrollSettingsProblem({ ...ok, sgkEmployer: 0.0975 }, TODAY, null) ?? "", /%10'dan küçük olamaz/, "kayıtlı değer yokken");
  // Kart 4 ondalıklı yüzde gösterir: 0,15754321 → "15,7543" → 0,157543 aynı sayılır, birebir kayıtlı değer kalır
  assert.equal(keepsStoredRate(0.157543, 0.15754321), true);
  assert.equal(keepsStoredRate(0.157544, 0.157543), false, "yüzdede 0,0001 gerçek değişiklik");
  assert.equal(keepsStoredRate(null, 0.18), false, "elle değeri kaldırmak değişiklik");
  assert.equal(keepsStoredRate(null, null), true);
  assert.equal(keepsStoredRate(undefined, 0.18), true);
  assert.deepEqual(payrollSettingsOf({ ...ok, sgkEmployer: 0.157543 }, 0.15754321).overrides, { [SGK_EMPLOYER_OVERRIDE_KEY]: { value: 0.15754321 } });
  assert.deepEqual(payrollSettingsOf({ ...ok, sgkEmployer: undefined }, 0.0975).overrides, { [SGK_EMPLOYER_OVERRIDE_KEY]: { value: 0.0975 } });
  assert.deepEqual(payrollSettingsOf({ ...ok, sgkEmployer: null }, 0.0975).overrides, {}, "boşaltılınca elle değer kalkar");
  assert.deepEqual(payrollSettingsOf({ ...ok, sgkEmployer: 0.18 }, 0.0975).overrides, { [SGK_EMPLOYER_OVERRIDE_KEY]: { value: 0.18 } });
});

test("ayar: elle değer yalnız SGK işveren payı, yüzde alanının kayan nokta artığı yuvarlanır; okuma aynı değeri verir", () => {
  const p = payrollSettingsOf({ periodStart: "2026-07-01", minWageSupport: true, sgkEmployer: 19.75 / 100 + 1e-12 });
  assert.deepEqual(p, { periodStart: "2026-07-01", minWageSupport: true, overrides: { [SGK_EMPLOYER_OVERRIDE_KEY]: { value: 0.1975 } } });
  assert.deepEqual(parsePayrollSettings(mergePayrollSettings(undefined, p)), p);
  assert.deepEqual(payrollSettingsOf(ok).overrides, {});
});

test("birleştirme: eski Vergi kaydının bordroya ait olmayan alanları ve öbür elle değerler silinmez", () => {
  const stored = {
    periodStart: "2026-06-25",
    firstActivity: "ilk",
    muhtasarQuarterly: true,
    minWageSupport: false,
    carriedLoss: { amount: 1000, note: "", by: "", date: "" },
    overrides: {
      "sgk.isverenOran": { value: 0.1475, note: "muhasebeci", by: "Okan", date: "2026-11-01" },
      "damga.gecici": { value: 820, note: "", by: "", date: "" },
    },
    checks: { sgk_oran: { by: "Okan", date: "2026-11-01", note: null } },
  };
  // SGK değişmeyince kayıtlı girdi (eski ekranın not, kim, tarih alanları) dokunulmadan kalır
  const same = mergePayrollSettings(stored, { periodStart: "2026-07-01", minWageSupport: true, overrides: { "sgk.isverenOran": { value: 0.1475 } } });
  assert.deepEqual(same, { ...stored, periodStart: "2026-07-01", minWageSupport: true });
  // Kayıtlı girdi okunamıyorsa (sınır dışı) ve elle değer gelmiyorsa o da silinmez
  const broken = { ...stored, overrides: { "sgk.isverenOran": { value: 0.5, note: "eski" } } };
  assert.deepEqual(mergePayrollSettings(broken, { periodStart: "2026-07-01", minWageSupport: true, overrides: {} }).overrides, broken.overrides);
  const next: PayrollSettings = { periodStart: "2026-07-01", minWageSupport: true, overrides: { "sgk.isverenOran": { value: 0.1975 } } };
  const merged = mergePayrollSettings(stored, next);
  assert.deepEqual(merged, {
    ...stored,
    periodStart: "2026-07-01",
    minWageSupport: true,
    overrides: { "sgk.isverenOran": { value: 0.1975 }, "damga.gecici": { value: 820, note: "", by: "", date: "" } },
  });
  // Elle değer kaldırılınca yalnız o anahtar çıkar
  const cleared = mergePayrollSettings(stored, { ...next, overrides: {} });
  assert.deepEqual(cleared.overrides, { "damga.gecici": { value: 820, note: "", by: "", date: "" } });
  assert.equal(cleared.firstActivity, "ilk");
  // Bozuk ya da olmayan kayıt
  assert.deepEqual(mergePayrollSettings([], next), { periodStart: "2026-07-01", minWageSupport: true, overrides: { "sgk.isverenOran": { value: 0.1975 } } });
  // Girdi değiştirilmedi
  assert.equal(stored.overrides["sgk.isverenOran"].value, 0.1475);
});

test("işlem geçmişi metinleri ve motorun okuduğu kısım: asgari ücret desteği ve aynı ay içinde gün motora girmez", () => {
  const a: PayrollSettings = { periodStart: "2026-06-25", minWageSupport: false, overrides: {} };
  assert.deepEqual(payrollSettingsChanges(a, a), []);
  assert.deepEqual(payrollSettingsChanges(a, { periodStart: "2026-07-01", minWageSupport: true, overrides: { "sgk.isverenOran": { value: 0.1975 } } }), [
    "Hesap döneminin başı: 25.06.2026 → 01.07.2026",
    "Asgari ücret desteği: hayır → evet",
    "SGK işveren payı (bordro): kural tablosundan → %19,75",
  ]);
  assert.deepEqual(payrollSettingsChanges({ ...a, overrides: { "sgk.isverenOran": { value: 0.1975 } } }, a), ["SGK işveren payı (bordro): %19,75 → kural tablosundan"]);
  assert.equal(payrollEngineChanged(a, { ...a, minWageSupport: true }), false);
  assert.equal(payrollEngineChanged(a, { ...a, periodStart: "2026-06-01" }), false, "aynı ay");
  assert.equal(payrollEngineChanged(a, { ...a, periodStart: "2026-07-01" }), true);
  assert.equal(payrollEngineChanged(a, { ...a, overrides: { "sgk.isverenOran": { value: 0.18 } } }), true);
});

test("ekran cümlesi: sürüm 3'teki ilk açık aydan itibaren; kapanmış sürüm 3 ayı varsa kayıt reddedilir; sürüm 1/2 ve kapalı aylar değişmez", () => {
  const t1 = payrollEffectText("2026-12", ["2026-11"]);
  assert.match(t1, /Aralık 2026'dan itibaren personel giderini \(hesap kuralı sürümü 3 ayları\) ve nakit planını değiştirir/);
  assert.match(t1, /asgari ücret desteği yalnız nakit planını/);
  assert.match(t1, /Sürüm 1 ve 2 ayları ve kapalı aylar değişmez; kapanmış sürüm 3 aylarının \(son: Kasım 2026\)/);
  const t2 = payrollEffectText(null, []);
  assert.match(t2, /Hesap kuralı sürümü 3'te açık ay yok: bu ayarlar bugün yalnız nakit planını değiştirir/);
  assert.match(t2, /kapalı aylar değişmez\.$/);
  assert.match(payrollSettingsLockMessage("Ayşe", "2026-11"), /^Kasım 2026 kapalı .*\(Ayşe\).*önce dönemi açın \(Ayarlar › Dönem kapanışı\)/);
});

// ---------------------------------------------------------------- Motorla

const tamAy = (month: string, branchId: string): Month & { branchId: string } => ({
  month,
  branchId,
  openDays: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate(),
  posRevenue: 100_000,
  discounts: 0,
  offRevenue: 0,
  note: null,
});
const AYLAR = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
/** Tuzla'da Ayşe (net 80.000, Temmuz'dan), Marina'da Mehmet (net 45.000, Ağustos'tan) */
const KISILER: Staff[] = [
  { id: 1, name: "Ayşe", netSalary: 80_000, extras: 0, active: true, startMonth: "2026-07", endMonth: null, branchId: "tuzla", kind: "full_time" },
  { id: 2, name: "Mehmet", netSalary: 45_000, extras: 0, active: true, startMonth: "2026-08", endMonth: null, branchId: "marina", kind: "full_time" },
];

/** Bütün 2026 verilen sürümde; bordro ayarı verilen */
function modelOf(version: number, payroll: PayrollSettings): Model {
  const v: SettingVersion[] = [
    { key: CALC_VERSION_KEY, branchId: "", fromMonth: BASE_MONTH, value: 1 },
    { key: CALC_VERSION_KEY, branchId: "", fromMonth: "2026-01", value: version },
  ];
  const ds: Dataset = {
    ...baseDs(),
    currentMonth: "2027-01",
    months: AYLAR.map((m) => tamAy(m, "tuzla")),
    staff: KISILER,
    staffVersions: [],
    payrollSettings: { periodStart: payroll.periodStart, overrides: payroll.overrides },
  };
  return createModel({ ...ds, settings: settingsAt(ds.settings, v, ds.currentMonth!), settingsBase: ds.settings, settingVersions: v });
}
/** Kişinin ayın Gelir-gider'indeki maliyeti */
const maliyet = (m: Model, id: number, ay: string) => m.personnelFor(ay).rows.find((x) => x.staff.id === id)?.total ?? 0;
const basisOf = (m: Model, p: PayrollSettings): LegalBasis => ({ periodMonth: p.periodStart.slice(0, 7), firstSalesMonthOf: m.firstSalesMonthOf, overrides: p.overrides });
const hal = (id: number): StaffState => ({ row: KISILER.find((x) => x.id === id)!, versions: [] });

const ESKI: PayrollSettings = { periodStart: "2026-06-25", minWageSupport: false, overrides: {} };
const DEGISIKLIKLER: [string, PayrollSettings][] = [
  ["SGK işveren payı %18", { ...ESKI, overrides: { "sgk.isverenOran": { value: 0.18 } } }],
  ["hesap döneminin başı Ekim", { ...ESKI, periodStart: "2026-10-01" }],
  ["asgari ücret desteği", { ...ESKI, minWageSupport: true }],
];

test("sürüm 1 ve 2 aylarında bordro ayarı Tuzla'nın da Marina'nın da hiçbir personel rakamını değiştirmez", () => {
  for (const version of [1, 2]) {
    const once = modelOf(version, ESKI);
    for (const [ad, yeni] of DEGISIKLIKLER) {
      const sonra = modelOf(version, yeni);
      for (const ay of AYLAR) {
        for (const id of [1, 2]) assert.equal(maliyet(sonra, id, ay), maliyet(once, id, ay), `sürüm ${version}, ${ad}, ${ay}, kişi ${id}`);
      }
    }
  }
});

test("sürüm 3: kilidin anahtarı motorun rakam değişikliğiyle birebir; Tuzla ve Marina ayrı", () => {
  const once = modelOf(3, ESKI);
  for (const [ad, yeni] of DEGISIKLIKLER) {
    const sonra = modelOf(3, yeni);
    for (const ay of ["2026-09", "2026-11"]) {
      for (const id of [1, 2]) {
        const key = legalMonthKey(hal(id), ay, basisOf(once, ESKI)) !== legalMonthKey(hal(id), ay, basisOf(once, yeni));
        const rakam = maliyet(sonra, id, ay) !== maliyet(once, id, ay);
        assert.equal(key, rakam, `${ad}, ${ay}, kişi ${id}: anahtar ${key ? "değişti" : "aynı"}, rakam ${rakam ? "değişti" : "aynı"}`);
      }
    }
  }
  // SGK işveren payı iki şubenin kişisini de değiştirir; asgari ücret desteği hiçbirini
  const sgk = modelOf(3, DEGISIKLIKLER[0][1]);
  assert.notEqual(maliyet(sgk, 1, "2026-11"), maliyet(once, 1, "2026-11"), "Tuzla Kasım");
  assert.notEqual(maliyet(sgk, 2, "2026-11"), maliyet(once, 2, "2026-11"), "Marina Kasım");
  const destek = modelOf(3, DEGISIKLIKLER[2][1]);
  for (const id of [1, 2]) assert.equal(maliyet(destek, id, "2026-11"), maliyet(once, id, "2026-11"));
});

test("bağlantı pini: eylem yalnız yönetici, satır kilidiyle okur, yazmadan önce aynı işlemde kilitten geçer, birleştirerek yazar", () => {
  const src = read("src/server/actions/payroll-settings.ts");
  assert.match(src, /const me = await requireAdmin\((?:"isletme")?\);/);
  assert.match(src, /pg_advisory_xact_lock\(hashtext\(\$\{PAYROLL_SETTINGS_KEY\}\)\)/);
  assert.match(src, /\.for\("update"\)/);
  assert.match(src, /payrollSettingsProblem\(input, todayTR\(\), stored, "tr"\)/);
  const lock = src.indexOf("await assertPayrollSettingsKeepClosed(tx, before, next)");
  const write = src.indexOf(".insert(s.integrationState)");
  assert.ok(lock > 0 && write > lock, "kilit yazımdan önce, aynı işlemde");
  assert.match(src, /mergePayrollSettings\(row\?\.value, next\)/);
  assert.match(src, /kayit: payrollSettingsChanges\(before, next, "tr"\)/);
  assert.match(src, /logActivity\(me, "Ayarlar", kayit\.join\(", "\), \{ branchId: null \}\)/);
  const page = read("src/app/panel/ayarlar/page.tsx");
  assert.match(page, /<PayrollSettingsCard/);
  assert.match(read("src/app/panel/ayarlar/sections.ts"), /id: "bordro", icon/);
  assert.equal(ayarBolumuMetin.tr.bordro, "Personel bordrosu");
  assert.doesNotMatch(read("src/lib/bordro/settings.ts"), /yazan yok/);
});
