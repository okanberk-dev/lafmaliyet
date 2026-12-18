// EX1 PR 6: tek kaynak, bit düzeyinde aynı (ex1-plan §3 PR 6). Birim ekonomi (priceEconomics), Gelir-gider'in yıl toplamı
// (pnlYearValue) ve faturanın kaynak listesi (INVOICE_SOURCES) tek yerde; eski kopyaların formülleri bu dosyada birebir
// saklanır ve yenisiyle `Object.is` (assert.equal) ile karşılaştırılır: kayan nokta sırası değişmedi, rakam değişmez.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createModel, NO_YEAR_TOTAL, priceEconomics, priceProduct, pnlYearValue, ratioOrZero, statusFor, yearMonths } from "../src/lib/calc/engine";
import type { Settings } from "../src/lib/calc/types";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import { INVOICE_SOURCE_LABEL, INVOICE_SOURCE_PHRASE, INVOICE_SOURCES, ESKI_AKTARIM_KAYNAGI } from "../src/lib/import-labels";
import { aylarToplami } from "../src/lib/money";
import { economicsAt } from "../src/lib/prices/bulk";
import { economicsAtPrice } from "../src/lib/prices/branch-view";
import { datasetFromSeed, readSeedData } from "./fixtures/baslangic";
import { MOTOR_DOSYALARI, SEMA_DOSYALARI, semaKaynagi } from "./helpers/bolunmus-kaynak";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
type St = Pick<Settings, "kdv" | "komisyon" | "kartOrani" | "hedefMaliyet">;

/** PR 6'dan önceki kopyalar (birebir) */
const eski = {
  priceProduct(price: number, cost: number, st: St) {
    const safeDiv = (a: number, b: number) => (b ? a / b : 0);
    const net = price / (1 + st.kdv);
    const commission = price * st.komisyon * st.kartOrani;
    const totalCost = cost + commission;
    const unitProfit = net - cost - commission;
    const margin = safeDiv(unitProfit, net);
    const costRatio = safeDiv(cost, net);
    return { net, commission, totalCost, unitProfit, margin, costRatio, status: cost > 0 && !(net > 0) ? "Düşük kâr" : statusFor(cost, costRatio, st.hedefMaliyet) };
  },
  branchView(price: number, cost: number, st: St) {
    const net = price / (1 + st.kdv);
    const commission = price * st.komisyon * st.kartOrani;
    const unitProfit = net - cost - commission;
    const costRatio = net ? cost / net : 0;
    return { net, commission, totalCost: cost + commission, unitProfit, margin: net ? unitProfit / net : 0, costRatio, status: cost > 0 && !(net > 0) ? "Düşük kâr" : statusFor(cost, costRatio, st.hedefMaliyet) };
  },
  previewMargin(price: number, cost: number, st: St) {
    if (!cost) return null;
    const net = price / (1 + st.kdv);
    return net > 0 ? (net - cost - price * st.komisyon * st.kartOrani) / net : null;
  },
};

/** Belirlenimli rastgele (her koşuda aynı girdiler) */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const KEYS = ["net", "commission", "totalCost", "unitProfit", "margin", "costRatio", "status"] as const;

test("birim ekonomi: priceEconomics ve üç sarmalayıcı eski kopyalarla bit düzeyinde aynı (1.000 rastgele girdi + başlangıç ürünleri)", () => {
  const r = rng(20261204);
  const cases: { price: number; cost: number; st: St }[] = [];
  for (let i = 0; i < 1000; i++) {
    const st: St = {
      kdv: [0, 0.01, 0.1, 0.2][Math.floor(r() * 4)],
      komisyon: Math.round(r() * 400) / 10000,
      kartOrani: Math.round(r() * 100) / 100,
      hedefMaliyet: 0.2 + Math.round(r() * 30) / 100,
    };
    const price = r() < 0.05 ? 0 : Math.round(r() * 100_000) / 100;
    const cost = r() < 0.05 ? 0 : (r() * price) / (0.2 + r());
    cases.push({ price, cost, st });
  }
  const model = createModel(datasetFromSeed(readSeedData()));
  assert.ok(model.products.length >= 100, "başlangıç verisinin ürünleri");
  for (const p of model.products) for (const price of [p.price, p.price * 1.1, 0]) cases.push({ price, cost: p.cost, st: DEFAULT_SETTINGS });

  for (const { price, cost, st } of cases) {
    const want = eski.priceProduct(price, cost, st);
    const bv = eski.branchView(price, cost, st);
    const got = priceEconomics(price, cost, st);
    const bulk = economicsAt(price, cost, st);
    const branch = economicsAtPrice({ cost }, price, st);
    for (const k of KEYS) {
      assert.equal(got[k], want[k], `priceEconomics ${k} (${price}, ${cost})`);
      assert.equal(branch[k], bv[k], `economicsAtPrice ${k} (${price}, ${cost})`);
      if (k !== "totalCost") assert.equal(bulk[k], want[k], `economicsAt ${k} (${price}, ${cost})`);
    }
    assert.equal(branch.price, price);
    const m = cost ? (got.net > 0 ? got.margin : null) : null;
    assert.equal(m, eski.previewMargin(price, cost, st), `önizleme marjı (${price}, ${cost})`);
  }
  // priceProduct: fiyata bağlı alanlar priceEconomics'ten, maliyet tarafı aynı
  for (const p of model.products) {
    const e = priceProduct({ price: p.price, fireOverride: p.product.fireOverride }, p.lines, DEFAULT_SETTINGS);
    const want = eski.priceProduct(p.price, e.cost, DEFAULT_SETTINGS);
    for (const k of KEYS) assert.equal(e[k], want[k], `${p.key} ${k}`);
  }
  // Önizleme kendi null kuralını sarmalayıcıda korur; birim ekonomiyi tek kaynaktan alır
  const preview = read("src/server/assistant-ops/preview.ts");
  assert.match(preview, /const e = priceEconomics\(price, calc\.cost, st\);\s+return e\.net > 0 \? e\.margin : null;/);
});

test("yıl toplamı: pnlYearValue eski kopyayla bit düzeyinde aynı, her satırda (ekran ve dışa aktarım tek kaynaktan)", () => {
  const model = createModel(datasetFromSeed(readSeedData()));
  const NO_TOTAL = new Set(["stock:opening", "stock:closing"]);
  const eskiYil = (calcs: ReturnType<typeof model.pnlMonth>[], key: string): number | null => {
    if (key.startsWith("ratio:")) {
      const rn = aylarToplami(model.tekKurusAt, calcs.map((c) => ({ month: c.month, v: c.revenueTotalNet ?? 0 })));
      if (!rn) return null;
      const num = key === "ratio:expenses" ? eskiYil(calcs, "total:expenses") : key === "ratio:profit" ? eskiYil(calcs, "profit") : eskiYil(calcs, `total:${key.slice(6)}`);
      return num === null ? null : num / rn;
    }
    if (NO_TOTAL.has(key)) return null;
    const vals = calcs.map((c) => model.pnlValue(c, key).value);
    if (vals.every((v) => v === null)) return null;
    return aylarToplami(model.tekKurusAt, calcs.map((c, i) => ({ month: c.month, v: vals[i] ?? 0 })));
  };
  assert.deepEqual([...NO_YEAR_TOTAL].sort(), [...NO_TOTAL].sort());
  let checked = 0;
  for (const year of [2025, 2026]) {
    const months = yearMonths(year);
    const calcs = months.map((m) => model.pnlMonth(m));
    for (const pick of [calcs, calcs.slice(6, 10), calcs.slice(0, 2), []]) {
      for (const def of model.pnlRowDefs(months)) {
        assert.equal(pnlYearValue(model, pick, def.key), eskiYil(pick, def.key), `${year} ${def.key}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 100, `${checked} satır`);
  // Ekranda ve çalışma kitabında kopya kalmadı
  const page = read("src/app/panel/gelir-gider/page.tsx");
  assert.doesNotMatch(page, /NO_TOTAL|aylarToplami/);
  assert.match(page, /pnlYearValue\(/);
  const wb = read("src/app/api/export/workbook.ts");
  assert.doesNotMatch(wb, /const NO_YEAR_TOTAL/);
  assert.match(wb, /export const pnlYearTotal = pnlYearValue;/);
});

test("fatura kaynağı: tek liste; etiket ve ifade tabloları aynı anahtarlar; eski içe aktarım değeri değişmedi", () => {
  assert.deepEqual([...INVOICE_SOURCES], ["manual", "excel", "parasut"]);
  assert.deepEqual(Object.keys(INVOICE_SOURCE_LABEL).sort(), [...INVOICE_SOURCES].sort());
  assert.deepEqual(Object.keys(INVOICE_SOURCE_PHRASE).sort(), [...INVOICE_SOURCES].sort());
  assert.equal(ESKI_AKTARIM_KAYNAGI, "excel");
  // Şemanın ve doğrulamanın enum'ları listeden; kodda başka bir kopya yok
  assert.equal((semaKaynagi().match(/enum: INVOICE_SOURCES/g) ?? []).length, 2);
  assert.equal((read("src/server/actions/invoices.ts").match(/z\.enum\(INVOICE_SOURCES\)/g) ?? []).length, 2);
  for (const f of [...SEMA_DOSYALARI, "src/server/actions/invoices.ts", "src/server/parasut/sync.ts", "src/lib/calc/types.ts", "src/app/panel/parasut/breakdowns.ts", "src/server/asistan-ses/ek-araclar.ts"]) {
    assert.doesNotMatch(read(f), /"manual" \| "excel" \| "parasut"|\["manual", "excel", "parasut"\]/, f);
  }
});

test("ratioOrZero: payda 0 ise 0; insights ve toplu fiyat aynı yardımcıyı kullanır", () => {
  assert.equal(ratioOrZero(1, 0), 0);
  assert.equal(ratioOrZero(1, 4), 0.25);
  for (const f of [...MOTOR_DOSYALARI, "src/lib/calc/insights.ts", "src/lib/prices/bulk.ts"]) assert.doesNotMatch(read(f), /const safeDiv/, f);
});
