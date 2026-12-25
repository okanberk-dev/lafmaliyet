// Yabancı şubenin aylık muhasebe dosyası (KP-50, PN11), saf çalışma kitabı: src/lib/muhasebe/yabanci-aylik.ts. Veritabanıyla
// uçtan uca: tests/yabanci-aylik-excel-db.test.ts.
// - sütunlar profilden: ülke tablosunun vergi kodları (Kenya: B %16, C %0, A muaf), şubenin dili (en), para biriminin
//   işareti ve kesri (KES: tam; matrah ve vergi iki ondalık), yerelin tarih sırası (en-KE dd/mm/yyyy);
// - Z'nin ödemeleri: mobil para ayrı sütun, Diğer ondan arta kalan; Diğer'i aşan mobil para ayrılmaz;
// - iadeler iadenin gününde, net = brüt − iade; stok çıkışı yokken sayfa bunu açıkça yazar;
// - tanınmayan para biriminde dosya kurulmaz; "₺" ve "TL" hiçbir hücrede yok.

import assert from "node:assert/strict";
import { test } from "node:test";

import type ExcelJS from "exceljs";

import {
  buildYabanciAylikWorkbook,
  dosyaDili,
  odemeSutunlari,
  paraBicimKodu,
  tarihBicimi,
  vergiSutunlari,
  yabanciAylikDosyaAdi,
  yabanciAylikOzet,
  type YabanciAylikVeri,
  zOdemeleri,
} from "../src/lib/muhasebe/yabanci-aylik";

const veri = (o: Partial<YabanciAylikVeri> = {}): YabanciAylikVeri => ({
  month: "2026-11",
  branch: { id: "nairobi", name: "Nairobi", country: "KE", currency: "KES", locale: "en" },
  createdAt: new Date("2026-12-01T09:00:00+03:00"),
  days: [
    {
      date: "2026-11-23",
      zNo: 41,
      receipts: 30,
      sales: 116_000,
      discounts: 500,
      vat: [{ code: "B", rate: 16, base: 100_000, vat: 16_000 }],
      pay: { cash: 40_000, card: 30_000, mobile: 45_000, other: 1_000, mealCard: 0, online: 0 },
    },
    {
      date: "2026-11-24",
      zNo: 42,
      receipts: 12,
      sales: 27_777,
      discounts: 0,
      vat: [
        { code: "B", rate: 16, base: 17_048.28, vat: 2_727.72 },
        { code: "C", rate: 0, base: 8_001, vat: 0 },
      ],
      pay: { cash: 27_777, card: 0, mobile: 0, other: 0, mealCard: 0, online: 0 },
    },
  ],
  iadeler: [{ date: "2026-11-24", count: 2, total: 11_600, pay: { cash: 0, card: 5_800, mobile: 5_800, other: 0, mealCard: 0, online: 0 }, vat: [{ code: "B", rate: 16, base: 10_000, vat: 1_600 }] }],
  iadeOkunamadi: [],
  mobileNames: ["M-Pesa"],
  mobileOn: true,
  stok: { acik: true, satirlar: [] },
  ...o,
});

/** Sekmenin hücreleri: "satır:sütun değer [biçim]" */
function hucreler(ws: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  ws.eachRow((r, ri) => r.eachCell((c, ci) => out.push(`${ri}:${ci} ${c.value instanceof Date ? c.value.toISOString().slice(0, 10) : String(c.value)}${c.numFmt ? ` [${c.numFmt}]` : ""}`)));
  return out;
}

/** Başlığı `baslik` olan sütunun numarası (3. satır) */
function sutun(ws: ExcelJS.Worksheet, baslik: string): number {
  let n = 0;
  ws.getRow(3).eachCell((c, ci) => {
    if (c.value === baslik) n = ci;
  });
  assert.ok(n, `sütun yok: ${baslik}`);
  return n;
}

test("profilden: vergi sütunları ülke tablosunun kodları (sırasıyla, muaf ayrı), dil, tarih ve para biçimi", () => {
  const d = veri();
  assert.deepEqual(
    vergiSutunlari(d).map((c) => c.etiket),
    ["VAT B 16%", "VAT C 0%", "VAT A exempt"],
  );
  assert.equal(dosyaDili(d.branch), "en");
  assert.equal(dosyaDili({ country: "KE", locale: null }), "en", "dil okunmamışsa ülkenin varsayılanı");
  assert.equal(dosyaDili({ country: "KE", locale: "tr" }), "tr");
  assert.equal(tarihBicimi("en-KE"), "dd/mm/yyyy");
  assert.equal(tarihBicimi("tr-TR"), "dd.mm.yyyy");
  assert.equal(paraBicimKodu({ simge: "KES", kod: "KES" }, 0), '#,##0 "KES";[Red]-#,##0 "KES"');
  assert.equal(paraBicimKodu({ simge: "KES", kod: "KES" }, 2), '#,##0.00 "KES";[Red]-#,##0.00 "KES"');
  assert.equal(yabanciAylikDosyaAdi(d), "accounts-2026-11-nairobi.xlsx");
  // Profilde olmayan kod ya da oran kendi sütununda (birleşmez)
  const tuhaf = veri({ days: [{ ...veri().days[0], vat: [{ code: "B", rate: 8, base: 10, vat: 0.8 }, { code: null, rate: 16, base: 5, vat: 0.8 }] }] });
  assert.deepEqual(
    vergiSutunlari(tuhaf).map((c) => c.etiket),
    ["VAT B 16%", "VAT C 0%", "VAT A exempt", "VAT 16%", "VAT B 8%"],
  );
});

test("özet: toplamlar satırların kuruşla toplamı; net = brüt − iade; kod başına matrah, vergi ve iadesi", () => {
  const s = yabanciAylikOzet(veri());
  assert.equal(s.days, 2);
  assert.equal(s.receipts, 42);
  assert.equal(s.sales, 143_777);
  assert.equal(s.refunds, 11_600);
  assert.equal(s.net, 132_177);
  assert.deepEqual(
    s.vergi.map((v) => [v.etiket, v.base, v.vat, v.refundBase, v.refundVat]),
    [
      ["VAT B 16%", 117_048.28, 18_727.72, 10_000, 1_600],
      ["VAT C 0%", 8_001, 0, 0, 0],
      ["VAT A exempt", 0, 0, 0, 0],
    ],
  );
  assert.deepEqual(
    s.odeme.map((o) => [o.key, o.sales, o.refunds]),
    [
      ["cash", 67_777, 0],
      ["card", 30_000, 5_800],
      ["mobile", 45_000, 5_800],
      ["other", 1_000, 0],
    ],
  );
});

test("ödeme sütunları: mobil para şubede açıkken hep, kapalıyken yalnız ödemesi varken; yemek kartı ve online yalnız tutarı varken", () => {
  assert.deepEqual(odemeSutunlari(veri()), ["cash", "card", "mobile", "other"]);
  const kapali = veri({ mobileOn: false, days: [veri().days[1]], iadeler: [] });
  assert.deepEqual(odemeSutunlari(kapali), ["cash", "card", "other"]);
  assert.deepEqual(odemeSutunlari({ ...kapali, days: [{ ...veri().days[1], pay: { ...veri().days[1].pay, online: 5 } }] }), ["cash", "card", "other", "online"]);
});

test("Z'nin ödemeleri: mobil para kasanın `kind: mobil` ödemeleri, Diğer ondan arta kalan; Diğer'i aşarsa ayrılmaz", () => {
  const z = { cash: 100, card: 50, mealCard: 0, online: 0, other: 70 };
  assert.deepEqual(zOdemeleri(z, [{ amount: 60, kind: "mobil" }, { amount: 10, kind: "diger" }]), { pay: { cash: 100, card: 50, mealCard: 0, online: 0, mobile: 60, other: 10 }, over: false });
  assert.deepEqual(zOdemeleri(z, [{ amount: 80, kind: "mobil" }]), { pay: { cash: 100, card: 50, mealCard: 0, online: 0, mobile: 0, other: 70 }, over: true });
});

test("çalışma kitabı: dört sekme, şubenin dilinde; günlük satış satırı Z'nin rakamları, TOTAL; biçimler şilin; ₺ ve TL yok", async () => {
  const wb = buildYabanciAylikWorkbook(veri());
  assert.deepEqual(
    wb.worksheets.map((w) => w.name),
    ["Summary", "Daily sales", "Refunds", "Stock exits"],
  );
  const gs = wb.getWorksheet("Daily sales")!;
  const satis = sutun(gs, "Gross sales (VAT incl.)");
  const bMatrah = sutun(gs, "VAT B 16% taxable");
  const bVergi = sutun(gs, "VAT B 16% VAT");
  const mobil = sutun(gs, "Mobile money (M-Pesa)");
  const diger = sutun(gs, "Other");
  assert.equal(gs.getRow(4).getCell(satis).value, 116_000);
  assert.equal(gs.getRow(4).getCell(mobil).value, 45_000);
  assert.equal(gs.getRow(4).getCell(diger).value, 1_000);
  assert.equal(gs.getRow(5).getCell(bMatrah).value, 17_048.28);
  assert.equal(gs.getRow(5).getCell(bVergi).value, 2_727.72);
  assert.equal(gs.getRow(6).getCell(1).value, "TOTAL");
  assert.equal(gs.getRow(6).getCell(satis).value, 143_777);
  assert.equal(gs.getRow(6).getCell(bVergi).value, 18_727.72);
  assert.equal(gs.getColumn(1).numFmt, "dd/mm/yyyy");
  assert.equal(gs.getColumn(satis).numFmt, '#,##0 "KES";[Red]-#,##0 "KES"');
  assert.equal(gs.getColumn(bMatrah).numFmt, '#,##0.00 "KES";[Red]-#,##0.00 "KES"');
  const is = wb.getWorksheet("Refunds")!;
  assert.equal(is.getRow(4).getCell(sutun(is, "Refund total (VAT incl.)")).value, 11_600);
  assert.equal(is.getRow(4).getCell(sutun(is, "Mobile money (M-Pesa)")).value, 5_800);
  const hepsi = wb.worksheets.flatMap(hucreler).join("\n");
  assert.doesNotMatch(hepsi, /₺|\bTL\b/);
  assert.match(hepsi, /No stock exits this month\./);
  // Özet: net satış ve kod satırı
  const ov = hucreler(wb.getWorksheet("Summary")!).join("\n");
  assert.match(ov, /Net sales \(VAT incl\.\)\n\d+:2 132177 \[#,##0 "KES"/);
  assert.match(ov, /VAT B 16%\n\d+:2 117048\.28 [^\n]*\n\d+:3 18727\.72 [^\n]*\n\d+:4 10000 [^\n]*\n\d+:5 1600 [^\n]*\n\d+:6 107048\.28 [^\n]*\n\d+:7 17127\.72/);
  // Yazılabilir
  const buf = await wb.xlsx.writeBuffer();
  assert.ok((buf as ArrayBuffer).byteLength > 1000, "dosya boş değil");
});

test("boş sayfalar açıkça yazar: stok takibi kapalı, iade yok, Z yok; vergi dökümü olmayan gün Not'ta", () => {
  const tr = buildYabanciAylikWorkbook(veri({ branch: { ...veri().branch, locale: "tr" }, days: [], iadeler: [], stok: { acik: false, satirlar: [] } }));
  assert.deepEqual([buildYabanciAylikWorkbook(veri()).creator, tr.creator], ["Asil admin panel", "Asil yönetim paneli"], "dosyanın yazarı dosyanın dilinde");
  assert.deepEqual(
    tr.worksheets.map((w) => w.name),
    ["Özet", "Günlük satış", "Önceki gün iadeleri", "Stok çıkışları"],
  );
  const t = tr.worksheets.flatMap(hucreler).join("\n");
  assert.match(t, /Bu ay kasanın Z raporu yok\./);
  assert.match(t, /Bu ay önceki gün iadesi yok\./);
  assert.match(t, /Bu şubede stok takibi kapalı: stok çıkışı yok\./);
  assert.match(t, /KDV B %16/);
  const vergisiz = buildYabanciAylikWorkbook(veri({ days: [{ ...veri().days[1], vat: null }] }));
  assert.match(vergisiz.worksheets.flatMap(hucreler).join("\n"), /The till sent no VAT breakdown for this day/);
});

test("deneme günleri: dosyada olmayan günlerin sayısı ve nedeni Özet'te ve Günlük satış'ta, iki dilde; yokken satır da yok", () => {
  const metin = (locale: string, o: Partial<YabanciAylikVeri>) => {
    const wb = buildYabanciAylikWorkbook(veri({ branch: { ...veri().branch, locale }, ...o }));
    return [wb.worksheets[0], wb.worksheets[1]].map((ws) => hucreler(ws).join("\n"));
  };
  for (const t of metin("en", { deneme: { gun: 3, gecisGunu: "2026-11-23" } })) assert.match(t, /3 training day\(s\) are not in this file: they are before the branch's switch-over day \(23\/11\/2026\)\./);
  for (const t of metin("tr", { deneme: { gun: 3, gecisGunu: "2026-11-23" } })) assert.match(t, /3 deneme günü bu dosyada yok: şubenin AsilPOS'a geçiş gününden \(23\.11\.2026\) önce\./);
  // Geçiş günü boş: gelen her gün denemedir; dosya boş, "Z raporu yok" demez
  for (const t of metin("en", { days: [], iadeler: [], deneme: { gun: 2, gecisGunu: null } })) {
    assert.match(t, /2 training day\(s\) are not in this file: the branch's switch-over day has not been entered\./);
    assert.doesNotMatch(t, /No Z reports from the till/);
  }
  for (const t of metin("tr", { days: [], iadeler: [], deneme: { gun: 2, gecisGunu: null } })) assert.match(t, /2 deneme günü bu dosyada yok: şubenin AsilPOS'a geçiş günü girilmemiş\./);
  for (const t of metin("en", {})) assert.doesNotMatch(t, /training day/);
});

test("stok çıkışları: satır başına ürün ve adet, neden şubenin dilinde, TOTAL adet", () => {
  const wb = buildYabanciAylikWorkbook(
    veri({
      stok: {
        acik: true,
        satirlar: [
          { date: "2026-11-10", belge: 7, neden: "hasar", urun: "Pillow", sku: "PIL-1", barkod: "6001", adet: 2, uygulandi: true },
          { date: "2026-11-12", belge: 8, neden: "tedarikciye_iade", urun: "Towel", sku: null, barkod: null, adet: 5, uygulandi: false },
        ],
      },
    }),
  );
  const ss = hucreler(wb.getWorksheet("Stock exits")!).join("\n");
  assert.match(ss, /4:3 Damaged/);
  assert.match(ss, /5:3 Returned to supplier/);
  assert.match(ss, /5:8 Completed, going to the till/);
  assert.match(ss, /6:1 TOTAL[\s\S]*6:7 7/);
  assert.match(hucreler(wb.getWorksheet("Summary")!).join("\n"), /2 document\(s\), 7 unit\(s\)/);
});

test("stok çıkışları: numune ayrı satır, mağaza kullanımından ayrı adla (S-14); iki dilde", () => {
  const satirlar = [
    { date: "2026-11-10", belge: 9, neden: "numune", urun: "Pillow", sku: "PIL-1", barkod: "6001", adet: 1, uygulandi: true },
    { date: "2026-11-11", belge: 10, neden: "ic_kullanim", urun: "Towel", sku: null, barkod: null, adet: 2, uygulandi: true },
  ];
  const en = hucreler(buildYabanciAylikWorkbook(veri({ stok: { acik: true, satirlar } })).getWorksheet("Stock exits")!).join("\n");
  assert.match(en, /4:3 Sample\n/);
  assert.match(en, /5:3 Store use\n/);
  assert.doesNotMatch(en, /or sample/);
  const trWb = buildYabanciAylikWorkbook(veri({ branch: { ...veri().branch, locale: "tr" }, stok: { acik: true, satirlar } }));
  const tr = trWb.worksheets.flatMap(hucreler).join("\n");
  assert.match(tr, /4:3 Numune\n/);
  assert.match(tr, /5:3 Mağaza kullanımı\n/);
  assert.doesNotMatch(tr, /ya da numune/);
});

test("tanınmayan para biriminde dosya kurulmaz", () => {
  assert.throws(() => buildYabanciAylikWorkbook(veri({ branch: { ...veri().branch, currency: "USD" } })), /para birimi tanınmıyor/);
});

test("süren ay: listenin başında 'devam ediyor' diye, seçili gelen geçen ay; dosyanın başlığı ayın bitmediğini iki dilde söyler", async () => {
  const { aylikKitapAylari } = await import("../src/app/panel/subeler/[id]/muhasebe-baglantisi-card");
  const { months, varsayilan } = aylikKitapAylari("2026-01-05");
  assert.deepEqual(months.slice(0, 2), [{ month: "2026-01", title: "Ocak 2026 (devam ediyor)" }, { month: "2025-12", title: "Aralık 2025" }]);
  assert.deepEqual([months.length, varsayilan], [13, "2025-12"]);
  const { buildYabanciAylikWorkbook } = await import("../src/lib/muhasebe/yabanci-aylik");
  const baslik = (locale: string, ayBitmedi: boolean) =>
    String(
      buildYabanciAylikWorkbook({
        month: "2026-01",
        branch: { id: "nairobi", name: "Nairobi", country: "KE", currency: "KES", locale },
        createdAt: new Date("2026-01-05T09:00:00Z"),
        days: [],
        iadeler: [],
        iadeOkunamadi: [],
        mobileNames: [],
        mobileOn: true,
        stok: { acik: false, satirlar: [] },
        ...(ayBitmedi ? { ayBitmedi: true as const } : {}),
      }).worksheets[0].getCell("A1").value,
    );
  assert.match(baslik("en", true), / · Month not finished$/);
  assert.match(baslik("tr", true), / · Ay bitmedi$/);
  assert.doesNotMatch(baslik("en", false), /not finished/);
});
