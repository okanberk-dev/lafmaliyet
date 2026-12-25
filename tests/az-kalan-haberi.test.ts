// Azalan ürün haberi, saf (src/lib/az-kalan-haberi.ts; docs/MAGAZA-STOK.md › Az kalan haberi):
// - haberin anahtarı: değişmeyen liste ve düzelen ürün anahtarı değiştirmez, katılan değiştirir, düzelip yeniden azalan yeniden
//   haberdir; kayıt ilerletilmeden önce ve sonra aynı anahtar; bozuk kayıt boş sayılır;
// - sözler iki dilde: şube başına tek satır, en çok üç ad, rakamın yaşı, miktar ve para yok; bağlantı şubesiyle;
// - sabah e-postasının kutusu: tek şube, aynı tür iki şube, karışık; haber yoksa kutu yok;
// - kaynak: neyin az kaldığına haber karar vermez.
// Çalıştırma: npx tsx --test tests/az-kalan-haberi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { haberAnahtari, haberBasligi, haberDurumuOku, haberGovdesi, haberGunlukAnahtari, haberIlerlet, haberKutusu, haberZilSatiri, type AzKalanHaberi } from "../src/lib/az-kalan-haberi";
import { MAGAZA_AZ_KALAN_YOLU, MAGAZA_STOK_YOLU } from "../src/lib/perakende/magaza-ekranlari";
import { stokOzetiAdresi } from "../src/lib/perakende/stok-ozeti";

const TURKCE = /[çğışöüÇĞİŞÖÜ]/;
const YOK = haberDurumuOku(null);

const magaza = (o: Partial<AzKalanHaberi> = {}): AzKalanHaberi => ({
  tur: "magaza",
  subeId: "ornek-magaza",
  subeAdi: "Sample Store",
  ulke: "KE",
  sayi: 2,
  adlar: ["Sample Towel", "Sample Curtain"],
  yas: "2026-12-14T18:05:00.000Z",
  anahtar: "2-abc",
  ...o,
});
const defter = (o: Partial<AzKalanHaberi> = {}): AzKalanHaberi => ({ tur: "defter", subeId: "ornek-kafe", subeAdi: "Örnek Kafe", ulke: "TR", sayi: 1, adlar: ["Örnek süt"], yas: "2026-12-14", anahtar: "1-x", ...o });

test("anahtar: aynı liste, sırası değişen liste ve düzelen ürün aynı haber; katılan ürün yeni haber", () => {
  const ilk = haberIlerlet(YOK, [7, 3]);
  const k = haberAnahtari(ilk, [3, 7]);
  assert.equal(haberAnahtari(ilk, [7, 3, 3]), k);
  assert.equal(haberAnahtari(ilk, [3]), k, "biri düzeldi: yeni haber yok");
  assert.equal(haberAnahtari(haberIlerlet(ilk, [3]), [3]), k);
  assert.notEqual(haberAnahtari(ilk, [3, 7, 9]), k);
  assert.notEqual(haberAnahtari(ilk, [3, 9]), haberAnahtari(ilk, [3, 8]), "aynı sayıda ama başka ürün");
});

test("anahtar: düzelip yeniden azalan ürün yeniden haberdir", () => {
  const ilk = haberIlerlet(YOK, [3]);
  const duzeldi = haberIlerlet(ilk, []);
  assert.notEqual(haberAnahtari(duzeldi, [3]), haberAnahtari(ilk, [3]));
  assert.deepEqual(duzeldi.azlar, []);
});

test("anahtar: kayıt ilerletilmeden önce ve sonra aynı (okuma yazmadan da doğru)", () => {
  let d = YOK;
  for (const az of [[1], [1, 2], [2], [2, 1], [], [5], [5, 1, 2], [5, 1, 2]]) {
    const once = haberAnahtari(d, az);
    d = haberIlerlet(d, az);
    assert.equal(haberAnahtari(d, az), once, JSON.stringify(az));
  }
});

test("saklanan kayıt: bozuk ya da yok ise boş; okunan kayıt aynen döner", () => {
  for (const raw of [null, undefined, 3, "x", [], {}, { sira: -1, iz: "", azlar: [] }, { sira: 1, iz: 2, azlar: [] }, { sira: 1, iz: "a", azlar: "1" }]) assert.deepEqual(haberDurumuOku(raw), { sira: 0, iz: "", azlar: [] }, JSON.stringify(raw));
  const d = haberIlerlet(YOK, [4, 2]);
  assert.deepEqual(haberDurumuOku(JSON.parse(JSON.stringify(d))), d);
});

test("zil satırı, mağaza: iki dilde tek satır, adlar, özetin anı şubenin saatiyle, bağlantı şubesiyle", () => {
  assert.deepEqual(haberZilSatiri(magaza(), "en"), {
    id: "az-kalan-ornek-magaza-2-abc",
    kind: "warning",
    title: "2 items are running low · Sample Store",
    body: "Sample Towel, Sample Curtain. As of the till’s summary of 14 Dec, 21:05.",
    timeLabel: "",
    unread: true,
    href: "/panel/magaza/stok?durum=az&sube=ornek-magaza",
    group: "uyari",
  });
  const tr = haberZilSatiri(magaza({ sayi: 5, adlar: ["A", "B", "C"] }), "tr");
  assert.equal(tr.title, "5 ürün az kaldı · Sample Store");
  assert.match(tr.body, /^A, B, C ve 2 ürün daha\. Kasanın 14 Ara 21:05 özetine göre\.$/);
  assert.equal(tr.id, haberZilSatiri(magaza({ sayi: 5 }), "en").id, "kimlik dile bağlı değil");
  assert.equal(haberBasligi(magaza({ sayi: 1 }), "en"), "1 item is running low");
});

test("zil satırı, kafe: malzeme sözleri, son gün sonu, Eldeki stok", () => {
  const r = haberZilSatiri(defter(), "tr");
  assert.deepEqual([r.title, r.body, r.href, r.group], ["1 malzeme azaldı ya da bitti · Örnek Kafe", "Örnek süt. Son gün sonu 14.12.2026.", "/panel/sayim/eldeki?sube=ornek-kafe", "uyari"]);
  assert.match(haberGovdesi(defter({ yas: null }), "tr"), /Dönemde henüz gün sonu yok\.$/);
  const en = haberZilSatiri(defter({ sayi: 4, adlar: ["Milk", "Cocoa", "Sugar"], subeAdi: "Cafe" }), "en");
  assert.equal(en.title, "4 ingredients are low or out · Cafe");
  assert.doesNotMatch(`${en.title} ${en.body}`, TURKCE);
});

test("uzun ürün adı kısalır, miktar ve para yazılmaz", () => {
  const g = haberGovdesi(magaza({ sayi: 1, adlar: ["Sample ".repeat(20)] }), "en");
  assert.ok(g.length < 110, g);
  for (const h of [magaza(), defter()]) for (const dil of ["tr", "en"] as const) assert.doesNotMatch(`${haberBasligi(h, dil)} ${haberGovdesi(h, dil)}`, /₺|\bTL\b|KES|beklenen|expected|eşik|threshold/i);
});

test("sabah e-postası: şube başına bir satır; tek şubede konu şubeyi ve sayıyı, birden çoğunda şube sayısını söyler", () => {
  assert.equal(haberKutusu([], "tr"), null);
  const tek = haberKutusu([magaza()], "tr")!;
  assert.deepEqual([tek.title, tek.subjectPart, tek.headline, tek.href, tek.link, tek.lines.length], ["Azalan ürünler", "Sample Store: 2 ürün az kaldı", "Sample Store: 2 ürün az kaldı", "/panel/magaza/stok?durum=az&sube=ornek-magaza", "Stok özeti'nde aç", 1]);
  const iki = haberKutusu([magaza(), magaza({ subeId: "ikinci" })], "en")!;
  assert.deepEqual([iki.subjectPart, iki.href, iki.lines.length], ["Stock is running low in 2 branches", MAGAZA_STOK_YOLU, 2]);
  assert.equal(haberKutusu([defter(), defter({ subeId: "ikinci" })], "tr")!.href, "/panel/sayim/eldeki");
  const karisik = haberKutusu([defter(), magaza()], "tr")!;
  assert.deepEqual([karisik.href, karisik.link], ["/panel/bugun", "Bugün'ü aç"]);
  assert.deepEqual(karisik.lines.map((l) => l.strong), ["Örnek Kafe · 1 malzeme azaldı ya da bitti", "Sample Store · 2 ürün az kaldı"]);
});

test("sabah e-postası, gövde: haber konuya, başlığa, düğmeye ve metne girer; kutu yokken e-posta bayt bayt aynı", async () => {
  const { renderDigest } = await import("../src/server/notify/digest-template");
  const m = renderDigest([], "2026-12-15", null, null, null, { azKalan: haberKutusu([magaza()], "tr") });
  assert.equal(m.subject, "Sabah özeti: Sample Store: 2 ürün az kaldı");
  assert.match(m.html, /Azalan ürünler/);
  assert.match(m.html, /\/panel\/magaza\/stok\?durum=az&(amp;)?sube=ornek-magaza/);
  assert.match(m.text, /Sample Store · 2 ürün az kaldı/);
  assert.match(m.text, /Kasanın 14 Ara 21:05 özetine göre/);
  assert.deepEqual(renderDigest([], "2026-12-15", null, null, null, { azKalan: null }), renderDigest([], "2026-12-15", null, null, null));
});

test("günlük anahtarı şubeyi ve haberi taşır; az kalan bağlantısı Stok özeti'nin süzgecinin adresi", () => {
  assert.equal(haberGunlukAnahtari(magaza()), "azkalan:ornek-magaza:2-abc");
  assert.equal(MAGAZA_AZ_KALAN_YOLU, stokOzetiAdresi(MAGAZA_STOK_YOLU, { suzgec: "az" }));
});

test("kaynak: mağazanın haberi Stok özeti'nin hesabından ve süzgecinden, kafeninki defterin uyarısından", () => {
  const oku = (p: string) => readFileSync(p, "utf8");
  const m = oku("src/server/perakende/az-kalan-haberi.ts");
  assert.match(m, /stokOzetiSuz\(satirlar, \{ suzgec: "az" \}\)/);
  assert.match(m, /eq\(o\.egitim, false\)/);
  assert.doesNotMatch(m, /alisMaliyeti|\bfiyat\b:/);
  assert.match(oku("src/server/data/defter-az-kalan.ts"), /view\.alerts/);
});
