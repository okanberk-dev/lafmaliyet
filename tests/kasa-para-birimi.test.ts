// Kasa raporu ve kasa raporu e-postası şubenin para biriminde (P8a; docs/PARA-BICIMI.md › Dönüşenler): Kenya şubesinin
// raporu KES ile tam şilin yazılır, "₺" ve "TL" yok; Türk lirası biçimi bugünkü işlevlerin kendisi (Tuzla, Marina ve
// "Tümü" bayt bayt aynı). Kesirsiz para biriminde küsuratlı tutar reddedilir, sessizce yuvarlanmaz.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { carryDiffText, cashReportText, diffText, whatsappText, type CashReportFields } from "../src/lib/cash-report";
import { money, paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI, kesirAsar, KESIRSIZ_TUTAR } from "../src/lib/para";
import { renderCashReport } from "../src/server/notify/cash-report-template";
import { okcFieldsOf, okcValuesOf } from "../src/app/panel/kasa/okc-form";

const KES = paraBicimi("KES");
const NBSP = " ";

/** Kenya'nın raporu: tutarlar tam şilin, sayılan 150 KES eksik */
const RAPOR: CashReportFields = {
  date: "2026-12-14",
  zNo: "0042",
  receipts: 31,
  zTotal: 52_600,
  cash: 12_600,
  card: 40_000,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 5_000,
  cashIn: 0,
  cashOut: 1_250,
  cashOutNote: "süt",
  countedCash: 16_200,
  handedOver: 10_000,
  bankPos: 40_000,
  offRevenue: null,
  discounts: null,
  note: null,
};

/** Metinde Türk lirası işareti yok, KES var; KES tutarları kuruşsuz (virgülden sonra hane yok) */
function kesMetni(t: string, ne: string) {
  assert.doesNotMatch(t, /₺/, `${ne}: ₺ var`);
  assert.doesNotMatch(t, /\bTL\b/, `${ne}: TL var`);
  assert.match(t, /KES/, `${ne}: KES yok`);
  assert.doesNotMatch(t, new RegExp(`\\d,\\d+[${NBSP} ]KES`), `${ne}: KES tutarı kuruşlu`);
}

test("e-posta: Kenya'nın raporu KES ile, tam şilin; ₺ ve TL yok", () => {
  const m = renderCashReport(RAPOR, { by: "Wanjiru", revision: 1, submittedAt: new Date("2026-12-14T18:30:00Z"), para: KES, branch: { id: "nairobi", name: "Nairobi" } });
  for (const [ne, t] of [["konu", m.subject], ["html", m.html], ["metin", m.text]] as const) kesMetni(t, ne);
  assert.match(m.subject, new RegExp(`150${NBSP}KES eksik`));
  assert.match(m.text, new RegExp(`52\\.600${NBSP}KES`), "Z toplamı tam şilin");
});

test("metin: yöneticinin ve personelin (WhatsApp düzeni) metni KES ile; fark metni tam şilin", () => {
  kesMetni(cashReportText(RAPOR, { by: "Wanjiru", para: KES }, "admin"), "yönetici");
  kesMetni(cashReportText(RAPOR, { by: "Wanjiru", para: KES }, "staff"), "personel");
  assert.equal(diffText(-150, KES), `150${NBSP}KES eksik`);
  assert.equal(diffText(260, KES), `260${NBSP}KES fazla`);
  assert.equal(diffText(0, KES), "Kasa tutuyor");
  assert.equal(carryDiffText({ diff: -150 }, KES), `150${NBSP}KES az`);
});

test("Türk lirası: biçim bugünkü işlevlerin kendisi, metin ana para biçimiyle bayt bayt aynı", () => {
  const TRY = paraBicimi("TRY");
  assert.equal(TRY, ANA_PARA_BICIMI);
  assert.equal(TRY.money, money);
  const meta = { by: "Ayşe", revision: 1, submittedAt: new Date("2026-12-14T18:30:00Z") };
  assert.deepEqual(renderCashReport(RAPOR, { ...meta, para: TRY }), renderCashReport(RAPOR, { ...meta, para: ANA_PARA_BICIMI }));
  assert.equal(whatsappText(RAPOR, { by: "Ayşe", para: TRY }), whatsappText(RAPOR, { by: "Ayşe", para: ANA_PARA_BICIMI }));
  assert.match(renderCashReport(RAPOR, { ...meta, para: TRY }).subject, new RegExp(`150${NBSP}₺ eksik`));
});

test("küsurat: kesirsiz para biriminde küsuratlı tutar reddedilir; Türk lirasında kuruş serbest", () => {
  assert.equal(kesirAsar(1_250.5, KES), true);
  assert.equal(kesirAsar(1_250, KES), false);
  assert.equal(kesirAsar(1_250.5, ANA_PARA_BICIMI), false);
  assert.match(KESIRSIZ_TUTAR, /küsurat yok/);
  assert.doesNotMatch(KESIRSIZ_TUTAR, /₺|\bTL\b/);
});

test("yazarkasa bölümü: kesirsiz para biriminde küsuratlı tutar alanında reddedilir; Türk lirasında kuruş serbest", () => {
  const v = { ...okcValuesOf(null), okcTotal: "10.000,50", okcCash: "3.000", okcCard: "7.000,50", okcT20: "10.000,50", okcV20: "1.666,75" };
  const ke = okcFieldsOf(v, KES);
  assert.equal(ke.fields, null);
  assert.deepEqual(ke.errors, { okcTotal: KESIRSIZ_TUTAR, okcCard: KESIRSIZ_TUTAR, okcT20: KESIRSIZ_TUTAR, okcV20: KESIRSIZ_TUTAR });
  const tr = okcFieldsOf(v, ANA_PARA_BICIMI);
  assert.deepEqual(tr.errors, {});
  assert.equal(tr.fields?.okcTotal, 10_000.5);
  // Tam şilin geçer
  assert.deepEqual(okcFieldsOf({ ...okcValuesOf(null), okcTotal: "10.000", okcCash: "3.000", okcCard: "7.000" }, KES).errors, {});
});

test("kapalı gün: bildirim Onaylar'a gider; yabancı para birimli şubede sunucu reddeder, personelin çubuğunda düğme yok", () => {
  const eylem = readFileSync("src/server/actions/closed-days.ts", "utf8");
  const fn = eylem.slice(eylem.indexOf("export async function requestClosedDay("), eylem.indexOf("const reviewInput"));
  assert.match(fn, /await paraAcikOlmali\("\/panel\/onaylar", till, CLOSED_TEXT\.foreignCurrency\);/);
  assert.ok(fn.indexOf("paraAcikOlmali(") < fn.indexOf("proposeClosedDay("), "kapı yazımdan önce");
  const sayfa = readFileSync("src/app/panel/kasa/page.tsx", "utf8");
  assert.match(sayfa, /closedBarFor\(date, admin, user, yesterday, view, istekAcik\)/);
  assert.match(sayfa, /if \(!istekAcik\) return marked \? <ClosedDayBar role="staff" [^>]*canAsk=\{false\} \/> : null;/);
});
