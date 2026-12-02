// MP5 (1 Aralık 2026): kasaya giden ModPOS dönemi beslemesinde (GET /api/panel/pos/modpos-gunler) içe aktarılan ModPOS günü
// (Patron arşivi) esas; kasa raporu ve föy yalnız içe aktarılan gün yoksa (docs/ASILPOS.md › ModPOS dönemi › Kaynak
// sırası). Kanıt: Tuzla'nın ModPOS dönemi (9 Temmuz – 28 Kasım 2026) için Patron arşivi ham siparişlerle 143 günün
// 142'sinde kuruşu kuruşuna tutuyor; panelin elle girilen rapor ve föy günlerinde fiş 0, Z no yok, indirim bilinmiyor,
// ödenmez 0 ve 10 günde ciro farkı vardı (Ekim −445,25: 23 Eki −495, 24 Eki +50, 29 Eki −0,25).
// - Uç: içe aktarılan > kasa raporu > kapanmış föy; içe aktarılan yoksa bugünkü sıra.
// - Kasa raporu › Günden güne değişmez (rapor ve föy kazanır; içe aktarılan yalnız onların olmadığı günde).
// - Geçiş günü ve sonrası (AsilPOS günleri) uçta hiç yok.
// - İşaret kural sürümüyle bir kez değişir (kasalar yeniden çeker); sonra yine yalnız girdiler değişince.
// Testler sabit tarihlidir; saate ve bugünün tarihine bağlı değildir. Veritabanında: tests/kasa-modpos-gunleri-db.test.ts,
// tests/modpos-gecmis-db.test.ts.
// Çalıştırma: npx tsx --test tests/modpos-ice-aktarim-esas.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  kasaImportedDays,
  MODPOS_KASA_SIRASI,
  MODPOS_UC_SIRASI,
  modposDay,
  modposDays,
  modposKaynakSirasi,
  modposWindow,
  type ModposDay,
  type ModposDayInput,
} from "../src/lib/asilpos/modpos-gunler";
import { MODPOS_ISARET_DESENI, MODPOS_ISARET_KURALI, modposIsaret, type ModposIsaretGirdisi } from "../src/lib/asilpos/modpos-isaret";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

/** Tuzla'nın geçiş günü (AsilPOS'un ilk günü) */
const SWITCH = "2026-11-29";
const WINDOW = modposWindow(SWITCH);

/** Elle girilen rapor ya da föy günü: fiş 0, Z no yok, ödenmez 0 (föyde indirim bilinmiyor) */
const elle = (kaynak: "kasa_raporu" | "foy", date: string, p: { nakit: number; kart: number; yemek?: number; diger?: number; indirim?: number | null }): ModposDayInput => ({
  kaynak,
  date,
  zNo: null,
  receipts: 0,
  cash: p.nakit,
  card: p.kart,
  mealCard: p.yemek ?? 0,
  online: 0,
  other: p.diger ?? 0,
  discounts: kaynak === "foy" ? null : (p.indirim ?? null),
  offRevenue: 0,
  vat: null,
});

/** Patron arşivinden içe aktarılan gün: bütün alanlar (fiş, Z no, indirim, ödenmez, KDV dökümü) */
const patron = (date: string, p: { nakit: number; kart: number; yemek?: number; indirim: number; odenmez: number; fis: number; zNo: string; vat?: ModposDayInput["vat"] }): ModposDayInput => ({
  kaynak: "ice_aktarim",
  date,
  zNo: p.zNo,
  receipts: p.fis,
  cash: p.nakit,
  card: p.kart,
  mealCard: p.yemek ?? 0,
  online: 0,
  other: 0,
  discounts: p.indirim,
  offRevenue: p.odenmez,
  vat: p.vat ?? null,
});

/** Ucun günleri (yükleyicinin verdiği Kasa sırasındaki girdilerden, ucun sırasıyla) */
const uc = (inputs: readonly ModposDayInput[]) => modposDays(modposKaynakSirasi(inputs, MODPOS_UC_SIRASI), WINDOW);
/** MP5'ten önceki uç (Kasa raporu'nun sırası): karşılaştırma için */
const eskiUc = (inputs: readonly ModposDayInput[]) => modposDays(modposKaynakSirasi(inputs, MODPOS_KASA_SIRASI), WINDOW);
const kurus = (days: readonly ModposDay[]) => days.reduce((a, d) => a + Math.round(d.ciro * 100), 0);

test("sıralar: uç içe aktarılan > kasa raporu > föy; Kasa raporu › Günden güne rapor > föy > içe aktarılan", () => {
  assert.deepEqual(MODPOS_UC_SIRASI, ["ice_aktarim", "kasa_raporu", "foy"]);
  assert.deepEqual(MODPOS_KASA_SIRASI, ["kasa_raporu", "foy", "ice_aktarim"]);
  // Dizme kararlıdır: aynı kaynağın girdileri kendi sırasını korur
  const a = elle("kasa_raporu", "2026-10-01", { nakit: 1, kart: 0 });
  const b = elle("kasa_raporu", "2026-10-02", { nakit: 2, kart: 0 });
  const c = patron("2026-10-03", { nakit: 3, kart: 0, indirim: 0, odenmez: 0, fis: 1, zNo: "Z" });
  const f = elle("foy", "2026-10-04", { nakit: 4, kart: 0 });
  assert.deepEqual(modposKaynakSirasi([a, f, b, c], MODPOS_UC_SIRASI), [c, a, b, f]);
  assert.deepEqual(modposKaynakSirasi([c, f, a, b], MODPOS_KASA_SIRASI), [a, b, f, c]);
});

test("içe aktarılan varken rapor ve föy gününde içe aktarılan seçilir, bütün alanlarıyla; kaynak doğru", () => {
  const vat = [{ rate: 10, total: 17_292, vat: 1_572 }];
  const imp23 = patron("2026-10-23", { nakit: 1_615, kart: 14_447, yemek: 1_230, indirim: 273, odenmez: 500, fis: 54, zNo: "2026-111", vat });
  const imp29 = patron("2026-10-29", { nakit: 6_417.25, kart: 17_773.5, yemek: 1_780, indirim: 1_869.25, odenmez: 735, fis: 59, zNo: "2026-117" });
  // Yükleyicinin sırası (rapor, föy, içe aktarılan)
  const days = uc([
    elle("kasa_raporu", "2026-10-23", { nakit: 1_615, kart: 13_952, yemek: 1_230, indirim: 273 }),
    elle("foy", "2026-10-29", { nakit: 6_417, kart: 17_773.5, yemek: 1_780 }),
    imp23,
    imp29,
  ]);
  assert.deepEqual(days, [modposDay(imp23), modposDay(imp29)], "günün bütün alanları içe aktarılandan");
  const [d23, d29] = days;
  assert.deepEqual(
    [d23.kaynak, d23.ciro, d23.kart, d23.nakit, d23.yemek, d23.indirim, d23.odenmez, d23.ikram, d23.fis, d23.zNo],
    ["ice_aktarim", 17_292, 14_447, 1_615, 1_230, 273, 500, 0, 54, "2026-111"],
  );
  assert.deepEqual(d23.kdv, [{ rate: 10, base: 15_720, vat: 1_572 }], "KDV dökümü dosyanınki (ciroyu tutuyor)");
  assert.deepEqual(
    [d29.kaynak, d29.ciro, d29.nakit, d29.indirim, d29.odenmez, d29.fis, d29.zNo],
    ["ice_aktarim", 25_970.75, 6_417.25, 1_869.25, 735, 59, "2026-117"],
    "föy gününde indirim artık bilinir, ödenmez ve fiş gelir",
  );
});

test("içe aktarılan yokken bugünkü sıra: kasa raporu (boş da) > kapanmış föy; aynı gün bir kez", () => {
  const inputs = [
    elle("kasa_raporu", "2026-10-10", { nakit: 0, kart: 0 }),
    elle("kasa_raporu", "2026-10-11", { nakit: 100, kart: 200, indirim: 5 }),
    elle("foy", "2026-10-10", { nakit: 999, kart: 0 }),
    elle("foy", "2026-10-11", { nakit: 999, kart: 0 }),
    elle("foy", "2026-10-12", { nakit: 300, kart: 0 }),
  ];
  const days = uc(inputs);
  assert.deepEqual(
    days.map((d) => [d.date, d.kaynak, d.ciro]),
    [
      ["2026-10-11", "kasa_raporu", 300],
      ["2026-10-12", "foy", 300],
    ],
    "10 Ekim'in boş raporu föyü yine geçer (gün gitmez); 11 Ekim rapor; 12 Ekim föy",
  );
  assert.deepEqual(days, eskiUc(inputs), "içe aktarım yokken MP5 öncesiyle aynı");
});

test("içe aktarılan gün boşsa (Patron'da satış yok) gün gitmez; rapor yerine geçmez", () => {
  const days = uc([elle("kasa_raporu", "2026-10-05", { nakit: 50, kart: 0 }), patron("2026-10-05", { nakit: 0, kart: 0, indirim: 0, odenmez: 0, fis: 0, zNo: "" })]);
  assert.deepEqual(days, []);
});

test("geçiş günü ve sonrası etkilenmez: uçta hiç yok; 28 Kasım (AsilPOS'un satışsız deneme raporu) içe aktarılanla gelir", () => {
  assert.deepEqual(WINDOW, { from: "2025-10-25", to: "2026-11-28" });
  const inputs = [
    // 28 Kasım: AsilPOS'un satışsız deneme gününün raporu (boş); ModPOS'ta 22.740 TL
    elle("kasa_raporu", "2026-11-28", { nakit: 0, kart: 0 }),
    elle("kasa_raporu", "2026-11-29", { nakit: 500, kart: 1_000 }),
    patron("2026-11-28", { nakit: 3_335, kart: 19_405, indirim: 0, odenmez: 0, fis: 50, zNo: "2026-147" }),
    patron("2026-11-29", { nakit: 1, kart: 1, indirim: 0, odenmez: 0, fis: 1, zNo: "X" }),
    patron("2026-11-30", { nakit: 1, kart: 1, indirim: 0, odenmez: 0, fis: 1, zNo: "Y" }),
  ];
  const days = uc(inputs);
  assert.deepEqual(
    days.map((d) => [d.date, d.kaynak, d.ciro, d.zNo]),
    [["2026-11-28", "ice_aktarim", 22_740, "2026-147"]],
  );
  assert.deepEqual(eskiUc(inputs), [], "MP5 öncesi: boş rapor kazanıyordu, 28 Kasım 0 TL'ydi");
});

test("Kasa raporu › Günden güne değişmez: rapor ve föy kazanır, içe aktarılan yalnız onların olmadığı günde (girdinin sırasından bağımsız)", () => {
  const inputs = [
    elle("kasa_raporu", "2026-10-23", { nakit: 1_615, kart: 13_952, yemek: 1_230 }),
    elle("foy", "2026-10-29", { nakit: 6_417, kart: 17_773.5, yemek: 1_780 }),
    patron("2026-10-22", { nakit: 100, kart: 900, indirim: 0, odenmez: 0, fis: 10, zNo: "2026-110" }),
    patron("2026-10-23", { nakit: 1_615, kart: 14_447, yemek: 1_230, indirim: 273, odenmez: 500, fis: 54, zNo: "2026-111" }),
    patron("2026-10-29", { nakit: 6_417.25, kart: 17_773.5, yemek: 1_780, indirim: 1_869.25, odenmez: 735, fis: 59, zNo: "2026-117" }),
  ];
  const kasa = kasaImportedDays(inputs, { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(
    kasa.map((d) => d.date),
    ["2026-10-22"],
  );
  assert.deepEqual(kasaImportedDays(modposKaynakSirasi(inputs, MODPOS_UC_SIRASI), { from: "2026-10-01", to: "2026-10-31" }), kasa, "ucun sırasıyla verilse de aynı");
  // Uç aynı girdilerden üç günü de içe aktarılandan verir
  assert.deepEqual(
    uc(inputs).map((d) => [d.date, d.kaynak]),
    [
      ["2026-10-22", "ice_aktarim"],
      ["2026-10-23", "ice_aktarim"],
      ["2026-10-29", "ice_aktarim"],
    ],
  );
});

test("Ekim örneği (Tuzla, 1 Aralık analizi): uç arşivle eşleşir 584.950,50; MP5 öncesi 584.505,25 (−445,25)", () => {
  // Ekim'in öteki 28 günü iki kaynakta aynı: tek satırda toplandı (rapor ve içe aktarılan aynı rakam)
  const rest = 584_950.5 - (17_292 + 20_776.75 + 25_970.75);
  assert.equal(rest, 520_911);
  const inputs = [
    elle("kasa_raporu", "2026-10-01", { nakit: 0, kart: rest }),
    elle("kasa_raporu", "2026-10-23", { nakit: 1_615, kart: 13_952, yemek: 1_230, indirim: 273 }),
    elle("kasa_raporu", "2026-10-24", { nakit: 1_573.75, kart: 18_883, yemek: 370, indirim: 338.25 }),
    elle("foy", "2026-10-29", { nakit: 6_417, kart: 17_773.5, yemek: 1_780 }),
    patron("2026-10-01", { nakit: 0, kart: rest, indirim: 0, odenmez: 0, fis: 1_500, zNo: "2026-089" }),
    patron("2026-10-23", { nakit: 1_615, kart: 14_447, yemek: 1_230, indirim: 273, odenmez: 500, fis: 54, zNo: "2026-111" }),
    patron("2026-10-24", { nakit: 1_573.75, kart: 18_833, yemek: 370, indirim: 338.25, odenmez: 1_955, fis: 54, zNo: "2026-112" }),
    patron("2026-10-29", { nakit: 6_417.25, kart: 17_773.5, yemek: 1_780, indirim: 1_869.25, odenmez: 735, fis: 59, zNo: "2026-117" }),
  ];
  const yeni = uc(inputs);
  const eski = eskiUc(inputs);
  assert.equal(kurus(yeni), 58_495_050, "arşiv (Patron) Ekim toplamı");
  assert.equal(kurus(eski), 58_450_525, "MP5 öncesi besleme");
  assert.equal(kurus(yeni) - kurus(eski), 44_525, "23 Eki +495, 24 Eki −50, 29 Eki +0,25");
  assert.ok(yeni.every((d) => d.kaynak === "ice_aktarim"), "her gün içe aktarılandan");
  assert.deepEqual(
    yeni.map((d) => [d.date, d.ciro, d.odenmez, d.fis]),
    [
      ["2026-10-01", rest, 0, 1_500],
      ["2026-10-23", 17_292, 500, 54],
      ["2026-10-24", 20_776.75, 1_955, 54],
      ["2026-10-29", 25_970.75, 735, 59],
    ],
  );
});

test("bilinen fark: 5 ve 8 Kasım uçta Patron'un rakamıyla (iptal siparişin kısmi nakdi +300, +110); 2 Kasım nakit ve yemek doğru", () => {
  const days = uc([
    elle("kasa_raporu", "2026-11-02", { nakit: 1_280, kart: 21_962.25, yemek: 1_049 }),
    elle("kasa_raporu", "2026-11-05", { nakit: 1_117.5, kart: 15_820.5, yemek: 1_290, indirim: 232 }),
    elle("foy", "2026-11-08", { nakit: 2_685, kart: 26_134, yemek: 1_465 }),
    patron("2026-11-02", { nakit: 1_049, kart: 21_962.25, yemek: 1_280, indirim: 0, odenmez: 0, fis: 60, zNo: "2026-121" }),
    patron("2026-11-05", { nakit: 1_417.5, kart: 15_820.5, yemek: 1_290, indirim: 232, odenmez: 775, fis: 51, zNo: "2026-124" }),
    patron("2026-11-08", { nakit: 2_795, kart: 26_134, yemek: 1_465, indirim: 56, odenmez: 455, fis: 65, zNo: "2026-127" }),
  ]);
  assert.deepEqual(
    days.map((d) => [d.date, d.ciro, d.nakit, d.yemek]),
    [
      ["2026-11-02", 24_291.25, 1_049, 1_280],
      ["2026-11-05", 18_528, 1_417.5, 1_290],
      ["2026-11-08", 30_394, 2_795, 1_465],
    ],
    "Z ve tamamlanan siparişler 18.228 ve 30.284 der: veri düzeltmesi ayrı iş (docs/ASILPOS.md › Bilinen fark)",
  );
});

const G: ModposIsaretGirdisi = {
  switchDay: SWITCH,
  iceAktarim: "1|0|2026-11-29 23:15:00+03|",
  rapor: "120|2026-11-28 23:46:00+03|130|abc",
  foy: "22|2026-11-28 09:00:00+03|def",
  liste: "900|1234|ghi",
  kapsam: '[["2026-11","2026-11-28"]]',
};

test("işaret: kural sürümü 2; aynı girdiyle MP5 öncesinin işaretine eşit değil (kasalar bir kez yeniden çeker); sonra yalnız girdiler değişince değişir", () => {
  assert.equal(MODPOS_ISARET_KURALI, 2);
  const eski = createHash("sha256")
    .update(JSON.stringify([1, G.switchDay, G.iceAktarim, G.rapor, G.foy, G.liste, G.kapsam]))
    .digest("hex")
    .slice(0, 16);
  assert.equal(modposIsaret(G, 1), eski, "sürüm 1 MP5 öncesinin işaretiyle aynı hesap");
  const yeni = modposIsaret(G);
  assert.notEqual(yeni, eski, "kural değişti: işaret bir kez değişir");
  assert.match(yeni, MODPOS_ISARET_DESENI, "biçim aynı (16 hane, sözleşmenin deseni)");
  assert.equal(yeni.length, 16);
  assert.equal(modposIsaret({ ...G }), yeni, "aynı girdi aynı işaret (kararlı)");
  assert.notEqual(modposIsaret({ ...G, iceAktarim: "2|0|2026-12-01 10:00:00+03|" }), yeni, "yeni içe aktarma işareti oynatır");
  assert.notEqual(modposIsaret({ ...G, iceAktarim: "1|1|2026-11-29 23:15:00+03|2026-12-01 10:00:00+03" }), yeni, "Geri al işareti oynatır");
});

test("tel: uç ucun sırasıyla, Kasa raporu Kasa'nın sırasıyla okur; sıra başka yerde kullanılmaz; şube hep verilen şube", () => {
  const serve = read("src/server/asilpos/modpos-gunler.ts");
  const load = serve.slice(serve.indexOf("export async function loadModposDays"), serve.indexOf("async function loadModposDayInputs"));
  assert.match(load, /modposDays\(modposKaynakSirasi\(inputs, MODPOS_UC_SIRASI\), window\)/);
  const kasa = serve.slice(serve.indexOf("export async function loadKasaImportedDays"), serve.indexOf("export async function loadKasaFirstDay"));
  assert.doesNotMatch(kasa, /MODPOS_UC_SIRASI/);
  assert.match(read("src/lib/asilpos/modpos-gunler.ts"), /importedOnly\(modposDays\(modposKaynakSirasi\(inputs, MODPOS_KASA_SIRASI\), window\)\)/);
  // Girdiler hep verilen şubenin satırları (Tuzla'nın içe aktarımı Marina'ya karışmaz)
  const inputs = serve.slice(serve.indexOf("async function loadModposDayInputs"), serve.indexOf("export async function loadKasaImportedDays"));
  assert.match(inputs, /eq\(s\.cashReports\.branchId, sube\)/);
  assert.match(inputs, /loadModposSheets\(window\.from, window\.to, db, \{ branchId: sube \}\)/);
  assert.match(inputs, /sh\.branchId === sube/);
  assert.match(inputs, /loadImportedDays\(db, sube, window\.from, window\.to\)/);
  assert.match(read("src/server/asilpos/modpos-gecmis.ts"), /eq\(s\.modposImportDays\.branchId, branchId\), gte\(s\.modposImportDays\.date, from\)/);
  // Ucun sırası yalnız uçta: panelin ay rakamı (Gelir-gider, Satışlar, Genel bakış) ve Kasa raporu bunu okumaz
  // Yorum satırları sayılmaz (belgeler adını anar)
  const code = (f: string) => read(f).split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  const users = walk("src").filter((f) => /\bMODPOS_UC_SIRASI\b/.test(code(f)));
  assert.deepEqual(users.sort(), ["src/lib/asilpos/modpos-gunler.ts", "src/server/asilpos/modpos-gunler.ts"]);
  for (const f of ["src/server/data/cash-reports.ts", "src/lib/cash-month.ts"]) assert.doesNotMatch(read(f), /modpos-gunler|modposImportDays|MODPOS_UC_SIRASI/, f);
  // İşaret kural sürümüyle hesaplanır (bağlantı yanıtı ve Ayarlar kartı aynı işlevi çağırır)
  assert.match(read("src/lib/asilpos/modpos-isaret.ts"), /JSON\.stringify\(\[kural, g\.switchDay, g\.iceAktarim, g\.rapor, g\.foy, g\.liste, g\.kapsam\]\)/);
  assert.match(read("src/server/asilpos/modpos-isaret.ts"), /return modposIsaret\(\{ switchDay, iceAktarim: r\.ice \?\? "", rapor: r\.rapor \?\? "", foy: r\.foy \?\? "", liste: r\.liste \?\? "", kapsam \}\);/);
});

test("görünen metin: önizleme ve işlem geçmişi yeni kuralı söyler; 'lafmaliyet' ve 'ladmin' yok", () => {
  const ui = read("src/app/panel/ayarlar/modpos-gecmis-client.tsx");
  assert.match(ui, /Kasa raporu da var \(rapor değişmez, kasaya içe aktarılan gider\)/);
  assert.match(ui, /Eski kasa kaydı da var \(kayıt değişmez, kasaya içe aktarılan gider\)/);
  assert.doesNotMatch(ui, /kasaya rapor gider|kasaya föy gider/);
  const action = read("src/server/actions/modpos-gecmis.ts");
  assert.match(action, /günde kasa raporu ya da föy de var, kasaya içe aktarılan gider/);
  for (const t of [ui, action]) assert.doesNotMatch(t, /lafmaliyet|ladmin/i);
});

test("görünen metin: eski kasa geçmişi kartı ve Geri al yeni kuralı söyler, eski 'onlar geçer' kalmadı", () => {
  const card = read("src/app/panel/ayarlar/modpos-gecmis-card.tsx");
  assert.match(card, /Kasaya giden eski dönemde içe aktarılan gün esastır: kasa raporu ya da eski kasa kaydı olan günde de kasaya\s+içe aktarılan gider/);
  assert.doesNotMatch(card, /onlar geçer/);
  const ui = read("src/app/panel/ayarlar/modpos-gecmis-client.tsx");
  assert.match(ui, /Kasa bir sonraki çekimde bu günleri yeniden alır: kasa raporu ya da föyü olan gün onların rakamıyla gelir, ikisi de olmayan gün bırakılır\./);
  assert.doesNotMatch(ui, /Kasa bir sonraki çekimde bu günleri bırakır/);
  // Yorumlar da eski önceliği uca yazmaz (uçta içe aktarılan esas; Kasa raporu'nda en sonda)
  for (const f of ["src/app/panel/ayarlar/modpos-gecmis-card.tsx", "src/app/panel/ayarlar/modpos-gecmis-client.tsx", "src/app/panel/kasa/page.tsx"])
    assert.doesNotMatch(read(f), /ucun önceliğiyle \(kasa raporu|en düşük önceliktir \(kasa raporu|kasaya onların gideceğini/, f);
  for (const t of [card, ui]) assert.doesNotMatch(t, /lafmaliyet|ladmin/i);
});
