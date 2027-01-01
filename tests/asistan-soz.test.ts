// Kişinin o anki sözü (docs/ASISTAN-ISLEMLER.md § 1.3a), veritabanısız: açık bir istek mi, başka bir kaydı da gösterebilir mi,
// karttaki gün, tutar ve süre sözde geçiyor mu.
// Çalıştırma: npx tsx --test tests/asistan-soz.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { degerleriSoyledi, type KartDegerleri } from "../src/lib/assistant/soz-deger";
import { adsizSoz, istekDegil, sozuCoz } from "../src/lib/assistant/soz-istek";

const istek = (ad: string, soz: string, x: { gunlu?: boolean; en?: boolean; icerik?: string[] } = {}) => !istekDegil(sozuCoz(soz, [ad], x.icerik), { gunlu: x.gunlu === true, ingilizce: x.en === true, kapatir: !x.gunlu });

test("olağan istek sordurmaz", () => {
  for (const soz of ["latte bitti", "latte kalmadı", "latte yok", "latteyi kapat", "latteyi tükendi yap", "bugün latte yok kapat", "artık latte yok", "latteyi satışa aç", "latte geldi satışa aç", "latteyi açabilirsin", "latteyi satmayın", "latteyi kapatsana", "latteyi kapatalım", "latte tükenmiş", "latteyi kapatmak istiyorum", "latteyi menüden kaldır", "latteyi kapatır mısın?", "latteyi kapatabilir misin"]) {
    assert.equal(istek("Latte", soz), true, soz);
  }
  for (const soz of ["latte sold out", "we're out of latte", "can you close latte?", "latte is out", "please mark latte as sold out", "no latte left", "stop selling latte"]) assert.equal(istek("Latte", soz, { en: true }), true, soz);
  for (const soz of ["kirayı yarın hatırlat", "kirayı bir hafta ertele", "kira için hatırlatma ekle", "kira hatırlatmasını ertele", "kirayı ertelesene"]) assert.equal(istek("Kira", soz, { gunlu: true }), true, soz);
});

test("ürün adındaki ek olumsuz ya da koşul sayılmaz", () => {
  for (const [ad, soz] of [["Dondurma", "dondurma bitti"], ["Sarma", "sarmayı kapat"], ["Elma Suyu", "elma suyu kalmadı"], ["Pizza", "pizza yok"], ["Salsa Sos", "salsa sos bitti"], ["Açma", "açma bitti"], ["Latte", "dondurma da bitti latte de"]]) assert.equal(istek(ad, soz), true, soz);
});

test("soru, olumsuz, koşul, geçmiş ve ileri zaman istek değildir", () => {
  for (const soz of [
    "latteyi kapatma", "latteyi kapatmayın", "latte bitmedi daha var", "latte var", "latte tükendi mi?", "latte tükendi mi", "latte bittimi", "latte bitti değil mi", "latteyi kapatsam ne olur", "latteyi kapatsak mı",
    "yarın süt gelmezse latteyi kapatırız", "latte biterse kapat", "latte bitince kapat", "latte bitiyor", "dün latteyi kapatmıştık", "latteyi kapattık", "latteyi kapatacağız", "latteyi kapatıyoruz",
    "latteyi akşam 8'de kapat", "latteyi 8'de kapat", "latteyi yarın kapat", "latte zaten kapalı", "latteyi açma", "latte neden kapalı", "latte kaldı", "latteyi kapatmaya gerek yok",
  ]) assert.equal(istek("Latte", soz), false, soz);
  for (const soz of ["is latte sold out", "don't close latte", "do not close latte", "latte is not sold out", "if latte runs out close it", "close latte tomorrow", "did latte sell out?", "latte was closed", "should we close latte"]) assert.equal(istek("Latte", soz, { en: true }), false, soz);
  for (const soz of ["kirayı hatırlatma", "kirayı ertelemeyelim", "kirayı ertelesek mi", "kirayı ertelemiştik"]) assert.equal(istek("Kira", soz, { gunlu: true }), false, soz);
});

test("kartın yazacağı metin cümleden çıkar: nottaki soru ya da koşul kişinin sözü değildir", () => {
  const not = "Yarın süt gelmezse ne yapalım? sorulacak";
  assert.equal(istek("Aralık", `aralık notuna ${not} yaz`, { gunlu: false, icerik: [not] }), true);
  assert.equal(istek("Aralık", `aralık notuna ${not} yaz`), false);
});

const GUN = { bugun: "2027-01-01", gece: false }; // Cuma
const soyledi = (ad: string, soz: string, k: KartDegerleri, b = GUN) => degerleriSoyledi(adsizSoz(sozuCoz(soz, [ad], k.metinler)), k, b);
const ekle = (x: Partial<KartDegerleri>): KartDegerleri => ({ tekrar: "none", once: { gun: 3, varsayilan: 3 }, ...x });

test("tutar ve gün: yazım biçimleri", () => {
  for (const soz of ["15 ocakta 12500 lira kira hatırlat", "kira 12.500 tl 15.01.2027", "kira 12 bin 500, 15 ocak", "kira on iki bin beş yüz lira ayın 15'inde", "kira onikibin beşyüz lira 15/01", "kira 12,500 ₺ 15/01", "kira 12.5k ayın on beşinde", "15 Ocak Cuma 12500'lük kira", "2 hafta sonra 12500 kira"]) {
    assert.equal(soyledi("Kira", soz, ekle({ sayi: 12_500, gun: "2027-01-15" })), true, soz);
  }
  assert.equal(soyledi("Kira", "kira 12.500,50 lira 15 ocakta", ekle({ sayi: 12_500.5, gun: "2027-01-15" })), true);
  assert.equal(soyledi("V60", "v60 için 15 ocakta hatırlat", ekle({ gun: "2027-01-15" })), true, "addaki rakam sayı değildir");
  for (const [soz, gun] of [["yarın kirayı hatırlat", "2027-01-02"], ["öbür gün kirayı hatırlat", "2027-01-03"], ["pazartesi kirayı hatırlat", "2027-01-04"], ["haftaya cuma kirayı hatırlat", "2027-01-08"], ["ay sonunda kirayı hatırlat", "2027-01-31"], ["3 gün sonra kirayı hatırlat", "2027-01-04"], ["remind rent on january 15th", "2027-01-15"], ["remind rent tomorrow", "2027-01-02"]]) assert.equal(soyledi("Kira", soz, ekle({ gun })), true, soz);
});

test("tekrar, süre ve kaç gün önce", () => {
  assert.equal(soyledi("Kira", "her ayın 10'unda kirayı hatırlat", ekle({ gun: "2027-01-10", tekrar: "monthly" })), true);
  assert.equal(soyledi("Kira", "her ayın 10'unda kirayı hatırlat", ekle({ gun: "2027-01-10" })), false, "tekrar atlandı");
  assert.equal(soyledi("Kira", "ayın 10'unda kirayı hatırlat", ekle({ gun: "2027-01-10", tekrar: "monthly" })), false, "tekrar uyduruldu");
  assert.equal(soyledi("Kira", "her pazartesi kirayı hatırlat", ekle({ gun: "2027-01-04", tekrar: "weekly" })), true);
  assert.equal(soyledi("Kira", "3 ayda bir kirayı hatırlat ilki 15 ocak", ekle({ gun: "2027-01-15", tekrar: "quarterly" })), true);
  assert.equal(soyledi("Kira", "15 ocakta kirayı hatırlat 5 gün önceden", ekle({ gun: "2027-01-15", once: { gun: 5, varsayilan: 3 } })), true);
  assert.equal(soyledi("Kira", "15 ocakta kirayı hatırlat 5 gün önceden", ekle({ gun: "2027-01-15" })), false);
  assert.equal(soyledi("Kira", "15 ocakta kirayı hatırlat", ekle({ gun: "2027-01-15", once: { gun: 10, varsayilan: 3 } })), false);
  for (const soz of ["kirayı bir hafta ertele", "kirayı 1 hafta ertele", "kirayı bi hafta ertele", "ocak kirasını bir hafta daha ertele", "postpone rent by a week"]) assert.equal(soyledi("Kira", soz, { sure: "hafta" }), true, soz);
  // "haftaya": kaydın günü bu haftadaysa bir hafta ileri; daha ilerideyse iki okunur, bilinmiyorsa tutmaz
  for (const [simdikiGun, tutar] of [["2027-01-03", true], ["2026-12-20", true], ["2027-01-04", false], [undefined, false]] as const) assert.equal(soyledi("Kira", "kirayı haftaya ertele", { sure: "hafta", simdikiGun }), tutar, String(simdikiGun));
  for (const soz of ["kirayı ertele", "kirayı iki hafta ertele", "kirayı bir ay ertele", "kirayı 20 ocağa ertele", "kirayı 3 gün ertele"]) assert.equal(soyledi("Kira", soz, { sure: "hafta" }), false, soz);
});

test("söylenmeyen, karta uymayan ya da kesin olmayan değer tutmaz", () => {
  for (const soz of ["15 ocakta kirayı hatırlat", "kirayı hatırlat 12500", "15 ocakta 1250 lira kira", "kira 15 ocak 12 500"]) assert.equal(soyledi("Kira", soz, ekle({ sayi: 12_500, gun: "2027-01-15" })), false, soz);
  for (const soz of ["kirayı hatırlat", "15 ocakta 12.500 kira hatırlat", "kirayı 15 şubatta hatırlat", "kirayı 15 ocakta saat 10'da hatırlat", "gelecek ay kirayı hatırlat", "15 ocakta ya da 20 ocakta kirayı hatırlat"]) assert.equal(soyledi("Kira", soz, ekle({ gun: "2027-01-15" })), false, soz);
  assert.equal(soyledi("Kira", "cuma kirayı hatırlat", ekle({ gun: "2027-01-08" })), false, "bugün de cuma");
  assert.equal(soyledi("Kira", "yarın kirayı hatırlat", ekle({ gun: "2027-01-02" }), { ...GUN, gece: true }), false, "gece yarısından sonra yarın iki gün olabilir");
});

test("kaydın bilinen günü ve tutarı sözde geçebilir", () => {
  const k: KartDegerleri = { gun: "2027-01-20", bilinenSayilar: [1250.5], bilinenGunler: ["2026-12-12"] };
  assert.equal(soyledi("Metro", "metronun 12 aralık tarihli 1.250,50 liralık faturasının vadesini 20 ocak yap", k), true);
  assert.equal(soyledi("Metro", "metronun 13 aralık tarihli faturasının vadesini 20 ocak yap", k), false);
  assert.equal(soyledi("Metro", "metronun 900 liralık faturasının vadesini 20 ocak yap", k), false);
});
