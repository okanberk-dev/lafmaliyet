// Onaylar'ın içinde açılan Kasa raporu formu (docs/DIL.md › Sayılar): tutarların yazımı ile kutuların okuma kuralı aynı
// dildedir. İngilizce gören kişide formun gösterdiği tutar, kutusuna aynen yazılınca aynı sayı okunur.
// Çalıştırma: npx tsx --test tests/dil-onay-formu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { Dil } from "../src/lib/dil";
import { parseNumberTR } from "../src/lib/calc/expr";
import type { CashReportFields } from "../src/lib/cash-report";

import { metin } from "./helpers/sunucu-cizimi";

let Form: ComponentType<Record<string, unknown>>;
let CashForm: ComponentType<Record<string, unknown>>;
let Saglayici: ComponentType<Record<string, unknown>>;

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/navigation", { useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/panel/onaylar", useSearchParams: () => new URLSearchParams() });
  Form = (await import("../src/app/panel/onaylar/kasa-cards")).DuzeltmeFormu as unknown as typeof Form;
  CashForm = (await import("../src/app/panel/kasa/cash-form")).CashForm as unknown as typeof CashForm;
  Saglayici = (await import("../src/components/dil/dil-saglayici")).DilSaglayici as unknown as typeof Saglayici;
});

const RAPOR: CashReportFields = {
  date: "2026-12-20",
  zNo: "12",
  receipts: null,
  zTotal: 16_750.5,
  cash: 15_500,
  card: 1_250.5,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 1_250.5,
  cashIn: 0,
  cashOut: 0,
  cashOutNote: null,
  countedCash: 16_750.5,
  handedOver: 0,
  bankPos: null,
  offRevenue: null,
  discounts: null,
  note: null,
};
const DEGERLER = {
  date: "2026-12-20",
  report: null,
  carry: { date: "2026-12-19", amount: 1_000 },
  whatsapp: null,
  recipients: 0,
  canEdit: true,
  photoUi: { storage: false, reading: "off", admin: true, me: "" },
  saved: null,
  cashOuts: [],
  mode: "review",
  initial: RAPOR,
  birim: "TRY",
};
const ciz = (bilesen: ComponentType<Record<string, unknown>>, dil: Dil) => renderToStaticMarkup(createElement(Saglayici, { dil }, createElement(bilesen, DEGERLER)));
/** Formun ₺ ile yazdığı tutarlar */
const tutarlar = (html: string) => [...metin(html).matchAll(/([\d.,]*\d)\s₺/g)].map((x) => x[1]);
const kutular = (html: string) => [...html.matchAll(/<input[^>]*\binputMode="decimal"[^>]*>/gi)].flatMap((x) => /value="([^"]+)"/.exec(x[0])?.[1] ?? []);

test("İngilizce Onaylar'da düzeltme formunun tutarları kutularının okuduğu yazımdadır", () => {
  const html = ciz(Form, "en");
  const yazilan = tutarlar(html);
  assert.ok(yazilan.some((t) => parseNumberTR(t) === 16_750.5) && yazilan.some((t) => parseNumberTR(t) === 1_000), yazilan.join(" | "));
  // Üç haneli kesir yok: "15,500" yazımı bu formda hiç gösterilmez (15,5 okunurdu)
  for (const t of yazilan) assert.match(t, /^\d{1,3}(\.\d{3})*(,\d{1,2})?$/, t);
  assert.ok(kutular(html).includes("1250,5"), kutular(html).join(" | "));
  assert.match(html, /<div lang="tr"/, "bölümün dili kendi kabında yazılı");
});

test("Türkçe görende formun kendisi: sarmalayıcı hiçbir şey eklemez", () => {
  assert.equal(ciz(Form, "tr"), ciz(CashForm, "tr"));
});
