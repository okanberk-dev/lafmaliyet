// Ürünler › Yeni ürün › "Sitede de satılsın" (B2; docs/SITE-MENU.md › Sitede de satılsın), saf kısım: sitenin okuma
// yanıtının yeni isteğe bağlı alanları (homeBranch, categories, writes.create), seçeneğin görünme koşulu, gövde,
// aynı ad kuralı, boy satırları ve metinler. Veritabanı ve sahte siteyle akış: tests/site-urun-ekle-db.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  buildCreateBody,
  createdNotice,
  createFailureMessage,
  createRows,
  isUnknownOutcome,
  otherBranchMessage,
  SITE_CREATE_TIMEOUT,
  SITE_CREATE_UNREACHABLE,
  siteAdminHref,
  siteCreateKasaNote,
  siteCreateLabel,
  siteCreateOption,
  siteNameKey,
  siteScopeAllowed,
  siteNameTaken,
  siteOnlyMessage,
  validSitePrice,
} from "../src/lib/site-menu/create";
import { parseSiteMenuList } from "../src/lib/site-menu/schema";

const item = { id: "mnu-0001", name: "Latte", categoryKey: "espresso", categoryLabel: "Espresso", priceMinor: 18_500, priceMinorL: 20_500, isActive: true, sortOrder: 1, updatedAt: "2026-11-29T10:00:00.000Z" };
const base = { version: 1, now: "2026-11-29T10:00:00.000Z", items: [item] };

test("okuma: homeBranch, categories ve writes.create isteğe bağlı; yoksa eski site gibi", () => {
  const old = parseSiteMenuList(base);
  assert.equal(old.writesCreate, false);
  assert.equal(old.homeBranch, null);
  assert.deepEqual(old.categories, []);
  const full = parseSiteMenuList({
    ...base,
    homeBranch: "tuzla",
    categories: [
      { key: "espresso", label: "Espresso bazlı" },
      { key: "soguk", label: " Soğuk kahveler ", extra: 1 },
    ],
    writes: { expect: true, branchPrice: true, create: true, gelecekte: true },
    yeniAlan: { x: 1 },
  });
  assert.equal(full.writesCreate, true);
  assert.equal(full.writesExpect, true);
  assert.equal(full.homeBranch, "tuzla");
  // Etiket kırpılır, tanınmayan alan atılır
  assert.deepEqual(full.categories, [
    { key: "espresso", label: "Espresso bazlı" },
    { key: "soguk", label: "Soğuk kahveler" },
  ]);
  assert.equal("yeniAlan" in full, false);
});

test("okuma: bozuk kategori listesi ya da şube yok sayılır, liste yine kabul edilir", () => {
  const twice = parseSiteMenuList({ ...base, categories: [{ key: "a", label: "A" }, { key: "a", label: "B" }], homeBranch: "Tuzla Şube" });
  assert.deepEqual(twice.categories, []);
  assert.equal(twice.homeBranch, null);
  assert.deepEqual(parseSiteMenuList({ ...base, categories: [{ key: "A B", label: "x" }] }).categories, []);
  assert.deepEqual(parseSiteMenuList({ ...base, categories: "espresso" }).categories, []);
  assert.equal(parseSiteMenuList({ ...base, writes: { create: "evet" } }).writesCreate, false);
  assert.equal(parseSiteMenuList({ ...base, writes: "hepsi" }).writesCreate, false);
});

test("seçenek: site bağı yoksa hiç yok, eski sitede tek cümle, duyurulunca ve kategori gelince var", () => {
  const categories = [{ key: "espresso", label: "Espresso" }];
  // Şube adları panelin şube listesinden (uydurma adlar: ad koda gömülü değil)
  const branches = [
    { id: "tuzla", name: "Ana Köşk" },
    { id: "marina", name: "Yan Şube" },
  ];
  const view = { configured: true, writesCreate: true, categories, homeBranch: "tuzla", scope: "hepsi", branches };
  assert.equal(siteCreateOption({ ...view, configured: false }).kind, "hidden");
  assert.equal(siteCreateOption({ ...view, writesCreate: false }).kind, "unsupported");
  assert.equal(siteCreateOption({ ...view, categories: [] }).kind, "unsupported");
  // Ana şubeyi duyurmayan (eski) site ya da panelde olmayan ana şube: seçenek yok
  assert.equal(siteCreateOption({ ...view, homeBranch: null }).kind, "unsupported");
  assert.equal(siteCreateOption({ ...view, homeBranch: "kosk" }).kind, "unsupported");
  assert.deepEqual(siteCreateOption(view), { kind: "available", categories, homeName: "Ana Köşk" });
  assert.deepEqual(siteCreateOption({ ...view, scope: "tuzla" }), { kind: "available", categories, homeName: "Ana Köşk" });
  assert.deepEqual(siteCreateOption({ ...view, scope: "marina" }), { kind: "other-branch", homeName: "Ana Köşk" });
});

test("seçenek bu adımda yalnız ana şube için: Tümü ya da ana şube; başka şubede tek cümle", () => {
  assert.equal(siteScopeAllowed("hepsi", "tuzla"), true);
  assert.equal(siteScopeAllowed("tuzla", "tuzla"), true);
  assert.equal(siteScopeAllowed("marina", "tuzla"), false);
  assert.equal(siteScopeAllowed("online", "tuzla"), false);
  assert.equal(siteScopeAllowed("hepsi", null), false);
  assert.equal(otherBranchMessage("Ana Köşk"), "Bu seçenek şimdilik yalnız Ana Köşk için. Bu şubenin ürününü kasadan ya da telefondan (AsilPOS Uzaktan) ekleyin.");
  assert.equal(siteCreateKasaNote("Ana Köşk"), "AsilPOS kasaları menüyü siteden aldığı için ürün Ana Köşk kasasına da gelir.");
  assert.equal(siteCreateLabel("Ana Köşk"), "Sitede de satılsın (Ana Köşk: web ve uygulama)");
});

test("gövde sözleşmedeki sırayla; ad ve kullanıcı adı temizlenir", () => {
  const body = buildCreateBody({
    requestId: "7f9c2b1e-1111-4222-8333-444455556666",
    actor: "  Deneme   Kişi ",
    name: "  Fıstıklı   Latte ",
    categoryKey: "espresso",
    priceMinor: 19_000,
    priceMinorL: 21_000,
    taxRatePct: null,
    onMenu: true,
  });
  assert.deepEqual(Object.keys(body), ["requestId", "actor", "name", "categoryKey", "priceMinor", "priceMinorL", "taxRatePct", "onMenu"]);
  assert.equal(body.name, "Fıstıklı Latte");
  assert.equal(body.actor, "Deneme Kişi");
  assert.equal(buildCreateBody({ ...body, actor: "" }).actor, "Panel");
});

test("aynı ad: Türkçe büyük / küçük harf ve boşluk farkı gözetilmez, aksan ayrı ad sayılır (sitenin kuralı)", () => {
  assert.equal(siteNameKey("  FISTIKLI   LATTE "), siteNameKey("fıstıklı latte"));
  assert.equal(siteNameKey("İncir"), "incir");
  const items = [{ id: "mnu-0100", name: "Fıstıklı Latte" }];
  assert.deepEqual(siteNameTaken("FISTIKLI latte", items), items[0]);
  assert.equal(siteNameTaken("Fistikli Latte", items), null);
  assert.equal(siteNameTaken("   ", items), null);
});

test("boy satırları: L fiyatı varsa M ve L, yoksa tek fiyat seçilen boyda (yuva M)", () => {
  assert.deepEqual(createRows(21_000, "Tek"), [
    { slot: "M", size: "M" },
    { slot: "L", size: "L" },
  ]);
  assert.deepEqual(createRows(0, "Tek"), [{ slot: "M", size: "Tek" }]);
  assert.deepEqual(createRows(0, "L"), [{ slot: "M", size: "L" }]);
});

test("fiyat sitenin kuralına uyar: kuruşu tam, 0'dan büyük, tavanın altında", () => {
  assert.equal(validSitePrice(19_000), true);
  assert.equal(validSitePrice(0), false);
  assert.equal(validSitePrice(-5), false);
  assert.equal(validSitePrice(1.5), false);
  assert.equal(validSitePrice(100_000_001), false);
});

test("hata metinleri: ulaşılamadı hiçbir şey yazmaz, zaman aşımı yeniden denemeyi güvenli söyler", () => {
  assert.equal(createFailureMessage({ kind: "network" }), SITE_CREATE_UNREACHABLE);
  assert.match(SITE_CREATE_UNREACHABLE, /^Siteye ulaşılamadı; ürün eklenmedi\. Tekrar dene\.$/);
  assert.equal(createFailureMessage({ kind: "timeout" }), SITE_CREATE_TIMEOUT);
  assert.match(SITE_CREATE_TIMEOUT, /açılmış olabilir.*Tekrar dene güvenlidir/);
  assert.equal(createFailureMessage({ kind: "http", status: 503 }), SITE_CREATE_UNREACHABLE);
  assert.match(createFailureMessage({ kind: "http", status: 400, field: "categoryKey" }), /sitenin kategorisi/);
  assert.match(createFailureMessage({ kind: "http", status: 404 }), /güncel değil/);
  assert.match(createFailureMessage({ kind: "http", status: 403 }), /panelin anahtarı/);
  assert.equal(isUnknownOutcome({ kind: "timeout" }), true);
  assert.equal(isUnknownOutcome({ kind: "network" }), true);
  assert.equal(isUnknownOutcome({ kind: "http", status: 502 }), true);
  assert.equal(isUnknownOutcome({ kind: "http", status: 409, error: "duplicate_name" }), false);
  assert.equal(isUnknownOutcome({ kind: "http", status: 400 }), false);
  const only = siteOnlyMessage("“Latte · M” panelde zaten var.");
  assert.match(only, /^Ürün sitede açıldı ama panelde açılamadı: “Latte · M” panelde zaten var\. /);
  assert.match(only, /Site menüsü › Yalnız sitede/);
  assert.match(only, /Panelde aç ve bağla/);
});

test("başarı bildirimi yansıma süresini söyler, kesin süre vermez; sitenin paneline bağlantı", () => {
  const n = createdNotice("Fıstıklı Latte", { onMenu: true, recovered: false, homeName: "Ana Köşk" });
  assert.match(n.title, /^Fıstıklı Latte sitede de açıldı/);
  assert.match(n.description, /^Web ve uygulama \(Ana Köşk\): webde hemen, uygulamada birkaç dakika içinde görünür\./);
  assert.match(n.description, /AsilPOS kasaları menüyü siteden aldığı için ürün Ana Köşk kasasına da gelir, gün açıkken birkaç dakika içinde\./);
  assert.match(n.description, /sitenin panelini/);
  assert.doesNotMatch(n.description, /\d/);
  const hidden = createdNotice("Fıstıklı Latte", { onMenu: false, recovered: false, homeName: "Ana Köşk" });
  assert.match(hidden.title, /menüde gizli/);
  assert.match(hidden.description, /AsilPOS kasaları menüyü siteden aldığı için ürün Ana Köşk kasasına da gelir\./);
  assert.match(createdNotice("Fıstıklı Latte", { onMenu: true, recovered: true, homeName: "Ana Köşk" }).title, /ilk denemede/);
  assert.equal(siteAdminHref("https://site.test/", "mnu-0100"), "https://site.test/admin/menu/mnu-0100/duzenle");
});

test("pencere: seçenek kapalıyken bugünkü createProduct, açıkken createProductOnSite; istek kimliği pencere açıkken sabit", () => {
  const src = readFileSync("src/app/panel/urunler/new-product.tsx", "utf8");
  assert.match(src, /createProduct\(\{ name, size, categoryId, price: p, copyFromId/);
  assert.match(src, /createProductOnSite\(/);
  assert.match(src, /const \[requestId\] = useState\(\(\) => crypto\.randomUUID\(\)\)/);
  assert.match(src, /title=\{siteCreateLabel\(site\.option\.homeName\)\}/);
  assert.match(src, /otherBranchMessage\(site\.option\.homeName\)/);
  assert.match(src, /\$\{siteCreateKasaNote\(site\.option\.homeName\)\}/);
  // Eylem yöneticinin ve sunucu yeniden denetler
  const action = readFileSync("src/server/actions/site-menu.ts", "utf8");
  assert.match(action, /export async function createProductOnSite[\s\S]*?await requireAdmin\(\)/);
});
