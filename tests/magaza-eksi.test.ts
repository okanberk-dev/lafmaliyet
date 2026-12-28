// Mağaza'da eksiye düşen ürünler (docs/MAGAZA-STOK.md › Mağaza'da eksiye düşen ürün): satış hep Mağaza'dan düşer, iç depodaki
// ürün satılınca Mağaza eksiye iner. Sayı, Bugün'ün satırı ve Stok özeti'nin uyarısı. Bütün veriler uydurma.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement } from "react";

import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { magazaEksi } from "../src/lib/perakende/magaza-eksi";
import { MAGAZA_EKSI_YOLU, MAGAZA_STOK_YOLU } from "../src/lib/perakende/magaza-ekranlari";
import { magazaGunuSatirlari, type MagazaGunu } from "../src/lib/perakende/magaza-gunu";
import { stokOzetiAdresi, type StokOzetiEkranVerisi } from "../src/lib/perakende/stok-ozeti";

import { dildeCiz } from "./helpers/kullanici-cizimleri";

const require = createRequire(import.meta.url);
const sunucu = require.resolve("server-only");
require.cache[sunucu] = { id: sunucu, filename: sunucu, loaded: true, exports: {} } as unknown as NodeJS.Module;
const TURKCE = new Set<string>(TURKCE_ASCII);

test("sayı: Mağaza = toplam − depolar; eksiye düşen ürünler ve depoda adedi olanlar; hiç yoksa null", () => {
  assert.deepEqual(magazaEksi([[1, 17], [2, -2], [3, 0], [4, 5]], [[7, 1, 18], [7, 3, 0], [7, 4, 5]]), { urun: 2, depoda: 1 });
  // Toplamı olmayan ama depoda kaydı olan ürün de (toplam 0, depo 3): Mağaza −3
  assert.deepEqual(magazaEksi([], [[7, 1, 3]]), { urun: 1, depoda: 1 });
  // Bir depoda eksi, ötekinde artı: depoların toplamı
  assert.deepEqual(magazaEksi([[1, -1]], [[7, 1, 2], [8, 1, -2]]), { urun: 1, depoda: 0 });
  // Depo dağılımı bilinmiyor: toplam Mağaza'nındır
  assert.deepEqual(magazaEksi([[1, -1], [2, 4]], null), { urun: 1, depoda: 0 });
  assert.equal(magazaEksi([[1, 4], [2, 0]], [[7, 1, 4]]), null);
});

test("adres: Stok özeti'nin Mağaza ve eksi süzgeci", () => {
  assert.equal(MAGAZA_EKSI_YOLU, stokOzetiAdresi(MAGAZA_STOK_YOLU, { yer: null, suzgec: "eksi" }));
});

const bos: MagazaGunu = { sayim: null, malKabul: { sayi: 0, id: null }, onay: null, cikis: { sayi: 0, id: null } };
const satir = (urun: number, depoda: number, dil: "tr" | "en") => magazaGunuSatirlari({ ...bos, eksi: { urun, depoda, an: "x" } }, dil, () => "24 Ara 21:05")[0];

test("Bugün'ün satırı: kaç ürün, kaçı iç depoda, çaresi; az kalandan önce, önemli", () => {
  assert.deepEqual(satir(3, 2, "tr"), {
    key: "eksi",
    metin: "Mağaza'da 3 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); 2 ürün iç depoda var: depo transferiyle taşıyın",
    href: MAGAZA_EKSI_YOLU,
    ton: "onay",
  });
  assert.equal(satir(3, 3, "tr").metin, "Mağaza'da 3 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); hepsi iç depoda var: depo transferiyle taşıyın");
  assert.equal(satir(1, 1, "tr").metin, "Mağaza'da 1 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre); iç depoda var: depo transferiyle taşıyın");
  assert.equal(satir(3, 0, "tr").metin, "Mağaza'da 3 ürün eksiye düştü (kasanın 24 Ara 21:05 özetine göre)");
  assert.match(satir(1, 1, "en").metin, /^1 item is below zero on the Shop floor .*; it is in the stockroom: move it with a stock transfer$/);
  assert.match(satir(3, 2, "en").metin, /^3 items are below zero .*; 2 of them are in the stockroom: move them with a stock transfer$/);
  assert.match(satir(3, 1, "en").metin, /; 1 of them is in the stockroom: move it with a stock transfer$/);
  const hepsi = magazaGunuSatirlari({ ...bos, onay: { id: 1 }, eksi: { urun: 1, depoda: 0, an: "x" }, azKalan: { sayi: 2, an: "x" } }, "tr");
  assert.deepEqual(hepsi.map((x) => x.key), ["onay", "eksi", "az-kalan"]);
  assert.equal(magazaGunuSatirlari(bos, "tr").some((x) => x.key === "eksi"), false);
});

const veri = (x: Partial<StokOzetiEkranVerisi> = {}): StokOzetiEkranVerisi => ({
  sube: { id: "ornek", name: "Örnek", country: "KE", currency: "KES" },
  ozet: { deneme: false, an: "2026-12-24T18:05:00.000Z", neden: "gun_sonu", gun: null, disarida: 0 },
  gercekVar: true,
  denemeVar: false,
  sayaclar: { urun: 1, kalan: 1, az: 0, tukenen: 0, eksi: 0, bilinmeyen: 0, arsiv: 0 },
  azVarsayilani: { esik: 3, secildi: false },
  ozetteOlmayan: 0,
  toplam: 0,
  sayfa: 1,
  sayfaSayisi: 1,
  satirlar: [],
  sonSayim: null,
  acilisYapildi: true,
  yer: "tumu",
  yerler: [{ id: null, ad: "Mağaza", arsiv: false }, { id: 7, ad: "Back room", arsiv: false }],
  ...x,
});

test("Stok özeti: uyarı ‘Tümü’ görünümünde de çıkar; listeye ve depo transferine götürür; listenin kendisinde yalnız transfer", async () => {
  const { StokOzetiEkrani } = await import("../src/components/magaza/stok-ozeti-ekrani");
  const ciz = (v: StokOzetiEkranVerisi, dil: "tr" | "en" = "tr", suzgec: "tumu" | "eksi" = "tumu", deneme = false) => {
    const b = { dil, yerel: dil === "en" ? "en-GB" : "tr-TR", saatDilimi: "Africa/Nairobi", currency: "KES" } as never;
    const html = dildeCiz(dil, createElement(StokOzetiEkrani, { veri: v, b, q: "", suzgec, deneme, azYazar: false })).replaceAll("&amp;", "&").replaceAll("&#x27;", "'");
    return /<div[^>]*data-eksi-uyarisi="[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? "";
  };
  const metin = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.equal(ciz(veri()), "", "eksi yoksa uyarı yok");
  const tr = ciz(veri({ eksi: { urun: 3, depoda: 2 } }));
  assert.match(metin(tr), /Mağaza'da 3 ürün eksiye düştü; 2 ürün iç depoda var/);
  assert.match(tr, /href="\/panel\/magaza\/stok\?durum=eksi&yer=magaza"/);
  assert.match(tr, /href="\/panel\/magaza\/depo-transferi"/);
  const depoda = ciz(veri({ eksi: { urun: 1, depoda: 0 }, yerler: [] }));
  assert.doesNotMatch(depoda, /depo-transferi/, "depoda yoksa transfer önerilmez");
  assert.match(metin(depoda), /mal kabul/);
  const listede = ciz(veri({ eksi: { urun: 3, depoda: 2 }, yer: null }), "tr", "eksi");
  assert.doesNotMatch(listede, /durum=eksi/);
  assert.match(listede, /depo-transferi/);
  assert.match(ciz(veri({ eksi: { urun: 1, depoda: 1 } }), "tr", "tumu", true), /ozet=deneme/, "deneme sekmesi kendi listesine götürür");
  for (const x of [{ urun: 1, depoda: 1 }, { urun: 3, depoda: 2 }, { urun: 3, depoda: 3 }, { urun: 1, depoda: 0 }]) {
    const en = metin(ciz(veri({ eksi: x }), "en"));
    assert.ok(en.length > 40);
    assert.deepEqual(turkceKalanlar(en, TURKCE), [], en);
  }
});
