// Kasalara giden ürün görseli (7 Ara 2026): src/lib/menu/urun-gorseli.ts, kasanın menü içeriği (pos-menu.ts), sitenin
// listesindeki görsel (site-menu/schema.ts) ve kopyanın farkı (site-aynasi.ts)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { posMenuContent } from "../src/lib/menu/pos-menu";
import type { BranchMenuItem } from "../src/lib/menu/sale-items";
import { siteKopyaFarki } from "../src/lib/menu/site-aynasi";
import { gorselAdresiSorunu, gorselKaynagi, kasaGorseli, posMenuImageBase, siteGorselAdresi, siteKoku, URUN_GORSEL_MAX } from "../src/lib/menu/urun-gorseli";
import { parseSiteMenuAnswer } from "../src/lib/site-menu/schema";

const SITE = "https://laffogato.net";

test("siteGorselAdresi: site yolu köke eklenir; yalnız sitenin kökünde https; data, başka site, http, // ve uzun adres yok", () => {
  assert.equal(siteGorselAdresi("/menu/studio/latte.webp", SITE), "https://laffogato.net/menu/studio/latte.webp");
  assert.equal(siteGorselAdresi("/gorsel/menu/mnu-0007?v=6f1c2a9d3b40", `${SITE}/`), "https://laffogato.net/gorsel/menu/mnu-0007?v=6f1c2a9d3b40");
  assert.equal(siteGorselAdresi(" https://laffogato.net/menu/studio/latte.webp ", SITE), "https://laffogato.net/menu/studio/latte.webp");
  assert.equal(siteGorselAdresi("HTTPS://LAFFOGATO.NET/menu/a.webp", SITE), "https://laffogato.net/menu/a.webp");
  for (const bad of [
    "https://baska.example/a.webp",
    "https://laffogato.net.example/a.webp",
    "http://laffogato.net/a.webp",
    "//baska.example/a.webp",
    "data:image/webp;base64,AAAA",
    "javascript:alert(1)",
    "menu/a.webp",
    "https://kim:sifre@laffogato.net/a.webp",
    `/${"a".repeat(URUN_GORSEL_MAX)}`,
    "",
  ]) {
    assert.equal(siteGorselAdresi(bad, SITE), null, bad);
  }
  assert.equal(siteGorselAdresi(null, SITE), null);
  assert.equal(siteGorselAdresi("/a.webp", "http://laffogato.net"), null, "site https değilse görsel yok");
  assert.equal(siteGorselAdresi("/a.webp", ""), null);
});

test("imageBase sitenin kökü; site https değilse null", () => {
  assert.equal(posMenuImageBase(SITE), "https://laffogato.net/");
  assert.equal(posMenuImageBase("https://laffogato.net/"), "https://laffogato.net/");
  assert.equal(posMenuImageBase("http://laffogato.net"), null);
  assert.equal(siteKoku("bozuk"), null);
});

test("elle girilen adresin sorunu: boş, https değil, başka site, uzun; laffogato.net'teki adres geçer", () => {
  assert.equal(gorselAdresiSorunu("https://laffogato.net/menu/studio/latte.webp", SITE), null);
  assert.match(gorselAdresiSorunu("  ", SITE)!, /yapıştırın/);
  assert.match(gorselAdresiSorunu("laffogato.net/a.webp", SITE)!, /https:\/\//);
  assert.match(gorselAdresiSorunu("https://cdn.example/a.webp", SITE)!, /yalnız laffogato\.net/);
  assert.match(gorselAdresiSorunu(`https://laffogato.net/${"a".repeat(URUN_GORSEL_MAX)}`, SITE)!, /çok uzun/);
});

test("kasaya giden görsel: elle verilen önce; yoksa yalnız bağlı kalemde sitenin görseli", () => {
  const site = "https://laffogato.net/menu/studio/latte.webp";
  const elle = "https://laffogato.net/menu/studio/ozel.webp";
  assert.equal(kasaGorseli({ imageUrl: elle, siteMenuId: "mnu-0001" }, site), elle);
  assert.equal(kasaGorseli({ imageUrl: null, siteMenuId: "mnu-0001" }, site), site);
  assert.equal(kasaGorseli({ imageUrl: "  ", siteMenuId: "mnu-0001" }, site), site, "boş adres elle verilmiş sayılmaz");
  assert.equal(kasaGorseli({ imageUrl: null, siteMenuId: null }, site), null, "bağsız kaleme sitenin görseli gitmez");
  assert.equal(kasaGorseli({ imageUrl: elle, siteMenuId: null }, null), elle);
  assert.equal(gorselKaynagi({ imageUrl: elle, siteMenuId: "mnu-0001" }, site), "panel");
  assert.equal(gorselKaynagi({ imageUrl: null, siteMenuId: "mnu-0001" }, site), "site");
  assert.equal(gorselKaynagi({ imageUrl: null, siteMenuId: "mnu-0001" }, null), null);
});

const item = (o: Partial<BranchMenuItem> & { id: number }): BranchMenuItem => ({
  name: `Ürün ${o.id}`,
  categoryId: 1,
  kdvRate: 10,
  isService: false,
  imageKey: null,
  imageUrl: null,
  siteMenuId: null,
  rev: 1,
  onMenu: true,
  customerMenu: false,
  sortOrder: null,
  productId: o.id * 10,
  productIdL: null,
  priceMinor: 10000,
  priceMinorL: 0,
  priceFrom: null,
  updatedAt: null,
  ...o,
});

test("kasanın menü içeriği: bağlı kalemde sitenin görseli (bağla, adla değil), elle verilen önce, bağsızda yalnız elle verilen", () => {
  const content = posMenuContent({
    items: [
      item({ id: 1, name: "Latte", siteMenuId: "mnu-0001" }),
      item({ id: 2, name: "Mocha", siteMenuId: "mnu-0002", imageUrl: "https://laffogato.net/menu/studio/ozel.webp" }),
      // Sitede aynı adlı görselli kalem olsa da bağsız kalem görsel almaz
      item({ id: 3, name: "Latte" }),
      item({ id: 4, name: "Kurabiye", imageUrl: "https://laffogato.net/menu/studio/kurabiye.webp" }),
      // Bağlı ama sitede görseli yok
      item({ id: 5, name: "Çay", siteMenuId: "mnu-0005" }),
    ],
    categories: [{ id: 1, name: "Kahveler", sortOrder: 1 }],
    siteItems: new Map([
      ["mnu-0001", { categoryKey: "espresso", categoryLabel: "Espresso", sortOrder: 1, image: "https://laffogato.net/menu/studio/latte.webp" }],
      ["mnu-0002", { categoryKey: "espresso", categoryLabel: "Espresso", sortOrder: 2, image: "https://laffogato.net/menu/studio/mocha.webp" }],
      ["mnu-0005", { categoryKey: "cay", categoryLabel: "Çay", sortOrder: 1, image: null }],
    ]),
    siteCategories: [{ key: "espresso", label: "Espresso" }],
  });
  assert.deepEqual(
    content.items.map((i) => [i.id, i.image]),
    [
      ["1", "https://laffogato.net/menu/studio/latte.webp"],
      ["2", "https://laffogato.net/menu/studio/ozel.webp"],
      ["3", null],
      ["4", "https://laffogato.net/menu/studio/kurabiye.webp"],
      ["5", null],
    ],
  );
});

test("sitenin listesindeki görsel: site yolu ya da http(s) adresi saklanır; data, // ve bozuk değer yok sayılır, kalem yine okunur", () => {
  const base = { id: "mnu-0001", name: "Latte", categoryKey: "espresso", categoryLabel: "Espresso", priceMinor: 18000, priceMinorL: 0, isActive: true, sortOrder: 1, updatedAt: "2026-12-07T08:00:00.000Z" };
  const read = (image: unknown) => parseSiteMenuAnswer({ item: { ...base, image } });
  assert.equal(read("/menu/studio/latte.webp")?.image, "/menu/studio/latte.webp");
  assert.equal(read("https://laffogato.net/menu/studio/latte.webp")?.image, "https://laffogato.net/menu/studio/latte.webp");
  for (const bad of ["data:image/webp;base64,AAAA", "//baska.example/a.webp", "latte.webp", 42, "x".repeat(600)]) {
    const r = read(bad);
    assert.ok(r, `kalem okunur: ${String(bad).slice(0, 20)}`);
    assert.equal("image" in r!, false, String(bad).slice(0, 20));
  }
  const yok = parseSiteMenuAnswer({ item: base });
  assert.equal(yok && "image" in yok, false, "gelmeyen alan kopyada yer almaz (eski biçim aynı)");
  assert.equal(read(null) && "image" in read(null)!, false);
});

test("kopyanın farkı: görseli değişen, gelen ya da giden bağlı kalem işaretlenir; aynı görsel hiçbir şey yapmaz", () => {
  const it = (id: string, image?: string) => ({ id, categoryKey: "espresso", categoryLabel: "Espresso", sortOrder: 1, ...(image ? { image } : {}) });
  const cats = [{ key: "espresso", label: "Espresso" }];
  // 0.61.0'dan önceki kopyada görsel yok: ilk çekmede görselli her kalem işaretlenir (tek seferlik aktarım)
  assert.deepEqual(siteKopyaFarki({ items: [it("mnu-0001"), it("mnu-0002")], categories: cats }, { items: [it("mnu-0001", "/a.webp"), it("mnu-0002")], categories: cats }), {
    kalem: ["mnu-0001"],
    kategori: [],
  });
  const once = { items: [it("mnu-0001", "/a.webp"), it("mnu-0002", "/b.webp")], categories: cats };
  assert.deepEqual(siteKopyaFarki(once, once), { kalem: [], kategori: [] }, "tekrar çalışınca hiçbir şey değişmez");
  assert.deepEqual(siteKopyaFarki(once, { items: [it("mnu-0001", "/a2.webp"), it("mnu-0002")], categories: cats }), { kalem: ["mnu-0001", "mnu-0002"], kategori: [] });
});

test("sitenin çekmesi elle verilen görsele yazmaz: image_url'e yalnız ürün kartının eylemi yazar", () => {
  const root = join(__dirname, "..", "src");
  for (const f of ["server/site-menu/sync.ts", "lib/menu/site-aynasi.ts"]) {
    assert.doesNotMatch(readFileSync(join(root, f), "utf8"), /imageUrl|image_url/, f);
  }
  const yazanlar = ["server/menu/sale-items.ts"].filter((f) => /set\(\{ imageUrl/.test(readFileSync(join(root, f), "utf8")));
  assert.deepEqual(yazanlar, ["server/menu/sale-items.ts"]);
});
