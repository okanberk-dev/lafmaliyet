// Menü sayfası (`/panel/menu`; docs/ASILPOS.md › Menü sayfası) çizimle: liste, pencereler ve üstteki durum gerçek
// bileşenlerle sunucuda çizilir; veri kurgudur (gerçeği tests/menu-sayfasi-db.test.ts). Saf sözler burada.
//
// Çalıştırma: npx tsx --test tests/menu-sayfasi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { kasaListesiGuncel, readKasaBildirimi } from "../src/lib/menu/gecis-raporu";
import { buyukDegisim, hepsiEtiketi, kasaDurumu, KAYNAK_CUMLESI, type MenuKalemi, type MenuSayfasi, yalnizKaldirEngeli } from "../src/lib/menu/menu-sayfasi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const bos = async () => ({ ok: true, data: null });
stub("server-only", {});
stub("next/navigation", {
  ...require("next/navigation"),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
  usePathname: () => "/panel/menu",
  useSearchParams: () => new URLSearchParams(),
});
stub("../src/server/actions/menu-sayfasi", { setMenuItemPrice: bos });
stub("../src/server/actions/urun-menusu", { setProductMenuRemoved: bos, setProductSiteCategory: bos });
stub("../src/server/actions/sale-item-branches", { setProductBranch: bos, setProductCustomerMenu: bos, setPanelBranchPrice: bos, cancelPanelBranchPriceRow: bos });

let MenuListesi: typeof import("../src/app/panel/menu/menu-listesi").MenuListesi;
let MenuDurumu: typeof import("../src/app/panel/menu/menu-durumu").MenuDurumu;
let FiyatPenceresi: typeof import("../src/app/panel/menu/fiyat-penceresi").FiyatPenceresi;
let KaldirPenceresi: typeof import("../src/app/panel/menu/menuden-kaldir").KaldirPenceresi;
before(async () => {
  ({ MenuListesi } = await import("../src/app/panel/menu/menu-listesi"));
  ({ MenuDurumu } = await import("../src/app/panel/menu/menu-durumu"));
  ({ FiyatPenceresi } = await import("../src/app/panel/menu/fiyat-penceresi"));
  ({ KaldirPenceresi } = await import("../src/app/panel/menu/menuden-kaldir"));
});

/** Tutar ve tarihteki bölünmez boşluk düz boşluk sayılır */
const duz = (v: string) => v.replace(/\u00a0/g, " ");
const ciz = (n: ReactNode) => duz(renderToStaticMarkup(n));
const metin = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const tuzla = { id: "tuzla", ad: "Tuzla" };
const marina = { id: "marina", ad: "Marina", surum: "0123456789ab", priceMinor: 20_000, priceMinorL: 22_000, engel: null, bekleyen: [], kendi: true };
const fiyat = (priceMinor: number, priceMinorL = 0) => ({ surum: "0123456789ab", priceMinor, priceMinorL, engel: null, bekleyen: [] });
const kalem = (o: Partial<MenuKalemi> & { saleItemId: number; ad: string }): MenuKalemi => ({
  productId: o.saleItemId * 10,
  kategori: "sicak",
  gorsel: null,
  bagli: false,
  priceMinor: 9_000,
  priceMinorL: 0,
  onMenu: true,
  kapali: null,
  fiyat: fiyat(9_000),
  digerleri: [],
  ...o,
});
const latte = kalem({ saleItemId: 1, ad: "Latte", bagli: true, gorsel: "https://gorsel.test/latte.webp", priceMinor: 20_500, priceMinorL: 22_000, fiyat: fiyat(20_500, 22_000), digerleri: [marina] });
const veri: MenuSayfasi = {
  branchId: "tuzla",
  kaynak: "karma",
  isaret: "7.100",
  kasa: { uygulanan: "6.100", kip: "karma", verilen: "7.100", at: "2027-01-02T11:05:00.000Z" },
  raporEngeli: null,
  kategoriler: [
    { key: "tatli", ad: "Tatlı" },
    { key: "sicak", ad: "Sıcak kahveler" },
  ],
  kalemler: [
    kalem({ saleItemId: 3, ad: "Kek", kategori: "tatli" }),
    latte,
    kalem({ saleItemId: 2, ad: "Çay", fiyat: { ...fiyat(5_000), bekleyen: [{ effectiveFrom: "2027-02-01T02:00:00.000Z", priceMinor: 6_000, priceMinorL: 0 }] }, priceMinor: 5_000 }),
    kalem({ saleItemId: 4, ad: "Limonata", onMenu: false, kapali: "her-sube", fiyat: null }),
    kalem({ saleItemId: 5, ad: "Eski", onMenu: false, kapali: "arsiv", fiyat: null }),
  ],
  atlanan: [],
  yalnizSitede: 0,
  kasadaVar: 0,
};

test("liste: kategoriler sırasıyla, satırda görsel, ad ve M / L fiyatı; menüde olmayanlar kapalı bölümde", () => {
  const html = ciz(createElement(MenuListesi, { veri, sube: tuzla }));
  const yazi = metin(html);
  assert.ok(html.indexOf("Tatlı</h2>") < html.indexOf("Sıcak kahveler</h2>"), "kategori sırası verinin sırası");
  assert.match(html, /<img src="https:\/\/gorsel\.test\/latte\.webp" alt=""/);
  assert.match(html, /aria-label="Latte: 205 ₺ \/ 220 ₺, fiyatı değiştir"/);
  assert.match(html, /aria-label="Kek: 90 ₺, fiyatı değiştir"/);
  assert.match(html, /href="\/panel\/urunler\/10"/, "ad ürün kartına gider");
  assert.match(yazi, /1 Şubat 05:00'ten 60 ₺/, "planlı fiyat satırda");
  assert.match(html, /<details(?![^>]* open)[^>]*>/, "bölüm kapalı gelir");
  const olmayan = html.slice(html.indexOf("<details"));
  assert.match(metin(olmayan), /Menüde olmayanlar \(2\)/);
  assert.match(olmayan, /aria-label="Limonata: menüye geri koy"/);
  assert.doesNotMatch(olmayan, /aria-label="Eski: menüye geri koy"/, "kartı arşivli ürünün geri koyması yok");
  assert.doesNotMatch(olmayan, /fiyatı değiştir/);
  assert.match(metin(ciz(createElement(MenuListesi, { veri: { ...veri, kategoriler: [], kalemler: [] }, sube: tuzla }))), /Tuzla menüsünde ürün yok/);
});

test("fiyat penceresi: iki şubede satılan ürün sorar, tek şubede satılan sormaz; engel nedeniyle söylenir", () => {
  const iki = ciz(createElement(FiyatPenceresi, { kalem: latte, sube: tuzla, onClose() {} }));
  assert.match(metin(iki), /Yalnız Tuzla İki şubede de/);
  assert.match(metin(iki), /Değişmez: Marina 200 ₺ \/ 220 ₺/);
  assert.match(iki, /role="radio" aria-checked="true"[^>]*data-value="yalniz"/, "varsayılan yalnız bu şube");
  assert.match(metin(iki), /M fiyatı/);
  assert.match(metin(iki), /önce laffogato\.net'e yazılır/);
  const tek = metin(ciz(createElement(FiyatPenceresi, { kalem: veri.kalemler[0]!, sube: tuzla, onClose() {} })));
  assert.doesNotMatch(tek, /Yalnız Tuzla|L fiyatı/);
  const engelli = kalem({ saleItemId: 9, ad: "Su", fiyat: { ...fiyat(2_000), engel: "Bu şubenin kasası bu ürünü almıyor" } });
  const e = ciz(createElement(FiyatPenceresi, { kalem: engelli, sube: tuzla, onClose() {} }));
  assert.match(metin(e), /Bu şubenin kasası bu ürünü almıyor/);
  assert.doesNotMatch(e, /<input/);
});

test("menüden kaldır: iki şubede satılan üründe yalnız bu şube varsayılan ve öbür şubenin etkilenmediği yazar", () => {
  const iki = metin(ciz(createElement(KaldirPenceresi, { kalem: latte, sube: tuzla, kaynak: "karma", onClose() {} })));
  assert.match(iki, /Yalnız Tuzla İki şubede de/);
  assert.match(iki, /öbür şubelerde satılmaya devam eder/);
  assert.match(iki, /“Menüde olmayanlar” bölümünden geri gelir/);
  const tek = metin(ciz(createElement(KaldirPenceresi, { kalem: veri.kalemler[0]!, sube: tuzla, kaynak: "karma", onClose() {} })));
  assert.match(tek, /Tuzla kasasında satılmaz/);
  assert.doesNotMatch(tek, /Yalnız Tuzla/);
});

test("durum: kasa güncel / gidiyor / almadı; kipin cümlesi ve listede görünmeyenler", () => {
  const now = new Date("2027-01-02T12:00:00.000Z");
  assert.deepEqual(kasaDurumu(veri, now), { ton: "green", etiket: "Kasa listeyi aldı", metin: "Son alış: bugün 14:05." });
  const gidiyor = kasaDurumu({ ...veri, isaret: "8.100" }, new Date("2027-01-03T12:00:00.000Z"));
  assert.equal(gidiyor.etiket, "Değişiklik kasaya gidiyor");
  assert.match(duz(gidiyor.metin), /Birkaç dakika sürer; .*Son alış: 2 Ocak 14:05\./);
  assert.equal(kasaDurumu({ ...veri, kasa: null }, now).ton, "gray");
  assert.equal(kasaDurumu({ ...veri, kaynak: "site" }, now).ton, "gray");
  // Eski kayıtta `verilen` yok: yalnız uygulanana bakılır; bozuk değer okunmaz
  assert.equal(kasaListesiGuncel(readKasaBildirimi({ uygulanan: "7.100", kip: "karma", at: "2027-01-02T11:05:00.000Z" }), "7.100"), true);
  assert.equal("verilen" in readKasaBildirimi({ uygulanan: "7.100", kip: "karma", verilen: "bozuk", at: null })!, false);

  const sade = ciz(createElement(MenuDurumu, { veri, now }));
  assert.doesNotMatch(sade, /role="note"/, "not yalnız gerekince");
  assert.ok(metin(sade).includes(KAYNAK_CUMLESI.karma));
  assert.match(sade, /href="\/panel\/subeler\/tuzla#menu-kaynagi"/);
  const dolu = ciz(createElement(MenuDurumu, { veri: { ...veri, raporEngeli: 3, kasadaVar: 4, yalnizSitede: 2, atlanan: [{ id: 7, ad: "Mocha", neden: "no_main_row", productId: 70 }] }, now }));
  assert.match(metin(dolu), /Menünün kaynağı \(3 engel\)/);
  assert.match(metin(dolu), /Kasada olup panelde olmayan 4 ürün var/);
  assert.match(dolu, /href="\/panel\/urunler\/kasada"/);
  assert.match(metin(dolu), /Sitede olup panelde kartı olmayan 2 ürün var/);
  assert.match(metin(dolu), /Mocha: yalnız L boyu var/);
});

test("menüden kaldır: öbür şube ana şubenin fiyatını izliyorsa yalnız ana şubeden kaldırılamaz, nedeni basmadan yazar", () => {
  const izleyen = { ...latte, digerleri: [{ ...marina, kendi: false }] };
  const html = ciz(createElement(KaldirPenceresi, { kalem: izleyen, sube: tuzla, kaynak: "karma", onClose() {} }));
  assert.match(metin(html), /Marina bu ürünü Tuzla fiyatıyla satıyor\. Önce Fiyatlar'da Marina için kendi fiyatını girin/);
  assert.match(html, /href="\/panel\/urunler\/fiyatlar"/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Menüden kaldır<\/button>/);
  assert.equal(yalnizKaldirEngeli(latte, tuzla), null, "kendi fiyatı var");
  assert.equal(yalnizKaldirEngeli(izleyen, { id: "marina", ad: "Marina" }), null, "ana şube değil");
  assert.equal(yalnizKaldirEngeli({ ...izleyen, bagli: false }, tuzla), null, "yalnız panelde olan üründe fiyat bağı yok");
});

test("büyük değişim: yarıdan çok düşen ya da artan fiyat ikinci basış ister, en büyüğü yazılır", () => {
  assert.equal(buyukDegisim([{ eski: 15_000, yeni: 16_500 }, { eski: 0, yeni: 9_000 }, { eski: 20_000, yeni: 20_000 }]), null);
  assert.deepEqual(buyukDegisim([{ eski: 15_000, yeni: 1_500 }, { eski: 20_000, yeni: 10_000 }]), { eski: 15_000, yeni: 1_500, yuzde: -90 });
  assert.deepEqual(buyukDegisim([{ eski: 10_000, yeni: 15_000 }]), { eski: 10_000, yeni: 15_000, yuzde: 50 });
  assert.equal(buyukDegisim([{ eski: 10_000, yeni: 14_999 }]), null);
});

test("seçimin adı şube sayısıyla", () => {
  assert.equal(hepsiEtiketi(2), "İki şubede de");
  assert.equal(hepsiEtiketi(3), "Bütün şubelerde");
});
