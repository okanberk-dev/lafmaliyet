// Bugün, Onaylar, Zayi ve Siparişler'in kurduğu cümleler (docs/DIL.md), veritabanısız:
// - dil verilmeyen çağrı bugünkü Türkçe metni verir (dil seçmeyen kişi; metinler 0.140.0'ın çıktısıdır)
// - İngilizcesi doğal sözle, tekil ve çoğuluyla; kayıtta yazılı ad ve kaydın para birimi çevrilmez
// Çalıştırma: npx tsx --test tests/dil-bugun.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import ts from "typescript";

import { zNoOrder } from "../src/lib/cash-report";
import { cashOutCardTitle, cashOutFlags, cashOutRequestTitle, lineChanges, lineText, type CashOutLineT } from "../src/lib/cash-out-requests";
import { bugunMetin } from "../src/lib/bugun-metin";
import { kasaIc } from "../src/lib/asilpos/kasa-adi";
import { unpricedNotice } from "../src/lib/count-item";
import type { Dil } from "../src/lib/dil";
import { bicim } from "../src/lib/dil/bicim";
import { cozHata } from "../src/lib/dil/hata";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { ekranParaMetin } from "../src/lib/ekran-para-metin";
import { paraKapaliNedeni } from "../src/lib/ekran-para";
import { genelBakisDokumMetin } from "../src/lib/genel-bakis-dokum-metin";
import { genelBakisKartMetin } from "../src/lib/genel-bakis-kart-metin";
import { giderGrubuMetin } from "../src/lib/gider-grubu-metin";
import { onayKasaMetin } from "../src/lib/onaylar-kasa-metin";
import { onayMetin } from "../src/lib/onaylar-metin";
import { onayGrubuBasligi } from "../src/lib/perakende/magaza-bildirim";
import { inactiveIngredientsIssue, negativeQtyIssue, pendingSummary, qtyLabel } from "../src/lib/recipe-change";
import { daysLeftLabel } from "../src/lib/reminders";
import { soldOutLineText } from "../src/lib/site-menu/sold-out";
import { callAckDoneMessage, callGoneMessage } from "../src/lib/site-orders/calls";
import { staleMessage } from "../src/lib/site-orders/stage";
import { requestCountsText } from "../src/lib/staff-requests";
import { qtyText } from "../src/lib/waste";
import { wasteItemText } from "../src/lib/waste-requests";
import { zayiMetin } from "../src/lib/zayi-ekran-metin";
import { zayiIstekMetin } from "../src/lib/zayi-metin";

import { KOK, tsDosyalari } from "./helpers/dil-katalog";

const SATIR: CashOutLineT = { kind: "harcama", amount: 125.5, store: "Market", description: "Buz", receiptDate: null, receiptNo: null, vat: null, docType: "yok", categoryId: null, photoId: null };
/** Ekranın verdiği biçim: kişinin dilinde, kaydın para biriminde */
const para = (dil?: Dil) => ortakBicim(dil).paraBicimi("TRY");

/** [ad, çağrı, Türkçesi, İngilizcesi] */
const CUMLELER: [string, (dil?: Dil) => unknown, unknown, unknown][] = [
  ["zayi satırı", (d) => wasteItemText({ name: "Muffin", qty: 2.5, unit: "dilim" }, d), "Muffin 2,5 dilim", "Muffin 2.5 slices"],
  ["kasadan çıkan isteğinin kartı", (d) => cashOutCardTitle("ekle", "2026-10-22", d), "Kasadan çıkan ekleme · 22 Ekim Perşembe", "Cash out to add · Thursday 22 October"],
  ["satır", (d) => lineText(SATIR, para(d), d), "Market · 125,50\u00a0₺", "Market · 125.50\u00a0₺"],
  ["satırın vergisi", (d) => onayKasaMetin(d).kdv(para(d).money(30.5)), "KDV 30,50\u00a0₺", "VAT 30.50\u00a0₺"],
  ["satırın değişen yanı", (d) => lineChanges(SATIR, { ...SATIR, amount: 90, store: "Bakkal" }, para(d), d), ["Tutar: 125,50\u00a0₺ → 90\u00a0₺", "Yer: Market → Bakkal"], ["Amount: 125.50\u00a0₺ → 90\u00a0₺", "Place: Market → Bakkal"]],
  [
    "istekteki işaret",
    (d) => cashOutFlags({ op: "ekle", line: { kind: "harcama", amount: 9000, photoId: null }, dayClosed: true, reportDiff: -20 }, para(d), d),
    ["Kapanmış güne fişsiz çıkış ekleniyor"],
    ["Cash out without a receipt is being added to a day already closed out"],
  ],
  ["bekleyen öneriler", (d) => pendingSummary(2, 1, d), "2 reçete değişikliği ve 1 yeni ürün önerisi onay bekliyor", "2 recipe changes and 1 new product proposal waiting for approval"],
  [
    "eksiye düşen miktar",
    (d) => negativeQtyIssue({ name: "Milk", qtyExpr: "=1-3", unit: "ml" }, -2, d),
    "Milk: miktar bugünkü ayarlarla negatif çıkıyor (1-3 = -2 ml); öneri onaylanamaz. Ayarlar'daki ölçüyü düzeltin ya da öneriyi reddedin",
    "Milk: the quantity comes out negative with today’s settings (1-3 = -2 ml); the proposal can’t be approved. Fix the measure in Settings or reject the proposal",
  ],
  [
    "pasif malzeme",
    (d) => inactiveIngredientsIssue(["Milk", "Ice"], d),
    "Milk, Ice pasif; öneri onaylanamaz. Malzemeyi Hammaddeler › Pasif'ten yeniden açın ya da öneriyi reddedin",
    "Milk, Ice: inactive, so the proposal can’t be approved. Reactivate the ingredient in Ingredients › Inactive or reject the proposal",
  ],
  ["arada değişen sipariş", (d) => staleMessage(null, d), "Sipariş bu arada değişti; ekran yenilendi.", "The order has changed; the screen is refreshed."],
  ["görülen çağrı", (d) => callAckDoneMessage("Masa 4", d), "Masa 4 · görüldü", "Table 4 · seen"],
  ["kapanmış çağrı", (d) => callGoneMessage("Masa 4", d), "Masa 4 · çağrı zaten kapanmış", "Table 4 · the call was already closed"],
  ["istek sayıları", (d) => requestCountsText([{ kind: "kasa-cikan", count: 2 }, { kind: "zayi-gec", count: 1 }], d), "2 kasadan çıkan isteği · 1 geç zayi / ikram", "2 cash out requests · 1 late waste / comp"],
  ["kalan gün", (d) => [-2, 0, 1, 5].map((n) => daysLeftLabel(n, d)), ["2 gün gecikti", "Bugün", "Yarın", "5 gün kaldı"], ["2 days overdue", "Today", "Tomorrow", "5 days left"]],
  [
    "fiyatsız hammadde",
    (d) => unpricedNotice(4, ["Milk", "Ice", "Flour", "Sugar"], 3, d),
    { title: "Fiyatı girilmemiş 4 hammadde", body: "Milk, Ice, Flour ve 1 hammadde daha · Hammaddeler'den paket fiyatını girin." },
    { title: "4 ingredients without a price", body: "Milk, Ice, Flour and 1 more ingredient · Enter the pack price under Ingredients." },
  ],
  ["tek ve çok birim", (d) => [1, 2, 0.5].map((n) => qtyText(n, "DİLİM", d)), ["1 DİLİM", "2 DİLİM", "0,5 DİLİM"], ["1 SLICE", "2 SLICES", "0.5 SLICES"]],
  ["reçete satırının tek dilimi", (d) => qtyLabel({ qty: 1, qtyExpr: null, unit: "dilim" }, d), "1 dilim", "1 slice"],
  [
    "yabancı kafede ayın zayi kaydı",
    (d) => [1, 2].map((n) => zayiMetin(d).kayit("", n)),
    ["kayıt", "kayıt"],
    ["entry", "entries"],
  ],
  [
    "uzun süredir tükenmiş ürün",
    (d) => soldOutLineText([{ id: "1", name: "Tiramisu", by: "Ayşe", at: "2026-12-21T09:00:00Z", staff: true }], new Date("2026-12-23T10:00:00Z"), d),
    { text: "Tiramisu 2 gündür tükendi: geldiyse satışa açın", tone: "warn" },
    { text: "Tiramisu has been sold out for 2 days. If it has arrived, put it back on sale", tone: "warn" },
  ],
  [
    "kapalı gün: önce kasaya bakın (Bugün)",
    (d) => bugunMetin(d).icinDediOnaylamadanOnce("Ayşe", "X", bugunMetin(d).kafeKapaliydi, kasaIc("Eski kasa", d)),
    "Ayşe X için kafe kapalıydı dedi. Onaylamadan önce o günün eski kasa / banka POS'una bakın.",
    "Ayşe said the café was closed on X. Before you approve, check the old till / the card terminal for that day.",
  ],
  [
    "kapalı gün: önce kasaya bakın (Onaylar)",
    (d) => ["Eski kasa", "AsilPOS"].map((k) => onayKasaMetin(d).onaylamadanOnceOGunun(kasaIc(k, d))),
    ["Onaylamadan önce o günün eski kasa / banka POS'una bakın; satış varsa reddedin.", "Onaylamadan önce o günün AsilPOS / banka POS'una bakın; satış varsa reddedin."],
    ["Before you approve, check the old till / the card terminal for that day; reject it if there were sales.", "Before you approve, check AsilPOS / the card terminal for that day; reject it if there were sales."],
  ],
  [
    "geç raporun Z no sırası",
    (d) => {
      const [once, sonra] = [{ date: "2026-10-13", zNo: "1203" }, { date: "2026-10-15", zNo: "1206", pending: true }];
      return [zNoOrder(once, "1204", sonra, d), zNoOrder(once, "12", null, d), zNoOrder(null, "1207", sonra, d), zNoOrder({ ...once, zNo: null }, null, null, d)].map((z) => z.text.replace(/\u00a0/g, " "));
    },
    [
      "Z no 1204 · önceki 1203 (13 Ekim) · sonraki 1206 (15 Ekim, onay bekliyor)",
      "Z no sırası tutmuyor: önceki 1203 (13 Ekim) bu rapordan büyük ya da eşit (bu rapor 12)",
      "Z no sırası tutmuyor: sonraki 1206 (15 Ekim, onay bekliyor) bu rapordan küçük ya da eşit (bu rapor 1207)",
      "Z no yok · önceki Z no yok (13 Ekim)",
    ],
    [
      "Z no. 1204 · previous 1203 (13 October) · next 1206 (15 October, waiting for approval)",
      "Z numbers are out of order: previous 1203 (13 October) is higher than or equal to this report’s (this report 12)",
      "Z numbers are out of order: next 1206 (15 October, waiting for approval) is lower than or equal to this report’s (this report 1207)",
      "No Z number · previous no Z number (13 October)",
    ],
  ],
  [
    "para biriminde kapalı ekran",
    (d) => [ekranParaMetin(d).baslik, paraKapaliNedeni("/panel/siparisler", d)],
    ["Bu ekran bu şubenin para biriminde henüz gösterilmiyor", "Türk lirasıyla çalışan şubelerde açık."],
    ["This screen isn’t available in this branch’s currency yet", "Open in branches that work in Turkish lira."],
  ],
  ["zilin onay grubu", (d) => [onayGrubuBasligi("admin", [], d), onayGrubuBasligi("staff", [], d)], ["Onaylar", "İsteklerim"], ["Approvals", "My requests"]],
];

for (const [ad, cagri, tr, en] of CUMLELER)
  test(ad, () => {
    assert.deepEqual(cagri(), tr);
    assert.deepEqual(cagri("tr"), tr);
    assert.deepEqual(cagri("en"), en);
  });

/** İşlevin içinde kişinin dilinden kurulan değişkenler: `const dil = await istekDili()`, `const { money } = bicim(dil)` … */
function kisininDilindeYazan(kaynak: string, dosya = "x.ts"): string[] {
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const gecer = (n: ts.Node, adlar: ReadonlySet<string>): boolean => {
    if (ts.isIdentifier(n)) return n.text === "istekDili" || (adlar.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n));
    return ts.forEachChild(n, (c) => gecer(c, adlar) || undefined) ?? false;
  };
  const adlari = (n: ts.BindingName): string[] => (ts.isIdentifier(n) ? [n.text] : n.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : adlari(e.name))));
  const gez = (n: ts.Node, adlar: ReadonlySet<string>): void => {
    if (ts.isBlock(n) || ts.isSourceFile(n)) adlar = new Set(adlar);
    // Metin ve biçim taşıyan değer: içinde sorgu ya da işlem olan (`await db…`) değişken kaydın kendisidir
    if (ts.isVariableDeclaration(n) && n.initializer && gecer(n.initializer, adlar) && !/\bdb\b|\btx\b|transaction/.test(n.initializer.getText(sf))) for (const a of adlari(n.name)) (adlar as Set<string>).add(a);
    if (ts.isCallExpression(n) && n.expression.getText(sf) === "logActivity" && n.arguments.some((a) => gecer(a, adlar))) out.push(`${dosya}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
    ts.forEachChild(n, (c) => gez(c, adlar));
  };
  gez(sf, new Set());
  return out;
}

test("işlem geçmişinin satırı işlemi yapanın dilinde kurulmaz: tutarı, günü ve eki hep Türkçe", () => {
  assert.equal(kisininDilindeYazan('async function f() { const { money } = bicim(await istekDili()); await logActivity(me, "Ürün", `${money(3)}`); }').length, 1);
  assert.equal(kisininDilindeYazan('async function f() { const dil = await istekDili(); const ek = ` (${longDateTR(g, dil)})`; await logActivity(me, "Ürün", `x${ek}`); }').length, 1);
  assert.equal(kisininDilindeYazan('async function f() { await logActivity(me, "Ürün", bicim("tr").money(3)); return genitive(ad, await istekDili()); }').length, 0);
  const dosyalar = tsDosyalari("src").filter((f) => !/metin\.ts$/.test(f));
  assert.deepEqual(dosyalar.flatMap((f) => { const k = readFileSync(join(KOK, f), "utf8"); return k.includes("logActivity(") && k.includes("istekDili") ? kisininDilindeYazan(k, f) : []; }), []);
});

test("isteğin kayda yazılan başlığı Türkçe", () => {
  assert.equal(cashOutRequestTitle("ekle", "2026-10-22"), "22\u00a0Ekim kasadan çıkan ekleme");
});

test("eylemin iletisi isteğin dilinde: Türkçesi kayıtlı, İngilizcesi bulunur", () => {
  const tr = zayiIstekMetin("tr");
  const en = zayiIstekMetin("en");
  for (const k of ["useDirect", "directOnly", "deleteOnly", "deleteOld", "messageShort"] as const) {
    assert.equal(cozHata(tr[k], "tr"), tr[k]);
    assert.equal(cozHata(tr[k], "en"), en[k]);
  }
});

test("biçimlenmiş sayının İngilizcesi de tekil ve çoğul", () => {
  const { num } = bicim("en");
  assert.equal(genelBakisDokumMetin("en").gun(num(1)), "1 day");
  assert.equal(genelBakisDokumMetin("en").gun(num(12)), "12 days");
  assert.equal(genelBakisKartMetin("en").satirYuklendi(num(1)), "1 line uploaded");
  assert.equal(genelBakisKartMetin("en").satirYuklendi(num(1250)), "1,250 lines uploaded");
  assert.equal(genelBakisKartMetin("tr").satirYuklendi(bicim("tr").num(1250)), "1.250 satır yüklendi");
});

test("önerinin onayı ve personel giderinin notu İngilizcede menünün sözcükleriyle", () => {
  assert.equal(onayMetin("en").onerisiOnaylandi("Ayşe"), "The proposal from Ayşe was approved.");
  assert.match(JSON.stringify(giderGrubuMetin("en")), /Employer cost in Payroll/);
  assert.doesNotMatch(JSON.stringify(giderGrubuMetin("en")), /Salaries/);
});
