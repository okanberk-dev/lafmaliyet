// Muhasebe paketi (docs/MUHASEBE-PAKETI.md): özet (karar bekleyen toplama girmez), çalışma kitabının sekmeleri ve
// toplamları; muhasebeciye e-postayla gönderim 4 Aralık 2026'da kaldırıldı. Veritabanı yok.
// Çalıştırma: npx tsx --test tests/muhasebe-paketi.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import ExcelJS from "exceljs";

import * as paket from "../src/lib/muhasebe/paket";
import { BRANCH_PACKAGE_VAT_NOTE, buildPackageWorkbook, packageFileName, packageSummary, type PackageData } from "../src/lib/muhasebe/paket";

test("muhasebeciye e-postayla gönderim kaldırıldı (4 Aralık 2026): ayar, alıcı ve gönderim günü yok", () => {
  for (const name of ["autoSendMonth", "parsePackageSettings", "readRecipients", "packageSubject", "packageMailLines", "PACKAGE_SEND_DAYS"]) {
    assert.equal(name in paket, false, name);
  }
});

const DATA: PackageData = {
  month: "2026-10",
  scope: "Bütün şubeler",
  createdAt: new Date("2026-11-01T06:00:00.000Z"),
  closed: { at: "2026-11-05T09:00:00.000Z", by: "Okan" },
  invoices: [
    { date: "2026-10-03", accountDate: "2026-10-03", supplier: "Sütçü & Oğulları", taxNumber: "123", invoiceNo: "A1", category: "Hammadde & İçecek", amount: 1000, discount: 0, vat: 100, payable: 1100, unpaid: false, branch: "Tuzla", source: "Paraşüt", status: null },
    { date: "2026-10-20", accountDate: "2026-10-20", held: true, supplier: "Geç", taxNumber: null, invoiceNo: null, category: "Ambalaj", amount: 500, discount: 0, vat: 100, payable: 600, unpaid: true, branch: "Marina", source: "Paraşüt", status: "Ekim 2026 kapalı döneme düştü" },
    { date: "2026-10-28", accountDate: "2026-11-12", supplier: "Alınan", taxNumber: null, invoiceNo: null, category: "Ambalaj", amount: 50, discount: 0, vat: 10, payable: 60, unpaid: true, branch: "Marina", source: "Elle", status: "Kasım'da sayılır" },
  ],
  expenses: [{ date: "2026-10-12", accountDate: "2026-10-12", category: "Temizlik", description: "Deterjan", amount: 200, vat: 33.33, payment: "Nakit", document: "Fiş", branch: "Tuzla", status: null }],
  cash: [
    { date: "2026-10-01", branch: "Tuzla", zNo: "1", zTotal: 5000, cash: 2000, card: 3000, mealCard: 0, online: 0, other: 0, cashOut: 100, cashDiff: -5, okcZNo: "77", okcTotal: 4800, okcVat: 436.36 },
  ],
  vat: [
    { date: "2026-10-01", branch: "Tuzla", zNo: "77", rate: 10, total: 4400, vat: 400 },
    { date: "2026-10-01", branch: "Tuzla", zNo: "77", rate: 20, total: 400, vat: 66.67 },
  ],
  fixed: [{ name: "Kira", section: "Kira", amount: 120000, period: "Yıllık", monthly: 10000, branch: "Tuzla", note: null }],
};

test("özet: karar bekleyen ve başka aya alınan fatura toplama girmez; KDV oran oran", () => {
  const s = packageSummary(DATA);
  assert.equal(s.invoices, 1, "yalnız bu ayda sayılan fatura");
  assert.equal(s.invoicePayable, 1100, "ödenecek toplamı yalnız sayılanlardan");
  assert.equal(s.heldInvoices, 1, "karar bekleyen ayrı sayılmalı");
  assert.equal(s.expenseTotal, 200, "harcama toplamı");
  assert.deepEqual(s.vatByRate, [
    { rate: 10, total: 4400, vat: 400 },
    { rate: 20, total: 400, vat: 66.67 },
  ], "yazarkasa KDV oran oran");
  assert.equal(s.fixedMonthly, 10000, "sabit giderin ayın karşılığı");
});

test("çalışma kitabı: altı sekme, toplamlar, tarih ve dosya adı; yazılıp okunabilir", async () => {
  const wb = buildPackageWorkbook(DATA);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["Özet", "Faturalar", "Harcamalar", "Kasa raporları", "Z KDV dökümü", "Sabit giderler"], "sekmeler");
  const buf = await wb.xlsx.writeBuffer();
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(buf as ArrayBuffer);
  const inv = back.getWorksheet("Faturalar")!;
  assert.equal(inv.getCell("A3").value, "Belge tarihi", "üçüncü satır başlık");
  assert.equal(inv.getCell("B4").value, "Sütçü & Oğulları", "ilk fatura satırı");
  assert.ok(inv.getCell("A4").value instanceof Date, "belge tarihi tarih hücresi olmalı");
  const total = inv.getRow(7);
  assert.equal(total.getCell(1).value, "TOPLAM", "üç faturadan sonra toplam satırı");
  assert.equal(total.getCell(9).value, 1100, "toplam yalnız sayılan faturanın ödeneceği");
  const empty = buildPackageWorkbook({ ...DATA, invoices: [], expenses: [], cash: [], vat: [], fixed: [] });
  assert.equal(empty.getWorksheet("Harcamalar")!.getCell("A4").value, "Bu ay harcama yok", "boş tablo söylenmeli");
  assert.equal(packageFileName("2026-10"), "laffogato-muhasebe-2026-10.xlsx", "dosya adı");
});

test("şubenin paketi: KDV sütunları, toplamları ve Z KDV dökümü bütün şubelerdeki gibi; altlarında tek gri satır (KDV beyanı firma geneli)", async () => {
  // Sahibin açıklaması (27 Kasım 2026): ürün ve fatura KDV'si şubenin kayıtlarının gerçeği, şubenin paketinde doğru kalır;
  // yalnız beyan firma geneli. Aynı veriyle iki paket: rakamlar birebir aynı, şubeninkinde not
  const read = async (wb: ExcelJS.Workbook) => {
    const back = new ExcelJS.Workbook();
    await back.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    return back;
  };
  const values = (ws: ExcelJS.Worksheet) => {
    const out: string[] = [];
    ws.eachRow((r) => r.eachCell((c) => out.push(String(c.value instanceof Date ? c.value.toISOString() : (c.value ?? "")))));
    return out;
  };
  const branch = await read(buildPackageWorkbook({ ...DATA, scope: "Marina", branchFile: true }));
  const all = await read(buildPackageWorkbook(DATA));
  assert.deepEqual(branch.worksheets.map((w) => w.name), all.worksheets.map((w) => w.name), "Z KDV dökümü de var");
  const inv = branch.getWorksheet("Faturalar")!;
  assert.equal(inv.getCell("H3").value, "KDV", "KDV sütunu yerinde");
  assert.equal(inv.getRow(7).getCell(8).value, 100, "KDV toplamı yalnız sayılan faturanın");
  assert.equal(branch.getWorksheet("Kasa raporları")!.getCell("N3").value, "Yazarkasa KDV");
  assert.equal(branch.getWorksheet("Kasa raporları")!.getCell("N5").value, 436.36, "yazarkasa KDV toplamı");
  const ov = values(branch.getWorksheet("Özet")!);
  assert.ok(ov.includes("Faturaların KDV'si") && ov.includes("Yazarkasa KDV %10") && ov.includes("Yazarkasa KDV %20"), "Özet'in KDV satırları");
  // Sekmeler rakam rakam aynı; şubeninkinde yalnız not satırları fazla (Özet'te kapsamın adı da başka)
  for (const name of ["Faturalar", "Harcamalar", "Kasa raporları", "Z KDV dökümü", "Sabit giderler"]) {
    assert.deepEqual(values(branch.getWorksheet(name)!).filter((c) => c !== BRANCH_PACKAGE_VAT_NOTE), values(all.getWorksheet(name)!), name);
  }
  assert.equal(BRANCH_PACKAGE_VAT_NOTE, "KDV beyanı firma geneli: beyan için bütün şubelerin paketi");
  const noteRows = (ws: ExcelJS.Worksheet) => {
    const rows: number[] = [];
    ws.eachRow((r, n) => r.eachCell((c) => String(c.value ?? "").startsWith(BRANCH_PACKAGE_VAT_NOTE) && rows.push(n)));
    return rows;
  };
  // Not: Faturalar'da TOPLAM'ın, Z KDV dökümünde oran oran toplamın hemen altında; Özet'te bir kez; öbür sekmelerde yok
  assert.deepEqual(noteRows(inv), [8]);
  const zv = branch.getWorksheet("Z KDV dökümü")!;
  assert.deepEqual(noteRows(zv), [zv.rowCount]);
  assert.equal(zv.getRow(zv.rowCount - 1).getCell(1).value, "%20");
  assert.equal(noteRows(branch.getWorksheet("Özet")!).length, 1);
  for (const name of ["Harcamalar", "Kasa raporları", "Sabit giderler"]) assert.deepEqual(noteRows(branch.getWorksheet(name)!), [], name);
  for (const ws of all.worksheets) assert.deepEqual(noteRows(ws), [], `bütün şubelerin paketinde not yok: ${ws.name}`);
  // Boş şube paketi: tablo yoksa not da yok (toplam yok)
  const empty = buildPackageWorkbook({ ...DATA, scope: "Marina", branchFile: true, invoices: [], vat: [] });
  assert.deepEqual(noteRows(empty.getWorksheet("Faturalar")!), []);
  assert.deepEqual(noteRows(empty.getWorksheet("Z KDV dökümü")!), []);
});

