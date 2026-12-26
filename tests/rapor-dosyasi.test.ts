// Raporların dışa aktarılan dosyası (.xlsx) (docs/RAPORLAR.md › Dışa aktarma), veritabanısız: kitabın kurucusu, adresi ve süzgeci.
// - sayı sayı kalır, biçimi türünden (para birimi, yüzde); bilinmeyen boş hücredir, sıfır değildir;
// - formüle benzeyen metin düz metindir (çalışma kitabındaki gibi metin hücresi; formül oluşmaz);
// - süzgeç (ay, dönem, görünüm) ekranla dosyada aynı işlevden; düğme ekranın seçimini gönderir;
// - uç, ekranların yükleyicilerini çağırır, ikinci hesap yapmaz.
// Ekranla karşılaştırma ve yetkiler gerçek Postgres'te: tests/rapor-dosyasi-db.test.ts
// Çalıştırma: npx tsx --test tests/rapor-dosyasi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ExcelJS from "exceljs";

import { raporKitabi, type RaporDosyasi } from "../src/app/api/export/rapor/kitap";
import { ALL_BRANCHES } from "../src/lib/branches";
import { paraBicimi } from "../src/lib/format";
import { raporDosyaMetin } from "../src/lib/rapor-dosya-metin";
import { iscilikGorunumu, raporAdresi, raporAyi, raporMu, RAPOR_YOLLARI } from "../src/lib/rapor-suzgec";
import { dosyaTablolari } from "./helpers/rapor-dosyasi";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const NOW = new Date("2026-11-25T06:30:00Z");
const kur = async (d: RaporDosyasi, birim = "TRY", dil: "tr" | "en" = "tr") => {
  const bayt = await raporKitabi(d, { para: paraBicimi(birim), marka: "laffogato", dil, now: NOW }).xlsx.writeBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bayt as ArrayBuffer);
  return wb;
};
const TEHLIKELI = ["=1+1", "+905551112233", "-3 kişi", "@SUM(A1:A9)", "\t=cmd", '=HYPERLINK("http://ornek.com";"tıkla")'];

test("formüle benzeyen metin düz metin kalır: ad, sütun başlığı, sayfa üstü ve not; hiçbir hücre formül değil", async () => {
  const wb = await kur({
    baslik: "=Deneme",
    ustSatirlar: ["=1+1 üst satır"],
    sayfalar: [{ ad: "Satırlar", tablolar: [{ baslik: "@tablo", sutunlar: [{ ad: "=Kişi", tur: "metin" }, { ad: "+Tutar", tur: "para" }], satirlar: TEHLIKELI.map((t) => ({ hucreler: [t, 1] })), notlar: ["-not"] }] }],
  });
  let hucre = 0;
  for (const ws of wb.worksheets) {
    ws.eachRow((r) =>
      r.eachCell((c) => {
        hucre++;
        assert.notEqual(c.type, ExcelJS.ValueType.Formula, `${c.address}: formül`);
        assert.equal(c.formula, undefined, c.address);
      }),
    );
  }
  assert.ok(hucre > 12, "hücreler okundu");
  const [t] = dosyaTablolari(wb);
  assert.deepEqual(t.satirlar.map((s) => s[0].value), TEHLIKELI, "metin olduğu gibi");
  for (const s of t.satirlar) assert.deepEqual([s[0].type, s[1].type], [ExcelJS.ValueType.String, ExcelJS.ValueType.Number]);
});

test("sayı sayı kalır: para, birim fiyat, oran ve adet biçimiyle; satırın türü sütununkinin önünde; bilinmeyen boş hücre", async () => {
  const dosya: RaporDosyasi = {
    baslik: "Deneme",
    ustSatirlar: [],
    sayfalar: [
      {
        ad: "Satırlar",
        tablolar: [
          {
            sutunlar: [{ ad: "Ad", tur: "metin" }, { ad: "Tutar", tur: "para" }, { ad: "Birim", tur: "birimFiyat" }, { ad: "Oran", tur: "oran" }, { ad: "Adet", tur: "miktar" }],
            satirlar: [{ hucreler: ["a", -1234.5, 0.0425, 0.254, 3.5] }, { hucreler: ["b", null, null, null, null] }, { hucreler: ["c", 0.1, 1, 1, 1], tur: "oran" }],
            toplam: ["TOPLAM", 5, null, null, null],
          },
        ],
      },
    ],
  };
  const [tl] = dosyaTablolari(await kur(dosya));
  assert.deepEqual(tl.satirlar[0].map((c) => c.value), ["a", -1234.5, 0.0425, 0.254, 3.5]);
  assert.match(tl.satirlar[0][1].numFmt, /#,##0\.00 "₺";\[Red\]-/);
  assert.match(tl.satirlar[0][2].numFmt, /#,##0\.00## "₺"/);
  assert.equal(tl.satirlar[0][3].numFmt, "0.0%");
  // Tam sayıda ondalık ayracı yok: "#,##0.###" onu "5," gösterirdi
  assert.deepEqual([tl.satirlar[0][4].numFmt, tl.satirlar[2][4].numFmt], ["#,##0.###", "0.0%"]);
  const [adet] = dosyaTablolari(await kur({ baslik: "Adet", ustSatirlar: [], sayfalar: [{ ad: "Adet", tablolar: [{ sutunlar: [{ ad: "Ad", tur: "metin" }, { ad: "Adet", tur: "miktar" }], satirlar: [5, 0, -12, 4.99999999, 4.2].map((v) => ({ hucreler: ["a", v] })) }] }] }));
  assert.deepEqual(adet.satirlar.map((x) => x[1].numFmt), ["#,##0", "#,##0", "#,##0", "#,##0", "#,##0.###"]);
  assert.deepEqual(tl.satirlar[1].slice(1).map((c) => c.value), [null, null, null, null], "bilinmeyen sıfır değil");
  assert.equal(tl.satirlar[2][1].numFmt, "0.0%", "satırın türü");
  assert.deepEqual([tl.satirlar[3][0].value, tl.satirlar[3][1].value], ["TOPLAM", 5]);
  const [kes] = dosyaTablolari(await kur(dosya, "KES"));
  for (const s of kes.satirlar) for (const c of s) assert.doesNotMatch(String(c.numFmt ?? ""), /₺|TL/, c.address);
  assert.match(kes.satirlar[0][1].numFmt, /^#,##0 "KES"/, "şilin kesirsiz");
});

test("sütun tutarın yazısına açılır: üç harfli para biriminde altı ve yedi haneli tutar '###' olmaz", async () => {
  const sutunlar: RaporDosyasi["sayfalar"][number]["tablolar"][number]["sutunlar"] = [{ ad: "Ad", tur: "metin" }, { ad: "Tutar", tur: "para" }, { ad: "Birim", tur: "birimFiyat" }];
  for (const [birim, tutar, birimFiyat] of [["TRY", "-1.250.000,00 ₺", "125.000,00 ₺"], ["KES", "-1,250,000 KES", "125,000.00 KES"]]) {
    const wb = await kur({ baslik: "Deneme", ustSatirlar: [], sayfalar: [{ ad: "Satırlar", tablolar: [{ sutunlar, satirlar: [{ hucreler: ["a", -1_250_000, 125_000] }] }] }] }, birim);
    const [ws] = wb.worksheets;
    for (const [sutun, yazi] of [[2, tutar], [3, birimFiyat]] as const) assert.equal(ws.getColumn(sutun).width, yazi.length + 2, `${birim} ${yazi}`);
  }
});

test("yazdırma: her sayfa A4 yatay, sütunlar bir sayfa enine sığar", async () => {
  const tablo = { sutunlar: [{ ad: "Ad", tur: "metin" as const }], satirlar: [{ hucreler: ["a"] }] };
  const wb = await kur({ baslik: "Deneme", ustSatirlar: [], sayfalar: [{ ad: "Bir", tablolar: [tablo] }, { ad: "İki", tablolar: [tablo] }] });
  assert.deepEqual(
    wb.worksheets.map(({ pageSetup: p }) => [p.paperSize, p.orientation, p.fitToPage, p.fitToWidth, p.fitToHeight]),
    [[9, "landscape", true, 1, 0], [9, "landscape", true, 1, 0]],
  );
});

test("yazdırma: sayfanın eninden uzun açıklama ve not alta iner, sayfa onun yüzünden küçülmez; kısa satır ve tablo aynı", async () => {
  const uzun = "Bu cümle dosyada uzun bir açıklamanın yerini tutar. ".repeat(9).trim();
  const tablo = { sutunlar: [{ ad: "Ad", tur: "metin" as const }, { ad: "Tutar", tur: "para" as const }], satirlar: [{ hucreler: ["a", 1] }], notlar: [uzun, "Kısa not"] };
  const [ws] = (await kur({ baslik: "Deneme", ustSatirlar: [uzun, "Kısa satır"], sayfalar: [{ ad: "Bir", tablolar: [tablo] }] })).worksheets;
  const birlesik: number[] = [];
  ws.eachRow((r, n) => {
    const c = r.getCell(1);
    if (c.value !== uzun) return assert.ok(!c.isMerged && !c.alignment?.wrapText, `${n}. satır aynı kalır`);
    birlesik.push(n);
    assert.equal(c.alignment?.wrapText, true);
    // Birleşen sütunlar kâğıdın enini doldurur ama aşmaz; satır bütün metni gösterecek yükseklikte
    let en = 0;
    for (let k = 1; r.getCell(k).isMerged; k++) en += ws.getColumn(k).width ?? 9;
    assert.ok(en >= 120 && en < 140, `en ${en}`);
    assert.ok(r.height >= Math.ceil(uzun.length / en) * 15, `yükseklik ${r.height}`);
  });
  assert.equal(birlesik.length, 2, "üst satır ve not");
});

test("yazdırma: adı uzun olan ürünün satırı birleşmez, tutarı yerinde kalır", async () => {
  const uzunAd = "Çift kişilik nevresim takımı ".repeat(6).trim();
  assert.ok(uzunAd.length > 120);
  const tablo = { sutunlar: [{ ad: "Ürün", tur: "metin" as const }, { ad: "Tutar", tur: "para" as const }], satirlar: [{ hucreler: [uzunAd, 1_250] }] };
  const [ws] = (await kur({ baslik: "Deneme", ustSatirlar: [], sayfalar: [{ ad: "Bir", tablolar: [tablo] }] })).worksheets;
  let bulundu = 0;
  ws.eachRow((r) => {
    if (r.getCell(1).value !== uzunAd) return;
    bulundu++;
    assert.ok(!r.getCell(1).isMerged);
    assert.equal(r.getCell(2).value, 1_250);
  });
  assert.equal(bulundu, 1);
});

test("satırı olmayan tablo cümlesini yazar, başlık satırı çizmez; sayfa adı biçimin sınırında", async () => {
  const wb = await kur({ baslik: "Deneme", ustSatirlar: [], sayfalar: [{ ad: "İşçilik / ciro: çok uzun bir sayfa adı [deneme]", tablolar: [{ baslik: "Boş", sutunlar: [{ ad: "Kişi", tur: "metin" }], satirlar: [], bos: "Kayıt yok." }] }] });
  assert.equal(dosyaTablolari(wb).length, 0);
  const [ws] = wb.worksheets;
  assert.ok(ws.name.length <= 31 && !/[\\/?*[\]:]/.test(ws.name), ws.name);
  const yazi: string[] = [];
  ws.eachRow((r) => yazi.push(String(r.getCell(1).value ?? "")));
  assert.ok(yazi.includes("Kayıt yok."), yazi.join("|"));
});

test("süzgeç ekranla dosyada aynı işlevden: ileri ve bozuk ay bu aya düşer, günlük görünüm yalnız ücreti görene", () => {
  assert.equal(raporAyi("2026-10", "2026-11"), "2026-10");
  for (const x of ["2026-12", null]) assert.equal(raporAyi(x, "2026-11"), "2026-11", String(x));
  assert.equal(iscilikGorunumu("gun", true), "gun");
  assert.equal(iscilikGorunumu(["gun", "hafta"], true), "gun");
  assert.equal(iscilikGorunumu("gun", false), "hafta", "müdür günlük görünümü adresle de açamaz");
  assert.equal(iscilikGorunumu(undefined, true), "hafta");
  assert.deepEqual(["karsilastirma", "iscilik", "kacak", "kayip", "maaslar", "toString", "", null].map(raporMu), [true, true, true, true, false, false, false, false]);
  for (const [f, re] of [
    ["page.tsx", /raporAyi\(/],
    ["iscilik/page.tsx", /raporAyi\([\s\S]*iscilikGorunumu\(/],
    ["kayip/page.tsx", /raporAyi\(/],
  ] as const) {
    assert.match(read(`src/app/panel/raporlar/${f}`), re, f);
  }
  assert.match(read("src/app/api/export/rapor/route.ts"), /raporAyi\([\s\S]*iscilikGorunumu\(/);
});

test("düğmenin adresi: raporun süzgeci ve seçili şube; sınırlı yöneticinin kümesi adrese yazılmaz", () => {
  assert.equal(raporAdresi("karsilastirma", "marina", { ay: "2026-11", sure: 3 }), "/api/export/rapor?rapor=karsilastirma&ay=2026-11&sure=3&sube=marina");
  assert.equal(raporAdresi("iscilik", ALL_BRANCHES, { ay: "2026-11", gorunum: "gun" }), "/api/export/rapor?rapor=iscilik&ay=2026-11&gorunum=gun&sube=hepsi");
  assert.equal(raporAdresi("kacak", "kume:tuzla,marina", { ay: "2026-11" }), "/api/export/rapor?rapor=kacak&ay=2026-11&sube=hepsi");
  assert.deepEqual(RAPOR_YOLLARI, { karsilastirma: "/panel/raporlar", iscilik: "/panel/raporlar/iscilik", kacak: "/panel/raporlar/kacak", kayip: "/panel/raporlar/kayip" });
});

test("uç ekranların yükleyicilerini çağırır, veritabanını ve hesabı kendisi yapmaz; her raporun ekranında düğme var", () => {
  const uc = read("src/app/api/export/rapor/route.ts");
  for (const y of ["loadBranchCompare(", "loadLaborReport(", "loadLeakReport(", "magazaKacakOku(", "loadLossSummary("]) assert.ok(uc.includes(y), y);
  assert.doesNotMatch(uc, /getDb|drizzle-orm|loadModel/);
  assert.match(uc, /kapsamliRota\(/);
  for (const [f, ad] of [
    ["page.tsx", "karsilastirma"],
    ["iscilik/page.tsx", "iscilik"],
    ["kacak/page.tsx", "kacak"],
    ["kacak/magaza.tsx", "kacak"],
    ["kayip/page.tsx", "kayip"],
  ]) {
    assert.match(read(`src/app/panel/raporlar/${f}`), new RegExp(`<RaporIndir rapor="${ad}"`), f);
  }
  // Dosya adı dilden dile değişir, yalnız ASCII
  for (const dil of ["tr", "en"] as const) for (const ad of Object.values(raporDosyaMetin(dil).dosya)) assert.match(ad, /^[a-z]+(-[a-z]+)*$/);
});
