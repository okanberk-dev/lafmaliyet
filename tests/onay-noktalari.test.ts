// "Onaylamadan önce bakın" (docs/MAGAZA-STOK.md): saf kurallar, iki dilin metinleri ve onay kartının çizimi. Veritabanıyla ve
// kasanın benzetimiyle bütünü: tests/sayim-onay-uyarilari-db.test.ts.
// Çalıştırma: npx tsx --test tests/onay-noktalari.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { gerekenIsaretler, gorunenNoktalar, isaretKaydi, isaretlerTamam, kasaBekleniyor, onayBulgulari, SIFIRLA_SAYIM_EN_COK, type BitirNoktalari, type OnayNoktalari, type OnayVerisi, type OncekiKayit } from "../src/lib/perakende/onay-noktalari";
import { onayNoktalariMetni } from "../src/lib/perakende/onay-noktalari-metin";
import { BELGE_DEGISTI } from "../src/lib/perakende/sayim-onay";
import { htmlText } from "./helpers/html-metin";
import { sahne } from "./helpers/kanca-sahnesi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const yok = async () => ({ ok: false, error: "" });
let yanit: { ok: boolean; error?: string } = { ok: true };
stub("server-only", {});
stub("next/navigation", { ...require("next/navigation"), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }) });
stub("../src/server/actions/stok-belgesi", { stokSayiminiOnayla: yok, stokSayimCihazlari: yok, stokSayiminiBitir: yok, stokSaymayaDevam: yok, stokBelgesiniIptalEt: yok, stokBelgesiniGeriCek: yok, stokSayimBelgesiniYanitla: async () => yanit });

/** Çizimin görünen metni, kesme işareti ve tırnaklar yazıldığı gibi */
const yaziOf = (html: string) => htmlText(html).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
const AN = "2026-12-20T09:00:00.000Z";
const satir = (urunId: number, fark: number | null, ek: Partial<OnayVerisi["satirlar"][number]> = {}) => ({ urunId, fark, beklenen: 10, sayilmadi: false, kasadaYok: false, karar: null, ...ek }) as OnayVerisi["satirlar"][number];
const sayildi = (id: number, ek: Partial<OncekiKayit> = {}): OncekiKayit => ({ id, tur: "sayim", adet: 10, an: AN, ...ek });
const veri = (ek: Partial<OnayVerisi>): OnayVerisi => ({ satirlar: [], onceki: new Map(), bilinmeyenler: [], telefonlar: [], yolda: { sayi: 0, belgeler: [] }, ...ek });
const HEPSI: OnayNoktalari = {
  azalan: { urun: 2, adet: 15 },
  artan: { urun: 1 },
  bilinmeyen: { kod: 26, adet: 31 },
  kasadaYok: { urun: 4 },
  hesapsiz: { urun: 2 },
  karisik: { urun: 3 },
  sifirla: { urun: 76, adet: 1512, sayimlar: [{ id: 5, urun: 46 }, { id: 4, urun: 30, yer: "Loft" }] },
  telefon: [{ cihaz: "telefon-test-0002", cihazAdi: "TC21", kisi: "Ayşe", kuyrukta: 3, sonTemas: AN }],
  yolda: { sayi: 1, belgeler: [{ id: 9, tur: "transfer" }] },
};

test("hiçbiri yoksa nokta da işaret de kayıt eki de yok", () => {
  const { noktalar } = onayBulgulari(veri({ satirlar: [satir(1, 0), satir(2, -3), satir(3, 4), satir(4, null, { sayilmadi: true, beklenen: 0 })] }));
  assert.equal(noktalar, null, "önceki kaydı olmayan ürünün farkı bugünkü gibi yalnız listededir");
  for (const karar of ["degistirme", "sifirla", null] as const) assert.deepEqual(gerekenIsaretler(noktalar, karar), []);
  assert.equal(isaretKaydi(null, "sifirla"), "");
  assert.equal(isaretlerTamam([], undefined), true);
});

test("azalan ve artan: kasada olmayan, reddedilen ve sayılmayan satır girmez; başka yerin sayımının yerine geçilmez", () => {
  const onceki = new Map([1, 2, 3, 4, 5, 6, 7].map((u) => [u, sayildi(5)]));
  onceki.set(6, sayildi(6, { yer: null }));
  onceki.set(7, sayildi(7, { tur: "mal_kabul" }));
  const { noktalar, azalanlar, artanlar } = onayBulgulari(
    veri({ onceki, satirlar: [satir(1, -4), satir(2, -2, { kasadaYok: true }), satir(3, -2, { karar: "ret" }), satir(4, null, { sayilmadi: true, beklenen: 0 }), satir(5, 3), satir(6, 3), satir(7, 3)] }),
  );
  assert.deepEqual([azalanlar, artanlar], [[1], [5]]);
  assert.deepEqual(noktalar, { azalan: { urun: 1, adet: 4 }, artan: { urun: 1 }, kasadaYok: { urun: 1 } });
});

test("bilinmeyen: yalnız geri almadan ibaret kod stoğa girmeyen mal değildir", () => {
  assert.equal(onayBulgulari(veri({ bilinmeyenler: [{ sayilan: -2 }] })).noktalar, null);
  assert.deepEqual(onayBulgulari(veri({ bilinmeyenler: [{ sayilan: -2 }, { sayilan: 5 }] })).noktalar, { bilinmeyen: { kod: 2, adet: 5 } });
});

test("hesapsız: kasanın iki listesinde de olmayan sayılan ürün yazılır; reddedilen, sayılmayan ve kasada olmayan girmez", () => {
  const satirlar = [satir(1, null, { beklenen: null }), satir(2, null, { kasadaYok: true }), satir(3, null, { karar: "ret" }), satir(4, null, { sayilmadi: true, beklenen: 0 }), satir(5, 0)];
  const { noktalar, hesapsizlar, karisiklar } = onayBulgulari(veri({ satirlar }));
  assert.deepEqual([noktalar, hesapsizlar, karisiklar], [{ kasadaYok: { urun: 1 }, hesapsiz: { urun: 1 } }, [1], []]);
  assert.deepEqual(gerekenIsaretler(noktalar, "degistirme"), ["kasada_yok:1", "hesapsiz:1"]);
});

test("sayılırken hareket olmuş: farkı boş, beklenen adedi olan sayılmış ürün; kasanın hesaplamadığıyla karışmaz", () => {
  const satirlar = [satir(1, null, { beklenen: null }), satir(2, null), satir(3, null), satir(4, null, { karar: "ret" }), satir(5, null, { sayilmadi: true, beklenen: 0 }), satir(6, null, { kasadaYok: true }), satir(7, 0)];
  const { noktalar, hesapsizlar, karisiklar } = onayBulgulari(veri({ satirlar }));
  assert.deepEqual([noktalar, hesapsizlar, karisiklar], [{ kasadaYok: { urun: 1 }, hesapsiz: { urun: 1 }, karisik: { urun: 2 } }, [1], [2, 3]]);
  assert.deepEqual(gerekenIsaretler(noktalar, "sifirla"), ["kasada_yok:1", "hesapsiz:1", "karisik:2"]);
});

test("Sıfırla: stoğu sıfırın altındaki tek başına nokta olmaz; sayımlar çok ürünlüden aza, en çok birkaçı", () => {
  const eksi = satir(1, null, { sayilmadi: true, beklenen: -3 });
  assert.equal(onayBulgulari(veri({ satirlar: [eksi] })).noktalar, null);
  const cok = Array.from({ length: 28 }, (_, i) => satir(i + 2, null, { sayilmadi: true, beklenen: 2 }));
  const onceki = new Map(cok.map((x) => [x.urunId, sayildi((x.urunId % 7) + 1)]));
  onceki.set(2, sayildi(99, { tur: "transfer" }));
  const n = onayBulgulari(veri({ satirlar: [eksi, ...cok], onceki })).noktalar!.sifirla!;
  assert.deepEqual([n.urun, n.adet, n.sayimlar.length], [29, 56, SIFIRLA_SAYIM_EN_COK]);
  assert.deepEqual(n.sayimlar.map((x) => x.urun), [4, 4, 4, 4, 4]);
  assert.equal(n.sayimlar.some((x) => x.id === 99), false, "transfer sayım değildir");
});

test("Sıfırla: bitişten sonra belgeyle çıkan mal silinecek sayılmaz; kasayı bekleyen belge yalnız Sıfırla'yı bekletir", () => {
  // Beklenen 10: 6'sı sonradan çıktı, 4 silinir; hepsi çıkanda silinecek yok; beklenenden fazla çıktıysa stok artar
  const satirlar = [satir(1, -4, { sayilmadi: true }), satir(2, 0, { sayilmadi: true }), satir(3, 5, { sayilmadi: true }), satir(4, -10, { sayilmadi: true })];
  const { noktalar } = onayBulgulari(veri({ satirlar, sifirlaBekler: true }));
  assert.deepEqual([noktalar?.sifirla?.urun, noktalar?.sifirla?.adet, noktalar?.sifirlaBekler], [3, 14, true], "ürün sayısı stoğu değişecekler, adet silinecek olan");
  assert.deepEqual([kasaBekleniyor(noktalar, "sifirla"), kasaBekleniyor(noktalar, "degistirme"), kasaBekleniyor(noktalar, null), kasaBekleniyor(null, "sifirla")], [true, false, false, false]);
  assert.equal(gorunenNoktalar(noktalar!, "degistirme"), null);
  assert.deepEqual(gorunenNoktalar(noktalar!, "sifirla"), noktalar);
});

test("işaret: karara göre istenir, görülen sayıyı taşır; istemciden gelen bozuk değer geçmez", () => {
  const keep = gerekenIsaretler(HEPSI, "degistirme");
  assert.deepEqual(keep, ["azalan:2:15", "bilinmeyen:26:31", "kasada_yok:4", "hesapsiz:2", "karisik:3", "telefon:1:3"]);
  assert.deepEqual(gerekenIsaretler(HEPSI, "sifirla"), ["azalan:2:15", "bilinmeyen:26:31", "kasada_yok:4", "hesapsiz:2", "karisik:3", "sifirla:76:1512", "telefon:1:3"]);
  assert.deepEqual(gerekenIsaretler(HEPSI, null), keep);
  assert.equal(isaretlerTamam(keep, [...keep, "baska"]), true);
  assert.equal(isaretlerTamam(keep, gerekenIsaretler({ ...HEPSI, azalan: { urun: 3, adet: 15 } }, "degistirme")), false, "sayı değişti");
  for (const x of [undefined, null, "azalan:2:15", { ...keep }, keep.slice(1), [keep], 7, true]) assert.equal(isaretlerTamam(keep, x), false, JSON.stringify(x));
});

test("işlem geçmişi: yalnız işaret isteyen noktalar yazar; bilgi noktaları yazmaz", () => {
  assert.equal(isaretKaydi({ artan: { urun: 3 }, yolda: HEPSI.yolda }, "degistirme"), "");
  assert.equal(isaretKaydi(HEPSI, "degistirme"), "; bakıldı: stoğu azalan 2 ürün (15 adet), 26 bilinmeyen barkod (31 adet), kasada olmayan 4 ürün, kasanın farkını göndermediği 2 ürün, sayılırken hareketi olup sayımın dışında kalan 3 ürün, telefonda bekleyen 3 okutma");
  assert.match(isaretKaydi(HEPSI, "sifirla"), /sıfırlanacak 76 ürün \(1512 adet\)/);
});

const kart = async (dil: "tr" | "en", noktalar?: OnayNoktalari, ek: { telefonlaSayildi?: true } = {}) => {
  const { SayimOnayPaneli } = await import("../src/components/magaza/sayim-onay-paneli");
  return renderToStaticMarkup(createElement(SayimOnayPaneli, { belgeId: 7, surum: 3, dil, ozet: { farkOlan: 1, eksik: 1, fazla: 0, sayilmayan: 0, sayilmayanBeklenen: 0, sifirlaDegisen: 0 }, egitim: false, kasa: "destekliyor", ...(noktalar ? { noktalar } : {}), ...ek }));
};
const onayla = (html: string) => /<button[^>]*data-onayla=""[^>]*>/.exec(html)![0];

test("onay kartı: nokta yoksa çizim noktasız hâliyle aynı; Sıfırla'nın noktası seçilmeden ne blok ne işaret", async () => {
  for (const dil of ["tr", "en"] as const) {
    const bos = await kart(dil);
    assert.doesNotMatch(bos, /data-onay-nokta/);
    assert.doesNotMatch(onayla(bos), /disabled=""/);
    assert.equal(await kart(dil, { sifirla: HEPSI.sifirla }), bos);
    assert.equal(gorunenNoktalar({ sifirla: HEPSI.sifirla }, "degistirme"), null);
  }
});

test("onay kartı: telefonla sayıldıysa çevrimdışı okutmayı söyleyen tek satır; blok açılmaz, dokunuş istenmez", async () => {
  const cumle = {
    en: "Scans made while a phone was offline don't show here until it connects. Ask the people who counted.",
    tr: "Telefon çevrimdışıyken okutulanlar, o telefon internete bağlanana kadar burada görünmez. Sayanlara sorun.",
  };
  for (const dil of ["tr", "en"] as const) {
    const html = await kart(dil, undefined, { telefonlaSayildi: true });
    assert.equal(yaziOf(html).split(cumle[dil]).length, 2, yaziOf(html));
    assert.doesNotMatch(html, /data-onay-nokta|type="checkbox"/);
    assert.doesNotMatch(onayla(html), /disabled=""/);
    assert.equal(html.replace(/<p[^>]*data-telefon-notu=""[^>]*>[^<]*<\/p>/, ""), await kart(dil), "kartın kalanı aynı");
    // Bekleyen bildiren telefonun noktasıyla yan yana: aynı şey iki kez söylenmez
    const ikisi = yaziOf(await kart(dil, HEPSI, { telefonlaSayildi: true }));
    assert.equal(ikisi.split(cumle[dil]).length, 2);
    assert.doesNotMatch(ikisi, /only knows|yalnız telefonun/);
  }
});

test("onay kartı: her nokta cümlesi, önerisi ve işaretiyle; hiçbiri işaretli gelmez, Onayla nedenini söyleyerek kapalı", async () => {
  for (const dil of ["tr", "en"] as const) {
    const m = onayNoktalariMetni[dil];
    const html = await kart(dil, HEPSI);
    const yazi = yaziOf(html);
    for (const x of [m.baslik, m.azalan.cumle(2, 15), m.azalan.isaret(2), m.artan.cumle(1), m.bilinmeyen.cumle(26, 31), m.bilinmeyen.oneri, m.kasadaYok.cumle(4), m.hesapsiz.cumle(2), m.hesapsiz.isaret(2), m.karisik.cumle(3), m.karisik.oneri(3), m.karisik.isaret(3), m.telefon.cumle(1), m.telefon.isaret(3), m.yolda.cumle(1), m.isaretleyin]) assert.ok(yazi.includes(x), `${dil}: ${x} yok: ${yazi}`);
    assert.equal(yazi.includes(m.sifirla.cumle(76, 1512)), false, "Sıfırla seçilmedi");
    assert.deepEqual([...html.matchAll(/data-onay-isareti="([a-z_]+)"/g)].map((x) => x[1]), ["azalan", "bilinmeyen", "kasada_yok", "hesapsiz", "karisik", "telefon"]);
    assert.doesNotMatch(html, /checked=""/);
    assert.match(onayla(html), /disabled=""/);
    // Kutular ve bağlantılar parmakla dokunulacak boyda
    for (const x of html.match(/<label[^>]*>|<a [^>]*>/g)!) assert.match(x, /min-h-11/, x);
    if (dil === "en") assert.doesNotMatch(yazi.replace("Ayşe", ""), /[çğışöüÇĞİŞÖÜ]/);
    // Yalnız bilgi varken onay açık, kart uyarı renginde değil
    const bilgi = await kart(dil, { artan: { urun: 1 }, yolda: HEPSI.yolda });
    assert.doesNotMatch(onayla(bilgi), /disabled=""/);
    const blok = (x: string) => /<section[^>]*data-onay-noktalari=""/.exec(x)![0];
    assert.match(blok(html), /bg-warn-soft/);
    assert.match(blok(bilgi), /bg-sunken/);
  }
});

test("onay kartı: sonradan tamamlanan belge kasayı beklerken Onayla nedenini söyleyerek kapalı; kasa uygulayınca açılır", async () => {
  const belge = (ek: object) => ({ sonraki: [{ id: 8, tur: "transfer", giris: false, urun: 1, adet: 18, an: AN, icinde: false, ornekler: [{ ad: "Towel", sayilan: 30, adet: 18, icindeyse: 12, disindaysa: 30 }], ...ek }] }) as OnayNoktalari;
  for (const dil of ["tr", "en"] as const) {
    const m = onayNoktalariMetni[dil];
    const bekleyen = await kart(dil, belge({ bekliyor: true }));
    assert.match(onayla(bekleyen), /disabled=""/);
    assert.ok(yaziOf(bekleyen).includes(m.sonraki.bekliyor) && yaziOf(bekleyen).includes(m.kasayiBekleyin), dil);
    // Kasanın bugünkü davranışını seçen yanıt ve kasanın uyguladığı belge beklemez
    for (const ek of [{ bekliyor: true, icinde: true }, {}]) {
      const html = await kart(dil, belge(ek));
      assert.doesNotMatch(onayla(html), /disabled=""/);
      assert.equal(yaziOf(html).includes(m.sonraki.bekliyor), false);
    }
    // Yanıtsız soru: önce yanıt istenir
    const yanitsiz = yaziOf(await kart(dil, belge({ bekliyor: true, icinde: null })));
    assert.ok(yanitsiz.includes(m.yanitlayin) && !yanitsiz.includes(m.sonraki.bekliyor) && !yanitsiz.includes(m.kasayiBekleyin));
    if (dil === "en") assert.doesNotMatch(`${m.sonraki.bekliyor}${m.sifirlaBekler}${m.kasayiBekleyin}`, /[çğışöüÇĞİŞÖÜ]/);
  }
});

test("onay kartı: yanıt yazılamazsa neden, basılan sorunun içinde yazar; soru kalkmışsa bloğun başında", async () => {
  const { SayimOnayPaneli } = await import("../src/components/magaza/sayim-onay-paneli");
  const { OnayNoktalariBlogu } = await import("../src/components/magaza/onay-noktalari");
  const soru = (id: number) => ({ id, tur: "transfer" as const, giris: false, urun: 1, adet: 18, an: AN, icinde: null, ornekler: [{ ad: "Towel", sayilan: 30, adet: 18, icindeyse: 12, disindaysa: 30 }] });
  const s = sahne(SayimOnayPaneli, { belgeId: 7, surum: 3, dil: "tr", ozet: { farkOlan: 1, eksik: 1, fazla: 0, sayilmayan: 0, sayilmayanBeklenen: 0, sifirlaDegisen: 0 }, egitim: false, kasa: "destekliyor", noktalar: { sonraki: [soru(8), soru(9)] } });
  const blok = () => s.tek((e) => e.type === OnayNoktalariBlogu).props as Parameters<typeof OnayNoktalariBlogu>[0];
  yanit = { ok: false, error: BELGE_DEGISTI };
  blok().sorular!.yanitla(9, false);
  await s.bekle();
  yanit = { ok: true };
  const p = blok();
  assert.deepEqual([p.sorular!.hata?.belge, p.sorular!.yazilan], [9, null]);
  const html = renderToStaticMarkup(createElement(OnayNoktalariBlogu, p));
  const [once, sekiz, dokuz] = html.split(/(?=<li[^>]*data-sonraki-belge=)/);
  assert.match(dokuz, /data-soru-hatasi="9"/);
  assert.match(dokuz, /role="alert"/);
  assert.doesNotMatch(once + sekiz, /data-soru-hatasi/);
  // Yeni sürümde soru yok: neden yine yazar
  assert.match(renderToStaticMarkup(createElement(OnayNoktalariBlogu, { ...p, noktalar: { azalan: { urun: 1, adet: 2 } } })).split("<ul")[0], /data-soru-hatasi="9"/);
});

test("onay kartı: boşalacak bölümlerin işareti görülen sürüme aittir, yanıt listeyi değiştirince yeniden istenir", async () => {
  const { SayimOnayPaneli } = await import("../src/components/magaza/sayim-onay-paneli");
  const prop = { belgeId: 7, dil: "tr" as const, ozet: { farkOlan: 1, eksik: 1, fazla: 0, sayilmayan: 0, sayilmayanBeklenen: 0, sifirlaDegisen: 0 }, egitim: false, kasa: "destekliyor" as const };
  const s = sahne(SayimOnayPaneli, { ...prop, surum: 3, bosalacakBolumler: [{ ad: "Raf B", urun: 1, adet: 1 }] });
  const kutu = () => s.tek((e) => "data-bolumler-bos" in e.props).props as { checked: boolean; onChange: (e: { target: { checked: boolean } }) => void };
  const kapali = () => (s.tek((e) => "data-onayla" in e.props).props as { disabled: boolean }).disabled;
  kutu().onChange({ target: { checked: true } });
  assert.deepEqual([kutu().checked, kapali()], [true, false]);
  s.ciz({ ...prop, surum: 4, bosalacakBolumler: [{ ad: "Raf B", urun: 2, adet: 3 }] });
  assert.deepEqual([kutu().checked, kapali()], [false, true]);
});

test("sorunun satırı: sayımın dışında kalacak ürün rakam yerine bunu söyler, öbür belge yanıtsızsa rakamın değişebileceğini", () => {
  const { satir: tr } = onayNoktalariMetni.tr.sonraki;
  const { satir: en } = onayNoktalariMetni.en.sonraki;
  const o = { sayilan: 2, adet: 10, icindeyse: null, disindaysa: 12 };
  assert.equal(tr("Havlu", { ad: "", ...o }, true), "Havlu: sayılan 2, gelen 10. Evet derseniz bu ürün sayımın dışında kalır, sayım stoğunu değiştirmez. Hayır derseniz 12 kalır.");
  assert.equal(en("Towel", { ad: "", ...o }, true), "Towel: counted 2, arrived 10. Yes leaves this product out of the count: the count doesn't change its stock. No leaves 12.");
  // Öbür belge yanıtlanmadan "baştan sayın" ya da "sayımın dışında kalır" denmez
  const bagli = { ad: "", sayilan: 3, adet: 4, icindeyse: null, disindaysa: 3, degisebilir: true } as const;
  assert.equal(tr("Tepsi", bagli, true, true), "Tepsi: sayılan 3, gelen 4. Evet derseniz sonuç bu ürünün öbür belgesine bağlıdır. Hayır derseniz toplam 3 kalır. Bu ürünün öbür belgesini yanıtlayınca bu sayı değişebilir.");
  assert.equal(tr("Tepsi", { ...bagli, disindaysa: null }, true), "Tepsi: sayılan 3, gelen 4. Evet derseniz sonuç bu ürünün öbür belgesine bağlıdır. Hayır derseniz sonuç bu ürünün öbür belgesine bağlıdır.");
  assert.equal(en("Tray", bagli, true, true), "Tray: counted 3, arrived 4. If Yes, the result depends on this product's other document. No leaves 3 in total. Answering this product's other document can change this figure.");
  assert.equal(tr("Havlu", { ad: "", sayilan: 30, adet: 18, icindeyse: 12, disindaysa: 30, degisebilir: true }, false), "Havlu: sayılan 30, çıkan 18. Evet derseniz 12, Hayır derseniz 30 kalır. Bu ürünün öbür belgesini yanıtlayınca bu sayı değişebilir.");
  assert.equal(en("Towel", { ad: "", sayilan: 30, adet: 18, icindeyse: 12, disindaysa: 30 }, false), "Towel: counted 30, left 18. Yes leaves 12, No leaves 30.");
  const oteki = { ad: "", sayilan: 5, adet: 4, icindeyse: 11, disindaysa: 15, sorulmayan: 10 };
  assert.equal(tr("Havlu", oteki, false), "Havlu: sayılan 5, çıkan 4. Evet derseniz 11, Hayır derseniz 15 kalır. Okutulduktan sonra başka belgeyle gelen 10 adet de bu hesabın içinde.");
  assert.equal(en("Towel", { ...oteki, sorulmayan: -3 }, false), "Towel: counted 5, left 4. Yes leaves 11, No leaves 15. This includes 3 that left with another document after scanning.");
});

test("yanıtın açıklaması: o yanıtla sayımın dışında kalacak ürün varken 'sayılan adet olduğu gibi kalır' tek başına yazmaz", async () => {
  const soru = (urun: number, evet: number) => ({ sonraki: [{ id: 8, tur: "mal_kabul", giris: true, urun, adet: 10, an: AN, icinde: null, disarida: { evet, hayir: 0 }, ornekler: [{ ad: "Towel", sayilan: 3, adet: 10, icindeyse: null, disindaysa: 13 }] }] }) as OnayNoktalari;
  const tek = yaziOf(await kart("tr", soru(1, 1)));
  assert.ok(tek.includes("Bu ürün sayımın dışında kalır, sayım stoğunu değiştirmez.") && !tek.includes("Sayılan adet olduğu gibi kalır."));
  const cok = yaziOf(await kart("en", soru(3, 1)));
  assert.ok(cok.includes("The counted figure stays as it is. 1 product will be left out of the count: the count doesn't change its stock."), cok);
});

test("metinler: adet ve ürün sayısı binlik ayracıyla; Sıfırla hiçbir cümlede önerilmez", () => {
  assert.equal(onayNoktalariMetni.tr.sifirla.cumle(76, 1512), "“Sıfırla” 76 ürünün stoğunu siler (1.512 adet).");
  assert.equal(onayNoktalariMetni.en.sifirla.cumle(1, 1512), "“Set to zero” wipes the stock of 1 product (1,512 pcs).");
  assert.equal(onayNoktalariMetni.en.azalan.cumle(1, 1), "Stock goes down for 1 product (1 pc). It was counted before or came in with a document.");
  const { azalan, bilinmeyen, kasadaYok, hesapsiz, karisik, sifirla, telefon } = onayNoktalariMetni.en;
  assert.doesNotMatch(karisik.oneri(1) + karisik.oneri(2), /set to zero/i);
  assert.deepEqual([karisik.isaret(1), onayNoktalariMetni.tr.karisik.isaret(1), karisik.isaret(1200), onayNoktalariMetni.tr.karisik.isaret(1200)], ["Approve without this product", "Bu ürün olmadan onayla", "Approve without these 1,200 products", "Bu 1.200 ürün olmadan onayla"]);
  for (const x of [azalan, bilinmeyen, kasadaYok, hesapsiz, sifirla, telefon]) assert.doesNotMatch(x.oneri, /set to zero/i);
  assert.match(sifirla.oneri, /choose Keep/);
});

test("Bitir penceresinin kartı: örnekler ve kalanı, kasanın bildirim anı; yoldaki belge tek başına da yazar", async () => {
  const { BitirNoktalariKarti } = await import("../src/components/magaza/onay-noktalari");
  const ornek = (i: number) => ({ ad: `Cup ${i}`, stok: 18, sayilan: 12, onceki: sayildi(5, { adet: 18 }) });
  const n: BitirNoktalari = { azalan: { urun: 8, adet: 48, ornekler: [1, 2, 3, 4, 5].map(ornek) }, artan: { urun: 2 }, an: AN };
  const ciz = (x: BitirNoktalari, dil: "tr" | "en" = "en") => yaziOf(renderToStaticMarkup(createElement(BitirNoktalariKarti, { n: x, dil, yerel: dil === "en" ? "en-GB" : "tr-TR" })));
  const en = ciz(n);
  for (const x of ["Stock goes down for 8 products (48 pcs)", "Cup 1: stock 18, scanned 12", "Counted in Count #5: 18 pcs.", "and 3 more products", "2 products were counted here before", "the till's last stock report"]) assert.ok(en.includes(x), `${x} yok: ${en}`);
  assert.ok(ciz(n, "tr").includes("Cup 1: stok 18, okutulan 12"));
  const yolda = ciz({ yolda: { sayi: 1, belgeler: [{ id: 9, tur: "transfer" }] }, an: null });
  assert.ok(yolda.includes("Transfer #9") && !yolda.includes("last stock report"), yolda);
});
