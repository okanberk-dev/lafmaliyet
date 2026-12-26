// Azalan ürün haberi, saf (src/lib/az-kalan-haberi.ts; docs/MAGAZA-STOK.md › Az kalan haberi):
// - haber numarası: az kalanlara katılan ürün numara alır ve az kaldığı sürece taşır; gelip giden başka ürün onu değiştirmez,
//   düzelip yeniden azalan yeni numara alır, düşen numara bir daha verilmez; bozuk kayıt boş sayılır;
// - kafe: iki söyleyiş arasında dolup yeniden azalan malzeme defterin geçmişinden tanınır; online satışın günlere yeniden
//   bölünmesi ve yetmeyen giriş yeni haber değildir;
// - sözler iki dilde: şube başına tek satır, en çok üç ad, rakamın yaşı, miktar ve para yok; bağlantı şubesiyle;
// - sabah e-postasının kutusu: tek şube, iki şube, kafe ile mağaza (her satır kendi şubesinin ekranına); haber yoksa kutu yok;
// - kaynak: neyin az kaldığına haber karar vermez.
// Çalıştırma: npx tsx --test tests/az-kalan-haberi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { HABER_TAZE_MS, haberBasligi, haberDurumuOku, haberGovdesi, haberGunlukAnahtarlari, haberIlerlet, haberKutusu, haberNumaralari, haberTaze, haberZilSatiri, type AzHaberDurumu, type AzKalanHaberi } from "../src/lib/az-kalan-haberi";
import { MAGAZA_AZ_KALAN_YOLU, MAGAZA_STOK_YOLU } from "../src/lib/perakende/magaza-ekranlari";
import { stokOzetiAdresi } from "../src/lib/perakende/stok-ozeti";
import type { LedgerMove } from "../src/lib/stok-defteri";
import { azalmaIzi } from "../src/lib/stok-defteri/uyari";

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
  nolar: [2],
  ...o,
});
const defter = (o: Partial<AzKalanHaberi> = {}): AzKalanHaberi => ({ tur: "defter", subeId: "ornek-kafe", subeAdi: "Örnek Kafe", ulke: "TR", sayi: 1, adlar: ["Örnek süt"], yas: "2026-12-14", nolar: [1], ...o });

const az = (...ids: number[]) => ids.map((id) => ({ id }));
const nolar = (d: AzHaberDurumu, ...ids: number[]) => haberNumaralari(haberIlerlet(d, az(...ids)));

test("numara: aynı liste, sırası değişen liste ve düzelen ürün aynı haber; katılan ürün yeni haber", () => {
  const ilk = haberIlerlet(YOK, az(7, 3));
  assert.deepEqual(haberNumaralari(ilk), [1], "birlikte azalanlar tek numara");
  assert.deepEqual(nolar(ilk, 3, 7, 7), [1]);
  assert.deepEqual(nolar(ilk, 3), [1], "biri düzeldi: yeni haber yok");
  assert.deepEqual(nolar(ilk, 3, 7, 9), [2, 1]);
  assert.deepEqual(nolar(YOK), []);
});

test("numara: araya giren ürün gelip gidince değişmeyen ürünün haberi aynı kalır, okunmuş ve gitmiş sayılır", () => {
  const a = haberIlerlet(YOK, az(3));
  const ab = haberIlerlet(a, az(3, 8));
  assert.deepEqual(haberNumaralari(ab), [2, 1]);
  const yineA = haberIlerlet(ab, az(3));
  assert.deepEqual(haberNumaralari(yineA), haberNumaralari(a));
  const id = (d: AzHaberDurumu) => haberZilSatiri(magaza({ nolar: haberNumaralari(d) }), "tr").id;
  assert.equal(id(yineA), id(a));
  assert.deepEqual(haberZilSatiri(magaza({ nolar: haberNumaralari(ab) }), "tr").covers, [id(a)], "yeni satırı okuyan eskisini de okudu");
});

test("numara: düzelip yeniden azalan ürün yeniden haberdir; düşen numara başka habere verilmez", () => {
  const ab = haberIlerlet(haberIlerlet(YOK, az(3)), az(3, 8));
  const duzeldi = haberIlerlet(ab, az(3));
  assert.equal(duzeldi.sira, 2);
  assert.deepEqual(nolar(duzeldi, 3, 8), [3, 1]);
  assert.deepEqual(nolar(haberIlerlet(duzeldi, []), 3), [3], "herkes düzeldi: sıra başa dönmez");
});

test("numara: kayıt ilerletilmeden önce ve sonra aynı (önizleme yazmadan da doğru)", () => {
  let d = YOK;
  for (const ids of [[1], [1, 2], [2], [2, 1], [], [5], [5, 1, 2], [5, 1, 2]]) {
    const once = nolar(d, ...ids);
    d = haberIlerlet(d, az(...ids));
    assert.deepEqual(nolar(d, ...ids), once, JSON.stringify(ids));
  }
});

test("numara, kafe: iki sabah arasında dolup yeniden azalan malzeme yeniden haberdir; süren azalma değildir", () => {
  const gun = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
  // Pazartesi (14) sabahı az: son hareket 13'ünün gün sonu, azalma 13'ünde başladı
  const pzt = haberIlerlet(YOK, [{ id: 3, iz: { bas: gun(13), son: `${gun(13)}~`, giren: "a", basaDek: "a" } }]);
  const sali = (iz: { bas: string | null; son: string; giren: string; basaDek: string }) => haberNumaralari(haberIlerlet(pzt, [{ id: 3, iz }]));
  assert.deepEqual(sali({ bas: gun(14), son: `${gun(14)}~`, giren: "b", basaDek: "b" }), [2], "14'ünde mal geldi, akşam yine azaldı");
  assert.deepEqual(sali({ bas: gun(13), son: `${gun(14)}~`, giren: "a", basaDek: "a" }), [1], "azalma sürüyor");
  assert.deepEqual(sali({ bas: gun(13), son: `${gun(14)}~`, giren: "b", basaDek: "a" }), [1], "giriş yetmedi");
  assert.deepEqual(sali({ bas: gun(14), son: `${gun(14)}~`, giren: "a", basaDek: "a" }), [1], "giriş yok: online satışın payı günlere yeniden bölündü");
  assert.deepEqual(sali({ bas: null, son: `${gun(14)}~`, giren: "b", basaDek: "b" }), [1], "dönemin başından beri az");
  // Aynı gün: sabahki söyleyişten sonra gelen mal öğlen bitti
  const oglen = haberIlerlet(YOK, [{ id: 3, iz: { bas: gun(14), son: gun(14), giren: "a", basaDek: "a" } }]);
  assert.deepEqual(haberNumaralari(haberIlerlet(oglen, [{ id: 3, iz: { bas: gun(14), son: gun(14), giren: "b", basaDek: "b" } }])), [2]);
  assert.deepEqual(haberNumaralari(haberIlerlet(oglen, [{ id: 3, iz: { bas: gun(14), son: gun(14), giren: "a", basaDek: "a" } }])), [1]);
});

/** Defterin hareketi: gün, miktar; ref girişin kimliği */
const hareket = (gun: number, qty: number, ref = `x:${gun}`): LedgerMove => ({ date: `2026-12-${String(gun).padStart(2, "0")}`, kind: qty > 0 ? "giris" : "satis", qty, ref, value: 0, shortQty: 0 });
/** Eşiği 1.000 olan malzeme, sırayla görüldüğü günlerde: her görüşte haberin numaraları */
const gorusler = (...sira: [bugun: number, ...LedgerMove[]][]) => {
  let d = YOK;
  return sira.map(([bugun, ...moves]) => haberNumaralari((d = haberIlerlet(d, [{ id: 3, iz: azalmaIzi(moves, 1000, `2026-12-${bugun}`) }]))));
};

test("numara, kafe: eşiğin üstüne çıkarmayan giriş, gün kapanmadan görülmüş azalmayı da yeniden haber yapmaz", () => {
  const azaldi = [hareket(1, 1500), hareket(13, -800)];
  // 13'ünün gecesi görüldü (gün açık); 14'ünde az mal geldi, 15'inde yetecek kadar geldi ve o akşam yine azaldı
  const azGeldi = [...azaldi, hareket(14, 200)];
  assert.deepEqual(gorusler([13, ...azaldi], [14, ...azGeldi], [15, ...azGeldi, hareket(14, -100)]), [[1], [1], [1]]);
  assert.deepEqual(gorusler([13, ...azaldi], [15, ...azGeldi, hareket(15, 5000), hareket(15, -4950)]), [[1], [2]], "gerçek düzelme yeni haberdir");
  assert.deepEqual(gorusler([13, ...azaldi], [14, ...azaldi, hareket(14, 5000), hareket(14, -4900)], [15, ...azaldi, hareket(14, 5000), hareket(14, -4900), hareket(15, 100)]), [[1], [2], [2]]);
  // Aynı gün: görüldükten sonra mal geldi, akşam yine azaldı
  assert.deepEqual(gorusler([13, ...azaldi], [13, hareket(1, 1500), hareket(13, 5000, "x:b"), hareket(13, -5700)]), [[1], [2]]);
});

test("numara, kafe: bilinen giriş, azalmanın başı oynayınca (online satış günlere yeniden bölünür) yeni giriş sayılmaz", () => {
  // Azalma 13'ünde başlamış görünüyordu, 14'ündeki giriş yetmedi; yeniden bölünen satışla azalma 15'inde başlar
  const once = [hareket(1, 1500), hareket(13, -800), hareket(14, 200)];
  assert.deepEqual(gorusler([14, ...once], [15, hareket(1, 1500), hareket(13, -400), hareket(14, 200), hareket(15, -600)]), [[1], [1]]);
});

test("saklanan kayıt: bozuk ya da yok ise boş; okunan kayıt aynen döner; saklanan haber 10 dakika geçerli, az sonra başlamış okumanınki de", () => {
  for (const raw of [null, undefined, 3, "x", [], {}, { sira: -1, azlar: [] }, { sira: 1, azlar: "1" }]) assert.deepEqual(haberDurumuOku(raw), { sira: 0, azlar: [] }, JSON.stringify(raw));
  assert.deepEqual(haberDurumuOku({ sira: 2, azlar: [3, null, { id: 4 }, { id: 5, no: 2 }], haber: 1 }), { sira: 2, azlar: [{ id: 5, no: 2 }] });
  const an = "2026-12-14T05:00:00.000Z";
  const d: AzHaberDurumu = { ...haberIlerlet(YOK, [{ id: 4, iz: { bas: null, son: "2026-12-13~", giren: "a", basaDek: "" } }, { id: 2 }]), haber: { an, adlar: ["Örnek süt"], yas: null } };
  assert.deepEqual(haberDurumuOku(JSON.parse(JSON.stringify(d))), d);
  const sonra = (ms: number) => haberTaze(d, new Date(Date.parse(an) + ms));
  assert.deepEqual([sonra(0), sonra(HABER_TAZE_MS - 1), sonra(HABER_TAZE_MS), sonra(-1), haberTaze(YOK, new Date(an))], [true, true, false, true, false]);
  assert.equal(sonra(-HABER_TAZE_MS), false, "saati ileride kalmış kayıt kullanılmaz");
});

test("zil satırı, mağaza: iki dilde tek satır, adlar, özetin anı şubenin saatiyle, bağlantı şubesiyle", () => {
  assert.deepEqual(haberZilSatiri(magaza(), "en"), {
    id: "az-kalan-ornek-magaza-2",
    kind: "warning",
    title: "2 items are running low · Sample Store",
    body: "Sample Towel, Sample Curtain. As of the till’s summary of 14 Dec, 21:05.",
    timeLabel: "14 Dec, 21:05",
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

test("zil satırı: gövde iki satırda kesilir, rakamın yaşı satırın köşesinde hep görünür", () => {
  const sade = (r: { timeLabel: string }) => r.timeLabel.replaceAll("\u00a0", " ");
  const uzun = ["Örnek uzun adlı birinci ürün", "Örnek uzun adlı ikinci ürün", "Örnek uzun adlı üçüncü ürün"];
  assert.deepEqual([magaza({ adlar: uzun, sayi: 9 }), defter({ adlar: uzun, sayi: 9 }), defter({ yas: null })].map((h) => sade(haberZilSatiri(h, "tr"))), ["14 Ara 21:05", "14 Aralık", "gün sonu yok"]);
  assert.deepEqual([magaza(), defter(), defter({ yas: null })].map((h) => sade(haberZilSatiri(h, "en"))), ["14 Dec, 21:05", "14 December", "no day-end yet"]);
  // Köşe dardır: kısa kalır, bozuk an boş
  for (const h of [magaza(), defter(), defter({ yas: null })]) for (const dil of ["tr", "en"] as const) assert.ok(haberZilSatiri(h, dil).timeLabel.length <= 16);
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
  assert.equal("href" in tek.lines[0], false, "tek şubede satırın ayrı bağlantısı yok");
  // Birden çok şubede her satır kendi şubesinin ekranına; kutunun bağlantısı (ve düğme) ilk şubenin, adıyla
  const iki = haberKutusu([magaza(), magaza({ subeId: "ikinci", subeAdi: "Second Store" })], "en")!;
  assert.deepEqual([iki.subjectPart, iki.href, iki.link], ["Stock is running low in 2 branches", "/panel/magaza/stok?durum=az&sube=ornek-magaza", "Sample Store: Open in Stock summary"]);
  assert.deepEqual(iki.lines.map((l) => [l.href, l.link]), [
    ["/panel/magaza/stok?durum=az&sube=ornek-magaza", "Open in Stock summary"],
    ["/panel/magaza/stok?durum=az&sube=ikinci", "Open in Stock summary"],
  ]);
  const karisik = haberKutusu([defter(), magaza()], "tr")!;
  assert.deepEqual([karisik.href, karisik.link], ["/panel/sayim/eldeki?sube=ornek-kafe", "Örnek Kafe: Eldeki stok'ta aç"]);
  assert.deepEqual(karisik.lines.map((l) => [l.strong, l.href, l.link]), [
    ["Örnek Kafe · 1 malzeme azaldı ya da bitti", "/panel/sayim/eldeki?sube=ornek-kafe", "Eldeki stok'ta aç"],
    ["Sample Store · 2 ürün az kaldı", "/panel/magaza/stok?durum=az&sube=ornek-magaza", "Stok özeti'nde aç"],
  ]);
});

test("sabah e-postası, gövde: haber konuya, başlığa, düğmeye ve metne girer; kutu yokken e-posta bayt bayt aynı", async () => {
  const { renderDigest } = await import("../src/server/notify/digest-template");
  const m = renderDigest([], "2026-12-15", null, null, null, { azKalan: haberKutusu([magaza()], "tr") });
  assert.equal(m.subject, "Sabah özeti: Sample Store: 2 ürün az kaldı");
  assert.match(m.html, /Azalan ürünler/);
  assert.match(m.html, /\/panel\/magaza\/stok\?durum=az&(amp;)?sube=ornek-magaza/);
  assert.match(m.text, /Sample Store · 2 ürün az kaldı/);
  assert.match(m.text, /Kasanın 14 Ara 21:05 özetine göre/);
  // Kafe ve mağaza aynı e-postada: iki satırın da kendi bağlantısı, "Bugün" değil
  const k = renderDigest([], "2026-12-15", null, null, null, { azKalan: haberKutusu([defter(), magaza()], "tr") });
  for (const yol of [/\/panel\/sayim\/eldeki\?sube=ornek-kafe/, /\/panel\/magaza\/stok\?durum=az&(amp;)?sube=ornek-magaza/]) for (const g of [k.html, k.text]) assert.match(g, yol);
  assert.doesNotMatch(`${k.html} ${k.text}`, /\/panel\/bugun/);
  assert.match(k.text, /\n {2}Stok özeti'nde aç: \S+\/panel\/magaza\/stok/);
  assert.deepEqual(renderDigest([], "2026-12-15", null, null, null, { azKalan: null }), renderDigest([], "2026-12-15", null, null, null));
});

test("günlük anahtarı şubeyi ve numarayı taşır; az kalan bağlantısı Stok özeti'nin süzgecinin adresi", () => {
  assert.deepEqual(haberGunlukAnahtarlari(magaza({ nolar: [5, 2] })), ["azkalan:ornek-magaza:5", "azkalan:ornek-magaza:2"]);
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
