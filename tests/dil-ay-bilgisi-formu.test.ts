// Satışlar'ın ay bilgisi formu (docs/DIL.md › Sayılar): form henüz Türkçe, kutuları Türkçe yazımı okur; bu yüzden dili
// İngilizce olan mağazada da gösterdiği her tutar, kutusuna aynen yazılınca aynı sayı okunur.
// Çalıştırma: npx tsx --test tests/dil-ay-bilgisi-formu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ComponentType } from "react";

import type { Dil } from "../src/lib/dil";
import { parseNumberTR } from "../src/lib/calc/expr";

import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

type Bilesen = ComponentType<Record<string, unknown>>;
let Form: Bilesen;
let Saglayici: Bilesen;
let Para: Bilesen;

before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  istemciKancalari("/panel/satislar");
  Form = (await import("../src/app/panel/satislar/sales-client")).MonthInfoForm as unknown as Bilesen;
  Saglayici = (await import("../src/components/dil/dil-saglayici")).DilSaglayici as unknown as Bilesen;
  Para = (await import("../src/components/panel/para-kapsami")).ParaKapsami as unknown as Bilesen;
});

const BOS = { posRevenue: null, openDays: null, discounts: null, offRevenue: null, cardShare: null };
/** Elle yazılan ciro 430.000 (kasada 412.350) ve indirim 1.250 (kasada 15.500); liste ile POS arasında fark */
const DEGERLER = {
  month: "2026-11",
  label: "Kasım 2026",
  branchId: "nairobi",
  info: { ...BOS, posRevenue: 430_000, discounts: 1_250, note: null },
  kasa: {
    values: { ...BOS, posRevenue: 412_350, openDays: 30, discounts: 15_500 },
    till: { month: "2026-11", from: "2026-11-01", to: "2026-11-30", reported: 30, openDays: 30, posRevenue: 412_350, discounts: 15_500, discountDays: 30, offRevenue: null, offDays: 0, cardShare: null, missing: [], pending: [], partialFrom: null, lastDate: "2026-11-30" },
  },
  settingsCardShare: 0.8,
  listTotal: 398_200,
  currentMonth: "2026-12",
  kartOrani: false,
};
const form = (dil: Dil, istek: Dil) =>
  ciz(createElement(Saglayici, { dil, istek }, createElement(Para, { para: Promise.resolve({ birim: "KES", okunamadi: false }) }, createElement(Form, DEGERLER))));
/** Formun para birimiyle yazdığı tutarlar */
const tutarlar = (html: string) => [...metin(html).matchAll(/([\d.,]*\d)\s(?:KES|KSh)/g)].map((x) => x[1]);

for (const istek of ["tr", "en"] as const) {
  test(`İngilizce mağazada ay bilgisi formunun tutarları kutularının okuduğu yazımdadır (kişinin dili ${istek})`, async () => {
    const yazilan = tutarlar(await form("en", istek));
    for (const v of [412_350, 15_500, 398_200]) assert.ok(yazilan.some((t) => parseNumberTR(t) === v), `${v}: ${yazilan.join(" | ")}`);
    for (const t of yazilan) assert.match(t, /^\d{1,3}(\.\d{3})*$/, t);
  });
}

test("formun kendisi iki bölümde aynı; İngilizce görende dili kendi kabında yazılı", async () => {
  const tr = await form("tr", "tr");
  assert.ok((await form("en", "tr")).includes(tr), "Türkçe bölümdekiyle aynı");
  assert.match(await form("en", "en"), /<div lang="tr" class="contents">/);
});
