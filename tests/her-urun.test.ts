// HER-ÜRÜN panel payı ("kasalardaki her ürün ladmin'de görünsün, her şey bağlı olsun"): Site menüsü › Yalnız sitede'nin
// toplu açması (bulkNewFromSite), kasanın gün sonuyla gelen yerel ürün listesi (K7, `localProducts`: okuma, panelle
// karşılaştırma, "Panele al" ön dolumu, "Bağla" hedefleri) ve Ürünler'in Şubesiz sayacı; ekran ve uç kuralları kaynaktan.
// Veritabanıyla: kasada-var-db.test.ts ve site-urun-acma-db.test.ts (toplu açma).
// Çalıştırma: npx tsx --test tests/her-urun.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  baglaHedefleri,
  kasadaVarSatirlari,
  panelAdi,
  panelUrunEtiketi,
  paneleAlTaslagi,
  posYerelUrunlerKey,
  readLocalProducts,
  readSaklananYerelUrunler,
  type YerelUrun,
} from "../src/lib/asilpos/yerel-urunler";
import { createPosMappingIndex } from "../src/lib/calc/pos-paste";
import { bulkNewFromSite, bulkSiteIssue, type NewFromSiteDraft } from "../src/lib/site-menu/new-product";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

// ---------------------------------------------------------------- Hepsini panelde aç ve bağla

const draft = (siteMenuId: string, name: string, over: Partial<NewFromSiteDraft> = {}): NewFromSiteDraft => ({
  siteMenuId,
  name,
  categoryId: 1,
  categorySource: "name",
  rows: [{ slot: "M", size: "Tek", priceMinor: 16_000 }],
  pair: null,
  ...over,
});

test("toplu açma: ön dolumu eksiksiz kalemler açılır; kategorisiz, fiyatsız, panelde aynı ad + boy, bekleyen öneri ve listede çift atlanır", () => {
  const drafts = [
    draft("mnu-0001", "Medine Tatlısı"),
    draft("mnu-0002", "Banana Smoothie", {
      rows: [
        { slot: "M", size: "M", priceMinor: 21_000 },
        { slot: "L", size: "L", priceMinor: 23_000 },
      ],
    }),
    draft("mnu-0003", "Muz Magnolia", { categoryId: null, categorySource: null }),
    draft("mnu-0004", "Boş", { rows: [] }),
    draft("mnu-0005", "ICE LATTE", { rows: [{ slot: "M", size: "M", priceMinor: 17_000 }] }),
    draft("mnu-0006", "Dubai Magnolia"),
    draft("mnu-0007", "medine  tatlısı"),
  ];
  const items = drafts.map((d) => ({ id: d.siteMenuId, name: `${d.name} (site)` }));
  const products = [{ name: "Ice Latte", size: "M" }];
  const pending = [{ name: "Dubai Magnolia", size: "Tek" as const, by: "Ayşe" }];
  const r = bulkNewFromSite(drafts, items, products, pending, []);
  assert.deepEqual(
    r.ready.map((x) => [x.siteMenuId, x.name, x.rows.map((y) => y.size)]),
    [
      ["mnu-0001", "Medine Tatlısı", ["Tek"]],
      ["mnu-0002", "Banana Smoothie", ["M", "L"]],
    ],
  );
  const why = Object.fromEntries(r.skipped.map((x) => [x.siteMenuId, x.reason]));
  assert.match(why["mnu-0003"], /kategorisi tahmin edilemedi/);
  assert.equal(why["mnu-0004"], "sitede fiyatı yok");
  assert.match(why["mnu-0005"], /“Ice Latte · M” panelde zaten var/);
  assert.match(why["mnu-0006"], /Ayşe'nin bekleyen yeni ürün önerisi var/);
  assert.match(why["mnu-0007"], /toplu listede aynı ad ve boyda/);
  // Atlananın adı sitedeki ad
  assert.equal(r.skipped[0].siteName, "Muz Magnolia (site)");
});

test("toplu açma: önerisi olan, sitede aynı adlı başka kalemi bağlı olan, menüden kaldırılmış ve menüde olmayan kalem atlanır", () => {
  const drafts = [
    draft("mnu-0032", "Sürpriz İçecek"),
    draft("mnu-0088", "Elma", { rows: [{ slot: "M", size: "M", priceMinor: 25_000 }, { slot: "L", size: "L", priceMinor: 27_000 }] }),
    draft("mnu-0090", "Eski Kurabiye"),
    draft("mnu-0091", "Yaz Kokteyli"),
    draft("mnu-0092", "Protein Shake"),
    draft("mnu-0093", "Medine Tatlısı"),
  ];
  const items = [
    { id: "mnu-0032", name: "Sürpriz İçecek" },
    { id: "mnu-0049", name: "Elma" },
    { id: "mnu-0088", name: "Elma" },
    { id: "mnu-0090", name: "Eski Kurabiye", archived: true },
    { id: "mnu-0091", name: "Yaz Kokteyli", onMenu: false },
    { id: "mnu-0092", name: "Protein Shake" },
    { id: "mnu-0093", name: "Medine Tatlısı" },
  ];
  const products = [
    { id: 140, name: "Surprise", size: "M", link: null },
    { id: 54, name: "Apple", size: "M", link: { siteMenuId: "mnu-0049" } },
    { id: 60, name: "Protein Shake", size: "L", link: null },
  ];
  // Eski adla (Surprise) ve aynı adın başka boyuyla (Protein Shake · L) önerilen ürünler
  const suggestions = [
    { siteMenuId: "mnu-0032", productId: 140 },
    { siteMenuId: "mnu-0092", productId: 60 },
  ];
  const r = bulkNewFromSite(drafts, items, products, [], suggestions);
  assert.deepEqual(
    r.ready.map((x) => x.siteMenuId),
    ["mnu-0093"],
  );
  const why = Object.fromEntries(r.skipped.map((x) => [x.siteMenuId, x.reason]));
  assert.match(why["mnu-0032"], /^önerisi var: Surprise · M; .*Öneriler sekmesinden bağlayın$/);
  assert.match(why["mnu-0092"], /^önerisi var: Protein Shake · L/);
  assert.match(why["mnu-0088"], /sitede aynı adlı başka kalem \(mnu-0049\) panelde “Apple · M” ürününe bağlı/);
  assert.match(why["mnu-0090"], /menüden kaldırılmış/);
  assert.match(why["mnu-0091"], /sitede menüde değil/);
  // Kalemin kendi öteki yuvasına bağlı ürün "aynı adlı başka kalem" sayılmaz
  assert.equal(bulkSiteIssue("mnu-0049", items, products, []), null);
});

test("toplu açma: ekran düğmesi, onay penceresi ve sunucu eylemi (liste bir kez; her kalem kendi işleminde)", () => {
  const ui = read("src/app/panel/urunler/site/site-menu-matching.tsx");
  assert.match(ui, /Hepsini panelde aç ve bağla/);
  assert.match(ui, /bulkNewFromSite\(drafts, items, products, pendingNew, suggestions\)/);
  assert.match(ui, /i \+= BULK_NEW_FROM_SITE_CHUNK/, "ekran parça parça gönderir");
  assert.match(ui, /fiyat hiçbir yerde değişmez/);
  const action = read("src/server/actions/site-menu.ts");
  assert.match(action, /export async function createAllProductsFromSite/);
  assert.match(action, /const site = await fetchListOrFail\("hiçbir ürün açılmadı"\);/);
  assert.match(action, /\.max\(BULK_NEW_FROM_SITE_CHUNK/);
  assert.match(action, /const issue = bulkSiteIssue\(data\.siteMenuId, site\.items, products, suggestions\);/, "sunucu öneri ve aynı ad kuralını yeniden denetler");
  assert.match(action, /createLinkedProducts\(me, data, \{ list: site, action: "Yeni ürün \(siteden, toplu\)" \}\)/);
  assert.match(read("src/server/site-menu/link.ts"), /const list = opts\.list \?\? \(await fetchListOrFail\("ürün açılmadı"\)\);/);
});

// ---------------------------------------------------------------- Kasanın yerel ürünleri (K7)

const urun = (id: string, name: string, over: Partial<YerelUrun> = {}): YerelUrun => ({
  id,
  name,
  category: "Sıcak İçecekler",
  posNames: [name.toLocaleUpperCase("tr-TR")],
  price: 90,
  priceL: null,
  kdv: 10,
  active: true,
  hidden: false,
  twin: null,
  ...over,
});
const liste = (items: YerelUrun[]) => ({ version: 1, at: "2026-12-03T21:12:00.000Z", total: items.length, truncated: 0, twins: items.filter((u) => u.twin).length, items });

test("gün sonu gövdesinden localProducts: yoksa bilinmiyor (undefined), bozuksa null, geçerliyse okunur; an ISO'ya iner", () => {
  assert.equal(readLocalProducts(JSON.stringify({ version: 1, lines: [] })), undefined);
  assert.equal(readLocalProducts("{bozuk"), undefined);
  assert.equal(readLocalProducts(JSON.stringify({ localProducts: null })), undefined);
  assert.equal(readLocalProducts(JSON.stringify({ localProducts: { version: 2, items: [] } })), null);
  assert.equal(readLocalProducts(JSON.stringify({ localProducts: { ...liste([urun("01J", "Papatya Çayı", { posNames: [] })]) } })), null, "satır adı yok");
  const ok = readLocalProducts(JSON.stringify({ localProducts: { ...liste([urun("01JC", "  Papatya   Çayı ")]), at: "2026-12-03T21:12:00Z", extra: 1 } }));
  assert.ok(ok, "okundu");
  assert.equal(ok.at, "2026-12-03T21:12:00.000Z");
  assert.equal(ok.items[0].name, "Papatya Çayı");
  // Boş liste "yerel ürün yok" demektir (bilinmiyor değil)
  assert.deepEqual(readLocalProducts(JSON.stringify({ localProducts: liste([]) }))?.items, []);
  assert.equal(posYerelUrunlerKey("tuzla"), "pos_yerel_urunler:tuzla");
  assert.equal(readSaklananYerelUrunler({ ...liste([]) }), null, "alındı anı yoksa okunmaz");
  assert.equal(readSaklananYerelUrunler({ ...liste([]), alindi: "2026-12-03T21:13:00.000Z" })?.alindi, "2026-12-03T21:13:00.000Z");
});

test("panelle karşılaştırma: satır adları bağlıysa listede yok; ikizli ürün eylemsiz; aynı adlı panel ürünü Bağla; yoksa Panele al", () => {
  const items = [
    urun("a", "Papatya Çayı"),
    urun("b", "Ihlamur", { posNames: ["IHLAMUR"] }),
    urun("c", "Kenya Granola"),
    urun("d", "LOTUS MAGNOLYA", { twin: { source: "laffogato", name: "Lotus Magnolia", siteMenuId: "mnu-0123", panelId: null, count: 1, hidden: false } }),
    urun("e", "Karaoke Saat", { posNames: ["KARAOKE SAAT"] }),
  ];
  const mapping = createPosMappingIndex([
    { posName: "IHLAMUR", productId: 7, isService: false },
    { posName: "KARAOKE SAAT", productId: null, isService: true },
  ]);
  const r = kasadaVarSatirlari("tuzla", liste(items), (n) => mapping.get(n), [{ id: 9, name: "kenya  granola", size: "Tek", active: true }]);
  assert.equal(r.bagli, 2, "eşleştirilmiş ad ve HİZMET bağlı sayılır");
  assert.deepEqual(
    r.satirlar.map((x) => [x.urun.id, x.durum, x.acik]),
    [
      ["a", "yok", ["PAPATYA ÇAYI"]],
      ["c", "ayni-ad", ["KENYA GRANOLA"]],
      ["d", "ikiz", ["LOTUS MAGNOLYA"]],
    ],
  );
  assert.deepEqual(
    r.satirlar[1].ayniAd.map((p) => p.id),
    [9],
  );
});

test("panelle karşılaştırma: benzer adlı panel ürünü Panele al'da uyarılır; pasif ürün etiketinde yazılır", () => {
  const r = kasadaVarSatirlari("tuzla", liste([urun("m", "LOTUS MAGNOLYA", { posNames: ["LOTUS MAGNOLYA"] })]), () => undefined, [
    { id: 3, name: "Lotus Magnolia", size: "Tek", active: false },
    { id: 4, name: "Latte", size: "M", active: true },
  ]);
  assert.equal(r.satirlar[0].durum, "yok");
  assert.deepEqual(
    r.satirlar[0].benzer.map((p) => p.id),
    [3],
  );
  assert.equal(panelUrunEtiketi(r.satirlar[0].benzer[0]), "Lotus Magnolia · Tek (pasif)");
});

test("Panele al ön dolumu: büyük harfli ad sadeleşir; iki adlı üründe M ve L kasanın fiyatıyla; kategori adıyla", () => {
  const cats = [
    { id: 1, name: "Sıcak içecekler" },
    { id: 2, name: "Tatlılar" },
  ];
  const iki = paneleAlTaslagi(urun("x", "BİTKİ ÇAYI", { posNames: ["BİTKİ ÇAYI M", "BİTKİ ÇAYI L"], price: 90, priceL: 110 }), cats);
  assert.deepEqual(iki, {
    name: "Bitki Çayı",
    categoryId: 1,
    rows: [
      { posName: "BİTKİ ÇAYI M", size: "M", price: 90 },
      { posName: "BİTKİ ÇAYI L", size: "L", price: 110 },
    ],
  });
  const tek = paneleAlTaslagi(urun("y", "Java House Cinnamon", { category: "Atıştırmalık", price: 169, posNames: ["JAVA HOUSE CINNAMON"] }), cats);
  assert.deepEqual(tek, { name: "Java House Cinnamon", categoryId: null, rows: [{ posName: "JAVA HOUSE CINNAMON", size: "Tek", price: 169 }] });
  assert.equal(panelAdi("su (pet)"), "su (pet)", "küçük harfli ad olduğu gibi");
  assert.equal(panelAdi("İÇLİ KÖFTE"), "İçli Köfte");
});

test("Bağla hedefleri: M adı M'ye, L adı L'ye; tek adlıda tek ürün ya da Tek boy; bulunamayan null", () => {
  const ayni = [
    { id: 1, name: "Latte", size: "M", active: true },
    { id: 2, name: "Latte", size: "L", active: true },
  ];
  const iki = urun("l", "Latte", { posNames: ["LATTE M", "LATTE L"], priceL: 120 });
  assert.deepEqual(baglaHedefleri(iki, ["LATTE L"], ayni), [{ posName: "LATTE L", productId: 2 }]);
  assert.deepEqual(baglaHedefleri(iki, ["LATTE M", "LATTE L"], [ayni[0]]), [
    { posName: "LATTE M", productId: 1 },
    { posName: "LATTE L", productId: null },
  ]);
  const tek = urun("t", "Su", { posNames: ["SU"] });
  assert.deepEqual(baglaHedefleri(tek, ["SU"], [{ id: 5, name: "Su", size: "M", active: true }]), [{ posName: "SU", productId: 5 }]);
  assert.deepEqual(baglaHedefleri(tek, ["SU"], ayni), [{ posName: "SU", productId: null }], "iki boylu panel ürünü: elle");
});

test("gün sonu ucu listeyi şubenin satırına yazar; okunamazsa ya da yazılamazsa gün yine 200; Panele al kurallı", () => {
  const status = read("src/server/asilpos/status.ts");
  assert.match(status, /const yerel = readLocalProducts\(input\.body\);\n\s+if \(yerel\) await saveYerelUrunler\(db, branchId, yerel, now\);/);
  assert.match(status, /kasanın ürün listesi yazılamadı/);
  const kayit = read("src/server/asilpos/yerel-urunler-kayit.ts");
  assert.match(kayit, /where coalesce\(integration_state\.value ->> 'at', ''\) <= excluded\.value ->> 'at'/);
  const core = read("src/server/asilpos/yerel-urunler.ts");
  // Kasası menüyü panelden de alan şubede ürün menüye girmez (kasada ikizi açılırdı)
  assert.match(core, /const onMenu = kaynak === "site";/);
  assert.match(core, /branches: onMenu \? \[input\.branchId\] : \[\]/);
  assert.match(core, /if \(urun\.twin\)\s+throw new UserError/);
  // Bağlı satır adı yeni ürüne taşınmaz: kilit altında okunur; ekran yalnız bağsız satırları gönderir
  assert.match(core, /await lockNewProducts\(tx\);\n[\s\S]*?const bagli = rows\.find\(\(r\) => bagliMi\(mappings\.get\(r\.posName\)\)\);/);
  assert.match(read("src/app/panel/urunler/kasada/kasada-var.tsx"), /rows: d\.rows\.filter\(\(r\) => satir\.acik\.includes\(r\.posName\)\)/);
  // Fiyat istemciden değil kasanın listesinden
  assert.match(core, /const price = i === 1 \? urun\.priceL : urun\.price;/);
  const page = read("src/app/panel/urunler/page.tsx");
  assert.match(page, /href="\/panel\/urunler\/kasada"/);
});

test("Şubesiz sayacı listenin gösterdiği kadar (pasifler yalnız Pasifleri göster açıkken)", () => {
  const table = read("src/app/panel/urunler/products-table.tsx");
  assert.match(table, /const unassignedCount = unassignedFilter \? rows\.filter\(\(r\) => r\.branches\?\.unassigned && \(includeInactive \|\| r\.active\)\)\.length : 0;/);
});
