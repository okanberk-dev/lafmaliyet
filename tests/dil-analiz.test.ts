/**
 * Analiz & senaryo'nun dili (docs/DIL.md): menü mühendisliği, matris, senaryo simülatörü ve kartların dökümü kişinin
 * dilinde. Rakam, sıra, sınıf, renk ve bağlantı iki dilde aynı; tutar kutuları kişinin yazımını okur. Aynı işlevlerin
 * Claude yanıtlarına giden yazısı Türkçe kalır.
 * Çalıştırma: npx tsx --test tests/dil-analiz.test.ts
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type ComponentProps, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AnalysisTabs, MenuEngineering, ScenarioSimulator, senaryoOku } from "../src/app/panel/analiz/analysis-client";
import { analizMetin } from "../src/app/panel/analiz/analiz-metin";
import { breakEvenGroups, breakEvenNeedGroups, profitGroups, scenarioBreakEvenItems, scenarioFixedItems, targetGroups } from "../src/app/panel/analiz/breakdowns";
import { cardSorts, flipSign, normalizeSign } from "../src/app/panel/analiz/logic";
import { grafikMetin } from "../src/components/charts-metin";
import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import { Figure } from "../src/components/ui/figure";
import type { BreakdownGroup, BreakdownRow } from "../src/lib/breakdown";
import { createModel } from "../src/lib/calc/engine";
import { applyScenario, MENU_CLASS_INFO, menuClassInfo, menuEngineering, scenarioBase, type ScenarioBase } from "../src/lib/calc/insights";
import { MANUAL_PNL_ROWS } from "../src/lib/constants";
import type { Dil } from "../src/lib/dil";
import { bicim } from "../src/lib/dil/bicim";
import { taslakSayisi } from "../src/lib/dil/taslak-sayi";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { kasaCumlede } from "../src/lib/asilpos/kasa-adi";
import { genelBakisDokumMetin } from "../src/lib/genel-bakis-dokum-metin";
import { genelBakisMetin } from "../src/lib/genel-bakis-metin";
import { menuSinifiMetin } from "../src/lib/menu-sinifi-metin";
import { baslangicVeriKumesi } from "./fixtures/baslangic";
import { eksikDegerler } from "./helpers/dil-deger";

const turkce = (s: string) => turkceKalanlar(s, TURKCE_ASCII);
/** Türkçe yazılmış sayı: "1.234", "12,5", "%5" */
const trSayi = (s: string) => s.match(/(?<![\d.,])(?!0)\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)|%\d/g) ?? [];
const DILLER: Dil[] = ["tr", "en"];

// Kişinin yazdığı adlar çevrilmez; İngilizce metinde aranmasın diye yansız
const veri = baslangicVeriKumesi();
const model = createModel({
  ...veri,
  currentMonth: "2026-10",
  products: veri.products.map((p) => ({ ...p, name: `Item ${p.id}` })),
  categories: veri.categories.map((c) => ({ ...c, name: `Group ${c.id}` })),
  fixedExpenses: veri.fixedExpenses.map((f) => ({ ...f, name: `Cost ${f.id}` })),
});
const ay = model.salesMonths.at(-1)!;
const acikGun = model.settings.acikGun;

const sayfa = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as NonNullable<ComponentProps<typeof AppRouterContext.Provider>["value"]>;
function ciz<P extends object>(dil: Dil, bilesen: FunctionComponent<P>, props: P, adres = ""): string {
  const govde = createElement(DilSaglayici, { dil } as ComponentProps<typeof DilSaglayici>, createElement(bilesen, props));
  const yol = createElement(PathnameContext.Provider, { value: "/panel/analiz" }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(adres) }, govde));
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: sayfa }, yol));
}
/** Çizilenin görünen metni, ipuçları ve ekran okuyucu adları */
const metni = (html: string) =>
  [...html.matchAll(/ (?:title|aria-label|placeholder|aria-valuetext)="([^"]*)"/g)]
    .map((m) => m[1])
    .concat(html.replace(/<[^>]+>/g, "\n"))
    .join("\n")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
/** Tutarlar ayraçsız ve çizim sırasıyla: iki dilde aynı olmalı */
const tutarlar = (html: string) => [...metni(html).matchAll(/[−-]?\d[\d.,]*\s₺/g)].map((m) => m[0].replace(/[.,\s]/g, ""));
/** Sınıflar ve bağlantılar: renk, düzen ve hedef dile bakmaz */
const iskelet = (html: string) => [...html.matchAll(/ (?:class|href|value|style)="([^"]*)"/g)].map((m) => m[1]).filter((v) => !/^[\d.,]+$/.test(v));

function menuProps(dil: Dil): ComponentProps<typeof MenuEngineering> {
  const me = menuEngineering(model, ay);
  return {
    month: ay,
    monthLabel: bicim(dil).monthLabel(ay),
    items: me.items.map((x) => ({ id: x.p.product.id, name: x.p.product.name, size: "M", categoryId: x.p.product.categoryId, category: x.p.category?.name ?? "", qty: x.qty, mix: x.mix, cm: x.cm, totalCm: x.totalCm, cls: x.cls, margin: x.p.margin, price: x.p.price, suggestedPrice: x.p.suggestedPrice })),
    popThreshold: me.popThreshold,
    avgCm: me.avgCm,
    noRecipe: [
      { id: 9001, name: "Item 9001", size: "M", categoryId: 1, qty: 1250 },
      { id: 9002, name: "Item 9002", size: "M", categoryId: 1, qty: 0 },
    ],
    classInfo: menuClassInfo(dil),
    categories: model.categories.map((c) => ({ id: c.id, name: c.name })),
  };
}
const simulatorProps = (dil: Dil, ek: Partial<ScenarioBase> = {}, kasa: ComponentProps<typeof ScenarioSimulator>["kasa"] = "Eski kasa"): ComponentProps<typeof ScenarioSimulator> => ({
  base: { ...scenarioBase(model, ay, dil), ...ek },
  acikGun,
  month: ay,
  monthLabel: bicim(dil).monthLabel(ay),
  fixedItems: scenarioFixedItems(model, ay, dil),
  breakEvenItems: scenarioBreakEvenItems(model, ay, dil),
  kasa,
});

test("cümledeki her değer iki dilde de yazılır", () => {
  for (const k of [analizMetin, grafikMetin, menuSinifiMetin]) assert.deepEqual(eksikDegerler(k), []);
});

test("menü mühendisliği: sınıf, sıra, renk, bağlantı ve tutarlar iki dilde aynı; İngilizcede Türkçe sözcük ve sayı yok", () => {
  for (const adres of ["", "grup=yildiz", "sirala=ad-artan", "ara=yok-boyle-urun", "kategori=1&zam=1"]) {
    const [tr, en] = DILLER.map((d) => ciz(d, MenuEngineering, menuProps(d), adres));
    assert.deepEqual(tutarlar(en), tutarlar(tr), adres);
    assert.deepEqual(iskelet(en), iskelet(tr), adres);
    assert.deepEqual([turkce(metni(en)), trSayi(metni(en))], [[], []], adres);
  }
  const en = metni(ciz("en", MenuEngineering, menuProps("en")));
  for (const s of ["Menu engineering", "Plough horse", "Popularity threshold", "1,250 pcs"]) assert.ok(en.includes(s), s);
  assert.match(en, /2 products with an empty recipe aren’t in the groups \(1 sold this month\)/);
  assert.match(metni(ciz("tr", MenuEngineering, menuProps("tr"))), /Popülerlik eşiği ≥ \n%\d/);
});

test("bir ürün, bir adet: İngilizcede sayılan ad tekil; çoğunda ve Türkçede bugünkü gibi", () => {
  const props = (dil: Dil, adet: number) => {
    const p = menuProps(dil);
    return { ...p, items: p.items.slice(0, adet).map((i) => ({ ...i, qty: 1 })), noRecipe: [{ id: 9001, name: "Item 9001", size: "M", categoryId: 1, qty: 1 }] };
  };
  const duz = (dil: Dil, adet: number) => metni(ciz(dil, MenuEngineering, props(dil, adet))).replace(/\s+/g, " ");
  const bir = duz("en", 1);
  assert.doesNotMatch(bir, /(?<![\d.,])1 (?:products|pcs)\b/);
  assert.match(bir, /(?<![\d.,])1 product\b/);
  assert.match(bir, /(?<![\d.,])1 pc · /);
  assert.match(duz("en", 2), /(?<![\d.,])2 products\b[\s\S]*(?<![\d.,])2 pcs · sales share/);
  assert.match(duz("tr", 1), /(?<![\d.,])1 ürün\b[\s\S]*(?<![\d.,])1 adet · /);
  // Matrisin ipucu ve Genel bakış'ın ürün satırları da aynı kuralla
  assert.deepEqual([grafikMetin("en").adetPay("1", "5%"), grafikMetin("en").adetPay("1,250", "5%"), grafikMetin("tr").adetPay("1", "%5")], ["1 pc (5%)", "1,250 pcs (5%)", "1 adet (%5)"]);
  for (const k of [genelBakisMetin, genelBakisDokumMetin]) assert.deepEqual([k("en").adet("1"), k("en").adet("12"), k("tr").adet("1")], ["1 pc", "12 pcs", "1 adet"]);
});

test("boş matris: kategori seçiliyken adı yazılır, bütün menüde ayrı cümle; Türkçesi bugünkü gibi", () => {
  const bos = (dil: Dil, adres = "") => metni(ciz(dil, MenuEngineering, { ...menuProps(dil), items: [] }, adres));
  assert.match(bos("en"), /No products with a recipe were sold this month\./);
  assert.doesNotMatch(bos("en"), /(?:from|in) Whole menu/);
  assert.match(bos("en", "kategori=1"), /No products from Group 1 were sold this month\./);
  assert.match(bos("tr"), /Bütün menü için bu ay satılan ürün yok\.[\s\S]*Bütün menü içinde aktif ürün yok[\s\S]*Başka bir kategori seçin ya da bütün menüye dönün\./);
  assert.match(bos("tr", "kategori=1"), /Group 1 için bu ay satılan ürün yok\./);
});

test("grup karosu: dar telefonda yalnız İngilizcenin sözü alt satıra iner, tutar bölünmez", () => {
  for (const d of DILLER) assert.match(ciz(d, MenuEngineering, menuProps(d)), /<span class="whitespace-nowrap max-sm:\[&amp;:lang\(en\)\]:whitespace-normal"><span class="whitespace-nowrap">[^]*?₺[^]*?<\/span> (?:brüt kâr|gross\u00a0profit)<\/span>/);
});

test("sıralama seçenekleri: değer ve sıra aynı", () => {
  assert.deepEqual(cardSorts("en").map((o) => o.value), cardSorts("tr").map((o) => o.value));
  assert.deepEqual(cardSorts("en").flatMap((o) => turkce(o.label)), []);
});

test("Claude'un yanıtındaki sınıf bilgisi Türkçe; ekranınki kişinin dilinde, rengi aynı", () => {
  assert.deepEqual(MENU_CLASS_INFO, menuClassInfo("tr"));
  assert.equal(MENU_CLASS_INFO.star.label, "Yıldız");
  assert.equal(menuClassInfo("en").star.label, "Star");
  for (const k of Object.keys(MENU_CLASS_INFO) as (keyof typeof MENU_CLASS_INFO)[]) assert.equal(menuClassInfo("en")[k].tone, MENU_CLASS_INFO[k].tone);
});

test("senaryonun çıkış noktası: rakamlar aynı, yalnız dönemin adı kişinin dilinde; dil verilmezse Türkçe", () => {
  for (const m of model.salesMonths) {
    const { listPeriod: lt, period: pt, ...tr } = scenarioBase(model, m);
    const { listPeriod: le, period: pe, ...en } = scenarioBase(model, m, "en");
    assert.deepEqual(en, tr, m);
    assert.deepEqual([le === null, pe === null], [lt === null, pt === null]);
    assert.deepEqual(turkce(`${le ?? ""} ${pe ?? ""}`), []);
  }
});

const satir = (r: BreakdownRow) => ({ key: r.key, amount: r.amount, href: r.href, tone: r.tone, alt: !!r.sub, yazili: r.display !== undefined });
const yapi = (gs: BreakdownGroup[]) => gs.map((g) => ({ key: g.key, baslik: !!g.label, not: !!g.note, ara: g.noSubtotal, rows: g.rows.map(satir) }));
const sozleri = (gs: BreakdownGroup[]) => gs.flatMap((g) => [g.label, g.note, g.display, ...g.rows.flatMap((r) => [r.label, r.sub, r.display])]).filter(Boolean).join("\n");

test("dökümler: satır, sıra, tutar, bağlantı ve ton iki dilde aynı; İngilizcede Türkçe yok", () => {
  assert.deepEqual(scenarioFixedItems(model, ay, "en").map(satir), scenarioFixedItems(model, ay).map(satir));
  assert.deepEqual(scenarioBreakEvenItems(model, ay, "en").map(satir), scenarioBreakEvenItems(model, ay).map(satir));
  const tam = scenarioBase(model, ay);
  // Online kârı olan, dönemi tam ay olmayan, zararda ve oranı eksi olan tabanlar da
  const tabanlar: Partial<ScenarioBase>[] = [{}, { online: 12_345, onlineCover: 9_876 }, { period: "x", listPeriod: "x", fixedShare: 0.5 }, { material: tam.net * 2, discountsNet: tam.net }];
  for (const taban of tabanlar)
    for (const extraFixed of [0, -30_000]) {
      const kur = (dil: Dil) => {
        const r = applyScenario({ ...scenarioBase(model, ay, dil), ...taban }, { priceChangePct: extraFixed ? 0.05 : 0, costChangePct: 0, volumeChangePct: 0, extraFixed }, acikGun);
        const o = { b: r.base, s: r.scenario, dirty: !!extraFixed, extraFixed };
        return [
          profitGroups({ ...o, fixedItems: scenarioFixedItems(model, ay, dil), month: ay }, dil),
          breakEvenGroups({ ...o, acikGun, breakEvenItems: scenarioBreakEvenItems(model, ay, dil) }, dil),
          targetGroups({ ...o, acikGun, target: 50_000, targetValid: !extraFixed }, dil),
          breakEvenNeedGroups(r.base, dil),
        ];
      };
      const [tr, en] = [kur("tr"), kur("en")];
      en.forEach((g, i) => {
        assert.deepEqual(yapi(g), yapi(tr[i]));
        assert.deepEqual([turkce(sozleri(g)), trSayi(sozleri(g))], [[], []]);
      });
    }
});

test("bu aya özel Gelir-gider satırının adı İngilizcede katalogdan, Türkçede motorun yazdığı gibi", () => {
  const m = createModel({ ...veri, currentMonth: "2026-10", pnlEntries: [...veri.pnlEntries, { month: ay, rowKey: "manual:sigorta", amount: 4_000, note: null }] });
  const bul = (dil?: Dil) => scenarioFixedItems(m, ay, dil).find((r) => r.key === "manual:sigorta");
  assert.equal(bul()?.label, "İŞYERİ SİGORTASI");
  assert.equal(bul("en")?.label, "Business insurance");
  assert.equal(bul("en")?.amount, bul()?.amount);
});

test("tutarı eşit sabit giderler iki dilde aynı sırada: sıra Türkçe ada göre, okunan ada göre değil", () => {
  const ayKalemleri = ["diger", "dogalgaz", "sigorta", "su", "harici"].map((k) => `manual:${k}`).filter((k) => MANUAL_PNL_ROWS.some((r) => r.key === k));
  assert.ok(ayKalemleri.length > 3, "aya özel satırlar motorda var");
  const m = createModel({ ...veri, currentMonth: "2026-10", pnlEntries: [...veri.pnlEntries.filter((e) => e.month !== ay), ...ayKalemleri.map((rowKey) => ({ month: ay, rowKey, amount: 5_000, note: null }))] });
  const sirasi = (dil?: Dil) => {
    const r = applyScenario(scenarioBase(m, ay, dil), { priceChangePct: 0, costChangePct: 0, volumeChangePct: 0, extraFixed: 0 }, acikGun);
    return profitGroups({ b: r.base, s: r.scenario, dirty: false, extraFixed: 0, fixedItems: scenarioFixedItems(m, ay, dil), month: ay }, dil).find((g) => g.key === "sabit")!.rows;
  };
  const [tr, en] = [sirasi("tr"), sirasi("en")];
  const esitler = tr.filter((r) => ayKalemleri.includes(r.key)).map((r) => r.label);
  assert.equal(esitler.length, ayKalemleri.length);
  assert.deepEqual(esitler, [...esitler].sort((a, b) => a.localeCompare(b, "tr")), "Türkçe sıra ada göre");
  assert.deepEqual(en.map((r) => r.key), tr.map((r) => r.key));
  assert.ok(tr.every((r) => !("sortLabel" in r)), "Türkçe satıra alan eklenmez");
});

test("senaryo simülatörü: tutarlar, sınıflar ve bağlantılar aynı; İngilizcede Türkçe sözcük ve sayı yok", () => {
  const online = { online: 12_345, onlineCover: 9_876 };
  for (const [ek, kasa] of [[{}, "Eski kasa"], [online, "Kasa"], [online, "AsilPOS"]] as const) {
    const [tr, en] = DILLER.map((d) => ciz(d, ScenarioSimulator, simulatorProps(d, ek, kasa)));
    assert.deepEqual(tutarlar(en).filter((t) => t !== "30000₺"), tutarlar(tr).filter((t) => t !== "30000₺"));
    assert.deepEqual(iskelet(en), iskelet(tr));
    assert.deepEqual([turkce(metni(en)), trSayi(metni(en))], [[], []], kasa);
  }
  const kutu = (d: Dil) => /id="sc-target"[^>]*value="([^"]*)"/.exec(ciz(d, ScenarioSimulator, simulatorProps(d)))?.[1];
  assert.deepEqual(DILLER.map(kutu), ["50.000", "50,000"]);
  for (const d of DILLER) assert.equal(senaryoOku(kutu(d)!, d), 50_000);
  assert.match(metni(ciz("en", ScenarioSimulator, simulatorProps("en", { listPeriod: "1–15 November", period: "1–15 November" }, "Kasa"))), /Starts from the mix of the till’s 1–15 November list/);
  assert.deepEqual(["Eski kasa", "Kasa", "AsilPOS"].map((k) => [kasaCumlede(k, "tr"), kasaCumlede(k, "en")]), [["eski kasa", "the old till"], ["Kasa", "the till"], ["AsilPOS", "AsilPOS"]]);
});

test("koyu temada küçülen kuruş kısmı yazımın dilinden: İngilizce \"12,500 ₺\"nin 500'ü ondalık değildir", () => {
  const kucuk = (d: Dil, s: string) => /text-ink-faint">([^<]*)</.exec(ciz(d, Figure, { children: s }))?.[1];
  assert.deepEqual([kucuk("tr", "11.516,77 ₺"), kucuk("tr", "%26,7"), kucuk("tr", "12.500 ₺")], [",77", ",7", undefined]);
  assert.deepEqual([kucuk("en", "11,516.77 ₺"), kucuk("en", "26.7%"), kucuk("en", "12,500 ₺")], [".77", ".7", undefined]);
});

test("sekmeler kişinin dilinde", () => {
  const ciz2 = (d: Dil) => metni(ciz(d, AnalysisTabs, { menu: null, scenario: null }));
  assert.match(ciz2("tr"), /Menü mühendisliği[\s\S]*Senaryo simülatörü/);
  assert.match(ciz2("en"), /Menu engineering[\s\S]*Scenario simulator/);
  assert.deepEqual(turkce(ciz2("en")), []);
});

test("tutar kutuları: kişinin yazımı okunur, iki türlü okunan yazım sorulur; dil değişince sayı değişmez", () => {
  const oku = (s: string, d: Dil) => senaryoOku(s, d);
  assert.deepEqual([oku("-30.000", "tr"), oku("12.500,50", "tr"), oku("", "tr"), oku("-", "tr"), oku("abc", "tr")], [-30_000, 12_500.5, 0, 0, null]);
  assert.deepEqual([oku("-30,000", "en"), oku("12,500.50", "en"), oku("", "en"), oku("-", "en"), oku("abc", "en")], [-30_000, 12_500.5, 0, 0, null]);
  for (const s of ["30.000", "-30.000", "1,5"]) assert.deepEqual(oku(s, "en"), { hata: "belirsiz" }, s);
  assert.equal(oku(taslakSayisi("-30.000", "tr", "en"), "en"), -30_000);
  assert.equal(oku(taslakSayisi("50,000", "en", "tr"), "tr"), 50_000);
  // ± düğmesi ve başa alınan eksi iki yazımda da aynı çalışır
  assert.equal(oku(flipSign("30,000"), "en"), -30_000);
  assert.equal(oku(flipSign("-30,000"), "en"), 30_000);
  assert.equal(oku(normalizeSign("5000-"), "en"), -5_000);
});
