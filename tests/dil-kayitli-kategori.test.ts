/**
 * Panelin kendi açtığı harcama kategorilerinin adı okuyanın dilinde (docs/DIL.md › Saklanan metin). Kayıttaki ad ve ada bakan
 * karşılaştırmalar değişmez; kişinin değiştirdiği ya da kendi açtığı ad yazıldığı gibi görünür.
 * Çalıştırma: npx tsx --test tests/dil-kayitli-kategori.test.ts
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { expenseBreakdowns } from "../src/app/panel/harcamalar/summary";
import { companyCardSection } from "../src/lib/asilpos/gun-ayrinti";
import { ladminOuts } from "../src/lib/cash-ladmin";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { pnlRowLabel } from "../src/app/panel/gelir-gider/breakdowns";
import type { CategoryRow } from "../src/app/panel/harcamalar/monthly-expenses";
import type { Dil } from "../src/lib/dil";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";
import { kayitliKategori, saklananKategori } from "../src/lib/harcama-kayit-metin";
import { istemciKancalari } from "./helpers/sunucu-cizimi";

const require = createRequire(import.meta.url);
const oku = (yol: string) => readFileSync(new URL(`../${yol}`, import.meta.url), "utf8");

/** Geçişlerin yazdığı adlar, dosyalardan okunur: yeni bir geçiş ad eklerse sözlük eksik kalmaz */
const YAZILAN = [
  ...[...oku("drizzle/0011_aylik_harcamalar.sql").matchAll(/\('([^']+)', '(?:mal|genel)'/g)].map((m) => m[1]),
  ...[...oku("drizzle/0090_temizlik_sarf.sql").matchAll(/SELECT '([^']+)', 'genel'/g)].map((m) => m[1]),
];
const INGILIZCE = YAZILAN.map((ad) => kayitliKategori(ad, "en"));
const turkce = (s: string) => turkceKalanlar(s, TURKCE_ASCII);
const DILLER: Dil[] = ["tr", "en"];

test("geçişlerin yazdığı dört ad İngilizcede okunur, Türkçede olduğu gibi", () => {
  assert.equal(YAZILAN.length, 4, YAZILAN.join(" | "));
  for (const [i, ad] of YAZILAN.entries()) {
    assert.equal(kayitliKategori(ad), ad);
    assert.equal(kayitliKategori(ad, "tr"), ad);
    assert.notEqual(INGILIZCE[i], ad);
    assert.deepEqual(turkce(INGILIZCE[i]), [], INGILIZCE[i]);
  }
  assert.equal(new Set(INGILIZCE).size, YAZILAN.length, "iki kategori aynı adla görünmez");
});

test("kişinin açtığı ya da değiştirdiği ad yazıldığı gibi", () => {
  for (const ad of ["Influencer", "Kargo", `${YAZILAN[0]} (depo)`, YAZILAN[0].toLocaleLowerCase("tr-TR"), INGILIZCE[1], ""]) assert.equal(kayitliKategori(ad, "en"), ad);
});

test("kategori penceresi: adı değiştirilmeden kaydedilen kategori kayıttaki adını korur", () => {
  for (const [i, ad] of YAZILAN.entries()) {
    assert.equal(saklananKategori(INGILIZCE[i], ad, "en"), ad);
    assert.equal(saklananKategori(` ${INGILIZCE[i]} `, ad, "en"), ad);
    assert.equal(saklananKategori(`${INGILIZCE[i]} (shop)`, ad, "en"), `${INGILIZCE[i]} (shop)`, "değiştirilen ad yazıldığı gibi");
    assert.equal(saklananKategori(ad, ad, "tr"), ad);
  }
  assert.equal(saklananKategori(INGILIZCE[0], "Kargo", "en"), INGILIZCE[0], "başka kategoriye verilen ad çevrilmez");
  assert.equal(saklananKategori(INGILIZCE[0], undefined, "en"), INGILIZCE[0], "yeni kategori yazıldığı gibi");
});

test("Gelir-gider'in satırları: motorun büyük harfli adından okunur, başka ad cümle düzeninde kalır", () => {
  const satir = (ad: string, dil: Dil) => pnlRowLabel({ key: "expense:7", label: ad.toLocaleUpperCase("tr-TR") }, new Map(), dil);
  for (const [i, ad] of YAZILAN.entries()) {
    assert.equal(satir(ad, "en"), INGILIZCE[i]);
    assert.equal(satir(ad, "tr"), ad);
  }
  for (const dil of DILLER) assert.equal(satir("Raf boyası", dil), "Raf boyası");
});

const kategori = (id: number, name: string): CategoryRow => ({
  id, name, section: "genel", panelGroup: "diger", invoiceCategory: null, monthly: true, active: true, expected: true,
  entryCount: 1, monthEntries: 0, monthInvoices: 0, monthTotal: 0, prevTotal: 0, sharedTotal: 0,
});
const KATEGORILER = [...YAZILAN, "Raf boyası"].map((ad, i) => kategori(i + 1, ad));

test("Aylık harcamalar'ın dökümü: adlar okuyanın dilinde", () => {
  const adlar = (dil: Dil) => {
    const d = expenseBreakdowns("2026-10", KATEGORILER, [], [], false, dil);
    return [d.total[0].rows.map((r) => r.label), d.offInvoice.map((g) => g.label)];
  };
  assert.deepEqual(adlar("en"), [[...INGILIZCE, "Raf boyası"], [...INGILIZCE, "Raf boyası"]]);
  assert.deepEqual(adlar("tr"), [[...YAZILAN, "Raf boyası"], [...YAZILAN, "Raf boyası"]]);
});

test("Kasa'nın gün kartı ve AsilPOS gününün şirket kartı satırları", () => {
  const satir = (categoryName: string | null, o: object = {}) => ({ kind: "harcama" as const, amount: 10, store: null, description: null, categoryName, createdByName: null, ...o });
  const kart = (category: string | null) => ({ id: "K1", amount: 10, description: "Uydurma alım", category, state: "yazildi" as const, passive: false, twin: false });
  const ad = (kategori: string, dil: Dil) => [
    ...ladminOuts([satir(kategori), satir(kategori, { description: "Uydurma alım" })], dil).slice(0, 2).map((l) => `${l.label} · ${l.sub}`),
    companyCardSection([kart(kategori)], ANA_PARA_BICIMI, dil)!.rows[1][0],
  ];
  const beklenen = (x: string) => [`${x} · ${x}`, `Uydurma alım · ${x}`, `Uydurma alım · ${x}`];
  for (const [i, yazilan] of YAZILAN.entries()) {
    assert.deepEqual(ad(yazilan, "en"), beklenen(INGILIZCE[i]));
    assert.deepEqual(ad(yazilan, "tr"), beklenen(yazilan));
  }
  for (const dil of DILLER) assert.deepEqual(ad("Raf boyası", dil), beklenen("Raf boyası"));
});

test("kategori penceresinin bildirimleri gösterilen adla", () => {
  // Pencere sunucu çiziminde açılmaz: bildirimin sözü kaynakta denetlenir
  const kaynak = oku("src/app/panel/harcamalar/monthly-expenses.tsx");
  assert.match(kaynak, /toast\.success\(soz\.pasifYapildi\(ad\)\)/);
  assert.match(kaynak, /toast\.success\(soz\.silindi2\(ad\)\)/);
});

// ---------------------------------------------------------------- Çizilen ekranlar

let ciz: (dil: Dil, oge: ReactElement, birim?: string) => string;
before(async () => {
  istemciKancalari("/panel/harcamalar");
  const { DilSaglayici } = await import("../src/components/dil/dil-saglayici");
  const { ParaKapsami } = await import("../src/components/panel/para-kapsami");
  ciz = (dil, oge, birim = "KES") => {
    const para = Object.assign(Promise.resolve({ birim }), { status: "fulfilled", value: { birim } });
    const govde = createElement(ParaKapsami, { para } as never, oge);
    return renderToStaticMarkup(createElement(DilSaglayici, { dil } as ComponentProps<typeof DilSaglayici>, govde)).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  };
  // Pencereler sunucu çiziminde açılmaz: eylemler çağrılmaz
  for (const yol of ["server-only", "../src/server/actions/expenses", "../src/server/actions/cash-outs", "../src/server/actions/cash-out-requests", "../src/server/actions/cari", "../src/server/actions/staff-requests"]) {
    const id = require.resolve(yol);
    require.cache[id] = { id, filename: id, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) } as unknown as NodeJS.Module;
  }
});

/** Türkçe ad İngilizce çizimde yok, İngilizcesi var; Türkçe çizimde tersi; kişinin adı ikisinde de */
function adlarDilinde(html: Record<Dil, string>, adlar = YAZILAN) {
  for (const ad of adlar) {
    const en = kayitliKategori(ad, "en");
    assert.ok(html.tr.includes(ad) && !html.tr.includes(en), `Türkçe: ${ad}`);
    assert.ok(html.en.includes(en) && !html.en.includes(ad), `İngilizce: ${ad}`);
  }
}

test("Aylık harcamalar: seçici, liste, kategori satırı ve düğme adları", async () => {
  const { MonthlyExpenses } = await import("../src/app/panel/harcamalar/monthly-expenses");
  const kayit = (categoryId: number) => ({ id: categoryId, date: "2026-10-05", categoryId, description: "uydurma", amount: 100, paymentMethod: null, note: null });
  const props: ComponentProps<typeof MonthlyExpenses> = {
    month: "2026-10", isCurrent: true, categories: KATEGORILER, entries: KATEGORILER.map((k) => kayit(k.id)), invoices: [], fixed: [], invoiceCategories: [],
    branches: { ask: false, options: [], defaultId: null } as unknown as ComponentProps<typeof MonthlyExpenses>["branches"],
  };
  const html = Object.fromEntries(DILLER.map((dil) => [dil, ciz(dil, createElement(MonthlyExpenses, props))])) as Record<Dil, string>;
  adlarDilinde(html);
  for (const dil of DILLER) assert.ok(html[dil].includes("Raf boyası"));
});

test("Kasa'nın satırı ve onay kartının kategori seçicisi", async () => {
  const { CashOutsCard } = await import("../src/app/panel/kasa/cash-outs");
  const { CashOutItem } = await import("../src/app/panel/onaylar/kasa-out-cards");
  const kategoriler = YAZILAN.map((name, i) => ({ id: i + 1, name, section: "genel" }));
  const satirlar = YAZILAN.map((categoryName, i) => ({
    id: i + 1, kind: "harcama", docType: "yok", store: "Uydurma dükkân", amount: 100, vat: null, note: null, createdAt: "2026-10-05T09:00:00Z",
    createdByName: "Deneme", categoryName, categoryId: i + 1, expenseEntryId: i + 1, photos: [], photoId: null,
  }));
  const kasa = { date: "2026-10-05", today: true, lines: satirlar, categories: kategoriler, canEdit: true, showPhotos: false, admin: true, me: "Deneme", storage: false, reading: "off" };
  adlarDilinde(Object.fromEntries(DILLER.map((dil) => [dil, ciz(dil, createElement(CashOutsCard, kasa as never))])) as Record<Dil, string>);

  const kart = {
    id: 1, kind: "kasa-cikan", op: "duzelt", version: 1, date: "2026-10-05", requestedByName: "Deneme", createdAt: "2026-10-05T09:00:00Z", message: null, birim: "KES",
    line: { kind: "harcama", docType: "yok", store: "Uydurma dükkân", amount: 100, vat: null, receiptDate: null, note: null }, before: null, changes: [], changedSince: false, rowGone: false,
    expense: { categoryName: YAZILAN[0], admin: false }, ownerDecides: false, photoId: null, defaults: { toExpenses: true, categoryId: 99 },
    context: { report: null, lines: [], totals: { now: 0, after: 0 }, duplicates: [], flags: [], monthWarning: null, dayClosed: false },
  };
  adlarDilinde(Object.fromEntries(DILLER.map((dil) => [dil, ciz(dil, createElement(CashOutItem, { card: kart, categories: kategoriler } as never))])) as Record<Dil, string>);
});

test("sesli asistanın fiş önizlemesi: önerilen ve seçilebilen kategoriler okuyanın dilinde, sunucuya kayıttaki ad gider", async () => {
  const { BelgeOnizlemeKarti } = await import("../src/components/panel/assistant/belge-onizleme");
  const onizleme = {
    fotoId: 1, okundu: true, hata: null, belgeAdi: "Fiş", belge: "fis", tutar: 10, tarih: "2026-10-05", yer: "Uydurma dükkân", neAlindi: null, kdv: null, fisNo: null, odeme: "kart",
    kategori: YAZILAN[1], kalem: 0, uyarilar: [], kasaGunu: "2026-10-05", sube: "Tuzla", subeNotu: null, kategoriler: [...YAZILAN, "Raf boyası"], oneri: "harcama",
  };
  const html = Object.fromEntries(DILLER.map((dil) => [dil, ciz(dil, createElement(BelgeOnizlemeKarti, { onizleme, mesgul: null, hazir: false, onKart: () => {}, onKaldir: () => {} } as never))])) as Record<Dil, string>;
  const secenekler = (dil: Dil) => new Map([...html[dil].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((x) => [x[1], x[2]] as const));
  for (const dil of DILLER) for (const [i, ad] of YAZILAN.entries()) assert.equal(secenekler(dil).get(ad), dil === "en" ? INGILIZCE[i] : ad, dil);
  assert.equal(secenekler("en").get("Raf boyası"), "Raf boyası", "kişinin adı yazıldığı gibi");
  assert.ok(html.en.includes(`>${INGILIZCE[1]}</dd>`) && html.tr.includes(`>${YAZILAN[1]}</dd>`), "önerilen kategori");
});
