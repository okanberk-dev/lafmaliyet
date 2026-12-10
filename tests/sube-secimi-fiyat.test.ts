// Fiyatlar › Şube fiyatı, Eski fiyattan satılanlar ve Geçmiş'in şubesi (ŞUBE-SEÇ, 3 Ara 2026): sol menüde seçili şube
// açılır, Tuzla kendi adıyla listededir ("Tümü"de Tuzla; Marina'ya sessiz düşüş yok). Tuzla zamanlı fiyatı (site #337,
// `writes.homeBranchPrice`): duyuru yoksa Tuzla satırı reddedilir, varsa yazılır (tabana dönüş hariç); sitede tabana
// işlenmiş Tuzla satırı (`appliedAt`) hesaba girmez. Geçerlilik seçiminin varsayılanı Hemen (FİYAT-HEMEN).
// Çalıştırma: npx tsx --test tests/sube-secimi-fiyat.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { branchPriceAt, branchPriceTargets, branchViewList, HOME_BRANCH_ID, pickViewBranch, planBranchPrice, rowsOf } from "../src/lib/prices/branch";
import { parseBranchPriceAnswer, parseSiteMenuList, type SiteBranchPrice, type SiteMenuItem } from "../src/lib/site-menu/schema";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

const branches = [
  { id: "online", name: "Online", kind: "online", active: true },
  { id: "marina", name: "Marina", kind: "fiziksel", active: true },
  { id: "tuzla", name: "Tuzla", kind: "fiziksel", active: true },
  { id: "kapali", name: "Kapalı", kind: "fiziksel", active: false },
];

const item = (o: Partial<SiteMenuItem> = {}): SiteMenuItem => ({
  id: "mnu-0011",
  name: "Tea",
  categoryKey: "sicak",
  categoryLabel: "Sıcak",
  priceMinor: 7_500,
  priceMinorL: 10_000,
  isActive: true,
  sortOrder: 1,
  updatedAt: "2026-11-20T10:00:00.000Z",
  ...o,
});
const row = (o: Partial<SiteBranchPrice> = {}): SiteBranchPrice => ({
  id: "mnu-0011",
  branch: "tuzla",
  priceMinor: 8_000,
  priceMinorL: 0,
  effectiveFrom: "2026-12-04T02:00:00.000Z",
  createdAt: "2026-12-03T10:00:00.000Z",
  ...o,
});

test("ana şube Tuzla", () => assert.equal(HOME_BRANCH_ID, "tuzla"));

test("sekmelerin şube listesi: açık fiziksel şubeler, Tuzla başta; yazılabilen hedefler Tuzla'sız (duyuruyla Tuzla'lı)", () => {
  assert.deepEqual(
    branchViewList(branches).map((b) => b.id),
    ["tuzla", "marina"],
  );
  assert.deepEqual(
    branchPriceTargets(branches).map((b) => b.id),
    ["marina"],
  );
  assert.deepEqual(
    branchPriceTargets(branches, { home: true }).map((b) => b.id),
    ["marina", "tuzla"],
  );
});

test("pickViewBranch: seçili şube açılır; Tümü ve online kanalda Tuzla (Marina'ya sessiz düşüş yok)", () => {
  const view = branchViewList(branches);
  assert.equal(pickViewBranch(view, "tuzla")?.id, "tuzla");
  assert.equal(pickViewBranch(view, "marina")?.id, "marina");
  assert.equal(pickViewBranch(view, "tumu")?.id, "tuzla");
  assert.equal(pickViewBranch(view, "online")?.id, "tuzla");
  assert.equal(pickViewBranch(view, undefined)?.id, "tuzla");
  assert.equal(pickViewBranch([], "tuzla"), null);
  // Tuzla kapalıysa ilk açık şube
  assert.equal(pickViewBranch([{ id: "marina" }], "tumu")?.id, "marina");
});

test("okuma: writes.homeBranchPrice yalnız branchPrice ile birlikte; appliedAt yalnız doluysa saklanır", () => {
  const base = { version: 1, now: "2026-12-03T09:00:00.000Z", items: [item()] };
  const neu = parseSiteMenuList({ ...base, writes: { branchPrice: true, homeBranchPrice: true }, branchPrices: [row({ appliedAt: "2026-12-04T02:00:05.000Z" } as never), { ...row(), appliedAt: null }] });
  assert.equal(neu.writesHomeBranchPrice, true);
  assert.equal(neu.branchPrices?.[0].appliedAt, "2026-12-04T02:00:05.000Z");
  assert.equal("appliedAt" in (neu.branchPrices?.[1] ?? {}), false);
  // Eski site: duyuru yok
  assert.equal(parseSiteMenuList({ ...base, writes: { branchPrice: true } }).writesHomeBranchPrice, false);
  // Şube fiyatı duyurulmadan ana şube duyurusu sayılmaz
  assert.equal(parseSiteMenuList({ ...base, writes: { homeBranchPrice: true } }).writesHomeBranchPrice, false);
  // Bozuk appliedAt satırı düşürmez, alan yok sayılır
  const bad = parseBranchPriceAnswer({ branchPrices: [{ ...row(), appliedAt: 5 }] });
  assert.equal(bad.branchPrices?.length, 1);
  assert.equal("appliedAt" in (bad.branchPrices?.[0] ?? {}), false);
});

test("rowsOf: tabana işlenmiş Tuzla satırı hesaba girmez (sonradan elle yazılan taban onu ezer); Marina satırı etkilenmez", () => {
  const applied = row({ effectiveFrom: "2026-12-01T02:00:00.000Z", appliedAt: "2026-12-01T02:00:03.000Z" });
  const pending = row({ effectiveFrom: "2026-12-05T02:00:00.000Z", priceMinor: 9_000 });
  const marina = row({ branch: "marina", appliedAt: "2026-12-01T02:00:03.000Z" });
  const rows = [applied, pending, marina];
  assert.deepEqual(rowsOf(rows, "mnu-0011", "tuzla"), [pending]);
  assert.deepEqual(rowsOf(rows, "mnu-0011", "marina"), [marina]);
  // Elle yazılan taban (7 500) geçerli: işlenmiş satırın 8 000'i değil
  const now = Date.parse("2026-12-03T12:00:00.000Z");
  assert.equal(branchPriceAt(item(), rowsOf(rows, "mnu-0011", "tuzla"), now).priceMinor, 7_500);
  // Anı gelince bekleyen satır geçerli (site işleyene dek de okuyucular onu görür)
  assert.equal(branchPriceAt(item(), rowsOf(rows, "mnu-0011", "tuzla"), Date.parse("2026-12-05T03:00:00.000Z")).priceMinor, 9_000);
});

test("planBranchPrice: Tuzla duyurusuz reddedilir; duyuruyla ileri an satır olur, tabana dönüş reddedilir", () => {
  const AT = "2026-12-04T02:00:00.000Z";
  const refuse = (p: ReturnType<typeof planBranchPrice>) => (p.kind === "refuse" ? p.error : "");
  assert.match(refuse(planBranchPrice({ item: item(), rows: [], branch: "tuzla", effectiveFrom: AT, set: { M: 80 }, actor: "Selin" })), /Tuzla/);
  const p = planBranchPrice({ item: item(), rows: [], branch: "tuzla", effectiveFrom: AT, set: { M: 80 }, actor: "Selin", homeTimed: true });
  assert.equal(p.kind, "push");
  if (p.kind === "push") {
    assert.deepEqual(p.body.branchPrice, { priceMinor: 8_000, priceMinorL: 0, effectiveFrom: AT });
    assert.equal(p.body.branch, "tuzla");
    assert.deepEqual(p.after, { M: 80, L: 100 });
  }
  assert.match(refuse(planBranchPrice({ item: item(), rows: [row()], branch: "tuzla", effectiveFrom: AT, set: { base: true }, actor: "Selin", homeTimed: true })), /tabana dönülmez/);
  // Marina bugünkü gibi (homeTimed onu değiştirmez)
  assert.equal(planBranchPrice({ item: item(), rows: [], branch: "marina", effectiveFrom: AT, set: { M: 80 }, actor: "Selin" }).kind, "push");
});

test("kaynak: Geçerlilik'in varsayılanı Hemen; sekmeler seçili şubeyi okuma listesinden alır; Toplu değiştir'de Tuzla adıyla", () => {
  assert.match(read("src/app/panel/urunler/fiyatlar/effective-choice.tsx"), /useState<EffectiveMode>\("hemen"\)/);
  const data = read("src/server/data/branch-prices.ts");
  assert.match(data, /branches: branchViewList\(branches\)/);
  assert.match(data, /return pickViewBranch\(branches, wanted\)/);
  const bulk = read("src/app/panel/urunler/fiyatlar/bulk-editor.tsx");
  assert.doesNotMatch(bulk, /Tümü \(taban fiyat\)/);
  assert.match(bulk, /\{homeName\} \(ana şube · taban\)/);
  // Yazım kuralı: Toplu değiştir › Şube hâlâ Tuzla'sız (boş değer taban); tek kalem Tuzla'yı alır
  const actions = read("src/server/actions/prices.ts");
  assert.match(actions, /const branch = await branchOf\(data\.branch\);\n    await paraAcikOlmali\("\/panel\/urunler\/fiyatlar", branch\.id\);\n    const items = data\.items/);
  assert.match(actions, /branchOf\(data\.branch, \{ home: true \}\)/);
});
