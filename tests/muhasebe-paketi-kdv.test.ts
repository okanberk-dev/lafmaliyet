// Muhasebeci paketinde faturanın KDV'si (EX1 PR 5; docs/MUHASEBE-PAKETI.md › Faturaların KDV'si): paket ve çalışma
// kitabının Faturalar sekmesi faturanın KDV'sini tek fonksiyondan alır (src/lib/kdv.ts roundedPurchaseVat). Kural:
// faturada yazan KDV toplamı (Paraşüt'ün `vat`'ı) artıysa ve net tutarın %20'sini (+1 ₺) aşmıyorsa o; 0, boş ya da bu
// sınırı aşıyorsa ödenecek − net. İadede (eksi `vat`) yazan KDV kullanılmaz: her zaman ödenecek − net. Önceden paket ham `invoices.vat`'ı yazıyordu: içe aktarılmış ve tutarı panelde
// değişmiş faturada 0 çıkıyordu. Veritabanı yok.
// Çalıştırma: npx tsx --test tests/muhasebe-paketi-kdv.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { amountsChanged } from "../src/app/panel/faturalar/rules";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset, Invoice } from "../src/lib/calc/types";
import { purchaseVat, roundedPurchaseVat, roundedPurchaseWithheld } from "../src/lib/kdv";
import { buildPackageWorkbook, INVOICE_VAT_NOTE, packageSummary, type PackageData, type PackageInvoice } from "../src/lib/muhasebe/paket";
import { datasetFromSeed, investmentSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
const NOW = new Date("2026-12-01T09:00:00Z");
const AY = "2026-10";
const kurus = (v: number) => Math.round(v * 100) + 0;

/** Sınanan faturalar (hepsi Ekim 2026): her biri kuralın bir dalı */
let nextId = 90_000;
const fatura = (no: string, x: Pick<Invoice, "amount" | "discount" | "payable"> & Partial<Invoice>): Invoice => ({
  id: nextId++,
  date: `${AY}-15`,
  supplier: `Deneme ${no}`,
  description: null,
  invoiceNo: no,
  category: "Yazılım & POS",
  unpaid: false,
  note: null,
  ...x,
});
const ORNEKLER = {
  /** Elle girilmiş, KDV alanı boş */
  elle: fatura("ELLE-0", { amount: 1_000, discount: 50, payable: 1_045, vat: 0, source: "manual" }),
  /** İçe aktarılmış (vat sütunu yok) */
  aktarilmis: fatura("AKTARILMIS", { amount: 10_080, discount: 0, payable: 12_096, source: "excel" }),
  /** Paraşüt'ün KDV'si dolu, ödenecek − net ile aynı: değişmez */
  parasut: fatura("PARASUT", { amount: 2_000, discount: 0, payable: 2_400, vat: 400, source: "parasut", externalId: "1" }),
  /** Tevkifatlı: yazılı KDV 200, ödenecek − net 100; esas yazılı KDV */
  tevkifat: fatura("TEVKIFAT", { amount: 1_000, discount: 0, payable: 1_100, vat: 200, source: "parasut", externalId: "2" }),
  /** ÖİV'li: ödenecek KDV'den fazlasını taşır; esas yazılı KDV */
  oiv: fatura("OIV", { amount: 1_000, discount: 0, payable: 1_275, vat: 200, source: "parasut", externalId: "3" }),
  /** Saçma büyük KDV (tutarı sonradan düşürülmüş eski kayıt): net tutar onu taşıyamaz, ödenecek − net */
  sacma: fatura("SACMA", { amount: 15_000, discount: 0, payable: 17_100, vat: 6_000, source: "excel" }),
  /** İade (eksi) */
  iade: fatura("IADE", { amount: -2_000, discount: -100, payable: -2_090, vat: -190, source: "parasut", externalId: "4" }),
  /** Kuruş altı: ödenecek − net 18,337, kuruşa yuvarlanır */
  kurus: fatura("KURUS", { amount: 100, discount: 0, payable: 118.337, vat: 0, source: "manual" }),
} satisfies Record<string, Invoice>;

/** Tutarı panelde değişmiş, Paraşüt bağı kopmuş kayıt: saveInvoice'un bağsız dalı vat'ı 0 yazar */
function tutariDegismis(): Invoice {
  const eski = fatura("DEGISMIS", { amount: 10_000, discount: 0, payable: 12_000, vat: 2_000, source: "excel" });
  const yeni = { ...eski, payable: 11_800 };
  return { ...yeni, vat: amountsChanged(eski, yeni) ? 0 : eski.vat };
}

test("kural: yazılı KDV doluysa ve tutar taşıyorsa o; 0, boş ya da saçmaysa ödenecek − net; kuruşa yuvarlı", () => {
  const o = ORNEKLER;
  assert.equal(roundedPurchaseVat(o.elle), 95, "elle girilmiş, vat 0: ödenecek − (tutar − iskonto)");
  assert.equal(roundedPurchaseVat(o.aktarilmis), 2_016, "içe aktarılmış, vat yok: ödenecek − net");
  assert.equal(roundedPurchaseVat(o.parasut), 400, "Paraşüt'ün KDV'si dolu: aynen (bugünkü paketle aynı)");
  assert.equal(roundedPurchaseVat(o.tevkifat), 200, "tevkifatlı: yazılı KDV toplamı (ödenecek − net 100 değil)");
  assert.equal(roundedPurchaseVat(o.oiv), 200, "ÖİV'li: yazılı KDV (ödenecek − net 275 değil)");
  assert.equal(roundedPurchaseVat(o.sacma), 2_100, "net tutarın %20'sini aşan vat yok sayılır");
  assert.equal(roundedPurchaseVat(o.iade), -190, "iade eksi (ödenecek − net; yazan −190 ile burada aynı)");
  assert.equal(roundedPurchaseVat(o.kurus), 18.34, "kuruşa yuvarlı");
  const degismis = tutariDegismis();
  assert.equal(degismis.vat, 0, "tutar değişince vat 0 yazılır");
  assert.equal(roundedPurchaseVat(degismis), 1_800, "tutarı değişmiş: yeni ödenecek − net");
  // Beklenen değer tablosu (elle hesaplanmış): `yazili` paketin PR öncesi yazdığı ham vat. Artı ve tutarın taşıdığı yazılı
  // KDV korunur (Paraşüt, tevkifat, ÖİV); değişen yalnız vat'sız, saçma büyük ve iade satırları.
  const BEKLENEN: Record<keyof typeof ORNEKLER, { yazili: number; kdv: number }> = {
    elle: { yazili: 0, kdv: 95 },
    aktarilmis: { yazili: 0, kdv: 2_016 },
    parasut: { yazili: 400, kdv: 400 },
    tevkifat: { yazili: 200, kdv: 200 },
    oiv: { yazili: 200, kdv: 200 },
    sacma: { yazili: 6_000, kdv: 2_100 },
    iade: { yazili: -190, kdv: -190 },
    kurus: { yazili: 0, kdv: 18.34 },
  };
  for (const [k, b] of Object.entries(BEKLENEN) as [keyof typeof ORNEKLER, { yazili: number; kdv: number }][]) {
    assert.equal(o[k].vat ?? 0, b.yazili, `${k}: örneğin yazılı KDV'si`);
    assert.equal(roundedPurchaseVat(o[k]), b.kdv, `${k}: paketin ve çalışma kitabının KDV'si`);
  }
  for (const k of ["parasut", "tevkifat", "oiv"] as const) assert.equal(BEKLENEN[k].kdv, BEKLENEN[k].yazili, `${k}: yazılı KDV korunur`);
  // Tek kaynak: purchaseVat'ın kuruşa yuvarlanmışı, çalışma kitabının eski round2(purchaseVat) ile aynı formül
  for (const i of [...Object.values(o), degismis]) assert.equal(roundedPurchaseVat(i), Math.round(purchaseVat(i) * 100) / 100, String(i.invoiceNo));
});

test("iade: yazan (eksi) KDV kullanılmaz, ödenecek − net; tevkifatlı ve ÖİV'li iadede yazan KDV'den farklı", () => {
  // Paraşüt'ün tevkifatlı iadesi (item_type refund; gross 1.000, total_vat 200, total_vat_withholding 100, net_total 1.100):
  // billToDraft amount −1.000, vat −200, payable −1.100 eşler. Aynı fatura iade olmasa 200 çıkar (yazan KDV).
  const iadeTevkifat = fatura("IADE-TEVKIFAT", { amount: -1_000, discount: 0, payable: -1_100, vat: -200, source: "parasut", externalId: "5" });
  assert.equal(roundedPurchaseVat(iadeTevkifat), -100, "tevkifatlı iade: ödenecek − net (yazan −200 değil)");
  const satis = { ...iadeTevkifat, amount: 1_000, payable: 1_100, vat: 200 };
  assert.equal(roundedPurchaseVat(satis), 200, "aynı fatura iade olmasa yazan KDV");
  // ÖİV'li iade: yazan KDV −200, ödenecek − net −275
  const iadeOiv = fatura("IADE-OIV", { amount: -1_000, discount: 0, payable: -1_275, vat: -200, source: "parasut", externalId: "6" });
  assert.equal(roundedPurchaseVat(iadeOiv), -275, "ÖİV'li iade: ödenecek − net (yazan −200 değil)");
  // Ana dışa aktarım da aynı rakamı yazar (tek kaynak); paketin Özet notu iadeyi söyler
  const kitap = kitapKdv([iadeTevkifat, iadeOiv]);
  assert.equal(kitap.satir.get("IADE-TEVKIFAT"), -100);
  assert.equal(kitap.satir.get("IADE-OIV"), -275);
  assert.equal(kurus(packageSummary(paket(AY, [iadeTevkifat, iadeOiv])).invoiceVat), kurus(kitap.toplam));
  assert.match(INVOICE_VAT_NOTE, /yoksa ve iadede ödenecek − KDV hariç net tutar/);
});

/** Yükleyicinin (src/server/muhasebe/paket.ts loadPackageData) satırı: tutarlar faturadan, KDV roundedPurchaseVat */
function paketSatiri(i: Invoice): PackageInvoice {
  return {
    date: i.date,
    accountDate: i.date,
    supplier: i.supplier,
    taxNumber: null,
    invoiceNo: i.invoiceNo,
    category: i.category,
    amount: i.amount,
    discount: i.discount,
    vat: roundedPurchaseVat(i),
    payable: i.payable,
    unpaid: i.unpaid,
    branch: "",
    source: "",
    status: null,
  };
}
const paket = (month: string, invoices: Invoice[]): PackageData => ({
  month,
  scope: "Bütün şubeler",
  createdAt: NOW,
  closed: null,
  invoices: invoices.filter((i) => i.date.startsWith(month)).map(paketSatiri),
  expenses: [],
  cash: [],
  vat: [],
  fixed: [],
});

/** Çalışma kitabının Faturalar sekmesi: fatura no → KDV hücresi; TOPLAM'ın KDV'si */
function kitapKdv(invoices: Invoice[]): { satir: Map<string, number>; toplam: number } {
  const ds: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-12", invoices };
  const wb = buildWorkbook(createModel(ds), AY, { investments: data.investments.map(investmentSeed), findings: data.findings, now: NOW });
  const ws = wb.getWorksheet("Faturalar")!;
  const sayi = (c: ExcelJS.Cell) => {
    const v = c.value;
    return typeof v === "number" ? v : v && typeof v === "object" && "result" in v ? Number(v.result) : NaN;
  };
  const satir = new Map<string, number>();
  let toplam = NaN;
  ws.eachRow((row) => {
    const no = row.getCell("no").value;
    if (row.getCell("d").value === "TOPLAM") toplam = sayi(row.getCell("v"));
    else if (typeof no === "string" && row.number > 1) satir.set(no, sayi(row.getCell("v")));
  });
  return { satir, toplam };
}

test("aynı faturalar: paketin KDV sütunu ve Özet'i çalışma kitabının Faturalar KDV'siyle birebir (kuruş)", () => {
  const invoices = [...Object.values(ORNEKLER), tutariDegismis()];
  const kitap = kitapKdv(invoices);
  const p = paket(AY, invoices);
  assert.equal(p.invoices.length, invoices.length);
  for (const line of p.invoices) assert.equal(kurus(line.vat), kurus(kitap.satir.get(line.invoiceNo!)!), `${line.invoiceNo}: satırın KDV'si`);
  const s = packageSummary(p);
  assert.equal(kurus(s.invoiceVat), kurus(kitap.toplam), "Özet'in Faturaların KDV'si = çalışma kitabının TOPLAM KDV'si");
  // 95 + 2.016 + 400 + 200 + 200 + 2.100 − 190 + 18,34 + 1.800 = 6.639,34
  assert.equal(s.invoiceVat, 6_639.34);
});

test("başlangıç verisi (vat'sız 81 içe aktarılmış fatura): ay ay paket KDV'si 0 değil, toplamı çalışma kitabınınkiyle aynı", () => {
  const invoices = datasetFromSeed(data).invoices;
  assert.ok(invoices.every((i) => !i.vat), "başlangıç verisinde vat yok");
  const kitap = kitapKdv(invoices);
  const aylar = [...new Set(invoices.map((i) => i.date.slice(0, 7)))];
  let toplam = 0;
  for (const ay of aylar) {
    const s = packageSummary(paket(ay, invoices));
    assert.ok(s.invoiceVat > 0, `${ay}: paketin KDV'si 0 değil`);
    toplam += kurus(s.invoiceVat);
  }
  assert.equal(toplam, kurus(kitap.toplam), "ayların paket KDV'si toplamı = çalışma kitabının TOPLAM KDV'si");
});

test("paketin dosyası: Faturalar'ın KDV sütunu ve TOPLAM'ı hesaplanan KDV'yi, Özet kuralı yazar", () => {
  const invoices = [ORNEKLER.elle, ORNEKLER.aktarilmis, ORNEKLER.tevkifat];
  const d = paket(AY, invoices);
  const wb = buildPackageWorkbook(d);
  const inv = wb.getWorksheet("Faturalar")!;
  assert.equal(inv.getCell("H3").value, "KDV");
  assert.deepEqual([4, 5, 6].map((r) => inv.getCell(`H${r}`).value), [95, 2_016, 200], "satır satır KDV (vat 0 olan satırlar dahil)");
  assert.equal(inv.getRow(7).getCell(1).value, "TOPLAM");
  assert.equal(inv.getRow(7).getCell(8).value, 2_311, "TOPLAM KDV");
  const ozet: string[] = [];
  wb.getWorksheet("Özet")!.eachRow((r) => r.eachCell((c) => ozet.push(String(c.value ?? ""))));
  const i = ozet.indexOf("Faturaların KDV'si");
  assert.ok(i >= 0);
  assert.deepEqual(ozet.slice(i, i + 3), ["Faturaların KDV'si", "2311", INVOICE_VAT_NOTE]);
  assert.equal(INVOICE_VAT_NOTE, "Faturada yazan KDV toplamı (Paraşüt); yoksa ve iadede ödenecek − KDV hariç net tutar");
});

test("tek kaynak: paketin yükleyicisi ve çalışma kitabının Faturalar sekmesi roundedPurchaseVat kullanır, ham vat yazmaz", () => {
  const yukleyici = read("src/server/muhasebe/paket.ts");
  assert.match(yukleyici, /vat: roundedPurchaseVat\(i\),/, "paketin fatura satırı");
  assert.doesNotMatch(yukleyici, /vat: i\.vat\b/, "ham invoices.vat paketin satırına yazılmaz");
  const kitap = read("src/app/api/export/workbook.ts");
  assert.match(kitap, /result: roundedPurchaseVat\(inv\) \} : roundedPurchaseVat\(inv\),/, "Faturalar satırının KDV hücresi");
  // TOPLAM'ın KDV'si satırların roundedPurchaseVat'ından, ayın kuralıyla toplanır (subtotal → money.ts ayToplam; EX1 PR 11c)
  assert.match(kitap, /v: cell\("v", invoices\.map\(\(i\) => roundedPurchaseVat\(i\)\)\),/, "Faturalar TOPLAM'ının KDV'si");
  assert.doesNotMatch(kitap, /(round2|ayKurus|kurus)\(purchaseVat\(/, "çalışma kitabında ikinci bir yuvarlama yok");
  // Paketin özeti satırlardan toplar (ikinci hesap yok)
  assert.match(read("src/lib/muhasebe/paket.ts"), /invoiceVat: sum\(counted\.map\(\(i\) => i\.vat\)\),/);
});

// ---- Tevkifat sütunu (T21): çalışma kitabının "Tevkifat (KDV-2)" sütunuyla aynı kaynaktan (kdv.ts purchaseWithheld)

/** Çalışma kitabının Faturalar sekmesi: fatura no → Tevkifat hücresi; TOPLAM'ınki */
function kitapTevkifat(invoices: Invoice[]): { satir: Map<string, unknown>; toplam: number } {
  const ds: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-12", invoices };
  const ws = buildWorkbook(createModel(ds), AY, { investments: data.investments.map(investmentSeed), findings: data.findings, now: NOW }).getWorksheet("Faturalar")!;
  const satir = new Map<string, unknown>();
  let toplam = NaN;
  ws.eachRow((row) => {
    const no = row.getCell("no").value;
    const v = row.getCell("w").value;
    if (row.getCell("d").value === "TOPLAM") toplam = Number(v && typeof v === "object" && "result" in v ? v.result : v);
    else if (typeof no === "string" && row.number > 1) satir.set(no, v ?? null);
  });
  return { satir, toplam };
}
const tevkifatli = (i: Invoice): PackageInvoice => ({ ...paketSatiri(i), withheld: roundedPurchaseWithheld(i, false) });
/** Sekmenin bütün hücreleri, istenen sütun dışında (adres → değer ve biçim) */
function hucreler(ws: ExcelJS.Worksheet, haric: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  ws.eachRow((r) => r.eachCell({ includeEmpty: true }, (c) => {
    if (Number(c.col) !== haric) out[c.address] = { v: c.value, f: c.numFmt, s: c.font, d: c.fill };
  }));
  return out;
}

test("tevkifat: paketin sütunu satır satır ve TOPLAM'da çalışma kitabının Tevkifat (KDV-2) sütunuyla aynı; tevkifatsızda boş", () => {
  const ikinci = fatura("TEVKIFAT-2", { amount: 3_333.33, discount: 0, payable: 3_799.99, vat: 666.67, source: "parasut", externalId: "7" });
  const invoices = [...Object.values(ORNEKLER), ikinci];
  const kitap = kitapTevkifat(invoices);
  const inv = buildPackageWorkbook({ ...paket(AY, []), invoices: invoices.map(tevkifatli) }).getWorksheet("Faturalar")!;
  assert.equal(inv.getCell("N3").value, "Tevkifat (KDV-2)", "son sütun: öbür sütunların yeri değişmez");
  invoices.forEach((i, n) => assert.equal(inv.getCell(`N${4 + n}`).value ?? null, kitap.satir.get(i.invoiceNo!), String(i.invoiceNo)));
  assert.equal(kitap.satir.get("TEVKIFAT"), 100, "örnek gerçekten tevkifatlı");
  assert.equal(inv.getCell("N4").value ?? null, null, "tevkifatsız faturada hücre boş, 0 yazmaz");
  const son = 4 + invoices.length;
  assert.equal(inv.getCell(`A${son}`).value, "TOPLAM");
  assert.equal(kurus(Number(inv.getCell(`N${son}`).value)), kurus(kitap.toplam), "TOPLAM");
  assert.match(String(inv.getCell(`N${son}`).numFmt), /₺/, "para biçimi");
});

test("tevkifat: karar bekleyen faturanın tevkifatı listelenir, TOPLAM'a girmez (öbür tutarlar gibi)", () => {
  const bekleyen = { ...tevkifatli(ORNEKLER.tevkifat), held: true };
  const inv = buildPackageWorkbook({ ...paket(AY, []), invoices: [bekleyen, tevkifatli(ORNEKLER.tevkifat)] }).getWorksheet("Faturalar")!;
  assert.deepEqual([4, 5, 6].map((r) => inv.getCell(`N${r}`).value), [100, 100, 100]);
});

test("tevkifat yokken: sütun bomboş, paketin öbür hücreleri ve toplamları aynen", () => {
  const invoices = [ORNEKLER.elle, ORNEKLER.parasut, ORNEKLER.iade];
  const once = buildPackageWorkbook(paket(AY, invoices));
  const sonra = buildPackageWorkbook({ ...paket(AY, []), invoices: invoices.map(tevkifatli) });
  const inv = sonra.getWorksheet("Faturalar")!;
  assert.equal(inv.getCell("N3").value, "Tevkifat (KDV-2)");
  assert.deepEqual([4, 5, 6, 7].map((r) => inv.getCell(`N${r}`).value ?? null), [null, null, null, null], "satırlar ve TOPLAM boş");
  for (const ws of once.worksheets) assert.deepEqual(hucreler(sonra.getWorksheet(ws.name)!, ws.name === "Faturalar" ? 14 : -1), hucreler(ws, ws.name === "Faturalar" ? 14 : -1), ws.name);
  assert.deepEqual([6, 7, 8, 9].map((c) => inv.getRow(7).getCell(c).value), [1_000, -50, 305, 1_355], "tutar, iskonto, KDV ve ödenecek toplamı");
});

test("tevkifatın tek kaynağı: yükleyici ve çalışma kitabı roundedPurchaseWithheld kullanır", () => {
  assert.match(read("src/server/muhasebe/paket.ts"), /withheld: roundedPurchaseWithheld\(i, model\.tekKurusAt\(i\.date\.slice\(0, 7\)\)\),/);
  assert.match(read("src/app/api/export/workbook.ts"), /w: roundedPurchaseWithheld\(inv, tek\),/);
});
