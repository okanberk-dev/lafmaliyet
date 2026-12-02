// ModPOS (Gafdigi) kasa föyü çekirdeği, veritabanısız (docs/arsiv/MODPOS-API.md; kitapçık docs/arsiv/modpos-kasa-foyu-api.md):
// XML'in okunması ve doğrulanması (src/lib/modpos/foy.ts; kişi adları ve kitapçıkta olmayan alanlar okunur, yarıda
// kesilmiş gövde reddedilir),
// ödeme kodlarının formun alanlarına eşlenmesi ve Z özeti (z.ts), rapor ↔ föy karşılaştırması (compare.ts) ve geçmişin
// saat metinleri (gecmis.ts). ModPOS'la canlı bağlantı (istemci, kota, planlayıcı, durum, betik) 29 Kasım 2026'da
// kaldırıldı (docs/planlar/modpos-kaldirma.md); okuyucu saklanan föylerin biçimi olarak kalır.
// Fikstürler tests/fixtures/modpos/: kitapçığın örneği ve kitapçığın öğe yapısına göre elle yazılmış uç durumlar
// (kafenin verisi değil). Anahtar sahtedir; ağa çıkılmaz.
// Çalıştırma: npx tsx --test tests/modpos-foy.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { modposGapTitle } from "../src/lib/cash-modpos";
import { FOY_MAX_BYTES, isFoyDay, MODPOS_DAYANAK, MODPOS_UYARI, parseKasaFoyu, type FoyOdeme, type KasaFoyu } from "../src/lib/modpos/foy";
import { MODPOS_NO_OPENING, MODPOS_NOT_ENTERED, modposCompare, modposDiffs, modposDiffsLine, modposDiffText, modposNotEntered, modposOpening, type ModposSavedFields } from "../src/lib/modpos/compare";
import { modposDayText, timeText } from "../src/lib/modpos/gecmis";
import {
  finalAfter,
  foyWarnings,
  foyZ,
  isFinalFoy,
  KNOWN_CODES,
  modposBucket,
  modposChannels,
  sheetCanonical,
  sheetPrevious,
  sheetState,
  sheetZ,
  type ModposBucket,
} from "../src/lib/modpos/z";
import { todayTR } from "../src/lib/reminders";

const FIX = join(__dirname, "fixtures", "modpos");
const xml = (name: string) => readFileSync(join(FIX, `${name}.xml`), "utf8");
function foyOf(name: string): KasaFoyu {
  const r = parseKasaFoyu(xml(name));
  assert.ok(r.ok, `${name}: ${JSON.stringify(r)}`);
  return r.foy;
}
/** Bozuk gövdenin alan yolu (föy ya da hata dönerse test düşer) */
function bozuk(body: string, istenen?: string): string {
  const r = parseKasaFoyu(body, istenen);
  assert.ok(!r.ok && "bozuk" in r, JSON.stringify(r).slice(0, 300));
  return r.bozuk;
}
/** dayMonthTR ve money() bölünmez boşluk kullanır */
const plain = (v: string) => v.replace(/[\u00a0\u202f]/g, " ");
const BOOKLET = readFileSync(join(process.cwd(), "docs/arsiv/modpos-kasa-foyu-api.md"), "utf8");
const between = (from: string, to: string) => BOOKLET.slice(BOOKLET.indexOf(from), BOOKLET.indexOf(to));
const codesIn = (text: string) => [...new Set([...text.matchAll(/`([A-Z][A-Z_]+)`/g)].map((m) => m[1]))].sort();

// ---------------------------------------------------------------- foy.ts: XML → föy

describe("parseKasaFoyu: kitapçığın örneği", () => {
  test("örnek yanıtın her alanı panelin biçimine çevrilir (tutarlar sayı, boş öğe null, tekrar eden öğe dizi)", () => {
    const r = parseKasaFoyu(xml("belge-ornegi"), "2026-11-01");
    assert.deepEqual(r, {
      ok: true,
      foy: {
        kasaGunu: "2026-11-01",
        olusturulma: "2026-11-02T11:15:42+03:00",
        kasalar: [
          {
            sube: "Kadıköy Şube",
            kasaAdi: "KASA-1",
            gunNo: 312,
            zNo: "0312",
            durum: "KAPALI",
            otomatikKapandi: false,
            acilis: { zaman: "2026-11-01T09:42:10+03:00", personel: "Ayşe Yılmaz", nakit: 500 },
            kapanis: { zaman: "2026-11-02T00:58:03+03:00", personel: "Mehmet Kaya", nakit: 7820 },
            satis: { ciro: 28450.5, ciroDisi: 145, adisyonSayisi: 214, kisiSayisi: 301, bahsis: 120 },
            odemeler: [
              { yontem: "Nakit", kod: "NAKIT", ciroyaDahil: true, satis: 8210, cariTahsilat: 0, sistem: 8210, defter: 8190, fark: -20, kirilim: [] },
              {
                yontem: "Kredi Kartı",
                kod: "KREDI_KARTI",
                ciroyaDahil: true,
                satis: 16120.5,
                cariTahsilat: 1500,
                sistem: 17620.5,
                defter: 17620.5,
                fark: 0,
                kirilim: [
                  { ad: "Garanti BBVA", tutar: 9800 },
                  { ad: "Akbank", tutar: 6320.5 },
                ],
              },
              { yontem: "İkram", kod: "IKRAM", ciroyaDahil: false, satis: 145, cariTahsilat: 0, sistem: 145, defter: null, fark: null, kirilim: [] },
            ],
            defterGirildi: true,
            giderler: {
              toplam: 870,
              kalemler: [
                { kategori: "Market", aciklama: "Temizlik malzemesi", tutar: 320 },
                { kategori: "Personel", aciklama: "Yemek", tutar: 550 },
              ],
            },
            cariTahsilatlar: { toplam: 1500, nakit: 0, kalemler: [{ musteri: "Yıldız Lojistik", tutar: 1500, yontem: "Kredi Kartı", zaman: "2026-11-01T17:12:00+03:00" }] },
            nakitKasa: { dayanak: "Z_RAPORU", acilis: 500, nakitSatis: 8210, nakitCariTahsilat: 0, gider: 870, beklenen: 7840, sayilan: 7820, fark: -20 },
            araKasalar: [{ no: 1, zaman: "2026-11-01T15:00:00+03:00", personel: "Ayşe Yılmaz", ciro: 11200, nakit: 3400, adisyonSayisi: 88, gider: 320, beklenen: 3580, sayilan: 3580, fark: 0 }],
            notlar: { kapanis: null, fark: "Bozuk para eksiği" },
            uyarilar: [{ kod: "KASA_FARKI", mesaj: "Kasa farkı var", tutar: -20 }],
          },
        ],
        foysuzGunler: [],
        ozet: {
          kasaSayisi: 1,
          acikKasa: 0,
          kapaliKasa: 1,
          otomatikKapanan: 0,
          ciro: 28450.5,
          ciroDisi: 145,
          adisyonSayisi: 214,
          kisiSayisi: 301,
          bahsis: 120,
          gider: 870,
          cariTahsilat: 1500,
          kasaFarki: -20,
          odemeler: [
            { yontem: "Nakit", kod: "NAKIT", tutar: 8210 },
            { yontem: "Kredi Kartı", kod: "KREDI_KARTI", tutar: 16120.5 },
          ],
          foysuzGunSayisi: 0,
          foysuzCiro: 0,
        },
        kota: { gunlukHak: 2, kullanilan: 1, kalan: 1, yenilenme: "2026-11-03T00:00:00+03:00" },
        ekAlanlar: [],
      },
    });
  });

  test("kişi adları okunur (sahibin kararı): açan, kapatan, ara kasayı yapan personel ve cari tahsilatın müşterisi", () => {
    // Fikstürlerdeki her ad föyde (yalnız yöneticiye çizilir; personele hiçbir yolla gitmez)
    for (const name of ["belge-ornegi", "acik-gun", "iki-kasa", "otomatik-kapanis", "bilinmeyen-kod"]) {
      const body = xml(name);
      const out = JSON.stringify(parseKasaFoyu(body));
      for (const m of body.matchAll(/<(personel|musteri)>([^<]+)<\/\1>/g)) assert.ok(out.includes(m[2].trim()), `${name}: ${m[2]}`);
    }
    const r = parseKasaFoyu(xml("belge-ornegi"));
    assert.ok(r.ok);
    const k = r.foy.kasalar[0];
    assert.deepEqual([k.acilis.personel, k.kapanis.personel, k.araKasalar[0].personel, k.cariTahsilatlar.kalemler[0].musteri], ["Ayşe Yılmaz", "Mehmet Kaya", "Ayşe Yılmaz", "Yıldız Lojistik"]);
    // Boş ad null; uzun ad kısaltılır; ad iç içe öğe gelirse bozuk (metin bekleniyor)
    const empty = parseKasaFoyu(xml("belge-ornegi").replace("<personel>Mehmet Kaya</personel>", "<personel/>"));
    assert.ok(empty.ok);
    assert.equal(empty.foy.kasalar[0].kapanis.personel, null);
    const long = parseKasaFoyu(xml("belge-ornegi").replace("<musteri>Yıldız Lojistik</musteri>", `<musteri>${"A".repeat(300)}</musteri>`));
    assert.ok(long.ok);
    assert.equal(long.foy.kasalar[0].cariTahsilatlar.kalemler[0].musteri?.length, 120);
    assert.equal(bozuk(xml("belge-ornegi").replace("<personel>Mehmet Kaya</personel>", "<personel><ad>Mehmet</ad></personel>")), "kasa.0.kapanis.personel");
  });

  test("kitapçıkta olmayan alan kaybolmaz: yoluyla ve metniyle ekAlanlar'a (bilinen yaprağın altındaki öğe de); en çok 60", () => {
    const body = xml("belge-ornegi")
      .replace("<satis>", "<satis><yeniAlan>42</yeniAlan>")
      .replace("<sube>", "<subeKodu>K1</subeKodu><sube>")
      .replace("<kota>", "<garsonlar><garson><ad>Ali</ad><tutar>120</tutar></garson><garson><ad>Can</ad></garson></garsonlar><kota>")
      .replace("<ad>Akbank</ad>", "<ad>Akbank</ad><terminal>T-9</terminal>");
    const r = parseKasaFoyu(body, "2026-11-01");
    assert.ok(r.ok);
    assert.deepEqual(r.foy.ekAlanlar, [
      { yol: "kasa.0.subeKodu", deger: "K1" },
      { yol: "kasa.0.satis.yeniAlan", deger: "42" },
      { yol: "kasa.0.odeme.1.kirilim.1.terminal", deger: "T-9" },
      { yol: "garsonlar.garson.0.ad", deger: "Ali" },
      { yol: "garsonlar.garson.0.tutar", deger: "120" },
      { yol: "garsonlar.garson.1.ad", deger: "Can" },
    ]);
    const many = xml("belge-ornegi").replace("<kota>", `${Array.from({ length: 80 }, (_, i) => `<x${i}>${i}</x${i}>`).join("")}<kota>`);
    const m = parseKasaFoyu(many);
    assert.ok(m.ok);
    assert.equal(m.foy.ekAlanlar?.length, 60);
    assert.deepEqual(m.foy.ekAlanlar?.[0], { yol: "x0", deger: "0" });
  });

  test("istenen gün: aynıysa föy, başka günün föyü saklanmaz (kasaGunu)", () => {
    assert.equal(parseKasaFoyu(xml("belge-ornegi"), "2026-11-01").ok, true);
    assert.equal(bozuk(xml("belge-ornegi"), "2026-11-02"), "kasaGunu");
    assert.equal(bozuk(xml("belge-ornegi").replace("<kasaGunu>2026-11-01<", "<kasaGunu>2026-02-30<")), "kasaGunu", "takvimde olmayan gün");
    assert.equal(bozuk(xml("belge-ornegi").replace("<kasaGunu>2026-11-01<", "<kasaGunu>01.11.2026<")), "kasaGunu");
    assert.equal(bozuk(xml("belge-ornegi").replace("<kasaGunu>2026-11-01</kasaGunu>", "<kasaGunu/>")), "kasaGunu");
  });

  test("isFoyDay: takvimde olan, 2020'den sonraki YYYY-MM-DD", () => {
    for (const d of ["2026-11-01", "2028-02-29", "2020-01-01"]) assert.equal(isFoyDay(d), true, d);
    for (const d of ["2026-02-29", "2026-13-01", "2026-11-31", "2019-12-31", "2026-1-01", "20261101", " 2026-11-01"]) assert.equal(isFoyDay(d), false, d);
  });
});

describe("parseKasaFoyu: hata yanıtı", () => {
  test("hata-kota.xml: kod, mesaj, yenilenme ve günlük hak (istenen gün hatayı etkilemez)", () => {
    const expected = { ok: false, hata: { kod: "KOTA_DOLDU", mesaj: "Günlük kasa föyü çekim hakkı (2) doldu", yenilenme: "2026-11-03T00:00:00+03:00", gunlukHak: 2 } };
    assert.deepEqual(parseKasaFoyu(xml("hata-kota")), expected);
    assert.deepEqual(parseKasaFoyu(xml("hata-kota"), "2026-11-02"), expected);
  });

  test("ayrıntısız hata: yenilenme ve hak null; kodsuz hata BILINMIYOR; boş <hata/> bozuk", () => {
    assert.deepEqual(parseKasaFoyu("<hata><kod>anahtar_gecersiz</kod><mesaj>API anahtarı geçersiz</mesaj></hata>"), {
      ok: false,
      hata: { kod: "ANAHTAR_GECERSIZ", mesaj: "API anahtarı geçersiz", yenilenme: null, gunlukHak: null },
    });
    assert.deepEqual(parseKasaFoyu("<hata><mesaj>Bir şey oldu</mesaj></hata>"), { ok: false, hata: { kod: "BILINMIYOR", mesaj: "Bir şey oldu", yenilenme: null, gunlukHak: null } });
    assert.equal(bozuk("<hata/>"), "hata");
    assert.equal(bozuk("<hata><kod>KOTA_DOLDU</kod><ayrinti><gunlukHak>iki</gunlukHak></ayrinti></hata>"), "hata.ayrinti.gunlukHak");
  });
});

describe("parseKasaFoyu: güvenli ve katı okuma", () => {
  test("DOCTYPE / ENTITY taşıyan gövde hiç ayrıştırılmaz (genişleme saldırısı)", () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]><kasaFoyu><kasaGunu>2026-11-01</kasaGunu><x>&lol2;</x></kasaFoyu>`;
    assert.equal(bozuk(bomb), "govde");
    assert.equal(bozuk(xml("belge-ornegi").replace("<kasaFoyu>", '<!doctype kasaFoyu SYSTEM "file:///etc/passwd"><kasaFoyu>')), "govde");
    assert.equal(bozuk(xml("belge-ornegi").replace("<kasaFoyu>", '<kasaFoyu><!ENTITY x "y">')), "govde");
  });

  test("XML olmayan gövde: düz metin, JSON, boş gövde, HTML", () => {
    for (const b of ["hello", '{"kasaGunu":"2026-11-01"}', "", "   ", "<<<", "<kasaFoyu><kasa></kasaFoyu>", "<a>1</a><b>2</b>"]) assert.equal(bozuk(b), "govde", JSON.stringify(b));
    // İyi biçimli ama başka bir belge: kök yok
    assert.equal(bozuk("<html><body>Bakımdayız</body></html>"), "kasaFoyu");
    assert.equal(bozuk("<kasaFoyu/>"), "kasaFoyu");
    assert.equal(bozuk("<kasaFoyu>metin</kasaFoyu>"), "kasaFoyu");
  });

  test("yarıda kesilmiş gövde eksik föy diye okunmaz (ikinci ödemenin ortasında, özetten önce, kökün kapanışından önce)", () => {
    const full = xml("belge-ornegi");
    for (const cut of ["<yontem>Kredi Kartı</yontem>", "<defterGirildi>", "<ozet>", "</kasaFoyu>"]) {
      assert.equal(bozuk(full.slice(0, full.indexOf(cut)), "2026-11-01"), "govde", cut);
    }
  });

  test("baştaki BOM ve boşluk, sondaki satırlar ve CRLF hoş görülür", () => {
    const full = xml("belge-ornegi");
    for (const b of [`\uFEFF${full}`, `\n  ${full}`, `${full}\n\n`, full.replace(/\n/g, "\r\n"), full.replace(/^<\?xml[^>]*\?>\s*/, "")]) {
      const r = parseKasaFoyu(b, "2026-11-01");
      assert.ok(r.ok && r.foy.kasalar[0].odemeler.length === 3);
    }
  });

  test("gerçek sunucunun yazabileceği biçimler: kayan nokta artığı, üs, 7 haneli kesir saniye, eksi ciro dışı, sayısal karakter başvurusu", () => {
    const full = xml("belge-ornegi");
    const one = (b: string) => {
      const r = parseKasaFoyu(b, "2026-11-01");
      assert.ok(r.ok, JSON.stringify(r));
      return r.foy;
    };
    assert.equal(one(full.replace("<sistem>17620.5</sistem>", "<sistem>17620.500000000004</sistem>")).kasalar[0].odemeler[1].sistem, 17620.5);
    assert.equal(one(full.replace("<fark>0</fark>", "<fark>-1.1368683772161603e-13</fark>")).kasalar[0].odemeler[1].fark, 0);
    assert.equal(one(full.replace("<satis>8210</satis>", "<satis>8210.00</satis>")).kasalar[0].odemeler[0].satis, 8210);
    assert.equal(one(full.replace("2026-11-02T11:15:42+03:00", "2026-11-02T11:15:42.1234567+03:00")).olusturulma, "2026-11-02T11:15:42.1234567+03:00");
    const neg = one(full.replace("<ciroDisi>145</ciroDisi>", "<ciroDisi>-145</ciroDisi>").replace("<bahsis>120</bahsis>", "<bahsis>-20</bahsis>"));
    assert.deepEqual([neg.kasalar[0].satis.ciroDisi, neg.kasalar[0].satis.bahsis], [-145, -20]);
    const ent = one(full.replace("<sube>Kadıköy Şube</sube>", "<sube>Kad&#305;k&#246;y &#x15E;ube &amp; Bah&#231;e</sube>"));
    assert.equal(ent.kasalar[0].sube, "Kadıköy Şube & Bahçe");
    // Virgüllü tutar ve ofsetsiz zaman yine reddedilir
    assert.equal(bozuk(full.replace("<satis>8210</satis>", "<satis>8.210,00</satis>")), "kasa.0.odeme.0.satis");
    assert.equal(bozuk(full.replace("2026-11-02T11:15:42+03:00", "2026-11-02T11:15:42")), "olusturulma");
  });

  test("büyük gövde (2 MB'tan uzun) okunmaz", () => {
    const pad = `<!-- ${"x".repeat(FOY_MAX_BYTES)} -->`;
    assert.equal(bozuk(xml("belge-ornegi").replace("<kasaFoyu>", `${pad}<kasaFoyu>`)), "govde");
  });

  test("ofsetsiz zaman reddedilir (güne yanlış düşer); Z ve ofsetli zaman geçer", () => {
    const full = xml("belge-ornegi");
    assert.equal(bozuk(full.replace("<zaman>2026-11-01T09:42:10+03:00</zaman>", "<zaman>2026-11-01T09:42:10</zaman>")), "kasa.0.acilis.zaman");
    assert.equal(bozuk(full.replace("<olusturulma>2026-11-02T11:15:42+03:00<", "<olusturulma>2 Kasım 11:15<")), "olusturulma");
    assert.equal(bozuk(full.replace("<zaman>2026-11-01T17:12:00+03:00</zaman>", "<zaman>2026-11-01 17:12</zaman>")), "kasa.0.cariTahsilatlar.tahsilat.0.zaman");
    assert.equal(bozuk(full.replace("<yenilenme>2026-11-03T00:00:00+03:00</yenilenme>", "<yenilenme>2026-11-03T00:00:00</yenilenme>")), "kota.yenilenme");
    assert.equal(bozuk(full.replace("<zaman>2026-11-01T15:00:00+03:00</zaman>", "<zaman>2026-11-01T25:00:00+03:00</zaman>")), "kasa.0.araKasa.0.zaman");
    const z = parseKasaFoyu(full.replace("<zaman>2026-11-01T09:42:10+03:00</zaman>", "<zaman>2026-11-01T06:42:10.5Z</zaman>"));
    assert.ok(z.ok);
    assert.equal(z.foy.kasalar[0].acilis.zaman, "2026-11-01T06:42:10.5Z");
  });

  test("biçimi bozuk tutar alanın yoluyla reddedilir: binlik ayırıcı, virgül, birim, 100 milyonun üstü (uzun ondalık ve üs yuvarlanır)", () => {
    const full = xml("belge-ornegi");
    assert.equal(bozuk(full.replace("<satis>8210</satis>", "<satis>1.234,50</satis>")), "kasa.0.odeme.0.satis");
    assert.equal(bozuk(full.replace("<satis>8210</satis>", "<satis>8210,5</satis>")), "kasa.0.odeme.0.satis");
    assert.equal(bozuk(full.replace("<satis>8210</satis>", "<satis>8210 TL</satis>")), "kasa.0.odeme.0.satis");
    // Uzun ondalık ve üs (kayan nokta artığı) reddedilmez, iki ondalığa yuvarlanır
    const long = parseKasaFoyu(full.replace("<tutar>6320.5</tutar>", "<tutar>6320.1234567</tutar>").replace("<beklenen>7840</beklenen>", "<beklenen>7.84e3</beklenen>"));
    assert.ok(long.ok);
    assert.deepEqual([long.foy.kasalar[0].odemeler[1].kirilim[1].tutar, long.foy.kasalar[0].nakitKasa?.beklenen], [6320.12, 7840]);
    assert.equal(bozuk(full.replace("<ciro>28450.5</ciro>", "<ciro>100000001</ciro>")), "kasa.0.satis.ciro");
    assert.equal(bozuk(full.replace("<ciro>28450.5</ciro>", "<ciro>1e12</ciro>")), "kasa.0.satis.ciro", "üsle de 100 milyonun üstü");
    assert.equal(bozuk(full.replace("<kasaFarki>-20</kasaFarki>", "<kasaFarki>−20</kasaFarki>")), "ozet.kasaFarki", "eksi işareti ASCII olmalı");
    assert.equal(bozuk(full.replace("<adisyonSayisi>214</adisyonSayisi>", "<adisyonSayisi>214.5</adisyonSayisi>")), "kasa.0.satis.adisyonSayisi");
    assert.equal(bozuk(full.replace("<defterGirildi>true</defterGirildi>", "<defterGirildi>evet</defterGirildi>")), "kasa.0.defterGirildi");
    assert.equal(bozuk(full.replace("<durum>KAPALI</durum>", "<durum>BEKLIYOR</durum>")), "kasa.0.durum");
    assert.equal(bozuk(full.replace(/<satis>\s*<ciro>[\s\S]*?<\/satis>/, "")), "kasa.0.satis", "satış zorunlu");
    // Eksi tutar (iade, fark) ve fazla ondalık yuvarlanır
    const r = parseKasaFoyu(full.replace("<fark>0</fark>", "<fark>-0.004</fark>").replace("<tutar>9800</tutar>", "<tutar>9800.006</tutar>"));
    assert.ok(r.ok);
    assert.equal(r.foy.kasalar[0].odemeler[1].fark, 0);
    assert.equal(r.foy.kasalar[0].odemeler[1].kirilim[0].tutar, 9800.01);
  });

  test("boş öğe null (ya da 0 / false / boş dizi): açık gün", () => {
    const f = foyOf("acik-gun");
    const k = f.kasalar[0];
    assert.equal(k.zNo, null);
    assert.equal(k.durum, "ACIK");
    assert.deepEqual(k.kapanis, { zaman: null, personel: null, nakit: null }, "<kapanis/>");
    assert.equal(k.satis.kisiSayisi, null);
    assert.deepEqual(
      k.odemeler.map((o) => [o.kod, o.defter, o.fark]),
      [
        ["NAKIT", null, null],
        ["KREDI_KARTI", null, null],
        ["MULTINET", null, null],
      ],
    );
    assert.deepEqual(k.nakitKasa, { dayanak: "CANLI", acilis: 1000, nakitSatis: 2100, nakitCariTahsilat: 0, gider: 150, beklenen: 2950, sayilan: null, fark: null });
    assert.deepEqual(k.cariTahsilatlar, { toplam: 0, nakit: 0, kalemler: [] });
    assert.deepEqual(k.araKasalar, []);
    assert.deepEqual(k.notlar, { kapanis: null, fark: null });
    assert.equal(k.defterGirildi, false);
    assert.deepEqual(k.uyarilar, [
      { kod: "GUN_ACIK", mesaj: "Gün henüz kapanmadı", tutar: null },
      { kod: "DEFTER_GIRILMEMIS", mesaj: "Kasa defteri girilmemiş", tutar: null },
    ]);
    assert.equal(f.ozet?.kisiSayisi, null);
    assert.equal(f.ozet?.kasaFarki, null);
    assert.deepEqual(f.kota, { gunlukHak: 2, kullanilan: 2, kalan: 0, yenilenme: "2026-11-03T00:00:00+03:00" });
    // İç öğeleri boş kapanış da aynı
    const r = parseKasaFoyu(xml("acik-gun").replace("<kapanis/>", "<kapanis><zaman/><personel/><nakit/></kapanis>"));
    assert.ok(r.ok);
    assert.deepEqual(r.foy.kasalar[0].kapanis, { zaman: null, personel: null, nakit: null });
    // Hiç gelmeyen öğe de: kasasız gün (satış yok)
    assert.deepEqual(parseKasaFoyu("<kasaFoyu><kasaGunu>2026-10-26</kasaGunu></kasaFoyu>"), {
      ok: true,
      foy: { kasaGunu: "2026-10-26", olusturulma: null, kasalar: [], foysuzGunler: [], ozet: null, kota: null, ekAlanlar: [] },
    });
  });

  test("tanınmayan ödeme ve uyarı kodu olduğu gibi saklanır; kod büyük harfe, metnin boşlukları teke", () => {
    const f = foyOf("bilinmeyen-kod");
    assert.deepEqual(
      f.kasalar[0].odemeler.map((o) => [o.kod, o.yontem, o.ciroyaDahil, o.satis]),
      [
        ["NAKIT", "Nakit", true, 1000],
        ["KRIPTO_PARA", "Kripto Para", true, 250],
        ["PERSONEL_YEMEGI", "Personel Yemeği", false, 120],
        ["DIGER", "Diğer", true, 80],
      ],
    );
    const r = parseKasaFoyu(
      xml("belge-ornegi")
        .replace("<kod>NAKIT</kod>", "<kod>nakit</kod>")
        .replace("<yontem>Nakit</yontem>", "<yontem/>")
        .replace("<kod>KASA_FARKI</kod>", "<kod>yeni_uyari</kod>")
        .replace("<fark>Bozuk para eksiği</fark>", "<fark>  Bozuk   para\n   eksiği &amp; fazlası </fark>")
        .replace("<ad>Akbank</ad>", "<ad/>"),
    );
    assert.ok(r.ok);
    const k = r.foy.kasalar[0];
    assert.equal(k.odemeler[0].kod, "NAKIT");
    assert.equal(k.odemeler[0].yontem, "nakit", "yöntem adı yoksa kod");
    assert.equal(k.uyarilar[0].kod, "YENI_UYARI");
    assert.equal(k.notlar.fark, "Bozuk para eksiği & fazlası");
    assert.equal(k.odemeler[1].kirilim[1].ad, "Adsız");
  });

  test("kitapçığın uyarı ve dayanak kodları panelin listesinde (§5.4, §5.5)", () => {
    assert.deepEqual(codesIn(between("### 5.5", "### 5.6")), Object.keys(MODPOS_UYARI).sort());
    assert.deepEqual(codesIn(between("### 5.4", "### 5.5")), [...MODPOS_DAYANAK].sort());
  });
});

// ---------------------------------------------------------------- z.ts: eşleme ve Z özeti

/** Kitapçığın §6 tablosu → formun alanı (docs/arsiv/MODPOS-API.md › Eşleme); DIGER ciroyaDahil'e bakar */
const EXPECTED_BUCKET: Record<string, ModposBucket | "ciroyaDahil"> = {
  NAKIT: "cash",
  KREDI_KARTI: "card",
  MOBIL_ODEME: "other",
  HAVALE: "other",
  YEMEK_KARTI: "mealCard",
  MULTINET: "mealCard",
  PLUXEE: "mealCard",
  SODEXO: "mealCard",
  SETCARD: "mealCard",
  EDENRED: "mealCard",
  TOKENFLEX: "mealCard",
  PAYE: "mealCard",
  METROPOL: "mealCard",
  ONLINE_WEB: "online",
  TRENDYOL_ONLINE: "online",
  YEMEK_SEPETI_ONLINE: "online",
  MIGROS_YEMEK_ONLINE: "online",
  GETIR_ONLINE: "online",
  CARI_HESAP: "other",
  FIYUU: "other",
  SADAKAT_PUANI: "other",
  IKRAM: "off",
  ODENMEZ: "off",
  HEDIYE_KARTI: "off",
  SADAKAT_IKRAMI: "off",
  DEGISIM_MAHSUBU: "off",
  ZAYI: "off",
  DIGER: "ciroyaDahil",
};

describe("z.ts: ödeme kodları ve Z özeti", () => {
  test("sheetZ: kasasız (föysüz) föy kesinleşmeden alındıysa gün sürüyor sayılır (karşılaştırılmaz); kesinse kapalı", () => {
    const r = parseKasaFoyu(xml("foysuz-gun"));
    assert.ok(r.ok);
    assert.equal(sheetZ({ foy: r.foy, final: false })?.durum, "ACIK");
    assert.equal(sheetZ({ foy: r.foy, final: true })?.durum, "KAPALI");
    assert.equal(sheetZ({ foy: r.foy })?.durum, "KAPALI", "verilmezse kesin");
    const k = parseKasaFoyu(xml("belge-ornegi"), "2026-11-01");
    assert.ok(k.ok);
    assert.equal(sheetZ({ foy: k.foy, final: false })?.durum, "KAPALI", "kasalı föyün durumu kasadan");
  });

  test("föysüz günün ödemesi: ciroyaDahil yazılmışsa ona göre (DIGER ciroya dahil değilse Diğer'e girmez)", () => {
    const r = parseKasaFoyu(xml("foysuz-gun"));
    assert.ok(r.ok);
    const base = r.foy.foysuzGunler[0];
    const foy = { ...r.foy, foysuzGunler: [{ ...base, odemeler: [...base.odemeler, { yontem: "Diğer", kod: "DIGER", tutar: 60, ciroyaDahil: false }] }] };
    const z = foyZ(foy)!;
    const plainZ = foyZ(r.foy)!;
    assert.equal(z.other, plainZ.other, "ciroya dahil olmayan Diğer'e girmez");
    assert.equal(z.offRevenue, plainZ.offRevenue + 60);
  });

  test("kitapçığın §6 tablosundaki her kod tanınır ve beklenen alana düşer (kod, ciroyaDahil'den önce gelir)", () => {
    assert.deepEqual(codesIn(between("## 6. ", "## 7. ")), Object.keys(EXPECTED_BUCKET).sort(), "kitapçığın tablosu ile beklenen eşleme aynı kodlar");
    assert.deepEqual([...KNOWN_CODES].sort(), Object.keys(EXPECTED_BUCKET).sort());
    for (const [kod, want] of Object.entries(EXPECTED_BUCKET)) {
      for (const ciroyaDahil of [true, false]) {
        const expected = want === "ciroyaDahil" ? (ciroyaDahil ? "other" : "off") : want;
        assert.equal(modposBucket({ kod, ciroyaDahil }), expected, `${kod} ciroyaDahil=${ciroyaDahil}`);
      }
    }
  });

  test("tanınmayan kod belgenin dediği gibi 'diğer': ciroya dahilse Diğer, değilse hiçbir alan", () => {
    assert.equal(modposBucket({ kod: "KRIPTO_PARA", ciroyaDahil: true }), "other");
    assert.equal(modposBucket({ kod: "PERSONEL_YEMEGI", ciroyaDahil: false }), "off");
    assert.equal(modposBucket({ kod: "", ciroyaDahil: true }), "other");
  });

  test("foyZ, kitapçığın örneği: tek kasa, Z no, sayım Z raporundan; örnek kendi içinde tutmuyor (ödemeler 24.330,50, ciro 28.450,50 → −4.120)", () => {
    assert.deepEqual(foyZ(foyOf("belge-ornegi")), {
      kasaGunu: "2026-11-01",
      kasaSayisi: 1,
      durum: "KAPALI",
      otomatikKapandi: false,
      zNo: "0312",
      receipts: 214,
      zTotal: 28450.5,
      cash: 8210,
      card: 16120.5,
      mealCard: 0,
      online: 0,
      other: 0,
      offRevenue: 145,
      openingCash: 500,
      cashOut: 870,
      cashIn: 0,
      countedCash: 7820,
      expectedCash: 7840,
      cashDiff: -20,
      cardCollections: 1500,
      tips: 120,
      covers: 301,
      noCount: null,
      paymentsGap: -4120,
      unknownCodes: [],
      foysuz: false,
      foysuzCiro: 0,
    });
  });

  test("foyZ (KP-08): ciro ödenmezi içeriyorsa (ödemeler = ciro − ödenmez) föy tutarlı, dayRevenue'nün kuralı; ikisini de tutmayınca fark", () => {
    // Kitapçığın örneği, ciro 28.450,50 ödenmez 145'i içerecek biçimde: nakit 8.210 + kart 20.095,50 = 28.305,50
    const f = structuredClone(foyOf("belge-ornegi"));
    f.kasalar[0].odemeler.find((o) => o.kod === "KREDI_KARTI")!.satis = 20095.5;
    const z = foyZ(f)!;
    assert.deepEqual([z.zTotal, z.offRevenue, z.cash + z.card, z.paymentsGap], [28450.5, 145, 28305.5, 0]);
    assert.equal(modposGapTitle(z), null);
    // Ödemeler ciroyu tutuyor (ödenmez zaten hariç): yine 0
    f.kasalar[0].odemeler.find((o) => o.kod === "KREDI_KARTI")!.satis = 20240.5;
    assert.equal(foyZ(f)!.paymentsGap, 0);
    // İkisini de tutmuyor: fark ciroya göre (eskisi gibi)
    f.kasalar[0].odemeler.find((o) => o.kod === "KREDI_KARTI")!.satis = 20000;
    const off = foyZ(f)!;
    assert.equal(off.paymentsGap, -240.5);
    assert.notEqual(modposGapTitle(off), null);
  });

  test("foyZ, açık gün: sayım yok (CANLI), nedeni 'acik'; olması gereken bilinir, fark bilinmez; Z no yok", () => {
    const z = foyZ(foyOf("acik-gun"));
    assert.ok(z);
    assert.equal(z.durum, "ACIK");
    assert.equal(z.zNo, null);
    assert.equal(z.countedCash, null);
    assert.equal(z.noCount, "acik");
    assert.equal(z.expectedCash, 2950);
    assert.equal(z.cashDiff, null);
    assert.equal(z.covers, null, "kişi sayısı boş");
    assert.deepEqual([z.zTotal, z.cash, z.card, z.mealCard, z.online, z.other, z.paymentsGap], [6420.75, 2100, 3870.75, 450, 0, 0, 0]);
    assert.deepEqual([z.openingCash, z.cashOut, z.cashIn], [1000, 150, 0]);
  });

  test("foyZ, iki kasa: tutarlar toplanır, Z no yok (iki ayrı Z), sayım ikisi de Z raporundansa toplanır", () => {
    assert.deepEqual(foyZ(foyOf("iki-kasa")), {
      kasaGunu: "2026-10-31",
      kasaSayisi: 2,
      durum: "KAPALI",
      otomatikKapandi: false,
      zNo: null,
      receipts: 120,
      zTotal: 15500.5,
      cash: 5200.5,
      card: 7000,
      mealCard: 800,
      online: 2500,
      other: 0,
      offRevenue: 60,
      openingCash: 750,
      cashOut: 300,
      cashIn: 200,
      countedCash: 5840.5,
      expectedCash: 5850.5,
      cashDiff: -10,
      cardCollections: 0,
      tips: 50,
      covers: 160,
      noCount: null,
      paymentsGap: 0,
      unknownCodes: [],
      foysuz: false,
      foysuzCiro: 0,
    });
    // Kasalardan biri açıksa toplam sayım da yok, gün ACIK
    const f = foyOf("iki-kasa");
    const mixed: KasaFoyu = { ...f, kasalar: [f.kasalar[0], { ...f.kasalar[1], durum: "ACIK", nakitKasa: { ...f.kasalar[1].nakitKasa!, dayanak: "CANLI" } }] };
    const z = foyZ(mixed)!;
    assert.deepEqual([z.durum, z.countedCash, z.cashDiff, z.noCount, z.expectedCash], ["ACIK", null, null, "acik", 5850.5]);
  });

  test("foyZ, kendiliğinden kapanan gün: kapalı ama sayım yok ('otomatik'; sayılan defterdeki nakit, Z_RAPORU değil)", () => {
    const z = foyZ(foyOf("otomatik-kapanis"))!;
    assert.deepEqual(
      [z.durum, z.otomatikKapandi, z.zNo, z.countedCash, z.noCount, z.expectedCash, z.cashDiff, z.other, z.offRevenue, z.paymentsGap],
      ["KAPALI", true, "0098", null, "otomatik", 3030, null, 500, 30, 0],
    );
    // Yalnız dayanak OTOMATIK_KAPANIS da yeter (bayrak gelmese de)
    const f = foyOf("otomatik-kapanis");
    assert.equal(foyZ({ ...f, kasalar: [{ ...f.kasalar[0], otomatikKapandi: false }] })!.noCount, "otomatik");
    // Kapalı, Z'li ama nakit mutabakatı gelmemiş kasa: sayım yok, neden de yok; açılış kasanın açılış nakdinden
    const b = foyOf("belge-ornegi");
    const z2 = foyZ({ ...b, kasalar: [{ ...b.kasalar[0], nakitKasa: null }] })!;
    assert.deepEqual([z2.countedCash, z2.noCount, z2.expectedCash, z2.openingCash, z2.cashOut, z2.cashIn], [null, null, null, 500, 870, 0]);
  });

  test("foyZ, föysüz gün: kasasız Z, tutarlar kasasız satıştan (ikram ödeme değil), kasa alanları boş", () => {
    assert.deepEqual(foyZ(foyOf("foysuz-gun")), {
      kasaGunu: "2026-10-25",
      kasaSayisi: 0,
      durum: "KAPALI",
      otomatikKapandi: false,
      zNo: null,
      receipts: 6,
      zTotal: 840,
      cash: 340,
      card: 500,
      mealCard: 0,
      online: 0,
      other: 0,
      offRevenue: 40,
      openingCash: 0,
      cashOut: 0,
      cashIn: 0,
      countedCash: null,
      expectedCash: null,
      cashDiff: null,
      cardCollections: 0,
      tips: 0,
      covers: null,
      noCount: "foysuz",
      paymentsGap: 0,
      unknownCodes: [],
      foysuz: true,
      foysuzCiro: 840,
    });
    // Föysüz satışta tanınmayan kod Diğer'e (ciroyaDahil bilgisi yok) ve listeye
    const f = foyOf("foysuz-gun");
    const odd: KasaFoyu = { ...f, foysuzGunler: [{ ...f.foysuzGunler[0], ciro: 900, odemeler: [...f.foysuzGunler[0].odemeler, { yontem: "Kripto", kod: "KRIPTO_PARA", tutar: 60 }] }] };
    const z = foyZ(odd)!;
    assert.deepEqual([z.other, z.unknownCodes, z.paymentsGap], [60, ["KRIPTO_PARA"], 0]);
  });

  test("foyZ: kasa açıkken gelen föysüz satış (başka şube) toplamlara girmez, foysuzCiro'da görünür; satışsız gün null", () => {
    const withFoysuz: KasaFoyu = { ...foyOf("otomatik-kapanis"), foysuzGunler: foyOf("foysuz-gun").foysuzGunler };
    const z = foyZ(withFoysuz)!;
    assert.deepEqual([z.foysuz, z.foysuzCiro, z.zTotal, z.cash, z.receipts], [false, 840, 5230, 2230, 41]);
    assert.equal(foyZ({ kasaGunu: "2026-10-26", olusturulma: null, kasalar: [], foysuzGunler: [], ozet: null, kota: null }), null);
    assert.equal(foyZ({ kasaGunu: "2026-10-26", olusturulma: null, kasalar: [], foysuzGunler: [{ sube: "Ş", ciro: 0, adisyonSayisi: 0, odemeler: [] }], ozet: null, kota: null }), null);
    // Cirosu sıfır ama adisyonu olan föysüz gün (hepsi ikram) yine Z'dir
    assert.equal(foyZ({ kasaGunu: "2026-10-26", olusturulma: null, kasalar: [], foysuzGunler: [{ sube: "Ş", ciro: 0, adisyonSayisi: 2, odemeler: [] }], ozet: null, kota: null })?.receipts, 2);
  });

  test("foyZ, tanınmayan kodlar: ciroya dahil olan Diğer'e, olmayan hiçbir alana; ikisi de listede", () => {
    const z = foyZ(foyOf("bilinmeyen-kod"))!;
    assert.deepEqual([z.cash, z.other, z.offRevenue, z.zTotal, z.paymentsGap, z.zNo, z.countedCash], [1000, 330, 120, 1330, 0, "90", 1300]);
    assert.deepEqual(z.unknownCodes, ["KRIPTO_PARA", "PERSONEL_YEMEGI"]);
  });

  test("foyWarnings: kasaların uyarıları koduna göre tekilleşir, tutarları toplanır", () => {
    assert.deepEqual(foyWarnings(foyOf("iki-kasa")), [{ kod: "KASA_FARKI", mesaj: "Kasa farkı var", tutar: -10 }]);
    const f = foyOf("iki-kasa");
    const two: KasaFoyu = {
      ...f,
      kasalar: [
        { ...f.kasalar[0], uyarilar: [{ kod: "KASA_FARKI", mesaj: "Kasa farkı var", tutar: -5 }, { kod: "GUN_ACIK", mesaj: "Gün henüz kapanmadı", tutar: null }] },
        { ...f.kasalar[1], uyarilar: [{ kod: "KASA_FARKI", mesaj: "Kasa farkı var", tutar: -10.25 }, { kod: "GUN_ACIK", mesaj: "Gün henüz kapanmadı", tutar: null }] },
      ],
    };
    assert.deepEqual(foyWarnings(two), [
      { kod: "KASA_FARKI", mesaj: "Kasa farkı var", tutar: -15.25 },
      { kod: "GUN_ACIK", mesaj: "Gün henüz kapanmadı", tutar: null },
    ]);
  });

  test("modposChannels: kodu kanal olan yöntem; genel Yemek Kartı kırılımın adından, kalan kanalsız", () => {
    const pay = (kod: string, satis: number, o: Partial<FoyOdeme> = {}): FoyOdeme => ({ yontem: kod, kod, ciroyaDahil: true, satis, cariTahsilat: 0, sistem: satis, defter: null, fark: null, kirilim: [], ...o });
    const direct: [string, string | null][] = [
      ["MULTINET", "multinet"],
      ["PLUXEE", "pluxee"],
      ["SODEXO", "pluxee"],
      ["SETCARD", "setcard"],
      ["EDENRED", "edenred"],
      ["METROPOL", "metropol"],
      ["TRENDYOL_ONLINE", "trendyol"],
      ["YEMEK_SEPETI_ONLINE", "yemeksepeti"],
      ["MIGROS_YEMEK_ONLINE", "migros"],
      ["GETIR_ONLINE", "getir"],
    ];
    for (const [kod, channel] of direct) assert.deepEqual(modposChannels(pay(kod, 100)), [{ channel, amount: 100 }], kod);
    // Kanalı olmayanlar: nakit, kart, Tokenflex, Paye, sitenin online ödemesi
    for (const [kod, yontem] of [
      ["NAKIT", "Nakit"],
      ["KREDI_KARTI", "Kredi Kartı"],
      ["TOKENFLEX", "Tokenflex"],
      ["PAYE", "Paye"],
      ["ONLINE_WEB", "laffogato.net"],
    ]) {
      assert.deepEqual(modposChannels(pay(kod, 50, { yontem })), [{ channel: null, amount: 50 }], kod);
    }
    // Genel Yemek Kartı: kırılım kırılım; tutmayan kalan kanalsız satır
    const yk = pay("YEMEK_KARTI", 600, {
      yontem: "Yemek Kartı",
      kirilim: [
        { ad: "Pluxee", tutar: 300 },
        { ad: "Multinet", tutar: 200 },
      ],
    });
    assert.deepEqual(modposChannels(yk), [
      { channel: "pluxee", amount: 300 },
      { channel: "multinet", amount: 200 },
      { channel: null, amount: 100 },
    ]);
    assert.deepEqual(modposChannels({ ...yk, satis: 500 }), [
      { channel: "pluxee", amount: 300 },
      { channel: "multinet", amount: 200 },
    ]);
    // Kırılımsız Yemek Kartı ve tanınmayan kod: yöntemin adından
    assert.deepEqual(modposChannels(pay("YEMEK_KARTI", 80, { yontem: "Edenred" })), [{ channel: "edenred", amount: 80 }]);
    assert.deepEqual(modposChannels(pay("YENI_KART", 70, { yontem: "Sodexo" })), [{ channel: "pluxee", amount: 70 }]);
  });

  test("isFinalFoy / finalAfter: kasaları kapalı föy ertesi gün 07:00'den (TR) itibaren kesin; açık gün hiçbir zaman", () => {
    assert.equal(finalAfter("2026-11-01"), Date.parse("2026-11-02T07:00:00+03:00"));
    assert.equal(finalAfter("2026-12-31"), Date.parse("2027-01-01T07:00:00+03:00"), "yıl sonu");
    assert.equal(finalAfter("2028-02-28"), Date.parse("2028-02-29T07:00:00+03:00"), "artık yıl");
    const b = foyOf("belge-ornegi");
    assert.equal(isFinalFoy(b, new Date("2026-11-02T06:59:59.999+03:00")), false);
    assert.equal(isFinalFoy(b, new Date("2026-11-02T07:00:00+03:00")), true);
    assert.equal(isFinalFoy(b, new Date("2026-11-20T12:00:00+03:00")), true);
    assert.equal(isFinalFoy(foyOf("acik-gun"), new Date("2026-12-01T12:00:00+03:00")), false, "açık föy sonradan da kesin değil");
    assert.equal(isFinalFoy(foyOf("foysuz-gun"), new Date("2026-10-26T07:00:00+03:00")), true, "kasasız gün");
    assert.equal(isFinalFoy(foyOf("otomatik-kapanis"), new Date("2026-10-29T08:01:00+03:00")), true);
  });

  test("sheetState ve sheetPrevious: önceki sürümün kısa özeti", () => {
    assert.equal(sheetState(foyOf("belge-ornegi")), "KAPALI");
    assert.equal(sheetState(foyOf("acik-gun")), "ACIK");
    assert.equal(sheetState(foyOf("foysuz-gun")), "BOS");
    assert.equal(sheetState(foyOf("iki-kasa")), "KAPALI");
    const f = foyOf("iki-kasa");
    assert.equal(sheetState({ ...f, kasalar: [f.kasalar[0], { ...f.kasalar[1], durum: "ACIK" }] }), "ACIK");
    const at = { fetchedAt: "2026-11-02T05:10:00.000Z", generatedAt: "2026-11-02T08:15:42.000Z", revision: 1 };
    assert.deepEqual(sheetPrevious(foyOf("belge-ornegi"), at), {
      ...at,
      state: "KAPALI",
      zTotal: 28450.5,
      cash: 8210,
      card: 16120.5,
      mealCard: 0,
      online: 0,
      other: 0,
      offRevenue: 145,
      receipts: 214,
      countedCash: 7820,
    });
    assert.deepEqual(sheetPrevious({ kasaGunu: "2026-10-26", olusturulma: null, kasalar: [], foysuzGunler: [], ozet: null, kota: null }, { ...at, generatedAt: null }), {
      ...at,
      generatedAt: null,
      state: "BOS",
      zTotal: 0,
      cash: 0,
      card: 0,
      mealCard: 0,
      online: 0,
      other: 0,
      offRevenue: 0,
      receipts: 0,
      countedCash: null,
    });
  });

  test("sheetCanonical: hazırlanma anı, kota ve anahtar sırası parmak izini değiştirmez; içerik değiştirir", () => {
    const a = foyOf("belge-ornegi");
    const base = sheetCanonical(a);
    assert.equal(sheetCanonical({ ...a, olusturulma: "2026-11-03T09:00:00+03:00", kota: { gunlukHak: 2, kullanilan: 2, kalan: 0, yenilenme: null } }), base);
    assert.equal(sheetCanonical({ ...a, olusturulma: null, kota: null }), base);
    // Anahtarları ters sırada kurulmuş aynı föy
    const reversed = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(reversed) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reversed(x)])) : v;
    const r = reversed(a) as KasaFoyu;
    assert.notEqual(Object.keys(r)[0], Object.keys(a)[0]);
    assert.equal(sheetCanonical(r), base);
    // Tanımsız alan yok sayılır
    assert.equal(sheetCanonical({ ...a, ...({ fazla: undefined } as object) }), base);
    // İçerik: tek kuruş, dizi sırası, uyarı
    const k = a.kasalar[0];
    assert.notEqual(sheetCanonical({ ...a, kasalar: [{ ...k, satis: { ...k.satis, ciro: 28450.51 } }] }), base);
    assert.notEqual(sheetCanonical({ ...a, kasalar: [{ ...k, odemeler: [...k.odemeler].reverse() }] }), base);
    assert.notEqual(sheetCanonical({ ...a, kasalar: [{ ...k, uyarilar: [] }] }), base);
    assert.doesNotMatch(base, /olusturulma|kota|2026-11-02T11:15:42/);
  });
});

// ---------------------------------------------------------------- compare.ts: rapor ↔ föy

describe("compare.ts: kasa raporu ile föy", () => {
  const z = foyZ(foyOf("belge-ornegi"))!;
  const same: ModposSavedFields = {
    zNo: "312",
    receipts: 214,
    zTotal: 28450.5,
    cash: 8210,
    card: 16120.5,
    mealCard: 0,
    online: 0,
    other: 0,
    offRevenue: 145,
    openingCash: 500,
    cashIn: 0,
    cashOut: 870,
    countedCash: 7820,
  };

  test("aynı yazılmış rapor: fark yok (Z no baştaki sıfırlar olmadan)", () => {
    assert.deepEqual(modposDiffs(same, z), []);
    assert.deepEqual(modposDiffs({ ...same, zNo: " 0312 " }, z), []);
    assert.deepEqual(modposDiffs({ ...same, zNo: "000" }, { ...z, zNo: "0" }), []);
  });

  test("açılış eski kasada yok (önceki günün devri): karşılaştırılmaz; beklenen nakit raporun açılışıyla; girilmemiş sayım 'Eski kasada girilmedi'", () => {
    // 3 Kasım: ModPOS'a başlangıç nakdi girilmez, sayım girilmeden Z alınmış; raporda açılış 400, sayılan 2.075
    const empty = { ...z, openingCash: 0, countedCash: 0, expectedCash: 7340, cashDiff: -7340 };
    assert.deepEqual([...modposNotEntered(empty)], ["countedCash"]);
    assert.deepEqual(modposDiffs({ ...same, openingCash: 400, countedCash: 2075 }, empty), []);
    const rows = modposCompare({ ...same, openingCash: 400, countedCash: 2075, expectedCash: 7740, cashDiff: -5665 }, empty);
    const at = (key: string) => rows.find((x) => x.key === key)!;
    assert.deepEqual([at("openingCash").modpos, at("openingCash").tone, at("openingCash").note], [null, "none", MODPOS_NO_OPENING]);
    assert.deepEqual([at("countedCash").tone, at("countedCash").note], ["info", MODPOS_NOT_ENTERED]);
    // ModPOS'un beklenen nakdi açılışsız: raporun açılışı eklenir (7.340 + 400); sayım girilmediği için kasa farkı yok
    assert.deepEqual([at("expectedCash").modpos, at("expectedCash").tone], [7740, "same"]);
    assert.match(at("expectedCash").label, /raporun açılışı eklendi/);
    assert.equal(at("cashDiff").modpos, null);
    // Sayım ModPOS'ta girildiyse kasa farkı açılışla: 8.000 − 7.740
    const counted = modposCompare({ ...same, openingCash: 400, countedCash: 8000, expectedCash: 7740, cashDiff: 260 }, { ...empty, countedCash: 8000, cashDiff: 660 });
    assert.equal(counted.find((x) => x.key === "cashDiff")!.modpos, 260);
    assert.equal(modposOpening(empty, 400), 400);
    // ModPOS'ta açılış yazılıysa (eski günler) yalnız bilgi: farklı sayılmaz
    assert.deepEqual(modposDiffs({ ...same, openingCash: 400 }, z), []);
    assert.equal(modposCompare({ ...same, openingCash: 400 }, z).find((x) => x.key === "openingCash")!.tone, "info");
    // Beklenen nakit de 0'sa sayılan 0 gerçek sayımdır: karşılaştırılır
    const realZero = { ...z, countedCash: 0, expectedCash: 0 };
    assert.deepEqual([...modposNotEntered(realZero)], []);
    assert.deepEqual(modposDiffs({ ...same, countedCash: 50 }, realZero).map((d) => d.field), ["countedCash"]);
    assert.deepEqual([...modposNotEntered({ ...z, countedCash: 0, expectedCash: null })], ["countedCash"]);
  });

  test("1 kuruş hassasiyet: 1 kuruş aynı, 2 kuruş farklı", () => {
    assert.deepEqual(modposDiffs({ ...same, cash: 8210.01, zTotal: 28450.49 }, z), []);
    assert.deepEqual(
      modposDiffs({ ...same, cash: 8210.02 }, z).map((d) => [d.field, d.saved, d.modpos]),
      [["cash", 8210.02, 8210]],
    );
  });

  test("farklı yazılan her alan, sırayla ve etiketiyle", () => {
    const diffs = modposDiffs({ zNo: "313", receipts: 213, zTotal: 1, cash: 2, card: 3, mealCard: 4, online: 5, other: 6, offRevenue: 7, openingCash: 8, cashOut: 0, countedCash: 9 }, z);
    assert.deepEqual(
      diffs.map((d) => [d.field, d.label]),
      [
        ["zNo", "Z no"],
        ["receipts", "Fiş sayısı"],
        ["zTotal", "Toplam satış"],
        ["cash", "Nakit"],
        ["card", "Kart"],
        ["mealCard", "Yemek kartı"],
        ["online", "Online"],
        ["other", "Diğer"],
        ["offRevenue", "Ödenmez / ikram"],
        ["countedCash", "Sayılan nakit"],
      ],
    );
    // Gün içinde çıkan / giren yalnız bilgi: fark sayılmaz
    assert.deepEqual(modposDiffs({ ...same, cashOut: 5000, cashIn: 900 }, z), []);
  });

  test("raporda boş bırakılan isteğe bağlı alan (Z no, fiş sayısı, ödenmez) farklı sayılmaz; föyde Z no yoksa da", () => {
    assert.deepEqual(modposDiffs({ ...same, zNo: null, receipts: null, offRevenue: null }, z), []);
    assert.deepEqual(modposDiffs({ ...same, zNo: "" }, z), []);
    assert.deepEqual(modposDiffs({ ...same, zNo: "999" }, { ...z, zNo: null }), [], "iki kasalı gün");
  });

  test("sayım yalnız föyde Z raporuna dayanan sayım varsa karşılaştırılır (açık gün)", () => {
    const acik = foyZ(foyOf("acik-gun"))!;
    const saved: ModposSavedFields = { zNo: null, receipts: 58, zTotal: 6420.75, cash: 2100, card: 3870.75, mealCard: 450, online: 0, other: 0, offRevenue: 0, openingCash: 1000, cashOut: 150, countedCash: 1234 };
    assert.deepEqual(modposDiffs(saved, acik), []);
  });

  test("föysüz gün: fiş sayısı, açılış ve sayım karşılaştırılmaz; tutarlar karşılaştırılır", () => {
    const fz = foyZ(foyOf("foysuz-gun"))!;
    const saved: ModposSavedFields = { zNo: "77", receipts: 99, zTotal: 840, cash: 340, card: 500, mealCard: 0, online: 0, other: 0, offRevenue: 40, openingCash: 1500, cashOut: 0, countedCash: 1840 };
    assert.deepEqual(modposDiffs(saved, fz), []);
    assert.deepEqual(
      modposDiffs({ ...saved, zTotal: 800, card: 460 }, fz).map((d) => d.field),
      ["zTotal", "card"],
    );
  });

  test("modposDiffText / modposDiffsLine: tutar para biçiminde, Z no ve fiş sayısı olduğu gibi", () => {
    const [cash] = modposDiffs({ ...same, cash: 8190 }, z);
    assert.equal(plain(modposDiffText(cash)), "Nakit 8.190 ₺ (eski kasa kaydında 8.210 ₺)");
    const [zNo] = modposDiffs({ ...same, zNo: "313" }, z);
    assert.equal(modposDiffText(zNo), "Z no 313 (eski kasa kaydında 0312)");
    const [rec] = modposDiffs({ ...same, receipts: 1200 }, z);
    assert.equal(modposDiffText(rec), "Fiş sayısı 1200 (eski kasa kaydında 214)");
    const [card2] = modposDiffs({ ...same, card: 16120 }, z);
    assert.equal(plain(modposDiffText(card2)), "Kart 16.120 ₺ (eski kasa kaydında 16.120,50 ₺)");
    assert.equal(modposDiffsLine([]), null);
    assert.equal(plain(modposDiffsLine([cash, zNo])!), "Eski kasa kaydından farklı: Nakit 8.190 ₺ (eski kasa kaydında 8.210 ₺); Z no 313 (eski kasa kaydında 0312)");
  });

  test("modposCompare raporsuz: yalnız föyün sütunu dolu, hepsi 'none'", () => {
    const rows = modposCompare(null, z);
    assert.deepEqual(
      rows.map((r) => r.key),
      ["zNo", "receipts", "zTotal", "cash", "card", "mealCard", "online", "other", "offRevenue", "openingCash", "cashOut", "cashIn", "expectedCash", "countedCash", "cashDiff"],
    );
    assert.ok(rows.every((r) => r.tone === "none" && r.report === null && r.diff === null));
    assert.deepEqual(
      rows.map((r) => r.modpos),
      ["0312", 214, 28450.5, 8210, 16120.5, 0, 0, 0, 145, 500, 870, 0, 7840, 7820, -20],
    );
    assert.deepEqual(
      rows.filter((r) => !r.money).map((r) => r.key),
      ["zNo", "receipts"],
    );
    // Föysüz gün: kasa satırları yok, fiş sayısı föyde yok
    const fz = modposCompare(null, foyZ(foyOf("foysuz-gun"))!);
    assert.deepEqual(
      fz.map((r) => r.key),
      ["zNo", "receipts", "zTotal", "cash", "card", "mealCard", "online", "other", "offRevenue"],
    );
    assert.equal(fz.find((r) => r.key === "receipts")?.modpos, null);
  });

  test("modposCompare raporlu: aynı, farklı ve bilgi satırları; fark föy − rapor", () => {
    const rows = modposCompare({ ...same, cash: 8190, zNo: null, cashOut: 900, cashIn: undefined, expectedCash: 7840, cashDiff: -20.5 }, z);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    assert.deepEqual([by.cash.tone, by.cash.diff, by.cash.report, by.cash.modpos], ["diff", 20, 8190, 8210]);
    assert.deepEqual([by.zTotal.tone, by.zTotal.diff], ["same", 0]);
    assert.deepEqual([by.zNo.tone, by.zNo.report], ["none", null], "raporda Z no boş");
    assert.deepEqual([by.receipts.tone, by.receipts.diff], ["same", null], "sayı satırında fark yok");
    assert.deepEqual([by.cashOut.tone, by.cashOut.diff], ["info", -30], "bilgi: uyarı değil");
    assert.deepEqual([by.cashIn.tone, by.cashIn.report, by.cashIn.diff], ["same", 0, 0], "girilmeyen giren 0");
    assert.deepEqual([by.expectedCash.tone, by.expectedCash.diff], ["same", 0]);
    assert.deepEqual([by.cashDiff.tone, by.cashDiff.diff], ["info", 0.5]);
    assert.deepEqual([by.countedCash.tone, by.openingCash.tone], ["same", "same"]);
    // Raporun olması gereken nakdi verilmediyse satır "none"
    assert.equal(modposCompare(same, z).find((r) => r.key === "expectedCash")?.tone, "none");
    // Açık günde föyün sayımı yok: satır "none"
    const acik = modposCompare({ ...same, countedCash: 1 }, foyZ(foyOf("acik-gun"))!);
    assert.equal(acik.find((r) => r.key === "countedCash")?.tone, "none");
  });
});

// ---------------------------------------------------------------- gecmis.ts: saklanan föyün saat metinleri

test("gecmis.ts: modposDayText, timeText", () => {
  const NOW = new Date("2026-11-03T09:00:00+03:00");
  assert.equal(plain(modposDayText("2026-11-02", NOW)), "2 Kasım");
  assert.equal(plain(modposDayText("2025-11-02", NOW)), "2 Kasım 2025");
  assert.equal(timeText("2026-11-03T05:01:00.000Z", NOW), "bugün 08:01");
  assert.equal(timeText("2026-11-02T20:10:00.000Z", NOW), "dün 23:10");
  assert.equal(timeText("2026-11-02T21:10:00.000Z", NOW), "bugün 00:10", "TR gece yarısı");
  assert.equal(plain(timeText("2026-10-20T05:00:00.000Z", NOW)), "20 Ekim 08:00");
  assert.equal(timeText("bozuk", NOW), "bilinmeyen bir anda");
});

// Yerel doğrulama yardımcısı: `todayTR` testte kullanılan saat diliminin TR olduğunu gösterir
test("TR günü: Europe/Istanbul (yaz saati yok, +03:00)", () => {
  assert.equal(todayTR(new Date("2026-11-02T21:00:00Z")), "2026-11-03");
  assert.equal(todayTR(new Date("2026-07-01T20:59:59Z")), "2026-07-01");
});
