// EX1 PR 13: "maliyet eksik" bayrağı (ex1-plan §3 PR 13, bulgu H10). Ayda reçeteli ürüne bağlı satış yoksa ortalama
// maliyet oranı 0 olur ve eşleşmeyen / reçetesi boş satırların maliyeti 0 sayılır; motor bunu `costIncomplete` ile söyler,
// rakam değişmez (başka aydan oran tahmini yapılmaz). Genel bakış uyarısı, Satışlar ve dışa aktarım bayrağı gösterir.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createModel } from "../src/lib/calc/engine";
import { alerts, COST_INCOMPLETE_TITLE } from "../src/lib/calc/insights";
import type { Dataset } from "../src/lib/calc/types";
import { datasetFromSeed, readSeedData } from "./fixtures/baslangic";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("maliyet eksik: reçeteli eşleşmesi olmayan ayda bayrak var, öbür aylarda yok; rakam değişmez", () => {
  // Başlangıç verisinin tek satış ayı (Eylül) Ekim'e de kopyalanır: Ekim eşleşmiş kalır, Eylül bozulur
  const seed = datasetFromSeed(readSeedData());
  const maxId = Math.max(...seed.salesLines.map((l) => l.id));
  const ds: Dataset = { ...seed, salesLines: [...seed.salesLines, ...seed.salesLines.filter((l) => l.month === "2026-09").map((l) => ({ ...l, id: l.id + maxId, month: "2026-10" }))] };
  const months = [...new Set(ds.salesLines.map((l) => l.month))].sort();
  assert.deepEqual(months, ["2026-09", "2026-10"]);
  const target = "2026-09";
  const base = createModel(ds);
  for (const m of months) assert.equal(base.monthSales(m).costIncomplete, false, `${m}: başlangıç verisinde reçeteli eşleşme var`);

  // Hedef ayın satırları ürünsüz (eşleşmeyen): reçeteli eşleşme yok
  const broken: Dataset = { ...ds, salesLines: ds.salesLines.map((l) => (l.month === target && !l.isService ? { ...l, productId: null } : l)) };
  const model = createModel(broken);
  const ms = model.monthSales(target);
  assert.equal(ms.costIncomplete, true);
  assert.equal(ms.matchedNet, 0);
  assert.equal(ms.avgCostRatio, 0);
  assert.equal(ms.cost, 0, "değer 0 olarak kalır (başka aydan oran yok)");
  for (const m of months.filter((x) => x !== target)) {
    assert.equal(model.monthSales(m).costIncomplete, false, m);
    assert.deepEqual(model.monthSales(m).cost, base.monthSales(m).cost, `${m} maliyeti aynı`);
  }
  // Uyarı Genel bakış'ın (ve zilin) listesinde; öbür aylarda yok
  assert.ok(alerts(model, target).some((a) => a.title === COST_INCOMPLETE_TITLE));
  assert.ok(!alerts(base, target).some((a) => a.title === COST_INCOMPLETE_TITLE));

  // Satır yoksa (satışsız ay) bayrak yok
  const empty: Dataset = { ...ds, salesLines: ds.salesLines.filter((l) => l.month !== target) };
  assert.equal(createModel(empty).monthSales(target).costIncomplete, false);
});

test("maliyet eksik: Satışlar ekranı ve çalışma kitabı bayrağı gösterir", () => {
  assert.match(read("src/app/panel/satislar/page.tsx"), /\{sales\.costIncomplete \? <Notice tone="warn" risk="para" size="sm" title=\{COST_INCOMPLETE_TITLE\} text=\{COST_INCOMPLETE_TEXT\} \/> : null\}/);
  assert.match(read("src/app/api/export/workbook.ts"), /sales\.costIncomplete \? `MALİYET EKSİK\. \$\{COST_INCOMPLETE_TEXT\}`/);
});
