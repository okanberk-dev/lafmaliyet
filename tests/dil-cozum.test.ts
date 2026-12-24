// Kişiye bağlı dilin çözüm sırası (docs/DIL.md; src/lib/dil): kişinin seçimi, sonra kapısı açıksa ev dili, sonra Türkçe;
// mağaza ekranında kişinin seçimi, sonra seçili şubenin dili. Kapısı kapalı ve dil seçmemiş kişi Türkçe görür.

import assert from "node:assert/strict";
import { test } from "node:test";

import { doldur, EV_DILI_KAPILARI, evDiliCoz, gecerliDil, iletiDiliCoz, istekDiliCoz, kisiDili, magazaDiliCoz, subeDili, type EvDiliKapilari, type KisiDiliGirdisi } from "../src/lib/dil";

const ACIK: EvDiliKapilari = { ileti: true, ekran: { sube: true, eksikSube: true, kapsam: true } };
const YALNIZ_ILETI: EvDiliKapilari = { ileti: true, ekran: { sube: false, eksikSube: false, kapsam: false } };
const ILETI_VE_SUBE: EvDiliKapilari = { ileti: true, ekran: { sube: true, eksikSube: false, kapsam: false } };

test("ileti ve şube ekranı kapıları açık; ekranı eksik şubenin ve sınırlı yöneticinin ekran kapısı kapalı", () => {
  assert.deepEqual(EV_DILI_KAPILARI, ILETI_VE_SUBE);
});

/** [kim, girdi, seçili şubenin dili, beklenen: panel ekranı (bugün), kapılar açıkken panel, ileti bugün, ileti açıkken, mağaza ekranı] */
const TABLO: [string, KisiDiliGirdisi, string | null, string, string, string, string, string][] = [
  ["bütün şubeleri gören, seçmemiş", {}, "en", "tr", "tr", "tr", "tr", "en"],
  ["bütün şubeleri gören, Türkçe seçmiş", { locale: "tr" }, "en", "tr", "tr", "tr", "tr", "tr"],
  ["bütün şubeleri gören, İngilizce seçmiş", { locale: "en" }, "en", "en", "en", "en", "en", "en"],
  ["İngilizce şubeye kilitli, seçmemiş", { evDili: "en", evKaynagi: "sube" }, "en", "en", "en", "en", "en", "en"],
  ["ekranı eksik İngilizce şubeye kilitli, seçmemiş", { evDili: "en", evKaynagi: "eksikSube" }, "en", "tr", "en", "en", "en", "en"],
  ["İngilizce şubeye kilitli, Türkçe seçmiş", { locale: "tr", evDili: "en", evKaynagi: "sube" }, "en", "tr", "tr", "tr", "tr", "tr"],
  ["İngilizce şubeye kilitli, İngilizce seçmiş", { locale: "en", evDili: "en", evKaynagi: "sube" }, "en", "en", "en", "en", "en", "en"],
  ["yalnız İngilizce şubeyle sınırlı yönetici", { evDili: "en", evKaynagi: "kapsam" }, "en", "tr", "en", "en", "en", "en"],
  ["karışık kapsamlı yönetici (ev dili yok)", {}, "en", "tr", "tr", "tr", "tr", "en"],
  ["Türkçe şubenin personeli, seçmemiş", {}, "tr", "tr", "tr", "tr", "tr", "tr"],
  ["Türkçe şubenin personeli, İngilizce seçmiş", { locale: "en" }, "tr", "en", "en", "en", "en", "en"],
];

test("çözüm tablosu, bugün ve kapılar açıkken", () => {
  for (const [kim, k, sube, ekran, ekranAcik, ileti, iletiAcik, magaza] of TABLO) {
    assert.equal(istekDiliCoz(k), ekran, `${kim}: panel ekranı`);
    assert.equal(istekDiliCoz(k, ACIK), ekranAcik, `${kim}: panel ekranı, kapı açık`);
    assert.equal(iletiDiliCoz(k), ileti, `${kim}: ileti`);
    assert.equal(iletiDiliCoz(k, YALNIZ_ILETI), iletiAcik, `${kim}: ileti, kapı açık`);
    assert.equal(magazaDiliCoz(k, sube), magaza, `${kim}: mağaza ekranı`);
  }
});

test("kapılar kanal ve kaynak başına ayrı", () => {
  const sube: KisiDiliGirdisi = { evDili: "en", evKaynagi: "sube" };
  const kapsam: KisiDiliGirdisi = { evDili: "en", evKaynagi: "kapsam" };
  assert.equal(kisiDili(sube, "ekran", YALNIZ_ILETI), null);
  assert.equal(kisiDili(sube, "ekran", ILETI_VE_SUBE), "en");
  assert.equal(kisiDili({ evDili: "en", evKaynagi: "eksikSube" }, "ekran", ILETI_VE_SUBE), null);
  assert.equal(kisiDili({ evDili: "en", evKaynagi: "eksikSube" }, "ileti", ILETI_VE_SUBE), "en");
  assert.equal(kisiDili(kapsam, "ekran", ILETI_VE_SUBE), null);
  assert.equal(kisiDili(kapsam, "ileti", ILETI_VE_SUBE), "en");
  // Kaynağı bilinmeyen ev dili geçmez
  assert.equal(kisiDili({ evDili: "en" }, "ekran", ACIK), null);
});

test("ev dili: kilitli hesapta şubesinin; sınırlı yöneticide bütün şubeleri İngilizceyse; Türkçe yazılmaz", () => {
  assert.deepEqual(evDiliCoz({ branchId: "nairobi", branchLocale: "en", ekranlarTamam: true, kapsamDilleri: null }), { evDili: "en", evKaynagi: "sube" });
  assert.deepEqual(evDiliCoz({ branchId: "kafe", branchLocale: "en", ekranlarTamam: false, kapsamDilleri: null }), { evDili: "en", evKaynagi: "eksikSube" });
  assert.equal(evDiliCoz({ branchId: "tuzla", branchLocale: "tr", ekranlarTamam: true, kapsamDilleri: null }), null);
  assert.equal(evDiliCoz({ branchId: null, branchLocale: null, ekranlarTamam: true, kapsamDilleri: null }), null);
  assert.deepEqual(evDiliCoz({ branchId: null, branchLocale: null, ekranlarTamam: true, kapsamDilleri: ["en", "en"] }), { evDili: "en", evKaynagi: "kapsam" });
  assert.equal(evDiliCoz({ branchId: null, branchLocale: null, ekranlarTamam: true, kapsamDilleri: ["tr", "en"] }), null);
  assert.equal(evDiliCoz({ branchId: null, branchLocale: null, ekranlarTamam: true, kapsamDilleri: [] }), null);
});

test("tanınmayan değer dil değil; şubede Türkçe sayılır", () => {
  for (const v of ["de", "EN", "", null, undefined, 1]) assert.equal(gecerliDil(v), false);
  assert.ok(gecerliDil("tr") && gecerliDil("en"));
  assert.equal(subeDili("de"), "tr");
  assert.equal(subeDili(null), "tr");
  assert.equal(subeDili("en"), "en");
});

test("doldur: verilmeyen yer olduğu gibi kalır", () => {
  assert.equal(doldur("{ad}: {sayi} {yok}", { ad: "Tuzla", sayi: 3 }), "Tuzla: 3 {yok}");
});
