// Bildirim balonlarının yeri (components/ui/toast-layout.ts): telefonda alt menünün üstünde, pencere açıkken
// ekranın üst kenarında, tablette üst çubuğun altında.
// Çalıştırma: npx tsx --test tests/toast-layout.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ABOVE_NAV_OFFSET, BELOW_TOPBAR_OFFSET, hataRolleri, pencereAlani, SCREEN_EDGE_OFFSET, toastLayout, type ToastScene } from "../src/components/ui/toast-layout";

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
  // Kart 8-122 arasında: pencere 122'den 8 px sonra başlar (boyu --vvh - 0.5rem, ekranın altına yaslı)
  assert.equal(pencereAlani(122, 844), 722);
  // Kopya kutusu açık (uzun kart) ya da klavye açık: pencereye en az 14rem kalır
  assert.equal(pencereAlani(500, 640), 232);
  assert.equal(pencereAlani(300, 260), 232);
  // Çok kısa görünür alanda bugünkü boyu
  assert.equal(pencereAlani(120, 200), 200);
});

test("İki parmakla yakınlaştırılmışken pencere yeniden ölçülmez; ölçek 1'e dönünce ölçülür", () => {
  // 390x844 telefon, kartın altı 101: yakınlaştırınca görünür alan küçülür ama ekranda yer daralmaz
  assert.equal(pencereAlani(101, 844, 1), 743);
  assert.equal(pencereAlani(101, 422, 2), null);
  assert.equal(pencereAlani(101, 301, 2.8), null);
  // Klavye açıkken ölçek 1'dir; kimi tarayıcı tam 1 vermez
  assert.equal(pencereAlani(101, 844, 1.0001), 743);
  assert.equal(pencereAlani(101, 500, 1), 399);
  // bottom-nav.tsx kök --vvh'yi aynı sınırla bırakır
  const kaynak = (f: string) => readFileSync(`src/components/${f}`, "utf8");
  assert.match(kaynak("ui/toast-layout.ts"), /olcek > 1\.01 \? null/);
  assert.match(kaynak("panel/bottom-nav.tsx"), /if \(vv\.scale > 1\.01\) return;/);
  assert.match(kaynak("ui/toaster.tsx"), /const alan = pencereAlani\(kartAlti\(el\), vv\?\.height \?\? window\.innerHeight, vv\?\.scale\);\s*if \(alan !== null\) daralan\.style\.setProperty\("--vvh"/);
});

test("Alttan açılan sayfaların boyu görünür alandan (--vvh): kodlu kart çıkınca yalnız o pencere kısalır", () => {
  const oku = (f: string) => readFileSync(f, "utf8");
  assert.equal(oku("src/components/ui/dialog.tsx").match(/max-sm:max-h-\[min\(92dvh,calc\(var\(--vvh,100dvh\)-0\.5rem\)\)\]/g)?.length, 2);
  assert.match(oku("src/app/panel/hatirlaticilar/sheet.tsx"), /max-h-\[min\(92dvh,calc\(var\(--vvh,100dvh\)-0\.5rem\)\)\]/);
  assert.match(oku("src/app/panel/urunler/filter-sheet.tsx"), /max-h-\[calc\(var\(--vvh,100dvh\)-2\.5rem\)\]/);
});

test("Hata bildirimi ekran okuyucuda uyarıdır (role=alert); başarı, haber ve sarı uyarı değil, tür değişince düzelir", () => {
  const kart = (tur: string) => {
    const nitelik = new Map<string, string>();
    const icerik = { getAttribute: (a: string) => nitelik.get(a) ?? null, setAttribute: (a: string, v: string) => void nitelik.set(a, v), removeAttribute: (a: string) => void nitelik.delete(a) };
    return { dataset: { type: tur }, nitelik, querySelector: () => icerik };
  };
  const kartlar = ["error", "success", "warning", "info", "default"].map(kart);
  const kap = { querySelectorAll: () => kartlar } as unknown as ParentNode;
  hataRolleri(kap);
  assert.deepEqual(kartlar.map((k) => k.nitelik.get("role")), ["alert", undefined, undefined, undefined, undefined]);
  // Aynı id'li bildirim "Kaydedildi"ye döndü
  kartlar[0].dataset.type = "success";
  hataRolleri(kap);
  assert.equal(kartlar[0].nitelik.has("role"), false);
});
