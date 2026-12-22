// P10 ürün kartı › "Menüde", saf kurallar (tasarım docs/planlar/kasa-menu-panelden.md §8.3 M-C2 ve M-E1; sitenin
// docs/PANEL-MENU.md › "Menüden kaldır", "Kalemin kategorisi"). Veritabanı ve sahte siteyle akış:
// tests/urun-karti-menu-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { branchMenu } from "../src/lib/menu/sale-items";
import {
  ARCHIVE_UNSUPPORTED,
  archiveConfirmText,
  archiveFailureMessage,
  branchOffConfirmText,
  CATEGORY_UNSUPPORTED,
  categoryFailureMessage,
  planArchive,
  planCategory,
  RESTORE_NOTE,
  restoreConfirmText,
} from "../src/lib/site-menu/item-writes";
import { ARCHIVED_LISTED_TEXT, LAST_BRANCH_TEXT, ownPricedBranches, ownsBranchPrice, planListed } from "../src/lib/site-menu/listed";
import { parseSiteMenuAnswer, parseSiteMenuList, type SiteBranchPrice } from "../src/lib/site-menu/schema";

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
  updatedAt: "2026-12-02T10:00:00.000Z",
  ...o,
});
const list = (items: unknown[], writes: Record<string, unknown> = { expect: true }) => ({ version: 1, now: "2026-12-02T10:00:01.000Z", items, writes });
const CATS = [
  { key: "espresso", label: "Espresso bazlı" },
  { key: "cold", label: "Soğuk kahveler" },
];

test("okuma: archived yalnız true iken saklanır; writes.archive ve writes.category bayrakları; eski sitede yok", () => {
  const modern = parseSiteMenuList(
    list([raw({ archived: true, onMenu: false, isActive: false }), raw({ id: "mnu-0101", archived: false })], { expect: true, archive: true, category: true }),
  );
  assert.equal(modern.items[0]!.archived, true);
  assert.equal("archived" in modern.items[1]!, false, "kaldırılmamış kalemde alan yok (kopyanın eski biçimi)");
  assert.equal(modern.writesArchive, true);
  assert.equal(modern.writesCategory, true);
  const old = parseSiteMenuList(list([raw()]));
  assert.equal(old.writesArchive, false);
  assert.equal(old.writesCategory, false);
  assert.deepEqual(Object.keys(old.items[0]!), [
    "id",
    "name",
    "categoryKey",
    "categoryLabel",
    "priceMinor",
    "priceMinorL",
    "isActive",
    "sortOrder",
    "updatedAt",
  ]);
  // Bozuk alan yok sayılır, liste kabul edilir
  assert.equal(parseSiteMenuList(list([raw({ archived: "evet" })], { archive: "evet" })).writesArchive, false);
  assert.equal(parseSiteMenuAnswer({ item: raw({ archived: true }) })?.archived, true);
});

test("menüden kaldır planı: bayrak, kopyadaki kalem, zaten öyleyse istek yok; gövde sözleşmedeki sırayla (expect yok)", () => {
  const item = { id: "mnu-0100" };
  assert.deepEqual(planArchive({ item, archived: true, writesArchive: false, actor: "Selin" }), { kind: "refuse", error: ARCHIVE_UNSUPPORTED });
  assert.equal(
    planArchive({
      item: null,
      archived: true,
      writesArchive: true,
      actor: "Selin",
    }).kind,
    "refuse",
  );
  assert.deepEqual(
    planArchive({
      item: { ...item, archived: true },
      archived: true,
      writesArchive: true,
      actor: "Selin",
    }),
    { kind: "none" },
  );
  assert.deepEqual(planArchive({ item, archived: false, writesArchive: true, actor: "Selin" }), { kind: "none" });
  const w = planArchive({
    item,
    archived: true,
    writesArchive: true,
    actor: "  Selin  ",
  });
  assert.equal(w.kind, "write");
  assert.deepEqual(Object.entries(w.kind === "write" ? w.body : {}), [
    ["id", "mnu-0100"],
    ["archived", true],
    ["actor", "Selin"],
  ]);
});

test("kategori planı: bayrak, sitenin kategorileri, aynı kategori; gövde expect ile", () => {
  const item = { id: "mnu-0100", categoryKey: "espresso" };
  assert.deepEqual(
    planCategory({
      item,
      categoryKey: "cold",
      categories: CATS,
      writesCategory: false,
      actor: "Selin",
    }),
    { kind: "refuse", error: CATEGORY_UNSUPPORTED },
  );
  assert.equal(
    planCategory({
      item,
      categoryKey: "yok",
      categories: CATS,
      writesCategory: true,
      actor: "Selin",
    }).kind,
    "refuse",
  );
  assert.equal(
    planCategory({
      item: null,
      categoryKey: "cold",
      categories: CATS,
      writesCategory: true,
      actor: "Selin",
    }).kind,
    "refuse",
  );
  assert.deepEqual(
    planCategory({
      item,
      categoryKey: "espresso",
      categories: CATS,
      writesCategory: true,
      actor: "Selin",
    }),
    { kind: "none" },
  );
  const w = planCategory({
    item,
    categoryKey: "cold",
    categories: CATS,
    writesCategory: true,
    actor: "Selin",
  });
  assert.deepEqual(w.kind === "write" ? Object.keys(w.body) : [], ["id", "categoryKey", "actor", "expect"]);
  assert.deepEqual(w.kind === "write" ? w.body.expect : null, {
    categoryKey: "espresso",
  });
});

test("ret metinleri: neden ve panelde ne olmadığı söylenir", () => {
  assert.match(
    archiveFailureMessage({ kind: "http", status: 409, error: "duplicate_name" }, false, "Latte"),
    /başka bir ürün var \(Latte\); ürün menüye dönmedi/,
  );
  assert.match(archiveFailureMessage({ kind: "http", status: 400, field: "id" }, true), /seçenek kalemi.*ürün menüde kaldı/);
  assert.match(archiveFailureMessage({ kind: "http", status: 403 }, true), /yalnız panelin anahtarı/);
  assert.match(archiveFailureMessage({ kind: "network" }, true), /Siteye ulaşılamadı; ürün menüde kaldı/);
  assert.match(archiveFailureMessage({ kind: "timeout" }, true), /yapılmış olabilir/);
  assert.match(categoryFailureMessage({ kind: "http", status: 409, error: "stale" }), /bu arada değişti; kategori değişmedi/);
  assert.match(categoryFailureMessage({ kind: "http", status: 400, field: "categoryKey" }), /kategoriyi tanımadı/);
  // Onay penceresi geri alınabilir olduğunu ve neyin değişmediğini söyler
  const text = archiveConfirmText("Latte", {
    bound: true,
    branches: "Tuzla ve Marina",
  });
  assert.match(text, /uygulamada, webde, masa QR'ında ve bütün kasalarda satılmaz/);
  assert.match(text, /Geçmiş satışlar, maliyet ve raporlar değişmez/);
  assert.match(text, /Menüye geri koy/);
  assert.match(archiveConfirmText("Kurabiye", { bound: false, branches: "Kadıköy" }), /Kadıköy kasasında satılmaz/);
});

test("menüden kaldırılmış kalemde şube şube müşteri menüsü değişmez (P5 yazımı reddeder)", () => {
  const plan = planListed({
    item: { id: "mnu-0100", branches: ["tuzla", "marina"], archived: true },
    branch: "marina",
    listed: false,
    homeBranch: "tuzla",
    writesListed: true,
  });
  assert.deepEqual(plan, { kind: "refuse", error: ARCHIVED_LISTED_TEXT });
  assert.equal(
    planListed({
      item: { id: "mnu-0100", branches: ["tuzla", "marina"] },
      branch: "marina",
      listed: false,
      homeBranch: "tuzla",
      writesListed: true,
    }).kind,
    "write",
  );
});

test("tek şubeden kaldır: son şube reddedilir; Tuzla'dan çıkarma ve Tuzla'ya ekleme fiyat bağı kuralıyla", () => {
  const names = { tuzla: "Tuzla", marina: "Marina" };
  const plan = (o: Partial<Parameters<typeof planListed>[0]> = {}) =>
    planListed({ item: { id: "mnu-0100", branches: ["tuzla", "marina"] }, branch: "tuzla", listed: false, homeBranch: "tuzla", writesListed: true, names, ...o });
  const error = (p: ReturnType<typeof planListed>) => (p as { error: string }).error;
  // İki şubeli kalem: Marina'nın kendi fiyatı yokken Tuzla'dan çıkarılmaz (Marina Tuzla'nın tabanıyla kalırdı)
  assert.equal(error(plan()), "Önce Marina için kendi fiyatını girin (Fiyatlar), sonra Tuzla'dan kaldırın.");
  // Marina'nın kendi geçerli fiyatı varken çıkarılır (expect: Tuzla'da listeli)
  assert.deepEqual(plan({ ownPriced: ["marina"] }), { kind: "write", current: true });
  // Son şubeden çıkarma reddedilir: Tuzla, Marina, fark etmez
  assert.equal(error(plan({ item: { id: "mnu-0100", branches: ["tuzla"] } })), LAST_BRANCH_TEXT);
  assert.equal(error(plan({ item: { id: "mnu-0100", branches: ["marina"] }, branch: "marina" })), LAST_BRANCH_TEXT);
  assert.equal(error(plan({ item: { id: "mnu-0100", branches: ["marina"] }, branch: "marina", ownPriced: ["marina"] })), LAST_BRANCH_TEXT);
  assert.equal(LAST_BRANCH_TEXT, 'Ürün başka şubede satılmıyor; tamamen kaldırmak için "Menüden kaldır"ı kullanın.');
  // Marina'ya özel kalem (0106'dan kalan kapalı Tuzla satırı kanıt değil): Marina'nın kendi fiyatı yokken Tuzla'ya eklenmez
  const marinaOnly = { item: { id: "mnu-0100", branches: ["marina"] }, listed: true };
  assert.equal(error(plan(marinaOnly)), "Önce Marina için kendi fiyatını girin (Fiyatlar), sonra Tuzla menüsüne ekleyin.");
  // Marina'nın kendi fiyatı varken eklenir: Tuzla tabanla, Marina kendi satırıyla (fiyatlar ayrı)
  assert.deepEqual(plan({ ...marinaOnly, ownPriced: ["marina"] }), { kind: "write", current: false });
  // Hiç satılmayan kalem (branches boş): Tuzla eklemek serbest (kimse tabanla satmıyor)
  assert.deepEqual(plan({ item: { id: "mnu-0100", branches: [] }, listed: true }), { kind: "write", current: false });
  // Tuzla satarken Marina eklemek serbest (Marina Tuzla'nın tabanını izler)
  assert.deepEqual(plan({ item: { id: "mnu-0100", branches: ["tuzla"] }, branch: "marina", listed: true }), { kind: "write", current: false });
  // İki şubeli kalemde Marina'dan çıkarma serbest (Tuzla kalır)
  assert.deepEqual(plan({ branch: "marina" }), { kind: "write", current: true });
  // Zaten öyle: istek yok; menüden kaldırılmış kalemde ve eski sitede ret
  assert.deepEqual(plan({ item: { id: "mnu-0100", branches: ["marina"] } }), { kind: "none" });
  assert.deepEqual(plan({ item: { id: "mnu-0100", branches: ["tuzla", "marina"], archived: true } }), { kind: "refuse", error: ARCHIVED_LISTED_TEXT });
  assert.equal(plan({ writesListed: false }).kind, "refuse");
});

test("kendi geçerli fiyat: M ve (iki boyluda) L kendi satırından; taban satırı, L'si 0 ve anı gelmemiş satır sayılmaz", () => {
  const item = { id: "mnu-0100", branches: ["tuzla", "marina"], priceMinor: 20000, priceMinorL: 22000 };
  const now = Date.parse("2026-12-02T12:00:00Z");
  const row = (o: Partial<SiteBranchPrice>): SiteBranchPrice => ({
    id: "mnu-0100",
    branch: "marina",
    priceMinor: 21000,
    priceMinorL: 23000,
    effectiveFrom: "2026-12-01T02:00:00.000Z",
    createdAt: "2026-12-01T02:00:00.000Z",
    ...o,
  });
  assert.deepEqual(ownPricedBranches(item, [row({})], "tuzla", now), ["marina"]);
  assert.deepEqual(ownPricedBranches(item, [], "tuzla", now), []);
  assert.deepEqual(ownPricedBranches(item, [row({ priceMinorL: 0 })], "tuzla", now), [], "L tabanı izliyor");
  assert.deepEqual(ownPricedBranches({ ...item, priceMinorL: 0 }, [row({ priceMinorL: 0 })], "tuzla", now), ["marina"], "tek boy");
  assert.deepEqual(ownPricedBranches(item, [row({}), row({ priceMinor: null, effectiveFrom: "2026-12-02T02:00:00.000Z" })], "tuzla", now), [], "taban fiyata döndü");
  assert.deepEqual(ownPricedBranches(item, [row({ effectiveFrom: "2026-12-03T02:00:00.000Z" })], "tuzla", now), [], "anı gelmedi");
  assert.deepEqual(ownPricedBranches(item, [row({ branch: "tuzla" })], "tuzla", now), [], "ana şube hariç");
  assert.equal(ownsBranchPrice(item, [row({})], now), true);
});

test("fiyat bağı: Tuzla satırının varlığı kanıt değil; eylem ve kart kendi fiyatı sitenin şube fiyatı kopyasından okur", () => {
  const server = read("src/server/site-menu/listed.ts");
  assert.doesNotMatch(server, /homeReturn|hasBranchRow/);
  assert.match(server, /const ownPriced = item \? ownPricedBranches\(item, \(await readBranchPrices\(\)\)\.rows, state\.homeBranch, Date\.now\(\)\) : \[\];/);
  const page = read("src/app/panel/urunler/[id]/page.tsx");
  assert.doesNotMatch(page, /homeReturn/);
  assert.match(page, /const ownPriced = si \? ownPricedBranches\(si, ctx\.branchPriceRows, home, Date\.now\(\)\) : \[\];/);
  // Bağsız kalemde son şube kartta kapalı, eylem de reddeder
  assert.match(page, /const last = on && sellingIds\.length === 1;/);
  const sale = read("src/server/menu/sale-items.ts");
  assert.match(sale, /if \(onBefore\.length && !onAfter\.length\) throw new UserError\(LAST_BRANCH_TEXT\);/);
});

test("menüye geri koy: onay metni sitenin bütün şubelerini ve Tükendi'yi söyler; sitede kapalı kalem kartta bir satır", () => {
  assert.equal(
    RESTORE_NOTE,
    "Menüye geri koyunca ürün sitenin bütün şubelerinde yeniden satışa açılır (sitede Tükendi yapılmışsa o da kalkar); panelde Tükendi yaptıklarınız korunur.",
  );
  assert.ok(archiveConfirmText("Latte", { bound: true, branches: "Tuzla" }).endsWith(RESTORE_NOTE));
  assert.ok(restoreConfirmText("Latte").endsWith(RESTORE_NOTE));
  assert.doesNotMatch(archiveConfirmText("Kurabiye", { bound: false, branches: "Kadıköy" }), /sitenin/);
  const card = read("src/app/panel/urunler/[id]/menu-card.tsx");
  assert.match(card, /onClick=\{\(\) => \(info\.bound \? setRestoring\(true\) : void setRemoved\(false\)\)\}/);
  assert.match(card, /description=\{restoreConfirmText\(info\.displayName\)\}/);
  assert.match(card, /\{info\.siteClosed && !info\.removed \? <p className="text-xs leading-5 text-ink-mute">\{SITE_CLOSED_NOTE\}<\/p> : null\}/);
  const page = read("src/app/panel/urunler/[id]/page.tsx");
  assert.match(page, /siteClosed: si !== null && si\.archived !== true && si\.onMenu === false,/);
});

test("Bu şubede satılmasın: onay metni şubeyi, yüzleri ve geri alınabildiğini söyler", () => {
  const home = branchOffConfirmText("Latte", "Tuzla", { bound: true, home: true });
  assert.match(home, /^Latte Tuzla kasasında, webde, şube seçilmemiş uygulamada ve Tuzla masa QR'ında satılmaz; öbür şubelerde satılmaya devam eder\./);
  assert.match(home, /Bu şubede satılsın/);
  assert.match(branchOffConfirmText("Latte", "Marina", { bound: true, home: false }), /uygulamada \(şube Marina\)/);
  assert.match(branchOffConfirmText("Kurabiye", "Kadıköy", { bound: false, home: false }), /^Kurabiye Kadıköy kasasında satılmaz/);
  const card = read("src/app/panel/urunler/[id]/menu-card.tsx");
  assert.match(card, /"Bu şubede satılmasın" : "Bu şubede satılsın"/);
  assert.match(card, /description=\{branchOff \? branchOffConfirmText\(/);
  assert.match(card, /setProductCustomerMenu\(\{ productId: info\.productId, branchId: b\.id, listed: selling \}\)/);
  const page = read("src/app/panel/urunler/[id]/page.tsx");
  assert.match(page, /planListed\(\{ item: si, branch: b\.id, listed: !on, homeBranch: home, writesListed: true, names, ownPriced \}\)/);
});

test("kasanın menüsü: menüden kaldırılan kalem her şubede onMenu false, fiyat ve satır yerinde; alan verilmezse bugünkü gibi", () => {
  const input = (menuRemovedAt?: Date | null) => ({
    items: [
      {
        id: 1,
        name: "Latte",
        categoryId: 1,
        kdvRate: null,
        isService: false,
        imageKey: null,
        siteMenuId: null,
        rev: 3,
        archivedAt: null,
        ...(menuRemovedAt === undefined ? {} : { menuRemovedAt }),
      },
    ],
    branchRows: [
      {
        saleItemId: 1,
        onMenu: true,
        customerMenu: false,
        sortOrder: null,
        rev: 1,
      },
    ],
    prices: [],
    products: [
      {
        id: 10,
        name: "Latte",
        size: "Tek" as const,
        siteMenuId: null,
        siteMenuSlot: null,
        saleItemId: 1,
        price: 150,
        active: true,
      },
    ],
    at: new Date("2026-12-02T10:00:00Z"),
  });
  assert.equal(branchMenu(input()).items[0]!.onMenu, true);
  assert.equal(branchMenu(input(null)).items[0]!.onMenu, true);
  const removed = branchMenu(input(new Date())).items[0]!;
  assert.equal(removed.onMenu, false);
  assert.equal(removed.priceMinor, 15_000, "fiyat değişmez");
});

test("kaynak: önce site, sonra panel; eylemler yalnız yöneticinin; satış kalemine yalnız sale-items.ts yazar; göç yalnız ekleme", () => {
  const server = read("src/server/site-menu/item-writes.ts");
  for (const fn of ["export async function archiveSiteItem", "export async function moveSiteItemCategory"]) {
    const body = server.slice(server.indexOf(fn));
    assert.ok(body.indexOf("await postItem(") > 0 && body.indexOf("await postItem(") < body.indexOf("await storeAnsweredItem("), `${fn}: önce site`);
    assert.ok(body.indexOf('if (plan.kind === "refuse") throw') < body.indexOf("await postItem("), `${fn}: ret siteye gitmeden`);
  }
  assert.doesNotMatch(server, /\.(insert|update|delete)\(s\.saleItems/);
  const actions = read("src/server/actions/urun-menusu.ts");
  for (const fn of ["export async function setProductMenuRemoved", "export async function setProductSiteCategory"]) {
    const body = actions.slice(actions.indexOf(fn));
    assert.match(body, /return attempt\(async \(\) => \{\s*const me = await requireAdmin\((?:"\w+")?\);/, fn);
  }
  // Bağsız kalemin yazımı menü kilidi altında
  assert.match(actions, /await lockMenu\(tx\);\s*return setSaleItemMenuRemoved\(tx,/);
  // Sitede silme yok: yazım yalnız archived ve categoryKey gönderir
  assert.doesNotMatch(server + read("src/lib/site-menu/item-writes.ts"), /method: "DELETE"|\/delete/);
  const migration = read("drizzle/0114_menuden_kaldir.sql");
  assert.equal(migration.trim(), 'ALTER TABLE "sale_items" ADD COLUMN "menu_removed_at" timestamp with time zone;');
  // Çekme ve yazımın yanıtı aynayı yeniler
  const sync = read("src/server/site-menu/sync.ts");
  assert.match(sync, /await mirrorSiteNames\(tx, items, at\);[\s\S]*?await mirrorSiteArchived\(tx, items, at\);/);
  assert.match(sync, /await mirrorSiteNames\(tx, \[item\], at\);\s*await mirrorSiteArchived\(tx, \[item\], at\);/);
});

test("kart: onay penceresi, kapalı düğmenin nedeni, görünen metinde iç ad yok", () => {
  const card = read("src/app/panel/urunler/[id]/menu-card.tsx");
  assert.match(card, /<ConfirmDialog[\s\S]*?description=\{archiveConfirmText\(/);
  assert.match(card, /disabled=\{busy \|\| !!archiveReason\}/);
  assert.match(card, /\{archiveReason \? <p className="text-xs leading-5 text-ink-mute">\{archiveReason\}<\/p> : null\}/);
  assert.match(card, /label=\{info\.bound \? "Müşteriye görünen ad" : "Kasada görünen ad"\}/);
  assert.match(card, /label="Menü kategorisi"/);
  const page = read("src/app/panel/urunler/[id]/page.tsx");
  assert.match(page, /if \(link && !ctx\.siteVisible\) return null;/, "sitesiz kapsamda bağlı ürünün kartı yok");
  for (const f of ["src/app/panel/urunler/[id]/menu-card.tsx", "src/lib/site-menu/item-writes.ts", "src/server/actions/urun-menusu.ts"]) {
    assert.doesNotMatch(read(f).replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, ""), /lafmaliyet|ladmin/i, f);
  }
});
