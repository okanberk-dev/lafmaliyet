// Ay sonu kâr tahmini ve başabaş, saf hesap ve metinler (docs/planlar/ay-sonu-tahmini.md §15.1): yedi altın örnek kuruş
// duyarlığında (beklenen sayılar belgeden, koddan türetilmez) ve birim testleri. Bütün tutarlar uydurmadır.
// Çalıştırma: npx tsx --test tests/ay-sonu.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { aySonu, cutoffOf, halves, revenueOutlook, TILL_RECENT_DAYS, type AySonuNumbers, type BranchOutlook, type DayEstimate } from "../src/lib/calc/ay-sonu";
import { aySonuBell, aySonuBellId, aySonuBilgisi, aySonuBlocks, aySonuBreakdown, aySonuDayList, aySonuErken, aySonuHeader, aySonuNotes, aySonuWeekly } from "../src/lib/calc/ay-sonu-text";
import type { Month } from "../src/lib/calc/types";
import type { TillRow } from "../src/lib/cash-month";
import { addDays } from "../src/lib/reminders";

import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

const close = (a: number | null | undefined, b: number, msg: string, eps = 0.01) => {
  assert.ok(typeof a === "number" && Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
};
/** Metinlerdeki bölünmez boşluklar düz boşluk */
const plain = (s: string) => s.replace(/ /g, " ");

const MONTH = "2026-11";
const DIM = 30;
const KDV = 0.1;

// ---------------------------------------------------------------- Ortak geçmiş (§15.1 tablo)

/** Haftanın günlerinin son dört gözlemi (bin ₺, KDV dahil); 0 pazar */
const LAST_FOUR: Record<number, number[]> = {
  1: [18, 20, 22, 20],
  2: [18, 20, 22, 20],
  3: [18, 20, 22, 20],
  4: [24, 26, 25, 25],
  5: [28, 30, 32, 30],
  6: [38, 42, 40, 40],
  0: [45, 55, 50, 50],
};
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const row = (date: string, branchId: string, zTotal: number): TillRow => ({ date, branchId, zTotal, card: 0, mealCard: 0, discounts: null, offRevenue: null });

/**
 * Köklü şubenin satırları: veri kümesinin penceresinin başından kesime kadar her gün; haftanın her gününün en yeni dört
 * gününde tablodaki değerler, öncekilerde (yalnız pencerenin eski haftaları) başka bir tutar
 */
function settledRows(branchId: string, cutoff: string): TillRow[] {
  const out: TillRow[] = [];
  const seen: Record<number, number> = {};
  for (let d = cutoff, from = addDays(`${MONTH}-01`, -TILL_RECENT_DAYS); d >= from; d = addDays(d, -1)) {
    const w = weekday(d);
    const i = seen[w] ?? 0;
    seen[w] = i + 1;
    out.push(row(d, branchId, i < 4 ? LAST_FOUR[w][i] * 1000 : 99_000));
  }
  return out.reverse();
}

const MERKEZ = { id: "merkez", name: "Merkez", openedOn: "2025-01-01" };
/** 6. örneğin şubesi: 13 Kasım'da açıldı (ilk satış günü), gözlemler 14–20 Kasım */
const YENI = { id: "yeni", name: "Yeni", openedOn: "2026-11-13" };
const YENI_ROWS = [row("2026-11-13", "yeni", 12_000), ...[30, 25, 20, 20, 25, 30, 40].map((v, i) => row(`2026-11-${14 + i}`, "yeni", v * 1000))];

function outlookOf(cutoff: string, opts: { closed?: string[]; missing?: string[]; branches?: (typeof MERKEZ)[]; rows?: TillRow[] } = {}): BranchOutlook[] {
  const branches = opts.branches ?? [MERKEZ];
  return revenueOutlook({
    month: MONTH,
    branches,
    rows: opts.rows ?? settledRows("merkez", cutoff),
    switchDays: {},
    closedByBranch: opts.closed ? { merkez: opts.closed } : {},
    cutoffs: Object.fromEntries(branches.map((b) => [b.id, { cutoff, missing: opts.missing ?? [] }])),
  });
}

/** 1. örneğin bugüne kadarı (kesim 20 Kasım) */
const TODATE_1: AySonuNumbers["todate"] = {
  revenueKasa: 594_000,
  revenueNet: 540_000,
  site: 0,
  total: 540_000,
  cogs: 162_000,
  posCommission: 10_800,
  invoiceCommission: 0,
  fixed: 300_000,
  profit: 67_200,
  openDays: 20,
  prorationDays: 20,
  cutoffDay: 20,
  cogsMethod: "tahmin",
  cogsInfo: null,
};

function numbers(o: Partial<AySonuNumbers> & Pick<AySonuNumbers, "outlook" | "remainingDays">): AySonuNumbers {
  return {
    month: MONTH,
    dim: DIM,
    scope: { kind: "sube", id: "merkez", name: "Merkez" },
    todate: TODATE_1,
    fixedEnd: 450_000,
    shared: null,
    prev: null,
    estimates: [],
    siteRemaining: 0,
    kdv: KDV,
    target: null,
    ...o,
  };
}

// ---------------------------------------------------------------- Altın örnekler

test("§4.4 tablosu: haftanın günlerinin temkinli / orta / iyimser değerleri", () => {
  const expect: [number[], number, number, number][] = [
    [[18, 20, 22, 20], 19, 20, 21],
    [[24, 26, 25, 25], 24.5, 25, 25.5],
    [[28, 30, 32, 30], 29, 30, 31],
    [[38, 42, 40, 40], 39, 40, 41],
    [[45, 55, 50, 50], 47.5, 50, 52.5],
  ];
  for (const [obs, low, mid, high] of expect) assert.deepEqual(halves(obs), { low, mid, high }, obs.join(", "));
});

test("1. normal ay: kâr aralığı, başabaş, günde en az ve hedef kâr", () => {
  const outlook = outlookOf("2026-11-20");
  const a = aySonu(numbers({ outlook, remainingDays: 10, target: 150_000 }));
  assert.equal(a.state, "tahmin");
  assert.equal(a.quality, "iyi");
  close(a.remaining.kasa?.low, 302_500, "K temkinli");
  close(a.remaining.kasa?.mid, 315_000, "K orta");
  close(a.remaining.kasa?.high, 327_500, "K iyimser");
  close(a.ratios?.variable, 0.32, "v", 1e-9);
  close(a.ratios?.contribution, 0.68, "c", 1e-9);
  assert.equal(a.ratios?.source, "bu-ay");
  close(a.profit?.low, 104_200, "kâr temkinli");
  close(a.profit?.mid, 111_927.27, "kâr orta");
  close(a.profit?.high, 119_654.55, "kâr iyimser");
  close(a.breakEven?.remaining, 133_941.18, "K_0");
  close(a.breakEven?.kasaMonth, 727_941.18, "başabaş");
  close(a.breakEven?.perDay, 13_394.12, "günde en az");
  close(a.remaining.perDay?.mid, 31_500, "son 4 haftada bu günler");
  close(a.target?.remaining, 376_588.24, "K_hedef");
  close(a.target?.perDay, 37_658.82, "hedef için günde en az");
  assert.equal(a.target?.reached, false);
  assert.equal(a.alert, null);
  assert.deepEqual(a.notes, [], "uyarı yok");
  // Kartın metni 100 ₺'ye yuvarlı
  const blocks = aySonuBlocks(a);
  const display = (key: string) => plain(blocks.outlook!.rows.find((r) => r.key === key)!.display);
  assert.equal(display("kar"), "≈ 111.900 ₺");
  assert.equal(display("aralik"), "Temkinli ≈ 104.200 ₺ · İyimser ≈ 119.700 ₺");
  assert.equal(plain(blocks.breakEven!.rows.find((r) => r.key === "gunde")!.display), "≈ 13.400 ₺");
  assert.equal(plain(blocks.breakEven!.rows.find((r) => r.key === "gunde")!.sub!), "Son 4 haftada bu günler ≈ 31.500 ₺ / gün");
  assert.equal(plain(aySonuHeader(a).description), "Merkez · 20 Kasım itibarıyla · 10 gün kaldı");
  assert.equal(aySonuHeader(a).title, "Kasım ay sonu tahmini");
});

test("2. ay başı, az veri: oranlar geçen aydan, geçmiş geçen aydan", () => {
  const R = 90_000 / 1.1;
  const outlook = outlookOf("2026-11-03");
  const a = aySonu(
    numbers({
      outlook,
      remainingDays: 27,
      todate: { ...TODATE_1, revenueKasa: 90_000, revenueNet: R, total: R, cogs: 0.35 * R, posCommission: 0.02 * R, fixed: 45_000, profit: R - 0.37 * R - 45_000, openDays: 3, prorationDays: 3, cutoffDay: 3 },
      prev: { total: 1_000_000, revenueKasa: 1_100_000, revenueNet: 1_000_000, cogs: 300_000, posCommission: 20_000, invoiceCommission: 0 },
    }),
  );
  close(a.todate.profit, 6_545.45, "B");
  assert.equal(a.ratios?.source, "gecen-ay");
  close(a.ratios?.variable, 0.32, "v", 1e-9);
  assert.ok(a.notes.some((n) => n.code === "ay-basi"));
  close(a.remaining.kasa?.low, 769_000, "K temkinli");
  close(a.remaining.kasa?.mid, 800_000, "K orta");
  close(a.remaining.kasa?.high, 831_000, "K iyimser");
  close(a.profit?.low, 76_927.27, "kâr temkinli");
  close(a.profit?.mid, 96_090.91, "kâr orta");
  close(a.profit?.high, 115_254.55, "kâr iyimser");
  close(a.breakEven?.remaining, 644_558.82, "K_0");
  close(a.breakEven?.kasaMonth, 734_558.82, "başabaş");
  close(a.breakEven?.perDay, 23_872.55, "günde en az");
  assert.equal(a.alert, null, "kesim ayın 3'ü: zil ve haftalık madde yok");
});

test("3. kapalı günler: kalan günden düşer, sabit gider düşmez, gün gün listede kapalı", () => {
  const outlook = outlookOf("2026-11-20", { closed: ["2026-11-23", "2026-11-24"] });
  const a = aySonu(numbers({ outlook, remainingDays: 8 }));
  close(a.remaining.kasa?.low, 264_500, "K temkinli");
  close(a.remaining.kasa?.mid, 275_000, "K orta");
  close(a.remaining.kasa?.high, 285_500, "K iyimser");
  close(a.fixedEnd.engine, 450_000, "S_son değişmez");
  close(a.profit?.low, 80_709.09, "kâr temkinli");
  close(a.profit?.mid, 87_200, "kâr orta");
  close(a.profit?.high, 93_690.91, "kâr iyimser");
  close(a.breakEven?.remaining, 133_941.18, "K_0 aynı");
  close(a.breakEven?.perDay, 16_742.65, "günde en az (÷ 8)");
  const list = aySonuDayList(a);
  for (const d of ["2026-11-23", "2026-11-24"]) {
    const r = list.find((x) => x.date === d)!;
    assert.equal(r.display, "kapalı");
    assert.equal(r.value, null, "tutarsız");
  }
  assert.equal(list.filter((x) => x.value !== null).length, 8);
});

/** Elle kurulan bir şubenin kalanı: her gün aynı aralık */
function handOutlook(days: number, perDay: { low: number; mid: number; high: number }, o: Partial<BranchOutlook> = {}): BranchOutlook {
  const list: DayEstimate[] = Array.from({ length: days }, (_, i) => ({
    date: addDays("2026-11-21", i),
    branchId: o.branchId ?? "merkez",
    value: perDay,
    basis: "hafta-gunu",
    samples: 4,
    missing: false,
  }));
  return {
    branchId: "merkez",
    name: "Merkez",
    cutoff: "2026-11-20",
    observed: 56,
    state: "haftalik",
    days: list,
    closedAhead: [],
    total: { low: perDay.low * days, mid: perDay.mid * days, high: perDay.high * days },
    ...o,
  };
}

test("4. katkı payı negatif (Tümü): aralık küçükten büyüğe, başabaş yok, zil metni", () => {
  const a = aySonu(
    numbers({
      scope: { kind: "tumu" },
      outlook: [handOutlook(10, { low: 5_000, mid: 5_500, high: 6_000 })],
      remainingDays: 10,
      todate: { ...TODATE_1, revenueKasa: 110_000, revenueNet: 100_000, total: 100_000, cogs: 95_000, posCommission: 2_000, invoiceCommission: 5_000, fixed: 60_000, profit: -62_000 },
      fixedEnd: 90_000,
      prev: { total: 100_000, revenueKasa: 110_000, revenueNet: 100_000, cogs: 30_000, posCommission: 2_000, invoiceCommission: 4_000 },
    }),
  );
  close(a.ratios?.variable, 1.02, "v", 1e-9);
  close(a.ratios?.contribution, -0.02, "c", 1e-9);
  assert.equal(a.ratios?.commissionLag, false, "fatura komisyonu geçen ayınkinden yüksek: gecikme yok");
  close(a.remaining.kasa?.mid, 55_000, "K orta");
  close(a.profit?.low, -93_090.91, "kâr temkinli");
  close(a.profit?.mid, -93_000, "kâr orta");
  close(a.profit?.high, -92_909.09, "kâr iyimser");
  assert.equal(a.breakEven, null);
  const codes = a.notes.map((n) => n.code);
  assert.ok(codes.includes("katki-negatif") && codes.includes("zarar"), codes.join(", "));
  close(a.alert?.loss, 93_000, "zarar");
  assert.equal(a.alert?.perDay, null);
  assert.equal(a.alert?.step, 9);
  const bell = aySonuBell(a)!;
  assert.match(bell.body, /^Değişken maliyet cironun %102'si/);
  assert.equal(plain(bell.title), "Kasım böyle giderse zararla kapanır: ≈ −93.000 ₺");
  assert.equal(bell.id, "uyari-aysonu-2026-11-9");
  assert.equal(aySonuBlocks(a).breakEven, null, "başabaş bloğunun yerinde uyarı");
});

test("5. fatura eksik (Tümü): komisyon gecikmesi, her ay girilen harcama ve elle satırın tahmini", () => {
  const a = aySonu(
    numbers({
      scope: { kind: "tumu" },
      outlook: outlookOf("2026-11-20"),
      remainingDays: 10,
      todate: { ...TODATE_1, invoiceCommission: 1_080, fixed: 305_000, profit: 540_000 - 162_000 - 10_800 - 1_080 - 305_000 },
      fixedEnd: 455_000,
      estimates: [
        { key: "manual:su", label: "SU GİDERİ", amount: 4_000, source: "geçen ayın tutarı; bu ay yazılmadı" },
        { key: "expense:7", label: "Reklam", amount: 10_000, source: "geçen ayın tutarı; bu ay daha az girildi" },
      ],
      prev: { total: 1_000_000, revenueKasa: 1_100_000, revenueNet: 1_000_000, cogs: 300_000, posCommission: 20_000, invoiceCommission: 8_000 },
    }),
  );
  close(a.todate.profit, 61_120, "B");
  assert.equal(a.ratios?.commissionLag, true);
  close(a.ratios?.invoice, 0.008, "f", 1e-9);
  close(a.fixedEnd.commissionLag, 3_240, "E_kom");
  close(a.fixedEnd.total - a.fixedEnd.engine, 14_000, "E");
  close(a.ratios?.variable, 0.328, "v", 1e-9);
  close(a.ratios?.contribution, 0.672, "c", 1e-9);
  close(a.profit?.low, 78_680, "kâr temkinli");
  close(a.profit?.mid, 86_316.36, "kâr orta");
  close(a.profit?.high, 93_952.73, "kâr iyimser");
  close(a.breakEven?.remaining, 173_708.33, "K_0");
  close(a.breakEven?.kasaMonth, 767_708.33, "başabaş");
  close(a.breakEven?.perDay, 17_370.83, "günde en az");
  const codes = a.notes.map((n) => n.code);
  assert.ok(codes.includes("tahmini-gider") && codes.includes("komisyon-gecikme"), codes.join(", "));
  const notes = aySonuNotes(a);
  assert.equal(notes.find((n) => n.code === "tahmini-gider")!.title, "Henüz girilmedi, tahmin edildi: SU GİDERİ, Reklam");
  assert.equal(plain(notes.find((n) => n.code === "komisyon-gecikme")!.text), "Yemek kartı ve platform komisyonu geçen ayın oranıyla (%0,8) tamamlandı.");
  // Döküm toplamı orta tahmindir
  const bd = aySonuBreakdown(a);
  const total = bd.groups.flatMap((g) => g.rows).reduce((s, r) => s + r.amount, 0);
  close(total, 86_316.36, "döküm toplamı");
  close(bd.total, 86_316.36, "dökümün toplamı");
  // Genel bakış'ın rakamı İngilizce de: aynı tutarlar, kaydın adı dışında Türkçe kalmaz (docs/DIL.md)
  const en = aySonuBreakdown(a, "en");
  assert.deepEqual(bd, aySonuBreakdown(a, "tr"));
  assert.deepEqual(en.groups.map((g) => g.rows.map((r) => [r.key, r.amount])), bd.groups.map((g) => g.rows.map((r) => [r.key, r.amount])));
  assert.equal(en.title, "November month-end estimate");
  const metin = [en.title, en.description, en.totalLabel ?? "", aySonuBilgisi("en"), ...en.groups.flatMap((g) => [g.label ?? "", ...g.rows.flatMap((r) => [r.key === "expense:7" ? "" : r.label, r.sub ?? ""])])].filter(Boolean);
  assert.deepEqual(metin.filter((t) => turkceKalanlar(t, TURKCE_ASCII).length), []);
  assert.equal(metin.find((t) => t.startsWith("Variable costs")), "Variable costs 32.8%");
});

test("Genel bakış'ın ay sonu rakamı tahmin yokken nedenini kişinin dilinde söyler", () => {
  const a = { notes: [{ code: "erken", data: { n: 7 } }], scope: { kind: "sube", id: "merkez", name: "Merkez" } } as unknown as Parameters<typeof aySonuErken>[0];
  assert.equal(aySonuErken(a), "Henüz erken: 7 günlük kasa verisi var");
  assert.equal(aySonuErken(a, "en"), "Too early: till data for 7 days");
  assert.equal(aySonuErken({ ...a, notes: [] }), null);
});

test("6. yeni şube: 7 gözlem, henüz erken; başabaş aşıldı", () => {
  const outlook = revenueOutlook({
    month: MONTH,
    branches: [YENI],
    rows: YENI_ROWS,
    switchDays: {},
    closedByBranch: {},
    cutoffs: { yeni: { cutoff: "2026-11-20", missing: [] } },
  });
  assert.equal(outlook[0].observed, 7, "açılış günü (13 Kasım) hariç 14–20");
  assert.equal(outlook[0].state, "kaba");
  const a = aySonu(
    numbers({
      scope: { kind: "sube", id: "yeni", name: "Yeni" },
      outlook,
      remainingDays: 10,
      todate: { ...TODATE_1, revenueKasa: 220_000, revenueNet: 200_000, total: 200_000, cogs: 60_000, posCommission: 4_000, fixed: 48_000, profit: 88_000, openDays: 8, prorationDays: 8 },
      fixedEnd: 108_000,
    }),
  );
  assert.equal(a.state, "erken");
  assert.equal(a.profit, null);
  close(a.ratios?.variable, 0.32, "v (bu ayın oranı, 8 açık gün)", 1e-9);
  close(a.breakEven?.kasaMonth, 174_705.88, "başabaş");
  assert.equal(a.breakEven?.covered, true);
  assert.equal(a.breakEven?.remaining, 0);
  const notes = aySonuNotes(a);
  assert.equal(notes[0].code, "erken");
  assert.equal(notes[0].title, "Henüz erken: 7 günlük kasa verisi var");
  const blocks = aySonuBlocks(a);
  assert.equal(blocks.outlook, null, "tahmin bloğu yok");
  assert.equal(blocks.breakEven?.note, "Bu ayın sabit giderleri karşılandı; kalan her satış kâra yazar.");
  assert.equal(blocks.breakEven?.rows.find((r) => r.key === "basabas")?.badge, "aşıldı");
});

test("7. Tümü, şubelerden biri yeni: kaba tahmin, kalite az veri", () => {
  const outlook = outlookOf("2026-11-20", { branches: [MERKEZ, YENI], rows: [...settledRows("merkez", "2026-11-20"), ...YENI_ROWS] });
  const yeni = outlook.find((o) => o.branchId === "yeni")!;
  assert.equal(yeni.state, "kaba");
  close(yeni.days[0].value.low, 22_500, "yeni temkinli");
  close(yeni.days[0].value.mid, 25_000, "yeni orta");
  close(yeni.days[0].value.high, 31_250, "yeni iyimser");
  close(yeni.total.low, 225_000, "yeni K temkinli");
  close(yeni.total.mid, 250_000, "yeni K orta");
  close(yeni.total.high, 312_500, "yeni K iyimser");
  const a = aySonu(numbers({ scope: { kind: "tumu" }, outlook, remainingDays: 10 }));
  close(a.remaining.kasa?.low, 527_500, "Tümü K temkinli");
  close(a.remaining.kasa?.mid, 565_000, "Tümü K orta");
  close(a.remaining.kasa?.high, 640_000, "Tümü K iyimser");
  assert.equal(a.quality, "az-veri");
  const kaba = a.notes.find((n) => n.code === "kaba-sube");
  assert.deepEqual(kaba?.data, { name: "Yeni", n: 7 });
  assert.equal(aySonuNotes(a).find((n) => n.code === "kaba-sube")!.title, "Yeni yeni: kalan günleri kaba tahmin");
});

// ---------------------------------------------------------------- Birim testleri

test("§4.4 yarılar: n = 1, 2, 3, 4", () => {
  assert.deepEqual(halves([10]), { low: 10, mid: 10, high: 10 });
  assert.deepEqual(halves([20, 10]), { low: 10, mid: 15, high: 20 });
  assert.deepEqual(halves([40, 10, 20]), { low: 15, mid: 20, high: 30 });
  assert.deepEqual(halves([22, 18, 20, 20]), { low: 19, mid: 20, high: 21 });
  assert.deepEqual(halves([]), { low: 0, mid: 0, high: 0 });
});

test("açılış günü geçmişe girmez: yazılı açılış günü ya da (Tuzla dışında) şubenin ilk satırı; Tuzla'nın eski verisinde yok", () => {
  const rows = (id: string) => [row("2026-11-10", id, 1_000), row("2026-11-11", id, 9_000), row("2026-11-12", id, 9_000)];
  const obs = (b: { id: string; name: string; openedOn: string | null }) =>
    revenueOutlook({ month: MONTH, branches: [b], rows: rows(b.id), switchDays: {}, closedByBranch: {}, cutoffs: { [b.id]: { cutoff: "2026-11-12", missing: [] } } })[0].observed;
  assert.equal(obs({ id: "marina", name: "Marina", openedOn: "2026-11-10" }), 2, "yazılı açılış günü");
  assert.equal(obs({ id: "marina", name: "Marina", openedOn: null }), 2, "boş: ilk satırı açılışıdır");
  assert.equal(obs({ id: "tuzla", name: "Tuzla", openedOn: null }), 3, "Tuzla: eski veri, açılış günü bilinmez");
  assert.equal(obs({ id: "marina", name: "Marina", openedOn: "2025-01-01" }), 3, "açılış pencereden önce: hepsi gözlem");
});

test("Kıyas'ın 'yok' ve 'bos' hücreleri gözlem değil (0 sayılmaz); kapalı gün de", () => {
  const rows = [row("2026-11-02", "merkez", 20_000), row("2026-11-03", "merkez", 0), row("2026-11-05", "merkez", 20_000)];
  const [o] = revenueOutlook({
    month: MONTH,
    branches: [MERKEZ],
    rows,
    switchDays: {},
    closedByBranch: { merkez: ["2026-11-04"] },
    cutoffs: { merkez: { cutoff: "2026-11-05", missing: [] } },
  });
  assert.equal(o.observed, 2, "satışsız (Z 0), kapalı ve verisi olmayan günler gözlem değil");
  assert.equal(o.state, "kaba");
  close(o.days[0].value.mid, 20_000, "ortanca 0'larla düşmedi");
});

test("eksik gün satış günü sayılır ve tahmin edilir; kart söyler", () => {
  const outlook = outlookOf("2026-11-20", { missing: ["2026-11-18"] });
  const d = outlook[0].days.find((x) => x.date === "2026-11-18")!;
  assert.equal(d.missing, true);
  close(d.value.mid, 20_000, "çarşambanın ortası");
  close(outlook[0].total.mid, 335_000, "kalan 315.000 + eksik gün 20.000");
  const a = aySonu(numbers({ outlook, remainingDays: 10 }));
  const note = aySonuNotes(a).find((n) => n.code === "eksik-gun")!;
  assert.equal(plain(note.title), "1 günün kasa raporu yok: 18 Kasım");
  assert.equal(note.action?.href, "/panel/kasa?gun=2026-11-18");
  assert.match(aySonuDayList(a).find((x) => x.date === "2026-11-18")!.sub!, /rapor yok/);
  // Rolün açamadığı ekrana bağlantı çizilmez
  assert.equal(aySonuNotes(a, { openable: () => null }).find((n) => n.code === "eksik-gun")!.action, undefined);
});

test("kesim (§4.1): kasa raporlarından son raporun günü, elle yazılmış ayda ayın 1'i + gün − 1, ay bilgisi yoksa önceki gün", () => {
  const till = { to: "2026-11-20", from: "2026-11-01" } as NonNullable<Month["kasa"]>["till"];
  const kasa: Month = {
    month: MONTH,
    openDays: 20,
    posRevenue: 500_000,
    discounts: 0,
    offRevenue: 0,
    note: null,
    sources: { openDays: "kasa", posRevenue: "kasa", discounts: "kasa", offRevenue: "kasa", cardShare: "kasa" },
    kasa: { values: { openDays: 20, posRevenue: 500_000, discounts: 0, offRevenue: 0, cardShare: null }, till },
  };
  assert.equal(cutoffOf(kasa, MONTH), "2026-11-20");
  const elle: Month = { ...kasa, openDays: 15, sources: { ...kasa.sources!, openDays: "manual", posRevenue: "manual" } };
  assert.equal(cutoffOf(elle, MONTH), "2026-11-15", "elle 15 gün");
  const old: Month = { month: MONTH, openDays: 12, posRevenue: 1, discounts: 0, offRevenue: 0, note: null };
  assert.equal(cutoffOf(old, MONTH), "2026-11-12", "kaynaksız (eski kayıt)");
  assert.equal(cutoffOf(undefined, MONTH), "2026-10-31");
});

test("N = 0: kalan gün yoksa tahmin bugüne kadarki eksi henüz girilmemiş kalemler; 'ayın günleri bitti'", () => {
  const empty: BranchOutlook = { ...handOutlook(0, { low: 0, mid: 0, high: 0 }), observed: 3, state: "kaba", cutoff: "2026-11-30" };
  const a = aySonu(
    numbers({
      outlook: [empty],
      remainingDays: 0,
      todate: { ...TODATE_1, profit: -5_000, fixed: 450_000, cutoffDay: 30 },
      estimates: [{ key: "manual:su", label: "SU GİDERİ", amount: 4_000, source: "geçen ayın tutarı; bu ay yazılmadı" }],
    }),
  );
  assert.equal(a.state, "tahmin", "kalan gün yoksa geçmiş gerekmez");
  close(a.profit?.mid, -9_000, "B − E");
  assert.equal(a.breakEven?.perDay, null);
  assert.equal(aySonuNotes(a).find((n) => n.code === "zarar")!.text, "Ayın günleri bitti; kalan raporlar girilince Gelir-gider kesinleşir.");
  assert.equal(aySonuBlocks(a).breakEven?.note, "Ayın günleri bitti; kalan raporlar girilince Gelir-gider kesinleşir.");
  assert.equal(plain(aySonuHeader(a).description), "Merkez · 30 Kasım itibarıyla · gün kalmadı");
});

test("K_0 ≤ 0: başabaş aşıldı, günde en az 0", () => {
  const a = aySonu(numbers({ outlook: outlookOf("2026-11-20"), remainingDays: 10, fixedEnd: 300_000 }));
  close(a.breakEven?.remaining, 0, "kalan");
  assert.equal(a.breakEven?.covered, true);
  assert.equal(a.breakEven?.perDay, 0);
  assert.ok(a.breakEven!.kasaMonth < 594_000);
});

test("katkı payı %10 sınırı: tam %10 uyarmaz, altı 'katkı payı çok düşük'", () => {
  const at = (cogs: number) =>
    aySonu(numbers({ outlook: outlookOf("2026-11-20"), remainingDays: 10, todate: { ...TODATE_1, revenueKasa: 110_000, revenueNet: 100_000, total: 100_000, cogs, posCommission: 2_000 } }));
  const ten = at(88_000);
  close(ten.ratios?.contribution, 0.1, "c", 1e-9);
  assert.ok(!ten.notes.some((n) => n.code === "katki-dusuk"), "tam %10");
  const below = at(88_100);
  assert.ok(below.notes.some((n) => n.code === "katki-dusuk"));
  assert.equal(plain(aySonuNotes(below).find((n) => n.code === "katki-dusuk")!.title), "Katkı payı çok düşük: %9,9");
  assert.ok(below.breakEven, "başabaş yine yazılır");
});

/** Kalan günü olmayan ay: tahmin = B (zil eşiklerini denemek için) */
function lossAt(profit: number, o: { total?: number; cutoffDay?: number } = {}) {
  const total = o.total ?? 100_000;
  return aySonu(
    numbers({
      scope: { kind: "tumu" },
      outlook: [{ ...handOutlook(0, { low: 0, mid: 0, high: 0 }), cutoff: "2026-11-30" }],
      remainingDays: 0,
      todate: { ...TODATE_1, revenueKasa: total * 1.1, revenueNet: total, total, cogs: total * 0.3, posCommission: 0, profit, fixed: 450_000, cutoffDay: o.cutoffDay ?? 30 },
    }),
  );
}

test("zilin kimliği zararın 10.000 ₺'lik basamağıyla: 9.999 → 0, 10.000 → 1", () => {
  assert.equal(lossAt(-9_999).alert?.step, 0);
  assert.equal(aySonuBell(lossAt(-9_999))!.id, aySonuBellId(MONTH, 0));
  assert.equal(lossAt(-10_000).alert?.step, 1);
  assert.equal(aySonuBell(lossAt(-10_000))!.id, "uyari-aysonu-2026-11-1");
  assert.equal(lossAt(-19_999.99).alert?.step, 1);
});

test("uyarı eşiği: zarar en az 1.000 ₺ ve ay sonu cironun %1'i; kârda uyarı yok", () => {
  assert.equal(lossAt(-999).alert, null, "1.000 ₺'nin altı");
  assert.ok(lossAt(-1_000).alert, "1.000 ₺ (ciro 100.000: %1'i 1.000)");
  assert.equal(lossAt(-1_999, { total: 200_000 }).alert, null, "cironun %1'i 2.000");
  assert.ok(lossAt(-2_000, { total: 200_000 }).alert);
  assert.equal(lossAt(5_000).alert, null);
  assert.equal(aySonuBell(lossAt(5_000)), null);
});

test("haftalık özet: ayın 6'sında madde yok, 7'sinde var; yalnız Tümü; anahtar ve tutar", () => {
  assert.equal(lossAt(-18_040, { cutoffDay: 6 }).alert, null);
  assert.equal(aySonuWeekly(lossAt(-18_040, { cutoffDay: 6 })), null);
  const item = aySonuWeekly(lossAt(-18_040, { cutoffDay: 7 }))!;
  assert.equal(item.key, "aysonu:2026-11");
  assert.equal(item.tl, 18_000, "100 ₺'ye yuvarlı");
  assert.equal(plain(item.title), "Kasım böyle giderse ≈ 18.000 ₺ zararla kapanır");
  assert.equal(item.href, "/panel#ay-sonu-tahmini");
  assert.equal(item.action, "Ay sonu tahminine bak");
  // Şube kapsamında haftalık madde yok (haftalık özet işletmenin tamamıyla)
  const sube = aySonu({ ...numbers({ outlook: [{ ...handOutlook(0, { low: 0, mid: 0, high: 0 }), cutoff: "2026-11-30" }], remainingDays: 0 }), todate: { ...lossAt(-18_040).todate, cutoffDay: 7 } });
  assert.ok(sube.alert);
  assert.equal(aySonuWeekly(sube), null);
});

test("zarar uyarısı ve zil: günde en az ve son 4 haftanın aynı günleri", () => {
  // 1. örnek, sabit gider ay sonunda 600.000: orta tahmin zarar
  const a = aySonu(numbers({ outlook: outlookOf("2026-11-20"), remainingDays: 10, fixedEnd: 600_000 }));
  assert.ok(a.profit && a.profit.mid < 0);
  close(a.profit.mid, 111_927.27 - 150_000, "kâr orta");
  const zarar = aySonuNotes(a).find((n) => n.code === "zarar")!;
  assert.equal(plain(zarar.title), "Böyle giderse Kasım ≈ 38.100 ₺ zararla kapanır");
  assert.equal(plain(zarar.text), "Zarar etmemek için kalan 10 günde günde en az ≈ 37.700 ₺ gerekiyor; son 4 haftada bu günler ≈ 31.500 ₺.");
  const bell = aySonuBell(a)!;
  assert.equal(plain(bell.body), "Zarar etmemek için kalan 10 günde günde en az ≈ 37.700 ₺ ciro gerekiyor (son 4 haftada bu günler ≈ 31.500 ₺).");
  assert.equal(bell.href, "/panel#ay-sonu-tahmini");
  assert.equal(bell.timeLabel, "Kas");
  assert.equal(bell.group, "uyari");
});

test("metinler: başlıklarda sonda nokta yok, kişi adı yok", () => {
  const cases = [
    aySonu(numbers({ outlook: outlookOf("2026-11-20", { missing: ["2026-11-18"] }), remainingDays: 10, fixedEnd: 600_000, target: 1_000_000 })),
    lossAt(-50_000),
    aySonu(numbers({ outlook: [], remainingDays: 10, todate: { ...TODATE_1, openDays: 3 } })),
    aySonu(
      numbers({
        scope: { kind: "sube", id: "merkez", name: "Merkez" },
        outlook: outlookOf("2026-11-20"),
        remainingDays: 10,
        shared: { total: 12_000, hidden: false },
        manualMonths: [{ name: null, typed: 15, kasa: 18 }],
        partTimeUnplanned: 1,
        todate: { ...TODATE_1, cogsMethod: null },
        prev: { total: 1_000_000, revenueKasa: 1_100_000, revenueNet: 1_000_000, cogs: 300_000, posCommission: 20_000, invoiceCommission: 0 },
      }),
    ),
  ];
  const titles: string[] = [];
  for (const a of cases) {
    titles.push(...aySonuNotes(a).map((n) => n.title), aySonuHeader(a).title);
    const b = aySonuBlocks(a);
    titles.push(...[b.todate, b.outlook, b.breakEven].flatMap((x) => (x ? [x.title, ...x.rows.map((r) => r.label)] : [])));
    const bell = aySonuBell(a);
    if (bell) titles.push(bell.title);
    const w = aySonuWeekly(a);
    if (w) titles.push(w.title);
  }
  const codes = new Set(cases.flatMap((a) => a.notes.map((n) => n.code)));
  for (const c of ["zarar", "eksik-gun", "oran-yok", "isletme-geneli", "elle-ay", "parttime-plan", "mal-fatura"] as const) assert.ok(codes.has(c), `${c} denendi`);
  assert.ok(titles.length > 20);
  for (const t of titles) assert.ok(!/[.]\s*$/.test(t), `sonda nokta: ${t}`);
});
