// Dosyadan açılış sayımı (KP-48c; docs/MAGAZA-STOK.md › Dosyadan açılış sayımı): saf kurallar ve kaynak denetimleri.
//
// başlık     Şablon başlıkları (EN/TR), eş adlar ve "(…)" eki; yok sayılan sütun; aynı alana iki sütun; eksik sütun
// zaman      ISO ofsetli ve Z'li; ofsetsiz an şubenin saat diliminde (yaz saatli dilim dahil); gün önce; yalnız tarih hata;
//            12'den büyük ay; gelecek hata, alt sınır yok, bir yıldan eski uyarı; XLSX tarih hücresi saatiyle
// adet       1…1.000.000 tam sayı; sıfır uyarı; eksi, kesirli, binlik ayırıcılı ve metin hata
// plan       bilinmeyen barkodun nedeni; stok kodu yedeği (görünmeyen karakterli barkod hücresi boş sayılır); adetle
//            sayılmayan birim; aynı ürün birden çok satırda (toplanır); belgedeki toplam sınırı; zaten sayılmış ve bölüm
//            dışı uyarısı; aynı dosyanın önceden yazılmış satırı ve geri alındıktan sonra kuşak; belgenin ürün sınırı;
//            önizlemenin sırası
// kimlik     belirleyici olay kimliği (uuid biçimi), dosyanın cihaz anahtarı; planın özü (uyarı öze girmez)
// metin      sorun metinlerinin TR/EN eşliği; İngilizcede Türkçe harf yok; kabul ölçütünün cümlesi
// bitir      dosya cihazı "geride kalan cihaz" uyarısına girmez, listede "File: stock.xlsx"
// kör        yanıt türlerinde ve veri katmanının yanıtlarında beklenen, fark, stok, maliyet, fiyat yok
// ekran      ekran metinlerinin TR/EN eşliği ve eylemin her ret kodunun cümlesi; sekme başlığı; yol (menüye, palete, Yardım'a
//            girmez); sayfanın kapısı (stok.onay, yalnız açılış sayımı); sayım ekranının bağlantısı (tek bayrak, yalnız sayım
//            sürerken); ekranın düzeni (ilk 200 satır, atla kutusu, çift tıklama, aria-live, hata görünür alana kayar)

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { iceSorun } from "../src/lib/perakende/ice-aktarma";
import { csvCoz, tarihSaatHam, type HamHucre } from "../src/lib/perakende/ice-aktarma-dosya";
import {
  dosyaCihazi,
  dosyaCihaziMi,
  geriAlmaTohumu,
  iceSorunundan,
  olayKimligiTohumu,
  onizlemeSirasi,
  SAYIM_DOSYA_ADI_EN_COK,
  SAYIM_DOSYA_ESKI_MS,
  SAYIM_DOSYA_GELECEK_PAYI_MS,
  SAYIM_DOSYA_SATIR_EN_COK,
  SAYIM_DOSYA_SORUNLARI,
  SAYIM_SAYFA_ADLARI,
  SAYIM_SUTUNLARI,
  sayimAdediOku,
  sayimBaslikPuani,
  sayimBaslikSutunu,
  sayimBasliklariTani,
  sayimDosyaAdi,
  sayimDosyaPlani,
  sayimDosyaSablonu,
  sayimPlanOzu,
  sayimSatirlariOku,
  sayimZamaniOku,
  uuidBicimi,
  type OkunanSayimSatiri,
  type OncekiOlay,
  type PlanUrunu,
  type SayimDosyaSorunKodu,
  type SayimPlanBaglami,
} from "../src/lib/perakende/sayim-dosya";
import { MAGAZA_PALETI, NAV_FOOTER, NAV_GROUPS, NAV_TREE } from "../src/components/panel/nav";
import { ekranParaKaydi } from "../src/lib/ekran-para";
import { magazaEkraniMi, malKabulDosyaYolu, sayimDosyaYolu } from "../src/lib/perakende/magaza-ekranlari";
import { SAYIM_DOSYA_HATA_KODLARI } from "../src/lib/perakende/sayim-dosya";
import { sayimDosyaMetinleri, sayimDosyaSayfaBasligi, sayimDosyaSorunMetni, sayimSutunAdi } from "../src/lib/perakende/sayim-dosya-metin";
import { canOpen } from "../src/lib/roles";
import { cihazEtiketi, geridekiCihazlar, type SayimCihazi } from "../src/lib/perakende/sayim-onay";
import { onayMetinleri } from "../src/lib/perakende/sayim-onay-metin";
import { KOR_SAYIM_YASAK_ANAHTARLAR } from "../src/lib/perakende/sayim-ucu";
import { BELGE_SATIR_EN_COK, SATIR_TOPLAM_EN_COK } from "../src/lib/perakende/stok-belgesi";
import { xlsxOku } from "../src/server/tablo/xlsx-oku";

const kok = join(__dirname, "..");
const read = (f: string) => readFileSync(join(kok, f), "utf8");
const sha256 = (v: string | Uint8Array) => createHash("sha256").update(v).digest("hex");

const NAIROBI = "Africa/Nairobi";
const ISTANBUL = "Europe/Istanbul";
const LONDRA = "Europe/London";

/** Okunan zamanın anı (ISO) ya da hata kodu */
function zaman(h: HamHucre, dilim = NAIROBI): string {
  const r = sayimZamaniOku(h, dilim);
  return "hata" in r ? `!${r.hata.kod}` : r.deger.toISOString();
}

function adet(h: HamHucre): number | string {
  const r = sayimAdediOku(h);
  return "hata" in r ? `!${r.hata.kod}` : r.deger;
}

// ---------------------------------------------------------------- Başlık

test("başlık: şablonun EN ve TR başlıkları, eş adlar, büyük/küçük harf, Türkçe harf ve '(…)' eki tanınır", () => {
  const beklenen: [string, string | null][] = [
    ["Barcode", "barkod"],
    ["barkod", "barkod"],
    ["EAN", "barkod"],
    ["GTIN", "barkod"],
    ["SKU", "sku"],
    ["Stok kodu", "sku"],
    ["STOCK CODE", "sku"],
    ["Quantity", "adet"],
    ["Adet", "adet"],
    ["Qty", "adet"],
    ["Count", "adet"],
    ["Miktar", "adet"],
    ["Counted at", "zaman"],
    ["Counted at (Nairobi)", "zaman"],
    ["Sayım zamanı", "zaman"],
    ["SAYIM ZAMANI", "zaman"],
    ["Date", "zaman"],
    ["Tarih", "zaman"],
    ["Section", "bolum"],
    ["Bölüm", "bolum"],
    ["Raf", "bolum"],
    ["Location", "bolum"],
    ["Name", null],
    ["Expected", null],
    ["", null],
  ];
  for (const [b, s] of beklenen) assert.equal(sayimBaslikSutunu(b), s, `"${b}" başlığı`);
  assert.equal(sayimBaslikPuani(["Barcode", "Quantity", "Counted at", "Name"]), 3, "tanınan sütun puanı");
});

test("başlık: tanınmayan sütun yok sayılır ve listelenir; BOM'lu ilk başlık tanınır; boş başlık sessiz", () => {
  const t = sayimBasliklariTani(["\ufeffBarcode", "Name", "Quantity", "", "Counted at", "Expected", "Section"]);
  assert.deepEqual(t.hatalar, [], "hata yok");
  assert.deepEqual(t.sutunlar, ["barkod", null, "adet", null, "zaman", null, "bolum"], "sütunların yeri");
  assert.deepEqual(t.yokSayilan, ["Name", "Expected"], "yok sayılan sütunlar");
});

test("başlık: aynı alana iki sütun, tarih ve saat ayrı sütunda, eksik sütunlar ve hiç tanınmayan başlık dosya hatası", () => {
  const kodlar = (b: string[]) => sayimBasliklariTani(b).hatalar.map((h) => h.kod);
  assert.deepEqual(kodlar(["Barcode", "EAN", "Qty", "Counted at"]), ["cift_sutun"], "iki barkod sütunu");
  const cift = sayimBasliklariTani(["Barcode", "EAN", "Qty", "Counted at"]).hatalar[0];
  assert.deepEqual(cift.param, { sutun: "barkod", sutunlar: "A, B" }, "iki sütunun harfleri");
  assert.deepEqual(kodlar(["Barcode", "Qty", "Date", "Time"]), ["zaman_iki_sutun"], "tarih ve saat ayrı sütunda");
  assert.deepEqual(kodlar(["Name", "Qty", "Counted at"]), ["kod_sutunu_yok"], "barkod da stok kodu da yok");
  assert.deepEqual(kodlar(["SKU", "Counted at"]), ["adet_sutunu_yok"], "adet yok");
  assert.deepEqual(kodlar(["Barcode", "Qty"]), ["zaman_sutunu_yok"], "sayım zamanı yok");
  assert.deepEqual(kodlar(["Name", "Price"]), ["baslik_yok"], "hiçbir sütun tanınmıyor");
  assert.deepEqual(kodlar(["SKU", "Qty", "Counted at"]), [], "stok kodu tek başına yeter");
  for (const k of ["cift_sutun", "zaman_iki_sutun", "kod_sutunu_yok", "adet_sutunu_yok", "zaman_sutunu_yok", "baslik_yok"] as const) {
    assert.ok(SAYIM_DOSYA_SORUNLARI[k].dosya && SAYIM_DOSYA_SORUNLARI[k].seviye === "hata", `${k} dosya hatası`);
  }
});

test("şablon: iki dilin başlık satırı CSV okuyucusundan geçer ve beş sütunu sırasıyla tanır", () => {
  for (const dil of ["en", "tr"]) {
    const sablon = sayimDosyaSablonu(dil);
    assert.ok(sablon.startsWith("\ufeff"), `${dil}: UTF-8 BOM'lu`);
    const c = csvCoz(sablon.slice(1) + "8690000000001,,3,2026-12-13 09:30,\r\n", sayimBaslikPuani);
    assert.ok(!("hata" in c), `${dil}: CSV okunur`);
    if ("hata" in c) return;
    const t = sayimBasliklariTani(c.basliklar);
    assert.deepEqual(t.hatalar, [], `${dil}: başlık hatası yok`);
    assert.deepEqual(t.sutunlar, [...SAYIM_SUTUNLARI], `${dil}: sütunlar şablon sırasıyla`);
  }
  assert.equal(sayimDosyaSablonu("en"), "\ufeffBarcode,SKU,Quantity,Counted at,Section\r\n", "EN şablonu");
  assert.equal(sayimDosyaSablonu("tr"), "\ufeffBarkod,Stok kodu,Adet,Sayım zamanı,Bölüm\r\n", "TR şablonu");
});

test("CSV okuyucusunun satır sınırı çağırana göre: sayımda 20.000, KP-21'de değişmez", () => {
  const govde = (n: number) => "Barcode,Qty,Counted at\n" + Array.from({ length: n }, (_, i) => `${i},1,2026-12-13 09:30`).join("\n");
  const az = csvCoz(govde(4), sayimBaslikPuani, 3);
  assert.ok("hata" in az && az.hata.kod === "cok_satir", "3 satır sınırında 4 satır cok_satir");
  assert.ok(!("hata" in csvCoz(govde(3), sayimBaslikPuani, 3)), "3 satır geçer");
  const sayim = csvCoz(govde(SAYIM_DOSYA_SATIR_EN_COK), sayimBaslikPuani, SAYIM_DOSYA_SATIR_EN_COK);
  assert.ok(!("hata" in sayim) && sayim.satirlar.length === SAYIM_DOSYA_SATIR_EN_COK, "20.000 satır okunur");
  assert.deepEqual(iceSorunundan(iceSorun("cok_satir", { param: { en: 5000 } })), { kod: "cok_satir", seviye: "hata", param: { en: SAYIM_DOSYA_SATIR_EN_COK } }, "sınır bu işin sınırıyla");
  assert.equal(iceSorunundan(iceSorun("sema")).kod, "dosya_acilmadi", "tanınmayan sorun dosya okunamadı");
  assert.equal(iceSorunundan(iceSorun("kodlama_1252")).kod, "kodlama_1252", "aynı adlı not");
});

// ---------------------------------------------------------------- Zaman

test("zaman: ISO ofsetli ve Z'li an olduğu gibi; ofsetsiz an şubenin saat diliminde", () => {
  assert.equal(zaman("2026-12-13T06:30:00Z"), "2026-12-13T06:30:00.000Z", "Z");
  assert.equal(zaman("2026-12-13T09:30:00+03:00"), "2026-12-13T06:30:00.000Z", "+03:00");
  assert.equal(zaman("2026-12-13T09:30+0300"), "2026-12-13T06:30:00.000Z", "+0300, saniyesiz");
  assert.equal(zaman("2026-12-13 04:30:00-02"), "2026-12-13T06:30:00.000Z", "-02, boşluklu");
  assert.equal(zaman("2026-12-13T09:30:00.250+03:00"), "2026-12-13T06:30:00.000Z", "kesirli saniye atılır");
  assert.equal(zaman("2026-12-13T09:30:00+15:00"), "!zaman_gecersiz", "+15:00 ofset yok");
  // Ofsetsiz: Nairobi ve İstanbul UTC+3
  assert.equal(zaman("2026-12-13 09:30"), "2026-12-13T06:30:00.000Z", "Nairobi, saniyesiz");
  assert.equal(zaman("2026-12-13T09:30:15"), "2026-12-13T06:30:15.000Z", "T'li, saniyeli");
  assert.equal(zaman("2026-1-5 9:05", ISTANBUL), "2026-01-05T06:05:00.000Z", "tek haneli ay, gün ve saat");
  assert.equal(zaman("  2026-12-13   09:30  "), "2026-12-13T06:30:00.000Z", "fazla boşluk");
});

test("zaman: gün önce yazılır (GG/AA/YYYY ve GG.AA.YYYY); 12'den büyük ay ayrı hata; geçersiz gün ve saat", () => {
  assert.equal(zaman("13/12/2026 09:30"), "2026-12-13T06:30:00.000Z", "eğik çizgi");
  assert.equal(zaman("13.12.2026 09:30:15"), "2026-12-13T06:30:15.000Z", "nokta, saniyeli");
  assert.equal(zaman("13/12/2026, 09:30"), "2026-12-13T06:30:00.000Z", "virgüllü");
  assert.equal(zaman("05/01/2026 09:30"), "2026-01-05T06:30:00.000Z", "5 Ocak (ay önce değil)");
  assert.equal(zaman("12/13/2026 09:30"), "!zaman_gun_ay", "ay önce yazılmış");
  assert.equal(zaman("13/12.2026 09:30"), "!zaman_gecersiz", "karışık ayırıcı");
  assert.equal(zaman("31/02/2026 09:30"), "!zaman_gecersiz", "31 Şubat");
  assert.equal(zaman("2026-02-29 09:30"), "!zaman_gecersiz", "artık olmayan yılda 29 Şubat");
  assert.equal(zaman("2028-02-29 09:30"), "2028-02-29T06:30:00.000Z", "artık yılda 29 Şubat");
  assert.equal(zaman("2026-12-13 24:00"), "!zaman_gecersiz", "saat 24");
  assert.equal(zaman("2026-12-13 09:60"), "!zaman_gecersiz", "dakika 60");
});

test("zaman: yalnız tarih hata (saat eklenmeli); boş hücre, metin, sayı ve yıl aralığı dışı", () => {
  for (const t of ["2026-12-13", "13/12/2026", "13.12.2026"]) assert.equal(zaman(t), "!zaman_saatsiz", `"${t}"`);
  assert.equal(zaman({ d: "2026-12-13" }), "!zaman_saatsiz", "XLSX'in saatsiz tarih hücresi");
  assert.equal(zaman(null), "!zaman_yok", "boş hücre");
  assert.equal(zaman("   "), "!zaman_yok", "boşluk");
  assert.equal(zaman("yesterday 9am"), "!zaman_gecersiz", "metin");
  assert.equal(zaman({ n: 46369.4 }), "!zaman_gecersiz", "tarih biçimsiz seri sayı");
  assert.equal(zaman({ b: true }), "!zaman_gecersiz", "doğru/yanlış");
  assert.equal(zaman("1999-12-31 10:00"), "!zaman_gecersiz", "2000'den önce");
  assert.equal(zaman("2101-01-01 10:00"), "!zaman_gecersiz", "2100'den sonra");
  const r = sayimZamaniOku("13/12/2026", NAIROBI);
  assert.ok("hata" in r && r.hata.deger === "13/12/2026", "hücrenin metni sorunda");
});

test("zaman: yaz saatli dilimde ofsetsiz an o günün farkıyla (Londra: yazın +1, kışın +0)", () => {
  assert.equal(zaman("2026-07-01 12:00", LONDRA), "2026-07-01T11:00:00.000Z", "yaz saati");
  assert.equal(zaman("2026-01-15 12:00", LONDRA), "2026-01-15T12:00:00.000Z", "kış saati");
  assert.equal(zaman("2026-03-29 03:00", LONDRA), "2026-03-29T02:00:00.000Z", "geçişin ardından");
  assert.equal(zaman("2026-10-25 03:00", LONDRA), "2026-10-25T03:00:00.000Z", "geri dönüşün ardından");
  // Aynı duvar saati üç dilimde
  assert.equal(zaman("2026-12-13 09:30", ISTANBUL), "2026-12-13T06:30:00.000Z", "İstanbul");
  assert.equal(zaman("2026-12-13 09:30", "UTC"), "2026-12-13T09:30:00.000Z", "UTC");
});

test("zaman: XLSX tarih hücresi saatiyle okunur (hücredeki duvar saati şubenin diliminde)", () => {
  // exceljs tarih hücresinin duvar saatini UTC parçalarına koyar
  const d = new Date(Date.UTC(2026, 11, 13, 9, 30, 0));
  assert.deepEqual(tarihSaatHam(d, "dd/mm/yyyy hh:mm"), { d: "2026-12-13T09:30:00" }, "saatli biçim");
  assert.deepEqual(tarihSaatHam(d, "[$-409]m/d/yy h:mm AM/PM;@"), { d: "2026-12-13T09:30:00" }, "AM/PM biçimi");
  assert.deepEqual(tarihSaatHam(d, "dd/mm/yyyy"), { d: "2026-12-13" }, "yalnız tarih biçimi saati atar");
  assert.deepEqual(tarihSaatHam(d, '"saat" dd/mm/yyyy'), { d: "2026-12-13" }, "tırnaktaki h ve s biçim değil");
  assert.deepEqual(tarihSaatHam(new Date(Date.UTC(2026, 11, 13)), null), { d: "2026-12-13" }, "biçimsiz gece yarısı tarih");
  assert.deepEqual(tarihSaatHam(new Date(Date.UTC(2026, 11, 13, 9, 29, 59, 600)), null), { d: "2026-12-13T09:30:00" }, "saniyeye yuvarlanır");
  assert.deepEqual(tarihSaatHam({ formula: "NOW()", result: d }, "yyyy-mm-dd hh:mm"), { d: "2026-12-13T09:30:00" }, "formülün sonucu");
  assert.deepEqual(tarihSaatHam(new Date(Number.NaN), null), { d: "?" }, "bozuk tarih");
  assert.equal(tarihSaatHam("2026-12-13", null), null, "metin tarih hücresi değil");
  assert.equal(zaman({ d: "2026-12-13T09:30:00" }), "2026-12-13T06:30:00.000Z", "Nairobi duvar saati");
  assert.equal(zaman({ d: "?" }), "!zaman_gecersiz", "bozuk tarih hücresi");
});

test("XLSX: sayım sayfası adıyla bulunur, tarih hücresi saatiyle, barkod metin ve adet sayı olarak okunur", async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Notes").addRow(["bu sayfa okunmaz"]);
  const ws = wb.addWorksheet("Count");
  ws.addRow(["Barcode", "Quantity", "Counted at", "Section"]);
  const r = ws.addRow(["0012345678905", 7, new Date(Date.UTC(2026, 11, 13, 9, 30, 0)), "Raf A"]);
  r.getCell(3).numFmt = "dd/mm/yyyy hh:mm";
  ws.addRow([8690000000001, 2, new Date(Date.UTC(2026, 11, 13, 0, 0, 0)), null]).getCell(3).numFmt = "dd/mm/yyyy";
  const bayt = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  const x = await xlsxOku(bayt, { satirEnCok: SAYIM_DOSYA_SATIR_EN_COK, sayfaAdlari: SAYIM_SAYFA_ADLARI, tarihSaat: true });
  assert.ok(!("hata" in x), "XLSX okunur");
  if ("hata" in x) return;
  assert.deepEqual(
    x.notlar.map((n) => n.kod),
    ["okunan_sayfa"],
    "ilk sayfa değil, sayım sayfası okundu",
  );
  const t = sayimBasliklariTani(x.basliklar);
  const o = sayimSatirlariOku(x, t.sutunlar, NAIROBI);
  assert.ok(!("hata" in o), "satırlar okunur");
  if ("hata" in o) return;
  assert.equal(o.satirlar[0].barkod, "0012345678905", "baştaki sıfırlar metinde korunur");
  assert.equal(o.satirlar[0].adet, 7, "adet");
  assert.equal(o.satirlar[0].an?.toISOString(), "2026-12-13T06:30:00.000Z", "hücrenin duvar saati Nairobi'de");
  assert.equal(o.satirlar[0].bolum, "Raf A", "bölüm");
  assert.equal(o.satirlar[1].barkod, "8690000000001", "sayı barkod");
  assert.deepEqual(
    o.satirlar[1].sorunlar.map((s) => s.kod),
    ["zaman_saatsiz"],
    "saatsiz tarih biçimi hata",
  );
  assert.deepEqual(
    o.notlar.map((n) => n.kod),
    ["sayi_hucresi_kod"],
    "sayı barkod notu",
  );
});

// ---------------------------------------------------------------- Adet

test("adet: 1…1.000.000 tam sayı; '12.0' ve '12,00' kabul; sıfır okunur (planda uyarı)", () => {
  assert.equal(adet("12"), 12, "metin");
  assert.equal(adet({ n: 12 }), 12, "sayı hücresi");
  assert.equal(adet(" 12 "), 12, "boşluklu");
  assert.equal(adet("12.0"), 12, "sıfır ondalıklı");
  assert.equal(adet("12,00"), 12, "virgüllü sıfır ondalıklı");
  assert.equal(adet("0"), 0, "sıfır");
  assert.equal(adet({ n: 0 }), 0, "sıfır sayı hücresi");
  assert.equal(adet(String(SATIR_TOPLAM_EN_COK)), SATIR_TOPLAM_EN_COK, "üst sınır");
  assert.equal(adet(String(SATIR_TOPLAM_EN_COK + 1)), "!adet_cok", "üst sınırın üstü");
  assert.equal(adet({ n: 2_000_000 }), "!adet_cok", "sayı hücresinde üst sınırın üstü");
});

test("adet: eksi, kesirli, binlik ayırıcılı, metin ve boş hücre hata", () => {
  assert.equal(adet("-1"), "!adet_eksi", "eksi");
  assert.equal(adet("−3"), "!adet_eksi", "Unicode eksi");
  assert.equal(adet("(4)"), "!adet_eksi", "muhasebe parantezi");
  assert.equal(adet({ n: -1 }), "!adet_eksi", "eksi sayı hücresi");
  assert.equal(adet("2.5"), "!adet_kesirli", "noktalı kesir");
  assert.equal(adet("2,5"), "!adet_kesirli", "virgüllü kesir");
  assert.equal(adet(".5"), "!adet_kesirli", "başı noktalı kesir");
  assert.equal(adet({ n: 2.5 }), "!adet_kesirli", "kesirli sayı hücresi");
  assert.equal(adet("1,200"), "!adet_binlik", "virgül binlik");
  assert.equal(adet("1.200"), "!adet_binlik", "nokta binlik");
  assert.equal(adet("1 200"), "!adet_binlik", "boşluk binlik");
  assert.equal(adet("1\u00a0200\u00a0000"), "!adet_binlik", "bölünmez boşluk binlik");
  assert.equal(adet("twelve"), "!adet_gecersiz", "metin");
  assert.equal(adet("12 pcs"), "!adet_gecersiz", "birimli");
  assert.equal(adet({ b: true }), "!adet_gecersiz", "doğru/yanlış");
  assert.equal(adet({ e: "#N/A" }), "!adet_gecersiz", "hata değeri");
  assert.equal(adet(null), "!adet_yok", "boş");
  assert.equal(adet(""), "!adet_yok", "boş metin");
  const r = sayimAdediOku("1,200");
  assert.ok("hata" in r && r.hata.deger === "1,200", "hücrenin metni sorunda");
});

// ---------------------------------------------------------------- Satırların okunması

const SUTUNLAR = ["barkod", "sku", "adet", "zaman", "bolum"] as const;

function oku(satirlar: HamHucre[][], dilim = NAIROBI): OkunanSayimSatiri[] {
  const r = sayimSatirlariOku({ satirlar: satirlar.map((h, i): [number, HamHucre[]] => [i + 2, h]) }, [...SUTUNLAR], dilim);
  if ("hata" in r) throw new Error(r.hata.kod);
  return r.satirlar;
}

test("satırlar: boş satır atlanır (satır no dosyadaki); bozuk kod hücreleri ve bölüm; hiç satır yoksa veri_yok", () => {
  const r = sayimSatirlariOku(
    {
      satirlar: [
        [2, ["8690000000001", null, "1", "2026-12-13 09:30", null]],
        [3, [null, null, null, null, null]],
        [4, ["  ", "", "", "", ""]],
        [5, ["8.69E+12", null, "1", "2026-12-13 09:30", null]],
        [6, [{ n: 1234567, g: 13 }, null, "1", "2026-12-13 09:30", null]],
        [7, [{ n: 1.5 }, null, "1", "2026-12-13 09:30", null]],
        [8, [{ u: "8".repeat(90) }, null, "1", "2026-12-13 09:30", null]],
        [9, ["8".repeat(81), null, "1", "2026-12-13 09:30", null]],
        [10, [null, null, "1", "2026-12-13 09:30", null]],
        [11, ["8690000000001", null, "1", "2026-12-13 09:30", "x".repeat(41)]],
        [12, ["\u200b8690000000001\u200b", null, "1", "2026-12-13 09:30", "  Raf   A  "]],
      ],
    },
    [...SUTUNLAR],
    NAIROBI,
  );
  assert.ok(!("hata" in r), "okunur");
  if ("hata" in r) return;
  const kodlar = new Map(r.satirlar.map((s) => [s.satir, s.sorunlar.map((x) => x.kod)]));
  assert.deepEqual([...kodlar.keys()], [2, 5, 6, 7, 8, 9, 10, 11, 12], "boş satırlar atlandı, no dosyadaki");
  assert.deepEqual(kodlar.get(2), [], "geçerli");
  assert.deepEqual(kodlar.get(5), ["bilimsel_gosterim"], "bilimsel gösterim");
  assert.deepEqual(kodlar.get(6), [], "sıfır dolgulu sayı");
  assert.equal(r.satirlar[2].barkod, "0000001234567", "dolgu korunur");
  assert.deepEqual(kodlar.get(7), ["sayi_kod"], "kesirli sayı kod");
  assert.deepEqual(kodlar.get(8), ["barkod_uzun"], "kesik uzun hücre");
  assert.deepEqual(kodlar.get(9), ["barkod_uzun"], "81 karakter");
  assert.deepEqual(kodlar.get(10), ["kod_yok"], "barkod da stok kodu da yok");
  assert.deepEqual(kodlar.get(11), ["bolum_gecersiz"], "41 karakterlik bölüm");
  assert.equal(r.satirlar[8].barkod, "8690000000001", "görünmeyen karakter atılır");
  assert.equal(r.satirlar[8].bolum, "Raf A", "bölümün boşlukları düzelir");
  assert.equal(r.satirlar[3].barkodHam, "1.5", "bozuk hücrenin metni önizlemede");
  assert.deepEqual(r.notlar, [{ kod: "sayi_hucresi_kod", seviye: "not", param: { sayi: 1 } }], "bir sayı kod notu");
  const bos = sayimSatirlariOku({ satirlar: [[2, [null, "", null, null, null]]] }, [...SUTUNLAR], NAIROBI);
  assert.ok("hata" in bos && bos.hata.kod === "veri_yok", "yalnız boş satır veri_yok");
});

// ---------------------------------------------------------------- Plan

const SIMDI = new Date("2026-12-13T12:00:00Z");
const BELGE = 41;
const DOSYA = sha256("stock.xlsx baytları");

const URUNLER: Record<string, PlanUrunu & { barkod: string | null; sku: string | null }> = {
  a: { id: 1, ad: "Tişört", satisBirimi: "adet", kategoriYolu: "Giyim > Tişört", barkod: "8690000000001", sku: "TS-1" },
  b: { id: 2, ad: "Kumaş", satisBirimi: "metre", kategoriYolu: "Giyim > Kumaş", barkod: "8690000000002", sku: "KM-1" },
  c: { id: 3, ad: "Kupa", satisBirimi: "adet", kategoriYolu: "Ev > Mutfak", barkod: null, sku: "KUPA-1" },
  d: { id: 4, ad: "Çorap", satisBirimi: "cift", kategoriYolu: "Giyim > Çorap", barkod: "8690000000004", sku: null },
};

function baglam(o: Partial<SayimPlanBaglami> = {}): SayimPlanBaglami {
  const urunler = Object.values(URUNLER);
  return {
    barkodla: new Map(urunler.filter((u) => u.barkod).map((u) => [u.barkod!, u])),
    skuyla: new Map(urunler.filter((u) => u.sku).map((u) => [u.sku!, u])),
    mevcut: new Map(),
    kapsam: null,
    oncekiler: new Map(),
    kimlik: (satir, kusak) => uuidBicimi(sha256(olayKimligiTohumu(BELGE, DOSYA, satir, kusak))),
    simdi: SIMDI,
    ...o,
  };
}

const AN = "2026-12-13 09:30";
/** Dosyanın önceden yazılmış olayı (belgede saklanan ürünü ve barkoduyla) */
const yazili = (urun: PlanUrunu | null, barkod: string | null, ek: Partial<OncekiOlay> = {}): OncekiOlay => ({ geriAlindi: false, elle: false, urun, barkod, ...ek });

test("plan: bilinmeyen barkod yazılmaz, nedeni kabul ölçütünün cümlesi; arşivdeki ürün de katalogda sayılır", () => {
  const p = sayimDosyaPlani(oku([["8690000009999", null, "3", AN, null]]), baglam());
  const x = p.satirlar[0];
  assert.equal(x.durum, "hata", "hata");
  assert.equal(x.yazilir, false, "yazılmaz");
  assert.deepEqual(
    x.sorunlar.map((s) => s.kod),
    ["bilinmeyen_barkod"],
    "nedeni",
  );
  assert.equal(sayimDosyaSorunMetni(x.sorunlar[0], "en"), "Unknown barcode: not in this shop's catalogue", "EN cümlesi");
  assert.equal(sayimDosyaSorunMetni(x.sorunlar[0], "tr"), "Bilinmeyen barkod: bu mağazanın kataloğunda yok", "TR cümlesi");
  assert.equal(x.kod, "8690000009999", "kod önizlemede");
  assert.equal(p.sayilar.hata, 1, "hata sayısı");
  assert.equal(p.sayilar.atlanan, 1, "atlanan");
});

test("plan: barkod boşsa stok koduyla eşlenir (büyük harf); barkod doluysa stok koduna düşmez; ikisi de yoksa hata", () => {
  const p = sayimDosyaPlani(
    oku([
      [null, "kupa-1", "2", AN, null],
      ["8690000009999", "KUPA-1", "2", AN, null],
      [null, "YOK-1", "2", AN, null],
      ["8.69E+12", "KUPA-1", "2", AN, null],
    ]),
    baglam(),
  );
  const [sku, barkodlu, yok, bozuk] = p.satirlar;
  assert.equal(sku.durum, "gecerli", "stok koduyla eşlendi");
  assert.equal(sku.kodTuru, "sku", "kod türü stok kodu");
  assert.equal(sku.kod, "KUPA-1", "stok kodunun saklanan hali");
  assert.equal(sku.urunId, 3, "ürün");
  assert.equal(sku.barkod, null, "olayın barkodu boş (ürün kimliği yeter)");
  assert.deepEqual(
    barkodlu.sorunlar.map((s) => s.kod),
    ["bilinmeyen_barkod"],
    "barkod doluysa stok koduna düşmez",
  );
  assert.deepEqual(
    yok.sorunlar.map((s) => s.kod),
    ["bilinmeyen_sku"],
    "bilinmeyen stok kodu",
  );
  assert.deepEqual(
    bozuk.sorunlar.map((s) => s.kod),
    ["bilimsel_gosterim"],
    "bozuk barkod hücresi stok koduna düşmez",
  );
  assert.equal(bozuk.kod, "8.69E+12", "bozuk hücrenin metni önizlemede");
});

test("plan: yalnız görünmeyen karakterli barkod hücresi boştur: stok koduyla eşlenir, o da yoksa hata; 'geçerli ama yazılmaz' satır kalmaz", () => {
  // Web ya da PDF'ten kopyalanmış hücre: sıfır genişlikli boşluk, yumuşak tire, sıfır genişlikli ayırıcı (JS trim bunları silmez)
  const csv = ["Barcode,SKU,Quantity,Counted at", "​,KUPA-1,4,2026-12-13 09:30", "­,KUPA-1,2,2026-12-13 09:30", ",KUPA-1,1,2026-12-13 09:30", "‌​,,3,2026-12-13 09:30", "​,YOK-9,3,2026-12-13 09:30"].join("\r\n");
  const c = csvCoz(csv, sayimBaslikPuani, SAYIM_DOSYA_SATIR_EN_COK);
  assert.ok(!("hata" in c), "CSV okunur");
  if ("hata" in c) return;
  const t = sayimBasliklariTani(c.basliklar);
  const r = sayimSatirlariOku(c, t.sutunlar, NAIROBI);
  assert.ok(!("hata" in r), "satırlar okunur");
  if ("hata" in r) return;
  assert.deepEqual(
    r.satirlar.map((x) => x.barkodHam),
    [null, null, null, null, null],
    "görünmeyen karakterli hücre boş sayılır",
  );
  const p = sayimDosyaPlani(r.satirlar, baglam());
  const [zwsp, tire, bos, kodsuz, bilinmeyen] = p.satirlar;
  for (const [ad, x] of [
    ["sıfır genişlikli boşluk", zwsp],
    ["yumuşak tire", tire],
    ["boş hücre", bos],
  ] as const) {
    assert.equal(x.kodTuru, "sku", `${ad}: stok koduna düşer`);
    assert.equal(x.ad, "Kupa", `${ad}: ürün eşlendi`);
    assert.equal(x.durum, "gecerli", `${ad}: geçerli`);
    assert.equal(x.yazilir, true, `${ad}: yazılır`);
  }
  assert.deepEqual(
    kodsuz.sorunlar.map((s) => s.kod),
    ["kod_yok"],
    "stok kodu da yoksa nedeniyle hata",
  );
  assert.deepEqual(
    bilinmeyen.sorunlar.map((s) => s.kod),
    ["bilinmeyen_sku"],
    "stok kodu katalogda yoksa nedeniyle hata",
  );
  assert.deepEqual({ gecerli: p.sayilar.gecerli, hata: p.sayilar.hata, yazilacak: p.sayilar.yazilacak, atlanan: p.sayilar.atlanan }, { gecerli: 3, hata: 2, yazilacak: 3, atlanan: 2 }, "sayılar");
  // Güvence: okuyucudan geçmemiş, barkodu boş ama hücresi dolu ve sorunsuz satır da nedensiz kalmaz
  const elle: OkunanSayimSatiri = { satir: 9, barkodHam: "​", barkod: null, barkodNorm: null, barkodSayi: false, sku: "KUPA-1", adet: 4, an: new Date("2026-12-13T06:30:00Z"), bolum: null, sorunlar: [] };
  const g = sayimDosyaPlani([elle], baglam()).satirlar[0];
  assert.equal(g.durum, "hata", "güvence: hata");
  assert.deepEqual(
    g.sorunlar.map((s) => s.kod),
    ["kod_yok"],
    "güvence: nedeni yazılır",
  );
  for (const x of [...p.satirlar, g]) {
    assert.ok(x.yazilir || x.onceden || x.durum === "hata" || x.adet === 0, `satır ${x.satir}: geçerli ya da uyarılı satır yazılır (sıfır hariç)`);
  }
});

test("plan: adetle sayılmayan birim hata; çift ve paket adetle sayılır", () => {
  const p = sayimDosyaPlani(
    oku([
      ["8690000000002", null, "3", AN, null],
      ["8690000000004", null, "3", AN, null],
    ]),
    baglam(),
  );
  assert.deepEqual(
    p.satirlar[0].sorunlar.map((s) => s.kod),
    ["adetle_sayilmiyor"],
    "metre",
  );
  assert.equal(p.satirlar[1].yazilir, true, "çift adetle sayılır");
});

test("plan: sıfır uyarıdır, yazılmaz, hata sayılmaz; hata yoksa atla gerekmez", () => {
  const p = sayimDosyaPlani(
    oku([
      ["8690000000001", null, "0", AN, null],
      ["8690000000004", null, "2", AN, null],
    ]),
    baglam(),
  );
  const [sifir, iki] = p.satirlar;
  assert.equal(sifir.durum, "uyari", "uyarı");
  assert.equal(sifir.yazilir, false, "yazılmaz");
  assert.deepEqual(
    sifir.sorunlar.map((s) => s.kod),
    ["adet_sifir"],
    "neden",
  );
  assert.equal(iki.yazilir, true, "öbür satır yazılır");
  assert.deepEqual({ hata: p.sayilar.hata, sifir: p.sayilar.sifir, atlanan: p.sayilar.atlanan, yazilacak: p.sayilar.yazilacak }, { hata: 0, sifir: 1, atlanan: 1, yazilacak: 1 }, "sayılar");
  assert.match(sayimDosyaSorunMetni(sifir.sorunlar[0], "en"), /^Zero is not written: products not counted are decided at approval$/, "EN cümlesi");
});

test("plan: aynı ürün birden çok satırda toplanır; belgedeki toplam (önceki olaylar dahil) 1.000.000'u aşan satır hata", () => {
  const p = sayimDosyaPlani(
    oku([
      ["8690000000001", null, "3", AN, "Raf A"],
      ["8690000000001", null, "4", AN, "Raf B"],
      [null, "TS-1", "5", AN, null],
    ]),
    baglam(),
  );
  assert.ok(
    p.satirlar.every((x) => x.yazilir),
    "üç satır da yazılır",
  );
  assert.deepEqual({ urun: p.sayilar.urun, adet: p.sayilar.adet, cokSatirli: p.sayilar.cokSatirli }, { urun: 1, adet: 12, cokSatirli: 1 }, "bir ürün, 12 adet, çok satırlı");
  const sinir = sayimDosyaPlani(
    oku([
      ["8690000000001", null, "5", AN, null],
      ["8690000000001", null, "6", AN, null],
      ["8690000000004", null, String(SATIR_TOPLAM_EN_COK), AN, null],
    ]),
    baglam({ mevcut: new Map([[1, { toplam: SATIR_TOPLAM_EN_COK - 10, baska: SATIR_TOPLAM_EN_COK - 10 }]]) }),
  );
  assert.equal(sinir.satirlar[0].yazilir, true, "toplam 999.995: yazılır");
  assert.deepEqual(
    sinir.satirlar[1].sorunlar.map((s) => s.kod),
    ["toplam_cok"],
    "toplam 1.000.001: hata",
  );
  assert.equal(sinir.satirlar[1].yazilir, false, "aşan satır yazılmaz");
  assert.equal(sinir.satirlar[2].yazilir, true, "başka ürün 1.000.000 adetle yazılır");
});

test("plan: başka kaynaktan zaten sayılmış ürün uyarı (dosya üstüne ekler); kategori sayımının dışı uyarı ve yine yazılır", () => {
  const p = sayimDosyaPlani(
    oku([
      ["8690000000001", null, "2", AN, null],
      [null, "KUPA-1", "2", AN, null],
    ]),
    baglam({ mevcut: new Map([[1, { toplam: 3, baska: 3 }]]), kapsam: ["Giyim"] }),
  );
  const [sayilmis, disarida] = p.satirlar;
  assert.equal(sayilmis.durum, "uyari", "zaten sayılmış uyarı");
  assert.equal(sayilmis.yazilir, true, "yine yazılır");
  assert.deepEqual(sayilmis.sorunlar, [{ kod: "zaten_sayilmis", seviye: "uyari", param: { sayilan: 3 } }], "sayılan adet");
  assert.equal(sayimDosyaSorunMetni(sayilmis.sorunlar[0], "en"), "Already counted in this count: 3. The file adds to it", "EN cümlesi");
  assert.deepEqual(
    disarida.sorunlar.map((s) => s.kod),
    ["kapsam_disi"],
    "bölümün dışında",
  );
  assert.equal(disarida.yazilir, true, "telefon gibi kabul edilir");
  // Yalnız bu dosyadan sayılmış (toplam var, başka yok) uyarı almaz
  const kendi = sayimDosyaPlani(oku([["8690000000001", null, "2", AN, null]]), baglam({ mevcut: new Map([[1, { toplam: 2, baska: 0 }]]) }));
  assert.equal(kendi.satirlar[0].durum, "gecerli", "yalnız bu dosyanın olayı uyarı değil");
});

test("plan: gelecek (5 dakikadan sonrası) hata; alt sınır yok (belgenin açılışından önceki an geçerli); bir yıldan eski uyarı", () => {
  const an = (ms: number) => new Date(SIMDI.getTime() + ms).toISOString();
  const p = sayimDosyaPlani(
    oku([
      ["8690000000001", null, "1", an(SAYIM_DOSYA_GELECEK_PAYI_MS + 60_000), null],
      ["8690000000001", null, "1", an(SAYIM_DOSYA_GELECEK_PAYI_MS - 60_000), null],
      ["8690000000001", null, "1", an(-10 * 24 * 3_600_000), null],
      ["8690000000001", null, "1", an(-SAYIM_DOSYA_ESKI_MS - 3_600_000), null],
    ]),
    baglam(),
  );
  const [gelecek, pay, gecen, eski] = p.satirlar;
  assert.deepEqual(
    gelecek.sorunlar.map((s) => s.kod),
    ["zaman_gelecek"],
    "6 dakika sonra",
  );
  assert.equal(gelecek.yazilir, false, "gelecek yazılmaz");
  assert.equal(pay.durum, "gecerli", "4 dakika sonra (saat farkı payı) geçerli");
  assert.equal(gecen.durum, "gecerli", "10 gün önce geçerli (alt sınır yok)");
  assert.deepEqual(
    eski.sorunlar.map((s) => s.kod),
    ["zaman_eski"],
    "bir yıldan eski",
  );
  assert.equal(eski.yazilir, true, "eski an uyarıyla yazılır");
  assert.equal(p.sayilar.enErken, an(-SAYIM_DOSYA_ESKI_MS - 3_600_000), "en erken an yazılanlardan");
  assert.equal(p.sayilar.enGec, an(SAYIM_DOSYA_GELECEK_PAYI_MS - 60_000), "en geç an yazılanlardan");
});

test("plan: aynı dosyanın önceden yazılmış satırı yeniden yazılmaz; geri alınmış satır bir sonraki kuşakla yazılır", () => {
  const satirlar = oku([
    ["8690000000001", null, "2", AN, null],
    ["8690000000004", null, "3", AN, null],
  ]);
  const k = baglam().kimlik;
  // Satır 2 önceden yazıldı (geri alınmadı), satır 3 yazılıp geri alındı
  const p = sayimDosyaPlani(
    satirlar,
    baglam({
      oncekiler: new Map([
        [k(2, 0), yazili(URUNLER.a, "8690000000001")],
        [k(3, 0), yazili(URUNLER.d, "8690000000004", { geriAlindi: true })],
      ]),
    }),
  );
  const [onceden, yeniden] = p.satirlar;
  assert.equal(onceden.onceden, true, "önceden yazıldı");
  assert.equal(onceden.yazilir, false, "yeniden yazılmaz");
  assert.equal(onceden.id, k(2, 0), "kimliği aynı");
  assert.equal(yeniden.yazilir, true, "geri alınmış satır yeniden yazılır");
  assert.equal(yeniden.id, k(3, 1), "bir sonraki kuşak");
  assert.deepEqual({ onceden: p.sayilar.onceden, yazilacak: p.sayilar.yazilacak, atlanan: p.sayilar.atlanan }, { onceden: 1, yazilacak: 1, atlanan: 0 }, "sayılar");
  // Kuşak 1 de yazılmışsa (ikinci yüklemeden sonra) önceden
  const iki = sayimDosyaPlani(
    satirlar,
    baglam({
      oncekiler: new Map([
        [k(3, 0), yazili(URUNLER.d, "8690000000004", { geriAlindi: true })],
        [k(3, 1), yazili(URUNLER.d, "8690000000004")],
      ]),
    }),
  );
  assert.equal(iki.satirlar[1].onceden, true, "kuşak 1 yazılmış");
  assert.equal(iki.satirlar[1].id, k(3, 1), "kuşak 1'in kimliği");
});

test("plan: belgenin ürün sayısı 12.000'i aşarsa dosya hatası; toplamı sıfır olan ürün sayılmaz", () => {
  const mevcut = new Map<number, { toplam: number; baska: number }>();
  for (let i = 0; i < BELGE_SATIR_EN_COK - 1; i++) mevcut.set(1000 + i, { toplam: 1, baska: 1 });
  const satirlar = oku([
    ["8690000000001", null, "1", AN, null],
    ["8690000000004", null, "1", AN, null],
  ]);
  const p = sayimDosyaPlani(satirlar, baglam({ mevcut }));
  assert.equal(p.dosyaHatasi?.kod, "belge_satir_cok", "12.001 ürün");
  assert.deepEqual(p.dosyaHatasi?.param, { en: BELGE_SATIR_EN_COK }, "sınır");
  mevcut.set(1000, { toplam: 0, baska: 0 });
  assert.equal(sayimDosyaPlani(satirlar, baglam({ mevcut })).dosyaHatasi, null, "geri alınmış (toplamı sıfır) ürün sayılmaz: 12.000");
  mevcut.set(1, { toplam: 2, baska: 2 });
  mevcut.set(1000, { toplam: 1, baska: 1 });
  assert.equal(sayimDosyaPlani(satirlar, baglam({ mevcut })).dosyaHatasi?.kod, "belge_satir_cok", "belgedeki ürün ikinci kez sayılmaz");
});

test("plan: satırda en çok beş sorun; önizleme önce hatalı, sonra uyarılı, sonra geçerli satırı verir", () => {
  const p = sayimDosyaPlani(
    oku([
      ["8690000000001", null, "2", AN, null],
      ["8690000000001", null, "0", AN, null],
      ["8.69E+12", "x", "2,5", "13/13/2026 09:30", "\u0001"],
    ]),
    baglam(),
  );
  assert.ok(
    p.satirlar[2].sorunlar.length <= 5,
    "en çok beş sorun",
  );
  assert.deepEqual(
    onizlemeSirasi(p.satirlar).map((x) => x.satir),
    [4, 3, 2],
    "hata, uyarı, geçerli",
  );
});

// ---------------------------------------------------------------- Kimlik ve öz

test("kimlik: belge, dosyanın sha256'sı ve satır no'dan belirleyici uuid; dosyanın cihaz anahtarı", () => {
  assert.equal(olayKimligiTohumu(7, "ab", 12), "7:ab:12", "kuşak 0 şartnamedeki üçlü");
  assert.equal(olayKimligiTohumu(7, "ab", 12, 2), "7:ab:12:2", "kuşak eki");
  assert.equal(geriAlmaTohumu("x"), "geri:x", "geri almanın tohumu");
  const id = uuidBicimi(sha256(olayKimligiTohumu(BELGE, DOSYA, 2)));
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, "uuid sürüm 5 biçimi");
  assert.equal(id, uuidBicimi(sha256(olayKimligiTohumu(BELGE, DOSYA, 2))), "aynı girdi aynı kimlik");
  assert.notEqual(id, uuidBicimi(sha256(olayKimligiTohumu(BELGE, DOSYA, 3))), "başka satır başka kimlik");
  assert.notEqual(id, uuidBicimi(sha256(olayKimligiTohumu(BELGE + 1, DOSYA, 2))), "başka belge başka kimlik");
  assert.throws(() => uuidBicimi("abc"), /onaltılık/, "kısa özet reddedilir");
  const cihaz = dosyaCihazi(DOSYA);
  assert.equal(cihaz, `dosya:${DOSYA.slice(0, 16)}`, "dosya: ve sha256'nın ilk 16 hanesi");
  assert.equal(dosyaCihaziMi(cihaz), true, "dosya cihazı");
  for (const c of ["a1b2c3d4e5f6a7b8", "kasa:abc12345", "dosya:XYZ", "dosya:0123456789abcdef0", null]) assert.equal(dosyaCihaziMi(c), false, `${c} dosya değil`);
  assert.equal(sayimDosyaAdi("C:\\Users\\x\\" + "a".repeat(100) + ".xlsx").length, SAYIM_DOSYA_ADI_EN_COK, "ad 80 karakterde kesilir");
  assert.equal(sayimDosyaAdi("../stock.xlsx"), "stock.xlsx", "yol atılır");
  assert.equal(sayimDosyaAdi(null), "dosya", "adsız");
});

test("öz: aynı plan aynı öz; yazılanı değiştiren her şey özü değiştirir; uyarı değiştirmez", () => {
  const satirlar = oku([
    ["8690000000001", null, "2", AN, "Raf A"],
    ["8690000009999", null, "1", AN, null],
  ]);
  const k = { belgeId: BELGE, surum: 3, dosyaOzeti: DOSYA };
  const oz = (b: Partial<SayimPlanBaglami> = {}, kk = k, s = satirlar) => sayimPlanOzu(sayimDosyaPlani(s, baglam(b)), kk);
  const temel = oz();
  assert.equal(oz(), temel, "kararlı");
  assert.notEqual(oz({}, { ...k, surum: 4 }), temel, "belgenin sürümü");
  assert.notEqual(oz({}, { ...k, dosyaOzeti: sha256("başka") }), temel, "dosyanın baytları");
  assert.notEqual(oz({}, k, oku([["8690000000001", null, "3", AN, "Raf A"], ["8690000009999", null, "1", AN, null]])), temel, "adet");
  assert.notEqual(oz({}, k, oku([["8690000000001", null, "2", AN, "Raf B"], ["8690000009999", null, "1", AN, null]])), temel, "bölüm");
  assert.notEqual(
    oz({ barkodla: new Map([...baglam().barkodla, ["8690000009999", URUNLER.d]]) }),
    temel,
    "bilinmeyen barkod sonradan katalogda: hata kalktı",
  );
  assert.notEqual(oz({ mevcut: new Map([[1, { toplam: SATIR_TOPLAM_EN_COK, baska: SATIR_TOPLAM_EN_COK }]]) }), temel, "toplam sınırı aşıldı");
  assert.equal(oz({ mevcut: new Map([[1, { toplam: 5, baska: 5 }]]) }), temel, "telefon okuttu (zaten sayılmış uyarısı) öz aynı");
  assert.equal(oz({ kapsam: ["Ev"] }), temel, "bölüm dışı uyarısı öz aynı");
  assert.equal(oz({ simdi: new Date(SIMDI.getTime() + 60_000) }), temel, "bir dakika sonra öz aynı");
});

// ---------------------------------------------------------------- Metinler

test("metin: her sorun kodunun iki dilde cümlesi var, yer tutucular eş; İngilizcede Türkçe harf yok", () => {
  const tr = sayimDosyaMetinleri("tr").sorun;
  const en = sayimDosyaMetinleri("en").sorun;
  const kodlar = Object.keys(SAYIM_DOSYA_SORUNLARI).sort();
  assert.deepEqual(Object.keys(tr).sort(), kodlar, "TR anahtarları sorun kodlarıyla aynı");
  assert.deepEqual(Object.keys(en).sort(), kodlar, "EN anahtarları sorun kodlarıyla aynı");
  const yerler = (m: string) => [...m.matchAll(/\{(\w+)[|}]/g)].map((x) => x[1]).sort();
  for (const k of kodlar as SayimDosyaSorunKodu[]) {
    assert.deepEqual(yerler(en[k]), yerler(tr[k]), `${k}: yer tutucular eş`);
    assert.doesNotMatch(en[k], /[çğıöşüÇĞİÖŞÜâîû]/, `${k}: İngilizcede Türkçe harf`);
    assert.ok(tr[k].trim() && en[k].trim(), `${k}: boş metin yok`);
  }
  assert.equal(sayimDosyaMetinleri("de"), sayimDosyaMetinleri("tr"), "tanınmayan dil Türkçe");
});

test("metin: sütun adı şubenin dilinde, sayı dilin biçiminde, hücrenin metni sorundan", () => {
  const cift = { kod: "cift_sutun", seviye: "hata", param: { sutun: "barkod", sutunlar: "A, B" } } as const;
  assert.equal(sayimDosyaSorunMetni(cift, "en"), "Two columns hold Barcode (A, B): delete one", "EN sütun adı");
  assert.equal(sayimDosyaSorunMetni(cift, "tr"), "Barkod için iki sütun var (A, B): birini silin", "TR sütun adı");
  const cok = { kod: "adet_cok", seviye: "hata", param: { en: SATIR_TOPLAM_EN_COK } } as const;
  assert.equal(sayimDosyaSorunMetni(cok, "en"), "Quantity at most 1,000,000", "EN binlik");
  assert.equal(sayimDosyaSorunMetni(cok, "tr"), "Adet en çok 1.000.000", "TR binlik");
  const r = sayimAdediOku("2,5");
  assert.ok("hata" in r, "kesirli");
  if ("hata" in r) assert.equal(sayimDosyaSorunMetni(r.hata, "en"), "Quantity has a fraction (2,5): write a whole number", "hücrenin metni");
  assert.equal(sayimSutunAdi("zaman", "en"), "Counted at", "sütun adı EN");
  assert.equal(sayimSutunAdi("zaman", "tr"), "Sayım zamanı", "sütun adı TR");
  assert.equal(sayimSutunAdi("bilinmeyen", "en"), "bilinmeyen", "tanınmayan sütun olduğu gibi");
});

// ---------------------------------------------------------------- Bitir'in cihaz listesi

test("Bitir: dosya cihazı 'geride kalan cihaz' uyarısına girmez; listede 'File: stock.xlsx'", () => {
  const simdi = "2026-12-13T12:00:00.000Z";
  const dosya: SayimCihazi = { cihaz: dosyaCihazi(DOSYA), cihazAdi: "stock.xlsx", kisiId: 9, kisi: "Müdür", okutma: 3500, sonTemas: simdi, kuyrukta: 0 };
  const telefon: SayimCihazi = { cihaz: "a1b2c3d4e5f6", cihazAdi: "Pixel 8", kisiId: 5, kisi: "Personel", okutma: 4, sonTemas: simdi, kuyrukta: 0 };
  const geride = geridekiCihazlar([dosya, { ...dosya, cihaz: dosyaCihazi(sha256("x")), kuyrukta: 3 }, telefon], { cihaz: null, kisiId: 9, simdi });
  assert.deepEqual(
    geride.map((c) => c.cihaz),
    [telefon.cihaz],
    "yalnız telefon uyarılır (dosya şimdi yüklense de, kuyruk bildirse de)",
  );
  assert.equal(cihazEtiketi(dosya, "Till", "Phone", onayMetinleri("en").dosya), "File: stock.xlsx", "EN etiketi");
  assert.equal(cihazEtiketi(dosya, "Kasa", "Telefon", onayMetinleri("tr").dosya), "Dosya: stock.xlsx", "TR etiketi");
  assert.equal(cihazEtiketi(telefon, "Till", "Phone", onayMetinleri("en").dosya), "Pixel 8 · E5F6", "telefonun etiketi değişmedi");
  assert.equal(cihazEtiketi({ cihaz: "kasa:k1", cihazAdi: null }, "Till", "Phone"), "Till", "kasanın etiketi değişmedi");
  assert.match(read("src/components/magaza/sayim-bitir.tsx"), /cihazEtiketi\(c, om\.kasa, om\.telefon, om\.dosya\)/, "Bitir dosyanın etiketini verir");
});

// ---------------------------------------------------------------- Kör sayım (kaynak)

test("kör sayım: yanıt türleri ve veri katmanının yanıtları beklenen, fark, stok, maliyet, fiyat taşımaz", () => {
  const saf = read("src/lib/perakende/sayim-dosya.ts");
  const turler = saf.slice(saf.indexOf("export interface PlanUrunu"));
  const veri = read("src/server/perakende/sayim-dosya.ts");
  const eylem = read("src/server/actions/magaza-sayim-dosya.ts");
  for (const k of KOR_SAYIM_YASAK_ANAHTARLAR) {
    const anahtar = new RegExp(`\\b${k}\\??:`);
    assert.doesNotMatch(turler, anahtar, `yanıt türünde ${k}`);
    assert.doesNotMatch(veri, anahtar, `veri katmanında ${k}`);
    assert.doesNotMatch(eylem, anahtar, `eylemde ${k}`);
  }
  // Plan ürünün yalnız kimliğini, adını, birimini ve kategorisini okur
  assert.doesNotMatch(veri, /\b(magazaStokOzetleri|alisMaliyeti|listeFiyati)\b|\bu\.fiyat\b/, "veri katmanı stok özeti, maliyet, fiyat okumaz");
  // Kaynakta yasak sözcük yok
  for (const f of ["src/lib/perakende/sayim-dosya.ts", "src/lib/perakende/sayim-dosya-metin.ts", "src/server/perakende/sayim-dosya.ts", "src/server/actions/magaza-sayim-dosya.ts"]) {
    assert.doesNotMatch(read(f), /excel/i, `${f}: yasak sözcük`);
  }
});

test("saf katman: sunucuya, veritabanına ve Next'e bağlı değil; eylemler requireCan('stok.onay') ve 4 MB sınırıyla", () => {
  for (const f of ["src/lib/perakende/sayim-dosya.ts", "src/lib/perakende/sayim-dosya-metin.ts"]) {
    const k = read(f);
    assert.doesNotMatch(k, /from "(@\/server|server-only|drizzle-orm|next\/)/, `${f}: saf`);
  }
  const eylem = read("src/server/actions/magaza-sayim-dosya.ts");
  assert.ok(eylem.startsWith('"use server";'), "eylem dosyası use server");
  const eylemler = [...eylem.matchAll(/export async function (\w+)/g)].map((m) => m[1]);
  assert.deepEqual(eylemler, ["magazaSayimDosyasiOnizle", "magazaSayimDosyasiYukle", "magazaSayimDosyalari", "magazaSayimDosyasiniGeriAl"], "dört eylem");
  for (const ad of eylemler) {
    const govde = eylem.slice(eylem.indexOf(`export async function ${ad}`));
    const ilk = govde.slice(0, govde.indexOf("\n}\n"));
    assert.match(ilk, /await requireCan\("stok\.onay", "sube"\)/, `${ad}: requireCan("stok.onay")`);
  }
  assert.match(eylem, /ICE_DOSYA_EN_COK/, "4 MB sınırı eylemde");
  assert.match(read("src/server/perakende/dosya-eylemi.ts"), /form\.get\("dosya"\)/, 'FormData "dosya" alanı');
});

// ---------------------------------------------------------------- Ekran

/** Metin ağacının yaprakları: işlevler örnek değerlerle çağrılır ("7", "12:30" gibi) */
function yapraklar(o: unknown, yol = ""): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof o === "string") out.set(yol, o);
  else if (typeof o === "function") out.set(`${yol}(${o.length})`, (o as (...a: string[]) => string)(...Array.from({ length: o.length }, (_, i) => `#${i}`)));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) for (const [a, b] of yapraklar(v, yol ? `${yol}.${k}` : k)) out.set(a, b);
  return out;
}

for (const belge of ["sayim", "mal_kabul"] as const) test(`ekran metni (${belge}): TR ve EN aynı anahtarlar ve aynı değişkenler; İngilizcede Türkçe harf yok; boş metin yok`, () => {
  const tr = yapraklar(sayimDosyaMetinleri("tr", belge));
  const en = yapraklar(sayimDosyaMetinleri("en", belge));
  assert.ok(tr.size > 60, `ekran metinleri bulundu (${tr.size})`);
  assert.deepEqual([...en.keys()].sort(), [...tr.keys()].sort(), "anahtarlar ve işlevlerin değişken sayısı eş");
  for (const [k, v] of en) {
    assert.doesNotMatch(v, /[çğıöşüÇĞİÖŞÜâîû]/, `${k}: İngilizcede Türkçe harf`);
    assert.ok(v.trim() && tr.get(k)!.trim(), `${k}: boş metin yok`);
    // İşlevin her değişkeni metne girer (sayı ya da ad kaybolmaz)
    for (const d of v.match(/#\d/g) ?? []) assert.ok(tr.get(k)!.includes(d), `${k}: TR'de ${d} yok`);
    for (const d of tr.get(k)!.match(/#\d/g) ?? []) assert.ok(v.includes(d), `${k}: EN'de ${d} yok`);
  }
});

test("ekran metni: eylemin her ret kodunun cümlesi iki dilde; kabul ölçütünün cümleleri; eylem yalnız bu kodları döner", () => {
  for (const dil of ["tr", "en"] as const) {
    assert.deepEqual(Object.keys(sayimDosyaMetinleri(dil).ekran.hata).sort(), [...SAYIM_DOSYA_HATA_KODLARI].sort(), `${dil}: her kodun cümlesi`);
  }
  const en = sayimDosyaMetinleri("en").ekran;
  assert.equal(en.hata.degisti, "The count or the file changed: preview again", "özet tutmazsa");
  assert.equal(en.baglanti, "Load counts from a file", "sayım ekranının bağlantısı");
  assert.equal(en.sablonIndir, "Download template");
  assert.equal(en.yukle("3,499"), "Load 3,499 rows into the count");
  assert.equal(en.atla("12"), "Skip the 12 rows with problems and load the rest");
  assert.equal(en.sayimaDon, "Back to the count");
  assert.equal(en.geriAl, "Undo this file");
  assert.equal(en.dahaFazla("3,300").startsWith("Show more"), true, "Show more");
  // Eylemin eşlemesi yalnız bu kodlara düşer
  const eylem = read("src/server/perakende/dosya-eylemi.ts");
  const kodlar = [...eylem.matchAll(/\[[A-Z_]+, "(\w+)"\]/g)].map((x) => x[1]);
  assert.ok(kodlar.length >= 10, `eşleme bulundu (${kodlar.length})`);
  for (const k of kodlar) assert.ok((SAYIM_DOSYA_HATA_KODLARI as readonly string[]).includes(k), `${k}: ekranın cümlesi var`);
  assert.match(eylem, /import type \{ SayimDosyaHataKodu \} from "@\/lib\/perakende\/sayim-dosya"/, "eylemin kod türü saf katmandan");
  // Sekme başlığı şubenin dilinde
  assert.equal(sayimDosyaSayfaBasligi({ locale: "en" }), "Load counts from a file");
  assert.equal(sayimDosyaSayfaBasligi({ locale: "tr" }), "Dosyadan sayım yükle");
  assert.equal(sayimDosyaSayfaBasligi(null), "Dosyadan sayım yükle", "şube yoksa Türkçe");
  // Şablonun adı şubenin dilinde, CSV
  assert.equal(en.sablonAdi, "count-template.csv");
  assert.match(sayimDosyaMetinleri("tr").ekran.sablonAdi, /^[a-z-]+\.csv$/);
});

test("yol: sayımın altında; menüye, alt menüye, palete ve Yardım'a girmez; parasız ekran; personel sayfada döner", () => {
  assert.equal(sayimDosyaYolu(7), "/panel/magaza/sayim/7/dosya");
  assert.equal(magazaEkraniMi(sayimDosyaYolu(7)), true, "mağaza ekranı (kafede menüde değil)");
  const hedefler = [
    ...NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href)),
    ...NAV_FOOTER.map((i) => i.href),
    ...NAV_TREE.flatMap((n) => [n.href, ...(n.children ?? []).map((c) => c.href)]),
    ...MAGAZA_PALETI.map((i) => i.href),
  ].filter((h): h is string => !!h);
  assert.deepEqual(hedefler.filter((h) => h.endsWith("/dosya")), [], "menüde, ağaçta ve palette yok");
  assert.doesNotMatch(read("src/components/panel/nav.ts"), /sayimDosyaYolu|\/dosya"/, "nav.ts dosyadan sayımı anmaz");
  assert.equal(ekranParaKaydi(sayimDosyaYolu(7))?.sinif, "parasiz", "kör sayım: tutar yok, KES şubesinde açık");
  // Proxy mağaza yollarını personele açar (MAGAZA_PATHS); sayfa `stok.onay` ister (personel kendi ana ekranına döner)
  assert.equal(canOpen("staff", sayimDosyaYolu(7)), true, "proxy personeli sokar");
  const sayfa = read("src/app/panel/magaza/sayim/[id]/dosya/page.tsx");
  assert.match(sayfa, /magazaKapisi\("stok\.onay"\)/, "sayfanın kapısı stok.onay");
  assert.match(read("src/app/panel/magaza/sayim/kapi.tsx"), /requireCan\(yetenek, "sube"\)/, "kapı requireCan ile");
});

test("sayfa: yalnız açılış sayımı, yükleme yalnız sayım sürerken; sekme başlığı şubenin dilinde; ekrana kör sayım verisi gitmez", () => {
  const sayfa = read("src/app/panel/magaza/sayim/[id]/dosya/page.tsx");
  assert.doesNotMatch(sayfa, /export const metadata/, "sabit Türkçe başlık yok");
  assert.match(sayfa, /export async function generateMetadata[\s\S]*sayimDosyaSayfaBasligi\(/, "başlık şubenin dilinde");
  assert.match(sayfa, /export const maxDuration = 60;/, "eylemlerin süre sınırı (KP-21)");
  assert.match(sayfa, /if \(!belge\.acilis\)[\s\S]*m\.acilisDegil/, "açılış sayımı değilse ekran yok");
  assert.match(sayfa, /acik=\{belge\.durum === "sayiliyor"\}/, "yükleme yalnız sayım sürerken");
  assert.match(sayfa, /<Suspense/, "Suspense içinde (cacheComponents)");
  const ekrana = sayfa.slice(sayfa.indexOf("<SayimDosyaEkrani"), sayfa.indexOf("/>", sayfa.indexOf("<SayimDosyaEkrani")));
  assert.ok(ekrana.length > 50, "ekrana giden bulundu");
  for (const k of KOR_SAYIM_YASAK_ANAHTARLAR) assert.doesNotMatch(ekrana, new RegExp(`\\b${k}\\b`), `ekrana giden ${k}`);
  assert.deepEqual(
    [...ekrana.matchAll(/(\w+)=\{/g)].map((x) => x[1]),
    ["subeId", "belgeId", "dil", "yerel", "saatDilimi", "acik", "dosyalar"],
    "ekrana yalnız şube, belge, dil, saat dilimi, durum ve dosya listesi",
  );
});

test("sayım ekranı: bağlantı yalnız açılış sayımında, yetkiliye ve sayım sürerken; sayfa tek bayrak verir", () => {
  const sayfa = read("src/app/panel/magaza/sayim/[id]/page.tsx");
  const ekrana = sayfa.slice(sayfa.indexOf("<SayimEkrani"), sayfa.indexOf("/>", sayfa.indexOf("<SayimEkrani")));
  assert.match(ekrana, /dosyadan=\{belge\.acilis && belge\.durum === "sayiliyor" && beklenenGorur\(k\.me\.role\)\}/, "tek bayrak: açılış, sürüyor, stok.onay");
  const ekran = read("src/components/magaza/sayim-ekrani.tsx");
  assert.match(ekran, /dosyadan = false,/, "varsayılan kapalı (mal kabul, stok çıkışı, personel)");
  const baglanti = ekran.slice(ekran.indexOf("{dosyadan &&"), ekran.indexOf("data-sayim-dosya-baglantisi") + 40);
  assert.match(baglanti, /^\{dosyadan && belge\.durum === "sayiliyor" \? \(/, "sayım bitince bağlantı kalkar");
  assert.match(baglanti, /href=\{sayimDosyaYolu\(ilkBelge\.id\)\}/, "yol sabitten");
  assert.match(baglanti, /min-h-11/, "dokunma hedefi 44 px");
  // Bağlantı Bitir'in bölümünde: o bölüm yalnız sayımda (fişte değil) ve okutmaya açıkken çizilir
  const bolum = ekran.slice(ekran.indexOf("{!fis && acik && ilkBelge.surum != null ? ("), ekran.indexOf("data-sayim-dosya-baglantisi"));
  assert.ok(bolum.length > 0 && bolum.length < 1_500, "bağlantı Bitir'in bölümünde");
});

test("ekran: önizlemede ilk 200 satır ve 'Show more'; atla kutusu işaretlenmeden yükleme kapalı; çift tıklama; canlı bölge; hata görünür alana", () => {
  // Bileşen sunucu eylemlerini içe aktarır (server-only): kaynaktan okunur
  const k = read("src/components/magaza/sayim-dosyasi.tsx");
  assert.match(k, /export const SAYIM_DOSYA_SAYFA = 200;/, "telefonda ilk 200 satır");
  assert.ok(k.startsWith('"use client";'), "istemci bileşeni");
  assert.match(k, /onizleme\.satirlar\.slice\(0, gosterilen\)/, "çizilen satırlar dilimli");
  assert.match(k, /setGosterilen\(\(n\) => n \+ SAYIM_DOSYA_SAYFA\)/, "Show more 200'er");
  assert.match(k, /const yuklenebilir = !!s && s\.yazilacak > 0 && \(s\.hata === 0 \|\| atla\) && acik;/, "hata varken atla seçilmeden kapalı");
  assert.match(k, /if \(atla\) fd\.set\("atla", "1"\)/, "atla eyleme açıkça gider");
  assert.match(k, /fd\.set\("ozet", o\.ozet\)/, "önizlemenin özeti yeniden gönderilir");
  assert.match(k, /if \(mesgul\.current\) return;\s*mesgul\.current = true;/, "çift tıklamaya karşı");
  assert.match(k, /aria-live="polite"/, "sonuç canlı bölgede");
  assert.match(k, /scrollIntoView\(\{ block: "center" \}\)/, "hata ve sonuç görünür alana");
  assert.match(k, /data-dosya-yeniden-onizle/, "özet tutmazsa Preview again");
  assert.match(k, /<Dialog[\s\S]*data-dosya-geri-onay/, "geri alma onay penceresiyle");
  assert.match(k, /ICE_DOSYA_EN_COK/, "4 MB sınırı istemcide de");
  for (const ad of ["DosyasiOnizle", "DosyasiYukle", "Dosyalari", "DosyasiniGeriAl"])
    assert.match(k, new RegExp(`malKabul \\? await magazaMalKabul${ad}\\([^)]*\\) : await magazaSayim${ad}\\(`), `${ad}: eylem belgenin türünden`);
  for (const f of ["src/components/magaza/sayim-dosyasi.tsx", "src/app/panel/magaza/sayim/[id]/dosya/page.tsx"]) {
    assert.doesNotMatch(read(f), /excel/i, `${f}: yasak sözcük`);
    for (const a of KOR_SAYIM_YASAK_ANAHTARLAR) assert.doesNotMatch(read(f), new RegExp(`\\b${a}\\??:`), `${f}: ${a} anahtarı`);
  }
});

test("ekran: geri alma pencereyi atılan hatada da kapatır, cümlesi geri almanın; yazımdan sonraki okuma düşerse başarı kalır, listede ikincil not", () => {
  const k = read("src/components/magaza/sayim-dosyasi.tsx");
  const en = sayimDosyaMetinleri("en").ekran;
  const tr = sayimDosyaMetinleri("tr").ekran;
  // Pencere (showModal) açıkken dışı tepkisizdir: hata kutusu arkada kalır. İstek atsa da pencere kapanır
  assert.match(k, /try \{\s*r = malKabul \? await magazaMalKabulDosyasiniGeriAl\([^)]*\) : await magazaSayimDosyasiniGeriAl\([^)]*\);\s*\} finally \{[^}]*setGeri\(null\);\s*\}/, "pencere finally ile kapanır");
  assert.match(k, /is === "geri" \? m\.geriAlinamadi : m\.hata\.genel/, "geri almanın atılan hatası kendi cümlesiyle");
  assert.equal(en.geriAlinamadi, "Couldn't undo. Check the connection and try again.", "EN cümlesi");
  assert.equal(tr.geriAlinamadi, "Geri alınamadı. Bağlantıyı denetleyip yeniden deneyin.", "TR cümlesi");
  assert.doesNotMatch(en.geriAlinamadi, /load/i, "yükleme fiili yok");
  // Liste yenilemesi kendi hatasını yutar: genel hata kurmaz, ikincil not kurar
  const liste = k.slice(k.indexOf("const listeyiYenile = async () => {"), k.indexOf("/** Şablon:"));
  assert.ok(liste.length > 50, "listeyiYenile bulundu");
  assert.match(liste, /try \{[\s\S]*await magazaSayimDosyalari\([\s\S]*\} catch \(e\) \{\s*unstable_rethrow\(e\);\s*setListeBayat\(true\);\s*\}/, "liste düşerse ikincil not");
  assert.doesNotMatch(liste, /setHata|setSonuc|setDuyuru/, "liste düşünce başarı ve odak yerinde kalır");
  assert.match(k, /\{listeBayat \? \([\s\S]*?data-dosya-liste-bayat[\s\S]*?data-dosya-listeyi-yenile/, "not ve yeniden deneme düğmesi");
  assert.equal(en.listeyiYenile, "Refresh the list", "düğmenin EN metni");
  // Geri almadan sonraki önizleme de kendi hatasını yutar (eski önizleme kalkar)
  assert.match(k, /if \(onizleme && secilen\) \{\s*try \{\s*await onizle\(secilen\);\s*\} catch \(e\) \{\s*unstable_rethrow\(e\);\s*setOnizleme\(null\);/, "geri almadan sonraki önizleme düşerse genel hata yok");
  // Yükleme başarıdan sonra listeyi yeniler (düşmeyen işlev)
  assert.match(k, /setSonuc\(r\.deger\);\s*await listeyiYenile\(\);/, "yüklemeden sonra liste");
});

test("ekran: dosyanın baytları seçilince belleğe alınır (diskte değişen dosya yüklemeyi düşürmez); okunamazsa 'yeniden seçin' ve seçme düğmesi", () => {
  const k = read("src/components/magaza/sayim-dosyasi.tsx");
  assert.match(k, /kopya = new File\(\[await f\.arrayBuffer\(\)\], f\.name, \{ type: f\.type, lastModified: f\.lastModified \}\);/, "bellekteki kopya");
  assert.match(k, /setSecilen\(kopya\);\s*await onizle\(kopya\);/, "önizleme ve yükleme aynı kopyayla");
  assert.doesNotMatch(k, /setSecilen\(f\)/, "diske bağlı dosya tutulmaz");
  assert.match(k, /setHata\(\{ kod: "genel", metin: m\.dosyaOkunamadi, yenidenSec: true \}\)/, "okunamayan dosya: yeniden seçilir");
  assert.match(k, /\{hata\.yenidenSec && acik \? \([\s\S]*?data-dosya-yeniden-sec/, "hatanın yanında dosya seçme düğmesi");
  assert.match(k, /querySelector<HTMLButtonElement>\("\[data-dosya-yeniden-onizle\], \[data-dosya-yeniden-sec\]"\)/, "odak dosya seçme düğmesine");
  assert.match(sayimDosyaMetinleri("en").ekran.dosyaOkunamadi, /^The file changed or can't be read: choose it again\.$/, "EN cümlesi");
});

test("ekran: dosya seçiciyi açan her düğme yalnız sayım sürerken çizilir (sayım kapanınca girdi kalkar); atla kutusu da", () => {
  const k = read("src/components/magaza/sayim-dosyasi.tsx");
  // Gizli dosya girdisi yalnız `acik` iken çizilir
  const girdi = k.indexOf("data-dosya-input");
  assert.ok(girdi > 0 && k.lastIndexOf("{acik ? (", girdi) > k.lastIndexOf(") : null}", girdi), "girdi acik bloğunda");
  const dugmeler = [...k.matchAll(/data-dosya-(baska|yeniden-sec)=""/g)];
  assert.ok(dugmeler.length >= 3, `seçiciyi açan düğmeler bulundu (${dugmeler.length})`);
  for (const d of dugmeler) {
    const once = k.slice(Math.max(0, d.index! - 400), d.index);
    assert.match(once, /\{(hata\.yenidenSec && )?acik \? \(\s*<Button[^>]*$/, `${d[0]} (${d.index}) acik koşuluyla çizilir`);
  }
  assert.match(k, /\{s\.hata > 0 && s\.yazilacak > 0 && acik \? \(\s*<label/, "atla kutusu yalnız sayım sürerken");
  assert.match(k, /if \(r\.kod === "kapali"\) setAcik\(false\);/, "kapali yanıtı ekranı kapatır");
});

// ---------------------------------------------------------------- Mal kabule dosyadan ekleme (aynı okuyucu)

const mkOku = (satirlar: HamHucre[][]) => {
  const r = sayimSatirlariOku({ satirlar: satirlar.map((x, i): [number, HamHucre[]] => [i + 2, x]) }, ["barkod", "sku", "adet"], NAIROBI, "mal_kabul");
  assert.ok(!("hata" in r), "okunur");
  return "hata" in r ? [] : r.satirlar;
};

test("mal kabul dosyası: zaman istenmez, zaman ve bölüm sütunu yok sayılır; kod ya da adet yoksa dosya hatası; şablon üç sütun", () => {
  const t = sayimBasliklariTani(["Barcode", "Quantity", "Counted at", "Section"], "mal_kabul");
  assert.deepEqual([t.sutunlar, t.hatalar, t.yokSayilan], [["barkod", "adet", null, null], [], ["Counted at", "Section"]]);
  assert.ok(sayimBasliklariTani(["Barcode"], "mal_kabul").hatalar.length, "adet yok");
  assert.ok(sayimBasliklariTani(["Quantity"], "mal_kabul").hatalar.length, "kod yok");
  assert.ok(sayimBasliklariTani(["Barcode", "Quantity"]).hatalar.length, "sayımda zaman yine zorunlu");
  for (const [dil, baslik] of [["en", "Barcode,SKU,Quantity"], ["tr", "Barkod,Stok kodu,Adet"]] as const) assert.equal(sayimDosyaSablonu(dil, "mal_kabul").replace("\uFEFF", "").trim(), baslik);
});

test("mal kabul dosyası: küsuratlı, eksi ve metin adet reddedilir; sıfır yazılmaz", () => {
  for (const adet of ["2.5", "2,5", "-1", "two", { n: 1.25 }]) {
    const x = sayimDosyaPlani(mkOku([["8690000000001", null, adet]]), baglam({ bekleyenler: new Map() })).satirlar[0];
    assert.deepEqual([x.durum, x.yazilir], ["hata", false], JSON.stringify(adet));
  }
  assert.equal(sayimDosyaPlani(mkOku([["8690000000001", null, "0"]]), baglam({ bekleyenler: new Map() })).satirlar[0].yazilir, false);
});

test("mal kabul dosyası: bilinmeyen barkod okutmadaki gibi ürünsüz yazılır ve bekler; bilinmeyen stok kodu yazılmaz; arşivdeki ürün uyarır", () => {
  const b = baglam({ bekleyenler: new Map([["8690000009999", { toplam: 999_999, baska: 999_999 }]]), barkodla: new Map([["8690000000001", { ...URUNLER.a, arsivde: true }]]) });
  const p = sayimDosyaPlani(mkOku([["8690000008888", null, "3"], ["8690000008888", null, "1"], [null, "YOK-1", "1"], ["8690000000001", null, "2"], ["8690000009999", null, "2"]]), b);
  assert.deepEqual(p.satirlar.map((x) => [x.satir, x.yazilir, x.urunId, x.sorunlar.map((s) => s.kod)]).slice(0, 4), [
    [2, true, null, ["bekleyen_barkod"]],
    [3, true, null, ["bekleyen_barkod"]],
    [4, false, null, ["bilinmeyen_sku"]],
    [5, true, 1, ["arsivdeki_urun"]],
  ]);
  assert.equal(p.satirlar[0].barkod, "8690000008888", "olay barkodunu taşır");
  assert.ok(p.satirlar[4].sorunlar.some((x) => x.kod === "toplam_cok"), "bekleyen kodun toplam sınırı ürününkiyle aynı");
  assert.deepEqual([p.sayilar.bekleyen, p.sayilar.yazilacak], [1, 3], "bekleyen barkod sayısı tekil");
  assert.deepEqual(onizlemeSirasi(p.satirlar).map((x) => x.satir), [4, 6, 2, 3, 5], "önce yazılmayanlar, sonra bilinmeyen barkodlar");
});

test("mal kabule dosyadan ekleme: yol, kapı ve bağlantı; sayımın ekranı aynı bileşen", () => {
  assert.equal(malKabulDosyaYolu(7), "/panel/magaza/mal-kabul/7/dosya");
  assert.equal(ekranParaKaydi(malKabulDosyaYolu(7))?.sinif, "parasiz");
  const sayfa = read("src/app/panel/magaza/mal-kabul/[id]/dosya/page.tsx");
  assert.match(sayfa, /magazaKapisi\("stok\.say"\)/, "okutan ekler");
  assert.match(sayfa, /acik=\{belge\.okutmayaAcik\}/, "yalnız açık mal kabulde");
  assert.match(sayfa, /export const maxDuration = 60;/);
  assert.match(read("src/components/magaza/sayim-ekrani.tsx"), /\{fis === "mal_kabul" && belge\.durum === "taslak" \? \(\s*<Link\s+href=\{malKabulDosyaYolu\(ilkBelge\.id\)\}/, "bağlantı yalnız açık mal kabulde");
  const eylem = read("src/server/actions/magaza-mal-kabul-dosya.ts");
  const adlar = [...eylem.matchAll(/^export async function (\w+)/gm)].map((x) => x[1]);
  assert.deepEqual(adlar, ["magazaMalKabulDosyasiOnizle", "magazaMalKabulDosyasiYukle", "magazaMalKabulDosyalari", "magazaMalKabulDosyasiniGeriAl"]);
  assert.equal([...eylem.matchAll(/return tutucuyla\(async \(\) => \{\s*const me = await requireCan\("stok\.say", "sube"\);/g)].length, adlar.length, "her eylemin kapısı stok.say");
  assert.equal([...eylem.matchAll(/f\.size > ICE_DOSYA_EN_COK/g)].length, 2, "4 MB sınırı dosyayı alan iki eylemde");
});

const mkPlan = (satirlar: HamHucre[][], ek: Partial<SayimPlanBaglami> = {}) => sayimDosyaPlani(mkOku(satirlar), baglam({ bekleyenler: new Map(), ...ek }));
const kodlari = (x: { sorunlar: { kod: string }[] }) => x.sorunlar.map((s) => s.kod);

test("mal kabul dosyası: barkod olmayan metin (toplam satırı, tablo artığı) okutma gibi yazılmaz, sorunlu listelenir", () => {
  const degil = ["TOTAL", "Toplam:", "GRAND TOTAL", "Total 2026", "#N/A", "#DIV/0!", "-", "N/A", "8680001000017.0", "8680001000017,00", "8,680,001,000,017", '="0868000100001"', "'8680001000017", "ÇÖP-12", "٠١٢٣٤٥٦٧"];
  const p = mkPlan(degil.map((x) => [x, null, "540"]));
  for (const x of p.satirlar) assert.deepEqual([x.durum, x.yazilir, kodlari(x)], ["hata", false, ["barkod_degil"]], degil[x.satir - 2]);
  assert.deepEqual([p.sayilar.adet, p.sayilar.bekleyen, p.sayilar.yazilacak], [0, 0, 0], "toplam adede ve bekleyenlere girmez");
  // Okutulabilen bilinmeyen kod bekler: barkod, boşlukla yazılmış geçerli barkod, mağaza içi harfli ve rakamlı kod
  for (const kod of ["8680000008880", "868 0000 008880", "NV-200", "A1.5", "12345"]) assert.deepEqual(kodlari(mkPlan([[kod, null, "2"]]).satirlar[0]), ["bekleyen_barkod"], kod);
  // Katalogdaki kod biçimine bakılmadan tanınır
  const ozel = mkPlan([["-", null, "2"]], { barkodla: new Map([["-", URUNLER.a]]) }).satirlar[0];
  assert.deepEqual([ozel.durum, ozel.urunId], ["gecerli", 1]);
});

test("mal kabul dosyası: sayı hücresinden okunan bilinmeyen kod yalnız geçerli bir barkodsa bekler (baştaki sıfır gitmiş olabilir)", () => {
  // 036000291452'nin baştaki sıfırı gitmiş; uzunluğu tutan ama sağlaması tutmayan kod
  for (const n of [36000291452, 540, 8680000008888]) {
    const x = mkPlan([[{ n }, null, "2"]]).satirlar[0];
    assert.deepEqual([x.durum, x.yazilir, kodlari(x)], ["hata", false, ["sayi_kod"]], String(n));
  }
  assert.deepEqual(kodlari(mkPlan([[{ n: 8680000008880 }, null, "2"]]).satirlar[0]), ["bekleyen_barkod"]);
  assert.equal(mkPlan([[{ n: 8690000000001 }, null, "2"]]).satirlar[0].durum, "gecerli", "katalogdaki kod sayı hücresinde de tanınır");
});

test("mal kabul dosyası: tanınmayan barkodlu satır stok koduyla eşlenir ve uyarır; barkod ile stok kodu ayrı ürünlerinse uyarır", () => {
  const p = mkPlan([["8680000008880", "KUPA-1", "2"], ["-", "KUPA-1", "1"], ["8680000008880", "YOK-1", "3"], ["8690000000001", "KUPA-1", "4"], ["8690000000001", "TS-1", "1"], ["8690000000001", "YOK-1", "1"]]);
  assert.deepEqual(
    p.satirlar.map((x) => [x.satir, x.urunId, x.yazilir, x.barkod, kodlari(x)]),
    [
      [2, 3, true, null, ["sku_ile_eslesti"]],
      [3, 3, true, null, ["sku_ile_eslesti"]],
      [4, null, true, "8680000008880", ["bekleyen_barkod"]],
      [5, 1, true, "8690000000001", ["sku_baska_urun"]],
      [6, 1, true, "8690000000001", []],
      [7, 1, true, "8690000000001", []],
    ],
  );
  assert.equal(p.sayilar.bekleyen, 1);
  const metin = (i: number) => sayimDosyaSorunMetni(p.satirlar[i].sorunlar[0], "en", "mal_kabul");
  assert.match(metin(0), /8680000008880/);
  assert.match(metin(3), /KUPA-1.*Kupa/);
  // Açılış sayımında barkod doluysa stok koduna bakılmaz
  const sayim = sayimDosyaPlani(oku([["8680000008880", "KUPA-1", "2", AN, null]]), baglam()).satirlar[0];
  assert.deepEqual(kodlari(sayim), ["bilinmeyen_barkod"]);
});

test("mal kabul dosyası: birden çok satırdaki bekleyen barkod da 'birden çok satırda' sayılır, ürün sayısına girmez", () => {
  const p = mkPlan([["8680000008880", null, "3"], ["8680000008880", null, "1"], ["8690000000001", null, "1"]]);
  assert.deepEqual([p.sayilar.cokSatirli, p.sayilar.urun], [1, 1]);
});

test("plan: yüklendikten sonra elle değiştirilen satır yeniden yazılmaz ve uyarır; dosya geri alınınca yalnız geri alınan satırlar yazılır", () => {
  const k = baglam().kimlik;
  const ek = { oncekiler: new Map([[k(2, 0), yazili(URUNLER.a, "8690000000001", { elle: true })], [k(3, 0), yazili(URUNLER.a, "8690000000001", { geriAlindi: true })]]) };
  for (const p of [mkPlan([["8690000000001", null, "10"], ["8690000000001", null, "1"]], ek), sayimDosyaPlani(oku([["8690000000001", null, "10", AN, null], ["8690000000001", null, "1", AN, null]]), baglam(ek))]) {
    assert.deepEqual([p.satirlar[0].onceden, p.satirlar[0].yazilir, kodlari(p.satirlar[0])], [true, false, ["elle_degisti"]]);
    assert.deepEqual([p.satirlar[1].onceden, p.satirlar[1].yazilir], [false, true]);
  }
});

test("plan: önceden yazılmış satır bugünkü katalogla değil belgedeki olayıyla anlatılır", () => {
  const k = baglam().kimlik;
  const bilinmeyen = "8680000008880";
  const bekleyenler = new Map([[bilinmeyen, { toplam: 6, baska: 0 }]]);
  const bir = (satir: HamHucre[], olay: OncekiOlay, ek: Partial<SayimPlanBaglami> = {}) => mkPlan([satir], { oncekiler: new Map([[k(2, 0), olay]]), bekleyenler, ...ek });
  // Barkodu tanınmadan yazıldı; ürün sonradan yalnız stok koduyla eklendi: okutma hâlâ ürününü bekler
  const skulu = bir([bilinmeyen, "KUPA-1", "6"], yazili(null, bilinmeyen));
  assert.deepEqual([skulu.satirlar[0].onceden, skulu.satirlar[0].yazilir, skulu.satirlar[0].ad, skulu.satirlar[0].kodTuru, kodlari(skulu.satirlar[0])], [true, false, null, "barkod", ["bekliyor_onceden"]]);
  assert.deepEqual([skulu.sayilar.onceden, skulu.sayilar.bekleyen, skulu.sayilar.hata], [1, 1, 0]);
  // Barkod sonradan metreyle satılan ürüne verildi: satır belgede durur, sorunlu ve "yazılmaz" görünmez
  const metre = bir([bilinmeyen, null, "6"], yazili(null, bilinmeyen), { barkodla: new Map([[bilinmeyen, URUNLER.b]]) });
  assert.deepEqual([metre.satirlar[0].onceden, metre.satirlar[0].durum, kodlari(metre.satirlar[0])], [true, "uyari", ["onceden_adetle_degil"]]);
  assert.deepEqual([metre.sayilar.onceden, metre.sayilar.bekleyen, metre.sayilar.hata, metre.sayilar.atlanan], [1, 1, 0, 0]);
  // Ürününe yazıldı; barkod sonradan üründen kalktı: ürün belgedeki, bekleyen yok
  const bagli = bir(["8690000000001", null, "2"], yazili(URUNLER.a, "8690000000001"), { barkodla: new Map() });
  assert.deepEqual([bagli.satirlar[0].ad, bagli.satirlar[0].durum, bagli.sayilar.bekleyen], ["Tişört", "gecerli", 0]);
  // Ürünün birimi ya da arşivi sonradan değişti: Tamamla'yı durduran neden görünür
  assert.deepEqual(kodlari(bir(["8690000000001", null, "2"], yazili({ ...URUNLER.a, satisBirimi: "kg" }, "8690000000001")).satirlar[0]), ["onceden_adetle_degil"]);
  assert.deepEqual(kodlari(bir(["8690000000001", null, "2"], yazili({ ...URUNLER.a, arsivde: true }, "8690000000001")).satirlar[0]), ["arsivdeki_urun"]);
  // Stok koduyla eşlenmiş satırın uyarısı yeniden önizlemede de durur
  assert.deepEqual(kodlari(bir([bilinmeyen, "KUPA-1", "6"], yazili(URUNLER.c, null)).satirlar[0]), ["sku_ile_eslesti"]);
  // Elle tamamen geri alınmış bekleyen satır artık beklemez
  const elle = bir([bilinmeyen, null, "6"], yazili(null, bilinmeyen, { elle: true }), { bekleyenler: new Map([[bilinmeyen, { toplam: 0, baska: 0 }]]) });
  assert.deepEqual([kodlari(elle.satirlar[0]), elle.sayilar.bekleyen], [["elle_degisti"], 0]);
  // Açılış sayımında da: barkod üründen kalkınca yüklenmiş satır "bilinmeyen" olmaz
  const sayim = sayimDosyaPlani(oku([["8690000000001", null, "2", AN, null]]), baglam({ barkodla: new Map(), oncekiler: new Map([[k(2, 0), yazili(URUNLER.a, "8690000000001")]]) }));
  assert.deepEqual([sayim.satirlar[0].onceden, sayim.satirlar[0].durum, sayim.satirlar[0].ad], [true, "gecerli", "Tişört"]);
  for (const kod of ["bekliyor_onceden", "onceden_adetle_degil"] as const) assert.match(sayimDosyaSorunMetni({ kod, seviye: "uyari", deger: bilinmeyen }, "en", "mal_kabul"), /undo the file/i);
});

test("öz: mal kabulde satırın üstüne ekleneceği adet öze girer (önizlemede görülmeyen ekleme yazılmaz); sayımda girmez", () => {
  const k = { belgeId: BELGE, surum: 1, dosyaOzeti: DOSYA };
  const oz = (mevcut: [number, { toplam: number; baska: number }][], bekleyenler: [string, { toplam: number; baska: number }][] = []) =>
    sayimPlanOzu(mkPlan([["8690000000001", null, "2"], ["8680000008880", null, "2"]], { mevcut: new Map(mevcut), bekleyenler: new Map(bekleyenler) }), k);
  const temel = oz([]);
  assert.notEqual(oz([[1, { toplam: 10, baska: 10 }]]), temel, "ürün");
  assert.notEqual(oz([], [["8680000008880", { toplam: 3, baska: 3 }]]), temel, "bekleyen barkod");
  assert.notEqual(oz([[1, { toplam: 12, baska: 12 }]]), oz([[1, { toplam: 2, baska: 2 }]]), "uyarıda görülen adet değişti");
  assert.equal(oz([[3, { toplam: 10, baska: 10 }]]), temel, "dosyada olmayan ürünün okutması önizlemeyi bayatlatmaz");
  // Barkodu tanınmadan eklenmiş ürün sonradan stok koduyla tanındı: bekleyen adet yeni dosyada da "zaten var"dır
  const skulu = mkPlan([["8680000008880", "KUPA-1", "2"]], { bekleyenler: new Map([["8680000008880", { toplam: 6, baska: 6 }]]) }).satirlar[0];
  assert.deepEqual([skulu.urunId, skulu.ustune, kodlari(skulu)], [3, 6, ["sku_ile_eslesti", "zaten_sayilmis"]]);
  const sayim = (baska: number) => sayimPlanOzu(sayimDosyaPlani(oku([["8690000000001", null, "2", AN, null]]), baglam({ mevcut: new Map([[1, { toplam: baska, baska }]]) })), k);
  assert.equal(sayim(5), sayim(0), "açılış sayımı değişmez");
});

test("XLSX: birleştirilmiş adet hücresi satır satır yinelenmez; mal kabulde ve açılış sayımında sorunlu satır", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Packing list");
  ws.addRow(["Barcode", "Qty", "Counted at", "Carton"]);
  const an = "2026-12-13 09:30";
  // 2-3: aynı ürün iki kolide, barkod ve adet birleşik. 4-5: ayrı ürünler, adet birleşik. 6-7: yalnız barkod birleşik.
  // 8-9: ürünün altında kodsuz açıklama satırı, adet birleşik
  for (const x of [["8690000000001", 10, an, "C1"], [null, null, an, "C2"], ["8690000000001", 4, an, "C3"], ["8690000000004", null, an, "C4"], ["8690000000004", 3, an, "C5"], [null, 5, an, "C6"], ["8690000000001", 1, an, "C7"], [null, null, null, "with lid"]]) ws.addRow(x);
  for (const x of ["A2:A3", "B2:B3", "B4:B5", "A6:A7", "B8:B9"]) ws.mergeCells(x);
  const bayt = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  for (const belge of ["mal_kabul", "sayim"] as const) {
    const x = await xlsxOku(bayt, { sayfaAdlari: SAYIM_SAYFA_ADLARI, tarihSaat: true, birlesik: true });
    assert.ok(!("hata" in x), "okunur");
    if ("hata" in x) return;
    const o = sayimSatirlariOku(x, sayimBasliklariTani(x.basliklar, belge).sutunlar, NAIROBI, belge);
    assert.ok(!("hata" in o), "satırlar");
    if ("hata" in o) return;
    const p = sayimDosyaPlani(o.satirlar, baglam(belge === "mal_kabul" ? { bekleyenler: new Map() } : {}));
    assert.deepEqual(
      p.satirlar.map((s) => [s.satir, s.yazilir, s.adet, kodlari(s)]),
      [
        [2, true, 10, []],
        [3, false, null, ["adet_birlesik"]],
        [4, false, 4, ["adet_birlesik"]],
        [5, false, null, ["adet_birlesik"]],
        [6, true, 3, []],
        [7, true, 5, []],
        [8, true, 1, []],
        [9, false, null, belge === "sayim" ? ["kod_yok", "adet_birlesik", "zaman_yok"] : ["kod_yok", "adet_birlesik"]],
      ],
      belge,
    );
    assert.equal(p.sayilar.adet, 19, "birleşik adet bir kez");
  }
  // Seçeneksiz okuma (ürün içe aktarma) değişmez: birleşik hücrenin değeri her satırda, ek alan yok
  const urunler = await xlsxOku(bayt);
  assert.ok(!("hata" in urunler) && !("birlesik" in urunler) && JSON.stringify(urunler.satirlar[1][1][1]) === JSON.stringify(urunler.satirlar[0][1][1]), "seçeneksiz okuma aynı");
});

test("öz: dosyanın başka mal kabulde olması özü değiştirir (bayat önizleme yazmaz); sayımın özü aynı", () => {
  const p = mkPlan([["8690000000001", null, "2"]]);
  const k = { belgeId: BELGE, surum: 1, dosyaOzeti: DOSYA };
  assert.equal(sayimPlanOzu(p, k), sayimPlanOzu(p, { ...k, baskaBelgeler: [] }));
  assert.notEqual(sayimPlanOzu(p, k), sayimPlanOzu(p, { ...k, baskaBelgeler: [7] }));
  assert.notEqual(sayimPlanOzu(p, { ...k, baskaBelgeler: [7] }), sayimPlanOzu(p, { ...k, baskaBelgeler: [7, 8] }));
});

test("mal kabul dosyası: metinler dosyadaki adetlerin alınmış sayıldığını, yeniden okutulmayacağını ve satırın dosyayla düzeltildiğini söyler", () => {
  const en = sayimDosyaMetinleri("en", "mal_kabul");
  const tr = sayimDosyaMetinleri("tr", "mal_kabul");
  for (const x of [en.ekran.aciklama, en.ekran.sonrasi!, en.ekran.okutmaUyarisi!]) {
    assert.match(x, /already count/i);
    assert.match(x, /don't scan the same items again/i);
    assert.match(x, /undo (it|this file|the file)/i);
  }
  for (const x of [tr.ekran.aciklama, tr.ekran.sonrasi!, tr.ekran.okutmaUyarisi!]) {
    assert.match(x, /alınmış sayılır/);
    assert.match(x, /yeniden okutmayın/);
    assert.match(x, /dosyayı geri al/i);
  }
  assert.doesNotMatch(en.ekran.aciklama, /Still count/);
  assert.doesNotMatch(en.sorun.bekleyen_barkod, /row is undone/);
  assert.match(en.sorun.bekleyen_barkod, /undo the file/);
  assert.match(tr.sorun.bekleyen_barkod, /dosyayı geri al/);
  assert.deepEqual([sayimDosyaMetinleri("en").ekran.sonrasi, sayimDosyaMetinleri("en").ekran.okutmaUyarisi], [null, null], "açılış sayımında yok");
  assert.match(read("src/components/magaza/sayim-dosyasi.tsx"), /m\.sonrasi \? /, "sonuç kartında");
  assert.match(read("src/components/magaza/sayim-ekrani.tsx"), /\{fis === "mal_kabul" && acik && dosyaVar \? /, "okutma ekranında");
});

test("metin: İngilizcede sayı 1 ise tekil", () => {
  for (const belge of ["sayim", "mal_kabul"] as const) {
    const e = sayimDosyaMetinleri("en", belge).ekran;
    const tekil = [e.yukle("1"), e.bekleyen("1"), e.sonucBekleyen("1"), e.onceden("1"), e.dosyaSatiri("1", null), e.dosyaSatiri("1", "1"), e.geriAlOnay("a.csv", "1"), e.geriAlindi("a.csv", "1"), e.cokSatirli("1"), e.atla("1"), e.dahaFazla("1"), e.sonuc("1", "1", "1")];
    for (const x of tekil) assert.doesNotMatch(x, /\b1 (rows|products|barcodes)\b|\b1 \w+ (are|were|match)\b/i, x);
    assert.match(e.yukle("2"), /\b2 rows\b/);
    for (const kod of ["dosya_onceden", "formul_sonucu", "gizli_satir", "sayi_hucresi_kod"] as const) {
      const s = (sayi: number) => sayimDosyaSorunMetni({ kod, seviye: "not", param: { sayi } }, "en", belge);
      assert.doesNotMatch(s(1), /\b1 (rows|formula cells|barcodes|hidden rows)\b|[|{}]/, s(1));
      assert.match(s(1200), /\b1,200 (rows|formula cells|barcodes|hidden rows)\b/, s(1200));
    }
  }
});
