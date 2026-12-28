// Depodaki malı bölümlere hızlı ayırmanın saf kuralları (src/lib/perakende/bolum-yerlesim.ts; docs/MAGAZA-STOK.md › Hızlı ayırma).
// Çalıştırma: npx tsx --test tests/bolum-yerlesim.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { adlariTekle, notunBolumu, notYeri, numaraliAdlar, rafNotlari, secilecekAdet, taslakOku, TASLAK_OMRU_MS, urunYerlesimleri, yazilanAdlar, yerdeMi, type SayimOkutmasi } from "../src/lib/perakende/bolum-yerlesim";
import { BOLUM_AD_BARKOD, tasimaAdresi, tasimaAdresiOku, tasimaBaslangici } from "../src/lib/perakende/depo-bolumu";

test("yazılan adlar: satır satır, virgül adın içinde kalır; boş, yinelenen, var olan ve kurala uymayan ad", () => {
  const x = yazilanAdlar(" Raf A1 \r\n\nraf a1\nRaf A2, üst\nRAF B\n" + "x".repeat(41) + "\nBölümsüz", ["Raf B"]);
  assert.deepEqual([x.yeni, x.var, x.hatali.map((h) => h.ad)], [["Raf A1", "Raf A2, üst"], ["RAF B"], ["x".repeat(41), "Bölümsüz"]]);
  assert.ok(x.hatali.every((h) => h.hata), "her hatanın cümlesi var");
  assert.deepEqual(adlariTekle(["İç", "iç", "IÇ"]).length, 1, "I, İ, ı, i farkı ayrı ad değildir");
  assert.deepEqual(yazilanAdlar(" \n ", []), { yeni: [], var: [], hatali: [] });
  // Listeye karışan barkod; önceden kayıtlı ad yine "var"
  const k = yazilanAdlar("Raf A1\nRaf A2 8690000000017\n8690000000017\nGöz 20261228", ["Göz 20261228"]);
  assert.deepEqual([k.yeni, k.var, k.hatali.map((h) => h.hata)], [["Raf A1"], ["Göz 20261228"], [BOLUM_AD_BARKOD, BOLUM_AD_BARKOD]]);
});

test("numaralı adlar: başı yazıldığı gibi; ters, sıfırdan küçük ve 200'den uzun aralık boş", () => {
  assert.deepEqual(numaraliAdlar("Raf A", 9, 11), ["Raf A9", "Raf A10", "Raf A11"]);
  assert.deepEqual(numaraliAdlar("Raf ", 1, 1), ["Raf 1"]);
  for (const [a, b] of [[2, 1], [-1, 3], [1, 201], [1.5, 3], [Number.NaN, 3]] as const) assert.deepEqual(numaraliAdlar("Raf ", a, b), []);
  assert.equal(numaraliAdlar("Raf ", 1, 200).length, 200);
});

const o = (urunId: number, raf: string | null, adet: number, ek: Partial<SayimOkutmasi> = {}): SayimOkutmasi => ({ belgeId: 1, urunId, raf, adet, depoda: true, an: 10, zaman: 1, ...ek });
const kur = (l: SayimOkutmasi[], adet: Record<number, number>, g: { bilinen?: number[]; konum?: Record<number, string[]> } = {}) =>
  urunYerlesimleri(l, { adet: new Map(Object.entries(adet).map(([k, v]) => [Number(k), v])), bilinen: new Set(g.bilinen), konum: new Map(Object.entries(g.konum ?? {}).map(([k, v]) => [Number(k), v])) });

test("yerler: yazım farkları birleşir, en yeni yazım gösterilir; seçilen adet bölümsüzü geçmez; Bölümsüz'de olmayan ürün girmez", () => {
  const { yerlesimler, yerler } = kur([o(1, "a 1", 2), o(1, "A-1", 3, { zaman: 5 }), o(2, "A1", 9), o(3, "A1", 1)], { 1: 10, 2: 4 });
  assert.deepEqual(yerler, [{ yer: "n:a1", ad: "A-1" }]);
  assert.deepEqual([yerlesimler.get(1), yerlesimler.get(2)?.sec, yerlesimler.has(3)], [{ tur: "tek", yerler: [{ yer: "n:a1", adet: 5 }], sayimlar: [1], sec: 5 }, 4, false]);
  assert.deepEqual([yerdeMi(yerlesimler.get(1), { not: "n:a1" }), yerdeMi(yerlesimler.get(1), { sayim: 2 }), yerdeMi(undefined, { sayim: 1 })], [true, false, false]);
});

test("deponun son sayımından önceki adet sayılmaz, yeri kalır; ayrı transferlerle gelenler toplanır", () => {
  const eski = kur([o(1, "A1", 5, { an: 10 }), o(1, "A1", 3, { belgeId: 2, an: 20 })], { 1: 9 });
  assert.equal(eski.yerlesimler.get(1)?.sec, 3);
  const baskaYer = kur([o(1, "A1", 5, { an: 10 }), o(1, "B1", 3, { belgeId: 2, an: 20 })], { 1: 9 });
  assert.deepEqual([baskaYer.yerlesimler.get(1)?.tur, baskaYer.yerlesimler.get(1)?.yerler], ["cok", [{ yer: "n:a1", adet: 0 }, { yer: "n:b1", adet: 3 }]]);
  const magaza = kur([o(1, "A1", 5, { depoda: false, an: 10 }), o(1, "A1", 3, { belgeId: 2, depoda: false, an: 20 })], { 1: 9 });
  assert.equal(magaza.yerlesimler.get(1)?.sec, 8);
});

test("notsuz okutmanın yeri sayımın kendisi; sayım süzgeci notlu ürünü seçmez", () => {
  const { yerlesimler, yerler } = kur([o(1, null, 4), o(2, "A1", 4), o(3, null, 2), o(3, "A1", 2)], { 1: 9, 2: 9, 3: 9 });
  assert.deepEqual([1, 2, 3].map((id) => secilecekAdet(yerlesimler.get(id), { sayim: 1 })), [4, 0, 0]);
  assert.deepEqual([1, 2, 3].map((id) => secilecekAdet(yerlesimler.get(id), { not: "n:a1" })), [0, 4, 0]);
  assert.deepEqual(yerler.find((y) => y.ad === null), { yer: "s:1", ad: null });
  assert.deepEqual(rafNotlari({ urunler: [...yerlesimler.values()].map((yerlesim) => ({ yerlesim })), yerler }, "tr"), [{ yer: "n:a1", ad: "A1", urun: 2 }]);
});

test("defterin tanıdığı ürün seçilmez; düzeltilen raf geçer: tek rafta adet bilinmez, okutulanla aynıysa okutmalar kalır", () => {
  const l = [o(1, "A1", 4), o(2, "A1", 4), o(3, "A1", 4), o(4, "A1", 4), o(5, "A1", 4)];
  const { yerlesimler, yerler } = kur(l, { 1: 9, 2: 9, 3: 9, 4: 9, 5: 9 }, { bilinen: [1], konum: { 2: ["B 2"], 3: ["a-1"], 4: ["B2", "C3"], 5: [] } });
  assert.deepEqual([1, 2, 3, 4, 5].map((id) => [yerlesimler.get(id)?.tur, yerlesimler.get(id)?.sec, yerlesimler.get(id)?.yerler.map((y) => y.yer).join()]), [
    ["kalan", 0, "n:a1"],
    ["tek", 0, "n:b2"],
    ["tek", 4, "n:a1"],
    ["cok", 0, "n:b2,n:c3"],
    ["tek", 0, ""],
  ]);
  assert.deepEqual(yerler.map((y) => y.yer).sort(), ["n:a1", "n:b2", "n:c3"]);
});

test("notun bölümü: aynı sayılan tek etkin bölüm", () => {
  const b = (ad: string, arsiv = false) => ({ ad, arsiv });
  assert.equal(notunBolumu(notYeri("A-1")!, [b("A2"), b("A1")])?.ad, "A1");
  assert.equal(notunBolumu(notYeri("A1")!, [b("A1", true)]), null);
  assert.equal(notunBolumu(notYeri("A1")!, [b("A1"), b("A 1")]), null, "iki bölüm uyuyorsa kişi seçer");
});

test("yarım kalan seçim: bozuk, eski ve artık seçilemeyen yer; seçilemeyen hedef boşalır", () => {
  const depolar = [{ id: 1, arsiv: false, bolumler: [{ id: 5, arsiv: false }, { id: 6, arsiv: true }] }, { id: 2, arsiv: true, bolumler: [{ id: 7, arsiv: false }] }];
  const t = { depoId: 1, kaynak: null, hedef: 5, secim: [[10, 3]], an: 1_000 };
  const okuyan = (v: unknown, simdi = 2_000) => taslakOku(typeof v === "string" ? v : JSON.stringify(v), depolar, simdi);
  assert.deepEqual(okuyan(t), t);
  assert.deepEqual(okuyan({ ...t, hedef: 6 }), { depoId: 1, kaynak: null, secim: [[10, 3]], an: 1_000 }, "arşivdeki bölüme taşınmaz");
  assert.deepEqual(okuyan({ ...t, depoId: 2, kaynak: 7, hedef: null })?.hedef, null, "arşivdeki depodan Bölümsüz'e");
  for (const v of ["", "{", "null", { ...t, depoId: 9 }, { ...t, kaynak: 9 }, { ...t, secim: [] }, { ...t, secim: [[10, 0]] }, { ...t, depoId: 2, kaynak: null }]) assert.equal(okuyan(v), null, JSON.stringify(v));
  assert.equal(okuyan(t, 1_001 + TASLAK_OMRU_MS), null, "eski seçim önerilmez");
});

test("adres: raf notu yalnız Bölümsüz'den, metin olarak taşınır", () => {
  const adres = tasimaAdresi("/x", { depo: 1, kaynak: null, hedef: 5, not: "Raf A&2" });
  const q = Object.fromEntries(new URL(adres, "http://x").searchParams);
  assert.deepEqual(tasimaAdresiOku(q), { depo: 1, kaynak: null, hedef: 5, not: "Raf A&2" });
  const depolar = [{ id: 1, ad: "Arka", arsiv: false, bolumler: [{ id: 5, ad: "A2", arsiv: false }] }];
  assert.equal(tasimaBaslangici(tasimaAdresiOku(q), depolar).adres.not, "Raf A&2");
  assert.equal(tasimaBaslangici({ depo: 1, kaynak: 5, not: "A2" }, depolar).adres.not, undefined);
  for (const not of ["", " ", "x".repeat(41), ["a"]]) assert.equal(tasimaAdresiOku({ not }).not, undefined);
});
