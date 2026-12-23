// Genel bakış ve işlerinin İngilizcesi (docs/DIL.md), veritabanısız: başlangıç verisiyle kurulan modelin her ayında
// - dil verilmeyen çağrı ile "tr" aynı sonucu verir (dil seçmeyen kişi bugünkü metni görür)
// - İngilizce metinde, kayıtlardaki adlar dışında Türkçe harf ve Türkçe sözcük kalmaz; ₺ ve rakamlar aynı kayıttan
// Çalıştırma: npx tsx --test tests/dil-genel-bakis.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { menuAverageRow } from "../src/app/panel/urunler/logic";
import { alertTone } from "../src/app/panel/alert-tone";
import * as dokum from "../src/app/panel/dashboard-breakdowns";
import { monthTaskFacts, monthTasks, overdueNotice, type PaymentFacts } from "../src/app/panel/dashboard-tasks";
import { StatusBadge } from "../src/components/ui/badge";
import { kitMetin } from "../src/components/ui/kit-metin";
import { createModel, type ProductStatus } from "../src/lib/calc/engine";
import { staffWarnings } from "../src/lib/calc/personnel";
import { alerts, dashboard, fixedCostsForMonth } from "../src/lib/calc/insights";
import type { Dataset, Staff } from "../src/lib/calc/types";
import { asilposMonthNotes, asilposMonthStatus, asilposMonthWarnings } from "../src/lib/asilpos/sales";
import { shareLabel } from "../src/lib/breakdown";
import type { Dil } from "../src/lib/dil";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { urunDurumuMetin } from "../src/lib/urun-durumu-metin";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const data: SeedData = JSON.parse(readFileSync(join(__dirname, "fixtures/baslangic/veri.json"), "utf8"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
const model = createModel(base);
const AYLAR = ["2026-07", "2026-08", "2026-09", "2026-10"];

/** Ağaçtaki bütün metinler; adres, anahtar ve kod alanları metin değil */
const KOD = new Set(["href", "key", "id", "month", "level", "tone", "state", "code", "source", "kind", "method", "unit", "category", "risk", "from", "through"]);
function metinler(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => metinler(x, out));
  else if (v && typeof v === "object" && !(v instanceof Map) && !(v instanceof Set)) for (const [k, x] of Object.entries(v)) if (!KOD.has(k)) metinler(x, out);
  return out;
}

/** Kayıttaki bütün metinler (hammaddenin kategorisi de) */
function kayitMetinleri(v: unknown): string[] {
  if (typeof v === "string") return [v];
  return v && typeof v === "object" ? Object.values(v).flatMap(kayitMetinleri) : [];
}

/** Kayıtlarda yazılı adlar (ürün, hammadde ve kategorisi, gider, tedarikçi; dökümde küçük harfle de): veri, çevrilmez */
const ADLAR = [...new Set(kayitMetinleri(JSON.parse(JSON.stringify(base))).flatMap((x) => [x, x.toLocaleLowerCase("tr-TR")]))].filter((x) => x.length > 2).sort((a, b) => b.length - a.length);
const adsiz = (t: string) => ADLAR.reduce((s, ad) => (s.includes(ad) ? s.replaceAll(ad, "#") : s), t);

function turkceKalan(liste: string[]): string[] {
  return [...new Set(liste)].filter((t) => {
    const s = adsiz(t);
    // Türkçe yazılmış sayı da ("1.250", "12,5"; tarih değil) kalmaz
    return /[çğıöşüÇĞİÖŞÜ]/.test(s) || /(?<![\d.,])\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)/.test(s) || (s.toLowerCase().match(/[a-z]+/g) ?? []).some((w) => TURKCE_ASCII.has(w));
  });
}

const dokumler = (m: string, dil?: Dil) => {
  const d = dashboard(model, m, undefined, dil);
  return [
    dokum.netSalesBreakdown(model, d, true, dil),
    dokum.grossProfitBreakdown(model, d, dil),
    dokum.netProfitBreakdown(model, d, dil),
    dokum.posRevenueBreakdown(model, d, dil),
    dokum.dailyAvgBreakdown(d, dil),
    dokum.actualProfitBreakdown(model, d, dil),
    dokum.breakEvenBreakdown(model, d, dil),
  ];
};

const odemeler: PaymentFacts = { overdue: 2, overdueTotal: 1500, soon: 1, soonTotal: 300, unpaidInvoices: 3, unpaidTotal: 900, debts: { count: 2, total: 700, overdue: 1, soon: 0 } };
const isler = (m: string, dil?: Dil) => {
  const d = dashboard(model, m, undefined, dil);
  return monthTasks(monthTaskFacts(model, m, d.monthState, d.refMonth, { payments: odemeler, parasut: null }, dil), dil);
};

test("dil verilmeyen çağrı Türkçesiyle aynı", () => {
  for (const m of AYLAR) {
    assert.deepEqual(dokumler(m), dokumler(m, "tr"));
    assert.deepEqual(isler(m), isler(m, "tr"));
    assert.deepEqual(alerts(model, m), alerts(model, m, "tr"));
    assert.deepEqual(fixedCostsForMonth(model, m), fixedCostsForMonth(model, m, "tr"));
  }
});

test("kartların dökümü İngilizce", () => {
  for (const m of AYLAR) assert.deepEqual(turkceKalan(metinler(dokumler(m, "en"))), [], m);
});

test("ayın işleri İngilizce; iş sırası, bağlantı ve durum dilden bağımsız", () => {
  for (const m of AYLAR) {
    assert.deepEqual(turkceKalan(metinler(isler(m, "en"))), [], m);
    const ozet = (dil?: Dil) => isler(m, dil).map((t) => ({ key: t.key, href: t.href, status: (t as { status?: unknown }).status }));
    assert.deepEqual(ozet("en"), ozet());
  }
});

test("uyarılar İngilizce; düzey, bağlantı ve tonu dilden bağımsız", () => {
  for (const m of AYLAR) {
    const [tr, en] = [alerts(model, m), alerts(model, m, "en")];
    assert.deepEqual(turkceKalan(en.flatMap((a) => [a.title, a.detail])), [], m);
    assert.deepEqual(en.map((a) => [a.level, a.href, alertTone(a)]), tr.map((a) => [a.level, a.href, alertTone(a)]), m);
  }
});

test("'Para nereye gitti?' grupları İngilizce, tutarlar aynı", () => {
  for (const m of AYLAR) {
    const [tr, en] = [fixedCostsForMonth(model, m), fixedCostsForMonth(model, m, "en")];
    assert.deepEqual(en.flow.map((f) => f.amount), tr.flow.map((f) => f.amount));
    assert.deepEqual(turkceKalan(en.flow.flatMap((f) => [f.label, f.hint])), []);
  }
});

test("ürünün maliyet durumu: rozetin adı kişinin dilinde, tonu aynı; dil verilmeyen rozet bugünkü gibi", () => {
  const rozet = (status: ProductStatus, dil?: Dil) => renderToStaticMarkup(createElement(StatusBadge, { status, dil }));
  const adlar: [ProductStatus, string][] = [["İyi", "Good"], ["Dikkat", "Attention"], ["Düşük kâr", "Low profit"], ["Reçete yok", "No recipe"]];
  assert.deepEqual(Object.keys(urunDurumuMetin.tr), adlar.map(([tr]) => tr));
  for (const [tr, en] of adlar) {
    assert.ok(rozet(tr).endsWith(`</span>${tr}</span>`), rozet(tr));
    assert.equal(rozet(tr, "tr"), rozet(tr));
    assert.equal(rozet(tr, "en"), rozet(tr).replace(`${tr}</span>`, `${en}</span>`));
  }
});

test("geciken ödeme satırı", () => {
  assert.deepEqual(turkceKalan([overdueNotice(null, "en")!.title]), []);
  assert.deepEqual(turkceKalan([overdueNotice(odemeler, "en")!.title]), []);
  assert.deepEqual(overdueNotice(odemeler), overdueNotice(odemeler, "tr"));
});

test("'Bütün menü' ortalaması kayıttaki duruma bakar: reçetesi olmayan ürün hiçbir dilde katılmaz", () => {
  const r = menuAverageRow([
    { status: "Aktif", costRatio: 0.3, margin: 0.7, unitProfit: 100 },
    { status: "Aktif", costRatio: 0.5, margin: 0.5, unitProfit: 50 },
    { status: "Reçete yok", costRatio: 0, margin: 1, unitProfit: 900 },
  ] as Parameters<typeof menuAverageRow>[0]);
  assert.deepEqual([r.count, r.costRatio, r.margin, r.unitProfit], [2, 0.4, 0.6, 75]);
  assert.equal(menuAverageRow([]).unitProfit, null);
});

test("dökümün payı kişinin dilinde; dil verilmeyen çağrı bugünkü gibi", () => {
  const paylar = [0.254, 0.0141, 1, 0.0001, 0];
  assert.deepEqual(paylar.map((p) => shareLabel(p)), ["%25", "%1,4", "%100", "%0,1'den az", "%0,0"]);
  const yaz = (dil: Dil) => paylar.map((p) => shareLabel(p, { pct: ortakBicim(dil).pct, azPay: kitMetin(dil).dokum.azPay }));
  assert.deepEqual(yaz("tr"), paylar.map((p) => shareLabel(p)));
  assert.deepEqual(yaz("en"), ["25%", "1.4%", "100%", "under 0.1%", "0.0%"]);
  // Pencere payı ortak parçaların diliyle yazar
  const kaynak = readFileSync(join(__dirname, "../src/components/ui/stat-breakdown.tsx"), "utf8");
  assert.equal(kaynak.match(/shareLabel\(/g)?.length, 1);
  assert.match(kaynak, /shareLabel\(v, \{ pct, azPay: m\.dokum\.azPay \}\)/);
});

test("tek boylu ürünün boyu: Türkçede kayıttaki kod, İngilizcede 'One size'", () => {
  const boylar = (dil?: Dil) => AYLAR.flatMap((m) => [...metinler(dokumler(m, dil)), ...metinler(isler(m, dil))]);
  const tek = boylar().filter((t) => / · Tek\b/.test(t));
  assert.ok(tek.length > 0, "fikstürde tek boylu ürün var");
  const en = boylar("en");
  assert.deepEqual(en.filter((t) => /\bTek\b/.test(t)), []);
  assert.ok(en.some((t) => / · One size\b/.test(t)), "One size");
  assert.ok(en.some((t) => / · [ML]\b/.test(t)), "M ve L aynı");
});

test("personel uyarıları İngilizce; türü, düzeyi ve bağlantısı aynı", () => {
  const kisi = (o: Partial<Staff>): Staff => ({ ...base.staff[0], id: 900, name: "Deneme Kişi", branchId: undefined, startMonth: "2026-01", endMonth: null, mealCard: true, extras: 0, ...o });
  const part = { kind: "part_time", userId: null, personRef: null, dailyWage: 1_000 } as Partial<Staff>;
  const m = createModel({ ...base, staff: [kisi({ extras: 8_580 }), kisi({ id: 901, name: "Deneme Part", mealCard: false, ...part })] });
  const sahte = {
    personnelFor: m.personnelFor.bind(m),
    fixedInMonth: m.fixedInMonth.bind(m),
    settings: m.settings,
    settingsAt: m.settingsAt.bind(m),
    asilposUnseenOf: () => true,
    strayPartTimeShifts: () => [{ staff: { id: 901, name: "Deneme Part" }, branchName: "Kadıköy", days: 1 }],
  } as unknown as Parameters<typeof staffWarnings>[0];
  const [tr, en] = [staffWarnings(sahte, "2026-10"), staffWarnings(sahte, "2026-10", "en")];
  assert.deepEqual(staffWarnings(sahte, "2026-10", "tr"), tr);
  assert.deepEqual(en.map((w) => [w.kind, w.level, w.href, w.staffIds]), tr.map((w) => [w.kind, w.level, w.href, w.staffIds]));
  const turler = new Set(tr.map((w) => w.kind));
  for (const k of ["meal-double", "meal-extras", "meal-asilpos-unseen", "parttime-other-branch"] as const) assert.ok(turler.has(k), k);
  assert.deepEqual(turkceKalan(en.flatMap((w) => [w.title, w.detail]).map((t) => t.replace(/Deneme \S+|Kadıköy|Personel yemeği/g, "#"))), []);
  assert.match(en.find((w) => w.kind === "parttime-other-branch")!.detail, /^Deneme Part: 1 day in Kadıköy\. /);
  // Genel bakış'ın uyarı listesi aynı dili kullanır
  const baslik = (dil?: Dil) => alerts(m, "2026-10", dil).map((a) => a.title);
  assert.ok(baslik().includes(tr[0].title) && baslik("en").includes(en[0].title), "uyarı listesinde");
});

test("AsilPOS ayının uyarıları İngilizce; Satışlar'ın notları bugünkü gibi", () => {
  const S = "2026-11-10";
  const st = (o: Partial<Parameters<typeof asilposMonthStatus>[0]>) =>
    asilposMonthStatus({ month: "2026-11", switchDay: S, today: "2026-11-20", modpos: null, asilpos: { days: 10, last: "2026-11-19" }, modposZ: null, ...o })!;
  const aralik = asilposMonthStatus({ month: "2026-12", switchDay: S, today: "2026-12-04", modpos: { lines: 1, revenue: 1, through: "2026-12-31" }, asilpos: { days: 3, last: "2026-12-03" } })!;
  const durumlar = [
    st({ modpos: { lines: 30, revenue: 40_000, through: "2026-11-04" } }),
    st({}),
    st({ modpos: { lines: 90, revenue: 150_000, through: "2026-11-20" } }),
    st({ modpos: { lines: 120, revenue: 300_000, through: "2026-11-30" } }),
    st({ modpos: { lines: 80, revenue: 120_000, through: "2026-11-09" }, modposZ: 100_000 }),
    st({ modpos: { lines: 80, revenue: 122_000, through: "2026-11-09" }, modposZ: 100_000, modposDiscounts: 1_000.5 }),
    aralik,
    { ...aralik, modpos: null, missing: ["2026-12-02"] },
    { ...aralik, modpos: null, zCheck: { days: 3, off: [{ date: "2026-12-02", lines: 1_000, z: 1_250.5 }] } },
  ] as Parameters<typeof asilposMonthWarnings>[0][];
  const yaz = (dil?: Dil) => durumlar.map((d) => asilposMonthWarnings(d, S, dil));
  assert.deepEqual(yaz("tr"), yaz());
  assert.deepEqual(yaz(), durumlar.map((d) => asilposMonthNotes(d, S).warnings));
  assert.deepEqual(yaz("en").map((w) => w.length), yaz().map((w) => w.length));
  assert.ok(yaz().every((w) => w.length > 0), "her durumun uyarısı var");
  assert.deepEqual(turkceKalan(yaz("en").flat()), []);
  assert.match(yaz("en")[7][0], /^The AsilPOS end of day for 1 day hasn’t arrived/);
});
