// Dil form açıkken değişir (docs/DIL.md › Sayılar): kutulardaki yazım yazıldığı dilde okunur, yeni dilde yazılır.
// Kaydedilen sayı ve bu cihazdaki taslak değişmez; dokunulmamış kutu "değişti" görünmez.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { okcFieldsOf, okcValuesOf } from "../src/app/panel/kasa/okc-form";
import { countDraftJson, ekKalemleriCevir, extraPrice, extraQty, formQty, invalidCount, parseCountDraft, sayimKutulariniCevir } from "../src/app/panel/sayim/logic";
import { oranlariCevir, checkRates } from "../src/app/panel/personel/rates";
import { alanCevir, fieldPayload, fieldText, fieldValue } from "../src/app/panel/satislar/sales-logic";
import { cashDraftJson, kasaKutulariniCevir, parseCashDraft } from "../src/lib/cash-draft";
import { olcumCevir, parseReading } from "../src/lib/checklists";
import { readPackagePrice } from "../src/lib/count-item";
import type { Dil } from "../src/lib/dil";
import { okunanMiktar } from "../src/lib/dil/okunan-miktar";
import { belirsizMi, ortakBicim } from "../src/lib/dil/ortak-bicim";
import { belirsizSozu, sayiMetin } from "../src/lib/dil/sayi-metin";
import { taslakMiktari, taslakSayisi } from "../src/lib/dil/taslak-sayi";
import { paraBicimi } from "../src/lib/format";
import { parseThresholdInput, thresholdInputValue } from "../src/lib/stock-estimate";
import { entryDraftJson, parseEntryDraft } from "../src/lib/stok-defteri/mal-girisi-taslak";

const KOK = join(import.meta.dirname, "..");
const kaynak = (p: string) => readFileSync(join(KOK, p), "utf8");

test("kasa formu: Türkçe yazılmış tutarlar İngilizcede aynı sayı kaydedilir ve taslakta kalır", () => {
  const yazilan = { zTotal: "1.250", cash: "1,5", zNo: "0012", receipts: "1.250", note: "1.250 bozuk", cashOutNote: "1,5", card: "" };
  const en = kasaKutulariniCevir(yazilan, "tr", "en");
  assert.deepEqual(en, { ...yazilan, zTotal: "1250", cash: "1.5" });
  assert.deepEqual([ortakBicim("en").tutarOku(en.zTotal), ortakBicim("en").tutarOku(en.cash)], [1250, 1.5]);
  // Taslak yeni dilin işaretiyle yeniden yazılır; hangi dilde açılırsa açılsın aynı sayı
  const taslak = { values: en, counter: null, photos: [], revision: 0, branch: "tuzla", date: "2026-12-23", by: "", at: "" };
  const bek = { branch: "tuzla", date: "2026-12-23", revision: 0, keys: Object.keys(yazilan) };
  for (const dil of ["tr", "en"] as Dil[]) {
    const v = parseCashDraft(cashDraftJson(taslak, "en"), bek, dil)!.values;
    assert.deepEqual([ortakBicim(dil).tutarOku(v.zTotal), ortakBicim(dil).tutarOku(v.cash)], [1250, 1.5], dil);
  }
  assert.deepEqual(kasaKutulariniCevir(en, "en", "tr"), { ...yazilan, zTotal: "1250" });
});

test("yazarkasa kutuları: çevrilen tutar aynı kaydedilir, İngilizcede \"1.250\" sorulur", () => {
  const bos = okcValuesOf(null);
  const tr = { ...bos, okcTotal: "1.250", okcCash: "1.248,5", okcCard: "1,5" };
  const en = kasaKutulariniCevir(tr, "tr", "en");
  const oku = (v: typeof tr, dil: Dil) => okcFieldsOf(v, paraBicimi("TRY"), dil).fields;
  assert.deepEqual(oku(en, "en"), oku(tr, "tr"));
  assert.match(okcFieldsOf({ ...bos, okcTotal: "1.250", okcCash: "0", okcCard: "0" }, paraBicimi("TRY"), "en").errors.okcTotal ?? "", /two ways/);
});

const SATIRLAR = [
  { id: 1, archived: false, qty: null, unitNow: "KG", countUnit: "KG" },
  { id: 2, archived: false, qty: null, unitNow: "ADET", countUnit: "ADET" },
  { id: 3, archived: false, qty: 1.333, unitNow: "ADET", countUnit: "ADET" },
  { id: 4, archived: false, qty: 2.5, unitNow: "LT", countUnit: "LT" },
];
const kutular = (dil: Dil) => Object.fromEntries(SATIRLAR.map((l) => [l.id, ortakBicim(dil).adetGirdisi(l.qty, l.countUnit)])) as Record<number, string>;

test("sayım: yazılan miktar ve taslak aynı sayı, dokunulmamış satır kayıtlı yazımıyla", () => {
  const tr: Record<number, string> = { ...kutular("tr"), 1: "1.250", 2: "1.250" };
  const en = sayimKutulariniCevir(tr, SATIRLAR, "tr", "en");
  assert.deepEqual(SATIRLAR.map((l) => formQty(l, en[l.id], "en")), SATIRLAR.map((l) => formQty(l, tr[l.id], "tr")));
  assert.deepEqual(SATIRLAR.map((l) => formQty(l, en[l.id], "en")), [1.25, 1250, 1.333, 2.5]);
  assert.deepEqual([en[3], en[4]], [kutular("en")[3], kutular("en")[4]]);
  const birim = (id: string) => SATIRLAR.find((l) => String(l.id) === id)!.countUnit;
  const json = countDraftJson({ values: { "1": en[1], "2": en[2] }, prefilled: [], extras: null, by: null }, "en");
  for (const dil of ["tr", "en"] as Dil[]) {
    const v = parseCountDraft(json, undefined, dil, birim).values;
    assert.deepEqual([formQty(SATIRLAR[0], v["1"], dil), formQty(SATIRLAR[1], v["2"], dil)], [1.25, 1250], dil);
  }
  // İngilizce açılıp Türkçeye dönülen form da aynı
  assert.deepEqual(SATIRLAR.map((l) => formQty(l, sayimKutulariniCevir(en, SATIRLAR, "en", "tr")[l.id], "tr")), [1.25, 1250, 1.333, 2.5]);
});

test("ek kalemler: kayıtlı satır kayıtlı yazımını alır, yazılan satır çevrilir", () => {
  const kayitli = (dil: Dil) => [{ name: "Peçete", unit: "ADET", qty: dil === "tr" ? "1.500" : "1500", unitPrice: dil === "tr" ? "1.250,5" : "1250.5" }];
  const yeni = { name: "Buz", unit: "KG", qty: "1.250", unitPrice: "1,5" };
  const en = ekKalemleriCevir([...kayitli("tr"), yeni], kayitli, "tr", "en");
  assert.deepEqual(en[0], kayitli("en")[0]);
  assert.deepEqual([extraQty(en[1], "en"), extraPrice(en[1], "en")], [extraQty(yeni, "tr"), extraPrice(yeni, "tr")]);
  assert.deepEqual(ekKalemleriCevir(en, kayitli, "en", "tr")[0], kayitli("tr")[0]);
});

test("mal girişi, paket ve eşik: miktar birimiyle, tutar tutar kuralıyla", () => {
  assert.equal(ortakBicim("en").miktarOku(taslakMiktari("1.250", "tr", "en", "KG"), "KG"), 1250);
  assert.equal(ortakBicim("tr").miktarOku(taslakMiktari("1.250", "en", "tr", "KG"), "KG"), 1.25);
  assert.equal(taslakSayisi("1,5", "tr", "en"), "1.5");
  // Birimi seçilmemiş taslak satırı malzemenin birimiyle okunur
  const giris = { userId: 1, branch: "tuzla", day: "2026-12-23", date: "2026-12-23", lines: [{ ingredientId: "5", qty: "1.250", unit: "" }], supplier: "", note: "", invoiceId: null, clientKey: null, at: "" };
  assert.equal(parseEntryDraft(entryDraftJson(giris, "en"), giris, "tr", () => "KG")?.lines[0].qty, "1,25");
  assert.match(readPackagePrice("1.250", "en").error ?? "", /two ways/);
  assert.deepEqual(readPackagePrice("1.250", "tr"), { value: 1250, error: null });
  // Eşik yazıldığı dilde okunur, hatası isteğin dilinde
  assert.deepEqual(parseThresholdInput("2.5", 1000, "en"), { value: 2500 });
  assert.match((parseThresholdInput("1.250", 1, "en") as { error: string }).error, /two ways/);
  assert.match((parseThresholdInput("-1", 1000, "tr", "en") as { error: string }).error, /negative/i);
  for (const [own, f] of [[1333, 1000], [1.333, 1], [1500, 1]] as const) assert.deepEqual(parseThresholdInput(thresholdInputValue(own, f, "en"), f, "en"), { value: own });
});

test("miktar kutusu ayraçlı yazımı nasıl okuduğunu söyler; Türkçede ve ayraçsız yazımda susar", () => {
  assert.deepEqual(["1.250", "1,250", "1250", "", "1,5", "abc"].map((s) => okunanMiktar(s, "KG", "en")), ["= 1.25 KG", "= 1,250 KG", null, null, null, null]);
  assert.deepEqual([okunanMiktar("1,250", "ADET", "en"), okunanMiktar("1.250", "ADET", "en")], ["= 1,250 PCS", null]);
  assert.equal(okunanMiktar("2.5", "KG", "en", "LT"), "= 2.5 LT");
  assert.equal(okunanMiktar("1.250", "KG", "tr"), null);
  // Miktar okuyan her form sözü kutunun yanında yazar (sayım satırı kayıtlı yazımı da ayırır, kendi koşulu var)
  const formlar = (readdirSync(join(KOK, "src/app/panel/sayim"), { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx") && /<NumberInput/.test(kaynak(`src/app/panel/sayim/${f}`)));
  assert.deepEqual(formlar.sort(), ["add-item.tsx", "mal-girisi/entry-form.tsx", "stock-form.tsx", "tahmini/threshold-input.tsx"]);
  // Paketin içeriği gr, ml ve adettir: "1.250" orada sorulur
  for (const f of formlar) if (f !== "add-item.tsx") assert.match(kaynak(`src/app/panel/sayim/${f}`), /okunanMiktar\(/, f);
  assert.match(kaynak("src/app/panel/sayim/stock-form.tsx"), /okunanMiktar\(e\.qty, e\.unit, dil\)/, "listede olmayanlar");
});

test("İngilizcede iki türlü okunan yazım Türkçeye geçince kaybolmaz, 1250 de sayılmaz: soru işaretiyle durur, kutu sorar", () => {
  const tr = ortakBicim("tr");
  for (const [yazi, birim] of [["1.250", undefined], ["1.250", "ADET"]] as const) {
    const kutu = taslakSayisi(yazi, "en", "tr", birim);
    assert.equal(kutu, `${yazi}?`);
    assert.ok(belirsizMi(tr.tutarOku(kutu)) && belirsizMi(tr.adetOku(kutu, "ADET")) && belirsizMi(tr.miktarOku(kutu, "KG")), kutu);
    // Yeniden İngilizceye dönülürse yazılan geri gelir, orada da sorulur
    assert.equal(taslakSayisi(kutu, "tr", "en", birim), yazi);
    assert.equal(taslakSayisi(kutu, "tr", "tr", birim), kutu);
  }
  assert.equal(taslakMiktari("28.500", "en", "tr", "ADET"), "28.500?");
  assert.equal(belirsizSozu("28.500?", "tr"), "Bu sayı iki türlü okunuyor; 28500 ya da 28,5 diye yazın");
  // Türkçede tek türlü okunan yazım sorulmaz
  for (const [yazi, sayi] of [["1.234,5", 1234.5], ["1.234.567", 1234567]] as const) {
    assert.equal(taslakSayisi(yazi, "en", "tr"), yazi);
    assert.equal(tr.tutarOku(yazi), sayi);
  }
  // Kişi soruyu yazarak yanıtlar
  assert.deepEqual([tr.tutarOku("1250"), tr.tutarOku("1,25"), tr.tutarOku("1.250")], [1250, 1.25, 1250]);
  // Türkçede tek türlü okunan ve hiç okunamayan yazım olduğu gibi
  assert.equal(taslakSayisi("1,5", "en", "tr"), "1,5");
  assert.equal(taslakSayisi("abc", "tr", "en"), "abc");
  assert.equal(taslakSayisi("1.250", "en", "tr", "KG"), "1,25");
});

test("sayım kutusu, kasa ve ay bilgisi: iki türlü okunan yazım Türkçede kaydedilmez, kutuda durur", () => {
  const satir = { id: 1, archived: false, qty: null, unitNow: "ADET", countUnit: "ADET" };
  const kutular = sayimKutulariniCevir({ 1: "1.250" }, [satir], "en", "tr");
  assert.deepEqual([kutular, formQty(satir, kutular[1], "tr"), invalidCount(satir, kutular[1], "tr")], [{ 1: "1.250?" }, null, true]);
  assert.equal(ortakBicim("tr").tutarOku(kasaKutulariniCevir({ cash: "1.250" }, "en", "tr").cash) === 1250, false);
  assert.equal(alanCevir("posRevenue", "1.250", [], "en", "tr"), "1.250?");
  assert.equal(fieldValue("posRevenue", "1.250?", "tr"), null);
});

test("maaş, avans, harcama, ödeme ve bakiye: \"1.250\" ve \"28.500\" İngilizcede sorulur, Türkçede 1250 ve 28500; açık formdaki yazım aynı tutar kalır", () => {
  for (const [yazi, tutar] of [["1.250", 1250], ["28.500", 28_500]] as const) {
    assert.ok(belirsizMi(ortakBicim("en").tutarOku(yazi)), yazi);
    assert.equal(ortakBicim("tr").tutarOku(yazi), tutar);
    assert.equal(ortakBicim("en").tutarOku(taslakSayisi(yazi, "tr", "en")), tutar, "dil form açıkken değişti");
    // Ay bilgisi formunun tutarları da
    assert.equal(fieldValue("posRevenue", yazi, "en"), null, yazi);
    assert.equal(fieldValue("posRevenue", yazi, "tr"), tutar);
  }
});

test("ay bilgisi formu: yazılan tutar dil değişince aynı sayı, dokunulmamış alan kayıtlı yazımıyla (elle yazılmış sayılmaz)", () => {
  assert.equal(fieldValue("posRevenue", alanCevir("posRevenue", "1.250", [], "tr", "en"), "en"), 1250);
  assert.equal(fieldValue("cardShare", alanCevir("cardShare", "83,2", [], "tr", "en"), "en"), 0.832);
  assert.equal(alanCevir("openDays", "23", [23], "tr", "en"), "23");
  const kasa = 245_300.5;
  const text = alanCevir("posRevenue", fieldText("posRevenue", kasa, "tr"), [null, kasa], "tr", "en");
  assert.equal(text, fieldText("posRevenue", kasa, "en"));
  assert.equal(fieldPayload("posRevenue", { mode: "elle", text, kasa, manualBefore: false }, "en"), null);
});

test("SGK oranları ve ölçüm: yazılan değer dil değişince aynı okunur", () => {
  const r = { isciSgk: "14", isciIssizlik: "%1", isverenSgk: "19,75", isverenIssizlik: "2" };
  const en = oranlariCevir(r, "tr", "en");
  assert.deepEqual(checkRates(en, "en").values, checkRates(r, "tr").values);
  assert.equal(checkRates(en, "en").ok, true);
  assert.deepEqual(oranlariCevir({ ...r, isverenSgk: "abc" }, "tr", "en").isverenSgk, "abc");
  for (const [yazi, v] of [["3,5", 3.5], ["1.250", 1.25], ["−18", -18]] as const) assert.equal(parseReading(olcumCevir(yazi, "tr", "en"), false, "en"), v, yazi);
  assert.equal(parseReading(olcumCevir("1,250", "en", "tr"), false, "tr"), 1250);
  assert.equal(olcumCevir("", "tr", "en"), "");
  // Kayıtlı sınır kutuya kişinin yazımıyla gelir: değiştirilmeden kaydedilince sorulmaz
  assert.match(kaynak("src/app/panel/kontrol/duzenle/[id]/template-editor.tsx"), /boundText\(item\?\.min \?\? null, dil\)[\s\S]*boundText\(item\?\.max \?\? null, dil\)/);
});

/** Çevrilmiş ekranların tutar, miktar ve ölçüm kutuları */
const FORMLAR = [
  "kasa/cash-form.tsx", "kasa/cash-out-dialog.tsx", "sayim/stock-form.tsx", "sayim/add-item.tsx", "sayim/mal-girisi/entry-form.tsx", "sayim/tahmini/threshold-input.tsx",
  "personel/staff-editor.tsx", "personel/avans/advance-board.tsx", "harcamalar/monthly-expenses.tsx", "hatirlaticilar/reminder-sheet.tsx", "hatirlaticilar/nakit/balance-dialog.tsx",
  "onaylar/review-list.tsx", "zayi/waste-board.tsx", "satislar/sales-client.tsx", "kontrol/[id]/run-form.tsx", "kontrol/duzenle/[id]/template-editor.tsx", "ay-sonu-hedef.tsx", "gelir-gider/pnl-grid.tsx", "gelir-gider/month-view.tsx", "giderler/expenses-client.tsx",
  "subeler/[id]/ozet-tabani-card.tsx", "ayarlar/settings-client.tsx", "ayarlar/payroll-settings-card.tsx", "ayarlar/asistan-izinleri.tsx",
];

test("sayı kutusu olan her form dil değişince çevirir ve tutarı tutar kuralıyla okur", () => {
  for (const p of FORMLAR) {
    const s = kaynak(`src/app/panel/${p}`);
    assert.match(s, /useYazimDili\(dil, /, p);
    assert.doesNotMatch(s, /\bsayiOku\b/, p);
  }
  assert.doesNotMatch(kaynak("src/app/panel/kasa/okc-form.ts"), /\bsayiOku\b/);
  // Listede olmayan yeni form da burada yakalanır; kalan kullanım tam gün sayısı (0–30, 0–120) ve kart oranı (yüzde; Satışlar ve Şubeler)
  const okuyan = (readdirSync(join(KOK, "src/app/panel"), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && /\bsayiOku\b/.test(kaynak(`src/app/panel/${f}`)));
  assert.deepEqual(okuyan.sort(), ["hatirlaticilar/notifications-section.tsx", "satislar/sales-logic.ts", "subeler/branches-admin.tsx"]);
  assert.match(kaynak("src/app/panel/subeler/branches-admin.tsx"), /useYazimDili\(dil, /);
  assert.equal(kaynak("src/app/panel/satislar/sales-logic.ts").match(/\bsayiOku\b/g)?.length, 1);
});
