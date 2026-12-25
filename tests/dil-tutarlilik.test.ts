/**
 * Tutarlılık'ın dili (docs/DIL.md): kartların dökümleri, reçete ↔ fatura tablosu, bulgular ve "Alınan" kutusu kişinin
 * dilinde. Rakam, sıra, sınıf, renk ve bağlantı iki dilde aynı; indirilen dosyanın şube notu, işlem geçmişi ve kayıttaki not Türkçe.
 * Çalıştırma: npx tsx --test tests/dil-tutarlilik.test.ts
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type ComponentProps, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { alinanCevir, alinanHatasi, alinanOku, alinanYazisi } from "../src/app/panel/tutarlilik/alinan-kutusu";
import { branchPurchaseNote } from "../src/app/panel/tutarlilik/branch-note";
import { bolumKaydi, bolumYazisi, GENEL_BOLUM, yeniBulguBolumu } from "../src/app/panel/tutarlilik/bulgu-bolumu";
import { consistencyBreakdowns } from "../src/app/panel/tutarlilik/breakdowns";
import { ratioGuide, severityInfo } from "../src/app/panel/tutarlilik/severity";
import { tutarlilikMetin } from "../src/app/panel/tutarlilik/tutarlilik-metin";
import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import type { BreakdownGroup, BreakdownRow } from "../src/lib/breakdown";
import { viewChipText } from "../src/lib/branch-view";
import { createModel } from "../src/lib/calc/engine";
import { consistency } from "../src/lib/calc/insights";
import type { Dil } from "../src/lib/dil";
import { bicim } from "../src/lib/dil/bicim";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { MANAGED_QTY_NOTE, NO_PURCHASE_NOTE } from "../src/lib/purchase-notes";
import { tutarlilikHata } from "../src/lib/tutarlilik-hata-metin";
import { baslangicVeriKumesi } from "./fixtures/baslangic";
import { eksikDegerler } from "./helpers/dil-deger";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const turkce = (s: string) => turkceKalanlar(s, TURKCE_ASCII);
/** Türkçe yazılmış sayı: "1.234", "12,5", "%5"; üç ondalıklı birim maliyet ("0.125 ₺", "1.022 ₺/gr") İngilizcede de böyledir */
const trSayi = (s: string) => s.replace(/\d\.\d{3}\s₺/g, "").match(/(?<![\d.,])(?!0)\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)|%\d/g) ?? [];
const DILLER: Dil[] = ["tr", "en"];

type Istemci = typeof import("../src/app/panel/tutarlilik/consistency-client");
let c: Istemci;
before(async () => {
  const require = createRequire(import.meta.url);
  const yol = require.resolve("../src/server/actions/consistency");
  const bos = () => {};
  require.cache[yol] = { id: yol, filename: yol, loaded: true, exports: { deleteFinding: bos, saveFinding: bos, setFindingResolved: bos, setNoPurchase: bos, setPurchaseQty: bos } } as unknown as NodeJS.Module;
  c = await import("../src/app/panel/tutarlilik/consistency-client");
});

// Kişinin yazdığı adlar çevrilmez; İngilizce metinde aranmasın diye yansız
const AY = "2026-09";
const veri = baslangicVeriKumesi();
const birimden = (u: string, i: number) => veri.ingredients.filter((x) => x.unit === u)[i];
const sayilan = [veri.ingredients[0], birimden("gr", 1), birimden("ml", 1)];
const model = createModel({
  ...veri,
  currentMonth: "2026-10",
  ingredients: veri.ingredients.map((x) => ({ ...x, name: `Item ${x.id}` })),
  products: veri.products.map((x) => ({ ...x, name: `Product ${x.id}` })),
  stockCounts: sayilan.flatMap((x) => ["2026-08", AY].map((month, i) => ({ month, ingredientId: x.id, qty: i ? 12.5 : 10, factor: 1000 }))) as NonNullable<Parameters<typeof createModel>[0]["stockCounts"]>,
});
const hesap = consistency(model, AY);

const sayfa = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as NonNullable<ComponentProps<typeof AppRouterContext.Provider>["value"]>;
function ciz<P extends object>(dil: Dil, bilesen: FunctionComponent<P>, props: P, adres = ""): string {
  const govde = createElement(DilSaglayici, { dil } as ComponentProps<typeof DilSaglayici>, createElement(bilesen, props));
  const yol = createElement(PathnameContext.Provider, { value: "/panel/tutarlilik" }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(adres) }, govde));
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: sayfa }, yol));
}
/** Çizilenin görünen metni, ipuçları ve ekran okuyucu adları */
const metni = (html: string) =>
  [...html.matchAll(/ (?:title|aria-label|placeholder)="([^"]*)"/g)]
    .map((m) => m[1])
    .concat(html.replace(/<[^>]+>/g, "\n"))
    .join("\n")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
/** Tutarlar ayraçsız ve çizim sırasıyla: iki dilde aynı olmalı */
const tutarlar = (html: string) => [...metni(html).matchAll(/[−-]?\d[\d.,]*\s₺/g)].map((m) => m[0].replace(/[.,\s]/g, ""));
/** Sınıflar ve bağlantılar: renk, düzen ve hedef dile bakmaz (kutunun kendi sayısı hariç) */
const iskelet = (html: string) => [...html.matchAll(/ (?:class|href|style)="([^"]*)"/g)].map((m) => m[1]);

type TabloProps = ComponentProps<Istemci["ConsistencyTable"]>;
/** Satırlar motorun hesabından; onay bekleyen, reddedilen, notlu ve online kullanımı olan satırlar da var */
function tablo(dil: Dil, ek: Partial<TabloProps> = {}): TabloProps {
  return {
    month: AY,
    monthLabel: bicim(dil).monthLabel(AY),
    rows: hesap.rows.map((x, i) => {
      const held = i % 7 === 1 ? { invoices: (i % 3) + 1 } : null;
      const rejected = !held && i % 11 === 2 ? { invoices: 1 } : null;
      return {
        ingredientId: x.ingredient.id, name: x.ingredient.name, unit: x.ingredient.unit, unitCost: x.unitCost, usage: x.usage, onlineUsage: i % 4 ? 0 : x.usage / 3, purchased: x.purchased, held, rejected,
        linked: i % 2 === 0, ratio: x.ratio, diffAmount: x.diffAmount, opening: x.opening, closing: x.closing, actualUsage: x.actualUsage, variance: x.variance, varianceAmount: x.varianceAmount, stockDrop: x.stockDrop,
        stock: held ? "held" : rejected ? "rejected" : x.stock, inRecipe: x.inRecipe, note: [MANAGED_QTY_NOTE, NO_PURCHASE_NOTE, null][i % 3], recorded: i % 6 ? 0 : 1_250.5, unexplainedAmount: x.unexplainedAmount,
      } as TabloProps["rows"][number];
    }),
    totalDiff: hesap.totalDiff,
    totalVariance: hesap.totalVariance,
    hasStock: hesap.hasCounts,
    hasComparison: hesap.hasStockComparison,
    fire: 0.05,
    salesSource: { kind: "asilpos", missing: "" },
    ...ek,
  } as TabloProps;
}

test("cümledeki her değer iki dilde de yazılır", () => {
  for (const k of [tutarlilikMetin, tutarlilikHata]) assert.deepEqual(eksikDegerler(k), []);
});

test("tablo: satır, sıra, renk, bağlantı ve tutarlar iki dilde aynı; İngilizcede Türkçe sözcük ve sayı yok", () => {
  assert.ok(hesap.hasStockComparison && hesap.rows.length > 20, "örnek veri dolu");
  for (const adres of ["", "tum=1", "eksik=1", "fark=buyuk&sirala=ad-asc", "ara=zzz", "sirala=sapma-desc&tum=1"])
    for (const ek of [{}, { readOnly: "Reason", kasa: "AsilPOS" as const, onayAcik: false }, { kasa: "Kasa" as const }]) {
      const [tr, en] = DILLER.map((d) => ciz(d, c.ConsistencyTable, tablo(d, ek), adres));
      assert.deepEqual(tutarlar(en), tutarlar(tr), adres);
      assert.deepEqual(iskelet(en), iskelet(tr), adres);
      assert.deepEqual([turkce(metni(en)), trSayi(metni(en))], [[], []], adres);
    }
  // Kayıttaki işaret notu okuyanın dilinde görünür, kaydın kendisi değişmez
  const html = metni(ciz("en", c.ConsistencyTable, tablo("en"), "tum=1"));
  assert.ok(html.includes(tutarlilikMetin("en").alimYokNotu) && !html.includes(NO_PURCHASE_NOTE));
  assert.deepEqual([tutarlilikMetin("tr").parasutNotu, tutarlilikMetin("tr").alimYokNotu], [MANAGED_QTY_NOTE, NO_PURCHASE_NOTE]);
});

test("boş tablo ve bulgular iki dilde; bulgunun metni yazıldığı gibi, günü İstanbul'da", () => {
  const bos = ciz("en", c.ConsistencyTable, tablo("en", { rows: [] }));
  assert.deepEqual(turkce(metni(bos)), []);
  const items = [
    { id: 1, section: "Invoices", title: "First finding", detail: null, resolved: false, createdAt: "2026-10-05T22:30:00.000Z" },
    { id: 2, section: "Stock", title: "Second finding", detail: "Detail", resolved: true, createdAt: "2026-10-05T10:00:00.000Z" },
  ];
  for (const adres of ["", "durum=tumu", "durum=cozulen"])
    for (const liste of [items, []]) {
      const [tr, en] = DILLER.map((d) => ciz(d, c.Findings, { items: liste, scopeBadge: null }, adres));
      assert.deepEqual(iskelet(en), iskelet(tr), adres);
      assert.deepEqual([turkce(metni(en)), trSayi(metni(en))], [[], []], adres);
    }
  for (const d of DILLER) assert.ok(metni(ciz(d, c.Findings, { items, scopeBadge: null })).includes("06.10.2026"), d);
});

test("bir malzeme, bir bulgu: İngilizcede sayılan ad tekil; Türkçede bugünkü gibi", () => {
  const duz = (html: string) => metni(html).replace(/\s+/g, " ");
  const malzeme = (dil: Dil, n: number) => duz(ciz(dil, c.ConsistencyTable, tablo(dil, { rows: tablo(dil).rows.slice(0, n) }), "tum=1"));
  const bulgu = (dil: Dil, n: number) =>
    duz(ciz(dil, c.Findings, { items: [1, 2].slice(0, n).map((id) => ({ id, section: "Stock", title: `Finding ${id}`, detail: null, resolved: false, createdAt: "2026-10-05T10:00:00.000Z" })), scopeBadge: null }));
  assert.doesNotMatch(malzeme("en", 1), /(?<![\d.,])1 ingredients\b/);
  // Süzgeç satırı ve sayfalama
  assert.match(malzeme("en", 1), /Clear 1 ingredient\b[\s\S]*Page 1 \/ 1 · 1 ingredient\b/);
  assert.match(malzeme("tr", 1), /Temizle 1 malzeme(?!\p{L})[\s\S]*· 1 malzeme(?!\p{L})/u);
  assert.match(malzeme("en", 2), /(?<![\d.,])2 ingredients\b/);
  assert.match(bulgu("en", 1), /(?<![\d.,])1 finding\b/);
  assert.match(bulgu("en", 2), /(?<![\d.,])2 findings\b/);
  assert.match(bulgu("tr", 1), /(?<![\d.,])1 bulgu(?!\p{L})/u);
});

test("yeni bulgunun hazır bölümü iki dilde aynı kaydedilir, ekranda okuyanın dilinde görünür", () => {
  const [tr, en] = DILLER.map((d) => tutarlilikMetin(d));
  assert.equal(yeniBulguBolumu(undefined, []), "Genel");
  assert.deepEqual([yeniBulguBolumu(undefined, ["Stock", "Invoices"]), yeniBulguBolumu("Invoices", ["Stock", "Invoices"])], ["Stock", "Invoices"]);
  // Dokunulmayan hazır bölüm de, ekrandaki adıyla yeniden yazılan da aynı kayda gider
  for (const soz of [tr, en]) assert.equal(bolumKaydi(` ${bolumYazisi(GENEL_BOLUM, soz)} `, soz), "Genel");
  assert.deepEqual([bolumYazisi(GENEL_BOLUM, tr), bolumYazisi(GENEL_BOLUM, en)], ["Genel", "General"]);
  // Kişinin yazdığı bölüm adı olduğu gibi
  for (const soz of [tr, en]) for (const ad of ["Genel kontrol", "Stock"]) assert.deepEqual([bolumYazisi(ad, soz), bolumKaydi(ad, soz)], [ad, ad]);
  const ekran = metni(ciz("en", c.Findings, { items: [{ id: 1, section: GENEL_BOLUM, title: "First", detail: null, resolved: false, createdAt: "2026-10-05T10:00:00.000Z" }], scopeBadge: null }));
  assert.ok(ekran.includes("General") && !ekran.includes("Genel"));
  // Pencere kaydı bu kuraldan kurar, katalogdaki adı doğrudan göndermez
  const kaynak = yalinKaynak("src/app/panel/tutarlilik/consistency-client.tsx");
  assert.doesNotMatch(kaynak, /soz\.genelBolum/);
  assert.match(kaynak, /const section = yazilanBolum === null \? kayitliBolum : bolumKaydi\(yazilanBolum, soz\)/);
});

test("önem çubuğu ve sayaç: oranlar, renkler ve rakam aynı", () => {
  for (const p of [{ big: 1, diff: 2, ok: 3 }, { big: 0, diff: 0, ok: 0 }]) {
    const [tr, en] = DILLER.map((d) => ciz(d, c.SeverityBar, p));
    assert.deepEqual(iskelet(en), iskelet(tr));
    assert.deepEqual(turkce(metni(en)), []);
  }
  assert.match(metni(ciz("tr", c.CountUp, { value: 12_345, kind: "num" as const })), /12\.345/);
  assert.match(metni(ciz("en", c.CountUp, { value: 12_345, kind: "num" as const })), /12,345/);
  const [tr, en] = [severityInfo("tr"), severityInfo("en")];
  for (const k of Object.keys(tr) as (keyof typeof tr)[]) assert.deepEqual([en[k].tone, en[k].bar], [tr[k].tone, tr[k].bar]);
  assert.deepEqual(turkce([...Object.values(en).flatMap((x) => [x.label, x.range, x.hint]), ...Object.values(ratioGuide("en"))].join("\n")), []);
});

const satir = (r: BreakdownRow) => ({ key: r.key, amount: r.amount, href: r.href, tone: r.tone, alt: !!r.sub, yazili: r.display !== undefined });
const yapi = (gs: BreakdownGroup[]) => gs.map((g) => ({ key: g.key, baslik: !!g.label, not: !!g.note, ayri: g.apart, ara: g.noSubtotal, rows: g.rows.map(satir) }));
const sozleri = (gs: BreakdownGroup[]) => gs.flatMap((g) => [g.label, g.note, g.display, ...g.rows.flatMap((r) => [r.label, r.sub, r.display])]).filter(Boolean).join("\n");

test("kartların dökümü: satır, sıra, tutar, bağlantı ve ton aynı; İngilizcede Türkçe yok; dil verilmezse Türkçe", () => {
  for (const ay of [...model.salesMonths, "2027-01"]) {
    const h = consistency(model, ay);
    const [tr, en] = DILLER.map((d) => consistencyBreakdowns(h, ay, d));
    assert.deepEqual(consistencyBreakdowns(h, ay), tr);
    for (const k of Object.keys(tr) as (keyof typeof tr)[]) {
      assert.deepEqual(yapi(en[k]), yapi(tr[k]), `${ay} ${k}`);
      assert.deepEqual([turkce(sozleri(en[k])), trSayi(sozleri(en[k]))], [[], []], `${ay} ${k}`);
    }
  }
});

test("şube notu: sayfa kişinin dilinde; indirilen dosya dil vermez, notu Türkçe kalır", () => {
  assert.equal(branchPurchaseNote({ invoices: 1_200, manual: 2 }), branchPurchaseNote({ invoices: 1_200, manual: 2 }, "tr"));
  assert.match(branchPurchaseNote({ invoices: 1_200, manual: 2 }), /1\.200 .*fatura.*2 elle alım/);
  for (const o of [{ invoices: 1_200, manual: 2 }, { invoices: 1, manual: 0 }, { invoices: 0, manual: 1 }, { invoices: 0, manual: 0 }]) {
    const en = branchPurchaseNote(o, "en");
    assert.deepEqual([turkce(en), trSayi(en)], [[], []], en);
  }
  const cagrilar = yalinKaynak("src/app/api/export/route.ts").match(/branchPurchaseNote\([^;\n]*/g) ?? [];
  assert.ok(cagrilar.length > 0);
  for (const s of cagrilar) assert.doesNotMatch(s, /dil|"en"/);
});

test("şube görünümü çipinin bulgu notu ekranın dilinde", () => {
  const not = (dil?: Dil) => viewChipText("tutarlilik", "sube", "Branch", dil).firmOnly ?? "";
  assert.equal(not(), "Bulgular firmanın (şube sütunu yok): şube görünümünde yalnız sayısı, liste Tümü'de");
  assert.match(not("en"), /Findings belong to the company/);
  assert.deepEqual(turkce(not("en")), []);
});

test("Alınan kutusu: kişinin yazımı okunur, iki türlü okunan yazım kaydedilmez; dil değişince miktar değişmez", () => {
  const gecersiz = "x";
  assert.deepEqual([alinanYazisi(2_000, "gr", "tr"), alinanYazisi(0.125, "adet", "tr"), alinanYazisi(null, "gr", "en")], ["2.000", "0,125", ""]);
  for (const d of DILLER) for (const v of [0, 0.125, 12.5, 2_000, 1_234_567.891]) assert.equal(alinanOku(alinanYazisi(v, "gr", d), "gr", d), v, `${d} ${v}`);
  assert.deepEqual([alinanOku("2.000", "gr", "tr"), alinanOku("12,5", "gr", "tr"), alinanOku("-3", "gr", "tr"), alinanOku("abc", "gr", "tr")], [2_000, 12.5, null, null]);
  assert.deepEqual([alinanOku("2,000", "gr", "en"), alinanOku("12.5", "gr", "en"), alinanOku("-3", "gr", "en"), alinanOku("abc", "gr", "en")], [2_000, 12.5, null, null]);
  for (const s of ["2.000", "12,5"]) {
    assert.equal(alinanOku(s, "gr", "en"), null, s);
    const ileti = alinanHatasi(s, "gr", "en", gecersiz);
    assert.ok(ileti && ileti !== gecersiz, s);
    assert.deepEqual(turkce(ileti), []);
  }
  for (const d of DILLER) assert.deepEqual([alinanHatasi("", "gr", d, gecersiz), alinanHatasi("5", "gr", d, gecersiz), alinanHatasi("abc", "gr", d, gecersiz), alinanHatasi("-3", "gr", d, gecersiz)], [null, null, gecersiz, gecersiz]);
  // Dokunulmamış ve yarım kalmış kutu, iki yönde
  for (const [a, b] of [["tr", "en"], ["en", "tr"]] as const) {
    assert.equal(alinanCevir(alinanYazisi(1_234.5, "gr", a), 1_234.5, "gr", a, b), alinanYazisi(1_234.5, "gr", b));
    assert.equal(alinanOku(alinanCevir(alinanYazisi(12.5, "ml", a), 1_234.5, "ml", a, b), "ml", b), 12.5);
    assert.equal(alinanCevir("", 5, "gr", a, b), "");
  }
});

test("işlem geçmişi Türkçe; sayfa dili istekten okur ve sonucu saklamaz", () => {
  const eylem = yalinKaynak("src/server/actions/consistency.ts");
  assert.doesNotMatch(eylem, /istekDili|tutarlilikMetin/, "kayda kişinin dili karışmaz");
  const s = yalinKaynak("src/app/panel/tutarlilik/page.tsx");
  assert.match(s, /<DilKoku>/);
  assert.match(s, /sayfaBasligi\(/);
  assert.doesNotMatch(s, /["']use cache|unstable_cache|cacheLife/);
});
