// Belgenin ürünü kasada yokken ne yazılır (src/lib/perakende/kasada-yok.ts, kasada-yok-metin.ts; docs/MAGAZA-STOK.md ›
// Ürünü kasaya inmemiş belge): kasanın bildirdiği sayı ile son stok bildirimindeki ürünlerin karşılaştırılması ve iki dildeki
// yönerge. Veritabanı: tests/kasada-yok-db.test.ts. Çalıştırma: npx tsx --test tests/kasada-yok.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { KASA_MENUYU_YENILE } from "../src/lib/asilpos/kasa-yollari";
import { bekleyenKasadaYok, kendiligindenGelecek, tamamlarkenKasadaYok, type KasadaYokAdayi } from "../src/lib/perakende/kasada-yok";
import { kasadaYokMetinleri } from "../src/lib/perakende/kasada-yok-metin";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { onayNoktalariMetni } from "../src/lib/perakende/onay-noktalari-metin";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { urunMetinleri } from "../src/lib/perakende/urun-metin";

const SABAH = new Date("2026-12-28T06:00:00Z");
const OGLEN = new Date("2026-12-28T09:00:00Z");
const AKSAM = new Date("2026-12-28T17:00:00Z");
const u = (urunId: number, ad: string, guncellendi = AKSAM, neden: KasadaYokAdayi["neden"] = null): KasadaYokAdayi => ({ urunId, ad, guncellendi, neden });
const OZET = { an: OGLEN, urunler: new Set([1, 2]) };

test("bekleyen belge: kasanın sayısı son stok bildiriminde olmayanlarla tutuyorsa adlar kesindir, ada göre sıralı", () => {
  const v = bekleyenKasadaYok([u(1, "Tray"), u(4, "Vase"), u(3, "Bowl")], { sayi: 2, ozet: OZET, menuAt: SABAH });
  assert.deepEqual(v, { sayi: 2, kesin: true, an: OGLEN.toISOString(), urunler: [{ urunId: 3, ad: "Bowl" }, { urunId: 4, ad: "Vase" }] });
});

test("bekleyen belge: bildirimden sonra inen ürün menü anıyla elenir; yine tutmuyorsa adlar kesin değildir", () => {
  // Vase sabah kaydedildi, kasa menüyü öğlen aldı: iniyor. Bowl akşam kaydedildi
  const v = bekleyenKasadaYok([u(3, "Bowl"), u(4, "Vase", SABAH)], { sayi: 1, ozet: OZET, menuAt: OGLEN });
  assert.deepEqual(v.urunler.map((x) => x.ad), ["Bowl"]);
  assert.equal(v.kesin, true);
  const belirsiz = bekleyenKasadaYok([u(3, "Bowl"), u(4, "Vase")], { sayi: 1, ozet: OZET, menuAt: OGLEN });
  assert.deepEqual([belirsiz.urunler.length, belirsiz.kesin], [2, false]);
  // Menü anı fazlasını elerse (kasanın saydığından az kalırsa) eleme yapılmaz
  const cok = bekleyenKasadaYok([u(3, "Bowl", SABAH), u(4, "Vase", SABAH), u(5, "Mug", SABAH)], { sayi: 2, ozet: OZET, menuAt: OGLEN });
  assert.deepEqual([cok.urunler.length, cok.kesin], [3, false]);
});

test("bekleyen belge: stok bildirimi yoksa ya da sayıyı açıklamıyorsa ad uydurulmaz", () => {
  assert.deepEqual(bekleyenKasadaYok([u(3, "Bowl")], { sayi: 1, ozet: null, menuAt: null }), { sayi: 1, kesin: false, an: null, urunler: [] });
  const eksik = bekleyenKasadaYok([u(1, "Tray"), u(3, "Bowl")], { sayi: 2, ozet: OZET, menuAt: null });
  assert.deepEqual([eksik.urunler.map((x) => x.ad), eksik.kesin, eksik.sayi], [["Bowl"], true, 2]);
  // Eski kasa sayı göndermeyebilir
  assert.deepEqual([bekleyenKasadaYok([u(3, "Bowl")], { sayi: null, ozet: OZET, menuAt: null })].map((x) => [x.sayi, x.kesin, x.urunler.length]), [[null, false, 1]]);
});

test("kasaya hiç gönderilmeyen ürün nedeniyle gelir ve menü anıyla elenmez", () => {
  const v = bekleyenKasadaYok([u(3, "Bowl", SABAH, "fiyat_sifir"), u(4, "Vase", SABAH)], { sayi: 1, ozet: OZET, menuAt: OGLEN });
  assert.deepEqual(v.urunler, [{ urunId: 3, ad: "Bowl", neden: "fiyat_sifir" }]);
});

test("stok bildirimi yokken kasaya gönderilmeyen ürün adıyla yazar ama kesin denmez: önce inmiş, sonra satıştan kalkmış olabilir", () => {
  const v = bekleyenKasadaYok([u(3, "Bowl", SABAH, "satis_disi"), u(4, "Vase")], { sayi: 1, ozet: null, menuAt: null });
  assert.deepEqual(v, { sayi: 1, kesin: false, an: null, urunler: [{ urunId: 3, ad: "Bowl", neden: "satis_disi" }] });
  assert.equal(kendiligindenGelecek(v), true, "asıl eksik Vase olabilir");
});

test("ürünlerin bir kısmı inince: kasanın yeni sayısıyla yalnız kalan yazar; panelde düzeltilecekler başta", () => {
  // Kasa üçünü bekliyordu; menüyü akşam aldı, Bowl ve Vase indi, fiyatı olmayan Candle kaldı
  const urunler = [u(3, "Bowl", SABAH), u(4, "Vase", SABAH), u(5, "Candle", SABAH, "fiyat_sifir")];
  const once = bekleyenKasadaYok(urunler, { sayi: 3, ozet: OZET, menuAt: null });
  assert.deepEqual([once.kesin, once.urunler.map((x) => x.ad), kendiligindenGelecek(once)], [true, ["Candle", "Bowl", "Vase"], true]);
  const sonra = bekleyenKasadaYok(urunler, { sayi: 1, ozet: OZET, menuAt: AKSAM });
  assert.deepEqual(sonra, { sayi: 1, kesin: true, an: OGLEN.toISOString(), urunler: [{ urunId: 5, ad: "Candle", neden: "fiyat_sifir" }] });
  assert.equal(kendiligindenGelecek(sonra), false);
  // Kasanın sayısı bilinen adlardan çoksa kalanlar gelebilir
  assert.equal(kendiligindenGelecek({ ...sonra, sayi: 2 }), true);
});

test("Tamamla penceresi: yalnız bildirimde olmayan ve menüyle inmemiş ürün; bildirim yoksa hiçbir şey söylenmez", () => {
  assert.equal(tamamlarkenKasadaYok([u(3, "Bowl")], { ozet: null, menuAt: null }), null);
  assert.equal(tamamlarkenKasadaYok([u(1, "Tray"), u(2, "Mug")], { ozet: OZET, menuAt: SABAH }), null);
  assert.equal(tamamlarkenKasadaYok([u(3, "Bowl", SABAH)], { ozet: OZET, menuAt: OGLEN }), null, "kasa menüyü ürün kaydedildikten sonra aldı");
  assert.deepEqual(tamamlarkenKasadaYok([u(3, "Bowl"), u(4, "Vase", SABAH, "kdv_yok"), u(1, "Tray")], { ozet: OZET, menuAt: OGLEN }), {
    sayi: 2,
    kesin: false,
    an: OGLEN.toISOString(),
    urunler: [{ urunId: 4, ad: "Vase", neden: "kdv_yok" }, { urunId: 3, ad: "Bowl" }],
  });
  // Kasa menüyü hiç istemedi: bildirimde olmayan ürün inmemiş sayılır
  assert.equal(tamamlarkenKasadaYok([u(3, "Bowl", SABAH)], { ozet: OZET, menuAt: null })?.sayi, 1);
});

test("yönerge iki dilde: ürünler ve belge kendiliğinden, gün kapalıyken de; acele varsa kasadaki düğmenin adı", () => {
  assert.equal(KASA_MENUYU_YENILE, "Yönetim › Ürünler › Menüyü yenile");
  const [tr, en] = [kasadaYokMetinleri("tr"), kasadaYokMetinleri("en")];
  assert.match(tr.adim.gelir(false), /^Ürünler kasaya kendiliğinden gelir, gün kapalıyken de/);
  assert.match(tr.adim.gelir(true), /^Öbür ürünler/);
  assert.match(tr.adim.acele, /Acele varsa kasada Yönetim › Ürünler › Menüyü yenile/);
  assert.match(tr.adim.acele, /Refresh products/, "mağazanın kasası İngilizce olabilir");
  assert.match(tr.adim.islenir, /kendiliğinden işlenir/);
  assert.match(en.adim.gelir(false), /^The products reach the till by themselves, even while the day is closed/);
  assert.match(en.adim.gelir(true), /^The other products/);
  assert.match(en.adim.acele, /in a hurry.*Admin › Products › Refresh products/);
  assert.match(en.adim.islenir, /by itself/);
  assert.notEqual(tr.adimlar(true), tr.adimlar(false));
  assert.equal(tr.bekliyor(3), "Kasa bekliyor: 3 ürün kasada yok");
  assert.equal(en.bekliyor(1), "The till is waiting: 1 product is not on the till");
  assert.equal(en.bekliyor(1200), "The till is waiting: 1,200 products are not on the till");
  for (const m of [tr, en]) for (const n of ["arsivde", "satis_disi", "fiyat_sifir", "vergi_kodu", "kdv_yok"] as const) assert.ok(m.neden[n].length > 3, n);
});

test("kasaya gitmeyen ürün: düzeltebilene ne yapacağı, personele müdüre haber vermesi; Tamamla penceresinde geri çekme değil okutmayı geri alma", () => {
  for (const [dil, duzelt, haber, geriCek, geriAl] of [
    ["tr", /Ürünler ekranında düzeltin/, /müdüre haber verin/, /geri çekin/, /okutmasını bu belgeden geri alın/],
    ["en", /correct it on the Products screen/, /tell the manager/, /withdraw/, /undo its scans/],
  ] as const) {
    const { belge, tamamla } = kasadaYokMetinleri(dil).adim.duzelt;
    for (const [metin, var_, yok] of [
      [belge(true), [duzelt, geriCek], [haber, geriAl]],
      [belge(false), [haber], [duzelt, geriCek, geriAl]],
      [tamamla(true), [duzelt, geriAl], [haber, geriCek]],
      [tamamla(false), [haber, geriAl], [duzelt, geriCek]],
    ] as const) {
      for (const x of var_) assert.match(metin, x);
      for (const x of yok) assert.doesNotMatch(metin, x);
    }
  }
});

test("listede kısa biçim: en çok iki ad, kalanı sayıyla; adlar kesin değilse ad yazılmaz", () => {
  const m = kasadaYokMetinleri("tr");
  const v = (adlar: string[], sayi: number | null, kesin = true) => ({ sayi, kesin, an: null, urunler: adlar.map((ad, i) => ({ urunId: i + 1, ad })) });
  assert.match(m.listede(v(["Bowl"], 1)), /^Kasa bekliyor: 1 ürün kasada yok \(Bowl\)\. Ürünler kendiliğinden gelir, belge kendiliğinden işlenir$/);
  assert.match(m.listede(v(["Bowl", "Mug", "Tray", "Vase"], 4)), /\(Bowl, Mug ve 2 ürün daha\)/);
  assert.match(m.listede(v(["Bowl"], 3)), /\(Bowl ve 2 ürün daha\)/);
  assert.doesNotMatch(m.listede(v(["Bowl", "Mug"], 1, false)), /Bowl/);
  assert.match(kasadaYokMetinleri("en").listede(v(["Bowl", "Mug", "Tray"], 3)), /\(Bowl, Mug and 1 more product\)/);
  // Kasaya gönderilmeyen ürün varsa menüyü yenilemek yetmez: belge açılır
  const nedenli = { ...v(["Bowl"], 1), urunler: [{ urunId: 1, ad: "Bowl", neden: "fiyat_sifir" as const }] };
  assert.match(m.listede(nedenli), /panelde düzeltilmesi gerekir/, "personele de yazar: kimseye buyurmaz");
  assert.doesNotMatch(m.listede(nedenli), /kendiliğinden/);
  // Adlar kesin değilse eksik olan, kendiliğinden gelecek öbür ürün olabilir: satır iki yönde de söz vermez
  const belirsiz = { ...nedenli, kesin: false };
  assert.match(m.listede(belirsiz), /kasada yok\. Ne olacağı belgede yazar$/);
  assert.match(kasadaYokMetinleri("en").listede(belirsiz), /not on the till\. The document shows what happens next$/);
});

test("öbür metinler de gün kapalıyken doğru: 'günü açın' demez, on dakikayı koşulsuz söz vermez", () => {
  for (const [dil, dugme] of [["tr", /Menüyü yenile/], ["en", /Refresh products/]] as const) {
    const oneri = onayNoktalariMetni[dil].kasadaYok.oneri;
    assert.match(oneri, dugme);
    const hata = magazaHata[dil].belge.onay.hicbiriKasadaYok;
    assert.match(hata, dugme);
    for (const x of [oneri, hata]) assert.doesNotMatch(x, /günü açın|[Oo]pen the day/);
    const sure = urunMetinleri(dil).kasayaSuresi;
    assert.match(sure, dugme);
    assert.match(sure, dil === "tr" ? /gün açıkken/ : /day is open/, "süre gün açıkken geçerlidir");
    // Sahibin sözü: mağazada kimseye iş çıkarma; düğme yalnız acelesi olana
    const kendiliginden = dil === "tr" ? /kendiliğinden|kendisi alır/ : /by (itself|themselves)/;
    for (const x of [oneri, hata, sure, onayMetinleri(dil).kasaBekliyor.urun_yok]) {
      assert.match(x, kendiliginden);
      assert.match(x, dil === "tr" ? /[Aa]cele varsa/ : /in a hurry/);
      assert.match(x, dugme);
    }
  }
});
