// Tuzla'nın "Değiştir"i (PR #311 incelemesi, 3 Ara 2026): Tuzla'nın fiyatı tabandır; kendi fiyatı olmayan şubeler (Marina)
// de değişir. Etkilenen şubeler adıyla hesaplanır (kasanın Uzaktan ucuyla aynı kural, homeFollowers), pencere onay ister,
// sunucu onaysız yazmaz. Tuzla'nın satmadığı kalemde Değiştir yok. Eski fiyattan satılanlar'da tabana işlenmiş Tuzla
// satırı kendi anında (foldHomeRows) ve Tuzla'nın taban değişiklikleri (homeReportRows). Yedek kopya ham satırlardan.
// Çalıştırma: npx tsx --test tests/tuzla-fiyat-onayi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  baseAt,
  branchChangeReports,
  foldHomeRows,
  homeChangedSlots,
  homeFollowers,
  homeFollowersText,
  homeOthers,
  homePinnedNote,
  homePlannedNote,
  homeReportRows,
  siteSellsAt,
  storedRowsOf,
  type PriceSources,
} from "../src/lib/prices/branch";
import type { SiteBranchPrice } from "../src/lib/site-menu/schema";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

const branches = [
  { id: "tuzla", name: "Tuzla", kind: "fiziksel", active: true },
  { id: "marina", name: "Marina", kind: "fiziksel", active: true },
  { id: "online", name: "Online", kind: "online", active: true },
  { id: "kapali", name: "Kapalı", kind: "fiziksel", active: false },
];
const base = { priceMinor: 7_500, priceMinorL: 10_000 };
const item = { id: "mnu-0011", ...base, branches: ["tuzla", "marina", "kapali"] };
const row = (o: Partial<SiteBranchPrice> = {}): SiteBranchPrice => ({
  id: "mnu-0011",
  branch: "marina",
  priceMinor: 8_000,
  priceMinorL: 0,
  effectiveFrom: "2026-12-01T02:00:00.000Z",
  createdAt: "2026-11-30T10:00:00.000Z",
  ...o,
});
const NOW = Date.parse("2026-12-03T12:00:00.000Z");

test("siteSellsAt: branches listesi; arşivdeki kalem hiçbir yerde; eski site (branches yok) yalnız Tuzla", () => {
  assert.equal(siteSellsAt(item, "tuzla"), true);
  assert.equal(siteSellsAt({ branches: ["marina"] }, "tuzla"), false);
  assert.equal(siteSellsAt({ branches: ["tuzla"], archived: true }, "tuzla"), false);
  assert.equal(siteSellsAt({}, "tuzla"), true);
  assert.equal(siteSellsAt({}, "marina"), false);
});

test("homeOthers: kalemi satan açık, fiziksel, Tuzla dışı şubeler (kapalı ve satmayan yok)", () => {
  assert.deepEqual(
    homeOthers(item, [row()], branches).map((b) => b.id),
    ["marina"],
  );
  assert.deepEqual(homeOthers({ ...item, branches: ["tuzla"] }, [], branches), []);
});

test("homeChangedSlots: yalnız verilen ve farklı boy; tek boylu kalemde L yok", () => {
  assert.deepEqual(homeChangedSlots(base, { M: 80 }), ["M"]);
  assert.deepEqual(homeChangedSlots(base, { M: 75, L: 110 }), ["L"]);
  assert.deepEqual(homeChangedSlots({ priceMinor: 7_500, priceMinorL: 0 }, { L: 110 }), []);
  assert.deepEqual(homeChangedSlots(base, { base: true }), []);
});

test("homeFollowers: kendi fiyatı olmayan Marina değişir (yeni fiyatıyla); kendi fiyatlı değişmez; planlı tabana dönüş değişir", () => {
  const next = { priceMinor: 8_500, priceMinorL: 10_000 };
  const none = homeFollowers({ base, others: homeOthers(item, [], branches), slots: ["M"], at: NOW, next });
  assert.deepEqual(none, [{ id: "marina", name: "Marina", now: true, after: { M: 85, L: 100 } }]);
  const own = homeOthers(item, [row()], branches);
  assert.deepEqual(homeFollowers({ base, others: own, slots: ["M"], at: NOW, next }), []);
  // Marina'nın L'si 0 (taban L'yi izler): Tuzla'nın L'si değişince Marina'nın L'si de değişir
  assert.equal(homeFollowers({ base, others: own, slots: ["L"], at: NOW, next: { priceMinor: 7_500, priceMinorL: 11_000 } })[0]?.after.L, 110);
  // Planlı "tabana dön": şimdi kendi fiyatı var ama döndüğünde yeni tabanı alır
  const back = homeOthers(item, [row(), row({ priceMinor: null, effectiveFrom: "2026-12-10T02:00:00.000Z" })], branches);
  const f = homeFollowers({ base, others: back, slots: ["M"], at: NOW, next });
  assert.equal(f.length, 1);
  assert.equal(f[0].now, false);
  // Değişen boy yoksa kimse
  assert.deepEqual(homeFollowers({ base, others: homeOthers(item, [], branches), slots: [], at: NOW, next }), []);
  assert.match(homeFollowersText(none, "Tuzla"), /Marina şubesinde bu ürünün kendi fiyatı yok: Tuzla fiyatı değişirse Marina şubesinde de değişir/);
});

test("uyarılar: ileri anlı Tuzla satırında yalnız L değişirse M taşınır; Hemen'de planlı Tuzla satırı söylenir", () => {
  assert.match(homePinnedNote({ set: { L: 110 }, hemen: false, seedM: 75, when: "4 Aralık 05:00'ten" }) ?? "", /M fiyatını da 75/);
  assert.equal(homePinnedNote({ set: { L: 110 }, hemen: true, seedM: 75, when: "" }), null);
  assert.equal(homePinnedNote({ set: { M: 80, L: 110 }, hemen: false, seedM: 75, when: "" }), null);
  assert.match(homePlannedNote([{ priceMinor: 9_000, priceMinorL: 0, effectiveFrom: "2026-12-05T02:00:00.000Z" }], NOW) ?? "", /90/);
  assert.equal(homePlannedNote([{ priceMinor: 9_000, priceMinorL: 0, effectiveFrom: "2026-12-01T02:00:00.000Z" }], NOW), null);
});

test("storedRowsOf: işlenmiş Tuzla satırı yedek kopyada kalır (rowsOf onu düşürür)", () => {
  const applied = row({ branch: "tuzla", appliedAt: "2026-12-01T02:00:03.000Z" });
  const pending = row({ branch: "tuzla", effectiveFrom: "2026-12-05T02:00:00.000Z" });
  assert.deepEqual(storedRowsOf([applied, pending, row()], "mnu-0011", "tuzla"), [applied, pending]);
});

test("foldHomeRows: tabana işlenmiş Tuzla satırı kendi anında; panelin eşitleme anındaki aynı değişiklik düşer", () => {
  const t = Date.parse("2026-12-01T02:00:00.000Z");
  const sync = t + 3 * 3_600_000;
  const b: PriceSources["base"] = { M: { current: 80, changes: [{ at: sync, before: 75, after: 80 }] }, L: { current: 100, changes: [] } };
  const applied = row({ branch: "tuzla", priceMinor: 8_000, priceMinorL: 0, appliedAt: "2026-12-01T02:00:02.000Z" });
  const folded = foldHomeRows(b, [applied]);
  assert.deepEqual(folded.M.changes, [{ at: t, before: 75, after: 80 }]);
  // Satırın anı ile eşitleme arasında yeni fiyat
  assert.equal(baseAt(folded.M, t + 3_600_000), 80);
  assert.equal(baseAt(folded.M, t - 1), 75);
  // L 0: L değişmez
  assert.deepEqual(folded.L.changes, []);
  // İşlenmemiş satır ya da Marina satırı tabana girmez
  assert.equal(foldHomeRows(b, [row({ branch: "tuzla" }), row()]), b);
});

test("homeReportRows ve branchChangeReports: Tuzla'nın Hemen'le değişen tabanı raporda; işlenmiş satırla aynı an tek kez", () => {
  const t1 = Date.parse("2026-12-01T02:00:00.000Z");
  const t2 = Date.parse("2026-12-02T09:00:00.000Z");
  const b: PriceSources["base"] = {
    M: {
      current: 85,
      changes: [
        { at: t1, before: 75, after: 80 },
        { at: t2, before: 80, after: 85 },
      ],
    },
    L: { current: 100, changes: [] },
  };
  const applied = row({ branch: "tuzla", priceMinor: 8_000, appliedAt: "2026-12-01T02:00:02.000Z" });
  const rows = homeReportRows([applied, row()], new Map([["mnu-0011", b]]), Date.parse("2026-11-01T00:00:00.000Z"));
  assert.deepEqual(
    rows.map((r) => [r.branch, r.effectiveFrom]),
    [
      ["tuzla", "2026-12-01T02:00:00.000Z"],
      ["tuzla", "2026-12-02T09:00:00.000Z"],
    ],
  );
  const reports = branchChangeReports({ rows, sources: new Map([["mnu-0011", { base: b, rows: [] }]]), sales: [], now: NOW });
  assert.deepEqual(
    reports.map((r) => [r.effectiveFrom, r.slot, r.before, r.after]),
    [
      ["2026-12-02T09:00:00.000Z", "M", 80, 85],
      ["2026-12-01T02:00:00.000Z", "M", 75, 80],
    ],
  );
});

test("kaynak: sunucu Tuzla'da onaysız ve satmadığı kalemde yazmaz; Hemen sunucunun saati; yedek ham satırlardan; Uzaktan aynı kural", () => {
  const actions = read("src/server/actions/prices.ts");
  assert.match(actions, /if \(followers\.length && !input\.confirmed\) throw new UserError\(homeFollowersText/);
  assert.match(actions, /if \(!siteSellsAt\(item, HOME_BRANCH_ID\)\)/);
  assert.match(actions, /const effectiveFrom = data\.immediate \? serverNow\(\) : data\.effectiveFrom;/);
  assert.match(actions, /writeBranchPrice\(me, \{ siteMenuId: data\.siteMenuId, branch: branch\.id, effectiveFrom, set, expectFrom \}\)/);
  // Kısmi yazım: kayıt ve yenileme hatadan önce
  assert.match(actions, /yalnız bir boy; öteki yazılamadı[\s\S]{0,120}refresh\(\);\n\s+throw new UserError/);
  const write = read("src/server/prices/branch-write.ts");
  // Yazımın yedeği ham satırlardan (pushRow'a hep sitenin okumasının ham satırları gider; sabitleme de aynı yoldan)
  assert.match(write, /\.\.\.storedRowsOf\(input\.allRows, item\.id, input\.branch\)/);
  // Şube fiyatı yazımı pushRow'a kopyanın ham satırlarını verir; sabitleme writeBranchRowOf üzerinden aynı ham satırlarla,
  // writeBranchRowOf da pushRow'a çağıranın verdiği ham satırları (bağlanırken taşıma: sitenin imzalı listesinin satırları)
  assert.equal([...write.matchAll(/await pushRow\(secret, \{[^}]*allRows: prices\.rows,/g)].length, 1);
  assert.match(write, /await writeBranchRowOf\(actor, \{ item, allRows: prices\.rows,/);
  assert.equal([...write.matchAll(/await pushRow\(secret, \{[^}]*allRows: input\.allRows,/g)].length, 1);
  // Hazır satır Tuzla'ya hiç yazılmaz (sabitleme ve bağlanırken taşıma): iki girişte de ret
  assert.equal([...write.matchAll(/if \(input\.branch === HOME_BRANCH_ID\) throw new UserError\("Tuzla'nın fiyatı tabanın kendisidir; sabitlenmez"\);/g)].length, 2);
  const carry = read("src/server/site-menu/link-prices.ts");
  assert.match(carry, /const allRows = list\.branchPrices \?\? \[\];/);
  assert.match(carry, /writeBranchRowOf\(carryUndoActor\(user\.name\), \{ item, allRows: fresh\.branchPrices,/);
  assert.match(carry, /b\.id === home\) continue;/);
  assert.match(write, /storedRowsOf\(prices\.rows, input\.siteMenuId, input\.branch\)\.filter/);
  // Uzaktan aynı kural: etkilenen şubeler aynı işlevlerle (PR-P1: sabitlemeden önce ve sonra aynı okuma, tabaniIzleyenler)
  const uzaktan = read("src/server/asilpos/uzaktan-fiyat.ts");
  assert.match(uzaktan, /const others = homeOthers\(item, prices\.rows, branches\);\s+return \{ others, followers: homeFollowers\(\{ base: k\.base, others, slots, at: t, next \}\) \};/);
  const dialog = read("src/app/panel/urunler/fiyatlar/branch-prices.tsx");
  assert.match(dialog, /canWrite && \(i\.sold \|\| !home\)/);
  assert.match(dialog, /followersOk: followers\.length > 0 && followersOk/);
  assert.match(read("src/server/actions/sale-item-branches.ts"), /d\.immediate \?/);
  assert.match(read("src/app/panel/urunler/fiyatlar/bulk-editor.tsx"), /immediate: at\.hemen/);
});
