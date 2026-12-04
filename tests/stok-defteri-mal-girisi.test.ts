// Sürekli stok: mal girişi ve düzeltme (ST1-4; docs/STOK-DEFTERI.md › Mal girişi; tasarım docs/planlar/surekli-stok.md §9.2,
// §9.4) saf kuralları: satırın denetimi, malzemenin kendi birimine çeviri, deftere giren hareketler, tutarsız girişin son
// alış fiyatı ve FIFO yürüyüşündeki etkisi. Veritabanlı: tests/stok-defteri-mal-girisi-db.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";

import { moveSourceText, onHand, type LedgerOpening } from "../src/lib/stok-defteri";
import type { StockSheet } from "../src/lib/calc/engine";
import { buildPeriodReport } from "../src/lib/stok-defteri";
import { baseQtyOf, entryLineIssue, entryMoves, entryRef, entryUnits, stockEntryLineSchema, withEntryCosts, type StockEntryRow } from "../src/lib/stok-defteri/mal-girisi";

const row = (o: Partial<StockEntryRow> & Pick<StockEntryRow, "id" | "qty">): StockEntryRow => ({ date: "2026-12-03", kind: "giris", ingredientId: 1, amount: null, voidedAt: null, ...o });

test("satır: girilen birimden kendi birimine; mal girişinde eksi yok; düzeltmede tutar yok", () => {
  assert.equal(baseQtyOf({ qty: 2, factor: 1000 }), 2000);
  assert.equal(baseQtyOf({ qty: 3, factor: 1 }), 3);
  assert.equal(entryLineIssue("giris", { qty: -1 }), "Mal girişinde miktar sıfırdan büyük olmalı");
  assert.equal(entryLineIssue("giris", { qty: 2, amount: 100 }), null);
  assert.equal(entryLineIssue("duzeltme", { qty: -2 }), null);
  assert.match(entryLineIssue("duzeltme", { qty: 2, amount: 10 }) ?? "", /Düzeltmeye tutar yazılmaz/);
  assert.equal(stockEntryLineSchema.safeParse({ ingredientId: 1, qty: 0, unit: "KG", factor: 1000 }).success, false, "sıfır miktar");
  assert.equal(stockEntryLineSchema.safeParse({ ingredientId: 1, qty: 1, unit: "KG", factor: 1000, amount: -5 }).success, false, "eksi tutar");
});

test("hareketler: tutarlı giriş birim maliyetle, tutarsız giriş ve artı düzeltme tahmini, eksi düzeltme çıkış; iptal ve aralık dışı girmez", () => {
  const m = entryMoves(
    [
      row({ id: 1, qty: 2000, amount: 600 }),
      row({ id: 2, qty: 1000 }),
      row({ id: 3, kind: "duzeltme", qty: -500 }),
      row({ id: 4, kind: "duzeltme", qty: 250 }),
      row({ id: 5, qty: 999, voidedAt: new Date() }),
      row({ id: 6, qty: 999, date: "2026-11-30" }),
      row({ id: 7, qty: 999, date: "2026-12-09" }),
      row({ id: 8, ingredientId: 2, qty: 24, amount: 120 }),
    ],
    "2026-12-01",
    "2026-12-08",
  );
  assert.deepEqual(m.get(1), [
    { date: "2026-12-03", kind: "giris", qty: 2000, unitCost: 0.3, ref: entryRef(1) },
    { date: "2026-12-03", kind: "giris", qty: 1000, ref: entryRef(2), estimated: true },
    { date: "2026-12-03", kind: "duzeltme", qty: -500, ref: entryRef(3) },
    { date: "2026-12-03", kind: "duzeltme", qty: 250, ref: entryRef(4), estimated: true },
  ]);
  assert.deepEqual(m.get(2), [{ date: "2026-12-03", kind: "giris", qty: 24, unitCost: 5, ref: entryRef(8) }]);
  assert.equal(moveSourceText(entryRef(7)), "Mal girişi / düzeltme #7");
});

test("son alış fiyatı: önceki en yeni girişin birim maliyeti; yoksa ay sonu fiyatı; FIFO bakiyesi ve değeri", () => {
  const filled = withEntryCosts(
    [
      { date: "2026-12-01", kind: "baslangic", qty: 1000, unitCost: 0.4 },
      { date: "2026-12-02", kind: "giris", qty: 500, estimated: true, ref: "giris:1" },
      { date: "2026-12-03", kind: "fatura", qty: 1000, unitCost: 0.3 },
      { date: "2026-12-04", kind: "duzeltme", qty: 100, estimated: true, ref: "giris:2" },
      { date: "2026-12-05", kind: "satis", qty: -300 },
    ],
    0.5,
  );
  assert.equal(filled[1].unitCost, 0.4, "başlangıç katmanının fiyatı");
  assert.equal(filled[3].unitCost, 0.3, "faturanın fiyatı");
  assert.equal(filled[4].unitCost, undefined, "çıkışa fiyat yazılmaz");
  assert.equal(withEntryCosts([{ date: "2026-12-02", kind: "giris", qty: 5, estimated: true }], 0.7)[0].unitCost, 0.7, "hiç giriş yoksa ay sonu fiyatı");

  // Eldeki stok: 2 KG başlangıç (0,4) + 1 KG tutarsız giriş (son alış 0,4) − 0,5 KG düzeltme
  const opening: LedgerOpening = {
    startsOn: "2026-12-01",
    value: 800,
    extras: [],
    lines: [{ ingredientId: 1, name: "Kahve", group: "KAHVE", unit: "gr", factor: 1000, countUnit: "KG", qty: 2000, value: 800, fallbackUnit: 0.5, layers: [{ qty: 2000, unitCost: 0.4, date: "2026-12-01", kind: "baslangic", ref: null, estimated: false }] }],
  } as unknown as LedgerOpening;
  const moves = entryMoves([row({ id: 1, qty: 1000 }), row({ id: 2, kind: "duzeltme", qty: -500, date: "2026-12-04" })], "2026-12-01", "2026-12-08");
  const [l] = onHand(opening, moves);
  assert.equal(l.qty, 2500);
  assert.ok(Math.abs(l.value - 1000) < 1e-9, `değer ${l.value}`);
  assert.equal(l.inCountQty, 1);
  assert.equal(l.outCountQty, 0.5);
});

test("birimler: sayım birimi önce, kendi birimi çarpan 1 ile; sayım birimi çarpanı 1 ise tek seçenek", () => {
  assert.deepEqual(entryUnits({ unit: "gr", countUnit: "KG" }), [{ unit: "KG", factor: 1000 }, { unit: "gr", factor: 1 }]);
  assert.deepEqual(entryUnits({ unit: "ml", countUnit: null }), [{ unit: "LT", factor: 1000 }, { unit: "ml", factor: 1 }]);
  assert.equal(entryUnits({ unit: "adet", countUnit: "ADET" }).length, 1);
});

test("geçmiş dönem raporu: düzeltme ayrı sütunda, işaretli; beklenen = açılış + giren − düşen ± düzeltme", () => {
  const opening = {
    startsOn: "2026-12-01",
    value: 1000,
    extras: [],
    lines: [{ ingredientId: 1, name: "Kahve", group: "KAHVE", unit: "gr", factor: 1000, countUnit: "KG", qty: 2000, value: 1000, fallbackUnit: 0.5, layers: [{ qty: 2000, unitCost: 0.5, date: "2026-12-01", kind: "baslangic", ref: null, estimated: false }] }],
  } as unknown as LedgerOpening;
  const after = { groups: [{ lines: [{ ingredient: { id: 1 }, qty: 1.5, factor: 1000, amount: 750 }] }] } as unknown as StockSheet;
  const moves = entryMoves([row({ id: 1, kind: "duzeltme", qty: -500, date: "2026-12-05" })], "2026-12-01", "2026-12-31");
  const r = buildPeriodReport({ opening, after, moves, to: "2026-12-31" });
  const [l] = r.lines;
  assert.equal(l.opening, 2);
  assert.equal(l.inflow, 0);
  assert.equal(l.adjusted, -0.5);
  assert.equal(l.expected, 1.5);
  assert.equal(l.opening + l.inflow - l.sold - l.wasted + l.adjusted, l.expected, "sütunlar beklenene toplanır");
  assert.equal(l.diff, 0);
});
