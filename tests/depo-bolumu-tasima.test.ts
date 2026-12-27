// Bölümler arası taşımanın saf kuralları ve bağlantıları (docs/MAGAZA-STOK.md › Bölümler arası taşıma), veritabanısız:
// - istek: 1-2.000 ürün, her ürün bir kez, adet tam sayı; kimlik küçük harfe çevrilir; tanınmayan alan yok;
// - deftere yazılan satırlar: ürün başına toplamı sıfır, Bölümsüz tarafı yazılmaz; yinelenen isteğin karşılaştırması;
// - adres yazılır ve geri okunur; depo transferinin dolu formu;
// - cihazda bekleyen kayıt aynen geri gelir, bozuk kayıt gönderilmez;
// - kategori seçenekleri, arama, iki dilin metinleri;
// - eksi Bölümsüz'ün bağlantısı ürünü, eksik adedi ve hedef Bölümsüz'ü taşır; düğmenin içindeki satırda bağlantı yok;
// - ekranın adresten başlangıcı: seçilemeyen deponun değerleri başka depoya uygulanmaz; arşivdeki deponun Bölümsüz'ünden başlanmaz;
// - geri alma: aynı liste ters yönde; arşivdeki yere geri taşıma ve düzeltmenin geri alınması sunulmaz;
// - düzeltme (`duzeltme`): yalnız bölümden Bölümsüz'e, listedeki ürün ve en çok taşınan adet.
// Çalıştırma: npx tsx --test tests/depo-bolumu-tasima.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BolumTasiBaglantisi, EksiBolumsuzNotu } from "../src/components/magaza/bolum-paylari";
import { StokBilgisi } from "../src/components/magaza/urun-parcalari";
import {
  bekleyenTasimaOku,
  BOLUM_YOK,
  bolumDuzeltmeAz,
  bolumDuzeltmeBitti,
  bolumKasaBekliyor,
  bolumTasiSemasi,
  bolumYetmiyor,
  eksikAdet,
  geriAlma,
  hareketlerAyni,
  kategoriSecenekleri,
  kaynaktaArama,
  tasimaAdresi,
  tasimaAdresiOku,
  tasimaBaslangici,
  tasimaHareketleri,
  TASIMA_SATIR_EN_COK,
  tasimaToplami,
  tasinabilir,
  yerSayimda,
  type TasimaSayimi,
} from "../src/lib/perakende/depo-bolumu";
import { depoBolumuHatasi, depoBolumuMetinleri } from "../src/lib/perakende/depo-bolumu-metin";
import { magazaHata } from "../src/lib/perakende/hata-metin";
import { DEPO_YOK } from "../src/lib/perakende/ic-depo";
import { depoEkraniMi, MAGAZA_BOLUMLER_ARASI_YOLU, transferAcmaYolu } from "../src/lib/perakende/magaza-ekranlari";
import { belgeSemaHatasi } from "../src/lib/perakende/stok-belgesi";
import type { StokGorunumu } from "../src/lib/perakende/urun-ekrani";

const h = magazaHata.tr.depoBolumu;
const KIMLIK = "3f0c9a52-6b1e-4c55-9d2f-0a1b2c3d4e5f";
const istek = (ek: Record<string, unknown> = {}) => ({ islemId: KIMLIK, depoId: 1, kaynakBolumId: 2, hedefBolumId: null, satirlar: [{ urunId: 7, adet: 3 }], ...ek });
const ret = (x: unknown) => {
  const r = bolumTasiSemasi.safeParse(x);
  return r.success ? null : belgeSemaHatasi(r.error);
};
const an = new Date("2026-12-25T09:00:00Z");

test("istek: kimlik, depo, bölümler, ürünler; her alanın kendi cümlesi", () => {
  assert.deepEqual(bolumTasiSemasi.parse(istek({ islemId: KIMLIK.toUpperCase() })), istek());
  assert.equal(ret(istek({ satirlar: [] })), h.satirYok);
  const cok = (n: number) => Array.from({ length: n }, (_, i) => ({ urunId: i + 1, adet: 1 }));
  assert.equal(ret(istek({ satirlar: cok(TASIMA_SATIR_EN_COK) })), null);
  assert.equal(ret(istek({ satirlar: cok(TASIMA_SATIR_EN_COK + 1) })), h.satirCok(TASIMA_SATIR_EN_COK));
  for (const adet of [0, -1, 1.5, "3", null, Number.NaN, 2 ** 53]) assert.equal(ret(istek({ satirlar: [{ urunId: 7, adet }] })), h.adetGecersiz, String(adet));
  assert.equal(ret(istek({ satirlar: [{ urunId: 7, adet: 1 }, { urunId: 7, adet: 2 }] })), magazaHata.tr.belge.bilgiGecersiz);
  assert.equal(ret(istek({ satirlar: [{ urunId: 0, adet: 1 }] })), magazaHata.tr.katalog.urunYok);
  assert.equal(ret(istek({ islemId: "1" })), magazaHata.tr.belge.bilgiGecersiz);
  assert.equal(ret(istek({ depoId: "1" })), DEPO_YOK);
  assert.equal(ret(istek({ kaynakBolumId: 0 })), BOLUM_YOK);
  assert.equal(ret(istek({ hedefBolumId: undefined })), BOLUM_YOK, "söylenmemiş hedef Bölümsüz sayılmaz");
  assert.ok(ret(istek({ sube: "x" })));
});

test("düzeltme: bölümden Bölümsüz'e, listedeki ürün, en çok taşınan adet; bekleyen kayıtta aynen durur", () => {
  const duzeltme = { urunId: 7, adet: 3 };
  assert.deepEqual(bolumTasiSemasi.parse(istek({ duzeltme })), istek({ duzeltme }));
  const kayit = { girdi: bolumTasiSemasi.parse(istek({ duzeltme })), kaynakAd: "Raf A1", hedefAd: null };
  assert.deepEqual(bekleyenTasimaOku(JSON.stringify(kayit)), kayit);
  for (const ek of [{ hedefBolumId: 3 }, { kaynakBolumId: null }, { kaynakBolumId: null, hedefBolumId: 2 }, { satirlar: [{ urunId: 8, adet: 3 }] }, { satirlar: [{ urunId: 7, adet: 2 }] }, { duzeltme: true }])
    assert.equal(ret(istek({ duzeltme, ...ek })), magazaHata.tr.belge.bilgiGecersiz, JSON.stringify(ek));
  assert.equal(ret(istek({ duzeltme: { urunId: 7, adet: 0 } })), h.adetGecersiz);
  assert.ok(ret(istek({ duzeltme: { ...duzeltme, x: 1 } })));
  assert.deepEqual([5, 0, -2, -1.5].map(eksikAdet), [0, 0, 2, 2]);
});

test("deftere yazılan satırlar: toplam sıfır, Bölümsüz tarafı yazılmaz; yinelenen istek sırasız karşılaştırılır", () => {
  const satirlar = [{ urunId: 7, adet: 3 }, { urunId: 8, adet: 1 }];
  const kisa = (kaynakBolumId: number | null, hedefBolumId: number | null) => tasimaHareketleri({ kaynakBolumId, hedefBolumId, satirlar }, an).map((x) => [x.bolumId, x.urunId, x.miktar]);
  assert.deepEqual(kisa(1, 2), [[1, 7, -3], [2, 7, 3], [1, 8, -1], [2, 8, 1]]);
  assert.deepEqual(kisa(null, 2), [[2, 7, 3], [2, 8, 1]]);
  assert.deepEqual(kisa(1, null), [[1, 7, -3], [1, 8, -1]]);
  const l = tasimaHareketleri({ kaynakBolumId: 1, hedefBolumId: 2, satirlar }, an);
  assert.equal(hareketlerAyni(l, [...l].reverse()), true);
  assert.equal(hareketlerAyni(l, l.slice(1)), false);
  assert.equal(hareketlerAyni(l, tasimaHareketleri({ kaynakBolumId: 2, hedefBolumId: 1, satirlar }, an)), false);
  assert.equal(hareketlerAyni(l, tasimaHareketleri({ kaynakBolumId: 1, hedefBolumId: 2, satirlar: [{ urunId: 7, adet: 2 }, satirlar[1]] }, an)), false);
  assert.equal(tasimaToplami(satirlar), 4);
  assert.deepEqual([5, 0, -2, 2.7].map(tasinabilir), [5, 0, 0, 2]);
});

test("adres: yazılan geri okunur; yok yalnız bölümde Bölümsüz; bozuk değer yok sayılır; ekran depo ekranı", () => {
  const a = { depo: 3, kaynak: null, hedef: 5, urun: 7, adet: 2 };
  const yol = tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, a);
  assert.equal(yol, "/panel/magaza/bolumler-arasi?depo=3&kaynak=yok&hedef=5&urun=7&adet=2");
  assert.deepEqual(tasimaAdresiOku(Object.fromEntries(new URL(yol, "https://ornek.com").searchParams)), a);
  assert.deepEqual(tasimaAdresiOku({ depo: "yok", kaynak: "0", hedef: "yok", urun: "7x", adet: ["1", "2"] }), { hedef: null });
  assert.equal(tasimaAdresi(MAGAZA_BOLUMLER_ARASI_YOLU, {}), MAGAZA_BOLUMLER_ARASI_YOLU);
  assert.equal(depoEkraniMi(MAGAZA_BOLUMLER_ARASI_YOLU), true);
  assert.equal(transferAcmaYolu(3), "/panel/magaza/depo-transferi/yeni?hedefDepo=3");
  assert.equal(transferAcmaYolu(3, 5), "/panel/magaza/depo-transferi/yeni?hedefDepo=3&bolum=5");
});

test("cihazda bekleyen taşıma: gönderilen liste aynen geri gelir; bozuk kayıt yok sayılır", () => {
  const b = { girdi: bolumTasiSemasi.parse(istek()), kaynakAd: "Raf A1", hedefAd: null };
  assert.deepEqual(bekleyenTasimaOku(JSON.stringify(b)), b);
  for (const ham of [null, "", "{", "null", "[]", JSON.stringify({ ...b, girdi: istek({ satirlar: [] }) })]) assert.equal(bekleyenTasimaOku(ham), null, String(ham));
});

test("kategoriler üst kategorileriyle; arama ad, renk, barkod ve stok koduyla", () => {
  assert.deepEqual(kategoriSecenekleri([{ kategoriYolu: "Bedroom > Bed Linen" }, { kategoriYolu: "Bath" }, { kategoriYolu: null }, { kategoriYolu: "Bedroom" }]), ["Bath", "Bedroom", "Bedroom > Bed Linen"]);
  const x = { ad: "Duvet Cover", nitelikler: [{ name: "Color", value: "Beige" }], barkod: "8680000000013", sku: "DC-10" };
  const bulur = (q: string) => kaynaktaArama(q)?.(x);
  assert.equal(kaynaktaArama("  "), null);
  assert.deepEqual(["duvet", "BEIGE  duvet", "8680000000013", "08680000000013", "dc-1", "towel", "duvet grey"].map(bulur), [true, true, true, true, true, false, false]);
});

test("metinler: iki dilde; adet ve tekil çoğul; ret cümlesi ekranın dilinde", () => {
  const { tr, en } = depoBolumuMetinleri;
  assert.deepEqual([tr.tasima.baslik, en.tasima.baslik], ["Bölümler arası taşıma", "Move between sections"]);
  assert.deepEqual([tr.tasima.tasindi(12), en.tasima.tasindi(12)], ["12 adet taşındı", "12 moved"]);
  assert.equal(en.tasima.bekleyen(1), "1 document is waiting for the till: 10 minutes at most while it is on, otherwise when it is switched on");
  assert.deepEqual([tr.tasima.gizli, en.tasima.gizli], ["Sayım sürüyor: sayılan ürünler burada görünmez", "A count is open: products being counted aren't shown here"]);
  assert.equal(tr.tasima.bekleyen(1), "1 belge kasayı bekliyor: kasa açıksa en çok 10 dakika, kapalıysa açılınca");
  // Ürün adı ve adet taşıyan retler kodla değil kalıpla çevrilir
  for (const [t, e] of [
    [bolumYetmiyor("Towel White", 1_200), magazaHata.en.depoBolumu.yetmiyor("Towel White", 1_200)],
    [bolumKasaBekliyor("Towel White"), magazaHata.en.depoBolumu.kasaBekliyor("Towel White")],
    [bolumDuzeltmeBitti("Towel White"), magazaHata.en.depoBolumu.duzeltmeBitti("Towel White")],
    [bolumDuzeltmeAz("Towel White", 1_200), magazaHata.en.depoBolumu.duzeltmeAz("Towel White", 1_200)],
    [h.satirCok(2_000), magazaHata.en.depoBolumu.satirCok(2_000)],
  ])
    for (const x of [t, e]) assert.deepEqual([depoBolumuHatasi("tr", x), depoBolumuHatasi("en", x)], [t, e]);
});

const paylar = (bolumsuz: number) => [
  { id: 2, ad: "Shelf A1", arsiv: false, miktar: 3 },
  { id: 4, ad: "Shelf A2", arsiv: false, miktar: 6 },
  { id: null, ad: "", arsiv: false, miktar: bolumsuz },
];
const hrefler = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));

test("eksi Bölümsüz: bağlantı ürünü, eksik adedi ve hedef Bölümsüz'ü taşır; yer verilmezse yalnız cümle; eksi değilse hiçbiri", () => {
  const yaz = (bolumsuz: number, yer?: { depo: number; urun: number }) => renderToStaticMarkup(createElement(EksiBolumsuzNotu, { paylar: paylar(bolumsuz), dil: "en", yer }));
  assert.deepEqual(hrefler(yaz(-2, { depo: 1, urun: 7 })), ["/panel/magaza/bolumler-arasi?depo=1&hedef=yok&urun=7&adet=2"]);
  assert.match(yaz(-2, { depo: 1, urun: 7 }), /move the product from the right section to No section/);
  assert.deepEqual(hrefler(yaz(-2)), []);
  assert.match(yaz(-2), /No section/);
  assert.equal(yaz(4, { depo: 1, urun: 7 }), "");
  // Taşıma en dolu yerden başlar
  const tasi = renderToStaticMarkup(createElement(BolumTasiBaglantisi, { paylar: paylar(4), dil: "tr", yer: { depo: 1, urun: 7 }, depoAdi: "Arka depo" }));
  assert.deepEqual(hrefler(tasi), ["/panel/magaza/bolumler-arasi?depo=1&kaynak=4&urun=7"]);
  assert.match(tasi, /Arka depo: Bölümler arası taşı/);
});

test("Ürün bul: ürünün kartında bağlantılar, düğmenin içindeki satırda yok; bölümsüz depoda hiçbir şey değişmez", () => {
  const stok = (bolumler?: ReturnType<typeof paylar>): StokGorunumu => ({
    durum: "adet",
    miktar: 11,
    an: an.toISOString(),
    dagilim: { magaza: 4, depolar: [{ id: 1, ad: "Back room", miktar: 7, ...(bolumler ? { bolumler } : {}) }] },
  });
  const b = { dil: "en" as const, yerel: "en-GB", currency: "KES", saatDilimi: "Africa/Nairobi" };
  const yaz = (s: StokGorunumu, ek: { tasi?: number; kisa?: boolean } = {}) => renderToStaticMarkup(createElement(StokBilgisi, { stok: s, birim: "adet", b, ...ek }));
  assert.deepEqual(hrefler(yaz(stok(paylar(-2)), { tasi: 7 })), ["/panel/magaza/bolumler-arasi?depo=1&hedef=yok&urun=7&adet=2", "/panel/magaza/bolumler-arasi?depo=1&kaynak=4&urun=7"]);
  assert.deepEqual(hrefler(yaz(stok(paylar(-2)), { kisa: true })), []);
  assert.match(yaz(stok(paylar(-2)), { kisa: true }), /data-bolumsuz-eksi/);
  assert.equal(yaz(stok(), { tasi: 7 }), yaz(stok()));
});

const DEPOLAR = [
  { id: 1, arsiv: false, bolumler: [{ id: 2, arsiv: false }, { id: 4, arsiv: true }] },
  { id: 3, arsiv: true, bolumler: [{ id: 6, arsiv: false }] },
];

test("ekranın başlangıcı: adresteki depo seçilemiyorsa hiçbir değeri başka depoya uygulanmaz", () => {
  const bas = (q: Parameters<typeof tasimaBaslangici>[0], depolar = DEPOLAR) => {
    const r = tasimaBaslangici(q, depolar);
    return [r.depo?.id, r.adres, r.secilemeyen];
  };
  for (const q of [{ depo: 9, kaynak: null, urun: 7 }, { depo: 9, kaynak: 2, hedef: null }, { depo: 9, hedef: null, urun: 7, adet: 2 }]) assert.deepEqual(bas(q), [1, {}, true]);
  assert.deepEqual(bas({ depo: 1, kaynak: 2, hedef: null, urun: 7, adet: 2 }), [1, { depo: 1, kaynak: 2, hedef: null, urun: 7, adet: 2 }, false]);
  // Adressiz ve kaynağı söylenmeyen açılış yerleştirilmemiş maldan başlar; düzeltmede yalnız "Nereden" sorulur
  assert.deepEqual(bas({}), [1, { kaynak: null }, false]);
  assert.deepEqual(bas({ depo: 1, hedef: 2 }), [1, { depo: 1, kaynak: null, hedef: 2 }, false]);
  assert.deepEqual(bas({ depo: 1, hedef: null, urun: 7, adet: 2 }), [1, { depo: 1, hedef: null, urun: 7, adet: 2 }, false]);
  // Başka deponun ya da artık seçilemeyen bölüm: Bölümsüz'e çevrilmez, seçilmemiş kalır; arşivdeki bölüm yalnız kaynak
  assert.deepEqual(bas({ depo: 1, kaynak: 6 }), [1, { depo: 1 }, false]);
  assert.deepEqual(bas({ depo: 1, kaynak: 4, hedef: 4 }), [1, { depo: 1, kaynak: 4 }, false]);
  assert.deepEqual(bas({ depo: 1, kaynak: 2, hedef: 2 }), [1, { depo: 1, kaynak: 2 }, false]);
  // Arşivdeki deponun Bölümsüz'ünden taşınacak yer yok
  for (const q of [{ depo: 3, kaynak: null }, { depo: 3 }]) assert.deepEqual(bas(q), [3, { depo: 3 }, false]);
  assert.deepEqual(bas({ depo: 3, kaynak: 6, hedef: 6 }), [3, { depo: 3, kaynak: 6 }, false]);
  assert.deepEqual(bas({}, [DEPOLAR[1]]), [3, {}, false]);
  assert.deepEqual(bas({ depo: 9 }, []), [undefined, {}, true]);
});

test("arşivdeki depo: Bölümsüz'den taşıma bağlantısı yok, bölümünden var", () => {
  const yer = { depo: 3, urun: 7 };
  const tasi = (p: ReturnType<typeof paylar>, arsiv: boolean) => hrefler(renderToStaticMarkup(createElement(BolumTasiBaglantisi, { paylar: p, dil: "en", yer, depoAdi: "Attic", arsiv })));
  assert.deepEqual(tasi(paylar(9), false), ["/panel/magaza/bolumler-arasi?depo=3&kaynak=yok&urun=7"]);
  assert.deepEqual(tasi(paylar(9), true), ["/panel/magaza/bolumler-arasi?depo=3&kaynak=4&urun=7"]);
  assert.deepEqual(tasi([{ id: null, ad: "", arsiv: false, miktar: 9 }] as unknown as ReturnType<typeof paylar>, true), []);
});

test("geri alma: aynı liste yeni kimlikle ters yönde; arşivdeki bölüme ya da depoya sunulmaz", () => {
  const YENI = "7b1d6f04-2a3c-4e5f-8a9b-0c1d2e3f4a5b";
  const b = (kaynakBolumId: number | null, hedefBolumId: number | null, depoId = 1) => ({ girdi: bolumTasiSemasi.parse(istek({ depoId, kaynakBolumId, hedefBolumId })), kaynakAd: kaynakBolumId && `K${kaynakBolumId}`, hedefAd: hedefBolumId && `H${hedefBolumId}` }) as Parameters<typeof geriAlma>[0];
  const ilk = b(null, 2);
  const geri = geriAlma(ilk, DEPOLAR, YENI);
  assert.deepEqual(geri, { girdi: { ...ilk.girdi, islemId: YENI, kaynakBolumId: 2, hedefBolumId: null }, kaynakAd: "H2", hedefAd: null, geri: true });
  assert.deepEqual(geriAlma(geri!, DEPOLAR, KIMLIK), { ...ilk, geri: true });
  assert.deepEqual(bekleyenTasimaOku(JSON.stringify(geri)), geri, "sayfa yenilenince de geri alma olduğu bilinir");
  const okundu = "2026-12-27T09:00:00.000Z";
  assert.equal(geriAlma({ ...ilk, girdi: { ...ilk.girdi, okundu } }, DEPOLAR, YENI)!.girdi.okundu, okundu);
  assert.ok(geriAlma(b(2, null), DEPOLAR, YENI));
  assert.equal(geriAlma(b(4, 2), DEPOLAR, YENI), null, "arşivdeki bölüm hedef olmaz");
  assert.equal(geriAlma(b(6, null, 3), DEPOLAR, YENI), null, "arşivdeki deponun bölümü hedef olmaz");
  assert.equal(geriAlma(b(2, null, 9), DEPOLAR, YENI), null);
  const duzeltme = b(2, null);
  duzeltme.girdi.duzeltme = { urunId: 7, adet: 3 };
  assert.equal(geriAlma(duzeltme, DEPOLAR, YENI), null, "düzeltmenin taşıdığı adet eksiği kapattı, Bölümsüz'de geri alınacak mal yok");
});

test("açık sayım hangi yerleri kapatır: bölüm sayımı kendi bölümlerini ve Bölümsüz'ü, tam sayım ve sayan kişi hepsini", () => {
  const yerler = [null, 1, 2, 3];
  const kapali = (s: TasimaSayimi | null | undefined) => yerler.filter((x) => yerSayimda(s, x));
  assert.deepEqual([kapali(null), kapali(undefined)], [[], []]);
  assert.deepEqual(kapali({ id: 7, bolumler: [1, 3] }), [null, 1, 3]);
  assert.deepEqual(kapali({ id: 7, bolumler: [] }), [null]);
  assert.deepEqual(kapali({ id: 7, bolumler: null }), yerler);
});
