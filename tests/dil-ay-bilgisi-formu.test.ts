// Satışlar'ın ay bilgisi formu (docs/DIL.md › Sayılar): yazısı ve kutuları bulunduğu bölümün dilinde; iki dilde de
// gösterdiği her tutar, kutusuna aynen yazılınca aynı sayı okunur.
// Çalıştırma: npx tsx --test tests/dil-ay-bilgisi-formu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ComponentType } from "react";

import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { fieldValue } from "../src/app/panel/satislar/sales-logic";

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

for (const dil of ["tr", "en"] as const) {
  for (const istek of ["tr", "en"] as const) {
    test(`ay bilgisi formunun tutarları kutularının okuduğu yazımdadır (bölüm ${dil}, kişi ${istek})`, async () => {
      const yazilan = tutarlar(await form(dil, istek));
      for (const v of [412_350, 15_500, 398_200]) assert.ok(yazilan.some((t) => fieldValue("posRevenue", t, dil) === v), `${v}: ${yazilan.join(" | ")}`);
      for (const t of yazilan) assert.match(t, dil === "en" ? /^\d{1,3}(,\d{3})*$/ : /^\d{1,3}(\.\d{3})*$/, t);
    });
  }
}

test("form bölümün dilinde: İngilizcesinde Türkçe sözcük ve Türkçe işaretli bölge yok, Türkçesi değişmedi", async () => {
  const en = await form("en", "en");
  assert.deepEqual(turkceKalanlar(metin(en), TURKCE_ASCII), []);
  assert.doesNotMatch(en, /lang="tr"/);
  assert.match(metin(await form("tr", "tr")), /Kasım 2026/);
});
