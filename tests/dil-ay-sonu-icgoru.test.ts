// Ay sonu tahmini, İçgörüler ve Kıyas kartlarının İngilizcesi (docs/DIL.md), veritabanısız:
// - dil verilmeyen çağrı ile "tr" aynı sonucu verir (dışa aktarma, asistan ve MCP dil vermez)
// - İngilizcede satırlar, sıraları, değerleri, tonları ve bağlantıları aynı; metinde Türkçe sözcük ve Türkçe yazılmış sayı kalmaz
// - iki dilde aynı sayılar yazar
// - günlük özet her dilde kendi kaydında
// Çalıştırma: npx tsx --test tests/dil-ay-sonu-icgoru.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import type { AySonu } from "../src/lib/calc/ay-sonu";
import { aySonuOf, TILL_RECENT_DAYS } from "../src/lib/calc/ay-sonu";
import * as metin from "../src/lib/calc/ay-sonu-text";
import { createModel } from "../src/lib/calc/engine";
import { malMaliyetiAciklamasi, malMaliyetiMetin } from "../src/lib/calc/engine/mal-maliyeti-metin";
import { icgoruBirlestir, nakitIcgorusu, subeIcgoruleri, type Icgoru, type SubeGirdisi, type UrunEtkisi } from "../src/lib/calc/icgoruler";
import type { Dataset } from "../src/lib/calc/types";
import type { TillRow } from "../src/lib/cash-month";
import { resolveMonths, tillMonths } from "../src/lib/cash-month";
import type { CashPlan } from "../src/lib/cash-plan";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import type { Dil } from "../src/lib/dil";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { paraBicimi } from "../src/lib/format";
import { INSIGHT_SUMMARY_SYSTEM, ozetKapsami, summaryFor, summaryLines, summarySystem, summaryTask } from "../src/lib/icgoru-ozeti";
import { hourRangeLabel, percentText, weekdayRange } from "../src/lib/karaoke/occupancy-text";
import { changeSpeech, changeText, diffText, kiyasEtiketi, kiyasSummary } from "../src/lib/kiyas";
import { addDays } from "../src/lib/reminders";
import { oneriMetni } from "../src/lib/assistant/oneri";

const kaynak = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const gunler = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

// ---------------------------------------------------------------- Denetim

/** Kayıttaki adlar (şube, gider kategorisi, ürün): çevrilmez */
const ADLAR = ["Tuzla", "Marina", "Reklam Örneği", "Latte Medium", "Çilekli Kek"];
const adsiz = (t: string) => ADLAR.reduce((s, ad) => s.replaceAll(ad, "#"), t);
function turkceKalan(liste: readonly string[]): string[] {
  return [...new Set(liste)].filter((t) => {
    const s = adsiz(t);
    return (
      /[çğıöşüÇĞİÖŞÜ]/.test(s) ||
      /(?<![\d.,])\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)|%\d/.test(s) ||
      (s.toLowerCase().match(/[a-z]+/g) ?? []).some((w) => TURKCE_ASCII.has(w))
    );
  });
}

/** Metindeki sayılar, küçükten büyüğe. "Kalan 1 günde" İngilizcede "the last day": 1 sayılmaz */
function sayilar(t: string, dil: Dil): number[] {
  return (t.replace(/\s/g, " ").match(/\d+(?:[.,]\d+)*/g) ?? [])
    .map((x) => Number(dil === "tr" ? x.replaceAll(".", "").replace(",", ".") : x.replaceAll(",", "")))
    .filter((n) => n !== 1)
    .sort((a, b) => a - b);
}
const ayniSayilar = (tr: string, en: string) => assert.deepEqual(sayilar(en, "en"), sayilar(tr, "tr"), `${tr}\n${en}`);

const yazi = (html: string) =>
  html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/ (?:aria-label|title|placeholder|data-text)="([^"]*)"/g, "> $1 <")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
const ciz = (dil: Dil, e: ReactElement) => renderToStaticMarkup(createElement(DilSaglayici, { dil } as Parameters<typeof DilSaglayici>[0], e));
const adresler = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
/** Sınıflar rengi de taşır: iki dilde aynı düğümler, aynı renkte */
const siniflar = (html: string) => [...html.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);

before(() => {
  // Kart dosyaları sunucu eylemini içe aktarır (çağrılmaz)
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
});

// ---------------------------------------------------------------- Ay sonu tahmini

const KESIM = "2026-11-20";
const satir = (date: string, branchId: string, zTotal = 20_000, offRevenue: number | null = null): TillRow => ({ date, branchId, zTotal, card: zTotal * 0.6, mealCard: 0, discounts: null, offRevenue });

function veri(o: { atla?: string[]; satirlar?: TillRow[]; ilk?: string } & Partial<Dataset> = {}): Dataset {
  const { atla = [], satirlar, ilk, ...rest } = o;
  const rows = satirlar ?? gunler(addDays("2026-11-01", -TILL_RECENT_DAYS), KESIM).filter((d) => !atla.includes(d)).map((d) => satir(d, "tuzla"));
  return {
    settings: DEFAULT_SETTINGS, ingredients: [], categories: [], products: [], recipeItems: [], salesLines: [], invoices: [],
    months: ilk ? resolveMonths([], tillMonths(rows, KESIM, undefined, undefined, undefined, undefined, undefined, ilk)) : resolveMonths([], tillMonths(rows, KESIM)),
    staff: [
      { id: 1, name: "Kişi A", netSalary: 30_000, extras: 0, active: true, branchId: "tuzla" },
      { id: 2, name: "Kişi B", netSalary: 0, extras: 0, kind: "part_time", dailyWage: 1500, userId: 9, active: true, branchId: "tuzla" },
    ],
    shifts: [{ branchId: "tuzla", personRef: "u:9", date: "2026-11-05" }],
    fixedExpenses: [
      { id: 1, name: "Kira", section: "kira", period: "aylik", amount: 90_000, branchId: "tuzla", note: null, active: true, sortOrder: 1 },
      { id: 2, name: "Elektrik", section: "faturalar", period: "aylik", amount: 30_000, branchId: null, note: null, active: true, sortOrder: 2 },
    ],
    pnlEntries: [{ month: "2026-09", rowKey: "manual:su", amount: 4000 }, { month: "2026-10", rowKey: "manual:su", amount: 4000 }],
    stockCounts: [], stockExtras: [], purchaseQuantities: [],
    expenseCategories: [{ id: 7, name: "Reklam Örneği", section: "genel", panelGroup: "reklam", invoiceCategory: null, monthly: true, active: true, sortOrder: 1 }],
    expenseEntries: [{ id: 1, date: "2026-10-01", categoryId: 7, description: null, amount: 10_000, paymentMethod: null, note: null, branchId: null }],
    currentMonth: "2026-11", tillRecent: rows, viewBranches: [{ id: "tuzla", name: "Tuzla", openedOn: ilk ?? null }], closedByBranch: { tuzla: ["2026-11-25"] },
    ...rest,
  } as unknown as Dataset;
}

/** Kartın bütün notları ve durumları (motorun üretebildiği her kod) */
const NOTLAR: AySonu["notes"] = [
  { code: "zarar", data: { loss: 93_000, days: 10, v: 1.02 } },
  { code: "zarar", data: { loss: 93_000, days: 10, perDay: 12_345, recent: 9000 } },
  { code: "zarar", data: { loss: 93_000, days: 1, perDay: 12_345 } },
  { code: "zarar", data: { loss: 93_000, days: 0 } },
  { code: "katki-negatif", data: { v: 1.02 } },
  { code: "katki-dusuk", data: { c: 0.0312 } },
  { code: "eksik-gun", data: { days: "2026-11-18,2026-11-19", first: "2026-11-18" } },
  { code: "eksik-gun", data: { days: "2026-10-31,2026-11-02", first: "2026-10-31" } },
  { code: "elle-ay", data: { name: "Tuzla", n: 20, m: 18 } },
  { code: "tahmini-gider", data: { n: 2, labels: "Reklam Örneği, SU GİDERİ", total: 14_000 } },
  { code: "komisyon-gecikme", data: { f: 0.0214 } },
  { code: "mal-fatura", data: {} },
  { code: "ay-basi", data: {} },
  { code: "kaba-sube", data: { name: "Tuzla", n: 9 } },
  { code: "veri-yok-sube", data: { name: "Marina" } },
  { code: "parttime-plan", data: {} },
  { code: "isletme-geneli", data: { hidden: 1 } },
  { code: "isletme-geneli", data: { total: 30_000 } },
  { code: "erken", data: { n: 5 } },
  { code: "erken", data: { n: 0 } },
  { code: "oran-yok", data: {} },
];

const DURUMLAR: [string, AySonu][] = (() => {
  const yeni = gunler("2026-11-10", KESIM).map((d) => satir(d, "tuzla"));
  const modeller = {
    duz: createModel(veri()),
    eksik: createModel(veri({ atla: ["2026-11-18", "2026-11-12"] })),
    yeni: createModel(veri({ satirlar: yeni, ilk: "2026-11-10" })),
    sube: createModel(veri({ branchView: { id: "tuzla", name: "Tuzla" } } as Partial<Dataset>)),
  };
  const out: [string, AySonu][] = [];
  for (const [ad, m] of Object.entries(modeller))
    for (const target of [null, 50_000, 9_000_000])
      for (const today of ["2026-11-21", "2026-11-30"]) {
        const a = aySonuOf(m, { today, target });
        assert.ok(a, ad);
        out.push([`${ad}/${target}/${today}`, a]);
      }
  const a = out[0][1];
  assert.equal(a.state, "tahmin");
  assert.ok(a.breakEven && a.profit && a.ratios && a.fixedEnd.estimates.length);
  out.push(["bütün notlar", { ...a, notes: NOTLAR }]);
  out.push(["zarar, başabaşsız", { ...a, profit: { low: -93_090, mid: -93_000, high: -92_909 }, breakEven: null, notes: [NOTLAR[0], NOTLAR[4]] }]);
  out.push(["aşıldı", { ...a, breakEven: { ...a.breakEven!, covered: true, remaining: 0, perDay: 0 }, target: { amount: 50_000, remaining: 0, perDay: null, reached: true } }]);
  for (const cogsMethod of ["sayim", "dagitim", "tahmin", "sube", null] as const)
    out.push([
      `yöntem ${cogsMethod}`,
      { ...a, quality: "az-veri", todate: { ...a.todate, cogsMethod }, ratios: { ...a.ratios!, source: "gecen-ay", commissionLag: true }, fixedEnd: { ...a.fixedEnd, commissionLag: 1234 }, notes: [NOTLAR[11]] },
    ]);
  return out;
})();

const metinleri = (a: AySonu, dil?: Dil) => ({
  baslik: metin.aySonuHeader(a, dil),
  bloklar: metin.aySonuBlocks(a, dil),
  notlar: metin.aySonuNotes(a, {}, dil),
  gunler: metin.aySonuDayList(a, dil),
  tahminler: metin.aySonuEstimates(a, dil),
  oran: metin.ratiosText(a, dil),
});
const YAZI_ALANI = new Set(["title", "description", "sub", "label", "display", "badge", "tip", "hrefLabel", "note", "text", "oran"]);
/** Yazılar bir yanda, geri kalan her şey (anahtar, değer, ton, adres, sıra) öbür yanda */
function ayir(v: unknown, yazilar: string[] = []): { iskelet: unknown; yazilar: string[] } {
  if (Array.isArray(v)) return { iskelet: v.map((x) => ayir(x, yazilar).iskelet), yazilar };
  if (v && typeof v === "object")
    return { iskelet: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, YAZI_ALANI.has(k) && typeof x === "string" ? (yazilar.push(x), "yazı") : ayir(x, yazilar).iskelet])), yazilar };
  return { iskelet: v, yazilar };
}

test("ay sonu: dil verilmeyen çağrı Türkçesiyle aynı; dışa aktarma ve MCP dil vermez", () => {
  for (const [ad, a] of DURUMLAR) assert.deepEqual(metinleri(a), metinleri(a, "tr"), ad);
  assert.match(kaynak("src/app/api/export/workbook.ts"), /aySonuHeader\(a\)[\s\S]*aySonuNotes\(a\)/);
  assert.match(kaynak("src/lib/mcp/answers/month.ts"), /aySonuHeader\(a\)/);
  assert.match(kaynak("src/lib/mcp/answers/month.ts"), /aySonuNotes\(a\)/);
});

test("ay sonu: İngilizcede aynı satırlar, değerler, tonlar ve bağlantılar; aynı sayılar, Türkçe metin yok", () => {
  for (const [ad, a] of DURUMLAR) {
    const [tr, en] = [ayir(metinleri(a, "tr")), ayir(metinleri(a, "en"))];
    assert.deepEqual(en.iskelet, tr.iskelet, ad);
    assert.equal(en.yazilar.length, tr.yazilar.length, ad);
    assert.deepEqual(turkceKalan(en.yazilar), [], ad);
    assert.ok(turkceKalan(tr.yazilar).length > 5, "denetim Türkçeyi tanır");
    en.yazilar.forEach((x, i) => ayniSayilar(tr.yazilar[i], x));
  }
});

test("ay sonu: sabit giderin sayısı İngilizcede de gün sayısıdır, takvim günü değil", () => {
  // Ay içinde açılan şube: sayılan 11 gün, kesim 20 Kasım
  const yeni = DURUMLAR.find(([ad]) => ad.startsWith("yeni/"))![1];
  assert.equal(yeni.todate.prorationDays, 11);
  assert.match(metin.aySonuHeader(yeni, "en").description, /As of 20\sNovember\s·\s/);
  const sabit = (dil: Dil) => metin.aySonuBlocks(yeni, dil).todate.rows.find((r) => r.key === "sabit")!.sub;
  assert.equal(sabit("tr"), "kira, maaş, faturalar · ayın 11 / 30 günü");
  assert.equal(sabit("en"), "rent, salaries, bills · 11 / 30 days of the month");
});

test("ay sonu: elle yazılan ayın kaydı İngilizcede panelin her yerindeki adıyla anılır", async () => {
  const { genelBakisKartMetin } = await import("../src/lib/genel-bakis-kart-metin");
  const kayit = genelBakisKartMetin("en").ayBilgileri.toLowerCase();
  const elle = metin.aySonuNotes({ ...DURUMLAR[0][1], notes: NOTLAR.filter((n) => n.code === "elle-ay") }, {}, "en")[0];
  assert.ok(elle.text?.endsWith(`Update or delete the ${kayit} in Sales list.`), elle.text);
});

test("ay sonu paneli: Ayrıntılar hapı tek satırda kalır, sığmazsa yanındaki başlık kırılır", async () => {
  const { AySonuCard } = await import("../src/app/panel/ay-sonu-card");
  for (const dil of ["tr", "en"] as const) {
    const html = ciz(dil, createElement(AySonuCard, { data: DURUMLAR[0][1], role: "admin", place: "genel-bakis", dil }));
    const hap = /<span class="([^"]*)">(?:Ayrıntılar|Details)[^<]*›<\/span>/.exec(html);
    assert.ok(hap, dil);
    for (const sinif of ["shrink-0", "whitespace-nowrap"]) assert.ok(hap[1].split(" ").includes(sinif), `${dil}: ${sinif}`);
  }
});

test("ay sonu kartı: iki ekranda İngilizce; düğümler, renkler ve bağlantılar aynı", async () => {
  const { AySonuCard } = await import("../src/app/panel/ay-sonu-card");
  const { ProfitTargetButton } = await import("../src/app/panel/ay-sonu-hedef");
  for (const place of ["genel-bakis", "gelir-gider"] as const)
    for (const [ad, a] of DURUMLAR) {
      const kart = (dil: Dil) => ciz(dil, createElement(AySonuCard, { data: a, role: "admin", place, dil, actions: createElement(ProfitTargetButton, { id: "hepsi", name: "Tümü", amount: 50_000 }) }));
      const [tr, en] = [kart("tr"), kart("en")];
      assert.deepEqual(turkceKalan(yazi(en)), [], `${place} ${ad}`);
      assert.deepEqual(adresler(en), adresler(tr), `${place} ${ad}`);
      assert.deepEqual(siniflar(en), siniflar(tr), `${place} ${ad}`);
      ayniSayilar(yazi(tr).join(" | "), yazi(en).join(" | "));
    }
});

test("hedef kâr penceresi: kapsamın adı ve bütün yazıları dilde", () => {
  const src = kaynak("src/app/panel/ay-sonu-hedef.tsx");
  assert.match(src, /m\.aciklama\(tumuMu\(scope\) \? null : scopeName\)/);
  assert.match(src, /setError\(cozHata\(PROFIT_TARGET_ERROR, dil\)\)/);
  assert.match(src, /useYazimDili\(dil, \(yazildigi\) => setText\(taslakSayisi\(text, yazildigi, dil\)\)\)/);
});

test("mal maliyetinin açıklaması: motorun kurduğu her cümle İngilizce okunur, tutarlar aynı", () => {
  const M = malMaliyetiMetin.tr;
  const dayanaklar = [M.dayanakOran("1.234.567 ₺"), M.dayanakYok, M.dayanakRecete("12.345 ₺")];
  const cumleler = [
    ...dayanaklar.flatMap((d) => ["", M.odenmezMaliyeti("1.250 ₺")].flatMap((o) => [M.sube("Tuzla", d, 5, o), M.tahmin(d, 5, o)])),
    M.sayim("1.000 ₺", "25.000 ₺", "3.500 ₺"),
    M.dagitim("Temmuz 2026 – Ekim 2026", "95.000 ₺", "1.000 ₺", "99.000 ₺", "Ekim 2026", "5.000 ₺", "%40,3", M.devir),
    M.dagitim("Temmuz 2026 – Ekim 2026", "−95.000 ₺", "1.000 ₺", "99.000 ₺", "Ekim 2026", "5.000 ₺", "%40,3", ""),
  ];
  for (const c of cumleler) {
    assert.equal(malMaliyetiAciklamasi(c, "tr"), c);
    const en = malMaliyetiAciklamasi(c, "en");
    assert.ok(en, c);
    assert.deepEqual(turkceKalan([en]), [], c);
    ayniSayilar(c, en);
  }
  assert.match(malMaliyetiAciklamasi(cumleler.at(-2)!, "en")!, /July 2026 – October 2026 .*October 2026 count .*share is 40\.3%\. Stock carried over/);
  // Tanınmayan cümle İngilizce okuyana Türkçe gösterilmez
  assert.equal(malMaliyetiAciklamasi("Başka bir cümle", "en"), null);
  // Motor cümleyi yalnız katalogdan kurar: kalıp değişirse okunması da değişir
  assert.doesNotMatch(kaynak("src/lib/calc/engine/model-mal-maliyeti.ts"), /şubenin satışından reçeteye göre: \$|Sayım: açılış|Reçeteye göre tahmini: \$/);
});

// ---------------------------------------------------------------- İçgörüler

const urun = (ad: string, once: number, sonra: number, durum: UrunEtkisi["sonrakiDurum"], boy: "M" | "Tek"): UrunEtkisi => ({
  ad, oncekiOran: once, sonrakiOran: sonra, oncekiMarj: 1 - once, sonrakiMarj: 1 - sonra, oncekiDurum: "İyi", sonrakiDurum: durum, kapali: false,
  fiyat: { urun: ad.replace(/ \S+$/, ""), boy, fiyat: 1085, onerilen: 1195.5, dayanak: "keep", gerekli: true },
});
const URUNLER = [urun("Latte Medium", 0.3, 0.36, "Dikkat", "M"), urun("Çilekli Kek Tek", 0.3, 0.4, "Düşük kâr", "Tek")];

function icgoruler(birim: string, today: string, ciro: number, fis: number, iki: boolean, dil?: Dil): Icgoru[] {
  const son = addDays(today, -8);
  const girdi = (id: string, name: string): SubeGirdisi => {
    const rows = gunler(addDays(today, -400), addDays(today, -1)).map((d) => satir(d, id, d >= son ? 20_000 * ciro : 20_000, 1500));
    return {
      sube: { id, name, openedOn: null }, today, rows, switchDays: {},
      receipts: new Map(rows.map((r) => [`${id}|${r.date}`, r.date >= son ? Math.round(100 * fis) : 100])),
      kasaFarklari: gunler(addDays(today, -5), addDays(today, -1)).map((date) => ({ date, cashDiff: -1120.5 })),
      model: { ay: "2026-11", netCiro: 100_000, zayiMaliyeti: 3500, personelOrani: 0.41, urunler: iki ? URUNLER : URUNLER.slice(1) },
      gider: { ay: "2026-11", ad: "Reklam Örneği", tutar: 15_000 * (1 + ciro), ortalama: 15_000, aylar: ["2026-08", "2026-09", "2026-10"], suren: iki, onemli: iki, ortakHaric: iki },
      tukenen: { urun: "Latte", gun: iki ? 4 : 7, son: addDays(today, -1), ara: "Tükendi QR Latte", bas: addDays(today, -27), bit: today },
      karaoke: { nerede: `${weekdayRange(1, 3, dil)} ${hourRangeLabel(14, 17)}`, oran: 0.004, oranYazi: percentText(0.004, dil), genelYazi: percentText(0.41, dil) },
      adresteSube: iki,
    };
  };
  const p = paraBicimi(birim);
  const subeler = iki ? [girdi("tuzla", "Tuzla"), girdi("marina", "Marina")] : [girdi("tuzla", "Tuzla")];
  // Nakit uyarısı işletmenin (şubenin değil): iki şubede "İşletme geneli" önekiyle
  const plan = {
    today,
    opening: { amount: 45_000, date: addDays(today, iki ? -1 : 0), staleDays: iki ? 1 : 0 },
    firstNegative: { date: addDays(today, iki ? 3 : 10), balance: -12_400.4, top: [{ title: "Maaşlar", amount: 41_237 }] },
    basis: { sales: { kind: "kasa" } },
    excluded: [],
  } as unknown as CashPlan;
  return icgoruBirlestir(subeler.map((g) => subeIcgoruleri(g, iki, p, dil)), dil, [nakitIcgorusu(plan, iki, p, dil)!]);
}
const HALLER = ["TRY", "KES"].flatMap((birim) =>
  [true, false].flatMap((iki) =>
    (
      [["2026-11-22", 0.6, 0.5], ["2026-11-22", 0.7, 1.02], ["2026-11-22", 1.4, 1.9], ["2026-11-22", 1.5, 1.3], ["2026-11-23", 0.5, 0.5], ["2026-11-17", 0.5, 0.5]] as const
    ).map(([today, ciro, fis]) => ({ ad: `${birim} ${iki} ${today} ${ciro}`, kur: (dil?: Dil) => icgoruler(birim, today, ciro, fis, iki, dil), birim })),
  ),
);
const METIN_ALANI = ["baslik", "konu", "rakam", "neden", "bak"] as const;
const metinsiz = (x: Icgoru) => ({ ...x, baslik: "", konu: "", rakam: "", neden: "", bak: "", ozetBaslik: x.ozetBaslik && "" });

test("içgörüler: dil verilmeyen çağrı Türkçesiyle aynı; İngilizcede aynı notlar aynı sırada, aynı önem, bağlantı, öneri ve birleşme", () => {
  const turler = new Set<string>();
  for (const { ad, kur } of HALLER) {
    const [tr, en] = [kur("tr"), kur("en")];
    assert.deepEqual(kur(), tr, ad);
    assert.ok(tr.length >= 6, ad);
    assert.deepEqual(en.map(metinsiz), tr.map(metinsiz), ad);
    en.forEach((x, i) => {
      turler.add(x.tur);
      assert.deepEqual(turkceKalan(METIN_ALANI.map((k) => x[k])), [], ad);
      for (const k of METIN_ALANI) ayniSayilar(tr[i][k], x[k]);
      assert.match(x.baslik, /^[A-Z#]/, "başlık büyük harfle");
      if (x.oneri) assert.deepEqual(turkceKalan(Object.values(oneriMetni(x.oneri, "en"))), [], ad);
      if (x.ozetBaslik) {
        assert.deepEqual(turkceKalan([x.ozetBaslik]), [], ad);
        ayniSayilar(tr[i].ozetBaslik!, x.ozetBaslik);
      }
    });
  }
  assert.deepEqual([...turler].sort(), ["ciro-hafta", "ciro-yil", "fire", "fis", "gider-artisi", "ikram", "karaoke-bos", "kasa-farki", "maliyet-orani", "marj-dusen", "nakit", "personel-ciro", "tukenen"], "her tür denendi");
});

test("İçgörüler kartı: uzun, kısa ve boş hâlinde İngilizce; düğümler ve bağlantılar aynı", async () => {
  const { IcgoruKarti } = await import("../src/app/panel/icgoruler-card");
  for (const { ad, kur, birim } of HALLER)
    for (const kisa of [true, false])
      for (const n of [99, 1, 0])
        for (const veriVar of [true, false]) {
          const kart = (dil: Dil) => ciz(dil, createElement(IcgoruKarti, { items: kur(dil).slice(0, n), veri: veriVar, birim, kisa, ozet: "Latte Medium." }));
          const [tr, en] = [kart("tr"), kart("en")];
          assert.deepEqual(turkceKalan(yazi(en)), [], ad);
          assert.deepEqual(adresler(en), adresler(tr), ad);
          assert.deepEqual(siniflar(en), siniflar(tr), ad);
        }
});

test("günlük özet: her dil kendi kaydında; Türkçe istem ve kayıt bugünkü gibi, bir dilin özeti öbüründe görünmez", () => {
  const gun = "2026-11-22";
  const kayit = (text: string) => ({ day: gun, text, hash: "", at: "" });
  assert.equal(ozetKapsami("hepsi", "tr"), "hepsi");
  const depo = { hepsi: kayit("Türkçe özet."), [ozetKapsami("tuzla", "en")]: kayit("English summary.") };
  assert.equal(summaryFor(depo, ozetKapsami("hepsi", "en"), gun), null);
  assert.equal(summaryFor(depo, ozetKapsami("tuzla", "tr"), gun), null);
  assert.equal(summaryFor(depo, ozetKapsami("tuzla", "en"), gun)?.text, "English summary.");
  assert.equal(summarySystem("tr"), INSIGHT_SUMMARY_SYSTEM);
  assert.match(summarySystem("en"), /plain English/);
  const satirlar = (dil: Dil) => summaryLines(HALLER[0].kur(dil), dil);
  assert.deepEqual(summaryLines(HALLER[0].kur()), satirlar("tr"));
  assert.deepEqual(turkceKalan([summarySystem("en").replaceAll('"ozet"', ""), summaryTask("All", satirlar("en"), "en")]), []);
  // Sayfa notların, özetin okunmasının ve yazılmasının dilini aynı istekten verir
  const sayfa = kaynak("src/app/panel/page.tsx");
  assert.match(sayfa, /loadInsightSummary\(scope, day, yukle\.dil\)/);
  assert.match(sayfa, /ensureInsightSummary\(\{ scope, scopeName, day, items, userId: me\.id \?\? null, dil: yukle\.dil \}\)/);
  assert.equal(sayfa.match(/<IcgoruBolumu [^>]*dil=\{dil\} \/>/g)?.length, 2);
  assert.match(kaynak("src/app/panel/bugun/page.tsx"), /loadIcgoruler\(\{ dil \}\)/);
});

// ---------------------------------------------------------------- Kıyas

test("Kıyas kartı: İngilizcede aynı satırlar, sayılar ve renkler; satır adları ve değişim hapı dilde", async () => {
  const { KiyasCard } = await import("../src/app/panel/kiyas-card");
  const SUBELER = [{ id: "tuzla", name: "Tuzla", openedOn: null }, { id: "marina", name: "Marina", openedOn: "2026-11-10" }];
  for (const today of ["2026-11-21", "2026-11-23", "2026-12-01", "2026-03-31"])
    for (const subeler of [SUBELER, SUBELER.slice(0, 1), SUBELER.slice(1)])
      for (const hal of ["dolu", "bugün", "delik", "boş"]) {
        const rows = gunler("2026-01-01", hal === "bugün" ? today : addDays(today, -1))
          .filter((_, i) => (hal === "delik" ? i % 5 !== 0 : hal !== "boş"))
          .flatMap((d, i) => [satir(d, "tuzla", 10_000 + i * 13), ...(d >= "2026-11-10" && !(hal === "delik" && i % 3 === 0) ? [satir(d, "marina", i % 7 === 0 ? 0 : 8000 + i * 11)] : [])]);
        const s = kiyasSummary({ rows, branches: subeler, today, switchDays: {}, receipts: new Map(rows.map((r, i) => [`${r.branchId}|${r.date}`, 50 + (i % 9)])), isClosed: (_, d) => hal === "delik" && d.endsWith("15") });
        const kart = (dil: Dil) => ciz(dil, createElement(KiyasCard, { data: s, branchNames: subeler.map((x) => x.name), dil }));
        const [tr, en] = [kart("tr"), kart("en")];
        const ad = `${today} ${subeler.length} ${hal}`;
        assert.deepEqual(turkceKalan(yazi(en)), [], ad);
        assert.deepEqual(adresler(en), adresler(tr), ad);
        assert.deepEqual(siniflar(en), siniflar(tr), ad);
        ayniSayilar(yazi(tr).join(" | "), yazi(en).join(" | "));
        assert.ok(!yazi(en).some((x) => /with (same|previous) /.test(x)), ad);
      }
  assert.deepEqual([kiyasEtiketi("Kasım", "en"), kiyasEtiketi("Kasım", "tr"), kiyasEtiketi("Geçen hafta", "en")], ["November", "Kasım", "Last week"]);
  assert.deepEqual([0.831, -0.634, 0.0001].map((g) => [changeText(g), changeText(g, "en"), changeSpeech(g, "en")]), [["↑ +%83,1", "↑ +83.1%", "up 83.1%"], ["↓ %63,4", "↓ 63.4%", "down 63.4%"], ["→ %0,0", "→ 0.0%", "no change"]]);
  assert.deepEqual([1234.5, -1234.5, 0].map((v) => diffText(v, paraBicimi("TRY"), "en").replace(/\s/g, " ")), ["+1,235 ₺", "−1,234 ₺", "±0 ₺"]);
  assert.deepEqual([1234, -1234].map((v) => diffText(v, paraBicimi("KES"), "en").replace(/\s/g, " ")), ["+1,234 KES", "−1,234 KES"]);
  assert.deepEqual([1234.5, -1234.5].map((v) => diffText(v, paraBicimi("TRY")).replace(/\s/g, " ")), ["+1.235 ₺", "−1.234 ₺"]);
});
