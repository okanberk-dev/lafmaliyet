/**
 * Bölüm sayımının ekranları çizilmiş haliyle ve okutma sesi (docs/MAGAZA-STOK.md › Bölüm sayımı). Akışın tamamı gerçek
 * tarayıcıda: scripts/magaza-bolum-sayimi-e2e.ts.
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mock, test } from "node:test";

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { OkutmaIsleyici } from "../src/lib/barkod/okutma";
import type { SayilanBolumler } from "../src/lib/perakende/bolum-sayimi";
import { bolumSayimiMetinleri } from "../src/lib/perakende/bolum-sayimi-metin";

/** Ekran `server-only` taşıyan eylemleri de yükler: testte boş işaretle */
const sunucuIsareti = createRequire(import.meta.url).resolve("server-only");
createRequire(import.meta.url).cache[sunucuIsareti] = { id: sunucuIsareti, filename: sunucuIsareti, loaded: true, exports: {} } as unknown as NodeJS.Module;

const ciz = (oge: ReactElement) => renderToStaticMarkup(oge);
const veri: SayilanBolumler = {
  bolumler: [
    { id: 1, ad: "Raf A", durum: "sayiliyor", okutuldu: true },
    { id: 2, ad: "Raf B", durum: "sayiliyor", okutuldu: false },
    { id: 3, ad: "Raf C", durum: "bitti", okutuldu: true },
    { id: 4, ad: "Raf D", durum: "sayilmadi", okutuldu: false },
    { id: 5, ad: "Raf E", durum: "bos", okutuldu: false },
  ],
  eklenebilir: [{ id: 6, ad: "Raf F" }],
  yeniden: [
    { urunId: 11, ad: "Nevresim", tamam: false, yok: false },
    { urunId: 12, ad: "Havlu", tamam: true, yok: false },
    { urunId: 13, ad: "Runner", tamam: true, yok: true },
  ],
};

test("bölüm seçilmeden okutulan kod hata tonu çalar, yine de ekrana gider: ekran nedenini yazar", async () => {
  const { sonucuBildir } = await import("../src/components/barkod/geri-bildirim");
  const titresim = mock.fn((_: unknown) => true);
  const eski = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { vibrate: titresim }, configurable: true });
  try {
    const isleyici = new OkutmaIsleyici();
    const alinan: string[] = [];
    let kapali = true;
    const s = { onOkut: (o: { kod: string }) => void alinan.push(o.kod), almaz: () => kapali, ses: false, titresim: true };
    sonucuBildir(isleyici.isle("4006381333931", "okuyucu", 0), s);
    kapali = false;
    sonucuBildir(isleyici.isle("4006381333931", "okuyucu", 5_000), s);
    sonucuBildir(isleyici.isle("4006381333931", "okuyucu", 10_000), { ...s, almaz: undefined });
    assert.equal(alinan.length, 3);
    const [yazilmadi, yazildi, eskisi] = titresim.mock.calls.map((c) => c.arguments[0]);
    assert.notDeepEqual(yazilmadi, yazildi);
    assert.deepEqual(yazildi, eskisi, "almaz vermeyen ekranın sesi değişmez");
  } finally {
    if (eski) Object.defineProperty(globalThis, "navigator", eski);
  }
});

test("Bitir yalnız okutma olmayan bölümleri sorar; önce verilen yanıt seçili gelir, kendiliğinden yanıt yok", async () => {
  const { BosBolumSorusu, yanitlanacakBolumler } = await import("../src/components/magaza/bolum-sayimi-okut");
  assert.deepEqual(yanitlanacakBolumler(veri), [
    { id: 2, ad: "Raf B", yanit: null },
    { id: 4, ad: "Raf D", yanit: "sayilmadi" },
    { id: 5, ad: "Raf E", yanit: "bos" },
  ]);
  for (const dil of ["tr", "en"] as const) {
    const m = bolumSayimiMetinleri(dil).bitir;
    const html = ciz(createElement(BosBolumSorusu, { dil, bolumler: [{ id: 2, ad: "Raf B" }], yanitlar: new Map(), onYanit: () => {} }));
    assert.ok(html.includes(m.bos) && html.includes(m.sayilmadi) && !html.includes("checked"), html);
  }
  assert.equal(ciz(createElement(BosBolumSorusu, { dil: "tr", bolumler: [], yanitlar: new Map(), onYanit: () => {} })), "");
});

test("bölüm sorusu yalnız sayılan bölümleri sunar; durum kartında bitirme okutulan, sürdürme biten bölümde", async () => {
  const { BolumSorusu, SayilanBolumlerKarti, YenidenSayilacaklar } = await import("../src/components/magaza/bolum-sayimi-okut");
  const soru = ciz(createElement(BolumSorusu, { dil: "tr", bolumler: veri.bolumler, sonlar: [], aradan: false, onSec: () => {} }));
  assert.deepEqual([...soru.matchAll(/data-bolum-secenegi="([^"]+)"/g)].map((x) => x[1]).sort(), ["1", "2", "3", "4", "5"], "Bölümsüz seçenek değil");
  assert.ok(!soru.includes("data-bolum-ekle"));
  const kart = (acik: boolean) => ciz(createElement(SayilanBolumlerKarti, { dil: "en", veri, acik, bekliyor: false, onDurum: () => {}, onEkle: () => {} }));
  assert.deepEqual([...kart(true).matchAll(/data-bolum-durumu="([^"]+)"/g)].map((x) => x[1]), ["sayiliyor", "baslanmadi", "bitti", "sayilmadi", "bos"]);
  assert.deepEqual([...kart(true).matchAll(/data-bolum-(bitti|surdur)="(\d)"/g)].map((x) => `${x[1]} ${x[2]}`), ["bitti 1", "surdur 3"]);
  assert.doesNotMatch(kart(false), /<button/, "bitmiş sayımda düğme yok");
  const yeniden = ciz(createElement(YenidenSayilacaklar, { dil: "tr", liste: veri.yeniden, acik: true, bekliyor: false, onYok: () => {} }));
  assert.deepEqual([...yeniden.matchAll(/data-yeniden-urun="(\d+)"( data-tamam)?/g)].map((x) => [x[1], !!x[2]]), [["11", false], ["12", true], ["13", true]]);
});

test("onay paneli bölüm bölüm sayılan adedi ve toplamı yazar; boş ve sayılmayan bölüm kendi sözüyle", async () => {
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const { BolumOnayPaneli } = await import("../src/components/magaza/bolum-onay-paneli");
  const bolumler = [
    { id: 1, ad: "1. bölüm", durum: "bitti", adet: 5 },
    { id: 2, ad: "2. bölüm", durum: "bitti", adet: 4 },
    { id: 3, ad: "3. bölüm", durum: "bos", adet: 0 },
    { id: 4, ad: "4. bölüm", durum: "sayilmadi", adet: null },
  ] as const;
  const panel = (dil: "tr" | "en", kac: number) => {
    const onay = { bolumler: bolumler.slice(0, kac), adlar: [], tamami: false, satirlar: [], degismeyen: 2, sigmayan: 0, eskiOkutma: 0, sonraki: [], onceki: [], bilinmeyenler: [], hicbiriKasadaYok: false, telefonlar: [], yolda: { transferler: [], malKabuller: [] } };
    return ciz(createElement(AppRouterContext.Provider, { value: { refresh: () => {} } as never }, createElement(BolumOnayPaneli, { belgeId: 7, surum: 1, dil, yerel: "tr-TR", onay: onay as never, egitim: false, kasa: "destekliyor" })));
  };
  const sozler = (html: string) => [...html.matchAll(/data-onay-bolumu="\d"[^>]*(>.*?<)\/li>/g)].map((x) => [...x[1].matchAll(/>([^<]*)</g)].map((y) => y[1]).join(""));
  assert.deepEqual(sozler(panel("tr", 4)), ["1. bölüm: 5 adet", "2. bölüm: 4 adet", "3. bölüm: boş", "4. bölüm: sayılmadı, değişmez"]);
  assert.match(panel("tr", 4), /data-onay-toplami="">Toplam: 9 adet</);
  assert.match(panel("en", 2), /data-onay-toplami="">Total: 9 pieces</);
  assert.doesNotMatch(panel("tr", 1), /data-onay-toplami/, "tek bölümde toplam yinelenmez");
});

test("okutulduktan sonra tamamlanan belge toplamlardan önce sorulur; yanıtsızken ve kasa beklenirken Onayla kapalı", async () => {
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const { BolumOnayPaneli } = await import("../src/components/magaza/bolum-onay-paneli");
  const belge = (x: object) => ({
    id: 31, tur: "transfer", karsi: { yer: "Depo A" }, giris: false, tamamlandi: "2026-12-29T09:00:00.000Z", urun: 1, adet: 18, icinde: null, bekliyor: false, bolumde: true,
    icindeyseDisarida: 0, disindaysaDisarida: 0, ornekler: [{ ad: "Havlu", sayilan: 30, adet: 18, icindeyse: 12, disindaysa: 30, degisebilir: false, sorulmayan: 0 }], ...x,
  });
  const panel = (dil: "tr" | "en", sonraki: object[]) => {
    const satir = { urunId: 5, ad: "Havlu", barkod: null, sku: null, nitelik: "", sayilan: 30, cikarildi: false, kasadaYok: false, hesap: { an: 1, beklenen: 30, belgeToplami: 48, adli: 0, adsiz: false, adsizBastan: false, oteki: [], bolumler: [{ id: 1, ilk: 1, mal: 30, kayitli: 0, sayilan: 30 }], yer: { cikis: 0, giris: 0, gezildi: 1, durum: { acik: [], kitap: null, bolumler: [] } } } };
    const onay = { bolumler: [{ id: 1, ad: "1. bölüm", durum: "bitti", adet: 30 }], adlar: [], tamami: false, satirlar: [satir], degismeyen: 0, sigmayan: 0, eskiOkutma: 0, sonraki, onceki: [], bilinmeyenler: [], hicbiriKasadaYok: false, telefonlar: [], yolda: { transferler: [], malKabuller: [] } };
    return ciz(createElement(AppRouterContext.Provider, { value: { refresh: () => {} } as never }, createElement(BolumOnayPaneli, { belgeId: 7, surum: 1, dil, yerel: "tr-TR", onay: onay as never, egitim: false, kasa: "destekliyor" })));
  };
  const engel = (html: string) => /data-onay-engeli="([^"]+)"/.exec(html)?.[1] ?? null;
  const kapali = (html: string) => /<button(?=[^>]*data-onayla)[^>]*\sdisabled/.test(html);
  const yanitsiz = panel("tr", [belge({})]);
  assert.ok(yanitsiz.indexOf('data-onay-kutusu="sonraki"') > 0 && yanitsiz.indexOf('data-onay-kutusu="sonraki"') < yanitsiz.indexOf("data-bolum-toplamlari"));
  assert.deepEqual([...yanitsiz.matchAll(/data-belge-yaniti="([^"]+)"/g)].map((x) => x[1]), ["31:evet", "31:hayir"]);
  assert.doesNotMatch(yanitsiz, /<input[^>]*type="radio"[^>]*checked/, "yanıt seçili gelmez");
  // Çıkan mal sayılmayan bölümden de olabilir: sorulan, sayılan bölümlerden sayılmadan önce çıkıp çıkmadığıdır
  assert.match(yanitsiz, /Bu mal, sayılan bölümlerden sayılmadan önce mi çıktı\?[\s\S]*Evet, sayılırken çıkmıştı[\s\S]*Hayır, sonra çıktı ya da sayılmayan bir yerdeydi/);
  assert.match(yanitsiz, /Evet derseniz toplam 30, Hayır derseniz toplam 12 kalır/);
  assert.match(panel("en", [belge({})]), /Did these goods leave the counted sections before we counted\?[\s\S]*Yes leaves 30 in total, No leaves 12 in total|Yes leaves 30 in total, No leaves 12 in total[\s\S]*Did these goods leave the counted sections before we counted\?/);
  assert.match(panel("tr", [belge({ icinde: false })]), /<input[^>]*data-belge-yaniti="31:evet"[^>]*checked=""/);
  const gelen = panel("tr", [belge({ tur: "mal_kabul", giris: true, disarida: { evet: 1, hayir: 0 } })]);
  assert.match(gelen, /Bu mal sayılan adetlerin içinde mi\?[\s\S]*Evet, sayılırken buradaydı[\s\S]*Bu ürünü baştan saymanız gerekir[\s\S]*Hayır, sonra geldi ya da sayılmayan bir yere kondu/);
  assert.match(panel("tr", [belge({ disarida: { evet: 0, hayir: 1 } })]), /Evet, sayılırken çıkmıştı<\/span><span[^>]*>Bu ürünü baştan saymanız gerekir/);
  assert.deepEqual([engel(yanitsiz), kapali(yanitsiz)], ["yanitlayin", true]);
  const kasada = panel("tr", [belge({ icinde: false, bekliyor: true })]);
  assert.deepEqual([engel(kasada), kapali(kasada)], ["kasayiBekleyin", true]);
  const yanitli = panel("tr", [belge({ icinde: false })]);
  assert.notEqual(engel(yanitli), "yanitlayin");
  assert.match(yanitsiz, /Önce bu belgeyi yanıtlayın/);
  for (const x of [yanitli, kasada]) assert.doesNotMatch(x, /Önce bu belgeyi yanıtlayın/, "yanıtlanınca istenmez");
  assert.match(yanitli, /Ürünler okutulduktan sonra tamamlanan belge</);
  assert.match(panel("en", [belge({ icinde: false }), belge({ id: 32, icinde: true })]), /Documents completed after scanning</);
  assert.doesNotMatch(panel("tr", []), /data-onay-kutusu="sonraki"/);
});

test("yeni metinler iki dilde: İngilizcede Türkçe harf yok, mağaza cümlesinin sonunda nokta yok", () => {
  const topla = (v: unknown): string[] =>
    typeof v === "string" ? [v] : typeof v === "function" ? [String((v as (...a: unknown[]) => unknown)(...Array.from({ length: Math.max(1, v.length) }, (_, i) => (i ? 2 : 3))))] : v && typeof v === "object" ? Object.values(v).flatMap(topla) : [];
  const [tr, en] = [topla(bolumSayimiMetinleri("tr")), topla(bolumSayimiMetinleri("en"))];
  assert.equal(tr.length, en.length);
  assert.ok(tr.length > 60);
  for (const x of en) assert.doesNotMatch(x, /[çğışöüÇĞİŞÖÜ]/, x);
  for (const x of [...tr, ...en]) assert.doesNotMatch(x, /\.$|undefined/, x);
});
