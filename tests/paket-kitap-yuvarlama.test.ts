// Muhasebe paketi ve çalışma kitabı motorun yuvarlanmış değerinden (EX1 PR 11c; plan §1 "Nerede yuvarlanır" madde 5,
// docs/hesap-sozlesmesi.md §12). Dışa aktarım (src/app/api/export/workbook.ts) ve muhasebe paketi (src/lib/muhasebe/paket.ts)
// kendi yerel yuvarlamasını (r2, round2) yapmaz; ikisi de panelle aynı yardımcıdan, src/lib/money.ts'ten yuvarlar:
// - hesap kuralı sürümü 1 olan aylarda (bugün canlıdaki bütün aylar ve kapanmış aylar) `surum1Kurus` / `ayToplam(false, …)`:
//   bugünkü çıktı BİT DÜZEYİNDE aynı (bu aylar kapanıştaki kurala sabit);
// - sürüm ≥ 2 aylarda motorun zaten yuvarlanmış değeri olduğu gibi yazılır, toplamlar tamsayı kuruşta (`sumKurus`).
//
// Karakterizasyon: tests/fixtures/paket-kitap-surum1.json bu PR'dan ÖNCEKİ kodla üretildi (çalışma kitabının bütün
// sekmelerinin sayı hücreleri ve muhasebe paketinin özeti ve sayı hücreleri, tohum verisinin dört ayı ve yarım kuruş sınırında
// tutarlar taşıyan ek kayıtlar). Değer `String(v)` ile saklanır (kayan noktanın tam gösterimi, −0 dahil): karşılaştırma bit
// düzeyindedir. Ayrıca eski `packageSummary`'nin kopyası aşağıda referans olarak tutulur ve rastgele tutarlarla karşılaştırılır.
// Beklenen dosyayı yeniden üretmek YASAKTIR (eski kodun çıktısıdır); bilinçli bir değişiklikte ayrı bir bölüm eklenir.
// Çalıştırma: npx tsx --test tests/paket-kitap-yuvarlama.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";

import ExcelJS from "exceljs";

import { buildWorkbook, pnlYearTotal, type CariExportRow, type ExportExtras } from "../src/app/api/export/workbook";
import { createModel, fixedMonthly, type Model } from "../src/lib/calc/engine";
import type { Dataset, Invoice } from "../src/lib/calc/types";
import { roundedPurchaseVat } from "../src/lib/kdv";
import { aylarToplami, kurus, sumKurus, toKurus } from "../src/lib/money";
import { buildPackageWorkbook, packageSummary, type PackageData, type PackageSummary } from "../src/lib/muhasebe/paket";
import { datasetFromSeed, investmentSeed, type SeedData } from "./fixtures/baslangic";
import { FIKSTURLER, M, modelOf, seed as seed2 } from "./helpers/tek-kurus-fikstur";

const root = join(__dirname, "..");
const DOSYA = join(root, "tests/fixtures/paket-kitap-surum1.json");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const AYLAR = data.months.map((m) => m.month);
const BUGUN_AY = "2026-12";
const ANI = new Date("2026-12-01T09:00:00Z");

// ------------------------------------------------------------------ Veri

/** Yarım kuruş sınırında ve kayan nokta artıklı faturalar (iade dahil): eski düz Math.round ile yeni kurus'un ayrıldığı yerler */
const SINIR_FATURALARI: Omit<Invoice, "id">[] = [
  { date: "2026-10-03", supplier: "Sınır A", description: null, invoiceNo: "S-1", category: "Kahve", amount: 100.005, discount: 0, payable: 120.006, vat: 20.001, unpaid: true, note: null, allocated: 50.005, ledgerBase: 120.006 },
  { date: "2026-10-04", supplier: "Sınır B", description: null, invoiceNo: "S-2", category: "Kahve", amount: 0.3, discount: 0.1, payable: 0.24, unpaid: false, note: null },
  { date: "2026-10-05", supplier: "Sınır C", description: null, invoiceNo: "S-3", category: "Süt", amount: 1.015, discount: 0.005, payable: 1.2125, vat: 0.2, unpaid: false, note: null },
  { date: "2026-10-06", supplier: "Sınır D", description: null, invoiceNo: "S-4", category: "Süt", amount: -10.125, discount: 0, payable: -12.155, unpaid: false, note: null },
  { date: "2026-09-07", supplier: "Sınır E", description: null, invoiceNo: "S-5", category: "Kira", amount: 2.675, discount: 0.001, payable: 3.215, vat: 1.5, unpaid: true, note: null, outstanding: 1.005 },
  { date: "2026-09-08", supplier: "Sınır F", description: null, invoiceNo: "S-6", category: "Ambalaj", amount: 0.1, discount: 0, payable: 0.1 + 0.2, unpaid: false, note: null, allocated: 0.1 + 0.2 },
];

/** Cari hareketleri: SUBTOTAL'ın önbellek sonucunu sınar */
const SINIR_CARI: CariExportRow[] = [0.1, 0.2, 1.005, 2.675, -0.125, 1234.565].map((v, i) => ({
  date: `2026-10-${String(i + 1).padStart(2, "0")}`,
  supplier: `Cari ${i}`,
  movement: i % 2 ? "Ödeme" : "Faturasız alım (faturası gelecek)",
  description: null,
  debt: i % 2 ? null : v,
  payment: i % 2 ? v : null,
  method: null,
  counted: null,
  invoice: null,
  note: null,
}));

function tohumDs(sinir: boolean): Dataset {
  const ds = datasetFromSeed(data);
  ds.currentMonth = BUGUN_AY;
  if (sinir) ds.invoices = [...ds.invoices, ...SINIR_FATURALARI.map((x, i) => ({ ...x, id: 10_000 + i }))];
  return ds;
}

const extras = (sinir: boolean): ExportExtras => ({
  investments: data.investments.map(investmentSeed),
  findings: data.findings,
  now: ANI,
  ...(sinir ? { cari: SINIR_CARI } : {}),
});

/** Ayın muhasebe paketi verisi (src/server/muhasebe/paket.ts'in tohumdan karşılığı); `sinir` yarım kuruşlu kayıtlar ekler */
function paketVerisi(model: Model, ay: string, sinir: boolean): PackageData {
  const fat = model.ds.invoices
    .filter((i) => i.date.startsWith(ay))
    .map((i, n) => ({
      date: i.date,
      accountDate: i.date,
      ...(sinir && n === 0 ? { held: true } : {}),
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
    }));
  const tutarlar = [0.1, 0.2, 1.005, 2.675, 10.125, 0.125, 1234.565, 99.995];
  return {
    month: ay,
    scope: "Bütün şubeler",
    createdAt: ANI,
    closed: null,
    invoices: fat,
    expenses: sinir
      ? tutarlar.map((v, i) => ({ date: `${ay}-0${(i % 9) + 1}`, accountDate: `${ay}-0${(i % 9) + 1}`, category: "Market", description: null, amount: v, vat: v / 6, payment: null, document: null, branch: "", status: null }))
      : [],
    cash: sinir
      ? tutarlar.map((v, i) => ({
          date: `${ay}-1${i}`,
          branch: "Tuzla",
          zNo: String(i),
          zTotal: v * 3,
          cash: v,
          card: v * 2,
          mealCard: v / 3,
          online: 0.005,
          other: -v / 7,
          cashOut: v / 9,
          cashDiff: -0.005 * i,
          okcZNo: i % 3 ? String(i) : null,
          okcTotal: i % 3 ? v * 3 : null,
          okcVat: i % 3 ? v / 2 : null,
        }))
      : [],
    vat: sinir ? tutarlar.flatMap((v, i) => [10, 20].map((rate) => ({ date: `${ay}-1${i}`, branch: "Tuzla", zNo: String(i), rate, total: v * (rate / 10), vat: (v * rate) / 120 }))) : [],
    fixed: model.fixedInMonth(ay).map((f) => ({
      name: f.name,
      section: f.section,
      amount: f.amount,
      period: f.period,
      monthly: fixedMonthly(f, model.settings),
      branch: "",
      note: null,
    })),
  };
}

// ------------------------------------------------------------------ Bit düzeyinde ölçüm

/** Sayının tam gösterimi: kayan noktanın en kısa geri dönüşlü yazımı; −0 ayrı */
const tam = (v: number) => (Object.is(v, -0) ? "-0" : String(v));

/** Çalışma kitabının bütün sekmelerindeki sayı hücreleri (formülse önbellekteki sonuç): "sekme!satır:sütun" → tam değer */
function sayiHucreleri(wb: ExcelJS.Workbook): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        const v = cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.value;
        if (typeof v === "number") out[`${ws.name}!${r}:${c}`] = tam(v);
      });
    });
  }
  return out;
}

const ozetTam = (s: PackageSummary) => JSON.stringify(s, (_k, v) => (typeof v === "number" ? tam(v) : v));

/** Hücre eşlemesinin sha-256'sı (anahtar sırasıyla): bütün sekmelerin bit düzeyinde özeti */
const ozet256 = (h: Record<string, string>) =>
  createHash("sha256")
    .update(
      Object.keys(h)
        .sort()
        .map((k) => `${k}=${h[k]}`)
        .join("\n"),
    )
    .digest("hex");

/** Yuvarlamanın değiştiği sekmeler: bunların hücreleri dosyada tek tek durur (fark çıkarsa hangi hücre olduğu görünsün) */
const ACIK_SEKMELER = /^(Gelir-Gider \d{4}|Faturalar|Aylık Alımlar|Cari hareketleri|Ürün Kârlılık)$/;
/** Hücreleri tek tek saklanan durumlar (sınır kayıtlı tohum, iki ay); öbürleri yalnız özetle */
const ACIK_DURUMLAR = new Set(["sinir|2026-09", "sinir|2026-10"]);

interface Olcum {
  /** "kitap|<durum>" ve "paket|<durum>" → bütün sayı hücrelerinin sayısı ve sha-256'sı */
  ozet: Record<string, string>;
  /** "<durum>" → yuvarlaması değişen sekmelerin hücreleri (Ürün Kârlılık'ta yalnız son satır: TOPLAM) */
  kitap: Record<string, Record<string, string>>;
  /** "<durum>" → paketin özeti (packageSummary) ve bütün sayı hücreleri */
  paket: Record<string, Record<string, string>>;
}

/**
 * Sürüm 1 aylarının bütün ölçümü: tohum (dört ayın her biri dosyanın ayı) ve sınır kayıtlı tohum. Saat `simdi`ye sabitlenir
 * (süren ayın tahmini gibi bugüne bağlı hücreler de karşılaştırılır)
 */
function olc(simdi = ANI): Olcum {
  mock.timers.enable({ apis: ["Date"], now: simdi });
  try {
    return olcSaatli();
  } finally {
    mock.timers.reset();
  }
}

function olcSaatli(): Olcum {
  const out: Olcum = { ozet: {}, kitap: {}, paket: {} };
  for (const sinir of [false, true]) {
    const model = createModel(tohumDs(sinir));
    for (const ay of AYLAR) {
      const durum = `${sinir ? "sinir" : "tohum"}|${ay}`;
      const wb = buildWorkbook(model, ay, extras(sinir));
      const h = sayiHucreleri(wb);
      out.ozet[`kitap|${durum}`] = `${Object.keys(h).length} ${ozet256(h)}`;
      if (ACIK_DURUMLAR.has(durum)) {
        const ukSon = wb.getWorksheet("Ürün Kârlılık")?.rowCount ?? 0;
        out.kitap[durum] = Object.fromEntries(
          Object.entries(h).filter(([k]) => {
            const [sekme, yer] = k.split("!");
            return ACIK_SEKMELER.test(sekme) && (sekme !== "Ürün Kârlılık" || Number(yer.split(":")[0]) === ukSon);
          }),
        );
      }
      const p = paketVerisi(model, ay, sinir);
      const ph = { ozet: ozetTam(packageSummary(p)), ...sayiHucreleri(buildPackageWorkbook(p)) };
      out.ozet[`paket|${durum}`] = `${Object.keys(ph).length} ${ozet256(ph)}`;
      out.paket[durum] = ph;
    }
  }
  return out;
}

if (process.env.PAKET_KITAP_YAZ === "1") writeFileSync(DOSYA, `${JSON.stringify(olc(), null, 1)}\n`);
const beklenen: Olcum = JSON.parse(readFileSync(DOSYA, "utf8"));

/** İki hücre eşlemesinin bit düzeyinde farkları */
function farklar(bulunan: Record<string, string>, bek: Record<string, string>, on: string): string[] {
  const f: string[] = [];
  for (const [k, v] of Object.entries(bek)) if (bulunan[k] !== v) f.push(`${on} ${k}: eski ${v}, yeni ${bulunan[k] ?? "(yok)"}`);
  for (const k of Object.keys(bulunan)) if (!(k in bek)) f.push(`${on} ${k}: eskide yok, yeni ${bulunan[k]}`);
  return f;
}

// ------------------------------------------------------------------ Sürüm 1: bit düzeyinde aynı

test("sürüm 1 aylar: çalışma kitabının bütün sayı hücreleri ve muhasebe paketinin özeti ve hücreleri eski kodla bit düzeyinde aynı", () => {
  const o = olc();
  const f: string[] = [];
  for (const [durum, h] of Object.entries(beklenen.kitap)) f.push(...farklar(o.kitap[durum] ?? {}, h, `kitap ${durum}`));
  for (const [durum, h] of Object.entries(beklenen.paket)) f.push(...farklar(o.paket[durum] ?? {}, h, `paket ${durum}`));
  for (const [durum, oz] of Object.entries(beklenen.ozet)) if (o.ozet[durum] !== oz) f.push(`${durum}: bütün hücrelerin özeti değişti (eski ${oz}, yeni ${o.ozet[durum]})`);
  assert.deepEqual(Object.keys(o.ozet).sort(), Object.keys(beklenen.ozet).sort());
  assert.equal(f.length, 0, `${f.length} hücre eski koddan ayrıldı:\n${f.slice(0, 40).join("\n")}`);
});

test("karakterizasyon dosyası bir şey sınıyor: dört ay, iki veri kümesi; yarım kuruş sınırında hücreler ve −0 var", () => {
  assert.equal(Object.keys(beklenen.ozet).length, AYLAR.length * 2 * 2);
  for (const durum of ACIK_DURUMLAR) {
    const h = beklenen.kitap[durum];
    for (const sekme of ["Gelir-Gider 2026", "Faturalar", "Aylık Alımlar", "Cari hareketleri", "Ürün Kârlılık"]) {
      assert.ok(Object.keys(h).some((k) => k.startsWith(`${sekme}!`)), `${durum}: ${sekme} hücresi yok`);
    }
  }
  // Eski düz Math.round ile money.ts'in kurus'unun ayrıldığı tutarlar sınır kayıtlarında: sürüm 1 dalı gerçekten sınanıyor
  const ayrilan = [100.005, 1.005, 2.675, 1234.565, -0.125, -10.125].filter((v) => Math.round(v * 100) / 100 !== kurus(v));
  assert.ok(ayrilan.length >= 3, `yalnız ${ayrilan.length} tutar ayrılıyor`);
  assert.ok(JSON.stringify(beklenen).includes('"-0"'), "−0 hücresi (sürüm 1 dalı −0'ı korur)");
});

/** Bu PR'dan önceki packageSummary (src/lib/muhasebe/paket.ts), referans: sürüm 1 dalı bununla bit düzeyinde aynı olmalı */
function eskiPackageSummary(d: PackageData): PackageSummary {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const sum = (xs: readonly number[]) => r2(xs.reduce((a, b) => a + b, 0));
  const counted = d.invoices.filter((i) => !i.held && i.accountDate.slice(0, 7) === d.month);
  const expenses = d.expenses.filter((e) => !e.held && e.accountDate.slice(0, 7) === d.month);
  const rates = new Map<number, { total: number; vat: number }>();
  for (const v of d.vat) {
    const cur = rates.get(v.rate) ?? { total: 0, vat: 0 };
    rates.set(v.rate, { total: cur.total + v.total, vat: cur.vat + v.vat });
  }
  return {
    invoices: counted.length,
    invoicePayable: sum(counted.map((i) => i.payable)),
    invoiceVat: sum(counted.map((i) => i.vat)),
    heldInvoices: d.invoices.filter((i) => i.held).length,
    expenses: expenses.length,
    expenseTotal: sum(expenses.map((e) => e.amount)),
    cashDays: d.cash.length,
    zTotal: sum(d.cash.map((c) => c.zTotal)),
    okcTotal: sum(d.cash.map((c) => c.okcTotal ?? 0)),
    vatByRate: [...rates.entries()].sort((a, b) => a[0] - b[0]).map(([rate, x]) => ({ rate, total: r2(x.total), vat: r2(x.vat) })),
    fixedMonthly: sum(d.fixed.map((f) => f.monthly)),
  };
}

/** Tekrarlanabilir sözde rastgele sayılar (mulberry32) */
function rastgele(tohum: number) {
  let a = tohum;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("packageSummary sürüm 1 dalı eski kopyayla bit düzeyinde aynı: 300 rastgele pakette yarım kuruşlu, eksi ve kayan nokta artıklı tutarlar", () => {
  const r = rastgele(11_301);
  const tutar = () => {
    const tur = Math.floor(r() * 4);
    const v = tur === 0 ? Math.floor(r() * 1e6) / 100 + 0.005 : tur === 1 ? r() * 1e5 : tur === 2 ? 0.1 * Math.floor(r() * 30) + 0.2 : -Math.floor(r() * 1e4) / 1000;
    return r() < 0.15 ? -v : v;
  };
  const model = createModel(tohumDs(false));
  let ayrilan = 0;
  for (let n = 0; n < 300; n++) {
    const p = paketVerisi(model, AYLAR[n % AYLAR.length], true);
    const d: PackageData = {
      ...p,
      invoices: p.invoices.map((i) => ({ ...i, payable: tutar(), vat: tutar() })),
      expenses: p.expenses.map((e) => ({ ...e, amount: tutar() })),
      cash: p.cash.map((c) => ({ ...c, zTotal: tutar(), okcTotal: c.okcTotal === null ? null : tutar() })),
      vat: p.vat.map((v) => ({ ...v, total: tutar(), vat: tutar() })),
      fixed: p.fixed.map((f) => ({ ...f, monthly: tutar() })),
    };
    const eski = ozetTam(eskiPackageSummary(d));
    assert.equal(ozetTam(packageSummary(d)), eski, `paket ${n}: tekKurus verilmedi`);
    assert.equal(ozetTam(packageSummary({ ...d, tekKurus: false })), eski, `paket ${n}: tekKurus false`);
    if (ozetTam(packageSummary({ ...d, tekKurus: true })) !== eski) ayrilan++;
  }
  // Aynı paketler tek kuruş kuralıyla (sürüm 2) en az birkaç yerde ayrılır: fikstür kurala duyarlı
  assert.ok(ayrilan > 30, `tek kuruşta yalnız ${ayrilan} paket ayrıldı`);
});

// ------------------------------------------------------------------ Sürüm ≥ 2: motorun yuvarlanmış değeri, toplamlar tamsayı kuruşta

const SURUM2_EXTRAS: ExportExtras = { investments: seed2.investments.map(investmentSeed), findings: seed2.findings, now: new Date("2027-02-10T10:00:00Z"), cari: SINIR_CARI };
/** Fikstürün veri kümesi, sınır faturalarıyla (yarım kuruşlu net, tevkifat, panelde ödenen) */
const sinirli = (ds: Dataset): Dataset => ({ ...ds, invoices: [...ds.invoices, ...SINIR_FATURALARI.map((x, i) => ({ ...x, id: 20_000 + i }))] });
const YIL = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);

/** Sekmenin satırı: B sütununda (ya da A'da) adı geçen; yoksa hata */
function satir(ws: ExcelJS.Worksheet, ad: string, sutun = 2): ExcelJS.Row {
  for (let r = 1; r <= ws.rowCount; r++) if (ws.getRow(r).getCell(sutun).value === ad) return ws.getRow(r);
  throw new Error(`${ws.name}: "${ad}" satırı yok`);
}
const deger = (cell: ExcelJS.Cell): number | null => {
  const v = cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.value;
  return typeof v === "number" ? v : null;
};
/** Tamsayı kuruş mu (yazılan değer kuruşun tam gösterimi) */
const kurustur = (v: number) => kurus(v) === v && Number.isInteger(toKurus(v));

/** Gelir-Gider sekmesinin satırları, sırasıyla, pnlRowDefs ile eşlenmiş */
function pnlSatirlari(model: Model, wb: ExcelJS.Workbook) {
  const ws = wb.getWorksheet("Gelir-Gider 2026")!;
  const start = satir(ws, "AÇIK GÜN SAYISI").number + 1;
  const rows: ExcelJS.Row[] = [];
  for (let r = start; r <= ws.rowCount; r++) if (ws.getRow(r).getCell(2).value) rows.push(ws.getRow(r));
  const defs = model.pnlRowDefs(YIL);
  assert.equal(rows.length, defs.length, "Gelir-Gider satır sayısı");
  return defs.map((d, i) => ({ def: d, row: rows[i] }));
}

test("tekKurusAt motorun sürüm bayrağıdır: sürümsüz her ay false, sürüm 2 ayında ve sonrasında true", () => {
  const ds = FIKSTURLER[0].ds;
  const yok = modelOf(ds);
  const var2 = modelOf(ds, 2);
  for (const ay of [...YIL, "2027-01", "2027-02"]) {
    assert.equal(yok.tekKurusAt(ay), false, ay);
    assert.equal(var2.tekKurusAt(ay), ay >= M, ay);
  }
  assert.equal(modelOf(ds, 3).tekKurusAt(M), true, "sürüm 3 de sürüm 2'nin kuralını taşır");
});

test("sürüm 2 fikstürleri, bütün yıl sürüm 2: Gelir-Gider sekmesinin her ay hücresi ekrandaki motor değeri, yıl sütunu tamsayı kuruşta Σ ay", () => {
  for (const f of FIKSTURLER) {
    const model = modelOf(f.ds, 2, "2026-01");
    const wb = buildWorkbook(model, M, SURUM2_EXTRAS);
    const calcs = YIL.map((m) => model.pnlMonth(m));
    let yilSinanan = 0;
    for (const { def, row } of pnlSatirlari(model, wb)) {
      YIL.forEach((m, j) => {
        const ekran = model.pnlValue(calcs[j], def.key).value;
        const hucre = row.getCell(3 + j).value;
        assert.equal(hucre ?? null, ekran, `${f.ad}: ${def.key} ${m}`);
      });
      const yil = deger(row.getCell(15));
      if (yil === null || def.format === "percent") continue;
      // Yıl sütunu panelin saydığı ayların (yearTotals) hücrelerinden: tamsayı kuruşta tam toplam, kayan nokta artığı yok
      const sayilan = calcs.filter((c) => c.month <= "2026-12" && (c.revenueNet !== null || c.revenueTotalNet !== null));
      const parcalar = sayilan.map((c) => model.pnlValue(c, def.key).value ?? 0);
      assert.ok(kurustur(yil), `${f.ad}: ${def.key} yıl ${yil} kuruş değil`);
      assert.equal(yil, sumKurus(parcalar), `${f.ad}: ${def.key} yıl`);
      yilSinanan++;
    }
    assert.ok(yilSinanan > 20, `${f.ad}: yalnız ${yilSinanan} yıl hücresi sınandı`);
  }
});

test("sürüm 2 yalnız M'den: yıl sütunu = sürüm 1 aylarının ham toplamı + sürüm 2 aylarının tamsayı kuruş toplamı; sürümsüz model bugünkü ham toplam", () => {
  for (const f of FIKSTURLER) {
    for (const surum of [undefined, 2]) {
      const model = modelOf(f.ds, surum);
      const calcs = YIL.map((m) => model.pnlMonth(m)).filter((c) => c.revenueTotalNet !== null);
      for (const key of ["profit", "total:expenses", "commission:pos", "revenue"]) {
        const vals = calcs.map((c) => ({ m: c.month, v: model.pnlValue(c, key).value ?? 0 }));
        const eski = vals.filter((x) => !model.tekKurusAt(x.m)).reduce((a, x) => a + x.v, 0);
        const yeni = vals.filter((x) => model.tekKurusAt(x.m)).map((x) => x.v);
        const beklenenYil = surum === undefined ? vals.reduce((a, x) => a + x.v, 0) : eski + sumKurus(yeni);
        assert.ok(Object.is(pnlYearTotal(model, calcs, key), beklenenYil), `${f.ad} sürüm ${surum ?? 1}: ${key}`);
      }
    }
  }
});

test("sürüm 2: Faturalar'ın Net, tevkifat, panelde ödenen ve tedarikçiye ödenen KDV hücreleri kuruş; TOPLAM her sütunda hücrelerin tamsayı kuruş toplamı", () => {
  const model = modelOf(sinirli(FIKSTURLER[0].ds), 2, "2026-01");
  const ws = buildWorkbook(model, M, SURUM2_EXTRAS).getWorksheet("Faturalar")!;
  const head = ws.getRow(1);
  const col = (ad: string) => {
    for (let c = 1; c <= ws.columnCount; c++) if (head.getCell(c).value === ad) return c;
    throw new Error(`Faturalar: ${ad} sütunu yok`);
  };
  const tot = satir(ws, "TOPLAM", 1);
  const son = tot.number - 2;
  for (const ad of ["Mal/hizmet tutarı", "İskonto", "Net (KDV hariç)", "KDV", "Ödenecek (KDV dahil)", "Kalan borç", "Panelde ödenen", "Tevkifat (KDV-2)", "Tedarikçiye ödenen KDV"]) {
    const c = col(ad);
    const hucreler: number[] = [];
    for (let r = 2; r <= son; r++) {
      const v = deger(ws.getRow(r).getCell(c));
      if (v !== null) hucreler.push(v);
    }
    const toplam = deger(tot.getCell(c))!;
    assert.ok(kurustur(toplam), `${ad}: TOPLAM ${toplam} kuruş değil`);
    assert.equal(toplam, sumKurus(hucreler), `${ad}: TOPLAM`);
    if (["Net (KDV hariç)", "Panelde ödenen", "Tevkifat (KDV-2)", "Tedarikçiye ödenen KDV"].includes(ad)) {
      for (const v of hucreler) assert.ok(kurustur(v), `${ad}: ${v} kuruş değil`);
    }
  }
  // Sınır faturaları: 100,005'in neti tek kuruşta 100,01 (sıfırdan uzağa), −10,125'in −10,13
  const nc = col("Net (KDV hariç)");
  const netler: number[] = [];
  for (let r = 2; r <= son; r++) netler.push(deger(ws.getRow(r).getCell(nc)) ?? Number.NaN);
  assert.ok(netler.includes(100.01) && netler.includes(-10.13) && netler.includes(1.01));
});

test("sürüm 2: Aylık Alımlar'ın ay hücresi Faturalar'ın Net hücrelerinin tamsayı kuruş toplamı; satır ve sütun toplamları hücrelerin tam toplamı", () => {
  const model = modelOf(sinirli(FIKSTURLER[0].ds), 2, "2026-01");
  const wb = buildWorkbook(model, M, SURUM2_EXTRAS);
  const al = wb.getWorksheet("Aylık Alımlar")!;
  const months = [...new Set(model.ds.invoices.map((i) => i.date.slice(0, 7)))].sort();
  const toplamSatiri = satir(al, "TOPLAM", 1).number;
  const kategoriler: ExcelJS.Row[] = [];
  for (let r = 2; r < toplamSatiri; r++) kategoriler.push(al.getRow(r));
  assert.ok(kategoriler.length > 5);
  for (const row of kategoriler) {
    const cat = String(row.getCell(1).value);
    const hucreler = months.map((m, j) => {
      const v = deger(row.getCell(2 + j))!;
      const netler = model.ds.invoices.filter((i) => i.category === cat && i.date.startsWith(m)).map((i) => kurus(i.amount - i.discount));
      assert.equal(v, sumKurus(netler), `${cat} ${m}`);
      return v;
    });
    assert.equal(deger(row.getCell(2 + months.length)), sumKurus(hucreler), `${cat}: Toplam`);
  }
  const top = al.getRow(toplamSatiri);
  months.forEach((m, j) => {
    const v = deger(top.getCell(2 + j))!;
    assert.ok(kurustur(v));
    assert.equal(v, sumKurus(kategoriler.map((r) => deger(r.getCell(2 + j)) ?? 0)), `TOPLAM ${m}`);
  });
  assert.equal(deger(top.getCell(2 + months.length)), sumKurus(months.map((_, j) => deger(top.getCell(2 + j))!)), "TOPLAM'ın toplamı");
});

test("sürüm 2: Ürün Kârlılık ve Cari hareketleri TOPLAM'ı satırların tamsayı kuruş toplamı; dosyanın ayı sürüm 1 ise bugünkü gibi", () => {
  for (const [surum, tek] of [[2, true], [undefined, false]] as const) {
    const model = modelOf(sinirli(FIKSTURLER[0].ds), surum, "2026-01");
    const wb = buildWorkbook(model, M, SURUM2_EXTRAS);
    const cari = wb.getWorksheet("Cari hareketleri")!;
    const tot = satir(cari, "TOPLAM", 1);
    for (const [c, alan] of [[5, "debt"], [6, "payment"]] as const) {
      const parca = SINIR_CARI.map((r) => r[alan] ?? 0);
      const v = deger(tot.getCell(c))!;
      assert.ok(Object.is(v, tek ? sumKurus(parca) : Math.round(parca.reduce((a, b) => a + b, 0) * 100) / 100), `cari ${alan} sürüm ${surum ?? 1}`);
    }
    const uk = wb.getWorksheet("Ürün Kârlılık")!;
    const son = uk.getRow(uk.rowCount);
    assert.equal(son.getCell(1).value, "TOPLAM");
    const mpCol = 16;
    const parca: number[] = [];
    for (let r = 2; r < uk.rowCount - 1; r++) parca.push(deger(uk.getRow(r).getCell(mpCol)) ?? 0);
    const mp = deger(son.getCell(mpCol))!;
    assert.ok(Object.is(mp, tek ? sumKurus(parca) : Math.round(parca.reduce((a, b) => a + b, 0) * 100) / 100), `ürün brüt kârı sürüm ${surum ?? 1}`);
  }
});

test("sürüm 2: muhasebe paketinin toplamları satırların tamsayı kuruş toplamı (özet, sekmelerin TOPLAM'ı, oran oran KDV); satır tutarları geldiği gibi", async () => {
  const model = modelOf(sinirli(FIKSTURLER[0].ds), 2);
  const p: PackageData = { ...paketVerisi(model, M, true), tekKurus: model.tekKurusAt(M) };
  assert.equal(p.tekKurus, true);
  const s = packageSummary(p);
  const sayilan = p.invoices.filter((i) => !i.held);
  assert.equal(s.invoicePayable, sumKurus(sayilan.map((i) => i.payable)));
  assert.equal(s.invoiceVat, sumKurus(sayilan.map((i) => i.vat)));
  assert.equal(s.expenseTotal, sumKurus(p.expenses.map((e) => e.amount)));
  assert.equal(s.zTotal, sumKurus(p.cash.map((c) => c.zTotal)));
  assert.equal(s.okcTotal, sumKurus(p.cash.map((c) => c.okcTotal ?? 0)));
  assert.equal(s.fixedMonthly, sumKurus(p.fixed.map((f) => f.monthly)));
  for (const v of s.vatByRate) {
    const satirlar = p.vat.filter((x) => x.rate === v.rate);
    assert.equal(v.total, sumKurus(satirlar.map((x) => x.total)));
    assert.equal(v.vat, sumKurus(satirlar.map((x) => x.vat)));
  }
  for (const v of [s.invoicePayable, s.invoiceVat, s.expenseTotal, s.zTotal, s.okcTotal, s.fixedMonthly, ...s.vatByRate.flatMap((x) => [x.total, x.vat])]) assert.ok(kurustur(v), `${v}`);
  // Aynı paket sürüm 1 kuralıyla en az bir toplamda ayrılır (fikstür kurala duyarlı)
  assert.notEqual(ozetTam(packageSummary({ ...p, tekKurus: false })), ozetTam(s));

  // Çalışma kitabı: her sekmenin TOPLAM satırı o sütunun satırlarının tamsayı kuruş toplamı (Faturalar'da karar bekleyen hariç)
  const wb = buildPackageWorkbook(p);
  const sinanan: string[] = [];
  for (const ad of ["Faturalar", "Harcamalar", "Kasa raporları", "Z KDV dökümü", "Sabit giderler"]) {
    const ws = wb.getWorksheet(ad)!;
    const tot = satir(ws, "TOPLAM", 1);
    for (let c = 2; c <= ws.columnCount; c++) {
      const t = deger(tot.getCell(c));
      if (t === null) continue;
      const parca: number[] = [];
      for (let r = 4; r < tot.number; r++) {
        if (ad === "Faturalar" && p.invoices[r - 4]?.held) continue;
        const v = deger(ws.getRow(r).getCell(c));
        if (v !== null) parca.push(v);
      }
      assert.ok(kurustur(t), `${ad} sütun ${c}: ${t}`);
      assert.equal(t, sumKurus(parca), `${ad} sütun ${c}`);
      sinanan.push(`${ad}:${c}`);
    }
  }
  assert.ok(sinanan.length >= 15, `yalnız ${sinanan.length} TOPLAM hücresi sınandı`);
  // Satır tutarları geldiği gibi: paket kendi yuvarlamasını yapmaz
  const harc = wb.getWorksheet("Harcamalar")!;
  assert.equal(deger(harc.getRow(4).getCell(4)), p.expenses[0].amount);
  assert.equal(deger(wb.getWorksheet("Kasa raporları")!.getRow(4).getCell(4)), p.cash[0].zTotal);
});

test("muhasebe paketinin yükleyicisi ayın kuralını motordan verir (tekKurusAt); paket ve çalışma kitabı sürüme yalnız bu bayrakla bakar", () => {
  const src = (p: string) => readFileSync(join(root, p), "utf8");
  assert.match(src("src/server/muhasebe/paket.ts"), /tekKurus: model\.tekKurusAt\(month\)/);
  for (const p of ["src/lib/muhasebe/paket.ts", "src/app/api/export/workbook.ts"]) {
    const s = src(p);
    assert.match(s, /from "(\.\.\/)+(lib\/)?money"/, `${p}: money.ts'ten yuvarlar`);
    assert.doesNotMatch(s, /Math\.round\([^\n]*\*\s*100\s*\)\s*\/\s*100/, `${p}: yerel yuvarlama kaldı`);
  }
});

// ------------------------------------------------------------------ İnceleme bulguları (EX1 PR 11c)

/** Aylık Alımlar'ın satırı (A sütununda adı geçen), yoksa null */
function satirVarsa(ws: ExcelJS.Worksheet, ad: string): ExcelJS.Row | null {
  for (let r = 1; r <= ws.rowCount; r++) if (ws.getRow(r).getCell(1).value === ad) return ws.getRow(r);
  return null;
}
const KALEM = "Kalem kalem: mal alışına geçen (karışık faturalar)";

test("bulgu 1, sürüm 2: yarım kuruşlu tek mal faturasında 'Kalem kalem' satırı çıkmaz; Mal maliyeti Gelir-gider'in mal alımına (motorun purchase:* hücreleri) eşit", () => {
  const yarim: Invoice = { id: 30_000, date: "2026-10-03", supplier: "Yarım", description: null, invoiceNo: "Y-1", category: "Ambalaj", amount: 100.005, discount: 0, payable: 120.006, unpaid: false, note: null };
  const temel = FIKSTURLER[0].ds;
  for (const [surum, tek] of [[2, true], [undefined, false]] as const) {
    const once = modelOf(temel, surum, "2026-01");
    const model = modelOf({ ...temel, invoices: [...temel.invoices, yarim] }, surum, "2026-01");
    const al = buildWorkbook(model, M, SURUM2_EXTRAS).getWorksheet("Aylık Alımlar")!;
    const alOnce = buildWorkbook(once, M, SURUM2_EXTRAS).getWorksheet("Aylık Alımlar")!;
    const months = [...new Set(model.ds.invoices.map((i) => i.date.slice(0, 7)))].sort();
    const j = months.indexOf("2026-10");
    assert.ok(j >= 0);
    // Kalem kalem satırı faturadan önceki haliyle aynı (fatura mal kategorisinde, kalem kalem farkı yok)
    const kOnce = satirVarsa(alOnce, KALEM);
    const k = satirVarsa(al, KALEM);
    assert.equal(k === null, kOnce === null, `sürüm ${surum ?? 1}: sahte 'Kalem kalem' satırı`);
    if (k && kOnce) assert.equal(deger(k.getCell(2 + j)), deger(kOnce.getCell(2 + j)), `sürüm ${surum ?? 1}: Ekim kalem kalem farkı`);
    const mal = al.getRow(satirVarsa(al, KALEM) ? k!.number + 1 : satir(al, "TOPLAM", 1).number + 1);
    assert.match(String(mal.getCell(1).value), /^Mal maliyeti/);
    months.forEach((m, jj) => {
      const v = deger(mal.getCell(2 + jj))!;
      const cells = [...model.pnlMonth(m).cells].filter(([key]) => key.startsWith("purchase:")).map(([, c]) => (c.value as number) ?? 0);
      const panel = tek ? sumKurus(cells) : Math.round(model.goodsPurchases(m) * 100) / 100;
      assert.equal(v, panel, `sürüm ${surum ?? 1}: Mal maliyeti ${m}`);
      assert.equal(mal.getCell(2 + jj).note, undefined, `sürüm ${surum ?? 1}: ${m} iç denetim notu`);
    });
    // Ekim'in mal alımı: sürüm 2'de 100,005 motorda 100,01 (sıfırdan uzağa), kitap da aynı
    if (tek) assert.equal(model.pnlValue(model.pnlMonth("2026-10"), "purchase:Yarım").value, 100.01);
  }
});

test("bulgu 2: Gelir-gider yıl sütunu ekran ve çalışma kitabında aynı yardımcıdan (aylarToplami); kuruş altı elle girişte ikisi 1 kuruş ayrışmaz", () => {
  const temel = FIKSTURLER[0].ds;
  const elle = [
    { month: "2026-08", rowKey: "fixed:1", amount: 80_000.123, note: "elle" },
    { month: "2026-09", rowKey: "fixed:1", amount: 80_000.123, note: "elle" },
  ];
  const ds: Dataset = { ...temel, pnlEntries: [...temel.pnlEntries.filter((e) => !(e.rowKey === "fixed:1" && (e.month === "2026-08" || e.month === "2026-09"))), ...elle] };
  for (const [surum, tek] of [[2, true], [undefined, false]] as const) {
    const model = modelOf(ds, surum, "2026-01");
    const calcs = YIL.map((m) => model.pnlMonth(m)).filter((c) => c.revenueTotalNet !== null);
    const vals = calcs.map((c) => model.pnlValue(c, "fixed:1").value ?? 0);
    const yil = pnlYearTotal(model, calcs, "fixed:1")!;
    // Ekranın totalOf'u da aylarToplami(model.tekKurusAt, …): aynı girdiyle aynı sonuç
    assert.ok(Object.is(yil, aylarToplami(model.tekKurusAt, calcs.map((c, i) => ({ month: c.month, v: vals[i] })))));
    if (tek) assert.equal(yil, sumKurus(vals), "sürüm 2: yıl sütunu hücrelerin tamsayı kuruş toplamı");
    else assert.ok(Object.is(yil, vals.reduce((a, b) => a + b, 0)), "sürüm 1: bugünkü ham toplam, bit düzeyinde");
  }
  // Sürüm 1 dalı bugünkü ekran toplamıyla bit düzeyinde aynı (sıra korunur), karışıkta iki dalın toplamı
  const xs = [0.1, 0.2, 80_000.123, -0.125, 1.005];
  const parts = xs.map((v, i) => ({ month: `2026-0${i + 1}`, v }));
  assert.ok(Object.is(aylarToplami(() => false, parts), xs.reduce((a, b) => a + b, 0)));
  assert.equal(aylarToplami(() => true, parts), sumKurus(xs));
  assert.ok(Object.is(aylarToplami((m) => m >= "2026-03", parts), 0.1 + 0.2 + sumKurus(xs.slice(2))));
  // Ekran ve çalışma kitabı tek kaynaktan (EX1 PR 6: engine.ts › pnlYearValue), o da yardımcıyı kullanır (kaynak denetimi)
  const sayfa = readFileSync(join(root, "src/app/panel/gelir-gider/page.tsx"), "utf8");
  const totalOf = sayfa.slice(sayfa.indexOf("const totalOf ="), sayfa.indexOf("const fixedNames"));
  assert.match(totalOf, /pnlYearValue\(/, "totalOf: tek kaynak");
  assert.doesNotMatch(totalOf, /\.reduce\(/, "totalOf: ham reduce kaldı");
  const motor = readFileSync(join(root, "src/lib/calc/engine/model.ts"), "utf8");
  const yil = motor.slice(motor.indexOf("export function pnlYearValue("), motor.indexOf("\n}\n", motor.indexOf("export function pnlYearValue(")));
  assert.equal((yil.match(/aylarToplami\(model\.tekKurusAt,/g) ?? []).length, 2, "pnlYearValue: ciro ve satır toplamı aylarToplami ile");
  assert.doesNotMatch(yil, /\.reduce\(/, "pnlYearValue: ham reduce kaldı");
});
