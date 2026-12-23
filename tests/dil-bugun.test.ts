// Bugün, Onaylar, Zayi ve Siparişler'in kurduğu cümleler (docs/DIL.md), veritabanısız:
// - dil verilmeyen çağrı bugünkü Türkçe metni verir (dil seçmeyen kişi; metinler 0.140.0'ın çıktısıdır)
// - İngilizcesi doğal sözle, tekil ve çoğuluyla; kayıtta yazılı ad ve kaydın para birimi çevrilmez
// Çalıştırma: npx tsx --test tests/dil-bugun.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { cashOutCardTitle, cashOutFlags, cashOutRequestTitle, lineChanges, lineText, type CashOutLineT } from "../src/lib/cash-out-requests";
import { unpricedNotice } from "../src/lib/count-item";
import type { Dil } from "../src/lib/dil";
import { bicim } from "../src/lib/dil/bicim";
import { cozHata } from "../src/lib/dil/hata";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { genelBakisDokumMetin } from "../src/lib/genel-bakis-dokum-metin";
import { genelBakisKartMetin } from "../src/lib/genel-bakis-kart-metin";
import { inactiveIngredientsIssue, negativeQtyIssue, pendingSummary } from "../src/lib/recipe-change";
import { daysLeftLabel } from "../src/lib/reminders";
import { callAckDoneMessage, callGoneMessage } from "../src/lib/site-orders/calls";
import { staleMessage } from "../src/lib/site-orders/stage";
import { requestCountsText } from "../src/lib/staff-requests";
import { wasteItemText } from "../src/lib/waste-requests";
import { zayiIstekMetin } from "../src/lib/zayi-metin";

const SATIR: CashOutLineT = { kind: "harcama", amount: 125.5, store: "Market", description: "Buz", receiptDate: null, receiptNo: null, vat: null, docType: "yok", categoryId: null, photoId: null };
/** Ekranın verdiği biçim: kişinin dilinde, kaydın para biriminde */
const para = (dil?: Dil) => ortakBicim(dil).paraBicimi("TRY");

/** [ad, çağrı, Türkçesi, İngilizcesi] */
const CUMLELER: [string, (dil?: Dil) => unknown, unknown, unknown][] = [
  ["zayi satırı", (d) => wasteItemText({ name: "Muffin", qty: 2.5, unit: "dilim" }, d), "Muffin 2,5 dilim", "Muffin 2.5 slices"],
  ["kasadan çıkan isteğinin kartı", (d) => cashOutCardTitle("ekle", "2026-10-22", d), "Kasadan çıkan ekleme · 22 Ekim Perşembe", "Cash out to add · Thursday 22 October"],
  ["satır", (d) => lineText(SATIR, para(d), d), "Market · 125,50\u00a0₺", "Market · 125.50\u00a0₺"],
  ["satırın değişen yanı", (d) => lineChanges(SATIR, { ...SATIR, amount: 90, store: "Bakkal" }, para(d), d), ["Tutar: 125,50\u00a0₺ → 90\u00a0₺", "Yer: Market → Bakkal"], ["Amount: 125.50\u00a0₺ → 90\u00a0₺", "Place: Market → Bakkal"]],
  [
    "istekteki işaret",
    (d) => cashOutFlags({ op: "ekle", line: { kind: "harcama", amount: 9000, photoId: null }, dayClosed: true, reportDiff: -20 }, para(d), d),
    ["Kapanmış güne fişsiz çıkış ekleniyor"],
    ["Cash out without a receipt is being added to a closed day"],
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
];

for (const [ad, cagri, tr, en] of CUMLELER)
  test(ad, () => {
    assert.deepEqual(cagri(), tr);
    assert.deepEqual(cagri("tr"), tr);
    assert.deepEqual(cagri("en"), en);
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
