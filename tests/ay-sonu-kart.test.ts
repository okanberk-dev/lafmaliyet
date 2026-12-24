// Ay sonu tahmini kartı ve ekranlara bağlanması (docs/planlar/ay-sonu-tahmini.md §12, §16 PR-2; kullanıcı belgesi
// docs/AY-SONU-TAHMINI.md): kart (src/app/panel/ay-sonu-card.tsx) sunucuda çizilir; "Bugüne kadar net" Gelir-gider'in aynı
// ayki KÂR / ZARAR hücresidir, kart hiçbir rakamı yeniden hesaplamaz. dışa aktarılan dosyanın Özet satırları ve Claude'un ay özeti aynı
// hesaptan (aySonuOf). Eski tahmin (dashboard().forecast) ve başabaş KPI'ının eski adları hiçbir yerde kalmadı.
// Bütün tutarlar ve adlar uydurmadır. Veritabanıyla: tests/ay-sonu-db.test.ts.
// Çalıştırma: npx tsx --test tests/ay-sonu-kart.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { aySonuLines, buildWorkbook } from "../src/app/api/export/workbook";
import { AySonuCard } from "../src/app/panel/ay-sonu-card";
import { aySonuOf, TILL_RECENT_DAYS, type AySonu } from "../src/lib/calc/ay-sonu";
import { aySonuBlocks, roundTl } from "../src/lib/calc/ay-sonu-text";
import { BREAK_EVEN_STANDARD_LABEL } from "../src/lib/calc/break-even-label";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset, ExpenseCategory, FixedExpense, Staff } from "../src/lib/calc/types";
import { resolveMonths, tillMonths, type TillRow } from "../src/lib/cash-month";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import { tl } from "../src/lib/format";
import { monthSummary } from "../src/lib/mcp/answers/month";
import { addDays } from "../src/lib/reminders";
import { openableHref } from "../src/lib/roles";

const NOV = "2026-11";
const THROUGH = "2026-11-20";
const TODAY = "2026-11-21";
const NOW = new Date("2026-11-21T09:00:00Z");

const row = (date: string, branchId: string, zTotal = 20_000): TillRow => ({ date, branchId, zTotal, card: zTotal * 0.6, mealCard: 0, discounts: null, offRevenue: null });
const span = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

const FIXED: FixedExpense[] = [
  { id: 1, name: "Kira", section: "kira", period: "aylik", amount: 90_000, branchId: "tuzla", note: null, active: true, sortOrder: 1 },
  { id: 2, name: "Elektrik", section: "faturalar", period: "aylik", amount: 30_000, branchId: null, note: null, active: true, sortOrder: 2 },
];
/** Kişi adları sayfada görünmemeli (muhasebeci): uydurma, başka hiçbir metne benzemez */
const STAFF: Staff[] = [
  { id: 1, name: "Zerrin Uydurmaoğlu", netSalary: 31_111, extras: 0, active: true, branchId: "tuzla" },
  { id: 2, name: "Kemal Örnekçi", netSalary: 0, extras: 0, kind: "part_time", dailyWage: 1_777, userId: 9, active: true, branchId: "tuzla" },
];
const REKLAM: ExpenseCategory = { id: 7, name: "Reklam", section: "genel", panelGroup: "reklam", invoiceCategory: null, monthly: true, active: true, sortOrder: 1 } as ExpenseCategory;

/** Tek şube (Tuzla): kasa raporları pencerenin başından 20 Kasım'a, `skip` günleri raporsuz */
function dataset(o: { skip?: string[]; rows?: TillRow[] } & Partial<Dataset> = {}): Dataset {
  const { skip = [], rows: given, ...rest } = o;
  const rows = given ?? span(addDays(`${NOV}-01`, -TILL_RECENT_DAYS), THROUGH).filter((d) => !skip.includes(d)).map((d) => row(d, "tuzla"));
  return {
    settings: DEFAULT_SETTINGS,
    ingredients: [],
    categories: [],
    products: [],
    recipeItems: [],
    months: resolveMonths([], tillMonths(rows, THROUGH)),
    salesLines: [],
    invoices: [],
    staff: STAFF,
    shifts: [{ branchId: "tuzla", personRef: "u:9", date: "2026-11-05" }],
    fixedExpenses: FIXED,
    pnlEntries: [
      { month: "2026-09", rowKey: "manual:su", amount: 4_000 },
      { month: "2026-10", rowKey: "manual:su", amount: 4_000 },
    ],
    stockCounts: [],
    stockExtras: [],
    purchaseQuantities: [],
    expenseCategories: [REKLAM],
    expenseEntries: [{ id: 1, date: "2026-10-01", categoryId: 7, description: null, amount: 10_000, paymentMethod: null, note: null, branchId: null }],
    currentMonth: NOV,
    tillRecent: rows,
    viewBranches: [{ id: "tuzla", name: "Tuzla", openedOn: null }],
    closedByBranch: { tuzla: [] },
    ...rest,
  };
}

/** HTML'in metin parçaları (etiketler arası; test kendi çizdiği kartı okur, temizlik değil) */
const textOf = (html: string) => html.split(/<[^>]*>/).join(" ");

/** Kartı sunucuda çizer: HTML ve düz metin (etiketsiz, bölünmez boşluk düz) */
// Bloklar kartın içinde yalnız Gelir-gider'de; Genel bakış özet gösterir, bloklar dokununca pencerede (ay-sonu-detay.tsx)
function render(a: AySonu, role: "admin" | "accountant" = "admin", place: "genel-bakis" | "gelir-gider" = "gelir-gider") {
  const html = renderToStaticMarkup(createElement(AySonuCard, { data: a, role, place, dil: "tr" }));
  const text = textOf(html)
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { html, text };
}
const signed = (v: number) => (v < 0 ? `−${tl(-v)}` : tl(v)).replace(/ /g, " ");

test("kart: başlık, üç blok; 'Bugüne kadar net' Gelir-gider'in aynı ayki KÂR / ZARAR hücresi", () => {
  const model = createModel(dataset());
  const a = aySonuOf(model, { today: TODAY, target: null })!;
  assert.equal(a.state, "tahmin");
  const pm = model.pnlMonth(NOV);
  const cell = model.pnlValue(pm, "profit").value;
  assert.equal(a.todate.profit, cell, "aySonuOf'un bugüne kadarı Gelir-gider'in hücresi");
  const { html, text } = render(a);
  assert.match(html, /id="ay-sonu-tahmini"/);
  assert.match(text, /Kasım ay sonu tahmini/);
  assert.match(text, /20 Kasım itibarıyla · 10 gün kaldı/);
  for (const t of ["Bugüne kadar", "KDV hariç, Gelir-gider'deki gibi", "Böyle giderse ay sonu", "Zarar etmemek için", "KDV dahil, kasadaki gibi"]) assert.ok(text.includes(t), t);
  // Net satırı: tutar hücrenin tam lirası, eksiyse "−"
  assert.ok(text.includes(`Net ${signed(cell!)}`), `Net ${signed(cell!)}`);
  // Tahmin ≈ ve 100 ₺'ye yuvarlı; kartın kâr satırı aySonuOf'un ortası
  const kar = aySonuBlocks(a).outlook!.rows.find((r) => r.key === "kar")!;
  assert.equal(kar.value, a.profit!.mid);
  assert.ok(text.includes(`Tahmini kâr / zarar ≈ ${signed(roundTl(a.profit!.mid))}`));
  // Açılır listeler: tahmin edilen kalemler (Reklam, SU GİDERİ) ve gün gün tahmin
  assert.match(text, /Tahmin edilen kalemler \(2\)/);
  assert.match(text, /Gün gün tahmin/);
  assert.match(text, /21 Kasım Cumartesi ≈ 20\.000 ₺/);
  // Başlıklarda sonda nokta yok
  for (const m of html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)) assert.doesNotMatch(textOf(m[1]).trim(), /\.$/, m[1]);
});

test("kart: Gelir-gider'de 'Gelir-gider'de aç' bağlantısı yok; Genel bakış'ta var", () => {
  const a = aySonuOf(createModel(dataset()), { today: TODAY, target: null })!;
  assert.match(render(a, "admin", "genel-bakis").html, /href="\/panel\/gelir-gider\?yil=2026"/);
  assert.doesNotMatch(render(a, "admin", "gelir-gider").html, /Gelir-gider&#x27;de aç/);
});

test("kart: Genel bakış'ta özet (ay sonu kâr / zarar ve aralık, bugüne kadar net, başabaşa kalan, günde en az); bloklar pencerede", () => {
  const model = createModel(dataset());
  const a = aySonuOf(model, { today: TODAY, target: null })!;
  const { html, text } = render(a, "admin", "genel-bakis");
  assert.match(html, /id="ay-sonu-tahmini"/);
  assert.match(text, /Böyle giderse ay sonu Ayrıntılar( · \d+ not)? ›/);
  assert.ok(text.includes(`≈ ${signed(roundTl(a.profit!.mid))}`), "ay sonu tahmini");
  assert.ok(text.includes(`Temkinli ≈ ${signed(roundTl(a.profit!.low))}`) && text.includes(`İyimser ≈ ${signed(roundTl(a.profit!.high))}`), "aralık");
  assert.ok(text.includes(`Bugüne kadar net ${signed(a.todate.profit)}`), "bugüne kadar net");
  assert.match(html, /aria-haspopup="dialog"/);
  // Blokların satırları kartta değil (pencere açılınca çizilir)
  assert.ok(!text.includes("KDV hariç, Gelir-gider'deki gibi"));
  assert.ok(!text.includes("Tahmini kâr / zarar"));
  if (a.breakEven) assert.match(text, /Başabaşa kalan/);
  assert.doesNotMatch(text, /Hedef kâr/, "hedef yokken hedef satırı yok");
  // Hedef kâr girildiyse "günde en az" kutusunun altında
  const withTarget = aySonuOf(model, { today: TODAY, target: 900_000 })!;
  assert.ok(withTarget.breakEven && withTarget.target?.perDay != null && !withTarget.target.reached, "örnekte hedefe ulaşılmıyor");
  assert.ok(render(withTarget, "admin", "genel-bakis").text.includes(`Hedef kâr ${signed(900_000)} için günde en az`), "hedef satırı");
});

test("kart: muhasebeci açamayacağı ekrana bağlantı görmez; kişi adı ve kişisel ücret hiçbir yerde yok", () => {
  // 18 Kasım'ın raporu yok (eksik gün: Kasa raporu bağlantısı), part-time'ın kesimden sonra planı yok (Vardiya bağlantısı)
  const a = aySonuOf(createModel(dataset({ skip: ["2026-11-18"] })), { today: TODAY, target: null })!;
  assert.ok(a.notes.some((n) => n.code === "eksik-gun"));
  assert.ok(a.notes.some((n) => n.code === "parttime-plan"));
  const admin = render(a, "admin", "gelir-gider").html;
  const acc = render(a, "accountant", "gelir-gider").html;
  for (const href of ["/panel/kasa?gun=2026-11-18", "/panel/vardiya"]) {
    const attr = `href="${href}"`;
    assert.ok(admin.includes(attr), `yönetici: ${href}`);
    assert.equal(acc.includes(attr), openableHref("accountant", href) !== null, `muhasebeci: ${href}`);
  }
  // Şubelerle sınırlı yönetici: sayfanın verdiği `acik` (acikAdres) rolün yerine geçer; uyarı kalır, bağlantısı çizilmez
  const sinirli = renderToStaticMarkup(createElement(AySonuCard, { data: a, role: "admin", place: "gelir-gider", dil: "tr", acik: (href) => (href.startsWith("/panel/vardiya") ? null : href) }));
  assert.ok(sinirli.includes('href="/panel/kasa?gun=2026-11-18"') && !sinirli.includes('href="/panel/vardiya'), "kapalı ekranın bağlantısı yok");
  for (const html of [admin, acc]) {
    for (const s of ["Zerrin", "Uydurmaoğlu", "Kemal", "Örnekçi", "31.111", "1.777"]) assert.ok(!html.includes(s), `${s} kartta`);
    assert.doesNotMatch(html, /Hedef kâr/, "hedef kâr bu adımda yok");
  }
});

test("kart: 'henüz erken'de blok 2'nin yerinde uyarı, gün gün tahmin yok; Bugüne kadar ve başabaş yine görünür", () => {
  // Yeni şube: 10 Kasım'da açıldı, 11 günlük kasa verisi (açılış günü hariç 10)
  const rows = span("2026-11-10", THROUGH).map((d) => row(d, "tuzla"));
  const months = resolveMonths([], tillMonths(rows, THROUGH, undefined, undefined, undefined, undefined, undefined, "2026-11-10"));
  const a = aySonuOf(createModel(dataset({ rows, months, viewBranches: [{ id: "tuzla", name: "Tuzla", openedOn: "2026-11-10" }] })), { today: TODAY, target: null })!;
  assert.equal(a.state, "erken");
  const { text } = render(a);
  assert.match(text, /Henüz erken: 10 günlük kasa verisi var/);
  assert.ok(!text.includes("Böyle giderse ay sonu"));
  assert.ok(!text.includes("Gün gün tahmin"));
  assert.ok(text.includes("Bugüne kadar"));
  if (a.breakEven) assert.ok(text.includes("Zarar etmemek için"));
  // Genel bakış: koyu panel yok, yerinde uyarı ve "Ayrıntılar" düğmesi; bugüne kadar net yine görünür
  const gb = render(a, "admin", "genel-bakis").text;
  assert.match(gb, /Henüz erken: 10 günlük kasa verisi var/);
  assert.ok(!gb.includes("Böyle giderse ay sonu"));
  assert.match(gb, /Ayrıntılar/);
  assert.ok(gb.includes(`Bugüne kadar net ${signed(a.todate.profit)}`));
});

test("kart: zarar uyarısı blokların üstünde; katkı payı sıfır ya da eksiyken blok 3'ün yerinde bad uyarı", () => {
  const a = aySonuOf(createModel(dataset()), { today: TODAY, target: null })!;
  // Hesabın sonucunu taklit: katkı payı eksi (değişken maliyet %102), ay sonu zararla
  const neg: AySonu = {
    ...a,
    profit: { low: -93_090.91, mid: -93_000, high: -92_909.09 },
    breakEven: null,
    notes: [
      { code: "zarar", data: { loss: 93_000, days: 10, v: 1.02 } },
      { code: "katki-negatif", data: { v: 1.02 } },
    ],
  };
  const { html, text } = render(neg);
  const zarar = text.indexOf("Böyle giderse Kasım ≈ 93.000 ₺ zararla kapanır");
  assert.ok(zarar > 0, "zarar uyarısı var");
  assert.ok(zarar < text.indexOf("Bugüne kadar"), "zarar uyarısı blokların üstünde");
  assert.match(text, /Her satış zarar ettiriyor: değişken maliyet cironun %102'si/);
  assert.ok(!text.includes("Bu ayın başabaş cirosu"));
  assert.match(html, /data-notice="bad"[^>]*data-risk="para"/);
  // Genel bakış: zarar uyarısı pencerede değil, kartta özetin üstünde; panel "Zarar" der; başabaşın yerinde bad uyarı
  const gb = render(neg, "admin", "genel-bakis");
  const gbZarar = gb.text.indexOf("Böyle giderse Kasım ≈ 93.000 ₺ zararla kapanır");
  assert.ok(gbZarar > 0, "Genel bakış'ta zarar uyarısı kartta");
  assert.ok(gbZarar < gb.text.indexOf("Böyle giderse ay sonu"), "zarar uyarısı özetin üstünde");
  assert.match(gb.text, /Böyle giderse ay sonu Ayrıntılar ›/, "zarar uyarısı not sayısına girmez");
  assert.match(gb.text, /≈ −93\.000 ₺ Zarar/);
  assert.match(gb.text, /Her satış zarar ettiriyor/);
  assert.ok(!gb.text.includes("Başabaşa kalan"));
});

test("Claude ay özeti: tahmin alanı kartla aynı hesaptan (temkinli / orta / iyimser, başabaş, günde en az, dayanak, durum)", () => {
  const model = createModel(dataset());
  const a = aySonuOf(model, { today: TODAY, target: null })!;
  const m = monthSummary(model, NOV, { base: "https://ornek.invalid", now: NOW });
  const t = m.tahmin;
  assert.ok(t, "süren ayda tahmin var");
  assert.equal(t.durum, "tahmin");
  assert.equal(t.kesimGunu, THROUGH);
  assert.equal(t.kalanGun, 10);
  assert.equal(t.buguneKadarKar, Math.round(a.todate.profit * 100) / 100);
  assert.deepEqual(t.aySonuKar, { temkinli: roundTl(a.profit!.low), orta: roundTl(a.profit!.mid), iyimser: roundTl(a.profit!.high) });
  assert.equal(t.basaBasKdvDahil, roundTl(a.breakEven!.kasaMonth));
  assert.equal(t.gundeEnAzKdvDahil, a.breakEven!.covered ? 0 : roundTl(a.breakEven!.perDay!));
  assert.equal(t.dayanakGun, a.basis.observed);
  assert.ok(m.hesap.some((h) => h.startsWith("Ay sonu tahmini (20 Kasım itibarıyla · 10 gün kaldı)")));
  assert.ok(m.hesap.some((h) => h.startsWith(`${BREAK_EVEN_STANDARD_LABEL} =`)) || m.basaBas.gunlukCiroKdvDahil === null);
  assert.doesNotMatch(JSON.stringify(m), / /, "JSON'da bölünmez boşluk yok");
  // Biten ayda tahmin yok
  assert.equal(monthSummary(model, "2026-10", { base: "https://ornek.invalid", now: NOW }).tahmin, null);
});

test("Dışa aktarılan Özet: ay sonu tahmini satırları kartın rakamlarıyla; tahmin yoksa satır yok", () => {
  const model = createModel(dataset());
  const a = aySonuOf(model, { today: TODAY, target: null })!;
  const lines = aySonuLines(a);
  const v = (k: string) => lines.find((l) => l.k === k)?.v;
  assert.equal(lines[0].k, "KASIM AY SONU TAHMİNİ");
  assert.equal(v("Kasım bugüne kadar net (Gelir-gider, KDV hariç)"), a.todate.profit);
  assert.equal(v("Kasım tahmini kâr / zarar"), roundTl(a.profit!.mid));
  assert.equal(v("… temkinli"), roundTl(a.profit!.low));
  assert.equal(v("… iyimser"), roundTl(a.profit!.high));
  assert.equal(v("Kasım başabaş cirosu (KDV dahil, tahmin)"), roundTl(a.breakEven!.kasaMonth));
  assert.equal(v("Tahminin dayanağı (kasa günü)"), a.basis.observed);
  assert.deepEqual(aySonuLines(null), []);
  // Çalışma kitabının Özet sekmesinde (seçili ay biten ay olsa da süren ayın tahmini)
  const ws = buildWorkbook(model, "2026-10", { investments: [], findings: [], now: NOW }).getWorksheet("Özet")!;
  const keys: unknown[] = [];
  ws.eachRow((r) => keys.push(r.getCell(1).value));
  assert.ok(keys.includes("KASIM AY SONU TAHMİNİ"));
  assert.ok(keys.includes(`${BREAK_EVEN_STANDARD_LABEL} (KDV dahil)`));
});

/** src'nin bütün .ts / .tsx dosyaları */
function sources(dir = join(__dirname, "..", "src")): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

test("eski tahmin hiçbir yerde kalmadı; başabaş KPI'ının eski adları yok", () => {
  const banned = [
    "projectedProfit",
    "projectedRevenue",
    "forecastMonthOf",
    "forecastBreakdown",
    "ForecastCard",
    "Zarar etmemek için günlük satış (başabaş)",
    "Başabaş günlük ciro",
    "Başabaş için günlük ciro",
    "Başabaş aylık ciro",
    "Zarar etmemek için GÜNLÜK ciro",
  ];
  const hits: string[] = [];
  for (const f of sources()) {
    const text = readFileSync(f, "utf8");
    for (const b of banned) if (text.includes(b)) hits.push(`${f.split("/src/")[1]}: ${b}`);
  }
  assert.deepEqual(hits, []);
});
