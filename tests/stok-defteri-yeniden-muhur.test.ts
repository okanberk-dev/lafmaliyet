// Sürekli stok defteri: "Yeniden mühürle", saf çekirdek (src/lib/stok-defteri/muhur.ts resealLedger; ST1-6 dilim 6-3b, plan
// docs/planlar/surekli-stok.md §18, docs/STOK-DEFTERI.md §10d).
//
// Kanıtlananlar:
// 1. Çekirdek doğruluk: A sayımıyla mühür → sayım B'ye düzeltilir → yeniden mühür; sonuç B sayımıyla BAŞTAN mühürlenmiş olsaydı
//    çıkacak özetin ve sonraki açılışın aynısı (açılış değeri yalnız Δ eklenerek: kuruşun milyonda biri). İkinci yeniden mühür
//    de (A → B1 → B). Girdi fotoğrafı JSON'dan geçse de (veritabanı) aynı.
// 2. Yalnız sayımı değişen kaleme dokunulur: değişmeyen satır nesnesi aynen, sayım farkı satırı (Δ) yalnız değişen izlenen
//    kalem için, kaynak "sayim:<ay>#n"; saklı satırlar + Δ satırları = yeni kapanış; açılışın değişmeyen satırları aynen.
// 3. Farkın uygulanması (`applyCountDiff`) yürüyüşün aynı adımıdır: rastgele hareketlerde walkFifo ile bit bit aynı.
// 4. Değişiklik tespiti (izlenen, izlenmeyen, Listede olmayanlar, birim ailesi), anahtar; ret nedenleri ve metinler.
// 5. Su ve buz mühürden sonra değişirse esas fotoğraftaki hâldir (`SealInputs.water`); alan yoksa özetten, fotoğraf yoksa bugünkü.
// Çalıştırma: npx tsx --test tests/stok-defteri-yeniden-muhur.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import type { StockLine, StockSheet } from "../src/lib/calc/engine";
import { closingLayers, layersValue, type StockLayer } from "../src/lib/calc/fifo";
import type { Ingredient, Unit } from "../src/lib/calc/types";
import { jobErrorEntry } from "../src/lib/error-log";
import {
  applyCountDiff,
  moveSourceText,
  openingFromSheet,
  openingMoves,
  RESEAL_NO_INPUTS_TEXT,
  RESEAL_NOT_LAST_TEXT,
  resealChanges,
  resealConfirmText,
  resealDiffRef,
  resealDoneText,
  resealIssue,
  resealLedger,
  resealStateText,
  revalueSheet,
  sealLedger,
  walkFifo,
  withEntryCosts,
  type LedgerMoveInput,
  type LedgerResealState,
  type LedgerSeal,
  type LedgerSealSummary,
  type SealInputs,
} from "../src/lib/stok-defteri";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

const ing = (id: number, name: string, unit: Unit, countUnit: string, priceSource: Ingredient["priceSource"] = "manual") =>
  ({ id, name, unit, countUnit, priceSource, vatRate: 0.01 }) as unknown as Ingredient;
const COFFEE = ing(1, "Espresso çekirdeği", "gr", "KG");
const CUPS = ing(2, "Karton bardak", "adet", "ADET");
const SUGAR = ing(3, "Toz şeker", "gr", "KG");
const NEWBIE = ing(5, "Yeni çay", "gr", "KG");
const WATER = ing(6, "Su", "ml", "LT", "water");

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

// Kasım açılışı: çekirdek 10 KG (iki fatura katmanı), bardak 240 (son fiyat), şeker 4 KG (son fiyat)
const NOV = sheet("2026-11", [
  engineLine(COFFEE, 10, 1000, 0.4, [lot(6000, 0.45, 11, "2026-11-20"), lot(8000, 0.38, 10, "2026-11-02")]),
  engineLine(CUPS, 240, 1, 5),
  engineLine(SUGAR, 4, 1000, 0.05),
  engineLine(WATER, 20, 1000, 0.001),
]);
const OPENING = openingFromSheet(NOV);

// Aralık hareketleri: çekirdek +5 KG mal girişi (0,5 TL/gr), −2 KG düzeltme, −6 KG satış; bardak −300 satış (60 eksik), +10 tutarsız
// giriş (son alış fiyatıyla); şeker −1 KG satış; izlenmeyen yeni çay 0,5 KG mal girişi
const MOVES = new Map<number, LedgerMoveInput[]>([
  [
    COFFEE.id,
    [
      { date: "2026-12-05", kind: "giris", qty: 5000, unitCost: 0.5, ref: "giris:1" },
      { date: "2026-12-10", kind: "duzeltme", qty: -2000, ref: "giris:2" },
      { date: "2026-12-20", kind: "satis", qty: -6000, ref: "gun-sonu:2026-12-20" },
    ],
  ],
  [
    CUPS.id,
    [
      { date: "2026-12-12", kind: "satis", qty: -300, ref: "gun-sonu:2026-12-12" },
      { date: "2026-12-28", kind: "giris", qty: 10, ref: "giris:3" },
    ],
  ],
  [SUGAR.id, [{ date: "2026-12-15", kind: "satis", qty: -1000, ref: "gun-sonu:2026-12-15" }]],
  [NEWBIE.id, [{ date: "2026-12-03", kind: "giris", qty: 500, unitCost: 0.9, ref: "giris:4" }]],
]);

const COFFEE_POOL = [lot(3000, 0.6, 21, "2026-12-18"), lot(5000, 0.5, 20, "2026-12-05"), lot(4000, 0.45, 11, "2026-11-20")];

/** Aralık sayımı: çekirdek ve bardak verilen miktarla; şeker 3 KG; su 18 LT; yeni çay verilen miktarla (listede, izlenmiyor) */
function dec(coffeeKg: number, cups: number, newbieKg = 0.3, extras: { name: string; qty: number; unitPrice: number }[] = [{ name: "Peçete kolisi", qty: 2, unitPrice: 150 }]) {
  return sheet(
    "2026-12",
    [
      engineLine(COFFEE, coffeeKg, 1000, 0.55, COFFEE_POOL),
      engineLine(CUPS, cups, 1, 5.5),
      engineLine(SUGAR, 3, 1000, 0.05),
      engineLine(WATER, 18, 1000, 0.001),
      engineLine(NEWBIE, newbieKg, 1000, 0.9, [lot(500, 0.9, 30, "2026-12-03")]),
    ],
    extras,
  );
}

const seal = (closing: StockSheet): LedgerSeal => sealLedger({ opening: OPENING, moves: MOVES, closing, ignore: new Set([WATER.id]), warnings: { missingDays: ["2026-12-31"], pendingSales: 1, pendingEntries: 0 } });
const roundTrip = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Özetin ve açılışın karşılaştırması: açılış değeri (ve özetteki karşılığı) yalnız Δ eklenerek: çok küçük kayma serbest */
function assertSameSeal(actual: { summary: LedgerSealSummary; nextOpening: LedgerSeal["nextOpening"] }, expected: LedgerSeal, label: string) {
  const strip = (s: LedgerSealSummary) => ({ ...s, totals: { ...s.totals, nextOpeningValue: 0 } });
  assert.deepEqual(strip(actual.summary), strip(expected.summary), `${label}: özet`);
  close(actual.summary.totals.nextOpeningValue, expected.summary.totals.nextOpeningValue, `${label}: özetteki yeni açılış değeri`, 1e-12);
  assert.deepEqual({ ...actual.nextOpening, value: 0 }, { ...expected.nextOpening, value: 0 }, `${label}: sonraki açılış`);
  close(actual.nextOpening.value, expected.nextOpening.value, `${label}: sonraki açılış değeri`, 1e-12);
}

/** Saklı satırlar + yeniden mühür satırları: malzeme başına toplam = özetteki kapanış */
function assertRowsMatch(rows: readonly { ingredientId: number; qty: number; value: number }[], summary: LedgerSealSummary, label: string) {
  for (const l of summary.lines) {
    const mine = rows.filter((r) => r.ingredientId === l.ingredientId);
    close(mine.reduce((s, r) => s + r.qty, 0), l.closing.qty, `${label} ${l.name}: miktar`, 1e-9);
    close(mine.reduce((s, r) => s + r.value, 0), l.closing.value, `${label} ${l.name}: değer`, 1e-9);
  }
}

test("çekirdek doğruluk: A ile mühür → B'ye düzeltme → yeniden mühür = B ile baştan mühür (özet, sonraki açılış); fotoğraf JSON'dan geçse de", () => {
  const a = seal(dec(12, 0));
  const b = seal(dec(14.5, 24, 0.8, [{ name: "Peçete kolisi", qty: 3, unitPrice: 150 }]));
  // Senaryo gerçek: çekirdekte kaçak, bardakta eksik kapanıyor (artı fark eksiği kapatır)
  const cupsA = a.summary.lines.find((l) => l.ingredientId === CUPS.id)!;
  assert.equal(cupsA.short, true, "bardak eksiyle kapanıyordu");
  for (const inputs of [a.inputs, roundTrip(a.inputs)]) {
    const r = resealLedger({
      summary: roundTrip(a.summary),
      opening: OPENING,
      inputs: inputs as SealInputs,
      closing: dec(14.5, 24, 0.8, [{ name: "Peçete kolisi", qty: 3, unitPrice: 150 }]),
      nextOpening: roundTrip(a.nextOpening),
      sealNo: 2,
    })!;
    assert.ok(r, "değişiklik var");
    assertSameSeal(r, b, "tek yeniden mühür");
    assert.deepEqual(
      r.changes.map((c) => [c.ingredientId, c.before, c.after, c.tracked]),
      [
        [COFFEE.id, 12000, 14500, true],
        [CUPS.id, 0, 24, true],
        [NEWBIE.id, 300, 800, false],
      ],
    );
    assert.equal(r.extrasChanged, true, "Listede olmayanlar değişti");
    // Yalnız değişen izlenen kalemlere Δ satırı (şeker değişmedi; yeni çay izlenmiyor)
    assert.deepEqual(
      r.moves.map((m) => [m.ingredientId, m.kind, m.date, m.ref]),
      [
        [COFFEE.id, "sayim_farki", "2026-12-31", "sayim:2026-12#2"],
        [CUPS.id, "sayim_farki", "2026-12-31", "sayim:2026-12#2"],
      ],
    );
    assertRowsMatch([...a.moves, ...r.moves], r.summary, "satırlar");
    close(r.diffDelta, b.summary.totals.diffValue - a.summary.totals.diffValue, "fark değişimi");
    close(r.nextDelta, b.nextOpening.value - a.nextOpening.value, "açılış değişimi");
  }
});

test("yalnız sayımı değişen kaleme dokunulur: değişmeyen satırlar aynen; ikinci yeniden mühür (#3) de baştan mührün aynısı", () => {
  const a = seal(dec(12, 0));
  const b = seal(dec(14.5, 24));
  // 1. yeniden mühür: yalnız bardak
  const r1 = resealLedger({ summary: a.summary, opening: OPENING, inputs: a.inputs, closing: dec(12, 24), nextOpening: a.nextOpening, sealNo: 2 })!;
  assert.deepEqual(r1.changes.map((c) => c.ingredientId), [CUPS.id]);
  assert.equal(r1.extrasChanged, false);
  for (const l of r1.summary.lines) if (l.ingredientId !== CUPS.id) assert.equal(l, a.summary.lines.find((x) => x.ingredientId === l.ingredientId), `${l.name}: aynı nesne`);
  for (const l of r1.nextOpening.lines) if (l.ingredientId !== CUPS.id) assert.equal(l, a.nextOpening.lines.find((x) => x.ingredientId === l.ingredientId), `${l.name}: açılış satırı aynı nesne`);
  assert.equal(r1.nextOpening.extras, a.nextOpening.extras, "Listede olmayanlar aynen");
  assert.deepEqual(r1.moves.map((m) => [m.ingredientId, m.ref]), [[CUPS.id, resealDiffRef("2026-12", 2)]]);
  assert.deepEqual(r1.summary.untracked, a.summary.untracked, "izlenmeyenler aynı");
  // 2. yeniden mühür: yalnız çekirdek, önceki yeniden mührün özeti ve açılışı üstüne (#3)
  const r2 = resealLedger({ summary: roundTrip(r1.summary), opening: OPENING, inputs: roundTrip(a.inputs), closing: dec(14.5, 24), nextOpening: roundTrip(r1.nextOpening), sealNo: 3 })!;
  assert.deepEqual(r2.changes.map((c) => c.ingredientId), [COFFEE.id]);
  assert.deepEqual(r2.moves.map((m) => [m.ingredientId, m.ref]), [[COFFEE.id, "sayim:2026-12#3"]]);
  assertSameSeal(r2, b, "iki yeniden mühür");
  assertRowsMatch([...a.moves, ...r1.moves, ...r2.moves], r2.summary, "üç kuşak satır");
  // Değişiklik kalmadıysa yeniden mühür yok
  assert.equal(resealLedger({ summary: r2.summary, opening: OPENING, inputs: a.inputs, closing: dec(14.5, 24), nextOpening: r2.nextOpening, sealNo: 4 }), null);
  // Satırın kaynağı ekranda
  assert.equal(moveSourceText("sayim:2026-12#3"), "Sayım (2026-12, 3. mühür)");
  assert.equal(moveSourceText("sayim:2026-12"), "Sayım (2026-12)");
});

test("yeniden mühür kaynak okumaz: bugünkü sayım tablosunun değerlemesi (geç fatura, fiyat) değil, mühür anının fotoğrafı kullanılır", () => {
  const a = seal(dec(12, 0));
  const b = seal(dec(14.5, 0));
  // Mühürden sonra havuz ve ay sonu fiyatı değişmiş olsun (geç fatura, fiyat güncellemesi): bugünkü tablo farklı değerler
  const today = dec(14.5, 0);
  const coffee = today.groups[0].lines[0];
  today.groups[0].lines[0] = engineLine(COFFEE, 14.5, 1000, 0.99, [lot(9000, 0.99, 99, "2026-12-30"), ...COFFEE_POOL]);
  assert.notEqual(today.groups[0].lines[0].amount, coffee.amount);
  const r = resealLedger({ summary: a.summary, opening: OPENING, inputs: a.inputs, closing: today, nextOpening: a.nextOpening, sealNo: 2 })!;
  assertSameSeal(r, b, "fotoğrafla");
  // revalueSheet: fotoğrafı olmayan satır (mühürden sonra listeye girmiş) bugünkü değeriyle kalır
  const later = revalueSheet(today, a.inputs.sheet.filter((x) => x.ingredientId !== COFFEE.id));
  assert.equal(later.groups[0].lines[0], today.groups[0].lines[0]);
});

test("farkın uygulanması yürüyüşün aynı adımı: rastgele hareketlerde (iade, eksik parti, tutarsız giriş) walkFifo ile bit bit aynı", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let n = 0; n < 400; n++) {
    const moves: LedgerMoveInput[] = [];
    const count = 1 + Math.floor(rnd() * 8);
    for (let i = 0; i < count; i++) {
      const day = `2026-12-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`;
      const r = rnd();
      if (r < 0.35) moves.push({ date: day, kind: "fatura", qty: Math.round(rnd() * 5000) + 1, unitCost: Math.round(rnd() * 100) / 100 + 0.01 });
      else if (r < 0.45) moves.push({ date: day, kind: "giris", qty: Math.round(rnd() * 900) + 1 });
      else if (r < 0.55) moves.push({ date: day, kind: "iade", qty: -(Math.round(rnd() * 900) + 1) });
      else moves.push({ date: day, kind: "satis", qty: -(Math.round(rnd() * 4000) + 1) });
    }
    const layers = rnd() < 0.8 ? [{ qty: Math.round(rnd() * 3000), unitCost: 0.4, date: "2026-12-01", kind: "baslangic" as const, ref: null, estimated: false }] : [];
    const fallback = 0.37;
    const base = [...openingMoves(layers, "2026-12-01"), ...moves];
    const walk = walkFifo(withEntryCosts(base, fallback), fallback);
    const probe = withEntryCosts([...base, { date: "2026-12-31", kind: "sayim_farki", qty: 1 }], fallback);
    const state = { layers: walk.layers.map((l) => ({ qty: l.qty, unitCost: l.unitCost })), shorts: walk.moves.filter((m) => m.qty < 0 && m.shortQty > 1e-9).map((m) => m.shortQty), gainUnit: probe.at(-1)!.unitCost! };
    for (const d of [-(rnd() * 6000), rnd() * 6000, 0]) {
      const full = walkFifo(withEntryCosts([...base, { date: "2026-12-31", kind: "sayim_farki", qty: d }], fallback), fallback);
      const fast = Math.abs(d) > 1e-9 ? applyCountDiff(state, d, fallback) : { qty: walk.qty, value: walk.value };
      assert.equal(fast.qty, full.qty, `#${n} d=${d}: miktar`);
      assert.equal(fast.value, full.value, `#${n} d=${d}: değer`);
    }
  }
});

test("değişiklik tespiti: miktarlar (değerleme değil), birim ailesi değişen sayım, izlenmeyen kalem, Listede olmayanlar; anahtar", () => {
  const a = seal(dec(12, 0));
  const same = resealChanges({ summary: a.summary, opening: OPENING, nextOpening: a.nextOpening, closing: dec(12, 0) });
  assert.deepEqual(same.changes, []);
  assert.equal(same.extrasChanged, false);
  // Yalnız fiyat değişimi değişiklik değildir
  const priced = dec(12, 0);
  priced.groups[0].lines[1] = engineLine(CUPS, 0, 1, 9.9);
  assert.deepEqual(resealChanges({ summary: a.summary, opening: OPENING, nextOpening: a.nextOpening, closing: priced }).changes, []);
  // Listede olmayanlar'ın fiyatı (girilen) değeri değiştirir: değişiklik
  const extra = resealChanges({ summary: a.summary, opening: OPENING, nextOpening: a.nextOpening, closing: dec(12, 0, 0.3, [{ name: "Peçete kolisi", qty: 2, unitPrice: 160 }]) });
  assert.equal(extra.extrasChanged, true);
  assert.notEqual(extra.key, same.key);
  // Birim ailesi değişen sayım (çekirdek ADET'le sayıldı): sayılmamış sayılır, mühürle aynı kural
  const family = dec(12, 0);
  family.groups[0].lines[0] = { ...engineLine(COFFEE, 12, 1, 0.55, COFFEE_POOL), countUnit: "ADET" };
  const fam = resealChanges({ summary: a.summary, opening: OPENING, nextOpening: a.nextOpening, closing: family });
  assert.deepEqual(fam.changes.map((c) => [c.ingredientId, c.before, c.after]), [[COFFEE.id, 12000, null]]);
  // Aynı sayım aynı anahtar (ekran ile sunucu)
  assert.equal(resealChanges({ summary: a.summary, opening: OPENING, nextOpening: a.nextOpening, closing: dec(12, 24) }).key, resealChanges({ summary: a.summary, opening: OPENING, nextOpening: a.nextOpening, closing: dec(12, 24) }).key);
});

test("su ve buz mühürden sonra değişir: fotoğraftaki hâl esas (kart ve yeniden mühür değişiklik görmez); eski fotoğrafta özetten; fotoğrafsız bugünkü gibi", () => {
  const a = seal(dec(12, 0));
  assert.deepEqual(a.inputs.water, [WATER.id], "fotoğraf mühür anının su ve buzunu tutar");
  // Sayım aynı; çekirdek su ve buz yapıldı, su su ve buz olmaktan çıktı
  const swapped = dec(12, 0);
  const g = swapped.groups[0];
  g.lines = g.lines.map((l) =>
    l.ingredient.id === COFFEE.id ? { ...l, ingredient: { ...l.ingredient, priceSource: "water" } } : l.ingredient.id === WATER.id ? { ...l, ingredient: { ...l.ingredient, priceSource: "manual" } } : l,
  );
  const base = { summary: a.summary, opening: OPENING, nextOpening: a.nextOpening, closing: swapped };
  for (const inputs of [a.inputs, roundTrip(a.inputs)]) {
    const d = resealChanges({ ...base, inputs });
    assert.deepEqual([d.changes, d.extrasChanged], [[], false], "fotoğrafla: değişiklik yok");
    assert.equal(resealLedger({ ...base, inputs, sealNo: 2 }), null, "yeniden mühür bir şey yazmaz");
  }
  // Su ve buz alanı olmayan (önceki sürümün) fotoğrafı: özette sayılmış çekirdek su ve buz değildi; su için bilgi yok, bugünkü
  const { water: _w, ...older } = a.inputs;
  void _w;
  const old = resealChanges({ ...base, inputs: older });
  assert.deepEqual(old.changes.map((c) => [c.ingredientId, c.before, c.after, c.tracked]), [[WATER.id, null, 18000, false]]);
  // Fotoğrafsız: bugünkü davranış (kart çekirdeği sayılmadı diye gösterir)
  const none = resealChanges(base);
  assert.deepEqual(none.changes.map((c) => [c.ingredientId, c.before, c.after]), [[COFFEE.id, 12000, null], [WATER.id, null, 18000]]);
});

test("ret nedenleri sırayla: fotoğrafsız mühür, son dönem değil ya da sonraki dönem açık değil, ay kapalı, sayım eksik", () => {
  const ok = { hasInputs: true, nextOpen: true, closingMonth: "2026-12", monthClosed: false, count: { counted: 5, total: 5 } };
  assert.equal(resealIssue(ok), null);
  assert.equal(resealIssue({ ...ok, hasInputs: false, nextOpen: false }), RESEAL_NO_INPUTS_TEXT);
  assert.match(RESEAL_NO_INPUTS_TEXT, /fotoğrafı saklanmadan.*yeniden mühürlenemez/);
  assert.equal(resealIssue({ ...ok, nextOpen: false, monthClosed: true }), RESEAL_NOT_LAST_TEXT);
  assert.match(RESEAL_NOT_LAST_TEXT, /son mühürlü dönemi/);
  assert.match(resealIssue({ ...ok, monthClosed: true, count: { counted: 1, total: 5 } }) ?? "", /Aralık 2026 Dönem kapanışı'nda kapalı/);
  assert.match(resealIssue({ ...ok, count: { counted: 4, total: 5 } }) ?? "", /Aralık 2026 sayımı eksik \(4 \/ 5 kalem\)/);
});

test("onay penceresi ve kart: neyin değişeceği sade Türkçe; değişmeyenler, saklanan eski rakamlar, ekrandan geri alınamaz", () => {
  const state: LedgerResealState = {
    periodId: 3,
    closingMonth: "2026-12",
    startsOn: "2026-12-01",
    endsOn: "2026-12-31",
    nextStartsOn: "2027-01-01",
    changes: [
      { ingredientId: 1, name: "Espresso çekirdeği", countUnit: "KG", factor: 1000, before: 12000, after: 14500, tracked: true },
      { ingredientId: 2, name: "Karton bardak", countUnit: "ADET", factor: 1, before: 0, after: 24, tracked: true },
    ],
    extrasChanged: false,
    key: "k",
    issue: null,
    diffDelta: 1234.5,
    nextDelta: -10,
    todayPriced: [],
  };
  const c = resealConfirmText({ branch: "Tuzla", state });
  assert.equal(c.title, "Tuzla: stok dönemi Aralık 2026 sayımıyla yeniden mühürlensin mi?");
  const text = c.lines.join("\n");
  assert.match(text, /2 kalemde değişti: Espresso çekirdeği 12 KG → 14,5 KG; Karton bardak 0 ADET → 24 ADET/);
  assert.match(text, /Yalnız bu kalemlerin sayımı yeni sayıma göre düzeltilir/);
  assert.match(text, /hareketleri ve eski sayım farkı satırları değişmez; değişen her kalem için ek bir sayım farkı satırı yazılır\./);
  assert.doesNotMatch(text, /satır yazılmaz|bugünkü fiyatla/);
  assert.match(text, /01\.01\.2027 tarihinde açılan dönemin açılışı bu kalemlerde yeni sayımla değişir/);
  assert.match(text, /sayım farkı \+1\.234,50\s₺, 01\.01\.2027 açılışı −10,00\s₺ değişir/);
  assert.match(text, /transfer kayıtları değişmez/);
  assert.match(text, /Önceki özet ve önceki açılış saklanır/);
  assert.match(text, /ekrandan geri alınamaz/);
  const card = resealStateText(state);
  assert.match(card, /^Aralık 2026 sayımı mühürden sonra 2 kalemde değişti/);
  assert.match(card, /Yeniden mühürle'ye basın/);
  assert.match(resealStateText({ ...state, issue: RESEAL_NO_INPUTS_TEXT, diffDelta: null, nextDelta: null }), /yeniden mühürlenemez/);
  assert.doesNotMatch(resealConfirmText({ branch: "Tuzla", state: { ...state, diffDelta: null, nextDelta: null } }).lines.join(" "), /₺/);

  // İzlenmeyen kalem ve Listede olmayanlar: satır yazılmaz, yalnız özet ve açılış
  const mixed = resealConfirmText({
    branch: "Tuzla",
    state: { ...state, changes: [state.changes[0], { ingredientId: 9, name: "Fındık şurubu", countUnit: "ADET", factor: 1, before: null, after: 3, tracked: false }], extrasChanged: true, todayPriced: ["Fındık şurubu"] },
  }).lines.join("\n");
  assert.match(mixed, /dönem başında izlenen ve sayımı değişen her kalem için ek bir sayım farkı satırı yazılır\. Dönem başında izlenmeyen kalemlerde ve Listede olmayanlar'da \(su dahil\) satır yazılmaz; yalnız dönemin özeti ve sonraki açılış düzelir\./);
  assert.match(mixed, /Mühürden sonra listeye eklenen Fındık şurubu mühür anının fiyatıyla değil, bugünkü fiyatla değerlenir\./);
  const extrasOnly = resealConfirmText({ branch: "Tuzla", state: { ...state, changes: [], extrasChanged: true } }).lines.join("\n");
  assert.match(extrasOnly, /eski sayım farkı satırları değişmez, yeni sayım farkı satırı yazılmaz\. Listede olmayanlar'da \(su dahil\) satır yazılmaz/);
  assert.doesNotMatch(extrasOnly, /ek bir sayım farkı satırı yazılır/);

  // Bildirim ve işlem geçmişi: yalnız Listede olmayanlar değişince "1 kalem" demez
  assert.equal(resealDoneText({ items: 2, extras: false, moves: 2 }), "2 kalemin sayım düzeltmesi deftere geçti (2 sayım farkı satırı eklendi).");
  assert.equal(resealDoneText({ items: 0, extras: true, moves: 0 }), "Listede olmayanlar'ın sayım düzeltmesi deftere geçti (sayım farkı satırı yazılmadı, yalnız dönemin özeti ve sonraki açılış düzeldi).");
  assert.equal(resealDoneText({ items: 1, extras: true, moves: 1 }), "1 kalemin ve Listede olmayanlar'ın sayım düzeltmesi deftere geçti (1 sayım farkı satırı eklendi).");
});

test("sabah işinin hata kaydı satırı: sorgunun parametreleri (özet, tutar) kayda girmez", () => {
  const e = Object.assign(new Error('Failed query: update "stock_ledger_periods" set "summary" = $1\nparams: {"gizli":1234}'), { query: 'update "stock_ledger_periods" set "summary" = $1', params: ['{"gizli":1234}'] });
  const entry = jobErrorEntry(e, "Sabah işi · stok defteri (mühür) · Tuzla")!;
  assert.equal(entry.source, "server");
  assert.equal(entry.detail, "Sabah işi · stok defteri (mühür) · Tuzla");
  assert.match(entry.message, /stock_ledger_periods/);
  assert.doesNotMatch(`${entry.message} ${entry.stack ?? ""}`, /gizli|1234/);
});
