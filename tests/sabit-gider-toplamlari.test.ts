// Sabit giderler sayfasında üç toplam aynı (9 Aralık 2026): sayfanın başındaki aylık sabit gider (fixedStandardTotalFor),
// bölüm kartlarının toplamı ve listenin "Toplam" satırı. Kira stopajı resmi kiradan hesaplanır ve başlıkta sayılıyordu,
// kartta ve listede sayılmıyordu: Tuzla'da başlık 325.669 ₺, liste 305.669 ₺ (fark 20.000 ₺ stopaj).
// Çalıştırma: npx tsx --test tests/sabit-gider-toplamlari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { fixedSectionTotals } from "../src/app/panel/giderler/section-totals";
import { createModel, rentStopajOf, stopajKey } from "../src/lib/calc/engine";
import type { Dataset, FixedExpense } from "../src/lib/calc/types";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const baslangic: Dataset = datasetFromSeed(data);
const kira = baslangic.fixedExpenses.find((f) => f.name === "Kira")!;
const close = (a: number, b: number, msg: string, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const withKira = (patch: Partial<FixedExpense>): Dataset => ({
  ...baslangic,
  currentMonth: "2026-12",
  fixedExpenses: baslangic.fixedExpenses.map((f) => (f.id === kira.id ? { ...f, ...patch } : f)),
});

test("Tuzla: resmi 100.000 ₺ brüt kirada bölüm kartlarının toplamı başlıktaki aylık sabit giderle aynı", () => {
  const ds = withKira({ landlordType: "sahis", officialAmount: 100_000, officialBasis: "brut", prorate: false });
  const m = createModel(ds);
  const month = m.currentMonth;
  const sections = fixedSectionTotals(m.fixedOwnInMonth(month), ds.settings, month, m.personnel.total);
  close(sum(sections.map((s) => s.total)), m.fixedStandardTotalFor(month), "kartların toplamı = başlık");
  // Kira kartı kirayı ve stopajı birlikte gösterir
  const kiraKarti = sections.find((s) => s.key === "kira")!;
  const kiraAylik = m.fixedOwnInMonth(month).filter((f) => f.section === "kira");
  assert.ok(kiraAylik.some((f) => f.id === kira.id), "kira bu ay geçerli");
  close(rentStopajOf({ landlordType: "sahis", officialAmount: 100_000, officialBasis: "brut" }, month), 20_000, "stopaj brütün %20'si");
  assert.ok(kiraKarti.total >= 20_000, "kira kartında stopaj var");
});

test("rentStopajOf Gelir-gider'in stopaj satırıyla aynı (tek kural)", () => {
  for (const patch of [
    { landlordType: "sahis" as const, officialAmount: 100_000, officialBasis: "brut" as const },
    { landlordType: "sahis" as const, officialAmount: 80_000, officialBasis: "net" as const },
    { landlordType: "sirket" as const, officialAmount: 100_000, officialBasis: "brut" as const },
    { landlordType: null, officialAmount: null, officialBasis: null },
  ]) {
    const ds = withKira({ ...patch, prorate: false });
    const m = createModel(ds);
    const cell = m.pnlMonth("2026-11").cells.get(stopajKey(kira.id))?.value ?? 0;
    close(rentStopajOf(patch, "2026-11"), cell, `stopaj ${JSON.stringify(patch)}`);
  }
});

test("Resmi kirası olmayan veri kümesinde kartlar yine başlıkla aynı (stopaj 0)", () => {
  const ds = withKira({ officialAmount: null, officialBasis: null });
  const m = createModel(ds);
  const month = m.currentMonth;
  const sections = fixedSectionTotals(m.fixedOwnInMonth(month), ds.settings, month, m.personnel.total);
  close(sum(sections.map((s) => s.total)), m.fixedStandardTotalFor(month), "kartların toplamı = başlık");
});
