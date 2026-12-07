// AsilPOS'ta şirket kartıyla girilen harcamalar (AsilPOS 0.35.0, 6 Aralık 2026; sahibin isteği "harcamaya kredi kartı da
// ekle, kasadaki şirket kartı yaz"): gövdenin `companyCardExpenses` alanı isteğe bağlı okunur, bozuk gelen günü reddetmez;
// kart harcaması `cashMoves`'ta değildir, Kasadan çıkanlar'ın ve otomatik Kasa raporunun nakdine girmez; Aylık harcamalar
// planı (kimlikle; yeniden gönderim eklemez, tutar ya da gün değişince günceller, listede olmayan günün kaydı kalkar).
// Veritabanı tarafı tests/asilpos-sirket-karti-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/asilpos-sirket-karti.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { planAsilposCardExpenses } from "../src/lib/asilpos/card-expenses";
import { planAsilposCashOuts } from "../src/lib/asilpos/cash-moves";
import { parsePosDay, type PosCompanyCardExpense } from "../src/lib/asilpos/day";
import { autoValuesOf } from "../src/lib/asilpos/gun-sonu";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const NOW = new Date("2026-11-23T12:00:00+03:00");
const golden = () => JSON.parse(read("tests/fixtures/asilpos-gun.golden.json")) as Record<string, unknown> & { z: Record<string, unknown>; cashMoves: Record<string, unknown>[] };
const ulid = (tag: string) => `01M9${tag}`.padEnd(26, "0");
const card = (tag: string, amount: number, categoryId: number | null = 3) => ({ id: ulid(tag), amount, description: "Makine servisi", at: "2026-11-22T13:45:00.000Z", categoryId });

function quiet<T>(fn: () => T): { value: T; warned: string[] } {
  const warned: string[] = [];
  const real = console.warn;
  console.warn = (...a: unknown[]) => void warned.push(a.map(String).join(" "));
  try {
    return { value: fn(), warned };
  } finally {
    console.warn = real;
  }
}

test("gövde: alan yoksa (eski AsilPOS ya da kart harcaması yok) undefined; gelince okunur, Kasadan çıkanlar'ın planına girmez", () => {
  const old = parsePosDay(JSON.stringify(golden()), NOW);
  assert.ok(old.ok);
  assert.equal(old.data.companyCardExpenses, undefined);
  const r = parsePosDay(JSON.stringify({ ...golden(), companyCardExpenses: [card("K1", 1_250), card("K2", 40.5, null)] }), NOW);
  assert.ok(r.ok);
  assert.deepEqual(
    r.data.companyCardExpenses?.map((m) => [m.id, m.amount, m.categoryId, m.description]),
    [
      [ulid("K1"), 1_250, 3, "Makine servisi"],
      [ulid("K2"), 40.5, null, "Makine servisi"],
    ],
  );
  // Kasadan çıkanlar yalnız cashMoves'tan: kart harcaması satır olmaz
  const plan = planAsilposCashOuts(r.data.cashMoves!, []);
  assert.ok(!plan.insert.some((m) => m.id === ulid("K1")), "kart harcaması Kasadan çıkanlar'a girmez");
});

test("gövde: bozuk liste günü reddetmez; yalnız alan düşer, günlüğe yazılır", () => {
  const cases: [string, unknown][] = [
    ["dizi değil", { id: 1 }],
    ["kimlik ULID değil", [{ ...card("K1", 10), id: "kart-1" }]],
    ["sıfır tutar", [card("K1", 0)]],
    ["aynı kimlik iki kez", [card("K1", 10), card("K1", 20)]],
    ["olmayan an", [{ ...card("K1", 10), at: "2026-10-26T25:99:00.000Z" }]],
  ];
  for (const [name, value] of cases) {
    const { value: r, warned } = quiet(() => parsePosDay(JSON.stringify({ ...golden(), companyCardExpenses: value }), NOW));
    assert.ok(r.ok, `${name}: gün reddedilmez`);
    assert.equal(r.data.companyCardExpenses, undefined, `${name}: alan düşer`);
    assert.ok(r.data.cashMoves, `${name}: kasa hareketleri yerinde`);
    assert.ok(warned.some((w) => w.includes("companyCardExpenses")), `${name}: günlükte`);
  }
});

test("otomatik Kasa raporu: gün içinde çıkan AsilPOS'un nakit harcaması (kart harcaması z.cashOut'ta yok)", () => {
  const r = parsePosDay(JSON.stringify({ ...golden(), companyCardExpenses: [card("K1", 1_250)] }), NOW);
  assert.ok(r.ok);
  const without = parsePosDay(JSON.stringify(golden()), NOW);
  assert.ok(without.ok);
  const outs = { count: 0, total: 0, note: null };
  assert.deepEqual(autoValuesOf("2026-11-22", r.data.z, outs, null), autoValuesOf("2026-11-22", without.data.z, outs, null));
});

test("plan: yeni kimlik eklenir, bilinen aynıysa dokunulmaz, tutar ya da gün değişince güncellenir, listede olmayan günün kaydı kalkar", () => {
  const D = "2026-11-24";
  const moves: PosCompanyCardExpense[] = [card("K1", 100), card("K2", 50), card("K4", 70)].map((m) => ({ ...m, description: m.description }));
  const rows = [
    { id: 1, asilposId: ulid("K1"), date: D, amount: 100 },
    { id: 2, asilposId: ulid("K2"), date: D, amount: 45 },
    { id: 3, asilposId: ulid("K3"), date: D, amount: 30 },
    // Başka güne düşmüş aynı kimlik bu güne döner, silinmez; başka günün listede olmayan kaydına dokunulmaz
    { id: 4, asilposId: ulid("K4"), date: "2026-11-23", amount: 70 },
    { id: 5, asilposId: ulid("K5"), date: "2026-11-23", amount: 20 },
  ];
  const plan = planAsilposCardExpenses(D, moves, rows);
  assert.deepEqual(plan.insert, []);
  assert.deepEqual(plan.update.map((u) => [u.rowId, u.move.amount]), [[2, 50], [4, 70]]);
  assert.deepEqual(plan.remove, [3]);
  const fresh = planAsilposCardExpenses(D, [card("K9", 10)], []);
  assert.deepEqual([fresh.insert.map((m) => m.id), fresh.update, fresh.remove], [[ulid("K9")], [], []]);
  // Kuruş altı fark güncelleme sayılmaz
  assert.deepEqual(planAsilposCardExpenses(D, [card("K1", 100.004)], [rows[0]]).update, []);
});
