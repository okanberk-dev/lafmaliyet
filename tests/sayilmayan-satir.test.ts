// Fark listesinde sayılmayan ürünün satırı (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı): saf kurallar, metinler ve çizim.
// Uçtan uca, veritabanında: tests/sayilmayan-satir-db.test.ts. Çalıştırma: npx tsx --test tests/sayilmayan-satir.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { baskaSayimlar, eksiNotu, kodSonradanTaninir, satirdakiFark, unutulanAramasi, type EksiNotu, type SonrakiStok } from "../src/lib/perakende/sayilmayan-satir";
import { depoBolumuMetinleri } from "../src/lib/perakende/depo-bolumu-metin";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import type { FarkListesi as Liste, FarkSatiri } from "../src/server/perakende/stok-belgesi";

// İstemci bileşenleri sunucu eylemlerini içe aktarır; burada yalnız çizim denenir
const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
stub("../src/server/actions/stok-belgesi", {});
const { FarkListesi } = require("../src/components/magaza/fark-listesi") as typeof import("../src/components/magaza/fark-listesi");
const { IptalOkutmaUyarisi } = require("../src/components/magaza/iptal-okutma-uyarisi") as typeof import("../src/components/magaza/iptal-okutma-uyarisi");
const { UnutulanOkutmalar } = require("../src/components/magaza/unutulan-okutmalar") as typeof import("../src/components/magaza/unutulan-okutmalar");

const YOL = "/panel/magaza/sayim/7";
const satir = (ek: Partial<FarkSatiri> = {}): FarkSatiri => ({
  urunId: 1, ad: "Tea Towel", barkod: "8680000000013", sku: null, nitelik: "", sayilan: 0, beklenen: -1, fark: 1, sayilmadi: true, kasadaYok: false, hareketGordu: null, kapsamDisi: false, ikiKez: false, uygulanmadi: null, karar: null, ...ek,
});
const liste = (belge: Partial<Liste["belge"]>, satirlar: FarkSatiri[]): Liste => ({
  belge: { id: 7, durum: "incelemede", surum: 3, kapsam: "tam", egitim: false, sayilmayanlar: null, sonucVar: true, ...belge },
  ozet: { farkOlan: 0, eksik: 0, fazla: 0, sayilmayan: 1, sayilmayanBeklenen: 0, kasadaYok: 0, degisecek: 0, sifirlanacak: 0, ikiKez: 0, bilinmeyen: 0, uygulanmadi: 0, satir: satirlar.length },
  sayilar: { hepsi: satirlar.length, fark: 0, sayilmayan: 1, iki_kez: 0, bilinmeyen: 0, kasada_yok: 0, uygulanmadi: 0 },
  suzgec: "hepsi", ara: "", sayfa: 1, boy: 50, toplam: satirlar.length, satirlar, bilinmeyenler: [],
});
const ciz = (l: Liste, dil: "tr" | "en" = "en", ek: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(FarkListesi, { liste: l, dil, yol: YOL, ...ek }));

test("satırdaki fark: sayılmayan üründe yalnız uygulanan fark, sayılanda kasanın farkı", () => {
  const x = satir();
  const f = (durum: string, sayilmayanlar: string | null, ek: Partial<FarkSatiri> = {}) => satirdakiFark({ durum, sayilmayanlar }, { ...x, ...ek });
  for (const d of ["incelemede", "iptal"]) assert.equal(f(d, null), null, d);
  for (const d of ["onaylandi", "uygulandi", "geri_cekildi"]) assert.equal(f(d, "degistirme"), null, `Değiştirme, ${d}`);
  for (const d of ["onaylandi", "uygulandi"]) assert.equal(f(d, "sifirla"), 1, `Sıfırla, ${d}`);
  assert.equal(f("geri_cekildi", "sifirla"), null, "geri çekilen belge uygulanmadı");
  assert.equal(f("uygulandi", "sifirla", { karar: "ret" }), null, "reddedilen satır sıfırlanmaz");
  assert.equal(f("uygulandi", "sifirla", { uygulanmadi: "urun_yok" }), null, "kasanın uygulamadığı satır");
  for (const [d, k] of [["incelemede", null], ["uygulandi", "degistirme"], ["uygulandi", "sifirla"]] as const) assert.equal(f(d, k, { sayilmadi: false, sayilan: 3, beklenen: 5, fark: -2 }), -2, `sayılan, ${d}`);
});

test("çizim: karar beklerken ve Değiştirme'de fark '—'; Sıfırla ile onaylanınca uygulanan fark, kartta ve tabloda", () => {
  const farklar = (l: Liste) => {
    const html = ciz(l);
    const tablo = [.../<tr data-fark-satiri="1">([\s\S]*?)<\/tr>/.exec(html)![1].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    const kart = [.../<li[^>]*data-fark-satiri="1"[^>]*>([\s\S]*?)<\/li>/.exec(html)![1].matchAll(/tabular-nums[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(kart, tablo, "kart ve tablo aynı");
    return tablo;
  };
  assert.deepEqual(farklar(liste({}, [satir()])), ["—", "-1", "—"]);
  assert.deepEqual(farklar(liste({ durum: "uygulandi", sayilmayanlar: "degistirme" }, [satir()])), ["—", "-1", "—"]);
  assert.deepEqual(farklar(liste({ durum: "uygulandi", sayilmayanlar: "sifirla" }, [satir({ beklenen: 6, fark: -6 })])), ["—", "6", "−6"]);
});

test("sıfırın altı: denemesi biten belgede deneme dönemi ve bugünkü stok, incelemede sayılması söylenir; stok bilinmiyorsa uydurulmaz", () => {
  const n = (durum: string, sayilmayanlar: string | null, gercekOldu: boolean, stok: number | null, ek: Partial<FarkSatiri> = {}, sonra: Partial<SonrakiStok> = {}) =>
    eksiNotu({ durum, sayilmayanlar, gercekOldu }, satir(ek), { stok, sonraSayildi: false, onceSayildi: false, denemeGecti: false, ...sonra });
  assert.deepEqual(n("incelemede", null, false, null), { tur: "simdi" }, "kasanın sonucundan yeni stok yok");
  assert.deepEqual(n("incelemede", null, false, -1), { tur: "simdi" });
  for (const k of [0, 4]) assert.deepEqual(n("incelemede", null, false, k), { tur: "duzeldi", stok: k, say: false }, "incelemedeyken stok düzeldi");
  // Sonraki sayım ürünü saydıysa bugünkü eksi bu sayımdan önceki satıştan değildir
  for (const d of ["incelemede", "uygulandi"]) for (const k of [-2, null]) assert.deepEqual(n(d, d === "uygulandi" ? "degistirme" : null, false, k, {}, { sonraSayildi: true }), { tur: "duzeldi", stok: k, say: false }, `sonra sayıldı, ${d}`);
  // Değiştirme stoğu düzeltmez: yeni stok bilinmiyorsa geçmiş zaman, ama yine sayılması söylenir
  for (const d of ["onaylandi", "uygulandi", "geri_cekildi", "iptal"]) assert.deepEqual(n(d, "degistirme", false, null), { tur: "duzeldi", stok: null, say: true }, `kapanmış belgede bilinmeyen stok şimdiki zamanla yazılmaz, ${d}`);
  assert.deepEqual(n("uygulandi", "degistirme", false, -1), { tur: "simdi" });
  assert.deepEqual(n("uygulandi", "degistirme", false, 3), { tur: "duzeldi", stok: 3, say: false });
  assert.deepEqual(n("uygulandi", "degistirme", true, 0), { tur: "deneme", stok: 0 });
  assert.deepEqual(n("uygulandi", "degistirme", true, null), { tur: "deneme", stok: null });
  assert.equal(n("uygulandi", "sifirla", true, 0), null, "sıfırlanan satırda uygulanan fark yazar");
  assert.equal(n("incelemede", null, false, 0, { beklenen: 0 }), null);
  assert.equal(n("incelemede", null, false, 0, { beklenen: null }), null);
  assert.equal(n("incelemede", null, false, 0, { sayilmadi: false }), null, "sayılan satır");
  // Önceki sayımda sayılmış ürün: neden yazılmaz
  assert.deepEqual(n("incelemede", null, false, null, {}, { onceSayildi: true }), { tur: "sayilmisti" });
  assert.deepEqual(n("uygulandi", "degistirme", false, -2, {}, { onceSayildi: true }), { tur: "sayilmisti" });
  assert.deepEqual(n("uygulandi", "degistirme", false, 0, {}, { onceSayildi: true }), { tur: "duzeldi", stok: 0, say: false });
  // Deneme bittikten sonraki eksi gerçek satıştandır: denemeninki gibi gösterilmez
  assert.deepEqual(n("uygulandi", "degistirme", true, -3), { tur: "denemeydi", stok: -3, say: true });
  assert.deepEqual(n("uygulandi", "degistirme", true, -3, {}, { sonraSayildi: true }), { tur: "denemeydi", stok: -3, say: false });
  // Gerçek olmadan denemesi geride kalan belge bugünkü stok için bir şey söylemez
  for (const k of [-1, null]) assert.deepEqual(n("uygulandi", "degistirme", false, k, {}, { denemeGecti: true }), { tur: "duzeldi", stok: null, say: false });
});

test("sıfırın altı, çizim: cümle ürünün altında, kartta ve tabloda; stok bilinmiyorsa 'Stock now' yok", () => {
  const eksi = (dil: "tr" | "en", not: EksiNotu | null) => [...ciz(liste({}, [satir()]), dil, { notlar: new Map([[1, { eksi: not, baska: [], burada: false }]]) }).matchAll(/data-eksi-notu="\w+">([^<]*)</g)].map((m) => m[1]);
  const iki = (x: string) => [x, x];
  assert.deepEqual(eksi("en", { tur: "simdi" }), iki("Sold before it was counted, so the stock shows below zero. Count it to put it right."));
  assert.deepEqual(eksi("tr", { tur: "simdi" }), iki("Sayılmadan satıldığı için stok sıfırın altında görünüyor. Sayınca düzelir."));
  assert.deepEqual(eksi("en", { tur: "sayilmisti" }), iki("The stock shows below zero. Count it to put it right."));
  assert.deepEqual(eksi("tr", { tur: "sayilmisti" }), iki("Stok sıfırın altında görünüyor. Sayınca düzelir."));
  assert.deepEqual(eksi("en", { tur: "deneme", stok: 0 }), iki("The minus is from the trial period. Stock now: 0"));
  assert.deepEqual(eksi("en", { tur: "deneme", stok: null }), iki("The minus is from the trial period."));
  assert.deepEqual(eksi("tr", { tur: "deneme", stok: 2 }), iki("Eksi, deneme döneminden kaldı. Şu anki stok: 2"));
  assert.deepEqual(eksi("en", { tur: "denemeydi", stok: -3, say: true }), iki("At this count the minus was from the trial period. Stock now: −3. Count it to put it right."));
  assert.deepEqual(eksi("tr", { tur: "denemeydi", stok: -3, say: true }), iki("Bu sayımdaki eksi deneme dönemindendi. Şu anki stok: −3. Sayınca düzelir."));
  assert.deepEqual(eksi("en", { tur: "denemeydi", stok: -3, say: false }), iki("At this count the minus was from the trial period. Stock now: −3"));
  assert.deepEqual(eksi("tr", { tur: "duzeldi", stok: 1200, say: false }), iki("Bu sayımda stok sıfırın altındaydı. Şu anki stok: 1.200"));
  assert.deepEqual(eksi("tr", { tur: "duzeldi", stok: null, say: false }), iki("Bu sayımda stok sıfırın altındaydı."));
  assert.deepEqual(eksi("en", { tur: "duzeldi", stok: null, say: false }), iki("Stock was below zero at this count."));
  assert.deepEqual(eksi("en", { tur: "duzeldi", stok: null, say: true }), iki("Stock was below zero at this count. Count it to put it right."));
  assert.deepEqual(eksi("tr", { tur: "duzeldi", stok: null, say: true }), iki("Bu sayımda stok sıfırın altındaydı. Sayınca düzelir."));
  assert.deepEqual(eksi("en", null), []);
  for (const dil of ["tr", "en"] as const)
    for (const not of [{ tur: "simdi" }, { tur: "sayilmisti" }, { tur: "duzeldi", stok: null, say: true }, { tur: "deneme", stok: 1 }, { tur: "denemeydi", stok: -1, say: true }] as const) assert.doesNotMatch(eksi(dil, not).join(" "), /Sıfırla|Set to zero/);
});

test("sıfırın altı, çizim: deposu olan mağazada cümle bu yerin stoğundan söz ettiğini yazar; başka yerin sayımı listede olmasa da", () => {
  const eksi = (dil: "tr" | "en", not: EksiNotu, burada = true) => /data-eksi-notu="\w+">([^<]*)</.exec(ciz(liste({}, [satir()]), dil, { notlar: new Map([[1, { eksi: not, baska: [], burada }]]) }))![1];
  assert.equal(eksi("en", { tur: "simdi" }), "Sold before it was counted here, so the stock here shows below zero. Count it here to put it right.");
  assert.equal(eksi("tr", { tur: "simdi" }), "Burada sayılmadan satıldığı için buradaki stok sıfırın altında görünüyor. Burada sayınca düzelir.");
  assert.equal(eksi("en", { tur: "sayilmisti" }), "The stock here shows below zero. Count it here to put it right.");
  assert.equal(eksi("tr", { tur: "sayilmisti" }), "Buradaki stok sıfırın altında görünüyor. Burada sayınca düzelir.");
  assert.equal(eksi("en", { tur: "duzeldi", stok: 0, say: false }), "Stock was below zero at this count. Stock here now: 0");
  assert.equal(eksi("en", { tur: "duzeldi", stok: null, say: true }), "Stock was below zero at this count. Count it here to put it right.");
  assert.equal(eksi("tr", { tur: "deneme", stok: 0 }), "Eksi, deneme döneminden kaldı. Buradaki stok şu an: 0");
  assert.equal(eksi("tr", { tur: "denemeydi", stok: -3, say: true }), "Bu sayımdaki eksi deneme dönemindendi. Buradaki stok şu an: −3. Burada sayınca düzelir.");
  assert.equal(eksi("en", { tur: "duzeldi", stok: 0, say: false }, false), "Stock was below zero at this count. Stock now: 0", "deposu olmayan mağaza");
});

test("Sayılmayan süzgecinin ve Değiştirme'nin açıklaması yalnız bu sayımdan söz eder: ürün başka sayımda okutulmuş olabilir", () => {
  const aciklama = (dil: "tr" | "en") => /<p[^>]*>((?:Kapsamda|Products in scope)[^<]*)</.exec(ciz({ ...liste({}, [satir()]), suzgec: "sayilmayan" }, dil))?.[1];
  assert.equal(aciklama("en"), "Products in scope that were not scanned in this count: choose Keep or Set to zero when approving.");
  assert.equal(aciklama("tr"), "Kapsamda olup bu sayımda okutulmayan ürünler: onayda Değiştirme ya da Sıfırla seçilir.");
  assert.equal(onayMetinleri("en").degistirmeAciklama, "Products not scanned in this count keep their stock");
  assert.equal(onayMetinleri("tr").degistirmeAciklama, "Bu sayımda okutulmayan ürünlerin stoğu olduğu gibi kalır");
  assert.equal(depoBolumuMetinleri("en").sayim.okutulmayan("A1"), "Sections not scanned in this count: A1");
  assert.equal(depoBolumuMetinleri("tr").sayim.okutulmayan("A1"), "Bu sayımda okutulmayan bölümler: A1");
});

test("başka sayımda okutulmuş: adedi artı olanlar, yenisi önce, en çok ikisi; tanınmayan koddan gelen adet eklenir", () => {
  const o = (belgeId: number, durum: Parameters<typeof baskaSayimlar>[0][number]["durum"], adet: number, urunId = 1) => ({ belgeId, durum, urunId, adet });
  const m = baskaSayimlar([o(2, "iptal", 10), o(2, "iptal", 2), o(4, "uygulandi", 0), o(6, "sayiliyor", 5), o(3, "incelemede", 9), o(5, "geri_cekildi", 1, 2), o(1, "uygulandi", 0, 3)]);
  assert.deepEqual([...m], [
    [1, [{ id: 6, tur: "suruyor", adet: 5 }, { id: 3, tur: "sayildi", adet: 9 }]],
    [2, [{ id: 5, tur: "geri_cekildi", adet: 1 }]],
  ]);
});

test("başka sayımda okutulmuş, çizim: cümle o sayıma bağlantı, dokunma alanı en az 44 piksel", () => {
  const baska = [{ id: 6, tur: "suruyor" as const, adet: 5 }, { id: 2, tur: "iptal" as const, adet: 12 }];
  const oku = (dil: "tr" | "en", b: typeof baska | { id: number; tur: "sayildi" | "geri_cekildi"; adet: number }[] = baska) =>
    [...ciz(liste({}, [satir()]), dil, { notlar: new Map([[1, { eksi: null, baska: b, burada: false }]]) }).matchAll(/<a[^>]*data-baska-sayim="\d+"[^>]*>[^<]*<\/a>/g)].map((m) => {
      assert.match(m[0], /min-h-11/);
      return [/href="([^"]*)"/.exec(m[0])![1], />([^<]*)</.exec(m[0])![1]];
    });
  const en = [["/panel/magaza/sayim/6", "Being counted in Count #6: 5 pcs."], ["/panel/magaza/sayim/2", "Scanned in Count #2: 12 pcs. That count was cancelled, so it is not in the stock."]];
  assert.deepEqual(oku("en"), [...en, ...en], "kart ve tablo");
  assert.deepEqual(oku("tr").slice(0, 2).map((x) => x[1]), ["Sayım #6: şu an sayılıyor, 5 adet okutuldu.", "Sayım #2: 12 adet okutuldu. O sayım iptal edildi, stoğa girmedi."]);
  assert.deepEqual(oku("en", [{ id: 4, tur: "sayildi", adet: 1 }, { id: 3, tur: "geri_cekildi", adet: 30 }]).slice(0, 2).map((x) => x[1]), ["Counted in Count #4: 1 pc.", "Scanned in Count #3: 30 pcs. That count was withdrawn, so it is not in the stock."]);
});

test("başka sayımda okutulmuş, çizim: sayım başka yerdeyse yerin adı da yazılır", () => {
  const oku = (dil: "tr" | "en", yer: string | null) => /data-baska-sayim="11"[^>]*>([^<]*)</.exec(ciz(liste({}, [satir()]), dil, { notlar: new Map([[1, { eksi: null, baska: [{ id: 11, tur: "sayildi" as const, adet: 30, yer }], burada: true }]]) }))![1];
  assert.equal(oku("en", "Back room"), "Counted in Count #11 (Back room): 30 pcs.");
  assert.equal(oku("tr", "Arka depo"), "Sayım #11 (Arka depo): 30 adet sayıldı.");
  assert.equal(oku("en", null), "Counted in Count #11 (Shop floor): 30 pcs.");
  assert.equal(oku("tr", null), "Sayım #11 (Mağaza): 30 adet sayıldı.");
});

test("tanınmadan okutulan kod: onaylanmış ya da uygulanmış sayımda bugünkü ürüne sayılmaz", () => {
  for (const d of ["sayiliyor", "kasada", "incelemede", "iptal", "geri_cekildi"] as const) assert.equal(kodSonradanTaninir(d), true, d);
  for (const d of ["onaylandi", "uygulandi"] as const) assert.equal(kodSonradanTaninir(d), false, d);
});

test("okutması olan sayımın iptali: kaç ürün ve adet okutulduğu, stoğa girmeyeceği ve yeniden okutulacağı; okutma yoksa ek cümle yok", () => {
  const yaz = (dil: "tr" | "en", ozet: { urun: number; adet: number; bilinmeyen: number } | null) => renderToStaticMarkup(createElement(IptalOkutmaUyarisi, { ozet, dil })).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  assert.equal(yaz("en", { urun: 33, adet: 66, bilinmeyen: 0 }), "33 products (66 pcs) were scanned in this count. If you cancel it, they will not go into the stock and must be scanned again.");
  assert.equal(yaz("tr", { urun: 33, adet: 1066, bilinmeyen: 0 }), "Bu sayımda 33 ürün (1.066 adet) okutuldu. İptal ederseniz stoğa girmez, yeniden okutulması gerekir.");
  assert.equal(yaz("en", { urun: 1, adet: 1, bilinmeyen: 2 }), "1 product (1 pc) was scanned in this count. If you cancel it, it will not go into the stock and must be scanned again. 2 unknown barcodes were scanned too.");
  assert.equal(yaz("tr", { urun: 0, adet: 0, bilinmeyen: 1 }), "Bu sayımda 1 bilinmeyen barkod okutuldu.");
  assert.equal(yaz("en", { urun: 0, adet: 0, bilinmeyen: 1 }), "1 unknown barcode was scanned in this count.");
  for (const o of [null, { urun: 0, adet: 0, bilinmeyen: 0 }]) for (const dil of ["tr", "en"] as const) assert.equal(yaz(dil, o), "");
});

test("unutulan okutma: hangi sayımlara bakılır", () => {
  const sayimlar = [
    { id: 9, durum: "incelemede" as const }, { id: 8, durum: "iptal" as const }, { id: 7, durum: "uygulandi" as const },
    { id: 6, durum: "geri_cekildi" as const }, { id: 5, durum: "uygulandi" as const },
  ];
  const bak = (id: number, durum: Parameters<typeof unutulanAramasi>[0]["durum"], tam = true) => unutulanAramasi({ id, durum, tam }, sayimlar);
  assert.deepEqual(bak(9, "incelemede"), { kaynak: [8, 6], sayan: [9, 7] }, "kaynaktan eski sayım ürünü saymış olmaz");
  assert.deepEqual(bak(8, "iptal"), { kaynak: [8], sayan: [9] });
  assert.deepEqual(bak(6, "geri_cekildi", false), { kaynak: [6], sayan: [9, 7] }, "kapanan kategori sayımının da kendi sayfası");
  assert.equal(bak(9, "incelemede", false), null, "kategori sayımının onayı");
  for (const d of ["sayiliyor", "kasada", "onaylandi", "uygulandi"] as const) assert.equal(bak(9, d), null, d);
  assert.equal(bak(3, "iptal"), null, "pencerenin dışındaki sayım");
});

test("unutulan okutma, çizim: liste kapalı gelir, kendi içinde kayar, açma satırının oku ve iki yazısı var; dokunma alanı en az 44 piksel", () => {
  const veri = { urun: 2300, adet: 15000, bilinmeyen: 0, satirlar: [{ urunId: 4, ad: "Plate", nitelik: "Blue", barkod: "8680000000020", adet: 4 }], kaynaklar: [{ id: 2, geriCekildi: false }] };
  const html = renderToStaticMarkup(createElement(UnutulanOkutmalar, { veri, dil: "en" }));
  const ozet = /<details class="group\/unutulan"><summary class="[^"]*min-h-11[^"]*">([\s\S]*?)<\/summary>/.exec(html);
  assert.ok(ozet, html);
  assert.match(ozet[1], /group-open\/unutulan:hidden">Show the products<[\s\S]*hidden group-open\/unutulan:inline">Hide the products<[\s\S]*<svg[^>]*group-open\/unutulan:rotate-180/);
  assert.match(html, /<div class="[^"]*max-h-[^"]*overflow-y-auto[^"]*" tabindex="0" role="region" aria-label="Scanned but not in the stock"[^>]*><ul/, "klavyeyle de kayar");
  assert.match(html, /<a class="[^"]*min-h-11[^"]*"[^>]*>Count #2</);
  assert.match(html, /Plate<\/span><span[^>]*>Blue · 8680000000020</);
  assert.match(html, /<span[^>]*>4 pcs<\/span><\/li>/, "adet birimiyle yazılır");
  assert.match(renderToStaticMarkup(createElement(UnutulanOkutmalar, { veri: { ...veri, satirlar: [{ ...veri.satirlar[0], adet: 1 }] }, dil: "en" })), />1 pc<\/span><\/li>/);
  assert.match(renderToStaticMarkup(createElement(UnutulanOkutmalar, { veri: { ...veri, satirlar: [{ ...veri.satirlar[0], adet: 1200 }] }, dil: "tr" })), />1\.200 adet<\/span><\/li>/);
  assert.match(html, /and 2,299 more products/);
  for (const dil of ["tr", "en"] as const) assert.doesNotMatch(renderToStaticMarkup(createElement(UnutulanOkutmalar, { veri, dil })), /Sıfırla|Set to zero|Değiştirme|Keep/);
});

test("unutulan okutma, metin: yalnız bilineni söyler; onay kartında ne yapılacağı da yazar", () => {
  const yaz = (dil: "tr" | "en", burada: boolean, urun: number, adet: number, bilinmeyen: number, geriCekildi = false) =>
    /<p>([^<]*)<\/p>/.exec(renderToStaticMarkup(createElement(UnutulanOkutmalar, { veri: { urun, adet, bilinmeyen, satirlar: [], kaynaklar: [{ id: 2, geriCekildi }] }, dil, burada })))![1];
  assert.equal(yaz("en", true, 3, 17, 2), "3 products (17 pcs) scanned in this count did not go into the stock and have not been counted since. Scan them in a new count. 2 unknown barcodes scanned in this count have not been counted since either.");
  assert.equal(yaz("tr", true, 3, 17, 2), "Bu sayımda okutulan 3 ürün (17 adet) stoğa girmedi ve o zamandan beri sayılmadı. Yeni bir sayımda okutulması gerekir. Bu sayımda okutulan 2 bilinmeyen barkod da o zamandan beri sayılmadı.");
  assert.equal(yaz("en", true, 0, 0, 1), "1 unknown barcode scanned in this count has not been counted since.");
  assert.equal(yaz("tr", true, 0, 0, 1), "Bu sayımda okutulan 1 bilinmeyen barkod o zamandan beri sayılmadı.");
  assert.equal(yaz("en", false, 1, 10, 1), "1 product (10 pcs) scanned in a cancelled count did not go into the stock and has not been counted since. It was not scanned in this count either. To add it, reopen this count or scan it in a new one. 1 unknown barcode scanned in a cancelled count has not been counted since either.");
  assert.equal(yaz("tr", false, 2, 11, 1), "İptal edilen bir sayımda okutulan 2 ürün (11 adet) stoğa girmedi ve o zamandan beri sayılmadı. Bu sayımda da okutulmadı. Eklemek için saymaya devam edin ya da yeni bir sayımda okutun. İptal edilen bir sayımda okutulan 1 bilinmeyen barkod da o zamandan beri sayılmadı.");
  assert.equal(yaz("en", false, 0, 0, 2, true), "2 unknown barcodes scanned in a cancelled or withdrawn count have not been counted since.");
  for (const dil of ["tr", "en"] as const) assert.doesNotMatch(yaz(dil, true, 2, 3, 4) + yaz(dil, false, 2, 3, 4, true), /yalnız|only/i);
});

test("unutulan okutma, metin: deposu olan mağazada hangi yerde sayılmadığı yazılır", () => {
  const yaz = (dil: "tr" | "en", burada: boolean, urun: number, yer: string | null) =>
    /<p>([^<]*)<\/p>/.exec(renderToStaticMarkup(createElement(UnutulanOkutmalar, { veri: { urun, adet: urun * 6, bilinmeyen: 2, satirlar: [], kaynaklar: [{ id: 2, geriCekildi: false }], yer }, dil, burada })))![1];
  assert.equal(yaz("en", true, 2, null), "2 products (12 pcs) scanned in this count did not go into the stock and have not been counted here (Shop floor) since. Scan them in a new count. 2 unknown barcodes scanned in this count have not been counted here (Shop floor) since either.");
  assert.equal(yaz("tr", true, 2, "Arka depo"), "Bu sayımda okutulan 2 ürün (12 adet) stoğa girmedi ve o zamandan beri burada (Arka depo) sayılmadı. Yeni bir sayımda okutulması gerekir. Bu sayımda okutulan 2 bilinmeyen barkod da o zamandan beri burada (Arka depo) sayılmadı.");
  assert.equal(yaz("en", false, 1, "Back room"), "1 product (6 pcs) scanned in a cancelled count did not go into the stock and has not been counted here (Back room) since. It was not scanned in this count either. To add it, reopen this count or scan it in a new one. 2 unknown barcodes scanned in a cancelled count have not been counted here (Back room) since either.");
  assert.equal(yaz("tr", false, 1, null), "İptal edilen bir sayımda okutulan 1 ürün (6 adet) stoğa girmedi ve o zamandan beri burada (Mağaza) sayılmadı. Bu sayımda da okutulmadı. Eklemek için saymaya devam edin ya da yeni bir sayımda okutun. İptal edilen bir sayımda okutulan 2 bilinmeyen barkod da o zamandan beri burada (Mağaza) sayılmadı.");
  for (const burada of [true, false]) {
    assert.match(yaz("en", burada, 0, null), /^2 unknown barcodes .* have not been counted here \(Shop floor\) since\.$/);
    assert.match(yaz("tr", burada, 0, null), /2 bilinmeyen barkod o zamandan beri burada \(Mağaza\) sayılmadı\.$/);
  }
});

test("asistan mağaza sayımının onayını önizlemez ve satırını yazmaz: farkı yazan tek yer fark listesidir", () => {
  // Asistanın sayım kartı kafenin hammadde sayımıdır. Mağaza sayımı asistana eklenirse satırı `satirdakiFark` ile yazılmalı
  const dosyalar = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? dosyalar(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  for (const f of [...dosyalar("src/server/assistant-ops"), "src/lib/assistant/onizleme-metin.ts", "src/lib/assistant/sonuc-metin.ts"])
    assert.doesNotMatch(readFileSync(f, "utf8"), /magazaStok|perakende\/(stok-belgesi|sayim-onay)|farkListesi/, f);
});
