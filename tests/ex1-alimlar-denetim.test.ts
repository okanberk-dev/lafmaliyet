// EX1 PR 14: çalışma kitabının Aylık Alımlar iç denetimi (ex1-plan §3 PR 14, bulgu T6). Eski denetim fark satırı
// yuvarlandıktan SONRA kurulduğu için hiç tetiklenemiyordu. Yeni denetim ham tutarlarla: motorun mal alımı − mal
// kategorilerinin faturaları, kalem kalem sınıflandırmanın (invoice-split › goodsPart) beklenen farkıyla açıklanmıyorsa
// Mal maliyeti hücresine not düşer. Çıktı rakamları değişmez.
import assert from "node:assert/strict";
import { test } from "node:test";

import type ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { createModel, type Model } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import { datasetFromSeed, investmentSeed, readSeedData } from "./fixtures/baslangic";

const data = readSeedData();
const NOW = new Date("2026-10-20T10:00:00Z");
const MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10"];
function dataset(): Dataset {
  const ds = datasetFromSeed(data);
  ds.currentMonth = "2026-10";
  return ds;
}
const extras = { investments: data.investments.map(investmentSeed), findings: data.findings, now: NOW };

function goodsRow(model: Model): { row: ExcelJS.Row; ws: ExcelJS.Worksheet } {
  const ws = buildWorkbook(model, "2026-09", extras).getWorksheet("Aylık Alımlar")!;
  let row: ExcelJS.Row | null = null;
  ws.eachRow((r) => {
    if (String(r.getCell(1).value ?? "").startsWith("Mal maliyeti")) row = r;
  });
  assert.ok(row, "Mal maliyeti satırı");
  return { row: row!, ws };
}
const noteOf = (c: ExcelJS.Cell) => (typeof c.note === "string" ? c.note : c.note ? JSON.stringify(c.note) : "");
const value = (c: ExcelJS.Cell) => {
  const v = c.value as number | { result?: number } | null;
  return typeof v === "number" ? v : (v?.result ?? null);
};

test("Aylık Alımlar iç denetimi: bugünkü düzende tetiklenmez; motor bilerek bozulunca yalnız o ayda not, rakamlar aynı", () => {
  const model = createModel(dataset());
  const ok = goodsRow(model);
  MONTHS.forEach((m, j) => assert.doesNotMatch(noteOf(ok.row.getCell(2 + j)), /İç denetim/, `${m}: not yok`));

  // Motorun mal alımı Eylül'de 100 ₺ fazla: dosyanın faturalarıyla açıklanamaz
  const broken: Model = { ...model, goodsPurchases: (m: string) => model.goodsPurchases(m) + (m === "2026-09" ? 100 : 0) };
  const bad = goodsRow(broken);
  MONTHS.forEach((m, j) => {
    const note = noteOf(bad.row.getCell(2 + j));
    if (m === "2026-09") assert.match(note.replace(/\s/g, " "), /İç denetim: panelin mal alımı .*; 100,00 ₺ fark açıklanamıyor\./);
    else assert.doesNotMatch(note, /İç denetim/, m);
  });
  // Çıktı rakamları (fark satırı dahil) bozuk modelde yalnız Eylül'ün mal maliyetinde değişir; denetim rakamı değiştirmez
  MONTHS.forEach((m, j) => {
    const a = value(ok.row.getCell(2 + j));
    const b = value(bad.row.getCell(2 + j));
    if (m === "2026-09") assert.ok(Math.abs((b ?? 0) - (a ?? 0) - 100) < 0.005, "Eylül +100");
    else assert.equal(b, a, m);
  });
});

test("Aylık Alımlar iç denetimi: faturasız ay ve boş kategori notsuz", () => {
  const ds = dataset();
  ds.invoices = ds.invoices.filter((i) => !i.date.startsWith("2026-08"));
  const { row } = goodsRow(createModel(ds));
  MONTHS.forEach((m, j) => assert.doesNotMatch(noteOf(row.getCell(2 + j)), /İç denetim/, m));
});
