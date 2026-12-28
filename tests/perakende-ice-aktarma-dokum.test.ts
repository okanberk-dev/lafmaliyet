// Tedarikçi dökümü (KP-21b; docs/PERAKENDE-KATALOG.md §10.14): Madame Coco'nun ürün dökümü (barkod listesi) içe aktarmada
// olduğu gibi tanınır. Saf katman: imza, eşleme, yinelenen satır, kategori, notlar, hatalı satır dosyası ve imza tutmayan
// dosyanın bugünkü yoldan bayt bayt aynı okunması. Veritabanıyla akış tests/perakende-ice-aktarma-db.test.ts'te (20–21).
//
// GİZLİLİK: gerçek döküm depoya girmez. Buradaki kitaplar SENTETİKTİR: uydurma adlar, uydurma barkodlar (sağlama hanesi
// geçerli), uydurma kodlar, uydurma fiyatlar ve gerçek faturalarınkinden farklı tarihler; müşteri adı ve fatura numarası yer
// tutucudur.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { gs1SaglamaHanesi, URUN_ALANLARI } from "../src/lib/perakende/katalog";
import { baslikAnahtari, basliklariTani, girdiKur, girdiOku, girdiSutunlari, ICE_SORUNLARI, iceSorun, type IceGirdi, type IceRapor } from "../src/lib/perakende/ice-aktarma";
import { dokumGirdisi, dokumKategorisi, dokumTarihi, TEDARIKCI_BICIMLERI, tedarikciBicimi, tedarikciBicimiBul } from "../src/lib/perakende/ice-aktarma-dokum";
import { hucreMetni, type OkunanTablo } from "../src/lib/perakende/ice-aktarma-dosya";
import { hataliSatirKitabi, kitapBaytlari, raporKitabi } from "../src/lib/perakende/ice-aktarma-kitap";
import { iceAktarmaMetinleri, iceSorunMetni } from "../src/lib/perakende/ice-aktarma-metin";
import { planKur, planOzu, type KatalogSatiri, type Plan } from "../src/lib/perakende/ice-aktarma-plan";
import { xlsxOku } from "../src/server/tablo/xlsx-oku";

const ROOT = join(import.meta.dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
const ean = (g: string) => g + gs1SaglamaHanesi(g);
const KE = { country: "KE", currency: "KES" } as const;
const TR = { country: "TR", currency: "TRY" } as const;
const MC = tedarikciBicimi("madame-coco")!;

function urun(o: Partial<KatalogSatiri> & { id: number }): KatalogSatiri {
  return {
    rev: 1,
    arsivlendiAt: null,
    ad: `Urun ${o.id}`,
    barkod: null,
    sku: null,
    grupKodu: null,
    nitelikler: [],
    kategoriYolu: null,
    satisBirimi: "adet",
    fiyat: 100000,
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

/** Dökümün başlıkları (gerçek dosyadaki gibi hücre içi satır sonlu) */
const BASLIKLAR = [
  "Fatura\nTarihi",
  "E-Fatura\nSeri\nNumarası",
  "Müşteri\nFirma\nAdı",
  "Madde\nKodu",
  "Madde\nAçıklaması",
  "Renk\nKodu",
  "Renk\nAçıklaması",
  "Beden",
  "SKU",
  "BARKOD",
  "ETİKET",
  "KASA",
];

/** Sentetik döküm satırı: tarih, madde kodu, ad, renk kodu, renk, beden, barkod gövdesi (12 hane), etiket, kasa */
type DokumSatiri = [Date | string, string, string, string, string, string, string, number, number | null];
const gun = (a: number, g: number) => new Date(Date.UTC(2026, a - 1, g));

/** Sentetik döküm kitabı: SKU ve KASA formül (saklı sonucuyla), barkod sayı hücresi, fatura tarihi tarih hücresi */
async function dokumKitabi(satirlar: DokumSatiri[], o: { basliklar?: string[]; formul?: boolean } = {}): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sayfa1");
  ws.addRow(o.basliklar ?? BASLIKLAR);
  satirlar.forEach(([tarih, madde, ad, renkKodu, renk, beden, govde, etiket, kasa], i) => {
    const n = i + 2;
    const sku = `${madde}${renkKodu}${beden}`;
    const r = ws.addRow([tarih, `FAT-${String(i % 3).padStart(4, "0")}`, "Deneme Musteri Ltd", madde, ad, renkKodu, renk, beden, null, Number(ean(govde)), etiket, null]);
    r.getCell(9).value = o.formul === false ? sku : { formula: `CONCATENATE(D${n},F${n},H${n})`, result: sku };
    r.getCell(12).value = kasa === null ? null : o.formul === false ? kasa : { formula: `K${n}*0.5`, result: kasa };
    r.getCell(10).numFmt = "0";
    r.getCell(11).numFmt = "#,##0.00";
  });
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

async function tablo(bayt: Uint8Array): Promise<OkunanTablo> {
  const x = await xlsxOku(bayt);
  assert.ok(!("hata" in x), `kitap okunur: ${JSON.stringify(x).slice(0, 200)}`);
  return x;
}

/** Sunucunun önizleme yolu (src/server/perakende/ice-aktarma.ts iceAktarmaOnizle + planHesapla), veritabanısız */
function yolHam(t: OkunanTablo, katalog: KatalogSatiri[], o: { sube?: { country: string; currency: string }; dil?: string } = {}) {
  const sube = o.sube ?? KE;
  const d = tedarikciBicimiBul(t.basliklar) ? dokumGirdisi(t, { dil: o.dil ?? "en", currency: sube.currency }) : null;
  let girdi: IceGirdi;
  let tanima: unknown = null;
  if (d) {
    assert.ok(!("hata" in d), `döküm girdisi: ${JSON.stringify(d).slice(0, 200)}`);
    girdi = d.girdi;
  } else {
    const tn = basliklariTani(t.basliklar, { ...sube, maliyet: true });
    tanima = tn;
    if (tn.hatalar.length) return { tanima, hata: tn.hatalar };
    const g = girdiKur(t, tn);
    assert.ok(!("hata" in g), "girdi kurulur");
    girdi = g.girdi;
  }
  const satirlar = girdiOku(girdi, girdiSutunlari(girdi.sutunlar, sube.country), { ...sube });
  const plan = planKur({ satirlar, katalog, geriArsivlenen: new Set(), sube: { ...sube, vergiVarsayilani: null }, maliyet: true });
  return { tanima, girdi, satirlar, plan };
}

/** Planı kurulan yol (başlık hatası testi düşürür) */
function yol(...a: Parameters<typeof yolHam>) {
  const r = yolHam(...a);
  assert.ok(r.plan && r.girdi && r.satirlar, `plan kurulur: ${JSON.stringify(r.hata ?? null)}`);
  return r as typeof r & { plan: Plan; girdi: IceGirdi; satirlar: NonNullable<typeof r.satirlar> };
}

const kodlar = (p: Plan, satir?: number) => p.sorunlar.filter((s) => satir === undefined || s.satir === satir).map((s) => s.kod);
const ekle = (p: Plan, satir: number) => {
  const i = p.islemler.find((x) => x.satir === satir);
  assert.ok(i && i.tur === "ekle", `${satir}. satır yeni ürün`);
  return i.sonra;
};

// ---------------------------------------------------------------- İmza

test("imza: altı sütun varsa Madame Coco; büyük/küçük harf, Türkçe harf, boşluk, satır sonu ve noktalama fark etmez", () => {
  assert.equal(tedarikciBicimiBul(BASLIKLAR)?.kod, "madame-coco");
  assert.equal(tedarikciBicimiBul(["madde kodu", "MADDE AÇIKLAMASI", "Sku", "Barkod", "Etiket", "Kasa"])?.kod, "madame-coco", "harf büyüklüğü ve İ/ı");
  assert.equal(tedarikciBicimiBul(["Madde-Kodu", "Madde\r\nAciklamasi:", " S.K.U ", "BAR KOD", "ETIKET", "KASA."])?.kod, "madame-coco", "noktalama, satır sonu ve Türkçe harfsiz yazım");
  for (const eksik of MC.imza) {
    const b = BASLIKLAR.filter((x) => baslikAnahtari(x).anahtar !== eksik);
    assert.equal(b.length, BASLIKLAR.length - 1, `${eksik} başlığı çıkarıldı`);
    assert.equal(tedarikciBicimiBul(b), null, `${eksik} yoksa tanınmaz`);
  }
  assert.equal(tedarikciBicimiBul(["Barcode", "SKU", "Name", "Price (KES)"]), null, "şablon tanınmaz");
  assert.equal(tedarikciBicimiBul([]), null);
});

test("imza: kütüğün her kaydı tutarlı (imza sütunları rol taşır, kodlar tekil, açıklamanın İngilizcesinde Türkçe harf yok)", () => {
  assert.equal(new Set(TEDARIKCI_BICIMLERI.map((b) => b.kod)).size, TEDARIKCI_BICIMLERI.length);
  for (const b of TEDARIKCI_BICIMLERI) {
    for (const k of b.imza) assert.ok(Object.hasOwn(b.sutunlar, k), `${b.kod}: ${k} sütun tablosunda`);
    assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(b.aciklama.en), `${b.kod} açıklamasının İngilizcesinde Türkçe harf yok`);
    const yer = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(yer(b.aciklama.tr), yer(b.aciklama.en), `${b.kod} açıklamasının yerleri aynı`);
  }
});

// ---------------------------------------------------------------- İmza tutmayan dosya: bugünkü yol, bayt bayt aynı

/**
 * Altın değerler bu değişiklikten ÖNCEKİ kodla (origin/zincir-ucu, 20 Aralık 2026) aynı kitaplardan hesaplandı: xlsxOku →
 * basliklariTani → girdiKur → satirOku (girdiSutunlari ile) → planKur çıktısının JSON'unun sha256'sı. İmza tutmayan dosya (şablon ve imzanın bir
 * sütunu eksik döküm) bugün de bayt bayt aynı okunur ve aynı planı verir. Tek bilinçli fark: SKU'nun sondaki noktası artık
 * atılır (§10.15); `noktali` onu geri koyar, karma o günkü değerin aynısıdır, yani başka hiçbir şey değişmemiştir
 */
const ALTIN: Record<string, string> = {
  "sablon-KE": "4a3a6cc66ab85591d5e56c42b818fa02e9b0bc6ed29049c4a0ee88272528989e",
  "sablon-TR": "e0cdc420a2515cd1b6550e51e041a051bd4dc76bff69d398d8cbf5062a57b135",
  "yakin-KE": "990b6ef70a22b070edccd6672856f9ec9d2c33834960aee36ca7c7812ac093bf",
  "yakin-TR": "990b6ef70a22b070edccd6672856f9ec9d2c33834960aee36ca7c7812ac093bf",
};

const noktali = (json: string) => json.replace(/"(1KTABA9001204|1KHVLU0001106)"/g, '"$1."');

async function basitKitap(basliklar: string[], satirlar: unknown[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sayfa1");
  ws.addRow(basliklar);
  for (const r of satirlar) ws.addRow(r);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

test("imza tutmayan dosya: şablon ve bir imza sütunu eksik döküm bugünkü yoldan bayt bayt aynı okunur (altın karma)", async () => {
  const katalog = [urun({ id: 1, barkod: ean("869000000001"), sku: "MC-1", fiyat: 50000 }), urun({ id: 2, barkod: ean("869000000002"), sku: "MC-2", kategoriYolu: "Banyo > Havlu" })];
  const sablon = await basitKitap(
    ["Barcode", "SKU", "Name", "Price (KES)", "List price (KES)", "Attribute: Colour", "Category", "Group code"],
    [
      [ean("869000000001"), "MC-1", "Havlu", 600, 1200, "Beyaz", "Banyo > Havlu", "1KHVLU0001"],
      [ean("869000000003"), "MC-3", "Yeni tabak", 300, 200, "Mavi", null, "1KTABA0001"],
      [ean("869000000004"), "MC-4", "Yeni kupa", 250, null, null, null, null],
      [ean("869000000004"), "MC-5", "Cift", 250, null, null, null, null],
      ["8690000000099", "MC-6", "Saglamasiz", 0, null, null, null, null],
    ],
  );
  // KASA'sız döküm: imza tutmaz, şablon yolundan okunur (SKU ve BARKOD tanınır, öbürleri yok sayılır)
  const yakin = await basitKitap(
    ["Fatura\nTarihi", "Madde\nKodu", "Madde\nAçıklaması", "SKU", "BARKOD", "ETİKET"],
    [
      [gun(3, 11), "1KTABA9001", "Tabak", "1KTABA9001204.", Number(ean("869000000010")), 1170],
      [gun(3, 11), "1KTABA9001", "Tabak", "1KTABA9001204.", Number(ean("869000000010")), 1170],
      [gun(9, 23), "1KHVLU0001", "Havlu", "1KHVLU0001106.", Number(ean("869000000001")), 900],
    ],
  );
  for (const [ad, b] of [
    ["sablon", sablon],
    ["yakin", yakin],
  ] as const) {
    const t = await tablo(b);
    assert.equal(tedarikciBicimiBul(t.basliklar), null, `${ad}: imza tutmaz`);
    assert.equal(dokumGirdisi(t, { dil: "en", currency: "KES" }), null, `${ad}: ön geçiş dokunmaz`);
    for (const sube of [KE, TR]) {
      const r = yolHam(t, katalog, { sube });
      assert.ok(!("dokum" in (r.girdi ?? {})), "dökümsüz girdi");
      // Eski yolun çıktısıyla aynı biçim: { tanima, girdi, satirlar, plan } (yeniKategori ve döküm alanları yok)
      const json = JSON.stringify({ tanima: r.tanima, girdi: r.girdi, satirlar: r.satirlar, plan: r.plan });
      assert.equal(noktali(json) !== json, ad === "yakin", `${ad}: SKU noktasız okunur`);
      assert.equal(createHash("sha256").update(noktali(json)).digest("hex"), ALTIN[`${ad}-${sube.country}`], `${ad}-${sube.country} altın karma`);
    }
  }
});

// ---------------------------------------------------------------- Eşleme

test("eşleme: barkod, SKU (sondaki nokta atılır), grup kodu, ad, renk ve beden niteliği, KASA satış, ETİKET liste fiyatı", async () => {
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KTABA9001", "Deneme Oval Tabak", "204", "Mavi", ".", "616700000011", 1170, 585],
      [gun(3, 11), "1KTERL0001", "Deneme Kadın Terlik", "001", "Standart", "38", "616700000028", 900, 450],
      [gun(3, 11), "1KHVLU0001", "Deneme El Havlusu", "015", "Krem", "L-XL", "616700000035", 500, 500],
    ]),
  );
  const r = yol(t, [], { dil: "en" });
  assert.deepEqual(r.girdi!.sutunlar, ["barkod", "sku", "grupKodu", "ad", "nitelik:Colour", "nitelik:Size", "fiyat", "listeFiyati"]);
  assert.deepEqual(r.girdi!.basliklar, ["BARKOD", "SKU", "Madde\nKodu", "Madde\nAçıklaması", "Renk\nAçıklaması", "Beden", "KASA", "ETİKET"], "özgün başlıklar");
  assert.equal(r.girdi!.dokum, "madame-coco");
  assert.deepEqual(kodlar(r.plan), [], "hata ve uyarı yok");
  const a = ekle(r.plan, 2);
  assert.equal(a.barkod, ean("616700000011"));
  assert.equal(a.sku, "1KTABA9001204", 'bedensiz ürünün SKU\'su "." ile biter: nokta kodun parçası değil');
  assert.equal(a.grupKodu, "1KTABA9001");
  assert.equal(a.ad, "Deneme Oval Tabak");
  assert.deepEqual(a.nitelikler, [{ name: "Colour", value: "Mavi" }], '"." beden yazılmaz');
  assert.equal(a.fiyat, 585_00, "KASA satış fiyatı, şubenin para biriminde (dönüşüm yok)");
  assert.equal(a.listeFiyati, 1170_00, "ETİKET liste fiyatı");
  assert.equal(a.kategoriYolu, "Tableware > Plates", "yeni ürünün kategorisi önekten, şubenin dilinde");
  const b = ekle(r.plan, 3);
  assert.deepEqual(b.nitelikler, [{ name: "Size", value: "38" }], '"Standart" renk yazılmaz');
  assert.equal(b.kategoriYolu, "Clothing and travel > Slippers");
  const c = ekle(r.plan, 4);
  assert.deepEqual(c.nitelikler, [
    { name: "Colour", value: "Krem" },
    { name: "Size", value: "L-XL" },
  ]);
  assert.equal(c.listeFiyati, null, "ETİKET KASA'ya eşitse liste fiyatı yok");
  assert.equal(c.fiyat, 500_00);
  // Türkçe şube: nitelik ve kategori Türkçe, tutar TRY'de (kuruşlu tutar da okunur)
  const tr = yol(t, [], { sube: TR, dil: "tr" });
  assert.deepEqual(tr.girdi!.sutunlar.filter((x) => x.startsWith("nitelik:")), ["nitelik:Renk", "nitelik:Beden"]);
  assert.deepEqual(ekle(tr.plan, 3).nitelikler, [{ name: "Beden", value: "38" }]);
  assert.equal(ekle(tr.plan, 2).kategoriYolu, "Sofra > Tabak");
  assert.equal(ekle(tr.plan, 2).fiyat, 585_00, "TRY'de de aynı sayı: para dönüşümü yok");
});

test("eşleme: okunmayan sütunlar (fatura tarihi, numarası, müşteri, renk kodu) yorumlanmaz; okunan sütundaki tarih hücresi hatadır", async () => {
  // Fatura tarihi metin, numara ve müşteri tarih hücresi: satır yine hatasız
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sayfa1");
  ws.addRow(BASLIKLAR);
  ws.addRow(["bozuk tarih", gun(1, 2), gun(3, 4), "1KKUPA0001", "Deneme Kupa", gun(5, 6), "Beyaz", ".", "1KKUPA0001X.", ean("616700000042"), 400, 200]);
  ws.addRow([gun(3, 11), "FAT-1", "Deneme", "1KKUPA0002", gun(1, 2), "001", "Beyaz", ".", "1KKUPA0002001.", ean("616700000059"), 400, 200]);
  const r = yol(await tablo(new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer)), []);
  assert.deepEqual(kodlar(r.plan, 2), [], "okunmayan sütundaki tarih satırı düşürmez");
  assert.equal(ekle(r.plan, 2).ad, "Deneme Kupa");
  assert.deepEqual(kodlar(r.plan, 3), ["tarih_hucresi"], "okunan sütundaki (ad) tarih hücresi bugünkü kuralla hata");
});

test("eşleme: ETİKET KASA'dan küçükse ürün kuralı; KES'te kuruşlu KASA reddedilir; boş KASA yeni üründe eksik", async () => {
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KBARD0001", "Deneme Bardak", "001", "Seffaf", ".", "616700000066", 300, 400],
      [gun(3, 11), "1KBARD0002", "Deneme Bardak 2", "001", "Seffaf", ".", "616700000073", 1171, 585.5],
      [gun(3, 11), "1KBARD0003", "Deneme Bardak 3", "001", "Seffaf", ".", "616700000080", 300, null],
    ]),
  );
  const r = yol(t, []);
  assert.deepEqual(kodlar(r.plan, 2), ["kural"], "liste fiyatı satış fiyatından küçük olamaz");
  assert.deepEqual(kodlar(r.plan, 3), ["kural"], "KES tam şilin");
  assert.deepEqual(kodlar(r.plan, 4), ["yeni_urun_eksik"]);
  // TRY'de kuruş geçer (şubenin profili okunur, sabit yok)
  const tr = yol(t, [], { sube: TR, dil: "tr" });
  assert.deepEqual(kodlar(tr.plan, 3), []);
  assert.equal(ekle(tr.plan, 3).fiyat, 585_50);
});

// ---------------------------------------------------------------- Yinelenen satır

test("yinelenen: okunan alanları birebir aynı satırlar tek satıra iner (sayısı notta); ilk satır kalır", async () => {
  const s1: DokumSatiri = [gun(3, 11), "1KHALI0001", "Deneme Hali", "100", "Gri", ".", "616700000097", 2000, 1000];
  const s2: DokumSatiri = [gun(4, 14), "1KHALI0002", "Deneme Hali 2", "100", "Gri", ".", "616700000103", 2000, 1000];
  const t = await tablo(await dokumKitabi([s1, s2, [gun(4, 14), ...s1.slice(1)] as DokumSatiri, [gun(9, 23), ...s1.slice(1)] as DokumSatiri, [gun(9, 23), ...s2.slice(1)] as DokumSatiri]));
  const r = yol(t, []);
  assert.deepEqual(
    r.girdi!.satirlar.map(([n]) => n),
    [2, 3],
    "ilk görülen satırlar kalır",
  );
  assert.equal(r.plan.sayilar.satir, 2);
  assert.equal(r.plan.sayilar.yeni, 2);
  const not = r.girdi!.notlar.find((n) => n.kod === "dokum_yinelenen");
  assert.deepEqual(not?.param, { sayi: 3 });
  assert.equal(iceSorunMetni(not!, "tr", "KE"), "Birebir aynı 3 satır birleştirildi (aynı ürün birden çok faturada)");
});

test("yinelenen: satırlar alanın okunduğu biçimde karşılaştırılır (adda iç boşluk, kodda harf büyüklüğü fark etmez)", async () => {
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KHALI0003", "Deneme  Oval   Hali", "100", "Gri", ".", "616700000240", 2000, 1000],
      [gun(4, 14), "1KHALI0003", "Deneme Oval Hali", "100", "Gri ", ".", "616700000240", 2000, 1000],
      [gun(9, 23), "1khali0003", "Deneme Oval Hali", "100", "Gri", ".", "616700000240", 2000, 1000],
    ]),
  );
  const r = yol(t, []);
  assert.deepEqual(
    r.girdi!.satirlar.map(([n]) => n),
    [2],
    "okunan değeri aynı üç satır tek satıra iner",
  );
  assert.deepEqual(kodlar(r.plan), [], "dosyada_cift yok");
  const a = ekle(r.plan, 2);
  assert.equal(a.ad, "Deneme Oval Hali");
  assert.equal(a.sku, "1KHALI0003100");
  assert.deepEqual(r.girdi!.notlar.find((n) => n.kod === "dokum_yinelenen")?.param, { sayi: 2 });
});

test("yinelenen: aynı barkod yalnız fiyatta ayrışıyor ve tarihler farklı: en yeni fatura alınır, satıra uyarı (eski ve yeni tutar, tarihler)", async () => {
  const govde = "616700000110";
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KSAAT0001", "Deneme Saat", "200", "Siyah", ".", govde, 3000, 1500],
      [gun(9, 23), "1KSAAT0001", "Deneme Saat", "200", "Siyah", ".", govde, 3200, 1600],
      [gun(4, 14), "1KSAAT0001", "Deneme Saat", "200", "Siyah", ".", govde, 3000, 1500],
    ]),
  );
  const r = yol(t, []);
  assert.deepEqual(
    r.girdi!.satirlar.map(([n]) => n),
    [3],
    "en yeni faturanın satırı",
  );
  assert.equal(ekle(r.plan, 3).fiyat, 1600_00);
  assert.equal(ekle(r.plan, 3).listeFiyati, 3200_00);
  assert.deepEqual(kodlar(r.plan), ["dokum_eski_fatura"], "bir uyarı (birebir aynı iki eski satır önce birleşti)");
  assert.equal(r.plan.sayilar.uyarili, 1);
  assert.equal(r.plan.sayilar.uyariKodlari.dokum_eski_fatura, 1);
  const u = r.plan.sorunlar[0];
  assert.equal(u.satir, 3);
  assert.equal(u.sutun, "fiyat");
  assert.equal(ICE_SORUNLARI.dokum_eski_fatura.seviye, "uyari");
  assert.equal(
    iceSorunMetni(u, "en", "KE").replace(/\s/g, " "),
    "The price differs between invoices: the newest invoice (23/09/2026) was used, price 1,600 KES, list price 3,200 KES; the 14/04/2026 invoice on row 2 had 1,500 KES, list price 3,000 KES",
  );
  assert.match(iceSorunMetni(u, "tr", "KE"), /^Fiyat faturadan faturaya farklı: en yeni faturanın \(23\.09\.2026\) fiyatı /);
  assert.equal(r.girdi!.notlar.find((n) => n.kod === "dokum_yinelenen")?.param?.sayi, 1, "birebir aynı satır notta; fiyat seçimi uyarıda");
});

test("yinelenen: aynı tutar bir satırda sayı, öbüründe metin olsa da satırlar birleşir; okunamayan ve gerçekten farklı tutar birleşmez", async () => {
  /** Aynı ürünün iki satırı: ETİKET ve KASA verilen yazımlarıyla */
  const iki = async (a: [number | string, number | string], b: [number | string, number | string], tarih: Date, sube?: typeof TR) => {
    const satir = (g: Date, [etiket, kasa]: [number | string, number | string]) => [g, "1KVAZO0009", "Deneme Vazo", "300", "Yesil", ".", "616700000141", etiket, kasa] as unknown as DokumSatiri;
    const r = yol(await tablo(await dokumKitabi([satir(gun(3, 11), a), satir(tarih, b)], { formul: false })), [], sube ? { sube } : {});
    return [r.plan.sayilar.yeni, r.plan.sayilar.hatali, kodlar(r.plan), r.girdi.notlar.find((n) => n.kod === "dokum_yinelenen")?.param?.sayi ?? 0];
  };
  const bir = [1, 0, [], 1];
  for (const metin of ["1,250.00", "1250", "1.250", "KES 1,250"]) {
    assert.deepEqual(await iki([1990, 1250], [1990, metin], gun(4, 14)), bir, `${metin}: ayrı tarih, uyarı yok`);
    assert.deepEqual(await iki([1990, 1250], [1990, metin], gun(3, 11)), bir, `${metin}: aynı tarih, satırlar uygulanır`);
  }
  assert.deepEqual(await iki(["1,990.00", "1,250"], [1990, 1250], gun(3, 11)), bir, "liste fiyatı da");
  assert.deepEqual(await iki([1990, 1250.5], [1990, "1.250,50"], gun(3, 11), TR), bir, "kuruşlu tutar");
  // Farklı tutar bugünkü gibi: ayrı tarihte en yeni fatura, aynı tarihte tekrar eden satır
  assert.deepEqual(await iki([1990, 1250], [1990, "1,260"], gun(4, 14)), [1, 0, ["dokum_eski_fatura"], 0]);
  assert.deepEqual((await iki([1990, 1250], [1990, "1,260"], gun(3, 11))).slice(0, 2), [0, 2]);
  // Okunamayan tutar yazısıyla karşılaştırılır
  assert.deepEqual((await iki([1990, "bin"], [1990, "bin"], gun(4, 14)))[3], 1);
  assert.deepEqual((await iki([1990, "bin"], [1990, 1250], gun(4, 14)))[3], 0);
});

test("yinelenen: aynı tarihli fiyat farkı ve fiyat dışı fark seçilmez, iki satır da bugünkü kuralla hatalı", async () => {
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KVAZO0001", "Deneme Vazo", "300", "Yesil", ".", "616700000127", 1000, 500],
      [gun(3, 11), "1KVAZO0001", "Deneme Vazo", "300", "Yesil", ".", "616700000127", 1200, 600],
      [gun(3, 11), "1KVAZO0002", "Deneme Vazo B", "300", "Yesil", ".", "616700000134", 1000, 500],
      [gun(9, 23), "1KVAZO0002", "Deneme Vazo B yeni ad", "300", "Yesil", ".", "616700000134", 1000, 500],
    ]),
  );
  const r = yol(t, []);
  assert.deepEqual(
    r.girdi!.satirlar.map(([n]) => n),
    [2, 3, 4, 5],
  );
  for (const n of [2, 3, 4, 5]) assert.ok(kodlar(r.plan, n).includes("dosyada_cift"), `${n}. satır dosyada çift`);
  assert.equal(r.plan.islemler.length, 0);
});

test("dokumTarihi: tarih hücresi ve yaygın yazımlar; okunamayan null", () => {
  assert.equal(dokumTarihi({ d: "2026-03-11" }), "2026-03-11");
  assert.equal(dokumTarihi("11.03.2026"), "2026-03-11");
  assert.equal(dokumTarihi("23/9/2026"), "2026-09-23");
  assert.equal(dokumTarihi("2026-09-23"), "2026-09-23");
  assert.equal(dokumTarihi({ n: 46160 }), null);
  assert.equal(dokumTarihi("dün"), null);
  assert.equal(dokumTarihi(null), null);
});

// ---------------------------------------------------------------- Kategori

test("kategori: önek tablosu iki seviyeli, iki dilli, önekler tekil; her yol katalog şemasından geçer; İngilizcede Türkçe harf yok", () => {
  const gorulen = new Set<string>();
  let sayi = 0;
  for (const k of MC.kategoriler) {
    for (const a of k.alt) {
      for (const o of a.onekler) {
        assert.ok(!gorulen.has(o), `${o} tek alt kategoride`);
        assert.match(o, MC.onek, `${o} önek biçiminde`);
        assert.equal(MC.onek.exec(o)![1], o, `${o} önekin tamamı`);
        gorulen.add(o);
        sayi++;
      }
      for (const dil of ["tr", "en"]) {
        const yol = dokumKategorisi(MC, `${a.onekler[0]}0001`, dil)!;
        assert.equal(yol.split(" > ").length, 2, "iki seviye");
        const r = URUN_ALANLARI.kategoriYolu.safeParse(yol);
        assert.ok(r.success && r.data === yol, `${yol} şemadan değişmeden geçer`);
      }
      assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(`${k.en}${a.en}`), `${a.en} İngilizcede Türkçe harf yok`);
    }
  }
  assert.ok(sayi >= 100, `gerçek dökümün 113 önekinin büyük çoğunluğu tabloda (${sayi})`);
  assert.equal(dokumKategorisi(MC, "1KHVLU0042", "tr"), "Banyo > Havlu");
  assert.equal(dokumKategorisi(MC, "1khvlu0042", "en"), "Bathroom > Towels", "küçük harfli kod da");
  for (const belirsiz of ["1KRYLS9001", "1KMGRC0001", "1KZZZZ0001", "ABC", ""]) {
    assert.equal(dokumKategorisi(MC, belirsiz, "tr"), null, `${belirsiz} kategorisiz`);
    assert.equal(dokumKategorisi(MC, belirsiz, "tr", "Örnek Ürün"), null, `${belirsiz} adla da kategorisiz`);
  }
});

test("kategori: karışık önek ürünün adıyla ayrılır (Türkçe harfe duyarsız); adı tutmayan önekin kendi kategorisine ya da kategorisiz", () => {
  const MC = TEDARIKCI_BICIMLERI.find((b) => b.kod === "madame-coco")!;
  const durumlar: [string, string | null, string | null, string | null][] = [
    // [grup kodu, ürün adı, tr, en]
    ["1KKASE0001", "Örnek Kase 12 cm", "Sofra > Kase", "Tableware > Bowls"],
    ["1KKASE0002", null, "Sofra > Kase", "Tableware > Bowls"],
    ["1KKASE0003", "Örnek Mini Tabak", "Sofra > Tabak", "Tableware > Plates"],
    ["1KKASE0004", "ÖRNEK CAM FIRIN TEPSİSİ", "Mutfak > Fırın kabı", "Kitchen > Bakeware"],
    ["1KKASE0005", "Örnek Sufle Kabı", "Mutfak > Fırın kabı", "Kitchen > Bakeware"],
    ["1KMGRC0001", "Örnek Sıvı Sabunluk", "Banyo > Banyo aksesuarı", "Bathroom > Bath accessories"],
    ["1KMGRC0002", "Örnek Sos ŞİŞESİ 400ml", "Sofra > Sürahi, şişe ve karaf", "Tableware > Jugs, bottles and carafes"],
    ["1KMGRC0003", "Örnek Peçete Halkası", null, null],
    ["1KSUPL0001", "Örnek Supla", "Ev tekstili > Amerikan servis", "Home textiles > Placemats"],
    ["1KBNYO0001", "Örnek 2'li Banyo Seti", "Banyo > Banyo aksesuarı", "Bathroom > Bath accessories"],
    ["1KMSRP0001", "Örnek Maşrapa", "Banyo > Banyo aksesuarı", "Bathroom > Bath accessories"],
    ["1KALTA0001", "Örnek Şap Taşı", "Koku ve bakım > Kişisel bakım", "Fragrance and care > Personal care"],
    // Adla kural yalnız kendi önekinde: başka önekte adında "tabak" geçen ürün önekinin kategorisinde kalır
    ["1KHVLU0001", "Tabak desenli havlu", "Banyo > Havlu", "Bathroom > Towels"],
  ];
  for (const [kod, ad, tr, en] of durumlar) {
    assert.equal(dokumKategorisi(MC, kod, "tr", ad), tr, `${kod} ${ad ?? "(adsız)"} tr`);
    assert.equal(dokumKategorisi(MC, kod, "en", ad), en, `${kod} ${ad ?? "(adsız)"} en`);
  }
  // Adla kuralı olan her önek tabloda tanımlı önek biçiminde; kuralların sözcükleri boş değil
  for (const k of MC.kategoriler) {
    for (const a of k.alt) {
      for (const x of a.adla ?? []) {
        assert.equal(MC.onek.exec(x.onek)?.[1], x.onek, `${x.onek} önek biçiminde`);
        assert.ok(x.adlar.length && x.adlar.every((w) => w.trim()), `${x.onek} sözcükleri dolu`);
      }
    }
  }
});

test("kategori: yalnız YENİ ürüne yazılır; var olan ürünün (elle düzeltilmiş) kategorisi değişmez; tabloda olmayan önek kategorisiz", async () => {
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KHVLU0001", "Deneme Havlu", "015", "Krem", ".", "616700000141", 600, 300],
      [gun(3, 11), "1KHVLU0002", "Deneme Havlu 2", "015", "Krem", ".", "616700000158", 600, 300],
      [gun(3, 11), "1KRYLS9001", "Deneme Royal", "015", "Krem", ".", "616700000165", 600, 300],
    ]),
  );
  const var_ = urun({ id: 7, barkod: ean("616700000141"), sku: "1KHVLU0001015.", ad: "Deneme Havlu", grupKodu: "1KHVLU0001", kategoriYolu: "Elle > Duzeltildi", fiyat: 250_00, listeFiyati: 600_00, nitelikler: [{ name: "Colour", value: "Krem" }] });
  const r = yol(t, [var_]);
  const g = r.plan.islemler.find((i) => i.satir === 2);
  assert.ok(g && g.tur === "guncelle", "var olan ürün güncellenir");
  assert.deepEqual(Object.keys(g.sonra), ["fiyat"], "yalnız fiyat değişir, kategori değil");
  assert.equal(ekle(r.plan, 3).kategoriYolu, "Bathroom > Towels");
  assert.equal(ekle(r.plan, 4).kategoriYolu, null, "tabloda olmayan önek kategorisiz");
  const not = r.girdi!.notlar.find((n) => n.kod === "dokum_kategori");
  assert.deepEqual(not?.param, { bulunan: 2, bulunmayan: 1 });
  // Uygulanmış sayılan katalogla aynı dosya: 0 işlem (kategoriyi elle değiştirmek de sonucu değiştirmez)
  const uygulanmis: KatalogSatiri[] = [
    { ...var_, fiyat: 300_00 },
    ...r.plan.islemler.filter((i) => i.tur === "ekle").map((i, j) => ({ ...urun({ id: 100 + j }), ...(i.tur === "ekle" ? i.sonra : {}), alisMaliyeti: null })),
  ];
  uygulanmis[1] = { ...uygulanmis[1], kategoriYolu: "Elle > Degisti" };
  const ikinci = yol(t, uygulanmis);
  assert.equal(ikinci.plan.islemler.length, 0, "aynı dosya ikinci kez 0 işlem");
  assert.equal(ikinci.plan.sayilar.degismeyen, 3);
});

test("eşleme: ETİKET KASA'ya eşitse var olan ürünün eski liste fiyatı silinir (boş hücre gibi yerinde kalmaz)", async () => {
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KKUPA0011", "Deneme Kupa A", "001", "Beyaz", ".", "616700000219", 1500, 1500],
      [gun(3, 11), "1KKUPA0012", "Deneme Kupa B", "001", "Beyaz", ".", "616700000226", 800, 800],
      [gun(3, 11), "1KKUPA0013", "Deneme Kupa C", "001", "Beyaz", ".", "616700000233", 450, 450],
    ]),
  );
  const d = dokumGirdisi(t, { dil: "en", currency: "KES" });
  assert.ok(d && !("hata" in d), "döküm");
  assert.deepEqual(
    d.girdi.satirlar.map(([, h]) => h.at(-1)),
    ["-", "-", "-"],
    "eşit ETİKET temizleme işareti olur",
  );
  const ortak = { grupKodu: null, nitelikler: [{ name: "Colour", value: "Beyaz" }] };
  const katalog = [
    urun({ id: 1, barkod: ean("616700000219"), sku: "1KKUPA0011001.", ad: "Deneme Kupa A", ...ortak, grupKodu: "1KKUPA0011", fiyat: 500_00, listeFiyati: 1000_00 }),
    urun({ id: 2, barkod: ean("616700000226"), sku: "1KKUPA0012001.", ad: "Deneme Kupa B", ...ortak, grupKodu: "1KKUPA0012", fiyat: 500_00, listeFiyati: 1000_00 }),
    urun({ id: 3, barkod: ean("616700000233"), sku: "1KKUPA0013001.", ad: "Deneme Kupa C", ...ortak, grupKodu: "1KKUPA0013", fiyat: 450_00, listeFiyati: null }),
  ];
  const r = yol(t, katalog);
  assert.deepEqual(
    kodlar(r.plan).filter((k) => ICE_SORUNLARI[k].seviye === "hata"),
    [],
    "liste fiyatı satış fiyatından küçük hatası yok (fiyat sıçraması yalnız uyarı)",
  );
  const g = (satir: number) => {
    const i = r.plan.islemler.find((x) => x.satir === satir);
    assert.ok(i && i.tur === "guncelle", `${satir}. satır güncellenir`);
    return i.sonra;
  };
  assert.deepEqual(g(2), { fiyat: 1500_00, listeFiyati: null }, "fiyat yükselir, eski liste fiyatı silinir");
  assert.deepEqual(g(3), { fiyat: 800_00, listeFiyati: null }, "var olmayan indirim kalmaz");
  assert.ok(!r.plan.islemler.some((x) => x.satir === 4), "liste fiyatı olmayan üründe değişiklik yok");
  // Uygulanmış katalogla ikinci yükleme: 0 işlem
  const uygulanmis = katalog.map((k, i) => ({ ...k, ...(i === 0 ? { fiyat: 1500_00, listeFiyati: null } : i === 1 ? { fiyat: 800_00, listeFiyati: null } : {}) }));
  const ikinci = yol(t, uygulanmis);
  assert.equal(ikinci.plan.islemler.length, 0, "aynı dosya ikinci kez 0 işlem");
  assert.equal(ikinci.plan.sayilar.degismeyen, 3);
  // Şablon dosyasındaki karşılığıyla aynı sonuç (Price 1500, List price "-")
  const sablon = await tablo(
    await basitKitap(["Barcode", "Price (KES)", "List price (KES)"], [[ean("616700000219"), 1500, "-"]]),
  );
  const s = yol(sablon, katalog);
  const sg = s.plan.islemler.find((x) => x.satir === 2);
  assert.ok(sg && sg.tur === "guncelle");
  assert.deepEqual(sg.sonra, g(2));
});

// ---------------------------------------------------------------- Notlar ve dosya

test("not: biçimin tanındığını ve neyi nereden okuduğunu iki dilde söyler; tanınmayan fazladan sütun listelenir, Error ve Row sessiz", async () => {
  const t = await tablo(
    await dokumKitabi([[gun(3, 11), "1KKUPA0001", "Deneme Kupa", "001", "Beyaz", ".", "616700000172", 400, 200]], {
      basliklar: [...BASLIKLAR.slice(0, 12)],
    }),
  );
  const fazla: OkunanTablo = { ...t, basliklar: [...t.basliklar, "Notlar", "Error", "Row"], satirlar: t.satirlar.map(([n, h]) => [n, [...h, "x", "y", 3 as never]]) };
  const d = dokumGirdisi(fazla, { dil: "en", currency: "KES" });
  assert.ok(d && !("hata" in d), "döküm");
  const kodlar = d.girdi.notlar.map((n) => n.kod);
  assert.deepEqual(kodlar, ["formul_sonucu", "dokum_tanindi", "dokum_kategori", "yok_sayilan_sutunlar"]);
  assert.deepEqual(d.girdi.notlar.at(-1)!.param, { adlar: "Notlar" });
  const tanindi = d.girdi.notlar.find((n) => n.kod === "dokum_tanindi")!;
  const en = iceSorunMetni(tanindi, "en", "KE");
  assert.match(en, /^The file was recognised as a Madame Coco product list: name from Madde Aciklamasi, group code from Madde Kodu/);
  assert.match(en, /becomes the "Colour" attribute and Beden the "Size" attribute/);
  assert.match(en, /selling price from KASA, list price from ETIKET \(in KES;/);
  assert.match(en, /invoice date, invoice number, customer and colour code columns are not read/);
  assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(en), "İngilizcede Türkçe harf yok");
  const tr = iceSorunMetni(iceSorun("dokum_tanindi", { param: { bicim: "madame-coco", ad: "Madame Coco", renk: "Renk", beden: "Beden", para: "TRY" } }), "tr", "TR");
  assert.match(tr, /^Dosya Madame Coco ürün dökümü olarak tanındı: ad Madde Açıklaması'ndan/);
  assert.match(tr, /satış fiyatı KASA'dan, liste fiyatı ETİKET'ten \(TRY;/);
  assert.match(tr, /Fatura Tarihi, E-Fatura Seri Numarası, Müşteri Firma Adı ve Renk Kodu okunmaz/);
  assert.match(iceSorunMetni(d.girdi.notlar.find((n) => n.kod === "dokum_kategori")!, "tr", "KE"), /yalnız yeni ürüne yazılır, var olan ürünün kategorisi değişmez: 1 satırda bulundu, 0 satır kategorisiz$/);
});

test("dosya: aynı role iki sütun dosya hatası; yalnız boş satırlar veri_yok; CSV dökümü de tanınır", async () => {
  const t = await tablo(await dokumKitabi([[gun(3, 11), "1KKUPA0001", "Deneme Kupa", "001", "Beyaz", ".", "616700000189", 400, 200]]));
  const cift = dokumGirdisi({ ...t, basliklar: [...t.basliklar, "Barkod"], satirlar: t.satirlar.map(([n, h]) => [n, [...h, null]]) }, { dil: "en", currency: "KES" });
  assert.ok(cift && "hata" in cift && cift.hata.kod === "cift_sutun", "iki barkod sütunu");
  // Para sütununun ayracı şablondaki kuralla: başka paranın işareti dosya hatası, şubenin işareti geçer
  const ayracli = (etiket: string, kasa: string) => ({ ...t, basliklar: t.basliklar.map((b) => (b === "ETİKET" ? etiket : b === "KASA" ? kasa : b)) });
  const tl = dokumGirdisi(ayracli("ETİKET (TL)", "KASA (TL)"), { dil: "en", currency: "KES" });
  assert.ok(tl && "hata" in tl, "KES şubesinde TL ayracı");
  assert.equal(tl.hata.kod, "para_birimi_sutun");
  assert.deepEqual(tl.hata.param, { sutun: "ETİKET (TL)", birim: "TL", beklenen: "KES" });
  const yalnizKasa = dokumGirdisi(ayracli("ETİKET", "KASA (USD)"), { dil: "en", currency: "KES" });
  assert.ok(yalnizKasa && "hata" in yalnizKasa && yalnizKasa.hata.kod === "para_birimi_sutun", "tek para sütunu da");
  for (const [ayrac, currency] of [
    ["KES", "KES"],
    ["Ksh", "KES"],
    ["TL", "TRY"],
  ] as const) {
    const d = dokumGirdisi(ayracli(`ETİKET (${ayrac})`, `KASA (${ayrac})`), { dil: "en", currency });
    assert.ok(d && !("hata" in d), `${currency} şubesinde ${ayrac} ayracı geçer`);
  }
  const bos = dokumGirdisi({ ...t, satirlar: [[2, t.basliklar.map(() => null)]] }, { dil: "en", currency: "KES" });
  assert.ok(bos && "hata" in bos && bos.hata.kod === "veri_yok");
  // CSV (";" ayıraçlı, tarih metin): aynı ürün
  const { csvCoz, metinCoz } = await import("../src/lib/perakende/ice-aktarma-dosya");
  const { baslikPuani } = await import("../src/lib/perakende/ice-aktarma");
  const csv = [
    BASLIKLAR.map((b) => `"${b}"`).join(";"),
    `11.03.2026;FAT-1;Deneme;1KKUPA0001;Deneme Kupa;001;Beyaz;.;1KKUPA0001001.;${ean("616700000189")};400;200`,
  ].join("\r\n");
  const c = csvCoz(metinCoz(new TextEncoder().encode(csv)).metin, (b) => baslikPuani(b, "KES", "KE"));
  assert.ok(!("hata" in c), "CSV okunur");
  const r = yol(c, []);
  assert.equal(r.girdi!.dokum, "madame-coco");
  assert.equal(ekle(r.plan, 2).fiyat, 200_00);
  assert.equal(ekle(r.plan, 2).sku, "1KKUPA0001001");
});

test("hatalı satır dosyası: dökümün özgün başlıklarıyla iner, düzeltilip yüklenince yine döküm olarak tanınır; tam rapor yazılır", async () => {
  const t = await tablo(
    await dokumKitabi([
      [gun(3, 11), "1KTABA0001", "Deneme Tabak", "106", "Mavi", ".", "616700000196", 1000, 500],
      [gun(3, 11), "1KTABA0002", "Deneme Tabak 2", "106", "Standart", ".", "616700000202", 300, 400],
    ]),
  );
  const r = yol(t, []);
  const hatali = new Set(r.plan.sorunlar.filter((x) => x.seviye === "hata").map((x) => x.satir!));
  assert.deepEqual([...hatali], [3]);
  const rapor: IceRapor = {
    sayfa: "Sayfa1",
    sutunlar: r.girdi!.sutunlar,
    basliklar: r.girdi!.basliklar,
    dosyaNotlari: r.girdi!.notlar,
    sorunlar: r.plan.sorunlar,
    hataliSatirlar: r.girdi!.satirlar.filter(([n]) => hatali.has(n)).map(([n, h]) => [n, h.map(hucreMetni)] as [number, string[]]),
    degisiklikler: [],
  };
  const hb = await kitapBaytlari(hataliSatirKitabi(rapor, { dil: "en", country: "KE", maliyet: true }));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(hb) as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Products")!;
  assert.deepEqual((ws.getRow(1).values as unknown[]).slice(1), ["Error", "Row", "BARKOD", "SKU", "Madde\nKodu", "Madde\nAçıklaması", "Renk\nAçıklaması", "Beden", "KASA", "ETİKET"]);
  assert.equal(ws.getCell("I2").value, "400");
  ws.getCell("I2").value = "250"; // kullanıcı KASA'yı düzeltir
  const duzeltilmis = await tablo(new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer));
  const ikinci = yol(duzeltilmis, []);
  assert.equal(ikinci.girdi!.dokum, "madame-coco", "düzeltilmiş dosya yine döküm");
  assert.deepEqual(kodlar(ikinci.plan), []);
  const a = ekle(ikinci.plan, 2);
  assert.equal(a.fiyat, 250_00);
  assert.equal(a.listeFiyati, 300_00);
  assert.deepEqual(a.nitelikler, [], '"Standart" renk hücresi dosyada boş iner, nitelik yazılmaz');
  assert.equal(a.kategoriYolu, "Tableware > Plates", "kategori yeniden önekten");
  assert.ok(!ikinci.girdi!.notlar.some((n) => n.kod === "yok_sayilan_sutunlar"), "Error ve Row sessiz");
  // Tam rapor dökümün uyarısını ve notunu iki dilde yazar
  const rb = raporKitabi({ ...rapor, sorunlar: [...rapor.sorunlar, iceSorun("dokum_eski_fatura", { satir: 2, sutun: "fiyat", param: { eskiTarih: "2026-03-11", yeniTarih: "2026-09-23", eskiFiyat: 100, yeniFiyat: 200, para: "KES", eskiSatir: 9 } })] }, r.plan.sayilar, { dil: "tr", country: "KE", currency: "KES", maliyet: true });
  const uy = rb.getWorksheet("Uyarılar")!;
  assert.match(String(uy.getCell("D2").value), /liste fiyatı \(boş\) alındı/, "boş liste fiyatı (boş) yazılır");
});

test("önizleme = uygulama: dökümün planı aynı girdiden yeniden kurulunca aynı öz (karma); taslak JSON'dan geri gelir", async () => {
  const satirlar: DokumSatiri[] = [];
  for (let i = 0; i < 300; i++) {
    const g = `6167${String(10000000 + i).padStart(8, "0")}`;
    const s: DokumSatiri = [gun(5 + (i % 3), 2), `1K${["HVLU", "TABA", "HALI", "ZZZZ"][i % 4]}${String(i).padStart(4, "0")}`, `Deneme ${i}`, "001", i % 5 ? "Krem" : "Standart", i % 7 ? "." : "M", g, 1000 + i * 2, 500 + i];
    satirlar.push(s);
    if (i % 3 === 0) satirlar.push([gun(9, 23), ...s.slice(1)] as DokumSatiri);
  }
  const t = await tablo(await dokumKitabi(satirlar));
  const ilk = yol(t, []);
  assert.equal(ilk.plan.sayilar.yeni, 300);
  assert.equal(ilk.girdi!.notlar.find((n) => n.kod === "dokum_yinelenen")?.param?.sayi, 100);
  const saklanan = JSON.parse(JSON.stringify(ilk.girdi)) as IceGirdi;
  const satirlar2 = girdiOku(saklanan, girdiSutunlari(saklanan.sutunlar, "KE"), { ...KE });
  const ikinci = planKur({ satirlar: satirlar2, katalog: [], geriArsivlenen: new Set(), sube: { ...KE, vergiVarsayilani: null }, maliyet: true });
  assert.equal(planOzu(ikinci), planOzu(ilk.plan));
});

// ---------------------------------------------------------------- Metin, ekran ve saflık

test("metin: dökümün sorun kodları iki dilde; ekranın satırı tanınan tedarikçiyi adıyla söyler", () => {
  for (const k of ["dokum_tanindi", "dokum_yinelenen", "dokum_kategori", "dokum_eski_fatura"] as const) {
    assert.ok(iceAktarmaMetinleri("tr").sorun[k] && iceAktarmaMetinleri("en").sorun[k], k);
  }
  assert.equal(iceAktarmaMetinleri("en").tedarikciDokumleri("Madame Coco"), "A Madame Coco product list (barcode list) can also be uploaded as it is: its columns are recognised");
  assert.equal(iceAktarmaMetinleri("tr").tedarikciDokumleri("Madame Coco"), "Madame Coco ürün dökümü (barkod listesi) de olduğu gibi yüklenebilir: sütunları tanınır");
  const ekran = read("src/components/magaza/ice-aktarma.tsx");
  assert.match(ekran, /data-ice-tedarikci=""/, "ekranda tanınan tedarikçi satırı");
  assert.match(ekran, /tedarikciDokumleri\(TEDARIKCI_BICIMLERI\.map/);
});

test("saflık: döküm dosyası sunucuya, veritabanına ve tablo adlarına bağlı değil; kafeyi anmaz", () => {
  const kaynak = read("src/lib/perakende/ice-aktarma-dokum.ts");
  assert.ok(!/server-only|@\/server\/|drizzle-orm|exceljs/.test(kaynak), "saf");
  assert.ok(!/perakende_urunler|perakendeUrunler|perakende_ice_aktarma|tuzla|marina/i.test(kaynak), "tablo ve kafe adı yok");
  // Gerçek dökümün müşteri adı, fatura numarası ve fiyatı depoya girmez: kaynakta yalnız sütun adları ve önekler var
  assert.ok(!/\b(LTD|LİMİTED|ŞİRKETİ|[A-Z]{3}20\d{11})\b/i.test(kaynak), "müşteri ve fatura numarası yok");
});
