// Stok özeti ekranının sunucu çizimi (docs/MAGAZA-STOK.md › Depo bölümleri): eksi Bölümsüz'ün çözümü, bölümlerin dağılımı
// yazılırken de, "Bölümsüz" süzgeci seçiliyken de satırda yazar; iki dilde. Kural ve metinler: tests/magaza-stok-ozeti.test.ts.
// Çalıştırma: npx tsx --test tests/magaza-stok-ozeti-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { STOK_AZ_ESIGI } from "../src/lib/perakende/az-kalan";
import { depoBolumuMetinleri } from "../src/lib/perakende/depo-bolumu-metin";
import { stokOzetiHesapla, type StokOzetiEkranVerisi } from "../src/lib/perakende/stok-ozeti";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }) });
stub("../src/server/actions/magaza-stok-ozeti", {});

const metin = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

test("eksi Bölümsüz: dağılım satırında da, Bölümsüz seçiliyken de çözümü yazılır; başka bölümde ve eksi olmayanda yazılmaz", async () => {
  const { StokOzetiEkrani } = await import("../src/components/magaza/stok-ozeti-ekrani");
  const ciz = (dil: "tr" | "en", secili: number | null | "tumu", miktarlar: number[]) => {
    const h = stokOzetiHesapla(miktarlar.map((q, i) => [i + 1, q] as const), []);
    const veri: StokOzetiEkranVerisi = {
      sube: { id: "nairobi", name: "Nairobi", country: "KE", currency: "KES" },
      ozet: { deneme: false, an: "2026-12-20T09:00:00.000Z", neden: "belge", gun: null, disarida: 0 },
      gercekVar: true,
      denemeVar: false,
      sayaclar: h.sayaclar,
      azVarsayilani: { esik: STOK_AZ_ESIGI, secildi: false },
      ozetteOlmayan: 0,
      toplam: h.satirlar.length,
      sayfa: 1,
      sayfaSayisi: 1,
      satirlar: h.satirlar.map((x) => (secili === "tumu" ? { ...x, bolumler: [{ id: 10, ad: "Shelf A1", arsiv: false, miktar: 9 }, { id: null, ad: "", arsiv: false, miktar: x.miktar - 9 }] } : x)),
      sonSayim: null,
      acilisYapildi: true,
      yer: 4,
      yerler: [{ id: null, ad: "", arsiv: false }, { id: 4, ad: "Back room", arsiv: false }],
      bolum: { secili, bolumler: [{ id: 10, ad: "Shelf A1", arsiv: false }] },
    };
    return metin(renderToStaticMarkup(createElement(StokOzetiEkrani, { veri, b: { dil, yerel: dil === "en" ? "en-GB" : "tr-TR", currency: "KES", saatDilimi: "Africa/Nairobi" }, q: "", suzgec: "tumu", deneme: false, azYazar: false })));
  };
  for (const dil of ["tr", "en"] as const) {
    const not = depoBolumuMetinleri(dil).eksi;
    const adet = (h: string) => h.split(not).length - 1;
    assert.equal(adet(ciz(dil, "tumu", [7])), 1);
    assert.equal(adet(ciz(dil, null, [-2, 4, -1])), 2, "eksi olan her ürünün satırında");
    assert.equal(adet(ciz(dil, null, [4])), 0);
    assert.equal(adet(ciz(dil, 10, [4])), 0);
  }
});

test("stoğun değeri: stoktaki hiçbir ürünün alış maliyeti yoksa 0 yerine hesaplanamadığı, ürün ve adetle; girilmiş 0 bilinen değerdir", async () => {
  const { StokOzetiEkrani } = await import("../src/components/magaza/stok-ozeti-ekrani");
  const urun = (id: number, alisMaliyeti: number | null) => ({ id, ad: `Curtain ${id}`, sku: null, barkod: null, nitelikler: [], satisBirimi: "adet", arsiv: false, alisMaliyeti });
  const ciz = (dil: "tr" | "en", maliyetler: (number | null)[]) => {
    const h = stokOzetiHesapla([[1, 1_027], [2, 5]], maliyetler.map((x, i) => urun(i + 1, x)), { deger: true });
    const veri: StokOzetiEkranVerisi = {
      sube: { id: "nairobi", name: "Nairobi", country: "KE", currency: "KES" },
      ozet: { deneme: false, an: "2026-12-20T09:00:00.000Z", neden: "belge", gun: null, disarida: 0 },
      gercekVar: true,
      denemeVar: false,
      sayaclar: h.sayaclar,
      azVarsayilani: { esik: STOK_AZ_ESIGI, secildi: false },
      ozetteOlmayan: 0,
      toplam: h.satirlar.length,
      sayfa: 1,
      sayfaSayisi: 1,
      satirlar: h.satirlar,
      sonSayim: null,
      acilisYapildi: true,
      deger: h.deger,
      yer: "tumu",
      yerler: [],
    };
    const html = metin(renderToStaticMarkup(createElement(StokOzetiEkrani, { veri, b: { dil, yerel: dil === "en" ? "en-GB" : "tr-TR", currency: "KES", saatDilimi: "Africa/Nairobi" }, q: "", suzgec: "tumu", deneme: false, azYazar: false })));
    return /data-stok-degeri[^]*?<\/section>/.exec(html)![0].replace(/<[^>]*>/g, " ");
  };
  const tr = ciz("tr", [null, null]);
  assert.match(tr, /Hesaplanamadı[^]*Stoktaki 2 ürünün \(1\.032 adet\) alış maliyeti girilmemiş/);
  assert.doesNotMatch(tr, /\b0\sKES|değere girmedi/);
  const en = ciz("en", [null, null]);
  assert.match(en, /Can't be worked out[^]*2 products in stock \(1,032 units\) have no purchase cost/);
  assert.doesNotMatch(en, /\b0\sKES|not in the value/);
  // Biri 0 girilmiş: değer bilinir (0), öteki ürün değere girmedi diye sayılır
  assert.match(ciz("tr", [null, 0]), /\b0\sKES[^]*Maliyeti girilmemiş 1 ürün değere girmedi/);
});
