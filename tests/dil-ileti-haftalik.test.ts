// Haftalık özet iki dilde (docs/HAFTALIK-OZET.md › Dil): maddeler, konu, başlık, dipnot ve düz metin. Türkçenin bayt bayt
// aynılığını ozet-turkiye-ayni ve para-altin sınar; gönderimi tests/dil-ileti-db.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { paraDilde } from "../src/lib/dil/ortak-bicim";
import type { Dil } from "../src/lib/dil";
import { paraBicimi } from "../src/lib/format";
import { weekInfo, type WeeklyItem, type WeeklySource, type WeeklySummary } from "../src/lib/weekly/core";
import { cashItem, checklistDayOf, checklistItem, commissionItems, karaokeItem, kasaItem, kasaItemPara, posPriceItem, stockItem, wasteItem, zamItem } from "../src/lib/weekly/items";
import { weekRangeText } from "../src/lib/weekly/text";
import { renderWeekly } from "../src/server/notify/weekly-template";

import { ingilizceIleti } from "./helpers/ileti-ingilizce";

const week = weekInfo("2026-11-30");
const maddeler = (dil: Dil = "tr"): WeeklyItem[] =>
  [
    zamItem({ basisMonth: "2026-10", actionable: 3, title: "", products: [{ productId: 1, name: "Latte", monthly: 4_812.4, drivers: [{ ingredientId: 7, name: "Milk", monthly: 4_100.25 }] }] }, dil),
    cashItem({ today: week.day, opening: { staleDays: 5 }, firstNegative: { date: "2026-12-03", balance: -12_406.7, top: [{ title: "Rent", amount: 25_000 }] } }, dil),
    kasaItem({ week, reports: ["2026-11-24", "2026-11-25"].map((date) => ({ date, zTotal: 9_000, cashDiff: -640 })), carryMismatch: 1, lateEdits: 2, photoDiffs: 1 }, dil),
    ...commissionItems([{ alertKey: "gecikti:pluxee:2026-10", kind: "gecikti", label: "Pluxee", month: "2026-10", href: "/panel/komisyonlar", tl: 3_456.78, due: "2026-11-20", rate: null, lineText: null }], dil),
    posPriceItem({ today: week.day, kdv: 0.1, kasa: "AsilPOS", rows: [{ label: "Latte M", price: 145, posPrice: 130, since: "2026-11-20", perMonth: 600 }] }, dil),
    wasteItem({ week, entries: [{ date: "2026-11-24", name: "Latte", cost: 900 }, { date: "2026-11-17", name: "Mocha", cost: 90.5 }] }, dil),
    stockItem({ month: "2026-10", comparable: true, unexplained: 6_234.5, top: { name: "Milk", amount: 3_100.25 } }, dil),
    karaokeItem({ ready: true, overall: 0.4, block: { key: "1", where: "14–17", ratio: 0.12 } }, dil),
    checklistItem({ week, days: [checklistDayOf("2026-11-24", true, [{ name: "Closing", run: null }], dil), checklistDayOf("2026-11-25", false, [{ name: "Closing", run: null }], dil)] }, dil),
  ].filter((i) => i !== null);
const ozet = (items: WeeklyItem[], failed: WeeklySource[] = []): WeeklySummary => ({ week, items, lines: [], failed });

test("haftalık özet İngilizce: her madde, konu, başlık, dipnot; anahtar, tutar ve bağlantı dilden bağımsız", () => {
  const en = maddeler("en");
  const tr = maddeler();
  assert.equal(en.length, 9);
  assert.deepEqual(en.map(({ key, tl, href, source }) => ({ key, tl, href, source })), tr.map(({ key, tl, href, source }) => ({ key, tl, href, source })));
  const mail = renderWeekly(ozet(en, ["kasa", "nakit"]), { today: week.day, dil: "en" });
  ingilizceIleti("haftalık özet", mail);
  assert.equal(mail.subject.replace(/\s/g, " "), "Weekly summary: Latte: Milk went up, ≈ 4,100 ₺ less profit a month · +8 more");
  assert.match(mail.text, /^L'Affogato · Weekly summary · 23–29 November\n/);
  assert.match(mail.text, /Couldn’t be read this week: cash reports, cash plan\./);
  assert.match(mail.html, />Open the panel</);
  assert.deepEqual(renderWeekly(ozet(maddeler("tr")), { today: week.day, dil: "tr" }), renderWeekly(ozet(tr), { today: week.day }));
});

test("mağazanın haftalık özeti İngilizce ve şubenin parasıyla; sakin hafta ve örnek", () => {
  const para = paraDilde(paraBicimi("KES"), "en");
  const eksik = kasaItemPara({ para, week, reports: [{ date: "2026-11-24", zTotal: 9_000, cashDiff: -1_640 }], carryMismatch: null, lateEdits: null, photoDiffs: null }, "en")!;
  const mail = renderWeekly(ozet([eksik]), { today: week.day, sube: "Nairobi", marka: "asil", dil: "en" });
  ingilizceIleti("mağazanın özeti", mail);
  assert.equal(mail.subject.replace(/\s/g, " "), "Nairobi: Weekly summary: Till 1,640 KES short on Tuesday 24 November");
  assert.doesNotMatch(`${mail.html}${mail.text}`, /₺|\bTL\b|L'Affogato/);
  const sakin = renderWeekly(ozet([]), { today: week.day, sample: true, dil: "en" });
  ingilizceIleti("sakin hafta", sakin);
  assert.equal(sakin.subject, "Sample · Weekly summary: nothing needs attention this week");
});

test("haftanın aralığı iki dilde", () => {
  assert.deepEqual([weekRangeText("2026-10-26", "2026-11-01", "en"), weekRangeText("2026-12-28", "2027-01-03", "en")], ["26 October – 1 November", "28 December 2026 – 3 January 2027"]);
  assert.equal(weekRangeText("2026-12-28", "2027-01-03"), "28 Aralık 2026 – 3 Ocak 2027");
});
