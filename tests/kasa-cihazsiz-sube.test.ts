// Türkiye'nin cihazı olmayan şubenin (yazarkasa ve Pavo yok; `turkiyeCihaziOf`) Kasa raporu: formda yazarkasa ve fiş
// fotoğrafı kartı yok, gün ayrıntısında ve gün sonu e-postasında yazarkasa satırı ve başlığı yok. Mobil para açıksa payı
// Diğer'den ayrı satır; ay kutusu ve gün satırı da onu yazar. Türkiye'nin formu, ayrıntısı ve e-postası bugünkü gibi.
// Çalıştırma: npx tsx --test tests/kasa-cihazsiz-sube.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { PosDayZ, PosPayment } from "../src/lib/asilpos/day";
import { AsilposDayCard } from "../src/app/panel/kasa/asilpos-day-card";
import { asilposDayDetail } from "../src/lib/asilpos/gun-ayrinti";
import { dayEndSections, dayEndTextSections, renderDayEnd, type DayEndMail } from "../src/lib/asilpos/gun-sonu";
import { paymentLines, type CashReportFields } from "../src/lib/cash-report";
import { paraBicimi } from "../src/lib/format";
import { monthTotals } from "../src/lib/kasa-gunden-gune";
import { ANA_PARA_BICIMI } from "../src/lib/para";

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
const KES = paraBicimi("KES");
const YAZARKASA = /yazarkasa|cash register/i;

let CashForm: ComponentType<Record<string, unknown>>;
let CashHistory: ComponentType<Record<string, unknown>>;
let ParaKapsami: typeof import("../src/components/panel/para-kapsami").ParaKapsami;
let gec: typeof import("../src/app/panel/kasa/late-report");

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/navigation", { useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/panel/kasa", useSearchParams: () => new URLSearchParams() });
  CashForm = (await import("../src/app/panel/kasa/cash-form")).CashForm as unknown as typeof CashForm;
  CashHistory = (await import("../src/app/panel/kasa/cash-history")).CashHistory as unknown as typeof CashHistory;
  ParaKapsami = (await import("../src/components/panel/para-kapsami")).ParaKapsami;
  gec = await import("../src/app/panel/kasa/late-report");
});

const RAPOR: CashReportFields = {
  date: "2026-12-20",
  zNo: null,
  receipts: null,
  zTotal: 1_000,
  cash: 600,
  card: 400,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 100,
  cashIn: 0,
  cashOut: 0,
  cashOutNote: null,
  countedCash: 700,
  handedOver: 0,
  bankPos: null,
  offRevenue: null,
  discounts: null,
  note: null,
};
const FOTO = { storage: true, reading: "off", admin: true, me: "Örnek" };
const form = (o: Record<string, unknown> = {}) =>
  plain(renderToStaticMarkup(createElement(CashForm, { date: "2026-12-20", report: null, carry: null, whatsapp: null, recipients: 0, canEdit: true, photoUi: FOTO, saved: null, cashOuts: [], ...o })));

test("form: Türkiye'nin cihazı olmayan şubede yazarkasa ve fiş fotoğrafı kartı yok; bayraksız form Türkiye'ninki", () => {
  for (const asilposMode of [false, true]) {
    const tr = form({ asilposMode });
    assert.match(tr, YAZARKASA);
    assert.match(tr, /-okc-photos"/);
    assert.equal(form({ asilposMode, turkiyeCihazi: true }), tr);
    const ke = form({ asilposMode, turkiyeCihazi: false, mobilPara: true });
    assert.doesNotMatch(ke, YAZARKASA);
    assert.doesNotMatch(ke, /-(okc|z)-photos"/);
    assert.match(ke, /M-Pesa/);
  }
});

test("form: kayıtlı yazarkasa rakamı ya da fotoğrafı olan raporda kart yine çizilir (gizli alan değer düşürmez)", () => {
  assert.match(form({ turkiyeCihazi: false, mode: "review", initial: { ...RAPOR, okcTotal: 900 } }), YAZARKASA);
  assert.doesNotMatch(form({ turkiyeCihazi: false, mode: "review", initial: RAPOR }), YAZARKASA);
});

test("geç rapor: cihaz beklenmeyen şubede fotoğraf istenmez, depo olmadan da girilir", () => {
  const gecRapor = (o: Record<string, unknown>) =>
    plain(renderToStaticMarkup(createElement(gec.LateReport as unknown as ComponentType<Record<string, unknown>>, { date: "2026-12-20", own: null, closedCount: 0, others: [], carry: null, counters: [], photoUi: { ...FOTO, admin: false }, ...o })));
  assert.match(gecRapor({}), /Z raporunun fotoğrafı ve Z no zorunlu/);
  for (const storage of [true, false]) {
    const ke = gecRapor({ turkiyeCihazi: false, photoUi: { ...FOTO, admin: false, storage } });
    assert.match(ke, /Z no zorunlu; gün içinde kasadan çıkanı elle yazın\./);
    assert.doesNotMatch(ke, /fotoğraf/i);
  }
  assert.match(gecRapor({ photoUi: { ...FOTO, admin: false, storage: false } }), /otoğraf eklenemiyor/);
  // Girilmemiş günler: hepsi girilebilir, metin fotoğraf demez
  const gunler = (o: Record<string, unknown>) =>
    plain(renderToStaticMarkup(createElement(gec.LateDaysCard as unknown as ComponentType<Record<string, unknown>>, { days: [{ date: "2026-12-18", state: "missing" }], storage: false, isTuru: "perakende", ...o })));
  assert.match(gunler({ turkiyeCihazi: false }), /Mağaza açıktıysa girin; yöneticinin onayıyla kayda geçer\./);
  assert.match(gunler({ storage: true, turkiyeCihazi: false }), /gun=2026-12-18/);
  assert.doesNotMatch(gunler({}), /gun=2026-12-18/);
});

// ---------------------------------------------------------------- Gün ayrıntısı ve gün sonu e-postası

const Z: PosDayZ = {
  zNo: 14,
  receipts: 63,
  zTotal: 20_000,
  cash: 12_000,
  card: 5_000,
  mealCard: 0,
  online: 0,
  other: 3_000,
  offRevenue: 0,
  discounts: 0,
  openingCash: 1_500,
  cashOut: 450,
  countedCash: 9_350,
  handedOver: 5_000,
  cashDiff: 0,
  cashIn: 1_300,
  expectedCash: 9_350,
  okcZNo: null,
  vat: [{ rate: 16, base: 1_000, vat: 160 }],
};
const GUN = { z: Z, offDevice: { card: 5_000, cash: 12_000 } } as Parameters<typeof asilposDayDetail>[0];

test("gün ayrıntısı: cihaz beklenmeyen şubede yazarkasa satırı yok, vergi dökümünün başlığı KDV; bayraksız ayrıntı aynı", () => {
  const tr = asilposDayDetail(GUN, ANA_PARA_BICIMI);
  assert.deepEqual(asilposDayDetail({ ...GUN, turkiyeCihazi: true }, ANA_PARA_BICIMI), tr);
  assert.match(JSON.stringify(tr), /Yazarkasadan geçmeyen kart/);
  const ke = asilposDayDetail({ ...GUN, turkiyeCihazi: false }, KES);
  assert.doesNotMatch(JSON.stringify(ke), YAZARKASA);
  assert.deepEqual(ke.sections.find((x) => x.title === "KDV")?.rows.map(([k]) => k), ["KDV %16"]);
  const en = asilposDayDetail({ ...GUN, turkiyeCihazi: false }, KES, "en");
  assert.doesNotMatch(JSON.stringify(en), YAZARKASA);
  assert.ok(en.sections.some((x) => x.title === "VAT"));
});

test("gün sonu ayrıntısı kartı: cihaz beklenmeyen şubede açıklaması da yazarkasa demez; bayraksız kart Türkiye'ninki", () => {
  for (const dil of ["tr", "en"] as const) {
    const kart = (o: { turkiyeCihazi?: boolean }) =>
      plain(renderToStaticMarkup(createElement(AsilposDayCard, { detail: { ...asilposDayDetail({ ...GUN, ...o }, KES, dil), sends: 1 }, dil, ...o })));
    const tr = kart({});
    assert.match(tr, dil === "tr" ? /Yazarkasadan geçmeyen ödemeler, iptaller, yazarkasa Z no ve KDV/ : /Payments not on the cash register, cancellations, cash register Z no\. and VAT \(KDV\)/);
    assert.equal(kart({ turkiyeCihazi: true }), tr);
    const ke = kart({ turkiyeCihazi: false });
    assert.doesNotMatch(ke, YAZARKASA);
    assert.match(ke, dil === "tr" ? /İptaller, kasa hareketleri ve KDV/ : /Cancellations, cash movements and VAT</);
  }
});

const odeme = (name: string, amount: number, kind: string): PosPayment => ({ name, zField: "other", channel: null, count: 1, amount, kind }) as PosPayment;
const mail = (o: Partial<DayEndMail> = {}): DayEndMail => ({
  branchName: "Örnek mağaza",
  date: "2026-12-20",
  para: KES,
  z: Z,
  payments: [odeme("M-Pesa", 2_500, "mobil"), odeme("Havale", 500, "havale")],
  ikram: [],
  values: null,
  missing: [],
  report: "none",
  corrected: false,
  yesterday: { date: "2026-12-19", zTotal: null },
  lastWeek: { date: "2026-12-13", zTotal: null },
  online: null,
  link: "https://ornek.com/panel/kasa",
  bankPos: null,
  okc: null,
  turkiyeCihazi: false,
  detail: asilposDayDetail({ ...GUN, turkiyeCihazi: false }, KES),
  ...o,
});
const zSatirlari = (m: DayEndMail) => (dayEndTextSections(m, m.para).find((x) => x.key === "z")?.lines ?? []).map(plain);
const odemeler = (m: DayEndMail) => (dayEndSections(m, m.para).find((x) => x.title === "Ödemeler")?.rows ?? []).filter(([k]) => !k.startsWith("·")).map(([k, v]) => [k, plain(v)]);

test("gün sonu e-postası: mobil para kendi satırında, Diğer yalnız kalanı; yazarkasa sözü yok", () => {
  const m = mail({ mobilPara: true });
  assert.ok(zSatirlari(m).includes("• Mobil para: 2.500 KES"));
  assert.ok(zSatirlari(m).includes("• Diğer: 500 KES"));
  assert.deepEqual(odemeler(m), [], "rapor bölümünde yazılı satır yinelenmez");
  const e = renderDayEnd(m);
  for (const t of [e.text, e.html]) assert.doesNotMatch(t, YAZARKASA);
  assert.doesNotMatch(plain(e.text), /Diğer: 3\.000/);
  // Rapor AsilPOS'tan farklı yazıldıysa ödeme satırı AsilPOS'un ödeme türünün adıyla yazılır
  const farkli = mail({ mobilPara: true, sections: [{ key: "z", lines: ["*Satış*", "• Nakit: 1 KES"] }] });
  assert.deepEqual(odemeler(farkli).slice(-2), [["M-Pesa", "2.500 KES"], ["Diğer", "500 KES"]]);
  // Kayıtlı raporun alanlarından: raporun mobil parası
  const kayitli = mail({ mobilPara: true, report: "auto", values: { zTotal: 20_000, cash: 12_000, card: 5_000, other: 3_000, mobileMoney: 2_500, countedCash: 9_350 } as DayEndMail["values"] });
  assert.ok(zSatirlari(kayitli).includes("• Mobil para: 2.500 KES"));
});

test("gün sonu e-postası: mobil para kapalıyken ya da Diğer'i aşarken bugünkü tek Diğer satırı", () => {
  for (const m of [mail(), mail({ mobilPara: true, payments: [odeme("M-Pesa", 9_000, "mobil")] })]) {
    assert.ok(zSatirlari(m).includes("• Diğer: 3.000 KES"));
    assert.ok(!zSatirlari(m).some((l) => l.includes("Mobil para")));
  }
});

// ---------------------------------------------------------------- Günden güne

test("ay kutusu ve gün satırı: mobil para varsa sonda M-Pesa; yoksa bugünkü satır ve özet", () => {
  const rapor = { ...RAPOR, other: 300, cashDiff: 0, id: 1, revision: 1, submittedByName: "Örnek", countedByName: null, emailStatus: "sent", createdAt: "2026-12-20T18:00:00Z", updatedAt: "2026-12-20T18:00:00Z" };
  const ciz = (r: Record<string, unknown>) => {
    const days = [{ date: "2026-12-20", report: r as unknown as typeof rapor }];
    return plain(renderToStaticMarkup(createElement(ParaKapsami, { para: Object.assign(Promise.resolve({ birim: "KES" }), { status: "fulfilled", value: { birim: "KES" } }) as never }, createElement(CashHistory, { monthLabel: "Aralık 2026", prevHref: null, nextHref: null, days, totals: monthTotals(days) })))).replace(/<!-- -->/g, "");
  };
  const mobilli = ciz({ ...rapor, mobileMoney: 250 });
  assert.match(mobilli, /Nakit 600 KES · kart 400 KES · M-Pesa 250 KES/);
  assert.match(mobilli, /· nakit 600 KES · kart 400 KES · M-Pesa 250 KES/);
  assert.doesNotMatch(ciz(rapor), /M-Pesa/);
  // Kayıtlı mobil para Diğer'i aşıyorsa rapor metnindeki gibi Diğer kadar gösterilir: parçalar Z'yi aşmaz (gün gün, sonra toplam)
  const asan = { ...rapor, zTotal: 1_600, cash: 500, card: 600, other: 500, mobileMoney: 800 };
  assert.deepEqual(paymentLines(asan).slice(-1), [{ label: "Mobil para", amount: 500 }]);
  assert.match(ciz(asan), /Nakit 500 KES · kart 600 KES · M-Pesa 500 KES[\s\S]*· nakit 500 KES · kart 600 KES · M-Pesa 500 KES/);
  assert.doesNotMatch(ciz(asan), /M-Pesa 800/);
  assert.equal(monthTotals([{ report: asan }, { report: { ...rapor, other: 900, mobileMoney: 100 } }]).mobileMoney, 600);
  assert.doesNotMatch(ciz({ ...rapor, other: 0, mobileMoney: 800 }), /M-Pesa/);
  assert.deepEqual(Object.keys(monthTotals([{ report: rapor }])), ["zTotal", "cash", "card", "short", "over", "reported", "days"]);
});
