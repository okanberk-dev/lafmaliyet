// Perakende kataloğunun toplu içe aktarması (KP-21; docs/PERAKENDE-KATALOG.md §10), veritabanısız. Veritabanıyla uçtan uca
// akış tests/perakende-ice-aktarma-db.test.ts'te.
//
// dosya      Tür içerikten (zip XLSX, eski .xls ret), yoksa uzantıdan; CSV'nin kodlaması (BOM, UTF-8, 1252 + not) ve
//            ayrıştırması (ayıraç seçimi, sep=, tırnak, satır sonları, boş kayıt, sınırlar).
// zip        Elle kurulmuş zip'lerle: açılınca büyüyen, çok girdili, şifreli ve kesik dosya durur; okuyucuların ayrıştığı
//            zip (sayılmamış kayıt, önde yem, ZIP64'e geçiren EOCD alanı) durur; exceljs'in yazdığı geçer.
// xlsx       Sayfa seçimi, gizli satır, sayı barkod, sıfır dolgulu biçim, tarih, formül, hata değeri, zengin metin.
// başlık     EN, TR ve eş adlar; para sütununun ayracı; çift sütun; anahtar sütunu; yok sayılan ve sessiz sütunlar; maliyet.
// hücre      Bilimsel gösterim, sayı kod, tarih, doğru/yanlış, "-" ile temizleme; tutar tablosu; birim ve evet/hayır.
// plan       K1'in her dalı, boş hücre ve temizleme, nitelik, vergi kodu, uyarılar, maliyet; özellik: uygulanmış kataloğa
//            aynı satırlar 0 işlem verir; plan özü kararlı.
// geri alma  Ürün başına karar: geri döner, atlanır (değişti, çakışma, stok), arşivlenir.
// metin      Her kodun iki dilde metni; İngilizcede Türkçe harf yok; sema ve kural hataMetni'nden geçer.
// kitap      Şablon → xlsxOku → planKur 3.500 üründe 0 işlem (yönetici, müdür, TR); formül yok; kod sütunları Metin; müdürün
//            dosyalarında maliyet yok; hata dosyası düzeltilip yüklenince yalnız düzeltilen satırlar işlenir; rapor sayfaları.
// saflık     Saf dosyalar sunucuya ve veritabanına bağlı değil, tablo adını anmaz; ekran bileşeni yazıcıyı içe aktarmaz.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";

import ExcelJS from "exceljs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Degisiklik } from "../src/components/magaza/ice-aktarma-degisiklik";
import { gs1SaglamaHanesi, NITELIK_EN_COK } from "../src/lib/perakende/katalog";
import { hataMetni, urunMetinleri } from "../src/lib/perakende/urun-metin";
import {
  baslikAnahtari,
  baslikPuani,
  basliklariTani,
  birimOku,
  dosyaTutariOku,
  evetHayirOku,
  girdiKur,
  girdiSutunlari,
  hucreOku,
  ICE_ALANLARI,
  ICE_SORUNLARI,
  iceSorun,
  rakamAnahtari,
  satirOku,
  SUTUNLAR,
  temizleMi,
  type HucreSonucu,
  type IceRapor,
  type IceSorunKodu,
  type OkunanSatir,
} from "../src/lib/perakende/ice-aktarma";
import {
  csvCoz,
  dosyaTuru,
  hucreHam,
  hucreMetni,
  ICE_AKTARMA_EN_COK,
  ICE_DOSYA_ADI_EN_COK,
  iceDosyaAdi,
  ICE_GIRDI_EN_COK,
  metinCoz,
  sutunHarfi,
  type HamHucre,
  type OkunanTablo,
} from "../src/lib/perakende/ice-aktarma-dosya";
import {
  aktarmaDosyaAdi,
  hataliSatirKitabi,
  katalogDosyaAdi,
  katalogKitabi,
  KITAP_NITELIK_SUTUNU,
  kitapBaytlari,
  nitelikSutunlari,
  raporKitabi,
  sablonBasligi,
  vergiAciklamasi,
} from "../src/lib/perakende/ice-aktarma-kitap";
import { alanDegeriMetni, alanEtiketi, alanKirilimiMetni, iceAktarmaMetinleri, iceSorunMetni, sutunAdi } from "../src/lib/perakende/ice-aktarma-metin";
import {
  ayniDeger,
  degisiklikSatirlari,
  urunBilgisiEkle,
  geriAlmaOzu,
  geriAlmaPlani,
  nitelikBirlestir,
  planKur,
  planOzu,
  type AktarmaKaydi,
  type Islem,
  type KatalogSatiri,
  type Plan,
} from "../src/lib/perakende/ice-aktarma-plan";
import { xlsxOku, zipDenetle } from "../src/server/tablo/xlsx-oku";

const ROOT = join(import.meta.dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

const KE = { country: "KE", currency: "KES" };
const TR = { country: "TR", currency: "TRY" };
const ean = (govde: string) => govde + gs1SaglamaHanesi(govde);
const puan = (b: string[]) => baslikPuani(b, "KES", "KE");
const bayt = (s: string) => new TextEncoder().encode(s);

function urun(o: Partial<KatalogSatiri> & { id: number }): KatalogSatiri {
  return {
    rev: 1,
    arsivlendiAt: null,
    ad: `Ürün ${o.id}`,
    barkod: null,
    sku: null,
    grupKodu: null,
    nitelikler: [],
    kategoriYolu: null,
    satisBirimi: "adet",
    fiyat: 1_000_00,
    listeFiyati: null,
    vergiKodu: null,
    alisMaliyeti: null,
    menseUlke: null,
    ambalajBirimi: null,
    miktarBirimi: null,
    siniflandirmaKodu: null,
    aktif: true,
    ...o,
  };
}

/** Başlık ve hücrelerden okunan satırlar (ilk veri satırı 2) */
function oku(basliklar: string[], satirlar: HamHucre[][], o: { currency?: string; country?: string; maliyet?: boolean } = {}): OkunanSatir[] {
  const t = basliklariTani(basliklar, { currency: o.currency ?? "KES", country: o.country ?? "KE", maliyet: o.maliyet ?? true });
  assert.deepEqual(t.hatalar, [], "başlıkta dosya hatası yok");
  return satirlar.map((r, i) => satirOku([i + 2, r], t.sutunlar, { currency: o.currency ?? "KES", country: o.country ?? "KE" }));
}

function plan(
  basliklar: string[],
  satirlar: HamHucre[][],
  katalog: KatalogSatiri[],
  o: { geri?: number[]; sube?: { country: string; currency: string; vergiVarsayilani?: string | null }; maliyet?: boolean } = {},
): Plan {
  const sube = o.sube ?? KE;
  return planKur({
    satirlar: oku(basliklar, satirlar, { currency: sube.currency, country: sube.country, maliyet: o.maliyet ?? true }),
    katalog,
    geriArsivlenen: new Set(o.geri ?? []),
    sube,
    maliyet: o.maliyet ?? true,
  });
}

const kodlar = (p: { sorunlar: { satir: number | null; kod: IceSorunKodu }[] }, satir?: number) => p.sorunlar.filter((s) => satir === undefined || s.satir === satir).map((s) => s.kod);
const islemOf = (p: Plan, satir: number) => p.islemler.find((i) => i.satir === satir);

// ---------------------------------------------------------------- Dosya

test("dosyaTuru: zip imzası XLSX, eski .xls imzası ret, uzantıyla CSV, öbürü bilinmeyen", () => {
  assert.deepEqual(dosyaTuru(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1]), "urunler.dat"), { tur: "xlsx" });
  const xls = dosyaTuru(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1]), "urunler.xls");
  assert.ok("hata" in xls && xls.hata.kod === "tur_desteklenmiyor" && xls.hata.param?.tur === "xls", "eski .xls reddedilir");
  assert.deepEqual(dosyaTuru(bayt("SKU,Name"), "urunler.csv"), { tur: "csv" });
  assert.deepEqual(dosyaTuru(bayt("SKU,Name"), "URUNLER.TXT"), { tur: "csv" });
  assert.deepEqual(dosyaTuru(bayt("SKU\tName"), "urunler.tsv"), { tur: "csv" });
  const pdf = dosyaTuru(bayt("%PDF-1.7"), "urunler.pdf");
  assert.ok("hata" in pdf && pdf.hata.kod === "tur_desteklenmiyor" && pdf.hata.param?.tur === "bilinmeyen", "bilinmeyen tür");
  const bos = dosyaTuru(new Uint8Array(), "urunler.csv");
  assert.ok("hata" in bos && bos.hata.kod === "dosya_bos", "boş dosya");
});

test("metinCoz: UTF-8, UTF-16LE ve UTF-16BE BOM'u; geçersiz UTF-8 Windows-1252 olarak okunur ve not düşer; BOM atılır", () => {
  assert.deepEqual(metinCoz(new Uint8Array([0xef, 0xbb, 0xbf, ...bayt("SKU;Ad")])), { metin: "SKU;Ad", notlar: [] });
  const le = new Uint8Array([0xff, 0xfe, ...[..."Café"].flatMap((c) => [c.charCodeAt(0), 0])]);
  assert.deepEqual(metinCoz(le), { metin: "Café", notlar: [] });
  const be = new Uint8Array([0xfe, 0xff, ...[..."Café"].flatMap((c) => [0, c.charCodeAt(0)])]);
  assert.deepEqual(metinCoz(be), { metin: "Café", notlar: [] });
  const r = metinCoz(new Uint8Array([0x43, 0x61, 0x66, 0xe9]));
  assert.equal(r.metin, "Café");
  assert.deepEqual(
    r.notlar.map((n) => n.kod),
    ["kodlama_1252"],
  );
  assert.deepEqual(metinCoz(bayt("Ürün,Fiyat")), { metin: "Ürün,Fiyat", notlar: [] }, "BOM'suz geçerli UTF-8");
});

test("csvCoz: virgül, noktalı virgül ve sekme başlığı en çok tanıyandan seçilir", () => {
  const v = csvCoz("SKU,Name,Price\nA1,Duvet,1990", puan);
  assert.ok(!("hata" in v), "virgül okunur");
  assert.deepEqual(v.basliklar, ["SKU", "Name", "Price"]);
  assert.deepEqual(v.satirlar, [[2, ["A1", "Duvet", "1990"]]]);
  const nv = csvCoz("SKU;Name;Price\nA1;Duvet, King;1.990", puan);
  assert.ok(!("hata" in nv), "noktalı virgül okunur");
  assert.deepEqual(nv.satirlar, [[2, ["A1", "Duvet, King", "1.990"]]]);
  const s = csvCoz("SKU\tName\nA1\tDuvet, King; Navy", puan);
  assert.ok(!("hata" in s), "sekme okunur");
  assert.deepEqual(s.satirlar, [[2, ["A1", "Duvet, King; Navy"]]]);
});

test("csvCoz: BOM'lu \";\" CSV'de virgüllü bilimsel barkod (\"8,68E+12\") satır hatası olur, barkod olarak okunmaz", () => {
  const m = metinCoz(new Uint8Array([0xef, 0xbb, 0xbf, ...bayt("SKU;Barcode;Name;Price (TRY)\r\nA-1;8,68E+12;Elma;1.250\r\n")]));
  const t = csvCoz(m.metin, (b) => baslikPuani(b, "TRY", "TR"));
  assert.ok(!("hata" in t), "noktalı virgül CSV okunur");
  assert.deepEqual(t.satirlar, [[2, ["A-1", "8,68E+12", "Elma", "1.250"]]]);
  const [s] = oku(t.basliklar, [t.satirlar[0][1]], { currency: "TRY" });
  assert.deepEqual(
    s.sorunlar.map((h) => [h.kod, h.param]),
    [["bilimsel_gosterim", { deger: "8,68E+12" }]],
  );
  assert.equal(s.alanlar.barkod, undefined, "bozuk barkod alana yazılmaz");
});

test("csvCoz: sep= satırı ayıracı verir, satır numarasına sayılmaz", () => {
  const r = csvCoz("sep=;\r\nSKU;Name\r\nA1;Duvet, King", puan);
  assert.ok(!("hata" in r), "okunur");
  assert.deepEqual(r.basliklar, ["SKU", "Name"]);
  assert.deepEqual(r.satirlar, [[2, ["A1", "Duvet, King"]]]);
});

test("csvCoz: tırnaklı alan, \"\" kaçışı ve tırnak içinde satır sonu; satır no kayıt sırasıdır", () => {
  const r = csvCoz('SKU,Name\nA1,"Duvet ""King"", 200x220"\nA2,"iki\nsatır"\nA3,12" pillow', puan);
  assert.ok(!("hata" in r), "okunur");
  assert.deepEqual(r.satirlar, [
    [2, ["A1", 'Duvet "King", 200x220']],
    [3, ["A2", "iki\nsatır"]],
    [4, ["A3", '12" pillow']],
  ]);
});

test("csvCoz: CRLF, LF ve CR satır sonları", () => {
  const r = csvCoz("SKU,Name\r\nA1,X\rA2,Y\nA3,Z\r\n", puan);
  assert.ok(!("hata" in r), "okunur");
  assert.deepEqual(r.satirlar, [
    [2, ["A1", "X"]],
    [3, ["A2", "Y"]],
    [4, ["A3", "Z"]],
  ]);
});

test("csvCoz: kapanmamış tırnak açıldığı kaydı söyler", () => {
  const r = csvCoz('SKU,Name\nA1,"açık\nA2,X', puan);
  assert.ok("hata" in r && r.hata.kod === "tirnak_kapanmadi" && r.hata.param?.satir === 2, "tırnak kapanmadı, 2. kayıt");
});

test("csvCoz: boş kayıt atlanır ama numarası sayılır; fazla hücre atılır, eksik hücre boş; uzun hücre kesilir", () => {
  const uzun = "x".repeat(1_001);
  const r = csvCoz(`SKU,Name\n\nA1,X\n,\nA2\nA3,Y,FAZLA\nA4,${uzun}`, puan);
  assert.ok(!("hata" in r), "okunur");
  assert.deepEqual(r.satirlar, [
    [3, ["A1", "X"]],
    [5, ["A2", null]],
    [6, ["A3", "Y"]],
    [7, ["A4", { u: "x".repeat(100) }]],
  ]);
});

test("csvCoz: 10.000 satır geçer, 10.001 satır cok_satir; başlıksız, boş ve verisiz dosya", () => {
  const satirlar = (n: number) => ["SKU,Name", ...Array.from({ length: n }, (_, i) => `S${i},Ad ${i}`)].join("\n");
  const tam = csvCoz(satirlar(ICE_AKTARMA_EN_COK), puan);
  assert.ok(!("hata" in tam) && tam.satirlar.length === ICE_AKTARMA_EN_COK, "10.000 satır okunur");
  const fazla = csvCoz(satirlar(ICE_AKTARMA_EN_COK + 1), puan);
  assert.ok("hata" in fazla && fazla.hata.kod === "cok_satir", "10.001 satır reddedilir");
  const baslik = csvCoz("foo,bar\n1,2", puan);
  assert.ok("hata" in baslik && baslik.hata.kod === "baslik_yok", "başlık tanınmaz");
  const bos = csvCoz(" \n ", puan);
  assert.ok("hata" in bos && bos.hata.kod === "dosya_bos", "boş metin");
  const veri = csvCoz("SKU,Name\n,\n", puan);
  assert.ok("hata" in veri && veri.hata.kod === "veri_yok", "ürün satırı yok");
});

// ---------------------------------------------------------------- Zip

interface ZipGirdisi {
  ad: string;
  veri: Uint8Array;
  yontem?: number;
  bayrak?: number;
  acik?: number;
}

/** Elle kurulmuş zip (CRC denetlenmez: sınır açılmış boyuta bakar) */
function zip(girdiler: ZipGirdisi[]): Buffer {
  const yereller: Buffer[] = [];
  const merkez: Buffer[] = [];
  let ofset = 0;
  for (const g of girdiler) {
    const ad = Buffer.from(g.ad);
    const y = Buffer.alloc(30);
    y.writeUInt32LE(0x04034b50, 0);
    y.writeUInt16LE(20, 4);
    y.writeUInt16LE(g.bayrak ?? 0, 6);
    y.writeUInt16LE(g.yontem ?? 0, 8);
    y.writeUInt32LE(g.veri.length, 18);
    y.writeUInt32LE(g.acik ?? g.veri.length, 22);
    y.writeUInt16LE(ad.length, 26);
    const m = Buffer.alloc(46);
    m.writeUInt32LE(0x02014b50, 0);
    m.writeUInt16LE(20, 4);
    m.writeUInt16LE(20, 6);
    m.writeUInt16LE(g.bayrak ?? 0, 8);
    m.writeUInt16LE(g.yontem ?? 0, 10);
    m.writeUInt32LE(g.veri.length, 20);
    m.writeUInt32LE(g.acik ?? g.veri.length, 24);
    m.writeUInt16LE(ad.length, 28);
    m.writeUInt32LE(ofset, 42);
    yereller.push(y, ad, Buffer.from(g.veri));
    merkez.push(m, ad);
    ofset += 30 + ad.length + g.veri.length;
  }
  const dizin = Buffer.concat(merkez);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0);
  son.writeUInt16LE(girdiler.length, 8);
  son.writeUInt16LE(girdiler.length, 10);
  son.writeUInt32LE(dizin.length, 12);
  son.writeUInt32LE(ofset, 16);
  return Buffer.concat([...yereller, dizin, son]);
}

async function kitap(kur: (wb: ExcelJS.Workbook) => void): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  kur(wb);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

test("zip: 50 MB'a açılan girdi, toplamda sınırı aşan girdiler ve 600 girdi acilmis_cok_buyuk", () => {
  const sifir = deflateRawSync(Buffer.alloc(50 * 1024 * 1024));
  assert.equal(zipDenetle(zip([{ ad: "xl/sharedStrings.xml", veri: sifir, yontem: 8 }]))?.kod, "acilmis_cok_buyuk");
  const yirmibes = deflateRawSync(Buffer.alloc(25 * 1024 * 1024));
  assert.equal(
    zipDenetle(
      zip([
        { ad: "a.xml", veri: yirmibes, yontem: 8 },
        { ad: "b.xml", veri: yirmibes, yontem: 8 },
      ]),
    )?.kod,
    "acilmis_cok_buyuk",
    "iki girdi toplamda 50 MB",
  );
  const cok = zip(Array.from({ length: 600 }, (_, i) => ({ ad: `f${i}.xml`, veri: bayt("x") })));
  assert.equal(zipDenetle(cok)?.kod, "acilmis_cok_buyuk", "600 girdi");
  assert.equal(zipDenetle(zip(Array.from({ length: 500 }, (_, i) => ({ ad: `f${i}.xml`, veri: bayt("x") })))), null, "500 girdi geçer");
});

test("zip: şifreli girdi, desteklenmeyen sıkıştırma, kesik dosya ve EOCD'siz dosya dosya_acilmadi", async () => {
  assert.equal(zipDenetle(zip([{ ad: "a.xml", veri: bayt("gizli"), bayrak: 1 }]))?.kod, "dosya_acilmadi");
  assert.equal(zipDenetle(zip([{ ad: "a.xml", veri: bayt("bzip"), yontem: 12 }]))?.kod, "dosya_acilmadi");
  assert.equal(zipDenetle(zip([{ ad: "a.xml", veri: bayt("bozuk deflate"), yontem: 8 }]))?.kod, "dosya_acilmadi");
  const gercek = await kitap((wb) => wb.addWorksheet("Products").addRow(["SKU"]));
  assert.equal(zipDenetle(gercek.subarray(0, Math.floor(gercek.length / 2)))?.kod, "dosya_acilmadi", "yarısı kesik");
  assert.equal(zipDenetle(bayt("PK\x03\x04 zip değil"))?.kod, "dosya_acilmadi");
  // Merkezi dizin dosyanın dışını gösteriyor
  const kaymis = zip([{ ad: "a.xml", veri: bayt("x") }]);
  kaymis.writeUInt32LE(0xfffff, kaymis.length - 6);
  assert.equal(zipDenetle(kaymis)?.kod, "dosya_acilmadi");
});

test("zip: exceljs'in yazdığı gerçek XLSX sınırdan geçer; küçük sınırla durur", async () => {
  const gercek = await kitap((wb) => {
    const ws = wb.addWorksheet("Products");
    ws.addRow(["SKU", "Name", "Price"]);
    for (let i = 0; i < 200; i++) ws.addRow([`S${i}`, `Ad ${i}`, 1990]);
  });
  assert.equal(zipDenetle(gercek), null);
  assert.equal(zipDenetle(gercek, { girdi: 2, acik: 40 * 1024 * 1024 })?.kod, "acilmis_cok_buyuk", "girdi sınırı");
  assert.equal(zipDenetle(gercek, { girdi: 500, acik: 1_000 })?.kod, "acilmis_cok_buyuk", "açılmış boyut sınırı");
});

/** Zip'te EOCD alanı yazar (gerçek XLSX'in EOCD'si yorumsuz, son 22 bayt) */
function eocdYaz(b: Buffer, alan: { disk?: number; dizinDiski?: number; diskte?: number; sayi?: number; boyut?: number; ofset?: number }): Buffer {
  const k = Buffer.from(b);
  const e = k.length - 22;
  if (alan.disk !== undefined) k.writeUInt16LE(alan.disk, e + 4);
  if (alan.dizinDiski !== undefined) k.writeUInt16LE(alan.dizinDiski, e + 6);
  if (alan.diskte !== undefined) k.writeUInt16LE(alan.diskte, e + 8);
  if (alan.sayi !== undefined) k.writeUInt16LE(alan.sayi, e + 10);
  if (alan.boyut !== undefined) k.writeUInt32LE(alan.boyut, e + 12);
  if (alan.ofset !== undefined) k.writeUInt32LE(alan.ofset, e + 16);
  return k;
}

type Ayrisma = "duzgun" | "fazla_kayit" | "onde_yem" | "zip64" | "disk";

/**
 * Gerçek XLSX'e açılınca `acik` bayt olan deflate'li "xl/media/bomba.bin" eklenir. `duzgun`: EOCD bombayı sayar. Öbürleri
 * zip okuyucularının ayrıştığı biçimler (KP21-ZIP-1, KP21-GUV-1): 32 bitlik EOCD'yi sayan okuyucu bombayı görmez, JSZip
 * (exceljs) görür. `fazla_kayit`: EOCD'nin sayısı bombayı saymaz, boyutu sayar. `onde_yem`: önde tek girdili yem zip; EOCD'nin
 * ofseti yemin merkezi kaydını gösterir, JSZip aradaki farkı öne eklenmiş veri sayıp gerçek dizine kayar. `zip64` (boyut
 * 0xFFFFFFFF) ve `disk` (disk 0xFFFF): EOCD bombasız dizini, ZIP64 kaydı bombalı dizini gösterir
 */
function bombali(gercek: Buffer, tur: Ayrisma, veri: Buffer, acik: number): Buffer {
  const e = gercek.length - 22;
  const n = gercek.readUInt16LE(e + 10);
  const dizinBoyutu = gercek.readUInt32LE(e + 12);
  const dizinOfseti = gercek.readUInt32LE(e + 16);
  const yereller = gercek.subarray(0, dizinOfseti);
  const dizin = gercek.subarray(dizinOfseti, dizinOfseti + dizinBoyutu);
  const ad = Buffer.from("xl/media/bomba.bin");
  const y = Buffer.alloc(30);
  y.writeUInt32LE(0x04034b50, 0);
  y.writeUInt16LE(20, 4);
  y.writeUInt16LE(8, 8);
  y.writeUInt32LE(veri.length, 18);
  y.writeUInt32LE(acik, 22);
  y.writeUInt16LE(ad.length, 26);
  const m = Buffer.alloc(46);
  m.writeUInt32LE(0x02014b50, 0);
  m.writeUInt16LE(20, 4);
  m.writeUInt16LE(20, 6);
  m.writeUInt16LE(8, 10);
  m.writeUInt32LE(veri.length, 20);
  m.writeUInt32LE(acik, 24);
  m.writeUInt16LE(ad.length, 28);
  m.writeUInt32LE(dizinOfseti, 42);
  const bombaYerel = Buffer.concat([y, ad, veri]);
  const bombaMerkez = Buffer.concat([m, ad]);
  const yeniDizin = dizinOfseti + bombaYerel.length;
  const S = dizinBoyutu + bombaMerkez.length;
  const eocd = (disk: number, sayi: number, boyut: number, ofset: number) => {
    const s = Buffer.alloc(22);
    s.writeUInt32LE(0x06054b50, 0);
    s.writeUInt16LE(disk, 4);
    s.writeUInt16LE(sayi, 8);
    s.writeUInt16LE(sayi, 10);
    s.writeUInt32LE(boyut, 12);
    s.writeUInt32LE(ofset, 16);
    return s;
  };
  const govde = [yereller, bombaYerel, dizin, bombaMerkez];
  if (tur === "duzgun") return Buffer.concat([...govde, eocd(0, n + 1, S, yeniDizin)]);
  if (tur === "fazla_kayit") return Buffer.concat([...govde, eocd(0, n, S, yeniDizin)]);
  if (tur === "onde_yem") {
    const yemAd = Buffer.from("a.xml");
    const yy = Buffer.alloc(30);
    yy.writeUInt32LE(0x04034b50, 0);
    yy.writeUInt32LE(1, 18);
    yy.writeUInt32LE(1, 22);
    yy.writeUInt16LE(yemAd.length, 26);
    const ym = Buffer.alloc(46);
    ym.writeUInt32LE(0x02014b50, 0);
    ym.writeUInt32LE(1, 20);
    ym.writeUInt32LE(1, 24);
    ym.writeUInt16LE(yemAd.length, 28);
    const yemYerel = Buffer.concat([yy, yemAd, Buffer.from("x")]);
    // Yemin merkezi kaydı, gerçek zip'in kendi başına göre dizin ofsetinde (mutlak) durur
    const on = Buffer.concat([yemYerel, Buffer.alloc(yeniDizin - yemYerel.length), ym, yemAd]);
    return Buffer.concat([on, ...govde, eocd(0, 1, S, yeniDizin)]);
  }
  // zip64 / disk: bombasız dizin, ardından bombalı dizin, ZIP64 EOCD kaydı ve yer göstericisi
  const bombaliDizin = yeniDizin + dizinBoyutu;
  const z64 = Buffer.alloc(56);
  z64.writeUInt32LE(0x06064b50, 0);
  z64.writeBigUInt64LE(BigInt(44), 4);
  z64.writeUInt16LE(45, 12);
  z64.writeUInt16LE(45, 14);
  z64.writeBigUInt64LE(BigInt(n + 1), 24);
  z64.writeBigUInt64LE(BigInt(n + 1), 32);
  z64.writeBigUInt64LE(BigInt(S), 40);
  z64.writeBigUInt64LE(BigInt(bombaliDizin), 48);
  const yer = Buffer.alloc(20);
  yer.writeUInt32LE(0x07064b50, 0);
  yer.writeBigUInt64LE(BigInt(bombaliDizin + S), 8);
  yer.writeUInt32LE(1, 16);
  const son = tur === "zip64" ? eocd(0, n, 0xffffffff, yeniDizin) : eocd(0xffff, n, dizinBoyutu, yeniDizin);
  return Buffer.concat([yereller, bombaYerel, dizin, dizin, bombaMerkez, z64, yer, son]);
}

test("zip: okuyucuların ayrıştığı zip'ler (sayılmamış kayıt, önde yem, ZIP64'e geçiren alan) dosya_acilmadi; exceljs açmaz", async () => {
  const gercek = Buffer.from(
    await kitap((wb) => {
      const ws = wb.addWorksheet("Products");
      ws.addRow(["SKU", "Name"]);
      ws.addRow(["A1", "Elma"]);
    }),
  );
  const acik = 50 * 1024 * 1024;
  const veri = deflateRawSync(Buffer.alloc(acik));
  assert.equal(zipDenetle(bombali(gercek, "duzgun", veri, acik))?.kod, "acilmis_cok_buyuk", "aynı bomba EOCD'de sayılınca sınırda durur");
  for (const tur of ["fazla_kayit", "onde_yem", "zip64", "disk"] as const) {
    const b = bombali(gercek, tur, veri, acik);
    assert.ok(b.length < 200_000, `${tur}: 50 MB'lık bomba küçük dosyaya sığar`);
    assert.equal(zipDenetle(b)?.kod, "dosya_acilmadi", tur);
    const r = await xlsxOku(b);
    assert.ok("hata" in r && r.hata.kod === "dosya_acilmadi", `${tur}: xlsxOku exceljs'e vermeden durur`);
  }
});

test("zip: EOCD'nin her alanı denetlenir; yorumlu EOCD geçer", async () => {
  const gercek = Buffer.from(await kitap((wb) => wb.addWorksheet("Products").addRow(["SKU"])));
  const e = gercek.length - 22;
  const n = gercek.readUInt16LE(e + 10);
  const boyut = gercek.readUInt32LE(e + 12);
  const ofset = gercek.readUInt32LE(e + 16);
  assert.equal(zipDenetle(gercek), null, "değişmemiş dosya geçer");
  const bozuklar: [string, Parameters<typeof eocdYaz>[1]][] = [
    ["disk 1", { disk: 1 }],
    ["disk 0xFFFF", { disk: 0xffff }],
    ["dizin diski 1", { dizinDiski: 1 }],
    ["dizin diski 0xFFFF", { dizinDiski: 0xffff }],
    ["bu diskteki sayı farklı", { diskte: n + 1 }],
    ["bu diskteki sayı 0xFFFF", { diskte: 0xffff }],
    ["toplam 0xFFFF", { diskte: 0xffff, sayi: 0xffff }],
    ["boyut 0xFFFFFFFF", { boyut: 0xffffffff }],
    ["boyut kısa", { boyut: boyut - 1 }],
    ["boyut uzun", { boyut: boyut + 1 }],
    ["ofset 0xFFFFFFFF", { ofset: 0xffffffff }],
    ["sayı eksik (son kayıt sayılmamış)", { diskte: n - 1, sayi: n - 1 }],
  ];
  for (const [ad, alan] of bozuklar) assert.equal(zipDenetle(eocdYaz(gercek, alan))?.kod, "dosya_acilmadi", ad);
  assert.equal(ofset + boyut, e, "exceljs'in dizini tam EOCD'de biter");
  // EOCD 1 der, dizinde 600 kayıt: 500 girdi sınırı sayıyla atlatılamaz
  const cok = zip(Array.from({ length: 600 }, (_, i) => ({ ad: `f${i}.xml`, veri: bayt("x") })));
  assert.equal(zipDenetle(eocdYaz(cok, { diskte: 1, sayi: 1 }))?.kod, "dosya_acilmadi", "sayılmamış 599 kayıt");
  const yorum = Buffer.from("yorum");
  const yorumlu = Buffer.concat([gercek, yorum]);
  yorumlu.writeUInt16LE(yorum.length, e + 20);
  assert.equal(zipDenetle(yorumlu), null, "yorumlu EOCD geçer");
});

// ---------------------------------------------------------------- xlsxOku

test("xlsxOku: Products ikinci sırada olsa da okunur ve not düşer; Instructions not düşürmez", async () => {
  const r = await xlsxOku(
    await kitap((wb) => {
      wb.addWorksheet("Notlar").addRow(["bir not"]);
      const ws = wb.addWorksheet("Products");
      ws.addRow(["SKU", "Name"]);
      ws.addRow(["A1", "Duvet"]);
    }),
  );
  assert.ok(!("hata" in r), "okunur");
  assert.equal(r.sayfa, "Products");
  assert.deepEqual(r.basliklar, ["SKU", "Name"]);
  assert.deepEqual(r.satirlar, [[2, ["A1", "Duvet"]]]);
  assert.deepEqual(
    r.notlar.map((n) => [n.kod, n.param]),
    [["okunan_sayfa", { ad: "Products" }]],
  );
  const t = await xlsxOku(
    await kitap((wb) => {
      const ws = wb.addWorksheet("Ürünler");
      ws.addRow(["SKU"]);
      ws.addRow(["A1"]);
      wb.addWorksheet("Instructions").addRow(["How to use"]);
    }),
  );
  assert.ok(!("hata" in t) && t.sayfa === "Ürünler" && t.notlar.length === 0, "Ürünler okunur, açıklama sayfası not düşürmez");
});

test("xlsxOku: ürün sayfası yoksa görünen ilk sayfa okunur, gizli sayfa atlanır; sayfasız dosya", async () => {
  const r = await xlsxOku(
    await kitap((wb) => {
      const g = wb.addWorksheet("Eski");
      g.state = "hidden";
      g.addRow(["SKU"]);
      g.addRow(["GIZLI"]);
      const ws = wb.addWorksheet("Sayfa1");
      ws.addRow(["SKU"]);
      ws.addRow(["A1"]);
    }),
  );
  assert.ok(!("hata" in r) && r.sayfa === "Sayfa1", "görünen ilk sayfa");
  assert.deepEqual(r.satirlar, [[2, ["A1"]]]);
  const zipDegil = await xlsxOku(zip([{ ad: "deneme.txt", veri: bayt("merhaba") }]));
  assert.ok("hata" in zipDegil && ["dosya_acilmadi", "sayfa_yok"].includes(zipDegil.hata.kod), "XLSX olmayan zip okunmaz");
});

test("xlsxOku: gizli satır notu; boş satır atlanır, satır no dosyadaki; çok sütun", async () => {
  const r = await xlsxOku(
    await kitap((wb) => {
      const ws = wb.addWorksheet("Products");
      ws.addRow(["SKU", "Name"]);
      ws.addRow(["A1", "X"]).hidden = true;
      ws.addRow([]);
      ws.addRow(["A3", "Y"]);
    }),
  );
  assert.ok(!("hata" in r), "okunur");
  assert.deepEqual(r.satirlar, [
    [2, ["A1", "X"]],
    [4, ["A3", "Y"]],
  ]);
  assert.deepEqual(
    r.notlar.map((n) => [n.kod, n.param]),
    [["gizli_satir", { sayi: 1 }]],
  );
  const genis = await xlsxOku(
    await kitap((wb) => {
      const ws = wb.addWorksheet("Products");
      ws.getCell(1, 1).value = "SKU";
      ws.getCell(1, 251).value = "Fazla";
      ws.getCell(2, 1).value = "A1";
    }),
  );
  assert.ok("hata" in genis && genis.hata.kod === "cok_sutun", "251 sütun");
});

test("xlsxOku: sayı barkod, sıfır dolgulu biçim, tarih, formül, hata değeri, zengin metin ve bağlantı", async () => {
  const r = await xlsxOku(
    await kitap((wb) => {
      const ws = wb.addWorksheet("Products");
      ws.addRow(["SKU", "Barcode", "Name", "Price"]);
      ws.addRow(["A1", 6291234567890, { richText: [{ text: "Duv" }, { text: "et" }] }, { formula: "1990*1", result: 1990 }]);
      const s = ws.addRow(["A2", 123, { text: "Pillow", hyperlink: "https://example.com" }, { formula: "1+1" }]);
      s.getCell(2).numFmt = "0000000000000";
      ws.addRow(["A3", new Date(Date.UTC(2024, 0, 5)), { error: "#N/A" }, true]);
    }),
  );
  assert.ok(!("hata" in r), "okunur");
  const [s2, s3, s4] = r.satirlar.map((x) => x[1]);
  assert.deepEqual(s2, ["A1", { n: 6291234567890 }, "Duvet", { n: 1990 }]);
  assert.equal(hucreMetni(s2[1]), "6291234567890");
  assert.deepEqual(s3, ["A2", { n: 123, g: 13 }, "Pillow", { fy: true }]);
  assert.equal(hucreMetni(s3[1]), "0000000000123");
  assert.deepEqual(s4, ["A3", { d: "2024-01-05" }, { e: "#N/A" }, { b: true }]);
  assert.deepEqual(
    r.notlar.map((n) => [n.kod, n.param]),
    [["formul_sonucu", { sayi: 1 }]],
    "yalnız saklı sonucu kullanılan formül sayılır",
  );
  const sayac = { sayiKod: 0 };
  assert.deepEqual(hucreOku("barkod", s2[1], { currency: "KES", sayac }), { deger: "6291234567890" });
  assert.deepEqual(hucreOku("barkod", s3[1], { currency: "KES", sayac }), { deger: "0000000000123" });
  assert.equal(sayac.sayiKod, 2, "sayı hücresinden gelen barkod sayılır");
});

test("hucreHam: exceljs değerlerinin ham hali", () => {
  assert.equal(hucreHam(null), null);
  assert.equal(hucreHam("   "), null);
  assert.equal(hucreHam(" A1 "), " A1 ", "kırpılmaz");
  assert.deepEqual(hucreHam(5, "0"), { n: 5, g: 1 });
  assert.deepEqual(hucreHam(5, "#,##0"), { n: 5 });
  assert.deepEqual(hucreHam({ formula: "A1", result: { error: "#REF!" } }), { e: "#REF!" });
  assert.deepEqual(hucreHam({ sharedFormula: "A1", result: "x" }), "x");
  assert.deepEqual(hucreHam({ text: { richText: [{ text: "a" }, { text: "b" }] }, hyperlink: "h" }), "ab");
  assert.deepEqual(hucreHam({ tuhaf: 1 }), { e: "?" });
  assert.equal(hucreHam("a\u0000b"), "a\u0001b", "NUL JSON'a girmez, denetim karakteri kalır");
  assert.deepEqual(hucreHam("y".repeat(1_500)), { u: "y".repeat(100) });
});

// ---------------------------------------------------------------- Başlıklar

const EN_BASLIKLAR = [
  "Panel ID",
  "SKU",
  "Barcode",
  "Name",
  "Price (KES)",
  "List price (KES)",
  "Tax code",
  "Unit",
  "Category",
  "Group code",
  "On sale",
  "Low-stock threshold",
  "Country of origin (KRA)",
  "Packaging unit (KRA)",
  "Quantity unit (KRA)",
  "Classification code (KRA)",
  "Cost (KES)",
];

test("başlık: EN ve TR şablon başlıkları her alanı tanır; eş adlar, büyük/küçük harf, İ ve ı", () => {
  const en = basliklariTani(EN_BASLIKLAR, { currency: "KES", country: "KE", maliyet: true });
  assert.deepEqual(en.hatalar, []);
  assert.deepEqual(
    en.sutunlar.map((s) => s?.alan),
    [...ICE_ALANLARI],
  );
  const tr = basliklariTani(
    SUTUNLAR.map((s) => (s.ek === "para" ? `${s.tr} (KES)` : s.ek === "kra" ? `${s.tr} (KRA)` : s.tr)),
    { currency: "KES", country: "KE", maliyet: true },
  );
  assert.deepEqual(
    tr.sutunlar.map((s) => s?.alan),
    [...ICE_ALANLARI],
  );
  const es: [string, string][] = [
    ["GTIN, UPC, EAN, or ISBN", "barkod"],
    ["EAN13", "barkod"],
    ["Variant Barcode", "barkod"],
    ["Variant SKU", "sku"],
    ["Stok kodu", "sku"],
    ["Title", "ad"],
    ["Product name", "ad"],
    ["SATIŞ FİYATI", "fiyat"],
    ["satış fiyatı", "fiyat"],
    ["Birim", "satisBirimi"],
    ["aktif", "aktif"],
    ["Variant Price", "fiyat"],
    ["Compare-at price", "listeFiyati"],
    ["VAT code", "vergiKodu"],
    ["taxTyCd", "vergiKodu"],
    ["SATIŞ BİRİMİ", "satisBirimi"],
    ["Kategori yolu", "kategoriYolu"],
    ["Active", "aktif"],
    ["orgnNatCd", "menseUlke"],
    ["Origin Nation Code", "menseUlke"],
    ["pkgUnitCd", "ambalajBirimi"],
    ["qtyUnitCd", "miktarBirimi"],
    ["SINIFLANDIRMA KODU", "siniflandirmaKodu"],
    ["KRA item class code", "siniflandirmaKodu"],
    ["Cost per item", "alisMaliyeti"],
    ["panel kimliği", "panelNo"],
  ];
  for (const [b, alan] of es) {
    const t = basliklariTani(["SKU", b], { currency: "KES", country: "KE", maliyet: true });
    assert.equal(b === "Variant SKU" || b === "Stok kodu" ? t.hatalar[0]?.kod : t.sutunlar[1]?.alan, b === "Variant SKU" || b === "Stok kodu" ? "cift_sutun" : alan, b);
  }
  assert.deepEqual(baslikAnahtari("﻿Price (KES)"), { anahtar: "price", ayrac: "KES" });
  assert.deepEqual(baslikAnahtari("GTIN, UPC, EAN, or ISBN"), { anahtar: "gtinupceanorisbn", ayrac: null });
});

test("başlık: eş ad tablosu çakışmasız; her şablon başlığı kendi alanına düşer", () => {
  const goruldu = new Map<string, string>();
  for (const s of SUTUNLAR) {
    for (const k of new Set([baslikAnahtari(s.en).anahtar, baslikAnahtari(s.tr).anahtar, ...s.esAdlar])) {
      assert.ok(!goruldu.has(k) || goruldu.get(k) === s.anahtar, `${k} iki alanda`);
      goruldu.set(k, s.anahtar);
      assert.match(k, /^[a-z0-9]+$/, `${k} normalleştirilmiş`);
    }
  }
});

test("başlık: para sütununun ayracı şubenin para birimi; KRA ve öbür ayraçlar yok sayılır", () => {
  for (const b of ["Price (KES)", "Price (KSh)", "Price (Kshs)", "Price (K.Sh.)", "Price"]) {
    const t = basliklariTani(["SKU", b], { currency: "KES", country: "KE", maliyet: true });
    assert.equal(t.sutunlar[1]?.alan, "fiyat", b);
  }
  const usd = basliklariTani(["SKU", "Price (USD)"], { currency: "KES", country: "KE", maliyet: true });
  assert.deepEqual(
    usd.hatalar.map((h) => [h.kod, h.param]),
    [["para_birimi_sutun", { sutun: "Price (USD)", birim: "USD", beklenen: "KES" }]],
  );
  for (const b of ["Fiyat (TL)", "Fiyat (₺)", "Fiyat (TRY)"]) assert.equal(basliklariTani(["SKU", b], { currency: "TRY", country: "TR", maliyet: true }).sutunlar[1]?.alan, "fiyat", b);
  assert.equal(basliklariTani(["SKU", "Fiyat (KES)"], { currency: "TRY", country: "TR", maliyet: true }).hatalar[0]?.kod, "para_birimi_sutun");
  assert.equal(basliklariTani(["SKU", "Packaging unit (KRA)"], { currency: "KES", country: "KE", maliyet: true }).sutunlar[1]?.alan, "ambalajBirimi");
  assert.equal(basliklariTani(["SKU", "On sale (Yes/No)"], { currency: "KES", country: "KE", maliyet: true }).sutunlar[1]?.alan, "aktif");
});

test("başlık: çift sütun, anahtar sütunu yok ve hiçbir alan tanınmaz dosya hatası", () => {
  const cift = basliklariTani(["SKU", "Barcode", "EAN"], { currency: "KES", country: "KE", maliyet: true });
  assert.deepEqual(
    cift.hatalar.map((h) => [h.kod, h.param]),
    [["cift_sutun", { sutunlar: "B, C", alan: "barkod" }]],
  );
  assert.deepEqual(
    basliklariTani(["Name", "Price"], { currency: "KES", country: "KE", maliyet: true }).hatalar.map((h) => h.kod),
    ["anahtar_sutun_yok"],
  );
  assert.deepEqual(
    basliklariTani(["foo", "", "bar"], { currency: "KES", country: "KE", maliyet: true }).hatalar.map((h) => h.kod),
    ["baslik_yok"],
  );
  assert.equal(sutunHarfi(0), "A");
  assert.equal(sutunHarfi(25), "Z");
  assert.equal(sutunHarfi(26), "AA");
  assert.equal(sutunHarfi(249), "IP");
});

test("başlık: düz ID, Regular price, Categories ve Woo nitelik çifti yok sayılır ve listelenir; Error ve Row sessiz; boş başlık sessiz", () => {
  const t = basliklariTani(["SKU", "ID", "Regular price", "Categories", "Attribute 1 name", "Error", "Row", "", "Hata", "Satır"], {
    currency: "KES",
    country: "KE",
    maliyet: true,
  });
  assert.deepEqual(t.hatalar, []);
  assert.deepEqual(
    t.sutunlar.map((s) => s?.alan ?? null),
    ["sku", null, null, null, null, null, null, null, null, null],
  );
  assert.deepEqual(
    t.notlar.map((n) => [n.kod, n.param]),
    [["yok_sayilan_sutunlar", { adlar: "ID, Regular price, Categories, Attribute 1 name" }]],
  );
});

test("başlık: nitelik sütunu; aynı niteliğe iki sütun ve geçersiz nitelik adı dosya hatası", () => {
  const t = basliklariTani(["SKU", "Attribute: Colour", "NİTELİK: Ebat"], { currency: "KES", country: "KE", maliyet: true });
  assert.deepEqual(
    t.sutunlar.map((s) => s?.sutun),
    ["sku", "nitelik:Colour", "nitelik:Ebat"],
  );
  assert.deepEqual(
    basliklariTani(["SKU", "Attribute: Colour", "Nitelik: colour"], { currency: "KES", country: "KE", maliyet: true }).hatalar.map((h) => [h.kod, h.param]),
    [["cift_nitelik_sutunu", { ad: "Colour" }]],
  );
  // Ad çevrilmez: Colour ile Renk iki ayrı nitelik (katalog adı dosyadaki gibi saklar)
  assert.deepEqual(basliklariTani(["SKU", "Attribute: Colour", "Nitelik: Renk"], { currency: "KES", country: "KE", maliyet: true }).hatalar, []);
  assert.deepEqual(
    basliklariTani(["SKU", "Attribute:  "], { currency: "KES", country: "KE", maliyet: true }).hatalar.map((h) => h.kod),
    ["nitelik_adi_gecersiz"],
  );
  assert.deepEqual(
    basliklariTani(["SKU", `Attribute: ${"x".repeat(31)}`], { currency: "KES", country: "KE", maliyet: true }).hatalar.map((h) => h.kod),
    ["nitelik_adi_gecersiz"],
  );
});

test("başlık: müdürde Cost sütunu atılır ve not düşer, yöneticide tanınır", () => {
  const mudur = basliklariTani(["SKU", "Cost (KES)"], { currency: "KES", country: "KE", maliyet: false });
  assert.deepEqual(mudur.sutunlar, [mudur.sutunlar[0], null]);
  assert.deepEqual(
    mudur.notlar.map((n) => n.kod),
    ["maliyet_yok_sayildi"],
  );
  const yonetici = basliklariTani(["SKU", "Cost (KES)"], { currency: "KES", country: "KE", maliyet: true });
  assert.equal(yonetici.sutunlar[1]?.alan, "alisMaliyeti");
  assert.deepEqual(yonetici.notlar, []);
});

test("girdiKur: yalnız tanınan sütunlar, tanınan sütunlarda boş satır atlanır; verisiz ve çok büyük girdi", () => {
  const tablo: OkunanTablo = {
    basliklar: ["SKU", "Description", "Name"],
    satirlar: [
      [2, ["A1", "uzun açıklama", "Duvet"]],
      [3, [null, "yalnız açıklama", null]],
    ],
    notlar: [iceSorun("kodlama_1252")],
  };
  const t = basliklariTani(tablo.basliklar, { currency: "KES", country: "KE", maliyet: true });
  const r = girdiKur(tablo, t);
  assert.ok("girdi" in r, "girdi kurulur");
  assert.deepEqual(r.girdi.basliklar, ["SKU", "Name"]);
  assert.deepEqual(r.girdi.sutunlar, ["sku", "ad"]);
  assert.deepEqual(r.girdi.satirlar, [[2, ["A1", "Duvet"]]]);
  assert.deepEqual(
    r.girdi.notlar.map((n) => n.kod),
    ["kodlama_1252", "yok_sayilan_sutunlar"],
  );
  const bos = girdiKur({ ...tablo, satirlar: [[3, [null, "x", null]]] }, t);
  assert.ok("hata" in bos && bos.hata.kod === "veri_yok", "tanınan sütunlarda veri yok");
  const iri = "y".repeat(900);
  const buyuk = girdiKur(
    {
      basliklar: ["SKU", "Name"],
      satirlar: Array.from({ length: Math.ceil(ICE_GIRDI_EN_COK / 1_800) + 10 }, (_, i) => [i + 2, [iri, iri]] as [number, HamHucre[]]),
      notlar: [],
    },
    basliklariTani(["SKU", "Name"], { currency: "KES", country: "KE", maliyet: true }),
  );
  assert.ok("hata" in buyuk && buyuk.hata.kod === "acilmis_cok_buyuk", "16 MB'ı aşan girdi");
});

// ---------------------------------------------------------------- Hücre

const ctx = { currency: "KES" };
const hataKodu = (r: HucreSonucu) => ("hata" in r ? r.hata.kod : null);

test("hücre: bilimsel gösterim ve sayı kod kod sütununda hata; tarih her alanda; doğru/yanlış yalnız Satışta", () => {
  assert.equal(hataKodu(hucreOku("barkod", "8.68E+12", ctx)), "bilimsel_gosterim");
  assert.equal(hataKodu(hucreOku("sku", " 6.29e12 ", ctx)), "bilimsel_gosterim");
  // Türkçe ve Avrupa yerel ayarlı tablo programı ";" CSV'ye virgülle yazar; eksi üs de kısaltmadır
  for (const k of ["8,68E+12", "8,68E12", "8,68e+12", "8.68E-3", "8,68E-3"]) {
    for (const currency of ["KES", "TRY"]) {
      assert.deepEqual(hucreOku("barkod", k, { currency }), { hata: { kod: "bilimsel_gosterim", param: { deger: k } } }, `${k} ${currency}`);
    }
  }
  assert.equal(hataKodu(hucreOku("sku", "6,29E+12", ctx)), "bilimsel_gosterim");
  assert.deepEqual(hucreOku("sku", "A-8,68", ctx), { deger: "A-8,68" }, "virgüllü ama bilimsel olmayan kod geçer");
  assert.equal(hataKodu(hucreOku("barkod", { n: 1e15 }, ctx)), "sayi_kod");
  assert.equal(hataKodu(hucreOku("barkod", { n: 12.5 }, ctx)), "sayi_kod");
  assert.equal(hataKodu(hucreOku("sku", { n: -3 }, ctx)), "sayi_kod");
  assert.deepEqual(hucreOku("barkod", { n: 999_999_999_999_999 }, ctx), { deger: "999999999999999" });
  for (const alan of ["ad", "fiyat", "barkod", "aktif", "satisBirimi", "kategoriYolu", "nitelik"] as const) {
    assert.deepEqual(hucreOku(alan, { d: "2024-01-05" }, ctx), { hata: { kod: "tarih_hucresi", param: { deger: "2024-01-05" } } }, alan);
  }
  assert.equal(hataKodu(hucreOku("ad", { b: true }, ctx)), "dogru_yanlis_yeri");
  assert.equal(hataKodu(hucreOku("fiyat", { b: false }, ctx)), "dogru_yanlis_yeri");
  assert.deepEqual(hucreOku("aktif", { b: false }, ctx), { deger: false });
  assert.equal(hataKodu(hucreOku("ad", { e: "#N/A" }, ctx)), "hata_hucresi");
  assert.equal(hataKodu(hucreOku("fiyat", { fy: true }, ctx)), "formul_sonucsuz");
  assert.equal(hataKodu(hucreOku("ad", { u: "x" }, ctx)), "hucre_cok_uzun");
  assert.deepEqual(hucreOku("ad", null, ctx), { bos: true });
  assert.deepEqual(hucreOku("ad", "   ", ctx), { bos: true });
  assert.deepEqual(hucreOku("ad", { n: 2024 }, ctx), { deger: "2024" }, "metin alanında sayı metne döner");
});

test("hücre: \"-\" temizlenebilir alanda temizler, öbüründe temizlenemez", () => {
  for (const t of ["-", " – ", "—"]) assert.ok(temizleMi(t.trim()), `${t} temizleme işareti`);
  for (const alan of ["listeFiyati", "vergiKodu", "kategoriYolu", "grupKodu", "menseUlke", "ambalajBirimi", "miktarBirimi", "siniflandirmaKodu", "alisMaliyeti", "nitelik"] as const) {
    assert.deepEqual(hucreOku(alan, "-", ctx), { temizle: true }, alan);
  }
  for (const alan of ["panelNo", "sku", "barkod", "ad", "fiyat", "satisBirimi", "aktif"] as const) {
    assert.deepEqual(hucreOku(alan, " – ", ctx), { hata: { kod: "temizlenemez", param: { alan } } }, alan);
  }
});

test("hücre: Panel no 1..2^31-1 rakam; kodlar katalog şemasıyla normalleşir, şema hatası sema", () => {
  assert.deepEqual(hucreOku("panelNo", " 12 ", ctx), { deger: 12 });
  assert.deepEqual(hucreOku("panelNo", { n: 7 }, ctx), { deger: 7 });
  for (const v of ["0", "abc", "2147483648", "12345678901", "-4"]) assert.equal(hataKodu(hucreOku("panelNo", v, ctx)), "panel_no_gecersiz", v);
  assert.deepEqual(hucreOku("sku", " nv-bej  200 ", ctx), { deger: "NV-BEJ 200" });
  assert.deepEqual(hucreOku("barkod", "6 001234 567890", ctx), { deger: "6001234567890" });
  assert.deepEqual(hucreOku("vergiKodu", "b", ctx), { deger: "B" });
  assert.deepEqual(hucreOku("kategoriYolu", "Bedroom>Bed Linen", ctx), { deger: "Bedroom > Bed Linen" });
  const tr = hucreOku("barkod", "ÇAY123", ctx);
  assert.ok("hata" in tr && tr.hata.kod === "sema" && /^Barkodda/.test(tr.hata.metin ?? ""), "barkodda Türkçe harf şemaya takılır");
  assert.equal(hataKodu(hucreOku("menseUlke", "KEN", ctx)), "sema");
  assert.equal(hataKodu(hucreOku("nitelik", "z".repeat(61), ctx)), "sema");
  assert.deepEqual(hucreOku("nitelik", "  Navy  Blue ", ctx), { deger: "Navy Blue" });
});

test("hücre: satır başına en çok beş hata; hücre metni değerde", () => {
  const t = basliklariTani(["SKU", "Barcode", "Name", "Price", "List price", "Unit", "On sale"], { currency: "KES", country: "KE", maliyet: true });
  const s = satirOku([9, [{ d: "2024-01-01" }, "1E5", { e: "#REF!" }, "abc", "-5", "box", "maybe"]], t.sutunlar, ctx);
  assert.equal(s.satir, 9);
  assert.equal(s.sorunlar.length, 5);
  assert.deepEqual(
    s.sorunlar.map((x) => [x.kod, x.sutun, x.deger]),
    [
      ["tarih_hucresi", "sku", "2024-01-01"],
      ["bilimsel_gosterim", "barkod", "1E5"],
      ["hata_hucresi", "ad", "#REF!"],
      ["tutar_gecersiz", "fiyat", "abc"],
      ["tutar_eksi", "listeFiyati", "-5"],
    ],
  );
});

test("tutar: yerelden bağımsız okunur, yalnız şubenin para işareti atılır", () => {
  const kabul: HamHucre[] = ["1990", "1,990", "1.990", "1,990.00", "1.990,00", "KES 1,990", "Ksh1990", "1,990/=", "Sh 1 990", "1 990", { n: 1990 }, { n: 1990.0000000001 }];
  for (const h of kabul) assert.deepEqual(dosyaTutariOku(h, "KES"), { deger: 199_000 }, JSON.stringify(h));
  const ret: [HamHucre, string][] = [
    ["$1,990", "tutar_gecersiz"],
    ["₺1990", "tutar_gecersiz"],
    ["-5", "tutar_eksi"],
    ["(5)", "tutar_eksi"],
    ["1e3", "tutar_gecersiz"],
    ["1,99,0", "tutar_gecersiz"],
    ["1.9900", "tutar_gecersiz"],
    ["12345,678", "tutar_gecersiz"],
    ["KES", "tutar_gecersiz"],
    ["1.990.00", "tutar_gecersiz"],
    [{ n: -1 }, "tutar_eksi"],
    [{ n: 19.999 }, "tutar_gecersiz"],
  ];
  for (const [h, kod] of ret) assert.deepEqual(dosyaTutariOku(h, "KES"), { hata: kod }, JSON.stringify(h));
  assert.deepEqual(dosyaTutariOku("1,990.50", "KES"), { deger: 199_050 }, "kuruş okunur, kural reddeder");
  assert.deepEqual(dosyaTutariOku({ n: 1990.5 }, "KES"), { deger: 199_050 });
  assert.deepEqual(dosyaTutariOku("1.990,50", "TRY"), { deger: 199_050 });
  assert.deepEqual(dosyaTutariOku("₺1.990,50", "TRY"), { deger: 199_050 });
  assert.deepEqual(dosyaTutariOku("1.990.000", "KES"), { deger: 199_000_000 });
  assert.deepEqual(dosyaTutariOku("19.9", "TRY"), { deger: 1_990 });
});

test("tutar: KES'te kuruş ürün kuralıyla reddedilir (İngilizcede whole KES)", () => {
  const katalog = [urun({ id: 1, sku: "A1" })];
  for (const fiyat of ["1,990.50", { n: 1990.5 }] as HamHucre[]) {
    const p = plan(["SKU", "Price"], [["A1", fiyat]], katalog);
    const s = p.sorunlar.find((x) => x.kod === "kural");
    assert.ok(s && /^Fiyat tam KES olmalı/.test(s.metin ?? ""), "kural cümlesi");
    assert.match(hataMetni(s.metin ?? "", "en"), /whole KES/);
    assert.equal(p.islemler.length, 0);
  }
  const tr = plan(["SKU", "Fiyat (TL)"], [["A1", "1.990,50"]], katalog, { sube: TR });
  assert.deepEqual(islemOf(tr, 2), { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { fiyat: 1_000_00 }, sonra: { fiyat: 199_050 } }, "TRY'de kuruş geçer");
});

test("birim ve evet/hayır: eşlemeler ve hatalar", () => {
  for (const [v, b] of [
    ["pcs", "adet"],
    ["Piece", "adet"],
    ["Adet", "adet"],
    ["each", "adet"],
    ["pair", "cift"],
    ["ÇİFT", "cift"],
    ["set", "takim"],
    ["Takım", "takim"],
    ["Pack", "paket"],
    ["m", "metre"],
    ["kg", "kg"],
    ["Kilogram", "kg"],
  ] as const)
    assert.equal(birimOku(v), b, v);
  assert.equal(birimOku("box"), null);
  assert.equal(hataKodu(hucreOku("satisBirimi", "box", ctx)), "birim_gecersiz");
  assert.deepEqual(hucreOku("satisBirimi", "Pair", ctx), { deger: "cift" });
  for (const [v, b] of [
    ["Yes", true],
    ["no", false],
    ["TRUE", true],
    ["Evet", true],
    ["HAYIR", false],
    ["1", true],
    ["0", false],
    ["Y", true],
    ["n", false],
  ] as const)
    assert.equal(evetHayirOku(v), b, v);
  assert.equal(evetHayirOku("maybe"), null);
  assert.equal(hataKodu(hucreOku("aktif", "maybe", ctx)), "evet_hayir");
  assert.deepEqual(hucreOku("aktif", { n: 0 }, ctx), { deger: false });
});

// ---------------------------------------------------------------- Plan: K1'in her dalı

const KATALOG = (): KatalogSatiri[] => [
  urun({ id: 1, ad: "Duvet", barkod: "111", sku: "A-1" }),
  urun({ id: 2, ad: "Pillow", barkod: "222", sku: "B-2" }),
  urun({ id: 3, ad: "Sheet", barkod: "00123", sku: "00456" }),
  urun({ id: 4, ad: "Old", barkod: "444", sku: "D-4", arsivlendiAt: "2026-11-01T00:00:00Z" }),
  urun({ id: 5, ad: "Undone", barkod: "555", sku: "E-5", arsivlendiAt: "2026-12-01T00:00:00Z", rev: 3 }),
  urun({ id: 6, ad: "Towel A", barkod: "0789" }),
  urun({ id: 7, ad: "Towel B", barkod: "00789" }),
];
const B = ["Panel ID", "SKU", "Barcode", "Name", "Price"];

test("plan: barkodla, SKU ile ve ikisi aynı üründe eşleşme; iki farklı ürün iki_urun; yeni ürün; anahtarsız", () => {
  const k = KATALOG();
  const barkodla = plan(B, [[null, null, "111", null, "2,000"]], k);
  assert.deepEqual(islemOf(barkodla, 2), { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { fiyat: 1_000_00 }, sonra: { fiyat: 2_000_00 } });
  const skuIle = plan(B, [[null, "b-2", null, null, "3000"]], k);
  assert.deepEqual(islemOf(skuIle, 2), { tur: "guncelle", satir: 2, id: 2, rev: 1, once: { fiyat: 1_000_00 }, sonra: { fiyat: 3_000_00 } });
  const ikisi = plan(B, [[null, "A-1", "111", null, "2000"]], k);
  assert.equal(islemOf(ikisi, 2)?.tur, "guncelle", "barkod ve SKU aynı üründe");
  const p = plan(
    B,
    [
      [null, "B-2", "111", null, "2000"],
      [null, "N-1", "999", "Yeni", "500"],
      [null, null, null, "Adsız", "500"],
      [null, null, "00123", null, "2000"],
      [null, "00456", null, "Sheet", null],
    ],
    k,
  );
  assert.deepEqual(kodlar(p, 2), ["iki_urun"]);
  assert.deepEqual(p.sorunlar.find((s) => s.kod === "iki_urun")?.param, { barkodUrun: "Duvet (111)", skuUrun: "Pillow (222)" });
  assert.equal(islemOf(p, 3)?.tur, "ekle");
  assert.deepEqual(kodlar(p, 4), ["anahtar_yok"]);
  // Barkodla ve SKU ile aynı ürüne bağlanan iki satır
  assert.deepEqual(kodlar(p, 5), ["ayni_urun"]);
  assert.deepEqual(kodlar(p, 6), ["ayni_urun"]);
  assert.deepEqual(p.sorunlar.find((s) => s.satir === 5)?.param, { satirlar: "5, 6" });
  assert.equal(p.islemler.length, 1);
});

test("plan: Panel no başka şubeden ya da yoksa panel_no_yok; Panel no + başka ürünün barkodu anahtar_baska_urunde", () => {
  const p = plan(
    B,
    [
      ["99", null, null, null, "100"],
      ["1", null, "222", null, "100"],
      ["2", "b-2", null, "Pillow XL", null],
    ],
    KATALOG(),
  );
  assert.deepEqual(kodlar(p, 2), ["panel_no_yok"]);
  assert.deepEqual(
    p.sorunlar.filter((s) => s.satir === 3).map((s) => [s.kod, s.sutun, s.param]),
    [["anahtar_baska_urunde", "barkod", { alan: "barkod", urun: "Pillow (222)" }]],
  );
  assert.deepEqual(islemOf(p, 4), { tur: "guncelle", satir: 4, id: 2, rev: 1, once: { ad: "Pillow" }, sonra: { ad: "Pillow XL" } });
});

test("plan: sıfırsız eşdeğer barkod ve SKU eşleşir, saklı değer değişmez, sifir_farki; eşdeğer iki ürün gösteriyorsa yedek yok", () => {
  const p = plan(
    B,
    [
      [null, null, "123", null, "1500"],
      [null, null, "789", "Towel C", "900"],
    ],
    KATALOG(),
  );
  assert.deepEqual(islemOf(p, 2), { tur: "guncelle", satir: 2, id: 3, rev: 1, once: { fiyat: 1_000_00 }, sonra: { fiyat: 1_500_00 } }, "barkod değişmez");
  assert.equal(islemOf(p, 3)?.tur, "ekle", "0789 ve 00789 iki ürün: yedek eşleşme yok");
  const panelle = plan(B, [["3", "456", "123", "Sheet", null]], KATALOG());
  assert.equal(panelle.islemler.length, 0, "değişmeyen satır işlem değil");
  assert.equal(panelle.sayilar.degismeyen, 1);
  assert.deepEqual(
    [...p.sorunlar, ...panelle.sorunlar].filter((s) => s.kod === "sifir_farki").map((s) => [s.satir, s.param]),
    [
      [2, { alan: "barkod", saklanan: "00123" }],
      [2, { alan: "barkod", saklanan: "00123" }],
      [2, { alan: "sku", saklanan: "00456" }],
    ],
  );
});

test("plan: dosyada çift barkod (eşdeğer dahil), çift SKU ve çift Panel no ilgili satırların hepsini düşürür", () => {
  const p = plan(
    B,
    [
      [null, "X-1", "321", "Bir", "100"],
      [null, "X-2", "0321", "İki", "100"],
      [null, "y-9", "901", "Üç", "100"],
      [null, "Y-9", "902", "Dört", "100"],
      ["1", null, null, "Duvet 1", null],
      ["1", null, null, "Duvet 2", null],
      [null, "0777", null, "Beş", "100"],
      [null, "777", null, "Altı", "100"],
    ],
    KATALOG(),
  );
  for (const satir of [2, 3, 4, 5, 6, 7, 8, 9]) assert.deepEqual(kodlar(p, satir), ["dosyada_cift"], `${satir}. satır`);
  assert.deepEqual(p.sorunlar.find((s) => s.satir === 2)?.param, { alan: "barkod", satirlar: "3" });
  assert.deepEqual(p.sorunlar.find((s) => s.satir === 9)?.param, { alan: "sku", satirlar: "8" });
  assert.equal(p.islemler.length, 0);
  assert.equal(p.sayilar.hatali, 8);
});

test("plan: takas yasağı (A'nın barkodu B'ye, B'ninki A'ya) iki satırı da düşürür", () => {
  const panelle = plan(
    B,
    [
      ["1", null, "222", null, null],
      ["2", null, "111", null, null],
    ],
    KATALOG(),
  );
  assert.deepEqual(kodlar(panelle), ["anahtar_baska_urunde", "anahtar_baska_urunde"]);
  const panelsiz = plan(
    B,
    [
      [null, "A-1", "222", null, null],
      [null, "B-2", "111", null, null],
    ],
    KATALOG(),
  );
  assert.deepEqual(kodlar(panelsiz), ["iki_urun", "iki_urun"]);
});

test("plan: elle arşivlenen arsivde; geri almayla arşivlenen arsivden_al (alan değişmese de işlem)", () => {
  const p = plan(
    B,
    [
      [null, null, "444", null, null],
      [null, "E-5", null, null, null],
    ],
    KATALOG(),
    { geri: [5] },
  );
  assert.deepEqual(kodlar(p, 2), ["arsivde"]);
  assert.deepEqual(p.sorunlar[0].param, { urun: "Old (444)" });
  assert.deepEqual(islemOf(p, 3), { tur: "arsivden_al", satir: 3, id: 5, rev: 3, once: {}, sonra: {} });
  assert.equal(p.sayilar.arsivden, 1);
  assert.deepEqual(p.hedef, [5]);
});

test("plan: dosyada olmayan ürün sayılır (arşiv hariç)", () => {
  const p = plan(B, [[null, null, "111", null, null]], KATALOG());
  // 7 ürün, 2'si arşivde, 1'i dosyada
  assert.equal(p.sayilar.dosyadaOlmayan, 4);
});

// ---------------------------------------------------------------- Boş hücre ve temizleme

const TUM = ["SKU", "Name", "Price", "List price", "Tax code", "Unit", "Category", "Group code", "On sale", "Country of origin", "Packaging unit", "Quantity unit", "Classification code", "Cost"];
const DOLU = (): KatalogSatiri =>
  urun({
    id: 1,
    sku: "A-1",
    barkod: "111",
    ad: "Duvet",
    fiyat: 2_000_00,
    listeFiyati: 2_500_00,
    vergiKodu: "C",
    satisBirimi: "takim",
    kategoriYolu: "Bedroom > Duvets",
    grupKodu: "DV",
    aktif: false,
    menseUlke: "TR",
    ambalajBirimi: "BX",
    miktarBirimi: "U",
    siniflandirmaKodu: "5020",
    alisMaliyeti: 900_00,
  });

test("boş hücre: hiçbir alanı değiştirmez", () => {
  const p = plan(TUM, [["A-1", ...TUM.slice(1).map(() => null)]], [DOLU()]);
  assert.equal(p.islemler.length, 0);
  assert.equal(p.sayilar.degismeyen, 1);
  assert.deepEqual(p.sorunlar, []);
});

test("\"-\": temizlenebilir alanları temizler, öbürlerinde temizlenemez", () => {
  const temiz = ["listeFiyati", "vergiKodu", "kategoriYolu", "grupKodu", "menseUlke", "ambalajBirimi", "miktarBirimi", "siniflandirmaKodu", "alisMaliyeti"];
  const p = plan(TUM, [["A-1", null, null, "-", "-", null, "-", "-", null, "-", "-", "-", "-", "-"]], [DOLU()]);
  const i = islemOf(p, 2);
  assert.ok(i && i.tur === "guncelle", "güncelleme");
  assert.deepEqual(Object.keys(i.sonra).sort(), [...temiz].sort());
  for (const k of temiz) assert.equal(i.sonra[k as keyof typeof i.sonra], null, k);
  assert.equal(i.once.vergiKodu, "C");
  assert.equal(p.sayilar.temizlenen, temiz.length);
  assert.equal(p.sayilar.alanlar.listeFiyati, 1);
  for (const [n, b] of [
    [1, "Name"],
    [2, "Price"],
    [5, "Unit"],
    [8, "On sale"],
  ] as const) {
    const satir: HamHucre[] = ["A-1", ...TUM.slice(1).map(() => null)];
    satir[n] = "-";
    const r = plan(TUM, [satir], [DOLU()]);
    assert.deepEqual(kodlar(r), ["temizlenemez"], b);
  }
  for (const b of ["SKU", "Barcode", "Panel ID"]) {
    const r = plan([b, "Name"], [["-", "x"]], [DOLU()]);
    assert.deepEqual(kodlar(r), ["temizlenemez"], b);
  }
});

test("yeni ürün: ad ya da fiyat boşsa yeni_urun_eksik; varsayılanlar adet ve satışta; temizlenen alan boş", () => {
  const p = plan(
    ["SKU", "Barcode", "Name", "Price", "List price", "Attribute: Colour"],
    [
      ["N-1", null, null, "100", null, null],
      ["N-2", null, "Ad", null, null, null],
      ["N-3", null, "Throw", "1,500", "-", "Navy"],
    ],
    [],
  );
  assert.deepEqual(
    p.sorunlar.map((s) => [s.satir, s.kod, s.param]),
    [
      [2, "yeni_urun_eksik", { alanlar: "ad" }],
      [3, "yeni_urun_eksik", { alanlar: "fiyat" }],
    ],
  );
  assert.deepEqual(islemOf(p, 4), {
    tur: "ekle",
    satir: 4,
    sonra: {
      ad: "Throw",
      barkod: null,
      sku: "N-3",
      grupKodu: null,
      nitelikler: [{ name: "Colour", value: "Navy" }],
      kategoriYolu: null,
      satisBirimi: "adet",
      fiyat: 1_500_00,
      listeFiyati: null,
      vergiKodu: null,
      alisMaliyeti: null,
      menseUlke: null,
      ambalajBirimi: null,
      miktarBirimi: null,
      siniflandirmaKodu: null,
      aktif: true,
    },
  });
  assert.equal(p.sayilar.yeni, 1);
});

// ---------------------------------------------------------------- Nitelik

test("nitelik: var olan yerinde değişir, yeni sona eklenir, \"-\" siler, sütunu olmayan kalır", () => {
  const katalog = [
    urun({
      id: 1,
      sku: "A-1",
      nitelikler: [
        { name: "Colour", value: "Beige" },
        { name: "Size", value: "200x220" },
        { name: "Material", value: "Cotton" },
      ],
    }),
  ];
  const p = plan(["SKU", "Attribute: colour", "Attribute: Pattern", "Nitelik: SIZE"], [["A-1", "Navy", "Striped", "-"]], katalog);
  const i = islemOf(p, 2);
  assert.ok(i && i.tur === "guncelle", "güncelleme");
  assert.deepEqual(i.sonra.nitelikler, [
    { name: "Colour", value: "Navy" },
    { name: "Material", value: "Cotton" },
    { name: "Pattern", value: "Striped" },
  ]);
  assert.equal(p.sayilar.temizlenen, 1, "kaldırılan nitelik");
  assert.deepEqual(
    nitelikBirlestir([{ name: "Size", value: "L" }], [{ ad: "Colour", deger: null }]),
    [{ name: "Size", value: "L" }],
    "olmayanı silmek bir şey yapmaz",
  );
});

test("nitelik: sıra farkı değişiklik değil; 9. nitelik sema", () => {
  assert.ok(
    ayniDeger(
      "nitelikler",
      [
        { name: "Colour", value: "Navy" },
        { name: "Size", value: "L" },
      ],
      [
        { name: "size", value: "L" },
        { name: "COLOUR", value: "Navy" },
      ],
    ),
    "küme olarak eşit",
  );
  assert.ok(!ayniDeger("nitelikler", [{ name: "Colour", value: "Navy" }], [{ name: "Colour", value: "navy" }]), "değer büyük/küçük harf duyarlı");
  const katalog = [
    urun({
      id: 1,
      sku: "A-1",
      nitelikler: [
        { name: "Size", value: "L" },
        { name: "Colour", value: "Navy" },
      ],
    }),
  ];
  assert.equal(plan(["SKU", "Attribute: Colour", "Attribute: Size"], [["A-1", "Navy", "L"]], katalog).islemler.length, 0, "aynı nitelikler");
  const sekiz = urun({ id: 1, sku: "A-1", nitelikler: Array.from({ length: NITELIK_EN_COK }, (_, i) => ({ name: `N${i}`, value: "v" })) });
  const p = plan(["SKU", "Attribute: Dokuz"], [["A-1", "v"]], [sekiz]);
  assert.deepEqual(kodlar(p), ["sema"]);
  assert.match(p.sorunlar[0].metin ?? "", /en çok 8 nitelik/);
});

// ---------------------------------------------------------------- Vergi kodu, uyarılar, maliyet

// Mağaza oranını değiştirebildiğinden (sahibin kararı, 14 Aralık 2026; §7.1) boş kod ile mağazanın bugünkü oranına eşit kod
// ayrıdır: boş kod mağazanın oranını izler, yazılmış kod ürünün kendi oranıdır. İçe aktarma da ürün formu ve toplu işlem
// gibi kodu olduğu gibi karşılaştırır (docs/PERAKENDE-KATALOG.md §10.3, §10.6)
test("vergi kodu: olduğu gibi karşılaştırılır (Kenya: boş koda B yazılır, '-' B'yi temizler); D kural", () => {
  const katalog = [urun({ id: 1, sku: "A-1", vergiKodu: null }), urun({ id: 2, sku: "B-2", vergiKodu: "B" }), urun({ id: 3, sku: "C-3", vergiKodu: "B" }), urun({ id: 4, sku: "D-4", vergiKodu: null })];
  const p = plan(
    ["SKU", "Tax code"],
    [
      ["A-1", "b"],
      ["B-2", "-"],
      ["C-3", "B"],
      ["D-4", null],
    ],
    katalog,
  );
  assert.deepEqual(
    p.islemler.map((i) => [i.satir, i.tur === "ekle" ? null : i.once.vergiKodu, i.sonra.vergiKodu]),
    [
      [2, null, "B"],
      [3, "B", null],
    ],
    "boş koda yazılan B ve '-' değişikliktir",
  );
  assert.equal(p.sayilar.degismeyen, 2, "aynı kod ve boş hücre değişmez");
  assert.equal(p.sayilar.temizlenen, 1);
  const d = plan(["SKU", "Tax code"], [["A-1", "D"]], katalog);
  assert.deepEqual(kodlar(d), ["kural"]);
  assert.match(d.sorunlar[0].metin ?? "", /^Vergi kodu B, C, A/);
  assert.ok(!ayniDeger("vergiKodu", null, "B"), "boş, ülkenin varsayılanına eşit koddan ayrı");
  assert.ok(!ayniDeger("vergiKodu", null, "C"), "C ayrı");
  assert.ok(ayniDeger("vergiKodu", "B", "B"));
  assert.ok(ayniDeger("vergiKodu", null, null));
});

test("vergi kodu: Türkiye mağazası %20 seçmişken dosyadaki 20 boş koda yazılır, '-' kendi 20'sini temizler; plan mağazanın oranından bağımsız", () => {
  const katalog = [
    urun({ id: 1, sku: "NEV-1", ad: "Nevresim", vergiKodu: null }),
    urun({ id: 2, sku: "TAB-2", ad: "Tabak", vergiKodu: "20" }),
    urun({ id: 3, sku: "HAV-3", ad: "Havlu", vergiKodu: null }),
    urun({ id: 4, sku: "KIT-4", ad: "Kitap", vergiKodu: "0" }),
  ];
  const satirlar: HamHucre[][] = [
    ["NEV-1", "20"],
    ["TAB-2", "-"],
    ["HAV-3", null],
    ["KIT-4", "0"],
  ];
  const kur = (vergiVarsayilani: string | null) => plan(["Stok kodu (SKU)", "Vergi kodu"], satirlar, katalog, { sube: { ...TR, vergiVarsayilani } });
  const p = kur("20");
  assert.deepEqual(
    p.islemler.map((i) => [i.satir, i.tur === "ekle" ? null : i.id, i.tur === "ekle" ? null : i.once.vergiKodu, i.sonra.vergiKodu]),
    [
      [2, 1, null, "20"],
      [3, 2, "20", null],
    ],
    "dosyadaki 20 yazılır (mağaza sonra %10'a geçse de ürün %20 kalır); '-' ürünü mağazanın oranına bırakır",
  );
  assert.deepEqual(p.sorunlar, []);
  assert.equal(p.sayilar.degismeyen, 2, "boş hücre ve aynı oran değişmez");
  assert.equal(p.sayilar.temizlenen, 1);
  for (const v of [null, "10", "1", "18"]) assert.equal(planOzu(kur(v)), planOzu(p), `mağazanın oranı ${v}: aynı plan`);
});

test("vergi kodu: Türkiye'de ekrandaki gibi yazılan %20 ve 20% oran olarak okunur; biçimi tutmayan hücre oranları söyler, Kenya'nın kod örneğini değil", () => {
  const tr = { currency: "TRY", country: "TR" };
  for (const [h, kod] of [
    ["%20", "20"],
    ["20%", "20"],
    [" % 10 ", "10"],
    ["%1", "1"],
    ["%0", "0"],
    ["20", "20"],
  ] as const)
    assert.deepEqual(hucreOku("vergiKodu", h, tr), { deger: kod }, h);
  assert.deepEqual(hucreOku("vergiKodu", { n: 10 }, tr), { deger: "10" }, "sayı hücresi");
  // Tablonun yüzde biçimli hücresi (%20 → 0,2) ve sıfır ondalıklı yazım ("20,00") oran olarak okunur
  for (const [h, kod] of [
    [{ n: 0.2 }, "20"],
    [{ n: 0.1 }, "10"],
    [{ n: 0.01 }, "1"],
    [{ n: 0 }, "0"],
    ["20,00", "20"],
    ["20.00", "20"],
    ["%20,00", "20"],
    ["10,0%", "10"],
  ] as const)
    assert.deepEqual(hucreOku("vergiKodu", h, tr), { deger: kod }, JSON.stringify(h));
  // Oran olmayan küsurlu sayı yine reddedilir; Kenya'da yüzde hücresi kod sayılmaz (bugünkü gibi)
  assert.deepEqual(hucreOku("vergiKodu", { n: 0.205 }, tr), { hata: { kod: "sayi_kod" } }, "0,205 oran değil");
  assert.deepEqual(hucreOku("vergiKodu", { n: 0.16 }, { currency: "KES", country: "KE" }), { hata: { kod: "sayi_kod" } }, "Kenya: 0,16 kod değil");
  assert.deepEqual(hucreOku("vergiKodu", "-", tr), { temizle: true }, "'-' yine temizler");
  const oranlar = { hata: { kod: "sema", metin: "KDV oranı %20, %10, %1 ya da %0 olmalı" } };
  for (const h of ["%", "%%20", "KDV20", "%20,5"]) assert.deepEqual(hucreOku("vergiKodu", h, tr), oranlar, h);
  assert.equal(iceSorunMetni(iceSorun("sema", { satir: 2, sutun: "vergiKodu", metin: oranlar.hata.metin }), "en", "TR"), "The VAT rate must be 20%, 10%, 1% or 0%");
  // Kenya bugünkü gibi: % işareti atılmaz, biçim hatası kod örneğiyle
  const ke = { currency: "KES", country: "KE" };
  assert.deepEqual(hucreOku("vergiKodu", "%16", ke), { hata: { kod: "sema", metin: "Vergi kodu en çok 4 harf ya da rakam olur (ör. B)" } });
  assert.deepEqual(hucreOku("vergiKodu", "b", ke), { deger: "B" });
  // Satırdan plana: yeni ürüne ve var olan ürüne %20 yazılır; tabloda olmayan %18 kuralda oranlarla reddedilir
  const katalog = [urun({ id: 1, sku: "NEV-1", vergiKodu: null })];
  const p = plan(
    ["Stok kodu (SKU)", "Ürün adı", "Fiyat (TRY)", "Vergi kodu"],
    [
      ["NEV-1", null, null, "%20"],
      ["YENI-2", "Havlu", "199,90", "10%"],
      ["YENI-3", "Perde", "450", "%18"],
    ],
    katalog,
    { sube: { ...TR, vergiVarsayilani: "20" } },
  );
  assert.deepEqual(
    p.islemler.map((i) => [i.satir, i.tur, i.sonra.vergiKodu]),
    [
      [2, "guncelle", "20"],
      [3, "ekle", "10"],
    ],
  );
  assert.deepEqual(
    p.sorunlar.map((s) => [s.satir, s.kod, s.metin]),
    [[4, "kural", "KDV oranı %20, %10, %1 ya da %0 olmalı"]],
  );
});

test("uyarılar: barkod sağlaması, sıfır fiyat, fiyat sıçraması ve barkod değişimi satırı durdurmaz", () => {
  const iyi = ean("600123456789");
  const kotu = `${iyi.slice(0, 12)}${(Number(iyi[12]) + 1) % 10}`;
  const katalog = [urun({ id: 1, sku: "A-1", barkod: ean("600111111111"), fiyat: 1_000_00 }), urun({ id: 2, sku: "B-2", fiyat: 1_000_00 })];
  const p = plan(
    ["SKU", "Barcode", "Name", "Price"],
    [
      ["N-1", kotu, "Yeni", "0"],
      ["A-1", iyi, null, "2,000"],
      ["B-2", null, null, "1,400"],
    ],
    katalog,
  );
  assert.deepEqual(
    p.sorunlar.map((s) => [s.satir, s.kod, s.param]),
    [
      [2, "barkod_saglama", { bicim: "EAN-13" }],
      [2, "fiyat_sifir", undefined],
      [3, "barkod_degisti", { eski: ean("600111111111"), yeni: iyi }],
      [3, "fiyat_sicrama", { eski: 1_000_00, yeni: 2_000_00, para: "KES" }],
    ],
  );
  assert.equal(p.islemler.length, 3, "uyarılı satırlar uygulanır");
  assert.equal(p.sayilar.uyarili, 2);
  assert.deepEqual(p.sayilar.uyariKodlari, { barkod_saglama: 1, fiyat_sifir: 1, barkod_degisti: 1, fiyat_sicrama: 1 });
  assert.equal(
    iceSorunMetni(p.sorunlar[3], "en", "KE"),
    "Price changes by more than half: 1,000\u00a0KES → 2,000\u00a0KES",
  );
});

test("maliyet: maliyet görmeyen kişide alış maliyeti plana hiç girmez", () => {
  const katalog = [urun({ id: 1, sku: "A-1", alisMaliyeti: 500_00 })];
  // Müdürün başlığı: Cost yok sayılır
  const mudur = plan(["SKU", "Name", "Price", "Cost (KES)"], [["A-1", null, "2000", "600"], ["N-1", "Yeni", "100", "50"]], katalog, { maliyet: false });
  assert.deepEqual(islemOf(mudur, 2), { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { fiyat: 1_000_00 }, sonra: { fiyat: 2_000_00 } });
  const yeni = islemOf(mudur, 3);
  assert.ok(yeni && yeni.tur === "ekle" && !("alisMaliyeti" in yeni.sonra), "yeni üründe maliyet anahtarı yok");
  // Satırda maliyet olsa da (yönetici başlığıyla okunmuş) plan maliyet görmeyen kişide yok sayar
  const satirlar = oku(["SKU", "Cost"], [["A-1", "600"]], { maliyet: true });
  const p = planKur({ satirlar, katalog, geriArsivlenen: new Set(), sube: KE, maliyet: false });
  assert.equal(p.islemler.length, 0);
  assert.ok(!JSON.stringify(degisiklikSatirlari(mudur, katalog, false)).includes("alisMaliyeti"), "değişiklik satırında maliyet yok");
  const yonetici = plan(["SKU", "Cost"], [["A-1", "600"]], katalog);
  assert.deepEqual(islemOf(yonetici, 2), { tur: "guncelle", satir: 2, id: 1, rev: 1, once: { alisMaliyeti: 500_00 }, sonra: { alisMaliyeti: 600_00 } });
});

test("değişiklik satırları: yeni üründe alan farkı yok, güncellemede [eski, yeni]", () => {
  const katalog = KATALOG();
  const p = plan(
    B,
    [
      [null, null, "111", "Duvet King", "1500"],
      [null, "N-1", null, "Yeni", "100"],
    ],
    katalog,
  );
  assert.deepEqual(degisiklikSatirlari(p, katalog, true), [
    { satir: 2, islem: "guncelle", urunId: 1, ad: "Duvet King", barkod: "111", sku: "A-1", alanlar: { ad: ["Duvet", "Duvet King"], fiyat: [1_000_00, 1_500_00] } },
    { satir: 3, islem: "ekle", urunId: null, ad: "Yeni", barkod: null, sku: "N-1", alanlar: {} },
  ]);
});

test("önizlemenin satırında fiyat ve varyant adın yanında: aynı adlı bedenler ayrılır; değişen alan yinelenmez, yalnız ekrandaki satırlarda", () => {
  const katalog = KATALOG();
  const p = plan(
    B,
    [
      [null, null, "111", "Duvet King", "1500"],
      [null, "N-1", null, "Yeni", "100"],
    ],
    katalog,
  );
  const satirlar = urunBilgisiEkle(degisiklikSatirlari(p, katalog, true), p, katalog, 50);
  assert.deepEqual(satirlar.map((d) => d.urun?.fiyat), [1_500_00, 100_00]);
  assert.deepEqual(urunBilgisiEkle(degisiklikSatirlari(p, katalog, true), p, katalog, 1).map((d) => "urun" in d), [true, false]);
  const ciz = (d: (typeof satirlar)[number]) =>
    renderToStaticMarkup(createElement(Degisiklik, { d, dil: "en", currency: "KES", country: "KE", yerel: "en-KE", sayi: String }))
      .replace(/<[^>]+>/g, " ")
      .replace(/[\s\u00a0\u202f]+/g, " ")
      .trim();
  assert.match(ciz({ ...satirlar[1], urun: { fiyat: 100_00, nitelikler: [{ name: "Size", value: "Queen" }] } }), /Yeni Queen · 100 KES/);
  assert.equal(ciz(satirlar[0]).split("1,500").length, 2, "değişen fiyat yalnız fark satırında");
});

// ---------------------------------------------------------------- Özellik testleri

/** Küçük, tohumlu rastgele sayı üreteci (testler her koşuda aynı dosyayı üretir) */
function rastgele(tohum: number) {
  let s = tohum >>> 0;
  return () => {
    s = (s * 1_664_525 + 1_013_904_223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Planın işlemlerini kataloğa uygular (testte saf birleştirme; veri katmanının yaptığının özü) */
function uygula(katalog: KatalogSatiri[], p: Plan): KatalogSatiri[] {
  let sonId = Math.max(0, ...katalog.map((u) => u.id));
  const yeni = katalog.map((u) => ({ ...u, nitelikler: u.nitelikler.map((n) => ({ ...n })) }));
  const byId = new Map(yeni.map((u) => [u.id, u]));
  for (const i of p.islemler) {
    if (i.tur === "ekle") yeni.push({ ...urun({ id: ++sonId }), ...i.sonra, alisMaliyeti: i.sonra.alisMaliyeti ?? null, rev: 1, arsivlendiAt: null });
    else {
      const u = byId.get(i.id)!;
      assert.equal(u.rev, i.rev, "planın rev'i katalogdaki");
      Object.assign(u, i.sonra);
      u.rev++;
      if (i.tur === "arsivden_al") u.arsivlendiAt = null;
    }
  }
  return yeni;
}

const OZ_BASLIK = ["Panel ID", "SKU", "Barcode", "Name", "Price (KES)", "List price", "Tax code", "Unit", "Category", "Attribute: Colour", "Attribute: Size", "On sale"];

function uretilmis(): { katalog: KatalogSatiri[]; satirlar: HamHucre[][] } {
  const r = rastgele(21);
  const sec = <T,>(x: readonly T[]) => x[Math.floor(r() * x.length)];
  const katalog: KatalogSatiri[] = [];
  for (let id = 1; id <= 300; id++) {
    katalog.push(
      urun({
        id,
        ad: `Ürün ${id}`,
        barkod: id % 7 === 0 ? `000${id}` : ean(`6001${String(id).padStart(8, "0")}`),
        sku: `SKU-${id}`,
        fiyat: (500 + id) * 100,
        nitelikler: id % 3 === 0 ? [{ name: "Colour", value: "Beige" }] : [],
        arsivlendiAt: id % 50 === 0 ? "2026-11-01T00:00:00Z" : null,
        rev: 1 + (id % 4),
      }),
    );
  }
  const satirlar: HamHucre[][] = [];
  for (let k = 0; k < 500; k++) {
    const yeniMi = k >= 340;
    const id = yeniMi ? 0 : (k % 300) + 1;
    const u = katalog[id - 1];
    const anahtar = sec(["panel", "barkod", "sku", "ikisi"] as const);
    const barkod = yeniMi ? (k % 5 === 0 ? null : ean(`7001${String(k).padStart(8, "0")}`)) : u.barkod!.startsWith("000") ? u.barkod!.replace(/^0+/, "") : u.barkod;
    satirlar.push([
      !yeniMi && anahtar === "panel" ? String(id) : null,
      yeniMi ? `NEW-${k}` : anahtar === "sku" || anahtar === "ikisi" ? u.sku!.toLowerCase() : null,
      yeniMi || anahtar === "barkod" || anahtar === "ikisi" ? barkod : null,
      yeniMi || r() < 0.3 ? `Ad ${k}` : null,
      yeniMi || r() < 0.5 ? String(Math.floor(r() * 3_000)) : r() < 0.1 ? { n: 1234 } : null,
      r() < 0.2 ? "-" : r() < 0.2 ? "9,999" : null,
      sec([null, "B", "b", "-", "C"]),
      sec([null, "pcs", "Pair", "set"]),
      sec([null, "Bedroom>Sheets", " Bath > Towels ", "-"]),
      sec([null, "Navy", "-", "beige"]),
      sec([null, "L", "-"]),
      sec([null, "Yes", "no", { b: true }]),
    ]);
  }
  return { katalog, satirlar };
}

test("özellik: 500 satırlık dosyanın planı uygulanınca aynı satırlarla yeniden kurulan plan 0 işlem verir", () => {
  const { katalog, satirlar } = uretilmis();
  const okunan = oku(OZ_BASLIK, satirlar);
  const ilk = planKur({ satirlar: okunan, katalog, geriArsivlenen: new Set(), sube: KE, maliyet: true });
  assert.ok(ilk.islemler.length > 150, `ilk planda işlem var (${ilk.islemler.length})`);
  assert.ok(ilk.sayilar.yeni > 100 && ilk.sayilar.guncel > 100, "yeni ve güncelleme var");
  assert.ok(ilk.sayilar.hatali > 0, "hatalı satır da var (aynı ürün, arşiv, liste < fiyat)");
  const sonra = uygula(katalog, ilk);
  const ikinci = planKur({ satirlar: oku(OZ_BASLIK, satirlar), katalog: sonra, geriArsivlenen: new Set(), sube: KE, maliyet: true });
  assert.deepEqual(ikinci.islemler, [], "uygulanmış katalogda iş kalmaz");
  assert.equal(ikinci.sayilar.hatali, ilk.sayilar.hatali, "hatalı satırlar aynı");
  assert.equal(ikinci.sayilar.degismeyen, ilk.sayilar.degismeyen + ilk.islemler.length, "uygulananlar değişmeyene döner");
});

test("özellik: planOzu kararlı (aynı girdi aynı öz; işlem sırası, anahtar sırası ve nesne anahtar sırası fark etmez)", () => {
  const { katalog, satirlar } = uretilmis();
  const kur = () => planKur({ satirlar: oku(OZ_BASLIK, satirlar), katalog, geriArsivlenen: new Set(), sube: KE, maliyet: true });
  const a = kur();
  const b = kur();
  assert.equal(planOzu(a), planOzu(b), "aynı girdi");
  const ters = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).reverse());
  const karisik: Islem[] = [...a.islemler].reverse().map((i) => {
    const sonra = ters(i.sonra as Record<string, unknown>);
    if (Array.isArray(sonra.nitelikler)) sonra.nitelikler = (sonra.nitelikler as { name: string; value: string }[]).map((n) => ({ value: n.value, name: n.name }));
    return i.tur === "ekle" ? { ...i, sonra: sonra as typeof i.sonra } : { ...ters(i as unknown as Record<string, unknown>), sonra } as Islem;
  });
  assert.equal(planOzu({ islemler: karisik }), planOzu(a), "sıra bağımsız");
  const guncelle = a.islemler.find((i) => i.tur === "guncelle")!;
  const degisik = a.islemler.map((i) => (i === guncelle && i.tur !== "ekle" ? { ...i, rev: i.rev + 1 } : i));
  assert.notEqual(planOzu({ islemler: degisik }), planOzu(a), "rev değişince öz değişir");
});

// ---------------------------------------------------------------- Geri alma

test("geriAlmaPlani: dokunulmamış güncelleme geri döner; değişmiş, çakışan ve stoktaki atlanır; eklenen ve arşivden alınan arşivlenir", () => {
  const guncel = [
    urun({ id: 1, rev: 2, fiyat: 2_000_00 }),
    urun({ id: 2, rev: 3 }),
    urun({ id: 3, rev: 2, barkod: "NEW-3" }),
    urun({ id: 4, rev: 1, ad: "Eklenen" }),
    urun({ id: 5, rev: 1, ad: "Stokta" }),
    urun({ id: 6, rev: 2 }),
  ];
  const kayitlar: AktarmaKaydi[] = [
    { urunId: 6, satirNo: 7, islem: "arsivden_alindi", once: { fiyat: 900_00 }, sonra: { fiyat: 1_000_00 }, revSonra: 2 },
    { urunId: 1, satirNo: 2, islem: "guncellendi", once: { fiyat: 1_000_00 }, sonra: { fiyat: 2_000_00 }, revSonra: 2 },
    { urunId: 2, satirNo: 3, islem: "guncellendi", once: { ad: "Eski" }, sonra: { ad: "Yeni" }, revSonra: 2 },
    { urunId: 3, satirNo: 4, islem: "guncellendi", once: { barkod: "OLD-3" }, sonra: { barkod: "NEW-3" }, revSonra: 2 },
    { urunId: 4, satirNo: 5, islem: "eklendi", once: null, sonra: { ad: "Eklenen" }, revSonra: 1 },
    { urunId: 5, satirNo: 6, islem: "eklendi", once: null, sonra: { ad: "Stokta" }, revSonra: 1 },
  ];
  const sahipler = [
    { id: 3, barkod: "NEW-3", sku: null },
    { id: 9, barkod: "OLD-3", sku: null },
  ];
  const p = geriAlmaPlani(kayitlar, guncel, sahipler, new Set([5]));
  assert.deepEqual(
    p.adimlar.map((a) => [a.urunId, a.karar, a.rev, a.once, a.arsivle]),
    [
      [1, "geri_alindi", 2, { fiyat: 1_000_00 }, false],
      [2, "atlandi_degisti", 3, null, false],
      [3, "atlandi_cakisma", 2, null, false],
      [4, "arsivlendi", 1, null, true],
      [5, "atlandi_stok", 1, null, false],
      [6, "arsivlendi", 2, { fiyat: 900_00 }, true],
    ],
  );
  assert.deepEqual([p.geriDonen, p.arsivlenen, p.atlanan], [1, 2, { degisti: 1, cakisma: 1, stok: 1 }]);
  assert.equal(geriAlmaOzu(p), geriAlmaOzu(geriAlmaPlani([...kayitlar].reverse(), [...guncel].reverse(), sahipler, new Set([5]))), "öz sırasız");
  const degisik = geriAlmaPlani(kayitlar, guncel.map((u) => (u.id === 1 ? { ...u, rev: 3 } : u)), sahipler, new Set([5]));
  assert.notEqual(geriAlmaOzu(degisik), geriAlmaOzu(p), "rev değişince öz değişir");
  // Kendi eski barkodu kendisinde ise çakışma değil
  // Arşivden alınmış ürün de stokta kullanıldıysa eklenen gibi yerinde kalır
  assert.deepEqual(geriAlmaPlani([{ ...kayitlar[0], islem: "arsivden_alindi" }], guncel, sahipler, new Set([kayitlar[0].urunId])).adimlar.map((x) => [x.karar, x.arsivle]), [["atlandi_stok", false]]);
  const kendi = geriAlmaPlani([kayitlar[3]], guncel, [{ id: 3, barkod: "OLD-3", sku: null }], new Set());
  assert.equal(kendi.adimlar[0].karar, "geri_alindi");
});

test("geriAlmaPlani: KRA alanı olmayan şubede (Türkiye) geri alma KRA alanını yazmaz; Kenya'da yazar; öbür alanlar aynı", () => {
  const guncel = [urun({ id: 1, rev: 2, fiyat: 2_000_00 }), urun({ id: 2, rev: 2 })];
  const kayitlar: AktarmaKaydi[] = [
    { urunId: 1, satirNo: 2, islem: "guncellendi", once: { fiyat: 1_000_00, menseUlke: "KE", siniflandirmaKodu: "5020230100" }, sonra: { fiyat: 2_000_00, menseUlke: "CN", siniflandirmaKodu: null }, revSonra: 2 },
    { urunId: 2, satirNo: 3, islem: "arsivden_alindi", once: { ambalajBirimi: "CT", miktarBirimi: "U", ad: "Eski" }, sonra: { ambalajBirimi: "BX", miktarBirimi: "KG", ad: "Yeni" }, revSonra: 2 },
  ];
  const ke = geriAlmaPlani(kayitlar, guncel, guncel, new Set(), true);
  assert.deepEqual(ke, geriAlmaPlani(kayitlar, guncel, guncel, new Set()), "varsayılan bugünkü gibi");
  assert.deepEqual(ke.adimlar.map((a) => a.once), [kayitlar[0].once, kayitlar[1].once]);
  const tr = geriAlmaPlani(kayitlar, guncel, guncel, new Set(), false);
  assert.deepEqual(
    tr.adimlar.map((a) => [a.urunId, a.karar, a.once, a.arsivle]),
    [
      [1, "geri_alindi", { fiyat: 1_000_00 }, false],
      [2, "arsivlendi", { ad: "Eski" }, true],
    ],
  );
  assert.deepEqual([tr.geriDonen, tr.arsivlenen], [ke.geriDonen, ke.arsivlenen]);
  // KRA'sız kaydın planı iki şubede aynı (Türkiye'nin bugünkü geri alması değişmez)
  const sade: AktarmaKaydi[] = [{ urunId: 1, satirNo: 2, islem: "guncellendi", once: { fiyat: 1_000_00 }, sonra: { fiyat: 2_000_00 }, revSonra: 2 }];
  assert.equal(geriAlmaOzu(geriAlmaPlani(sade, guncel, guncel, new Set(), false)), geriAlmaOzu(geriAlmaPlani(sade, guncel, guncel, new Set(), true)));
});

// ---------------------------------------------------------------- Metin

test("metin: her sorun kodunun iki dilde metni var; yerler aynı; İngilizcede Türkçe harf yok", () => {
  const tr = iceAktarmaMetinleri("tr");
  const en = iceAktarmaMetinleri("en");
  assert.deepEqual(Object.keys(tr.sorun).sort(), Object.keys(ICE_SORUNLARI).sort());
  assert.deepEqual(Object.keys(en.sorun).sort(), Object.keys(ICE_SORUNLARI).sort());
  const yerler = (s: string) => [...s.matchAll(/\{(\w+)(?:\|[^}]*)?\}/g)].map((m) => m[1]).sort();
  for (const k of Object.keys(ICE_SORUNLARI) as IceSorunKodu[]) {
    assert.ok(tr.sorun[k] && en.sorun[k], `${k} iki dilde`);
    assert.deepEqual(yerler(tr.sorun[k]), yerler(en.sorun[k]), `${k} yerleri aynı`);
    assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(en.sorun[k]), `${k} İngilizcesinde Türkçe harf yok`);
  }
  for (const s of SUTUNLAR) assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(s.en), `${s.en} başlığında Türkçe harf yok`);
  // Alış maliyeti yöneticinin işi: "owner" kasadaki Patron rolüdür (docs/DIL.md › Terimler)
  assert.equal(en.sorun.maliyet_yok_sayildi, "Cost column ignored: only an administrator can change the purchase cost");
  assert.equal(urunMetinleri("en").maliyetIpucu, "Only administrators see this");
  assert.equal(iceAktarmaMetinleri("de"), tr, "tanınmayan dil Türkçe");
});

test("metin: ekranın metinleri iki dilde aynı anahtarlarla; İngilizcede Türkçe harf yok; değişikliğin yazımı", () => {
  const tr = iceAktarmaMetinleri("tr");
  const en = iceAktarmaMetinleri("en");
  const anahtarlar = (o: object): string[] =>
    Object.entries(o)
      .flatMap(([k, v]) => (v && typeof v === "object" ? anahtarlar(v).map((x) => `${k}.${x}`) : [k]))
      .sort();
  assert.deepEqual(anahtarlar(en), anahtarlar(tr), "aynı anahtarlar");
  const duz = (v: unknown): string[] =>
    typeof v === "string" ? [v] : typeof v === "function" ? [String((v as (...a: unknown[]) => unknown)("3", "4", "5"))] : v && typeof v === "object" ? Object.values(v).flatMap(duz) : [];
  for (const x of duz({ ...en, sorun: {} })) assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(x), `İngilizce ekran metninde Türkçe harf yok: ${x}`);
  for (const x of duz(en.onay({ yeni: "1", guncel: "2", arsivden: "0", h: "3", sifir: "0", sicrama: "0", barkod: "0", ilkBarkod: "0", supheli: "2" }))) assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(x), x);
  // Şartnamenin örnekleri
  assert.equal(en.baslik, "Import products");
  assert.equal(tr.baslik, "Ürünleri içe aktar");
  assert.equal(en.uygula("120", "3"), "Apply 120 rows (3 rows with errors are skipped)");
  assert.equal(en.uygulanacakYok, "Nothing to change");
  assert.equal(en.sonuc("1", "2", "3"), "1 product added, 2 updated, 3 restored");
  assert.equal(en.sonuc("0", "1", "0"), "0 products added, 1 updated, 0 restored");
  assert.equal(en.dosyadaOlmayan("4"), "4 products that are not in the file stay as they are");
  assert.equal(en.geriAlOnay("1", "2", "3"), "1 product goes back to its previous values, 2 products are archived, 3 products changed since or are in use and stay as they are.");
  assert.equal(en.geriAlOnay("2", "1", "1"), "2 products go back to their previous values, 1 product is archived, 1 product changed since or is in use and stays as it is.");
  // Tek satır, tek ürün
  assert.equal(en.uygula("1", "0"), "Apply 1 row");
  assert.equal(en.uygula("1", "1"), "Apply 1 row (1 row with errors is skipped)");
  assert.equal(en.temizlenen("1"), "1 value removed");
  assert.equal(en.temizlenen("2"), "2 values removed");
  assert.equal(en.dosyadaOlmayan("1"), "1 product that is not in the file stays as it is");
  assert.equal(
    en.onay({ yeni: "1", guncel: "0", arsivden: "1", h: "1", sifir: "1", sicrama: "1", barkod: "1", ilkBarkod: "0", supheli: "0" }),
    "This adds 1 product, changes 0, restores 1 and skips 1 row. 1 product costs 0, 1 price changes by more than half, 1 saved barcode is replaced. Continue?",
  );
  assert.equal(
    en.onay({ yeni: "2", guncel: "3", arsivden: "0", h: "0", sifir: "0", sicrama: "2", barkod: "1,200", ilkBarkod: "0", supheli: "0" }),
    "This adds 2 products, changes 3 and skips 0 rows. 0 products cost 0, 2 prices change by more than half, 1,200 saved barcodes are replaced. Continue?",
  );
  assert.deepEqual(en.durum, { taslak: "Previewed", uygulandi: "Applied", geri_alindi: "Undone" });
  // Değerin yazımı: boş, tutar şubenin para biriminde, Satışta, birim, nitelikler
  const o = { dil: "en", currency: "KES", country: "KE" } as const;
  assert.equal(alanDegeriMetni("kategoriYolu", null, o), "(empty)");
  assert.equal(alanDegeriMetni("fiyat", 1_990_00, o).replace(/\s/g, " "), "1,990 KES");
  assert.equal(alanDegeriMetni("aktif", false, o), "No");
  assert.equal(alanDegeriMetni("satisBirimi", "cift", o), "Pair");
  assert.equal(alanDegeriMetni("nitelikler", [{ name: "Colour", value: "Navy" }, { name: "Size", value: "L" }], o), "Colour: Navy, Size: L");
  assert.equal(alanDegeriMetni("aktif", true, { dil: "tr", currency: "TRY", country: "TR" }), "Evet");
  assert.equal(alanKirilimiMetni({ fiyat: 120, listeFiyati: 40, kategoriYolu: 12, ad: 0 }, "en", "KE"), "Price 120, List price 40, Category 12");
  assert.equal(alanEtiketi("nitelikler", "tr", "TR"), "Nitelikler");
});

test("metin: sema ve kural hataMetni'nden geçer; yerler değişkenlerle ve sütun adıyla dolar", () => {
  const sema = iceSorun("sema", { satir: 2, sutun: "fiyat", metin: "Fiyat tam KES olmalı (bu para biriminde kuruş yok)" });
  assert.equal(iceSorunMetni(sema, "tr", "KE"), "Fiyat tam KES olmalı (bu para biriminde kuruş yok)");
  assert.equal(iceSorunMetni(sema, "en", "KE"), hataMetni(sema.metin!, "en"));
  assert.match(iceSorunMetni(sema, "en", "KE"), /whole KES/);
  assert.equal(iceSorunMetni(iceSorun("sema", { metin: "Bilinmeyen bir cümle" }), "en", "KE"), hataMetni("Bilinmeyen bir cümle", "en"));
  assert.equal(iceSorunMetni(iceSorun("cift_sutun", { param: { sutunlar: "B, C", alan: "barkod" } }), "en", "KE"), "Columns B, C are both Barcode");
  assert.equal(iceSorunMetni(iceSorun("cift_sutun", { param: { sutunlar: "B, C", alan: "barkod" } }), "tr", "KE"), "B, C sütunlarının ikisi de Barkod");
  assert.equal(iceSorunMetni(iceSorun("temizlenemez", { param: { alan: "ad" } }), "en", "KE"), "Name cannot be removed here");
  assert.equal(iceSorunMetni(iceSorun("bilimsel_gosterim", { param: { deger: "8.68E+12" } }), "en", "KE"), "The spreadsheet app shortened this code to 8.68E+12 and its last digits are lost: format the column as Text and type the code again");
  assert.equal(iceSorunMetni(iceSorun("hata_hucresi", { deger: "#N/A" }), "tr", "KE"), "Hücrede hata var (#N/A)", "değer değişkende yoksa hücrenin metni");
  assert.equal(iceSorunMetni(iceSorun("gizli_satir", { param: { sayi: 1_234 } }), "en", "KE"), "1,234 hidden rows were read too (a filter does not remove rows)");
  const sayili = (kod: IceSorunKodu, param: Record<string, number>) => iceSorunMetni(iceSorun(kod, { param }), "en", "KE");
  assert.equal(sayili("gizli_satir", { sayi: 1 }), "1 hidden row was read too (a filter does not remove rows)");
  assert.equal(sayili("formul_sonucu", { sayi: 1 }), "1 formula cell: its saved result was used");
  assert.equal(sayili("formul_sonucu", { sayi: 2 }), "2 formula cells: their saved results were used");
  assert.equal(sayili("sayi_hucresi_kod", { sayi: 1 }), "1 barcode or SKU was a number in the file: check leading zeros");
  assert.equal(sayili("dokum_yinelenen", { sayi: 1 }), "1 identical row was merged (the same product on more than one invoice)");
  assert.match(sayili("dokum_kategori", { bulunan: 1, bulunmayan: 1 }), /found for 1 row, 1 row has none$/);
  assert.match(sayili("dokum_kategori", { bulunan: 5, bulunmayan: 0 }), /found for 5 rows, 0 rows have none$/);
  assert.equal(iceSorunMetni(iceSorun("gizli_satir", { param: { sayi: 1 } }), "tr", "KE"), "1 gizli satır da okundu (süzgeç satırı çıkarmaz)");
  assert.equal(iceSorunMetni(iceSorun("dosyada_cift", { param: { alan: "nitelik:Colour", satirlar: "3" } }), "en", "KE"), "The same Colour is also on row(s) 3");
});

test("metin: plandaki her sorun iki dilde yazılır (genel cümleye düşmeyen sema ve kural)", () => {
  const p = plan(
    ["SKU", "Name", "Price", "List price", "Tax code", "Attribute: Size"],
    [
      ["A-1", null, "2000", "1000", null, null],
      ["A-2", "Yeni", "100", null, "Z", null],
      ["A-3", "x".repeat(201), "100", null, null, null],
    ],
    [urun({ id: 1, sku: "A-1" })],
  );
  assert.deepEqual(kodlar(p), ["kural", "kural", "sema"]);
  for (const s of p.sorunlar) assert.notEqual(iceSorunMetni(s, "en", "KE"), hataMetni("bilinmeyen", "en"), `${s.metin} çevrilir`);
});

// ---------------------------------------------------------------- Saflık

test("saflık: içe aktarmanın saf dosyaları sunucuya, veritabanına ve tablo adlarına bağlı değil", () => {
  for (const f of ["ice-aktarma.ts", "ice-aktarma-dosya.ts", "ice-aktarma-plan.ts", "ice-aktarma-metin.ts", "ice-aktarma-kitap.ts"]) {
    const kaynak = read(`src/lib/perakende/${f}`);
    assert.ok(!/server-only|@\/server\/|drizzle-orm/.test(kaynak), `${f} sunucuya bağlı değil`);
    assert.ok(!/perakendeUrunler|perakende_urunler|perakendeIceAktarma|perakende_ice_aktarma|magaza_stok_|magazaStok/.test(kaynak), `${f} tablo adı anmaz`);
  }
  const oku = read("src/server/tablo/xlsx-oku.ts");
  assert.ok(!/^import "server-only";$/m.test(oku), "xlsx-oku saf testten içe aktarılır");
  assert.ok(!/@\/server\/|drizzle-orm|perakende_urunler|perakendeUrunler/.test(oku), "xlsx-oku veri katmanına dokunmaz");
  assert.ok(/^import type .* from "exceljs";$/m.test(read("src/lib/perakende/ice-aktarma-dosya.ts")), "dosya katmanı exceljs'i yalnız tip olarak alır");
  // Ekran bileşeni yazıcıyı ve exceljs'i istemci paketine sokmaz: dosyalar eylemden base64 gelir
  const ekran = read("src/components/magaza/ice-aktarma.tsx");
  assert.ok(ekran.startsWith('"use client";'), "ekran istemci bileşeni");
  assert.ok(!/ice-aktarma-kitap|exceljs|xlsx-oku|@\/server\/perakende/.test(ekran), "ekran yazıcıyı, okuyucuyu ve veri katmanını içe aktarmaz");
  assert.ok(!/ice-aktarma-kitap/.test(read("src/server/actions/magaza-ice-aktarma.ts")), "eylem yazıcıyı veri katmanı üzerinden kullanır");
  assert.equal(rakamAnahtari("000"), "0");
  assert.equal(rakamAnahtari("A01"), null);
});

// ---------------------------------------------------------------- Taslak yardımcıları

test("dosya adı: yol, denetim karakteri ve uzunluk temizlenir; boşsa \"dosya\"", () => {
  assert.equal(iceDosyaAdi("C:\\Users\\x\\urunler.xlsx"), "urunler.xlsx");
  assert.equal(iceDosyaAdi("../../etc/urunler.csv"), "urunler.csv");
  assert.equal(iceDosyaAdi("  ur\u0000un\u200bler.csv \n"), "urunler.csv");
  assert.equal(iceDosyaAdi(""), "dosya");
  assert.equal(iceDosyaAdi(null), "dosya");
  assert.equal(iceDosyaAdi("klasor/"), "dosya");
  const uzun = iceDosyaAdi("😀".repeat(250));
  assert.equal(Array.from(uzun).length, ICE_DOSYA_ADI_EN_COK);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(uzun), "vekil çifti bölünmez");
});

test("taslağın sütunları: saklanan adlardan sütun tanımı yeniden kurulur, bilinmeyen sütun boş kalır", () => {
  const t = girdiSutunlari(["sku", "fiyat", "nitelik:Colour", "yok_boyle"], "KE");
  assert.deepEqual(t[0], { alan: "sku", sutun: "sku", tur: "kod", temizlenebilir: false });
  assert.deepEqual(t[1], { alan: "fiyat", sutun: "fiyat", tur: "tutar", temizlenebilir: false });
  assert.deepEqual(t[2], { alan: "nitelik", sutun: "nitelik:Colour", nitelik: "Colour", tur: "metin", temizlenebilir: true });
  assert.equal(t[3], null);
  // Başlık tanıyıcısının verdiği tanımlar adlarından geri kurulunca aynıdır (taslak yeniden önizlenince aynı plan)
  const basliklar = SUTUNLAR.map((x) => x.en).concat("Attribute: Colour", "Nitelik: Renk");
  const tanindi = basliklariTani(basliklar, { currency: "KES", country: "KE", maliyet: true }).sutunlar.filter((x) => x !== null);
  assert.equal(tanindi.length, SUTUNLAR.length + 2, "her sütun tanınır");
  assert.deepEqual(
    girdiSutunlari(
      tanindi.map((x) => x.sutun),
      "KE",
    ),
    tanindi,
  );
});

// ---------------------------------------------------------------- Göç ve şube silme

test("göç: içe aktarmanın göçü yalnız iki tabloyu, kısıtlarını ve dizinlerini ekler", () => {
  const dosyalar = readdirSync(join(ROOT, "drizzle")).filter((f) => /^\d{4}_perakende_ice_aktarma\.sql$/.test(f));
  assert.equal(dosyalar.length, 1, "tek göç dosyası");
  const metin = read(`drizzle/${dosyalar[0]}`);
  const ifadeler = metin
    .split("--> statement-breakpoint")
    .map((x) => x.trim())
    .filter(Boolean);
  assert.ok(ifadeler.length > 0, "göçte ifade var");
  for (const st of ifadeler) {
    assert.ok(
      /^(CREATE TABLE "perakende_ice_aktarma(lar|_urunleri)"|ALTER TABLE "perakende_ice_aktarma(lar|_urunleri)" ADD CONSTRAINT|CREATE (UNIQUE )?INDEX "perakende_ice_aktarma)/.test(st),
      `yalnız ekleme: ${st.slice(0, 80)}`,
    );
  }
  // Kullanıcıya giden iki anahtar (oluşturan, geri alan); şartnamedeki üçüncü "users" karşılığı bir sütun yok
  const hedefler = [...metin.matchAll(/REFERENCES "public"\."(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(hedefler, ["branches", "perakende_ice_aktarmalar", "perakende_urunler", "users", "users"]);
  // Silme yok: ürüne, aktarmaya ve şubeye restrict; kişiye set null
  for (const m of metin.matchAll(/REFERENCES "public"\."(\w+)"\("id"\) ON DELETE (set null|restrict|cascade|no action|set default) ON UPDATE/g)) {
    assert.equal(m[2], m[1] === "users" ? "set null" : "restrict", `${m[1]} silme kuralı`);
  }
  assert.equal([...metin.matchAll(/ ON DELETE /g)].length, hedefler.length, "her anahtarın silme kuralı okundu");
});

test("şube silme: taslağı ya da aktarımı olan mağaza şubesi sayaca girer", () => {
  assert.ok(read("src/server/branches.ts").includes("s.perakendeIceAktarmalar,"), "branchUsageCount içe aktarma tablosunu sayar");
});

// ---------------------------------------------------------------- Kitap (indirilen dosyalar)

/** Yazılan kitabın baytlarından okunan satırlarla plan (sunucunun önizlemesinin saf karşılığı) */
async function kitaptanPlan(
  b: Uint8Array,
  katalog: KatalogSatiri[],
  o: { sube?: { country: string; currency: string }; maliyet?: boolean } = {},
): Promise<{ plan: Plan; notlar: IceSorunKodu[]; girdi: ReturnType<typeof girdiKur> }> {
  const sube = o.sube ?? KE;
  const maliyet = o.maliyet ?? true;
  const t = await xlsxOku(b);
  assert.ok(!("hata" in t), `kitap okunur: ${"hata" in t ? t.hata.kod : ""}`);
  const tanima = basliklariTani(t.basliklar, { currency: sube.currency, country: sube.country, maliyet });
  assert.deepEqual(tanima.hatalar, [], "başlıkta dosya hatası yok");
  const g = girdiKur(t, tanima);
  assert.ok("girdi" in g, "girdi kurulur");
  const sutunlar = girdiSutunlari(g.girdi.sutunlar, sube.country);
  const satirlar = g.girdi.satirlar.map((r) => satirOku(r, sutunlar, { currency: sube.currency, country: sube.country }));
  return {
    plan: planKur({ satirlar, katalog, geriArsivlenen: new Set(), sube, maliyet }),
    notlar: g.girdi.notlar.map((n) => n.kod),
    girdi: g,
  };
}

/** Çeşitli 3.500 ürün (+ arşivdekiler): kod sütunlarında baştaki sıfır, uzun barkod, formül gibi ad, nitelik, KRA kodu, maliyet */
function buyukKatalog(n: number, kesir: number): KatalogSatiri[] {
  const birimler = ["adet", "cift", "takim", "paket", "metre", "kg"];
  const renkler = ["Navy", "Sand", "White", "Grey"];
  const liste: KatalogSatiri[] = [];
  for (let i = 1; i <= n; i++) {
    const tutar = (x: number) => (kesir === 0 ? x * 100 : x * 100 + (i % 100));
    liste.push(
      urun({
        id: i,
        ad: i === 1 ? "=1+1" : i === 2 ? '=HYPERLINK("http://example.com","tikla")' : i === 3 ? "+SUM(A1:A2)" : i === 4 ? "@Satır ğüşıöç" : `Duvet cover ${String(i).padStart(5, "0")}`,
        sku: i % 7 === 0 ? null : `00${i}`,
        barkod: i % 3 === 0 ? null : ean(`6291${String(i).padStart(8, "0")}`),
        grupKodu: i % 5 === 0 ? `0${i % 11}` : null,
        nitelikler: i % 4 === 0 ? [] : [{ name: "Colour", value: renkler[i % 4] }, ...(i % 2 ? [{ name: "Size", value: String(140 + (i % 3) * 20) }] : [])],
        kategoriYolu: i % 6 === 0 ? null : `Bedroom > Sheets ${i % 9}`,
        satisBirimi: birimler[i % birimler.length],
        fiyat: tutar(1_000 + (i % 500)),
        listeFiyati: i % 2 ? tutar(2_000 + (i % 300)) : null,
        vergiKodu: kesir === 0 ? (["B", "C", "A", null] as const)[i % 4] : null,
        alisMaliyeti: i % 3 ? tutar(400 + (i % 50)) : null,
        menseUlke: kesir === 0 && i % 8 === 0 ? "KE" : null,
        ambalajBirimi: kesir === 0 && i % 8 === 0 ? "NT" : null,
        miktarBirimi: kesir === 0 && i % 8 === 0 ? "U" : null,
        siniflandirmaKodu: kesir === 0 && i % 8 === 0 ? "0052121600" : null,
        aktif: i % 10 !== 0,
      }),
    );
  }
  for (let i = n + 1; i <= n + 5; i++) liste.push(urun({ id: i, ad: `Archived ${i}`, sku: `ARS-${i}`, arsivlendiAt: "2026-12-01T00:00:00.000Z" }));
  return liste;
}

const KE_KITAP = { dil: "en", currency: "KES", country: "KE", kesir: 0, vergiAciklama: vergiAciklamasi("KE", "en") } as const;

/** Kitabın bütün hücreleri (sayfa, adres, hücre) */
async function hucreler(b: Uint8Array): Promise<{ sayfa: string; adres: string; c: ExcelJS.Cell }[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(b) as unknown as ArrayBuffer);
  const out: { sayfa: string; adres: string; c: ExcelJS.Cell }[] = [];
  wb.eachSheet((ws) => ws.eachRow({ includeEmpty: false }, (r) => r.eachCell({ includeEmpty: false }, (c) => void out.push({ sayfa: ws.name, adres: c.address, c }))));
  return out;
}

test("kitap: şablon → xlsxOku → planKur 3.500 üründe 0 işlem ve hata yok (yönetici, müdür)", async () => {
  const katalog = buyukKatalog(3_500, 0);
  for (const maliyet of [true, false]) {
    const b = await kitapBaytlari(katalogKitabi(katalog, { ...KE_KITAP, maliyet }));
    const { plan: p, notlar } = await kitaptanPlan(b, katalog, { maliyet });
    assert.equal(p.sayilar.satir, 3_500, `arşivdekiler dosyada yok (maliyet ${maliyet})`);
    assert.equal(p.islemler.length, 0, `gidiş-dönüş 0 işlem (maliyet ${maliyet}): ${JSON.stringify(p.islemler[0] ?? null)}`);
    assert.deepEqual(
      p.sorunlar.filter((x) => x.seviye === "hata"),
      [],
      `hata yok (maliyet ${maliyet})`,
    );
    assert.equal(p.sayilar.degismeyen, 3_500);
    assert.equal(p.sayilar.dosyadaOlmayan, 0, "arşivsiz her ürün dosyada");
    assert.deepEqual(notlar, [], "şablonda not yok (Instructions sayfası okunmaz, sayı hücresi kod yok)");
  }
});

test("kitap: TR şubesinde (kesirli TRY, Türkçe başlıklar) gidiş-dönüş 0 işlem", async () => {
  const katalog = buyukKatalog(400, 2);
  const b = await kitapBaytlari(katalogKitabi(katalog, { dil: "tr", currency: "TRY", country: "TR", kesir: 2, maliyet: true, vergiAciklama: vergiAciklamasi("TR", "tr") }));
  const t = await xlsxOku(b);
  assert.ok(!("hata" in t) && t.sayfa === "Ürünler", "TR sayfası Ürünler");
  assert.deepEqual(t.basliklar.slice(0, 5), ["Panel no", "Stok kodu (SKU)", "Barkod", "Ürün adı", "Fiyat (TRY)"]);
  assert.ok(t.basliklar.includes("Nitelik: Colour") && t.basliklar.includes("Satışta") && t.basliklar.at(-1) === "Alış maliyeti (TRY)", "TR başlıkları");
  const { plan: p } = await kitaptanPlan(b, katalog, { sube: TR });
  assert.equal(p.islemler.length, 0, `gidiş-dönüş 0 işlem: ${JSON.stringify(p.islemler[0] ?? null)}`);
  assert.equal(p.sorunlar.filter((x) => x.seviye === "hata").length, 0, "hata yok");
  // Türkiye'de vergi kodu KDV oranıdır (sahibin kararı, 14 Aralık 2026): boş hücre mağazanın oranı; seçilmemişse yok
  assert.deepEqual(vergiAciklamasi("TR", "tr"), {
    aciklama: "20 (%20 genel oran), 10 (%10 indirimli oran), 1 (%1 indirimli oran), 0 (%0 istisna)",
    varsayilan: null,
    kdvOrani: { oneri: "20" },
  });
  assert.deepEqual(vergiAciklamasi("TR", "en", "10"), {
    aciklama: "20 (20% standard rate), 10 (10% reduced rate), 1 (1% reduced rate), 0 (0% exempt)",
    varsayilan: "10",
    kdvOrani: { oneri: "20" },
  });
  assert.equal(vergiAciklamasi("TR", "tr", "18").varsayilan, null, "tabloda olmayan kayıt yok sayılır");
  // Açıklama sayfasının vergi satırı içe aktarmanın kuralını söyler (§10.3): boş hücre var olan ürünü değiştirmez, yeni
  // üründe mağazanın oranıdır; ürünü mağazanın oranına "-" bırakır. "Boş hücre ... demektir" denmez (ürünün kendi oranı kalır)
  const vergiSatiri = async (dil: "tr" | "en", kayitli: string | null) => {
    const wb = new ExcelJS.Workbook();
    const kb = await kitapBaytlari(katalogKitabi([urun({ id: 1 })], { dil, currency: "TRY", country: "TR", kesir: 2, maliyet: false, vergiAciklama: vergiAciklamasi("TR", dil, kayitli) }));
    await wb.xlsx.load(Buffer.from(kb) as unknown as ArrayBuffer);
    const metinler: string[] = [];
    wb.getWorksheet(dil === "en" ? "Instructions" : "Açıklama")!.eachRow((row) => row.eachCell((c) => void metinler.push(String(c.value))));
    return metinler.filter((x) => x.startsWith(dil === "en" ? "VAT rate (" : "KDV oranı ("));
  };
  assert.deepEqual(await vergiSatiri("tr", "20"), [
    "KDV oranı (% işaretsiz): 20 (%20 genel oran), 10 (%10 indirimli oran), 1 (%1 indirimli oran), 0 (%0 istisna). Boş hücre değiştirmez; yeni üründe boş hücre mağazanın oranıdır (bugün %20). Ürünü mağazanın oranına bırakmak için - yazın.",
  ]);
  assert.deepEqual(await vergiSatiri("tr", null), [
    "KDV oranı (% işaretsiz): 20 (%20 genel oran), 10 (%10 indirimli oran), 1 (%1 indirimli oran), 0 (%0 istisna). Boş hücre değiştirmez; yeni üründe boş hücre mağazanın oranıdır; mağaza oran seçmediyse kendi oranı olmayan ürün kasaya gönderilmez. Ürünü mağazanın oranına bırakmak için - yazın.",
  ]);
  assert.deepEqual(await vergiSatiri("en", "10"), [
    "VAT rate (without the % sign): 20 (20% standard rate), 10 (10% reduced rate), 1 (1% reduced rate), 0 (0% exempt). An empty cell keeps the value; for a new product an empty cell means the store's rate (today 10%). Type - to put a product back on the store's rate.",
  ]);
  // Kenya bugünkü gibi; mağaza başka kod seçtiyse boş hücre o kod
  assert.deepEqual(vergiAciklamasi("KE", "en"), { aciklama: "B 16%, C 0%, A exempt", varsayilan: "B" });
  assert.deepEqual(vergiAciklamasi("KE", "en", "C"), { aciklama: "B 16%, C 0%, A exempt", varsayilan: "C" });
});

test("kitap (sahibin kararı, 15 Aralık 2026: Türkiye ve Kenya ayrı): Türkiye'nin dosyasında KRA sütunu yok, vergi sütunu KDV oranı; Kenya'nınki bugünkü gibi", async () => {
  // KRA kodlu ürün (Türkiye'de eskiden yazılmış): dosyaya çıkmaz, geri yüklenince kayıtlı değer değişmez (0 işlem)
  const kraliUrun = urun({ id: 1, sku: "A-1", vergiKodu: "10", menseUlke: "TR", ambalajBirimi: "BX", miktarBirimi: "U", siniflandirmaKodu: "6302600000" });
  const sayfa = async (b: Uint8Array) => {
    const t = await xlsxOku(b);
    assert.ok(!("hata" in t));
    return t;
  };
  for (const dil of ["tr", "en"] as const) {
    const b = await kitapBaytlari(katalogKitabi([kraliUrun], { dil, currency: "TRY", country: "TR", kesir: 2, maliyet: true, vergiAciklama: vergiAciklamasi("TR", dil) }));
    const t = await sayfa(b);
    assert.ok(!t.basliklar.some((x) => /KRA/.test(x)), `${dil}: KRA sütunu yok: ${t.basliklar.join(" | ")}`);
    assert.ok(t.basliklar.includes(dil === "en" ? "VAT rate" : "KDV oranı"), `${dil}: vergi sütunu KDV oranı`);
    assert.ok(!t.basliklar.includes(dil === "en" ? "Tax code" : "Vergi kodu"), `${dil}: "Vergi kodu" başlığı yok`);
    assert.equal(t.satirlar[0][1][t.basliklar.indexOf(dil === "en" ? "VAT rate" : "KDV oranı")], "10", "hücrede oran % işaretsiz");
    const { plan: p } = await kitaptanPlan(b, [kraliUrun], { sube: TR });
    assert.equal(p.islemler.length, 0, `${dil}: gidiş-dönüş 0 işlem (KRA değeri dosyada yok, yerinde kalır)`);
    // Açıklama: silinebilenler listesinde KRA kodları yok, vergi sütunu KDV oranı
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(b) as unknown as ArrayBuffer);
    const metinler: string[] = [];
    wb.getWorksheet(dil === "en" ? "Instructions" : "Açıklama")!.eachRow((row) => row.eachCell((c) => void metinler.push(String(c.value))));
    assert.ok(!metinler.some((x) => /KRA/.test(x)), `${dil}: açıklamada KRA geçmez`);
    assert.ok(
      metinler.includes(
        dil === "en"
          ? "An empty cell keeps the value. Type - to remove a value (list price, VAT rate, category, group code, attributes, low-stock threshold, cost)."
          : "Boş hücre değeri değiştirmez. Bir değeri silmek için - yazın (liste fiyatı, KDV oranı, kategori, grup kodu, nitelikler, az kalan eşiği, alış maliyeti).",
      ),
      `${dil}: silinebilenler`,
    );
  }
  // Kenya: KRA sütunları ve "Tax code" bugünkü gibi, açıklamada KRA kodları silinebilir
  const ke = await sayfa(await kitapBaytlari(katalogKitabi([urun({ id: 1, sku: "A-1" })], { ...KE_KITAP, maliyet: true })));
  assert.deepEqual(
    ke.basliklar.filter((x) => !x.startsWith("Attribute: ")),
    EN_BASLIKLAR,
  );
  const kewb = new ExcelJS.Workbook();
  await kewb.xlsx.load(Buffer.from(await kitapBaytlari(katalogKitabi([urun({ id: 1 })], { ...KE_KITAP, maliyet: true }))) as unknown as ArrayBuffer);
  const kemetin: string[] = [];
  kewb.getWorksheet("Instructions")!.eachRow((row) => row.eachCell((c) => void kemetin.push(String(c.value))));
  assert.ok(kemetin.includes("An empty cell keeps the value. Type - to remove a value (list price, tax code, category, group code, attributes, low-stock threshold, KRA codes, cost)."));
  // Şablon başlığı ülkeye göre
  assert.equal(sablonBasligi("vergiKodu", "tr", "TRY", "TR"), "KDV oranı");
  assert.equal(sablonBasligi("vergiKodu", "en", "TRY", "TR"), "VAT rate");
  assert.equal(sablonBasligi("vergiKodu", "en", "KES", "KE"), "Tax code");
  assert.equal(sablonBasligi("menseUlke", "en", "KES", "KE"), "Country of origin (KRA)");
});

test("başlık (Türkiye ve Kenya ayrı): Türkiye'de KRA sütunları yok sayılır ve listelenir, KDV oranı / VAT rate vergi sütunudur; Kenya bugünkü gibi", () => {
  const tr = basliklariTani(["SKU", "Country of origin (KRA)", "pkgUnitCd", "Sınıflandırma kodu (KRA)", "Quantity unit"], { currency: "TRY", country: "TR", maliyet: true });
  assert.deepEqual(tr.hatalar, []);
  assert.deepEqual(
    tr.sutunlar.map((s) => s?.alan ?? null),
    ["sku", null, null, null, null],
  );
  assert.deepEqual(
    tr.notlar.map((n) => [n.kod, n.param]),
    [["yok_sayilan_sutunlar", { adlar: "Country of origin (KRA), pkgUnitCd, Sınıflandırma kodu (KRA), Quantity unit" }]],
  );
  // Türkiye'nin vergi sütunu: yeni başlık ve eski "Vergi kodu" / "Tax code" (eski dosya) okunur; yalın "KDV" ya da "VAT" değil
  for (const b of ["KDV oranı", "KDV ORANI", "VAT rate", "Vat Rate", "Vergi kodu", "Tax code", "VAT code"]) {
    assert.equal(basliklariTani(["SKU", b], { currency: "TRY", country: "TR", maliyet: true }).sutunlar[1]?.alan, "vergiKodu", b);
  }
  for (const b of ["KDV", "VAT"]) assert.equal(basliklariTani(["SKU", b], { currency: "TRY", country: "TR", maliyet: true }).sutunlar[1], null, b);
  assert.equal(baslikPuani(["SKU", "KDV oranı"], "TRY", "TR"), 2);
  assert.equal(baslikPuani(["SKU", "Country of origin (KRA)"], "TRY", "TR"), 1);
  // Kenya: KRA sütunları okunur; "KDV oranı" / "VAT rate" Kenya'nın sütunu değildir (yok sayılır)
  const ke = basliklariTani(["SKU", "Country of origin (KRA)", "Tax code", "VAT rate", "KDV oranı"], { currency: "KES", country: "KE", maliyet: true });
  assert.deepEqual(
    ke.sutunlar.map((s) => s?.alan ?? null),
    ["sku", "menseUlke", "vergiKodu", null, null],
  );
  assert.deepEqual(
    ke.notlar.map((n) => [n.kod, n.param]),
    [["yok_sayilan_sutunlar", { adlar: "VAT rate, KDV oranı" }]],
  );
  // Türkiye'de "Vergi kodu" ile "KDV oranı" birlikte: vergi kodu öncelikli, KDV oranı yok sayılır (çift sütun değil); sıra ne olursa olsun
  const T = { currency: "TRY", country: "TR", maliyet: true };
  for (const [basliklar, beklenen, adlar] of [
    [["SKU", "KDV oranı", "Vergi kodu"], ["sku", null, "vergiKodu"], "KDV oranı"],
    [["SKU", "Tax code", "VAT rate", "Country of origin (KRA)"], ["sku", "vergiKodu", null, null], "VAT rate, Country of origin (KRA)"],
    [["SKU", "Country of origin (KRA)", "vatrate", "VAT code"], ["sku", null, null, "vergiKodu"], "Country of origin (KRA), vatrate"],
  ] as const) {
    const t = basliklariTani(basliklar, T);
    assert.deepEqual(t.hatalar, [], basliklar.join(" | "));
    assert.deepEqual(t.sutunlar.map((s) => s?.alan ?? null), beklenen, basliklar.join(" | "));
    assert.deepEqual(t.notlar.map((n) => [n.kod, n.param]), [["yok_sayilan_sutunlar", { adlar }]], basliklar.join(" | "));
  }
  // İki vergi kodu sütunu yine çift sütun (yalnız kod sütunları sayılır); iki KDV oranı sütunu da
  assert.deepEqual(basliklariTani(["SKU", "Vergi kodu", "KDV oranı", "Tax code"], T).hatalar.map((h) => [h.kod, h.param]), [["cift_sutun", { sutunlar: "B, D", alan: "vergiKodu" }]]);
  assert.deepEqual(basliklariTani(["SKU", "KDV oranı", "VAT rate"], T).hatalar.map((h) => [h.kod, h.param]), [["cift_sutun", { sutunlar: "B, C", alan: "vergiKodu" }]]);
  // Kenya bugünkü gibi: KDV oranı zaten tanınmaz
  assert.deepEqual(basliklariTani(["SKU", "KDV oranı", "Tax code"], { currency: "KES", country: "KE", maliyet: true }).sutunlar.map((s) => s?.alan ?? null), ["sku", null, "vergiKodu"]);
  // Taslağın sütunları: Türkiye'de saklı KRA sütunu (eski taslak) boş kalır, plan değişir ve yeniden önizlenir
  assert.deepEqual(
    girdiSutunlari(["sku", "menseUlke", "siniflandirmaKodu", "vergiKodu"], "TR").map((x) => x?.alan ?? null),
    ["sku", null, null, "vergiKodu"],
  );
  assert.deepEqual(
    girdiSutunlari(["sku", "menseUlke", "siniflandirmaKodu", "vergiKodu"], "KE").map((x) => x?.alan ?? null),
    ["sku", "menseUlke", "siniflandirmaKodu", "vergiKodu"],
  );
});

test("metin (Türkiye ve Kenya ayrı): Türkiye'de vergi sütununun adı KDV oranı, değeri %20; Kenya'da Tax code ve kod", () => {
  assert.equal(sutunAdi("vergiKodu", "tr", "TR"), "KDV oranı");
  assert.equal(sutunAdi("vergiKodu", "en", "TR"), "VAT rate");
  assert.equal(sutunAdi("vergiKodu", "en", "KE"), "Tax code");
  assert.equal(alanEtiketi("vergiKodu", "tr", "TR"), "KDV oranı");
  assert.equal(alanEtiketi("vergiKodu", "en", "KE"), "Tax code");
  assert.equal(alanDegeriMetni("vergiKodu", "20", { dil: "tr", currency: "TRY", country: "TR" }), "%20");
  assert.equal(alanDegeriMetni("vergiKodu", "10", { dil: "en", currency: "TRY", country: "TR" }), "10%");
  assert.equal(alanDegeriMetni("vergiKodu", null, { dil: "tr", currency: "TRY", country: "TR" }), "(boş)");
  assert.equal(alanDegeriMetni("vergiKodu", "B", { dil: "en", currency: "KES", country: "KE" }), "B");
  assert.equal(alanKirilimiMetni({ vergiKodu: 3, fiyat: 2 }, "tr", "TR"), "KDV oranı 3, Fiyat 2");
  assert.equal(iceSorunMetni(iceSorun("cift_sutun", { param: { sutunlar: "B, C", alan: "vergiKodu" } }), "tr", "TR"), "B, C sütunlarının ikisi de KDV oranı");
  assert.equal(iceSorunMetni(iceSorun("cift_sutun", { param: { sutunlar: "B, C", alan: "vergiKodu" } }), "en", "KE"), "Columns B, C are both Tax code");
});

test("kitap: hiçbir hücre formül değil; '=1+1' ve '=HYPERLINK' adı düz metin kalır", async () => {
  const katalog = buyukKatalog(40, 0);
  const rapor: IceRapor = {
    sayfa: "Products",
    sutunlar: ["sku", "ad", "fiyat"],
    basliklar: ["SKU", "Name", "Price"],
    dosyaNotlari: [],
    sorunlar: [iceSorun("tutar_gecersiz", { satir: 2, sutun: "fiyat", deger: "=1+1" })],
    hataliSatirlar: [[2, ["=SUM(A1)", '=HYPERLINK("http://x","y")', "=1+1"]]] as [number, string[]][],
    degisiklikler: [{ satir: 3, islem: "guncelle" as const, urunId: 1, ad: "=1+1", barkod: null, sku: "=A1", alanlar: { ad: ["=2+2", "=1+1"] as [unknown, unknown] } }],
  };
  const kitaplar = [
    await kitapBaytlari(katalogKitabi(katalog, { ...KE_KITAP, maliyet: true })),
    await kitapBaytlari(hataliSatirKitabi(rapor, { dil: "en", country: "KE", maliyet: true })),
    await kitapBaytlari(raporKitabi(rapor, { ...bosSayilar(), satir: 3 }, { dil: "en", country: "KE", maliyet: true, currency: "KES" })),
  ];
  let esitle = 0;
  for (const b of kitaplar) {
    for (const { sayfa, adres, c } of await hucreler(b)) {
      assert.notEqual(c.type, ExcelJS.ValueType.Formula, `${sayfa}!${adres} formül değil`);
      assert.ok(typeof c.value !== "object" || c.value === null, `${sayfa}!${adres} düz değer`);
      if (typeof c.value === "string" && c.value.startsWith("=")) esitle++;
    }
  }
  assert.ok(esitle >= 6, `= ile başlayan metinler metin olarak yazıldı (${esitle})`);
  const t = await xlsxOku(kitaplar[0]);
  assert.ok(!("hata" in t), "okunur");
  const adlar = t.satirlar.map(([, h]) => h[3]);
  assert.ok(adlar.includes("=1+1") && adlar.includes('=HYPERLINK("http://example.com","tikla")'), "ad metin olarak geri okunur");
});

/** Para metnindeki bölünmez boşluk düz boşluk olur (karşılaştırma için) */
const duz = (v: unknown) => (typeof v === "string" ? v.replace(/[\u00a0\u202f]/g, " ") : v);

function bosSayilar() {
  return { satir: 0, yeni: 0, guncel: 0, arsivden: 0, degismeyen: 0, hatali: 0, uyarili: 0, dosyadaOlmayan: 0, temizlenen: 0, alanlar: {}, uyariKodlari: {} };
}

test("kitap: kod sütunları Metin biçiminde ve metin; tutar sayı, birim ve Satışta şubenin dilinde; sütun sırası", async () => {
  const katalog = [
    urun({ id: 7, ad: "Bath towel", sku: "000123", barkod: "0012345678905", grupKodu: "007", vergiKodu: "B", menseUlke: "KE", ambalajBirimi: "NT", miktarBirimi: "U", siniflandirmaKodu: "0052121600", fiyat: 1_990_00, listeFiyati: 2_500_00, alisMaliyeti: 900_00, satisBirimi: "cift", aktif: false, kategoriYolu: "Bath > Towels", nitelikler: [{ name: "Colour", value: "Sand" }] }),
  ];
  const b = await kitapBaytlari(katalogKitabi(katalog, { ...KE_KITAP, maliyet: true }));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(b) as unknown as ArrayBuffer);
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    ["Products", "Instructions"],
  );
  const ws = wb.getWorksheet("Products")!;
  const baslik = (ws.getRow(1).values as unknown[]).slice(1);
  assert.deepEqual(baslik, [
    "Panel ID",
    "SKU",
    "Barcode",
    "Name",
    "Price (KES)",
    "List price (KES)",
    "Tax code",
    "Unit",
    "Category",
    "Group code",
    "Attribute: Colour",
    "On sale",
    "Low-stock threshold",
    "Country of origin (KRA)",
    "Packaging unit (KRA)",
    "Quantity unit (KRA)",
    "Classification code (KRA)",
    "Cost (KES)",
  ]);
  const r = ws.getRow(2);
  const kodlu: Record<string, string> = { A: "7", B: "000123", C: "0012345678905", G: "B", J: "007", N: "KE", O: "NT", P: "U", Q: "0052121600" };
  for (const [sutun, deger] of Object.entries(kodlu)) {
    const c = ws.getCell(`${sutun}2`);
    assert.equal(c.value, deger, `${sutun} metin değeri`);
    assert.equal(c.numFmt, "@", `${sutun} Metin biçimi`);
  }
  assert.equal(r.getCell(5).value, 1990, "fiyat sayı (ana birim)");
  assert.equal(r.getCell(5).numFmt, "#,##0", "KES tam tutar biçimi");
  assert.equal(r.getCell(6).value, 2500);
  assert.equal(r.getCell(18).value, 900, "yöneticide maliyet");
  assert.equal(r.getCell(8).value, "Pair", "birim şubenin dilinde");
  assert.equal(r.getCell(12).value, "No", "Satışta Yes/No");
  assert.equal(r.getCell(9).value, "Bath > Towels");
  assert.equal(r.getCell(11).value, "Sand");
  assert.equal(ws.getCell("A1").note !== undefined, true, "Panel ID başlığının notu var");
  assert.deepEqual(ws.views[0], { ...ws.views[0], state: "frozen", ySplit: 1 }, "başlık dondurulmuş");
  assert.ok(ws.autoFilter, "süzgeç açık");
  // Açıklama sayfası: kurallar ve örnek satır İngilizcede Türkçe harf taşımaz
  const ac = wb.getWorksheet("Instructions")!;
  const metinler: string[] = [];
  ac.eachRow((row) => row.eachCell((c) => void metinler.push(String(c.value))));
  assert.ok(metinler.some((x) => x.includes("B 16%, C 0%, A exempt") && x.includes("empty cell means B")), "vergi kodları ve varsayılanı");
  assert.ok(metinler.some((x) => x.includes("Keep SKU and Barcode columns as Text")), "Metin biçimi uyarısı");
  assert.ok(metinler.some((x) => x.includes("Only administrators see and change the Cost column")), "yöneticide Cost satırı");
  for (const x of metinler) assert.ok(!/[çğıİöşüÇĞÖŞÜ]/.test(x), `İngilizce açıklamada Türkçe harf yok: ${x}`);
  for (const x of baslik) assert.ok(!/[çğıİöşüÇĞÖŞÜ]/.test(String(x)), `İngilizce başlıkta Türkçe harf yok: ${x}`);
  // Kesirli şubede iki hane
  const tr = await kitapBaytlari(katalogKitabi([urun({ id: 1, fiyat: 1_990_50 })], { dil: "tr", currency: "TRY", country: "TR", kesir: 2, maliyet: false, vergiAciklama: null }));
  const trwb = new ExcelJS.Workbook();
  await trwb.xlsx.load(Buffer.from(tr) as unknown as ArrayBuffer);
  const fiyat = trwb.getWorksheet("Ürünler")!.getCell("E2");
  assert.equal(fiyat.value, 1990.5);
  assert.equal(fiyat.numFmt, "#,##0.00");
  assert.deepEqual(
    trwb.worksheets.map((w) => w.name),
    ["Ürünler", "Açıklama"],
  );
});

test("kitap: müdürün dosyalarında alış maliyeti yok (şablon, hata dosyası, rapor)", async () => {
  const katalog = buyukKatalog(30, 0);
  const sablon = await kitapBaytlari(katalogKitabi(katalog, { ...KE_KITAP, maliyet: false }));
  const rapor: IceRapor = {
    sayfa: "Products",
    sutunlar: ["sku", "fiyat", "alisMaliyeti"],
    basliklar: ["SKU", "Price", "Cost"],
    dosyaNotlari: [],
    sorunlar: [iceSorun("tutar_gecersiz", { satir: 2, sutun: "alisMaliyeti", deger: "12a" }), iceSorun("tutar_gecersiz", { satir: 3, sutun: "fiyat", deger: "x" })],
    hataliSatirlar: [
      [2, ["A-1", "100", "12a"]],
      [3, ["A-2", "x", "55"]],
    ] as [number, string[]][],
    degisiklikler: [{ satir: 4, islem: "guncelle" as const, urunId: 9, ad: "Towel", barkod: null, sku: "A-3", alanlar: { fiyat: [100_00, 120_00] as [unknown, unknown], alisMaliyeti: [50_00, 60_00] as [unknown, unknown] } }],
  };
  const sayilar = { ...bosSayilar(), satir: 3, guncel: 1, hatali: 2, alanlar: { fiyat: 1, alisMaliyeti: 1 } };
  const hata = await kitapBaytlari(hataliSatirKitabi(rapor, { dil: "en", country: "KE", maliyet: false }));
  const tam = await kitapBaytlari(raporKitabi(rapor, sayilar, { dil: "en", country: "KE", maliyet: false, currency: "KES" }));
  for (const [ad, b] of [
    ["şablon", sablon],
    ["hata dosyası", hata],
    ["rapor", tam],
  ] as const) {
    for (const { sayfa, adres, c } of await hucreler(b)) {
      const v = String(c.value);
      assert.ok(!/Cost|Alış maliyeti|\b55\b|\b60\b|12a/.test(v) || (ad === "şablon" && sayfa === "Instructions" && !/Cost/.test(v)), `${ad} ${sayfa}!${adres} maliyet taşımaz: ${v}`);
    }
  }
  // Yöneticide aynı rapor maliyeti taşır
  const yonetici = await kitapBaytlari(raporKitabi(rapor, sayilar, { dil: "en", country: "KE", maliyet: true, currency: "KES" }));
  const degerler = (await hucreler(yonetici)).map((x) => String(duz(x.c.value)));
  assert.ok(
    degerler.some((x) => x === "Price: 100 KES → 120 KES; Cost: 50 KES → 60 KES"),
    "yöneticinin raporunda maliyet farkı",
  );
  const mudur = (await hucreler(tam)).map((x) => String(duz(x.c.value)));
  assert.ok(mudur.includes("Price: 100 KES → 120 KES"), "müdürün raporunda yalnız fiyat farkı");
});

test("kitap: hata dosyası düzeltilip yüklenince yalnız düzeltilen satırlar işlenir; Error ve Row sütunları sessizce atlanır", async () => {
  const katalog = [urun({ id: 1, sku: "A-1", fiyat: 100_00 }), urun({ id: 2, sku: "A-2", fiyat: 200_00 }), urun({ id: 3, sku: "A-3", fiyat: 300_00 })];
  // Özgün dosya: 1 değişen, 2 hatalı (okunamayan tutar, adsız yeni ürün), 1 değişmeyen
  const ilk = await kitap((wb) => {
    const ws = wb.addWorksheet("Products");
    ws.addRow(["SKU", "Name", "Price (KES)", "Notes"]);
    ws.addRow(["A-1", null, "150"]);
    ws.addRow(["A-2", null, "12a"]);
    ws.addRow(["NEW-1", null, "500"]);
    ws.addRow(["A-3", null, "300"]);
  });
  const { plan: p, girdi } = await kitaptanPlan(ilk, katalog);
  assert.deepEqual(
    p.islemler.map((i) => i.satir),
    [2],
    "ilk dosyada yalnız 2. satır işlenir",
  );
  assert.ok("girdi" in girdi, "girdi var");
  const hatali = new Set(p.sorunlar.filter((x) => x.seviye === "hata" && x.satir != null).map((x) => x.satir!));
  assert.deepEqual([...hatali], [3, 4]);
  const rapor: IceRapor = {
    sayfa: "Products",
    sutunlar: girdi.girdi.sutunlar,
    basliklar: girdi.girdi.basliklar,
    dosyaNotlari: [],
    sorunlar: p.sorunlar,
    hataliSatirlar: girdi.girdi.satirlar.filter(([n]) => hatali.has(n)).map(([n, h]) => [n, h.map(hucreMetni)] as [number, string[]]),
    degisiklikler: [],
  };
  const hb = await kitapBaytlari(hataliSatirKitabi(rapor, { dil: "en", country: "KE", maliyet: true }));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(hb) as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Products")!;
  assert.deepEqual((ws.getRow(1).values as unknown[]).slice(1), ["Error", "Row", "SKU", "Name", "Price (KES)"], "özgün başlıklar, tanınmayan sütun yok");
  assert.equal(ws.getCell("B2").value, 3, "dosyadaki satır numarası");
  assert.match(String(ws.getCell("A2").value), /^Price: /, "neden sütunun adıyla");
  assert.equal(ws.getCell("C2").numFmt, "@", "SKU Metin biçiminde");
  // Kullanıcı iki satırı düzeltir
  ws.getCell("E2").value = "250";
  ws.getCell("D3").value = "New duvet";
  const duzeltilmis = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  // İlk dosya uygulanmış sayılır: A-1 artık 150
  const uygulanmis = katalog.map((u) => (u.id === 1 ? { ...u, fiyat: 150_00, rev: 2 } : u));
  const ikinci = await kitaptanPlan(duzeltilmis, uygulanmis);
  assert.deepEqual(ikinci.notlar, [], "Error ve Row sütunları not düşürmez");
  assert.deepEqual(
    ikinci.plan.islemler.map((i) => [i.satir, i.tur]),
    [
      [2, "guncelle"],
      [3, "ekle"],
    ],
  );
  assert.equal(ikinci.plan.sorunlar.filter((x) => x.seviye === "hata").length, 0, "düzeltilen dosyada hata yok");
  assert.equal(ikinci.plan.sayilar.satir, 2, "yalnız düzeltilen satırlar");
});

test("kitap: rapor sayfaları (Summary, Changes, Not applied, Warnings) ve değişikliğin yazımı; XML'e girmeyen karakter atılır", async () => {
  const rapor: IceRapor = {
    sayfa: "Products",
    sutunlar: ["sku", "ad", "fiyat"],
    basliklar: ["SKU", "Name", "Price"],
    dosyaNotlari: [iceSorun("kodlama_1252")],
    sorunlar: [iceSorun("tutar_gecersiz", { satir: 3, sutun: "fiyat", deger: "12a" }), iceSorun("fiyat_sifir", { satir: 4, sutun: "fiyat" })],
    hataliSatirlar: [[3, ["A\u0001B", "x\uD800y", "12a"]]] as [number, string[]][],
    degisiklikler: [
      { satir: 2, islem: "guncelle" as const, urunId: 12, ad: "Duvet", barkod: "0012345678905", sku: "007", alanlar: { fiyat: [1_990_00, 2_190_00] as [unknown, unknown], kategoriYolu: [null, "Bedroom > Sheets"] as [unknown, unknown] } },
      { satir: 4, islem: "ekle" as const, urunId: null, ad: "Pillow", barkod: null, sku: "P-1", alanlar: {} },
    ],
  };
  const sayilar = { ...bosSayilar(), satir: 3, yeni: 1, guncel: 1, hatali: 1, uyarili: 1, alanlar: { fiyat: 1, kategoriYolu: 1 }, uyariKodlari: { fiyat_sifir: 1 } };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await kitapBaytlari(raporKitabi(rapor, sayilar, { dil: "en", country: "KE", maliyet: true, currency: "KES", dosyaAdi: "urunler.xlsx" }))) as unknown as ArrayBuffer);
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    ["Summary", "Changes", "Not applied", "Warnings"],
  );
  const dg = wb.getWorksheet("Changes")!;
  assert.deepEqual((dg.getRow(1).values as unknown[]).slice(1), ["Row", "Action", "Panel ID", "SKU", "Barcode", "Name", "Changes"]);
  assert.deepEqual((dg.getRow(2).values as unknown[]).slice(1).map(duz), [2, "Updated", "12", "007", "0012345678905", "Duvet", "Price: 1,990 KES → 2,190 KES; Category: (empty) → Bedroom > Sheets"]);
  assert.deepEqual((dg.getRow(3).values as unknown[]).slice(1, 3), [4, "New"]);
  assert.equal(dg.getCell("G3").value, "New product");
  assert.equal(dg.getCell("D2").numFmt, "@", "SKU Metin");
  const na = wb.getWorksheet("Not applied")!;
  assert.deepEqual((na.getRow(2).values as unknown[]).slice(1), [3, "Price", "12a", iceSorunMetni(rapor.sorunlar[0], "en", "KE")]);
  const uy = wb.getWorksheet("Warnings")!;
  assert.equal(uy.getCell("A2").value, 4);
  const oz: string[] = [];
  wb.getWorksheet("Summary")!.eachRow((r) => void oz.push((r.values as unknown[]).slice(1).join("|")));
  assert.ok(oz.includes("File|urunler.xlsx") && oz.includes("New|1") && oz.includes("Changed field: Price|1") && oz.includes("Warning: price is 0|1"), `özet: ${oz.join(" / ")}`);
  assert.ok(oz.some((x) => x.startsWith(iceSorunMetni(iceSorun("kodlama_1252"), "en", "KE"))), "dosya notu");
  // Hata dosyasında XML'e girmeyen karakter U+FFFD olur, dosya açılır
  const h = await xlsxOku(await kitapBaytlari(hataliSatirKitabi(rapor, { dil: "en", country: "KE", maliyet: true })));
  assert.ok(!("hata" in h), "hata dosyası açılır");
  assert.deepEqual(h.satirlar[0][1].slice(2), ["A�B", "x�y", "12a"]);
});

test("kitap: nitelik sütunları sıklığa göre, büyük/küçük harf tek sütun, en çok 30; yoksa varsayılan iki sütun", () => {
  assert.deepEqual(nitelikSutunlari([], "en"), ["Colour", "Size"]);
  assert.deepEqual(nitelikSutunlari([], "tr"), ["Renk", "Ebat"]);
  const liste = [
    { nitelikler: [{ name: "size", value: "L" }] },
    { nitelikler: [{ name: "Size", value: "M" }, { name: "Colour", value: "Navy" }] },
    { nitelikler: [{ name: "Size", value: "S" }, { name: "Material", value: "Cotton" }] },
  ];
  assert.deepEqual(nitelikSutunlari(liste, "en"), ["Size", "Colour", "Material"]);
  const cok = Array.from({ length: 40 }, (_, i) => ({ nitelikler: [{ name: `N${String(i).padStart(2, "0")}`, value: "x" }] }));
  assert.equal(nitelikSutunlari(cok, "en").length, KITAP_NITELIK_SUTUNU);
  assert.ok(NITELIK_EN_COK <= KITAP_NITELIK_SUTUNU, "ürünün bütün nitelikleri sütun sınırına sığar");
});

test("kitap: dosya adları şubenin adından ve dilinden, tarih şubenin saat diliminde", () => {
  const an = new Date("2026-12-13T22:30:00Z");
  assert.equal(katalogDosyaAdi("Madame Coco Nairobi", "en", "Africa/Nairobi", an), "Madame-Coco-Nairobi-products-2026-12-14.xlsx");
  assert.equal(katalogDosyaAdi("Kadıköy Mağaza", "tr", "Europe/Istanbul", an), "Kadikoy-Magaza-urunler-2026-12-14.xlsx");
  assert.equal(katalogDosyaAdi("", "en", "UTC", an), "store-products-2026-12-13.xlsx");
  assert.equal(aktarmaDosyaAdi("Madame Coco", "en", 42, "hatalar"), "Madame-Coco-import-42-errors.xlsx");
  assert.equal(aktarmaDosyaAdi("Madame Coco", "tr", 42, "rapor"), "Madame-Coco-ice-aktarma-42-rapor.xlsx");
});

test("plan: kategori mağazadaki yazımıyla yazılır; dosyadaki iki yazımdan ilki alınır; yalnız harfi başka kategori değişiklik değildir", () => {
  const katalog = [urun({ id: 1, ad: "Sheet", barkod: ean("590000000001"), kategoriYolu: "Bedroom > Bed Linen" })];
  const satirlar = oku(
    ["Name", "Barcode", "Category", "Price"],
    [
      ["Sheet", ean("590000000001"), "bedroom > bed linen", String(katalog[0].fiyat / 100)],
      ["Pillow", ean("590000000002"), "BEDROOM > Pillows", "500"],
      ["Mug", ean("590000000003"), "Kitchen", "500"],
      ["Jug", ean("590000000004"), "KITCHEN", "500"],
    ],
  );
  const p = planKur({ satirlar, katalog, geriArsivlenen: new Set(), sube: KE, maliyet: false });
  assert.deepEqual(p.islemler.filter((x) => x.tur === "ekle").map((x) => x.sonra.kategoriYolu), ["Bedroom > Pillows", "Kitchen", "Kitchen"]);
  assert.ok(p.islemler.every((x) => !("kategoriYolu" in ("once" in x ? x.once : {}))));
});
