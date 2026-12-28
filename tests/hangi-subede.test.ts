// "Hangi şubede satılacak" (Ş-E4; tasarım docs/planlar/kasa-menu-panelden.md §2.4, §2.5, §8.1, P3): saf kurallar
// (src/lib/menu/branches.ts) ve kaynaktan sabitlenen kurallar:
// - yeni ürünün şubeleri: "Tümü"de seçim zorunlu, varsayılan seçili şube, eski istemci bugünkü gibi;
// - Ürünler listesinin şube kapsamı: şube seçiliyken o şubenin menüsü ve Şubesiz ürünler (hiçbir ürün kaybolmaz);
//   "Şubesiz" süzgeci yalnız yöneticiye;
// - "Müşteri menüsünde de göster": yalnız sitenin ana şubesi seçiliyken; ana şube dışındaki site şubesinde kapalı ve
//   nedeni yazılı;
// - bağsız kalemin şube fiyatı: 0 ya da eksi reddedilir, her şube (Tuzla dahil) satır alır, an aralığı;
// - kasaya giden rev = kalemin rev'i + şubenin satırının rev'i (şubeye özgü yazım öbür şubenin yanıtını değiştirmez);
// - kilit sırası: yeni ürün açan her yol önce menü kilidini, sonra yeni ürün önerisinin kilidini alır;
// - göç 0107 yalnız ekler; görünen metinde eski adlar yok.
// Veritabanındaki davranış (menü ucu, işaret, yazımlar, eşzamanlılık): tests/hangi-subede-db.test.ts.
// Çalıştırma: npx tsx --test tests/hangi-subede.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  BOUND_BRANCHES_TEXT,
  canFilterUnassigned,
  customerMenuChoice,
  defaultNewProductBranches,
  inBranchList,
  isUnassigned,
  karmaLinkBlockedText,
  menuBranchIds,
  NEW_PRODUCT_BRANCHES_REQUIRED,
  planPanelBranchPrice,
  productListScope,
  resolveNewProductBranches,
  UNASSIGNED_LABEL,
} from "../src/lib/menu/branches";
import { branchMenu } from "../src/lib/menu/sale-items";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

const SELLING = [{ id: "tuzla" }, { id: "marina" }, { id: "kadikoy" }];

test("yeni ürünün şubeleri: Tümü'de seçim zorunlu; varsayılan seçili şube; bilinmeyen şube reddedilir; eski istemci bugünkü gibi", () => {
  assert.deepEqual(defaultNewProductBranches("hepsi", SELLING), [], "Tümü'de boş");
  assert.deepEqual(defaultNewProductBranches("marina", SELLING), ["marina"]);
  assert.deepEqual(defaultNewProductBranches("online", SELLING), [], "satılamayan şube (online kanal) seçili değil");
  assert.deepEqual(resolveNewProductBranches([], "hepsi", SELLING), { ok: false, error: NEW_PRODUCT_BRANCHES_REQUIRED });
  assert.deepEqual(resolveNewProductBranches([], "marina", SELLING), { ok: false, error: NEW_PRODUCT_BRANCHES_REQUIRED }, "boş liste her yerde reddedilir");
  assert.deepEqual(resolveNewProductBranches(["marina", "tuzla", "marina"], "hepsi", SELLING), { ok: true, branches: ["tuzla", "marina"] }, "tekil, şube sırasıyla");
  assert.equal(resolveNewProductBranches(["online"], "hepsi", SELLING).ok, false);
  assert.equal(resolveNewProductBranches(["yok"], "tuzla", SELLING).ok, false);
  // Alanı göndermeyen eski istemci: seçili şubeyle; "Tümü"de şubesiz (bugünkü davranış, reddedilmez)
  assert.deepEqual(resolveNewProductBranches(undefined, "marina", SELLING), { ok: true, branches: ["marina"] });
  assert.deepEqual(resolveNewProductBranches(null, "hepsi", SELLING), { ok: true, branches: [] });
});

test("Ürünler listesi şube kapsamlı: şubenin menüsü ve Şubesiz ürünler; Tümü'de hepsi; Şubesiz süzgeci yalnız yöneticiye", () => {
  // Bağlı kalem (geri doldurma iki site şubesine üye yaptı)
  const tuzlaMarina = { bound: true, branches: [{ branchId: "tuzla", onMenu: true, customerMenu: true }, { branchId: "marina", onMenu: true, customerMenu: true }] };
  const marinaOnly = { bound: false, branches: [{ branchId: "marina", onMenu: true, customerMenu: false }] };
  const removed = { bound: false, branches: [{ branchId: "marina", onMenu: false, customerMenu: false }] };
  const none = { bound: false, branches: [] };
  const BRANCHES = [
    { id: "tuzla", kind: "fiziksel", active: true, site: true },
    { id: "marina", kind: "fiziksel", active: true, site: true },
    { id: "online", kind: "online", active: true, site: false },
    { id: "kadikoy", kind: "fiziksel", active: true, site: false },
    { id: "eski", kind: "fiziksel", active: false, site: false },
  ];
  const scope = (id: string) => productListScope(id, BRANCHES);
  assert.deepEqual(menuBranchIds(tuzlaMarina), ["tuzla", "marina"]);
  assert.deepEqual([isUnassigned(none), isUnassigned(removed), isUnassigned(marinaOnly)], [true, true, false], "menüden kaldırılan satır şube sayılmaz");
  for (const m of [tuzlaMarina, marinaOnly, removed, none]) assert.equal(inBranchList(m, scope("hepsi")), true, "Tümü'de hepsi");
  assert.equal(inBranchList(marinaOnly, scope("tuzla")), false, "öbür şubenin ürünü görünmez");
  assert.equal(inBranchList(marinaOnly, scope("marina")), true);
  // Geçişte hiçbir ürün kaybolmaz: hiçbir şubeye üye olmayan (geri doldurmanın bağsız ürünü) her şubede Şubesiz etiketiyle
  assert.equal(inBranchList(none, scope("tuzla")), true);
  assert.equal(inBranchList(none, scope("marina")), true);
  assert.equal(inBranchList(removed, scope("tuzla")), true, "her şubeden kaldırılan da Şubesiz");
  // Online kanal (kasası ve menüsü yok; satışı siteye bağlı ürünlerin kendisi) ve bilinmeyen / kapalı şube süzmez
  for (const id of ["online", "yok", "eski"]) {
    assert.deepEqual(scope(id), { kind: "all" }, id);
    for (const m of [tuzlaMarina, marinaOnly, removed, none]) assert.equal(inBranchList(m, scope(id)), true, `${id}: hepsi`);
  }
  // Sitesiz fiziksel şube: siteye bağlı ürünler de görünür (şubeleri sitenin durumunu izler, sitede şube bilgisi yok);
  // öbür şubenin bağsız ürünü görünmez
  assert.deepEqual(scope("kadikoy"), { kind: "branch", id: "kadikoy", site: false });
  assert.equal(inBranchList(tuzlaMarina, scope("kadikoy")), true);
  assert.equal(inBranchList(marinaOnly, scope("kadikoy")), false);
  assert.equal(inBranchList(none, scope("kadikoy")), true);
  assert.equal(UNASSIGNED_LABEL, "Şubesiz");
  assert.equal(canFilterUnassigned("admin"), true);
  for (const role of ["manager", "staff", "accountant", null, undefined]) assert.equal(canFilterUnassigned(role), false, String(role));
  // Liste sayfası kuralı aynı işlevle uygular, süzgeci yalnız yöneticiye verir; şube sütunu süzülmeyen kapsamda
  const page = read("src/app/panel/urunler/page.tsx");
  assert.match(page, /const listScope = productListScope\(scope, branchList\.map\(\(b\) => \(\{ id: b\.id, kind: b\.kind, active: b\.active, site: hasFeature\(b, "site"\) \}\)\)\);/);
  assert.match(page, /const rows = allRows\.filter\(\(r\) => inBranchList\(memberships\.get\(r\.id\) \?\? NO_ITEM, listScope\)\);/);
  assert.match(page, /branchColumn=\{listScope\.kind === "all"\}/);
  assert.match(page, /unassignedFilter=\{canFilterUnassigned\(me\.role\)\}/);
  const table = read("src/app/panel/urunler/products-table.tsx");
  assert.match(table, /const onlyUnassigned = unassignedFilter && subesiz === "1";/);
  assert.match(table, /\(!onlyUnassigned \|\| r\.branches\?\.unassigned === true\)/);
});

test("Müşteri menüsünde de göster (eski site): ana şube seçiliyse açılır; yalnız Marina seçiliyse kapalı ve nedeni yazılı; site şubesi yoksa yok", () => {
  const branches = [
    { id: "tuzla", name: "Tuzla", site: true },
    { id: "marina", name: "Marina", site: true },
    { id: "kadikoy", name: "Kadıköy", site: false },
  ];
  const choice = (selected: string[], homeBranch: string | null = "tuzla") => customerMenuChoice({ selected, branches, homeBranch });
  const tuzlaOnly = { kind: "available", siteBranches: ["tuzla"], face: { home: "Tuzla", others: [] } };
  assert.deepEqual(choice(["tuzla"]), tuzlaOnly);
  // Eski site kalemi yalnız ana şubede açar: Marina seçilse de sitede yalnız Tuzla
  assert.deepEqual(choice(["tuzla", "marina"]), tuzlaOnly);
  assert.deepEqual(choice(["kadikoy"]), { kind: "hidden" });
  assert.deepEqual(choice([]), { kind: "hidden" });
  const blocked = choice(["marina", "kadikoy"]);
  assert.equal(blocked.kind, "blocked");
  assert.match(blocked.kind === "blocked" ? blocked.reason : "", /^Marina için müşteri menüsüne .* laffogato\.net'in güncel olması gerekiyor/);
  assert.equal(choice(["tuzla"], null).kind, "blocked", "ana şubeyi duyurmayan site");
  // Pencere: seçim zorunlu, seçenek yalnız açılabiliyorken; sunucu ana şube seçilmediyse reddeder
  const dialog = read("src/app/panel/urunler/new-product.tsx");
  assert.match(dialog, /if \(branches && !selected\.length\) \{\s*setBranchError\(NEW_PRODUCT_BRANCHES_REQUIRED\);/);
  assert.match(dialog, /label="Müşteri menüsünde de göster"/);
  assert.match(dialog, /\{choice\?\.kind === "blocked" \? <p className="text-xs leading-5 text-ink-mute">\{choice\.reason\}<\/p> : null\}/);
  const create = read("src/server/site-menu/create.ts");
  assert.match(create, /\} else if \(branches \? !branches\.includes\(home\.id\) : !siteScopeAllowed\(scope, home\.id\)\) \{\s*throw new UserError\(otherBranchMessage\(home\.name\)\);/);
});

test("bağsız kalemin şube fiyatı: 0 ve eksi reddedilir; Tuzla dahil her şube; değişmeyen boy kendi değerinde; an aralığı", () => {
  const now = new Date("2026-12-01T09:00:00Z");
  const base = { priceMinor: 20000, priceMinorL: 22000 };
  const at = "2026-12-02T02:00:00.000Z";
  const plan = (set: Parameters<typeof planPanelBranchPrice>[0]["set"], rows: Parameters<typeof planPanelBranchPrice>[0]["rows"] = [], effectiveFrom = at) =>
    planPanelBranchPrice({ base, rows, effectiveFrom, set, now });
  for (const v of [0, -5, 0.004]) assert.deepEqual(plan({ M: v }), { kind: "refuse", error: "Şube fiyatı 0 ya da eksi olamaz" }, String(v));
  assert.equal(plan({ M: 2_000_000 }).kind, "refuse", "tavan üstü");
  assert.deepEqual(plan({ M: 210 }), { kind: "write", row: { priceMinor: 21000, priceMinorL: 0, effectiveFrom: at }, before: { M: 200, L: 220 }, after: { M: 210, L: 220 } }, "L taban L'yi izler");
  assert.deepEqual(plan({ L: 240 }), { kind: "write", row: { priceMinor: 20000, priceMinorL: 24000, effectiveFrom: at }, before: { M: 200, L: 220 }, after: { M: 200, L: 240 } }, "yalnız L: M o anki fiyatında sabitlenir");
  assert.deepEqual(plan({ M: 200 }), { kind: "none" }, "o andaki fiyat zaten bu");
  assert.deepEqual(plan({}), { kind: "none" });
  const own = [{ priceMinor: 21000, priceMinorL: 23000, effectiveFrom: "2026-11-20T02:00:00.000Z" }];
  assert.deepEqual(plan({ M: 215 }, own), { kind: "write", row: { priceMinor: 21500, priceMinorL: 23000, effectiveFrom: at }, before: { M: 210, L: 230 }, after: { M: 215, L: 230 } }, "kendi L'si korunur");
  assert.deepEqual(plan({ base: true }, own), { kind: "write", row: { priceMinor: null, priceMinorL: 0, effectiveFrom: at }, before: { M: 210, L: 230 }, after: { M: 200, L: 220 } });
  // Tek boylu kaleme L yok
  assert.equal(planPanelBranchPrice({ base: { priceMinor: 5000, priceMinorL: 0 }, rows: [], effectiveFrom: at, set: { L: 60 }, now }).kind, "refuse");
  // An: 5 dakikadan eski ya da 90 günden ileri değil
  assert.equal(plan({ M: 210 }, [], "2026-12-01T08:50:00Z").kind, "refuse");
  assert.equal(plan({ M: 210 }, [], "2026-12-01T08:57:00Z").kind, "write", "saat farkı payı");
  assert.equal(plan({ M: 210 }, [], "2027-03-15T02:00:00Z").kind, "refuse");
  assert.equal(plan({ M: 210 }, [], "bozuk").kind, "refuse");
  // Sitenin kuralındaki gibi ana şube reddi yok: bağsız kalemde Tuzla da kendi fiyatını alır (şube bilgisi plana girmez)
  assert.doesNotMatch(read("src/lib/menu/branches.ts").slice(read("src/lib/menu/branches.ts").indexOf("export function planPanelBranchPrice")), /HOME_BRANCH_ID|tuzla/);
});

test("kasaya giden rev: kalemin rev'i + şubenin satırının rev'i; satırda rev yoksa (eski kayıt) kalemin rev'i", () => {
  const item = { id: 7, name: "Mocha", categoryId: 1, kdvRate: null, isService: false, imageKey: null, siteMenuId: null, rev: 3, archivedAt: null, updatedAt: null };
  const products = [{ id: 70, name: "Mocha", size: "M" as const, siteMenuId: null, saleItemId: 7, price: 200, active: true }];
  const at = new Date("2026-12-01T09:00:00Z");
  const one = (rev?: number) => branchMenu({ items: [item], branchRows: [{ saleItemId: 7, onMenu: true, customerMenu: false, sortOrder: null, ...(rev === undefined ? {} : { rev }) }], prices: [], products, at }).items[0].rev;
  assert.deepEqual([one(), one(0), one(2)], [3, 3, 5]);
  // Şubeye özgü yazımlar kalemin rev'ine ve updated_at'ine dokunmaz, yalnız o şubenin satırına ve sayacına
  const sale = read("src/server/menu/sale-items.ts");
  const bump = sale.slice(sale.indexOf("export async function bumpBranchRevs"), sale.indexOf("/** Kalem: adı, site bağı ve arşivi"));
  assert.match(bump, /\.update\(s\.saleItemBranches\)\s*\.set\(\{ rev: sql`\$\{s\.saleItemBranches\.rev\} \+ 1`, updatedAt: at \}\)/);
  assert.match(bump, /await touchBranchMenu\(tx, ids, at\);/);
  assert.doesNotMatch(bump, /sale_items|s\.saleItems\b/);
  const writes = sale.slice(sale.indexOf("async function itemForBranchWrite"), sale.indexOf("// ---------------------------------------------------------------- Ekranların okuması"));
  assert.doesNotMatch(writes, /touchSaleItems\(|update sale_items|\.update\(s\.saleItems\)/, "şubeye özgü yazım kalemin rev'ini artırmaz");
  assert.match(writes, /if \(item\.siteMenuId !== null\) throw new UserError\(BOUND_BRANCHES_TEXT\);/, "bağlı kalemde reddedilir");
  assert.match(writes, /source: "panel"/);
  assert.match(BOUND_BRANCHES_TEXT, /laffogato\.net menüsüne bağlı: şubeleri sitenin durumunu izler/);
});

test("kilit sırası: yeni ürün açan her yol önce menü kilidini, sonra yeni ürün önerisinin kilidini alır; şube yazımları da menü kilidi altında", () => {
  const order = (src: string, from: string, label: string, steps: string[]) => {
    const body = src.slice(src.indexOf(from));
    const at = steps.map((x) => body.indexOf(x));
    assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `${label}: ${steps.join(" → ")} (${at.join(", ")})`);
  };
  const products = read("src/server/actions/products.ts");
  order(products, "export async function createProduct", "Yeni ürün", ["await lockMenu(tx);", "await lockNewProducts(tx);", "return insertProduct(tx, data,"]);
  const requests = read("src/server/actions/recipe-requests.ts");
  order(requests, "export async function approveNewProduct", "öneri onayı", ["await lockMenu(tx);", "await lockNewProducts(tx);", "await insertProduct(tx,"]);
  const link = read("src/server/site-menu/link.ts");
  order(link, "export async function createLinkedProducts", "sitede de aç", ["await lockMenu(tx);", "await lockNewProducts(tx);", "await insertProduct(tx,"]);
  // Satışlar › "Yeni ürün aç" (ÜE2): satırı eşlerken ürünü açar, aynı kilit sırasıyla
  const salesActions = read("src/server/actions/sales.ts");
  order(salesActions, "export async function createProductForSalesLine", "Satışlar'dan yeni ürün", ["await lockMenu(tx);", "await lockNewProducts(tx);", "await insertProduct(tx,"]);
  // Ürünler › Kasada var, panelde yok › "Panele al" (HER-ÜRÜN): aynı kilit sırası
  const yerel = read("src/server/asilpos/yerel-urunler.ts");
  order(yerel, "export async function paneleAl", "kasadan panele al", ["await lockMenu(tx);", "await lockNewProducts(tx);", "await insertProduct(tx,"]);
  // insertProduct'ı başka dosya çağırmaz: yeni bir yol kilit sırasını da kurmalı
  const callers = walk("src").filter((f) => f !== "src/server/data/product-create.ts" && /\binsertProduct\(/.test(read(f)));
  assert.deepEqual(callers.sort(), ["src/server/actions/products.ts", "src/server/actions/recipe-requests.ts", "src/server/actions/sales.ts", "src/server/asilpos/yerel-urunler.ts", "src/server/site-menu/link.ts"]);
  // insertProduct: satır kalemiyle doğar, sonra seçilen şubelere üye olur (aynı işlemde)
  const create = read("src/server/data/product-create.ts");
  assert.ok(create.indexOf("await syncSaleItems(tx, [created.id]") < create.indexOf("await setSaleItemBranches(tx, {"), "önce kalem, sonra şubeler");
  // Şube üyeliği, şube fiyatı ve kip eylemleri: önce menü kilidi
  const actions = read("src/server/actions/sale-item-branches.ts");
  for (const fn of ["setProductBranch", "setPanelBranchPrice", "cancelPanelBranchPriceRow"]) {
    const body = actions.slice(actions.indexOf(`export async function ${fn}`));
    const kapi = body.search(/await requireAdmin\((?:"\w+")?\)/);
    assert.ok(kapi > 0 && kapi < body.indexOf("await lockMenu(tx);"), `${fn}: yönetici`);
    const write = ["setSaleItemBranches(tx", "writePanelBranchPrice(tx", "cancelPanelBranchPrice(tx"].map((x) => body.indexOf(x)).filter((i) => i > 0)[0];
    assert.ok(body.indexOf("await lockMenu(tx);") < write, `${fn}: önce menü kilidi`);
    assert.match(body, /logActivity\(me, "[^"]+", [^\n]*\{ branchId: d\.branchId \}\)/, `${fn}: işlem geçmişine şubesiyle`);
  }
  // Menüsünü panelden de alan (karma) şubedeki bağsız ürün siteye bağlanmaz (tasarım §4.2 madde 4)
  assert.match(link, /const karma = await karmaMemberBranches\(tx, ids\);/);
  assert.match(link, /skipped\.push\(\{ productId: p\.id, label, reason: karmaLinkBlockedText\(karmaBranches\.join\(" ve "\)\) \}\);/);
  assert.match(karmaLinkBlockedText("Marina"), /^Bu ürün Marina kasasına Asil yönetim panelinden gidiyor/);
  // Karma denetimi siteye istek gitmeden: "Sitede aç ve bağla" ve "Müşteri menüsünde de göster" createOnSite'tan önce
  // reddeder (açıp sonra bağlamayı reddetmek kalemi sitede sahipsiz bırakırdı); ürün kartında seçenek kapalı, nedeni yazılı
  const siteCreate = read("src/server/site-menu/create.ts");
  for (const [fn, check] of [
    ["export async function createSiteProduct", "await assertNoKarmaBlock({ name });"],
    ["export async function openExistingSiteProduct", "await assertNoKarmaBlock({ productIds: rows.map((r) => r.productId) });"],
  ] as const) {
    const body = siteCreate.slice(siteCreate.indexOf(fn));
    assert.ok(body.indexOf(check) > 0 && body.indexOf(check) < body.indexOf("await createOnSite("), `${fn}: karma denetimi siteye istekten önce`);
  }
  const card = read("src/app/panel/urunler/[id]/site-menu-card.tsx");
  assert.match(card, /\{open\?\.option\.kind === "available" && open\.karma \? \(\s*<p className="text-xs leading-5 text-ink-mute">\{karmaLinkBlockedText\(open\.karma\)\}<\/p>/);
  assert.match(read("src/app/panel/urunler/[id]/page.tsx"), /karmaSiteBlock\(getDb\(\), \{ productIds: openRows\.map\(\(r\) => r\.productId\) \}\)/);
});

test("site bağı: kalkınca kalem Şubesiz olur (karma kasası ikizini açmasın); bağlanınca kalemin anı gelmemiş bütün şube fiyatları silinir, yürürlüktekiler okunmaz", () => {
  const sale = read("src/server/menu/sale-items.ts");
  const sync = sale.slice(sale.indexOf("export async function syncSaleItems"), sale.indexOf("export async function loadBranchMenu"));
  assert.match(sync, /if \(choice\.siteMenuId\) \{\s*await addSiteBranches\(tx, target, choice\.siteMenuId, now\);\s*await mirrorArchivedOnLink\(tx, target, choice\.siteMenuId, now\);\s*await dropFuturePrices\(tx, target, now\);\s*await kalanPlaniKapat\(tx, target, opts\.by \?\? null, now\);\s*await mirrorBoundItemPrices\(tx, choice\.siteMenuId, now\);\s*\} else \{\s*await dropBranchesOnUnlink\(tx, target, now\);\s*await adoptSitePlans\(tx, target, now, opts\.slots, current!\.siteMenuId\);\s*\}/);
  // Bağ kalkınca sitenin anı gelmemiş satırları panelin satırı olur (iptal edilebilir; #415 incelemesi)
  const adopt = sale.slice(sale.indexOf("async function adoptSitePlans"), sale.indexOf("export interface KeptSitePlan"));
  assert.match(adopt, /\.set\(\{ source: "panel" \}\)/);
  assert.match(adopt, /eq\(p\.source, "site"\)/);
  // Tek L'li kalemde satırlar L'nin değerine çevrilir (keepLoneLPrices'ın çevrimi; #417 incelemesi)
  assert.match(adopt, /if \(shape === "slotL"\)/);
  assert.match(adopt, /effectiveFrom\} > \$\{now\.toISOString\(\)\}::timestamptz/);
  const drop = sale.slice(sale.indexOf("async function dropBranchesOnUnlink"), sale.indexOf("async function dropFuturePrices"));
  assert.match(drop, /\.set\(\{ onMenu: false, customerMenu: false, updatedAt: at \}\)/);
  // Kaynağa bakmaz: önceki bir bağdan kalmış `site` satırı da gider (KALANLAR §4 11b N1)
  const future = sale.slice(sale.indexOf("async function dropFuturePrices"), sale.indexOf("async function carryLeavingPrices"));
  assert.match(future, /effectiveFrom\} > \$\{now\.toISOString\(\)\}::timestamptz/);
  assert.doesNotMatch(future, /source/);
  // İmza müşteri menüsünü de taşır (kasaya gider: customerMenu)
  assert.match(sale, /\.map\(\(x\) => \[x\.branchId, x\.onMenu, x\.customerMenu\]\)/);
  const reader = sale.slice(sale.indexOf("export async function loadBranchMenu"), sale.indexOf("// ---------------------------------------------------------------- Şube üyeliği"));
  assert.match(reader, /\.filter\(\(p\) => !\(p\.source === "panel" && bound\.has\(p\.saleItemId\)\)\)/);
});

test("yeni ürün: alanı göndermeyen istemcide (Ürünü kopyala) var olan kaleme giren boy kalemin üyeliğini devralır", () => {
  const products = read("src/server/actions/products.ts");
  assert.match(products, /const legacy = input\.branches === undefined \|\| input\.branches === null;/);
  assert.match(products, /branches: chosen\.branches, inheritIfJoined: legacy \}\)/);
  const create = read("src/server/data/product-create.ts");
  assert.match(create, /if \(row\?\.saleItemId && !joined\) \{/);
  // Kopyalama penceresi alanı göndermez (şube göstermez): devralma kuralına düşer
  assert.match(read("src/app/panel/urunler/[id]/recipe-editor.tsx"), /createProduct\(\{ name, size, categoryId: product\.categoryId, price: p, copyFromId: product\.id \}\)/);
});

test("göç 0107 yalnız ekler (şubenin satırına rev, varsayılan 0); görünen metinde eski adlar yok", () => {
  const sql = read("drizzle/0107_sube_kalem_rev.sql").trim();
  assert.equal(sql, 'ALTER TABLE "sale_item_branches" ADD COLUMN "rev" integer DEFAULT 0 NOT NULL;');
  const journal = JSON.parse(read("drizzle/meta/_journal.json")) as { entries: { tag: string }[] };
  const tags = journal.entries.map((e) => e.tag);
  assert.equal(tags.indexOf("0107_sube_kalem_rev"), tags.indexOf("0106_satis_kalemi_veri") + 1);
  for (const f of [
    "src/lib/menu/branches.ts",
    "src/app/panel/urunler/[id]/branches-card.tsx",
    "src/app/panel/urunler/fiyatlar/panel-branch-price-dialog.tsx",
    "src/app/panel/subeler/[id]/menu-kaynagi-card.tsx",
    "src/server/actions/sale-item-branches.ts",
    "src/server/actions/menu-kaynagi.ts",
  ]) {
    // Yalnız tırnak içindeki metinler (yorumlar ve dosya yolları değil)
    const strings = [...read(f).matchAll(/"([^"\n]*)"|`([^`\n]*)`/g)].map((m) => m[1] ?? m[2]);
    for (const t of strings) assert.doesNotMatch(t, /lafmaliyet|ladmin/i, `${f}: ${t}`);
  }
});
