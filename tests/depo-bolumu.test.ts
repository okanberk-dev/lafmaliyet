// Depo bölümlerinin saf kuralları (docs/MAGAZA-STOK.md › Depo bölümleri), veritabanısız:
// - ad kuralı (Türkçe büyük-küçük harf, "Bölümsüz" ayrılmış), sıra (Raf A2, Raf A10'dan önce), son kullanılanlar, adres;
// - uygulanan belgenin etkisi: giriş, çıkış (adlı bölüm eksiye düşmez, tek bölüm kuralı), sayım (bölümüyle, bölümsüz,
//   sıfırlanan), geri alınan adlı okutma;
// - rastgele 1.000 dizi: her adımdan sonra bölümler + Bölümsüz = deponun miktarı, hiçbir bölüm sıfırın altında değil; her adım
//   bölümünü söylerse her bölüm gerçeğe eşit; bölümleriyle yapılan tam sayım önceki hâl ne olursa olsun eşitler;
// - metinlerin iki dili ve hata cümlelerinin kodları.
// Çalıştırma: npx tsx --test tests/depo-bolumu.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  belgeBolumHareketleri,
  BOLUM_AD_AYRILMIS,
  BOLUM_AD_BOS,
  BOLUM_AD_UZUN,
  BOLUM_YAZDIRILAMAZ,
  BOLUM_YOK,
  bolumBakiyesi,
  bolumdenAliyorMu,
  bolumKaydetSemasi,
  bolumleriSirala,
  bolumSorgusu,
  bolumSorgusuOku,
  bosalacakBolumler,
  depoBolumDagilimi,
  depoUrunleri,
  eklenemeyenlerdenCikar,
  okutmaBolumuSemasi,
  okutmaDeposu,
  sonBolumEkle,
  sonBolumlerUste,
  uygulananDegisimler,
  type BolumHareketi,
  type BolumOkutmasi,
  type BolumStogu,
} from "../src/lib/perakende/depo-bolumu";
import { bolumDagilimiMetni, DEPO_BOLUMU_HATA_KODLARI, depoBolumuMetinleri, depoBolumuHataKodu, depoBolumuHatasi } from "../src/lib/perakende/depo-bolumu-metin";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { DEPO_KAPALI } from "../src/lib/perakende/ic-depo";
import { icDepoMetinleri } from "../src/lib/perakende/ic-depo-metin";
import { belgeSemaHatasi } from "../src/lib/perakende/stok-belgesi";

const hataOf = (r: { success: boolean; error?: unknown }) => (r.success ? null : belgeSemaHatasi(r.error as never));
const an = new Date("2026-12-20T09:00:00Z");
/** `[bolumId, miktar]` olarak, bölüme göre */
const kisa = (l: BolumHareketi[]) => l.map((x) => [x.bolumId, x.miktar]).sort((a, b) => a[0] - b[0]);
const ok = (bolumId: number | null, adet: number, urunId = 1): BolumOkutmasi => ({ urunId, adet, bolumId });
const st = (bolumId: number, simdi: number, oAn = simdi, urunId = 1): BolumStogu => ({ bolumId, urunId, simdi, oAn });

test("ad: kırpılır, 1-40 karakter, yazdırılabilir; Bölümsüz ve No section ayrılmış (her yazımıyla)", () => {
  assert.deepEqual(bolumKaydetSemasi.parse({ ad: "  Raf   A1 " }), { ad: "Raf A1" });
  assert.deepEqual(bolumKaydetSemasi.parse({ id: 4, ad: "x".repeat(40) }), { id: 4, ad: "x".repeat(40) });
  assert.equal(hataOf(bolumKaydetSemasi.safeParse({ ad: "  " })), BOLUM_AD_BOS);
  assert.equal(hataOf(bolumKaydetSemasi.safeParse({})), BOLUM_AD_BOS);
  assert.equal(hataOf(bolumKaydetSemasi.safeParse({ ad: "x".repeat(41) })), BOLUM_AD_UZUN);
  assert.equal(hataOf(bolumKaydetSemasi.safeParse({ ad: "Raf\u0007" })), BOLUM_YAZDIRILAMAZ);
  for (const ad of ["Bölümsüz", "BÖLÜMSÜZ", "bölümsüz", "No section", "NO SECTION", "no  section"]) assert.equal(hataOf(bolumKaydetSemasi.safeParse({ ad })), BOLUM_AD_AYRILMIS, ad);
  for (const id of [0, -1, 1.5, "3"]) assert.equal(hataOf(bolumKaydetSemasi.safeParse({ id, ad: "Raf" })), BOLUM_YOK, String(id));
  assert.equal(hataOf(bolumKaydetSemasi.safeParse({ ad: "Raf", miktar: 3 })), "Tanınmayan alan: miktar");
});

test("eklenemeyen adlar: yeniden denenen ya da eklenen ad listeden çıkar, ötekiler kalır; adsız satır her denemede çıkar", () => {
  const l = ["Raf A1", "Raf A2", "", "Raf A3"].map((ad) => ({ ad, metin: "Kaydedilemedi" }));
  assert.deepEqual(eklenemeyenlerdenCikar(l, " raf  a1 ").map((x) => x.ad), ["Raf A2", "Raf A3"]);
  assert.deepEqual(eklenemeyenlerdenCikar(l, "Raf B1").map((x) => x.ad), ["Raf A1", "Raf A2", "Raf A3"]);
  assert.deepEqual(eklenemeyenlerdenCikar(l, "").map((x) => x.ad), ["Raf A1", "Raf A2", "Raf A3"]);
});

test("sıra sayıları sayı olarak okur; son kullanılanlar en çok üç ve en yenisi önce", () => {
  const l = ["Raf A10", "Raf B1", "Raf A2", "çekmece", "Raf A1"].map((ad, i) => ({ id: i + 1, ad }));
  assert.deepEqual(bolumleriSirala(l, "tr").map((x) => x.ad), ["çekmece", "Raf A1", "Raf A2", "Raf A10", "Raf B1"]);
  assert.deepEqual(bolumleriSirala(l, "en").map((x) => x.ad), ["çekmece", "Raf A1", "Raf A2", "Raf A10", "Raf B1"]);
  let son: number[] = [];
  for (const id of [1, 2, 3, 2, 4]) son = sonBolumEkle(son, id);
  assert.deepEqual(son, [4, 2, 3, 1]);
  for (let i = 10; i < 40; i++) son = sonBolumEkle(son, i);
  assert.deepEqual([son.length, son[0]], [12, 39]);
  assert.equal(sonBolumlerUste(l, [1, 2, 3, 4]).sonlar.length, 3);
  const s = sonBolumlerUste(l, [99, 4, 2, 4]);
  assert.deepEqual([s.sonlar.map((x) => x.id), s.oteki.map((x) => x.id)], [[4, 2], [1, 3, 5]]);
});

test("adres: yok Bölümsüz, pozitif tam sayı bölüm, başka her şey hepsi", () => {
  assert.equal(bolumSorgusuOku("yok"), null);
  assert.equal(bolumSorgusuOku("12"), 12);
  for (const v of [undefined, "", "0", "-1", "1.5", "abc", "99999999999", ["1"], 5]) assert.equal(bolumSorgusuOku(v), "tumu", String(v));
  assert.deepEqual([bolumSorgusu("tumu"), bolumSorgusu(null), bolumSorgusu(7)], [null, "yok", "7"]);
});

test("okutmanın deposu: transferde hedef depo, hedef Mağaza ise kaynak; bölüm sorusu yalnız depodan alınanda", () => {
  const d = (tur: string, depoId: number | null, hedefDepoId: number | null = null) => ({ tur, depoId, hedefDepoId });
  assert.deepEqual([d("mal_kabul", 3), d("cikis", 3), d("sayim", 3), d("sayim", null), d("transfer", null, 4), d("transfer", 3, 4), d("transfer", 3)].map(okutmaDeposu), [3, 3, 3, null, 4, 4, 3]);
  assert.deepEqual([d("mal_kabul", 3), d("cikis", 3), d("cikis", null), d("transfer", null, 4), d("transfer", 3, 4), d("transfer", 3)].map(bolumdenAliyorMu), [false, true, false, false, false, true]);
});

test("bölüm değiştirme seçimi: tek okutma ya da bir bölümün okutmaları", () => {
  const id = "0A1B2C3D-0000-4000-8000-000000000001";
  assert.deepEqual(okutmaBolumuSemasi.parse({ okutmaId: id }), { okutmaId: id.toLowerCase() });
  assert.deepEqual(okutmaBolumuSemasi.parse({ kaynakBolumId: null, urunId: 5 }), { kaynakBolumId: null, urunId: 5 });
  assert.deepEqual(okutmaBolumuSemasi.parse({ kaynakBolumId: 2 }), { kaynakBolumId: 2 });
  assert.deepEqual(okutmaBolumuSemasi.parse({ okutmaIds: [id] }), { okutmaIds: [id.toLowerCase()] });
  for (const x of [{}, { okutmaId: "x" }, { okutmaId: id, kaynakBolumId: 1 }, { kaynakBolumId: "1" }, { okutmaIds: [] }, { okutmaIds: ["x"] }, { okutmaIds: [id], urunId: 1 }, null]) assert.ok(!okutmaBolumuSemasi.safeParse(x).success, JSON.stringify(x));
});

// ---------------------------------------------------------------- Belgenin etkisi

test("giriş: her adlı bölüme okutulan kadar; bölümsüz okutma ve kasanın uygulamadığı ürün yazılmaz", () => {
  const e = belgeBolumHareketleri({ yon: "giris", an, urunler: [1, 1], okutmalar: [ok(10, 2), ok(10, 3), ok(11, 1), ok(null, 4), ok(10, 9, 2)] });
  assert.deepEqual(e, [
    { bolumId: 10, urunId: 1, miktar: 5, an },
    { bolumId: 11, urunId: 1, miktar: 1, an },
  ]);
});

test("çıkış: adlı bölümden en çok içindeki; kalan Bölümsüz'den, yetmezse ve ürün tek bölümdeyse oradan", () => {
  const cikis = (okutmalar: BolumOkutmasi[], stok: BolumStogu[], bakiye?: number) =>
    kisa(belgeBolumHareketleri({ yon: "cikis", an, urunler: [1], okutmalar, stok, bakiye: new Map(bakiye === undefined ? [] : [[1, bakiye]]) }));
  assert.deepEqual(cikis([ok(10, 3)], [st(10, 5)], 2), [[10, -3]]);
  // Bölümde olandan fazlası: bölüm sıfırda durur, kalan Bölümsüz'den (önce 5 + 4 bölümsüz = 9, çıkan 7)
  assert.deepEqual(cikis([ok(10, 7)], [st(10, 5)], 2), [[10, -5]]);
  // Bölümsüz yetiyor: bölümlere dokunulmaz
  assert.deepEqual(cikis([ok(null, 3)], [st(10, 5)], 6), []);
  // Bölümsüz'de 1 vardı, 3 alındı: 2'si tek bölümden
  assert.deepEqual(cikis([ok(null, 3)], [st(10, 5)], 3), [[10, -2]]);
  // İki bölümde: tahmin edilmez, Bölümsüz eksiye düşer
  assert.deepEqual(cikis([ok(null, 3)], [st(10, 5), st(11, 1)], 3), []);
  // Adlı bölüm boşalınca öteki bölüm tek kalır
  assert.deepEqual(cikis([ok(10, 5), ok(null, 2)], [st(10, 5), st(11, 3)], 1), [[10, -5], [11, -2]]);
  // Kasa çift için miktar bildirmediyse yalnız adlı bölüm
  assert.deepEqual(cikis([ok(10, 1), ok(null, 3)], [st(10, 5)]), [[10, -1]]);
  // Eksi depo miktarı: çıkandan fazlası alınmaz
  assert.deepEqual(cikis([ok(null, 1)], [st(10, 5)], -4), [[10, -1]]);
});

test("sayım: bölümüyle sayılan ürünün bütün bölümleri sayılana döner, okutmadan sonraki hareket korunur", () => {
  const say = (adet: number, okutmalar: BolumOkutmasi[], stok: BolumStogu[]) =>
    kisa(belgeBolumHareketleri({ yon: "sayim", sayilan: [{ urunId: 1, adet, t: an }], sifirlanan: [], okutmalar, stok }));
  assert.deepEqual(say(7, [ok(10, 4), ok(11, 3)], [st(10, 6), st(12, 2)]), [[10, -2], [11, 3], [12, -2]]);
  // Bir kısmı bölümsüz sayıldı: o kısım Bölümsüz'de kalır
  assert.deepEqual(say(5, [ok(10, 2), ok(null, 3)], [st(10, 2), st(11, 1)]), [[11, -1]]);
  // t'den sonra 10'a 4 girdi, 11'den 1 çıktı
  assert.deepEqual(say(3, [ok(10, 3)], [st(10, 9, 5), st(11, 1, 2)]), [[10, -2], [11, -1]]);
  // Bölümsüz sayım: bölümler kalır; eksik tek bölümdeyse oradan düşer
  assert.deepEqual(say(6, [ok(null, 6)], [st(10, 5)]), []);
  assert.deepEqual(say(2, [ok(null, 2)], [st(10, 5)]), [[10, -3]]);
  assert.deepEqual(say(2, [ok(null, 2)], [st(10, 5), st(11, 1)]), []);
  assert.deepEqual(say(0, [ok(null, 1)], [st(10, 2, 9)]), [[10, -2]], "bölümde olandan fazlası düşmez");
  // Adlı okutma geri alınıp bölümsüz okutuldu: canlı okutmalar yalnız bölümsüz
  assert.deepEqual(say(5, [ok(null, 5)], [st(10, 3), st(11, 2)]), []);
});

test("sayım sürerken çıkan mal: bölümler kasanın bildirdiği miktarı aşarsa ve ürün tek bölümdeyse, çıkışın bölümünden düşemeyen kadarı oradan düşer", () => {
  const say = (bakiye: number | undefined, okutmalar: BolumOkutmasi[], stok: BolumStogu[], ek: { adet?: number; sifir?: boolean; dusemeyen?: number } = {}) =>
    kisa(
      belgeBolumHareketleri({
        yon: "sayim",
        sayilan: ek.sifir ? [] : [{ urunId: 1, adet: ek.adet ?? 5, t: an }],
        sifirlanan: ek.sifir ? [{ urunId: 1, t: an }] : [],
        okutmalar,
        stok,
        bakiye: new Map(bakiye === undefined ? [] : [[1, bakiye]]),
        dusemeyen: new Map([[1, ek.dusemeyen ?? 99]]),
      }),
    );
  // Çıkışın bildirimi henüz gelmediyse ("düşemeyen" yok) sayım düşmez: o bildirim kendisi düşer
  assert.deepEqual(say(2, [ok(10, 5)], [], { dusemeyen: 0 }), [[10, 5]]);
  assert.deepEqual(say(1, [ok(10, 5)], [], { dusemeyen: 3 }), [[10, 2]], "yalnız bildirimi gelen çıkış kadar");
  // İlk yerleştirme: 5'i raf 10'da sayıldı, o sırada 3'ü çıktı (defterde bölüm henüz boştu)
  assert.deepEqual(say(2, [ok(10, 5)], []), [[10, 2]]);
  assert.deepEqual(say(0, [ok(10, 5)], []), [], "hepsi çıktıysa satır yazılmaz");
  assert.deepEqual(say(-1, [ok(10, 5)], []), [], "bölüm eksiye düşmez");
  assert.deepEqual(say(5, [ok(10, 5)], []), [[10, 5]]);
  assert.deepEqual(say(8, [ok(10, 5)], []), [[10, 5]], "kasadaki fazlası Bölümsüz'dür");
  assert.deepEqual(say(undefined, [ok(10, 5)], []), [[10, 5]], "kasa miktar bildirmediyse yalnız sayılan");
  // İki bölümde: hangisinden çıktığı bilinmez, Bölümsüz eksi görünür
  assert.deepEqual(say(2, [ok(10, 3), ok(11, 2)], []), [[10, 3], [11, 2]]);
  // Okutulmayan bölüm sıfırlanınca tek bölüm kalır
  assert.deepEqual(say(2, [ok(10, 5)], [st(11, 4)]), [[10, 2], [11, -4]]);
  // Bölümsüz sayım ve sıfırlanan ürün: sonradan giren tek bölümdeyken Bölümsüz'den çıkan
  assert.deepEqual(say(1, [ok(null, 8)], [st(10, 3)], { adet: 8 }), [[10, -2]]);
  assert.deepEqual(say(2, [], [st(10, 4, 0)], { sifir: true }), [[10, -2]]);
});

test("sayım: sıfırlanan üründen bitişten sonra belgeyle çıkan mal çıktığı bölümde bırakılır; çıktığı bölüm yazılı değilse Bölümsüz'de kalır", () => {
  // 10 kayıtlıydı, bitişten sonra 4 çıktı, 6 geldi: rafta sonradan gelen 6
  const kalanla = (kalan: number | undefined, stok: BolumStogu[]) => kisa(belgeBolumHareketleri({ yon: "sayim", sayilan: [], sifirlanan: [{ urunId: 1, t: an, kalan }], okutmalar: [], stok }));
  const cikti = (x: BolumStogu, cikan: number): BolumStogu => ({ ...x, cikan });
  assert.deepEqual(kalanla(4, [cikti(st(10, 12, 10), 4)]), [[10, -6]]);
  assert.deepEqual(kalanla(undefined, [cikti(st(10, 12, 10), 4)]), [[10, -10]]);
  assert.deepEqual(kalanla(4, [cikti(st(10, 12, 10), 4), st(11, 3, 0)]), [[10, -6]], "sonradan mal gelen bölüm");
  assert.deepEqual(kalanla(4, [st(10, 6, 6), cikti(st(11, 6, 4), 4)]), [[10, -6]], "iki bölümdeydi, ikincisinden çıktı");
  assert.deepEqual(kalanla(4, [cikti(st(10, 12, 6), 4)]), [[10, -2]], "kalanı Bölümsüz'deydi, çıkan bölümden çıktı");
  assert.deepEqual(kalanla(4, [st(10, 6, 6), st(11, 6, 0)]), [[10, -6]], "Bölümsüz'den çıktı: bölümde olmayan mal görünmez");
});

test("sayım: sıfırlanan ürün bitiş anındaki stoğunu kaybeder, sonrası kalır; sayılan ürün ikinci kez işlenmez; tarih satırınki", () => {
  const bitti = new Date("2026-12-20T12:00:00Z");
  const e = belgeBolumHareketleri({
    yon: "sayim",
    sayilan: [{ urunId: 1, adet: 2, t: an }],
    sifirlanan: [{ urunId: 1, t: bitti }, { urunId: 2, t: bitti }],
    okutmalar: [ok(10, 2)],
    stok: [st(10, 1), st(10, 7, 4, 2), st(11, 3, 3, 2)],
  });
  assert.deepEqual(e, [
    { bolumId: 10, urunId: 1, miktar: 1, an },
    { bolumId: 10, urunId: 2, miktar: -4, an: bitti },
    { bolumId: 11, urunId: 2, miktar: -3, an: bitti },
  ]);
});

test("boşalacak bölümler: yalnız bölüm adıyla sayılan ürünün okutulmadığı dolu bölümler", () => {
  const bolumler = [{ id: 11, ad: "Raf A2" }, { id: 10, ad: "Raf A1" }];
  const stok = [st(10, 4), st(11, 6), st(11, 5, 5, 2), st(10, 1, 1, 3)];
  // Uygulamayla aynı kural: ilk okutmadan sonra giren kalır, yalnız o andaki stok sıfırlanır
  assert.deepEqual(bosalacakBolumler(bolumler, [1], [ok(10, 5)], [st(11, 2, 0)]), []);
  assert.deepEqual(bosalacakBolumler(bolumler, [1], [ok(10, 5)], [st(11, 6, 4)]), [{ ad: "Raf A2", urun: 1, adet: 4 }]);
  assert.deepEqual(bosalacakBolumler(bolumler, [1], [ok(10, 5)], [st(11, 1, 4)]), [{ ad: "Raf A2", urun: 1, adet: 1 }]);
  assert.deepEqual(bosalacakBolumler(bolumler, [1, 2, 3], [ok(10, 4), ok(10, 1, 2), ok(null, 1, 3)], stok), [{ ad: "Raf A2", urun: 2, adet: 11 }]);
  assert.deepEqual(bosalacakBolumler(bolumler, [2], [ok(10, 4), ok(10, 1, 2)], stok), [{ ad: "Raf A2", urun: 1, adet: 5 }], "reddedilen satır sayılmaz");
  assert.deepEqual(bosalacakBolumler(bolumler, [1], [ok(10, 1), ok(11, 1)], stok), []);
});

// ---------------------------------------------------------------- Dağılım

test("uygulanan belgenin depodaki değişimi: yönü türünden, sayımda fark; reddedilen, kasada olmayan ve uygulanmayan satır girmez", () => {
  const satir = (urunId: number, sayilan: number, ek: Partial<Parameters<typeof uygulananDegisimler>[1][number]> = {}) => ({ urunId, sayilan, sayilmadi: false, kasadaYok: false, karar: null, uygulanmadi: null, fark: null, ...ek });
  const mal = [satir(1, 5), satir(2, 3, { uygulanmadi: "hizmet" }), satir(3, 0)];
  assert.deepEqual(["mal_kabul", "cikis", "transfer"].map((tur) => uygulananDegisimler({ tur, sayilmayanlar: null }, mal)), [[[1, 5]], [[1, -5]], [[1, -5]]]);
  const sayim = [satir(1, 5, { fark: -2 }), satir(2, 4, { fark: 0, karar: "onay" }), satir(3, 1, { fark: 1, karar: "ret" }), satir(4, 1, { kasadaYok: true }), satir(5, 2), satir(6, 2, { fark: 2, uygulanmadi: "urun_yok" }), satir(7, 0, { fark: -6, sayilmadi: true })];
  assert.deepEqual(uygulananDegisimler({ tur: "sayim", sayilmayanlar: "degistirme" }, sayim), [[1, -2], [2, 0]]);
  assert.deepEqual(uygulananDegisimler({ tur: "sayim", sayilmayanlar: "sifirla" }, sayim), [[1, -2], [2, 0], [7, -6]]);
});

test("dağılım: bölümler sırasıyla, sonda Bölümsüz; toplam deponun miktarı; deponun miktarı sıfırken bölümler kaybolmaz", () => {
  const bolumler = [{ id: 10, ad: "Raf A1", arsiv: false }, { id: 11, ad: "Raf A2", arsiv: true }, { id: 12, ad: "Raf A3", arsiv: false }];
  const m = depoBolumuMetinleri;
  const d = depoBolumDagilimi(12, bolumler, new Map([[10, 8], [12, 0]]));
  assert.deepEqual(d.map((x) => [x.id, x.miktar]), [[10, 8], [null, 4]]);
  assert.equal(bolumDagilimiMetni(d, m.tr, String), "Raf A1 8, Bölümsüz 4");
  assert.equal(bolumDagilimiMetni(depoBolumDagilimi(0, bolumler, new Map([[11, 3]])), m.en, String), "Raf A2 (Archived) 3, No section -3");
  // Hiçbir bölümde olmayan ürün de Bölümsüz yazılır: yerleştirilmesi gerektiği görünür
  for (const x of [undefined, new Map([[10, 0]])]) assert.deepEqual(depoBolumDagilimi(5, bolumler, x).map((y) => [y.id, y.miktar]), [[null, 5]]);
  assert.deepEqual(depoBolumDagilimi(0, bolumler, undefined), []);
  // Bölümü olmayan ya da bütün bölümleri arşivde ve boş olan depoda yalnız deponun miktarı
  assert.deepEqual(depoBolumDagilimi(5, [], undefined), []);
  assert.deepEqual(depoBolumDagilimi(5, [bolumler[1]], undefined), []);

  const stok = new Map([[1, new Map([[10, 8]])], [3, new Map([[10, 2]])], [4, new Map([[10, 0]])]]);
  const urunler = depoUrunleri([[2, 5], [1, 12]], stok);
  assert.deepEqual(urunler, [[1, 12], [2, 5], [3, 0]]);
  assert.deepEqual(bolumBakiyesi(urunler, stok, 10), [[1, 8], [3, 2]]);
  assert.deepEqual(bolumBakiyesi(urunler, stok, null), [[1, 4], [2, 5], [3, -2]]);
});

// ---------------------------------------------------------------- Rastgele diziler

/** Tohumlu rastgele (mulberry32) */
function rastgele(tohum: number) {
  let a = tohum >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

/** Bir deponun benzetimi: gerçek yerler (null: bölümsüz), kasanın miktarı ve bölüm defteri */
class Depo {
  readonly gercek = new Map<string, number>();
  readonly kasa = new Map<number, number>();
  readonly defter: BolumHareketi[] = [];
  saat = Date.parse("2026-12-01T06:00:00Z");
  constructor(readonly bolumler: readonly number[], readonly urunler: readonly number[]) {}
  an() {
    return new Date((this.saat += 60_000));
  }
  yer(u: number, b: number | null) {
    return this.gercek.get(`${u}:${b}`) ?? 0;
  }
  ekle(u: number, b: number | null, n: number) {
    this.gercek.set(`${u}:${b}`, this.yer(u, b) + n);
  }
  bolum(u: number, b: number, t = Infinity) {
    return this.defter.reduce((m, x) => (x.urunId === u && x.bolumId === b && x.an.getTime() <= t ? m + x.miktar : m), 0);
  }
  stok(anlar: (u: number) => Date) {
    return this.urunler.flatMap((urunId) => this.bolumler.map((bolumId) => ({ urunId, bolumId, simdi: this.bolum(urunId, bolumId), oAn: this.bolum(urunId, bolumId, anlar(urunId).getTime()) })));
  }
  denetle(iz: string) {
    for (const u of this.urunler) {
      const stok = new Map(this.bolumler.map((b) => [b, this.bolum(u, b)]));
      for (const [b, q] of stok) assert.ok(q >= 0, `${iz}: bölüm ${b} eksi (${q})`);
      const kasa = this.kasa.get(u) ?? 0;
      const d = depoBolumDagilimi(kasa, this.bolumler.map((id) => ({ id, ad: `R${id}`, arsiv: false })), stok);
      assert.equal(d.reduce((m, x) => m + x.miktar, 0), kasa, `${iz}: toplam`);
    }
  }
  esit(iz: string) {
    for (const u of this.urunler) for (const b of this.bolumler) assert.equal(this.bolum(u, b), this.yer(u, b), `${iz}: ürün ${u} bölüm ${b}`);
  }
}

function adim(d: Depo, r: (n: number) => number, dogru: boolean) {
  const u = d.urunler[r(d.urunler.length)];
  const secim = [...d.bolumler, null];
  const yer = secim[r(secim.length)];
  /** Söylenen bölüm: doğru kipte gerçeği, değilse arada bir yanlışı ya da hiç */
  const soyle = () => (dogru || r(3) ? yer : secim[r(secim.length)]);
  const tur = r(3);
  if (tur === 0) {
    const n = 1 + r(9);
    d.ekle(u, yer, n);
    d.kasa.set(u, (d.kasa.get(u) ?? 0) + n);
    d.defter.push(...belgeBolumHareketleri({ yon: "giris", an: d.an(), urunler: [u], okutmalar: [ok(soyle(), n, u)] }));
  } else if (tur === 1) {
    const n = dogru ? Math.min(1 + r(5), d.yer(u, yer)) : 1 + r(5);
    if (n <= 0) return;
    d.ekle(u, yer, -n);
    d.kasa.set(u, (d.kasa.get(u) ?? 0) - n);
    const an = d.an();
    d.defter.push(...belgeBolumHareketleri({ yon: "cikis", an, urunler: [u], okutmalar: [ok(soyle(), n, u)], stok: d.stok(() => an), bakiye: new Map([[u, d.kasa.get(u)!]]) }));
  } else sayim(d, r, dogru ? "dogru" : r(2) ? "bolumsuz" : "dogru", [u]);
}

/** Depo sayımı: gerçek yer sayılır; okutma ile uygulama arasında mal girebilir (kasa da o malı farkın dışında tutar) */
function sayim(d: Depo, r: (n: number) => number, kip: "dogru" | "bolumsuz", urunler: readonly number[]) {
  const t = d.an();
  const okutmalar: BolumOkutmasi[] = [];
  const adetler = new Map<number, number>();
  for (const u of urunler) {
    for (const b of [...d.bolumler, null]) {
      const n = Math.max(0, d.yer(u, b));
      // Gerçekte eksi yer olmaz (yanlış kipte fazla çıkış): sayılan sıfırdan başlar
      d.gercek.set(`${u}:${b}`, n);
      if (n > 0) okutmalar.push(ok(kip === "bolumsuz" ? null : b, n, u));
      adetler.set(u, (adetler.get(u) ?? 0) + n);
    }
  }
  const once = new Map(urunler.map((u) => [u, d.kasa.get(u) ?? 0]));
  if (r(2)) {
    const u = urunler[r(urunler.length)];
    const b = d.bolumler[r(d.bolumler.length)];
    d.ekle(u, b, 2);
    d.kasa.set(u, (d.kasa.get(u) ?? 0) + 2);
    d.defter.push(...belgeBolumHareketleri({ yon: "giris", an: d.an(), urunler: [u], okutmalar: [ok(b, 2, u)] }));
  }
  for (const u of urunler) d.kasa.set(u, (d.kasa.get(u) ?? 0) + adetler.get(u)! - once.get(u)!);
  const sayilan = urunler.filter((u) => adetler.get(u)! > 0).map((urunId) => ({ urunId, adet: adetler.get(urunId)!, t }));
  const sifirlanan = urunler.filter((u) => !(adetler.get(u)! > 0)).map((urunId) => ({ urunId, t }));
  d.defter.push(...belgeBolumHareketleri({ yon: "sayim", sayilan, sifirlanan, okutmalar, stok: d.stok(() => t), bakiye: new Map(urunler.map((u) => [u, d.kasa.get(u)!])) }));
}

test("rastgele 1.000 dizi: bölümler + Bölümsüz = deponun miktarı, bölüm eksiye düşmez; doğru bilgi doğru bölümü verir", () => {
  for (let tohum = 1; tohum <= 1000; tohum++) {
    const r = rastgele(tohum);
    const dogru = tohum % 2 === 0;
    const d = new Depo([10, 11, 12], [1, 2]);
    for (let i = 0; i < 12; i++) {
      adim(d, r, dogru);
      const iz = `tohum ${tohum} adım ${i}`;
      d.denetle(iz);
      if (dogru) d.esit(iz);
    }
    // Bölümleriyle sayım: bölümsüz duran mal da bir bölüme konup orada okutulur (hiç bölüm söylenmeyen ürünün bölümleri kalırdı)
    for (const u of d.urunler) {
      d.ekle(u, 10, Math.max(0, d.yer(u, null)));
      d.gercek.set(`${u}:null`, 0);
    }
    sayim(d, r, "dogru", d.urunler);
    d.denetle(`tohum ${tohum} sayım`);
    d.esit(`tohum ${tohum} sayım`);
  }
});

// ---------------------------------------------------------------- Metin

test("hata cümleleri: her kodun iki dilde metni var, cümle koda döner, nokta ve ham kimlik yok", () => {
  const { tr, en } = depoBolumuMetinleri;
  for (const k of DEPO_BOLUMU_HATA_KODLARI) {
    assert.equal(depoBolumuHataKodu(tr.hata[k]), k);
    assert.equal(depoBolumuHatasi("en", tr.hata[k]), en.hata[k]);
    for (const x of [tr.hata[k], en.hata[k]]) assert.ok(x && !/[.!]$/.test(x), x);
  }
  assert.equal(depoBolumuHataKodu("başka"), null);
  assert.notEqual(depoBolumuHatasi("en", DEPO_KAPALI), DEPO_KAPALI, "depo cümlesi de çevrilir");
  // Bölümün olmayan cümle de ekranın dilinde: eylem kişinin dilinde döner, ekran şubenin dilindedir
  const ortak = [
    [magazaHata.tr.belge.kapali, magazaHata.en.belge.kapali],
    [magazaHata.tr.belge.yetkiYok, magazaHata.en.belge.yetkiYok],
    [magazaHata.tr.belge.onayYok, magazaHata.en.belge.onayYok],
  ];
  for (const [t, e] of ortak) {
    assert.notEqual(t, e);
    for (const x of [t, e]) assert.deepEqual([depoBolumuHatasi("en", x), depoBolumuHatasi("tr", x)], [e, t]);
  }
  assert.equal(depoBolumuHatasi("en", "Tanınmayan cümle"), icDepoMetinleri("en").genelHata, "tanınmayan cümle İngilizce ekranda Türkçe yazılmaz");
  assert.equal(depoBolumuHatasi("tr", "Tanınmayan cümle"), "Tanınmayan cümle");
  assert.equal(depoBolumuHatasi("tr", ""), icDepoMetinleri("tr").genelHata);
  assert.equal(en.sayim.bosalacak("Raf A2", 1, 1), "Raf A2: 1 product, 1 piece will be set to zero");
  assert.equal(tr.belge.onay("Raf A1", 14, "Raf A2"), "Bu belgede Raf A1 ile okutulan 14 ürün Raf A2 bölümüne alınır");
});
