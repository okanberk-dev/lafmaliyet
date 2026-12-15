// Önceki gün iadeleri (KP-17 c, panel; AsilPOS deposu docs/kenya/iade-tasarim.md §8): kafenin (Tuzla, Marina) iadeler
// bloğu olmayan gün sonunun bugünkü çıktıları bayt bayt donar. Dosyalar iade işinden ÖNCEKİ koddan yazıldı
// (tests/helpers/iade-sabit.ts); bu test ve dosyaları DEĞİŞMEZ. Veritabanlı eşi: tests/iade-kafe-sabit-db.test.ts.
//
// Kapsam (saf): gövdenin okunması (parsePosDay), Kasa raporunun "AsilPOS'tan doldur"u (asilposDayOf: değerler, bilgi
// satırları; olması gereken ve fark computeCash'le), otomatik raporun değerleri (autoValuesOf; olması gereken ve fark),
// gün sonu e-postası (renderDayEnd: raporlu ve raporsuz), AsilPOS gün ekranının ayrıntısı (asilposDayDetail), Kasa
// raporu metni (personel ve yönetici), AsilPOS'tan farklı yazılanlar, fişsiz çıkış ve Satışlar'ın bandı.
// Çalıştırma: npx tsx --test tests/iade-kafe-sabit.test.ts

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { parsePosDay, type PosDayPush } from "../src/lib/asilpos/day";
import { asilposDiffs } from "../src/lib/asilpos/diffs";
import { asilposDayDetail } from "../src/lib/asilpos/gun-ayrinti";
import { autoValuesOf, renderDayEnd, type AutoValues, type DayEndMail } from "../src/lib/asilpos/gun-sonu";
import { asilposDayOf, unreceiptedCashOut } from "../src/lib/asilpos/prefill";
import { asilposMonthNotes, asilposMonthStatus } from "../src/lib/asilpos/sales";
import { cashReportText, computeCash, type CashReportFields } from "../src/lib/cash-report";
import { ANA_PARA_BICIMI } from "../src/lib/para";

import { sabit } from "./helpers/iade-sabit";

const GOVDE = readFileSync(join(process.cwd(), "tests/fixtures/asilpos-gun.golden.json"), "utf8");
const KABUL = readFileSync(join(process.cwd(), "tests/fixtures/kabul-gunu-2026-11-22.json"), "utf8");
const NOW = new Date("2026-11-23T00:30:00+03:00");
const RECEIVED = "2026-11-23T00:20:00.000Z";

/** Gövde, şubesiyle (Marina altın gövdesi, Tuzla'ya taşınmış eşi ve kabul günü) */
function govdeler(): { ad: string; body: string }[] {
  const marina = JSON.parse(GOVDE) as Record<string, unknown>;
  return [
    { ad: "marina", body: GOVDE },
    { ad: "tuzla", body: JSON.stringify({ ...marina, sube: "tuzla" }) },
    { ad: "kabul", body: KABUL },
  ];
}

function oku(body: string): PosDayPush {
  const r = parsePosDay(body, NOW);
  if (!r.ok) throw new Error(`gövde okunmadı: ${r.field}`);
  return r.data;
}

/** Formun alanları: ön doldurmanın değerleri (boşlar 0) */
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
  };
}

const OUTS = [
  { kind: "harcama" as const, amount: 80, store: "Bim", description: "süt" },
  { kind: "teslim" as const, amount: 40, store: "Ali", description: null },
];

for (const { ad, body } of govdeler()) {
  test(`kafe sabit (${ad}): gövdenin okunması`, () => {
    sabit(`${ad}/govde`, oku(body));
  });

  test(`kafe sabit (${ad}): Kasa raporunun ön doldurması, olması gereken ve fark`, () => {
    const d = oku(body);
    const day = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, d.offDevice ?? null, d.okc ?? null);
    const form = formOf(d.date, day.prefill.values as Record<string, { value: number | string }>);
    const c = computeCash(form);
    sabit(`${ad}/on-doldurma`, { day, beklenen: c.expectedCash, fark: c.cashDiff, devir: c.carryOver });
    sabit(`${ad}/farkli-yazilan`, {
      ayni: asilposDiffs({ ...form, handedOver: 0 }, day),
      farkli: asilposDiffs({ ...form, cashOut: form.cashOut + 50, countedCash: form.countedCash - 10, handedOver: 0 }, day),
    });
    sabit(`${ad}/fissiz-cikis`, {
      satirsiz: unreceiptedCashOut(form.cashOut, [], day.till, d.date),
      satirli: unreceiptedCashOut(form.cashOut, OUTS, day.till, d.date),
    });
  });

  test(`kafe sabit (${ad}): otomatik raporun değerleri, olması gereken ve fark`, () => {
    const d = oku(body);
    const device = { bankPos: d.bankPos ?? null, okc: d.okc ?? null, offDevice: d.offDevice ?? null };
    const bos = autoValuesOf(d.date, d.z, { count: 0, total: 0, note: null }, null, ANA_PARA_BICIMI, device);
    const satirli = autoValuesOf(d.date, d.z, { count: 2, total: 120, note: "Bim, teslim (Ali)" }, { date: "2026-10-25", amount: 1_400 }, ANA_PARA_BICIMI, device);
    const out = (v: AutoValues) => {
      const c = computeCash(fieldsOfAuto(d.date, v));
      return { v, beklenen: c.expectedCash, fark: c.cashDiff };
    };
    sabit(`${ad}/otomatik-rapor`, { bos: out(bos), satirli: out(satirli) });
  });

  test(`kafe sabit (${ad}): gün sonu e-postası (raporlu ve raporsuz) ve AsilPOS gün ekranı`, () => {
    const d = oku(body);
    const device = { bankPos: d.bankPos ?? null, okc: d.okc ?? null, offDevice: d.offDevice ?? null };
    const detail = asilposDayDetail({ ...d }, ANA_PARA_BICIMI);
    sabit(`${ad}/gun-ekrani`, detail);
    const mail = (o: Partial<DayEndMail>): DayEndMail => ({
      branchName: ad === "tuzla" ? "Tuzla" : "Marina",
      date: d.date,
      para: ANA_PARA_BICIMI,
      z: d.z,
      payments: d.payments,
      ikram: d.ikram,
      values: autoValuesOf(d.date, d.z, { count: 0, total: 0, note: null }, null, ANA_PARA_BICIMI, device),
      missing: [],
      report: "auto",
      corrected: false,
      yesterday: { date: "2026-10-25", zTotal: 3_000 },
      lastWeek: { date: "2026-10-19", zTotal: null },
      online: null,
      link: `https://ladmin.laffogato.net/panel/kasa?gun=${d.date}`,
      bankPos: d.bankPos ?? null,
      okc: d.okc ?? null,
      detail,
      ...o,
    });
    sabit(`${ad}/gun-sonu-eposta`, {
      raporlu: renderDayEnd(mail({})),
      raporsuz: renderDayEnd(mail({ values: null, report: "none" })),
    });
  });

  test(`kafe sabit (${ad}): Kasa raporu metni (personel ve yönetici)`, () => {
    const d = oku(body);
    const day = asilposDayOf(d.z, RECEIVED, ANA_PARA_BICIMI, d.offDevice ?? null, d.okc ?? null);
    const form = { ...formOf(d.date, day.prefill.values as Record<string, { value: number | string }>), cashOutNote: "Bim, teslim (Ali)" };
    const meta = {
      by: "AsilPOS (otomatik)",
      branchName: ad === "tuzla" ? "Tuzla" : "Marina",
      kasa: "AsilPOS" as const,
      cashOuts: OUTS.map((o) => ({ ...o, photo: false })),
      cardExtra: day.cardExtra,
      offDevice: day.offDevice,
      unreceipted: unreceiptedCashOut(form.cashOut, OUTS, day.till, d.date).unreceipted || null,
      para: ANA_PARA_BICIMI,
    };
    sabit(`${ad}/kasa-raporu-metni`, { personel: cashReportText(form, meta, "staff"), yonetici: cashReportText(form, meta, "admin") });
  });
}

test("kafe sabit: Satışlar'ın bandı (AsilPOS ayı ve geçiş ayı)", () => {
  const ay = asilposMonthStatus({
    month: "2026-11",
    switchDay: "2026-10-01",
    today: "2026-11-23",
    modpos: null,
    asilpos: { days: 22, last: "2026-11-22" },
    kasaDays: ["2026-11-21", "2026-11-22"],
    asilposDates: ["2026-11-21", "2026-11-22"],
    linesVsZ: [
      { date: "2026-11-21", lines: 18_000, z: 18_000 },
      { date: "2026-11-22", lines: 20_000, z: 20_000 },
    ],
  });
  const gecis = asilposMonthStatus({
    month: "2026-11",
    switchDay: "2026-11-15",
    today: "2026-11-23",
    modpos: { lines: 40, revenue: 120_000, through: "2026-11-14" },
    modposZ: 118_000,
    modposDiscounts: 1_000,
    asilpos: { days: 8, last: "2026-11-22" },
    linesVsZ: [{ date: "2026-11-22", lines: 20_000, z: 20_000 }],
  });
  sabit("satislar-bandi", {
    ay: { st: ay, notlar: ay && asilposMonthNotes(ay, "2026-10-01") },
    gecis: { st: gecis, notlar: gecis && asilposMonthNotes(gecis, "2026-11-15") },
  });
});
