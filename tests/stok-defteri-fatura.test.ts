// Sürekli stok defteri: fatura girişi (ST1-3; src/lib/stok-defteri/giris.ts, belge docs/STOK-DEFTERI.md, tasarım
// docs/planlar/surekli-stok.md §8, §16). Kalem → parti (birim maliyet, bedava satır, birleşme), iade çıkış olur (tarihinde
// ya da öncesinde girmiş en yeni katmandan, açılış dahil), geç fatura eksi partiyi kapatır (değer faturanın birim
// maliyetine döner), aynı gün giriş çıkıştan önce, stok değerlemenin buildLots'uyla eşit sonuç, elle girişin faturasına
// kalemleri gelince yok sayılması (çift sayım, §8.4), Bekleyenler'in yedi türü (neden ve çözüm bağlantısı), kaynak adı ve
// Marina çapraz denetimi (faturalı).
// Çalıştırma: npx tsx --test tests/stok-defteri-fatura.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { buildLots, type LotSourceRow } from "../src/lib/calc/fifo";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import {
  buildPendingEntries,
  emptyPendingRaw,
  invoiceIdOfRef,
  invoiceMoves,
  invoiceRef,
  ledgerOutflows,
  mergeMoves,
  moveHistory,
  moveSourceText,
  onHand,
  PENDING_ENTRY_ACTION,
  PENDING_ENTRY_KINDS,
  PENDING_ENTRY_LABEL,
  pendingEntryCount,
  supersedeManual,
  walkFifo,
  type LedgerLayer,
  type LedgerMoveInput,
  type LedgerOpening,
  type PendingRawLine,
} from "../src/lib/stok-defteri";
import { estimateStock, type StockEstimateInput } from "../src/lib/stock-estimate";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

const KAHVE = 2;
const SUT = 1;

/** Stok partisinin ham satırı (fatura + malzeme başına toplanmış; çarpan 1: SQL çarpmış) */
const row = (invoiceId: number, date: string, quantity: number, netTotal: number, ingredientId = KAHVE): LotSourceRow => ({ ingredientId, invoiceId, date, quantity, factor: 1, netTotal });

const layer = (qty: number, unitCost: number, date = "2026-12-01"): LedgerLayer => ({ qty, unitCost, date, kind: "baslangic", ref: null, estimated: false });

function opening(qty: number, unitCost: number, ingredientId = KAHVE): LedgerOpening {
  return {
    month: "2026-11",
    startsOn: "2026-12-01",
    lines: [{ ingredientId, name: "Espresso çekirdeği", group: "KAHVE & ÇAY", unit: "gr", countUnit: "KG", factor: 1000, qty, layers: [layer(qty, unitCost)], value: qty * unitCost, fallbackUnit: unitCost }],
    extras: [],
    value: qty * unitCost,
    complete: true,
  };
}

// ---------------------------------------------------------------- Kalem → parti

test("kalem → parti: miktar bağlantı çarpanıyla kendi biriminde, birim maliyet = net tutar ÷ miktar, fatura tarihinde", () => {
  const r = invoiceMoves([row(11, "2026-12-03", 6000, 1800)]);
  assert.deepEqual([r.invoices, r.entries, r.refunds, r.dropped], [1, 1, 0, 0]);
  assert.deepEqual(r.moves.get(KAHVE), [{ date: "2026-12-03", kind: "fatura", qty: 6000, unitCost: 0.3, ref: "fatura:11" }]);
});

test("aynı faturadaki ücretli ve bedava satır birim maliyeti düşürür; aynı fatura + malzeme tek hareket (buildLots'la aynı)", () => {
  // 10 KG ücretli 3000 ₺ + 2 KG bedava (net 0): fatura + malzeme başına birleşir
  const rows = [row(5, "2026-12-02", 10_000, 3000), row(5, "2026-12-02", 2000, 0)];
  const r = invoiceMoves(rows);
  const m = r.moves.get(KAHVE)!;
  assert.equal(m.length, 1);
  close(m[0].qty, 12_000, "miktar");
  close(m[0].unitCost!, 0.25, "birim maliyet bedava satırla düştü");
  const [lot] = buildLots(rows);
  close(lot.qty, m[0].qty, "buildLots miktarı");
  close(lot.cost / lot.qty, m[0].unitCost!, "buildLots birim maliyeti");
});

test("girişler tarih, sonra fatura kimliği sırasıyla; malzeme başına ayrı liste; sıra dışı gelen satırlar sıralanır", () => {
  const r = invoiceMoves([row(9, "2026-12-05", 1000, 400), row(7, "2026-12-05", 1000, 300), row(8, "2026-12-02", 500, 100), row(4, "2026-12-02", 100, 30, SUT)]);
  assert.deepEqual(
    r.moves.get(KAHVE)!.map((m) => m.ref),
    ["fatura:8", "fatura:7", "fatura:9"],
  );
  assert.deepEqual(
    r.moves.get(SUT)!.map((m) => m.ref),
    ["fatura:4"],
  );
  assert.equal(r.invoices, 4);
});

test("girmeyen satır sayılır: tutarı eksi, sayı olmayan; miktarı sıfır kalan (alış + iade) sessizce düşer", () => {
  const r = invoiceMoves([
    row(1, "2026-12-02", 1000, -50), // tutarı eksi
    row(2, "2026-12-02", Number.NaN, 100), // sayı değil
    row(3, "2026-12-02", 1000, 300),
    row(3, "2026-12-02", -1000, -300), // aynı faturada alış ve iade: sıfır kalır
  ]);
  assert.deepEqual([r.entries, r.refunds, r.dropped, r.invoices], [0, 0, 2, 0]);
  assert.equal(r.moves.size, 0);
});

test("iade faturası: miktarı eksi kalan fatura iade hareketidir (çıkış)", () => {
  const r = invoiceMoves([row(20, "2026-12-06", -4000, -1200)]);
  assert.deepEqual(r.moves.get(KAHVE), [{ date: "2026-12-06", kind: "iade", qty: -4000, ref: "fatura:20" }]);
  assert.deepEqual([r.entries, r.refunds], [0, 1]);
});

// ---------------------------------------------------------------- FIFO yürüyüşü

test("giriş yeni parti olur; satış en eski katmandan, girişten sonra kalan en yeni partilerdir", () => {
  const entries = invoiceMoves([row(11, "2026-12-03", 6000, 1800)]).moves;
  const sale: LedgerMoveInput = { date: "2026-12-04", kind: "satis", qty: -11_000 };
  const lines = onHand(opening(10_000, 0.35), new Map([[KAHVE, [...entries.get(KAHVE)!, sale]]]));
  const l = lines[0];
  close(l.qty, 5000, "10 KG + 6 KG − 11 KG");
  // Çıkış önce açılışın 10 KG'ından (0,35), sonra faturanın 1 KG'ından (0,30)
  const out = l.moves.find((m) => m.kind === "satis")!;
  close(out.value, -(10_000 * 0.35 + 1000 * 0.3), "satışın FIFO değeri");
  assert.deepEqual(
    l.layers.map((x) => [x.qty, x.unitCost, x.ref]),
    [[5000, 0.3, "fatura:11"]],
    "kalan = en yeni parti",
  );
  close(l.inCountQty, 6, "giren (sayım biriminde)");
  close(l.outCountQty, 11, "düşen");
  close(l.openingCountQty, 10, "başlangıç");
  close(l.countQty, l.openingCountQty + l.inCountQty - l.outCountQty, "eldeki = başlangıç + giren − düşen");
});

test("aynı gün giriş çıkıştan önce (mal sabah gelir): faturanın günü satışı karşılar, eksi parti açılmaz", () => {
  const moves: LedgerMoveInput[] = [
    { date: "2026-12-04", kind: "satis", qty: -500 },
    { date: "2026-12-04", kind: "fatura", qty: 1000, unitCost: 0.4, ref: invoiceRef(3) },
  ];
  const w = walkFifo(moves, 0.9);
  assert.equal(w.shortQty, 0);
  close(w.qty, 500, "bakiye");
  close(w.moves.find((m) => m.kind === "satis")!.value, -200, "satış faturanın fiyatıyla");
});

test("geç fatura (K6): eksi parti kapanır ve eksik parçanın değeri faturanın birim maliyetine döner", () => {
  // Fatura 3 Aralık tarihli ama satış 2 Aralık'ta: önce eksik parti (ay sonu fiyatı 0,9), fatura gelince 0,4'e döner
  const moves: LedgerMoveInput[] = [
    { date: "2026-12-02", kind: "satis", qty: -300 },
    { date: "2026-12-03", kind: "fatura", qty: 1000, unitCost: 0.4, ref: invoiceRef(3) },
  ];
  const w = walkFifo(moves, 0.9);
  assert.equal(w.shortQty, 0, "eksi kapandı");
  const sale = w.moves[0];
  close(sale.value, -300 * 0.4, "eksik parçanın değeri girişin birim maliyeti");
  assert.equal(sale.shortQty, 0);
  close(w.qty, 700, "bakiye");
  // Fatura hiç gelmezse eksi kalır ve ay sonu fiyatıyla değerlenir
  const none = walkFifo([moves[0]], 0.9);
  assert.equal(none.shortQty, 300);
  close(none.value, -300 * 0.9, "eksi bakiyenin değeri");
});

test("iade: tarihinde ya da öncesinde girmiş en yeni katmandan, her birinin kendi birim maliyetiyle; sonradan gelen parti değil", () => {
  const rows = [row(1, "2026-12-01", 10_000, 2000), row(2, "2026-12-05", 10_000, 3000), row(3, "2026-12-07", 10_000, 5000), row(9, "2026-12-06", -4000, 0)];
  const entries = invoiceMoves(rows).moves.get(KAHVE)!;
  const w = walkFifo(entries, 1);
  const refund = w.moves.find((m) => m.kind === "iade")!;
  // 6 Aralık iadesi 5 Aralık partisinden (0,30) düşer; 7 Aralık partisi (daha yeni) dokunulmaz
  close(refund.value, -4000 * 0.3, "iadenin değeri");
  assert.deepEqual(
    w.layers.map((l) => [l.ref, l.qty]),
    [
      ["fatura:1", 10_000],
      ["fatura:2", 6000],
      ["fatura:3", 10_000],
    ],
  );
  // Stok değerlemenin buildLots'uyla aynı parti kalanı ve tutarı
  const lots = buildLots(rows).sort((a, b) => a.invoiceId - b.invoiceId);
  assert.deepEqual(
    lots.map((l) => [l.invoiceId, l.qty]),
    w.layers.map((l) => [invoiceIdOfRef(l.ref), l.qty]),
  );
  close(
    lots.reduce((a, l) => a + l.cost, 0),
    w.value,
    "kalan değer buildLots'un toplamı",
  );
});

test("iade açılış katmanından da düşer (mal sayımda vardı); katman yetmezse eksiye düşer", () => {
  const r = invoiceMoves([row(9, "2026-12-03", -3000, 0)]);
  const l = onHand(opening(10_000, 0.35), r.moves)[0];
  close(l.qty, 7000, "açılıştan düştü");
  close(l.value, 7000 * 0.35, "açılışın birim maliyetiyle");
  const big = onHand(opening(1000, 0.35), invoiceMoves([row(9, "2026-12-03", -3000, 0)]).moves)[0];
  close(big.qty, -2000, "eksi bakiye");
});

test("birimi başka aileye çevrilen malzemede fatura girişi de bakiyeye katılmaz (§5.5): yeniden sayılmalı", () => {
  const entries = invoiceMoves([row(11, "2026-12-03", 6000, 1800)]).moves;
  const [l] = onHand(opening(10_000, 0.35), entries, () => "adet");
  assert.equal(l.recount, true);
  assert.equal(l.held, 1, "fatura girişi tutuldu");
  close(l.qty, 10_000, "yalnız sayım");
});

test("hareket geçmişi: fatura kaynağı adı (tedarikçi, numara) ve iade ayrı tür; harita yoksa yalnız Fatura", () => {
  const entries = invoiceMoves([row(11, "2026-12-03", 6000, 1800), row(12, "2026-12-04", -1000, 0)]).moves;
  const [l] = onHand(opening(10_000, 0.35), entries);
  const rows = moveHistory(l);
  assert.deepEqual(
    rows.map((r) => [r.kind, r.ref]),
    [
      ["baslangic", null],
      ["fatura", "fatura:11"],
      ["iade", "fatura:12"],
    ],
  );
  assert.equal(moveSourceText("fatura:11"), "Fatura");
  const info = new Map([[11, { supplier: "Kavurucu", invoiceNo: "A-123", date: "2026-12-03" }]]);
  assert.equal(moveSourceText("fatura:11", info), "Fatura · Kavurucu · No A-123");
  assert.equal(moveSourceText("fatura:12", info), "Fatura", "bilgisi olmayan fatura");
});

test("mergeMoves: çıkışlar ve girişler malzeme başına tek listede, yürüyüş tarihe göre sıralar", () => {
  const a = new Map<number, LedgerMoveInput[]>([[KAHVE, [{ date: "2026-12-04", kind: "satis", qty: -500 }]]]);
  const b = invoiceMoves([row(3, "2026-12-04", 1000, 400), row(4, "2026-12-02", 100, 30, SUT)]).moves;
  const m = mergeMoves(a, b);
  assert.deepEqual(
    [...m.keys()].sort(),
    [SUT, KAHVE],
  );
  const w = walkFifo(m.get(KAHVE)!, 1);
  assert.deepEqual(
    w.moves.map((x) => x.kind),
    ["fatura", "satis"],
    "aynı gün giriş önce",
  );
  // Girdiler değişmez
  assert.equal(a.get(KAHVE)!.length, 1);
});

// ---------------------------------------------------------------- Elle giriş ve fatura kalemi: çift sayım (§8.4)

test("çift sayım koruması: faturasının kalemleri gelen elle giriş yok sayılır, bağlı olmayan ve kalemsiz faturanınki kalır", () => {
  const manual = [
    { id: 1, invoiceId: 30 }, // faturası Paraşüt'ten kalemle geldi
    { id: 2, invoiceId: 31 }, // faturanın kalemi yok
    { id: 3, invoiceId: 30 },
  ];
  const lineInvoices = new Set(invoiceMoves([row(30, "2026-12-02", 1000, 300), row(32, "2026-12-02", 500, 100)]).moves.get(KAHVE)!.map((m) => invoiceIdOfRef(m.ref)!));
  const { kept, superseded } = supersedeManual(manual, lineInvoices);
  assert.deepEqual(
    kept.map((e) => e.id),
    [2],
  );
  assert.deepEqual(
    superseded.map((e) => e.id),
    [1, 3],
  );
  assert.deepEqual(supersedeManual([], lineInvoices), { kept: [], superseded: [] });
});

// ---------------------------------------------------------------- Bekleyen girişler (§8.2, §8.3)

const line = (over: Partial<PendingRawLine> = {}): PendingRawLine => ({ key: "k", name: "Ad", invoices: 1, lines: 1, first: "2026-12-02", last: "2026-12-02", ...over });

test("Bekleyenler: yedi türün her biri nedeniyle ve çözümüyle gelir (sekizincisi `kabul` ST1-5a'da: tests/stok-defteri-paket.test.ts); türün adı ve çözüm bağlantısı tanımlı", () => {
  assert.deepEqual([...PENDING_ENTRY_KINDS], ["kabul", "eslesmedi", "sube-yok", "carpan", "okunmadi", "elle", "birim", "gec"]);
  const raw = emptyPendingRaw();
  raw.eslesmedi = [line({ key: "p1", name: "Süt 1 LT", invoices: 3, lines: 5, first: "2026-12-02", last: "2026-12-09" })];
  raw["sube-yok"] = [line({ key: "7", name: "Kavurucu", invoiceNo: "A-1", companyWide: false }), line({ key: "8", name: "Muhasebe AŞ", companyWide: true })];
  raw.carpan = [line({ key: "p2", name: "Şurup 70 cl", ingredient: "Karamel şurup", held: "pending" }), line({ key: "p3", name: "Yulaf", ingredient: "Yulaf sütü", held: "rejected" })];
  raw.okunmadi = [line({ key: "9", name: "Toptancı" })];
  raw.elle = [line({ key: "10", name: "Market", invoiceNo: "B-7" })];
  raw.birim = [line({ key: "p4", name: "Koli bardak", ingredient: "Bardak", unit: "carpan" }), line({ key: "aile:3", name: "Karton bardak", unit: "aile" })];
  raw.gec = [line({ key: "11", name: "Kavurucu", first: "2026-11-28", last: "2026-11-28" })];
  const list = buildPendingEntries(raw);
  assert.equal(list.length, 10);
  assert.deepEqual(
    [...new Set(list.map((e) => e.kind))],
    ["eslesmedi", "sube-yok", "carpan", "okunmadi", "elle", "birim", "gec"],
    "tür sırası; bilgi satırı (geç fatura) en sonda",
  );
  const by = (kind: string) => list.filter((e) => e.kind === kind);
  assert.match(by("eslesmedi")[0].reason, /hammaddeye bağlı değil/);
  assert.equal(by("eslesmedi")[0].lines, 5);
  assert.match(by("sube-yok")[0].reason, /şubesi seçilmedi/);
  assert.match(by("sube-yok")[1].reason, /işletme geneli/, "işletme geneli işaretli fatura");
  assert.match(by("sube-yok")[0].title, /Kavurucu · A-1 · 2/);
  assert.match(by("carpan").find((e) => e.title.startsWith("Şurup"))!.reason, /fiyat onayı bekliyor/);
  assert.match(by("carpan").find((e) => e.title.startsWith("Yulaf"))!.reason, /reddedildi/);
  assert.equal(by("carpan")[0].title, "Şurup 70 cl → Karamel şurup");
  assert.match(by("okunmadi")[0].reason, /kalemleri henüz okunmadı/);
  assert.match(by("elle")[0].reason, /kalemi yok/);
  assert.match(by("birim").find((e) => e.title.startsWith("Koli"))!.reason, /çarpanı geçersiz/);
  assert.match(by("birim").find((e) => e.title.startsWith("Karton"))!.reason, /başka aileye/);
  assert.equal(by("gec")[0].info, true, "geç fatura bilgidir");
  assert.match(by("gec")[0].reason, /sayımda zaten sayıldı/);
  assert.equal(pendingEntryCount(list), 9, "bilgi satırı sayılmaz");
  // Her türün adı ve (geç fatura hariç) çözüm bağlantısı var; bağlantılar var olan ekranlara
  for (const k of PENDING_ENTRY_KINDS) {
    assert.ok(PENDING_ENTRY_LABEL[k].length > 3, `${k}: ad`);
    const a = PENDING_ENTRY_ACTION[k];
    if (k === "gec" || k === "kabul") assert.equal(a, null, `${k}: başka ekrana gitmez (bilgi satırı ya da ekrandaki "Stoğa ekle" düğmesi)`);
    // Elle girilmiş kalemsiz faturanın kalemleri mal girişiyle girilir, giriş faturaya bağlanır (ST1-4c, §8.4)
    else assert.match(a!.href, k === "elle" ? /^\/panel\/sayim\/mal-girisi$/ : /^\/panel\/(parasut|faturalar)/, `${k}: bağlantı`);
  }
  // Elle girilmiş kalemsiz fatura "kontrol bekleyen" değildir: o süzgeç bağlantıda olmaz (faturayı bulamazdı)
  assert.doesNotMatch(PENDING_ENTRY_ACTION.elle!.href, /durum=kontrol/);
});

test("Bekleyenler: tür içinde fatura sayısı çoktan aza, sonra ad; boş ham satır boş liste", () => {
  assert.deepEqual(buildPendingEntries(emptyPendingRaw()), []);
  const raw = emptyPendingRaw();
  raw.eslesmedi = [line({ key: "a", name: "Çay", invoices: 1 }), line({ key: "b", name: "Şeker", invoices: 4 }), line({ key: "c", name: "Bal", invoices: 1 })];
  assert.deepEqual(
    buildPendingEntries(raw).map((e) => e.title),
    ["Şeker", "Bal", "Çay"],
  );
});

test("fatura kaynağı: invoiceRef ve invoiceIdOfRef birbirinin tersi; fatura olmayan kaynak null", () => {
  assert.equal(invoiceRef(42), "fatura:42");
  assert.equal(invoiceIdOfRef("fatura:42"), 42);
  assert.equal(invoiceIdOfRef("gun-sonu:2026-12-05"), null);
  assert.equal(invoiceIdOfRef(null), null);
  assert.equal(invoiceIdOfRef("fatura:x"), null);
});

// ---------------------------------------------------------------- Marina çapraz denetimi (faturalı)

test("çapraz denetim (Marina): faturalı girdilerde defterin miktarı Tahmini stok'un miktarına eşit (iade dahil)", () => {
  const settings = { ...DEFAULT_SETTINGS, fire: 0.05, fireExcludesPackaging: true };
  const e: StockEstimateInput = {
    branchId: "marina",
    today: "2026-12-10",
    asilposFrom: "2026-11-22",
    receivedDays: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-06", "2026-12-08", "2026-12-09"],
    closedDays: ["2026-12-07"],
    ingredients: [
      { id: SUT, name: "Süt", unit: "ml", countUnit: "LT", category: "Süt ürünleri", sortOrder: 1 },
      { id: KAHVE, name: "Espresso çekirdeği", unit: "gr", countUnit: "KG", category: "Kahve", sortOrder: 2 },
    ],
    counts: [
      { month: "2026-11", ingredientId: SUT, qty: 10, factor: 1000 },
      { month: "2026-11", ingredientId: KAHVE, qty: 2, factor: 1000 },
    ],
    purchases: [
      { invoiceId: 1, ingredientId: SUT, date: "2026-12-02", qty: 24_000 },
      { invoiceId: 2, ingredientId: KAHVE, date: "2026-12-03", qty: 6000 },
      { invoiceId: 3, ingredientId: KAHVE, date: "2026-12-05", qty: -1000 }, // iade
      { invoiceId: 9, ingredientId: SUT, date: "2026-11-28", qty: 5000 }, // başlangıçtan önce: ikisi de okumaz
    ],
    sales: [{ date: "2026-12-02", posName: "LATTE M", productId: 10, isService: false, qty: 10 }],
    panelWaste: [],
    asilposWaste: [],
    online: null,
    recipe: [
      { productId: 10, ingredientId: SUT, qty: 200 },
      { productId: 10, ingredientId: KAHVE, qty: 18 },
    ],
    fireRate: 0.05,
    fireExcludesPackaging: true,
    thresholds: new Map(),
  };
  const est = estimateStock(e);
  const startsOn = "2026-12-01";
  const flows = ledgerOutflows({
    branchId: "marina",
    startsOn,
    to: e.today,
    receivedDays: e.receivedDays,
    closedDays: e.closedDays,
    sales: e.sales,
    panelWaste: [],
    asilposWaste: [],
    online: null,
    recipe: e.recipe,
    versions: [],
    fireOverride: new Map(),
    packaging: new Set(),
    settingsFor: () => settings,
  });
  // Defterin girişleri: yalnız dönemin faturaları (başlangıçtan önceki tarihli fatura okunmaz: sorgu tarih aralığıyla süzer)
  const inflows = invoiceMoves(e.purchases.filter((p) => p.date >= startsOn && p.date <= e.today).map((p) => row(p.invoiceId, p.date, p.qty, p.qty > 0 ? p.qty * 0.5 : 0, p.ingredientId)));
  const o: LedgerOpening = {
    month: "2026-11",
    startsOn,
    lines: e.counts.map((c) => {
      const ing = e.ingredients.find((i) => i.id === c.ingredientId)!;
      const qty = c.qty * (c.factor ?? 1);
      return { ingredientId: ing.id, name: ing.name, group: "G", unit: ing.unit, countUnit: ing.countUnit!, factor: c.factor ?? 1, qty, layers: [layer(qty, 0.4)], value: qty * 0.4, fallbackUnit: 0.4 };
    }),
    extras: [],
    value: 0,
    complete: true,
  };
  const lines = onHand(o, mergeMoves(flows.moves, inflows.moves));
  for (const id of [SUT, KAHVE]) {
    const a = est.lines.find((l) => l.ingredientId === id)!;
    const b = lines.find((l) => l.ingredientId === id)!;
    close(b.qty, a.estimate!, `malzeme ${id}`);
  }
  assert.equal(inflows.refunds, 1);
  // Fatura girişi olmadan aynı satış: fark tam fatura miktarı (giriş eldeki stoğu artırır)
  const without = onHand(o, flows.moves);
  close(lines.find((l) => l.ingredientId === SUT)!.qty - without.find((l) => l.ingredientId === SUT)!.qty, 24_000, "süt faturası");
});
