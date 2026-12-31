/**
 * Gelir-gider'in dili (docs/DIL.md): tablo, ay görünümü, dökümler, hücre formu ve online satış kartı kişinin dilinde.
 * Rakam, sıra, bağlantı ve kaydın kararı iki dilde aynı; tutar kutusu kişinin yazımını okur. Motorun sözleri:
 * tests/dil-gelir-gider-motor.test.ts
 * Çalıştırma: npx tsx --test tests/dil-gelir-gider.test.ts
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type ComponentProps, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { pnlRowLabel, revenueBreakdown, yearBreakdowns } from "../src/app/panel/gelir-gider/breakdowns";
import { enterProblem, hucreSayisi, openDaysError, planCellEdit, planCellRestore, type CellEditInput } from "../src/app/panel/gelir-gider/cell-rules";
import { gelirGiderMetin } from "../src/app/panel/gelir-gider/gelir-gider-metin";
import { rowLink } from "../src/app/panel/gelir-gider/row-links";
import { gelirGiderTablo } from "../src/app/panel/gelir-gider/tablo-metin";
import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import { createModel, yearMonths } from "../src/lib/calc/engine";
import { pnlHucresi, pnlSatirAlti, pnlSatirIpucu } from "../src/lib/calc/engine/pnl-motor-ceviri";
import type { Dil } from "../src/lib/dil";
import { cozHata } from "../src/lib/dil/hata";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { fixedCellRefusal } from "../src/lib/fixed-expense-rules";
import { gelirGiderKural } from "../src/lib/gelir-gider-kural-metin";
import { siteHatasi, siteSatisHatasi, siteSatisHataKaydi } from "../src/lib/site-menu/site-hata-metin";
import { parseSiteSales } from "../src/lib/site-sales/schema";
import { kdvHaricNotu, yabanciKayitNotu } from "../src/lib/yabanci-rapor";
import { baslangicVeriKumesi } from "./fixtures/baslangic";
import { eksikDegerler } from "./helpers/dil-deger";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const turkce = (s: string) => turkceKalanlar(s, TURKCE_ASCII);

let MonthView: typeof import("../src/app/panel/gelir-gider/month-view").MonthView;
let PnlGrid: typeof import("../src/app/panel/gelir-gider/pnl-grid").PnlGrid;
let SiteSalesCard: typeof import("../src/app/panel/gelir-gider/site-sales-card").SiteSalesCard;
before(async () => {
  const require = createRequire(import.meta.url);
  for (const ad of ["pnl", "site-sales"]) {
    const yol = require.resolve(`../src/server/actions/${ad}`);
    require.cache[yol] = { id: yol, filename: yol, loaded: true, exports: { setMonthField() {}, setMonthNote() {}, setPnlCell() {}, refreshSiteSales() {} } } as unknown as NodeJS.Module;
  }
  ({ MonthView } = await import("../src/app/panel/gelir-gider/month-view"));
  ({ PnlGrid } = await import("../src/app/panel/gelir-gider/pnl-grid"));
  ({ SiteSalesCard } = await import("../src/app/panel/gelir-gider/site-sales-card"));
});

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} } as unknown as NonNullable<ComponentProps<typeof AppRouterContext.Provider>["value"]>;
function ciz<P extends object>(dil: Dil, bilesen: FunctionComponent<P>, props: P): string {
  const sayfa = createElement(DilSaglayici, { dil } as ComponentProps<typeof DilSaglayici>, createElement(bilesen, props));
  const adres = createElement(PathnameContext.Provider, { value: "/panel/gelir-gider" }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams() }, sayfa));
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, adres));
}
/** Çizilenin görünen metni, ipuçları ve ekran okuyucu adları; stiller ve adresler hariç */
const metni = (html: string) =>
  [...html.matchAll(/ (?:title|aria-label|placeholder)="([^"]*)"/g)]
    .map((m) => m[1])
    .concat(html.replace(/<[^>]+>/g, "\n"))
    .join("\n")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

test("cümledeki her değer iki dilde de yazılır", () => {
  assert.deepEqual(eksikDegerler(gelirGiderMetin), []);
  assert.deepEqual(eksikDegerler(gelirGiderTablo), []);
  assert.deepEqual(eksikDegerler(gelirGiderKural), []);
});

test("tutar kutusu: kişinin yazımı okunur, iki türlü okunan yazım sorulur; Türkçede kural eskisi gibi", () => {
  assert.equal(hucreSayisi("1.250,50", "tr").deger, 1250.5);
  assert.equal(hucreSayisi("1.250", "tr").deger, 1250);
  assert.equal(hucreSayisi("1,250.50", "en").deger, 1250.5);
  assert.equal(hucreSayisi("1,250", "en").deger, 1250);
  for (const s of ["1.250", "1,5"]) {
    const v = hucreSayisi(s, "en");
    assert.deepEqual([v.deger, v.belirsiz], [null, true], s);
    assert.deepEqual(turkce(v.hata!), []);
  }
  assert.deepEqual(hucreSayisi(" ", "en"), { deger: null, hata: null, belirsiz: false });
  assert.equal(enterProblem("abc"), "Geçerli bir sayı girin, ör. 1.250,50");
  assert.equal(enterProblem("abc", undefined, "en"), "Enter a valid number, e.g. 1,250.50");
  assert.equal(openDaysError("2026-11", 31), "En fazla 30 gün (Kasım 2026 30 gün çeker)");
  assert.equal(openDaysError("2026-11", 31, "en"), "30 days at most (November 2026 has 30 days)");
  assert.equal(openDaysError("2026-11", 30, "en"), null);
});

test("hücre sayfasının kararı dilden bağımsız: aynı sayı yazılınca eylem, tutar, not ve dondurma aynı; iletisi kişinin dilinde", () => {
  const temel: Omit<CellEditInput, "amountText"> = { field: "pnl", kind: "auto", overridden: false, value: 900, computed: 900, prevNote: null, noteText: "" };
  const yazimlar: [Partial<CellEditInput>, string, string][] = [
    [{}, "1.250,50", "1,250.50"],
    [{ noteText: "makine" }, "900", "900"],
    [{ noteText: "makine" }, "1250", "1250"],
    [{ overridden: true, prevNote: "x" }, "", ""],
    [{ kind: "manual" }, "", ""],
    [{ kind: "manual", value: null, computed: null, noteText: "x" }, "", ""],
    [{ field: "revenue", kind: "manual" }, "12.500", "12,500"],
    [{ field: "openDays", kind: "manual", value: 3 }, "26", "26"],
    [{ field: "revenue", kind: "auto", overridden: true }, "", ""],
    [{}, "900", "900"],
  ];
  for (const [x, tr, en] of yazimlar) {
    const a = planCellEdit({ ...temel, ...x, amountText: tr });
    const b = planCellEdit({ ...temel, ...x, amountText: en }, "en");
    const karar = (p: typeof a) => ({ ...p, message: undefined });
    assert.deepEqual(karar(a), karar(b), JSON.stringify(x));
    if ("message" in b) assert.deepEqual(turkce(b.message), [], b.message);
  }
  const geri = { field: "pnl", kind: "auto", overridden: true, value: 700, prevNote: null } as const;
  assert.deepEqual({ ...planCellRestore(geri), message: "" }, { ...planCellRestore(geri, "en"), message: "" });
  assert.equal(planCellRestore(geri, "en")!.message, "Cell restored");
});

test("satırın kaynağı: adres aynı, adı kişinin dilinde", () => {
  for (const k of ["purchase:Örnek", "commission:pos", "commission:Kart", "expense:3", "stock:closing", "stock:opening", "revenue", "personnel:salaries", "fixed:4", "profit"]) {
    const [a, b] = [rowLink(k, "2026-10", { value: 5 }), rowLink(k, "2026-10", { value: 5 }, "en")];
    assert.deepEqual([a?.href, a?.scope], [b?.href, b?.scope], k);
    if (b) assert.deepEqual(turkce(b.label), [], b.label);
  }
  assert.equal(rowLink("stock:closing", "2026-10", {}, "en")!.label, "Stock count · October 2026");
});

/** Sayfanın kurduğu tablo (page.tsx), kişinin yazdığı adlar olmadan */
function tablo(dil: Dil) {
  const veri = baslangicVeriKumesi();
  const model = createModel(veri);
  const aylar = yearMonths(2026);
  const calcs = aylar.map((m) => model.pnlMonth(m));
  const adlar = new Map(veri.fixedExpenses.map((f) => [`fixed:${f.id}`, `Item ${f.id}`]));
  // Tedarikçi, harcama ve komisyonu kesen: kişinin yazdığı adlar
  const yazilan = (key: string) => /^(?:purchase|expense|commission):/.test(key) && key !== "commission:pos";
  const satirlar = model.pnlRowDefs(aylar).map((def) => ({
    def: { ...def, label: yazilan(def.key) ? "Item" : pnlRowLabel(def, adlar, dil), hint: def.key.startsWith("fixed:") ? undefined : pnlSatirIpucu(def, dil), sub: yazilan(def.key) ? undefined : pnlSatirAlti(def.sub, dil) },
    cells: calcs.map((c) => pnlHucresi(model.pnlValue(c, def.key), dil)),
    total: null as number | null,
  }));
  const sections = [...new Set(satirlar.map((r) => r.def.section))].map((key) => ({ key, label: key === "mal" ? gelirGiderMetin(dil).malAlislari : "Section", rows: satirlar.filter((r) => r.def.section === key) }));
  return { model, aylar, calcs, sections };
}

test("dökümler: kalemler, tutarlar, sıra ve bağlantılar iki dilde aynı", () => {
  const { aylar } = tablo("tr");
  const sade = (g: { key: string; label?: string; rows: { key: string; amount: number; href?: string }[] }[]) => g.map((x) => [x.key, x.rows.map((r) => [r.key, r.amount, r.href])]);
  const [a, b] = (["tr", "en"] as const).map((dil) => {
    const t = tablo(dil);
    const sayilan = t.calcs.filter((c) => c.revenueNet !== null);
    return { ciro: revenueBreakdown(t.calcs, aylar, "admin", dil), ...yearBreakdowns(t.sections, sayilan, dil === "tr" ? "Eski kasa" : "Old till", dil) };
  });
  for (const k of ["ciro", "cogs", "expenses", "profit"] as const) {
    assert.deepEqual(sade(b[k]), sade(a[k]), k);
    assert.ok(b[k].flatMap((g) => g.rows).length > 0, k);
    assert.deepEqual(turkce(JSON.stringify(b[k].map((g) => [g.label, g.note, g.rows.map((r) => [r.label, r.sub, r.display])]))), [], k);
  }
});

test("tablo ve ay görünümü: aynı rakamlar, İngilizcede Türkçe kalmaz", () => {
  const [tr, en] = (["tr", "en"] as const).map((dil) => {
    const { aylar, sections } = tablo(dil);
    return metni(
      ciz(dil, PnlGrid, {
        year: 2026,
        months: aylar,
        activeMonths: aylar.slice(8, 10),
        sections: sections as never,
        openDays: aylar.map((_, i) => (i === 9 ? 16 : null)),
        openDaysKasa: aylar.map(() => null),
        openDaysManual: aylar.map((_, i) => (i === 9 ? 16 : null)),
        dims: aylar.map(() => 30),
        monthNotes: aylar.map((_, i) => (i === 9 ? "x" : null)),
        currentMonth: "2026-10",
        latestMonth: "2026-10",
        strip: aylar.map((key) => ({ key, tone: "good" as const, label: "x", short: "x" })),
        expectedDebts: { "2026-10": { total: 1250.5, href: "/panel/tedarikciler/x", name: "x" } },
        writeBranch: "tuzla",
        role: "admin",
      }),
    );
  });
  assert.deepEqual(turkce(en), []);
  assert.match(tr, /Açık gün sayısı/);
  assert.match(en, /Open days in the month/);
  assert.match(en, /October 2026/);
  assert.match(en, /1,250\.50\s₺/);
  const rakamlar = (s: string) => [...s.matchAll(/−?\d[\d.,]*\s₺/g)].map((m) => m[0].replace(/[.,\s]/g, "")).sort();
  // Örnek yazımları ("ör. 4.500 ₺") dışındaki bütün tutarlar
  assert.deepEqual(rakamlar(en), rakamlar(tr));
  assert.ok(rakamlar(en).length > 40);
});

test("online satış kartı: saklanan hata okuyanın dilinde, rakamlar aynı", () => {
  const hata = (json: unknown) => {
    try {
      parseSiteSales(json, { from: "2026-11-01", to: "2026-11-30" });
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error("hata beklenirdi");
  };
  const saklanan = [
    `2026-11: ${hata({})}`,
    `2026-10: ${hata({ version: 99 })}`,
    `2026-09: ${hata({ version: 1 })}`,
    "2026-08: Site 8 saniyede yanıt vermedi",
    "2026-07: Site yanıt vermedi (HTTP 502)",
    "2026-06: Site şubeye göre satış vermedi (laffogato.net güncel değil)",
    "2026-05: Site başka bir dönemin satışını gönderdi (2026-04-01 – 2026-04-30; sorulan 2026-05-01 – 2026-05-31)",
  ].join(" · ");
  assert.equal(siteSatisHatasi(saklanan, "tr"), saklanan);
  assert.equal(siteSatisHatasi(null, "en"), null);
  const en = siteSatisHatasi(saklanan, "en")!;
  assert.deepEqual(turkce(en), [], en);
  assert.match(en, /2026-07: The site didn’t answer \(HTTP 502\)/);

  const ay = {
    month: "2026-11", pulledAt: "2026-11-30T09:00:00Z", closed: false, cafe: 1000, shop: 200, karaoke: 300, total: 1500, cafeOrders: 1, shopOrders: 2, bookings: 3,
    gross: 1800, refunded: 50, net: 1750, vat: 250, discount: 10, delivery: 20, manualOrders: 1, manualNet: 40, counterOrders: 2, counterNet: 60, refundPending: 70, unmapped: 1,
  };
  const kart = (dil: Dil, switchDay: string | null) =>
    metni(
      ciz(dil, SiteSalesCard, {
        data: { configured: true, lastPullAt: ay.pulledAt, lastOkAt: ay.pulledAt, lastError: siteSatisHatasi(saklanan, dil), months: [ay], choices: ["2026-11", "2026-10"], refreshMonths: ["2026-11"], sitePanelUrl: "https://ornek.com/admin", kdvRate: 0.1, serviceKdvRate: 0.2, switchDay, current: "2026-11" },
      }),
    );
  for (const gecis of [null, "2026-11-10", "2026-01-01"]) assert.deepEqual(turkce(kart("en", gecis)), [], String(gecis));
  assert.match(kart("en", null), /not added: already on the old till/);
  assert.match(kart("en", "2026-11-10"), /not added: already on the till/);
  assert.match(kart("tr", null), /eski kasada olduğu için eklenmedi/);
  assert.match(kart("tr", "2026-11-10"), /kasada olduğu için eklenmedi/);
});

test("online satışın saklanan hatası sınırda yarım kalırsa İngilizce okuyana yarım Türkçe cümle çıkmaz", () => {
  const imza = "Site isteği reddetti (imza): iki projedeki KARAOKE_SYNC_SECRET aynı mı, sunucu saatleri doğru mu?";
  const aylar = ["2026-11", "2026-10", "2026-09"];
  const kayit = siteSatisHataKaydi(aylar.map((month) => ({ month, error: imza })))!;
  assert.equal(kayit.length, 300, "üç ayın cümlesi sınırı aşar");
  assert.equal(siteSatisHatasi(kayit, "tr"), kayit);
  assert.equal(siteSatisHatasi(kayit, "en"), aylar.map((a) => `${a}: ${siteHatasi(imza, "en")}`).join(" · "));
  assert.equal(siteSatisHataKaydi([]), null);
  // Sınır cümlenin, ayın ya da ayracın neresine düşerse düşsün
  const uzun = aylar.map((a) => `${a}: ${imza}`).join(" · ");
  const YETMEZ = "2026-08: Site 8 saniyede yanıt vermedi · ";
  for (const on of ["", YETMEZ, YETMEZ.repeat(2), YETMEZ.repeat(4), YETMEZ.repeat(5)])
    for (let kay = 0; kay < 45; kay++) {
      const metin = `${on}2026-07: Site yanıt vermedi (HTTP ${"5".repeat(3 + kay)}) · ${uzun}`.slice(0, 300);
      const en = siteSatisHatasi(metin, "en")!;
      assert.deepEqual(turkce(en), [], `${metin}\n→ ${en}`);
    }
});

test("Gelir-gider'in tutar ve ciro kuralı: reddin iletisi iki dilde", async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const { zAylikCiro, zHucreTutari } = await import("../src/server/actions/util");
  const ileti = (kural: typeof zAylikCiro, v: unknown) => kural.safeParse(v).error?.issues[0]?.message ?? null;
  for (const [kural, v, tr, en] of [
    [zAylikCiro, -500, "Tutar eksi olamaz", "The amount can’t be negative"],
    [zAylikCiro, Number.NaN, "Tutar girin", "Enter an amount"],
    [zHucreTutari, Number.NaN, "Tutar girin", "Enter an amount"],
    [zHucreTutari, Number.POSITIVE_INFINITY, "Tutar girin", "Enter an amount"],
  ] as const) {
    assert.equal(ileti(kural, v), tr);
    assert.equal(cozHata(tr, "en"), en);
  }
  assert.equal(zAylikCiro.parse(0), 0);
  assert.equal(zHucreTutari.parse(-500), -500, "elle yazılan tutar eksi olabilir");
  // Eylemin sayı kuralı iletisiz kalmaz: zod'un kendi İngilizce cümlesi ekrana çıkardı
  assert.doesNotMatch(yalinKaynak("src/server/actions/pnl.ts"), /z\.number\(\)\.finite\(\)/);
});

test("telefonun ay seçicisi: İngilizcede kısa ay ve kısa ek, Türkçede bugünkü", () => {
  const { aylar, sections } = tablo("en");
  const secenekler = (dil: Dil) =>
    [
      ...ciz(dil, MonthView, {
        months: aylar, month: "2026-10", onMonth: () => {}, activeMonths: aylar.slice(8, 10), sections: sections as never, shownSections: sections as never, showOpenDays: false,
        openDays: aylar.map(() => null), dims: aylar.map(() => 30), monthNotes: aylar.map(() => null), currentMonth: "2026-10", onMonthNote: () => {}, onSave: async () => null,
      }).matchAll(/<option[^>]*>(.*?)<\/option>/g),
    ].map((m) => m[1].replace(/<!-- -->/g, ""));
  assert.deepEqual(secenekler("tr").slice(7, 11), ["Ağustos 2026 · veri yok", "Eylül 2026", "Ekim 2026 · bu ay", "Kasım 2026 · veri yok"]);
  assert.deepEqual(secenekler("en").slice(7, 11), ["Aug 2026 · no data", "Sep 2026", "Oct 2026 · now", "Nov 2026 · no data"]);
});

test("reddedilen hücrenin iletisi iki dilde kayıtlı", () => {
  const silinmis = fixedCellRefusal({ key: "fixed:9", month: "2026-10", item: null, hasEntry: false, amount: 10 })!;
  assert.match(silinmis, /^Bu sabit gider silinmiş/);
  assert.deepEqual(turkce(cozHata(silinmis, "en")), []);
  const biten = fixedCellRefusal({ key: "fixed:9", month: "2026-10", item: { name: "Item", endMonth: "2026-08" }, hasEntry: false, amount: 10 })!;
  assert.match(biten, /^Item Ağustos 2026 sonunda bitti: Ekim 2026/);
  assert.match(cozHata(biten, "en"), /August 2026.*October 2026|October 2026.*August 2026/);
});

test("sayfa dili istekten okur, motor dilsiz kalır; sonuç dille saklanmaz", () => {
  const s = yalinKaynak("src/app/panel/gelir-gider/page.tsx");
  assert.match(s, /<DilKoku>/);
  assert.match(s, /sayfaBasligi\(/);
  assert.doesNotMatch(s, /["']use cache|unstable_cache|cacheLife/);
  for (const f of ["model.ts", "model-gelir-gider.ts", "model-gelir-gider-satirlari.ts", "model-tanimlari.ts", "sabit-giderler.ts"]) assert.doesNotMatch(yalinKaynak(`src/lib/calc/engine/${f}`), /pnlMotorMetin(?:\.en|\()/, `${f}: motor Türkçe yazar`);
  // İşlem geçmişi Türkçe
  const eylem = yalinKaynak("src/server/actions/site-sales.ts");
  assert.match(eylem, /logActivity\(me, "laffogato\.net online satışları çekildi", ok\.map\(\(m\) => monthLabel\(m\)\)/);
});

test("yabancı para birimli şubenin notları: Türkçesi bugünkü, İngilizcesi aynı para ve oranla", () => {
  for (const oran of [0.16, null])
    for (const iadeli of [false, true])
      for (const brut of [false, true]) {
        const tr = kdvHaricNotu("gelir-gider", "Kenya şubesinde", "KES", oran, iadeli, brut);
        assert.deepEqual(kdvHaricNotu("gelir-gider", "Kenya şubesinde", "KES", oran, iadeli, brut, "tr"), tr);
        assert.match(tr.text, /^Tutarlar Kenya şilini ile\. .* burada yok\.$/);
        const en = kdvHaricNotu("gelir-gider", "At the Kenya branch", "KES", oran, iadeli, brut, "en");
        assert.deepEqual(turkce(`${en.title} ${en.text}`), [], en.text);
        assert.match(en.text, /^Amounts are in Kenyan shillings?\. /);
        assert.equal(en.text.includes("16%"), oran !== null);
        assert.equal(/Refunds on receipts/.test(en.text), oran !== null && iadeli);
        assert.equal(/Gross margin uses/.test(en.text), oran !== null && brut);
      }
  const kayip = yabanciKayitNotu("kayip", "At the Kenya branch", "KES", "en");
  assert.deepEqual(turkce(`${kayip.title} ${kayip.text}`), []);
  assert.match(kayip.text, /in Kenyan shilling/);
});
