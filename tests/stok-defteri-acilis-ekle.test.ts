// Sürekli stok defteri: dondurulmuş açılışa, açılış sayımına sonradan eklenen kalemleri ekleme (saf çekirdek;
// src/lib/stok-defteri/acilis-ekle.ts, docs/STOK-DEFTERI.md §3 ve §10d "Açılışa eksik kalemleri ekle").
//
// Kanıtlananlar:
// 1. Eklenecekler: açılış ayının bugünkü sayımında sayılmış (0 dahil) olup donmuş açılışın satırlarında olmayan kalemler,
//    katmanları `openingFromSheet` ile (şube kipi tablosu). Sayılmamış (boş) kalem alınmaz, ayrıca söylenir. Donmuş açılışta
//    su ve buz olarak duran kalem (sonradan su olmaktan çıktı) alınmaz: iki kez sayılırdı. Bugün su ve buz olan yeni kalem satır
//    değildir, alınmaz.
// 2. Yalnız ekleme: eski satırlar (miktar, katman, fiyat) ve izlenmeyenler bit bit aynı, sıraları korunur; yeni satırlar sona;
//    değer eskisi + eklenenler. Sayımda sonradan değişen eski satır değişmez.
// 3. Mühür uyumu: eklenmiş açılışla mühür, kalem dondurmada sayılmış olsaydı çıkacak mührün aynısı (satır satır, toplamlar);
//    eklenen kalemin dönemdeki hareketleri yürüyüşe girer, izlenmeyenlerden çıkar. Eklenmiş açılışla mühürlenen dönemin yeniden
//    mührü, düzeltilmiş sayımla baştan mühürlenmiş olsaydı çıkacak sonucun aynısı (yeniden mührün temel özelliği korunur).
// 4. Metinler: onay penceresi (kalemler, miktarlar, TL, eski satırlar değişmez, sayılmayanlar alınmaz, geri alınamaz), işlem
//    geçmişi, Eldeki stok bildirimi, Stok sayımı'nın Listeye ekle uyarısı.
// Çalıştırma: npx tsx --test tests/stok-defteri-acilis-ekle.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import type { StockLine, StockSheet } from "../src/lib/calc/engine";
import { closingLayers, layersValue, type StockLayer } from "../src/lib/calc/fifo";
import type { Ingredient, Unit } from "../src/lib/calc/types";
import {
  additionLineIssue,
  frozenOpeningListNote,
  OPENING_ADD_LABEL,
  openingAddition,
  openingAdditionConfirmText,
  openingAdditionDoneText,
  openingAdditionIssue,
  openingAdditionLogText,
  openingFromSheet,
  openingIncomplete,
  resealLedger,
  sealLedger,
  untrackedNoticeText,
  withAddition,
  type LedgerMoveInput,
  type LedgerOpening,
  type LedgerOpeningAdditionState,
  type LedgerSeal,
  type LedgerSealSummary,
} from "../src/lib/stok-defteri";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

const ing = (id: number, name: string, unit: Unit, countUnit: string, priceSource: Ingredient["priceSource"] = "manual") =>
  ({ id, name, unit, countUnit, priceSource, vatRate: 0.01 }) as unknown as Ingredient;
const COFFEE = ing(1, "Espresso çekirdeği", "gr", "KG");
const CUPS = ing(2, "Karton bardak", "adet", "ADET");
const WATER = ing(6, "Su", "ml", "LT", "water");
// Kasım sayımına donmadan SONRA eklenenler
const WINTER_TEA = ing(11, "Kış çayı", "gr", "KG");
const LOTUS = ing(12, "Lotus bisküvi", "adet", "ADET");
const JASMINE = ing(13, "Yasemin çayı", "gr", "KG");
const ICE = ing(14, "Buz", "gr", "KG", "water");

const lot = (qty: number, unitCost: number, invoiceId: number, date: string): StockLayer => ({ qty, unitCost, invoiceId, date, fallback: false });

/** Stok sayımı'nın satırı, motorun kuralıyla (engine.ts stockSheet): FIFO'da havuzdan en yeniden geriye, yoksa miktar × ay sonu fiyatı */
function engineLine(i: Ingredient, qty: number | null, factor: number, fallbackUnit: number, pool?: StockLayer[]): StockLine {
  const lastPrice = fallbackUnit * factor;
  const fifo = pool ? closingLayers(qty === null ? 0 : qty * factor, pool, fallbackUnit) : null;
  const amount = fifo ? layersValue(fifo.layers) : (qty ?? 0) * lastPrice;
  return {
    ingredient: i,
    qty,
    factor,
    countUnit: i.countUnit!,
    unitPrice: fifo && qty ? amount / qty : lastPrice,
    amount,
    amountVatIncl: amount * 1.01,
    archived: false,
    passiveInUse: false,
    unitChanged: false,
    valuation: fifo ? "fifo" : "son-fiyat",
    layers: fifo?.layers ?? [],
    uncoveredQty: fifo?.uncovered ?? 0,
    pool: pool ?? [],
    fallbackUnit,
  };
}

function sheet(month: string, lines: StockLine[], extras: { name: string; qty: number; unitPrice: number }[] = []): StockSheet {
  const ex = extras.map((e, i) => ({ id: i + 1, name: e.name, unit: "ADET", qty: e.qty, unitPrice: e.unitPrice, amount: e.qty * e.unitPrice }));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const groups = [{ name: "GENEL", lines, total: sum(lines.map((l) => l.amount)), totalVatIncl: sum(lines.map((l) => l.amountVatIncl)) }];
  const extrasTotal = sum(ex.map((e) => e.amount));
  return { month, valuation: "fifo", fifoCovered: 0, groups, extras: ex, extrasTotal, total: sum(groups.map((g) => g.total)) + extrasTotal, totalVatIncl: 0, hasData: true };
}

const COFFEE_POOL = [lot(6000, 0.45, 11, "2026-11-20"), lot(8000, 0.38, 10, "2026-11-02")];
const TEA_POOL = [lot(500, 0.6, 15, "2026-11-25")];
const EXTRAS = [{ name: "Peçete kolisi", qty: 2, unitPrice: 150 }];

/** Kasım sayımı donduğu an (11 Aralık): çekirdek 10 KG, bardak 240, su 20 LT */
const NOV_FROZEN = sheet("2026-11", [engineLine(COFFEE, 10, 1000, 0.4, COFFEE_POOL), engineLine(CUPS, 240, 1, 5), engineLine(WATER, 20, 1000, 0.001)], EXTRAS);
const FROZEN = openingFromSheet(NOV_FROZEN);

/**
 * Kasım sayımı bugün (16 Aralık): yönetici çekirdeği 11 KG'a düzeltti (donmuş açılışa geçmez), listeye Kış çayı (0,2 KG),
 * Lotus (0 adet: stokta yok ama sayıldı), Yasemin (sayılmadı, boş) ve Buz (su ve buz, 3 KG) ekledi; Listede olmayanlar da değişti
 */
function novToday(tea: number | null = 0.2): StockSheet {
  return sheet(
    "2026-11",
    [
      engineLine(COFFEE, 11, 1000, 0.4, COFFEE_POOL),
      engineLine(WINTER_TEA, tea, 1000, 0.7, TEA_POOL),
      engineLine(CUPS, 240, 1, 5),
      engineLine(LOTUS, 0, 1, 2),
      engineLine(JASMINE, null, 1000, 0.9),
      engineLine(WATER, 20, 1000, 0.001),
      engineLine(ICE, 3, 1000, 0.002),
    ],
    [{ name: "Peçete kolisi", qty: 5, unitPrice: 150 }],
  );
}

const roundTrip = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** Para metnindeki bölünmez boşluk (format.ts tl) düz boşluğa: karşılaştırma okunur kalsın */
const plain = (s: string) => s.replace(/\u00a0/g, " ");

test("eklenecekler: sayılmış (0 dahil) ve açılışta olmayan kalemler, katmanları openingFromSheet'ten; boş kalem alınmaz ve söylenir; su ve buz satır değil", () => {
  const add = openingAddition(roundTrip(FROZEN), novToday());
  assert.deepEqual(
    add.lines.map((l) => [l.ingredientId, l.name, l.qty, l.countUnit]),
    [
      [WINTER_TEA.id, "Kış çayı", 200, "KG"],
      [LOTUS.id, "Lotus bisküvi", 0, "ADET"],
    ],
    "sayım sırasıyla, Yasemin (boş) ve Buz (su ve buz) yok",
  );
  const fresh = openingFromSheet(novToday(), FROZEN.startsOn);
  for (const l of add.lines) {
    assert.deepEqual(l, fresh.lines.find((x) => x.ingredientId === l.ingredientId), `${l.name}: satır openingFromSheet'inkiyle aynı`);
    assert.ok(l.layers.every((x) => x.date === FROZEN.startsOn && x.kind === "baslangic"), `${l.name}: katmanlar dönemin ilk gününde`);
  }
  // Çay: 200 gr, Kasım faturasının 0,6'sından (havuz 500 gr): 120 ₺, fatura katmanı
  close(add.lines[0].value, 120, "çayın değeri");
  assert.deepEqual(add.lines[0].layers.map((x) => [x.qty, x.unitCost, x.ref]), [[200, 0.6, "fatura:15"]]);
  close(add.value, 120, "eklenenlerin değeri");
  assert.deepEqual(add.uncounted, [{ ingredientId: JASMINE.id, name: "Yasemin çayı" }], "sayılmamış kalem söylenir");
  assert.equal(typeof add.key, "string");
  assert.equal(openingAddition(FROZEN, novToday()).key, add.key, "anahtar aynı girdide aynı");
  assert.notEqual(openingAddition(FROZEN, novToday(0.3)).key, add.key, "miktar değişince anahtar değişir");

  assert.deepEqual(add.skipped, [], "izlenmeyenlerle ikiz yok");
  // Hiçbir kalem eksik değilse boş
  const none = openingAddition(FROZEN, NOV_FROZEN);
  assert.deepEqual([none.lines, none.value, none.uncounted, none.skipped], [[], 0, [], []]);
});

test("yalnız ekleme: eski satırlar, izlenmeyenler ve sıraları bit bit aynı, yeni satırlar sonda; değer eskisi + eklenenler", () => {
  const frozen = roundTrip(FROZEN);
  const add = openingAddition(frozen, novToday());
  const next = withAddition(frozen, add);
  assert.deepEqual(next.lines.slice(0, frozen.lines.length), frozen.lines, "eski satırlar aynen ve aynı sırayla (çekirdek 11 KG'a düzeltildi ama açılışta 10 KG)");
  assert.equal(next.lines.find((l) => l.ingredientId === COFFEE.id)!.qty, 10000);
  assert.deepEqual(next.lines.slice(frozen.lines.length), add.lines, "yeni satırlar sonda");
  assert.deepEqual(next.extras, frozen.extras, "izlenmeyenler (su, Listede olmayanlar) değişmez");
  assert.deepEqual({ ...next, lines: [], value: 0 }, { ...frozen, lines: [], value: 0 }, "ay, ilk gün, tamlık aynı");
  close(next.value, frozen.value + 120, "değer");
  assert.deepEqual(frozen, roundTrip(FROZEN), "girdi değişmez");
  // İkinci kez: eklenecek kalmaz
  assert.deepEqual(openingAddition(next, novToday()).lines, [], "eklenmiş kalem yeniden eklenmez");
});

test("donmuş açılışta su ve buz olarak duran kalem sonradan su olmaktan çıktıysa eklenmez (değeri zaten açılışta)", () => {
  const exWater = ing(WATER.id, "Su", "ml", "LT", "manual");
  const today = sheet("2026-11", [engineLine(COFFEE, 10, 1000, 0.4, COFFEE_POOL), engineLine(CUPS, 240, 1, 5), engineLine(exWater, 20, 1000, 0.001)], EXTRAS);
  assert.ok(openingFromSheet(today).lines.some((l) => l.ingredientId === WATER.id), "bugün satır");
  const add = openingAddition(FROZEN, today);
  assert.deepEqual(add.lines, [], "açılışın extras'ındaki su yeniden eklenmez");
  assert.deepEqual(add.skipped, [{ ingredientId: WATER.id, name: "Su", reason: "su" }], "atlandığı söylenir");
});

test("Listede olmayanlar ikizi: açılışın izlenmeyenlerinde aynı adla (ad anahtarı) duran kalem sayılsa da sayılmasa da eklenmez", () => {
  // Kasım'da "Peçete kolisi" Listede olmayanlar'daydı (açılışta 300 ₺ izlenmeyen). Yönetici onu "peçete  KOLİSİ" adıyla listeye alıp
  // 2 sayar ve ek kalemi siler (Stok sayımı'nın ikiz uyarısı): eklenseydi açılış 300 ₺ fazla olurdu
  const NAPKIN = ing(40, "peçete  KOLİSİ", "adet", "ADET");
  const today = sheet("2026-11", [engineLine(COFFEE, 10, 1000, 0.4, COFFEE_POOL), engineLine(CUPS, 240, 1, 5), engineLine(NAPKIN, 2, 1, 150), engineLine(WATER, 20, 1000, 0.001)]);
  const add = openingAddition(FROZEN, today);
  assert.deepEqual(add.lines, []);
  assert.deepEqual(add.skipped, [{ ingredientId: NAPKIN.id, name: "peçete  KOLİSİ", reason: "listede-yok" }]);
  assert.deepEqual(add.uncounted, []);
  close(withAddition(FROZEN, add).value, FROZEN.value, "açılış değişmez");
  // Sayılmamışsa da atlanan (sayılınca da eklenmeyecek): sayılmayanlarda söylenmez
  const blank = openingAddition(FROZEN, sheet("2026-11", [engineLine(COFFEE, 10, 1000, 0.4, COFFEE_POOL), engineLine(CUPS, 240, 1, 5), engineLine(NAPKIN, null, 1, 150)]));
  assert.deepEqual([blank.lines, blank.uncounted, blank.skipped.map((x) => x.ingredientId)], [[], [], [NAPKIN.id]]);
  // Başka adla (ikiz değil) eklenir
  const other = ing(41, "Peçete (yeni)", "adet", "ADET");
  assert.deepEqual(
    openingAddition(FROZEN, sheet("2026-11", [engineLine(COFFEE, 10, 1000, 0.4, COFFEE_POOL), engineLine(CUPS, 240, 1, 5), engineLine(other, 2, 1, 150)])).lines.map((l) => l.ingredientId),
    [other.id],
  );
});

test("eklenen satırın tutarlılığı (veritabanının denetimiyle aynı): FIFO, karşılanmayan parti, son fiyat ve 0 sayım tutarlı; bozuklar söylenir", () => {
  // FIFO: havuz 500 gr, sayım 0,8 KG: 300 gr ay sonu fiyatıyla (karşılanmayan parti, tahmini katman)
  const fifo = openingAddition(FROZEN, sheet("2026-11", [engineLine(WINTER_TEA, 0.8, 1000, 0.7, [...TEA_POOL, lot(120, 0.55, 16, "2026-11-28")])])).lines[0];
  assert.ok(fifo.layers.length >= 2 && fifo.layers.some((x) => x.estimated), "karşılanmayan parti katmanı");
  const lines = [
    fifo,
    ...openingAddition(FROZEN, novToday()).lines,
    ...openingAddition(FROZEN, sheet("2026-11", [engineLine(JASMINE, 1.234567, 1000, 0.913)])).lines,
    ...openingAddition(FROZEN, sheet("2026-11", [engineLine(LOTUS, 7, 1, 1 / 3)])).lines,
  ];
  assert.equal(lines.length, 5);
  for (const l of lines) assert.equal(additionLineIssue(roundTrip(l)), null, `${l.name}: tutarlı`);
  const tea = lines[1];
  assert.match(additionLineIssue({ ...tea, value: tea.value + 1 })!, /Kış çayı: katmanları miktarı ya da değeriyle tutmuyor/);
  assert.match(additionLineIssue({ ...tea, qty: tea.qty + 1 })!, /tutmuyor/);
  assert.match(additionLineIssue({ ...tea, value: -1, qty: 0, layers: [] })!, /miktarı ya da değeri geçersiz/);
  assert.match(additionLineIssue({ ...tea, layers: [{ ...tea.layers[0], unitCost: -0.6 }], value: -120 })!, /geçersiz/);
  assert.match(additionLineIssue({ ...tea, ingredientId: 1.5 })!, /malzemesi yok/);
});

test("'sayımı artık tam değil' uyarısı: açılış dondurulurken boş kalem vardıysa; eklenebilen dönemde sayılmamış kalem kalmadıysa kalkar", () => {
  assert.equal(openingIncomplete({ complete: true }, null), false);
  assert.equal(openingIncomplete({ complete: false }, null), true, "ekleme hesabı yoksa eski kural");
  assert.equal(openingIncomplete({ complete: false }, { uncounted: [{ ingredientId: JASMINE.id, name: "Yasemin çayı" }] }), true);
  assert.equal(openingIncomplete({ complete: false }, { uncounted: [] }), false, "boş kalemler sonradan sayıldı (eklenebilir ya da eklendi)");
});

// Aralık hareketleri: çekirdek satış ve mal girişi; eklenen çay 5 Aralık mal girişi, 10 Aralık fatura, 12 Aralık satış ve zayi
const MOVES = new Map<number, LedgerMoveInput[]>([
  [
    COFFEE.id,
    [
      { date: "2026-12-05", kind: "giris", qty: 5000, unitCost: 0.5, ref: "giris:1" },
      { date: "2026-12-20", kind: "satis", qty: -6000, ref: "gun-sonu:2026-12-20" },
    ],
  ],
  [CUPS.id, [{ date: "2026-12-12", kind: "satis", qty: -100, ref: "gun-sonu:2026-12-12" }]],
  [
    WINTER_TEA.id,
    [
      { date: "2026-12-05", kind: "giris", qty: 300, unitCost: 0.3, ref: "giris:2" },
      { date: "2026-12-10", kind: "fatura", qty: 1000, unitCost: 0.4, ref: "fatura:30" },
      { date: "2026-12-12", kind: "satis", qty: -50, ref: "gun-sonu:2026-12-12" },
      { date: "2026-12-14", kind: "zayi", qty: -20, ref: "zayi:7" },
    ],
  ],
]);
const TEA_DEC_POOL = [lot(1000, 0.4, 30, "2026-12-10"), lot(300, 0.3, 0, "2026-12-05")];

function dec(coffeeKg: number, teaKg: number): StockSheet {
  return sheet(
    "2026-12",
    [
      engineLine(COFFEE, coffeeKg, 1000, 0.55, [lot(5000, 0.5, 20, "2026-12-05"), ...COFFEE_POOL]),
      engineLine(WINTER_TEA, teaKg, 1000, 0.4, TEA_DEC_POOL),
      engineLine(CUPS, 140, 1, 5),
      engineLine(LOTUS, 12, 1, 2),
      engineLine(WATER, 18, 1000, 0.001),
    ],
    EXTRAS,
  );
}

const sealWith = (opening: LedgerOpening, closing: StockSheet): LedgerSeal => sealLedger({ opening, moves: MOVES, closing, ignore: new Set([WATER.id, ICE.id]) });

/** İki mührün özeti satır satır (malzemeye göre) ve toplamlar (toplama sırası farklı: kuruşun milyarda biri) aynı */
function assertSameSummary(actual: LedgerSealSummary, expected: LedgerSealSummary, label: string) {
  const byId = (s: LedgerSealSummary) => new Map(s.lines.map((l) => [l.ingredientId, l]));
  assert.deepEqual(byId(actual), byId(expected), `${label}: satırlar`);
  assert.deepEqual(actual.untracked, expected.untracked, `${label}: izlenmeyenler`);
  assert.deepEqual(actual.extras, expected.extras, `${label}: izlenmeyenlerin değeri`);
  for (const k of Object.keys(expected.totals) as (keyof LedgerSealSummary["totals"])[]) close(actual.totals[k] ?? 0, expected.totals[k] ?? 0, `${label}: toplam ${k}`, 1e-12);
}

test("mühür uyumu: eklenmiş açılışla mühür = kalem dondurmada sayılmış olsaydı çıkacak mühür; eklenen kalemin hareketleri yürüyüşe girer", () => {
  const added = withAddition(roundTrip(FROZEN), openingAddition(FROZEN, novToday()));
  // Karşılaştırma: Kasım sayımı dondurulurken çay ve Lotus zaten sayılmış olsaydı (çekirdek 10 KG, öbürleri aynı)
  const asIfCounted = openingFromSheet(
    sheet(
      "2026-11",
      [
        engineLine(COFFEE, 10, 1000, 0.4, COFFEE_POOL),
        engineLine(WINTER_TEA, 0.2, 1000, 0.7, TEA_POOL),
        engineLine(CUPS, 240, 1, 5),
        engineLine(LOTUS, 0, 1, 2),
        engineLine(WATER, 20, 1000, 0.001),
      ],
      EXTRAS,
    ),
  );
  const a = sealWith(added, dec(9, 1.3));
  const b = sealWith(asIfCounted, dec(9, 1.3));
  assertSameSummary(a.summary, b.summary, "eklenmiş = baştan sayılmış");
  close(a.summary.totals.openingValue, FROZEN.value + 120, "özetteki açılış değeri eklenmişin değeri");

  const tea = a.summary.lines.find((l) => l.ingredientId === WINTER_TEA.id)!;
  assert.ok(tea, "çay izlenen kalem");
  assert.deepEqual(
    Object.fromEntries(Object.entries(tea.kinds).map(([k, v]) => [k, v!.qty])),
    { giris: 300, fatura: 1000, satis: -50, zayi: -20 },
    "çayın mal girişi, faturası, satışı ve zayisi dönemde",
  );
  close(tea.expected.qty, 200 + 300 + 1000 - 50 - 20, "çayın beklenen miktarı");
  assert.ok(!a.summary.untracked.some((u) => u.ingredientId === WINTER_TEA.id), "çay izlenmeyenlerde değil");
  assert.ok(a.inputs.walk.some((w) => w.ingredientId === WINTER_TEA.id), "çayın yürüyüşü girdi fotoğrafında");
  // Eklemeden mühür: çay izlenmez (hareketleri düşmez)
  const plain = sealWith(roundTrip(FROZEN), dec(9, 1.3));
  assert.ok(plain.summary.untracked.some((u) => u.ingredientId === WINTER_TEA.id), "eklenmeden çay izlenmiyordu");
});

test("mühür uyumu: eklenmiş açılışla mühürlenen dönemin yeniden mührü = düzeltilmiş sayımla baştan mühür (eklenen kalem dahil)", () => {
  const added = withAddition(roundTrip(FROZEN), openingAddition(FROZEN, novToday()));
  const a = sealWith(added, dec(9, 1.3));
  const b = sealWith(added, dec(9.5, 1.1));
  const r = resealLedger({ summary: roundTrip(a.summary), opening: roundTrip(added), inputs: roundTrip(a.inputs), closing: dec(9.5, 1.1), nextOpening: roundTrip(a.nextOpening), sealNo: 2 })!;
  assert.ok(r, "değişiklik var");
  assert.deepEqual(
    r.changes.map((c) => [c.ingredientId, c.before, c.after, c.tracked]),
    [
      [COFFEE.id, 9000, 9500, true],
      [WINTER_TEA.id, 1300, 1100, true],
    ],
    "eklenen çay izlenen kalem olarak düzeltilir",
  );
  assertSameSummary(r.summary, b.summary, "yeniden mühür");
  close(r.nextOpening.value, b.nextOpening.value, "sonraki açılış değeri", 1e-12);
});

const STATE: LedgerOpeningAdditionState = {
  periodId: 7,
  month: "2026-11",
  startsOn: "2026-12-01",
  openingValue: 210784.42,
  lines: [
    { ingredientId: WINTER_TEA.id, name: "Kış çayı", countUnit: "KG", factor: 1000, qty: 200, value: 120 },
    { ingredientId: LOTUS.id, name: "Lotus bisküvi", countUnit: "ADET", factor: 1, qty: 0, value: 0 },
  ],
  value: 120,
  uncounted: [{ ingredientId: JASMINE.id, name: "Yasemin çayı" }],
  skipped: [],
  frozenComplete: false,
  key: "k",
};

test("onay penceresi: hangi kalemler, miktarları, kaç TL, eski satırlar değişmez, sayılmayanlar alınmaz, geri alınamaz", () => {
  const c = openingAdditionConfirmText({ branch: "Tuzla", state: STATE });
  assert.equal(c.title, "Tuzla: Kasım 2026 açılışına 2 kalem eklensin mi?");
  const all = plain(c.lines.join("\n"));
  assert.match(all, /Kış çayı 0,2 KG \(120,00 ₺\)/);
  assert.match(all, /Lotus bisküvi 0 ADET \(0,00 ₺\)/);
  assert.match(all, /120,00 ₺ artar: 210\.784,42 ₺ → 210\.904,42 ₺/);
  assert.match(all, /eski satırlar.*değişmez/i);
  assert.match(all, /1 Aralık'tan beri satış, fatura, mal girişi ve zayi/);
  assert.match(all, /Sayılmamış \(boş\) 1 kalem alınmaz: Yasemin çayı/);
  assert.match(all, /geri alınamaz/);
  assert.match(all, /Stok sayımı, Gelir-gider ve kapalı aylar değişmez/);
  assert.match(all, /Kasım 2026 sayımında sayılmış ama açılışta olmayan 2 kalem açılışa eklenir/);
  // Sayılmayan yoksa o satır yok
  assert.doesNotMatch(openingAdditionConfirmText({ branch: "Tuzla", state: { ...STATE, uncounted: [] } }).lines.join("\n"), /Sayılmamış/);
  // Yalnız 0 sayılan kalemler: değer değişmez ("0,00 ₺ artar" yazılmaz)
  const zero = plain(openingAdditionConfirmText({ branch: "Tuzla", state: { ...STATE, lines: [STATE.lines[1]], value: 0 } }).lines.join("\n"));
  assert.match(zero, /Kalemler 0 sayıldığı için açılış değeri değişmez \(210\.784,42 ₺\); kalemler bundan sonra izlenir\./);
  assert.doesNotMatch(zero, /artar/);
  // Sayılmış ama fiyatsız (değeri 0) kalem: "0 sayıldığı" denmez
  const priceless = plain(
    openingAdditionConfirmText({ branch: "Tuzla", state: { ...STATE, lines: [{ ...STATE.lines[0], value: 0 }], value: 0 } }).lines.join("\n"),
  );
  assert.match(priceless, /Eklenen kalemlerin değeri 0 olduğu için açılış değeri değişmez/);
  // İkizler söylenir
  const twin = plain(
    openingAdditionConfirmText({ branch: "Tuzla", state: { ...STATE, skipped: [{ ingredientId: 40, name: "Peçete kolisi", reason: "listede-yok" }, { ingredientId: 41, name: "Buz", reason: "su" }] } }).lines.join("\n"),
  );
  assert.match(twin, /Peçete kolisi \(Listede olmayanlar'da\), Buz \(su ve buz olarak\) açılışta izlenmeyenler arasında aynı adla duruyor; değeri açılışta olduğu için eklenmez \(iki kez sayılırdı\), bir sonraki sayımla deftere girer\./);
  // Uzun listede de bütün kalemler yazılır (Tuzla'da 13 kalem): hiçbiri "N kalem daha"ya saklanmaz
  const many = Array.from({ length: 14 }, (_, i) => ({ ingredientId: 100 + i, name: `Kalem ${i + 1}`, countUnit: "ADET", factor: 1, qty: 1, value: 1 }));
  const manyText = plain(openingAdditionConfirmText({ branch: "Tuzla", state: { ...STATE, lines: many, value: 14 } }).lines.join("\n"));
  for (let i = 1; i <= 14; i++) assert.ok(manyText.includes(`Kalem ${i} 1 ADET (1,00 ₺)`), `Kalem ${i}`);
  assert.doesNotMatch(manyText, /kalem daha/);
  assert.equal(OPENING_ADD_LABEL, "Açılışa ekle");
});

test("işlem geçmişi, bildirim ve Listeye ekle uyarısı; ret nedenleri", () => {
  assert.equal(plain(openingAdditionDoneText({ count: 13, previousValue: 210784.42, value: 211000 })), "13 kalem açılışa eklendi; açılış 210.784,42 ₺ → 211.000,00 ₺.");
  assert.equal(
    plain(openingAdditionLogText({ branch: "Tuzla", month: "2026-11", names: ["Kış çayı", "Lotus bisküvi"], previousValue: 210784.42, value: 210904.42 })),
    "Tuzla · Kasım 2026 açılışı: Kış çayı, Lotus bisküvi. 2 kalem açılışa eklendi; açılış 210.784,42 ₺ → 210.904,42 ₺.",
  );
  // Donmuş açılışta su olarak duran (sonradan su olmaktan çıkan) izlenmeyen: "listesinde yok" denmez, atlandığı söylenir
  assert.equal(
    untrackedNoticeText({ untracked: [{ ingredientId: WATER.id, name: "Su" }], addition: { ...STATE, lines: [], value: 0, uncounted: [], skipped: [{ ingredientId: WATER.id, name: "Su", reason: "su" }] } }),
    "Su: satışta, zayide ya da faturada geçiyor ama başlangıç sayımında yok. Su (su ve buz olarak) açılışta izlenmeyenler arasında aynı adla duruyor; değeri açılışta olduğu için eklenmez (iki kez sayılırdı), bir sonraki sayımla deftere girer.",
  );
  // Eldeki stok bildirimi: hareketi olan izlenmeyenler ve eklenebilecekler
  assert.equal(
    untrackedNoticeText({ untracked: [{ ingredientId: WINTER_TEA.id, name: "Kış çayı" }, { ingredientId: JASMINE.id, name: "Yasemin çayı" }], addition: STATE }),
    "Kış çayı, Yasemin çayı: satışta, zayide ya da faturada geçiyor ama başlangıç sayımında yok. Kasım 2026 sayımında sayılmış 2 kalem açılışa eklenebilir (Kış çayı, Lotus bisküvi). Sayılmamış 1 kalem (Yasemin çayı) sayılınca eklenebilir.",
  );
  // Sayılmamış ama bu şubede hareketi olmayan kalem söylenmez (ortak liste: başka şube için eklenmiş)
  assert.equal(
    untrackedNoticeText({ untracked: [{ ingredientId: WINTER_TEA.id, name: "Kış çayı" }], addition: STATE }),
    "Kış çayı: satışta, zayide ya da faturada geçiyor ama başlangıç sayımında yok. Kasım 2026 sayımında sayılmış 2 kalem açılışa eklenebilir (Kış çayı, Lotus bisküvi).",
  );
  // Marina: eklenecek yok, listede yalnız Tuzla'nın kalemleri boş → eski cümle aynen
  assert.equal(
    untrackedNoticeText({ untracked: [{ ingredientId: 99, name: "Ihlamur" }], addition: { ...STATE, lines: [], value: 0 } }),
    "Ihlamur: satışta, zayide ya da faturada geçiyor ama başlangıç sayımında yok; bir sonraki sayımla deftere girer.",
    "hareketsiz sayılmamış kalem bildirimi değiştirmez",
  );
  assert.equal(
    untrackedNoticeText({ untracked: [], addition: { ...STATE, uncounted: [] } }),
    "Kasım 2026 sayımında sayılmış 2 kalem açılışa eklenebilir (Kış çayı, Lotus bisküvi).",
    "hareketi olmayan kalem de eklenebilir",
  );
  assert.match(untrackedNoticeText({ untracked: [{ ingredientId: WINTER_TEA.id, name: "Kış çayı" }], addition: null }), /bir sonraki sayımla deftere girer\.$/, "eklenecek yoksa eski cümle");
  assert.equal(untrackedNoticeText({ untracked: [], addition: null }), "");
  // Açılış ayının listesinde hiç olmayan izlenmeyen (listeye sonraki aydan girmiş) ayrıca söylenir
  assert.equal(
    untrackedNoticeText({ untracked: [{ ingredientId: WINTER_TEA.id, name: "Kış çayı" }, { ingredientId: 99, name: "Ihlamur" }], addition: { ...STATE, uncounted: [] } }),
    "Kış çayı, Ihlamur: satışta, zayide ya da faturada geçiyor ama başlangıç sayımında yok. Kasım 2026 sayımında sayılmış 2 kalem açılışa eklenebilir (Kış çayı, Lotus bisküvi). Ihlamur Kasım 2026 sayım listesinde yok; bir sonraki sayımla deftere girer.",
  );
  assert.equal(
    untrackedNoticeText({ untracked: [{ ingredientId: JASMINE.id, name: "Yasemin çayı" }], addition: { ...STATE, lines: [], value: 0 } }),
    "Yasemin çayı: satışta, zayide ya da faturada geçiyor ama başlangıç sayımında yok. Kasım 2026 sayımında Yasemin çayı sayılmadı; sayılınca açılışa eklenebilir.",
    "yalnız sayılmayan varsa söyler",
  );
  assert.equal(
    frozenOpeningListNote(["Tuzla"]),
    "Bu ay Tuzla şubesinde sürekli stokun dondurulmuş açılışı; kalemi sayınca Eldeki stok'ta Açılışa ekle ile deftere geçirin.",
  );
  assert.match(frozenOpeningListNote(["Marina", "Tuzla"]), /^Bu ay Marina ve Tuzla şubelerinde /);
  // Ret nedenleri: açık değil, dondurulmadı, önceki dönemin mührüyle açıldı
  assert.match(openingAdditionIssue({ open: false, frozen: true, sealedBefore: false })!, /açık dönem/);
  assert.match(openingAdditionIssue({ open: true, frozen: false, sealedBefore: false })!, /kendiliğinden/);
  assert.match(openingAdditionIssue({ open: true, frozen: true, sealedBefore: true })!, /Yeniden mühürle/);
  assert.equal(openingAdditionIssue({ open: true, frozen: true, sealedBefore: false }), null);
});
