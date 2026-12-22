// ModPOS kasa föyü ay rakamına yedek (docs/arsiv/MODPOS-API.md › Ay rakamına yedek; src/lib/cash-month.ts): ayar açıkken kasa
// raporu (ve AsilPOS gün sonu) olmayan günün kapanmış föyü ayın açık gün, ciro, ödenmez ve kart payına girer; gün yine
// "rapor yok" sayılır, rapor ve AsilPOS kazanır, indirim bilinmez, raporlar başlamadan önceki föy günleri eksik aranmaz.
// ModPOS satırı yokken (ayar kapalı) çıktı bugünküyle birebir aynıdır: altın dosya
// (tests/fixtures/ay-bilgisi-modpossuz.golden.json) değişiklikten önceki kodun aynı senaryolardaki çıktısıdır.
//
// Çalıştırma: npx tsx --test tests/modpos-ay.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { kasaHint } from "../src/app/panel/satislar/sales-logic";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset, MonthField, TillMonth } from "../src/lib/calc/types";
import * as lib from "../src/lib/cash-month";
import { isReportRow, kasaMonthLine, kasaValues, missingSentence, modposRunStart, partialSentence, resolveMonth, tillMonths, type MonthEntry, type TillRow } from "../src/lib/cash-month";
import { addDays } from "../src/lib/reminders";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
/** Bölünmez boşluk (₺ ve gün-ay arası) düz boşluğa */
const plain = (s: string | null) => (s ?? "").replace(/ /g, " ");

const row = (date: string, o: Partial<TillRow> = {}): TillRow => ({ date, zTotal: 10_000, card: 7_000, mealCard: 1_000, discounts: null, offRevenue: null, ...o });
/** Föyün yedek satırı (cash-reports.ts modposTillRow'un biçimi): indirim yok */
const foy = (date: string, o: Partial<TillRow> = {}): TillRow => row(date, { zTotal: 8_000, card: 5_000, mealCard: 1_000, offRevenue: 50, receipts: 40, ...o, discounts: null, source: "modpos" });
const range = (from: string, to: string, make: (d: string) => TillRow, skip: string[] = []) => {
  const out: TillRow[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (!skip.includes(d)) out.push(make(d));
  return out;
};
const entry = (month: string, o: Partial<MonthEntry> = {}): MonthEntry => ({ month, openDays: null, posRevenue: null, discounts: null, offRevenue: null, cardShare: null, note: null, ...o });

// ---------------------------------------------------------------- Ayar kapalı: bugünküyle birebir aynı

type Hint = (f: MonthField, kasa: { values: Record<MonthField, number | null>; till: TillMonth } | null, mode: "kasa" | "elle", typed: string) => string | null;
type Lib = Pick<typeof lib, "tillMonths" | "missingSentence" | "partialSentence" | "kasaMonthLine" | "resolveMonth" | "kasaValues" | "resolveMonths">;

/**
 * ModPOS satırı olmayan senaryolar (rapor, AsilPOS yedek satırı, onay bekleyen, kapalı işaretli, ilk ay, tek satır…) ve
 * her ayın bütün metinleri. Altın dosya bu işlevin değişiklikten önceki kodla (8aef74b) çıktısıdır
 */
function scenarios(l: Lib, hint: Hint): Record<string, string> {
  type Row = TillRow;
  const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const r = (date: string, o: Partial<Row> = {}): Row => ({ date, zTotal: 10_000, card: 7_000, mealCard: 1_000, discounts: null, offRevenue: null, ...o });
  const span = (from: string, to: string, o: (d: string) => Partial<Row> = () => ({}), skip: string[] = []) => {
    const out: Row[] = [];
    for (let d = from; d <= to; d = add(d, 1)) if (!skip.includes(d)) out.push(r(d, o(d)));
    return out;
  };
  const e = (month: string, o: Partial<MonthEntry> = {}): MonthEntry => ({ month, openDays: null, posRevenue: null, discounts: null, offRevenue: null, cardShare: null, note: null, ...o });
  const disc = (d: string) => ({ discounts: d <= "2026-11-12" ? 100 : null, offRevenue: d <= "2026-11-15" ? 50 : null });
  const cases: Record<string, Parameters<Lib["tillMonths"]>> = {
    tamAy: [span("2026-11-01", "2026-11-30", disc, ["2026-11-05", "2026-11-12", "2026-11-20"]), "2026-12-10"],
    kasaSayfasi: [span("2026-11-01", "2026-11-30", disc, ["2026-11-05"]), "2026-12-10", "2026-10-20"],
    ilkAy: [[...span("2026-10-20", "2026-10-31"), ...span("2026-11-01", "2026-11-17", disc)], "2026-11-17"],
    asilpos: [
      [r("2026-11-01"), r("2026-11-02"), r("2026-11-02", { zTotal: 99_999, source: "asilpos" }), r("2026-11-03", { zTotal: 6_000, card: 3_000, discounts: 120, source: "asilpos" })],
      "2026-11-05",
      "2026-11-01",
    ],
    bekleyenKapali: [
      [r("2026-11-01"), r("2026-11-02"), r("2026-11-03", { zTotal: 0, card: 0, mealCard: 0, receipts: 0, source: "asilpos" }), r("2026-11-05"), r("2026-11-06", { zTotal: 500, card: 0, receipts: 3, source: "asilpos" })],
      "2026-11-08",
      null,
      ["2026-11-04"],
      ["2026-11-03", "2026-11-06"],
    ],
    yalnizAsilpos: [[r("2026-11-10", { source: "asilpos", receipts: 20 }), r("2026-11-12", { source: "asilpos", receipts: 5 })], "2026-11-13"],
    tekSatir: [[r("2026-11-07", { zTotal: 0, card: 0, mealCard: 0 })], "2026-11-07", null],
    ayniGunIkiRapor: [[r("2026-11-01"), r("2026-11-01", { zTotal: 5_000 }), r("2026-11-02")], "2026-11-02"],
    asilposRapordanOnce: [[r("2026-10-30", { source: "asilpos" }), r("2026-10-31", { source: "asilpos", zTotal: 0, receipts: 0 }), ...span("2026-11-01", "2026-11-03")], "2026-11-03", undefined, [], ["2026-10-31"]],
    bos: [[], "2026-11-30"],
  };
  const out: Record<string, string> = {};
  for (const [name, args] of Object.entries(cases)) {
    const tills = l.tillMonths(...args);
    const texts = tills.map((t) => {
      const m = t.month;
      const infos = [undefined, e(m, { openDays: 25, posRevenue: 310_000 }), e(m, { posRevenue: 310_000 }), e(m, { openDays: 20 })].map((x) => l.resolveMonth(m, x, t));
      return {
        missing: l.missingSentence(t),
        partial: t.partialFrom ? l.partialSentence(t) : null,
        lines: infos.map((i) => l.kasaMonthLine(i, ANA_PARA_BICIMI)),
        values: l.kasaValues(t),
        hints: (["openDays", "posRevenue", "discounts", "offRevenue", "cardShare"] as const).flatMap((f) => [hint(f, infos[0].kasa ?? null, "kasa", ""), hint(f, infos[1].kasa ?? null, "elle", "5")]),
      };
    });
    out[name] = JSON.stringify({ tills, texts, months: l.resolveMonths([e("2026-11", { note: "not" })], tills) });
  }
  return out;
}

test("ayar kapalı (eski kasa satırı yok): ay bilgisi, metinler ve ipuçları değişiklikten öncekiyle birebir aynı (altın dosya)", () => {
  const golden = JSON.parse(read("tests/fixtures/ay-bilgisi-modpossuz.golden.json")) as Record<string, string>;
  const now = scenarios(lib, (f, k, m, t) => kasaHint(f, k, m, t, ANA_PARA_BICIMI));
  assert.deepEqual(Object.keys(now), Object.keys(golden));
  for (const k of Object.keys(golden)) assert.equal(now[k], golden[k], k);
  // Yeni parametre (ilk kasa raporu) ModPOS yokken ilk satırla aynı günü verince de aynı
  const rows = range("2026-11-01", "2026-11-30", (d) => row(d), ["2026-11-05"]);
  assert.deepEqual(tillMonths(rows, "2026-12-01", "2026-10-20", undefined, undefined, "2026-10-20"), tillMonths(rows, "2026-12-01", "2026-10-20"));
  assert.deepEqual(tillMonths(rows, "2026-12-01", undefined, undefined, undefined, "2026-11-01"), tillMonths(rows, "2026-12-01"));
  // Alan yalnız föy günü varken
  assert.equal("modpos" in tillMonths(rows, "2026-12-01")[0], false);
});

test("isReportRow: kaynağı olmayan satır kasa raporu; AsilPOS ve eski kasa yedek satırları değil", () => {
  assert.equal(isReportRow(row("2026-11-01")), true);
  assert.equal(isReportRow(row("2026-11-01", { source: "asilpos" })), false);
  assert.equal(isReportRow(foy("2026-11-01")), false);
});

// ---------------------------------------------------------------- Föy günü aya girer, gün "rapor yok" kalır

test("föy günü ciroya, açık güne, kart payına ve ödenmeze girer; gün yine eksik, 'Eski kasa kaydından sayıldı'", () => {
  const rows = [row("2026-11-01", { discounts: 100, offRevenue: 20 }), foy("2026-11-02"), row("2026-11-03", { discounts: 100, offRevenue: 30 })];
  const [m] = tillMonths(rows, "2026-11-03", "2026-10-16");
  assert.equal(m.reported, 2, "yalnız kasa raporları");
  assert.equal(m.posRevenue, 28_000);
  assert.equal(m.openDays, 3);
  assert.equal(m.cardShare, Math.round(((8_000 + 8_000 + 6_000) / 28_000) * 10_000) / 10_000);
  assert.equal(m.bankShare, Math.round(((7_000 + 7_000 + 5_000) / 28_000) * 10_000) / 10_000, "banka payı föyün KREDI_KARTI'sıyla");
  assert.equal(m.offRevenue, 100);
  assert.equal(m.offDays, 3);
  // Föyde indirim yok: o günün indirimi bilinmez, ay yalnız girilen günlerden
  assert.equal(m.discounts, 200);
  assert.equal(m.discountDays, 2);
  assert.deepEqual(m.missing, ["2026-11-02"]);
  assert.deepEqual(m.modpos, ["2026-11-02"]);
  assert.equal("asilpos" in m, false);
  assert.equal(m.lastDate, "2026-11-03");
  assert.equal(plain(missingSentence(m)), "1 gün rapor yok: 2 Kasım. Ciro ve açık gün bu günlerde eski kasa kaydından sayıldı.");
  // Bir kısmı föyden
  const [some] = tillMonths([row("2026-11-01"), foy("2026-11-02")], "2026-11-04", "2026-10-16");
  assert.equal(plain(missingSentence(some)), "3 gün rapor yok: 2, 3, 4 Kasım. 1 günün cirosu eski kasa kaydından sayıldı; ötekiler açıksanız ciro ve açık gün eksik kalır.");
  // Satışlar'ın ipucu: payda raporlu gün + föy günü
  const info = resolveMonth("2026-11", undefined, m);
  assert.equal(kasaHint("posRevenue", info.kasa!, "kasa", "", ANA_PARA_BICIMI), "Kasa raporlarından (2 gün + eski kasa kaydından 1 gün). Değiştirmek için dokunun.");
  assert.equal(kasaHint("discounts", info.kasa!, "kasa", "", ANA_PARA_BICIMI), "Kasa raporlarından (2 / 3 günde girildi). Değiştirmek için dokunun.");
  assert.equal(kasaHint("offRevenue", info.kasa!, "kasa", "", ANA_PARA_BICIMI), "Kasa raporlarından (3 / 3 günde girildi). Değiştirmek için dokunun.");
});

test("aynı gün: rapor föyü, AsilPOS gün sonu föyü yener (rapor > AsilPOS > eski kasa)", () => {
  const [byReport] = tillMonths([row("2026-11-01"), foy("2026-11-01", { zTotal: 99_999 })], "2026-11-01", "2026-11-01");
  assert.equal(byReport.posRevenue, 10_000);
  assert.equal(byReport.reported, 1);
  assert.deepEqual(byReport.missing, []);
  assert.equal("modpos" in byReport, false);
  const [byAsilpos] = tillMonths([row("2026-11-01"), row("2026-11-02", { zTotal: 6_000, source: "asilpos" }), foy("2026-11-02", { zTotal: 99_999 })], "2026-11-02", "2026-11-01");
  assert.equal(byAsilpos.posRevenue, 16_000);
  assert.deepEqual(byAsilpos.asilpos, ["2026-11-02"]);
  assert.equal("modpos" in byAsilpos, false);
  assert.equal(plain(missingSentence(byAsilpos)), "1 gün rapor yok: 2 Kasım. Ciro ve açık gün bu günlerde AsilPOS'un gün sonundan sayıldı.");
  // Geçiş ayı: geçiş gününden önce föy, sonra AsilPOS
  const [both] = tillMonths([row("2026-11-01"), foy("2026-11-02"), row("2026-11-03", { source: "asilpos" })], "2026-11-04", "2026-10-16");
  assert.deepEqual([both.asilpos, both.modpos], [["2026-11-03"], ["2026-11-02"]]);
  assert.equal(
    plain(missingSentence(both)),
    "3 gün rapor yok: 2, 3, 4 Kasım. 1 günün cirosu AsilPOS'un gün sonundan, 1 günün cirosu eski kasa kaydından sayıldı; ötekiler açıksanız ciro ve açık gün eksik kalır.",
  );
  const [all] = tillMonths([row("2026-11-01"), foy("2026-11-02"), row("2026-11-03", { source: "asilpos" })], "2026-11-03", "2026-10-16");
  assert.equal(plain(missingSentence(all)), "2 gün rapor yok: 2, 3 Kasım. Ciro ve açık gün bu günlerde AsilPOS'un gün sonundan ve eski kasa kaydından sayıldı.");
});

// ---------------------------------------------------------------- Raporlardan önceki föy günleri

/** Föyler 1 Temmuz'dan (5 Ekim'in föyü yok), kasa raporları 16 Ekim'den (20 Ekim'in raporu yok); 1 Kasım raporsuz, föylü */
function history(): TillRow[] {
  return [
    ...range("2026-07-01", "2026-10-15", (d) => foy(d)),
    ...range("2026-10-16", "2026-10-31", (d) => row(d), ["2026-10-20"]),
    foy("2026-11-01"),
    row("2026-11-02"),
  ];
}

test("raporlar başlamadan önceki föy günleri eksik aranmaz; ilk ay (partialFrom) ilk satırdan; sonrası yine eksik", () => {
  // Veri kümesinin çağrısı (bütün satırlar, ilk gün satırlardan)
  const months = tillMonths(history(), "2026-11-02");
  assert.deepEqual(
    months.map((m) => m.month),
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"],
  );
  const [jul, , sep, oct, nov] = months;
  assert.equal(jul.partialFrom, null, "föyler ayın 1'inden: Temmuz tam");
  assert.deepEqual(jul.missing, [], "raporlar başlamadan: eksik aranmaz");
  assert.equal(jul.reported, 0);
  assert.equal(jul.modpos?.length, 31);
  assert.equal(jul.openDays, 31);
  assert.equal(jul.posRevenue, 248_000);
  assert.deepEqual(sep.missing, []);
  // Ekim: 1–15 föy, 16'dan raporlar; eksik yalnız 16 Ekim'den
  assert.equal(oct.partialFrom, null);
  assert.equal(oct.from, "2026-10-01");
  assert.deepEqual(oct.missing, ["2026-10-20"]);
  assert.equal(oct.reported, 15);
  assert.equal(oct.modpos?.length, 15);
  assert.equal(oct.posRevenue, 15 * 10_000 + 15 * 8_000);
  assert.equal(plain(missingSentence(oct)), "1 gün rapor yok: 20 Ekim. O günler açıksanız ciro ve açık gün eksik kalır.");
  // Toplamlar uygulanır (ay tam), Satışlar'daki satır kaç günün föyden geldiğini söyler
  assert.equal(kasaValues(oct).posRevenue, oct.posRevenue);
  assert.equal(kasaMonthLine(resolveMonth("2026-10", undefined, oct), ANA_PARA_BICIMI), "Bu ayın açık gün ve cirosu kasa raporlarından (15 gün eski kasa kaydından sayıldı)");
  assert.equal(kasaMonthLine(resolveMonth("2026-07", undefined, jul), ANA_PARA_BICIMI), "Bu ayın açık gün ve cirosu eski kasa kaydından");
  assert.equal(plain(kasaMonthLine(resolveMonth("2026-07", entry("2026-07", { openDays: 30, posRevenue: 250_000 }), jul), ANA_PARA_BICIMI)), "Bu ayın açık gün ve cirosu elle girildi (eski kasa kaydında 31 gün, 248.000 ₺)");
  assert.equal(
    plain(kasaMonthLine(resolveMonth("2026-10", entry("2026-10", { openDays: 30, posRevenue: 250_000 }), oct), ANA_PARA_BICIMI)),
    "Bu ayın açık gün ve cirosu elle girildi (kasa raporlarında 30 gün, 270.000 ₺; 15 günü eski kasa kaydından)",
  );
  assert.equal(kasaMonthLine(resolveMonth("2026-10", entry("2026-10", { posRevenue: 250_000 }), oct), ANA_PARA_BICIMI), "Bu ayın açık günü kasa raporlarından (15 gün eski kasa kaydından sayıldı), cirosu elle girildi");
  // İlk rapordan sonraki raporsuz föy günü eksiktir
  assert.deepEqual(nov.missing, ["2026-11-01"]);
  assert.equal(plain(missingSentence(nov)), "1 gün rapor yok: 1 Kasım. Ciro ve açık gün bu günlerde eski kasa kaydından sayıldı.");

  // Kasa sayfasının çağrısı (yalnız ayın satırları; ilk satır ve ilk kasa raporu ayrı) aynı sonucu verir
  for (const month of ["2026-07", "2026-10", "2026-11"]) {
    const own = history().filter((r) => r.date.slice(0, 7) === month);
    const [kasa] = tillMonths(own, "2026-11-02", "2026-07-01", undefined, undefined, "2026-10-16");
    const full = months.find((m) => m.month === month)!;
    assert.deepEqual(kasa, full, month);
    assert.equal(kasaMonthLine(resolveMonth(month, undefined, kasa), ANA_PARA_BICIMI), kasaMonthLine(resolveMonth(month, undefined, full), ANA_PARA_BICIMI), month);
  }
});

test("raporlar başlamadan önceki föylerde boşluk: öncesi sayılmaz, ilk ay boşluktan sonra yarım; tek tek elle çekilmiş eski gün ayı tam yapmaz", () => {
  // 5 Ekim'in föyü yok (alınamadı): Temmuz–4 Ekim sayılmaz, Ekim 6'dan yarım (toplamı uygulanmaz)
  const gap = [...range("2026-07-01", "2026-10-15", (d) => foy(d), ["2026-10-05"]), ...range("2026-10-16", "2026-10-31", (d) => row(d))];
  const months = tillMonths(gap, "2026-10-31");
  assert.deepEqual(months.map((m) => m.month), ["2026-10"]);
  assert.equal(months[0].partialFrom, "2026-10-06");
  assert.equal(kasaValues(months[0]).posRevenue, null);
  assert.equal(plain(partialSentence(months[0])), "Eski kasa kayıtları 6 Ekim'den itibaren var; bu ayın ciro, açık gün, indirim ve ödenmezi elle girilir. Kartlı oran kasadan.");
  // Boşluk satışsız kapalı günse (sıfır satır) kesinti yok
  const closedGap = gap.concat(foy("2026-10-05", { zTotal: 0, card: 0, mealCard: 0, offRevenue: 0, receipts: 0 }));
  const all = tillMonths(closedGap, "2026-10-31");
  assert.deepEqual(all.map((m) => m.month), ["2026-07", "2026-08", "2026-09", "2026-10"]);
  assert.equal(all[3].partialFrom, null);
  assert.equal(all[3].openDays, 14 + 16);
  // Elle çekilmiş tek eski gün (1 Haziran) + 20 Ekim'den raporlar: Haziran sayılmaz, Ekim bugünkü gibi yarım
  const odd = [foy("2026-06-01"), ...range("2026-10-20", "2026-10-31", (d) => row(d))];
  const [oct] = tillMonths(odd, "2026-10-31");
  assert.equal(oct.month, "2026-10");
  assert.equal(oct.partialFrom, "2026-10-20");
  assert.equal(kasaValues(oct).posRevenue, null);
  // Yalnız bir ayın satırlarını veren çağıran (Kasa) başını verir: aynı sonuç
  assert.equal(modposRunStart(odd.filter((r) => r.source === "modpos").map((r) => r.date), "2026-10-20"), "2026-10-20");
  assert.deepEqual(tillMonths(odd.filter((r) => r.date.startsWith("2026-06")), "2026-10-31", "2026-10-20", undefined, undefined, "2026-10-20", "2026-10-20"), []);
});

test("föyler geriye doğru tamamlanırken ilk ay yarım: 'Eski kasa kayıtları … itibaren var'; yalnız föy varken eksik aranmaz", () => {
  const rows = [...range("2026-09-12", "2026-09-30", (d) => foy(d)), ...range("2026-10-01", "2026-10-03", (d) => row(d))];
  const [sep, oct] = tillMonths(rows, "2026-10-03");
  assert.equal(sep.partialFrom, "2026-09-12");
  assert.equal(kasaValues(sep).posRevenue, null, "toplam ayın yalnız bir kısmı: uygulanmaz");
  assert.equal(plain(partialSentence(sep)), "Eski kasa kayıtları 12 Eylül'den itibaren var; bu ayın ciro, açık gün, indirim ve ödenmezi elle girilir. Kartlı oran kasadan.");
  assert.equal(plain(kasaMonthLine(resolveMonth("2026-09", undefined, sep), ANA_PARA_BICIMI)), "Eski kasa kayıtları 12 Eylül'den itibaren var; bu ayın açık gün ve cirosu elle girilir");
  assert.equal(oct.partialFrom, null);
  // Kasa raporlarıyla başlayan ilk ayın metni değişmez
  const [first] = tillMonths(range("2026-10-20", "2026-10-31", (d) => row(d)), "2026-10-31");
  assert.equal(plain(partialSentence(first)), "Kasa raporları 20 Ekim'de başladı; bu ayın ciro, açık gün, indirim ve ödenmezi elle girilir. Kartlı oran kasadan.");
  // Hiç kasa raporu (ve AsilPOS) yokken eksik gün aranmaz
  // Yalnız föy varken de kesintisiz kısım: 2 Eylül'ün föyü yok, 1 Eylül sayılmaz
  const [only] = tillMonths([foy("2026-09-01"), foy("2026-09-03")], "2026-09-30");
  assert.deepEqual(only.missing, []);
  assert.deepEqual(only.modpos, ["2026-09-03"]);
  assert.equal(only.partialFrom, "2026-09-03");
  assert.deepEqual(tillMonths([foy("2026-09-01")], "2026-09-30", undefined, undefined, undefined, null)[0].missing, []);
});

test("kapalı işaretli gün yalnız satışlı föyle 'rapor yok' olur; satışsız föy kapalı kalır", () => {
  const idle = foy("2026-11-02", { zTotal: 0, card: 0, mealCard: 0, offRevenue: 0, receipts: 0 });
  const [shut] = tillMonths([row("2026-11-01"), idle, row("2026-11-03")], "2026-11-03", "2026-11-01", [], ["2026-11-02"]);
  assert.deepEqual(shut.missing, []);
  assert.deepEqual(shut.closed, ["2026-11-02"]);
  assert.equal(shut.openDays, 2, "satışsız föy açık gün değil");
  assert.equal(plain(missingSentence(shut)), "1 gün kapalı işaretli: 2 Kasım.");
  for (const sold of [{ zTotal: 4_000, receipts: 12 }, { zTotal: 0, receipts: 3 }]) {
    const [m] = tillMonths([row("2026-11-01"), foy("2026-11-02", sold), row("2026-11-03")], "2026-11-03", "2026-11-01", [], ["2026-11-02"]);
    assert.deepEqual(m.missing, ["2026-11-02"]);
    assert.deepEqual(m.closed, []);
  }
});

test("föy günlerinin indirimi bilinmez: yalnız föylü ayda indirim boş, varsayılan 0 ve kaynağı 'none'", () => {
  const [jul] = tillMonths(range("2026-07-01", "2026-07-31", (d) => foy(d)), "2026-08-01");
  assert.equal(jul.discounts, null);
  assert.equal(jul.discountDays, 0);
  assert.equal(jul.offRevenue, 31 * 50);
  const info = resolveMonth("2026-07", undefined, jul);
  assert.deepEqual([info.discounts, info.sources?.discounts], [0, "none"]);
  assert.deepEqual([info.posRevenue, info.sources?.posRevenue, info.openDays, info.offRevenue], [248_000, "kasa", 31, 1_550]);
  assert.equal(kasaHint("posRevenue", info.kasa!, "kasa", "", ANA_PARA_BICIMI), "Eski kasa kaydından (31 gün). Değiştirmek için dokunun.");
  assert.equal(kasaHint("offRevenue", info.kasa!, "kasa", "", ANA_PARA_BICIMI), "Eski kasa kaydından (31 / 31 günde girildi). Değiştirmek için dokunun.");
  assert.equal(kasaHint("discounts", info.kasa!, "kasa", "", ANA_PARA_BICIMI), null, "indirim kasadan gelmez");
  // Motor: Gelir-gider'in POS komisyonu föyün banka kartı payıyla (kart ÷ ciro; yemek kartı hariç, E-43)
  const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
  const ds: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
  const [nov] = tillMonths(range("2026-11-01", "2026-11-30", (d) => foy(d)), "2026-12-01");
  const model = createModel({ ...ds, months: [...ds.months, resolveMonth("2026-11", undefined, nov)] });
  assert.deepEqual(model.cardShareOf("2026-11"), { rate: 0.75, source: "kasa" });
  assert.equal(model.bankShareOf("2026-11").rate, 0.625);
});

// ---------------------------------------------------------------- Kaynak: yükleyici ve çağıranlar

test("kaynak: yedek kapalıyken föy tablosu okunmaz; yükleyici rapor > AsilPOS > eski kasa; rapor sınaması tek yerden", () => {
  const loader = read("src/server/data/cash-reports.ts");
  // Ayarın kapsamı tek yerde (modposFallbackSheets): ay satırları da Bugün'ün şube kartı da oradan okur (denetim 13 Kasım
  // HM-09)
  assert.match(loader, /export async function modposTillRows\([\s\S]*?\): Promise<TillRow\[\]> \{\n\s+return \(await modposFallbackSheets\(db, from, to\)\)\.flatMap\(\(sh\) => modposTillRow\(sh\) \?\? \[\]\);/);
  const fn = loader.slice(loader.indexOf("export async function modposFallbackSheets("));
  assert.ok(fn.indexOf("if (fallback === null) return [];") > 0);
  assert.ok(fn.indexOf("if (fallback === null) return [];") < fn.indexOf("await loadModposSheets("), "ayar okunmadan föy okunmaz");
  // Geçiş gününden önce; geçiş günü yalnız AsilPOS'un şubesinin föyünü keser (ModPOS'ta kalan şube sayılmaya devam eder)
  assert.match(fn, /sheets\.filter\(\(sh\) => fallback\.branches\.has\(sh\.branchId\) && !isAsilposDay\(sh\.day, switchDayFor\(fallback\.switchDays, sh\.branchId\)\)\)/, "anahtarı açık şubenin, geçiş gününden önce, şube şube");
  const first = loader.slice(loader.indexOf("export async function firstModposTillDay("));
  assert.ok(first.indexOf("if ((await modposFallbackSwitch(db)) === null) return null;") > 0);
  assert.ok(first.indexOf("if ((await modposFallbackSwitch(db)) === null) return null;") < first.indexOf("modposTillRows(db)"), "ayar okunmadan föy okunmaz");
  const scope = loader.slice(loader.indexOf("async function modposFallbackSwitch("));
  // Anahtar şube başına (şube ayarı modpos): hiçbir şubede açık değilse föy tablosu okunmaz
  assert.match(scope, /const branches = await modposFallbackBranches\(db\);\s+if \(!branches\.size\) return null;/);
  assert.match(scope, /return \{ switchDays: await loadSwitchDays\(db\), branches \};/);
  assert.match(loader, /if \(sheet\.state === "ACIK"\) return null;/);
  assert.match(loader, /sheet\.state === "BOS" && !\(z && z\.foysuz && z\.zTotal > 0\)/);
  // Kesinleşmiş satışsız gün sıfır satır (kesintisiz sayımda kapalı gün boşluk değil)
  assert.match(
    loader,
    /return sheet\.final \? \{ date: sheet\.day, branchId: sheet\.branchId, zTotal: 0, card: 0, mealCard: 0, discounts: null, offRevenue: 0, receipts: 0, payments: 0, source: "modpos" \} : null;/,
  );
  // tillRows raporlardan önceki föyleri kesintisiz kısma indirir, şube şube (her şubenin föyleri kendi ilk raporuyla)
  assert.match(loader, /const runFrom = modposRunStarts\(modpos, \[\.\.\.reports, \.\.\.asilpos\]\);/);
  assert.match(loader, /out\.set\(b, modposRunStart\(modpos\.filter\(\(r\) => \(r\.branchId \?\? ""\) === b\)\.map\(\(r\) => r\.date\), first\)\);/);
  assert.match(loader, /discounts: null,\n\s+offRevenue: z\.offRevenue,\n\s+receipts: z\.receipts,/);
  // Föyün satırı ciroya dahil ödemelerini de taşır: ödenmez Z toplamının içindeyse aya girmez (src/lib/cash-revenue.ts)
  assert.match(loader, /payments: kurus\(z\.cash \+ z\.card \+ z\.mealCard \+ z\.online \+ z\.other\),\n\s+source: "modpos",/);
  assert.match(loader, /asilposTillRows\(db\),\n\s+modposTillRows\(db\),\n\s+\]\);/);
  // Rapor sınaması: `source !== "asilpos"` kalmadı (ModPOS satırını rapor sanardı)
  for (const f of ["src/lib/cash-month.ts", "src/server/data/dataset.ts", "src/server/data/cash-reports.ts"]) assert.doesNotMatch(read(f), /r\.source !== "asilpos"/, f);
  const dataset = read("src/server/data/dataset.ts");
  assert.match(dataset, /till\.filter\(\(r\) => isReportRow\(r\) \|\| r\.zTotal > 0 \|\| \(r\.receipts \?\? 0\) > 0\)/, "kapalı gün: satışlı yedek de açar");
  // Satış dönemi de ilk rapordan arar; şube görünümünde şubenin açılışıyla (denetim 21 Kasım #21)
  assert.match(dataset, /upto, firstEver, undefined, undefined, firstReport, undefined, opened, posFroms, baslangic\)\[0\] \?\? null/, "satış dönemi de ilk rapordan arar");
  // Kasa'nın ay satırı Gelir-gider'le aynı satırlar ve ilk günle
  const page = read("src/app/panel/kasa/page.tsx");
  assert.match(page, /modposTillRows\(getDb\(\), `\$\{month\}-01`, monthEnd\),\s*firstModposTillDay\(getDb\(\)\)/);
  // Şubenin açılışıyla (sonradan açılan şubenin açılış ayı yarım değil; denetim 21 Kasım #21)
  assert.match(page, /tillMonths\(\[\.\.\.monthReports, \.\.\.monthAsilpos, \.\.\.monthModpos\], addDays\(today, -1\), firstRow, undefined, undefined, firstEver \?\? undefined, firstModpos, opened, \{ froms: null, tills: posTillIds\(branchList\) \}\)/);
});
