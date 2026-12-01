// Kapalı ay çıpası: başlangıç verisinin bütün aylarının BUGÜNKÜ motor çıktısı, tamsayı kuruşla tam eşitlik.
//
// Neden: tests/golden.json eski tablonun hesapladığı değerleri bağıl 1e-6 eşikle karşılaştırır; 0,01 ₺'lik bir yuvarlama
// kayması bu eşikten geçer. Burada beklenen değerler golden.json'dan değil, motorun bugünkü çıktısından üretildi
// (tests/fixtures/kapali-ay-cipasi.json) ve para tutarları tamsayı kuruş olarak (Math.round(x × 100)) birebir
// karşılaştırılır. Yarım kuruş sınırındaki tutarlar (|x × 100 − ⌊x × 100⌋ − 0,5| < 1e-3) ayrıca 4 ondalıkla sabitlenir:
// yuvarlama yönü değişirse tamsayı kuruş kayar, 4 ondalık da hangi tutardan yuvarlandığını gösterir. Oranlar (maliyet
// oranı, marj, pay) göreli 1e-9 ile, adet ve gün sayıları tam eşitlikle karşılaştırılır.
//
// Kapsam (iki KDV kipinde: hizmet KDV'si satış KDV'siyle aynı, ve varsayılan %20): her ayın Gelir-gider hücreleri,
// bölüm toplamları, POS komisyonu, ciro (KDV hariç) ve KDV'si, giderler, kâr; Satışlar'ın satır komisyonu, maliyeti ve
// brüt kârı; panel toplamları; muhasebe paketinin özeti (packageSummary); çalışma kitabının Gelir-gider ve Faturalar
// sekmelerinin sayı hücreleri.
//
// Saate ve takvime bağlı değildir: ay "bugün" olarak sabitlenir (ds.currentMonth), çalışma kitabına sabit an verilir,
// tarih hücreleri karşılaştırılmaz ve son testte Date başka bir güne alınıp aynı rakamlar doğrulanır (TA1 dersi).
//
// Bu testin kırılması "kapalı ayın rakamı değişti" demektir. Eşiği gevşetmeyin ve beklenen değeri düzeltmeyin: önce farkın
// nedenini bulun. Rakamı değiştiren bir hesap kuralı bilerek, ay bazlı sürümle ve sahibin onayıyla getiriliyorsa, kapalı
// aylar eski değerde kalmalıdır; yeni kuralın aylarına ayrı bir bölüm eklenir.
// Beklenen dosyayı yeniden üretmek (yalnız yukarıdaki gibi bilinçli bir değişiklikten sonra, farkı okuyarak):
//   KAPALI_AY_CIPASI_YAZ=1 npx tsx --test tests/kapali-ay-cipasi.test.ts
// Çalıştırma: npx tsx --test tests/kapali-ay-cipasi.test.ts

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";

import ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { createModel, fixedMonthly, type Model } from "../src/lib/calc/engine";
import { dashboard } from "../src/lib/calc/insights";
import { roundedPurchaseVat } from "../src/lib/kdv";
import { packageSummary, type PackageData } from "../src/lib/muhasebe/paket";
import { datasetFromSeed, investmentSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const DOSYA = join(root, "tests/fixtures/kapali-ay-cipasi.json");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));

/** Modelin "bugün" ayı: başlangıç verisinin bütün ayları geçmişte kalır (saate bağlı değil) */
const BUGUN_AY = "2026-12";
/** Çalışma kitabının sabit anı ve seçili ayı */
const KITAP_ANI = new Date("2026-12-01T09:00:00Z");
const KITAP_AYI = "2026-10";
const AYLAR = data.months.map((m) => m.month);

type Tur = "para" | "oran" | "adet";
interface Olcum {
  tur: Tur;
  /** para: tamsayı kuruş; oran: 12 anlamlı hane; adet: olduğu gibi; para4: 4 ondalık (yarım kuruş sınırı) */
  deger: number | null;
}
type Olcumler = Map<string, Olcum>;

/** -0 sıfıra çevrilir (JSON'da ve strict eşitlikte farklı görünür) */
const sifirla = (v: number) => v + 0;
const kurusOf = (v: number) => sifirla(Math.round(v * 100));
/** Yarım kuruş sınırı: tutar, kuruşun yarısına 1e-5 ₺ yaklaşıkta */
const yarimKurusMu = (v: number) => {
  const k = v * 100;
  return Math.abs(k - Math.floor(k) - 0.5) < 1e-3;
};

function ekle(o: Olcumler, yol: string, tur: Tur, v: number | null | undefined) {
  assert.ok(!o.has(yol), `yol iki kez yazıldı: ${yol}`);
  if (v === null || v === undefined) return void o.set(yol, { tur, deger: null });
  assert.ok(Number.isFinite(v), `${yol}: sonlu sayı değil (${v})`);
  if (tur === "para") {
    o.set(yol, { tur, deger: kurusOf(v) });
    if (yarimKurusMu(v)) o.set(`${yol}#4`, { tur: "para", deger: sifirla(Number(v.toFixed(4))) });
  } else if (tur === "oran") o.set(yol, { tur, deger: sifirla(Number(v.toPrecision(12))) });
  else o.set(yol, { tur, deger: sifirla(v) });
}

/** Nesnenin içinden yol: "a.b.c" (yoksa null) */
function icinden(obj: unknown, yol: string): number | null {
  let x: unknown = obj;
  for (const k of yol.split(".")) {
    if (x === null || x === undefined || typeof x !== "object") return null;
    x = (x as Record<string, unknown>)[k];
  }
  return typeof x === "number" ? x : null;
}

const PARA = "para" as const;
const ORAN = "oran" as const;
const ADET = "adet" as const;

/** Panel (Genel bakış) toplamlarından sabitlenen alanlar */
const PANEL: [string, Tur][] = [
  ["theoretical.netSales", PARA],
  ["theoretical.posNetSales", PARA],
  ["theoretical.discountsNet", PARA],
  ["theoretical.material", PARA],
  ["theoretical.commission", PARA],
  ["theoretical.grossProfit", PARA],
  ["theoretical.posGrossProfit", PARA],
  ["theoretical.fixed.personel", PARA],
  ["theoretical.fixed.faturalar", PARA],
  ["theoretical.fixed.kira", PARA],
  ["theoretical.fixed.genel", PARA],
  ["theoretical.fixedTotal", PARA],
  ["theoretical.netProfit", PARA],
  ["theoretical.netProfitStandard", PARA],
  ["actual.revenue", PARA],
  ["actual.revenueNet", PARA],
  ["actual.revenueTotalNet", PARA],
  ["actual.cogs", PARA],
  ["actual.purchases", PARA],
  ["actual.personel", PARA],
  ["actual.faturalar", PARA],
  ["actual.kira", PARA],
  ["actual.genel", PARA],
  ["actual.komisyon", PARA],
  ["actual.expenses", PARA],
  ["actual.profit", PARA],
  ["fixedMonth.total", PARA],
  ["fixedStandardTotal", PARA],
  ["breakEvenDaily", PARA],
  ["breakEven.monthly", PARA],
  ["breakEven.daily", PARA],
  ["dailyAvg", PARA],
  ["dailyPosAvg", PARA],
  ["dailyAvgDays", ADET],
  ["grossRatio", ORAN],
  ["breakEvenProgress", ORAN],
  ["recipeCostRatio", ORAN],
  ["invoiceCostRatio", ORAN],
  ["lowProfitCount", ADET],
  ["attentionCount", ADET],
];

/** Satışlar'ın ay toplamları */
const SATIS_TOPLAM: [string, Tur][] = [
  ["qty", ADET],
  ["revenue", PARA],
  ["net", PARA],
  ["cost", PARA],
  ["commission", PARA],
  ["grossProfit", PARA],
  ["matchedNet", PARA],
  ["matchedCost", PARA],
  ["serviceRevenue", PARA],
  ["margin", ORAN],
  ["avgCostRatio", ORAN],
];

/** Satışlar'ın satır alanları */
const SATIS_SATIR: [string, Tur][] = [
  ["net", PARA],
  ["cost", PARA],
  ["commission", PARA],
  ["grossProfit", PARA],
  ["margin", ORAN],
];

/** Muhasebe paketinin özeti (tests/muhasebe-paketi.test.ts'in sınadığı saf işlev) */
function paketVerisi(model: Model, ay: string): PackageData {
  return {
    month: ay,
    scope: "Bütün şubeler",
    createdAt: KITAP_ANI,
    closed: null,
    // Başlangıç verisinin faturalarında KDV tutarı yok (vat alanı boş = 0). Paketin KDV'si yükleyicideki gibi
    // roundedPurchaseVat'tan (src/server/muhasebe/paket.ts; EX1 PR 5): ödenecek − net, çalışma kitabının Faturalar sekmesiyle aynı
    invoices: model.ds.invoices
      .filter((i) => i.date.startsWith(ay))
      .map((i) => ({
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
      })),
    expenses: [],
    cash: [],
    vat: [],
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

/** Çalışma kitabı hücresinin değeri; formülse önbellekteki sonuç (tarih hücreleri sayı değildir, atlanır) */
function hucreSayisi(cell: ExcelJS.Cell): number | null {
  const v = cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.value;
  return typeof v === "number" ? v : null;
}

/** Bir KDV kipinin bütün ölçümleri: "<ay>|<alan>" yollarıyla */
function olc(kip: "tek" | "hizmet"): Olcumler {
  const ds = datasetFromSeed(data);
  ds.currentMonth = BUGUN_AY;
  // "tek": hizmet satışı da satış KDV'siyle (eski tablonun varsayımı); "hizmet": varsayılan hizmet KDV'si (%20)
  if (kip === "tek") ds.settings = { ...ds.settings, kdvHizmet: ds.settings.kdv };
  const model = createModel(ds);
  const o: Olcumler = new Map();

  for (const ay of AYLAR) {
    // ---- Gelir-gider
    const pm = model.pnlMonth(ay);
    for (const k of [...pm.cells.keys()].sort()) ekle(o, `${ay}|pnl|${k}`, PARA, pm.cells.get(k)!.value);
    ekle(o, `${ay}|pnl|~acikGun`, ADET, pm.openDays);
    ekle(o, `${ay}|pnl|~gunOrani`, ORAN, pm.ratio);
    for (const k of ["purchases", "opening", "closing", "cogs", "expenses", "revenue", "serviceRevenue", "revenueNet", "revenueTotalNet", "profit"] as const) {
      ekle(o, `${ay}|pnl|~${k}`, PARA, pm[k]);
    }
    for (const k of Object.keys(pm.sections).sort()) ekle(o, `${ay}|pnl|~bolum.${k}`, PARA, pm.sections[k as keyof typeof pm.sections]);
    ekle(o, `${ay}|pnl|~isletmeGeneli`, PARA, pm.shared.total);
    const pos = model.posNet(ay);
    ekle(o, `${ay}|pnl|~posNet`, PARA, pos?.net);
    ekle(o, `${ay}|pnl|~vat`, PARA, pos?.vat);

    // ---- Satışlar
    const s = model.monthSales(ay);
    for (const [k, tur] of SATIS_TOPLAM) ekle(o, `${ay}|satis|~${k}`, tur, icinden(s, k));
    s.lines.forEach((l, i) => {
      const ad = `${String(i).padStart(3, "0")} ${l.line.posName}`;
      for (const [k, tur] of SATIS_SATIR) ekle(o, `${ay}|satis|${ad}|${k}`, tur, icinden(l, k));
    });

    // ---- Panel toplamları
    const d = dashboard(model, ay);
    for (const [k, tur] of PANEL) ekle(o, `${ay}|panel|${k}`, tur, icinden(d, k));

    // ---- Muhasebe paketi
    const p = packageSummary(paketVerisi(model, ay));
    for (const k of ["invoices", "heldInvoices", "expenses", "cashDays"] as const) ekle(o, `${ay}|paket|${k}`, ADET, p[k]);
    for (const k of ["invoicePayable", "invoiceVat", "expenseTotal", "zTotal", "okcTotal", "fixedMonthly"] as const) ekle(o, `${ay}|paket|${k}`, PARA, p[k]);
    ekle(o, `${ay}|paket|vatByRate`, ADET, p.vatByRate.length);
  }

  // ---- Çalışma kitabı: Gelir-gider ve Faturalar sekmelerinin sayı hücreleri (satır:sütun)
  const wb = buildWorkbook(model, KITAP_AYI, { investments: data.investments.map(investmentSeed), findings: data.findings, now: KITAP_ANI });
  for (const ad of ["Gelir-Gider 2026", "Faturalar"]) {
    const ws = wb.getWorksheet(ad);
    assert.ok(ws, `sekme yok: ${ad}`);
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        const v = hucreSayisi(cell);
        if (v === null) return;
        // Yüzde biçimli hücre oran, gerisi para; Gelir-gider'in "açık gün sayısı" satırı (2. satır) adet
        const tur: Tur = /%/.test(String(cell.numFmt ?? "")) ? ORAN : ad === "Gelir-Gider 2026" && r === 2 ? ADET : PARA;
        ekle(o, `kitap|${ad}|${String(r).padStart(3, "0")}:${String(c).padStart(2, "0")}`, tur, v);
      });
    });
  }
  return o;
}

type Kayit = Record<string, number | null>;
const duz = (o: Olcumler): Kayit => Object.fromEntries([...o.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => [k, v.deger]));

/** Beklenen ile bulunan arasındaki bütün farklar (para ve adet tam eşit, oran göreli 1e-9) */
function farklar(bulunan: Olcumler, beklenen: Kayit): string[] {
  const fark: string[] = [];
  for (const [yol, { tur, deger }] of bulunan) {
    if (!(yol in beklenen)) {
      fark.push(`beklenende yok: ${yol} = ${deger}`);
      continue;
    }
    const b = beklenen[yol];
    if (deger === null || b === null) {
      if (deger !== b) fark.push(`${yol}: beklenen ${b}, bulunan ${deger}`);
    } else if (tur === "oran") {
      if (Math.abs(deger - b) > 1e-9 * Math.max(1, Math.abs(b))) fark.push(`${yol}: beklenen ${b}, bulunan ${deger}`);
    } else if (tur === "para" && !yol.endsWith("#4") && `${yol}#4` in beklenen && Math.abs(deger - b) <= 1) {
      // Yarım kuruş sınırı: Math.round yönü kayan nokta gürültüsüyle ±1 kuruş oynayabilir; asıl sabitleme 4 ondalıklı #4 kaydında
    } else if (deger !== b) {
      fark.push(`${yol}: beklenen ${b}, bulunan ${deger}${tur === "para" && !yol.endsWith("#4") ? ` (${(deger - b) / 100} ₺ fark)` : ""}`);
    }
  }
  for (const yol of Object.keys(beklenen)) if (!bulunan.has(yol)) fark.push(`bulunamadı: ${yol}`);
  return fark;
}

const KIPLER = ["tek", "hizmet"] as const;

if (process.env.KAPALI_AY_CIPASI_YAZ === "1") {
  const out: Record<string, Kayit> = {};
  for (const k of KIPLER) out[k] = duz(olc(k));
  const satirlar = KIPLER.map((k) => `  ${JSON.stringify(k)}: {\n${Object.entries(out[k]).map(([y, v]) => `    ${JSON.stringify(y)}: ${JSON.stringify(v)}`).join(",\n")}\n  }`);
  writeFileSync(DOSYA, `{\n${satirlar.join(",\n")}\n}\n`);
}
const beklenenler: Record<(typeof KIPLER)[number], Kayit> = JSON.parse(readFileSync(DOSYA, "utf8"));

function kontrol(kip: (typeof KIPLER)[number]) {
  const f = farklar(olc(kip), beklenenler[kip]);
  assert.equal(f.length, 0, `${f.length} değer çıpadan ayrıldı:\n${f.slice(0, 40).join("\n")}${f.length > 40 ? `\n… ve ${f.length - 40} fark daha` : ""}`);
}

test("kapalı aylar, hizmet KDV'si satış KDV'siyle aynı: bütün rakamlar tamsayı kuruşla çıpadaki gibi", () => {
  kontrol("tek");
});

test("kapalı aylar, varsayılan hizmet KDV'siyle (%20): bütün rakamlar tamsayı kuruşla çıpadaki gibi", () => {
  kontrol("hizmet");
});

test("çıpa dört ayın her bölümünü kapsar ve yarım kuruş sınırındaki tutarları 4 ondalıkla ayrıca sabitler", () => {
  assert.deepEqual(AYLAR, ["2026-07", "2026-08", "2026-09", "2026-10"], "başlangıç verisinin ayları");
  for (const kip of KIPLER) {
    const yollar = Object.keys(beklenenler[kip]);
    for (const ay of AYLAR) {
      for (const bolum of ["pnl", "satis", "panel", "paket"]) {
        assert.ok(yollar.some((y) => y.startsWith(`${ay}|${bolum}|`)), `${kip}: ${ay} ${bolum} yok`);
      }
    }
    assert.ok(yollar.some((y) => y.startsWith("kitap|Gelir-Gider 2026|")), `${kip}: Gelir-gider sekmesi yok`);
    assert.ok(yollar.some((y) => y.startsWith("kitap|Faturalar|")), `${kip}: Faturalar sekmesi yok`);
    assert.ok(yollar.some((y) => y.endsWith("|satis|~commission")), `${kip}: satış komisyonu yok`);
    assert.ok(yollar.some((y) => y.endsWith("|pnl|commission:pos")), `${kip}: POS komisyonu yok`);
    const yarim = yollar.filter((y) => y.endsWith("#4"));
    assert.ok(yarim.length > 0, `${kip}: yarım kuruş sınırında tutar yok sayıldı`);
    // Her 4 ondalıklı kayıt, tamsayı kuruşuyla birlikte durur ve ikisi aynı tutardan gelir
    for (const y of yarim) {
      const kurus = beklenenler[kip][y.slice(0, -2)];
      const d4 = beklenenler[kip][y];
      assert.ok(kurus !== null && d4 !== null, `${y}: boş`);
      assert.ok(Math.abs(d4! * 100 - Math.floor(d4! * 100) - 0.5) < 1e-3 + 1e-6, `${y}: yarım kuruş sınırında değil (${d4})`);
      assert.ok(Math.abs(kurus! - d4! * 100) <= 0.5 + 1e-6, `${y}: kuruş ile 4 ondalık uyuşmuyor`);
    }
  }
});

test("karşılaştırma gerçekten kuruşa duyarlı: 0,01 ₺ kayan para ve göreli 1e-9'dan büyük oran farkı yakalanır", () => {
  const bulunan = olc("hizmet");
  const sahte: Kayit = { ...beklenenler.hizmet };
  assert.deepEqual(farklar(bulunan, sahte), [], "kayma yokken fark yok");
  const para = [...bulunan].find(([y, v]) => y.endsWith("|pnl|~profit") && v.tur === "para" && v.deger !== null)!;
  assert.equal(farklar(bulunan, { ...sahte, [para[0]]: para[1].deger! + 1 }).length, 1, "1 kuruş farkı geçti");
  const oran = [...bulunan].find(([, v]) => v.tur === "oran" && v.deger !== null && v.deger !== 0)!;
  assert.equal(farklar(bulunan, { ...sahte, [oran[0]]: oran[1].deger! * (1 + 1e-6) }).length, 1, "oran farkı geçti");
  assert.equal(farklar(bulunan, { ...sahte, [oran[0]]: oran[1].deger! * (1 + 1e-11) }).length, 0, "kayan nokta gürültüsü yakalanmamalı");
  // Yarım kuruş sınırındaki tutarda ±1 kuruş yuvarlama gürültüsü sahte fark sayılmaz; 4 ondalık kaydı ve 2 kuruş yakalanır
  const yarim = [...bulunan].find(([y, v]) => !y.endsWith("#4") && `${y}#4` in sahte && v.deger !== null)!;
  assert.equal(farklar(bulunan, { ...sahte, [yarim[0]]: yarim[1].deger! + 1 }).length, 0, "yarım kuruşta ±1 kuruş gürültüsü sahte fark çıkardı");
  assert.equal(farklar(bulunan, { ...sahte, [yarim[0]]: yarim[1].deger! - 1 }).length, 0, "yarım kuruşta -1 kuruş gürültüsü sahte fark çıkardı");
  assert.equal(farklar(bulunan, { ...sahte, [yarim[0]]: yarim[1].deger! + 2 }).length, 1, "yarım kuruşta 2 kuruş farkı geçti");
  assert.equal(farklar(bulunan, { ...sahte, [`${yarim[0]}#4`]: sahte[`${yarim[0]}#4`]! + 0.0001 }).length, 1, "4 ondalık farkı geçti");
  assert.equal(kurusOf(0.125), 13, "Math.round(x × 100) tanımı: yarım kuruş yukarı");
  assert.equal(kurusOf(-0.001), 0, "-0 sıfıra çevrilir");
  assert.ok(Object.is(kurusOf(-0.001), 0));
  assert.ok(yarimKurusMu(0.125) && yarimKurusMu(1.005) && !yarimKurusMu(1.0));
});

test("saate ve takvime bağlı değil: tarih başka bir güne alınınca aynı rakamlar", () => {
  mock.timers.enable({ apis: ["Date"], now: new Date("2031-07-19T21:30:00Z") });
  try {
    assert.equal(new Date().getUTCFullYear(), 2031, "sahte saat etkin");
    kontrol("hizmet");
    kontrol("tek");
  } finally {
    mock.timers.reset();
  }
});
