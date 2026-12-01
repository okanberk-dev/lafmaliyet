// İlk kurulumda eski hesap tablosundan aktarılan verinin adları ve eski tablonun kalıntıları: kullanıcı "Excel" görmez,
// rakamlar aynı kalır (src/lib/import-labels.ts, Ayarlar › Oranlar'daki sayım KDV'leri, dışa aktarım).
// Çalıştırma: npx tsx --test tests/eski-veri-adlari.test.ts

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { vatForGroup } from "../src/app/panel/hammaddeler/form-helpers";
import { NAV_FOOTER, NAV_GROUPS, NAV_TREE } from "../src/components/panel/nav";
import { createModel } from "../src/lib/calc/engine";
import { stockVatSummary } from "../src/lib/calc/insights";
import type { Dataset } from "../src/lib/calc/types";
import { DEFAULT_SETTINGS, groupVatRate, PACKAGING_COUNT_GROUP, settingsFromRows } from "../src/lib/constants";
import { activityActionLabel, IMPORT_ACTIVITY_LABEL, IMPORT_AUTHOR_LABEL, IMPORTED_LABEL, importedPriceRow, INVOICE_SOURCE_LABEL, INVOICE_SOURCE_PHRASE, invoiceSourceLabel } from "../src/lib/import-labels";
import { datasetFromSeed, investmentSeed, SEED_DATA_FILE, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const close = (a: number, b: number, label: string, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${label}: ${a} ≠ ${b}`);

function dataset(): Dataset {
  const ds = datasetFromSeed(data);
  ds.currentMonth = "2026-10";
  return ds;
}

// ---------------------------------------------------------------- Adlar (veri değişmez)

test("faturanın kaynağı: 'excel' kaydı 'İçe aktarılmış (eski)' görünür; şemanın değerleri aynı", () => {
  assert.deepEqual(Object.keys(INVOICE_SOURCE_LABEL).sort(), ["excel", "manual", "parasut"]);
  assert.equal(INVOICE_SOURCE_LABEL.excel, "İçe aktarılmış (eski)");
  assert.equal(invoiceSourceLabel("excel"), IMPORTED_LABEL);
  assert.equal(invoiceSourceLabel("manual"), "Elle");
  assert.equal(invoiceSourceLabel("parasut"), "Paraşüt");
  assert.equal(invoiceSourceLabel(null), null);
  assert.equal(INVOICE_SOURCE_PHRASE.excel, "içe aktarılmış (eski)");
  for (const v of [...Object.values(INVOICE_SOURCE_LABEL), ...Object.values(INVOICE_SOURCE_PHRASE)]) assert.doesNotMatch(v, /excel/i);
});

test("fiyat geçmişinin ilk aktarım satırı ve işlem geçmişi eski adla kayıtlı olsa da yeni adla görünür", () => {
  const old = { id: 1, changedBy: "Excel", note: "Excel'den aktarıldı", packagePrice: 100 };
  const shown = importedPriceRow(old);
  assert.deepEqual(shown, { id: 1, changedBy: IMPORT_AUTHOR_LABEL, note: IMPORTED_LABEL, packagePrice: 100 });
  assert.equal(old.changedBy, "Excel", "kayıt değişmez");
  // Başka satır olduğu gibi (aynı nesne)
  const other = { changedBy: "Ayşe", note: "Paraşüt SUT-12" };
  assert.equal(importedPriceRow(other), other);
  assert.equal(activityActionLabel("Excel'den aktarım"), IMPORT_ACTIVITY_LABEL);
  assert.equal(activityActionLabel("Ayarlar"), "Ayarlar");
});

// ---------------------------------------------------------------- Sayım grubunun alış KDV'si (Ayarlar)

test("sayım gruplarının alış KDV'si ayardan; varsayılan eski sabitlerle aynı (ambalaj %20, gıda %1)", () => {
  assert.equal(DEFAULT_SETTINGS.alisKdvAmbalaj, 0.2);
  assert.equal(DEFAULT_SETTINGS.alisKdvGida, 0.01);
  assert.equal(groupVatRate(DEFAULT_SETTINGS, PACKAGING_COUNT_GROUP), 0.2);
  assert.equal(groupVatRate(DEFAULT_SETTINGS, "KAHVE & ÇAY"), 0.01);
  assert.equal(groupVatRate(DEFAULT_SETTINGS, null), 0.01);
  assert.equal(vatForGroup(PACKAGING_COUNT_GROUP), 0.2);
  // Satırı olmayan eski veritabanı varsayılanı okur; bozuk değer varsayılana döner
  const s = settingsFromRows([{ key: "alisKdvAmbalaj", value: 0.18 }, { key: "alisKdvGida", value: "bozuk" }]);
  assert.equal(s.alisKdvAmbalaj, 0.18);
  assert.equal(s.alisKdvGida, 0.01);
  assert.equal(settingsFromRows([{ key: "alisKdvGida", value: 2 }]).alisKdvGida, 0.01, "1'den büyük oran olmaz");
  assert.equal(settingsFromRows([]).alisKdvAmbalaj, 0.2);
});

test("sayımın KDV dahil değeri varsayılan ayarla eskisiyle aynı: listede olmayan kalem × 1,01, malzeme kendi KDV'siyle", () => {
  const ds = dataset();
  const esp = ds.ingredients.find((i) => i.name === "Espresso çekirdeği")!;
  ds.stockCounts.push({ month: "2026-09", ingredientId: esp.id, qty: 4, factor: 1000 });
  ds.stockExtras.push({ id: 1, month: "2026-09", name: "Peçete", unit: "PAKET", qty: 3, unitPrice: 12.5 });
  const sheet = createModel(ds).stockSheet("2026-09");
  const groupsVat = sheet.groups.reduce((a, g) => a + g.totalVatIncl, 0);
  close(sheet.totalVatIncl, groupsVat + 37.5 * 1.01, "KDV dahil toplam (eski formül)");
  const line = sheet.groups.flatMap((g) => g.lines).find((l) => l.ingredient.id === esp.id)!;
  close(line.amountVatIncl, line.amount * (1 + esp.vatRate), "malzeme kendi Alış KDV'siyle");
  const v = stockVatSummary(sheet, DEFAULT_SETTINGS);
  close(v.extras.totalVatIncl, 37.5 * 1.01, "ek kalem");
  close(v.totalVatIncl, sheet.totalVatIncl, "özet aynı toplam");
});

// ---------------------------------------------------------------- Dışa aktarım: Excel adı yok, kaynak yeni adla

/** Çalışma kitabındaki bütün metin: hücre değerleri, formül sonuçları, bağlantı adları ve notlar */
function workbookTexts(wb: ExcelJS.Workbook): string[] {
  const out: string[] = [];
  for (const ws of wb.worksheets) {
    out.push(ws.name);
    ws.eachRow({ includeEmpty: false }, (row) =>
      row.eachCell({ includeEmpty: false }, (c) => {
        const v = c.value as unknown;
        if (typeof v === "string") out.push(v);
        else if (v && typeof v === "object" && "result" in v && typeof (v as { result: unknown }).result === "string") out.push((v as { result: string }).result);
        const note = c.note as unknown;
        if (typeof note === "string") out.push(note);
        else if (note && typeof note === "object" && "texts" in note) out.push(((note as { texts: { text: string }[] }).texts ?? []).map((t) => t.text).join(""));
      }),
    );
  }
  return out;
}

test("dışa aktarım: hiçbir sekme, hücre ya da notta 'Excel' geçmez; içe aktarılmış fatura 'İçe aktarılmış (eski)'", () => {
  const ds = dataset();
  ds.invoices = ds.invoices.map((i, n) => ({ ...i, source: n === 0 ? ("excel" as const) : i.source }));
  // Açık günü eksik ay: eskiden standart sabit giderle ikinci bir net kâr satırı çıkardı
  ds.months = ds.months.map((m) => (m.month === "2026-09" ? { ...m, openDays: 24 } : m));
  const model = createModel(ds);
  const wb = buildWorkbook(model, "2026-09", { investments: data.investments.map(investmentSeed), findings: data.findings, now: new Date("2026-10-20T10:00:00Z") });
  const hits = workbookTexts(wb).filter((t) => /excel/i.test(t));
  assert.deepEqual(hits, []);
  // Faturalar › Kaynak
  const fa = wb.getWorksheet("Faturalar")!;
  const head = fa.getRow(1);
  let src = 0;
  head.eachCell((c, n) => {
    if (c.value === "Kaynak") src = n;
  });
  assert.ok(src > 0, "Kaynak sütunu");
  assert.equal(fa.getRow(2).getCell(src).value, "İçe aktarılmış (eski)");
  // Özet: reçeteye göre net kâr ve (fark varken) standart sabit giderle net kâr; eski tablonun adı geçmez (inceleme: rakam
  // kaldırılmaz, yalnız adı değişir)
  const oz = wb.getWorksheet("Özet")!;
  const netRows: string[] = [];
  oz.eachRow((r) => {
    const k = r.getCell(1).value;
    if (typeof k === "string" && /net kâr \/ zarar/i.test(k) && !/tahmini/i.test(k)) netRows.push(k);
  });
  assert.equal(netRows.length, 2);
  assert.ok(netRows.includes("Net kâr / zarar (standart sabit giderle)"));
  const t = model.monthSales("2026-09");
  assert.ok(t.lines.length > 0);
});

// ---------------------------------------------------------------- Menü ve ⌘K

test("menü öğelerinde eski tablonun sayfa adı yok", () => {
  const items = [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER, ...NAV_TREE.flatMap((n) => [n, ...(n.children ?? [])])];
  assert.ok(items.length > 20);
  for (const i of items) assert.equal(Object.hasOwn(i, "excel"), false, `${i.label}: excel alanı`);
});

// ---------------------------------------------------------------- Kaynakta kullanıcıya görünen metin

/** Yorumları atar (satır ve blok; JSX içindeki {/* … *\/} dahil) */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return walk(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

test("ekran, e-posta, asistan ve dışa aktarım kodunda 'Excel' metni kalmadı (ExcelJS kütüphanesi ve şema değeri hariç)", () => {
  const files = ["src/app", "src/components", "src/lib", "src/server"]
    .flatMap((d) => walk(join(root, d)))
    // Bilgi tabanı belgelerden üretilir (ayrı test). Başlangıç verisi uygulama ağacında değil (aşağıdaki test)
    .filter((f) => !f.endsWith(join("assistant", "knowledge-data.ts")));
  assert.ok(files.length > 300, "tarama dosya bulamadı");
  const bad: string[] = [];
  for (const f of files) {
    const code = stripComments(readFileSync(f, "utf8"));
    for (const m of code.matchAll(/Excel(?!JS)/g)) {
      const line = code.slice(code.lastIndexOf("\n", m.index) + 1, code.indexOf("\n", m.index));
      // Eski kayıtların kayıtlı değerleri (yalnız eşleştirme için; ekrana yeni adla çıkar)
      if (f.endsWith(join("lib", "import-labels.ts"))) continue;
      bad.push(`${f.slice(root.length + 1)}: ${line.trim()}`);
    }
  }
  assert.deepEqual(bad, []);
});

/** Yalnız yorumları verir (satır ve blok; dizgi içindeki "//" sayılmaz) */
const commentsOf = (src: string) => [...src.matchAll(/\/\*[\s\S]*?\*\/|(?<![:"'`\\])\/\/.*$/gm)].map((m) => m[0]);

/** İzinli yorumlar (src): eski kayıtların kayıtlı değerleri ve dışa aktarılan dosyayı anlatan cümleler */
const YORUMDA_EXCEL_IZINLI_SRC = ["lib/import-labels.ts", "lib/muhasebe/paket.ts", "app/api/export/workbook.ts"];

/**
 * tests/ yorumlarında "Excel" geçen, adları ve yorumları ayrı iş olarak (EX1 PR 4) düzeltilecek dosyalar. Yeni dosya
 * bu listeye eklenmez; bir dosyanın yorumları temizlenince buradan çıkarılır (aşağıdaki ikinci denetim bunu ister)
 */
const TEST_YORUMU_BEKLEYEN = [
  "ay-ayarlari-db.test.ts", "ay-ayarlari-ekranlar.test.ts", "ay-ayarlari.test.ts", "ay-sonu-kart.test.ts",
  "aylik-harcamalar.test.ts", "ayni-rakam.test.ts", "calc.test.ts", "cari-odemeler.test.ts", "cari-sabit.test.ts",
  "claude-araclar.test.ts", "dashboard-tasks.test.ts", "einvoice.test.ts", "ekim-sayimi.test.ts",
  "export-workbook.test.ts", "fatura-kalem-karsilastirma.test.ts", "fatura-kdv.test.ts", "fatura-sube.test.ts",
  "faturalar-belge.test.ts", "gelir-gider-komisyon.test.ts", "genel-bakis-dokum.test.ts",
  "genel-bakis-online.test.ts", "hammaddeler-dokum.test.ts", "history.test.ts", "insights.test.ts",
  "invoices.test.ts", "isletme-geneli.test.ts", "kasa-ay-bilgisi.test.ts", "kira-stopaj.test.ts", "komisyon.test.ts",
  "mal-maliyeti.test.ts", "menu-maliyet.test.ts", "mobil-genel.test.ts", "nakit-plani.test.ts", "parasut.test.ts",
  "pompa.test.ts", "price-impact.test.ts", "satis-donemi.test.ts", "satislar-dokum.test.ts", "satislar.test.ts",
  "sayfa-basligi.test.ts", "sayim-deger-db.test.ts", "sayim-deger.test.ts", "sayim-ekle.test.ts",
  "sayim-tutarlilik.test.ts", "settings-impact.test.ts", "stok-fifo.test.ts", "sube-kapsam-c.test.ts",
  "sube-su-maliyeti.test.ts", "tedarikciler.test.ts", "urunler.test.ts", "yardim.test.ts",
  "yedek-geri-yukleme.test.ts", "zam-etkisi.test.ts", "zayi-oranlari.test.ts",
];

/** Bekleyen dosyaların bugünkü 'Excel' yorum satırı sayısı: üst sınır, yalnız azalır */
const TEST_YORUMU_SAYI_SINIRI: Record<string, number> = { "ay-ayarlari-db.test.ts": 1, "ay-ayarlari-ekranlar.test.ts": 1, "ay-ayarlari.test.ts": 4, "ay-sonu-kart.test.ts": 1, "aylik-harcamalar.test.ts": 2, "ayni-rakam.test.ts": 3, "calc.test.ts": 7, "cari-odemeler.test.ts": 1, "cari-sabit.test.ts": 1, "claude-araclar.test.ts": 1, "dashboard-tasks.test.ts": 2, "einvoice.test.ts": 1, "ekim-sayimi.test.ts": 3, "export-workbook.test.ts": 11, "fatura-kalem-karsilastirma.test.ts": 3, "fatura-kdv.test.ts": 2, "fatura-sube.test.ts": 1, "faturalar-belge.test.ts": 1, "gelir-gider-komisyon.test.ts": 1, "genel-bakis-dokum.test.ts": 1, "genel-bakis-online.test.ts": 1, "hammaddeler-dokum.test.ts": 1, "history.test.ts": 5, "insights.test.ts": 4, "invoices.test.ts": 2, "isletme-geneli.test.ts": 3, "kasa-ay-bilgisi.test.ts": 3, "kira-stopaj.test.ts": 1, "komisyon.test.ts": 1, "mal-maliyeti.test.ts": 2, "menu-maliyet.test.ts": 1, "mobil-genel.test.ts": 1, "nakit-plani.test.ts": 2, "parasut.test.ts": 1, "pompa.test.ts": 2, "price-impact.test.ts": 2, "satis-donemi.test.ts": 2, "satislar-dokum.test.ts": 2, "satislar.test.ts": 4, "sayfa-basligi.test.ts": 1, "sayim-deger-db.test.ts": 1, "sayim-deger.test.ts": 2, "sayim-ekle.test.ts": 2, "sayim-tutarlilik.test.ts": 3, "settings-impact.test.ts": 2, "stok-fifo.test.ts": 1, "sube-kapsam-c.test.ts": 1, "sube-su-maliyeti.test.ts": 1, "tedarikciler.test.ts": 1, "urunler.test.ts": 4, "yardim.test.ts": 1, "yedek-geri-yukleme.test.ts": 1, "zam-etkisi.test.ts": 1, "zayi-oranlari.test.ts": 1 };

test("yorumlar da eski tablonun adını taşımaz: src ve tests (izin listesi küçük, bekleyen test dosyaları listeli)", () => {
  const dirs = [join(root, "src"), join(root, "tests")];
  const files = dirs
    .flatMap((d) => walk(d))
    // Bilgi tabanı belgelerden üretilir (ayrı test); başlangıç verisi ve yardımcıları veri adı taşır; bu dosya kuralı yazar
    .filter((f) => !f.endsWith(join("assistant", "knowledge-data.ts")) && !f.includes(join("tests", "fixtures")) && f !== __filename);
  assert.ok(files.length > 400, "tarama dosya bulamadı");
  const bad: string[] = [];
  const bekleyenGorulen = new Set<string>();
  const bekleyenSayi = new Map<string, number>();
  for (const f of files) {
    const rel = f.slice(root.length + 1);
    const hits = commentsOf(readFileSync(f, "utf8")).flatMap((c) => c.split("\n").filter((l) => /Excel(?!JS)/.test(l)));
    if (hits.length === 0) continue;
    if (rel.startsWith("tests/") && TEST_YORUMU_BEKLEYEN.includes(rel.slice("tests/".length))) {
      bekleyenSayi.set(rel.slice("tests/".length), hits.length);
    }
    if (rel.startsWith("src/")) {
      if (YORUMDA_EXCEL_IZINLI_SRC.some((a) => rel === join("src", a))) continue;
    } else if (TEST_YORUMU_BEKLEYEN.includes(rel.slice("tests/".length))) {
      bekleyenGorulen.add(rel.slice("tests/".length));
      continue;
    }
    for (const l of hits) bad.push(`${rel}: ${l.trim()}`);
  }
  assert.deepEqual(bad, [], "yorum gerçek kuralı anlatsın; 'Excel' yalnız veri değeri ya da dışa aktarım cümlesinde");
  // Liste ve her dosyanın "Excel" yorum satırı sayısı bugünkü değeri aşamaz: yalnız azalır (EX1 PR 4 boşaltır)
  assert.ok(TEST_YORUMU_BEKLEYEN.length <= 54, "TEST_YORUMU_BEKLEYEN büyüyemez: yeni dosyanın yorumunu temizleyin");
  const asan = [...bekleyenSayi].filter(([f, n]) => n > (TEST_YORUMU_SAYI_SINIRI[f] ?? 0));
  assert.deepEqual(asan, [], "bekleyen dosyada 'Excel' yorum satırı sayısı arttı: yeni yorum yazmayın");
  // İzin listesi yalnız bekleyenleri tutar: temizlenen dosya listeden çıkar (liste şişmez)
  assert.deepEqual(
    TEST_YORUMU_BEKLEYEN.filter((f) => !bekleyenGorulen.has(f)),
    [],
    "bu test dosyalarının yorumlarında artık 'Excel' yok: TEST_YORUMU_BEKLEYEN listesinden çıkarın",
  );
});

test("asistanın bilgi tabanında eski tablonun adı yok", () => {
  const kb = readFileSync(join(root, "src/lib/assistant/knowledge-data.ts"), "utf8");
  const hits = [...kb.matchAll(/[^"]{0,60}Excel[^"]{0,60}/g)].map((m) => m[0]);
  assert.deepEqual(hits, []);
});

// ---------------------------------------------------------------- Başlangıç verisi uygulamanın dışında

test("başlangıç verisi (kişisel veri) uygulama ağacında değil: src/ onu içe aktarmaz, okumaz; çıkarma betiği yok", () => {
  // Veri ve yükleyicisi tests/fixtures/baslangic/'te: yalnız tohum betiği (scripts/seed.ts) ve testler kullanır
  // (docs/DEPLOY.md § 1). Uygulamanın bir dosyası onu içe aktarsaydı maaş ve kira paketlenip yayına çıkabilirdi
  assert.ok(existsSync(join(root, SEED_DATA_FILE)), SEED_DATA_FILE);
  assert.equal(existsSync(join(root, "src/server/db/seed")), false, "eski yer boş kalmalı");
  const bad = walk(join(root, "src"))
    .filter((f) => /fixtures\/baslangic|baslangic\/veri\.json|db\/seed\/excel/.test(readFileSync(f, "utf8")))
    .map((f) => f.slice(root.length + 1));
  assert.deepEqual(bad, []);
  // Eski tablodan veri çıkaran betik kaldırıldı (26 Kasım 2026): kaynak depoda yok, veri bir kez aktarıldı
  assert.equal(existsSync(join(root, "scripts/excel-import")), false);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
  assert.deepEqual(Object.keys(pkg.scripts).filter((k) => /excel/i.test(k)), []);
  // Tohum betiği veriyi yeni yerinden okur
  assert.match(readFileSync(join(root, "scripts/seed.ts"), "utf8"), /from "\.\.\/tests\/fixtures\/baslangic"/);
});
