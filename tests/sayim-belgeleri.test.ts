// Üründen sonra tamamlanan belgenin saf kuralları (src/lib/perakende/sayim-belgeleri.ts): satırın rakamı, belge başına soru, yanıtın
// geçerliliği. Veritabanıyla eşi tests/sayim-belgeleri-db.test.ts.

import assert from "node:assert/strict";
import { test } from "node:test";

import { belgeHesabiMi, bitisteKalan, gecerliYanitlar, kasaninYaniti, kasayiBekleyen, sayimdanOnce, sonrakiBelgeler, yanitBekleyen, yanitliRakam, type SonrakiSatir } from "../src/lib/perakende/sayim-belgeleri";

test("çıkan mal sayılanlarda yoksa, gelen mal sayılanlardaysa belge sayımdan öncedir; kasanın yanıtı hiçbirini öne almaz", () => {
  assert.deepEqual([sayimdanOnce([1, -5, 0]), sayimdanOnce([1, -5, 1]), sayimdanOnce([1, 5, 1]), sayimdanOnce([1, 5, 0])], [true, false, true, false]);
  for (const adet of [4, -4]) assert.equal(sayimdanOnce([1, adet, kasaninYaniti(adet > 0) ? 1 : 0]), false);
});

test("yanıtlı satır: fark hep sayılan − beklenen; kasaya eksi adet gidecekse fark boş", () => {
  assert.deepEqual(yanitliRakam(18, 30, []), { beklenen: 18, fark: 12 });
  assert.deepEqual(yanitliRakam(18, 30, [[8, -18, 0]]), { beklenen: 0, fark: 30 });
  assert.deepEqual(yanitliRakam(18, 30, [[8, -18, 1]]), { beklenen: 18, fark: 12 });
  assert.deepEqual(yanitliRakam(40, 25, [[1, -10, 0], [2, -3, 1], [3, 6, 1]]), { beklenen: 36, fark: -11 });
  assert.deepEqual(yanitliRakam(-5, 18, [[1, 18, 1]]), { beklenen: 13, fark: 5 });
  assert.deepEqual(yanitliRakam(-5, 13, [[1, 18, 1]]), { beklenen: 13, fark: null });
});

const satir = (urunId: number, belge: number, adet: number, ek: Partial<SonrakiSatir> = {}): SonrakiSatir => ({ urunId, ad: `Ürün ${urunId}`, sayilan: 30, yanitlar: [], belge, tur: "transfer", an: belge * 1000, adet, ...ek });

test("sorulmayan belge iki rakama da katılır; sayımın dışında kalacak ürünler örneklere girmese de sayılır", () => {
  const [x] = sonrakiBelgeler([satir(1, 8, -4, { sayilan: 5, sorulmayan: 10 })]);
  assert.deepEqual([x.ornekler[0].icindeyse, x.ornekler[0].disindaysa, x.ornekler[0].sorulmayan, x.disarida], [11, 15, 10, undefined]);
  const [y] = sonrakiBelgeler([1, 2, 3, 4, 5, 6, 7].map((u) => satir(u, 9, 10, { sayilan: u > 5 ? 3 : 30 })));
  assert.deepEqual([y.ornekler.length, y.disarida], [5, { evet: 2, hayir: 0 }]);
});

test("belge başına bir soru, tamamlanma sırasıyla; örnekler çoktan aza, en çok beş", () => {
  const l = sonrakiBelgeler([satir(1, 9, 4, { tur: "mal_kabul" }), ...[1, 2, 3, 4, 5, 6].map((u) => satir(u, 8, -u))]);
  assert.deepEqual(l.map((x) => [x.id, x.tur, x.giris, x.urun, x.adet, x.icinde, x.an]), [
    [8, "transfer", false, 6, 21, null, new Date(8000).toISOString()],
    [9, "mal_kabul", true, 1, 4, null, new Date(9000).toISOString()],
  ]);
  assert.deepEqual(l[0].ornekler.map((x) => [x.ad, x.sayilan, x.adet, x.icindeyse, x.disindaysa]), [6, 5, 4, 3, 2].map((n) => [`Ürün ${n}`, 30, n, 30 - n, 30]));
  assert.deepEqual(l[1].ornekler, [{ ad: "Ürün 1", sayilan: 30, adet: 4, icindeyse: 30, disindaysa: 34, degisebilir: true }], "ürünün öbür belgesi yanıtsız");
});

test("örneğin kalacak adedi kasaya gidecek rakamla aynı kuraldan: eksiye düşen yanıt ürünü sayımın dışında bırakır, öbür belgenin yanıtı katılır", () => {
  const rakam = (...l: SonrakiSatir[]) => sonrakiBelgeler(l).map((x) => x.ornekler.map((o) => [o.icindeyse, o.disindaysa, o.degisebilir === true])[0]);
  // 2 sayıldı, 10 geldi: malın hepsi sayılırken buradaysa kasa eksi adet alamaz
  assert.deepEqual(rakam(satir(1, 9, 10, { sayilan: 2 })), [[null, 12, false]]);
  assert.deepEqual(rakam(satir(1, 9, 10, { sayilan: 10 })), [[10, 20, false]]);
  // 3 sayıldı, 10 geldi, 8 çıktı. Yanıtsızken rakam yalnız o belgeyle
  const l = (y: SonrakiSatir["yanitlar"]) => [satir(1, 9, 10, { sayilan: 3, yanitlar: y }), satir(1, 10, -8, { sayilan: 3, yanitlar: y })];
  assert.deepEqual(rakam(...l([])), [[null, 13, true], [-5, 3, true]]);
  // Çıkan mal sayılırken yoktu: gelen buradaydıysa 3 kalır, ürün sayımdadır
  assert.deepEqual(rakam(...l([[10, -8, 0]])), [[3, 13, false], [-5, 3, true]]);
  assert.deepEqual(rakam(...l([[9, 10, 1], [10, -8, 0]])), [[3, 13, false], [null, 3, false]]);
  // Adedi değişen yanıt yok sayılır
  assert.deepEqual(rakam(...l([[10, -7, 0]])), [[null, 13, true], [-5, 3, true]]);
});

test("satırların hepsi aynı yanıtı taşıyorsa yanıtlıdır; yeni ürün ya da değişen adet yeniden sordurur", () => {
  const y = (n: number, icinde: 0 | 1) => ({ yanitlar: [[8, n, icinde]] as const });
  const icinde = (...l: SonrakiSatir[]) => sonrakiBelgeler(l)[0].icinde;
  assert.equal(icinde(satir(1, 8, -4, y(-4, 0)), satir(2, 8, -6, y(-6, 0))), false);
  assert.equal(icinde(satir(1, 8, -4, y(-4, 1))), true);
  assert.equal(icinde(satir(1, 8, -4, y(-4, 0)), satir(2, 8, -6)), null);
  assert.equal(icinde(satir(1, 8, -4, y(-3, 0))), null);
  assert.equal(yanitBekleyen(sonrakiBelgeler([satir(1, 8, -4, y(-4, 0))])), false);
  assert.equal(yanitBekleyen(sonrakiBelgeler([satir(1, 8, -4)])), true);
  assert.equal(yanitBekleyen(undefined), false);
});

test("aynı ürünün hem gelen hem çıkan belgesi soruluyorsa gelenin sorusu, gelip yine çıkan malı söyler", () => {
  const gecen = (...l: SonrakiSatir[]) => sonrakiBelgeler(l).map((x) => [x.id, x.gelipGecen === true]);
  assert.deepEqual(gecen(satir(1, 9, 4, { tur: "mal_kabul", an: 1 }), satir(1, 8, -4, { an: 2 })), [[9, true], [8, false]]);
  assert.deepEqual(gecen(satir(1, 9, 4, { tur: "mal_kabul", an: 1 }), satir(2, 8, -4, { an: 2 })), [[9, false], [8, false]], "başka ürün");
  assert.deepEqual(gecen(satir(1, 9, 4, { tur: "mal_kabul" })), [[9, false]]);
});

test("öbür belgesi yanıtlanmamış ürün için seçenek baştan sayılacağını söylemez: sonuç öbür yanıta bağlıdır", () => {
  // 3 sayıldı, 4 geldi ve sayılmadan 4 çıktı: doğru yanıtlar 3 bırakır
  const l = (y: SonrakiSatir["yanitlar"], cikan: number | null) => [satir(1, 9, 4, { tur: "mal_kabul", sayilan: 3, yanitlar: y, bolumde: { evet: cikan, hayir: 3 } }), satir(1, 8, -4, { sayilan: 3, yanitlar: y, bolumde: { evet: 3, hayir: 7 } })];
  assert.equal(sonrakiBelgeler(l([], null)).find((x) => x.id === 9)!.disarida, undefined);
  assert.deepEqual(sonrakiBelgeler(l([[8, -4, 1]], null)).find((x) => x.id === 9)!.disarida, { evet: 1, hayir: 0 }, "öbürü yanıtlanınca sonuç kesindir");
  // Aynı belgenin tek belgeli ürünü yine sayılır
  assert.deepEqual(sonrakiBelgeler([...l([], null), satir(2, 9, 4, { tur: "mal_kabul", bolumde: { evet: null, hayir: 3 } })]).find((x) => x.id === 9)!.disarida, { evet: 1, hayir: 0 });
});

test("kasanın uygulamadığı belge: yalnız kasaya giden adedi değiştiren yanıt bekletir", () => {
  const soru = (adet: number, icinde: 0 | 1 | null, bekliyor?: boolean) => sonrakiBelgeler([satir(1, 8, adet, { ...(icinde === null ? {} : { yanitlar: [[8, adet, icinde]] }), ...(bekliyor === undefined ? {} : { bekliyor }) })]);
  assert.equal("bekliyor" in soru(-4, null, false)[0], false);
  assert.equal(soru(-4, null, true)[0].bekliyor, true);
  for (const [adet, bekleten] of [[-4, 0], [4, 1]] as const) {
    assert.equal(kasayiBekleyen(soru(adet, bekleten, true))?.id, 8);
    assert.equal(kasayiBekleyen(soru(adet, bekleten, false)), undefined, "kasa uygulamış");
    assert.equal(kasayiBekleyen(soru(adet, bekleten ? 0 : 1, true)), undefined, "kasanın bugünkü davranışı");
    assert.equal(kasayiBekleyen(soru(adet, null, true)), undefined, "önce soru yanıtlanır");
  }
  assert.equal(kasayiBekleyen(null), undefined);
});

test("sayılmayan ürünün bitişteki adedi: sonradan çıkanı karşılayan en az adet", () => {
  const ornekler: [number[], number][] = [[[], 0], [[-6], 6], [[5], 0], [[5, -6], 1], [[-6, 5], 6], [[-2, 5, -4, -3], 4], [[-1, -2], 3]];
  for (const [l, n] of ornekler) assert.equal(bitisteKalan(l), n, JSON.stringify(l));
});

test("belgesi kalmayan yanıt düşer, verilen yanıt yalnız kendi belgesini değiştirir", () => {
  const bugun = [{ belge: 8, adet: -4 }, { belge: 9, adet: 2 }];
  assert.deepEqual(gecerliYanitlar([[7, -1, 0], [8, -4, 0]], bugun), [[8, -4, 0]]);
  assert.deepEqual(gecerliYanitlar([[8, -4, 0]], bugun, { belge: 9, icinde: true }), [[8, -4, 0], [9, 2, 1]]);
  assert.deepEqual(gecerliYanitlar([[8, -4, 0]], bugun, { belge: 8, icinde: true }), [[8, -4, 1]]);
});

test("satırın hesabı: belge yanıtı mı, bölüm sayımının hesabı mı", () => {
  assert.equal(belgeHesabiMi({ beklenen: 1, belgeler: [] }), true);
  assert.equal(belgeHesabiMi({ beklenen: 1, bolumler: [] }), false);
  assert.equal(belgeHesabiMi(null), false);
});
