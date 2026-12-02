// Sitenin kopyasının aynası (GEÇ-Marina-b ve c; tasarım docs/planlar/kasa-menu-panelden.md §2.2, §2.3 madde 5, §5.3;
// saf kurallar src/lib/menu/site-aynasi.ts), saf kurallar ve kaynaktan sabitlenenler:
// - şube fiyatı aynası: yeni, değişen ve aynı değer; panelin anı gelmemiş satırı ezilmez ve silinmez; aynı andaki
//   yürürlüğe girmiş panel satırı (bağlı kalemde okunmaz) sitenin satırına döner; sitenin listesinde artık olmayan satır
//   (iptal) anı geçmiş olsa da silinir, boş liste hiçbir şey silmez; ana şube (Tuzla) ve sitesiz şube yazılmaz; Tuzla ile
//   Marina ayrı; yazımın yanıtı yalnız kendi kalemini ve şubesini, kalemin bağlanması yalnız kendi kalemini değiştirir;
// - kopyanın farkı: yalnız kasaya giden alan (sitedeki kategori, sıra, kategori adı ve sitenin kategorileri) değişince;
// - kasanın geçiş raporu: ayna yokken Marina'nın fiyat farkı engeldir (panelKipiEngeli), ayna yazılınca kalkar;
// - kaynak: çekme aynayı ve işareti aynı işlemde, menü kilidi altında yazar; P4 taşıyıcısının sarmalı yerinde.
// Veritabanında (çekmenin kendisiyle): tests/site-aynasi-db.test.ts. Değerler uydurmadır.
// Çalıştırma: npx tsx --test tests/site-aynasi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { panelKipiEngeli, type SaklananGecisRaporu } from "../src/lib/menu/gecis-raporu";
import { branchMenu } from "../src/lib/menu/sale-items";
import { AYNA_ANA_SUBE, planSiteFiyatAynasi, siteAdi, siteKopyaFarki, type MevcutSubeFiyati } from "../src/lib/menu/site-aynasi";
import { branchPriceAt, rowsOf } from "../src/lib/prices/branch";
import type { SiteBranchPrice } from "../src/lib/site-menu/schema";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const NOW = new Date("2026-12-02T09:00:00.000Z");
const PAST = "2026-11-25T02:00:00.000Z";
const FUTURE = "2026-12-05T02:00:00.000Z";
const BOUND = [
  { saleItemId: 1, siteMenuId: "mnu-0001" },
  { saleItemId: 2, siteMenuId: "mnu-0002" },
];
const BRANCHES = ["marina", "tuzla"];
const row = (id: string, branch: string, priceMinor: number | null, priceMinorL: number, effectiveFrom: string): SiteBranchPrice => ({
  id,
  branch,
  priceMinor,
  priceMinorL,
  effectiveFrom,
  createdAt: "2026-11-20T10:00:00.000Z",
});
const have = (saleItemId: number, branchId: string, priceMinor: number | null, priceMinorL: number, effectiveFrom: string, source: "site" | "panel" = "site"): MevcutSubeFiyati => ({
  saleItemId,
  branchId,
  priceMinor,
  priceMinorL,
  effectiveFrom,
  source,
});
const plan = (siteRows: SiteBranchPrice[], existing: MevcutSubeFiyati[] = [], extra: Partial<Parameters<typeof planSiteFiyatAynasi>[0]> = {}) =>
  planSiteFiyatAynasi({ siteRows, bound: BOUND, branches: BRANCHES, existing, now: NOW, ...extra });

test("ayna: yeni satır eklenir, değişen güncellenir, aynı değer yazılmaz", () => {
  const site = [row("mnu-0001", "marina", 21_000, 23_000, PAST), row("mnu-0002", "marina", 9_000, 0, FUTURE)];
  // Panelde hiç satır yok: ikisi de eklenir, iki kalemin Marina'sı işaretlenir
  const fresh = plan(site);
  assert.deepEqual(
    fresh.ekle.map((r) => [r.saleItemId, r.branchId, r.priceMinor, r.priceMinorL, r.effectiveFrom, r.createdAt]),
    [
      [1, "marina", 21_000, 23_000, PAST, "2026-11-20T10:00:00.000Z"],
      [2, "marina", 9_000, 0, FUTURE, "2026-11-20T10:00:00.000Z"],
    ],
  );
  assert.deepEqual([fresh.guncelle, fresh.sil, fresh.paneleDokunulmadi], [[], [], 0]);
  assert.deepEqual(fresh.degisen, [
    { saleItemId: 1, branchIds: ["marina"] },
    { saleItemId: 2, branchIds: ["marina"] },
  ]);
  // Aynı değer (an başka biçimde yazılmış olsa da aynı an): hiçbir şey yazılmaz, işaret oynamaz
  const same = plan(site, [have(1, "marina", 21_000, 23_000, "2026-11-25T05:00:00+03:00"), have(2, "marina", 9_000, 0, FUTURE)]);
  assert.deepEqual([same.ekle, same.guncelle, same.sil, same.degisen], [[], [], [], []]);
  // Değeri değişen satır güncellenir; yalnız o kalem işaretlenir
  const changed = plan(site, [have(1, "marina", 20_500, 23_000, PAST), have(2, "marina", 9_000, 0, FUTURE)]);
  assert.deepEqual(changed.guncelle.map((r) => [r.saleItemId, r.priceMinor, r.priceMinorL]), [[1, 21_000, 23_000]]);
  assert.deepEqual([changed.ekle.length, changed.degisen], [0, [{ saleItemId: 1, branchIds: ["marina"] }]]);
  // "Taban fiyata dön" satırı (priceMinor null) da aynadır
  const toBase = plan([row("mnu-0001", "marina", null, 0, PAST)], [have(1, "marina", 21_000, 23_000, PAST)]);
  assert.deepEqual(toBase.guncelle.map((r) => [r.priceMinor, r.priceMinorL]), [[null, 0]]);
  // Aynı kalem, şube ve an iki kez gelirse sonuncusu
  assert.deepEqual(plan([row("mnu-0001", "marina", 1, 0, PAST), row("mnu-0001", "marina", 2, 0, PAST)]).ekle.map((r) => r.priceMinor), [2]);
});

test("ayna: panelin anı gelmemiş satırı ezilmez ve silinmez; sitenin listesinde olmayan satır anı geçmiş olsa da silinir", () => {
  // Aynı anda panelin satırı (ileri tarihli): sitenin satırı atlanır, sayısı döner, işaret oynamaz
  const clash = plan([row("mnu-0001", "marina", 21_000, 0, FUTURE)], [have(1, "marina", 19_000, 0, FUTURE, "panel")]);
  assert.deepEqual([clash.ekle, clash.guncelle, clash.devral, clash.sil, clash.paneleDokunulmadi, clash.degisen], [[], [], [], [], 1, []]);
  // Sitede olmayan panel satırı silinmez (ileri ya da geçmiş)
  const other = row("mnu-0002", "marina", 9_000, 0, PAST);
  const panelOnly = plan([other], [have(1, "marina", 19_000, 0, FUTURE, "panel"), have(1, "marina", 18_000, 0, PAST, "panel")]);
  assert.deepEqual([panelOnly.sil, panelOnly.degisen.filter((d) => d.saleItemId === 1)], [[], []]);
  // Sitenin listesi tamdır: listede olmayan sitenin satırı iptal edilmiştir; ileri olan da, anı arada geçmiş olan da silinir
  const gone = plan([other], [have(1, "marina", 21_000, 0, FUTURE), have(1, "marina", 20_000, 0, PAST)]);
  assert.deepEqual(gone.sil, [
    { saleItemId: 1, branchId: "marina", effectiveFrom: PAST },
    { saleItemId: 1, branchId: "marina", effectiveFrom: FUTURE },
  ]);
  assert.deepEqual(gone.degisen, [
    { saleItemId: 1, branchIds: ["marina"] },
    { saleItemId: 2, branchIds: ["marina"] },
  ]);
  // İncelemenin örneği: 3 Ara 05:00'in satırı 2 Ara 23:00'te sitede iptal edildi, sonraki çekme 3 Ara 06:00'da: silinir
  const cancelledAt = "2026-12-03T02:00:00.000Z";
  const late = plan([other], [have(1, "marina", 21_000, 0, cancelledAt)], { now: new Date("2026-12-03T03:00:00.000Z") });
  assert.deepEqual(late.sil, [{ saleItemId: 1, branchId: "marina", effectiveFrom: cancelledAt }]);
  // Boş liste (kapsamsız): sitenin veritabanı boş ya da yanlış olabilir, hiçbir şey silinmez
  const empty = plan([], [have(1, "marina", 21_000, 0, FUTURE), have(1, "marina", 20_000, 0, PAST)]);
  assert.deepEqual([empty.sil, empty.degisen], [[], []]);
});

test("ayna: aynı andaki yürürlüğe girmiş panel satırı (kalem bağsızken yazılmış) sitenin satırına döner", () => {
  // Kalem bağsızken Marina'ya 3 Ara 05:00'ten panel fiyatı yazıldı; sonra aynı anda satırı olan site kalemine bağlandı
  const at = "2026-12-03T02:00:00.000Z";
  const now = new Date("2026-12-04T09:00:00.000Z");
  const p = plan([row("mnu-0001", "marina", 21_000, 23_000, at)], [have(1, "marina", 19_000, 0, at, "panel")], { now });
  assert.deepEqual(p.devral.map((r) => [r.saleItemId, r.branchId, r.priceMinor, r.priceMinorL, r.effectiveFrom]), [[1, "marina", 21_000, 23_000, at]]);
  assert.deepEqual([p.ekle, p.guncelle, p.sil, p.paneleDokunulmadi], [[], [], [], 0]);
  assert.deepEqual(p.degisen, [{ saleItemId: 1, branchIds: ["marina"] }]);
  // Dönüştükten sonra sitenin satırıdır: aynı değer yeniden yazılmaz
  const again = plan([row("mnu-0001", "marina", 21_000, 23_000, at)], [have(1, "marina", 21_000, 23_000, at)], { now });
  assert.deepEqual([again.devral, again.guncelle, again.degisen], [[], [], []]);
});

test("ayna: Tuzla (ana şube) ve sitesiz şube yazılmaz; bağsız kalemin satırı yazılmaz; Tuzla ile Marina ayrı", () => {
  assert.equal(AYNA_ANA_SUBE, "tuzla");
  const site = [
    row("mnu-0001", "tuzla", 30_000, 0, PAST),
    row("mnu-0001", "kadikoy", 30_000, 0, PAST),
    row("mnu-0009", "marina", 30_000, 0, PAST),
    row("mnu-0001", "marina", 21_000, 0, PAST),
  ];
  // `branches` sitenin şubeleridir (kadikoy sitesiz: listede yok); Tuzla verilse de çıkarılır
  const p = plan(site, [have(1, "tuzla", 99_000, 0, FUTURE)]);
  assert.deepEqual(p.ekle.map((r) => [r.saleItemId, r.branchId]), [[1, "marina"]]);
  assert.deepEqual(p.sil, [], "Tuzla'nın satırına dokunulmaz");
  assert.deepEqual(p.degisen, [{ saleItemId: 1, branchIds: ["marina"] }], "yalnız Marina işaretlenir");
  // Sitesi olan şube yoksa hiçbir şey
  assert.deepEqual(plan(site, [], { branches: [] }).ekle, []);
});

test("ayna: yazımın yanıtı (scope) yalnız kendi kaleminin kendi şubesini değiştirir", () => {
  const site = [row("mnu-0001", "marina", 21_000, 0, PAST), row("mnu-0002", "marina", 9_000, 0, PAST), row("mnu-0001", "bostanci", 22_000, 0, PAST)];
  const existing = [have(2, "marina", 8_000, 0, FUTURE), have(1, "bostanci", 1_000, 0, FUTURE)];
  const p = plan(site, existing, { branches: ["marina", "bostanci"], scope: { siteMenuId: "mnu-0001", branch: "marina" } });
  assert.deepEqual(p.ekle.map((r) => [r.saleItemId, r.branchId]), [[1, "marina"]]);
  assert.deepEqual([p.guncelle, p.sil], [[], []], "öbür kalemin ve öbür şubenin satırları silinmez");
  // Kalemin bağlanması (şubesiz kapsam): yalnız o kalemin bütün site şubeleri; kapsamın listesi boş olsa da yetkilidir
  const bind = plan(site, existing, { branches: ["marina", "bostanci"], scope: { siteMenuId: "mnu-0001" } });
  assert.deepEqual(bind.ekle.map((r) => [r.saleItemId, r.branchId]), [
    [1, "bostanci"],
    [1, "marina"],
  ]);
  assert.deepEqual(bind.sil, [{ saleItemId: 1, branchId: "bostanci", effectiveFrom: FUTURE }], "kalemin listede olmayan satırı");
  assert.deepEqual(bind.degisen.map((d) => d.saleItemId), [1], "öbür kalem değişmez");
  const scopedEmpty = plan([], [have(1, "marina", 21_000, 0, FUTURE)], { scope: { siteMenuId: "mnu-0001" } });
  assert.deepEqual(scopedEmpty.sil.length, 1);
});

test("kopyanın farkı: yalnız kasaya giden alan değişince; değişmeyen kopya boş fark", () => {
  const it = (id: string, categoryKey: string, sortOrder: number, categoryLabel = "Kahve") => ({ id, categoryKey, categoryLabel, sortOrder });
  const cats = [
    { key: "kahve", label: "Kahve" },
    { key: "tatli", label: "Tatlı" },
  ];
  const before = { items: [it("mnu-0001", "kahve", 1), it("mnu-0002", "tatli", 2, "Tatlı"), it("mnu-0003", "kahve", 3)], categories: cats };
  assert.deepEqual(siteKopyaFarki(before, before), { kalem: [], kategori: [] });
  // Sıra ve kategori kalemin kendi alanı; yalnız kategori adı kategori düzeyi
  const moved = { items: [it("mnu-0001", "tatli", 1), it("mnu-0002", "tatli", 5, "Tatlı"), it("mnu-0003", "kahve", 3, "Kahveler")], categories: cats };
  assert.deepEqual(siteKopyaFarki(before, moved), { kalem: ["mnu-0001", "mnu-0002"], kategori: ["mnu-0003"] });
  // Sitenin kategorisinin adı ya da sırası: o kategorideki kalemler
  const renamed = { items: before.items, categories: [{ key: "kahve", label: "Kahveler" }, cats[1]] };
  assert.deepEqual(siteKopyaFarki(before, renamed), { kalem: [], kategori: ["mnu-0001", "mnu-0003"] });
  const reordered = { items: before.items, categories: [cats[1], cats[0]] };
  assert.deepEqual(siteKopyaFarki(before, reordered), { kalem: [], kategori: ["mnu-0001", "mnu-0002", "mnu-0003"] });
  // Kopyaya yeni giren kalem kendi alanıyla; kopyadan çıkan kalem burada yok (bağı kalkar, eşitleme işaretler)
  assert.deepEqual(siteKopyaFarki(before, { items: [...before.items.slice(1), it("mnu-0004", "kahve", 9)], categories: cats }), { kalem: ["mnu-0004"], kategori: [] });
  // Kasadaki ad: kırpılmış site adı; boş ad yok sayılır
  assert.deepEqual([siteAdi("  Latte "), siteAdi("   "), siteAdi(null), siteAdi("x".repeat(130))?.length], ["Latte", null, null, 120]);
});

/**
 * Kasanın "Panele geçişi dene" raporunun fiyat kısmı (kasa K4, docs/planlar/kasa-menu-panelden.md §5.3): `karma`daki kasa
 * siteden gelen ürünün fiyatını sitenin şube kuralıyla bilir (branchPriceAt; sitenin `priceAtBranch`'ı); panelin menü
 * ucunun fiyatıyla farklıysa satır "alan-farki" olur ve engeller
 */
function kasaRaporu(sube: string, kasa: { ad: string; siteMenuId: string; priceMinor: number; priceMinorL: number }[], panel: Map<string, { priceMinor: number; priceMinorL: number }>): SaklananGecisRaporu {
  const satirlar = kasa.flatMap((k) => {
    const p = panel.get(k.siteMenuId);
    if (p && p.priceMinor === k.priceMinor && p.priceMinorL === k.priceMinorL) return [];
    return [{ tur: "alan-farki", ad: k.ad, panelId: "1", siteMenuId: k.siteMenuId, detay: `kasada ${k.priceMinor}, panelde ${p?.priceMinor}`, engeller: true }];
  });
  const engelleyen = satirlar.length;
  return {
    version: 1,
    sube,
    isaret: "7.0",
    kaynak: "karma",
    kip: "karma",
    at: NOW.toISOString(),
    engelleyen,
    genel: [],
    sayilar: { eslesen: kasa.length - engelleyen, alanFarki: engelleyen, kasadaVar: 0, eskiSite: 0, paneldeVar: 0, cakisan: 0, yerel: 0, zatenPanel: 0 },
    satirlar,
    alindi: NOW.toISOString(),
  };
}

test("geçiş raporu: ayna yokken Marina'nın şube fiyatı farkı engeldir; ayna yazılınca kalkar (Tuzla etkilenmez)", () => {
  // Bağlı Latte: taban (Tuzla) 200 / 220 ₺; sitede Marina'nın satırı 210 / 230 ₺ (geçmiş an)
  const siteRows = [row("mnu-0001", "marina", 21_000, 23_000, PAST)];
  const base = { priceMinor: 20_000, priceMinorL: 22_000 };
  const item = { id: 1, name: "Latte", categoryId: 1, kdvRate: 10, isService: false, imageKey: null, siteMenuId: "mnu-0001", rev: 1, archivedAt: null };
  const products = [
    { id: 11, name: "Latte", size: "M" as const, siteMenuId: "mnu-0001", siteMenuSlot: "M" as const, saleItemId: 1, price: 200, active: true },
    { id: 12, name: "Latte", size: "L" as const, siteMenuId: "mnu-0001", siteMenuSlot: "L" as const, saleItemId: 1, price: 220, active: true },
  ];
  const branchRows = [{ saleItemId: 1, onMenu: true, customerMenu: true, sortOrder: null }];
  // Kasa (site eşitlemesi): şubenin fiyatı sitenin kuralıyla
  const kasaOf = (sube: string) => {
    const p = branchPriceAt(base, rowsOf(siteRows, "mnu-0001", sube), NOW.getTime());
    return [{ ad: "Latte", siteMenuId: "mnu-0001", priceMinor: p.priceMinor, priceMinorL: p.priceMinorL }];
  };
  // Panelin menü ucu: loadBranchMenu'nün saf çekirdeği; bağlı kalemde yalnız sitenin (aynanın) satırları okunur
  const panelOf = (prices: { saleItemId: number; priceMinor: number | null; priceMinorL: number; effectiveFrom: string }[]) => {
    const m = branchMenu({ items: [item], branchRows, prices, products, at: NOW });
    return new Map(m.items.map((i) => [i.siteMenuId!, { priceMinor: i.priceMinor, priceMinorL: i.priceMinorL }]));
  };
  // Ayna yok: panel Marina'ya tabanı (200) verir, kasa 210 bilir → engel
  const before = panelKipiEngeli({ mevcut: "karma", rapor: kasaRaporu("marina", kasaOf("marina"), panelOf([])), now: NOW });
  assert.match(before ?? "", /1 engel var/);
  // Ayna yazıldı (çekmenin planı): Marina'nın satırı
  const mirror = planSiteFiyatAynasi({ siteRows, bound: [{ saleItemId: 1, siteMenuId: "mnu-0001" }], branches: ["tuzla", "marina"], existing: [], now: NOW });
  const marinaRows = mirror.ekle.filter((r) => r.branchId === "marina").map((r) => ({ saleItemId: r.saleItemId, priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: r.effectiveFrom }));
  assert.equal(marinaRows.length, 1);
  assert.deepEqual([...panelOf(marinaRows).values()], [{ priceMinor: 21_000, priceMinorL: 23_000 }]);
  assert.equal(panelKipiEngeli({ mevcut: "karma", rapor: kasaRaporu("marina", kasaOf("marina"), panelOf(marinaRows)), now: NOW }), null, "fiyat farkı engeli kalkar");
  // Tuzla: satır almaz, taban zaten aynı (ayna öncesi ve sonrası engel yok)
  const tuzlaRows = mirror.ekle.filter((r) => r.branchId === "tuzla");
  assert.deepEqual(tuzlaRows, []);
  assert.equal(panelKipiEngeli({ mevcut: "karma", rapor: kasaRaporu("tuzla", kasaOf("tuzla"), panelOf([])), now: NOW }), null);
});

test("kaynak: çekme aynayı ve işareti kopyayla aynı işlemde, menü kilidi altında yazar; yazımın yanıtları da", () => {
  const sync = read("src/server/site-menu/sync.ts");
  const apply = sync.slice(sync.indexOf("export async function applySiteList"), sync.indexOf("export async function logApplied"));
  const order = [
    "await lockMenu(tx);",
    "await applyPlan(tx, plan, at);",
    "const previous = await readSiteSnapshot(tx);",
    "await writeSnapshot({ now: list.now, at: at.toISOString(), items }, tx);",
    "await mirrorSiteBranches(tx, items, at);",
    "await mirrorSiteNames(tx, items, at);",
    "await touchSiteCopy(tx, siteKopyaFarki({ items: previous.items, categories: cur.siteCategories }, { items, categories: list.categories }), at);",
    "await mirrorSiteBranchPrices(tx, list.branchPrices, at);",
    "await patchMenuState(",
  ];
  const at = order.map((x) => apply.indexOf(x));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `sıra: ${order.map((x, k) => `${x}@${at[k]}`).join(" → ")}`);
  // Eski site şube satırı göndermez: kopya da ayna da olduğu gibi kalır
  assert.match(apply, /if \(list\.branchPrices\) \{\s*await writeBranchPrices\([^;]*\);\s*await mirrorSiteBranchPrices\(tx, list\.branchPrices, at\);\s*\}/);
  // Yazımın yanıtı: şube fiyatı yalnız kendi kalemini ve şubesini, kalem yanıtı adını ve kategorisini
  const replaceRows = sync.slice(sync.indexOf("export async function replaceBranchRows"), sync.indexOf("export async function patchMenuState"));
  assert.match(replaceRows, /await mirrorSiteBranchPrices\(tx, next, new Date\(\), \{ siteMenuId: id, branch \}\);/);
  const replaceItem = sync.slice(sync.indexOf("export async function replaceSnapshotItem"), sync.indexOf("export async function notePing"));
  assert.ok(replaceItem.indexOf("if (!snapshot.at) return;") < replaceItem.indexOf("await mirrorSiteNames(tx, [item], at);"));
  assert.match(replaceItem, /await touchSiteCopy\(tx, siteKopyaFarki\(/);
  // Şube fiyatı yazımının kopya yazımı menü kilidi altında (src/server/prices/branch-write.ts › storeRows)
  const bw = read("src/server/prices/branch-write.ts");
  const store = bw.slice(bw.indexOf("async function storeRows"), bw.indexOf("async function refuse"));
  assert.ok(store.indexOf("await lockMenu(tx);") > 0 && store.indexOf("await lockMenu(tx);") < store.indexOf("await replaceBranchRows("));
  // P4: çekme işlemi taşıyıcının sarmalında (işaret işlem işlendikten sonra taşınır)
  assert.match(sync, /isaretleriIslemdenSonraTasi\(\(\) => getDb\(\)\.transaction\(\(tx\) => applySiteList\(tx, list, at, tryAt\)\)\)/);
  // Sunucu tarafı: panelin satırına yazılmaz (güncelleme ve silme yalnız `source = 'site'`), ekleme çakışmada yazmaz,
  // işaret yalnız üye şubede ve şubeye özgü (bumpBranchRevs); ad değişince touchSaleItems
  const sale = read("src/server/menu/sale-items.ts");
  const mirror = sale.slice(sale.indexOf("export async function mirrorSiteBranchPrices"), sale.indexOf("export async function mirrorSiteNames"));
  assert.match(mirror, /eq\(s\.saleItemBranchPrices\.source, source\)\);/);
  assert.match(mirror, /source: "site" \| "panel" = "site"\) =>/);
  // Sitenin satırı silinir (an koşulu yok: iptal edilmiş satır); panel satırı yalnız yürürlüğe girmişse sitenin satırına döner
  assert.match(mirror, /for \(const r of plan\.sil\) await tx\.delete\(s\.saleItemBranchPrices\)\.where\(pk\(r\)\);/);
  assert.match(mirror, /\.where\(and\(pk\(r, "panel"\), sql`\$\{s\.saleItemBranchPrices\.effectiveFrom\} <= \$\{at\.toISOString\(\)\}::timestamptz`\)\);/);
  // Kalemin bağlanması (syncSaleItems) kopyadaki satırlarını aynı işlemde aynalar: hem bağ alan hem açılan bağlı kalem
  const syncItems = sale.slice(sale.indexOf("export async function syncSaleItems"));
  assert.equal(syncItems.split("await mirrorBoundItemPrices(tx, ").length - 1, 2);
  assert.ok(syncItems.indexOf("await dropFuturePanelPrices(tx, target, now);") < syncItems.indexOf("await mirrorBoundItemPrices(tx, choice.siteMenuId, now);"));
  // Uygulanmayan (eski) liste sitenin kategorilerini yazmaz: kopyanın parçasıdır, işaretsiz yazılırsa fark kaybolurdu
  const syncMenu = sync.slice(sync.indexOf("export async function syncSiteMenu"));
  const notApplied = syncMenu.slice(syncMenu.indexOf("if (!applied) {"), syncMenu.indexOf("await logApplied(applied);"));
  assert.match(notApplied, /delete flags\.siteCategories;/);
  assert.match(mirror, /\.onConflictDoNothing\(\);/);
  assert.match(mirror, /await bumpBranchRevs\(tx, d\.saleItemId, d\.branchIds\.filter\(\(b\) => \(members\.get\(d\.saleItemId\) \?\? \[\]\)\.includes\(b\)\), at\);/);
  assert.match(mirror, /\.filter\(\(b\) => b !== AYNA_ANA_SUBE/);
  const names = sale.slice(sale.indexOf("export async function mirrorSiteNames"), sale.indexOf("export async function touchSiteCopy"));
  assert.match(names, /if \(!name \|\| name === b\.name\) continue;/);
  assert.match(names, /await touchSaleItems\(tx, changed, at\);/);
});
