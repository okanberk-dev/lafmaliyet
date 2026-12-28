// Bildirim balonlarının yeri (components/ui/toast-layout.ts): telefonda alt menünün üstünde, pencere açıkken
// ekranın üst kenarında, tablette üst çubuğun altında.
// Çalıştırma: npx tsx --test tests/toast-layout.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ABOVE_NAV_OFFSET, BELOW_TOPBAR_OFFSET, kartinPayi, SCREEN_EDGE_OFFSET, toastLayout, type ToastScene } from "../src/components/ui/toast-layout";

import { altCubuklari } from "./helpers/alt-cubuk";

const phone: ToastScene = { phone: true, belowLg: true, shell: true, modal: false, keyboard: false, bottomBar: false, coded: false };
const tablet: ToastScene = { ...phone, phone: false };
const desktop: ToastScene = { ...phone, phone: false, belowLg: false };

test("Telefonda panelde altta, alt menünün üstünde ('Geri al' başparmağın yetiştiği yerde)", () => {
  const l = toastLayout(phone);
  assert.equal(l.position, "bottom-center");
  assert.equal(l.offset.bottom, ABOVE_NAV_OFFSET);
});

test("Pencere (alttan açılan sayfa) açıkken üstte, ekranın kenarında: sayfanın başlığını örtmez", () => {
  const l = toastLayout({ ...phone, modal: true });
  assert.equal(l.position, "top-center");
  assert.equal(l.offset.top, SCREEN_EDGE_OFFSET);
  // Masaüstünde pencere ortada; bildirim üstte 16px
  assert.equal(toastLayout({ ...desktop, modal: true }).offset.top, "16px");
});

test("Klavye açıkken ya da altta yüzen çubuk varken üst çubuğun altında", () => {
  // Kodlu uyarı kapatılana kadar durur: altta dururken yüzen "Ekle" düğmesini ve hatırlatmayı da örterdi
  for (const s of [{ ...phone, keyboard: true }, { ...phone, bottomBar: true }, { ...phone, coded: true }]) {
    const l = toastLayout(s);
    assert.equal(l.position, "top-center");
    assert.equal(l.offset.top, BELOW_TOPBAR_OFFSET);
  }
});

test("Tablette (600–1023px dahil) üst çubuğu örtmez; masaüstünde üstte 24px", () => {
  assert.deepEqual(toastLayout(tablet), { position: "top-center", offset: { top: BELOW_TOPBAR_OFFSET, left: "16px", right: "16px" } });
  assert.equal(toastLayout(desktop).offset.top, "24px");
});

test("Panel dışındaki sayfalarda (giriş, QR menü) telefonda üstte", () => {
  const l = toastLayout({ ...phone, shell: false });
  assert.equal(l.position, "top-center");
  assert.equal(l.offset.top, "16px");
});

test("Telefonda altta duran her düğmeli çubuk işaretli: bildirim Kaydet'in üstüne binmez", () => {
  const cubuklar = altCubuklari();
  assert.ok(cubuklar.length >= 10, String(cubuklar.length));
  assert.deepEqual(
    cubuklar.filter((c) => !c.isaretli && !c.muaf).map((c) => `${c.dosya}: ${c.sinif.slice(0, 80)}`),
    [],
    "çubuğa data-bottom-bar yazın (src/components/ui/toast-layout.ts) ya da çubuk değilse tests/helpers/alt-cubuk.ts › DEGIL'e nedeniyle ekleyin",
  );
  for (const f of ["src/app/panel/sayim/stock-form.tsx", "src/components/akmanos/list-table/bulk-selection-bar.tsx", "src/components/magaza/bolumler-arasi.tsx", "src/app/panel/kasa/cash-form.tsx", "src/components/ui/floating-bar.tsx"])
    assert.ok(cubuklar.some((c) => c.dosya === f && c.isaretli), f);
});

test("Telefonda pencere açıkken kodlu kart: pencere kartın altından başlar, içinde yer kalır", () => {
  // Kart 8-122 arasında: pencerenin üstünde kartın altı ve 8 px pay
  assert.equal(kartinPayi(122, 844), 130);
  // Kopya kutusu açık (uzun kart) ya da klavye açık: pencereye en az 14rem kalır
  assert.equal(kartinPayi(500, 640), 640 - 224);
  assert.equal(kartinPayi(300, 260), 36);
  // Çok kısa görünür alanda bugünkü pay
  assert.equal(kartinPayi(120, 200), 8);
});

test("Pencereler kartın payını kullanır; değişken yokken ölçüleri bugünkü gibi", () => {
  const oku = (f: string) => readFileSync(f, "utf8");
  const dialog = oku("src/components/ui/dialog.tsx");
  assert.equal(dialog.match(/max-sm:max-h-\[min\(92dvh,calc\(var\(--vvh,100dvh\)-var\(--bildirim-payi,0\.5rem\)\)\)\]/g)?.length, 2);
  assert.match(oku("src/app/panel/hatirlaticilar/sheet.tsx"), /max-h-\[min\(92dvh,calc\(var\(--vvh,100dvh\)-var\(--bildirim-payi,0\.5rem\)\)\)\]/);
  assert.match(oku("src/app/panel/urunler/filter-sheet.tsx"), /max-h-\[calc\(100dvh-max\(2\.5rem,var\(--bildirim-payi,0px\)\)\)\]/);
});
