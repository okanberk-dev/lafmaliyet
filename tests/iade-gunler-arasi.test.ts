// Önceki gün iadeleri (KP-17 c, panel; AsilPOS deposu docs/kenya/iade-tasarim.md §4, §8): mağaza kasasının (AsilPOS
// 0.54.0) gün yükündeki `iadeler` bloğu. Saf testler: bloğun okunması (yumuşak: bozuk ya da tutarsız blok düşer, gün
// reddedilmez), beklenen nakdin üç yolu (Kasa raporu ön doldurması, otomatik rapor, gün sonu e-postası) kasanın
// beklenen nakdiyle aynı, fişsiz çıkış ve AsilPOS'tan farklı yazılan sayılmaması, gün ekranı ve Satışlar'ın satırı,
// Kasa raporu metninin kasanınkiyle aynı bölümleri. Gövde tests/fixtures/asilpos-gun-iade.json: kasanın altın gövdesi
// (tests/fixtures/asilpos-gun.golden.json) ve kasanın biçimiyle iade bloğu; kasanın metni
// tests/fixtures/iade-kasa-metni.golden.txt (kasanın shared/kasa-raporu-metni.ts'i bu gövdeden yazdı).
// Veritabanlı eşi: tests/iade-gunler-arasi-db.test.ts. Kafenin bugünkü çıktısı: tests/iade-kafe-sabit*.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { IADE_DOCS_MAX, iadeTutarsizligi, parsePosDay, type PosDayPush, type PosIadeler } from "../src/lib/asilpos/day";
import { asilposDiffs } from "../src/lib/asilpos/diffs";
import { asilposDayDetail } from "../src/lib/asilpos/gun-ayrinti";
import { autoValuesOf, dayHash, renderDayEnd, type AutoValues, type DayEndMail } from "../src/lib/asilpos/gun-sonu";
import { IADE_BELGE_BASLIGI, IADE_OZET_BASLIGI, iadeDocView, iadelerOf, iadeSections, iadeTextLines } from "../src/lib/asilpos/iadeler";
import { asilposDayOf, formOutsTotal, IADE_NAKIT_ETIKETI, iadeNakdi, unreceiptedCashOut } from "../src/lib/asilpos/prefill";
import { asilposMonthNotes, asilposMonthStatus } from "../src/lib/asilpos/sales";
import { cashOutNoteOf, cashOutNoteVisible } from "../src/lib/cash-outs";
import { cashReportSections, computeCash, type CashReportFields } from "../src/lib/cash-report";
import { kurus } from "../src/lib/money";
import { ANA_PARA_BICIMI } from "../src/lib/para";

const fixture = (name: string) => readFileSync(join(process.cwd(), "tests/fixtures", name), "utf8");
const GOVDE = fixture("asilpos-gun-iade.json");
const KAFE = fixture("asilpos-gun.golden.json");
const KASA_METNI = fixture("iade-kasa-metni.golden.txt");
const NOW = new Date("2026-11-23T00:30:00+03:00");
/** Tutarın ₺ önündeki bölünmez boşluğu düz boşluk: beklenen metinler okunur kalsın */
const sp = (s: string) => s.replace(/\u00a0/g, " ");
const spRows = (rows: [string, string][]) => rows.map(([l, v]): [string, string] => [sp(l), sp(v)]);
const RECEIVED = "2026-11-23T00:20:00.000Z";

function oku(body: string): PosDayPush {
  const r = parsePosDay(body, NOW);
  if (!r.ok) throw new Error(`gövde okunmadı: ${r.field}`);
  return r.data;
}

/** Gövdenin iade bloğu değiştirilmiş hâli */
function withIadeler(change: (b: Record<string, unknown>) => unknown): string {
  const g = JSON.parse(GOVDE) as { iadeler: Record<string, unknown> };
  return JSON.stringify({ ...g, iadeler: change(structuredClone(g.iadeler)) });
}

/** Uyarı günlüğünü yakalayarak okur (düşen alanın satırı) */
function okuUyariyla(body: string): { day: PosDayPush; warns: string[] } {
  const warns: string[] = [];
  const orig = console.warn;
  console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
  try {
    return { day: oku(body), warns };
  } finally {
    console.warn = orig;
  }
}

function formOf(date: string, values: Record<string, { value: number | string } | undefined>): CashReportFields {
  const n = (k: string) => {
    const v = values[k]?.value;
    return typeof v === "number" ? v : 0;
  };
  return {
    date,
    zNo: typeof values.zNo?.value === "string" ? values.zNo.value : null,
    receipts: n("receipts"),
    zTotal: n("zTotal"),
    cash: n("cash"),
    card: n("card"),
    mealCard: n("mealCard"),
    online: n("online"),
    other: n("other"),
    openingCash: n("openingCash"),
    cashIn: n("cashIn"),
    cashOut: n("cashOut"),
    cashOutNote: null,
    countedCash: n("countedCash"),
    handedOver: n("handedOver"),
    bankPos: null,
    offRevenue: n("offRevenue"),
    discounts: n("discounts"),
    note: null,
  };
}

function fieldsOfAuto(date: string, v: AutoValues): CashReportFields {
  const n = (k: keyof AutoValues) => (typeof v[k] === "number" ? (v[k] as number) : 0);
  return {
    date,
    zNo: typeof v.zNo === "string" ? v.zNo : null,
    receipts: n("receipts"),
    zTotal: n("zTotal"),
    cash: n("cash"),
    card: n("card"),
    mealCard: n("mealCard"),
    online: n("online"),
    other: n("other"),
    openingCash: n("openingCash"),
    cashIn: n("cashIn"),
    cashOut: n("cashOut"),
    cashOutNote: typeof v.cashOutNote === "string" ? v.cashOutNote : null,
    countedCash: n("countedCash"),
    handedOver: n("handedOver"),
    bankPos: typeof v.bankPos === "number" ? v.bankPos : null,
    offRevenue: typeof v.offRevenue === "number" ? v.offRevenue : null,
    discounts: typeof v.discounts === "number" ? v.discounts : null,
    note: typeof v.note === "string" ? v.note : null,
    okcZNo: typeof v.okcZNo === "string" ? v.okcZNo : null,
    okcTotal: typeof v.okcTotal === "number" ? v.okcTotal : null,
    okcCash: typeof v.okcCash === "number" ? v.okcCash : null,
    okcCard: typeof v.okcCard === "number" ? v.okcCard : null,
  };
}

/** Panelin Kasadan çıkanlar'ı AsilPOS'un kasa hareketlerinden (src/server/asilpos/cash-moves.ts): harcama ve teslim */
function outsOf(d: PosDayPush) {
  return (d.cashMoves ?? [])
    .filter((m) => m.kind === "harcama" || m.kind === "teslim")
    .map((m) => ({ kind: m.kind as "harcama" | "teslim", amount: m.amount, store: m.kind === "teslim" ? (m.recipient ?? null) : null, description: m.description || null }));
}

/** Otomatik raporun değerleri sunucunun yaptığı gibi (src/server/asilpos/gun-sonu.ts writeAutoReport) */
function autoOf(d: PosDayPush): AutoValues {
  const lines = outsOf(d);
  const iade = iadeNakdi(d.iadeler);
  const noteLines = iade > 0 ? [...lines, { kind: "harcama" as const, amount: iade, store: null, description: IADE_NAKIT_ETIKETI }] : lines;
  const total = lines.reduce((a, l) => a + l.amount, 0);
  return autoValuesOf(d.date, d.z, { count: lines.length, total, note: cashOutNoteOf(noteLines) }, null, ANA_PARA_BICIMI, { bankPos: d.bankPos ?? null, okc: d.okc ?? null, offDevice: d.offDevice ?? null }, iade);
}

// ─── Okuma ────────────────────────────────────────────────────────────────────

test("iadeler: geçerli blok okunur (tutarlar kuruşa yuvarlı, belgeler ve satırlar)", () => {
  const d = oku(GOVDE);
  assert.ok(d.iadeler);
  assert.equal(d.iadeler.count, 3);
  assert.equal(d.iadeler.total, 250);
  assert.equal(d.iadeler.cash, 112.3);
  assert.deepEqual(
    d.iadeler.payments.map((p) => [p.name, p.zField, p.kind, p.count, p.amount]),
    [
      ["Nakit", "cash", "nakit", 2, 112.3],
      ["Kredi kartı", "card", "kart", 1, 137.7],
    ],
  );
  assert.deepEqual(d.iadeler.docs.map((x) => [x.no, x.originalDate, x.originalZNo, x.reason, x.late, x.total]), [
    ["R-000001", "2026-10-23", 41, "beden", false, 80],
    ["R-000002", "2026-10-20", 38, "kusurlu", false, 32.3],
    ["R-000003", "2026-10-01", 20, "vazgecti", true, 137.7],
  ]);
  assert.equal(iadeTutarsizligi(d.iadeler), null);
  // Ciro alanları iadeden etkilenmez: Z, ödemeler ve satırlar kafenin altın gövdesiyle aynı
  const kafe = oku(KAFE);
  assert.deepEqual({ ...d.z, expectedCash: kafe.z.expectedCash, countedCash: kafe.z.countedCash, cashDiff: kafe.z.cashDiff }, kafe.z);
  assert.deepEqual(d.payments, kafe.payments);
  assert.deepEqual(d.lines, kafe.lines);
  // Kafenin gövdesinde blok yok
  assert.equal(kafe.iadeler, undefined);
  assert.equal("iadeler" in kafe, false);
});

test("iadeler: bozuk blok yalnız kendisi düşer, gün kabul edilir (nedeni günlükte, değer yazılmaz)", () => {
  const bozuklar: [string, string][] = [
    ["tür", withIadeler((b) => ({ ...b, count: "üç" }))],
    ["eksi tutar", withIadeler((b) => ({ ...b, total: -250 }))],
    ["yol eksik", withIadeler((b) => ({ ...b, payments: undefined }))],
    ["belge tarihi", withIadeler((b) => ({ ...b, docs: (b.docs as Record<string, unknown>[]).map((x, i) => (i === 0 ? { ...x, originalDate: "23.10.2026" } : x)) }))],
    ["dizi değil", withIadeler(() => [1, 2, 3])],
  ];
  for (const [ad, body] of bozuklar) {
    const { day, warns } = okuUyariyla(body);
    assert.equal(day.iadeler, undefined, ad);
    assert.equal(day.z.zTotal, 3544, ad);
    assert.ok(warns.some((w) => w.includes("iadeler")), `${ad}: günlükte iadeler`);
    assert.ok(!warns.some((w) => w.includes("Latte") || w.includes("R-000001")), `${ad}: değer günlüğe yazılmaz`);
  }
});

test("iadeler: kendi içinde tutmayan blok (Σ yol ≠ toplam, nakit ≠ nakit yollar, Σ belge ≠ toplam, liste sayıdan uzun) düşer", () => {
  const tutarsizlar: [string, string, string][] = [
    ["payments", "Σ yol ≠ toplam", withIadeler((b) => ({ ...b, total: 251 }))],
    ["cash", "nakit ≠ nakit yolların toplamı", withIadeler((b) => ({ ...b, cash: 100 }))],
    [
      "docs",
      "Σ belge ≠ toplam",
      withIadeler((b) => ({ ...b, docs: (b.docs as Record<string, unknown>[]).map((x, i) => (i === 0 ? { ...x, total: 79.99 } : x)) })),
    ],
    ["count", "belge listesi sayıdan uzun", withIadeler((b) => ({ ...b, count: 2 }))],
  ];
  for (const [neden, ad, body] of tutarsizlar) {
    const { day, warns } = okuUyariyla(body);
    assert.equal(day.iadeler, undefined, ad);
    assert.ok(warns.some((w) => w.includes(`iadeler (${neden}: custom)`)), `${ad}: ${warns.join(" | ")}`);
  }
  // Kuruş yuvarlaması tutarsızlık sayılmaz: 0,1 + 0,2 = 0,3
  const b = oku(GOVDE).iadeler!;
  const kesirli: PosIadeler = {
    ...b,
    count: 2,
    total: 0.3,
    cash: 0.3,
    payments: [{ ...b.payments[0], count: 2, amount: 0.3 }],
    docs: [
      { ...b.docs[0], total: 0.1 },
      { ...b.docs[1], total: 0.2 },
    ],
  };
  assert.equal(iadeTutarsizligi(kesirli), null);
});

test("iadeler: belge listesi kasada kesildiyse (2000; liste sayıdan kısa) belgelerin toplamı yalnız toplamı aşamaz", () => {
  const b = oku(GOVDE).iadeler!;
  const doc = { ...b.docs[0], total: 0.1, lines: [] };
  const docs = Array.from({ length: IADE_DOCS_MAX }, (_, i) => ({ ...doc, no: `R-${String(i + 1).padStart(6, "0")}` }));
  const kesik: PosIadeler = { ...b, count: IADE_DOCS_MAX + 5, total: 250, cash: 112.3, docs };
  assert.equal(iadeTutarsizligi(kesik), null);
  assert.equal(iadeTutarsizligi({ ...kesik, total: 150, payments: [{ ...b.payments[0], amount: 150 }], cash: 150 }), "docs");
  // Kasa listeyi daha erken de kesebilir (bayt bütçesi): sayıdan kısa liste yine geçer; sayıdan uzun liste tutmaz
  assert.equal(iadeTutarsizligi({ ...kesik, docs: docs.slice(1) }), null);
  assert.equal(iadeTutarsizligi({ ...kesik, count: IADE_DOCS_MAX - 1 }), "count");
  // Şemadan geçer (belge sayısı sınırında)
  const body = withIadeler(() => kesik);
  assert.equal(oku(body).iadeler?.docs.length, IADE_DOCS_MAX);
});

// ─── Beklenen nakit: üç yol kasanın beklenen nakdiyle aynı ─────────────────────

test("beklenen nakit: Kasa raporunun ön doldurması kasanın expectedCash'i, sayılanla fark 0", () => {
  const d = oku(GOVDE);
  const day = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, d.offDevice ?? null, d.okc ?? null, d.iadeler);
  assert.deepEqual(day.till, { spent: 120, handed: 200, iade: 112.3 });
  assert.equal(day.prefill.values.cashOut?.value, 432.3);
  const form = formOf(d.date, day.prefill.values as Record<string, { value: number | string }>);
  const c = computeCash(form);
  assert.equal(c.expectedCash, d.z.expectedCash);
  assert.equal(c.expectedCash, 1587.7);
  assert.equal(c.cashDiff, 0);
  assert.equal(c.carryOver, 1587.7);
  // Bilgi satırı nakit iadenin gün içinde çıkanda olduğunu söyler; AsilPOS'un hesabıyla fark uyarısı yok
  const texts = day.prefill.checks.map((x) => sp(x.text));
  assert.ok(texts.some((t) => t.includes("önceki gün nakit iadesini (112,30 ₺)")), texts.join(" | "));
  assert.ok(!texts.some((t) => t.includes("olması gereken")), texts.join(" | "));
  // AsilPOS'tan farklı yazılan yok; fişsiz çıkış yok (nakit iadenin fişi iade belgesidir)
  assert.deepEqual(asilposDiffs({ ...form, handedOver: 0 }, day), []);
  assert.equal(unreceiptedCashOut(form.cashOut, outsOf(d), day.till, d.date).unreceipted, 0);
  // Kasadan çıkanlar girilmemişse yalnız harcama fişsizdir (teslim AsilPOS'ta), iade değil
  assert.equal(unreceiptedCashOut(form.cashOut, [], day.till, d.date).unreceipted, 120);
});

test("beklenen nakit: formun Gün içinde çıkan'ı Kasadan çıkanlar + nakit iade (AsilPOS'la aynı, turuncu değil)", () => {
  const d = oku(GOVDE);
  const day = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, d.offDevice ?? null, d.okc ?? null, d.iadeler);
  // AsilPOS'un kasa hareketleri Kasadan çıkanlar'a satır olarak düşer (harcama 120 + teslim 200); iade satır değildir
  const outsTotal = outsOf(d).reduce((a, o) => a + o.amount, 0);
  assert.equal(outsTotal, 320);
  assert.equal(formOutsTotal(outsTotal, day.till), 432.3);
  assert.equal(formOutsTotal(outsTotal, day.till), day.prefill.values.cashOut?.value);
  // İadesiz gün ve kafe: toplam aynen
  assert.equal(formOutsTotal(320, { spent: 120, handed: 200 }), 320);
  assert.equal(formOutsTotal(320, null), 320);
  assert.equal(formOutsTotal(0, undefined), 0);
  // Form kendiliğinden değeri bu yardımcıyla yazar (ilk değer ve sayfa yenilenince izleme satır varken formOutsAuto'dan,
  // "Yaz" bundan; Kasadan çıkanlar boşken: tests/iade-inceleme.test.ts)
  const form = readFileSync(join(process.cwd(), "src/app/panel/kasa/cash-form.tsx"), "utf8");
  assert.match(form, /const outsAuto = formOutsAuto\(outs\.length, cashOutsTotal\(outs\), till\);/);
  assert.match(form, /const outsAuto = formOutsTotal\(outsTotal, asilpos\?\.till\);/);
  assert.match(form, /cashOut: input\(outsAuto\)/);
  // "Neye çıktı" iade için açılmaz: görünürlük iadesiz tutarla
  assert.match(form, /cashOutNoteVisible\(\{ cashOut: cashOutValue !== null && iadeOut > 0 \? kurus\(cashOutValue - iadeOut\) : cashOutValue,/);
  assert.equal(cashOutNoteVisible({ cashOut: kurus(432.3 - 112.3), outs: [{ amount: 120 }, { amount: 200 }], note: "Buz", outsNote: "Buz" }), false);
});

test("beklenen nakit: örnek (açılış 28.630, nakit iade 11.230, sayılan 17.400) üç yolda fark 0", () => {
  const d = oku(GOVDE);
  const z = { ...d.z, openingCash: 28_630, cash: 0, cashIn: 0, cashOut: 0, handedOver: 0, cashTips: 0, expectedCash: 17_400, countedCash: 17_400, cashDiff: 0 };
  const iadeler: PosIadeler = {
    ...d.iadeler!,
    count: 1,
    total: 11_230,
    cash: 11_230,
    payments: [{ ...d.iadeler!.payments[0], count: 1, amount: 11_230 }],
    vat: [{ rate: 20, base: 9_358.33, vat: 1_871.67 }],
    docs: [{ ...d.iadeler!.docs[0], total: 11_230, lines: [{ name: "Kaban", qty: 1, amount: 11_230, restock: true }] }],
  };
  assert.equal(iadeTutarsizligi(iadeler), null);
  // 1) Ön doldurma
  const day = asilposDayOf(z, RECEIVED, ANA_PARA_BICIMI, null, null, iadeler);
  const pre = computeCash(formOf(d.date, day.prefill.values as Record<string, { value: number | string }>));
  // 2) Otomatik rapor
  const auto = autoValuesOf(d.date, z, { count: 0, total: 0, note: IADE_NAKIT_ETIKETI }, null, ANA_PARA_BICIMI, {}, iadeNakdi(iadeler));
  const rep = computeCash(fieldsOfAuto(d.date, auto));
  // 3) Gün sonu e-postası, rapor yokken (AsilPOS'un rakamı) ve raporla
  const mail = (o: Partial<DayEndMail>) =>
    renderDayEnd({
      branchName: "Marina",
      date: d.date,
      para: ANA_PARA_BICIMI,
      z,
      payments: d.payments,
      ikram: [],
      values: auto,
      missing: [],
      report: "auto",
      corrected: false,
      yesterday: { date: "2026-10-25", zTotal: null },
      lastWeek: { date: "2026-10-19", zTotal: null },
      online: null,
      link: "https://ornek/panel/kasa",
      iadeler,
      ...o,
    }).text;
  const text = (o: Partial<DayEndMail>) => sp(mail(o));
  for (const c of [pre, rep]) {
    assert.equal(c.expectedCash, 17_400);
    assert.equal(c.cashDiff, 0);
  }
  assert.equal(auto.cashOut, 11_230);
  assert.equal(auto.cashOutNote, IADE_NAKIT_ETIKETI);
  const raporlu = text({});
  const raporsuz = text({ values: null, report: "none" });
  for (const t of [raporlu, raporsuz]) {
    assert.ok(t.includes("= Olması gereken: 17.400 ₺"), t);
    assert.ok(t.includes("Kasa tutuyor"), t);
  }
  assert.ok(raporsuz.includes(`− ${IADE_NAKIT_ETIKETI}: 11.230 ₺`), raporsuz);
  // Kasanın expectedCash'i gelmese de (eski gövde) e-postanın yedeği iadeyi düşer
  const yedek = text({ values: null, report: "none", z: { ...z, expectedCash: undefined } });
  assert.ok(yedek.includes("= Olması gereken: 17.400 ₺"), yedek);
});

test("beklenen nakit: otomatik rapor ve gün sonu e-postası altın iade gövdesinde de kasanınkiyle aynı", () => {
  const d = oku(GOVDE);
  const auto = autoOf(d);
  assert.equal(auto.cashOut, 432.3);
  assert.equal(auto.cashOutNote, "Buz, teslim (Patron), Önceki gün nakit iadesi");
  const c = computeCash(fieldsOfAuto(d.date, auto));
  assert.equal(c.expectedCash, d.z.expectedCash);
  assert.equal(c.cashDiff, 0);
  // İade yoksa (kafe) değerler bugünkü gibi: iade parametresi 0
  const kafe = oku(KAFE);
  const kafeAuto = autoValuesOf(kafe.date, kafe.z, { count: 0, total: 0, note: null }, null, ANA_PARA_BICIMI, {});
  assert.equal(kafeAuto.cashOut, 320);
  assert.equal(kafeAuto.cashOutNote, null);
});

test("gün özeti: iade yalnız varken özete girer (kafenin özeti bugünkü gibi)", () => {
  const k = JSON.parse(KAFE) as { z: unknown; payments: unknown; ikram: unknown };
  const once = dayHash({ z: k.z, payments: k.payments, ikram: k.ikram });
  assert.equal(dayHash({ ...k, iadeler: null }), once);
  assert.equal(dayHash({ ...k, iadeler: undefined }), once);
  const g = JSON.parse(GOVDE) as { iadeler: unknown };
  assert.notEqual(dayHash({ ...k, iadeler: g.iadeler }), once);
});

// ─── Gösterim ─────────────────────────────────────────────────────────────────

test("gün ekranı: önceki gün iadeleri özeti ve belgeleri ayrı bölümde, Z bölümünden önce", () => {
  const d = oku(GOVDE);
  const detail = asilposDayDetail({ ...d }, ANA_PARA_BICIMI);
  const titles = detail.sections.map((x) => x.title);
  assert.deepEqual(titles.slice(0, 2), [IADE_OZET_BASLIGI, IADE_BELGE_BASLIGI]);
  const [ozet, belgeler] = detail.sections;
  assert.deepEqual(spRows(ozet.rows), [
    ["İade belgesi", "3 · 250 ₺ · ciroya girmez"],
    ["İade · Nakit", "2 · 112,30 ₺"],
    ["İade · Kredi kartı", "1 · 137,70 ₺"],
    ["KDV %10", "matrah 102,09 ₺ · KDV 10,21 ₺"],
    ["KDV %20", "matrah 114,75 ₺ · KDV 22,95 ₺"],
    ["Net ciro (satış − iade)", "3.294 ₺"],
    ["Nakit iade", "112,30 ₺ · kasadan çıktı, olması gerekenden düşüldü"],
  ]);
  assert.deepEqual(spRows(belgeler.rows), [
    ["R-000001 · 23.10.2026 fişi (Z 41)", "80 ₺ · Beden, ebat ya da renk uymadı · Latte ×2"],
    ["R-000002 · 20.10.2026 fişi (Z 38)", "32,30 ₺ · Kusurlu · Kurabiye ×1 (hasarlı)"],
    ["R-000003 · 01.10.2026 fişi (Z 20)", "137,70 ₺ · Müşteri vazgeçti · süre dışı · Kupa ×1"],
  ]);
  // Öteki bölümler iadesiz gövdeninkiyle aynı
  const kafe = asilposDayDetail({ ...oku(KAFE) }, ANA_PARA_BICIMI);
  assert.deepEqual(detail.sections.slice(2), kafe.sections);
  // Kasa ekranının kartı aynı belgeyi okur
  const view = iadeDocView(d.iadeler!.docs[2], ANA_PARA_BICIMI, 2);
  assert.deepEqual({ ...view, amount: sp(view.amount) }, {
    key: "R-000003:2",
    title: "R-000003 · 01.10.2026 fişi (Z 20)",
    amount: "137,70 ₺",
    detail: "Müşteri vazgeçti · süre dışı · Kupa ×1",
  });
  // Belge listesi kesikse kalanı tek satır
  const kesik = { ...d.iadeler!, count: 30 };
  assert.deepEqual(iadeSections(kesik, d.z.zTotal, ANA_PARA_BICIMI)[1].rows.at(-1), ["…", "27 iade belgesi daha"]);
  assert.deepEqual(iadeSections(null, 100, ANA_PARA_BICIMI), []);
});

test("saklı sütun: iadelerOf şemayla okur, yoksa ya da tutmuyorsa null", () => {
  const d = oku(GOVDE);
  assert.deepEqual(iadelerOf(JSON.parse(JSON.stringify(d.iadeler))), d.iadeler);
  assert.equal(iadelerOf(null), null);
  assert.equal(iadelerOf(undefined), null);
  assert.equal(iadelerOf({ ...d.iadeler, cash: 1 }), null);
});

test("Satışlar: ayın iadesi ayrı satır, net ciro Gelir-gider'in NET CİRO satırından (tek kaynak); iade yoksa satır ve alan yok", () => {
  const base = {
    month: "2026-11",
    switchDay: "2026-10-01",
    today: "2026-11-23",
    modpos: null,
    asilpos: { days: 22, last: "2026-11-22" },
  };
  const st = asilposMonthStatus({ ...base, iadeler: { count: 3, total: 250, cash: 112.3, z: 45_550 } })!;
  assert.deepEqual(st.iadeler, { count: 3, total: 250, cash: 112.3, z: 45_550 });
  // Gelir-gider iadeyi düştü (PN05): net ciro onun NET CİRO satırı (bandın kendi Z − iade'si değil; burada Z 45.550,
  // AYLIK CİRO 50.000)
  const notes = asilposMonthNotes(st, "2026-10-01", undefined, { net: 49_750, total: 250 });
  assert.equal(
    sp(notes.iade ?? ""),
    "Önceki gün iadeleri: 3 iade belgesi, 250 ₺ (satışların cirosuna girmez; Gelir-gider'de ve Genel bakış'ta bu ayın cirosundan ve KDV'sinden düşülür). Net ciro (AYLIK CİRO − iade): 49.750 ₺",
  );
  // "Tümü"de Gelir-gider yalnız cirosu kasadan gelen şubelerin iadesini düşer: tutar ayrıca yazılır
  assert.match(sp(asilposMonthNotes(st, "2026-10-01", undefined, { net: 49_900, total: 100 }).iade ?? ""), /cirosu kasadan gelen şubelerin iadesi düşülür: 100 ₺\. Net ciro \(AYLIK CİRO − iade\): 49\.900 ₺$/);
  // Ciro kasadan gelmiyor (elle): Gelir-gider düşmez, net ciro sayısı yok
  assert.equal(
    sp(asilposMonthNotes(st, "2026-10-01", undefined, null).iade ?? ""),
    "Önceki gün iadeleri: 3 iade belgesi, 250 ₺ (satışların cirosuna girmez; ayın cirosu kasadan gelmediği için Gelir-gider'de düşülmez).",
  );
  // Gelir-gider'in bakışı verilmezse (gün sonu görevi gibi) yalnız belge ve tutar
  assert.equal(sp(asilposMonthNotes(st, "2026-10-01").iade ?? ""), "Önceki gün iadeleri: 3 iade belgesi, 250 ₺ (satışların cirosuna girmez).");
  const yok = asilposMonthStatus(base)!;
  assert.equal("iadeler" in yok, false);
  assert.equal("iade" in asilposMonthNotes(yok, "2026-10-01"), false);
  assert.equal("iadeler" in asilposMonthStatus({ ...base, iadeler: { count: 0, total: 0, cash: 0, z: 1 } })!, false);
});

// ─── Kasa raporu metni: kasanın metniyle aynı bölümler ──────────────────────────

test("Kasa raporu metni: Z, önceki gün iadeleri ve Kasa bölümleri kasanın metniyle bayt bayt aynı", () => {
  const d = oku(GOVDE);
  const day = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, d.offDevice ?? null, d.okc ?? null, d.iadeler);
  const auto = autoOf(d);
  const f = fieldsOfAuto(d.date, auto);
  const iade = iadeNakdi(d.iadeler);
  // Kayıtlı raporun ekleri (src/server/data/cash-photos.ts extrasFrom): kasadan çıkanlar ve nakit iadenin satırı
  const meta = {
    by: "AsilPOS (otomatik)",
    branchName: "Marina",
    kasa: "AsilPOS" as const,
    cashOuts: [...outsOf(d).map((o) => ({ ...o, photo: false })), { kind: "harcama" as const, amount: iade, store: null, description: IADE_NAKIT_ETIKETI, photo: false }],
    cardExtra: day.cardExtra,
    offDevice: day.offDevice,
    iadeler: day.iadeler,
    para: ANA_PARA_BICIMI,
  };
  const kasaBlocks = KASA_METNI.split("\n\n");
  const kasaBlock = (title: string) => kasaBlocks.find((b) => b.startsWith(title));
  for (const audience of ["staff", "admin"] as const) {
    const sections = cashReportSections(f, meta, audience);
    const of = (key: string) => sections.find((x) => x.key === key)?.lines.join("\n");
    assert.equal(of("z"), kasaBlock("*AsilPOS gün sonu (Z)*"), audience);
    assert.equal(of("iade"), kasaBlock("*Önceki gün iadeleri*"), audience);
    assert.equal(of("kasa"), kasaBlock("*Kasa (nakit)*"), audience);
    assert.equal(of("head")?.split("\n")[0], kasaBlocks[0].split("\n")[0], audience);
    // Bölüm sırası kasanınki gibi: Z, iade, Kasa
    assert.deepEqual(
      sections.map((x) => x.key).filter((k) => k === "z" || k === "iade" || k === "kasa"),
      ["z", "iade", "kasa"],
    );
  }
  assert.deepEqual(iadeTextLines(d.iadeler, d.z.zTotal, ANA_PARA_BICIMI), kasaBlock("*Önceki gün iadeleri*")!.split("\n"));
  // İade yoksa bölüm yok
  assert.equal(
    cashReportSections(f, { ...meta, iadeler: null }, "admin").some((x) => x.key === "iade"),
    false,
  );
});

test("gün sonu e-postası: iade bölümü WhatsApp düzeninde bir kez, belgeler ek bölümde", () => {
  const d = oku(GOVDE);
  const detail = asilposDayDetail({ ...d }, ANA_PARA_BICIMI);
  const mail = (o: Partial<DayEndMail>) =>
    renderDayEnd({
      branchName: "Marina",
      date: d.date,
      para: ANA_PARA_BICIMI,
      z: d.z,
      payments: d.payments,
      ikram: d.ikram,
      values: autoOf(d),
      missing: [],
      report: "auto",
      corrected: false,
      yesterday: { date: "2026-10-25", zTotal: null },
      lastWeek: { date: "2026-10-19", zTotal: null },
      online: null,
      link: "https://ornek/panel/kasa",
      detail,
      iadeler: d.iadeler,
      ...o,
    });
  for (const m of [mail({}), mail({ values: null, report: "none" })]) {
    const t = sp(m.text);
    assert.equal(t.split("Önceki gün iadeleri").length - 1, 1, t);
    assert.ok(t.includes("3 iade belgesi: 250 ₺ (ciroya girmez)"), t);
    assert.ok(t.includes(IADE_BELGE_BASLIGI), t);
    assert.ok(t.includes("= Olması gereken: 1.587,70 ₺"), t);
    assert.ok(m.html.includes("Önceki gün iadeleri"), "html");
  }
});
