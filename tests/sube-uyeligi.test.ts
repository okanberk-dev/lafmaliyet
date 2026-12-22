// P5 siteyle şube üyeliği, saf kurallar (tasarım docs/planlar/kasa-menu-panelden.md §8.1; sitenin docs/PANEL-MENU.md ›
// Kalemin şubeleri). Veritabanı ve sahte siteyle akış: tests/sube-uyeligi-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { customerMenuChoice } from "../src/lib/menu/branches";
import { buildCreateBody, createdNotice, faceText, siteCreateKasaNote, siteCreateLabel, siteFaceFor } from "../src/lib/site-menu/create";
import {
  branchesAfter,
  buildListedBody,
  extraCreateBranches,
  LISTED_UNSUPPORTED,
  listedFailureMessage,
  planListed,
  branchPriceLinkRefusal,
} from "../src/lib/site-menu/listed";
import { isStaleFailure, NOT_LISTED_VISIBILITY_ERROR, planPush, pushFailureMessage } from "../src/lib/site-menu/push";
import { parseSiteMenuAnswer, parseSiteMenuList } from "../src/lib/site-menu/schema";

const read = (p: string) => readFileSync(p, "utf8");

const raw = (o: Record<string, unknown> = {}) => ({
  id: "mnu-0100",
  name: "Latte",
  categoryKey: "espresso",
  categoryLabel: "Espresso bazlı",
  priceMinor: 18_500,
  priceMinorL: 20_500,
  isActive: true,
  sortOrder: 1,
  updatedAt: "2026-11-30T10:00:00.000Z",
  ...o,
});
const list = (items: unknown[], writes: Record<string, unknown> = { expect: true }) => ({ version: 1, now: "2026-11-30T10:00:01.000Z", items, writes });

test("okuma: listed, branches ve onMenu alınır; eski sitede alan yok ve kalem bayt bayt eski biçimde", () => {
  const old = parseSiteMenuList(list([raw()]));
  assert.deepEqual(Object.keys(old.items[0]).sort(), ["categoryKey", "categoryLabel", "id", "isActive", "name", "priceMinor", "priceMinorL", "sortOrder", "updatedAt"]);
  assert.equal(old.writesListed, false);
  assert.equal(old.writesCreateBranches, false);
  const now = parseSiteMenuList(list([raw({ listed: true, branches: ["tuzla", "marina"], onMenu: true })], { expect: true, listed: true, createBranches: true }));
  assert.deepEqual(now.items[0].branches, ["tuzla", "marina"]);
  assert.equal(now.items[0].listed, true);
  assert.equal(now.writesListed, true);
  assert.equal(now.writesCreateBranches, true);
  // Bozuk alan yok sayılır, liste yine kabul edilir
  const bad = parseSiteMenuList(list([raw({ listed: "evet", branches: ["Tuzla Şube"], onMenu: 1 })], { listed: "evet" }));
  assert.equal("listed" in bad.items[0], false);
  assert.equal("branches" in bad.items[0], false);
  assert.equal(bad.writesListed, false);
});

test("okuma: ana şubede listesiz kalem (Marina'ya özel) Tükendi sayılmaz, durumu sitenin menü bayrağı", () => {
  const [marina, draft, soldOut] = parseSiteMenuList(
    list([
      raw({ id: "mnu-0101", isActive: false, listed: false, onMenu: true, branches: ["marina"] }),
      raw({ id: "mnu-0102", isActive: false, listed: false, onMenu: false, branches: ["marina"] }),
      raw({ id: "mnu-0103", isActive: false, listed: true, onMenu: true, branches: ["tuzla", "marina"] }),
    ]),
  ).items;
  assert.equal(marina.isActive, true, "Marina'da satılıyor: panelde satışta");
  assert.equal(draft.isActive, false, "sitede taslak");
  assert.equal(soldOut.isActive, false, "ana şubede Tükendi bugünkü gibi");
  // Yazımın yanıtı da aynı kuralla
  assert.equal(parseSiteMenuAnswer({ item: raw({ isActive: false, listed: false, onMenu: true, branches: ["marina"] }) })?.isActive, true);
});

test("listed yazımı: gövde sözleşmedeki sırayla; bayrak, ana şube, kopya ve tek şubeli kalem kuralı", () => {
  assert.deepEqual(buildListedBody({ id: "mnu-0100", branch: "marina", listed: true, actor: "  Selin  ", expect: false }), {
    id: "mnu-0100",
    branch: "marina",
    listed: true,
    actor: "Selin",
    expect: { listed: false },
  });
  const names = { tuzla: "Tuzla", marina: "Marina" };
  const plan = (o: Partial<Parameters<typeof planListed>[0]> = {}) =>
    planListed({ item: { id: "mnu-0100", branches: ["tuzla"] }, branch: "marina", listed: true, homeBranch: "tuzla", writesListed: true, names, ...o });
  assert.deepEqual(plan(), { kind: "write", current: false });
  assert.deepEqual(plan({ listed: false }), { kind: "none" });
  assert.deepEqual(plan({ writesListed: false }), { kind: "refuse", error: LISTED_UNSUPPORTED });
  // P10: son şubeden çıkarılmaz (iki şubede satılan, kuralla çıkarılır: tests/urun-karti-menu.test.ts)
  assert.match((plan({ branch: "tuzla", listed: false }) as { error: string }).error, /^Ürün başka şubede satılmıyor; tamamen kaldırmak için "Menüden kaldır"ı kullanın\.$/);
  assert.equal(plan({ item: null }).kind, "refuse");
  assert.equal(plan({ item: { id: "mnu-0100" } }).kind, "refuse", "kopyada şube yok (eski)");
  // Marina'ya özel kalem (Marina tabanla satıyor) başka şubeye eklenmez: iki şube aynı tabana bağlanırdı (P10 fiyat bağı)
  const move = plan({ item: { id: "mnu-0100", branches: ["marina"] }, branch: "kadikoy" });
  assert.match((move as { error: string }).error, /^Önce Marina için kendi fiyatını girin \(Fiyatlar\), sonra kadikoy menüsüne ekleyin\.$/);
  assert.equal(plan({ item: { id: "mnu-0100", branches: ["marina"] }, branch: "kadikoy", ownPriced: ["marina"] }).kind, "write");
  // Ana şubeye bağlı tek şubeli kalemde (yalnız Tuzla) Marina eklenir
  assert.equal(plan({ item: { id: "mnu-0100", branches: ["tuzla"] } }).kind, "write");
  assert.deepEqual(branchesAfter(["tuzla"], "marina", true), ["tuzla", "marina"]);
  assert.deepEqual(branchesAfter(["tuzla", "marina"], "marina", false), ["tuzla"]);
});

test("listed hataları: stale, zaman aşımı, kalem yok, eski uç", () => {
  assert.match(listedFailureMessage({ kind: "http", status: 409, error: "stale" }, "Marina"), /^Bu ürünün Marina menüsündeki yeri sitede bu arada değişti/);
  assert.match(listedFailureMessage({ kind: "timeout" }, "Marina"), /8 saniyede yanıt vermedi; değişiklik sitede yapılmış olabilir/);
  assert.match(listedFailureMessage({ kind: "http", status: 404, error: "not_found" }, "Marina"), /kalem sitede yok/);
  assert.match(listedFailureMessage({ kind: "http", status: 404, error: null }, "Marina"), /laffogato\.net güncel değil/);
  assert.match(listedFailureMessage({ kind: "network" }, "Marina"), /Marina müşteri menüsü değişmedi/);
});

test("409 not_listed ve site_closed: kendi metni (bağlantıyı kaldır denmez), eylem sayfayı yeniler", () => {
  const consequence = "değişiklikler kaydedilmedi";
  const notListed = pushFailureMessage({ kind: "http", status: 409, error: "not_listed" }, consequence);
  assert.match(notListed, /ana şubenin \(web\) menüsünde değil/);
  assert.match(notListed, /değişiklikler kaydedilmedi\. Panel siteyi yeniden okuyor/);
  assert.doesNotMatch(notListed, /Bağlantıyı kaldır|L fiyatı/);
  const closed = pushFailureMessage({ kind: "http", status: 409, error: "site_closed" }, consequence);
  assert.match(closed, /menüden kaldırılmış/);
  assert.doesNotMatch(closed, /Bağlantıyı kaldır|L fiyatı/);
  // Site S4 (laffogato #317): kaldırılmış kalemi açma 409 `archived`; eski panel bunu single_size metnine düşürüp
  // "Bağlantıyı kaldır" diyordu (bağ koparılırsa geri koyma ve fiyat geçmişi kaybolur)
  const archived = pushFailureMessage({ kind: "http", status: 409, error: "archived" }, consequence);
  assert.match(archived, /menüden kaldırılmış \(Kaldırılanlar'da\)/);
  assert.match(archived, /Menüye geri koy/);
  assert.doesNotMatch(archived, /Bağlantıyı kaldır|L fiyatı/);
  // single_size bugünkü metniyle
  assert.match(pushFailureMessage({ kind: "http", status: 409, error: "single_size" }, consequence), /L fiyatı yok/);
  for (const error of ["stale", "not_listed", "site_closed", "archived"]) assert.ok(isStaleFailure(new Error("x", { cause: { kind: "http", status: 409, error } })), error);
  assert.equal(isStaleFailure(new Error("x", { cause: { kind: "http", status: 409, error: "single_size" } })), false);
  assert.equal(isStaleFailure(new Error("x", { cause: { kind: "http", status: 400, error: "not_listed" } })), false);
});

test("kalem açma: branches yalnız verilince gövdede; fazla şube ve otherBranchesClosed", () => {
  const base = { requestId: "7f9c2b1e-4d3a-4c5b-9e8f-0a1b2c3d4e5f", actor: "Selin", name: "Tatlı", categoryKey: "espresso", priceMinor: 100, priceMinorL: 0, taxRatePct: null, onMenu: true };
  assert.equal("branches" in buildCreateBody(base), false, "bugünkü gövde");
  assert.deepEqual(buildCreateBody({ ...base, branches: ["marina", "marina"] }).branches, ["marina"]);
  assert.deepEqual(extraCreateBranches(["marina"], { branches: ["marina"] }, true), []);
  assert.deepEqual(extraCreateBranches(["marina"], { branches: ["tuzla", "marina"] }, false), ["tuzla"]);
  assert.deepEqual(extraCreateBranches(["marina"], { branches: ["tuzla", "marina"] }, null), ["tuzla"], "bayrak yoksa şubelere bakılır");
  assert.equal(extraCreateBranches(["marina"], {}, false), null, "şubeler okunamadı ve site kapatamadığını söyledi");
  assert.deepEqual(extraCreateBranches(["marina"], {}, true), []);
});

test("Yeni ürün: site şubeyle açmayı duyurduysa yalnız Marina seçimi açılır ve yüzü Marina'nın", () => {
  const branches = [
    { id: "tuzla", name: "Tuzla", site: true },
    { id: "marina", name: "Marina", site: true },
    { id: "kadikoy", name: "Kadıköy", site: false },
  ];
  const choice = (selected: string[]) => customerMenuChoice({ selected, branches, homeBranch: "tuzla", createBranches: true });
  assert.deepEqual(choice(["marina"]), { kind: "available", siteBranches: ["marina"], face: { home: null, others: ["Marina"] } });
  assert.deepEqual(choice(["tuzla", "marina"]), { kind: "available", siteBranches: ["tuzla", "marina"], face: { home: "Tuzla", others: ["Marina"] } });
  assert.deepEqual(choice(["tuzla"]), { kind: "available", siteBranches: ["tuzla"], face: { home: "Tuzla", others: [] } });
  assert.deepEqual(choice(["kadikoy"]), { kind: "hidden" });
  // Metinler: yalnız Marina'da web yok; ana şube metni bugünkü gibi
  assert.equal(siteCreateLabel({ home: null, others: ["Marina"] }), "Müşteri menüsünde de göster (Marina: uygulama ve masa QR'ı; web menüsünde görünmez)");
  assert.equal(siteCreateLabel("Tuzla"), "Müşteri menüsünde de göster (Tuzla: web ve uygulama)");
  assert.equal(siteCreateLabel({ home: "Tuzla", others: [] }), siteCreateLabel("Tuzla"));
  assert.equal(siteCreateKasaNote("Tuzla"), "AsilPOS kasaları menüyü siteden aldığı için ürün Tuzla kasasına da gelir.");
  assert.equal(siteCreateKasaNote({ home: "Tuzla", others: ["Marina"] }), "AsilPOS kasaları menüyü siteden aldığı için ürün Tuzla ve Marina kasalarına da gelir.");
  assert.equal(faceText({ home: "Tuzla", others: ["Marina"] }), "Tuzla: web ve uygulama; Marina: uygulama ve masa QR'ı");
  assert.doesNotMatch(createdNotice("Tatlı", { onMenu: true, recovered: false, homeName: { home: null, others: ["Marina"] } }).description, /webde hemen/);
  assert.deepEqual(siteFaceFor(["marina"], [{ id: "tuzla", name: "Tuzla" }, { id: "marina", name: "Marina" }], "tuzla"), { home: null, others: ["Marina"] });
});

test("ana şubede listesiz kalem: panelin QR menüde göster / Menüde aktif'i siteye gitmez; fiyat gider; taslak menüye konur", () => {
  const link = { siteMenuId: "mnu-0101", slot: "M" as const };
  const marinaOnly = { priceMinor: 21_000, priceMinorL: 0, isActive: true, listed: false, onMenu: true };
  const row = { price: 210, active: true, showOnMenu: true };
  const hide = planPush({ link, before: row, after: { ...row, showOnMenu: false }, actor: "Selin", siteItem: marinaOnly, expect: true });
  assert.deepEqual(hide, { kind: "refuse", error: NOT_LISTED_VISIBILITY_ERROR });
  const price = planPush({ link, before: row, after: { ...row, price: 220 }, actor: "Selin", siteItem: marinaOnly, expect: true });
  assert.equal(price.kind, "push");
  const draft = { ...marinaOnly, isActive: false, onMenu: false };
  const reopen = planPush({ link, before: { ...row, showOnMenu: false }, after: row, actor: "Selin", siteItem: draft, expect: true });
  assert.equal(reopen.kind, "push", "taslak kalem menüye konur (şubesiz: listesiz Tuzla satırı açılmaz)");
  // Listeli kalem bugünkü gibi
  assert.equal(planPush({ link, before: row, after: { ...row, showOnMenu: false }, actor: "Selin", siteItem: { ...marinaOnly, listed: true }, expect: true }).kind, "push");
});

test("şube fiyatı yazımı fiyat bağı kuralıyla: kendi fiyatı hep yazılır; Tuzla satmazken iki şube tabanda buluşmaz", () => {
  const names = { tuzla: "Tuzla", marina: "Marina", kadikoy: "Kadıköy" };
  const base = { branch: "marina", homeBranch: "tuzla", names };
  // Marina'ya özel kalem: Marina'nın kendi fiyatını girmek serbest (Tuzla'ya eklemenin ön koşulu)
  assert.equal(branchPriceLinkRefusal({ branches: ["marina"] }, { ...base, ownPriced: [], ownsAfter: true }), null);
  // Tek başına tabana dönmek de serbest (kimseyle bağlanmaz)
  assert.equal(branchPriceLinkRefusal({ branches: ["marina"] }, { ...base, ownPriced: ["marina"], ownsAfter: false }), null);
  // Tuzla satarken öbür şube tabanı (Tuzla'nın fiyatını) izleyebilir
  assert.equal(branchPriceLinkRefusal({ branches: ["tuzla", "marina"] }, { ...base, ownPriced: [], ownsAfter: false }), null);
  // Tuzla satmazken Kadıköy tabanla satıyor: Marina tabana dönerse ikisi bağlanırdı
  assert.match(
    branchPriceLinkRefusal({ branches: ["marina", "kadikoy"] }, { ...base, ownPriced: ["marina"], ownsAfter: false }) ?? "",
    /^Kadıköy bu ürünü tabanla .* iki şubenin fiyatı birbirine bağlanır/,
  );
  assert.equal(branchPriceLinkRefusal({}, { ...base, ownPriced: [], ownsAfter: false }), null, "eski site");
  const write = read("src/server/prices/branch-write.ts");
  assert.doesNotMatch(write, /singleBranchPriceRefusal/);
  assert.match(write, /branchPriceLinkRefusal\(item, \{\n\s+branch: input\.branch,/);
  assert.match(write, /ownsAfter: ownsBranchPrice\(item, rowsAfter, when\)/);
});

test("ürün kartı ve eylem: anahtar yalnız bağlı kalemde ve bayrakla; eylem yalnız yöneticinin; önce site", () => {
  const card = read("src/app/panel/urunler/[id]/branches-card.tsx");
  assert.match(card, /onText="Müşteri menüsünde de göster"/);
  assert.match(card, /setProductCustomerMenu\(\{ productId: info\.productId, branchId: b\.id, listed \}\)/);
  const page = read("src/app/panel/urunler/[id]/page.tsx");
  assert.match(page, /listed: siteVisible && siteLinks\.configured && siteLinks\.state\.writesListed/);
  assert.match(page, /const switchable = customer !== null && b\.id !== customer\.home && hasFeature\(b, "site"\);/);
  const action = read("src/server/actions/sale-item-branches.ts");
  assert.match(action, /export async function setProductCustomerMenu[\s\S]*?const me = await requireAdmin\((?:"\w+")?\);[\s\S]*?await writeSiteListed\(me,/);
  const server = read("src/server/site-menu/listed.ts");
  // Panel yazımı sitenin kabulünden sonra (yanıt ya da 409'un şubeleri)
  assert.ok(server.indexOf("await postListed(secret, body, branchName)") < server.indexOf("await storeSiteBranches(siteMenuId, after)"), "önce site");
  // Panel görünen metninde iç ad geçmez
  for (const f of ["src/lib/site-menu/listed.ts", "src/app/panel/urunler/[id]/branches-card.tsx", "src/lib/menu/branches.ts"]) assert.doesNotMatch(read(f), /lafmaliyet|ladmin/i, f);
});
