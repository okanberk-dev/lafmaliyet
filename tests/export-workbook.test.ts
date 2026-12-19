// Dışa aktarılan çalışma kitabı (.xlsx): sekmeleri, düzeni ve Eylül 2026 rakamları altın değerlerle aynı mı?
// Beklenen değerler tests/golden.json'dan (düzen sözleşmesi: docs/YEDEK.md § 12).
// Çalıştırma: npm test (ya da npx tsx --test tests/export-workbook.test.ts)

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { createModel } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import { datasetFromSeed, investmentSeed, type SeedData } from "./fixtures/baslangic";
import { altin, kitapDokumu } from "./helpers/para-altin";

import { buildWorkbook, excelDate, fixedRangeInYear, GUIDE_SHEET, investmentDate, pnlYearTotal, sumifsTextCriterion } from "../src/app/api/export/workbook";
import { reportCategories } from "../src/lib/invoice-categories";
import { SEED_CATEGORIES } from "./helpers/fatura-kategorileri";

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const golden = JSON.parse(readFileSync(join(root, "tests/golden.json"), "utf8"));
const NOW = new Date("2026-10-20T10:00:00Z");

/** Başlangıç verisi ve eski tablonun varsayımı: bütün satışa tek KDV oranı (karaoke dahil %10; panelin hizmet ayrımı calc.test.ts'te) */
function dataset(): Dataset {
  const ds = datasetFromSeed(data);
  ds.currentMonth = "2026-10";
  ds.settings = { ...ds.settings, kdvHizmet: ds.settings.kdv };
  return ds;
}
const extras = { investments: data.investments.map(investmentSeed), findings: data.findings, now: NOW };
const model = createModel(dataset());
const wb = buildWorkbook(model, "2026-09", extras);

/** Para tutarı: mutlak 0,005 ₺ (yarım kuruş) ve eski göreli 1e-6 eşiği birlikte (küçük tutarda eski eşik kalır); bağıl eşik 1,3 milyon ₺'lik yıl toplamında 1,3 ₺'yi geçirirdi */
function closePara(actual: unknown, expected: number, label: string) {
  assert.equal(typeof actual, "number", `${label}: sayı yok (${String(actual)})`);
  const diff = Math.abs((actual as number) - expected);
  assert.ok(diff < 0.005 && diff <= 1e-6 * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual} (fark ${diff})`);
}
/** Oran, pay, miktar ve adet: göreli 1e-6 (para olmayan değerler; eşik eskisi gibi) */
function closeGoreli(actual: unknown, expected: number, label: string, tol = 1e-6) {
  assert.equal(typeof actual, "number", `${label}: sayı yok (${String(actual)})`);
  const diff = Math.abs((actual as number) - expected);
  assert.ok(diff <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);
}
/** Hücre değeri; formülse önbellekteki sonuç */
function val(cell: ExcelJS.Cell): unknown {
  // cell.value formülün 0 sonucunu düşürür (ExcelJS); sonuç cell.result'ta
  if (cell.type === ExcelJS.ValueType.Formula) return cell.result;
  return cell.value;
}
/** Bir sütunda metni tam `text` olan, yoksa `text` ile başlayan ilk satır */
function rowOf(ws: ExcelJS.Worksheet, text: string, col = 1): ExcelJS.Row {
  let prefix: ExcelJS.Row | undefined;
  for (let r = 1; r <= ws.rowCount; r++) {
    const v = ws.getRow(r).getCell(col).value;
    if (v === text) return ws.getRow(r);
    if (!prefix && typeof v === "string" && v.startsWith(text)) prefix = ws.getRow(r);
  }
  if (prefix) return prefix;
  assert.fail(`${ws.name}: "${text}" satırı yok`);
}
const sheet = (name: string) => {
  const ws = wb.getWorksheet(name);
  assert.ok(ws, `sekme yok: ${name}`);
  return ws!;
};

test("Sekmeler sözleşmedeki sırada; seçili ay adlarda", () => {
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    [
      "Nasıl Okunur",
      "Özet",
      "Gelir-Gider 2026",
      "Sayım Eylül 2026",
      "Tutarlılık Eylül 2026",
      "Ürün Kârlılık",
      "Reçete Kartları",
      "Satış Eylül 2026",
      "Hammaddeler",
      "Faturalar",
      "Aylık Alımlar",
      "Personel",
      "Sabit Giderler",
      "Ayarlar",
      "Satış Kayıtları",
      "Ay Bilgileri",
      "Gelir-Gider Kayıtları",
      "Sayım Kayıtları",
      "Alım Miktarları",
    ],
  );
  for (const w of wb.worksheets) assert.ok(w.name.length <= 31, `sekme adı 31 karakteri geçemez: ${w.name}`);
  // Dosya Özet'te açılır; yedek sekmeleri gri
  assert.equal(wb.views[0].activeTab, 1);
  assert.equal((sheet("Özet").views[0] as { tabSelected?: boolean }).tabSelected, true);
  for (const n of ["Satış Kayıtları", "Ay Bilgileri", "Gelir-Gider Kayıtları", "Sayım Kayıtları", "Alım Miktarları"]) {
    assert.equal(sheet(n).properties.tabColor?.argb, "FFA1A1AA", `${n} gri sekme`);
  }
  assert.equal(sheet("Özet").properties.tabColor, undefined);
});

test("Nasıl Okunur: her sekmeye bağlantı ve bir satırlık açıklama", () => {
  const ws = sheet(GUIDE_SHEET);
  const links = new Map<string, string>();
  ws.eachRow((r) => {
    const v = r.getCell(1).value as ExcelJS.CellFormulaValue | null;
    if (v && typeof v === "object" && "formula" in v) links.set(String(v.result), String(r.getCell(2).value ?? ""));
  });
  const others = wb.worksheets.map((w) => w.name).filter((n) => n !== GUIDE_SHEET);
  assert.deepEqual([...links.keys()], others);
  for (const [name, purpose] of links) assert.ok(purpose.length > 20, `${name}: açıklama yok`);
  let ozet: ExcelJS.CellFormulaValue | undefined;
  ws.eachRow((r) => {
    const v = r.getCell(1).value as ExcelJS.CellFormulaValue;
    if (v && typeof v === "object" && v.result === "Özet") ozet = v;
  });
  assert.equal(ozet?.formula, `HYPERLINK("#'Özet'!A1","Özet")`);
  assert.match(links.get("Özet")!, /Eylül 2026/);
  rowOf(ws, "Panelin kopyası");
  assert.match(String(rowOf(ws, "KDV").getCell(2).value), /%10/);
});

test("Özet: para nereye gitti, Kira/Personel/Reklam/Diğer, net kâr, en kârlı ürün, kategoriler", () => {
  const ws = sheet("Özet");
  const g = golden.panel;
  closePara(val(rowOf(ws, "Satışlar (net ciro)").getCell(2)), g.netSales, "net satış");
  closePara(val(rowOf(ws, "– İndirimler").getCell(2)), g.discounts, "indirim");
  closePara(val(rowOf(ws, "– Malzeme + ambalaj").getCell(2)), g.material, "malzeme");
  closePara(val(rowOf(ws, "– Kart / POS komisyonu").getCell(2)), g.commission, "komisyon");
  closePara(val(rowOf(ws, "– Kira").getCell(2)), g.rent, "kira");
  closePara(val(rowOf(ws, "– Personel").getCell(2)), g.personnel, "personel");
  closePara(val(rowOf(ws, "– Reklam").getCell(2)), g.advertising, "reklam");
  closePara(val(rowOf(ws, "– Diğer sabit giderler").getCell(2)), g.otherFixed, "diğer sabit giderler");
  closePara(val(rowOf(ws, "EYLÜL NET KÂR / ZARAR").getCell(2)), g.netProfit, "net kâr");
  closePara(val(rowOf(ws, "Olağan bir ayda günlük başabaş").getCell(2)), g.breakEvenDaily, "başabaş");
  closePara(val(rowOf(ws, "Eylül günlük ortalama ciro").getCell(2)), g.dailyAvg, "günlük ortalama");
  closeGoreli(val(rowOf(ws, "Reçeteye göre maliyet oranı").getCell(2)), g.recipeCostRatio, "reçete oranı");
  closeGoreli(val(rowOf(ws, "Faturaya göre maliyet oranı").getCell(2)), g.invoiceCostRatio, "fatura oranı");
  assert.equal(val(rowOf(ws, "Eylül ayında en çok kâr getiren ürün").getCell(2)), "L'Affogato (L)");
  assert.equal(val(rowOf(ws, "Fiyatı gözden geçirilmesi").getCell(2)), g.lowProfitCount);
  // Süren ayın (Ekim, 16 gün) günlük ortalaması, Eylül dosyasında da. "ciro ÷ gün × ayın günü ×
  // brüt kâr oranı − standart sabit gider" tahmini kaldırıldı: süren ayın tahmini Ay sonu tahmini kartıyla aynı hesaptan
  // (aySonuLines; tests/ay-sonu-kart.test.ts)
  closePara(val(rowOf(ws, "Ekim günlük ortalama ciro (1–16 Ekim").getCell(2)), 293909 / 16, "Ekim günlük ortalama");
  assert.throws(() => rowOf(ws, "Ekim tahmini net kâr / zarar"), "eski tahmin satırı yok");
  // Kategori tablosu sağda
  const cats = Object.entries(golden.categories as Record<string, { count: number; avgMargin: number; avgUnitProfit: number; avgCostRatio: number }>);
  assert.equal(ws.getCell("D1").value, "Kategori");
  for (const [name, gc] of cats) {
    const r = rowOf(ws, name, 4);
    assert.equal(val(r.getCell(5)), gc.count, `${name} ürün sayısı`);
    closeGoreli(val(r.getCell(6)), gc.avgMargin, `${name} ort. marj`);
    closePara(val(r.getCell(7)), gc.avgUnitProfit, `${name} ort. birim kâr`);
    closeGoreli(val(r.getCell(8)), gc.avgCostRatio, `${name} ort. maliyet oranı`);
  }
  assert.match(String(ws.getCell("I1").value), /Satış \(adet\) · Eylül 2026/);
});

test("Gelir-Gider: bölüm başlıkları, C2'de dondurma ve '2026 YILI' sütunu", () => {
  const ws = sheet("Gelir-Gider 2026");
  const view = ws.views[0] as { state: string; xSplit: number; ySplit: number };
  assert.deepEqual([view.state, view.xSplit, view.ySplit], ["frozen", 2, 1], "C2'de dondurulur");
  assert.equal(ws.getCell("O1").value, "2026 YILI");
  const sections: string[] = [];
  ws.eachRow((r) => {
    const v = r.getCell(1).value;
    if (typeof v === "string" && v) sections.push(v);
  });
  assert.deepEqual(sections, ["MAL ALIŞLARI", "DEVİRLER", "PERSONEL GİDERLERİ", "FATURALAR", "KİRA", "İŞLETME GENEL GİDERLERİ", "KOMİSYON GİDERLERİ", "TOPLAMLAR", "MALİYET", "ORANLAR"]);
  const yearOf = (label: string) => val(rowOf(ws, label, 2).getCell(15));
  // Yıl sütunu (aylık sütunların toplamı ve yıllık oranlar)
  closePara(yearOf("AYLIK MAL ALIMI TOPLAMI"), 492983.18, "aylık mal alımı toplamı (yıl)");
  closePara(yearOf("PERSONEL MAAŞ (net)"), 195483.871, "personel maaş (yıl)");
  closePara(yearOf("PERSONEL GİDERLERİ TOPLAMI"), 378738.1404, "personel giderleri toplamı (yıl)");
  closePara(yearOf("FATURA GİDERLERİ TOPLAMI"), 57016.12903, "fatura giderleri toplamı (yıl)");
  closePara(yearOf("KİRA GİDERLERİ TOPLAMI"), 522378.5161, "kira giderleri toplamı (yıl)");
  closePara(yearOf("İŞLETME GENEL GİDERLERİ TOPLAMI"), 273550.8978, "işletme genel giderleri toplamı (yıl)");
  closePara(yearOf("KOMİSYON GİDERLERİ TOPLAMI"), 31877.6916, "komisyon giderleri toplamı (yıl)");
  closePara(yearOf("GİDERLER GENEL TOPLAMI"), 1756544.555, "giderler genel toplamı (yıl)");
  closePara(yearOf("AYLIK CİRO (KDV dahil"), 1397194, "aylık ciro KDV dahil (yıl)");
  closePara(yearOf("AYLIK CİRO (KDV hariç)"), 1270176.364, "aylık ciro KDV hariç (yıl)");
  closePara(yearOf("KÂR / ZARAR"), -486368.1914, "kâr / zarar (yıl)");
  closeGoreli(yearOf("MALİYET ORANI (tüm giderler"), 1.382913905, "maliyet oranı (yıl)");
  closeGoreli(yearOf("MAL MALİYETİ"), 0.3881218342, "mal maliyeti oranı (yıl)");
  closeGoreli(yearOf("KÂR"), -0.382913905, "kâr oranı (yıl)");
  // Stok devirleri bir andaki değerdir: yıl toplamı boş
  assert.equal(yearOf("ÖNCEKİ AYDAN DEVİR"), null);
  assert.equal(yearOf("SONRAKİ AYA DEVREDEN MAL"), null);
  // Eylül sütunu (K)
  closePara(val(rowOf(ws, "KÂR / ZARAR", 2).getCell(11)), golden.pnl["2026-09"].profit, "Eylül kâr/zarar");
  // Tedarikçi satırı ne sattığını taşır: "KALDİ (kahve, …)"
  assert.match(String(rowOf(ws, "KALDİ", 2).getCell(2).value), /^KALDİ \(.+\)$/);
});

test("pnlYearTotal: tutarlar toplanır, devirler toplanmaz, oran = yıllık pay ÷ yıllık ciro", () => {
  const months = ["2026-07", "2026-08", "2026-09", "2026-10"];
  const calcs = months.map((m) => model.pnlMonth(m));
  const rn = calcs.reduce((a, c) => a + (c.revenueNet ?? 0), 0);
  const cogs = calcs.reduce((a, c) => a + c.cogs, 0);
  closePara(pnlYearTotal(model, calcs, "total:cogs"), cogs, "SMM toplamı");
  closeGoreli(pnlYearTotal(model, calcs, "ratio:cogs"), cogs / rn, "yıllık mal maliyeti oranı");
  assert.equal(pnlYearTotal(model, calcs, "stock:closing"), null);
  // Hiçbir ayda değeri olmayan elle satır boş kalır (0 değil)
  assert.equal(pnlYearTotal(model, calcs, "manual:dogalgaz"), null);
  // Cirosuz yıl: oran yok
  const empty = ["2025-01", "2025-02"].map((m) => model.pnlMonth(m));
  assert.equal(pnlYearTotal(model, empty, "ratio:profit"), null);
});

test("Satış: üstte özet bloğu, Durum ve Not sütunları, TOPLAM", () => {
  const ws = sheet("Satış Eylül 2026");
  closePara(val(rowOf(ws, "POS toplam ciro").getCell(3)), 429698, "POS ciro");
  closePara(val(rowOf(ws, "Ciro dışı").getCell(3)), 18815, "ödenmez");
  closePara(val(rowOf(ws, "Yönetici indirimleri").getCell(3)), 11997, "yönetici indirimi");
  closeGoreli(val(rowOf(ws, "Açık gün").getCell(3)), 30, "açık gün");
  closeGoreli(val(rowOf(ws, "Eşleşen ürünlerin ortalama maliyet oranı").getCell(3)), golden.salesTotals.avgCostRatio, "ortalama maliyet oranı");
  closePara(val(rowOf(ws, "Liste – indirim – POS").getCell(3)), golden.consistency.salesDiff, "liste − indirim − POS");
  const head = rowOf(ws, "POS ürün adı");
  assert.equal(head.getCell(11).value, "Durum");
  assert.equal(head.getCell(12).value, "Not");
  assert.equal((ws.views[0] as { ySplit?: number }).ySplit, head.number, "başlık satırı dondurulur");
  const karaoke = rowOf(ws, "Karaoke Kişi başı");
  assert.equal(karaoke.getCell(12).value, "Hizmet satışı, malzeme maliyeti yok.");
  assert.match(String(karaoke.getCell(11).value), /^Hizmet/);
  assert.match(String(rowOf(ws, "SİMİT").getCell(11).value), /^Eşleşmedi – ortalama maliyet oranı \(%25,5\)/);
  const tot = rowOf(ws, "TOPLAM");
  closeGoreli(val(tot.getCell(2)), golden.salesTotals.qty, "adet");
  closePara(val(tot.getCell(3)), golden.salesTotals.revenue, "ciro");
  closePara(val(tot.getCell(7)), golden.salesTotals.cost, "maliyet");
  closePara(val(tot.getCell(9)), golden.salesTotals.grossProfit, "brüt kâr");
});

test("Faturalar: Tarih gerçek tarih (UTC gece yarısı), Ay sütunu, Net/KDV formülleri; Aylık Alımlar ay sütunları", () => {
  const ws = sheet("Faturalar");
  const head = ws.getRow(1);
  const colOf = (name: string) => {
    for (let c = 1; c <= ws.columnCount; c++) if (head.getCell(c).value === name) return c;
    assert.fail(`sütun yok: ${name}`);
  };
  const first = ws.getRow(2);
  const inv = model.ds.invoices[0];
  assert.ok(first.getCell(colOf("Tarih")).value instanceof Date);
  assert.equal((first.getCell(colOf("Tarih")).value as Date).getTime(), Date.UTC(2026, 6, 6), "06.07.2026, saat farkıyla bir gün kaymaz");
  assert.equal(first.getCell(colOf("Tarih")).numFmt, "dd.mm.yyyy");
  const ay = first.getCell(colOf("Ay")).value as ExcelJS.CellFormulaValue;
  assert.equal(ay.formula, "DATE(YEAR(A2),MONTH(A2),1)");
  assert.equal((ay.result as Date).getTime(), Date.UTC(2026, 6, 1));
  assert.equal((first.getCell(colOf("Net (KDV hariç)")).value as ExcelJS.CellFormulaValue).formula, "F2-G2");
  assert.equal(colOf("Mal/hizmet tutarı"), 6);
  assert.equal(colOf("İskonto"), 7);
  assert.equal(colOf("Ödenecek (KDV dahil)"), 10);
  closePara(val(first.getCell(colOf("KDV"))), inv.payable - (inv.amount - inv.discount), "KDV");
  assert.ok(ws.autoFilter, "süzgeç açık");

  // Aylara göre net alımlar: SUMIFS formülü Net (H) / Kategori (E) / Ay (K) sütunlarına bakar
  assert.equal(colOf("Net (KDV hariç)"), 8);
  assert.equal(colOf("Kategori"), 5);
  assert.equal(colOf("Ay"), 11);
  const al = sheet("Aylık Alımlar");
  const months = ["2026-07", "2026-08", "2026-09", "2026-10"];
  months.forEach((m, j) => assert.equal((al.getRow(1).getCell(2 + j).value as Date).getTime(), excelDate(`${m}-01`).getTime()));
  const f = al.getRow(2).getCell(2).value as ExcelJS.CellFormulaValue;
  assert.match(f.formula, /^SUMIFS\(Faturalar!\$H\$2:\$H\$\d+,Faturalar!\$E\$2:\$E\$\d+,\$A2,Faturalar!\$K\$2:\$K\$\d+,B\$1\)$/);
  for (const [label, byMonth] of Object.entries(golden.invoiceSummary as Record<string, Record<string, number>>)) {
    if (label === "Diğer") continue; // Panel Komisyon kategorisini Diğer'den ayırır (aşağıda toplamları)
    const r = rowOf(al, label === "Mal maliyeti (ilk 3 satır)" ? "Mal maliyeti" : label);
    months.forEach((m, j) => closePara(val(r.getCell(2 + j)), byMonth[m], `${label} ${m}`));
  }
  months.forEach((m, j) =>
    closePara(Number(val(rowOf(al, "Diğer").getCell(2 + j))) + Number(val(rowOf(al, "Komisyon").getCell(2 + j))), golden.invoiceSummary["Diğer"][m], `Diğer + Komisyon ${m}`),
  );
  // Boş kategoriler de listelenir; listede olmayan eski kategori sona eklenir
  assert.deepEqual(reportCategories(SEED_CATEGORIES, ["Eski kategori"]).slice(-2), ["Diğer", "Eski kategori"]);
});

test("excelDate: Türkiye saatinde de seri sayı tam gün (kesirsiz)", () => {
  const serial = (d: Date) => 25569 + d.getTime() / 86_400_000;
  assert.equal(serial(excelDate("2026-07-06")), 46209);
  assert.ok(Number.isInteger(serial(excelDate("2026-10-31"))));
  assert.equal(excelDate("2026-09").getTime(), Date.UTC(2026, 8, 1));
});

test("Personel: TOPLAM satırı ve SGK oranları bloğu", () => {
  const ws = sheet("Personel");
  const t = rowOf(ws, "TOPLAM");
  closePara(val(t.getCell(2)), 60000, "net");
  closePara(val(t.getCell(3)), 70588.23529, "brüt");
  closePara(val(t.getCell(4)), 10588.23529, "işçi kesintileri");
  closePara(val(t.getCell(5)), 11117.64706, "işveren SGK");
  closePara(val(t.getCell(6)), 1411.764706, "işveren işsizlik");
  closePara(val(t.getCell(7)), 0, "yemek / yol");
  // Yemek kartı ve part-time ücreti sütunları (Faz 5): başlangıç verisinde ikisi de yok
  closePara(val(t.getCell(8)), 0, "yemek kartı");
  closePara(val(t.getCell(9)), 0, "part-time ücreti");
  closePara(val(t.getCell(10)), 83117.64706, "toplam işveren maliyeti");
  closeGoreli(val(rowOf(ws, "İşçi SGK primi payı").getCell(2)), 0.14, "işçi SGK primi payı");
  closeGoreli(val(rowOf(ws, "İşçi işsizlik sigortası payı").getCell(2)), 0.01, "işçi işsizlik sigortası payı");
  closeGoreli(val(rowOf(ws, "İşveren SGK primi").getCell(2)), 0.1575, "işveren SGK primi");
  closeGoreli(val(rowOf(ws, "İşveren işsizlik sigortası payı").getCell(2)), 0.02, "işveren işsizlik sigortası payı");
  const ay = sheet("Ayarlar");
  for (const k of ["İşçi SGK primi payı", "İşçi işsizlik sigortası payı", "İşveren SGK primi", "İşveren işsizlik sigortası payı"]) {
    assert.equal(rowOf(ay, k).getCell(2).numFmt, "0.00%", `Ayarlar: ${k}`);
  }
});

test("Sabit Giderler: TOPLAM = SabitGiderToplam, tek seferlik yatırımlar ayrı blokta", () => {
  const ws = sheet("Sabit Giderler");
  closePara(val(rowOf(ws, "TOPLAM").getCell(5)), golden.fixedTotal, "sabit gider toplamı");
  rowOf(ws, "Tek seferlik yatırımlar (bilgi amaçlı, aylık gidere dahil değil)");
  closePara(val(rowOf(ws, "Dekorasyon & ekipman").getCell(3)), 948680, "XND yatırımı");
  closePara(val(rowOf(ws, "YATIRIM TOPLAMI").getCell(3)), 1036607, "yatırım toplamı");
});

test("Tutarlılık: satış kaynakları, reçete ↔ fatura toplam farkı ve bulgular", () => {
  const ws = sheet("Tutarlılık Eylül 2026");
  closePara(val(rowOf(ws, "Ürün listesi toplamı").getCell(2)), 441955, "ürün listesi toplamı");
  closePara(val(rowOf(ws, "– Yönetici indirimleri").getCell(2)), -11997, "yönetici indirimleri");
  closePara(val(rowOf(ws, "Hesaplanan ciro").getCell(2)), 429958, "hesaplanan ciro");
  closePara(val(rowOf(ws, "POS ciro raporu").getCell(2)), 429698, "POS ciro raporu");
  const fark = rowOf(ws, "Fark");
  closePara(val(fark.getCell(2)), 260, "fark");
  assert.equal(fark.getCell(3).value, "✓ TUTARLI (fark %0,1)");
  closePara(val(rowOf(ws, "Ödenmezlerin tahmini malzeme maliyeti").getCell(2)), golden.consistency.offRevenueCost, "ödenmezlerin tahmini malzeme maliyeti");
  closePara(val(rowOf(ws, "TOPLAM fark").getCell(6)), golden.consistency.totalDiff, "toplam fark");
  for (const [name, usage] of Object.entries(golden.consistency.usage as Record<string, number>)) closeGoreli(val(rowOf(ws, name).getCell(2)), usage, `${name} kullanım`);
  rowOf(ws, "3) BULGULAR");
  for (const f of data.findings) rowOf(ws, f.title);
});

test("Sayım ve stok karşılaştırması: sayılan ay, ham kayıtlar ve gerçek tüketim", () => {
  const ds = dataset();
  const esp = ds.ingredients.find((i) => i.name === "Espresso çekirdeği")!;
  ds.stockCounts.push({ month: "2026-08", ingredientId: esp.id, qty: 10, factor: 1000 }, { month: "2026-09", ingredientId: esp.id, qty: 4, factor: 1000 });
  ds.stockExtras.push({ id: 1, month: "2026-09", name: "TEST kalem", unit: "ADET", qty: 2, unitPrice: 50 });
  const m = createModel(ds);
  const w = buildWorkbook(m, "2026-09", extras);
  const stock = m.stockSheet("2026-09");
  const line = stock.groups.flatMap((g) => g.lines).find((l) => l.ingredient.id === esp.id)!;

  const sy = w.getWorksheet("Sayım Eylül 2026")!;
  const r = rowOf(sy, "Espresso çekirdeği", 2);
  assert.equal(r.getCell(3).value, "KG");
  assert.equal(r.getCell(4).value, 4);
  closePara(val(r.getCell(6)), line.amount, "tutar");
  closePara(val(r.getCell(8)), line.amountVatIncl, "KDV dahil");
  closePara(val(rowOf(sy, "TEST kalem", 2).getCell(6)), 100, "listede olmayan");
  closePara(val(rowOf(sy, "AY TOPLAMI").getCell(6)), stock.total, "ay toplamı (KDV hariç)");
  closePara(val(rowOf(sy, "AY TOPLAMI").getCell(8)), stock.totalVatIncl, "ay toplamı (KDV dahil)");
  // Gelir-gider devreden mal ile aynı
  closePara(val(rowOf(w.getWorksheet("Gelir-Gider 2026")!, "SONRAKİ AYA DEVREDEN MAL", 2).getCell(11)), stock.total, "devreden mal");

  const raw = w.getWorksheet("Sayım Kayıtları")!;
  let rawRows = 0;
  raw.eachRow((row, n) => {
    if (n > 1 && row.getCell(3).value === "Espresso çekirdeği") {
      rawRows++;
      assert.equal(row.getCell(7).value, (row.getCell(5).value as number) * 1000, "malzemenin biriminde (gr)");
    }
  });
  assert.equal(rawRows, 2, "iki ayın sayımı");

  const tu = w.getWorksheet("Tutarlılık Eylül 2026")!;
  const tr = rowOf(tu, "Espresso çekirdeği");
  closeGoreli(val(tr.getCell(7)), 10000, "önceki ay sayımı (gr)");
  closeGoreli(val(tr.getCell(8)), 4000, "bu ay sayımı (gr)");
  closeGoreli(val(tr.getCell(9)), 10000 + 36000 - 4000, "gerçek tüketim = devir + alınan − devreden");
  assert.equal(tr.getCell(12).value, "Sayım + alım tamam");
});

test("Personel ve sabit giderler seçili ayın kayıtlarıyla; değişiklik geçmişi ayrı blokta", () => {
  const ds = dataset();
  const p1 = ds.staff[0];
  const kira = ds.fixedExpenses.find((f) => f.name === "Kira")!;
  ds.staffVersions = [{ id: 1, staffId: p1.id, fromMonth: "2026-10", netSalary: 35000, extras: 0 }];
  ds.fixedExpenseVersions = [{ id: 1, fixedExpenseId: kira.id, fromMonth: "2026-10", period: "aylik", amount: 175000 }];
  const m = createModel(ds);
  const sepWb = buildWorkbook(m, "2026-09", extras);
  const octWb = buildWorkbook(m, "2026-10", extras);
  closePara(val(rowOf(sepWb.getWorksheet("Personel")!, p1.name).getCell(2)), 30000, "Eylül maaşı");
  closePara(val(rowOf(octWb.getWorksheet("Personel")!, p1.name).getCell(2)), 35000, "Ekim maaşı");
  closePara(val(rowOf(sepWb.getWorksheet("Sabit Giderler")!, "Kira").getCell(3)), 160000, "Eylül kirası");
  closePara(val(rowOf(octWb.getWorksheet("Sabit Giderler")!, "Kira").getCell(3)), 175000, "Ekim kirası");
  const hist = rowOf(sepWb.getWorksheet("Sabit Giderler")!, "Aralık ve tutar geçmişi");
  const kiraHist = sepWb.getWorksheet("Sabit Giderler")!.getRow(hist.number + 2);
  assert.equal(kiraHist.getCell(1).value, "Kira");
  assert.match(String(kiraHist.getCell(6).value), /160\.000.₺ aylık → Ekim 2026 itibarıyla 175\.000.₺ aylık/);
  assert.match(String(rowOf(sepWb.getWorksheet("Personel")!, "Başlangıç, bitiş ve maaş geçmişi").getCell(1).value), /maaş geçmişi/);
  // Değişiklik yoksa geçmiş bloğu yok (gürültü olmasın)
  assert.throws(() => rowOf(sheet("Sabit Giderler"), "Aralık ve tutar geçmişi"));
});

test("Dosya yazılıp geri okunabiliyor; notlar ve tarihler korunuyor", async () => {
  const buf = await wb.xlsx.writeBuffer();
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(buf as ArrayBuffer);
  assert.deepEqual(
    back.worksheets.map((w) => w.name),
    wb.worksheets.map((w) => w.name),
  );
  const fa = back.getWorksheet("Faturalar")!;
  assert.equal((fa.getCell("A2").value as Date).getTime(), Date.UTC(2026, 6, 6));
  assert.ok(back.getWorksheet("Gelir-Gider 2026")!.getCell("K1").note, "Eylül ay notu başlıkta");
});

test("Faturalar: KDV panelin indirilecek KDV'si; tevkifat ve tedarikçiye ödenen KDV ayrı; vergi no, ETTN, şube (bulgu 17)", () => {
  const ds = dataset();
  const base = { description: null, invoiceNo: null, unpaid: false, note: null, discount: 0 };
  // NAKIT-PLANI.md'deki Eylül reklam faturası: 30.000 + 6.000 KDV, 3/10 tevkifat → tedarikçiye 4.200 KDV ödenir
  ds.invoices.push(
    { ...base, id: 990001, date: "2026-09-15", supplier: "Reklam Ajansı", category: "Diğer", amount: 30_000, payable: 34_200, vat: 6_000, source: "parasut", supplierTaxNumber: "1234567890", eInvoiceUuid: "0f8fad5b-d9cb-469f-a165-70867728950e", branchId: "marina" },
    // ÖTV'li: 1.000 + 200 KDV + 100 ÖTV; KDV 200, fark 300
    { ...base, id: 990002, date: "2026-09-16", supplier: "Akaryakıt", category: "Diğer", amount: 1_000, payable: 1_300, vat: 200, source: "parasut", branchId: null },
    // KDV toplamı bilinmeyen (elle girilen): ödenecek − net, formülle
    { ...base, id: 990003, date: "2026-09-17", supplier: "Elle", category: "Diğer", amount: 500, payable: 600, vat: 0, source: "manual" },
  );
  const ws = buildWorkbook(createModel(ds), "2026-09", { ...extras, branchNames: new Map([["marina", "Marina"]]) }).getWorksheet("Faturalar")!;
  const head = ws.getRow(1);
  const colOf = (name: string) => {
    for (let c = 1; c <= ws.columnCount; c++) if (head.getCell(c).value === name) return c;
    assert.fail(`sütun yok: ${name}`);
  };
  // Aylık Alımlar'ın SUMIFS'i Net (H), Kategori (E), Ay (K) sütunlarına bakar: yerleri değişmedi
  assert.deepEqual([colOf("Kategori"), colOf("Net (KDV hariç)"), colOf("KDV"), colOf("Ödenecek (KDV dahil)"), colOf("Ay")], [5, 8, 9, 10, 11]);
  const rowFor = (supplier: string) => {
    for (let r = 2; r <= ws.rowCount; r++) if (ws.getRow(r).getCell(colOf("Tedarikçi")).value === supplier) return ws.getRow(r);
    assert.fail(`satır yok: ${supplier}`);
  };
  const ad = rowFor("Reklam Ajansı");
  assert.equal(ad.getCell(colOf("KDV")).value, 6_000, "tevkifatlı faturada KDV tam KDV (4.200 değil)");
  assert.equal(ad.getCell(colOf("Tevkifat (KDV-2)")).value, 1_800);
  const paid = ad.getCell(colOf("Tedarikçiye ödenen KDV")).value as ExcelJS.CellFormulaValue;
  assert.equal(paid.formula, `J${ad.number}-H${ad.number}`);
  assert.equal(paid.result, 4_200);
  assert.equal(ad.getCell(colOf("Vergi no")).value, "1234567890");
  assert.equal(ad.getCell(colOf("ETTN")).value, "0f8fad5b-d9cb-469f-a165-70867728950e");
  assert.equal(ad.getCell(colOf("Şube")).value, "Marina");

  const fuel = rowFor("Akaryakıt");
  assert.equal(fuel.getCell(colOf("KDV")).value, 200, "ÖTV KDV sayılmaz");
  assert.equal(fuel.getCell(colOf("Tevkifat (KDV-2)")).value, null);
  assert.equal(val(fuel.getCell(colOf("Tedarikçiye ödenen KDV"))), 300);
  assert.equal(fuel.getCell(colOf("Şube")).value, "İşletme geneli");
  assert.equal(fuel.getCell(colOf("Vergi no")).value, null);

  const manual = rowFor("Elle");
  const kdv = manual.getCell(colOf("KDV")).value as ExcelJS.CellFormulaValue;
  assert.equal(kdv.formula, `J${manual.number}-H${manual.number}`, "KDV toplamı bilinmiyorsa formül");
  assert.equal(kdv.result, 100);
});

test("Yedek: bütün ayların satış satırları, ay bilgileri ve Gelir-gider'de elle girilen hücreler", () => {
  const ds = dataset();
  ds.salesLines.push({ id: 999001, month: "2026-10", posName: "TEST EKİM SATIRI", qty: 2, revenue: 300, productId: null, isService: false, note: "TEST not" });
  const kira = ds.fixedExpenses.find((f) => f.name === "Kira")!;
  ds.pnlEntries.push({ month: "2026-08", rowKey: `fixed:${kira.id}`, amount: 150000, note: "TEST indirimli ay" }, { month: "2026-09", rowKey: "manual:dogalgaz", amount: 1234 });
  const m = createModel(ds);
  const w = buildWorkbook(m, "2026-09", extras);

  // Satış: seçili ay (Eylül) dışındaki satırlar da yedekte
  const sl = w.getWorksheet("Satış Kayıtları")!;
  assert.equal(sl.rowCount - 1, ds.salesLines.length, "her satış satırı bir satır");
  const ek = rowOf(sl, "TEST EKİM SATIRI", 2);
  assert.equal((ek.getCell(1).value as Date).getTime(), Date.UTC(2026, 9, 1));
  assert.equal(ek.getCell(6).value, "TEST not");
  assert.equal(rowOf(sl, "L'AFFOGATO LARGE", 2).getCell(5).value, "L'Affogato|L");
  assert.equal(rowOf(sl, "Karaoke Kişi başı", 2).getCell(5).value, "HİZMET");
  assert.equal(w.getWorksheet("Satış Eylül 2026")!.getColumn(1).values.includes("TEST EKİM SATIRI"), false, "seçili ayın sekmesinde yok");

  // Ay bilgileri (Satış sekmesindeki özet bloğunun her ay için karşılığı)
  const ai = w.getWorksheet("Ay Bilgileri")!;
  let sep: ExcelJS.Row | undefined;
  ai.eachRow((r, n) => {
    if (n > 1 && (r.getCell(1).value as Date).getTime() === Date.UTC(2026, 8, 1)) sep = r;
  });
  assert.ok(sep, "Eylül satırı");
  assert.deepEqual([2, 3, 4, 5].map((c) => sep!.getCell(c).value), [30, 429698, 11997, 18815]);
  assert.equal(ai.rowCount - 1, ds.months.length);

  // Gelir-gider düzeltmeleri: satır adı, girilen tutar, panelin hesapladığı ve not
  const gk = w.getWorksheet("Gelir-Gider Kayıtları")!;
  const kr = rowOf(gk, "KİRA", 3);
  assert.equal(kr.getCell(2).value, "KİRA");
  assert.equal(kr.getCell(4).value, 150000);
  closePara(kr.getCell(5).value, 160000, "hesaplanan (Ağustos 31 gün açık)");
  assert.equal(kr.getCell(6).value, "TEST indirimli ay");
  assert.equal(kr.getCell(7).value, `fixed:${kira.id}`);
  const dg = rowOf(gk, "DOĞALGAZ", 3);
  assert.equal(dg.getCell(4).value, 1234);
  assert.equal(dg.getCell(5).value, null, "elle satırın hesaplanan değeri yok");
  // Gelir-Gider sekmesi de aynı düzeltmeyi gösterir ve not düşer
  const gg = rowOf(w.getWorksheet("Gelir-Gider 2026")!, "KİRA", 2);
  assert.equal(gg.getCell(10).value, 150000, "Ağustos (J)");
  assert.match(String(gg.getCell(10).note), /Elle düzeltildi \(hesaplanan 160\.000.₺\)\. TEST indirimli ay/);
});

test("Gelir-Gider: yıl içinde başlayan / biten sabit gider satırında hangi aylar sayıldığı notu", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  assert.equal(fixedRangeInYear({ startMonth: "2026-10", endMonth: "2026-11" }, months, "2026-07"), "Ekim 2026 itibarıyla · son ay Kasım 2026");
  // Verinin başladığı ayda başlayan kalem "baştan beri" sayılır; yıl sonunda biten kalem not almaz
  assert.equal(fixedRangeInYear({ startMonth: "2026-07", endMonth: "2026-12" }, months, "2026-07"), null);
  assert.equal(fixedRangeInYear({ startMonth: "2025-05", endMonth: null }, months, "2026-07"), null);
  assert.equal(fixedRangeInYear(undefined, months, null), null);

  const ds = dataset();
  ds.fixedExpenses.push({ id: 999002, name: "TEST Ekim aboneliği", section: "genel", period: "aylik", amount: 500, note: "TEST açıklama", active: true, sortOrder: 99, startMonth: "2026-10", endMonth: null });
  const w = buildWorkbook(createModel(ds), "2026-10", extras);
  const r = rowOf(w.getWorksheet("Gelir-Gider 2026")!, "TEST EKİM ABONELİĞİ", 2);
  assert.equal(r.getCell(2).note, "Ekim 2026 itibarıyla\nTEST açıklama");
  assert.equal(r.getCell(10).value, null, "Ağustos'ta sayılmaz");
});

test("Yatırım tarihi okunur biçimde (Sabit Giderler)", () => {
  assert.equal(investmentDate("2026-07"), "Temmuz 2026");
  assert.equal(investmentDate("2026-07-06"), "06.07.2026");
  assert.equal(investmentDate(" Temmuz–Eylül "), "Temmuz–Eylül");
  assert.equal(investmentDate(null), null);
  assert.equal(rowOf(sheet("Sabit Giderler"), "Dekorasyon & ekipman").getCell(2).value, "Temmuz 2026");
});

test("Verisi olmayan ay da dosya üretir; sekmeler boş olduğunu söyler", async () => {
  const w = buildWorkbook(model, "2027-03", extras);
  assert.ok(w.getWorksheet("Gelir-Gider 2027"));
  rowOf(w.getWorksheet("Satış Mart 2027")!, "Bu ay satış listesi yüklenmemiş.");
  rowOf(w.getWorksheet("Özet")!, "Bu ayın satış listesi yüklenmemiş");
  rowOf(w.getWorksheet("Sayım Mart 2027")!, "Bu ay sayım girilmemiş.");
  // Yedek sekmeleri seçili aydan bağımsız: yine bütün kayıtlar
  assert.equal(w.getWorksheet("Satış Kayıtları")!.rowCount - 1, model.ds.salesLines.length);
  const buf = await w.xlsx.writeBuffer();
  assert.ok(buf.byteLength > 10_000);
});

test("Özet: seçili ay süren aysa günlük ortalama bir kez yazılır; eski tahmin satırları yok", () => {
  const ws = buildWorkbook(model, "2026-10", extras).getWorksheet("Özet")!;
  const daily: string[] = [];
  ws.eachRow((r) => {
    const v = r.getCell(1).value;
    if (typeof v === "string" && v.startsWith("Ekim günlük ortalama")) daily.push(v);
  });
  assert.equal(daily.length, 1, daily.join(" | "));
  closePara(val(rowOf(ws, "Ekim günlük ortalama").getCell(2)), 293909 / 16, "Ekim günlük ortalama");
  assert.throws(() => rowOf(ws, "Ekim ay sonu ciro tahmini"));
  assert.throws(() => rowOf(ws, "Ekim tahmini net kâr / zarar"));
});

test("Satış listesi olmayan ayda TOPLAM satırı boş; hiç verisi olmayan ayda faturaya göre kâr 0 yazılmaz", () => {
  const oct = buildWorkbook(model, "2026-10", extras);
  const ws = oct.getWorksheet("Satış Ekim 2026")!;
  const tot = rowOf(ws, "TOPLAM");
  assert.equal(val(tot.getCell(2)), null, "adet boş");
  assert.equal(val(tot.getCell(3)), null, "ciro boş");
  const empty = buildWorkbook(model, "2025-01", extras);
  const ozet = empty.getWorksheet("Özet")!;
  const row = rowOf(ozet, "Kâr / zarar (faturaya göre, Gelir-gider)");
  assert.match(String(row.getCell(1).value), /veri yok/);
  assert.equal(val(row.getCell(2)), null);
  // Verisi olan ayda değer yerinde
  assert.equal(typeof val(rowOf(sheet("Özet"), "Kâr / zarar (faturaya göre, Gelir-gider)").getCell(2)), "number");
});

// ---------------------------------------------------------------------------- Aylık Alımlar'ın yeniden hesaplanması

/**
 * SUMIFS'in metin ölçütünün eşleşmesi (yalnız bu sayfanın kullandığı kısım): baştaki `=` işleci, `*` / `?` jokerleri,
 * `~` kaçışı; büyük/küçük harf ayrımsız
 */
function olcutEslesir(olcut: string, deger: unknown): boolean {
  const metin = olcut.startsWith("=") ? olcut.slice(1) : olcut;
  let re = "";
  for (let i = 0; i < metin.length; i++) {
    const c = metin[i];
    if (c === "~" && i + 1 < metin.length) re += metin[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "*") re += ".*";
    else if (c === "?") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "is").test(String(deger ?? ""));
}

/** Formül hücresinin önbellekteki değeri, düz hücrenin kendisi */
const hucreDegeri = (c: ExcelJS.Cell): unknown => (c.type === ExcelJS.ValueType.Formula ? c.result : c.value);

/**
 * Aylık Alımlar'ın bir ay hücresini tablo programının yapacağı gibi yeniden hesaplar: formülün SUMIFS'ini çözer, Faturalar'ın Net (H),
 * Kategori (E) ve Ay (K) hücrelerinin değerleriyle toplar. Ölçüt ya hücre başvurusu ($A<satır>) ya da formüldeki metin
 */
function sumifsYenidenHesapla(wb: ExcelJS.Workbook, cell: ExcelJS.Cell): number {
  const f = (cell.value as ExcelJS.CellFormulaValue).formula;
  const m = /^SUMIFS\(Faturalar!\$H\$2:\$H\$(\d+),Faturalar!\$E\$2:\$E\$\1,(\$A(\d+)|"((?:[^"]|"")*)"),Faturalar!\$K\$2:\$K\$\1,([A-Z]+)\$1\)$/.exec(f);
  assert.ok(m, `çözülemeyen formül: ${f}`);
  const al = wb.getWorksheet("Aylık Alımlar")!;
  const fa = wb.getWorksheet("Faturalar")!;
  const olcut = m[3] ? String(al.getCell(`A${m[3]}`).value) : m[4].replace(/""/g, '"');
  const ay = (al.getCell(`${m[5]}1`).value as Date).getTime();
  let toplam = 0;
  for (let r = 2; r <= Number(m[1]); r++) {
    const row = fa.getRow(r);
    const kAy = hucreDegeri(row.getCell(11));
    if (!(kAy instanceof Date) || kAy.getTime() !== ay || !olcutEslesir(olcut, hucreDegeri(row.getCell(5)))) continue;
    toplam += Number(hucreDegeri(row.getCell(8)));
  }
  return toplam;
}

test("Aylık Alımlar: kafe dışı satır yeniden hesaplanınca Faturalar'daki kategorinin net toplamı; öbür satırlar etikete bakar (DP5-b)", () => {
  const ds = dataset();
  // Başlangıç verisinde kafe dışı fatura yok: iki kafe dışı kategoriye de faturalar (iskontolu, iki ayda). Adlar jokerli,
  // tırnaklı ve işleçle başlayan: SUMIFS'in ölçüt kuralları formülde kaçmalı
  const karaoke = SEED_CATEGORIES.find((c) => c.role === "kafe_disi")!;
  const partner = SEED_CATEGORIES.find((c) => c.role === "ortak_hesabi")!;
  assert.ok(karaoke && partner);
  const names: Record<string, string> = { [karaoke.key]: 'Karaoke "VIP" *box?', [partner.key]: "<Ortak~hesabı" };
  ds.invoiceCategories = SEED_CATEGORIES.map((c) => (names[c.key] ? { ...c, name: names[c.key] } : c));
  const base = { ...ds.invoices[0], supplier: "Kafe dışı", description: null, invoiceNo: null, unpaid: false, note: null, lines: undefined };
  ds.invoices.push(
    { ...base, id: 991001, date: "2026-09-05", category: karaoke.key, amount: 12_345.67, discount: 345.6, payable: 13_200 },
    { ...base, id: 991002, date: "2026-09-25", category: karaoke.key, amount: 1_000, discount: 0, payable: 1_100 },
    { ...base, id: 991003, date: "2026-08-11", category: karaoke.key, amount: 7_777.77, discount: 0, payable: 8_555.55 },
    { ...base, id: 991004, date: "2026-09-12", category: partner.key, amount: 5_000, discount: 250, payable: 5_225 },
  );
  for (const month of ["2026-09", "2026-10"]) {
    const book = buildWorkbook(createModel(ds), month, extras);
    const al = book.getWorksheet("Aylık Alımlar")!;
    const fa = book.getWorksheet("Faturalar")!;
    const ayAdedi = al.getRow(1).cellCount - 2;
    const aylar = Array.from({ length: ayAdedi }, (_, j) => (al.getRow(1).getCell(2 + j).value as Date).getTime());
    /** Faturalar'da kategorinin (adıyla) o ayki Net'lerinin toplamı */
    const faturaNeti = (ad: string, ay: number) => {
      let t = 0;
      for (let r = 2; r <= fa.rowCount; r++) {
        const row = fa.getRow(r);
        const k = hucreDegeri(row.getCell(11));
        if (row.getCell(5).value === ad && k instanceof Date && k.getTime() === ay) t += Number(hucreDegeri(row.getCell(8)));
      }
      return t;
    };
    let kafeDisi = 0;
    let dolu = 0;
    for (let r = 2; r <= al.rowCount; r++) {
      const row = al.getRow(r);
      const f = row.getCell(2).value as ExcelJS.CellFormulaValue;
      if (typeof f !== "object" || !f?.formula?.startsWith("SUMIFS(")) continue;
      const label = String(row.getCell(1).value);
      const ayrik = label.endsWith(" (kafe dışı, TOPLAM'a girmez)");
      const ad = ayrik ? label.slice(0, -" (kafe dışı, TOPLAM'a girmez)".length) : label;
      if (ayrik) kafeDisi++;
      for (let j = 0; j < ayAdedi; j++) {
        const cell = row.getCell(2 + j);
        const formula = (cell.value as ExcelJS.CellFormulaValue).formula;
        // Kafe satırı bugünkü gibi etiket hücresine bakar; kafe dışı satır etikete bakmaz
        if (ayrik) assert.doesNotMatch(formula, /,\$A\d+,/, `${label}: ölçüt etiket değil`);
        else assert.match(formula, new RegExp(`,\\$A${r},`), `${label}: ölçüt etiket`);
        const yeniden = sumifsYenidenHesapla(book, cell);
        closePara(yeniden, faturaNeti(ad, aylar[j]), `${month} ${label} ${j}: Faturalar'daki net toplam`);
        closePara(yeniden, Number(hucreDegeri(cell) ?? 0), `${month} ${label} ${j}: önbellekteki değer`);
        if (yeniden !== 0) dolu++;
      }
    }
    assert.equal(kafeDisi, 2, `${month}: iki kafe dışı satır`);
    assert.ok(dolu > 0);
    // Kafe dışı satırların değeri boş değil: eski ölçüt ($A, etiket) yeniden hesapta 0 verirdi
    const kr = rowOf(al, `${names[karaoke.key]} (kafe dışı, TOPLAM'a girmez)`);
    const eylul = aylar.indexOf(Date.UTC(2026, 8, 1));
    closePara(sumifsYenidenHesapla(book, kr.getCell(2 + eylul)), 12_345.67 - 345.6 + 1_000, `${month} karaoke Eylül`);
    const eski = { ...kr.getCell(2 + eylul), value: { formula: (kr.getCell(2 + eylul).value as ExcelJS.CellFormulaValue).formula.replace(/,"(?:[^"]|"")*",/, `,$A${kr.number},`) } } as unknown as ExcelJS.Cell;
    assert.equal(sumifsYenidenHesapla(book, eski), 0, "eski ölçüt etikete bakıyordu");
    const pr = rowOf(al, `${names[partner.key]} (kafe dışı, TOPLAM'a girmez)`);
    closePara(sumifsYenidenHesapla(book, pr.getCell(2 + eylul)), 4_750, `${month} ortak hesabı Eylül`);
  }
});

test("sumifsTextCriterion: jokerler, tırnak ve işleçle başlayan ad", () => {
  assert.equal(sumifsTextCriterion("Karaoke box"), '"Karaoke box"');
  assert.equal(sumifsTextCriterion('A "B" *c? ~d'), '"A ""B"" ~*c~? ~~d"');
  assert.equal(sumifsTextCriterion("<5"), '"=<5"');
  assert.equal(sumifsTextCriterion(">x"), '"=>x"');
  assert.equal(sumifsTextCriterion("=x"), '"==x"');
  assert.equal(sumifsTextCriterion("a=b"), '"a=b"');
  for (const ad of ["Karaoke box", 'A "B" *c? ~d', "<5", "=x", "Kar*", "?"]) {
    const olcut = sumifsTextCriterion(ad).slice(1, -1).replace(/""/g, '"');
    assert.ok(olcutEslesir(olcut, ad), ad);
    assert.ok(!olcutEslesir(olcut, `${ad}x`), `${ad}x`);
  }
  assert.ok(!olcutEslesir(sumifsTextCriterion("Kar*").slice(1, -1), "Karaoke box"), "joker kaçtı");
});

// Para altın (docs: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1): para birimi ayrımından önce çalışma
// kitabının bütün hücreleri, biçimleri ("₺" dahil), formülleri ve notları bayt bayt donar. Yukarıdaki denetimler rakamları
// eşikle sınar; bu döküm tek karakterin değişmediğini kanıtlar. Beklenen: tests/fixtures/para-altin/calisma-kitabi.json
// (tests/helpers/para-altin.ts; ilk üretim PARA_ALTIN_YAZ=1). Şube seçimiyle (route.ts) dosyalar: tests/para-altin-db.test.ts.
test("Para altın: Eylül ve Ekim 2026 kitaplarının bütün hücreleri bayt bayt aynı", () => {
  altin("calisma-kitabi", { "2026-09": kitapDokumu(buildWorkbook(model, "2026-09", extras)), "2026-10": kitapDokumu(buildWorkbook(model, "2026-10", extras)) });
});
