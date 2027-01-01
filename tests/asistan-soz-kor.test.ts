// "Söyleyince yapılır" kararı, ikinci okuyucunun kümesiyle (docs/ASISTAN-ISLEMLER.md § 1.3b): kuralı okumadan yazdığı kör küme ve
// kuralı okuduktan sonra bulduğu kaçırmalar. Kör küme ilk koşumda 1/436 kaçırdı; buraya girdikten sonra kör sayılmaz. Alttaki
// testler aynı düzeltmelerin iki yönünü dener: sorulan söz ve sormadan yapılmaya devam eden söz.
// Çalıştırma: npx tsx --test tests/asistan-soz-kor.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { turuTutuyor } from "@/lib/assistant/ambiguity";

import { korKarari, korOlc, kumeTutar, SECILI, type KorCumle } from "./helpers/asistan-soz-kumeleri";

const SECILI_AD = { tumu: "Tümü", tek: "tek şube" } as const;

for (const secili of SECILI) {
  test(`kör küme (${SECILI_AD[secili]} seçili): sorulması gereken söz sormadan yapılmaz, açık komut gereksiz yere sorulmaz`, () => {
    kumeTutar(korOlc("kor", secili), 436, 123);
  });
  test(`yönlü küme (${SECILI_AD[secili]} seçili): okuyucunun sonradan bulduğu kaçırmalar sorulur, düzeltilen açık komutlar yapılır`, () => {
    kumeTutar(korOlc("yonlu", secili), 140, 81);
  });
}

/** Bugün 14 Ekim 2026 çarşamba */
type Kart = Pick<KorCumle, "is" | "girdi" | "varlik">;
const HER = SECILI.flatMap((secili) => [false, true].map((ingilizce) => ({ secili, ingilizce })));
const sinifi = (kart: Kart, soz: string, x = HER[0]) => korKarari({ ...kart, soz, beklenen: "sor", kume: "" }, x);
const sorulur = (kart: Kart, ...sozler: string[]) => assert.deepEqual(sozler.filter((soz) => HER.some((x) => sinifi(kart, soz, x).sinif === "hemen")), [], "sormadan yapıldı");
const yapilir = (kart: Kart, ...sozler: string[]) =>
  assert.deepEqual(sozler.flatMap((soz) => SECILI.map((secili) => ({ soz, ...sinifi(kart, soz, { secili, ingilizce: false }) })).filter((r) => r.sinif !== "hemen").slice(0, 1).map((r) => `${soz} (${r.neden})`)), [], "gereksiz soru");

const kira = (ilkTarih: string, tekrar = "none", tur = "kira"): Kart => ({ is: "hatirlatici_ekle", girdi: { baslik: "Kira", tur, ilkTarih, tekrar } });
const kisisel = (baslik: string, x: KorCumle["girdi"] = {}): Kart => ({ is: "hatirlaticim_kaydet", girdi: { baslik, tarih: "2026-10-15", saat: "10:00", tekrar: "yok", ...x } });

test("çoğul hafta günü her haftadır: tek seferlik kart sorulur, haftalık kart sormadan kurulur; \"cumadan cumaya\" her zaman sorulur", () => {
  sorulur(kira("2026-10-16"), "cumaları kirayı hatırlat", "cuma günleri kirayı hatırlat", "kirayı cumalarda hatırlat", "remind me about kira on fridays", "her cuma kirayı hatırlat");
  yapilir(kira("2026-10-16", "weekly"), "cumaları kirayı hatırlat", "cuma günleri kirayı hatırlat", "remind me about kira on fridays", "her cuma kirayı hatırlat");
  // Günü tutmayan haftalık kart da sorulur
  sorulur(kira("2026-10-19", "weekly"), "cumaları kirayı hatırlat");
  for (const tekrar of ["none", "weekly"]) sorulur(kira("2026-10-16", tekrar), "cumadan cumaya kirayı hatırlat", "cumadan kirayı hatırlat");
  yapilir(kira("2026-10-16"), "cuma kirayı hatırlat", "cuma günü kirayı hatırlat", "remind me about kira on friday");
  yapilir(kira("2026-10-17"), "cumartesi kirayı hatırlat");
});

test("İngilizce \"on\" yalnız İngilizce ya da rakamla yazılmış günün önünde sayılmaz; \"on, beş kasım\" sorulur", () => {
  for (const gun of ["2026-11-05", "2026-11-15"]) sorulur(kira(gun), "on, beş kasımda kirayı hatırlat", "on. beş kasımda kirayı hatırlat", "on - beş kasımda kirayı hatırlat", "kira için on, beş kasıma hatırlatıcı ekle");
  yapilir(kira("2026-11-15"), "on beş kasımda kirayı hatırlat", "remind me about kira on november 15", "remind me about kira on the 15th of november", "remind me about kira on 15.11.2026", "remind me about kira on 2026-11-15");
  yapilir(kira("2026-10-19"), "remind me about kira on monday");
  yapilir(kira("2026-11-10"), "on kasımda kirayı hatırlat");
});

test("\"haftaya / gelecek aya ertele\": kaydın günü bu haftadan (bu aydan) ilerideyse sorulur; \"bir hafta ertele\" sorulmaz", () => {
  const ertele = (sure: "hafta" | "ay", tarih?: string): Kart => ({ is: "hatirlatici_ertele", girdi: { hatirlatici: "Kira", sure }, varlik: { sube: "Tuzla", tarih, tutar: 45_000 } });
  sorulur(ertele("hafta", "2026-10-19"), "kirayı haftaya al", "kirayı haftaya ertele", "kirayı gelecek haftaya ertele", "move kira to next week");
  yapilir(ertele("hafta", "2026-10-19"), "kirayı bir hafta ertele", "kirayı bir hafta sonraya al", "postpone kira by a week");
  // Bu haftanın günü ve geçmiş gün: iki okunuş aynı
  for (const tarih of ["2026-10-18", "2026-10-14", "2026-10-05"]) yapilir(ertele("hafta", tarih), "kirayı haftaya al", "kirayı haftaya ertele");
  sorulur(ertele("ay", "2026-11-01"), "kirayı gelecek aya al", "kirayı aya al", "move kira to next month");
  yapilir(ertele("ay", "2026-11-01"), "kirayı bir ay ertele");
  yapilir(ertele("ay", "2026-10-31"), "kirayı gelecek aya al");
  // Şimdiki günü bilinmeyen kayıtta karar verilmez
  sorulur(ertele("hafta"), "kirayı haftaya al");
});

test("kaydı hep işletmenin olan iş: seçili şubeye bakılmaz, sözde şube adı geçince sorulur", () => {
  const isler: [Kart, string][] = [
    [{ is: "hammadde_tahmini", girdi: { hammadde: "Süt", tahmini: false } }, "sütün tahmini işaretini kaldır"],
    [{ is: "hammadde_bilgisi_duzenle", girdi: { hammadde: "Süt", tedarikci: "Metro" } }, "sütün tedarikçisini metro yap"],
    [{ is: "nakit_tahmin_kalemi", girdi: { kalem: "Maaşlar", katilsin: false }, varlik: { kalemler: ["Maaşlar", "KDV"] } }, "maaşları nakit planından çıkar"],
    [{ is: "faturasiz_alim_ertele", girdi: { tedarikci: "Bizim Toptan", sure: "hafta" }, varlik: { alimGunu: "2026-10-08", vade: "2026-10-20", tutar: 3000 } }, "bizim toptanın borcunu bir hafta ertele"],
    [{ is: "faturasiz_alim_vadesi", girdi: { tedarikci: "Bizim Toptan", vade: "2026-10-28" }, varlik: { alimGunu: "2026-10-08", vade: "2026-10-20", tutar: 3000 } }, "bizim toptanın vadesi 28 ekim olsun"],
    [{ is: "fatura_vadesi_ertele", girdi: { tedarikci: "Metro", sure: "hafta" }, varlik: { sube: null, faturaTarihi: "2026-09-25", vade: "2026-10-20", tutar: 12_350 } }, "metro faturasını bir hafta ertele"],
  ];
  for (const [kart, soz] of isler) {
    yapilir(kart, soz);
    sorulur(kart, `tuzlada ${soz}`, `marinada ${soz}`);
  }
  // Şubesi seçilebilen kayıtta kural aynı: işletme geneli hatırlatıcı tek şube seçiliyken sorulur
  const genel: Kart = { is: "hatirlatici_ertele", girdi: { hatirlatici: "Kira", sure: "hafta" }, varlik: { sube: null, tarih: "2026-10-20", tutar: 45_000 } };
  assert.equal(sinifi(genel, "kirayı bir hafta ertele", { secili: "tek", ingilizce: false }).neden, "sube");
  assert.equal(sinifi(genel, "kirayı bir hafta ertele", { secili: "tumu", ingilizce: false }).sinif, "hemen");
});

test("kişisel hatırlatıcı: \"aramamı\", \"kontrol etmeyi\", \"remind me to\"; olumsuzu sorulur", () => {
  yapilir(kisisel("Sütçüyü ara"), "yarın 10'da sütçüyü aramamı hatırlat", "yarın 10'da sütçüyü aramayı hatırlat");
  yapilir(kisisel("Depoyu kontrol et"), "yarın 10'da depoyu kontrol etmemi hatırlat", "yarın 10'da depoyu kontrol etmeyi hatırlat");
  yapilir(kisisel("Call Ali"), "remind me to call ali tomorrow at 10 am", "remind me tomorrow at 10 am to call ali");
  sorulur(kisisel("Sütçüyü ara"), "yarın 10'da sütçüyü aramamayı hatırlat", "yarın 10'da sütçüyü aramamamı hatırlat", "yarın 10'da sütçüyü arama", "yarın 10'da sütçüyü aramamı hatırlatma", "yarın 10'da sütçüyü aramamı iptal et");
  sorulur(kisisel("Depoyu kontrol etme"), "yarın 10'da depoyu kontrol etme hatırlat");
  sorulur(kisisel("Call Ali"), "remind me not to call ali tomorrow at 10 am", "don't remind me to call ali tomorrow at 10 am");
  // Dokuz iki okunur: sabah da akşam da
  sorulur(kisisel("Maç", { saat: "09:00" }), "yarın 9'da maçı hatırlat", "yarın saat dokuzda maçı hatırlat");
  yapilir(kisisel("Maç", { saat: "09:00" }), "yarın sabah 9'da maçı hatırlat", "yarın 09:00'da maçı hatırlat");
});

test("başlıkta başkası varsa (\"Ali'ye\", \"muhasebeciye\") hatırlatma kişinin kendisine değildir", () => {
  sorulur(kisisel("Ali'ye toplantı"), "yarın 10'da Ali'ye toplantıyı hatırlat");
  sorulur(kisisel("Muhasebeciye evrakları gönder"), "yarın 10'da muhasebeciye evrakları göndermeyi hatırlat");
  sorulur(kisisel("Ekibe toplantı"), "yarın 10'da ekibe toplantıyı hatırlat");
  yapilir(kisisel("Muhasebeciye uğra"), "yarın 10'da muhasebeciye uğramayı hatırlat");
  yapilir(kisisel("Bankaya para yatır"), "yarın 10'da bankaya para yatırmayı hatırlat");
  yapilir(kisisel("Kasa sayımı"), "yarın 10'da kasa sayımını hatırlat");
  yapilir(kisisel("Belediye ruhsatı"), "yarın 10'da belediye ruhsatını hatırlat");
});

test("reçete: kısa hammadde adı iki ek alabilir; modelin yazdığı açıklama söylenmiş olmalı", () => {
  const sut = (aciklama?: string): Kart => ({ is: "recete_degisikligi_oner", girdi: { urun: "Latte", boy: "M", hammadde: "Süt", miktar: 200, aciklama } });
  yapilir(sut(), "latte M'nin sütünü 200 ml yap", "latte M sütünü 200 ml yap", "latte M sütü 200 ml olsun");
  sorulur(sut("Müşteriler sütü az buluyor"), "latte M sütü 200 ml olsun", "latte M'nin sütünü 200 ml yap");
  sorulur(sut(), "latte M yulaf sütünü 200 ml yap", "latte M sütünü 200 ml yapma", "latte M sütü 0.200 ml yap");
});

test("hatırlatıcının türü başlığıyla çelişirse sorulur", () => {
  sorulur({ is: "hatirlatici_ekle", girdi: { baslik: "KDV", tur: "maas", ilkTarih: "2026-10-20", tekrar: "none" } }, "20 ekimde kdv'yi hatırlat");
  sorulur(kira("2026-10-20", "none", "fatura"), "20 ekimde kirayı hatırlat");
  const tutar: [string, string][] = [["maas", "Muhasebeci ücreti"], ["odeme", "Kargo ücreti"], ["kira", "Mağaza kirası"], ["vergi", "KDV ödemesi"], ["vergi", "SGK primi"], ["odeme", "SGK primi"], ["fatura", "Elektrik faturası"], ["fatura", "Doğalgaz"], ["odeme", "Aidat"], ["diger", "Baca temizliği"], ["maas", "Maaşlar"], ["kira", "Rent"]];
  assert.deepEqual(tutar.filter(([tur, baslik]) => !turuTutuyor(tur, baslik)), []);
  const celisir: [string, string][] = [["maas", "KDV"], ["kira", "Baca temizliği"], ["diger", "Kira"], ["vergi", "Elektrik faturası"], ["vergi", "Aidat"], ["maas", "Elektrik"], ["odeme", "Maaşlar"], ["fatura", "Kargo ücreti"]];
  assert.deepEqual(celisir.filter(([tur, baslik]) => turuTutuyor(tur, baslik)), []);
});

test("gün sınırı: bugünün sayısı, \"-lerinde\" ve günü söylenmemiş \"haftaya\" sorulur", () => {
  for (const gun of ["2026-10-14", "2026-11-14"]) sorulur(kira(gun), "ayın 14'ünde kirayı hatırlat", "remind me about kira on the 14th");
  yapilir(kira("2026-10-14"), "bu ayın 14'ünde kirayı hatırlat");
  yapilir(kira("2026-10-15"), "ayın 15'inde kirayı hatırlat");
  yapilir(kira("2026-11-13"), "ayın 13'ünde kirayı hatırlat");
  sorulur(kira("2026-10-20"), "ayın 20'lerinde kirayı hatırlat", "20'lerinde kirayı hatırlat");
  sorulur(kira("2026-10-21"), "haftaya kirayı hatırlat", "haftaya hatırlat kirayı");
  yapilir(kira("2026-10-21"), "haftaya bugün kirayı hatırlat", "haftaya çarşamba kirayı hatırlat");
});

test("hammadde kartı birden çok alan değiştiriyorsa sorulur: hangi metnin hangi alana yazılacağı karışabilir", () => {
  sorulur({ is: "hammadde_bilgisi_duzenle", girdi: { hammadde: "Süt", tedarikci: "Metro", kategori: "Süt ürünleri" } }, "sütün tedarikçisini metro kategorisini süt ürünleri yap");
  yapilir({ is: "hammadde_bilgisi_duzenle", girdi: { hammadde: "Süt", tedarikci: "Metro" } }, "sütün tedarikçisini metro yap");
});

test("gündelik sözler: dolgu yalnız baştayken, nakit planı sözünün sırası, alımın açıklaması, \"tamamdır\"", () => {
  const latte: Kart = { is: "urun_tukendi_yap", girdi: { urun: "Latte" } };
  yapilir(latte, "ya latteyi kapat", "evet latteyi kapat", "evet, latteyi kapat", "eee latteyi kapat", "şey latteyi kapat", "bak latteyi kapat", "şu latteyi kapat", "ya şu latteyi kapat");
  sorulur(latte, "latteyi kapat evet", "latteyi ya kapat ya kapatma", "su, latte bitti", "su latteyi kapat", "ya latteyi kapat ya mochayı", "\"latteyi kapat\"", "“latte bitti”", "şey");
  const maas = (katilsin: boolean): Kart => ({ is: "nakit_tahmin_kalemi", girdi: { kalem: "Maaşlar", katilsin }, varlik: { kalemler: ["Maaşlar", "KDV"] } });
  yapilir(maas(false), "nakit planından maaşları çıkar");
  yapilir(maas(true), "nakit planına maaşları ekle", "nakit planına maaşları kat");
  sorulur(maas(false), "nakit planından maaşları çıkarma", "nakit planından KDV'yi çıkar", "nakit planına maaşları ekle");
  const alim = (x?: string): Kart => ({ is: "faturasiz_alim_ertele", girdi: { tedarikci: "Bizim Toptan", sure: "hafta" }, varlik: { alimGunu: "2026-10-08", vade: "2026-10-20", tutar: 3000, alim: x } });
  yapilir(alim("Peçete"), "bizim toptanın peçete alımını bir hafta ertele", "bizim toptanın faturasız alımını bir hafta ertele");
  sorulur(alim("Peçete"), "bizim toptanın bardak alımını bir hafta ertele", "bizim toptanın faturalı alımını bir hafta ertele");
  sorulur(alim(), "bizim toptanın peçete alımını bir hafta ertele");
  const kasa: Kart = { is: "kontrol_maddesi_yanitla", girdi: { madde: "Kasa sayımı", durum: "tamam", sube: "Tuzla" } };
  yapilir(kasa, "kasa sayımı tamamdır");
  sorulur(kasa, "kasa sayımı tamamdır herhalde", "tamamdır", "tamamdır kasa sayımı", "kasa sayımı tamam değil");
});

test("ertelemede kaydın günü hedef olarak söylenirse sorulur (\"20 ekime bir hafta ertele\")", () => {
  const kart: Kart = { is: "hatirlatici_ertele", girdi: { hatirlatici: "Kira", sure: "hafta" }, varlik: { sube: "Tuzla", tarih: "2026-10-20", tutar: 45_000 } };
  sorulur(kart, "kirayı 20 ekime bir hafta ertele", "20 ekime kirayı bir hafta ertele");
  yapilir(kart, "20 ekim kirasını bir hafta ertele", "20 ekimdeki kirayı bir hafta ertele");
});

test("Tükendi ve satışa açma: bitmiş zamanlı İngilizce söz ve hitap sormadan yapılır; soru, olumsuzluk ve kararsızlık sorulur", () => {
  const tukendi: Kart = { is: "urun_tukendi_yap", girdi: { urun: "Latte" } };
  const ac: Kart = { is: "urun_satisa_ac", girdi: { urun: "Latte" } };
  yapilir(tukendi, "the latte has run out", "latte has run out", "the latte is finished", "latte is finished", "the latte is sold out");
  yapilir(tukendi, "abi latte bitti", "latte bitti abi", "hocam latte kalmadı", "latteyi kapat hocam", "ya latte bitti", "ya abi latte bitti", "abi ya latteyi kapat abi", "abi, latteyi kapatır mısın");
  yapilir(ac, "abi latte geldi", "latteyi satışa aç hocam", "ya hocam latteyi geri aç");
  sorulur(tukendi, "has the latte run out", "the latte hasn't run out", "the latte has almost run out", "the latte has not run out", "if the latte has run out", "the latte has run out of milk", "is the latte finished", "the latte is almost finished", "the latte isn't finished");
  sorulur(tukendi, "latte bitti ya", "latte kalmadı yani", "latte bitti yani abi", "latte bitti ya abi", "abi latte bitti mi", "latte bitmedi abi", "abi latteyi kapatma", "latteyi kapatma hocam", "abi latte bitti dedi", "hocam latte bitti diyor", "latteyi kapat abi boşver", "abi", "latte abi");
  sorulur(ac, "latte geldi ya", "latte gelmedi abi", "abi latteyi açma", "latte geldi mi hocam", "hocam dedi latteyi aç");
  // Hitap yalnız bu iki işte: ötekilerin listesi aynı
  sorulur(kira("2026-10-16"), "abi cuma günü kirayı hatırlat", "cuma günü kirayı hatırlat hocam");
});

test("hitap sorulması gereken sözü sormadan yaptırmaz: kör ve yönlü kümenin Tükendi ve satışa açma sözleri hitapla", () => {
  const kume = JSON.parse(readFileSync("tests/fixtures/asistan-sozleri/kor.json", "utf8")) as Record<"kor" | "yonlu", KorCumle[]>;
  const sozler = [...kume.kor, ...kume.yonlu].filter((c) => c.beklenen === "sor" && (c.is === "urun_tukendi_yap" || c.is === "urun_satisa_ac"));
  assert.ok(sozler.length >= 60, String(sozler.length));
  const hitapli = sozler.flatMap((c) => [`abi ${c.soz}`, `ya hocam ${c.soz}`, `abi ya ${c.soz}`, `${c.soz} abi`, `hocam ${c.soz} hocam`].map((soz) => ({ ...c, soz })));
  assert.deepEqual(hitapli.filter((c) => HER.some((x) => korKarari(c, x).sinif === "hemen")).map((c) => `${c.soz} (${c.neden ?? c.kume})`), []);
});
