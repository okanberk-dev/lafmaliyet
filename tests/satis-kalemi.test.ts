// Satış kalemi (docs/planlar/kasa-menu-panelden.md §2.2–2.3, P1): saf kurallar (src/lib/menu/sale-items.ts) ve göçün
// biçimi. Veritabanındaki davranış (geri doldurma, eşitleme, okuyucu) tests/satis-kalemi-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/satis-kalemi.test.ts

import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  branchMenu,
  chooseSaleItem,
  fitsSaleItem,
  groupSaleRows,
  leadRow,
  saleGroupKey,
  slotRows,
  type SaleItemRecord,
  type SaleItemState,
  type SaleProductRecord,
  type SaleRow,
} from "../src/lib/menu/sale-items";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const row = (id: number, name: string, size: SaleRow["size"], siteMenuId: string | null = null, siteMenuSlot: "M" | "L" | null = null): SaleRow => ({
  id,
  name,
  size,
  siteMenuId,
  siteMenuSlot: siteMenuSlot ?? (siteMenuId ? (size === "L" ? "L" : "M") : null),
});

// ---------------------------------------------------------------- Gruplama (göç 0106 ile aynı kural)

test("gruplama: bağlı satırlar site kimliğiyle, bağsız satırlar adla; Tek aynı adın M ve L'sinden ayrı", () => {
  const rows = [
    row(1, "Latte", "M", "mnu-0001"),
    row(2, "Latte", "L", "mnu-0001"),
    row(3, "Çay", "M"),
    row(4, "Çay", "L"),
    row(5, "Kurabiye", "Tek"),
    row(6, "Kurabiye", "M"),
    row(7, "Mocha", "M", "mnu-0003"),
    row(8, "Mocha", "L"),
  ];
  const groups = groupSaleRows(rows);
  assert.deepEqual(
    groups.map((g) => g.rows.map((r) => r.id)),
    [[1, 2], [3, 4], [5], [6], [7], [8]],
    "kimlik sırası ilk satırın kimliği; bağı kopuk L (Mocha L) bağsız kalem olur",
  );
  assert.equal(saleGroupKey(rows[0]), "site:mnu-0001");
  assert.equal(saleGroupKey(rows[4]), "panel:tek:Kurabiye");
  assert.equal(saleGroupKey(rows[5]), "panel:ml:Kurabiye");
  assert.ok(groups.every((g) => g.rows.length <= 2), "hiçbir kalemin ikiden çok satırı yok");
});

test("ana satır ve yuvalar: M ya da Tek satırı önce; bağlı satır sitedeki yuvasıyla; bağsız tek L satırı kalemin tek fiyatı", () => {
  assert.equal(leadRow([row(2, "Latte", "L"), row(9, "Latte", "M")])?.id, 9);
  assert.equal(leadRow([]), null);
  const linked = slotRows([row(2, "Latte", "L", "mnu-1"), row(1, "Latte", "M", "mnu-1")]);
  assert.deepEqual([linked.M?.id, linked.L?.id], [1, 2]);
  // Bağlı tek boy kalem: Tek satırı M yuvasında
  assert.deepEqual(slotRows([row(3, "Espresso", "Tek", "mnu-2")]).M?.id, 3);
  const loneL = slotRows([row(8, "Mocha", "L")]);
  assert.deepEqual([loneL.M?.id, loneL.L], [8, null], "bağsız kalemin tek satırı L ise M yuvası");
  const linkedL = slotRows([row(8, "Mocha", "L", "mnu-3", "L")]);
  assert.deepEqual([linkedL.M, linkedL.L?.id], [null, 8], "bağlı kalemde L, M yerine geçmez");
});

// ---------------------------------------------------------------- Satırın kalemi (eşitleme)

const item = (id: number, siteMenuId: string | null, rows: SaleRow[], archived = false): SaleItemState => ({ id, siteMenuId, archived, rows });

test("uyma: bağlı satır yalnız aynı site kalemine; bağsız satır aynı adın boş yuvasına; Tek tek başına; arşivli kaleme hiç", () => {
  const kekM = row(1, "Kek", "M");
  assert.ok(fitsSaleItem(row(2, "Kek", "L"), item(10, null, [kekM])));
  assert.ok(!fitsSaleItem(row(2, "Kek", "M"), item(10, null, [row(3, "Kek", "M")])), "aynı boy iki kez olmaz");
  assert.ok(!fitsSaleItem(row(2, "Kek", "Tek"), item(10, null, [kekM])), "Tek ayrı kalem");
  assert.ok(!fitsSaleItem(row(2, "Kek", "L"), item(10, null, [row(3, "Kek", "Tek")])), "Tek'in yanına boy girmez");
  assert.ok(!fitsSaleItem(row(2, "Pasta", "L"), item(10, null, [kekM])), "başka ad");
  assert.ok(!fitsSaleItem(row(2, "Kek", "L"), item(10, "mnu-1", [])), "bağsız satır bağlı kaleme girmez");
  assert.ok(fitsSaleItem(row(2, "Kek", "L", "mnu-1"), item(10, "mnu-1", [row(1, "Kek", "M", "mnu-1")])));
  assert.ok(!fitsSaleItem(row(2, "Kek", "L", "mnu-2"), item(10, "mnu-1", [])));
  assert.ok(!fitsSaleItem(row(2, "Kek", "L"), item(10, null, [kekM], true)), "arşivli kalem");
});

test("seçim: kalemi uyuyorsa kalır; bağlanınca sitenin kalemine geçer ya da kalemi bağı alır; çözülünce aynı adın kalemine döner", () => {
  const m = row(1, "Kek", "M");
  const l = row(2, "Kek", "L");
  // Kaleminde öbür boyla duruyor: kalır
  assert.deepEqual(chooseSaleItem(m, item(10, null, [m, l]), []), { kind: "stay" });
  // M bağlandı, L bağsız: kalemde L kaldığı için yeni (bağlı) kalem
  const mLinked = row(1, "Kek", "M", "mnu-1");
  assert.deepEqual(chooseSaleItem(mLinked, item(10, null, [mLinked, l]), []), { kind: "new" });
  // L de bağlandı: sitenin kalemi var, ona geçer
  const lLinked = row(2, "Kek", "L", "mnu-1");
  assert.deepEqual(chooseSaleItem(lLinked, item(10, null, [lLinked]), [item(11, "mnu-1", [mLinked])]), { kind: "move", to: 11 });
  // Tek başına bağlanan satır: kalem kimliğini korur, bağı alır
  assert.deepEqual(chooseSaleItem(row(5, "Su", "Tek", "mnu-9"), item(12, null, [row(5, "Su", "Tek", "mnu-9")]), []), { kind: "retarget", siteMenuId: "mnu-9" });
  // Bağ kalktı, aynı adın bağsız kalemi var: ona döner (M ve L yeniden tek kalem)
  assert.deepEqual(chooseSaleItem(m, item(11, "mnu-1", [m]), [item(11, "mnu-1", [m]), item(13, null, [l])]), { kind: "move", to: 13 });
  // Bağ kalktı, kalemde öbür boy hâlâ bağlı ve aynı adın bağsız kalemi yok: yeni kalem
  assert.deepEqual(chooseSaleItem(l, item(11, "mnu-1", [mLinked, l]), [item(11, "mnu-1", [mLinked, l])]), { kind: "new" });
  // İki boy aynı yazımda bağlandı ("Panelde aç ve bağla"): kalem bağı alır, öbür boy kalır (boş kalem açılmaz)
  const both = item(10, null, [mLinked, lLinked]);
  assert.deepEqual(chooseSaleItem(mLinked, both, []), { kind: "retarget", siteMenuId: "mnu-1" });
  assert.deepEqual(chooseSaleItem(lLinked, item(10, "mnu-1", [mLinked, lLinked]), []), { kind: "stay" });
  // Site kalemi sildi, iki boyun bağı birlikte kalktı: kalem bağsız kalır (kimlik korunur)
  assert.deepEqual(chooseSaleItem(m, item(11, "mnu-1", [m, l]), [item(11, "mnu-1", [m, l])]), { kind: "retarget", siteMenuId: null });
  // Yeni satır (kalemi yok): aynı adın kalemine, yoksa yeni
  assert.deepEqual(chooseSaleItem(row(3, "Kek", "L"), null, [item(10, null, [m])]), { kind: "move", to: 10 });
  assert.deepEqual(chooseSaleItem(row(3, "Kek", "Tek"), null, [item(10, null, [m])]), { kind: "new" });
  // Ad değişti: kalemde öbür boy eski adla kaldı: yeni kalem; öbür boy da değişince yeni adın kalemine geçer
  const renamed = row(1, "Kek Büyük", "M");
  assert.deepEqual(chooseSaleItem(renamed, item(10, null, [renamed, l]), []), { kind: "new" });
  const renamedL = row(2, "Kek Büyük", "L");
  assert.deepEqual(chooseSaleItem(renamedL, item(10, null, [renamedL]), [item(10, null, [renamedL]), item(14, null, [renamed])]), { kind: "move", to: 14 });
});

// ---------------------------------------------------------------- Şubenin listesi ve fiyatı

const saleItem = (id: number, name: string, siteMenuId: string | null = null): SaleItemRecord => ({
  id,
  name,
  categoryId: 1,
  kdvRate: null,
  isService: false,
  imageKey: null,
  siteMenuId,
  rev: 1,
  archivedAt: null,
});
const product = (r: SaleRow, saleItemId: number, price: number): SaleProductRecord => ({ ...r, saleItemId, price, active: true });

test("şubenin listesi: yalnız şubede satırı olan kalemler; fiyat yürürlükteki şube satırı, yoksa taban; kaldırılan kalem onMenu false", () => {
  const items = [saleItem(1, "Caffè Latte", "mnu-1"), saleItem(2, "Çay"), saleItem(3, "Su"), saleItem(4, "Boş"), { ...saleItem(5, "Eski"), archivedAt: new Date() }, { ...saleItem(6, "Silinmiş"), archivedAt: new Date() }];
  const products = [
    product(row(11, "Latte", "M", "mnu-1"), 1, 200),
    product(row(12, "Latte", "L", "mnu-1"), 1, 220.5),
    product(row(13, "Çay", "M"), 2, 50),
    product(row(14, "Su", "Tek"), 3, 20),
    product(row(15, "Eski", "Tek"), 5, 10),
  ];
  const prices = [
    { saleItemId: 1, priceMinor: 21000, priceMinorL: 23000, effectiveFrom: new Date("2026-11-20T02:00:00Z") },
    { saleItemId: 1, priceMinor: 22000, priceMinorL: 0, effectiveFrom: "2026-12-20T02:00:00.000Z" },
    { saleItemId: 2, priceMinor: null, priceMinorL: 0, effectiveFrom: "2026-11-01T02:00:00.000Z" },
  ];
  const branchRows = [
    { saleItemId: 2, onMenu: true, customerMenu: false, sortOrder: 2 },
    { saleItemId: 1, onMenu: true, customerMenu: true, sortOrder: 1 },
    { saleItemId: 4, onMenu: true, customerMenu: false, sortOrder: null },
    { saleItemId: 5, onMenu: true, customerMenu: false, sortOrder: null },
    { saleItemId: 6, onMenu: true, customerMenu: false, sortOrder: null },
    { saleItemId: 99, onMenu: true, customerMenu: false, sortOrder: null },
  ];
  const nov = branchMenu({ items, branchRows, prices, products, at: new Date("2026-11-25T09:00:00Z") });
  assert.deepEqual(
    nov.items.map((i) => [i.id, i.priceMinor, i.priceMinorL, i.priceFrom, i.onMenu, i.productId, i.productIdL]),
    [
      [1, 21000, 23000, "2026-11-20T02:00:00.000Z", true, 11, 12],
      [2, 5000, 0, null, true, 13, null],
      [5, 1000, 0, null, false, 15, null],
    ],
    "sıra şubedeki sıra; Su şubede yok; arşivli kalem onMenu false; null satır tabana döner",
  );
  assert.deepEqual(nov.skipped, [{ id: 4, reason: "no_rows" }], "satırı kalmadığı için arşivlenen kalem (6) eksik sayılmaz");
  // Taban kuruşa Math.round(TL * 100) ile; L satırı 0 olan şube satırı taban L'yi izler
  const dec = branchMenu({ items, branchRows, prices, products, at: new Date("2026-12-21T09:00:00Z") });
  assert.deepEqual([dec.items[0].priceMinor, dec.items[0].priceMinorL], [22000, 22050]);
  const before = branchMenu({ items, branchRows, prices, products, at: new Date("2026-11-19T09:00:00Z") });
  assert.deepEqual([before.items[0].priceMinor, before.items[0].priceMinorL, before.items[0].priceFrom], [20000, 22050, null], "anı gelmemiş satır taban");
  // Bağlı kalemin M satırı yoksa listeye girmez
  const noMain = branchMenu({ items, branchRows: [branchRows[1]], prices: [], products: [product(row(12, "Latte", "L", "mnu-1"), 1, 220)], at: new Date() });
  assert.deepEqual(noMain, { items: [], skipped: [{ id: 1, reason: "no_main_row" }] });
});

test("şubenin listesi, yabancı para birimli şube (ownPricesOnly; P9): yalnız kendi fiyatı; taban (lira) satılmaz", () => {
  const items = [saleItem(1, "Caffè Latte", "mnu-1"), saleItem(2, "Çay"), saleItem(3, "Su"), saleItem(4, "Kek")];
  const products = [
    product(row(11, "Latte", "M", "mnu-1"), 1, 200),
    product(row(12, "Latte", "L", "mnu-1"), 1, 220.5),
    product(row(13, "Çay", "M"), 2, 50),
    product(row(14, "Çay", "L"), 2, 60),
    product(row(15, "Su", "Tek"), 3, 20),
    product(row(16, "Kek", "M"), 4, 90),
  ];
  const prices = [
    { saleItemId: 1, priceMinor: 45000, priceMinorL: 52000, effectiveFrom: "2026-11-20T02:00:00.000Z" },
    { saleItemId: 2, priceMinor: 15000, priceMinorL: 0, effectiveFrom: "2026-11-20T02:00:00.000Z" },
    { saleItemId: 4, priceMinor: 30000, priceMinorL: 0, effectiveFrom: "2026-11-20T02:00:00.000Z" },
    { saleItemId: 4, priceMinor: null, priceMinorL: 0, effectiveFrom: "2026-11-24T02:00:00.000Z" },
  ];
  const branchRows = [1, 2, 3, 4].map((saleItemId) => ({ saleItemId, onMenu: true, customerMenu: false, sortOrder: saleItemId }));
  const at = new Date("2026-11-25T09:00:00Z");
  const pick = (m: ReturnType<typeof branchMenu>) => m.items.map((i) => [i.id, i.priceMinor, i.priceMinorL, i.productId, i.productIdL, i.priceFrom]);
  const kenya = branchMenu({ items, branchRows, prices, products, at, ownPricesOnly: true });
  assert.deepEqual(pick(kenya), [
    [1, 45000, 52000, 11, 12, "2026-11-20T02:00:00.000Z"],
    [2, 15000, 0, 13, null, "2026-11-20T02:00:00.000Z"],
  ], "Latte iki boyu kendi fiyatıyla; Çay'ın L'si tabanı izlerdi, düşer");
  assert.deepEqual(kenya.skipped, [
    { id: 3, reason: "no_branch_price" },
    { id: 4, reason: "no_branch_price" },
  ], "Su'nun satırı yok; Kek'in satırı tabana döndü");
  // Anı gelmemiş satır da tabandır: kalem düşer
  assert.deepEqual(branchMenu({ items, branchRows, prices, products, at: new Date("2026-11-19T09:00:00Z"), ownPricesOnly: true }).items, []);
  // Bayraksız (ana para birimli şube) liste bugünkü gibi: tabana düşen kalem ve L girer
  const tr = branchMenu({ items, branchRows, prices, products, at });
  assert.deepEqual(pick(tr), [
    [1, 45000, 52000, 11, 12, "2026-11-20T02:00:00.000Z"],
    [2, 15000, 6000, 13, 14, "2026-11-20T02:00:00.000Z"],
    [3, 2000, 0, 15, null, null],
    [4, 9000, 0, 16, null, null],
  ]);
  assert.deepEqual(branchMenu({ items, branchRows, prices, products, at, ownPricesOnly: false }), tr);
});

// ---------------------------------------------------------------- Göç ve kaynak

test("göç 0105 yalnız ekler; 0106 geri doldurur, tekrar güvenli; okuyucuyu yalnız kasanın menü ucu kullanır", () => {
  const schemaSql = read("drizzle/0105_satis_kalemi.sql");
  assert.doesNotMatch(schemaSql, /\b(DROP|RENAME|ALTER COLUMN|SET NOT NULL|TRUNCATE|DELETE FROM)\b|UPDATE "/, "var olan tabloya yıkıcı dokunuş yok");
  assert.ok((schemaSql.match(/ALTER TABLE "products"/g) ?? []).length === 2, "products'a yalnız sütun ve yabancı anahtar");
  assert.match(schemaSql, /ALTER TABLE "products" ADD COLUMN "sale_item_id" integer;/);
  assert.match(schemaSql, /CHECK \("sale_items"\."origin" in \('panel', 'site', 'uzaktan', 'kasa'\)\)/);
  assert.match(schemaSql, /"price_minor" is null or "sale_item_branch_prices"\."price_minor" > 0/);
  assert.match(schemaSql, /"price_minor_l" >= 0/);
  assert.match(schemaSql, /CREATE UNIQUE INDEX "sale_items_site_menu_uq"/);
  const data = read("drizzle/0106_satis_kalemi_veri.sql");
  assert.doesNotMatch(data, /\b(DELETE FROM|TRUNCATE|DROP|ALTER)\b/);
  // products'ta yalnız boş sale_item_id dolar
  const updates = data.match(/UPDATE "products" SET [^;]*;/g) ?? [];
  assert.equal(updates.length, 2);
  assert.ok(updates.every((u) => /SET "sale_item_id" = item_id\s+WHERE[^;]*"sale_item_id" IS NULL/.test(u)), "yalnız kalemsiz satır");
  assert.equal((data.match(/\nON CONFLICT DO NOTHING;/g) ?? []).length, 2);
  assert.match(data, /'site' = ANY \(b\."features"\)/);
  const journal = JSON.parse(read("drizzle/meta/_journal.json")) as { entries: { tag: string }[] };
  const tags = journal.entries.map((e) => e.tag);
  assert.equal(tags.indexOf("0106_satis_kalemi_veri"), tags.indexOf("0105_satis_kalemi") + 1);
  // Okuyucuyu yalnız kasanın menü ucu çağırır (P2; src/server/asilpos/menu.ts): hiçbir ekran okumaz
  const users = execSync("grep -rl 'loadBranchMenu(' src || true", { encoding: "utf8" }).trim().split("\n").filter(Boolean).sort();
  assert.deepEqual(users, ["src/server/asilpos/menu.ts", "src/server/menu/sale-items.ts"]);
});

test("satır yazan her yol satış kalemini eşitler: yeni ürün, bağlama, bağ kaldırma, eşitlemenin bağ kaldırması, düzenleme, silme", () => {
  assert.match(read("src/server/data/product-create.ts"), /await syncSaleItems\(tx, \[created\.id\]/);
  const link = read("src/server/site-menu/link.ts");
  assert.match(link, /await syncSaleItems\(tx, linked\.map\(\(l\) => l\.productId\)/);
  assert.match(link, /siteMenuId: null, siteMenuSlot: null[^\n]*\n\s+await syncSaleItems\(tx, \[p\.id\]/);
  assert.match(read("src/server/site-menu/sync.ts"), /await syncSaleItems\(tx, plan\.unlinked\.map/);
  const products = read("src/server/actions/products.ts");
  assert.match(products, /await syncSaleItems\(tx, \[data\.productId\]/);
  // Silinen satırın kalemi kilidin içinde, silmenin döndürdüğü satırdan (KALANLAR §4 11b N4)
  assert.match(products, /await retireEmptySaleItems\(tx, \[row\.saleItemId\]\)/);
  // products'a satır ekleyen ya da site bağını değiştiren başka yol yok (seed hariç)
  const inserts = execSync("grep -rln 'insert(s.products)' src || true", { encoding: "utf8" }).trim().split("\n").filter(Boolean).sort();
  assert.deepEqual(inserts, ["src/server/data/product-create.ts"]);
  const linkWrites = execSync("grep -rln 'siteMenuId: null, siteMenuSlot: null\\|siteMenuId: req.siteMenuId, siteMenuSlot' src/server || true", { encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean)
    .sort();
  assert.deepEqual(linkWrites, ["src/server/site-menu/link.ts", "src/server/site-menu/sync.ts"]);
});
