/**
 * Sabit giderler ve yatırımların dili (docs/DIL.md): özet, liste, geçmiş, pencereler ve tutar kutuları kişinin dilinde.
 * Tutar, sıra, süzgeç, renk ve bağlantı iki dilde aynı; kayda giden değer dile bakmaz, kişinin yazdığı ad ve not çevrilmez.
 * Çalıştırma: npx tsx --test tests/dil-sabit-gider.test.ts
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type ComponentProps, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { giderMetin } from "../src/app/panel/giderler/gider-metin";
import { fixedSectionTotals } from "../src/app/panel/giderler/section-totals";
import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import { ParaKapsami } from "../src/components/panel/para-kapsami";
import { WITHHOLDING_OPTIONS } from "../src/lib/bordro/stopaj";
import { createModel, rentStopajOf, type FixedHistoryEntry } from "../src/lib/calc/engine";
import { pnlSabitMetin } from "../src/lib/calc/engine/pnl-motor-metin";
import { FIXED_PERIODS, FIXED_SECTIONS, FIXED_VAT_RATES, LANDLORD_TYPES } from "../src/lib/constants";
import type { Dil } from "../src/lib/dil";
import { ortakBicim } from "../src/lib/dil/ortak-bicim";
import { sayiMetin } from "../src/lib/dil/sayi-metin";
import { taslakSayisi } from "../src/lib/dil/taslak-sayi";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { investmentBranchLabel } from "../src/lib/investments";
import { yabanciKayitNotu } from "../src/lib/yabanci-rapor";
import { baslangicVeriKumesi } from "./fixtures/baslangic";
import { eksikDegerler } from "./helpers/dil-deger";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const DILLER: Dil[] = ["tr", "en"];
const turkce = (s: string) => turkceKalanlar(s, TURKCE_ASCII);
/** Türkçe yazılmış sayı: "1.234", "12,5", "%5" */
const trSayi = (s: string) => s.match(/(?<![\d.,])(?!0)\d{1,3}(?:\.\d{3})+(?![\d.])|(?<![\d.,])\d+,\d{1,2}(?!\d)|%\d/g) ?? [];
const temiz = (s: string, ad: string) => assert.deepEqual([turkce(s), trSayi(s)], [[], []], ad);

type Istemci = typeof import("../src/app/panel/giderler/expenses-client");
type Satir = import("../src/app/panel/giderler/expenses-client").FixedRow;
let c: Istemci;
const KAYITLAR: Record<string, unknown>[] = [];
before(async () => {
  const require = createRequire(import.meta.url);
  const yol = require.resolve("../src/server/actions/costs");
  const kaydet = async (yuk: Record<string, unknown>) => (KAYITLAR.push(yuk), { ok: true, data: { id: 1 } });
  const bos = async () => ({ ok: true, data: {} });
  require.cache[yol] = {
    id: yol, filename: yol, loaded: true,
    exports: { saveFixedExpense: kaydet, saveInvestment: kaydet, deleteFixedExpense: bos, deleteFixedExpenseVersion: bos, deleteInvestment: bos, endFixedExpense: bos },
  } as unknown as NodeJS.Module;
  c = await import("../src/app/panel/giderler/expenses-client");
});

const sayfa = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as NonNullable<ComponentProps<typeof AppRouterContext.Provider>["value"]>;
function ciz<P extends object>(dil: Dil, bilesen: FunctionComponent<P>, props: P, { adres = "", birim = "TRY" }: { adres?: string; birim?: string } = {}): string {
  const govde = createElement(ParaKapsami, { para: Object.assign(Promise.resolve({ birim }), { status: "fulfilled", value: { birim } }) } as never, createElement(bilesen, props));
  const dilli = createElement(DilSaglayici, { dil } as ComponentProps<typeof DilSaglayici>, govde);
  const yol = createElement(PathnameContext.Provider, { value: "/panel/giderler" }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(adres) }, dilli));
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
const duz = (html: string) => metni(html.replace(/<\/?(?:strong|span)[^>]*>/g, "")).replace(/\s+/g, " ");
const tutarlar = (html: string) => [...metni(html).matchAll(/[−-]?\d[\d.,]*\s(?:₺|KES)/g)].map((m) => m[0].replace(/[.,\s]/g, "")).sort();
const iskelet = (html: string) => [...html.matchAll(/ (?:class|href|style|value|disabled|aria-checked)="([^"]*)"/g)].map((m) => m[1]);

const AY = "2026-10";
const surum = (fromMonth: string | null, amount: number, versionId: number | null = null): FixedHistoryEntry => ({ fromMonth, versionId, period: "aylik", amount }) as FixedHistoryEntry;
const satir = (id: number, x: Partial<Satir>): Satir => {
  const amount = x.amount ?? 1_250.5;
  return {
    id, name: `Item ${id}`, section: "genel", note: null, period: "aylik", amount, vatRate: null, officialAmount: null, officialBasis: null, landlordType: null, taxWithholding: null, prorate: true,
    panelGroup: null, rentStopajItem: null, monthly: x.period === "gunluk" ? amount * 26 : amount, stopaj: 0, startMonth: null, endMonth: null, status: "active", inRangeNow: true, valueMonth: AY,
    history: [surum(null, amount)], deleteBlocker: null, branchId: null, branchName: null, ...x,
  };
};
const SATIRLAR: Satir[] = [
  satir(1, { name: "Kiralık yer", section: "kira", amount: 160_000, stopaj: 20_000, officialAmount: 100_000, officialBasis: "brut", landlordType: "sahis", history: [surum(null, 150_000), surum("2026-09", 160_000, 7), surum("2026-12", 175_000, 8)] }),
  satir(2, { section: "faturalar", period: "gunluk", amount: 330, note: "Sözleşme notu" }),
  satir(3, { section: "genel", period: "yillik", amount: 50, monthly: 50 / 12, endMonth: "2026-11" }),
  satir(4, { section: "personel", period: "haftalik", amount: 2_500, monthly: 2_500 * (52 / 12), status: "upcoming", inRangeNow: false, startMonth: "2026-12", valueMonth: "2026-12" }),
  satir(5, { status: "ended", inRangeNow: false, endMonth: "2026-08", valueMonth: "2026-08", deleteBlocker: "x" }),
];
/** Kişinin yazdığı adlar ve notlar: çevrilmez, metinde aranmaz */
const yazilan = (s: string) => s.replaceAll("Kiralık yer", "").replaceAll("Sözleşme notu", "");
const SUBELER = { options: [{ id: "a", name: "North" }, { id: "b", name: "South" }], fallback: "" };
const TEK = { options: [{ id: "a", name: "North" }], fallback: "a" };
const AYLAR = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const liste = (rows = SATIRLAR, ek = {}) => ({ rows, personnel: { total: 250_000, count: 6 }, acikGun: 26, currentMonth: AY, closed: ["2026-08", "2026-09"], months: AYLAR, branches: SUBELER, ...ek });
const noop = () => undefined;
const pencere = (row: Satir | null, ek = {}) => ({
  row, branches: SUBELER, defaultSection: "genel" as const, onClose: noop, onSaved: noop, onDelete: noop, onStop: noop, onResume: noop, onUnstop: noop, onUndo: noop, acikGun: 26, currentMonth: AY, closed: ["2026-08", "2026-09"], months: AYLAR, ...ek,
});

test("cümledeki her değer iki dilde de yazılır", () => assert.deepEqual(eksikDegerler(giderMetin), []));

test("anahtarların Türkçe adları sabitlerle aynı, İngilizcesi eksiksiz", () => {
  const [tr, en] = DILLER.map((d) => giderMetin(d));
  assert.deepEqual(FIXED_PERIODS.map((p) => [tr.donem[p.key], tr.donemIpucu[p.key]]), FIXED_PERIODS.map((p) => [p.label, p.hint]));
  assert.deepEqual(LANDLORD_TYPES.map((t) => [tr.evSahibi[t.value], tr.evSahibiIpucu[t.value]]), LANDLORD_TYPES.map((t) => [t.label, t.hint]));
  assert.deepEqual(WITHHOLDING_OPTIONS.map((o) => tr.stopajTuru[o.value]), WITHHOLDING_OPTIONS.map((o) => o.label));
  assert.deepEqual(FIXED_VAT_RATES.map((r) => tr.kdvOrani(Math.round(r.value * 100))), FIXED_VAT_RATES.map((r) => r.label));
  assert.deepEqual(FIXED_SECTIONS.map((s) => pnlSabitMetin("tr").bolum[s.key]), FIXED_SECTIONS.map((s) => s.label));
  assert.deepEqual(FIXED_SECTIONS.map((s) => tr.telefonBolumu[s.key]), FIXED_SECTIONS.map((s) => s.label));
  // Telefondaki süzgeç ve liste başlığı geniş ekrandaki süzgecin kısa adını yazar: uzun ad dar ekrana sığmaz
  assert.deepEqual(en.telefonBolumu, en.kisaBolum);
  assert.deepEqual(FIXED_VAT_RATES.map((r) => en.kdvOrani(Math.round(r.value * 100))), ["No VAT", "1%", "10%", "20%"]);
});

test("özet: tutarlar, renkler ve bağlantı iki dilde aynı; İngilizcede Türkçe sözcük ve sayı yok", () => {
  const model = createModel(baslangicVeriKumesi());
  const sections = fixedSectionTotals(model.fixedOwnInMonth(AY), model.settings, AY, model.personnel.total);
  const total = sections.reduce((a, x) => a + x.total, 0);
  const ortak = { total, acikGun: 26, sections, personnelCount: 6, breakEvenDaily: 41_250.4, monthlyExpenses: [{ name: "Ads", amount: 12_500, from: "2026-09" }, { name: "Repairs", amount: 900, from: "2026-09" }] };
  for (const ek of [{}, { shared: { branch: "North", amount: 7_500 } }, { shared: { branch: "North", amount: 0, hidden: true } }, { breakEvenDaily: null, monthlyExpenses: [], personnelCount: null }])
    for (const birim of ["TRY", "KES"]) {
      const [tr, en] = DILLER.map((d) => {
        const { monthLabel } = ortakBicim(d);
        return ciz(d, c.FixedSummary, { ...ortak, month: monthLabel(AY), breakEvenRef: monthLabel("2026-09"), breakEvenOnline: { month: monthLabel("2026-09"), amount: 3_100 }, next: { month: monthLabel("2026-11"), total: total + 15_000 }, ...ek }, { birim });
      });
      assert.deepEqual(tutarlar(en), tutarlar(tr));
      assert.deepEqual(iskelet(en), iskelet(tr));
      temiz(metni(en), JSON.stringify(ek));
    }
  const bilgi = (d: Dil) => duz(ciz(d, c.FixedSummary, { ...ortak, month: "", breakEvenRef: null, next: null, shared: { branch: "North", amount: 7_500 } }));
  assert.match(bilgi("tr"), /North seçili: işletme geneli kalemler \(7\.500 ₺, bilgi\) bu toplama ve başabaşa girmez; Tümü'de bir kez sayılır\./);
  assert.match(bilgi("tr"), /26 açık gün varsayımıyla · KDV hariç/);
  assert.match(bilgi("tr"), /Başabaşa ayrıca her ay girilen harcamalar girer: Ads 12\.500 ₺, Repairs 900 ₺ \( ?Aylık harcamalar ?\)\./);
  assert.match(bilgi("en"), /North is chosen: business-wide items \(7,500 ₺, for information\)/);
});

test("liste: satır, sıra, tutar ve düğmeler iki dilde aynı; yazılan ad ve not olduğu gibi", () => {
  for (const adres of ["", "sirala=-aylik", "sirala=ad", "bolum=kira", "bolum=personel", "ara=item", "ara=zzz"])
    for (const birim of ["TRY", "KES"]) {
      const [tr, en] = DILLER.map((d) => ciz(d, c.FixedExpensesClient, liste(SATIRLAR.map((r) => ({ ...r, branchName: giderMetin(d).isletmeGeneli })), birim === "KES" ? { personnel: null } : {}), { adres, birim }));
      assert.deepEqual(tutarlar(en), tutarlar(tr), adres);
      assert.deepEqual(iskelet(en).filter((x) => x !== q(adres)), iskelet(tr).filter((x) => x !== q(adres)), adres);
      temiz(yazilan(metni(en)), adres);
    }
  const en = ciz("en", c.FixedExpensesClient, liste());
  for (const x of ["Kiralık yer", "Sözleşme notu"]) assert.ok(en.includes(x), x);
  // Boş geçmiş ve tek kalem: sayılan ad tekil
  const tek = duz(ciz("en", c.FixedExpensesClient, liste([satir(1, {})], { personnel: null })));
  temiz(tek, "tek kalem");
  assert.doesNotMatch(tek, /(?<![\d.,])1 items\b/);
  assert.match(tek, /This month · 1 item\b/);
});
const q = (adres: string) => new URLSearchParams(adres).get("ara") ?? "\0";

test("arama dönemi ve personel satırını görünen adıyla bulur", () => {
  const ara = (d: Dil, soz: string) => duz(ciz(d, c.FixedExpensesClient, liste(), { adres: `ara=${encodeURIComponent(soz)}` })).replace(/(?:History|Geçmiş).*/, "");
  assert.match(ara("tr", "yıllık"), /Item 3/);
  assert.match(ara("en", "yearly"), /Item 3/);
  assert.doesNotMatch(ara("en", "yearly"), /Item 2/);
  for (const [d, soz, ad] of [["tr", "otomatik", "Personel (6 kişi, maaş + SGK)"], ["en", "automatic", "Staff (6 people, salary + SGK)"]] as const) assert.ok(ara(d, soz).includes(ad), d);
});

test("gider penceresi: her bölüm, dönem, ev sahibi ve stopaj seçiminde aynı seçenekler ve tutarlar", () => {
  const satirlar: (Satir | null)[] = [
    null,
    ...SATIRLAR,
    satir(6, { section: "kira", amount: 40_000, landlordType: "sirket", officialAmount: 25_000, officialBasis: "net" }),
    satir(7, { section: "kira", amount: 40_000, taxWithholding: "kira" }),
    satir(8, { taxWithholding: "yurt_disi_hizmet", prorate: false, endMonth: AY }),
    satir(9, { taxWithholding: "serbest_meslek", rentStopajItem: true, deleteBlocker: "y" }),
    satir(10, { section: "kira", amount: 40_000, officialAmount: 25_000, officialBasis: "net" }),
    satir(11, { section: "personel" }),
  ];
  for (const row of satirlar)
    for (const birim of ["TRY", "KES"]) {
      const [tr, en] = DILLER.map((d) => ciz(d, c.FixedDialog, pencere(row), { birim }));
      const kutusuz = (h: string) => iskelet(h).filter((x) => !/^\d[\d.,]*$/.test(x));
      assert.deepEqual(kutusuz(en), kutusuz(tr), String(row?.id));
      assert.deepEqual(tutarlar(en), tutarlar(tr), String(row?.id));
      temiz(yazilan(metni(en)), String(row?.id));
    }
  assert.match(duz(ciz("tr", c.FixedDialog, pencere(SATIRLAR[0]))), /Ev sahibi şahıs: KDV yok\. Nakit planı aylık 160\.000 ₺ öder\./);
  assert.match(duz(ciz("tr", c.FixedDialog, pencere(satirlar[7]!))), /Stopaj %20 ödemeden kesilir: nakit planı aylık 40\.000 ₺ öder\./);
});

test("yatırımlar: liste, boş liste ve pencere iki dilde aynı; ay kişinin dilinde, elle yazılmış dönem olduğu gibi", () => {
  const rows = [
    { id: 1, name: "Machine", amount: 125_000, date: "2026-07", note: "Note", branchId: null, branchName: "x" },
    { id: 2, name: "Sign", amount: 9_500.5, date: "summer", note: null, branchId: "a", branchName: null },
  ];
  for (const r of [rows, [], rows.slice(0, 1)])
    for (const shared of [null, { branch: "North", amount: 125_000, count: 1 }, { branch: "North", amount: 0, count: 0, hidden: true }])
      for (const birim of ["TRY", "KES"]) {
        const [tr, en] = DILLER.map((d) => ciz(d, c.InvestmentsClient, { rows: r, total: 134_500.5, shared, branches: SUBELER }, { birim }));
        assert.deepEqual([tutarlar(en), iskelet(en)], [tutarlar(tr), iskelet(tr)]);
        temiz(metni(en), "yatırımlar");
      }
  const [tr, en] = DILLER.map((d) => duz(ciz(d, c.InvestmentsClient, { rows, total: 1, branches: TEK })));
  assert.ok(tr.includes("Temmuz 2026") && tr.includes("summer"));
  assert.ok(en.includes("July 2026") && en.includes("summer"));
  for (const row of [null, ...rows]) temiz(metni(ciz("en", c.InvestmentDialog, { row, branches: SUBELER, onClose: noop, onSaved: noop, onDelete: noop })), "yatırım penceresi");
});

/** React öğe ağacında koşulu tutan ilk öğenin props'u */
function bul(el: unknown, ok: (props: Record<string, unknown>, type: unknown) => boolean): Record<string, unknown> | null {
  if (Array.isArray(el)) return el.reduce<Record<string, unknown> | null>((a, x) => a ?? bul(x, ok), null);
  if (!el || typeof el !== "object" || !("props" in el)) return null;
  const { props, type } = el as unknown as { props: Record<string, unknown>; type: unknown };
  if (ok(props, type)) return props;
  return Object.values(props).reduce<Record<string, unknown> | null>((a, x) => a ?? bul(x, ok), null);
}
/** Kutuya yazıp Kaydet'e basar: kutunun hatası ve eyleme giden yük (gitmediyse null) */
async function yaz<P extends object>(dil: Dil, bilesen: FunctionComponent<P>, props: P, yazilanlar: [string, string][]): Promise<{ hata: string | null; yuk: Record<string, unknown> | null; html: string }> {
  let adim = 0;
  let agac: unknown = null;
  function Oyna(p: P) {
    agac = (bilesen as (p: P) => unknown)(p);
    if (adim < yazilanlar.length) {
      const [son, deger] = yazilanlar[adim++];
      const kutu = bul(agac, (x) => typeof x.id === "string" && x.id.endsWith(son) && typeof x.onChange === "function");
      assert.ok(kutu, son);
      (kutu.onChange as (e: unknown) => void)({ target: { value: deger } });
    }
    return agac as ReturnType<FunctionComponent<P>>;
  }
  const html = ciz(dil, Oyna as FunctionComponent<P>, props);
  const once = KAYITLAR.length;
  const form = bul(agac, (p, t) => t === "form" && typeof p.onSubmit === "function");
  (form!.onSubmit as (e: unknown) => void)({ preventDefault: noop });
  await new Promise((r) => setImmediate(r));
  const hatali = bul(agac, (p) => typeof p.error === "string");
  return { hata: (hatali?.error as string) ?? null, yuk: KAYITLAR.length > once ? KAYITLAR.at(-1)! : null, html };
}

test("tutar kutuları: aynı tutar iki dilde aynı kaydı gönderir; iki türlü okunan yazım sorulur ve gönderilmez", async () => {
  const gider = { ...pencere(null), branches: TEK, defaultSection: "kira" as const };
  const yatirim = { row: null, branches: TEK, onClose: noop, onSaved: noop, onDelete: noop };
  const giderYaz = (d: Dil, tutar: string, resmi = "") => yaz(d, c.FixedDialog, gider, [["-n", "Rent"], ["-a", tutar], ["-of", resmi]]);
  const yatirimYaz = (d: Dil, tutar: string) => yaz(d, c.InvestmentDialog, yatirim, [["-n", "Machine"], ["-a", tutar]]);
  const [tr, en] = [await giderYaz("tr", "1.250,50", "100.000"), await giderYaz("en", "1,250.50", "100,000")];
  assert.equal(tr.yuk?.amount, 1_250.5);
  assert.equal(tr.yuk?.officialAmount, 100_000);
  assert.deepEqual(en.yuk, tr.yuk);
  assert.deepEqual((await yatirimYaz("en", "12,500")).yuk, (await yatirimYaz("tr", "12.500")).yuk);
  assert.equal(KAYITLAR.at(-1)?.amount, 12_500);
  // Noktayla yazana "nokta kullanın" denmez: bin iki yüz ellinin nasıl yazılacağı söylenir
  for (const [s, soz] of [["1.250", "binlik"], ["12,5", "belirsiz"]] as const) {
    for (const sonuc of [await giderYaz("en", s), await giderYaz("en", "5", s), await yatirimYaz("en", s)]) assert.deepEqual([sonuc.yuk, sonuc.hata], [null, sayiMetin("en")[soz]], s);
    assert.ok((await giderYaz("tr", s)).yuk && (await yatirimYaz("tr", s)).yuk, `Türkçede ${s} bugünkü gibi okunur`);
  }
  for (const d of DILLER) for (const s of ["abc", "-5"]) assert.deepEqual([(await giderYaz(d, s)).hata, (await yatirimYaz(d, s)).hata], [giderMetin(d).gecerliTutarOrGider, giderMetin(d).gecerliTutarOrYatirim], s);
});

test("resmî adlar İngilizce sayfada ilk geçişinde aslıyla: VAT (KDV), social security (SGK), withholding tax (stopaj), withholding return (Muhtasar)", () => {
  /** Görünen metinde İngilizce ad geçiyorsa ilki aslıyla yazılır, sonrakiler yalın */
  const ilkGecis = (html: string, ad: string, asil: string, not: string) => {
    const gorunen = duz(html.replace(/<option[\s\S]*?<\/option>/g, "").replace(/ (?:title|aria-label|placeholder)="[^"]*"/g, ""));
    const hepsi = [...gorunen.matchAll(new RegExp(`${ad}( \\(${asil}\\))?`, "gi"))].map((m) => !!m[1]);
    assert.deepEqual(hepsi, hepsi.map((_, i) => i === 0), `${not}: ${ad}`);
    return hepsi.length;
  };
  const en = giderMetin("en");
  assert.equal(ilkGecis(en.aciklama, "VAT", "KDV", "sayfanın açıklaması"), 1);
  const ozet = ciz("en", c.FixedSummary, { total: 1, month: "", acikGun: 26, sections: [{ key: "personel", total: 1 }] as never, personnelCount: 6, breakEvenDaily: null, breakEvenRef: null, next: null });
  assert.match(duz(ozet), /6 people, salary \+ social security \(SGK\)/);
  const stopajli = ciz("en", c.FixedExpensesClient, liste([SATIRLAR[0]], { personnel: null }));
  assert.match(stopajli, /withholding tax\n\(stopaj\)/);
  const kira = (x: Partial<Satir>) => satir(20, { section: "kira", amount: 40_000, ...x });
  const resmi = { officialAmount: 100_000, officialBasis: "brut" as const };
  let muhtasar = 0;
  for (const row of [kira({}), kira(resmi), kira({ landlordType: "sahis" }), kira({ landlordType: "sahis", ...resmi }), kira({ landlordType: "sirket" }), kira({ landlordType: "sirket", ...resmi }), satir(21, {}), satir(22, { taxWithholding: "serbest_meslek" }), satir(23, { taxWithholding: "serbest_meslek", vatRate: 0 }), kira({ taxWithholding: "kira" }), kira({ taxWithholding: "kira", vatRate: 0 })]) {
    const html = ciz("en", c.FixedDialog, pencere(row));
    const not = JSON.stringify([row.section, row.landlordType, row.officialAmount, row.taxWithholding]);
    assert.ok(ilkGecis(html, "withholding tax", "stopaj", not), not);
    muhtasar += ilkGecis(html, "withholding return", "Muhtasar", not);
  }
  assert.ok(muhtasar);
  for (const ipucu of [en.evSahibiAciklama, en.kesilenStopajIpucu]) assert.match(ipucu, /withholding return \(Muhtasar\)/);
});

test("stopaj satırı geniş tabloyu, durum hapı telefonda düğmeleri taşırmaz", () => {
  const [tr, en] = DILLER.map((d) => ciz(d, c.FixedExpensesClient, liste()));
  // Türkçesi tek satır; İngilizcesi iki satır, tabloda tutarın sütununu genişletmez
  assert.match(tr, /\+ stopaj 20\.000/);
  assert.match(en, /\+ withholding tax\n\(stopaj\) 20,000/);
  assert.equal(en.match(/whitespace-pre /g)?.length, 2);
  // Hap ile üç düğme yan yana sığmazsa düğmeler alt satıra iner
  assert.match(en, /<div class="[^"]*flex-wrap[^"]*"><span class="[^"]*">(?:<span[^>]*><\/span>)?Active/);
});

test("telefon listesinde bölüm başlığı İngilizcede kısa adıyla, kesilmez; tabloda ve ekran okuyucuda tam ad", () => {
  for (const d of DILLER) {
    const [tablo, telefon] = ciz(d, c.FixedExpensesClient, liste()).split('<div class="xl:hidden">');
    const basliklar = (html: string) => [...html.matchAll(/<span class="truncate [^"]*">([^<]*)<\/span>/g)].map((m) => m[1]);
    const [tam, kisa] = [pnlSabitMetin(d).bolum, giderMetin(d).telefonBolumu].map((ad) => FIXED_SECTIONS.map((s) => ad[s.key]));
    assert.deepEqual([basliklar(tablo), basliklar(telefon)], [tam, kisa], d);
    assert.deepEqual([...telefon.matchAll(/<section aria-label="([^"]*)"/g)].map((m) => m[1]), tam, d);
  }
});

test("gizlenen resmi kira kutusundaki okunamayan yazım kaydı sessizce engellemez, kayıtlı resmi kirayı da silmez", async () => {
  const yeni = { ...pencere(null), branches: TEK, defaultSection: "kira" as const };
  const kayitli = { ...pencere(satir(10, { section: "kira", amount: 40_000, officialAmount: 25_000, officialBasis: "net" })), branches: TEK };
  for (const [d, yazim] of [["en", "100.000"], ["en", "abc"], ["tr", "abc"], ["tr", "-5"]] as const) {
    const once: [string, string][] = [["-n", "Rent"], ["-a", "5"], ["-of", yazim]];
    // Kutu görünürken hata yazılır ve gönderilmez
    const acik = await yaz(d, c.FixedDialog, yeni, once);
    assert.ok(acik.hata && acik.yuk === null, `${d} ${yazim}`);
    // Şirkete kirada ve başka bölümde kutu yok: hatası da görünmez, Kaydet çalışır
    for (const son of [["-landlord", "sirket"], ["-s", "genel"]] as [string, string][]) {
      const { yuk } = await yaz(d, c.FixedDialog, yeni, [...once, son]);
      assert.deepEqual([yuk?.amount, yuk?.officialAmount], [5, null], `${d} ${yazim} ${son}`);
    }
    const sirket = await yaz(d, c.FixedDialog, kayitli, [["-of", yazim], ["-ob", "brut"], ["-landlord", "sirket"]]);
    assert.deepEqual([sirket.yuk?.officialAmount, sirket.yuk?.officialBasis], [25_000, "net"], `${d} ${yazim}: kayıtlı resmi kira kalır`);
  }
});

test("kayıtlı tutar kutuya kişinin yazımıyla gelir, dokunulmadan kaydedilince ve dil değişince aynı sayıdır", async () => {
  for (const amount of [0, 0.5, 28_500, 1_250.5, 999, 1_234_567.89]) {
    for (const d of DILLER) {
      const { yuk, html } = await yaz(d, c.FixedDialog, { ...pencere(satir(1, { amount })), branches: TEK }, []);
      assert.deepEqual([yuk?.amount, yuk?.effectiveFrom], [amount, AY], `${d} ${amount}`);
      assert.ok(html.includes(`value="${ortakBicim(d).num(amount, 2)}"`), `${d} ${amount}`);
    }
    for (const [a, b] of [["tr", "en"], ["en", "tr"]] as const) assert.equal(ortakBicim(b).tutarOku(taslakSayisi(ortakBicim(a).num(amount, 2), a, b)), amount);
  }
});

test("yabancı şubenin notu ve yatırımın şube etiketi: ekran kişinin dilinde, dil verilmezse Türkçe", () => {
  assert.equal(yabanciKayitNotu("giderler", "Kenya şubesinde", "KES").title, "Kenya şubesinde yalnız şubenin kendi sabit giderleri");
  assert.match(yabanciKayitNotu("giderler", "Kenya şubesinde", "KES").text, /^Tutarlar Kenya şilini ile, girildiği gibi\. Maaşlar \(Türkiye bordrosu\)/);
  const en = yabanciKayitNotu("giderler", "In the Kenya branch", "KES", "en");
  temiz(`${en.title} ${en.text}`, "not");
  assert.equal(investmentBranchLabel(null, "a", new Map(), true), "İşletme geneli");
  assert.equal(investmentBranchLabel(null, "a", new Map(), true, "Whole business"), "Whole business");
  // Dışa aktarılan dosya: Türkiye'nin kitabı hep Türkçe, yabancı şubeninki indirenin dilinde (tests/dil-magaza-kalan.test.ts)
  const dosya = yalinKaynak("src/app/api/export/route.ts");
  for (const s of dosya.match(/investmentBranchLabel\([^;\n]*/g) ?? []) assert.doesNotMatch(s, /dil|"en"|metin/i);
});

test("sayfa dili istekten okur ve sonucu saklamaz; kayda kişinin dili karışmaz", () => {
  const s = yalinKaynak("src/app/panel/giderler/page.tsx");
  assert.match(s, /<DilKoku>/);
  assert.match(s, /sayfaBasligi\(/);
  assert.doesNotMatch(s, /["']use cache|unstable_cache|cacheLife/);
  assert.doesNotMatch(yalinKaynak("src/server/actions/costs.ts"), /giderMetin\b/);
  assert.equal(rentStopajOf({ section: "kira", officialAmount: 100_000 } as never, AY), 20_000);
});
