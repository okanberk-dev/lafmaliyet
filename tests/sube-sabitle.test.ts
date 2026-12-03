// Bugünkü fiyatları şubeye sabitle (Fiyatlar › Şube fiyatı; docs/FIYATLAR.md › Sabitleme): tabanı izleyen kalemler
// bugünkü fiyatlarıyla şubenin kendi satırını alır. Sınananlar: sabitleme hiçbir kalemin fiyatını değiştirmez, Tuzla'nın
// (tabanın) fiyatı sonradan değişince sabitlenen şube değişmez, geri alma kalemi sabitlemeden önceki hâline tam döndürür
// (taban sonradan nasıl değişirse değişsin aynı fiyat), arada yazılan fiyata dokunulmaz; Tuzla'nın panele gelmemiş zamanlı
// fiyatı olan kalem beklemeye alınır; geri alınmamış sabitlemeler tek kayıtta birikir, geri alma hepsini tam döndürür
// (aynı kalem iki kez sabitlendiyse de). Saf (src/lib/prices/pin.ts).
// Çalıştırma: npx tsx --test tests/sube-sabitle.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { branchPriceAt, OPTION_MENU_ITEM_IDS, type BranchPriceRule } from "../src/lib/prices/branch";
import { homeAhead, mergePinRecord, parsePinRecord, pinCandidates, pinCountText, pinPlanList, pinRow, samePin, unpinPlan } from "../src/lib/prices/pin";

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

test("sabitlemenin kaydı okunur (önceki biçim dahil); bozuk kayıt geri alma önermez", () => {
  assert.deepEqual(parsePinRecord({ at: iso(T0), by: "Okan", siteIds: ["mnu-0001", 3], panelIds: [4, "x"] }), {
    at: iso(T0),
    by: "Okan",
    site: [{ id: "mnu-0001", ats: [iso(T0)] }],
    panel: [{ id: 4, ats: [iso(T0)] }],
    undoneAt: null,
  });
  assert.deepEqual(
    parsePinRecord({
      at: iso(T0),
      by: "Okan",
      site: [{ id: "mnu-0001", ats: [iso(T0 - DAY), "dün", iso(T0)], unsure: true }, { id: "mnu-0002", ats: [] }, { id: 5, ats: [iso(T0)] }],
      panel: [{ id: 4, ats: [iso(T0)] }, { id: "x", ats: [iso(T0)] }],
    }),
    { at: iso(T0), by: "Okan", site: [{ id: "mnu-0001", ats: [iso(T0 - DAY), iso(T0)], unsure: true }], panel: [{ id: 4, ats: [iso(T0)] }], undoneAt: null },
  );
  assert.equal(parsePinRecord(null), null);
  assert.equal(parsePinRecord({ at: "dün" }), null);
});

test("Tuzla'nın zamanlı fiyatı panele gelmemiş kalem beklemeye alınır (önizlenen eski taban şubeye yazılmaz)", () => {
  // Latte: panelin kopyasında taban 200; Tuzla'nın 05:00 satırı 220, site onu tabana işlediğini henüz bildirmedi
  const base = { priceMinor: 20_000, priceMinorL: 22_500 };
  const home = [{ priceMinor: 22_000, priceMinorL: 0, effectiveFrom: iso(T0 - 4 * 60 * MIN) }];
  assert.equal(homeAhead(base, home, T0), true);
  assert.equal(homeAhead(base, home, T0 - 5 * 60 * MIN), false, "satırın anı gelmeden taban geçerli");
  assert.equal(homeAhead(base, [], T0), false);
  // Satır tabanla aynı değerdeyse (ya da yalnız L'yi taban L'sinde bırakıyorsa) fark yok
  assert.equal(homeAhead(base, [{ priceMinor: 20_000, priceMinorL: 0, effectiveFrom: iso(T0 - MIN) }], T0), false);
  assert.equal(homeAhead(base, [{ priceMinor: 20_000, priceMinorL: 24_000, effectiveFrom: iso(T0 - MIN) }], T0), true, "yalnız L değişti");
  assert.equal(homeAhead({ priceMinor: 9_000, priceMinorL: 0 }, [{ priceMinor: 9_000, priceMinorL: 9_900, effectiveFrom: iso(T0 - MIN) }], T0), false, "tek boyda L yok");
  const list = pinPlanList(
    [
      { key: "latte", name: "Latte", siteMenuId: "mnu-0007", base, rows: [], sold: true, homeAhead: homeAhead(base, home, T0) },
      { key: "cay", name: "Çay", siteMenuId: "mnu-0002", base: { priceMinor: 5_000, priceMinorL: 0 }, rows: [], sold: true, homeAhead: false },
      { key: "kendi", name: "Kendi", siteMenuId: "mnu-0004", base, rows: [{ priceMinor: 21_000, priceMinorL: 23_000, effectiveFrom: iso(T0 - DAY) }], homeAhead: true },
    ],
    T0,
  );
  assert.deepEqual(
    list.candidates.map((c) => c.key),
    ["cay"],
  );
  assert.deepEqual(
    list.waiting.map((c) => c.key),
    ["latte"],
    "kendi fiyatı olan kalem beklemeye de girmez",
  );
  assert.deepEqual(
    pinCandidates([{ key: "latte", name: "Latte", base, rows: [], homeAhead: true }], T0),
    [],
  );
});

test("menüden kaldırılmış bağsız kalem (satılmıyor) sabitlenmez", () => {
  const list = pinCandidates(
    [
      { key: 1, name: "Menüde", base: { priceMinor: 4_000, priceMinorL: 0 }, rows: [], sold: true },
      { key: 2, name: "Kaldırılmış", base: { priceMinor: 4_000, priceMinorL: 0 }, rows: [], sold: false },
    ],
    T0,
  );
  assert.deepEqual(
    list.map((c) => c.key),
    [1],
  );
});

test("geri alınmamış kayıt varken yeni sabitleme kayda eklenir; geri alınmış kayıttan sonra yeni kayıt başlar", () => {
  const a1 = iso(T0);
  const a2 = iso(T0 + 10 * MIN);
  // 100 kalemden 70'i yazıldı (biri zaman aşımı: yazılmış olabilir), 30'u "Süre doldu"
  const first = mergePinRecord(null, {
    at: a1,
    by: "Okan",
    site: [
      ...Array.from({ length: 69 }, (_, i) => ({ id: `mnu-${i}` })),
      { id: "mnu-belirsiz", unsure: true },
    ],
    panel: [{ id: 7 }],
  });
  assert.equal(first.site.length + first.panel.length, 71);
  // Kalan 30 (ve belirsiz kalem yeniden) ikinci sabitlemede
  const second = mergePinRecord(first, { at: a2, by: "Ayşe", site: [...Array.from({ length: 30 }, (_, i) => ({ id: `mnu-${69 + i}` })), { id: "mnu-belirsiz" }], panel: [] });
  assert.equal(second.at, a2);
  assert.equal(second.by, "Ayşe");
  assert.equal(second.site.length, 100, "önceki 70 kalem de kayıtta");
  assert.deepEqual(second.panel, [{ id: 7, ats: [a1] }], "panel kalemi kayıtta kalır");
  assert.deepEqual(
    second.site.find((e) => e.id === "mnu-0"),
    { id: "mnu-0", ats: [a1] },
  );
  assert.deepEqual(
    second.site.find((e) => e.id === "mnu-belirsiz"),
    { id: "mnu-belirsiz", ats: [a1, a2], unsure: true },
  );
  assert.deepEqual(first.site.length, 70, "önceki kayıt değişmez");
  // Geri alınmış kayıttan sonra yeni kayıt
  const fresh = mergePinRecord({ ...second, undoneAt: iso(T0 + 20 * MIN) }, { at: iso(T0 + 30 * MIN), by: "Okan", site: [{ id: "mnu-1" }], panel: [] });
  assert.deepEqual(fresh, { at: iso(T0 + 30 * MIN), by: "Okan", site: [{ id: "mnu-1", ats: [iso(T0 + 30 * MIN)] }], panel: [], undoneAt: null });
  // Kayıt okunup yazılınca aynı kalır
  assert.deepEqual(parsePinRecord(JSON.parse(JSON.stringify(second))), second);
});

test("aynı kalem iki kez sabitlendiyse (ilki zaman aşımı) geri alma sabitlemeye değil, öncesine döner", () => {
  const base = { priceMinor: 20_000, priceMinorL: 22_500 };
  const a1 = T0;
  const a2 = T0 + 10 * MIN;
  const undoAt = T0 + 20 * MIN;
  const cases: BranchPriceRule[][] = [[], [{ priceMinor: 21_000, priceMinorL: 0, effectiveFrom: iso(T0 - DAY) }]];
  for (const rows of cases) {
    // İlk yazım sitede yapıldı ama panele gelmedi: ikinci sabitleme aynı değerle bir satır daha yazar
    const first = withPin(base, rows, a1);
    const both = [...first, { ...pinRow(base, rows, a1)!, effectiveFrom: iso(a2) }];
    const p = unpinPlan(both, [iso(a1), iso(a2)], undoAt);
    assert.equal(p.kind, "revert");
    const undone = p.kind === "revert" ? [...both, { ...p.row, effectiveFrom: iso(undoAt) }] : both;
    for (const b of [base, { priceMinor: 25_000, priceMinorL: 28_000 }]) {
      const want = branchPriceAt(b, rows, undoAt + DAY);
      const got = branchPriceAt(b, undone, undoAt + DAY);
      assert.deepEqual([got.priceMinor, got.priceMinorL], [want.priceMinor, want.priceMinorL], JSON.stringify(rows));
    }
    // Yalnız son anla geri alma (eski kayıt) ilk sabitlemeye dönerdi: kalem sabit kalırdı
    const old = unpinPlan(both, iso(a2), undoAt);
    assert.equal(old.kind === "revert" && old.row.priceMinor !== null, true);
  }
  // Sabitlemeler arasında "tabana dön" yazıldıysa geri alma onu korur (kalem tabanı izler)
  const mid = [...withPin(base, [], a1), { priceMinor: null, priceMinorL: 0, effectiveFrom: iso(a1 + MIN) }, { priceMinor: 20_000, priceMinorL: 22_500, effectiveFrom: iso(a2) }];
  assert.deepEqual(unpinPlan(mid, [iso(a1), iso(a2)], undoAt), { kind: "revert", row: { priceMinor: null, priceMinorL: 0 } });
  // Zaman aşımına uğrayan yazım sitede hiç yapılmadıysa satırı yok: atlanır
  assert.equal(unpinPlan([], [iso(a1)], undoAt).kind, "skip");
});

test("birikmiş kayıt: iki sabitlemenin kalemleri birlikte tam geri alınır", () => {
  const base = { priceMinor: 20_000, priceMinorL: 22_500 };
  const a1 = T0;
  const a2 = T0 + 10 * MIN;
  const undoAt = T0 + 20 * MIN;
  const items: Record<string, BranchPriceRule[]> = { a: [], b: [{ priceMinor: 21_000, priceMinorL: 0, effectiveFrom: iso(T0 - DAY) }], c: [] };
  // a ilk sabitlemede, b ve c ikincide (ilkinde "Süre doldu")
  const pinned: Record<string, BranchPriceRule[]> = { a: withPin(base, items.a, a1), b: withPin(base, items.b, a2), c: withPin(base, items.c, a2) };
  let record = mergePinRecord(null, { at: iso(a1), by: "Okan", site: [{ id: "a" }], panel: [] });
  record = mergePinRecord(record, { at: iso(a2), by: "Okan", site: [{ id: "b" }, { id: "c" }], panel: [] });
  for (const e of record.site) {
    const p = unpinPlan(pinned[e.id], e.ats, undoAt);
    assert.equal(p.kind, "revert", e.id);
    const undone = p.kind === "revert" ? [...pinned[e.id], { ...p.row, effectiveFrom: iso(undoAt) }] : pinned[e.id];
    const moved = { priceMinor: 26_000, priceMinorL: 29_000 };
    const want = branchPriceAt(moved, items[e.id], undoAt + DAY);
    const got = branchPriceAt(moved, undone, undoAt + DAY);
    assert.deepEqual([got.priceMinor, got.priceMinorL], [want.priceMinor, want.priceMinorL], e.id);
  }
});
