// Sürekli stok paketi 1 (ST1-5a; belge docs/STOK-DEFTERI.md): ağırlıklı ortalama birim maliyet (çok partili örnek; çıkış FIFO
// kalır), eksik sayımın iletisi, reçetesi olmayan sayılan malzeme, "Faturayla stok girişi" ayarının tarihli kuralı ve
// kabul ayrımı, Bekleyenler'in `kabul` türü, geçmiş dönem raporunun saf çekirdeği. Veritabanı yok.
// Çalıştırma: npx tsx --test tests/stok-defteri-paket.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createModel } from "../src/lib/calc/engine";
import type { LotSourceRow } from "../src/lib/calc/fifo";
import type { Dataset } from "../src/lib/calc/types";
import { STOCK_LEDGER_GROUP } from "../src/lib/branch-settings/groups";
import {
  buildPendingEntries,
  buildPeriodReport,
  consumptionMoves,
  emptyPendingRaw,
  incompleteCountOf,
  incompleteCountText,
  invoiceMoves,
  INVOICE_TO_STOCK_MAX,
  invoiceToStockOn,
  lastEntryCost,
  mergeMoves,
  monthConsumption,
  onHand,
  openingFromSheet,
  pendingEntryCount,
  periodOpening,
  periodPairs,
  planInvoiceToStock,
  readInvoiceToStock,
  recipelessCounted,
  sheetComplete,
  sheetCounts,
  splitInvoiceEntries,
  startIssue,
  walkFifo,
  weightedAvgUnitCost,
  type LedgerLayer,
  type LedgerMoveInput,
  type LedgerOpening,
  type StartCheck,
} from "../src/lib/stok-defteri";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const close = (actual: number, expected: number, label: string, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);

const giris = (date: string, qty: number, unitCost: number, ref: string | null = null): LedgerMoveInput => ({ date, kind: "fatura", qty, unitCost, ref });
const satis = (date: string, qty: number): LedgerMoveInput => ({ date, kind: "satis", qty: -qty });
const layer = (qty: number, unitCost: number): LedgerLayer => ({ qty, unitCost, date: "2026-12-01", kind: "baslangic", ref: null, estimated: false });

// ---------------------------------------------------------------- (1) Ağırlıklı ortalama birim maliyet

test("ortalama birim maliyet: eldeki partilerin miktar ağırlıklı ortalaması; boş ve sıfır miktarlı katman yok sayılır", () => {
  // Çok partili örnek: 1000 gr @0,30 + 500 gr @0,50 + 1500 gr @0,40 = (300 + 250 + 600) / 3000
  close(weightedAvgUnitCost([layer(1000, 0.3), layer(500, 0.5), layer(1500, 0.4)])!, 1150 / 3000, "üç parti");
  close(weightedAvgUnitCost([layer(200, 2)])!, 2, "tek parti kendi maliyeti");
  assert.equal(weightedAvgUnitCost([]), null, "katman yok");
  assert.equal(weightedAvgUnitCost([layer(0, 5)]), null, "yalnız sıfır miktar");
  close(weightedAvgUnitCost([layer(0, 99), layer(100, 3)])!, 3, "sıfır miktarlı katman ortalamayı oynatmaz");
});

test("ortalama yalnız gösterim: çıkış FIFO kalır, değer ve eldeki miktar ortalamadan etkilenmez; son giriş fiyatı en son giren parti", () => {
  const opening: LedgerOpening = {
    month: "2026-11",
    startsOn: "2026-12-01",
    complete: true,
    value: 3000,
    extras: [],
    lines: [
      {
        ingredientId: 1,
        name: "Espresso",
        group: "KAHVE",
        unit: "gr",
        countUnit: "KG",
        factor: 1000,
        qty: 10_000,
        layers: [{ qty: 10_000, unitCost: 0.3, date: "2026-12-01", kind: "baslangic", ref: "sayim:2026-11", estimated: false }],
        value: 3000,
        fallbackUnit: 0.3,
      },
    ],
  };
  const moves = new Map([[1, [giris("2026-12-03", 5000, 0.4, "fatura:7"), giris("2026-12-05", 2000, 0.5, "fatura:8"), satis("2026-12-06", 4000)]]]);
  const [line] = onHand(opening, moves);
  // FIFO: 4000 gr en eski partiden (0,30): kalan 6000@0,30 + 5000@0,40 + 2000@0,50
  assert.deepEqual(
    line.layers.map((l) => [l.qty, l.unitCost]),
    [
      [6000, 0.3],
      [5000, 0.4],
      [2000, 0.5],
    ],
  );
  close(line.value, 6000 * 0.3 + 5000 * 0.4 + 2000 * 0.5, "FIFO değeri");
  assert.equal(line.countQty, 13, "eldeki 13 KG");
  close(line.avgUnitCost!, (1800 + 2000 + 1000) / 13_000, "ağırlıklı ortalama (FIFO'dan sonra kalan partilerden)");
  // Aynı hareketler ortalamasız yürüyüşten (walkFifo) geçince aynı değer ve katman: ortalama hesabı yürüyüşe dokunmaz
  const walk = walkFifo([...opening.lines[0].layers.map((l) => giris("2026-12-01", l.qty, l.unitCost)), ...moves.get(1)!], 0.3);
  close(walk.value, line.value, "yürüyüş değeri");
  assert.deepEqual(line.lastEntry && [line.lastEntry.date, line.lastEntry.kind, line.lastEntry.unitCost], ["2026-12-05", "fatura", 0.5], "son giriş fiyatı: 5 Aralık faturası");
});

test("son giriş fiyatı: girişi olmayan satırda başlangıcın en yeni katmanı, iade giriş sayılmaz, çıkış yürüyüşünde yoktur", () => {
  const walk = walkFifo([giris("2026-12-01", 100, 1), giris("2026-12-01", 100, 2), { date: "2026-12-04", kind: "iade", qty: -30 }, satis("2026-12-05", 10)], 9);
  const open = lastEntryCost(walk.moves.map((m) => ({ ...m, kind: m.kind === "fatura" ? ("baslangic" as const) : m.kind })));
  assert.deepEqual(open && [open.unitCost, open.kind], [2, "baslangic"], "yalnız başlangıç katmanları: en yenisi");
  const withInvoice = lastEntryCost(walk.moves);
  assert.deepEqual(withInvoice && [withInvoice.unitCost, withInvoice.date], [2, "2026-12-01"], "iade ve satış giriş sayılmaz");
  assert.equal(lastEntryCost([]), null);
});

// ---------------------------------------------------------------- (3) Eksik sayım iletisi, reçetesiz malzeme

const check = (over: Partial<StartCheck> = {}): StartCheck => ({
  isTill: true,
  open: false,
  month: "2026-10",
  latestComplete: "2026-10",
  lastOpening: null,
  switchDay: "2026-11-29",
  ...over,
});

test("eksik sayım: ileti kalem sayısını söyler ('Kasım sayımı N / M kalem; kalanlar boş'); başka bir sebep yoksa ya da şube/açık dönem sebebi varken değişmez", () => {
  const inc = { month: "2026-11", counted: 65, total: 109 };
  assert.equal(incompleteCountText(inc), "Kasım 2026 sayımı 65 / 109 kalem; kalanlar boş");
  // Tuzla'nın yaşadığı durum: en son tam sayım Ekim, Kasım yarım: "gün gün gelmiyor" yerine kalem sayısı
  const msg = startIssue(check({ incomplete: inc }))!;
  assert.match(msg, /Kasım 2026 sayımı 65 \/ 109 kalem; kalanlar boş/);
  assert.match(msg, /Kalan kalemleri 0 say/);
  assert.doesNotMatch(msg, /gün gün/);
  // Tam sayım hiç yokken de aynı ileti
  assert.match(startIssue(check({ latestComplete: null, month: "", incomplete: inc }))!, /65 \/ 109/);
  // Başlatılabiliyorsa (Kasım tam, Aralık yarım) ileti yok
  assert.equal(startIssue(check({ month: "2026-11", latestComplete: "2026-11", incomplete: { month: "2026-12", counted: 3, total: 109 } })), null);
  // Şube ve açık dönem sebepleri önce gelir
  assert.match(startIssue(check({ open: true, incomplete: inc }))!, /zaten açık/);
  assert.match(startIssue(check({ isTill: false, incomplete: inc }))!, /kasası olan/);
  // Eksik sayım tamamlansa da kilit kalkmayacaksa eski ileti: yanlış ay seçildi, geçiş günü o başlangıca da yetişmiyor, eski kasa
  assert.match(startIssue(check({ month: "2026-09", incomplete: inc }))!, /en son tam sayımından/, "yanlış ay: kalem sayısı değil");
  assert.match(startIssue(check({ switchDay: "2026-12-15", incomplete: inc }))!, /gün gün/, "geçiş günü Aralık 1'e de yetişmiyor: Kasım'ı tamamlamak çözmez");
  assert.match(startIssue(check({ switchDay: null, incomplete: inc }))!, /gün gün/, "eski kasadaki şube");
  assert.match(startIssue(check({ switchDay: "2026-12-01", incomplete: inc }))!, /65 \/ 109/, "geçiş günü Aralık 1'e yetişiyor: Kasım tamamlanınca başlar");
  assert.match(startIssue(check({ lastOpening: "2026-10", month: "2026-10", incomplete: inc }))!, /65 \/ 109/, "geri alınamaz: daha yeni sayım gerekir, o da bu");
  // Eksik sayım verilmediyse (eski çağıran) ileti eskisi gibi
  assert.match(startIssue(check({ switchDay: "2026-12-05" }))!, /AsilPOS/);
  assert.match(startIssue(check({ latestComplete: null, month: "" }))!, /tam bir sayımı yok/);
});

test("eksik sayımı bul: en son tam sayımdan yeni ve tam olmayan GEÇMİŞ ay; bu ayın ve ilerinin yarım sayımı seçilmez", () => {
  const st = (m: string) => ({ "2026-10": { counted: 109, total: 109 }, "2026-11": { counted: 65, total: 109 }, "2026-12": { counted: 3, total: 109 }, "2027-01": { counted: 1, total: 109 } })[m] ?? { counted: 0, total: 0 };
  const all = ["2026-10", "2026-11", "2026-12", "2027-01"];
  assert.deepEqual(incompleteCountOf(all, st, "2026-10", "2026-12"), { month: "2026-11", counted: 65, total: 109 }, "geçmiş ay önce");
  assert.equal(incompleteCountOf(["2026-10", "2026-12"], st, "2026-10", "2026-12"), null, "bu ayın yarım sayımı eksik sayılmaz: ay sonunda yapılır");
  assert.equal(incompleteCountOf(["2026-12"], st, null, "2026-12"), null, "hiç tam sayım yokken de bu ay seçilmez");
  assert.equal(incompleteCountOf(["2026-10", "2027-01"], st, "2026-10", "2026-12"), null, "ileri tarihli deneme sayımı seçilmez");
  assert.equal(incompleteCountOf(["2026-10"], st, "2026-10", "2026-12"), null, "en son tam sayım tam");
  assert.deepEqual(incompleteCountOf(["2026-11"], st, null, "2026-12"), { month: "2026-11", counted: 65, total: 109 }, "hiç tam sayım yokken de");
  assert.equal(incompleteCountOf([], st, null, "2026-12"), null);
});

test("reçetesi olmayan sayılan malzeme: sayılan (miktarı > 0) ve hiçbir reçetede geçmeyen; sıfır sayılan ve reçeteli uyarı değil", () => {
  const l = (ingredientId: number, name: string, openingCountQty: number) => ({ ingredientId, name, group: "G", openingCountQty, countUnit: "ADET" });
  const out = recipelessCounted([l(1, "Stick şeker", 30_000), l(2, "Süt", 40), l(3, "Taşıma çantası", 0), l(4, "Koska fındık", 5)], new Set([2]));
  assert.deepEqual(out.map((x) => [x.ingredientId, x.name, x.countQty]), [
    [1, "Stick şeker", 30_000],
    [4, "Koska fındık", 5],
  ]);
  assert.deepEqual(recipelessCounted([], new Set()), []);
});

// ---------------------------------------------------------------- (5) Faturayla stok girişi ayarı: tarihli kural

test("ayar tarihli: hiç değişiklik yokken AÇIK; kapatma günden itibaren; geçmiş gün ve zaten o durum reddedilir; ileri tarihli talimat son talimatla düşer", () => {
  assert.deepEqual(readInvoiceToStock(undefined), []);
  assert.deepEqual(readInvoiceToStock([{ from: "bozuk", on: true }, { from: "2026-12-05", on: "evet" }, null, { from: "2026-12-09", on: false }, { from: "2026-12-05", on: false }, { from: "2026-12-05", on: true }]), [
    { from: "2026-12-05", on: true },
    { from: "2026-12-09", on: false },
  ], "bozuk satır düşer, aynı günde son yazılan kazanır, gün sırasıyla");
  assert.equal(invoiceToStockOn([], "2026-12-03"), true, "varsayılan açık");
  const off = [{ from: "2026-12-05", on: false }];
  assert.equal(invoiceToStockOn(off, "2026-12-04"), true, "kapanıştan önceki gün açık kalır (geçmiş zıplamaz)");
  assert.equal(invoiceToStockOn(off, "2026-12-05"), false);
  assert.equal(invoiceToStockOn([...off, { from: "2026-12-10", on: true }], "2026-12-12"), true, "yeniden açıldı");

  // Sınır: 60 değişiklikten sonra yenisi reddedilir (eski satır düşse geçmiş günler varsayılan açığa dönüp defter zıplardı)
  const full = Array.from({ length: INVOICE_TO_STOCK_MAX }, (_, i) => ({ from: `2027-${String(Math.floor(i / 28) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`, on: i % 2 === 1 }));
  assert.equal(full.length, INVOICE_TO_STOCK_MAX);
  const over = planInvoiceToStock(full, "2026-12-05", { from: "2028-01-01", on: full.at(-1)!.on ? false : true });
  assert.match((over as { error: string }).error, /en çok 60 kez/, "sınırda yeni değişiklik reddedilir");
  assert.deepEqual(readInvoiceToStock(full), full, "kayıtlı liste olduğu gibi okunur (hiçbir satır düşmez)");
  const today = "2026-12-05";
  const closed = planInvoiceToStock([], today, { from: "2026-12-05", on: false });
  assert.deepEqual("changes" in closed && closed.changes, off);
  assert.match((planInvoiceToStock([], today, { from: "2026-12-04", on: false }) as { error: string }).error, /Geçmiş bir günden/);
  assert.match((planInvoiceToStock([], today, { from: today, on: true }) as { error: string }).error, /zaten açık/);
  assert.match((planInvoiceToStock(off, "2026-12-06", { from: "2026-12-06", on: false }) as { error: string }).error, /zaten kapalı/);
  // İleri tarihli kapatma planlanmış; bugün "aç" denince plan iptal (ileri tarihli satır düşer): yazılacak bir şey var
  const scheduled = [{ from: "2026-12-20", on: false }];
  const cancel = planInvoiceToStock(scheduled, today, { from: today, on: true });
  assert.deepEqual("changes" in cancel && cancel.changes, [{ from: today, on: true }], "ileri tarihli kapatma düştü, bugünkü 'açık' talimatı kaldı");
  assert.equal(invoiceToStockOn("changes" in cancel ? cancel.changes : [], "2026-12-25"), true, "20 Aralık'ta kapanmaz");
});

const row = (invoiceId: number, date: string, ingredientId = 1): LotSourceRow => ({ ingredientId, invoiceId, date, quantity: 1, factor: 1000, netTotal: 300 });

test("kabul ayrımı: ayar hiç kapanmadıysa satırlar AYNEN geçer (aynı dizi); kapalı günün faturası bekler, kabul edilen kabul gününden girer", () => {
  const rows = [row(1, "2026-12-03"), row(2, "2026-12-06"), row(2, "2026-12-06", 2), row(3, "2026-12-08")];
  const same = splitInvoiceEntries(rows, [], new Map(), "2026-12-10");
  assert.equal(same.entering, rows, "açıkken aynı dizi: sonuç bit düzeyinde aynı");
  assert.deepEqual(same.waiting, []);
  assert.equal(splitInvoiceEntries(rows, [{ from: "2026-12-01", on: true }], new Map(), "2026-12-10").entering, rows, "hep açık da aynı");

  const off = [{ from: "2026-12-05", on: false }];
  const r = splitInvoiceEntries(rows, off, new Map(), "2026-12-10");
  assert.deepEqual(r.entering.map((x) => x.invoiceId), [1], "5 Aralık öncesi fatura kalır (geçmiş zıplamaz)");
  assert.deepEqual(r.waiting, [
    { invoiceId: 2, date: "2026-12-06", lines: 2 },
    { invoiceId: 3, date: "2026-12-08", lines: 1 },
  ]);
  // Kabul: 2 numara 9 Aralık'ta kabul edildi → 9 Aralık'tan girer; kabul günü gelecek ise (durdurulan dönemde) yok sayılır
  const accepted = splitInvoiceEntries(rows, off, new Map([[2, "2026-12-09"], [3, "2026-12-11"]]), "2026-12-10");
  assert.deepEqual(accepted.entering.map((x) => [x.invoiceId, x.date]), [[1, "2026-12-03"], [2, "2026-12-09"], [2, "2026-12-09"]]);
  assert.deepEqual(accepted.waiting.map((w) => w.invoiceId), [3], "kabul günü dönemin sonundan sonra: hâlâ bekliyor");
  // Fatura kabulden yeniyse kendi gününden girer
  assert.deepEqual(splitInvoiceEntries([row(4, "2026-12-09")], off, new Map([[4, "2026-12-07"]]), "2026-12-10").entering.map((x) => x.date), ["2026-12-09"]);
  // Yeniden açılınca açık günler kendiliğinden, aradakiler beklemede kalır
  const reopened = splitInvoiceEntries(rows, [...off, { from: "2026-12-07", on: true }], new Map(), "2026-12-10");
  assert.deepEqual(reopened.entering.map((x) => x.invoiceId), [1, 3], "7 Aralık'tan sonra açık: 8 Aralık faturası girer");
  assert.deepEqual(reopened.waiting.map((w) => w.invoiceId), [2]);
  // Ayar faturanın PANELE DÜŞTÜĞÜ gündeki durumla işler: kapalıyken gelen eski tarihli fatura bekler, açıkken gelen kalır
  const arrivals = new Map([[1, "2026-12-07"], [2, "2026-12-06"], [3, "2026-12-04"]]);
  const late = splitInvoiceEntries(rows, off, new Map(), "2026-12-10", arrivals);
  assert.deepEqual(late.entering.map((x) => x.invoiceId), [3], "8 Aralık tarihli ama 4 Aralık'ta (açıkken) gelen fatura girer");
  assert.deepEqual(late.waiting.map((w) => [w.invoiceId, w.date]), [[1, "2026-12-03"], [2, "2026-12-06"]], "3 Aralık tarihli ama 7 Aralık'ta (kapalıyken) gelen fatura bekler");
  assert.deepEqual(splitInvoiceEntries(rows, off, new Map([[1, "2026-12-09"]]), "2026-12-10", arrivals).entering.map((x) => [x.invoiceId, x.date]), [[1, "2026-12-09"], [3, "2026-12-08"]], "kabul: kabul gününden girer");
  assert.equal(splitInvoiceEntries(rows, [], new Map(), "2026-12-10", arrivals).entering, rows, "ayar hiç kapanmadıysa varış günü bakılmaz: aynı dizi");
  // Girenler defter hareketine gider: kapalıyken fatura girmez, kabul edince girer
  assert.equal(invoiceMoves(r.entering).entries, 1);
  assert.equal(invoiceMoves(accepted.entering).entries, 3);
  assert.equal(mergeMoves(invoiceMoves(accepted.entering).moves).get(1)!.at(-1)!.date, "2026-12-09");
});

test("Bekleyenler: `kabul` türü 'Stoğa ekle bekliyor' etiketiyle ilk sırada, fatura kimliği anahtarla, iş bekleyen sayılır", () => {
  const raw = emptyPendingRaw();
  raw.kabul = [{ key: "42", name: "Kavurucu", invoices: 1, lines: 3, first: "2026-12-06", last: "2026-12-06", invoiceNo: "A-9" }];
  raw.gec = [{ key: "11", name: "Geç AŞ", invoices: 1, lines: 1, first: "2026-11-28", last: "2026-11-28" }];
  const list = buildPendingEntries(raw);
  assert.deepEqual(list.map((e) => [e.kind, e.key, e.info]), [
    ["kabul", "42", false],
    ["gec", "11", true],
  ]);
  assert.match(list[0].title, /Kavurucu · A-9/);
  assert.match(list[0].reason, /Stoğa ekle/);
  assert.equal(pendingEntryCount(list), 1);
});

test("ayar grubu: şubenin kendisinin ('aynı' yok), şifresiz alan yok, bozuk kayıt varsayılana (açık) düşer", () => {
  assert.equal(STOCK_LEDGER_GROUP.id, "stok.defter");
  assert.equal(STOCK_LEDGER_GROUP.linkable, false);
  assert.deepEqual(STOCK_LEDGER_GROUP.secretFields, []);
  assert.deepEqual(STOCK_LEDGER_GROUP.read({}, {}).invoiceToStock, []);
  assert.deepEqual(STOCK_LEDGER_GROUP.read({ invoiceToStock: "bozuk" }, {}).invoiceToStock, []);
  assert.deepEqual(STOCK_LEDGER_GROUP.read({ invoiceToStock: [{ from: "2026-12-05", on: false }] }, {}).invoiceToStock, [{ from: "2026-12-05", on: false }]);
  assert.equal(STOCK_LEDGER_GROUP.summary({ invoiceToStock: [], kip: null }), "açık (varsayılan)");
  assert.equal(STOCK_LEDGER_GROUP.summary({ invoiceToStock: [{ from: "2026-12-05", on: false }], kip: null }), "kapalı");
});

// ---------------------------------------------------------------- (6) Geçmiş dönem raporu: saf çekirdek

const root = join(__dirname, "..");
const seed: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const base: Dataset = { ...datasetFromSeed(seed), currentMonth: "2026-12" };
const listed = base.ingredients.filter((i) => i.active && i.countUnit && i.priceSource !== "water");
const kg = listed.find((i) => i.countUnit === "KG")!;
assert.ok(kg, "tohumda KG ile sayılan malzeme var");

/** Ekim ve Kasım sayımı; fiyatlar sabit (son fiyat değerlemesi: miktar × 450/1000), kahve Ekim 10 KG, Kasım `closing` KG */
function model(closing: number, opts: { skipNovember?: number } = {}) {
  const month = (m: string, kgQty: number, skip?: number) =>
    listed
      .filter((i) => i.id !== skip)
      .map((i) => ({ month: m, ingredientId: i.id, qty: i.id === kg.id ? kgQty : 1, factor: i.countUnit === "KG" || i.countUnit === "LT" ? 1000 : 1 }));
  return createModel({
    ...base,
    settings: { ...base.settings, stokFifoBaslangic: null },
    ingredients: base.ingredients.map((i) => (i.id === kg.id ? { ...i, packagePrice: 450, packageSize: 1000 } : i)),
    stockCounts: [...month("2026-10", 10), ...month("2026-11", closing, opts.skipNovember)],
    stockExtras: [],
    purchaseLots: [],
  });
}

test("sayım durumu: sheetCounts sayılan, listedeki ve boş kalem adları; sheetComplete aynı kuralın sonucu", () => {
  const m = model(8, { skipNovember: listed.find((i) => i.id !== kg.id)!.id });
  const sheet = m.stockSheet("2026-11");
  const c = sheetCounts(sheet);
  assert.equal(c.total, listed.length);
  assert.equal(c.counted, listed.length - 1);
  assert.equal(c.missing.length, 1);
  assert.equal(sheetComplete(sheet), false);
  assert.equal(sheetComplete(model(8).stockSheet("2026-11")), true);
  assert.deepEqual(sheetCounts({ groups: [] }), { total: 0, counted: 0, missing: [] });
});

test("rapor çiftleri: şubenin ardışık iki tam sayımı; tam olmayan ay ve ileri ay çifte girmez", () => {
  const complete = (m: string) => m !== "2026-11";
  assert.deepEqual(periodPairs(["2026-09", "2026-10", "2026-12"], () => true, "2026-12"), [
    { from: "2026-09", to: "2026-10" },
    { from: "2026-10", to: "2026-12" },
  ]);
  assert.deepEqual(periodPairs(["2026-10", "2026-11", "2026-12"], complete, "2026-12"), [{ from: "2026-10", to: "2026-12" }], "yarım Kasım atlanır");
  assert.deepEqual(periodPairs(["2026-10", "2027-01"], () => true, "2026-12"), [], "ileri tarihli deneme sayımı yok");
  assert.deepEqual(periodPairs(["2026-10"], () => true, "2026-12"), []);
});

test("ay tüketimi: satılan adet × reçete, fire payı ürüne özel ya da ayın oranıyla (Ambalaj istisnası), zayi ve ikram fire'sız; hareketler ayın son günü", () => {
  const cons = monthConsumption({
    month: "2026-11",
    sold: new Map([[10, 100], [11, 20]]),
    perUnit: (p) => new Map(p === 10 ? [[1, 18], [2, 1]] : [[1, 36]]),
    fireRate: (p, ing) => (ing === 2 ? 0 : p === 11 ? 0.1 : 0.05),
    waste: new Map([[1, { zayi: 90, ikram: 0 }], [3, { zayi: 0, ikram: 5 }]]),
  });
  close(cons.sale.get(1)!, 18 * 100 + 36 * 20, "kahve satışla");
  close(cons.fire.get(1)!, 18 * 100 * 0.05 + 36 * 20 * 0.1, "fire ürüne özel oranla");
  assert.equal(cons.fire.get(2), 0, "Ambalaj'a fire yok");
  assert.equal(cons.zayi.get(1), 90);
  assert.equal(cons.ikram.get(3), 5);
  const moves = consumptionMoves([cons], "2026-11-30");
  assert.deepEqual(moves.get(1)!.map((m) => [m.date, m.kind, m.qty]), [
    ["2026-11-30", "satis", -2520],
    ["2026-11-30", "fire", -(90 + 72)],
    ["2026-11-30", "zayi", -90],
  ]);
  // Dönemin sonundan ilerisi olamaz
  assert.equal(consumptionMoves([cons], "2026-11-20").get(1)![0].date, "2026-11-20");
});

test("rapor: açılış + faturayla giren − satış × reçete − zayi/ikram = beklenen; sayılan; fark (miktar ve TL, FIFO değeriyle); sayılmayan kalem farksız", () => {
  const m = model(10.5);
  const before = m.stockSheet("2026-10");
  const after = m.stockSheet("2026-11");
  const opening = periodOpening(before, after, "2026-11-01");
  // Kahve: açılış 10 KG @0,45; faturayla 5 KG @0,50 (10 Kas); satış 4 KG, fire 0,2 KG, zayi 0,3 KG (ay sonu)
  const moves = mergeMoves(
    new Map([[kg.id, [giris("2026-11-10", 5000, 0.5, "fatura:7")]]]),
    consumptionMoves([{ month: "2026-11", sale: new Map([[kg.id, 4000]]), fire: new Map([[kg.id, 200]]), zayi: new Map([[kg.id, 300]]), ikram: new Map() }], "2026-11-30"),
  );
  const report = buildPeriodReport({ opening, after, moves, to: "2026-11-30" });
  const k = report.lines.find((l) => l.ingredientId === kg.id)!;
  assert.deepEqual([k.opening, k.inflow, k.sold, k.wasted], [10, 5, 4.2, 0.3], "açılış, giren, satışla düşen (fire dahil), zayi");
  close(k.expected, 10 + 5 - 4.2 - 0.3, "beklenen");
  assert.equal(k.counted, 10.5);
  close(k.diff!, 10.5 - 10.5, "sayılan beklenene eşit", 1e-9);
  // FIFO değeri: 4,5 KG en eski (0,45) partiden düşer; kalan 5,5@0,45 + 5@0,50
  close(k.expectedValue, 5500 * 0.45 + 5000 * 0.5, "beklenenin FIFO değeri");
  close(k.countedValue!, 10.5 * 450, "sayılan değer (Stok sayımı tutarı)");
  close(k.diffValue!, 10.5 * 450 - (5500 * 0.45 + 5000 * 0.5), "fark değeri");
  // Beklenenden az sayıldığında fark eksi
  const less = buildPeriodReport({ opening, after: model(9).stockSheet("2026-11"), moves, to: "2026-11-30" }).lines.find((l) => l.ingredientId === kg.id)!;
  close(less.diff!, 9 - 10.5, "eksik çıktı");
  assert.ok(less.diffValue! < 0);
  // Hareketsiz kalem: açılış 1 = sayılan 1, fark 0
  const other = report.lines.find((l) => l.ingredientId !== kg.id)!;
  assert.equal(other.diff, 0);
  close(other.diffValue!, 0, "hareketsiz kalem farksız");
  assert.equal(report.totals.uncounted, 0);
  close(report.totals.diffValue, report.lines.reduce((a, l) => a + (l.diffValue ?? 0), 0), "toplam fark");
  // Kapanış sayımında boş kalem: sayılmadı, fark hesaplanmaz, toplam fark yalnız sayılanlar
  const skipped = listed.find((i) => i.id !== kg.id)!;
  const partial = model(10.5, { skipNovember: skipped.id });
  const rp = buildPeriodReport({ opening: periodOpening(partial.stockSheet("2026-10"), partial.stockSheet("2026-11"), "2026-11-01"), after: partial.stockSheet("2026-11"), moves, to: "2026-11-30" });
  const gap = rp.lines.find((l) => l.ingredientId === skipped.id)!;
  assert.deepEqual([gap.counted, gap.diff, gap.diffValue], [null, null, null]);
  assert.equal(rp.totals.uncounted, 1);
});

test("rapor açılışı: kapanış sayımında olup açılışta olmayan kalem sıfır açılışla; birimi değişen malzeme 'yeniden sayılmalı' ve farksız", () => {
  const m = model(8);
  const afterWithNew = m.stockSheet("2026-11");
  // Ekim listesinde olmayan (yalnız Kasım'da sayılmış) kalem: Ekim sayımından bir kalemi çıkar
  const dropped = listed.find((i) => i.id !== kg.id)!;
  const mm = createModel({
    ...base,
    settings: { ...base.settings, stokFifoBaslangic: null },
    stockCounts: [
      ...listed.filter((i) => i.id !== dropped.id).map((i) => ({ month: "2026-10", ingredientId: i.id, qty: 1, factor: i.countUnit === "KG" || i.countUnit === "LT" ? 1000 : 1 })),
      ...listed.map((i) => ({ month: "2026-11", ingredientId: i.id, qty: 1, factor: i.countUnit === "KG" || i.countUnit === "LT" ? 1000 : 1 })),
    ],
    stockExtras: [],
    purchaseLots: [],
  });
  const o = periodOpening(mm.stockSheet("2026-10"), mm.stockSheet("2026-11"), "2026-11-01");
  const added = o.lines.find((l) => l.ingredientId === dropped.id)!;
  assert.equal(added.qty, 0, "açılışı sıfır");
  assert.equal(added.layers.length, 0);
  assert.equal(openingFromSheet(mm.stockSheet("2026-10"), "2026-11-01").lines.some((l) => l.ingredientId === dropped.id), false, "gerçek açılışta yok");
  void afterWithNew;
  // Birimi sonradan başka aileye çevrilen malzeme: tüketim bakiyeye katılmaz, fark yok
  const units = new Map(m.ds.ingredients.map((i) => [i.id, i.unit]));
  units.set(kg.id, "adet");
  const rep = buildPeriodReport({
    opening: periodOpening(m.stockSheet("2026-10"), m.stockSheet("2026-11"), "2026-11-01"),
    after: m.stockSheet("2026-11"),
    moves: new Map([[kg.id, [satis("2026-11-30", 1000)]]]),
    to: "2026-11-30",
    currentUnit: (id) => units.get(id),
  });
  const k = rep.lines.find((l) => l.ingredientId === kg.id)!;
  assert.equal(k.recount, true);
  assert.equal(k.diff, null);
  assert.equal(k.sold, 0, "birimi karışık tüketim bakiyeye girmedi");
});

test("rapor Eldeki stok'la aynı yürüyüşten: onHand ile aynı değer", () => {
  const m = model(8);
  const opening = periodOpening(m.stockSheet("2026-10"), m.stockSheet("2026-11"), "2026-11-01");
  const moves = new Map([[kg.id, [giris("2026-11-05", 2000, 0.6), satis("2026-11-30", 3000)]]]);
  const lines = onHand(opening, moves);
  const rep = buildPeriodReport({ opening, after: m.stockSheet("2026-11"), moves, to: "2026-11-30" });
  for (const l of lines) close(rep.lines.find((x) => x.ingredientId === l.ingredientId)!.expectedValue, l.value, `${l.name}: beklenen değer`);
});
