// Bugünkü fiyatları şubeye sabitle (Fiyatlar › Şube fiyatı; docs/FIYATLAR.md › Sabitleme): tabanı izleyen kalemler
// bugünkü fiyatlarıyla şubenin kendi satırını alır. Sınananlar: sabitleme hiçbir kalemin fiyatını değiştirmez, Tuzla'nın
// (tabanın) fiyatı sonradan değişince sabitlenen şube değişmez, geri alma kalemi sabitlemeden önceki hâline tam döndürür
// (taban sonradan nasıl değişirse değişsin aynı fiyat), arada yazılan fiyata dokunulmaz. Saf (src/lib/prices/pin.ts).
// Çalıştırma: npx tsx --test tests/sube-sabitle.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { branchPriceAt, OPTION_MENU_ITEM_IDS, type BranchPriceRule } from "../src/lib/prices/branch";
import { parsePinRecord, pinCandidates, pinCountText, pinRow, samePin, unpinPlan } from "../src/lib/prices/pin";

const T0 = Date.parse("2026-12-03T16:25:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;
const DAY = 86_400_000;

type Base = { priceMinor: number; priceMinorL: number };

/** Sabitleme satırı eklenmiş satırlar (sunucunun yazdığı satır: aynı değerler, `at` anında) */
function withPin(base: Base, rows: BranchPriceRule[], at: number): BranchPriceRule[] {
  const row = pinRow(base, rows, at);
  return row ? [...rows, { ...row, effectiveFrom: iso(at) }] : rows;
}

test("satırı olmayan kalem: bugünkü fiyat (taban) sabitlenir, fiyat değişmez", () => {
  const base = { priceMinor: 20_000, priceMinorL: 22_500 };
  const row = pinRow(base, [], T0);
  assert.deepEqual(row, { priceMinor: 20_000, priceMinorL: 22_500 });
  const pinned = withPin(base, [], T0);
  assert.deepEqual(branchPriceAt(base, pinned, T0), { priceMinor: 20_000, priceMinorL: 22_500, from: iso(T0) });
});

test("Tuzla'nın fiyatı sonradan değişince sabitlenen şube değişmez; sabitlenmeyen değişirdi", () => {
  const base = { priceMinor: 20_000, priceMinorL: 22_500 };
  const pinned = withPin(base, [], T0);
  const later = T0 + DAY;
  const newBase = { priceMinor: 25_000, priceMinorL: 28_000 };
  assert.deepEqual(branchPriceAt(newBase, [], later), { priceMinor: 25_000, priceMinorL: 28_000, from: null });
  const p = branchPriceAt(newBase, pinned, later);
  assert.equal(p.priceMinor, 20_000);
  assert.equal(p.priceMinorL, 22_500);
});

test("yalnız L'si tabanı izleyen kalem: M kendi değeriyle kalır, L bugünkü taban L'siyle sabitlenir", () => {
  const base = { priceMinor: 20_000, priceMinorL: 22_500 };
  const rows = [{ priceMinor: 21_000, priceMinorL: 0, effectiveFrom: iso(T0 - DAY) }];
  assert.deepEqual(pinRow(base, rows, T0), { priceMinor: 21_000, priceMinorL: 22_500 });
  const pinned = withPin(base, rows, T0);
  assert.deepEqual(branchPriceAt({ priceMinor: 30_000, priceMinorL: 33_000 }, pinned, T0 + DAY), { priceMinor: 21_000, priceMinorL: 22_500, from: iso(T0) });
});

test("kendi fiyatı olan kalem sabitlenmez; tek boylu kalemde L 0; tabana dönmüş kalem sabitlenir", () => {
  const two = { priceMinor: 20_000, priceMinorL: 22_500 };
  assert.equal(pinRow(two, [{ priceMinor: 21_000, priceMinorL: 23_000, effectiveFrom: iso(T0 - DAY) }], T0), null);
  const one = { priceMinor: 9_000, priceMinorL: 0 };
  assert.equal(pinRow(one, [{ priceMinor: 9_500, priceMinorL: 0, effectiveFrom: iso(T0 - DAY) }], T0), null);
  assert.deepEqual(pinRow(one, [], T0), { priceMinor: 9_000, priceMinorL: 0 });
  const back = [
    { priceMinor: 21_000, priceMinorL: 23_000, effectiveFrom: iso(T0 - 2 * DAY) },
    { priceMinor: null, priceMinorL: 0, effectiveFrom: iso(T0 - DAY) },
  ];
  assert.deepEqual(pinRow(two, back, T0), { priceMinor: 20_000, priceMinorL: 22_500 });
});

test("anı gelmemiş satır sabitlemeye girmez: bugünkü fiyat sabitlenir, planlı satır olduğu gibi kalır", () => {
  const base = { priceMinor: 20_000, priceMinorL: 0 };
  const rows = [{ priceMinor: 26_000, priceMinorL: 0, effectiveFrom: iso(T0 + DAY) }];
  assert.deepEqual(pinRow(base, rows, T0), { priceMinor: 20_000, priceMinorL: 0 });
  const pinned = withPin(base, rows, T0);
  assert.equal(branchPriceAt(base, pinned, T0 + 2 * DAY).priceMinor, 26_000);
});

test("önizleme: satılmayan ve seçenek kalemi yok, kendi fiyatı olan yok, ada göre; fiyat TL", () => {
  const list = pinCandidates(
    [
      { key: "b", name: "Çay", siteMenuId: "mnu-0002", base: { priceMinor: 5_000, priceMinorL: 7_500 }, rows: [], sold: true },
      { key: "a", name: "Americano", siteMenuId: "mnu-0001", base: { priceMinor: 15_000, priceMinorL: 0 }, rows: [], sold: true },
      { key: "x", name: "Satılmayan", siteMenuId: "mnu-0003", base: { priceMinor: 1_000, priceMinorL: 0 }, rows: [], sold: false },
      { key: "o", name: "Şurup", siteMenuId: OPTION_MENU_ITEM_IDS[0], base: { priceMinor: 1_000, priceMinorL: 0 }, rows: [], sold: true },
      { key: "k", name: "Kendi", siteMenuId: "mnu-0004", base: { priceMinor: 1_000, priceMinorL: 0 }, rows: [{ priceMinor: 1_200, priceMinorL: 0, effectiveFrom: iso(T0 - MIN) }], sold: true },
      { key: "p", name: "Bağsız", base: { priceMinor: 4_000, priceMinorL: 0 }, rows: [] },
    ],
    T0,
  );
  assert.deepEqual(
    list.map((c) => [c.key, c.price]),
    [
      ["a", { M: 150, L: 0 }],
      ["p", { M: 40, L: 0 }],
      ["b", { M: 50, L: 75 }],
    ],
  );
  assert.equal(pinCountText(2, 1), "3 kalem (1'i yalnız panelde)");
  assert.equal(pinCountText(4, 0), "4 kalem");
});

test("görülen fiyat kuruş kuruş karşılaştırılır: bu arada değişen kalem yazılmaz", () => {
  assert.equal(samePin({ M: 205, L: 225 }, { priceMinor: 20_500, priceMinorL: 22_500 }), true);
  assert.equal(samePin({ M: 205, L: 0 }, { priceMinor: 20_500, priceMinorL: 22_500 }), false);
  assert.equal(samePin({ M: 210, L: 225 }, { priceMinor: 20_500, priceMinorL: 22_500 }), false);
});

/** Geri almanın yazdığı satırla satırlar (`now` anında) */
function withUnpin(rows: BranchPriceRule[], pinAt: number, now: number): BranchPriceRule[] {
  const p = unpinPlan(rows, iso(pinAt), now);
  assert.equal(p.kind, "revert");
  return p.kind === "revert" ? [...rows, { ...p.row, effectiveFrom: iso(now) }] : rows;
}

test("geri alma tam: taban sonradan nasıl değişirse değişsin kalem sabitlemeden önceki gibi fiyatlanır", () => {
  const base = { priceMinor: 20_000, priceMinorL: 22_500 };
  const cases: BranchPriceRule[][] = [
    [],
    [{ priceMinor: 21_000, priceMinorL: 0, effectiveFrom: iso(T0 - DAY) }],
    [
      { priceMinor: 21_000, priceMinorL: 23_000, effectiveFrom: iso(T0 - 2 * DAY) },
      { priceMinor: null, priceMinorL: 0, effectiveFrom: iso(T0 - DAY) },
    ],
    [{ priceMinor: 26_000, priceMinorL: 0, effectiveFrom: iso(T0 + 3 * DAY) }],
  ];
  const undoAt = T0 + 10 * MIN;
  for (const rows of cases) {
    const pinned = withPin(base, rows, T0);
    const undone = withUnpin(pinned, T0, undoAt);
    for (const b of [base, { priceMinor: 25_000, priceMinorL: 28_000 }, { priceMinor: 18_000, priceMinorL: 0 }]) {
      for (const t of [undoAt, undoAt + DAY, undoAt + 5 * DAY]) {
        const want = branchPriceAt(b, rows, t);
        const got = branchPriceAt(b, undone, t);
        assert.equal(got.priceMinor, want.priceMinor, JSON.stringify({ rows, b, t }));
        assert.equal(got.priceMinorL, want.priceMinorL, JSON.stringify({ rows, b, t }));
      }
    }
  }
});

test("geri alma: sabitlemeden sonra fiyatı yazılan kaleme dokunulmaz; sabitleme satırı yoksa atlanır", () => {
  const base = { priceMinor: 20_000, priceMinorL: 0 };
  const pinned = withPin(base, [], T0);
  const changed = [...pinned, { priceMinor: 23_000, priceMinorL: 0, effectiveFrom: iso(T0 + MIN) }];
  assert.equal(unpinPlan(changed, iso(T0), T0 + 2 * MIN).kind, "skip");
  assert.equal(unpinPlan([], iso(T0), T0 + MIN).kind, "skip");
  // Geri alınmış kalem ikinci kez geri alınmaz (yeniden denemede atlanır)
  const undone = withUnpin(pinned, T0, T0 + MIN);
  assert.equal(unpinPlan(undone, iso(T0), T0 + 2 * MIN).kind, "skip");
});

test("rastgele kalemler: sabitleme hiçbir fiyatı değiştirmez, geri alma tam döner", () => {
  let seed = 7;
  const rnd = (n: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % n;
  };
  for (let k = 0; k < 500; k++) {
    const hasL = rnd(2) === 1;
    const base = { priceMinor: 1_000 + rnd(50) * 500, priceMinorL: hasL ? 30_000 + rnd(20) * 500 : 0 };
    const rows: BranchPriceRule[] = [];
    for (let j = rnd(4); j > 0; j--) {
      const off = (rnd(10) - 6) * DAY + rnd(1000) * MIN;
      if (rows.some((r) => Date.parse(r.effectiveFrom) === T0 + off) || off === 0) continue;
      const kind = rnd(3);
      rows.push({ priceMinor: kind === 0 ? null : 1_000 + rnd(80) * 500, priceMinorL: kind === 2 && hasL ? 40_000 + rnd(10) * 500 : 0, effectiveFrom: iso(T0 + off) });
    }
    const before = branchPriceAt(base, rows, T0);
    const pinned = withPin(base, rows, T0);
    const after = branchPriceAt(base, pinned, T0);
    assert.equal(after.priceMinor, before.priceMinor);
    assert.equal(after.priceMinorL, before.priceMinorL);
    if (pinned === rows) continue;
    // Sabitlenen kalem tabanın değişiminden etkilenmez (anı gelmemiş satır yoksa)
    const nextOwn = rows.some((r) => Date.parse(r.effectiveFrom) > T0 && Date.parse(r.effectiveFrom) <= T0 + MIN);
    const moved = { priceMinor: base.priceMinor + 700, priceMinorL: hasL ? base.priceMinorL + 900 : 0 };
    if (!nextOwn) {
      const p = branchPriceAt(moved, pinned, T0 + MIN);
      assert.equal(p.priceMinor, before.priceMinor);
      assert.equal(p.priceMinorL, before.priceMinorL);
    }
    // Geri alma (sabitlemeden sonra satır yürürlüğe girmeden): her tabanda sabitlemesiz satırlarla aynı fiyat
    const undoAt = T0 + 1_000;
    if (rows.some((r) => Date.parse(r.effectiveFrom) > T0 && Date.parse(r.effectiveFrom) <= undoAt)) continue;
    const undone = withUnpin(pinned, T0, undoAt);
    for (const b of [base, moved]) {
      for (const t of [undoAt, undoAt + 7 * DAY]) {
        const want = branchPriceAt(b, rows, t);
        const got = branchPriceAt(b, undone, t);
        assert.equal(got.priceMinor, want.priceMinor);
        assert.equal(got.priceMinorL, want.priceMinorL);
      }
    }
  }
});

test("son sabitlemenin kaydı okunur; bozuk kayıt geri alma önermez", () => {
  assert.deepEqual(parsePinRecord({ at: iso(T0), by: "Okan", siteIds: ["mnu-0001", 3], panelIds: [4, "x"] }), {
    at: iso(T0),
    by: "Okan",
    siteIds: ["mnu-0001"],
    panelIds: [4],
    undoneAt: null,
  });
  assert.equal(parsePinRecord(null), null);
  assert.equal(parsePinRecord({ at: "dün" }), null);
});
