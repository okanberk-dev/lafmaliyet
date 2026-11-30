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
  const tuzlaMarina = { branches: [{ branchId: "tuzla", onMenu: true, customerMenu: true }, { branchId: "marina", onMenu: true, customerMenu: true }] };
  const marinaOnly = { branches: [{ branchId: "marina", onMenu: true, customerMenu: false }] };
  const removed = { branches: [{ branchId: "marina", onMenu: false, customerMenu: false }] };
  const none = { branches: [] };
  assert.deepEqual(menuBranchIds(tuzlaMarina), ["tuzla", "marina"]);
  assert.deepEqual([isUnassigned(none), isUnassigned(removed), isUnassigned(marinaOnly)], [true, true, false], "menüden kaldırılan satır şube sayılmaz");
  for (const m of [tuzlaMarina, marinaOnly, removed, none]) assert.equal(inBranchList(m, "hepsi"), true, "Tümü'de hepsi");
  assert.equal(inBranchList(marinaOnly, "tuzla"), false, "öbür şubenin ürünü görünmez");
  assert.equal(inBranchList(marinaOnly, "marina"), true);
  // Geçişte hiçbir ürün kaybolmaz: hiçbir şubeye üye olmayan (geri doldurmanın bağsız ürünü) her şubede Şubesiz etiketiyle
  assert.equal(inBranchList(none, "tuzla"), true);
  assert.equal(inBranchList(none, "marina"), true);
  assert.equal(inBranchList(removed, "tuzla"), true, "her şubeden kaldırılan da Şubesiz");
  assert.equal(UNASSIGNED_LABEL, "Şubesiz");
  assert.equal(canFilterUnassigned("admin"), true);
  for (const role of ["manager", "staff", "accountant", null, undefined]) assert.equal(canFilterUnassigned(role), false, String(role));
  // Liste sayfası kuralı aynı işlevle uygular, süzgeci yalnız yöneticiye verir
  const page = read("src/app/panel/urunler/page.tsx");
  assert.match(page, /const rows = allRows\.filter\(\(r\) => inBranchList\(memberships\.get\(r\.id\) \?\? NO_ITEM, scope\)\);/);
  assert.match(page, /unassignedFilter=\{canFilterUnassigned\(me\.role\)\}/);
  const table = read("src/app/panel/urunler/products-table.tsx");
  assert.match(table, /const onlyUnassigned = unassignedFilter && subesiz === "1";/);
  assert.match(table, /\(!onlyUnassigned \|\| r\.branches\?\.unassigned === true\)/);
});

test("Müşteri menüsünde de göster: ana şube seçiliyse açılır; yalnız Marina seçiliyse kapalı ve nedeni yazılı; site şubesi yoksa yok", () => {
  const branches = [
    { id: "tuzla", name: "Tuzla", site: true },
    { id: "marina", name: "Marina", site: true },
    { id: "kadikoy", name: "Kadıköy", site: false },
  ];
  const choice = (selected: string[], homeBranch: string | null = "tuzla") => customerMenuChoice({ selected, branches, homeBranch });
  assert.deepEqual(choice(["tuzla"]), { kind: "available" });
  assert.deepEqual(choice(["tuzla", "marina"]), { kind: "available" });
  assert.deepEqual(choice(["kadikoy"]), { kind: "hidden" });
  assert.deepEqual(choice([]), { kind: "hidden" });
  const blocked = choice(["marina", "kadikoy"]);
  assert.equal(blocked.kind, "blocked");
  assert.match(blocked.kind === "blocked" ? blocked.reason : "", /^Marina için müşteri menüsüne .* yazım henüz yok/);
  assert.equal(choice(["tuzla"], null).kind, "blocked", "ana şubeyi duyurmayan site");
  // Pencere: seçim zorunlu, seçenek yalnız açılabiliyorken; sunucu ana şube seçilmediyse reddeder
  const dialog = read("src/app/panel/urunler/new-product.tsx");
  assert.match(dialog, /if \(branches && !selected\.length\) \{\s*setBranchError\(NEW_PRODUCT_BRANCHES_REQUIRED\);/);
  assert.match(dialog, /label="Müşteri menüsünde de göster"/);
  assert.match(dialog, /\{choice\?\.kind === "blocked" \? <p className="text-xs leading-5 text-ink-mute">\{choice\.reason\}<\/p> : null\}/);
  const create = read("src/server/site-menu/create.ts");
  assert.match(create, /if \(branches \? !branches\.includes\(home\.id\) : !siteScopeAllowed\(scope, home\.id\)\) throw new UserError\(otherBranchMessage\(home\.name\)\);/);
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
  // insertProduct'ı başka dosya çağırmaz: yeni bir yol kilit sırasını da kurmalı
  const callers = walk("src").filter((f) => f !== "src/server/data/product-create.ts" && /\binsertProduct\(/.test(read(f)));
  assert.deepEqual(callers.sort(), ["src/server/actions/products.ts", "src/server/actions/recipe-requests.ts", "src/server/site-menu/link.ts"]);
  // insertProduct: satır kalemiyle doğar, sonra seçilen şubelere üye olur (aynı işlemde)
  const create = read("src/server/data/product-create.ts");
  assert.ok(create.indexOf("await syncSaleItems(tx, [created.id]") < create.indexOf("await setSaleItemBranches(tx, {"), "önce kalem, sonra şubeler");
  // Şube üyeliği, şube fiyatı ve kip eylemleri: önce menü kilidi
  const actions = read("src/server/actions/sale-item-branches.ts");
  for (const fn of ["setProductBranch", "setPanelBranchPrice", "cancelPanelBranchPriceRow"]) {
    const body = actions.slice(actions.indexOf(`export async function ${fn}`));
    assert.ok(body.indexOf("await requireAdmin()") > 0 && body.indexOf("await requireAdmin()") < body.indexOf("await lockMenu(tx);"), `${fn}: yönetici`);
    const write = ["setSaleItemBranches(tx", "writePanelBranchPrice(tx", "cancelPanelBranchPrice(tx"].map((x) => body.indexOf(x)).filter((i) => i > 0)[0];
    assert.ok(body.indexOf("await lockMenu(tx);") < write, `${fn}: önce menü kilidi`);
    assert.match(body, /logActivity\(me, "[^"]+", [^\n]*\{ branchId: d\.branchId \}\)/, `${fn}: işlem geçmişine şubesiyle`);
  }
  // Menüsünü panelden de alan (karma) şubedeki bağsız ürün siteye bağlanmaz (tasarım §4.2 madde 4)
  assert.match(link, /const karma = await karmaMemberBranches\(tx, ids\);/);
  assert.match(link, /skipped\.push\(\{ productId: p\.id, label, reason: karmaLinkBlockedText\(karmaBranches\.join\(" ve "\)\) \}\);/);
  assert.match(karmaLinkBlockedText("Marina"), /^Bu ürün Marina kasasına Asil yönetim panelinden gidiyor/);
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
