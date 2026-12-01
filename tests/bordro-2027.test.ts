// 2027 bordro ve stopaj kuralları (src/lib/bordro/rules-2027.ts): kanundan süren oranlar kaynaklı; 30 Kasım 2026'da
// açıklanmamış değerler tahmin edilmez, 2026 ile hesaplanır ve panel uyarır; açıklanınca tek yerden (ACIKLANAN_2027)
// girilir ve türeyenler (PEK, asgari ücret istisnası) ondan hesaplanır. 2026 bordrosu kuruşu kuruşuna aynı kalır.
// Çalıştırma: npx tsx --test tests/bordro-2027.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { minWageExemption, payrollByMonth, payrollFromModel } from "../src/lib/bordro/payroll";
import { allRules, findRule, pendingRulesNotice, r2, rulesFor } from "../src/lib/bordro/rules";
import { RULES_2026 } from "../src/lib/bordro/rules-2026";
import { ACIKLANAN_2027, RULES_2027, rules2027With } from "../src/lib/bordro/rules-2027";
import { DEFAULT_PAYROLL_SETTINGS } from "../src/lib/bordro/settings";
import { paidWithholdingRate } from "../src/lib/bordro/stopaj";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const ds: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };

/** 30 Kasım 2026 itibarıyla açıklanmamış 2027 değerleri (açıklandıkça listeden çıkar) */
const PENDING_2027 = ["ucret.asgariBrut", "ucret.tarife", "ucret.asgariIstisna", "sgk.pek", "sgk.asgariUcretDestegi"];

test("2027 tablosu: her kural kaynaklı (https), başlangıcı 2027-01-01; açıklanmamışlar işaretli ve 2026 değerinde", () => {
  assert.equal(RULES_2027.year, 2027);
  const rules = allRules(RULES_2027);
  assert.equal(rules.length, allRules(RULES_2026).length);
  for (const r of rules) {
    assert.equal(r.appliesFrom, "2027-01-01", r.key);
    assert.ok(r.sources.length >= 1, r.key);
    for (const s of r.sources) assert.match(s.url, /^https:\/\//, `${r.key} ${s.url}`);
    assert.equal(findRule(RULES_2027, r.key), r);
  }
  assert.deepEqual(
    rules.filter((r) => r.pending).map((r) => r.key),
    PENDING_2027,
  );
  for (const key of PENDING_2027) {
    const r = findRule(RULES_2027, key)!;
    assert.deepEqual(r.value, findRule(RULES_2026, key)!.value, `${key} 2026 değeriyle`);
    assert.equal(r.pending!.fallbackYear, 2026);
    assert.equal(r.confidence, "belirsiz");
    assert.ok(r.pending!.expected.length > 10);
  }
  assert.deepEqual(ACIKLANAN_2027, { asgariBrut: null, tarife: null, asgariUcretDestegi: null }, "tahmin girilmedi");
});

test("2027'de kanundan süren oranlar: SGK işçi %14 + %1, işveren %19,75 + %2, damga binde 7,59, stopaj %20 / %20 / %15", () => {
  const r = rulesFor(2027).rules;
  assert.equal(r.sgk.isciOran.value, 0.14);
  assert.equal(r.sgk.isciIssizlik.value, 0.01);
  assert.equal(r.sgk.isverenOran.value, 0.1975);
  assert.equal(r.sgk.isverenOran.overrideMax, 0.2175);
  assert.equal(r.sgk.isverenIssizlik.value, 0.02);
  assert.equal(r.ucret.damgaOrani.value, 0.00759);
  assert.equal(r.stopaj.kira.value, 0.2);
  assert.equal(r.stopaj.serbestMeslek.value, 0.2);
  assert.equal(r.stopaj.internetReklam.value, 0.15);
  assert.equal(paidWithholdingRate("kira", 2027), 0.2);
  for (const k of ["sgk.isciOran", "sgk.isverenOran", "ucret.damgaOrani", "stopaj.kira"]) assert.equal(findRule(r, k)!.pending, undefined, k);
});

test("panel uyarısı: 2027 'henüz girilmedi (2026 ile hesaplanıyor)' ve eksikleri sayar; 2026'da uyarı yok; tablosu olmayan yıl", () => {
  assert.equal(pendingRulesNotice(2026), null);
  assert.equal(
    pendingRulesNotice(2027),
    "2027 değeri henüz girilmedi (2026 ile hesaplanıyor): asgari ücret, gelir vergisi tarifesi, asgari ücret istisnası, SGK prime esas kazanç sınırları, asgari ücret desteği.",
  );
  assert.equal(pendingRulesNotice(2028), "2028 bordro ve stopaj kuralları henüz girilmedi (2027 ile hesaplanıyor).");
});

test("2026 bordrosu kuruşu kuruşuna aynı (2027 tablosu eklenince değişmez)", () => {
  const model = createModel(ds);
  const p = payrollFromModel(model, 2026, DEFAULT_PAYROLL_SETTINGS);
  const sep = p.get("2026-09")!;
  assert.equal(sep.estimated, false);
  assert.equal(sep.totals.sgkTotal, 25956.18);
  assert.equal(sep.totals.cost, 85990.86);
  assert.equal(sep.totals.isverenSgk, r2(2 * 6974.62));
  // Bütün yıl (main'deki koddan alınan değerler: net, SGK toplamı, maliyet)
  assert.deepEqual(
    [...p.values()].map((m) => [m.month, m.totals.net, m.totals.sgkTotal, m.totals.cost]),
    ["07", "08", "09", "10", "11", "12"].map((m) => [`2026-${m}`, 60000, 25956.18, 85990.86]),
  );
});

test("2027 Ocak: açıklanmamış değerler 2026'nınkiyle (tahmini işaretli), kümülatif sıfırdan; Ocak 2026 ile aynı rakam", () => {
  const model = createModel(ds);
  const jan27 = payrollFromModel(model, 2027, DEFAULT_PAYROLL_SETTINGS).get("2027-01")!;
  assert.equal(jan27.estimated, true);
  assert.equal(jan27.rates.minGross, 33030);
  assert.equal(jan27.rates.pekUst, 297270);
  const jan26 = payrollByMonth(
    jan27.people.map((p) => ({ id: p.staffId, name: p.name, months: [{ month: "2026-01", net: p.net, extras: p.extras }] })),
    2026,
    RULES_2026,
    { minWageSupport: false, from: "2026-01" },
  ).get("2026-01")!;
  assert.deepEqual(jan27.totals, jan26.totals);
});

test("değer açıklanınca tek yerden: asgari ücret ve tarife girilince PEK (alt = asgari, üst = 9 katı) ve istisna türer, uyarı düşer", () => {
  const tarife = [
    { upTo: 240000, rate: 0.15 },
    { upTo: 500000, rate: 0.2 },
    { upTo: 1900000, rate: 0.27 },
    { upTo: 6700000, rate: 0.35 },
    { upTo: null, rate: 0.4 },
  ];
  const r = rules2027With({ asgariBrut: 40000, tarife, asgariUcretDestegi: 50 });
  assert.equal(allRules(r).filter((x) => x.pending).length, 0);
  assert.deepEqual(r.sgk.pek.value, { alt: 40000, ust: 360000 });
  assert.equal(r.ucret.asgariBrut.value, 40000);
  assert.deepEqual(r.ucret.tarife.value, tarife);
  assert.equal(r.sgk.asgariUcretDestegi.value, 50);
  // İstisna payroll.ts'in türettiğiyle aynı
  for (let m = 1; m <= 12; m++) assert.equal(r.ucret.asgariIstisna.value[m - 1], minWageExemption(m, r).gv, `ay ${m}`);
  // Yalnız asgari ücret açıklanırsa: PEK türer, istisna (tarifeyi de ister) bekler
  const half = rules2027With({ asgariBrut: 40000, tarife: null, asgariUcretDestegi: null });
  assert.deepEqual(half.sgk.pek.value, { alt: 40000, ust: 360000 });
  assert.equal(half.sgk.pek.pending, undefined);
  assert.ok(half.ucret.asgariIstisna.pending);
  assert.ok(half.ucret.tarife.pending);
});
