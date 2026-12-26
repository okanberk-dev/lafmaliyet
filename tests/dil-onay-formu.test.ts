// Onaylar'ın içinde açılan Kasa raporu formu (docs/DIL.md › Sayılar): tutarların yazımı ile kutuların okuma kuralı aynı
// dildedir. İngilizce gören kişide formun gösterdiği tutar, kutusuna aynen yazılınca aynı sayı okunur. Geç raporun kartı:
// teslim alan ve Z no sırası kartın dilinde.
// Çalıştırma: npx tsx --test tests/dil-onay-formu.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { Dil } from "../src/lib/dil";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import type { CashReportFields } from "../src/lib/cash-report";

import { metin } from "./helpers/sunucu-cizimi";

let CashForm: ComponentType<Record<string, unknown>>;
let Kartlar: ComponentType<Record<string, unknown>>;
let Saglayici: ComponentType<Record<string, unknown>>;

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/navigation", { useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/panel/onaylar", useSearchParams: () => new URLSearchParams() });
  Kartlar = (await import("../src/app/panel/onaylar/kasa-cards")).KasaRequestCards as unknown as typeof Kartlar;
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

test("düzeltme formunun tutarları kutularının okuduğu yazımdadır, iki dilde de", () => {
  for (const dil of ["tr", "en"] as const) {
    const html = ciz(CashForm, dil);
    const { tutarOku } = ortakBicim(dil);
    const yazilan = tutarlar(html);
    assert.ok(yazilan.some((t) => tutarOku(t) === 16_750.5) && yazilan.some((t) => tutarOku(t) === 1_000), `${dil}: ${yazilan.join(" | ")}`);
    for (const t of yazilan) assert.equal(typeof tutarOku(t), "number", `${dil}: ${t}`);
    assert.ok(kutular(html).some((k) => tutarOku(k) === 1_250.5), `${dil}: ${kutular(html).join(" | ")}`);
  }
  assert.match(metin(ciz(CashForm, "en")), /1,000\s₺/);
});

/** Geç kasa raporu kartı: 1.000 ₺ teslim, önceki raporun Z no'su 11 */
const GEC = (handedTo: unknown) => ({
  kind: "kasa-gec",
  branchId: "tuzla",
  id: 7,
  version: 1,
  date: "2026-12-20",
  branch: null,
  birim: "TRY",
  requestedByName: "Ayşe",
  createdAt: "2026-12-22T09:00:00.000Z",
  waited: "",
  message: null,
  lateBy: "2 days later",
  fields: { ...RAPOR, handedOver: 1_000 },
  cashDiff: 0,
  handedTo,
  photos: [],
  diffs: [],
  unread: false,
  readings: [],
  chain: { prev: { kind: "rapor", date: "2026-12-19", zNo: "11", carry: 1_250.5 }, next: null, prevCheck: null, nextCheck: null },
  okcChain: null,
  okcPrevZ: null,
  monthLine: "",
  outs: { count: 0, total: 0, warning: null, asilposHanded: null, unreceipted: 0 },
  reported: false,
  olderPending: null,
  asilpos: { asilpos: false, day: null, diffs: [], sameTill: { prev: true, next: true } },
});
const gecKart = (dil: Dil, handedTo: unknown) =>
  metin(renderToStaticMarkup(createElement(Saglayici, { dil }, createElement(Kartlar, { cards: [GEC(handedTo)], counters: {}, categories: [] })))).replace(/\s+/g, " ");

test("geç raporun teslim alanı türünden yazılır: bankaya yatırılan iki dilde de banka", () => {
  const banka = { kind: "banka" };
  const kisi = { kind: "ad", name: "Mehmet" };
  assert.match(gecKart("tr", banka), /· bankaya yatırıldı \(Ayşe yazdı\)/);
  assert.match(gecKart("tr", banka), /bankada gördüm \(1\.000 ₺, banka\)/);
  assert.match(gecKart("tr", kisi), /· alan: Mehmet \(Ayşe yazdı\)/);
  assert.match(gecKart("en", banka), /· deposited in the bank \(written by Ayşe\)/);
  assert.match(gecKart("en", banka), /saw it in the bank \(1,000 ₺, bank\)/);
  assert.match(gecKart("en", kisi), /· received by: Mehmet \(written by Ayşe\)/);
  assert.match(gecKart("en", kisi), /\(1,000 ₺, Mehmet\)/);
});

test("geç raporun Z no sırası kartın dilinde", () => {
  assert.match(gecKart("tr", null), /Z no 12 · önceki 11 \(19 Aralık\)/);
  assert.match(gecKart("en", null), /Z no\. 12 · previous 11 \(19 December\)/);
});

test("kartın sözü kendi iş yerininki: mağazanın kapalı günü kafeyi anmaz, kafeninki bugünkü gibi", () => {
  const bos = { report: false, cashOuts: 0, waste: 0, checklists: 0, karaoke: 0, staffWrites: 0, zGap: null, opening: null, site: null };
  const kart = { kind: "kapali-gun", id: 1, version: 1, date: "2026-12-20", requestedByName: "Ayşe", createdAt: "2026-12-21T09:00:00.000Z", message: null, reason: null, evidence: bos, run: null, kasa: "ModPOS", branchId: "uydurma", branch: null };
  // Kartın iş yerini sunucu verir (kasa-section.tsx; tests/magaza-sozu-db.test.ts)
  const cizim = (dil: Dil, isYerleri: Record<number, string>) =>
    metin(renderToStaticMarkup(createElement(Saglayici, { dil }, createElement(Kartlar, { cards: [kart], counters: {}, categories: [], isYerleri })))).replace(/\s+/g, " ");
  assert.match(cizim("en", { 1: "magaza" }), /No cash report, cash out, checklist or staff activity\./);
  assert.match(cizim("tr", { 1: "magaza" }), /Kasa raporu, kasadan çıkan, kontrol listesi ve personel kaydı yok\./);
  const kafeler: Record<number, string>[] = [{ 1: "kafe" }, {}];
  for (const isYerleri of kafeler) assert.match(cizim("tr", isYerleri), /Kasa raporu, kasadan çıkan, zayi, kontrol listesi, karaoke ve personel kaydı yok\./);
});
