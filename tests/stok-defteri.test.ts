// Sürekli stok defterinin saf çekirdeği (src/lib/stok-defteri; belge docs/STOK-DEFTERI.md, tasarım
// docs/planlar/surekli-stok.md §5, §6, §16): FIFO yürüyüşü (en eski önce, aynı gün giriş önce, eksik parti ve sonraki
// girişin kapatması, iade en yeniden), birimler, başlangıç sayımının seçimi ve açılış değerinin Stok sayımı tutarına
// eşitliği (motorun stockSheet'iyle).
// Çalıştırma: npx tsx --test tests/stok-defteri.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createModel } from "../src/lib/calc/engine";
import type { PurchaseLot } from "../src/lib/calc/fifo";
import type { Dataset, Ingredient } from "../src/lib/calc/types";
import {
  countUnitAtCount,
  displayUnit,
  fromBaseQty,
  latestCompleteCount,
  needsRecount,
  onHand,
  onHandValue,
  openingFromSheet,
  openingMoves,
  openingViewNote,
  orderMoves,
  sheetComplete,
  startIssue,
  startsOnFor,
  toBaseQty,
  unitAtCount,
  walkFifo,
  type LedgerMoveInput,
  type StartCheck,
} from "../src/lib/stok-defteri";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

const giris = (date: string, qty: number, unitCost: number, ref: string | null = null): LedgerMoveInput => ({ date, kind: "fatura", qty, unitCost, ref });
const satis = (date: string, qty: number): LedgerMoveInput => ({ date, kind: "satis", qty: -qty });

// ---------------------------------------------------------------- FIFO yürüyüşü (test stratejisi 1)

test("FIFO: tek parti; çıkış kendi maliyetiyle, bakiye değeri = hareketlerin toplamı", () => {
  const w = walkFifo([giris("2026-12-01", 1000, 0.4), satis("2026-12-02", 300)], 0.5);
  assert.equal(w.qty, 700);
  close(w.moves[1].value, -120, "satış değeri");
  close(w.value, 280, "bakiye değeri");
  close(
    w.moves.reduce((a, m) => a + m.value, 0),
    w.value,
    "toplam",
  );
});

test("FIFO: iki partiye yayılan çıkış en eskiden başlar", () => {
  const w = walkFifo([giris("2026-12-01", 500, 0.3, "fatura:1"), giris("2026-12-03", 500, 0.5, "fatura:2"), satis("2026-12-04", 700)], 1);
  close(w.moves[2].value, -(500 * 0.3 + 200 * 0.5), "çıkış 500@0,3 + 200@0,5");
  assert.deepEqual(
    w.layers.map((l) => [l.qty, l.unitCost, l.ref]),
    [[300, 0.5, "fatura:2"]],
  );
});

test("FIFO: aynı gün giriş çıkıştan önce (mal sabah gelir), verilen sıra korunur", () => {
  const ordered = orderMoves([satis("2026-12-05", 100), giris("2026-12-05", 100, 1), giris("2026-12-04", 50, 2)]);
  assert.deepEqual(
    ordered.map((m) => [m.date, m.qty]),
    [
      ["2026-12-04", 50],
      ["2026-12-05", 100],
      ["2026-12-05", -100],
    ],
  );
  const w = walkFifo([satis("2026-12-05", 100), giris("2026-12-05", 100, 1)], 9);
  assert.equal(w.shortQty, 0, "aynı günün faturası aynı günün satışını karşılar");
  close(w.value, 0, "bakiye 0");
});

test("FIFO: katman kalmazsa eksik parti (eksi bakiye) ay sonu fiyatıyla; sonraki giriş önce eksiği kapatır ve değeri girişin fiyatına döner", () => {
  const open = walkFifo([giris("2026-12-01", 100, 1), satis("2026-12-02", 250)], 2);
  assert.equal(open.qty, -150);
  assert.equal(open.shortQty, 150);
  close(open.moves[1].value, -(100 * 1 + 150 * 2), "eksik kısım ay sonu fiyatıyla");
  close(open.value, -300, "eksi bakiyenin değeri");
  const closed = walkFifo([giris("2026-12-01", 100, 1), satis("2026-12-02", 250), giris("2026-12-06", 400, 3)], 2);
  assert.equal(closed.qty, 250);
  assert.equal(closed.shortQty, 0);
  close(closed.moves[1].value, -(100 * 1 + 150 * 3), "kapanan eksik girişin fiyatıyla");
  assert.equal(closed.moves[1].shortQty, 0);
  assert.deepEqual(
    closed.layers.map((l) => [l.qty, l.unitCost]),
    [[250, 3]],
  );
  close(
    closed.moves.reduce((a, m) => a + m.value, 0),
    closed.value,
    "toplam = bakiye",
  );
});

test("FIFO: iade tarihinde ya da öncesinde girmiş EN YENİ katmandan düşer", () => {
  const w = walkFifo([giris("2026-12-01", 100, 1), giris("2026-12-03", 100, 2), { date: "2026-12-04", kind: "iade", qty: -60 }, satis("2026-12-05", 50)], 9);
  close(w.moves[2].value, -120, "iade 60@2 (en yeni)");
  close(w.moves[3].value, -50, "satış yine en eskiden 50@1");
  assert.deepEqual(
    w.layers.map((l) => [l.qty, l.unitCost]),
    [
      [50, 1],
      [40, 2],
    ],
  );
});

// ---------------------------------------------------------------- Birimler (test stratejisi 2)

test("birimler: sayım, bağlantı ve zayi çarpanları; ekran birimi; birim ailesi değişince yeniden sayılmalı", () => {
  assert.equal(toBaseQty(2.5, 1000), 2500, "2,5 KG = 2500 gr");
  assert.equal(toBaseQty(3, null), 3, "çarpansız adet");
  assert.equal(toBaseQty(2, 12_000), 24_000, "1 koli = 12.000 ml");
  assert.equal(fromBaseQty(2500, 1000), 2.5);
  assert.equal(fromBaseQty(7, 0), 7, "0 çarpan 1 sayılır");
  assert.deepEqual(displayUnit({ unit: "gr", countUnit: "KG" }), { unit: "KG", factor: 1000 });
  assert.deepEqual(displayUnit({ unit: "ml", countUnit: null }), { unit: "LT", factor: 1000 });
  assert.deepEqual(displayUnit({ unit: "dilim", countUnit: null }), { unit: "DİLİM", factor: 1 });
  assert.equal(needsRecount("gr", "adet"), true);
  assert.equal(needsRecount("gr", "ml"), false);
  assert.equal(needsRecount("adet", "dilim"), false);
});

test("birimler: sayım anındaki birim sayımın çarpanından çıkar (bugünkü birim başka ailedeyse sayımınki)", () => {
  assert.equal(unitAtCount("gr", 1000, "KG"), "gr", "birim değişmedi");
  assert.equal(unitAtCount("adet", 1000, "KG"), "gr", "KG sayıldı, sonra adet'e çevrildi");
  assert.equal(unitAtCount("adet", 1000, "LT"), "ml");
  assert.equal(unitAtCount("gr", 1, "ADET"), "adet", "ADET sayıldı, sonra gr'a çevrildi");
  assert.equal(unitAtCount("gr", 1, "DİLİM"), "dilim");
  assert.equal(unitAtCount("ml", 1000, "KG"), "ml", "aynı ailede bugünkü birim (gr ↔ ml yeniden sayım istemez)");
  assert.equal(unitAtCount("dilim", 1, "ADET"), "dilim");
  assert.equal(unitAtCount("adet", null, "ADET"), "adet", "çarpansız eski sayım: bugünkü birim");
  // Sayım biriminin adı: bugünkü malzemeden kesin çıkıyorsa o, birim ailesi değiştiyse iki ad birlikte
  assert.equal(countUnitAtCount({ unit: "ml", countUnit: "LT" }, 1000, "LT"), "LT");
  assert.equal(countUnitAtCount({ unit: "gr", countUnit: null }, 1000, "KG"), "KG");
  assert.equal(countUnitAtCount({ unit: "adet", countUnit: "ADET" }, 1000, "KG"), "KG/LT", "LT ile sayılıp adet'e çevrilen süt KG yazmaz");
  assert.equal(countUnitAtCount({ unit: "gr", countUnit: "KG" }, 1, "ADET"), "ADET/DİLİM");
  assert.equal(countUnitAtCount({ unit: "dilim", countUnit: "DİLİM" }, 1, "DİLİM"), "DİLİM");
  assert.equal(countUnitAtCount({ unit: "adet", countUnit: "ADET" }, null, "ADET"), "ADET", "çarpansız eski sayım: tablonun adı");
  assert.equal(unitAtCount("adet", 1000, "KG/LT"), "gr", "iki adlı sayımda da rozet ailesini bilir");
});

// ---------------------------------------------------------------- Başlangıç (test stratejisi 5)

const check = (over: Partial<StartCheck> = {}): StartCheck => ({
  isTill: true,
  open: false,
  month: "2026-11",
  latestComplete: "2026-11",
  lastOpening: null,
  switchDay: "2026-11-29",
  ...over,
});

test("başlangıç: ilk gün sayım ayının ertesi ayının 1'i (K1: Kasım sayımı → 1 Aralık)", () => {
  assert.equal(startsOnFor("2026-11"), "2026-12-01");
  assert.equal(startsOnFor("2026-12"), "2027-01-01");
});

test("başlangıç: yalnız en son tam sayım; yarım sayım ve ileri tarihli ay seçilmez", () => {
  const complete = new Set(["2026-09", "2026-11", "2027-02"]);
  assert.equal(latestCompleteCount(["2026-09", "2026-10", "2026-11", "2026-12", "2027-02"], (m) => complete.has(m), "2026-12"), "2026-11", "Aralık yarım, Şubat ileri tarihli");
  assert.equal(latestCompleteCount(["2026-10"], () => false, "2026-12"), null);
  assert.equal(startIssue(check()), null, "Kasım sayımı, Tuzla 29 Kasım'da AsilPOS'a geçti");
  assert.equal(startIssue(check({ switchDay: "2026-11-22" })), null, "Marina 22 Kasım");
  assert.match(startIssue(check({ month: "2026-10" }))!, /en son tam sayımından/);
  assert.match(startIssue(check({ latestComplete: null }))!, /tam bir sayımı yok/);
  assert.match(startIssue(check({ open: true }))!, /zaten açık/);
  assert.match(startIssue(check({ isTill: false }))!, /kasası olan/);
});

test("başlangıç geri alınamaz: yeniden başlatma yalnız son başlangıçtan daha yeni bir tam sayımla", () => {
  assert.match(startIssue(check({ lastOpening: "2026-11" }))!, /geri alınamaz/);
  assert.match(startIssue(check({ lastOpening: "2026-12", month: "2026-11" }))!, /geri alınamaz/);
  assert.equal(startIssue(check({ lastOpening: "2026-10" })), null, "Ekim'den açılıp durdurulmuş defter Kasım'la yeniden açılır");
});

test("başlangıç: satışlar ilk günden itibaren AsilPOS'tan gün gün gelmiyorsa reddedilir", () => {
  assert.match(startIssue(check({ switchDay: null }))!, /AsilPOS/, "Eski kasadaki şube");
  assert.match(startIssue(check({ switchDay: "2026-12-05" }))!, /AsilPOS/, "geçiş başlangıçtan sonra");
  assert.equal(startIssue(check({ switchDay: "2026-12-01" })), null, "geçiş tam ilk gün");
});

// ---------------------------------------------------------------- Açılış = Stok sayımı tutarı (motorla)

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-12" };
const countable = base.ingredients.filter((i) => i.active && i.countUnit && i.priceSource !== "water");
const kg = countable.find((i) => i.countUnit === "KG")!;
const adet = countable.find((i) => i.countUnit === "ADET")!;
assert.ok(kg && adet, "tohumda KG ve ADET ile sayılan malzeme var");
const water = base.ingredients.find((i) => i.priceSource === "water");

const withPrice = (ing: Ingredient, packagePrice: number, packageSize: number): Ingredient => ({ ...ing, packagePrice, packageSize });
const lot = (ingredientId: number, date: string, qty: number, cost: number, invoiceId: number): PurchaseLot => ({ ingredientId, invoiceId, date, qty, cost });

/** Kasım 2026 sayımı: listedeki her kalem sayılmış (tam); KG kalemi iki faturaya ve ay sonu fiyatına yayılır */
function novemberModel(opts: { partial?: boolean; extras?: boolean } = {}) {
  const listed = base.ingredients.filter((i) => i.countUnit && (i.active || false));
  const counts = listed
    .filter((i) => !(opts.partial && i.id === adet.id))
    .map((i) => ({ month: "2026-11", ingredientId: i.id, qty: i.id === kg.id ? 10 : i.id === adet.id ? 24 : 1, factor: i.countUnit === "KG" || i.countUnit === "LT" ? 1000 : 1 }));
  return createModel({
    ...base,
    settings: { ...base.settings, stokFifoBaslangic: "2026-10" },
    ingredients: base.ingredients.map((i) => (i.id === kg.id ? withPrice(i, 450, 1000) : i)),
    stockCounts: counts,
    stockExtras: opts.extras ? [{ id: 1, month: "2026-11", name: "Kağıt havlu (koli)", unit: "ADET", qty: 2, unitPrice: 85.5 }] : [],
    purchaseLots: [lot(kg.id, "2026-11-03", 4000, 4 * 350, 901), lot(kg.id, "2026-11-20", 5000, 5 * 400, 902)],
  });
}

test("açılış değeri = Stok sayımı tutarı (malzemeler + su + listede olmayanlar), katmanlar en eskiden yeniye", () => {
  const m = novemberModel({ extras: true });
  const sheet = m.stockSheet("2026-11");
  assert.ok(sheetComplete(sheet), "Kasım sayımı tam");
  const o = openingFromSheet(sheet);
  assert.equal(o.month, "2026-11");
  assert.equal(o.startsOn, "2026-12-01");
  assert.equal(o.value, sheet.total, "açılış değeri Stok sayımı tutarının ta kendisi");
  close(o.lines.reduce((a, l) => a + l.value, 0) + o.extras.reduce((a, e) => a + e.value, 0), sheet.total, "kalemlerin toplamı");
  assert.ok(o.extras.some((e) => e.reason === "listede-yok" && e.name === "Kağıt havlu (koli)"));
  if (water) assert.equal(o.lines.some((l) => l.ingredientId === water.id), false, "su ve buz defterde izlenmez");
  // KG kalemi: 10 KG = 5@400 (20 Kas) + 4@350 (3 Kas) + 1 KG ay sonu fiyatı (450); defterde en eski önce
  const k = o.lines.find((l) => l.ingredientId === kg.id)!;
  assert.equal(k.qty, 10_000);
  assert.deepEqual(
    k.layers.map((l) => [l.qty, Math.round(l.unitCost * 1000), l.ref, l.estimated]),
    [
      [1000, 450, null, true],
      [4000, 350, "fatura:901", false],
      [5000, 400, "fatura:902", false],
    ],
  );
  close(k.value, 5 * 400 + 4 * 350 + 450, "KG kaleminin tutarı");
  assert.ok(k.layers.every((l) => l.date === "2026-12-01" && l.kind === "baslangic"));
  // Eldeki stok (ST1-1): bakiye başlangıçtır, değeri aynı
  const lines = onHand(o);
  close(onHandValue(lines, o), sheet.total, "eldeki stok toplamı");
  const kLine = lines.find((l) => l.ingredientId === kg.id)!;
  assert.equal(kLine.countQty, 10);
  assert.equal(kLine.countUnit, "KG");
  assert.deepEqual(kLine.last, { date: "2026-12-01", kind: "baslangic" });
  close(kLine.value, k.value, "KG kaleminin eldeki değeri");
});

test("başlangıç katmanlarından sonraki çıkış en eski (faturası bulunamayan) parçadan başlar", () => {
  const o = openingFromSheet(novemberModel().stockSheet("2026-11"));
  const k = o.lines.find((l) => l.ingredientId === kg.id)!;
  const w = walkFifo([...openingMoves(k.layers, o.startsOn), satis("2026-12-02", 1500)], k.fallbackUnit);
  close(w.moves.at(-1)!.value, -(1000 * 0.45 + 500 * 0.35), "1 KG ay sonu fiyatı + 0,5 KG 3 Kasım faturası");
});

test("yarım sayım tam değildir; açılış yine Stok sayımı tutarıdır ama 'tam değil' der", () => {
  const sheet = novemberModel({ partial: true }).stockSheet("2026-11");
  assert.equal(sheetComplete(sheet), false);
  const o = openingFromSheet(sheet);
  assert.equal(o.complete, false);
  assert.equal(o.value, sheet.total);
  assert.equal(o.lines.some((l) => l.ingredientId === adet.id), false, "sayılmayan kalem defterde yok");
});

test("sayımdan sonra birimi gr'dan adet'e çevrilen malzeme 'yeniden sayılmalı' (açılış sayım anının birimini taşır)", () => {
  const counted = novemberModel().stockSheet("2026-11");
  const o = openingFromSheet(counted);
  assert.equal(o.lines.find((l) => l.ingredientId === kg.id)!.unit, "gr");
  assert.equal(onHand(o, new Map(), () => "gr").find((l) => l.ingredientId === kg.id)!.recount, false, "birim aynı");
  // Aynı sayım, malzemenin birimi sonradan adet (Hammaddeler'de onaylı birim değişikliği): sayım satırının malzemesi
  // bugünkü kayıttır, çarpanı (1000) sayım anınınki
  const changed = createModel({
    ...base,
    settings: { ...base.settings, stokFifoBaslangic: "2026-10" },
    ingredients: base.ingredients.map((i) => (i.id === kg.id ? { ...withPrice(i, 450, 1000), unit: "adet" as const, countUnit: "ADET" } : i)),
    stockCounts: counted.groups.flatMap((g) => g.lines.filter((l) => l.qty !== null).map((l) => ({ month: "2026-11", ingredientId: l.ingredient.id, qty: l.qty!, factor: l.factor }))),
    stockExtras: [],
    purchaseLots: [],
  });
  const o2 = openingFromSheet(changed.stockSheet("2026-11"));
  const k2 = o2.lines.find((l) => l.ingredientId === kg.id)!;
  assert.equal(k2.unit, "gr", "sayım anında gr (KG ile sayıldı)");
  // Bugünkü birim adet: çarpan (1000) KG ile LT'yi ayırmaz, birim geçmişi saklanmaz; yanlış ad yerine ikisi birden
  assert.equal(k2.countUnit, "KG/LT", "ekran yanlış olabilecek birim adını yazmaz");
  const units = new Map(changed.ds.ingredients.map((i) => [i.id, i.unit]));
  const lines = onHand(o2, new Map(), (id) => units.get(id));
  assert.equal(lines.find((l) => l.ingredientId === kg.id)!.recount, true, "yeniden sayılmalı");
  assert.ok(lines.filter((l) => l.ingredientId !== kg.id).every((l) => !l.recount), "birimi değişmeyenler işaretlenmez");
});

test("açılış Yalnız şube görünümüyle: Stok sayımı ekranı firma genelindeyse not çıkar (tek şubede çıkmaz)", () => {
  assert.equal(openingViewNote("sube", 2), null);
  assert.match(openingViewNote("firma", 2)!, /Firma geneli görünümde; defter Yalnız şube görünümüyle/);
  assert.equal(openingViewNote("firma", 1), null, "tek şube açıkken iki görünüm aynı");
});

test("Tuzla ve Marina ayrı: her şubenin açılışı kendi sayımının tutarı", () => {
  // Motor şube başına okunur (loadModel({ scope })): iki ayrı sayım, iki ayrı açılış
  const tuzla = novemberModel().stockSheet("2026-11");
  const marina = createModel({ ...base, stockCounts: [{ month: "2026-11", ingredientId: adet.id, qty: 3, factor: 1 }], stockExtras: [], purchaseLots: [] }).stockSheet("2026-11");
  const a = openingFromSheet(tuzla);
  const b = openingFromSheet(marina);
  assert.equal(a.value, tuzla.total);
  assert.equal(b.value, marina.total);
  assert.notEqual(a.value, b.value);
});
