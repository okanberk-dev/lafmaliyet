// Sürekli stok defteri: sayımın kesinleşmesi ve dönem mührü, saf çekirdek (src/lib/stok-defteri/muhur.ts; tasarım
// docs/planlar/surekli-stok.md §10.1, §10.2, §16 test 6–7; ST1-6 dilim 1). Kesinleşme (ertesi ayın 11'i, Dönem kapanışı,
// yöneticinin mührü), dönemi kapatan sayımın seçimi, sayım farkı (kaçak FIFO ile en eski katmandan, fazla son alış
// fiyatıyla, eksiyle kapanan dönemde fark önce eksiği kapatır), sayım farkının günün en sonunda yürümesi, hareketlerin
// toplamı = kapanış − açılış, yeni dönem sayımın kendi katmanlarıyla ve "değerleme farkı", yeniden sayılmalı / sayılmayan /
// izlenmeyen kalem; girdiler değişmez, aynı girdi aynı mührü verir.
// Çalıştırma: npx tsx --test tests/stok-defteri-muhur.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { COUNT_GRACE_DAYS } from "../src/app/panel/sayim/logic";
import type { StockLine, StockSheet } from "../src/lib/calc/engine";
import type { StockLayer } from "../src/lib/calc/fifo";
import type { Ingredient, Unit } from "../src/lib/calc/types";
import {
  closingCountOf,
  COUNT_FINAL_DAY,
  countFinalDay,
  countFinality,
  onHand,
  openingFromSheet,
  orderMoves,
  sealIssue,
  sealLedger,
  walkFifo,
  type LedgerMoveInput,
  type LedgerSeal,
} from "../src/lib/stok-defteri";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

// ---------------------------------------------------------------- Kesinleşme ve kapanış sayımı (§10.1)

test("kesinleşme günü ertesi ayın 11'i: personelin düzeltme penceresi (10. gün) kapandıktan sonra", () => {
  assert.equal(COUNT_FINAL_DAY, COUNT_GRACE_DAYS + 1, "personel penceresiyle aynı kural");
  assert.equal(countFinalDay("2026-12"), "2027-01-11");
  assert.equal(countFinalDay("2026-11"), "2026-12-11");
});

test("sayım ertesi ayın 11'inde, ay kapanınca ya da yöneticinin mührüyle kesinleşir (hangisi önce)", () => {
  const base = { month: "2026-12", closedMonths: [] as string[] };
  assert.equal(countFinality({ ...base, today: "2027-01-10" }), null, "10'u: pencere açık");
  assert.equal(countFinality({ ...base, today: "2027-01-11" }), "pencere");
  assert.equal(countFinality({ ...base, today: "2027-02-03" }), "pencere");
  assert.equal(countFinality({ ...base, today: "2027-01-05", closedMonths: ["2026-12"] }), "kapanis", "Dönem kapanışı");
  assert.equal(countFinality({ ...base, today: "2027-01-05", closedMonths: ["2026-11"] }), null, "başka ayın kapanışı saymaz");
  assert.equal(countFinality({ ...base, today: "2027-01-02", manual: true }), "elle");
});

test("dönemi kapatan sayım: açılıştan sonraki ilk TAM ay sonu sayımı, ayı bitmiş; yarım ay atlanır, süren ay seçilmez", () => {
  const complete = new Set(["2026-11", "2026-12", "2027-02"]);
  const isComplete = (m: string) => complete.has(m);
  const months = ["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"];
  assert.equal(closingCountOf({ openingMonth: "2026-11", months, isComplete, today: "2027-01-11" }), "2026-12");
  assert.equal(closingCountOf({ openingMonth: "2026-11", months, isComplete, today: "2026-12-31" }), null, "Aralık bitmedi");
  // Ocak yarım: Aralık'tan açılan dönemi Şubat kapatır (Şubat bitince)
  assert.equal(closingCountOf({ openingMonth: "2026-12", months, isComplete, today: "2027-02-20" }), null, "Ocak yarım, Şubat sürüyor");
  assert.equal(closingCountOf({ openingMonth: "2026-12", months, isComplete, today: "2027-03-01" }), "2027-02");
  assert.equal(closingCountOf({ openingMonth: "2026-12", months: ["bozuk", "2026-12"], isComplete, today: "2027-03-01" }), null);
});

test("mühürlenemezse sebep: açık dönem yok, kapanış sayımı yok, kesinleşmedi", () => {
  assert.match(sealIssue({ open: false, closing: null, finality: null }) ?? "", /açık sürekli stok yok/);
  assert.match(sealIssue({ open: true, closing: null, finality: null }) ?? "", /tam bir ay sonu sayımı yok/);
  assert.match(sealIssue({ open: true, closing: "2026-12", finality: null, finalDay: "11.01.2027" }) ?? "", /kesinleşmedi \(11\.01\.2027/);
  assert.equal(sealIssue({ open: true, closing: "2026-12", finality: "pencere" }), null);
});

// ---------------------------------------------------------------- Sayım tablosu (Stok sayımı'nın şube kipi) taklidi

const ing = (id: number, name: string, unit: Unit, countUnit: string, priceSource: Ingredient["priceSource"] = "manual") =>
  ({ id, name, unit, countUnit, priceSource }) as unknown as Ingredient;
const COFFEE = ing(1, "Espresso çekirdeği", "gr", "KG");
const CUPS = ing(2, "Karton bardak", "adet", "ADET");
const SUGAR = ing(3, "Toz şeker", "gr", "KG");
const SYRUP = ing(4, "Karamel şurup", "ml", "LT");
const NEWBIE = ing(5, "Yeni çay", "gr", "KG");
const WATER = ing(6, "Su", "ml", "LT", "water");

/** Katman (Stok sayımı en yeniden eskiye verir) */
const layer = (qty: number, unitCost: number, invoiceId: number | null): StockLayer => ({ qty, unitCost, invoiceId, date: null, fallback: invoiceId === null });

/** Sayım satırı: miktar sayım biriminde; katmanlar verilirse FIFO, yoksa son fiyat (amount = miktar × fiyat) */
function line(i: Ingredient, qty: number | null, factor: number, amount: number, fallbackUnit: number, layers?: StockLayer[]): StockLine {
  return {
    ingredient: i,
    qty,
    factor,
    countUnit: i.countUnit!,
    unitPrice: 0,
    amount,
    amountVatIncl: amount,
    archived: false,
    passiveInUse: false,
    unitChanged: false,
    valuation: layers ? "fifo" : "son-fiyat",
    layers: layers ?? [],
    uncoveredQty: 0,
    pool: [],
    fallbackUnit,
  };
}

function sheet(month: string, lines: StockLine[], extras: { name: string; amount: number }[] = []): StockSheet {
  const ex = extras.map((e, i) => ({ id: i + 1, name: e.name, unit: "ADET", qty: 1, unitPrice: e.amount, amount: e.amount }));
  const linesTotal = lines.reduce((s, l) => s + l.amount, 0);
  const extrasTotal = ex.reduce((s, e) => s + e.amount, 0);
  return {
    month,
    valuation: "fifo",
    fifoCovered: 0,
    groups: [{ name: "Hepsi", lines, total: linesTotal, totalVatIncl: linesTotal }],
    extras: ex,
    extrasTotal,
    total: linesTotal + extrasTotal,
    totalVatIncl: linesTotal + extrasTotal,
    hasData: true,
  };
}

/**
 * Kasım (açılış): çekirdek 10 KG = 6 KG fatura @0,30 + 4 KG ay sonu fiyatı @0,40 (3400); bardak 24 @5 (120); şeker 1 KG @0,05
 * (50); şurup 2 LT @0,2 (400); su (izlenmez, 30); listede olmayan kağıt havlu (85)
 */
const NOV = sheet(
  "2026-11",
  [
    line(COFFEE, 10, 1000, 3400, 0.4, [layer(6000, 0.3, 2), layer(4000, 0.4, null)]),
    line(CUPS, 24, 1, 120, 5),
    line(SUGAR, 1, 1000, 50, 0.05),
    line(SYRUP, 2, 1000, 400, 0.2),
    line(WATER, 3, 1000, 30, 0.01),
  ],
  [{ name: "Kağıt havlu", amount: 85 }],
);

const move = (date: string, kind: LedgerMoveInput["kind"], qty: number, unitCost?: number, ref: string | null = null): LedgerMoveInput => ({
  date,
  kind,
  qty,
  ...(unitCost === undefined ? {} : { unitCost }),
  ref,
});

/** Aralık hareketleri (okuyucunun verdiği biçim: malzeme başına) */
function decemberMoves(): Map<number, LedgerMoveInput[]> {
  return new Map<number, LedgerMoveInput[]>([
    // Çekirdek: 5 Ara 2 KG satış (en eski 4 KG @0,40'tan), 10 Ara 1 KG fatura @0,35; 3 Ocak satışı döneme girmez
    [COFFEE.id, [move("2026-12-05", "satis", -2000, undefined, "gun-sonu:2026-12-05"), move("2026-12-10", "fatura", 1000, 0.35, "fatura:7"), move("2027-01-03", "satis", -500, undefined, "gun-sonu:2027-01-03")]],
    // Bardak: 10 satış, tutarsız mal girişi 5 (son alış fiyatı 5), 12 Ara fatura 12 @6
    [CUPS.id, [move("2026-12-03", "satis", -10, undefined, "gun-sonu:2026-12-03"), move("2026-12-08", "giris", 5, undefined, "giris:4"), move("2026-12-12", "fatura", 12, 6, "fatura:8")]],
    // Şeker: 2 Ara 0,5 KG fatura @0,06; 20 Ara 3,5 KG satış → 2 KG eksik (ay sonu fiyatı 0,05 ile)
    [SUGAR.id, [move("2026-12-02", "fatura", 500, 0.06, "fatura:9"), move("2026-12-20", "satis", -3500, undefined, "gun-sonu:2026-12-20")]],
    // Şurup: 1 LT satış (yeniden sayılmalı senaryosunda bakiyeye katılmaz)
    [SYRUP.id, [move("2026-12-15", "satis", -1000, undefined, "gun-sonu:2026-12-15")]],
    // Yeni çay: başlangıç sayımında yok (sayım listesine Aralık'ta girdi), 0,2 KG satış
    [NEWBIE.id, [move("2026-12-18", "satis", -200, undefined, "gun-sonu:2026-12-18")]],
  ]);
}

/**
 * Aralık sayımı (kapanış): çekirdek 8,5 KG (beklenen 9 → 0,5 KG kaçak), sayım tablosunun FIFO'su 1 KG @0,35 + 6 KG @0,30 + 1,5 KG
 * Aralık ay sonu fiyatı @0,42 = 2780; bardak 33 (beklenen 31 → 2 fazla), 33 × 6 = 198; şeker 0,5 KG (beklenen −2 KG) @0,06 = 30;
 * şurup sayılmadı (listeden çıktı); yeni çay 0,3 KG @0,5 = 150; su 40; kağıt havlu 90
 */
const DEC = sheet(
  "2026-12",
  [
    line(COFFEE, 8.5, 1000, 2780, 0.42, [layer(1000, 0.35, 7), layer(6000, 0.3, 2), layer(1500, 0.42, null)]),
    line(CUPS, 33, 1, 198, 6),
    line(SUGAR, 0.5, 1000, 30, 0.06),
    line(NEWBIE, 0.3, 1000, 150, 0.5),
    line(WATER, 4, 1000, 40, 0.01),
  ],
  [{ name: "Kağıt havlu", amount: 90 }],
);

const OPENING = openingFromSheet(NOV);

function sealDec(opts: { currentUnit?: (id: number) => Unit | undefined } = {}): LedgerSeal {
  return sealLedger({
    opening: OPENING,
    moves: decemberMoves(),
    closing: DEC,
    currentUnit: opts.currentUnit,
    ignore: new Set([WATER.id]),
    warnings: { missingDays: ["2026-12-24"], pendingSales: 2, pendingEntries: 1 },
  });
}

const lineOf = (seal: LedgerSeal, id: number) => seal.summary.lines.find((l) => l.ingredientId === id)!;
const rowsOf = (seal: LedgerSeal, id: number) => seal.moves.filter((m) => m.ingredientId === id);

test("mühür: dönem kapanış ayının son gününe kadar; sonraki ayın hareketi girmez", () => {
  const seal = sealDec();
  assert.equal(seal.closingMonth, "2026-12");
  assert.equal(seal.endsOn, "2026-12-31");
  assert.equal(seal.summary.startsOn, "2026-12-01");
  assert.ok(seal.moves.every((m) => m.date >= "2026-12-01" && m.date <= "2026-12-31"), "yalnız dönemin günleri");
  assert.equal(rowsOf(seal, COFFEE.id).some((m) => m.ref === "gun-sonu:2027-01-03"), false, "3 Ocak satışı yeni dönemindir");
});

test("kaçak (eksi fark) defterin sıradaki çıkacak katmanından: FIFO, en eski", () => {
  const seal = sealDec();
  const c = lineOf(seal, COFFEE.id);
  close(c.expected.qty, 9000, "beklenen");
  close(c.expected.value, 3400 - 2000 * 0.4 + 350, "beklenenin değeri");
  assert.equal(c.counted, 8500);
  close(c.diff!.qty, -500, "fark miktarı");
  // En eski katman: 4 KG @0,40'tan satış 2 KG yedi, kalan 2 KG @0,40; kaçak 0,5 KG oradan
  close(c.diff!.value, -500 * 0.4, "kaçak değeri en eski katmanın fiyatıyla");
  close(c.closing.qty, 8500, "kapanış = sayılan");
  close(c.closing.value, 2950 - 200, "kapanış değeri");
  const diffRow = rowsOf(seal, COFFEE.id).find((m) => m.kind === "sayim_farki")!;
  assert.deepEqual([diffRow.date, diffRow.ref], ["2026-12-31", "sayim:2026-12"]);
  close(diffRow.qty, -500, "saklanan fark");
});

test("fazla (artı fark) son alış fiyatıyla (dönemin en son girişi)", () => {
  const seal = sealDec();
  const b = lineOf(seal, CUPS.id);
  close(b.expected.qty, 24 - 10 + 5 + 12, "beklenen");
  close(b.diff!.qty, 2, "fazla");
  close(b.diff!.value, 2 * 6, "12 Aralık faturasının fiyatıyla");
  // Tutarsız mal girişi de son alış fiyatıyla (o an 5) girdi
  close(b.kinds.giris!.value, 5 * 5, "tutarsız mal girişi");
  close(b.closing.value, b.expected.value + 12, "kapanış");
});

test("eksiyle kapanan dönem: artı fark önce eksiği kapatır, eksik parçanın yeniden değerlenmesi farktadır", () => {
  const seal = sealDec();
  const s = lineOf(seal, SUGAR.id);
  assert.equal(s.short, true, "farktan önce eksi");
  close(s.expected.qty, -2000, "beklenen −2 KG");
  // Farktan önce: 1 KG @0,05 + 0,5 KG @0,06 + 2 KG eksik @0,05 (ay sonu fiyatı) = −180; açılış 50 + fatura 30
  close(s.expected.value, 50 + 30 - 180, "beklenenin değeri");
  close(s.diff!.qty, 2500, "fark 2,5 KG");
  // Fark son alış fiyatıyla (0,06) girer, önce 2 KG eksiği kapatır; kapanış 0,5 KG @0,06
  close(s.closing.value, 500 * 0.06, "kapanış 0,5 KG @0,06");
  // Fark = kapanış − beklenen = 130: 2 KG eksiğin ay sonu fiyatıyla (0,05) geri alınması + 0,5 KG @0,06 (yeniden değerleme
  // farkın içinde; satış açık dönemde görünen değeriyle kalır, iki kez sayılmaz)
  close(s.diff!.value, 30 - -100, "fark değeri = kapanış − beklenen (eksiğin yeniden değerlenmesi dahil)");
  close(s.diff!.value, 2000 * 0.05 + 500 * 0.06, "fark = eksiğin geri alınması + kalan fazla");
  close(s.kinds.satis!.value, -(1000 * 0.05 + 500 * 0.06 + 2000 * 0.05), "satış farksız yürüyüşün değeriyle (eksik parça ay sonu fiyatıyla)");
  close(s.opening.value + s.kinds.fatura!.value + s.kinds.satis!.value, s.expected.value, "açılış + türler = beklenen");
  const diffRow = rowsOf(seal, SUGAR.id).find((m) => m.kind === "sayim_farki")!;
  close(diffRow.value, s.diff!.value, "saklanan fark satırı = özetteki fark");
});

test("özet kendi içinde tutar: açılış + türler = beklenen, beklenen + fark = kapanış, saklanan satırlar = özet (miktar ve değer)", () => {
  // Hareketsiz iki kalem: biri aynen sayıldı, biri eksik sayıldı (hareketi yokken kaçak)
  const CINNAMON = ing(7, "Tarçın", "gr", "KG");
  const COCOA = ing(8, "Kakao", "gr", "KG");
  const nov = sheet("2026-11", [...NOV.groups[0].lines, line(CINNAMON, 2, 1000, 200, 0.1), line(COCOA, 3, 1000, 600, 0.2)], [{ name: "Kağıt havlu", amount: 85 }]);
  const dec = sheet("2026-12", [...DEC.groups[0].lines, line(CINNAMON, 2, 1000, 200, 0.1), line(COCOA, 2.5, 1000, 500, 0.2)], [{ name: "Kağıt havlu", amount: 90 }]);
  const seal = sealLedger({ opening: openingFromSheet(nov), moves: decemberMoves(), closing: dec, ignore: new Set([WATER.id]) });
  const seen = new Set<string>();
  for (const l of seal.summary.lines) {
    const rows = rowsOf(seal, l.ingredientId);
    const kindsQ = Object.values(l.kinds).reduce((s, k) => s + (k?.qty ?? 0), 0);
    const kindsV = Object.values(l.kinds).reduce((s, k) => s + (k?.value ?? 0), 0);
    // (a) açılış + Σ türler = beklenen
    close(l.opening.qty + kindsQ, l.expected.qty, `${l.name}: açılış + türler = beklenen (miktar)`);
    close(l.opening.value + kindsV, l.expected.value, `${l.name}: açılış + türler = beklenen (değer)`);
    // (b) beklenen + fark = kapanış
    close(l.expected.qty + (l.diff?.qty ?? 0), l.closing.qty, `${l.name}: beklenen + fark = kapanış (miktar)`);
    close(l.expected.value + (l.diff?.value ?? 0), l.closing.value, `${l.name}: beklenen + fark = kapanış (değer)`);
    // (c) saklanan satırların türe göre toplamı = özetteki türler (başlangıç = açılış)
    const byKind = new Map<string, { qty: number; value: number }>();
    for (const r of rows) {
      const k = byKind.get(r.kind) ?? { qty: 0, value: 0 };
      k.qty += r.qty;
      k.value += r.value;
      byKind.set(r.kind, k);
    }
    close(byKind.get("baslangic")?.qty ?? 0, l.opening.qty, `${l.name}: başlangıç satırları (miktar)`);
    close(byKind.get("baslangic")?.value ?? 0, l.opening.value, `${l.name}: başlangıç satırları (değer)`);
    for (const kind of new Set([...byKind.keys(), ...Object.keys(l.kinds)])) {
      if (kind === "baslangic" || kind === "sayim_farki") continue;
      const k = l.kinds[kind as keyof typeof l.kinds];
      close(byKind.get(kind)?.qty ?? 0, k?.qty ?? 0, `${l.name}: ${kind} satırları = özet (miktar)`);
      close(byKind.get(kind)?.value ?? 0, k?.value ?? 0, `${l.name}: ${kind} satırları = özet (değer)`);
    }
    // (d) özetteki fark = saklanan sayim_farki satırı
    close(byKind.get("sayim_farki")?.qty ?? 0, l.diff?.qty ?? 0, `${l.name}: sayim_farki satırı = fark (miktar)`);
    close(byKind.get("sayim_farki")?.value ?? 0, l.diff?.value ?? 0, `${l.name}: sayim_farki satırı = fark (değer)`);
    if (l.short) seen.add("eksi");
    else if ((l.diff?.qty ?? 0) > 0) seen.add("fazla");
    else if ((l.diff?.qty ?? 0) < 0) seen.add(rows.every((r) => r.kind === "baslangic" || r.kind === "sayim_farki") ? "hareketsiz-kacak" : "kacak");
    else if (l.diff && rows.every((r) => r.kind === "baslangic")) seen.add("hareketsiz");
  }
  assert.deepEqual([...seen].sort(), ["eksi", "fazla", "hareketsiz", "hareketsiz-kacak", "kacak"], "her durum denendi");
  // Toz şeker (eksiyle kapanan): satış farksız yürüyüşün değeriyle, fark kapanış − beklenen
  const s = lineOf(seal, SUGAR.id);
  close(s.kinds.satis!.value, -180, "satış: 1 KG @0,05 + 0,5 KG @0,06 + 2 KG eksik @0,05");
  close(s.diff!.value, 130, "fark: kapanış 30 − beklenen −100");
});

test("sayım farkı günün en sonunda: aynı gün girişler, çıkışlar, sonra fark", () => {
  const ordered = orderMoves([
    { date: "2026-12-31", kind: "sayim_farki" as const, qty: 3 },
    { date: "2026-12-31", kind: "satis" as const, qty: -5 },
    { date: "2026-12-31", kind: "fatura" as const, qty: 2 },
    { date: "2026-12-30", kind: "satis" as const, qty: -1 },
  ]);
  assert.deepEqual(
    ordered.map((m) => `${m.date.slice(8)} ${m.kind}`),
    ["30 satis", "31 fatura", "31 satis", "31 sayim_farki"],
  );
  // Artı fark aynı günün satışının eksiğini o satıştan önce kapatmaz: satış eksik parti açar, fark onu sonra kapatır
  const w = walkFifo(
    [
      { date: "2026-12-31", kind: "sayim_farki", qty: 6, unitCost: 2 },
      { date: "2026-12-31", kind: "satis", qty: -5 },
    ],
    1,
  );
  assert.deepEqual(
    w.moves.map((m) => m.kind),
    ["satis", "sayim_farki"],
  );
  close(w.qty, 1, "bakiye");
  close(w.moves[0].value, -10, "eksik parça farkın fiyatına döndü");
  // Sayım farkı yokken eski sıra aynen (giriş önce, sonra çıkış, verilen sıra)
  const plain = [
    { date: "2026-12-02", qty: -1, kind: "satis" as const },
    { date: "2026-12-02", qty: 2, kind: "fatura" as const },
    { date: "2026-12-01", qty: -3, kind: "zayi" as const },
  ];
  assert.deepEqual(
    orderMoves(plain).map((m) => m.qty),
    [-3, 2, -1],
  );
});

test("hareketlerin toplamı = kapanış − açılış (her malzemede, miktar ve değer); farklı kalemde kapanış = sayılan", () => {
  const seal = sealDec();
  for (const l of seal.summary.lines) {
    const rows = rowsOf(seal, l.ingredientId);
    const opening = rows.filter((r) => r.kind === "baslangic");
    close(
      opening.reduce((s, r) => s + r.qty, 0),
      l.opening.qty,
      `${l.name}: başlangıç satırları`,
    );
    close(
      rows.reduce((s, r) => s + r.qty, 0),
      l.closing.qty,
      `${l.name}: miktar toplamı`,
      1e-9,
    );
    close(
      rows.reduce((s, r) => s + r.value, 0),
      l.closing.value,
      `${l.name}: değer toplamı`,
      1e-9,
    );
    close(
      rows.filter((r) => r.kind !== "baslangic").reduce((s, r) => s + r.qty, 0),
      l.closing.qty - l.opening.qty,
      `${l.name}: kapanış − açılış`,
    );
    if (l.counted !== null) close(l.closing.qty, l.counted, `${l.name}: kapanış = sayılan`);
  }
  // Gün + tür + kaynak başına tek satır
  const keys = seal.moves.map((m) => `${m.ingredientId}|${m.date}|${m.kind}|${m.ref}`);
  assert.equal(new Set(keys).size, keys.length, "toplanmış satırlar");
});

test("yeni dönem sayımın kendi FIFO katmanlarıyla açılır; aradaki fark 'değerleme farkı' olarak yazılır", () => {
  const seal = sealDec();
  const next = seal.nextOpening;
  assert.equal(next.month, "2026-12");
  assert.equal(next.startsOn, "2027-01-01");
  assert.equal(next.value, DEC.total, "yeni açılış = Aralık Stok sayımı tutarı");
  assert.deepEqual(next, openingFromSheet(DEC), "Stok sayımı'nın açılışıyla aynı kural (§6.3)");
  const c = lineOf(seal, COFFEE.id);
  close(c.next!.value, 2780, "sayımın FIFO değeri");
  close(c.valuation, 2780 - 2750, "değerleme farkı = yeni açılış − kapanış");
  const t = seal.summary.totals;
  close(t.openingValue, NOV.total, "açılış değeri");
  close(t.diffValue, t.loss + t.gain, "net = kaçak + fazla");
  assert.ok(t.loss < 0 && t.gain > 0);
  close(t.valuationDiff, seal.summary.lines.reduce((s, l) => s + l.valuation, 0), "değerleme farkı toplamı");
  // Yeni açılış = izlenen kalemlerin kapanışı + değerleme farkı + izlenmeyen malzemeler + su ve listede olmayanlar
  close(t.nextOpeningValue, t.closingValue + t.valuationDiff + t.untrackedValue + seal.summary.extras.next, "mutabakat");
  assert.deepEqual(seal.summary.extras, { opening: 30 + 85, next: 40 + 90 });
});

test("sayılmayan, izlenmeyen ve su: fark yazılmaz, listelenir; uyarılar özete girer", () => {
  const seal = sealDec();
  const syrup = lineOf(seal, SYRUP.id);
  assert.equal(syrup.counted, null, "Aralık'ta sayılmadı");
  assert.equal(syrup.diff, null);
  assert.equal(syrup.next, null);
  close(syrup.valuation, -syrup.closing.value, "sayılmayanın kapanışı yeni açılışa girmez");
  assert.equal(rowsOf(seal, SYRUP.id).some((r) => r.kind === "sayim_farki"), false);
  assert.deepEqual(
    seal.summary.untracked.map((u) => [u.name, u.counted, u.next]),
    [["Yeni çay", 300, 150]],
    "başlangıçta olmayan malzeme izlenmedi; su listede yok",
  );
  assert.equal(seal.moves.some((m) => m.ingredientId === NEWBIE.id || m.ingredientId === WATER.id), false, "izlenmeyenin hareketi saklanmaz");
  assert.deepEqual(seal.summary.warnings, { missingDays: ["2026-12-24"], pendingSales: 2, pendingEntries: 1, shortLines: 1, recount: 0, uncounted: 1 });
});

test("yeniden sayılmalı malzeme: hareketleri bakiyeye katılmaz, fark yazılmaz", () => {
  // Şurup ml'den adet'e çevrildi ve Aralık'ta yeni birimiyle sayıldı
  const decAdet = sheet("2026-12", [...DEC.groups[0].lines, line({ ...SYRUP, unit: "adet", countUnit: "ADET" } as Ingredient, 3, 1, 60, 20)]);
  const seal = sealLedger({ opening: OPENING, moves: decemberMoves(), closing: decAdet, currentUnit: (id) => (id === SYRUP.id ? "adet" : undefined) });
  const syrup = lineOf(seal, SYRUP.id);
  assert.equal(syrup.recount, true);
  assert.equal(syrup.diff, null);
  close(syrup.closing.qty, syrup.opening.qty, "bakiye açılışta kaldı");
  assert.deepEqual(
    rowsOf(seal, SYRUP.id).map((r) => r.kind),
    ["baslangic"],
  );
  assert.equal(seal.summary.warnings.recount, 1);
});

test("aynı girdi aynı mührü verir; girdiler değişmez; açık dönemin eldeki stoğu mühürden etkilenmez", () => {
  const moves = decemberMoves();
  const openingJson = JSON.stringify(OPENING);
  const movesJson = JSON.stringify([...moves]);
  const sheetJson = JSON.stringify(DEC);
  const a = sealLedger({ opening: OPENING, moves, closing: DEC });
  const b = sealLedger({ opening: OPENING, moves, closing: DEC });
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(OPENING), openingJson, "açılış değişmedi");
  assert.equal(JSON.stringify([...moves]), movesJson, "hareketler değişmedi");
  assert.equal(JSON.stringify(DEC), sheetJson, "sayım tablosu değişmedi");
  // Mühürden önceki eldeki stok (farksız) mührün "beklenen"idir
  const view = onHand(OPENING, new Map([...moves].map(([k, v]) => [k, v.filter((m) => m.date <= "2026-12-31")])));
  for (const l of view) close(lineOf(a, l.ingredientId).expected.value, l.value, `${l.name}: beklenen = eldeki stok`);
  // Özet JSON'a yazılıp okunduğunda bit düzeyinde aynı (jsonb'nin gidiş-dönüşü)
  assert.deepEqual(JSON.parse(JSON.stringify(a.summary)), a.summary);
  assert.deepEqual(JSON.parse(JSON.stringify(a.nextOpening)), a.nextOpening);
});

test("kapanış dönemin ilk gününden önce olamaz", () => {
  assert.throws(() => sealLedger({ opening: OPENING, moves: new Map(), closing: NOV }), /önce/);
});
