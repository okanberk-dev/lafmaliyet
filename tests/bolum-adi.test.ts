// Yazılan bölüm adının kararı (docs/MAGAZA-STOK.md › Bölüm adları; src/lib/perakende/bolum-adi.ts), saf: aynı ad aynı bölümdür,
// arşivdeki ad geri önerilir, benzer ad sorulur, barkod ad sayılmaz. Veritabanındaki eşi tests/magaza-bolumu-db.test.ts.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { barkodaBenziyor, bolumAdiKarari, kodsuzAd, rafNotuOnerileriSec } from "../src/lib/perakende/bolum-adi";
import { adiylaBul } from "../src/lib/perakende/ic-depo";

const KORIDOR = { id: 1, ad: "Koridor 1" };
const RAF = { id: 2, ad: "R-1" };
const ICERI = { id: 3, ad: "İç oda" };
const ESKI = { id: 4, ad: "Kasa arkası", arsiv: true };
const L = [KORIDOR, RAF, ICERI, ESKI];
const karar = (ad: string, o?: Parameters<typeof bolumAdiKarari>[2]) => bolumAdiKarari(ad, L, o);

describe("bölüm adının kararı", () => {
  test("aynı ad aynı bölüm: büyük-küçük harf, kenardaki ve art arda boşluk, Türkçe I", () => {
    for (const ad of ["Koridor 1", "KORİDOR 1", "KORIDOR 1", " koridor  1 ", "koridor\t1"]) assert.deepEqual(karar(ad), { durum: "var", bolum: KORIDOR }, ad);
    for (const ad of ["iç oda", "İÇ ODA"]) assert.deepEqual(karar(ad), { durum: "var", bolum: ICERI }, ad);
    assert.deepEqual(karar("Koridor 2"), { durum: "yeni", ad: "Koridor 2" });
    assert.deepEqual(karar("  Yeni   raf "), { durum: "yeni", ad: "Yeni raf" }, "yazılan boşluklar düzelir");
  });

  test("I, İ, ı, i farkı ayrı bölüm yapmaz; eskiden ayrı açılmış iki bölümden yazılanı seçilir", () => {
    for (const ad of ["kapi içi", "Kapı içi", "KAPI IÇI"]) assert.deepEqual(bolumAdiKarari("KAPI İÇİ", [{ id: 1, ad }]), { durum: "var", bolum: { id: 1, ad } }, ad);
    const eski = [{ id: 1, ad: "Alti" }, { id: 2, ad: "Altı" }];
    for (const b of eski) assert.deepEqual(bolumAdiKarari(b.ad, eski), { durum: "var", bolum: b }, b.ad);
    assert.equal(adiylaBul(eski, "Altı")?.id, 2);
    assert.equal(adiylaBul(eski, "ALTI")?.id, 1, "ikisi de değilse ilki");
    assert.equal(adiylaBul(eski, "Üst"), undefined);
  });

  test("arşivdeki ad geri önerilir; aynı adın etkini varsa o seçilir", () => {
    assert.deepEqual(karar("KASA ARKASI"), { durum: "arsiv", bolum: ESKI });
    const etkin = { id: 9, ad: "Kasa Arkası" };
    assert.deepEqual(bolumAdiKarari("kasa arkası", [ESKI, etkin]), { durum: "var", bolum: etkin });
  });

  test("çok benzer ad sorulur, kendiliğinden birleşmez; ayrı istenirse yeni bölümdür", () => {
    for (const ad of ["R1", "r 1", "R - 1", "R.1"]) assert.deepEqual(karar(ad), { durum: "benzer", bolum: RAF, ad }, ad);
    assert.deepEqual(karar("R1", { ayri: true }), { durum: "yeni", ad: "R1" });
    assert.deepEqual(karar("Raf 1"), { durum: "yeni", ad: "Raf 1" }, "Raf 1 ile R-1 ayrı adlardır");
    const eski = { id: 7, ad: "R 1", arsiv: true };
    assert.deepEqual(bolumAdiKarari("R1", [eski, RAF]), { durum: "benzer", bolum: RAF, ad: "R1" }, "etkin olan önce sorulur");
  });

  test("okutulan barkod ad değildir; kısa sayı ve kayıtlı ad olur", () => {
    for (const ad of ["8690000000017", "86 9000-0000 017", "123456"]) {
      assert.ok(barkodaBenziyor(ad), ad);
      assert.deepEqual(karar(ad), { durum: "hata", neden: "barkod" }, ad);
    }
    for (const ad of ["12", "12345", "2 - 3", "Kat 2 raf 1234567"]) assert.equal(karar(ad).durum, "yeni", ad);
    assert.deepEqual(karar("TB-204", { taniyor: (k) => k === "TB-204" }), { durum: "hata", neden: "barkod" }, "katalogdaki kod");
    const sayi = { id: 8, ad: "100200" };
    assert.deepEqual(bolumAdiKarari("100200", [sayi]), { durum: "var", bolum: sayi }, "önceden kayıtlı ad seçilir");
  });

  test("yazılan adın içine düşen kod da ad olmaz; kod çıkar, yazılan kalır", () => {
    const taniyor = (k: string) => k === "1234567" || k === "TB-204" || k === "12";
    for (const [ad, kalan] of [["Koridor 8690000000017", "Koridor"], ["Koridor8690000000017", "Koridor"], ["Koridor 1 86900017 ", "Koridor 1"], ["8690000000017 Vitrin", "Vitrin"], ["8690000000017", ""], ["86 9000-0000 017", ""]] as const) {
      assert.deepEqual(karar(ad), { durum: "hata", neden: "barkod" }, ad);
      assert.equal(kodsuzAd(ad), kalan, ad);
    }
    // Kısa ya da harfli kod yalnız katalogda varsa
    for (const [ad, kalan] of [["Kat 2 raf 1234567", "Kat 2 raf"], ["Vitrin TB-204", "Vitrin"], ["TB-204", ""]] as const) {
      assert.equal(karar(ad).durum, "yeni", ad);
      assert.equal(kodsuzAd(ad), ad);
      assert.deepEqual(karar(ad, { taniyor }), { durum: "hata", neden: "barkod" }, ad);
      assert.equal(kodsuzAd(ad, taniyor), kalan, ad);
    }
    assert.equal(karar("Raf 12", { taniyor }).durum, "yeni", "kısa sayı bir ürünün kodu olsa da adın parçasıdır");
    const eski = { id: 8, ad: "Raf 20261228" };
    assert.deepEqual(bolumAdiKarari("raf 20261228", [eski]), { durum: "var", bolum: eski }, "önceden kayıtlı ad seçilir");
  });

  test("yazılamayan adlar", () => {
    assert.deepEqual(karar("   "), { durum: "hata", neden: "bos" });
    assert.deepEqual(karar("x".repeat(41)), { durum: "hata", neden: "uzun" });
    assert.equal(karar("x".repeat(40)).durum, "yeni");
    for (const ad of ["Bölümsüz", "BÖLÜMSÜZ", "bolumsuz", "No section"]) assert.deepEqual(karar(ad), { durum: "hata", neden: "ayrilmis" }, ad);
    assert.deepEqual(karar("Raf\u0007A"), { durum: "hata", neden: "karakter" });
  });

  test("eski raf notlarından öneriler: bölümü olan, benzeyen, barkod olan ve yinelenen not önerilmez; en çok altı", () => {
    assert.deepEqual(rafNotuOnerileriSec(["koridor 1", "R1", "Vitrin", "VİTRİN", "8690000000017", "Kasa arkası", "", "Üst raf"], L), ["Vitrin", "Üst raf"]);
    assert.equal(rafNotuOnerileriSec(["A", "B", "C", "D", "E", "F", "G"], []).length, 6);
  });
});
